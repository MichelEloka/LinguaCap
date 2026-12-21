import { useState } from 'react';
import { Download, EllipsisVertical, House, Maximize2, Monitor, MonitorDown, RefreshCw, Share, Smartphone, SquarePlus, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useClientValue } from '../../app/hydration';
import { Callout, Drawer, useToast } from '../../design/kit';
import { LogoMark } from '../../components/Logo';
import { installHead } from '../../seo/app-heads';
import { usePageHead } from '../../seo/head';
import { siteHost } from '../../seo/site';
import { desktopCanInstall, installedMessage, installPostponed, postponeInstall, promptInstall, useInstall, type InstallState } from './install';
import './install.css';

const perks = [
  { icon: House, text: 'Une icône sur l’écran d’accueil, dans le Dock ou la barre des tâches' },
  { icon: Maximize2, text: 'En plein écran ou dans sa propre fenêtre, sans barre d’adresse' },
  { icon: RefreshCw, text: 'Toujours à jour, sans passer par un magasin d’applications' },
  { icon: UserRound, text: 'Le même compte et la même progression sur tous vos appareils' },
];

function DeviceTag({ current }: { current: boolean }) {
  return current ? <span className="ins-current">Votre appareil</span> : null;
}

function BrowserTag({ current }: { current: boolean }) {
  return current ? <span className="ins-current">Votre navigateur</span> : null;
}

/**
 * Ordinateur (EVO-115) : Chrome et Edge (Windows, macOS, Linux, ChromeOS) par l'icône de la barre d'adresse ou par leur
 * menu ; Safari sur Mac par « Fichier › Ajouter au Dock » (macOS Sonoma) ; Firefox ne sait pas installer d'application web.
 */
function DesktopSteps({ state, host }: { state: InstallState; host: string }) {
  const current = state.device === 'desktop';
  const browser = current ? state.desktopBrowser : null;
  return (
    <section className={`ins-platform is-wide${current ? ' is-current' : ''}`} aria-labelledby="ins-desktop">
      <header><span className="ins-platform-icon is-desktop"><Monitor size={20} aria-hidden="true" /></span>
        <h3 id="ins-desktop">Ordinateur (PC et Mac)</h3><DeviceTag current={current} /></header>
      <div className="ins-browsers">
        <div className="ins-browser">
          <h4>Chrome et Edge <BrowserTag current={browser === 'chrome' || browser === 'edge'} /></h4>
          <ol>
            <li>Ouvrez <b>{host}</b> dans <b>Chrome</b> ou <b>Edge</b>, sous Windows, macOS, Linux ou ChromeOS.</li>
            <li>Cliquez sur l’icône d’installation <span className="ins-key"><MonitorDown size={15} aria-hidden="true" /><span className="sr-only">(écran et flèche)</span></span> à
              droite de la barre d’adresse. Sinon, dans Chrome, ouvrez le menu <span className="ins-key"><EllipsisVertical size={15} aria-hidden="true" /><span className="sr-only">(trois points)</span></span>{' '}
              puis <b>« Caster, enregistrer et partager › Installer LinguaKlar… »</b> ; dans Edge, le menu <b>⋯</b> puis <b>« Applications › Installer LinguaKlar »</b>.</li>
            <li>Confirmez avec <b>« Installer »</b> : LinguaKlar s’ouvre dans sa propre fenêtre et rejoint le menu Démarrer, le Launchpad ou la barre des tâches.</li>
          </ol>
        </div>
        <div className="ins-browser">
          <h4>Safari sur Mac <BrowserTag current={browser === 'safari'} /></h4>
          <ol>
            <li>Ouvrez <b>{host}</b> dans <b>Safari</b>, sur macOS Sonoma (14) ou plus récent.</li>
            <li>Choisissez <b>Fichier › Ajouter au Dock</b>, ou cliquez sur <span className="ins-key"><Share size={15} aria-hidden="true" /> Partager</span> puis sur <b>« Ajouter au Dock »</b>.</li>
            <li>Cliquez sur <b>« Ajouter »</b> : l’icône LinguaKlar arrive dans le Dock et s’ouvre dans sa propre fenêtre.</li>
          </ol>
        </div>
      </div>
      <p className="ins-note">Firefox ne permet pas d’installer une application web sur ordinateur : ouvrez {host} dans Chrome, Edge ou Safari pour l’installer.</p>
    </section>
  );
}

