/**
 * Appareil de poche (EVO-077) : téléphone, tablette ou application installée. La vitrine n'y est jamais montrée :
 * l'adresse d'accueil mène à la connexion (le Worker fait de même avant même de servir la page).
 */
export function isHandheld(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return true;
  const mobileHint = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true;
  if (mobileHint || /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Tablet/i.test(navigator.userAgent)) return true;
  // iPad récent : il se présente comme un Mac, mais avec un écran tactile.
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  // Écran tactile sans souris ni pavé (tablette Android en mode « ordinateur ») ; un portable tactile garde sa vitrine.
  return window.matchMedia?.('(pointer: coarse)').matches === true && window.matchMedia?.('(any-pointer: fine)').matches !== true;
}

/** Adresse d'arrivée hors session : la vitrine sur ordinateur, la connexion sur téléphone et tablette. */
export function entryPath(): string {
  return isHandheld() ? '/connexion' : '/';
}
