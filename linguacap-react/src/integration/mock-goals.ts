/*
 * Simulateur de l'objectif « obtenir un certificat » (EVO-021, décision Q7 = B, plan vague 4 §6) — fichier du lot F10,
 * chargé par mock-api.ts (lot S0) ; `next()` rend la main aux routes suivantes (autres modules, puis routes de base).
 *
 * - Équivalences : `format` complété quand le catalogue simulé ne le donne pas (même correspondance que la migration
 *   20261211000400 : Goethe-Institut → goethe, telc → telc, ÖSD → osd, TestDaF-Institut → testdaf).
 * - Estimation, création, objectif du brouillon et contrat acceptent `targetCertificate { name, issuer }` et `examDate` ;
 *   règles et messages de `CertificateRules.java` (400 pour un choix incomplet ou un niveau contradictoire, 409 pour un
 *   certificat absent du catalogue ou d'un niveau non publié, et pour une date visée au-delà de la session).
 * - Objectif rangé par parcours dans l'état du module ; certificat et session copiés dans les termes de chaque contrat ;
 *   un contrat sans `targetCertificate` vise un niveau (le certificat est retiré quand il s'applique).
 * - Planning : deux éléments `mock` (`blanc-certificat-1` juste après le bilan intermédiaire, `blanc-certificat-2` juste
 *   avant l'examen de passage) dans le dernier niveau, quand un sujet de la famille (ou qui la prépare) est publié : sujets
 *   lus sur GET /assessments/mock-exams (module F9), sinon table de repli. Toute proposition calculée par mock-api.ts est
 *   reprise (éléments insérés, créneaux remplis à nouveau) ; un plan validé repris republie les séances du niveau actif.
 * - Élément `mock` terminé par PUT …/progress `{ completed, mockAttemptId }` : tentative vérifiée (même élève, même niveau,
 *   famille visée ou qui la prépare, remise).
 * - Réponses complétées : `targetCertificate` et `examDate` du parcours (et des contrats en attente), `mockFamily` des
 *   activités `mock`.
 * - Données de départ : Awa Diallo vise « telc Deutsch A2 », session trois semaines après sa date visée. Nora n'a aucun
 *   certificat (les recettes des équivalences lisent sa ligne de niveau).
 */
import type {
  ContractTerms, Day, Difficulty, DifficultyBand, Estimate, LevelCode, LevelSpan, PathProposal, PathView, PlanItem, PlannedSession, TargetCertificate,
} from './v2';
import { difficultyCodes, difficultyLabels, difficultyThresholds } from './v2';
import {
  addDays, conflict, extensionState, HttpError, IDS, invalid, isReferent, newId, notFound, state, today, userById, UUID,
  type Context, type Json, type PathRec, type Route, type UserRec,
} from './mock-api';

// ---------------------------------------------------------------------------------------------------------------------
// Règles (reprises de CertificateRules.java)
// ---------------------------------------------------------------------------------------------------------------------

const MIDTERM = 'bilan-intermediaire';
const FINAL = 'examen-blanc';
const FIRST_MOCK = 'blanc-certificat-1';
const SECOND_MOCK = 'blanc-certificat-2';
const MOCK_IDS = [FIRST_MOCK, SECOND_MOCK];
const EXAM_DATE_MARGIN_DAYS = 14;
const MAX_EXAM_DAYS = 1095;
const MAX_TEXT = 80;
const FAMILY = /^[a-z]{2,20}$/;
const FAMILY_LABELS: Record<string, string> = { goethe: 'Goethe', telc: 'telc', osd: 'ÖSD', testdaf: 'TestDaF', linguacap: 'LinguaKarl' };
const ISSUER_FORMATS: Record<string, string> = { 'Goethe-Institut': 'goethe', telc: 'telc', 'ÖSD': 'osd', 'TestDaF-Institut': 'testdaf' };
/** Repli sans le module des examens blancs : familles publiées et minutes écrites du sujet le plus long, par niveau. */
const FALLBACK_FAMILIES = ['goethe', 'telc', 'osd'];
const FALLBACK_MINUTES: Record<string, number> = { A1: 65, A2: 90, B1: 165, B2: 180 };

const pad = (value: number) => String(value).padStart(2, '0');
const parseDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const isoDate = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isoDate(parseDate(value)) === value;
const daysBetween = (from: string, to: string) => Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
const weekdayOf = (iso: string) => ((parseDate(iso).getDay() + 6) % 7) + 1;
const mondayOf = (iso: string) => addDays(iso, 1 - weekdayOf(iso));
const roundUp5 = (minutes: number) => Math.ceil(minutes / 5) * 5;
function at(iso: string, hour: number) {
  const date = parseDate(iso);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}
