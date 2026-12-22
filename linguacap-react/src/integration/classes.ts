/*
 * Classes du professeur et de l'école (EVO-120, lot A) : routes d'Identités (liste, élèves proposés, création guidée,
 * fiche, réglages, membres, archivage, rétablissement) et de Suivi (camarades et classement d'une classe). Mêmes
 * conventions que le reste de la passerelle : `null` explicite, dates ISO 8601, erreurs `{ code, message }` (400, 403,
 * 404, 409) dont le message, en français, s'affiche tel quel. Signal temps réel : genre `classes`.
 *
 * Identités :
 * - GET /classes[?schoolId=&archived=true] → `ClassList` ; GET /classes/candidates?mode=&level=[&classId=] → `ClassCandidates`.
 * - POST /classes `{ name?, description?, mode, levelCode, learnerIds, teacherIds?, clientId }` → 201 `ClassDetail` (200 rejoué).
 * - GET /classes/{id} ; PUT /classes/{id} `{ name?, description?, levelCode?, ownerId? }` ;
 *   POST /classes/{id}/members `{ learnerIds?, teacherIds? }` ; POST /classes/{id}/members/{memberId}/remove `{}` ;
 *   POST /classes/{id}/archive `{}` et /restore `{}` → `ClassDetail`.
 * Suivi :
 * - GET /classes/{id}/classmates → `ClassClassmates` ; GET /classes/{id}/ranking?period=progress|week → `ClassRanking`.
 */
import { requestApi, safePhotoUrl } from './api';
import { levelCodes, type LevelCode } from './v2';

export type ClassMode = 'target' | 'reached';
export type ClassViewerRole = 'teacher' | 'learner' | 'principal' | 'school_teacher' | 'admin';
export type ClassArchiveReason = 'manual' | 'owner_erased' | 'owner_left' | 'school_deleted';
export type ClassRankingPeriod = 'progress' | 'week';

