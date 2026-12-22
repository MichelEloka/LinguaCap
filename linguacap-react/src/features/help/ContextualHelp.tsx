/**
 * Aide contextuelle (EVO-119) : de temps en temps, une bulle montre où se trouve une fonctionnalité et à quoi elle sert,
 * en pointant l'élément concerné (lien de la navigation, menu du compte, cloche), ou en expliquant le chemin quand il
 * n'est pas à l'écran. Deux choix, gardés par compte sur le serveur : « Revoir l'aide plus tard » (elle revient dans
 * quelques jours) et « Je maîtrise déjà : ne plus revoir ».
 *
 * Une seule bulle à la fois (avec les invitations à donner son avis), au plus une par jour et par appareil, jamais pendant
 * une activité ni une fenêtre ouverte (calm.ts) ; d'abord les fonctionnalités les moins utilisées sur cet appareil. La
 * bulle n'enlève pas le focus : elle est annoncée aux lecteurs d'écran, ses boutons se rejoignent au clavier et Échap
 * la remet à plus tard. Sur téléphone, elle se place au-dessus de la barre du bas.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Lightbulb, X } from 'lucide-react';
import type { Profile } from '../../integration/api';
import { chooseHelpTip, fetchHelpState, helpTipDue, type HelpChoiceKind, type HelpState } from '../../integration/help';
import { automatedBrowser, claimBubble, noteUsage, releaseBubble, useBubbleOwner, useCalmMoment, usageAreaOf, usageOf } from './calm';
import { tipsFor, type HelpTip } from './help-tips';
import './help.css';

/** Délai de calme avant une bulle d'aide ; une page vue 10 s compte comme une utilisation. */
const CALM_DELAY_MS = 5_000;
const USE_AFTER_MS = 10_000;
/** Réglage du profil changé : l'espace relit l'aide (`detail` : le nouvel état). */
export const helpChangedEvent = 'linguacap:help-changed';

const dayKey = (userId: string) => `linguacap-aide-jour:${userId}`;
const localDay = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function shownToday(userId: string) {
  try { return window.localStorage.getItem(dayKey(userId)) === localDay(); } catch { return false; }
}
function markShown(userId: string) {
  try { window.localStorage.setItem(dayKey(userId), localDay()); } catch { /* stockage indisponible : une bulle de plus au pire */ }
}

const usageProfile = (profile: Profile) => (profile.role === 'staff' ? 'admin' : profile.role);

function visible(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  if (rect.bottom <= 0 || rect.right <= 0 || rect.top >= window.innerHeight || rect.left >= window.innerWidth) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity || '1') > 0.05;
}

/** Élément pointé et chemin à afficher : le lien s'il est à l'écran, sinon « Plus » sur téléphone, sinon rien. */
function locate(tip: HelpTip): { element: HTMLElement | null; viaMore: boolean } {
  if (tip.target?.nav) {
    const links = [...document.querySelectorAll(`.ws-tabbar a[href="${tip.target.nav}"], .ws-nav a[href="${tip.target.nav}"]`)];
    const shown = links.find(visible);
    if (shown) return { element: shown, viaMore: false };
    const more = document.querySelector('.ws-tabbar > button');
    if (links.length && visible(more)) return { element: more, viaMore: true };
  }
  if (tip.target?.selector) {
    const shown = [...document.querySelectorAll(tip.target.selector)].find(visible);
    if (shown) return { element: shown, viaMore: false };
  }
  return { element: null, viaMore: false };
}

interface Placement { style: CSSProperties; arrow: CSSProperties | null; side: 'right' | 'below' | 'above' | 'free' }
const BUBBLE_GAP = 12;

function place(target: HTMLElement | null, bubble: HTMLElement | null): Placement {
  const width = Math.min(340, window.innerWidth - 24);
  const height = bubble?.offsetHeight ?? 180;
  const clampX = (x: number) => Math.max(12, Math.min(window.innerWidth - width - 12, x));
  const clampY = (y: number) => Math.max(12, Math.min(window.innerHeight - height - 12, y));
  const tabbar = document.querySelector('.ws-tabbar');
  const bottomBar = visible(tabbar) ? tabbar.getBoundingClientRect().height : 0;
  if (!target) {
    return { style: { width, left: clampX(window.innerWidth - width - 24), top: clampY(window.innerHeight - height - 24 - bottomBar) }, arrow: null, side: 'free' };
  }
  const rect = target.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  if (rect.top > window.innerHeight - 140) {
    const left = clampX(centerX - width / 2);
    return { style: { width, left, top: clampY(rect.top - height - BUBBLE_GAP) }, arrow: { left: Math.max(16, Math.min(width - 16, centerX - left)) }, side: 'above' };
  }
  if (rect.right < window.innerWidth * 0.4 && rect.right + BUBBLE_GAP + width < window.innerWidth) {
    const top = clampY(centerY - 40);
    return { style: { width, left: rect.right + BUBBLE_GAP, top }, arrow: { top: Math.max(16, Math.min(height - 16, centerY - top)) }, side: 'right' };
  }
  const left = clampX(centerX - width / 2);
  return { style: { width, left, top: clampY(rect.bottom + BUBBLE_GAP) }, arrow: { left: Math.max(16, Math.min(width - 16, centerX - left)) }, side: 'below' };
}

