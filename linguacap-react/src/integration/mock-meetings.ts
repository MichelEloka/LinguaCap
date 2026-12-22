/*
 * Simulateur · rencontres en ligne prof-élève (EVO-137), aux formes de meetings.ts, branché par mock-api.ts (routes
 * d'extension). Mêmes règles que le service (MeetingRules.java, MeetingResource.java) : l'élève accompagné et son
 * professeur référent sont les deux parties ; l'un propose (première rencontre, fréquence, jour, heure de Paris, durée),
 * l'autre accepte ou propose autre chose ; déplacement, annulation (motif facultatif), suspension, reprise et arrêt ;
 * lien de visio d'un service connu donné par le professeur ; présence et compte rendu après le début ; rencontres
 * régulières créées huit semaines à l'avance ; avis à l'autre partie (cloche, catégorie meeting).
 *
 * Données d'exemple : Yanis Benali a des rencontres chaque semaine avec M. Weber (trois passées, dont une avec compte
 * rendu et une absence ; les suivantes à venir, lien Google Meet de la série) ; Awa Diallo propose des rencontres à
 * M. Weber (en attente de sa réponse) ; Nora Lefèvre, contrat signé, n'a encore aucune rencontre (invitation). Bandeau du
 * professeur (EVO-143) : Awa, Léa et Nora n'ont aucune rencontre prévue dans les sept jours. Calendrier (EVO-153) : les
 * rencontres d'une période et les rencontres régulières annoncées au-delà des huit semaines.
 */
