/**
 * Avis que l'écran ouvert montre déjà lui-même (EVO-146) : pas de vignette en double, l'avis reste dans la cloche.
 * Exemple : défi en direct refusé ou sans réponse, affiché en grand sur l'écran d'attente du lanceur (EVO-151).
 *
 * L'écran déclare les genres d'avis qu'il affiche tant qu'il est ouvert (`useShownOnScreen`) ; NotificationToasts les
 * écarte (`shownOnScreen`). Les conversations ouvertes ont leur propre règle (NotificationToasts, `isOpen`).
 */
import { useEffect } from 'react';

const shown = new Map<string, number>();

/** Tant que l'écran est monté (et `active`), les avis de ces genres ne font pas de vignette. */
export function useShownOnScreen(kinds: readonly string[], active = true) {
  const key = kinds.join(',');
  useEffect(() => {
    if (!active || !key) return;
    const list = key.split(',');
    for (const kind of list) shown.set(kind, (shown.get(kind) ?? 0) + 1);
    return () => {
      for (const kind of list) {
        const left = (shown.get(kind) ?? 1) - 1;
        if (left > 0) shown.set(kind, left); else shown.delete(kind);
      }
    };
  }, [key, active]);
}

/** Vrai si un écran ouvert montre déjà les avis de ce genre. */
export const shownOnScreen = (kind: string) => shown.has(kind);
