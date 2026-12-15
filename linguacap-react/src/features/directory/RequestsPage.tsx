/**
 * Demandes de suivi (EVO-023, plan vague 4 §8.2, §8.7), onglet de « Élèves » (/espace/eleves/demandes ; /espace/demandes,
 * lien de la cloche, y redirige) :
 * - professeur : état de sa fiche dans l'annuaire, demandes reçues en cartes (élève, niveau en cours, objectif, rythme,
 *   message, délai de réponse en rouge à J+5), « Accepter » (l'élève devient son élève ; son contrat en vigueur arrive dans
 *   « Contrats ») ou « Refuser » (motif et message facultatif, en panneau), puis l'historique ;
 * - administration : toutes les demandes avec un filtre d'état, « Retirer » une demande en attente.
 * Le professeur ne voit que le résumé de la demande, jamais la fiche de l'élève avant d'accepter.
 */
import { Fragment, useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, CalendarClock, Check, CircleCheck, Eye, FileSignature, GraduationCap, Hourglass, Inbox, Quote, RefreshCw, Target, TriangleAlert, Undo2, UserCheck, X,
} from 'lucide-react';
import { Badge, Dialog, EmptyState, PageHeading, type BadgeTone } from '../../components/ui';
import { Avatar, Callout, Drawer, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { languageName } from '../../domain/languages';
import { requestApi } from '../../integration/api';
import {
  daysLeft, declineReasonLabels, directoryLimits, directoryReasonLabels, isOverdue, parseDirectoryCard, parseRequestList, parseTeacherRequest,
  requestStatusLabels, type DeclineReason, type DirectoryCardView, type TeacherRequest, type TeacherRequestDecline, type TeacherRequestStatus,
} from '../../integration/directory';
import { levelLabel } from '../../integration/v2';
import { useLiveSignal, useLiveTick } from '../../integration/live';
import { notifyAttentionChanged } from '../exchanges/attention';
import { AvailabilityPill, agoLabel, dayLabel, weeklyLabel } from './directory-parts';
import { LearnersTabs } from './LearnersTabs';
import './directory.css';

const errorText = (problem: unknown, fallback: string) => (problem instanceof Error && problem.message ? problem.message : fallback);
const statusTones: Record<TeacherRequestStatus, BadgeTone> = {
  pending: 'amber', accepted: 'green', declined: 'red', cancelled: 'neutral', expired: 'neutral', withdrawn: 'violet',
};

/** Professeur : sa fiche est-elle proposée aux élèves ? Lien vers l'aperçu du profil. */
function DirectoryStatus({ token }: { token: string }) {
  const [view, setView] = useState<DirectoryCardView | null>(null);
  // EVO-080 : fiche masquée par l'administration, élèves rattachés : état relu en direct.
  const live = useLiveTick(['accounts', 'assignments', 'directory'], { minGapMs: 2000 });
  useEffect(() => {
    let active = true;
    requestApi('/me/directory-card', token).then((value) => { if (active) setView(parseDirectoryCard(value)); }, () => undefined);
    return () => { active = false; };
  }, [token, live]);
  if (!view) return null;
  const first = view.reasons[0];
  return (
    <div className={`dir-status${view.listed ? '' : ' is-off'}`} role="status">
      <span className="dir-status-dot" aria-hidden="true" />
      <span>
        <strong>{view.listed ? 'Votre fiche est proposée dans l’annuaire' : 'Votre fiche n’est pas proposée aux élèves'}</strong>
        <small>{view.listed ? 'Les élèves sans professeur peuvent vous envoyer une demande de suivi.'
          : first ? `${directoryReasonLabels[first].title}.${view.reasons.length > 1 ? ` Et ${view.reasons.length - 1} autre point.` : ''}` : 'Complétez votre profil.'}</small>
      </span>
      {view.listed && <AvailabilityPill availability={view.card.availability} />}
      <Link className="btn btn-outline btn-sm" to="/espace/profil"><Eye size={15} aria-hidden="true" /> Ma fiche</Link>
    </div>
  );
}

/** Résumé de l'élève (niveau, objectif, rythme) : seules données visibles avant l'accord. */
function SummaryList({ request }: { request: TeacherRequest }) {
  const summary = request.summary;
  const target = summary?.targetLevel ? `${summary.targetCertificate ?? `Niveau ${summary.targetLevel}`}${summary.targetDate ? ` · ${dayLabel(summary.targetDate)}` : ''}` : null;
  const rows = [
    { icon: GraduationCap, label: 'Niveau en cours', value: summary?.currentLevel ? levelLabel(summary.currentLevel) : summary?.targetLevel ? 'À préciser' : null,
      empty: 'Pas encore de parcours' },
    { icon: Target, label: 'Objectif', value: target, empty: 'À définir' },
    { icon: CalendarClock, label: 'Rythme', value: summary?.weeklyMinutes ? weeklyLabel(summary.weeklyMinutes) : null, empty: 'À définir' },
  ];
  return (
    <dl className="dir-summary">
      {rows.map(({ icon: Icon, label, value, empty }) => (
        <Fragment key={label}>
          <dt><Icon size={15} aria-hidden="true" />{label}</dt>
          <dd className={value ? undefined : 'is-empty'}>{value ?? empty}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

function MessageQuote({ text }: { text: string }) {
  return text.trim()
    ? <blockquote className="dir-quote" translate="no"><Quote size={14} aria-hidden="true" />{text}</blockquote>
    : <p className="dir-quote is-empty">Pas de message joint à la demande.</p>;
}

function Deadline({ request }: { request: TeacherRequest }) {
  const left = daysLeft(request);
  const late = isOverdue(request);
  return (
    <p className={`dir-deadline${late ? ' is-late' : ''}`}>
      {late ? <TriangleAlert size={15} aria-hidden="true" /> : <Hourglass size={15} aria-hidden="true" />}
      Réponse attendue d’ici le {dayLabel(request.expiresAt)}{left > 1 ? ` (dans ${left} jours)` : left === 1 ? ' (dernier jour)' : ' (aujourd’hui)'}
    </p>
  );
}

/** Carte d'une demande reçue par le professeur. */
function ReceivedCard({ request, busy, onAccept, onDecline }: { request: TeacherRequest; busy: boolean; onAccept: () => void; onDecline: () => void }) {
  const name = request.learner.displayName;
  return (
    <article className="dir-request" aria-label={`Demande de ${name}`}>
      <header className="dir-request-head">
        <Avatar name={name} src={request.learner.photoUrl} size={48} />
        <div><strong>{name}</strong><small>{languageName(request.languageId) || 'Langue'} · reçue {agoLabel(request.createdAt)}</small></div>
      </header>
      <div className="dir-request-body">
        <SummaryList request={request} />
        <MessageQuote text={request.message} />
        <Deadline request={request} />
      </div>
      <footer className="dir-request-actions">
        <button type="button" className="btn btn-outline" onClick={onDecline} disabled={busy}><X size={17} aria-hidden="true" /> Refuser</button>
        <button type="button" className="btn btn-primary" onClick={onAccept} disabled={busy}><Check size={17} aria-hidden="true" /> Accepter</button>
      </footer>
    </article>
  );
}

function outcomeText(request: TeacherRequest) {
  const day = dayLabel(request.decidedAt ?? request.createdAt);
  switch (request.status) {
    case 'accepted': return `Acceptée le ${day}`;
    case 'declined': return `Refusée le ${day}${request.declineReason ? ` : ${declineReasonLabels[request.declineReason].toLowerCase()}` : ''}`;
    case 'cancelled': return `Annulée par l’élève le ${day}`;
    case 'expired': return `Expirée le ${day}, sans réponse`;
    case 'withdrawn': return `Retirée par l’administration le ${day}`;
    default: return `Reçue ${agoLabel(request.createdAt)}`;
  }
}

/** Refus : motif (complet, niveaux, disponibilité, autre) et message facultatif de 300 caractères. */
function DeclineDrawer({ request, onClose, onDone, token }: { request: TeacherRequest; token: string; onClose: () => void; onDone: (request: TeacherRequest) => void }) {
  const messageId = useId();
  const [reason, setReason] = useState<DeclineReason | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = [...message.trim()].length;
  const tooLong = length > directoryLimits.declineMessage;
  const name = request.learner.displayName;

  async function submit() {
    if (busy) return;
    if (!reason) { setError('Choisissez un motif.'); return; }
    if (tooLong) return;
    setBusy(true);
    setError('');
    try {
      const body: TeacherRequestDecline = { reason, ...(message.trim() ? { message: message.trim() } : {}) };
      onDone(parseTeacherRequest(await requestApi(`/teacher-requests/${request.id}/decline`, token, { method: 'POST', body })));
    } catch (problem) {
      setError(errorText(problem, 'Le refus n’a pas pu être enregistré.'));
      setBusy(false);
    }
  }

  return (
    <Drawer title="Refuser la demande" description={`De ${name} : le motif lui sera communiqué.`} onClose={onClose}
      footer={<div className="dir-sheet-foot">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Annuler</button>
        <button type="button" className="btn btn-danger" onClick={() => void submit()} disabled={busy || tooLong}>{busy ? 'Envoi…' : 'Refuser la demande'}</button>
      </div>}>
      <div className="dir-form">
        <fieldset className="dir-reasons">
          <legend>Motif</legend>
          {(Object.keys(declineReasonLabels) as DeclineReason[]).map((value) => (
            <label key={value} className="dir-reason">
              <input type="radio" name="decline-reason" value={value} checked={reason === value} onChange={() => { setReason(value); setError(''); }} />
              {declineReasonLabels[value]}
            </label>
          ))}
        </fieldset>
        <div className="dir-field">
          <label htmlFor={messageId}>Un mot pour {name} <span className="dir-optional">facultatif</span></label>
          <textarea id={messageId} rows={4} value={message} maxLength={directoryLimits.declineMessage + 50} onChange={(event) => setMessage(event.target.value)}
            aria-invalid={tooLong} placeholder="Par exemple : je serai de nouveau disponible en février." />
          <div className="dir-field-foot">
            <small className={tooLong ? 'pf-field-error' : undefined}>
              {tooLong ? `Le message ne doit pas dépasser ${directoryLimits.declineMessage} caractères.` : 'L’élève pourra ensuite choisir un autre professeur.'}
            </small>
            <span className={`dir-counter${length > directoryLimits.declineMessage - 30 ? ' is-near' : ''}`} aria-hidden="true">{length} / {directoryLimits.declineMessage}</span>
          </div>
        </div>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
      </div>
    </Drawer>
  );
}

function TeacherRequests({ token }: { token: string }) {
  const toast = useToast();
  const [requests, setRequests] = useState<TeacherRequest[] | null>(null);
  const [failure, setFailure] = useState('');
  const [accepting, setAccepting] = useState<TeacherRequest | null>(null);
  const [declining, setDeclining] = useState<TeacherRequest | null>(null);
  const [welcomed, setWelcomed] = useState<TeacherRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailure('');
    try {
      const list = parseRequestList(await requestApi('/teacher-requests', token));
      // Le résumé de l'élève vient du détail quand la liste ne le porte pas.
      const filled = await Promise.all(list.map(async (request) => (request.status === 'pending' && !request.summary
        ? requestApi(`/teacher-requests/${request.id}`, token).then(parseTeacherRequest, () => request) : request)));
      setRequests(filled);
    } catch (problem) {
      setFailure(errorText(problem, 'Les demandes de suivi sont indisponibles pour le moment.'));
    }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  // Demande acceptée, refusée, retirée ou expirée (EVO-065).
  useLiveSignal(['directory', 'assignments'], () => { void load(); });

  async function accept() {
    if (!accepting || busy) return;
    setBusy(true);
    try {
      const done = parseTeacherRequest(await requestApi(`/teacher-requests/${accepting.id}/accept`, token, { method: 'POST' }));
      toast(`${accepting.learner.displayName} est maintenant votre élève.`);
      setWelcomed({ ...accepting, ...done, learner: accepting.learner });
      setAccepting(null);
      notifyAttentionChanged();
      await load();
    } catch (problem) {
      toast(errorText(problem, 'La demande n’a pas pu être acceptée.'), 'warning');
    } finally {
      setBusy(false);
    }
  }

  if (failure) {
    return <Callout tone="warning" title="Demandes indisponibles"><p>{failure}</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" /> Réessayer</button></Callout>;
  }
  if (!requests) return <SkeletonCard lines={5} label="Chargement des demandes…" />;
  // Les plus anciennes d'abord : elles expirent les premières.
  const pending = requests.filter((request) => request.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const done = requests.filter((request) => request.status !== 'pending');

  return (
    <>
      {welcomed && (
        <div role="status">
          <Callout tone="success" title={`${welcomed.learner.displayName} a rejoint vos élèves`}>
            <p>Un avis l’en informe. S’il a un parcours en cours, son contrat en vigueur vous attend dans « Contrats » pour décision.</p>
            <p className="dir-admin-state">
              <Link className="text-link" to={`/espace/eleves/${welcomed.learner.id}`}><UserCheck size={15} aria-hidden="true" /> Voir son suivi</Link>
              <Link className="text-link" to="/espace/contrats"><FileSignature size={15} aria-hidden="true" /> Contrats</Link>
            </p>
          </Callout>
        </div>
      )}
      <section className="dir-page" aria-label="Demandes en attente">
        <h2 className="dir-section-title">En attente de votre réponse {pending.length > 0 && <Badge tone="amber">{pending.length}</Badge>}</h2>
        {pending.length ? (
          <ul className="dir-requests lc-stagger">
            {pending.map((request) => (
              <li key={request.id}><ReceivedCard request={request} busy={busy} onAccept={() => setAccepting(request)} onDecline={() => setDeclining(request)} /></li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<Inbox size={26} />} title="Aucune demande en attente"
            description="Les élèves sans professeur vous trouvent dans l’annuaire et vous écrivent ici. Vous avez 7 jours pour répondre." />
        )}
      </section>
      {done.length > 0 && (
        <section className="dir-page" aria-label="Demandes traitées">
          <h2 className="dir-section-title">Demandes traitées</h2>
          <ul className="dir-history">
            {done.slice(0, 20).map((request) => (
              <li key={request.id} className="dir-history-row">
                <Avatar name={request.learner.displayName} src={request.learner.photoUrl} size={36} />
                <span><strong>{request.learner.displayName}</strong><small>{outcomeText(request)}</small></span>
                <Badge tone={statusTones[request.status]}>{requestStatusLabels[request.status]}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      {accepting && (
        <Dialog title={`Accepter ${accepting.learner.displayName} ?`} onClose={() => !busy && setAccepting(null)}>
          <div className="dir-confirm">
            <p>{accepting.learner.displayName} rejoint vos élèves et vous en devenez le professeur référent. S’il a un parcours en cours, son contrat
              en vigueur arrive dans « Contrats » : vous l’acceptez, le refusez ou proposez d’autres termes.</p>
            <div className="dir-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setAccepting(null)} disabled={busy}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={() => void accept()} disabled={busy}>
                <CircleCheck size={17} aria-hidden="true" /> {busy ? 'Acceptation…' : 'Accepter la demande'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {declining && (
        <DeclineDrawer key={declining.id} token={token} request={declining} onClose={() => setDeclining(null)} onDone={(request) => {
          setDeclining(null);
          toast(`Demande refusée : ${request.learner.displayName || declining.learner.displayName} en est informé.`);
          notifyAttentionChanged();
          void load();
        }} />
      )}
    </>
  );
}

type AdminFilter = 'pending' | 'done' | 'all';

function AdminRequests({ token }: { token: string }) {
  const toast = useToast();
  const [requests, setRequests] = useState<TeacherRequest[] | null>(null);
  const [failure, setFailure] = useState('');
  const [filter, setFilter] = useState<AdminFilter>('pending');
  const [withdrawing, setWithdrawing] = useState<TeacherRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailure('');
    try {
      setRequests(parseRequestList(await requestApi('/teacher-requests', token)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    } catch (problem) {
      setFailure(errorText(problem, 'Les demandes de suivi sont indisponibles pour le moment.'));
    }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  // Demande acceptée, refusée, retirée ou expirée (EVO-065).
  useLiveSignal(['directory', 'assignments'], () => { void load(); });

  async function withdraw() {
    if (!withdrawing || busy) return;
    setBusy(true);
    try {
      await requestApi(`/teacher-requests/${withdrawing.id}/withdraw`, token, { method: 'POST' });
      toast('Demande retirée : l’élève et le professeur en sont informés.');
      setWithdrawing(null);
      notifyAttentionChanged();
      await load();
    } catch (problem) {
      toast(errorText(problem, 'La demande n’a pas pu être retirée.'), 'warning');
    } finally {
      setBusy(false);
    }
  }

  if (failure) {
    return <Callout tone="warning" title="Demandes indisponibles"><p>{failure}</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" /> Réessayer</button></Callout>;
  }
  if (!requests) return <SkeletonCard lines={5} label="Chargement des demandes…" />;
  const pendingCount = requests.filter((request) => request.status === 'pending').length;
  const visible = requests.filter((request) => filter === 'all' || (filter === 'pending') === (request.status === 'pending'));

  return (
    <>
      <div className="dir-filter">
        <p>{requests.length} demande{requests.length > 1 ? 's' : ''} au total</p>
        <Segmented<AdminFilter> label="État des demandes" value={filter} onChange={setFilter}
          options={[{ value: 'pending', label: `En attente (${pendingCount})` }, { value: 'done', label: 'Traitées' }, { value: 'all', label: 'Toutes' }]} />
      </div>
      {visible.length ? (
        <ul className="dir-requests lc-stagger" aria-label="Demandes de suivi">
          {visible.map((request) => (
            <li key={request.id}>
              <article className={`dir-request${request.status === 'pending' ? '' : ' is-done'}`} aria-label={`Demande de ${request.learner.displayName} à ${request.teacher.displayName}`}>
                <header className="dir-request-head">
                  <Avatar name={request.learner.displayName} src={request.learner.photoUrl} size={44} />
                  <div>
                    <strong>{request.learner.displayName}</strong>
                    <span className="dir-pair"><ArrowRight size={14} aria-hidden="true" /><Avatar name={request.teacher.displayName} src={request.teacher.photoUrl} size={20} /><b>{request.teacher.displayName}</b></span>
                  </div>
                  <Badge tone={statusTones[request.status]}>{requestStatusLabels[request.status]}</Badge>
                </header>
                <div className="dir-request-body">
                  <MessageQuote text={request.message} />
                  {request.status === 'pending' ? <Deadline request={request} /> : <p className="dir-deadline">{outcomeText(request)}</p>}
                  {request.status === 'declined' && request.declineMessage && <p className="dir-note">Message du professeur : « {request.declineMessage} »</p>}
                </div>
                {request.status === 'pending' && (
                  <footer className="dir-request-actions is-single">
                    <button type="button" className="btn btn-outline admin-danger-button" onClick={() => setWithdrawing(request)}>
                      <Undo2 size={17} aria-hidden="true" /> Retirer la demande
                    </button>
                  </footer>
                )}
              </article>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={<Inbox size={26} />} title={filter === 'pending' ? 'Aucune demande en attente' : 'Aucune demande'}
          description="Les demandes envoyées depuis l’annuaire des professeurs apparaissent ici." />
      )}
      {withdrawing && (
        <Dialog title="Retirer cette demande ?" onClose={() => !busy && setWithdrawing(null)}>
          <div className="dir-confirm">
            <p>La demande de {withdrawing.learner.displayName} à {withdrawing.teacher.displayName} est close. L’élève est prévenu et peut en envoyer une autre.</p>
            <div className="dir-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setWithdrawing(null)} disabled={busy}>Annuler</button>
              <button type="button" className="btn btn-danger" onClick={() => void withdraw()} disabled={busy}>{busy ? 'Retrait…' : 'Retirer la demande'}</button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function RequestsPage({ token, admin }: { token: string; admin: boolean }) {
  return (
    <div className="staff-page dir-page">
      <PageHeading title={admin ? 'Élèves' : 'Mes élèves'} description={admin
        ? 'Demandes de suivi envoyées depuis l’annuaire des professeurs : suivez-les et retirez-en une au besoin.'
        : `Demandes de suivi reçues depuis l’annuaire des professeurs : réponse attendue sous ${directoryLimits.responseDays} jours.`} />
      <LearnersTabs token={token} current="demandes" admin={admin}>
        <div className="dir-page">
          {!admin && <DirectoryStatus token={token} />}
          {admin ? <AdminRequests token={token} /> : <TeacherRequests token={token} />}
        </div>
      </LearnersTabs>
    </div>
  );
}