import {
  conflict, extensionState, forbidden, IDS, invalid, newId, notFound, readable, state as mockState, userById, UUID,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { notify } from './mock-exchanges';
import {
  addParisDays, checkMeetingLink, LINK_REFUSAL, meetingMoment, meetingServiceOf, parisInstant, parisParts, parisToday,
  rhythmText, type CalendarMeeting, type LearnerMeetings, type Meeting, type MeetingAgenda, type MeetingCalendar, type MeetingFrequency,
  type MeetingParty, type MeetingPlanState, type MeetingSeries, type MeetingsToPlan, type MeetingStatus, type MeetingTerms,
  type MeetingToPlan, type ProjectedMeeting,
} from './meetings';

interface TermsRec { firstAt: string | null; frequency: MeetingFrequency; weekday: number | null; time: string | null; durationMinutes: number }
interface SeriesRec {
  id: string; learnerId: string; teacherId: string; status: MeetingSeries['status']; terms: TermsRec | null; link: string | null;
  nextSequence: number; nextDate: string | null;
  proposal: { terms: TermsRec; link: string | null; proposedBy: MeetingParty; proposedAt: string; note: string | null } | null;
  pausedAt: string | null; pauseReason: string | null; stoppedAt: string | null; stopCause: MeetingSeries['stopCause']; stopReason: string | null;
  createdAt: string;
}
interface MeetingRec {
  id: string; seriesId: string; learnerId: string; teacherId: string; sequence: number; startsAt: string; durationMinutes: number;
  status: MeetingStatus; link: string | null; movedFrom: string | null; moveReason: string | null; cancelReason: string | null;
  report: string | null; reportedAt: string | null;
}
interface Data { series: SeriesRec[]; meetings: MeetingRec[] }

const HORIZON_DAYS = 56;
const PLAN_AHEAD_DAYS = 7;
const DAY = 86_400_000;
const STEPS: Record<MeetingFrequency, number> = { once: 0, weekly: 7, biweekly: 14, monthly: 28 };
const nowMs = () => Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const endOf = (meeting: MeetingRec) => new Date(meeting.startsAt).getTime() + meeting.durationMinutes * 60_000;
const at = (day: string, time: string) => parisInstant(day, time);
const weekdayOf = (day: string) => parisParts(`${day}T12:00:00Z`).weekday;
const mondayOf = (day: string) => addParisDays(day, 1 - weekdayOf(day));

const data = () => extensionState<Data>('meetings', seed);

function seed(): Data {
  const today = parisToday();
  const tomorrow = addParisDays(today, 1);
  const weekday = weekdayOf(tomorrow);
  const created = iso(nowMs() - 30 * DAY);
  const yanis: SeriesRec = {
    id: newId(), learnerId: IDS.yanis, teacherId: IDS.weber, status: 'active',
    terms: { firstAt: at(addParisDays(tomorrow, -21), '18:00'), frequency: 'weekly', weekday, time: '18:00', durationMinutes: 45 },
    link: 'https://meet.google.com/lkr-yanis-wbr', nextSequence: 3, nextDate: tomorrow, proposal: null, pausedAt: null, pauseReason: null,
    stoppedAt: null, stopCause: null, stopReason: null, createdAt: created,
  };
  const past = (sequence: number, back: number, status: MeetingStatus, report: string | null): MeetingRec => ({
    id: newId(), seriesId: yanis.id, learnerId: IDS.yanis, teacherId: IDS.weber, sequence, startsAt: at(addParisDays(tomorrow, -back), '18:00'),
    durationMinutes: 45, status, link: null, movedFrom: null, moveReason: null, cancelReason: null, report,
    reportedAt: status === 'planned' ? null : iso(new Date(at(addParisDays(tomorrow, -back), '19:00')).getTime()),
  });
  const awa: SeriesRec = {
    id: newId(), learnerId: IDS.awa, teacherId: IDS.weber, status: 'proposed', terms: null, link: null, nextSequence: 0, nextDate: null,
    proposal: {
      terms: { firstAt: at(addParisDays(today, 3), '17:30'), frequency: 'weekly', weekday: weekdayOf(addParisDays(today, 3)), time: '17:30', durationMinutes: 30 },
      link: null, proposedBy: 'learner', proposedAt: iso(nowMs() - 2 * 3_600_000), note: 'Après mes cours, si possible.',
    },
    pausedAt: null, pauseReason: null, stoppedAt: null, stopCause: null, stopReason: null, createdAt: iso(nowMs() - 2 * 3_600_000),
  };
  const state: Data = {
    series: [yanis, awa],
    meetings: [
      past(0, 21, 'held', 'Points travaillés : se présenter, les nombres jusqu’à 100. À revoir : la conjugaison de sein et haben.'),
      past(1, 14, 'held', null),
      past(2, 7, 'absent', null),
    ],
  };
  topUp(state, yanis);
  return state;
}

// --- Règles ----------------------------------------------------------------------------------------------------------------

function topUp(state: Data, series: SeriesRec) {
  const terms = series.terms;
  if (series.status !== 'active' || !terms || terms.frequency === 'once' || !series.nextDate || !terms.time) return;
  const limit = nowMs() + HORIZON_DAYS * DAY;
  let day = series.nextDate;
  let sequence = series.nextSequence;
  for (let count = 0; new Date(at(day, terms.time)).getTime() <= limit && count < 20; count++) {
    const startsAt = at(day, terms.time);
    if (new Date(startsAt).getTime() > nowMs() && !state.meetings.some((meeting) => meeting.seriesId === series.id && meeting.sequence === sequence)) {
      state.meetings.push(meetingRec(series, sequence, startsAt, terms.durationMinutes));
    }
    sequence++;
    day = addParisDays(day, STEPS[terms.frequency]);
  }
  series.nextSequence = sequence;
  series.nextDate = day;
}

const meetingRec = (series: SeriesRec, sequence: number, startsAt: string, durationMinutes: number): MeetingRec => ({
  id: newId(), seriesId: series.id, learnerId: series.learnerId, teacherId: series.teacherId, sequence, startsAt, durationMinutes,
  status: 'planned', link: null, movedFrom: null, moveReason: null, cancelReason: null, report: null, reportedAt: null,
});

function firstRecurring(terms: TermsRec): string | null {
  if (terms.frequency === 'once' || !terms.weekday || !terms.time) return null;
  if (terms.firstAt) {
    const firstDay = parisParts(terms.firstAt).day;
    return addParisDays(mondayOf(firstDay), STEPS[terms.frequency] + terms.weekday - 1);
  }
  return nextWeekday(terms.weekday, terms.time);
}

function nextWeekday(weekday: number, time: string) {
  const today = parisToday();
  let day = addParisDays(today, (weekday - weekdayOf(today) + 7) % 7);
  if (new Date(at(day, time)).getTime() <= nowMs()) day = addParisDays(day, 7);
  return day;
}

function checkTime(value: unknown) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw invalid('Indiquez l’heure au format HH:MM.');
  const minutes = Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  if (minutes % 5 !== 0 || minutes < 6 * 60 || minutes > 23 * 60) throw invalid('Choisissez une heure entre 6 h et 23 h, par pas de 5 minutes.');
  return value;
}
function checkStart(date: unknown, time: unknown) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T12:00:00Z`).getTime())
    || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw invalid('Indiquez le jour au format AAAA-MM-JJ.');
  }
  const startsAt = at(date, checkTime(time));
  if (new Date(startsAt).getTime() <= nowMs()) throw invalid('Choisissez un moment à venir.');
  if (new Date(startsAt).getTime() > nowMs() + 366 * DAY) throw invalid('Choisissez un moment dans l’année qui vient.');
  return startsAt;
}
function checkDuration(value: unknown) {
  if (value !== 30 && value !== 45 && value !== 60) throw invalid('La durée d’une rencontre est de 30, 45 ou 60 minutes.');
  return value;
}
function checkText(value: unknown, max: number, message: string) {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (value.trim().length > max) throw invalid(message);
  return value.trim();
}
const checkNote = (value: unknown) => checkText(value, 500, 'Le message tient en 500 caractères au plus.');
function checkLink(value: unknown) {
  if (value !== null && value !== undefined && typeof value !== 'string') throw invalid(LINK_REFUSAL);
  const result = checkMeetingLink(typeof value === 'string' ? value : '');
  if (result.error) throw invalid(result.error);
  return result.link;
}
function checkTerms(body: Json): TermsRec {
  const frequency = body.frequency;
  if (frequency !== 'once' && frequency !== 'weekly' && frequency !== 'biweekly' && frequency !== 'monthly') {
    throw invalid('Choisissez la fréquence : une seule rencontre, chaque semaine, toutes les deux semaines ou chaque mois.');
  }
  const durationMinutes = checkDuration(body.durationMinutes);
  const hasFirst = (typeof body.firstDate === 'string' && body.firstDate.trim() !== '') || (typeof body.firstTime === 'string' && body.firstTime.trim() !== '');
  const firstAt = hasFirst ? checkStart(body.firstDate, body.firstTime) : null;
  if (frequency === 'once') {
    if (!firstAt) throw invalid('Indiquez le jour et l’heure de la rencontre.');
    return { firstAt, frequency, weekday: null, time: null, durationMinutes };
  }
  const weekday = body.weekday;
  if (typeof weekday !== 'number' || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) throw invalid('Choisissez le jour des rencontres régulières.');
  return { firstAt, frequency, weekday, time: checkTime(body.time), durationMinutes };
}

// --- Droits ----------------------------------------------------------------------------------------------------------------

interface Viewer { actor: UserRec; learner: UserRec; party: MeetingParty | null }
function viewerOf(actor: UserRec, learnerId: string): Viewer {
  const learner = readable(actor, learnerId);
  const party: MeetingParty | null = actor.id === learner.id ? (learner.teacherId ? 'learner' : null)
    : actor.role === 'teacher' && learner.teacherId === actor.id ? 'teacher' : null;
  return { actor, learner, party };
}
function requireParty(viewer: Viewer): MeetingParty {
  if (!viewer.party) throw forbidden('Seuls l’élève et son professeur référent organisent leurs rencontres.');
  return viewer.party;
}
const liveOf = (state: Data, learnerId: string) => state.series.find((series) => series.learnerId === learnerId && series.status !== 'stopped');

/** Série avec un autre professeur que le référent actuel : arrêtée ; sinon rencontres régulières complétées. */
function reconcile(state: Data, learner: UserRec) {
  const live = liveOf(state, learner.id);
  if (!live) return;
  if (live.teacherId !== learner.teacherId) {
    deleteUpcoming(state, live);
    Object.assign(live, { status: 'stopped', stopCause: 'teacher_changed', stoppedAt: iso(nowMs()), nextDate: null, proposal: null });
    return;
  }
  topUp(state, live);
}
function deleteUpcoming(state: Data, series: SeriesRec) {
  state.meetings = state.meetings.filter((meeting) => meeting.seriesId !== series.id || meeting.status !== 'planned'
    || new Date(meeting.startsAt).getTime() <= nowMs());
}
function liveSeries(state: Data, seriesId: string) {
  const series = state.series.find((item) => item.id === seriesId);
  if (!series) throw notFound('Série de rencontres introuvable.');
  if (series.status === 'stopped') throw conflict('Cette série de rencontres est arrêtée.');
  return series;
}
function contextOfSeries(actor: UserRec, seriesId: string) {
  const state = data();
  const found = state.series.find((item) => item.id === seriesId);
  if (!found) throw notFound('Série de rencontres introuvable.');
  const viewer = viewerOf(actor, found.learnerId);
  reconcile(state, viewer.learner);
  return { state, viewer, series: liveSeries(state, seriesId) };
}
function contextOfMeeting(actor: UserRec, meetingId: string) {
  const state = data();
  const meeting = state.meetings.find((item) => item.id === meetingId);
  if (!meeting) throw notFound('Rencontre introuvable.');
  const viewer = viewerOf(actor, meeting.learnerId);
  reconcile(state, viewer.learner);
  return { state, viewer, meeting };
}
function liveMeetingSeries(state: Data, meeting: MeetingRec) {
  const series = state.series.find((item) => item.id === meeting.seriesId);
  if (!series || series.status === 'stopped') throw conflict('Cette série de rencontres est arrêtée.');
  return series;
}

// --- Avis --------------------------------------------------------------------------------------------------------------------

const shortName = (user: UserRec | undefined, fallback: string) => {
  if (!user) return fallback;
  const [first, ...rest] = user.displayName.split(' ');
  return user.role === 'learner' && rest.length ? `${first} ${rest[rest.length - 1][0]}.` : user.displayName;
};
/** Avis à l'autre partie de l'auteur (jamais à l'auteur). */
function tell(viewer: Viewer, series: { learnerId: string; teacherId: string }, kind: string, title: string, body: (who: string) => string) {
  const learner = userById(series.learnerId);
  const teacher = userById(series.teacherId);
  if (viewer.actor.id !== series.learnerId) notify(series.learnerId, kind, title, body(shortName(teacher, 'Votre professeur')), '/espace/rencontres', series.learnerId);
  if (viewer.actor.id !== series.teacherId) {
    notify(series.teacherId, kind, title, body(shortName(learner, 'Votre élève')), `/espace/eleves/${series.learnerId}?onglet=rencontres`, series.learnerId);
  }
}

// --- Vues ----------------------------------------------------------------------------------------------------------------------

const termsView = (terms: TermsRec, link: string | null): MeetingTerms => ({ ...terms, link, service: meetingServiceOf(link) });

function seriesView(series: SeriesRec, party: MeetingParty | null, canPropose: boolean): MeetingSeries {
  const live = series.status !== 'stopped';
  return {
    id: series.id, learnerId: series.learnerId, teacherId: series.teacherId, status: series.status,
    terms: series.terms ? termsView(series.terms, series.link) : null, link: series.link, service: meetingServiceOf(series.link),
    proposal: series.proposal ? {
      terms: termsView(series.proposal.terms, series.proposal.link), proposedBy: series.proposal.proposedBy, proposedAt: series.proposal.proposedAt,
      note: series.proposal.note, canAccept: live && party !== null && party !== series.proposal.proposedBy, mine: party === series.proposal.proposedBy,
    } : null,
    pausedAt: series.pausedAt, pauseReason: series.pauseReason, stoppedAt: series.stoppedAt, stopCause: series.stopCause, stopReason: series.stopReason,
    createdAt: series.createdAt, canPropose: live && canPropose, canManage: live && party !== null, canEditLink: live && party === 'teacher',
  };
}

function meetingView(meeting: MeetingRec, series: SeriesRec | undefined, party: MeetingParty | null): Meeting {
  const link = meeting.link ?? series?.link ?? null;
  const start = new Date(meeting.startsAt).getTime();
  const changeable = Boolean(series) && party !== null && meeting.status === 'planned' && start > nowMs();
  return {
    id: meeting.id, seriesId: meeting.seriesId, sequence: meeting.sequence, startsAt: meeting.startsAt, endsAt: iso(endOf(meeting)),
    durationMinutes: meeting.durationMinutes, status: meeting.status, link: meeting.status === 'planned' ? link : null,
    service: meetingServiceOf(link), ownLink: meeting.link !== null, movedFrom: meeting.movedFrom, moveReason: meeting.moveReason,
    cancelReason: meeting.cancelReason, report: meeting.report, reportedAt: meeting.reportedAt, canMove: changeable, canCancel: changeable,
    canReport: party === 'teacher' && start <= nowMs(),
    canEditLink: party === 'teacher' && Boolean(series) && meeting.status === 'planned' && endOf(meeting) > nowMs(),
  };
}

function stats(meetings: MeetingRec[]) {
  const now = nowMs();
  const pastOnes = meetings.filter((meeting) => new Date(meeting.startsAt).getTime() <= now);
  const held = pastOnes.filter((meeting) => meeting.status === 'held');
  const thisMonday = mondayOf(parisToday());
  const windowStart = addParisDays(thisMonday, -49);
  const first = pastOnes.map((meeting) => meeting.startsAt).sort()[0];
  let weeks = 0;
  if (first) {
    const firstMonday = mondayOf(parisParts(first).day);
    const from = firstMonday > windowStart ? firstMonday : windowStart;
    weeks = Math.round((new Date(`${thisMonday}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / (7 * DAY)) + 1;
  }
  const weeksHeld = new Set(held.map((meeting) => mondayOf(parisParts(meeting.startsAt).day)).filter((monday) => monday >= windowStart));
  const last = held.map((meeting) => meeting.startsAt).sort().pop() ?? null;
  return {
    held: held.length, absent: pastOnes.filter((meeting) => meeting.status === 'absent').length,
    cancelled: pastOnes.filter((meeting) => meeting.status === 'cancelled').length, lastHeldAt: last, weeks, weeksWithMeeting: weeksHeld.size,
  };
}

