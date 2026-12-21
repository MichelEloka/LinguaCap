/**
 * Équivalences avec les certificats connus (EVO-019) : examens de même niveau, cités comme intitulés, sans logo ni lien.
 * La phrase d'avertissement suit toujours (décision Q18 de P2) et rien n'est rendu pour une liste vide. Une seule mention de
 * non-affiliation par écran : là où l'écran porte déjà la sienne (espace exercices, examen de passage), `disclaimer="indicative"`
 * garde seulement « Équivalence indicative : LinguaKlar ne délivre pas ces certificats. ».
 * - `inline` : une ligne « Niveau visé par les examens … (indicatif) », repliée au-delà de deux ou trois intitulés
 *   (« et 2 autres » ouvre la liste) : choix de l'objectif, carte d'un niveau du parcours, fiche élève ;
 * - `list` : les intitulés en lignes (organisme, portée, note) : espace exercices, examen de passage ;
 * - `details` : bloc repliable « Correspondance avec les certificats », fermé par défaut : vitrine.
 * `CertificateCorrespondence` donne en plus, dans un seul bloc repliable, la correspondance niveau par niveau d'une langue.
 *
 * Objectif « obtenir un certificat » (EVO-021, décision Q7 = B) : `CertificateGoalLine` (« Objectif : telc Deutsch B1 · session
 * le 14 mars », avertissement compris, jamais « certificat obtenu »), `CertificateSelect` (choix compact des formulaires de
 * contrat), `ExamDateField` (date facultative de la session) et `CertificateNotice` (phrase du TestDaF).
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Award, CalendarDays, ChevronDown, Info, X } from 'lucide-react';
import { sameCertificate, type CertificateChoice, type LevelCertificate } from '../integration/languages';
import type { TargetCertificate } from '../integration/v2';
import './certificate-equivalences.css';
import './certificate-goal.css';

export type CertificateVariant = 'inline' | 'list' | 'details';

/** Avertissement qui suit chaque affichage : jamais de promesse de certificat. */
export const certificateDisclaimer = 'Équivalence indicative. LinguaKlar n’est affilié à aucun organisme certificateur et ne délivre pas ces certificats.';
/** Avertissement court, sur un écran qui porte déjà la mention de non-affiliation. */
export const certificateNote = 'Équivalence indicative : LinguaKlar ne délivre pas ces certificats.';
export type CertificateDisclaimer = 'full' | 'indicative';
/** Mention d'une entrée `range` (TestDaF au B2). */
export const rangeLabel = 'couvre plusieurs niveaux';
const rangeBadge = 'Couvre plusieurs niveaux';

const compactQuery = '(max-width: 640px)';

