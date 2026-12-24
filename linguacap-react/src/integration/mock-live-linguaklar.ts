/**
 * Simulateur · quiz « LinguaKlar » d'un niveau (EVO-140) et parties rapides entre élèves (EVO-141), aux formes de
 * live-linguaklar.ts et aux règles d'Évaluations (LiveSchedule, LiveAuto, MatchRules). Les parties se jouent ensuite par
 * les routes du quiz en direct (mock-live-quiz.ts), sans animateur.
 *
 * - Quiz du niveau de l'élève (niveau en cours de son parcours) : le prochain créneau (lundi, mercredi, vendredi à 19 h),
 *   un quiz terminé avant-hier (rejouable, classement du direct avec des élèves fictifs, un rejeu fictif) et, si
 *   `localStorage['linguacap-mock-linguaklar'] = 'open'`, un quiz dont la salle est ouverte (début dans 90 s).
 * - Partie rapide : un élève fictif (« Emma B. ») rejoint la salle 4 s après le lancement, sauf si
 *   `localStorage['linguacap-mock-match'] = 'alone'` (personne ne vient : invitations, puis parcours enregistré). Si
 *   `localStorage['linguacap-mock-match-invite']` vaut `open`, `full` ou `ended`, une salle lancée par « Hugo P. » attend
 *   l'élève, avec l'avis « Partie rapide : un élève vous attend » dans la cloche.
 * - EVO-154/155 : longueur (5, 10, 20), quiz en solo, défi en direct d'un camarade (accepté au bout de 3 s, sauf
 *   `linguacap-mock-duel` = `decline` ou `silent`) ; `linguacap-mock-duel-invite` = `open` ou `ended` : défi de « Hugo P. »
 *   à l'élève, avec l'avis « Hugo P. vous défie en direct ».
 * - EVO-154 : les mêmes salles pour les jeux d'Apprentissage (`/learning/live/matches`, jeu `game`), avec un tirage commun
 *   (mots du jeu de cartes de l'élève qui lance, dans le simulateur) ; la course qui suit est jouée par mock-live-race.ts.
 *   `linguacap-mock-invite-game` = un jeu (`memory`, `match`…) : les salles d'invitation ci-dessus sont de ce jeu.
 * Délais divisés par `localStorage['linguacap-live-speed']` (tests : 10), comme le quiz en direct.
 */
import type { Context, Route, UserRec } from './mock-api';
import { conflict, forbidden, invalid, newId, notFound, state, UUID } from './mock-api';
import { gameLabels, type RoundGameId } from './games';
import { liveItems, type LiveItem } from './mock-games';
import { raceLeave, raceProgress, raceSeconds, raceView, startRace } from './mock-live-race';
import type { LiveGame } from './live-race';
import { activeRightsOf } from './mock-admins';
import { classmateOf } from './mock-classmates';
import { notify } from './mock-exchanges';
import {
  active, addPlayer, choice, ended, games, iso, newGame, playerView, ranked, shortName, speed, trueFalse, type GameRec, type PlayerRec,
} from './mock-live-quiz';
import type { LiveCurrentGame, LiveQuestion } from './live-quiz';
import type {
  LevelAdminGame, LevelGame, LevelQuizStatus, LevelRankings, LevelSchedule, LiveMatch, LiveMatchInvitation, MatchKind, QuizLength, Ranking,
} from './live-linguaklar';

const DAY = 86_400_000;
const OPEN_BEFORE = 15 * 60_000;
const REPLAY_DAYS = 7;
const SCHEDULE: LevelSchedule = {
  days: ['monday', 'wednesday', 'friday'], time: '19:00', zone: 'Europe/Paris', questionCount: 10, questionSeconds: 20,
  opensMinutesBefore: 15, replayDays: REPLAY_DAYS,
};
const PUBLISHED = ['A1', 'A2', 'B1', 'B2'];
const FAKES = ['Emma B.', 'Lucas M.', 'Inès K.', 'Hugo P.', 'Zoé R.', 'Nathan D.'];
const LEARNERS_ONLY = 'Les quiz LinguaKlar et les parties rapides sont réservés aux élèves.';
const NO_LEVEL = 'Commencez un parcours pour jouer avec les élèves de votre niveau.';
const QUIZ_NOT_FOUND = 'Ce quiz LinguaKlar est introuvable.';
const MATCH_NOT_FOUND = 'Cette partie rapide est introuvable.';
const RIGHT = 'Programmer les quiz LinguaKlar demande le droit « Quiz LinguaKlar ».';

const flag = (key: string) => {
  try { return window.localStorage.getItem(key); } catch { return null; }
};
const scaled = (ms: number) => ms / speed();

/** Questions d'exemple (rédigées pour le simulateur) : vocabulaire, genre, phrases du quotidien. */
const POOL: LiveQuestion[] = [
  choice('Que veut dire « der Bahnhof » ?', ['la gare', 'la banque', 'le jardin', 'la boulangerie']),
  choice('Quel est l’article de « Fenster » ?', ['der', 'die', 'das'], 2, { explanation: 'das Fenster : la fenêtre' }),
  choice('Que veut dire « müde » ?', ['fatigué', 'content', 'pressé', 'malade']),
  trueFalse('« Guten Abend » se dit le soir.', true),
  choice('Ich ___ aus Lyon.', ['komme', 'kommst', 'kommt'], 0, { explanation: 'ich komme' }),
  choice('Que veut dire « die Rechnung » ?', ['l’addition', 'la recette', 'la réponse', 'la règle']),
  choice('Quel est l’article de « Löffel » ?', ['der', 'die', 'das'], 0, { explanation: 'der Löffel : la cuillère' }),
  trueFalse('« Morgen » veut dire « hier ».', false, 'morgen : demain ; gestern : hier'),
  choice('Que veut dire « schnell » ?', ['vite', 'lentement', 'souvent', 'tard']),
  choice('Wir ___ Kaffee.', ['trinken', 'trinkt', 'trinke'], 0, { explanation: 'wir trinken' }),
  choice('Que veut dire « der Schlüssel » ?', ['la clé', 'la porte', 'la serrure', 'le sac']),
  choice('Quel est l’article de « Zeitung » ?', ['der', 'die', 'das'], 1, { explanation: 'die Zeitung : le journal' }),
];

// ——— Niveau de l'élève ———

/** Niveau en cours : étape active du parcours, sinon niveau de départ ou du test (A0 compte comme A1) ; null sans parcours. */
function levelOf(actor: UserRec): string | null {
  const path = [...state().paths].reverse().find((item) => item.learnerId === actor.id && item.status !== 'withdrawn');
  const placement = [...state().placements].reverse().find((item) => item.learnerId === actor.id && item.placedLevel);
  const level = path?.steps.find((step) => step.status === 'active')?.levelCode ?? path?.startLevel ?? placement?.placedLevel ?? null;
  if (!level) return null;
  return level === 'A0' ? 'A1' : level;
}
function learnerOf(actor: UserRec) {
  if (actor.role !== 'learner') throw forbidden(LEARNERS_ONLY);
  return { id: actor.id, name: shortName(actor.displayName), level: levelOf(actor) };
}
function placed(actor: UserRec) {
  const learner = learnerOf(actor);
  if (!learner.level) throw conflict(NO_LEVEL);
  return learner as { id: string; name: string; level: string };
}
const organizer = (actor: UserRec) => actor.role === 'admin' && activeRightsOf(actor.id).includes('quizzes.linguaklar');

// ——— Calendrier (heure de Paris) ———