const frenchDate = (iso: string) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(parseDate(iso));
const clean = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');
const same = (left: unknown, right: unknown) => clean(left).toLowerCase() === clean(right).toLowerCase();
const progressKey = (level: string, itemId: string) => `${level}:${itemId}`;
const itemDone = (path: PathRec, level: string, itemId: string) => path.progress[progressKey(level, itemId)]?.status === 'completed';

/** « 1er examen blanc au format telc B1 », « 2e examen blanc au format Goethe A2 ». */
export const mockTitle = (id: string, family: string, levelCode: string) =>
  `${id === FIRST_MOCK ? '1er' : '2e'} examen blanc au format ${FAMILY_LABELS[family] ?? family} ${levelCode}`;

// ---------------------------------------------------------------------------------------------------------------------
// État du module
// ---------------------------------------------------------------------------------------------------------------------

interface GoalRec { certificate: TargetCertificate | null; examDate: string | null }
interface GoalsData { goals: Record<string, GoalRec> }
const data = () => extensionState<GoalsData>('goals', seed);
const goalOf = (path: PathRec): GoalRec => data().goals[path.id] ?? { certificate: null, examDate: null };
function setGoal(path: PathRec, certificate: TargetCertificate | null, examDate: string | null) {
  if (!certificate) delete data().goals[path.id];
  else data().goals[path.id] = { certificate: { ...certificate }, examDate: examDate ?? null };
}
const pathById = (id: unknown) => (typeof id === 'string' ? state().paths.find((path) => path.id === id) : undefined);
function liveOf(sessionId: string) {
  for (const path of state().paths) if (path.liveSessions.some((session) => session.id === sessionId)) return path;
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Catalogue : équivalences et choix du certificat
// ---------------------------------------------------------------------------------------------------------------------

interface CatalogueCertificate { name: string; issuer: string; format?: string | null; coverage?: string }
interface CatalogueLevel { code: string; published?: boolean; certificates?: CatalogueCertificate[] }
interface CatalogueLanguage { id: string; levels?: CatalogueLevel[] }

/** Format d'une équivalence : celui du catalogue, sinon d'après l'organisme. */
const formatOf = (entry: CatalogueCertificate) => (typeof entry.format === 'string' && FAMILY.test(entry.format) ? entry.format : ISSUER_FORMATS[clean(entry.issuer)] ?? null);
function withFormats<T>(languages: T): T {
  if (!Array.isArray(languages)) return languages;
  for (const language of languages as CatalogueLanguage[]) {
    for (const level of language.levels ?? []) {
      for (const entry of level.certificates ?? []) {
        const format = formatOf(entry);
        if (format && !entry.format) entry.format = format;
      }
    }
  }
  return languages;
}

async function catalogue(context: Context, languageId: string): Promise<CatalogueLanguage | null> {
  const languages = withFormats(await context.request<CatalogueLanguage[]>('/languages').catch(() => [] as CatalogueLanguage[]));
  return languages.find((language) => language.id === languageId) ?? null;
}

/** Certificat choisi parmi les équivalences (même intitulé, même organisme), ou celui déjà retenu ; null sans choix. */
async function resolveCertificate(context: Context, languageId: string, choice: unknown, current: TargetCertificate | null): Promise<TargetCertificate | null> {
  if (choice === undefined || choice === null) return null;
  const picked = typeof choice === 'object' && !Array.isArray(choice) ? choice as Record<string, unknown> : {};
  const name = clean(picked.name);
  const issuer = clean(picked.issuer);
  if (name.length < 2 || name.length > MAX_TEXT || issuer.length < 2 || issuer.length > MAX_TEXT) {
    throw invalid('Choisissez le certificat visé (intitulé et organisme).');
  }
  if (current && same(name, current.name) && same(issuer, current.issuer)) return current;
  const language = await catalogue(context, languageId);
  for (const level of language?.levels ?? []) {
    const entry = (level.certificates ?? []).find((candidate) => same(name, candidate.name) && same(issuer, candidate.issuer));
    if (!entry) continue;
    if (!level.published) throw conflict('Ce certificat correspond à un niveau qui n’est pas encore proposé.');
    return { name: entry.name, issuer: entry.issuer, format: formatOf(entry), levelCode: level.code as LevelCode };
  }
  throw conflict('Ce certificat n’est pas proposé pour cette langue : choisissez-en un dans la liste.');
}

/** Niveau visé d'une demande avec certificat : celui du certificat (400 si un autre est demandé). */
function applyLevel(body: Json, certificate: TargetCertificate | null) {
  if (!certificate) return;
  if (body.targetLevel !== undefined && body.targetLevel !== null && body.targetLevel !== certificate.levelCode) {
    throw invalid(`Le certificat choisi fixe le niveau visé à ${certificate.levelCode}.`);
  }
  body.targetLevel = certificate.levelCode;
}

/** Date de session : facultative, avec un certificat, à venir dans les trois ans ; la date visée ne la dépasse jamais. */
function checkExamDate(value: unknown, certificate: TargetCertificate | null, target: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (!certificate) throw invalid('La date de session accompagne un certificat visé.');
  if (!isDate(value)) throw invalid('Date de session invalide (AAAA-MM-JJ).');
  if (value <= today() || value > addDays(today(), MAX_EXAM_DAYS)) throw invalid('La date de session doit être à venir, dans les trois ans.');
  if (isDate(target) && target > value) throw conflict(`Votre objectif doit tomber avant la session du ${frenchDate(value)}.`);
  return value;
}

function examDateWarning(target: string | null | undefined, examDate: string | null): string | null {
  if (!target || !examDate) return null;
  const margin = daysBetween(target, examDate);
  if (margin >= EXAM_DATE_MARGIN_DAYS) return null;
  const when = margin <= 0 ? 'le jour même de la session' : margin === 1 ? 'la veille de la session' : `${margin} jours avant la session`;
  return `Votre objectif tombe ${when} du ${frenchDate(examDate)} : gardez au moins deux semaines pour réviser.`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Examens blancs publiés au format (offre)
// ---------------------------------------------------------------------------------------------------------------------

interface Offer { family: string; minutes: number; families: string[]; exact: boolean }
interface MockListing { formats?: { family?: string; subjects?: { source?: string; totalMinutes?: number; writtenMinutes?: number; format?: { family?: string; prepares?: string[] } }[] }[] }
/** Offres par niveau et famille : promesse partagée, la lecture en cours servant aussi aux demandes concurrentes. */
const offers = new Map<string, Promise<Offer | null>>();
/**
 * Garde de réentrance : plans repris (`ensureAll`) ou offre lue en cours. La liste des examens blancs lit à son tour
 * `/learning/practice`, que `around` enveloppe : une requête `/learning/…` imbriquée pendant ce temps passe sans reprendre
 * les plans, ce qui coupe tout cycle (liste → espace exercices → plans → liste…) quel que soit le module qui sert la liste.
 */
let busy = 0;
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  busy += 1;
  try { return await work(); } finally { busy -= 1; }
}

function offerFromListing(listing: MockListing, family: string): Offer | null {
  let exact = 0;
  let preparedMock = 0;
  let preparedModel = 0;
  const families = new Set([family]);
  for (const subject of (listing.formats ?? []).flatMap((group) => group.subjects ?? [])) {
    const minutes = (subject.writtenMinutes ?? 0) > 0 ? subject.writtenMinutes as number : Math.max(0, subject.totalMinutes ?? 0);
    const subjectFamily = subject.format?.family ?? '';
    if (subjectFamily === family) { exact = Math.max(exact, minutes); continue; }
    if (!(subject.format?.prepares ?? []).includes(family)) continue;
    if (FAMILY.test(subjectFamily)) families.add(subjectFamily);
    if (subject.source === 'model') preparedModel = Math.max(preparedModel, minutes); else preparedMock = Math.max(preparedMock, minutes);
  }
  const minutes = exact || preparedMock || preparedModel;
  return minutes > 0 ? { family, minutes: Math.min(600, minutes), families: [...families], exact: exact > 0 } : null;
}

/** Offre d'une famille au niveau : sujets publiés (module des examens blancs), sinon table de repli. */
async function offerFor(context: Context, path: PathRec | null, levelCode: string, family: string | null): Promise<Offer | null> {
  if (!family || !FAMILY.test(family)) return null;
  const key = `${levelCode}:${family}`;
  const known = offers.get(key);
  if (known) return known;
  const fallback = FALLBACK_FAMILIES.includes(family) && FALLBACK_MINUTES[levelCode]
    ? { family, minutes: FALLBACK_MINUTES[levelCode], families: [family], exact: true } : null;
  const learner = path && context.actor?.id !== path.learnerId ? `&learnerId=${encodeURIComponent(path.learnerId)}` : '';
  const lookup = guarded(async () => {
    try {
      const listing = await context.request<MockListing>(`/assessments/mock-exams?level=${encodeURIComponent(levelCode)}${learner}`);
      return listing && Array.isArray(listing.formats) ? offerFromListing(listing, family) : fallback;
    } catch (error) {
      // Module des examens blancs absent : table de repli, gardée ; autre refus (droits) : repli pour cette fois.
      if (!(error instanceof HttpError && error.status === 404 && /Route non simulée/.test(error.message))) offers.delete(key);
      return fallback;
    }
  });
  offers.set(key, lookup);
  return lookup;
}

// ---------------------------------------------------------------------------------------------------------------------
// Planning : éléments insérés et créneaux remplis à nouveau (règles de Planner.fill, comme mock-sessions.ts)
// ---------------------------------------------------------------------------------------------------------------------

const isMockItem = (item: PlanItem) => item.kind === 'mock' && MOCK_IDS.includes(item.id);

function withMocks(path: PathRec, items: PlanItem[], certificate: TargetCertificate | null, offer: Offer | null): PlanItem[] {
  const result = items.filter((item) => !isMockItem(item));
  const level = certificate?.levelCode;
  if (!certificate || !offer || !level || level !== path.targetLevel) return result;
  const make = (id: string): PlanItem => ({ id, kind: 'mock', title: mockTitle(id, offer.family, level), minutes: offer.minutes, moduleId: null,
    levelCode: level, sourceVersionId: null, sourceActivityId: null, additionId: null, mockFamily: offer.family });
  const final = result.findIndex((item) => item.levelCode === level && item.id === FINAL);
  // Examen de passage déjà fait : plus d'examen blanc à prévoir dans ce niveau.
  if (final < 0) return result;
  if (!itemDone(path, level, SECOND_MOCK)) result.splice(final, 0, make(SECOND_MOCK));
  if (!itemDone(path, level, FIRST_MOCK)) {
    const midterm = result.findIndex((item) => item.levelCode === level && item.id === MIDTERM);
    result.splice(midterm >= 0 ? midterm + 1 : result.findIndex((item) => item.levelCode === level), 0, make(FIRST_MOCK));
  }
  return result;
}

/** Exceptions de jour posées par le professeur (module des séances), lues sans les modifier. */
function dayExceptions(path: PathRec, from: string) {
  const sessions = state().extensions?.sessions as { adjustments?: { pathId: string; kind: string; date: string | null; sessions: number | null; minutes: number | null; cancelledAt: string | null }[] } | undefined;
  return new Map((sessions?.adjustments ?? []).filter((item) => item.pathId === path.id && !item.cancelledAt && item.kind === 'day' && item.date && item.date >= from)
    .map((item) => [item.date as string, { sessions: item.sessions ?? 0, minutes: item.minutes ?? 30 }]));
}

interface Fill { sessions: PlannedSession[]; overflow: PlanItem[]; capacity: number; required: number; weeks: PathProposal['weeks'] }
function fill(from: string, target: string, availability: readonly Day[], items: readonly PlanItem[], titles: Map<string, string>,
  exceptions: Map<string, { sessions: number; minutes: number }>): Fill {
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
        moduleId: first.moduleId ?? first.id, title: (first.moduleId && titles.get(first.moduleId)) || first.title,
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

type MarkedPlan = PathProposal & { mockGoal?: string };
const itemIds = (plan: PathProposal | null, level: string) =>
  (plan?.sessions ?? []).filter((session) => session.levelCode === level).flatMap((session) => session.items.map((item) => item.id)).join(',');

/** Reprend un plan (proposition ou plan validé) avec les éléments `mock` de l'objectif ; vrai s'il a changé. */
function adjustPlan(path: PathRec, plan: MarkedPlan, certificate: TargetCertificate | null, offer: Offer | null): boolean {
  const signature = certificate && offer ? `${offer.family}:${certificate.levelCode}:${offer.minutes}:${path.targetLevel}` : 'none';
  if (plan.mockGoal === signature) return false;
  const hadMocks = [...plan.sessions.flatMap((session) => session.items), ...plan.overflow].some(isMockItem);
  plan.mockGoal = signature;
  if (signature === 'none' && !hadMocks) return false;
  const titles = new Map<string, string>();
  for (const session of plan.sessions) if (session.moduleId && !titles.has(session.moduleId)) titles.set(session.moduleId, session.title);
  const items = withMocks(path, [...plan.sessions.flatMap((session) => session.items), ...plan.overflow], certificate, offer);
  const result = fill(plan.startDate, plan.targetDate, plan.availability, items, titles, dayExceptions(path, plan.startDate));
  const spans = new Map<LevelCode, LevelSpan>(plan.levels.map((span) => [span.levelCode, { ...span, firstDate: null, lastDate: null, minutes: 0, sessionCount: 0 }]));
  for (const session of result.sessions) {
    const span = session.levelCode ? spans.get(session.levelCode) : undefined;
    if (!span) continue;
    span.firstDate ??= session.date;
    span.lastDate = session.date;
    span.minutes += session.minutes;
    span.sessionCount += 1;
  }
  const load = result.capacity ? Math.round((result.required * 100) / result.capacity) : 999;
  Object.assign(plan, {
    sessions: result.sessions, overflow: result.overflow, overflowCount: result.overflow.length, capacityMinutes: result.capacity,
    requiredMinutes: result.required, weeks: result.weeks, levels: [...spans.values()],
    feasibility: { code: load <= 85 ? 'comfortable' : load <= 100 ? 'tight' : 'insufficient', loadPercent: load },
    difficulty: difficultyOf(result.required, plan.startDate, plan.targetDate),
    suggestions: result.overflow.length ? plan.suggestions : [],
  } satisfies Partial<PathProposal>);
  return true;
}

/** Séances du niveau actif tirées à nouveau du plan validé (les séances terminées restent), comme `materialize`. */
function rematerialize(path: PathRec) {
  const step = path.steps.find((item) => item.status === 'active');
  const plan = path.validatedPlan;
  if (!step || !plan || !step.enrollmentId) return;
  const enrollmentId = step.enrollmentId;
  path.liveSessions = [
    ...path.liveSessions.filter((session) => session.levelCode !== step.levelCode || session.completedAt),
    ...plan.sessions.filter((session) => session.levelCode === step.levelCode).map((planned) => ({
      id: newId(), enrollmentId, stepPosition: step.position, levelCode: step.levelCode, date: planned.date, slot: planned.slot,
      dueAt: planned.dueAt, moduleId: planned.moduleId, title: planned.title, items: planned.items, completedAt: null,
    })),
  ];
}

/** Parcours que le compte peut lire : le sien, ceux de ses élèves (professeur référent), tous (administration). */
function visiblePaths(actor: UserRec | undefined) {
  if (!actor) return [];
  return state().paths.filter((path) => {
    if (path.learnerId === actor.id) return true;
    const learner = userById(path.learnerId);
    return Boolean(learner && isReferent(actor, learner));
  });
}

/** Reprend les plans des parcours visibles ; renvoie les parcours modifiés. */
function ensureAll(context: Context): Promise<Set<string>> {
  return guarded(() => ensurePaths(context));
}

async function ensurePaths(context: Context): Promise<Set<string>> {
  const changed = new Set<string>();
  for (const path of visiblePaths(context.actor)) {
    if (path.status !== 'draft' && path.status !== 'active') continue;
    const { certificate } = goalOf(path);
    const plans = [path.proposal, path.validatedPlan].filter(Boolean) as MarkedPlan[];
    // Parcours sans objectif « certificat » dont les plans sont déjà vus : rien à faire.
    if (!certificate && plans.every((plan) => plan.mockGoal === 'none')) continue;
    const offer = certificate ? await offerFor(context, path, certificate.levelCode, certificate.format) : null;
    if (path.proposal && path.proposal.status === 'proposed' && adjustPlan(path, path.proposal, certificate, offer)) changed.add(path.id);
    const validated = path.validatedPlan as MarkedPlan | null;
    if (validated && validated !== path.proposal) {
      const step = path.steps.find((item) => item.status === 'active');
      const before = step ? itemIds(validated, step.levelCode) : '';
      if (adjustPlan(path, validated, certificate, offer)) {
        changed.add(path.id);
        if (step && path.status === 'active' && itemIds(validated, step.levelCode) !== before) rematerialize(path);
      }
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------------------------------------------------
// Estimation : examens blancs ajoutés au dernier niveau
// ---------------------------------------------------------------------------------------------------------------------

function withMockEstimate(estimate: Estimate, path: PathRec | undefined, offer: Offer | null, examDate: string | null): Estimate {
  const level = estimate.targetLevel;
  const mockItems = offer ? MOCK_IDS.filter((id) => !path || !itemDone(path, level, id)).map(() => ({ family: offer.family, minutes: offer.minutes })) : [];
  const extra = mockItems.reduce((sum, item) => sum + item.minutes, 0);
  const result: Estimate = { ...estimate, mockItems, examDateWarning: examDateWarning(estimate.targetDate, examDate) };
  if (!extra) return result;
  const requiredMinutes = estimate.requiredMinutes + extra;
  const difficulty = difficultyOf(requiredMinutes, estimate.startDate, estimate.targetDate);
  const weekly = difficulty.requiredWeeklyMinutes;
  const bands: DifficultyBand[] = difficultyCodes.map((code) => {
    const max = difficultyThresholds[code];
    const minWeeks = max ? Math.max(1, Math.ceil(requiredMinutes / max)) : null;
    return { code, label: difficultyLabels[code], maxWeeklyMinutes: max, minWeeks, earliestTargetDate: minWeeks ? addDays(estimate.startDate, minWeeks * 7) : null };
  });
  let perDay = Math.max(15, roundUp5(Math.ceil((weekly * 1.15) / 5)));
  let weekdays = [1, 2, 3, 4, 5];
  if (perDay > 240) { weekdays = [1, 2, 3, 4, 5, 6, 7]; perDay = Math.max(15, roundUp5(Math.ceil((weekly * 1.15) / 7))); }
  const sessions = perDay > 60 ? 2 : 1;
  const minutes = Math.min(240, Math.max(10, roundUp5(Math.ceil(perDay / sessions))));
  return {
    ...result, requiredMinutes, difficulty, bands, requiredWeeklyMinutes: weekly,
    requiredDailyMinutes: { fiveDays: Math.ceil(weekly / 5), sevenDays: Math.ceil(weekly / 7) },
    levels: estimate.levels.map((item) => (item.levelCode === level ? { ...item, plannedMinutes: item.plannedMinutes + extra } : item)),
    minTargetDate: bands.find((band) => band.code === 'very_intensive')?.earliestTargetDate ?? estimate.minTargetDate,
    suggestedAvailability: weekdays.map((weekday) => ({ weekday, sessions, minutes })),
  };
}

/** Champs du certificat d'une demande d'objectif : certificat résolu, niveau imposé, date de session vérifiée. */
async function goalOfRequest(context: Context, languageId: string, current: TargetCertificate | null) {
  const certificate = await resolveCertificate(context, languageId, context.body.targetCertificate, current);
  applyLevel(context.body, certificate);
  const examDate = checkExamDate(context.body.examDate, certificate, context.body.targetDate);
  return { certificate, examDate };
}

/** Brouillon sans jours confirmés : jours proposés recalculés avec les examens blancs, pour que le planning tienne. */
async function fitDraft(context: Context, path: PathRec) {
  const { certificate, examDate } = goalOf(path);
  if (path.status !== 'draft' || path.availabilityConfirmed || !certificate) return;
  const offer = await offerFor(context, path, certificate.levelCode, certificate.format);
  if (!offer) return;
  const estimate = await context.request<Estimate>('/learning/paths/estimate', { method: 'POST', body: {
    pathId: path.id, startLevel: path.startLevel, targetLevel: path.targetLevel, startDate: path.startDate, targetDate: path.targetDate,
    targetCertificate: { name: certificate.name, issuer: certificate.issuer }, examDate } });
  path.availability = estimate.suggestedAvailability;
  path.weeklyMinutes = estimate.requiredWeeklyMinutes;
  if (path.proposal) {
    path.proposal.availability = estimate.suggestedAvailability;
    delete (path.proposal as MarkedPlan).mockGoal;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Réponses complétées
// ---------------------------------------------------------------------------------------------------------------------

/** Certificat servi : copie, `retired` quand le catalogue ne propose plus l'entrée. */
function certificateView(certificate: TargetCertificate | null, offered: CatalogueLanguage | null): TargetCertificate | null {
  if (!certificate) return null;
  const listed = (offered?.levels ?? []).some((level) => (level.certificates ?? []).some((entry) => same(entry.name, certificate.name) && same(entry.issuer, certificate.issuer)));
  return { ...certificate, ...(offered && !listed ? { retired: true } : {}) };
}

function familyOf(path: PathRec, itemId: string): string | null {
  for (const session of path.liveSessions) {
    const found = session.items.find((item) => item.id === itemId && item.kind === 'mock');
    if (found?.mockFamily) return found.mockFamily;
  }
  for (const plan of [path.validatedPlan, path.proposal]) {
    const found = plan?.sessions.flatMap((session) => session.items).find((item) => item.id === itemId && item.kind === 'mock');
    if (found?.mockFamily) return found.mockFamily;
  }
  return goalOf(path).certificate?.format ?? null;
}

const isPathView = (value: Record<string, unknown>) => typeof value.id === 'string' && Array.isArray(value.steps) && typeof value.permissions === 'object';
const isProposal = (value: Record<string, unknown>) => typeof value.pathId === 'string' && Array.isArray(value.sessions) && Array.isArray(value.overflow);

/** Parcours d'une réponse : objet d'un parcours, `pathId`, séance publiée, sinon celui hérité du parent. */
function walk(value: unknown, context: PathRec | undefined, offered: CatalogueLanguage | null) {
  if (Array.isArray(value)) { for (const item of value) walk(item, context, offered); return; }
  if (!value || typeof value !== 'object') return;
  const object = value as Record<string, unknown>;
  let path = context;
  if (isPathView(object)) {
    path = pathById(object.id) ?? path;
    if (path && object.id === path.id && object.targetCertificate === undefined) {
      const goal = goalOf(path);
      object.targetCertificate = certificateView(goal.certificate, offered);
      object.examDate = goal.certificate ? goal.examDate : null;
    }
  } else if (typeof object.pathId === 'string') {
    path = pathById(object.pathId) ?? path;
    const summary = object.path as Record<string, unknown> | undefined;
    if (path && summary && typeof summary === 'object' && 'targetLevel' in summary && summary.targetCertificate === undefined) {
      const goal = goalOf(path);
      summary.targetCertificate = certificateView(goal.certificate, offered);
      summary.examDate = goal.certificate ? goal.examDate : null;
    }
  } else if (typeof object.id === 'string' && object.kind === undefined) {
    path = liveOf(object.id) ?? path;
  } else if (object.session && typeof object.session === 'object' && typeof (object.session as Record<string, unknown>).id === 'string') {
    // Détail d'une séance (`{ session, activities }`) : le parcours vient de la séance, voisine des activités.
    path = liveOf((object.session as Record<string, unknown>).id as string) ?? path;
  }
  if (object.kind === 'mock' && typeof object.id === 'string' && object.mockFamily === undefined) {
    object.mockFamily = path ? familyOf(path, object.id) : null;
  }
  for (const [key, child] of Object.entries(object)) {
    // Termes d'un contrat : complétés à l'écriture (copie du contrat), jamais ici.
    if (key === 'terms' || key === 'targetCertificate') continue;
    if (child && typeof child === 'object') walk(child, path, offered);
  }
}

async function decorate(context: Context, result: unknown, changed: Set<string>): Promise<unknown> {
  let value = result;
  // Réponse calculée avant la reprise du plan : relue pour servir les séances à jour.
  if (changed.size) value = await refreshed(context, value, changed);
  const offered = Object.keys(data().goals).length ? await catalogue(context, 'de') : null;
  walk(value, undefined, offered);
  return value;
}

async function refreshed(context: Context, value: unknown, changed: Set<string>): Promise<unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const object = value as Record<string, unknown>;
  if ('status' in object && 'body' in object && Object.keys(object).length === 2) {
    return { status: object.status, body: await refreshed(context, object.body, changed) };
  }
  if (isPathView(object) && changed.has(object.id as string)) {
    const path = pathById(object.id);
    if (path) {
      const view = await context.request<PathView | null>(`/learning/path?learnerId=${encodeURIComponent(path.learnerId)}`).catch(() => null);
      if (view?.id === path.id) return view;
    }
  }
  if (isProposal(object) && changed.has(object.pathId as string)) {
    return context.request(`/learning/paths/${object.pathId as string}/proposal`).catch(() => value);
  }
  if (object.proposal && typeof object.proposal === 'object') {
    return { ...object, proposal: await refreshed(context, object.proposal, changed) };
  }
  return value;
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------------

const PATH = `^/learning/paths/${UUID}`;

/** Toute route d'Apprentissage et de Suivi : plans repris avant et après, réponse complétée. */
async function around(context: Context) {
  // Requête imbriquée pendant une reprise des plans ou une lecture d'offre : servie telle quelle (voir `busy`).
  if (busy > 0) return decorate(context, await context.next(), new Set());
  await ensureAll(context);
  const result = await context.next();
  const changed = await ensureAll(context);
  return decorate(context, result, changed);
}

async function estimateRoute(context: Context) {
  const { actor, body } = context;
  const path = pathById(body.pathId);
  const languageId = path?.languageId ?? (typeof body.learnerId === 'string' ? userById(body.learnerId)?.languageId : actor.languageId) ?? 'de';
  const { certificate, examDate } = await goalOfRequest(context, languageId, path ? goalOf(path).certificate : null);
  const estimate = await context.next() as Estimate;
  const offer = certificate ? await offerFor(context, path ?? null, certificate.levelCode, certificate.format) : null;
  return withMockEstimate(estimate, path, offer, examDate);
}

async function createRoute(context: Context) {
  const { certificate, examDate } = await goalOfRequest(context, context.actor.languageId ?? 'de', null);
  const result = await context.next() as { status: number; body: PathView };
  const path = pathById(result?.body?.id);
  if (!path) return result;
  setGoal(path, certificate, examDate);
  await fitDraft(context, path);
  await ensureAll(context);
  return { status: result.status, body: await context.request<PathView>(`/learning/path?learnerId=${encodeURIComponent(path.learnerId)}`) };
}

async function objectiveRoute(context: Context) {
  const path = pathById(context.params[0]);
  if (!path) return context.next();
  const { certificate, examDate } = await goalOfRequest(context, path.languageId, goalOf(path).certificate);
  await context.next();
  setGoal(path, certificate, examDate);
  await fitDraft(context, path);
  await ensureAll(context);
  return context.request<PathView>(`/learning/path?learnerId=${encodeURIComponent(path.learnerId)}`);
}

async function contractRoute(context: Context) {
  const path = pathById(context.params[0]);
  if (!path) return context.next();
  const { certificate, examDate } = await goalOfRequest(context, path.languageId, goalOf(path).certificate);
  const engagedBefore = path.contracts.some((contract) => contract.status === 'accepted' || contract.status === 'superseded');
  const known = new Set(path.contracts.map((contract) => contract.number));
  const result = await context.next();
  const created = path.contracts.find((contract) => !known.has(contract.number));
  if (created) {
    Object.assign(created.terms, { targetCertificate: certificate, examDate } satisfies Partial<ContractTerms>);
    if (created.status === 'accepted' || (created.proposedBy === 'learner' && !engagedBefore)) setGoal(path, certificate, examDate);
  }
  return result;
}

async function decideRoute(context: Context) {
  const path = pathById(context.params[0]);
  const result = await context.next();
  const contract = path?.contracts.find((item) => item.number === Number(context.params[1]));
  // Un contrat accepté fixe l'objectif ; des termes antérieurs à ce module (sans la clé) le laissent tel quel.
  if (path && contract && context.params[2] === 'accept' && contract.status === 'accepted' && 'targetCertificate' in contract.terms) {
    setGoal(path, contract.terms.targetCertificate ?? null, contract.terms.examDate ?? null);
  }
  return result;
}

async function validateRoute(context: Context) {
  const path = pathById(context.params[0]);
  const known = new Set(path?.contracts.map((contract) => contract.number) ?? []);
  const result = await context.next();
  if (path) {
    const goal = goalOf(path);
    for (const contract of path.contracts.filter((item) => !known.has(item.number))) {
      Object.assign(contract.terms, { targetCertificate: goal.certificate, examDate: goal.certificate ? goal.examDate : null } satisfies Partial<ContractTerms>);
    }
  }
  return result;
}

interface MockAttemptCheck { learnerId?: string; levelCode?: string; status?: string; format?: { family?: string } }
async function progressRoute(context: Context) {
  const sessionId = decodeURIComponent(context.params[0]);
  const path = liveOf(sessionId);
  const session = path?.liveSessions.find((item) => item.id === sessionId);
  const item = session?.items.find((candidate) => candidate.id === context.params[1]);
  if (!path || !session || !item || item.kind !== 'mock' || !context.body.completed) return context.next();
  if (context.actor.id !== path.learnerId) return context.next();
  const attemptId = context.body.mockAttemptId;
  const family = item.mockFamily ?? goalOf(path).certificate?.format ?? '';
  const label = `${FAMILY_LABELS[family] ?? family} ${session.levelCode}`;
  if (typeof attemptId !== 'string' || !attemptId) throw conflict(`Passez et remettez un examen blanc au format ${label} pour terminer cet élément.`);
  const attempt = await context.request<MockAttemptCheck>(`/assessments/mock-exams/${encodeURIComponent(attemptId)}`).catch(() => {
    throw notFound('Examen blanc introuvable.');
  });
  const offer = await offerFor(context, path, session.levelCode, family);
  const families = offer?.families ?? [family];
  const valid = attempt.learnerId === path.learnerId && attempt.levelCode?.toUpperCase() === session.levelCode
    && families.includes(attempt.format?.family ?? '') && (attempt.status === 'submitted' || attempt.status === 'graded');
  if (!valid) throw conflict(`Cet examen blanc ne vaut pas pour cet élément : remettez un examen blanc au format ${label}.`);
  context.body.attemptId = attemptId;
  return context.next();
}

export const routes: Route[] = [
  // Équivalences : format complété (sans effet si le catalogue simulé le donne déjà).
  ['GET', /^\/languages$/, async ({ next }) => withFormats(await next())],
  ['GET', /^\/public\/languages$/, async ({ next }) => withFormats(await next())],

  // Toute route d'Apprentissage et de Suivi : plans repris, réponses complétées (en premier : passe aussi par les suivantes).
  ...(['GET', 'POST', 'PUT', 'DELETE'] as const).map((method): Route => [method, /^\/(learning|tracking)\//, around]),

  ['POST', /^\/learning\/paths\/estimate$/, estimateRoute],
  ['POST', /^\/learning\/paths$/, createRoute],
  ['PUT', new RegExp(`${PATH}/objective$`), objectiveRoute],
  ['POST', new RegExp(`${PATH}/contracts$`), contractRoute],
  ['POST', new RegExp(`${PATH}/contracts/([1-9][0-9]{0,3})/(accept|reject)$`), decideRoute],
  ['POST', new RegExp(`${PATH}/proposal/validate$`), validateRoute],
  ['PUT', /^\/learning\/sessions\/([^/]+)\/activities\/([a-z0-9][a-z0-9-]{0,79})\/progress$/, progressRoute],
];

// ---------------------------------------------------------------------------------------------------------------------
// Données de départ
// ---------------------------------------------------------------------------------------------------------------------

/** Awa Diallo vise « telc Deutsch A2 » (session trois semaines après sa date visée), comme son contrat en vigueur. */
function seed(): GoalsData {
  const goals: Record<string, GoalRec> = {};
  const awa = state().paths.find((path) => path.learnerId === IDS.awa && (path.status === 'active' || path.status === 'draft'));
  if (awa) {
    const certificate: TargetCertificate = { name: 'telc Deutsch A2', issuer: 'telc', format: 'telc', levelCode: 'A2' };
    const examDate = addDays(awa.targetDate, 21);
    goals[awa.id] = { certificate, examDate };
    const contract = awa.contracts.find((item) => item.status === 'accepted');
    if (contract) Object.assign(contract.terms, { targetCertificate: certificate, examDate });
  }
  return { goals };
}
