/**
 * Accueil « Aujourd’hui » de l'élève : prochaine séance, objectif, cartes du jour et recommandation d'exercices (P2),
 * semaine, séances à faire, résultats et derniers messages de chaque fil. Vague 3 (EVO-014) : séance « Modifiée par votre
 * professeur » et carte « Proposé par votre professeur ». Vague 4 : objectif « certificat » (EVO-021 : ligne « Objectif :
 * telc Deutsch B1 · session le … », prochain examen blanc au format) et carte « Être accompagné par un professeur » (EVO-023,
 * composant du lot F12, masquée pour un élève suivi). Écoles (EVO-103) : ligne « Rejoindre une école » pour l'élève sans
 * école ni professeur.
 */
import { useState } from 'react';
import {
  ArrowRight, Award, BookOpen, CalendarClock, CalendarDays, CalendarRange, ChartNoAxesCombined, Check, ClipboardCheck, Clock, Handshake, LibraryBig,
  ListChecks, MessageCircle, PencilLine, Play, Reply, School, Target,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui';
import { CertificateGoalLine, examDateText } from '../../components/CertificateEquivalences';
import type { Profile } from '../../integration/api';
import { FindTeacherCard } from '../directory/FindTeacherCard';
import { Callout, Card, ProgressRing, Sparkline } from '../../design/kit';
import { languageName } from '../../domain/languages';
import { formatMinutes, type PathView } from '../../integration/v2';
import { LevelMark, levelName, longDate, ofLanguage, shortDate } from '../onboarding/onboarding-kit';
import { diagnosticOffered, goalStatus, paceLabel, showDate, type PlannedEnrollment } from './GoalPanel';
import { sessionStatus, type Grade, type SessionSummary } from './LearnerSession';
import {
  addDays, CalendarLegend, capitalize, daysFromToday, formatClock, formatMonthDay, localDate, relativeDay, sameDay,
  startOfWeek, WeekGrid, WeekPager,
} from './learner-calendar';
import {
  activityIcons, byDate, doneActivities, EmptyScene, gradeTitle, JourneyRail, pathProgress, plural, scoreColor, scoreOf,
  stationState, statusTone, type JourneyStation,
} from './learner-common';
import { threadHref, threadKeyOf, type Thread } from '../../integration/exchanges';
import { ThreadAvatar, threadPersonId } from '../exchanges/ThreadView';
import { shortMoment } from '../exchanges/common';
import { CardsTodayCard } from '../cards/CardsTodayCard';
import { PracticeRecoCard } from '../practice/PracticeRecoCard';
import { CourseRecoCard } from '../sessions/CourseRecoCard';
import { NpsCard } from '../feedback/NpsCard';
import { PlanningSessionRow } from './learner-views';
import { StreakCard } from '../streak/streak-ui';
import '../exchanges/home.css';
import { OnlineBadge } from '../presence/OnlineBadge';
import { AdSlot } from '../ads/ads';
import { MeetingHomeCard } from '../meetings/MeetingPages';
import { useLearnerMeetings } from '../meetings/meeting-parts';
import { meetingClock, type Meeting } from '../../integration/meetings';
import { threadTitlePending, TitlePendingMention, useMyTeacherTitle, type MyTeacherTitle } from '../certificates/teacher-title';

function NextSession({ enrollment, next, path }: { enrollment: PlannedEnrollment | null; next?: SessionSummary; path: PathView | null }) {
  const sessions = enrollment?.sessions ?? [];
  // Contrat terminé (EVO-118) : parcours terminé, objectif atteint ; un nouveau contrat est proposé.
  const ended = path?.status === 'completed' && !next;
  const completed = ended || Boolean(sessions.length && !next);
  const action = next?.status === 'planned' ? 'Commencer la séance' : 'Reprendre la séance';
  const done = next ? doneActivities(next) : 0;
  const total = next?.activities.length ?? 0;
  const ring = next ? (total ? (done / total) * 100 : 0) : completed ? 100 : 0;
  return (
    <section className="ld-hero ld-area-hero" aria-labelledby="ld-next-title">
      <div className="ld-hero-copy">
        <p className="ld-hero-caption">Ma prochaine séance</p>
        <h2 id="ld-next-title">{next?.title ?? (ended ? 'Objectif atteint : votre contrat est terminé' : completed ? 'Toutes vos séances sont terminées' : 'Votre parcours se prépare')}</h2>
        <div className="ld-hero-tags">
          <span className="ld-hero-tag"><BookOpen size={14} aria-hidden="true" /> {enrollment ? `${path ? languageName(path.languageId) : 'Allemand'} · ${enrollment.levelCode}` : 'Mon parcours'}</span>
          {path?.targetCertificate
            ? <span className="ld-hero-tag"><Award size={14} aria-hidden="true" /> Objectif : {path.targetCertificate.name}</span>
            : path && path.steps.length > 1 && <span className="ld-hero-tag">Objectif {path.targetLevel}</span>}
          {next && <span className="ld-hero-tag">Séance {next.position} sur {sessions.length}</span>}
          {next?.status === 'late' && <span className="ld-hero-tag is-late">En retard</span>}
          {next?.modified && <span className="ld-hero-tag is-modified">Modifiée par votre professeur</span>}
        </div>
        {next ? (
          <>
            <ul className="ld-hero-meta">
              <li><Clock size={16} aria-hidden="true" /> {next.estimatedMinutes} min</li>
              <li><CalendarClock size={16} aria-hidden="true" /> Échéance : {relativeDay(new Date(next.dueAt))}, {formatClock(next.dueAt)}</li>
            </ul>
            {next.activities.length > 0 && (
              <ol className="ld-hero-steps" aria-label="Activités de la séance">
                {next.activities.map((activity, index) => (
                  <li key={activity.id} className={activity.status === 'completed' ? 'is-done' : activity.status === 'started' ? 'is-started' : undefined}>
                    <span className="ld-hero-step-mark" aria-hidden="true">
                      {activity.status === 'completed' ? <Check size={13} strokeWidth={3} /> : activityIcons[activity.kind] ?? <BookOpen size={15} />}
                    </span>
                    <span className="ld-hero-step-text"><small aria-hidden="true">{String(index + 1).padStart(2, '0')}</small>{activity.title}</span>
                    {activity.status === 'completed' && <span className="sr-only"> (terminée)</span>}
                    {activity.status === 'started' && <span className="sr-only"> (en cours)</span>}
                  </li>
                ))}
              </ol>
            )}
          </>
        ) : (
          <p className="ld-hero-text">{ended
            ? 'Bravo ! Fixez votre prochain objectif : votre nouveau contrat part du niveau atteint, sans repasser le test.'
            : completed ? 'Consultez vos résultats pour retrouver le travail effectué.' : 'Vos séances apparaîtront dès que votre planning sera validé.'}</p>
        )}
        <div className="ld-hero-actions">
          {next
            ? <Link className="btn btn-primary btn-lg ld-hero-action" to={`/espace/seance/${next.id}`}><Play size={18} fill="currentColor" aria-hidden="true" /> {action}</Link>
            : ended
            ? <>
                <Link className="btn btn-primary btn-lg ld-hero-action" to="/espace/accueil/objectif">Créer mon nouveau contrat <ArrowRight size={18} aria-hidden="true" /></Link>
                <Link className="btn btn-ghost btn-lg" to="/espace/progres?onglet=resultats">Voir mes résultats</Link>
              </>
            : <Link className="btn btn-primary btn-lg ld-hero-action" to={completed ? '/espace/progres?onglet=resultats' : enrollment || path ? '/espace/planning' : '/espace/accueil'}>
                {completed ? 'Voir mes résultats' : enrollment || path ? 'Voir mon planning' : 'Construire mon parcours'} <ArrowRight size={18} aria-hidden="true" /></Link>}
        </div>
      </div>
      <div className="ld-hero-visual">
        <ProgressRing value={ring} size={124} stroke={6} color="var(--brand)"
          label={next ? `${done} activité${done > 1 ? 's' : ''} terminée${done > 1 ? 's' : ''} sur ${total}` : completed ? 'Parcours terminé' : 'Aucune séance'}>
          <span className="ld-ring-text">
            {next ? <><strong>{done}/{total}</strong><small>activités</small></>
              : completed ? <><strong>100 %</strong><small>terminé</small></> : <><CalendarClock size={34} aria-hidden="true" /><small>bientôt</small></>}
          </span>
        </ProgressRing>
      </div>
    </section>
  );
}

/** Stations du chemin « accueil » : départ, niveaux du parcours, objectif (ou, sans parcours, départ et niveau visé). */
function homeJourney(enrollment: PlannedEnrollment, path: PathView | null) {
  if (path && path.steps.length) {
    const progress = pathProgress(path);
    const stations: JourneyStation[] = [
      { key: 'start', code: path.startLevel, title: 'Départ', state: 'done' },
      ...progress.steps.map((step, index): JourneyStation => {
        const last = index === progress.steps.length - 1;
        const state = stationState(step.status);
        return { key: step.id, code: step.levelCode, state, goal: last,
          title: last ? 'Objectif' : state === 'done' ? 'Validé' : state === 'current' ? 'En cours' : 'À venir',
          caption: last ? shortDate(path.targetDate) : undefined };
      }),
    ];
    return { stations, position: progress.position, percent: progress.percent };
  }
  const { goal, sessions } = enrollment;
  const complete = sessions.filter((session) => session.status === 'completed').length;
  const share = sessions.length ? complete / sessions.length : 0;
  return {
    stations: [
      { key: 'start', title: 'Départ', state: 'done' },
      { key: 'goal', code: goal.targetLevel, title: 'Objectif', caption: showDate(goal.targetDate), state: share >= 1 ? 'done' : 'current', goal: true },
    ] satisfies JourneyStation[],
    position: share,
    percent: Math.round(share * 100),
  };
}

function GoalCard({ enrollment, path }: { enrollment: PlannedEnrollment | null; path: PathView | null }) {
  if (!enrollment) {
    return (
      <Card className="ld-area-goal" title="Mon objectif" icon={<Target size={19} />}>
        <EmptyScene art="calendar" compact title="Aucun parcours pour le moment" description="Votre parcours s’affichera ici dès qu’il vous sera attribué." />
      </Card>
    );
  }
  const { goal, sessions } = enrollment;
  const complete = sessions.filter((session) => session.status === 'completed').length;
  const status = goalStatus[goal.status];
  const target = path?.targetDate ?? goal.targetDate;
  const remaining = target ? daysFromToday(localDate(target)) : null;
  const journey = homeJourney(enrollment, path);
  // Prochain jalon : bilan, examen de passage ou examen blanc au format du certificat visé (EVO-021).
  const milestone = byDate(sessions.filter((session) => session.status !== 'completed'
    && session.activities.some((activity) => activity.kind === 'assessment' || activity.kind === 'mock')), (session) => session.dueAt)[0];
  const mockMilestone = Boolean(milestone?.activities.some((activity) => activity.kind === 'mock' && activity.status !== 'completed'));
  const certificate = path?.targetCertificate ?? null;
  const language = path ? languageName(path.languageId) : 'Allemand';
  const level = path?.targetLevel ?? goal.targetLevel;
  return (
    <Card className="ld-area-goal ld-goal" title="Mon objectif" description={`${language} ${level} · ${path ? path.difficulty.label : paceLabel(goal.template)}`}
      icon={certificate ? <Award size={19} /> : <Target size={19} />} action={<Badge tone={status.tone}>{status.label}</Badge>}>
      <CertificateGoalLine certificate={certificate} examDate={path?.examDate} className="ld-goal-certificate" />
      <JourneyRail stations={journey.stations} position={journey.position} marker={`${journey.percent} %`}
        label={`Chemin vers ${levelName(level)} : ${journey.percent} % du parcours réalisé`} />
      <ul className="ld-goal-stats">
        <li><strong>{complete}<small>/{sessions.length}</small></strong><span>séances faites</span></li>
        <li className={remaining !== null && remaining < 0 ? 'is-late' : undefined}>
          <strong>{remaining === null ? '—' : remaining < 0 ? 'Passée' : remaining === 0 ? 'Jour J' : remaining}</strong>
          <span>{remaining !== null && remaining > 0 ? `jour${remaining > 1 ? 's' : ''} restant${remaining > 1 ? 's' : ''}` : 'date cible'}</span>
        </li>
        <li><strong>{target ? formatMonthDay(localDate(target)).replace('.', '') : '—'}</strong><span>date cible</span></li>
      </ul>
      {milestone && (
        <Link className="ld-goal-next" to={`/espace/seance/${milestone.id}`}>
          <span className="ld-goal-next-icon" aria-hidden="true">{mockMilestone ? <Award size={17} /> : <ClipboardCheck size={17} />}</span>
          <span className="ld-goal-next-text"><small>{mockMilestone ? 'Prochain examen blanc' : 'Prochain bilan'}</small><strong>{mockMilestone
            ? milestone.activities.find((activity) => activity.kind === 'mock' && activity.status !== 'completed')?.title ?? milestone.title : milestone.title}</strong></span>
          <time dateTime={milestone.dueAt}>{capitalize(relativeDay(new Date(milestone.dueAt)))}</time>
        </Link>
      )}
      <Link className="text-link ld-card-link" to="/espace/planning">Voir mon objectif <ArrowRight size={15} aria-hidden="true" /></Link>
    </Card>
  );
}

const weekNames: Record<number, string> = { [-1]: 'Semaine dernière', 0: 'Cette semaine', 1: 'Semaine prochaine' };

function WeekCard({ sessions, meetings = [] }: { sessions: SessionSummary[]; meetings?: Meeting[] }) {
  const [offset, setOffset] = useState(0);
  const start = addDays(startOfWeek(new Date()), offset * 7);
  const end = addDays(start, 6);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(start, index);
    return {
      date,
      events: [
        ...byDate(sessions.filter((session) => sameDay(new Date(session.dueAt), date)), (session) => session.dueAt).map((session) => ({
          key: session.id, title: session.title, meta: `${session.estimatedMinutes} min`, tone: statusTone[session.status],
          label: sessionStatus[session.status].label,
        })),
        // EVO-137 : rencontres en visio prévues ce jour-là (heure de Paris).
        ...meetings.filter((meeting) => meeting.status === 'planned' && sameDay(new Date(meeting.startsAt), date)).map((meeting) => ({
          key: meeting.id, title: 'Rencontre en visio', meta: `${meetingClock(meeting.startsAt)} · ${meeting.durationMinutes} min`,
          tone: 'meeting' as const, label: 'rencontre avec votre professeur',
        })),
      ],
    };
  });
  const count = days.reduce((sum, day) => sum + day.events.filter((event) => event.tone !== 'meeting').length, 0);
  const done = days.reduce((sum, day) => sum + day.events.filter((event) => event.tone === 'done').length, 0);
  const meetingCount = days.reduce((sum, day) => sum + day.events.filter((event) => event.tone === 'meeting').length, 0);
  return (
    <Card className="ld-area-week ld-week" title="Ma semaine" icon={<CalendarDays size={19} />}
      description={count ? `${plural(count, 'séance')} · ${done} terminée${done > 1 ? 's' : ''}` : offset ? 'Aucune séance cette semaine-là' : 'Aucune séance cette semaine'}
      action={count ? <span className="ld-week-meter" role="img" aria-label={`${done} séances terminées sur ${count}`}>
        {Array.from({ length: count }, (_, index) => <i key={index} className={index < done ? 'is-done' : undefined} />)}</span> : undefined}>
      <div className="ld-week-bar">
        <WeekPager label={weekNames[offset] ?? `Semaine du ${formatMonthDay(start)}`} position={`${formatMonthDay(start)} – ${formatMonthDay(end)}`}
          onPrevious={() => setOffset((value) => value - 1)} onNext={() => setOffset((value) => value + 1)}
          onToday={offset ? () => setOffset(0) : undefined} />
        <CalendarLegend items={[{ tone: 'done', label: 'Terminée' }, { tone: 'current', label: 'En cours' }, { tone: 'todo', label: 'À venir' }, { tone: 'late', label: 'En retard' },
          ...(meetingCount ? [{ tone: 'meeting' as const, label: 'Rencontre en visio' }] : [])]} />
      </div>
      <WeekGrid days={days} variant="strip" label={`Séances du ${formatMonthDay(start)} au ${formatMonthDay(end)}`} />
    </Card>
  );
}

