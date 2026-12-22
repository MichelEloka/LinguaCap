/**
 * Éléments partagés de l'annuaire (EVO-023) : fiche d'un professeur telle que la voient les élèves (carte de la grille,
 * aperçu du professeur dans son profil), pastille de disponibilité, libellés et dates. École du professeur, avec son
 * logo et son nom (EVO-105).
 */
import { BadgeCheck, BookOpenCheck, CalendarHeart, Hourglass, Send } from 'lucide-react';
import { LanguageFlag } from '../../components/LanguagePicker';
import { Avatar } from '../../design/kit';
import { languageName } from '../../domain/languages';
import { schoolColorSwatches } from '../../design/palette';
import {
  availabilityLabels, certificationLabel, courseModeLabels, sinceLabel, type DirectoryCertification, type DirectorySchool, type DirectoryTeacher,
} from '../../integration/directory';
import { gradingDelayLabels } from '../../integration/v2';
import { ReviewSummary } from './teacher-reviews';
import { TitlePendingMention } from '../certificates/teacher-title';
import './directory.css';
import '../certificates/language-certificates.css';

/** Niveau certifié et sa source (EVO-108 à EVO-111) : « Certifié B2 · Goethe-Institut ». */
export function CertificationTag({ certification }: { certification: DirectoryCertification }) {
  return (
    <span className="dir-certified" title="Certificat de langue vérifié par LinguaKlar">
      <BadgeCheck size={13} aria-hidden="true" />{certificationLabel(certification)}
    </span>
  );
}

/** « Professeur d’allemand », « Professeur d’allemand et d’anglais » (élision devant une voyelle). */
export function teacherTitle(languageIds: readonly string[]) {
  const names = languageIds.map((id) => {
    const name = languageName(id).toLowerCase();
    return `${/^[aeiouyéèêh]/i.test(name) ? 'd’' : 'de '}${name}`;
  });
  return names.length ? `Professeur ${names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}` : names[0]}` : 'Professeur';
}

export const delayText = (teacher: Pick<DirectoryTeacher, 'gradingDelayHours'>) =>
  teacher.gradingDelayHours ? `Corrige ${gradingDelayLabels[teacher.gradingDelayHours].toLowerCase()}` : 'Délai de correction à préciser';

export const longDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
export const longDateYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
/** « 10 décembre », avec l'année si elle diffère de l'année en cours. */
export function dayLabel(iso: string) {
  const date = new Date(iso);
  return (date.getFullYear() === new Date().getFullYear() ? longDate : longDateYear).format(date);
}
/** « aujourd’hui », « hier », « il y a 3 jours ». */
export function agoLabel(iso: string, now = Date.now()) {
  const days = Math.floor((now - Date.parse(iso)) / 86_400_000);
  return days <= 0 ? 'aujourd’hui' : days === 1 ? 'hier' : `il y a ${days} jours`;
}
/** « 3 h par semaine », « 1 h 30 par semaine », « 45 min par semaine ». */
export function weeklyLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const time = hours ? `${hours} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}` : `${rest} min`;
  return `${time} par semaine`;
}

export function AvailabilityPill({ availability }: { availability: DirectoryTeacher['availability'] }) {
  return <span className={`dir-availability${availability === 'few' ? ' is-few' : ''}`}><i aria-hidden="true" />{availabilityLabels[availability]}</span>;
}

/** École du professeur (EVO-105) : logo, ou initiale sur la couleur de l'école, puis le nom. */
export function DirectorySchoolTag({ school, large = false }: { school: DirectorySchool; large?: boolean }) {
  return (
    <span className={`dir-school${large ? ' is-large' : ''}`}>
      {school.logoUrl
        ? <span className="dir-school-mark has-logo" aria-hidden="true"><img src={school.logoUrl} alt="" /></span>
        : <span className="dir-school-mark" style={{ background: schoolColorSwatches[school.color] }} aria-hidden="true">{school.name.trim().charAt(0).toUpperCase()}</span>}
      <span className="sr-only">École : </span>
      <span className="dir-school-name" translate="no">{school.name}</span>
    </span>
  );
}

/**
 * Fiche d'annuaire en carte : photo ronde, nom, langues, disponibilité, niveaux (le niveau filtré en avant), délai de correction,
 * construction des cours, ancienneté et début de la présentation. Avec `onOpen`, toute la carte ouvre la fiche complète.
 * Aucun avis, aucun tarif (décision Q3).
 */
export function DirectoryTeacherCard({ teacher, onOpen, highlight, requested, as: Tag = 'article', heading: Heading = 'h2' }: {
  teacher: DirectoryTeacher; onOpen?: () => void; highlight?: string | null; requested?: boolean; as?: 'article' | 'section'; heading?: 'h2' | 'h3';
}) {
  const since = sinceLabel(teacher.since);
  return (
    <Tag className={`dir-card${onOpen ? ' is-interactive' : ''}${requested ? ' is-requested' : ''}`} aria-label={`Fiche de ${teacher.displayName}`}>
      <header className="dir-card-head">
        <span className="dir-card-avatar"><Avatar name={teacher.displayName} src={teacher.photoUrl} size={56} /></span>
        <div className="dir-card-id">
          <Heading className="dir-card-name">{teacher.displayName}</Heading>
          <span className="dir-card-title">
            {teacher.languages.length > 0 && <span className="dir-flags">{teacher.languages.slice(0, 3).map((id) => <LanguageFlag key={id} languageId={id} />)}</span>}
            {teacherTitle(teacher.languages)}
          </span>
          {teacher.school && <DirectorySchoolTag school={teacher.school} />}
        </div>
      </header>
      <div className="dir-card-body">
        {teacher.learners !== undefined && (
          <div className="dir-card-rating">
            <ReviewSummary average={teacher.average ?? null} count={teacher.reviewCount ?? 0} learners={teacher.learners} compact />
          </div>
        )}
        <div className="dir-card-meta">
          {requested
            ? <span className="dir-availability is-requested"><Send size={12} aria-hidden="true" />Demande envoyée</span>
            : <AvailabilityPill availability={teacher.availability} />}
          {teacher.testAccount && <span className="badge badge-neutral dir-test-account">Compte de test</span>}
          {/* EVO-142 : pendant le délai de 30 jours, la mention remplace le badge « Certifié ». */}
          {teacher.certificatePending ? <TitlePendingMention />
            : teacher.certification && <CertificationTag certification={teacher.certification} />}
          {teacher.levels.length > 0 && (
            <ul className="dir-levels" aria-label="Niveaux enseignés">
              {teacher.levels.map((level) => <li key={level} className={`dir-level${highlight === level ? ' is-match' : ''}`}>{level}</li>)}
            </ul>
          )}
        </div>
        <ul className="dir-facts">
          <li><Hourglass size={15} aria-hidden="true" />{delayText(teacher)}</li>
          {teacher.courseCreationMode && <li><BookOpenCheck size={15} aria-hidden="true" />{courseModeLabels[teacher.courseCreationMode]}</li>}
          {since && <li><CalendarHeart size={15} aria-hidden="true" />{since}</li>}
        </ul>
        <p className={`dir-bio${teacher.bio.trim() ? '' : ' is-empty'}`}><span>{teacher.bio.trim() || 'Présentation à venir.'}</span></p>
        {onOpen && (
          <button type="button" className="btn btn-outline btn-sm dir-card-open" onClick={onOpen} aria-label={`Voir la fiche de ${teacher.displayName}`}>
            Voir la fiche
          </button>
        )}
      </div>
    </Tag>
  );
}