function learnerView(viewer: Viewer): LearnerMeetings {
  const state = data();
  const party = viewer.party;
  const all = state.series.filter((series) => series.learnerId === viewer.learner.id);
  const series = all.find((item) => item.status !== 'stopped') ?? [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  const live = series && series.status !== 'stopped' ? series : undefined;
  const meetings = state.meetings.filter((meeting) => meeting.learnerId === viewer.learner.id).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const now = nowMs();
  const upcoming = meetings.filter((meeting) => endOf(meeting) > now && live && meeting.seriesId === live.id).map((meeting) => meetingView(meeting, live, party));
  const past = meetings.filter((meeting) => endOf(meeting) <= now).reverse().slice(0, 20)
    .map((meeting) => meetingView(meeting, live && meeting.seriesId === live.id ? live : undefined, party));
  const teacher = viewer.learner.teacherId ? userById(viewer.learner.teacherId) : undefined;
  const canPropose = party !== null && Boolean(viewer.learner.teacherId);
  return {
    learnerId: viewer.learner.id, teacherId: viewer.learner.teacherId, teacherName: teacher?.displayName ?? null,
    accompanied: Boolean(viewer.learner.teacherId), canPropose, viewerParty: party,
    series: series ? seriesView(series, party, canPropose) : null, upcoming, past, stats: stats(meetings), now: iso(now),
  };
}

// --- Routes ------------------------------------------------------------------------------------------------------------------

function read({ actor, query }: Context) {
  const learnerId = query.get('learnerId');
  if (!learnerId && actor.role !== 'learner') throw invalid('Précisez l’élève consulté (learnerId).');
  const viewer = viewerOf(actor, learnerId ?? actor.id);
  reconcile(data(), viewer.learner);
  return learnerView(viewer);
}

function agenda({ actor }: Context): MeetingAgenda {
  if (actor.role !== 'teacher') throw forbidden('L’agenda des rencontres est réservé aux professeurs.');
  const state = data();
  const referred = mockState().users.filter((user) => user.role === 'learner' && user.teacherId === actor.id);
  for (const series of state.series.filter((item) => item.teacherId === actor.id && item.status !== 'stopped')) {
    const learner = userById(series.learnerId);
    if (learner) reconcile(state, learner);
  }
  const now = nowMs();
  return {
    learners: referred.map((learner) => {
      const live = liveOf(state, learner.id);
      const series = live && live.teacherId === actor.id ? live : undefined;
      const meetings = state.meetings.filter((meeting) => meeting.learnerId === learner.id && meeting.teacherId === actor.id)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      return {
        learnerId: learner.id, learnerName: learner.displayName, series: series ? seriesView(series, 'teacher', true) : null,
        upcoming: series ? meetings.filter((meeting) => endOf(meeting) > now && meeting.seriesId === series.id).map((meeting) => meetingView(meeting, series, 'teacher')) : [],
        toReport: meetings.filter((meeting) => endOf(meeting) <= now && meeting.status === 'planned' && new Date(meeting.startsAt).getTime() >= now - 30 * DAY)
          .map((meeting) => meetingView(meeting, meeting.seriesId === series?.id ? series : undefined, 'teacher')),
      };
    }),
    now: iso(now),
  };
}

/**
 * EVO-143 : élèves du professeur sans rencontre prévue (planned, pas encore finie) d'ici la même heure de Paris dans
 * sept jours, dans l'ordre des noms, avec l'état de leurs rencontres (MeetingRules.planState). L'avis du lundi 9 h est
 * créé par le traitement de Suivi : il n'est pas simulé ici, comme les rappels de la veille.
 */
function toPlan({ actor }: Context): MeetingsToPlan {
  if (actor.role !== 'teacher') throw forbidden('Le rappel des rencontres est réservé aux professeurs.');
  const state = data();
  const referred = mockState().users.filter((user) => user.role === 'learner' && user.teacherId === actor.id)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'));
  for (const series of state.series.filter((item) => item.teacherId === actor.id && item.status !== 'stopped')) {
    const learner = userById(series.learnerId);
    if (learner) reconcile(state, learner);
  }
  const now = nowMs();
  const today = parisParts(new Date(now));
  const until = new Date(at(addParisDays(today.day, PLAN_AHEAD_DAYS), today.time)).getTime() + (now % 60_000);
  const learners: MeetingToPlan[] = [];
  for (const learner of referred) {
    const planned = state.meetings.filter((meeting) => meeting.learnerId === learner.id && meeting.teacherId === actor.id
      && meeting.status === 'planned' && endOf(meeting) > now);
    if (planned.some((meeting) => new Date(meeting.startsAt).getTime() <= until)) continue;
    const live = liveOf(state, learner.id);
    const series = live && live.teacherId === actor.id ? live : undefined;
    const planState: MeetingPlanState = !series ? 'none' : series.proposal ? `${series.proposal.proposedBy}_proposal`
      : series.status === 'paused' ? 'paused' : 'active';
    const next = planned.map((meeting) => meeting.startsAt).filter((start) => new Date(start).getTime() > now).sort()[0] ?? null;
    learners.push({ learnerId: learner.id, learnerName: learner.displayName, state: planState, nextAt: next });
  }
  return { learners, accompanied: referred.length, days: PLAN_AHEAD_DAYS, until: iso(until), now: iso(now) };
}

// --- Calendrier (EVO-153) ------------------------------------------------------------------------------------------------------

const CALENDAR_MAX_DAYS = 62;
const CALENDAR_MAX_PROJECTED = 10;
const CALENDAR_RANGE_REFUSAL = 'Indiquez la période du calendrier : from et to, au format AAAA-MM-JJ.';
const daysBetween = (from: string, to: string) =>
  Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / DAY);

