import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Activity, ArrowLeft, ArrowRight, BookOpen, CalendarDays, ChartLine, ChartNoAxesCombined, Dumbbell, Eye, EyeOff, Handshake, HeartHandshake, KeyRound, Layers, LayoutGrid, LibraryBig, LockKeyhole, MailCheck, MessageSquare, NotebookPen, ShieldCheck, UserPlus, UserRound, Users, MonitorSmartphone, Video } from 'lucide-react';
import { useInstall } from '../install/install';
import type { Session } from '@supabase/supabase-js';
import { signInHead } from '../../seo/app-heads';
import { usePageHead } from '../../seo/head';
import { Badge, PageHeading } from '../../components/ui';
import { apiBase, authLinkParams, isApiMode } from '../../app/config';
import { accessRestrictedEvent, checkHealth, fetchProfile, isRestricted, onApiWrite, profileChangedEvent, roleNames, sessionExpiredEvent, storedSession, supabase } from '../../integration/api';
import { rankNames } from '../../integration/admin-rights';
import { forgetOfflineAccount, useOfflineSync, warmOfflineShell } from '../../integration/offline-sync';
import type { Profile } from '../../integration/api';
import { isSignupRequired, legalTextsValidated, oauthFailure, screenPattern, useSignupAvailable } from '../../integration/account';
import { setFeedbackViewer } from '../../integration/feedback';
import { cancelPushDispatch, forgetDevicePush, requestPushDispatch, syncDevicePush } from '../../integration/push';
import { forgetUnlock } from '../../integration/device-lock';
import { DeviceSetupGate, markFreshSignIn, UnlockScreen, useDeviceLock } from '../device/DeviceSetup';
import { entryPath } from '../../app/device';
import { connectRealtime } from '../../integration/realtime';
import { leavePresence, startPresence } from '../../integration/presence';
import { setLiveScope, useLiveSignal } from '../../integration/live';
import { staffWorkspaceLinks } from '../pilot/staff-navigation';
import { withDirectoryLink } from '../directory/directory-navigation';
import { withSchoolLink } from '../school/school-navigation';
import { withClassesLink } from '../classes/classes-navigation';
import { withLiveQuizLink } from '../live-quiz/live-quiz-navigation';
import { withCalendarLink } from '../calendar/calendar-navigation';
import { withGamesLink } from '../games/games-navigation';
import { withTestsLink } from '../testing/testing-navigation';
import { TesterProvider } from '../testing/tester-context';
import { AdsProvider } from '../ads/ads';
import { PageSkeleton, WorkspaceFrame, WorkspaceSkeleton } from '../workspace/WorkspaceFrame';
import { NotificationBell } from '../exchanges/NotificationBell';
import { NotificationToasts } from '../exchanges/NotificationToasts';
import { RealtimeIndicator } from '../workspace/RealtimeIndicator';
import { MinorDeadlineBanner } from '../minors/MinorDeadlineBanner';
import { AccessGate } from '../account/AccessGate';
import { TermsPrompt } from '../account/TermsPrompt';
import { useJourneyOpen } from '../journey/journey-presence';
import { UpdateNotice } from '../update/UpdateNotice';
import { audiencesOf } from '../update/release-notes';
import { GoogleButton, googleSignInAvailable, OrSeparator } from '../account/GoogleButton';
import { SignupCompletionPage } from '../account/SignupCompletion';
import { authErrorText, isStrongPassword, PASSWORD_MIN, PASSWORD_RULE_TEXT, passwordRules } from '../profile/profile-model';
import { followProfileLocale } from '../../i18n/locale';
import { applyPalette } from '../../design/palette';
import { AccessHead, AccessLayout, useInvitationOrigin } from './access-layout';
import './access.css';

// Les quatre premiers liens forment la barre du bas sur mobile (les suivants passent dans « Plus ») : « Mes messages »
// y reste, comme avant l'arrivée de la bibliothèque et du contrat. Exercices et cartes de révision (P2) suivent.
const learnerLinks = [
  { path: '/espace', label: 'Aujourd’hui', icon: LayoutGrid, end: true },
  { path: '/espace/planning', label: 'Mon planning', short: 'Planning', icon: CalendarDays },
  { path: '/espace/bibliotheque', label: 'Bibliothèque', icon: LibraryBig },
  { path: '/espace/messages', label: 'Mes messages', short: 'Messages', icon: MessageSquare },
  { path: '/espace/exercices', label: 'Exercices', icon: Dumbbell },
  { path: '/espace/cartes', label: 'Mes cartes', icon: Layers },
  { path: '/espace/contrat', label: 'Mon contrat', icon: Handshake },
  // EVO-137 : rencontres en visio avec le professeur (sous « Plus » sur mobile).
  { path: '/espace/rencontres', label: 'Mes rencontres', icon: Video },
  { path: '/espace/resultats', label: 'Mes résultats', icon: ChartNoAxesCombined },
  // EVO-130 : statistiques (temps de travail, régularité, réussite, progression), sous « Plus » sur mobile.
  { path: '/espace/statistiques', label: 'Mes statistiques', icon: ChartLine },
  { path: '/espace/mots', label: 'Mon carnet de mots', icon: NotebookPen },
];