function parisParts(time: number) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(time));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')), weekday: get('weekday'),
    hour: Number(get('hour')), minute: Number(get('minute')) };
}
/** 19 h à Paris le jour (de Paris) de `time`, en millisecondes. */
function sevenPm(time: number): number {
  const { year, month, day } = parisParts(time);
  const guess = Date.UTC(year, month - 1, day, 19, 0);
  const offsetHours = parisParts(guess).hour - 19;
  return guess - offsetHours * 3_600_000;
}
function nextSlot(time: number): number {
  for (let offset = 0; offset < 8; offset++) {
    const day = time + offset * DAY;
    if (!['Mon', 'Wed', 'Fri'].includes(parisParts(day).weekday)) continue;
    const slot = sevenPm(day);
    if (time < slot + 20 * 60_000) return slot;
  }
  return sevenPm(time + DAY);
}
/** Créneau passé du calendrier, la veille au plus tôt (lundi, mercredi ou vendredi à 19 h). */
function previousSlot(time: number): number {
  for (let offset = 1; offset < 8; offset++) {
    const day = time - offset * DAY;
    if (['Mon', 'Wed', 'Fri'].includes(parisParts(day).weekday)) return sevenPm(day);
  }
  return sevenPm(time - 2 * DAY);
}

// ——— Quiz LinguaKlar ———

interface QuizRec {
  id: string; levelCode: string; title: string; startsAt: number; questions: LiveQuestion[]; seconds: number; scheduled: boolean;
  cancelledAt: number | null; createdBy: string | null; clientId: string | null; createdAt: number;
}
const quizzes = new Map<string, QuizRec>();
/** Rejeux : quiz d'origine → parties solitaires (une par élève) ; rejeux fictifs (classement des rejeux). */
const replays = new Map<string, string[]>();
const fakeReplays = new Map<string, PlayerRec[]>();
const seeded = new Set<string>();

const titleOf = (level: string) => `Quiz LinguaKlar · ${level}`;
const pick = (count: number, shift = 0) => Array.from({ length: count }, (_, index) => structuredClone(POOL[(index + shift) % POOL.length]));

function seedLevel(level: string) {
  if (seeded.has(level)) return;
  seeded.add(level);
  const created = Date.now();
  // Quiz du dernier créneau passé (rejouable 7 jours), joué par quatre élèves fictifs.
  const past = previousSlot(created);
  const finished: QuizRec = { id: newId(), levelCode: level, title: titleOf(level), startsAt: past, questions: pick(10, 2), seconds: 20,
    scheduled: true, cancelledAt: null, createdBy: null, clientId: null, createdAt: past - OPEN_BEFORE };
  quizzes.set(finished.id, finished);
  const game = materialize(finished, true);
  game.status = 'finished';
  game.index = game.questions.length - 1;
  game.startedAt = past;
  game.finishedAt = past + 5 * 60_000;
  game.timers.forEach((timer) => window.clearTimeout(timer));
  game.players = FAKES.slice(0, 4).map((name, index) => ({ id: newId(), name, joinedAt: new Date(past - 60_000 + index).toISOString(),
    score: [8120, 7340, 5210, 3900][index], correct: [9, 8, 6, 5][index], streak: 0, rank: null, removed: false, fake: true }));
  ranked(game);
  fakeReplays.set(finished.id, [{ id: newId(), name: 'Lucas M.', joinedAt: new Date(past + DAY).toISOString(), score: 6480, correct: 7,
    streak: 0, rank: null, removed: false, fake: true }]);
  // Prochain créneau du calendrier.
  const slot = nextSlot(created);
  const upcoming: QuizRec = { id: newId(), levelCode: level, title: titleOf(level), startsAt: slot, questions: pick(10), seconds: 20,
    scheduled: true, cancelledAt: null, createdBy: null, clientId: null, createdAt: created };
  quizzes.set(upcoming.id, upcoming);
  // « Il est 18 h 50 » : une salle ouverte, début dans 90 s (délai du simulateur), des élèves fictifs arrivent.
  if (flag('linguacap-mock-linguaklar') === 'open') {
    const open: QuizRec = { id: newId(), levelCode: level, title: titleOf(level), startsAt: created + scaled(90_000), questions: pick(10, 5),
      seconds: 20, scheduled: true, cancelledAt: null, createdBy: null, clientId: null, createdAt: created };
    quizzes.set(open.id, open);
    const room = materialize(open);
    FAKES.slice(0, 3).forEach((name, index) => room.timers.push(window.setTimeout(() => {
      if (room.status === 'lobby') addPlayer(room, newId(), name, true);
    }, scaled(1500 + index * 2000))));
  }
}

/** Partie du quiz (créée à l'ouverture de la salle, 15 minutes avant). */
function materialize(quiz: QuizRec, quiet = false): GameRec {
  const existing = games.get(quiz.id);
  if (existing) return existing;
  const game = newGame({ id: quiz.id, hostId: `linguaklar-${quiz.id}`, hostName: 'LinguaKlar', quizId: null,
    scope: { kind: 'level', id: quiz.id, name: `Niveau ${quiz.levelCode}` }, title: quiz.title, levelCode: quiz.levelCode,
    questions: quiz.questions, fallback: quiz.seconds, roster: [], code: '', clientId: null, auto: true,
    linguaklar: { kind: 'level', startsAt: quiz.startsAt, stepUntil: null, replayOf: null } });
  if (quiet) game.timers.forEach((timer) => window.clearTimeout(timer));
  return game;
}

function statusOf(quiz: QuizRec): LevelQuizStatus {
  if (quiz.cancelledAt !== null) return 'cancelled';
  const game = games.get(quiz.id);
  if (!game) {
    if (Date.now() < quiz.startsAt - OPEN_BEFORE) return 'scheduled';
    return statusOfGame(materialize(quiz));
  }
  return statusOfGame(game);
}
const statusOfGame = (game: GameRec): LevelQuizStatus => (game.status === 'lobby' ? 'open' : game.status === 'finished' ? 'finished'
  : game.status === 'cancelled' ? 'cancelled' : 'running');

function replayOf(quiz: QuizRec, learnerId: string): GameRec | undefined {
  return (replays.get(quiz.id) ?? []).map((id) => games.get(id)).find((game) => game?.players.some((player) => player.id === learnerId));
}

function levelGameView(quiz: QuizRec, learnerId: string): LevelGame {
  const status = statusOf(quiz);
  const game = games.get(quiz.id);
  const joined = Boolean(game?.players.some((player) => player.id === learnerId));
  const finishedAt = game?.finishedAt ?? null;
  const replay = replayOf(quiz, learnerId);
  const open = status === 'finished' && finishedAt !== null && Date.now() < finishedAt + REPLAY_DAYS * DAY;
  const late = game ? game.status !== 'lobby' && game.index >= game.questions.length - 1 : false;
  return {
    id: quiz.id, title: quiz.title, levelCode: quiz.levelCode, status, startsAt: iso(quiz.startsAt)!, opensAt: iso(quiz.startsAt - OPEN_BEFORE)!,
    finishedAt: iso(finishedAt), questionCount: quiz.questions.length, players: game ? active(game).length : 0, scheduled: quiz.scheduled,
    joined, canJoin: (status === 'open' || status === 'running') && (joined || !late),
    replay: {
      available: open && !joined && (!replay || replay.status !== 'finished'),
      until: finishedAt !== null ? iso(finishedAt + REPLAY_DAYS * DAY) : null,
      gameId: replay?.id ?? null, status: replay ? (replay.status === 'finished' ? 'finished' : 'playing') : null,
    },
  };
}

function levelQuizzes(level: string) {
  seedLevel(level);
  return [...quizzes.values()].filter((quiz) => quiz.levelCode === level && (quiz.cancelledAt === null || Date.now() < quiz.startsAt)
    && (statusOf(quiz) !== 'finished' || Date.now() < (games.get(quiz.id)?.finishedAt ?? 0) + REPLAY_DAYS * DAY));
}
const order: Record<LevelQuizStatus, number> = { running: 0, open: 1, scheduled: 2, finished: 3, cancelled: 4 };

