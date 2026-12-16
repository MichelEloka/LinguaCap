/**
 * Bandeau de l'élève de moins de 15 ans sans suiveur accepté (EVO-102) : jours restants avant l'échéance (ton qui
 * s'intensifie sous 7 jours), ce qui arrive à l'échéance et le chemin vers l'invitation d'un suiveur (« Mes suiveurs »).
 * Rien n'est bloqué : l'élève garde tout son espace pendant les 30 jours. Le bandeau disparaît dès qu'un suiveur a
 * accepté (signal `followers` : liste relue en direct). Masqué sur les écrans de travail en plein écran.
 */
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Hourglass, MailCheck, UserPlus, UsersRound } from 'lucide-react';
import { requestApi, type MinorStatus } from '../../integration/api';
import { parseFollowerLinks, type FollowerLink } from '../../integration/followers';
import { useLiveSignal } from '../../integration/live';
import { daysLeftText, deadlineDay, deadlineTone, parisDaysLeft } from '../../integration/identity-checks';
import { isFocusScreen } from '../workspace/WorkspaceFrame';
import './minors.css';

/** Titre selon les jours restants : l'urgence se lit d'abord. */
function titleOf(days: number) {
  if (days <= 0) return 'Dernier jour pour qu’un suiveur accepte de vous suivre';
  if (days === 1) return 'Plus qu’un jour pour qu’un suiveur accepte de vous suivre';
  if (deadlineTone(days) === 'urgent') return `Plus que ${days} jours pour qu’un suiveur accepte de vous suivre`;
  return 'Invitez un parent ou un tuteur à suivre vos progrès';
}

export function MinorDeadlineBanner({ token, minor }: { token: string; minor: MinorStatus | undefined }) {
  const { pathname } = useLocation();
  const [links, setLinks] = useState<FollowerLink[] | null>(null);
  const [reload, setReload] = useState(0);
  const active = Boolean(minor?.deadline) && !minor?.followerAccepted;
  // Invitation acceptée, envoyée ou retirée : relu en direct.
  useLiveSignal(['followers'], () => setReload((value) => value + 1));

  useEffect(() => {
    if (!active) return;
    let current = true;
    requestApi('/me/followers', token).then(
      (raw) => { if (current) setLinks(parseFollowerLinks(raw)); },
      () => { /* liste indisponible : le bandeau garde l'invitation */ },
    );
    return () => { current = false; };
  }, [token, active, reload]);

  if (!active || !minor?.deadline || isFocusScreen(pathname)) return null;
  // Un suiveur vient d'accepter : le bandeau disparaît sans attendre la relecture du profil.
  if (links?.some((link) => link.status === 'active')) return null;
  const days = parisDaysLeft(minor.deadline);
  const tone = deadlineTone(days);
  const waiting = (links ?? []).filter((link) => link.status === 'invited');
  const proposals = (links ?? []).filter((link) => link.status === 'pending_learner');

  return (
    <section className={`mn-banner is-${tone} lc-enter`} aria-label="Suiveur à trouver">
      <span className="mn-banner-icon" aria-hidden="true"><Hourglass size={20} /></span>
      <div className="mn-banner-text">
        <strong>{titleOf(days)}</strong>
        <p>
          Vous avez moins de 15 ans : un parent ou un tuteur doit accepter de suivre vos progrès d’ici le {deadlineDay(minor.deadline)}
          {' '}({daysLeftText(days)}). Sans suiveur à cette date, votre compte et vos données seront supprimés. D’ici là, tout votre espace
          reste ouvert.
        </p>
        {waiting.length > 0 && (
          <span className="mn-banner-pending">
            <MailCheck size={15} aria-hidden="true" />
            {waiting.length === 1
              ? `Invitation envoyée à ${waiting[0].displayName} : elle attend sa réponse.`
              : `${waiting.length} invitations envoyées attendent une réponse.`}
          </span>
        )}
        {proposals.length > 0 && (
          <span className="mn-banner-pending">
            <UsersRound size={15} aria-hidden="true" />
            {proposals.length === 1 ? `Votre professeur vous propose ${proposals[0].displayName} : acceptez-le dans « Mes suiveurs ».`
              : `${proposals.length} suiveurs vous sont proposés : répondez dans « Mes suiveurs ».`}
          </span>
        )}
      </div>
      <div className="mn-banner-actions">
        {waiting.length || proposals.length ? (
          <Link className="btn btn-primary btn-sm" to="/espace/profil?onglet=suiveurs"><UsersRound size={16} aria-hidden="true" /> Voir mes suiveurs</Link>
        ) : (
          <Link className="btn btn-primary btn-sm" to="/espace/profil?onglet=suiveurs&inviter=1"><UserPlus size={16} aria-hidden="true" /> Inviter un suiveur</Link>
        )}
      </div>
    </section>
  );
}
