/**
 * Mode hors ligne (EVO-067) : mémoire de l'appareil, par compte, dans IndexedDB (« linguacap-offline »).
 *
 * - Lectures : chaque lecture réussie (GET) est gardée ; hors ligne, `requestApi` la ressert (écran déjà vu sur cet
 *   appareil), sinon l'écran dit qu'il s'affichera au retour d'Internet. Au plus MAX_READS lectures par compte (les plus
 *   anciennes partent), aucune de plus de MAX_READ_CHARS caractères ; effacées à la déconnexion.
 * - Écritures : celles qu'un écran déclare rejouables (révision de carte, avancement d'une activité, message…) partent
 *   dans une file d'attente (`queueWrite`) quand le réseau manque, et sont envoyées dans l'ordre au retour d'Internet
 *   (`flushOutbox`), avec leur clé d'idempotence : un envoi déjà arrivé n'est jamais compté deux fois. `replace` garde
 *   seulement la dernière écriture d'une même adresse (avancement d'une activité).
 * - État du réseau : `navigator.onLine`, corrigé par les échecs et les réussites des appels ; `useNetwork` le donne aux
 *   écrans avec le nombre d'écritures en attente et le dernier envoi groupé.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

const DB_NAME = 'linguacap-offline';
const READS = 'reads';
const OUTBOX = 'outbox';
export const MAX_READS = 600;
export const MAX_READ_CHARS = 2_000_000;

export interface StoredRead { key: string; owner: string; path: string; at: number; body: unknown }
export interface QueuedWrite {
  id?: number;
  owner: string;
  path: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  /** Libellé lisible (« Révision de carte », « Avancement de la séance »). */
  label: string;
  createdAt: string;
  /**
   * Écritures d'une même adresse : la dernière remplace les précédentes, en gardant leurs champs qu'elle ne redonne pas
   * (une activité terminée le reste même si un brouillon suit).
   */
  replace?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------------
// Erreurs
// ---------------------------------------------------------------------------------------------------------------------

/** Action impossible sans réseau (aucune copie, écriture non rejouable). */
export class OfflineError extends Error {
  readonly code = 'OFFLINE';
  readonly status = 0;
  constructor(message = 'Vous êtes hors ligne : cette action sera possible au retour d’Internet. Ce que vous avez saisi reste à l’écran.') {
    super(message);
    this.name = 'OfflineError';
  }
}

/** Écriture gardée sur l'appareil : elle partira seule au retour d'Internet. L'écran la traite comme réussie. */
export class OfflineQueuedError extends Error {
  readonly code = 'OFFLINE_QUEUED';
  readonly status = 0;
  constructor(label: string) {
    super(`Hors ligne : ${label.toLowerCase()} gardé sur cet appareil, envoyé au retour d’Internet.`);
    this.name = 'OfflineQueuedError';
  }
}

export const isOfflineQueued = (error: unknown) => (error as { code?: unknown } | null)?.code === 'OFFLINE_QUEUED';
export const isOfflineError = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'OFFLINE' || code === 'OFFLINE_QUEUED';
};

/** Échec réseau d'un appel (pas une réponse d'erreur du service, ni un délai dépassé). */
export function isNetworkFailure(error: unknown) {
  return error instanceof TypeError || (error instanceof Error && error.name === 'NetworkError');
}

// ---------------------------------------------------------------------------------------------------------------------
// État du réseau
// ---------------------------------------------------------------------------------------------------------------------

export interface NetworkState {
  online: boolean;
  /** Écritures en attente pour le compte courant. */
  pending: number;
  /** Dernier envoi groupé au retour d'Internet (pour le témoin « Connexion rétablie »). */
  lastSync: { at: number; sent: number; failed: number } | null;
}

let state: NetworkState = { online: typeof navigator === 'undefined' ? true : navigator.onLine, pending: 0, lastSync: null };
const listeners = new Set<() => void>();
let currentOwner: string | null = null;

/** Retour d'Internet (événement de l'appareil ou premier appel réussi après une coupure). */
export const backOnlineEvent = 'linguacap:back-online';

function update(patch: Partial<NetworkState>) {
  const next = { ...state, ...patch };
  if (next.online === state.online && next.pending === state.pending && next.lastSync === state.lastSync) return;
  const returned = !state.online && next.online;
  state = next;
  listeners.forEach((listener) => listener());
  if (returned && typeof window !== 'undefined') window.dispatchEvent(new Event(backOnlineEvent));
}

export const networkState = () => state;
export function onNetworkChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useNetwork(): NetworkState {
  return useSyncExternalStore(onNetworkChange, networkState, networkState);
}

/** Hors ligne : l'appareil le dit, ou un appel vient d'échouer faute de réseau (jusqu'à la prochaine réussite). */
export const isOfflineNow = () => !state.online || deviceOffline();
/**
 * L'appareil se dit sans réseau : inutile d'essayer. Après un simple échec d'appel, en revanche, chaque appel retente le
 * réseau (la première réussite rétablit l'état).
 */
export const deviceOffline = () => typeof navigator !== 'undefined' && !navigator.onLine;
export function noteOnline() { if (!state.online && (typeof navigator === 'undefined' || navigator.onLine)) update({ online: true }); }
export function noteOffline() { update({ online: false }); }
export function noteSynced(sent: number, failed: number) { update({ lastSync: { at: Date.now(), sent, failed } }); }

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => update({ online: true }));
  window.addEventListener('offline', () => update({ online: false }));
}

// ---------------------------------------------------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------------------------------------------------