function overview({ actor }: Context) {
  const learner = learnerOf(actor);
  const next = nextSlot(Date.now());
  if (!learner.level) return { levelCode: null, schedule: SCHEDULE, nextSlotAt: null, nextOpensAt: null, games: [] };
  const list = levelQuizzes(learner.level).map((quiz) => levelGameView(quiz, learner.id))
    .sort((a, b) => order[a.status] - order[b.status] || (a.status === 'finished' ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt)))
    .slice(0, 20);
  return { levelCode: learner.level, schedule: SCHEDULE, nextSlotAt: iso(next), nextOpensAt: iso(next - OPEN_BEFORE), games: list };
}

function quizFor(actor: UserRec, id: string, learner: { level: string }): QuizRec {
  const quiz = quizzes.get(id);
  if (!quiz || quiz.levelCode !== learner.level) {
    if (quiz) throw forbidden(`Ce quiz LinguaKlar est réservé aux élèves du niveau ${quiz.levelCode}.`);
    throw notFound(QUIZ_NOT_FOUND);
  }
  void actor;
  return quiz;
}

function join({ actor, params }: Context) {
  const learner = placed(actor);
  const quiz = quizFor(actor, params[0], learner);
  const status = statusOf(quiz);
  if (status === 'cancelled') throw conflict('Ce quiz LinguaKlar a été annulé.');
  if (status === 'scheduled') throw conflict('La salle ouvre 15 minutes avant le début du quiz.');
  const game = materialize(quiz);
  const existing = game.players.find((player) => player.id === learner.id);
  if (existing) return playerView(game, existing);
  if (ended(game)) throw conflict('Ce quiz LinguaKlar est terminé : rejouez-le depuis la page des quiz.');
  if (game.status !== 'lobby' && game.index >= game.questions.length - 1) throw conflict('La dernière question a commencé : rejouez ce quiz après la fin.');
  addPlayer(game, learner.id, learner.name, false);
  return playerView(game, game.players.find((player) => player.id === learner.id)!);
}

function replay({ actor, params }: Context) {
  const learner = placed(actor);
  const quiz = quizFor(actor, params[0], learner);
  const source = games.get(quiz.id);
  if (!source || statusOf(quiz) !== 'finished' || source.finishedAt === null) throw conflict('Ce quiz se rejoue une fois terminé.');
  if (source.players.some((player) => player.id === learner.id)) throw conflict('Vous avez joué ce quiz en direct : votre résultat compte au classement du direct.');
  if (Date.now() >= source.finishedAt + REPLAY_DAYS * DAY) throw conflict('Ce quiz se rejouait pendant 7 jours : attendez le prochain quiz LinguaKlar.');
  const mine = replayOf(quiz, learner.id);
  if (mine) {
    if (mine.status === 'finished') throw conflict('Vous avez déjà rejoué ce quiz : votre résultat est au classement des rejeux.');
    return { status: 200, body: playerView(mine, mine.players.find((player) => player.id === learner.id)!) };
  }
  const game = newGame({ hostId: `linguaklar-${newId()}`, hostName: 'LinguaKlar', quizId: null,
    scope: { kind: 'level', id: quiz.id, name: `Niveau ${quiz.levelCode}` }, title: quiz.title, levelCode: quiz.levelCode,
    questions: quiz.questions, fallback: quiz.seconds, roster: [{ id: learner.id, name: learner.name }], code: '', clientId: null, auto: true,
    linguaklar: { kind: 'level', startsAt: Date.now() + scaled(5000), stepUntil: null, replayOf: quiz.id } });
  addPlayer(game, learner.id, learner.name, false);
  replays.set(quiz.id, [...(replays.get(quiz.id) ?? []), game.id]);
  return { status: 201, body: playerView(game, game.players[0]) };
}

function rankingOf(players: PlayerRec[], viewerId: string): Ranking {
  const list = players.filter((player) => !player.removed).map((player) => ({ ...player }))
    .sort((a, b) => b.score - a.score || b.correct - a.correct || a.joinedAt.localeCompare(b.joinedAt));
  // Comme le serveur (EVO-147) : à score égal, le plus de bonnes réponses devant ; ex aequo si les deux sont égaux.
  list.forEach((player, index) => {
    const before = list[index - 1];
    player.rank = index > 0 && before.score === player.score && before.correct === player.correct ? before.rank : index + 1;
  });
  const row = (player: PlayerRec) => ({ rank: player.rank ?? 0, name: player.name, score: player.score, correct: player.correct, me: player.id === viewerId });
  const me = list.find((player) => player.id === viewerId);
  return { players: list.length, top: list.slice(0, 10).map(row), me: me ? row(me) : null };
}

function rankings({ actor, params }: Context): LevelRankings {
  const quiz = quizzes.get(params[0]);
  if (!quiz) throw notFound(QUIZ_NOT_FOUND);
  if (!organizer(actor)) {
    const learner = learnerOf(actor);
    if (learner.level !== quiz.levelCode) throw notFound(QUIZ_NOT_FOUND);
  }
  const game = games.get(quiz.id);
  const replayed = (replays.get(quiz.id) ?? []).map((id) => games.get(id)).filter((item): item is GameRec => item?.status === 'finished')
    .flatMap((item) => item.players);
  return {
    id: quiz.id, title: quiz.title, levelCode: quiz.levelCode, status: statusOf(quiz), startsAt: iso(quiz.startsAt)!,
    finishedAt: iso(game?.finishedAt ?? null), live: rankingOf(game?.players ?? [], actor.id),
    replays: rankingOf([...(fakeReplays.get(quiz.id) ?? []), ...replayed], actor.id),
  };
}

// ——— Administration ———

function requireOrganizer(actor: UserRec) {
  if (!organizer(actor)) throw forbidden(RIGHT);
}
function adminView(quiz: QuizRec): LevelAdminGame {
  const status = statusOf(quiz);
  const game = games.get(quiz.id);
  const replayCount = (replays.get(quiz.id) ?? []).filter((id) => games.get(id)?.status === 'finished').length + (fakeReplays.get(quiz.id)?.length ?? 0);
  return {
    id: quiz.id, title: quiz.title, levelCode: quiz.levelCode, status, startsAt: iso(quiz.startsAt)!, scheduled: quiz.scheduled,
    questionCount: quiz.questions.length, questionSeconds: quiz.seconds, players: game ? active(game).length : 0, replays: replayCount,
    canCancel: (status === 'scheduled' || status === 'open') && Date.now() < quiz.startsAt,
  };
}
function admin({ actor }: Context) {
  requireOrganizer(actor);
  PUBLISHED.forEach(seedLevel);
  const list = [...quizzes.values()].filter((quiz) => quiz.startsAt > Date.now() - 30 * DAY).sort((a, b) => b.startsAt - a.startsAt);
  return { levels: PUBLISHED, schedule: SCHEDULE, nextSlotAt: iso(nextSlot(Date.now())), games: list.slice(0, 100).map(adminView) };
}
function counts(body: Context['body']) {
  const count = body.questionCount === undefined || body.questionCount === null ? 10 : Number(body.questionCount);
  const seconds = body.questionSeconds === undefined || body.questionSeconds === null ? 20 : Number(body.questionSeconds);
  if (!Number.isInteger(count) || count < 5 || count > 20) throw invalid('Un quiz LinguaKlar compte de 5 à 20 questions.');
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 60) throw invalid('Chaque question dure de 10 à 60 secondes.');
  return { count, seconds };
}
function levelCode(value: unknown): string {
  const level = typeof value === 'string' ? value.toUpperCase() : '';
  if (!PUBLISHED.includes(level)) throw conflict('Ce cours n’a pas encore assez de contenu pour un quiz LinguaKlar.');
  return level;
}
function preview({ actor, body }: Context) {
  requireOrganizer(actor);
  const level = levelCode(body.levelCode);
  const { count } = counts(body);
  return { questions: pick(count, PUBLISHED.indexOf(level)) };
}
function schedule({ actor, body }: Context) {
  requireOrganizer(actor);
  const clientId = typeof body.clientId === 'string' ? body.clientId : null;
  const again = clientId ? [...quizzes.values()].find((quiz) => quiz.clientId === clientId) : undefined;
  if (again) return { status: 200, body: adminView(again) };
  const level = levelCode(body.levelCode);
  const { count, seconds } = counts(body);
  if (typeof body.startsAt !== 'string' || !body.startsAt) throw invalid('Indiquez la date et l’heure du quiz.');
  const startsAt = Date.parse(body.startsAt);
  if (!Number.isFinite(startsAt)) throw invalid('Date du quiz illisible.');
  if (startsAt < Date.now() + 2 * 60_000) throw invalid('Choisissez un début dans 2 minutes au moins.');
  if (startsAt > Date.now() + 60 * DAY) throw invalid('Choisissez un début dans les 60 prochains jours.');
  const given = Array.isArray(body.questions) ? body.questions as unknown as LiveQuestion[] : null;
  if (given && given.length === 0) throw invalid('Ajoutez au moins une question.');
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 80) : titleOf(level);
  const quiz: QuizRec = { id: newId(), levelCode: level, title, startsAt: Math.floor(startsAt / 1000) * 1000,
    questions: given ? structuredClone(given) : pick(count, 3), seconds, scheduled: false, cancelledAt: null, createdBy: actor.id, clientId,
    createdAt: Date.now() };
  seedLevel(level);
  quizzes.set(quiz.id, quiz);
  return { status: 201, body: adminView(quiz) };
}
function cancel({ actor, params }: Context) {
  requireOrganizer(actor);
  const quiz = quizzes.get(params[0]);
  if (!quiz) throw notFound(QUIZ_NOT_FOUND);
  const status = statusOf(quiz);
  if (status === 'cancelled') return adminView(quiz);
  if ((status !== 'scheduled' && status !== 'open') || Date.now() >= quiz.startsAt) throw conflict('Ce quiz a commencé : il ne s’annule plus.');
  quiz.cancelledAt = Date.now();
  const game = games.get(quiz.id);
  if (game) {
    game.timers.forEach((timer) => window.clearTimeout(timer));
    game.status = 'cancelled';
    game.finishedAt = Date.now();
  }
  return adminView(quiz);
}

