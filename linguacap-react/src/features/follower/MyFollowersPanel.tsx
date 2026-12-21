/**
 * Onglet « Mes suiveurs » du profil de l'élève (EVO-022, `/espace/profil?onglet=suiveurs`) : liens en cours, propositions
 * du professeur à accepter ou refuser, invitation dans un panneau, retrait (absent pour un lien imposé : « Ce suivi a été
 * mis en place par votre professeur »), historique et rappel de ce que voit un suiveur. `?inviter=1` (bandeau de l'élève
 * de moins de 15 ans, EVO-102) ouvre directement l'invitation.
 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Eye, EyeOff, History, Lock, MessageCircle, RefreshCw, UserPlus, UsersRound, X } from 'lucide-react';
import { Dialog, EmptyState } from '../../components/ui';
import { Card, Drawer, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { threadHref } from '../../integration/exchanges';
import { useLiveSignal } from '../../integration/live';
import {
  followerLimits, isOpenLink, learnerFollowerNeverSees, learnerFollowerSees, parseFollowerLink, parseFollowerLinks, relationLabels,
  type FollowerInviteRequest, type FollowerInviteResult, type FollowerLink,
} from '../../integration/followers';
import { notifyAttentionChanged } from '../exchanges/attention';
import { errorText, firstNameOf } from '../exchanges/common';
import { FollowerLinkRow, InviteFollowerForm } from './follower-parts';
import './follower.css';

/** canInvite : droit d'inviter (EVO-069), retirable par l'administration. */
export function MyFollowersPanel({ token, canInvite = true }: { token: string; canInvite?: boolean }) {
  const toast = useToast();
  const [links, setLinks] = useState<FollowerLink[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  // Invitation acceptée ou lien retiré (EVO-065).
  useLiveSignal(['followers'], () => setReload((value) => value + 1));
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<FollowerLink | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const askedInvite = params.get('inviter') === '1';

  useEffect(() => {
    let active = true;
    setError('');
    requestApi('/me/followers', token).then(
      (raw) => { if (active) setLinks(parseFollowerLinks(raw)); },
      (failure: unknown) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [token, reload]);

  // Invitation demandée par l'adresse : ouverte une fois la liste lue (si l'élève peut encore inviter), puis l'adresse
  // redevient celle de l'onglet.
  useEffect(() => {
    if (!askedInvite || !links) return;
    if (canInvite && links.filter(isOpenLink).length < followerLimits.openLinks) setInviting(true);
    setParams((current) => { const next = new URLSearchParams(current); next.delete('inviter'); return next; }, { replace: true });
  }, [askedInvite, links, canInvite, setParams]);

  const refresh = () => setReload((value) => value + 1);
  const replace = (next: FollowerLink) => setLinks((current) => current?.map((link) => (link.id === next.id ? next : link)) ?? current);

  // Chaque action garde son adresse en toutes lettres : le test de contrat vérifie chaque appel.
  const linkActions = {
    accept: (id: string) => requestApi(`/me/followers/${id}/accept`, token, { method: 'POST', body: {} }),
    decline: (id: string) => requestApi(`/me/followers/${id}/decline`, token, { method: 'POST', body: {} }),
    revoke: (id: string) => requestApi(`/me/followers/${id}/revoke`, token, { method: 'POST', body: {} }),
  };

  async function act(link: FollowerLink, action: keyof typeof linkActions) {
    setBusy(link.id);
    try {
      const next = parseFollowerLink(await linkActions[action](encodeURIComponent(link.id)));
      replace(next);
      notifyAttentionChanged();
      toast(action === 'accept' ? `${link.displayName} est invité à suivre vos progrès.`
        : action === 'decline' ? 'Proposition refusée.'
        : link.status === 'active' || link.status === 'suspended' ? `${link.displayName} ne suit plus vos progrès.` : 'Invitation annulée.');
      setRemoving(null);
      refresh();
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(null);
    }
  }

  async function invite(request: FollowerInviteRequest) {
    const result = await requestApi<FollowerInviteResult>('/me/followers', token, { method: 'POST', body: request });
    toast(result?.message || 'Invitation envoyée.');
    setInviting(false);
    refresh();
  }

  if (error && !links) {
    return (
      <div className="fl-error">
        <p className="inline-message warning" role="alert">{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={refresh}><RefreshCw size={15} aria-hidden="true" /> Réessayer</button>
      </div>
    );
  }
  if (!links) return <SkeletonCard lines={4} label="Chargement de vos suiveurs…" />;

  const proposals = links.filter((link) => link.status === 'pending_learner');
  const open = links.filter((link) => isOpenLink(link) && link.status !== 'pending_learner');
  const ended = links.filter((link) => !isOpenLink(link));
  const full = links.filter(isOpenLink).length >= followerLimits.openLinks;

  return (
    <div className="pf-grid fl-mine">
      <div className="pf-main lc-stagger">
        {proposals.map((link) => (
          <article key={link.id} className="fl-proposal">
            <span className="fl-proposal-icon" aria-hidden="true"><UsersRound size={18} /></span>
            <div className="fl-proposal-text">
              <strong>{link.invitedByRole === 'admin' ? 'L’équipe LinguaKarl' : link.invitedByName ?? 'Votre professeur'} vous propose {link.displayName} comme suiveur</strong>
              <p>{relationLabels[link.relation].label}. Si vous acceptez, la personne reçoit une invitation ; elle verra vos progrès et pourra vous écrire.</p>
            </div>
            <div className="fl-proposal-actions">
              <button type="button" className="btn btn-primary btn-sm" disabled={busy === link.id} onClick={() => void act(link, 'accept')}>
                <Check size={15} aria-hidden="true" /> Accepter
              </button>
              <button type="button" className="btn btn-outline btn-sm" disabled={busy === link.id} onClick={() => void act(link, 'decline')}>
                <X size={15} aria-hidden="true" /> Refuser
              </button>
            </div>
          </article>
        ))}

        <Card title="Mes suiveurs" icon={<UsersRound size={18} />}
          description={`Un parent, un tuteur ou un proche suit vos progrès et vous écrit. ${followerLimits.openLinks} suiveurs au plus.`}
          action={(
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setInviting(true)} disabled={full || !canInvite}
              title={!canInvite ? 'Votre droit d’inviter a été retiré par l’administration.'
                : full ? 'Trois suiveurs au plus : retirez-en un pour en inviter un autre.' : undefined}>
              <UserPlus size={16} aria-hidden="true" /> Inviter
            </button>
          )}>
          {open.length === 0 ? (
            <EmptyState icon={<UsersRound size={24} />} title="Personne ne suit encore vos progrès"
              description="Invitez un parent ou un proche : il verra votre avancement et pourra vous encourager par message."
              action={canInvite ? <button type="button" className="btn btn-soft" onClick={() => setInviting(true)}><UserPlus size={16} aria-hidden="true" /> Inviter un suiveur</button>
                : <p className="muted">Votre droit d’inviter a été retiré par l’administration.</p>} />
          ) : (
            <ul className="fl-links">
              {open.map((link) => (
                <FollowerLinkRow key={link.id} link={link} viewer="learner"
                  actions={(
                    <>
                      {link.followerId && (link.status === 'active' || link.status === 'suspended') && (
                        <Link className="btn btn-outline btn-sm" to={threadHref(link.learnerId, 'follower', link.followerId)}>
                          <MessageCircle size={15} aria-hidden="true" /> {link.status === 'active' ? `Écrire à ${firstNameOf(link.displayName)}` : 'Voir le fil'}
                        </Link>
                      )}
                      {!link.imposed && (
                        <button type="button" className="btn btn-ghost btn-sm fl-danger" disabled={busy === link.id} onClick={() => setRemoving(link)}>
                          {link.status === 'invited' ? 'Annuler l’invitation' : 'Retirer'}
                        </button>
                      )}
                    </>
                  )}>
                  {link.imposed && <p className="fl-imposed-note"><Lock size={14} aria-hidden="true" />Ce suivi a été mis en place par votre professeur : lui seul ou l’équipe LinguaKarl peut l’arrêter.</p>}
                </FollowerLinkRow>
              ))}
            </ul>
          )}
          {ended.length > 0 && (
            <details className="fl-history">
              <summary><History size={16} aria-hidden="true" /> Historique <span className="fl-count">{ended.length}</span></summary>
              <ul className="fl-links">
                {ended.map((link) => (
                  <FollowerLinkRow key={link.id} link={link} viewer="learner" actions={link.followerId && link.acceptedAt && (
                    <Link className="btn btn-ghost btn-sm" to={threadHref(link.learnerId, 'follower', link.followerId)}>
                      <MessageCircle size={15} aria-hidden="true" /> Voir le fil
                    </Link>
                  )} />
                ))}
              </ul>
            </details>
          )}
        </Card>
        {/* Sur mobile, la colonne d'aperçu est masquée : la même liste se déplie ici. */}
        <details className="fl-privacy-mobile">
          <summary><Eye size={16} aria-hidden="true" /> Ce que voit un suiveur</summary>
          <div className="fl-privacy-card">
            <ul className="fl-privacy-list">{learnerFollowerSees.map((item) => <li key={item}><Eye size={15} aria-hidden="true" />{item}</li>)}</ul>
            <h3>Jamais</h3>
            <ul className="fl-privacy-list is-never">{learnerFollowerNeverSees.map((item) => <li key={item}><EyeOff size={15} aria-hidden="true" />{item}</li>)}</ul>
          </div>
        </details>
      </div>

      <aside className="pf-aside" aria-label="Ce que voit un suiveur">
        <section className="fl-privacy-card">
          <h2>Ce que voit un suiveur</h2>
          <ul className="fl-privacy-list">{learnerFollowerSees.map((item) => <li key={item}><Eye size={15} aria-hidden="true" />{item}</li>)}</ul>
          <h3>Jamais</h3>
          <ul className="fl-privacy-list is-never">{learnerFollowerNeverSees.map((item) => <li key={item}><EyeOff size={15} aria-hidden="true" />{item}</li>)}</ul>
        </section>
      </aside>

      {inviting && (
        <Drawer title="Inviter un suiveur" description="Un parent, un tuteur ou un proche, majeur, qui suivra vos progrès." onClose={() => setInviting(false)}>
          <InviteFollowerForm viewer="learner" onSubmit={invite} onCancel={() => setInviting(false)}
            intro={<p className="fl-form-intro">La personne reçoit un courriel. Après avoir confirmé qu’elle a 18 ans ou plus, elle voit vos progrès et peut vous écrire. Vous pouvez la retirer à tout moment.</p>} />
        </Drawer>
      )}
      {removing && (
        <Dialog title={removing.status === 'invited' ? 'Annuler l’invitation ?' : `Retirer ${removing.displayName} ?`} onClose={() => setRemoving(null)}>
          <div className="fl-confirm">
            <p>{removing.status === 'invited'
              ? `${removing.displayName} ne pourra plus accepter votre invitation.`
              : `${removing.displayName} ne verra plus vos progrès et ne pourra plus vous écrire. Votre échange reste consultable dans « Mes messages ».`}</p>
            <div className="fl-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setRemoving(null)}>Garder</button>
              <button type="button" className="btn btn-danger" disabled={busy === removing.id} onClick={() => void act(removing, 'revoke')}>
                {removing.status === 'invited' ? 'Annuler l’invitation' : 'Retirer'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
