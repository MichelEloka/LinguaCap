/**
 * Entrée « Jeux » de la navigation de l'élève (lot B, EVO-121), après « Mes cartes » ; les quatre premiers liens (barre
 * du bas sur mobile) ne bougent pas. Le professeur atteint les défis et classements depuis « Mon école » (et la page
 * d'une classe du lot A) : pas d'entrée de plus dans sa navigation.
 *
 * Signature utilisée par `features/access/AccessPages.tsx` : `withGamesLink(links, profile)`.
 */
import { Gamepad2, type LucideIcon } from 'lucide-react';
import type { Profile } from '../../integration/api';

export const GAMES_PATH = '/espace/jeux';
export const gamesLink: { path: string; label: string; icon: LucideIcon } = { path: GAMES_PATH, label: 'Jeux', icon: Gamepad2 };

export function withGamesLink<T extends { path: string }>(links: readonly T[], profile: Pick<Profile, 'role'>): (T | typeof gamesLink)[] {
  if (profile.role !== 'learner' || links.some((link) => link.path === GAMES_PATH)) return [...links];
  const after = links.findIndex((link) => link.path === '/espace/cartes') + 1;
  const at = after > 0 ? after : links.length;
  return [...links.slice(0, at), gamesLink, ...links.slice(at)];
}
