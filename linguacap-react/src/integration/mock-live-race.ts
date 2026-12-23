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
 *   nulle (« temps écoulé »).
 * Délais divisés par `localStorage['linguacap-live-speed']` (tests : 10), comme les salles.
 */
import { newId } from './mock-api';
import { abandonLiveRound, insertLiveRound, liveProgress, liveRound, type LiveItem } from './mock-games';
import { speed } from './mock-live-quiz';
import { isSortGame, type GameAnswer, type RoundGameId } from './games';
import type { LiveRace, LiveRaceRunner, RunnerState } from './live-race';
import type { MatchKind, MatchOpponent } from './live-linguaklar';

const COUNTDOWN = 5000;
const timedGame = (game: RoundGameId) => game === 'speed' || game === 'articles';
/** Durée de la course : 60 s pour un jeu chronométré, 5 minutes sinon (comme LiveRaceRules.limit). */
export const raceSeconds = (game: RoundGameId) => (timedGame(game) ? 60 : 300);
/** Éléments à jouer (null pour un jeu chronométré, paires pour Paires cachées). */
const totalOf = (game: RoundGameId, items: number) => (timedGame(game) ? null : game === 'memory' ? Math.floor(items / 2) : items);

interface Step { at: number; answered: number; correct: number; score: number; streak: number; last: boolean }
interface RunnerRec {
  seatId: string; runnerId: string; name: string; ghost: boolean; fake: boolean; roundId: string | null; answers: GameAnswer[];
  plan: Step[]; planEnd: number; leftAt: number | null;
}
interface RaceRec { id: string; game: RoundGameId; startsAt: number; items: LiveItem[]; runners: RunnerRec[] }
const races = new Map<string, RaceRec>();

/** Salle vue par la course (forme réduite de MatchRec de mock-live-linguaklar.ts). */
export interface RaceRoom {
  id: string; game: RoundGameId; kind: MatchKind; levelCode: string; ghost: boolean; items: LiveItem[];
  seats: { id: string; name: string; fake: boolean; leftAt: number | null }[];
}

/** Plan d'un joueur fictif : une réponse toutes les 2 à 4 s, juste à 75 % environ ; Paires cachées : quelques coups manqués ;
 * jeux de classement (EVO-158) : un peu plus lent (la règle se lit après chaque réponse), −5 par erreur au Genre avancé. */
function planOf(game: RoundGameId, items: number, startsAt: number, index: number): { plan: Step[]; end: number } {
  let seed = (startsAt + index * 7919) % 2147483647;
  const next = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const scale = 1 / speed();
  const limit = raceSeconds(game) * 1000;
  const goal = timedGame(game) ? Number.POSITIVE_INFINITY : totalOf(game, items) ?? items;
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

/** Départ de la course : manches des élèves réels (début après 5 s), plans des joueurs fictifs ; renvoie le départ. */
export function startRace(room: RaceRoom): number {
  const startsAt = Date.now() + COUNTDOWN / speed();
  const runners = room.seats.filter((seat) => seat.leftAt === null).map((seat, index): RunnerRec => {
    const fake = seat.fake;
    const { plan, end } = fake ? planOf(room.game, room.items.length, startsAt, index) : { plan: [], end: 0 };
    return { seatId: seat.id, runnerId: newId(), name: seat.name, ghost: false, fake, answers: [], plan, planEnd: end, leftAt: null,
      roundId: fake ? null : insertLiveRound(seat.id, room.game, room.items, startsAt, room.id) };
  });
  if (room.ghost) {
    const { plan, end } = planOf(room.game, room.items.length, startsAt, 99);
    runners.push({ seatId: newId(), runnerId: newId(), name: `Un joueur du niveau ${room.levelCode}`, ghost: true, fake: true, answers: [], plan,
      planEnd: end, leftAt: null, roundId: null });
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
  const total = totalOf(game, room.items.length);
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
  const ranked = [...runners].sort((a, b) => order[a.state] - order[b.state] || b.score - a.score
    || (a.durationMs ?? Number.MAX_SAFE_INTEGER) - (b.durationMs ?? Number.MAX_SAFE_INTEGER)).map((runner, index) => ({ ...runner, rank: index + 1 }));
  const over = expired || !ranked.some((runner) => runner.state === 'playing');
  const status = time < race.startsAt ? 'countdown' : over ? 'over' : 'playing';
  const round = mine as ReturnType<typeof liveRound>;
  return {
    id: room.id, game, kind: room.kind, levelCode: room.levelCode, status, startsAt: new Date(race.startsAt).toISOString(),
    endsAt: new Date(race.startsAt + limit).toISOString(), serverTime: new Date(time).toISOString(), total, raceSeconds: raceSeconds(game),
    round: round?.view ?? null, result: round?.status === 'finished' ? round.result : null, runners: ranked, over, opponent,
    againstRecordedRun: room.ghost,
  };
}
