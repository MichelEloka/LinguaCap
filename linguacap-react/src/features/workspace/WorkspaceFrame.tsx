import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Bell, Ellipsis, Flag, Inbox, LogOut, PanelLeftClose, PanelLeftOpen, Smartphone, UserRound, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Avatar, Skeleton } from '../../design/kit';
import { wordmarkSrc } from '../../components/brand';
import { useWorkspaceBadges } from './badges';
import { InstallBanner, InstallDrawer } from '../install/InstallGuide';
import { useInstall } from '../install/install';
import './workspace.css';

export interface WorkspaceLink {
  path: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Libellé court pour la barre de navigation mobile. */
  short?: string;
}

const COLLAPSED_KEY = 'linguacap.sidebar.collapsed';

/** Barre latérale pliable à volonté ; sans choix enregistré, elle démarre repliée sur tablette. */
function initialCollapsed() {
  const stored = localStorage.getItem(COLLAPSED_KEY);
  return stored === null ? window.matchMedia('(max-width: 1100px)').matches : stored === '1';
}

/** Écrans hors de la barre latérale (séance, évaluation, profil…) : nommés quand même dans le fil d'Ariane. */
const otherScreens: [RegExp, string][] = [
  [/\/seance\//, 'Séance'], [/\/evaluation\//, 'Évaluation'], [/\/diagnostic/, 'Diagnostic'], [/\/cine\//, 'Ciné-club'],
  [/^\/espace\/profil/, 'Mon profil'], [/^\/espace\/notifications/, 'Notifications'], [/^\/espace\/questions/, 'Mes questions'],
  [/^\/espace\/signalements/, 'Mes signalements'], [/^\/espace\/suivi\//, 'Suivi'],
];

/**
 * Cadre de l'application connectée : barre latérale repliable (bureau), barre supérieure avec la cloche des notifications
 * (`bell`) et le menu du compte (« Mon profil », notifications, « Signaler un problème », « Mes signalements »,
 * déconnexion, « Installer l'application »), barre de navigation en bas de l'écran (mobile) et panneau « Plus » pour les sections suivantes. La barre du
 * bas montre les quatre premiers liens et met les suivants sous « Plus » (cinq liens au plus : tous). Le logo ramène à la
 * page principale de l'espace ; la page vitrine n'est accessible qu'après déconnexion. `photoUrl` : photo du compte (sinon
 * ses initiales).
 */
export function WorkspaceFrame({ links, title, name, children, onSignOut, signingOut, demo, bell, photoUrl, profileHref, onReportProblem, reportsHref }: {
  links: WorkspaceLink[];
  title: string;
  name?: string;
  children: ReactNode;
  onSignOut?: () => void;
  signingOut?: boolean;
  demo?: boolean;
  /** Cloche des notifications (EVO-011), entre le fil d'Ariane et le menu du compte. */
  bell?: ReactNode;
  photoUrl?: string | null;
  /** Page « Mon profil » (EVO-015), proposée dans le menu du compte. */
  profileHref?: string;
  /** « Signaler un problème » (EVO-048) : signalement de l'écran affiché, proposé dans le menu du compte. */
  onReportProblem?: () => void;
  /** « Mes signalements » dans le menu du compte (quand la navigation n'a pas d'entrée « Signalements »). */
  reportsHref?: string;
}) {
  const { pathname } = useLocation();
  const badges = useWorkspaceBadges();
  const badge = (path: string) => {
    const count = badges.get(path);
    return count ? <b className="ws-badge">{count}<span className="sr-only"> en attente</span></b> : null;
  };
  const [moreAt, setMoreAt] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [installGuide, setInstallGuide] = useState(false);
  const install = useInstall();
  const moreButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const moreOpen = moreAt === pathname;
  const home = links[0]?.path ?? '/espace';
  const active = links.find(({ path, end }) => pathname === path || (!end && pathname.startsWith(path + '/')));
  const mobileCount = links.length > 5 ? 4 : links.length;
  // Écrans hors de la navigation (séance, évaluation, diagnostic) : le fil d'Ariane les nomme quand même.
  const screen = active?.label ?? otherScreens.find(([pattern]) => pattern.test(pathname))?.[1];
  const avatar = (size: number) => <Avatar name={name ?? ''} size={size} src={photoUrl ?? undefined} />;

  useEffect(() => { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  // Ctrl + B (ou Cmd + B) plie ou déplie la barre, sauf pendant une saisie.
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'b' || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      setCollapsed((value) => !value);
    };
    window.addEventListener('keydown', toggle);
    return () => window.removeEventListener('keydown', toggle);
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    navigation.current?.querySelector<HTMLAnchorElement>('[aria-current="page"], nav a')?.focus();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMoreAt(null); moreButton.current?.focus(); }
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [moreOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menu.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', close); };
  }, [menuOpen]);

  const account = demo ? (
    <div className="ws-role-switch" aria-label="Changer d’espace de démonstration">
      <Link to="/eleve">Élève</Link><Link to="/professeur">Professeur</Link><Link to="/administration">Admin</Link>
    </div>
  ) : name && (
    <div className="ws-account">
      {profileHref ? <Link to={profileHref} className="ws-account-link" aria-label={`Mon profil, ${name}`} onClick={() => setMoreAt(null)}>{avatar(36)}</Link> : avatar(36)}
      <div className="ws-account-text"><strong>{name}</strong><small>{title}</small></div>
      {onSignOut && <button className="ws-icon-button" type="button" onClick={onSignOut} disabled={signingOut} title="Se déconnecter" aria-label="Se déconnecter">
        <LogOut size={18} aria-hidden="true" /></button>}
    </div>
  );

  return (
    <div className={`ws${collapsed ? ' is-collapsed' : ''}`}>
      {moreOpen && <button className="ws-scrim" type="button" onClick={() => { setMoreAt(null); moreButton.current?.focus(); }} aria-label="Fermer le panneau de navigation" />}
      <aside ref={navigation} className={`ws-sidebar${moreOpen ? ' is-open' : ''}`} id="workspace-navigation">
        <div className="ws-brand-row">
          <Link to={home} className="ws-brand" aria-label="LinguaCap, page principale" onClick={() => setMoreAt(null)}>
            <img src={wordmarkSrc} alt="" className="ws-logo" width={560} height={144} />
            <img src="/favicon.svg" alt="" className="ws-logo-mark" />
          </Link>
          <button className="ws-icon-button ws-close" type="button" onClick={() => setMoreAt(null)} aria-label="Fermer le menu"><X size={20} aria-hidden="true" /></button>
        </div>
        <p className="ws-context">{title}</p>
        <nav className="ws-nav" aria-label="Sections de l’application">
          {links.map(({ path, label, icon: Icon, end }) => (
            <NavLink to={path} end={end} key={path} onClick={() => setMoreAt(null)} title={collapsed ? label : undefined}>
              <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
              <span>{label}</span>
              {badge(path)}
            </NavLink>
          ))}
        </nav>
        <div className="ws-sidebar-foot">
          {account}
        </div>
      </aside>

      <div className="ws-main">
        <header className="ws-top">
          <button className="ws-icon-button ws-toggle" type="button" onClick={() => setCollapsed(!collapsed)} aria-pressed={!collapsed}
            aria-controls="workspace-navigation" aria-keyshortcuts="Control+B"
            aria-label={collapsed ? 'Déplier la barre latérale' : 'Replier la barre latérale'}>
            {collapsed ? <PanelLeftOpen size={20} aria-hidden="true" /> : <PanelLeftClose size={20} aria-hidden="true" />}
            <span className="ws-tip" aria-hidden="true">{collapsed ? 'Déplier' : 'Replier'} la barre latérale<kbd>Ctrl</kbd><kbd>B</kbd></span>
          </button>
          <Link to={home} className="ws-top-brand" aria-label="LinguaCap, page principale"><img src="/favicon.svg" alt="" /></Link>
          <div className="ws-crumb"><span>{title}</span>{screen && <strong>{screen}</strong>}</div>
          {demo ? <span className="ws-demo-chip"><i /> Démonstration</span> : name && (
            <div className="ws-top-actions">
              {bell}
              <div className="ws-menu" ref={menu}>
                <button type="button" className="ws-menu-button" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}
                  aria-label={`Compte de ${name}`}>
                  {avatar(34)}
                </button>
                {menuOpen && (
                  <div className="ws-menu-panel" role="menu">
                    <div className="ws-menu-head">{avatar(40)}<div><strong>{name}</strong><small>{title}</small></div></div>
                    {profileHref && <Link role="menuitem" to={profileHref}><UserRound size={17} aria-hidden="true" /> Mon profil</Link>}
                    {bell && <Link role="menuitem" to="/espace/notifications"><Bell size={17} aria-hidden="true" /> Notifications</Link>}
                    {!install.installed && <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setInstallGuide(true); }}>
                      <Smartphone size={17} aria-hidden="true" /> Installer l’application</button>}
                    {(onReportProblem || reportsHref) && <span className="ws-menu-separator" role="separator" />}
                    {onReportProblem && <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onReportProblem(); }}>
                      <Flag size={17} aria-hidden="true" /> Signaler un problème</button>}
                    {reportsHref && <Link role="menuitem" to={reportsHref}><Inbox size={17} aria-hidden="true" /> Mes signalements</Link>}
                    {onSignOut && <span className="ws-menu-separator" role="separator" />}
                    {onSignOut && <button type="button" role="menuitem" className="is-danger" onClick={onSignOut} disabled={signingOut}><LogOut size={17} aria-hidden="true" /> Se déconnecter</button>}
                  </div>
                )}
              </div>
            </div>
          )}
        </header>
        {/* Téléphones : bandeau d'installation sur les pages principales, jamais pendant une séance ou un exercice. */}
        {active && pathname === active.path && <InstallBanner onGuide={() => setInstallGuide(true)} />}
        <div className="ws-content" key={active?.path ?? pathname.split('/').slice(0, 3).join('/')}>{children}</div>
        {installGuide && <InstallDrawer onClose={() => setInstallGuide(false)} />}
        <nav className="ws-tabbar" aria-label="Raccourcis mobiles">
          {links.slice(0, mobileCount).map(({ path, label, short, icon: Icon, end }) => (
            <NavLink to={path} end={end} key={path}><Icon size={21} strokeWidth={1.8} aria-hidden="true" /><span>{short ?? label}</span>{badge(path)}</NavLink>
          ))}
          {links.length > mobileCount && (
            <button ref={moreButton} type="button" onClick={() => setMoreAt(moreOpen ? null : pathname)} aria-expanded={moreOpen} aria-controls="workspace-navigation">
              <Ellipsis size={22} aria-hidden="true" /><span>Plus</span>
            </button>
          )}
        </nav>
      </div>
    </div>
  );
}

