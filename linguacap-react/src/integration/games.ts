/*
 * Contrat JSON des jeux de LinguaKlar (lot B : EVO-121 scores, classements et défis ; EVO-123 nouveaux jeux), mêmes
 * conventions que cards.ts : records Java sérialisés tels quels, `null` explicite ; erreurs `{ code, message }`.
 *
 * Le serveur recalcule toujours le score : l'interface n'envoie que ses réponses (jamais un score). Routes :
 * - Apprentissage : GET /learning/games, POST /learning/games/{game}/rounds, POST /learning/games/rounds/{id}/answers
 *   (Phrase en désordre, quiz d'un défi, jeux de classement d'EVO-158), …/finish, …/abandon, GET /learning/games/history,
 *   GET /learning/games/mystery/today,
 *   POST /learning/games/mystery/guesses, défis /learning/challenges… ;
 * - Suivi : GET /schools/{id}/leaderboards, GET /classes/{id}/leaderboards, GET /games/scopes.
 * Ce module ne contient que des types, des libellés et de petites aides d'appel.
 */
import { requestApi } from './api';

/** EVO-158 : jeux de classement (Genre avancé, Pluriels, Prépositions et cas, Verbes). */
export type SortGameId = 'genders' | 'plurals' | 'cases' | 'verbs';
export type GameId = 'match' | 'typing' | 'listening' | 'speed' | 'memory' | 'articles' | 'sentence' | 'mystery' | SortGameId;
export type RoundGameId = Exclude<GameId, 'mystery'>;
/** EVO-161 : jeu d'une manche, quiz court d'un défi LinguaKlar compris (jamais une manche seule ni un record). */
export type PlayedGameId = GameId | 'quiz';
export type GamePeriod = 'week' | 'all' | 'day';
export const sortGameIds: readonly SortGameId[] = ['genders', 'plurals', 'cases', 'verbs'];
export const isSortGame = (game: string | null | undefined): game is SortGameId => sortGameIds.includes(game as SortGameId);
export const gameIds: readonly GameId[] = ['memory', 'articles', 'sentence', 'mystery', 'match', 'typing', 'listening', 'speed', ...sortGameIds];
/** Jeux de cartes (EVO-154 : dans « Jeux ») : les cartes du jour en solo, les mots du niveau en direct. */
export const cardGameIds: readonly RoundGameId[] = ['match', 'typing', 'listening', 'speed'];
/** Jeux vérifiés élément par élément au fil de la partie : la fin n'envoie aucune réponse. */
export const checkedGame = (game: PlayedGameId) => game === 'sentence' || game === 'quiz' || isSortGame(game);

export interface GameBest { score: number; at: string }
export interface GameSummary { game: GameId; available: boolean; reason: string | null; best: GameBest | null; weekBest: GameBest | null; todayPlayed: number }
export interface GamesOverview {
  games: GameSummary[];
  mystery: { available: boolean; done: boolean; solved: boolean; tries: number };
  challenges: { received: number; sent: number };
  /** EVO-157 : niveau en cours et jeux jouables sur tout le niveau (réservoir de son cours publié) ; null sans niveau. */
  level?: { levelCode: string; games: RoundGameId[] } | null;
}

export interface GameToken { id: string; text: string }
/**
 * Élément vu par le joueur : jamais le corrigé (article d'un nom à deviner, ordre d'une phrase). `pair` (Paires) : les deux
 * tuiles d'un mot portent la même ; le serveur rejoue lui-même les retournements.
 */
