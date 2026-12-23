import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { hasRight } from '../../integration/admin-rights';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Mail, MailCheck, UserCheck, UserPlus } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { SkeletonCard, useToast } from '../../design/kit';
import type { Profile, ProfileV2 } from '../../integration/api';
import { InvitationsPanel, InviteDialog, UsersWorkspace } from './AccountsPilot';
import { CataloguePanel } from './CatalogueEditor';
import { GradingPanel } from './Exams';
import { KpiPanel } from './KpiPanel';
import { MediaLibraryPanel } from './MediaLibrary';
import { LearnerSheetPage } from './LearnerSheet';
import { handlesReports, staffWorkspaceLinks } from './staff-navigation';
import { StaffHome } from './staff-dashboard';
import { LearnersPage } from './staff-learners';
import { AlertsPage } from './staff-alerts';
import { ContractsPage, usePendingContracts } from './staff-contracts';
import { useWorkspaceBadge } from '../workspace/badges';
import { TeacherOnboarding, useTeacherProfile } from './teacher-onboarding';
import { useAttention } from '../exchanges/attention';
import { withTestsLink } from '../testing/testing-navigation';
import './staff-workspace.css';

const MessagesPage = lazy(() => import('../exchanges/MessagesPage').then((module) => ({ default: module.MessagesPage })));
const QuestionsPage = lazy(() => import('../exchanges/QuestionsPage').then((module) => ({ default: module.QuestionsPage })));
const NotificationsPage = lazy(() => import('../exchanges/NotificationBell').then((module) => ({ default: module.NotificationsPage })));
const ProfilePage = lazy(() => import('../profile/ProfilePage').then((module) => ({ default: module.ProfilePage })));
// Vague 3 : ressources du professeur (EVO-014, lot F6) et signalements (EVO-048, lot F7).
const ResourcesPage = lazy(() => import('../sessions/ResourcesPage').then((module) => ({ default: module.ResourcesPage })));
const ReportsPage = lazy(() => import('../reports/ReportsPage').then((module) => ({ default: module.ReportsPage })));
// EVO-091 : « Mes retours » (avis et notes de l'appelant), ouvert depuis le menu du compte et les avis de réponse.
const MyFeedbackPage = lazy(() => import('../feedback/MyFeedbackPage').then((module) => ({ default: module.MyFeedbackPage })));
// EVO-139 : « Nouveautés », historique des mises en production (lien de « Mon profil » et de la fenêtre de mise à jour).
const ReleaseNotesPage = lazy(() => import('../update/ReleaseNotesPage').then((module) => ({ default: module.ReleaseNotesPage })));
// EVO-091 : « Avis et notes » de l'administration (tableau de bord, contenus à revoir, boîte de réception).
const AdminSchoolsPage = lazy(() => import('../schools/AdminSchoolsPage').then((module) => ({ default: module.AdminSchoolsPage })));
const AdminJournalPage = lazy(() => import('../journal/AdminJournalPage').then((module) => ({ default: module.AdminJournalPage })));
const FeedbackAdminPage = lazy(() => import('../feedback/FeedbackAdminPage').then((module) => ({ default: module.FeedbackAdminPage })));
// Vague 4 : demandes de suivi venues de l'annuaire (EVO-023, lot F12), onglet de « Élèves ».
const RequestsPage = lazy(() => import('../directory/RequestsPage').then((module) => ({ default: module.RequestsPage })));
// Recette (EVO-058) : espace « Tests » (testeur) et synthèse des retours (administration).
const TestsPage = lazy(() => import('../testing/TestsPage').then((module) => ({ default: module.TestsPage })));
// Publicités (EVO-085) : réglage général, droit « Régler les publicités ».
const AdSettingsPage = lazy(() => import('../ads/AdSettingsPage').then((module) => ({ default: module.AdSettingsPage })));
// « Mon école » (EVO-098 à EVO-101) : professeurs, avec ou sans école.
const SchoolPage = lazy(() => import('../school/SchoolPage').then((module) => ({ default: module.SchoolPage })));
// Lot A (EVO-120) : « Mes classes » et page d'une classe.
const ClassesPage = lazy(() => import('../classes/ClassesPage').then((module) => ({ default: module.ClassesPage })));
const ClassPage = lazy(() => import('../classes/ClassPage').then((module) => ({ default: module.ClassPage })));
// Lot C (EVO-122, EVO-126) : quiz en direct du professeur (bibliothèque, éditeur, écran de l'animateur).
const LiveQuizRoutes = lazy(() => import('../live-quiz/LiveQuizPage').then((module) => ({ default: module.LiveQuizRoutes })));
// EVO-140 : quiz LinguaKlar ouverts à tout un niveau (droit « Quiz LinguaKlar »).
const LinguaKlarAdminPage = lazy(() => import('../live-quiz/LinguaKlarAdminPage').then((module) => ({ default: module.LinguaKlarAdminPage })));
// EVO-156 : banques de questions des quiz LinguaKlar (même droit « Quiz LinguaKlar »).
const QuizBanksPage = lazy(() => import('../live-quiz/QuizBanksPage').then((module) => ({ default: module.QuizBanksPage })));
const QuizBankEditorPage = lazy(() => import('../live-quiz/QuizBankEditor').then((module) => ({ default: module.QuizBankEditorPage })));
// EVO-161 : défis LinguaKlar (défi du jour, défis de l'équipe ; même droit « Quiz LinguaKlar »).
const DailyAdminPage = lazy(() => import('../live-quiz/DailyAdminPage').then((module) => ({ default: module.DailyAdminPage })));
const LexiconAdminPage = lazy(() => import('../live-quiz/LexiconAdminPage').then((module) => ({ default: module.LexiconAdminPage })));
// Lot B (EVO-121) : défis lancés à une classe ou à l'école, classements des jeux (professeur).
const ChallengesPage = lazy(() => import('../games/ChallengesPage').then((module) => ({ default: module.ChallengesPage })));
const BoardsPage = lazy(() => import('../games/BoardsPage').then((module) => ({ default: module.BoardsPage })));
// EVO-137 : agenda des rencontres en visio du professeur.
const TeacherMeetingsPage = lazy(() => import('../meetings/MeetingPages').then((module) => ({ default: module.TeacherMeetingsPage })));
// EVO-153 : calendrier du professeur (rencontres avec chaque élève, quiz en direct, défis, échéances).
const CalendarPage = lazy(() => import('../calendar/CalendarPage').then((module) => ({ default: module.CalendarPage })));

