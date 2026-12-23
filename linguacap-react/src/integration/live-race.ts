/**
 * Parties en direct des jeux d'Apprentissage (EVO-154), aux formes de contracts/openapi.json (schémas
 * `LearningLiveMatch*`, `LiveRace*`) : mêmes salles que le quiz (partie rapide de 2 à 4 élèves du même niveau, défi en
 * direct d'un camarade, invitations progressives, parcours enregistré après 2 minutes), puis une course : chacun joue sa
 * manche, avec les mêmes éléments (tirage commun du lexique du niveau, même graine) et le même départ après 5 s de compte
 * à rebours ; l'avancement des autres se lit en direct ; la fin passe par la fin de manche habituelle (score recalculé par
 * le serveur, records). Le quiz garde ses routes (`/live/matches`) : `matchCalls(jeu)` choisit les bonnes.
 *
 * Routes : POST /learning/live/matches { clientId, game, opponentId? } ; GET …/{id} ; POST …/{id}/wait, /join, /leave,
 * /ghost, /decline ; GET …/{id}/invitation ; GET …/{id}/race ; POST …/{id}/progress { answers }.
 */
import { requestApi } from './api';
import type { GameAnswer, GameResult, GameRound, RoundGameId } from './games';
import { gameLabels } from './games';
import {
  declineMatch, joinMatch, launchMatch, leaveMatch, matchInvitation, playRecordedRun, startSoloQuiz, waitMatch,
  type LiveMatch, type LiveMatchInvitation, type MatchKind, type MatchOpponent, type MatchStatus, type QuizLength,
} from './live-linguaklar';

/**
 * Jeux jouables en direct : le quiz et les jeux à manche, jeux de classement (EVO-158) et de grille (EVO-159) compris (pas
 * le mot mystère du jour).
 */
export type LiveGame = 'quiz' | RoundGameId;
export const liveGames: readonly LiveGame[] = ['quiz', 'memory', 'articles', 'sentence', 'match', 'typing', 'listening', 'speed',
  'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension', 'letters', 'longest', 'anagrams'];
export const isLiveGame = (value: string | null | undefined): value is LiveGame => liveGames.includes(value as LiveGame);
/** Jeu d'une adresse (`?jeu=`) : le quiz par défaut. */
export const liveGameOf = (value: string | null | undefined): LiveGame => (isLiveGame(value) ? value : 'quiz');
export const liveGameName = (game: LiveGame) => (game === 'quiz' ? 'Quiz' : gameLabels[game].label);

/**
 * Le mot mystère du jour ne se joue pas en direct : c'est le même mot pour toute l'école, une partie par jour (une course
 * le dévoilerait aux autres). Variante proposée : « Mot mystère express », un autre mot tiré pour la salle.
 */
export const MYSTERY_NOT_LIVE = 'Le mot mystère du jour ne se joue pas en direct : c’est le même mot pour toute l’école, une partie par jour.';

export type RunnerState = 'playing' | 'finished' | 'left' | 'timeout';
/**
 * Coureur : rang, identifiant propre à la partie (jamais celui du compte), « Prénom I. » ou « Un joueur du niveau A2 »
 * (parcours enregistré) ; answered : réponses données (paires trouvées, phrases closes) ; total : éléments (null pour un
 * jeu chronométré) ; last : justesse de la dernière réponse ; durationMs : temps de la manche terminée.
 */
export interface LiveRaceRunner {
  rank: number; id: string; name: string; me: boolean; ghost: boolean; state: RunnerState; answered: number; total: number | null;
  correct: number; score: number; streak: number; last: boolean | null; durationMs: number | null;
}
export type LiveRaceStatus = 'countdown' | 'playing' | 'over' | MatchStatus;
/**
 * Motif des points d'une colonne de Stadt, Land, Fluss en direct (EVO-159) : alone, seul à trouver un mot (20) ; unique,
 * un mot que personne d'autre n'a donné (10) ; shared, un mot partagé (5) ; none, rien ; solo, barème du jeu seul (10).
 */
