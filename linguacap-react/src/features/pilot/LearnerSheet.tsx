import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity, AlarmClock, AlertTriangle, ArrowLeft, ArrowRight, BarChart3, Bell, CalendarClock, CalendarDays, Check, CheckCircle2, ChevronRight,
  ClipboardCheck, Clock, Compass, Dumbbell, Eye, FileSignature, Flag, HelpCircle, History, Hourglass, Layers, ListChecks, MessageCircle, MessagesSquare, Mic, Minus,
  ChartLine, PauseCircle, Play, RefreshCw, Route, ShieldCheck, Target, Timer, Trophy, UserMinus, Video,
} from 'lucide-react';
import { Badge, Dialog, EmptyState, ProgressBar, StatCard, type BadgeTone } from '../../components/ui';
import {
  Avatar, Bars, Callout, Card, ProgressRing, Segmented, Skeleton, SkeletonCard, TabPanel, Tabs, Timeline, useToast, type TimelineEntry,
} from '../../design/kit';
import { requestApi } from '../../integration/api';
import { invalidateLive, useLive, useLiveTick } from '../../integration/live';
import { fetchMySchool } from '../../integration/schools';
import { StreakChip, useStreak } from '../streak/streak-ui';
import { channelLabels, type MessageChannel, type ThreadList } from '../../integration/exchanges';
import type { LearnerLearningState, OnboardingStep, PathView } from '../../integration/v2';
import type { MissionSummary } from '../../integration/v4';
import { languageName } from '../../domain/languages';
import { formatDue, sessionStatus, type Grade, type SessionSummary } from './LearnerSession';
import { GoalPanel, type PlannedEnrollment } from './GoalPanel';
import { StaffPathTab } from './staff-path';
import { SessionDrawer } from '../sessions/SessionDrawer';
import { CertificateEquivalences, CertificateGoalLine } from '../../components/CertificateEquivalences';
import { LearnerFollowersLine } from '../follower/LearnerFollowersLine';
import { useLevelCertificates } from '../../integration/languages';
import type { TrackingAlert, TrackingSummary } from './StaffPilot';
import {
  DateTile, LearningUnavailableNotice, StaffError, StaffFreshness, correctionsText, dayOffset, encourageSuggestions, errorText, formatMinutes,
  learnerStatusOf, mediumDate, plural, relativeDay, shortDate, useCorrections, type TrackingFreshness,
} from './staff-kit';
import { LevelRoute, formatDay, learnersAwaitingDecision, startLabel, usePendingContracts } from './staff-contracts';
import { flaggedOf, gradeTitle, pendingOf, useLessonTitles } from './learner-common';
import { MissionBadge, MissionCriteriaAverages, MissionDetailDrawer, MissionScoreTag, useMissions, useScoredMissions } from './study-mission';
import { ExerciseReviewDrawer } from './study-review';
import { StaffCineTab } from '../cine/StaffCineTab';
import { StaffCardsPanel } from '../cards/StaffCardsPanel';
import { StaffPracticeTab } from '../practice/StaffPracticeTab';
import { ThreadView } from '../exchanges/ThreadView';
import { StaffQuestionsTab } from '../exchanges/QuestionsPage';
import './reviews.css';
import { OnlineBadge } from '../presence/OnlineBadge';
import { LearnerSheetPrompt } from '../feedback/prompts';
import { LearnerHistoryTab } from '../journal/LearnerHistoryTab';
// EVO-130 : statistiques de l'élève, la même vue que la sienne, en lecture seule.
import { LearnerStatsView } from '../stats/StatsPage';
import { MeetingsPanel } from '../meetings/MeetingsPanel';

interface Sheet {
  profile: { id: string; displayName: string };
  enrollment: PlannedEnrollment | null;
  goal: { level: string; targetDate: string } | null;
  results: Grade[];
  completedCount: number;
  messages: { id: string; text: string; sentAt: string; resumedAt?: string | null; alertId?: string | null }[];
  tracking?: TrackingSummary & { alerts?: TrackingAlert[] };
  /** Accueil et parcours lus en direct (EVO-039) ; null si Apprentissage n'a pas répondu, absent avant le déploiement. */
  learning?: LearnerLearningState | null;
  freshness?: TrackingFreshness;
}

const competenceNames: Record<string, string> = {
  lecture: 'Lecture', ecoute: 'Écoute', 'expression-ecrite': 'Expression écrite', 'expression-orale': 'Expression orale',
};
const alertStatus: Record<TrackingAlert['status'], { label: string; tone: TimelineEntry['tone']; icon: ReactNode }> = {
  open: { label: 'Ouverte', tone: 'warning', icon: <Bell size={14} /> },
  suspended: { label: 'Suspendue (pause)', tone: 'brand', icon: <PauseCircle size={14} /> },
  closed: { label: 'Close', tone: 'success', icon: <CheckCircle2 size={14} /> },
};
const decisions: Record<string, { label: string; tone: BadgeTone }> = {
  validated: { label: 'Validé', tone: 'green' }, to_consolidate: { label: 'À consolider', tone: 'amber' }, completed: { label: 'Bilan corrigé', tone: 'blue' },
};
const sessionIcons: Record<SessionSummary['status'], ReactNode> = {
  completed: <Check size={15} strokeWidth={3} />, late: <AlertTriangle size={14} />, in_progress: <Play size={13} fill="currentColor" />, planned: null,
};
type SessionFilter = 'toutes' | 'a-faire' | 'retard' | 'terminees';
const sessionFilters: { value: SessionFilter; label: string }[] = [
  { value: 'toutes', label: 'Toutes' }, { value: 'a-faire', label: 'À faire' }, { value: 'retard', label: 'En retard' }, { value: 'terminees', label: 'Terminées' },
];
/** « Historique » (EVO-099) : qui a fait quoi sur l'élève, pour son référent, les professeurs de son école et l'administration. */
const tabIds = ['seances', 'parcours', 'rencontres', 'resultats', 'statistiques', 'entrainement', 'cine', 'questions', 'messages', 'historique'] as const;
type SheetTab = typeof tabIds[number];
/** Anciennes adresses : « Objectif et planning » est devenu « Parcours » ; « Ciné-club et mots », « Mots et cartes ». */
const tabAliases: Record<string, SheetTab> = { objectif: 'parcours', cartes: 'cine', mots: 'cine' };

