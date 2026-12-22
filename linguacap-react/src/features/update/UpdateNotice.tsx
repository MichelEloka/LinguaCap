/**
 * Mise à jour de l'application annoncée avec son numéro de version (EVO-125) et ses nouveautés (EVO-139), dans l'espace
 * connecté :
 * - à l'ouverture, si la version diffère de la dernière ouverte sur cet appareil : fenêtre « LinguaKlar a été mis à jour »
 *   avec la version ; jamais à la toute première visite, une seule fois par version ;
 * - nouveautés (`release-notes.ts`) : celles de toutes les mises en production publiées depuis la dernière vue sur cet
 *   appareil (la plus récente seulement si aucune n'y a encore été vue), filtrées par profil, « Voir toutes les
 *   nouveautés » pour tous les profils, lien vers la page « Nouveautés » ; sans nouvelle entrée, la version seule ;
 * - application restée ouverte (appli installée, onglet gardé) : la version publiée (version.json) est relue au retour
 *   sur l'application, au plus toutes les 30 minutes ; si elle a changé, un bandeau propose « Mettre à jour » (la page se
 *   recharge, puis la fenêtre annonce la nouvelle version).
 * Fenêtre d'office : elle attend que le verrou, les textes à accepter et l'accueil plein écran soient refermés (`paused`)
 * et signale qu'elle est ouverte (`onOpenChange`) pour que « Préparer cet appareil » attende son tour.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { LogoMark } from '../../components/Logo';
import { Dialog } from '../../components/ui';
import { appVersion, publishedVersion, takeUpdatedVersion, versionLabel } from '../../app/version';
import { audienceTitles, notesFor, releaseDate, takeUnseenReleases, type ReleaseAudience, type ReleaseNote } from './release-notes';
import './update.css';

const CHECK_GAP_MS = 30 * 60_000;

/** Page « Nouveautés » de l'espace. */
export const RELEASES_PATH = '/espace/nouveautes';

interface Announcement { version: string; releases: ReleaseNote[] }

/**
 * Version et nouveautés à annoncer, lues une seule fois par chargement de la page (le double appel du mode strict de
 * React ou un nouvel affichage de l'espace ne les relisent pas) ; null une fois la fenêtre refermée.
 */
let pendingAnnouncement: Announcement | null | undefined;
function announcement(): Announcement | null {
  if (pendingAnnouncement === undefined) {
    const version = takeUpdatedVersion();
    const releases = takeUnseenReleases(version !== null);
    pendingAnnouncement = version ? { version, releases } : null;
  }
  return pendingAnnouncement;
}

export function UpdateNotice({ paused, onOpenChange, audiences }: {
  paused: boolean; onOpenChange?: (open: boolean) => void; audiences?: readonly ReleaseAudience[];
}) {
  const [announced, setAnnounced] = useState<Announcement | null>(announcement);
  const [everyone, setEveryone] = useState(false);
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

  const releases = announced?.releases ?? [];
  const filter = everyone || !audiences ? null : audiences;
  const shown = releases.filter((entry) => notesFor(entry, filter).length > 0);

  return (
    <>
      {open && announced && (
        <Dialog title="LinguaKlar a été mis à jour" onClose={dismiss}>
          <div className="up-body">
            <LogoMark size={40} className="up-mark" />
            <p>Vous utilisez maintenant la version <strong>{versionLabel(announced.version)}</strong>. Les nouveautés sont déjà en place : rien à faire de votre côté.</p>
          </div>
          {releases.length > 0 && (
            <div className="up-notes" aria-label="Nouveautés de cette mise à jour" role="region">
              {shown.length > 0
                ? <ReleaseList releases={shown} audiences={filter} level={3} />
                : <p className="up-none">Rien de nouveau pour votre profil dans cette mise à jour.</p>}
            </div>
          )}
          <div className="up-actions">
            {releases.length > 0 && audiences && (
              <button type="button" className="btn btn-ghost" aria-pressed={everyone} onClick={() => setEveryone(!everyone)}>
                {everyone ? 'Seulement pour mon profil' : 'Voir toutes les nouveautés'}
              </button>
            )}
            {releases.length > 0 && <Link className="btn btn-outline" to={RELEASES_PATH} onClick={dismiss}>Historique</Link>}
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

/**
 * Nouveautés de plusieurs mises en production : titre, version et date de chacune, puis ses nouveautés par profil
 * (`audiences` : ces profils seulement ; null : tous). `level` : niveau du titre de chaque entrée.
 */
export function ReleaseList({ releases, audiences, level = 2 }: {
  releases: readonly ReleaseNote[]; audiences: readonly ReleaseAudience[] | null; level?: 2 | 3;
}) {
  const Title = level === 2 ? 'h2' : 'h3';
  const Group = level === 2 ? 'h3' : 'h4';
  return (
    <div className="up-releases">
      {releases.map((entry) => (
        <article key={entry.version} className="up-release" aria-label={entry.version}>
          <header className="up-release-head">
            <Title>{entry.title}</Title>
            <p className="up-release-meta">
              <span className="up-tag" translate="no">{entry.version}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={entry.date}>{releaseDate(entry)}</time>
            </p>
          </header>
          {notesFor(entry, audiences).map((group) => (
            <section key={group.audience} className="up-group">
              <Group>{audienceTitles[group.audience]}</Group>
              <ul>{group.items.map((item) => <li key={item}>{item}</li>)}</ul>
            </section>
          ))}
        </article>
      ))}
    </div>
  );
}

/** « Version … » (profil, pied de page) et lien vers les nouveautés (`href` : page « Nouveautés » à ouvrir, rien sinon). */
export function VersionLine({ className, href = RELEASES_PATH }: { className?: string; href?: string | null }) {
  return (
    <p className={`up-version${className ? ` ${className}` : ''}`}>
      <span>Version {versionLabel()}</span>
      {href && <> <span aria-hidden="true">·</span> <Link to={href}>Nouveautés</Link></>}
    </p>
  );
}