export type LiveGridReason = 'alone' | 'unique' | 'shared' | 'none' | 'solo';
export interface LiveGridMark { itemId: string; word: string | null; points: number; reason: LiveGridReason }
/**
 * Grille de fin de Stadt, Land, Fluss (EVO-159), une fois la course finie : lettre, colonnes et, pour chaque joueur qui a
 * terminé (dans l'ordre du classement), ses points et le mot du cours reconnu dans chaque colonne (jamais le texte écrit) ;
 * classic : barème classique appliqué (deux joueurs au moins).
 */
export interface LiveGrid {
  letter: string | null; classic: boolean; columns: { id: string; label: string; translation: string | null; translationEn: string | null }[];
  runners: { id: string; name: string; me: boolean; score: number; cells: LiveGridMark[] }[];
}
/**
 * Course vue par un joueur : ma manche (sans corrigé), mon résultat une fois terminée, classement en direct. Stadt, Land,
 * Fluss : points cachés pendant la course, grille de fin (`grid`) une fois la course finie.
 */
export interface LiveRace {
  id: string; game: RoundGameId; kind: MatchKind; levelCode: string; status: LiveRaceStatus; startsAt: string | null; endsAt: string | null;
  serverTime: string; total: number | null; raceSeconds: number; round: GameRound | null; result: GameResult | null;
  runners: LiveRaceRunner[]; over: boolean; opponent: MatchOpponent | null; againstRecordedRun: boolean; grid?: LiveGrid | null;
}

/** Avancement envoyé toutes les 2 s et à chaque réponse (le serveur relit la présence et recalcule tout). */
export const RACE_PROGRESS_MS = 2000;

// ——— Appels (chemins littéraux : le contrat les vérifie) ———

export const launchLiveRace = (token: string, clientId: string, game: RoundGameId, opponentId?: string) =>
  requestApi<LiveMatch>('/learning/live/matches', token, { method: 'POST', body: { clientId, game, ...(opponentId ? { opponentId } : {}) } });
