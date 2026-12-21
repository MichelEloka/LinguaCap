/**
 * Lecteur YouTube du Ciné-club : lecteur officiel `www.youtube-nocookie.com` (seule origine autorisée par la CSP
 * `frame-src`), chargé uniquement après un clic explicite. Avant ce clic, rien ne part vers YouTube : ni cadre, ni
 * vignette, ni préconnexion. L'accord peut être mémorisé sur l'appareil (`lc-youtube-consent`) puis retiré.
 *
 * L'élève manipule la vidéo par LinguaKlar (EVO-083) : les commandes, le clavier et le plein écran de YouTube sont
 * coupés (paramètres officiels `controls=0`, `disablekb=1`, `fs=0`) et la barre « Commandes du lecteur YouTube » pilote
 * le cadre par son API `postMessage` (`enablejsapi=1`), sans script externe : lecture et pause, reculer et avancer de
 * 10 s, position dans la séquence (jamais en dehors), vitesse, sous-titres allemands, son, plein écran de LinguaKlar.
 * Les règles de YouTube interdisent tout calque posé sur le lecteur, et toute retouche de son logo : l'image et la barre
 * forment un seul bloc sombre, la barre collée sous l'image, jamais dessus. Pendant la lecture, la barre s'atténue après
 * 3 s sans geste et se rallume au toucher de l'image (le lecteur relance ou met en pause : la barre suit son état), au
 * passage de la souris ou au clavier ; en plein écran, elle s'efface et laisse l'image seule sur fond noir. Le lien
 * « Regarder sur YouTube » de la barre, aux couleurs de LinguaKlar avec une icône neutre, ouvre la vidéo au moment
 * regardé. La séquence s'arrête d'elle-même à sa fin.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MutableRefObject, type ReactNode } from 'react';
import {
  Captions, CaptionsOff, Clapperboard, ExternalLink, FastForward, Maximize, Minimize, Pause, Play, Rewind, RotateCcw, ShieldCheck,
  Volume2, VolumeX,
} from 'lucide-react';
import {
  formatTimecode, readYoutubeConsent, writeYoutubeConsent, youtubeConsentKey, youtubeEmbedUrl, youtubeOrigin, youtubeWatchUrl,
} from '../../integration/cine';

const consentEvent = 'linguacap:youtube-consent';

/** Accord YouTube : `granted` pour cette page, `remembered` s'il est mémorisé sur l'appareil. */
export function useYoutubeConsent() {
  const [remembered, setRemembered] = useState(readYoutubeConsent);
  const [granted, setGranted] = useState(remembered);
  useEffect(() => {
    // Accord donné ou retiré dans un autre lecteur de la page, ou dans un autre onglet.
    const sync = () => {
      const stored = readYoutubeConsent();
      setRemembered(stored);
      if (!stored) setGranted(false); else setGranted(true);
    };
    const storage = (event: StorageEvent) => { if (event.key === youtubeConsentKey) sync(); };
    window.addEventListener(consentEvent, sync);
    window.addEventListener('storage', storage);
    return () => { window.removeEventListener(consentEvent, sync); window.removeEventListener('storage', storage); };
  }, []);
  const grant = useCallback((remember: boolean) => {
    if (remember) { writeYoutubeConsent(true); setRemembered(true); window.dispatchEvent(new Event(consentEvent)); }
    setGranted(true);
  }, []);
  const revoke = useCallback(() => {
    writeYoutubeConsent(false);
    setRemembered(false);
    setGranted(false);
    window.dispatchEvent(new Event(consentEvent));
  }, []);
  return { granted, remembered, grant, revoke };
}

/** Commandes du lecteur chargé (sans effet tant qu'il n'a pas répondu). */
export interface YoutubeControls {
  ready: boolean;
  /** Dernier temps reçu du lecteur (secondes dans la vidéo), null avant la première lecture. */
  currentTime: () => number | null;
  seek: (seconds: number, play?: boolean) => void;
  play: () => void;
  pause: () => void;
}

