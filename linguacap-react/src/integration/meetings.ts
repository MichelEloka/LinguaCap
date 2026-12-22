/**
 * Rencontres en ligne prof-élève (EVO-137) : formes JSON de `/learning/meetings…` (MeetingResource côté Apprentissage) et
 * outils d'affichage. Les rencontres sont recommandées (au moins une par semaine de préférence), jamais obligatoires.
 *
 * - Heures : servies en ISO (UTC), montrées et saisies à l'heure de Paris, comme le reste du planning.
 * - Visio : un lien collé par le professeur (Google Meet, Zoom, Microsoft Teams, Whereby, Jitsi, Webex), ouvert dans un
 *   nouvel onglet. Aucun logo de marque : un pictogramme de l'application et le nom du service en texte, reconnu d'après
 *   le domaine du lien (consigne du responsable produit du 22/12/2026).
 */
import { requestApi } from './api';

export type MeetingFrequency = 'once' | 'weekly' | 'biweekly' | 'monthly';
export type MeetingDuration = 30 | 45 | 60;
export type MeetingServiceId = 'meet' | 'zoom' | 'teams' | 'whereby' | 'jitsi' | 'webex';
export type MeetingStatus = 'planned' | 'cancelled' | 'held' | 'absent';
export type MeetingSeriesStatus = 'proposed' | 'active' | 'paused' | 'stopped';
export type MeetingParty = 'learner' | 'teacher';
export type MeetingAttendance = 'held' | 'cancelled' | 'absent';

export interface MeetingTerms {
  firstAt: string | null; frequency: MeetingFrequency; weekday: number | null; time: string | null; durationMinutes: number;
  link: string | null; service: MeetingServiceId | null;
}
export interface MeetingProposal {
  terms: MeetingTerms; proposedBy: MeetingParty; proposedAt: string; note: string | null; canAccept: boolean; mine: boolean;
}
export interface MeetingSeries {
  id: string; learnerId: string; teacherId: string; status: MeetingSeriesStatus; terms: MeetingTerms | null; link: string | null;
  service: MeetingServiceId | null; proposal: MeetingProposal | null; pausedAt: string | null; pauseReason: string | null;
  stoppedAt: string | null; stopCause: 'learner' | 'teacher' | 'withdrawn' | 'teacher_changed' | 'account_erased' | null;
  stopReason: string | null; createdAt: string; canPropose: boolean; canManage: boolean; canEditLink: boolean;
}
export interface Meeting {
  id: string; seriesId: string; sequence: number; startsAt: string; endsAt: string; durationMinutes: number; status: MeetingStatus;
  link: string | null; service: MeetingServiceId | null; ownLink: boolean; movedFrom: string | null; moveReason: string | null;
  cancelReason: string | null; report: string | null; reportedAt: string | null; canMove: boolean; canCancel: boolean;
  canReport: boolean; canEditLink: boolean;
}
export interface MeetingStats { held: number; absent: number; cancelled: number; lastHeldAt: string | null; weeks: number; weeksWithMeeting: number }
export interface LearnerMeetings {
  learnerId: string; teacherId: string | null; teacherName: string | null; accompanied: boolean; canPropose: boolean;
  viewerParty: MeetingParty | null; series: MeetingSeries | null; upcoming: Meeting[]; past: Meeting[]; stats: MeetingStats; now: string;
}
export interface MeetingAgendaItem { learnerId: string; learnerName: string; series: MeetingSeries | null; upcoming: Meeting[]; toReport: Meeting[] }
export interface MeetingAgenda { learners: MeetingAgendaItem[]; now: string }

/**
 * EVO-143 : où en sont les rencontres d'un élève sans rencontre prévue dans les sept jours (vu de son professeur) :
 * aucune série, proposition de l'élève à examiner, proposition du professeur en attente, suspendues, série en cours.
 */
