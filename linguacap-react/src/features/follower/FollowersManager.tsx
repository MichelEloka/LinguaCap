/**
 * Suiveurs d'un élève gérés par son professeur référent ou l'administration (EVO-022) : case « moins de 15 ans »,
 * liens (ouverts puis historique), invitation, retrait (administration : tout lien ouvert ; référent : lien imposé) et,
 * pour l'administration, lecture des fils élève ↔ suiveur sans écriture. Inséré dans la ligne « Suiveurs » de la fiche
 * élève et dans la fiche d'un compte de l'administration.
 */
import { useEffect, useId, useState } from 'react';
import { ArrowLeft, BookOpenText, History, ShieldCheck, UserPlus, UsersRound } from 'lucide-react';
import { Dialog, EmptyState } from '../../components/ui';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { FORMER_FOLLOWER, type Thread, type ThreadList } from '../../integration/exchanges';
import { useLiveSignal } from '../../integration/live';
import {
  followerLimits, isOpenLink, parseLearnerFollowers, type FollowerInviteRequest, type FollowerInviteResult, type FollowerLink, type LearnerFollowers,
} from '../../integration/followers';
import { errorText, firstNameOf } from '../exchanges/common';
import { ThreadView } from '../exchanges/ThreadView';
import { FollowerLinkRow, InviteFollowerForm } from './follower-parts';
import { ParentalConsentCheck } from '../../components/ParentalConsent';
import { MinorDeadlineNote } from '../minors/minor-parts';
import './follower.css';

export type FollowerManagerRole = 'admin' | 'teacher';

/** Lecture des suiveurs d'un élève (403 hors du référent et de l'administration). */
export async function readLearnerFollowers(token: string, learnerId: string) {
  return parseLearnerFollowers(await requestApi(`/learners/${encodeURIComponent(learnerId)}/followers`, token), learnerId);
}