function AndroidSteps({ state, host }: { state: InstallState; host: string }) {
  return (
    <section className={`ins-platform${state.device === 'android' ? ' is-current' : ''}`} aria-labelledby="ins-android">
      <header><span className="ins-platform-icon is-android"><Smartphone size={20} aria-hidden="true" /></span>
        <h3 id="ins-android">Android</h3><DeviceTag current={state.device === 'android'} /></header>
      <ol>
        <li>Ouvrez <b>{host}</b> dans <b>Chrome</b>.</li>
        <li>Touchez le menu <span className="ins-key"><EllipsisVertical size={15} aria-hidden="true" /><span className="sr-only">(trois points)</span></span> en haut à droite.</li>
        <li>Choisissez <b>« Installer l’application »</b> ou <b>« Ajouter à l’écran d’accueil »</b>, puis confirmez.</li>
      </ol>
      <p className="ins-note">Samsung Internet, Edge et Firefox proposent la même option dans leur menu.</p>
    </section>
  );
}

function IosSteps({ state, host }: { state: InstallState; host: string }) {
  const other = state.browser && state.browser !== 'safari';
  return (
    <section className={`ins-platform${state.device === 'ios' ? ' is-current' : ''}`} aria-labelledby="ins-ios">
      <header><span className="ins-platform-icon is-ios"><Smartphone size={20} aria-hidden="true" /></span>
        <h3 id="ins-ios">iPhone et iPad</h3><DeviceTag current={state.device === 'ios'} /></header>
      <ol>
        <li>Ouvrez <b>{host}</b> dans <b>Safari</b>{other ? ' (ou dans le navigateur que vous utilisez)' : ''}.</li>
        <li>Touchez <span className="ins-key"><Share size={15} aria-hidden="true" /> Partager</span> : en bas de l’écran,
          ou dans le menu <b>⋯</b> selon la version d’iOS. Dans Chrome, il se trouve en haut, dans la barre d’adresse.</li>
        <li>Choisissez <span className="ins-key"><SquarePlus size={15} aria-hidden="true" /> Sur l’écran d’accueil</span>, laissez
          « Ouvrir en tant qu’app web » activé s’il apparaît, puis touchez <b>« Ajouter »</b>.</li>
      </ol>
      <p className="ins-note">Si l’option n’apparaît pas, ouvrez la page dans Safari : c’est le navigateur qui la propose toujours.</p>
    </section>
  );
}

/** Guide d'installation : bouton direct quand le navigateur le permet, sinon les gestes pour Android et pour iPhone. */
export function InstallGuide({ onInstalled }: { onInstalled?: () => void }) {
  const state = useInstall();
  const toast = useToast();
  // Adresse du site : celle de la page prérendue (EVO-107), puis celle de l'onglet.
  const host = useClientValue(() => window.location.host, siteHost);
  async function install() {
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      toast(installedMessage(state.device));
      onInstalled?.();
    }
  }
  const android = <AndroidSteps key="android" state={state} host={host} />;
  const ios = <IosSteps key="ios" state={state} host={host} />;
  const desktop = <DesktopSteps key="desktop" state={state} host={host} />;
  // L'appareil utilisé d'abord (EVO-115) ; l'ordinateur en tête des pages prérendues (appareil inconnu à la construction).
  const platforms = state.device === 'ios' ? [ios, android, desktop] : state.device === 'android' ? [android, ios, desktop] : [desktop, android, ios];

  return (
    <div className="ins-guide">
      {state.installed ? (
        <Callout tone="success" title="LinguaKarl est installée sur cet appareil">
          {state.device === 'desktop' ? 'Ouvrez-la depuis son icône : menu Démarrer, Launchpad, Dock ou barre des tâches.' : 'Ouvrez-la depuis son icône sur l’écran d’accueil.'}
        </Callout>
      ) : state.inApp ? (
        <Callout tone="warning" title="Ouvrez d’abord LinguaKarl dans votre navigateur">
          Le navigateur intégré à cette application ne permet pas l’installation : ouvrez {host} dans Chrome (Android) ou Safari (iPhone).
        </Callout>
      ) : state.canPrompt ? (
        <div className="ins-cta">
          <button type="button" className="btn btn-primary btn-lg" onClick={() => void install()}><Download size={18} aria-hidden="true" /> Installer LinguaKarl</button>
          <p>Gratuit, en un geste, sans magasin d’applications.</p>
        </div>
      ) : state.desktopBrowser === 'firefox' ? (
        <Callout tone="warning" title="Firefox ne sait pas installer LinguaKlar sur ordinateur">
          Ouvrez {host} dans Chrome, Edge ou Safari (Mac) pour l’installer : votre compte et votre progression vous y attendent.
        </Callout>
      ) : null}
      <div className="ins-platforms">{platforms}</div>
      <ul className="ins-perks">
        {perks.map(({ icon: Icon, text }) => <li key={text}><Icon size={17} strokeWidth={1.75} aria-hidden="true" />{text}</li>)}
      </ul>
    </div>
  );
}

