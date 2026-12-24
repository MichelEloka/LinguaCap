/*
 * Simulateur · défi LinguaKlar du jour et défis de l'équipe (EVO-161), aux formes de daily-challenges.ts et aux règles
 * d'Apprentissage (DailyRules, DailyService) ; manches jouées par mock-games.ts (quiz court compris).
 *
 * - Chaque jour à 17 h (Paris), un défi par niveau publié, créé à la première lecture (le service le prépare dès 16 h 45
 *   par le traitement de 15 minutes) : ouvert 24 heures, jeu tiré parmi ceux que le réservoir du niveau permet et le quiz
 *   (jamais celui de la veille quand un autre est possible), longueur normale. Le défi de la veille, fermé, est créé
 *   avec lui (classement d'élèves fictifs) ; le défi ouvert compte déjà quelques joueurs fictifs (« Emma B. »…).
 * - Une seule partie par élève : elle compte au classement dès qu'elle est terminée ; abandonnée, échue ou trop rapide,
 *   elle ne compte pas et ne se rejoue pas.
 * - Avis (lecture de la cloche, comme le traitement de Suivi) : `game_daily` à l'annonce, `game_daily_cancelled` si un
 *   défi annoncé est annulé, `game_daily_results` à la fermeture pour une partie classée.
 * - Administration (droit « Quiz LinguaKlar ») : aperçu par niveau (corrigé compris, éléments à retirer), programmation,
 *   annulation.
 * `localStorage['linguacap-mock-daily-game']` = un jeu (`quiz`, `memory`…) : jeu des défis du jour créés ensuite ;
 * `localStorage['linguacap-mock-daily-team']` = `open` : un défi de l'équipe déjà ouvert au niveau (Der, die, das chrono,
 * ou Paires cachées quand le niveau n'a pas assez de noms).
 */
import type { Context, Route, UserRec } from './mock-api';
import { conflict, extensionState, forbidden, invalid, newId, notFound, UUID, VERSIONS } from './mock-api';
import { activeRightsOf } from './mock-admins';
import { notify } from './mock-exchanges';
import {
  drawCount, insertDailyRound, learnerLevel, letterScoreOf, levelDraw, levelEntries, levelQuizItems, liveLetterTotal, liveRound, liveTableCells,
  poolCounts, previewItemsOf, roundClientUsed, seededRandom, voidRound, type DrawLength, type LiveItem,
} from './mock-games';
import { gameLabels, isGridGame, isLetterGame, isSortGame, isTableGame, type GameRound, type RoundGameId } from './games';
import { parisDate, parisToIso } from './live-linguaklar';
import type {
  DailyAdminChallenge, DailyAdminLevel, DailyAdminOverview, DailyBoardRow, DailyChallenge, DailyDetail, DailyGame, DailyLength,
  DailyMyPlay, DailyOverview, DailyPreview, DailyPreviewDraft, DailyStatus,
} from './daily-challenges';

// ---------------------------------------------------------------------------------------------------------------------
// Données
// ---------------------------------------------------------------------------------------------------------------------

interface ChallengeRec {
  id: string; kind: 'daily' | 'team'; state: 'draft' | 'scheduled' | 'cancelled'; levelCode: string; game: DailyGame; length: DailyLength;
  title: string; items: LiveItem[]; opensAt: number; closesAt: number; announceAt: number; announcedAt: number | null;
  cancelledAt: number | null; day: string | null; createdBy: string | null; batchId: string | null; createdAt: number;
  /** Élèves prévenus à l'annonce, à l'annulation et aux résultats (le service le fait une fois par défi). */
  noticed: string[]; cancelNoticed: string[]; resultsNoticed: string[];
}
interface PlayRec {
  challengeId: string; learnerId: string; name: string; roundId: string | null; status: DailyMyPlay['status'];
  score: number | null; maxScore: number | null; correct: number | null; total: number | null; durationMs: number | null;
  startedAt: number; finishedAt: number | null;
}
interface DailyData { challenges: ChallengeRec[]; plays: PlayRec[] }

const data = () => extensionState<DailyData>('daily-challenges', () => ({ challenges: [], plays: [] }));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const GRACE = 15_000;
const RECENT = 7 * DAY;
const GAMES: DailyGame[] = ['match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'genders', 'plurals', 'cases', 'verbs',
  'categories', 'conjugation', 'declension', 'letters', 'longest', 'anagrams', 'quiz'];