// Suiveur (EVO-022) : trois entrées seulement, donc toutes dans la barre du bas, sans « Plus » ; jamais un écran du personnel.
const followerLinks = [
  { path: '/espace', label: 'Suivi', icon: HeartHandshake, end: true },
  { path: '/espace/messages', label: 'Messages', icon: MessageSquare },
  { path: '/espace/profil', label: 'Mon profil', short: 'Profil', icon: UserRound },
];

/** Erreur renvoyée par Supabase dans un lien d'invitation ou de récupération (lien expiré, déjà utilisé…). */
function linkError(): string {
  const code = authLinkParams.get('error_code') ?? authLinkParams.get('error');
  if (!code) return '';
  return code === 'otp_expired' ? 'Ce lien a expiré ou a déjà été utilisé.' : 'Ce lien n’est pas valide.';
}

const LearnerPilot = lazy(() => import('../pilot/LearnerPilot').then((module) => ({ default: module.LearnerPilot })));
const StaffPilot = lazy(() => import('../pilot/StaffPilot').then((module) => ({ default: module.StaffPilot })));
const FollowerPilot = lazy(() => import('../follower/FollowerPilot').then((module) => ({ default: module.FollowerPilot })));
// Signalement d'un écran (EVO-048, lot F7) : « Signaler un problème » du menu du compte.
const StreakCelebrationGate = lazy(() => import('../streak/StreakCelebration').then((module) => ({ default: module.StreakCelebrationGate })));
const ReportDialog = lazy(() => import('../reports/ReportDialog').then((module) => ({ default: module.ReportDialog })));
// « Donner mon avis » (EVO-091) : avis sur LinguaKlar ou une fonctionnalité, depuis le menu du compte.
const FeedbackDialog = lazy(() => import('../feedback/FeedbackDialog').then((module) => ({ default: module.FeedbackDialog })));
// Aide contextuelle (EVO-119) : bulle de temps en temps, choix gardés par compte.
const ContextualHelp = lazy(() => import('../help/ContextualHelp').then((module) => ({ default: module.ContextualHelp })));
// Demandes d'avis facultatives (EVO-127) : première utilisation d'une fonctionnalité, demandes remises à plus tard.
const FeedbackAsk = lazy(() => import('../feedback/FeedbackAsk').then((module) => ({ default: module.FeedbackAsk })));
// Quiz en direct (lot C, EVO-122) : bandeau « Quiz en direct dans votre classe : Rejoindre » de l'élève.
const LiveQuizBanner = lazy(() => import('../live-quiz/JoinPage').then((module) => ({ default: module.LiveQuizBanner })));
// Partie rapide (EVO-141) : invitation d'un élève du même niveau reçue dans l'application.
const MatchInviteBanner = lazy(() => import('../live-quiz/JoinPage').then((module) => ({ default: module.MatchInviteBanner })));

/** Champ de mot de passe avec bouton d'affichage (placé hors du libellé pour garder un nom accessible exact). */
function PasswordField({ label, value, onChange, autoComplete, minLength }: {
  label: string; value: string; onChange: (value: string) => void; autoComplete: string; minLength?: number;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="field acc-password">
      <label htmlFor={id}>{label}</label>
      <div className="acc-password-box">
        <input id={id} required type={visible ? 'text' : 'password'} minLength={minLength} autoComplete={autoComplete} value={value} onChange={(event) => onChange(event.target.value)} />
        <button type="button" className="acc-reveal" onClick={() => setVisible(!visible)} aria-pressed={visible}
          aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') return 'Le service a mis trop de temps à répondre.';
  return error instanceof Error ? error.message : 'Le service est momentanément inaccessible.';
}

function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, activeSession) => {
      // Hors ligne avec un jeton expiré (EVO-067) : la session gardée sur l'appareil ouvre l'espace sur ses données gardées.
      setSession(activeSession ?? (event === 'INITIAL_SESSION' ? storedSession() : null));
      setLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return { session, loading };
}

