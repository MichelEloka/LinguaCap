/**
 * Notifications push sur l'appareil (EVO-063, contrat 1.19.0) : le navigateur s'abonne auprès de son service push avec
 * la clé publique VAPID de LinguaKlar, puis l'abonnement est confié au Suivi.
 *   GET /notifications/push → `{ publicKey }` (null tant que l'envoi n'est pas configuré) ;
 *   PUT /notifications/push/subscription `{ endpoint, keys: { p256dh, auth } }` → 204 ;
 *   POST /notifications/push/subscription/remove `{ endpoint }` → 204.
 *
 *   POST /notifications/push/dispatch → 204 : envoi immédiat demandé après une action (EVO-078).
 *
 * Un appareil appartient au compte connecté (retenu dans le navigateur). Depuis EVO-078, dès que l'autorisation du
 * navigateur est donnée, l'appareil s'abonne de lui-même pour le compte qui ouvre l'espace (connexion, changement de
 * compte), sauf si ce compte a désactivé les notifications de cet appareil dans son profil. La déconnexion retire
 * l'appareil du compte.
 * En mode démonstration, l'appareil et l'autorisation sont simulés (aucune fenêtre du navigateur, aucun service worker).
 */
import { isMockMode, requestApi } from './api';

export type DevicePushState =
  /** Navigateur sans notifications push (ou version de développement sans service worker). */
  | 'unsupported'
  /** iPhone ou iPad : LinguaKlar doit d'abord être ajouté à l'écran d'accueil. */
  | 'install'
  /** L'envoi n'est pas encore configuré côté serveur. */
  | 'unavailable'
  /** Notifications bloquées pour le site dans le navigateur. */
  | 'denied'
  | 'off'
  | 'on';

interface PushSettings { publicKey: string | null }

const ownerKey = 'linguacap.push-owner';
/** Clé publique du simulateur (mock-exchanges). */
const mockPushKey = 'BMockPushKeyForTheDemoOnly';
const mockDeviceKey = 'linguacap.mock-push-device';
/** Comptes qui ont désactivé les notifications de cet appareil (rien n'est réactivé pour eux sans leur geste). */
const optOutKey = 'linguacap.push-off';
const mockPermissionKey = 'linguacap.mock-notification-permission';

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported' | 'install';

function readOptOut(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(optOutKey) ?? '[]') as unknown;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function setOptOut(userId: string, off: boolean) {
  try {
    const others = readOptOut().filter((id) => id !== userId);
    window.localStorage.setItem(optOutKey, JSON.stringify(off ? [...others, userId].slice(-20) : others));
  } catch { /* stockage indisponible : le choix vaut pour cette session */ }
}

/** Ce compte a-t-il désactivé les notifications de cet appareil ? */
export function devicePushOptedOut(userId: string): boolean {
  return readOptOut().includes(userId);
}

/** Autorisation du navigateur pour les notifications (simulée en démonstration). */
export function notificationPermission(): NotificationPermissionState {
  const supported = support();
  if (supported !== 'ok') return supported;
  if (isMockMode) {
    const value = window.sessionStorage.getItem(mockPermissionKey);
    return value === 'granted' || value === 'denied' ? value : 'default';
  }
  return Notification.permission;
}

function appleMobile(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function standalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function support(): 'ok' | 'unsupported' | 'install' {
  if (isMockMode) return 'ok';
  const capable = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (capable) return 'ok';
  return appleMobile() && !standalone() ? 'install' : 'unsupported';
}

function readOwner(): string | null {
  try { return window.localStorage.getItem(ownerKey); } catch { return null; }
}

function writeOwner(userId: string | null) {
  try {
    if (userId) window.localStorage.setItem(ownerKey, userId);
    else window.localStorage.removeItem(ownerKey);
  } catch { /* stockage indisponible : l'appareil reste lié au compte côté serveur */ }
}

export function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function sameKey(current: ArrayBuffer | null, publicKey: string): boolean {
  if (!current) return false;
  const expected = base64UrlToBytes(publicKey);
  const actual = new Uint8Array(current);
  return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
}

/** Service worker de l'application ; null en développement (il n'est enregistré qu'en production). */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  return import.meta.env.PROD ? navigator.serviceWorker.register('/sw.js') : null;
}

async function subscription(): Promise<PushSubscription | null> {
  const current = await registration();
  return current ? current.pushManager.getSubscription() : null;
}

