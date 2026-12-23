/**
 * Temps réel (EVO-065) : un canal privé par compte, `user:<id>`, ouvert sur Supabase Realtime avec le jeton de session.
 * La base y envoie des signaux sans contenu `{ kind, learner?, types? }` (« ceci a changé pour vous ») ; les écrans
 * abonnés relisent seulement leurs données, par l'API et avec leurs droits habituels (voir live.ts).
 *
 * - Un seul canal pour toute l'application, ouvert à l'entrée dans l'espace, fermé à la déconnexion.
 * - État partagé : `off` (pas de temps réel : simulateur sans canal, démonstration), `connecting`, `live`, `offline`.
 *   Chaque passage à `live` change de génération : ce qui a été lu avant a pu manquer des signaux et sera relu.
 * - Onglet caché plus de 5 minutes : le canal est fermé (économie de connexions et de batterie), puis rouvert au retour ;
 *   hors ligne : rouvert au retour du réseau. Supabase retente seul une connexion perdue.
 * - Le transport est isolé ici : les écrans ne dépendent que des signaux.
 */
import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMockMode, supabase } from './api';

/** Genres de données signalés par la base (contracts/README.md, « Temps réel »). */
export const realtimeKinds = ['notifications', 'messages', 'questions', 'learner', 'alerts', 'contracts', 'path',
  'recommendations', 'streak', 'reports', 'tests', 'signups', 'deletions', 'accounts', 'assignments', 'directory',
  'followers', 'cards', 'results', 'catalogue', 'resources', 'presence', 'feedback', 'school', 'peers', 'typing', 'groups',
  // Lot A (EVO-120) : classes et leurs membres. Lot C (EVO-122) : partie de quiz en direct dans une classe ou une école.
  // Lot B (EVO-121) : manches, records et défis du joueur, de l'auteur d'un défi et de ses participants.
  'classes', 'live', 'games',
  // EVO-137 : séries et rencontres en ligne de l'élève et de son professeur.
  'meetings'] as const;
export type RealtimeKind = (typeof realtimeKinds)[number];

export interface RealtimeSignal {
  kind: RealtimeKind;
  /** Élève concerné, quand la donnée appartient à un élève. */
  learner?: string;
  /** Types d'événements métier (genre `learner`), par exemple `learning.session_completed`. */
  types?: string[];
  /**
   * « En train d'écrire » (genre `typing`, EVO-129) : conversation (`<élève>/<canal>`, `<élève>/follower/<suiveur>` ou
   * `group:<groupe>`) et personne qui écrit. Aucun texte ni nom.
   */
  conversation?: string;
  user?: string;
}

export type RealtimeStatus = 'off' | 'connecting' | 'live' | 'offline';

/** Fermeture du canal après 5 minutes d'onglet caché. */
export const HIDDEN_CLOSE_MS = 5 * 60_000;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let status: RealtimeStatus = 'off';
let generation = 0;
const statusListeners = new Set<() => void>();
const signalListeners = new Set<(signal: RealtimeSignal) => void>();

function setStatus(next: RealtimeStatus) {
  if (next === 'live' && status !== 'live') generation += 1;
  if (status === next) return;
  status = next;
  statusListeners.forEach((listener) => listener());
}

export function realtimeStatus(): RealtimeStatus {
  return status;
}

/** Numéro de la connexion en cours : il change à chaque (re)connexion. */
export function realtimeGeneration(): number {
  return generation;
}

export function onRealtimeStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => { statusListeners.delete(listener); };
}

export function useRealtimeStatus(): RealtimeStatus {
  return useSyncExternalStore(onRealtimeStatus, realtimeStatus, realtimeStatus);
}

/** Abonnement aux signaux (tous genres) ; renvoie la fonction de désabonnement. */
export function onRealtimeSignal(listener: (signal: RealtimeSignal) => void): () => void {
  signalListeners.add(listener);
  return () => { signalListeners.delete(listener); };
}

