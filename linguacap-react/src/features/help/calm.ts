/**
 * Moments calmes et bulle unique (EVO-119 aide contextuelle, EVO-127 avis facultatifs).
 *
 * - Jamais pendant une séance, un exercice, un examen, un exercice au micro, une vidéo du Ciné-club, un jeu ni une
 *   fenêtre ouverte : écrans d'activité reconnus à leur adresse (`busyRoutes`), fenêtres modales et feuilles ouvertes
 *   (`dialog[open]`, `[aria-modal="true"]`), son ou vidéo en lecture, plein écran, et toute activité qui se déclare par
 *   `useBusyActivity()` (un jeu, un quiz en direct : `data-lc-busy` sur la racine du document).
 * - Une seule bulle à la fois : l'aide et les invitations à donner son avis prennent la place par `claimBubble`.
 * - Usage des fonctionnalités sur cet appareil (`noteUsage`, `usageOf`) : ordre des aides (les moins utilisées d'abord)
 *   et première utilisation d'une fonctionnalité (invitation à donner son avis). Gardé par compte dans ce navigateur.
 */
import { useEffect, useState } from 'react';

/** Écrans d'activité : séance, diagnostic, examens, entraînements, leçon de la bibliothèque, Ciné-club, cartes, jeux. */
export const busyRoutes: readonly RegExp[] = [
  /^\/espace\/seance\//,
  /^\/espace\/diagnostic/,
  /^\/espace\/evaluation\//,
  /^\/espace\/accueil/,
  /^\/espace\/bibliotheque\/entrainement\//,
  /^\/espace\/bibliotheque\/[^/]+\/[^/]+/,
  /^\/espace\/cine\/[^/]+\/[^/]+/,
  /^\/espace\/exercices\/[^/]+\/blancs\/[^/]+/,
  /^\/espace\/exercices\/[^/]+\/certification\/[^/]+\/[^/]+/,
  /^\/espace\/exercices\/[^/]+\/(?!certification\/|blancs\/)[^/]+\/[^/]+/,
  /^\/espace\/cartes/,
  /^\/espace\/(jeux|quiz)(\/|$)/,
];

export const isBusyRoute = (pathname: string) => busyRoutes.some((pattern) => pattern.test(pathname));

/**
 * Clé qui laisse un parcours automatisé (tests, recette) voir les bulles : `localStorage['linguacap-bulles']` vaut `1`
 * (toutes), `aide` (aide contextuelle seulement) ou `avis` (demandes d'avis seulement).
 */
export const AUTOMATED_OPT_IN = 'linguacap-bulles';
/**
 * Navigateur piloté (Playwright : `navigator.webdriver`) : pas de bulle flottante, pour ne couvrir aucun bouton des
 * parcours automatisés, sauf s'ils la demandent (`AUTOMATED_OPT_IN`).
 */
export function automatedBrowser(kind: 'aide' | 'avis'): boolean {
  if (typeof navigator === 'undefined' || !navigator.webdriver) return false;
  try {
    const value = window.localStorage.getItem(AUTOMATED_OPT_IN);
    return value !== '1' && value !== kind;
  } catch { return true; }
}

const BUSY_ATTRIBUTE = 'data-lc-busy';

/** Une fenêtre, une feuille, un son ou une vidéo en cours, le plein écran, ou une activité déclarée. */
export function busyScreen(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.documentElement.hasAttribute(BUSY_ATTRIBUTE)) return true;
  if (document.fullscreenElement) return true;
  if (document.querySelector('dialog[open], [aria-modal="true"], .acc-journey-boot, .ws-sidebar.is-open, .ws-menu-panel')) return true;
  for (const media of document.querySelectorAll<HTMLMediaElement>('audio, video')) {
    if (!media.paused && !media.ended) return true;
  }
  return document.visibilityState === 'hidden';
}