const ROUND_GAMES: RoundGameId[] = ['match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'genders', 'plurals', 'cases', 'verbs',
  'categories', 'conjugation', 'declension', 'letters', 'longest', 'anagrams'];
const FAKES = ['Emma B.', 'Lucas M.', 'Inès K.', 'Hugo P.', 'Zoé R.', 'Nathan D.'];
const NOT_FOUND = 'Défi introuvable.';
const CLOSED = 'Ce défi est fermé : retrouvez son classement, un nouveau défi arrive chaque jour à 17 h.';
const NOT_OPEN = 'Ce défi n’est pas encore ouvert.';
const PLAYED = 'Vous avez déjà joué ce défi : une seule partie compte.';
const OTHER_LEVEL = 'Ce défi est celui d’un autre niveau que le vôtre.';
const RIGHT = 'Envoyer des défis LinguaKlar demande le droit « Quiz LinguaKlar ».';
const LEARNERS_ONLY = 'Les jeux se jouent avec un compte élève.';

const flag = (key: string) => {
  try { return window.localStorage.getItem(key); } catch { return null; }
};
function signal() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('linguacap:mock-signal', { detail: { kind: 'games' } }));
}
const iso = (at: number) => new Date(at).toISOString();
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const gameName = (game: DailyGame) => gameLabels[game].label;
const titleOf = (kind: ChallengeRec['kind'], game: DailyGame) => (kind === 'daily' ? 'Défi LinguaKlar du jour' : `Défi LinguaKlar · ${gameName(game)}`);
/** Cases à remplir des tableaux d'un défi (EVO-159). */
const cellsOf = (items: LiveItem[]) => items.reduce((sum, item) => sum + liveTableCells(item), 0);
/** Nombre d'éléments affiché (DailyRules.units) : paires pour Paires cachées, sinon éléments (tableaux, colonnes). */
const units = (challenge: Pick<ChallengeRec, 'game' | 'items'>) => (challenge.game === 'memory'
  ? new Set(challenge.items.map((item) => item.pair)).size : challenge.items.length);
/** Score maximal d'une manche (GameRules.rules ; tableaux : 10 points par case). */
function maxOf(game: DailyGame, items: LiveItem[]) {
  // EVO-160 : jeux de lettres (LetterGames.maxScore) : mots possibles, plus long mot de chaque tirage, 20 par mot.
  if (isLetterGame(game)) return letterScoreOf(game, items);
  if (game === 'memory') return 600; // EVO-147 : score ramené à six paires.
  if (game === 'sentence') return 20 * items.length;
  return 10 * (isTableGame(game) ? cellsOf(items) : items.length);
}

// ---------------------------------------------------------------------------------------------------------------------
// Calendrier (heure de Paris, DailyRules)
// ---------------------------------------------------------------------------------------------------------------------

const addDays = (day: string, count: number) => new Date(Date.parse(`${day}T12:00:00Z`) + count * DAY).toISOString().slice(0, 10);
const at = (day: string, time: string) => Date.parse(parisToIso(day, time) as string);
const opensOf = (day: string) => at(day, '17:00');
/** Journée du défi du jour à cet instant : aujourd'hui dès 16 h 45, la veille avant. */
function slotDay(time: number) {
  const today = parisDate(time);
  return time < opensOf(today) - 15 * 60_000 ? addDays(today, -1) : today;
}
const parisHour = (time: number) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date(time)).find((part) => part.type === 'hour')?.value ?? '0');
const quiet = (time: number) => parisHour(time) >= 21 || parisHour(time) < 8;
/** Annonce : à l'ouverture, ou à 8 h pour une ouverture de nuit si le défi reste ouvert au moins jusqu'à 9 h. */
function announceAt(opens: number, closes: number) {
  if (!quiet(opens)) return opens;
  const day = parisHour(opens) < 8 ? parisDate(opens) : addDays(parisDate(opens), 1);
  const morning = at(day, '08:00');
  return morning + HOUR <= closes ? morning : opens;
}
function nextDaily(time: number) {
  const today = parisDate(time);
  return time < opensOf(today) ? opensOf(today) : opensOf(addDays(today, 1));
}
function statusOf(challenge: ChallengeRec, time = Date.now()): DailyStatus {
  if (challenge.state === 'cancelled') return 'cancelled';
  if (time < challenge.opensAt) return 'upcoming';
  return time < challenge.closesAt ? 'open' : 'closed';
}