/**
 * Contenu d'une page en blocs de chargement, le temps que son code arrive. `label` : annonce aux lecteurs d'écran
 * (absente quand un cadre en chargement l'annonce déjà).
 */
export function PageSkeleton({ label }: { label?: string }) {
  const card = (lines: number, className = '') => (
    <div className={`kit-skeleton-card ${className}`.trim()}>
      <span className="ws-skel-head"><Skeleton width={36} height={36} radius={10} /><Skeleton width="42%" height={16} /></span>
      {Array.from({ length: lines }, (_, index) => <Skeleton key={index} width={`${90 - index * 15}%`} />)}
    </div>
  );
  return (
    <div className="ws-skel-page" role={label ? 'status' : undefined} aria-label={label}>
      <div className="ws-skel-heading" aria-hidden="true"><Skeleton width="34%" height={26} radius={10} /><Skeleton width="56%" height={13} /></div>
      <div className="ws-skel-grid" aria-hidden="true">{card(3, 'is-main')}{card(3)}{card(2, 'is-wide')}</div>
    </div>
  );
}

const skeletonLinks = [64, 50, 72, 56, 46, 60];

/**
 * Cadre de l'espace en blocs de chargement, pendant la lecture de la session et du profil : l'espace se dessine tout de
 * suite (barre latérale, barre du haut, contenu) et se remplit ensuite, sans page intermédiaire.
 */