let opening: Promise<IDBDatabase | null> | null = null;

function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(READS)) db.createObjectStore(READS, { keyPath: 'key' }).createIndex('owner', 'owner');
        if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX, { keyPath: 'id', autoIncrement: true }).createIndex('owner', 'owner');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, work: (objects: IDBObjectStore) => Promise<T> | T): Promise<T | null> {
  const db = await database();
  if (!db) return null;
  try {
    const transaction = db.transaction(store, mode);
    // Fin de la transaction suivie dès son ouverture : elle peut se terminer avant la fin de `work`.
    const completion = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    const result = await work(transaction.objectStore(store));
    await completion;
    return result;
  } catch {
    return null;
  }
}

const readKey = (owner: string, path: string) => `${owner}|${path}`;

/** Garde une lecture réussie (hors de la réponse : jamais bloquant). */
export async function rememberRead(owner: string, path: string, body: unknown) {
  if (body === undefined) return;
  try {
    if (JSON.stringify(body).length > MAX_READ_CHARS) return;
  } catch {
    return;
  }
  await run(READS, 'readwrite', (objects) => { objects.put({ key: readKey(owner, path), owner, path, at: Date.now(), body } satisfies StoredRead); });
  prune(owner);
}

let pruning = false;
function prune(owner: string) {
  if (pruning) return;
  pruning = true;
  void run(READS, 'readwrite', async (objects) => {
    const all = await done(objects.index('owner').getAll(owner)) as StoredRead[];
    if (all.length <= MAX_READS) return;
    all.sort((a, b) => a.at - b.at).slice(0, all.length - MAX_READS).forEach((item) => objects.delete(item.key));
  }).finally(() => { pruning = false; });
}

export async function recallRead(owner: string, path: string): Promise<StoredRead | null> {
  return run(READS, 'readonly', async (objects) => (await done(objects.get(readKey(owner, path))) as StoredRead | undefined) ?? null);
}

/** Déconnexion : les lectures du compte quittent l'appareil (les écritures en attente restent pour son retour). */
export async function forgetOfflineReads(owner: string) {
  await run(READS, 'readwrite', async (objects) => {
    const keys = await done(objects.index('owner').getAllKeys(owner));
    keys.forEach((key) => objects.delete(key));
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// File des écritures
// ---------------------------------------------------------------------------------------------------------------------

export async function queueWrite(item: Omit<QueuedWrite, 'id' | 'createdAt'>) {
  await run(OUTBOX, 'readwrite', async (objects) => {
    let body = item.body;
    if (item.replace) {
      const mine = await done(objects.index('owner').getAll(item.owner)) as QueuedWrite[];
      const same = mine.filter((entry) => entry.path === item.path && entry.method === item.method && entry.id !== undefined);
      const plain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
      if (plain(body)) body = Object.assign({}, ...same.map((entry) => entry.body).filter(plain), body);
      same.forEach((entry) => objects.delete(entry.id as number));
    }
    objects.add({ ...item, body, createdAt: new Date().toISOString() });
  });
  await refreshPending(item.owner);
}

export async function queuedWrites(owner: string): Promise<QueuedWrite[]> {
  const list = await run(OUTBOX, 'readonly', (objects) => done(objects.index('owner').getAll(owner)) as Promise<QueuedWrite[]>);
  return (list ?? []).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}

async function dropWrite(id: number) {
  await run(OUTBOX, 'readwrite', (objects) => { objects.delete(id); });
}

/** Compte courant : le témoin montre ses écritures en attente. */
export async function setOfflineOwner(owner: string | null) {
  currentOwner = owner;
  if (owner) await refreshPending(owner);
  else update({ pending: 0 });
}

async function refreshPending(owner: string) {
  if (owner !== currentOwner) return;
  update({ pending: (await queuedWrites(owner)).length });
}

let flushing: Promise<{ sent: number; failed: number }> | null = null;

/**
 * Envoie les écritures en attente d'un compte, dans l'ordre. Réseau absent ou service indisponible (5xx, 401) : arrêt,
 * nouvel essai plus tard. Refus du service (4xx) : l'écriture est abandonnée et comptée dans `failed`.
 */
export function flushOutbox(owner: string, send: (item: QueuedWrite) => Promise<void>): Promise<{ sent: number; failed: number }> {
  flushing ??= (async () => {
    let sent = 0;
    let failed = 0;
    try {
      for (const item of await queuedWrites(owner)) {
        try {
          await send(item);
          sent += 1;
        } catch (error) {
          const status = (error as { status?: unknown } | null)?.status;
          if (typeof status === 'number' && status >= 400 && status < 500 && ![401, 408, 429].includes(status)) {
            failed += 1;
          } else {
            break;
          }
        }
        if (item.id !== undefined) await dropWrite(item.id);
      }
    } finally {
      await refreshPending(owner);
      flushing = null;
    }
    if (sent || failed) noteSynced(sent, failed);
    return { sent, failed };
  })();
  return flushing;
}

/** Écritures en attente d'une adresse (messages écrits hors ligne d'un fil), relues à chaque changement de la file. */
export function useQueuedWrites(owner: string | null, path: string): QueuedWrite[] {
  const { pending, lastSync } = useNetwork();
  const [list, setList] = useState<QueuedWrite[]>([]);
  useEffect(() => {
    let active = true;
    if (!owner) { setList([]); return undefined; }
    void queuedWrites(owner).then((all) => { if (active) setList(all.filter((item) => item.path === path)); });
    return () => { active = false; };
  }, [owner, path, pending, lastSync]);
  return list;
}
