/**
 * Résumé « À traiter » et avis non lus, partagé par la cloche, les pastilles de la barre latérale et les écrans
 * (GET /notifications/summary). Les comptes sont lus en direct par le Suivi à chaque appel.
 *
 * - Temps réel ouvert (EVO-065) : relu à chaque signal (regroupés en 400 ms) et à chaque reconnexion ; une relecture de
 *   filet toutes les 5 minutes couvre ce qui change avec l'heure seule (cartes dues, échéances).
 * - Sans temps réel : interrogé toutes les 30 s quand l'onglet est visible (60 s après 5 min sans interaction, jamais
 *   onglet masqué), tout de suite au retour sur l'onglet et à chaque changement d'écran.
 * - Toujours : après une action qui change un compte (`notifyAttentionChanged()`).
 *
 * Signature partagée (plan P2, §10.3) : `useAttention()` lit le résumé ; `notifyAttentionChanged()` demande une relecture
 * immédiate après une action (message lu, question répondue, carte révisée, contrat décidé…).
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { requestApi } from '../../integration/api';
import { attentionChangedEvent, type NotificationSummary, type TodoKind } from '../../integration/exchanges';
import { setWorkspaceBadge } from '../workspace/badges';
import { onRealtimeSignal, onRealtimeStatus, realtimeGeneration, realtimeStatus } from '../../integration/realtime';

export interface AttentionState {
  /** Dernier résumé reçu (gardé si une relecture échoue) ; null avant le premier. */
  summary: NotificationSummary | null;
  /** `error` : la dernière relecture a échoué (service injoignable ou antérieur à la route). */
  status: 'idle' | 'loading' | 'ready' | 'error';
}

const VISIBLE_DELAY = 30_000;
const IDLE_DELAY = 60_000;
const IDLE_AFTER = 5 * 60_000;
const MIN_GAP = 1_500;
/** Temps réel ouvert : relecture de filet. */
const LIVE_DELAY = 5 * 60_000;
const SIGNAL_DELAY = 400;

let state: AttentionState = { summary: null, status: 'idle' };
const listeners = new Set<() => void>();
let token: string | null = null;
let inflight: Promise<void> | null = null;
let queued = false;
let lastFetch = 0;
/** Pastilles posées par le résumé (chemin → genre), retirées à la déconnexion. */
const badgePaths = new Map<string, TodoKind>();

function publish(next: AttentionState) {
  state = next;
  listeners.forEach((listener) => listener());
}

