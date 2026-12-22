import { useSyncExternalStore } from 'react';

/**
 * Installation de LinguaKlar comme application (site installable) :
 * - Android, et Chrome ou Edge sur ordinateur (Windows, Mac, Linux, ChromeOS) : le navigateur envoie
 *   `beforeinstallprompt`. L'événement est gardé dès le démarrage (`captureInstallPrompt`, appelé par main.tsx avant le
 *   rendu) pour proposer un bouton « Installer » qui ouvre la fenêtre d'installation du système. Chrome crée alors une
 *   vraie application (Android : icône, plein écran ; ordinateur : sa propre fenêtre, menu Démarrer, Dock).
 * - iPhone et iPad : aucune invite programmable. L'élève passe par « Partager › Sur l'écran d'accueil » ; le guide
 *   l'explique pas à pas.
 * - Safari sur Mac (macOS Sonoma et Safari 17 ou plus) : aucune invite non plus, « Fichier › Ajouter au Dock » (EVO-115).
 * - Firefox sur ordinateur : aucune installation possible ; le guide le dit et renvoie vers Chrome, Edge ou Safari.
 * - Déjà installée : l'application ouverte depuis l'écran d'accueil est en mode `standalone`, et rien n'est proposé.
 */

export type InstallDevice = 'android' | 'ios' | 'desktop';
export type IosBrowser = 'safari' | 'chrome' | 'firefox' | 'edge' | 'other';
/** Navigateur d'ordinateur, pour le guide (EVO-115). Brave et Vivaldi se présentent comme Chrome et installent pareil. */
export type DesktopBrowser = 'chrome' | 'edge' | 'safari' | 'firefox' | 'other';
export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let promptEvent: InstallPromptEvent | null = null;
let installedNow = false;
let version = 0;
const listeners = new Set<() => void>();
const notify = () => { version += 1; listeners.forEach((listener) => listener()); };
let captured = false;

/** À appeler une fois, avant le rendu : l'invite d'installation peut arriver avant que l'interface soit prête. */
export function captureInstallPrompt() {
  if (captured || typeof window === 'undefined') return;
  captured = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    // Pas de mini-bandeau du navigateur : LinguaKlar propose l'installation au bon endroit, une seule fois.
    event.preventDefault();
    promptEvent = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    installedNow = true;
    notify();
  });
}

export function installDevice(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): InstallDevice {
  const agent = nav.userAgent;
  if (/android/i.test(agent)) return 'android';
  // iPadOS se présente comme un Mac : l'écran tactile le trahit.
  if (/iphone|ipad|ipod/i.test(agent) || (/macintosh/i.test(agent) && nav.maxTouchPoints > 1)) return 'ios';
  return 'desktop';
}

export function iosBrowser(agent = navigator.userAgent): IosBrowser {
  if (/CriOS/i.test(agent)) return 'chrome';
  if (/FxiOS/i.test(agent)) return 'firefox';
  if (/EdgiOS/i.test(agent)) return 'edge';
  return /Safari/i.test(agent) ? 'safari' : 'other';
}

