/**
 * Série de jours du simulateur (EVO-066, contrat 1.20.0) : GET /learning/streak et POST /learning/streak/celebrations.
 *
 * - Calculée sur les séances du parcours simulé (jour prévu tenu si toutes ses séances sont faites avant minuit, jours sans
 *   séance neutres, aujourd'hui pas encore fait sans effet), comme StreakRules côté Apprentissage.
 * - Comptes de démonstration : séries fixées (Nora 4 jours et Léa 6 jours, palier 3 déjà fêté ; Yanis 23 jours ; Hugo à
 *   rallumer), pour montrer la carte sans fête à chaque ouverture.
 * - Essai des félicitations : `?serie=7` à l'ouverture d'un espace élève fixe sa série à 7 jours (palier à fêter).
 */
import type { Context, Route, UserRec } from './mock-api';
import { extensionState, forbidden, IDS, invalid, learnerById, state } from './mock-api';
import type { LearningStreak, StreakCelebration, StreakDay } from './streak';

const MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365];

interface Demo { current: number; best: number; today: 'kept' | 'pending' | 'rest'; celebrated: number[] }
interface StreakData {
  demo: Record<string, Demo>;
  /** Paliers fêtés : élève → premier jour de la série → paliers. */
  celebrated: Record<string, Record<string, number[]>>;
}

const seed = (): StreakData => ({
  demo: {
    [IDS.parcours]: { current: 4, best: 9, today: 'pending', celebrated: [3] },
    [IDS.suivi]: { current: 6, best: 12, today: 'pending', celebrated: [3] },
    [IDS.yanis]: { current: 23, best: 23, today: 'kept', celebrated: [3, 7, 14, 21] },
    [IDS.autonome]: { current: 0, best: 4, today: 'pending', celebrated: [] },
    [IDS.awa]: { current: 2, best: 9, today: 'rest', celebrated: [] },
  },
  celebrated: {},
});
const data = () => extensionState<StreakData>('streak', seed);

// Essai des félicitations : lu au chargement du simulateur (l'adresse change ensuite).
const requestedSerie = typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('serie')) : 0;
let serieApplied = false;

const pad = (value: number) => String(value).padStart(2, '0');
const isoOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
function shift(iso: string, days: number) {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  return isoOf(date);
}
const todayIso = () => isoOf(new Date());
const mondayOf = (iso: string) => shift(iso, -((new Date(`${iso}T12:00:00`).getDay() + 6) % 7));

export function nextMilestone(current: number) {
  return MILESTONES.find((value) => value > current) ?? (Math.floor(current / 100) + 1) * 100;
}
function reached(current: number) {
  const list = MILESTONES.filter((value) => value <= current);
  for (let value = 400; value <= current; value += 100) list.push(value);
  return list;
}

/** Jours prévus de l'élève : jour → séances prévues et faites à temps (avant la fin du jour). */
function plannedDays(learnerId: string) {
  const days = new Map<string, { planned: number; done: number }>();
  for (const path of state().paths.filter((item) => item.learnerId === learnerId)) {
    for (const session of path.liveSessions) {
      const tally = days.get(session.date) ?? { planned: 0, done: 0 };
      tally.planned += 1;
      if (session.completedAt && isoOf(new Date(session.completedAt)) <= session.date) tally.done += 1;
      days.set(session.date, tally);
    }
  }
  return days;
}

function statusOf(day: string, today: string, tally: { planned: number; done: number } | undefined): StreakDay['status'] {
  if (!tally) return 'rest';
  const kept = tally.done >= tally.planned;
  if (day > today) return kept ? 'kept' : 'planned';
  if (day === today) return kept ? 'kept' : 'pending';
  return kept ? 'kept' : 'missed';
}

function computed(learnerId: string) {
  const today = todayIso();
  const days = plannedDays(learnerId);
  const first = [...days.keys()].sort()[0];
  let current = 0;
  let startedOn: string | null = null;
  for (let day = days.get(today) && statusOf(today, today, days.get(today)) === 'kept' ? today : shift(today, -1);
    first && day >= first; day = shift(day, -1)) {
    const status = statusOf(day, today, days.get(day));
    if (status === 'missed') break;
    if (status === 'kept') { current += 1; startedOn = day; }
  }
  let best = current;
  let run = 0;
  for (let day = first ?? today; first && day <= today; day = shift(day, 1)) {
    const status = statusOf(day, today, days.get(day));
    if (status === 'kept') { run += 1; best = Math.max(best, run); } else if (status === 'missed') run = 0;
  }
  const monday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = shift(monday, index);
    const tally = days.get(date);
    return { date, status: statusOf(date, today, tally), planned: tally?.planned ?? 0, done: tally?.done ?? 0 };
  });
  const todayStatus: LearningStreak['today'] = week.find((day) => day.date === today)?.status === 'kept' ? 'kept' : days.has(today) ? 'pending' : 'rest';
  return { current, best, startedOn, today: todayStatus, week };
}

