/**
 * Équivalences avec les certificats connus (EVO-019) : examens de même niveau, cités comme intitulés, sans logo ni lien.
 * La phrase d'avertissement suit toujours (décision Q18 de P2) et rien n'est rendu pour une liste vide. Une seule mention de
 * non-affiliation par écran : là où l'écran porte déjà la sienne (espace exercices, examen de passage), `disclaimer="indicative"`
 * garde seulement « Équivalence indicative : LinguaCap ne délivre pas ces certificats. ».
 * - `inline` : une ligne « Niveau visé par les examens … (indicatif) », repliée au-delà de deux ou trois intitulés
 *   (« et 2 autres » ouvre la liste) : choix de l'objectif, carte d'un niveau du parcours, fiche élève ;
 * - `list` : les intitulés en lignes (organisme, portée, note) : espace exercices, examen de passage ;
 * - `details` : bloc repliable « Correspondance avec les certificats », fermé par défaut : vitrine.
 * `CertificateCorrespondence` donne en plus, dans un seul bloc repliable, la correspondance niveau par niveau d'une langue.
 */
import { useEffect, useId, useState } from 'react';
import { Award, ChevronDown, Info } from 'lucide-react';
import type { LevelCertificate } from '../integration/languages';
import './certificate-equivalences.css';

export type CertificateVariant = 'inline' | 'list' | 'details';

/** Avertissement qui suit chaque affichage : jamais de promesse de certificat. */
export const certificateDisclaimer = 'Équivalence indicative. LinguaCap n’est affilié à aucun organisme certificateur et ne délivre pas ces certificats.';
/** Avertissement court, sur un écran qui porte déjà la mention de non-affiliation. */
export const certificateNote = 'Équivalence indicative : LinguaCap ne délivre pas ces certificats.';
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
        <Award size={15} aria-hidden="true" className="ceq-line-icon" />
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
 * (integration/languages.ts) ; `levelCode` sert aux titres (« Examens de niveau B1 »). `dark` : sur la toile bleu nuit.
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
