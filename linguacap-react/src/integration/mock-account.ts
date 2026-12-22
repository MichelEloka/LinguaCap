/*
 * Simulateur · comptes et accès (vague 3, lot F5 ; EVO-016 et EVO-049), aux formes du contrat 1.15.0. Branché par
 * mock-api.ts en premier des modules d'extension : `GET /me` reçoit ici son état d'accès (`access`) avant les autres
 * compléments ; la garde des comptes restreints (403 `ACCOUNT_RESTRICTED`) est celle de mock-api.ts, qui lit cet état.
 * Données dans `extensionState('account')`, recopiées avec l'état (`?reset` les efface).
 *
 * - Inscription publique : `POST /public/signup` (sans session ; jeton anti-robot du simulateur seulement, sinon 403 ;
 *   réponse 202 toujours identique ; adresse déjà connue ou demande déjà ouverte : ignorée en silence). La demande reste
 *   « adresse à confirmer » : le simulateur n'envoie aucun courriel.
 * - Compte en attente de validation (`?as=inscription-attente`, Camille Martin, élève d'allemand) : `GET /me` →
 *   `pending_approval` ; `POST /me/signup/withdraw` efface le compte.
 * - EVO-149 : inscription sans langue ni présentation (choisies à la construction du profil) ; comptes ouverts par l'accès
 *   immédiat et encore à valider : `?as=inscription-ouverte` (Léon Petit, élève sans langue, accueil à faire) et
 *   `?as=professeur-a-valider` (Mathis Roche, questionnaire à faire) ; `GET /me` → `pendingValidation`. La validation
 *   prévient le compte (avis `account_approved`), le refus le supprime.
 * - Suppression programmée (`?as=suppression-programmee`, Théo Garnier, à sa demande, dans 9 jours) : `GET /me` →
 *   `deletion_scheduled` ; `GET|POST /me/deletion`, `POST /me/deletion/cancel`, `GET /me/export` (3 par jour).
 * - Administration : `GET /admin/signups[?status=]`, `GET /admin/signups/{id}`, `POST …/approve` `{ teacherId?, note? }`
 *   → fiche du compte, `POST …/reject` `{ note, message? }` ; `POST /admin/users/{id}/deletion` `{ when, reason }`,
 *   `POST …/deletion/cancel`, `GET /admin/deletions[?status=]` ; `GET /admin/users` sans les comptes en attente ni
 *   effacés ; `GET /admin/users/{id}` avec `deletion` ; cloche : comptes `signups` et `deletions`.
 * - Données initiales : Camille (à valider, adresse confirmée il y a 2 jours), Paul Girard (professeur, à valider depuis
 *   16 jours), Emma Roux (adresse à confirmer), Lucas Moreau (refusée) ; suppressions : Théo (programmée) et un compte
 *   effacé il y a 6 jours.
 * - Désactivation par la personne (EVO-071) : `POST /me/deactivation` `{}` (409 au dernier administrateur actif ; le supra
 *   administrateur est refusé par mock-admins.ts) → profil `deactivated` ; `POST /me/reactivation` `{}` → profil ouvert.
 * - Textes juridiques (§7.6, Q9) : `GET /me` → `termsPending`. Les comptes d'exemple ont accepté les versions courantes,
 *   sauf dans un onglet ouvert avec `?textes-a-accepter` : ils doivent alors les accepter (`POST /me/terms`
 *   `{ termsVersion, privacyVersion }` → `{ termsPending: false }`, 400 si une version n'est pas la courante) ; un compte
 *   venu d'une inscription les a acceptées en s'inscrivant.
 */
import { PRIVACY_VERSION, TERMS_VERSION } from '../features/legal/legal-texts';
import { mockAuthAccounts, mockAuthEmail, saveMockAuthAccount } from './mock-auth';
import {
  conflict, extensionState, fixedId, forbidden, HttpError, IDS, invalid, mockAccounts, newId, notFound, now, state, userById, UUID,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { schoolData, TILLEULS_ID } from './mock-school-data';
import { notify } from './mock-exchanges';

/** Jeton anti-robot accepté par le simulateur (celui du widget simulé, `MOCK_CAPTCHA_TOKEN` de Turnstile.tsx). */
const MOCK_CAPTCHA = 'simulateur-anti-robot';
const SENT_TEXT = 'Si cette adresse peut être utilisée, vous allez recevoir un e-mail pour confirmer votre adresse et choisir votre mot de passe.';
const GRACE_DAYS = 14;
const DAY = 86_400_000;
const EXPORTS_PER_DAY = 3;

type SignupStatus = 'email_pending' | 'awaiting_approval' | 'approved' | 'rejected' | 'expired' | 'withdrawn';
type DeletionStatus = 'scheduled' | 'cancelled' | 'waiting' | 'processing' | 'failed' | 'done';

/** EVO-134 : invitant d'un compte invité qui attend sa validation (forme de `invitedBy`), et liens prévus par l'invitation. */
interface InvitedByRec {
  id: string | null; name: string | null; role: string | null; kind: 'teacher' | 'school' | 'follower' | 'tester';
  schoolName: string | null; learnerName: string | null; text: string;
}
interface SignupRec {
  id: string; email: string; displayName: string; role: 'learner' | 'teacher' | 'follower'; languageId: string | null; languages: string[];
  motivation: string; link: string | null; termsVersion: string; privacyVersion: string; acceptedAt: string; status: SignupStatus;
  userId: string | null; emailVerifiedAt: string | null; decidedBy: { id: string | null; name: string } | null; decidedAt: string | null;
  decisionNote: string | null; createdAt: string;
  /** Compte ouvert par l'accès immédiat (EVO-095) ; origine de la demande (EVO-097). Absents d'un état plus ancien. */
  accessOpened?: boolean; source?: 'email' | 'google' | 'invitation';
  /** Compte invité (EVO-134) : qui a invité, professeur référent prévu par l'invitation (appliqué à la validation). */
  invitedBy?: InvitedByRec | null; plannedTeacherId?: string | null;
  /** École de l'invitation (EVO-117 : page d'activation à son image ; l'élève y entre à la validation). */
  plannedSchoolId?: string | null;
}
interface DeletionRec {
  id: string; userId: string; displayName: string; role: UserRec['role']; requestedBy: 'self' | 'admin'; requestedByName: string | null;
  reason: string; requestedAt: string; scheduledFor: string; status: DeletionStatus; steps: Record<string, { status: string }>;
  lastError: string | null; cancelledAt: string | null; completedAt: string | null;
}
interface AccountData {
  signups: SignupRec[];
  deletions: DeletionRec[];
  /** Comptes créés par une inscription, pas encore validés (le profil reste `active` pour la session simulée). */
  pending: string[];
  /** Comptes effacés : désactivés et retirés des listes, nom remplacé par « Compte supprimé ». */
  erased: string[];
  exports: Record<string, string[]>;
  /** Textes acceptés après coup (§7.6), par compte ; absent d'un état enregistré avant cet ajout. */
  terms?: Record<string, { termsVersion: string; privacyVersion: string; acceptedAt: string }>;
  /** Compte créé par l'inscription terminée de la session Google simulée (EVO-097). */
  google?: string;
}

const ACCOUNT_IDS = {
  camille: fixedId(0xa01), paul: fixedId(0xa02), theo: fixedId(0xa03), erased: fixedId(0xa04),
  signupCamille: fixedId(0xa11), signupPaul: fixedId(0xa12), signupEmma: fixedId(0xa13), signupLucas: fixedId(0xa14),
  deletionTheo: fixedId(0xa21), deletionDone: fixedId(0xa22),
  /** EVO-134 : Inès Bernard, élève invitée par Marie Weber dans l'École des Tilleuls ; Sophie Durand, suiveuse invitée par Nora. */
  ines: fixedId(0xa05), sophie: fixedId(0xa06), reviewInes: fixedId(0xa15), reviewSophie: fixedId(0xa16),
  /** EVO-149 : Léon Petit (élève) et Mathis Roche (professeur), comptes ouverts par l'accès immédiat, à valider. */
  leon: fixedId(0xa07), mathis: fixedId(0xa08), signupLeon: fixedId(0xa17), signupMathis: fixedId(0xa18),
};
/** Professeure et élève du scénario commun (mock-api.ts) qui ont invité les comptes à valider (EVO-134). */
const WEBER = IDS.weber;
const NORA = IDS.parcours;
const ago = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000).toISOString();
const ahead = (days: number) => new Date(Date.now() + days * DAY).toISOString();
/**
 * Langues ouvertes à l'inscription : celles de la vitrine (`GET /public/languages`, niveau publié), lues par le simulateur
 * lui-même ; jamais domain/languages.ts, dont la configuration (`import.meta.env`) n'existe pas hors de Vite (aperçus d'écran).
 */
