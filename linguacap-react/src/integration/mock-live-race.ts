/**
 * Simulateur · course d'une partie en direct d'un jeu d'Apprentissage (EVO-154), aux formes de live-race.ts et aux règles
 * de LiveRaceRules / LiveRaceResource. Les salles (attente, invitations, défi en direct, parcours enregistré) sont celles
 * de mock-live-linguaklar.ts ; ce module joue la course qui suit :
 *
 * - au départ, chaque élève réel de la salle reçoit sa manche dans le simulateur des jeux (mock-games.ts), avec les mêmes
 *   éléments et le même début (après le compte à rebours de 5 s) : la fin passe par la fin de manche habituelle ;
 * - les élèves fictifs (et le parcours enregistré) avancent selon un plan tiré pour la salle : une réponse toutes les 2 à
 *   4 s, juste trois fois sur quatre environ, série et dernière réponse comprises ;
 * - la course est finie quand plus personne ne joue, ou à l'échéance (limite + 15 s) : une manche encore ouverte devient
 *   nulle (« temps écoulé ») ;
 * - Stadt, Land, Fluss (EVO-159) : points cachés pendant la course, puis barème classique entre les joueurs qui ont
 *   terminé (20 seul à trouver, 10 mot différent, 5 mot partagé ; seul : 10 par mot), grille de fin comprise ;
 * - jeux de lettres (EVO-160) : Moisson de mots en 120 s (mots trouvés sur les mots possibles), Mot-fleuve et Lettres
 *   mêlées en 5 minutes au plus (tirages ou mots clos).
 * Délais divisés par `localStorage['linguacap-live-speed']` (tests : 10), comme les salles.
 */
import { newId } from './mock-api';
import {
  abandonLiveRound, harvestPoints, insertLiveRound, liveCategoryWords, liveColumnWords, liveLetterLengths, liveLetterTotal, liveProgress, liveRound,
  liveTableCells, longestPoints, type LiveItem,
} from './mock-games';
import { speed } from './mock-live-quiz';
import { isLetterGame, isSortGame, isTableGame, type GameAnswer, type RoundGameId } from './games';
import type { LiveGrid, LiveGridMark, LiveRace, LiveRaceRunner, RunnerState } from './live-race';
import type { MatchKind, MatchOpponent } from './live-linguaklar';

const COUNTDOWN = 5000;
const timedGame = (game: RoundGameId) => game === 'speed' || game === 'articles';
/**
 * Durée de la course : 60 s pour un jeu chronométré, 120 s pour Stadt, Land, Fluss et Moisson de mots (EVO-160),
 * 5 minutes sinon (LiveRaceRules.limit).
 */
export const raceSeconds = (game: RoundGameId) => (timedGame(game) ? 60 : game === 'categories' || game === 'letters' ? 120 : 300);
/**
 * Éléments à jouer (null pour un jeu chronométré, paires pour Paires cachées, cases à remplir pour un tableau, mots
 * possibles pour Moisson de mots).
 */
const totalOf = (game: RoundGameId, items: LiveItem[]) => (timedGame(game) ? null : game === 'memory' ? Math.floor(items.length / 2)
  : isTableGame(game) ? items.reduce((sum, item) => sum + liveTableCells(item), 0) : isLetterGame(game) ? liveLetterTotal(game, items) : items.length);

interface Step { at: number; answered: number; correct: number; score: number; streak: number; last: boolean }
interface RunnerRec {
  seatId: string; runnerId: string; name: string; ghost: boolean; fake: boolean; roundId: string | null; answers: GameAnswer[];
  plan: Step[]; planEnd: number; leftAt: number | null;
  /** Stadt, Land, Fluss : mots du cours trouvés par un joueur fictif, colonne par colonne. */
  found?: Map<string, string>;
}
interface RaceRec { id: string; game: RoundGameId; startsAt: number; items: LiveItem[]; runners: RunnerRec[] }
const races = new Map<string, RaceRec>();

/** Salle vue par la course (forme réduite de MatchRec de mock-live-linguaklar.ts). */
export interface RaceRoom {
  id: string; game: RoundGameId; kind: MatchKind; levelCode: string; ghost: boolean; items: LiveItem[];
  seats: { id: string; name: string; fake: boolean; leftAt: number | null }[];
}

/** Plan d'un joueur fictif : une réponse toutes les 2 à 4 s, juste à 75 % environ ; Paires cachées : quelques coups manqués ;
 * jeux de classement (EVO-158) : un peu plus lent (la règle se lit après chaque réponse), −5 par erreur au Genre avancé ;
 * jeux de grille (EVO-159) : une colonne toutes les 8 à 18 s (un mot du cours sept fois sur dix), un tableau en 25 à 50 s. */
