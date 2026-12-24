import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { Bell, Check, Fingerprint, Images, LockKeyhole, Mic, Volume2 } from 'lucide-react';
import { Avatar, Drawer, useToast } from '../../design/kit';
import { LogoMark } from '../../components/Logo';
import { isMockMode } from '../../integration/api';
import type { Profile } from '../../integration/api';
import { askNotificationPermission, notificationPermission, type NotificationPermissionState } from '../../integration/push';
import {
  biometricAvailable, enrollUnlock, forgetUnlock, lockDue, noteActivity, unlockEnrollment, unlockErrorText, verifyUnlock,
} from '../../integration/device-lock';
import { askMicrophone, microphoneState, playTestSound, type MicrophoneState } from './permissions';
import './device.css';

const freshSignInKey = 'linguacap.just-signed-in';
const laterKey = 'linguacap.device-setup-later';
const laterMs = 7 * 24 * 60 * 60 * 1000;

/** Connexion par mot de passe réussie : l'espace proposera de préparer l'appareil (autorisations, empreinte). */
export function markFreshSignIn() {
  try { window.sessionStorage.setItem(freshSignInKey, '1'); } catch { /* pas de proposition */ }
  noteActivity(true);
}

/** Connexion qui vient d'aboutir : lue sans être retirée (retirée par `forgetFreshSignIn` une fois la décision prise). */
function freshSignIn(): boolean {
  try {
    return window.sessionStorage.getItem(freshSignInKey) === '1';
  } catch {
    return false;
  }
}

function forgetFreshSignIn() {
  try { window.sessionStorage.removeItem(freshSignInKey); } catch { /* rien à retirer */ }
}

function laterUntil(userId: string): number {
  try {
    const value = JSON.parse(window.localStorage.getItem(laterKey) ?? '{}') as Record<string, unknown>;
    return typeof value[userId] === 'number' ? value[userId] as number : 0;
  } catch {
    return 0;
  }
}

function postpone(userId: string) {
  try {
    const value = JSON.parse(window.localStorage.getItem(laterKey) ?? '{}') as Record<string, number>;
    window.localStorage.setItem(laterKey, JSON.stringify({ ...value, [userId]: Date.now() + laterMs }));
  } catch { /* la proposition reviendra à la prochaine ouverture */ }
}

/** Le micro sert aux élèves (prononciation, enregistrements) et aux professeurs (corrections orales). */
function usesMicrophone(role: Profile['role']) {
  return role === 'learner' || role === 'teacher';
}

// --- Liste des autorisations -------------------------------------------------------------------------------------------

function Row({ icon, title, text, action, note }: { icon: ReactNode; title: string; text: string; action: ReactNode; note?: ReactNode }) {
  return (
    <li className="dv-row">
      <span className="dv-icon" aria-hidden="true">{icon}</span>
      <span className="dv-text"><strong>{title}</strong><small>{text}</small>{note && <span className="dv-note">{note}</span>}</span>
      <span className="dv-action">{action}</span>
    </li>
  );
}

function Granted({ children }: { children: ReactNode }) {
  return <span className="dv-state"><Check size={16} aria-hidden="true" />{children}</span>;
}

const notificationNotes: Partial<Record<NotificationPermissionState, ReactNode>> = {
  denied: 'Bloquées : autorisez les notifications de LinguaKlar dans les réglages du site (icône à gauche de l’adresse) ou du téléphone (Réglages › Applications › LinguaKlar › Notifications), puis revenez ici.',
  unsupported: 'Ce navigateur ne sait pas afficher de notifications : sur Android, ouvrez LinguaKlar dans Chrome ou l’application installée.',
  install: <>Sur iPhone et iPad, ajoutez d’abord LinguaKlar à l’écran d’accueil (<Link to="/application">comment faire</Link>), puis ouvrez-le depuis son icône.</>,
};

/**
 * Autorisations de cet appareil (EVO-078) et déverrouillage par empreinte (EVO-079) : notifications, micro, empreinte,
 * son, photos. Chaque ligne demande l'autorisation au toucher (fenêtre du système) et montre son état.
 */
