/**
 * Espace du suiveur (EVO-022, plan vague 4 §7.6) : troisième embranchement de `AccessPages.tsx`, jamais `StaffPilot`.
 * Trois entrées de navigation : « Suivi » (élèves suivis, invitations, synthèse), « Messages » (canal `follower`) et
 * « Mon profil » ; la cloche ouvre les notifications ; les signalements restent accessibles par le menu du compte.
 */
import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { SkeletonCard } from '../../design/kit';
import type { Profile, ProfileV2 } from '../../integration/api';
import { FollowerHome } from './FollowerHome';
import { seesTests } from '../testing/testing-navigation';
import './follower.css';

const FollowerSummaryPage = lazy(() => import('./FollowerSummary').then((module) => ({ default: module.FollowerSummaryPage })));
const MessagesPage = lazy(() => import('../exchanges/MessagesPage').then((module) => ({ default: module.MessagesPage })));
const NotificationsPage = lazy(() => import('../exchanges/NotificationBell').then((module) => ({ default: module.NotificationsPage })));
const ProfilePage = lazy(() => import('../profile/ProfilePage').then((module) => ({ default: module.ProfilePage })));
const ReportsPage = lazy(() => import('../reports/ReportsPage').then((module) => ({ default: module.ReportsPage })));
// EVO-091 : « Mes retours » (avis et notes de l'appelant), ouvert depuis le menu du compte et les avis de réponse.
const MyFeedbackPage = lazy(() => import('../feedback/MyFeedbackPage').then((module) => ({ default: module.MyFeedbackPage })));
// EVO-139 : « Nouveautés », historique des mises en production (lien de « Mon profil » et de la fenêtre de mise à jour).
const ReleaseNotesPage = lazy(() => import('../update/ReleaseNotesPage').then((module) => ({ default: module.ReleaseNotesPage })));
// Recette (EVO-058) : espace « Tests » d'un suiveur testeur.
const TestsPage = lazy(() => import('../testing/TestsPage').then((module) => ({ default: module.TestsPage })));

function Waiting() {
  return <div className="fl-page"><SkeletonCard lines={4} label="Chargement…" /></div>;
}

export function FollowerPilot({ token, profile, onProfileChange }: {
  token: string; profile: Profile; onProfileChange?: (profile: ProfileV2) => void;
}) {
  const lazyPage = (element: ReactNode) => <Suspense fallback={<Waiting />}>{element}</Suspense>;
  return (
    <Routes>
      <Route index element={<FollowerHome token={token} profile={profile} />} />
      <Route path="suivi/:learnerId" element={lazyPage(<FollowerSummaryPage token={token} profile={profile} />)} />
      <Route path="suivi" element={<Navigate to="/espace" replace />} />
      <Route path="messages" element={lazyPage(<MessagesPage token={token} side="follower" profile={profile} />)} />
      <Route path="notifications" element={lazyPage(<NotificationsPage token={token} role="follower" />)} />
      <Route path="profil" element={lazyPage(<ProfilePage profile={profile} token={token} onProfileChange={onProfileChange} />)} />
      <Route path="signalements/*" element={lazyPage(<ReportsPage token={token} side="reporter" />)} />
      <Route path="mes-retours" element={lazyPage(<MyFeedbackPage token={token} role="follower" />)} />
      <Route path="nouveautes" element={lazyPage(<ReleaseNotesPage profile={profile} />)} />
      {seesTests(profile) && <Route path="tests" element={lazyPage(<TestsPage token={token} profile={profile} />)} />}
      <Route path="*" element={<Navigate to="/espace" replace />} />
    </Routes>
  );
}