function calendarDay(value: string | null) {
  const date = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw invalid(CALENDAR_RANGE_REFUSAL);
  return value as string;
}

/** Rencontres régulières pas encore créées d'une série en cours, dans la période (MeetingRules.projected). */
function projections(series: SeriesRec, withName: string | null, from: string, to: string): ProjectedMeeting[] {
  const terms = series.terms;
  if (series.status !== 'active' || !terms || terms.frequency === 'once' || !series.nextDate || !terms.time) return [];
  const step = STEPS[terms.frequency];
  let day = series.nextDate;
  if (day < from) day = addParisDays(day, Math.ceil(daysBetween(day, from) / step) * step);
  const items: ProjectedMeeting[] = [];
  for (; day <= to && items.length < CALENDAR_MAX_PROJECTED; day = addParisDays(day, step)) {
    const startsAt = at(day, terms.time);
    const start = new Date(startsAt).getTime();
    if (start <= nowMs()) continue;
    items.push({
      seriesId: series.id, learnerId: series.learnerId, teacherId: series.teacherId, withName, startsAt,
      endsAt: iso(start + terms.durationMinutes * 60_000), durationMinutes: terms.durationMinutes,
    });
  }
  return items;
}

/**
 * EVO-153 : rencontres d'une période (jours de Paris inclus, 62 jours au plus), tous états, de l'élève ou du professeur
 * (élèves dont il est le référent), et rencontres régulières annoncées au-delà des huit semaines.
 */
