/**
 * « Ma fiche dans l'annuaire » (EVO-023, plan vague 4 §8.2, §8.7) : aperçu de la fiche telle que la voient les élèves sans
 * professeur, sous la carte « Enseignement » du profil du professeur (`TeachingCard.tsx`). Tient la promesse « Votre carte
 * peut être proposée aux élèves » : état (proposée ou non), raisons d'absence avec la marche à suivre, demandes en attente.
 * Relue après chaque enregistrement du profil (`revision`). Route : `GET /me/directory-card`. La fiche porte l'école du
 * professeur ; l'interrupteur « Apparaître dans la recherche des élèves » (EVO-105) vient de TeachingCard (`control`).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CircleCheck, Eye, EyeOff, Inbox, TriangleAlert } from 'lucide-react';
import { Badge } from '../../components/ui';
import { Card, Skeleton } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { directoryReasonLabels, parseDirectoryCard, parseRequestList, type DirectoryCardView } from '../../integration/directory';
import { REQUESTS_PATH } from './directory-navigation';
import { DirectoryTeacherCard } from './directory-parts';
import './directory.css';

/** `control` : interrupteur « Apparaître dans la recherche des élèves » (EVO-105), en tête de la colonne d'état. */
export function DirectoryPreview({ token, revision, control }: { token: string; revision: string; control?: ReactNode }) {
  const [view, setView] = useState<DirectoryCardView | null | undefined>(undefined);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    let active = true;
    requestApi('/me/directory-card', token).then((value) => { if (active) setView(parseDirectoryCard(value)); }, () => { if (active) setView(null); });
    requestApi('/teacher-requests?status=pending', token)
      .then((value) => { if (active) setPending(parseRequestList(value).filter((request) => request.status === 'pending').length); }, () => undefined);
    return () => { active = false; };
  }, [token, revision]);

  // Annuaire indisponible (service antérieur) : pas d'aperçu plutôt qu'une promesse non tenue.
  if (view === null) return null;
  return (
    <Card title="Ma fiche dans l’annuaire" icon={<Eye size={18} />} className="dir-preview-card"
      description="Ce que voient les élèves sans professeur qui cherchent un accompagnement, avec vos élèves suivis et la moyenne de leurs avis. Sans tarif.">
      {view === undefined ? (
        <div className="dir-preview" role="status" aria-label="Chargement de l’aperçu de votre fiche">
          <Skeleton height={320} radius={22} />
          <div className="dir-preview-side"><Skeleton width="70%" height={18} /><Skeleton /><Skeleton width="85%" /></div>
        </div>
      ) : (
        <div className="dir-preview">
          <DirectoryTeacherCard teacher={view.card} as="section" heading="h3" />
          <div className="dir-preview-side">
            {control}
            <span className="dir-preview-state">{view.listed
              ? <Badge tone="green"><CircleCheck size={12} aria-hidden="true" /> Proposée aux élèves</Badge>
              : <Badge tone={view.hidden ? 'red' : 'amber'}><EyeOff size={12} aria-hidden="true" /> Non proposée</Badge>}</span>
            {view.listed ? (
              <p className="dir-note"><CircleCheck size={15} aria-hidden="true" />
                Votre fiche figure dans l’annuaire, dans un ordre tiré au sort chaque jour. Les élèves vous envoient une demande de suivi ; vous avez
                7 jours pour répondre.</p>
            ) : (
              <>
                <p className="dir-note"><TriangleAlert size={15} aria-hidden="true" />Votre fiche n’est pas proposée aux élèves pour le moment :</p>
                <ul className="dir-checks" aria-label="Pour apparaître dans l’annuaire">
                  {view.reasons.map((reason) => (
                    <li key={reason} className={`dir-check${reason === 'hidden' ? ' is-hidden' : ''}`}>
                      <span aria-hidden="true">{reason === 'hidden' ? <EyeOff size={15} /> : <TriangleAlert size={15} />}</span>
                      <strong>{directoryReasonLabels[reason].title}</strong>
                      <small>{directoryReasonLabels[reason].hint}</small>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {pending > 0 && (
              <Link className="btn btn-soft" to={REQUESTS_PATH}>
                <Inbox size={17} aria-hidden="true" /> {pending} demande{pending > 1 ? 's' : ''} de suivi en attente <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
