/**
 * Consignes en allemand, traduisibles (EVO-128).
 *
 * Chaque consigne arrive en français (`prompt`, `title`, `hint`, `description`, `instructions`) avec, s'il y en a une, sa
 * version allemande (`promptDe`, `titleDe`, `hintDe`, `descriptionDe`, `instructionsDe`). L'élève choisit au début de
 * chaque cours (module) les consignes en allemand ou en français ; par défaut A1 en français, A2 et plus en allemand,
 * ou son réglage général du profil. Le choix est gardé par cours, sur tous ses appareils
 * (`GET`/`PUT /learning/instruction-language`), et une copie locale sert hors ligne.
 *
 * En allemand, chaque consigne a un bouton « Traduire » qui montre le français dessous, sans quitter l'exercice. Une
 * consigne sans version allemande s'affiche en français, sans bouton. Un texte long (`descriptionDe`, `instructionsDe`)
 * ne traduit que ses paragraphes de tête : ils remplacent en allemand ceux de même rang, la suite est commune. Un texte
 * encore marqué « allemand [fr] français » (contenu importé avant EVO-128) garde l'affichage de bilingual.tsx.
 */
import { createContext, useContext, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Languages } from 'lucide-react';
import { Card, Segmented } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { BilingualText } from './bilingual';
import { LessonContent } from './LessonContent';
import './consignes.css';

export type ConsigneLanguage = 'de' | 'fr';
export type ConsigneSetting = 'auto' | ConsigneLanguage;
/** Réponse de GET /learning/instruction-language : réglage général et choix par cours ou par examen. */
export interface InstructionLanguages { general: ConsigneSetting; scopes: Record<string, ConsigneLanguage> }

const ROUTE = '/learning/instruction-language';
const LOCAL = 'lc-consignes';
const EMPTY: InstructionLanguages = { general: 'auto', scopes: {} };
const SCOPE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Langue par défaut d'un niveau : A1 (ou niveau inconnu) en français, A2 et plus en allemand. */
export function levelDefault(levelCode?: string | null): ConsigneLanguage {
  const code = (levelCode ?? '').trim().toUpperCase();
  return !code || code === 'A1' ? 'fr' : 'de';
}