export interface GameItem {
  id: string; word: string | null; article: 'der' | 'die' | 'das' | null; translation: string | null; translationEn: string | null;
  lang: 'de' | 'fr' | null; pair: string | null; tokens: GameToken[] | null;
  /** EVO-161 : réponses proposées d'une question du quiz d'un défi (l'énoncé est `word`), sans le corrigé. */
  options?: QuizChoice[] | null;
  /**
   * EVO-158, jeux de classement : cases dans `options` ; `kind`, type de question (Prépositions et cas : preposition,
   * rection, object, place, group ; Verbes : separable, auxiliary, strength) ; `context`, indice (phrase du cours d'un
   * groupe, préposition d'une rection). Absents pour les autres jeux.
   */
  kind?: string | null;
  context?: string | null;
}
export interface QuizChoice { id: string; label: string }
export interface GameRules {
  maxScore: number; perCorrect: number; perWrong: number; attempts: number | null; timeLimitSeconds: number | null;
  /** EVO-161 : temps par question du quiz d'un défi (20 s). */
  questionSeconds?: number | null;
}
export interface GameRound {
  id: string; game: PlayedGameId; status: 'open' | 'finished' | 'abandoned' | 'void'; startedAt: string; expiresAt: string;
  timeLimitSeconds: number | null; serverTime: string; items: GameItem[]; rules: GameRules;
  challenge: { challengeId: string; targetScore: number | null } | null;
  /** Éléments déjà corrigés (phrase close, question répondue) : une partie reprise repart du premier élément ouvert. */
  closed?: string[];
}
/** Réponse : `atMs` depuis le début de la manche ; Contre-la-montre : `shownCardId` (traduction montrée), `answer` vrai ou faux. */
export interface GameAnswer { itemId: string; answer?: string | boolean | null; shownCardId?: string | null; atMs: number }
export interface GameDetail { itemId: string; correct: boolean; expected: string | null }
export type ChallengeEntryStatus = 'pending' | 'played' | 'won' | 'declined' | 'expired';
export interface GameResult {
  roundId: string; game: PlayedGameId; score: number; maxScore: number; correct: number; total: number; durationMs: number;
  flags: ('too_fast' | 'late' | 'clock')[]; personalBest: boolean; previousBest: number | null; weekBest: number | null;
  details: GameDetail[]; challenge: { challengeId: string; status: ChallengeEntryStatus; targetScore: number | null; beaten: boolean } | null;
}
export interface SentenceCheck {
  correct: boolean; attemptsLeft: number; solution: string | null;
  /**
   * EVO-161 : bonne réponse et explication d'une question du quiz d'un défi. EVO-158 : bonne case, forme juste
   * (`solution` : « die Häuser », « mit + Dat. »), règle en lignes séparées par « \n », phrase du cours (`example`).
   */
  correctIds?: string[] | null; explanation?: string | null; example?: string | null;
}
export interface PlayedRound {
  id: string; game: GameId; score: number | null; maxScore: number | null; correct: number | null; total: number | null;
  durationMs: number | null; finishedAt: string | null; flags: string[]; challengeId: string | null;
}

export type LetterStatus = 'correct' | 'present' | 'absent';
export interface MysteryGuess { word: string; letters: { letter: string; status: LetterStatus }[] }
export interface MysteryState {
  day: string; scope: 'school' | 'learner'; length: number; maxTries: number; guesses: MysteryGuess[]; solved: boolean; finished: boolean;
  solution: string | null; article: 'der' | 'die' | 'das' | null; translation: string | null; score: number | null; roundId: string;
}

export type ChallengeScopeKind = 'learner' | 'class' | 'school';
export interface Challenge {
  id: string; game: RoundGameId; author: { id: string; name: string }; authorRole: 'learner' | 'teacher'; targetScore: number | null;
  scope: { kind: ChallengeScopeKind; id: string; name: string }; createdAt: string; dueAt: string; status: 'open' | 'closed' | 'cancelled';
  closedAt: string | null;
  me: { role: 'author' | 'participant' | 'viewer'; status: ChallengeEntryStatus | null; bestScore: number | null; canPlay: boolean; canDecline: boolean; canCancel: boolean };
  counts: { participants: number; played: number; won: number };
  participants: { learnerId: string; name: string; status: ChallengeEntryStatus; bestScore: number | null; me: boolean }[] | null;
}
export interface ChallengeRecipients {
  role: 'learner' | 'teacher';
  classmates: { id: string; shortName: string; photoUrl: string | null; via: 'school' | 'class' }[];
  classes: { id: string; name: string; levelCode: string | null }[];
  school: { id: string; name: string } | null;
}
export interface ChallengeCreateRequest {
  game: RoundGameId; roundId?: string | null; targetScore?: number | null; to: { kind: ChallengeScopeKind; id: string }; dueInDays: number; clientId: string;
}

export interface GameBoardRow { rank: number; learnerId: string; name: string; photoUrl: string | null; score: number; me: boolean }
export interface GameBoard {
  scope: { kind: 'school' | 'class'; id: string; name: string }; game: GameId; period: GamePeriod; periodStart: string; hidden: boolean;
  rows: GameBoardRow[]; me: GameBoardRow | null;
}
export interface GameScope { kind: 'school' | 'class'; id: string; name: string }