const openLanguages = async (request: Context['request']) =>
  (await request<{ id: string }[]>('/public/languages')).map((language) => language.id);
const allSteps = (status: string) => Object.fromEntries(['tracking', 'assessments', 'learning', 'media', 'storage', 'identity'].map((key) => [key, { status }]));

function newUser(id: string, displayName: string, role: UserRec['role'], extra: Partial<UserRec> = {}): UserRec {
  return {
    id, displayName, role, email: `${displayName.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]+/g, '.')}@exemple.fr`,
    permissions: [], teacherId: null, reviewerId: null, languageId: null, teacherProfile: null, status: 'active', createdAt: now(), lastSeenAt: null, ...extra,
  };
}

function seedAccounts(): AccountData {
  const admin = state().users.find((user) => user.role === 'admin');
  const decidedBy = admin ? { id: admin.id, name: admin.displayName } : null;
  const accepted = { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION };
  return {
    signups: [
      { id: ACCOUNT_IDS.signupCamille, email: 'camille.martin@exemple.fr', displayName: 'Camille Martin', role: 'learner', languageId: 'de', languages: [],
        motivation: '', link: null, ...accepted, acceptedAt: ago(3), status: 'awaiting_approval', userId: ACCOUNT_IDS.camille,
        emailVerifiedAt: ago(2, 3), decidedBy: null, decidedAt: null, decisionNote: null, createdAt: ago(3) },
      { id: ACCOUNT_IDS.signupPaul, email: 'paul.girard@exemple.fr', displayName: 'Paul Girard', role: 'teacher', languageId: null, languages: ['de'],
        motivation: 'Professeur d’allemand certifié, j’enseigne depuis douze ans en lycée et en formation pour adultes (préparation au Goethe-Zertifikat B1 et B2). Je cherche un outil pour suivre mes élèves entre les cours et leur proposer des parcours réguliers.',
        link: 'https://www.exemple.fr/paul-girard', ...accepted, acceptedAt: ago(17), status: 'awaiting_approval', userId: ACCOUNT_IDS.paul,
        emailVerifiedAt: ago(16, 5), decidedBy: null, decidedAt: null, decisionNote: null, createdAt: ago(17) },
      { id: ACCOUNT_IDS.signupEmma, email: 'emma.roux@exemple.fr', displayName: 'Emma Roux', role: 'learner', languageId: 'de', languages: [],
        motivation: '', link: null, ...accepted, acceptedAt: ago(1), status: 'email_pending', userId: null,
        emailVerifiedAt: null, decidedBy: null, decidedAt: null, decisionNote: null, createdAt: ago(1) },
      { id: ACCOUNT_IDS.signupLucas, email: 'lucas.moreau@exemple.fr', displayName: 'Lucas Moreau', role: 'learner', languageId: 'de', languages: [],
        motivation: '', link: null, ...accepted, acceptedAt: ago(8), status: 'rejected', userId: null,
        emailVerifiedAt: ago(7), decidedBy, decidedAt: ago(5), decisionNote: 'Demande en double : la personne a déjà un compte invité par son professeur.', createdAt: ago(8) },
      // EVO-134 : comptes invités en attente de validation (lien ouvert, mot de passe choisi).
      { id: ACCOUNT_IDS.reviewInes, email: 'ines.bernard@exemple.fr', displayName: 'Inès Bernard', role: 'learner', languageId: 'de', languages: [],
        motivation: '', link: null, termsVersion: '', privacyVersion: '', acceptedAt: '', status: 'awaiting_approval', userId: ACCOUNT_IDS.ines,
        emailVerifiedAt: ago(1, 2), decidedBy: null, decidedAt: null, decisionNote: null, createdAt: ago(1, 2), source: 'invitation',
        invitedBy: { id: WEBER, name: 'Marie Weber', role: 'teacher', kind: 'school', schoolName: 'École des Tilleuls', learnerName: null,
          text: 'Invité par l’école « École des Tilleuls » (Marie Weber)' }, plannedTeacherId: WEBER, plannedSchoolId: TILLEULS_ID },
      { id: ACCOUNT_IDS.reviewSophie, email: 'sophie.durand@exemple.fr', displayName: 'Sophie Durand', role: 'follower', languageId: null, languages: [],
        motivation: '', link: null, termsVersion: '', privacyVersion: '', acceptedAt: '', status: 'awaiting_approval', userId: ACCOUNT_IDS.sophie,
        emailVerifiedAt: ago(0, 5), decidedBy: null, decidedAt: null, decisionNote: null, createdAt: ago(0, 5), source: 'invitation',
        invitedBy: { id: NORA, name: 'Nora Lefèvre', role: 'learner', kind: 'follower', schoolName: null, learnerName: 'Nora Lefèvre',
          text: 'Invité par l’élève Nora Lefèvre' }, plannedTeacherId: null },
      // EVO-149 : inscriptions à accès immédiat (comptes déjà ouverts), sans langue ni présentation, à valider.
      { id: ACCOUNT_IDS.signupLeon, email: 'leon.petit@exemple.fr', displayName: 'Léon Petit', role: 'learner', languageId: null, languages: [],
        motivation: '', link: null, ...accepted, acceptedAt: ago(0, 6), status: 'awaiting_approval', userId: ACCOUNT_IDS.leon,
        emailVerifiedAt: ago(0, 5), decidedBy: null, decidedAt: null, decisionNote: null, createdAt: ago(0, 6), accessOpened: true, source: 'email' },
      { id: ACCOUNT_IDS.signupMathis, email: 'mathis.roche@exemple.fr', displayName: 'Mathis Roche', role: 'teacher', languageId: null, languages: [],
        motivation: '', link: 'https://www.exemple.fr/mathis-roche', ...accepted, acceptedAt: ago(1, 4), status: 'awaiting_approval',
        userId: ACCOUNT_IDS.mathis, emailVerifiedAt: ago(1, 3), decidedBy: null, decidedAt: null, decisionNote: null, createdAt: ago(1, 4),
        accessOpened: true, source: 'email' },
    ],
    deletions: [
      { id: ACCOUNT_IDS.deletionTheo, userId: ACCOUNT_IDS.theo, displayName: 'Théo Garnier', role: 'learner', requestedBy: 'self', requestedByName: null,
        reason: '', requestedAt: ago(5), scheduledFor: ahead(9), status: 'scheduled', steps: {}, lastError: null, cancelledAt: null, completedAt: null },
      { id: ACCOUNT_IDS.deletionDone, userId: ACCOUNT_IDS.erased, displayName: 'Compte supprimé', role: 'learner', requestedBy: 'admin',
        requestedByName: admin?.displayName ?? null, reason: 'Demande écrite reçue par courriel.', requestedAt: ago(20), scheduledFor: ago(6),
        status: 'done', steps: allSteps('done'), lastError: null, cancelledAt: null, completedAt: ago(6) },
    ],
    pending: [ACCOUNT_IDS.camille, ACCOUNT_IDS.paul, ACCOUNT_IDS.ines, ACCOUNT_IDS.sophie],
    erased: [ACCOUNT_IDS.erased],
    exports: {},
  };
}

