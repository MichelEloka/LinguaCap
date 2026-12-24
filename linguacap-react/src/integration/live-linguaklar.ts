/**
 * Quiz « LinguaKlar » ouverts à tout un niveau (EVO-140) et parties rapides entre élèves du même niveau (EVO-141), aux
 * formes de contracts/openapi.json (schémas `LiveLevel*`, `LiveRankings`, `LiveMatch*`). Une partie se joue ensuite
 * comme un quiz en direct (`/live/games/{id}`, écran du joueur), sans animateur : les étapes avancent seules.
 *
 * - Calendrier : lundi, mercredi et vendredi à 19 h (heure de Paris), 10 questions de 20 s, salle ouverte et invitations
 *   15 minutes avant ; rejouable seul pendant 7 jours par qui a manqué le direct (classements séparés).
 * - Partie rapide : 2 à 4 joueurs, 10 questions de 15 s ; seul, les élèves connectés du niveau sont invités tout de suite,
 *   les autres par notification après 30 s ; après 2 minutes, partie contre le parcours enregistré d'un vrai joueur.
 * - EVO-154/155 : longueur choisie par le lanceur (5, 10 ou 20 questions), défi en direct d'un camarade (salle privée à
 *   deux, 2 minutes pour accepter, niveau le plus bas des deux), quiz en solo ; état public enrichi (`LiveState.live`).
 */
import { activeLocale } from '../i18n/locale';
import { requestApi } from './api';
import type { LiveQuestion, LivePlayerView } from './live-quiz';
import type { LiveGame } from './live-race';

export type LevelQuizStatus = 'scheduled' | 'open' | 'running' | 'finished' | 'cancelled';

export interface LevelSchedule {
  days: ('monday' | 'wednesday' | 'friday')[]; time: string; zone: string; questionCount: number; questionSeconds: number;
  opensMinutesBefore: number; replayDays: number;
}
export interface LevelReplay { available: boolean; until: string | null; gameId: string | null; status: 'playing' | 'finished' | null }
export interface LevelGame {
  id: string; title: string; levelCode: string; status: LevelQuizStatus; startsAt: string; opensAt: string; finishedAt: string | null;
  questionCount: number; players: number; scheduled: boolean; joined: boolean; canJoin: boolean; replay: LevelReplay;
}
export interface LevelOverview {
  levelCode: string | null; schedule: LevelSchedule; nextSlotAt: string | null; nextOpensAt: string | null; games: LevelGame[];
}
export interface RankingRow { rank: number; name: string; score: number; correct: number; me: boolean }
export interface Ranking { players: number; top: RankingRow[]; me: RankingRow | null }
export interface LevelRankings {
  id: string; title: string; levelCode: string; status: LevelQuizStatus; startsAt: string; finishedAt: string | null;
  live: Ranking; replays: Ranking;
}
export interface LevelAdminGame {
  id: string; title: string; levelCode: string; status: LevelQuizStatus; startsAt: string; scheduled: boolean; questionCount: number;
  questionSeconds: number; players: number; replays: number; canCancel: boolean;
}
export interface LevelAdmin { levels: string[]; schedule: LevelSchedule; nextSlotAt: string; games: LevelAdminGame[] }
export interface LevelCreate {
  levelCode: string; title?: string; startsAt: string; questionCount?: number; questionSeconds?: number; questions?: LiveQuestion[];
  clientId?: string;
}

export type MatchStatus = 'waiting' | 'started' | 'cancelled' | 'expired' | 'declined' | 'missed';
export type MatchStage = 'searching' | 'online' | 'offline' | 'ghost' | 'filling' | 'invited' | 'started' | 'cancelled' | 'expired'
  | 'declined' | 'missed';
/** Sorte de salle : partie rapide (2 à 4 élèves du niveau), défi en direct (un camarade, à deux), solo (quiz seul). */
export type MatchKind = 'quick' | 'duel' | 'solo';
/** L'autre élève d'un défi en direct : invitee vu par le lanceur, launcher vu par le camarade défié. */
export interface MatchOpponent { id: string; name: string; role: 'invitee' | 'launcher' }
export interface LiveMatch {
  id: string; levelCode: string; status: MatchStatus; stage: MatchStage; players: { name: string; me: boolean }[]; present: number;
  minPlayers: number; maxPlayers: number; questionCount: number; questionSeconds: number; createdAt: string; serverTime: string;
  startsAt: string | null; offlineInvitesAt: string | null; ghostAt: string | null; ghostAvailable: boolean; gameId: string | null;
  againstRecordedRun: boolean; invited: 'online' | 'offline' | null; presenceSeconds: number;
  kind: MatchKind; opponent: MatchOpponent | null; acceptBy: string | null;
  /**
   * Jeu de la salle (EVO-154) : le quiz, ou un jeu d'Apprentissage (`/learning/live/matches`) : questionCount porte alors
   * le nombre d'éléments du tirage, questionSeconds vaut 0, gameId reste null (la course se lit par /race) et
   * raceSeconds donne la durée de la course (60 s chronométrées, 5 minutes sinon).
   */
  game: LiveGame; raceSeconds?: number;
}
export type MatchInvitationState = 'open' | 'full' | 'ended' | 'joined';
export type DuelStatus = 'waiting' | 'started' | 'declined' | 'missed' | 'cancelled' | 'expired';
export interface LiveMatchInvitation {
  id: string; levelCode: string; state: MatchInvitationState; present: number; maxPlayers: number; gameId: string | null;
  kind: 'quick' | 'duel'; questionCount: number; questionSeconds: number; launcherName: string | null; acceptBy: string | null;
  duelStatus: DuelStatus | null; serverTime: string;
  /** Jeux d'Apprentissage (EVO-154) : jeu et durée de la course ; absents pour le quiz. */
  game?: LiveGame; raceSeconds?: number;
}