/** Moment calme : ni écran d'activité, ni fenêtre ouverte, ni lecture en cours. */
export const isCalm = (pathname: string) => !isBusyRoute(pathname) && !busyScreen();

let busyCount = 0;
/** Une activité en cours (jeu, quiz en direct…) : aucune bulle tant que `active` est vrai. */
export function useBusyActivity(active = true) {
  useEffect(() => {
    if (!active) return undefined;
    busyCount += 1;
    document.documentElement.setAttribute(BUSY_ATTRIBUTE, '');
    return () => {
      busyCount = Math.max(0, busyCount - 1);
      if (!busyCount) document.documentElement.removeAttribute(BUSY_ATTRIBUTE);
    };
  }, [active]);
}

/**
 * Vrai quand l'écran est calme depuis `delayMs` (relu chaque seconde ; repart de zéro à chaque changement d'écran),
 * puis faux dès qu'il ne l'est plus (fenêtre ouverte, lecture lancée).
 */
export function useCalmMoment(pathname: string, delayMs: number, enabled = true): boolean {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    setCalm(false);
    if (!enabled) return undefined;
    let since: number | null = null;
    const check = () => {
      if (!isCalm(pathname)) { since = null; setCalm(false); return; }
      since ??= Date.now();
      if (Date.now() - since >= delayMs) setCalm(true);
    };
    check();
    const timer = window.setInterval(check, 1000);
    return () => window.clearInterval(timer);
  }, [pathname, delayMs, enabled]);
  return calm;
}

// ——— Une seule bulle à la fois ———

let owner: string | null = null;
/** Bulle refermée : la suivante attend un peu, pour ne pas enchaîner deux bulles sur le même écran. */
let releasedBy: { name: string; at: number } | null = null;
const BETWEEN_BUBBLES_MS = 90_000;
const ownerListeners = new Set<() => void>();
/** Prend la place de la bulle ; faux si une autre bulle est affichée ou vient de se refermer. */
export function claimBubble(name: string): boolean {
  if (owner && owner !== name) return false;
  if (!owner && releasedBy && releasedBy.name !== name && Date.now() - releasedBy.at < BETWEEN_BUBBLES_MS) return false;
  owner = name;
  ownerListeners.forEach((listener) => listener());
  return true;
}
/** Rend la place ; `shown` faux : rien n'a été montré (la bulle suivante n'attend pas). */
export function releaseBubble(name: string, shown = true) {
  if (owner !== name) return;
  owner = null;
  if (shown) releasedBy = { name, at: Date.now() };
  ownerListeners.forEach((listener) => listener());
}
export const bubbleOwner = () => owner;
/** Propriétaire courant de la bulle (relu à chaque changement). */
export function useBubbleOwner(): string | null {
  const [value, setValue] = useState(owner);
  useEffect(() => {
    const listen = () => setValue(owner);
    ownerListeners.add(listen);
    listen();
    return () => { ownerListeners.delete(listen); };
  }, []);
  return value;
}

// ——— Usage des fonctionnalités sur cet appareil ———

export interface UsageEntry { first: string; count: number; last: string }
const usageKey = (userId: string) => `linguacap-usage:${userId}`;

function readUsage(userId: string): Record<string, UsageEntry> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(usageKey(userId)) ?? '{}') as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, UsageEntry> : {};
  } catch { return {}; }
}

/** Usage de chaque fonctionnalité (rubrique `profil.rubrique`) par ce compte, sur cet appareil. */
export const usageOf = (userId: string) => readUsage(userId);

/** Une utilisation de plus (une par jour au plus pour le compte des jours d'usage). */
export function noteUsage(userId: string, area: string, at = new Date()) {
  const usage = readUsage(userId);
  const day = at.toISOString().slice(0, 10);
  const entry = usage[area];
  if (entry?.last === day) return;
  usage[area] = { first: entry?.first ?? at.toISOString(), count: (entry?.count ?? 0) + 1, last: day };
  try { window.localStorage.setItem(usageKey(userId), JSON.stringify(usage)); } catch { /* stockage plein : sans conséquence */ }
}

