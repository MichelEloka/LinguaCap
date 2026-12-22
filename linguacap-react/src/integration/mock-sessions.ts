/*
 * Simulateur des séances du professeur (EVO-014, formes de sessions.ts et v2.ts) — fichier du lot F6, chargé par mock-api.ts
 * (lot S0) avant les routes de P2 et celles d'ici ; `next()` rend la main aux routes de base.
 *
 * - Modifications d'une séance (`/learning/paths/{id}/adjustments`) : exceptions de jour (« Changer la date » en crée deux,
 *   liées), retraits, ordre et notes, rangés dans l'état du module. Comme Apprentissage, ce sont des entrées du calcul :
 *   chaque proposition calculée par mock-api.ts est reprise ici (ajouts « avant » et ressources insérés, retraits, ordre,
 *   puis remplissage des créneaux avec les exceptions), si bien que la validation de base publie les séances modifiées et
 *   qu'une nouvelle validation ne perd rien. Les notes sont lues à l'affichage d'une séance (`teacherNote`).
 * - Ajouts au parcours : `placement: "before"` et `resourceId` sont traités ici (les autres ajouts restent à mock-api.ts) ;
 *   la liste des ajouts est complétée.
 * - Ressources du professeur (`/learning/resources`), fichiers (`/media/resource-files`, dépôt par `mockUploadResourceFile`,
 *   type réel sondé à la finalisation : 422 si le fichier ne correspond pas) et cours proposés hors planning
 *   (`/learning/course-recommendations`).
 * - Séance, parcours, inscription et fiche élève : `modified`, `added`, `teacherNote` et `resource` ajoutés aux réponses.
 * - Données de départ : la bibliothèque de Marie Weber (document PDF, image, son, lien, consigne, et une fiche archivée).
 *   Aucune séance n'est modifiée au départ : les recettes et les captures créent leurs modifications par l'API.
 */
import type {
  Addition, AdditionPlacement, Day, Difficulty, LevelCode, LevelSpan, PathProposal, PathSession, PathView, PlanItem, PlannedSession,
} from './v2';
import { difficultyCodes, difficultyLabels, difficultyThresholds, levelCodes } from './v2';
import type {
  AdjustmentKind, CourseRecommendation, PathAdjustment, ResourceKind, TeacherResource, TeacherResourceView,
} from './sessions';
import {
  addDays, ANY, conflict, extensionState, forbidden, HttpError, IDS, invalid, isReferent, learnerById, levelContent, newId, notFound, now,
  publishedLevels, readable, state, today, userById, UUID, VERSIONS, versionLevel, type Context, type Json, type LiveSession,
  type PathRec, type Route, type UserRec,
} from './mock-api';
import { SCHOOL_ID, SCHOOL_PEOPLE, teachingPlaceOf } from './mock-schools';

// ---------------------------------------------------------------------------------------------------------------------
// État du module
// ---------------------------------------------------------------------------------------------------------------------

interface AdjustmentRec {
  id: string; pathId: string; kind: AdjustmentKind; levelCode: LevelCode | null;
  date: string | null; sessions: number | null; minutes: number | null;
  activityId: string | null; moduleId: string | null; beforeActivityId: string | null;
  title: string | null; note: string | null; groupId: string | null; move?: 'from' | 'to' | null;
  createdBy: string; createdAt: string; cancelledAt: string | null; cancelledBy: string | null;
}
interface ExtraAdditionRec {
  id: string; pathId: string; stepLevel: LevelCode; placement: AdditionPlacement; beforeActivityId: string | null;
  resourceId: string | null; sourceTrackVersionId: string | null; sourceLevelCode: LevelCode | null; moduleId: string | null; activityId: string | null;
  title: string; minutes: number; note: string | null; addedBy: string; addedAt: string; removedAt: string | null; removedBy: string | null;
}
type ResourceRec = Omit<TeacherResource, 'file'>;
interface FileRec {
  id: string; ownerId: string; mimeType: string; size: number; status: 'pending' | 'available' | 'rejected';
  received: boolean; sniffed: string | null; width: number | null; height: number | null; createdAt: string; expiresAt: string;
  /** WebP animée (en-tête VP8X) : refusée à la finalisation. */
  animated?: boolean;
  /** Contenu de départ (données intégrées) : rejoué à chaque lecture. */
  seed?: 'pdf' | 'image' | 'audio';
}
type RecommendationRec = Omit<CourseRecommendation, 'resource'>;
interface SessionsData {
  adjustments: AdjustmentRec[];
  additions: ExtraAdditionRec[];
  resources: ResourceRec[];
  files: FileRec[];
  recommendations: RecommendationRec[];
  /** Numéro de la dernière proposition reprise, par parcours : une proposition n'est reprise qu'une fois. */
  adjusted: Record<string, number>;
}

const data = () => extensionState<SessionsData>('sessions', seed);

// ---------------------------------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------------------------------

const pad = (value: number) => String(value).padStart(2, '0');
const isoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parseDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const weekdayOf = (iso: string) => ((parseDate(iso).getDay() + 6) % 7) + 1;
const mondayOf = (iso: string) => addDays(iso, 1 - weekdayOf(iso));
const daysBetween = (from: string, to: string) => Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isoDate(parseDate(value)) === value;
function at(iso: string, hour: number) {
  const date = parseDate(iso);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}
const longDay = (iso: string) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(parseDate(iso));
const shortHex = (id: string) => id.replace(/-/g, '').slice(0, 6);
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$/.test(value);
const isSlug = (value: unknown): value is string => typeof value === 'string' && value.length <= 120 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
const unprocessable = (message: string) => new HttpError(422, 'UNPROCESSABLE', message);

// ---------------------------------------------------------------------------------------------------------------------
// Parcours, éléments et droits
// ---------------------------------------------------------------------------------------------------------------------

const MIDTERM = 'bilan-intermediaire';
const FINAL = 'examen-blanc';
const progressKey = (level: string, itemId: string) => `${level}:${itemId}`;
const itemDone = (path: PathRec, level: string, itemId: string) => path.progress[progressKey(level, itemId)]?.status === 'completed';
const itemStarted = (path: PathRec, level: string, itemId: string) => Boolean(path.progress[progressKey(level, itemId)]);
const openLevels = (path: PathRec) => path.steps.filter((step) => step.status === 'planned' || step.status === 'active').map((step) => step.levelCode);

function findPath(id: string, actor: UserRec) {
  const path = state().paths.find((item) => item.id === id);
  if (!path) throw notFound('Parcours introuvable.');
  readable(actor, path.learnerId);
  return path;
}
/** Professeur référent ou administration, parcours démarré, ni en pause ni terminé (§3.10). */
function requireEditor(actor: UserRec, path: PathRec) {
  const learner = userById(path.learnerId) as UserRec;
  if (!isReferent(actor, learner)) throw forbidden('Les séances sont modifiées par le professeur référent ou l’administration.');
  if (path.status === 'completed') throw conflict('Ce parcours est terminé : ses séances ne se modifient plus.');
  if (path.status !== 'active') throw conflict('Le parcours n’a pas encore démarré : ses séances seront modifiables après la validation du planning.');
  if (path.paused) throw conflict('Le parcours est en pause : reprenez d’abord le parcours.');
}

/** Éléments connus du parcours (séances publiées, plan validé, proposition) : pour retrouver une activité. */
function knownItems(path: PathRec): PlanItem[] {
  const items = new Map<string, PlanItem>();
  const add = (item: PlanItem) => { if (!items.has(`${item.levelCode}:${item.id}`)) items.set(`${item.levelCode}:${item.id}`, item); };
  for (const proposal of [path.proposal, path.validatedPlan]) {
    proposal?.sessions.forEach((session) => session.items.forEach(add));
    proposal?.overflow.forEach(add);
  }
  path.liveSessions.forEach((session) => session.items.forEach((item) => add({ ...item, levelCode: item.levelCode ?? session.levelCode })));
  return [...items.values()];
}
function findItem(path: PathRec, activityId: unknown): PlanItem {
  if (!isSlug(activityId)) throw invalid('Identifiant d’activité invalide.');
  const levels = openLevels(path);
  const item = knownItems(path).find((candidate) => candidate.id === activityId && candidate.levelCode && levels.includes(candidate.levelCode));
  if (!item) throw notFound('Activité introuvable dans les niveaux ouverts du parcours.');
  return item;
}
/** Ordre courant des éléments restants (proposition en attente, sinon plan validé). */
function currentOrder(path: PathRec): PlanItem[] {
  const plan = path.proposal ?? path.validatedPlan;
  return plan ? [...plan.sessions.flatMap((session) => session.items), ...plan.overflow] : [];
}

const active = (pathId: string) => data().adjustments.filter((item) => item.pathId === pathId && !item.cancelledAt);
const activeExtras = (pathId: string) => data().additions.filter((item) => item.pathId === pathId && !item.removedAt);
const activeNote = (pathId: string, level: string, activityId: string) =>
  active(pathId).find((item) => item.kind === 'note' && item.activityId === activityId && (!item.levelCode || item.levelCode === level));

function moduleTitle(levelCode: string | null, moduleId: string | null) {
  if (!moduleId) return null;
  const codes = levelCode ? [levelCode, ...publishedLevels()] : publishedLevels();
  for (const code of codes) {
    const found = levelContent(code)?.modules.find((module) => module.id === moduleId);
    if (found) return found.title;
  }
  return null;
}
function prerequisitesOf(levelCode: string, moduleId: string | null): string[] {
  if (!moduleId) return [];
  return levelContent(levelCode)?.modules.find((module) => module.id === moduleId)?.prerequisites ?? [];
}

// ---------------------------------------------------------------------------------------------------------------------
// Reprise d'une proposition : ajouts, retraits, ordre puis remplissage avec les exceptions de jour
// ---------------------------------------------------------------------------------------------------------------------