function Figure({ icon, label, value, tone }: { icon: ReactNode; label: string; value: ReactNode; tone?: 'warning' | 'success' }) {
  return (
    <div className={`staff-figure${tone ? ` is-${tone}` : ''}`}>
      <span className="staff-figure-icon" aria-hidden="true">{icon}</span>
      <span><strong>{value}</strong><small>{label}</small></span>
    </div>
  );
}

/** Ligne d'une séance ; une séance à venir s'ouvre dans le panneau de séance du professeur (EVO-014). */
function SessionRow({ session, onOpen }: { session: SessionSummary; onOpen?: () => void }) {
  const done = session.activities.filter((activity) => activity.status === 'completed').length;
  const total = session.activities.length;
  const status = sessionStatus[session.status];
  const Body = onOpen ? 'button' : 'div';
  return (
    <li className={`staff-session is-${session.status}${onOpen ? ' is-openable' : ''}`}>
      <span className="staff-session-marker" aria-hidden="true">{sessionIcons[session.status] ?? session.position}</span>
      <Body className="staff-session-body" {...(onOpen ? { type: 'button' as const, onClick: onOpen, 'aria-haspopup': 'dialog' as const,
        'aria-label': `Ouvrir la séance ${session.position} · ${session.title}, échéance le ${formatDue(session.dueAt)}` } : {})}>
        <div className="staff-session-head">
          <strong>Séance {session.position} · {session.title}</strong>
          <span className="staff-tags">
            {session.modified && <Badge tone="violet">Modifiée</Badge>}
            <Badge tone={status.tone}>{status.label}</Badge>
          </span>
        </div>
        <div className="staff-session-meta">
          <span><CalendarDays size={14} aria-hidden="true" /> Échéance le {formatDue(session.dueAt)}</span>
          <span><ListChecks size={14} aria-hidden="true" /> {done} / {total} activités terminées</span>
        </div>
        {total > 0 && <ProgressBar value={(done / total) * 100} label={`Activités terminées, séance ${session.position}`} />}
        {onOpen && <ChevronRight className="staff-session-chevron" size={18} aria-hidden="true" />}
      </Body>
    </li>
  );
}

type StepState = OnboardingStep['status'];
const stepTones: Record<StepState, TimelineEntry['tone']> = { done: 'success', current: 'brand', blocked: 'warning', skipped: undefined, todo: undefined };
const stepIcons: Record<StepState, ReactNode> = {
  done: <Check size={15} strokeWidth={3} />, current: <Hourglass size={14} />, blocked: <AlertTriangle size={14} />,
  skipped: <Minus size={14} />, todo: null,
};
const stepStateNames: Record<StepState, string> = { done: 'fait', current: 'en cours', blocked: 'bloqué', skipped: 'sans objet', todo: 'à venir' };

/** Étapes de l'accueil vues par le professeur : langue, test ou débutant déclaré, objectif, jours, planning. */
export function onboardingRows(learning: LearnerLearningState) {
  const { onboarding, path } = learning;
  const step = (id: OnboardingStep['id']): StepState => onboarding.steps.find((item) => item.id === id)?.status ?? 'todo';
  const placement = onboarding.placement;
  const result = step('result');
  const objective: StepState = step('objective') === 'done' ? 'done' : result === 'blocked' ? 'blocked' : result === 'current' ? 'current' : 'todo';
  const planning: StepState = step('start') === 'done' ? 'done' : step('planning');
  const placed = placement?.status === 'completed' ? placement : null;
  const placementDetail = placement?.declaredBeginner ? 'Débutant déclaré, sans test'
    : placed ? `Test passé · ${placed.placedLevel === 'A0' || !placed.placedLevel ? 'débutant' : `niveau ${placed.placedLevel}`}${placed.completedAt ? `, le ${mediumDate.format(new Date(placed.completedAt))}` : ''}`
    : placement?.status === 'in_progress' ? 'Test commencé, pas encore terminé'
    : step('placement') === 'skipped' ? 'Sans test : parcours attribué'
    : step('placement') === 'blocked' ? 'Test pas encore disponible pour cette langue' : 'À passer';
  return [
    { id: 'language', title: 'Langue', state: step('language'),
      detail: learning.languageId ? languageName(learning.languageId) : step('language') === 'blocked' ? 'Langue pas encore ouverte' : 'À choisir' },
    { id: 'placement', title: 'Test de niveau', state: step('placement'), detail: placementDetail },
    { id: 'objective', title: 'Objectif', state: objective,
      detail: path ? `${startLabel(path.startLevel)} → ${path.targetLevel}, pour le ${formatDay(path.targetDate)}`
        : objective === 'blocked' ? 'Aucun niveau publié au-delà du sien' : 'À choisir' },
    { id: 'days', title: 'Jours d’étude', state: step('days'),
      detail: step('days') === 'done' ? 'Jours confirmés' : step('days') === 'current' ? 'À choisir' : 'À venir' },
    { id: 'planning', title: 'Planning', state: planning,
      detail: planning === 'done' ? `Planning validé${path?.validatedRevision ? ` (version ${path.validatedRevision})` : ''} · parcours démarré`
        : planning === 'current' ? 'Proposition à valider par l’élève' : 'À venir' },
  ];
}

