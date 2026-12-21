/**
 * Publicités Google AdSense (EVO-085), proprement intégrées à LinguaKlar :
 * - montrées seulement aux comptes dont `GET /me` renvoie `ads.shown` (jamais au supra ni au chef administrateur ;
 *   réglage par compte et réglage général tenus par qui a le droit « Régler les publicités ») ; le script de Google
 *   n'est chargé que pour eux, au premier emplacement affiché ;
 * - emplacements fixes (`AdSlot`), chacun coupable par l'administration (`ads.placements`) : accueil des espaces,
 *   bibliothèque, après une séance ou un module, résultats d'examens, fin des cartes ; jamais dans une séance, un
 *   exercice, un examen en cours, un exercice au micro, le lecteur du Ciné-club ni la page d'accueil de la vitrine ;
 * - fiches gratuites « Apprendre l'allemand » (EVO-090, `PublicAdsProvider`) : un emplacement discret par page, pour
 *   les visiteurs sans compte connecté seulement (`GET /public/ads`, réglage général et emplacement « fiches ») ; un
 *   compte connecté n'y voit aucune annonce (ses réglages ne sont pas lus hors de son espace) ;
 * - mention « Publicité », cadre aux couleurs de la plateforme ; l'emplacement disparaît s'il n'y a pas d'annonce ;
 * - élève de moins de 15 ans : traitement des enfants de Google (`data-tag-for-age-treatment="1"`, aucune publicité
 *   ciblée) ; ailleurs, le consentement des visiteurs d'Europe est recueilli par le message de Google (AdSense ›
 *   Confidentialité et messages).
 * Simulateur (`npm run dev:mock`) : aucune annonce, sauf pour les tests qui posent `lc-ads-test` (identifiants fictifs)
 * dans le stockage local et remplacent le script de Google.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isApiMode } from '../../app/config';
import { hasLocalSession, isMockMode, requestApi, type AccountAds } from '../../integration/api';
import { adsense, adUnitOf, publicAdPlacements, servesAds, type AdPlacement, type AdsenseConfig } from './ads-config';
import './ads.css';

export const adsenseScriptOrigin = 'https://pagead2.googlesyndication.com';
const testConfigKey = 'lc-ads-test';

interface AdsState { shown: boolean; child: boolean; placements: readonly AdPlacement[]; config: AdsenseConfig }

const AdsContext = createContext<AdsState>({ shown: false, child: false, placements: [], config: adsense });

/** Identifiants en vigueur : ceux de LinguaKlar sur son domaine ; dans le simulateur, ceux d'un test ; sinon aucun. */
function activeConfig(): AdsenseConfig {
  // Prérendu des pages publiques (EVO-107) : aucune annonce dans la page construite, l'application les ajoute ensuite.
  if (typeof window === 'undefined') return { client: '', slots: adsense.slots };
  if (!isMockMode) return servesAds(window.location.hostname) ? adsense : { client: '', slots: adsense.slots };
  try {
    const raw = window.localStorage.getItem(testConfigKey);
    const parsed = raw ? JSON.parse(raw) as Partial<AdsenseConfig> : null;
    if (parsed && typeof parsed.client === 'string' && parsed.slots && typeof parsed.slots === 'object') {
      return { client: parsed.client, slots: { ...adsense.slots, ...parsed.slots } };
    }
  } catch {
    // Stockage indisponible ou valeur illisible : aucune annonce.
  }
  return { client: '', slots: adsense.slots };
}

export function AdsProvider({ ads, children }: { ads?: AccountAds; children: ReactNode }) {
  const shown = ads?.shown === true;
  const child = ads?.child === true;
  const placementKey = (ads?.placements ?? []).join(',');
  const value = useMemo<AdsState>(() => {
    const config = activeConfig();
    const placements = placementKey ? placementKey.split(',') as AdPlacement[] : [];
    return { shown: shown && placements.length > 0 && /^ca-pub-\d{10,20}$/.test(config.client), child, placements, config };
  }, [shown, child, placementKey]);
  return <AdsContext.Provider value={value}>{children}</AdsContext.Provider>;
}

