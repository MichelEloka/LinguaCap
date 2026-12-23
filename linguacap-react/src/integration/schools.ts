/*
 * Écoles (EVO-098 à EVO-101, contrat 1.34.0) : routes des membres chez Identités (école, adhésions, demandes, réglages,
 * code d'invitation, principal, référents, logo) et chez Suivi (camarades, classement, fil de l'école, messages entre
 * élèves). Mêmes conventions que le reste de la passerelle : `null` explicite, dates ISO 8601, erreurs `{ code, message }`
 * (400, 403, 404, 409) dont le message, en français, s'affiche tel quel.
 *
 * Identités :
 * - GET /schools/mine → `SchoolDetail` (404 sans école) ; GET /schools/search?q= → `SchoolCard[]` (2 à 80 caractères) ;
 *   POST /schools `{ name, description? }` (professeur) ; POST /schools/{id}/requests `{ message? }` ;
 *   POST /schools/join `{ code }` (élève) ; POST /schools/requests/cancel `{}` → `{ cancelled }`.
 * - Professeurs : POST /schools/{id}/requests/{memberId}/(accept|refuse) `{ message? }` ;
 *   POST /schools/{id}/members/{memberId}/remove `{}` ; POST /schools/{id}/leave `{}` → `{ left, schoolDeleted }`.
 * - Principal : PUT /schools/{id} `{ name?, description?, color? }` ; PUT /schools/{id}/settings ; POST /schools/{id}/code
 *   `{}` (nouveau code) ; POST /schools/{id}/principal `{ memberId }` ; PUT /schools/{id}/learners/{learnerId}/referent
 *   `{ teacherId }` ; PUT /schools/{id}/logo `{ photoId | null }` (photo déposée comme une photo de profil, en trois temps,
 *   sans devenir la photo du compte).
 * Suivi :
 * - GET /schools/{id}/classmates ; GET /schools/{id}/ranking?level=&period=progress|week ; GET|PUT /me/ranking
 *   `{ hidden }` (élève) ; GET /schools/{id}/wall?cursor= ; POST /schools/{id}/wall `{ text, clientId }` ;
 *   POST /schools/{id}/wall/{postId}/hide `{}` (professeurs de l'école, administration).
 * - Élèves : GET /peers/threads ; GET /peers/{learnerId}/messages?before= ; POST /peers/{learnerId}/messages
 *   `{ text, clientId }` ; POST /peers/{learnerId}/read `{ upTo }`.
 *
 * Vague 2 (EVO-103 à EVO-106, contrat 1.36.0), chez Identités :
 * - Rattachement : GET /schools/join-impact (professeur) → `{ learners, pendingRequests }`, ses élèves sans école et ses
 *   demandes de suivi en attente, qui rejoindront l'école avec lui (avertissement avant de créer, demander ou accepter).
 * - Invitations de professeurs (principal) : POST /schools/{id}/teacher-invitations `{ email, displayName }` → 201
 *   `SchoolTeacherInvitation` ; GET /schools/{id}/teacher-invitations → `{ invitations }` ;
 *   POST /schools/{id}/teacher-invitations/{invitationId}/(cancel|resend) `{}`.
 * - Invitations reçues (professeur) : GET /me/school-invitations → `{ invitations }` ;
 *   POST /me/school-invitations/{id}/accept `{}` → `SchoolDetail` ; POST /me/school-invitations/{id}/decline `{}`.
 */
import { isSchoolColor, type SchoolColor } from '../design/palette';
import { requestApi, safePhotoUrl, type SchoolRole } from './api';
import { levelCodes, type LevelCode } from './v2';

// ---------------------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------------------

export type SchoolStatus = 'active' | 'suspended' | 'deletion_scheduled';
export type SchoolMemberStatus = 'pending' | 'active';
export type LearnerApproval = 'any_teacher' | 'principal';