/** Carte « Accueil » : avancement de l'accueil de l'élève et état du parcours, lus en direct (EVO-039). */
function OnboardingCard({ learning, onPath }: { learning: LearnerLearningState; onPath: () => void }) {
  const rows = onboardingRows(learning);
  const done = rows.filter((row) => row.state === 'done' || row.state === 'skipped').length;
  const status = learnerStatusOf(learning);
  const path = learning.path;
  return (
    <Card title="Accueil" icon={<Compass size={18} />} className="staff-onboarding"
      description={learning.onboarding.completed ? 'Accueil terminé : le parcours a démarré' : `${done} étape${done > 1 ? 's' : ''} sur ${rows.length}`}
      action={<Badge tone={status.tone}>{status.label}</Badge>}>
      <ProgressBar value={(done / rows.length) * 100} label={`Accueil : ${done} étapes faites sur ${rows.length}`} />
      <Timeline items={rows.map((row) => ({
        id: row.id, tone: stepTones[row.state], icon: stepIcons[row.state],
        title: <>{row.title}<span className="sr-only"> ({stepStateNames[row.state]})</span></>, meta: row.detail,
      }))} />
      {path && (
        <div className="staff-onboarding-path">
          <span className="staff-onboarding-path-text">
            <small>Parcours créé le {mediumDate.format(new Date(path.createdAt))}</small>
            <LevelRoute from={path.startLevel} to={path.targetLevel} />
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onPath}>Voir le parcours <ArrowRight size={15} aria-hidden="true" /></button>
        </div>
      )}
    </Card>
  );
}

function SessionsTab({ sheet, token, onPath, onChanged }: { sheet: Sheet; token: string; onPath: () => void; onChanged: () => void }) {
  const [filter, setFilter] = useState<SessionFilter>('toutes');
  const [opened, setOpened] = useState<string | null>(null);
  const enrollment = sheet.enrollment;
  const learning = sheet.learning ?? null;
  // Accueil en cours (pas encore de parcours démarré) : la carte « Accueil » passe en tête.
  const welcoming = Boolean(learning && !learning.onboarding.completed);
  const draft = learning?.path?.status === 'draft';
  const first = sheet.profile.displayName.trim().split(/\s+/)[0] || sheet.profile.displayName;
  const sessions = enrollment?.sessions ?? [];
  const visible = sessions.filter((session) => filter === 'toutes' ? true
    : filter === 'terminees' ? session.status === 'completed'
    : filter === 'retard' ? session.status === 'late'
    : session.status !== 'completed');
  const next = sessions.filter((session) => session.status !== 'completed')
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0];
  const alerts = sheet.tracking?.alerts ?? [];
  const late = sessions.filter((session) => session.status === 'late').length;

  const sessionsCard = (
    <Card title="Séances" className="staff-sessions-card"
      description={enrollment ? `Attribué le ${mediumDate.format(new Date(enrollment.assignedAt))}${enrollment.supersededSessions > 0
        ? ` · ${plural(enrollment.supersededSessions, 'séance replanifiée', 'séances replanifiées')}` : ''}` : undefined}
      action={sessions.length > 0 && <Segmented label="Filtrer les séances" value={filter} onChange={setFilter} options={sessionFilters} />}>
      {!enrollment ? (
        <EmptyState icon={<Route size={26} />} title={draft ? 'Parcours en préparation' : 'Pas encore de séances'}
          description={draft ? `${first} a créé son parcours : les séances seront publiées dès la validation de son planning.`
            : 'Les séances apparaîtront dès que l’élève aura construit et validé son parcours.'}
          action={<button type="button" className="btn btn-outline" onClick={onPath}>Voir le parcours</button>} />
      ) : sessions.length === 0 ? (
        <EmptyState icon={<CalendarClock size={26} />} title="Séances bientôt publiées" description="Les séances seront publiées à la validation du planning."
          action={<button type="button" className="btn btn-outline" onClick={onPath}>Voir le planning</button>} />
      ) : visible.length === 0 ? (
        <EmptyState icon={<CheckCircle2 size={26} />} title="Aucune séance dans ce filtre" />
      ) : (
        <ol className="staff-sessions lc-stagger">
          {visible.map((session) => (
            <SessionRow key={session.id} session={session} onOpen={session.status === 'completed' ? undefined : () => setOpened(session.id)} />
          ))}
        </ol>
      )}
      {opened && (
        <SessionDrawer token={token} learnerId={sheet.profile.id} learnerName={sheet.profile.displayName} sessionId={opened}
          onClose={() => setOpened(null)} onChanged={onChanged} />
      )}
    </Card>
  );

  return (
    <div className="staff-sheet-grid">
      {welcoming && learning ? (
        <div className="staff-col">
          <OnboardingCard learning={learning} onPath={onPath} />
          {sessionsCard}
        </div>
      ) : sessionsCard}

      <div className="staff-col staff-sheet-side">
        {!welcoming && learning && <OnboardingCard learning={learning} onPath={onPath} />}
        <Card title="Prochaine séance" icon={<CalendarClock size={18} />}>
          {next ? (
            <div className="staff-next">
              <DateTile value={next.dueAt} tone={next.status === 'late' ? 'late' : dayOffset(next.dueAt) <= 0 ? 'today' : undefined} />
              <span className="staff-row-main">
                <strong>{next.title}</strong>
                <small>{next.status === 'late' ? 'En retard' : `À rendre ${relativeDay(next.dueAt)}`} · {plural(next.activities.length, 'activité', 'activités')}</small>
              </span>
            </div>
          ) : <p className="staff-muted">{enrollment ? 'Toutes les séances publiées sont terminées.' : 'Aucune séance planifiée.'}</p>}
          {late > 0 && <p className="staff-late-note"><AlarmClock size={16} aria-hidden="true" /> {plural(late, 'séance', 'séances')} à rattraper</p>}
        </Card>

        <Card title="Alertes de suivi" icon={<Bell size={18} />}>
          {alerts.length ? (
            <Timeline items={alerts.map((alert) => ({
              id: alert.id, tone: alertStatus[alert.status].tone, icon: alertStatus[alert.status].icon,
              title: `${alertStatus[alert.status].label} · ${alert.reason}`,
              meta: `Ouverte le ${mediumDate.format(new Date(alert.openedAt))}${alert.closedAt ? ` · close le ${mediumDate.format(new Date(alert.closedAt))}` : ''}`,
            }))} />
          ) : (
            <div className="staff-quiet"><ShieldCheck size={20} aria-hidden="true" /><span>Aucune alerte : l’élève suit son rythme.</span></div>
          )}
        </Card>
      </div>
    </div>
  );
}

function scoreTone(percent: number) {
  return percent >= 80 ? 'success' : percent >= 50 ? 'brand' : 'warning';
}

