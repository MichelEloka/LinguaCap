/*
 * Contrat JSON du défi LinguaKlar du jour (EVO-161), records Java d'Apprentissage (DailyService) sérialisés tels quels.
 *
 * - Élèves : GET /learning/daily-challenges (défis de mon niveau : ouverts, puis fermés depuis 7 jours), GET …/{id}
 *   (classement du niveau, 50 premiers et ma place), POST …/{id}/play (ma partie : une manche ordinaire des jeux, réponses
 *   et fin par /learning/games/rounds/… ; 201 nouvelle partie, 200 reprise ; 409 déjà joué, fermé, autre niveau) ;
 * - Administration, droit « Quiz LinguaKlar » (`quizzes.linguaklar`) : GET …/admin (réservoirs des niveaux publiés, défis
 *   à venir, ouverts et récents), POST …/admin/preview (tirage d'un envoi, corrigé compris, à retirer élément par élément),
 *   POST …/admin (programmation des tirages gardés), POST …/admin/{id}/cancel.
 * Chaque jour à 17 h (Paris), un défi par niveau dont un cours est publié, ouvert 24 heures ; une seule partie par élève ;
 * classement « Prénom I. » ; avis, vignette et notification `game_daily` à l'ouverture, `game_daily_results` à la fin.
 */
import { requestApi } from './api';
import { gameLabels, type GameRound, type PlayedGameId, type RoundGameId } from './games';

export type DailyGame = RoundGameId | 'quiz';
export type DailyLength = 'short' | 'normal' | 'long';
export type DailyStatus = 'upcoming' | 'open' | 'closed' | 'cancelled';

export interface DailyMyPlay {
  status: 'playing' | 'finished' | 'abandoned' | 'void'; score: number | null; maxScore: number | null; correct: number | null;
  total: number | null; durationMs: number | null; rank: number | null; roundId: string | null; resumable: boolean;
}
export interface DailyBoardRow { rank: number; name: string; score: number; durationMs: number; me: boolean }
/** Défi vu par un élève ; `itemCount` : paires pour Paires cachées, sinon éléments ; `players` : parties terminées. */
export interface DailyChallenge {
  id: string; kind: 'daily' | 'team'; title: string; game: DailyGame; length: DailyLength; itemCount: number; levelCode: string;
  opensAt: string; closesAt: string; status: DailyStatus; players: number; me: DailyMyPlay | null; top: DailyBoardRow[];
}
export interface DailyOverview { levelCode: string | null; open: DailyChallenge[]; recent: DailyChallenge[]; nextDailyAt: string; serverTime: string }
export interface DailyDetail { challenge: DailyChallenge; board: DailyBoardRow[]; mine: DailyBoardRow | null; serverTime: string }

