/**
 * Partie de quiz en direct en temps réel (EVO-122) : canaux privés Supabase Realtime « live:<id> » (état public, événement
 * `state`) et, pour l'animateur, « live-host:<id> » (réponses reçues, événement `answers`), sur le même websocket que le
 * canal du compte (realtime.ts). Aucune « presence » côté client.
 *
 * - Secours sans canal : pas abonné dans les 3 s, erreur ou coupure → lecture de `GET /live/games/{id}` toutes les
 *   1,5 s, pendant une partie seulement (rien après la fin).
 * - Horloge : décalage entre le serveur (`serverTime`) et l'appareil, pour un compte à rebours juste.
 * - Simulateur : faux canal par l'événement `linguacap:mock-live` ({ topic, event, payload }), comme le canal du compte.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMockMode, supabase } from './api';
import { getLiveGame, isEnded, type LiveGameView, type LiveState } from './live-quiz';

export const LIVE_FALLBACK_MS = 1500;
export const LIVE_SUBSCRIBE_MS = 3000;
export const MOCK_LIVE_EVENT = 'linguacap:mock-live';

export interface LiveHostCounts { index: number; answered: number; players: number }
export interface LiveChannelHandlers {
  onState: (state: LiveState) => void;
  onAnswers?: (counts: LiveHostCounts) => void;
  /** Canal ouvert (vrai) ou perdu (faux). */
  onConnection: (connected: boolean) => void;
}

const validState = (value: unknown): value is LiveState => typeof value === 'object' && value !== null
  && typeof (value as LiveState).seq === 'number' && typeof (value as LiveState).status === 'string';
const validCounts = (value: unknown): value is LiveHostCounts => typeof value === 'object' && value !== null
  && typeof (value as LiveHostCounts).answered === 'number' && typeof (value as LiveHostCounts).players === 'number';

/** Abonnement aux canaux d'une partie ; renvoie la fermeture. */
export function subscribeLiveGame(gameId: string, host: boolean, handlers: LiveChannelHandlers): () => void {
  if (isMockMode) {
    const relay = (event: Event) => {
      const detail = (event as CustomEvent).detail as { topic?: string; event?: string; payload?: unknown } | undefined;
      if (!detail) return;
      if (detail.topic === `live:${gameId}` && detail.event === 'state' && validState(detail.payload)) handlers.onState(detail.payload);
      if (host && detail.topic === `live-host:${gameId}` && detail.event === 'answers' && validCounts(detail.payload)) {
        handlers.onAnswers?.(detail.payload);
      }
    };
    window.addEventListener(MOCK_LIVE_EVENT, relay);
    const timer = window.setTimeout(() => handlers.onConnection(true), 20);
    return () => { window.clearTimeout(timer); window.removeEventListener(MOCK_LIVE_EVENT, relay); };
  }
  const client = supabase as SupabaseClient | null;
  if (!client || typeof (client as Partial<SupabaseClient>).channel !== 'function') {
    handlers.onConnection(false);
    return () => undefined;
  }
  let closed = false;
  const channels: ReturnType<SupabaseClient['channel']>[] = [];
  void client.realtime.setAuth().catch(() => undefined).then(() => {
    if (closed) return;
    const state = client.channel(`live:${gameId}`, { config: { private: true } });
    state.on('broadcast', { event: 'state' }, (message: { payload?: unknown }) => {
      if (validState(message.payload)) handlers.onState(message.payload);
    });
    state.subscribe((status) => {
      if (closed) return;
      if (status === 'SUBSCRIBED') handlers.onConnection(true);
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') handlers.onConnection(false);
    });
    channels.push(state);
    if (host) {
      const counts = client.channel(`live-host:${gameId}`, { config: { private: true } });
      counts.on('broadcast', { event: 'answers' }, (message: { payload?: unknown }) => {
        if (validCounts(message.payload)) handlers.onAnswers?.(message.payload);
      });
      counts.subscribe();
      channels.push(counts);
    }
  });
  return () => {
    closed = true;
    channels.forEach((channel) => { void client.removeChannel(channel).catch(() => undefined); });
  };
}

