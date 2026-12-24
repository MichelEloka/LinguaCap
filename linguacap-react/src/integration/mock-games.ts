/*
 * Simulateur · jeux de LinguaKlar (lot B : EVO-121 scores, classements, défis ; EVO-123 Paires, Der/die/das chrono, Mot
 * mystère du jour, Phrase en désordre), formes de games.ts, branché par mock-api.ts (routes d'extension).
 *
 * Mêmes règles que le service (GameRules.java) : le score est recalculé à partir des réponses, jamais reçu ; manche de
 * l'appelant, non échue (limite + 15 s, 30 min sans chrono), chaque élément répondu une fois, temps ramené à l'horloge
 * + 2 s, réponses d'un jeu chronométré au-delà de 60,5 s ignorées, réponse en moins de 250 ms : « too_fast » (hors records
 * et défis). Contenu : sources du jeu de cartes de l'élève (mock-cards). Mot du jour : le même pour toute l'école (liste
 * A1 du simulateur), mot personnel tiré des mots de l'élève sans école. Défis vers un camarade (école ou classe), vers
 * sa classe, vers l'école pour un professeur ; classes lues chez mock-classes (lot A). Classements de l'école et d'une
 * classe (records de la période, élèves retirés absents sauf soi). Données d'exemple : records de la semaine des
 * camarades de Nora à l'École des Tilleuls (classe « A2 · objectif » comprise) et un défi de Chloé à Nora sur Paires.
 *
 * EVO-157 : manches « tout le niveau » (`source: 'level'`), tirées des lexiques de tous les modules du niveau en cours
 * (réservoir du simulateur, comme GamePools/LevelDraws). EVO-161 : manches des défis LinguaKlar du jour
 * (mock-daily-challenges.ts), quiz court compris (questions à choix corrigées une à une, 20 s chacune, ni record ni
 * historique). EVO-159 : jeux de grille (Stadt, Land, Fluss, Conjugaison, Déclinaison), colonnes et tableaux figés de
 * mock-grid-bank.ts, même validation que StadtLandFluss.judge et GridGames.check.
 *
 * EVO-160 : jeux de lettres (Moisson de mots, Mot-fleuve, Lettres mêlées), mots acceptés tirés du lexique LinguaKlar du
 * niveau (mock-lexicon.ts) et figés dans la manche, même validation que LetterGames.judge ; Stadt, Land, Fluss lit aussi
 * les mots du lexique de chaque thème (étape 3 bis) ; signalements « ce mot existe » d'un mot refusé d'une partie
 * terminée (GET/POST …/rounds/{id}/word-reports), mêmes contrôles que LexiconService.report.
 */
import {
  conflict, extensionState, forbidden, invalid, levelContent, notFound, now, state, today, userById, UUID, VERSIONS,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { gameCard, gameEntries, reviewLiveAnswers } from './mock-cards';
import { gameClasses } from './mock-classes';
import { gameSchoolOf } from './mock-schools';
import { notify } from './mock-exchanges';
import { checkTyped, cleanTyped, closeMeanings, typable, typingPoints, type TypedVerdict } from '../features/cards/card-games';
import type {
  Challenge, ChallengeEntryStatus, ChallengeRecipients, GameAnswer, GameBoard, GameDetail, GameId, GameItem, GamePeriod, GameResult,
  GameRound, GamesOverview, GridGameId, GridWord, CellCheck, LetterGameId, LetterProposal, LetterStatus, MysteryEntry, MysteryRejected, MysteryState, MysteryStats, PlayedGameId,
  MemorySize, QuizChoice, RoundGameId, SortGameId,
} from './games';
import { gameLabels, gridGameIds, memorySizes, isGridGame, isLetterGame, isSortGame, isTableGame, letterGameIds, sortGameIds, SENTENCE_HINT_COST } from './games';
import { analyseSentence, SentenceContext, sentenceOrder, sentenceRule } from './mock-sentence-order';
import { gridCategories, gridTables, type GridBankWord } from './mock-grid-bank';
import {
  addReport, columnExtras, keyOf, knownExtra, letterLexicon, loadCourseLibrary, mysteryEntry, mysteryLexicon, pendingOf, reportsToday, roundReports, REPORTS_PER_DAY,
  type LetterForm,
} from './mock-lexicon';
import { sortBank } from './mock-sort-bank';
import {
  articleAttempts, articleNouns, articlePoints, articleProgress, articleTry, articleTurns, genderLexicon, genderRule, type ArticleAttempt,
} from './mock-articles';
import { pilotDayOf, pilotToday } from './pilot-day';
import type { Lexicon } from './v4';

// ---------------------------------------------------------------------------------------------------------------------
// Données
// ---------------------------------------------------------------------------------------------------------------------

/** EVO-159 : grille d'un élément, corrigé compris (cases avec leur forme et leur règle, mots acceptés d'une colonne). */
interface GridRec {
  columns?: { label: string; hint: string | null; hintEn: string | null }[];
  rows?: { label: string; hint: string | null; hintEn: string | null; cells: { id: string; before: string | null; answer: string; note: string | null; given: boolean }[] }[];
  words?: GridBankWord[];
  /** EVO-160 : mots du lexique LinguaKlar de ce thème pour cette lettre (équipe, signalements acceptés), figés au tirage. */
  extra?: GridBankWord[];
}
/** EVO-160 : mot accepté d'un tirage de lettres (texte montré avec l'article, lettres, traductions, mot de base). */
interface LetterWord { text: string; letters: string; translation: string | null; translationEn: string | null; base: string | null }
interface ItemRec extends Omit<GameItem, 'pair' | 'grid'> {
  pair?: string; sentence?: string; facet?: string; partOfSpeech?: string | null; answer?: string;
  /** EVO-154 : source du mot (« lexicon:… », « word:… ») d'un tirage commun, pour la révision d'une carte de l'élève. */
  source?: string;
  /** EVO-161 : corrigé et explication d'une question du quiz d'un défi (jamais servis avant la réponse). */
  correctIds?: string[]; explanation?: string | null;
  /** EVO-158 : exemple du cours d'un élément d'un jeu de classement (servi avec la correction). */
  example?: string | null;
  grid?: GridRec | null;
  /** EVO-160 : mots acceptés d'un tirage de lettres (jamais servis avant la fin). */
  letterWords?: LetterWord[];
}
/** Essai vérifié au fil du jeu ; jeux de lettres (EVO-160) : mot écrit, statut et points gardés. */
interface AttemptRec {
  correct: boolean; atMs: number; cells?: Record<string, string>; right?: number; word?: string | null; status?: string; points?: number;
  /** EVO-147, Der, die, das chrono : article donné. */
  choice?: string | null;
  /** EVO-147, Phrase en désordre : ordre proposé d'un essai manqué (phrase de l'élève dans la correction). */
  order?: string[];
}
interface RoundRec {
  id: string; learnerId: string; game: PlayedGameId; items: ItemRec[]; status: GameRound['status']; startedAt: string; expiresAt: string;
  finishedAt: string | null; result: GameResult | null; challengeId: string | null; clientId: string;
  /** Essais vérifiés au fil du jeu ; tableaux (EVO-159) : cases écrites et cases justes. */
  attempts: Record<string, AttemptRec[]>;
  guesses: string[]; dailyWord: string | null;
  /** EVO-147, mot mystère : mots refusés (absents du lexique) et indice pris. */
  refused?: string[]; hint?: boolean;
  /** EVO-147, Phrase en désordre : indices « mot suivant » pris (un par phrase, 5 points de moins). */
  sentenceHints?: Record<string, { atMs: number; position: number }>;
  /** EVO-159 : réponses de Stadt, Land, Fluss gardées à la fin (barème classique d'une partie en direct). */
  answers?: GameAnswer[];
  /** EVO-154 : partie en direct de la manche (mock-live-race.ts). */
  matchId?: string | null;
}
interface BestRec { learnerId: string; game: GameId; period: GamePeriod; periodStart: string; score: number; durationMs: number; roundId: string; achievedAt: string }
interface ChallengeRec {
  id: string; authorId: string; authorRole: 'learner' | 'teacher'; authorName: string; game: RoundGameId; targetScore: number | null;
  scopeKind: 'learner' | 'class' | 'school'; scopeId: string; scopeName: string; schoolId: string | null; createdAt: string; dueAt: string;
  status: 'open' | 'closed' | 'cancelled'; closedAt: string | null; clientId: string;
}
interface EntryRec { challengeId: string; learnerId: string; learnerName: string; status: ChallengeEntryStatus; bestScore: number | null; playedAt: string | null }
/** Mot du jour d'un périmètre ; `ref` (EVO-147) : sa source (« lexicon:… », « builtin/… »). */
interface WordRec { key: string; word: string; article: 'der' | 'die' | 'das' | null; translation: string; scope: 'school' | 'learner'; ref?: string | null }
/** EVO-147 : mot mystère joué un jour d'avant le simulateur (statistiques et série de l'élève, sans manche). */
interface MysteryDay { learnerId: string; day: string; solved: boolean; tries: number }
interface GamesData { rounds: RoundRec[]; bests: BestRec[]; challenges: ChallengeRec[]; entries: EntryRec[]; words: WordRec[]; days?: MysteryDay[] }

const TILLEULS = '00000000-0000-4000-8000-00000000ec01';
const PEOPLE = { chloe: '00000000-0000-4000-8000-00000000ec21', samuel: '00000000-0000-4000-8000-00000000ec22', lina: '00000000-0000-4000-8000-00000000ec23' };
const NORA = '00000000-0000-4000-8000-000000000105';
const DAY = 86_400_000;
const LOCKED = 'Terminez quelques leçons pour débloquer ce jeu.';
const CLOSED = 'Ce défi est terminé.';
const NOT_FOUND = 'Défi introuvable.';
const ROUND_GAMES: RoundGameId[] = ['match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', ...sortGameIds, ...gridGameIds, ...letterGameIds];
const ALL_GAMES: GameId[] = [...ROUND_GAMES, 'mystery'];

function seed(): GamesData {
  const week = periodStart('week');
  const at = new Date(Date.now() - 2 * 3_600_000).toISOString();
  const best = (learnerId: string, game: GameId, score: number, durationMs: number): BestRec[] => (['week', 'all'] as GamePeriod[])
    .map((period) => ({ learnerId, game, period, periodStart: period === 'week' ? week : '2000-01-01', score, durationMs, roundId: `seed-${learnerId}-${game}`, achievedAt: at }));
  const due = new Date(Date.now() + 2 * DAY).toISOString();
  // EVO-147 : mot mystère du jour déjà joué aujourd'hui par Chloé et Lina (classement du jour de l'école).
  const day = (learnerId: string, score: number, durationMs: number): BestRec => ({ learnerId, game: 'mystery', period: 'day', periodStart: today(),
    score, durationMs, roundId: `seed-${learnerId}-mystery-day`, achievedAt: at });
  // EVO-147 : jours d'avant de Nora (série de 4 jours jusqu'à hier, meilleure série de 6 jours, un mot manqué).
  const past: [number, boolean, number][] = [[-1, true, 3], [-2, true, 4], [-3, false, 6], [-4, true, 2], [-8, true, 5], [-9, true, 3], [-10, true, 4],
    [-11, true, 4], [-12, true, 6], [-13, true, 3]];
  return {
    rounds: [],
    bests: [
      ...best(PEOPLE.chloe, 'memory', 520, 46_000), ...best(PEOPLE.samuel, 'memory', 430, 61_000), ...best(PEOPLE.lina, 'memory', 520, 52_000),
      ...best(PEOPLE.chloe, 'articles', 180, 60_000), ...best(PEOPLE.samuel, 'articles', 140, 60_000),
      ...best(PEOPLE.chloe, 'sentence', 80, 95_000), ...best(PEOPLE.lina, 'mystery', 400, 120_000),
      ...best(PEOPLE.chloe, 'mystery', 500, 95_000), day(PEOPLE.chloe, 500, 95_000), day(PEOPLE.lina, 300, 160_000),
    ],
    challenges: [{
      id: '00000000-0000-4000-8000-00000000ab01', authorId: PEOPLE.chloe, authorRole: 'learner', authorName: 'Chloé M.', game: 'memory',
      targetScore: 420, scopeKind: 'learner', scopeId: NORA, scopeName: 'Nora', schoolId: TILLEULS, createdAt: at, dueAt: due,
      status: 'open', closedAt: null, clientId: '00000000-0000-4000-8000-00000000ab02',
    }],
    entries: [{ challengeId: '00000000-0000-4000-8000-00000000ab01', learnerId: NORA, learnerName: 'Nora', status: 'pending', bestScore: null, playedAt: null }],
    words: [],
    days: past.map(([offset, solved, tries]) => ({ learnerId: NORA, day: pilotToday(offset), solved, tries })),
  };
}
const data = () => extensionState<GamesData>('games', seed);

// ---------------------------------------------------------------------------------------------------------------------
// Aides
// ---------------------------------------------------------------------------------------------------------------------

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (char) => (Number(char) ^ (Math.random() * 16) >> (Number(char) / 4)).toString(16)));
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function hash(text: string) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) { value ^= text.charCodeAt(index); value = Math.imul(value, 0x01000193) >>> 0; }
  return value;
}
/** Tirage reproductible (mulberry32). */
function random(seedValue: number) {
  let state = seedValue >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(items: readonly T[], next: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(next() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}
const translationKey = (value: string | null | undefined) => (value ?? '').normalize('NFC').trim().toLocaleLowerCase('fr').replace(/\s+/g, ' ');
const shortName = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.length < 2 ? words[0] ?? '' : `${words[0]} ${words[words.length - 1][0].toLocaleUpperCase('fr')}.`;
};
const parisParts = (date: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts(date).map((part) => [part.type, part.value]));
function periodStart(period: GamePeriod, at = new Date()): string {
  if (period === 'all') return '2000-01-01';
  const day = today();
  if (period === 'day') return day;
  const offset = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parisParts(at).weekday);
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - Math.max(0, offset));
  return date.toISOString().slice(0, 10);
}
function signal() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('linguacap:mock-signal', { detail: { kind: 'games' } }));
}
function requireLearner(actor: UserRec) {
  if (actor.role !== 'learner') throw forbidden('Les jeux se jouent avec un compte élève.');
}
function authorRole(actor: UserRec): 'learner' | 'teacher' {
  if (actor.role === 'learner' || actor.role === 'teacher') return actor.role;
  throw forbidden('Les défis sont réservés aux élèves et aux professeurs.');
}
const learnerSchool = (actor: UserRec) => {
  const school = gameSchoolOf(actor.id);
  return school && school.role === 'learner' ? school : null;
};

// ---------------------------------------------------------------------------------------------------------------------
// Contenus
// ---------------------------------------------------------------------------------------------------------------------