// ---------------------------------------------------------------------------------------------------------------------
// Tirage (DailyService.draw)
// ---------------------------------------------------------------------------------------------------------------------

function pick(options: DailyGame[], previous: DailyGame | null, next: () => number): DailyGame {
  const list = options.length > 1 && previous ? options.filter((game) => game !== previous) : options;
  return list[Math.floor(next() * list.length)] ?? options[0];
}
async function draw(request: Context['request'], level: string, choice: DailyGame | 'random', length: DrawLength, previous: DailyGame | null,
  next: () => number): Promise<{ game: DailyGame; items: LiveItem[] } | null> {
  const entries = await levelEntries(request, level);
  let options: DailyGame[] = choice === 'random'
    ? [...ROUND_GAMES.filter((game) => levelDraw(game, 'short', entries, seededRandom('probe')) !== null), 'quiz'] : [choice];
  while (options.length) {
    const game = choice === 'random' ? pick(options, previous, next) : choice;
    const items = game === 'quiz' ? levelQuizItems(entries, drawCount('quiz', length), next) : levelDraw(game, length, entries, next);
    if (items) return { game, items };
    if (choice !== 'random') return null;
    options = options.filter((option) => option !== game);
  }
  return null;
}

function newChallenge(fields: Pick<ChallengeRec, 'kind' | 'state' | 'levelCode' | 'game' | 'length' | 'items' | 'opensAt' | 'closesAt'>
  & Partial<ChallengeRec>): ChallengeRec {
  return {
    id: newId(), title: titleOf(fields.kind, fields.game), announceAt: announceAt(fields.opensAt, fields.closesAt), announcedAt: null,
    cancelledAt: null, day: null, createdBy: null, batchId: null, createdAt: Date.now(), noticed: [], cancelNoticed: [], resultsNoticed: [],
    ...fields,
  };
}

/** Joueurs fictifs d'un défi ouvert depuis un moment (classement d'exemple du simulateur). */
function seedFakes(challenge: ChallengeRec, count: number) {
  const until = Math.min(Date.now(), challenge.closesAt);
  if (until <= challenge.opensAt) return;
  const next = seededRandom(`fakes|${challenge.id}`);
  const max = maxOf(challenge.game, challenge.items);
  // Bilan d'une partie : cases des tableaux (GridGames.tableOutcome), mots possibles d'une moisson (EVO-160), sinon éléments.
  const total = isTableGame(challenge.game) ? cellsOf(challenge.items) : challenge.game === 'letters' ? liveLetterTotal('letters', challenge.items)
    : units(challenge);
  const shares = [0.9, 0.8, 0.8, 0.7, 0.6, 0.5];
  for (let index = 0; index < count; index++) {
    const share = shares[index % shares.length];
    const durationMs = 35_000 + Math.floor(next() * 90_000);
    const finishedAt = challenge.opensAt + Math.floor(next() * (until - challenge.opensAt));
    data().plays.push({
      challengeId: challenge.id, learnerId: `fake-${index}`, name: FAKES[index % FAKES.length], roundId: null, status: 'finished',
      score: Math.round((max * share) / 10) * 10, maxScore: max, correct: Math.round(total * share), total, durationMs,
      startedAt: finishedAt - durationMs, finishedAt,
    });
  }
}