export function SignInPage() {
  usePageHead(signInHead);
  const navigate = useNavigate();
  const install = useInstall();
  const signupAvailable = useSignupAvailable();
  const [searchParams] = useSearchParams();
  const { session } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recovering, setRecovering] = useState(searchParams.get('recuperation') === '1');
  const expired = searchParams.get('session') === 'expiree';
  const [busy, setBusy] = useState(false);
  // Retour de Google refusé (inscription fermée côté Supabase, annulation…) : expliqué en tête du formulaire (EVO-097).
  const [error, setError] = useState(() => oauthFailure(window.location) ?? '');
  const fromGoogle = searchParams.get('retour') === 'google';

  useEffect(() => {
    if (!session) return;
    // Connexion avec Google : comme après un mot de passe, l'espace proposera de préparer l'appareil.
    if (fromGoogle) markFreshSignIn();
    navigate('/espace', { replace: true });
  }, [session, navigate, fromGoogle]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setError('');
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (authError) setError('Connexion impossible. Vérifiez votre adresse, votre mot de passe et l’activation de votre compte.');
      else {
        // Nouvelle connexion : l'espace proposera de préparer l'appareil (autorisations, empreinte : EVO-078, EVO-079).
        markFreshSignIn();
        navigate('/espace');
      }
    } catch {
      setError('Le service de connexion est momentanément inaccessible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessLayout>
      <section className="acc-form">
        {!isApiMode ? (
          <>
            <AccessHead icon={<LayoutGrid size={22} />} title="Se connecter à LinguaKlar">Explorez les trois espaces avec des comptes fictifs. Vos actions restent dans ce navigateur.</AccessHead>
            <nav className="acc-demo" aria-label="Espaces de démonstration">
              <Link to="/eleve"><span className="acc-demo-icon"><BookOpen size={18} strokeWidth={1.75} /></span><span><strong>Espace élève</strong><small>Planning, séances et résultats</small></span><ArrowRight size={17} /></Link>
              <Link to="/professeur"><span className="acc-demo-icon"><Users size={18} strokeWidth={1.75} /></span><span><strong>Espace professeur</strong><small>Suivi des élèves et corrections</small></span><ArrowRight size={17} /></Link>
              <Link to="/administration"><span className="acc-demo-icon"><ShieldCheck size={18} strokeWidth={1.75} /></span><span><strong>Administration</strong><small>Comptes, catalogue et indicateurs</small></span><ArrowRight size={17} /></Link>
            </nav>
            <Link className="text-link acc-foot" to="/integration">Vérifier l’intégration API</Link>
          </>
        ) : !supabase ? (
          <>
            <AccessHead icon={<LockKeyhole size={22} />} title="Se connecter à LinguaKlar" />
            <p className="inline-message warning" role="status">La configuration Auth de cet environnement est incomplète. Vérifiez-la depuis la page d’intégration.</p>
          </>
        ) : recovering ? (
          <>
            <AccessHead icon={<KeyRound size={22} />} title="Réinitialiser le mot de passe">Indiquez votre adresse : nous vous enverrons un lien pour choisir un nouveau mot de passe.</AccessHead>
            <RecoveryRequest email={email} setEmail={setEmail} back={() => setRecovering(false)} />
          </>
        ) : (
          <>
            <AccessHead icon={<LockKeyhole size={22} />} title="Se connecter à LinguaKlar">{signupAvailable ? 'Connectez-vous avec l’adresse de votre compte.' : 'Connectez-vous avec l’adresse associée à votre invitation.'}</AccessHead>
            {googleSignInAvailable() && (
              <>
                <GoogleButton onError={setError} onStart={() => setError('')} />
                <OrSeparator />
              </>
            )}
            <form className="acc-fields" onSubmit={submit}>
              {expired && <p className="inline-message warning" role="status">Votre session a expiré. Reconnectez-vous pour continuer.</p>}
              <label className="field">Adresse e-mail<input required type="email" autoComplete="email" placeholder="prenom.nom@exemple.fr" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
              <PasswordField label="Mot de passe" autoComplete="current-password" value={password} onChange={setPassword} />
              <button className="text-link acc-forgot" type="button" onClick={() => { setError(''); setRecovering(true); }}>Mot de passe oublié</button>
              {error && <p className="inline-message warning" role="alert">{error}</p>}
              <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>{busy ? 'Connexion en cours…' : 'Se connecter'}</button>
            </form>
            {signupAvailable && (
              <p className="acc-switch">Pas encore de compte ?
                <Link className="text-link" to="/inscription"><UserPlus size={16} aria-hidden="true" />Créer un compte</Link></p>
            )}
            {!install.installed && (
              <p className="acc-switch"><Link className="text-link" to="/application"><MonitorSmartphone size={16} aria-hidden="true" />Installer l’application sur cet appareil</Link></p>
            )}
          </>
        )}
      </section>
    </AccessLayout>
  );
}

function RecoveryRequest({ email, setEmail, back }: { email: string; setEmail: (value: string) => void; back: () => void }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: new URL('/reinitialiser', window.location.origin).href,
      });
      setNotice(error ? 'Impossible de traiter la demande pour le moment.' : 'Si cette adresse correspond à un compte, un e-mail de récupération vous sera envoyé.');
    } catch {
      setNotice('Le service ne répond pas. Réessayez plus tard.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="acc-fields" onSubmit={submit}>
      <label className="field">Adresse e-mail<input type="email" required autoComplete="email" placeholder="prenom.nom@exemple.fr" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      {notice && <p className="acc-notice" role="status"><MailCheck size={18} aria-hidden="true" />{notice}</p>}
      <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>{busy ? 'Envoi en cours…' : 'Demander un lien'}</button>
      <button className="text-link acc-back" type="button" onClick={back}><ArrowLeft size={16} aria-hidden="true" />Revenir à la connexion</button>
    </form>
  );
}

