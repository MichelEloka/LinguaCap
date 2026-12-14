import { useEffect, useState } from 'react';

const reducedQuery = '(prefers-reduced-motion: reduce)';

/** Vrai quand l'utilisateur a demandé de réduire les animations (lecture ponctuelle). */
export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.(reducedQuery).matches === true;
}

/** Requête média suivie en direct (vrai quand elle correspond). */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true);
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return;
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Même réglage que `prefersReducedMotion`, suivi en direct pour les composants qui en dépendent au rendu. */
export function useReducedMotion() {
  return useMediaQuery(reducedQuery);
}

/** Cible clavier qui gère déjà Entrée ou les chiffres (champ de saisie, bouton, lien…). */
export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range'].includes(target.type);
  return false;
}
