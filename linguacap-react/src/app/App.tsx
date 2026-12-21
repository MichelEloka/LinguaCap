import { lazy, Suspense, useEffect } from 'react';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { isApiMode } from './config';
import { isInstalledApp } from './device';
import { useSignedIn } from '../integration/api';
import { ToastProvider } from '../design/kit';
import { Header, Footer, workspaceLinks, workspaceNames } from '../components/Shell';
import { PageSkeleton, WorkspaceFrame, WorkspaceSkeleton } from '../features/workspace/WorkspaceFrame';
import { DemoProvider } from '../demo/context';
import type { Role } from '../domain/types';
import HomePage from '../features/home/HomePage';
import { NotFound } from '../components/NotFound';

const LearnerSpace = lazy(() => import('../features/learner/LearnerSpace'));
const TeacherSpace = lazy(() => import('../features/teacher/TeacherSpace'));
const AdminSpace = lazy(() => import('../features/admin/AdminSpace'));
const SignInPage = lazy(() => import('../features/access/AccessPages').then((pages) => ({ default: pages.SignInPage })));
const SetPasswordPage = lazy(() => import('../features/access/AccessPages').then((pages) => ({ default: pages.SetPasswordPage })));
const IntegrationPage = lazy(() => import('../features/access/AccessPages').then((pages) => ({ default: pages.IntegrationPage })));
const ConnectedPage = lazy(() => import('../features/access/AccessPages').then((pages) => ({ default: pages.ConnectedPage })));
const SignupPage = lazy(() => import('../features/account/SignupPage').then((pages) => ({ default: pages.SignupPage })));
const TermsPage = lazy(() => import('../features/legal/LegalPage').then((pages) => ({ default: pages.TermsPage })));
const PrivacyPage = lazy(() => import('../features/legal/LegalPage').then((pages) => ({ default: pages.PrivacyPage })));
const InstallPage = lazy(() => import('../features/install/InstallGuide'));
const LearnHub = lazy(() => import('../features/learn/LearnPages').then((pages) => ({ default: pages.LearnHub })));
const GuidePage = lazy(() => import('../features/learn/LearnPages').then((pages) => ({ default: pages.GuidePage })));
const CertificatePage = lazy(() => import('../features/certificates/CertificatePage'));

function NavigationEffects() {
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const legacyPaths: Record<string, string> = { '#accueil': '/', '#eleve': '/eleve', '#professeur': '/professeur' };
    if (pathname === '/' && hash in legacyPaths) {
      navigate(legacyPaths[hash], { replace: true });
      return;
    }
    // Ancre venue d'une autre page (« /#parcours » depuis les fiches ou l'en-tête) : la page est dessinée par l'application
    // après le moment où le navigateur cherche l'ancre, d'où la descente faite ici, dès que la section est affichée
    // (2 secondes au plus).
    let frame = 0;
    if (hash) {
      const started = performance.now();
      const reach = () => {
        const target = document.getElementById(hash.slice(1));
        if (target) target.scrollIntoView();
        else if (performance.now() - started < 2000) frame = window.requestAnimationFrame(reach);
      };
      reach();
    } else window.scrollTo(0, 0);
    const stop = () => window.cancelAnimationFrame(frame);
    // Les fiches « Apprendre l'allemand » posent elles-mêmes leur titre et leur description (EVO-088).
    if (pathname.startsWith('/apprendre')) return stop;
    // La vérification d'un certificat pose son titre (nom du titulaire et niveau une fois le code vérifié).
    if (pathname === '/certificat' || pathname.startsWith('/certificat/')) return stop;
    const title = pathname.startsWith('/eleve') ? 'Espace élève'
      : pathname.startsWith('/professeur') ? 'Espace professeur'
        : pathname.startsWith('/administration') ? 'Administration'
          : pathname === '/inscription' ? 'Créer un compte'
            : pathname === '/conditions' ? 'Conditions d’utilisation'
              : pathname === '/confidentialite' ? 'Politique de confidentialité'
                : pathname === '/application' ? 'Application mobile'
                  : pathname === '/integration' ? 'Intégration' : 'Apprendre l’allemand';
    document.title = `${title} · LinguaKarl`;
    return stop;
  }, [pathname, hash, navigate]);
  return null;
}

function Workspace({ role, children }: { role: Role; children: ReactNode }) {
  if (isApiMode) return <Navigate to="/espace" replace />;
  return (
    <WorkspaceFrame demo title={workspaceNames[role]}
      links={workspaceLinks[role].map(({ title, ...link }) => ({ ...link, label: title }))}>
      <Suspense fallback={<PageSkeleton label="Chargement de l’espace…" />}>{children}</Suspense>
    </WorkspaceFrame>
  );
}

/**
 * La page vitrine est réservée aux visiteurs d'un navigateur, sur ordinateur comme sur téléphone : une fois connecté,
 * l'adresse d'accueil mène à l'espace ; dans l'application installée (EVO-077, EVO-084), à la connexion.
 */
function PublicHome() {
  const { loading, signedIn } = useSignedIn();
  const { search } = useLocation();
  if (isInstalledApp()) return <Navigate to={`/connexion${search}`} replace />;
  if (!isApiMode) return <HomePage />;
  if (loading) return null;
  return signedIn ? <Navigate to="/espace" replace /> : <HomePage />;
}

function AppLayout() {
  const { pathname } = useLocation();
  const workspace = /^\/(espace|eleve|professeur|administration)(\/|$)/.test(pathname);
  // Les écrans d'accès sont des écrans d'application : sans l'en-tête ni le pied de page de la vitrine. Les textes
  // juridiques gardent le cadre de la vitrine.
  const bare = workspace || /^\/(connexion|inscription|activer-compte|reinitialiser)(\/|$)/.test(pathname);
  return (
    <div className="app-shell">
      <NavigationEffects />
      <a className="skip-link" href="#main-content">Aller au contenu</a>
      {!bare && <Header />}
      <main id="main-content" tabIndex={-1}>
        {/* Pas de page intermédiaire : l'espace se dessine en blocs de chargement ; ailleurs, la page arrive directement. */}
        <Suspense fallback={workspace ? <WorkspaceSkeleton /> : null}>
          <Routes>
          <Route path="/" element={<PublicHome />} />
          <Route path="/connexion" element={<SignInPage />} />
          <Route path="/inscription" element={<SignupPage />} />
          <Route path="/conditions" element={<TermsPage />} />
          <Route path="/confidentialite" element={<PrivacyPage />} />
          <Route path="/application" element={<InstallPage />} />
          <Route path="/apprendre" element={<LearnHub />} />
          <Route path="/apprendre/:slug" element={<GuidePage />} />
          <Route path="/certificat" element={<CertificatePage />} />
          <Route path="/certificat/:code" element={<CertificatePage />} />
          <Route path="/activer-compte" element={<SetPasswordPage invitation />} />
          <Route path="/reinitialiser" element={<SetPasswordPage />} />
          <Route path="/integration" element={<IntegrationPage />} />
          <Route path="/espace/*" element={<ConnectedPage />} />
          <Route path="/eleve/*" element={<Workspace role="learner"><LearnerSpace /></Workspace>} />
          <Route path="/professeur/*" element={<Workspace role="teacher"><TeacherSpace /></Workspace>} />
          <Route path="/administration/*" element={<Workspace role="admin"><AdminSpace /></Workspace>} />
          <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      {!bare && <Footer />}
    </div>
  );
}

export default function App() {
  return <ToastProvider>{isApiMode ? <AppLayout /> : <DemoProvider><AppLayout /></DemoProvider>}</ToastProvider>;
}
