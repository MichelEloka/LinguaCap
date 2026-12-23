import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, Card, Skeleton } from '../../design/kit';
import { requestApi, type Profile } from '../../integration/api';
import { useLive } from '../../integration/live';
import { StreakChip, useStreak } from '../streak/streak-ui';
import type { PathView } from '../../integration/v2';
import { GoalPanel, type PlannedEnrollment } from './GoalPanel';
import type { Grade } from './LearnerSession';
import { capitalize, daysFromToday } from './learner-calendar';
import { EmptyScene, plural } from './learner-common';
import type { Thread, ThreadList } from '../../integration/exchanges';
import { firstName } from '../onboarding/onboarding-kit';
import { HomeView } from './learner-home';
import { LearnerPath } from './learner-path';
import { ResultsView, SessionsByWeek } from './learner-views';
import { CineRecommendationBanner } from '../cine/cine-banner';
import { PlanningMeetingsCard } from '../meetings/MeetingPages';
import { CalendarLink } from '../calendar/CalendarLink';
import './learner-dashboard.css';

/** `threads` : fils de messagerie de l'élève (EVO-012), null si la messagerie ne répond pas. */
interface LearnerData { enrollment: PlannedEnrollment | null; results: Grade[]; threads: Thread[] | null; path: PathView | null }
/** « Mes messages » est devenu la messagerie (features/exchanges/MessagesPage). */
type View = 'home' | 'planning' | 'results';

const formatDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const sectionTitle = { planning: 'Mon planning', results: 'Mes résultats' };
const sectionText = {
  planning: 'Vos niveaux, vos jours d’étude et toutes vos séances, semaine après semaine.',
  results: 'Vos scores aux exercices et leur évolution.',
};

/** Squelettes qui reprennent la disposition de chaque écran pendant le chargement. */
function LoadingView({ view }: { view: View }) {
  const rows = (count: number) => Array.from({ length: count }, (_, index) => (
    <span key={index} className="ld-skel-row"><Skeleton width={44} height={46} radius={6} /><span><Skeleton width={`${78 - index * 9}%`} height={13} /><Skeleton width="46%" height={11} /></span></span>
  ));
  const card = (lines: number, extra?: ReactNode, className = '') => (
    <div className={`kit-skeleton-card ${className}`.trim()} aria-hidden="true">
      <span className="ld-skel-head"><Skeleton width={32} height={32} radius={6} /><Skeleton width="40%" height={16} /></span>
      {extra}
      {Array.from({ length: lines }, (_, index) => <Skeleton key={index} width={`${92 - index * 14}%`} />)}
    </div>
  );
  return (
    <div className={`ld-loading is-${view}`} role="status" aria-label={view === 'home' ? 'Chargement de votre accueil…' : 'Chargement…'}>
      {view === 'home' && <>
        <div className="kit-skeleton-card ld-skel-hero ld-area-hero" aria-hidden="true">
          <Skeleton width={140} height={11} /><Skeleton width="62%" height={30} /><Skeleton width="44%" height={14} />
          <Skeleton width="70%" height={14} /><Skeleton width={210} height={44} radius={6} />
        </div>
        {card(0, <span className="ld-skel-rail"><Skeleton width="100%" height={6} radius={6} /><span><Skeleton width={30} height={30} radius={15} /><Skeleton width={12} height={12} radius={6} /><Skeleton width={30} height={30} radius={15} /></span></span>, 'ld-area-goal')}
        {card(0, <div className="ld-skel-list">{rows(4)}</div>, 'ld-area-todo')}
        {card(0, <span className="ld-skel-week">{Array.from({ length: 7 }, (_, index) => <Skeleton key={index} width="100%" height={92} radius={6} />)}</span>, 'ld-area-week')}
      </>}
      {view === 'planning' && <>
        {card(1, <span className="ld-skel-rail is-wide"><Skeleton width="100%" height={6} radius={6} /><span><Skeleton width={40} height={40} radius={20} /><Skeleton width={12} height={12} radius={6} /><Skeleton width={40} height={40} radius={20} /></span></span>, 'is-span')}
        {card(2)}
        {card(0, <div className="ld-skel-list">{rows(3)}</div>)}
      </>}
      {view === 'results' && <>{card(0, <span className="ld-skel-ring"><Skeleton width={120} height={120} radius={60} /><span><Skeleton width="80%" /><Skeleton width="60%" /></span></span>)}{card(0, <span className="ld-skel-bars">{[46, 70, 58, 88, 64, 76].map((height, index) => <Skeleton key={index} width="100%" height={height * 1.6} radius={4} />)}</span>)}</>}
    </div>
  );
}

