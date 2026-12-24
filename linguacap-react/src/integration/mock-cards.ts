/*
 * Simulateur · cartes de révision (EVO-047, formes de cards.ts) — fichier du lot F3, branché par mock-api.ts (routes
 * d'extension, chargées à la première requête).
 *
 * - Jeu de chaque élève : entrées du lexique des modules commencés (activité de séance commencée, exercice remis dans la
 *   bibliothèque ; lexiques lus par la route du simulateur, sons segmentés compris) et mots du carnet qui ont une note ;
 *   un mot du carnet identique à une entrée de lexique s'y rattache. Faces : sens, rappel (si l'élève l'a choisi), genre
 *   (noms avec article), prononciation (entrées avec un son). Le jeu se complète à chaque lecture ; un mot retiré du carnet
 *   met ses cartes de côté (« retiré »).
 * - Répétition espacée de cards.ts (`scheduleCard`, la même que l'aperçu des boutons) avec la dispersion déterministe de
 *   ±5 % ; échéances en jours du pilote (minuit à Paris), étapes à la minute. Plafonds du jour (nouvelles cartes,
 *   révisions), 600 révisions par jour, `clientId` idempotent, deux faces d'un même mot jamais nouvelles le même jour.
 * - EVO-124 : mémorisation FSRS-4.5 (card-memory.ts, mêmes formules que le service), conversion à la première révision,
 *   réglages personnels (séance minutée, ordres, exigence, rappel, son, exemples ; champs facultatifs au PUT).
 * - Données d'exemple : Léa (élève suivie) a commencé « a1-hallo », « a2-gesundheit » et « b1-arbeit » et révise depuis une
 *   semaine (cartes dues, en cours, apprises, série de quatre jours) ; Nora (élève en parcours) a commencé « a1-hallo »
 *   (cartes toutes nouvelles) ; Hugo (élève autonome) n'a encore rien commencé (jeu vide). Le module de la révision d'une
 *   séance compte toujours comme commencé.
 */