export const useAds = () => useContext(AdsContext);

/** GET /public/ads, lu une fois par chargement de page : emplacements publics actifs ; aucune annonce en cas d'échec. */
let publicAds: Promise<AdPlacement[]> | null = null;
function readPublicAds(): Promise<AdPlacement[]> {
  publicAds ??= requestApi<unknown>('/public/ads').then((value) => {
    const listed = typeof value === 'object' && value !== null ? (value as { placements?: unknown }).placements : null;
    return Array.isArray(listed) ? publicAdPlacements.filter((placement) => listed.includes(placement)) : [];
  }, () => []);
  return publicAds;
}

/**
 * Annonces des pages publiques (EVO-090) : visiteur sans compte connecté sur cet appareil, emplacements de
 * `GET /public/ads`. Sans traitement des enfants : l'inscription seule est réservée aux 15 ans ou plus, et le
 * consentement des visiteurs d'Europe passe par le message de Google.
 */
export function PublicAdsProvider({ children }: { children: ReactNode }) {
  const [visitor] = useState(() => isApiMode && !hasLocalSession());
  const [placements, setPlacements] = useState<AdPlacement[]>([]);
  useEffect(() => {
    if (!visitor) return;
    let active = true;
    void readPublicAds().then((list) => { if (active) setPlacements(list); });
    return () => { active = false; };
  }, [visitor]);
  return <AdsProvider ads={{ shown: placements.length > 0, child: false, placements }}>{children}</AdsProvider>;
}

type AdsQueue = { push: (options: object) => void } & unknown[];
declare global {
  interface Window { adsbygoogle?: AdsQueue }
}

/** Charge le script de Google une seule fois, pour un compte qui voit les annonces. */
function loadAdsense(client: string) {
  if (document.querySelector('script[data-lc-adsense]')) return;
  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `${adsenseScriptOrigin}/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
  script.dataset.lcAdsense = '';
  document.head.appendChild(script);
}

/** Blocs déjà demandés : un double montage (mode strict de React) ne redemande pas une annonce au même bloc. */
const requested = new WeakSet<Element>();

type SlotStatus = 'loading' | 'filled' | 'unfilled';

/**
 * Emplacement publicitaire, en fin de contenu. Rien n'est rendu pour un compte sans publicité, un emplacement coupé par
 * l'administration, sans identifiants, ou hors connexion ; l'emplacement se replie si Google n'a pas d'annonce à montrer.
 */
export function AdSlot({ placement, className = '' }: { placement: AdPlacement; className?: string }) {
  const { shown, child, placements, config } = useAds();
  const slot = placements.includes(placement) ? config.slots[adUnitOf[placement]] : '';
  const ins = useRef<HTMLModElement>(null);
  const [status, setStatus] = useState<SlotStatus>('loading');
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const active = shown && Boolean(slot) && online;

  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    const element = ins.current;
    if (!active || !element) return;
    const read = () => {
      const value = element.getAttribute('data-ad-status');
      if (value === 'filled' || value === 'unfilled') setStatus(value);
    };
    const observer = new MutationObserver(read);
    observer.observe(element, { attributes: true, attributeFilter: ['data-ad-status'] });
    read();
    if (!requested.has(element)) {
      requested.add(element);
      loadAdsense(config.client);
      try {
        (window.adsbygoogle = window.adsbygoogle ?? ([] as unknown as AdsQueue)).push({});
      } catch {
        setStatus('unfilled');
      }
    }
    return () => observer.disconnect();
  }, [active, config.client]);

  if (!active) return null;
  return (
    <aside className={`ad-slot is-${status}${className ? ` ${className}` : ''}`} aria-label="Publicité" data-placement={placement}>
      <span className="ad-slot-label" aria-hidden={status !== 'filled'}>Publicité</span>
      <ins ref={ins} className="adsbygoogle ad-slot-unit" style={{ display: 'block' }} data-ad-client={config.client} data-ad-slot={slot}
        data-ad-format="auto" data-full-width-responsive="true" {...(child ? { 'data-tag-for-age-treatment': '1' } : {})} />
    </aside>
  );
}