/** Défi du jour d'un niveau (comme ensureDaily), et celui de la veille la première fois (fermé, pour l'exemple). */
async function ensureDaily(request: Context['request'], level: string) {
  if (!VERSIONS[level]) return;
  const store = data();
  const day = slotDay(Date.now());
  const daily = (slot: string) => store.challenges.find((item) => item.kind === 'daily' && item.levelCode === level && item.day === slot);
  const create = async (slot: string) => {
    const previous = daily(addDays(slot, -1))?.game ?? null;
    const forced = flag('linguacap-mock-daily-game');
    const choice = forced && GAMES.includes(forced as DailyGame) ? forced as DailyGame : 'random';
    const drawn = await draw(request, level, choice, 'normal', previous, seededRandom(`daily|${level}|${slot}`))
      ?? (choice === 'random' ? null : await draw(request, level, 'random', 'normal', previous, seededRandom(`daily|${level}|${slot}`)));
    if (!drawn || daily(slot)) return;
    const opens = opensOf(slot);
    const challenge = newChallenge({ kind: 'daily', state: 'scheduled', levelCode: level, game: drawn.game, length: 'normal', items: drawn.items,
      opensAt: opens, closesAt: opens + DAY, day: slot });
    store.challenges.push(challenge);
    seedFakes(challenge, slot === day ? 4 : 6);
  };
  if (!store.challenges.some((item) => item.kind === 'daily' && item.levelCode === level)) await create(addDays(day, -1));
  if (!daily(day)) await create(day);
  if (flag('linguacap-mock-daily-team') === 'open' && !store.challenges.some((item) => item.kind === 'team' && item.levelCode === level)) {
    // Der, die, das chrono si le niveau a assez de noms, sinon Paires cachées (A1 du simulateur).
    const drawn = await draw(request, level, 'articles', 'short', null, seededRandom(`team|${level}`))
      ?? await draw(request, level, 'memory', 'short', null, seededRandom(`team|${level}`));
    if (drawn) {
      const opens = Date.now() - 2 * HOUR;
      const challenge = newChallenge({ kind: 'team', state: 'scheduled', levelCode: level, game: drawn.game, length: 'short', items: drawn.items,
        opensAt: opens, closesAt: opens + 3 * DAY });
      store.challenges.push(challenge);
      seedFakes(challenge, 3);
    }
  }
}