export interface ClassRef { id: string; name: string }
export interface ClassMe { role: ClassViewerRole; canManage: boolean }
/** Membre vu par l'appelant : « Prénom I. » d'un camarade pour un élève, nom complet sinon. */
export interface ClassMember { id: string; name: string; photoUrl: string | null; role: 'teacher' | 'learner'; addedAt: string | null }
export interface ClassCandidate {
  id: string; displayName: string; photoUrl: string | null; targetLevel: LevelCode | null; currentLevel: LevelCode | null;
  /** Correspond au critère (même niveau visé, ou même niveau atteint). */
  matches: boolean;
  /** Classes actives de l'élève (10 au plus). */
  classCount: number;
}
export interface ClassSummary {
  id: string; name: string; description: string; mode: ClassMode; levelCode: LevelCode; school: ClassRef | null;
  owner: ClassRef; learnerCount: number; teacherCount: number; me: ClassMe; createdAt: string | null;
  archivedAt: string | null; archiveReason: ClassArchiveReason | null;
}
export interface ClassDetail extends Omit<ClassSummary, 'learnerCount' | 'teacherCount'> {
  levelSince: string | null; languageId: string; teachers: ClassMember[]; learners: ClassMember[];
  /** Élèves qui correspondent au critère, hors de la classe (gestionnaires d'une classe active) ; null sinon. */
  suggestions: ClassCandidate[] | null;
}
export interface SchoolTeacherOption { id: string; displayName: string; photoUrl: string | null }
export interface ClassCandidates {
  scope: { kind: 'school' | 'teacher'; schoolId: string | null };
  learners: ClassCandidate[];
  teachers: SchoolTeacherOption[];
}
export interface ClassDraft {
  name: string; description: string; mode: ClassMode; levelCode: LevelCode; learnerIds: string[]; teacherIds: string[]; clientId: string;
}
export interface ClassChange { name?: string; description?: string; levelCode?: LevelCode; ownerId?: string }
export interface ClassClassmate {
  learnerId: string; name: string; photoUrl: string | null; currentLevel: LevelCode | null; targetLevel: LevelCode | null;
  progressPercent: number | null; sessionsDone: number; sessionsPlanned: number; weekPoints: number; me: boolean;
  /** Retiré du classement : vu par le personnel seulement. */
  hidden: boolean;
}
export interface ClassClassmates {
  classId: string; levelCode: LevelCode | null; weekStart: string | null; classmates: ClassClassmate[];
  teachers: { id: string; name: string; photoUrl: string | null }[];
}
export interface ClassRankingRow { rank: number; learnerId: string; name: string; photoUrl: string | null; value: number; me: boolean }
export interface ClassRanking {
  classId: string; level: LevelCode | null; period: ClassRankingPeriod; weekStart: string | null; hidden: boolean; rows: ClassRankingRow[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Libellés et limites
// ---------------------------------------------------------------------------------------------------------------------

export const CLASSES_PATH = '/espace/classes';
export const classLimits = { learners: 60, teachers: 5, learnerClasses: 10, nameMin: 2, nameMax: 60, descriptionMax: 500 } as const;
export const classModeLabels: Record<ClassMode, string> = {
  target: 'Même objectif (niveau visé)',
  reached: 'Même niveau atteint (la classe suit le niveau)',
};
export const classModeShort: Record<ClassMode, string> = { target: 'Par objectif', reached: 'Suit le niveau' };
export const classRoleLabels: Record<ClassViewerRole, string> = {
  teacher: 'Professeur de la classe', learner: 'Élève', principal: 'Principal de l’école', school_teacher: 'Professeur de l’école',
  admin: 'Administration',
};
export const archiveReasonLabels: Record<ClassArchiveReason, string> = {
  manual: 'Archivée par un professeur',
  owner_erased: 'Son professeur responsable a supprimé son compte',
  owner_left: 'Son professeur responsable a quitté l’école',
  school_deleted: 'L’école a été supprimée',
};
/** Nom proposé à l'étape 3 : « B1 · objectif » ou « Niveau A2 » (même règle qu'Identités). */
export const suggestedClassName = (mode: ClassMode, level: LevelCode) => (mode === 'reached' ? `Niveau ${level}` : `${level} · objectif`);
/** Liens vers les lots B et C (jeux, défis, quiz en direct) : simples liens, sans dépendance de code. */
export const classLinks = {
  discussion: (classId: string) => `/espace/messages?conversation=class:${encodeURIComponent(classId)}`,
  leaderboards: (classId: string) => `/espace/jeux/classements?classe=${encodeURIComponent(classId)}`,
  challenges: (classId: string) => `/espace/jeux/defis?classe=${encodeURIComponent(classId)}`,
  quiz: (classId: string) => `/espace/quiz?classe=${encodeURIComponent(classId)}`,
};

// ---------------------------------------------------------------------------------------------------------------------
// Lecture des réponses
// ---------------------------------------------------------------------------------------------------------------------

type Data = Record<string, unknown>;
const record = (value: unknown): Data => (typeof value === 'object' && value !== null ? value as Data : {});
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null);
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
const list = (value: unknown) => (Array.isArray(value) ? value : []);
const levelSet = new Set<string>(levelCodes);
const level = (value: unknown): LevelCode | null => (typeof value === 'string' && levelSet.has(value) ? value as LevelCode : null);
const mode = (value: unknown): ClassMode => (value === 'reached' ? 'reached' : 'target');
const viewerRoles: ClassViewerRole[] = ['teacher', 'learner', 'principal', 'school_teacher', 'admin'];
const reasons: ClassArchiveReason[] = ['manual', 'owner_erased', 'owner_left', 'school_deleted'];
const ref = (value: unknown): ClassRef | null => {
  const data = record(value);
  return typeof data.id === 'string' ? { id: data.id, name: text(data.name) } : null;
};

function parseMe(value: unknown): ClassMe {
  const data = record(value);
  return { role: viewerRoles.includes(data.role as ClassViewerRole) ? data.role as ClassViewerRole : 'learner', canManage: data.canManage === true };
}

function parseMember(value: unknown): ClassMember {
  const data = record(value);
  return { id: text(data.id), name: text(data.name), photoUrl: safePhotoUrl(data.photoUrl), role: data.role === 'teacher' ? 'teacher' : 'learner',
    addedAt: textOrNull(data.addedAt) };
}

export function parseCandidate(value: unknown): ClassCandidate {
  const data = record(value);
  return {
    id: text(data.id), displayName: text(data.displayName), photoUrl: safePhotoUrl(data.photoUrl), targetLevel: level(data.targetLevel),
    currentLevel: level(data.currentLevel), matches: data.matches === true, classCount: count(data.classCount),
  };
}

function base(data: Data) {
  return {
    id: text(data.id), name: text(data.name), description: text(data.description), mode: mode(data.mode),
    levelCode: level(data.levelCode) ?? 'A1', school: ref(data.school), owner: ref(data.owner) ?? { id: '', name: '' },
    me: parseMe(data.me), createdAt: textOrNull(data.createdAt), archivedAt: textOrNull(data.archivedAt),
    archiveReason: reasons.includes(data.archiveReason as ClassArchiveReason) ? data.archiveReason as ClassArchiveReason : null,
  };
}

export function parseClassSummary(value: unknown): ClassSummary {
  const data = record(value);
  return { ...base(data), learnerCount: count(data.learnerCount), teacherCount: count(data.teacherCount) };
}

export function parseClassDetail(value: unknown): ClassDetail {
  const data = record(value);
  return {
    ...base(data), levelSince: textOrNull(data.levelSince), languageId: text(data.languageId) || 'de',
    teachers: list(data.teachers).map(parseMember), learners: list(data.learners).map(parseMember),
    suggestions: Array.isArray(data.suggestions) ? data.suggestions.map(parseCandidate) : null,
  };
}

export function parseCandidates(value: unknown): ClassCandidates {
  const data = record(value);
  const scope = record(data.scope);
  return {
    scope: { kind: scope.kind === 'school' ? 'school' : 'teacher', schoolId: textOrNull(scope.schoolId) },
    learners: list(data.learners).map(parseCandidate),
    teachers: list(data.teachers).map((item) => {
      const teacher = record(item);
      return { id: text(teacher.id), displayName: text(teacher.displayName), photoUrl: safePhotoUrl(teacher.photoUrl) };
    }),
  };
}

export function parseClassmates(value: unknown): ClassClassmates {
  const data = record(value);
  return {
    classId: text(data.classId), levelCode: level(data.levelCode), weekStart: textOrNull(data.weekStart),
    classmates: list(data.classmates).map((item) => {
      const mate = record(item);
      return {
        learnerId: text(mate.learnerId), name: text(mate.name), photoUrl: safePhotoUrl(mate.photoUrl), currentLevel: level(mate.currentLevel),
        targetLevel: level(mate.targetLevel),
        progressPercent: typeof mate.progressPercent === 'number' ? Math.max(0, Math.min(100, Math.round(mate.progressPercent))) : null,
        sessionsDone: count(mate.sessionsDone), sessionsPlanned: count(mate.sessionsPlanned), weekPoints: count(mate.weekPoints),
        me: mate.me === true, hidden: mate.hidden === true,
      };
    }),
    teachers: list(data.teachers).map((item) => {
      const teacher = record(item);
      return { id: text(teacher.id), name: text(teacher.name), photoUrl: safePhotoUrl(teacher.photoUrl) };
    }),
  };
}

export function parseClassRanking(value: unknown): ClassRanking {
  const data = record(value);
  return {
    classId: text(data.classId), level: level(data.level), period: data.period === 'week' ? 'week' : 'progress',
    weekStart: textOrNull(data.weekStart), hidden: data.hidden === true,
    rows: list(data.rows).map((item) => {
      const row = record(item);
      return { rank: count(row.rank), learnerId: text(row.learnerId), name: text(row.name), photoUrl: safePhotoUrl(row.photoUrl),
        value: count(row.value), me: row.me === true };
    }),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Appels (méthode écrite en toutes lettres : tests/contract.spec.ts la relit)
// ---------------------------------------------------------------------------------------------------------------------

const id = encodeURIComponent;

export async function fetchClasses(token: string, options: { schoolId?: string; archived?: boolean } = {}): Promise<ClassSummary[]> {
  const query = new URLSearchParams();
  if (options.schoolId) query.set('schoolId', options.schoolId);
  if (options.archived) query.set('archived', 'true');
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return list(record(await requestApi(`/classes${suffix}`, token)).classes).map(parseClassSummary);
}

export async function fetchCandidates(token: string, mode: ClassMode, levelCode: LevelCode, classId?: string): Promise<ClassCandidates> {
  const query = new URLSearchParams({ mode, level: levelCode });
  if (classId) query.set('classId', classId);
  return parseCandidates(await requestApi(`/classes/candidates?${query.toString()}`, token));
}

export async function createClass(token: string, draft: ClassDraft): Promise<ClassDetail> {
  const body: Data = { name: draft.name.trim(), mode: draft.mode, levelCode: draft.levelCode, learnerIds: draft.learnerIds, clientId: draft.clientId };
  if (draft.description.trim()) body.description = draft.description.trim();
  if (draft.teacherIds.length) body.teacherIds = draft.teacherIds;
  return parseClassDetail(await requestApi('/classes', token, { method: 'POST', body }));
}

export async function fetchClass(token: string, classId: string): Promise<ClassDetail> {
  return parseClassDetail(await requestApi(`/classes/${id(classId)}`, token));
}

export async function updateClass(token: string, classId: string, change: ClassChange): Promise<ClassDetail> {
  return parseClassDetail(await requestApi(`/classes/${id(classId)}`, token, { method: 'PUT', body: change }));
}

export async function addClassMembers(token: string, classId: string, learnerIds: string[], teacherIds: string[] = []): Promise<ClassDetail> {
  const body: Data = {};
  if (learnerIds.length) body.learnerIds = learnerIds;
  if (teacherIds.length) body.teacherIds = teacherIds;
  return parseClassDetail(await requestApi(`/classes/${id(classId)}/members`, token, { method: 'POST', body }));
}

export async function removeClassMember(token: string, classId: string, memberId: string): Promise<ClassDetail> {
  return parseClassDetail(await requestApi(`/classes/${id(classId)}/members/${id(memberId)}/remove`, token, { method: 'POST', body: {} }));
}

export async function archiveClass(token: string, classId: string): Promise<ClassDetail> {
  return parseClassDetail(await requestApi(`/classes/${id(classId)}/archive`, token, { method: 'POST', body: {} }));
}

export async function restoreClass(token: string, classId: string): Promise<ClassDetail> {
  return parseClassDetail(await requestApi(`/classes/${id(classId)}/restore`, token, { method: 'POST', body: {} }));
}

export async function fetchClassmates(token: string, classId: string): Promise<ClassClassmates> {
  return parseClassmates(await requestApi(`/classes/${id(classId)}/classmates`, token));
}

export async function fetchClassRanking(token: string, classId: string, period: ClassRankingPeriod): Promise<ClassRanking> {
  return parseClassRanking(await requestApi(`/classes/${id(classId)}/ranking?period=${period}`, token));
}