// ——— Parties rapides (EVO-141), défis en direct et quiz en solo (EVO-154/155) ———

interface Seat { id: string; name: string; joinedAt: number; seenAt: number; leftAt: number | null; fake: boolean; invited: boolean }
interface MatchRec {
  id: string; levelCode: string; launcherId: string; status: LiveMatch['status']; createdAt: number; filledAt: number | null;
  invitedOnlineAt: number | null; invitedOfflineAt: number | null; gameId: string | null; ghost: boolean; seats: Seat[];
  clientId: string | null; timers: number[]; invited: 'online' | 'offline' | null;
  /** Salle d'invitation du simulateur (élèves fictifs seuls) : gardée ouverte, complète figée. */
  seeded?: 'open' | 'full';
  /** Quiz : 5, 10 ou 20 questions ; jeu d'Apprentissage : nombre d'éléments du tirage commun. */
  kind: MatchKind; questionCount: number; inviteeId: string | null; inviteeName: string | null; decidedAt: number | null;
  /** EVO-154 : jeu de la salle (quiz, ou jeu d'Apprentissage avec son tirage commun). */
  game: LiveGame; items: LiveItem[];
}
const matches = new Map<string, MatchRec>();
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const SEEN_TTL = 20_000;
const MAX_WAIT = 10 * 60_000;
const fillWait = () => scaled(10_000);
const offlineAfter = () => scaled(30_000);
const ghostAfter = () => scaled(120_000);
/** Défi en direct : 2 minutes pour accepter (accélérées comme les autres délais). */
const acceptWithin = () => scaled(120_000);
const NOT_A_CLASSMATE = 'Vous ne pouvez défier en direct qu’un élève de votre école ou d’une de vos classes.';
const DUEL_ENDED = 'Ce défi en direct est terminé : il n’attend plus de réponse.';
const NAMES: Record<MatchKind, string> = { quick: 'Partie rapide', duel: 'Défi en direct', solo: 'Quiz en solo' };
/** EVO-154 : salles des jeux d'Apprentissage (/learning/live/matches) et du quiz (/live/matches), jamais mêlées. */
type Family = 'quiz' | 'learning';
const familyOf = (match: MatchRec): Family => (match.game === 'quiz' ? 'quiz' : 'learning');
const RACE_NOT_FOUND = 'Cette partie en direct est introuvable.';
const LEARNING_GAMES: RoundGameId[] = ['match', 'typing', 'listening', 'speed', 'memory', 'articles', 'sentence', 'genders', 'plurals', 'cases', 'verbs',
  'categories', 'conjugation', 'declension', 'letters', 'longest', 'anagrams'];
const MYSTERY_NOT_LIVE = 'Le mot mystère du jour ne se joue pas en direct : c’est le même mot pour toute l’école, une partie par jour.';
const lacking = (level: string) => `Le cours du niveau ${level} n’a pas encore assez de mots pour ce jeu en direct : choisissez-en un autre.`;
/** Jeu d'une partie en direct d'Apprentissage (400 pour le mot mystère ou un jeu inconnu). */
function learningGameOf(value: unknown): RoundGameId {
  if (value === 'mystery') throw invalid(MYSTERY_NOT_LIVE);
  if (!LEARNING_GAMES.includes(value as RoundGameId)) throw invalid('Jeu inconnu pour une partie en direct.');
  return value as RoundGameId;
}
/** Nom du jeu dans les avis (comme LiveInviteRules.GAME_NAMES). */
const gameName = (game: LiveGame) => (game === 'quiz' ? 'quiz' : gameLabels[game].label);
const gameQuery = (game: LiveGame) => (game === 'quiz' ? '' : `&jeu=${game}`);

const maxOf = (match: MatchRec) => (match.kind === 'duel' ? 2 : match.kind === 'solo' ? 1 : MAX_PLAYERS);
const acceptByOf = (match: MatchRec) => (match.kind === 'duel' ? match.createdAt + acceptWithin() : null);
const present = (match: MatchRec, time = Date.now()) => match.seats.filter((seat) => seat.leftAt === null && (seat.fake || seat.seenAt >= time - SEEN_TTL));

/** Longueur demandée : 5, 10 (par défaut) ou 20 questions ; 400 sinon (comme MatchRules.length). */
function lengthOf(value: unknown): QuizLength {
  if (value === undefined || value === null) return 10;
  if (![5, 10, 20].includes(Number(value))) throw invalid('Longueur du quiz : 5, 10 ou 20 questions.');
  return Number(value) as QuizLength;
}

