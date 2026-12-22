/**
 * Copie partagée de « Mes retours » (GET /feedback/me) entre les écrans ouverts pendant la session : une seule lecture,
 * mise à jour après une note ou un avis. Décisions d'invitation à noter (POST /feedback/prompts) gardées pour la page :
 * un écran remonté (double rendu de développement, retour arrière) ne redemande pas et ne perd pas l'invitation montrée.
 */
import { useEffect, useState } from 'react';
import { useLiveSignal } from '../../integration/live';
import {
  askPrompt, fetchMyFeedback, type FeedbackItem, type FeedbackOccasion, type MyFeedback, type PromptDecision, type Rating,
  type RatingTarget,
} from '../../integration/feedback';
import { errorText } from '../exchanges/common';

let shared: { token: string; promise: Promise<MyFeedback> } | null = null;
const listeners = new Set<(value: MyFeedback) => void>();

export function loadMyFeedback(token: string, fresh = false): Promise<MyFeedback> {
  if (!shared || shared.token !== token || fresh) {
    const promise = fetchMyFeedback(token);
    shared = { token, promise };
    promise.catch(() => { if (shared?.promise === promise) shared = null; });
  }
  return shared.promise;
}

function publish(token: string, value: MyFeedback) {
  shared = { token, promise: Promise.resolve(value) };
  listeners.forEach((listener) => listener(value));
}

/** Enregistre une note rendue par le service (et son commentaire, relu ensuite). */
export async function rememberRating(token: string, rating: Rating) {
  const current = await loadMyFeedback(token).catch(() => null);
  if (!current) return;
  const others = current.ratings.filter((item) => !(item.targetKind === rating.targetKind && item.targetRef === rating.targetRef));
  publish(token, { ...current, ratings: [rating, ...others] });
  // Un commentaire crée ou modifie un avis : la liste « Mes avis » est relue.
  if (rating.feedbackId) loadMyFeedback(token, true).then((value) => publish(token, value), () => undefined);
}

export async function rememberItem(token: string, item: FeedbackItem) {
  const current = await loadMyFeedback(token).catch(() => null);
  if (!current) return;
  publish(token, { ...current, items: [item, ...current.items.filter((entry) => entry.id !== item.id)] });
}

export function useMyFeedback(token: string, enabled = true) {
  const [value, setValue] = useState<MyFeedback | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useLiveSignal(['feedback'], () => setReload((count) => count + 1), { enabled });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setError('');
    loadMyFeedback(token, reload > 0).then((result) => { if (active) setValue(result); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    const listen = (result: MyFeedback) => { if (active) setValue(result); };
    listeners.add(listen);
    return () => { active = false; listeners.delete(listen); };
  }, [token, enabled, reload]);
  return { value, error, retry: () => setReload((count) => count + 1) };
}

/** Note déjà donnée à ce contenu (null si aucune, undefined pendant la lecture). */
export function useMyRating(token: string, target: Pick<RatingTarget, 'kind' | 'ref'>, enabled = true): Rating | null | undefined {
  const { value } = useMyFeedback(token, enabled);
  if (!value) return undefined;
  return value.ratings.find((item) => item.targetKind === target.kind && item.targetRef === target.ref) ?? null;
}

/** Contenu d'une invitation ; `occasion` et `game` : demande facultative (EVO-127). */
export type PromptTarget = { kind: RatingTarget['kind'] | 'nps'; ref?: string; occasion?: FeedbackOccasion; game?: string };
interface CachedDecision { decision: Promise<PromptDecision>; users: number; timer: ReturnType<typeof setTimeout> | null }

/**
 * Décisions gardées tant qu'une carte les montre, puis oubliées 2 s après (le double montage de React en développement
 * et un changement de mise en page réutilisent la même) : ensuite, le service redevient seul juge (il ne repose jamais
 * la question d'un contenu déjà proposé).
 */
const decisions = new Map<string, CachedDecision>();
const FORGET_AFTER = 2000;
const decisionKey = (token: string, target: PromptTarget) =>
  `${token}|${target.kind}|${target.ref ?? ''}|${target.occasion ?? ''}|${target.game ?? ''}`;
const noDecision: PromptDecision = { ask: false, promptKey: null, retryAfter: null };
const noPrompt = (): Promise<PromptDecision> => Promise.resolve(noDecision);

function forgetLater(key: string, cached: CachedDecision) {
  if (cached.timer) clearTimeout(cached.timer);
  cached.timer = setTimeout(() => { if (decisions.get(key) === cached && cached.users <= 0) decisions.delete(key); }, FORGET_AFTER);
}