/** Portée d'un choix : identifiant du module, sinon « exam-a2 », « mock-b1 »… ; null si l'identifiant n'est pas valide. */
export function consigneScope(value?: string | null): string | null {
  const scope = (value ?? '').trim().toLowerCase();
  return scope && scope.length <= 80 && SCOPE.test(scope) ? scope : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Choix de l'élève : serveur, copie locale et abonnés
// ---------------------------------------------------------------------------------------------------------------------

function valid(value: unknown): InstructionLanguages | null {
  if (!value || typeof value !== 'object') return null;
  const { general, scopes } = value as Partial<InstructionLanguages>;
  if (general !== 'auto' && general !== 'de' && general !== 'fr') return null;
  const clean: Record<string, ConsigneLanguage> = {};
  for (const [scope, language] of Object.entries(scopes && typeof scopes === 'object' ? scopes : {})) {
    if ((language === 'de' || language === 'fr') && consigneScope(scope)) clean[scope] = language;
  }
  return { general, scopes: clean };
}

function readLocal(): InstructionLanguages {
  try {
    return valid(JSON.parse(window.localStorage.getItem(LOCAL) ?? 'null')) ?? EMPTY;
  } catch {
    return EMPTY;
  }
}

let current: InstructionLanguages = typeof window === 'undefined' ? EMPTY : readLocal();
let loadedFor: string | null = null;
/** Choix en cours d'envoi : une lecture arrivée entre-temps ne les écrase pas. */
let pending = 0;
const listeners = new Set<() => void>();

function publish(next: InstructionLanguages) {
  current = next;
  try { window.localStorage.setItem(LOCAL, JSON.stringify(next)); } catch { /* stockage indisponible : choix gardé pour cette page */ }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Lit les choix de l'élève une fois par session ; hors ligne ou sans la route, la copie locale reste. */
export function loadInstructionLanguages(token?: string | null) {
  if (!token || loadedFor === token) return;
  loadedFor = token;
  requestApi<InstructionLanguages>(ROUTE, token).then((value) => {
    const checked = valid(value);
    if (checked && !pending) publish(checked);
  }, () => { loadedFor = null; });
}

/**
 * Enregistre un choix : scope null pour le réglage général (auto, de, fr), sinon un cours ou un examen (de, fr ; auto le
 * retire). Appliqué tout de suite ; si le serveur ne répond pas, il reste dans cet appareil.
 */
export async function chooseInstructionLanguage(token: string | null | undefined, scope: string | null, language: ConsigneSetting) {
  const next: InstructionLanguages = { general: current.general, scopes: { ...current.scopes } };
  if (!scope) next.general = language;
  else if (language === 'auto') delete next.scopes[scope];
  else next.scopes[scope] = language;
  publish(next);
  if (!token) return next;
  pending++;
  try {
    const saved = valid(await requestApi<InstructionLanguages>(ROUTE, token, { method: 'PUT', body: { scope: scope ?? '', language } }));
    if (saved && pending === 1) publish(saved);
    return saved ? current : null;
  } catch {
    return null; /* choix gardé dans cet appareil */
  } finally {
    pending--;
  }
}

/** Choix de l'élève, relus du serveur à la première utilisation. */
export function useInstructionLanguages(token?: string | null): InstructionLanguages {
  useEffect(() => { loadInstructionLanguages(token); }, [token]);
  return useSyncExternalStore(subscribe, () => current, () => current);
}

/** Langue d'un cours : son choix propre, sinon le réglage général, sinon le défaut du niveau. */
export function languageOf(value: InstructionLanguages, scope: string | null, levelCode?: string | null) {
  const own = scope ? value.scopes[scope] : undefined;
  if (own) return { language: own, chosen: true };
  return { language: value.general === 'auto' ? levelDefault(levelCode) : value.general, chosen: false };
}

/**
 * Langue des consignes d'un cours (module, examen) et choix de l'élève pour ce cours.
 * scope : identifiant du module ou de l'examen (null : réglage général seulement, sans choix propre).
 */
export function useConsigneScope(token: string | null | undefined, scope: string | null | undefined, levelCode?: string | null) {
  const value = useInstructionLanguages(token);
  const key = consigneScope(scope);
  const { language, chosen } = languageOf(value, key, levelCode);
  return {
    language, chosen, scope: key, levelCode: levelCode ?? null,
    choose: (next: ConsigneLanguage) => { void chooseInstructionLanguage(token, key, next); },
  };
}
export type ConsigneScope = ReturnType<typeof useConsigneScope>;

// ---------------------------------------------------------------------------------------------------------------------
// Langue courante (contexte) et affichage des consignes
// ---------------------------------------------------------------------------------------------------------------------

const LanguageContext = createContext<ConsigneLanguage | null>(null);

/** Langue des consignes de tout ce qui est rendu dessous (séance, activité, examen). Sans fournisseur : français. */
export function ConsigneLanguageProvider({ language, children }: { language: ConsigneLanguage; children: ReactNode }) {
  return <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>;
}

/** Langue des consignes affichées ici : celle du cours, ou le français hors d'un cours. */
export function useConsigneLanguage(): ConsigneLanguage {
  return useContext(LanguageContext) ?? 'fr';
}

const filled = (value?: string | null) => Boolean(value && value.trim());

/** Texte d'un titre ou d'une aide dans la langue des consignes (sans bouton « Traduire »). */
export function useConsigneText() {
  const language = useConsigneLanguage();
  return (fr: string, de?: string | null) => (language === 'de' && filled(de) ? (de as string) : fr);
}

/** Bouton « Traduire » et texte français replié dessous (éléments en ligne : se place dans une légende ou un titre). */
function Translation({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className={`bi-help cs-translate${open ? ' is-open' : ''}`}>
      <button type="button" className="bi-help-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        <Languages size={14} aria-hidden="true" />
        <span>Traduire</span>
      </button>
      <span id={id} className="bi-help-body cs-fr" lang="fr" hidden={!open}>{children}</span>
    </span>
  );
}

/**
 * Consigne courte (énoncé, consigne de mission) : en allemand avec « Traduire » quand l'élève a choisi l'allemand et
 * qu'elle a une version allemande ; sinon le français (marqueurs « [fr] » anciens rendus par BilingualText).
 */
export function Consigne({ fr, de, className }: { fr: string | null | undefined; de?: string | null; className?: string }) {
  const language = useConsigneLanguage();
  if (language !== 'de' || !filled(de)) return <BilingualText text={fr} className={className} />;
  return (
    <span className={`cs${className ? ` ${className}` : ''}`}>
      <span className="cs-de" lang="de">{de}</span>
      {filled(fr) && <Translation>{fr}</Translation>}
    </span>
  );
}

/** Paragraphes d'un texte (séparés par une ligne vide). */
const paragraphsOf = (text: string) => text.replace(/\r/g, '').split(/\n[ \t]*\n/);

/**
 * Texte long (description d'un exercice ou d'une mission, consigne d'une partie d'examen) : en allemand, les paragraphes
 * de tête de `de` remplacent ceux du français, suivis de « Traduire » (les lignes françaises propres à la consigne), puis
 * de la suite commune. render : rendu d'un texte (LessonContent par défaut).
 */
export function ConsigneText({ fr, de, render }: {
  fr: string | null | undefined; de?: string | null; render?: (text: string) => ReactNode;
}) {
  const language = useConsigneLanguage();
  const show = render ?? ((text: string) => <LessonContent text={text} />);
  if (!fr) return null;
  if (language !== 'de' || !filled(de)) return <>{show(fr)}</>;
  const lead = paragraphsOf((de as string).trim());
  const french = paragraphsOf(fr);
  const head = french.slice(0, lead.length).join('\n\n');
  const rest = french.slice(lead.length).join('\n\n').trim();
  // Seules les lignes propres au français sont à traduire : un document cité dans la consigne est déjà affiché.
  const shown = new Set(lead.join('\n').split('\n').map((line) => line.trim()));
  const translation = head.split('\n').filter((line) => line.trim() && !shown.has(line.trim())).join('\n');
  return (
    <>
      <div className="cs-block" lang="de">{show(lead.join('\n\n'))}</div>
      {translation && <div className="cs-block-fr"><Translation>{translation}</Translation></div>}
      {rest && show(rest)}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Choix au début d'un cours et réglage du profil
// ---------------------------------------------------------------------------------------------------------------------

const languageLabels: Record<ConsigneLanguage, string> = { de: 'en allemand', fr: 'en français' };
const choiceOptions: { value: ConsigneLanguage; label: string }[] = [
  { value: 'de', label: 'Consignes en allemand' },
  { value: 'fr', label: 'Consignes en français' },
];

/**
 * Choix « Consignes en allemand / en français » d'un cours. Tant que l'élève n'a pas choisi pour ce cours, il est mis en
 * avant avec la langue par défaut ; ensuite il reste discret, modifiable à tout moment.
 */
export function ConsigneChoice({ state, label = 'ce cours' }: { state: ConsigneScope; label?: string }) {
  const id = useId();
  const level = state.levelCode ? state.levelCode.toUpperCase() : null;
  const hint = state.chosen
    ? 'Modifiable à tout moment. En allemand, « Traduire » montre le français sous chaque consigne.'
    : `${level ? `Au niveau ${level}, les consignes sont ${languageLabels[levelDefault(level)]} par défaut.` : ''} En allemand, « Traduire » montre le français sous chaque consigne.`.trim();
  return (
    <section className={`cs-choice${state.chosen ? '' : ' is-new'}`} aria-labelledby={id}>
      <span className="cs-choice-icon" aria-hidden="true"><Languages size={18} /></span>
      <div className="cs-choice-text">
        <strong id={id}>{state.chosen ? `Consignes de ${label}` : `Dans quelle langue voulez-vous les consignes de ${label} ?`}</strong>
        <small>{hint}</small>
      </div>
      <Segmented label={`Langue des consignes de ${label}`} options={choiceOptions} value={state.language} onChange={state.choose} />
    </section>
  );
}

const settingOptions: { value: ConsigneSetting; label: string; detail: string }[] = [
  { value: 'auto', label: 'Selon le niveau', detail: 'A1 en français, A2 et plus en allemand.' },
  { value: 'de', label: 'Toujours en allemand', detail: 'Avec « Traduire » sous chaque consigne.' },
  { value: 'fr', label: 'Toujours en français', detail: 'Les consignes restent en français à tous les niveaux.' },
];

/** Réglage général du profil : langue des consignes des cours que l'élève n'a pas réglés lui-même. */
export function InstructionLanguageCard({ token }: { token: string }) {
  const value = useInstructionLanguages(token);
  const name = useId();
  const own = Object.keys(value.scopes).length;
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'local'>('idle');
  async function choose(setting: ConsigneSetting) {
    setStatus('saving');
    setStatus((await chooseInstructionLanguage(token, null, setting)) ? 'saved' : 'local');
  }
  return (
    <Card title="Langue des consignes" icon={<Languages size={18} />}
      description="Langue des consignes des exercices, des séances et des examens. Au début de chaque cours, vous pouvez aussi choisir pour ce cours seulement.">
      <fieldset className="cs-setting">
        <legend className="sr-only">Langue des consignes</legend>
        {settingOptions.map((option) => (
          <label key={option.value} className={`cs-setting-option${value.general === option.value ? ' is-checked' : ''}`}>
            <input type="radio" name={name} value={option.value} checked={value.general === option.value}
              onChange={() => void choose(option.value)} />
            <span><strong>{option.label}</strong><small>{option.detail}</small></span>
          </label>
        ))}
      </fieldset>
      <p className="cs-setting-status" role="status">
        {status === 'saved' ? 'Réglage enregistré.' : status === 'local' ? 'Réglage gardé sur cet appareil : il n’a pas pu être enregistré sur votre compte.' : ''}
      </p>
      {own > 0 && (
        <p className="cs-setting-own">
          {own === 1 ? 'Un cours garde le choix fait à son début.' : `${own} cours gardent le choix fait à leur début.`}
          {' '}<button type="button" className="btn btn-ghost btn-sm" onClick={() => {
            for (const scope of Object.keys(value.scopes)) void chooseInstructionLanguage(token, scope, 'auto');
          }}>Appliquer ce réglage à tous les cours</button>
        </p>
      )}
    </Card>
  );
}