function settleMatch(match: MatchRec) {
  if (match.status !== 'waiting' || match.seeded === 'full') return;
  const time = Date.now();
  const here = present(match, time);
  if (match.kind === 'duel') {
    if (!here.some((seat) => seat.id === match.launcherId)) { close(match, 'cancelled'); return; }
    if (here.length >= 2) { start(match, here, false); return; }
    if (time >= (acceptByOf(match) ?? time)) {
      close(match, 'missed');
      duelNotice(match, 'missed');
    }
    return;
  }
  match.filledAt = here.length >= MIN_PLAYERS ? match.filledAt ?? time : null;
  if (!match.seeded && !here.some((seat) => !seat.fake)) { close(match, 'cancelled'); return; }
  if (time >= match.createdAt + MAX_WAIT) { close(match, 'expired'); return; }
  if (here.length >= MAX_PLAYERS || (here.length >= MIN_PLAYERS && match.filledAt !== null && time >= match.filledAt + fillWait())) {
    start(match, here, false);
    return;
  }
  if (here.length === 1 && match.invitedOfflineAt === null && time >= match.createdAt + offlineAfter()) {
    match.invitedOfflineAt = time;
    match.invited = 'offline';
  }
}
function close(match: MatchRec, status: 'cancelled' | 'expired' | 'declined' | 'missed') {
  match.status = status;
  match.decidedAt = Date.now();
  match.timers.forEach((timer) => window.clearTimeout(timer));
}
function start(match: MatchRec, seats: Seat[], ghost: boolean) {
  match.timers.forEach((timer) => window.clearTimeout(timer));
  if (match.game !== 'quiz') {
    // EVO-154 : course d'un jeu d'Apprentissage (manches des élèves réels, plans des joueurs fictifs).
    startRace({ id: match.id, game: match.game, kind: match.kind, levelCode: match.levelCode, ghost, items: match.items,
      seats: seats.map((seat) => ({ id: seat.id, name: seat.name, fake: seat.fake, leftAt: seat.leftAt })) });
    match.status = 'started';
    match.ghost = ghost;
    match.decidedAt = match.decidedAt ?? Date.now();
    return;
  }
  const players = ghost ? [...seats, { id: newId(), name: `Un joueur du niveau ${match.levelCode}`, fake: true }] : seats;
  const game = newGame({ hostId: `linguaklar-${match.id}`, hostName: 'LinguaKlar', quizId: null,
    scope: { kind: 'match', id: match.id, name: NAMES[match.kind] }, title: NAMES[match.kind], levelCode: match.levelCode,
    questions: pick(match.questionCount, Math.floor(Math.random() * POOL.length)), fallback: 15,
    roster: players.map((seat) => ({ id: seat.id, name: seat.name })),
    code: '', clientId: null, auto: true, linguaklar: { kind: 'match', startsAt: Date.now() + scaled(5000), stepUntil: null, replayOf: null } });
  players.forEach((seat) => addPlayer(game, seat.id, seat.name, seat.fake));
  match.status = 'started';
  match.gameId = game.id;
  match.ghost = ghost;
  match.decidedAt = match.decidedAt ?? Date.now();
}

/** Refus ou absence de réponse d'un défi : avis au lanceur, lien du défi en différé (profil du camarade). */
function duelNotice(match: MatchRec, outcome: 'declined' | 'missed') {
  const who = match.inviteeName || 'Votre camarade';
  notify(match.launcherId, outcome === 'declined' ? 'game_duel_declined' : 'game_duel_missed',
    outcome === 'declined' ? `${who} a refusé votre défi en direct` : `${who} n’a pas répondu à votre défi en direct`,
    outcome === 'declined' ? 'Envoyez plutôt un défi en différé, à relever quand ce sera possible.'
      : 'Pas de réponse en 2 minutes : envoyez plutôt un défi en différé, à relever quand ce sera possible.',
    `/espace/camarades/${match.inviteeId}?defi=differe${gameQuery(match.game)}`, match.launcherId);
}

function matchView(match: MatchRec, viewerId: string): LiveMatch {
  const time = Date.now();
  const here = present(match, time);
  const waiting = match.status === 'waiting';
  const quick = match.kind === 'quick';
  const stage: LiveMatch['stage'] = !waiting ? match.status as LiveMatch['stage'] : match.kind === 'duel' ? (here.length >= 2 ? 'filling' : 'invited')
    : here.length >= MIN_PLAYERS ? 'filling'
      : here.length === 1 && time >= match.createdAt + ghostAfter() ? 'ghost' : match.invitedOfflineAt !== null ? 'offline'
        : match.invitedOnlineAt !== null ? 'online' : 'searching';
  const invited = match.invited;
  match.invited = null;
  const acceptBy = acceptByOf(match);
  const opponent = opponentOf(match, viewerId);
  const learning = match.game !== 'quiz';
  return {
    id: match.id, levelCode: match.levelCode, status: match.status, stage,
    players: (waiting ? here : match.seats.filter((seat) => seat.leftAt === null)).map((seat) => ({ name: seat.name, me: seat.id === viewerId })),
    present: here.length, minPlayers: MIN_PLAYERS, maxPlayers: maxOf(match), questionCount: match.questionCount, questionSeconds: learning ? 0 : 15,
    createdAt: iso(match.createdAt)!, serverTime: iso(time)!,
    startsAt: waiting && quick && here.length >= MIN_PLAYERS && match.filledAt !== null ? iso(match.filledAt + fillWait()) : null,
    offlineInvitesAt: waiting && quick ? iso(match.createdAt + offlineAfter()) : null,
    ghostAt: waiting && quick ? iso(match.createdAt + ghostAfter()) : null,
    ghostAvailable: waiting && quick && here.length === 1 && time >= match.createdAt + ghostAfter(),
    gameId: !learning && match.seats.some((seat) => seat.id === viewerId) ? match.gameId : null,
    againstRecordedRun: match.ghost, invited, presenceSeconds: SEEN_TTL / 1000,
    kind: match.kind, opponent, acceptBy: iso(acceptBy), game: match.game,
    ...(learning ? { raceSeconds: raceSeconds(match.game as RoundGameId) } : {}),
  };
}

/** L'autre élève d'un défi en direct : invitee vu par le lanceur, launcher vu par le camarade défié ; null sinon. */
function opponentOf(match: MatchRec, viewerId: string): LiveMatch['opponent'] {
  if (match.kind !== 'duel') return null;
  const launcher = viewerId === match.launcherId;
  const otherId = launcher ? match.inviteeId ?? '' : match.launcherId;
  const seat = match.seats.find((item) => item.id === otherId);
  return { id: otherId, name: seat?.name ?? (launcher ? match.inviteeName : null) ?? 'Votre camarade', role: launcher ? 'invitee' : 'launcher' };
}

/** Salle d'un joueur qui y est entré, ou d'un défi pour son lanceur et le camarade défié ; 404 sinon. */
function memberMatch(actor: UserRec, id: string, family: Family = 'quiz'): MatchRec {
  const match = matches.get(id);
  if (!match || familyOf(match) !== family
    || (!match.seats.some((seat) => seat.id === actor.id) && !(match.kind === 'duel' && match.inviteeId === actor.id))) {
    throw notFound(family === 'quiz' ? MATCH_NOT_FOUND : RACE_NOT_FOUND);
  }
  return match;
}
/** Salle d'une invitation (même famille), ou 404. */
function invitedMatch(id: string, family: Family): MatchRec {
  const match = matches.get(id);
  if (!match || match.kind === 'solo' || familyOf(match) !== family) throw notFound(family === 'quiz' ? MATCH_NOT_FOUND : RACE_NOT_FOUND);
  return match;
}

function newRoom(kind: MatchKind, level: string, learner: { id: string; name: string }, length: QuizLength, clientId: string | null,
  invitee: { id: string; name: string } | null, game: LiveGame = 'quiz', items: LiveItem[] = []): MatchRec {
  const time = Date.now();
  const match: MatchRec = { id: newId(), levelCode: level, launcherId: learner.id, status: 'waiting', createdAt: time, filledAt: null,
    invitedOnlineAt: kind === 'quick' ? time : null, invitedOfflineAt: null, gameId: null, ghost: false, clientId, timers: [],
    invited: kind === 'quick' ? 'online' : null, kind, questionCount: game === 'quiz' ? length : items.length, inviteeId: invitee?.id ?? null,
    inviteeName: invitee?.name ?? null, decidedAt: null, game, items,
    seats: [{ id: learner.id, name: learner.name, joinedAt: time, seenAt: time, leftAt: null, fake: false, invited: false }] };
  matches.set(match.id, match);
  return match;
}

/** Niveau commun d'un défi : le plus bas des deux. */
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const lowest = (a: string, b: string | null) => (b && LEVELS.indexOf(b) >= 0 && LEVELS.indexOf(b) < LEVELS.indexOf(a) ? b : a);

