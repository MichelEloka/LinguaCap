/**
 * Éléments partagés de l'annuaire (EVO-023) : fiche d'un professeur telle que la voient les élèves (carte de la grille,
 * aperçu du professeur dans son profil), pastille de disponibilité, libellés et dates.
 */
import { BookOpenCheck, CalendarHeart, Hourglass, Send } from 'lucide-react';
import { LanguageFlag } from '../../components/LanguagePicker';
import { Avatar } from '../../design/kit';
import { languageName } from '../../domain/languages';
import { availabilityLabels, courseModeLabels, sinceLabel, type DirectoryTeacher } from '../../integration/directory';
import { gradingDelayLabels } from '../../integration/v2';
import './directory.css';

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

const Band = () => (
  <svg viewBox="0 0 120 40" preserveAspectRatio="none" focusable="false" aria-hidden="true">
    <path d="M-4 30 C 26 18, 44 34, 72 22 S 110 10, 126 18" />
    <path d="M-4 38 C 30 26, 52 40, 80 30 S 112 20, 126 26" />
  </svg>
);

/**
 * Fiche d'annuaire en carte : bandeau, photo ronde, nom, langues, niveaux (le niveau filtré en avant), délai de correction,
 * construction des cours, ancienneté et début de la présentation. Avec `onOpen`, toute la carte ouvre la fiche complète.
 * Aucun avis, aucun tarif (décision Q3).
 */
export function DirectoryTeacherCard({ teacher, onOpen, highlight, requested, as: Tag = 'article', heading: Heading = 'h2' }: {
  teacher: DirectoryTeacher; onOpen?: () => void; highlight?: string | null; requested?: boolean; as?: 'article' | 'section'; heading?: 'h2' | 'h3';
}) {
  const since = sinceLabel(teacher.since);
  return (
    <Tag className={`dir-card${onOpen ? ' is-interactive' : ''}${requested ? ' is-requested' : ''}`} aria-label={`Fiche de ${teacher.displayName}`}>
      <div className="dir-card-band"><Band />
        {requested
          ? <span className="dir-availability is-requested"><Send size={12} aria-hidden="true" />Demande envoyée</span>
          : <AvailabilityPill availability={teacher.availability} />}
      </div>
      <div className="dir-card-body">
        <span className="dir-card-avatar"><Avatar name={teacher.displayName} src={teacher.photoUrl} size={64} /></span>
        <Heading className="dir-card-name">{teacher.displayName}</Heading>
        {teacher.testAccount && <span className="badge badge-neutral dir-test-account">Compte de test</span>}
        <span className="dir-card-title">
          {teacher.languages.length > 0 && <span className="dir-flags">{teacher.languages.slice(0, 3).map((id) => <LanguageFlag key={id} languageId={id} />)}</span>}
          {teacherTitle(teacher.languages)}
        </span>
        {teacher.levels.length > 0 && (
          <ul className="dir-levels" aria-label="Niveaux enseignés">
            {teacher.levels.map((level) => <li key={level} className={`dir-level${highlight === level ? ' is-match' : ''}`}>{level}</li>)}
          </ul>
        )}
        <ul className="dir-facts">
          <li><Hourglass size={15} aria-hidden="true" />{delayText(teacher)}</li>
          {teacher.courseCreationMode && <li><BookOpenCheck size={15} aria-hidden="true" />{courseModeLabels[teacher.courseCreationMode]}</li>}
          {since && <li><CalendarHeart size={15} aria-hidden="true" />{since}</li>}
        </ul>
        <p className={`dir-bio${teacher.bio.trim() ? '' : ' is-empty'}`}><span>{teacher.bio.trim() || 'Présentation à venir.'}</span></p>
        {onOpen && (
          <button type="button" className="btn btn-soft btn-sm dir-card-open" onClick={onOpen} aria-label={`Voir la fiche de ${teacher.displayName}`}>
            Voir la fiche
          </button>
        )}
      </div>
    </Tag>
  );
}