import {
  conflict, extensionState, forbidden, IDS, invalid, notFound, now, state, today, userById, UUID, VERSIONS,
  levelContent, findActivity, type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { fsrsSchedule } from './card-memory';
import {
  cardFacets, cardGrades, cardLimits, dueAfterDays, normalizeSettings, parisMidnight, scheduleCard, type CardOutcomes,
  type CardContext, type CardFacet, type CardGrade, type CardSettings, type CardsDeck, type CardsLevelProgress, type CardsOverview,
  type CardState, type CardsSummary, type ReviewCard, type CardReviewResult, type CardSourceKind,
} from './cards';
import { pilotToday } from './pilot-day';
import { levelRank, type LevelCode } from './v2';
import type { GermanArticle, Lexicon, LexiconAudio, PartOfSpeech } from './v4';

// ---------------------------------------------------------------------------------------------------------------------
// Données
// ---------------------------------------------------------------------------------------------------------------------

/** Champs du mot recopiés à la création de la carte (une carte reste lisible si sa source disparaît). */
interface Snapshot {
  levelCode: LevelCode | null; moduleId: string | null; moduleTitle: string | null; entryId: string | null; wordId: string | null;
  word: string; article: GermanArticle | null; plural: string | null; partOfSpeech: PartOfSpeech | null; translation: string; example: string | null;
  /** Traduction anglaise de l'entrée du lexique (EVO-070) ; absente d'un mot du carnet. */
  translationEn?: string | null;
}
interface CardRec {
  id: string; learnerId: string; languageId: string; sourceKind: CardSourceKind; sourceRef: string; facet: CardFacet; state: CardState;
  step: number; intervalDays: number; ease: number; reps: number; lapses: number; dueAt: string | null; lastReviewedAt: string | null;
  createdAt: string; order: number; snapshot: Snapshot; suspendedFrom: CardState | null; removed: boolean;
  /** Mémoire FSRS (EVO-124) ; absente avant la première révision d'une carte d'avant le changement. */
  stability?: number | null; difficulty?: number | null;
}
interface LogRec {
  id: string; cardId: string; learnerId: string; reviewedAt: string; grade: CardGrade; context: CardContext; sessionId: string | null;
  durationMs: number; stateBefore: CardState; intervalBefore: number; intervalAfter: number; clientId: string | null;
}
interface CardsData { cards: CardRec[]; logs: LogRec[]; settings: Record<string, CardSettings>; seeded: string[] }

const data = () => extensionState<CardsData>('cards', () => ({ cards: [], logs: [], settings: {}, seeded: [] }));

/** Entrée du jeu (lexique ou carnet) avec, pour le lexique, son segment de son (adresse du moment). */
interface Entry extends Snapshot { kind: CardSourceKind; ref: string; audio: LexiconAudio | null; order: number }

// ---------------------------------------------------------------------------------------------------------------------
// Aides
// ---------------------------------------------------------------------------------------------------------------------

/** Empreinte FNV-1a (32 bits) en hexadécimal. */
function fnv(text: string, seed = 0x811c9dc5) {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
/** Identifiant stable d'une carte (même carte d'une lecture à l'autre, même sans état enregistré). */
function cardIdOf(learnerId: string, kind: string, ref: string, facet: string) {
  const key = `${learnerId}|${kind}|${ref}|${facet}`;
  const hex = fnv(key) + fnv(key, 0x2f1a7c3b) + fnv(key, 0x5bd1e995) + fnv(key, 0x1b873593);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const dayOf = (iso: string) => pilotToday(0, new Date(iso));
const fold = (value: string) => value.trim().toLocaleLowerCase('de-DE');
const articlePattern = /^(der|die|das)\s+(\S.*)$/i;
const facetRank = (facet: CardFacet) => cardFacets.indexOf(facet);
const sourceKey = (card: Pick<CardRec, 'sourceKind' | 'sourceRef'>) => `${card.sourceKind}:${card.sourceRef}`;

/** Dispersion déterministe de ±5 % (empreinte de la carte et du nombre de révisions), à partir de trois jours. */
function fuzzOf(card: CardRec) {
  return (days: number) => {
    if (days < 3) return days;
    const unit = parseInt(fnv(`${card.id}:${card.reps}`).slice(0, 6), 16) / 0xffffff;
    return Math.max(1, Math.min(cardLimits.maxIntervalDays, Math.round(days * (0.95 + unit * 0.1))));
  };
}

function settingsOf(learnerId: string): CardSettings {
  return normalizeSettings(data().settings[learnerId]);
}

/** Issue d'une note (FSRS, exigence de l'élève, dispersion déterministe) : celle de la révision et de l'aperçu. */
function fsrsOf(card: CardRec, grade: CardGrade, at = new Date()) {
  return fsrsSchedule(card, grade, at, settingsOf(card.learnerId).retention, (days) => dueAfterDays(days, at), fuzzOf(card));
}
function outcomesOf(card: CardRec): CardOutcomes {
  const at = new Date();
  return Object.fromEntries(cardGrades.map((grade) => {
    const outcome = fsrsOf(card, grade, at);
    return [grade, { state: outcome.state, dueAt: outcome.dueAt.toISOString(), intervalDays: outcome.intervalDays }];
  })) as CardOutcomes;
}

/** Lecture des statistiques : l'élève, son référent (ou l'administration), son correcteur désigné. */
function cardsReader(actor: UserRec, query: URLSearchParams): UserRec {
  const learnerId = query.get('learnerId');
  if (!learnerId) {
    if (actor.role !== 'learner') throw invalid('Précisez l’élève consulté (learnerId).');
    return actor;
  }
  if (!isUuid(learnerId)) throw invalid('Identifiant d’élève invalide.');
  const learner = userById(learnerId);
  if (!learner || learner.role !== 'learner') throw notFound('Élève introuvable.');
  const allowed = actor.id === learner.id || actor.role === 'admin' || (actor.role === 'teacher' && learner.teacherId === actor.id)
    || learner.reviewerId === actor.id;
  if (!allowed) throw forbidden('Cet élève n’est pas suivi par votre compte.');
  return learner;
}
function requireLearner(actor: UserRec) {
  if (actor.role !== 'learner') throw forbidden('Les cartes de révision sont réservées à l’élève.');
}

// ---------------------------------------------------------------------------------------------------------------------
// Sources du jeu
// ---------------------------------------------------------------------------------------------------------------------

interface StartedModule { levelCode: LevelCode; moduleId: string }

/** Modules d'exemple déjà commencés (données initiales du simulateur). */
function seededModules(learnerId: string): StartedModule[] {
  if (learnerId === IDS.suivi) return [{ levelCode: 'A1', moduleId: 'a1-hallo' }, { levelCode: 'A2', moduleId: 'a2-gesundheit' }, { levelCode: 'B1', moduleId: 'b1-arbeit' }];
  if (learnerId === IDS.parcours) return [{ levelCode: 'A1', moduleId: 'a1-hallo' }];
  return [];
}

/** Session de parcours de l'élève (révision d'un module) : son module. */
function sessionModule(learnerId: string, sessionId: string): StartedModule | null {
  for (const path of state().paths.filter((item) => item.learnerId === learnerId)) {
    const session = path.liveSessions.find((item) => item.id === sessionId);
    if (session) return { levelCode: session.levelCode, moduleId: session.moduleId };
  }
  return null;
}

/**
 * Modules commencés : une activité de séance commencée ou terminée, un exercice remis dans la bibliothèque, les données
 * d'exemple ; rangés par niveau puis dans l'ordre du parcours.
 */
function startedModules(learnerId: string, extra: StartedModule | null): StartedModule[] {
  const found = new Map<string, StartedModule>();
  const add = (levelCode: string | null, moduleId: string | null) => {
    if (!levelCode || !moduleId || !VERSIONS[levelCode]) return;
    found.set(`${levelCode}/${moduleId}`, { levelCode: levelCode as LevelCode, moduleId });
  };
  for (const module of seededModules(learnerId)) add(module.levelCode, module.moduleId);
  for (const path of state().paths.filter((item) => item.learnerId === learnerId)) {
    for (const session of path.liveSessions) {
      for (const item of session.items) {
        if (item.moduleId && path.progress[`${session.levelCode}:${item.id}`]) add(item.levelCode ?? session.levelCode, item.moduleId);
      }
    }
  }
  for (const grade of state().grades.filter((item) => item.learnerId === learnerId && item.activityId)) {
    for (const code of Object.keys(VERSIONS)) {
      const level = levelContent(code);
      const hit = level ? findActivity(level, grade.activityId as string) : undefined;
      if (hit) { add(code, hit.module.id); break; }
    }
  }
  if (extra) add(extra.levelCode, extra.moduleId);
  const position = (module: StartedModule) => levelContent(module.levelCode)?.modules.findIndex((item) => item.id === module.moduleId) ?? 0;
  return [...found.values()].sort((a, b) => levelRank(a.levelCode) - levelRank(b.levelCode) || position(a) - position(b));
}

/** Entrées du jeu : lexiques des modules commencés, puis mots du carnet qui ont une note (hors entrées déjà présentes). */
async function entriesOf(learner: UserRec, request: Context['request'], extra: StartedModule | null): Promise<Entry[]> {
  const entries: Entry[] = [];
  let order = 0;
  for (const module of startedModules(learner.id, extra)) {
    const lexicon = await request<Lexicon>(`/learning/library/${VERSIONS[module.levelCode].id}/modules/${module.moduleId}/lexicon`).catch(() => null);
    for (const entry of lexicon?.entries ?? []) {
      entries.push({
        kind: 'lexicon', ref: `${module.levelCode}/${module.moduleId}/${entry.id}`, order: order++, levelCode: module.levelCode, moduleId: module.moduleId,
        moduleTitle: lexicon?.moduleTitle ?? null, entryId: entry.id, wordId: null, word: entry.word, article: entry.article, plural: entry.plural,
        partOfSpeech: entry.partOfSpeech, translation: entry.translation, translationEn: entry.translationEn ?? null, example: entry.example, audio: entry.audio,
      });
    }
  }
  const known = new Set(entries.flatMap((entry) => [fold(entry.word), fold(entry.article ? `${entry.article} ${entry.word}` : entry.word)]));
  const words = state().words.filter((word) => word.learnerId === learner.id && word.note.trim())
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const word of words) {
    if (known.has(fold(word.word))) continue;
    known.add(fold(word.word));
    const match = articlePattern.exec(word.word.trim());
    entries.push({
      kind: 'word', ref: word.id, order: 100_000 + order++, levelCode: null, moduleId: null, moduleTitle: null, entryId: null, wordId: word.id,
      word: match ? match[2] : word.word.trim(), article: match ? match[1].toLowerCase() as GermanArticle : null, plural: null,
      partOfSpeech: match ? 'noun' : null, translation: word.note.trim(), example: null, audio: null,
    });
  }
  return entries;
}

/** Faces d'une entrée : sens toujours, rappel si choisi, genre pour un nom avec article, prononciation avec un son. */
function facetsOf(entry: Entry): CardFacet[] {
  const facets: CardFacet[] = ['meaning', 'recall'];
  if (entry.partOfSpeech === 'noun' && entry.article) facets.push('gender');
  if (entry.audio?.url) facets.push('pronunciation');
  return facets;
}

/** Complète le jeu (cartes manquantes, cartes des mots retirés mises de côté) ; renvoie les entrées par source. */
async function completeDeck(learner: UserRec, request: Context['request'], extra: StartedModule | null) {
  const store = data();
  const entries = await entriesOf(learner, request, extra);
  const bySource = new Map(entries.map((entry) => [`${entry.kind}:${entry.ref}`, entry]));
  const mine = store.cards.filter((card) => card.learnerId === learner.id);
  const existing = new Set(mine.map((card) => card.id));
  let count = mine.length;
  for (const entry of entries) {
    for (const facet of facetsOf(entry)) {
      const id = cardIdOf(learner.id, entry.kind, entry.ref, facet);
      if (existing.has(id) || count >= cardLimits.cardsPerLearner) continue;
      const { kind, ref, audio, order, ...snapshot } = entry;
      void audio;
      store.cards.push({
        id, learnerId: learner.id, languageId: learner.languageId ?? 'de', sourceKind: kind, sourceRef: ref, facet, state: 'new', step: 0,
        intervalDays: 0, ease: 2.5, reps: 0, lapses: 0, dueAt: null, lastReviewedAt: null, createdAt: now(), order, snapshot,
        suspendedFrom: null, removed: false,
      });
      existing.add(id);
      count++;
    }
  }
  // Mot retiré du carnet (ou sans note) : ses cartes sont mises de côté.
  for (const card of mine.filter((item) => item.sourceKind === 'word' && !item.removed && !bySource.has(sourceKey(item)))) {
    card.suspendedFrom = card.state === 'suspended' ? card.suspendedFrom : card.state;
    card.state = 'suspended';
    card.removed = true;
  }
  if (!store.seeded.includes(learner.id)) {
    store.seeded.push(learner.id);
    if (learner.id === IDS.suivi) seedHistory(learner.id);
  }
  return bySource;
}

// ---------------------------------------------------------------------------------------------------------------------
// Historique d'exemple (Léa)
// ---------------------------------------------------------------------------------------------------------------------

function seedHistory(learnerId: string) {
  const store = data();
  const nowMs = Date.now();
  const minutes = (value: number) => new Date(nowMs + value * 60_000).toISOString();
  const dayStart = (offset: number) => parisMidnight(pilotToday(offset)).toISOString();
  const mine = store.cards.filter((card) => card.learnerId === learnerId && card.facet === 'meaning').sort((a, b) => a.order - b.order);
  // Face « sens » des premiers mots : révisée ces derniers jours (les autres faces de ces mots arrivent comme nouvelles cartes).
  const plan: [state: CardState, interval: number, dueOffsetDays: number | null, step?: number][] = [
    ['review', 3, 0], ['review', 6, -1], ['review', 2, 0], ['review', 9, 0], ['review', 14, -2], ['review', 5, 0],
    ['review', 25, 9], ['review', 31, 14], ['review', 22, 6], ['review', 8, 3], ['review', 12, 5], ['review', 40, 20], ['review', 4, 2],
    ['learning', 0, null, 1], ['learning', 0, null, 0], ['relearning', 2, null],
  ];
  const picked = mine.slice(0, plan.length);
  picked.forEach((card, index) => {
    const [cardState, interval, dueOffset, step = 0] = plan[index];
    card.state = cardState;
    card.intervalDays = interval;
    card.step = step;
    card.reps = 2 + (index % 4);
    card.lapses = cardState === 'relearning' ? 1 : index % 5 === 0 ? 1 : 0;
    card.ease = Math.round((2.5 - card.lapses * 0.2 + (index % 3) * 0.05) * 100) / 100;
    card.dueAt = dueOffset === null ? minutes(index === 14 ? -4 : -1) : dayStart(dueOffset);
    card.lastReviewedAt = dueOffset === null ? minutes(-12) : dayStart(dueOffset - interval);
  });
  // Journal : quatre jours de suite (série en cours), et deux jours plus anciens ; environ 80 % de réussite.
  const grades: CardGrade[] = ['good', 'good', 'easy', 'good', 'again', 'good', 'hard', 'good', 'good', 'again'];
  const days = [-1, -2, -3, -4, -6, -9];
  let counter = 0;
  for (const offset of days) {
    const count = offset === -1 ? 9 : 6;
    for (let index = 0; index < count; index++) {
      const card = picked[(counter + index) % picked.length];
      const grade = grades[counter % grades.length];
      const reviewedAt = new Date(parisMidnight(pilotToday(offset)).getTime() + (18 * 60 + index * 2) * 60_000).toISOString();
      store.logs.push({
        id: cardIdOf(learnerId, 'log', `${offset}/${index}`, 'seed'), cardId: card.id, learnerId, reviewedAt, grade, context: 'deck', sessionId: null,
        durationMs: 6000 + (index % 4) * 2500, stateBefore: 'review', intervalBefore: Math.max(1, card.intervalDays - 2), intervalAfter: card.intervalDays,
        clientId: null,
      });
      counter++;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// File du jour et compteurs
// ---------------------------------------------------------------------------------------------------------------------

function todayLogs(learnerId: string) {
  const day = today();
  return data().logs.filter((log) => log.learnerId === learnerId && dayOf(log.reviewedAt) === day);
}

function activeCards(learnerId: string) {
  const facets = new Set(settingsOf(learnerId).facets);
  return data().cards.filter((card) => card.learnerId === learnerId && card.state !== 'suspended' && facets.has(card.facet));
}

function streakOf(learnerId: string): number {
  const days = new Set(data().logs.filter((log) => log.learnerId === learnerId).map((log) => dayOf(log.reviewedAt)));
  let offset = days.has(pilotToday(0)) ? 0 : -1;
  let streak = 0;
  while (days.has(pilotToday(offset))) { streak++; offset--; }
  return streak;
}

/**
 * File du jour : étapes échues, révisions échues (les plus en retard d'abord, dans la limite des révisions), puis
 * nouvelles cartes (ordre des modules, puis carnet) dans la limite des nouvelles cartes ; deux faces d'un même mot ne
 * sont pas nouvelles le même jour. `focus` (révision d'un module) : les cartes de ce module passent devant.
 */
function queueOf(learnerId: string, focus: StartedModule | null) {
  const settings = settingsOf(learnerId);
  const nowMs = Date.now();
  const logs = todayLogs(learnerId);
  const cards = activeCards(learnerId);
  const byId = new Map(data().cards.map((card) => [card.id, card]));
  const dueMs = (card: CardRec) => (card.dueAt ? new Date(card.dueAt).getTime() : Number.POSITIVE_INFINITY);
  const learning = cards.filter((card) => (card.state === 'learning' || card.state === 'relearning') && dueMs(card) <= nowMs)
    .sort((a, b) => dueMs(a) - dueMs(b));
  const reviewsToday = logs.filter((log) => log.stateBefore === 'review').length;
  const reviews = cards.filter((card) => card.state === 'review' && dueMs(card) <= nowMs).sort((a, b) => dueMs(a) - dueMs(b))
    .slice(0, Math.max(0, settings.maxReviews - reviewsToday));
  const newToday = new Set(logs.filter((log) => log.stateBefore === 'new').map((log) => log.cardId)).size;
  // Deux faces d'un même mot : jamais nouvelles le même jour qu'une autre face vue ou à revoir aujourd'hui.
  const touched = new Set([...logs.map((log) => byId.get(log.cardId)).filter((card): card is CardRec => Boolean(card)), ...learning, ...reviews].map(sourceKey));
  const fresh: CardRec[] = [];
  const candidates = cards.filter((card) => card.state === 'new')
    .sort((a, b) => a.order - b.order || facetRank(a.facet) - facetRank(b.facet));
  const inFocus = (card: CardRec) => Boolean(focus && card.snapshot.levelCode === focus.levelCode && card.snapshot.moduleId === focus.moduleId);
  if (focus) candidates.sort((a, b) => Number(inFocus(b)) - Number(inFocus(a)));
  for (const card of candidates) {
    if (fresh.length >= Math.max(0, settings.newPerDay - newToday)) break;
    if (touched.has(sourceKey(card))) continue;
    touched.add(sourceKey(card));
    fresh.push(card);
  }
  let queue = [...learning, ...reviews, ...fresh];
  if (focus) {
    const due = [...learning, ...reviews];
    queue = [...due.filter(inFocus), ...fresh.filter(inFocus), ...due.filter((card) => !inFocus(card))];
  }
  const summary: CardsSummary = {
    due: cards.filter((card) => card.state !== 'new' && dueMs(card) <= nowMs).length,
    newAvailable: fresh.length,
    learning: cards.filter((card) => card.state === 'learning' || card.state === 'relearning').length,
    learned: cards.filter((card) => card.state === 'review' && card.intervalDays >= cardLimits.learnedDays).length,
    total: cards.length,
    reviewedToday: logs.length,
    newToday,
    streakDays: streakOf(learnerId),
  };
  return { queue, summary };
}

/**
 * Vue d'une carte : contenu relu dans sa source (lexique, carnet), sinon dans l'instantané de sa création ; `word` et
 * `translation` vides quand la source a disparu (comme le service). `next` : issue de chaque note (mêmes règles et même
 * dispersion que la révision), null pour une carte mise de côté.
 */
function viewOf(card: CardRec, entries: Map<string, Entry> | null): ReviewCard {
  const entry = entries?.get(sourceKey(card));
  const source = entry ?? card.snapshot;
  const gone = card.removed && !entry;
  return {
    id: card.id, facet: card.facet, state: card.state, dueAt: card.dueAt, intervalDays: card.intervalDays,
    source: { kind: card.sourceKind, levelCode: source.levelCode, moduleId: source.moduleId, moduleTitle: source.moduleTitle, entryId: source.entryId, wordId: source.wordId },
    word: gone ? '' : source.word, article: source.article, plural: source.plural, partOfSpeech: source.partOfSpeech,
    translation: gone ? '' : source.translation, translationEn: gone ? null : source.translationEn ?? null,
    example: source.example, audio: entry?.audio?.url ? { url: entry.audio.url, start: entry.audio.start, end: entry.audio.end } : null,
    next: card.state === 'suspended' ? null : outcomesOf(card),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------------

async function deck({ actor, query, request }: Context): Promise<CardsDeck> {
  requireLearner(actor);
  const context = query.get('context') ?? 'deck';
  if (context !== 'deck' && context !== 'session') throw invalid('Contexte attendu : deck ou session.');
  const limitText = query.get('limit');
  const limit = limitText === null ? (context === 'session' ? cardLimits.sessionCards : cardLimits.deckLimit) : Number(limitText);
  if (!Number.isInteger(limit) || limit < 1 || limit > cardLimits.deckLimit) throw invalid('Nombre de cartes : de 1 à 50.');
  let focus: StartedModule | null = null;
  if (context === 'session') {
    const sessionId = query.get('sessionId');
    if (!isUuid(sessionId)) throw invalid('Précisez la séance (sessionId).');
    focus = sessionModule(actor.id, sessionId);
    if (!focus) throw notFound('Séance introuvable.');
  }
  const entries = await completeDeck(actor, request, focus);
  const { queue, summary } = queueOf(actor.id, focus);
  // EVO-124 : séance minutée de « Mes cartes » (sans limit) : nombre de cartes d'après la durée médiane d'une carte.
  const minutes = settingsOf(actor.id).sessionMinutes;
  const durations = data().logs.filter((log) => log.learnerId === actor.id).slice(-200).map((log) => log.durationMs).filter((ms) => ms > 0)
    .sort((a, b) => a - b);
  const median = durations.length ? durations[Math.floor(durations.length / 2)] / 1000 : 12;
  const session = context === 'deck' && limitText === null && minutes !== null
    ? { minutes, cards: Math.max(5, Math.min(cardLimits.deckLimit, Math.round((minutes * 60) / Math.max(1, median)))) } : null;
  const size = session ? session.cards : context === 'session' ? Math.min(limit, cardLimits.sessionCards) : limit;
  return { day: today(), summary, cards: queue.slice(0, size).map((card) => viewOf(card, entries)), session };
}

function ownCard(actor: UserRec, cardId: string) {
  requireLearner(actor);
  const card = data().cards.find((item) => item.id === cardId.toLowerCase() && item.learnerId === actor.id);
  if (!card) throw notFound('Carte introuvable.');
  return card;
}

async function review({ actor, params, body, request }: Context): Promise<CardReviewResult> {
  const card = ownCard(actor, params[0]);
  const { grade, durationMs, context, sessionId, clientId } = body as Json;
  if (!cardGrades.includes(grade as CardGrade)) throw invalid('Note attendue : again, hard, good ou easy.');
  if (!Number.isInteger(durationMs) || (durationMs as number) < 0 || (durationMs as number) > cardLimits.maxDurationMs) {
    throw invalid('Durée de la révision : de 0 à 600 000 ms.');
  }
  if (context !== 'deck' && context !== 'session') throw invalid('Contexte attendu : deck ou session.');
  if (sessionId !== null && sessionId !== undefined && !isUuid(sessionId)) throw invalid('Identifiant de séance invalide.');
  if (!isUuid(clientId)) throw invalid('Identifiant de requête (clientId) attendu.');
  const store = data();
  const replay = store.logs.find((log) => log.learnerId === actor.id && log.clientId === clientId);
  const entries = await completeDeck(actor, request, null);
  if (replay) return { card: viewOf(card, entries), summary: queueOf(actor.id, null).summary };
  if (card.state === 'suspended') throw conflict('Cette carte est mise de côté : remettez-la dans le jeu pour la réviser.');
  if (todayLogs(actor.id).length >= cardLimits.reviewsPerDay) throw conflict('Vous avez révisé 600 cartes aujourd’hui : reprenez demain.');
  applyReview(card, grade as CardGrade, context, (sessionId as string | null | undefined) ?? null, durationMs as number, clientId);
  return { card: viewOf(card, entries), summary: queueOf(actor.id, null).summary };
}

/** Note d'une carte : FSRS (EVO-124), la facilité SM-2 restant tenue à jour, comme au service ; ligne du journal. */
function applyReview(card: CardRec, grade: CardGrade, context: CardContext, sessionId: string | null, durationMs: number, clientId: string) {
  const store = data();
  const before = { state: card.state, interval: card.intervalDays };
  const sm2 = scheduleCard(card, grade, new Date(), fuzzOf(card));
  const outcome = fsrsOf(card, grade);
  Object.assign(card, {
    state: outcome.state, step: outcome.step, intervalDays: outcome.intervalDays, ease: sm2.ease, dueAt: outcome.dueAt.toISOString(),
    reps: card.reps + 1, lapses: card.lapses + (outcome.lapse ? 1 : 0), lastReviewedAt: now(),
    stability: outcome.memory.stability, difficulty: outcome.memory.difficulty,
  });
  store.logs.push({
    id: cardIdOf(card.learnerId, 'log', clientId, String(store.logs.length)), cardId: card.id, learnerId: card.learnerId, reviewedAt: now(), grade,
    context, sessionId, durationMs, stateBefore: before.state, intervalBefore: before.interval, intervalAfter: card.intervalDays, clientId,
  });
}

async function suspend({ actor, params, request }: Context, suspended: boolean): Promise<CardReviewResult> {
  const card = ownCard(actor, params[0]);
  const entries = await completeDeck(actor, request, null);
  if (suspended && card.state !== 'suspended') {
    card.suspendedFrom = card.state;
    card.state = 'suspended';
  } else if (!suspended && card.state === 'suspended') {
    if (card.removed) throw conflict('Ce mot n’est plus dans vos leçons ni dans votre carnet : sa carte ne peut pas revenir.');
    card.state = card.suspendedFrom ?? (card.reps ? 'review' : 'new');
    card.suspendedFrom = null;
  }
  return { card: viewOf(card, entries), summary: queueOf(actor.id, null).summary };
}

async function overview({ actor, query, request }: Context): Promise<CardsOverview> {
  const learner = cardsReader(actor, query);
  // Le jeu se complète à chaque lecture, y compris celle du professeur (les lexiques sont lus sous son compte).
  await completeDeck(learner, request, null);
  const { summary } = queueOf(learner.id, null);
  const since = Date.now() - 30 * 86_400_000;
  const recent = data().logs.filter((log) => log.learnerId === learner.id && new Date(log.reviewedAt).getTime() >= since);
  const levels = new Map<string, CardsLevelProgress>();
  for (const card of activeCards(learner.id)) {
    const key = card.snapshot.levelCode ?? '';
    const row = levels.get(key) ?? { levelCode: card.snapshot.levelCode, total: 0, learned: 0 };
    row.total++;
    if (card.state === 'review' && card.intervalDays >= cardLimits.learnedDays) row.learned++;
    levels.set(key, row);
  }
  return {
    summary,
    retention30d: recent.length ? Math.round((recent.filter((log) => log.grade !== 'again').length / recent.length) * 1000) / 1000 : null,
    byLevel: [...levels.values()].sort((a, b) => (a.levelCode ? levelRank(a.levelCode) : 99) - (b.levelCode ? levelRank(b.levelCode) : 99)),
  };
}

function saveSettings(actor: UserRec, body: Json): CardSettings {
  requireLearner(actor);
  const current = settingsOf(actor.id);
  const allowed = ['newPerDay', 'maxReviews', 'facets', 'sessionMinutes', 'reviewOrder', 'newPosition', 'newOrder', 'retention',
    'reminderEnabled', 'reminderHour', 'autoplayAudio', 'showExamples'];
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) throw invalid(`Réglage inconnu : ${unknown}.`);
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const newPerDay = has('newPerDay') ? body.newPerDay : current.newPerDay;
  const maxReviews = has('maxReviews') ? body.maxReviews : current.maxReviews;
  const facets = has('facets') ? body.facets : current.facets;
  if (!Number.isInteger(newPerDay) || (newPerDay as number) < cardLimits.newPerDayMin || (newPerDay as number) > cardLimits.newPerDayMax) {
    throw invalid('Nouvelles cartes par jour : de 0 à 30.');
  }
  if (!Number.isInteger(maxReviews) || (maxReviews as number) < cardLimits.maxReviewsMin || (maxReviews as number) > cardLimits.maxReviewsMax) {
    throw invalid('Révisions par jour : de 20 à 200.');
  }
  if (!Array.isArray(facets) || !facets.length || facets.some((facet) => !cardFacets.includes(facet as CardFacet)) || new Set(facets).size !== facets.length) {
    throw invalid('Choisissez au moins une face parmi : meaning, recall, gender, pronunciation.');
  }
  const minutes = has('sessionMinutes') ? body.sessionMinutes : current.sessionMinutes;
  if (minutes !== null && (!Number.isInteger(minutes) || (minutes as number) < 5 || (minutes as number) > 60)) {
    throw invalid('Durée de séance : de 5 à 60 minutes, ou sans limite.');
  }
  const choice = <T extends string>(key: string, values: readonly T[], message: string, fallback: T): T => {
    if (!has(key)) return fallback;
    if (!values.includes(body[key] as T)) throw invalid(message);
    return body[key] as T;
  };
  const reviewOrder = choice('reviewOrder', ['due', 'random', 'level'] as const, 'Ordre des révisions : due, random ou level.', current.reviewOrder);
  const newPosition = choice('newPosition', ['after', 'mixed', 'before'] as const, 'Place des nouvelles cartes : after, mixed ou before.', current.newPosition);
  const newOrder = choice('newOrder', ['course', 'random'] as const, 'Ordre des nouvelles cartes : course ou random.', current.newOrder);
  const retention = has('retention') ? body.retention : current.retention;
  if (![0.8, 0.85, 0.9, 0.95].includes(retention as number)) throw invalid('Exigence de mémorisation : 0,80, 0,85, 0,90 ou 0,95.');
  const hour = has('reminderHour') ? body.reminderHour : current.reminderHour;
  if (!Number.isInteger(hour) || (hour as number) < 7 || (hour as number) > 21) throw invalid('Heure du rappel : de 7 h à 21 h.');
  const flag = (key: 'reminderEnabled' | 'autoplayAudio' | 'showExamples') => {
    if (!has(key)) return current[key];
    if (typeof body[key] !== 'boolean') throw invalid(`${key} : vrai ou faux.`);
    return body[key] as boolean;
  };
  const saved: CardSettings = {
    newPerDay: newPerDay as number, maxReviews: maxReviews as number, facets: cardFacets.filter((facet) => (facets as string[]).includes(facet)),
    sessionMinutes: minutes as number | null, reviewOrder, newPosition, newOrder, retention: retention as number,
    reminderEnabled: flag('reminderEnabled'), reminderHour: hour as number, autoplayAudio: flag('autoplayAudio'), showExamples: flag('showExamples'),
  };
  data().settings[actor.id] = saved;
  return saved;
}

/**
 * Sources du jeu d'un élève (EVO-121, EVO-123), pour le simulateur des jeux : entrées des modules commencés et du carnet,
 * avec mot, article, traduction (française et anglaise) et exemple ; le jeu se complète comme à la lecture des cartes.
 */
export async function gameEntries(learner: UserRec, request: Context['request']) {
  const entries = await completeDeck(learner, request, null);
  return [...entries.values()].map((entry) => ({
    ref: `${entry.kind}:${entry.ref}`, word: entry.word, article: entry.article, translation: entry.translation,
    translationEn: entry.translationEn ?? null, example: entry.example, partOfSpeech: entry.partOfSpeech, levelCode: entry.levelCode,
    // EVO-147 : pluriel et son du cours (Paires cachées).
    plural: entry.plural ?? null, audio: entry.audio?.url ? { url: entry.audio.url, start: entry.audio.start, end: entry.audio.end } : null,
  }));
}

/** Cartes actives d'un élève avec leur mot (jeux de cartes : une carte choisie doit être à lui). */
export function gameCard(learnerId: string, cardId: string) {
  const card = data().cards.find((item) => item.id === cardId.toLowerCase() && item.learnerId === learnerId);
  return card ? { id: card.id, facet: card.facet, ...card.snapshot } : null;
}

/**
 * EVO-154 : révisions d'une partie en direct d'un jeu de cartes (comme LiveRaceReviews au service). Tirage commun : une
 * réponse ne révise que la carte du mot dans le jeu de l'élève, de la face exercée, due maintenant (ni nouvelle ni mise
 * de côté), une fois par mot et par jour ; juste → « Bien », faux → « À revoir » ; jamais de carte créée.
 */
const LIVE_FACETS: Record<string, CardFacet[]> = {
  match: ['meaning', 'recall'], typing: ['recall', 'meaning', 'gender'], listening: ['meaning', 'pronunciation'], speed: ['meaning', 'recall'],
};
export function reviewLiveAnswers(learnerId: string, game: string, roundId: string,
  verdicts: { source: string | undefined; correct: boolean; grade?: 'good' | 'hard' | 'again' }[]): number {
  const facets = LIVE_FACETS[game];
  if (!facets) return 0;
  const store = data();
  const seen = new Set(todayLogs(learnerId).map((log) => store.cards.find((card) => card.id === log.cardId)).filter(Boolean).map((card) => sourceKey(card as CardRec)));
  let reviewed = 0;
  for (const verdict of verdicts) {
    if (!verdict.source || seen.has(verdict.source)) continue;
    seen.add(verdict.source);
    const card = store.cards.filter((item) => item.learnerId === learnerId && sourceKey(item) === verdict.source && facets.includes(item.facet)
      && item.state !== 'suspended' && item.state !== 'new' && item.dueAt !== null && Date.parse(item.dueAt) <= Date.now())
      .sort((a, b) => facets.indexOf(a.facet) - facets.indexOf(b.facet) || (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))[0];
    if (!card) continue;
    if (todayLogs(learnerId).length >= cardLimits.reviewsPerDay) break;
    applyReview(card, verdict.grade ?? (verdict.correct ? 'good' : 'again'), 'deck', null, 0, cardIdOf(learnerId, 'live', roundId, card.id));
    reviewed++;
  }
  return reviewed;
}

/** Réglage du rappel des cartes (EVO-124) : lu par les essais et les rappels simulés. */
export const cardReminderOf = (learnerId: string) => {
  const settings = settingsOf(learnerId);
  return { enabled: settings.reminderEnabled, hour: settings.reminderHour };
};

export const routes: Route[] = [
  ['GET', /^\/learning\/cards$/, deck],
  ['GET', /^\/learning\/cards\/summary$/, overview],
  ['GET', /^\/learning\/cards\/settings$/, ({ actor }) => { requireLearner(actor); return settingsOf(actor.id); }],
  ['PUT', /^\/learning\/cards\/settings$/, ({ actor, body }) => saveSettings(actor, body)],
  ['POST', new RegExp(`^/learning/cards/${UUID}/review$`), review],
  ['POST', new RegExp(`^/learning/cards/${UUID}/suspend$`), (context) => suspend(context, true)],
  ['POST', new RegExp(`^/learning/cards/${UUID}/unsuspend$`), (context) => suspend(context, false)],
];
