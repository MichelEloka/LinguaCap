/**
 * Quiz en direct façon Kahoot (EVO-122) et quiz partagés de l'école (EVO-126), aux formes de contracts/openapi.json
 * (schémas `Live*`) : bibliothèque et éditeur du professeur (corrigé compris), brouillon proposé par LinguaKlar, parties
 * (animateur, joueur), réponses et résultats. L'état public d'une partie (`LiveState`) n'a jamais de corrigé avant la
 * révélation ; il arrive par le canal « live:<id> » (live-quiz-channel.ts) ou, en secours, par `GET /live/games/{id}`.
 */
import { requestApi } from './api';

export type LiveStatus = 'lobby' | 'question' | 'reveal' | 'leaderboard' | 'finished' | 'cancelled';
export type LiveQuestionKind = 'choice' | 'true_false';
export type LivePoints = 'standard' | 'double';
export type LiveScopeKind = 'class' | 'school';
/** Périmètre d'une partie : classe, école, ou (EVO-140/141, sans animateur) niveau (quiz LinguaKlar) et partie rapide. */
export type LiveGameScopeKind = LiveScopeKind | 'level' | 'match';
export type LiveGenerateKind = 'vocabulary' | 'translation' | 'gender' | 'grammar';

export interface LiveOption { id: string; label: string }
export interface LiveQuestion {
  kind: LiveQuestionKind; prompt: string; options: LiveOption[]; correctIds: string[]; seconds: number | null;
  points: LivePoints; explanation: string; sourceRef: string | null;
}
export interface LivePerson { id: string; name: string }
export interface LiveQuizSummary {
  id: string; title: string; levelCode: string; source: 'teacher' | 'generated'; questionCount: number; questionSeconds: number;
  shared: boolean; schoolId: string | null; author: LivePerson; updatedBy: LivePerson | null; createdAt: string; updatedAt: string;
  version: number; canEdit: boolean; canArchive: boolean; archivedAt: string | null;
}
export interface LiveQuizDetail extends LiveQuizSummary { questions: LiveQuestion[]; released: boolean }
export interface LiveQuizList { scope: 'mine' | 'school'; school: { id: string; name: string } | null; quizzes: LiveQuizSummary[] }
export interface LiveRevision {
  version: number; editedAt: string; editor: LivePerson;
  change: 'created' | 'edited' | 'shared' | 'unshared' | 'archived' | 'restored' | 'duplicated'; fields: string[];
}
export interface LiveQuizHistory { quizId: string; revisions: LiveRevision[] }
export interface LiveGenerated {
  questions: LiveQuestion[];
  sources: { versionId: string; levelCode: string; modules: { id: string; title: string }[]; counts: Record<string, number>;
    seed: number; requested: number; produced: number };
}
export interface LiveQuizInput {
  title: string; levelCode: string; questionSeconds: number; questions: LiveQuestion[]; shareWithSchool?: boolean;
  source?: 'teacher' | 'generated'; clientId?: string;
}
export interface LiveScope { kind: LiveScopeKind; id: string; name: string; levelCode: string | null }
export interface LiveGameScope { kind: LiveGameScopeKind; id: string; name: string; levelCode?: string | null }

/**
 * État public d'une partie : `results[playerId]` = [points de la question, total, rang, juste (1/0), série en cours] (la série
 * depuis EVO-147 : absente d'un serveur plus ancien).
 */
export interface LiveState {
  seq: number; status: LiveStatus; index: number; count: number; title: string; openedAt: string | null; deadline: string | null;
  serverTime: string; seconds: number | null;
  question: { prompt: string; kind: LiveQuestionKind; options: LiveOption[]; points: LivePoints } | null;
  players: number;
  reveal: { correctIds: string[]; distribution: Record<string, number>; explanation: string; answered: number } | null;
  top: { playerId: string; name: string; score: number; rank: number }[];
  results: Record<string, [number, number, number, number, number?]> | null;
  /**
   * EVO-140/141 : partie sans animateur, affichée au nom de LinguaKlar ; startsAt : début prévu (compte à rebours de la
   * salle) ; stepUntil : fin de la révélation ou du classement (5 s) ; replay : rejeu solitaire d'un quiz LinguaKlar.
   */
  auto?: boolean; host?: 'linguaklar'; kind?: 'level' | 'match'; replay?: boolean; startsAt?: string | null; stepUntil?: string | null;
  /** EVO-154 : direct plus vivant des parties sans animateur (qui a répondu, le plus rapide, classement qui bouge). */
  live?: LiveStateLive;
}
/**
 * Direct plus vivant (EVO-154) : `answered` pendant la question (qui a répondu et en combien de temps, jamais si c'est
 * juste ; 4 joueurs au plus), `fastest` à la révélation (bonne réponse la plus rapide), `rows` à la révélation, au
 * classement et à la fin (réponse, justesse, temps, points gagnés, total, rang, rang d'avant, série). Aucun message.
 */
