import { createPortal } from 'react-dom';
import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { requestApi, type Profile, type ProfileV2 } from '../../integration/api';
import type { OnboardingState, PathView } from '../../integration/v2';
import { useWorkspaceBadge } from '../workspace/badges';
import { PageSkeleton } from '../workspace/WorkspaceFrame';
import { ExamPage } from './Exams';
import { SessionPage } from './LearnerSession';
import { LearnerDashboard } from './LearnerDashboard';
import { DiagnosticPage } from './study-diagnostic';
import { useAttention } from '../exchanges/attention';
import { CardsBadge } from '../cards/CardsBadge';
import { seesTests } from '../testing/testing-navigation';
import { useLiveSignal, useLiveTick } from '../../integration/live';
import { ProgressRedirect } from '../stats/progress-routes';

const LearnerOnboarding = lazy(() => import('../onboarding/LearnerOnboarding').then((module) => ({ default: module.LearnerOnboarding })));
const LearnerContractPage = lazy(() => import('./learner-contract').then((module) => ({ default: module.LearnerContractPage })));
const LibraryPage = lazy(() => import('../library/LibraryPage').then((module) => ({ default: module.LibraryPage })));
const LibraryActivityPage = lazy(() => import('../library/library-activity').then((module) => ({ default: module.LibraryActivityPage })));
const PracticeExamPage = lazy(() => import('../library/practice-exam').then((module) => ({ default: module.PracticeExamPage })));
const SequencePage = lazy(() => import('../cine/SequencePage').then((module) => ({ default: module.SequencePage })));
const WordsPage = lazy(() => import('../cine/WordsPage').then((module) => ({ default: module.WordsPage })));
// P2 : messagerie, questions sur le cours, notifications, espace exercices, cartes de révision et profil.
const MessagesPage = lazy(() => import('../exchanges/MessagesPage').then((module) => ({ default: module.MessagesPage })));
const QuestionsPage = lazy(() => import('../exchanges/QuestionsPage').then((module) => ({ default: module.QuestionsPage })));
const NotificationsPage = lazy(() => import('../exchanges/NotificationBell').then((module) => ({ default: module.NotificationsPage })));
const PracticePage = lazy(() => import('../practice/PracticePage').then((module) => ({ default: module.PracticePage })));
const CardsPage = lazy(() => import('../cards/CardsPage').then((module) => ({ default: module.CardsPage })));
// Lot B (EVO-121, EVO-123) : jeux, défis, classements.
const GamesPage = lazy(() => import('../games/GamesPage').then((module) => ({ default: module.GamesPage })));
const GamePlayPage = lazy(() => import('../games/GamePlayPage').then((module) => ({ default: module.GamePlayPage })));
const ChallengesPage = lazy(() => import('../games/ChallengesPage').then((module) => ({ default: module.ChallengesPage })));
const BoardsPage = lazy(() => import('../games/BoardsPage').then((module) => ({ default: module.BoardsPage })));
const ProfilePage = lazy(() => import('../profile/ProfilePage').then((module) => ({ default: module.ProfilePage })));
// Vague 3 : « Mes signalements » (EVO-048, lot F7), ouvert depuis le menu du compte et les avis de réponse.
const ReportsPage = lazy(() => import('../reports/ReportsPage').then((module) => ({ default: module.ReportsPage })));
// EVO-091 : « Mes retours » (avis et notes de l'appelant), ouvert depuis le menu du compte et les avis de réponse.
const MyFeedbackPage = lazy(() => import('../feedback/MyFeedbackPage').then((module) => ({ default: module.MyFeedbackPage })));
// EVO-139 : « Nouveautés », historique des mises en production (lien de « Mon profil » et de la fenêtre de mise à jour).
const ReleaseNotesPage = lazy(() => import('../update/ReleaseNotesPage').then((module) => ({ default: module.ReleaseNotesPage })));
// Vague 4 : annuaire des professeurs et demande de suivi (EVO-023, lot F12), pour l'élève autonome.
const DirectoryPage = lazy(() => import('../directory/DirectoryPage').then((module) => ({ default: module.DirectoryPage })));
// Recette (EVO-058) : espace « Tests » du testeur (fonctionnalités à vérifier, retours, avis sur les modules).
const TestsPage = lazy(() => import('../testing/TestsPage').then((module) => ({ default: module.TestsPage })));
// « Mon école » (EVO-098 à EVO-101) : camarades, classement, fil et messages entre élèves, ou rejoindre une école.
const SchoolPage = lazy(() => import('../school/SchoolPage').then((module) => ({ default: module.SchoolPage })));
// « Mes progrès » (EVO-152) : statistiques (EVO-130) et résultats réunis en une page à deux onglets.
const ProgressPage = lazy(() => import('../stats/ProgressPage').then((module) => ({ default: module.ProgressPage })));
// EVO-151 : profil d'un camarade d'école ou de classe.
const ClassmatePage = lazy(() => import('../classmate/ClassmatePage').then((module) => ({ default: module.ClassmatePage })));
// EVO-137 : « Mes rencontres » (rencontres en visio avec le professeur référent).
const LearnerMeetingsPage = lazy(() => import('../meetings/MeetingPages').then((module) => ({ default: module.LearnerMeetingsPage })));
// EVO-153 : « Mon calendrier » (séances, rencontres, quiz, défis et échéances).
const CalendarPage = lazy(() => import('../calendar/CalendarPage').then((module) => ({ default: module.CalendarPage })));
// Lot A (EVO-120) : « Mes classes » et page d'une classe.
const ClassesPage = lazy(() => import('../classes/ClassesPage').then((module) => ({ default: module.ClassesPage })));
const ClassPage = lazy(() => import('../classes/ClassPage').then((module) => ({ default: module.ClassPage })));
// Lot C (EVO-122) : rejoindre un quiz en direct par son code, écran du joueur.
const LiveJoinPage = lazy(() => import('../live-quiz/JoinPage').then((module) => ({ default: module.JoinPage })));
const LivePlayerScreen = lazy(() => import('../live-quiz/PlayerScreen').then((module) => ({ default: module.PlayerScreen })));
// EVO-140/141 : quiz LinguaKlar du niveau et parties rapides entre élèves.
const LinguaKlarQuizPage = lazy(() => import('../live-quiz/LinguaKlarQuizPage').then((module) => ({ default: module.LinguaKlarQuizPage })));
const QuickMatchPage = lazy(() => import('../live-quiz/QuickMatchPage').then((module) => ({ default: module.QuickMatchPage })));
// EVO-154 : course d'une partie en direct d'un jeu d'Apprentissage.
const LiveRacePage = lazy(() => import('../games/LiveRacePage').then((module) => ({ default: module.LiveRacePage })));
// EVO-161 : défi LinguaKlar du jour ; EVO-157 : un jeu sur tout le niveau.
const DailyChallengePage = lazy(() => import('../games/DailyChallengePage').then((module) => ({ default: module.DailyChallengePage })));
const LevelGamePage = lazy(() => import('../games/LevelGamePage').then((module) => ({ default: module.LevelGamePage })));