/** École trouvée par la recherche (écoles listées et actives). */
export interface SchoolCard {
  id: string;
  name: string;
  description: string;
  color: SchoolColor;
  logoUrl: string | null;
  teacherCount: number;
  learnerCount: number;
}

export interface SchoolPerson { id: string; displayName: string; photoUrl: string | null }

/** Adhésion de l'appelant : rôle, demande en attente ou membre actif, message de sa demande. */
export interface SchoolMembership {
  role: SchoolRole;
  status: SchoolMemberStatus;
  requestedAt: string | null;
  joinedAt: string | null;
  message: string | null;
}

/** Membre actif : `referentId`, professeur référent d'un élève (null pour un professeur ou un élève sans référent). */
export interface SchoolMember {
  id: string;
  displayName: string;
  photoUrl: string | null;
  role: SchoolRole;
  joinedAt: string | null;
  referentId: string | null;
}

/** Demande d'adhésion que l'appelant peut trancher. */
export interface SchoolRequest {
  memberId: string;
  displayName: string;
  photoUrl: string | null;
  role: 'teacher' | 'learner';
  message: string | null;
  requestedAt: string | null;
}

export interface SchoolSettings {
  learnerApproval: LearnerApproval;
  codeEnabled: boolean;
  wallEnabled: boolean;
  peerMessages: boolean;
  rankingEnabled: boolean;
  listed: boolean;
}
export type SchoolSettingsChange = Partial<SchoolSettings>;

/**
 * École vue par un membre. Selon l'appelant : demande en attente (école seule), élève (réglages et professeurs),
 * professeur (élèves, code d'invitation, demandes qu'il peut trancher), principal (toutes les demandes).
 */
export interface SchoolDetail {
  id: string;
  name: string;
  description: string;
  color: SchoolColor;
  logoUrl: string | null;
  status: SchoolStatus;
  createdAt: string | null;
  principal: SchoolPerson | null;
  teacherCount: number;
  learnerCount: number;
  me: SchoolMembership | null;
  settings: SchoolSettings | null;
  inviteCode: string | null;
  teachers: SchoolMember[] | null;
  learners: SchoolMember[] | null;
  requests: SchoolRequest[] | null;
}

export interface SchoolUpdate { name?: string; description?: string; color?: SchoolColor }
export interface SchoolLeaveResult { left: boolean; schoolDeleted: boolean }

export interface Classmate {
  learnerId: string;
  name: string;
  photoUrl: string | null;
  targetLevel: LevelCode | null;
  progressPercent: number | null;
  weekPoints: number;
  me: boolean;
  canMessage: boolean;
}
export interface ClassmateList { schoolId: string; weekStart: string | null; classmates: Classmate[] }

export type RankingPeriod = 'progress' | 'week';
export interface RankingRow { rank: number; learnerId: string; name: string; photoUrl: string | null; value: number; me: boolean }
export interface SchoolRanking {
  schoolId: string;
  level: LevelCode | null;
  period: RankingPeriod;
  levels: LevelCode[];
  weekStart: string | null;
  hidden: boolean;
  rows: RankingRow[];
}

export type WallAuthorRole = 'principal' | 'teacher' | 'learner';
export interface WallPost {
  id: string;
  schoolId: string;
  authorId: string;
  authorName: string;
  authorRole: WallAuthorRole;
  authorPhotoUrl: string | null;
  text: string;
  createdAt: string;
  hidden: boolean;
  mine: boolean;
  canHide: boolean;
}
/** `unread` (EVO-145) : publications des autres membres non lues, sur 14 jours au plus (0 pour l'administration). */
export interface WallPage { posts: WallPost[]; nextCursor: string | null; canPost: boolean; canModerate: boolean; unread: number }