/** `profile` : profil courant transmis par l'espace (carte « Trouver un professeur » de l'accueil) ; lu à défaut sur `/me`. */
// `bare` : sans titre de page (onglet « Résultats » de « Mes progrès », EVO-152).
export function LearnerDashboard({ token, name, view, profile, bare = false }: {
  token: string; name: string; view: View; profile?: Profile; bare?: boolean;
}) {
  // Accueil, planning et résultats partagent une lecture gardée (EVO-065) : un écran revisité s'affiche aussitôt et se
  // relit seul quand le parcours, une séance, un résultat ou un message change.
  const live = useLive<LearnerData>('learner-dashboard', () => Promise.all([
    requestApi<PlannedEnrollment | null>('/learning/enrollment', token),
    requestApi<Grade[]>('/assessments/results', token),
    // Derniers messages de chaque fil (aperçu de l'accueil) ; une messagerie indisponible n'empêche pas l'accueil.
    requestApi<ThreadList>('/messages/threads', token).then((list) => list.threads, () => null),
    // Parcours multi-niveaux : absent d'un service antérieur à l'incrément, l'espace garde alors l'ancien planning.
    requestApi<PathView | null>('/learning/path', token).catch(() => null),
  ]).then(([enrollment, results, threads, path]) => ({ enrollment, results, threads, path })),
  { kinds: ['path', 'learner', 'messages', 'contracts'] });
  const data = live.data ?? null;
  const error = live.error;
  const failure = error ? (error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Le service est momentanément indisponible. Réessayez.') : '';

  const refresh = () => { void live.reload(); };
  const streak = useStreak(token, null, view === 'home');
  const pageTitle = view === 'home' ? `Bonjour ${firstName(name)}` : sectionTitle[view];
  const today = new Date();
  const dueToday = (data?.enrollment?.sessions ?? []).filter((session) => session.status !== 'completed' && daysFromToday(new Date(session.dueAt)) === 0).length;
  const description = view === 'home'
    ? <><time className="ld-date" dateTime={today.toISOString().slice(0, 10)}>{capitalize(formatDay.format(today))}</time>
      {data && <span className="ld-date-note"> · {dueToday ? `${plural(dueToday, 'séance')} prévue${dueToday > 1 ? 's' : ''} aujourd’hui` : 'Aucune séance prévue aujourd’hui'}</span>}
      {streak && streak.current > 0 && <span className="ld-date-streak"><StreakChip current={streak.current} best={streak.best} /></span>}</>
    : sectionText[view];

  // EVO-153 : le planning mène au calendrier (séances, rencontres, quiz, défis et échéances au même endroit).
  const headingAction = view === 'planning' ? <CalendarLink view="mois" /> : undefined;
  const errorBanner = failure && (
    <div role="alert" className="ld-alert">
      <Callout tone="warning" title="Chargement impossible">
        <p>{failure}</p>
        <button className="btn btn-outline btn-sm" type="button" onClick={refresh}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
      </Callout>
    </div>
  );

  if (!data) {
    return (
      <div className="ld-page lc-enter">
        {!bare && <PageHeading title={pageTitle} description={description} action={headingAction} />}
        {failure ? errorBanner : <LoadingView view={view} />}
      </div>
    );
  }

  const { enrollment, threads, path } = data;
  const results = data.results.filter((item) => item.kind !== 'diagnostic');
  const sessions = enrollment?.sessions ?? [];

  return (
    <div className="ld-page lc-enter" key={view}>
      {!bare && <PageHeading title={pageTitle} description={description} action={headingAction} />}
      {errorBanner}
      {view === 'home' && <CineRecommendationBanner token={token} />}
      {view === 'home' && <HomeView token={token} enrollment={enrollment} results={results} threads={threads} path={path} profile={profile} />}
      {view === 'planning' && path && <LearnerPath token={token} path={path} onChanged={refresh} />}
      {view === 'planning' && !path && (
        <div className="ld-planning">
          {enrollment
            ? <GoalPanel enrollment={enrollment} token={token} viewer="learner" onChanged={refresh} />
            : <Card><EmptyScene art="calendar" title="Aucun parcours pour le moment" description="Votre planning apparaîtra ici dès que votre parcours sera construit."
                action={<Link className="btn btn-primary" to="/espace/accueil">Construire mon parcours</Link>} /></Card>}
          {/* EVO-137 : rencontres en visio avec le professeur (élève accompagné). */}
          <PlanningMeetingsCard token={token} />
          <SessionsByWeek sessions={sessions} />
        </div>
      )}
      {view === 'results' && <ResultsView results={results} sessions={sessions} token={token} />}
    </div>
  );
}
