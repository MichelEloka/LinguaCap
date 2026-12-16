/**
 * Briques partagées des mineurs et des pièces d'identité (EVO-102) : badge « Identité vérifiée » d'un suiveur et échéance
 * d'un élève de moins de 15 ans vue par son professeur référent ou l'administration.
 */
import { CircleCheck, Hourglass, ShieldCheck } from 'lucide-react';
import { Badge } from '../../components/ui';
import { daysLeftText, deadlineDay, deadlineTone, parisDaysLeft } from '../../integration/identity-checks';
import { firstNameOf } from '../exchanges/common';
import './minors.css';

/** Badge d'un suiveur dont l'administration a vérifié la pièce d'identité (lien actif seulement). */
export function IdentityVerifiedBadge() {
  return <Badge tone="green"><span className="mn-verified"><ShieldCheck size={12} aria-hidden="true" />Identité vérifiée</span></Badge>;
}

/** Texte court de l'échéance : « Suiveur attendu avant le 20 décembre (dans 4 jours) ». */
export function deadlineShort(deadline: string) {
  return `Suiveur attendu avant le ${deadlineDay(deadline)} (${daysLeftText(parisDaysLeft(deadline))})`;
}

/**
 * Échéance d'un élève de moins de 15 ans sans suiveur accepté, pour le professeur référent et l'administration ; une ligne
 * apaisée dès qu'un suiveur a accepté.
 */
export function MinorDeadlineNote({ deadline, accepted, learnerName }: { deadline: string | null; accepted: boolean; learnerName?: string }) {
  const who = learnerName ? firstNameOf(learnerName) : 'l’élève';
  if (accepted || !deadline) {
    if (!accepted) return null;
    return (
      <p className="mn-deadline is-ok" role="note">
        <CircleCheck size={16} aria-hidden="true" />
        <span>Un suiveur a accepté de suivre {who} : son compte de moins de 15 ans n’a plus d’échéance.</span>
      </p>
    );
  }
  const days = parisDaysLeft(deadline);
  return (
    <p className={`mn-deadline${deadlineTone(days) === 'urgent' ? ' is-urgent' : ''}`} role="note">
      <Hourglass size={16} aria-hidden="true" />
      <span>
        <strong>Suiveur à trouver avant le {deadlineDay(deadline)} ({daysLeftText(days)}).</strong>{' '}
        Sans parent ou tuteur qui accepte le lien d’ici là, le compte de {who} sera supprimé. Un suiveur que vous invitez est
        rattaché dès qu’il accepte.
      </span>
    </p>
  );
}