function TodoCard({ sessions }: { sessions: SessionSummary[] }) {
  const gap = (session: SessionSummary) => daysFromToday(new Date(session.dueAt));
  const overdue = sessions.filter((session) => session.status === 'late' || (session.status !== 'completed' && gap(session) < 0));
  const today = sessions.filter((session) => !overdue.includes(session) && gap(session) === 0);
  const future = byDate(sessions.filter((session) => session.status !== 'completed' && gap(session) > 0), (session) => session.dueAt);
  const upcoming = future.slice(0, Math.max(2, 4 - overdue.length - today.length));
  const groups = [
    { id: 'late', label: 'À rattraper', items: overdue },
    { id: 'today', label: 'Aujourd’hui', items: today },
    { id: 'next', label: 'Prochainement', items: upcoming },
  ].filter((group) => group.items.length);
  const pending = [...overdue, ...today].filter((session) => session.status !== 'completed').length;
  const later = future.length - upcoming.length;
  return (
    <Card flush className="ld-area-todo ld-todo" title="À faire" icon={<ListChecks size={19} />}
      description={pending ? `${plural(pending, 'séance')} à terminer dès que possible` : 'Vous êtes à jour'}>
      {groups.length === 0 ? (
        <EmptyScene art="calendar" title="Rien à faire pour le moment" description="Vos prochaines séances apparaîtront ici."
          action={<Link className="btn btn-soft btn-sm" to="/espace/planning">Voir mon planning</Link>} />
      ) : (
        <div className="ld-todo-body">
          {groups.map((group) => (
            <div key={group.id} className={`ld-group is-${group.id}`}>
              <p className="ld-group-label">{group.label}<span>{group.items.length}</span></p>
              <ul className="kit-list ld-list lc-stagger">{group.items.map((session) => <li key={session.id}><PlanningSessionRow session={session} /></li>)}</ul>
            </div>
          ))}
        </div>
      )}
      {groups.length > 0 && (
        <Link className="ld-todo-more" to="/espace/planning">
          <CalendarRange size={16} aria-hidden="true" />
          <span>{later > 0 ? `${plural(later, 'autre séance', 'autres séances')} planifiée${later > 1 ? 's' : ''}` : 'Tout mon planning'}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
    </Card>
  );
}

function ResultsPreview({ results, sessions }: { results: Grade[]; sessions: SessionSummary[] }) {
  const ordered = byDate(results, (grade) => grade.submittedAt);
  const scores = ordered.map(scoreOf);
  const average = scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : 0;
  const recent = [...ordered].reverse().slice(0, 3);
  const trend = scores.slice(-10);
  return (
    <Card className="ld-area-results ld-results-preview" title="Derniers résultats" icon={<ChartNoAxesCombined size={19} />}>
      {results.length === 0 ? (
        <EmptyScene art="chart" compact title="Aucun résultat pour le moment" description="Terminez un exercice pour voir votre score ici." />
      ) : (
        <>
          <div className="ld-score-head">
            <div className="ld-score-main"><strong>{average}<span> %</span></strong><small>score moyen · {plural(results.length, 'exercice')}</small></div>
            {trend.length > 1 && <Sparkline values={trend} width={200} height={52} label={`Évolution des scores : ${trend.map((value) => `${value} %`).join(', ')}`} />}
          </div>
          <ul className="ld-score-list">
            {recent.map((grade) => {
              const score = scoreOf(grade);
              return (
                <li key={grade.id}>
                  <span className="ld-score-name"><strong>{gradeTitle(grade, sessions).title}</strong><small>{capitalize(relativeDay(new Date(grade.submittedAt)))}</small></span>
                  <span className="ld-meter" aria-hidden="true"><span style={{ width: `${score}%`, background: scoreColor(score) }} /></span>
                  <b>{grade.correct}/{grade.total}</b>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Link className="text-link ld-card-link" to="/espace/progres?onglet=resultats">Tous les résultats <ArrowRight size={15} aria-hidden="true" /></Link>
    </Card>
  );
}

/** Derniers messages de chaque fil (professeur, correcteur, équipe) et « Répondre ». */
function MessagePreview({ threads, teacherTitle }: { threads: Thread[] | null; teacherTitle: MyTeacherTitle }) {
  const active = (threads ?? []).filter((thread) => thread.lastMessage)
    .sort((a, b) => (b.lastMessage?.sentAt ?? '').localeCompare(a.lastMessage?.sentAt ?? ''));
  const unread = active.reduce((sum, thread) => sum + thread.unread, 0);
  return (
    <Card className="ld-area-message ld-message-card" title="Derniers messages" icon={<MessageCircle size={19} />}
      action={unread ? <Badge tone="blue">{unread} non lu{unread > 1 ? 's' : ''}</Badge> : undefined}>
      {active.length ? (
        <ul className="ld-thread-previews">
          {active.slice(0, 3).map((thread) => {
            const last = thread.lastMessage;
            if (!last) return null;
            const own = last.authorRole === 'learner';
            return (
              <li key={threadKeyOf(thread)} className={thread.unread ? 'is-unread' : undefined}>
                <ThreadAvatar thread={thread} side="learner" size={36} />
                <div className="ld-thread-preview">
                  <span className="ld-thread-preview-top"><strong>{thread.title}</strong><OnlineBadge id={threadPersonId(thread, 'learner')} /><time dateTime={last.sentAt}>{shortMoment(last.sentAt)}</time></span>
                  {threadTitlePending(thread, teacherTitle) && <TitlePendingMention className="ld-thread-title-pending" />}
                  <p>{own ? 'Vous : ' : ''}{last.preview}</p>
                  <Link className="ld-thread-reply" to={threadHref(thread.learnerId, thread.channel, thread.followerId)} aria-label={`Répondre à ${thread.title}`}>
                    <Reply size={14} aria-hidden="true" /> Répondre</Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : <EmptyScene art="messages" compact title="Aucun message pour le moment" description="Écrivez à votre professeur ou à l’équipe : la réponse arrivera ici." />}
      <Link className="text-link ld-card-link" to="/espace/messages">{active.length ? 'Tous les messages' : 'Écrire un message'} <ArrowRight size={15} aria-hidden="true" /></Link>
    </Card>
  );
}

function LibraryCard({ path }: { path: PathView | null }) {
  const shortcuts = [
    { icon: <BookOpen size={15} aria-hidden="true" />, label: 'Revoir une leçon', tone: 'lesson' },
    { icon: <PencilLine size={15} aria-hidden="true" />, label: 'Refaire un exercice', tone: 'exercise' },
    { icon: <ClipboardCheck size={15} aria-hidden="true" />, label: 'S’entraîner au bilan', tone: 'practice' },
  ];
  return (
    <section className="ld-area-library ld-library" aria-labelledby="ld-library-title">
      <div className="ld-library-main">
        <div className="ld-library-head">
          <span className="ld-library-icon" aria-hidden="true"><LibraryBig size={22} /></span>
          <div>
            <h2 id="ld-library-title">Bibliothèque</h2>
            <p>Tous les cours {path ? `${ofLanguage(languageName(path.languageId))} ` : ''}à tout moment, en plus de vos séances.</p>
          </div>
        </div>
        <Link className="btn btn-soft btn-sm ld-library-link" to="/espace/bibliotheque">Ouvrir la bibliothèque <ArrowRight size={15} aria-hidden="true" /></Link>
      </div>
      <ul className="ld-library-shortcuts">{shortcuts.map((item) => <li key={item.label} className={`is-${item.tone}`}><span>{item.icon}</span>{item.label}</li>)}</ul>
    </section>
  );
}

/** Bandeau d'une proposition de contrat qui attend la réponse de l'élève. */
function ContractBanner({ path }: { path: PathView }) {
  const pending = path.contract.pending;
  if (!pending?.canAccept) return null;
  return (
    <section className="ld-contract-banner lc-enter" aria-labelledby="ld-contract-title">
      <span className="ld-contract-icon" aria-hidden="true"><Handshake size={22} /></span>
      <div className="ld-contract-text">
        <p className="ld-contract-kicker">Proposition n° {pending.number} · votre réponse est attendue</p>
        <h2 id="ld-contract-title">{pending.proposedBy === 'teacher' ? 'Votre professeur vous propose un nouveau contrat'
          : pending.proposedBy === 'system' ? 'Contrat transmis à votre nouveau professeur' : 'Un nouveau contrat vous est proposé'}</h2>
        <ul className="ld-contract-terms">
          <li><LevelMark code={pending.terms.targetLevel} size="sm" /> {levelName(pending.terms.targetLevel)}</li>
          <li><CalendarRange size={15} aria-hidden="true" /> {longDate(pending.terms.targetDate)}</li>
          <li><Clock size={15} aria-hidden="true" /> au moins {formatMinutes(pending.terms.weeklyMinutes)} par semaine</li>
          {pending.terms.targetCertificate && (
            <li><Award size={15} aria-hidden="true" /> {pending.terms.targetCertificate.name}{pending.terms.examDate ? ` · session le ${examDateText(pending.terms.examDate)}` : ''}</li>
          )}
        </ul>
      </div>
      <Link className="btn btn-primary ld-contract-action" to="/espace/contrat">Voir la proposition <ArrowRight size={16} aria-hidden="true" /></Link>
    </section>
  );
}

/**
 * Élève sans école ni professeur (EVO-103) : une ligne discrète vers « Mon école », où il saisit le code donné par son
 * école ou envoie une demande. Rien pour un élève suivi ou déjà dans une école (ou qui attend une réponse).
 */
function JoinSchoolHint({ profile }: { profile?: Profile }) {
  if (!profile || profile.role !== 'learner' || profile.teacherId || profile.school) return null;
  return (
    <Link className="ld-school-hint lc-enter" to="/espace/ecole">
      <School size={18} aria-hidden="true" />
      <span><strong>Rejoindre une école</strong> avec le code donné par votre école, ou par une demande.</span>
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}

/**
 * Professeur référent sans titre (EVO-142) : une ligne sobre sous l'en-tête de l'accueil, « Votre professeur : … » suivi
 * de « Professeur en attente de certificat ». Rien une fois le titre acquis.
 */
function TeacherTitleLine({ title }: { title: MyTeacherTitle }) {
  if (!title.pending) return null;
  return (
    <div className="ld-teacher-title lc-enter" role="note">
      <span><strong>Votre professeur{title.displayName ? ` : ${title.displayName}` : ''}</strong> <TitlePendingMention /></span>
      <small>Il vous accompagne en attendant d’obtenir son titre de professeur ; vous serez prévenu dès qu’il l’aura.</small>
    </div>
  );
}

export function HomeView({ token, enrollment, results, threads, path = null, profile }: {
  token: string; enrollment: PlannedEnrollment | null; results: Grade[]; threads: Thread[] | null; path?: PathView | null;
  /** Profil transmis par l'espace ; sans lui, la carte « Être accompagné » lit `/me`. */
  profile?: Profile;
}) {
  const sessions = enrollment?.sessions ?? [];
  const next = sessions.find((session) => session.status !== 'completed');
  const goal = enrollment?.goal;
  // EVO-137 : rencontres en visio de l'élève accompagné, dans « Ma semaine » (lecture partagée avec la carte des rencontres).
  const meetings = useLearnerMeetings(token, undefined, Boolean(profile?.teacherId ?? path?.accompanied)).data?.upcoming ?? [];
  // Un débutant (départ A0) n'a pas de diagnostic : son parcours est déjà adapté (EVO-038).
  const diagnosticPending = Boolean(goal && diagnosticOffered(goal, path?.startLevel) && !goal.diagnosticAttemptId);
  // EVO-142 : titre du professeur référent (« Professeur en attente de certificat »).
  const teacherTitle = useMyTeacherTitle(token, Boolean(profile ? profile.role === 'learner' && profile.teacherId : path?.accompanied));
  return (
    <div className="ld-home">
      {path && <ContractBanner path={path} />}
      <TeacherTitleLine title={teacherTitle} />
      {/* EVO-137 : rencontres en visio (invitation après le contrat, proposition, prochaine rencontre et « Rejoindre »). */}
      <MeetingHomeCard token={token} contractSigned={Boolean(path?.contract.current)} />
      {/* Élève autonome : un professeur de sa langue peut l'accompagner (EVO-023, rien pour un élève suivi). */}
      <FindTeacherCard token={token} profile={profile} />
      <JoinSchoolHint profile={profile} />
      {diagnosticPending && (
        <div className="ld-notice lc-enter">
          <Callout tone="tip" title="Diagnostic initial à passer">
            <p>Quelques questions suffisent pour adapter votre parcours à ce que vous savez déjà.</p>
            <Link className="btn btn-primary btn-sm" to="/espace/diagnostic">Passer le diagnostic</Link>
          </Callout>
        </div>
      )}
      <div className="ld-home-grid lc-stagger">
        {/* Ordre de lecture = ordre visuel : la prochaine séance d'abord, puis la progression, puis le reste. */}
        <NextSession enrollment={enrollment} next={next} path={path} />
        <GoalCard enrollment={enrollment} path={path} />
        {/* Série de jours prévus tenus (EVO-066) : seulement avec un planning. */}
        {sessions.length > 0 && <StreakCard token={token} />}
        <TodoCard sessions={sessions} />
        <ResultsPreview results={results} sessions={sessions} />
        <WeekCard sessions={sessions} meetings={meetings} />
        {/* Cartes du jour (EVO-047) et recommandation d'exercices (EVO-045) : la zone disparaît si les deux sont vides. */}
        <div className="ld-area-extras ld-home-extras">
          <div className="ld-home-extra"><CardsTodayCard token={token} /></div>
          <div className="ld-home-extra"><PracticeRecoCard token={token} /></div>
          <div className="ld-home-extra"><CourseRecoCard token={token} /></div>
        </div>
        <MessagePreview threads={threads} teacherTitle={teacherTitle} />
        <LibraryCard path={path} />
      </div>
      {/* Note de recommandation (EVO-091), environ tous les trois mois. */}
      <NpsCard token={token} role="learner" />
      <AdSlot placement="accueil" />
    </div>
  );
}