export interface PeerLastMessage { id: string; mine: boolean; preview: string; sentAt: string }
export interface PeerThread {
  learnerId: string;
  name: string;
  photoUrl: string | null;
  lastMessage: PeerLastMessage | null;
  unread: number;
  canWrite: boolean;
  readOnlyReason: string | null;
}
export interface PeerMessage {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  sentAt: string;
  mine: boolean;
  readByOther: boolean;
  hidden: boolean;
}
/** Conversation : messages du plus ancien au plus récent ; `nextBefore`, borne de la page plus ancienne. */
export interface PeerPage { thread: PeerThread; messages: PeerMessage[]; nextBefore: string | null }

/**
 * Ce qu'entraîne l'arrivée d'un professeur dans une école (EVO-103) : ses élèves sans école la rejoignent avec lui,
 * ainsi que ceux dont il acceptera la demande de suivi (`pendingRequests` en attente aujourd'hui).
 */
export interface SchoolJoinImpact { learners: number; pendingRequests: number }

/** `new_account` : adresse inconnue, compte professeur ouvert dans l'école ; `existing_teacher` : professeur déjà inscrit. */
export type TeacherInvitationKind = 'new_account' | 'existing_teacher';
export type TeacherInvitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';

/** Invitation d'un professeur par le principal (EVO-104) ; `teacher` : compte concerné, une fois connu. */
export interface SchoolTeacherInvitation {
  id: string;
  email: string;
  displayName: string;
  kind: TeacherInvitationKind;
  status: TeacherInvitationStatus;
  invitedAt: string | null;
  expiresAt: string | null;
  decidedAt: string | null;
  teacher: SchoolPerson | null;
}