export function WorkspaceSkeleton() {
  const [collapsed] = useState(initialCollapsed);
  return (
    <div className={`ws${collapsed ? ' is-collapsed' : ''}`} role="status" aria-label="Ouverture de votre espace…" aria-busy="true">
      <aside className="ws-sidebar" aria-hidden="true">
        <div className="ws-brand-row">
          <span className="ws-brand"><img src={wordmarkSrc} alt="" className="ws-logo" width={560} height={144} /><img src="/favicon.svg" alt="" className="ws-logo-mark" /></span>
        </div>
        <div className="ws-context"><Skeleton width="46%" height={10} /></div>
        <div className="ws-nav">
          {skeletonLinks.map((width, index) => (
            <div className="ws-skel-link" key={index}><i className="kit-skeleton" /><span><Skeleton width={`${width}%`} height={12} /></span></div>
          ))}
        </div>
        <div className="ws-sidebar-foot">
          <div className="ws-account"><i className="kit-skeleton ws-skel-avatar" /><span className="ws-account-text"><Skeleton width="72%" height={12} /><Skeleton width="44%" height={10} /></span></div>
        </div>
      </aside>
      <div className="ws-main" aria-hidden="true">
        <div className="ws-top">
          <span className="ws-icon-button ws-toggle"><Skeleton width={20} height={20} radius={6} /></span>
          <span className="ws-top-brand"><img src="/favicon.svg" alt="" /></span>
          <div className="ws-crumb"><Skeleton width={150} height={12} /></div>
          <div className="ws-top-actions"><Skeleton width={34} height={34} radius={17} /><Skeleton width={34} height={34} radius={17} /></div>
        </div>
        <div className="ws-content"><PageSkeleton /></div>
        <div className="ws-tabbar">
          {[0, 1, 2, 3].map((index) => <span className="ws-skel-tab" key={index}><i className="kit-skeleton" /><Skeleton width="58%" height={8} /></span>)}
        </div>
      </div>
    </div>
  );
}
