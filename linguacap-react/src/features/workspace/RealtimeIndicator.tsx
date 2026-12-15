/**
 * Témoin du temps réel (EVO-065) : discret tant que tout va bien (rien n'est affiché), il signale une coupure qui dure
 * (plus de 8 s, onglet visible) : les écrans gardent leurs données et se remettront à jour seuls au retour du canal.
 */
import { useEffect, useState } from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { useRealtimeStatus } from '../../integration/realtime';

const DELAY_MS = 8_000;

export function RealtimeIndicator() {
  const status = useRealtimeStatus();
  const [shown, setShown] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);

  useEffect(() => {
    if (status !== 'offline' || document.visibilityState !== 'visible') { setShown(false); return undefined; }
    const timer = window.setTimeout(() => setShown(true), DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (!shown || status !== 'offline') return null;
  return (
    <p className="ws-live-notice" role="status">
      {online ? <RefreshCw size={14} aria-hidden="true" className="ws-live-spin" /> : <CloudOff size={14} aria-hidden="true" />}
      {online ? 'Reconnexion… les écrans se mettront à jour seuls.' : 'Hors ligne : les données affichées seront mises à jour au retour du réseau.'}
    </p>
  );
}