/** EVO-155 : longueur d'un quiz choisie par le lanceur (les quiz LinguaKlar des trois soirs gardent celle de l'équipe). */
export const QUIZ_LENGTHS = [5, 10, 20] as const;
export type QuizLength = typeof QUIZ_LENGTHS[number];
export const quizLengthLabels: Record<QuizLength, { label: string; hint: string }> = {
  5: { label: 'Court', hint: '5 questions, 2 min environ' },
  10: { label: 'Normal', hint: '10 questions, 4 min environ' },
  20: { label: 'Long', hint: '20 questions, 8 min environ' },
};
export const quizLength = (value: string | number | null | undefined): QuizLength => {
  const length = Number(value);
  return (QUIZ_LENGTHS as readonly number[]).includes(length) ? length as QuizLength : 10;
};
/** Défi en direct : 2 minutes pour accepter. */
export const DUEL_ACCEPT_MS = 2 * 60_000;

/** Battement de la salle d'attente : toutes les 3 s (20 s sans nouvelles : le joueur a quitté la salle). */
export const MATCH_HEARTBEAT_MS = 3000;

export const levelStatusLabels: Record<LevelQuizStatus, string> = {
  scheduled: 'Programmé', open: 'Salle ouverte', running: 'En cours', finished: 'Terminé', cancelled: 'Annulé',
};
export const scheduleDayNames: Record<LevelSchedule['days'][number], string> = { monday: 'lundi', wednesday: 'mercredi', friday: 'vendredi' };

/** Jours du calendrier : « lundi, mercredi et vendredi » (traduits d'un bloc, comme l'heure, dans les phrases). */
export function scheduleDays(schedule: LevelSchedule): string {
  const days = schedule.days.map((day) => scheduleDayNames[day]);
  return days.length > 1 ? `${days.slice(0, -1).join(', ')} et ${days[days.length - 1]}` : days[0] ?? '';
}

/** Heure du calendrier (heure de Paris) : « 19 h », « 19 h 30 ». */
export function scheduleHour(schedule: LevelSchedule): string {
  const [hours, minutes] = schedule.time.split(':');
  return minutes && minutes !== '00' ? `${Number(hours)} h ${minutes}` : `${Number(hours)} h`;
}

/** Date et heure de Paris : « lundi 4 janvier à 19 h » (« 19 h 30 »). */
export function parisWhen(iso: string): string {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  // Interface anglaise (EVO-147) : « Friday 25 December at 19:00 » (le jour est déjà mis en forme en anglais).
  return activeLocale() === 'en' ? `${day} at ${parisHour(iso)}` : `${day} à ${parisHour(iso)}`;
}

/** Heure de Paris : « 19 h », « 18 h 05 » ; « 19:00 », « 18:05 » dans l'interface anglaise. */
export function parisHour(iso: string): string {
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  if (activeLocale() === 'en') return `${String(hour).padStart(2, '0')}:${minute}`;
  return minute === '00' ? `${hour} h` : `${hour} h ${minute}`;
}

/** Jour de Paris d'un instant, au format des champs de date : « 2027-01-04 ». */
export function parisDate(at: Date | string | number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
}

/** Écart de Paris avec UTC à cet instant, en millisecondes (heure d'hiver : 1 h, d'été : 2 h). */
function parisOffset(at: number): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: 'numeric',
    day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(at));
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? '0');
  return Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second')) - Math.floor(at / 1000) * 1000;
}

/** Date et heure de Paris saisies (« 2027-01-04 », « 19:00 ») en instant ISO (UTC), changement d'heure compris ; null si illisibles. */
export function parisToIso(date: string, time: string): string | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const clock = /^(\d{2}):(\d{2})$/.exec(time);
  if (!day || !clock) return null;
  const wall = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]), Number(clock[1]), Number(clock[2]));
  let at = wall - parisOffset(wall);
  at = wall - parisOffset(at);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** Durée restante lisible : « 2 min 05 s », « 45 s ». */