/** Faut-il inviter à noter ce contenu maintenant ? Une seule question par contenu ; un échec ne montre rien. */
export function promptDecision(token: string, target: PromptTarget): Promise<PromptDecision> {
  const key = decisionKey(token, target);
  let cached = decisions.get(key);
  if (!cached) {
    const decision = askPrompt(token, target.kind === 'nps' ? { targetKind: 'nps' } : {
      targetKind: target.kind, targetRef: target.ref,
      ...(target.occasion ? { occasion: target.occasion } : {}), ...(target.game ? { game: target.game } : {}),
    }).then((value) => ({ ...value, retryAfter: value.retryAfter ?? null }), () => noDecision);
    cached = { decision, users: 0, timer: null };
    decisions.set(key, cached);
    forgetLater(key, cached);
  }
  return cached.decision;
}

/** Invitation close (note envoyée, « Plus tard », « Ne plus demander ») : plus montrée, même si la carte se remonte. */
export function settlePrompt(token: string, target: PromptTarget) {
  const key = decisionKey(token, target);
  const cached = decisions.get(key) ?? { decision: noPrompt(), users: 0, timer: null };
  cached.decision = noPrompt();
  decisions.set(key, cached);
  if (cached.users <= 0) forgetLater(key, cached);
}

/** Décision du service pour cette invitation (null pendant la lecture ou sans contenu). */
export function usePrompt(token: string, target: PromptTarget | null): PromptDecision | null {
  const [decision, setDecision] = useState<PromptDecision | null>(null);
  const key = target ? `${target.kind}|${target.ref ?? ''}|${target.occasion ?? ''}|${target.game ?? ''}` : '';
  useEffect(() => {
    if (!target) { setDecision(null); return; }
    let active = true;
    const cacheKey = decisionKey(token, target);
    promptDecision(token, target).then((value) => { if (active) setDecision(value); });
    const cached = decisions.get(cacheKey);
    if (cached) {
      cached.users += 1;
      if (cached.timer) { clearTimeout(cached.timer); cached.timer = null; }
    }
    return () => {
      active = false;
      if (cached) {
        cached.users -= 1;
        if (cached.users <= 0) forgetLater(cacheKey, cached);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, key]);
  return decision;
}

/** Invitation à noter : `true` quand le service la montre maintenant. */
export function usePromptDecision(token: string, target: PromptTarget | null): boolean {
  return usePrompt(token, target)?.ask === true;
}

// ——— Demandes à reposer plus tard sur cet appareil (EVO-127) ———

/**
 * Demande remise à plus tard (« Plus tard ») ou écartée parce qu'une autre a déjà eu lieu ce jour-là : gardée sur cet
 * appareil avec son contenu, puis reposée par l'hôte des demandes (FeedbackAsk) à sa date, à un moment calme.
 */
export interface DeferredPrompt { target: RatingTarget; occasion?: FeedbackOccasion; game?: string; question?: string; retryAfter: string }
const deferredKey = (userId: string) => `linguacap-avis-reportes:${userId}`;
const DEFERRED_MAX = 20;

export function deferredPrompts(userId: string): DeferredPrompt[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(deferredKey(userId)) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((item): item is DeferredPrompt => typeof item === 'object' && item !== null
      && typeof (item as DeferredPrompt).retryAfter === 'string' && typeof (item as DeferredPrompt).target?.ref === 'string') : [];
  } catch { return []; }
}

const sameTarget = (a: DeferredPrompt, b: Pick<DeferredPrompt, 'target' | 'occasion' | 'game'>) =>
  a.target.kind === b.target.kind && a.target.ref === b.target.ref && (a.occasion ?? '') === (b.occasion ?? '') && (a.game ?? '') === (b.game ?? '');

function saveDeferred(userId: string, list: DeferredPrompt[]) {
  try { window.localStorage.setItem(deferredKey(userId), JSON.stringify(list.slice(-DEFERRED_MAX))); } catch { /* stockage plein */ }
}

/** Garde (ou met à jour) une demande à reposer à `retryAfter`. */
export function deferPrompt(userId: string, item: DeferredPrompt) {
  saveDeferred(userId, [...deferredPrompts(userId).filter((entry) => !sameTarget(entry, item)), item]);
}

/** Oublie une demande (notée, retirée, ou que le service ne repose plus). */
export function forgetDeferred(userId: string, item: Pick<DeferredPrompt, 'target' | 'occasion' | 'game'>) {
  saveDeferred(userId, deferredPrompts(userId).filter((entry) => !sameTarget(entry, item)));
}