export interface LiveStateLive {
  answered: { playerId: string; name: string; ms: number }[];
  /** Pendant la question : ceux qui n'ont pas encore répondu (ordre alphabétique). */
  waiting: { playerId: string; name: string }[];
  fastest: { playerId: string; name: string; ms: number } | null;
  rows: LiveRow[];
}
export interface LiveRow {
  playerId: string; name: string; answered: boolean; correct: boolean; ms: number | null; points: number; score: number; rank: number;
  previousRank: number; streak: number; correctTotal: number;
}
export interface LivePlayerRow {
  playerId: string; name: string; score: number; correct: number; rank: number | null; removed: boolean; joinedAt: string | null;
}
export interface LiveHostView {
  id: string; role: 'host' | 'observer'; code: string | null; joinPath: string | null; title: string; levelCode: string;
  status: LiveStatus; scope: LiveGameScope; questionCount: number; state: LiveState; players: LivePlayerRow[]; answered: number;
  activePlayers: number; maxPlayers: number; canControl: boolean; createdAt: string; startedAt: string | null;
  finishedAt: string | null; expiresAt: string;
}
export interface LivePlayerView {
  id: string; role: 'player'; title: string; levelCode: string; status: LiveStatus; scope: LiveGameScope; questionCount: number;
  state: LiveState;
  me: { playerId: string; name: string; score: number; correct: number; rank: number | null; removed: boolean;
    answered: { questionIndex: number; optionId: string; answeredAt: string } | null };
}
export type LiveGameView = LiveHostView | LivePlayerView;
export interface LiveCurrentGame {
  id: string; title: string; levelCode: string; scopeKind: LiveGameScopeKind; scopeName: string; status: LiveStatus;
  /** Code à 6 chiffres ; null pour un quiz LinguaKlar ou une partie rapide (EVO-140/141). */
  code: string | null;
  joined: boolean; createdAt: string; host?: 'linguaklar' | null; startsAt?: string | null;
}
export interface LiveGameSummary {
  id: string; title: string; levelCode: string; status: LiveStatus; scope: LiveGameScope; code: string | null; mine: boolean;
  players: number; questionCount: number; createdAt: string; startedAt: string | null; finishedAt: string | null;
}
export interface LiveResultQuestion {
  index: number; prompt: string; kind: LiveQuestionKind; points: LivePoints; explanation: string; options: LiveOption[];
  correctIds: string[]; distribution?: Record<string, number>; answered?: number; correct?: number;
  myOptionId?: string | null; myPoints?: number; myCorrect?: boolean;
  /** EVO-147, professeurs seulement : réponse de chaque joueur, la plus rapide d'abord. */
  answers?: LiveResultAnswer[];
}
export interface LiveResultAnswer { playerId: string; optionId: string; correct: boolean; points: number; ms: number }
export interface LiveResults {
  id: string; title: string; levelCode: string; status: LiveStatus; scope: LiveGameScope; questionCount: number; createdAt: string;
  finishedAt: string | null; viewer: 'host' | 'observer' | 'player'; podium: LivePlayerRow[]; players: LivePlayerRow[];
  questions: LiveResultQuestion[];
  /** bestStreak : plus longue série de bonnes réponses (EVO-147). */
  me: { score: number; correct: number; rank: number | null; players: number; removed: boolean; bestStreak?: number } | null;
}

export const liveLevels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const liveGenerateKinds: { value: LiveGenerateKind; label: string }[] = [
  { value: 'vocabulary', label: 'Vocabulaire (mot allemand → sens)' },
  { value: 'translation', label: 'Traduction (sens → mot allemand)' },
  { value: 'gender', label: 'Genre des noms (der, die, das)' },
  { value: 'grammar', label: 'Questions des exercices du cours' },
];
export const liveStatusLabels: Record<LiveStatus, string> = {
  lobby: 'Salle d’attente', question: 'Question en cours', reveal: 'Réponse', leaderboard: 'Classement', finished: 'Terminée',
  cancelled: 'Annulée',
};
export const isEnded = (status: LiveStatus) => status === 'finished' || status === 'cancelled';

// ——— Quiz ———

