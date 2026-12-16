/**
 * Entrée « Mon école » de la navigation (EVO-098 à EVO-101) : pour tout élève et tout professeur, avec ou sans école
 * (sans école, la page propose de rejoindre ou de créer une école). Les quatre premiers liens de l'élève forment la barre
 * du bas sur mobile et ne changent pas : « Mon école » passe sous « Plus », après « Mon contrat » (et « Professeurs »).
 * Pour le professeur, l'entrée précède « Mes ressources » (à la fin s'il n'a pas cette entrée).
 *
 * Signature utilisée par `features/access/AccessPages.tsx` : `withSchoolLink(links, profile)`.
 */
import { School, type LucideIcon } from 'lucide-react';
import type { Profile } from '../../integration/api';

export const SCHOOL_PATH = '/espace/ecole';
export const schoolLink: { path: string; label: string; icon: LucideIcon } = { path: SCHOOL_PATH, label: 'Mon école', icon: School };

export const seesSchool = (profile: Pick<Profile, 'role'>) => profile.role === 'learner' || profile.role === 'teacher';

export function withSchoolLink<T extends { path: string }>(links: readonly T[], profile: Pick<Profile, 'role'>): (T | typeof schoolLink)[] {
  if (!seesSchool(profile) || links.some((link) => link.path === SCHOOL_PATH)) return [...links];
  const after = profile.role === 'learner'
    ? Math.max(links.findIndex((link) => link.path === '/espace/contrat'), links.findIndex((link) => link.path === '/espace/professeurs')) + 1
    : links.findIndex((link) => link.path === '/espace/ressources');
  const at = after > 0 ? after : links.length;
  return [...links.slice(0, at), schoolLink, ...links.slice(at)];
}
