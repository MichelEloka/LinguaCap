/**
 * Rencontres en ligne d'un élève avec son professeur référent (EVO-137) : invitation à fixer une première rencontre,
 * proposition en attente (accepter ou proposer un autre moment), série en vigueur (rythme, lien de visio, suspendre,
 * reprendre, arrêter), rencontres à venir (rejoindre, déplacer, annuler), rencontres à noter (professeur), historique
 * avec les comptes rendus, régularité. Même écran pour l'élève (« Mes rencontres ») et pour le professeur (fiche de
 * l'élève, onglet « Rencontres ») ; l'équipe qui lit seulement n'a aucune action.
 *
 * EVO-143 : « Programmer » du bandeau de l'accueil ouvre la fiche avec ?programmer=1 : sans série en vigueur, la
 * proposition s'ouvre, prête (rythme de la dernière série arrêtée, sinon demain 18 h chaque semaine) ; sinon l'onglet
 * montre la proposition à examiner, l'attente ou la reprise.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarCheck2, CalendarClock, CalendarX2, CircleCheck, ClipboardPen, History, Link2, MessageSquareQuote, Pause, Play, Repeat,
  Shuffle, Square, Undo2, Video,
} from 'lucide-react';
import { Badge, type BadgeTone } from '../../components/ui';
import { Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import {
  checkMeetingLink, joinSoon, meetingDay, meetingMoment, meetingsApi, meetingWhen, rhythmText,
  type LearnerMeetings, type Meeting, type MeetingSeries, type MeetingTerms,
} from '../../integration/meetings';
import { errorText } from '../onboarding/onboarding-kit';
import {
  DateTile, JoinLink, LinkDialog, LinkField, MeetingPlanner, MoveDialog, ReasonDialog, ReportDialog, ServiceLabel, slotText, useLearnerMeetings,
} from './meeting-parts';

type DialogState =
  | { kind: 'plan'; title: string; initial: MeetingTerms | null }
  | { kind: 'move' | 'cancel' | 'report' | 'meeting-link'; meeting: Meeting }
  | { kind: 'series-link' | 'pause' | 'stop' | 'decline' };

export const seriesStatusLabels: Record<MeetingSeries['status'], { label: string; tone: BadgeTone }> = {
  proposed: { label: 'En attente de réponse', tone: 'amber' }, active: { label: 'En cours', tone: 'green' },
  paused: { label: 'Suspendues', tone: 'neutral' }, stopped: { label: 'Arrêtées', tone: 'neutral' },
};
const pastLabels: Record<Meeting['status'], { label: string; tone: BadgeTone }> = {
  held: { label: 'A eu lieu', tone: 'green' }, absent: { label: 'Élève absent', tone: 'amber' }, cancelled: { label: 'Annulée', tone: 'neutral' },
  planned: { label: 'Présence à noter', tone: 'blue' },
};

const plannedText = (count: number) => (count > 1 ? `${count} rencontres prévues` : count === 1 ? '1 rencontre prévue' : 'Aucune rencontre prévue');

/** Termes d'une série ou d'une proposition, en liste. */
export function TermsList({ terms }: { terms: MeetingTerms }) {
  return (
    <ul className="mt-terms">
      {terms.firstAt && <li><CalendarClock size={15} aria-hidden="true" /> Première rencontre : {meetingMoment(terms.firstAt)}</li>}
      <li><Repeat size={15} aria-hidden="true" /> {terms.frequency === 'once' ? 'Une seule rencontre pour l’instant' : rhythmText(terms)}</li>
      {terms.frequency === 'once' && <li><CalendarCheck2 size={15} aria-hidden="true" /> {terms.durationMinutes} min</li>}
      {terms.link && <li><ServiceLabel service={terms.service} link={terms.link} /></li>}
    </ul>
  );
}