/** Écart (ms) entre l'heure du serveur et celle de l'appareil, d'après un `serverTime` reçu à l'instant. */
export function clockOffset(serverTime: string | undefined, receivedAt = Date.now()): number {
  const server = serverTime ? Date.parse(serverTime) : NaN;
  return Number.isFinite(server) ? server - receivedAt : 0;
}

/** Secondes restantes avant l'échéance (arrondi supérieur), à l'horloge du serveur. */
export function secondsLeft(deadline: string | null, offset: number, now = Date.now()): number {
  if (!deadline) return 0;
  return Math.max(0, Math.ceil((Date.parse(deadline) - (now + offset)) / 1000));
}

export interface LiveGameState<T extends LiveGameView> {
  view: T | null;
  error: unknown;
  /** Canal ouvert ; faux : lecture de secours toutes les 1,5 s. */
  live: boolean;
  offset: number;
  counts: LiveHostCounts | null;
  reload: () => Promise<void>;
  /** Remplace la vue (réponse d'une action). */
  replace: (next: T) => void;
}

/**
 * Partie suivie : lecture initiale, état public reçu par le canal (le plus récent, d'après seq), réponses reçues pour
 * l'animateur, secours par lecture périodique tant que le canal manque et que la partie n'est pas terminée.
 */
export function useLiveGame<T extends LiveGameView>(token: string, gameId: string, host: boolean): LiveGameState<T> {
  const [view, setView] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [live, setLive] = useState(false);
  const [offset, setOffset] = useState(0);
  const [counts, setCounts] = useState<LiveHostCounts | null>(null);
  const seq = useRef(0);
  const ended = useRef(false);
  const playersSeen = useRef(-1);

  const accept = useCallback((next: T) => {
    if (next.state.seq < seq.current) return;
    seq.current = next.state.seq;
    ended.current = isEnded(next.state.status);
    setOffset(clockOffset(next.state.serverTime));
    setView(next);
    setCounts((current) => (current && current.index === next.state.index ? current : null));
  }, []);

  const reload = useCallback(async () => {
    try {
      const next = await getLiveGame(token, gameId) as T;
      accept(next);
      setError(null);
    } catch (failure) {
      setError(failure);
    }
  }, [token, gameId, accept]);

  useEffect(() => {
    seq.current = 0;
    ended.current = false;
    setView(null);
    void reload();
  }, [reload]);

  useEffect(() => {
    let connected = false;
    const lost = window.setTimeout(() => { if (!connected) setLive(false); }, LIVE_SUBSCRIBE_MS);
    const close = subscribeLiveGame(gameId, host, {
      onState: (state) => {
        if (state.seq <= seq.current) return;
        seq.current = state.seq;
        ended.current = isEnded(state.status);
        setOffset(clockOffset(state.serverTime));
        setView((current) => (current ? { ...current, state, status: state.status } as T : current));
        // Animateur : la vue complète (joueurs, points) est relue à chaque étape ; le joueur lit tout dans l'état public.
        if (host) void reload();
      },
      onAnswers: (next) => {
        // Arrivée ou retrait d'un joueur : la liste des joueurs est relue.
        if (playersSeen.current !== next.players) void reload();
        playersSeen.current = next.players;
        setCounts(next);
      },
      onConnection: (value) => {
        connected = value;
        setLive(value);
        if (value) void reload();
      },
    });
    return () => { window.clearTimeout(lost); close(); };
  }, [gameId, host, reload]);

  // Secours : lecture périodique tant que le canal manque, pendant la partie seulement.
  useEffect(() => {
    if (live) return undefined;
    const timer = window.setInterval(() => { if (!ended.current && document.visibilityState === 'visible') void reload(); },
      LIVE_FALLBACK_MS);
    return () => window.clearInterval(timer);
  }, [live, reload]);

  return { view, error, live, offset, counts, reload, replace: accept };
}
