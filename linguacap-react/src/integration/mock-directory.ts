/*
 * Simulateur · annuaire des professeurs et demandes de suivi (EVO-023, plan vague 4 §8) — fichier du lot F12, branché par
 * mock-api.ts (routes d'extension : elles passent avant celles de mock-api.ts ; à charger avant `mock-exchanges`, dont il
 * complète le résumé de la cloche par `next()`).
 *
 * - `GET /teachers?languageId=&level=` : élève autonome (langue de l'élève par défaut) ou administration ; 403 sinon. Fiches
 *   factuelles (photo, présentation, langues, niveaux, délai, construction des cours, disponibilité, ancienneté), sans avis
 *   ni tarif. Règles du §8.3 : professeur actif, accueil terminé, `acceptingNewStudents`, présentation de 80 caractères ou
 *   plus, non masqué, places restantes (élèves rattachés < `maxLearners`, illimité si non renseigné), moins de 20 demandes
 *   en attente, langue enseignée. « Peu de places » : 2 places ou moins. Ordre aléatoire stable par jour et par élève,
 *   « Disponible » d'abord.
 * - Professeurs de l'annuaire : Marie Weber (compte du simulateur, A1 et A2) et trois fiches d'exemple sans compte de
 *   connexion (Anna Keller, Sophie Lambert « peu de places », Karim Haddad) ; Lukas Braun (accueil non terminé) n'y figure pas.
 * - `GET /me/directory-card` (professeur) ; `GET|PUT /admin/teachers/{id}/directory` `{ hidden, reason? }` (administration).
 * - Écoles (EVO-105) : chaque fiche porte `school` `{ id, name, logoUrl, color } | null` (mock-schools : Marie Weber →
 *   École des Tilleuls) et `schoolName` ; un professeur qui décoche « Apparaître dans la recherche des élèves »
 *   (`directoryListed` faux) n'y figure plus, raison `not_listed`. Le rattachement à l'école à l'acceptation d'une
 *   demande est fait par mock-schools (`next()`).
 * - Demandes : `POST /teacher-requests` `{ teacherId, message }` (élève autonome, langue choisie ; une demande en attente ;
 *   3 demandes par 30 jours ; professeur listé) → 201 ; `GET /teacher-requests?status=` (élève : les siennes ; professeur :
 *   reçues ; administration : toutes) ; `GET /teacher-requests/{id}` ; `POST …/accept` (professeur ; places restantes,
 *   élève toujours autonome ; rattache l'élève et, s'il a un parcours démarré, soumet son contrat en vigueur au professeur :
 *   contrat suivant `pending_teacher` proposé par `system`) ; `…/decline` `{ reason, message? }` ; `…/cancel` (élève) ;
 *   `…/withdraw` (administration). Expiration à 7 jours, appliquée à la lecture.
 * - Fin de l'accompagnement (EVO-072) : `POST /me/teacher/leave` `{}` (élève accompagné, 409 sinon) → profil sans
 *   professeur ; `POST /learners/{id}/release` `{}` (professeur référent, 404 pour un autre élève) → `{ released: true }`.
 * - Cloche du professeur : « À traiter » `teacher_requests` (lien `/espace/demandes`, détail `overdue` à J+5), ajouté seulement
 *   si l'interface connaît ce genre (`todoLabels`).
 */
