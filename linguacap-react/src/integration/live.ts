/**
 * Données en direct (EVO-065) : une seule mémoire des lectures dans le navigateur, tenue à jour par le temps réel.
 *
 * - Une lecture est rangée sous une clé (par exemple `learner-home`) avec les genres de signaux qui la changent.
 * - Canal ouvert (`live`) : un écran revisité s'affiche aussitôt, sans relecture ; un signal de son genre (et de son
 *   élève, s'il en a un) relit en arrière-plan les écrans affichés, les autres seront relus à leur prochain affichage.
 * - Reconnexion : tout ce qui a été lu avant a pu manquer des signaux ; les écrans affichés sont relus.
 * - Canal fermé ou absent : l'écran s'affiche avec la dernière lecture et se relit en arrière-plan (au plus toutes les
 *   30 s), comme un rechargement mais sans page blanche.
 * - Filet : une lecture de plus de 10 minutes est relue à l'affichage, même en direct (donnée sans signal).
 * - La mémoire suit l'onglet (sessionStorage, par compte, 2 Mo au plus) : un onglet rouvert ou une application relancée
 *   s'affiche aussitôt puis se relit ; elle est vidée à la déconnexion.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { onRealtimeSignal, onRealtimeStatus, realtimeGeneration, realtimeStatus, type RealtimeKind, type RealtimeSignal } from './realtime';

export interface LiveOptions {
  /** Genres de signaux qui changent cette donnée. */
  kinds: readonly RealtimeKind[];
  /** Élève de la donnée : un signal d'un autre élève l'ignore. */
  learner?: string | null;
  /** Écart minimal entre deux relectures déclenchées par des signaux (donnée coûteuse, par exemple les indicateurs). */
  minGapMs?: number;
}

export interface LiveState<T> {
  data: T | undefined;
  error: unknown;
  /** Première lecture en cours (rien à afficher encore). */
  loading: boolean;
  /** Relecture en arrière-plan. */
  refreshing: boolean;
  /** Relecture immédiate (après une action de l'écran). */
  reload: () => Promise<void>;
  /** Remplace la donnée gardée (mise à jour optimiste, réponse d'une écriture). */
  mutate: (next: T | ((current: T | undefined) => T)) => void;
}

interface Entry {
  key: string;
  data?: unknown;
  error?: unknown;
  /** Instant de la dernière lecture réussie (0 : jamais). */
  at: number;
  /** Génération du canal au moment de la lecture (−1 : lecture hors temps réel). */
  generation: number;
  stale: boolean;
  kinds: readonly RealtimeKind[];
  learner: string | null;
  minGapMs: number;
  read?: () => Promise<unknown>;
  inflight?: Promise<void>;
  timer?: number;
  lastSignalRead: number;
  mounted: number;
  version: number;
  listeners: Set<() => void>;
}

export const LIVE_MAX_AGE_MS = 10 * 60_000;
export const OFFLINE_MAX_AGE_MS = 30_000;
const SIGNAL_DELAY_MS = 250;
const STORAGE_PREFIX = 'linguacap.live.';
const STORAGE_MAX = 2_000_000;
const ENTRY_MAX = 300_000;

const entries = new Map<string, Entry>();
let scope: string | null = null;
let saveTimer = 0;

function entryOf(key: string): Entry {
  let entry = entries.get(key);
  if (!entry) {
    entry = { key, at: 0, generation: -1, stale: true, kinds: [], learner: null, minGapMs: 0, lastSignalRead: 0, mounted: 0,
      version: 0, listeners: new Set() };
    entries.set(key, entry);
  }
  return entry;
}

function notify(entry: Entry) {
  entry.version += 1;
  entry.listeners.forEach((listener) => listener());
}

function fresh(entry: Entry): boolean {
  if (entry.stale || entry.at === 0) return false;
  const age = Date.now() - entry.at;
  if (realtimeStatus() === 'live') return entry.generation === realtimeGeneration() && age < LIVE_MAX_AGE_MS;
  return age < OFFLINE_MAX_AGE_MS;
}

/** Lit (un seul appel à la fois par clé) ; une erreur garde la donnée précédente. */
function refresh(entry: Entry): Promise<void> {
  if (entry.inflight || !entry.read) return entry.inflight ?? Promise.resolve();
  const read = entry.read;
  const generation = realtimeStatus() === 'live' ? realtimeGeneration() : -1;
  entry.stale = false;
  entry.inflight = read().then((data) => {
    entry.data = data;
    entry.error = undefined;
    entry.at = Date.now();
    entry.generation = generation;
    schedulePersist();
  }, (error: unknown) => {
    entry.error = error;
    entry.stale = true;
  }).finally(() => {
    entry.inflight = undefined;
    notify(entry);
  });
  notify(entry);
  return entry.inflight;
}