/**
 * Rubrique d'usage d'une adresse de l'espace, selon le profil : cartes, Ciné-club, messages, planning, examens blancs,
 * certificats, statistiques… ; null pour un écran sans fonctionnalité propre.
 */
export function usageAreaOf(pathname: string, search: string, profile: 'learner' | 'teacher' | 'follower' | 'admin'): string | null {
  const path = pathname.replace(/\/+$/, '');
  if (profile === 'learner') {
    if (path === '/espace/cartes') return 'learner.cartes';
    if (/^\/espace\/cine\//.test(path) || (path === '/espace/bibliotheque' && /[?&]vue=cine/.test(search))) return 'learner.cine';
    if (path === '/espace/messages') return 'learner.messages';
    if (path === '/espace/planning') return 'learner.planning';
    if (/^\/espace\/exercices\/[^/]+\/blancs\//.test(path)) return 'learner.examens-blancs';
    if (/^\/espace\/exercices/.test(path)) return 'learner.exercices';
    if (path === '/espace/profil' && /[?&]onglet=certificats/.test(search)) return 'learner.certificats';
    // EVO-152 : « Mes progrès » garde les zones des deux anciennes pages, selon l'onglet.
    if (path === '/espace/progres') return /[?&]onglet=resultats/.test(search) ? 'learner.resultats' : 'learner.statistiques';
    if (path === '/espace/statistiques') return 'learner.statistiques';
    if (path === '/espace/mots') return 'learner.mots';
    if (path === '/espace/resultats') return 'learner.resultats';
    if (path === '/espace/bibliotheque') return 'learner.bibliotheque';
    if (path === '/espace/contrat') return 'learner.contrat';
    if (path === '/espace/professeurs') return 'learner.professeurs';
    if (path === '/espace/ecole') return 'learner.ecole';
    if (path === '/espace/questions') return 'learner.questions';
    if (/^\/espace\/(jeux|quiz)(\/|$)/.test(path)) return 'learner.jeux';
    return null;
  }
  if (profile === 'teacher' || profile === 'admin') {
    const prefix = profile;
    if (path === '/espace/eleves') return `${prefix}.eleves`;
    if (/^\/espace\/eleves\/[^/]+$/.test(path)) return `${prefix}.fiche-eleve`;
    if (/^\/espace\/corrections/.test(path)) return `${prefix}.corrections`;
    if (path === '/espace/messages') return `${prefix}.messages`;
    if (path === '/espace/questions') return `${prefix}.questions`;
    if (/^\/espace\/ressources/.test(path)) return profile === 'teacher' ? 'teacher.ressources' : null;
    if (path === '/espace/invitations') return profile === 'teacher' ? 'teacher.invitations' : null;
    if (path === '/espace/ecole') return profile === 'teacher' ? 'teacher.ecole' : null;
    if (path === '/espace/contrats') return `${prefix}.contrats`;
    if (path === '/espace/alertes') return profile === 'teacher' ? 'teacher.alertes' : null;
    if (profile === 'admin') {
      if (path === '/espace/utilisateurs') return 'admin.comptes';
      if (/^\/espace\/catalogue/.test(path)) return 'admin.catalogue';
      if (path === '/espace/indicateurs') return 'admin.indicateurs';
      if (path === '/espace/journal') return 'admin.journal';
      if (path === '/espace/ecoles') return 'admin.ecoles';
      if (/^\/espace\/signalements/.test(path)) return 'admin.signalements';
      if (path === '/espace/avis') return 'admin.avis-notes';
    }
    return null;
  }
  if (path === '/espace/messages') return 'follower.messages';
  if (/^\/espace\/suivi\/[^/]+$/.test(path)) return 'follower.synthese';
  return null;
}