function extraItems(path: PathRec, addition: ExtraAdditionRec): PlanItem[] {
  const level = addition.stepLevel;
  if (addition.resourceId) {
    const id = `ressource-${shortHex(addition.id)}`;
    return itemDone(path, level, id) ? [] : [{ id, kind: 'resource', title: addition.title, minutes: addition.minutes, moduleId: null, levelCode: level,
      sourceVersionId: null, sourceActivityId: null, additionId: addition.id }];
  }
  const source = addition.sourceLevelCode ? levelContent(addition.sourceLevelCode) : undefined;
  const module = source?.modules.find((item) => item.id === addition.moduleId);
  if (!module) return [];
  return module.activities.filter(([id]) => !addition.activityId || id === addition.activityId).map(([id, kind, title, minutes]): PlanItem => ({
    id: `ajout-${shortHex(addition.id)}-${id}`, kind, title, minutes, moduleId: module.id, levelCode: level,
    sourceVersionId: addition.sourceTrackVersionId, sourceActivityId: id, additionId: addition.id,
  })).filter((item) => !itemDone(path, level, item.id));
}

function insertAddition(path: PathRec, items: PlanItem[], addition: ExtraAdditionRec): PlanItem[] {
  const added = extraItems(path, addition);
  if (!added.length) return items;
  const level = addition.stepLevel;
  const first = items.findIndex((item) => item.levelCode === level);
  if (first < 0) return items;
  let index = first;
  if (addition.placement === 'before' && addition.beforeActivityId) {
    const target = items.findIndex((item) => item.levelCode === level && item.id === addition.beforeActivityId);
    if (target >= 0) index = target;
  } else if (addition.placement === 'end_of_level') {
    const final = items.findIndex((item) => item.levelCode === level && item.id === FINAL);
    let last = first;
    items.forEach((item, position) => { if (item.levelCode === level) last = position; });
    index = final >= 0 ? final : last + 1;
  }
  return [...items.slice(0, index), ...added, ...items.slice(index)];
}

function applyOrder(items: PlanItem[], order: AdjustmentRec): PlanItem[] {
  const level = order.levelCode;
  const moving = items.filter((item) => item.levelCode === level
    && (order.activityId ? item.id === order.activityId : item.moduleId === order.moduleId && item.kind !== 'assessment'));
  if (!moving.length) return items;
  const rest = items.filter((item) => !moving.includes(item));
  const index = order.beforeActivityId
    ? rest.findIndex((item) => item.levelCode === level && item.id === order.beforeActivityId)
    : rest.findIndex((item) => item.levelCode === level);
  if (index < 0) return items;
  return [...rest.slice(0, index), ...moving, ...rest.slice(index)];
}

interface Fill { sessions: PlannedSession[]; overflow: PlanItem[]; capacity: number; required: number; weeks: PathProposal['weeks'] }
/** Remplissage des créneaux (règles de mock-api.ts et de Planner.fill) ; une exception remplace la disponibilité de son jour. */
function fill(from: string, target: string, availability: readonly Day[], items: readonly PlanItem[], exceptions: Map<string, { sessions: number; minutes: number }>): Fill {
  const byWeekday = new Map(availability.map((day) => [day.weekday, day]));
  const slots: { date: string; slot: number; capacity: number; items: PlanItem[] }[] = [];
  const last = daysBetween(from, target) > 730 ? addDays(from, 730) : target;
  for (let date = from; date <= last; date = addDays(date, 1)) {
    const day = exceptions.get(date) ?? byWeekday.get(weekdayOf(date));
    if (!day) continue;
    for (let slot = 1; slot <= day.sessions; slot++) slots.push({ date, slot, capacity: day.minutes, items: [] });
  }
  let index = 0;
  let used = 0;
  const overflow: PlanItem[] = [];
  for (const item of items) {
    let placed = false;
    while (index < slots.length) {
      const slot = slots[index];
      const empty = slot.items.length === 0;
      if (!empty && slot.items[0].levelCode !== item.levelCode) { index++; used = 0; continue; }
      if (item.minutes <= slot.capacity - used || (empty && item.minutes > slot.capacity)) {
        slot.items.push(item);
        used += item.minutes;
        if (used >= slot.capacity) { index++; used = 0; }
        placed = true;
        break;
      }
      index++;
      used = 0;
    }
    if (!placed) overflow.push(item);
  }
  const weeks = new Map<string, { start: string; availableMinutes: number; plannedMinutes: number }>();
  for (const slot of slots) {
    const start = mondayOf(slot.date);
    const week = weeks.get(start) ?? { start, availableMinutes: 0, plannedMinutes: 0 };
    week.availableMinutes += slot.capacity;
    week.plannedMinutes += slot.items.reduce((sum, item) => sum + item.minutes, 0);
    weeks.set(start, week);
  }
  return {
    sessions: slots.filter((slot) => slot.items.length).map((slot) => {
      const first = slot.items[0];
      return { date: slot.date, slot: slot.slot, dueAt: at(slot.date, 17 + slot.slot), capacity: slot.capacity, levelCode: first.levelCode,
        moduleId: first.moduleId ?? first.id, title: moduleTitle(first.levelCode, first.moduleId) ?? first.title,
        minutes: slot.items.reduce((sum, item) => sum + item.minutes, 0), items: slot.items };
    }),
    overflow, capacity: slots.reduce((sum, slot) => sum + slot.capacity, 0), required: items.reduce((sum, item) => sum + item.minutes, 0),
    weeks: [...weeks.values()],
  };
}

function difficultyOf(requiredMinutes: number, from: string, target: string): Difficulty {
  const days = daysBetween(from, target);
  const weekly = days >= 7 ? Math.ceil(requiredMinutes / (days / 7)) : Math.max(requiredMinutes, 841);
  const code = days < 7 ? 'unrealistic'
    : difficultyCodes.find((item) => difficultyThresholds[item] !== null && weekly <= (difficultyThresholds[item] as number)) ?? 'unrealistic';
  return { code, label: difficultyLabels[code], requiredWeeklyMinutes: weekly };
}