/** Points d'attention de la fiche : missions à corriger, répétitions à valider et questions « à revoir ». */
function AttentionCard({ sheet, missions, titles, onReview }: {
  sheet: Sheet; missions: MissionSummary[]; titles: Map<string, string>; onReview: (attemptId: string) => void;
}) {
  const sessions = sheet.enrollment?.sessions ?? [];
  const grades = [...sheet.results].filter((grade) => grade.kind !== 'diagnostic')
    .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  const awaiting = grades.filter((grade) => pendingOf(grade) > 0);
  const flagged = grades.filter((grade) => flaggedOf(grade).length > 0);
  const toCorrect = missions.filter((mission) => mission.status === 'submitted');
  if (!awaiting.length && !flagged.length && !toCorrect.length) return null;
  return (
    <Card title="Points d’attention" description="Ce qui attend votre regard ou une reprise de l’élève." icon={<Flag size={18} />} flush className="rv-attention">
      <ul className="staff-rows rv-attention-list">
        {toCorrect.map((mission) => (
          <li key={`m-${mission.id}`} className="rv-attention-row">
            <span className="rv-attention-icon is-mission" aria-hidden="true"><Target size={17} /></span>
            <span className="staff-row-main"><strong>Mission « {mission.title} »</strong>
              <small>À corriger{mission.submittedAt ? ` · envoyée ${relativeDay(mission.submittedAt)}` : ''}</small></span>
            <Link className="btn btn-secondary btn-sm" to={`/espace/corrections/missions/${encodeURIComponent(mission.id)}`}
              aria-label={`Corriger la mission ${mission.title}`}>Corriger <ArrowRight size={15} aria-hidden="true" /></Link>
          </li>
        ))}
        {awaiting.map((grade) => (
          <li key={`p-${grade.id}`} className="rv-attention-row">
            <span className="rv-attention-icon is-pending" aria-hidden="true"><Mic size={17} /></span>
            <span className="staff-row-main"><strong>{gradeTitle(grade, sessions, titles).title}</strong>
              <small>{plural(pendingOf(grade), 'répétition enregistrée', 'répétitions enregistrées')} à valider</small></span>
            <Link className="btn btn-secondary btn-sm" to="/espace/corrections/oral" aria-label={`Écouter les répétitions de ${gradeTitle(grade, sessions, titles).title}`}>
              Écouter <ArrowRight size={15} aria-hidden="true" /></Link>
          </li>
        ))}
        {flagged.map((grade) => (
          <li key={`f-${grade.id}`} className="rv-attention-row">
            <span className="rv-attention-icon is-flagged" aria-hidden="true"><Flag size={17} /></span>
            <span className="staff-row-main"><strong>{gradeTitle(grade, sessions, titles).title}</strong>
              <small>{plural(flaggedOf(grade).length, 'répétition signalée', 'répétitions signalées')} « à revoir » · {relativeDay(grade.submittedAt)}</small></span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onReview(grade.id)}
              aria-label={`Voir le corrigé : ${gradeTitle(grade, sessions, titles).title}`}><Eye size={15} aria-hidden="true" /> Corrigé</button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const missionDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

/**
 * Missions de l'élève, des plus récentes aux plus anciennes ; chacune s'ouvre dans un panneau latéral. Niveaux B : score
 * de chaque mission notée sur grille et moyenne par critère sur le niveau.
 */
function MissionsCard({ missions, error, onOpen, token }: { missions: MissionSummary[] | null; error: string; onOpen: (id: string) => void; token: string }) {
  const sent = missions?.filter((mission) => mission.status !== 'draft').length ?? 0;
  const scored = useScoredMissions(token, missions);
  return (
    <Card title="Missions" icon={<Target size={18} />} flush className="rv-missions"
      description={missions?.length ? plural(sent, 'mission envoyée', 'missions envoyées') : undefined}>
      {missions === null ? <div className="rv-pad"><SkeletonCard lines={2} label="Chargement des missions…" /></div>
        : missions.length === 0 ? (
          <EmptyState icon={<Target size={24} />} title="Aucune mission pour le moment"
            description={error ? 'Les missions ne sont pas disponibles pour le moment.' : 'Les missions réalisées par l’élève apparaîtront ici, avec votre retour.'} />
        ) : (
          <>
          <MissionCriteriaAverages views={scored} />
          <ul className="kit-list rv-mission-list lc-stagger">
            {missions.map((mission) => (
              <li key={mission.id}>
                <button type="button" className="kit-list-item" onClick={() => onOpen(mission.id)} aria-label={`Ouvrir la mission ${mission.title}`}>
                  <span className="rv-attention-icon is-mission" aria-hidden="true"><Target size={17} /></span>
                  <span className="kit-list-main"><strong>{mission.title}</strong>
                    <small>{mission.levelCode} · {mission.submittedAt ? `envoyée le ${missionDate.format(new Date(mission.submittedAt))}` : 'brouillon en cours'}
                      {mission.sessionId ? ' · séance' : ' · bibliothèque'}</small></span>
                  <span className="kit-list-end"><MissionScoreTag mission={mission} /><MissionBadge mission={mission} viewer="staff" /><ChevronRight size={17} aria-hidden="true" /></span>
                </button>
              </li>
            ))}
          </ul>
          </>
        )}
    </Card>
  );
}

function ResultsTab({ sheet, learnerId, token }: { sheet: Sheet; learnerId: string; token: string }) {
  const { missions, error: missionsError } = useMissions(token, learnerId);
  const titles = useLessonTitles(token, learnerId);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [missionOpen, setMissionOpen] = useState<string | null>(null);
  const sessions = sheet.enrollment?.sessions ?? [];
  // Résultats d'examen de chaque niveau (l'examen blanc A1 reste visible une fois l'A2 ouvert), sinon ceux du dernier objectif.
  const byLevel = Object.entries(sheet.tracking?.resultsByLevel ?? {});
  const exams = byLevel.length
    ? byLevel.flatMap(([level, results]) => Object.entries(results).map(([kind, result]) => ({ key: `${level}-${kind}`, level, kind, result })))
    : Object.entries(sheet.tracking?.results ?? {}).map(([kind, result]) => ({ key: kind, level: null as string | null, kind, result }));
  const grades = [...sheet.results].sort((a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime());
  const percent = (grade: Grade) => grade.total ? Math.round((grade.correct / grade.total) * 100) : 0;
  const totalCorrect = grades.reduce((sum, grade) => sum + grade.correct, 0);
  const totalAsked = grades.reduce((sum, grade) => sum + grade.total, 0);
  const average = totalAsked ? Math.round((totalCorrect / totalAsked) * 100) : null;
  const best = grades.length ? Math.max(...grades.map(percent)) : null;
  const seen = new Map<string, number>();
  const bars = grades.slice(-12).map((grade) => {
    const day = shortDate.format(new Date(grade.submittedAt));
    const count = (seen.get(day) ?? 0) + 1;
    seen.set(day, count);
    return { label: count > 1 ? `${day} (${count})` : day, value: percent(grade), display: `${percent(grade)} %` };
  });
  const drawers = (
    <>
      {reviewing && <ExerciseReviewDrawer attemptId={reviewing} token={token} onClose={() => setReviewing(null)} />}
      {missionOpen && <MissionDetailDrawer missionId={missionOpen} token={token} viewer="staff" onClose={() => setMissionOpen(null)} />}
    </>
  );

  if (!exams.length && !grades.length && !missions?.length) {
    return (
      <Card>
        {missions === null ? <SkeletonCard lines={3} label="Chargement des résultats…" />
          : <EmptyState icon={<BarChart3 size={26} />} title="Aucun exercice remis" description="Les scores et les missions apparaîtront ici dès le premier exercice terminé." />}
      </Card>
    );
  }
  return (
    <div className="staff-page-body">
      <div className="staff-kpis is-three lc-stagger">
        <StatCard label="Réussite moyenne" value={average === null ? '—' : `${average} %`} note={`${totalCorrect} bonnes réponses sur ${totalAsked}`} icon={<Target size={20} />} />
        <StatCard label="Exercices remis" value={grades.length} note={grades.length ? `Dernier ${relativeDay(grades[grades.length - 1].submittedAt)}` : undefined} icon={<ListChecks size={20} />} />
        <StatCard label="Meilleur score" value={best === null ? '—' : `${best} %`} icon={<Trophy size={20} />} />
      </div>

      <AttentionCard sheet={sheet} missions={missions ?? []} titles={titles} onReview={setReviewing} />

      {exams.length > 0 && (
        <div className="staff-exams">
          {exams.map(({ key, level, kind, result }) => {
            const decision = decisions[result.decision] ?? { label: result.decision, tone: 'neutral' as const };
            return (
              <Card key={key} title={`${kind === 'final' ? 'Examen de fin de niveau' : 'Bilan intermédiaire'}${level ? ` ${level}` : ''}`} icon={<ClipboardCheck size={18} />}
                action={<span className="staff-tags">
                  <Badge tone={result.onTime ? 'green' : 'amber'}>{result.onTime ? 'Remis à temps' : 'Remis après l’échéance'}</Badge>
                  <Badge tone={decision.tone}>{decision.label}</Badge>
                </span>}>
                <div className="staff-exam">
                  <ProgressRing value={result.percent} size={104} stroke={10} color={result.percent >= 60 ? 'var(--brand)' : 'var(--warning)'}
                    label={`Score global : ${result.percent} %`}>
                    <span className="staff-ring-text"><strong>{result.percent}%</strong><small>global</small></span>
                  </ProgressRing>
                  <ul className="staff-meters">
                    {Object.entries(result.scores ?? {}).map(([competence, score]) => (
                      <li key={competence} className="staff-meter">
                        <span>{competenceNames[competence] ?? competence}</span>
                        <ProgressBar value={score.percent} label={`${competenceNames[competence] ?? competence} : ${score.percent} %`} />
                        <b>{score.percent} %</b>
                      </li>
                    ))}
                  </ul>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {grades.length > 0 && (
        <div className="staff-sheet-grid">
          <Card title="Scores des exercices" description="Du plus ancien au plus récent" icon={<BarChart3 size={18} />}>
            <Bars data={bars} max={100} height={180} label="Score des exercices remis" />
          </Card>
          <Card title="Derniers exercices" icon={<ListChecks size={18} />} flush>
            <ul className="staff-rows">
              {[...grades].reverse().slice(0, 8).map((grade) => {
                const flagged = flaggedOf(grade).length;
                const waiting = pendingOf(grade);
                const reviewable = grade.kind !== 'diagnostic';
                const title = reviewable ? gradeTitle(grade, sessions, titles).title : 'Diagnostic';
                return (
                  <li key={grade.id} className="staff-grade">
                    <span className={`staff-score is-${scoreTone(percent(grade))}`}>{percent(grade)}%</span>
                    <span className="staff-row-main">
                      <strong>{title}</strong>
                      <small>{grade.correct} / {grade.total} bonnes réponses · remis {relativeDay(grade.submittedAt)}</small>
                      {(flagged > 0 || waiting > 0) && (
                        <span className="staff-tags">
                          {flagged > 0 && <Badge tone="violet">À revoir · {flagged}</Badge>}
                          {waiting > 0 && <Badge tone="amber">En attente de validation · {waiting}</Badge>}
                        </span>
                      )}
                    </span>
                    {grade.kind === 'diagnostic' && <Badge tone="violet">Diagnostic</Badge>}
                    {reviewable && (
                      <button type="button" className="icon-button rv-review-button" onClick={() => setReviewing(grade.id)}
                        aria-label={`Voir le corrigé : ${title}`} title="Voir le corrigé"><Eye size={17} aria-hidden="true" /></button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      )}

      <MissionsCard missions={missions} error={missionsError} onOpen={setMissionOpen} token={token} />
      {drawers}
    </div>
  );
}

/**
 * Onglet « Messages » : le fil de l'élève (EVO-012), compositeur au-dessus des messages sur bureau. Professeur référent :
 * fil `teacher` (encouragement rattaché à l'alerte ouverte : KPI et reprise inchangés). Administration : fil de l'équipe, et
 * lecture des autres fils de l'élève.
 */
function MessagesTab({ sheet, learnerId, token, canMessage, autoFocus, onSent }: {
  sheet: Sheet; learnerId: string; token: string; canMessage: boolean; autoFocus: boolean; onSent: () => void;
}) {
  const alert = sheet.tracking?.alert?.status === 'open' ? sheet.tracking.alert : null;
  const [channels, setChannels] = useState<MessageChannel[]>(canMessage ? ['teacher'] : []);
  const [channel, setChannel] = useState<MessageChannel>(canMessage ? 'teacher' : 'team');
  // EVO-080 : professeur ou correcteur rattaché ou retiré : canaux relus en direct.
  const live = useLiveTick(['assignments', 'learner'], { learner: learnerId, enabled: !canMessage, minGapMs: 2000 });
  useEffect(() => {
    if (canMessage) return;
    let active = true;
    requestApi<ThreadList>(`/messages/threads?learnerId=${encodeURIComponent(learnerId)}`, token).then((list) => {
      if (!active) return;
      // Les fils suiveur passent par LearnerFollowersLine (lecture seule) : jamais dans ce sélecteur.
      const available = list.threads.filter((thread) => thread.channel !== 'follower').map((thread) => thread.channel);
      setChannels(available);
      if (available.length && !available.includes('team')) setChannel(available[0]);
    }, () => { if (active) setChannels(['team']); });
    return () => { active = false; };
  }, [canMessage, learnerId, token, live]);
  const lastStaff = useRef<string | null>(null);
  // « Écrire » de l'administration (EVO-144) : la conversation « L'équipe LinguaKlar » de l'élève, prête à l'écriture.
  useEffect(() => { if (autoFocus && !canMessage) setChannel('team'); }, [autoFocus, canMessage]);
  return (
    <div className="staff-page-body">
      {!canMessage && channels.length > 1 && (
        <Segmented<MessageChannel> label="Fil affiché" value={channel} onChange={setChannel}
          options={channels.map((value) => ({ value, label: channelLabels[value].short }))} />
      )}
      <ThreadView key={channel} token={token} learnerId={learnerId} channel={channel} side="staff" composer="top" autoFocus={autoFocus}
        alertId={channel === 'teacher' ? alert?.id ?? null : null}
        suggestions={channel === 'teacher' && canMessage ? encourageSuggestions(sheet.profile.displayName) : undefined}
        onChange={(thread) => {
          // Message du personnel envoyé : la fiche est relue (alerte relancée, reprise mesurée).
          const last = thread.lastMessage;
          if (!last || last.authorRole === 'learner') return;
          if (lastStaff.current && lastStaff.current !== last.id) onSent();
          lastStaff.current = last.id;
        }} />
    </div>
  );
}

function SheetSkeleton() {
  return (
    <div className="staff-page-body" aria-busy="true">
      <div className="staff-profile">
        <div className="staff-profile-top">
          <Skeleton width={64} height={64} radius={32} />
          <div className="staff-profile-id"><h1>Fiche élève</h1><Skeleton width="40%" /></div>
        </div>
      </div>
      <SkeletonCard lines={5} label="Chargement de la fiche…" />
    </div>
  );
}

/**
 * Le professeur référent laisse un élève (EVO-072, `POST /learners/{id}/release`) : confirmation, puis retour à la liste.
 * L'élève redevient autonome et en est prévenu.
 */
function ReleaseLearner({ token, learnerId, name }: { token: string; learnerId: string; name: string }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Élève de votre école (EVO-103) : la fin de l'accompagnement l'en fait sortir.
  const [school, setSchool] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    fetchMySchool(token).then((detail) => {
      if (active) setSchool(detail?.learners?.some((learner) => learner.id === learnerId) ? detail.name : null);
    }, () => undefined);
    return () => { active = false; };
  }, [open, token, learnerId]);

  async function release() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await requestApi(`/learners/${encodeURIComponent(learnerId)}/release`, token, { method: 'POST', body: {} });
      invalidateLive(['learner', 'alerts', 'contracts', 'messages', 'school']);
      toast(`Vous ne suivez plus ${name}.`);
      navigate('/espace/eleves');
    } catch (problem) {
      setError(problem instanceof Error && problem.message ? problem.message : 'L’opération a échoué. Réessayez.');
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-ghost staff-release" onClick={() => { setError(''); setOpen(true); }}>
        <UserMinus size={17} aria-hidden="true" /><span className="staff-hide-mobile">Ne plus suivre…</span>
      </button>
      {open && (
        <Dialog title={`Ne plus suivre ${name} ?`} onClose={() => setOpen(false)}>
          <div className="admin-confirm">
            <ul className="staff-release-list">
              <li>{name} continue en autonomie : son parcours, ses cartes et son historique restent les siens.</li>
              <li>Vous ne voyez plus son suivi ; vos échanges passés restent dans vos messages.</li>
              <li>LinguaKlar prévient {name}, qui pourra choisir un autre professeur dans l’annuaire.</li>
              {school && <li>{`${name} sort aussi de ${school} ; le principal de l’école en est prévenu.`}</li>}
            </ul>
            {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setOpen(false)} disabled={busy}>Garder cet élève</button>
              <button type="button" className="btn btn-danger" onClick={() => void release()} disabled={busy}>
                <UserMinus size={17} aria-hidden="true" /> {busy ? 'Un instant…' : 'Ne plus suivre cet élève'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** `canRelease` : professeur référent, qui peut laisser l'élève (EVO-072). */
export function LearnerSheetPage({ learnerId, token, canMessage = false, canRelease = false, askFeedback = false, teamWriter = false }: {
  learnerId: string; token: string; canMessage?: boolean; canRelease?: boolean;
  /** Professeur : invitation discrète à noter la fiche de suivi (EVO-091). */
  askFeedback?: boolean;
  /** Administration avec le droit « Écrire aux utilisateurs » (EVO-144) : bouton « Écrire » (conversation de l'équipe). */
  teamWriter?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const [focusComposer, setFocusComposer] = useState(false);
  const id = encodeURIComponent(learnerId);
  // Fiche et parcours (EVO-021 : certificat visé et session, lus sur le parcours, la fiche du Suivi ne les porte pas) en
  // une lecture gardée (EVO-065) : revenir sur la fiche l'affiche aussitôt, un signal de cet élève la relit.
  const sheetRead = useLive<{ sheet: Sheet; goalPath: PathView | null }>(`learner-sheet:${learnerId}`, () => Promise.all([
    requestApi<Sheet>(`/tracking/learners/${id}`, token),
    requestApi<PathView | null>(`/learning/path?learnerId=${id}`, token).catch(() => null),
  ]).then(([sheet, goalPath]) => ({ sheet, goalPath })), {
    kinds: ['learner', 'alerts', 'path', 'contracts', 'messages', 'questions', 'recommendations', 'followers', 'assignments', 'tests', 'streak',
      'results', 'cards', 'accounts'],
    learner: learnerId, minGapMs: 2_000,
  });
  const sheet = sheetRead.data?.sheet ?? null;
  const goalPath = sheetRead.data?.goalPath ?? null;
  const error = sheetRead.error ? errorText(sheetRead.error) : '';
  const refresh = () => { void sheetRead.reload(); corrections.reload(); };
  // Série de jours prévus tenus (EVO-066), lue en direct pour cet élève.
  const streak = useStreak(token, learnerId);
  const requested = params.get('onglet') ?? '';
  const tab: SheetTab = tabIds.find((item) => item === requested) ?? tabAliases[requested] ?? 'seances';
  const pending = usePendingContracts(token);
  const contractToDecide = learnersAwaitingDecision(pending.data).has(learnerId);
  const corrections = useCorrections(token);

  function openTab(next: string) {
    setFocusComposer(false);
    setParams(next === 'seances' ? {} : { onglet: next }, { replace: true });
  }

  const enrollment = sheet?.enrollment ?? null;
  const tracking = sheet?.tracking;
  const sessions = enrollment?.sessions ?? [];
  const done = sessions.filter((session) => session.status === 'completed').length;
  const completion = sessions.length ? Math.round((done / sessions.length) * 100) : 0;
  // État lu en direct (parcours au brouillon compris), sinon l'inscription ou la synthèse du Suivi.
  const status = learnerStatusOf(sheet?.learning, enrollment?.goal.status ?? tracking?.goalStatus);
  const livePath = sheet?.learning?.path ?? null;
  const openAlert = tracking?.alert?.status === 'open' ? tracking.alert : null;
  // Retard et séances à temps lus en direct sur les séances de l'inscription, comme l'anneau : une séance rattrapée
  // n'attend plus la synchronisation. En pause, seules les séances échues avant la pause comptent en retard. Sans
  // réponse d'Apprentissage, la synthèse du Suivi prend le relais.
  const live = sheet?.learning !== null;
  const pausedAt = enrollment?.goal.status === 'paused' && enrollment.goal.pausedAt ? new Date(enrollment.goal.pausedAt).getTime() : null;
  const late = live
    ? sessions.filter((session) => session.status === 'late' && (pausedAt === null || new Date(session.dueAt).getTime() < pausedAt)).length
    : status.code === 'paused' ? 0 : tracking?.lateSessions ?? 0;
  const finished = sessions.filter((session) => session.status === 'completed');
  const onTime = live
    ? finished.filter((session) => session.completedAt && new Date(session.completedAt).getTime() <= new Date(session.dueAt).getTime()).length
    : tracking?.sessionsOnTime;
  const completed = live ? finished.length : tracking?.sessionsCompleted ?? done;
  const learnerCorrections = corrections.byLearner?.get(learnerId);
  // Équivalences avec les certificats connus du niveau en cours (EVO-019, carte de F8), à côté du badge du niveau.
  const sheetLevel = enrollment?.levelCode ?? livePath?.targetLevel ?? sheet?.goal?.level ?? null;
  const certificates = useLevelCertificates(token, sheet?.learning?.languageId ?? (sheet ? 'de' : null), sheetLevel);
  const toCorrect = corrections.byLearner ? learnerCorrections?.total ?? 0 : tracking?.pendingGrading ?? 0;

  return (
    <div className="staff-page staff-sheet">
      <Link className="text-link staff-back-link" to="/espace/eleves"><ArrowLeft size={16} aria-hidden="true" /> Retour aux élèves</Link>
      {error && <StaffError message={error} onRetry={refresh} />}
      {!sheet && !error && <SheetSkeleton />}
      {sheet && (
        <>
          <section className="staff-profile lc-enter" aria-label="Profil de l’élève">
            <div className="staff-profile-top">
              <Avatar name={sheet.profile.displayName} size={64} />
              <div className="staff-profile-id">
                <h1>{sheet.profile.displayName}</h1>
                <span className="staff-tags">
                  <OnlineBadge id={sheet.profile.id} />
                  {enrollment ? <Badge tone="neutral">{languageName(sheet.learning?.languageId ?? 'de')} {enrollment.levelCode} · version {enrollment.trackVersionNumber}</Badge>
                    : livePath ? <Badge tone="neutral">{languageName(sheet.learning?.languageId ?? 'de')} · objectif {livePath.targetLevel}</Badge>
                    : sheet.goal && <Badge tone="neutral">Objectif {sheet.goal.level}</Badge>}
                  <Badge tone={status.tone}>{status.label}</Badge>
                  {streak && (streak.current > 0 || streak.best > 0) && <StreakChip current={streak.current} best={streak.best} />}
                  {openAlert && <Badge tone="red"><Bell size={12} aria-hidden="true" /> Alerte ouverte</Badge>}
                  {contractToDecide && <button type="button" className="badge badge-amber staff-badge-button" onClick={() => openTab('parcours')}>
                    <FileSignature size={12} aria-hidden="true" /> Contrat à valider</button>}
                </span>
                {goalPath?.targetCertificate
                  ? <CertificateGoalLine certificate={goalPath.targetCertificate} examDate={goalPath.examDate} className="staff-profile-certificates" />
                  : sheetLevel && <CertificateEquivalences certificates={certificates} levelCode={sheetLevel} variant="inline" className="staff-profile-certificates" />}
                {/* Suiveurs de l'élève (EVO-022, composant du lot F11) : référent et administration seulement. */}
                <LearnerFollowersLine token={token} learnerId={learnerId} canInvite learnerName={sheet.profile.displayName} />
              </div>
              <div className="staff-profile-actions">
                {canMessage && (
                  <button type="button" className="btn btn-primary" onClick={() => { openTab('messages'); setFocusComposer(true); }}>
                    <MessageCircle size={17} aria-hidden="true" /> Encourager
                  </button>
                )}
                {!canMessage && teamWriter && (
                  <button type="button" className="btn btn-primary" onClick={() => { openTab('messages'); setFocusComposer(true); }}>
                    <MessageCircle size={17} aria-hidden="true" /> Écrire
                  </button>
                )}
                <button type="button" className="btn btn-outline lc-refresh" onClick={refresh} aria-label="Actualiser la fiche" title="Actualiser">
                  <RefreshCw size={17} aria-hidden="true" /><span className="staff-hide-mobile">Actualiser</span>
                </button>
                {canRelease && <ReleaseLearner token={token} learnerId={learnerId} name={sheet.profile.displayName} />}
              </div>
            </div>
            <div className="staff-figures">
              <div className="staff-figure is-ring">
                <ProgressRing value={completion} size={52} stroke={6} label={`${completion} % des séances terminées`}>
                  <strong className="staff-ring-small">{completion}%</strong>
                </ProgressRing>
                <span><strong>{done} / {sessions.length}</strong><small>séances terminées</small></span>
              </div>
              <Figure icon={<Timer size={18} />} label="Séances à temps" value={onTime !== undefined ? `${onTime} / ${completed}` : '—'} />
              <Figure icon={<AlarmClock size={18} />} label="Retard" tone={late ? 'warning' : 'success'}
                value={late ? plural(late, 'séance', 'séances') : 'À jour'} />
              <Figure icon={<Clock size={18} />} label="Pratique estimée" value={formatMinutes(tracking?.practiceMinutes ?? 0)} />
              <Figure icon={<Activity size={18} />} label="Dernière activité" value={tracking?.lastActivityAt ? relativeDay(tracking.lastActivityAt) : 'Aucune'} />
              <Figure icon={<ClipboardCheck size={18} />} label="À corriger"
                value={<span title={corrections.byLearner ? correctionsText(learnerCorrections) : undefined}>{toCorrect}</span>} />
            </div>
            <p className="staff-figures-note"><StaffFreshness freshness={sheet.freshness} />
              <small>Pratique, dernière activité et alertes suivent cette actualisation ; le reste de la fiche est lu en direct.</small></p>
          </section>
          {sheet.learning === null && <LearningUnavailableNotice onRetry={refresh} />}

          <Tabs label="Sections de la fiche" idPrefix="fiche" value={tab} onChange={openTab} tabs={[
            { id: 'seances', label: 'Séances', icon: <CalendarDays size={17} aria-hidden="true" />, count: sessions.length },
            { id: 'parcours', label: 'Parcours', icon: <Route size={17} aria-hidden="true" /> },
            { id: 'rencontres', label: 'Rencontres', icon: <Video size={17} aria-hidden="true" /> },
            { id: 'resultats', label: 'Résultats', icon: <BarChart3 size={17} aria-hidden="true" />, count: sheet.results.length },
            { id: 'statistiques', label: 'Statistiques', icon: <ChartLine size={17} aria-hidden="true" /> },
            { id: 'entrainement', label: 'Entraînement', icon: <Dumbbell size={17} aria-hidden="true" /> },
            { id: 'cine', label: 'Mots et cartes', icon: <Layers size={17} aria-hidden="true" /> },
            { id: 'questions', label: 'Questions', icon: <HelpCircle size={17} aria-hidden="true" /> },
            { id: 'messages', label: 'Messages', icon: <MessagesSquare size={17} aria-hidden="true" /> },
            { id: 'historique', label: 'Historique', icon: <History size={17} aria-hidden="true" /> },
          ]} />
          <TabPanel id={tab} idPrefix="fiche">
            {tab === 'seances' && <SessionsTab sheet={sheet} token={token} onPath={() => openTab('parcours')} onChanged={() => { refresh(); pending.reload(); }} />}
            {tab === 'parcours' && (
              <StaffPathTab learnerId={learnerId} learnerName={sheet.profile.displayName} token={token}
                onChanged={() => { refresh(); pending.reload(); }}
                legacy={enrollment ? <GoalPanel enrollment={enrollment} token={token} viewer="staff" onChanged={refresh} /> : undefined} />
            )}
            {/* EVO-137 : rencontres en visio (référent : proposer, noter ; école et administration : lecture). */}
            {tab === 'rencontres' && <div className="staff-page-body"><MeetingsPanel token={token} learnerId={learnerId} learnerName={sheet.profile.displayName} /></div>}
            {tab === 'resultats' && <ResultsTab sheet={sheet} learnerId={learnerId} token={token} />}
            {tab === 'statistiques' && <div className="staff-page-body"><LearnerStatsView token={token} learnerId={learnerId} /></div>}
            {tab === 'entrainement' && <StaffPracticeTab token={token} learnerId={learnerId} learnerName={sheet.profile.displayName} />}
            {tab === 'cine' && (
              <div className="staff-page-body">
                <StaffCardsPanel token={token} learnerId={learnerId} />
                <StaffCineTab learnerId={learnerId} learnerName={sheet.profile.displayName} token={token}
                  preferredLevel={enrollment?.levelCode ?? livePath?.targetLevel ?? null} />
              </div>
            )}
            {tab === 'questions' && <StaffQuestionsTab token={token} learnerId={learnerId} />}
            {tab === 'messages' && <MessagesTab sheet={sheet} learnerId={learnerId} token={token} canMessage={canMessage} autoFocus={focusComposer} onSent={refresh} />}
            {tab === 'historique' && <LearnerHistoryTab learnerId={learnerId} learnerName={sheet.profile.displayName} token={token} />}
          </TabPanel>
        </>
      )}
      {askFeedback && sheet && <LearnerSheetPrompt token={token} learnerId={learnerId} />}
    </div>
  );
}
