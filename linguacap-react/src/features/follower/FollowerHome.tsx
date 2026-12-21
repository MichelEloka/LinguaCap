/**
 * Accueil « Suivi » du suiveur (EVO-022) : invitations reçues (accord avec « J'ai 18 ans ou plus »), puis la synthèse
 * directe s'il suit un seul élève, ou une carte par élève (photo, niveau, anneau d'avancement, statut, messages non lus).
 */
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, HeartHandshake, Lock, MailOpen, MessageCircle, RefreshCw } from 'lucide-react';
import { Badge, EmptyState, PageHeading } from '../../components/ui';
import { Avatar, ProgressRing, SkeletonCard, useToast } from '../../design/kit';
import { requestApi, type Profile } from '../../integration/api';
import { notifyAttentionChanged } from '../exchanges/attention';
import { threadHref } from '../../integration/exchanges';
import { useLiveSignal, useLiveTick } from '../../integration/live';
import {
  followerLimits, followStatusLabels, parseFollowedList, parseFollowerView, relationLabels,
  type FollowedInvitation, type FollowedLearner, type FollowedList, type FollowerView,
} from '../../integration/followers';
import { errorText, firstNameOf, plural } from '../exchanges/common';
import { dayText } from './follower-parts';
import { FollowerSummary } from './FollowerSummary';
import './follower.css';
import { OnlineBadge } from '../presence/OnlineBadge';
import { AdSlot } from '../ads/ads';
import { NpsCard } from '../feedback/NpsCard';