/** Invitation reçue par un professeur sans école : l'école (logo, nom, principal), qui l'invite et l'échéance. */
export interface ReceivedSchoolInvitation {
  id: string;
  school: { id: string; name: string; color: SchoolColor; logoUrl: string | null; principal: { id: string; displayName: string } | null };
  invitedBy: { id: string; displayName: string } | null;
  invitedAt: string | null;
  expiresAt: string | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Libellés
// ---------------------------------------------------------------------------------------------------------------------

export const schoolRoleLabels: Record<SchoolRole, string> = { principal: 'Principal', teacher: 'Professeur', learner: 'Élève' };
export const learnerApprovalLabels: Record<LearnerApproval, string> = {
  any_teacher: 'Tout professeur de l’école',
  principal: 'Le principal seulement',
};
export const teacherInvitationStatusLabels: Record<TeacherInvitationStatus, string> = {
  pending: 'En attente', accepted: 'Acceptée', declined: 'Refusée', cancelled: 'Annulée', expired: 'Expirée',
};
export const teacherInvitationKindLabels: Record<TeacherInvitationKind, string> = {
  new_account: 'Nouveau compte', existing_teacher: 'Professeur déjà inscrit',
};
/** Durée de validité d'une invitation de professeur (jours) et longueurs acceptées. */
export const teacherInvitationLimits = { days: 14, perDay: 20, nameMin: 2, nameMax: 80, emailMax: 254 } as const;

/** « Vos 3 élèves rejoindront l'école avec vous, ainsi que… » : l'avertissement donné avant de rejoindre une école. */
export function joinImpactText(impact: SchoolJoinImpact | null) {
  const later = 'les élèves dont vous accepterez la demande';
  const pending = impact && impact.pendingRequests > 0 ? ` (${impact.pendingRequests} en attente)` : '';
  const first = !impact
    ? `Vos élèves rejoindront l’école avec vous, ainsi que ${later}.`
    : impact.learners > 1 ? `Vos ${impact.learners} élèves rejoindront l’école avec vous, ainsi que ${later}${pending}.`
    : impact.learners === 1 ? `Votre élève rejoindra l’école avec vous, ainsi que ${later}${pending}.`
    : `Les élèves dont vous accepterez la demande rejoindront l’école avec vous${pending}.`;
  return `${first} Si vous quittez un jour l’école, vos élèves y resteront et le principal deviendra leur professeur.`;
}

/** « Vos 2 élèves restent dans l'école ; le principal devient leur professeur. » (départ ou retrait d'un professeur). */
export function teacherLeaveText(learners: number, who: 'self' | 'other' = 'self', name = '') {
  if (who === 'other') {
    return learners > 1 ? `Ses ${learners} élèves restent dans l’école ; vous devenez leur professeur.`
      : learners === 1 ? 'Son élève reste dans l’école ; vous devenez son professeur.'
      : `${name} n’a pas d’élève dans l’école.`;
  }
  return learners > 1 ? `Vos ${learners} élèves restent dans l’école ; le principal devient leur professeur.`
    : learners === 1 ? 'Votre élève reste dans l’école ; le principal devient son professeur.'
    : 'Vous n’avez pas d’élève dans l’école.';
}

/** Code d'invitation lisible : deux groupes de quatre caractères (« TILL-2345 »). */
export function formatInviteCode(code: string) {
  const clean = code.replace(/[\s-]/g, '').toUpperCase();
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

/** Code saisi par un élève : espaces, tirets et casse ignorés (comme le serveur). */
export function normalizeInviteCode(code: string) {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

// ---------------------------------------------------------------------------------------------------------------------
// Lectures sûres
// ---------------------------------------------------------------------------------------------------------------------

type Data = Record<string, unknown>;
const record = (value: unknown): Data => (typeof value === 'object' && value !== null ? value as Data : {});
const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const textOrNull = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
const list = (value: unknown) => (Array.isArray(value) ? value : []);
const levelSet = new Set<string>(levelCodes);
const level = (value: unknown): LevelCode | null => (typeof value === 'string' && levelSet.has(value) ? value as LevelCode : null);
const role = (value: unknown): SchoolRole => (value === 'principal' || value === 'teacher' ? value : 'learner');

export function parseSchoolCard(value: unknown): SchoolCard {
  const data = record(value);
  return {
    id: text(data.id), name: text(data.name), description: text(data.description),
    color: isSchoolColor(data.color) ? data.color : 'sapin', logoUrl: safePhotoUrl(data.logoUrl),
    teacherCount: count(data.teacherCount), learnerCount: count(data.learnerCount),
  };
}

function parsePerson(value: unknown): SchoolPerson | null {
  const data = record(value);
  return typeof data.id === 'string' ? { id: data.id, displayName: text(data.displayName), photoUrl: safePhotoUrl(data.photoUrl) } : null;
}

function parseMember(value: unknown): SchoolMember {
  const data = record(value);
  return {
    id: text(data.id), displayName: text(data.displayName), photoUrl: safePhotoUrl(data.photoUrl), role: role(data.role),
    joinedAt: textOrNull(data.joinedAt), referentId: textOrNull(data.referentId),
  };
}

function parseRequest(value: unknown): SchoolRequest {
  const data = record(value);
  return {
    memberId: text(data.memberId), displayName: text(data.displayName), photoUrl: safePhotoUrl(data.photoUrl),
    role: data.role === 'teacher' ? 'teacher' : 'learner', message: textOrNull(data.message), requestedAt: textOrNull(data.requestedAt),
  };
}

function parseSettings(value: unknown): SchoolSettings | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Data;
  return {
    learnerApproval: data.learnerApproval === 'principal' ? 'principal' : 'any_teacher', codeEnabled: data.codeEnabled === true,
    wallEnabled: data.wallEnabled === true, peerMessages: data.peerMessages === true, rankingEnabled: data.rankingEnabled === true,
    listed: data.listed === true,
  };
}

export function parseSchoolDetail(value: unknown): SchoolDetail {
  const data = record(value);
  const me = typeof data.me === 'object' && data.me !== null ? data.me as Data : null;
  const people = (items: unknown) => (Array.isArray(items) ? items.map(parseMember) : null);
  return {
    ...parseSchoolCard(data),
    status: data.status === 'suspended' || data.status === 'deletion_scheduled' ? data.status : 'active',
    createdAt: textOrNull(data.createdAt),
    principal: parsePerson(data.principal),
    me: me ? {
      role: role(me.role), status: me.status === 'pending' ? 'pending' : 'active', requestedAt: textOrNull(me.requestedAt),
      joinedAt: textOrNull(me.joinedAt), message: textOrNull(me.message),
    } : null,
    settings: parseSettings(data.settings),
    inviteCode: textOrNull(data.inviteCode),
    teachers: people(data.teachers),
    learners: people(data.learners),
    requests: Array.isArray(data.requests) ? data.requests.map(parseRequest) : null,
  };
}

export function parseClassmates(value: unknown): ClassmateList {
  const data = record(value);
  return {
    schoolId: text(data.schoolId), weekStart: textOrNull(data.weekStart),
    classmates: list(data.classmates).map((item) => {
      const mate = record(item);
      return {
        learnerId: text(mate.learnerId), name: text(mate.name), photoUrl: safePhotoUrl(mate.photoUrl), targetLevel: level(mate.targetLevel),
        progressPercent: typeof mate.progressPercent === 'number' ? Math.max(0, Math.min(100, Math.round(mate.progressPercent))) : null,
        weekPoints: count(mate.weekPoints), me: mate.me === true, canMessage: mate.canMessage === true,
      };
    }),
  };
}

export function parseRanking(value: unknown): SchoolRanking {
  const data = record(value);
  return {
    schoolId: text(data.schoolId), level: level(data.level), period: data.period === 'week' ? 'week' : 'progress',
    levels: list(data.levels).map(level).filter((item): item is LevelCode => item !== null),
    weekStart: textOrNull(data.weekStart), hidden: data.hidden === true,
    rows: list(data.rows).map((item) => {
      const row = record(item);
      return {
        rank: count(row.rank), learnerId: text(row.learnerId), name: text(row.name), photoUrl: safePhotoUrl(row.photoUrl),
        value: count(row.value), me: row.me === true,
      };
    }),
  };
}

export function parseWallPost(value: unknown): WallPost {
  const data = record(value);
  const author = data.authorRole === 'principal' || data.authorRole === 'teacher' ? data.authorRole : 'learner';
  return {
    id: text(data.id), schoolId: text(data.schoolId), authorId: text(data.authorId), authorName: text(data.authorName), authorRole: author,
    authorPhotoUrl: safePhotoUrl(data.authorPhotoUrl), text: text(data.text), createdAt: text(data.createdAt), hidden: data.hidden === true,
    mine: data.mine === true, canHide: data.canHide === true,
  };
}

export function parseWallPage(value: unknown): WallPage {
  const data = record(value);
  return {
    posts: list(data.posts).map(parseWallPost), nextCursor: textOrNull(data.nextCursor), canPost: data.canPost === true,
    canModerate: data.canModerate === true, unread: count(data.unread),
  };
}

export function parsePeerThread(value: unknown): PeerThread {
  const data = record(value);
  const last = typeof data.lastMessage === 'object' && data.lastMessage !== null ? data.lastMessage as Data : null;
  return {
    learnerId: text(data.learnerId), name: text(data.name), photoUrl: safePhotoUrl(data.photoUrl),
    lastMessage: last ? { id: text(last.id), mine: last.mine === true, preview: text(last.preview), sentAt: text(last.sentAt) } : null,
    unread: count(data.unread), canWrite: data.canWrite === true, readOnlyReason: textOrNull(data.readOnlyReason),
  };
}

export function parsePeerMessage(value: unknown): PeerMessage {
  const data = record(value);
  return {
    id: text(data.id), authorId: text(data.authorId), authorName: text(data.authorName), text: text(data.text), sentAt: text(data.sentAt),
    mine: data.mine === true, readByOther: data.readByOther === true, hidden: data.hidden === true,
  };
}

export function parsePeerPage(value: unknown): PeerPage {
  const data = record(value);
  return { thread: parsePeerThread(data.thread), messages: list(data.messages).map(parsePeerMessage), nextBefore: textOrNull(data.nextBefore) };
}

/** Nombre d'élèves : un compte, ou la liste elle-même (le contrat dit le nombre ; la liste est tolérée). */
const amount = (value: unknown) => (Array.isArray(value) ? value.length : count(value));

export function parseJoinImpact(value: unknown): SchoolJoinImpact {
  const data = record(value);
  return { learners: amount(data.learners), pendingRequests: amount(data.pendingRequests) };
}

const invitationStatuses = new Set<string>(['pending', 'accepted', 'declined', 'cancelled', 'expired']);
export function parseTeacherInvitation(value: unknown): SchoolTeacherInvitation {
  const data = record(value);
  return {
    id: text(data.id), email: text(data.email), displayName: text(data.displayName),
    kind: data.kind === 'existing_teacher' ? 'existing_teacher' : 'new_account',
    status: typeof data.status === 'string' && invitationStatuses.has(data.status) ? data.status as TeacherInvitationStatus : 'pending',
    invitedAt: textOrNull(data.invitedAt), expiresAt: textOrNull(data.expiresAt), decidedAt: textOrNull(data.decidedAt),
    teacher: parsePerson(data.teacher),
  };
}

function namedPerson(value: unknown) {
  const data = record(value);
  return typeof data.id === 'string' ? { id: data.id, displayName: text(data.displayName) } : null;
}

export function parseReceivedInvitation(value: unknown): ReceivedSchoolInvitation {
  const data = record(value);
  const school = record(data.school);
  return {
    id: text(data.id),
    school: {
      id: text(school.id), name: text(school.name), color: isSchoolColor(school.color) ? school.color : 'sapin', logoUrl: safePhotoUrl(school.logoUrl),
      principal: namedPerson(school.principal),
    },
    invitedBy: namedPerson(data.invitedBy), invitedAt: textOrNull(data.invitedAt), expiresAt: textOrNull(data.expiresAt),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Appels (Identités)
// ---------------------------------------------------------------------------------------------------------------------

const id = encodeURIComponent;
// Méthode écrite en toutes lettres à chaque appel : tests/contract.spec.ts la relit pour vérifier le contrat.
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;

/** École de l'appelant (membre ou demande en attente), null sans école (404). */
export async function fetchMySchool(token: string): Promise<SchoolDetail | null> {
  try {
    return parseSchoolDetail(await requestApi('/schools/mine', token));
  } catch (error) {
    if (statusOf(error) === 404) return null;
    throw error;
  }
}

export async function searchSchools(token: string, query: string): Promise<SchoolCard[]> {
  return list(await requestApi(`/schools/search?q=${id(query.trim())}`, token)).map(parseSchoolCard);
}

export async function createSchool(token: string, name: string, description: string): Promise<SchoolDetail> {
  const body: Data = { name: name.trim() };
  if (description.trim()) body.description = description.trim();
  return parseSchoolDetail(await requestApi('/schools', token, { method: 'POST', body }));
}

const withMessage = (message: string) => (message.trim() ? { message: message.trim() } : {});

export async function requestToJoin(token: string, schoolId: string, message: string): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/schools/${id(schoolId)}/requests`, token, { method: 'POST', body: withMessage(message) }));
}

export async function joinWithCode(token: string, code: string): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi('/schools/join', token, { method: 'POST', body: { code: normalizeInviteCode(code) } }));
}

export async function cancelSchoolRequest(token: string): Promise<void> {
  await requestApi('/schools/requests/cancel', token, { method: 'POST', body: {} });
}

export async function answerSchoolRequest(token: string, schoolId: string, memberId: string, decision: 'accept' | 'refuse',
  message: string): Promise<SchoolDetail> {
  const body = withMessage(message);
  return parseSchoolDetail(decision === 'accept'
    ? await requestApi(`/schools/${id(schoolId)}/requests/${id(memberId)}/accept`, token, { method: 'POST', body })
    : await requestApi(`/schools/${id(schoolId)}/requests/${id(memberId)}/refuse`, token, { method: 'POST', body }));
}

export async function removeSchoolMember(token: string, schoolId: string, memberId: string): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/schools/${id(schoolId)}/members/${id(memberId)}/remove`, token, { method: 'POST', body: {} }));
}

export async function leaveSchool(token: string, schoolId: string): Promise<SchoolLeaveResult> {
  const data = record(await requestApi(`/schools/${id(schoolId)}/leave`, token, { method: 'POST', body: {} }));
  return { left: data.left === true, schoolDeleted: data.schoolDeleted === true };
}

export async function updateSchool(token: string, schoolId: string, change: SchoolUpdate): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/schools/${id(schoolId)}`, token, { method: 'PUT', body: change }));
}

export async function changeSchoolSettings(token: string, schoolId: string, change: SchoolSettingsChange): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/schools/${id(schoolId)}/settings`, token, { method: 'PUT', body: change }));
}