/** Reprend la proposition en attente d'un parcours avec ses modifications (une seule fois par proposition). */
function adjustProposal(path: PathRec) {
  const proposal = path.proposal;
  if (!proposal || proposal.status !== 'proposed') return;
  const store = data();
  if (store.adjusted[path.id] === proposal.number) return;
  store.adjusted[path.id] = proposal.number;
  const adjustments = active(path.id);
  const extras = activeExtras(path.id);
  if (!adjustments.length && !extras.length) return;
  let items = [...proposal.sessions.flatMap((session) => session.items), ...proposal.overflow];
  // Ajouts « avant » et changements d'ordre rejoués dans l'ordre où ils ont été décidés (chacun visait l'ordre du moment).
  const steps = [
    ...extras.map((addition) => ({ at: addition.addedAt, run: (list: PlanItem[]) => insertAddition(path, list, addition) })),
    ...adjustments.filter((item) => item.kind === 'order').map((order) => ({ at: order.createdAt, run: (list: PlanItem[]) => applyOrder(list, order) })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  for (const step of steps) items = step.run(items);
  const skipped = new Set(adjustments.filter((item) => item.kind === 'skip').map((item) => `${item.levelCode}:${item.activityId}`));
  items = items.filter((item) => !skipped.has(`${item.levelCode}:${item.id}`));
  const exceptions = new Map(adjustments.filter((item) => item.kind === 'day' && item.date && item.date >= proposal.startDate)
    .map((item) => [item.date as string, { sessions: item.sessions ?? 0, minutes: item.minutes ?? 30 }]));
  const result = fill(proposal.startDate, proposal.targetDate, proposal.availability, items, exceptions);
  const spans = new Map<LevelCode, LevelSpan>(proposal.levels.map((span) => [span.levelCode,
    { ...span, firstDate: null, lastDate: null, minutes: 0, sessionCount: 0 }]));
  for (const session of result.sessions) {
    const span = session.levelCode ? spans.get(session.levelCode) : undefined;
    if (!span) continue;
    span.firstDate ??= session.date;
    span.lastDate = session.date;
    span.minutes += session.minutes;
    span.sessionCount += 1;
  }
  const load = result.capacity ? Math.round((result.required * 100) / result.capacity) : 999;
  Object.assign(proposal, {
    sessions: result.sessions, overflow: result.overflow, overflowCount: result.overflow.length, capacityMinutes: result.capacity,
    requiredMinutes: result.required, weeks: result.weeks, levels: [...spans.values()],
    feasibility: { code: load <= 85 ? 'comfortable' : load <= 100 ? 'tight' : 'insufficient', loadPercent: load },
    difficulty: difficultyOf(result.required, proposal.startDate, proposal.targetDate),
    suggestions: result.overflow.length ? proposal.suggestions : [],
  } satisfies Partial<PathProposal>);
}
/** Toute proposition calculée par mock-api.ts est reprise avant d'être lue ou validée. */
const adjustAll = () => { for (const path of state().paths) adjustProposal(path); };

/** Nouvelle proposition calculée par la route de base (mêmes jours), puis reprise avec les modifications. */
async function recompute(path: PathRec, context: Context): Promise<PathProposal> {
  return context.request<PathProposal>(`/learning/paths/${path.id}/availability`, { method: 'PUT', body: { days: path.availability } });
}
const currentProposal = (path: PathRec, context: Context) => context.request<PathProposal>(`/learning/paths/${path.id}/proposal`);

// ---------------------------------------------------------------------------------------------------------------------
// Séances modifiées
// ---------------------------------------------------------------------------------------------------------------------

/** Une modification active touche la séance : jour, note, ordre, retrait voisin ou ajout du module. */
function touches(path: PathRec, levelCode: string, date: string, itemIds: string[], additionIds: (string | null)[]) {
  const adjustments = active(path.id);
  const extras = new Set(activeExtras(path.id).map((item) => item.id));
  // Un déplacement décale les contenus entre le jour quitté et le jour choisi : ces séances sont modifiées aussi.
  const shifted = adjustments.some((item) => item.kind === 'day' && item.groupId && adjustments.some((other) => other.groupId === item.groupId
    && other !== item && other.date && item.date && date >= (item.date < other.date ? item.date : other.date) && date <= (item.date < other.date ? other.date : item.date)));
  return shifted || adjustments.some((item) => (item.kind === 'day' && item.date === date)
    || ((item.kind === 'note' || item.kind === 'order') && item.levelCode === levelCode
      && (item.activityId ? itemIds.includes(item.activityId) : item.moduleId !== null
        && itemIds.some((id) => knownItems(path).find((known) => known.id === id && known.levelCode === levelCode)?.moduleId === item.moduleId))))
    || additionIds.some((id) => id !== null && extras.has(id));
}
function liveOf(sessionId: string): { path: PathRec; session: LiveSession } | null {
  for (const path of state().paths) {
    const session = path.liveSessions.find((item) => item.id === sessionId);
    if (session) return { path, session };
  }
  return null;
}
const liveModified = (path: PathRec, session: LiveSession) =>
  touches(path, session.levelCode, session.date, session.items.map((item) => item.id), session.items.map((item) => item.additionId));

interface SummaryLike { id: string; modified?: boolean; activities: { id: string; added?: boolean }[] }
function decorateSummaries(sessions: SummaryLike[] | undefined) {
  for (const summary of sessions ?? []) {
    const live = liveOf(summary.id);
    if (!live) continue;
    summary.modified = liveModified(live.path, live.session);
    for (const activity of summary.activities) {
      activity.added = Boolean(live.session.items.find((item) => item.id === activity.id)?.additionId);
    }
  }
}
function decoratePathView(view: PathView | null) {
  if (!view) return view;
  const path = state().paths.find((item) => item.id === view.id);
  if (!path) return view;
  for (const row of view.sessions as PathSession[]) {
    const live = row.id ? path.liveSessions.find((item) => item.id === row.id) : undefined;
    row.modified = live ? liveModified(path, live)
      : touches(path, row.levelCode, row.date, row.activities.map((item) => item.id), []);
  }
  return view;
}

// ---------------------------------------------------------------------------------------------------------------------
// Modifications : création, liste, annulation
// ---------------------------------------------------------------------------------------------------------------------

function adjustmentView(item: AdjustmentRec): PathAdjustment {
  return {
    id: item.id, kind: item.kind, date: item.date, sessions: item.sessions, minutes: item.minutes, activityId: item.activityId, moduleId: item.moduleId,
    beforeActivityId: item.beforeActivityId, title: item.title, note: item.note, groupId: item.groupId, move: item.move ?? null,
    createdBy: { id: item.createdBy, name: userById(item.createdBy)?.displayName ?? 'Compte supprimé' }, createdAt: item.createdAt, cancelledAt: item.cancelledAt,
  };
}
const dayOf = (path: PathRec, date: string) => {
  const exception = active(path.id).find((item) => item.kind === 'day' && item.date === date);
  if (exception) return { sessions: exception.sessions ?? 0, minutes: exception.minutes ?? 30, exception: true };
  const day = path.availability.find((item) => item.weekday === weekdayOf(date));
  return { sessions: day?.sessions ?? 0, minutes: day?.minutes ?? 0, exception: false };
};

/** Niveau futur (séances projetées) : seules les notes et les ajouts en fin de niveau sont permis (§3.10). */
function futureLevelGuard(path: PathRec, level: LevelCode | null) {
  if (path.steps.find((step) => step.levelCode === level)?.status === 'planned') {
    throw conflict('Ce niveau n’a pas encore commencé : seules les notes et les ajouts en fin de niveau sont possibles.');
  }
}

function newAdjustment(path: PathRec, actor: UserRec, fields: Partial<AdjustmentRec> & Pick<AdjustmentRec, 'kind'>): AdjustmentRec {
  return {
    id: newId(), pathId: path.id, levelCode: null, date: null, sessions: null, minutes: null, activityId: null, moduleId: null, beforeActivityId: null,
    title: null, note: null, groupId: null, createdBy: actor.id, createdAt: now(), cancelledAt: null, cancelledBy: null, ...fields,
  };
}

function checkRate(path: PathRec) {
  const day = today();
  const count = data().adjustments.filter((item) => item.pathId === path.id && item.createdAt.slice(0, 10) >= addDays(day, -1)
    && new Date(item.createdAt).getTime() > Date.now() - 86_400_000).length;
  if (count >= 50) throw conflict('Trop de modifications aujourd’hui pour ce parcours : réessayez demain.');
}

function createAdjustments(actor: UserRec, path: PathRec, body: Json): AdjustmentRec[] {
  requireEditor(actor, path);
  checkRate(path);
  const kind = body.kind;
  const levels = openLevels(path);
  const store = data();
  if (kind === 'move_session') {
    if (typeof body.sessionId !== 'string') throw invalid('Précisez la séance à déplacer.');
    const session = path.liveSessions.find((item) => item.id === body.sessionId);
    if (!session) throw notFound('Séance introuvable dans ce parcours.');
    if (session.completedAt || session.items.some((item) => itemStarted(path, session.levelCode, item.id))) {
      throw conflict('Cette séance est déjà commencée : sa date ne change plus.');
    }
    if (!isDate(body.toDate)) throw invalid('Choisissez une date valide.');
    const toDate = body.toDate;
    if (toDate <= today()) throw conflict('Choisissez un jour à partir de demain.');
    if (toDate > path.targetDate) throw conflict('Ce jour dépasse la date cible du parcours : proposez un avenant pour la repousser.');
    if (toDate === session.date) throw conflict('La séance est déjà prévue ce jour-là.');
    const from = dayOf(path, session.date);
    const to = dayOf(path, toDate);
    if (from.exception || to.exception) throw conflict('Ce jour porte déjà une modification de séance : annulez-la d’abord.');
    if (to.sessions >= 6) throw conflict('Ce jour compte déjà six séances : choisissez-en un autre.');
    const capacity = Math.max(10, Math.min(240, from.minutes || session.items.reduce((sum, item) => sum + item.minutes, 0)));
    const groupId = newId();
    const created = [
      newAdjustment(path, actor, { kind: 'day', date: session.date, sessions: Math.max(0, from.sessions - 1), minutes: Math.max(10, from.minutes || capacity),
        groupId, move: 'from', levelCode: session.levelCode, title: session.title }),
      newAdjustment(path, actor, { kind: 'day', date: toDate, sessions: to.sessions + 1, minutes: Math.max(to.sessions ? to.minutes : 0, capacity),
        groupId, move: 'to', levelCode: session.levelCode, title: session.title }),
    ];
    store.adjustments.push(...created);
    return created;
  }
  if (kind === 'day') {
    if (!isDate(body.date)) throw invalid('Date invalide.');
    const sessions = body.sessions;
    const minutes = body.minutes;
    if (typeof sessions !== 'number' || !Number.isInteger(sessions) || sessions < 0 || sessions > 6) throw invalid('Nombre de séances attendu : 0 à 6.');
    if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 10 || minutes > 240) throw invalid('Durée attendue : 10 à 240 minutes.');
    if (body.date <= today() || body.date > path.targetDate) throw conflict('Choisissez un jour entre demain et la date cible.');
    if (dayOf(path, body.date).exception) throw conflict('Ce jour porte déjà une modification : annulez-la d’abord.');
    const created = newAdjustment(path, actor, { kind: 'day', date: body.date, sessions, minutes });
    store.adjustments.push(created);
    return [created];
  }
  if (kind === 'skip') {
    const item = findItem(path, body.activityId);
    const level = item.levelCode as LevelCode;
    if (item.kind === 'assessment' || item.id === MIDTERM || item.id === FINAL) {
      throw conflict('Le bilan intermédiaire et l’examen de fin de niveau restent au programme : ils ne se retirent pas.');
    }
    futureLevelGuard(path, level);
    if (itemStarted(path, level, item.id)) throw conflict('Cette activité est déjà commencée : elle reste dans le parcours.');
    if (active(path.id).some((other) => other.kind === 'skip' && other.levelCode === level && other.activityId === item.id)) {
      throw conflict('Cette activité est déjà retirée.');
    }
    if (active(path.id).filter((other) => other.kind === 'skip' && other.levelCode === level).length >= 20) {
      throw conflict('Vingt activités sont déjà retirées de ce niveau : annulez un retrait avant d’en faire un autre.');
    }
    const created = newAdjustment(path, actor, { kind: 'skip', activityId: item.id, levelCode: level, title: item.title });
    store.adjustments.push(created);
    return [created];
  }
  if (kind === 'order') {
    const byModule = typeof body.moduleId === 'string' && body.activityId === undefined;
    const order = currentOrder(path);
    let level: LevelCode;
    let title: string;
    let moduleId: string | null;
    let moving: PlanItem[];
    if (byModule) {
      if (!isSlug(body.moduleId)) throw invalid('Identifiant de module invalide.');
      moving = order.filter((item) => item.moduleId === body.moduleId && item.kind !== 'assessment' && item.levelCode && levels.includes(item.levelCode));
      if (!moving.length) throw notFound('Ce module n’a plus d’activité à planifier.');
      level = moving[0].levelCode as LevelCode;
      moduleId = body.moduleId as string;
      title = moduleTitle(level, moduleId) ?? moduleId;
    } else {
      const item = findItem(path, body.activityId);
      if (item.kind === 'assessment') throw conflict('Le bilan intermédiaire et l’examen de fin de niveau gardent leur place.');
      level = item.levelCode as LevelCode;
      moduleId = item.moduleId;
      title = item.title;
      moving = [item];
    }
    futureLevelGuard(path, level);
    if (moving.some((item) => itemDone(path, level, item.id))) throw conflict('Une activité terminée ne se déplace plus.');
    const before = body.beforeActivityId;
    let beforeItem: PlanItem | null = null;
    if (before !== null) {
      beforeItem = findItem(path, before);
      if (beforeItem.levelCode !== level) throw conflict('Les deux activités doivent appartenir au même niveau.');
      if (itemDone(path, level, beforeItem.id)) throw conflict('Choisissez une activité qui n’est pas encore terminée.');
      if (moving.some((item) => item.id === beforeItem?.id)) throw conflict('Choisissez une autre activité que celle qui se déplace.');
    }
    // Prérequis : aucune activité restante d'un module prérequis ne doit se retrouver après la nouvelle place.
    const rest = order.filter((item) => !moving.some((other) => other.id === item.id && other.levelCode === item.levelCode));
    const index = beforeItem ? rest.findIndex((item) => item.id === beforeItem?.id && item.levelCode === level) : rest.findIndex((item) => item.levelCode === level);
    const prerequisites = new Set(moving.flatMap((item) => prerequisitesOf(level, item.moduleId)));
    const blocking = index >= 0 ? rest.slice(index).find((item) => item.levelCode === level && item.moduleId && prerequisites.has(item.moduleId)
      && !itemDone(path, level, item.id)) : undefined;
    if (blocking) {
      throw conflict(`« ${title} » s’appuie sur le module « ${moduleTitle(level, blocking.moduleId) ?? blocking.moduleId} », pas encore acquis : placez-la après ce module.`);
    }
    if (active(path.id).some((other) => other.kind === 'order' && (byModule ? other.moduleId === moduleId && !other.activityId : other.activityId === moving[0].id))) {
      throw conflict('Cet élément a déjà été déplacé : annulez ce déplacement avant d’en faire un autre.');
    }
    const created = newAdjustment(path, actor, { kind: 'order', levelCode: level, activityId: byModule ? null : moving[0].id, moduleId: byModule ? moduleId : null,
      beforeActivityId: beforeItem?.id ?? null, title });
    store.adjustments.push(created);
    return [created];
  }
  if (kind === 'note') {
    const item = findItem(path, body.activityId);
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (!note) throw invalid('Écrivez la note pour l’élève.');
    if (note.length > 500) throw invalid('La note compte 500 caractères au plus.');
    if (activeNote(path.id, item.levelCode as string, item.id)) throw conflict('Une note existe déjà pour cette activité : modifiez-la.');
    const created = newAdjustment(path, actor, { kind: 'note', activityId: item.id, levelCode: item.levelCode, title: item.title, note });
    store.adjustments.push(created);
    return [created];
  }
  throw invalid('Genre de modification attendu : day, move_session, skip, order ou note.');
}

async function postAdjustment(context: Context) {
  const path = findPath(context.params[0], context.actor);
  adjustAll();
  const created = createAdjustments(context.actor, path, context.body);
  const proposal = created.every((item) => item.kind === 'note') ? await currentProposal(path, context) : await recompute(path, context);
  return { status: 201, body: { adjustments: created.map(adjustmentView), proposal } };
}

async function cancelAdjustment(context: Context) {
  const path = findPath(context.params[0], context.actor);
  requireEditor(context.actor, path);
  const target = data().adjustments.find((item) => item.id === context.params[1] && item.pathId === path.id);
  if (!target) throw notFound('Modification introuvable.');
  if (target.cancelledAt) throw conflict('Cette modification est déjà annulée.');
  const group = target.groupId ? data().adjustments.filter((item) => item.groupId === target.groupId && !item.cancelledAt) : [target];
  for (const item of group) Object.assign(item, { cancelledAt: now(), cancelledBy: context.actor.id });
  adjustAll();
  const proposal = target.kind === 'note' ? await currentProposal(path, context) : await recompute(path, context);
  return { proposal };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ajouts « avant » et ressources dans le parcours
// ---------------------------------------------------------------------------------------------------------------------

function extraView(path: PathRec, addition: ExtraAdditionRec): Addition {
  const ids = addition.resourceId ? [`ressource-${shortHex(addition.id)}`]
    : (levelContent(addition.sourceLevelCode ?? '')?.modules.find((item) => item.id === addition.moduleId)?.activities ?? [])
      .filter(([id]) => !addition.activityId || id === addition.activityId).map(([id]) => `ajout-${shortHex(addition.id)}-${id}`);
  const done = ids.filter((id) => itemDone(path, addition.stepLevel, id)).length;
  const started = ids.some((id) => itemStarted(path, addition.stepLevel, id));
  return {
    id: addition.id, pathId: path.id, stepLevel: addition.stepLevel, sourceTrackVersionId: addition.sourceTrackVersionId,
    sourceLevelCode: addition.sourceLevelCode, moduleId: addition.moduleId, activityId: addition.activityId, title: addition.title,
    minutes: addition.minutes, placement: addition.placement, note: addition.note, addedBy: addition.addedBy, addedAt: addition.addedAt,
    removedAt: addition.removedAt, status: ids.length && done === ids.length ? 'completed' : started ? 'in_progress' : 'planned',
    resourceId: addition.resourceId, beforeActivityId: addition.beforeActivityId,
  };
}

function resourceFor(actor: UserRec, id: unknown, languageId: string): ResourceRec {
  if (!isUuid(id)) throw invalid('Identifiant de ressource invalide.');
  const resource = data().resources.find((item) => item.id === id);
  // EVO-126 : la sienne (personnelle), ou une ressource de son école.
  if (!resource || (actor.role !== 'admin' && !readsResource(staffOf(actor), resource))) throw notFound('Ressource introuvable.');
  if (resource.archivedAt) throw conflict('Cette ressource est archivée : rétablissez-la ou choisissez-en une autre.');
  if (resource.languageId !== languageId) throw conflict('Cette ressource n’est pas dans la langue étudiée par l’élève.');
  return resource;
}

async function addExtra(context: Context) {
  const { actor, body } = context;
  const path = findPath(context.params[0], actor);
  requireEditor(actor, path);
  adjustAll();
  const step = path.steps.find((item) => item.levelCode === body.stepLevel && (item.status === 'active' || item.status === 'planned'));
  if (!step) throw conflict('Ce niveau n’est pas en cours ni prévu dans le parcours.');
  const placement = body.placement;
  if (placement !== 'next' && placement !== 'end_of_level' && placement !== 'before') throw invalid('Placement attendu : next, end_of_level ou before.');
  let beforeActivityId: string | null = null;
  if (placement === 'before') {
    // Comme le service : « avant une activité » seulement dans le niveau en cours.
    if (step.status !== 'active') throw conflict('Ce niveau n’a pas encore commencé : seuls les ajouts en fin de niveau sont possibles.');
    const before = findItem(path, body.beforeActivityId);
    if (before.levelCode !== step.levelCode) throw conflict('L’activité de référence n’appartient pas à ce niveau.');
    beforeActivityId = before.id;
  }
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
  if (note && note.length > 500) throw invalid('La note compte 500 caractères au plus.');
  let fields: Pick<ExtraAdditionRec, 'resourceId' | 'sourceTrackVersionId' | 'sourceLevelCode' | 'moduleId' | 'activityId' | 'title' | 'minutes'>;
  if (body.resourceId !== undefined) {
    const resource = resourceFor(actor, body.resourceId, path.languageId);
    if (activeExtras(path.id).some((item) => item.resourceId === resource.id && extraView(path, item).status !== 'completed')) {
      throw conflict('Cette ressource est déjà prévue dans le parcours.');
    }
    fields = { resourceId: resource.id, sourceTrackVersionId: null, sourceLevelCode: null, moduleId: null, activityId: null,
      title: resource.title, minutes: resource.estimatedMinutes };
  } else {
    const source = typeof body.trackVersionId === 'string' ? versionLevel(body.trackVersionId) : undefined;
    if (!source) throw notFound('Version de parcours introuvable.');
    const module = source.modules.find((item) => item.id === body.moduleId);
    if (!module) throw notFound('Module introuvable dans cette version.');
    const activity = typeof body.activityId === 'string' ? module.activities.find(([id]) => id === body.activityId) : undefined;
    if (body.activityId !== undefined && !activity) throw notFound('Activité introuvable dans ce module.');
    fields = { resourceId: null, sourceTrackVersionId: VERSIONS[source.code].id, sourceLevelCode: source.code, moduleId: module.id,
      activityId: activity?.[0] ?? null, title: activity?.[2] ?? module.title,
      minutes: activity?.[3] ?? module.activities.reduce((sum, [, , , minutes]) => sum + minutes, 0) };
  }
  const addition: ExtraAdditionRec = {
    id: newId(), pathId: path.id, stepLevel: step.levelCode, placement, beforeActivityId, note, addedBy: actor.id, addedAt: now(),
    removedAt: null, removedBy: null, ...fields,
  };
  data().additions.push(addition);
  const proposal = await recompute(path, context);
  return { status: 201, body: { addition: extraView(path, addition), proposal } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ressources et fichiers
// ---------------------------------------------------------------------------------------------------------------------

const ALLOWED_TYPES: Record<string, { kind: 'document' | 'image' | 'audio'; max: number; family: string }> = {
  'application/pdf': { kind: 'document', max: 10 * 1024 * 1024, family: 'pdf' },
  'image/jpeg': { kind: 'image', max: 5 * 1024 * 1024, family: 'jpeg' },
  'image/png': { kind: 'image', max: 5 * 1024 * 1024, family: 'png' },
  'image/webp': { kind: 'image', max: 5 * 1024 * 1024, family: 'webp' },
  'audio/mpeg': { kind: 'audio', max: 15 * 1024 * 1024, family: 'mp3' },
  'audio/wav': { kind: 'audio', max: 15 * 1024 * 1024, family: 'wav' },
  'audio/mp4': { kind: 'audio', max: 15 * 1024 * 1024, family: 'm4a' },
};
/** Types annoncés par certains navigateurs, ramenés au type canonique de Médias. */
const TYPE_ALIASES: Record<string, string> = { 'audio/x-m4a': 'audio/mp4', 'audio/x-wav': 'audio/wav', 'audio/mp3': 'audio/mpeg' };
const fileView = (file: FileRec) => ({ id: file.id, status: file.status, kind: ALLOWED_TYPES[file.mimeType]?.kind ?? 'document', mimeType: file.mimeType,
  size: file.size, width: file.width, height: file.height });
const requireTeacher = (actor: UserRec) => {
  if (actor.role !== 'teacher' && actor.role !== 'admin') throw forbidden('Les ressources sont réservées aux professeurs et à l’administration.');
};
/** Fichiers déposés pendant la session du navigateur (le contenu ne passe pas dans l'état enregistré). */
const uploaded = new Map<string, string>();
let seededUrls: Record<string, string> | null = null;

function fileUrl(file: FileRec): string {
  const kind = ALLOWED_TYPES[file.mimeType]?.kind ?? 'document';
  const kept = uploaded.get(file.id);
  if (kept) return kept;
  seededUrls ??= { image: marketImage(), audio: silentWav(3), pdf: pdfUrl() };
  return seededUrls[file.seed ?? (kind === 'document' ? 'pdf' : kind)] ?? seededUrls.pdf;
}
const signed = (file: FileRec) => ({ url: fileUrl(file), mimeType: file.mimeType, size: file.size, expiresAt: new Date(Date.now() + 300_000).toISOString() });

function resourceView(resource: ResourceRec, withFile: boolean, viewer?: Staff): TeacherResource {
  const file = withFile && resource.fileId ? data().files.find((item) => item.id === resource.fileId) : undefined;
  // EVO-126 : école, auteur, version et droits de l'appelant (même règle que SchoolResourceRules).
  const schoolId = resource.schoolId ?? null;
  const reader = viewer ? readsResource(viewer, resource) : false;
  const toggles = viewer && !resource.archivedAt && (schoolId
    ? viewer.admin || (viewer.schoolId === schoolId && (resource.ownerId === viewer.id || viewer.principal))
    : viewer.role === 'teacher' && Boolean(viewer.schoolId) && resource.ownerId === viewer.id);
  return {
    ...resource, file: file ? signed(file) : null, schoolId, shared: Boolean(schoolId),
    author: resource.author ?? { id: resource.ownerId, name: userById(resource.ownerId)?.displayName ?? 'Professeur de l’école' },
    updatedBy: resource.updatedBy ?? null, version: resource.version ?? 1,
    canEdit: Boolean(reader && !resource.archivedAt),
    canArchive: Boolean(viewer && !resource.archivedAt && (viewer.admin || (schoolId
      ? viewer.schoolId === schoolId && (resource.ownerId === viewer.id || viewer.principal) : resource.ownerId === viewer.id))),
    canShare: Boolean(toggles),
  };
}

/** Appelant du personnel (EVO-126) : rôle, école où il enseigne (adhésion active) et principal. */
interface Staff { id: string; role: string; admin: boolean; schoolId: string | null; principal: boolean }
function staffOf(actor: UserRec): Staff {
  const place = actor.role === 'teacher' ? teachingPlaceOf(actor.id) : null;
  return { id: actor.id, role: actor.role, admin: actor.role === 'admin', schoolId: place?.schoolId ?? null, principal: place?.principal ?? false };
}
/** Lecture par le personnel : administration ; ressource personnelle, son auteur ; ressource d'école, ses professeurs actifs. */
function readsResource(staff: Staff, resource: ResourceRec) {
  if (staff.admin) return true;
  if (!resource.schoolId) return resource.ownerId === staff.id;
  return staff.role === 'teacher' && staff.schoolId === resource.schoolId;
}
/** Historique des ressources (EVO-126), absent d'un état enregistré avant : créé à la première lecture. */
interface RevisionRec { resourceId: string; version: number; editedAt: string; editor: { id: string; name: string }; change: string; fields: string[] }
function revisions(): RevisionRec[] {
  const store = data() as SessionsData & { revisions?: RevisionRec[] };
  store.revisions ??= [];
  return store.revisions;
}
function revise(resource: ResourceRec, actor: UserRec, change: string, fields: string[] = []) {
  resource.version = (resource.version ?? 1) + (change === 'created' || change === 'duplicated' ? 0 : 1);
  revisions().push({ resourceId: resource.id, version: resource.version, editedAt: now(), editor: { id: actor.id, name: actor.displayName }, change, fields });
}
const STALE = 'Un autre professeur vient de modifier cette ressource : rechargez-la avant de l’enregistrer.';
const SCHOOL_ONLY = 'Les ressources de l’école sont réservées à ses professeurs.';

function resourceRoutes(): Route[] {
  const find = (id: string) => {
    const resource = data().resources.find((item) => item.id === id);
    if (!resource) throw notFound('Ressource introuvable.');
    return resource;
  };
  const readable = (actor: UserRec, resource: ResourceRec) => {
    if (!readsResource(staffOf(actor), resource)) throw forbidden(resource.schoolId ? SCHOOL_ONLY : 'Cette ressource n’est pas partagée avec vous.');
  };
  return [
    ['GET', /^\/learning\/resources$/, ({ actor, query }) => {
      requireTeacher(actor);
      const staff = staffOf(actor);
      const scope = query.get('scope') ?? 'mine';
      if (scope !== 'mine' && scope !== 'school') throw invalid('Portée inconnue : mine (les miennes) ou school (celles de l’école).');
      const ownerId = query.get('ownerId');
      let list: ResourceRec[];
      if (ownerId && actor.role === 'admin') list = data().resources.filter((item) => item.ownerId === ownerId);
      else if (scope === 'school') {
        if (!staff.schoolId) {
          if (staff.admin) return { resources: [] };
          throw forbidden(SCHOOL_ONLY);
        }
        list = data().resources.filter((item) => item.schoolId === staff.schoolId);
      } else {
        list = data().resources.filter((item) => item.ownerId === actor.id && (!item.schoolId || item.schoolId === staff.schoolId));
      }
      return { resources: list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((item) => resourceView(item, false, staff)) };
    }],
    ['POST', /^\/learning\/resources$/, ({ actor, body }) => createResource(actor, body)],
    ['GET', new RegExp(`^/learning/resources/${UUID}$`), ({ actor, params }) => {
      const resource = find(params[0]);
      const staff = staffOf(actor);
      if (!(actor.role !== 'learner' && readsResource(staff, resource)) && !learnerMayRead(actor, resource)) {
        throw forbidden('Cette ressource ne vous est pas destinée.');
      }
      return resourceView(resource, true, staff);
    }],
    ['PUT', new RegExp(`^/learning/resources/${UUID}$`), ({ actor, params, body }) => {
      requireTeacher(actor);
      const resource = find(params[0]);
      readable(actor, resource);
      if (resource.archivedAt) throw conflict('Cette ressource est archivée.');
      const version = body.version;
      if (version === undefined || version === null) {
        if (resource.schoolId) throw invalid('Indiquez la version de la ressource que vous modifiez.');
      } else if (version !== (resource.version ?? 1)) throw conflict(STALE);
      const { version: _version, shareWithSchool: _share, ...content } = body;
      const before = { ...resource };
      Object.assign(resource, resourceFields(actor, content, resource), { updatedAt: now() });
      const fields = (['title', 'instructions', 'url', 'fileId', 'levelCode', 'estimatedMinutes'] as const).filter((key) => before[key] !== resource[key]);
      if (actor.id !== resource.ownerId) resource.updatedBy = { id: actor.id, name: actor.displayName };
      revise(resource, actor, 'edited', fields);
      return resourceView(resource, true, staffOf(actor));
    }],
    ['POST', new RegExp(`^/learning/resources/${UUID}/archive$`), ({ actor, params }) => {
      requireTeacher(actor);
      const resource = find(params[0]);
      const staff = staffOf(actor);
      readable(actor, resource);
      if (!resource.archivedAt) {
        if (!resourceView(resource, false, staff).canArchive) throw forbidden('Seuls l’auteur et le principal archivent une ressource de l’école.');
        resource.archivedAt = now();
        resource.updatedAt = now();
        revise(resource, actor, 'archived');
      }
      return resourceView(resource, false, staff);
    }],
    ['POST', new RegExp(`^/learning/resources/${UUID}/share$`), ({ actor, params }) => {
      requireTeacher(actor);
      const resource = find(params[0]);
      const staff = staffOf(actor);
      if (!resource.schoolId) {
        if (resource.ownerId !== actor.id) throw forbidden('Seul l’auteur partage sa ressource avec son école.');
        if (!staff.schoolId) throw conflict('Rejoignez une école pour partager vos ressources avec ses professeurs.');
        if (resource.archivedAt) throw conflict('Cette ressource est archivée.');
        resource.schoolId = staff.schoolId;
        resource.updatedAt = now();
        revise(resource, actor, 'shared');
      } else readable(actor, resource);
      return resourceView(resource, false, staff);
    }],
    ['POST', new RegExp(`^/learning/resources/${UUID}/unshare$`), ({ actor, params }) => {
      requireTeacher(actor);
      const resource = find(params[0]);
      const staff = staffOf(actor);
      if (resource.schoolId) {
        const allowed = staff.admin || (staff.schoolId === resource.schoolId && (resource.ownerId === actor.id || staff.principal));
        if (!allowed) throw forbidden('Seuls l’auteur et le principal retirent une ressource du partage.');
        resource.schoolId = null;
        resource.updatedAt = now();
        revise(resource, actor, 'unshared');
      } else readable(actor, resource);
      return resourceView(resource, false, staff);
    }],
    ['POST', new RegExp(`^/learning/resources/${UUID}/duplicate$`), ({ actor, params }) => {
      requireTeacher(actor);
      const source = find(params[0]);
      readable(actor, source);
      const stamp = now();
      const copy: ResourceRec = {
        ...source, id: newId(), ownerId: actor.id, title: `${source.title.slice(0, 113)} (copie)`, schoolId: null, createdAt: stamp, updatedAt: stamp,
        archivedAt: null, version: 1, author: { id: actor.id, name: actor.displayName }, updatedBy: null,
      };
      data().resources.push(copy);
      revise(copy, actor, 'duplicated');
      return { status: 201, body: resourceView(copy, false, staffOf(actor)) };
    }],
    ['GET', new RegExp(`^/learning/resources/${UUID}/history$`), ({ actor, params }) => {
      requireTeacher(actor);
      const resource = find(params[0]);
      readable(actor, resource);
      const list = revisions().filter((item) => item.resourceId === resource.id).sort((a, b) => b.version - a.version);
      const created = list.some((item) => item.change === 'created' || item.change === 'duplicated') ? [] : [{
        version: 1, editedAt: resource.createdAt, editor: resource.author ?? { id: resource.ownerId, name: userById(resource.ownerId)?.displayName ?? '' },
        change: 'created', fields: [],
      }];
      return { revisions: [...list.map(({ resourceId: _id, ...item }) => item), ...created] };
    }],
  ];
}
function servedResource(resource: ResourceRec | undefined): TeacherResourceView | null {
  if (!resource) return null;
  const view = resourceView(resource, true);
  return { id: view.id, kind: view.kind, title: view.title, instructions: view.instructions, url: view.url, estimatedMinutes: view.estimatedMinutes,
    file: view.file ?? null, levelCode: view.levelCode, archivedAt: view.archivedAt };
}

function ownResource(actor: UserRec, id: string) {
  const resource = data().resources.find((item) => item.id === id);
  if (!resource || (resource.ownerId !== actor.id && actor.role !== 'admin')) throw notFound('Ressource introuvable.');
  return resource;
}
/** Lecture par un élève : la ressource est dans son parcours ou dans une de ses propositions. */
function learnerMayRead(actor: UserRec, resource: ResourceRec) {
  if (actor.role !== 'learner') return false;
  const paths = state().paths.filter((path) => path.learnerId === actor.id).map((path) => path.id);
  return data().additions.some((item) => item.resourceId === resource.id && paths.includes(item.pathId))
    || data().recommendations.some((item) => item.resourceId === resource.id && item.learnerId === actor.id);
}

function resourceFields(actor: UserRec, body: Json, previous?: ResourceRec): Omit<ResourceRec, 'id' | 'ownerId' | 'createdAt' | 'updatedAt' | 'archivedAt'> {
  const kind = body.kind;
  if (kind !== 'document' && kind !== 'image' && kind !== 'audio' && kind !== 'link' && kind !== 'instruction') throw invalid('Genre de ressource inconnu.');
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 2 || title.length > 120) throw invalid('Le titre compte de 2 à 120 caractères.');
  const instructions = typeof body.instructions === 'string' ? body.instructions.trim() : '';
  if (instructions.length > 3000) throw invalid('La consigne compte 3 000 caractères au plus.');
  if (kind === 'instruction' && !instructions) throw invalid('Écrivez la consigne.');
  const minutes = body.estimatedMinutes;
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 120) throw invalid('Durée estimée attendue : 1 à 120 minutes.');
  const languageId = body.languageId;
  if (typeof languageId !== 'string' || !/^[a-z]{2}$/.test(languageId)) throw invalid('Langue invalide.');
  const levelCode = body.levelCode ?? null;
  if (levelCode !== null && (typeof levelCode !== 'string' || !/^[ABC][12]$/.test(levelCode))) throw invalid('Niveau invalide.');
  let url: string | null = null;
  let fileId: string | null = null;
  if (kind === 'link') {
    url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!/^https:\/\/[^\s]{4,2040}$/.test(url)) throw invalid('Le lien doit commencer par https:// et ne pas contenir d’espace.');
  } else if (kind === 'document' || kind === 'image' || kind === 'audio') {
    if (!isUuid(body.fileId)) throw invalid('Déposez le fichier de la ressource.');
    const file = data().files.find((item) => item.id === body.fileId && (item.ownerId === actor.id || item.ownerId === previous?.ownerId));
    // Comme le service : 404 fichier d'un autre compte, 409 fichier non disponible, 422 type sans rapport avec le genre.
    if (!file) throw notFound('Fichier introuvable : déposez-le de nouveau.');
    if (file.status !== 'available') throw conflict('Ce fichier n’est pas disponible : déposez-le de nouveau.');
    if (ALLOWED_TYPES[file.mimeType]?.kind !== kind) throw unprocessable('Le fichier déposé ne correspond pas au genre choisi.');
    fileId = file.id;
  }
  return { kind, title, instructions, url, fileId, estimatedMinutes: minutes, languageId, levelCode: levelCode as LevelCode | null };
}

function createResource(actor: UserRec, body: Json) {
  requireTeacher(actor);
  const store = data();
  const mine = store.resources.filter((item) => item.ownerId === actor.id);
  if (mine.filter((item) => !item.archivedAt).length >= 200) throw conflict('Vous avez déjà 200 ressources actives : archivez-en avant d’en créer d’autres.');
  if (mine.filter((item) => Date.now() - new Date(item.createdAt).getTime() < 86_400_000).length >= 30) {
    throw conflict('Trente ressources créées aujourd’hui : la suite demain.');
  }
  const stamp = now();
  // EVO-126 : partagée avec l'école par défaut pour un professeur membre d'une école (shareWithSchool faux : personnelle).
  const staff = staffOf(actor);
  const schoolId = staff.role === 'teacher' && staff.schoolId && body.shareWithSchool !== false ? staff.schoolId : null;
  const { shareWithSchool: _share, version: _version, ...content } = body;
  const resource: ResourceRec = {
    id: newId(), ownerId: actor.id, ...resourceFields(actor, content), createdAt: stamp, updatedAt: stamp, archivedAt: null, schoolId,
    version: 1, author: { id: actor.id, name: actor.displayName }, updatedBy: null,
  };
  store.resources.push(resource);
  revise(resource, actor, 'created');
  return { status: 201, body: resourceView(resource, true, staff) };
}

function reserveFile(actor: UserRec, body: Json) {
  requireTeacher(actor);
  const announced = typeof body.mimeType === 'string' ? body.mimeType : '';
  const type = TYPE_ALIASES[announced] ?? announced;
  const allowed = ALLOWED_TYPES[type];
  if (!allowed) throw unprocessable('Format non accepté : PDF, JPEG, PNG, WebP, MP3, WAV ou M4A.');
  const size = body.size;
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) throw invalid('Taille du fichier invalide.');
  if (size > allowed.max) throw unprocessable(`Fichier trop lourd : ${Math.round(allowed.max / 1024 / 1024)} Mo au plus pour ce format.`);
  const store = data();
  const mine = store.files.filter((item) => item.ownerId === actor.id);
  if (mine.filter((item) => item.status === 'pending' && new Date(item.expiresAt) > new Date()).length >= 20) {
    throw conflict('Vingt dépôts sont déjà en cours : terminez-les ou attendez quelques minutes.');
  }
  if (mine.filter((item) => !item.seed && Date.now() - new Date(item.createdAt).getTime() < 86_400_000).length >= 100) {
    throw conflict('Cent dépôts en 24 heures : la suite demain.');
  }
  const available = mine.filter((item) => item.status === 'available');
  if (available.length >= 300 || available.reduce((sum, item) => sum + item.size, 0) + size > 500 * 1024 * 1024) {
    throw conflict('Votre espace de ressources est plein (500 Mo ou 300 fichiers).');
  }
  const file: FileRec = { id: newId(), ownerId: actor.id, mimeType: type, size, status: 'pending', received: false, sniffed: null, width: null, height: null,
    createdAt: now(), expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() };
  store.files.push(file);
  return { status: 201, body: { id: file.id, uploadUrl: null, maxBytes: allowed.max, expiresAt: file.expiresAt, mimeType: type, kind: allowed.kind } };
}