function calendar({ actor, query }: Context): MeetingCalendar {
  if (actor.role !== 'learner' && actor.role !== 'teacher') throw forbidden('Le calendrier des rencontres est réservé aux élèves et aux professeurs.');
  const from = calendarDay(query.get('from'));
  const to = calendarDay(query.get('to'));
  if (to < from) throw invalid('La fin de la période précède son début.');
  if (daysBetween(from, to) + 1 > CALENDAR_MAX_DAYS) throw invalid('Le calendrier se lit par périodes de 62 jours au plus.');
  const state = data();
  const start = new Date(at(from, '00:00')).getTime();
  const end = new Date(at(addParisDays(to, 1), '00:00')).getTime();
  const inRange = (meeting: MeetingRec) => {
    const time = new Date(meeting.startsAt).getTime();
    return time >= start && time < end;
  };
  const byStart = (a: MeetingRec, b: MeetingRec) => a.startsAt.localeCompare(b.startsAt);
  let meetings: CalendarMeeting[];
  let projected: ProjectedMeeting[];
  if (actor.role === 'learner') {
    const viewer = viewerOf(actor, actor.id);
    reconcile(state, viewer.learner);
    const live = liveOf(state, actor.id);
    const teacherName = actor.teacherId ? userById(actor.teacherId)?.displayName ?? null : null;
    meetings = state.meetings.filter((meeting) => meeting.learnerId === actor.id && inRange(meeting)).sort(byStart).map((meeting) => ({
      learnerId: meeting.learnerId, teacherId: meeting.teacherId, withName: meeting.teacherId === actor.teacherId ? teacherName : null,
      meeting: meetingView(meeting, live && meeting.seriesId === live.id ? live : undefined, viewer.party),
    }));
    projected = live && live.teacherId === actor.teacherId ? projections(live, teacherName, from, to) : [];
  } else {
    const referred = mockState().users.filter((user) => user.role === 'learner' && user.teacherId === actor.id);
    for (const series of state.series.filter((item) => item.teacherId === actor.id && item.status !== 'stopped')) {
      const learner = userById(series.learnerId);
      if (learner) reconcile(state, learner);
    }
    const names = new Map(referred.map((learner) => [learner.id, learner.displayName]));
    const lives = new Map(referred.map((learner) => [learner.id, liveOf(state, learner.id)]));
    meetings = state.meetings.filter((meeting) => meeting.teacherId === actor.id && names.has(meeting.learnerId) && inRange(meeting))
      .sort(byStart).map((meeting) => {
        const live = lives.get(meeting.learnerId);
        return {
          learnerId: meeting.learnerId, teacherId: meeting.teacherId, withName: names.get(meeting.learnerId) ?? null,
          meeting: meetingView(meeting, live && live.id === meeting.seriesId && live.teacherId === actor.id ? live : undefined, 'teacher'),
        };
      });
    projected = [...lives.values()].flatMap((live) => (live && live.teacherId === actor.id
      ? projections(live, names.get(live.learnerId) ?? null, from, to) : []))
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  }
  return { from, to, zone: 'Europe/Paris', meetings, projected, now: iso(nowMs()) };
}