/** `unavailable` : la route d'accueil ne répond pas (service antérieur à l'incrément) ; l'espace reste alors ouvert. */
type Onboarding = OnboardingState | 'unavailable' | null;

function Waiting({ label }: { label: string }) {
  return <PageSkeleton label={label} />;
}

/**
 * L'accueil s'ouvre en plein écran au-dessus de l'espace : pendant son chargement, un voile couleur papier (styles en ligne,
 * la feuille de l'accueil n'est pas encore chargée) masque déjà la barre latérale pour éviter tout clignotement.
 */
function OnboardingCover() {
  // Rendu dans <body> : la zone de contenu de l'espace est animée (transform) et enfermerait un élément fixe.
  // Pas de logo ici : celui de l'application suffit, le L apparaît ensuite avec l'accueil.
  return createPortal(
    <div role="status" aria-label="Préparation de votre accueil…"
      style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'var(--paper)' }} />,
    document.body,
  );
}

/**
 * Pastille sur « Mon contrat » quand le professeur attend la réponse de l'élève ; relue à chaque changement d'écran. Repli
 * quand le résumé des notifications ne répond pas (la pastille vient sinon de ce résumé, compté en direct).
 */
function ContractBadge({ token }: { token: string }) {
  const { pathname } = useLocation();
  const [count, setCount] = useState<number>();
  // EVO-080 : contrat proposé par le professeur : pastille relue en direct.
  const live = useLiveTick(['contracts', 'path'], { minGapMs: 1500 });
  useEffect(() => {
    let active = true;
    requestApi<PathView | null>('/learning/path', token).then(
      (path) => { if (active) setCount(path?.contract.pending?.status === 'pending_learner' ? 1 : 0); },
      () => { /* service antérieur ou erreur passagère : la pastille reste inchangée */ },
    );
    return () => { active = false; };
  }, [token, pathname, live]);
  useWorkspaceBadge('/espace/contrat', count);
  return null;
}