export async function regenerateInviteCode(token: string, schoolId: string): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/schools/${id(schoolId)}/code`, token, { method: 'POST', body: {} }));
}

export async function passPrincipalRole(token: string, schoolId: string, memberId: string): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/schools/${id(schoolId)}/principal`, token, { method: 'POST', body: { memberId } }));
}

export async function changeReferent(token: string, schoolId: string, learnerId: string, teacherId: string): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/schools/${id(schoolId)}/learners/${id(learnerId)}/referent`, token, { method: 'PUT', body: { teacherId } }));
}

/** Logo de l'école : photo déjà déposée et finalisée (`photoId`), ou null pour le retirer. */
export async function setSchoolLogo(token: string, schoolId: string, photoId: string | null): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/schools/${id(schoolId)}/logo`, token, { method: 'PUT', body: { photoId } }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Appels de la vague 2 (Identités) : rattachement des élèves, invitations de professeurs
// ---------------------------------------------------------------------------------------------------------------------

/** Élèves et demandes de suivi en attente qui rejoindraient l'école avec le professeur (avant de créer, demander, accepter). */
export async function fetchJoinImpact(token: string): Promise<SchoolJoinImpact> {
  return parseJoinImpact(await requestApi('/schools/join-impact', token));
}

/** Invitations de professeurs envoyées par l'école (principal), de la plus récente à la plus ancienne. */
export async function fetchTeacherInvitations(token: string, schoolId: string): Promise<SchoolTeacherInvitation[]> {
  return list(record(await requestApi(`/schools/${id(schoolId)}/teacher-invitations`, token)).invitations).map(parseTeacherInvitation);
}