/** Valide un signal reçu (forme du contrat) et le distribue ; tout autre contenu est ignoré. */
export function deliverSignal(payload: unknown): void {
  if (typeof payload !== 'object' || payload === null) return;
  const { kind, learner, types, conversation, user } = payload as Record<string, unknown>;
  if (typeof kind !== 'string' || !(realtimeKinds as readonly string[]).includes(kind)) return;
  const signal: RealtimeSignal = { kind: kind as RealtimeKind };
  if (typeof learner === 'string' && uuid.test(learner)) signal.learner = learner;
  if (Array.isArray(types)) {
    const valid = types.filter((type): type is string => typeof type === 'string' && /^[a-z]+\.[a-z_]+$/.test(type));
    if (valid.length) signal.types = valid.slice(0, 20);
  }
  if (kind === 'typing') {
    const id = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    // EVO-145 : `peer:<élève qui écrit>`, conversation entre deux élèves de la même école.
    const shape = new RegExp(`^(${id}/(teacher|reviewer|team)|${id}/follower/${id}|group:${id}|peer:${id})$`);
    if (typeof conversation !== 'string' || !shape.test(conversation) || typeof user !== 'string' || !uuid.test(user)) return;
    signal.conversation = conversation;
    signal.user = user;
  }
  signalListeners.forEach((listener) => {
    try {
      listener(signal);
    } catch {
      // Un écran en erreur n'empêche pas les autres de se mettre à jour.
    }
  });
}

interface Transport {
  open(userId: string): void;
  close(): void;
}

/** Supabase Realtime : canal privé `user:<id>`, événement `change`. */
function supabaseTransport(client: SupabaseClient): Transport {
  let channel: ReturnType<SupabaseClient['channel']> | null = null;
  let opened = 0;
  return {
    open(userId) {
      if (channel) return;
      const attempt = ++opened;
      setStatus('connecting');
      void client.realtime.setAuth().catch(() => undefined).then(() => {
        if (attempt !== opened || channel) return;
        channel = client.channel(`user:${userId}`, { config: { private: true } });
        channel.on('broadcast', { event: 'change' }, (message: { payload?: unknown }) => deliverSignal(message.payload));
        channel.subscribe((state) => {
          if (attempt !== opened) return;
          if (state === 'SUBSCRIBED') setStatus('live');
          else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') setStatus('offline');
          else if (state === 'CLOSED') setStatus('offline');
        });
      });
    },
    close() {
      opened += 1;
      const current = channel;
      channel = null;
      if (current) void client.removeChannel(current).catch(() => undefined);
    },
  };
}

/**
 * Simulateur (`npm run dev:mock`) : canal ouvert d'emblée, signaux émis par le simulateur après chaque écriture
 * (`mockRequest`, événement `linguacap:mock-signal`) ou par un essai (`window.linguacapRealtime.emit({ kind })`, `.drop()`
 * pour une coupure, `.restore()` pour la reconnexion).
 */
function mockTransport(): Transport {
  let timer = 0;
  const relay = (event: Event) => { if (status === 'live') deliverSignal((event as CustomEvent).detail); };
  return {
    open() {
      setStatus('connecting');
      window.clearTimeout(timer);
      window.addEventListener('linguacap:mock-signal', relay);
      timer = window.setTimeout(() => setStatus('live'), 30);
    },
    close() {
      window.clearTimeout(timer);
      window.removeEventListener('linguacap:mock-signal', relay);
    },
  };
}

let transport: Transport | null = null;

function createTransport(): Transport | null {
  if (isMockMode) return mockTransport();
  const client = supabase as SupabaseClient | null;
  if (!client || typeof (client as Partial<SupabaseClient>).channel !== 'function') return null;
  return supabaseTransport(client);
}

/**
 * Ouvre le canal du compte (une fois pour l'espace connecté) ; renvoie la fermeture. Sans temps réel possible, l'état
 * reste `off` et les écrans relisent à l'affichage comme avant.
 */
export function connectRealtime(userId: string): () => void {
  if (!uuid.test(userId) && !isMockMode) return () => undefined;
  transport ??= createTransport();
  const current = transport;
  if (!current) { setStatus('off'); return () => undefined; }
  let hiddenTimer = 0;
  let closedForHidden = false;
  const open = () => current.open(userId);
  const shut = (next: RealtimeStatus) => { current.close(); setStatus(next); };
  const visibility = () => {
    window.clearTimeout(hiddenTimer);
    if (document.visibilityState === 'hidden') {
      hiddenTimer = window.setTimeout(() => { closedForHidden = true; shut('offline'); }, HIDDEN_CLOSE_MS);
    } else if (closedForHidden) {
      closedForHidden = false;
      open();
    }
  };
  const online = () => { if (document.visibilityState === 'visible') { current.close(); open(); } };
  const offline = () => setStatus('offline');
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('online', online);
  window.addEventListener('offline', offline);
  if (isMockMode) {
    (window as Window & { linguacapRealtime?: unknown }).linguacapRealtime = {
      emit: (signal: unknown) => deliverSignal(signal),
      drop: () => setStatus('offline'),
      restore: () => setStatus('live'),
      status: () => status,
    };
  }
  open();
  return () => {
    window.clearTimeout(hiddenTimer);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('online', online);
    window.removeEventListener('offline', offline);
    shut('off');
  };
}