export const listLiveQuizzes = (token: string, scope: 'mine' | 'school') =>
  requestApi<LiveQuizList>(`/live/quizzes?scope=${scope}`, token);
export const getLiveQuiz = (token: string, quizId: string) => requestApi<LiveQuizDetail>(`/live/quizzes/${quizId}`, token);
export const createLiveQuiz = (token: string, input: LiveQuizInput) =>
  requestApi<LiveQuizDetail>('/live/quizzes', token, { method: 'POST', body: input });
export const updateLiveQuiz = (token: string, quizId: string, input: Partial<LiveQuizInput> & { version: number }) =>
  requestApi<LiveQuizDetail>(`/live/quizzes/${quizId}`, token, { method: 'PUT', body: input });
export const archiveLiveQuiz = (token: string, quizId: string) =>
  requestApi<LiveQuizDetail>(`/live/quizzes/${quizId}/archive`, token, { method: 'POST', body: {} });
export const duplicateLiveQuiz = (token: string, quizId: string, clientId: string) =>
  requestApi<LiveQuizDetail>(`/live/quizzes/${quizId}/duplicate`, token, { method: 'POST', body: { clientId } });
export const liveQuizHistory = (token: string, quizId: string) =>
  requestApi<LiveQuizHistory>(`/live/quizzes/${quizId}/history`, token);
export const generateLiveQuiz = (token: string, request: { levelCode: string; count: number; kinds: LiveGenerateKind[];
  moduleIds?: string[]; seed?: number }) =>
  requestApi<LiveGenerated>('/live/quizzes/generate', token, { method: 'POST', body: request });

// ——— Parties ———

export const liveScopes = (token: string) => requestApi<{ scopes: LiveScope[] }>('/live/games/scopes', token);
export const createLiveGame = (token: string, request: { quizId?: string; questions?: LiveQuestion[]; title?: string;
  levelCode?: string; scope: { kind: LiveScopeKind; id: string }; questionSeconds?: number | null; clientId: string }) =>
  requestApi<LiveHostView>('/live/games', token, { method: 'POST', body: request });
export const currentLiveGames = (token: string) => requestApi<{ games: LiveCurrentGame[] }>('/live/games/current', token);
export function listLiveGames(token: string, filters: { status?: 'active' | 'finished' | 'cancelled'; scopeKind?: LiveScopeKind;
  scopeId?: string } = {}) {
  const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
  const suffix = query.toString();
  return requestApi<{ games: LiveGameSummary[] }>(`/live/games${suffix ? `?${suffix}` : ''}`, token);
}
export const getLiveGame = (token: string, gameId: string) => requestApi<LiveGameView>(`/live/games/${gameId}`, token);
export const joinLiveGame = (token: string, code: string) =>
  requestApi<LivePlayerView>('/live/games/join', token, { method: 'POST', body: { code } });
export const startLiveGame = (token: string, gameId: string) =>
  requestApi<LiveHostView>(`/live/games/${gameId}/start`, token, { method: 'POST', body: {} });
export const nextLiveGame = (token: string, gameId: string, force = false) =>
  requestApi<LiveHostView>(`/live/games/${gameId}/next`, token, { method: 'POST', body: { force } });
export const cancelLiveGame = (token: string, gameId: string) =>
  requestApi<LiveHostView>(`/live/games/${gameId}/cancel`, token, { method: 'POST', body: {} });
export const answerLiveGame = (token: string, gameId: string, questionIndex: number, optionId: string, clientId: string) =>
  requestApi<{ accepted: boolean; questionIndex: number; optionId: string; answeredAt: string }>(`/live/games/${gameId}/answers`, token,
    { method: 'POST', body: { questionIndex, optionId, clientId } });
export const removeLivePlayer = (token: string, gameId: string, playerId: string) =>
  requestApi<LiveHostView>(`/live/games/${gameId}/players/${playerId}/remove`, token, { method: 'POST', body: {} });
export const liveGameResults = (token: string, gameId: string) => requestApi<LiveResults>(`/live/games/${gameId}/results`, token);

/** Page « Rejoindre » d'un code (lien du QR code), à partir de l'adresse du site : jamais d'adresse écrite en dur. */
export const joinUrl = (code: string, origin = typeof window === 'undefined' ? '' : window.location.origin) =>
  `${origin}/espace/quiz/rejoindre?code=${code}`;

/** Code saisi : chiffres seulement, 6 au plus (espaces et tirets tolérés à la saisie). */
export const cleanCode = (value: string) => value.replace(/\D/g, '').slice(0, 6);