export function DevicePermissionList({ token, profile, showUnavailable = false }: {
  token: string; profile: Profile;
  /** Profil : montrer aussi l'empreinte quand l'appareil ne la permet pas. */
  showUnavailable?: boolean;
}) {
  const toast = useToast();
  const [notifications, setNotifications] = useState<NotificationPermissionState>(() => notificationPermission());
  const [microphone, setMicrophone] = useState<MicrophoneState | null>(null);
  const [biometric, setBiometric] = useState<boolean | null>(null);
  const [enrolled, setEnrolled] = useState(() => Boolean(unlockEnrollment(profile.id)));
  const [busy, setBusy] = useState<string | null>(null);
  const microphoneUsed = usesMicrophone(profile.role);

  useEffect(() => {
    let active = true;
    if (microphoneUsed) void microphoneState().then((state) => { if (active) setMicrophone(state); });
    void biometricAvailable().then((available) => { if (active) setBiometric(available); });
    return () => { active = false; };
  }, [microphoneUsed]);

  async function run(name: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(name);
    try { await work(); } finally { setBusy(null); }
  }

  const allowNotifications = () => run('notifications', async () => {
    try {
      const state = await askNotificationPermission(token, profile.id);
      setNotifications(state);
      if (state === 'granted') toast('Notifications activées sur cet appareil.');
      else if (state === 'denied') toast('Notifications refusées : vous pouvez les autoriser dans les réglages.', 'warning');
    } catch {
      setNotifications(notificationPermission());
      toast('L’appareil n’a pas pu être enregistré. Réessayez dans un instant.', 'warning');
    }
  });

  const allowMicrophone = () => run('microphone', async () => {
    const state = await askMicrophone();
    setMicrophone(state);
    if (state === 'granted') toast('Micro autorisé.');
    else if (state === 'denied') toast('Micro refusé : vous pouvez l’autoriser dans les réglages.', 'warning');
  });

  const toggleBiometric = () => run('biometric', async () => {
    if (enrolled) {
      forgetUnlock();
      setEnrolled(false);
      toast('Déverrouillage par empreinte désactivé sur cet appareil.');
      return;
    }
    try {
      await enrollUnlock(profile.id, profile.displayName);
      setEnrolled(true);
      toast('Empreinte activée : elle rouvrira LinguaKlar après 30 minutes sans utilisation.');
    } catch (error) {
      toast(unlockErrorText(error), 'warning');
    }
  });

  const testSound = () => run('sound', async () => {
    if (!(await playTestSound())) toast('Le son n’a pas pu être joué sur cet appareil.', 'warning');
  });

  return (
    <ul className="dv-list">
      <Row icon={<Bell size={18} />} title="Notifications"
        text="Messages, avis et rappels sur l’appareil, même quand LinguaKlar est fermé."
        note={notificationNotes[notifications]}
        action={notifications === 'granted' ? <Granted>Autorisées</Granted>
          : notifications === 'default'
            ? <button type="button" className="btn btn-primary btn-sm" onClick={allowNotifications} disabled={busy !== null}>Autoriser</button>
            : <span className="dv-state is-off">{notifications === 'denied' ? 'Bloquées' : 'Indisponibles'}</span>} />
      {microphoneUsed && (
        <Row icon={<Mic size={18} />} title="Micro"
          text={profile.role === 'learner' ? 'Exercices de prononciation et enregistrements oraux.' : 'Écoute et corrections orales.'}
          note={microphone === 'denied' ? 'Refusé : autorisez le micro dans les réglages du site ou du téléphone.' : microphone === 'unsupported' ? 'Aucun micro utilisable sur cet appareil.' : undefined}
          action={microphone === null ? null : microphone === 'granted' ? <Granted>Autorisé</Granted>
            : microphone === 'prompt'
              ? <button type="button" className="btn btn-outline btn-sm" onClick={allowMicrophone} disabled={busy !== null}>Autoriser</button>
              : <span className="dv-state is-off">{microphone === 'denied' ? 'Refusé' : 'Indisponible'}</span>} />
      )}
      {(biometric || (showUnavailable && biometric === false)) && (
        <Row icon={<Fingerprint size={18} />} title="Empreinte digitale"
          text="Rouvrir LinguaKlar avec votre empreinte (ou votre visage) quand vous revenez après 30 minutes, sans mot de passe."
          note={biometric === false ? 'Cet appareil ou ce navigateur ne propose pas de déverrouillage par empreinte.' : undefined}
          action={biometric === false ? <span className="dv-state is-off">Indisponible</span>
            : enrolled
              ? <span className="dv-pair"><Granted>Activée</Granted>
                  {showUnavailable && <button type="button" className="btn btn-ghost btn-sm" onClick={toggleBiometric} disabled={busy !== null}>Désactiver</button>}</span>
              : <button type="button" className="btn btn-outline btn-sm" onClick={toggleBiometric} disabled={busy !== null}>Activer</button>} />
      )}
      <Row icon={<Volume2 size={18} />} title="Son" text="Voix des leçons et sons des exercices : rien à autoriser, vérifiez seulement le volume."
        action={<button type="button" className="btn btn-ghost btn-sm" onClick={testSound} disabled={busy !== null}>Tester</button>} />
      <Row icon={<Images size={18} />} title="Photos et fichiers"
        text="Choisis au moment de l’envoi (photo de profil, documents) : le téléphone vous les demande à ce moment-là."
        action={<span className="dv-state is-neutral">Au besoin</span>} />
    </ul>
  );
}