export function FollowersManager({ token, learnerId, learnerName, viewerRole, canInvite = true, initial = null, onChange }: {
  token: string; learnerId: string; learnerName?: string; viewerRole: FollowerManagerRole; canInvite?: boolean;
  initial?: LearnerFollowers | null; onChange?: (data: LearnerFollowers) => void;
}) {
  const toast = useToast();
  const switchId = useId();
  const [data, setData] = useState<LearnerFollowers | null>(initial);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  // EVO-080 : le personnel reçoit les liens changés comme signal `learner`.
  useLiveSignal(['followers', 'learner'], () => setReload((value) => value + 1), { learner: learnerId, minGapMs: 1500 });
  const [inviting, setInviting] = useState(false);
  const [revoking, setRevoking] = useState<FollowerLink | null>(null);
  const [reading, setReading] = useState<{ followerId: string } | null>(null);
  // Administration : fils élève ↔ suiveur qui ont des messages (lecture seule), y compris ceux d'un suiveur supprimé.
  const [threads, setThreads] = useState<Thread[]>([]);
  const [busy, setBusy] = useState(false);
  // Passage à « moins de 15 ans » (EVO-089) : l'auteur confirme d'abord l'accord d'un parent.
  const [confirmingUnder15, setConfirmingUnder15] = useState(false);
  const [parentalConsent, setParentalConsent] = useState(false);
  const admin = viewerRole === 'admin';
  const who = learnerName ? firstNameOf(learnerName) : 'l’élève';

  useEffect(() => {
    let active = true;
    readLearnerFollowers(token, learnerId).then(
      (next) => { if (active) { setData(next); setError(''); onChange?.(next); } },
      (failure: unknown) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [token, learnerId, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (viewerRole !== 'admin') return;
    let active = true;
    requestApi<ThreadList>(`/messages/threads?learnerId=${encodeURIComponent(learnerId)}`, token).then(
      (list) => { if (active) setThreads((list?.threads ?? []).filter((thread) => thread.channel === 'follower' && thread.followerId)); },
      () => { /* fils indisponibles : la liste des suiveurs reste utilisable */ },
    );
    return () => { active = false; };
  }, [token, learnerId, viewerRole]);

  const update = (next: LearnerFollowers) => { setData(next); onChange?.(next); };
  const refresh = () => setReload((value) => value + 1);

  async function setUnder15(value: boolean) {
    setBusy(true);
    try {
      const body = value ? { under15: true, parentalConsent: true } : { under15: false };
      const next = parseLearnerFollowers(await requestApi(`/learners/${encodeURIComponent(learnerId)}/under-15`, token, { method: 'PUT', body }), learnerId);
      update(next);
      setConfirmingUnder15(false);
      toast(value ? 'Élève marqué « moins de 15 ans ».' : 'Mention « moins de 15 ans » retirée.');
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(false);
    }
  }

  async function invite(request: FollowerInviteRequest) {
    const result = await requestApi<FollowerInviteResult>(`/learners/${encodeURIComponent(learnerId)}/followers`, token, { method: 'POST', body: request });
    toast(result?.message || 'Invitation envoyée.');
    setInviting(false);
    refresh();
  }

  async function revoke(link: FollowerLink) {
    setBusy(true);
    try {
      await requestApi(`/learners/${encodeURIComponent(learnerId)}/followers/${encodeURIComponent(link.id)}/revoke`, token, { method: 'POST', body: {} });
      toast(link.status === 'active' ? `${link.displayName} ne suit plus ${who}.` : 'Invitation retirée.');
      setRevoking(null);
      refresh();
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(false);
    }
  }

  if (reading && reading.followerId) {
    return (
      <div className="fl-manager">
        <button type="button" className="btn btn-ghost btn-sm fl-back" onClick={() => setReading(null)}>
          <ArrowLeft size={16} aria-hidden="true" /> Retour aux suiveurs
        </button>
        <div className="fl-thread">
          <ThreadView token={token} learnerId={learnerId} channel="follower" followerId={reading.followerId} side="staff" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="fl-manager">
        <p className="inline-message warning" role="alert">{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={refresh}>Réessayer</button>
      </div>
    );
  }
  if (!data) return <SkeletonCard lines={3} label="Chargement des suiveurs…" />;

  const open = data.followers.filter(isOpenLink);
  const ended = data.followers.filter((link) => !isOpenLink(link));
  const full = open.length >= followerLimits.openLinks;
  const canRevoke = (link: FollowerLink) => isOpenLink(link) && (admin || link.imposed);
  // L'administration lit sans y écrire les fils qui ont des messages.
  const threadOf = (followerId: string | null) => (followerId ? threads.find((thread) => thread.followerId === followerId) : undefined);
  const canRead = (link: FollowerLink) => admin && Boolean(threadOf(link.followerId));
  const orphans = threads.filter((thread) => !data.followers.some((link) => link.followerId === thread.followerId));

  return (
    <div className="fl-manager">
      <label className={`fl-under15${data.under15 ? ' is-on' : ''}`} htmlFor={switchId}>
        <span className="fl-under15-text">
          <strong>Élève de moins de 15 ans</strong>
          <small>
            {data.under15
              ? 'Un suiveur invité par le professeur référent ou l’équipe est rattaché sans l’accord de l’élève ; eux seuls peuvent retirer ce suivi.'
              : 'À cocher pour un élève de moins de 15 ans : le suiveur que vous invitez est alors rattaché sans son accord.'}
          </small>
        </span>
        <input id={switchId} type="checkbox" role="switch" className="fl-switch" checked={data.under15} disabled={busy}
          onChange={(event) => {
            if (event.target.checked) {
              setParentalConsent(false);
              setConfirmingUnder15(true);
            } else void setUnder15(false);
          }} />
      </label>
      {/* Moins de 15 ans sans suiveur accepté (EVO-102) : échéance au-delà de laquelle le compte est supprimé. */}
      {data.under15 && <MinorDeadlineNote deadline={data.followerDeadline} accepted={data.followerAccepted} learnerName={learnerName} />}

      <section className="fl-section" aria-label="Suiveurs en cours">
        <header className="fl-section-head">
          <h3><UsersRound size={17} aria-hidden="true" /> En cours <span className="fl-count" aria-label={`${open.length} sur ${followerLimits.openLinks}`}>{open.length} / {followerLimits.openLinks}</span></h3>
          {canInvite && !inviting && (
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setInviting(true)} disabled={full}
              title={full ? 'Trois suiveurs au plus : retirez-en un pour en inviter un autre.' : undefined}>
              <UserPlus size={16} aria-hidden="true" /> Inviter
            </button>
          )}
        </header>
        {inviting && (
          <div className="fl-invite-inline">
            <InviteFollowerForm onSubmit={invite} onCancel={() => setInviting(false)} submitLabel={data.under15 ? 'Inviter le suiveur' : 'Proposer ce suiveur'}
              intro={data.under15
                ? <Callout tone="info" title="Lien imposé">L’élève a moins de 15 ans : la personne suivra {who} dès qu’elle accepte l’invitation, sans l’accord de l’élève.</Callout>
                : <Callout tone="info" title="Avec l’accord de l’élève">{learnerName ? firstNameOf(learnerName) : 'L’élève'} accepte ou refuse votre proposition ; la personne invitée confirme ensuite qu’elle a 18 ans ou plus.</Callout>} />
          </div>
        )}
        {open.length === 0 && !inviting ? (
          <EmptyState icon={<UsersRound size={24} />} title="Aucun suiveur"
            description="Un parent, un tuteur ou un proche peut suivre les progrès de l’élève et lui écrire, sans voir ses copies ni ses échanges avec vous." />
        ) : (
          <ul className="fl-links">
            {open.map((link) => (
              <FollowerLinkRow key={link.id} link={link} viewer="staff" actions={(canRevoke(link) || canRead(link)) && (
                <>
                  {canRead(link) && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setReading({ followerId: link.followerId as string })}>
                      <BookOpenText size={15} aria-hidden="true" /> Lire le fil
                    </button>
                  )}
                  {canRevoke(link) && (
                    <button type="button" className="btn btn-ghost btn-sm fl-danger" onClick={() => setRevoking(link)}>
                      {link.status === 'active' || link.status === 'suspended' ? 'Retirer' : 'Annuler l’invitation'}
                    </button>
                  )}
                </>
              )} />
            ))}
          </ul>
        )}
        {!admin && open.some((link) => !link.imposed) && (
          <p className="fl-note"><ShieldCheck size={15} aria-hidden="true" />Un suivi accepté par l’élève se retire par l’élève lui-même ou par l’équipe LinguaKarl.</p>
        )}
      </section>

      {ended.length > 0 && (
        <details className="fl-history">
          <summary><History size={16} aria-hidden="true" /> Historique <span className="fl-count">{ended.length}</span></summary>
          <ul className="fl-links">
            {ended.map((link) => (
              <FollowerLinkRow key={link.id} link={link} viewer="staff" actions={canRead(link) && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setReading({ followerId: link.followerId as string })}>
                  <BookOpenText size={15} aria-hidden="true" /> Lire le fil
                </button>
              )} />
            ))}
          </ul>
        </details>
      )}

      {orphans.length > 0 && (
        <section className="fl-section" aria-label="Échanges d’anciens suiveurs">
          <h3 className="fl-subtitle">Échanges d’anciens suiveurs</h3>
          <ul className="fl-links">
            {orphans.map((thread) => (
              <li key={thread.followerId} className="fl-link is-revoked">
                <span className="fl-orphan-icon" aria-hidden="true"><UsersRound size={18} /></span>
                <div className="fl-link-main">
                  <div className="fl-link-top"><strong>{thread.counterpart?.name ?? FORMER_FOLLOWER}</strong></div>
                  <small className="fl-link-meta">Compte supprimé : l’échange reste lisible.</small>
                </div>
                <div className="fl-link-actions">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setReading({ followerId: thread.followerId as string })}>
                    <BookOpenText size={15} aria-hidden="true" /> Lire le fil
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {revoking && (
        <Dialog title={revoking.status === 'active' || revoking.status === 'suspended' ? `Retirer ${revoking.displayName} ?` : 'Annuler l’invitation ?'} onClose={() => setRevoking(null)}>
          <div className="fl-confirm">
            <p>{revoking.status === 'active' || revoking.status === 'suspended'
              ? `${revoking.displayName} ne verra plus les progrès de ${who} et ne pourra plus lui écrire. Leur échange reste consultable par l’élève.`
              : `L’invitation de ${revoking.displayName} ne pourra plus être acceptée.`}</p>
            <div className="fl-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setRevoking(null)}>Garder</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void revoke(revoking)}>
                {revoking.status === 'active' || revoking.status === 'suspended' ? 'Retirer le suiveur' : 'Annuler l’invitation'}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {confirmingUnder15 && (
        <Dialog title="Élève de moins de 15 ans" onClose={() => setConfirmingUnder15(false)}>
          <form className="fl-confirm" onSubmit={(event) => { event.preventDefault(); if (parentalConsent) void setUnder15(true); }}>
            <p>Un élève de moins de 15 ans n’utilise LinguaKarl qu’avec l’accord d’un parent ou du représentant légal. Le suiveur
              invité ensuite par le professeur référent ou l’équipe sera rattaché sans l’accord de {who}.</p>
            <ParentalConsentCheck checked={parentalConsent} onChange={setParentalConsent} />
            <div className="fl-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmingUnder15(false)}>Annuler</button>
              <button type="submit" className="btn btn-primary" disabled={busy || !parentalConsent}>Confirmer</button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
