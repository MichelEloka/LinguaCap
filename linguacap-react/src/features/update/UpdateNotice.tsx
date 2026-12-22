/**
 * Mise à jour de l'application annoncée avec son numéro de version (EVO-125), dans l'espace connecté :
 * - à l'ouverture, si la version diffère de la dernière ouverte sur cet appareil : fenêtre « LinguaKlar a été mis à jour »
 *   avec la version ; jamais à la toute première visite, une seule fois par version ;
 * - application restée ouverte (appli installée, onglet gardé) : la version publiée (version.json) est relue au retour
 *   sur l'application, au plus toutes les 30 minutes ; si elle a changé, un bandeau propose « Mettre à jour » (la page se
 *   recharge, puis la fenêtre annonce la nouvelle version).
 * Fenêtre d'office : elle attend que le verrou, les textes à accepter et l'accueil plein écran soient refermés (`paused`)
 * et signale qu'elle est ouverte (`onOpenChange`) pour que « Préparer cet appareil » attende son tour.
 */
import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { Dialog } from '../../components/ui';
import { appVersion, publishedVersion, takeUpdatedVersion, versionLabel } from '../../app/version';
import './update.css';

const CHECK_GAP_MS = 30 * 60_000;

/**
 * Version à annoncer, lue une seule fois par chargement de la page (le double appel du mode strict de React ou un
 * nouvel affichage de l'espace ne la relisent pas) ; null une fois la fenêtre refermée.
 */
let pendingAnnouncement: string | null | undefined;
const announcement = () => (pendingAnnouncement === undefined ? (pendingAnnouncement = takeUpdatedVersion()) : pendingAnnouncement);

export function UpdateNotice({ paused, onOpenChange }: { paused: boolean; onOpenChange?: (open: boolean) => void }) {
  const [announced, setAnnounced] = useState<string | null>(announcement);
  const dismiss = () => { pendingAnnouncement = null; setAnnounced(null); };
  const [available, setAvailable] = useState<string | null>(null);
  // Première vérification au premier retour sur l'application (onglet rouvert, fenêtre reprise), puis toutes les 30 minutes au plus.
  const lastCheck = useRef(0);
  const open = Boolean(announced) && !paused;

  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);

  useEffect(() => {
    let controller: AbortController | null = null;
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck.current < CHECK_GAP_MS) return;
      lastCheck.current = Date.now();
      controller?.abort();
      controller = new AbortController();
      void publishedVersion(controller.signal).then((version) => {
        if (version && version !== appVersion) setAvailable(version);
      });
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => { document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); controller?.abort(); };
  }, []);

  return (
    <>
      {open && announced && (
        <Dialog title="LinguaKlar a été mis à jour" onClose={dismiss}>
          <div className="up-body">
            <span className="up-icon" aria-hidden="true"><Sparkles size={22} /></span>
            <p>Vous utilisez maintenant la version <strong>{versionLabel(announced)}</strong>. Les nouveautés sont déjà en place : rien à faire de votre côté.</p>
          </div>
          <div className="up-actions">
            <button type="button" className="btn btn-primary" onClick={dismiss}>Continuer</button>
          </div>
        </Dialog>
      )}
      {available && !open && (
        <div className="up-banner" role="status">
          <span>Une nouvelle version de LinguaKlar est prête (<strong>{versionLabel(available)}</strong>).</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
            <RefreshCw size={15} aria-hidden="true" /> Mettre à jour
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAvailable(null)}>Plus tard</button>
        </div>
      )}
    </>
  );
}

/** « Version … » (profil, pied de page). */
export function VersionLine({ className }: { className?: string }) {
  return <p className={`up-version${className ? ` ${className}` : ''}`}>Version {versionLabel()}</p>;
}
