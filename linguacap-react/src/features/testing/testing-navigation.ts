/**
 * Entrée « Tests » de la navigation (EVO-058) : pour un testeur, quel que soit son rôle, et pour l'administration (synthèse
 * des retours). Placée à la fin des liens : les quatre premiers forment la barre du bas sur mobile et ne changent pas.
 */
import { FlaskConical, type LucideIcon } from 'lucide-react';
import type { Profile } from '../../integration/api';

export const TESTS_PATH = '/espace/tests';

export const testsLink: { path: string; label: string; icon: LucideIcon } = { path: TESTS_PATH, label: 'Tests', icon: FlaskConical };

/** L'espace « Tests » s'ouvre au testeur et à l'administration. */
export const seesTests = (profile: Pick<Profile, 'role' | 'tester'>) => profile.tester === true || profile.role === 'admin';

/** Liens avec « Tests » en dernier, pour qui voit l'espace. */
export function withTestsLink<T extends { path: string }>(links: readonly T[], profile: Pick<Profile, 'role' | 'tester'>): (T | typeof testsLink)[] {
  if (!seesTests(profile) || links.some((link) => link.path === TESTS_PATH)) return [...links];
  return [...links, testsLink];
}