import {
  conflict, extensionState, forbidden, invalid, newId, notFound, now, state, userById, UUID,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { todoLabels } from './exchanges';
import { directorySchoolOf } from './mock-schools';
import type { CourseCreationMode, GradingDelayHours, LevelCode, StartLevel } from './v2';
import type { DirectoryReason, TeacherRequestStatus } from './directory';

const DAY = 86_400_000;
const MIN_BIO = 80;
const MAX_PENDING_PER_TEACHER = 20;
const REQUESTS_PER_30_DAYS = 3;

interface ExtraTeacher {
  id: string; displayName: string; bio: string; languages: string[]; levels: LevelCode[]; gradingDelayHours: GradingDelayHours;
  courseCreationMode: CourseCreationMode; places: number; since: string; colors: { from: string; to: string; skin: string; hair: string; top: string; long: boolean };
}
interface RequestRec {
  id: string; learnerId: string; teacherId: string; languageId: string; message: string; status: TeacherRequestStatus;
  declineReason: string | null; declineMessage: string | null; createdAt: string; expiresAt: string; decidedAt: string | null;
  decidedBy: string | null; handoverAt: string | null;
}
interface DirectoryState {
  requests: RequestRec[];
  hidden: Record<string, { at: string; by: string; reason: string | null }>;
  photos: Record<string, string | null>;
}

const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();
const extraId = (n: number) => `00000000-0000-4000-8000-${(0x2a0 + n).toString(16).padStart(12, '0')}`;

/** Fiches d'exemple sans compte de connexion (personnes fictives). */
const EXTRAS: ExtraTeacher[] = [
  { id: extraId(1), displayName: 'Anna Keller', languages: ['de'], levels: ['A1', 'A2'], gradingDelayHours: 48, courseCreationMode: 'linguacap', places: 12,
    since: '2026-09-21T09:00:00.000Z', colors: { from: '#e6f7f0', to: '#9fdcc2', skin: '#f3cfb1', hair: '#c98b3c', top: '#0b9b6a', long: true },
    bio: 'Née en Forêt-Noire et installée en France depuis quinze ans, j’accompagne surtout des débutants. Prononciation soignée, beaucoup d’oral et de petites victoires chaque semaine : on avance ensemble, à votre rythme.' },
  { id: extraId(2), displayName: 'Sophie Lambert', languages: ['de'], levels: ['A2', 'B1', 'B2'], gradingDelayHours: 24, courseCreationMode: 'self', places: 2,
    since: '2026-10-02T09:00:00.000Z', colors: { from: '#f1ecff', to: '#c4b1ff', skin: '#e9b896', hair: '#3a2418', top: '#7c4dff', long: true },
    bio: 'Professeure d’allemand en lycée pendant dix ans, je prépare aujourd’hui des adultes aux échanges professionnels. Mes cours mêlent grammaire expliquée simplement, dialogues du quotidien et productions corrigées en détail.' },
  { id: extraId(3), displayName: 'Karim Haddad', languages: ['de'], levels: ['B1', 'B2'], gradingDelayHours: 72, courseCreationMode: 'linguacap', places: 8,
    since: '2026-11-14T09:00:00.000Z', colors: { from: '#fff4e3', to: '#ffc97a', skin: '#c68863', hair: '#1d140f', top: '#d98a00', long: false },
    bio: 'Traducteur et formateur, j’enseigne l’allemand à des francophones depuis six ans. Je pars de vos projets, un poste, des études ou un voyage, pour bâtir une progression régulière et des objectifs concrets.' },
];
const extraById = (id: string) => EXTRAS.find((teacher) => teacher.id === id);

/** Portrait dessiné (simulateur seulement), comme ceux du profil. */
function portrait(colors: ExtraTeacher['colors']): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const background = context.createLinearGradient(0, 0, 256, 256);
  background.addColorStop(0, colors.from);
  background.addColorStop(1, colors.to);
  context.fillStyle = background;
  context.fillRect(0, 0, 256, 256);
  context.fillStyle = colors.hair;
  if (colors.long) {
    context.beginPath();
    context.ellipse(128, 128, 64, 78, 0, 0, Math.PI * 2);
    context.fill();
    context.fillRect(64, 120, 128, 86);
  }
  context.fillStyle = colors.top;
  context.beginPath();
  context.ellipse(128, 262, 98, 76, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = colors.skin;
  context.fillRect(112, 150, 32, 40);
  context.beginPath();
  context.ellipse(128, 118, 46, 54, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = colors.hair;
  context.beginPath();
  context.ellipse(128, 86, 50, 32, 0, Math.PI, Math.PI * 2);
  context.ellipse(128, 84, 50, colors.long ? 24 : 14, 0, 0, Math.PI);
  context.fill();
  return canvas.toDataURL('image/jpeg', 0.9);
}

function data(): DirectoryState {
  return extensionState<DirectoryState>('directory', () => ({
    requests: [], hidden: {}, photos: Object.fromEntries(EXTRAS.map((teacher) => [teacher.id, portrait(teacher.colors)])),
  }));
}

/** Photo d'un compte : celle du profil simulé (mock-profile), sinon celle d'une fiche d'exemple. */
function photoOf(id: string): string | null {
  const people = (state().extensions?.profile as { people?: Record<string, { photoUrl?: string | null }> } | undefined)?.people;
  return people?.[id]?.photoUrl ?? data().photos[id] ?? null;
}
const nameOf = (id: string) => userById(id)?.displayName ?? extraById(id)?.displayName ?? 'Ancien compte';
const person = (id: string) => ({ id, displayName: nameOf(id), photoUrl: photoOf(id) });

/** Demandes lues : celles dont l'échéance est passée expirent (traitement quotidien d'Identités). */
function requests(): RequestRec[] {
  const list = data().requests;
  for (const request of list) {
    if (request.status === 'pending' && Date.parse(request.expiresAt) <= Date.now()) Object.assign(request, { status: 'expired', decidedAt: request.expiresAt });
  }
  return list;
}
const pendingFor = (teacherId: string) => requests().filter((request) => request.teacherId === teacherId && request.status === 'pending').length;
const learnersOf = (teacherId: string) => state().users.filter((user) => user.role === 'learner' && user.status === 'active' && user.teacherId === teacherId).length;

interface Entry {
  id: string; displayName: string; bio: string; languages: string[]; levels: LevelCode[]; gradingDelayHours: GradingDelayHours | null;
  courseCreationMode: CourseCreationMode | null; places: number | null; since: string; reasons: DirectoryReason[];
}

/** Fiche d'un professeur (compte ou exemple) et raisons d'absence de l'annuaire. */
function entryOf(id: string): Entry | null {
  const extra = extraById(id);
  if (extra) {
    const reasons: DirectoryReason[] = [];
    if (data().hidden[id]) reasons.push('hidden');
    const places = Math.max(0, extra.places - requests().filter((request) => request.teacherId === id && request.status === 'accepted').length);
    if (!places) reasons.push('full');
    if (pendingFor(id) >= MAX_PENDING_PER_TEACHER) reasons.push('too_many_requests');
    return { ...extra, places, reasons };
  }
  const user = userById(id);
  if (!user || user.role !== 'teacher') return null;
  const profile = user.teacherProfile;
  const reasons: DirectoryReason[] = [];
  if (user.status !== 'active') reasons.push('inactive');
  if (!profile?.onboardedAt) reasons.push('not_onboarded');
  else if (profile.acceptingNewStudents !== true) reasons.push('not_accepting');
  if (!profile?.languages.length) reasons.push('no_language');
  if ([...(profile?.bio ?? '').trim()].length < MIN_BIO) reasons.push('short_bio');
  const places = profile?.maxLearners ? Math.max(0, profile.maxLearners - learnersOf(id)) : null;
  if (places === 0) reasons.push('full');
  if (pendingFor(id) >= MAX_PENDING_PER_TEACHER) reasons.push('too_many_requests');
  if (data().hidden[id]) reasons.push('hidden');
  // Retiré de la recherche des élèves par le professeur lui-même (EVO-105).
  if (profile?.directoryListed === false) reasons.push('not_listed');
  return {
    id, displayName: user.displayName, bio: (profile?.bio ?? '').trim(), languages: profile?.languages ?? [], levels: profile?.levels ?? [],
    gradingDelayHours: profile?.gradingDelayHours ?? null, courseCreationMode: profile?.courseCreationMode ?? null, places, since: user.createdAt, reasons,
  };
}

/** Fiche : avec l'école du professeur (nom, logo, couleur ; `schoolName` gardé pour la compatibilité), EVO-105. */
const cardOf = (entry: Entry) => {
  const school = directorySchoolOf(entry.id);
  return {
    id: entry.id, displayName: entry.displayName, photoUrl: photoOf(entry.id), bio: entry.bio, languages: entry.languages, levels: entry.levels,
    gradingDelayHours: entry.gradingDelayHours, courseCreationMode: entry.courseCreationMode,
    availability: entry.places !== null && entry.places <= 2 ? 'few' : 'open', since: entry.since, school, schoolName: school?.name ?? null,
  };
};
function cardView(id: string) {
  const entry = entryOf(id);
  if (!entry) throw notFound('Professeur introuvable.');
  const hidden = data().hidden[id];
  return { listed: entry.reasons.length === 0, reasons: entry.reasons, card: cardOf(entry), hidden: hidden ? { at: hidden.at, reason: hidden.reason } : null };
}

/** Professeurs de l'annuaire : un compte désactivé (par l'administration ou par la personne, EVO-071) n'y figure pas. */
const allTeacherIds = () => [...state().users.filter((user) => user.role === 'teacher' && user.status === 'active').map((user) => user.id),
  ...EXTRAS.map((teacher) => teacher.id)];
/** Graine stable par jour et par élève : personne n'est toujours en tête. */
function rank(seed: string, id: string) {
  let hash = 2166136261;
  for (const char of `${seed}:${id}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}
const autonomous = (actor: UserRec) => actor.role === 'learner' && !actor.teacherId;

function listTeachers({ actor, query }: Context) {
  if (!autonomous(actor) && actor.role !== 'admin') {
    throw forbidden(actor.role === 'learner' ? 'Vous êtes déjà accompagné par un professeur.' : 'L’annuaire est réservé aux élèves sans professeur.');
  }
  const languageId = query.get('languageId') || actor.languageId;
  if (!languageId) throw invalid('Précisez la langue (languageId).');
  const level = query.get('level')?.toUpperCase();
  const seed = `${new Date().toISOString().slice(0, 10)}:${actor.id}`;
  const teachers = allTeacherIds().map(entryOf).filter((entry): entry is Entry => Boolean(entry && !entry.reasons.length
    && entry.languages.includes(languageId) && (!level || entry.levels.includes(level as LevelCode))))
    .map(cardOf)
    .sort((a, b) => Number(a.availability === 'few') - Number(b.availability === 'few') || rank(seed, a.id) - rank(seed, b.id));
  return { teachers };
}

/** Résumé de l'élève vu par le professeur (request-summary d'Apprentissage) : niveau en cours, objectif, rythme. */
function summaryOf(learnerId: string) {
  const path = [...state().paths].reverse().find((item) => item.learnerId === learnerId && item.status !== 'withdrawn');
  const placement = [...state().placements].reverse().find((item) => item.learnerId === learnerId && item.placedLevel);
  const currentLevel: StartLevel | null = path?.steps.find((step) => step.status === 'active')?.levelCode ?? path?.startLevel ?? placement?.placedLevel ?? null;
  // Certificat visé (EVO-021, `TargetCertificate`), quand le parcours en porte un.
  const certificate = (path as unknown as { targetCertificate?: unknown } | undefined)?.targetCertificate;
  return {
    currentLevel: currentLevel === 'A0' ? null : currentLevel, targetLevel: path?.targetLevel ?? null, targetDate: path?.targetDate ?? null,
    targetCertificate: typeof certificate === 'object' && certificate !== null ? certificate : null, weeklyMinutes: path?.weeklyMinutes ?? null,
  };
}

function view(request: RequestRec, actor: UserRec) {
  const learnerSide = actor.id === request.learnerId;
  return {
    id: request.id, status: request.status, languageId: request.languageId, message: request.message,
    learner: person(request.learnerId), teacher: person(request.teacherId),
    // L'élève connaît déjà son propre résumé : seul le professeur et l'administration le reçoivent.
    summary: learnerSide ? null : summaryOf(request.learnerId),
    declineReason: request.declineReason, declineMessage: request.declineMessage,
    createdAt: request.createdAt, expiresAt: request.expiresAt, decidedAt: request.decidedAt,
  };
}

function readable(actor: UserRec, id: string) {
  const request = requests().find((item) => item.id === id);
  if (!request) throw notFound('Demande introuvable.');
  if (actor.role !== 'admin' && actor.id !== request.learnerId && actor.id !== request.teacherId) throw notFound('Demande introuvable.');
  return request;
}
const pendingOnly = (request: RequestRec) => {
  if (request.status !== 'pending') throw conflict('Cette demande n’attend plus de réponse.');
};

function createRequest({ actor, body }: Context) {
  if (actor.role !== 'learner') throw forbidden('Seul un élève peut demander un suivi.');
  if (actor.teacherId) throw conflict('Vous êtes déjà accompagné par un professeur.');
  if (!actor.languageId) throw conflict('Choisissez d’abord la langue que vous apprenez.');
  if (typeof body.teacherId !== 'string') throw invalid('Professeur manquant.');
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if ([...message].length > 500) throw invalid('Le message ne doit pas dépasser 500 caractères.');
  const mine = requests().filter((request) => request.learnerId === actor.id);
  if (mine.some((request) => request.status === 'pending')) throw conflict('Une demande est déjà en attente : annulez-la pour en envoyer une autre.');
  if (mine.filter((request) => Date.now() - Date.parse(request.createdAt) < 30 * DAY).length >= REQUESTS_PER_30_DAYS) {
    throw conflict('Vous avez envoyé trois demandes ces trente derniers jours : réessayez un peu plus tard.');
  }
  const entry = entryOf(body.teacherId);
  if (!entry || entry.reasons.length || !entry.languages.includes(actor.languageId)) throw conflict('Ce professeur n’accueille plus de nouveaux élèves pour le moment.');
  const request: RequestRec = {
    id: newId(), learnerId: actor.id, teacherId: entry.id, languageId: actor.languageId, message, status: 'pending', declineReason: null,
    declineMessage: null, createdAt: now(), expiresAt: iso(7), decidedAt: null, decidedBy: null, handoverAt: null,
  };
  data().requests.push(request);
  return { status: 201, body: view(request, actor) };
}

function listRequests({ actor, query }: Context) {
  const wanted = (query.get('status') ?? '').split(',').filter(Boolean);
  const visible = requests().filter((request) => actor.role === 'admin' || (actor.role === 'learner' ? request.learnerId === actor.id
    : actor.role === 'teacher' ? request.teacherId === actor.id : false));
  if (actor.role !== 'admin' && actor.role !== 'learner' && actor.role !== 'teacher') throw forbidden('Réservé aux élèves, aux professeurs et à l’administration.');
  return {
    requests: visible.filter((request) => !wanted.length || wanted.includes(request.status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((request) => view(request, actor)),
  };
}

/** Passage de relais : contrat en vigueur soumis au nouveau professeur (contrat suivant `pending_teacher`, proposé par `system`). */
function handover(request: RequestRec) {
  const path = [...state().paths].reverse().find((item) => item.learnerId === request.learnerId && item.status === 'active');
  const current = path?.contracts.find((contract) => contract.status === 'accepted');
  const open = path?.contracts.some((contract) => contract.status === 'pending_teacher' || contract.status === 'pending_learner');
  if (path && current && !open) {
    path.contracts.push({
      number: Math.max(0, ...path.contracts.map((contract) => contract.number)) + 1, status: 'pending_teacher', proposedBy: 'system', proposerId: null,
      terms: structuredClone(current.terms), note: null, createdAt: now(), decidedAt: null, decidedBy: null, decisionNote: null,
    });
  }
  request.handoverAt = now();
}

function accept({ actor, params }: Context) {
  const request = readable(actor, params[0]);
  if (actor.id !== request.teacherId) throw forbidden('Seul le professeur sollicité répond à cette demande.');
  pendingOnly(request);
  const learner = userById(request.learnerId);
  if (!learner || learner.status !== 'active') throw conflict('Ce compte élève n’est plus actif.');
  if (learner.teacherId) throw conflict('Cet élève est déjà accompagné par un professeur.');
  const entry = entryOf(actor.id);
  if (entry?.reasons.includes('full') || entry?.reasons.includes('inactive')) throw conflict('Augmentez votre capacité dans votre profil pour accepter cet élève.');
  Object.assign(learner, { teacherId: actor.id, reviewerId: null, languageId: learner.languageId ?? request.languageId });
  Object.assign(request, { status: 'accepted', decidedAt: now(), decidedBy: actor.id });
  handover(request);
  return view(request, actor);
}

function decline({ actor, params, body }: Context) {
  const request = readable(actor, params[0]);
  if (actor.id !== request.teacherId) throw forbidden('Seul le professeur sollicité répond à cette demande.');
  pendingOnly(request);
  if (!['full', 'levels', 'availability', 'other'].includes(String(body.reason))) throw invalid('Choisissez un motif.');
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if ([...message].length > 300) throw invalid('Le message ne doit pas dépasser 300 caractères.');
  Object.assign(request, { status: 'declined', declineReason: body.reason, declineMessage: message || null, decidedAt: now(), decidedBy: actor.id });
  return view(request, actor);
}

function close(status: 'cancelled' | 'withdrawn') {
  return ({ actor, params }: Context) => {
    const request = readable(actor, params[0]);
    if (status === 'cancelled' && actor.id !== request.learnerId) throw forbidden('Seul l’élève annule sa demande.');
    if (status === 'withdrawn' && actor.role !== 'admin') throw forbidden('Réservé à l’administration.');
    pendingOnly(request);
    Object.assign(request, { status, decidedAt: now(), decidedBy: actor.id });
    return view(request, actor);
  };
}

function setHidden({ actor, params, body }: Context) {
  if (actor.role !== 'admin') throw forbidden('Réservé à l’administration.');
  if (!entryOf(params[0])) throw notFound('Professeur introuvable.');
  if (typeof body.hidden !== 'boolean') throw invalid('Précisez si la fiche est masquée (hidden).');
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if ([...reason].length > 300) throw invalid('Le motif ne doit pas dépasser 300 caractères.');
  if (body.hidden) data().hidden[params[0]] = { at: now(), by: actor.id, reason: reason || null };
  else delete data().hidden[params[0]];
  return cardView(params[0]);
}

const asRecord = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : null);

export const routes: Route[] = [
  ['GET', /^\/teachers$/, listTeachers],
  ['POST', /^\/me\/teacher\/leave$/, async ({ actor, request }) => {
    if (actor.role !== 'learner') throw forbidden('Seul un élève peut quitter son professeur.');
    if (!actor.teacherId) throw conflict('Vous n’avez pas de professeur référent.');
    actor.teacherId = null;
    return request('/me');
  }],
  ['POST', new RegExp(`^/learners/${UUID}/release$`), ({ actor, params }) => {
    if (actor.role !== 'teacher') throw forbidden('Seul le professeur référent peut laisser un élève.');
    const learner = userById(params[0]);
    if (!learner || learner.role !== 'learner' || learner.teacherId !== actor.id) throw notFound('Élève introuvable.');
    learner.teacherId = null;
    return { released: true };
  }],
  ['GET', /^\/me\/directory-card$/, ({ actor }) => {
    if (actor.role !== 'teacher') throw forbidden('Réservé aux professeurs.');
    return cardView(actor.id);
  }],
  ['GET', new RegExp(`^/admin/teachers/${UUID}/directory$`), ({ actor, params }) => {
    if (actor.role !== 'admin') throw forbidden('Réservé à l’administration.');
    return cardView(params[0]);
  }],
  ['PUT', new RegExp(`^/admin/teachers/${UUID}/directory$`), setHidden],
  ['POST', /^\/teacher-requests$/, createRequest],
  ['GET', /^\/teacher-requests$/, listRequests],
  ['GET', new RegExp(`^/teacher-requests/${UUID}$`), ({ actor, params }) => view(readable(actor, params[0]), actor)],
  ['POST', new RegExp(`^/teacher-requests/${UUID}/accept$`), accept],
  ['POST', new RegExp(`^/teacher-requests/${UUID}/decline$`), decline],
  ['POST', new RegExp(`^/teacher-requests/${UUID}/cancel$`), close('cancelled')],
  ['POST', new RegExp(`^/teacher-requests/${UUID}/withdraw$`), close('withdrawn')],
  // Cloche du professeur : demandes de suivi en attente (détail : en retard à J+5).
  ['GET', /^\/notifications\/summary$/, async ({ actor, next }) => {
    const summary = asRecord(await next());
    if (!summary || actor.role !== 'teacher' || !('teacher_requests' in todoLabels)) return summary;
    const pending = requests().filter((request) => request.teacherId === actor.id && request.status === 'pending');
    if (!pending.length) return summary;
    const overdue = pending.filter((request) => Date.now() - Date.parse(request.createdAt) >= 5 * DAY).length;
    const todo = Array.isArray(summary.todo) ? summary.todo : [];
    return { ...summary, total: Number(summary.total ?? 0) + pending.length,
      todo: [...todo, { kind: 'teacher_requests', count: pending.length, link: '/espace/demandes', detail: { overdue } }] };
  }],
];
