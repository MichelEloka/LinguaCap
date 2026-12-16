/**
 * Ligne « Suiveurs » de la fiche élève (EVO-022, plan vague 4 §7.6), insérée par le lot F10 dans `LearnerSheet.tsx` :
 * « Suiveurs : Claire Durand (parent) », mention « Moins de 15 ans », et « Gérer » qui ouvre la gestion dans un panneau.
 *
 * Signature partagée (§11.4) : `LearnerFollowersLine({ token, learnerId, canInvite })`. Facultatifs : `learnerName`
 * (phrases au prénom) et `viewerRole` (sinon lu par GET /me). Rien ne s'affiche pour un compte qui n'est ni le référent
 * ni l'administration (403 de GET /learners/{id}/followers) : correcteur, équipe, autre professeur.
 */
import { useEffect, useState } from 'react';
import { ChevronRight, Hourglass, ShieldAlert, UsersRound } from 'lucide-react';
import { Drawer } from '../../design/kit';
import { requestApi, type AccountRole } from '../../integration/api';
import { isOpenLink, type LearnerFollowers } from '../../integration/followers';
import { FollowersManager, readLearnerFollowers, type FollowerManagerRole } from './FollowersManager';
import { relationShort } from './follower-parts';
import { daysLeftText, deadlineTone, parisDaysLeft } from '../../integration/identity-checks';
import './follower.css';
import { useLiveTick } from '../../integration/live';

/** Résumé : « Claire Durand (parent) », « Claire Durand (parent) et 1 autre », « Aucun suiveur ». */
function summaryOf(data: LearnerFollowers) {
  const active = data.followers.filter((link) => link.status === 'active');
  const waiting = data.followers.filter((link) => link.status === 'invited' || link.status === 'pending_learner').length;
  const suspended = data.followers.filter((link) => link.status === 'suspended').length;
  const first = active[0];
  const main = first ? `${first.displayName} (${relationShort(first.relation)})${active.length > 1 ? ` et ${active.length - 1} autre${active.length > 2 ? 's' : ''}` : ''}` : 'Aucun suiveur';
  const extra = [waiting ? `${waiting} invitation${waiting > 1 ? 's' : ''} en cours` : '', suspended ? `${suspended} suspendu${suspended > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  return { main, extra };
}

export function LearnerFollowersLine({ token, learnerId, canInvite, learnerName, viewerRole }: {
  token: string; learnerId: string; canInvite: boolean; learnerName?: string; viewerRole?: AccountRole;
}) {
  const [data, setData] = useState<LearnerFollowers | null>(null);
  const [hidden, setHidden] = useState(false);
  const [role, setRole] = useState<AccountRole | null>(viewerRole ?? null);
  const [open, setOpen] = useState(false);

  // EVO-080 : suiveur invité, accepté ou retiré : relu en direct (le personnel le reçoit comme signal `learner`).
  const live = useLiveTick(['learner', 'followers'], { learner: learnerId, minGapMs: 2000 });

  useEffect(() => {
    let active = true;
    setHidden(false);
    readLearnerFollowers(token, learnerId).then(
      (next) => { if (active) setData(next); },
      () => { if (active) setHidden(true); },
    );
    return () => { active = false; };
  }, [token, learnerId, live]);

  useEffect(() => {
    if (viewerRole) { setRole(viewerRole); return; }
    let active = true;
    requestApi<{ role?: AccountRole }>('/me', token).then((me) => { if (active && me?.role) setRole(me.role); }, () => { /* rôle inconnu : lecture seule */ });
    return () => { active = false; };
  }, [token, viewerRole]);

  if (hidden || !data) return null;
  const managerRole: FollowerManagerRole = role === 'admin' ? 'admin' : 'teacher';
  const { main, extra } = summaryOf(data);
  const count = data.followers.filter(isOpenLink).length;

  return (
    <>
      <div className="fl-followers-line" role="group" aria-label="Suiveurs de l’élève">
        <span className="fl-line-icon" aria-hidden="true"><UsersRound size={17} /></span>
        <span className="fl-line-text">
          <span className="fl-line-label">Suiveurs</span>
          <strong>{main}</strong>
          {extra && <small>{extra}</small>}
        </span>
        {data.under15 && <span className="badge badge-amber fl-line-badge"><ShieldAlert size={12} aria-hidden="true" /> Moins de 15 ans</span>}
        {/* EVO-102 : sans suiveur accepté, le compte est supprimé à l'échéance. */}
        {data.under15 && !data.followerAccepted && data.followerDeadline && (
          <span className={`badge ${deadlineTone(parisDaysLeft(data.followerDeadline)) === 'urgent' ? 'badge-red' : 'badge-amber'} fl-line-badge`}>
            <Hourglass size={12} aria-hidden="true" /> Suiveur attendu {daysLeftText(parisDaysLeft(data.followerDeadline))}
          </span>
        )}
        <button type="button" className="btn btn-ghost btn-sm fl-line-action" onClick={() => setOpen(true)}
          aria-label={`Gérer les suiveurs${count ? ` (${count})` : ''}`}>
          Gérer <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <Drawer title="Suiveurs" description={learnerName ? `Les proches qui suivent les progrès de ${learnerName}.` : 'Les proches qui suivent les progrès de l’élève.'}
          onClose={() => setOpen(false)}>
          <FollowersManager token={token} learnerId={learnerId} learnerName={learnerName} viewerRole={managerRole}
            canInvite={canInvite} initial={data} onChange={setData} />
        </Drawer>
      )}
    </>
  );
}