/** Série de démonstration : les jours passés de la semaine tenus (dans la limite de la série), aujourd'hui selon `today`. */
function demoStreak(demo: Demo) {
  const today = todayIso();
  const keptToday = demo.today === 'kept';
  const before = demo.current - (keptToday ? 1 : 0);
  const startedOn = demo.current ? shift(today, -before) : null;
  const monday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = shift(monday, index);
    const weekend = index >= 5;
    let status: StreakDay['status'];
    if (date === today) status = demo.today;
    else if (date > today) status = weekend ? 'rest' : 'planned';
    else if (startedOn && date >= startedOn) status = 'kept';
    else status = weekend ? 'rest' : 'missed';
    const planned = status === 'rest' ? 0 : 1;
    return { date, status, planned, done: status === 'kept' ? 1 : 0 };
  });
  return { current: demo.current, best: Math.max(demo.best, demo.current), startedOn, today: demo.today, week };
}

/** Série d'un élève ; `self` : l'élève lui-même (palier à fêter). */
export function streakOf(learnerId: string, self: boolean): LearningStreak {
  const store = data();
  const demo = store.demo[learnerId];
  const base = demo ? demoStreak(demo) : computed(learnerId);
  let celebrate: StreakCelebration | null = null;
  if (self && base.startedOn) {
    // Comme StreakRules : le plus haut palier atteint, sauf si un palier au moins aussi haut a déjà été fêté.
    const done = [...(demo?.celebrated ?? []), ...(store.celebrated[learnerId]?.[base.startedOn] ?? [])];
    const milestone = reached(base.current).at(-1);
    if (milestone && !done.some((value) => value >= milestone)) celebrate = { milestone, startedOn: base.startedOn };
  }
  return { ...base, nextMilestone: nextMilestone(base.current), celebrate };
}

/** Pour la synthèse du suiveur. */
export function streakSummary(learnerId: string) {
  const { current, best } = streakOf(learnerId, false);
  return { current, best };
}

const staffRoles = new Set(['teacher', 'admin', 'team', 'reviewer']);
function target(actor: UserRec, query: URLSearchParams): { learner: UserRec; self: boolean } {
  const requested = query.get('learnerId');
  if (actor.role === 'learner') {
    if (requested && requested !== actor.id) throw forbidden('Vous ne pouvez lire que votre série.');
    return { learner: actor, self: true };
  }
  if (!staffRoles.has(actor.role) || !requested) throw forbidden('Lecture réservée à l’élève et à son équipe.');
  const learner = learnerById(requested);
  if (actor.role === 'teacher' && learner.teacherId !== actor.id && learner.reviewerId !== actor.id) throw forbidden('Élève non suivi.');
  return { learner, self: false };
}

export const routes: Route[] = [
  ['GET', /^\/learning\/streak$/, ({ actor, query }: Context) => {
    const { learner, self } = target(actor, query);
    if (self && requestedSerie > 0 && !serieApplied) {
      serieApplied = true;
      const previous = data().demo[learner.id];
      data().demo[learner.id] = { current: requestedSerie, best: Math.max(previous?.best ?? 0, requestedSerie), today: 'kept', celebrated: [] };
    }
    return streakOf(learner.id, self);
  }],
  ['POST', /^\/learning\/streak\/celebrations$/, ({ actor, body }: Context) => {
    if (actor.role !== 'learner') throw forbidden('Seul l’élève fête sa série.');
    const milestone = Number(body.milestone);
    const startedOn = typeof body.startedOn === 'string' ? body.startedOn : '';
    if (!Number.isInteger(milestone) || milestone < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(startedOn) || startedOn > todayIso()) {
      throw invalid('Palier ou date de début invalide.');
    }
    const store = data();
    const byRun = (store.celebrated[actor.id] ??= {});
    const list = (byRun[startedOn] ??= []);
    if (!list.includes(milestone)) list.push(milestone);
    return { status: 204, body: null };
  }],
];