/** Une rencontre : date, créneau, état, service et actions permises. */
function MeetingItem({ meeting, party, onAction, now }: {
  meeting: Meeting; party: LearnerMeetings['viewerParty']; now: Date;
  onAction: (kind: 'move' | 'cancel' | 'report' | 'meeting-link', meeting: Meeting) => void;
}) {
  const past = new Date(meeting.endsAt).getTime() <= now.getTime();
  const started = new Date(meeting.startsAt).getTime() <= now.getTime();
  const soon = joinSoon(meeting, now);
  const when = meetingDay(meeting.startsAt);
  const status = past || meeting.status !== 'planned' ? pastLabels[meeting.status] : null;
  return (
    <li className={`mt-item${meeting.status === 'cancelled' ? ' is-cancelled' : ''}${soon ? ' is-soon' : ''}`}>
      <DateTile iso={meeting.startsAt} />
      <div className="mt-item-main">
        <p className="mt-item-title"><strong>{when.charAt(0).toUpperCase() + when.slice(1)}</strong> <span>{slotText(meeting)}</span></p>
        <p className="mt-item-meta">
          {soon && !started && <Badge tone="blue">Bientôt</Badge>}
          {soon && started && <Badge tone="green">En cours</Badge>}
          {status && <Badge tone={status.tone}>{meeting.status === 'planned' && party !== 'teacher' ? 'Compte rendu à venir' : status.label}</Badge>}
          {meeting.movedFrom && meeting.status === 'planned' && !past && <Badge tone="violet">Déplacée</Badge>}
          {meeting.status === 'planned' && !past && (meeting.link
            ? <ServiceLabel service={meeting.service} link={meeting.link} />
            : <span className="mt-muted">{party === 'teacher' ? 'Lien de la visio à ajouter' : 'Le lien de la visio sera ajouté par votre professeur'}</span>)}
        </p>
        {meeting.cancelReason && meeting.status === 'cancelled' && <p className="mt-reason">Motif : {meeting.cancelReason}</p>}
        {meeting.moveReason && meeting.status === 'planned' && !past && <p className="mt-reason">Motif du déplacement : {meeting.moveReason}</p>}
        {meeting.report && (
          <blockquote className="mt-report"><MessageSquareQuote size={15} aria-hidden="true" /><p><span className="sr-only">Compte rendu : </span>{meeting.report}</p></blockquote>
        )}
      </div>
      <div className="mt-item-actions">
        {meeting.status === 'planned' && !past && <JoinLink meeting={meeting} prominent={soon} compact />}
        {meeting.canMove && <button type="button" className="btn btn-ghost btn-sm" aria-label={`Déplacer la rencontre du ${when}`} onClick={() => onAction('move', meeting)}>
          <Shuffle size={15} aria-hidden="true" /> Déplacer</button>}
        {meeting.canCancel && <button type="button" className="btn btn-ghost btn-sm" aria-label={`Annuler la rencontre du ${when}`} onClick={() => onAction('cancel', meeting)}>
          <CalendarX2 size={15} aria-hidden="true" /> Annuler</button>}
        {meeting.canEditLink && <button type="button" className="btn btn-ghost btn-sm" aria-label={`Lien de la rencontre du ${when}`} onClick={() => onAction('meeting-link', meeting)}>
          <Link2 size={15} aria-hidden="true" /> Lien</button>}
        {meeting.canReport && <button type="button" className={`btn btn-sm ${meeting.status === 'planned' ? 'btn-primary' : 'btn-ghost'}`}
          aria-label={`${meeting.status === 'planned' ? 'Noter la rencontre' : 'Modifier le compte rendu'} du ${when}`} onClick={() => onAction('report', meeting)}>
          <ClipboardPen size={15} aria-hidden="true" /> {meeting.status === 'planned' ? 'Noter la rencontre' : 'Modifier le compte rendu'}</button>}
      </div>
    </li>
  );
}