function matches(entry: Entry, signal: RealtimeSignal): boolean {
  if (!entry.kinds.includes(signal.kind)) return false;
  return !entry.learner || !signal.learner || entry.learner === signal.learner;
}

/** Relecture après un signal : regroupée (250 ms), espacée de minGapMs si la donnée le demande. */
function scheduleSignalRead(entry: Entry) {
  if (entry.timer) return;
  const wait = Math.max(SIGNAL_DELAY_MS, entry.lastSignalRead + entry.minGapMs - Date.now());
  entry.timer = window.setTimeout(() => {
    entry.timer = undefined;
    entry.lastSignalRead = Date.now();
    if (entry.mounted > 0) void refresh(entry);
  }, wait);
}

onRealtimeSignal((signal) => {
  for (const entry of entries.values()) {
    if (!matches(entry, signal)) continue;
    entry.stale = true;
    if (entry.mounted > 0) scheduleSignalRead(entry);
  }
});

// Reconnexion (nouvelle génération) : les écrans affichés se relisent, les autres le feront à leur prochain affichage.
let lastGeneration = realtimeGeneration();
onRealtimeStatus(() => {
  if (realtimeStatus() !== 'live' || realtimeGeneration() === lastGeneration) return;
  // Première ouverture : les lectures toutes récentes (écran chargé pendant l'ouverture du canal) restent valables.
  const first = lastGeneration === 0;
  lastGeneration = realtimeGeneration();
  for (const entry of entries.values()) {
    if (entry.generation === lastGeneration) continue;
    if (first && !entry.stale && entry.at > 0 && Date.now() - entry.at < OFFLINE_MAX_AGE_MS) {
      entry.generation = lastGeneration;
      continue;
    }
    entry.stale = true;
    if (entry.mounted > 0) void refresh(entry);
  }
});

if (typeof document !== 'undefined') {
  // Retour sur l'onglet sans temps réel : les écrans affichés de plus de 30 s se relisent.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || realtimeStatus() === 'live') return;
    for (const entry of entries.values()) if (entry.mounted > 0 && !fresh(entry)) void refresh(entry);
  });
}

// --- Mémoire de l'onglet ----------------------------------------------------------------------------------------

function schedulePersist() {
  if (!scope || typeof window === 'undefined') return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(persist, 800);
}

function persist() {
  if (!scope) return;
  const stored: Record<string, { data: unknown; at: number }> = {};
  let size = 0;
  for (const entry of entries.values()) {
    if (entry.at === 0 || entry.data === undefined) continue;
    let text: string;
    try {
      text = JSON.stringify(entry.data);
    } catch {
      continue;
    }
    if (text.length > ENTRY_MAX || size + text.length > STORAGE_MAX) continue;
    size += text.length;
    stored[entry.key] = { data: entry.data, at: entry.at };
  }
  try {
    window.sessionStorage.setItem(STORAGE_PREFIX + scope, JSON.stringify(stored));
  } catch {
    // Mémoire de l'onglet pleine ou interdite : la mémoire vive suffit.
  }
}

/**
 * Compte connecté : reprend la mémoire de l'onglet de ce compte (lectures à relire, affichées en attendant) ; un autre
 * compte repart de zéro. `null` (déconnexion) vide tout.
 */
export function setLiveScope(userId: string | null) {
  if (scope === userId) return;
  for (const entry of entries.values()) if (entry.timer) window.clearTimeout(entry.timer);
  entries.clear();
  if (scope && !userId) {
    try { window.sessionStorage.removeItem(STORAGE_PREFIX + scope); } catch { /* rien à effacer */ }
  }
  scope = userId;
  if (!userId) return;
  try {
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const name = window.sessionStorage.key(index);
      if (name?.startsWith(STORAGE_PREFIX) && name !== STORAGE_PREFIX + userId) window.sessionStorage.removeItem(name);
    }
    const saved = JSON.parse(window.sessionStorage.getItem(STORAGE_PREFIX + userId) ?? '{}') as Record<string, { data: unknown; at: number }>;
    for (const [key, value] of Object.entries(saved)) {
      if (!value || typeof value.at !== 'number') continue;
      const entry = entryOf(key);
      entry.data = value.data;
      entry.at = value.at;
      entry.stale = true;
    }
  } catch {
    // Mémoire illisible : on repart de zéro.
  }
}

/** Marque périmées les lectures de ces genres (après une action locale qui les change) et relit celles affichées. */
export function invalidateLive(kinds: readonly RealtimeKind[], learner?: string | null) {
  for (const entry of entries.values()) {
    if (!entry.kinds.some((kind) => kinds.includes(kind))) continue;
    if (learner && entry.learner && entry.learner !== learner) continue;
    entry.stale = true;
    if (entry.mounted > 0) void refresh(entry);
  }
}

