/*
 * Accueil plein écran affiché ou non.
 *
 * Un accueil (`JourneyShell`) est une fenêtre modale native : ouvert après une autre fenêtre modale, il la recouvre et la
 * rend inaccessible jusqu'à sa propre fermeture (dans la couche supérieure du navigateur, la dernière fenêtre ouverte
 * passe devant, quel que soit l'ordre dans la page). Ce que l'espace propose d'office (« Préparer cet appareil ») lit donc
 * ce signal et attend la fin de l'accueil ; les textes juridiques, eux, passent avant tout écran du compte (voir
 * `ConnectedPage`).
 */
import { useSyncExternalStore } from 'react';

let open = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function notify() {
  listeners.forEach((listener) => listener());
}

/** À l'ouverture d'un accueil plein écran ; la fonction renvoyée signale sa fermeture (une seule fois). */
export function announceJourney(): () => void {
  open += 1;
  notify();
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    open -= 1;
    notify();
  };
}

/** Vrai tant qu'un accueil plein écran est affiché. */
export function useJourneyOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open > 0, () => false);
}
