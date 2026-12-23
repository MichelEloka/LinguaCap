/**
 * Rangs et droits de l'administration (EVO-069, contrat 1.21.0), mêmes règles que `AdminRights.java` (Identités).
 *
 * Le rôle reste « admin » pour tous les administrateurs ; le rang les distingue : « super » (supra administrateur : un
 * seul, transférable, invisible des autres comptes, jamais supprimable ni désactivable, tous les droits sans retrait
 * possible), « chief » (chef administrateur : facultatif, un seul, nommé et destitué par le supra administrateur, tous
 * les droits par défaut, que seul le supra peut lui retirer). Chaque compte a des droits par défaut selon son rôle et son
 * rang ; le service garde les écarts.
 */
export type AdminRank = 'super' | 'chief';
export type AdminRight = 'invite' | 'invite.revoke' | 'accounts.edit' | 'accounts.role' | 'accounts.disable' | 'accounts.delete'
  | 'signups.decide' | 'admins.appoint' | 'admins.disable' | 'admins.delete' | 'rights.manage' | 'ads.manage' | 'signups.open'
  | 'signups.immediate' | 'schools.manage' | 'identities.verify' | 'certificates.verify' | 'certificates.grade'
  | 'certificates.exempt' | 'quizzes.linguaklar' | 'messages.team';

/** Tous les droits, dans l'ordre de présentation. */
export const adminRights: readonly AdminRight[] = ['invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable',
  'accounts.delete', 'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage', 'signups.open',
  'signups.immediate', 'schools.manage', 'identities.verify', 'certificates.verify', 'certificates.grade', 'certificates.exempt',
  'quizzes.linguaklar', 'messages.team'];
const ADMIN_DEFAULTS: readonly AdminRight[] = ['invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable',
  'accounts.delete', 'signups.decide'];
const INVITING_ROLES = new Set(['admin', 'teacher', 'learner']);

export const rankNames: Record<AdminRank, string> = { super: 'Supra administrateur', chief: 'Chef administrateur' };

export type RightGroup = 'invite' | 'accounts' | 'admins' | 'ads' | 'schools' | 'identities' | 'certificates' | 'games' | 'messages';

