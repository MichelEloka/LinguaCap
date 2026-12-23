/**
 * Kit des formulaires LinguaKlar (EVO-148) : un champ = un libellé, le contrôle, puis une aide, un compteur, une erreur
 * ou un succès, reliés au contrôle pour les lecteurs d'écran. À utiliser pour tout nouveau formulaire :
 *
 * - `Field` (enveloppe générique), `TextField` (texte, e-mail, téléphone, lien, recherche), `PasswordField`
 *   (afficher / masquer), `NumberField` (moins / plus), `TextAreaField` (hauteur automatique), `SelectField`,
 *   `DateField`, `TimeField`, `DateTimeField` ;
 * - `Checkbox` (simple ou en carte), `RadioCards` (choix en cartes), `RadioList`, `Switch` (interrupteur),
 *   `SegmentedField` (choix segmenté avec libellé) ;
 * - `FileDrop` (glisser-déposer, aperçu, retrait) ;
 * - `FormSteps` (étapes d'un formulaire en plusieurs temps), `FormSection`, `FormActions`, `SubmitButton` (« en cours »).
 *
 * Les champs natifs hors du kit ont le même aspect (styles.css, section « Champs ») : focus, désactivé, lecture seule,
 * erreur (`aria-invalid`), thème sombre et cibles de 44 px sur téléphone.
 */
import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type ChangeEvent, type DragEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import {
  AlertCircle, Check, CheckCircle2, Eye, EyeOff, FileText, ImageIcon, Minus, Plus, RefreshCw, Trash2, Upload,
} from 'lucide-react';
import { Segmented } from './kit';

// ---------------------------------------------------------------------------------------------------------------------
// Champ : libellé, contrôle, aide, compteur, erreur et succès
// ---------------------------------------------------------------------------------------------------------------------

/** Props reliant un contrôle à son champ (identifiant, description, état d'erreur). */
export interface ControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  required?: boolean;
}

export interface FieldBaseProps {
  label: ReactNode;
  /** Identifiant du contrôle ; généré sinon. */
  id?: string;
  /** Aide sous le champ, toujours visible. */
  hint?: ReactNode;
  /** Message d'erreur ; le champ passe à l'état erreur. */
  error?: ReactNode;
  /** Confirmation (adresse valide, code accepté…), affichée à défaut d'erreur. */
  success?: ReactNode;
  /** Mention « Facultatif » à côté du libellé. */
  optional?: boolean;
  required?: boolean;
  /** Libellé lu par les lecteurs d'écran seulement (le contexte le dit déjà à l'écran). */
  hideLabel?: boolean;
  /** Lien ou bouton discret à droite du libellé (« Mot de passe oublié ? »). */
  action?: ReactNode;
  /** Compteur de caractères (ou de valeurs) : « 12 / 80 », ou « Encore 18 caractères » sous le minimum. */
  counter?: { value: number; max?: number; min?: number; unit?: string };
  className?: string;
}

function counterText({ value, max, min, unit = 'caractères' }: NonNullable<FieldBaseProps['counter']>) {
  if (min !== undefined && value < min) return `Encore ${min - value} ${unit} au moins`;
  return max !== undefined ? `${value} / ${max}` : `${value}`;
}

/**
 * Enveloppe d'un contrôle : `children` reçoit les props à poser sur le contrôle (`id`, `aria-describedby`,
 * `aria-invalid`), ou un nœud déjà relié à `id`.
 */