/** Petit écran : la ligne `inline` garde deux intitulés au lieu de trois. */
function useCompact() {
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(compactQuery).matches === true);
  useEffect(() => {
    const media = window.matchMedia?.(compactQuery);
    if (!media) return undefined;
    const change = () => setCompact(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return compact;
}

const usable = (certificates: readonly LevelCertificate[] | null | undefined) => (certificates ?? []).filter((item) => item.name.trim());

/** « A, B et C ». */
function joinNames(names: readonly string[]) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}` : names[0] ?? '';
}

function Disclaimer({ compact = false, kind = 'full' }: { compact?: boolean; kind?: CertificateDisclaimer }) {
  return (
    <p className={`ceq-disclaimer${compact ? ' is-compact' : ''}`}>
      <Info size={13} aria-hidden="true" /><span>{kind === 'full' ? certificateDisclaimer : certificateNote}</span>
    </p>
  );
}

/** Lignes d'intitulés : nom, organisme, portée et note. */
function CertificateRows({ certificates }: { certificates: readonly LevelCertificate[] }) {
  return (
    <ul className="ceq-rows lc-stagger">
      {certificates.map((item) => (
        <li key={item.name} className="ceq-row">
          <span className="ceq-row-icon" aria-hidden="true"><Award size={15} /></span>
          <span className="ceq-row-main">
            <span className="ceq-name">{item.name}</span>
            <span className="ceq-meta">
              {item.issuer && <span className="ceq-issuer">{item.issuer}</span>}
              {item.coverage === 'range' && <span className="ceq-range">{rangeBadge}</span>}
            </span>
            {item.note && <small className="ceq-note">{item.note}</small>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Ligne courte : « Niveau visé par les examens A, B et C (indicatif) », « et 2 autres » au-delà. */
function InlineEquivalences({ certificates, levelCode, className, dark, disclaimer }: {
  certificates: LevelCertificate[]; levelCode: string; className: string; dark: boolean; disclaimer: CertificateDisclaimer;
}) {
  const compact = useCompact();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const visible = compact ? 2 : 3;
  // Un seul intitulé caché ne mérite pas un bouton : il est cité.
  const shown = certificates.length <= visible + 1 && !compact ? certificates : certificates.slice(0, visible);
  const hidden = certificates.length - shown.length;
  const label = (item: LevelCertificate) => (item.coverage === 'range' ? `${item.name} (${rangeLabel})` : item.name);
  const names = shown.map(label);
  return (
    <div className={`ceq is-inline${dark ? ' is-dark' : ''}${className}`} data-level={levelCode}>
      <p className="ceq-line">
        <Award size={15} strokeWidth={1.75} aria-hidden="true" className="ceq-line-icon" />
        <span>
          Niveau visé par les examens <span className="ceq-names">{hidden ? names.join(', ') : joinNames(names)}</span>
          {hidden > 0 && (<>
            {' '}
            <button type="button" className="ceq-more" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((value) => !value)}>
              {open ? 'masquer' : `et ${hidden} ${hidden > 1 ? 'autres' : 'autre'}`}
            </button>
          </>)}
          {' '}<span className="ceq-hint"><span className="sr-only">(</span>indicatif<span className="sr-only">)</span></span>
        </span>
      </p>
      {hidden > 0 && open && <div id={listId} className="ceq-expanded"><CertificateRows certificates={certificates} /></div>}
      <Disclaimer compact kind={disclaimer} />
    </div>
  );
}

/**
 * Bloc repliable d'un niveau. Le contenu n'est rendu qu'une fois ouvert : l'avertissement n'est pas en double dans la page
 * tant que le bloc est fermé (l'écran garde déjà sa propre mention de non-affiliation).
 */
function DetailsEquivalences({ certificates, levelCode, className, dark, defaultOpen, disclaimer }: {
  certificates: LevelCertificate[]; levelCode: string; className: string; dark: boolean; defaultOpen: boolean; disclaimer: CertificateDisclaimer;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className={`ceq is-details${dark ? ' is-dark' : ''}${className}`} open={defaultOpen || undefined} data-level={levelCode}
      onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="ceq-summary-icon" aria-hidden="true"><Award size={16} /></span>
        <span className="ceq-summary-text">Correspondance avec les certificats<small>Niveau {levelCode} · {certificates.length} {certificates.length > 1 ? 'examens' : 'examen'}</small></span>
        <ChevronDown size={18} aria-hidden="true" className="ceq-chevron" />
      </summary>
      {open && <div className="ceq-body"><CertificateRows certificates={certificates} /><Disclaimer kind={disclaimer} /></div>}
    </details>
  );
}

/**
 * Équivalences d'un niveau. `certificates` vient de `LanguageLevel.certificates` ou de `PublicLanguageLevel.certificates`
 * (integration/languages.ts) ; `levelCode` sert aux titres (« Examens de niveau B1 »). `dark` : gardé pour compatibilité,
 * même rendu clair (la charte « Cahier » n'a plus de fond sombre).
 */
export function CertificateEquivalences({ certificates, levelCode, variant, className = '', dark = false, defaultOpen = false, title, disclaimer = 'full' }: {
  certificates: readonly LevelCertificate[] | null | undefined;
  levelCode: string;
  variant: CertificateVariant;
  className?: string;
  dark?: boolean;
  /** `details` : ouvert au premier affichage (fermé par défaut). */
  defaultOpen?: boolean;
  /** `list` : titre du bloc (« Examens de niveau B1 » par défaut). */
  title?: string;
  /** `indicative` : l'écran porte déjà la mention de non-affiliation ; seule la nature indicative est rappelée. */
  disclaimer?: CertificateDisclaimer;
}) {
  const list = usable(certificates);
  if (!list.length) return null;
  const extra = className ? ` ${className}` : '';
  if (variant === 'inline') return <InlineEquivalences certificates={list} levelCode={levelCode} className={extra} dark={dark} disclaimer={disclaimer} />;
  if (variant === 'details') {
    return <DetailsEquivalences certificates={list} levelCode={levelCode} className={extra} dark={dark} defaultOpen={defaultOpen} disclaimer={disclaimer} />;
  }
  return (
    <section className={`ceq is-list${dark ? ' is-dark' : ''}${extra}`} aria-label={`Équivalences indicatives du niveau ${levelCode}`} data-level={levelCode}>
      <p className="ceq-title"><Award size={16} aria-hidden="true" /><span>{title ?? `Examens de niveau ${levelCode}`}</span></p>
      <CertificateRows certificates={list} />
      <Disclaimer kind={disclaimer} />
    </section>
  );
}

/**
 * Correspondance niveau par niveau d'une langue (vitrine) : un seul bloc repliable, une ligne par niveau qui a des
 * équivalences, l'avertissement une fois. Rien si aucun niveau n'en a.
 */
export function CertificateCorrespondence({ levels, defaultOpen = false, dark = false, className = '' }: {
  levels: readonly { code: string; title?: string; certificates?: readonly LevelCertificate[] | null }[];
  defaultOpen?: boolean;
  dark?: boolean;
  className?: string;
}) {
  const rows = levels.map((level) => ({ ...level, list: usable(level.certificates) })).filter((level) => level.list.length);
  if (!rows.length) return null;
  return (
    <details className={`ceq is-details is-table${dark ? ' is-dark' : ''}${className ? ` ${className}` : ''}`} open={defaultOpen || undefined}>
      <summary>
        <span className="ceq-summary-icon" aria-hidden="true"><Award size={16} /></span>
        <span className="ceq-summary-text">Correspondance avec les certificats<small>{rows.map((level) => level.code).join(' · ')}</small></span>
        <ChevronDown size={18} aria-hidden="true" className="ceq-chevron" />
      </summary>
      <div className="ceq-body">
        <dl className="ceq-table lc-stagger">
          {rows.map((level) => (
            <div key={level.code} className="ceq-table-row">
              <dt><span className="ceq-code">{level.code}</span></dt>
              <dd>
                <ul>
                  {level.list.map((item) => (
                    <li key={item.name}>
                      <span className="ceq-name">{item.name}</span>
                      {item.coverage === 'range' && <span className="ceq-range">{rangeLabel}</span>}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ))}
        </dl>
        <Disclaimer />
      </div>
    </details>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Objectif « obtenir un certificat » (EVO-021)
// ---------------------------------------------------------------------------------------------------------------------

/** Phrase sous un objectif TestDaF (B2 du catalogue, portée `range`) : le parcours s'arrête au B2. */
export const testDafNotice = 'Le TestDaF est souvent exigé au niveau TDN 4, proche du C1, que LinguaKlar ne propose pas encore : votre parcours vous mène au B2.';
/** Mention d'un certificat retenu que le catalogue ne propose plus. */
export const retiredText = '(n’est plus proposé)';
/** Avertissement d'un objectif certificat : LinguaKlar prépare, l'organisme délivre. */
export const certificateGoalNote = 'LinguaKlar prépare à cet examen sans le délivrer : l’inscription et la session se font auprès de l’organisme.';

type CertificateLike = Pick<TargetCertificate, 'name' | 'issuer'> & { format?: string | null; coverage?: string; levelCode?: string };

/** Phrase propre au certificat (TestDaF), null sinon. */
export function certificateNotice(certificate: CertificateLike | null | undefined): string | null {
  if (!certificate) return null;
  return certificate.format === 'testdaf' || /^testdaf/i.test(certificate.name.trim()) ? testDafNotice : null;
}

const pad = (value: number) => String(value).padStart(2, '0');
const parseDay = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
/** « 14 mars », avec l'année quand elle n'est pas l'année en cours (« 14 mars 2027 »). */
export function examDateText(iso: string, reference = new Date()): string {
  const date = parseDay(iso);
  const options: Intl.DateTimeFormatOptions = date.getFullYear() === reference.getFullYear() ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' };
  return new Intl.DateTimeFormat('fr-FR', options).format(date);
}
/** Lendemain d'un jour AAAA-MM-JJ (premier jour possible d'une session à venir). */
export function nextDay(iso: string): string {
  const date = parseDay(iso);
  date.setDate(date.getDate() + 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** « telc Deutsch B1 », suivi de « (n’est plus proposé) » si le catalogue l'a retiré. */
export function certificateName(certificate: Pick<TargetCertificate, 'name'> & { retired?: boolean }) {
  return certificate.retired ? `${certificate.name} ${retiredText}` : certificate.name;
}
/** « Objectif : telc Deutsch B1 · session le 14 mars » ; null pour un objectif de niveau. */
export function certificateGoalText(certificate: (Pick<TargetCertificate, 'name'> & { retired?: boolean }) | null | undefined, examDate?: string | null) {
  if (!certificate) return null;
  return `Objectif : ${certificateName(certificate)}${examDate ? ` · session le ${examDateText(examDate)}` : ''}`;
}

/**
 * Ligne « Objectif : telc Deutsch B1 · session le 14 mars » (en-têtes du parcours, accueil, contrat, fiche élève). Rien pour
 * un objectif de niveau. L'avertissement suit (`indicative` par défaut ; `none` là où l'écran le porte déjà juste à côté).
 */
export function CertificateGoalLine({ certificate, examDate, dark = false, disclaimer = 'indicative', className = '', children }: {
  certificate: TargetCertificate | null | undefined;
  examDate?: string | null;
  dark?: boolean;
  disclaimer?: 'full' | 'indicative' | 'goal' | 'none';
  className?: string;
  /** Complément sous la ligne (TestDaF, dernier examen blanc…). */
  children?: ReactNode;
}) {
  if (!certificate) return null;
  const note = disclaimer === 'full' ? certificateDisclaimer : disclaimer === 'goal' ? certificateGoalNote : certificateNote;
  return (
    <div className={`cg-line${dark ? ' is-dark' : ''}${className ? ` ${className}` : ''}`} data-certificate={certificate.format ?? undefined}>
      <p className="cg-line-text">
        <span className="cg-line-icon" aria-hidden="true"><Award size={15} /></span>
        <span>
          <span className="cg-line-label">Objectif : </span>
          <strong className="cg-line-name">{certificate.name}</strong>
          {certificate.retired && <span className="cg-retired"> {retiredText}</span>}
          {examDate && <span className="cg-line-session"> · session le <time dateTime={examDate}>{examDateText(examDate)}</time></span>}
        </span>
      </p>
      {children}
      {disclaimer !== 'none' && (
        <p className="ceq-disclaimer is-compact cg-line-note"><Info size={13} aria-hidden="true" /><span>{note}</span></p>
      )}
    </div>
  );
}

/** Phrase du TestDaF (ou d'un autre certificat qui dépasse le parcours), sous le choix. */
export function CertificateNotice({ certificate, className = '' }: { certificate: CertificateLike | null | undefined; className?: string }) {
  const notice = certificateNotice(certificate);
  if (!notice) return null;
  return (
    <p className={`cg-notice${className ? ` ${className}` : ''}`} role="note">
      <Info size={15} aria-hidden="true" /><span>{notice}</span>
    </p>
  );
}

/** Clé d'un choix de certificat (niveau, intitulé, organisme) pour les listes et les sélecteurs. */
export const certificateKey = (certificate: Pick<TargetCertificate, 'name' | 'issuer'> & { levelCode?: string }) =>
  `${certificate.levelCode ?? ''}|${certificate.name.trim()}|${certificate.issuer.trim()}`;

/**
 * Objectif d'un formulaire de contrat : « Un niveau (sans certificat) » ou un certificat des niveaux proposés, groupés par
 * niveau. Le certificat retenu reste proposé même s'il a quitté le catalogue (« n’est plus proposé »).
 */
export function CertificateSelect({ choices, value, onChange, current, label = 'Objectif', id, disabled = false }: {
  choices: readonly CertificateChoice[];
  value: CertificateLike | null;
  onChange: (choice: CertificateChoice | null) => void;
  /** Certificat en vigueur, gardé dans la liste même s'il n'est plus proposé. */
  current?: TargetCertificate | null;
  label?: string;
  id?: string;
  disabled?: boolean;
}) {
  const fallbackId = useId();
  const selectId = id ?? fallbackId;
  const list: CertificateChoice[] = [...choices];
  if (current && !list.some((choice) => sameCertificate(choice.certificate, current))) {
    list.push({ certificate: { name: current.name, issuer: current.issuer, coverage: 'level', note: '', ...(current.format ? { format: current.format } : {}) },
      levelCode: current.levelCode, level: { code: current.levelCode, title: current.levelCode, published: false, trackVersionId: null, plannedMinutes: null,
        moduleCount: 0, position: null, prerequisiteCode: null, certificates: [] } });
  }
  const groups = [...new Set(list.map((choice) => choice.levelCode))];
  const selected = value ? list.find((choice) => sameCertificate(choice.certificate, value)) : undefined;
  // « N'est plus proposé » seulement quand le catalogue est connu (liste non vide) : rien pendant le chargement.
  const retired = (choice: CertificateChoice) => Boolean(current && choices.length > 0 && sameCertificate(choice.certificate, current)
    && !choices.some((item) => sameCertificate(item.certificate, current)));
  return (
    <>
    <label className="cg-select" htmlFor={selectId}>
      <span className="cg-select-label">{label}</span>
      <select id={selectId} value={selected ? certificateKey({ ...selected.certificate, levelCode: selected.levelCode }) : ''} disabled={disabled}
        onChange={(event) => onChange(list.find((choice) => certificateKey({ ...choice.certificate, levelCode: choice.levelCode }) === event.target.value) ?? null)}>
        <option value="">Un niveau (sans certificat)</option>
        {groups.map((code) => (
          <optgroup key={code} label={`Certificats de niveau ${code}`}>
            {list.filter((choice) => choice.levelCode === code).map((choice) => (
              <option key={certificateKey({ ...choice.certificate, levelCode: code })} value={certificateKey({ ...choice.certificate, levelCode: code })}>
                {choice.certificate.name}{retired(choice) ? ` ${retiredText}` : ''}{choice.certificate.coverage === 'range' ? ` (${rangeLabel})` : ''}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
    {/* Certificat choisi : mention de non-affiliation sous le choix. */}
    {selected && <p className="ceq-disclaimer is-compact cg-select-note"><Info size={13} aria-hidden="true" /><span>{certificateDisclaimer}</span></p>}
    </>
  );
}

/**
 * Date facultative de la session d'examen (« si vous êtes déjà inscrit »), avec un bouton pour l'effacer. `error` : date
 * visée au-delà de la session, ou session trop proche ; `hint` remplace l'aide par défaut.
 */
export function ExamDateField({ value, onChange, min, label = 'Date de votre session d’examen', hint, error, id }: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  label?: string;
  hint?: ReactNode;
  error?: ReactNode;
  id?: string;
}) {
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  const helpId = `${inputId}-help`;
  return (
    <div className={`cg-date${error ? ' is-invalid' : ''}`}>
      <label className="cg-date-label" htmlFor={inputId}>
        <CalendarDays size={15} aria-hidden="true" /> {label} <span className="cg-optional">facultatif</span>
      </label>
      <div className="cg-date-row">
        <input id={inputId} type="date" value={value} min={min} aria-describedby={helpId} aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)} />
        {value && (
          <button type="button" className="icon-button cg-date-clear" aria-label="Effacer la date de session" onClick={() => onChange('')}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <p id={helpId} className={error ? 'cg-date-error' : 'cg-date-help'} role={error ? 'alert' : undefined}>
        {error ?? hint ?? 'Si vous êtes déjà inscrit : votre objectif sera fixé avant la session.'}
      </p>
    </div>
  );
}