interface PlayerMessage { event?: string; info?: unknown }
interface PlayerInfo { currentTime?: unknown; playerState?: unknown; playbackRate?: unknown; muted?: unknown }
const PLAYING = 1;
const BUFFERING = 3;
/** Saut des boutons « reculer » et « avancer », et des touches J et L ; les flèches sautent de 5 s. */
const SKIP = 10;
/** Délai sans geste après lequel la barre s'atténue pendant la lecture (et s'efface en plein écran). */
export const controlsIdleMs = 3000;
/** Vitesses proposées : ralentir aide à comprendre. */
export const playbackRates = [0.5, 0.75, 1, 1.25] as const;
const rateLabel = (rate: number) => `${String(rate).replace('.', ',')}×`;

/** Écran d'accord : explique ce que YouTube reçoit, propose de mémoriser le choix ou d'ouvrir la vidéo sur YouTube. */
function ConsentGate({ title, watchUrl, onGrant }: { title: string; watchUrl: string; onGrant: (remember: boolean) => void }) {
  const [remember, setRemember] = useState(false);
  return (
    <div className="yt-gate" role="group" aria-label={`Vidéo YouTube : ${title}`}>
      <div className="yt-gate-body">
        <span className="yt-gate-icon" aria-hidden="true"><Clapperboard size={20} strokeWidth={1.75} /></span>
        <h3 className="yt-gate-title">La vidéo est hébergée par YouTube</h3>
        <p className="yt-gate-text">
          Elle se regarde dans le lecteur officiel de YouTube. En la chargeant, YouTube (Google) reçoit des données de connexion,
          comme votre adresse IP. Rien ne lui est envoyé avant votre clic.
        </p>
        <button type="button" className="btn btn-primary yt-gate-button" onClick={() => onGrant(remember)}>
          <Play size={17} fill="currentColor" aria-hidden="true" /> Charger la vidéo YouTube
        </button>
        <label className="yt-gate-remember">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          Se souvenir de mon choix sur cet appareil
        </label>
        <a className="yt-gate-link" href={watchUrl} target="_blank" rel="noopener noreferrer">
          Ou regarder directement sur YouTube <ExternalLink size={13} aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}

/**
 * Lecteur d'une séquence : écran d'accord, puis cadre YouTube borné à [start, end] avec sous-titres allemands, piloté
 * par la barre de LinguaKlar. `controlsRef` donne les commandes au parent (éditeur : « Prendre le temps actuel ») ;
 * `onTime` suit le temps courant.
 */
export function YoutubePlayer({ videoId, title, start, end, watchUrl, controlsRef, onTime, onEnded, actions, showReplay = true }: {
  videoId: string; title: string; start: number; end: number; watchUrl: string;
  controlsRef?: MutableRefObject<YoutubeControls | null>;
  onTime?: (seconds: number) => void;
  onEnded?: () => void;
  /** Actions supplémentaires de la barre du lecteur. */
  actions?: ReactNode;
  /** « Revoir la séquence » (masqué dans l'éditeur, qui a ses propres commandes). */
  showReplay?: boolean;
}) {
  const { granted, remembered, grant, revoke } = useYoutubeConsent();
  const frame = useRef<HTMLIFrameElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const widgetId = useRef(Math.floor(Math.random() * 1_000_000) + 1);
  const [mount, setMount] = useState(0);
  const [autoplay, setAutoplay] = useState(false);
  const [ready, setReady] = useState(false);
  const [time, setTime] = useState<number | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [ended, setEnded] = useState(false);
  const [awake, setAwake] = useState(true);
  const sleepTimer = useRef<number | undefined>(undefined);
  const timeRef = useRef<number | null>(null);
  const stateRef = useRef<number | null>(null);
  const endedRef = useRef(false);
  const callbacks = useRef({ onTime, onEnded });
  callbacks.current = { onTime, onEnded };
  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled === true;

  const command = useCallback((func: string, args: unknown[] = []) => {
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: widgetId.current, channel: 'widget' }), youtubeOrigin);
  }, []);

  // Nouvelle séquence ou nouveau chargement : état remis à zéro.
  useEffect(() => {
    setReady(false); setTime(null); setEnded(false); setPlaying(false); setScrub(null);
    timeRef.current = null; stateRef.current = null; endedRef.current = false;
  }, [videoId, start, end, mount, granted]);

  // Messages du lecteur : prêt, temps courant, état de lecture, vitesse, son. Arrêt à la fin de la séquence.
  useEffect(() => {
    if (!granted) return;
    function receive(event: MessageEvent) {
      if (event.origin !== youtubeOrigin || event.source !== frame.current?.contentWindow) return;
      let data: PlayerMessage;
      try { data = typeof event.data === 'string' ? JSON.parse(event.data) as PlayerMessage : event.data as PlayerMessage; } catch { return; }
      if (!data || typeof data !== 'object') return;
      if (data.event === 'onReady' || data.event === 'initialDelivery') setReady(true);
      const info = data.info && typeof data.info === 'object' ? data.info as PlayerInfo : null;
      const state = data.event === 'onStateChange' && typeof data.info === 'number' ? data.info
        : info && typeof info.playerState === 'number' ? info.playerState : null;
      if (state !== null) {
        stateRef.current = state;
        setPlaying(state === PLAYING || state === BUFFERING);
      }
      if (info && typeof info.playbackRate === 'number') setRate(info.playbackRate);
      if (info && typeof info.muted === 'boolean') setMuted(info.muted);
      if (info && typeof info.currentTime === 'number') {
        setReady(true);
        timeRef.current = info.currentTime;
        setTime(info.currentTime);
        callbacks.current.onTime?.(info.currentTime);
        if (info.currentTime >= end - .3 && stateRef.current === PLAYING && !endedRef.current) {
          endedRef.current = true;
          setEnded(true);
          setPlaying(false);
          command('pauseVideo');
          callbacks.current.onEnded?.();
        }
      }
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [granted, end, command]);

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(shell.current) && document.fullscreenElement === shell.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  // Le lecteur ne parle qu'après un message « listening » : on l'envoie jusqu'à sa première réponse.
  const listen = useCallback(() => {
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (timeRef.current !== null || tries > 40) { window.clearInterval(timer); return; }
      frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: widgetId.current, channel: 'widget' }), youtubeOrigin);
    }, 250);
  }, []);

  /** Position bornée à la séquence (jamais au-delà de sa fin, où la lecture s'arrête). */
  const bounded = useCallback((seconds: number) => Math.min(Math.max(start, seconds), Math.max(start, end - .5)), [start, end]);

  const seek = useCallback((seconds: number, play = false) => {
    endedRef.current = false;
    setEnded(false);
    const target = bounded(seconds);
    timeRef.current = target;
    setTime(target);
    command('seekTo', [target, true]);
    if (play) command('playVideo');
  }, [bounded, command]);

  const replay = useCallback(() => {
    endedRef.current = false;
    setEnded(false);
    if (ready) {
      command('seekTo', [start, true]);
      command('playVideo');
    } else {
      setAutoplay(true);
      setMount((value) => value + 1);
    }
  }, [ready, start, command]);

  const toggle = useCallback(() => {
    if (!ready) return;
    if (playing) { command('pauseVideo'); setPlaying(false); return; }
    // Fin de la séquence atteinte : la lecture reprend au début.
    if (endedRef.current || (timeRef.current ?? start) >= end - .5) { replay(); return; }
    command('playVideo');
    setPlaying(true);
  }, [ready, playing, start, end, command, replay]);

  const skip = useCallback((delta: number) => {
    if (!ready) return;
    seek((timeRef.current ?? start) + delta, playing);
  }, [ready, start, playing, seek]);

  const changeRate = (next: number) => { setRate(next); command('setPlaybackRate', [next]); };
  const toggleMute = () => { command(muted ? 'unMute' : 'mute'); setMuted(!muted); };
  const toggleCaptions = () => {
    if (captions) {
      command('unloadModule', ['captions']);
    } else {
      command('loadModule', ['captions']);
      command('setOption', ['captions', 'track', { languageCode: 'de' }]);
    }
    setCaptions(!captions);
  };
  /** Barre rallumée, puis atténuée après {@link controlsIdleMs} sans geste (seulement pendant la lecture, par le style). */
  const wake = useCallback(() => {
    setAwake(true);
    window.clearTimeout(sleepTimer.current);
    sleepTimer.current = window.setTimeout(() => setAwake(false), controlsIdleMs);
  }, []);
  useEffect(() => () => window.clearTimeout(sleepTimer.current), []);
  // Lecture lancée ou arrêtée (bouton, clavier ou toucher de l'image, que le lecteur traite lui-même) : barre rallumée.
  useEffect(() => { wake(); }, [playing, fullscreen, wake]);
  // Toucher ou clic sur l'image : le cadre prend le focus et la page le perd ; la barre se rallume.
  useEffect(() => {
    if (!granted) return;
    let timer = 0;
    const blur = () => { timer = window.setTimeout(() => { if (document.activeElement === frame.current) wake(); }, 0); };
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('blur', blur); window.clearTimeout(timer); };
  }, [granted, wake]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void shell.current?.requestFullscreen().catch(() => undefined);
  };

  /** Raccourcis du lecteur (focus dans le lecteur) : Espace ou K, flèches (5 s), J et L (10 s). */
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (event.altKey || event.ctrlKey || event.metaKey || target.closest('input, select, textarea')) return;
    const key = event.key.toLowerCase();
    const action = key === ' ' || key === 'k' ? toggle
      : key === 'arrowleft' ? () => skip(-5) : key === 'arrowright' ? () => skip(5)
        : key === 'j' ? () => skip(-SKIP) : key === 'l' ? () => skip(SKIP) : null;
    wake();
    if (!action || (key === ' ' && target.closest('button'))) return;
    event.preventDefault();
    action();
  };

  useEffect(() => {
    if (!controlsRef) return;
    controlsRef.current = {
      ready,
      currentTime: () => timeRef.current,
      seek,
      play: () => { command('playVideo'); setPlaying(true); },
      pause: () => { command('pauseVideo'); setPlaying(false); },
    };
  }, [controlsRef, ready, command, seek]);
  useEffect(() => () => { if (controlsRef) controlsRef.current = null; }, [controlsRef]);

  if (!granted) {
    return <div className="yt-player"><ConsentGate title={title} watchUrl={watchUrl} onGrant={grant} /></div>;
  }

  const length = Math.max(1, end - start);
  const elapsed = scrub ?? (time === null ? 0 : Math.min(length, Math.max(0, time - start)));
  const commit = () => { if (scrub !== null) { seek(start + scrub, playing); setScrub(null); } };
  const src = youtubeEmbedUrl(videoId, { start, end, autoplay, origin: window.location.origin });
  // Sur YouTube, la vidéo reprend au moment regardé ; la lecture s'arrête ici.
  const watchAt = time === null ? watchUrl : youtubeWatchUrl(watchUrl, time);
  const openOnYoutube = () => { if (playing) { command('pauseVideo'); setPlaying(false); } };
  return (
    <div className={`yt-player is-loaded${fullscreen ? ' is-fullscreen' : ''}`} ref={shell} onKeyDown={keys}>
      <div className={`yt-stage${playing ? ' is-playing' : ''}${awake ? ' is-awake' : ''}`}
        onPointerEnter={wake} onPointerMove={wake} onPointerDown={wake}>
        <div className="yt-frame">
          <iframe key={`${videoId}-${start}-${end}-${mount}`} ref={frame} src={src} title={`Lecteur YouTube : ${title}`} onLoad={listen}
            allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" />
        </div>
        <div className="yt-controls" role="group" aria-label="Commandes du lecteur YouTube">
          <div className="yt-seek-row">
            <span className="yt-progress-time" aria-hidden="true">{formatTimecode(elapsed)}</span>
            <input type="range" className="yt-seek" min={0} max={length} step={1} value={Math.round(elapsed)} disabled={!ready}
              aria-label="Position dans la séquence" aria-valuetext={`${formatTimecode(elapsed)} sur ${formatTimecode(length)}`}
              style={{ '--yt-fill': `${(elapsed / length) * 100}%` } as CSSProperties}
              onChange={(event) => setScrub(Number(event.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
            <span className="yt-progress-time" aria-hidden="true">{formatTimecode(length)}</span>
          </div>
          <div className="yt-buttons">
            <button type="button" className="yt-button" onClick={() => skip(-SKIP)} disabled={!ready} aria-label={`Reculer de ${SKIP} secondes`}>
              <Rewind size={17} aria-hidden="true" /><span aria-hidden="true">{SKIP} s</span>
            </button>
            <button type="button" className="yt-button is-main" onClick={toggle} disabled={!ready} aria-label={playing ? 'Pause' : 'Lecture'}>
              {playing ? <Pause size={20} fill="currentColor" aria-hidden="true" /> : <Play size={20} fill="currentColor" aria-hidden="true" />}
            </button>
            <button type="button" className="yt-button" onClick={() => skip(SKIP)} disabled={!ready} aria-label={`Avancer de ${SKIP} secondes`}>
              <span aria-hidden="true">{SKIP} s</span><FastForward size={17} aria-hidden="true" />
            </button>
            <span className="yt-buttons-gap" aria-hidden="true" />
            <label className="yt-rate">
              <span className="sr-only">Vitesse de lecture</span>
              <select value={rate} disabled={!ready} onChange={(event) => changeRate(Number(event.target.value))}>
                {playbackRates.map((value) => <option key={value} value={value}>{rateLabel(value)}</option>)}
              </select>
            </label>
            <button type="button" className={`yt-button${captions ? ' is-on' : ''}`} onClick={toggleCaptions} disabled={!ready}
              aria-pressed={captions} aria-label="Sous-titres allemands">
              {captions ? <Captions size={18} aria-hidden="true" /> : <CaptionsOff size={18} aria-hidden="true" />}
            </button>
            <button type="button" className="yt-button" onClick={toggleMute} disabled={!ready} aria-pressed={muted} aria-label={muted ? 'Remettre le son' : 'Couper le son'}>
              {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            </button>
            <a className="yt-button yt-watch" href={watchAt} target="_blank" rel="noopener noreferrer" onClick={openOnYoutube}
              aria-label="Regarder sur YouTube (nouvel onglet)">
              <ExternalLink size={16} aria-hidden="true" /><span aria-hidden="true"><span className="yt-watch-prefix">Regarder sur </span>YouTube</span>
            </a>
            {canFullscreen && (
              <button type="button" className="yt-button" onClick={toggleFullscreen} aria-label={fullscreen ? 'Quitter le plein écran' : 'Plein écran'}>
                {fullscreen ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>
      </div>
      {(showReplay || actions) && (
        <div className="yt-bar">
          <div className="yt-bar-actions">
            {showReplay && (
              <button type="button" className={`btn btn-sm ${ended ? 'btn-primary' : 'btn-soft'}`} onClick={replay}>
                <RotateCcw size={15} aria-hidden="true" /> Revoir la séquence
              </button>
            )}
            {actions}
          </div>
        </div>
      )}
      <p className="yt-privacy">
        <ShieldCheck size={14} aria-hidden="true" />
        <span>Lecteur YouTube chargé à votre demande{remembered ? ' (choix mémorisé sur cet appareil)' : ''}.<span className="yt-keys"> Clavier : Espace, ← →.</span></span>
        {remembered
          ? <button type="button" className="text-link" onClick={revoke}>Retirer mon accord</button>
          : <button type="button" className="text-link" onClick={revoke}>Fermer le lecteur</button>}
      </p>
    </div>
  );
}