export function Field({ label, id: given, hint, error, success, optional, required, hideLabel, action, counter, className = '', children }:
  FieldBaseProps & { children: ReactNode | ((control: ControlProps) => ReactNode) }) {
  const generated = useId();
  const id = given ?? `f${generated.replace(/:/g, '')}`;
  const ids = { error: `${id}-error`, success: `${id}-success`, hint: `${id}-hint`, counter: `${id}-counter` };
  const near = counter?.max !== undefined && counter.value > counter.max * .9;
  const over = counter?.max !== undefined && counter.value > counter.max;
  const describedBy = [error ? ids.error : success ? ids.success : '', hint ? ids.hint : '', counter ? ids.counter : '']
    .filter(Boolean).join(' ') || undefined;
  const control: ControlProps = { id, 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true as const } : {}), ...(required ? { required } : {}) };
  return (
    <div className={`kit-field${error ? ' is-invalid' : success ? ' is-valid' : ''} ${className}`.trim()}>
      <div className={`kit-field-top${hideLabel ? ' sr-only' : ''}`}>
        <label className="kit-field-label" htmlFor={id}>
          {label}{optional && <>{' '}<span className="kit-field-optional">Facultatif</span></>}
        </label>
        {action && <span className="kit-field-action">{action}</span>}
      </div>
      {typeof children === 'function' ? children(control) : children}
      {(error || success || hint || counter) && (
        <div className="kit-field-foot">
          <div className="kit-field-messages">
            {error ? <p className="kit-field-error" id={ids.error}><AlertCircle size={15} aria-hidden="true" /><span>{error}</span></p>
              : success ? <p className="kit-field-success" id={ids.success}><CheckCircle2 size={15} aria-hidden="true" /><span>{success}</span></p> : null}
            {hint && <p className="kit-field-hint" id={ids.hint}>{hint}</p>}
          </div>
          {counter && <span className={`kit-field-counter${over ? ' is-over' : near ? ' is-near' : ''}`} id={ids.counter}>{counterText(counter)}</span>}
        </div>
      )}
    </div>
  );
}