/**
 * Défi en direct : camarade de la même école ou d'une classe commune (404 sinon), au niveau le plus bas des deux ; le
 * camarade simulé accepte au bout de 3 s, sauf `localStorage['linguacap-mock-duel']` = `decline` (il refuse) ou `silent`
 * (pas de réponse : le défi expire après 2 minutes).
 */
function duel(actor: UserRec, learner: { id: string; name: string; level: string | null }, opponentId: string, length: QuizLength, clientId: string | null,
  game: LiveGame = 'quiz', draw: (() => LiveItem[]) | null = null) {
  if (opponentId === learner.id) throw invalid('Choisissez un camarade à défier.');
  const mate = classmateOf(actor, opponentId);
  if (!mate) throw notFound(NOT_A_CLASSMATE);
  [...matches.values()].forEach(settleMatch);
  const family: Family = game === 'quiz' ? 'quiz' : 'learning';
  const pending = [...matches.values()].find((match) => match.kind === 'duel' && familyOf(match) === family && match.launcherId === learner.id
    && match.status === 'waiting');
  if (pending && pending.inviteeId === opponentId && pending.game === game) return { status: 200, body: matchView(pending, learner.id) };
  if (pending) throw conflict('Vous attendez déjà la réponse d’un autre camarade : annulez ce défi avant d’en lancer un autre.');
  const level = learner.level ? lowest(learner.level, mate.level) : mate.level;
  if (!level) throw conflict('Ni vous ni votre camarade n’avez encore de parcours : envoyez-lui plutôt un défi en différé.');
  const match = newRoom('duel', level, learner, length, clientId, { id: opponentId, name: mate.name }, game, draw ? draw() : []);
  notify(opponentId, 'game_duel_invite', `${learner.name} vous défie en direct`,
    game === 'quiz' ? `Quiz de ${length} questions (niveau ${match.levelCode}) : vous avez 2 minutes pour accepter.`
      : `${gameName(game)} (niveau ${match.levelCode}) : vous avez 2 minutes pour accepter.`,
    `/espace/jeux/partie-rapide?invitation=${match.id}${gameQuery(game)}`, opponentId);
  const behaviour = flag('linguacap-mock-duel');
  if (behaviour !== 'silent') {
    match.timers.push(window.setTimeout(() => {
      if (match.status !== 'waiting') return;
      if (behaviour === 'decline') { close(match, 'declined'); duelNotice(match, 'declined'); return; }
      match.seats.push({ id: opponentId, name: mate.name, joinedAt: Date.now(), seenAt: Date.now(), leftAt: null, fake: true, invited: true });
      settleMatch(match);
    }, scaled(3000)));
  }
  return { status: 201, body: matchView(match, learner.id) };
}

function launch({ actor, body }: Context) {
  const learner = placed(actor);
  const clientId = typeof body.clientId === 'string' ? body.clientId : null;
  const length = lengthOf(body.questionCount);
  const replayed = clientId ? [...matches.values()].find((match) => familyOf(match) === 'quiz' && match.launcherId === learner.id
    && match.clientId === clientId) : undefined;
  if (replayed) { settleMatch(replayed); return { status: 200, body: matchView(replayed, learner.id) }; }
  if (body.opponentId !== undefined && body.opponentId !== null) {
    if (typeof body.opponentId !== 'string' || !new RegExp(`^${UUID}$`).test(body.opponentId)) throw invalid('opponentId invalide.');
    return duel(actor, learner, body.opponentId.toLowerCase(), length, clientId);
  }
  [...matches.values()].forEach(settleMatch);
  const seated = [...matches.values()].find((match) => match.game === 'quiz' && match.kind === 'quick' && match.status === 'waiting'
    && match.seats.some((seat) => seat.id === learner.id && seat.leftAt === null));
  if (seated) return { status: 200, body: matchView(seated, learner.id) };
  // Salle d'un autre élève du niveau qui attend : elle est rejointe, avec sa longueur.
  const open = [...matches.values()].filter((match) => match.game === 'quiz' && match.kind === 'quick' && match.status === 'waiting'
    && match.levelCode === learner.level && present(match).length < MAX_PLAYERS).sort((a, b) => a.createdAt - b.createdAt)[0];
  if (open) {
    open.seats.push({ id: learner.id, name: learner.name, joinedAt: Date.now(), seenAt: Date.now(), leftAt: null, fake: false, invited: false });
    settleMatch(open);
    return { status: 200, body: matchView(open, learner.id) };
  }
  const match = newRoom('quick', learner.level, learner, length, clientId, null);
  fakeJoins(match);
  return { status: 201, body: matchView(match, learner.id) };
}

/** Partie rapide lancée : un élève fictif (« Emma B. ») rejoint la salle 4 s après, sauf `linguacap-mock-match` = `alone`. */
function fakeJoins(match: MatchRec) {
  if (flag('linguacap-mock-match') === 'alone') return;
  match.timers.push(window.setTimeout(() => {
    if (match.status !== 'waiting') return;
    match.seats.push({ id: newId(), name: FAKES[0], joinedAt: Date.now(), seenAt: Date.now(), leftAt: null, fake: true, invited: true });
    settleMatch(match);
  }, scaled(4000)));
}

/**
 * EVO-154 : partie rapide ou défi en direct d'un jeu d'Apprentissage (POST /learning/live/matches { clientId, game,
 * opponentId? }) : mêmes règles que le quiz, tirage commun à la création de la salle ; une salle du même jeu et du même
 * niveau qui attend est rejointe.
 */
async function launchLearning({ actor, body, request }: Context) {
  const learner = learnerOf(actor);
  const game = learningGameOf(body.game);
  const clientId = typeof body.clientId === 'string' ? body.clientId : null;
  const replayed = clientId ? [...matches.values()].find((match) => familyOf(match) === 'learning' && match.launcherId === learner.id
    && match.clientId === clientId) : undefined;
  if (replayed) { settleMatch(replayed); return { status: 200, body: matchView(replayed, learner.id) }; }
  const draw = async (level: string | null) => {
    const items = await liveItems(actor, request, game, `${learner.id}|${clientId ?? newId()}|${game}`);
    if (!items) throw conflict(lacking(level ?? learner.level ?? 'A1'));
    return items;
  };
  if (body.opponentId !== undefined && body.opponentId !== null) {
    if (typeof body.opponentId !== 'string' || !new RegExp(`^${UUID}$`).test(body.opponentId)) throw invalid('opponentId invalide.');
    const items = await draw(learner.level);
    return duel(actor, learner, body.opponentId.toLowerCase(), 10, clientId, game, () => items);
  }
  if (!learner.level) throw conflict(NO_LEVEL);
  [...matches.values()].forEach(settleMatch);
  const seated = [...matches.values()].find((match) => familyOf(match) === 'learning' && match.kind === 'quick' && match.status === 'waiting'
    && match.seats.some((seat) => seat.id === learner.id && seat.leftAt === null));
  if (seated) return { status: 200, body: matchView(seated, learner.id) };
  const open = [...matches.values()].filter((match) => match.game === game && match.kind === 'quick' && match.status === 'waiting'
    && match.levelCode === learner.level && present(match).length < MAX_PLAYERS).sort((a, b) => a.createdAt - b.createdAt)[0];
  if (open) {
    open.seats.push({ id: learner.id, name: learner.name, joinedAt: Date.now(), seenAt: Date.now(), leftAt: null, fake: false, invited: false });
    settleMatch(open);
    return { status: 200, body: matchView(open, learner.id) };
  }
  const items = await draw(learner.level);
  const match = newRoom('quick', learner.level, learner, 10, clientId, null, game, items);
  fakeJoins(match);
  return { status: 201, body: matchView(match, learner.id) };
}