/** Invitation mise en avant : fixer une première rencontre (facultative, « Plus tard » possible). */
export function MeetingInvite({ party, otherName, onPlan, onLater, compact = false }: {
  party: 'learner' | 'teacher'; otherName: string; onPlan: () => void; onLater?: () => void; compact?: boolean;
}) {
  const titleId = useId();
  return (
    <section className={`mt-invite lc-enter${compact ? ' is-compact' : ''}`} aria-labelledby={titleId}>
      <span className="mt-invite-icon" aria-hidden="true"><Video size={22} /></span>
      <div className="mt-invite-text">
        <p className="mt-kicker">Recommandé : au moins une rencontre par semaine</p>
        <h2 id={titleId}>{party === 'learner' ? `Fixez votre première rencontre avec ${otherName}` : `Fixez une première rencontre avec ${otherName}`}</h2>
        <p>Une visio courte et régulière pour faire le point, poser vos questions et garder le rythme. Facultatif : vous pouvez le faire plus tard.</p>
      </div>
      <div className="mt-invite-actions">
        <button type="button" className="btn btn-primary" onClick={onPlan}><CalendarClock size={17} aria-hidden="true" /> Proposer une première rencontre</button>
        {onLater && <button type="button" className="btn btn-ghost" onClick={onLater}>Plus tard</button>}
      </div>
    </section>
  );
}

/** Régularité : semaines avec une rencontre tenue, rencontres tenues, dernière rencontre, absences. */
export function MeetingStatsLine({ stats }: { stats: LearnerMeetings['stats'] }) {
  if (!stats.weeks && !stats.held) return null;
  const share = stats.weeks ? Math.round((stats.weeksWithMeeting / stats.weeks) * 100) : 0;
  return (
    <div className="mt-stats" role="group" aria-label="Régularité des rencontres">
      <div className="mt-stat">
        <strong>{stats.weeksWithMeeting}<small> / {stats.weeks} semaine{stats.weeks > 1 ? 's' : ''}</small></strong>
        <span>avec une rencontre (régularité)</span>
        <span className="ld-meter" role="img" aria-label={`${share} % des semaines avec une rencontre`}><span style={{ width: `${share}%` }} /></span>
      </div>
      <div className="mt-stat"><strong>{stats.held}</strong><span>rencontre{stats.held > 1 ? 's' : ''} tenue{stats.held > 1 ? 's' : ''}</span></div>
      <div className="mt-stat"><strong>{stats.lastHeldAt ? meetingDay(stats.lastHeldAt) : '—'}</strong><span>dernière rencontre</span></div>
      {stats.absent > 0 && <div className="mt-stat"><strong>{stats.absent}</strong><span>absence{stats.absent > 1 ? 's' : ''}</span></div>}
    </div>
  );
}

