/**
 * Qualification d'un professeur pour enseigner (EVO-108 à EVO-111) : niveau certifié et niveaux enseignables (strictement
 * inférieurs), ou état du certificat attendu (en cours de vérification, à déposer, échéance passée) avec le compte à
 * rebours des 30 jours. `TeachingStatus` dans l'onglet « Certificats » du profil, `TeachingBanner` sur l'accueil du
 * professeur tant qu'il n'est pas certifié. EVO-142 : un professeur exempté du certificat voit « Exempté du certificat
 * (niveaux A1 à X) » ; avec aussi un certificat vérifié, les deux sont montrés.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlarmClock, FileUp, Hourglass, ShieldAlert, ShieldCheck, TimerOff } from 'lucide-react';
import {
  certificateDate, daysUntil, exemptionSpan, levelList, relativeDays, teachingSentence, type TeachingQualification,
} from '../../integration/language-certificates';
import './language-certificates.css';

/** Moins de 8 jours avant l'échéance : le ton passe à l'alerte. */
const URGENT_DAYS = 7;

/** « Échéance le 30 décembre 2026 · dans 9 jours », « Échéance passée le 19 décembre 2026 ». */
function Countdown({ deadline }: { deadline: string }) {
  const days = daysUntil(deadline);
  const Icon = days < 0 ? TimerOff : AlarmClock;
  return (
    <span className="lcert-countdown">
      <Icon size={15} aria-hidden="true" />
      {days < 0 ? `Échéance passée le ${certificateDate(deadline)}` : `Échéance le ${certificateDate(deadline)} · ${relativeDays(days)}`}
    </span>
  );
}

function tone(teaching: TeachingQualification) {
  if (teaching.status === 'qualified') return 'is-qualified';
  if (teaching.status === 'expired') return 'is-expired';
  const days = teaching.deadline ? daysUntil(teaching.deadline) : Infinity;
  if (teaching.status === 'missing' && days <= URGENT_DAYS) return 'is-urgent';
  return teaching.status === 'pending' ? 'is-pending' : 'is-missing';
}

/** « Exempté du certificat (niveaux A1 à B1) », « Exempté du certificat (niveau A1) ». */
export function exemptionLabel(level: string): string {
  return level === 'A1' ? 'Exempté du certificat (niveau A1)' : `Exempté du certificat (niveaux ${exemptionSpan(level)})`;
}

/** Titre et explication de chaque état, sans jargon. */
function texts(teaching: TeachingQualification, organization: string | null) {
  switch (teaching.status) {
    case 'qualified': {
      if (teaching.exemptUpTo && !teaching.level) {
        const levels = teaching.teachableLevels.length > 1 ? `les niveaux ${levelList(teaching.teachableLevels)}`
          : `le niveau ${teaching.teachableLevels[0] ?? teaching.exemptUpTo}`;
        return {
          title: exemptionLabel(teaching.exemptUpTo),
          body: `L’équipe LinguaKlar vous a exempté du certificat de langue : vous pouvez enseigner ${levels} et accueillir de nouveaux élèves.`,
        };
      }
      const source = teaching.source === 'linguaklar' ? 'Certificat LinguaKlar, délivré à la réussite de l’examen de passage.'
        : organization ? `Certificat ${organization} vérifié par LinguaKlar.` : 'Certificat vérifié par LinguaKlar.';
      return {
        title: `Certifié ${teaching.level ?? ''}`.trim(),
        body: `${source} ${teachingSentence(teaching.level)}`,
      };
    }
    case 'pending':
      return {
        title: 'Certificat en cours de vérification',
        body: 'L’équipe LinguaKlar le vérifie sur le site officiel de l’organisme. Jusqu’à l’échéance, vous restez dans l’annuaire et pouvez accueillir de nouveaux élèves.',
      };
    case 'expired':
      return {
        title: 'Échéance passée : certificat à faire vérifier',
        body: 'Vous gardez vos élèves actuels, mais vous n’apparaissez plus dans l’annuaire et ne prenez plus de nouveaux élèves. Déposez un certificat de niveau B1 au moins : dès qu’il est vérifié, tout revient.',
      };
    default:
      return {
        title: 'Déposez un certificat de langue',
        body: 'Pour enseigner sur LinguaKlar, il faut un certificat d’allemand de niveau B1 au moins (Goethe-Institut, telc, ÖSD, TestDaF, DSH). Sans certificat vérifié à l’échéance, vous gardez vos élèves mais quittez l’annuaire et n’en prenez plus de nouveaux.',
      };
  }
}

const icons = { pending: Hourglass, missing: FileUp, expired: ShieldAlert } as const;

export function TeachingStatus({ teaching, organization = null, action }: {
  teaching: TeachingQualification; organization?: string | null; action?: ReactNode;
}) {
  const { title, body } = texts(teaching, organization);
  const exemptOnly = teaching.status === 'qualified' && Boolean(teaching.exemptUpTo) && !teaching.level;
  const Icon = exemptOnly ? ShieldCheck : teaching.status === 'qualified' ? null : icons[teaching.status];
  // Certificat vérifié et exemption : la qualification la plus favorable s'applique, l'exemption est rappelée.
  const alsoExempt = teaching.status === 'qualified' && !exemptOnly && teaching.exemptUpTo;
  return (
    <div className={`lcert-qualification ${tone(teaching)}`} role="status" aria-label="Qualification pour enseigner">
      <span className={`lcert-level${Icon ? ' is-empty' : ''}`} aria-hidden="true">{Icon ? <Icon size={22} /> : teaching.level}</span>
      <div className="lcert-qualification-text">
        <strong>{title}</strong>
        <p>{body}</p>
        {alsoExempt && (
          <p className="lcert-exemption"><ShieldCheck size={15} aria-hidden="true" />{exemptionLabel(alsoExempt)}</p>
        )}
        {teaching.status === 'qualified' && teaching.teachableLevels.length > 0 && (
          <ul className="lcert-levels" aria-label="Niveaux que vous pouvez enseigner">
            {teaching.teachableLevels.map((level) => <li key={level}>{level}</li>)}
          </ul>
        )}
        {teaching.status !== 'qualified' && teaching.deadline && <Countdown deadline={teaching.deadline} />}
        {action && <div className="lcert-actions">{action}</div>}
      </div>
    </div>
  );
}

/** Bandeau de l'accueil du professeur : rien une fois certifié. */
export function TeachingBanner({ teaching }: { teaching: TeachingQualification | null | undefined }) {
  if (!teaching || teaching.status === 'qualified') return null;
  return (
    <section className="lcert-banner" aria-label="Certificat de langue">
      <TeachingStatus teaching={teaching} action={(
        <Link className="btn btn-primary btn-sm" to="/espace/profil?onglet=certificats">
          {teaching.status === 'pending' ? 'Voir mon certificat' : 'Déposer un certificat'}
        </Link>
      )} />
    </section>
  );
}