function planOf(game: RoundGameId, items: LiveItem[], startsAt: number, index: number): { plan: Step[]; end: number; found?: Map<string, string> } {
  let seed = (startsAt + index * 7919) % 2147483647;
  const next = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const scale = 1 / speed();
  const limit = raceSeconds(game) * 1000;
  if (game === 'categories' || isTableGame(game)) return gridPlan(game, items, next, scale, limit);
  if (isLetterGame(game)) return letterPlan(game, items, next, scale, limit);
  const goal = timedGame(game) ? Number.POSITIVE_INFINITY : totalOf(game, items) ?? items.length;
  const plan: Step[] = [];
  let at = 0;
  let answered = 0;
  let correct = 0;
  let score = 0;
  let streak = 0;
  let misses = 0;
  while (answered < goal) {
    at += (2000 + next() * 2000) * (game === 'sentence' ? 3 : game === 'memory' || isSortGame(game) ? 1.6 : 1);
    if (at > limit) break;
    const right = game === 'memory' ? true : next() < .75;
    if (game === 'memory' && next() < .35) misses++;
    answered++;
    if (right) correct++;
    streak = right ? streak + 1 : 0;
    score = game === 'memory' ? Math.max(0, 100 * correct - 10 * misses - Math.floor(at / 2000))
      : game === 'sentence' ? score + (right ? 20 : 0)
        : isSortGame(game) ? Math.max(0, 10 * correct + (game === 'genders' ? -5 : 0) * (answered - correct))
        : timedGame(game) ? Math.max(0, score + (right ? 10 : -5)) : score + (right ? 10 : 0);
    plan.push({ at: at * scale, answered, correct, score, streak, last: right });
  }
  return { plan, end: (timedGame(game) ? limit : at) * scale };
}

/** Plan d'un joueur fictif d'un jeu de grille : colonnes remplies (points cachés) ou tableaux corrigés case par case. */
function gridPlan(game: RoundGameId, items: LiveItem[], next: () => number, scale: number, limit: number) {
  const plan: Step[] = [];
  const found = new Map<string, string>();
  let at = 0;
  let answered = 0;
  let correct = 0;
  let streak = 0;
  for (const item of items) {
    at += game === 'categories' ? 8000 + next() * 10_000 : 25_000 + next() * 25_000;
    if (at > limit) break;
    if (game === 'categories') {
      const words = liveColumnWords(item);
      if (words.length && next() < .7) found.set(item.id, words[Math.floor(next() * Math.min(words.length, 4))]);
      answered++;
      plan.push({ at: at * scale, answered, correct: 0, score: 0, streak: 0, last: false });
      continue;
    }
    const cells = liveTableCells(item);
    const right = Math.max(0, cells - Math.floor(next() * 3));
    answered += cells;
    correct += right;
    streak = right === cells ? streak + 1 : 0;
    plan.push({ at: at * scale, answered, correct, score: 10 * correct, streak, last: right === cells });
  }
  return { plan, end: Math.min(at, limit) * scale, found };
}

/**
 * Plan d'un joueur fictif d'un jeu de lettres (EVO-160) : Moisson — un mot toutes les 5 à 10 s, les plus courts d'abord,
 * jusqu'à quatre sur dix des mots possibles ; Mot-fleuve — un tirage en 12 à 30 s, un mot du lexique sept fois sur dix ;
 * Lettres mêlées — un mot en 6 à 15 s, trouvé trois fois sur quatre (parfois au second essai).
 */
function letterPlan(game: RoundGameId, items: LiveItem[], next: () => number, scale: number, limit: number) {
  const plan: Step[] = [];
  let at = 0;
  let answered = 0;
  let correct = 0;
  let score = 0;
  let streak = 0;
  if (game === 'letters') {
    const lengths = items.flatMap(liveLetterLengths).sort((a, b) => a - b);
    const goal = Math.max(1, Math.round(lengths.length * (0.25 + next() * 0.15)));
    for (const length of lengths.slice(0, goal)) {
      at += 5000 + next() * 5000;
      if (at > limit) break;
      answered++;
      correct++;
      score += harvestPoints(length);
      plan.push({ at: at * scale, answered, correct, score, streak: 0, last: true });
    }
    return { plan, end: Math.min(limit, at + 4000) * scale };
  }
  for (const item of items) {
    at += game === 'longest' ? 12_000 + next() * 18_000 : 6000 + next() * 9000;
    if (at > limit) break;
    const lengths = liveLetterLengths(item).sort((a, b) => b - a);
    const right = next() < (game === 'longest' ? 0.7 : 0.75) && lengths.length > 0;
    answered++;
    if (right) {
      correct++;
      score += game === 'longest' ? longestPoints(lengths[Math.min(lengths.length - 1, Math.floor(next() * 3))], lengths[0]) : next() < 0.8 ? 20 : 10;
    }
    streak = right ? streak + 1 : 0;
    plan.push({ at: at * scale, answered, correct, score, streak, last: right });
  }
  return { plan, end: Math.min(at, limit) * scale };
}