/** Hôte de l'aide, monté une fois par l'espace (AccessPages). */
export function ContextualHelp({ token, profile }: { token: string; profile: Profile }) {
  const { pathname, search } = useLocation();
  const [state, setState] = useState<HelpState | null>(null);
  const [tip, setTip] = useState<HelpTip | null>(null);
  const [today, setToday] = useState(() => shownToday(profile.id));
  const owner = useBubbleOwner();

  // Une page vue 10 s compte comme une utilisation de sa fonctionnalité (sur cet appareil).
  useEffect(() => {
    const area = usageAreaOf(pathname, search, usageProfile(profile));
    if (!area) return undefined;
    const timer = window.setTimeout(() => noteUsage(profile.id, area), USE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [pathname, search, profile]);

  useEffect(() => {
    let active = true;
    fetchHelpState(token).then((value) => { if (active) setState(value); }, () => { /* service antérieur ou hors ligne : aucune aide */ });
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<HelpState>).detail;
      if (detail) setState(detail);
    };
    window.addEventListener(helpChangedEvent, changed);
    return () => { active = false; window.removeEventListener(helpChangedEvent, changed); };
  }, [token]);

  const wanted = Boolean(state?.enabled) && !today && !tip && !automatedBrowser('aide');
  const calm = useCalmMoment(pathname, CALM_DELAY_MS, wanted || Boolean(tip));

  useEffect(() => {
    if (!wanted || !calm || !state || owner) return;
    const next = tipsFor(profile, usageOf(profile.id)).find((item) => helpTipDue(state, item.id));
    if (!next || !claimBubble('help')) return;
    markShown(profile.id);
    setToday(true);
    setTip(next);
  }, [wanted, calm, state, owner, profile]);

  const close = useCallback(() => {
    setTip(null);
    releaseBubble('help');
  }, []);

  // Une fenêtre qui s'ouvre, une lecture qui démarre ou un changement d'écran referment la bulle (sans choix : elle reviendra).
  const shownAt = useRef(pathname);
  useEffect(() => { if (tip && !calm) close(); }, [tip, calm, close]);
  useEffect(() => {
    if (tip && shownAt.current !== pathname) close();
    shownAt.current = pathname;
  }, [pathname, tip, close]);
  useEffect(() => () => releaseBubble('help'), []);

  const choose = useCallback((choice: HelpChoiceKind) => {
    if (!tip) return;
    const id = tip.id;
    close();
    chooseHelpTip(token, id, choice).then(setState, () => { /* le choix sera redemandé un autre jour */ });
  }, [tip, token, close]);

  if (!tip) return null;
  return createPortal(<HelpBubble tip={tip} onChoose={choose} />, document.body);
}

function HelpBubble({ tip, onChoose }: { tip: HelpTip; onChoose: (choice: HelpChoiceKind) => void }) {
  const titleId = useId();
  const textId = useId();
  const bubble = useRef<HTMLElement>(null);
  const [located, setLocated] = useState(() => locate(tip));
  const [placement, setPlacement] = useState<Placement>(() => place(located.element, null));

  useLayoutEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = locate(tip);
        setLocated((current) => (current.element === next.element && current.viaMore === next.viaMore ? current : next));
        setPlacement(place(next.element, bubble.current));
      });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [tip]);

  // Élément pointé mis en valeur tant que la bulle est ouverte.
  useEffect(() => {
    const element = located.element;
    if (!element) return undefined;
    element.classList.add('hp-target');
    return () => element.classList.remove('hp-target');
  }, [located.element]);

  // Échap : « Revoir l'aide plus tard » (aucune fenêtre n'est ouverte quand la bulle l'est).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onChoose('later');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onChoose]);

  const pointing = located.element !== null;
  const pathText = located.viaMore ? `Touchez « Plus », puis : ${tip.path.replace(/^Menu › /, '')}` : tip.path;
  return (
    <aside ref={bubble} className={`hp-bubble is-${placement.side}`} style={placement.style} aria-labelledby={titleId} aria-describedby={textId}
      data-help-tip={tip.id}>
      {placement.arrow && <span className="hp-arrow" style={placement.arrow} aria-hidden="true" />}
      <p className="sr-only" role="status">Aide : {tip.title}.</p>
      <div className="hp-head">
        <span className="hp-icon" aria-hidden="true"><Lightbulb size={18} /></span>
        <h2 id={titleId}>{tip.title}</h2>
        <button type="button" className="icon-button hp-close" onClick={() => onChoose('later')} aria-label="Fermer l’aide (elle reviendra plus tard)">
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <div id={textId} className="hp-body">
        <p>{tip.text}</p>
        {(!pointing || located.viaMore || !tip.target?.nav) && <p className="hp-path"><span>Où :</span> {pathText}</p>}
        {tip.href && (!pointing || !tip.target?.nav) && (
          <Link className="text-link hp-go" to={tip.href} onClick={() => onChoose('later')}>Y aller <ArrowRight size={14} aria-hidden="true" /></Link>
        )}
      </div>
      <div className="hp-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onChoose('mastered')}>Je maîtrise déjà : ne plus revoir</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChoose('later')}>Revoir l’aide plus tard</button>
      </div>
    </aside>
  );
}