/** Libellé et explication de chaque droit, regroupés pour la fiche d'un compte. */
export const rightDetails: Record<AdminRight, { title: string; description: string; group: RightGroup }> = {
  invite: { title: 'Inviter', description: 'Élève : ses suiveurs ; professeur : ses élèves ; administration : tous les comptes', group: 'invite' },
  'invite.revoke': { title: 'Retirer le droit d’inviter', description: 'Retirer ou rendre le droit d’inviter aux élèves et professeurs', group: 'invite' },
  'accounts.edit': { title: 'Modifier les comptes', description: 'Professeur référent, correcteur, permissions, testeurs, photo, annuaire', group: 'accounts' },
  'accounts.role': { title: 'Changer les rôles', description: 'Passer un compte de professeur à équipe et inversement', group: 'accounts' },
  'accounts.disable': { title: 'Désactiver des comptes', description: 'Désactiver et réactiver les comptes qui ne sont pas administrateurs', group: 'accounts' },
  'accounts.delete': { title: 'Supprimer des comptes', description: 'Programmer ou annuler la suppression des comptes qui ne sont pas administrateurs', group: 'accounts' },
  'signups.decide': { title: 'Valider les inscriptions', description: 'Accepter ou refuser les demandes d’inscription', group: 'accounts' },
  'admins.appoint': { title: 'Nommer des administrateurs', description: 'Donner ou retirer le rôle Administration', group: 'admins' },
  'admins.disable': { title: 'Désactiver des administrateurs', description: 'Désactiver et réactiver d’autres administrateurs', group: 'admins' },
  'admins.delete': { title: 'Supprimer des administrateurs', description: 'Programmer la suppression d’autres administrateurs', group: 'admins' },
  'rights.manage': { title: 'Gérer les droits des administrateurs', description: 'Donner et retirer ces droits aux autres administrateurs', group: 'admins' },
  // EVO-085 : supra et chef administrateur par défaut ; un administrateur ne l'a que si l'un d'eux le lui donne.
  'ads.manage': { title: 'Régler les publicités', description: 'Couper ou rétablir les annonces de la plateforme, d’un emplacement ou d’un compte', group: 'ads' },
  // EVO-092 : supra et chef administrateur par défaut ; un administrateur ne l'a que si l'un d'eux le lui donne.
  'signups.open': { title: 'Ouvrir ou fermer les inscriptions', description: 'Ouvrir ou fermer les inscriptions des élèves et des professeurs', group: 'accounts' },
  // EVO-095 : supra et chef administrateur par défaut ; un administrateur ne l'a que si l'un d'eux le lui donne.
  'signups.immediate': { title: 'Régler l’accès immédiat', description: 'Ouvrir les comptes dès l’adresse vérifiée, ou après validation par l’administration', group: 'accounts' },
  // EVO-098 : supra et chef administrateur par défaut ; toute l'administration lit les écoles, ce droit permet d'agir.
  'schools.manage': { title: 'Gérer les écoles', description: 'Modifier une école, la suspendre, la réactiver, la supprimer ou en changer le principal', group: 'schools' },
  // EVO-102 : supra et chef administrateur par défaut ; un administrateur ne l'a que si l'un d'eux le lui donne.
  'identities.verify': { title: 'Vérifier les pièces d’identité', description: 'Voir la pièce d’identité envoyée par un suiveur, la vérifier ou la refuser avec un motif', group: 'identities' },
  // Certificats (décision du 16/12/2026) : supra et chef administrateur par défaut ; un administrateur ne les a que si
  // l'un d'eux les lui donne.
  'certificates.verify': { title: 'Vérifier les certificats de langue', description: 'Examiner les certificats déposés, les vérifier ou les refuser avec un motif, retirer un certificat LinguaKlar', group: 'certificates' },
  'certificates.grade': { title: 'Corriger les examens de passage', description: 'Corriger en correcteur indépendant l’écrit et l’oral des examens qui délivrent le certificat LinguaKlar', group: 'certificates' },
  // EVO-142 (décision du 22/12/2026) : supra et chef administrateur par défaut, délégable ; le retrait d'une exemption
  // reste au chef et au supra.
  'certificates.exempt': { title: 'Exempter un professeur du certificat', description: 'Donner le titre de professeur sans certificat, jusqu’à un niveau choisi, avec un motif', group: 'certificates' },
  // EVO-140 : supra et chef administrateur par défaut ; un administrateur ne l'a que si l'un d'eux le lui donne.
  'quizzes.linguaklar': { title: 'Quiz LinguaKlar', description: 'Programmer et annuler les quiz et les défis (jeux, quiz courts) ouverts à tous les élèves d’un niveau, au nom de LinguaKlar ; tenir le lexique des jeux et relire les mots signalés', group: 'games' },
  // EVO-144 : supra et chef administrateur par défaut ; un administrateur ne l'a que si l'un d'eux le lui donne. Sans lui,
  // les conversations « L'équipe LinguaKlar » se lisent sans y écrire.
  'messages.team': { title: 'Écrire aux utilisateurs', description: 'Écrire à n’importe quel compte dans sa conversation « L’équipe LinguaKlar » et y répondre', group: 'messages' },
};

export interface RightsHolder {
  id: string;
  role: string;
  status?: string;
  adminRank?: AdminRank | null;
  rights?: readonly AdminRight[];
}

export const isSuperAdmin = (account: Pick<RightsHolder, 'role' | 'adminRank'>) => account.role === 'admin' && account.adminRank === 'super';
export const isChiefAdmin = (account: Pick<RightsHolder, 'role' | 'adminRank'>) => account.role === 'admin' && account.adminRank === 'chief';

