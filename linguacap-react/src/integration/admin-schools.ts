/*
 * Écoles vues par l'administration (EVO-098) : toute l'administration lit la liste (`GET /admin/schools`,
 * recherche `q` et état `status`) et les fiches (`GET /admin/schools/{id}`) ; le droit délégable « schools.manage »
 * (supra et chef administrateur d'office) permet de modifier le nom, la description et la couleur, de suspendre, de
 * réactiver, de supprimer une école (motif interne) et d'en changer le principal. Chaque action renvoie la fiche à jour.
 * Les messages d'erreur d'Identités sont remontés tels quels.
 * Vague 2 (EVO-104, contrat 1.36.0) : la fiche montre les 50 dernières invitations de professeurs (`teacherInvitations`) ;
 * `POST /admin/schools/{id}/members/{memberId}/remove` `{ reason }` retire un professeur ou un élève (jamais le principal).
 */
import { requestApi } from './api';
import { isSchoolColor, type SchoolColor } from '../design/palette';
import { parseTeacherInvitation, type SchoolTeacherInvitation } from './schools';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const textOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
const list = (value: unknown) => (Array.isArray(value) ? value : []);

export type SchoolStatus = 'active' | 'suspended' | 'deleted';
export type SchoolMemberRole = 'principal' | 'teacher' | 'learner';
export type SchoolLearnerApproval = 'any_teacher' | 'principal';

export interface SchoolPerson { id: string; displayName: string; photoUrl: string | null }
/** Membre actif ; `referentId` : référent d'un élève (null pour un professeur). */
export interface SchoolMember extends SchoolPerson { role: SchoolMemberRole; joinedAt: string | null; referentId: string | null }
/** Demande d'adhésion en attente. */
export interface SchoolRequest { memberId: string; displayName: string; photoUrl: string | null; role: 'teacher' | 'learner'; message: string; requestedAt: string | null }
export interface SchoolSettings {
  learnerApproval: SchoolLearnerApproval; codeEnabled: boolean; wallEnabled: boolean; peerMessages: boolean; rankingEnabled: boolean; listed: boolean;
}

/** Ligne de la liste de l'administration. */
export interface AdminSchool {
  id: string; name: string; color: SchoolColor; logoUrl: string | null; status: SchoolStatus; listed: boolean; principal: SchoolPerson | null;
  teacherCount: number; learnerCount: number; pendingRequests: number; createdAt: string;
}

/** Fiche d'une école : membres actifs, demandes, réglages, code, motifs internes (une école supprimée garde sa fiche, sans membre). */
export interface AdminSchoolDetail extends AdminSchool {
  description: string; settings: SchoolSettings; inviteCode: string | null; teachers: SchoolMember[]; learners: SchoolMember[];
  requests: SchoolRequest[]; createdBy: string | null; updatedAt: string; suspendedAt: string | null; suspensionReason: string;
  deletedAt: string | null; deletionReason: string;
  /** Invitations de professeurs envoyées par le principal, les plus récentes d'abord (absentes d'un service antérieur : []). */
  teacherInvitations: SchoolTeacherInvitation[];
}

export interface SchoolChange { name?: string; description?: string; color?: SchoolColor }

const statuses: readonly SchoolStatus[] = ['active', 'suspended', 'deleted'];
const statusOf = (value: unknown): SchoolStatus => (statuses.includes(value as SchoolStatus) ? value as SchoolStatus : 'active');

function person(raw: unknown): SchoolPerson | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null;
  return { id: raw.id, displayName: text(raw.displayName) || 'Compte inconnu', photoUrl: textOrNull(raw.photoUrl) };
}

function member(raw: unknown): SchoolMember | null {
  const base = person(raw);
  if (!base || !isObject(raw)) return null;
  const role: SchoolMemberRole = raw.role === 'principal' || raw.role === 'teacher' ? raw.role : 'learner';
  return { ...base, role, joinedAt: textOrNull(raw.joinedAt), referentId: textOrNull(raw.referentId) };
}

function request(raw: unknown): SchoolRequest | null {
  if (!isObject(raw) || typeof raw.memberId !== 'string') return null;
  return {
    memberId: raw.memberId, displayName: text(raw.displayName) || 'Compte inconnu', photoUrl: textOrNull(raw.photoUrl),
    role: raw.role === 'teacher' ? 'teacher' : 'learner', message: text(raw.message), requestedAt: textOrNull(raw.requestedAt),
  };
}

function settings(raw: unknown): SchoolSettings {
  const data = isObject(raw) ? raw : {};
  return {
    learnerApproval: data.learnerApproval === 'principal' ? 'principal' : 'any_teacher', codeEnabled: data.codeEnabled !== false,
    wallEnabled: data.wallEnabled !== false, peerMessages: data.peerMessages !== false, rankingEnabled: data.rankingEnabled !== false,
    listed: data.listed !== false,
  };
}