export type { TrackingAlert, TrackingSummary } from './staff-kit';
export { goalStatusNames } from './staff-kit';

function LearnerDetail({ admin, teacher, token, teamWriter }: { admin: boolean; teacher: boolean; token: string; teamWriter: boolean }) {
  const { learnerId = '' } = useParams();
  return <LearnerSheetPage key={learnerId} learnerId={learnerId} token={token} canMessage={!admin} canRelease={teacher} askFeedback={teacher} teamWriter={teamWriter} />;
}

function StaffSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <div className="staff-page"><PageHeading title={title} description={description} />{children}</div>;
}

const inviteSteps = [
  { icon: Mail, title: 'Invitez par e-mail', text: 'Une invitation par adresse, valable sept jours.' },
  { icon: MailCheck, title: 'Relancez si besoin', text: 'Renvoyez-la tant qu’elle n’est pas acceptée.' },
  { icon: UserCheck, title: 'Suivez l’élève', text: 'Son compte créé, il rejoint votre liste d’élèves.' },
];

function StaffInvitations({ profile, token, teacherLanguages }: { profile: Profile; token: string; teacherLanguages?: readonly string[] }) {
  const toast = useToast();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const admin = profile.role === 'admin';
  // Droit d'inviter retirable par l'administration (EVO-069) : la liste reste visible, sans nouvelle invitation.
  const canInvite = hasRight(profile, 'invite');
  return (
    <div className="staff-page">
      <PageHeading title="Invitations" description="Envoyez, relancez ou annulez les invitations à rejoindre LinguaKlar." action={
        <button type="button" className="btn btn-primary" onClick={() => setInviteOpen(true)} disabled={!canInvite}
          title={canInvite ? undefined : 'Votre droit d’inviter a été retiré par l’administration.'}>
          <UserPlus size={17} aria-hidden="true" /> {admin ? 'Inviter un utilisateur' : 'Inviter un élève'}
        </button>
      } />
      {!canInvite && <p className="inline-message warning" role="status">Votre droit d’inviter a été retiré par l’administration : vous gardez la liste de vos invitations.</p>}
      <ol className="staff-steps lc-stagger" aria-label="Fonctionnement des invitations">
        {inviteSteps.map(({ icon: Icon, title, text }, index) => (
          <li key={title} className="staff-step">
            <span className="staff-step-icon" aria-hidden="true"><Icon size={18} /></span>
            <span><strong><span className="staff-step-number">{index + 1}.</span> {title}</strong><small>{text}</small></span>
          </li>
        ))}
      </ol>
      <InvitationsPanel token={token} refresh={refresh} learnersOnly={!admin} />
      {inviteOpen && <InviteDialog profile={profile} token={token} teacherLanguages={teacherLanguages} onClose={() => setInviteOpen(false)} onDone={(invitation) => {
        setInviteOpen(false);
        setRefresh((count) => count + 1);
        toast(`Invitation envoyée à ${invitation.email}.`);
      }} />}
    </div>
  );
}