export interface DailyPoolCounts {
  modules: number; words: number; nouns: number; plurals: number; verbs: number; participles: number; separable: number;
  governments: number; sentences: number; exerciseSentences: number;
}
export interface DailyAdminLevel { levelCode: string; builtAt: string | null; counts: DailyPoolCounts | null; games: DailyGame[] }
export interface DailyAdminChallenge {
  id: string; kind: 'daily' | 'team'; status: DailyStatus; title: string; game: DailyGame; length: DailyLength; itemCount: number;
  levelCode: string; opensAt: string; closesAt: string; announceAt: string; announced: boolean; players: number; top: DailyBoardRow[];
}
export interface DailyAdminOverview { levels: DailyAdminLevel[]; challenges: DailyAdminChallenge[]; nextDailyAt: string; serverTime: string }
export interface DailyPreviewItem { key: string; label: string; detail: string | null }
/** Tirage d'un niveau ; `id` null et `lacking` : le niveau n'a pas de quoi tirer ce jeu à cette longueur. */
export interface DailyPreviewDraft {
  id: string | null; levelCode: string; game: DailyGame | null; title: string | null; length: DailyLength; minimum: number;
  items: DailyPreviewItem[]; lacking: string | null;
}
export interface DailyPreview { batchId: string; drafts: DailyPreviewDraft[] }
export interface DailyScheduleRequest {
  batchId: string; drafts: { id: string; removed: string[] }[]; opensAt: string | null; durationMinutes: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// Libellés
// ---------------------------------------------------------------------------------------------------------------------

export const dailyGames: readonly DailyGame[] = ['quiz', 'memory', 'articles', 'sentence', 'match', 'typing', 'listening', 'speed',
  'genders', 'plurals', 'cases', 'verbs', 'categories', 'conjugation', 'declension', 'letters', 'longest', 'anagrams'];
export const dailyGameLabel = (game: PlayedGameId | null) => (game ? gameLabels[game].label : 'Au hasard');
export const lengthLabels: Record<DailyLength, string> = { short: 'Court', normal: 'Normal', long: 'Long' };
export const dailyStatusLabels: Record<DailyStatus, string> = { upcoming: 'À venir', open: 'Ouvert', closed: 'Fermé', cancelled: 'Annulé' };
export const dailyStatusTones: Record<DailyStatus, 'blue' | 'green' | 'neutral' | 'amber'> = {
  upcoming: 'blue', open: 'green', closed: 'neutral', cancelled: 'amber',
};

/** « 1 paire », « 6 paires » (les mots sont relevés pour le dictionnaire anglais : « 6 pairs »). */
const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

/** Contenu d'un défi : « 6 paires », « 10 questions », « 30 noms », « 5 phrases », « 10 mots ». */
export function dailyContentText(game: DailyGame, count: number): string {
  if (game === 'quiz') return plural(count, 'question', 'questions');
  if (game === 'memory') return plural(count, 'paire', 'paires');
  if (game === 'sentence') return plural(count, 'phrase', 'phrases');
  if (game === 'articles' || game === 'genders' || game === 'plurals') return plural(count, 'nom', 'noms');
  if (game === 'verbs') return plural(count, 'verbe', 'verbes');
  if (game === 'cases') return plural(count, 'élément', 'éléments');
  // EVO-159 : jeux de grille (colonnes de Stadt, Land, Fluss, tableaux de conjugaison ou de déclinaison).
  if (game === 'categories') return plural(count, 'colonne', 'colonnes');
  if (game === 'conjugation' || game === 'declension') return plural(count, 'tableau', 'tableaux');
  // EVO-160 : tirages de lettres (Moisson de mots, Mot-fleuve) ; Lettres mêlées : des mots.
  if (game === 'letters' || game === 'longest') return plural(count, 'tirage', 'tirages');
  return plural(count, 'mot', 'mots');
}

/**
 * Jeu et contenu d'un défi en une ligne : « Paires cachées · 6 paires », ou « 6 paires » quand le titre nomme déjà le jeu
 * (défi de l'équipe : « Défi LinguaKlar · Paires cachées »).
 */
export function dailyGameLine(challenge: { title: string; game: DailyGame; itemCount: number }): string {
  const label = gameLabels[challenge.game].label;
  const content = dailyContentText(challenge.game, challenge.itemCount);
  return challenge.title.includes(label) ? content.charAt(0).toUpperCase() + content.slice(1) : `${label} · ${content}`;
}

/** Nombre d'éléments d'un défi par longueur (comme LevelDraws.count), pour les aides du formulaire. */
export function dailyCount(game: DailyGame | 'random', length: DailyLength): string {
  const index = ['short', 'normal', 'long'].indexOf(length);
  if (game === 'random') return ['court', 'normal', 'long'][index];
  const counts: Record<DailyGame, number[]> = {
    quiz: [5, 10, 20], memory: [4, 6, 8], sentence: [3, 5, 8], articles: [20, 30, 40], speed: [20, 30, 40],
    match: [5, 10, 15], typing: [5, 10, 15], listening: [5, 10, 15],
    genders: [8, 12, 20], plurals: [8, 12, 20], cases: [8, 12, 20], verbs: [8, 12, 20],
    categories: [4, 5, 6], conjugation: [2, 4, 6], declension: [2, 3, 4],
    letters: [1, 1, 1], longest: [3, 5, 8], anagrams: [5, 8, 12],
  };
  return dailyContentText(game, counts[game][index]);
}

/** Temps restant lisible : « 5 h 20 », « 42 min », « moins d’une minute » ; jours au-delà de 48 h. */
export function leftText(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return 'moins d’une minute';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) return `${Math.floor(hours / 24)} jours`;
  const rest = minutes % 60;
  return rest ? `${hours} h ${String(rest).padStart(2, '0')}` : `${hours} h`;
}

/** Durées proposées à l'envoi (1 heure à 7 jours), en minutes. */
export const durationChoices: { value: string; label: string }[] = [
  { value: '60', label: '1 heure' }, { value: '120', label: '2 heures' }, { value: '180', label: '3 heures' },
  { value: '360', label: '6 heures' }, { value: '720', label: '12 heures' }, { value: '1440', label: '24 heures' },
  { value: '2880', label: '2 jours' }, { value: '4320', label: '3 jours' }, { value: '7200', label: '5 jours' },
  { value: '10080', label: '7 jours' },
];

export const dailyPath = (challengeId?: string | null) => `/espace/jeux/defi-du-jour${challengeId ? `?defi=${encodeURIComponent(challengeId)}` : ''}`;
export const dailyAdminPath = '/espace/quiz-linguaklar/defis';

// ---------------------------------------------------------------------------------------------------------------------
// Appels
// ---------------------------------------------------------------------------------------------------------------------

export const fetchDaily = (token: string) => requestApi<DailyOverview>('/learning/daily-challenges', token);
export const fetchDailyDetail = (token: string, id: string) =>
  requestApi<DailyDetail>(`/learning/daily-challenges/${encodeURIComponent(id)}`, token);
export const playDaily = (token: string, id: string, clientId: string) =>
  requestApi<GameRound>(`/learning/daily-challenges/${encodeURIComponent(id)}/play`, token, { method: 'POST', body: { clientId } });
export const fetchDailyAdmin = (token: string) => requestApi<DailyAdminOverview>('/learning/daily-challenges/admin', token);
export const previewDaily = (token: string, body: { levels: string[]; game: DailyGame | 'random'; length: DailyLength }) =>
  requestApi<DailyPreview>('/learning/daily-challenges/admin/preview', token, { method: 'POST', body });
export const scheduleDaily = (token: string, body: DailyScheduleRequest) =>
  requestApi<{ challenges: DailyAdminChallenge[] }>('/learning/daily-challenges/admin', token, { method: 'POST', body });
export const cancelDaily = (token: string, id: string) =>
  requestApi<DailyAdminChallenge>(`/learning/daily-challenges/admin/${encodeURIComponent(id)}/cancel`, token, { method: 'POST', body: {} });
