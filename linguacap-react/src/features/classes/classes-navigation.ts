/**
 * Entrée « Mes classes » de la navigation (EVO-120, lot A), composée par `features/access/AccessPages.tsx` sur le
 * modèle de `withSchoolLink` : `withClassesLink(links, profile)`.
 * - Professeur : toujours, juste avant « Ressources » (donc après « Corrections » et « Mon école »).
 * - Élève : dès sa première classe (`classCount > 0`), juste après « Mon école ». Les quatre premiers liens de l'élève
 *   (barre du bas sur mobile) ne bougent pas.
 */
import { UsersRound, type LucideIcon } from 'lucide-react';
import type { Profile } from '../../integration/api';
import { CLASSES_PATH } from '../../integration/classes';
import { SCHOOL_PATH } from '../school/school-navigation';

export const classesLink: { path: string; label: string; icon: LucideIcon } = { path: CLASSES_PATH, label: 'Mes classes', icon: UsersRound };

/** Le compte voit « Mes classes » : tout professeur, l'élève qui a au moins une classe active. */
export const seesClasses = (profile: Pick<Profile, 'role' | 'classCount'>) =>
  profile.role === 'teacher' || (profile.role === 'learner' && (profile.classCount ?? 0) > 0);

export function withClassesLink<T extends { path: string }>(links: readonly T[], profile: Pick<Profile, 'role' | 'classCount'>): (T | typeof classesLink)[] {
  if (!seesClasses(profile) || links.some((link) => link.path === CLASSES_PATH)) return [...links];
  const at = profile.role === 'teacher'
    ? links.findIndex((link) => link.path === '/espace/ressources')
    : links.findIndex((link) => link.path === SCHOOL_PATH) + 1;
  const index = at > 0 ? Math.max(at, 4) : links.length;
  return [...links.slice(0, index), classesLink, ...links.slice(index)];
}