/**
 * Compteur des contrats à valider sur le lien « Contrats », relu à chaque changement d'écran : repli quand le résumé des
 * notifications ne répond pas (les pastilles viennent sinon de ce résumé, compté en direct).
 */
function ContractsBadge({ token, pathname }: { token: string; pathname: string }) {
  const pending = usePendingContracts(token);
  const { reload } = pending;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    reload();
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useWorkspaceBadge('/espace/contrats', pending.data?.length);
  return null;
}

/**
 * Demandes de suivi en attente (« À traiter » `teacher_requests` du résumé des notifications) en pastille sur « Mes élèves » :
 * la cloche mène à `/espace/demandes`, onglet de « Élèves » sans entrée de navigation propre.
 */
function RequestsBadge() {
  const { summary } = useAttention();
  const count = summary ? summary.todo.filter((item) => item.kind === 'teacher_requests').reduce((sum, item) => sum + item.count, 0) : undefined;
  useWorkspaceBadge('/espace/eleves', count);
  return null;
}

export function StaffPilot({ profile, token, onProfileChange }: { profile: Profile; token: string; onProfileChange?: (profile: ProfileV2) => void }) {
  const { pathname } = useLocation();
  const attention = useAttention();
  const admin = profile.role === 'admin';
  const educator = admin || profile.role === 'teacher';
  // Mêmes liens que la navigation (AccessPages) : « Tests » pour un testeur ou l'administration.
  const links = withTestsLink(staffWorkspaceLinks(profile), profile);
  const allowed = (path: string) => links.some(link => link.path === `/espace/${path}`);
  const teacher = useTeacherProfile(profile, token);
  const lazyPage = (element: ReactNode) => <Suspense fallback={<div className="staff-page"><SkeletonCard lines={4} label="Chargement…" /></div>}>{element}</Suspense>;

  return (
    <div className="staff-workspace">
      {teacher.needsOnboarding && (
        <TeacherOnboarding name={profile.displayName} token={token} initial={teacher.teacherProfile} onDone={teacher.update}
          pendingValidation={Boolean(profile.pendingValidation)} />
      )}
      {educator && attention.status === 'error' && <ContractsBadge token={token} pathname={pathname} />}
      {profile.role === 'teacher' && <RequestsBadge />}
      <Routes>
        <Route index element={<StaffHome profile={profile} educator={educator} token={token} />} />
        {educator && <>
          <Route path="eleves" element={<LearnersPage admin={admin} token={token} />} />
          <Route path="eleves/demandes" element={lazyPage(<RequestsPage admin={admin} token={token} />)} />
          <Route path="eleves/:learnerId" element={<LearnerDetail admin={admin} teacher={profile.role === 'teacher'} token={token} teamWriter={admin && hasRight(profile, 'messages.team')} />} />
          {/* Lien de la cloche (« À traiter » teacher_requests) : onglet « Demandes de suivi » de « Élèves ». */}
          <Route path="demandes" element={<Navigate to="/espace/eleves/demandes" replace />} />
          <Route path="alertes" element={<AlertsPage admin={admin} token={token} />} />
          <Route path="contrats" element={<ContractsPage admin={admin} token={token} />} />
          <Route path="invitations" element={<StaffInvitations profile={profile} token={token} teacherLanguages={teacher.teacherProfile?.languages} />} />
        </>}
        {admin && <Route path="utilisateurs" element={<StaffSection title="Utilisateurs" description="Comptes, demandes d’inscription et suppressions : rôle, rattachement et accès de chacun."><UsersWorkspace profile={profile} token={token} /></StaffSection>} />}
        {admin && <Route path="ecoles" element={lazyPage(<AdminSchoolsPage profile={profile} token={token} />)} />}
        {admin && <Route path="journal" element={lazyPage(<AdminJournalPage token={token} />)} />}
        {allowed('publicites') && <Route path="publicites" element={lazyPage(<StaffSection title="Publicités" description="Annonces de la plateforme : interrupteur général et emplacements, à couper ou rétablir à tout moment."><AdSettingsPage token={token} /></StaffSection>)} />}
        {allowed('quiz-linguaklar') && <Route path="quiz-linguaklar" element={lazyPage(<LinguaKlarAdminPage token={token} />)} />}
        {allowed('quiz-linguaklar') && <Route path="quiz-linguaklar/banques" element={lazyPage(<QuizBanksPage token={token} />)} />}
        {allowed('quiz-linguaklar') && <Route path="quiz-linguaklar/banques/:bankId" element={lazyPage(<QuizBankEditorPage token={token} />)} />}
        {allowed('quiz-linguaklar') && <Route path="quiz-linguaklar/defis" element={lazyPage(<DailyAdminPage token={token} />)} />}
        {allowed('quiz-linguaklar') && <Route path="quiz-linguaklar/lexique" element={lazyPage(<LexiconAdminPage token={token} />)} />}
        {admin && <Route path="indicateurs" element={<StaffSection title="Indicateurs" description="Usages du pilote par période, niveau, cadence et type de parcours."><KpiPanel token={token} /></StaffSection>} />}
        {allowed('catalogue') && <Route path="catalogue/*" element={<StaffSection title="Catalogue" description="Niveaux d’allemand, versions des parcours et films du Ciné-club."><CataloguePanel token={token} /></StaffSection>} />}
        {allowed('mediatheque') && <Route path="mediatheque" element={<StaffSection title="Médiathèque" description="Images et sons à associer aux activités ; les parcours conservent les versions publiées."><MediaLibraryPanel token={token} /></StaffSection>} />}
        {allowed('corrections') && <Route path="corrections/*" element={<StaffSection title="Corrections" description="Copies d’évaluation, missions et répétitions orales remises, les plus anciennes d’abord."><GradingPanel token={token} role={profile.role} /></StaffSection>} />}
        {allowed('messages') && <Route path="messages" element={lazyPage(<MessagesPage token={token} side="staff" groups={!admin} profile={profile} />)} />}
        {allowed('questions') && <Route path="questions" element={lazyPage(<QuestionsPage token={token} side="staff" />)} />}
        {allowed('ressources') && <Route path="ressources/*" element={lazyPage(<ResourcesPage token={token} profile={profile} />)} />}
        {/* File des signalements pour l'administration et la permission Catalogue ; « Mes signalements » pour les autres. */}
        <Route path="signalements/*" element={lazyPage(<ReportsPage token={token} side={handlesReports(profile) ? 'staff' : 'reporter'} />)} />
        <Route path="notifications" element={lazyPage(<NotificationsPage token={token} learner={false} />)} />
        {profile.role === 'teacher' && <Route path="ecole" element={lazyPage(<SchoolPage token={token} profile={profile} />)} />}
        {/* Lot A (EVO-120) : classes du professeur ; une classe s'ouvre aussi pour l'administration (lien d'une école). */}
        {profile.role === 'teacher' && <Route path="classes" element={lazyPage(<ClassesPage token={token} profile={profile} />)} />}
        {educator && <Route path="classes/:classId" element={lazyPage(<ClassPage token={token} profile={profile} />)} />}
        {/* Lot C (EVO-122, EVO-126) : quiz en direct et quiz partagés de l'école. */}
        {profile.role === 'teacher' && <Route path="quiz/*" element={lazyPage(<LiveQuizRoutes token={token} profile={profile} />)} />}
        {/* Lot B (EVO-121) : défis et classements des jeux, atteints depuis « Mon école » et la page d'une classe. */}
        {profile.role === 'teacher' && <Route path="jeux/defis" element={lazyPage(<ChallengesPage token={token} teacher />)} />}
        {profile.role === 'teacher' && <Route path="jeux/classements" element={lazyPage(<BoardsPage token={token} teacher />)} />}
        {profile.role === 'teacher' && <Route path="jeux" element={<Navigate to="/espace/jeux/defis" replace />} />}
        {/* EVO-137 : rencontres en visio avec les élèves dont il est le référent. */}
        {profile.role === 'teacher' && <Route path="rencontres" element={lazyPage(<TeacherMeetingsPage token={token} />)} />}
        {profile.role === 'teacher' && <Route path="calendrier" element={lazyPage(<CalendarPage token={token} profile={profile} />)} />}
        <Route path="mes-retours" element={lazyPage(<MyFeedbackPage token={token} role={profile.role} />)} />
        <Route path="nouveautes" element={lazyPage(<ReleaseNotesPage profile={profile} />)} />
        {admin && <Route path="avis" element={lazyPage(<FeedbackAdminPage token={token} />)} />}
        <Route path="profil" element={lazyPage(<ProfilePage profile={profile} token={token} onProfileChange={onProfileChange} />)} />
        {allowed('tests') && <Route path="tests" element={lazyPage(<TestsPage token={token} profile={profile} />)} />}
        <Route path="*" element={<Navigate to="/espace" replace />} />
      </Routes>
    </div>
  );
}