const data = () => extensionState<AccountData>('account', seedAccounts);

/** Comptes du simulateur propres à ce module (rôles `?as=` ajoutés dans api.ts) ; créés une fois dans l'état. */
function ensureAccounts() {
  const users = state().users;
  const add = (user: UserRec) => { if (!users.some((item) => item.id === user.id)) users.push(user); };
  const account = data();
  if (account.pending.includes(ACCOUNT_IDS.camille)) add(newUser(ACCOUNT_IDS.camille, 'Camille Martin', 'learner', { languageId: 'de', createdAt: ago(2, 3) }));
  if (account.pending.includes(ACCOUNT_IDS.paul)) {
    add(newUser(ACCOUNT_IDS.paul, 'Paul Girard', 'teacher', { createdAt: ago(16, 5), teacherProfile: {
      languages: ['de'], levels: [], maxLearners: null, gradingDelayHours: null, bio: '', onboardedAt: null, acceptingNewStudents: null, courseCreationMode: null,
    } }));
  }
  // EVO-134 : comptes invités à valider (sans référent tant que l'administration n'a pas validé).
  if (account.pending.includes(ACCOUNT_IDS.ines)) add(newUser(ACCOUNT_IDS.ines, 'Inès Bernard', 'learner', { languageId: 'de', createdAt: ago(1, 2) }));
  if (account.pending.includes(ACCOUNT_IDS.sophie)) add(newUser(ACCOUNT_IDS.sophie, 'Sophie Durand', 'follower' as UserRec['role'], { createdAt: ago(0, 5) }));
  add(newUser(ACCOUNT_IDS.theo, 'Théo Garnier', 'learner', { languageId: 'de', createdAt: ago(40) }));
  // EVO-149 : comptes ouverts par l'accès immédiat (langue et présentation à donner à la construction du profil).
  add(newUser(ACCOUNT_IDS.leon, 'Léon Petit', 'learner', { createdAt: ago(0, 5) }));
  add(newUser(ACCOUNT_IDS.mathis, 'Mathis Roche', 'teacher', { createdAt: ago(1, 3), teacherProfile: {
    languages: [], levels: [], maxLearners: null, gradingDelayHours: null, bio: '', onboardedAt: null, acceptingNewStudents: null, courseCreationMode: null,
  } }));
  add(newUser(ACCOUNT_IDS.erased, 'Compte supprimé', 'learner', { status: 'disabled', createdAt: ago(60) }));
  mockAccounts['inscription-attente'] = ACCOUNT_IDS.camille;
  mockAccounts['invitation-attente'] = ACCOUNT_IDS.ines;
  mockAccounts['suppression-programmee'] = ACCOUNT_IDS.theo;
  mockAccounts['inscription-ouverte'] = ACCOUNT_IDS.leon;
  mockAccounts['professeur-a-valider'] = ACCOUNT_IDS.mathis;
  if (account.google && userById(account.google)) mockAccounts['google-nouveau'] = account.google;
  // Adresse Auth simulée des deux comptes (affichée par GET /me et la page d'état), sauf si elle a été changée.
  if (typeof window !== 'undefined') {
    const accounts = mockAuthAccounts();
    if (!accounts['inscription-attente']?.email) saveMockAuthAccount('inscription-attente', { ...accounts['inscription-attente'], email: 'camille.martin@exemple.fr' });
    if (!accounts['invitation-attente']?.email) saveMockAuthAccount('invitation-attente', { ...mockAuthAccounts()['invitation-attente'], email: 'ines.bernard@exemple.fr' });
    if (!accounts['suppression-programmee']?.email) saveMockAuthAccount('suppression-programmee', { ...mockAuthAccounts()['suppression-programmee'], email: 'theo.garnier@exemple.fr' });
    if (!accounts['inscription-ouverte']?.email) saveMockAuthAccount('inscription-ouverte', { ...mockAuthAccounts()['inscription-ouverte'], email: 'leon.petit@exemple.fr' });
    if (!accounts['professeur-a-valider']?.email) saveMockAuthAccount('professeur-a-valider', { ...mockAuthAccounts()['professeur-a-valider'], email: 'mathis.roche@exemple.fr' });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Aides
// ---------------------------------------------------------------------------------------------------------------------

const roleOfUser = (userId: string) => Object.entries(mockAccounts).find(([, id]) => id === userId)?.[0] ?? null;
const emailOf = (user: UserRec) => { const role = roleOfUser(user.id); return (role ? mockAuthEmail(role) : user.email).toLowerCase(); };
const requireAdmin = (actor: UserRec) => { if (actor.role !== 'admin') throw forbidden('Réservé à l’administration.'); };
const isOpen = (deletion: DeletionRec) => ['scheduled', 'waiting', 'processing', 'failed'].includes(deletion.status);
const recent = (iso: string | null) => Boolean(iso) && Date.now() - new Date(iso as string).getTime() <= 30 * DAY;
const openDeletionOf = (userId: string) => data().deletions.find((deletion) => deletion.userId === userId && isOpen(deletion)) ?? null;
const activeLearnersOf = (teacherId: string) => state().users.filter((user) => user.teacherId === teacherId && user.status === 'active'
  && !data().erased.includes(user.id)).length;
const activeAdmins = () => state().users.filter((user) => user.role === 'admin' && user.status === 'active' && !data().erased.includes(user.id));

function text(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== 'string') throw invalid(`Champ ${field} manquant.`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) throw invalid(`Champ ${field} : ${min} à ${max} caractères.`);
  return trimmed;
}

/** Efface un compte : désactivé, retiré des listes, nom remplacé (les chiffres d'usage restent). */
function erase(userId: string) {
  const user = userById(userId);
  if (user) {
    user.status = 'disabled';
    user.displayName = 'Compte supprimé';
    user.teacherId = null;
    user.reviewerId = null;
  }
  const account = data();
  if (!account.erased.includes(userId)) account.erased.push(userId);
  account.pending = account.pending.filter((id) => id !== userId);
}

/** Retire un compte jamais ouvert (demande refusée ou retirée) : rien d'autre ne le référence. */
function dropPendingUser(userId: string | null) {
  if (!userId) return;
  const users = state().users;
  const index = users.findIndex((user) => user.id === userId);
  if (index >= 0) users.splice(index, 1);
  data().pending = data().pending.filter((id) => id !== userId);
}

/** Passage d'exécution (quotidien côté serveur) : une suppression échue s'exécute, ou attend les élèves à confier. */
function runDue() {
  for (const deletion of data().deletions) {
    if ((deletion.status !== 'scheduled' && deletion.status !== 'waiting') || new Date(deletion.scheduledFor).getTime() > Date.now()) continue;
    if (deletion.role === 'teacher' && activeLearnersOf(deletion.userId) > 0) { deletion.status = 'waiting'; continue; }
    erase(deletion.userId);
    deletion.status = 'done';
    deletion.steps = allSteps('done');
    deletion.completedAt = now();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------------------------------------------------

function accessOf(user: UserRec) {
  const signup = data().pending.includes(user.id)
    ? data().signups.find((item) => item.userId === user.id && item.status === 'awaiting_approval') ?? null : null;
  if (signup) {
    return { state: 'pending_approval', signup: { role: signup.role, submittedAt: signup.createdAt, invitedBy: signup.invitedBy ?? null },
      deletion: null };
  }
  const deletion = openDeletionOf(user.id);
  if (deletion) {
    return { state: 'deletion_scheduled', signup: null,
      deletion: { scheduledFor: deletion.scheduledFor, requestedBy: deletion.requestedBy, cancellable: cancellableBySelf(deletion) } };
  }
  if (user.status === 'disabled' && user.selfDeactivatedAt) {
    return { state: 'deactivated', signup: null, deletion: null, deactivation: { since: user.selfDeactivatedAt } };
  }
  return { state: 'open', signup: null, deletion: null };
}
/** EVO-149 : compte ouvert par l'accès immédiat dont l'inscription attend encore l'examen de l'équipe (null sinon). */
function pendingValidationOf(user: UserRec) {
  if (data().pending.includes(user.id) || (user.role !== 'learner' && user.role !== 'teacher')) return null;
  const signup = data().signups.find((item) => item.userId === user.id && item.status === 'awaiting_approval' && item.accessOpened);
  return signup ? { submittedAt: signup.createdAt, source: signup.source === 'google' ? 'google' : 'email' } : null;
}
/** La personne annule sa propre demande ; une suppression programmée par l'administration s'annule par l'administration. */
const cancellableBySelf = (deletion: DeletionRec) => deletion.requestedBy === 'self' && (deletion.status === 'scheduled' || deletion.status === 'waiting');

function signupSummary(signup: SignupRec) {
  return { id: signup.id, email: signup.email, displayName: signup.displayName, role: signup.role, languageId: signup.languageId,
    languages: signup.languages, status: signup.status, emailVerified: Boolean(signup.emailVerifiedAt), createdAt: signup.createdAt,
    emailVerifiedAt: signup.emailVerifiedAt, decidedAt: signup.decidedAt, accessOpened: Boolean(signup.accessOpened),
    source: signup.source ?? 'email', invitedBy: signup.invitedBy ?? null };
}
function signupDetail(signup: SignupRec) {
  const invited = signup.source === 'invitation';
  return { ...signupSummary(signup), motivation: signup.motivation, link: signup.link, termsVersion: invited ? null : signup.termsVersion,
    privacyVersion: invited ? null : signup.privacyVersion, acceptedAt: invited ? null : signup.acceptedAt, userId: signup.userId, decidedBy: signup.decidedBy,
    decisionNote: signup.decisionNote };
}
function myDeletion(deletion: DeletionRec) {
  return { id: deletion.id, status: deletion.status, requestedBy: deletion.requestedBy, requestedAt: deletion.requestedAt,
    scheduledFor: deletion.scheduledFor, cancellable: cancellableBySelf(deletion), cancelledAt: deletion.cancelledAt, completedAt: deletion.completedAt };
}
function adminDeletion(deletion: DeletionRec) {
  const done = deletion.status === 'done';
  return { id: deletion.id, userId: deletion.userId, displayName: done ? 'Compte supprimé' : userById(deletion.userId)?.displayName ?? deletion.displayName,
    role: deletion.role, status: deletion.status, requestedBy: deletion.requestedBy, requestedByName: deletion.requestedByName,
    requestedAt: deletion.requestedAt, scheduledFor: deletion.scheduledFor, reason: done ? '' : deletion.reason, steps: deletion.steps,
    lastError: deletion.lastError, waitingLearners: deletion.role === 'teacher' && !done ? activeLearnersOf(deletion.userId) : 0,
    cancelledAt: deletion.cancelledAt, completedAt: deletion.completedAt };
}
const latestDeletionOf = (userId: string) => data().deletions.filter((deletion) => deletion.userId === userId)
  .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0] ?? null;

// ---------------------------------------------------------------------------------------------------------------------
// Inscription publique
// ---------------------------------------------------------------------------------------------------------------------

interface SignupFields {
  role: 'learner' | 'teacher'; displayName: string; languageId: string | null; languages: string[]; motivation: string; link: string | null;
  termsVersion: string; privacyVersion: string;
}

/**
 * Champs d'une inscription, comme Identités : demande publique (adresse et anti-robot) ou inscription terminée par une
 * session (EVO-097 : ni adresse ni anti-robot, refusés s'ils sont envoyés).
 */
async function signupFields(body: Json, request: Context['request'], session: boolean): Promise<SignupFields> {
  // `school` (EVO-098) et `analyticsConsent` (accord d'analyse) : contrôlés et appliqués par mock-school-admin.ts.
  const allowed = ['role', 'displayName', 'languageId', 'languages', 'motivation', 'link', 'termsVersion', 'privacyVersion', 'adult',
    'school', 'analyticsConsent', ...(session ? [] : ['email', 'captchaToken'])];
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) throw invalid(`Champ inconnu : ${unknown}.`);
  if (!session && body.captchaToken !== MOCK_CAPTCHA) throw new HttpError(403, 'CAPTCHA_FAILED', 'La vérification anti-robot a échoué.');
  const role = body.role;
  if (role !== 'learner' && role !== 'teacher') throw invalid('Profil inconnu.');
  const displayName = text(body.displayName, 'displayName', 2, 80);
  for (const key of ['termsVersion', 'privacyVersion']) {
    if (typeof body[key] !== 'string' || !/^\d{4}-\d{2}(-\d{2})?$/.test(body[key] as string)) throw invalid(`Champ ${key} invalide.`);
  }
  if (body.adult !== true) throw invalid('L’inscription est réservée aux personnes de 15 ans ou plus.');
  const open = await openLanguages(request);
  let languageId: string | null = null;
  let languages: string[] = [];
  let motivation = '';
  let link: string | null = null;
  // EVO-149 : langue (élève), langues enseignées et présentation (professeur) facultatives, demandées à la construction
  // du profil ; encore contrôlées quand une ancienne interface les envoie.
  if (role === 'learner') {
    if (body.languages !== undefined || body.motivation !== undefined || body.link !== undefined) {
      throw invalid('La présentation et les langues enseignées concernent les professeurs.');
    }
    if (body.languageId !== undefined && body.languageId !== null) {
      if (typeof body.languageId !== 'string' || !open.includes(body.languageId)) throw invalid('Choisissez une langue ouverte.');
      languageId = body.languageId;
    }
  } else {
    if (body.languageId !== undefined && body.languageId !== null) throw invalid('Un professeur indique les langues qu’il enseigne.');
    const list = Array.isArray(body.languages) ? body.languages : [];
    if (list.length > 5 || new Set(list).size !== list.length || !list.every((id) => typeof id === 'string' && open.includes(id))) {
      throw invalid('Choisissez de une à cinq langues ouvertes.');
    }
    languages = list as string[];
    if (body.motivation !== undefined && body.motivation !== null) motivation = text(body.motivation, 'motivation', 0, 1000);
    if (body.link !== undefined) {
      if (typeof body.link !== 'string' || !/^https:\/\/[^\s]{4,300}$/.test(body.link)) throw invalid('Lien invalide : https:// attendu.');
      link = body.link;
    }
  }
  return { role, displayName, languageId, languages, motivation, link, termsVersion: body.termsVersion as string,
    privacyVersion: body.privacyVersion as string };
}

async function publicSignup({ body, request }: Context) {
  const { role, displayName, languageId, languages, motivation, link } = await signupFields(body, request, false);
  const email = text(body.email, 'email', 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw invalid('Adresse e-mail invalide.');
  // Adresse déjà connue (compte ou demande ouverte) : même réponse, rien n'est créé (aucune énumération). Identités envoie
  // alors un rappel ou le lien de nouveau (EVO-094) : rien à simuler ici, le simulateur n'envoie aucun e-mail.
  const known = state().users.some((user) => emailOf(user) === email || user.email.toLowerCase() === email)
    || data().signups.some((signup) => signup.email === email && (signup.status === 'email_pending' || signup.status === 'awaiting_approval'));
  if (!known) {
    data().signups.push({ id: newId(), email, displayName, role, languageId, languages, motivation, link,
      termsVersion: body.termsVersion as string, privacyVersion: body.privacyVersion as string, acceptedAt: now(), status: 'email_pending',
      userId: null, emailVerifiedAt: null, decidedBy: null, decidedAt: null, decisionNote: null, createdAt: now() });
  }
  return { status: 202, body: { message: SENT_TEXT } };
}

/**
 * Inscription terminée par la session Google simulée (EVO-097), comme Identités : compte ouvert aussitôt avec l'accès
 * immédiat (EVO-095), en attente de validation sinon ; demande « google » déjà vérifiée, textes acceptés. 204.
 */
async function completeSignup({ body, request, sessionRole }: Context) {
  if (sessionRole !== 'google-nouveau') throw conflict('Cette adresse a déjà un compte LinguaKlar.');
  if (mockAccounts['google-nouveau']) throw conflict('Cette adresse a déjà un compte LinguaKlar.');
  const fields = await signupFields(body, request, true);
  const settings = await request<{ learner: boolean; teacher: boolean; immediateAccess: boolean }>('/public/signup-settings');
  if (!settings[fields.role]) {
    throw conflict(fields.role === 'teacher' ? 'Les inscriptions des professeurs sont fermées pour le moment.'
      : 'Les inscriptions des élèves sont fermées pour le moment.');
  }
  const id = newId();
  const email = mockAuthEmail('google-nouveau');
  state().users.push(newUser(id, fields.displayName, fields.role, {
    email, languageId: fields.languageId,
    teacherProfile: fields.role === 'teacher' ? { languages: fields.languages, levels: [], maxLearners: null, gradingDelayHours: null, bio: '',
      onboardedAt: null, acceptingNewStudents: null, courseCreationMode: null } : null,
  }));
  const immediate = settings.immediateAccess;
  data().signups.push({ id: newId(), email, displayName: fields.displayName, role: fields.role, languageId: fields.languageId,
    languages: fields.languages, motivation: fields.motivation, link: fields.link, termsVersion: fields.termsVersion,
    privacyVersion: fields.privacyVersion, acceptedAt: now(), status: 'awaiting_approval', userId: id, emailVerifiedAt: now(),
    decidedBy: null, decidedAt: null, decisionNote: null, createdAt: now(), accessOpened: immediate, source: 'google' });
  if (!immediate) data().pending.push(id);
  (data().terms ??= {})[id] = { termsVersion: fields.termsVersion, privacyVersion: fields.privacyVersion, acceptedAt: now() };
  data().google = id;
  mockAccounts['google-nouveau'] = id;
  return { status: 204, body: null };
}

function withdraw({ actor }: Context) {
  const signup = data().signups.find((item) => item.userId === actor.id && item.status === 'awaiting_approval');
  if (!signup || !data().pending.includes(actor.id)) throw conflict('Aucune demande d’inscription en attente pour ce compte.');
  signup.status = 'withdrawn';
  signup.decidedAt = now();
  dropPendingUser(actor.id);
  return { withdrawn: true };
}

// ---------------------------------------------------------------------------------------------------------------------
// Suppression et export (personne connectée)
// ---------------------------------------------------------------------------------------------------------------------

function requestMyDeletion({ actor, body }: Context) {
  if (typeof body.confirmEmail !== 'string' || body.confirmEmail.trim().toLowerCase() !== emailOf(actor)) {
    throw invalid('L’adresse saisie ne correspond pas à celle de votre compte.');
  }
  if (openDeletionOf(actor.id)) throw conflict('Une suppression est déjà programmée pour ce compte.');
  if (actor.role === 'admin' && activeAdmins().length <= 1) throw conflict('Le dernier compte d’administration ne peut pas être supprimé.');
  const deletion: DeletionRec = { id: newId(), userId: actor.id, displayName: actor.displayName, role: actor.role, requestedBy: 'self',
    requestedByName: null, reason: '', requestedAt: now(), scheduledFor: ahead(GRACE_DAYS), status: 'scheduled', steps: {}, lastError: null,
    cancelledAt: null, completedAt: null };
  data().deletions.push(deletion);
  return { status: 201, body: { deletion: myDeletion(deletion) } };
}

function cancelMyDeletion({ actor }: Context) {
  const deletion = openDeletionOf(actor.id);
  if (!deletion || !cancellableBySelf(deletion)) throw conflict('Aucune suppression annulable pour ce compte.');
  deletion.status = 'cancelled';
  deletion.cancelledAt = now();
  return { deletion: myDeletion(deletion) };
}

function exportMyData({ actor }: Context) {
  const account = data();
  const today = new Date().toISOString().slice(0, 10);
  const done = (account.exports[actor.id] ?? []).filter((at) => at.startsWith(today));
  if (done.length >= EXPORTS_PER_DAY) throw conflict('Trois exports par jour au plus : réessayez demain.');
  account.exports[actor.id] = [...done, now()];
  return {
    exportedAt: now(), userId: actor.id,
    profile: { displayName: actor.displayName, email: emailOf(actor), role: actor.role, languageId: actor.languageId, createdAt: actor.createdAt,
      acceptances: [{ document: 'terms', version: '2026-12' }, { document: 'privacy', version: '2026-12' }] },
    learning: { paths: state().paths.filter((path) => path.learnerId === actor.id).length },
    assessments: { exams: state().exams.filter((exam) => exam.learnerId === actor.id).length },
    tracking: { messages: state().messages.filter((message) => message.learnerId === actor.id || message.authorId === actor.id).length },
    media: { recordings: state().speech.filter((item) => item.learnerId === actor.id).length },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------------------------------------------------

function findSignup(id: string) {
  const signup = data().signups.find((item) => item.id === id);
  if (!signup) throw notFound('Demande introuvable.');
  return signup;
}

async function approve({ actor, params, body, request }: Context) {
  requireAdmin(actor);
  const signup = findSignup(params[0]);
  if (signup.status !== 'awaiting_approval' || !signup.userId) throw conflict('Cette demande n’attend plus de validation.');
  const user = userById(signup.userId);
  if (!user) throw conflict('Le compte de cette demande n’existe plus.');
  if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 500)) throw invalid('Note interne : 500 caractères au plus.');
  // EVO-134 : compte invité, son professeur est celui de son invitation (rattaché à la validation).
  if (signup.source === 'invitation') {
    if (body.teacherId !== undefined && body.teacherId !== null) throw invalid('Le professeur d’un compte invité est celui de son invitation.');
    user.teacherId = signup.plannedTeacherId ?? null;
    // École de l'invitation : l'élève y entre, son référent restant l'invitant.
    const school = signup.plannedSchoolId ? schoolData().schools.find((item) => item.id === signup.plannedSchoolId) : undefined;
    if (school && !school.members.some((member) => member.profileId === user.id)) {
      school.members.push({ profileId: user.id, name: user.displayName, role: signup.role === 'teacher' ? 'teacher' : 'learner',
        status: 'active', requestedAt: null, joinedAt: now(), message: '', referentId: signup.plannedTeacherId ?? null });
    }
  } else if (body.teacherId !== undefined && body.teacherId !== null) {
    const teacher = typeof body.teacherId === 'string' ? userById(body.teacherId) : undefined;
    if (signup.role !== 'learner' || !teacher || teacher.role !== 'teacher' || teacher.status !== 'active') throw invalid('Professeur référent invalide.');
    user.teacherId = teacher.id;
  }
  signup.status = 'approved';
  signup.decidedBy = { id: actor.id, name: actor.displayName };
  signup.decidedAt = now();
  signup.decisionNote = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
  const opened = data().pending.includes(user.id);
  data().pending = data().pending.filter((id) => id !== user.id);
  // EVO-149 : le titulaire apprend la validation (avis, vignette et notification sur l'appareil), comme Suivi.
  if (signup.source !== 'invitation') {
    notify(user.id, 'account_approved', 'Votre compte est validé', opened
      ? 'Bienvenue sur LinguaKlar : votre espace est ouvert.'
      : 'L’équipe LinguaKlar a vérifié votre inscription : votre compte est définitivement ouvert.', '/espace', null);
  }
  return request(`/admin/users/${user.id}`);
}

function reject({ actor, params, body }: Context) {
  requireAdmin(actor);
  const signup = findSignup(params[0]);
  if (signup.status !== 'awaiting_approval' && signup.status !== 'email_pending') throw conflict('Cette demande est déjà traitée.');
  const note = text(body.note, 'note', 1, 500);
  if (body.message !== undefined && (typeof body.message !== 'string' || body.message.length > 1000)) throw invalid('Message : 1 000 caractères au plus.');
  signup.status = 'rejected';
  signup.decidedBy = { id: actor.id, name: actor.displayName };
  signup.decidedAt = now();
  signup.decisionNote = note;
  // Compte déjà ouvert par l'accès immédiat (EVO-095) : supprimé avec ce qu'il a fait ; sinon jamais ouvert, retiré.
  if (signup.accessOpened && signup.userId) erase(signup.userId);
  else dropPendingUser(signup.userId);
  return signupDetail(signup);
}

function scheduleDeletion({ actor, params, body }: Context) {
  requireAdmin(actor);
  const user = userById(params[0]);
  if (!user || data().erased.includes(user.id)) throw notFound('Compte introuvable.');
  if (user.id === actor.id) throw conflict('Votre propre compte se supprime depuis Mon profil.');
  if (body.when !== 'grace' && body.when !== 'now') throw invalid('Moment de la suppression : grace ou now.');
  if (typeof body.reason !== 'string' || body.reason.length > 500) throw invalid('Motif interne : 500 caractères au plus.');
  const open = openDeletionOf(user.id);
  if (open) {
    // Comme Identités : une suppression déjà programmée peut être avancée à maintenant, jamais reprogrammée.
    if (body.when !== 'now' || open.status === 'processing') throw conflict('Une suppression est déjà programmée pour ce compte.');
    open.scheduledFor = now();
    if (body.reason.trim()) open.reason = body.reason.trim();
    runDue();
    return { status: 201, body: adminDeletion(open) };
  }
  if (user.role === 'admin' && user.status === 'active' && activeAdmins().length <= 1) throw conflict('Le dernier compte d’administration ne peut pas être supprimé.');
  const deletion: DeletionRec = { id: newId(), userId: user.id, displayName: user.displayName, role: user.role, requestedBy: 'admin',
    requestedByName: actor.displayName, reason: body.reason.trim(), requestedAt: now(), scheduledFor: body.when === 'now' ? now() : ahead(GRACE_DAYS),
    status: 'scheduled', steps: {}, lastError: null, cancelledAt: null, completedAt: null };
  data().deletions.push(deletion);
  if (body.when === 'now') runDue();
  return { status: 201, body: adminDeletion(deletion) };
}

function cancelDeletion({ actor, params }: Context) {
  requireAdmin(actor);
  const deletion = openDeletionOf(params[0]);
  if (!deletion || (deletion.status !== 'scheduled' && deletion.status !== 'waiting')) throw conflict('Aucune suppression annulable pour ce compte.');
  deletion.status = 'cancelled';
  deletion.cancelledAt = now();
  return adminDeletion(deletion);
}

function listDeletions({ actor, query }: Context) {
  requireAdmin(actor);
  runDue();
  const status = query.get('status');
  return { deletions: data().deletions
    .filter((deletion) => (status ? deletion.status === status : isOpen(deletion) || recent(deletion.completedAt ?? deletion.cancelledAt)))
    .map(adminDeletion) };
}

function listSignups({ actor, query }: Context) {
  requireAdmin(actor);
  const status = query.get('status');
  return { signups: data().signups
    .filter((signup) => (status ? signup.status === status
      : signup.status === 'email_pending' || signup.status === 'awaiting_approval' || recent(signup.decidedAt ?? signup.createdAt)))
    .map(signupSummary) };
}

/** Cloche de l'administration : demandes à valider (rouge au-delà de 14 jours) et suppressions bloquées. */
async function decorateSummary({ actor, next }: Context) {
  const summary = await next() as { total: number; todo: { kind: string; count: number; link: string; detail?: Record<string, number> | null }[] };
  if (actor.role !== 'admin' || !summary || !Array.isArray(summary.todo)) return summary;
  runDue();
  const awaiting = data().signups.filter((signup) => signup.status === 'awaiting_approval');
  const overdue = awaiting.filter((signup) => Date.now() - new Date(signup.emailVerifiedAt ?? signup.createdAt).getTime() > 14 * DAY).length;
  const blocked = data().deletions.filter((deletion) => deletion.status === 'waiting' || deletion.status === 'failed').length;
  const todo = [...summary.todo];
  if (awaiting.length) todo.push({ kind: 'signups', count: awaiting.length, link: '/espace/utilisateurs?onglet=demandes', detail: overdue ? { overdue } : null });
  if (blocked) todo.push({ kind: 'deletions', count: blocked, link: '/espace/utilisateurs?onglet=suppressions', detail: null });
  const added = todo.slice(summary.todo.length).reduce((sum, item) => sum + item.count, 0);
  return { ...summary, todo, total: summary.total + added };
}

const hiddenFromList = (id: string) => data().pending.includes(id) || data().erased.includes(id);

/** Versions courantes acceptées : après coup (`POST /me/terms`) ou à l'inscription publique. */
const current = (accepted: { termsVersion: string; privacyVersion: string } | undefined) =>
  Boolean(accepted && accepted.termsVersion === TERMS_VERSION && accepted.privacyVersion === PRIVACY_VERSION);
const termsPreviewKey = 'linguacap-mock-textes-a-accepter';
/** `?textes-a-accepter` (onglet) : les comptes d'exemple n'ont pas encore accepté les textes en vigueur. */
function termsPreview(): boolean {
  try {
    if (new URLSearchParams(window.location.search).has('textes-a-accepter')) window.sessionStorage.setItem(termsPreviewKey, '1');
    return window.sessionStorage.getItem(termsPreviewKey) === '1';
  } catch {
    return false;
  }
}
const termsPendingOf = (actor: UserRec) => termsPreview() && !current(data().terms?.[actor.id])
  && !data().signups.some((signup) => signup.userId === actor.id && current(signup));

function acceptTerms({ actor, body }: Context) {
  const unknown = Object.keys(body).find((key) => key !== 'termsVersion' && key !== 'privacyVersion');
  if (unknown) throw invalid(`Champ inconnu : ${unknown}.`);
  if (body.termsVersion !== TERMS_VERSION || body.privacyVersion !== PRIVACY_VERSION) {
    throw invalid('Ces textes ne sont plus les versions en vigueur : relisez-les avant de les accepter.');
  }
  (data().terms ??= {})[actor.id] = { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: now() };
  return { termsPending: false };
}

export function routes(): Route[] {
  ensureAccounts();
  return [
    ['POST', /^\/public\/signup$/, publicSignup],
    ['POST', /^\/signup\/completion$/, completeSignup],
    ['GET', /^\/me$/, async ({ actor, next }) => {
      runDue();
      const profile = await next() as Json;
      const review = pendingValidationOf(actor);
      return { ...profile, access: accessOf(actor), termsPending: termsPendingOf(actor), ...(review ? { pendingValidation: review } : {}) };
    }],
    ['POST', /^\/me\/signup\/withdraw$/, withdraw],
    // EVO-117 : invitation qui a ouvert le compte (page d'activation à l'image de l'école, permise en état restreint).
    ['GET', /^\/me\/invitation$/, ({ actor }) => {
      const signup = data().signups.find((item) => item.userId === actor.id && item.source === 'invitation');
      if (!signup) throw notFound('Aucune invitation n’a ouvert ce compte.');
      const school = signup.plannedSchoolId ? schoolData().schools.find((item) => item.id === signup.plannedSchoolId && item.status === 'active') : undefined;
      return { role: signup.role, inviterName: signup.invitedBy?.name ?? null, awaitingApproval: signup.status === 'awaiting_approval',
        school: school ? { id: school.id, name: school.name, logoUrl: school.logoUrl, color: school.color } : null };
    }],
    ['POST', /^\/me\/terms$/, acceptTerms],
    ['GET', /^\/me\/deletion$/, ({ actor }) => {
      const deletion = openDeletionOf(actor.id);
      return { deletion: deletion ? myDeletion(deletion) : null };
    }],
    ['POST', /^\/me\/deletion$/, requestMyDeletion],
    ['POST', /^\/me\/deletion\/cancel$/, cancelMyDeletion],
    ['POST', /^\/me\/deactivation$/, async ({ actor, request }) => {
      if (actor.status !== 'active') throw conflict('Ce compte n’est pas actif.');
      if (actor.role === 'admin' && !state().users.some((user) => user.id !== actor.id && user.role === 'admin' && user.status === 'active')) {
        throw conflict('Vous êtes le seul administrateur actif : LinguaKlar doit en garder au moins un.');
      }
      Object.assign(actor, { status: 'disabled', selfDeactivatedAt: now() });
      return request('/me');
    }],
    ['POST', /^\/me\/reactivation$/, async ({ actor, request }) => {
      if (actor.status !== 'disabled' || !actor.selfDeactivatedAt) {
        throw conflict('Ce compte n’est pas désactivé par vous : il ne peut pas être réactivé ainsi.');
      }
      Object.assign(actor, { status: 'active', selfDeactivatedAt: null });
      return request('/me');
    }],
    ['GET', /^\/me\/export$/, exportMyData],
    ['GET', /^\/admin\/signups$/, listSignups],
    ['GET', new RegExp(`^/admin/signups/${UUID}$`), ({ actor, params }) => { requireAdmin(actor); return signupDetail(findSignup(params[0])); }],
    ['POST', new RegExp(`^/admin/signups/${UUID}/approve$`), approve],
    ['POST', new RegExp(`^/admin/signups/${UUID}/reject$`), reject],
    ['POST', new RegExp(`^/admin/users/${UUID}/deletion$`), scheduleDeletion],
    ['POST', new RegExp(`^/admin/users/${UUID}/deletion/cancel$`), cancelDeletion],
    ['GET', /^\/admin\/deletions$/, listDeletions],
    ['GET', /^\/admin\/users$/, async ({ next }) => {
      runDue();
      const rows = await next();
      return Array.isArray(rows) ? rows.filter((row: { id?: string }) => !row.id || !hiddenFromList(row.id)) : rows;
    }],
    ['GET', new RegExp(`^/admin/users/${UUID}$`), async ({ params, next }) => {
      const detail = await next() as Json;
      const deletion = latestDeletionOf(params[0]);
      return { ...detail, deletion: deletion && deletion.status !== 'cancelled' ? adminDeletion(deletion) : null };
    }],
    ['GET', /^\/notifications\/summary$/, decorateSummary],
  ];
}