function finalizeFile(actor: UserRec, id: string) {
  const file = data().files.find((item) => item.id === id && item.ownerId === actor.id);
  if (!file) throw conflict('Ce dépôt n’existe pas ou a expiré : recommencez.');
  if (file.status === 'available') return fileView(file);
  if (file.status !== 'pending' || new Date(file.expiresAt) < new Date()) throw conflict('Ce dépôt a expiré : recommencez.');
  if (!file.received) throw conflict('Le fichier n’a pas été reçu : recommencez le dépôt.');
  if (file.sniffed !== ALLOWED_TYPES[file.mimeType]?.family) {
    file.status = 'rejected';
    throw unprocessable('Le contenu du fichier ne correspond pas au format annoncé : choisissez un autre fichier.');
  }
  if (file.mimeType === 'image/webp' && file.animated) {
    file.status = 'rejected';
    throw unprocessable('Les images WebP animées ne sont pas acceptées : exportez une image fixe.');
  }
  if (file.mimeType === 'image/webp' && ((file.width ?? 0) > 2000 || (file.height ?? 0) > 2000)) {
    file.status = 'rejected';
    throw unprocessable('Cette image WebP dépasse 2 000 pixels de côté : réduisez-la, ou exportez-la en JPEG ou en PNG.');
  }
  file.status = 'available';
  return fileView(file);
}