type Entry = Awaited<ReturnType<typeof gameEntries>>[number];
const readable = (entries: Entry[]) => {
  const seen = new Set<string>();
  return entries.filter((entry) => entry.word?.trim() && entry.translation?.trim()).filter((entry) => {
    const key = `${entry.article ?? ''} ${entry.word}`.toLocaleLowerCase('de');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
/** EVO-147 (GameContent.memoryPool) : textes assez courts pour une carte (mot 24, traduction 32, anglais 40 caractères). */
const memoryPool = (entries: Entry[]) => readable(entries).filter((entry) => entry.word.trim().length <= 24
  && entry.translation.trim().length <= 32 && (entry.translationEn?.trim().length ?? 0) <= 40);
/** EVO-147 (GameContent.memorySizes) : tailles de Paires cachées possibles (6, 8, 10 paires de traductions différentes). */
function memorySizesOf(entries: Entry[]): MemorySize[] {
  const count = new Set(memoryPool(entries).map((entry) => translationKey(entry.translation))).size;
  return memorySizes.filter((size) => size <= count);
}
/** EVO-147 (GameRules.memoryPairs) : taille demandée ; 400 pour un autre jeu ou une autre valeur. */
function memoryPairsOf(game: RoundGameId, value: unknown): number {
  if (value === undefined || value === null) return 6;
  if (game !== 'memory') throw invalid('pairs ne sert qu’à Paires cachées.');
  if (!memorySizes.includes(value as MemorySize)) throw invalid('Paires cachées : 6, 8 ou 10 paires.');
  return value as number;
}
const memoryLacking = (pairs: number) => `Pas encore assez de mots différents pour ${pairs} paires : choisissez moins de paires.`;
/** Tuiles de Paires cachées ; la tuile allemande garde le pluriel et le son du cours (EVO-147). */
function memoryItems(entries: Entry[], next: () => number, pairs = 6): ItemRec[] | null {
  const translations = new Set<string>();
  const chosen = shuffle(memoryPool(entries), next)
    .filter((entry) => !translations.has(translationKey(entry.translation)) && Boolean(translations.add(translationKey(entry.translation)))).slice(0, pairs);
  if (chosen.length < pairs) return null;
  const tiles = chosen.flatMap((entry, index) => [
    { id: '', word: entry.word, article: entry.article, translation: null, translationEn: null, lang: 'de' as const, tokens: null, pair: `p${index + 1}`,
      plural: entry.plural?.trim() || null, audio: entry.audio?.url ? entry.audio : null },
    { id: '', word: entry.translation, article: null, translation: null, translationEn: entry.translationEn, lang: 'fr' as const, tokens: null, pair: `p${index + 1}` },
  ]);
  return shuffle(tiles, next).map((tile, index) => ({ ...tile, id: `t${index + 1}` }));
}
/**
 * Der, die, das chrono (GameContent.articleItems) : noms sûrs seulement (mock-articles.ts) ; chaque nom garde son
 * pluriel, son son du cours et la règle sûre de son genre (EVO-147), servis à la fin seulement.
 */
function articleItems(entries: Entry[], next: () => number, max = 40): ItemRec[] | null {
  const nouns = articleNouns(readable(entries));
  if (nouns.length < 10) return null;
  const lexicon = genderLexicon(entries);
  return shuffle(nouns, next).slice(0, max).map((entry, index) => {
    const noun = entry.word.normalize('NFC').trim();
    const article = entry.article as 'der' | 'die' | 'das';
    return {
      id: `n${index + 1}`, word: noun, article: null, translation: entry.translation, translationEn: entry.translationEn, lang: null, tokens: null,
      answer: article, plural: /\p{L}/u.test(entry.plural ?? '') ? (entry.plural as string).normalize('NFC').trim() : null,
      explanation: genderRule(noun, article, lexicon), audio: entry.audio?.url ? entry.audio : null,
    };
  });
}
/**
 * Phrases d'exemple (GameContent.sentenceItems) : 4 à 10 mots, 160 caractères au plus ; EVO-147 : seulement celles dont
 * l'ordre attendu est le seul juste (mock-sentence-order.ts, comme SentenceOrder.java), avec la règle d'ordre des mots
 * quand elle est sûre (servie à la correction).
 */
function sentenceItems(entries: Entry[], next: () => number, max = 5): ItemRec[] | null {
  const seen = new Set<string>();
  const candidates = readable(entries).filter((entry) => {
    const words = (entry.example ?? '').trim().split(/\s+/).filter(Boolean);
    const key = (entry.example ?? '').trim().replace(/\s+/g, ' ');
    if (words.length < 4 || words.length > 10 || key.length > 160 || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const context = SentenceContext.of(entries, [...seen]);
  const pool = candidates.filter((entry) => analyseSentence((entry.example as string).trim().split(/\s+/), context).unique);
  if (pool.length < 3) return null;
  return shuffle(pool, next).slice(0, max).map((entry, index) => {
    const words = (entry.example as string).trim().split(/\s+/);
    let tokens = shuffle(words, next);
    for (let attempt = 0; attempt < 5 && tokens.join(' ') === words.join(' '); attempt++) tokens = shuffle(words, next);
    if (tokens.join(' ') === words.join(' ')) tokens = [...words.slice(1), words[0]];
    return {
      id: `s${index + 1}`, word: `${entry.article ? `${entry.article} ` : ''}${entry.word}`, article: null, translation: entry.translation,
      translationEn: entry.translationEn, lang: null, tokens: tokens.map((text, position) => ({ id: `k${position}`, text })), sentence: words.join(' '),
      explanation: sentenceRule(words, context),
    };
  });
}

/** EVO-147 (GameRules.sentenceText) : phrase écrite d'après l'ordre gardé d'un essai, ou null. */
function sentenceText(item: ItemRec, order: string[] | undefined): string | null {
  if (!order?.length) return null;
  const texts = order.map((id) => item.tokens?.find((token) => token.id === id)?.text);
  return texts.every(Boolean) ? texts.join(' ') : null;
}
/** EVO-147 (GameRules.sentencePoints) : 20 puis 10, 5 de moins avec l'indice ; 0 pour une phrase manquée. */
const sentencePoints = (index: number, hinted: boolean) => (index < 0 ? 0 : Math.max(0, (index === 0 ? 20 : 10) - (hinted ? SENTENCE_HINT_COST : 0)));

// EVO-158 : jeux de classement (cases, libellés et règles de SortGames ; éléments figés de mock-sort-bank.ts).
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const SORT_OPTIONS: Record<string, QuizChoice[]> = {
  genders: [{ id: 'der', label: 'der' }, { id: 'die', label: 'die' }, { id: 'das', label: 'das' }],
  plurals: [{ id: 'e', label: '-e' }, { id: 'umlaut-e', label: '¨-e' }, { id: 'er', label: '-er' }, { id: 'umlaut-er', label: '¨-er' },
    { id: 'en', label: '-(e)n' }, { id: 's', label: '-s' }, { id: 'none', label: 'sans terminaison' }, { id: 'umlaut', label: '¨ seul' }],
  preposition: [{ id: 'accusative', label: 'Accusatif' }, { id: 'dative', label: 'Datif' }, { id: 'genitive', label: 'Génitif' }, { id: 'mixed', label: 'Mixte : acc. ou dat.' }],
  cases: [{ id: 'accusative', label: 'Accusatif' }, { id: 'dative', label: 'Datif' }, { id: 'genitive', label: 'Génitif' }],
  separable: [{ id: 'separable', label: 'Séparable' }, { id: 'inseparable', label: 'Inséparable' }],
  auxiliary: [{ id: 'haben', label: 'haben' }, { id: 'sein', label: 'sein' }],
  strength: [{ id: 'weak', label: 'Faible' }, { id: 'strong', label: 'Fort' }, { id: 'mixed', label: 'Mixte' }],
};
const sortOptions = (game: SortGameId, kind: string | null) => (game === 'genders' || game === 'plurals' ? SORT_OPTIONS[game]
  : game === 'cases' ? SORT_OPTIONS[kind === 'preposition' ? 'preposition' : 'cases'] : SORT_OPTIONS[kind ?? 'separable']);
/** Secondes par élément (SortGames.seconds) et points perdus par erreur ou temps écoulé (SortGames.perWrong). */
export const sortSeconds = (game: SortGameId) => (game === 'genders' ? 12 : 15);
const sortPenalty = (game: SortGameId) => (game === 'genders' ? -5 : 0);
/**
 * Tirage d'un jeu de classement (SortGames.pick) : éléments figés des niveaux donnés, types d'éléments en alternance,
 * `wanted` au plus, `min` au moins ; null s'il en manque ou si une seule case sortirait.
 */
function sortItems(game: SortGameId, levels: string[], next: () => number, wanted = 12, min = 8): ItemRec[] | null {
  const blocks = new Map<string, ReturnType<typeof sortBank>>();
  const seen = new Set<string>();
  for (const level of levels) {
    for (const item of sortBank(level, game)) {
      const key = `${item.kind ?? ''}|${item.word.toLocaleLowerCase('de')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const block = item.kind ?? item.answer;
      blocks.set(block, [...(blocks.get(block) ?? []), item]);
    }
  }
  const queues = shuffle([...blocks.values()], next).map((list) => shuffle(list, next));
  const chosen: ReturnType<typeof sortBank> = [];
  while (chosen.length < wanted && queues.some((queue) => queue.length)) {
    for (const queue of queues) { const item = queue.shift(); if (item && chosen.length < wanted) chosen.push(item); }
  }
  if (chosen.length < min || new Set(chosen.map((item) => item.answer)).size < 2) return null;
  return shuffle(chosen, next).map((item, index) => ({
    id: `e${index + 1}`, word: item.word, article: item.article, translation: item.translation, translationEn: item.translationEn, lang: null,
    tokens: null, options: sortOptions(game, item.kind), kind: item.kind, context: item.context, correctIds: [item.answer], answer: item.answer,
    sentence: item.solution, explanation: item.explanation, example: item.example,
  }));
}
/** Niveaux d'un élève pour un jeu de classement seul : le sien et ceux d'avant (mots déjà vus dans ses cours). */
const levelsUpTo = (levelCode: string | null) => (levelCode ? LEVELS.slice(0, LEVELS.indexOf(levelCode) + 1) : []);
/** Correction d'un élément manqué (SortGames.expected) : la forme juste, précédée de la bonne case pour les pluriels et les verbes. */
function sortExpected(game: SortGameId, item: ItemRec): string | null {
  const label = game === 'plurals' || game === 'verbs' ? (item.options ?? []).find((option) => item.correctIds?.includes(option.id))?.label : null;
  return label && item.sentence ? `${label} · ${item.sentence}` : item.sentence ?? null;
}

// EVO-159 : jeux de grille (règles de GridGames, StadtLandFluss ; colonnes et tableaux figés de mock-grid-bank.ts).
/** Secondes d'une manche de Stadt, Land, Fluss ; réponses gardées jusqu'à 120,5 s. */
export const CATEGORY_SECONDS = 120;
/** Éléments d'une manche seule ou d'une partie en direct (GridGames.roundItems) et au moins (GridGames.minimum). */
export const gridRoundItems = (game: GridGameId) => (game === 'categories' ? 5 : game === 'conjugation' ? 4 : 3);
export const gridMinimum = (game: GridGameId) => (game === 'categories' ? 4 : 2);
/** Lettres jamais tirées (trop peu de noms des cours y commencent) ; mots au moins d'une colonne proposée. */
const RARE_LETTERS = new Set(['Q', 'X', 'Y', 'C', 'J']);
const MIN_COLUMN_WORDS = 8;
/** Forme comparable (GridGames.fold) : minuscules, ä ö ü ß ramenés à ae oe ue ss. */
const fold = (value: string) => value.toLocaleLowerCase('de').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
/** Texte nettoyé (GridGames.clean) : espaces réduits, ponctuation finale retirée. */
const clean = (value: string | null | undefined) => (value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().replace(/[.!?¡¿…;,]+$/, '').trim();
/** Première lettre d'un mot (Ä Ö Ü comptées comme A O U). */
const letterOf = (word: string) => {
  const first = word.normalize('NFC').charAt(0).toLocaleUpperCase('de');
  return first === 'Ä' ? 'A' : first === 'Ö' ? 'O' : first === 'Ü' ? 'U' : first;
};
/** Articles tolérés devant un mot de Stadt, Land, Fluss (GameRules.isArticle) : der, die, das. */
const ARTICLE_WORDS = new Set(['der', 'die', 'das']);
const entryText = (word: GridBankWord) => `${word.article} ${word.word}`;
const levelIndex = (levelCode: string | null) => (levelCode ? Math.min(3, LEVELS.indexOf(levelCode)) : -1);

/** Identité d'un mot des cours (Lexicon.identity) : texte comparable et article. */
const identityOf = (word: string, article: string | null) => `${keyOf(word)}|${article ?? ''}`;
/**
 * Lettre et colonnes d'une manche (StadtLandFluss.draw) : `wanted` colonnes, `min` au moins ; null sans lettre possible.
 * EVO-160 : un mot des cours masqué par l'équipe sort de sa colonne ; les mots du lexique de ce thème (équipe,
 * signalements acceptés, thèmes donnés à un mot des cours) s'ajoutent pour la lettre tirée.
 */
function categoryItems(levelCode: string | null, next: () => number, wanted: number, min: number): ItemRec[] | null {
  const index = levelIndex(levelCode);
  if (index < 0) return null;
  const { hidden } = columnExtras(levelCode, '');
  const open = gridCategories(index).filter((category) => category.words.length >= MIN_COLUMN_WORDS)
    .map((category) => ({ ...category, words: category.words.filter((word) => !hidden.has(identityOf(word.word, word.article))) }));
  if (open.length < min) return null;
  const byLetter = new Map<string, Map<string, number>>();
  for (const category of open) {
    for (const word of category.words) {
      const letter = letterOf(word.word);
      if (!/^[A-Z]$/.test(letter) || RARE_LETTERS.has(letter)) continue;
      const counts = byLetter.get(letter) ?? new Map<string, number>();
      counts.set(category.id, (counts.get(category.id) ?? 0) + 1);
      byLetter.set(letter, counts);
    }
  }
  let target = wanted;
  let letters: string[] = [];
  while (!letters.length && target >= min) {
    letters = [...byLetter.entries()].filter(([, counts]) => counts.size >= target).map(([letter]) => letter).sort();
    if (!letters.length) target--;
  }
  if (!letters.length) return null;
  const weights = letters.map((letter) => [...(byLetter.get(letter) as Map<string, number>).values()].reduce((sum, count) => sum + Math.min(count, 3), 0));
  let roll = Math.floor(next() * weights.reduce((sum, weight) => sum + weight, 0));
  let letter = letters[0];
  for (const [at, weight] of weights.entries()) { if (roll < weight) { letter = letters[at]; break; } roll -= weight; }
  const counts = byLetter.get(letter) as Map<string, number>;
  const rich = shuffle(open.filter((category) => (counts.get(category.id) ?? 0) >= 2).map((category) => category.id), next);
  const thin = shuffle(open.filter((category) => counts.get(category.id) === 1).map((category) => category.id), next);
  const kept = new Set([...rich, ...thin].slice(0, target));
  const items = open.filter((category) => kept.has(category.id)).map((category, at): ItemRec => {
    const words = category.words.filter((word) => letterOf(word.word) === letter).sort((a, b) => fold(a.word).localeCompare(fold(b.word)));
    const known = new Set(words.map((word) => fold(word.word)));
    const extra: GridBankWord[] = [];
    for (const entry of columnExtras(levelCode, category.id).extra) {
      if (!entry.article || letterOf(entry.word) !== letter || known.has(fold(entry.word))) continue;
      known.add(fold(entry.word));
      extra.push({ word: entry.word, article: entry.article, plural: entry.plural, translation: entry.translation ?? '', translationEn: entry.translationEn,
        level: Math.max(0, LEVELS.indexOf(entry.levelCode)) });
    }
    extra.sort((a, b) => fold(a.word).localeCompare(fold(b.word)));
    return {
      id: `k${at + 1}`, word: category.label, article: null, translation: category.translation, translationEn: category.translationEn, lang: null,
      tokens: null, kind: category.id, context: letter, grid: { words, ...(extra.length ? { extra } : {}) },
    };
  });
  return items.length >= min ? items : null;
}

/** Ordre des types de tableaux : choix au premier tour, puis ordre d'affichage (GridConjugation, GridDeclension). */
const TABLE_KINDS: Record<'conjugation' | 'declension', { pick: string[]; shown: string[] }> = {
  conjugation: { pick: ['preterite', 'perfect', 'principal', 'present'], shown: ['present', 'perfect', 'preterite', 'principal'] },
  declension: { pick: ['adjective', 'determiner', 'case', 'pronoun'], shown: ['case', 'pronoun', 'determiner', 'adjective'] },
};
/** Tableaux d'une manche : des types variés (un de chaque d'abord), `wanted` au plus, `min` au moins ; null s'il en manque. */
function tableItems(game: 'conjugation' | 'declension', levelCode: string | null, next: () => number, wanted: number, min: number): ItemRec[] | null {
  if (!levelCode) return null;
  const tables = gridTables(levelCode, game);
  const queues = new Map<string, typeof tables>();
  for (const table of shuffle(tables, next)) queues.set(table.kind, [...(queues.get(table.kind) ?? []), table]);
  const chosen: typeof tables = [];
  const words = new Set<string>();
  for (let pass = 0; chosen.length < wanted && [...queues.values()].some((queue) => queue.length); pass++) {
    for (const kind of pass ? TABLE_KINDS[game].shown : TABLE_KINDS[game].pick) {
      const queue = queues.get(kind) ?? [];
      // Un même verbe ou un même modèle une fois par manche.
      while (queue.length && words.has(`${queue[0].kind}|${queue[0].word}|${queue[0].context ?? ''}`)) queue.shift();
      const table = queue.shift();
      if (!table || chosen.length >= wanted) continue;
      words.add(`${table.kind}|${table.word}|${table.context ?? ''}`);
      chosen.push(table);
    }
  }
  if (chosen.length < min) return null;
  const shown = TABLE_KINDS[game].shown;
  return chosen.sort((a, b) => shown.indexOf(a.kind) - shown.indexOf(b.kind)).map((table, at) => ({
    id: `k${at + 1}`, word: table.word, article: null, translation: table.translation, translationEn: table.translationEn, lang: null, tokens: null,
    kind: table.kind, context: table.context, explanation: table.explanation, grid: { columns: table.columns, rows: table.rows },
  }));
}
function gridItems(game: GridGameId, levelCode: string | null, next: () => number, wanted = gridRoundItems(game), min = gridMinimum(game)) {
  return game === 'categories' ? categoryItems(levelCode, next, wanted, min) : tableItems(game, levelCode, next, wanted, min);
}
/** Cases à remplir d'un tableau (GridGames.inputs). */
const inputsOf = (item: ItemRec) => (item.grid?.rows ?? []).reduce((sum, row) => sum + row.cells.filter((cell) => !cell.given).length, 0);
/** Grille servie (GridGames.publicGrid) : cases sans réponse ni règle, sauf les cases données ; jamais les mots d'une colonne. */
function publicGrid(game: PlayedGameId, item: ItemRec): GameItem['grid'] {
  if (game === 'categories' || !item.grid?.rows) return undefined;
  return {
    columns: item.grid.columns,
    rows: item.grid.rows.map((row) => ({ label: row.label, hint: row.hint, hintEn: row.hintEn, cells: row.cells.map((cell) => (cell.given
      ? { id: cell.id, ...(cell.before ? { before: cell.before } : {}), answer: cell.answer, given: true }
      : { id: cell.id, ...(cell.before ? { before: cell.before } : {}) })) })),
  };
}

/** Mot accepté parmi ces mots (StadtLandFluss.accepted) : singulier ou pluriel, article facultatif, remarque si l'article est faux. */
function acceptedAmong(words: GridBankWord[], folded: string, article: string | null) {
  for (const entry of words) {
    const singular = fold(entry.word) === folded;
    const plural = Boolean(entry.plural) && fold(entry.plural as string) === folded;
    if (!singular && !plural) continue;
    const right = article === null || (singular && article === entry.article) || (plural && article === 'die');
    return { status: 'accepted' as const, entry, note: right ? null : `Attention à l’article : ${singular ? entryText(entry) : `die ${entry.plural}`}.` };
  }
  return null;
}
/**
 * Verdict d'un mot écrit dans une colonne (StadtLandFluss.judge, seule validation) : mots des cours de la colonne, puis
 * (EVO-160, 3 bis) mots du lexique LinguaKlar de ce thème, puis presque, sinon inconnu.
 */
export function judgeWord(item: ItemRec, typed: string | null | undefined): { status: 'empty' | 'letter' | 'accepted' | 'near' | 'unknown'; entry: GridBankWord | null; note: string | null } {
  const text = clean(typed);
  if (!text) return { status: 'empty', entry: null, note: null };
  const lower = text.toLocaleLowerCase('de');
  if (ARTICLE_WORDS.has(lower)) return { status: 'empty', entry: null, note: null };
  let article: string | null = null;
  let rest = lower;
  const space = lower.indexOf(' ');
  if (space > 0 && ARTICLE_WORDS.has(lower.slice(0, space))) { article = lower.slice(0, space); rest = lower.slice(space + 1).trim(); }
  if (!rest) return { status: 'empty', entry: null, note: null };
  const letter = item.context ?? '';
  if (letterOf(rest) !== letter) return { status: 'letter', entry: null, note: `Le mot doit commencer par la lettre ${letter}.` };
  const folded = fold(rest);
  const words = item.grid?.words ?? [];
  const lexicon = item.grid?.extra ?? [];
  const found = acceptedAmong(words, folded, article) ?? acceptedAmong(lexicon, folded, article);
  if (found) return found;
  const near = [...words, ...lexicon].find((entry) => {
    const target = fold(entry.word);
    const allowed = target.length >= 9 ? 2 : target.length >= 4 ? 1 : 0;
    return allowed > 0 && editDistance(folded, target) <= allowed;
  });
  if (near) return { status: 'near', entry: near, note: `Presque : ${entryText(near)}.` };
  return { status: 'unknown', entry: null, note: 'Ce mot n’est pas dans les mots des cours pour cette colonne.' };
}
function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const saved = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = saved;
    }
  }
  return row[b.length];
}
/** Réponses gardées de Stadt, Land, Fluss : première réponse non vide de chaque colonne, celles d'après 120,5 s ignorées. */
function categoryKept(round: RoundRec, answers: GameAnswer[], flags?: Set<string>) {
  const known = new Set(round.items.map((item) => item.id));
  const kept = new Map<string, GameAnswer>();
  for (const answer of answers) {
    if (!answer || !known.has(answer.itemId) || kept.has(answer.itemId) || typeof answer.answer !== 'string' || !clean(answer.answer)) continue;
    const at = Math.max(0, Number(answer.atMs) || 0);
    if (at > CATEGORY_SECONDS * 1000 + 500) { flags?.add('late'); continue; }
    kept.set(answer.itemId, { itemId: answer.itemId, answer: answer.answer, atMs: at });
  }
  return kept;
}
/** Case juste (GridGames.cellCorrect) : sans tenir compte des majuscules (sauf la politesse), ä ö ü ß ou ae oe ue ss. */
const polite = (form: string) => /^(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)( .*)?$/.test(form);
function cellCorrect(answer: string, typed: string | undefined, suffix: boolean) {
  if (typed === undefined) return false;
  let value = clean(typed);
  const target = clean(answer);
  if (suffix && value.startsWith('-')) value = value.slice(1).trim();
  if (!value || !target) return false;
  if (polite(target) && value[0] !== target[0]) return false;
  return fold(value) === fold(target);
}
/** Correction d'un tableau (GridGames.check) : chaque case, sa forme juste et sa règle courte si elle est fausse. */
function checkTable(item: ItemRec, typed: Record<string, string>) {
  const checks: CellCheck[] = [];
  let right = 0;
  for (const row of item.grid?.rows ?? []) {
    for (const cell of row.cells) {
      if (cell.given) continue;
      const text = typed[cell.id];
      const shown = text === undefined ? null : clean(text).slice(0, 40);
      const suffix = Boolean(cell.before && /\p{L}$/u.test(cell.before));
      const correct = cellCorrect(cell.answer, text, suffix);
      if (correct) right++;
      const capital = !correct && shown !== null && polite(clean(cell.answer)) && fold(shown) === fold(clean(cell.answer));
      const note = correct ? null : capital ? 'Forme de politesse : toujours avec une majuscule.' : cell.note;
      checks.push({ id: cell.id, correct, expected: cell.answer, ...(shown ? { given: shown } : {}), ...(note ? { note } : {}) });
    }
  }
  return { correct: right === checks.length && checks.length > 0, right, cells: checks.length, checks };
}
/** Réponses possibles d'une colonne, montrées à la fin (EVO-160 : mots du lexique de ce thème compris, dans l'ordre). */
const columnAnswers = (item: ItemRec): GridWord[] => [...(item.grid?.words ?? []), ...(item.grid?.extra ?? [])]
  .sort((a, b) => (item.grid?.extra?.length ? fold(a.word).localeCompare(fold(b.word)) : 0))
  .map((word) => ({ text: entryText(word), translation: word.translation, ...(word.translationEn ? { translationEn: word.translationEn } : {}) }));

// EVO-160 : jeux de lettres (règles de LetterGames ; lexique LinguaKlar du niveau, mock-lexicon.ts, figé au tirage).
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzäöüß';
/** Secondes de Moisson de mots ; propositions gardées jusqu'à 120,5 s. */
export const HARVEST_SECONDS = 120;
const HARVEST_CUTOFF_MS = HARVEST_SECONDS * 1000 + 500;
/** Secondes d'un tirage de Mot-fleuve. */
export const LONGEST_SECONDS = 40;
const ANAGRAM_ATTEMPTS = 2;
const MIN_LENGTH = 3;
const DRAW_LETTERS = 9;
const SEED_MIN = 7;
const SEED_MAX = 9;
const ANAGRAM_MIN = 4;
const ANAGRAM_MAX = 10;
const MAX_PROPOSALS = 80;
const MAX_ACCEPTED = 200;
const LONGEST_BONUS = 30;
const LETTER_UNKNOWN = 'Ce mot n’est pas (encore) dans le lexique LinguaKlar du niveau.';
/** Éléments d'une manche seule ou d'une partie en direct (LetterGames.roundItems) et au moins (LetterGames.minimum). */
export const letterRoundItems = (game: LetterGameId) => (game === 'letters' ? 1 : game === 'longest' ? 5 : 8);
export const letterMinimum = (game: LetterGameId) => (game === 'letters' ? 1 : game === 'longest' ? 2 : 3);

/** Lettres seules d'un mot (Lexicon.letters) : minuscules a à z, ä ö ü ß ; null sinon. */
const lettersOnly = (value: string | null | undefined) => {
  const lower = (value ?? '').normalize('NFC').trim().toLocaleLowerCase('de');
  return /^[a-zäöüß]+$/.test(lower) ? lower : null;
};
/** Nombre de chaque lettre d'un mot en lettres seules (Lexicon.counts) ; null pour un autre caractère. */
function countsOf(lower: string): number[] | null {
  const counts = new Array<number>(ALPHABET.length).fill(0);
  for (const letter of lower) {
    const index = ALPHABET.indexOf(letter);
    if (index < 0) return null;
    counts[index]++;
  }
  return counts;
}
const within = (part: number[], whole: number[]) => part.every((count, index) => count <= whole[index]);
/** ä pour « ae », ö pour « oe », ü pour « ue », ß pour « ss » (clavier sans trémas), sinon rien. */
const digraph = (letter: string, next: string) => (letter === 'a' && next === 'e' ? 'ä' : letter === 'o' && next === 'e' ? 'ö'
  : letter === 'u' && next === 'e' ? 'ü' : letter === 's' && next === 's' ? 'ß' : '');
function fitsFrom(typed: string, at: number, left: number[], exact: boolean): boolean {
  if (at === typed.length) return !exact || left.every((count) => count === 0);
  const letter = typed[at];
  const umlaut = digraph(letter, typed[at + 1] ?? ' ');
  if (umlaut) {
    const index = ALPHABET.indexOf(umlaut);
    if (left[index] > 0) {
      left[index]--;
      const fits = fitsFrom(typed, at + 2, left, exact);
      left[index]++;
      if (fits) return true;
    }
  }
  const index = ALPHABET.indexOf(letter);
  if (index < 0 || left[index] === 0) return false;
  left[index]--;
  const fits = fitsFrom(typed, at + 1, left, exact);
  left[index]++;
  return fits;
}
/** Le mot écrit se forme-t-il avec les lettres du tirage (Lexicon.fits) ? `exact` : toutes, chacune une fois. */
const fitsDraw = (typed: string, draw: number[] | null, exact: boolean) => Boolean(draw) && typed.length > 0 && typed.length <= 40
  && fitsFrom(typed, 0, [...(draw as number[])], exact);
/** Même mot (Lexicon.same) : identique, ou écrit ae oe ue ss à la place de ä ö ü ß de la forme. */
function sameWord(typed: string, form: string) {
  let i = 0;
  let j = 0;
  while (i < typed.length && j < form.length) {
    if (typed[i] === form[j]) { i++; j++; continue; }
    if (digraph(typed[i], typed[i + 1] ?? ' ') === form[j]) { i += 2; j++; continue; }
    return false;
  }
  return i === typed.length && j === form.length;
}
/** Points d'un mot de Moisson selon sa longueur (LetterGames.harvestPoints). */
export const harvestPoints = (letters: number) => (letters < MIN_LENGTH ? 0 : [10, 20, 30, 40, 60, 80][letters - MIN_LENGTH] ?? 100);
/** Points d'un mot de Mot-fleuve : 10 par lettre, 30 de plus pour le plus long mot possible. */
export const longestPoints = (letters: number, best: number) => (letters < MIN_LENGTH ? 0 : 10 * letters + (letters >= best ? LONGEST_BONUS : 0));
const wordsOf = (item: ItemRec) => item.letterWords ?? [];
const longestOf = (item: ItemRec) => wordsOf(item).reduce((best, word) => Math.max(best, word.letters.length), 0);
const articleIn = (text: string) => /^(der|die|das) /.exec(text)?.[1] ?? null;

interface Candidate { form: LetterForm; counts: number[] }
const letterWordOf = (form: LetterForm): LetterWord => ({ text: form.text, letters: form.letters, translation: form.translation,
  translationEn: form.translationEn, base: form.base });
/** Lettres d'un tirage, mélangées (jamais dans l'ordre du mot de base). */
function shuffledLetters(counts: number[], avoid: string | null, next: () => number) {
  const letters = counts.flatMap((count, index) => Array.from({ length: count }, () => ALPHABET[index]));
  let text = letters.join('');
  for (let attempt = 0; attempt < 12; attempt++) {
    text = shuffle(letters, next).join('');
    if (!avoid || !text.startsWith(avoid)) break;
  }
  return text;
}
/**
 * Lettres d'un tirage : celles du mot de base, complétées jusqu'à 9 par la lettre qui ajoute le plus de mots du lexique
 * à former (LetterGames.enrich ; aucune lettre ajoutée si elle n'en ajoute pas).
 */
function enrich(draw: number[], length: number, usable: Candidate[], next: () => number) {
  const order = [...ALPHABET].map((_, index) => index);
  for (let letters = length; letters < DRAW_LETTERS; letters++) {
    const gains = new Array<number>(ALPHABET.length).fill(0);
    for (const candidate of usable) {
      let missing = -1;
      let over = 0;
      for (let index = 0; index < ALPHABET.length && over <= 1; index++) {
        const lack = candidate.counts[index] - draw[index];
        if (lack > 0) { over += lack; missing = index; }
      }
      if (over === 1) gains[missing]++;
    }
    let best = -1;
    let bestGain = 0;
    for (const index of shuffle(order, next)) if (gains[index] > bestGain) { bestGain = gains[index]; best = index; }
    if (best < 0) break;
    draw[best]++;
  }
  return draw;
}
/** Tirages de Moisson ou de Mot-fleuve : un mot de base de 7 à 9 lettres par tirage (un mot des cours, sauf tout le niveau). */
function harvestItems(game: LetterGameId, candidates: Candidate[], wanted: number, minWords: number, next: () => number, wholeLevel: boolean) {
  const seeds = shuffle(candidates.filter((candidate) => (wholeLevel || candidate.form.course) && candidate.form.letters.length >= SEED_MIN
    && candidate.form.letters.length <= SEED_MAX), next);
  if (!seeds.length) return null;
  const usable = candidates.filter((candidate) => candidate.form.letters.length >= MIN_LENGTH && candidate.form.letters.length <= DRAW_LETTERS);
  const items: ItemRec[] = [];
  const used = new Set<string>();
  let tries = 0;
  for (const seed of seeds) {
    if (items.length >= wanted || tries >= 40 * wanted) break;
    tries++;
    const draw = enrich([...seed.counts], seed.form.letters.length, usable, next);
    const key = draw.join(',');
    if (used.has(key)) continue;
    used.add(key);
    const accepted = usable.filter((candidate) => within(candidate.counts, draw));
    if (accepted.length < minWords) continue;
    accepted.sort((a, b) => b.form.letters.length - a.form.letters.length || fold(a.form.letters).localeCompare(fold(b.form.letters)));
    items.push({
      id: '', word: null, article: null, translation: null, translationEn: null, lang: null, tokens: null, kind: game,
      context: shuffledLetters(draw, seed.form.letters, next), sentence: seed.form.text,
      letterWords: accepted.slice(0, MAX_ACCEPTED).map((candidate) => letterWordOf(candidate.form)),
    });
  }
  return items;
}
/** Mots de Lettres mêlées : mots des cours de 4 à 10 lettres (formes de base), jamais deux fois les mêmes lettres. */
function anagramItems(candidates: Candidate[], wanted: number, next: () => number, wholeLevel: boolean) {
  const targets = shuffle(candidates.filter((candidate) => (wholeLevel || candidate.form.course) && candidate.form.lemma
    && candidate.form.letters.length >= ANAGRAM_MIN && candidate.form.letters.length <= ANAGRAM_MAX && new Set(candidate.form.letters).size >= 3), next);
  const items: ItemRec[] = [];
  const used = new Set<string>();
  for (const target of targets) {
    if (items.length >= wanted) break;
    const key = target.counts.join(',');
    if (used.has(key)) continue;
    used.add(key);
    const words = [letterWordOf(target.form), ...candidates.filter((other) => other !== target && other.counts.join(',') === key).map((other) => letterWordOf(other.form))];
    const letters = shuffledLetters(target.counts, target.form.letters, next);
    if (letters === target.form.letters) continue;
    items.push({
      id: '', word: null, article: (target.form.article as ItemRec['article']) ?? null, translation: target.form.translation,
      translationEn: target.form.translationEn, lang: null, tokens: null, kind: target.form.partOfSpeech, context: letters, sentence: target.form.text,
      letterWords: words,
    });
  }
  return items;
}
/**
 * Tirage d'une manche d'un jeu de lettres (LetterGames.draw) sur le lexique du niveau (et des niveaux d'avant) : `wanted`
 * éléments au plus, `min` au moins ; null si le lexique n'en donne pas assez. Le lexique du simulateur se lit d'abord
 * (`loadCourseLibrary`, au plus une fois).
 */
function letterItems(game: LetterGameId, levelCode: string | null, next: () => number, wanted = letterRoundItems(game), min = letterMinimum(game),
  wholeLevel = false): ItemRec[] | null {
  if (!levelCode) return null;
  const candidates: Candidate[] = letterLexicon(levelCode).flatMap((form) => {
    const counts = countsOf(form.letters);
    return counts ? [{ form, counts }] : [];
  });
  const items = game === 'anagrams' ? anagramItems(candidates, wanted, next, wholeLevel)
    : harvestItems(game, candidates, wanted, game === 'letters' ? 6 : 4, next, wholeLevel);
  if (!items || items.length < Math.max(1, min)) return null;
  return items.map((item, at) => ({ ...item, id: `l${at + 1}` }));
}
/** Points au plus (LetterGames.maxScore) : tous les mots possibles, le plus long de chaque tirage, 20 par mot. */
function letterMaxScore(game: LetterGameId, items: ItemRec[]) {
  return items.reduce((sum, item) => sum + (game === 'letters' ? wordsOf(item).reduce((total, word) => total + harvestPoints(word.letters.length), 0)
    : game === 'longest' ? longestPoints(longestOf(item), longestOf(item)) : 20), 0);
}
function letterRules(game: LetterGameId, items: ItemRec[]) {
  const maxScore = letterMaxScore(game, items);
  if (game === 'letters') return { maxScore, perCorrect: 10, perWrong: 0, attempts: null, timeLimitSeconds: HARVEST_SECONDS };
  if (game === 'longest') return { maxScore, perCorrect: 10, perWrong: 0, attempts: 1, timeLimitSeconds: null, questionSeconds: LONGEST_SECONDS };
  return { maxScore, perCorrect: 20, perWrong: 0, attempts: ANAGRAM_ATTEMPTS, timeLimitSeconds: null };
}
/** But montré (LetterGames.goal) : mots possibles (Moisson), lettres du plus long mot possible (Mot-fleuve). */
const letterGoal = (game: LetterGameId, item: ItemRec) => (game === 'letters' ? wordsOf(item).length : game === 'longest' ? longestOf(item) : null);

type LetterVerdict = { status: 'accepted' | 'empty' | 'short' | 'letters' | 'unknown'; entry: LetterWord | null; note: string | null };
/**
 * Seule validation d'un mot écrit dans un jeu de lettres (LetterGames.judge), dans cet ordre : vide (ou article seul) ;
 * autre chose que des lettres, moins de 3 lettres ; lettres absentes du tirage (Lettres mêlées : toutes, chacune une
 * fois) ; mot du lexique figé au tirage (sans majuscules, article facultatif, ä ö ü ß ou ae oe ue ss) ; sinon inconnu.
 */
export function judgeLetters(game: LetterGameId, item: ItemRec, typed: string | null | undefined): LetterVerdict {
  const text = clean(typed);
  if (!text) return { status: 'empty', entry: null, note: null };
  let lower = text.toLocaleLowerCase('de');
  if (ARTICLE_WORDS.has(lower)) return { status: 'empty', entry: null, note: null };
  let article: string | null = null;
  const space = lower.indexOf(' ');
  if (space > 0 && ARTICLE_WORDS.has(lower.slice(0, space))) { article = lower.slice(0, space); lower = lower.slice(space + 1).trim(); }
  const exact = game === 'anagrams';
  const letters = lettersOnly(lower);
  if (!letters) return { status: 'letters', entry: null, note: 'Un seul mot, écrit avec les lettres du tirage (sans espace ni trait d’union).' };
  if (!exact && letters.length < MIN_LENGTH) return { status: 'short', entry: null, note: 'Au moins 3 lettres.' };
  if (!fitsDraw(letters, countsOf(item.context ?? ''), exact)) {
    return { status: 'letters', entry: null, note: exact ? 'Utilisez toutes les lettres, chacune une fois.'
      : 'Ce mot ne se forme pas avec ces lettres (chacune autant de fois qu’elle est tirée).' };
  }
  for (const entry of wordsOf(item)) {
    if (!sameWord(letters, entry.letters)) continue;
    const written = articleIn(entry.text);
    return { status: 'accepted', entry, note: article && written && article !== written ? `Attention à l’article : ${entry.text}.` : null };
  }
  return { status: 'unknown', entry: null, note: exact ? 'Ce n’est pas le mot attendu, ni un autre mot du lexique LinguaKlar avec ces lettres.' : LETTER_UNKNOWN };
}
/** Texte d'une proposition, nettoyé et raccourci (null s'il est vide). */
const shownOf = (typed: string | null | undefined) => clean(typed).slice(0, 40) || null;
function proposalOf(shown: string | null, verdict: LetterVerdict, points: number): LetterProposal {
  return { ...(shown ? { text: shown } : {}), status: verdict.status, ...(verdict.entry ? { word: verdict.entry.text } : {}), points,
    ...(verdict.note ? { note: verdict.note } : {}), ...(verdict.status === 'unknown' ? { reportable: true } : {}) };
}
/** Élément clos (LetterGames.closed) : Mot-fleuve répondu ; Lettres mêlées trouvé, passé ou à court d'essais. */
function letterClosed(game: LetterGameId, list: AttemptRec[]) {
  if (game === 'letters') return list.length >= MAX_PROPOSALS;
  if (!list.length) return false;
  if (game === 'longest') return true;
  return list.some((attempt) => attempt.correct || attempt.status === 'pass') || list.length >= ANAGRAM_ATTEMPTS;
}
/** Solution d'un élément : les plus longs mots possibles (3 au plus), le mot attendu avec son article. */
function letterSolution(game: LetterGameId, item: ItemRec) {
  if (game === 'anagrams') return item.sentence ?? null;
  const best = longestOf(item);
  const texts = wordsOf(item).filter((word) => word.letters.length === best).slice(0, 3).map((word) => word.text);
  return texts.length ? texts.join(', ') : null;
}
interface LetterTurn { proposal: LetterProposal; kept: boolean; correct: boolean; points: number; attemptsLeft: number; solution: string | null }
/** Coup joué (LetterGames.turn) ; une faute de frappe (lettres absentes, moins de 3 lettres) ne coûte pas d'essai. */
function letterTurn(game: LetterGameId, item: ItemRec, list: AttemptRec[], typed: string | null, elapsedMs: number): LetterTurn {
  if (game === 'letters') {
    if (elapsedMs > HARVEST_CUTOFF_MS) throw conflict('Le temps de la moisson est écoulé : terminez la partie.');
    if (list.length >= MAX_PROPOSALS) throw conflict('Vous avez fait le plein de propositions pour ce tirage.');
    const shown = shownOf(typed);
    if (!shown) throw invalid('Écrivez un mot (word).');
    const verdict = judgeLetters(game, item, typed);
    if (verdict.status !== 'accepted' && verdict.status !== 'unknown') {
      return { proposal: { text: shown, status: verdict.status, points: 0, ...(verdict.note ? { note: verdict.note } : {}) }, kept: false, correct: false,
        points: 0, attemptsLeft: 0, solution: null };
    }
    if (verdict.entry) {
      const key = verdict.entry.letters;
      for (const attempt of list) {
        const before = judgeLetters(game, item, attempt.word ?? '');
        if (before.entry?.letters === key) {
          return { proposal: { text: shown, status: 'found', word: verdict.entry.text, points: 0, note: 'Déjà trouvé.' }, kept: false, correct: false,
            points: 0, attemptsLeft: 0, solution: null };
        }
      }
    }
    const points = verdict.entry ? harvestPoints(verdict.entry.letters.length) : 0;
    return { proposal: proposalOf(shown, verdict, points), kept: true, correct: Boolean(verdict.entry), points, attemptsLeft: 0, solution: null };
  }
  if (letterClosed(game, list)) throw conflict(game === 'longest' ? 'Ce tirage a déjà sa réponse.' : 'Ce mot est déjà corrigé.');
  const shown = shownOf(typed);
  if (!shown) {
    // Temps écoulé (Mot-fleuve) ou « je passe » (Lettres mêlées) : l'élément se clôt sans point.
    return { proposal: { status: 'pass', points: 0 }, kept: true, correct: false, points: 0, attemptsLeft: 0, solution: letterSolution(game, item) };
  }
  const verdict = judgeLetters(game, item, typed);
  if (verdict.status === 'empty' || verdict.status === 'short' || verdict.status === 'letters') {
    return { proposal: { text: shown, status: verdict.status, points: 0, ...(verdict.note ? { note: verdict.note } : {}) }, kept: false, correct: false,
      points: 0, attemptsLeft: game === 'longest' ? 1 : ANAGRAM_ATTEMPTS - list.length, solution: null };
  }
  const accepted = verdict.status === 'accepted';
  if (game === 'longest') {
    const points = accepted && verdict.entry ? longestPoints(verdict.entry.letters.length, longestOf(item)) : 0;
    return { proposal: proposalOf(shown, verdict, points), kept: true, correct: accepted, points, attemptsLeft: 0, solution: letterSolution(game, item) };
  }
  const used = list.length + 1;
  const points = accepted ? (used === 1 ? 20 : used === 2 ? 10 : 0) : 0;
  const left = accepted ? 0 : ANAGRAM_ATTEMPTS - used;
  return { proposal: proposalOf(shown, verdict, points), kept: true, correct: accepted, points, attemptsLeft: left,
    solution: accepted || left === 0 ? letterSolution(game, item) : null };
}
/** Coups gardés d'un élément, rejugés (les points ne se relisent jamais), dans l'ordre du temps. */
function letterPlayed(game: LetterGameId, item: ItemRec, list: AttemptRec[], flags: Set<string>) {
  const played: { at: number; typed: string | null; verdict: LetterVerdict | null }[] = [];
  for (const attempt of list) {
    const at = Math.max(0, Number(attempt.atMs) || 0);
    if (game === 'letters' && at > HARVEST_CUTOFF_MS) { flags.add('late'); continue; }
    const typed = typeof attempt.word === 'string' ? attempt.word : null;
    played.push({ at, typed, verdict: attempt.status === 'pass' || typed === null ? null : judgeLetters(game, item, typed) });
    if (game === 'letters' && played.length >= MAX_PROPOSALS) break;
  }
  return played.sort((a, b) => a.at - b.at);
}
/**
 * Bilan d'une manche de lettres (LetterGames.outcome) : Moisson — points de chaque mot trouvé une fois, mots possibles
 * avec ceux trouvés ; Mot-fleuve — points du mot de chaque tirage ; Lettres mêlées — 20 points au premier essai, 10 au
 * second. Trop rapide : moins de 250 ms entre deux mots acceptés.
 */
function letterOutcome(round: RoundRec, durationMs: number, flags: Set<string>): Outcome {
  const game = round.game as LetterGameId;
  const instants: number[] = [];
  let score = 0;
  let correct = 0;
  let total = 0;
  const details: GameDetail[] = [];
  const shownWord = (word: LetterWord, points: number | null, found: boolean): GridWord => ({ text: word.text, translation: word.translation,
    ...(word.translationEn ? { translationEn: word.translationEn } : {}), ...(word.base ? { base: word.base } : {}), ...(points !== null ? { points } : {}),
    ...(found ? { found: true } : {}) });
  for (const item of round.items) {
    const played = letterPlayed(game, item, round.attempts[item.id] ?? [], flags);
    const proposals: LetterProposal[] = [];
    let reportable = false;
    if (game === 'letters') {
      const found = new Set<string>();
      let points = 0;
      for (const move of played) {
        const verdict = move.verdict;
        if (!verdict) continue;
        if (verdict.entry && found.has(verdict.entry.letters)) continue;
        const value = verdict.entry ? harvestPoints(verdict.entry.letters.length) : 0;
        if (verdict.entry) { found.add(verdict.entry.letters); points += value; instants.push(move.at); }
        reportable ||= verdict.status === 'unknown';
        proposals.push(proposalOf(shownOf(move.typed), verdict, value));
      }
      score += points;
      correct += found.size;
      total += wordsOf(item).length;
      details.push({ itemId: item.id, correct: found.size > 0, expected: letterSolution(game, item), points,
        answers: wordsOf(item).map((word) => shownWord(word, harvestPoints(word.letters.length), found.has(word.letters))), words: proposals,
        ...(reportable ? { reportable: true } : {}) });
      continue;
    }
    total++;
    let points = 0;
    let right = false;
    let used = 0;
    let given: string | null = null;
    let note: string | null = null;
    for (const move of played) {
      used++;
      given = shownOf(move.typed);
      const verdict = move.verdict;
      if (!verdict) { proposals.push({ status: 'pass', points: 0 }); break; }
      note = verdict.note;
      reportable ||= verdict.status === 'unknown';
      const accepted = verdict.status === 'accepted' && verdict.entry;
      const value = game === 'longest' ? (accepted ? longestPoints((verdict.entry as LetterWord).letters.length, longestOf(item)) : 0)
        : accepted ? (used === 1 ? 20 : used === 2 ? 10 : 0) : 0;
      proposals.push(proposalOf(given, verdict, value));
      if (accepted) { right = true; points = value; instants.push(move.at); }
      if (right || game === 'longest' || used >= ANAGRAM_ATTEMPTS) break;
    }
    score += points;
    if (right) correct++;
    const best = longestOf(item);
    const possible = (game === 'longest' ? wordsOf(item).slice(0, 12) : wordsOf(item))
      .map((word) => shownWord(word, game === 'longest' ? longestPoints(word.letters.length, best) : null, false));
    details.push({ itemId: item.id, correct: right, expected: letterSolution(game, item), ...(given ? { given } : {}), ...(note ? { note } : {}), points,
      answers: possible, words: proposals, ...(reportable ? { reportable: true } : {}) });
  }
  tooFast(instants, flags);
  return { score, maxScore: letterMaxScore(game, round.items), correct, total, durationMs, flags: [...flags] as GameResult['flags'], details };
}
/** Lettres en capitales séparées (ß reste ß), pour l'aperçu d'un défi. */
const spaced = (letters: string) => [...letters].map((letter) => (letter === 'ß' ? letter : letter.toLocaleUpperCase('de'))).join(' ');

/** Vue du joueur : jamais le corrigé (article à deviner, phrase juste, paire). */
function itemView(game: PlayedGameId, item: ItemRec, live = false): GameItem {
  const { id, word, article, translation, translationEn, lang, tokens } = item;
  if (game === 'quiz') return { id, word, article: null, translation: null, translationEn: null, lang: null, pair: null, tokens: null, options: item.options ?? [] };
  if (isSortGame(game)) {
    return { id, word, article: game === 'plurals' ? article : null, translation, translationEn, lang: null, pair: null, tokens: null,
      options: item.options ?? [], kind: item.kind ?? null, context: item.context ?? null };
  }
  if (isGridGame(game)) {
    const grid = publicGrid(game, item);
    return { id, word, article: null, translation, translationEn, lang: null, pair: null, tokens: null, options: null, kind: item.kind ?? null,
      context: item.context ?? null, ...(grid ? { grid } : {}) };
  }
  // EVO-160 (LetterGames.view) : lettres du tirage et but ; Lettres mêlées : traduction, article et nature pour indices.
  if (isLetterGame(game)) {
    const anagram = game === 'anagrams';
    return { id, word: null, article: anagram ? article : null, translation: anagram ? translation : null, translationEn: anagram ? translationEn : null,
      lang: null, pair: null, tokens: null, options: null, kind: anagram ? item.kind ?? null : null, context: item.context ?? null, goal: letterGoal(game, item) };
  }
  // EVO-147 : pluriel et son du cours sur la tuile allemande (absents sinon).
  if (game === 'memory') {
    return { id, word, article: lang === 'de' ? article : null, translation: null, translationEn: lang === 'fr' ? translationEn : null, lang, pair: item.pair ?? null, tokens: null,
      ...(lang === 'de' && item.plural ? { plural: item.plural } : {}), ...(lang === 'de' && item.audio?.url ? { audio: item.audio } : {}) };
  }
  // EVO-147 (GameRules.view) : Contre-la-montre sert la nature du mot (traductions fausses vraisemblables).
  if (game === 'speed') return { id, word, article, translation, translationEn, lang: null, pair: null, tokens, ...(item.partOfSpeech ? { kind: item.partOfSpeech } : {}) };
  // EVO-147 : Écoute et Écrire le mot servent la nature du mot et le son du cours (GameResource.withSounds), pas en direct.
  if (game === 'listening' || game === 'typing') {
    return { id, word, article, translation, translationEn, lang: null, pair: null, tokens, ...(item.partOfSpeech ? { kind: item.partOfSpeech } : {}),
      ...(!live && item.audio?.url ? { audio: item.audio } : {}) };
  }
  return { id, word, article: game === 'articles' || game === 'sentence' ? null : article, translation, translationEn, lang: null, pair: null, tokens };
}
const timed = (game: PlayedGameId) => game === 'speed' || game === 'articles';
/** Limite d'une manche (GameRules.timeLimitSeconds) : 60 s chronométré, 120 s pour Stadt, Land, Fluss (EVO-159), sinon null. */
const limitSeconds = (game: PlayedGameId) => (game === 'categories' ? CATEGORY_SECONDS : game === 'letters' ? HARVEST_SECONDS : timed(game) ? 60 : null);
/** Secondes par question du quiz d'un défi (GameRules.QUIZ_SECONDS). */
export const QUIZ_SECONDS = 20;
function rulesOf(game: PlayedGameId, count: number) {
  if (timed(game)) return { maxScore: 10 * count, perCorrect: 10, perWrong: -5, attempts: null, timeLimitSeconds: 60 };
  // EVO-147 : score ramené à six paires, 600 au plus quelle que soit la taille du plateau.
  if (game === 'memory') return { maxScore: 600, perCorrect: 100, perWrong: -10, attempts: null, timeLimitSeconds: null };
  if (game === 'sentence') return { maxScore: 20 * count, perCorrect: 20, perWrong: 0, attempts: 2, timeLimitSeconds: null };
  if (game === 'mystery') return { maxScore: 600, perCorrect: 100, perWrong: 0, attempts: 6, timeLimitSeconds: null };
  if (game === 'quiz') return { maxScore: 10 * count, perCorrect: 10, perWrong: 0, attempts: 1, timeLimitSeconds: null, questionSeconds: QUIZ_SECONDS };
  if (isSortGame(game)) return { maxScore: 10 * count, perCorrect: 10, perWrong: sortPenalty(game), attempts: 1, timeLimitSeconds: null, questionSeconds: sortSeconds(game) };
  // EVO-159 : 10 points par mot accepté en 120 s ; tableaux : 10 par case juste (count : cases à remplir), corrigés une fois.
  if (game === 'categories') return { maxScore: 10 * count, perCorrect: 10, perWrong: 0, attempts: null, timeLimitSeconds: CATEGORY_SECONDS };
  if (isTableGame(game)) return { maxScore: 10 * count, perCorrect: 10, perWrong: 0, attempts: 1, timeLimitSeconds: null };
  return { maxScore: 10 * count, perCorrect: 10, perWrong: 0, attempts: null, timeLimitSeconds: null };
}
/** Une réponse par élément, corrigée tout de suite (quiz d'un défi, jeux de classement). */
const choiceGame = (game: PlayedGameId) => game === 'quiz' || isSortGame(game);
/** Règles d'une manche d'après ses éléments : les tableaux comptent leurs cases (EVO-159), les autres leurs éléments. */
const roundRules = (game: PlayedGameId, items: ItemRec[]) => (isLetterGame(game) ? letterRules(game, items)
  : rulesOf(game, isTableGame(game) ? items.reduce((sum, item) => sum + inputsOf(item), 0) : items.length));
/**
 * Phrases closes (juste, ou deux essais), questions répondues, éléments rangés et tableaux corrigés : reprise d'une manche
 * (GameResource.closed).
 */
function closedOf(round: RoundRec): string[] {
  const game = round.game;
  if (isLetterGame(game)) return round.items.filter((item) => letterClosed(game, round.attempts[item.id] ?? [])).map((item) => item.id);
  if (round.game !== 'sentence' && round.game !== 'articles' && !choiceGame(round.game) && !isTableGame(round.game)) return [];
  return round.items.filter((item) => {
    const tries = round.attempts[item.id] ?? [];
    return tries.length > 0 && (choiceGame(round.game) || isTableGame(round.game) || tries.some((attempt) => attempt.correct) || tries.length >= 2);
  }).map((item) => item.id);
}
function roundView(round: RoundRec): GameRound {
  const challenge = round.challengeId ? data().challenges.find((item) => item.id === round.challengeId) : null;
  return {
    id: round.id, game: round.game, status: round.status, startedAt: round.startedAt, expiresAt: round.expiresAt,
    timeLimitSeconds: limitSeconds(round.game), serverTime: now(), items: round.items.map((item) => itemView(round.game, item, Boolean(round.matchId))),
    rules: roundRules(round.game, round.items), challenge: challenge ? { challengeId: challenge.id, targetScore: challenge.targetScore } : null,
    closed: closedOf(round),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Notation (comme GameRules.java)
// ---------------------------------------------------------------------------------------------------------------------

interface Outcome {
  score: number; maxScore: number; correct: number; total: number; durationMs: number; flags: GameResult['flags']; details: GameDetail[];
  /** EVO-147, Paires cachées : coups joués et coups de pouce pris. Der, die, das chrono : meilleure série. */
  moves?: number; hints?: number; bestStreak?: number;
}
export const MEMORY_HINT = 'hint';
/**
 * Paires rejouées (GameRules.memoryReplay) : coups de deux tuiles distinctes encore cachées ; EVO-147 : « hint », coup de
 * pouce compté après trois coups manqués d'affilée (depuis la dernière paire ou le dernier coup de pouce), ignoré sinon.
 */
export function memoryReplay(items: { id: string; pair?: string | null }[], answers: GameAnswer[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const allPairs = new Set(items.map((item) => item.pair)).size;
  const matched = new Set<string>();
  const found = new Set<string>();
  const moves: boolean[] = [];
  const times: number[] = [];
  let hints = 0;
  let missed = 0;
  let first: string | null = null;
  for (const flip of answers) {
    if (flip?.itemId === MEMORY_HINT) {
      if (missed >= 3 && found.size < allPairs) { hints++; missed = 0; }
      continue;
    }
    const tile = byId.get(flip?.itemId);
    if (!tile || matched.has(tile.id)) continue;
    if (first === null) { first = tile.id; continue; }
    if (first === tile.id) continue;
    times.push(Math.max(0, Number(flip.atMs) || 0));
    const other = byId.get(first) as { id: string; pair?: string | null };
    const pair = Boolean(other.pair) && other.pair === tile.pair;
    if (pair) { matched.add(other.id); matched.add(tile.id); found.add(tile.pair as string); }
    moves.push(pair);
    missed = pair ? 0 : missed + 1;
    first = null;
  }
  let streak = 0;
  for (let index = moves.length - 1; index >= 0 && moves[index]; index--) streak++;
  return { found, moves, times, hints, streak };
}
/** GameRules.memoryScore : max(0, 100·paires − 10·coups manqués − 20·coups de pouce − ⌊s/2⌋) × 6 / paires du plateau. */
export const memoryScore = (pairs: number, found: number, moves: number, hints: number, durationMs: number) =>
  (pairs <= 0 ? 0 : Math.floor(Math.max(0, 100 * found - 10 * (moves - found) - 20 * hints - Math.floor(durationMs / 2000)) * 6 / pairs));

function tooFast(instants: number[], flags: Set<string>) {
  let previous = 0;
  for (const at of [...instants].sort((a, b) => a - b)) {
    if (at - previous < 250) { flags.add('too_fast'); return; }
    previous = at;
  }
}
function duration(game: PlayedGameId, declared: unknown, elapsed: number, flags: Set<string>) {
  const value = typeof declared === 'number' ? declared : elapsed;
  if (!Number.isInteger(value) || value < 0 || value > 3_600_000) throw invalid('durationMs : de 0 à 3 600 000.');
  let kept = value;
  if (value > elapsed + 2000) { flags.add('clock'); kept = elapsed + 2000; }
  const limit = limitSeconds(game);
  return limit ? Math.min(kept, limit * 1000) : kept;
}
function scoreRound(round: RoundRec, answers: GameAnswer[], declared: unknown, elapsed: number): Outcome {
  const flags = new Set<string>();
  const durationMs = duration(round.game, declared, elapsed, flags);
  const items = round.items;
  if (isLetterGame(round.game)) return letterOutcome(round, durationMs, flags);
  if (round.game === 'quiz') {
    // Quiz d'un défi (GameRules.quizOutcome) : la première réponse vérifiée de chaque question, 10 points si juste.
    let correct = 0;
    const instants: number[] = [];
    const details = items.map((item) => {
      const first = (round.attempts[item.id] ?? [])[0];
      if (first) instants.push(first.atMs);
      if (first?.correct) correct++;
      return { itemId: item.id, correct: Boolean(first?.correct), expected: first?.correct ? null : quizExpected(item) };
    });
    tooFast(instants, flags);
    return { score: 10 * correct, maxScore: 10 * items.length, correct, total: items.length, durationMs, flags: [...flags] as GameResult['flags'], details };
  }
  if (isSortGame(round.game)) {
    // Jeux de classement (GameRules.choiceOutcome) : la réponse de chaque élément, 10 si juste, la pénalité du jeu si fausse
    // ou temps écoulé (Genre avancé : −5) ; un élément sans réponse ne compte pas ; jamais sous zéro.
    let correct = 0;
    let wrong = 0;
    const instants: number[] = [];
    const details = items.map((item) => {
      const first = (round.attempts[item.id] ?? [])[0];
      if (first) { instants.push(first.atMs); if (first.correct) correct++; else wrong++; }
      return { itemId: item.id, correct: Boolean(first?.correct), expected: first?.correct ? null : sortExpected(round.game as SortGameId, item) };
    });
    tooFast(instants, flags);
    return { score: Math.max(0, 10 * correct + sortPenalty(round.game) * wrong), maxScore: 10 * items.length, correct, total: items.length,
      durationMs, flags: [...flags] as GameResult['flags'], details };
  }
  if (isTableGame(round.game)) {
    // Tableaux (GridGames.tableOutcome) : la correction gardée de chaque tableau, 10 points par case juste.
    let right = 0;
    let cells = 0;
    const instants: number[] = [];
    const details = items.map((item) => {
      cells += inputsOf(item);
      const first = (round.attempts[item.id] ?? [])[0];
      if (first) instants.push(first.atMs);
      const check = checkTable(item, first?.cells ?? {});
      right += check.right;
      return { itemId: item.id, correct: check.correct, expected: null, points: 10 * check.right, cells: check.checks };
    });
    tooFast(instants, flags);
    return { score: 10 * right, maxScore: 10 * cells, correct: right, total: cells, durationMs, flags: [...flags] as GameResult['flags'], details };
  }
  if (round.game === 'categories') {
    // Stadt, Land, Fluss (StadtLandFluss.outcome) : 10 points par mot accepté ; trop rapide entre deux mots acceptés.
    const kept = categoryKept(round, answers, flags);
    let correct = 0;
    const instants: number[] = [];
    const details = items.map((item) => {
      const answer = kept.get(item.id);
      const typed = typeof answer?.answer === 'string' ? answer.answer : null;
      const verdict = judgeWord(item, typed);
      const accepted = verdict.status === 'accepted';
      if (accepted) { correct++; instants.push(answer?.atMs ?? 0); }
      const given = typed === null ? '' : clean(typed).slice(0, 40);
      // EVO-160 : un mot de la bonne lettre refusé (inconnu ou presque) peut se signaler « ce mot existe ».
      const reportable = Boolean(given) && (verdict.status === 'unknown' || verdict.status === 'near');
      return {
        itemId: item.id, correct: accepted, expected: !accepted && verdict.entry ? entryText(verdict.entry) : null, ...(given ? { given } : {}),
        ...(verdict.note ? { note: verdict.note } : {}), points: accepted ? 10 : 0, answers: columnAnswers(item), ...(reportable ? { reportable: true } : {}),
      };
    });
    tooFast(instants, flags);
    round.answers = [...kept.values()];
    return { score: 10 * correct, maxScore: 10 * items.length, correct, total: items.length, durationMs, flags: [...flags] as GameResult['flags'], details };
  }
  if (round.game === 'sentence') {
    let score = 0;
    let solved = 0;
    const instants: number[] = [];
    const details = items.map((item) => {
      const tries = round.attempts[item.id] ?? [];
      const index = tries.findIndex((attempt) => attempt.correct);
      (index >= 0 ? tries.slice(0, index + 1) : tries).forEach((attempt) => instants.push(attempt.atMs));
      const points = sentencePoints(index, Boolean(round.sentenceHints?.[item.id]));
      score += points;
      if (index >= 0) solved++;
      // EVO-147 : phrase juste de chaque phrase, phrase proposée au dernier essai manqué, règle sûre et points.
      const given = tries.filter((attempt) => !attempt.correct).map((attempt) => sentenceText(item, attempt.order)).filter(Boolean).pop() ?? null;
      return { itemId: item.id, correct: index >= 0, expected: item.sentence ?? null, ...(given ? { given } : {}),
        ...(item.explanation ? { note: item.explanation } : {}), points };
    });
    tooFast(instants, flags);
    return { score, maxScore: 20 * items.length, correct: solved, total: items.length, durationMs, flags: [...flags] as GameResult['flags'], details };
  }
  if (answers.length > 400) throw invalid('Trop de réponses pour cette manche.');
  if (round.game === 'articles') return articlesOutcome(round, answers, durationMs, flags);
  if (round.game === 'speed') return speedOutcome(items, answers, durationMs, flags);
  if (round.game === 'typing' || round.game === 'listening') return cardOutcome(round.game, items, answers, durationMs, flags);
  if (round.game === 'memory') {
    const replay = memoryReplay(items, answers);
    tooFast(replay.times, flags);
    const pairs = [...new Set(items.map((item) => item.pair as string))];
    return {
      score: memoryScore(pairs.length, replay.found.size, replay.moves.length, replay.hints, durationMs), maxScore: 600,
      correct: replay.found.size, total: pairs.length, durationMs, flags: [...flags] as GameResult['flags'],
      details: pairs.map((pair) => ({ itemId: pair, correct: replay.found.has(pair), expected: null })),
      moves: replay.moves.length, hints: replay.hints,
    };
  }
  const known = new Set(items.map((item) => item.id));
  const seen = new Set<string>();
  const kept: GameAnswer[] = [];
  for (const answer of answers) {
    if (!answer || !known.has(answer.itemId) || seen.has(answer.itemId)) continue;
    seen.add(answer.itemId);
    const at = Math.max(0, Number(answer.atMs) || 0);
    if (timed(round.game) && at > 60_500) { flags.add('late'); continue; }
    kept.push({ ...answer, atMs: at });
  }
  tooFast(kept.map((answer) => answer.atMs), flags);
  const byItem = new Map(kept.map((answer) => [answer.itemId, answer]));
  const itemsById = new Map(items.map((item) => [item.id, item]));
  let score = 0;
  let correct = 0;
  let wrong = 0;
  const details: GameDetail[] = [];
  for (const item of items) {
    const answer = byItem.get(item.id);
    if (!answer) {
      if (round.game === 'match') details.push(cardDetail(item, false, null, null));
      else if (!timed(round.game)) details.push({ itemId: item.id, correct: false, expected: expectedOf(round.game, item) });
      continue;
    }
    let right = false;
    let points = 0;
    if (round.game === 'match') {
      // EVO-147 (GameRules.score) : même traduction (filet de sécurité) juste ; traduction reliée par erreur, pluriel, son.
      const chosen = itemsById.get(String(answer.answer ?? ''));
      right = Boolean(chosen && sameMeaning(item, chosen));
      if (right) correct++; else wrong++;
      score += right ? 10 : 0;
      details.push(cardDetail(item, right, right || !chosen ? null : chosen.translation ?? null, null));
      continue;
    }
    if (right) correct++; else wrong++;
    score += points;
    details.push({ itemId: item.id, correct: right, expected: right ? null : expectedOf(round.game, item) });
  }
  let bestStreak: number | undefined;
  if (round.game === 'match') {
    const right = new Map(details.map((detail) => [detail.itemId, detail.correct]));
    let streak = 0;
    bestStreak = 0;
    for (const answer of kept) { streak = right.get(answer.itemId) ? streak + 1 : 0; bestStreak = Math.max(bestStreak, streak); }
  }
  return {
    score: Math.max(0, score), maxScore: rulesOf(round.game, items.length).maxScore, correct, total: timed(round.game) ? correct + wrong : items.length,
    durationMs, flags: [...flags] as GameResult['flags'], details, ...(bestStreak !== undefined ? { bestStreak } : {}),
  };
}

/** Même sens (GameRules.sameMeaning, EVO-147) : même carte, même traduction française ou même traduction anglaise. */
function sameMeaning(item: ItemRec, other: ItemRec): boolean {
  if (item.id === other.id) return true;
  const french = translationKey(item.translation ?? '');
  if (french && french === translationKey(other.translation ?? '')) return true;
  const english = translationKey(item.translationEn ?? '');
  return Boolean(english) && english === translationKey(other.translationEn ?? '');
}

/** Correction d'une carte de Relier les mots ou de Contre-la-montre (GameRules.Detail.card) : pluriel et son du cours. */
function cardDetail(item: ItemRec, correct: boolean, given: string | null, recovered: boolean | null): GameDetail {
  return {
    itemId: item.id, correct, expected: correct ? null : item.translation ?? null, ...(given ? { given } : {}),
    ...(item.plural ? { plural: item.plural } : {}), ...(recovered !== null ? { recovered } : {}), ...(item.audio?.url ? { audio: item.audio } : {}),
  };
}

/**
 * Contre-la-montre (GameRules.speedTurns et speedOutcome, EVO-147) : première réponse de chaque carte (+10 ou −5), une
 * carte manquée revient une fois après au moins une autre réponse (+5 si elle est retrouvée, 0 sinon) ; meilleure série.
 */
function speedOutcome(items: ItemRec[], answers: GameAnswer[], durationMs: number, flags: Set<string>): Outcome {
  const byId = new Map(items.map((item) => [item.id, item]));
  const sorted = answers.flatMap((answer, order) => {
    if (!answer || !byId.has(answer.itemId)) return [];
    const at = Math.max(0, Number(answer.atMs) || 0);
    if (at > 60_500) { flags.add('late'); return []; }
    return [{ ...answer, atMs: at, order }];
  }).sort((a, b) => a.atMs - b.atMs || a.order - b.order);
  const turns: { itemId: string; atMs: number; shownId: string | null; correct: boolean; back: boolean }[] = [];
  const firstAt = new Map<string, number>();
  const firstRight = new Map<string, boolean>();
  const answered = new Map<string, number>();
  for (const answer of sorted) {
    const item = byId.get(answer.itemId) as ItemRec;
    const shown = answer.shownCardId ? byId.get(answer.shownCardId) ?? null : null;
    const right = Boolean(shown) && typeof answer.answer === 'boolean' && answer.answer === sameMeaning(item, shown as ItemRec);
    const count = answered.get(item.id) ?? 0;
    if (!count) {
      answered.set(item.id, 1);
      firstAt.set(item.id, turns.length);
      firstRight.set(item.id, right);
      turns.push({ itemId: item.id, atMs: answer.atMs, shownId: shown?.id ?? null, correct: right, back: false });
      continue;
    }
    if (count !== 1 || firstRight.get(item.id) || turns.length - (firstAt.get(item.id) as number) - 1 < 1) continue;
    answered.set(item.id, 2);
    turns.push({ itemId: item.id, atMs: answer.atMs, shownId: shown?.id ?? null, correct: right, back: true });
  }
  tooFast(turns.map((turn) => turn.atMs), flags);
  let score = 0;
  let streak = 0;
  let bestStreak = 0;
  const first = new Map<string, (typeof turns)[number]>();
  const back = new Map<string, (typeof turns)[number]>();
  for (const turn of turns) {
    score += turn.back ? (turn.correct ? 5 : 0) : turn.correct ? 10 : -5;
    streak = turn.correct ? streak + 1 : 0;
    bestStreak = Math.max(bestStreak, streak);
    (turn.back ? back : first).set(turn.itemId, turn);
  }
  const details = items.filter((item) => first.has(item.id)).map((item) => {
    const answer = first.get(item.id) as (typeof turns)[number];
    const shown = answer.shownId ? byId.get(answer.shownId) : undefined;
    const again = back.get(item.id);
    return cardDetail(item, answer.correct, answer.correct || !shown ? null : shown.translation ?? null, again ? again.correct : null);
  });
  return {
    score: Math.max(0, score), maxScore: 10 * items.length, correct: details.filter((detail) => detail.correct).length, total: first.size, durationMs,
    flags: [...flags] as GameResult['flags'], details, bestStreak,
  };
}
/** Écoute (GameRules.heard) : traduction de la carte (française ou anglaise) ou d'une autre carte de même sens. */
function heard(item: ItemRec, chosen: string, items: ItemRec[]): boolean {
  const key = translationKey(chosen);
  if (!key) return false;
  return items.some((other) => (other === item || sameMeaning(item, other))
    && (key === translationKey(other.translation) || key === translationKey(other.translationEn)));
}

/**
 * Écrire le mot et Écoute (GameRules.cardTurns et cardOutcome, EVO-147) : première réponse de chaque carte (Écrire le
 * mot : 10 exact, 5 presque, indice −5, 0 au moins ; Écoute : 10 juste, une traduction de même sens est juste), une carte
 * manquée revient une fois après au moins une autre réponse (5 retrouvée, moins l'indice) ; meilleure série ; correction
 * de chaque carte (bonne réponse, réponse donnée quand elle n'était pas exacte, points, pluriel, retour, indice, son).
 */
function cardOutcome(game: 'typing' | 'listening', items: ItemRec[], answers: GameAnswer[], durationMs: number, flags: Set<string>): Outcome {
  const byId = new Map(items.map((item) => [item.id, item]));
  const typing = game === 'typing';
  const sorted = answers.flatMap((answer, order) => (answer && byId.has(answer.itemId) ? [{ ...answer, atMs: Math.max(0, Number(answer.atMs) || 0), order }] : []))
    .sort((a, b) => a.atMs - b.atMs || a.order - b.order);
  type Turn = { itemId: string; atMs: number; given: string | null; hint: boolean; verdict: TypedVerdict | null; correct: boolean; points: number; back: boolean };
  const turns: Turn[] = [];
  const firstAt = new Map<string, number>();
  const firstRight = new Map<string, boolean>();
  const answered = new Map<string, number>();
  for (const answer of sorted) {
    const item = byId.get(answer.itemId) as ItemRec;
    const given = typeof answer.answer === 'string' ? answer.answer : null;
    const hint = typing && answer.hint === true;
    const verdict = typing ? checkTyped({ word: item.word ?? '', article: item.article, partOfSpeech: (item.partOfSpeech ?? null) as never,
      facet: (item.facet ?? 'meaning') as never }, given ?? '').verdict : null;
    const right = typing ? verdict === 'exact' || verdict === 'close' : given !== null && heard(item, given, items);
    const count = answered.get(item.id) ?? 0;
    if (!count) {
      answered.set(item.id, 1);
      firstAt.set(item.id, turns.length);
      firstRight.set(item.id, right);
      turns.push({ itemId: item.id, atMs: answer.atMs, given, hint, verdict, correct: right, back: false,
        points: typing ? typingPoints(verdict as TypedVerdict, hint, false) : right ? 10 : 0 });
      continue;
    }
    if (count !== 1 || firstRight.get(item.id) || turns.length - (firstAt.get(item.id) as number) - 1 < 1) continue;
    answered.set(item.id, 2);
    turns.push({ itemId: item.id, atMs: answer.atMs, given, hint, verdict, correct: right, back: true,
      points: typing ? typingPoints(verdict as TypedVerdict, hint, true) : right ? 5 : 0 });
  }
  tooFast(turns.map((turn) => turn.atMs), flags);
  let score = 0;
  let streak = 0;
  let bestStreak = 0;
  const first = new Map<string, Turn>();
  const back = new Map<string, Turn>();
  for (const turn of turns) {
    score += turn.points;
    streak = turn.correct ? streak + 1 : 0;
    bestStreak = Math.max(bestStreak, streak);
    (turn.back ? back : first).set(turn.itemId, turn);
  }
  let correct = 0;
  const details: GameDetail[] = items.map((item) => {
    const turn = first.get(item.id);
    const common = { ...(item.plural ? { plural: item.plural } : {}), ...(item.audio?.url ? { audio: item.audio } : {}) };
    // Carte pas jouée (partie arrêtée avant) : fausse, sans points (la liste de la fin ne la montre pas).
    if (!turn) return { itemId: item.id, correct: false, expected: expectedOf(game, item), ...common };
    if (turn.correct) correct++;
    const again = back.get(item.id);
    const exact = typing ? turn.verdict === 'exact' : turn.correct;
    // Écoute : la traduction choisie telle que le cours l'écrit (celle de la carte qu'elle désigne), comme le service.
    const chosen = !typing && turn.given ? items.find((other) => translationKey(other.translation) === translationKey(turn.given)
      || (other.translationEn && translationKey(other.translationEn) === translationKey(turn.given))) : undefined;
    const chosenText = chosen ? (translationKey(chosen.translation) === translationKey(turn.given) ? chosen.translation : chosen.translationEn) : null;
    const given = exact || !turn.given || !cleanTyped(turn.given) ? null : chosenText ?? cleanTyped(turn.given);
    return {
      itemId: item.id, correct: turn.correct, expected: expectedOf(game, item), ...(given ? { given } : {}), points: turn.points + (again?.points ?? 0),
      ...(again ? { recovered: again.correct } : {}), ...(turn.hint ? { hint: true } : {}), ...common,
    };
  });
  return {
    score: Math.max(0, score), maxScore: 10 * items.length, correct, total: items.length, durationMs, flags: [...flags] as GameResult['flags'], details, bestStreak,
  };
}

/**
 * Der, die, das chrono (GameRules.articlesOutcome, EVO-147) : réponses vérifiées, complétées par la liste envoyée ; +10
 * juste, −5 erreur, +5 pour un nom manqué retrouvé à son retour ; correction de chaque nom répondu (article, article
 * donné, règle sûre, pluriel, retour, son du cours).
 */
function articlesOutcome(round: RoundRec, answers: GameAnswer[], durationMs: number, flags: Set<string>): Outcome {
  const items = round.items;
  const turns = articleTurns(items, round.attempts as Record<string, ArticleAttempt[]>, answers, flags);
  tooFast(turns.map((turn) => turn.atMs), flags);
  let score = 0;
  let streak = 0;
  let bestStreak = 0;
  const first = new Map<string, (typeof turns)[number]>();
  const back = new Map<string, (typeof turns)[number]>();
  for (const turn of turns) {
    score += articlePoints(turn);
    streak = turn.correct ? streak + 1 : 0;
    bestStreak = Math.max(bestStreak, streak);
    (turn.back ? back : first).set(turn.itemId, turn);
  }
  const details: GameDetail[] = items.filter((item) => first.has(item.id)).map((item) => {
    const answer = first.get(item.id) as (typeof turns)[number];
    const again = back.get(item.id);
    return {
      itemId: item.id, correct: answer.correct, expected: item.answer ?? null, ...(answer.correct ? {} : { given: answer.choice ?? null }),
      ...(!answer.correct && item.explanation ? { note: item.explanation } : {}), ...(item.plural ? { plural: item.plural } : {}),
      ...(again ? { recovered: again.correct } : {}), ...(item.audio?.url ? { audio: item.audio } : {}),
    };
  });
  // La fin garde les réponses retenues sous la forme des réponses vérifiées (direct : série et dernier coup).
  round.attempts = articleAttempts(turns);
  return {
    score: Math.max(0, score), maxScore: rulesOf('articles', items.length).maxScore, correct: [...first.values()].filter((turn) => turn.correct).length,
    total: first.size, durationMs, flags: [...flags] as GameResult['flags'], details, bestStreak,
  };
}
function expectedOf(game: PlayedGameId, item: ItemRec) {
  if (game === 'typing') return item.article ? `${item.article} ${item.word}` : item.word;
  if (game === 'articles') return item.answer ?? null;
  if (game === 'quiz') return quizExpected(item);
  if (isSortGame(game)) return sortExpected(game, item);
  return item.translation;
}
/** Bonne réponse d'une question (libellés des bonnes réponses), comme GameRules.quizExpected. */
function quizExpected(item: ItemRec): string | null {
  const labels = (item.options ?? []).filter((option) => item.correctIds?.includes(option.id)).map((option) => option.label);
  return labels.length ? labels.join(' · ') : null;
}

/** Fin commune : records (manche ni trop rapide), participation au défi, avis « défi battu ». */
function complete(actor: UserRec, round: RoundRec, outcome: Outcome): GameResult {
  const store = data();
  const counted = !outcome.flags.includes('too_fast');
  const find = (period: GamePeriod) => store.bests.find((best) => best.learnerId === actor.id && best.game === round.game
    && best.period === period && best.periodStart === periodStart(period));
  const previous = find('all')?.score ?? null;
  let personalBest = false;
  // Le quiz d'un défi n'a pas de record (EVO-161) : seulement le classement du défi.
  if (counted && round.game !== 'quiz') {
    for (const period of ['all', 'week', 'day'] as GamePeriod[]) {
      const current = find(period);
      const beats = !current || outcome.score > current.score || (outcome.score === current.score && outcome.durationMs < current.durationMs);
      if (!beats) continue;
      const record = { learnerId: actor.id, game: round.game as GameId, period, periodStart: periodStart(period), score: outcome.score, durationMs: outcome.durationMs, roundId: round.id, achievedAt: now() };
      if (current) Object.assign(current, record); else store.bests.push(record);
      if (period === 'all') personalBest = true;
    }
  }
  let challenge: GameResult['challenge'] = null;
  const row = round.challengeId ? store.challenges.find((item) => item.id === round.challengeId) : null;
  if (row) {
    let entry = store.entries.find((item) => item.challengeId === row.id && item.learnerId === actor.id);
    const open = row.status === 'open' && Date.parse(row.dueAt) > Date.now();
    if (counted && open && entry?.status !== 'declined') {
      if (!entry) { entry = { challengeId: row.id, learnerId: actor.id, learnerName: shortName(actor.displayName), status: 'pending', bestScore: null, playedAt: null }; store.entries.push(entry); }
      const before = entry.status;
      entry.bestScore = Math.max(entry.bestScore ?? 0, outcome.score);
      entry.playedAt ??= now();
      entry.status = before === 'won' || (row.targetScore !== null && entry.bestScore > row.targetScore) ? 'won' : 'played';
      if (entry.status === 'won' && before !== 'won') {
        notify(row.authorId, 'game_challenge_beaten', `${shortName(actor.displayName)} a battu votre défi`,
          `${outcome.score} points à ${gameLabels[row.game].label}${row.targetScore !== null ? ` (score à battre : ${row.targetScore})` : ''}.`,
          `/espace/jeux/defis?defi=${row.id}`, null);
      }
    }
    challenge = { challengeId: row.id, status: entry?.status ?? 'pending', targetScore: row.targetScore, beaten: counted && row.targetScore !== null && outcome.score > row.targetScore };
  }
  const result: GameResult = {
    roundId: round.id, game: round.game, score: outcome.score, maxScore: outcome.maxScore, correct: outcome.correct, total: outcome.total,
    durationMs: outcome.durationMs, flags: outcome.flags, personalBest, previousBest: previous,
    weekBest: find('week')?.score ?? null, details: outcome.details, challenge,
    ...(outcome.moves !== undefined ? { moves: outcome.moves, hints: outcome.hints ?? 0 } : {}),
    ...(outcome.bestStreak !== undefined ? { bestStreak: outcome.bestStreak } : {}),
  };
  Object.assign(round, { status: 'finished', finishedAt: now(), result });
  signal();
  return result;
}

// ---------------------------------------------------------------------------------------------------------------------
// Routes des manches
// ---------------------------------------------------------------------------------------------------------------------

async function overview({ actor, request }: Context): Promise<GamesOverview> {
  requireLearner(actor);
  const entries = await gameEntries(actor, request);
  await loadCourseLibrary(request);
  const probe = () => random(0);
  const open: Record<GameId, boolean> = {
    match: entries.length >= 4, typing: entries.length >= 4, listening: entries.length >= 4, speed: entries.length >= 4,
    memory: memorySizesOf(entries).length > 0, articles: articleItems(entries, probe()) !== null, sentence: sentenceItems(entries, probe()) !== null, mystery: true,
    ...Object.fromEntries(sortGameIds.map((game) => [game, entries.length >= 4 && sortItems(game, levelsUpTo(learnerLevel(actor)), probe()) !== null])) as Record<SortGameId, boolean>,
    // EVO-159 : jeux de grille sur les cours du niveau suivi et des niveaux d'avant, après quelques leçons.
    ...Object.fromEntries(gridGameIds.map((game) => [game, entries.length >= 4 && gridItems(game, learnerLevel(actor), probe()) !== null])) as Record<GridGameId, boolean>,
    // EVO-160 : jeux de lettres sur le lexique LinguaKlar du niveau suivi ; un jeu sans assez de mots reste fermé.
    ...Object.fromEntries(letterGameIds.map((game) => [game, entries.length >= 4
      && letterItems(game, learnerLevel(actor), probe(), letterMinimum(game), letterMinimum(game)) !== null])) as Record<LetterGameId, boolean>,
  };
  const store = data();
  const bestOf = (game: GameId, period: GamePeriod) => {
    const best = store.bests.find((item) => item.learnerId === actor.id && item.game === game && item.period === period && item.periodStart === periodStart(period));
    return best ? { score: best.score, at: best.achievedAt } : null;
  };
  const day = today();
  const mystery = store.rounds.find((round) => round.learnerId === actor.id && round.game === 'mystery' && pilotDayOf(round.startedAt) === day) ?? null;
  const school = learnerSchool(actor);
  const todayKey = store.words.find((item) => item.key === `${school ? 'school' : 'learner'}:${school?.id ?? actor.id}:${day}`) ?? null;
  const levelCode = learnerLevel(actor);
  const pool = levelCode ? await levelEntries(request, levelCode) : [];
  return {
    level: levelCode ? { levelCode, games: ROUND_GAMES.filter((game) => levelDraw(game, 'short', pool, random(0)) !== null), memoryPairs: memorySizesOf(pool) } : null,
    games: ALL_GAMES.map((game) => ({
      game, available: open[game], reason: open[game] ? null : LOCKED, best: bestOf(game, 'all'), weekBest: bestOf(game, 'week'),
      ...(game === 'memory' ? { pairs: memorySizesOf(entries) } : {}),
      todayPlayed: store.rounds.filter((round) => round.learnerId === actor.id && round.game === game && round.status === 'finished' && !!round.finishedAt && pilotDayOf(round.finishedAt) === day).length,
    })),
    mystery: {
      available: true, done: mystery?.status === 'finished', solved: Boolean(mystery?.result && mystery.result.score > 0), tries: mystery?.guesses.length ?? 0,
      // EVO-147 : périmètre, longueur du mot du jour s'il est déjà tiré, série de jours joués.
      scope: learnerSchool(actor) ? 'school' : 'learner', ...(todayKey ? { length: [...todayKey.word].length } : {}), streak: mysteryStats(actor.id).streak,
    },
    challenges: { received: received(actor).filter((item) => playable(actor, item)).length, sent: store.challenges.filter((item) => item.authorId === actor.id && isOpen(item)).length },
  };
}

async function start({ actor, params, body, request }: Context): Promise<GameRound> {
  requireLearner(actor);
  const game = params[0] as RoundGameId;
  if (!ROUND_GAMES.includes(game)) throw invalid('Jeu inconnu.');
  if (!isUuid(body.clientId)) throw invalid('clientId invalide.');
  const pairs = memoryPairsOf(game, body.pairs);
  const store = data();
  const replay = store.rounds.find((round) => round.learnerId === actor.id && round.clientId === body.clientId);
  if (replay) {
    if (replay.game !== game) throw conflict('Cet identifiant de manche a déjà servi pour un autre jeu.');
    return roundView(replay);
  }
  let challengeId: string | null = null;
  if (body.challengeId !== undefined && body.challengeId !== null) {
    const challenge = store.challenges.find((item) => item.id === body.challengeId);
    if (!challenge || !visibleTo(actor, challenge)) throw notFound(NOT_FOUND);
    if (challenge.authorId === actor.id) throw conflict('Vous avez lancé ce défi : ce sont vos camarades qui le relèvent.');
    if (!isOpen(challenge)) throw conflict(CLOSED);
    if (entryOf(challenge.id, actor.id)?.status === 'declined') throw conflict('Vous avez refusé ce défi.');
    if (challenge.game !== game) throw conflict('Ce défi se joue à un autre jeu.');
    challengeId = challenge.id;
  }
  const next = random(hash(`${actor.id}|${body.clientId}`));
  let items: ItemRec[] | null;
  if (body.source !== undefined && body.source !== null && body.source !== 'level') throw invalid('source : « level » ou rien.');
  if (body.source === 'level') {
    // EVO-157 : tout le niveau en cours (réservoir de ses cours publiés), longueur de la partie seule (EVO-147 : Der,
    // die, das chrono en 40 noms au plus, comme LevelDraws.soloDraw).
    if (Array.isArray(body.cardIds) && body.cardIds.length) throw invalid('cardIds ne sert qu’aux jeux de cartes du jour.');
    const levelCode = learnerLevel(actor);
    if (!levelCode) throw conflict('Choisissez d’abord votre niveau (votre parcours) pour jouer sur tout le niveau.');
    const pool = await levelEntries(request, levelCode);
    items = game === 'memory' ? memoryItems(pool, next, pairs)
      : levelDraw(game, game === 'articles' ? 'long' : 'normal', pool, next);
    if (!items && game === 'memory' && pairs > 6 && memoryItems(pool, random(0)) !== null) throw conflict(memoryLacking(pairs));
    if (!items) throw conflict(`Les cours du niveau ${levelCode} n’ont pas encore assez de mots pour ce jeu : choisissez-en un autre.`);
  } else if (['match', 'typing', 'listening', 'speed'].includes(game)) {
    const ids = Array.isArray(body.cardIds) ? body.cardIds as unknown[] : [];
    if (ids.length < 2 || ids.length > 50) throw invalid('Choisissez de 2 à 50 cartes pour ce jeu (cardIds).');
    if (game === 'match' && ids.length < 3) throw invalid('Relier les mots demande au moins 3 cartes.');
    items = [...new Set(ids.map(String))].map((id) => {
      const card = gameCard(actor.id, id);
      if (!card) throw notFound('Carte introuvable.');
      // EVO-147 : pluriel du cours gardé pour la liste des mots de la fin (le son vient de la carte, côté interface).
      return { id: card.id, word: card.word, article: card.article, translation: card.translation, translationEn: card.translationEn ?? null, lang: null, tokens: null, facet: card.facet, partOfSpeech: card.partOfSpeech,
        ...(card.plural ? { plural: card.plural } : {}) };
    });
  } else {
    if (Array.isArray(body.cardIds) && body.cardIds.length) throw invalid('cardIds ne sert qu’aux jeux de cartes.');
    const entries = await gameEntries(actor, request);
    await loadCourseLibrary(request);
    // EVO-158 : jeux de classement seuls sur les niveaux suivis (le sien et ceux d'avant), après quelques leçons.
    items = isSortGame(game) ? (entries.length >= 4 ? sortItems(game, levelsUpTo(learnerLevel(actor)), next) : null)
      : isGridGame(game) ? (entries.length >= 4 ? gridItems(game, learnerLevel(actor), next) : null)
      : isLetterGame(game) ? (entries.length >= 4 ? letterItems(game, learnerLevel(actor), next) : null)
      : game === 'memory' ? memoryItems(entries, next, pairs) : game === 'articles' ? articleItems(entries, next) : sentenceItems(entries, next);
    if (!items && game === 'memory' && pairs > 6 && memoryItems(entries, random(0)) !== null) throw conflict(memoryLacking(pairs));
  }
  if (!items) throw conflict(LOCKED);
  const startedAt = new Date();
  const round: RoundRec = {
    id: newId(), learnerId: actor.id, game, items, status: 'open', startedAt: startedAt.toISOString(),
    expiresAt: new Date(startedAt.getTime() + (limitSeconds(game) ? (limitSeconds(game) as number) * 1000 + 15_000 : 30 * 60_000)).toISOString(), finishedAt: null, result: null,
    challengeId, clientId: body.clientId, attempts: {}, guesses: [], dailyWord: null,
  };
  store.rounds.push(round);
  return roundView(round);
}

function mine(actor: UserRec, roundId: string) {
  const round = data().rounds.find((item) => item.id === roundId.toLowerCase());
  if (!round || round.learnerId !== actor.id) throw notFound('Manche introuvable.');
  return round;
}
const EXPIRED = 'Le temps de cette manche est écoulé : relancez une partie.';

/** Réponse à une question du quiz d'un défi (EVO-161) : une seule, corrigée tout de suite ; `choice` null : temps écoulé. */
function answerQuiz(round: RoundRec, body: Json) {
  if (round.status !== 'open') throw conflict('Cette manche est terminée.');
  if (Date.now() > Date.parse(round.expiresAt)) { round.status = 'void'; throw conflict(EXPIRED); }
  const item = round.items.find((candidate) => candidate.id === body.itemId);
  // EVO-158 : un élément d'un jeu de classement se range dans une de ses cases, une fois.
  const sorting = isSortGame(round.game);
  if (!item) throw notFound(sorting ? 'Élément introuvable.' : 'Question introuvable.');
  if ((round.attempts[item.id] ?? []).length) throw conflict(sorting ? 'Cet élément est déjà rangé.' : 'Cette question a déjà sa réponse.');
  const choice = typeof body.choice === 'string' && body.choice.trim() ? body.choice : null;
  if (sorting && choice !== null && !(item.options ?? []).some((option) => option.id === choice)) throw invalid('Case inconnue pour cet élément.');
  const correct = choice !== null && Boolean(item.correctIds?.includes(choice));
  round.attempts[item.id] = [{ correct, atMs: Date.now() - Date.parse(round.startedAt) }];
  if (sorting) {
    return { correct, attemptsLeft: 0, solution: item.sentence ?? null, correctIds: item.correctIds ?? [], explanation: item.explanation ?? null,
      ...(item.example ? { example: item.example } : {}) };
  }
  return { correct, attemptsLeft: 0, solution: null, correctIds: item.correctIds ?? [], explanation: item.explanation ?? null };
}

/** Tableau d'un jeu de grille (EVO-159) : cases écrites, corrigées une fois pour toutes (forme juste, règle courte). */
function answerTable(round: RoundRec, body: Json) {
  if (round.status !== 'open') throw conflict('Cette manche est terminée.');
  if (Date.now() > Date.parse(round.expiresAt)) { round.status = 'void'; throw conflict(EXPIRED); }
  const item = round.items.find((candidate) => candidate.id === body.itemId);
  if (!item) throw notFound('Tableau introuvable.');
  const cells = body.cells && typeof body.cells === 'object' && !Array.isArray(body.cells) ? body.cells as Record<string, unknown> : {};
  if (Object.keys(cells).length > 40) throw invalid('Trop de cases pour ce tableau.');
  const typed: Record<string, string> = {};
  for (const [id, text] of Object.entries(cells)) {
    if (typeof text !== 'string') continue;
    if (text.length > 40) throw invalid('Une case dépasse 40 caractères.');
    typed[id] = text;
  }
  if ((round.attempts[item.id] ?? []).length) throw conflict('Ce tableau est déjà corrigé.');
  const check = checkTable(item, typed);
  round.attempts[item.id] = [{ correct: check.correct, atMs: Date.now() - Date.parse(round.startedAt), cells: typed, right: check.right }];
  return { correct: check.correct, attemptsLeft: 0, solution: null, correctIds: null, explanation: item.explanation ?? null, cells: check.checks };
}

/**
 * Jeu de lettres (EVO-160) : un mot proposé (word) pour un tirage, jugé sur les mots du lexique figés au tirage ; le coup
 * gardé ({ word, status, correct, points, atMs }) sert au bilan, recalculé à la fin ; une faute de frappe n'est pas gardée.
 */
function answerLetters(round: RoundRec, body: Json) {
  const game = round.game as LetterGameId;
  if (round.status !== 'open') throw conflict('Cette manche est terminée.');
  if (Date.now() > Date.parse(round.expiresAt)) { round.status = 'void'; throw conflict(EXPIRED); }
  const item = round.items.find((candidate) => candidate.id === body.itemId);
  if (!item) throw notFound('Tirage introuvable.');
  const typed = typeof body.word === 'string' ? body.word : null;
  if (typed && typed.length > 120) throw invalid('Un mot de 120 caractères au plus.');
  const elapsed = Date.now() - Date.parse(round.startedAt);
  const list = round.attempts[item.id] ?? [];
  const turn = letterTurn(game, item, list, typed, elapsed);
  if (turn.kept) {
    round.attempts[item.id] = [...list, { word: turn.proposal.text ?? null, status: turn.proposal.status, correct: turn.correct, points: turn.points, atMs: elapsed }];
  }
  return { correct: turn.correct, attemptsLeft: turn.attemptsLeft, solution: turn.solution, correctIds: null, explanation: null, word: turn.proposal };
}

/**
 * Der, die, das chrono (EVO-147) : article d'un nom vérifié tout de suite ; un nom manqué peut revenir une fois, après au
 * moins deux autres réponses (`attemptsLeft` 1) ; après 60,5 s, la réponse ne compte pas.
 */
function answerArticle(round: RoundRec, body: Json) {
  if (round.status !== 'open') throw conflict('Cette manche est terminée.');
  if (Date.now() > Date.parse(round.expiresAt)) { round.status = 'void'; throw conflict(EXPIRED); }
  const item = round.items.find((candidate) => candidate.id === body.itemId);
  if (!item) throw notFound('Nom introuvable.');
  const choice = typeof body.choice === 'string' ? body.choice.trim().toLowerCase() : '';
  if (choice !== 'der' && choice !== 'die' && choice !== 'das') throw invalid('Choisissez l’article : der, die ou das.');
  const elapsed = Math.max(0, Date.now() - Date.parse(round.startedAt));
  const declared = typeof body.atMs === 'number' && Number.isFinite(body.atMs) ? Math.round(body.atMs) : null;
  const at = declared === null ? elapsed : Math.max(0, Math.min(declared, elapsed + 2000));
  if (at > 60_500) throw conflict('Le temps est écoulé : cette réponse ne compte pas.');
  const attempts = round.attempts as Record<string, ArticleAttempt[]>;
  const attempt = articleTry(item.id, attempts);
  if (attempt < 0) throw conflict('Ce nom a déjà sa réponse.');
  const correct = choice === item.answer;
  round.attempts[item.id] = [...(round.attempts[item.id] ?? []), { choice, correct, atMs: at }];
  return { correct, attemptsLeft: !correct && attempt === 0 ? 1 : 0, solution: `${item.answer} ${item.word}`, correctIds: [item.answer as string], explanation: null };
}

function answerSentence({ actor, params, body }: Context) {
  const round = mine(actor, params[0]);
  if (round.game === 'articles') return answerArticle(round, body);
  if (isLetterGame(round.game)) return answerLetters(round, body);
  if (choiceGame(round.game)) return answerQuiz(round, body);
  if (isTableGame(round.game)) return answerTable(round, body);
  if (round.game !== 'sentence') throw conflict('Cette manche ne se vérifie pas phrase par phrase.');
  if (round.status !== 'open') throw conflict('Cette manche est terminée.');
  if (Date.now() > Date.parse(round.expiresAt)) { round.status = 'void'; throw conflict(EXPIRED); }
  const item = round.items.find((candidate) => candidate.id === body.itemId);
  if (!item) throw notFound('Phrase introuvable.');
  const tries = round.attempts[item.id] ?? [];
  if (tries.some((attempt) => attempt.correct) || tries.length >= 2) throw conflict('Cette phrase est déjà corrigée.');
  const order = Array.isArray(body.order) ? body.order.map(String) : [];
  const tokens = item.tokens ?? [];
  const textOf = (id: string) => tokens.find((token) => token.id === id)?.text ?? '';
  const expected = sentenceOrder(tokens.map((token) => token.text), item.sentence ?? '');
  const atMs = Date.now() - Date.parse(round.startedAt);
  if (body.hint === true) {
    // EVO-147 (GameRules.sentenceHint) : mots justes du début gardés, morceau suivant ; un indice par phrase.
    const hints = round.sentenceHints ?? {};
    if (hints[item.id]) throw conflict('L’indice de cette phrase est déjà pris.');
    if (order.length > tokens.length || new Set(order).size !== order.length || order.some((id) => !tokens.some((token) => token.id === id))) {
      throw invalid('Indiquez les mots déjà placés (order), chacun une fois.');
    }
    if (!expected) throw conflict('Pas d’indice pour cette phrase.');
    let position = 0;
    while (position < order.length && textOf(order[position]) === tokens[expected[position]].text) position++;
    if (position >= tokens.length) return { correct: false, attemptsLeft: 2 - tries.length, solution: null, correctIds: null, explanation: null, hint: { position, tokenId: null } };
    const wanted = tokens[expected[position]].text;
    const kept = new Set(order.slice(0, position));
    const candidates = tokens.filter((token) => !kept.has(token.id) && token.text === wanted);
    const chosen = candidates.find((token) => !order.includes(token.id)) ?? candidates[0];
    round.sentenceHints = { ...hints, [item.id]: { atMs, position } };
    return { correct: false, attemptsLeft: 2 - tries.length, solution: null, correctIds: null, explanation: null, hint: { position, tokenId: chosen.id } };
  }
  if (order.length !== tokens.length || new Set(order).size !== order.length || order.some((id) => !tokens.some((token) => token.id === id))) {
    throw invalid('Placez tous les mots de la phrase, chacun une fois.');
  }
  const text = order.map(textOf).join(' ');
  const correct = text === item.sentence;
  tries.push({ correct, atMs, ...(correct ? {} : { order }) });
  round.attempts[item.id] = tries;
  const attemptsLeft = correct ? 0 : 2 - tries.length;
  // EVO-147 : place juste de chaque mot d'un essai manqué ; règle d'ordre des mots quand la phrase se ferme.
  const placed = correct || !expected ? null : order.map((id, position) => textOf(id) === tokens[expected[position]]?.text);
  const closed = correct || attemptsLeft === 0;
  return {
    correct, attemptsLeft, solution: !correct && attemptsLeft === 0 ? item.sentence ?? null : null, correctIds: null,
    explanation: closed ? item.explanation ?? null : null, ...(placed ? { placed } : {}),
    // Phrase close : ses points (GameResource), pour le score affiché pendant la partie.
    ...(closed ? { points: sentencePoints(correct ? tries.length - 1 : -1, Boolean(round.sentenceHints?.[item.id])) } : {}),
  };
}

function finish({ actor, params, body }: Context): GameResult {
  const round = mine(actor, params[0]);
  if (round.status === 'finished' && round.result) return round.result;
  if (round.status !== 'open') throw conflict('Cette manche a été abandonnée.');
  if (Date.now() > Date.parse(round.expiresAt)) { round.status = 'void'; throw conflict(EXPIRED); }
  const answers = Array.isArray(body.answers) ? body.answers as GameAnswer[] : [];
  const outcome = scoreRound(round, answers, body.durationMs, Date.now() - Date.parse(round.startedAt));
  const result = complete(actor, round, outcome);
  // EVO-154 : manche d'un jeu de cartes jouée en direct (tirage commun) : révisions des cartes dues du joueur.
  if (round.matchId && !outcome.flags.includes('too_fast')) {
    const right = new Map(outcome.details.map((detail) => [detail.itemId, detail.correct]));
    // EVO-147 (LiveRaceReviews.grade) : Écrire le mot presque juste ou avec l'indice (moins de 10 points) → « Difficile ».
    const hard = new Set(outcome.details.filter((detail) => round.game === 'typing' && detail.correct && (detail.points ?? 10) < 10).map((detail) => detail.itemId));
    const kept = keptAnswers(round, answers);
    // EVO-147 (LiveRaceReviews.verdicts) : Relier les mots, une carte dont la traduction a d'abord été donnée à tort à un
    // autre mot (confondue), reliée juste ensuite → « Difficile », comme en solo.
    if (round.game === 'match') {
      for (const answer of kept) {
        if (typeof answer.answer === 'string' && answer.answer !== answer.itemId && !right.get(answer.itemId) && right.get(answer.answer)) hard.add(answer.answer);
      }
    }
    const sources = new Map(round.items.map((item) => [item.id, item.source]));
    reviewLiveAnswers(actor.id, round.game, round.id, kept.map((answer) => ({ source: sources.get(answer.itemId), correct: right.get(answer.itemId) ?? false,
      ...(hard.has(answer.itemId) ? { grade: 'hard' as const } : {}) })));
  }
  return result;
}

function abandon({ actor, params }: Context) {
  const round = mine(actor, params[0]);
  if (round.status === 'open') { round.status = 'abandoned'; round.finishedAt = now(); }
  return null;
}

function history({ actor, query }: Context) {
  requireLearner(actor);
  const game = query.get('game');
  if (game && !ALL_GAMES.includes(game as GameId)) throw invalid('Jeu inconnu.');
  const limit = Number(query.get('limit') ?? 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw invalid('limit : un nombre de 1 à 50.');
  return {
    rounds: data().rounds.filter((round) => round.learnerId === actor.id && round.status === 'finished' && round.game !== 'quiz' && (!game || round.game === game))
      .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? '')).slice(0, limit)
      .map((round) => ({
        id: round.id, game: round.game as GameId, score: round.result?.score ?? null, maxScore: round.result?.maxScore ?? null, correct: round.result?.correct ?? null,
        total: round.result?.total ?? null, durationMs: round.result?.durationMs ?? null, finishedAt: round.finishedAt, flags: round.result?.flags ?? [],
        challengeId: round.challengeId,
      })),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Mot mystère du jour (comme MysteryRules.java et GameResource.java ; EVO-147 : mot sûr, lexique des essais, indice,
// statistiques, fiche du mot)
// ---------------------------------------------------------------------------------------------------------------------

type MysteryArticle = 'der' | 'die' | 'das';
interface MysteryCandidate { ref: string; word: string; article: MysteryArticle | null; translation: string; partOfSpeech: string | null }
/** Liste A1 de repli (mots courants, rédigés pour LinguaKlar), la même que le service : aucun homographe. */
const FALLBACK_LIST: [string, MysteryArticle, string, string][] = [
  ['haus', 'das', 'la maison', 'the house'], ['hund', 'der', 'le chien', 'the dog'], ['katze', 'die', 'le chat', 'the cat'],
  ['tisch', 'der', 'la table', 'the table'], ['buch', 'das', 'le livre', 'the book'], ['apfel', 'der', 'la pomme', 'the apple'],
  ['brot', 'das', 'le pain', 'the bread'], ['wasser', 'das', 'l’eau', 'the water'], ['schule', 'die', 'l’école', 'the school'],
  ['stadt', 'die', 'la ville', 'the town'], ['freund', 'der', 'l’ami', 'the friend'], ['bahnhof', 'der', 'la gare', 'the station'],
  ['milch', 'die', 'le lait', 'the milk'], ['garten', 'der', 'le jardin', 'the garden'], ['straße', 'die', 'la rue', 'the street'],
  ['fenster', 'das', 'la fenêtre', 'the window'], ['zimmer', 'das', 'la chambre', 'the room'], ['kaffee', 'der', 'le café', 'the coffee'],
  ['blume', 'die', 'la fleur', 'the flower'],
];
const fallbackRef = (word: string) => `builtin/${word.replace('ß', 'ss')}`;
const FALLBACK: MysteryCandidate[] = FALLBACK_LIST.map(([word, article, translation]) => ({
  ref: fallbackRef(word), word, article, translation, partOfSpeech: null,
}));
/** EVO-147 : traduction anglaise des mots de la liste fixe (MysteryRules.FALLBACK_EN). */
const FALLBACK_EN = new Map(FALLBACK_LIST.map(([word, , , english]) => [fallbackRef(word), english]));
const WORD = /^[a-zäöüß]{4,8}$/;
const MYSTERY_TRIES = 6;
const HINT_AFTER = 3;
const HINT_COST = 50;
const MAX_REFUSED = 20;
const MYSTERY_PARTS = new Set(['noun', 'verb', 'adjective', 'adverb', 'number', 'expression']);
/** Minuscules qui sont aussi un autre mot courant (MysteryRules.HOMOGRAPHS) : jamais mot du jour. */
const HOMOGRAPHS = new Set(['morgen', 'essen', 'leben', 'husten', 'treffen', 'aussehen', 'wissen', 'laut', 'recht', 'fest', 'wagen',
  'würde', 'nichts', 'schaden', 'deutsch', 'reisen', 'fragen', 'rauchen']);
const MYSTERY_PLAYED = 'Le mot du jour est déjà joué : revenez demain.';
const HINT_LATER = 'L’indice s’ouvre après trois essais.';
const isMysteryArticle = (value: unknown): value is MysteryArticle => value === 'der' || value === 'die' || value === 'das';

/** Mot sans article, écrit comme la source l'écrit (MysteryRules.bare) ; null s'il est vide. */
function bareMystery(word: string | null | undefined) {
  let value = (word ?? '').normalize('NFC').trim();
  for (const article of ['der ', 'die ', 'das ', 'Der ', 'Die ', 'Das ']) if (value.startsWith(article)) value = value.slice(article.length).trim();
  return value || null;
}
/** Mot de lexique utilisable (MysteryRules.candidateWord) : un mot de 4 à 8 lettres, en minuscules ; null sinon. */
function mysteryWord(word: string | null | undefined) {
  const lower = bareMystery(word)?.toLocaleLowerCase('de') ?? null;
  return lower && WORD.test(lower) ? lower : null;
}
/** Mot sûr pour le mot du jour (MysteryRules.safe) : traduction, mot plein, majuscule seulement pour un nom avec son article. */
function safeMystery(candidate: MysteryCandidate) {
  const lower = mysteryWord(candidate.word);
  if (!lower || !candidate.translation?.trim() || HOMOGRAPHS.has(lower)) return false;
  const noun = isMysteryArticle(candidate.article);
  const part = candidate.partOfSpeech;
  if (part && !MYSTERY_PARTS.has(part)) return false;
  if (noun && part && part !== 'noun') return false;
  if (part === 'noun' && !noun) return false;
  const first = (bareMystery(candidate.word) as string)[0];
  return noun || first === first.toLocaleLowerCase('de');
}
/** Tirage reproductible parmi les mots sûrs, hors mots écartés par le lexique, sans doublon, triés par référence. */
function pickMystery(candidates: MysteryCandidate[], key: string, unsafe: Set<string>) {
  const byWord = new Map<string, MysteryCandidate>();
  [...candidates].filter(safeMystery).filter((candidate) => !unsafe.has(mysteryWord(candidate.word) as string))
    .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0))
    .forEach((candidate) => {
      const lower = mysteryWord(candidate.word) as string;
      if (!byWord.has(lower)) byWord.set(lower, { ...candidate, word: lower, translation: candidate.translation.trim() });
    });
  const list = [...byWord.values()];
  return list.length ? list[hash(key) % list.length] : null;
}

async function todayWord(actor: UserRec, request: Context['request']): Promise<WordRec> {
  const school = learnerSchool(actor);
  const scope = school ? 'school' : 'learner';
  const key = `${scope}:${school?.id ?? actor.id}:${today()}`;
  const store = data();
  const known = store.words.find((item) => item.key === key);
  if (known) return known;
  // Le simulateur n'a pas les jeux de cartes des autres élèves : une école tire dans la liste fixe ; un élève sans école,
  // dans les mots des cours de ses cartes (jamais ceux de son carnet).
  await loadCourseLibrary(request);
  const unsafe = mysteryLexicon()?.unsafe ?? new Set<string>();
  let chosen: MysteryCandidate | null = null;
  if (!school) {
    const own = readable(await gameEntries(actor, request)).filter((entry) => entry.ref.startsWith('lexicon:'))
      .map((entry) => ({ ref: entry.ref, word: entry.word, article: entry.article, translation: entry.translation, partOfSpeech: entry.partOfSpeech ?? null }));
    chosen = pickMystery(own, key, unsafe);
  }
  chosen ??= pickMystery(FALLBACK, key, new Set()) as MysteryCandidate;
  const word: WordRec = { key, word: chosen.word, article: chosen.article, translation: chosen.translation, scope, ref: chosen.ref };
  store.words.push(word);
  return word;
}
function feedback(guess: string, solution: string): { letter: string; status: LetterStatus }[] {
  const g = [...guess];
  const s = [...solution];
  const status: LetterStatus[] = g.map((letter, index) => (s[index] === letter ? 'correct' : 'absent'));
  const left = new Map<string, number>();
  s.forEach((letter, index) => { if (g[index] !== letter) left.set(letter, (left.get(letter) ?? 0) + 1); });
  g.forEach((letter, index) => {
    if (status[index] === 'correct') return;
    const count = left.get(letter) ?? 0;
    if (count > 0) { status[index] = 'present'; left.set(letter, count - 1); }
  });
  return g.map((letter, index) => ({ letter, status: status[index] }));
}
/** Points (MysteryRules.score) : (7 − essais) × 100 si le mot est trouvé, moins 50 avec l'indice ; 0 sinon. */
const mysteryScore = (tries: number, solved: boolean, hint: boolean) => (solved ? Math.max(0, (MYSTERY_TRIES + 1 - tries) * 100 - (hint ? HINT_COST : 0)) : 0);
/** Raison d'un essai refusé sans coûter d'essai (MysteryRules.refusal), ou null s'il compte. */
function mysteryRefusal(guess: string, solution: string, guesses: string[], lexicon: { forms: Set<string> } | null): MysteryRejected['reason'] | null {
  if (guesses.includes(guess)) return 'repeated';
  if (guess === solution || !lexicon) return null;
  if (FALLBACK.some((item) => item.word === guess)) return null;
  return lexicon.forms.has(guess) ? null : 'unknown';
}
/** Minuit à Paris au début d'un jour (AAAA-MM-JJ). */
function parisMidnight(day: string) {
  for (const offset of ['+01:00', '+02:00']) {
    const at = new Date(`${day}T00:00:00${offset}`);
    if (pilotDayOf(at) === day && pilotDayOf(new Date(at.getTime() - 1)) !== day) return at.toISOString();
  }
  return new Date(`${day}T00:00:00+01:00`).toISOString();
}
const shiftDay = (day: string, offset: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};
/** Statistiques de l'élève (MysteryRules.stats) : parties terminées (et jours d'avant du simulateur), série, répartition. */
function mysteryStats(learnerId: string): MysteryStats {
  const store = data();
  const day = today();
  const days = new Map<string, { solved: boolean; tries: number }>();
  for (const round of store.rounds) {
    if (round.learnerId !== learnerId || round.game !== 'mystery' || round.status !== 'finished' || !round.dailyWord) continue;
    const played = round.dailyWord.slice(-10);
    if (played <= day && !days.has(played)) days.set(played, { solved: (round.result?.score ?? 0) > 0, tries: round.guesses.length });
  }
  for (const past of store.days ?? []) {
    if (past.learnerId === learnerId && past.day <= day && !days.has(past.day)) days.set(past.day, past);
  }
  const distribution = Array.from({ length: MYSTERY_TRIES }, () => 0);
  if (!days.size) return { played: 0, solved: 0, streak: 0, best: 0, distribution };
  let solved = 0;
  for (const item of days.values()) {
    if (!item.solved) continue;
    solved++;
    distribution[Math.min(MYSTERY_TRIES, Math.max(1, item.tries)) - 1]++;
  }
  let cursor = days.has(day) ? day : shiftDay(day, -1);
  let streak = 0;
  while (days.has(cursor)) { streak++; cursor = shiftDay(cursor, -1); }
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const played of [...days.keys()].sort()) {
    run = previous && shiftDay(previous, 1) === played ? run + 1 : 1;
    best = Math.max(best, run);
    previous = played;
  }
  return { played: days.size, solved, streak, best: Math.max(best, streak), distribution };
}
/**
 * Fiche du mot du jour (GameResource.entry) : entrée du cours de l'élève (pluriel, exemple, son), sinon ligne du lexique
 * (le simulateur tire l'école dans la liste fixe : sa fiche vient du lexique quand le mot y est), sinon le mot seul.
 */
async function mysteryEntryOf(actor: UserRec, request: Context['request'], word: WordRec): Promise<MysteryEntry> {
  const display = word.article ? `${word.word[0].toLocaleUpperCase('de')}${word.word.slice(1)}` : word.word;
  const entries = await gameEntries(actor, request);
  const own = entries.find((entry) => entry.ref === word.ref && mysteryWord(entry.word) === word.word)
    ?? entries.find((entry) => entry.ref.startsWith('lexicon:') && mysteryWord(entry.word) === word.word && (entry.article ?? null) === word.article);
  const row = mysteryEntry(word.word, word.article);
  const plural = (value: string | null | undefined) => {
    const clean = (value ?? '').normalize('NFC').trim().replace(/^die /, '').trim();
    return !clean || clean.includes('(') || clean === '-' || clean === '–' || clean.includes(' ') ? null : clean;
  };
  if (!own && !row) {
    return { word: display, article: word.article, plural: null, partOfSpeech: word.article ? 'noun' : null, translation: word.translation, translationEn: (word.ref ? FALLBACK_EN.get(word.ref) : null) ?? null, example: null, audio: null };
  }
  return {
    word: bareMystery(own?.word ?? row?.word) ?? display, article: word.article, plural: plural(own?.plural ?? row?.plural),
    partOfSpeech: own?.partOfSpeech ?? row?.partOfSpeech ?? null, translation: word.translation,
    translationEn: (own?.translationEn ?? row?.translationEn)?.trim() || null, example: own?.example?.trim() || null,
    audio: own?.audio?.url ? own.audio : null,
  };
}
async function mysteryRound(actor: UserRec, request: Context['request']) {
  const word = await todayWord(actor, request);
  const store = data();
  let round = store.rounds.find((item) => item.learnerId === actor.id && item.game === 'mystery' && item.dailyWord === word.key);
  if (!round) {
    round = {
      id: newId(), learnerId: actor.id, game: 'mystery', items: [{ id: 'w', word: null, article: null, translation: null, translationEn: null, lang: null, tokens: null }],
      status: 'open', startedAt: now(), expiresAt: parisMidnight(shiftDay(today(), 1)), finishedAt: null, result: null, challengeId: null, clientId: newId(),
      attempts: {}, guesses: [], dailyWord: word.key,
    };
    store.rounds.push(round);
  }
  return { word, round };
}
async function mysteryView(actor: UserRec, request: Context['request'], word: WordRec, round: RoundRec, rejected?: MysteryRejected): Promise<MysteryState> {
  const finished = round.status !== 'open';
  const hintUsed = Boolean(round.hint);
  const entry = finished || hintUsed ? await mysteryEntryOf(actor, request, word) : null;
  const day = word.key.slice(-10);
  return {
    day, scope: word.scope, length: [...word.word].length, maxTries: MYSTERY_TRIES, guesses: round.guesses.map((guess) => ({ word: guess, letters: feedback(guess, word.word) })),
    solved: round.guesses.includes(word.word), finished, solution: finished ? word.word : null, article: finished ? word.article : null,
    translation: finished ? word.translation : null, score: finished ? round.result?.score ?? 0 : null, roundId: round.id,
    ...(finished && entry ? { entry } : {}), hintUsed,
    ...(hintUsed ? { hint: { translation: word.translation, ...(entry?.translationEn ? { translationEn: entry.translationEn } : {}) } } : {}),
    hintAfter: HINT_AFTER, hintCost: HINT_COST, refused: [...(round.refused ?? [])], ...(rejected ? { rejected } : {}),
    stats: mysteryStats(actor.id), nextAt: parisMidnight(shiftDay(day, 1)),
  };
}
async function mysteryToday({ actor, request }: Context) {
  requireLearner(actor);
  const { word, round } = await mysteryRound(actor, request);
  return mysteryView(actor, request, word, round);
}
async function mysteryGuess({ actor, body, request }: Context) {
  requireLearner(actor);
  const { word, round } = await mysteryRound(actor, request);
  if (round.status !== 'open') throw conflict(MYSTERY_PLAYED);
  const length = [...word.word].length;
  const guess = String(body.guess ?? '').normalize('NFC').trim().toLocaleLowerCase('de');
  if ([...guess].length !== length || !WORD.test(guess)) throw invalid(`Le mot doit avoir ${length} lettres (a à z, ä, ö, ü, ß).`);
  if (guess !== word.word) await loadCourseLibrary(request);
  const reason = mysteryRefusal(guess, word.word, round.guesses, guess === word.word ? null : mysteryLexicon());
  if (reason) {
    if (reason === 'unknown') {
      const list = round.refused ?? [];
      if (!list.includes(guess) && list.length < MAX_REFUSED) round.refused = [...list, guess];
    }
    return mysteryView(actor, request, word, round, { word: guess, reason });
  }
  round.guesses.push(guess);
  const solved = guess === word.word;
  if (solved || round.guesses.length >= MYSTERY_TRIES) {
    const score = mysteryScore(round.guesses.length, solved, Boolean(round.hint));
    const words: LetterProposal[] = (round.refused ?? []).map((text) => ({ text, status: 'unknown', points: 0, reportable: true }));
    complete(actor, round, { score, maxScore: 600, correct: solved ? 1 : 0, total: 1, durationMs: Math.min(3_600_000, Date.now() - Date.parse(round.startedAt)),
      flags: [], details: [{ itemId: 'w', correct: solved, expected: solved ? null : word.word, ...(words.length ? { words } : {}) }] });
  }
  signal();
  return mysteryView(actor, request, word, round);
}
/** EVO-147 : indice (la traduction) après trois essais ; rejouable sans effet ; 409 avant, ou si le jour est joué. */
async function mysteryHint({ actor, request }: Context) {
  requireLearner(actor);
  const { word, round } = await mysteryRound(actor, request);
  if (round.status !== 'open') throw conflict(MYSTERY_PLAYED);
  if (!round.hint) {
    if (round.guesses.length < HINT_AFTER) throw conflict(HINT_LATER);
    round.hint = true;
    signal();
  }
  return mysteryView(actor, request, word, round);
}

// ---------------------------------------------------------------------------------------------------------------------
// Défis
// ---------------------------------------------------------------------------------------------------------------------

const isOpen = (challenge: ChallengeRec) => challenge.status === 'open' && Date.parse(challenge.dueAt) > Date.now();
const entryOf = (challengeId: string, learnerId: string) => data().entries.find((item) => item.challengeId === challengeId && item.learnerId === learnerId);
function schoolWide(actor: UserRec, challenge: ChallengeRec) {
  const school = learnerSchool(actor);
  return challenge.scopeKind === 'school' && Boolean(school) && school?.id === challenge.schoolId;
}
/** Classes actives de l'appelant (lot A), avec son rôle dans chacune. */
type GameClass = ReturnType<typeof gameClasses>[number] & { role: 'teacher' | 'learner' };
const classesOf = (userId: string): GameClass[] => gameClasses().flatMap((clazz): GameClass[] => clazz.teacherIds.includes(userId)
  ? [{ ...clazz, role: 'teacher' }] : clazz.learners.some((item) => item.id === userId) ? [{ ...clazz, role: 'learner' }] : []);
function visibleTo(actor: UserRec, challenge: ChallengeRec) {
  if (challenge.authorId === actor.id || entryOf(challenge.id, actor.id)) return true;
  if (challenge.scopeKind === 'school') return gameSchoolOf(actor.id)?.id === challenge.schoolId;
  if (challenge.scopeKind === 'class') return classesOf(actor.id).some((clazz) => clazz.id === challenge.scopeId);
  if (challenge.scopeKind === 'learner' && challenge.schoolId) {
    const school = gameSchoolOf(actor.id);
    return Boolean(school && school.role !== 'learner' && school.id === challenge.schoolId);
  }
  return false;
}
function received(actor: UserRec) {
  return data().challenges.filter((item) => item.authorId !== actor.id && (entryOf(item.id, actor.id) || schoolWide(actor, item)));
}
function playable(actor: UserRec, challenge: ChallengeRec) {
  const entry = entryOf(challenge.id, actor.id);
  return isOpen(challenge) && (entry ? entry.status === 'pending' : schoolWide(actor, challenge));
}
function challengeView(actor: UserRec, challenge: ChallengeRec, detail: boolean): Challenge {
  const entries = data().entries.filter((item) => item.challengeId === challenge.id);
  const entry = entries.find((item) => item.learnerId === actor.id);
  const open = isOpen(challenge);
  const author = challenge.authorId === actor.id;
  const mineStatus: ChallengeEntryStatus | null = entry?.status ?? (schoolWide(actor, challenge) ? 'pending' : null);
  const participant = !author && mineStatus !== null;
  const played = entries.filter((item) => item.status === 'played' || item.status === 'won').length;
  return {
    id: challenge.id, game: challenge.game, author: { id: challenge.authorId, name: challenge.authorName }, authorRole: challenge.authorRole,
    targetScore: challenge.targetScore, scope: { kind: challenge.scopeKind, id: challenge.scopeId, name: challenge.scopeName },
    createdAt: challenge.createdAt, dueAt: challenge.dueAt, status: open ? 'open' : challenge.status === 'open' ? 'closed' : challenge.status,
    closedAt: challenge.closedAt,
    me: {
      role: author ? 'author' : participant ? 'participant' : 'viewer', status: author ? null : mineStatus, bestScore: entry?.bestScore ?? null,
      canPlay: participant && open && mineStatus !== 'declined', canDecline: participant && open && mineStatus === 'pending',
      canCancel: author && challenge.status === 'open' && played === 0,
    },
    counts: { participants: entries.length, played, won: entries.filter((item) => item.status === 'won').length },
    participants: detail ? [...entries].sort((a, b) => (b.bestScore ?? -1) - (a.bestScore ?? -1) || a.learnerName.localeCompare(b.learnerName))
      .map((item) => ({ learnerId: item.learnerId, name: item.learnerName, status: item.status, bestScore: item.bestScore, me: item.learnerId === actor.id })) : null,
  };
}
function closeDue() {
  for (const challenge of data().challenges) {
    if (challenge.status !== 'open' || Date.parse(challenge.dueAt) > Date.now()) continue;
    challenge.status = 'closed';
    challenge.closedAt = now();
    for (const entry of data().entries) if (entry.challengeId === challenge.id && entry.status === 'pending') entry.status = 'expired';
  }
}

function listChallenges({ actor, query }: Context) {
  authorRole(actor);
  closeDue();
  const box = query.get('box') ?? 'received';
  const status = query.get('status') ?? 'open';
  if (box !== 'received' && box !== 'sent') throw invalid('box : received ou sent.');
  if (status !== 'open' && status !== 'closed') throw invalid('status : open ou closed.');
  const list = box === 'sent' ? data().challenges.filter((item) => item.authorId === actor.id) : actor.role === 'learner' ? received(actor) : [];
  return {
    challenges: list.filter((item) => (status === 'open') === isOpen(item)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50)
      .map((item) => challengeView(actor, item, false)),
  };
}
function recipients({ actor }: Context): ChallengeRecipients {
  const role = authorRole(actor);
  const school = gameSchoolOf(actor.id);
  const classes = classesOf(actor.id).filter((clazz) => clazz.role === role);
  const options = classes.map((clazz) => ({ id: clazz.id, name: clazz.name, levelCode: clazz.levelCode }));
  if (role === 'learner') {
    const mates = new Map<string, ChallengeRecipients['classmates'][number]>();
    if (school && school.role === 'learner') {
      for (const item of school.learners) if (item.id !== actor.id) mates.set(item.id, { id: item.id, shortName: shortName(item.name), photoUrl: null, via: 'school' });
    }
    for (const clazz of classes) {
      for (const item of clazz.learners) {
        if (item.id !== actor.id && !mates.has(item.id)) mates.set(item.id, { id: item.id, shortName: shortName(item.name), photoUrl: null, via: 'class' });
      }
    }
    const classmates = [...mates.values()].sort((a, b) => a.shortName.localeCompare(b.shortName, 'fr'));
    return { role, classmates, classes: options, school: null };
  }
  return { role, classmates: [], classes: options, school: school && school.role !== 'learner' ? { id: school.id, name: school.name } : null };
}
function detail({ actor, params }: Context) {
  closeDue();
  const challenge = data().challenges.find((item) => item.id === params[0].toLowerCase());
  if (!challenge || !visibleTo(actor, challenge)) throw notFound(NOT_FOUND);
  return challengeView(actor, challenge, true);
}
function create({ actor, body }: Context) {
  const role = authorRole(actor);
  const store = data();
  if (!ROUND_GAMES.includes(body.game as RoundGameId)) throw invalid('Ce jeu ne se joue pas en défi.');
  const days = body.dueInDays === undefined || body.dueInDays === null ? 3 : body.dueInDays;
  if (!Number.isInteger(days) || (days as number) < 1 || (days as number) > 14) throw invalid('dueInDays : de 1 à 14 jours.');
  if (!isUuid(body.clientId)) throw invalid('clientId invalide.');
  const replay = store.challenges.find((item) => item.authorId === actor.id && item.clientId === body.clientId);
  if (replay) return challengeView(actor, replay, true);
  const to = (body.to ?? {}) as Json;
  if (!isUuid(to.id) || typeof to.kind !== 'string') throw invalid('Indiquez à qui s’adresse le défi (to).');
  if (role === 'learner' && to.kind !== 'learner' && to.kind !== 'class') throw forbidden('Un élève défie un camarade ou sa classe.');
  if (role === 'teacher' && to.kind !== 'class' && to.kind !== 'school') throw forbidden('Un professeur défie sa classe ou son école.');
  if (to.kind === 'learner' && to.id === actor.id) throw invalid('Vous ne pouvez pas vous défier vous-même.');
  let target: number | null = null;
  if (body.roundId) {
    const round = store.rounds.find((item) => item.id === body.roundId && item.learnerId === actor.id && item.status === 'finished');
    if (!round?.result) throw notFound('Manche introuvable.');
    if (round.game !== body.game) throw invalid('Cette manche n’est pas de ce jeu.');
    if (round.result.flags.includes('too_fast')) throw conflict('Cette manche ne compte pas : elle a été jouée trop vite.');
    target = round.result.score;
  } else if (body.targetScore !== undefined && body.targetScore !== null) {
    if (!Number.isInteger(body.targetScore) || (body.targetScore as number) < 0 || (body.targetScore as number) > 100_000) throw invalid('Le score à battre : de 0 à 100 000 points.');
    target = body.targetScore as number;
  }
  const school = gameSchoolOf(actor.id);
  let scopeName = '';
  let schoolId = school?.id ?? null;
  let entries: { id: string; name: string }[] = [];
  if (to.kind === 'learner') {
    const mate = (school?.role === 'learner' ? school.learners.find((item) => item.id === to.id) : null)
      ?? classesOf(actor.id).filter((clazz) => clazz.role === 'learner').flatMap((clazz) => clazz.learners).find((item) => item.id === to.id);
    if (!mate) throw forbidden('Ce camarade ne partage ni votre école ni une de vos classes.');
    scopeName = shortName(mate.name);
    entries = [{ id: mate.id, name: scopeName }];
  } else if (to.kind === 'class') {
    const clazz = classesOf(actor.id).find((item) => item.id === to.id && item.role === role);
    if (!clazz) throw forbidden(role === 'learner' ? 'Vous ne faites pas partie de cette classe.' : 'Vous n’enseignez pas dans cette classe.');
    scopeName = clazz.name;
    schoolId = clazz.schoolId;
    entries = clazz.learners.filter((item) => item.id !== actor.id).map((item) => ({ id: item.id, name: shortName(item.name) }));
  } else {
    if (!school || school.id !== to.id || school.role === 'learner') throw forbidden('Vous n’enseignez pas dans cette école.');
    scopeName = school.name;
  }
  const dayStart = today();
  const mineToday = store.challenges.filter((item) => item.authorId === actor.id && pilotDayOf(item.createdAt) >= dayStart);
  if (store.challenges.filter((item) => item.authorId === actor.id && isOpen(item)).length >= 20) throw conflict('Vous avez déjà 20 défis en cours : attendez qu’ils se terminent.');
  if (role === 'learner' && mineToday.length >= 10) throw conflict('Vous avez déjà lancé 10 défis aujourd’hui : réessayez demain.');
  if (role === 'learner' && to.kind === 'class' && mineToday.filter((item) => item.scopeKind === 'class').length >= 2) {
    throw conflict('Vous avez déjà défié 2 classes aujourd’hui : réessayez demain.');
  }
  const authorName = role === 'learner' ? shortName(actor.displayName) : actor.displayName;
  const challenge: ChallengeRec = {
    id: newId(), authorId: actor.id, authorRole: role, authorName, game: body.game as RoundGameId, targetScore: target,
    scopeKind: to.kind as ChallengeRec['scopeKind'], scopeId: to.id, scopeName, schoolId, createdAt: now(),
    dueAt: new Date(Date.now() + (days as number) * DAY).toISOString(), status: 'open', closedAt: null, clientId: body.clientId,
  };
  store.challenges.push(challenge);
  for (const entry of entries) {
    store.entries.push({ challengeId: challenge.id, learnerId: entry.id, learnerName: entry.name, status: 'pending', bestScore: null, playedAt: null });
    notify(entry.id, 'game_challenge_received', `Nouveau défi : ${gameLabels[challenge.game].label}`,
      `${authorName}${to.kind === 'class' ? ` défie la classe « ${scopeName} »` : ' vous défie'} : ${target === null ? 'faire de votre mieux' : `battre ${target} points`}.`,
      `/espace/jeux/defis?defi=${challenge.id}`, entry.id);
  }
  signal();
  return challengeView(actor, challenge, true);
}
function decline({ actor, params }: Context) {
  const store = data();
  const challenge = store.challenges.find((item) => item.id === params[0].toLowerCase());
  if (!challenge || challenge.authorId === actor.id || !(entryOf(challenge.id, actor.id) || schoolWide(actor, challenge))) throw notFound(NOT_FOUND);
  if (!isOpen(challenge)) throw conflict(CLOSED);
  let entry = entryOf(challenge.id, actor.id);
  if (!entry) { entry = { challengeId: challenge.id, learnerId: actor.id, learnerName: shortName(actor.displayName), status: 'pending', bestScore: null, playedAt: null }; store.entries.push(entry); }
  if (entry.status === 'pending') entry.status = 'declined';
  signal();
  return challengeView(actor, challenge, true);
}
function cancel({ actor, params }: Context) {
  const challenge = data().challenges.find((item) => item.id === params[0].toLowerCase());
  if (!challenge || !visibleTo(actor, challenge)) throw notFound(NOT_FOUND);
  if (challenge.authorId !== actor.id) throw forbidden('Seul l’auteur annule son défi.');
  if (challenge.status !== 'open') throw conflict(CLOSED);
  if (data().entries.some((item) => item.challengeId === challenge.id && (item.status === 'played' || item.status === 'won'))) {
    throw conflict('Quelqu’un a déjà relevé ce défi : il ne peut plus être annulé.');
  }
  challenge.status = 'cancelled';
  challenge.closedAt = now();
  signal();
  return challengeView(actor, challenge, true);
}

// ---------------------------------------------------------------------------------------------------------------------
// Classements (Suivi)
// ---------------------------------------------------------------------------------------------------------------------

function board({ actor, params, query }: Context): GameBoard {
  const school = gameSchoolOf(actor.id);
  const schoolId = params[0].toLowerCase();
  if (actor.role !== 'admin' && school?.id !== schoolId) throw forbidden('Cette page est réservée aux membres de l’école.');
  if (school && !school.rankingEnabled) throw conflict('Le classement est désactivé dans cette école.');
  return ranking(actor, { kind: 'school', id: schoolId, name: school?.name ?? '' }, school?.learners ?? [], school?.hidden ?? [], query);
}
/** Classement d'une classe : ses membres, les professeurs de son école et l'administration ; classe inconnue : 404. */
function classBoard({ actor, params, query }: Context): GameBoard {
  const clazz = gameClasses().find((item) => item.id === params[0].toLowerCase());
  if (!clazz) throw notFound('Classe introuvable.');
  const school = gameSchoolOf(actor.id);
  const member = clazz.teacherIds.includes(actor.id) || clazz.learners.some((item) => item.id === actor.id);
  const schoolTeacher = Boolean(school && school.role !== 'learner' && clazz.schoolId && school.id === clazz.schoolId);
  if (actor.role !== 'admin' && !member && !schoolTeacher) throw forbidden('Cette page est réservée aux membres de la classe.');
  return ranking(actor, { kind: 'class', id: clazz.id, name: clazz.name }, clazz.learners, school?.hidden ?? [], query);
}
function ranking(actor: UserRec, scope: GameBoard['scope'], learners: { id: string; name: string }[], hiddenIds: string[], query: URLSearchParams): GameBoard {
  const game = (query.get('game') ?? 'memory') as GameId;
  const period = (query.get('period') ?? 'week') as GamePeriod;
  if (!ALL_GAMES.includes(game)) throw invalid('Jeu inconnu.');
  if (!['week', 'all', 'day'].includes(period)) throw invalid('Période inconnue : week, all ou day.');
  const hidden = new Set(hiddenIds);
  const start = periodStart(period);
  const scored = learners.filter((item) => !hidden.has(item.id) || item.id === actor.id).map((item) => ({
    item, best: data().bests.find((best) => best.learnerId === item.id && best.game === game && best.period === period && best.periodStart === start),
  })).filter((row): row is { item: typeof row.item; best: BestRec } => Boolean(row.best))
    .sort((a, b) => b.best.score - a.best.score || a.best.durationMs - b.best.durationMs || shortName(a.item.name).localeCompare(shortName(b.item.name), 'fr'));
  const rows = scored.reduce<GameBoard['rows']>((list, row, index) => {
    const rank = index > 0 && scored[index - 1].best.score === row.best.score ? list[index - 1].rank : index + 1;
    list.push({ rank, learnerId: row.item.id, name: shortName(row.item.name), photoUrl: null, score: row.best.score, me: row.item.id === actor.id });
    return list;
  }, []);
  return {
    scope, game, period, periodStart: start, hidden: hidden.has(actor.id), rows, me: rows.find((row) => row.me) ?? null,
  };
}
function scopes({ actor }: Context) {
  const school = gameSchoolOf(actor.id);
  return {
    scopes: [
      ...(school && school.rankingEnabled ? [{ kind: 'school' as const, id: school.id, name: school.name }] : []),
      ...classesOf(actor.id).map((clazz) => ({ kind: 'class' as const, id: clazz.id, name: clazz.name })),
    ],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// EVO-160 : « ce mot existe » (comme LexiconService.report et roundReports)
// ---------------------------------------------------------------------------------------------------------------------

const REPORT_GAMES = ['categories', 'letters', 'longest', 'anagrams', 'mystery'];
const REPORT_WITHIN = 7 * DAY;
/** Mot écrit sans son article (StadtLandFluss.bare), nettoyé ; null s'il est vide. */
function bare(typed: string | null | undefined) {
  const text = clean(typed);
  if (!text) return null;
  const space = text.indexOf(' ');
  const rest = space > 0 && ARTICLE_WORDS.has(text.slice(0, space).toLocaleLowerCase('de')) ? text.slice(space + 1).trim() : text;
  return rest || null;
}
/** Mot refusé dans la correction enregistrée de la manche (jamais d'après le client), sans article ; null sinon. */
function refusedWord(round: RoundRec, itemId: string, typed: string) {
  const wanted = keyOf(bare(typed) ?? '');
  if (!wanted || !round.result) return null;
  const detail = round.result.details.find((item) => item.itemId === itemId);
  if (!detail) return null;
  const clip = (word: string) => word.normalize('NFC').trim().slice(0, 40);
  if (round.game === 'categories') {
    const given = detail.reportable ? bare(detail.given) : null;
    return given && keyOf(given) === wanted ? clip(given) : null;
  }
  for (const proposal of detail.words ?? []) {
    const text = proposal.reportable ? bare(proposal.text) : null;
    if (text && keyOf(text) === wanted) return clip(text);
  }
  return null;
}
const reportView = (report: ReturnType<typeof addReport>) => ({ id: report.id, itemId: report.itemId, word: report.word, status: report.status,
  createdAt: report.createdAt });
function wordReports({ actor, params }: Context) {
  const round = mine(actor, params[0]);
  return { reports: roundReports(actor.id, round.id).map(reportView), left: Math.max(0, REPORTS_PER_DAY - reportsToday(actor.id)) };
}
function reportWord({ actor, params, body }: Context) {
  const itemId = typeof body.itemId === 'string' ? body.itemId : '';
  const typed = typeof body.word === 'string' ? body.word : '';
  if (!itemId || !typed.trim()) throw invalid('Indiquez la case (itemId) et le mot (word).');
  const meaning = typeof body.meaning === 'string' ? body.meaning.trim().replace(/\s+/g, ' ') || null : null;
  if (meaning && meaning.length > 140) throw invalid('Le sens : 140 caractères au plus.');
  const round = mine(actor, params[0]);
  if (!REPORT_GAMES.includes(round.game)) throw conflict('Les mots de ce jeu ne se signalent pas.');
  if (round.status !== 'finished' || !round.finishedAt) throw conflict('Terminez d’abord la partie.');
  if (Date.parse(round.finishedAt) < Date.now() - REPORT_WITHIN) throw conflict('Cette partie date de plus de 7 jours : signalez le mot à votre prochaine partie.');
  const item = round.items.find((candidate) => candidate.id === itemId);
  if (!item) throw notFound('Case introuvable dans cette partie.');
  const word = refusedWord(round, itemId, typed);
  if (!word) throw conflict('Ce mot n’a pas été refusé dans cette partie.');
  const theme = round.game === 'categories' ? item.kind ?? null : null;
  if (knownExtra(word, theme)) throw conflict('Ce mot est déjà dans le lexique LinguaKlar : il compte dès votre prochaine partie.');
  if (pendingOf(actor.id, word)) throw conflict('Vous avez déjà signalé ce mot : l’équipe LinguaKlar le relit.');
  if (reportsToday(actor.id) >= REPORTS_PER_DAY) throw conflict('Vous avez signalé 10 mots aujourd’hui : revenez demain.');
  const report = addReport({ learnerId: actor.id, levelCode: learnerLevel(actor) ?? 'A1', roundId: round.id, game: round.game, itemId, theme,
    letter: item.context ? item.context.slice(0, 20) : null, word, meaning });
  signal();
  return { status: 201, body: reportView(report) };
}

export const routes: Route[] = [
  ['GET', /^\/learning\/games$/, overview],
  ['POST', /^\/learning\/games\/(match|typing|listening|speed|memory|articles|sentence|genders|plurals|cases|verbs|categories|conjugation|declension|letters|longest|anagrams)\/rounds$/, start],
  ['POST', new RegExp(`^/learning/games/rounds/${UUID}/answers$`), answerSentence],
  ['GET', new RegExp(`^/learning/games/rounds/${UUID}/word-reports$`), wordReports],
  ['POST', new RegExp(`^/learning/games/rounds/${UUID}/word-reports$`), reportWord],
  ['POST', new RegExp(`^/learning/games/rounds/${UUID}/finish$`), finish],
  ['POST', new RegExp(`^/learning/games/rounds/${UUID}/abandon$`), abandon],
  ['GET', /^\/learning\/games\/history$/, history],
  ['GET', /^\/learning\/games\/mystery\/today$/, mysteryToday],
  ['POST', /^\/learning\/games\/mystery\/guesses$/, mysteryGuess],
  ['POST', /^\/learning\/games\/mystery\/hint$/, mysteryHint],
  ['GET', /^\/learning\/challenges$/, listChallenges],
  ['POST', /^\/learning\/challenges$/, create],
  ['GET', /^\/learning\/challenges\/recipients$/, recipients],
  ['GET', new RegExp(`^/learning/challenges/${UUID}$`), detail],
  ['POST', new RegExp(`^/learning/challenges/${UUID}/decline$`), decline],
  ['POST', new RegExp(`^/learning/challenges/${UUID}/cancel$`), cancel],
  ['GET', new RegExp(`^/schools/${UUID}/leaderboards$`), board],
  ['GET', new RegExp(`^/classes/${UUID}/leaderboards$`), classBoard],
  ['GET', /^\/games\/scopes$/, scopes],
];

/** Essais : nom d'un compte simulé (aucun usage hors du simulateur). */
export const mockGamesUser = (id: string) => userById(id)?.displayName ?? null;

/**
 * EVO-151 : chiffres des jeux pour le profil d'un camarade (comme `ClassmateRules` d'Apprentissage) : meilleurs scores de
 * tous les temps des deux élèves, et défis de camarade à camarade échangés entre eux, issue vue par celui qui regarde.
 */
export function classmateGames(viewerId: string, learnerId: string) {
  const store = data();
  const bestOf = (id: string, game: GameId) => store.bests.find((item) => item.learnerId === id && item.game === game && item.period === 'all')?.score ?? null;
  const games = ALL_GAMES.map((game) => ({ game, best: bestOf(learnerId, game), mine: viewerId === learnerId ? null : bestOf(viewerId, game) }))
    .filter((item) => item.best !== null || item.mine !== null);
  const between = viewerId === learnerId ? [] : store.challenges
    .filter((item) => item.scopeKind === 'learner' && ((item.authorId === viewerId && item.scopeId === learnerId) || (item.authorId === learnerId && item.scopeId === viewerId)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const recent = between.slice(0, 200).map((challenge) => {
    const author = challenge.authorId === viewerId;
    const entry = store.entries.find((item) => item.challengeId === challenge.id && item.learnerId === challenge.scopeId) ?? null;
    const open = isOpen(challenge);
    let outcome: 'won' | 'lost' | 'even' | 'played' | 'pending' | 'declined' | 'expired' | 'cancelled';
    if (challenge.status === 'cancelled') outcome = 'cancelled';
    else if (!entry || entry.status === 'pending') outcome = open ? 'pending' : 'expired';
    else if (entry.status === 'declined' || entry.status === 'expired') outcome = entry.status;
    else if (entry.status === 'won') outcome = author ? 'lost' : 'won';
    else if (challenge.targetScore === null || entry.bestScore === null) outcome = 'played';
    else if (entry.bestScore === challenge.targetScore) outcome = 'even';
    else outcome = author ? 'won' : 'lost';
    const theirs = entry?.bestScore ?? null;
    return {
      id: challenge.id, game: challenge.game, direction: author ? 'sent' as const : 'received' as const, outcome,
      myScore: author ? challenge.targetScore : theirs, theirScore: author ? theirs : challenge.targetScore, targetScore: challenge.targetScore,
      createdAt: challenge.createdAt, dueAt: challenge.dueAt,
    };
  });
  const count = (outcome: string) => recent.filter((item) => item.outcome === outcome).length;
  return {
    games,
    challenges: {
      total: recent.length, won: count('won'), lost: count('lost'), even: count('even'), played: count('played'), open: count('pending'),
      recent: recent.slice(0, 5),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// EVO-154 : manches des parties en direct (mock-live-race.ts)
// ---------------------------------------------------------------------------------------------------------------------

/** Élément d'un tirage commun (opaque pour le simulateur des parties en direct). */
export type LiveItem = ItemRec;

/** Réponses gardées d'une manche (comme GameRules.kept) : première réponse à chaque élément, hors temps ignorées. */
function keptAnswers(round: RoundRec, answers: GameAnswer[]): GameAnswer[] {
  const known = new Set(round.items.map((item) => item.id));
  const seen = new Set<string>();
  return answers.filter((answer) => {
    if (!answer || !known.has(answer.itemId) || seen.has(answer.itemId)) return false;
    seen.add(answer.itemId);
    return !(timed(round.game) && Number(answer.atMs) > 60_500);
  });
}

/**
 * Tirage commun d'une partie en direct (comme LiveRaceContent) : mots lisibles du jeu de cartes de l'élève qui lance (le
 * simulateur n'a pas de lexique par niveau), graine de la salle ; Paires cachées 12 tuiles, Der/die/das 40 noms, Phrase
 * en désordre 5 phrases, Contre-la-montre 40 mots, autres jeux de cartes 10 mots (5 au moins) ; null s'il en manque.
 */
export async function liveItems(actor: UserRec, request: Context['request'], game: RoundGameId, seedText: string): Promise<LiveItem[] | null> {
  const entries = await gameEntries(actor, request);
  const next = random(hash(seedText));
  // EVO-147 : comme LiveRaceResource (GameRules.view), le direct ne sert pas l'adresse du son.
  if (game === 'memory') return memoryItems(entries, next)?.map((tile) => ({ ...tile, audio: null })) ?? null;
  if (game === 'articles') return articleItems(entries, next);
  if (game === 'sentence') return sentenceItems(entries, next);
  // EVO-158 : les éléments du niveau de l'élève qui lance (comme LiveRaceContent : 12, 8 au moins).
  if (isSortGame(game)) { const level = learnerLevel(actor); return level && VERSIONS[level] ? sortItems(game, [level], next) : null; }
  // EVO-159 : même lettre et mêmes colonnes, mêmes tableaux pour tous (niveau de l'élève qui lance et niveaux d'avant).
  if (isGridGame(game)) { const level = learnerLevel(actor); return level && VERSIONS[level] ? gridItems(game, level, next) : null; }
  // EVO-160 : mêmes lettres pour tous, tirées du lexique LinguaKlar du niveau de l'élève qui lance.
  if (isLetterGame(game)) {
    await loadCourseLibrary(request);
    const level = learnerLevel(actor);
    return level && VERSIONS[level] ? letterItems(game, level, next) : null;
  }
  return cardItems(entries, next, game, game === 'speed' ? 40 : 10, 5);
}

/** Mots d'un jeu de cartes (comme LiveRaceContent.cards) : traductions distinctes, `wanted` au plus, `min` au moins. */
function cardItems(entries: Entry[], next: () => number, game: RoundGameId, wanted: number, min: number): ItemRec[] | null {
  const translations = new Set<string>();
  // EVO-147 (LiveRaceContent.cards) : Écrire le mot ne tire que des mots qui s'écrivent.
  const pool = shuffle(readable(entries), next).filter((entry) => game !== 'typing' || typable(entry.word)).filter((entry) => {
    const key = translationKey(entry.translation);
    if (translations.has(key)) return false;
    translations.add(key);
    return true;
  });
  if (pool.length < min) return null;
  return pool.slice(0, wanted).map((entry, index) => ({
    id: `c${index + 1}`, word: entry.word, article: entry.article, translation: entry.translation, translationEn: entry.translationEn,
    lang: null, tokens: null, facet: game === 'typing' ? 'recall' : 'meaning', partOfSpeech: entry.partOfSpeech, source: entry.ref,
    // EVO-147 (Item.card) : pluriel et son du cours pour la liste des mots de la fin.
    ...(/\p{L}/u.test(entry.plural ?? '') ? { plural: (entry.plural as string).normalize('NFC').trim() } : {}), ...(entry.audio?.url ? { audio: entry.audio } : {}),
  }));
}

/** Manche d'un joueur d'une partie en direct : mêmes éléments pour tous, début au départ, limite + 15 s (comme le service). */
export function insertLiveRound(learnerId: string, game: RoundGameId, items: LiveItem[], startedAt: number, matchId: string): string {
  const round: RoundRec = {
    id: newId(), learnerId, game, items: structuredClone(items), status: 'open', startedAt: new Date(startedAt).toISOString(),
    expiresAt: new Date(startedAt + (limitSeconds(game) ? (limitSeconds(game) as number) * 1000 : 5 * 60_000) + 15_000).toISOString(), finishedAt: null, result: null,
    challengeId: null, clientId: newId(), attempts: {}, guesses: [], dailyWord: null, matchId,
  };
  data().rounds.push(round);
  return round.id;
}

/** État d'une manche en direct (lecture de la course) ; une manche échue encore ouverte devient nulle, comme au service. */
export function liveRound(roundId: string) {
  const round = data().rounds.find((item) => item.id === roundId);
  if (!round) return null;
  if (round.status === 'open' && Date.now() > Date.parse(round.expiresAt)) round.status = 'void';
  return { status: round.status, result: round.result, view: roundView(round), startedAt: Date.parse(round.startedAt) };
}

/**
 * Mots acceptés d'une manche de Stadt, Land, Fluss terminée (EVO-159, barème classique d'une partie en direct) : colonne →
 * mot du cours reconnu (« die Kartoffel ») ; jamais le texte écrit.
 */
export function liveCategoryWords(roundId: string): Map<string, string> {
  const round = data().rounds.find((item) => item.id === roundId);
  const found = new Map<string, string>();
  if (!round || round.game !== 'categories' || round.status !== 'finished') return found;
  for (const answer of round.answers ?? []) {
    const item = round.items.find((candidate) => candidate.id === answer.itemId);
    const verdict = item ? judgeWord(item, typeof answer.answer === 'string' ? answer.answer : null) : null;
    if (item && verdict?.status === 'accepted' && verdict.entry) found.set(item.id, entryText(verdict.entry));
  }
  return found;
}
/** Mots acceptés d'une colonne (joueurs fictifs d'une partie en direct). */
export const liveColumnWords = (item: LiveItem) => (item.grid?.words ?? []).map(entryText);
/** Cases à remplir d'un tableau (joueurs fictifs d'une partie en direct). */
export const liveTableCells = (item: LiveItem) => inputsOf(item);
/** EVO-160 : lettres de chaque mot possible d'un tirage (joueurs fictifs d'une partie en direct). */
export const liveLetterLengths = (item: LiveItem) => wordsOf(item).map((word) => word.letters.length);
/** EVO-160 : total affiché d'une partie de lettres (LetterGames.total) : mots possibles (Moisson), sinon éléments. */
export const liveLetterTotal = (game: RoundGameId, items: LiveItem[]) => (game === 'letters'
  ? items.reduce((sum, item) => sum + wordsOf(item).length, 0) : items.length);
/** EVO-160 : points au plus d'un tirage de lettres (défis LinguaKlar). */
export const letterScoreOf = (game: LetterGameId, items: LiveItem[]) => letterMaxScore(game, items);

/** Abandon d'une manche en direct (joueur parti). */
export function abandonLiveRound(roundId: string) {
  const round = data().rounds.find((item) => item.id === roundId);
  if (round?.status === 'open') { round.status = 'abandoned'; round.finishedAt = now(); }
}

/**
 * Avancement d'une manche en direct (comme LiveRaceRules.progress) : réponses données, justes, score, série et justesse
 * de la dernière ; Paires cachées : paires trouvées (sans série) ; Phrase en désordre : phrases closes (essais du serveur).
 */
export function liveProgress(roundId: string, answers: GameAnswer[], elapsedMs: number) {
  const none = { answered: 0, correct: 0, score: 0, streak: 0, last: null as boolean | null };
  const round = data().rounds.find((item) => item.id === roundId);
  if (!round) return none;
  const elapsed = Math.max(0, Math.min(Math.round(elapsedMs), 3_600_000));
  if (isLetterGame(round.game)) {
    // EVO-160 (LetterGames.progress) : Moisson — mots trouvés et points ; sinon éléments clos, réussis, points, série.
    const game = round.game;
    const outcome = letterOutcome(round, 0, new Set());
    if (game === 'letters') return { answered: outcome.correct, correct: outcome.correct, score: outcome.score, streak: 0, last: outcome.correct > 0 ? true : null };
    const closed = round.items.flatMap((item, index) => {
      const list = round.attempts[item.id] ?? [];
      return letterClosed(game, list) ? [{ at: Math.max(0, ...list.map((attempt) => attempt.atMs)), right: outcome.details[index]?.correct ?? false }] : [];
    }).sort((a, b) => a.at - b.at);
    let streak = 0;
    closed.forEach((item) => { streak = item.right ? streak + 1 : 0; });
    return { answered: closed.length, correct: outcome.correct, score: outcome.score, streak, last: closed.length ? closed[closed.length - 1].right : null };
  }
  if (isTableGame(round.game)) {
    // EVO-159 (GridGames.tableProgress) : cases des tableaux corrigés, cases justes, série de tableaux sans faute.
    const done = round.items.map((item) => ({ attempt: (round.attempts[item.id] ?? [])[0], cells: inputsOf(item) })).filter((table) => table.attempt)
      .sort((a, b) => a.attempt.atMs - b.attempt.atMs);
    let answered = 0;
    let right = 0;
    let streak = 0;
    let last: boolean | null = null;
    for (const table of done) {
      const good = Math.min(table.cells, table.attempt.right ?? 0);
      answered += table.cells;
      right += good;
      last = good === table.cells && table.cells > 0;
      streak = last ? streak + 1 : 0;
    }
    return { answered, correct: right, score: 10 * right, streak, last };
  }
  // EVO-147 (LiveRaceRules.articles) : Der, die, das chrono suit les réponses vérifiées (la liste envoyée est ignorée).
  if (round.game === 'articles') return articleProgress(articleTurns(round.items, round.attempts as Record<string, ArticleAttempt[]>, [], new Set()));
  // EVO-159 (StadtLandFluss.progress) : colonnes remplies seulement, points cachés jusqu'à la fin de la course.
  if (round.game === 'categories') return { ...none, answered: categoryKept(round, answers).size };
  if (isSortGame(round.game)) {
    // EVO-158 (LiveRaceRules.sorted) : éléments rangés au serveur, dans l'ordre des réponses ; pénalité du jeu par erreur.
    const sorted = round.items.map((item) => (round.attempts[item.id] ?? [])[0]).filter(Boolean).sort((a, b) => a.atMs - b.atMs);
    const correct = sorted.filter((attempt) => attempt.correct).length;
    let streak = 0;
    sorted.forEach((attempt) => { streak = attempt.correct ? streak + 1 : 0; });
    return { answered: sorted.length, correct, score: Math.max(0, 10 * correct + sortPenalty(round.game) * (sorted.length - correct)), streak,
      last: sorted.length ? sorted[sorted.length - 1].correct : null };
  }
  if (round.game === 'sentence') {
    const closed: { at: number; solved: boolean; points: number }[] = [];
    for (const item of round.items) {
      const tries = round.attempts[item.id] ?? [];
      const index = tries.findIndex((attempt) => attempt.correct);
      if (index < 0 && tries.length < 2) continue;
      const used = index >= 0 ? tries.slice(0, index + 1) : tries;
      // EVO-147 : l'indice « mot suivant » retire 5 points, comme à la fin.
      closed.push({ at: Math.max(...used.map((attempt) => attempt.atMs)), solved: index >= 0, points: sentencePoints(index, Boolean(round.sentenceHints?.[item.id])) });
    }
    closed.sort((a, b) => a.at - b.at);
    let streak = 0;
    closed.forEach((item) => { streak = item.solved ? streak + 1 : 0; });
    return { answered: closed.length, correct: closed.filter((item) => item.solved).length, score: closed.reduce((sum, item) => sum + item.points, 0),
      streak, last: closed.length ? closed[closed.length - 1].solved : null };
  }
  if (!answers.length) return none;
  const outcome = scoreRound(round, answers.slice(0, 400), elapsed, elapsed);
  // EVO-147 : paires trouvées d'affilée et justesse du dernier coup (LiveRaceRules.progress).
  if (round.game === 'memory') {
    const replay = memoryReplay(round.items, answers.slice(0, 400));
    return { answered: outcome.correct, correct: outcome.correct, score: outcome.score, streak: replay.streak,
      last: replay.moves.length ? replay.moves[replay.moves.length - 1] : null };
  }
  const right = new Map(outcome.details.map((detail) => [detail.itemId, detail.correct]));
  let streak = 0;
  let last: boolean | null = null;
  const kept = keptAnswers(round, answers);
  kept.forEach((answer) => { last = right.get(answer.itemId) ?? false; streak = last ? streak + 1 : 0; });
  return { answered: kept.length, correct: outcome.correct, score: outcome.score, streak, last };
}

// ---------------------------------------------------------------------------------------------------------------------
// EVO-157 : réservoir d'un niveau ; EVO-161 : manches des défis LinguaKlar (mock-daily-challenges.ts)
// ---------------------------------------------------------------------------------------------------------------------

export type DrawLength = 'short' | 'normal' | 'long';
/** Éléments d'un tirage selon la longueur (LevelDraws.count) : paires pour Paires cachées, sinon éléments. */
export function drawCount(game: PlayedGameId, length: DrawLength): number {
  const index = ['short', 'normal', 'long'].indexOf(length);
  if (game === 'speed' || game === 'articles') return [20, 30, 40][index];
  if (game === 'memory') return [4, 6, 8][index];
  if (game === 'sentence') return [3, 5, 8][index];
  if (game === 'quiz') return [5, 10, 20][index];
  if (isSortGame(game)) return [8, 12, 20][index];
  if (game === 'categories') return [4, 5, 6][index];
  if (game === 'conjugation') return [2, 4, 6][index];
  if (game === 'declension') return [2, 3, 4][index];
  // EVO-160 (LetterGames.count) : un tirage de Moisson, des tirages de Mot-fleuve, des mots de Lettres mêlées.
  if (game === 'letters') return 1;
  if (game === 'longest') return [3, 5, 8][index];
  if (game === 'anagrams') return [5, 8, 12][index];
  return [5, 10, 15][index];
}

/** Niveau en cours d'un élève (comme LiveRaceResource.level) : étape active du parcours, sinon niveau de départ ou du test. */
export function learnerLevel(actor: UserRec): string | null {
  const path = [...state().paths].reverse().find((item) => item.learnerId === actor.id && item.status !== 'withdrawn');
  const placement = [...state().placements].reverse().find((item) => item.learnerId === actor.id && item.placedLevel);
  const level = path?.steps.find((step) => step.status === 'active')?.levelCode ?? path?.startLevel ?? placement?.placedLevel ?? null;
  if (!level) return null;
  return level === 'A0' ? 'A1' : level;
}

/** Entrée du réservoir d'un niveau : celle d'un jeu, avec son module et son pluriel (comptes de l'administration). */
type PoolEntry = Entry & { moduleId: string; plural: string | null };
const levelPools = new Map<string, PoolEntry[]>();
/**
 * Réservoir d'un niveau publié (comme catalogue.game_pools) : lexiques de tous les modules de sa version publiée ; vide
 * pour un niveau sans version. Le contenu du simulateur ne change pas : gardé en mémoire.
 */
export async function levelEntries(request: Context['request'], levelCode: string): Promise<PoolEntry[]> {
  // EVO-160 : le lexique LinguaKlar des jeux de lettres se lit en même temps (une fois).
  await loadCourseLibrary(request);
  const cached = levelPools.get(levelCode);
  if (cached) return cached;
  const level = levelContent(levelCode);
  const version = VERSIONS[levelCode];
  if (!level || !version) return [];
  const entries: PoolEntry[] = [];
  for (const module of level.modules) {
    const lexicon = await request<Lexicon>(`/learning/library/${version.id}/modules/${module.id}/lexicon`).catch(() => null);
    for (const entry of lexicon?.entries ?? []) {
      entries.push({
        ref: `lexicon:${levelCode}/${module.id}/${entry.id}`, word: entry.word, article: entry.article, translation: entry.translation,
        translationEn: entry.translationEn ?? null, example: entry.example, partOfSpeech: entry.partOfSpeech, levelCode: level.code,
        // EVO-147 (GamePoolBuilder, format 2) : le mot garde son son du cours.
        moduleId: module.id, plural: entry.plural, audio: entry.audio?.url ? { url: entry.audio.url, start: entry.audio.start, end: entry.audio.end } : null,
      });
    }
  }
  if (entries.length) levelPools.set(levelCode, entries);
  return entries;
}
/** Comptes d'un réservoir (GamePoolBuilder.Counts), pour l'administration des défis. */
export function poolCounts(entries: PoolEntry[]) {
  const nouns = entries.filter((entry) => entry.partOfSpeech === 'noun' && entry.article);
  return {
    modules: new Set(entries.map((entry) => entry.moduleId)).size, words: entries.length, nouns: nouns.length,
    plurals: nouns.filter((entry) => entry.plural).length, verbs: entries.filter((entry) => entry.partOfSpeech === 'verb').length,
    participles: 0, separable: 0, governments: 0,
    sentences: entries.filter((entry) => (entry.example ?? '').trim().split(/\s+/).filter(Boolean).length >= 4).length, exerciseSentences: 0,
  };
}

/** Tirage d'un jeu dans le réservoir d'un niveau (LevelDraws.draw) ; null s'il ne suffit pas à cette longueur. */
export function levelDraw(game: RoundGameId, length: DrawLength, entries: Entry[], next: () => number): ItemRec[] | null {
  const count = drawCount(game, length);
  if (game === 'memory') return memoryItems(entries, next, count);
  if (game === 'articles') return articleItems(entries, next, count);
  if (game === 'sentence') return sentenceItems(entries, next, count);
  if (isSortGame(game)) {
    // EVO-158 : éléments figés du niveau du réservoir (mock-sort-bank.ts) ; 8 au moins.
    const level = entries[0]?.levelCode;
    return level ? sortItems(game, [level], next, count, Math.min(count, 8)) : null;
  }
  // EVO-159 : colonnes et tableaux du niveau du réservoir (et des niveaux d'avant) ; 4 colonnes ou 2 tableaux au moins.
  if (isGridGame(game)) {
    const level = entries[0]?.levelCode ?? null;
    return gridItems(game, level, next, count, Math.min(count, gridMinimum(game)));
  }
  // EVO-160 : lexique LinguaKlar du niveau du réservoir ; tout le niveau : n'importe quel mot sert de base.
  if (isLetterGame(game)) {
    const level = entries[0]?.levelCode ?? null;
    return letterItems(game, level, next, count, Math.min(count, letterMinimum(game)), true);
  }
  return cardItems(entries, next, game, count, game === 'speed' ? 10 : 5);
}

/**
 * Quiz court d'un défi (comme Évaluations `live/questions`) : questions à choix rédigées à partir du lexique du niveau,
 * sens d'un mot et article d'un nom en alternance, explication comprise ; null s'il y en a moins de 3. EVO-147 (comme
 * LiveSafety) : jamais deux fois la même question, ni d'intrus trop proche de la bonne réponse (`closeMeanings`).
 */
export function levelQuizItems(entries: Entry[], count: number, next: () => number): ItemRec[] | null {
  const words = shuffle(readable(entries).filter((entry) => entry.word.length <= 40 && entry.translation.length <= 60), next);
  const german = (entry: Entry) => (entry.article ? `${entry.article} ${entry.word}` : entry.word);
  const items: ItemRec[] = [];
  const letters = ['a', 'b', 'c', 'd'];
  const asked = new Set<string>();
  for (const [index, entry] of words.entries()) {
    if (items.length >= count) break;
    const id = `q${items.length + 1}`;
    if (asked.has(german(entry).toLocaleLowerCase('de'))) continue;
    const explanation = `${german(entry)} : ${entry.translation}`;
    if (index % 2 === 1 && entry.article) {
      const options = ['der', 'die', 'das'].map((label, position) => ({ id: letters[position], label }));
      items.push({ id, word: `Quel est l’article de « ${entry.word} » ?`, article: null, translation: null, translationEn: null, lang: null, tokens: null,
        options, correctIds: [letters[['der', 'die', 'das'].indexOf(entry.article)]], explanation, source: entry.ref });
      asked.add(german(entry).toLocaleLowerCase('de'));
      continue;
    }
    const others = shuffle(words.filter((other) => other !== entry && translationKey(other.translation) !== translationKey(entry.translation)
      && (other.partOfSpeech === entry.partOfSpeech || !entry.partOfSpeech) && !closeMeanings(entry, other)), next)
      .filter((other, at, list) => list.slice(0, at).every((before) => !closeMeanings(before, other))).slice(0, 3);
    if (others.length < 2) continue;
    const labels = shuffle([entry.translation, ...others.map((other) => other.translation)], next);
    const options = labels.map((label, position) => ({ id: letters[position], label }));
    items.push({ id, word: `Que veut dire « ${german(entry)} » ?`, article: null, translation: null, translationEn: null, lang: null, tokens: null,
      options, correctIds: [letters[labels.indexOf(entry.translation)]], explanation, source: entry.ref });
    asked.add(german(entry).toLocaleLowerCase('de'));
  }
  return items.length < 3 ? null : items;
}

/** Tirage reproductible pour mock-daily-challenges.ts. */
export const seededRandom = (text: string) => random(hash(text));

/**
 * Manche d'un défi LinguaKlar (DailyRules.roundExpiry) : éléments du défi, échéance du jeu (quiz : 30 s par question
 * + 15 s) jamais après la fermeture du défi + 15 s ; ni défi de camarade ni parcours de partie en direct.
 */
export function insertDailyRound(learnerId: string, game: PlayedGameId, items: LiveItem[], closesAt: number, clientId: string): GameRound {
  const startedAt = Date.now();
  const limit = limitSeconds(game);
  const own = game === 'quiz' ? startedAt + items.length * (QUIZ_SECONDS + 10) * 1000 + 15_000 : startedAt + (limit ? limit * 1000 + 15_000 : 30 * 60_000);
  const round: RoundRec = {
    id: newId(), learnerId, game, items: structuredClone(items), status: 'open', startedAt: new Date(startedAt).toISOString(),
    expiresAt: new Date(Math.max(startedAt + 1000, Math.min(own, closesAt + 15_000))).toISOString(), finishedAt: null, result: null,
    challengeId: null, clientId, attempts: {}, guesses: [], dailyWord: null,
  };
  data().rounds.push(round);
  return roundView(round);
}
/** Identifiant de manche déjà servi par cet élève (une partie de défi ne réutilise jamais un clientId). */
export const roundClientUsed = (learnerId: string, clientId: string) => data().rounds.some((round) => round.learnerId === learnerId && round.clientId === clientId);
/** Une manche de défi échue encore ouverte devient nulle (partie reprise trop tard). */
export function voidRound(roundId: string) {
  const round = data().rounds.find((item) => item.id === roundId);
  if (round?.status === 'open') round.status = 'void';
}
/** Éléments de l'aperçu d'un défi (DailyService.previewItems) : corrigé compris. */
export function previewItemsOf(game: PlayedGameId, items: LiveItem[]) {
  if (game === 'quiz') return items.map((item) => ({ key: item.id, label: item.word ?? '', detail: quizExpected(item) }));
  if (game === 'memory') {
    return items.filter((item) => item.lang === 'de').map((item) => ({
      key: item.pair as string, label: `${item.article ? `${item.article} ` : ''}${item.word ?? ''}`,
      detail: items.find((other) => other.pair === item.pair && other.lang === 'fr')?.word ?? null,
    }));
  }
  if (game === 'articles') return items.map((item) => ({ key: item.id, label: item.word ?? '', detail: item.answer ?? null }));
  // EVO-158 : l'élément et sa forme juste (précédée de la bonne case, sauf pour le genre).
  if (game === 'genders') return items.map((item) => ({ key: item.id, label: item.word ?? '', detail: item.sentence ?? null }));
  if (isSortGame(game)) {
    return items.map((item) => {
      const label = (item.options ?? []).find((option) => item.correctIds?.includes(option.id))?.label;
      return { key: item.id, label: game === 'plurals' && item.article ? `${item.article} ${item.word ?? ''}` : item.word ?? '',
        detail: label ? `${label} · ${item.sentence ?? ''}` : item.sentence ?? null };
    });
  }
  // EVO-159 (GridGames.preview) : colonne et lettre avec quelques réponses, ou titre du tableau avec les formes à trouver.
  if (game === 'categories') {
    return items.map((item) => {
      const words = item.grid?.words ?? [];
      return { key: item.id, label: `${item.word ?? ''} · ${item.context ?? ''}`, detail: `${words.slice(0, 4).map(entryText).join(', ')}${words.length > 4 ? '…' : ''}` };
    });
  }
  // EVO-160 (LetterGames.preview) : lettres du tirage, solution et mots possibles.
  if (isLetterGame(game)) {
    return items.map((item) => {
      if (game === 'anagrams') return { key: item.id, label: spaced(item.context ?? ''), detail: `${item.sentence ?? ''}${item.translation ? ` (${item.translation})` : ''}` };
      const count = wordsOf(item).length;
      return { key: item.id, label: spaced(item.context ?? ''), detail: `Le plus long : ${letterSolution(game, item)} · ${count} ${count > 1 ? 'mots possibles' : 'mot possible'}` };
    });
  }
  if (isTableGame(game)) {
    return items.map((item) => {
      const forms = (item.grid?.rows ?? []).flatMap((row) => row.cells.filter((cell) => !cell.given).map((cell) => cell.answer));
      return { key: item.id, label: item.context ? `${item.word ?? ''} · ${item.context}` : item.word ?? '',
        detail: `${forms.slice(0, 8).join(', ')}${forms.length > 8 ? '…' : ''}` };
    });
  }
  if (game === 'sentence') {
    return items.map((item) => ({ key: item.id, label: item.sentence ?? '', detail: item.word ? `${item.word}${item.translation ? ` (${item.translation})` : ''}` : item.translation }));
  }
  return items.map((item) => ({ key: item.id, label: `${item.article ? `${item.article} ` : ''}${item.word ?? ''}`, detail: item.translation }));
}