/**
 * Règles du nouveau mot de passe (décision Q13, celles du profil) : longueur, lettres et chiffres, correspondance.
 * La règle « différent du mot de passe actuel » du profil n'a pas lieu d'être ici : il n'y a pas de mot de passe actuel.
 */
function newPasswordRules(password: string, confirmation: string) {
  const [length, mix, , match] = passwordRules(password, confirmation, '');
  return [length, mix, match];
}

/** Message du profil quand le mot de passe ne respecte pas la règle. */
const weakPasswordText = () => authErrorText({ code: 'weak_password' }, 'password');

/** Indications en direct sur le nouveau mot de passe. */
function PasswordHints({ password, confirmation }: { password: string; confirmation: string }) {
  const rules = newPasswordRules(password, confirmation);
  return (
    <ul className="acc-hints" aria-label="Règles du mot de passe">
      {rules.map(({ ok, text }) => <li key={text} className={ok ? 'is-ok' : undefined}><span aria-hidden="true" />{text}<span className="sr-only">{ok ? ' : respecté' : ' : à compléter'}</span></li>)}
    </ul>
  );
}

/** Panneau de présentation d'une invitation d'école (EVO-117). */
function SchoolInvitationPitch({ school, teacher }: { school: string; teacher: boolean }) {
  return (
    <>
      <h2>{teacher ? `« ${school} » vous invite à y enseigner l’allemand.` : `« ${school} » vous invite à apprendre l’allemand.`}</h2>
      {teacher ? (
        <ul>
          <li><Users size={18} strokeWidth={1.75} aria-hidden="true" />Vos élèves et leurs progrès au même endroit</li>
          <li><LibraryBig size={18} strokeWidth={1.75} aria-hidden="true" />Des parcours prêts à suivre, que vous adaptez</li>
          <li><MessageSquare size={18} strokeWidth={1.75} aria-hidden="true" />Les corrections et les messages de vos élèves</li>
        </ul>
      ) : (
        <ul>
          <li><CalendarDays size={18} strokeWidth={1.75} aria-hidden="true" />Un planning adapté à votre rythme</li>
          <li><BookOpen size={18} strokeWidth={1.75} aria-hidden="true" />Des leçons et des exercices corrigés</li>
          <li><MessageSquare size={18} strokeWidth={1.75} aria-hidden="true" />Le suivi de votre professeur et de votre école</li>
        </ul>
      )}
    </>
  );
}