/** Type réel d'après les premiers octets (comme la sonde de Médias). */
function sniff(bytes: Uint8Array): string | null {
  const text = (from: number, length: number) => String.fromCharCode(...bytes.slice(from, from + length));
  if (text(0, 5) === '%PDF-') return 'pdf';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x89 && text(1, 3) === 'PNG') return 'png';
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') return 'webp';
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WAVE') return 'wav';
  if (text(0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return 'mp3';
  if (text(4, 4) === 'ftyp') return 'm4a';
  return null;
}

/**
 * Simulateur seulement : dépôt d'un fichier réservé (aucun stockage réel). Le contenu reste dans la mémoire du navigateur
 * (adresse locale) ; la progression est jouée en quelques pas.
 */
export async function mockUploadResourceFile(id: string, file: Blob, onProgress: (percent: number) => void): Promise<void> {
  const record = data().files.find((item) => item.id === id);
  if (!record) throw new Error('Ce dépôt n’existe pas ou a expiré : recommencez.');
  for (const step of [18, 46, 73, 92]) {
    await new Promise((resolve) => setTimeout(resolve, 90));
    onProgress(step);
  }
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  record.sniffed = sniff(head);
  record.received = true;
  // WebP étendue (VP8X) : drapeau d'animation et dimensions du canevas.
  if (record.sniffed === 'webp' && String.fromCharCode(...head.slice(12, 16)) === 'VP8X') {
    record.animated = Boolean(head[20] & 0x02);
    record.width = (head[24] | (head[25] << 8) | (head[26] << 16)) + 1;
    record.height = (head[27] | (head[28] << 8) | (head[29] << 16)) + 1;
  }
  const url = record.mimeType.startsWith('image/') && file.size <= 1_500_000
    ? await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
      reader.readAsDataURL(file);
    })
    : URL.createObjectURL(file);
  uploaded.set(id, url);
  if (record.mimeType.startsWith('image/') && record.width === null && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = record.mimeType === 'image/webp' ? 1 : Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
      record.width = Math.round(bitmap.width * scale);
      record.height = Math.round(bitmap.height * scale);
      bitmap.close();
    } catch { /* image illisible : la finalisation la refusera si le type ne correspond pas */ }
  }
  onProgress(100);
}