export function FollowerHome({ token, profile }: { token: string; profile: Profile }) {
  const [list, setList] = useState<FollowedList | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  // Élève suivi ajouté ou retiré (EVO-065).
  useLiveSignal(['followers'], () => setReload((value) => value + 1));

  useEffect(() => {
    let active = true;
    setError('');
    requestApi('/me/followed', token).then(
      (raw) => { if (active) setList(parseFollowedList(raw)); },
      (failure: unknown) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [token, reload]);

  if (error && !list) {
    return (
      <div className="fl-page lc-enter">
        <PageHeading title="Suivi" />
        <div className="fl-error">
          <p className="inline-message warning" role="alert">{error}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}><RefreshCw size={15} aria-hidden="true" /> Réessayer</button>
        </div>
      </div>
    );
  }
  if (!list) return <div className="fl-page"><SkeletonCard lines={5} label="Chargement de votre suivi…" /></div>;

  const invitations = list.invitations.length > 0 && (
    <Invitations token={token} invitations={list.invitations} full={list.learners.length >= followerLimits.followed} onChange={setList} />
  );

  // Un seul élève : sa synthèse directement (les invitations restent au-dessus).
  if (list.learners.length === 1) {
    const only = list.learners[0];
    return (
      <>
        {invitations && <div className="fl-page fl-page-top">{invitations}</div>}
        <FollowerSummary key={only.learnerId} token={token} profile={profile} learnerId={only.learnerId} link={only}
          onLeft={() => setReload((value) => value + 1)} />
        <div className="fl-page"><NpsCard token={token} role="follower" /><AdSlot placement="accueil" /></div>
      </>
    );
  }

  return (
    <div className="fl-page lc-enter">
      <PageHeading title="Suivi" description={list.learners.length
        ? `Les progrès des ${list.learners.length} élèves que vous suivez, sans leurs copies ni leurs échanges avec leurs professeurs.`
        : 'Les progrès des élèves qui vous invitent à les suivre.'} />
      {invitations}
      {list.learners.length === 0 && !list.invitations.length && (
        <EmptyState icon={<HeartHandshake size={26} />} title="Aucun élève suivi pour l’instant"
          description="Quand un élève ou son professeur vous invite à suivre ses progrès, l’invitation apparaît ici." />
      )}
      {list.learners.length > 0 && (
        <ul className="fl-learners lc-stagger" aria-label="Élèves suivis">
          {list.learners.map((learner) => <LearnerCard key={learner.learnerId} token={token} learner={learner} followerId={profile.id} />)}
        </ul>
      )}
      <NpsCard token={token} role="follower" />
      <AdSlot placement="accueil" />
    </div>
  );
}

/** Carte d'un élève suivi : la synthèse est relue pour l'anneau, le statut et les messages non lus. */
function LearnerCard({ token, learner, followerId }: { token: string; learner: FollowedLearner; followerId: string }) {
  const [view, setView] = useState<FollowerView | null>(null);
  const [failed, setFailed] = useState(false);
  // EVO-080 : progrès, messages et lien de l'élève : relus en direct.
  const live = useLiveTick(['learner', 'messages', 'followers', 'results'], { learner: learner.learnerId, minGapMs: 2000 });
  useEffect(() => {
    let active = true;
    requestApi(`/tracking/followed/${encodeURIComponent(learner.learnerId)}`, token).then(
      (raw) => { if (active) setView(parseFollowerView(raw)); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [token, learner.learnerId, live]);

  const level = view?.level ?? null;
  const status = level ? followStatusLabels[level.status] : null;
  const unread = view?.thread.unread ?? 0;
  const href = `/espace/suivi/${encodeURIComponent(learner.learnerId)}`;
  return (
    <li className="fl-learner">
      <Link className="fl-learner-link" to={href} aria-label={`Voir la synthèse de ${learner.displayName}`}>
        <span className="fl-learner-avatar">
          <Avatar name={learner.displayName} src={learner.photoUrl} id={learner.learnerId} size={56} />
          {unread > 0 && <i className="fl-learner-dot" aria-hidden="true" />}
        </span>
        <span className="fl-learner-main">
          <strong>{learner.displayName}</strong>
          <small>{relationLabels[learner.relation].label}</small>
          <OnlineBadge id={learner.learnerId} />
          {learner.imposed && <small className="fl-learner-imposed"><Lock size={12} aria-hidden="true" />Suivi mis en place par son professeur</small>}
          <span className="fl-learner-tags">
            {view && view.lateSessions > 0 ? <Badge tone="amber">{plural(view.lateSessions, 'séance', 'séances')} en retard</Badge>
              : status && <Badge tone={status.tone}>{status.label}</Badge>}
            {failed && <Badge tone="neutral">Synthèse indisponible</Badge>}
          </span>
        </span>
        {level ? (
          <ProgressRing value={level.progressPercent} size={64} stroke={7} label={`Niveau ${level.code} : ${level.progressPercent} %`}>
            <span className="fl-ring-label is-small"><strong>{level.code}</strong><small>{level.progressPercent} %</small></span>
          </ProgressRing>
        ) : <span className="fl-learner-ring-placeholder" aria-hidden="true" />}
        <ChevronRight className="fl-learner-chevron" size={18} aria-hidden="true" />
      </Link>
      {unread > 0 && (
        <Link className="fl-learner-unread" to={threadHref(learner.learnerId, 'follower', followerId)}>
          <MessageCircle size={15} aria-hidden="true" />{plural(unread, 'message non lu', 'messages non lus')} de {firstNameOf(learner.displayName)}
        </Link>
      )}
    </li>
  );
}

/** Invitations reçues : l'accord demande de déclarer avoir 18 ans ou plus (à chaque accord). */
function Invitations({ token, invitations, full, onChange }: {
  token: string; invitations: FollowedInvitation[]; full: boolean; onChange: (list: FollowedList) => void;
}) {
  return (
    <section className="fl-invitations" aria-label="Invitations reçues">
      {invitations.map((invitation) => <InvitationCard key={invitation.linkId} token={token} invitation={invitation} full={full} onChange={onChange} />)}
    </section>
  );
}

function InvitationCard({ token, invitation, full, onChange }: {
  token: string; invitation: FollowedInvitation; full: boolean; onChange: (list: FollowedList) => void;
}) {
  const toast = useToast();
  const adultId = useId();
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const first = firstNameOf(invitation.displayName);
  const byStaff = invitation.invitedByRole !== 'learner';

  async function accept() {
    if (!adult || busy) return;
    setBusy(true);
    setError('');
    try {
      const list = parseFollowedList(await requestApi(`/me/followed/${encodeURIComponent(invitation.linkId)}/accept`, token, { method: 'POST', body: { adultDeclared: true } }));
      toast(`Vous suivez désormais les progrès de ${first}.`);
      notifyAttentionChanged();
      onChange(list);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <article className="fl-invite-card lc-enter">
      <div className="fl-invite-head">
        <span className="fl-invite-avatar">
          <Avatar name={invitation.displayName} src={invitation.photoUrl} size={52} />
          <span className="fl-invite-badge" aria-hidden="true"><MailOpen size={13} /></span>
        </span>
        <div>
          <h2>{byStaff ? `Suivre les progrès de ${invitation.displayName}` : `${invitation.displayName} vous invite à suivre ses progrès`}</h2>
          <p>
            {byStaff ? `${invitation.invitedByRole === 'admin' ? 'L’équipe LinguaKarl' : `Le professeur de ${first}`} vous propose comme ${relationLabels[invitation.relation].short}.`
              : `En tant que ${relationLabels[invitation.relation].short}.`}
            {invitation.expiresAt && <> Invitation valable jusqu’au {dayText(invitation.expiresAt)}.</>}
          </p>
        </div>
      </div>
      <p className="fl-invite-what">Vous verrez son niveau, son temps de travail et ses étapes franchies, et vous pourrez lui écrire. Jamais ses copies, ni ses échanges avec ses professeurs.</p>
      <label className="fl-check" htmlFor={adultId}>
        <input id={adultId} type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} />
        <span>J’ai 18 ans ou plus</span>
      </label>
      {full && <p className="inline-message warning">Vous suivez déjà {followerLimits.followed} élèves : arrêtez un suivi pour accepter celui-ci.</p>}
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      <div className="fl-invite-actions">
        <button type="button" className="btn btn-primary" disabled={!adult || busy || full} onClick={() => void accept()}>
          {busy ? 'Validation…' : `Suivre ${first}`}
        </button>
        <small>Sans réponse, l’invitation expire d’elle-même.</small>
      </div>
    </article>
  );
}