/** Lecture gardée pour une clé (tests, préchargement). */
export function peekLive<T>(key: string): T | undefined {
  return entries.get(key)?.data as T | undefined;
}

/**
 * Donnée en direct : `key` identifie la lecture (null : rien à lire encore), `read` la fait. La première lecture montre
 * `loading` ; ensuite l'écran garde la donnée et se relit en arrière-plan (`refreshing`).
 */
export function useLive<T>(key: string | null, read: () => Promise<T>, options: LiveOptions): LiveState<T> {
  const latestRead = useRef(read);
  latestRead.current = read;
  const kinds = options.kinds.join(',');
  const learner = options.learner ?? null;
  const minGapMs = options.minGapMs ?? 0;

  const subscribe = useCallback((listener: () => void) => {
    if (!key) return () => undefined;
    const entry = entryOf(key);
    entry.listeners.add(listener);
    return () => { entry.listeners.delete(listener); };
  }, [key]);
  useSyncExternalStore(subscribe, () => (key ? entryOf(key).version : -1), () => -1);

  useEffect(() => {
    if (!key) return undefined;
    const entry = entryOf(key);
    entry.kinds = kinds ? kinds.split(',') as RealtimeKind[] : [];
    entry.learner = learner;
    entry.minGapMs = minGapMs;
    entry.read = () => latestRead.current();
    entry.mounted += 1;
    if (!fresh(entry)) void refresh(entry);
    return () => {
      entry.mounted -= 1;
    };
  }, [key, kinds, learner, minGapMs]);

  const entry = key ? entryOf(key) : null;
  const reload = useCallback(async () => {
    if (!key) return;
    const current = entryOf(key);
    current.read ??= () => latestRead.current();
    current.stale = true;
    if (current.inflight) await current.inflight;
    await refresh(current);
  }, [key]);
  const mutate = useCallback((next: T | ((current: T | undefined) => T)) => {
    if (!key) return;
    const current = entryOf(key);
    current.data = typeof next === 'function' ? (next as (value: T | undefined) => T)(current.data as T | undefined) : next;
    current.at = current.at || Date.now();
    schedulePersist();
    notify(current);
  }, [key]);

  return {
    data: entry?.data as T | undefined,
    error: entry && entry.data === undefined ? entry.error : undefined,
    loading: Boolean(entry && entry.data === undefined && !entry.error),
    refreshing: Boolean(entry?.inflight && entry.data !== undefined),
    reload,
    mutate,
  };
}

/**
 * Pour un écran qui garde sa propre lecture : `reload` est appelé quand un signal de ces genres arrive (regroupés en
 * 250 ms, espacés de `minGapMs` si l'écran le demande) et à chaque reconnexion du canal.
 */
export function useLiveSignal(kinds: readonly RealtimeKind[], reload: () => void,
  options: { learner?: string | null; enabled?: boolean; minGapMs?: number } = {}) {
  const latest = useRef(reload);
  latest.current = reload;
  const key = kinds.join(',');
  const learner = options.learner ?? null;
  const enabled = options.enabled ?? true;
  const minGapMs = options.minGapMs ?? 0;
  useEffect(() => {
    if (!enabled) return undefined;
    const wanted = key.split(',');
    let timer = 0;
    let last = 0;
    const schedule = () => {
      if (timer) return;
      const wait = Math.max(SIGNAL_DELAY_MS, last + minGapMs - Date.now());
      timer = window.setTimeout(() => { timer = 0; last = Date.now(); latest.current(); }, wait);
    };
    let generation = realtimeGeneration();
    const offSignal = onRealtimeSignal((signal) => {
      if (!wanted.includes(signal.kind)) return;
      if (learner && signal.learner && signal.learner !== learner) return;
      schedule();
    });
    const offStatus = onRealtimeStatus(() => {
      if (realtimeStatus() === 'live' && realtimeGeneration() !== generation) {
        const reconnected = generation !== 0;
        generation = realtimeGeneration();
        if (reconnected) schedule();
      }
    });
    return () => { window.clearTimeout(timer); offSignal(); offStatus(); };
  }, [key, learner, enabled, minGapMs]);
}

/**
 * Compteur qui avance à chaque signal de ces genres (et à chaque reconnexion du canal), pour un écran qui lit dans un
 * effet : le mettre dans les dépendances de l'effet suffit à le relire en direct (EVO-080). L'écran garde sa donnée
 * pendant la relecture (pas de squelette).
 */
export function useLiveTick(kinds: readonly RealtimeKind[],
  options: { learner?: string | null; enabled?: boolean; minGapMs?: number } = {}): number {
  const [tick, setTick] = useState(0);
  useLiveSignal(kinds, () => setTick((value) => value + 1), options);
  return tick;
}