export function parseAdminSchool(raw: unknown): AdminSchool | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  return {
    id: raw.id, name: raw.name, color: isSchoolColor(raw.color) ? raw.color : 'sapin',
    logoUrl: typeof raw.logoUrl === 'string' && /^https:\/\//.test(raw.logoUrl) ? raw.logoUrl : null,
    status: statusOf(raw.status), listed: raw.listed !== false && (!isObject(raw.settings) || raw.settings.listed !== false),
    principal: person(raw.principal), teacherCount: count(raw.teacherCount), learnerCount: count(raw.learnerCount),
    pendingRequests: count(raw.pendingRequests), createdAt: text(raw.createdAt),
  };
}

export function parseAdminSchoolDetail(raw: unknown): AdminSchoolDetail {
  const base = parseAdminSchool(raw);
  if (!base || !isObject(raw)) throw new Error('La fiche de l’école ne correspond pas au contrat attendu.');
  return {
    ...base, description: text(raw.description), settings: settings(raw.settings), inviteCode: textOrNull(raw.inviteCode),
    teachers: list(raw.teachers).map(member).filter((item): item is SchoolMember => item !== null),
    learners: list(raw.learners).map(member).filter((item): item is SchoolMember => item !== null),
    requests: list(raw.requests).map(request).filter((item): item is SchoolRequest => item !== null),
    createdBy: textOrNull(raw.createdBy), updatedAt: text(raw.updatedAt), suspendedAt: textOrNull(raw.suspendedAt),
    suspensionReason: text(raw.suspensionReason), deletedAt: textOrNull(raw.deletedAt), deletionReason: text(raw.deletionReason),
    teacherInvitations: list(raw.teacherInvitations).map(parseTeacherInvitation).filter((item) => item.id),
  };
}

/** Écoles de l'administration : sans état, actives et suspendues ; `q` (2 caractères au moins) cherche dans le nom. */
export async function fetchAdminSchools(token: string, filter: { q?: string; status?: SchoolStatus } = {}): Promise<AdminSchool[]> {
  const params = new URLSearchParams();
  const q = filter.q?.replace(/\s+/g, ' ').trim();
  if (q && q.length >= 2) params.set('q', q.slice(0, 80));
  if (filter.status) params.set('status', filter.status);
  const query = params.toString();
  const raw = await requestApi<unknown>(`/admin/schools${query ? `?${query}` : ''}`, token);
  const rows = Array.isArray(raw) ? raw : isObject(raw) ? list(raw.schools) : [];
  return rows.map(parseAdminSchool).filter((item): item is AdminSchool => item !== null);
}

const path = (id: string, action = '') => `/admin/schools/${encodeURIComponent(id)}${action}`;

export async function fetchAdminSchool(token: string, id: string): Promise<AdminSchoolDetail> {
  return parseAdminSchoolDetail(await requestApi<unknown>(path(id), token));
}

export async function updateAdminSchool(token: string, id: string, change: SchoolChange): Promise<AdminSchoolDetail> {
  return parseAdminSchoolDetail(await requestApi<unknown>(path(id), token, { method: 'PUT', body: change }));
}

/** Suspension : motif interne requis (400 « Indiquez le motif. »). */
export async function suspendSchool(token: string, id: string, reason: string): Promise<AdminSchoolDetail> {
  return parseAdminSchoolDetail(await requestApi<unknown>(path(id, '/suspend'), token, { method: 'POST', body: { reason } }));
}

/** Réactivation : motif facultatif. */
export async function reactivateSchool(token: string, id: string, reason = ''): Promise<AdminSchoolDetail> {
  return parseAdminSchoolDetail(await requestApi<unknown>(path(id, '/reactivate'), token, { method: 'POST', body: reason.trim() ? { reason } : {} }));
}

/** Suppression : motif interne requis ; adhésions closes, comptes intacts, fiche gardée. */
export async function deleteSchool(token: string, id: string, reason: string): Promise<AdminSchoolDetail> {
  return parseAdminSchoolDetail(await requestApi<unknown>(path(id, '/deletion'), token, { method: 'POST', body: { reason } }));
}

/** Nouveau principal : un professeur actif de l'école. */
export async function changeSchoolPrincipal(token: string, id: string, memberId: string): Promise<AdminSchoolDetail> {
  return parseAdminSchoolDetail(await requestApi<unknown>(path(id, '/principal'), token, { method: 'POST', body: { memberId } }));
}

/** Retrait d'un professeur ou d'un élève, motif interne requis ; les élèves d'un professeur retiré restent, confiés au principal. */
export async function removeAdminSchoolMember(token: string, id: string, memberId: string, reason: string): Promise<AdminSchoolDetail> {
  return parseAdminSchoolDetail(await requestApi<unknown>(`/admin/schools/${encodeURIComponent(id)}/members/${encodeURIComponent(memberId)}/remove`,
    token, { method: 'POST', body: { reason } }));
}
