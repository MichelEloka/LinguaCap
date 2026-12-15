/**
 * Retour d'Internet (EVO-067) : envoie les écritures gardées hors ligne, puis remet les écrans à jour.
 *
 * Déclencheurs : ouverture de l'espace, retour du réseau (événement de l'appareil ou premier appel réussi), canal temps
 * réel rétabli, et toutes les 30 secondes tant qu'il reste des écritures en attente. Après un envoi ou un retour du
 * réseau, chaque écran abonné aux signaux (useLive, useLiveSignal) se relit, comme à la réception d'un signal.
 */
import { useEffect } from 'react';
import { supabase, syncOfflineWrites, tokenOwner } from './api';
import { notifyCardsChanged } from './cards';
import { backOnlineEvent, deviceOffline, forgetOfflineReads, networkState, setOfflineOwner } from './offline';
import { deliverSignal, onRealtimeStatus, realtimeKinds, realtimeStatus } from './realtime';

const RETRY_MS = 30_000;

/** Tous les écrans abonnés se relisent (données gardées hors ligne remplacées par celles du service). */
function refreshScreens() {
  for (const kind of realtimeKinds) deliverSignal({ kind });
  notifyCardsChanged();
  window.dispatchEvent(new Event('linguacap:attention-changed'));
}

export function useOfflineSync(token: string | undefined) {
  const owner = token ? tokenOwner(token) : null;
  useEffect(() => { void setOfflineOwner(owner); }, [owner]);

  useEffect(() => {
    if (!token) return undefined;
    let stopped = false;
    let running = false;
    async function sync(refresh: boolean) {
      if (running || stopped || !token) return;
      running = true;
      try {
        const { sent, failed } = await syncOfflineWrites(token);
        if (!stopped && (refresh || sent || failed)) refreshScreens();
      } finally {
        running = false;
      }
    }
    const onBack = () => {
      // Jeton expiré pendant la coupure : Supabase le renouvelle dès que le réseau revient.
      if (supabase && !deviceOffline()) void supabase.auth.getSession().catch(() => undefined);
      void sync(true);
    };
    void sync(false);
    window.addEventListener('online', onBack);
    window.addEventListener(backOnlineEvent, onBack);
    let wasLive = realtimeStatus() === 'live';
    const offStatus = onRealtimeStatus(() => {
      const live = realtimeStatus() === 'live';
      if (live && !wasLive) void sync(false);
      wasLive = live;
    });
    const timer = window.setInterval(() => { if (networkState().pending > 0) void sync(false); }, RETRY_MS);
    return () => {
      stopped = true;
      window.removeEventListener('online', onBack);
      window.removeEventListener(backOnlineEvent, onBack);
      offStatus();
      window.clearInterval(timer);
    };
  }, [token]);
}

/** Déconnexion : les lectures gardées du compte quittent l'appareil (sans jamais faire échouer la déconnexion). */
export async function forgetOfflineAccount(token: string | undefined) {
  const owner = token ? tokenOwner(token) : null;
  try {
    await setOfflineOwner(null);
    if (owner) await forgetOfflineReads(owner);
  } catch {
    // Mémoire de l'appareil indisponible : rien à effacer.
  }
}

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

/**
 * Demande au service worker de garder tous les fichiers de l'application (public/sw.js, message `warm`) : chaque écran
 * s'ouvre ensuite hors connexion. Jamais en mode économie de données ni sur une connexion lente.
 */
export function warmOfflineShell() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || deviceOffline()) return;
  const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  if (connection?.saveData || connection?.effectiveType === '2g' || connection?.effectiveType === 'slow-2g') return;
  void navigator.serviceWorker.ready
    .then((registration) => registration.active?.postMessage({ type: 'warm' }))
    .catch(() => undefined);
}