/** Props du champ posées sur le contrôle, en gardant la description donnée par l'appelant (règles d'un mot de passe…). */
function link(control: ControlProps, own: { 'aria-describedby'?: string }): ControlProps {
  return { ...control, 'aria-describedby': [own['aria-describedby'], control['aria-describedby']].filter(Boolean).join(' ') || undefined };
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'size'>;

/** Champ texte ; `icon` à gauche, `suffix` (unité) ou `trailing` (bouton) à droite. */
export function TextField({ label, id, hint, error, success, optional, required, hideLabel, action, counter, className, icon, suffix, trailing,
  inputClassName = '', ...input }: FieldBaseProps & InputProps & { icon?: ReactNode; suffix?: string; trailing?: ReactNode; inputClassName?: string }) {
  return (
    <Field {...{ label, id, hint, error, success, optional, required, hideLabel, action, counter, className }}>
      {(control) => (
        <InputShell icon={icon} suffix={suffix} trailing={trailing}>
          <input {...input} {...link(control, input)} className={`kit-control ${inputClassName}`.trim()} />
        </InputShell>
      )}
    </Field>
  );
}

/** Habillage d'un contrôle : icône à gauche, unité ou bouton à droite (le contrôle garde son propre filet et son focus). */
export function InputShell({ icon, suffix, trailing, children }: { icon?: ReactNode; suffix?: string; trailing?: ReactNode; children: ReactNode }) {
  if (!icon && !suffix && !trailing) return <>{children}</>;
  return (
    <div className={`kit-input${icon ? ' has-icon' : ''}${trailing ? ' has-trailing' : ''}${suffix ? ' has-suffix' : ''}`}
      style={suffix ? { ['--suffix' as string]: `${suffix.length + 1}ch` } : undefined}>
      {icon && <span className="kit-input-icon" aria-hidden="true">{icon}</span>}
      {children}
      {suffix && <span className="kit-input-suffix" aria-hidden="true">{suffix}</span>}
      {trailing && <span className="kit-input-trailing">{trailing}</span>}
    </div>
  );
}

/** Mot de passe avec « Afficher » / « Masquer » ; le contrôle garde `type="password"` à l'envoi. */
export function PasswordField(props: FieldBaseProps & InputProps & { icon?: ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <TextField {...props} type={shown ? 'text' : 'password'} autoCapitalize="off" spellCheck={false}
      trailing={(
        <button type="button" className="kit-input-button" onClick={() => setShown((value) => !value)} aria-pressed={shown}
          aria-label={shown ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} title={shown ? 'Masquer' : 'Afficher'}>
          {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      )} />
  );
}

/** Nombre avec boutons moins et plus ; `onValue` reçoit null quand le champ est vidé. */
export function NumberField({ value, onValue, min, max, step = 1, suffix, label, ...rest }: FieldBaseProps & Omit<InputProps, 'value' | 'onChange' | 'min' | 'max' | 'step'> & {
  value: number | null; onValue: (value: number | null) => void; min?: number; max?: number; step?: number; suffix?: string;
}) {
  const clamp = (next: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next));
  const name = typeof label === 'string' ? label.toLowerCase() : 'la valeur';
  return (
    <Field label={label} {...pickField(rest)}>
      {(control) => (
        <div className="kit-number">
          <button type="button" className="kit-number-step" onClick={() => onValue(clamp((value ?? min ?? 0) - step))}
            disabled={rest.disabled || (min !== undefined && value !== null && value <= min)} aria-label={`Diminuer ${name}`}>
            <Minus size={17} aria-hidden="true" />
          </button>
          <InputShell suffix={suffix}>
            <input {...omitField(rest)} {...link(control, rest)} className="kit-control" type="number" inputMode="numeric" min={min} max={max} step={step}
              value={value ?? ''} onChange={(event) => onValue(event.target.value === '' ? null : clamp(Number(event.target.value)))} />
          </InputShell>
          <button type="button" className="kit-number-step" onClick={() => onValue(clamp((value ?? (min ?? 0) - step) + step))}
            disabled={rest.disabled || (max !== undefined && value !== null && value >= max)} aria-label={`Augmenter ${name}`}>
            <Plus size={17} aria-hidden="true" />
          </button>
        </div>
      )}
    </Field>
  );
}

const fieldKeys = ['id', 'hint', 'error', 'success', 'optional', 'required', 'hideLabel', 'action', 'counter', 'className'] as const;
function pickField<T extends object>(props: T): Omit<FieldBaseProps, 'label'> {
  return Object.fromEntries(Object.entries(props).filter(([key]) => (fieldKeys as readonly string[]).includes(key))) as Omit<FieldBaseProps, 'label'>;
}
function omitField<T extends object>(props: T): Omit<T, (typeof fieldKeys)[number]> {
  return Object.fromEntries(Object.entries(props).filter(([key]) => !(fieldKeys as readonly string[]).includes(key))) as Omit<T, (typeof fieldKeys)[number]>;
}

type TextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'>;

/**
 * Ajuste la hauteur d'une zone de texte à son contenu, entre `minRows` et `maxRows` lignes. Une zone encore invisible
 * (fenêtre ou panneau pas encore ouvert : `showModal()` vient après le premier rendu) n'a pas de taille : elle garde la
 * hauteur de ses `rows` et se remesure dès qu'elle s'affiche ou change de largeur.
 */
export function useAutosize(ref: { current: HTMLTextAreaElement | null }, value: unknown, maxRows = 14) {
  const measure = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    // Invisible (display: none, fenêtre fermée) : scrollHeight vaut 0, une mesure écraserait la zone.
    if (!element.isConnected || element.getClientRects().length === 0) { element.style.height = ''; return; }
    element.style.height = 'auto';
    const style = window.getComputedStyle(element);
    const line = parseFloat(style.lineHeight) || 22;
    const extra = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    const limit = line * maxRows + extra;
    element.style.height = `${Math.min(element.scrollHeight + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth), limit)}px`;
    element.style.overflowY = element.scrollHeight > limit ? 'auto' : 'hidden';
  }, [ref, maxRows]);
  useLayoutEffect(() => { measure(); }, [measure, value]);
  // Remesure à l'affichage (largeur 0 → réelle) et quand la largeur change (rotation, panneau élargi) ; un changement de
  // hauteur seul (le nôtre) ne relance rien.
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      measure();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, measure]);
}

