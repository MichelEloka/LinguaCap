/**
 * Profil d'un camarade (EVO-151), aux formes de contracts/openapi.json (schémas `ClassmateProfile`, `ClassmateDuel`) :
 * `GET /classmates/{learnerId}`, servi par Suivi aux élèves, pour soi ou un camarade d'école ou de classe.
 *
 * Un camarade retiré du classement (Mon profil) ne montre que son nom, sa photo, ce que les deux élèves ont en commun et
 * le bilan des défis entre eux : ni niveau, ni points, ni rang, ni série, ni scores.
 */
import { requestApi } from './api';
import type { GameId } from './games';

export type DuelOutcome = 'won' | 'lost' | 'even' | 'played' | 'pending' | 'declined' | 'expired' | 'cancelled';
export interface ClassmateDuel {
  id: string; game: GameId; direction: 'sent' | 'received'; outcome: DuelOutcome; myScore: number | null; theirScore: number | null;
  targetScore: number | null; createdAt: string; dueAt: string;
}
export interface ClassmateRank { scope: 'school' | 'class'; id: string; name: string; level: string | null; rank: number; total: number }
export interface ClassmateGameBest { game: GameId; best: number | null; mine: number | null }
export interface ClassmateChallenges { total: number; won: number; lost: number; even: number; played: number; open: number; recent: ClassmateDuel[] }
export interface ClassmateProfile {
  learnerId: string; name: string; photoUrl: string | null; me: boolean; hidden: boolean;
  school: { id: string; name: string } | null;
  classes: { id: string; name: string; levelCode: string | null }[];
  level: { currentLevel: string | null; targetLevel: string | null; progressPercent: number | null; sessionsDone: number; sessionsPlanned: number } | null;
  week: { points: number; start: string } | null;
  ranks: ClassmateRank[];
  streak: { current: number; best: number } | null;
  games: ClassmateGameBest[];
  challenges: ClassmateChallenges | null;
  canMessage: boolean; canChallenge: boolean;
}

export const fetchClassmate = (token: string, learnerId: string) =>
  requestApi<ClassmateProfile>(`/classmates/${encodeURIComponent(learnerId)}`, token);

/** Adresse du profil d'un camarade dans l'espace élève. */
export const classmateHref = (learnerId: string) => `/espace/camarades/${encodeURIComponent(learnerId)}`;

/** Conversation avec un camarade (messages entre élèves, onglet « Personnes »). */
export const classmateMessageHref = (learnerId: string) => `/espace/messages?onglet=personnes&eleve=${encodeURIComponent(learnerId)}`;

export const duelOutcomeLabels: Record<DuelOutcome, string> = {
  won: 'Gagné', lost: 'Perdu', even: 'Égalité', played: 'Relevé', pending: 'En cours', declined: 'Refusé', expired: 'Pas joué à temps',
  cancelled: 'Annulé',
};
