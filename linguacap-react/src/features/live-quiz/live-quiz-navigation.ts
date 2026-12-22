/**
 * Entrée « Quiz en direct » de la navigation du professeur (EVO-122) : `/espace/quiz`, après « Mes classes » (lot A)
 * et avant « Mes ressources » (à la fin sans ces entrées). Les quatre premiers liens (barre du bas sur mobile) ne
 * bougent pas. L'élève n'a pas d'entrée : il rejoint une partie par le bandeau « Quiz en direct », le QR code ou la carte
 * « Rejoindre un quiz » de la page des jeux.
 *
 * Signature utilisée par `features/access/AccessPages.tsx` : `withLiveQuizLink(links, profile)`.
 */
import { Zap, type LucideIcon } from 'lucide-react';
import type { Profile } from '../../integration/api';

export const LIVE_QUIZ_PATH = '/espace/quiz';
export const liveQuizLink: { path: string; label: string; icon: LucideIcon; short: string } = {
  path: LIVE_QUIZ_PATH, label: 'Quiz en direct', icon: Zap, short: 'Quiz',
};

export const seesLiveQuiz = (profile: Pick<Profile, 'role'>) => profile.role === 'teacher';

export function withLiveQuizLink<T extends { path: string }>(links: readonly T[], profile: Pick<Profile, 'role'>): (T | typeof liveQuizLink)[] {
  if (!seesLiveQuiz(profile) || links.some((link) => link.path === LIVE_QUIZ_PATH)) return [...links];
  const classes = links.findIndex((link) => link.path === '/espace/classes');
  const resources = links.findIndex((link) => link.path === '/espace/ressources');
  const at = classes >= 0 ? classes + 1 : resources >= 4 ? resources : links.length;
  return [...links.slice(0, at), liveQuizLink, ...links.slice(at)];
}