export async function inviteTeacher(token: string, schoolId: string, email: string, displayName: string): Promise<SchoolTeacherInvitation> {
  const body = { email: email.trim(), displayName: displayName.replace(/\s+/g, ' ').trim() };
  return parseTeacherInvitation(await requestApi(`/schools/${id(schoolId)}/teacher-invitations`, token, { method: 'POST', body }));
}

export async function cancelTeacherInvitation(token: string, schoolId: string, invitationId: string): Promise<SchoolTeacherInvitation> {
  return parseTeacherInvitation(await requestApi(`/schools/${id(schoolId)}/teacher-invitations/${id(invitationId)}/cancel`, token, { method: 'POST', body: {} }));
}

export async function resendTeacherInvitation(token: string, schoolId: string, invitationId: string): Promise<SchoolTeacherInvitation> {
  return parseTeacherInvitation(await requestApi(`/schools/${id(schoolId)}/teacher-invitations/${id(invitationId)}/resend`, token, { method: 'POST', body: {} }));
}

/** Invitations d'école reçues par le professeur, en attente de sa réponse. */
export async function fetchMySchoolInvitations(token: string): Promise<ReceivedSchoolInvitation[]> {
  return list(record(await requestApi('/me/school-invitations', token)).invitations).map(parseReceivedInvitation).filter((item) => item.id);
}

