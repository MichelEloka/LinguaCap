import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Bell, ChevronLeft, Ellipsis, Flag, Inbox, LogOut, MessageSquareHeart, MessagesSquare, PanelLeftClose, PanelLeftOpen, Smartphone, UserRound, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Skeleton } from '../../design/kit';
import { ThemePicker } from '../../design/ThemePicker';
import { Logo, LogoMark } from '../../components/Logo';
import { useWorkspaceBadges } from './badges';
import { useCurrentFocus } from '../exchanges/focus';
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
  /** Groupe du menu (élève : « Apprendre », « Mon suivi », « Ensemble ») : titre au-dessus de son premier lien. */
  group?: string;
  /** Raccourci de la barre du bas (téléphone). Sans aucun `tab` dans la liste : les quatre premiers liens. */
  tab?: boolean;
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
  [/^\/espace\/signalements/, 'Mes signalements'], [/^\/espace\/suivi\//, 'Suivi'], [/^\/espace\/mes-retours/, 'Mes retours'],
];

/**
 * Téléphones : écrans de travail en plein écran (séance, évaluation, exercice, correction, édition), sans la barre du bas,
 * avec un bouton de retour dans la barre du haut.
 */
const focusScreens = [
  /^\/espace\/(seance|evaluation|cine)\//, /^\/espace\/diagnostic/, /^\/espace\/bibliotheque\/[^/]+\/[^/]+/,
  /^\/espace\/exercices\/[^/]+\/(?!certification\/[^/]+$)[^/]+\/[^/]+/, /^\/espace\/corrections\/(?!(missions|oral)$)[^/]+/,
  /^\/espace\/catalogue\/(versions|films)\/[^/]+/,
  // EVO-156 : éditeur d'une banque de quiz LinguaKlar.
  /^\/espace\/quiz-linguaklar\/banques\/[^/]+/,
];
/** Écran de travail en plein écran (séance, exercice, correction…) : les bandeaux de l'espace s'y effacent. */
export const isFocusScreen = (pathname: string) => focusScreens.some((pattern) => pattern.test(pathname));

/** Sous-adresses qui ne sont qu'une vue d'une section (niveau, onglet) : pas de bouton de retour. */
const sectionViews = [/^\/espace\/exercices\/[^/]+$/, /^\/espace\/eleves\/demandes$/, /^\/espace\/catalogue\/films$/, /^\/espace\/corrections\/(missions|oral)$/];

/**
 * Cadre de l'application connectée : barre latérale repliable (bureau), barre supérieure avec la cloche des notifications
 * (`bell`) et le menu du compte (« Mon profil », notifications, « Signaler un problème », « Mes signalements »,
 * déconnexion, « Installer l'application »), barre de navigation en bas de l'écran (mobile) et panneau « Plus » pour les sections suivantes. La barre du
 * bas montre les liens marqués `tab` (sinon les quatre premiers ; cinq liens au plus : tous) et met les autres sous « Plus » ;
 * un lien peut porter un `group`, titré dans le menu (élève, EVO-150). Le logo ramène à la
 * page principale de l'espace ; la page vitrine n'est accessible qu'après déconnexion. `photoUrl` : photo du compte (sinon
 * ses initiales).
 *
 * Téléphones (feuille workspace.css, ≤ 760 px) : interface d'application. Barre du haut à grand titre (le nom de l'écran
 * n'y paraît qu'une fois le titre de la page passé), bouton de retour sur les écrans de détail, écrans de travail en plein
 * écran (`focusScreens`), « Plus » et le menu du compte en feuilles qui montent du bas. Pendant une partie ou un quiz
 * (écran concentré « partie » ou « quiz », `useFocusMode`), la barre du bas s'efface (`.is-game`) et revient à la fin.
 */
