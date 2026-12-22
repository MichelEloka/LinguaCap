/**
 * Calendrier (EVO-153) : lectures de l'élève et du professeur, gardées et relues en direct (EVO-065). Aucune route
 * d'agrégat : chaque écran garde sa source (parcours, rencontres, quiz, défis) ; seule la lecture des rencontres d'une
 * période (`GET /learning/meetings/calendar`) est propre au calendrier. Une source indisponible n'empêche pas les
 * autres de s'afficher : elle est nommée dans un avertissement.
 */
import { useEffect, useMemo, useState } from 'react';
import { requestApi, type Profile } from '../../integration/api';
import { fetchChallenges, type Challenge } from '../../integration/games';
import { linguaKlarQuizzes, type LevelOverview } from '../../integration/live-linguaklar';
import { currentLiveGames, listLiveGames, type LiveCurrentGame, type LiveGameSummary } from '../../integration/live-quiz';
import { useLive, type LiveState } from '../../integration/live';
import { meetingsApi, type MeetingCalendar, type MeetingsToPlan } from '../../integration/meetings';
import type { PathView } from '../../integration/v2';
import type { PlannedEnrollment } from '../pilot/GoalPanel';
import type { LearnerOverview } from '../pilot/staff-kit';
import {
  challengeEvents, currentLiveEvents, enrollmentEvents, hostedLiveEvents, inPeriod, learnerTargetEvents, linguaKlarEvents, meetingEvents,
  minorEvents, pathEvents, teachingEvents, type CalendarEvent,
} from './calendar-model';
import { parisToday, type Period } from './calendar-time';

export interface CalendarData {
  events: CalendarEvent[];
  /** Première lecture des sources principales en cours. */
  loading: boolean;
  /** Sources qui n'ont pas répondu (« les rencontres », « les défis »…). */
  failures: string[];
  reload: () => void;
}

/** Heure courante, rafraîchie toutes les 30 secondes (ligne « maintenant », états en cours ou passés). */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Réponse attendue d'un compte sans accès à la source (403, 404, 409) : rien à afficher, sans avertissement. */
const quiet = (error: unknown) => {
  const status = (error as { status?: number } | null)?.status;
  return status === 403 || status === 404 || status === 409;
};
async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (quiet(error)) return null;
    throw error;
  }
}
const failed = (state: Pick<LiveState<unknown>, 'error' | 'data'>) => Boolean(state.error) && state.data === undefined;

/** Rencontres de la période (élève ou professeur). */
function useMeetingCalendar(token: string, period: Period) {
  return useLive<MeetingCalendar | null>(`calendar:meetings:${period.from}:${period.to}`,
    () => orNull(meetingsApi.calendar(token, period.from, period.to)), { kinds: ['meetings'], minGapMs: 1500 });
}

interface LearnerPlan { path: PathView | null; enrollment: PlannedEnrollment | null }