function propose({ actor, body }: Context) {
  const learnerId = typeof body.learnerId === 'string' && body.learnerId ? body.learnerId : actor.id;
  if (actor.role !== 'learner' && learnerId === actor.id) throw invalid('Précisez l’élève consulté (learnerId).');
  const viewer = viewerOf(actor, learnerId);
  const party = requireParty(viewer);
  if (!viewer.learner.teacherId) throw conflict('Les rencontres en visio se font avec un professeur référent : cet élève n’en a pas.');
  const terms = checkTerms(body);
  const link = party === 'teacher' ? checkLink(body.link) : null;
  const note = checkNote(body.note);
  const state = data();
  reconcile(state, viewer.learner);
  let series = liveOf(state, viewer.learner.id);
  const change = Boolean(series?.terms);
  const proposal = { terms, link, proposedBy: party, proposedAt: iso(nowMs()), note };
  if (!series) {
    series = {
      id: newId(), learnerId: viewer.learner.id, teacherId: viewer.learner.teacherId, status: 'proposed', terms: null, link: null, nextSequence: 0,
      nextDate: null, proposal, pausedAt: null, pauseReason: null, stoppedAt: null, stopCause: null, stopReason: null, createdAt: iso(nowMs()),
    };
    state.series.push(series);
  } else {
    series.proposal = proposal;
  }
  const rhythm = rhythmText(terms);
  tell(viewer, series, 'meeting_proposed', party === 'teacher' ? (change ? 'Votre professeur propose de changer vos rencontres en visio'
    : 'Votre professeur vous propose des rencontres en visio') : 'Une proposition de rencontres en visio',
  (who) => `${who} propose : ${rhythm}. Acceptez ou proposez un autre moment.`);
  return learnerView(viewer);
}

function accept({ actor, body, params }: Context) {
  const { state, viewer, series } = contextOfSeries(actor, params[0]);
  const party = requireParty(viewer);
  if (!series.proposal) throw conflict('Aucune proposition n’attend de réponse.');
  if (series.proposal.proposedBy === party) throw forbidden('C’est l’autre personne qui répond à cette proposition.');
  const terms = series.proposal.terms;
  if (terms.firstAt && new Date(terms.firstAt).getTime() <= nowMs()) throw conflict('La première rencontre proposée est passée : proposez un autre moment.');
  const given = party === 'teacher' ? checkLink(body.link) : null;
  const link = given ?? series.proposal.link ?? series.link;
  deleteUpcoming(state, series);
  let sequence = series.nextSequence;
  if (terms.firstAt) state.meetings.push(meetingRec(series, sequence++, terms.firstAt, terms.durationMinutes));
  Object.assign(series, { status: 'active', terms, link, nextSequence: sequence, nextDate: firstRecurring(terms), proposal: null, pausedAt: null, pauseReason: null });
  topUp(state, series);
  tell(viewer, series, 'meeting_accepted', 'Rencontres en visio confirmées', (who) => `${who} a accepté : ${rhythmText(terms)}.`);
  return learnerView(viewer);
}

