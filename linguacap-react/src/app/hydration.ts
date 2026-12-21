/**
 * Reprise d'une page prérendue (EVO-107) : le premier rendu dans le navigateur doit reproduire exactement le HTML écrit
 * à la construction. Ce qui ne se sait que dans le navigateur (session de l'appareil, adresse complète, appareil) est
 * lu juste après la reprise, par un second rendu, au lieu de faire diverger le premier.
 */
import { useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';

const noSubscription = () => () => undefined;

/**
 * Racine de l'application, au prérendu comme dans le navigateur (même arbre des deux côtés) : la page masquée par
 * index.html (`data-boot`) est rendue visible juste avant d'être peinte, au premier rendu.
 */
export function BootReveal({ children }: { children: ReactNode }) {
  useLayoutEffect(() => { document.documentElement.removeAttribute('data-boot'); }, []);
  return children;
}

/** Faux au prérendu et pendant la reprise de la page ; vrai ensuite, et d'emblée lors d'un rendu ordinaire. */
export function useHydrated(): boolean {
  return useSyncExternalStore(noSubscription, () => true, () => false);
}

/** Valeur lue dans le navigateur (stable d'un appel à l'autre), remplacée par `server` au prérendu et pendant la reprise. */
export function useClientValue<T extends string | number | boolean | null>(read: () => T, server: T): T {
  return useSyncExternalStore(noSubscription, read, () => server);
}
