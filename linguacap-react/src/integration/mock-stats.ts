/**
 * Simulateur · « Mes statistiques » (EVO-130), aux formes de stats.ts : `GET /tracking/stats[?learnerId=]`, comme
 * StatsResource côté Suivi (l'élève ; son professeur référent ou l'administration avec `learnerId` ; un tiers : 403).
 *
 * Données de démonstration stables par élève (six mois d'activité tirés de son identifiant), sauf pour Nora Lefèvre,
 * dont le parcours commence aujourd'hui (aucune activité : états vides de la page). Léa Durand a deux bilans corrigés
 * et un examen blanc telc A1.
 */
import type { Context, Route } from './mock-api';
import { IDS, targetLearner } from './mock-api';
import type { LearnerStats, StatsDay, StatsTotals } from './stats';

const parisDay = (date: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(date);
const addDays = (day: string, days: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** Générateur pseudo-aléatoire stable (graine : identifiant de l'élève). */
function random(seed: string) {
  let state = [...seed].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 2166136261);
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Six mois de jours d'activité : plus réguliers ces dernières semaines. */
function history(learnerId: string, today: string): StatsDay[] {
  if (learnerId === IDS.parcours) return [];
  const next = random(learnerId);
  const days: StatsDay[] = [];
  for (let back = 182; back >= 0; back--) {
    const date = addDays(today, -back);
    const chance = back < 14 ? 0.75 : back < 60 ? 0.55 : 0.4;
    if (next() > chance) continue;
    const minutes = 8 + Math.round(next() * 40);
    days.push({ date, minutes, sessions: next() > 0.35 ? 1 : 0, activities: 1 + Math.round(next() * 3) });
  }
  return days;
}

const empty = (): StatsTotals => ({ minutes: 0, sessions: 0, activities: 0, activeDays: 0 });
function sum(days: StatsDay[], from: string, to: string): StatsTotals {
  return days.filter((day) => day.date >= from && day.date < to).reduce((total, day) => ({
    minutes: total.minutes + day.minutes, sessions: total.sessions + day.sessions, activities: total.activities + day.activities,
    activeDays: total.activeDays + 1,
  }), empty());
}

function mondayOf(day: string) {
  const date = new Date(`${day}T12:00:00Z`);
  const shift = (date.getUTCDay() + 6) % 7;
  return addDays(day, -shift);
}

export function statsOf(learnerId: string, now = new Date()): LearnerStats {
  const today = parisDay(now);
  const log = history(learnerId, today);
  const tomorrow = addDays(today, 1);
  const days = Array.from({ length: 35 }, (_, index) => {
    const date = addDays(today, index - 34);
    const totals = sum(log, date, addDays(date, 1));
    return { date, minutes: totals.minutes, sessions: totals.sessions, activities: totals.activities };
  });
  const monday = mondayOf(today);
  const weeks = Array.from({ length: 12 }, (_, index) => {
    const weekStart = addDays(monday, (index - 11) * 7);
    const totals = sum(log, weekStart, addDays(weekStart, 7));
    return { weekStart, minutes: totals.minutes, sessions: totals.sessions, activities: totals.activities };
  });
  const [year, month] = today.split('-').map(Number);
  const months = Array.from({ length: 6 }, (_, index) => {
    const start = new Date(Date.UTC(year, month - 1 - (5 - index), 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const totals = sum(log, start.toISOString().slice(0, 10), end.toISOString().slice(0, 10));
    return { month: start.toISOString().slice(0, 7), minutes: totals.minutes, sessions: totals.sessions, activities: totals.activities };
  });
  const lea = learnerId === IDS.suivi;
  const at = (back: number) => `${addDays(today, -back)}T10:00:00Z`;
  return {
    learnerId, today, days, weeks, months,
    periods: {
      last7: sum(log, addDays(tomorrow, -7), tomorrow), previous7: sum(log, addDays(tomorrow, -14), addDays(tomorrow, -7)),
      last30: sum(log, addDays(tomorrow, -30), tomorrow), previous30: sum(log, addDays(tomorrow, -60), addDays(tomorrow, -30)),
    },
    totals: sum(log, '0000-01-01', '9999-12-31'),
    competences: lea ? [{ competence: 'ecoute', percent: 68 }, { competence: 'expression-ecrite', percent: 74 },
      { competence: 'expression-orale', percent: 61 }, { competence: 'lecture', percent: 82 }] : [],
    exams: lea ? [{ levelCode: 'A1', kind: 'midterm', percent: 72, decision: 'validated', gradedAt: at(40) },
      { levelCode: 'A1', kind: 'final', percent: 79, decision: 'validated', gradedAt: at(9) }] : [],
    mocks: lea ? [{ family: 'telc', levelCode: 'A1', percent: 74, passed: true, gradedAt: at(5),
      sections: [{ section: 'lesen', percent: 80 }, { section: 'hoeren', percent: 70 }, { section: 'schreiben', percent: 76 }, { section: 'sprechen', percent: 66 }] }] : [],
    syncedAt: new Date(now.getTime() - 4 * 60_000).toISOString(),
  };
}

export const routes: Route[] = [
  ['GET', /^\/tracking\/stats$/, ({ actor, query }: Context) => statsOf(targetLearner(actor, query).id)],
];
