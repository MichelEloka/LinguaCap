/**
 * Calendrier (EVO-153) : événements de l'élève et du professeur, construits à partir des lectures existantes (parcours,
 * rencontres, quiz LinguaKlar, quiz en direct, défis, échéances du profil). Fonctions pures : chaque source donne ses
 * événements, avec leur état à l'instant `now`, leurs faits (fiche) et leurs actions — qui mènent toujours vers l'écran
 * existant (séance, rencontres, quiz, défis, profil) : le calendrier ne le remplace pas.
 */
import type { MinorStatus } from '../../integration/api';
import { entryStatusLabels, gameHref, gameLabels, type Challenge } from '../../integration/games';
import type { TeachingQualification } from '../../integration/language-certificates';
import { levelQuizPath, type LevelGame, type LevelOverview } from '../../integration/live-linguaklar';
import type { LiveCurrentGame, LiveGameSummary } from '../../integration/live-quiz';
import {
  joinSoon, meetingMoment, parisInstant, serviceName, type CalendarMeeting, type Meeting, type MeetingCalendar, type ProjectedMeeting,
} from '../../integration/meetings';
import type { PathSession, PathView } from '../../integration/v2';
import type { SessionSummary } from '../pilot/LearnerSession';
import { clockOf, dayList, longDay, parisDay, parisToday, weekdayOf, type Period } from './calendar-time';

export type EventKind = 'session' | 'exam' | 'meeting' | 'linguaklar' | 'live' | 'challenge' | 'deadline';
/** Ordre de la légende et, à heure égale, des événements d'un jour. */
export const eventKinds: readonly EventKind[] = ['session', 'exam', 'meeting', 'linguaklar', 'live', 'challenge', 'deadline'];
export const kindNames: Record<EventKind, string> = {
  session: 'Séance', exam: 'Examen', meeting: 'Rencontre en visio', linguaklar: 'Quiz LinguaKlar', live: 'Quiz en direct', challenge: 'Défi',
  deadline: 'Échéance',
};
export const kindPlurals: Record<EventKind, string> = {
  session: 'Séances', exam: 'Examens', meeting: 'Rencontres en visio', linguaklar: 'Quiz LinguaKlar', live: 'Quiz en direct', challenge: 'Défis',
  deadline: 'Échéances',
};

/**
 * État d'un événement : à venir, en cours, fait, en retard (séance, rencontre à compléter), annulé, manqué (absence),
 * annoncé (rencontre régulière pas encore créée, créneau d'un quiz LinguaKlar), verrouillé (séance d'un niveau futur).
 */
export type EventState = 'upcoming' | 'now' | 'done' | 'late' | 'cancelled' | 'missed' | 'projected' | 'locked';

export interface EventAction {
  label: string;
  /** Écran de l'application. */
  to?: string;
  /** Lien externe (visio), ouvert dans un nouvel onglet. */
  href?: string;
  /** Action menée sans quitter le calendrier : noter une rencontre (professeur). */
  run?: 'report';
  primary?: boolean;
  icon?: 'join' | 'open' | 'play' | 'replay' | 'plan' | 'report';
}

export interface CalendarEvent {
  id: string;
  kind: EventKind;
  title: string;
  /** Ligne courte sous le titre (bloc, liste), en morceaux affichés séparés par « · » (traduits un à un). */
  detail: string[];
  /** Jour de Paris où l'événement s'affiche. */
  day: string;
  /** Début (et fin) d'un événement à l'heure ; pour une séance ou un défi, l'heure limite du jour (start). */
  start: string | null;
  end: string | null;
  /** Bandeau « Toute la journée » : séances, défis, examens à date, échéances. */
  allDay: boolean;
  state: EventState;
  stateLabel: string;
  facts: { label: string; value: string }[];
  note?: string;
  actions: EventAction[];
  /** Échéance pressante ou rencontre à compléter : marquée dans les vues. */
  urgent?: boolean;
  /** Rencontre que le professeur peut noter depuis la fiche. */
  report?: { meeting: Meeting; learnerName: string };
}