/** Accepter : le professeur entre dans l'école avec ses élèves (EVO-103). */
export async function acceptSchoolInvitation(token: string, invitationId: string): Promise<SchoolDetail> {
  return parseSchoolDetail(await requestApi(`/me/school-invitations/${id(invitationId)}/accept`, token, { method: 'POST', body: {} }));
}

export async function declineSchoolInvitation(token: string, invitationId: string): Promise<void> {
  await requestApi(`/me/school-invitations/${id(invitationId)}/decline`, token, { method: 'POST', body: {} });
}

// ---------------------------------------------------------------------------------------------------------------------
// Appels (Suivi)
// ---------------------------------------------------------------------------------------------------------------------

export async function fetchClassmates(token: string, schoolId: string): Promise<ClassmateList> {
  return parseClassmates(await requestApi(`/schools/${id(schoolId)}/classmates`, token));
}

export async function fetchRanking(token: string, schoolId: string, period: RankingPeriod, level: LevelCode | null): Promise<SchoolRanking> {
  const query = new URLSearchParams({ period });
  if (level) query.set('level', level);
  return parseRanking(await requestApi(`/schools/${id(schoolId)}/ranking?${query.toString()}`, token));
}

/** Retrait du classement (élève) : il s'y voit toujours, les autres ne le voient plus. */
export async function fetchRankingSetting(token: string): Promise<boolean> {
  return record(await requestApi('/me/ranking', token)).hidden === true;
}