export function WorkspaceFrame({ links, title, name, children, onSignOut, signingOut, demo, bell, photoUrl, profileHref, onReportProblem, reportsHref, onGiveFeedback, feedbackHref, schoolLogo }: {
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
  /** « Donner mon avis » (EVO-091) : avis sur LinguaKlar ou une fonctionnalité, proposé dans le menu du compte. */
  onGiveFeedback?: () => void;
  /** « Mes retours » (EVO-091) : avis et notes de l'appelant, réponses de l'équipe. */
  feedbackHref?: string;
  /** Logo de l'école d'un membre actif (EVO-098), à côté de « LinguaKlar » (barre latérale, barre du haut sur téléphone). */
  schoolLogo?: { url: string; name: string } | null;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const badges = useWorkspaceBadges();
  const badge = (path: string) => {
    const count = badges.get(path);
    return count ? <b className="ws-badge">{count}<span className="sr-only"> en attente</span></b> : null;
  };
  const [moreAt, setMoreAt] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [installGuide, setInstallGuide] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const install = useInstall();
  const moreButton = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const moreOpen = moreAt === pathname;
  const home = links[0]?.path ?? '/espace';
  const active = links.find(({ path, end }) => pathname === path || (!end && pathname.startsWith(path + '/')));
  const chosenTabs = links.filter((link) => link.tab);
  const tabLinks = chosenTabs.length ? chosenTabs : links.slice(0, links.length > 5 ? 4 : links.length);
  const moreLinks = links.filter((link) => !tabLinks.includes(link));
  const inMore = !!active && !tabLinks.includes(active);
  // Téléphones : plein écran pour les écrans de travail ; bouton de retour hors des pages principales des sections.
  const focus = isFocusScreen(pathname);
  // EVO-147 : partie ou quiz en cours (useFocusMode « partie » ou « quiz ») : la barre du bas s'efface, pour tous les jeux.
  const focusKind = useCurrentFocus();
  const inGame = focusKind === 'partie' || focusKind === 'quiz';
  const detail = focus || !active || (pathname !== active.path && !sectionViews.some((pattern) => pattern.test(pathname)));
  // Écrans hors de la navigation (séance, évaluation, diagnostic) : le fil d'Ariane les nomme quand même.
  const screen = active?.label ?? otherScreens.find(([pattern]) => pattern.test(pathname))?.[1];
  const avatar = (size: number) => <Avatar name={name ?? ''} size={size} src={photoUrl ?? undefined} />;

  useEffect(() => { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => { setMenuOpen(false); }, [pathname]);

  // Grand titre (téléphones) : le nom de l'écran entre dans la barre du haut une fois le titre de la page passé. Les pages
  // arrivent après leur code : leur titre est cherché de nouveau quand le contenu change.
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const heading = document.querySelector('.ws-content h1');
      setScrolled(!heading || heading.getBoundingClientRect().bottom < 64);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    const content = document.querySelector('.ws-content');
    const observer = new MutationObserver(schedule);
    if (content) observer.observe(content, { childList: true, subtree: true });
    return () => { window.removeEventListener('scroll', schedule); observer.disconnect(); cancelAnimationFrame(frame); };
  }, [pathname]);

  /**
   * Retour : l'écran précédent dans l'application ; à l'ouverture directe d'un écran (lien, notification), le lien de
   * retour de la page (`.study-back`, `.fl-back-link`, `.staff-back-link`, masqués sur téléphone), sinon la page principale de la section.
   */
  function goBack() {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) { navigate(-1); return; }
    const up = document.querySelector<HTMLAnchorElement>('.ws-content :is(.study-back, .fl-back-link, .staff-back-link)[href]');
    navigate(up ? up.pathname + up.search : active && pathname !== active.path ? active.path : home);
  }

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
    <div className={`ws${collapsed ? ' is-collapsed' : ''}${detail ? ' is-detail' : ''}${focus ? ' is-focus' : ''}${inGame ? ' is-game' : ''}${scrolled ? ' is-scrolled' : ''}${menuOpen ? ' is-menu-open' : ''}`}>
      {moreOpen && <button className="ws-scrim" type="button" onClick={() => { setMoreAt(null); moreButton.current?.focus(); }} aria-label="Fermer le panneau de navigation" />}
      <aside ref={navigation} className={`ws-sidebar${moreOpen ? ' is-open' : ''}${links.some((link) => link.group) ? ' has-groups' : ''}`} id="workspace-navigation">
        <div className="ws-brand-row">
          <Link to={home} className="ws-brand" aria-label="LinguaKlar, page principale" onClick={() => setMoreAt(null)}>
            <Logo className="ws-logo" size={26} />
            {/* Barre repliée (ordinateur) : la miniature est le logo de l'école d'un membre actif (EVO-116), sinon celle de LinguaKlar. */}
            {schoolLogo
              ? <span className="ws-logo-mark ws-school-mark" title={schoolLogo.name}><img src={schoolLogo.url} alt="" /></span>
              : <LogoMark className="ws-logo-mark" size={30} />}
          </Link>
          {schoolLogo && <img className="ws-school-logo" src={schoolLogo.url} alt={schoolLogo.name} title={schoolLogo.name} />}
          <strong className="ws-sheet-title">Plus</strong>
          <button className="ws-icon-button ws-close" type="button" onClick={() => setMoreAt(null)} aria-label="Fermer le menu"><X size={20} aria-hidden="true" /></button>
        </div>
        <p className="ws-context">{title}</p>
        <nav className="ws-nav" aria-label="Sections de l’application">
          {links.map((link, index) => {
            const { path, label, icon: Icon, end, group } = link;
            // Titre de groupe ; masqué dans la feuille « Plus » quand tous ses liens sont dans la barre du bas.
            const heading = group && group !== links[index - 1]?.group ? group : null;
            const tabsOnly = heading !== null && links.every((other) => other.group !== heading || tabLinks.includes(other));
            return (
              <Fragment key={path}>
                {heading && <p className={`ws-nav-group${tabsOnly ? ' is-tabs-only' : ''}`}>{heading}</p>}
                <NavLink to={path} end={end} onClick={() => setMoreAt(null)} title={collapsed ? label : undefined}
                  className={tabLinks.includes(link) ? 'is-tab' : undefined}>
                  <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
                  <span>{label}</span>
                  {badge(path)}
                </NavLink>
              </Fragment>
            );
          })}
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
          <button className="ws-icon-button ws-back" type="button" onClick={goBack} aria-label="Revenir à l’écran précédent">
            <ChevronLeft size={24} strokeWidth={1.9} aria-hidden="true" /></button>
          <Link to={home} className="ws-top-brand" aria-label="LinguaKlar, page principale"><LogoMark size={28} /></Link>
          {schoolLogo && <img className="ws-top-school" src={schoolLogo.url} alt={schoolLogo.name} />}
          <div className="ws-crumb"><span>{title}</span>{screen && <strong>{screen}</strong>}</div>
          {demo ? <span className="ws-demo-chip"><i /> Démonstration</span> : name && (
            <div className="ws-top-actions">
              {bell}
              {menuOpen && <div className="ws-menu-scrim" aria-hidden="true" />}
              <div className="ws-menu" ref={menu}>
                <button type="button" className="ws-menu-button" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}
                  aria-label={`Compte de ${name}`}>
                  {avatar(34)}
                </button>
                {menuOpen && (
                  <div className="ws-menu-panel" role="menu">
                    <div className="ws-menu-head">{avatar(40)}<div><strong>{name}</strong><small>{title}</small></div></div>
                    <div className="ws-menu-theme"><span aria-hidden="true">Thème</span><ThemePicker compact /></div>
                    {profileHref && <Link role="menuitem" to={profileHref}><UserRound size={17} aria-hidden="true" /> Mon profil</Link>}
                    {bell && <Link role="menuitem" to="/espace/notifications"><Bell size={17} aria-hidden="true" /> Notifications</Link>}
                    {!install.installed && <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setInstallGuide(true); }}>
                      <Smartphone size={17} aria-hidden="true" /> Installer l’application</button>}
                    {(onGiveFeedback || feedbackHref || onReportProblem || reportsHref) && <span className="ws-menu-separator" role="separator" />}
                    {onGiveFeedback && <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onGiveFeedback(); }}>
                      <MessageSquareHeart size={17} aria-hidden="true" /> Donner mon avis</button>}
                    {feedbackHref && <Link role="menuitem" to={feedbackHref}><MessagesSquare size={17} aria-hidden="true" /> Mes retours</Link>}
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
        {/* Téléphones et tablettes : bandeau d'installation sur l'accueil de l'espace seulement (EVO-076). */}
        {pathname === home && <InstallBanner onGuide={() => setInstallGuide(true)} />}
        <div className="ws-content" key={active?.path ?? pathname.split('/').slice(0, 3).join('/')}>{children}</div>
        {installGuide && <InstallDrawer onClose={() => setInstallGuide(false)} />}
        <nav className="ws-tabbar" aria-label="Raccourcis mobiles">
          {tabLinks.map(({ path, label, short, icon: Icon, end }) => (
            <NavLink to={path} end={end} key={path}>
              <i className="ws-tab-icon"><Icon size={22} strokeWidth={1.8} aria-hidden="true" /></i><span>{short ?? label}</span>{badge(path)}
            </NavLink>
          ))}
          {moreLinks.length > 0 && (
            <button ref={moreButton} type="button" className={inMore ? 'is-active' : undefined} onClick={() => setMoreAt(moreOpen ? null : pathname)}
              aria-expanded={moreOpen} aria-controls="workspace-navigation">
              <i className="ws-tab-icon"><Ellipsis size={22} aria-hidden="true" /></i><span>Plus</span>
              {moreLinks.some(({ path }) => badges.get(path)) && <b className="ws-badge is-dot" aria-hidden="true" />}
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
          <span className="ws-brand"><Logo className="ws-logo" size={26} /><LogoMark className="ws-logo-mark" size={30} /></span>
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
          <span className="ws-top-brand"><LogoMark size={28} /></span>
          <div className="ws-crumb"><Skeleton width={150} height={12} /></div>
          <div className="ws-top-actions"><Skeleton width={34} height={34} radius={17} /><Skeleton width={34} height={34} radius={17} /></div>
        </div>
        <div className="ws-content"><PageSkeleton /></div>
        <div className="ws-tabbar">
          {[0, 1, 2, 3, 4].map((index) => <span className="ws-skel-tab" key={index}><i className="kit-skeleton" /><Skeleton width="58%" height={8} /></span>)}
        </div>
      </div>
    </div>
  );
}