/** Chemin d'un lien de la barre latérale : `/espace/corrections?onglet=x` → `/espace/corrections`. */
const pathOf = (link: string) => link.split(/[?#]/)[0];

function applyBadges(summary: NotificationSummary) {
  const counts = new Map<string, { count: number; kind: TodoKind }>();
  for (const item of summary.todo) {
    if (!item.link?.startsWith('/espace')) continue;
    const path = pathOf(item.link);
    counts.set(path, { count: (counts.get(path)?.count ?? 0) + item.count, kind: item.kind });
  }
  // Une source injoignable garde sa pastille précédente (jamais remise à 0 faute de réponse).
  for (const [path, kind] of [...badgePaths]) {
    if (counts.has(path) || summary.unavailable.includes(kind)) continue;
    setWorkspaceBadge(path, 0);
    badgePaths.delete(path);
  }
  for (const [path, { count, kind }] of counts) {
    setWorkspaceBadge(path, count);
    badgePaths.set(path, kind);
  }
}

/** Relit le résumé (un seul appel à la fois ; une demande pendant un appel en relance un à la fin). */
export function refreshAttention(): Promise<void> {
  if (!token) return Promise.resolve();
  if (inflight) { queued = true; return inflight; }
  const current = token;
  lastFetch = Date.now();
  if (!state.summary) publish({ ...state, status: 'loading' });
  inflight = requestApi<NotificationSummary>('/notifications/summary', current).then((summary) => {
    if (token !== current) return;
    applyBadges(summary);
    publish({ summary, status: 'ready' });
  }, () => {
    if (token !== current) return;
    publish({ summary: state.summary, status: 'error' });
  }).finally(() => {
    inflight = null;
    if (queued) { queued = false; void refreshAttention(); }
  });
  return inflight;
}

/** À appeler après une action qui change un compte : la cloche et les pastilles sont relues tout de suite. */
export function notifyAttentionChanged() {
  window.dispatchEvent(new Event(attentionChangedEvent));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Résumé partagé ; `count(kind)` : nombre « À traiter » d'un genre (0 si absent, null si sa source est injoignable). */
export function useAttention() {
  const current = useSyncExternalStore(subscribe, () => state);
  const count = useCallback((kind: TodoKind): number | null => {
    if (!current.summary) return null;
    if (current.summary.unavailable.includes(kind)) return null;
    return current.summary.todo.filter((item) => item.kind === kind).reduce((sum, item) => sum + item.count, 0);
  }, [current]);
  return { ...current, count, refresh: refreshAttention };
}

/**
 * Interrogation du résumé pour la session ouverte (montée une fois par la cloche). `pathname` : écran courant, relu à
 * chaque changement.
 */
export function useAttentionPolling(sessionToken: string, pathname: string) {
  useEffect(() => {
    token = sessionToken;
    let lastInteraction = Date.now();
    let timer = 0;
    let signalTimer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      const idle = Date.now() - lastInteraction > IDLE_AFTER;
      timer = window.setTimeout(tick, realtimeStatus() === 'live' ? LIVE_DELAY : idle ? IDLE_DELAY : VISIBLE_DELAY);
    };
    const tick = () => {
      if (document.visibilityState === 'visible') void refreshAttention();
      schedule();
    };
    const visible = () => {
      if (document.visibilityState !== 'visible') return;
      lastInteraction = Date.now();
      // En direct, rien n'a été manqué (un canal fermé pendant l'absence se rouvre et relit à la reconnexion).
      if (realtimeStatus() === 'live') return;
      void refreshAttention();
      schedule();
    };
    const changed = () => { void refreshAttention(); schedule(); };
    const interact = () => { lastInteraction = Date.now(); };
    // La série de jours et la présence « En ligne » ne changent aucun compte « À traiter ».
    const offSignal = onRealtimeSignal((signal) => {
      if (signal.kind === 'streak' || signal.kind === 'presence') return;
      window.clearTimeout(signalTimer);
      signalTimer = window.setTimeout(changed, SIGNAL_DELAY);
    });
    let generation = realtimeGeneration();
    const offStatus = onRealtimeStatus(() => {
      if (realtimeStatus() === 'live' && realtimeGeneration() !== generation) {
        const reconnected = generation !== 0;
        generation = realtimeGeneration();
        if (reconnected) changed(); else schedule();
      } else if (realtimeStatus() !== 'live') schedule();
    });
    void refreshAttention();
    schedule();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener(attentionChangedEvent, changed);
    window.addEventListener('pointerdown', interact, { passive: true });
    window.addEventListener('keydown', interact);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(signalTimer);
      offSignal();
      offStatus();
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener(attentionChangedEvent, changed);
      window.removeEventListener('pointerdown', interact);
      window.removeEventListener('keydown', interact);
      if (token === sessionToken) {
        token = null;
        for (const path of badgePaths.keys()) setWorkspaceBadge(path, 0);
        badgePaths.clear();
        publish({ summary: null, status: 'idle' });
      }
    };
  }, [sessionToken]);

  // Changement d'écran sans temps réel : relecture (sauf si la dernière date de moins de 1,5 s, par exemple au premier
  // affichage). En direct, le résumé est déjà à jour.
  useEffect(() => {
    if (realtimeStatus() !== 'live' && Date.now() - lastFetch > MIN_GAP) void refreshAttention();
  }, [pathname]);
}