export async function saveRankingSetting(token: string, hidden: boolean): Promise<boolean> {
  return record(await requestApi('/me/ranking', token, { method: 'PUT', body: { hidden } })).hidden === true;
}

export async function fetchWall(token: string, schoolId: string, cursor?: string | null): Promise<WallPage> {
  const query = cursor ? `?cursor=${id(cursor)}` : '';
  return parseWallPage(await requestApi(`/schools/${id(schoolId)}/wall${query}`, token));
}

/** EVO-145 : fil de l'école lu jusqu'à une publication (la plus récente affichée) ; renvoie les non-lus restants. */
export async function markWallRead(token: string, schoolId: string, upTo: string): Promise<number> {
  return count(record(await requestApi(`/schools/${id(schoolId)}/wall/read`, token, { method: 'POST', body: { upTo } })).unread);
}

export async function publishOnWall(token: string, schoolId: string, message: string, clientId: string): Promise<WallPost> {
  return parseWallPost(await requestApi(`/schools/${id(schoolId)}/wall`, token, { method: 'POST', body: { text: message, clientId } }));
}

export async function hideWallPost(token: string, schoolId: string, postId: string): Promise<WallPost> {
  return parseWallPost(await requestApi(`/schools/${id(schoolId)}/wall/${id(postId)}/hide`, token, { method: 'POST', body: {} }));
}

export async function fetchPeerThreads(token: string): Promise<PeerThread[]> {
  return list(record(await requestApi('/peers/threads', token)).threads).map(parsePeerThread);
}

export async function fetchPeerMessages(token: string, learnerId: string, before?: string | null): Promise<PeerPage> {
  const query = before ? `?before=${id(before)}` : '';
  return parsePeerPage(await requestApi(`/peers/${id(learnerId)}/messages${query}`, token));
}

export async function sendPeerMessage(token: string, learnerId: string, message: string, clientId: string): Promise<PeerMessage> {
  return parsePeerMessage(await requestApi(`/peers/${id(learnerId)}/messages`, token, { method: 'POST', body: { text: message, clientId } }));
}

export async function markPeerThreadRead(token: string, learnerId: string, upTo: string): Promise<number> {
  return count(record(await requestApi(`/peers/${id(learnerId)}/read`, token, { method: 'POST', body: { upTo } })).unread);
}