export const readLiveRaceRoom = (token: string, matchId: string) => requestApi<LiveMatch>(`/learning/live/matches/${matchId}`, token);
export const waitLiveRace = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/learning/live/matches/${matchId}/wait`, token, { method: 'POST', body: {} });
export const joinLiveRace = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/learning/live/matches/${matchId}/join`, token, { method: 'POST', body: {} });
export const leaveLiveRace = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/learning/live/matches/${matchId}/leave`, token, { method: 'POST', body: {} });
export const ghostLiveRace = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/learning/live/matches/${matchId}/ghost`, token, { method: 'POST', body: {} });
export const declineLiveRace = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/learning/live/matches/${matchId}/decline`, token, { method: 'POST', body: {} });
export const liveRaceInvitation = (token: string, matchId: string) =>
  requestApi<LiveMatchInvitation>(`/learning/live/matches/${matchId}/invitation`, token);
export const readLiveRace = (token: string, matchId: string) => requestApi<LiveRace>(`/learning/live/matches/${matchId}/race`, token);
export const sendRaceProgress = (token: string, matchId: string, answers: GameAnswer[]) =>
  requestApi<LiveRace>(`/learning/live/matches/${matchId}/progress`, token, { method: 'POST', body: { answers } });

/** Appels d'une salle selon le jeu : quiz (Évaluations, /live/matches) ou jeux d'Apprentissage (/learning/live/matches). */
export interface MatchCalls {
  launch: (clientId: string, options: { questionCount?: QuizLength; opponentId?: string }) => Promise<LiveMatch>;
  solo: ((clientId: string, questionCount: QuizLength) => Promise<LiveMatch>) | null;
  wait: (matchId: string) => Promise<LiveMatch>;
  join: (matchId: string) => Promise<LiveMatch>;
  leave: (matchId: string) => Promise<LiveMatch>;
  ghost: (matchId: string) => Promise<LiveMatch>;
  decline: (matchId: string) => Promise<LiveMatch>;
  invitation: (matchId: string) => Promise<LiveMatchInvitation>;
}
export function matchCalls(token: string, game: LiveGame): MatchCalls {
  if (game === 'quiz') {
    return {
      launch: (clientId, options) => launchMatch(token, clientId, options),
      solo: (clientId, questionCount) => startSoloQuiz(token, clientId, questionCount),
      wait: (id) => waitMatch(token, id), join: (id) => joinMatch(token, id), leave: (id) => leaveMatch(token, id),
      ghost: (id) => playRecordedRun(token, id), decline: (id) => declineMatch(token, id), invitation: (id) => matchInvitation(token, id),
    };
  }
  return {
    launch: (clientId, options) => launchLiveRace(token, clientId, game, options.opponentId),
    solo: null,
    wait: (id) => waitLiveRace(token, id), join: (id) => joinLiveRace(token, id), leave: (id) => leaveLiveRace(token, id),
    ghost: (id) => ghostLiveRace(token, id), decline: (id) => declineLiveRace(token, id), invitation: (id) => liveRaceInvitation(token, id),
  };
}

/** Écran de la course d'une partie commencée (jeux d'Apprentissage) ; le quiz se joue sur l'écran du joueur. */
export const liveRacePath = (matchId: string) => `/espace/jeux/direct/${matchId}`;
/** Écran où se joue une partie commencée. */
export const startedMatchPath = (match: Pick<LiveMatch, 'id' | 'game' | 'gameId'>) =>
  (match.game === 'quiz' ? (match.gameId ? `/espace/quiz/jouer/${match.gameId}` : null) : liveRacePath(match.id));

/** Durée lisible d'une manche : « 42 s », « 1 min 05 s ». */
export function durationText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes ? `${minutes} min ${String(seconds).padStart(2, '0')} s` : `${seconds} s`;
}

/** Contenu d'une partie en direct selon le jeu (questions, mots, paires, phrases, noms), pour les salles et invitations. */
export function liveContentText(game: LiveGame, count: number, questionSeconds = 15): string {
  switch (game) {
    case 'quiz': return `quiz de ${count} question${count > 1 ? 's' : ''} de ${questionSeconds} s`;
    case 'memory': return `${Math.floor(count / 2)} paires à retrouver`;
    case 'sentence': return `${count} phrase${count > 1 ? 's' : ''} à remettre dans l’ordre`;
    case 'articles': return '60 secondes pour donner le bon article';
    case 'speed': return '60 secondes de vrai ou faux';
    case 'typing': return `${count} mot${count > 1 ? 's' : ''} à écrire`;
    case 'listening': return `${count} mot${count > 1 ? 's' : ''} à écouter`;
    case 'genders': return `${count} nom${count > 1 ? 's' : ''} à ranger par genre`;
    case 'plurals': return `${count} nom${count > 1 ? 's' : ''} à ranger par pluriel`;
    case 'cases': return `${count} élément${count > 1 ? 's' : ''} à ranger par cas`;
    case 'verbs': return `${count} verbe${count > 1 ? 's' : ''} à classer`;
    case 'categories': return `une lettre, ${count} colonnes, 2 minutes`;
    // Deux phrases entières (« tableaux » : le pluriel en x ne se traduit pas comme un s).
    case 'conjugation': return count > 1 ? `${count} tableaux de conjugaison à compléter` : `${count} tableau de conjugaison à compléter`;
    case 'declension': return count > 1 ? `${count} tableaux de déclinaison à compléter` : `${count} tableau de déclinaison à compléter`;
    // EVO-160 : jeux de lettres.
    case 'letters': return count > 1 ? `${count} tirages de lettres, 2 minutes` : 'un tirage de lettres, 2 minutes';
    case 'longest': return `${count} tirage${count > 1 ? 's' : ''} de lettres, le mot le plus long à chaque fois`;
    case 'anagrams': return `${count} mot${count > 1 ? 's' : ''} aux lettres mêlées`;
    default: return `${count} mot${count > 1 ? 's' : ''} à relier`;
  }
}