export function LearnerPilot({ token, name, profile, onProfileChange }: {
  token: string; name: string; profile?: Profile; onProfileChange?: (profile: ProfileV2) => void;
}) {
  const [onboarding, setOnboarding] = useState<Onboarding>(null);
  const attention = useAttention();

  const reload = useCallback(async () => {
    try {
      const state = await requestApi<OnboardingState>('/learning/onboarding', token);
      setOnboarding(state);
      return state;
    } catch {
      setOnboarding((current) => (current && current !== 'unavailable' ? current : 'unavailable'));
      return null;
    }
  }, [token]);

  useEffect(() => { void reload(); }, [reload]);
  // EVO-080 : accueil terminé sur un autre appareil, parcours validé par le professeur : relu en direct.
  useLiveSignal(['learner', 'path', 'contracts', 'assignments'], () => { void reload(); }, { minGapMs: 2000 });

  // Tant que l'accueil n'est pas terminé, l'accueil du jour, le planning, le contrat et les rencontres mènent à l'accueil en étapes ;
  // la bibliothèque (Ciné-club compris), le carnet de mots, les exercices, les cartes, les résultats, les messages, les
  // questions, les signalements, les notifications, l'annuaire des professeurs et le profil restent ouverts.
  const guarded = (element: ReactNode) => {
    if (onboarding === null) return <Waiting label="Chargement de votre espace…" />;
    if (onboarding !== 'unavailable' && !onboarding.completed) return <Navigate to="/espace/accueil" replace />;
    return element;
  };
  const lazyPage = (element: ReactNode) => <Suspense fallback={<Waiting label="Chargement…" />}>{element}</Suspense>;

  return (
    <>
    {onboarding !== null && onboarding !== 'unavailable' && onboarding.completed && attention.status === 'error' && <ContractBadge token={token} />}
    <CardsBadge token={token} />
    <Routes>
      <Route index element={guarded(<LearnerDashboard token={token} name={name} view="home" profile={profile} />)} />
      <Route path="planning" element={guarded(<LearnerDashboard token={token} name={name} view="planning" profile={profile} />)} />
      <Route path="contrat" element={guarded(lazyPage(<LearnerContractPage token={token} profile={profile} onProfileChange={onProfileChange} />))} />
      <Route path="accueil/*" element={onboarding === null ? <OnboardingCover />
        : onboarding === 'unavailable' ? <Navigate to="/espace" replace />
        : <Suspense fallback={<OnboardingCover />}><LearnerOnboarding token={token} name={name} state={onboarding} reload={reload}
          pendingValidation={Boolean(profile?.pendingValidation)} /></Suspense>} />
      <Route path="bibliotheque" element={lazyPage(<LibraryPage token={token} />)} />
      <Route path="bibliotheque/entrainement/:attemptId" element={lazyPage(<PracticeExamPage token={token} />)} />
      <Route path="bibliotheque/:versionId/:activityId" element={lazyPage(<LibraryActivityPage token={token} />)} />
      {/* Ciné-club (facultatif, hors parcours) : séquences des films et carnet de mots, ouverts comme la bibliothèque. */}
      <Route path="cine" element={<Navigate to="/espace/bibliotheque?vue=cine" replace />} />
      <Route path="cine/:filmId/:sequenceId" element={lazyPage(<SequencePage token={token} />)} />
      <Route path="mots" element={lazyPage(<WordsPage token={token} />)} />
      <Route path="progres" element={lazyPage(<ProgressPage token={token} name={name} />)} />
      <Route path="resultats" element={<ProgressRedirect tab="resultats" />} />
      <Route path="statistiques" element={<ProgressRedirect tab="statistiques" />} />
      <Route path="camarades/:learnerId" element={lazyPage(<ClassmatePage token={token} />)} />
      <Route path="rencontres" element={guarded(lazyPage(<LearnerMeetingsPage token={token} />))} />
      {profile && <Route path="calendrier" element={guarded(lazyPage(<CalendarPage token={token} profile={profile} />))} />}
      {/* Lot C (EVO-122) : quiz en direct (rejoindre, jouer). */}
      <Route path="quiz/rejoindre" element={lazyPage(<LiveJoinPage token={token} />)} />
      <Route path="quiz/jouer/:gameId" element={lazyPage(<LivePlayerScreen token={token} />)} />
      <Route path="messages" element={lazyPage(<MessagesPage token={token} side="learner" profile={profile} />)} />
      <Route path="questions" element={lazyPage(<QuestionsPage token={token} side="learner" />)} />
      <Route path="notifications" element={lazyPage(<NotificationsPage token={token} learner />)} />
      <Route path="signalements/*" element={lazyPage(<ReportsPage token={token} side="reporter" />)} />
      <Route path="mes-retours" element={lazyPage(<MyFeedbackPage token={token} role="learner" />)} />
      <Route path="nouveautes" element={lazyPage(<ReleaseNotesPage profile={profile ?? { role: 'learner' }} />)} />
      <Route path="exercices/*" element={lazyPage(<PracticePage token={token} />)} />
      <Route path="cartes" element={lazyPage(<CardsPage token={token} />)} />
      {/* Lot B (EVO-121, EVO-123) : accueil des jeux, défis, classements, écran d'un jeu (paires, der-die-das, phrase, mot-mystere). */}
      <Route path="jeux" element={lazyPage(<GamesPage token={token} />)} />
      <Route path="jeux/defis" element={lazyPage(<ChallengesPage token={token} />)} />
      <Route path="jeux/classements" element={lazyPage(<BoardsPage token={token} />)} />
      {/* EVO-140/141 : quiz LinguaKlar ouverts à tout le niveau, parties rapides (avant l'écran d'un jeu). */}
      <Route path="jeux/quiz-linguaklar" element={lazyPage(<LinguaKlarQuizPage token={token} />)} />
      <Route path="jeux/partie-rapide" element={lazyPage(<QuickMatchPage token={token} />)} />
      <Route path="jeux/direct/:matchId" element={lazyPage(<LiveRacePage token={token} />)} />
      <Route path="jeux/defi-du-jour" element={lazyPage(<DailyChallengePage token={token} />)} />
      <Route path="jeux/niveau/:slug" element={lazyPage(<LevelGamePage token={token} />)} />
      <Route path="jeux/:slug" element={lazyPage(<GamePlayPage token={token} />)} />
      {/* Annuaire : ouvert dès la langue choisie (l'écran le demande sinon) ; un élève accompagné y lit son professeur. */}
      <Route path="professeurs" element={lazyPage(<DirectoryPage token={token} profile={profile} onProfileChange={onProfileChange} />)} />
      {profile && <Route path="profil" element={lazyPage(<ProfilePage profile={profile} token={token} onProfileChange={onProfileChange} />)} />}
      {profile && <Route path="ecole" element={lazyPage(<SchoolPage token={token} profile={profile} />)} />}
      {/* Lot A (EVO-120) : classes de l'élève. */}
      {profile && <Route path="classes" element={lazyPage(<ClassesPage token={token} profile={profile} />)} />}
      {profile && <Route path="classes/:classId" element={lazyPage(<ClassPage token={token} profile={profile} />)} />}
      {profile && seesTests(profile) && <Route path="tests" element={lazyPage(<TestsPage token={token} profile={profile} />)} />}
      <Route path="seance/:sessionId" element={<SessionPage token={token} />} />
      <Route path="diagnostic" element={<DiagnosticPage token={token} />} />
      <Route path="evaluation/:enrollmentId/:kind" element={<ExamPage token={token} />} />
      <Route path="*" element={<Navigate to="/espace" replace />} />
    </Routes>
    </>
  );
}