function subscriptionBody(value: PushSubscription) {
  const json = value.toJSON();
  return { endpoint: json.endpoint ?? value.endpoint, keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' } };
}

async function publicKey(token: string): Promise<string | null> {
  const settings = await requestApi<PushSettings>('/notifications/push', token);
  return typeof settings?.publicKey === 'string' && settings.publicKey ? settings.publicKey : null;
}

// --- Mode démonstration ------------------------------------------------------------------------------------------------

function mockDevice(): { endpoint: string; owner: string } | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(mockDeviceKey) ?? 'null') as { endpoint?: unknown; owner?: unknown } | null;
    return value && typeof value.endpoint === 'string' && typeof value.owner === 'string'
      ? { endpoint: value.endpoint, owner: value.owner } : null;
  } catch {
    return null;
  }
}

function setMockDevice(device: { endpoint: string; owner: string } | null) {
  if (device) window.sessionStorage.setItem(mockDeviceKey, JSON.stringify(device));
  else window.sessionStorage.removeItem(mockDeviceKey);
}

// --- Opérations ----------------------------------------------------------------------------------------------------------

/** État des notifications push de cet appareil pour ce compte, et clé publique du serveur. */
export async function readDevicePush(token: string, userId: string): Promise<{ state: DevicePushState; publicKey: string | null }> {
  const supported = support();
  if (supported !== 'ok') return { state: supported, publicKey: null };
  const key = await publicKey(token);
  if (!key) return { state: 'unavailable', publicKey: null };
  if (isMockMode) return { state: mockDevice()?.owner === userId ? 'on' : 'off', publicKey: key };
  if (Notification.permission === 'denied') return { state: 'denied', publicKey: key };
  if (!(await registration())) return { state: 'unsupported', publicKey: key };
  const current = await subscription();
  const on = Boolean(current) && Notification.permission === 'granted' && readOwner() === userId && sameKey(current!.options.applicationServerKey, key);
  return { state: on ? 'on' : 'off', publicKey: key };
}

/** Active les notifications de cet appareil (autorisation du navigateur, abonnement, enregistrement au Suivi). */
export async function enableDevicePush(token: string, userId: string, key: string): Promise<DevicePushState> {
  if (isMockMode) {
    const endpoint = mockDevice()?.endpoint ?? `https://fcm.googleapis.com/fcm/send/demo-${crypto.randomUUID()}`;
    await requestApi('/notifications/push/subscription', token, {
      method: 'PUT',
      body: {
        endpoint,
        keys: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      },
    });
    setMockDevice({ endpoint, owner: userId });
    window.sessionStorage.setItem(mockPermissionKey, 'granted');
    setOptOut(userId, false);
    return 'on';
  }
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return 'denied';
  if (permission !== 'granted') return 'off';
  if (!(await registration())) return 'unsupported';
  const ready = await navigator.serviceWorker.ready;
  let current = await ready.pushManager.getSubscription();
  // Clé du serveur changée, ou appareil d'un autre compte : l'abonnement est refait.
  if (current && (!sameKey(current.options.applicationServerKey, key) || readOwner() !== userId)) {
    await current.unsubscribe();
    current = null;
  }
  current ??= await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(key) });
  await requestApi('/notifications/push/subscription', token, { method: 'PUT', body: subscriptionBody(current) });
  writeOwner(userId);
  setOptOut(userId, false);
  return 'on';
}

/**
 * Désactive les notifications de cet appareil pour ce compte (retiré du Suivi, puis désabonné du service push) ; elles
 * ne se réactivent plus d'elles-mêmes pour lui sur cet appareil.
 */
export async function disableDevicePush(token: string, userId: string): Promise<DevicePushState> {
  setOptOut(userId, true);
  if (isMockMode) {
    const device = mockDevice();
    if (device) await requestApi('/notifications/push/subscription/remove', token, { method: 'POST', body: { endpoint: device.endpoint } });
    setMockDevice(null);
    return 'off';
  }
  const current = await subscription();
  if (current) {
    await requestApi('/notifications/push/subscription/remove', token, { method: 'POST', body: { endpoint: current.endpoint } });
    await current.unsubscribe();
  }
  writeOwner(null);
  return 'off';
}

/**
 * À l'ouverture de l'espace (EVO-078) : si l'autorisation du navigateur est déjà donnée, l'appareil est abonné pour ce
 * compte (abonnement d'un autre compte repris, adresse renouvelée redonnée au Suivi), sauf si ce compte a désactivé les
 * notifications de cet appareil. Au mieux, sans erreur affichée ni fenêtre du navigateur.
 */