/** Page publique /application, citée par la vitrine et l'écran de connexion. */
export default function InstallPage() {
  usePageHead(installHead);
  return (
    <div className="ins-page">
      <div className="container ins-page-inner">
        <header className="ins-page-head">
          <LogoMark size={60} />
          <div>
            <p className="eyebrow"><span className="eyebrow-line" /> Application</p>
            <h1>LinguaKlar sur votre téléphone et votre ordinateur</h1>
            <p className="ins-page-intro">Installez LinguaKlar sur Android, iPhone, iPad, PC ou Mac en quelques secondes, directement depuis votre
              navigateur. Vous retrouvez votre compte, vos cours et votre progression.</p>
          </div>
        </header>
        <InstallGuide />
        <p className="ins-page-back"><Link to="/connexion">Se connecter</Link> · <Link to="/">Découvrir LinguaKarl</Link></p>
      </div>
    </div>
  );
}

/** Guide dans l'espace connecté (menu du compte, bandeau de l'accueil). */
export function InstallDrawer({ onClose }: { onClose: () => void }) {
  return (
    <Drawer title="Installer l’application" description="Sur téléphone, tablette ou ordinateur, sans magasin d’applications." onClose={onClose}>
      <InstallGuide onInstalled={onClose} />
    </Drawer>
  );
}

/**
 * Bandeau des téléphones et tablettes (Android, iPhone, iPad) sur l'accueil de l'espace : « Installer » ouvre directement la
 * fenêtre du système quand le navigateur l'a proposée, sinon le guide. « Plus tard » le masque pendant 30 jours.
 */
export function InstallBanner({ onGuide }: { onGuide: () => void }) {
  const state = useInstall();
  const toast = useToast();
  const [hidden, setHidden] = useState(() => installPostponed());
  // Ordinateur (EVO-115) : seulement quand le navigateur sait installer (invite de Chrome ou d'Edge, Safari 17 ou plus).
  if (hidden || state.installed || (state.device === 'desktop' && !desktopCanInstall(state))) return null;
  async function install() {
    if (!state.canPrompt) { onGuide(); return; }
    const outcome = await promptInstall();
    if (outcome === 'accepted') toast(installedMessage(state.device));
    else if (outcome === 'unavailable') onGuide();
  }
  const later = () => { postponeInstall(); setHidden(true); };
  return (
    <aside className={`ins-banner lc-enter${state.device === 'desktop' ? ' is-desktop' : ''}`} aria-label="Installer l’application">
      <LogoMark size={36} />
      <div className="ins-banner-text">
        <strong>Installez LinguaKarl sur cet appareil</strong>
        <span>{state.device === 'desktop' ? 'Dans sa propre fenêtre, avec son icône dans le Dock ou la barre des tâches.' : 'Une icône sur l’écran d’accueil, en plein écran.'}</span>
      </div>
      <div className="ins-banner-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void install()}>{state.canPrompt ? 'Installer' : 'Comment faire'}</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={later}>Plus tard</button>
      </div>
    </aside>
  );
}
