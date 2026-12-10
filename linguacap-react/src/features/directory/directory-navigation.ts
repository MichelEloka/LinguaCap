/**
 * Entrée « Professeurs » de la navigation de l'élève (EVO-023, plan vague 4 §8.7) : réservée à l'élève autonome (sans
 * professeur référent), placée après « Mon contrat ». Les quatre premiers liens de l'élève forment la barre du bas sur
 * mobile et ne changent pas : « Professeurs » passe sous « Plus », comme « Mon contrat ».
 *
 * Signature utilisée par `features/access/AccessPages.tsx` (lot F11) : `withDirectoryLink(learnerLinks, profile)`.
 */
import { GraduationCap, type LucideIcon } from 'lucide-react';
import type { Profile } from '../../integration/api';

export const DIRECTORY_PATH = '/espace/professeurs';
/**
 * Demandes de suivi reçues (professeur) ou file des demandes (administration) : onglet de « Élèves », qui garde son entrée
 * de navigation active. `/espace/demandes` (lien de la cloche) y redirige.
 */
export const REQUESTS_PATH = '/espace/eleves/demandes';

export const directoryLink: { path: string; label: string; icon: LucideIcon } = { path: DIRECTORY_PATH, label: 'Professeurs', icon: GraduationCap };

/** L'annuaire n'est servi qu'aux élèves autonomes connectés (décision Q4). */
export const seesDirectory = (profile: Pick<Profile, 'role' | 'teacherId'>) => profile.role === 'learner' && !profile.teacherId;

/** Liens de l'élève avec « Professeurs » après « Mon contrat » (à la fin si « Mon contrat » manque), pour un élève autonome. */
export function withDirectoryLink<T extends { path: string }>(links: readonly T[], profile: Pick<Profile, 'role' | 'teacherId'>): (T | typeof directoryLink)[] {
  if (!seesDirectory(profile) || links.some((link) => link.path === DIRECTORY_PATH)) return [...links];
  const contract = links.findIndex((link) => link.path === '/espace/contrat');
  const at = contract >= 0 ? contract + 1 : links.length;
  return [...links.slice(0, at), directoryLink, ...links.slice(at)];
}