// ---------------------------------------------------------------------------------------------------------------------
// Cours proposés hors planning
// ---------------------------------------------------------------------------------------------------------------------

function recommendationView(item: RecommendationRec): CourseRecommendation {
  const resource = item.resourceId ? data().resources.find((candidate) => candidate.id === item.resourceId) : undefined;
  return { ...item, resource: item.resourceId ? servedResource(resource) : null };
}

function recommend(actor: UserRec, body: Json) {
  if (typeof body.learnerId !== 'string') throw invalid('Précisez l’élève.');
  const learner = learnerById(body.learnerId);
  if (!isReferent(actor, learner)) throw forbidden('Les cours sont proposés par le professeur référent ou l’administration.');
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > 300) throw invalid('La note compte 300 caractères au plus.');
  const store = data();
  const open = store.recommendations.filter((item) => item.learnerId === learner.id && !item.doneAt && !item.dismissedAt);
  if (open.length >= 20) throw conflict('Vingt propositions sont déjà ouvertes pour cet élève.');
  let target: Pick<RecommendationRec, 'levelCode' | 'trackVersionId' | 'moduleId' | 'activityId' | 'resourceId' | 'title'>;
  if (body.resourceId !== undefined) {
    const resource = resourceFor(actor, body.resourceId, learner.languageId ?? 'de');
    target = { levelCode: resource.levelCode, trackVersionId: null, moduleId: null, activityId: null, resourceId: resource.id, title: resource.title };
  } else {
    const source = typeof body.trackVersionId === 'string' ? versionLevel(body.trackVersionId) : undefined;
    if (!source) throw notFound('Version de cours introuvable.');
    const module = source.modules.find((item) => item.id === body.moduleId);
    if (!module) throw notFound('Module introuvable dans cette version.');
    const activity = typeof body.activityId === 'string' ? module.activities.find(([id]) => id === body.activityId) : undefined;
    if (body.activityId !== undefined && !activity) throw notFound('Activité introuvable dans ce module.');
    target = { levelCode: source.code, trackVersionId: VERSIONS[source.code].id, moduleId: module.id, activityId: activity?.[0] ?? null, resourceId: null,
      title: activity?.[2] ?? module.title };
  }
  const key = (item: Pick<RecommendationRec, 'resourceId' | 'trackVersionId' | 'moduleId' | 'activityId'>) =>
    item.resourceId ?? `${item.trackVersionId}/${item.moduleId}/${item.activityId ?? ''}`;
  if (open.some((item) => key(item) === key(target))) throw conflict('Ce cours est déjà proposé à cet élève.');
  const record: RecommendationRec = { id: newId(), learnerId: learner.id, ...target, recommendedBy: actor.id,
    recommendedByRole: actor.role === 'admin' ? 'admin' : 'teacher', note, createdAt: now(), doneAt: null, dismissedAt: null };
  store.recommendations.push(record);
  return { status: 201, body: recommendationView(record) };
}