// ---------------------------------------------------------------------------------------------------------------------
// Libellés
// ---------------------------------------------------------------------------------------------------------------------

export const gameLabels: Record<PlayedGameId, { label: string; description: string }> = {
  quiz: { label: 'Quiz', description: 'Des questions à choix tirées des cours et des exercices du niveau : 20 secondes par question.' },
  memory: { label: 'Paires cachées', description: 'Retournez les cartes deux par deux et retrouvez chaque mot avec sa traduction, en un minimum de coups.' },
  articles: { label: 'Der, die, das chrono', description: 'Soixante secondes pour donner le bon article au plus de noms possible.' },
  sentence: { label: 'Phrase en désordre', description: 'Remettez les mots dans l’ordre pour retrouver la phrase allemande. Deux essais par phrase.' },
  mystery: { label: 'Mot mystère du jour', description: 'Le même mot pour toute l’école : six essais pour le trouver, lettre par lettre.' },
  match: { label: 'Relier les mots', description: 'Toutes les cartes sont visibles : reliez chaque mot allemand à sa traduction, cinq par cinq.' },
  typing: { label: 'Écrire le mot', description: 'Lisez la traduction et écrivez le mot allemand, avec son article pour un nom.' },
  listening: { label: 'Écoute', description: 'Écoutez le mot allemand et choisissez sa traduction parmi quatre.' },
  speed: { label: 'Contre-la-montre', description: 'Vrai ou faux : le mot et la traduction vont-ils ensemble ? Soixante secondes.' },
  genders: { label: 'Genre avancé', description: 'Der, die ou das d’après la terminaison, le dernier mot d’un nom composé ou le sens : la règle après chaque réponse.' },
  plurals: { label: 'Pluriels', description: 'Rangez chaque nom d’après son pluriel : -e, -er, -n ou -en, -s, avec ou sans inflexion, ou sans terminaison.' },
  cases: { label: 'Prépositions et cas', description: 'Accusatif, datif ou génitif : rangez les prépositions et les groupes des phrases du cours selon leur cas.' },
  verbs: { label: 'Verbes', description: 'Séparable ou non, parfait avec haben ou sein, fort, faible ou mixte : rangez chaque verbe du cours.' },
};

export const periodLabels: Record<GamePeriod, string> = { week: 'Cette semaine', all: 'Depuis toujours', day: 'Aujourd’hui' };

export const entryStatusLabels: Record<ChallengeEntryStatus, string> = {
  pending: 'À relever', played: 'Joué', won: 'Battu', declined: 'Refusé', expired: 'Pas joué à temps',
};

/**
 * Page des jeux et adresse de chaque jeu, sous /espace/jeux. EVO-154 : les jeux de cartes y sont aussi (`relier`, `ecrire`,
 * `ecoute`, `contre-la-montre`) ; les anciennes adresses `/espace/cartes?jeu=…` y renvoient.
 */
export const gamesHref = '/espace/jeux';
export const gameSlugs: Record<GameId, string> = {
  memory: 'paires', articles: 'der-die-das', sentence: 'phrase', mystery: 'mot-mystere',
  match: 'relier', typing: 'ecrire', listening: 'ecoute', speed: 'contre-la-montre',
  genders: 'genre-avance', plurals: 'pluriels', cases: 'prepositions-et-cas', verbs: 'verbes',
};
/** Clé d'un jeu de cartes dans « Mes cartes » et ses séances (la clé « pairs » désigne Relier les mots). */
export const cardGameKeys: Record<'match' | 'typing' | 'listening' | 'speed', 'pairs' | 'typing' | 'listening' | 'speed'> = {
  match: 'pairs', typing: 'typing', listening: 'listening', speed: 'speed',
};
export function gameHref(game: GameId, challengeId?: string | null): string {
  return `${gamesHref}/${gameSlugs[game]}${challengeId ? `?defi=${encodeURIComponent(challengeId)}` : ''}`;
}
/** Jeu de cartes d'une ancienne clé de « Mes cartes » (`?jeu=pairs`…), ou null. */
export const cardKeyGame = (key: string | null): RoundGameId | null =>
  (Object.entries(cardGameKeys).find(([, value]) => value === key)?.[0] as RoundGameId | undefined) ?? null;
export const slugGame = (slug: string | undefined): GameId | null =>
  (Object.entries(gameSlugs).find(([, value]) => value === slug)?.[0] as GameId | undefined) ?? null;

