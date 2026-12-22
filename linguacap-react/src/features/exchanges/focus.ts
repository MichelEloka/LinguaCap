/**
 * Écrans « concentrés » (EVO-146) : séance, exercice, examen, exercice au micro, partie, quiz en direct, lecteur du
 * Ciné-club. Pendant qu'un tel écran est affiché, aucune vignette de notification ne s'affiche et la cloche ne s'anime
 * pas ; ce qui arrive est compté, puis annoncé en une seule vignette à la sortie (« Pendant votre séance :
 * 3 notifications »). La cloche, elle, reste à jour.
 *
 * Un écran se déclare concentré par le crochet `useFocusMode(genre, actif)` : actif par défaut, faux pour un écran qui ne
 * l'est qu'à certains moments (salle d'attente d'une partie, résultats d'un examen). Plusieurs écrans peuvent l'être à la
 * fois (un exercice dans une séance) : la sortie est annoncée quand le dernier se retire, sous le genre du premier.
 */
import { useEffect, useSyncExternalStore } from 'react';

export type FocusKind = 'seance' | 'exercice' | 'examen' | 'test' | 'micro' | 'partie' | 'quiz' | 'cine';

/** « Pendant … : N notifications ». */
export const focusLabels: Record<FocusKind, string> = {
  seance: 'votre séance',
  exercice: 'votre exercice',
  examen: 'votre examen',
  test: 'votre test de positionnement',
  micro: 'votre exercice au micro',
  partie: 'votre partie',
  quiz: 'le quiz',
  cine: 'la séquence du Ciné-club',
};

const active = new Map<symbol, FocusKind>();
const listeners = new Set<() => void>();
let snapshot: FocusKind | null = null;

function publish() {
  snapshot = active.size ? [...active.values()][0] : null;
  listeners.forEach((listener) => listener());
}

/** Déclare un écran concentré tant que la fonction rendue n'est pas appelée. */
export function enterFocus(kind: FocusKind): () => void {
  const key = Symbol(kind);
  active.set(key, kind);
  publish();
  return () => {
    if (!active.delete(key)) return;
    publish();
  };
}

/** Genre de l'écran concentré affiché (le premier déclaré), ou null. */
export function currentFocus(): FocusKind | null {
  return snapshot;
}

export function onFocusChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Écran concentré tant qu'il est monté et que `enabled` est vrai. */
export function useFocusMode(kind: FocusKind, enabled = true) {
  useEffect(() => (enabled ? enterFocus(kind) : undefined), [kind, enabled]);
}

/** Genre de l'écran concentré affiché, ou null (relu à chaque changement). */
export function useCurrentFocus(): FocusKind | null {
  return useSyncExternalStore(onFocusChange, currentFocus, () => null);
}