/**
 * Zone de texte à hauteur automatique ; `showCount` ajoute le compteur (« 12 / 500 ») d'après `maxLength`, ou
 * `minLength` (« Encore 18 caractères au moins »).
 */
export function TextAreaField({ label, id, hint, error, success, optional, required, hideLabel, action, counter, className, showCount,
  rows = 3, maxRows = 14, ...area }: FieldBaseProps & TextAreaProps & { showCount?: boolean; maxRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const text = typeof area.value === 'string' ? area.value : '';
  useAutosize(ref, area.value, maxRows);
  const count = counter ?? (showCount ? { value: text.trim().length, max: area.maxLength, min: area.minLength } : undefined);
  return (
    <Field {...{ label, id, hint, error, success, optional, required, hideLabel, action, className }} counter={count}>
      {(control) => <textarea ref={ref} rows={rows} {...area} {...link(control, area)} className="kit-control kit-textarea" />}
    </Field>
  );
}

export interface SelectOption { value: string; label: string; disabled?: boolean }

/** Liste déroulante native (accessible, clavier et téléphone), habillée comme les autres champs. */
export function SelectField({ label, id, hint, error, success, optional, required, hideLabel, action, className, options, placeholder, icon,
  children, ...select }: FieldBaseProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & {
  options?: SelectOption[]; placeholder?: string; icon?: ReactNode;
}) {
  return (
    <Field {...{ label, id, hint, error, success, optional, required, hideLabel, action, className }}>
      {(control) => (
        <InputShell icon={icon}>
          <select {...select} {...link(control, select)} className="kit-control">
            {placeholder !== undefined && <option value="" disabled={required}>{placeholder}</option>}
            {options?.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
            {children}
          </select>
        </InputShell>
      )}
    </Field>
  );
}

/** Date (calendrier du système, icône à droite) ; `value` au format AAAA-MM-JJ. */
export function DateField(props: FieldBaseProps & InputProps) {
  return <TextField {...props} type="date" />;
}

/** Heure (HH:MM). */
export function TimeField(props: FieldBaseProps & InputProps) {
  return <TextField {...props} type="time" />;
}

/** Date et heure locales (AAAA-MM-JJTHH:MM). */
export function DateTimeField(props: FieldBaseProps & InputProps) {
  return <TextField {...props} type="datetime-local" />;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cases, choix en cartes, interrupteurs, choix segmentés
// ---------------------------------------------------------------------------------------------------------------------

/** Case à cocher avec libellé et précision ; `card` : dans une carte cliquable. */
export function Checkbox({ label, description, checked, onChange, error, disabled, card = false, name, id: given, className = '', required }: {
  label: ReactNode; description?: ReactNode; checked: boolean; onChange: (checked: boolean) => void; error?: ReactNode;
  disabled?: boolean; card?: boolean; name?: string; id?: string; className?: string;
  /** Case exigée par le formulaire (l'envoi natif est bloqué tant qu'elle n'est pas cochée). */
  required?: boolean;
}) {
  const generated = useId();
  const id = given ?? `c${generated.replace(/:/g, '')}`;
  const describedBy = [description ? `${id}-description` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`kit-check${card ? ' is-card' : ''}${checked ? ' is-checked' : ''}${error ? ' is-invalid' : ''}${disabled ? ' is-disabled' : ''} ${className}`.trim()}>
      <label className="kit-check-row" htmlFor={id}>
        <input id={id} type="checkbox" name={name} checked={checked} disabled={disabled} required={required} onChange={(event) => onChange(event.target.checked)}
          aria-invalid={error ? true : undefined} aria-describedby={describedBy} />
        <span className="kit-check-text">
          <span className="kit-check-label">{label}</span>
          {description && <span className="kit-check-description" id={`${id}-description`}>{description}</span>}
        </span>
      </label>
      {error && <p className="kit-field-error" id={`${id}-error`}><AlertCircle size={15} aria-hidden="true" /><span>{error}</span></p>}
    </div>
  );
}

export interface ChoiceItem<T extends string> {
  value: T; title: ReactNode; description?: ReactNode; icon?: ReactNode; badge?: ReactNode; disabled?: boolean;
}

/**
 * Boutons radio en cartes : un vrai bouton radio couvre chaque carte (nom accessible = texte de la carte, flèches du
 * clavier natives) ; sélection : filet et coche en accent.
 */
export function RadioCards<T extends string>({ legend, hideLegend, options, value, onChange, name, columns = 1, error, hint, className = '', required }: {
  legend: ReactNode; hideLegend?: boolean; options: ChoiceItem<T>[]; value: T | null; onChange: (value: T) => void; name?: string;
  columns?: 1 | 2 | 3 | 4; error?: ReactNode; hint?: ReactNode; className?: string;
  /** Réponse exigée : l'envoi natif du formulaire est bloqué tant qu'aucune carte n'est choisie. */
  required?: boolean;
}) {
  const generated = useId();
  const group = name ?? `r${generated.replace(/:/g, '')}`;
  return (
    <fieldset className={`kit-choices${error ? ' is-invalid' : ''} ${className}`.trim()} aria-describedby={error ? `${group}-error` : hint ? `${group}-hint` : undefined}>
      <legend className={hideLegend ? 'sr-only' : 'kit-field-label'}>{legend}</legend>
      {hint && <p className="kit-field-hint" id={`${group}-hint`}>{hint}</p>}
      <div className="kit-choices-grid" style={{ ['--cols' as string]: columns }}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <label key={option.value} className={`kit-choice${checked ? ' is-checked' : ''}${option.disabled ? ' is-disabled' : ''}`}>
              <input type="radio" name={group} value={option.value} checked={checked} disabled={option.disabled} required={required}
                onChange={() => onChange(option.value)} />
              {option.icon && <span className="kit-choice-icon" aria-hidden="true">{option.icon}</span>}
              <span className="kit-choice-text">
                <strong>{option.title}</strong>
                {option.description && <small>{option.description}</small>}
              </span>
              {option.badge && <span className="kit-choice-badge">{option.badge}</span>}
              <span className="kit-choice-check" aria-hidden="true"><Check size={13} strokeWidth={2.75} /></span>
            </label>
          );
        })}
      </div>
      {error && <p className="kit-field-error" id={`${group}-error`}><AlertCircle size={15} aria-hidden="true" /><span>{error}</span></p>}
    </fieldset>
  );
}

