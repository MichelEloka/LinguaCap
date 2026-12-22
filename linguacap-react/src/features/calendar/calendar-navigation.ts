/**
 * Entrée « Mon calendrier » de l'élève et « Calendrier » du professeur (EVO-153). Les quatre premiers liens (barre du bas
 * sur mobile) ne bougent pas : l'élève la trouve juste avant « Mes rencontres » (après « Mon contrat »), le professeur
 * juste avant « Rencontres ». Rien pour les autres comptes (administration, équipe, suiveur).
 *
 * Signature utilisée par `features/access/AccessPages.tsx` : `withCalendarLink(links, profile)`.
 */
import { CalendarRange, type LucideIcon } from 'lucide-react';
import type { Profile } from '../../integration/api';

export const CALENDAR_PATH = '/espace/calendrier';
export const learnerCalendarLink: { path: string; label: string; short?: string; icon: LucideIcon } = {
  path: CALENDAR_PATH, label: 'Mon calendrier', short: 'Calendrier', icon: CalendarRange,
};
export const teacherCalendarLink: { path: string; label: string; short?: string; icon: LucideIcon } = {
  path: CALENDAR_PATH, label: 'Calendrier', icon: CalendarRange,
};

type CalendarLink = typeof learnerCalendarLink;

export function withCalendarLink<T extends { path: string }>(links: readonly T[], profile: Pick<Profile, 'role'>): (T | CalendarLink)[] {
  if ((profile.role !== 'learner' && profile.role !== 'teacher') || links.some((link) => link.path === CALENDAR_PATH)) return [...links];
  const link = profile.role === 'learner' ? learnerCalendarLink : teacherCalendarLink;
  const before = links.findIndex((item) => item.path === '/espace/rencontres');
  const after = links.findIndex((item) => item.path === (profile.role === 'learner' ? '/espace/contrat' : '/espace/contrats')) + 1;
  // Jamais parmi les quatre premiers liens : à défaut de repère, en fin de liste.
  const at = Math.max(4, before >= 0 ? before : after > 0 ? after : links.length);
  return [...links.slice(0, at), link, ...links.slice(at)];
}
