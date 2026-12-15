/**
 * Témoin du réseau et du temps réel (EVO-065, EVO-067), discret tant que tout va bien (rien n'est affiché) :
 * - hors ligne (après 1,5 s, pour ignorer un simple accroc) : l'application reste utilisable, les réponses sont gardées
 *   sur l'appareil, avec le nombre d'écritures en attente ;
 * - retour d'Internet : « Connexion rétablie », avec les réponses envoyées (et celles refusées), quelques secondes ;
 * - en ligne mais canal temps réel coupé plus de 8 s (onglet visible) : reconnexion en cours.
 */
import { useEffect, useState } from 'react';
import { CloudOff, RefreshCw, Wifi } from 'lucide-react';
import { useNetwork } from '../../integration/offline';
import { useRealtimeStatus } from '../../integration/realtime';

const DELAY_MS = 8_000;
const OFFLINE_DELAY_MS = 1_500;
const BACK_MS = 6_000;

const answers = (count: number) => `${count} ${count > 1 ? 'réponses' : 'réponse'}`;

export function RealtimeIndicator() {
  const status = useRealtimeStatus();
  const network = useNetwork();
  const [shown, setShown] = useState(false);
  const [offlineShown, setOfflineShown] = useState(false);
  const [back, setBack] = useState<string | null>(null);

  useEffect(() => {
    if (network.online) return undefined;
    const timer = window.setTimeout(() => setOfflineShown(true), OFFLINE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [network.online]);

  // Retour du réseau après un bandeau « Hors ligne » : message bref ; l'envoi groupé le complète.
  useEffect(() => {
    if (!network.online || !offlineShown) return;
    setOfflineShown(false);
    setBack('Connexion rétablie : vos écrans se mettent à jour.');
  }, [network.online, offlineShown]);

  useEffect(() => {
    const sync = network.lastSync;
    if (!sync || Date.now() - sync.at > BACK_MS) return;
    setBack(`Connexion rétablie : ${answers(sync.sent)} ${sync.sent > 1 ? 'envoyées' : 'envoyée'}${sync.failed ? `, ${sync.failed} refusée${sync.failed > 1 ? 's' : ''} par le service` : ''}.`);
  }, [network.lastSync]);

  useEffect(() => {
    if (!back) return undefined;
    const timer = window.setTimeout(() => setBack(null), BACK_MS);
    return () => window.clearTimeout(timer);
  }, [back]);

  useEffect(() => {
    if (status !== 'offline' || document.visibilityState !== 'visible') { setShown(false); return undefined; }
    const timer = window.setTimeout(() => setShown(true), DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (!network.online && offlineShown) {
    return (
      <p className="ws-live-notice is-offline" role="status">
        <CloudOff size={14} aria-hidden="true" />
        <span>Hors ligne : vous pouvez continuer, vos réponses sont gardées sur cet appareil
          {network.pending > 0 ? ` (${network.pending} en attente)` : ''} et partiront au retour d’Internet.</span>
      </p>
    );
  }
  if (back) {
    return <p className="ws-live-notice is-back" role="status"><Wifi size={14} aria-hidden="true" /><span>{back}</span></p>;
  }
  if (!shown || status !== 'offline' || !network.online) return null;
  return (
    <p className="ws-live-notice" role="status">
      <RefreshCw size={14} aria-hidden="true" className="ws-live-spin" /> Reconnexion… les écrans se mettront à jour seuls.
    </p>
  );
}