function withdraw({ actor, params }: Context) {
  const { viewer, series } = contextOfSeries(actor, params[0]);
  const party = requireParty(viewer);
  if (!series.proposal) throw conflict('Aucune proposition à retirer.');
  if (series.proposal.proposedBy !== party) throw forbidden('Seul l’auteur retire sa proposition.');
  if (!series.terms) Object.assign(series, { status: 'stopped', stopCause: 'withdrawn', stoppedAt: iso(nowMs()), proposal: null });
  else series.proposal = null;
  tell(viewer, series, 'meeting_withdrawn', 'Proposition de rencontres retirée', (who) => `${who} a retiré sa proposition de rencontres.`);
  return learnerView(viewer);
}

function pause({ actor, body, params }: Context) {
  const { state, viewer, series } = contextOfSeries(actor, params[0]);
  requireParty(viewer);
  const reason = checkNote(body.reason);
  if (series.status !== 'active') throw conflict('Seule une série en cours se suspend.');
  deleteUpcoming(state, series);
  Object.assign(series, { status: 'paused', pauseReason: reason, pausedAt: iso(nowMs()), nextDate: null });
  tell(viewer, series, 'meeting_paused', 'Rencontres en visio suspendues',
    (who) => `${who} a suspendu vos rencontres.${reason ? ' Motif indiqué dans vos rencontres.' : ''}`);
  return learnerView(viewer);
}

function resume({ actor, params }: Context) {
  const { state, viewer, series } = contextOfSeries(actor, params[0]);
  requireParty(viewer);
  if (series.status !== 'paused' || !series.terms) throw conflict('Seule une série suspendue se reprend.');
  const next = series.terms.frequency !== 'once' && series.terms.weekday && series.terms.time ? nextWeekday(series.terms.weekday, series.terms.time) : null;
  Object.assign(series, { status: 'active', pauseReason: null, pausedAt: null, nextDate: next });
  topUp(state, series);
  tell(viewer, series, 'meeting_resumed', 'Rencontres en visio reprises', (who) => `${who} a repris vos rencontres.`);
  return learnerView(viewer);
}

function stop({ actor, body, params }: Context) {
  const { state, viewer, series } = contextOfSeries(actor, params[0]);
  const party = requireParty(viewer);
  const reason = checkNote(body.reason);
  const declined = !series.terms;
  deleteUpcoming(state, series);
  Object.assign(series, { status: 'stopped', stopCause: party, stopReason: reason, stoppedAt: iso(nowMs()), nextDate: null, proposal: null });
  tell(viewer, series, 'meeting_stopped', declined ? 'Proposition de rencontres déclinée' : 'Rencontres en visio arrêtées',
    (who) => `${who} ${declined ? 'a décliné la proposition de rencontres' : 'a arrêté vos rencontres'}.${reason ? ' Motif indiqué dans vos rencontres.' : ''}`);
  return learnerView(viewer);
}

function seriesLink({ actor, body, params }: Context) {
  const { viewer, series } = contextOfSeries(actor, params[0]);
  if (requireParty(viewer) !== 'teacher') throw forbidden('Le professeur donne le lien de la visio.');
  series.link = checkLink(body.link);
  if (series.link) tell(viewer, series, 'meeting_link', 'Lien de la visio prêt', () => 'Le lien de vos rencontres est prêt : « Rejoindre la rencontre » l’ouvre.');
  return learnerView(viewer);
}

function move({ actor, body, params }: Context) {
  const { viewer, meeting, state } = contextOfMeeting(actor, params[0]);
  requireParty(viewer);
  const startsAt = checkStart(body.date, body.time);
  const reason = checkNote(body.reason);
  liveMeetingSeries(state, meeting);
  if (meeting.status !== 'planned' || new Date(meeting.startsAt).getTime() <= nowMs()) {
    throw conflict('Cette rencontre ne se déplace plus : elle a commencé ou n’est plus prévue.');
  }
  const durationMinutes = body.durationMinutes === undefined || body.durationMinutes === null ? meeting.durationMinutes : checkDuration(body.durationMinutes);
  const before = meeting.startsAt;
  Object.assign(meeting, { movedFrom: meeting.movedFrom ?? meeting.startsAt, startsAt, durationMinutes, moveReason: reason });
  tell(viewer, meeting, 'meeting_moved', 'Rencontre déplacée',
    (who) => `${who} a déplacé la rencontre au ${meetingMoment(startsAt)} (au lieu du ${meetingMoment(before)}).${reason ? ' Motif indiqué dans vos rencontres.' : ''}`);
  return learnerView(viewer);
}