export function remainingText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes} min ${String(seconds).padStart(2, '0')} s` : `${seconds} s`;
}

// ——— Quiz LinguaKlar (élève) ———

export const linguaKlarQuizzes = (token: string) => requestApi<LevelOverview>('/live/linguaklar', token);
export const joinLinguaKlarQuiz = (token: string, gameId: string) =>
  requestApi<LivePlayerView>(`/live/linguaklar/${gameId}/join`, token, { method: 'POST', body: {} });
export const replayLinguaKlarQuiz = (token: string, gameId: string) =>
  requestApi<LivePlayerView>(`/live/linguaklar/${gameId}/replay`, token, { method: 'POST', body: {} });
export const linguaKlarRankings = (token: string, gameId: string) =>
  requestApi<LevelRankings>(`/live/linguaklar/${gameId}/rankings`, token);

// ——— Quiz LinguaKlar (administration, droit quizzes.linguaklar) ———

export const linguaKlarAdmin = (token: string) => requestApi<LevelAdmin>('/live/linguaklar/admin', token);
export const previewLinguaKlarQuiz = (token: string, request: { levelCode: string; questionCount?: number; questionSeconds?: number }) =>
  requestApi<{ questions: LiveQuestion[] }>('/live/linguaklar/admin/preview', token, { method: 'POST', body: request });
export const scheduleLinguaKlarQuiz = (token: string, request: LevelCreate) =>
  requestApi<LevelAdminGame>('/live/linguaklar/admin', token, { method: 'POST', body: request });
export const cancelLinguaKlarQuiz = (token: string, gameId: string) =>
  requestApi<LevelAdminGame>(`/live/linguaklar/admin/${gameId}/cancel`, token, { method: 'POST', body: {} });

// ——— Parties rapides ———

/** Partie rapide (rejoint une salle du niveau ou en lance une) ou, avec opponentId, défi en direct à ce camarade. */
export const launchMatch = (token: string, clientId: string, options: { questionCount?: QuizLength; opponentId?: string } = {}) =>
  requestApi<LiveMatch>('/live/matches', token, { method: 'POST', body: { clientId, ...options } });
export const startSoloQuiz = (token: string, clientId: string, questionCount: QuizLength) =>
  requestApi<LiveMatch>('/live/matches/solo', token, { method: 'POST', body: { clientId, questionCount } });
export const declineMatch = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/live/matches/${matchId}/decline`, token, { method: 'POST', body: {} });
export const readMatch = (token: string, matchId: string) => requestApi<LiveMatch>(`/live/matches/${matchId}`, token);
export const waitMatch = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/live/matches/${matchId}/wait`, token, { method: 'POST', body: {} });
export const joinMatch = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/live/matches/${matchId}/join`, token, { method: 'POST', body: {} });
export const leaveMatch = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/live/matches/${matchId}/leave`, token, { method: 'POST', body: {} });
export const playRecordedRun = (token: string, matchId: string) =>
  requestApi<LiveMatch>(`/live/matches/${matchId}/ghost`, token, { method: 'POST', body: {} });
export const matchInvitation = (token: string, matchId: string) =>
  requestApi<LiveMatchInvitation>(`/live/matches/${matchId}/invitation`, token);

/** Liens des invitations (avis et notifications) : `/espace/jeux/quiz-linguaklar?partie=<id>`, `/espace/jeux/partie-rapide?invitation=<id>`. */
export const levelQuizPath = (gameId?: string) => `/espace/jeux/quiz-linguaklar${gameId ? `?partie=${gameId}` : ''}`;
export const quickMatchPath = (matchId?: string) => `/espace/jeux/partie-rapide${matchId ? `?invitation=${matchId}` : ''}`;
/**
 * Page « Partie rapide » et ses lancements directs (EVO-154/155) : `jeu` (quiz par défaut), `longueur` (5, 10, 20),
 * `defi=<camarade>` (défi en direct), `solo=1` (quiz seul), `lancer=1` (partie rapide tout de suite : « Rejouer »).
 */
export function livePlayPath(options: { game?: string; length?: number; opponentId?: string; solo?: boolean; launch?: boolean } = {}) {
  const query = new URLSearchParams();
  if (options.game && options.game !== 'quiz') query.set('jeu', options.game);
  if (options.length) query.set('longueur', String(options.length));
  if (options.opponentId) query.set('defi', options.opponentId);
  if (options.solo) query.set('solo', '1');
  if (options.launch) query.set('lancer', '1');
  const suffix = query.toString();
  return `/espace/jeux/partie-rapide${suffix ? `?${suffix}` : ''}`;
}