/**
 * Barème classique de Stadt, Land, Fluss (StadtLandFluss.classic) entre les joueurs qui ont terminé : 20 points seul à
 * trouver un mot dans la colonne, 10 pour un mot que personne d'autre n'a donné, 5 pour un mot partagé ; seul : 10 par mot.
 */
function classic(items: LiveItem[], found: Map<string, Map<string, string>>): Map<string, LiveGridMark[]> {
  const alone = found.size < 2;
  const key = (text: string) => text.replace(/^(der|die|das) /, '').toLocaleLowerCase('de');
  const marks = new Map<string, LiveGridMark[]>([...found.keys()].map((id) => [id, []]));
  for (const item of items) {
    const words = [...found.values()].map((list) => list.get(item.id)).filter((word): word is string => Boolean(word));
    for (const [id, list] of found) {
      const word = list.get(item.id) ?? null;
      const uses = word ? words.filter((other) => key(other) === key(word)).length : 0;
      const mark: LiveGridMark = !word ? { itemId: item.id, word: null, points: 0, reason: 'none' }
        : alone ? { itemId: item.id, word, points: 10, reason: 'solo' }
          : words.length === 1 ? { itemId: item.id, word, points: 20, reason: 'alone' }
            : uses > 1 ? { itemId: item.id, word, points: 5, reason: 'shared' } : { itemId: item.id, word, points: 10, reason: 'unique' };
      marks.get(id)?.push(mark);
    }
  }
  return marks;
}

/** Départ de la course : manches des élèves réels (début après 5 s), plans des joueurs fictifs ; renvoie le départ. */
export function startRace(room: RaceRoom): number {
  const startsAt = Date.now() + COUNTDOWN / speed();
  const runners = room.seats.filter((seat) => seat.leftAt === null).map((seat, index): RunnerRec => {
    const fake = seat.fake;
    const { plan, end, found } = fake ? planOf(room.game, room.items, startsAt, index) : { plan: [], end: 0, found: undefined };
    return { seatId: seat.id, runnerId: newId(), name: seat.name, ghost: false, fake, answers: [], plan, planEnd: end, leftAt: null, found,
      roundId: fake ? null : insertLiveRound(seat.id, room.game, room.items, startsAt, room.id) };
  });
  if (room.ghost) {
    const { plan, end, found } = planOf(room.game, room.items, startsAt, 99);
    runners.push({ seatId: newId(), runnerId: newId(), name: `Un joueur du niveau ${room.levelCode}`, ghost: true, fake: true, answers: [], plan,
      planEnd: end, leftAt: null, roundId: null, found });
  }
  races.set(room.id, { id: room.id, game: room.game, startsAt, items: room.items, runners });
  return startsAt;
}

/** Mes réponses au fil du jeu (comme POST …/progress) : gardées pour l'avancement, la fin passe par la manche. */
export function raceProgress(matchId: string, viewerId: string, answers: unknown) {
  const runner = races.get(matchId)?.runners.find((item) => item.seatId === viewerId && !item.fake);
  if (runner && Array.isArray(answers)) runner.answers = (answers as GameAnswer[]).slice(0, 400);
}

/** Départ d'un joueur pendant la course : sa manche est abandonnée, les autres continuent. */
export function raceLeave(matchId: string, viewerId: string) {
  const runner = races.get(matchId)?.runners.find((item) => item.seatId === viewerId && !item.fake);
  if (!runner || runner.leftAt !== null) return;
  runner.leftAt = Date.now();
  if (runner.roundId) abandonLiveRound(runner.roundId);
}

/** Joueur de la course (élève réel) : faux pour un compte qui n'y joue pas. */
export const inRace = (matchId: string, viewerId: string) => Boolean(races.get(matchId)?.runners.some((item) => item.seatId === viewerId && !item.fake));

const order: Record<RunnerState, number> = { finished: 0, playing: 1, timeout: 2, left: 3 };

