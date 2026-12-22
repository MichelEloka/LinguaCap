import { lazy, Suspense, useEffect, useRef } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { isApiMode } from './config';
import { isInstalledApp } from './device';
import { hasLocalSession, useSignedIn } from '../integration/api';
import { ToastProvider } from '../design/kit';
import { Header, Footer, workspaceLinks, workspaceNames } from '../components/Shell';
import { PageSkeleton, WorkspaceFrame, WorkspaceSkeleton } from '../features/workspace/WorkspaceFrame';
import { DemoProvider } from '../demo/context';
import type { Role } from '../domain/types';
import HomePage from '../features/home/HomePage';
import { NotFound } from '../components/NotFound';
import { isPublicPath, landingPaths, siteName } from '../seo/site';

/** Écran public : affiché sans propriétés, chargeable d'avance. */
type Screen = ComponentType & { preload: () => Promise<void> };

/**
 * Écran chargé à la demande, que l'on peut charger d'avance (EVO-107) : une page prérendue charge son écran avant que
 * l'application ne la reprenne, pour la reprendre en un seul rendu, sans état de chargement. Le choix (écran déjà
 * chargé ou chargement à la demande) est fait au premier affichage et ne change plus : l'écran n'est jamais remonté.
 */
function lazyScreen(load: () => Promise<{ default: ComponentType<never> }>): Screen {
  const loadScreen = () => load().then((module) => ({ default: module.default as ComponentType }));
  let loaded: ComponentType | null = null;
  let chosen: ComponentType | null = null;
  const Lazy = lazy(loadScreen);
  const screen = () => {
    chosen ??= loaded ?? Lazy;
    const Chosen = chosen;
    return <Chosen />;
  };
  return Object.assign(screen, { preload: () => loadScreen().then((module) => { loaded = module.default; }) });
}

const LearnerSpace = lazy(() => import('../features/learner/LearnerSpace'));
const TeacherSpace = lazy(() => import('../features/teacher/TeacherSpace'));
const AdminSpace = lazy(() => import('../features/admin/AdminSpace'));
const SignInPage = lazyScreen(() => import('../features/access/AccessPages').then((pages) => ({ default: pages.SignInPage })));
const SetPasswordPage = lazy(() => import('../features/access/AccessPages').then((pages) => ({ default: pages.SetPasswordPage })));
const IntegrationPage = lazy(() => import('../features/access/AccessPages').then((pages) => ({ default: pages.IntegrationPage })));
const ConnectedPage = lazy(() => import('../features/access/AccessPages').then((pages) => ({ default: pages.ConnectedPage })));
const SignupPage = lazyScreen(() => import('../features/account/SignupPage').then((pages) => ({ default: pages.SignupPage })));
const TermsPage = lazyScreen(() => import('../features/legal/LegalPage').then((pages) => ({ default: pages.TermsPage })));
const PrivacyPage = lazyScreen(() => import('../features/legal/LegalPage').then((pages) => ({ default: pages.PrivacyPage })));
const InstallPage = lazyScreen(() => import('../features/install/InstallGuide'));
const LearnHub = lazyScreen(() => import('../features/learn/LearnPages').then((pages) => ({ default: pages.LearnHub })));
const GuidePage = lazyScreen(() => import('../features/learn/LearnPages').then((pages) => ({ default: pages.GuidePage })));
const LandingPage = lazyScreen(() => import('../features/landing/LandingPages'));
const CertificatePage = lazy(() => import('../features/certificates/CertificatePage'));
// Nouveautés (EVO-139) : historique des mises en production, lien « Nouveautés » du pied de page.
const ReleaseNotesPage = lazy(() => import('../features/update/ReleaseNotesPage').then((pages) => ({ default: pages.ReleaseNotesPage })));

/** Écran de chaque page publique, à charger avant de reprendre sa version prérendue. */
const publicScreens: [RegExp, Screen][] = [
  [/^\/connexion$/, SignInPage], [/^\/inscription$/, SignupPage], [/^\/conditions$/, TermsPage], [/^\/confidentialite$/, PrivacyPage],
  [/^\/application$/, InstallPage], [/^\/apprendre$/, LearnHub], [/^\/apprendre\/[^/]+$/, GuidePage],
  [new RegExp(`^(${landingPaths.join('|')})$`), LandingPage],
];

/** Charge l'écran d'une page publique (rien pour l'accueil, déjà dans l'application, ni pour les autres adresses). */
export function preloadRoute(pathname: string): Promise<void> {
  const screen = publicScreens.find(([pattern]) => pattern.test(pathname))?.[1];
  return screen ? screen.preload().catch(() => undefined) : Promise.resolve();
}

/** Page arrivée prérendue (EVO-107) : déjà affichée par le navigateur, ancre comprise, avant le démarrage de l'application. */
const arrivedPrerendered = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-prerendered');

function NavigationEffects() {
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const arriving = useRef(arrivedPrerendered);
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
    // Page prérendue : le navigateur l'a déjà placée (ancre comprise) et le visiteur a pu commencer à la parcourir.
    if (arriving.current) arriving.current = false;
    else if (hash) {
      const started = performance.now();
      const reach = () => {
        const target = document.getElementById(hash.slice(1));
        if (target) target.scrollIntoView();
        else if (performance.now() - started < 2000) frame = window.requestAnimationFrame(reach);
      };
      reach();
    } else window.scrollTo(0, 0);
    const stop = () => window.cancelAnimationFrame(frame);
    // Les pages publiques posent elles-mêmes leur titre, leur description et leurs balises de référencement (EVO-107).
    if (isPublicPath(pathname) || pathname.startsWith('/apprendre/')) return stop;
    // La vérification d'un certificat pose son titre (nom du titulaire et niveau une fois le code vérifié).
    if (pathname === '/certificat' || pathname.startsWith('/certificat/')) return stop;
    const title = pathname.startsWith('/eleve') ? 'Espace élève'
      : pathname.startsWith('/professeur') ? 'Espace professeur'
        : pathname.startsWith('/administration') ? 'Administration'
          : pathname === '/integration' ? 'Intégration'
            : pathname === '/nouveautes' || pathname === '/espace/nouveautes' ? 'Nouveautés' : 'Apprendre l’allemand';
    document.title = `${title} · ${siteName}`;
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
 * l'adresse d'accueil mène à l'espace ; dans l'application installée (EVO-077, EVO-084), à la connexion. Pendant la
 * lecture de la session, un visiteur voit déjà la vitrine (la page prérendue est reprise telle quelle, EVO-107) ; un
 * compte connecté sur l'appareil ne la voit pas : il part vers son espace.
 */
function PublicHome() {
  const { loading, signedIn } = useSignedIn();
  const { search } = useLocation();
  if (isInstalledApp()) return <Navigate to={`/connexion${search}`} replace />;
  if (!isApiMode) return <HomePage />;
  if (loading) return hasLocalSession() ? null : <HomePage />;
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
          {landingPaths.map((path) => <Route key={path} path={path} element={<LandingPage />} />)}
          <Route path="/certificat" element={<CertificatePage />} />
          <Route path="/certificat/:code" element={<CertificatePage />} />
          <Route path="/activer-compte" element={<SetPasswordPage invitation />} />
          <Route path="/reinitialiser" element={<SetPasswordPage />} />
          <Route path="/integration" element={<IntegrationPage />} />
          <Route path="/nouveautes" element={<ReleaseNotesPage />} />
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