const MINUTE = 60_000;
const QUIZ_MINUTES = 15;
const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count > 1 ? many : word}`;
const isoPlus = (iso: string, minutes: number) => new Date(new Date(iso).getTime() + minutes * MINUTE).toISOString();
const time = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : Number.NaN);

// --- Séances et examens (parcours) -------------------------------------------------------------------------------------

type AnySession = Pick<PathSession, 'title' | 'dueAt' | 'status' | 'estimatedMinutes' | 'completedAt'> & {
  id: string | null; position: number; date?: string; levelCode?: string | null; locked?: boolean; modified?: boolean;
  activities: { kind: string; status: string; title: string }[];
};

function sessionEvent(session: AnySession, today: string): CalendarEvent {
  const day = session.date ?? parisDay(session.dueAt);
  const mock = session.activities.some((activity) => activity.kind === 'mock');
  const assessment = !mock && session.activities.some((activity) => activity.kind === 'assessment');
  const kind: EventKind = mock || assessment ? 'exam' : 'session';
  const total = session.activities.length;
  const done = session.activities.filter((activity) => activity.status === 'completed').length;
  const level = session.levelCode ?? null;
  const locked = Boolean(session.locked) || session.status === 'locked';
  const label = mock ? 'Examen blanc' : assessment ? 'Évaluation de fin de niveau' : `Séance ${session.position}`;
  let state: EventState = 'upcoming';
  let stateLabel = day === today ? 'Aujourd’hui' : 'À venir';
  if (locked) [state, stateLabel] = ['locked', 'Verrouillée'];
  else if (session.status === 'completed') [state, stateLabel] = ['done', 'Terminée'];
  else if (session.status === 'late') [state, stateLabel] = ['late', 'En retard'];
  else if (session.status === 'in_progress') [state, stateLabel] = ['now', 'En cours'];
  const facts = [
    ...(level ? [{ label: 'Niveau', value: level }] : []),
    { label: 'Durée estimée', value: `${session.estimatedMinutes} min` },
    ...(total ? [{ label: 'Activités', value: done ? `${done} sur ${total} faites` : plural(total, 'activité') }] : []),
    ...(!locked && session.status !== 'completed' ? [{ label: 'À faire', value: `le ${longDay(day)}, avant ${clockOf(session.dueAt)}` }] : []),
    ...(session.completedAt ? [{ label: 'Terminée', value: `le ${longDay(parisDay(session.completedAt))} à ${clockOf(session.completedAt)}` }] : []),
  ];
  const open = session.status === 'completed' ? (mock ? 'Revoir l’examen blanc' : 'Revoir la séance')
    : session.status === 'in_progress' ? 'Reprendre' : mock ? 'Commencer l’examen blanc' : 'Ouvrir la séance';
  return {
    id: `session:${session.id ?? `${level}-${session.position}`}`, kind, title: session.title,
    detail: [label, `${session.estimatedMinutes} min`], day, start: session.dueAt, end: null, allDay: true, state, stateLabel, facts,
    note: locked ? `Cette séance s’ouvrira avec le niveau ${level ?? 'suivant'} : sa date peut encore bouger.`
      : session.modified ? 'Votre professeur a modifié cette séance.' : undefined,
    actions: [
      ...(session.id && !locked ? [{ label: open, to: `/espace/seance/${encodeURIComponent(session.id)}`, primary: true, icon: 'play' as const }] : []),
      { label: 'Voir mon planning', to: '/espace/planning', icon: 'open' },
    ],
    urgent: state === 'late',
  };
}

/** Séances du parcours (niveaux futurs compris, verrouillés), date d'examen et date visée. */
export function pathEvents(path: PathView, today: string): CalendarEvent[] {
  const events = path.sessions.map((session) => sessionEvent(session, today));
  const certificate = path.targetCertificate ?? null;
  if (certificate && path.examDate) {
    const past = path.examDate < today;
    events.push({
      id: `exam-date:${path.id}`, kind: 'exam', title: `Session d’examen : ${certificate.name}`, detail: [`Certificat de niveau ${certificate.levelCode}`],
      day: path.examDate, start: null, end: null, allDay: true, state: past ? 'done' : 'upcoming', stateLabel: past ? 'Passée' : 'À venir',
      facts: [{ label: 'Certificat visé', value: certificate.name }, { label: 'Organisme', value: certificate.issuer }, { label: 'Date', value: longDay(path.examDate) }],
      note: 'Date de la session d’examen indiquée dans votre contrat. Les examens blancs de votre parcours vous y préparent.',
      actions: [{ label: 'Voir mon contrat', to: '/espace/contrat', icon: 'open' }],
    });
  }
  if (path.status === 'active' && path.targetDate) {
    const past = path.targetDate < today;
    const goal = certificate ? certificate.name : `Niveau ${path.targetLevel}`;
    events.push({
      id: `target:${path.id}`, kind: 'deadline', title: certificate ? `Date visée : ${certificate.name}` : `Date visée : niveau ${path.targetLevel}`,
      detail: ['Objectif de votre contrat'], day: path.targetDate,
      start: null, end: null, allDay: true, state: past ? 'done' : 'upcoming', stateLabel: past ? 'Passée' : 'Objectif',
      facts: [{ label: 'Objectif', value: goal }, { label: 'Date visée', value: longDay(path.targetDate) }],
      note: 'Votre planning répartit les séances jusqu’à cette date. Elle change par un avenant au contrat.',
      actions: [{ label: 'Voir mon planning', to: '/espace/planning', icon: 'open' }, { label: 'Voir mon contrat', to: '/espace/contrat', icon: 'open' }],
    });
  }
  return events;
}

/** Ancien planning (sans parcours) : les séances de l'inscription en cours. */
export function enrollmentEvents(sessions: SessionSummary[], levelCode: string | null, today: string): CalendarEvent[] {
  return sessions.map((session) => sessionEvent({ ...session, levelCode }, today));
}

// --- Rencontres -------------------------------------------------------------------------------------------------------

function meetingState(meeting: Meeting, party: 'learner' | 'teacher', now: number): [EventState, string] {
  if (meeting.status === 'cancelled') return ['cancelled', 'Annulée'];
  if (meeting.status === 'held') return ['done', 'A eu lieu'];
  if (meeting.status === 'absent') return ['missed', party === 'teacher' ? 'Élève absent' : 'Absence'];
  if (now >= time(meeting.endsAt)) return party === 'teacher' ? ['late', 'À compléter'] : ['done', 'Passée'];
  if (now >= time(meeting.startsAt)) return ['now', 'En cours'];
  return ['upcoming', joinSoon(meeting, new Date(now)) ? 'Bientôt' : 'Prévue'];
}

const meetingTitle = (withName: string | null) => (withName ? `Rencontre avec ${withName}` : 'Rencontre en visio');

function meetingEvent({ learnerId, withName, meeting }: CalendarMeeting, party: 'learner' | 'teacher', now: number): CalendarEvent {
  const [state, stateLabel] = meetingState(meeting, party, now);
  const live = state === 'upcoming' || state === 'now';
  const facts = [
    ...(withName ? [{ label: party === 'teacher' ? 'Élève' : 'Professeur', value: withName }] : []),
    { label: 'Durée', value: `${meeting.durationMinutes} min` },
    ...(live ? [{ label: 'Visio', value: meeting.link ? serviceName(meeting.service) : 'Lien pas encore donné par le professeur' }] : []),
    ...(meeting.movedFrom ? [{ label: 'Déplacée', value: `au lieu du ${meetingMoment(meeting.movedFrom)}` }] : []),
    ...(meeting.moveReason ? [{ label: 'Motif du déplacement', value: meeting.moveReason }] : []),
    ...(meeting.cancelReason ? [{ label: 'Motif de l’annulation', value: meeting.cancelReason }] : []),
  ];
  const actions: EventAction[] = [];
  if (live && meeting.link) {
    actions.push({ label: 'Rejoindre la rencontre', href: meeting.link, primary: state === 'now' || joinSoon(meeting, new Date(now)), icon: 'join' });
  }
  if (party === 'teacher' && meeting.canReport && meeting.status === 'planned') {
    actions.push({ label: 'Noter la rencontre', run: 'report', primary: true, icon: 'report' });
  }
  actions.push(party === 'teacher'
    ? { label: 'Ouvrir la fiche de l’élève', to: `/espace/eleves/${encodeURIComponent(learnerId)}?onglet=rencontres`, icon: 'open' }
    : { label: 'Gérer mes rencontres', to: '/espace/rencontres', icon: 'open' });
  return {
    id: `meeting:${meeting.id}`, kind: 'meeting', title: meetingTitle(withName),
    detail: [live ? (meeting.link ? serviceName(meeting.service) : 'Lien à venir') : stateLabel],
    day: parisDay(meeting.startsAt), start: meeting.startsAt, end: meeting.endsAt, allDay: false, state, stateLabel, facts,
    note: meeting.report ? `Compte rendu : ${meeting.report}` : party === 'learner' && live
      ? 'Déplacer ou annuler cette rencontre : « Gérer mes rencontres ».' : undefined,
    actions, urgent: state === 'late',
    report: party === 'teacher' && meeting.canReport ? { meeting, learnerName: withName ?? 'votre élève' } : undefined,
  };
}

function projectedEvent(item: ProjectedMeeting, party: 'learner' | 'teacher'): CalendarEvent {
  return {
    id: `projected:${item.seriesId}:${item.startsAt}`, kind: 'meeting', title: meetingTitle(item.withName), detail: ['Rencontre régulière'],
    day: parisDay(item.startsAt), start: item.startsAt, end: item.endsAt, allDay: false, state: 'projected', stateLabel: 'Rencontre régulière',
    facts: [
      ...(item.withName ? [{ label: party === 'teacher' ? 'Élève' : 'Professeur', value: item.withName }] : []),
      { label: 'Durée', value: `${item.durationMinutes} min` },
    ],
    note: 'Prévue par le rythme de vos rencontres : elle sera créée huit semaines à l’avance, avec le lien de la visio.',
    actions: [party === 'teacher'
      ? { label: 'Ouvrir la fiche de l’élève', to: `/espace/eleves/${encodeURIComponent(item.learnerId)}?onglet=rencontres`, icon: 'open' }
      : { label: 'Gérer mes rencontres', to: '/espace/rencontres', icon: 'open' }],
  };
}

export function meetingEvents(calendar: MeetingCalendar, party: 'learner' | 'teacher', now: number): CalendarEvent[] {
  return [
    ...calendar.meetings.map((item) => meetingEvent(item, party, now)),
    ...calendar.projected.map((item) => projectedEvent(item, party)),
  ];
}

// --- Quiz LinguaKlar ------------------------------------------------------------------------------------------------------

const levelStates: Record<LevelGame['status'], [EventState, string]> = {
  scheduled: ['upcoming', 'Programmé'], open: ['now', 'Salle ouverte'], running: ['now', 'En cours'], finished: ['done', 'Terminé'],
  cancelled: ['cancelled', 'Annulé'],
};
const scheduleWeekdays: Record<string, number> = { monday: 1, wednesday: 3, friday: 5 };

function levelGameEvent(game: LevelGame, overview: LevelOverview): CalendarEvent {
  const [state, stateLabel] = levelStates[game.status];
  const replay = game.replay.available && game.status === 'finished';
  return {
    id: `linguaklar:${game.id}`, kind: 'linguaklar', title: game.title, detail: [plural(game.questionCount, 'question')],
    day: parisDay(game.startsAt), start: game.startsAt, end: game.finishedAt ?? isoPlus(game.startsAt, QUIZ_MINUTES), allDay: false,
    state, stateLabel,
    facts: [
      { label: 'Niveau', value: game.levelCode },
      { label: 'Début', value: `le ${longDay(parisDay(game.startsAt))} à ${clockOf(game.startsAt)}` },
      { label: 'Salle ouverte', value: `dès ${clockOf(game.opensAt)}` },
      { label: 'Questions', value: `${game.questionCount} de ${overview.schedule.questionSeconds} s` },
      ...(game.players ? [{ label: 'Joueurs', value: String(game.players) }] : []),
      ...(game.joined ? [{ label: 'Vous', value: game.status === 'finished' ? 'Vous avez joué ce quiz' : 'Vous êtes dans la salle' }] : []),
      ...(replay && game.replay.until ? [{ label: 'Rejeu', value: `jusqu’au ${longDay(parisDay(game.replay.until))}` }] : []),
    ],
    note: 'Quiz ouvert à tous les élèves de votre niveau, animé par LinguaKlar.',
    actions: game.canJoin ? [{ label: 'Rejoindre le quiz', to: levelQuizPath(game.id), primary: true, icon: 'play' }]
      : replay ? [{ label: 'Rejouer ce quiz', to: levelQuizPath(game.id), primary: true, icon: 'replay' }]
      : [{ label: 'Voir les quiz LinguaKlar', to: levelQuizPath(game.id), icon: 'open' }],
  };
}

/** Quiz du niveau (programmés, en cours, terminés) et créneaux à venir du calendrier fixe qui n'ont pas encore leur quiz. */
export function linguaKlarEvents(overview: LevelOverview, period: Period, now: number): CalendarEvent[] {
  if (!overview.levelCode) return [];
  const events = overview.games.map((game) => levelGameEvent(game, overview));
  const taken = overview.games.map((game) => time(game.startsAt));
  const weekdays = new Set(overview.schedule.days.map((day) => scheduleWeekdays[day]));
  const today = parisToday(new Date(now));
  for (const day of dayList(period.from < today ? today : period.from, period.to)) {
    if (!weekdays.has(weekdayOf(day))) continue;
    const startsAt = parisInstant(day, overview.schedule.time);
    const start = time(startsAt);
    if (start + 20 * MINUTE <= now || taken.some((value) => Math.abs(value - start) < MINUTE)) continue;
    events.push({
      id: `linguaklar-slot:${day}`, kind: 'linguaklar', title: `Quiz LinguaKlar · ${overview.levelCode}`,
      detail: [plural(overview.schedule.questionCount, 'question')], day, start: startsAt, end: isoPlus(startsAt, QUIZ_MINUTES), allDay: false,
      state: 'projected', stateLabel: 'Au programme',
      facts: [
        { label: 'Niveau', value: overview.levelCode },
        { label: 'Début', value: `le ${longDay(day)} à ${clockOf(startsAt)}` },
        { label: 'Salle ouverte', value: `${overview.schedule.opensMinutesBefore} min avant` },
        { label: 'Questions', value: `${overview.schedule.questionCount} de ${overview.schedule.questionSeconds} s` },
      ],
      note: `Quiz ouvert à tous les élèves du niveau ${overview.levelCode}, lundi, mercredi et vendredi : la salle ouvre ${overview.schedule.opensMinutesBefore} minutes avant.`,
      actions: [{ label: 'Voir les quiz LinguaKlar', to: levelQuizPath(), icon: 'open' }],
    });
  }
  return events;
}

// --- Quiz en direct -----------------------------------------------------------------------------------------------------

/** Élève : parties de ses classes et de son école en cours (salle ouverte ou questions), qu'il peut rejoindre. */
export function currentLiveEvents(games: LiveCurrentGame[], now: number): CalendarEvent[] {
  return games.filter((game) => game.host !== 'linguaklar' && game.scopeKind !== 'level' && game.scopeKind !== 'match').map((game) => {
    const start = game.startsAt ?? game.createdAt;
    const lobby = game.status === 'lobby';
    const end = new Date(Math.max(time(start) + QUIZ_MINUTES * MINUTE, now + 5 * MINUTE)).toISOString();
    return {
      id: `live:${game.id}`, kind: 'live' as const, title: game.title, detail: [game.scopeName], day: parisDay(start), start, end, allDay: false,
      state: 'now' as const, stateLabel: lobby ? 'Salle ouverte' : 'En cours',
      facts: [{ label: 'Classe ou école', value: game.scopeName }, { label: 'Niveau', value: game.levelCode }, { label: 'Ouvert', value: `à ${clockOf(start)}` }],
      note: 'Quiz lancé par un professeur pour votre classe ou votre école.',
      actions: [game.joined
        ? { label: 'Reprendre la partie', to: `/espace/quiz/jouer/${encodeURIComponent(game.id)}`, primary: true, icon: 'play' as const }
        : game.code ? { label: 'Rejoindre la partie', to: `/espace/quiz/rejoindre?code=${encodeURIComponent(game.code)}`, primary: true, icon: 'play' as const }
        : { label: 'Rejoindre un quiz', to: '/espace/quiz/rejoindre', primary: true, icon: 'play' as const }],
    };
  });
}

/** Professeur : parties qu'il anime et celles de ses classes et de son école (en cours, terminées, annulées). */
export function hostedLiveEvents(games: LiveGameSummary[], now: number): CalendarEvent[] {
  return games.filter((game) => game.scope.kind === 'class' || game.scope.kind === 'school').map((game) => {
    const start = game.startedAt ?? game.createdAt;
    const ended = game.status === 'finished' || game.status === 'cancelled';
    const finish = game.finishedAt ? time(game.finishedAt) : ended ? time(start) : now;
    const end = new Date(Math.max(time(start) + QUIZ_MINUTES * MINUTE, finish)).toISOString();
    const [state, stateLabel]: [EventState, string] = game.status === 'finished' ? ['done', 'Terminé'] : game.status === 'cancelled'
      ? ['cancelled', 'Annulé'] : ['now', game.status === 'lobby' ? 'Salle ouverte' : 'En cours'];
    return {
      id: `live:${game.id}`, kind: 'live' as const, title: game.title, detail: [game.scope.name], day: parisDay(start), start, end, allDay: false,
      state, stateLabel,
      facts: [
        { label: game.scope.kind === 'class' ? 'Classe' : 'École', value: game.scope.name },
        { label: 'Niveau', value: game.levelCode },
        { label: 'Questions', value: String(game.questionCount) },
        { label: 'Joueurs', value: String(game.players) },
        { label: 'Animation', value: game.mine ? 'Vous' : 'Un autre professeur' },
      ],
      actions: [{
        label: !ended && game.mine ? 'Reprendre l’animation' : ended ? 'Voir les résultats' : 'Voir la partie',
        to: `/espace/quiz/partie/${encodeURIComponent(game.id)}`, primary: !ended && game.mine, icon: 'open' as const,
      }],
    };
  });
}

// --- Défis ----------------------------------------------------------------------------------------------------------------

export function challengeEvents(challenges: Challenge[], now: number): CalendarEvent[] {
  return challenges.map((challenge) => {
    const author = challenge.me.role === 'author';
    const open = challenge.status === 'open' && time(challenge.dueAt) > now;
    const game = gameLabels[challenge.game]?.label ?? 'Jeu';
    const entry = challenge.me.status;
    let state: EventState = open ? 'upcoming' : 'done';
    let stateLabel = open ? (author ? 'Ouvert' : entry && entry !== 'pending' ? entryStatusLabels[entry] : 'À relever') : 'Terminé';
    if (challenge.status === 'cancelled') [state, stateLabel] = ['cancelled', 'Annulé'];
    return {
      id: `challenge:${challenge.id}`, kind: 'challenge' as const,
      title: author ? `Défi lancé à ${challenge.scope.name}` : `Défi de ${challenge.author.name}`,
      detail: [game, `fin à ${clockOf(challenge.dueAt)}`], day: parisDay(challenge.dueAt), start: challenge.dueAt, end: null, allDay: true,
      state, stateLabel,
      facts: [
        { label: 'Jeu', value: game },
        ...(challenge.targetScore !== null ? [{ label: 'Score à battre', value: `${challenge.targetScore} points` }] : []),
        { label: 'Se termine', value: `le ${longDay(parisDay(challenge.dueAt))} à ${clockOf(challenge.dueAt)}` },
        ...(author ? [{ label: 'Participants', value: `${challenge.counts.played} sur ${challenge.counts.participants} ont joué` }] : []),
        ...(!author && challenge.me.bestScore !== null ? [{ label: 'Votre meilleur score', value: `${challenge.me.bestScore} points` }] : []),
      ],
      actions: [
        ...(challenge.me.canPlay && open ? [{ label: 'Relever le défi', to: gameHref(challenge.game, challenge.id), primary: true, icon: 'play' as const }] : []),
        { label: author ? 'Voir mes défis lancés' : 'Voir mes défis', to: '/espace/jeux/defis', icon: 'open' as const },
      ],
    };
  });
}

// --- Échéances du profil --------------------------------------------------------------------------------------------------

/** Élève de moins de 15 ans sans suiveur accepté : dernier jour pour qu'un suiveur accepte (EVO-102). */
export function minorEvents(minor: MinorStatus | undefined, today: string): CalendarEvent[] {
  if (!minor?.deadline || minor.followerAccepted) return [];
  const day = parisDay(minor.deadline);
  return [{
    id: 'deadline:minor', kind: 'deadline', title: 'Dernier jour pour qu’un suiveur accepte', detail: ['Moins de 15 ans'], day, start: null, end: null,
    allDay: true, state: day < today ? 'late' : 'upcoming', stateLabel: 'Échéance', urgent: true,
    facts: [{ label: 'Échéance', value: longDay(day) }],
    note: 'Vous avez moins de 15 ans : un parent ou un tuteur doit accepter de suivre vos progrès d’ici cette date. Sans suiveur à cette date, votre compte et vos données seront supprimés.',
    actions: [{ label: 'Inviter un suiveur', to: '/espace/profil?onglet=suiveurs', primary: true, icon: 'plan' }],
  }];
}

/** Professeur sans certificat vérifié : échéance des 30 jours pour en déposer un (EVO-108). */
export function teachingEvents(teaching: TeachingQualification | null | undefined, today: string): CalendarEvent[] {
  if (!teaching || teaching.status === 'qualified' || !teaching.deadline) return [];
  const day = parisDay(teaching.deadline);
  const pending = teaching.status === 'pending';
  return [{
    id: 'deadline:teaching', kind: 'deadline', title: pending ? 'Échéance : certificat en cours de vérification' : 'Échéance : certificat de langue à déposer',
    detail: ['Certificat de langue'], day, start: null, end: null, allDay: true, state: day < today ? 'late' : 'upcoming',
    stateLabel: teaching.status === 'expired' ? 'Passée' : 'Échéance', urgent: !pending,
    facts: [{ label: 'Échéance', value: longDay(day) }],
    note: pending ? 'L’équipe LinguaKlar vérifie votre certificat. Jusqu’à l’échéance, vous restez dans l’annuaire et pouvez accueillir de nouveaux élèves.'
      : 'Il faut un certificat d’allemand de niveau B1 au moins. Sans certificat vérifié à l’échéance, vous gardez vos élèves mais quittez l’annuaire et n’en prenez plus de nouveaux.',
    actions: [{ label: pending ? 'Voir mon certificat' : 'Déposer un certificat', to: '/espace/profil?onglet=certificats', primary: !pending, icon: 'open' }],
  }];
}

/** Professeur : date visée du parcours en cours de chacun de ses élèves. */
export function learnerTargetEvents(learners: { learnerId: string; name: string; targetDate: string | null; targetLevel: string | null }[],
  today: string): CalendarEvent[] {
  return learners.filter((learner) => learner.targetDate).map((learner) => {
    const day = learner.targetDate as string;
    const past = day < today;
    return {
      id: `target:${learner.learnerId}`, kind: 'deadline' as const, title: `Date visée de ${learner.name}`,
      detail: [learner.targetLevel ? `Niveau ${learner.targetLevel}` : 'Objectif du contrat'], day, start: null, end: null, allDay: true,
      state: past ? 'done' as const : 'upcoming' as const, stateLabel: past ? 'Passée' : 'Objectif',
      facts: [{ label: 'Élève', value: learner.name }, ...(learner.targetLevel ? [{ label: 'Niveau visé', value: learner.targetLevel }] : []),
        { label: 'Date visée', value: longDay(day) }],
      actions: [{ label: 'Ouvrir la fiche de l’élève', to: `/espace/eleves/${encodeURIComponent(learner.learnerId)}`, icon: 'open' as const }],
    };
  });
}

// --- Assemblage ---------------------------------------------------------------------------------------------------------

/** Événements de la période, dans l'ordre : jour, toute la journée d'abord, heure, type. */
export function inPeriod(events: CalendarEvent[], period: Period): CalendarEvent[] {
  const seen = new Set<string>();
  return events.filter((event) => {
    if (event.day < period.from || event.day > period.to || seen.has(event.id)) return false;
    seen.add(event.id);
    return true;
  }).sort(compareEvents);
}

export function compareEvents(a: CalendarEvent, b: CalendarEvent) {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  if (!a.allDay) {
    const gap = time(a.start) - time(b.start);
    if (gap) return gap;
  }
  return eventKinds.indexOf(a.kind) - eventKinds.indexOf(b.kind) || a.title.localeCompare(b.title, 'fr');
}
