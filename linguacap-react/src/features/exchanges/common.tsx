/** Briques communes des échanges : avatars (photo ou initiales, marque de l'équipe), dates courtes, identifiants d'envoi. */
import { Avatar } from '../../design/kit';
import { capitalize, daysFromToday, formatClock } from '../pilot/learner-calendar';

/** Photo du profil si elle est connue (repli sur les initiales si elle ne se charge pas), sinon les initiales. */
export function PersonAvatar({ name, photoUrl, id, size = 36 }: { name: string; photoUrl?: string | null; id?: string; size?: number }) {
  return <Avatar name={name} size={size} src={photoUrl ?? undefined} id={id} />;
}

/** « L'équipe LinguaCap » : la marque à la place d'un visage. */
export function TeamMark({ size = 36 }: { size?: number }) {
  return (
    <span className="ex-team-mark" aria-hidden="true" style={{ width: size, height: size }}>
      <img src="/favicon.svg" alt="" style={{ width: Math.round(size * .62), height: Math.round(size * .62) }} />
    </span>
  );
}

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const shortDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const fullStamp = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short' });

/** Moment court d'une liste : « 08:40 » aujourd'hui, « Hier », « lun. » cette semaine, sinon « 12 nov. ». */
export function shortMoment(value: string) {
  const date = new Date(value);
  const gap = daysFromToday(date);
  if (gap === 0) return formatClock(value);
  if (gap === -1) return 'Hier';
  if (gap > -7) return capitalize(weekday.format(date));
  return shortDay.format(date);
}
export const fullMoment = (value: string) => capitalize(fullStamp.format(new Date(value)));

/** Moment relatif d'un avis : « à l'instant », « il y a 5 min », « il y a 3 h », puis la date courte. */
export function sinceMoment(value: string, now = Date.now()) {
  const minutes = Math.round((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return 'À l’instant';
  if (minutes < 60) return `Il y a ${minutes} min`;
  if (minutes < 24 * 60) return `Il y a ${Math.round(minutes / 60)} h`;
  return shortMoment(value);
}

export function errorText(error: unknown) {
  return error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Le service est momentanément indisponible. Réessayez.';
}

/** Identifiant d'envoi (rend l'envoi idempotent : une répétition renvoie le même message). */
export const newClientId = () => crypto.randomUUID();

export function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count > 1 ? many : one}`;
}

export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || name;