export async function syncDevicePush(token: string, userId: string): Promise<void> {
  try {
    if (isMockMode) {
      if (notificationPermission() === 'granted' && !devicePushOptedOut(userId) && mockDevice()?.owner !== userId) {
        await enableDevicePush(token, userId, mockPushKey);
      }
      return;
    }
    if (support() !== 'ok' || Notification.permission !== 'granted') return;
    if (devicePushOptedOut(userId)) {
      const current = await subscription();
      if (current && readOwner() !== userId) {
        await current.unsubscribe();
        writeOwner(null);
      }
      return;
    }
    const key = await publicKey(token);
    if (!key || !(await registration())) return;
    await enableDevicePush(token, userId, key);
  } catch {
    // Réseau ou service indisponible : nouvel essai à la prochaine ouverture.
  }
}

/**
 * Demande l'autorisation des notifications (geste de la personne) puis abonne l'appareil pour ce compte. Renvoie
 * l'autorisation obtenue.
 */
export async function askNotificationPermission(token: string, userId: string): Promise<NotificationPermissionState> {
  const supported = support();
  if (supported !== 'ok') return supported;
  if (isMockMode) {
    await enableDevicePush(token, userId, mockPushKey);
    return 'granted';
  }
  const permission = await Notification.requestPermission();
  if (permission === 'granted') {
    setOptOut(userId, false);
    await syncDevicePush(token, userId);
  }
  return permission;
}

// --- Envoi immédiat (EVO-078) ---------------------------------------------------------------------------------------

const dispatchDelayMs = 1200;
const dispatchSpacingMs = 3000;
let dispatchTimer: number | undefined;
let lastDispatch = 0;
let dispatchToken: string | null = null;

/** Écritures qui ne créent jamais d'avis ni de message (lectures, réglages des notifications, présence « En ligne »). */
function silentWrite(path: string): boolean {
  // EVO-129 : « en train d'écrire » n'entraîne jamais de notification. EVO-141 : le battement de la salle d'attente d'une
  // partie rapide non plus (toutes les 3 s) ; l'écran demande l'envoi quand l'appel a déclenché les invitations push.
  return path.startsWith('/notifications/') || path === '/presence' || path === '/messages/typing' || /\/read(\?|$)/.test(path)
    || /^\/live\/matches\/[^/]+\/wait$/.test(path);
}

/**
 * Après une action qui écrit : demande au Suivi d'envoyer aussitôt les notifications push qui en découlent (avis des
 * autres services importés, file vidée). Regroupé (1,2 s après la dernière action, 3 s au moins entre deux demandes),
 * `keepalive` pour partir même si l'application se ferme ; au mieux.
 */
export function requestPushDispatch(token: string, path: string) {
  if (silentWrite(path)) return;
  dispatchToken = token;
  window.clearTimeout(dispatchTimer);
  const wait = Math.max(dispatchDelayMs, lastDispatch + dispatchSpacingMs - Date.now());
  dispatchTimer = window.setTimeout(() => {
    dispatchTimer = undefined;
    lastDispatch = Date.now();
    const sent = dispatchToken;
    if (!sent) return;
    void requestApi('/notifications/push/dispatch', sent, { method: 'POST', keepalive: true }).catch(() => undefined);
  }, wait);
}

/** Fin de session : plus aucune demande pour l'ancien compte. */
export function cancelPushDispatch() {
  window.clearTimeout(dispatchTimer);
  dispatchTimer = undefined;
  dispatchToken = null;
}

/** Déconnexion : l'appareil est retiré du compte (3 s au plus) puis désabonné, pour que personne d'autre ne reçoive ses avis. */
export async function forgetDevicePush(token: string): Promise<void> {
  try {
    if (isMockMode) {
      const device = mockDevice();
      if (device) {
        await requestApi('/notifications/push/subscription/remove', token, { method: 'POST', body: { endpoint: device.endpoint } })
          .catch(() => undefined);
      }
      setMockDevice(null);
      return;
    }
    if (support() !== 'ok') return;
    const current = await subscription();
    if (!current) return;
    const removal = requestApi('/notifications/push/subscription/remove', token, { method: 'POST', body: { endpoint: current.endpoint } })
      .catch(() => undefined);
    await Promise.race([removal, new Promise((resolve) => { setTimeout(resolve, 3000); })]);
    await current.unsubscribe();
  } catch {
    // Le service push refusera les envois suivants (410) et le Suivi retirera l'appareil.
  } finally {
    writeOwner(null);
  }
}