export function MeetingsPanel({ token, learnerId, learnerName }: {
  token: string;
  /** Professeur ou équipe : l'élève consulté ; l'élève laisse vide. */
  learnerId?: string;
  learnerName?: string;
}) {
  const live = useLearnerMeetings(token, learnerId);
  const toast = useToast();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [acceptLink, setAcceptLink] = useState('');
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  const data = live.data;
  const wantsPlan = params.get('programmer') === '1';

  useEffect(() => {
    if (!wantsPlan || !data) return;
    const current = data.series && data.series.status !== 'stopped' ? data.series : null;
    if (data.viewerParty === 'teacher' && data.accompanied && data.canPropose && !current) {
      const previous = data.series?.status === 'stopped' ? data.series.terms : null;
      setDialog({ kind: 'plan', title: `Proposer des rencontres à ${learnerName ?? 'votre élève'}`, initial: previous ? { ...previous, firstAt: null } : null });
    }
    setParams((query) => {
      const next = new URLSearchParams(query);
      next.delete('programmer');
      return next;
    }, { replace: true });
  }, [wantsPlan, data, learnerName, setParams]);

  if (!data) {
    return live.error ? <div role="alert"><Callout tone="warning" title="Rencontres indisponibles">{errorText(live.error)}</Callout></div>
      : <SkeletonCard lines={3} label="Chargement des rencontres…" />;
  }
  const party = data.viewerParty;
  const otherName = party === 'teacher' ? learnerName ?? 'votre élève' : data.teacherName ?? 'votre professeur';
  const series = data.series && data.series.status !== 'stopped' ? data.series : null;
  const stopped = data.series?.status === 'stopped' ? data.series : null;
  const proposal = series?.proposal ?? null;
  const now = new Date(data.now);
  const upcoming = data.upcoming;
  const toReport = party === 'teacher' ? data.past.filter((meeting) => meeting.status === 'planned') : [];
  const history = data.past.filter((meeting) => !(party === 'teacher' && meeting.status === 'planned'));

  const done = (view: LearnerMeetings, message: string) => {
    live.mutate(view);
    setDialog(null);
    setError('');
    toast(message);
  };
  async function run(action: () => Promise<LearnerMeetings>, message: string) {
    setBusy(true);
    setError('');
    try {
      done(await action(), message);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  function accept() {
    if (!series) return;
    const checked = party === 'teacher' ? checkMeetingLink(acceptLink) : { link: null, error: null };
    setAcceptError(checked.error);
    if (checked.error) return;
    void run(() => meetingsApi.series(token, series.id, 'accept', party === 'teacher' && checked.link ? { link: checked.link } : {}),
      'Rencontres confirmées : elles apparaissent dans le planning.');
  }
  const plan = (title: string, initial: MeetingTerms | null) => setDialog({ kind: 'plan', title, initial });
  const onAction = (kind: 'move' | 'cancel' | 'report' | 'meeting-link', meeting: Meeting) => setDialog({ kind, meeting });

  let head: ReactNode = null;
  if (!data.accompanied) {
    head = <Card><p className="mt-text">Les rencontres en visio se font avec un professeur référent. {party === 'learner' || !learnerId
      ? 'Choisissez un professeur dans l’annuaire pour en profiter.' : ''}</p></Card>;
  } else if (!series && data.canPropose) {
    head = (
      <>
        {stopped && <p className="mt-muted mt-stopped">Rencontres arrêtées le {meetingDay(stopped.stoppedAt ?? stopped.createdAt)}{stopped.stopReason ? ` · Motif : ${stopped.stopReason}` : ''}.</p>}
        <MeetingInvite party={party ?? 'learner'} otherName={otherName}
          onPlan={() => plan(party === 'teacher' ? `Proposer des rencontres à ${otherName}` : 'Proposer une première rencontre', null)} />
      </>
    );
  } else if (!series) {
    head = <Card><p className="mt-text">Aucune rencontre en visio n’est prévue avec {party === null && learnerName ? learnerName : 'cet élève'} pour le moment.</p></Card>;
  }

  return (
    <div className="mt-panel">
      {error && <div role="alert"><Callout tone="warning" title="Une action n’a pas abouti">{error}</Callout></div>}
      {head}

      {series && proposal?.canAccept && (
        <section className="mt-offer lc-enter" aria-labelledby="mt-offer-title">
          <header>
            <span className="mt-invite-icon" aria-hidden="true"><Video size={22} /></span>
            <div>
              <p className="mt-kicker">{series.terms ? 'Changement proposé' : 'Proposition'} · votre réponse est attendue</p>
              <h2 id="mt-offer-title">{proposal.proposedBy === 'teacher'
                ? (series.terms ? `${otherName} propose de changer vos rencontres` : `${otherName} vous propose des rencontres en visio`)
                : (series.terms ? `${otherName} propose de changer vos rencontres` : `${otherName} propose des rencontres en visio`)}</h2>
            </div>
          </header>
          <TermsList terms={proposal.terms} />
          {proposal.note && <blockquote className="mt-report"><MessageSquareQuote size={15} aria-hidden="true" /><p>{proposal.note}</p></blockquote>}
          {party === 'teacher' && !proposal.terms.link && (
            <LinkField value={acceptLink} onChange={(value) => { setAcceptLink(value); setAcceptError(null); }} error={acceptError} />
          )}
          <div className="mt-offer-actions">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setDialog({ kind: 'decline' })}>Décliner</button>
            <button type="button" className="btn btn-outline" disabled={busy}
              onClick={() => plan('Proposer un autre moment', proposal.terms)}><Shuffle size={16} aria-hidden="true" /> Proposer un autre moment</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={accept}><CircleCheck size={17} aria-hidden="true" /> Accepter</button>
          </div>
        </section>
      )}

      {series && proposal?.mine && (
        <Card className="mt-waiting" title={series.terms ? 'Changement proposé' : 'Proposition envoyée'} icon={<CalendarClock size={19} />}
          description={`En attente de la réponse de ${otherName}.`} action={<Badge tone="amber">En attente</Badge>}>
          <TermsList terms={proposal.terms} />
          <div className="mt-card-actions">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
              onClick={() => void run(() => meetingsApi.series(token, series.id, 'withdraw'), 'Proposition retirée.')}><Undo2 size={15} aria-hidden="true" /> Retirer ma proposition</button>
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => plan('Modifier ma proposition', proposal.terms)}>Modifier ma proposition</button>
          </div>
        </Card>
      )}

      {series?.terms && (
        <Card className="mt-series" title="Rencontres en visio" icon={<Video size={19} />} description={rhythmText(series.terms)}
          action={<Badge tone={seriesStatusLabels[series.status].tone}>{seriesStatusLabels[series.status].label}</Badge>}>
          <ul className="mt-terms">
            {series.link ? <li>Visio : <ServiceLabel service={series.service} link={series.link} /></li>
              : <li><Video size={15} aria-hidden="true" /> {party === 'teacher' ? 'Aucun lien de visio pour la série' : 'Le lien de la visio sera ajouté par votre professeur'}</li>}
            {series.status === 'paused' && <li><Pause size={15} aria-hidden="true" /> Suspendues depuis le {meetingDay(series.pausedAt ?? series.createdAt)}{series.pauseReason ? ` · Motif : ${series.pauseReason}` : ''}</li>}
          </ul>
          {series.canManage && (
            <div className="mt-card-actions">
              {series.canEditLink && <button type="button" className="btn btn-outline btn-sm" onClick={() => setDialog({ kind: 'series-link' })}>
                <Link2 size={15} aria-hidden="true" /> {series.link ? 'Changer le lien de la visio' : 'Ajouter le lien de la visio'}</button>}
              {series.canPropose && !proposal && <button type="button" className="btn btn-ghost btn-sm" onClick={() => plan('Changer le rythme des rencontres', series.terms)}>
                <Repeat size={15} aria-hidden="true" /> Changer le rythme</button>}
              {series.status === 'active' && series.terms.frequency !== 'once' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDialog({ kind: 'pause' })}>
                <Pause size={15} aria-hidden="true" /> Suspendre</button>}
              {series.status === 'paused' && <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                onClick={() => void run(() => meetingsApi.series(token, series.id, 'resume'), 'Rencontres reprises.')}><Play size={15} aria-hidden="true" /> Reprendre</button>}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDialog({ kind: 'stop' })}><Square size={14} aria-hidden="true" /> Arrêter les rencontres</button>
            </div>
          )}
        </Card>
      )}

      {(upcoming.length > 0 || series?.terms) && (
        <Card flush className="mt-list-card" title="Prochaines rencontres" icon={<CalendarCheck2 size={19} />}
          description={upcoming.length ? `${plannedText(upcoming.filter((meeting) => meeting.status === 'planned').length)} · heures de Paris`
            : series?.status === 'paused' ? 'Rencontres suspendues' : 'Aucune rencontre prévue'}>
          {upcoming.length ? (
            <ul className="mt-list">{upcoming.map((meeting) => <MeetingItem key={meeting.id} meeting={meeting} party={party} onAction={onAction} now={now} />)}</ul>
          ) : <p className="mt-empty">Aucune rencontre prévue pour le moment.</p>}
        </Card>
      )}

      {toReport.length > 0 && (
        <Card flush className="mt-list-card" title="À compléter" icon={<ClipboardPen size={19} />} description="Notez la présence et, si vous le souhaitez, un court compte rendu.">
          <ul className="mt-list">{toReport.map((meeting) => <MeetingItem key={meeting.id} meeting={meeting} party={party} onAction={onAction} now={now} />)}</ul>
        </Card>
      )}

      {(history.length > 0 || data.stats.held > 0) && (
        <Card flush className="mt-list-card" title="Rencontres passées" icon={<History size={19} />} description="Présence et comptes rendus du professeur">
          <MeetingStatsLine stats={data.stats} />
          {history.length ? <ul className="mt-list">{history.map((meeting) => <MeetingItem key={meeting.id} meeting={meeting} party={party} onAction={onAction} now={now} />)}</ul>
            : <p className="mt-empty">Aucune rencontre passée.</p>}
        </Card>
      )}

      {dialog?.kind === 'plan' && party && (
        <MeetingPlanner token={token} party={party} learnerId={party === 'teacher' ? data.learnerId : undefined} otherName={otherName} title={dialog.title}
          initial={dialog.initial} onClose={() => setDialog(null)}
          onDone={(view) => done(view, party === 'teacher' ? `Proposition envoyée à ${otherName}.` : 'Proposition envoyée à votre professeur.')} />
      )}
      {dialog?.kind === 'move' && <MoveDialog token={token} meeting={dialog.meeting} onClose={() => setDialog(null)}
        onDone={(view) => done(view, `Rencontre déplacée : ${otherName} est prévenu.`)} />}
      {dialog?.kind === 'cancel' && (
        <ReasonDialog title="Annuler la rencontre ?" danger confirm="Annuler la rencontre" onClose={() => setDialog(null)}
          text={`La rencontre du ${meetingWhen(dialog.meeting.startsAt, now).replace(/^./, (char) => char.toLowerCase())} n’aura pas lieu ; ${otherName} sera prévenu. Les rencontres suivantes restent prévues.`}
          onConfirm={async (reason) => done(await meetingsApi.cancel(token, dialog.meeting.id, reason), 'Rencontre annulée.')} />
      )}
      {dialog?.kind === 'report' && <ReportDialog token={token} meeting={dialog.meeting} learnerName={otherName} onClose={() => setDialog(null)}
        onDone={(view) => done(view, 'Rencontre notée.')} />}
      {dialog?.kind === 'meeting-link' && (
        <LinkDialog title="Lien de cette rencontre" initial={dialog.meeting.ownLink ? dialog.meeting.link : null} onClose={() => setDialog(null)}
          text={`Pour la rencontre du ${meetingDay(dialog.meeting.startsAt)} seulement. Laissez vide pour reprendre le lien de la série.`}
          onSave={async (link) => done(await meetingsApi.meetingLink(token, dialog.meeting.id, link), link ? 'Lien de la rencontre enregistré.' : 'Lien de la série repris.')} />
      )}
      {dialog?.kind === 'series-link' && series && (
        <LinkDialog title="Lien de la visio" initial={series.link} onClose={() => setDialog(null)}
          text="Ce lien vaut pour toutes les rencontres de la série (sauf celles qui ont leur propre lien)."
          onSave={async (link) => done(await meetingsApi.seriesLink(token, series.id, link), link ? 'Lien de la visio enregistré.' : 'Lien retiré.')} />
      )}
      {dialog?.kind === 'pause' && series && (
        <ReasonDialog title="Suspendre les rencontres ?" confirm="Suspendre" onClose={() => setDialog(null)}
          text={`Les rencontres à venir sont retirées du planning jusqu’à la reprise ; ${otherName} sera prévenu.`}
          onConfirm={async (reason) => done(await meetingsApi.series(token, series.id, 'pause', { reason }), 'Rencontres suspendues.')} />
      )}
      {(dialog?.kind === 'stop' || dialog?.kind === 'decline') && series && (
        <ReasonDialog title={dialog.kind === 'decline' ? 'Décliner la proposition ?' : 'Arrêter les rencontres ?'} danger
          confirm={dialog.kind === 'decline' ? 'Décliner' : 'Arrêter les rencontres'} onClose={() => setDialog(null)}
          text={dialog.kind === 'decline' ? `${otherName} sera prévenu. Vous pourrez proposer des rencontres plus tard.`
            : `Les rencontres à venir sont retirées ; les comptes rendus restent. ${otherName} sera prévenu.`}
          onConfirm={async (reason) => done(await meetingsApi.series(token, series.id, 'stop', { reason }),
            dialog.kind === 'decline' ? 'Proposition déclinée.' : 'Rencontres arrêtées.')} />
      )}
    </div>
  );
}