/** Annonces passées (le traitement de 15 minutes pose `announced_at`). */
function tick(time = Date.now()) {
  for (const challenge of data().challenges) {
    if (challenge.state === 'scheduled' && challenge.announcedAt === null && time >= challenge.announceAt) challenge.announcedAt = challenge.announceAt;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Parties et classement
// ---------------------------------------------------------------------------------------------------------------------

/** État d'une partie d'après sa manche : terminée (trop rapide : nulle), abandonnée, échue. */
function sync(play: PlayRec) {
  if (play.status !== 'playing' || !play.roundId) return play;
  const round = liveRound(play.roundId);
  if (!round || round.status === 'void') play.status = 'void';
  else if (round.status === 'abandoned') play.status = 'abandoned';
  else if (round.status === 'finished' && round.result) {
    const result = round.result;
    if (result.flags.includes('too_fast')) play.status = 'void';
    else {
      Object.assign(play, { status: 'finished', score: result.score, maxScore: result.maxScore, correct: result.correct, total: result.total,
        durationMs: result.durationMs, finishedAt: Date.now() });
    }
  }
  return play;
}
const playsOf = (challengeId: string) => data().plays.filter((play) => play.challengeId === challengeId).map(sync);
const playOf = (challengeId: string, learnerId: string) => playsOf(challengeId).find((play) => play.learnerId === learnerId) ?? null;

/** Classement : score décroissant, temps croissant, arrivée ; même score et même temps, même place. */
function ranked(challengeId: string) {
  const finished = playsOf(challengeId).filter((play) => play.status === 'finished')
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || (a.durationMs ?? 0) - (b.durationMs ?? 0) || (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
  const rows: (PlayRec & { rank: number })[] = [];
  finished.forEach((play, index) => {
    const before = rows[index - 1];
    rows.push({ ...play, rank: before && before.score === play.score && before.durationMs === play.durationMs ? before.rank : index + 1 });
  });
  return rows;
}
const boardRow = (row: PlayRec & { rank: number }, viewerId: string | null): DailyBoardRow => ({
  rank: row.rank, name: row.name, score: row.score ?? 0, durationMs: row.durationMs ?? 0, me: row.learnerId === viewerId,
});

function myPlay(challenge: ChallengeRec, play: PlayRec): DailyMyPlay {
  let status = play.status;
  let resumable = false;
  if (status === 'playing') {
    const round = play.roundId ? liveRound(play.roundId) : null;
    resumable = Boolean(round && round.status === 'open');
    if (!resumable) status = 'void';
  }
  const rank = status === 'finished' ? ranked(challenge.id).find((row) => row.learnerId === play.learnerId)?.rank ?? null : null;
  return {
    status, score: play.score, maxScore: maxOf(challenge.game, challenge.items), correct: play.correct, total: play.total,
    durationMs: play.durationMs, rank, roundId: play.roundId, resumable,
  };
}

function view(challenge: ChallengeRec, viewerId: string | null): DailyChallenge {
  const play = viewerId ? playOf(challenge.id, viewerId) : null;
  const board = ranked(challenge.id);
  return {
    id: challenge.id, kind: challenge.kind, title: challenge.title, game: challenge.game, length: challenge.length, itemCount: units(challenge),
    levelCode: challenge.levelCode, opensAt: iso(challenge.opensAt), closesAt: iso(challenge.closesAt), status: statusOf(challenge),
    players: board.length, me: play ? myPlay(challenge, play) : null, top: board.slice(0, 3).map((row) => boardRow(row, viewerId)),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Élèves
// ---------------------------------------------------------------------------------------------------------------------

function learnerOf(actor: UserRec) {
  if (actor.role !== 'learner') throw forbidden(LEARNERS_ONLY);
  const words = actor.displayName.trim().split(/\s+/);
  const name = words.length > 1 ? `${words[0]} ${words[words.length - 1][0].toLocaleUpperCase('fr')}.` : words[0] || 'Élève';
  return { id: actor.id, name, level: learnerLevel(actor) };
}

/** Défis d'un niveau vus des élèves : ouverts ou fermés depuis 7 jours, annulés seulement s'ils ont été annoncés. */
function forLevel(level: string, time = Date.now()) {
  return data().challenges.filter((item) => item.levelCode === level && item.opensAt <= time && item.closesAt > time - RECENT
    && (item.state === 'scheduled' || (item.state === 'cancelled' && item.announcedAt !== null)))
    .sort((a, b) => Number(b.closesAt > time) - Number(a.closesAt > time) || Number(b.kind === 'daily') - Number(a.kind === 'daily') || b.opensAt - a.opensAt);
}

async function overview({ actor, request }: Context): Promise<DailyOverview> {
  const learner = learnerOf(actor);
  const time = Date.now();
  if (!learner.level) return { levelCode: null, open: [], recent: [], nextDailyAt: iso(nextDaily(time)), serverTime: iso(time) };
  await ensureDaily(request, learner.level);
  tick(time);
  const views = forLevel(learner.level, time).map((item) => view(item, learner.id));
  return {
    levelCode: learner.level, open: views.filter((item) => item.status === 'open'), recent: views.filter((item) => item.status !== 'open'),
    nextDailyAt: iso(nextDaily(time)), serverTime: iso(time),
  };
}

function detail({ actor, params }: Context): DailyDetail {
  const learner = learnerOf(actor);
  const challenge = data().challenges.find((item) => item.id === params[0].toLowerCase());
  if (!challenge || challenge.state === 'draft' || (challenge.levelCode !== learner.level && !playOf(challenge.id, learner.id))
    || Date.now() < challenge.opensAt) throw notFound(NOT_FOUND);
  const board = ranked(challenge.id);
  const rows = board.slice(0, 50).map((row) => boardRow(row, learner.id));
  const mine = rows.find((row) => row.me) ?? (() => {
    const row = board.find((item) => item.learnerId === learner.id);
    return row ? boardRow(row, learner.id) : null;
  })();
  return { challenge: view(challenge, learner.id), board: rows, mine, serverTime: iso(Date.now()) };
}

function play({ actor, params, body }: Context): GameRound {
  const learner = learnerOf(actor);
  if (!isUuid(body.clientId)) throw invalid('clientId invalide.');
  const challenge = data().challenges.find((item) => item.id === params[0].toLowerCase());
  const time = Date.now();
  if (!challenge || challenge.state === 'draft' || (time < challenge.opensAt && challenge.levelCode !== learner.level)) throw notFound(NOT_FOUND);
  const mine = playOf(challenge.id, learner.id);
  if (mine) {
    const round = mine.roundId ? liveRound(mine.roundId) : null;
    if (mine.status === 'playing' && round?.status === 'open') return round.view;
    if (mine.status === 'playing') { if (mine.roundId) voidRound(mine.roundId); mine.status = 'void'; }
    throw conflict(PLAYED);
  }
  if (challenge.levelCode !== learner.level) throw conflict(OTHER_LEVEL);
  if (challenge.state === 'cancelled') throw conflict('Ce défi a été annulé.');
  if (time < challenge.opensAt) throw conflict(NOT_OPEN);
  if (time >= challenge.closesAt) throw conflict(CLOSED);
  if (roundClientUsed(learner.id, body.clientId)) throw conflict('Cet identifiant de manche a déjà servi.');
  const round = insertDailyRound(learner.id, challenge.game, challenge.items, challenge.closesAt, body.clientId);
  data().plays.push({
    challengeId: challenge.id, learnerId: learner.id, name: learner.name, roundId: round.id, status: 'playing', score: null, maxScore: null,
    correct: null, total: null, durationMs: null, startedAt: time, finishedAt: null,
  });
  signal();
  return round;
}

// ---------------------------------------------------------------------------------------------------------------------
// Avis (comme DailyNotices de Suivi), à la lecture de la cloche de l'élève
// ---------------------------------------------------------------------------------------------------------------------

function what(game: DailyGame, count: number) {
  const noun = game === 'quiz' ? 'questions' : game === 'memory' ? 'paires' : game === 'sentence' ? 'phrases'
    : game === 'articles' || game === 'genders' || game === 'plurals' ? 'noms' : game === 'verbs' ? 'verbes' : game === 'cases' ? 'éléments'
      : game === 'categories' ? 'colonnes' : game === 'conjugation' || game === 'declension' ? 'tableaux' : 'mots';
  // EVO-160 (DailyNotices) : un tirage de Moisson de 2 minutes, des tirages de Mot-fleuve.
  if (game === 'letters') return `${gameName(game)}, ${count} ${count > 1 ? 'tirages' : 'tirage'} de 2 minutes`;
  if (game === 'longest') return `${gameName(game)}, ${count} tirages`;
  return `${gameName(game)}, ${count} ${noun}`;
}
const link = (id: string) => `/espace/jeux/defi-du-jour?defi=${id}`;

async function notices({ actor, request }: Context) {
  if (actor.role !== 'learner') return;
  const level = learnerLevel(actor);
  if (!level) return;
  await ensureDaily(request, level);
  const time = Date.now();
  tick(time);
  for (const challenge of data().challenges.filter((item) => item.levelCode === level || item.noticed.includes(actor.id))) {
    if (challenge.state === 'scheduled' && challenge.announcedAt !== null && time < challenge.closesAt && !challenge.noticed.includes(actor.id)
      && challenge.levelCode === level) {
      challenge.noticed.push(actor.id);
      const daily = challenge.kind === 'daily';
      notify(actor.id, 'game_daily', daily ? 'Défi LinguaKlar du jour' : `Défi LinguaKlar : ${gameName(challenge.game)}`,
        `Niveau ${challenge.levelCode} · ${what(challenge.game, units(challenge))} : ${daily ? 'ouvert 24 heures' : 'un défi de l’équipe LinguaKlar'}. Une seule partie compte pour le classement du niveau.`,
        link(challenge.id), actor.id, challenge.id);
    }
    if (challenge.state === 'cancelled' && challenge.noticed.includes(actor.id) && !challenge.cancelNoticed.includes(actor.id)) {
      challenge.cancelNoticed.push(actor.id);
      notify(actor.id, 'game_daily_cancelled', 'Défi LinguaKlar annulé',
        `Le défi du niveau ${challenge.levelCode} (${gameName(challenge.game)}) a été annulé par l’équipe LinguaKlar.`, dailyHome, actor.id, challenge.id);
    }
    if (challenge.state === 'scheduled' && time >= challenge.closesAt + GRACE && !challenge.resultsNoticed.includes(actor.id)) {
      const board = ranked(challenge.id);
      const row = board.find((item) => item.learnerId === actor.id);
      if (!row) continue;
      challenge.resultsNoticed.push(actor.id);
      const points = (row.score ?? 0) > 1 ? 'points' : 'point';
      notify(actor.id, 'game_daily_results', 'Résultats du défi LinguaKlar', board.length <= 1
        ? `Niveau ${challenge.levelCode} · ${gameName(challenge.game)} : seul joueur classé, ${row.score} ${points}.`
        : `Niveau ${challenge.levelCode} · ${gameName(challenge.game)} : place ${row.rank} sur ${board.length}, ${row.score} ${points}.`,
      link(challenge.id), actor.id, challenge.id);
    }
  }
}
const dailyHome = '/espace/jeux/defi-du-jour';

// ---------------------------------------------------------------------------------------------------------------------
// Administration (droit « Quiz LinguaKlar »)
// ---------------------------------------------------------------------------------------------------------------------

function organizer(actor: UserRec) {
  if (actor.role !== 'admin' || !activeRightsOf(actor.id).includes('quizzes.linguaklar')) throw forbidden(RIGHT);
}
function adminView(challenge: ChallengeRec): DailyAdminChallenge {
  const base = view(challenge, null);
  return {
    id: base.id, kind: base.kind, status: base.status, title: base.title, game: base.game, length: base.length, itemCount: base.itemCount,
    levelCode: base.levelCode, opensAt: base.opensAt, closesAt: base.closesAt, announceAt: iso(challenge.announceAt),
    announced: challenge.announcedAt !== null, players: base.players, top: base.top,
  };
}

async function admin({ actor, request }: Context): Promise<DailyAdminOverview> {
  organizer(actor);
  const time = Date.now();
  const levels: DailyAdminLevel[] = [];
  for (const code of Object.keys(VERSIONS)) {
    await ensureDaily(request, code);
    const entries = await levelEntries(request, code);
    const games: DailyGame[] = [...ROUND_GAMES.filter((game) => levelDraw(game, 'short', entries, seededRandom('probe')) !== null), 'quiz'];
    levels.push({ levelCode: code, builtAt: VERSIONS[code].publishedAt, counts: entries.length ? poolCounts(entries) : null, games });
  }
  tick(time);
  const challenges = data().challenges.filter((item) => item.state !== 'draft' && item.closesAt > time - 30 * DAY)
    .sort((a, b) => b.opensAt - a.opensAt).slice(0, 200).map(adminView);
  return { levels, challenges, nextDailyAt: iso(nextDaily(time)), serverTime: iso(time) };
}

function lacking(level: string, game: DailyGame | null) {
  if (!game) return `Le niveau ${level} n’a pas encore assez de contenu publié pour un défi.`;
  if (game === 'quiz') return `Le niveau ${level} n’a pas assez de questions publiées pour ce quiz.`;
  return `Le cours du niveau ${level} n’a pas assez d’éléments pour ce jeu à cette longueur.`;
}

async function preview({ actor, body, request }: Context): Promise<DailyPreview> {
  organizer(actor);
  const raw = Array.isArray(body.levels) ? body.levels : [];
  if (!raw.length) throw invalid('Choisissez au moins un niveau.');
  const levels = [...new Set(raw.map((value) => String(value ?? '').trim().toUpperCase()))];
  if (levels.some((level) => !/^[ABC][12]$/.test(level))) throw invalid('Niveau invalide (A1 à C2).');
  if (levels.length > 6) throw invalid('6 niveaux au plus.');
  const game = body.game ?? 'random';
  if (game !== 'random' && !GAMES.includes(game as DailyGame)) throw invalid('Jeu inconnu pour un défi.');
  const length = (body.length ?? 'normal') as DailyLength;
  if (!['short', 'normal', 'long'].includes(length)) throw invalid('Longueur inconnue : court, normal ou long.');
  const store = data();
  store.challenges = store.challenges.filter((item) => !(item.state === 'draft' && item.createdBy === actor.id));
  const batchId = newId();
  const next = seededRandom(`${batchId}`);
  const drafts: DailyPreviewDraft[] = [];
  for (const level of levels) {
    const drawn = VERSIONS[level] ? await draw(request, level, game as DailyGame | 'random', length, null, next) : null;
    if (!drawn) {
      const chosen = game === 'random' ? null : game as DailyGame;
      drafts.push({ id: null, levelCode: level, game: chosen, title: null, length, minimum: 0, items: [], lacking: lacking(level, chosen) });
      continue;
    }
    const time = Date.now();
    const draft = newChallenge({ kind: 'team', state: 'draft', levelCode: level, game: drawn.game, length, items: drawn.items, opensAt: time,
      closesAt: time + DAY, createdBy: actor.id, batchId });
    store.challenges.push(draft);
    drafts.push({ id: draft.id, levelCode: level, game: drawn.game, title: draft.title, length, minimum: minimum(drawn.game),
      items: previewItemsOf(drawn.game, drawn.items), lacking: null });
  }
  return { batchId, drafts };
}

/**
 * Éléments à garder au moins dans un défi (DailyRules.minimum ; jeux de classement : SortGames.MIN_KEPT ; jeux de grille :
 * 4 colonnes, 2 tableaux).
 */
const minimum = (game: DailyGame) => (game === 'speed' || game === 'articles' ? 10 : game === 'sentence' ? 2 : isSortGame(game) ? 6
  : game === 'categories' ? 4 : isGridGame(game) ? 2 : game === 'letters' ? 1 : game === 'longest' ? 2 : 3);
function keep(game: DailyGame, items: LiveItem[], removed: string[]) {
  if (!removed.length) return items;
  const kept = items.filter((item) => !removed.includes(game === 'memory' ? item.pair as string : item.id));
  const count = game === 'memory' ? new Set(kept.map((item) => item.pair)).size : kept.length;
  if (count < minimum(game)) {
    throw conflict(`Gardez au moins ${minimum(game)} ${game === 'memory' ? 'paires' : game === 'sentence' ? 'phrases' : game === 'quiz' ? 'questions'
      : game === 'categories' ? 'colonnes' : isGridGame(game) ? 'tableaux' : game === 'anagrams' ? 'mots' : game === 'letters' ? 'tirage'
        : game === 'longest' ? 'tirages' : 'éléments'} dans ce défi.`);
  }
  return kept;
}

function schedule({ actor, body }: Context) {
  organizer(actor);
  const chosen = Array.isArray(body.drafts) ? body.drafts as { id?: unknown; removed?: unknown }[] : [];
  if (!chosen.length) throw invalid('Choisissez au moins un niveau à envoyer.');
  if (!isUuid(body.batchId)) throw invalid('Aperçu introuvable : refaites l’aperçu.');
  const time = Date.now();
  let opens = time;
  if (typeof body.opensAt === 'string' && body.opensAt.trim()) {
    const parsed = Date.parse(body.opensAt);
    if (!Number.isFinite(parsed)) throw invalid('Date d’ouverture invalide.');
    if (parsed < time - 5 * 60_000) throw invalid('Choisissez une ouverture à venir.');
    if (parsed > time + 60 * DAY) throw invalid('Choisissez une ouverture dans les 60 jours.');
    opens = Math.max(parsed, time);
  }
  const minutes = body.durationMinutes ?? 1440;
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 60 || minutes > 7 * 24 * 60) throw invalid('Un défi dure de 1 heure à 7 jours.');
  const closes = opens + minutes * 60_000;
  const store = data();
  const drafts = store.challenges.filter((item) => item.state === 'draft' && item.batchId === body.batchId && item.createdBy === actor.id);
  if (!drafts.length) throw conflict('Cet aperçu a expiré : refaites l’aperçu.');
  const scheduled: ChallengeRec[] = [];
  for (const choice of chosen) {
    const draft = drafts.find((item) => item.id === String(choice?.id ?? '').toLowerCase());
    if (!draft) throw conflict('Cet aperçu a expiré : refaites l’aperçu.');
    if (scheduled.includes(draft)) continue;
    const removed = Array.isArray(choice.removed) ? choice.removed.map(String) : [];
    draft.items = keep(draft.game, draft.items, removed);
    scheduled.push(draft);
  }
  for (const draft of scheduled) {
    Object.assign(draft, { state: 'scheduled', opensAt: opens, closesAt: closes, announceAt: announceAt(opens, closes), batchId: null });
  }
  store.challenges = store.challenges.filter((item) => !(item.state === 'draft' && item.createdBy === actor.id));
  tick(time);
  signal();
  return { challenges: scheduled.map(adminView) };
}

function cancel({ actor, params }: Context) {
  organizer(actor);
  const challenge = data().challenges.find((item) => item.id === params[0].toLowerCase());
  if (!challenge || challenge.state === 'draft') throw notFound(NOT_FOUND);
  tick();
  if (challenge.state === 'cancelled') return adminView(challenge);
  if (Date.now() >= challenge.closesAt) throw conflict('Ce défi est déjà fermé : son classement reste visible.');
  challenge.state = 'cancelled';
  challenge.cancelledAt = Date.now();
  signal();
  return adminView(challenge);
}

export const dailyRoutes: Route[] = [
  // Avis des défis (annonce, annulation, résultats) à la lecture de la cloche, puis la cloche elle-même.
  ['GET', /^\/notifications\/summary$/, async (context) => { await notices(context); return context.next(); }],
  ['GET', /^\/learning\/daily-challenges$/, overview],
  ['GET', /^\/learning\/daily-challenges\/admin$/, admin],
  ['POST', /^\/learning\/daily-challenges\/admin\/preview$/, preview],
  ['POST', /^\/learning\/daily-challenges\/admin$/, schedule],
  ['POST', new RegExp(`^/learning/daily-challenges/admin/${UUID}/cancel$`), cancel],
  ['GET', new RegExp(`^/learning/daily-challenges/${UUID}$`), detail],
  ['POST', new RegExp(`^/learning/daily-challenges/${UUID}/play$`), play],
];
