/**
 * Série de jours (EVO-066, contrat 1.20.0) : jours prévus tenus d'affilée par l'élève (heure de Paris).
 *
 * - Un jour prévu porte au moins une séance ; il est tenu quand toutes ses séances sont faites avant minuit (en avance
 *   compte). Un jour sans séance est un jour de repos : il ne casse pas la série. Aujourd'hui, pas encore fait, ne la
 *   casse pas non plus.
 * - Paliers fêtés : 3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365, puis chaque centaine. `celebrate` donne le
 *   palier atteint pas encore fêté pour la série en cours (élève seulement) ; POST /learning/streak/celebrations le
 *   marque fêté (une fois par série et par palier, sur tous les appareils).
 */
import { requestApi } from './api';

export type StreakDayStatus = 'kept' | 'missed' | 'pending' | 'planned' | 'rest';

export interface StreakDay { date: string; status: StreakDayStatus; planned: number; done: number }
export interface StreakCelebration { milestone: number; startedOn: string }
export interface LearningStreak {
  current: number;
  best: number;
  startedOn: string | null;
  today: 'kept' | 'pending' | 'rest';
  /** Lundi à dimanche de la semaine en cours. */
  week: StreakDay[];
  nextMilestone: number;
  celebrate: StreakCelebration | null;
}

export const streakMilestones = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365] as const;

/** Série de l'élève connecté, ou d'un élève suivi (`learnerId`, personnel : jamais de fête). */
export function readStreak(token: string, learnerId?: string): Promise<LearningStreak> {
  const query = learnerId ? `?learnerId=${encodeURIComponent(learnerId)}` : '';
  return requestApi<LearningStreak>(`/learning/streak${query}`, token);
}

/** Palier fêté : il ne reviendra plus pour cette série. */
export function acknowledgeCelebration(token: string, celebration: StreakCelebration): Promise<void> {
  return requestApi<void>('/learning/streak/celebrations', token, { method: 'POST', body: celebration });
}

/** « 1 jour », « 5 jours ». */
export const streakDays = (count: number) => `${count} jour${count > 1 ? 's' : ''}`;

/** Message de félicitations d'un palier. */
export function celebrationText(milestone: number): { title: string; body: string } {
  if (milestone >= 365) return { title: `${milestone} jours d’affilée !`, body: 'Une année entière de régularité. C’est exceptionnel : bravo !' };
  if (milestone >= 100) return { title: `${milestone} jours d’affilée !`, body: 'Une régularité remarquable. Votre allemand vous dit merci.' };
  if (milestone >= 30) return { title: `${milestone} jours d’affilée !`, body: 'Un mois de séances tenues : l’habitude est installée.' };
  if (milestone >= 14) return { title: `${milestone} jours d’affilée !`, body: 'Deux semaines sans manquer une séance prévue. Continuez !' };
  if (milestone >= 7) return { title: 'Une semaine d’affilée !', body: 'Sept jours prévus, sept jours tenus. Superbe régularité.' };
  return { title: `${milestone} jours d’affilée !`, body: 'Belle série qui commence : chaque séance tenue la prolonge.' };
}

/** Intensité de la flamme : 0 (éteinte), 1 (petite), 2 (vive), 3 (grande). */
export function flameLevel(current: number): 0 | 1 | 2 | 3 {
  if (current <= 0) return 0;
  if (current < 7) return 1;
  if (current < 30) return 2;
  return 3;
}