function cancel({ actor, body, params }: Context) {
  const { viewer, meeting, state } = contextOfMeeting(actor, params[0]);
  requireParty(viewer);
  const reason = checkNote(body.reason);
  liveMeetingSeries(state, meeting);
  if (meeting.status !== 'planned' || new Date(meeting.startsAt).getTime() <= nowMs()) {
    throw conflict('Cette rencontre ne s’annule plus : elle a commencé ou n’est plus prévue.');
  }
  Object.assign(meeting, { status: 'cancelled', cancelReason: reason });
  tell(viewer, meeting, 'meeting_cancelled', 'Rencontre annulée',
    (who) => `${who} a annulé la rencontre du ${meetingMoment(meeting.startsAt)} : elle n’aura pas lieu.${reason ? ' Motif indiqué dans vos rencontres.' : ''}`);
  return learnerView(viewer);
}

function meetingLink({ actor, body, params }: Context) {
  const { viewer, meeting, state } = contextOfMeeting(actor, params[0]);
  if (requireParty(viewer) !== 'teacher') throw forbidden('Le professeur donne le lien de la visio.');
  const link = checkLink(body.link);
  liveMeetingSeries(state, meeting);
  if (meeting.status !== 'planned' || endOf(meeting) <= nowMs()) throw conflict('Le lien se change sur une rencontre prévue, pas encore terminée.');
  meeting.link = link;
  if (link) tell(viewer, meeting, 'meeting_link', 'Lien de la visio prêt', () => `Le lien de la rencontre du ${meetingMoment(meeting.startsAt)} est prêt : « Rejoindre la rencontre » l’ouvre.`);
  return learnerView(viewer);
}

function report({ actor, body, params }: Context) {
  const { viewer, meeting } = contextOfMeeting(actor, params[0]);
  if (requireParty(viewer) !== 'teacher') throw forbidden('Le professeur note la présence et le compte rendu.');
  const attendance = body.attendance;
  if (attendance !== 'held' && attendance !== 'cancelled' && attendance !== 'absent') {
    throw invalid('Indiquez si la rencontre a eu lieu, a été annulée ou si l’élève était absent.');
  }
  const text = checkText(body.report, 1000, 'Le compte rendu tient en 1 000 caractères au plus.');
  if (meeting.teacherId !== actor.id) throw forbidden('Le professeur de cette rencontre note sa présence.');
  if (new Date(meeting.startsAt).getTime() > nowMs()) throw conflict('La présence se note une fois la rencontre commencée.');
  const first = meeting.reportedAt === null;
  Object.assign(meeting, { status: attendance, report: text, reportedAt: iso(nowMs()) });
  if (first || text) {
    const when = meetingMoment(meeting.startsAt);
    notify(meeting.learnerId, 'meeting_reported', attendance === 'held' ? (text ? 'Compte rendu de votre rencontre' : 'Rencontre notée')
      : attendance === 'absent' ? 'Absence notée à votre rencontre' : 'Rencontre notée annulée',
    attendance === 'held' ? (text ? `Rencontre du ${when} : lisez le compte rendu de votre professeur.` : `La rencontre du ${when} a eu lieu.`)
      : attendance === 'absent' ? `Vous étiez absent à la rencontre du ${when}.` : `La rencontre du ${when} est notée annulée.`,
    '/espace/rencontres', meeting.learnerId);
  }
  return learnerView(viewer);
}

/** Synthèse du suiveur (EVO-137) : rencontres tenues, date de la dernière, dernier compte rendu (élève de moins de 15 ans). */
export function followerMeetings(learnerId: string) {
  const meetings = data().meetings.filter((meeting) => meeting.learnerId === learnerId && new Date(meeting.startsAt).getTime() <= nowMs());
  if (!meetings.length) return null;
  const held = meetings.filter((meeting) => meeting.status === 'held').sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const reported = held.find((meeting) => meeting.report);
  return { held: held.length, lastHeldAt: held[0]?.startsAt ?? null, lastReport: reported?.report ?? null, lastReportAt: reported?.startsAt ?? null };
}

export const routes: Route[] = [
  ['GET', /^\/learning\/meetings$/, read],
  ['GET', /^\/learning\/meetings\/agenda$/, agenda],
  ['GET', /^\/learning\/meetings\/to-plan$/, toPlan],
  ['GET', /^\/learning\/meetings\/calendar$/, calendar],
  ['POST', /^\/learning\/meetings\/series$/, propose],
  ['POST', new RegExp(`^/learning/meetings/series/${UUID}/accept$`), accept],
  ['POST', new RegExp(`^/learning/meetings/series/${UUID}/withdraw$`), withdraw],
  ['POST', new RegExp(`^/learning/meetings/series/${UUID}/pause$`), pause],
  ['POST', new RegExp(`^/learning/meetings/series/${UUID}/resume$`), resume],
  ['POST', new RegExp(`^/learning/meetings/series/${UUID}/stop$`), stop],
  ['PUT', new RegExp(`^/learning/meetings/series/${UUID}/link$`), seriesLink],
  ['POST', new RegExp(`^/learning/meetings/${UUID}/move$`), move],
  ['POST', new RegExp(`^/learning/meetings/${UUID}/cancel$`), cancel],
  ['PUT', new RegExp(`^/learning/meetings/${UUID}/link$`), meetingLink],
  ['POST', new RegExp(`^/learning/meetings/${UUID}/report$`), report],
];
