/**
 * Élèves suivis par un suiveur, dans la fiche de son compte côté administration (EVO-022) : `followLinks` du détail du
 * compte (contrat 1.16.0), liens de tous états. Les noms viennent de la liste des comptes ; lire un fil ou retirer un
 * suivi se fait depuis la fiche de l'élève.
 */
import { Lock } from 'lucide-react';
import { Badge } from '../../components/ui';
import { Avatar } from '../../design/kit';
import { isOpenLink, linkStatusLabels, relationLabels, type FollowerLink } from '../../integration/followers';
import { linkMeta } from './follower-parts';
import './follower.css';

export function FollowedLinks({ links, users }: { links: FollowerLink[]; users: readonly { id: string; displayName: string }[] }) {
  if (!links.length) return <p className="admin-history-empty">Ce suiveur ne suit aucun élève pour le moment.</p>;
  const nameOf = (id: string) => users.find((user) => user.id === id)?.displayName ?? 'Élève';
  const sorted = [...links].sort((a, b) => Number(isOpenLink(b)) - Number(isOpenLink(a)) || b.createdAt.localeCompare(a.createdAt));
  return (
    <>
      <ul className="fl-links">
        {sorted.map((link) => {
          const status = linkStatusLabels[link.status];
          const name = nameOf(link.learnerId);
          return (
            <li key={link.id} className={`fl-link is-${link.status}`}>
              <Avatar name={name} id={link.learnerId} size={44} />
              <div className="fl-link-main">
                <div className="fl-link-top"><strong>{name}</strong><Badge tone={status.tone}>{status.staff}</Badge></div>
                <span className="fl-link-relation">
                  {relationLabels[link.relation].label}
                  {link.imposed && <span className="fl-imposed"><Lock size={12} aria-hidden="true" />Imposé, élève de moins de 15 ans</span>}
                </span>
                <small className="fl-link-meta">{linkMeta(link, 'staff')}</small>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="fl-hint">Pour lire un fil ou retirer un suivi, ouvrez la fiche de l’élève.</p>
    </>
  );
}