/** Course vue par un joueur (comme LiveRaceResource.raceView). */
export function raceView(room: RaceRoom & { status: string }, viewerId: string, opponent: MatchOpponent | null): LiveRace {
  const race = races.get(room.id);
  const time = Date.now();
  const game = room.game;
  const total = totalOf(game, room.items);
  const limit = raceSeconds(game) * 1000;
  if (!race) {
    return { id: room.id, game, kind: room.kind, levelCode: room.levelCode, status: room.status as LiveRace['status'], startsAt: null, endsAt: null,
      serverTime: new Date(time).toISOString(), total, raceSeconds: raceSeconds(game), round: null, result: null, runners: [], over: false,
      opponent, againstRecordedRun: room.ghost };
  }
  const elapsed = Math.max(0, time - race.startsAt);
  const expired = time >= race.startsAt + limit + 15_000;
  let mine: ReturnType<typeof liveRound> = null;
  const runners: Omit<LiveRaceRunner, 'rank'>[] = race.runners.map((runner) => {
    const base = { id: runner.runnerId, name: runner.name, me: runner.seatId === viewerId && !runner.fake, ghost: runner.ghost, total };
    if (runner.fake) {
      const scaledLimit = limit / speed();
      const step = [...runner.plan].reverse().find((item) => item.at <= elapsed) ?? null;
      const done = elapsed >= runner.planEnd || elapsed >= scaledLimit;
      return { ...base, state: done ? 'finished' as const : 'playing' as const, answered: step?.answered ?? 0, correct: step?.correct ?? 0,
        score: step?.score ?? 0, streak: step?.streak ?? 0, last: step?.last ?? null,
        durationMs: done ? Math.round(Math.min(runner.planEnd, scaledLimit) * speed()) : null };
    }
    const round = runner.roundId ? liveRound(runner.roundId) : null;
    if (base.me) mine = round;
    if (round?.status === 'finished' && round.result) {
      const kept = liveProgress(runner.roundId as string, runner.answers, round.result.durationMs);
      return { ...base, state: 'finished' as const, answered: total ?? round.result.total, correct: round.result.correct, score: round.result.score,
        streak: kept.streak, last: kept.last, durationMs: round.result.durationMs };
    }
    const progress = liveProgress(runner.roundId as string, runner.answers, elapsed);
    const state: RunnerState = round?.status === 'abandoned' || runner.leftAt !== null ? 'left' : round?.status === 'void' || expired ? 'timeout' : 'playing';
    return { ...base, state, ...progress, durationMs: null };
  });
  const over = expired || !runners.some((runner) => runner.state === 'playing');
  // EVO-159 : Stadt, Land, Fluss : points cachés pendant la course ; à la fin, barème classique entre les joueurs qui ont
  // terminé (le parcours enregistré garde son barème : il n'existe que face à un seul élève).
  let grid: LiveGrid | null = null;
  if (game === 'categories' && time >= race.startsAt) {
    if (!over) {
      runners.forEach((runner) => Object.assign(runner, { correct: 0, score: 0, streak: 0, last: null }));
    } else {
      const found = new Map<string, Map<string, string>>();
      race.runners.forEach((runner, at) => {
        if (runners[at].state !== 'finished') return;
        found.set(runner.runnerId, runner.fake ? runner.found ?? new Map() : liveCategoryWords(runner.roundId as string));
      });
      const marks = classic(race.items, found);
      const scored = marks.size >= 2 && !room.ghost;
      const rows: LiveGrid['runners'] = [];
      runners.forEach((runner, at) => {
        const list = scored ? marks.get(race.runners[at].runnerId) : classic(race.items, new Map([[race.runners[at].runnerId,
          found.get(race.runners[at].runnerId) ?? new Map()]])).get(race.runners[at].runnerId);
        if (!list || !found.has(race.runners[at].runnerId)) return;
        const points = list.reduce((sum, mark) => sum + mark.points, 0);
        Object.assign(runner, { correct: list.filter((mark) => mark.word).length, score: points, streak: 0, last: null });
        rows.push({ id: runner.id, name: runner.name, me: runner.me, score: points, cells: list });
      });
      grid = { letter: race.items[0]?.context ?? null, classic: scored,
        columns: race.items.map((item) => ({ id: item.id, label: item.word ?? '', translation: item.translation, translationEn: item.translationEn })),
        runners: rows };
    }
  }
  const ranked = [...runners].sort((a, b) => order[a.state] - order[b.state] || b.score - a.score
    || (a.durationMs ?? Number.MAX_SAFE_INTEGER) - (b.durationMs ?? Number.MAX_SAFE_INTEGER)).map((runner, index) => ({ ...runner, rank: index + 1 }));
  if (grid) {
    const rows = grid.runners;
    grid.runners = ranked.flatMap((runner) => rows.filter((row) => row.id === runner.id));
  }
  const status = time < race.startsAt ? 'countdown' : over ? 'over' : 'playing';
  const round = mine as ReturnType<typeof liveRound>;
  return {
    id: room.id, game, kind: room.kind, levelCode: room.levelCode, status, startsAt: new Date(race.startsAt).toISOString(),
    endsAt: new Date(race.startsAt + limit).toISOString(), serverTime: new Date(time).toISOString(), total, raceSeconds: raceSeconds(game),
    round: round?.view ?? null, result: round?.status === 'finished' ? round.result : null, runners: ranked, over, opponent,
    againstRecordedRun: room.ghost, ...(grid ? { grid } : {}),
  };
}
