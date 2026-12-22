/**
 * Quiz « LinguaKlar » ouverts à tout un niveau (EVO-140) et parties rapides entre élèves du même niveau (EVO-141), aux
 * formes de contracts/openapi.json (schémas `LiveLevel*`, `LiveRankings`, `LiveMatch*`). Une partie se joue ensuite
 * comme un quiz en direct (`/live/games/{id}`, écran du joueur), sans animateur : les étapes avancent seules.
 *
 * - Calendrier : lundi, mercredi et vendredi à 19 h (heure de Paris), 10 questions de 20 s, salle ouverte et invitations
 *   15 minutes avant ; rejouable seul pendant 7 jours par qui a manqué le direct (classements séparés).
 * - Partie rapide : 2 à 4 joueurs, 10 questions de 15 s ; seul, les élèves connectés du niveau sont invités tout de suite,
 *   les autres par notification après 30 s ; après 2 minutes, partie contre le parcours enregistré d'un vrai joueur.
 */
import { requestApi } from './api';
import type { LiveQuestion, LivePlayerView } from './live-quiz';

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

export type MatchStatus = 'waiting' | 'started' | 'cancelled' | 'expired';
export type MatchStage = 'searching' | 'online' | 'offline' | 'ghost' | 'filling' | 'started' | 'cancelled' | 'expired';
export interface LiveMatch {
  id: string; levelCode: string; status: MatchStatus; stage: MatchStage; players: { name: string; me: boolean }[]; present: number;
  minPlayers: number; maxPlayers: number; questionCount: number; questionSeconds: number; createdAt: string; serverTime: string;
  startsAt: string | null; offlineInvitesAt: string | null; ghostAt: string | null; ghostAvailable: boolean; gameId: string | null;
  againstRecordedRun: boolean; invited: 'online' | 'offline' | null; presenceSeconds: number;
}
export type MatchInvitationState = 'open' | 'full' | 'ended' | 'joined';
export interface LiveMatchInvitation {
  id: string; levelCode: string; state: MatchInvitationState; present: number; maxPlayers: number; gameId: string | null;
}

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
  return `${day} à ${parisHour(iso)}`;
}

/** Heure de Paris : « 19 h », « 18 h 05 ». */
export function parisHour(iso: string): string {
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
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

export const launchMatch = (token: string, clientId: string) =>
  requestApi<LiveMatch>('/live/matches', token, { method: 'POST', body: { clientId } });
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