// --- Feuille « Préparer cet appareil » ---------------------------------------------------------------------------------

/**
 * Proposée sur la page d'accueil de l'espace : après chaque connexion par mot de passe (autorisations encore à demander
 * ou empreinte pas activée), puis, hors démonstration, tous les 7 jours tant que les notifications n'ont été ni
 * autorisées ni refusées. Jamais pendant le verrou, les conditions d'utilisation ou un accueil plein écran (`paused`), ni
 * sur un écran de travail. Déjà ouverte quand l'un d'eux arrive, elle se retire et revient ensuite sur la page d'accueil :
 * un accueil plein écran ouvert après elle la recouvrirait, hors d'atteinte jusqu'à sa fermeture.
 */
export function DeviceSetupGate({ token, profile, paused }: { token: string; profile: Profile; paused: boolean }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const home = pathname === '/espace' || pathname === '/espace/';

  useEffect(() => {
    if (paused || open || !home) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        const permission = notificationPermission();
        // Lue sans être retirée : si l'accueil se met en pause pendant les vérifications (conditions, accueil plein
        // écran), la proposition revient ensuite au lieu d'être perdue pour cette connexion.
        const fresh = freshSignIn();
        let wanted = false;
        if (fresh) {
          const microphone = usesMicrophone(profile.role) ? await microphoneState() : 'granted';
          const biometric = (await biometricAvailable()) && !unlockEnrollment(profile.id);
          wanted = permission === 'default' || microphone === 'prompt' || biometric;
        } else {
          wanted = !isMockMode && permission === 'default' && laterUntil(profile.id) < Date.now();
        }
        if (!active) return;
        if (fresh) forgetFreshSignIn();
        if (wanted) setOpen(true);
      })();
    }, 1200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [paused, open, home, profile.id, profile.role]);

  if (!open || paused || !home) return null;
  const close = () => { postpone(profile.id); setOpen(false); };
  return (
    <Drawer title="Préparer cet appareil" onClose={close}
      description="Autorisez LinguaKlar à vous prévenir et à vous écouter. Tout se change ensuite dans « Mon profil › Préférences »."
      footer={<button type="button" className="btn btn-primary btn-block" onClick={close}>Terminé</button>}>
      <DevicePermissionList token={token} profile={profile} />
    </Drawer>
  );
}

// --- Verrou par empreinte (EVO-079) ------------------------------------------------------------------------------------

/**
 * Verrou de l'espace : dû au premier affichage si LinguaKlar n'a pas servi depuis 30 minutes (application fermée), au
 * retour sur l'onglet ou l'application, et pendant l'utilisation après 30 minutes sans geste (une vidéo ou un son en
 * cours compte comme une utilisation). Rien sans déverrouillage activé pour ce compte sur cet appareil.
 */