export const scoreText = (score: number) => `${score} ${score > 1 ? 'points' : 'point'}`;

// ---------------------------------------------------------------------------------------------------------------------
// Appels
// ---------------------------------------------------------------------------------------------------------------------

export const fetchGames = (token: string) => requestApi<GamesOverview>('/learning/games', token);
/** `source: 'level'` (EVO-157) : manche tirée du réservoir du cours publié de tout le niveau (pas des cartes du jour). */
export const startRound = (token: string, game: RoundGameId, body: { clientId: string; challengeId?: string | null; cardIds?: string[]; source?: 'level' }) =>
  requestApi<GameRound>(`/learning/games/${game}/rounds`, token, { method: 'POST', body });
export const finishRound = (token: string, roundId: string, body: { answers: GameAnswer[]; durationMs: number; clientId: string }) =>
  requestApi<GameResult>(`/learning/games/rounds/${encodeURIComponent(roundId)}/finish`, token, { method: 'POST', body });
export const abandonRound = (token: string, roundId: string) =>
  requestApi<void>(`/learning/games/rounds/${encodeURIComponent(roundId)}/abandon`, token, { method: 'POST', body: {} });
export const checkSentence = (token: string, roundId: string, itemId: string, order: string[]) =>
  requestApi<SentenceCheck>(`/learning/games/rounds/${encodeURIComponent(roundId)}/answers`, token, { method: 'POST', body: { itemId, order } });
/**
 * Réponse à une question du quiz d'un défi (EVO-161) ou case choisie d'un jeu de classement (EVO-158) ; `choice` null :
 * temps écoulé. Une seule réponse par élément.
 */
export const answerQuiz = (token: string, roundId: string, itemId: string, choice: string | null) =>
  requestApi<SentenceCheck>(`/learning/games/rounds/${encodeURIComponent(roundId)}/answers`, token, { method: 'POST', body: { itemId, choice } });
/** Page d'un jeu sur tout le niveau (EVO-157) : `/espace/jeux/niveau/<jeu>`. */
export const levelGameHref = (game: RoundGameId) => `${gamesHref}/niveau/${gameSlugs[game]}`;
export const fetchMystery = (token: string) => requestApi<MysteryState>('/learning/games/mystery/today', token);
export const guessMystery = (token: string, guess: string) =>
  requestApi<MysteryState>('/learning/games/mystery/guesses', token, { method: 'POST', body: { guess } });
export const fetchHistory = (token: string, game?: GameId) =>
  requestApi<{ rounds: PlayedRound[] }>(`/learning/games/history${game ? `?game=${game}&limit=10` : ''}`, token);
export const fetchChallenges = (token: string, box: 'received' | 'sent', status: 'open' | 'closed') =>
  requestApi<{ challenges: Challenge[] }>(`/learning/challenges?box=${box}&status=${status}`, token);
export const fetchChallenge = (token: string, id: string) => requestApi<Challenge>(`/learning/challenges/${encodeURIComponent(id)}`, token);
export const fetchRecipients = (token: string) => requestApi<ChallengeRecipients>('/learning/challenges/recipients', token);
export const createChallenge = (token: string, body: ChallengeCreateRequest) =>
  requestApi<Challenge>('/learning/challenges', token, { method: 'POST', body });
export const declineChallenge = (token: string, id: string) =>
  requestApi<Challenge>(`/learning/challenges/${encodeURIComponent(id)}/decline`, token, { method: 'POST', body: {} });
export const cancelChallenge = (token: string, id: string) =>
  requestApi<Challenge>(`/learning/challenges/${encodeURIComponent(id)}/cancel`, token, { method: 'POST', body: {} });
export const fetchScopes = (token: string) => requestApi<{ scopes: GameScope[] }>('/games/scopes', token);
export const fetchBoard = (token: string, scope: GameScope, game: GameId, period: GamePeriod) => (scope.kind === 'school'
  ? requestApi<GameBoard>(`/schools/${encodeURIComponent(scope.id)}/leaderboards?game=${game}&period=${period}`, token)
  : requestApi<GameBoard>(`/classes/${encodeURIComponent(scope.id)}/leaderboards?game=${game}&period=${period}`, token));

/** Émis après une manche ou un défi : l'accueil des jeux et la pastille se relisent. */
export const gamesChangedEvent = 'linguacap:games-changed';
export function notifyGamesChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(gamesChangedEvent));
}