export function useLearnerCalendar(token: string, profile: Profile, period: Period, now: number): CalendarData {
  const plan = useLive<LearnerPlan>('calendar:plan', async () => {
    const path = await orNull(requestApi<PathView | null>('/learning/path', token));
    if (path) return { path, enrollment: null };
    return { path: null, enrollment: await orNull(requestApi<PlannedEnrollment | null>('/learning/enrollment', token)) };
  }, { kinds: ['path', 'learner', 'contracts'], minGapMs: 1500 });
  const meetings = useMeetingCalendar(token, period);
  const level = useLive<LevelOverview | null>('calendar:linguaklar', () => orNull(linguaKlarQuizzes(token)), { kinds: ['live', 'notifications'] });
  const live = useLive<LiveCurrentGame[]>('calendar:live-current', () => currentLiveGames(token).then((answer) => answer.games), { kinds: ['live'] });
  const challenges = useLive<Challenge[]>('calendar:challenges:learner', () => Promise.all([
    fetchChallenges(token, 'received', 'open'), fetchChallenges(token, 'sent', 'open'),
  ]).then(([received, sent]) => [...received.challenges, ...sent.challenges]), { kinds: ['games'] });

  const events = useMemo(() => {
    const today = parisToday(new Date(now));
    const all: CalendarEvent[] = [];
    if (plan.data?.path) all.push(...pathEvents(plan.data.path, today));
    else if (plan.data?.enrollment) all.push(...enrollmentEvents(plan.data.enrollment.sessions, plan.data.enrollment.levelCode, today));
    if (meetings.data) all.push(...meetingEvents(meetings.data, 'learner', now));
    if (level.data) all.push(...linguaKlarEvents(level.data, period, now));
    if (live.data) all.push(...currentLiveEvents(live.data, now));
    if (challenges.data) all.push(...challengeEvents(challenges.data, now));
    all.push(...minorEvents(profile.minor, today));
    return inPeriod(all, period);
  }, [plan.data, meetings.data, level.data, live.data, challenges.data, profile.minor, period, now]);

  const failures = [
    ...(failed(plan) ? ['le planning'] : []), ...(failed(meetings) ? ['les rencontres'] : []),
    ...(failed(level) ? ['les quiz LinguaKlar'] : []), ...(failed(live) ? ['les quiz en direct'] : []), ...(failed(challenges) ? ['les défis'] : []),
  ];
  return {
    events, failures,
    loading: (plan.data === undefined && !plan.error) || (meetings.data === undefined && !meetings.error),
    reload: () => { for (const source of [plan, meetings, level, live, challenges]) void source.reload(); },
  };
}

export interface TeacherCalendarData extends CalendarData { toPlan: MeetingsToPlan | null }

export function useTeacherCalendar(token: string, profile: Profile, period: Period, now: number): TeacherCalendarData {
  const meetings = useMeetingCalendar(token, period);
  // Même lecture que le bandeau de l'accueil (EVO-143) : élèves sans rencontre prévue dans les sept jours.
  const toPlan = useLive<MeetingsToPlan>('meetings:to-plan', () => meetingsApi.toPlan(token), { kinds: ['meetings', 'learner'], minGapMs: 1500 });
  const games = useLive<LiveGameSummary[]>('calendar:live-games', () => listLiveGames(token).then((answer) => answer.games), { kinds: ['live'] });
  const challenges = useLive<Challenge[]>('calendar:challenges:teacher', () => fetchChallenges(token, 'sent', 'open')
    .then((answer) => answer.challenges), { kinds: ['games'] });
  const overview = useLive<{ learners: LearnerOverview[] } | null>('calendar:overview', () => orNull(requestApi<{ learners: LearnerOverview[] }>('/tracking/overview', token)),
    { kinds: ['learner', 'path', 'contracts'], minGapMs: 3_000 });

  const events = useMemo(() => {
    const today = parisToday(new Date(now));
    const all: CalendarEvent[] = [];
    if (meetings.data) all.push(...meetingEvents(meetings.data, 'teacher', now));
    if (games.data) all.push(...hostedLiveEvents(games.data, now));
    if (challenges.data) all.push(...challengeEvents(challenges.data, now));
    all.push(...teachingEvents(profile.teaching, today));
    const learners = (overview.data?.learners ?? []).filter((learner) => learner.profile.teacherId === profile.id);
    all.push(...learnerTargetEvents(learners.map((learner) => {
      const path = learner.learning?.path ?? null;
      return {
        learnerId: learner.learnerId, name: learner.profile.displayName,
        targetDate: path?.status === 'active' ? path.targetDate : null, targetLevel: path?.targetLevel ?? null,
      };
    }), today));
    return inPeriod(all, period);
  }, [meetings.data, games.data, challenges.data, overview.data, profile.teaching, profile.id, period, now]);

  const failures = [
    ...(failed(meetings) ? ['les rencontres'] : []), ...(failed(games) ? ['les quiz en direct'] : []), ...(failed(challenges) ? ['les défis'] : []),
    ...(failed(overview) ? ['les dates visées de vos élèves'] : []),
  ];
  return {
    events, failures, toPlan: toPlan.data ?? null,
    loading: meetings.data === undefined && !meetings.error,
    reload: () => { for (const source of [meetings, toPlan, games, challenges, overview]) void source.reload(); },
  };
}
