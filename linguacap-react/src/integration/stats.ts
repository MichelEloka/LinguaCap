/*
 * Contrat JSON « Mes statistiques » (EVO-130, service Suivi). Records Java sérialisés tels quels, `null` explicite.
 *
 * GET /tracking/stats → `LearnerStats` (l'élève connecté) ; GET /tracking/stats?learnerId= (professeur référent ou
 * administration, lecture seule). Temps de travail (règle des indicateurs et du suiveur : pauses de plus de dix minutes
 * exclues), séances et activités terminées, comparaison avec la période précédente, examens du parcours et examens blancs.
 * Le reste de la page vient des routes existantes : série (/learning/streak), cartes (/learning/cards/summary), réussite
 * par type d'exercice (/learning/practice, /assessments/results), progression (/learning/path).
 */
import { requestApi } from './api';

export interface StatsTotals { minutes: number; sessions: number; activities: number; activeDays: number }
export interface StatsDay { date: string; minutes: number; sessions: number; activities: number }
export interface StatsWeek { weekStart: string; minutes: number; sessions: number; activities: number }
export interface StatsMonth { month: string; minutes: number; sessions: number; activities: number }
export interface StatsPeriods { last7: StatsTotals; previous7: StatsTotals; last30: StatsTotals; previous30: StatsTotals }
export interface StatsExam { levelCode: string; kind: 'midterm' | 'final'; percent: number; decision: string | null; gradedAt: string | null }
export type MockSection = 'lesen' | 'hoeren' | 'schreiben' | 'sprechen';
export interface StatsMock {
  family: string; levelCode: string; percent: number | null; passed: boolean | null; gradedAt: string | null;
  sections: { section: MockSection; percent: number }[];
}
export interface LearnerStats {
  learnerId: string;
  /** Jour de Paris. */
  today: string;
  days: StatsDay[];
  weeks: StatsWeek[];
  months: StatsMonth[];
  periods: StatsPeriods;
  totals: StatsTotals;
  /** Compétences du dernier examen corrigé (`lecture`, `ecoute`, `expression-ecrite`, `expression-orale`…). */
  competences: { competence: string; percent: number }[];
  exams: StatsExam[];
  /** Du plus récent au plus ancien. */
  mocks: StatsMock[];
  syncedAt: string | null;
}

/** Les quatre compétences de la page : lecture, écoute, écrit, oral. */
export type StatsSkill = 'lecture' | 'ecoute' | 'ecrit' | 'oral';
export const statsSkills: readonly StatsSkill[] = ['lecture', 'ecoute', 'ecrit', 'oral'];
export const statsSkillLabels: Record<StatsSkill, string> = {
  lecture: 'Compréhension écrite', ecoute: 'Compréhension orale', ecrit: 'Expression écrite', oral: 'Expression orale',
};
/** Compétence d'un examen du parcours, épreuve d'un examen blanc, type d'exercice : vers les quatre compétences. */
export const competenceSkill: Record<string, StatsSkill> = {
  lecture: 'lecture', ecoute: 'ecoute', 'expression-ecrite': 'ecrit', 'expression-orale': 'oral', ecrit: 'ecrit', oral: 'oral',
  lesen: 'lecture', hoeren: 'ecoute', schreiben: 'ecrit', sprechen: 'oral',
};

/** Évolution d'une valeur par rapport à la période précédente : pourcentage arrondi, null sans base de comparaison. */
export function trend(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}

// ——— Appels (chemins littéraux : le test de contrat les relit) ———

export const fetchLearnerStats = (token: string, learnerId?: string | null) =>
  requestApi<LearnerStats>(learnerId ? `/tracking/stats?learnerId=${encodeURIComponent(learnerId)}` : '/tracking/stats', token);