/** Droits par défaut d'un compte, selon son rôle et son rang. */
export function defaultRights(role: string, rank: AdminRank | null | undefined): AdminRight[] {
  if (role === 'admin') return rank === 'super' || rank === 'chief' ? [...adminRights] : [...ADMIN_DEFAULTS];
  return INVITING_ROLES.has(role) ? ['invite'] : [];
}

/** Droits qu'un compte peut recevoir ou perdre : tous pour un administrateur, « inviter » pour élève et professeur. */
export function adjustableRights(role: string): AdminRight[] {
  if (role === 'admin') return [...adminRights];
  return INVITING_ROLES.has(role) ? ['invite'] : [];
}

/** Droits effectifs à partir des écarts gardés (simulateur). */
export function effectiveRights(role: string, rank: AdminRank | null | undefined, overrides: Partial<Record<AdminRight, boolean>> = {}): AdminRight[] {
  if (role === 'admin' && rank === 'super') return [...adminRights];
  const rights = new Set(defaultRights(role, rank));
  const adjustable = new Set(adjustableRights(role));
  for (const [right, granted] of Object.entries(overrides) as [AdminRight, boolean][]) {
    if (!adjustable.has(right)) continue;
    if (granted) rights.add(right);
    else rights.delete(right);
  }
  return adminRights.filter((right) => rights.has(right));
}

/** Droits d'un compte : ceux servis par le service, sinon ceux par défaut (passerelle antérieure à 1.21.0). */
export function rightsOf(account: Pick<RightsHolder, 'role' | 'adminRank' | 'rights'>): readonly AdminRight[] {
  return account.rights ?? defaultRights(account.role, account.adminRank ?? null);
}

export function hasRight(account: Pick<RightsHolder, 'role' | 'adminRank' | 'rights'>, right: AdminRight): boolean {
  return rightsOf(account).includes(right);
}

/**
 * Raison pour laquelle l'appelant ne peut pas agir sur un compte (statut, rôle, suppression, fiche), ou null : jamais sur
 * le supra administrateur ; sur le chef, le supra seulement ; sur un administrateur, le droit « admins » ; sinon le droit
 * « accounts ».
 */
export function actOnRefusal(caller: RightsHolder, target: RightsHolder, accountsRight: AdminRight, adminsRight?: AdminRight): string | null {
  // Sur soi-même : se désactiver, changer son rôle ou se supprimer sont refusés par les règles du compte (409) ; modifier
  // sa propre fiche demande le droit sur les comptes.
  if (caller.id === target.id) {
    return adminsRight || hasRight(caller, accountsRight) ? null : `Il vous faut le droit « ${rightDetails[accountsRight].title} ».`;
  }
  if (isSuperAdmin(target)) return 'Le supra administrateur ne peut être ni modifié, ni désactivé, ni supprimé.';
  if (isChiefAdmin(target) && !isSuperAdmin(caller)) return 'Seul le supra administrateur peut agir sur le chef administrateur.';
  const right = target.role === 'admin' && adminsRight ? adminsRight : accountsRight;
  return hasRight(caller, right) ? null : `Il vous faut le droit « ${rightDetails[right].title} ».`;
}

/** Raison pour laquelle l'appelant ne peut pas régler les droits d'un compte, ou null. */
export function rightsChangeRefusal(caller: RightsHolder, target: RightsHolder): string | null {
  if (caller.id === target.id) return 'Vous ne pouvez pas modifier vos propres droits.';
  if (isSuperAdmin(target)) return 'Les droits du supra administrateur ne se retirent pas.';
  if (target.status && target.status !== 'active') return 'Les droits ne se modifient que sur un compte actif.';
  if (isChiefAdmin(target) && !isSuperAdmin(caller)) return 'Seul le supra administrateur modifie les droits du chef administrateur.';
  if (adjustableRights(target.role).length === 0) return 'Ce compte n’a aucun droit réglable.';
  const needed: AdminRight = target.role === 'admin' ? 'rights.manage' : 'invite.revoke';
  return hasRight(caller, needed) ? null : `Il vous faut le droit « ${rightDetails[needed].title} ».`;
}
