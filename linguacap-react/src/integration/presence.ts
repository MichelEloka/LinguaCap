/**
 * « En ligne » (EVO-081, contrat 1.28.0).
 *
 * - Le compte connecté bat toutes les 50 s (`PUT /presence`) tant que LinguaKarl est ouvert : sur téléphone, tablette ou
 *   application installée, tant qu'elle est au premier plan (`{ online: false }` dès qu'elle passe en arrière-plan) ; sur
 *   ordinateur, tant que l'onglet est ouvert. Fermeture de la page ou déconnexion : `{ online: false }` aussitôt.
 * - Contacts en ligne (`GET /presence`) : une seule lecture partagée par tout l'espace, relue au signal temps réel
 *   `presence` (un contact bascule), à chaque reconnexion du canal, au retour au premier plan, et toutes les 60 s quand le
 *   canal n'est pas ouvert. Les écrans lisent `useOnline(id)` et montrent `OnlineBadge` (features/presence).
 */
import { useSyncExternalStore } from 'react';
import { isHandheld } from '../app/device';
import { requestApi } from './api';
import { onRealtimeSignal, onRealtimeStatus, realtimeGeneration, realtimeStatus } from './realtime';

export const BEAT_MS = 50_000;
const OFFLINE_REREAD_MS = 60_000;
const SIGNAL_DELAY_MS = 300;

let online: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
let tokenOf: () => string | null = () => null;
let reading: Promise<void> | null = null;
let rereadAgain = false;

function notify() {
  for (const listener of listeners) listener();
}

function setOnline(next: ReadonlySet<string>) {
  if (next.size === online.size && [...next].every((id) => online.has(id))) return;
  online = next;
  notify();
}

/** Relit les contacts en ligne (une lecture à la fois ; une demande pendant la lecture en relance une après). */
export function refreshOnline(): Promise<void> {
  if (reading) {
    rereadAgain = true;
    return reading;
  }
  const token = tokenOf();
  if (!token) return Promise.resolve();
  reading = requestApi<{ online?: unknown }>('/presence', token)
    .then((result) => {
      const ids = Array.isArray(result?.online) ? result.online.filter((id): id is string => typeof id === 'string') : [];
      setOnline(new Set(ids));
    }, () => undefined)
    .finally(() => {
      reading = null;
      if (rereadAgain) {
        rereadAgain = false;
        void refreshOnline();
      }
    });
  return reading;
}

function beat(isOnline: boolean, keepalive = false): Promise<void> {
  const token = tokenOf();
  if (!token) return Promise.resolve();
  return requestApi('/presence', token, { method: 'PUT', body: { online: isOnline }, keepalive })
    .then(() => undefined, () => undefined);
}

/**
 * Ouvre la présence du compte connecté (`token` rend le jeton courant) ; rend la fonction de fermeture (sans envoi :
 * la déconnexion appelle `leavePresence` avant de fermer la session).
 */
export function startPresence(token: () => string | null): () => void {
  tokenOf = token;
  const handheld = isHandheld();
  let beatTimer = 0;
  let rereadTimer = 0;
  let signalTimer = 0;
  let foreground = !handheld || document.visibilityState === 'visible';

  const scheduleBeat = () => {
    window.clearInterval(beatTimer);
    beatTimer = window.setInterval(() => { if (foreground) void beat(true); }, BEAT_MS);
  };
  const scheduleReread = () => {
    window.clearInterval(rereadTimer);
    rereadTimer = window.setInterval(() => {
      if (realtimeStatus() !== 'live' && document.visibilityState === 'visible') void refreshOnline();
    }, OFFLINE_REREAD_MS);
  };
  const visibility = () => {
    const visible = document.visibilityState === 'visible';
    if (handheld) {
      if (visible === foreground) return;
      foreground = visible;
      // Arrière-plan sur téléphone ou tablette : hors ligne tout de suite (la requête survit à la mise en veille).
      void beat(visible, !visible);
    }
    if (visible) void refreshOnline();
  };
  const leave = () => { void beat(false, true); };
  const back = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    foreground = !handheld || document.visibilityState === 'visible';
    if (foreground) void beat(true);
    void refreshOnline();
  };

  const offSignal = onRealtimeSignal((signal) => {
    if (signal.kind !== 'presence') return;
    window.clearTimeout(signalTimer);
    signalTimer = window.setTimeout(() => { void refreshOnline(); }, SIGNAL_DELAY_MS);
  });
  let generation = realtimeGeneration();
  const offStatus = onRealtimeStatus(() => {
    if (realtimeStatus() === 'live' && realtimeGeneration() !== generation) {
      generation = realtimeGeneration();
      void refreshOnline();
    }
  });

  if (foreground) void beat(true).then(() => refreshOnline());
  else void refreshOnline();
  scheduleBeat();
  scheduleReread();
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', back);
  return () => {
    window.clearInterval(beatTimer);
    window.clearInterval(rereadTimer);
    window.clearTimeout(signalTimer);
    offSignal();
    offStatus();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', back);
    tokenOf = () => null;
    setOnline(new Set());
  };
}

/** Déconnexion volontaire : hors ligne aussitôt (2 s au plus, sans bloquer la déconnexion). */
export async function leavePresence(): Promise<void> {
  await Promise.race([beat(false, true), new Promise((resolve) => { window.setTimeout(resolve, 2000); })]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Ce contact a-t-il LinguaKarl ouvert ? (faux pour soi-même, un inconnu ou hors session) */
export function useOnline(id: string | null | undefined): boolean {
  return useSyncExternalStore(subscribe, () => Boolean(id && online.has(id)), () => false);
}

/** Pour les essais : identifiants en ligne connus de l'espace. */
export function onlineIds(): string[] {
  return [...online];
}