/** Navigateur d'un ordinateur : Firefox, Edge et Chrome (et ses semblables), Safari sur Mac ; autre sinon (Opera…). */
export function desktopBrowser(agent = navigator.userAgent): DesktopBrowser {
  if (/Firefox\//i.test(agent)) return 'firefox';
  if (/Edg\//i.test(agent)) return 'edge';
  if (/OPR\/|Opera|YaBrowser|SamsungBrowser/i.test(agent)) return 'other';
  if (/Chrome\/|Chromium\//i.test(agent)) return 'chrome';
  if (/Macintosh/i.test(agent) && /Version\/\d+[\d.]* .*Safari\//i.test(agent)) return 'safari';
  return 'other';
}

/**
 * Safari sur Mac qui sait ajouter un site au Dock : Safari 17 ou plus (macOS Sonoma). La version de macOS n'est plus
 * donnée par Safari : un Safari 17 sur un macOS plus ancien est compté aussi, le guide précise « macOS Sonoma ».
 */
export function safariAddsToDock(agent = navigator.userAgent) {
  const version = /Version\/(\d+)/.exec(agent);
  return desktopBrowser(agent) === 'safari' && Boolean(version) && Number(version?.[1]) >= 17;
}

/** Navigateur intégré d'une autre application (réseaux sociaux, WebView) : l'installation n'y est pas possible. */
export function inAppBrowser(agent = navigator.userAgent) {
  return /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|LinkedInApp|; wv\)/i.test(agent);
}

/** Ouverte depuis l'écran d'accueil (Android, iPhone, ordinateur) plutôt que dans un onglet du navigateur. */
export function runningInstalled() {
  if (typeof window === 'undefined') return false;
  const mode = (query: string) => window.matchMedia?.(`(display-mode: ${query})`).matches ?? false;
  return mode('standalone') || mode('fullscreen') || mode('minimal-ui') || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Ouvre la fenêtre d'installation du système quand le navigateur l'a proposée. */
export async function promptInstall(): Promise<InstallOutcome> {
  const event = promptEvent;
  if (!event) return 'unavailable';
  // Une invite ne sert qu'une fois : le navigateur en renverra une autre s'il le juge utile.
  promptEvent = null;
  notify();
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === 'accepted') {
    installedNow = true;
    notify();
  }
  return outcome;
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => version;

export interface InstallState {
  device: InstallDevice;
  browser: IosBrowser | null;
  /** Navigateur de l'ordinateur (EVO-115), null sur téléphone, tablette et dans les pages prérendues. */
  desktopBrowser: DesktopBrowser | null;
  /** L'application est ouverte depuis l'écran d'accueil, ou vient d'être installée. */
  installed: boolean;
  /** Bouton « Installer » possible : le navigateur a fourni son invite. */
  canPrompt: boolean;
  inApp: boolean;
}

/** État des pages prérendues (EVO-107) : ordinateur, rien d'installé ; l'appareil réel est lu juste après la reprise. */
const serverState: InstallState = { device: 'desktop', browser: null, desktopBrowser: null, installed: false, canPrompt: false, inApp: false };

export function useInstall(): InstallState {
  // -1 : prérendu ou reprise de la page prérendue, où le premier rendu doit reproduire le HTML écrit à la construction.
  if (useSyncExternalStore(subscribe, snapshot, () => -1) < 0) return serverState;
  const device = installDevice();
  return {
    device,
    browser: device === 'ios' ? iosBrowser() : null,
    desktopBrowser: device === 'desktop' ? desktopBrowser() : null,
    installed: installedNow || runningInstalled(),
    canPrompt: promptEvent !== null,
    inApp: inAppBrowser(),
  };
}

/**
 * Rappel d'installation possible sur ordinateur (bandeau de l'accueil, EVO-115) : seulement si le navigateur sait
 * installer, soit par son invite (Chrome, Edge : jamais envoyée si LinguaKlar est déjà installée), soit par
 * « Ajouter au Dock » (Safari 17 ou plus). Firefox et les autres n'ont que le guide du menu du compte.
 */
export function desktopCanInstall(state: InstallState, agent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  return state.device === 'desktop' && !state.installed && (state.canPrompt || (state.desktopBrowser === 'safari' && safariAddsToDock(agent)));
}

/** Annonce d'une installation réussie : écran d'accueil sur téléphone et tablette, applications de l'ordinateur. */
export function installedMessage(device: InstallDevice) {
  return device === 'desktop'
    ? 'LinguaKlar est installée : elle s’ouvre dans sa propre fenêtre et se retrouve parmi vos applications.'
    : 'LinguaKlar est installée : retrouvez-la sur votre écran d’accueil.';
}

const LATER_KEY = 'linguacap.install.later';
const LATER_DAYS = 30;

/** « Plus tard » sur le bandeau : il revient au bout de 30 jours. */
export function installPostponed(now = Date.now()) {
  try {
    const at = Number(localStorage.getItem(LATER_KEY));
    return Number.isFinite(at) && at > 0 && now - at < LATER_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

export function postponeInstall(now = Date.now()) {
  try { localStorage.setItem(LATER_KEY, String(now)); } catch { /* navigation privée : le bandeau reviendra */ }
}