export type MeetingPlanState = 'none' | 'learner_proposal' | 'teacher_proposal' | 'paused' | 'active';
export interface MeetingToPlan { learnerId: string; learnerName: string; state: MeetingPlanState; nextAt: string | null }
/** EVO-143 : élèves du professeur sans rencontre en visio prévue dans les sept prochains jours (heure de Paris). */
export interface MeetingsToPlan { learners: MeetingToPlan[]; accompanied: number; days: number; until: string; now: string }

/** EVO-153 : rencontre du calendrier ; withName : l'autre partie (professeur référent actuel, ou l'élève vu du professeur). */
export interface CalendarMeeting { learnerId: string; teacherId: string; withName: string | null; meeting: Meeting }
/** EVO-153 : rencontre régulière à venir d'une série en cours, pas encore créée (au-delà des huit semaines), sans lien. */
export interface ProjectedMeeting {
  seriesId: string; learnerId: string; teacherId: string; withName: string | null; startsAt: string; endsAt: string; durationMinutes: number;
}
/** EVO-153 : rencontres d'une période (jours de Paris, from et to inclus, 62 jours au plus). */
export interface MeetingCalendar { from: string; to: string; zone: string; meetings: CalendarMeeting[]; projected: ProjectedMeeting[]; now: string }

export interface MeetingProposalRequest {
  learnerId?: string; firstDate?: string | null; firstTime?: string | null; frequency: MeetingFrequency; weekday?: number | null;
  time?: string | null; durationMinutes: number; link?: string | null; note?: string | null;
}
export interface MeetingMoveRequest { date: string; time: string; durationMinutes?: number; reason?: string | null }
export interface MeetingReportRequest { attendance: MeetingAttendance; report?: string | null }

/** Ouvre une nouvelle réunion Google Meet (compte Google du professeur) ; il en colle ensuite le lien. */
export const GOOGLE_MEET_NEW = 'https://meet.google.com/new';
export const DURATIONS: MeetingDuration[] = [30, 45, 60];
export const frequencyLabels: Record<MeetingFrequency, string> = {
  weekly: 'Chaque semaine', biweekly: 'Toutes les deux semaines', monthly: 'Chaque mois', once: 'Une seule rencontre pour l’instant',
};
export const weekdayNames = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
export const attendanceLabels: Record<MeetingAttendance, string> = { held: 'A eu lieu', cancelled: 'Annulée', absent: 'Élève absent' };
export const serviceNames: Record<MeetingServiceId, string> = {
  meet: 'Google Meet', zoom: 'Zoom', teams: 'Microsoft Teams', whereby: 'Whereby', jitsi: 'Jitsi Meet', webex: 'Webex',
};

/** Domaines reconnus de chaque service (le domaine ou un sous-domaine), comme MeetingRules.Service côté serveur. */
const serviceDomains: Record<MeetingServiceId, string[]> = {
  meet: ['meet.google.com'], zoom: ['zoom.us', 'zoom.com', 'zoomgov.com'], teams: ['teams.microsoft.com', 'teams.live.com', 'teams.microsoft.us'],
  whereby: ['whereby.com'], jitsi: ['meet.jit.si', '8x8.vc'], webex: ['webex.com'],
};

