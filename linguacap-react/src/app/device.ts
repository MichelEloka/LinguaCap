/**
 * Appareil de poche : téléphone, tablette ou application installée. Sert à la présence (EVO-081) : hors ligne dès que
 * l'application passe en arrière-plan.
 */
export function isHandheld(): boolean {
  if (typeof window === 'undefined') return false;
  if (isInstalledApp()) return true;
  const mobileHint = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true;
  if (mobileHint || /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Tablet/i.test(navigator.userAgent)) return true;
  // iPad récent : il se présente comme un Mac, mais avec un écran tactile.
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  // Écran tactile sans souris ni pavé (tablette Android en mode « ordinateur ») ; un portable tactile n'en est pas un.
  return window.matchMedia?.('(pointer: coarse)').matches === true && window.matchMedia?.('(any-pointer: fine)').matches !== true;
}

const installedKey = 'linguacap.installed-app';

/**
 * Application installée (EVO-077, revu par EVO-084) : appli Android (activité web de confiance, ou l'onglet qu'elle
 * ouvre sans navigateur compatible), application installée depuis le navigateur (affichage `standalone` du manifeste)
 * ou écran d'accueil d'iPhone. La vitrine n'y est jamais montrée. Dans un navigateur, même sur téléphone ou tablette,
 * elle reste l'adresse d'accueil. L'appli Android ne se signale qu'à sa première page (`android-app://` en
 * provenance) : c'est retenu pour la session de l'onglet. Le plein écran (vidéo, F11) ne compte pas.
 */
export function isInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;
  const installed = window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
    || document.referrer.startsWith('android-app://');
  try {
    if (installed) sessionStorage.setItem(installedKey, '1');
    return installed || sessionStorage.getItem(installedKey) === '1';
  } catch {
    return installed;
  }
}

/** Adresse d'arrivée hors session : la connexion dans l'application installée, la vitrine dans un navigateur. */
export function entryPath(): string {
  return isInstalledApp() ? '/connexion' : '/';
}