/** Boutons radio en liste simple (choix courts). */
export function RadioList<T extends string>({ legend, hideLegend, options, value, onChange, name, error, inline = false }: {
  legend: ReactNode; hideLegend?: boolean; options: { value: T; label: ReactNode; description?: ReactNode; disabled?: boolean }[];
  value: T | null; onChange: (value: T) => void; name?: string; error?: ReactNode; inline?: boolean;
}) {
  const generated = useId();
  const group = name ?? `r${generated.replace(/:/g, '')}`;
  return (
    <fieldset className={`kit-radios${inline ? ' is-inline' : ''}${error ? ' is-invalid' : ''}`} aria-describedby={error ? `${group}-error` : undefined}>
      <legend className={hideLegend ? 'sr-only' : 'kit-field-label'}>{legend}</legend>
      <div className="kit-radios-list">
        {options.map((option) => (
          <label key={option.value} className={`kit-check-row${option.disabled ? ' is-disabled' : ''}`}>
            <input type="radio" name={group} value={option.value} checked={option.value === value} disabled={option.disabled}
              onChange={() => onChange(option.value)} />
            <span className="kit-check-text">
              <span className="kit-check-label">{option.label}</span>
              {option.description && <span className="kit-check-description">{option.description}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && <p className="kit-field-error" id={`${group}-error`}><AlertCircle size={15} aria-hidden="true" /><span>{error}</span></p>}
    </fieldset>
  );
}

/** Interrupteur (case à cocher au rôle `switch`) : libellé, précision, état lu « activé » ou « désactivé ». */
export function Switch({ label, description, checked, onChange, disabled, busy, id: given, className = '' }: {
  label: ReactNode; description?: ReactNode; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
  /** Enregistrement en cours : interrupteur figé, curseur d'attente. */
  busy?: boolean; id?: string; className?: string;
}) {
  const generated = useId();
  const id = given ?? `s${generated.replace(/:/g, '')}`;
  return (
    <label className={`kit-switch${checked ? ' is-on' : ''}${disabled || busy ? ' is-disabled' : ''}${busy ? ' is-busy' : ''} ${className}`.trim()} htmlFor={id}>
      <span className="kit-switch-text">
        <span className="kit-switch-label">{label}</span>
        {description && <span className="kit-switch-description" id={`${id}-description`}>{description}</span>}
      </span>
      <input id={id} type="checkbox" role="switch" className="kit-switch-input" checked={checked} disabled={disabled || busy}
        aria-describedby={description ? `${id}-description` : undefined} aria-busy={busy || undefined}
        onChange={(event) => onChange(event.target.checked)} />
      <span className="kit-switch-track" aria-hidden="true"><span className="kit-switch-thumb" /></span>
    </label>
  );
}

/** Choix segmenté avec libellé visible (2 à 4 options courtes). */
export function SegmentedField<T extends string>({ label, hint, options, value, onChange }: {
  label: string; hint?: ReactNode; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void;
}) {
  return (
    <div className="kit-field">
      <div className="kit-field-top"><span className="kit-field-label" aria-hidden="true">{label}</span></div>
      <Segmented label={label} options={options} value={value} onChange={onChange} />
      {hint && <div className="kit-field-foot"><div className="kit-field-messages"><p className="kit-field-hint">{hint}</p></div></div>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Dépôt de fichier
// ---------------------------------------------------------------------------------------------------------------------

const sizeText = (bytes: number) => bytes >= 1_048_576 ? `${(bytes / 1_048_576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`
  : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
export { sizeText as fileSizeText };

/**
 * Zone de dépôt d'un fichier : glisser-déposer ou choix au clavier (le vrai champ fichier reste dans la page), type et
 * taille contrôlés avant l'envoi, aperçu d'une image, « Remplacer » et « Retirer ». `onFile` reçoit le fichier accepté
 * (ou null au retrait) ; `onReject` le motif d'un refus (type, taille).
 */
export function FileDrop({ label, hint, accept, maxBytes, file, previewUrl, onFile, onReject, error, disabled, busy, progress,
  icon, cta = 'Choisir un fichier', id: given, optional, className = '' }: {
  label: ReactNode; hint?: ReactNode; accept?: string; maxBytes?: number; file: File | null; previewUrl?: string | null;
  onFile: (file: File | null) => void; onReject?: (message: string) => void; error?: ReactNode; disabled?: boolean; busy?: boolean;
  /** Progression d'un envoi (0 à 100). */
  progress?: number | null; icon?: ReactNode; cta?: string; id?: string; optional?: boolean; className?: string;
}) {
  const generated = useId();
  const id = given ?? `d${generated.replace(/:/g, '')}`;
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [ownPreview, setOwnPreview] = useState<string | null>(null);
  const image = file ? file.type.startsWith('image/') : Boolean(previewUrl);
  useEffect(() => {
    if (!file || !file.type.startsWith('image/') || previewUrl) { setOwnPreview(null); return; }
    const url = URL.createObjectURL(file);
    setOwnPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file, previewUrl]);
  const preview = previewUrl ?? ownPreview;

  const accepts = useCallback((candidate: File) => {
    if (accept) {
      const rules = accept.split(',').map((rule) => rule.trim().toLowerCase()).filter(Boolean);
      const name = candidate.name.toLowerCase();
      const type = candidate.type.toLowerCase();
      const ok = rules.some((rule) => rule.startsWith('.') ? name.endsWith(rule)
        : rule.endsWith('/*') ? type.startsWith(rule.slice(0, -1)) : type === rule);
      if (!ok) { onReject?.('Ce type de fichier n’est pas accepté.'); return false; }
    }
    if (maxBytes && candidate.size > maxBytes) { onReject?.(`Fichier trop lourd : ${sizeText(maxBytes)} au plus.`); return false; }
    return true;
  }, [accept, maxBytes, onReject]);

  function take(list: FileList | null) {
    const candidate = list?.[0];
    if (candidate && accepts(candidate)) onFile(candidate);
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    if (!disabled && !busy) take(event.dataTransfer.files);
  }
  const describedBy = [error ? `${id}-error` : '', hint ? `${id}-hint` : ''].filter(Boolean).join(' ') || undefined;
  const choose = () => input.current?.click();

  return (
    <div className={`kit-field kit-drop-field${error ? ' is-invalid' : ''} ${className}`.trim()}>
      <div className="kit-field-top">
        <label className="kit-field-label" htmlFor={id}>{label}{optional && <>{' '}<span className="kit-field-optional">Facultatif</span></>}</label>
      </div>
      <input ref={input} id={id} className="kit-drop-input" type="file" accept={accept} disabled={disabled || busy} aria-describedby={describedBy}
        aria-invalid={error ? true : undefined} onChange={(event: ChangeEvent<HTMLInputElement>) => { take(event.target.files); event.target.value = ''; }} />
      {file || previewUrl ? (
        <div className={`kit-drop-file${busy ? ' is-busy' : ''}`}>
          {image && preview ? <img className="kit-drop-thumb" src={preview} alt="" />
            : <span className="kit-drop-thumb is-icon" aria-hidden="true">{image ? <ImageIcon size={22} /> : <FileText size={22} />}</span>}
          <span className="kit-drop-meta">
            <strong>{file?.name ?? 'Fichier actuel'}</strong>
            {file && <small>{sizeText(file.size)}</small>}
            {progress !== null && progress !== undefined && (
              <span className="kit-drop-progress" role="progressbar" aria-label="Envoi du fichier" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Math.round(progress)}><span style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} /></span>
            )}
          </span>
          <span className="kit-drop-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={choose} disabled={disabled || busy}>
              <RefreshCw size={15} aria-hidden="true" /> Remplacer
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onFile(null)} disabled={disabled || busy}>
              <Trash2 size={15} aria-hidden="true" /> Retirer
            </button>
          </span>
        </div>
      ) : (
        <div className={`kit-drop${over ? ' is-over' : ''}${disabled ? ' is-disabled' : ''}`}
          onDragOver={(event) => { event.preventDefault(); if (!disabled) setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
          onClick={() => { if (!disabled) choose(); }}>
          <span className="kit-drop-icon" aria-hidden="true">{icon ?? <Upload size={22} />}</span>
          <span className="kit-drop-text">
            <strong>Glissez votre fichier ici</strong>
            <small>ou</small>
          </span>
          <button type="button" className="btn btn-outline btn-sm" onClick={(event) => { event.stopPropagation(); choose(); }} disabled={disabled}>
            {cta}
          </button>
        </div>
      )}
      {(error || hint) && (
        <div className="kit-field-foot"><div className="kit-field-messages">
          {error && <p className="kit-field-error" id={`${id}-error`}><AlertCircle size={15} aria-hidden="true" /><span>{error}</span></p>}
          {hint && <p className="kit-field-hint" id={`${id}-hint`}>{hint}</p>}
        </div></div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Mise en forme : étapes, sections, actions, envoi
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Étapes d'un formulaire en plusieurs temps : numéro, libellé, coche une fois faite ; une étape déjà atteinte se rouvre
 * (`onSelect`). Sur téléphone, seul le libellé de l'étape en cours reste affiché.
 */
export function FormSteps({ steps, current, reached = current, onSelect, label = 'Étapes du formulaire' }: {
  steps: string[]; current: number; reached?: number; onSelect?: (index: number) => void; label?: string;
}) {
  return (
    <nav className="kit-formsteps" aria-label={label}>
      <ol>
        {steps.map((step, index) => {
          const state = index < current ? 'is-done' : index === current ? 'is-current' : index <= reached ? 'is-reached' : '';
          const content = (
            <>
              <span className="kit-formsteps-dot" aria-hidden="true">{index < current ? <Check size={13} strokeWidth={2.75} /> : index + 1}</span>
              <span className="kit-formsteps-label">{step}</span>
              <span className="sr-only">{index < current ? ' (faite)' : index === current ? ' (en cours)' : ''}</span>
            </>
          );
          return (
            <li key={step} className={state} aria-current={index === current ? 'step' : undefined}>
              {onSelect && index !== current && index <= reached
                ? <button type="button" onClick={() => onSelect(index)}>{content}</button>
                : <span>{content}</span>}
            </li>
          );
        })}
      </ol>
      <p className="kit-formsteps-count" aria-hidden="true">Étape {current + 1} sur {steps.length}</p>
    </nav>
  );
}

/** Groupe de champs titré (fieldset et legend). */
export function FormSection({ title, description, children, className = '' }: { title: ReactNode; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <fieldset className={`kit-formsection ${className}`.trim()}>
      <legend className="kit-formsection-title">{title}</legend>
      {description && <p className="kit-formsection-description">{description}</p>}
      <div className="kit-formsection-body">{children}</div>
    </fieldset>
  );
}

/** Rangée des boutons d'un formulaire : à droite sur ordinateur, empilés sur téléphone (action principale en haut). */
export function FormActions({ children, align = 'end', className = '' }: { children: ReactNode; align?: 'end' | 'between' | 'start'; className?: string }) {
  return <div className={`kit-formactions is-${align} ${className}`.trim()}>{children}</div>;
}

/** Indicateur d'attente des boutons et des champs. */
export function Spinner({ light = false }: { light?: boolean }) {
  return <span className={`kit-spinner${light ? ' is-light' : ''}`} aria-hidden="true" />;
}

/**
 * Bouton d'envoi : pendant `busy`, il est figé, annoncé « occupé » et affiche `busyLabel` avec l'indicateur d'attente
 * (le libellé d'origine reste lu par les tests et les lecteurs d'écran tant que rien n'est en cours).
 */
export function SubmitButton({ busy = false, busyLabel = 'Enregistrement…', icon, children, variant = 'primary', size, block, disabled, type = 'submit',
  onClick, className = '', form }: {
  busy?: boolean; busyLabel?: ReactNode; icon?: ReactNode; children: ReactNode; variant?: 'primary' | 'danger' | 'outline' | 'soft';
  size?: 'sm' | 'lg'; block?: boolean; disabled?: boolean; type?: 'submit' | 'button'; onClick?: () => void; className?: string; form?: string;
}) {
  return (
    <button type={type} form={form} onClick={onClick} disabled={busy || disabled} aria-busy={busy || undefined}
      className={`btn btn-${variant}${size ? ` btn-${size}` : ''}${block ? ' btn-block' : ''} kit-submit ${className}`.trim()}>
      {busy ? <><Spinner light={variant === 'primary' || variant === 'danger'} />{busyLabel}</> : <>{icon}{children}</>}
    </button>
  );
}
