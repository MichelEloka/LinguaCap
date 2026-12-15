/**
 * Lectures partagées des cartes de révision : compteurs (GET /learning/cards/summary), relus à chaque révision
 * (`cardsChangedEvent`), au retour sur l'onglet et au changement d'écran, pour que l'accueil, la pastille et la fiche
 * du professeur reflètent l'état réel sans attendre.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { requestApi } from '../../integration/api';
import { cardsChangedEvent, type CardsOverview } from '../../integration/cards';
import { useLiveSignal } from '../../integration/live';

export function errorText(error: unknown) {
  return error instanceof Error && error.name !== 'TimeoutError' && error.message ? error.message : 'Le service est momentanément indisponible. Réessayez.';
}

/**
 * Relance `reload` quand l'onglet redevient visible et quand une carte change (révision, réglages) : ici, sur un autre
 * appareil ou par l'équipe (signal temps réel `cards`, EVO-080).
 */
export function useLiveRefresh(reload: () => void, enabled = true, learner?: string | null) {
  useLiveSignal(['cards'], reload, { learner: learner ?? null, enabled, minGapMs: 3000 });
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    if (!enabled) return;
    const onChange = () => latest.current();
    const onVisible = () => { if (document.visibilityState === 'visible') latest.current(); };
    window.addEventListener(cardsChangedEvent, onChange);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(cardsChangedEvent, onChange);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);
}

/**
 * Compteurs et statistiques de cartes (l'élève connecté, ou `learnerId` pour son professeur ou son correcteur).
 * `overview` vaut null pendant le premier chargement ; une relecture garde l'affichage précédent.
 */
export function useCardsOverview(token: string, learnerId?: string, live = true) {
  const [overview, setOverview] = useState<CardsOverview | null>(null);
  const [failure, setFailure] = useState('');
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    const read = learnerId
      ? requestApi<CardsOverview>(`/learning/cards/summary?learnerId=${encodeURIComponent(learnerId)}`, token)
      : requestApi<CardsOverview>('/learning/cards/summary', token);
    read.then(
      (data) => { if (active) { setOverview(data); setFailure(''); } },
      (error: unknown) => { if (active) setFailure(errorText(error)); },
    );
    return () => { active = false; };
  }, [token, learnerId, tick]);
  useLiveRefresh(reload, live, learnerId);
  return { overview, failure, reload };
}

/** « 1 carte », « 3 cartes ». */
export function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count > 1 ? many : one}`;
}

/** Durée estimée d'une série : environ 20 secondes par carte, arrondie à la minute (au moins 1). */
export function estimateMinutes(cards: number) {
  return Math.max(1, Math.round((cards * 20) / 60));
}