export function SetPasswordPage({ invitation = false }: { invitation?: boolean }) {
  const { session, loading } = useSession();
  const signupAvailable = useSignupAvailable();
  const navigate = useNavigate();
  const [invalidLink] = useState(linkError);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // EVO-117 : invitation d'une école, page à son image (logo et nom « avec LinguaKlar », couleur de l'école).
  const origin = useInvitationOrigin(invitation ? session?.access_token ?? null : null);
  const school = origin?.school ?? null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !session || busy) return;
    if (!isStrongPassword(password)) {
      setError(weakPasswordText());
      return;
    }
    if (password !== confirmation) {
      setError('Les deux mots de passe doivent correspondre.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { error: changeError } = await supabase.auth.updateUser({ password });
      if (changeError) {
        setError(changeError.code === 'weak_password' || changeError.code === 'same_password'
          ? authErrorText(changeError, 'password')
          : 'Impossible d’enregistrer ce mot de passe. Vérifiez les règles du compte et réessayez.');
      }
      else {
        markFreshSignIn();
        navigate('/espace', { replace: true });
      }
    } catch {
      setError('Le service de compte est momentanément inaccessible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccessLayout school={school} pitch={school ? <SchoolInvitationPitch school={school.name} teacher={origin?.role === 'teacher'} /> : undefined}>
      <section className="acc-form">
        <AccessHead icon={<KeyRound size={22} />} title={invitation ? 'Activer mon compte' : 'Choisir un nouveau mot de passe'}>
          {school
            ? `Bienvenue dans « ${school.name} » ! Choisissez le mot de passe qui protégera votre espace : ${PASSWORD_RULE_TEXT}.`
            : invitation ? `Bienvenue ! Choisissez le mot de passe qui protégera votre espace : ${PASSWORD_RULE_TEXT}.` : `Choisissez un nouveau mot de passe : ${PASSWORD_RULE_TEXT}.`}
        </AccessHead>
        {invalidLink && !session ? (
          <div className="acc-fields">
            <p className="inline-message warning" role="alert">{invalidLink}</p>
            {invitation
              ? <p className="muted">Demandez à la personne qui vous a invité de renvoyer l’invitation{signupAvailable ? ', ou refaites une demande d’inscription' : ''}. Si vous aviez déjà choisi un mot de passe, connectez-vous directement.</p>
              : <Link className="btn btn-primary btn-lg btn-block" to="/connexion?recuperation=1">Demander un nouveau lien</Link>}
          </div>
        ) : loading ? (
          <div className="acc-fields" role="status" aria-label="Vérification du lien…">
            <span className="kit-skeleton" style={{ height: 44 }} /><span className="kit-skeleton" style={{ height: 44 }} /><span className="kit-skeleton" style={{ height: 48 }} />
          </div>
        ) : session ? (
          <form className="acc-fields" onSubmit={submit}>
            <PasswordField label="Nouveau mot de passe" minLength={PASSWORD_MIN} autoComplete="new-password" value={password} onChange={setPassword} />
            <PasswordField label="Confirmer le mot de passe" minLength={PASSWORD_MIN} autoComplete="new-password" value={confirmation} onChange={setConfirmation} />
            <PasswordHints password={password} confirmation={confirmation} />
            {error && <p className="inline-message warning" role="alert">{error}</p>}
            <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
          </form>
        ) : (
          <div className="acc-fields">
            <p className="muted">Ouvrez un lien d’invitation ou de récupération valide pour continuer.</p>
            {!invitation && <Link className="btn btn-secondary btn-block" to="/connexion?recuperation=1">Demander un nouveau lien</Link>}
          </div>
        )}
        <Link className="text-link acc-back acc-foot" to="/connexion"><ArrowLeft size={16} aria-hidden="true" />Revenir à la connexion</Link>
      </section>
    </AccessLayout>
  );
}

export function IntegrationPage() {
  const [probe, setProbe] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'degraded' | 'error'; message: string }>({ kind: 'idle', message: 'Lancez une requête de contrôle pour vérifier le relais vers la passerelle.' });
  const { session } = useSession();

  async function verify() {
    setProbe({ kind: 'busy', message: 'Vérification de la passerelle…' });
    try {
      const status = await checkHealth();
      setProbe({ kind: status, message: status === 'ok' ? 'La passerelle API répond au contrat de santé.' : 'La passerelle répond et signale un service dégradé.' });
    } catch (error) {
      setProbe({ kind: 'error', message: errorMessage(error) });
    }
  }

  return (
    <div className="container workspace-body">
      <PageHeading title="Vérifier l’intégration" description="Contrôlez le frontend, la passerelle API et la configuration Auth de cet environnement." />
      <div className="space-grid integration-grid">
        <section className="panel stack">
          <span className="icon-tile"><Activity size={18} strokeWidth={1.75} /></span>
          <h2>Passerelle API</h2>
          <span className="endpoint">GET {apiBase}/health</span>
          <p className="muted" role="status">{probe.message}</p>
          {probe.kind === 'ok' && <Badge tone="green">Disponible</Badge>}
          {(probe.kind === 'degraded' || probe.kind === 'error') && <Badge tone="amber">{probe.kind === 'error' ? 'Contrôle en échec' : 'Service dégradé'}</Badge>}
          <button className="btn btn-primary" type="button" onClick={verify} disabled={probe.kind === 'busy'}>{probe.kind === 'busy' ? 'Vérification…' : 'Tester la connexion'}</button>
        </section>
        <section className="panel stack">
          <span className="icon-tile"><ShieldCheck size={18} strokeWidth={1.75} /></span>
          <h2>Authentification</h2>
          <Badge tone={isApiMode ? 'blue' : 'neutral'}>{isApiMode ? 'Mode API' : 'Mode démonstration'}</Badge>
          <p className="muted">{!isApiMode ? 'Les espaces fictifs sont isolés de l’authentification réelle.' : !supabase ? 'Vérifiez les variables publiques Supabase de ce build.' : session ? 'Une session Supabase est active.' : 'Le client Supabase est configuré. Connectez-vous pour tester la lecture du profil.'}</p>
          <Link className="btn btn-outline" to={session ? '/espace' : '/connexion'}>{session ? 'Vérifier mon profil' : 'Ouvrir la connexion'}</Link>
        </section>
      </div>
    </div>
  );
}