export function useDeviceLock(userId: string | null) {
  // Compte connu (profil lu) : le verrou est calculé pendant le rendu, avant le premier affichage de l'espace.
  const [state, setState] = useState(() => ({ userId, locked: userId ? lockDue(userId) : false }));
  if (state.userId !== userId) setState({ userId, locked: userId ? lockDue(userId) : false });
  const locked = state.userId === userId ? state.locked : Boolean(userId && lockDue(userId));
  const setLocked = useCallback((value: boolean) => setState((current) => ({ ...current, locked: value })), []);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  useEffect(() => {
    if (!userId) return undefined;
    if (!lockedRef.current) noteActivity(true);
    function touch() {
      if (!lockedRef.current) noteActivity();
    }
    function check() {
      if (document.visibilityState !== 'visible' || lockedRef.current || !userId) return;
      const playing = Array.from(document.querySelectorAll('video, audio')).some((media) => !(media as HTMLMediaElement).paused);
      if (playing) {
        noteActivity();
        return;
      }
      if (lockDue(userId)) setLocked(true);
    }
    function visibility() {
      if (document.visibilityState === 'hidden') {
        if (!lockedRef.current) noteActivity(true);
      } else {
        check();
      }
    }
    const events = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, touch, { passive: true, capture: true });
    document.addEventListener('scroll', touch, { passive: true, capture: true });
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pageshow', check);
    window.addEventListener('focus', check);
    const timer = window.setInterval(check, 30_000);
    return () => {
      for (const name of events) window.removeEventListener(name, touch, { capture: true });
      document.removeEventListener('scroll', touch, { capture: true });
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('focus', check);
      window.clearInterval(timer);
    };
  }, [userId, setLocked]);

  const unlock = useCallback(() => {
    noteActivity(true);
    setLocked(false);
  }, [setLocked]);
  return { locked, unlock };
}

/**
 * Écran de verrouillage : l'espace reste chargé dessous (exercice en cours gardé) mais inerte et caché. L'empreinte est
 * demandée aussitôt quand l'appareil le permet sans geste ; sinon au toucher. « Utiliser mon mot de passe » déconnecte.
 */
export function UnlockScreen({ profile, onUnlocked, onPassword, signingOut }: {
  profile: Pick<Profile, 'id' | 'displayName' | 'photoUrl'>; onUnlocked: () => void; onPassword: () => void; signingOut: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tried = useRef(false);
  const firstName = profile.displayName.trim().split(/\s+/)[0] ?? '';

  const unlock = useCallback(async (automatic: boolean) => {
    setBusy(true);
    if (!automatic) setError('');
    try {
      if (await verifyUnlock(profile.id)) onUnlocked();
      else if (!automatic) setError('Empreinte non reconnue. Réessayez ou utilisez votre mot de passe.');
    } catch (failure) {
      if (!automatic) setError(unlockErrorText(failure));
    } finally {
      setBusy(false);
    }
  }, [profile.id, onUnlocked]);

  useEffect(() => {
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    root?.setAttribute('aria-hidden', 'true');
    return () => {
      root?.removeAttribute('inert');
      root?.removeAttribute('aria-hidden');
    };
  }, []);

  useEffect(() => {
    if (tried.current || !document.hasFocus()) return;
    tried.current = true;
    void unlock(true);
  }, [unlock]);

  return createPortal(
    <div className="dv-lock" role="dialog" aria-modal="true" aria-labelledby="dv-lock-title">
      <div className="dv-lock-inner">
        <LogoMark size={40} />
        <Avatar name={profile.displayName} src={profile.photoUrl ?? undefined} size={72} />
        <h1 id="dv-lock-title">{firstName ? `Bonjour ${firstName}` : 'Bon retour'}</h1>
        <p><LockKeyhole size={16} aria-hidden="true" /> LinguaKlar s’est verrouillé après 30 minutes sans utilisation.</p>
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void unlock(false)} disabled={busy || signingOut}>
          <Fingerprint size={20} aria-hidden="true" /> {busy ? 'Vérification…' : 'Déverrouiller avec l’empreinte'}
        </button>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <button type="button" className="btn btn-ghost btn-block" onClick={onPassword} disabled={signingOut}>
          {signingOut ? 'Déconnexion…' : 'Utiliser mon mot de passe'}
        </button>
      </div>
    </div>,
    document.body,
  );
}
