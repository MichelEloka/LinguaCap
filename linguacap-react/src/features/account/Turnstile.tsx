/*
 * Vérification anti-robot de l'inscription (Cloudflare Turnstile, plan vague 3 §7.3) : le script officiel est chargé à la
 * demande, sans paquet, en rendu explicite. Clé publique : `VITE_TURNSTILE_SITE_KEY` ; à défaut, sur un serveur de
 * développement, la clé de test publique de Cloudflare (toujours validée, jetons refusés par une vraie clé secrète).
 * Le simulateur (`npm run dev:mock`) n'appelle aucun service extérieur : la vérification y est simulée.
 * Le jeton obtenu part avec la demande (`captchaToken`) ; Identités le vérifie auprès de Cloudflare.
 */
import { useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck, ShieldAlert } from 'lucide-react';
import { isMockMode } from '../../integration/api';

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId?: string): void;
  remove(widgetId: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** Clé de test publique de Cloudflare (« toujours validée, visible ») : développement seulement. */
const TEST_SITE_KEY = '1x00000000000000000000AA';
export const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() || (import.meta.env.DEV ? TEST_SITE_KEY : '');
/** Jeton du simulateur (accepté seulement par mock-account.ts). */
export const MOCK_CAPTCHA_TOKEN = 'simulateur-anti-robot';

let scriptLoading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptLoading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.defer = true;
    const timer = window.setTimeout(() => fail(), 15_000);
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      scriptLoading = null;
      reject(new Error('Turnstile indisponible'));
    };
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return scriptLoading;
}

type Status = 'loading' | 'ready' | 'verified' | 'error';

/**
 * Widget anti-robot. `onToken` reçoit le jeton (ou null s'il expire ou échoue) ; changer `resetKey` redemande une
 * vérification (après un refus du service, par exemple).
 */
export function TurnstileWidget({ onToken, resetKey = 0 }: { onToken: (token: string | null) => void; resetKey?: number }) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const callback = useRef(onToken);
  callback.current = onToken;
  const [status, setStatus] = useState<Status>('loading');
  const [attempt, setAttempt] = useState(0);

  // Simulateur : vérification « invisible » réussie après un court instant, comme le mode géré de Turnstile.
  useEffect(() => {
    if (!isMockMode) return;
    setStatus('loading');
    callback.current(null);
    const timer = window.setTimeout(() => { setStatus('verified'); callback.current(MOCK_CAPTCHA_TOKEN); }, 350);
    return () => window.clearTimeout(timer);
  }, [resetKey]);

  useEffect(() => {
    if (isMockMode) return;
    if (!turnstileSiteKey) { setStatus('error'); return; }
    let active = true;
    setStatus('loading');
    loadTurnstile().then((api) => {
      if (!active || !container.current) return;
      widget.current = api.render(container.current, {
        sitekey: turnstileSiteKey, language: 'fr', theme: 'light', size: 'flexible', action: 'signup',
        callback: (token: string) => { setStatus('verified'); callback.current(token); },
        'expired-callback': () => { setStatus('ready'); callback.current(null); },
        'error-callback': () => { setStatus('error'); callback.current(null); },
      });
      setStatus('ready');
    }, () => { if (active) setStatus('error'); });
    return () => {
      active = false;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [attempt]);

  // Nouvelle vérification demandée par le formulaire (jeton refusé par le service).
  const firstReset = useRef(true);
  useEffect(() => {
    if (firstReset.current) { firstReset.current = false; return; }
    if (isMockMode || !widget.current || !window.turnstile) return;
    callback.current(null);
    setStatus('ready');
    window.turnstile.reset(widget.current);
  }, [resetKey]);

  if (status === 'error' && !isMockMode) {
    return (
      <div className="acct-captcha is-error" role="alert">
        <ShieldAlert size={20} aria-hidden="true" />
        <p><strong>Vérification anti-robot indisponible</strong>
          {turnstileSiteKey ? 'Elle n’a pas pu se charger : vérifiez votre connexion, puis réessayez.' : 'Elle n’est pas configurée sur ce site. Réessayez plus tard.'}</p>
        {turnstileSiteKey && (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setAttempt((value) => value + 1)}>
            <RefreshCw size={15} aria-hidden="true" /> Réessayer
          </button>
        )}
      </div>
    );
  }
  if (isMockMode) {
    return (
      <div className={`acct-captcha is-mock${status === 'verified' ? ' is-verified' : ''}`} role="status"
        aria-label={status === 'verified' ? 'Vérification anti-robot réussie' : 'Vérification anti-robot en cours'}>
        <span className="acct-captcha-icon" aria-hidden="true">{status === 'verified' ? <ShieldCheck size={20} /> : <span className="acct-spinner" />}</span>
        <p><strong>{status === 'verified' ? 'Vérification réussie' : 'Vérification en cours…'}</strong>Anti-robot simulé (simulateur)</p>
      </div>
    );
  }
  return (
    <div className="acct-captcha-frame">
      <div ref={container} className="acct-captcha-slot" />
      {status === 'loading' && <span className="kit-skeleton acct-captcha-skeleton" role="status" aria-label="Chargement de la vérification anti-robot…" />}
    </div>
  );
}