function closeRecommendation(actor: UserRec, id: string, field: 'doneAt' | 'dismissedAt') {
  const record = data().recommendations.find((item) => item.id === id);
  if (!record) throw notFound('Proposition introuvable.');
  if (record.learnerId !== actor.id) throw forbidden('Seul l’élève répond à une proposition.');
  if (record.doneAt || record.dismissedAt) throw conflict('Cette proposition est déjà close.');
  record[field] = now();
  return recommendationView(record);
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------------

const ADJUSTMENTS = new RegExp(`^/learning/paths/${UUID}/adjustments$`);
const PATH_PREFIX = `^/learning/paths/${UUID}`;

export const routes: Route[] = [
  // Modifications d'une séance
  ['POST', ADJUSTMENTS, (context) => postAdjustment(context)],
  ['GET', ADJUSTMENTS, ({ actor, params }) => {
    const path = findPath(params[0], actor);
    return { adjustments: data().adjustments.filter((item) => item.pathId === path.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(adjustmentView) };
  }],
  ['POST', new RegExp(`${PATH_PREFIX}/adjustments/${UUID}/cancel$`), (context) => cancelAdjustment(context)],

  // Propositions reprises avec les modifications (avant lecture ou validation, après un nouveau calcul)
  ['GET', new RegExp(`${PATH_PREFIX}/proposal$`), async ({ next }) => { adjustAll(); return next(); }],
  ['POST', new RegExp(`${PATH_PREFIX}/proposal/validate$`), async ({ next }) => { adjustAll(); return next(); }],
  ['PUT', new RegExp(`${PATH_PREFIX}/availability$`), async (context) => {
    await context.next();
    adjustAll();
    return currentProposal(findPath(context.params[0], context.actor), context);
  }],
  ['POST', new RegExp(`${PATH_PREFIX}/resume$`), async (context) => {
    await context.next();
    adjustAll();
    return currentProposal(findPath(context.params[0], context.actor), context);
  }],
  ['POST', new RegExp(`${PATH_PREFIX}/contracts/([1-9][0-9]{0,3})/(accept|reject)$`), async ({ next }) => {
    const result = await next();
    adjustAll();
    return result;
  }],
  ['POST', new RegExp(`${PATH_PREFIX}/advance$`), async (context) => {
    await context.next();
    const path = findPath(context.params[0], context.actor);
    // Le niveau suivant est publié tout de suite par la route de base : on le republie avec les modifications.
    if (active(path.id).length || activeExtras(path.id).length) {
      const proposal = await recompute(path, context);
      if (proposal.validatable) {
        await context.request(`/learning/paths/${path.id}/proposal/validate`, { method: 'POST', body: { number: proposal.number } });
      }
    }
    return decoratePathView(await context.request<PathView>(`/learning/path?learnerId=${path.learnerId}`));
  }],

  // Ajouts au parcours : placement « avant » et ressources ici, le reste à la route de base
  ['POST', new RegExp(`${PATH_PREFIX}/additions$`), async (context) => {
    if (context.body.placement === 'before' || context.body.resourceId !== undefined) return addExtra(context);
    const result = await context.next() as { status: number; body: { addition: Addition } };
    adjustAll();
    const proposal = await currentProposal(findPath(context.params[0], context.actor), context);
    return { status: 201, body: { addition: result.body.addition, proposal } };
  }],
  ['GET', new RegExp(`${PATH_PREFIX}/additions$`), async ({ actor, params, next }) => {
    const base = await next() as Addition[];
    const path = findPath(params[0], actor);
    return [...base, ...data().additions.filter((item) => item.pathId === path.id).map((item) => extraView(path, item))];
  }],
  ['POST', new RegExp(`${PATH_PREFIX}/additions/${UUID}/remove$`), async (context) => {
    const path = findPath(context.params[0], context.actor);
    const extra = data().additions.find((item) => item.id === context.params[1] && item.pathId === path.id && !item.removedAt);
    if (!extra) {
      await context.next();
      adjustAll();
      return { proposal: await currentProposal(path, context) };
    }
    requireEditor(context.actor, path);
    if (extraView(path, extra).status === 'completed') throw conflict('Ce cours est déjà terminé : il reste dans le parcours.');
    Object.assign(extra, { removedAt: now(), removedBy: context.actor.id });
    return { proposal: await recompute(path, context) };
  }],

  // Lectures complétées : séances modifiées, activités ajoutées, notes et ressources
  ['GET', /^\/learning\/path$/, async ({ next }) => { adjustAll(); return decoratePathView(await next() as PathView | null); }],
  ['GET', /^\/learning\/enrollment$/, async ({ next }) => {
    adjustAll();
    const enrollment = await next() as { sessions?: SummaryLike[] } | null;
    decorateSummaries(enrollment?.sessions);
    return enrollment;
  }],
  ['GET', new RegExp(`^/tracking/learners/${ANY}$`), async ({ next }) => {
    adjustAll();
    const sheet = await next() as { enrollment?: { sessions?: SummaryLike[] } | null };
    decorateSummaries(sheet?.enrollment?.sessions);
    return sheet;
  }],
  ['GET', new RegExp(`^/learning/sessions/${ANY}$`), async ({ params, next }) => {
    const detail = await next() as { session: SummaryLike; activities: Json[] };
    const live = liveOf(decodeURIComponent(params[0]));
    if (!live) return detail;
    const { path, session } = live;
    detail.session.modified = liveModified(path, session);
    detail.activities = detail.activities.map((activity) => {
      const item = session.items.find((candidate) => candidate.id === activity.id);
      const note = item ? activeNote(path.id, session.levelCode, item.id) : undefined;
      const extra = item?.additionId ? data().additions.find((candidate) => candidate.id === item.additionId) : undefined;
      const resource = item?.kind === 'resource' ? servedResource(data().resources.find((candidate) => candidate.id === extra?.resourceId)) : null;
      return {
        ...activity, added: Boolean(item?.additionId),
        teacherNote: note ? { text: note.note ?? '', authorName: userById(note.createdBy)?.displayName ?? 'Votre professeur', createdAt: note.createdAt } : null,
        resource,
        ...(item?.kind === 'resource' ? { lesson: null, questions: [], placements: [], transcript: null } : {}),
      };
    });
    return detail;
  }],
  // Comme le service, la séance renvoyée après une progression garde « modifiée » (sinon le badge disparaît à l'ouverture
  // d'une activité).
  ['PUT', new RegExp(`^/learning/sessions/${ANY}/activities/${ANY}/progress$`), async ({ params, next }) => {
    const summary = await next() as SummaryLike;
    const live = liveOf(decodeURIComponent(params[0]));
    if (live) summary.modified = liveModified(live.path, live.session);
    return summary;
  }],

  // Ressources du professeur ; EVO-126 : ressources de l'école (portée, partage, version, copie, historique).
  ...resourceRoutes(),

  // Fichiers des ressources (Médias)
  ['POST', /^\/media\/resource-files$/, ({ actor, body }) => reserveFile(actor, body)],
  ['POST', new RegExp(`^/media/resource-files/${UUID}/finalize$`), ({ actor, params }) => finalizeFile(actor, params[0])],

  // Cours proposés hors planning
  ['POST', /^\/learning\/course-recommendations$/, ({ actor, body }) => recommend(actor, body)],
  ['GET', /^\/learning\/course-recommendations$/, ({ actor, query }) => {
    const learnerId = query.get('learnerId');
    if (actor.role !== 'learner' && !learnerId) throw invalid('Précisez l’élève consulté (learnerId).');
    const learner = learnerId ? readable(actor, learnerId) : actor;
    return { recommendations: data().recommendations.filter((item) => item.learnerId === learner.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(recommendationView) };
  }],
  ['POST', new RegExp(`^/learning/course-recommendations/${UUID}/dismiss$`), ({ actor, params }) => closeRecommendation(actor, params[0], 'dismissedAt')],
  ['POST', new RegExp(`^/learning/course-recommendations/${UUID}/done$`), ({ actor, params }) => closeRecommendation(actor, params[0], 'doneAt')],
];

// ---------------------------------------------------------------------------------------------------------------------
// Données de départ : la bibliothèque de Marie Weber
// ---------------------------------------------------------------------------------------------------------------------

function seed(): SessionsData {
  const created = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const file = (id: string, mimeType: string, size: number, kind: FileRec['seed'], days: number, width: number | null = null, height: number | null = null): FileRec =>
    ({ id, ownerId: IDS.weber, mimeType, size, status: 'available', received: true, sniffed: ALLOWED_TYPES[mimeType].family, width, height,
      createdAt: created(days), expiresAt: created(days), seed: kind });
  const resource = (id: string, kind: ResourceKind, title: string, fields: Partial<ResourceRec>, days: number): ResourceRec => ({
    id, ownerId: IDS.weber, kind, title, instructions: '', url: null, fileId: null, estimatedMinutes: 10, languageId: 'de', levelCode: null,
    createdAt: created(days), updatedAt: created(days), archivedAt: null, ...fields,
  });
  const ids = {
    pdf: 'd6000000-0000-4000-8000-000000000001', image: 'd6000000-0000-4000-8000-000000000002', audio: 'd6000000-0000-4000-8000-000000000003',
    fPdf: 'd6100000-0000-4000-8000-000000000001', fImage: 'd6100000-0000-4000-8000-000000000002', fAudio: 'd6100000-0000-4000-8000-000000000003',
  };
  return {
    adjustments: [], additions: [], recommendations: [], adjusted: {},
    files: [
      file(ids.fPdf, 'application/pdf', 182_400, 'pdf', 12),
      file(ids.fImage, 'image/png', 96_800, 'image', 9, 1600, 1000),
      file(ids.fAudio, 'audio/mpeg', 412_000, 'audio', 6),
    ],
    resources: [
      resource(ids.image, 'image', 'Au marché : les quantités', { fileId: ids.fImage, levelCode: 'A1', estimatedMinutes: 5,
        instructions: 'Observez l’étal et nommez à voix haute chaque produit avec sa quantité : « ein Kilo Äpfel », « eine Flasche Milch », « drei Brötchen ».' }, 9),
      resource(ids.pdf, 'document', 'Fiche : les verbes séparables', { fileId: ids.fPdf, levelCode: 'A2', estimatedMinutes: 10,
        instructions: 'Lisez la fiche, puis soulignez la particule de chaque verbe dans les exemples. Gardez-la sous la main pour l’exercice de la séance.' }, 12),
      resource(ids.audio, 'audio', 'Écoute : se présenter en trente secondes', { fileId: ids.fAudio, levelCode: 'A1', estimatedMinutes: 5,
        instructions: 'Écoutez deux fois. Notez le prénom, la ville et la profession de la personne.' }, 6),
      resource('d6000000-0000-4000-8000-000000000004', 'link', 'Tableau des verbes forts', { url: 'https://www.exemple.fr/allemand/verbes-forts',
        levelCode: 'A2', estimatedMinutes: 15, instructions: 'Repérez les cinq verbes du module et recopiez leur prétérit et leur participe passé.' }, 4),
      resource('d6000000-0000-4000-8000-000000000005', 'instruction', 'Écrire : mon week-end en cinq phrases', { levelCode: 'A1', estimatedMinutes: 15,
        instructions: 'Écrivez cinq phrases au passé composé (Perfekt) sur votre week-end.\n\n- Utilisez au moins deux verbes avec « sein » : « Ich bin … gefahren ».\n- Commencez une phrase par « Am Samstag ».\n- Relisez la place du verbe : il est toujours en deuxième position.' }, 2),
      resource('d6000000-0000-4000-8000-000000000006', 'instruction', 'Ancienne consigne : l’heure', { levelCode: 'A1', estimatedMinutes: 10,
        instructions: 'Dites l’heure de cinq horloges.', archivedAt: created(20) }, 30),
      // EVO-126 : ressource partagée par Sophie Klein avec l'École des Tilleuls, modifiée ensuite par Marie Weber.
      resource('d6000000-0000-4000-8000-000000000007', 'link', 'Podcast : une journée à Berlin', { ownerId: SCHOOL_PEOPLE.klein, schoolId: SCHOOL_ID,
        url: 'https://www.exemple.fr/allemand/podcast-berlin', levelCode: 'B1', estimatedMinutes: 20, version: 2,
        author: { id: SCHOOL_PEOPLE.klein, name: 'Sophie Klein' }, updatedBy: { id: IDS.weber, name: 'Marie Weber' },
        instructions: 'Écoutez l’épisode et notez trois lieux de Berlin avec ce qu’on y fait.' }, 3),
    ],
  };
}

// Contenus intégrés : illustration, son muet et fiche PDF d'une page.

function marketImage(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#eef4ff"/>
<rect x="0" y="380" width="800" height="120" fill="#dfe8f8"/><rect x="90" y="120" width="620" height="40" fill="#1f4fd8"/>
${Array.from({ length: 8 }, (_, index) => `<path d="M${90 + index * 77.5} 160 h77.5 l-10 40 h-57.5z" fill="${index % 2 ? '#ffffff' : '#2f6bff'}"/>`).join('')}
<rect x="120" y="300" width="560" height="90" rx="8" fill="#b9733f"/><rect x="120" y="300" width="560" height="14" fill="#9a5c2f"/>
<rect x="140" y="250" width="150" height="60" rx="6" fill="#d9a066"/>${[160, 195, 230, 265].map((x) => `<circle cx="${x}" cy="252" r="18" fill="#e0453a"/>`).join('')}
<rect x="330" y="200" width="34" height="100" rx="10" fill="#ffffff" stroke="#9fb4d9" stroke-width="4"/><rect x="338" y="180" width="18" height="26" rx="4" fill="#1f4fd8"/>
<rect x="380" y="200" width="34" height="100" rx="10" fill="#ffffff" stroke="#9fb4d9" stroke-width="4"/><rect x="388" y="180" width="18" height="26" rx="4" fill="#1f4fd8"/>
${[470, 530, 590].map((x) => `<ellipse cx="${x}" cy="275" rx="28" ry="20" fill="#e9b25a"/><path d="M${x - 14} 268 q14 -10 28 0" stroke="#c98a2e" stroke-width="4" fill="none"/>`).join('')}
<rect x="560" y="90" width="150" height="44" rx="8" fill="#0b1f4f"/><text x="635" y="120" font-family="Arial, sans-serif" font-size="22" fill="#fff" text-anchor="middle">Markt</text>
<text x="215" y="345" font-family="Arial, sans-serif" font-size="20" fill="#fff" text-anchor="middle">1 kg · 2,50 €</text>
<text x="372" y="345" font-family="Arial, sans-serif" font-size="20" fill="#fff" text-anchor="middle">1 l · 1,20 €</text>
<text x="530" y="345" font-family="Arial, sans-serif" font-size="20" fill="#fff" text-anchor="middle">3 Stück · 1,50 €</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Son WAV muet (8 kHz, 8 bits, mono) : le simulateur ne sert aucun vrai son. */
function silentWav(seconds: number): string {
  const samples = 8000 * seconds;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => { for (let index = 0; index < text.length; index++) bytes[offset + index] = text.charCodeAt(index); };
  write(0, 'RIFF'); view.setUint32(4, 36 + samples, true); write(8, 'WAVE'); write(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); write(36, 'data'); view.setUint32(40, samples, true);
  bytes.fill(128, 44);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 4096) binary += String.fromCharCode(...bytes.subarray(index, index + 4096));
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/** Fiche PDF d'une page (ouverte dans un nouvel onglet : adresse locale du navigateur, une adresse data: y est bloquée). */
function pdfUrl(): string {
  const lines = ['Die trennbaren Verben', 'aufstehen - Ich stehe um 7 Uhr auf.', 'einkaufen - Wir kaufen am Samstag ein.', 'anrufen - Rufst du mich morgen an?'];
  const stream = `BT /F1 26 Tf 72 760 Td (${lines[0]}) Tj /F1 16 Tf ${lines.slice(1).map((line) => `0 -40 Td (${line}) Tj`).join(' ')} ET`;
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  if (typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined' && typeof document !== 'undefined') {
    return URL.createObjectURL(new Blob([body], { type: 'application/pdf' }));
  }
  return `data:application/pdf;base64,${btoa(body)}`;
}

/** Utilisé par les recettes : jour en toutes lettres (« jeudi 17 décembre »). */
export const mockLongDay = longDay;
/** Niveaux connus, pour les contrôles de forme. */
export const mockLevelCodes = levelCodes;