/** Quiz en solo de la longueur choisie : salle déjà commencée, partie après le compte à rebours de 5 s. */
function solo({ actor, body }: Context) {
  const learner = placed(actor);
  const clientId = typeof body.clientId === 'string' ? body.clientId : null;
  const length = lengthOf(body.questionCount);
  const replayed = clientId ? [...matches.values()].find((match) => familyOf(match) === 'quiz' && match.launcherId === learner.id
    && match.clientId === clientId) : undefined;
  if (replayed) return { status: 200, body: matchView(replayed, learner.id) };
  const match = newRoom('solo', learner.level, learner, length, clientId, null);
  start(match, match.seats, false);
  return { status: 201, body: matchView(match, learner.id) };
}

function wait({ actor, params }: Context, family: Family = 'quiz') {
  const match = memberMatch(actor, params[0], family);
  const seat = match.seats.find((item) => item.id === actor.id);
  if (seat && seat.leftAt === null) seat.seenAt = Date.now();
  settleMatch(match);
  return matchView(match, actor.id);
}

function readMatch({ actor, params }: Context, family: Family = 'quiz') {
  const match = memberMatch(actor, params[0], family);
  settleMatch(match);
  return matchView(match, actor.id);
}

function leave({ actor, params }: Context, family: Family = 'quiz') {
  const match = memberMatch(actor, params[0], family);
  const seat = match.seats.find((item) => item.id === actor.id);
  // EVO-154 : départ pendant la course : la manche est abandonnée, les autres continuent.
  if (family === 'learning' && match.status === 'started') raceLeave(match.id, actor.id);
  if (match.status === 'waiting' && seat && seat.leftAt === null) {
    seat.leftAt = Date.now();
    if (match.kind === 'duel' ? actor.id === match.launcherId : !present(match).some((item) => !item.fake)) close(match, 'cancelled');
  }
  return matchView(match, actor.id);
}

function ghost({ actor, params }: Context, family: Family = 'quiz') {
  const match = memberMatch(actor, params[0], family);
  settleMatch(match);
  const here = present(match);
  if (match.kind !== 'quick' || match.status !== 'waiting' || here.length !== 1 || Date.now() < match.createdAt + ghostAfter()) {
    throw conflict('La partie contre un joueur enregistré se propose après 2 minutes d’attente seul.');
  }
  start(match, here, true);
  return matchView(match, actor.id);
}

function invitationState(match: MatchRec, viewerId: string): LiveMatchInvitation['state'] {
  const seat = match.seats.find((item) => item.id === viewerId);
  if (seat && seat.leftAt === null && (match.status === 'waiting' || match.status === 'started')) return 'joined';
  if (match.status !== 'waiting') return 'ended';
  return present(match).length >= maxOf(match) ? 'full' : 'open';
}

function invitation({ actor, params }: Context, family: Family = 'quiz'): LiveMatchInvitation {
  const learner = learnerOf(actor);
  const match = invitedMatch(params[0], family);
  if (match.kind === 'duel' ? learner.id !== match.launcherId && learner.id !== match.inviteeId : match.levelCode !== learner.level) {
    throw notFound(family === 'quiz' ? MATCH_NOT_FOUND : RACE_NOT_FOUND);
  }
  settleMatch(match);
  const state = invitationState(match, learner.id);
  const launcher = match.seats.find((seat) => seat.id === match.launcherId);
  const learning = match.game !== 'quiz';
  return { id: match.id, levelCode: match.levelCode, state, present: present(match).length, maxPlayers: maxOf(match),
    gameId: state === 'joined' && !learning ? match.gameId : null, kind: match.kind === 'duel' ? 'duel' : 'quick', questionCount: match.questionCount,
    questionSeconds: learning ? 0 : 15, launcherName: match.kind === 'duel' ? launcher?.name ?? null : null, acceptBy: iso(acceptByOf(match)),
    duelStatus: match.kind === 'duel' ? match.status as LiveMatchInvitation['duelStatus'] : null, serverTime: iso(Date.now())!,
    ...(learning ? { game: match.game, raceSeconds: raceSeconds(match.game as RoundGameId) } : {}) };
}

function joinRoom({ actor, params }: Context, family: Family = 'quiz') {
  const learner = learnerOf(actor);
  const match = invitedMatch(params[0], family);
  settleMatch(match);
  const seat = match.seats.find((item) => item.id === learner.id);
  if (seat && seat.leftAt === null && match.status !== 'cancelled' && match.status !== 'expired') return matchView(match, learner.id);
  if (match.kind === 'duel') {
    if (learner.id !== match.inviteeId) throw notFound(family === 'quiz' ? MATCH_NOT_FOUND : RACE_NOT_FOUND);
    if (match.status !== 'waiting') throw conflict(match.status === 'declined' ? 'Vous avez refusé ce défi en direct.' : DUEL_ENDED);
    match.seats.push({ id: learner.id, name: learner.name, joinedAt: Date.now(), seenAt: Date.now(), leftAt: null, fake: false, invited: true });
    match.decidedAt = Date.now();
    settleMatch(match);
    return matchView(match, learner.id);
  }
  if (!learner.level) throw conflict(NO_LEVEL);
  if (match.status !== 'waiting') throw conflict('Cette partie rapide est terminée : lancez-en une autre.');
  if (match.levelCode !== learner.level) throw conflict(`Cette partie rapide est réservée aux élèves du niveau ${match.levelCode}.`);
  if (present(match).length >= MAX_PLAYERS) throw conflict('Cette partie rapide est complète : lancez-en une autre.');
  match.seats.push({ id: learner.id, name: learner.name, joinedAt: Date.now(), seenAt: Date.now(), leftAt: null, fake: false, invited: true });
  settleMatch(match);
  return matchView(match, learner.id);
}

/** Refus d'un défi en direct par le camarade défié : le lanceur est prévenu (avis). */
function declineRoom({ actor, params }: Context, family: Family = 'quiz') {
  const learner = learnerOf(actor);
  const match = matches.get(params[0]);
  if (!match || familyOf(match) !== family || match.kind !== 'duel' || match.inviteeId !== learner.id) {
    throw notFound(family === 'quiz' ? MATCH_NOT_FOUND : RACE_NOT_FOUND);
  }
  settleMatch(match);
  if (match.status !== 'waiting') throw conflict('Ce défi en direct est déjà terminé.');
  close(match, 'declined');
  duelNotice(match, 'declined');
  return matchView(match, learner.id);
}

/**
 * Salles d'invitation du simulateur, une fois par session simulée : partie rapide lancée par « Hugo P. »
 * (`linguacap-mock-match-invite` = `open`, `full` ou `ended`) ; défi en direct de « Hugo P. » à l'élève
 * (`linguacap-mock-duel-invite` = `open` ou `ended`), avec leurs avis dans la cloche.
 */