export function ConnectedPage() {
  const { session, loading } = useSession();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [failure, setFailure] = useState('');
  /** Session reconnue (Google) sans compte LinguaKlar : l'inscription reste à terminer (EVO-097). */
  const [signupNeeded, setSignupNeeded] = useState(false);
  const [retry, setRetry] = useState(0);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  /** Écran signalé (modèle de route, sans identifiant) pendant que le formulaire de signalement est ouvert. */
  const [reporting, setReporting] = useState<string | null>(null);
  /** Écran affiché à l'ouverture de « Donner mon avis ». */
  const [giving, setGiving] = useState<string | null>(null);
  // Jeton stable pour un même compte : le renouvellement du jeton par Supabase (environ toutes les heures) ne recharge ni
  // le profil ni l'espace, et un exercice en cours n'est jamais perdu. Chaque appel envoie le jeton valide du moment
  // (`currentToken`, dans requestApi).
  const [stable, setStable] = useState<{ userId: string; token: string } | null>(null);
  const userId = session?.user.id ?? null;
  const profileId = profile?.id ?? null;
  if ((stable?.userId ?? null) !== userId) setStable(session ? { userId: session.user.id, token: session.access_token } : null);
  const token = stable && stable.userId === userId ? stable.token : session?.access_token;
  // Mémoire des lectures (EVO-065) : celle du compte connecté, reprise de l'onglet ; une autre session repart de zéro.
  // Posée pendant le rendu, avant que les écrans du compte ne lisent.
  if (session) setLiveScope(session.user.id);
  else if (!loading) setLiveScope(null);

  useEffect(() => {
    let active = true;
    setProfile(null);
    setFailure('');
    setSignupNeeded(false);
    if (token) fetchProfile(token)
      .then((value) => { if (active) setProfile(value); })
      .catch((error: unknown) => {
        if (!active) return;
        if (isSignupRequired(error)) setSignupNeeded(true);
        else setFailure(errorMessage(error));
      });
    return () => { active = false; };
  }, [token, retry]);

  // Notifications push (EVO-063, EVO-078) : à l'ouverture de l'espace, l'appareil est abonné pour ce compte dès que
  // l'autorisation du navigateur est donnée (une fois par compte) ; après chaque action qui écrit, l'envoi immédiat des
  // notifications qui en découlent est demandé au Suivi.
  const syncedPush = useRef<string | null>(null);
  useEffect(() => {
    if (!token || !profile || syncedPush.current === profile.id) return;
    syncedPush.current = profile.id;
    void syncDevicePush(token, profile.id);
  }, [token, profile]);
  useEffect(() => {
    if (!profileId) return undefined;
    onApiWrite(requestPushDispatch);
    return () => { onApiWrite(null); cancelPushDispatch(); };
  }, [profileId]);

  // Déverrouillage par empreinte (EVO-079) : verrou dû dès le premier affichage de l'espace (profil lu) si LinguaKlar n'a
  // pas servi depuis 30 minutes.
  const lock = useDeviceLock(profileId);
  // Accueil plein écran affiché (élève ou professeur) : « Préparer cet appareil » attend sa fermeture.
  const journeyOpen = useJourneyOpen();
  // Mise à jour annoncée (EVO-125) : « Préparer cet appareil » attend que sa fenêtre soit refermée.
  const [updateOpen, setUpdateOpen] = useState(false);

  // Couleur de l'école (EVO-098) : remplace le vert de LinguaKlar dans l'espace d'un membre actif ; les pages publiques
  // reprennent le vert en quittant l'espace (le souvenir du navigateur reste pour le prochain chargement).
  const schoolColor = profile?.school?.status === 'active' ? profile.school.color : null;
  useEffect(() => {
    if (profileId) applyPalette(schoolColor);
    return () => applyPalette(null, false);
  }, [profileId, schoolColor]);

  // Langue de l'interface (EVO-070) : celle du profil l'emporte sur celle de ce navigateur (la page se recharge alors).
  const nativeLanguage = profile?.nativeLanguage;
  useEffect(() => { followProfileLocale(nativeLanguage); }, [nativeLanguage]);

  // Temps réel (EVO-065) : un canal par compte, ouvert avec l'espace et fermé à la déconnexion.
  useEffect(() => (profileId ? connectRealtime(profileId) : undefined), [profileId]);
  const tokenRef = useRef(token);
  tokenRef.current = token;
  // « En ligne » (EVO-081) : battement tant que l'espace est ouvert (compte ouvert seulement : un compte restreint n'a
  // pas de contacts), contacts en ligne relus au signal.
  const presenceId = profile && !isRestricted(profile) ? profile.id : null;
  useEffect(() => (presenceId ? startPresence(() => tokenRef.current ?? null) : undefined), [presenceId]);

  // Hors ligne (EVO-067) : les écritures gardées partent au retour d'Internet ; l'application entière est mise en cache
  // une fois l'espace ouvert, pour se rouvrir sans réseau.
  useOfflineSync(token);
  useEffect(() => { if (profileId) warmOfflineShell(); }, [profileId]);

  // Une session refusée par l'API (expirée ou révoquée) ferme l'espace et renvoie vers la connexion.
  useEffect(() => {
    function expire() {
      setLiveScope(null);
      void forgetOfflineAccount(tokenRef.current);
      void supabase?.auth.signOut({ scope: 'local' }).finally(() => navigate('/connexion?session=expiree', { replace: true }));
    }
    window.addEventListener(sessionExpiredEvent, expire);
    return () => window.removeEventListener(sessionExpiredEvent, expire);
  }, [navigate]);

  // Compte devenu restreint pendant la session (suppression programmée par l'administration, autre onglet…) : la passerelle
  // répond 403 ACCOUNT_RESTRICTED ; le profil est relu et la garde d'accès remplace l'espace par la page d'état.
  const rereading = useRef(false);
  useEffect(() => {
    if (!token) return;
    function reread() {
      if (rereading.current || !token) return;
      rereading.current = true;
      // Profil identique : rien ne change (un signal relit souvent le même profil).
      fetchProfile(token).then((next) => setProfile((previous) => (previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next)),
        () => undefined).finally(() => { rereading.current = false; });
    }
    window.addEventListener(accessRestrictedEvent, reread);
    window.addEventListener(profileChangedEvent, reread);
    return () => {
      window.removeEventListener(accessRestrictedEvent, reread);
      window.removeEventListener(profileChangedEvent, reread);
    };
  }, [token]);
  // EVO-080 : profil, rôle, droits, rattachement ou langue changés ailleurs (administration, autre appareil) : relu en direct.
  useLiveSignal(['accounts', 'assignments', 'learner'], () => window.dispatchEvent(new Event(profileChangedEvent)),
    { learner: profileId, enabled: Boolean(profileId), minGapMs: 2000 });

  async function signOut() {
    if (!supabase || signOutBusy) return;
    setSignOutBusy(true);
    setSignOutError('');
    try {
      // L'appareil ne reçoit plus les notifications du compte (3 s au plus, sans bloquer la déconnexion) ; déconnexion
      // volontaire : plus de déverrouillage par empreinte (la prochaine connexion le proposera de nouveau).
      cancelPushDispatch();
      await leavePresence();
      if (token) await forgetDevicePush(token);
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) setSignOutError('La déconnexion a échoué. Réessayez.');
      else {
        setLiveScope(null);
        forgetUnlock();
        applyPalette(null);
        // Les lectures gardées du compte quittent l'appareil ; ses écritures en attente partiront à sa prochaine connexion.
        await forgetOfflineAccount(token);
        // Dans l'application installée, pas de vitrine (EVO-077, EVO-084) : la connexion.
        navigate(entryPath(), { replace: true });
      }
    } catch {
      setSignOutError('La déconnexion a échoué. Réessayez.');
    } finally {
      setSignOutBusy(false);
    }
  }

  if (profile && token) {
    setFeedbackViewer(profile.role, profile.id);
    // Textes juridiques à accepter (§7.6) : avant tout écran du compte. Tant que la fenêtre d'acceptation est due, l'espace
    // n'est pas monté derrière elle : un accueil plein écran (fenêtre modale lui aussi, ouvert après elle une fois ses
    // données lues) la recouvrirait et la laisserait hors d'atteinte jusqu'à la fin de l'accueil.
    const termsDue = Boolean(profile.termsPending) && legalTextsValidated();
    // Trois embranchements : élève, suiveur (jamais StaffPilot ni ses liens), personnel. « Tests » (EVO-058) ferme la
    // liste pour un testeur ou l'administration, après les quatre liens de la barre du bas.
    // EVO-153 : « Mon calendrier » (élève) et « Calendrier » (professeur), avant les rencontres.
    const links = withTestsLink(withCalendarLink(withLiveQuizLink(withClassesLink(withSchoolLink(profile.role === 'learner'
      // EVO-137 : « Mes rencontres » pour l'élève accompagné seulement (les rencontres se font avec son professeur référent).
      ? withGamesLink(withDirectoryLink(learnerLinks.filter((link) => link.path !== '/espace/rencontres' || profile.teacherId), profile), profile)
      : profile.role === 'follower' ? followerLinks
      : staffWorkspaceLinks(profile).map((link) => ({ ...link, end: link.path === '/espace' })), profile), profile), profile), profile), profile);
    // Logo de l'école (EVO-098), pour un membre actif seulement.
    const school = profile.school?.status === 'active' ? profile.school : null;
    // « Signalements » est une entrée de la navigation pour qui traite la file ; les autres retrouvent les leurs par le menu.
    const reportsInNavigation = links.some((link) => link.path === '/espace/signalements');
    return (
      <>
      <AccessGate profile={profile} token={token} onSignOut={signOut} signingOut={signOutBusy} onProfileChange={setProfile}>
        <TesterProvider tester={profile.tester} testAccount={profile.testAccount}>
        <AdsProvider ads={profile.ads}>
        <WorkspaceFrame links={links} title={profile.role === 'admin' && profile.adminRank ? rankNames[profile.adminRank] : roleNames[profile.role]} name={profile.displayName}
          onSignOut={signOut} signingOut={signOutBusy} photoUrl={profile.photoUrl} profileHref="/espace/profil"
          onReportProblem={() => setReporting(screenPattern(window.location.pathname))}
          reportsHref={reportsInNavigation ? undefined : '/espace/signalements'}
          onGiveFeedback={() => setGiving(window.location.pathname)} feedbackHref="/espace/mes-retours"
          schoolLogo={school?.logoUrl ? { url: school.logoUrl, name: school.name } : null}
          bell={<NotificationBell key={profile.id} token={token} role={profile.role} />}>
          {signOutError && <p className="inline-message warning" role="alert">{signOutError}</p>}
          <RealtimeIndicator />
          {/* Élève de moins de 15 ans sans suiveur accepté (EVO-102) : échéance et invitation, sans rien bloquer. */}
          {profile.role === 'learner' && !termsDue && <MinorDeadlineBanner token={token} minor={profile.minor} />}
          {/* Quiz en direct dans une classe ou l'école de l'élève (lot C, EVO-122) : rejoindre en un geste. */}
          {profile.role === 'learner' && !termsDue && <Suspense fallback={null}><LiveQuizBanner token={token} /></Suspense>}
          {profile.role === 'learner' && !termsDue && <Suspense fallback={null}><MatchInviteBanner token={token} /></Suspense>}
          {/* Palier de série atteint (EVO-066) : confettis et félicitations à l'ouverture de l'espace de l'élève. */}
          {profile.role === 'learner' && (
            <Suspense fallback={null}>
              <StreakCelebrationGate token={token} paused={termsDue} />
            </Suspense>
          )}
          {/* Un professeur pas encore accueilli ne voit pas l'espace avant l'accueil : la toile nuit le recouvre pendant le chargement. */}
          <Suspense fallback={profile.role === 'teacher' && profile.teacherProfile && !profile.teacherProfile.onboardedAt
            ? createPortal(<div className="acc-journey-boot" role="status" aria-label="Préparation de votre accueil…" />, document.body)
            : <PageSkeleton label="Chargement de votre espace…" />}>
            {termsDue ? <PageSkeleton />
              : profile.role === 'learner'
                ? <LearnerPilot key={profile.id} token={token} name={profile.displayName} profile={profile} onProfileChange={setProfile} />
                : profile.role === 'follower'
                  ? <FollowerPilot key={profile.id} token={token} profile={profile} onProfileChange={setProfile} />
                  : <StaffPilot key={profile.id} profile={profile} token={token} onProfileChange={setProfile} />}
          </Suspense>
        </WorkspaceFrame>
        {/* Vignettes de notification (EVO-146) : ce qui arrive pendant qu’on est connecté. Hors du contenu de l’espace
            (remonté à chaque section) : une vignette reste à l’écran quand on change de section. */}
        <NotificationToasts key={profile.id} token={token} role={profile.role} paused={termsDue || lock.locked || journeyOpen} />
        </AdsProvider>
        </TesterProvider>
        {/* Une seule fenêtre d'office à la fois, par priorité : verrou, textes à accepter, accueil plein écran, appareil. */}
        {!lock.locked && (
          <TermsPrompt key={profile.id} profile={profile} token={token} onAccepted={() => setProfile({ ...profile, termsPending: false })}
            onSignOut={signOut} signingOut={signOutBusy} />
        )}
        <UpdateNotice paused={lock.locked || termsDue || journeyOpen} onOpenChange={setUpdateOpen} audiences={audiencesOf(profile)} />
        <DeviceSetupGate key={`device-${profile.id}`} token={token} profile={profile}
          paused={lock.locked || termsDue || journeyOpen || updateOpen} />
        {/* Aide contextuelle (EVO-119) et demandes d'avis facultatives (EVO-127) : une bulle à la fois, aux moments calmes. */}
        {!lock.locked && !termsDue && !journeyOpen && !updateOpen && !isRestricted(profile) && (
          <Suspense fallback={null}>
            <ContextualHelp key={`help-${profile.id}`} token={token} profile={profile} />
            <FeedbackAsk key={`ask-${profile.id}`} token={token} profile={profile} />
          </Suspense>
        )}
        {reporting && (
          <Suspense fallback={null}>
            <ReportDialog token={token} target={{ kind: 'screen', screen: reporting }} onClose={() => setReporting(null)} />
          </Suspense>
        )}
        {giving && (
          <Suspense fallback={null}>
            <FeedbackDialog token={token} role={profile.role} screen={giving} onClose={() => setGiving(null)}
              onReportProblem={() => setReporting(screenPattern(giving))} />
          </Suspense>
        )}
      </AccessGate>
      {lock.locked && <UnlockScreen profile={profile} onUnlocked={lock.unlock} onPassword={signOut} signingOut={signOutBusy} />}
      </>
    );
  }

  // Première connexion avec Google (EVO-097) : profil, langue, 15 ans ou plus et textes, puis le profil est relu.
  if (session && token && signupNeeded) {
    const metadata = session.user.user_metadata as Record<string, unknown> | undefined;
    const suggested = [metadata?.full_name, metadata?.name].find((value): value is string => typeof value === 'string' && value.trim() !== '');
    return (
      <SignupCompletionPage token={token} email={session.user.email ?? ''} suggestedName={suggested?.trim() ?? ''}
        onDone={() => setRetry((value) => value + 1)} onSignOut={signOut} signingOut={signOutBusy} />
    );
  }

  // Pas de page intermédiaire : pendant la lecture de la session et du profil, l'espace se dessine en blocs de chargement.
  if (loading || (session && !failure)) return <WorkspaceSkeleton />;

  return (
    <div className="container workspace-body">
      <PageHeading title="Mon espace"
        action={session && <button className="btn btn-outline" type="button" onClick={signOut} disabled={signOutBusy}>Se déconnecter</button>} />
      {signOutError && <p className="inline-message warning" role="alert">{signOutError}</p>}
      <section className="panel connected-panel stack">
        {!session ? (
          <><h2>Ouvrir une session</h2><p className="muted">Connectez-vous pour retrouver votre espace LinguaKlar.</p><Link className="btn btn-primary" to="/connexion">Se connecter</Link></>
        ) : (
          <><p className="inline-message warning" role="alert">{failure}</p><button className="btn btn-outline" type="button" onClick={() => setRetry((value) => value + 1)}>Réessayer</button></>
        )}
      </section>
    </div>
  );
}
