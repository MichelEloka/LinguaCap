/**
 * Comptes Auth du simulateur (`npm run dev:mock`), par rôle, gardés dans sessionStorage : adresse changée, adresse en
 * attente de confirmation et mot de passe. Le mot de passe actuel vaut `mockPassword` tant qu'il n'a pas été changé ; la
 * page de connexion du simulateur accepte toujours n'importe quel mot de passe.
 *
 * Module sans dépendance (ni Supabase, ni routeur) : lu par la session simulée d'api.ts et par mock-profile.ts, il reste
 * constructible avec mock-api.ts hors de l'application (esbuild `platform: 'neutral'`, aperçus ui-preview). Jamais
 * présent dans un build : api.ts ne l'utilise que derrière `isMockMode`.
 */
export interface MockAuthAccount { email?: string; newEmail?: string; password?: string }

const mockAuthKey = 'linguacap-mock-comptes';

/** Mot de passe initial de tous les comptes du simulateur. */
export const mockPassword = 'Simulateur2026';

/** Adresses initiales des comptes du simulateur (celles des invitations de mock-api.ts). */
const mockDefaultEmails: Record<string, string> = {
  'eleve-autonome': 'hugo.petit@exemple.fr', 'eleve-suivi': 'lea.durand@exemple.fr', 'eleve-parcours': 'nora.lefevre@exemple.fr',
  professeur: 'marie.weber@exemple.fr', 'professeur-nouveau': 'lukas.braun@exemple.fr', admin: 'ines.morel@exemple.fr', equipe: 'jonas.richter@exemple.fr',
  suiveur: 'claire.durand@exemple.fr', 'suiveur-tutrice': 'anne.rousseau@exemple.fr',
  'eleve-testeur': 'awa.diallo@exemple.fr', 'admin-testeur': 'sarah.lemoine@exemple.fr',
  'supra-admin': 'helene.vasseur@exemple.fr', 'google-nouveau': 'zoe.bernard@gmail.exemple', 'eleve-mineur': 'yanis.benali@exemple.fr',
  'professeur-a-verifier': 'olivier.marchand@exemple.fr', 'professeur-sans-certificat': 'elodie.faure@exemple.fr', 'professeur-expire': 'bruno.lefort@exemple.fr',
};

export function mockAuthAccounts(): Record<string, MockAuthAccount> {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(mockAuthKey) ?? '{}');
    return typeof value === 'object' && value !== null ? value as Record<string, MockAuthAccount> : {};
  } catch {
    return {};
  }
}

export function saveMockAuthAccount(role: string, account: MockAuthAccount) {
  window.sessionStorage.setItem(mockAuthKey, JSON.stringify({ ...mockAuthAccounts(), [role]: account }));
}

/** Oublie les comptes (adresses et mots de passe reviennent aux valeurs initiales), pour `?reset`. */
export function resetMockAuthAccounts() {
  window.sessionStorage.removeItem(mockAuthKey);
}

/** Adresse Auth d'un rôle du simulateur (lue par mock-profile.ts pour GET /me et la liste de l'administration). */
export function mockAuthEmail(role: string): string {
  return mockAuthAccounts()[role]?.email ?? mockDefaultEmails[role] ?? `${role}@simulateur.linguacap`;
}