let invitedSeeded = false;
let duelSeeded = false;
async function seedInvitation({ actor, request }: Context) {
  if (actor.role !== 'learner') return;
  const level = levelOf(actor);
  if (!level) return;
  // Une seule fois par session simulée, même si deux lectures de la cloche se croisent pendant le tirage.
  const mode = invitedSeeded ? null : flag('linguacap-mock-match-invite');
  const duelMode = duelSeeded ? null : flag('linguacap-mock-duel-invite');
  if (!mode && !duelMode) return;
  if (mode) invitedSeeded = true;
  if (duelMode) duelSeeded = true;
  const asked = flag('linguacap-mock-invite-game');
  const game: LiveGame = asked && LEARNING_GAMES.includes(asked as RoundGameId) ? asked as RoundGameId : 'quiz';
  const items = game === 'quiz' ? [] : await liveItems(actor, request, game, `seed|${actor.id}|${game}`) ?? [];
  const count = game === 'quiz' ? null : items.length;
  const time = Date.now();
  const fakeSeat = (name: string, index: number): Seat => ({ id: newId(), name, joinedAt: time - index, seenAt: time, leftAt: null, fake: true, invited: index > 0 });
  if (mode) {
    const seats = mode === 'full' ? FAKES.slice(0, 4).map(fakeSeat) : [fakeSeat('Hugo P.', 0)];
    const match: MatchRec = { id: newId(), levelCode: level, launcherId: seats[0].id, status: mode === 'ended' ? 'cancelled' : 'waiting',
      createdAt: time, filledAt: mode === 'full' ? time : null, invitedOnlineAt: time, invitedOfflineAt: null, gameId: null, ghost: false,
      seats, clientId: null, timers: [], invited: null, seeded: mode === 'ended' ? undefined : mode === 'full' ? 'full' : 'open',
      kind: 'quick', questionCount: count ?? 10, inviteeId: null, inviteeName: null, decidedAt: null, game, items };
    matches.set(match.id, match);
    notify(actor.id, 'game_match_invite', 'Partie rapide : un élève vous attend',
      game === 'quiz' ? `Un élève du niveau ${level} lance une partie rapide de quiz (10 questions) : rejoignez-le maintenant.`
        : `Un élève du niveau ${level} lance une partie rapide (${gameName(game)}) : rejoignez-le maintenant.`,
      `/espace/jeux/partie-rapide?invitation=${match.id}${gameQuery(game)}`, actor.id);
  }
  if (duelMode) {
    const launcher = fakeSeat('Hugo P.', 0);
    const match: MatchRec = { id: newId(), levelCode: level, launcherId: launcher.id, status: duelMode === 'ended' ? 'missed' : 'waiting',
      createdAt: time, filledAt: null, invitedOnlineAt: null, invitedOfflineAt: null, gameId: null, ghost: false, seats: [launcher],
      clientId: null, timers: [], invited: null, kind: 'duel', questionCount: count ?? 5, inviteeId: actor.id,
      inviteeName: shortName(actor.displayName), decidedAt: duelMode === 'ended' ? time : null, game, items };
    matches.set(match.id, match);
    notify(actor.id, 'game_duel_invite', 'Hugo P. vous défie en direct',
      game === 'quiz' ? `Quiz de 5 questions (niveau ${level}) : vous avez 2 minutes pour accepter.`
        : `${gameName(game)} (niveau ${level}) : vous avez 2 minutes pour accepter.`,
      `/espace/jeux/partie-rapide?invitation=${match.id}${gameQuery(game)}`, actor.id);
  }
}

/** EVO-154 : course d'une partie commencée d'un jeu d'Apprentissage, vue par un de ses joueurs. */
function raceOf(match: MatchRec, viewerId: string) {
  return raceView({ id: match.id, game: match.game as RoundGameId, kind: match.kind, levelCode: match.levelCode, ghost: match.ghost, items: match.items,
    seats: match.seats, status: match.status }, viewerId, opponentOf(match, viewerId));
}
function race({ actor, params }: Context) {
  const match = memberMatch(actor, params[0], 'learning');
  settleMatch(match);
  return raceOf(match, actor.id);
}
/** Mes réponses au fil du jeu (comme à la fin d'une manche) : avancement et présence, puis la course. */
function progress({ actor, params, body }: Context) {
  const match = memberMatch(actor, params[0], 'learning');
  const answers = body.answers;
  if (answers !== undefined && answers !== null && !Array.isArray(answers)) throw invalid('answers : une liste de réponses.');
  if (Array.isArray(answers) && answers.length > 400) throw invalid('Trop de réponses pour cette manche.');
  const seat = match.seats.find((item) => item.id === actor.id);
  if (seat && seat.leftAt === null) seat.seenAt = Date.now();
  raceProgress(match.id, actor.id, answers);
  return raceOf(match, actor.id);
}

/** Quiz du niveau dont la salle est ouverte ou qui a commencé : ils s'ajoutent aux parties en cours de l'élève. */
async function current(context: Context) {
  const base = await Promise.resolve(context.next()) as { games: LiveCurrentGame[] };
  const { actor } = context;
  if (actor.role !== 'learner') return base;
  const level = levelOf(actor);
  if (!level) return base;
  const known = new Set(base.games.map((game) => game.id));
  const extra: LiveCurrentGame[] = levelQuizzes(level).filter((quiz) => !known.has(quiz.id))
    .map((quiz) => ({ quiz, status: statusOf(quiz) }))
    .filter(({ status }) => status === 'open' || status === 'running')
    .map(({ quiz }) => {
      const game = materialize(quiz);
      return { id: quiz.id, title: quiz.title, levelCode: quiz.levelCode, scopeKind: 'level' as const, scopeName: `Niveau ${quiz.levelCode}`,
        status: game.status, code: null, joined: game.players.some((player) => player.id === actor.id), createdAt: iso(game.createdAt)!,
        host: 'linguaklar' as const, startsAt: iso(quiz.startsAt) };
    })
    .filter((game) => game.joined || game.status === 'lobby' || (games.get(game.id)?.index ?? 0) < (games.get(game.id)?.questions.length ?? 0) - 1);
  return { games: [...base.games, ...extra].slice(0, 10) };
}

export const routes: Route[] = [
  ['GET', /^\/notifications\/summary$/, async (context) => { await seedInvitation(context); return context.next(); }],
  ['GET', /^\/live\/games\/current$/, current],
  ['GET', /^\/live\/linguaklar$/, overview],
  ['GET', /^\/live\/linguaklar\/admin$/, admin],
  ['POST', /^\/live\/linguaklar\/admin$/, schedule],
  ['POST', /^\/live\/linguaklar\/admin\/preview$/, preview],
  ['POST', new RegExp(`^/live/linguaklar/admin/${UUID}/cancel$`), cancel],
  ['POST', new RegExp(`^/live/linguaklar/${UUID}/join$`), join],
  ['POST', new RegExp(`^/live/linguaklar/${UUID}/replay$`), replay],
  ['GET', new RegExp(`^/live/linguaklar/${UUID}/rankings$`), rankings],
  ['POST', /^\/live\/matches$/, launch],
  ['POST', /^\/live\/matches\/solo$/, solo],
  ['POST', new RegExp(`^/live/matches/${UUID}/decline$`), declineRoom],
  ['GET', new RegExp(`^/live/matches/${UUID}$`), readMatch],
  ['POST', new RegExp(`^/live/matches/${UUID}/wait$`), wait],
  ['POST', new RegExp(`^/live/matches/${UUID}/join$`), joinRoom],
  ['POST', new RegExp(`^/live/matches/${UUID}/leave$`), leave],
  ['POST', new RegExp(`^/live/matches/${UUID}/ghost$`), ghost],
  ['GET', new RegExp(`^/live/matches/${UUID}/invitation$`), invitation],
  // EVO-154 : parties en direct des jeux d'Apprentissage (mêmes salles, course par mock-live-race.ts).
  ['POST', /^\/learning\/live\/matches$/, launchLearning],
  ['GET', new RegExp(`^/learning/live/matches/${UUID}$`), (context) => readMatch(context, 'learning')],
  ['POST', new RegExp(`^/learning/live/matches/${UUID}/wait$`), (context) => wait(context, 'learning')],
  ['POST', new RegExp(`^/learning/live/matches/${UUID}/join$`), (context) => joinRoom(context, 'learning')],
  ['POST', new RegExp(`^/learning/live/matches/${UUID}/leave$`), (context) => leave(context, 'learning')],
  ['POST', new RegExp(`^/learning/live/matches/${UUID}/ghost$`), (context) => ghost(context, 'learning')],
  ['POST', new RegExp(`^/learning/live/matches/${UUID}/decline$`), (context) => declineRoom(context, 'learning')],
  ['GET', new RegExp(`^/learning/live/matches/${UUID}/invitation$`), (context) => invitation(context, 'learning')],
  ['GET', new RegExp(`^/learning/live/matches/${UUID}/race$`), race],
  ['POST', new RegExp(`^/learning/live/matches/${UUID}/progress$`), progress],
];