/** Service d'un lien d'après son domaine, ou null. */
export function meetingServiceOf(link: string | null | undefined): MeetingServiceId | null {
  if (!link) return null;
  let host: string;
  try { host = new URL(link).hostname.toLowerCase(); } catch { return null; }
  for (const [id, domains] of Object.entries(serviceDomains) as [MeetingServiceId, string[]][]) {
    if (domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return id;
  }
  const labels = host.split('.');
  return labels.length >= 3 && labels.includes('jitsi') ? 'jitsi' : null;
}

/** Nom du service écrit à côté du pictogramme : « Google Meet », « Zoom »… ou « Autre lien ». */
export const serviceName = (service: MeetingServiceId | null | undefined) => (service ? serviceNames[service] : 'Autre lien');

export const LINK_REFUSAL = 'Collez le lien d’une visio connue (Google Meet, Zoom, Microsoft Teams, Whereby, Jitsi ou Webex), qui commence par https://.';

/** Lien collé : vide → null ; sinon le lien nettoyé, ou le message d'erreur (mêmes règles que le serveur). */
export function checkMeetingLink(value: string): { link: string | null; error: string | null } {
  const link = value.trim();
  if (!link) return { link: null, error: null };
  if (link.length > 500 || /[\s"<>\\]/.test(link)) return { link: null, error: LINK_REFUSAL };
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !meetingServiceOf(link)) {
      return { link: null, error: LINK_REFUSAL };
    }
  } catch {
    return { link: null, error: LINK_REFUSAL };
  }
  return { link, error: null };
}

// --- Heure de Paris ------------------------------------------------------------------------------------------------------

const PARIS = 'Europe/Paris';
const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: PARIS, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
});
const weekdayIndex: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Jour (AAAA-MM-JJ), heure (HH:MM) et jour de la semaine (1 = lundi) d'un instant à Paris. */
export function parisParts(value: string | Date) {
  const parts = partsFormat.formatToParts(typeof value === 'string' ? new Date(value) : value);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}`, weekday: weekdayIndex[get('weekday')] ?? 1 };
}

/** Instant (ISO, UTC) d'un jour et d'une heure de Paris. */
export function parisInstant(day: string, time: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const guess = Date.UTC(year, month - 1, date, hour, minute);
  const offset = (instant: number) => {
    const local = parisParts(new Date(instant));
    const [y, m, d] = local.day.split('-').map(Number);
    const [h, mi] = local.time.split(':').map(Number);
    return Date.UTC(y, m - 1, d, h, mi) - Math.floor(instant / 60_000) * 60_000;
  };
  let instant = guess - offset(guess);
  const second = guess - offset(instant);
  if (second !== instant) instant = second;
  return new Date(instant).toISOString();
}

/** Jour de Paris d'aujourd'hui (AAAA-MM-JJ). */
export const parisToday = (now = new Date()) => parisParts(now).day;

export function addParisDays(day: string, days: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, weekday: 'long', day: 'numeric', month: 'long' });
const shortDayFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, weekday: 'short', day: 'numeric', month: 'short' });

/** « 18 h », « 18 h 30 » d'une heure « HH:MM ». */
export function clockText(time: string | null | undefined) {
  if (!time || !/^\d{2}:\d{2}/.test(time)) return '';
  const hour = Number(time.slice(0, 2));
  const minute = time.slice(3, 5);
  return `${hour} h${minute === '00' ? '' : ` ${minute}`}`;
}
/** « mardi 5 janvier » (Paris). */
export const meetingDay = (iso: string) => dayFormat.format(new Date(iso));
export const meetingShortDay = (iso: string) => shortDayFormat.format(new Date(iso));
/** « 18 h 30 » (Paris). */
export const meetingClock = (iso: string) => clockText(parisParts(iso).time);
/** « mardi 5 janvier à 18 h » (Paris). */
export const meetingMoment = (iso: string) => `${meetingDay(iso)} à ${meetingClock(iso)}`;

/** « Aujourd’hui », « Demain » ou « mardi 5 janvier » (Paris), avec l'heure. */
export function meetingWhen(iso: string, now = new Date()) {
  const day = parisParts(iso).day;
  const today = parisToday(now);
  const label = day === today ? 'Aujourd’hui' : day === addParisDays(today, 1) ? 'Demain' : meetingDay(iso);
  return `${label} à ${meetingClock(iso)}`;
}

/** « Chaque semaine le lundi à 18 h · 45 min » ; une seule rencontre : « Le mardi 5 janvier à 18 h · 45 min ». */
export function rhythmText(terms: Pick<MeetingTerms, 'frequency' | 'weekday' | 'time' | 'durationMinutes' | 'firstAt'>) {
  if (terms.frequency === 'once') return terms.firstAt ? `Le ${meetingMoment(terms.firstAt)} · ${terms.durationMinutes} min` : `${terms.durationMinutes} min`;
  const day = terms.weekday ? ` le ${weekdayNames[terms.weekday - 1]}` : '';
  return `${frequencyLabels[terms.frequency]}${day}${terms.time ? ` à ${clockText(terms.time)}` : ''} · ${terms.durationMinutes} min`;
}

/** Rencontre en cours ou qui commence dans les 15 minutes : « Rejoindre » est mis en avant. */
export function joinSoon(meeting: Meeting, now = new Date()) {
  const start = new Date(meeting.startsAt).getTime();
  return meeting.status === 'planned' && now.getTime() >= start - 15 * 60_000 && now.getTime() < new Date(meeting.endsAt).getTime();
}

// --- Appels --------------------------------------------------------------------------------------------------------------

export type SeriesAction = 'accept' | 'withdraw' | 'pause' | 'resume' | 'stop';
type SeriesBody = { link?: string | null; reason?: string | null };

/** Action sur une série ; chaque route est écrite en entier (tests/contract.spec.ts lit ces appels dans le code). */
function seriesAction(token: string, seriesId: string, action: SeriesAction, body: SeriesBody) {
  const id = encodeURIComponent(seriesId);
  switch (action) {
    case 'accept': return requestApi<LearnerMeetings>(`/learning/meetings/series/${id}/accept`, token, { method: 'POST', body });
    case 'withdraw': return requestApi<LearnerMeetings>(`/learning/meetings/series/${id}/withdraw`, token, { method: 'POST', body });
    case 'pause': return requestApi<LearnerMeetings>(`/learning/meetings/series/${id}/pause`, token, { method: 'POST', body });
    case 'resume': return requestApi<LearnerMeetings>(`/learning/meetings/series/${id}/resume`, token, { method: 'POST', body });
    default: return requestApi<LearnerMeetings>(`/learning/meetings/series/${id}/stop`, token, { method: 'POST', body });
  }
}

export const meetingsApi = {
  learner: (token: string, learnerId?: string) =>
    requestApi<LearnerMeetings>(`/learning/meetings${learnerId ? `?learnerId=${encodeURIComponent(learnerId)}` : ''}`, token),
  agenda: (token: string) => requestApi<MeetingAgenda>('/learning/meetings/agenda', token),
  /** EVO-143 : bandeau permanent de l'accueil du professeur. */
  toPlan: (token: string) => requestApi<MeetingsToPlan>('/learning/meetings/to-plan', token),
  /** EVO-153 : calendrier de l'élève ou du professeur, d'une période de jours de Paris (62 jours au plus). */
  calendar: (token: string, from: string, to: string) =>
    requestApi<MeetingCalendar>(`/learning/meetings/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, token),
  propose: (token: string, body: MeetingProposalRequest) =>
    requestApi<LearnerMeetings>('/learning/meetings/series', token, { method: 'POST', body }),
  series: (token: string, seriesId: string, action: SeriesAction, body: SeriesBody = {}) => seriesAction(token, seriesId, action, body),
  seriesLink: (token: string, seriesId: string, link: string | null) =>
    requestApi<LearnerMeetings>(`/learning/meetings/series/${encodeURIComponent(seriesId)}/link`, token, { method: 'PUT', body: { link } }),
  move: (token: string, meetingId: string, body: MeetingMoveRequest) =>
    requestApi<LearnerMeetings>(`/learning/meetings/${encodeURIComponent(meetingId)}/move`, token, { method: 'POST', body }),
  cancel: (token: string, meetingId: string, reason: string | null) =>
    requestApi<LearnerMeetings>(`/learning/meetings/${encodeURIComponent(meetingId)}/cancel`, token, { method: 'POST', body: { reason } }),
  meetingLink: (token: string, meetingId: string, link: string | null) =>
    requestApi<LearnerMeetings>(`/learning/meetings/${encodeURIComponent(meetingId)}/link`, token, { method: 'PUT', body: { link } }),
  report: (token: string, meetingId: string, body: MeetingReportRequest) =>
    requestApi<LearnerMeetings>(`/learning/meetings/${encodeURIComponent(meetingId)}/report`, token, { method: 'POST', body }),
};
