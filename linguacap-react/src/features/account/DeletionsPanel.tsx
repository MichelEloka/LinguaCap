/*
 * Suppressions de comptes côté administration (EVO-049, §5.3 et §5.9) :
 * - `DeletionsPanel` : onglet « Suppressions » de la page Utilisateurs (programmées, en attente, en échec ; faites ou
 *   annulées depuis 30 jours) ;
 * - `DeletionSection` : section « Suppression du compte » de la fiche d'un utilisateur (programmer dans 14 jours ou tout
 *   de suite, motif interne ; état et étapes ; annulation tant que l'exécution n'a pas commencé).
 */
import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, CircleDashed, ChevronRight, Hourglass, RefreshCw, RotateCcw, Trash2, UserRoundX, XCircle } from 'lucide-react';
import { Badge, Dialog, EmptyState } from '../../components/ui';
import { Avatar, Callout, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { SubmitButton, TextAreaField } from '../../design/kit-form';
import type { AccountRole } from '../../integration/api';
import {
  cancellableDeletion, cancelUserDeletion, DELETION_GRACE_DAYS, daysUntil, formatLongDate, openDeletion, scheduleUserDeletion,
  SIGNUP_LIMITS, type AccountDeletion, type DeletionStatus, type DeletionWhen,
} from '../../integration/account';
import { formatDate, getError, RoleBadge, SheetSection } from '../pilot/admin-common';
import { notifyAttentionChanged } from '../exchanges/attention';
import './account.css';

/**
 * Suppression programmée avancée à maintenant (choix de l'administration : l'annuler, ou supprimer définitivement
 * sans attendre la fin du délai). Le service exécute aussitôt ; un professeur qui suit encore des élèves attend
 * qu'ils soient confiés.
 */
function HastenDialog({ token, userId, name, onClose, onDone }: {
  token: string; userId: string; name: string; onClose: () => void; onDone: (deletion: AccountDeletion | null) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      const deletion = await scheduleUserDeletion(token, userId, { when: 'now', reason: reason.trim() });
      toast(`Suppression définitive du compte de ${name} lancée.`);
      notifyAttentionChanged();
      onDone(deletion);
    } catch (failure) {
      setError(getError(failure));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Supprimer définitivement maintenant ?" onClose={onClose}>
      <div className="admin-confirm">
        <p>Le compte de <strong>{name}</strong> et ses données personnelles sont effacés tout de suite, sans attendre la fin
          du délai. Cette action est définitive : elle ne pourra plus être annulée.</p>
        <TextAreaField label="Motif interne" optional rows={2} maxLength={SIGNUP_LIMITS.reasonMax} value={reason} showCount
          onChange={(event) => setReason(event.target.value)} placeholder="Demande écrite reçue le… (administration seulement)" />
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="admin-confirm-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>Garder le délai</button>
          <SubmitButton type="button" variant="danger" busy={busy} busyLabel="Suppression…" onClick={() => void confirm()}
            icon={<Trash2 size={17} aria-hidden="true" />}>Supprimer définitivement</SubmitButton>
        </div>
      </div>
    </Dialog>
  );
}

/** Suppression encore en attente de son exécution : elle peut être avancée à maintenant. */
const hastenable = (deletion: AccountDeletion) => ['scheduled', 'waiting', 'failed'].includes(deletion.status);

export const deletionStatusLabels: Record<DeletionStatus, { label: string; tone: 'blue' | 'green' | 'amber' | 'neutral' | 'red' }> = {
  scheduled: { label: 'Programmée', tone: 'blue' },
  waiting: { label: 'En attente', tone: 'amber' },
  processing: { label: 'En cours', tone: 'blue' },
  failed: { label: 'En échec', tone: 'red' },
  done: { label: 'Faite', tone: 'neutral' },
  cancelled: { label: 'Annulée', tone: 'neutral' },
};

/** Étapes de l'exécution, par service (comptes rendus sans donnée personnelle). */
const stepNames: Record<string, string> = {
  tracking: 'Suivi et échanges', assessments: 'Évaluations', learning: 'Apprentissage', media: 'Médias', storage: 'Fichiers',
  objects: 'Fichiers', identity: 'Identité', auth: 'Connexion', profile: 'Profil',
};
const stepLabel = (key: string) => stepNames[key] ?? key;

const learnersText = (count: number) => `${count} élève${count > 1 ? 's' : ''} à confier`;

/** Suppression du traitement quotidien (EVO-102) : élève de moins de 15 ans sans suiveur accepté à l'échéance. */
export const SYSTEM_DELETION_LABEL = 'Suppression automatique (moins de 15 ans sans suiveur)';

/** Auteur d'une suppression : la personne, l'administration (avec son nom) ou le traitement quotidien. */
function requesterText(deletion: AccountDeletion, self: string, admin: string) {
  if (deletion.requestedBy === 'system') return SYSTEM_DELETION_LABEL;
  if (deletion.requestedBy === 'self') return self;
  return `${admin}${deletion.requestedByName ? ` (${deletion.requestedByName})` : ''}`;
}

/** Une ligne d'état lisible : date prévue, attente, échec, fin. */
function deletionLine(deletion: AccountDeletion) {
  if (deletion.status === 'scheduled') {
    const days = daysUntil(deletion.scheduledFor);
    return `Prévue le ${formatLongDate(deletion.scheduledFor)}${days > 0 ? ` · dans ${days} jour${days > 1 ? 's' : ''}` : ' · au prochain passage'}`;
  }
  if (deletion.status === 'waiting') {
    return deletion.learnersToReassign ? `En attente : ${learnersText(deletion.learnersToReassign)} à un autre professeur` : 'En attente avant l’exécution';
  }
  if (deletion.status === 'processing') return 'Effacement en cours';
  if (deletion.status === 'failed') return 'L’exécution a échoué ; nouvel essai au prochain passage quotidien';
  if (deletion.status === 'done') return `Faite le ${formatDate(deletion.completedAt ?? deletion.scheduledFor)}`;
  return `Annulée le ${formatDate(deletion.cancelledAt ?? deletion.requestedAt)}`;
}

function DeletionSteps({ deletion }: { deletion: AccountDeletion }) {
  const entries = Object.entries(deletion.steps);
  if (!entries.length) return null;
  return (
    <ul className="acct-steps" aria-label="Étapes de l’effacement">
      {entries.map(([key, state]) => (
        <li key={key} className={`is-${state === 'done' ? 'done' : state === 'failed' ? 'failed' : 'pending'}`}>
          {state === 'done' ? <CheckCircle2 size={15} aria-hidden="true" /> : state === 'failed' ? <XCircle size={15} aria-hidden="true" /> : <CircleDashed size={15} aria-hidden="true" />}
          {stepLabel(key)}<span>{state === 'done' ? 'fait' : state === 'failed' ? 'échec' : 'à faire'}</span>
        </li>
      ))}
    </ul>
  );
}

type DeletionFilter = 'open' | 'closed';

export function DeletionsPanel({ token, deletions, error, onReload, onOpenUser }: {
  token: string;
  deletions: AccountDeletion[] | null;
  error: string;
  onReload: () => void;
  /** Ouvre la fiche du compte (onglet Comptes) pour réaffecter les élèves ou relire l'état. */
  onOpenUser: (userId: string) => void;
}) {
  const toast = useToast();
  const [filter, setFilter] = useState<DeletionFilter>('open');
  const [cancelling, setCancelling] = useState<AccountDeletion | null>(null);
  const [hastening, setHastening] = useState<AccountDeletion | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const isOpen = (deletion: AccountDeletion) => openDeletion(deletion) || deletion.status === 'processing';
  const counts = useMemo(() => ({
    open: (deletions ?? []).filter(isOpen).length,
    closed: (deletions ?? []).filter((deletion) => !isOpen(deletion)).length,
  }), [deletions]);
  const visible = (deletions ?? []).filter((deletion) => (filter === 'open') === isOpen(deletion))
    .sort((a, b) => (filter === 'open' ? a.scheduledFor.localeCompare(b.scheduledFor) : (b.completedAt ?? b.cancelledAt ?? b.requestedAt).localeCompare(a.completedAt ?? a.cancelledAt ?? a.requestedAt)));

  async function cancel(deletion: AccountDeletion) {
    setBusy(true);
    setActionError('');
    try {
      await cancelUserDeletion(token, deletion.userId);
      toast(`Suppression du compte de ${deletion.userName ?? 'cette personne'} annulée.`);
      notifyAttentionChanged();
      onReload();
    } catch (failure) {
      setActionError(getError(failure));
    } finally {
      setBusy(false);
      setCancelling(null);
    }
  }

  return (
    <section className="kit-card is-flush admin-panel lc-enter" aria-labelledby="acct-deletions-title">
      <h2 id="acct-deletions-title" className="sr-only">Suppressions de comptes</h2>
      <div className="admin-panel-head acct-panel-head">
        <Segmented<DeletionFilter> label="État des suppressions" value={filter} onChange={setFilter} options={[
          { value: 'open', label: `En cours · ${counts.open}` },
          { value: 'closed', label: `Terminées · ${counts.closed}` },
        ]} />
        <button className="icon-button admin-refresh lc-refresh" type="button" onClick={onReload} aria-label="Actualiser les suppressions" title="Actualiser">
          <RefreshCw size={18} aria-hidden="true" />
        </button>
      </div>
      {actionError && <div className="admin-panel-message" role="alert"><Callout tone="warning">{actionError}</Callout></div>}
      {error ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{error}</Callout></div>
        : deletions === null ? <div className="admin-panel-message"><SkeletonCard lines={3} label="Chargement des suppressions…" /></div>
        : visible.length === 0 ? (
          <EmptyState icon={<UserRoundX size={26} />} title={filter === 'open' ? 'Aucune suppression en cours' : 'Aucune suppression terminée'}
            description={filter === 'open'
              ? `Une suppression demandée par une personne ou programmée depuis sa fiche apparaît ici pendant les ${DELETION_GRACE_DAYS} jours de délai.`
              : 'Les suppressions faites ou annulées restent listées 30 jours.'} />
        ) : (
          <ul className="acct-rows lc-stagger" aria-label="Suppressions de comptes">
            {visible.map((deletion) => {
              const erased = deletion.status === 'done';
              const name = erased ? 'Compte supprimé' : deletion.userName ?? 'Compte';
              return (
                <li key={deletion.id}>
                  <div className={`acct-row is-static${deletion.status === 'failed' || deletion.status === 'waiting' ? ' is-overdue' : ''}`}>
                    {erased ? <span className="acct-erased-avatar" aria-hidden="true"><UserRoundX size={18} /></span> : <Avatar name={name} size={40} />}
                    <span className="acct-row-main">
                      <strong>{name}</strong>
                      <small>{requesterText(deletion, 'À sa demande', 'Par l’administration')}
                        {' · '}le {formatDate(deletion.requestedAt)}</small>
                      <span className="acct-row-tags">
                        {deletion.role && !erased && <RoleBadge role={deletion.role as AccountRole} />}
                        <Badge tone={deletionStatusLabels[deletion.status].tone}>{deletionStatusLabels[deletion.status].label}</Badge>
                      </span>
                      <span className={`acct-row-line${deletion.status === 'failed' || deletion.status === 'waiting' ? ' is-warning' : ''}`}>
                        {deletion.status === 'failed' ? <AlertTriangle size={14} aria-hidden="true" /> : deletion.status === 'waiting' ? <Hourglass size={14} aria-hidden="true" /> : <CalendarClock size={14} aria-hidden="true" />}
                        {deletionLine(deletion)}
                      </span>
                      {deletion.status === 'failed' && deletion.lastError && <small className="acct-error-text">{deletion.lastError}</small>}
                      {deletion.reason && !erased && <small className="acct-reason">Motif : {deletion.reason}</small>}
                    </span>
                    {!erased && deletion.status !== 'cancelled' && (
                      <span className="acct-row-actions">
                        {cancellableDeletion(deletion) && (
                          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setCancelling(deletion)}
                            aria-label={`Annuler la suppression du compte de ${name}`}><RotateCcw size={15} aria-hidden="true" /> Annuler</button>
                        )}
                        {hastenable(deletion) && (
                          <button type="button" className="btn btn-ghost btn-sm admin-danger-button" disabled={busy} onClick={() => setHastening(deletion)}
                            aria-label={`Supprimer définitivement maintenant le compte de ${name}`}><Trash2 size={15} aria-hidden="true" /> Supprimer maintenant</button>
                        )}
                        <button type="button" className="btn btn-soft btn-sm" onClick={() => onOpenUser(deletion.userId)}
                          aria-label={`Ouvrir la fiche de ${name}`}>Fiche <ChevronRight size={15} aria-hidden="true" /></button>
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      {hastening && (
        <HastenDialog token={token} userId={hastening.userId} name={hastening.userName ?? 'cette personne'}
          onClose={() => setHastening(null)} onDone={() => { setHastening(null); onReload(); }} />
      )}
      {cancelling && (
        <Dialog title="Annuler cette suppression ?" onClose={() => setCancelling(null)}>
          <div className="admin-confirm">
            <p>Le compte de <strong>{cancelling.userName ?? 'cette personne'}</strong> est conservé et retrouve son accès. {cancelling.requestedBy === 'self'
              ? 'La personne avait elle-même demandé cette suppression : prévenez-la.' : ''}</p>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setCancelling(null)}>Garder la suppression</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void cancel(cancelling)}>
                <RotateCcw size={17} aria-hidden="true" /> Annuler la suppression
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}

/** Section « Suppression du compte » de la fiche d'un utilisateur. */
export function DeletionSection({ token, user, deletion, self, learners, onChanged, locked }: {
  /** Raison pour laquelle l'appelant ne peut pas supprimer ce compte (droits, EVO-069), ou absent. */
  locked?: string | null;
  token: string;
  user: { id: string; displayName: string; role: AccountRole };
  deletion: AccountDeletion | null;
  self: boolean;
  /** Professeur : nombre d'élèves suivis, à confier avant l'exécution. */
  learners: number;
  onChanged: (deletion: AccountDeletion | null) => void;
}) {
  const toast = useToast();
  const [composing, setComposing] = useState(false);
  const [when, setWhen] = useState<DeletionWhen>('grace');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [hastening, setHastening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = deletion && (openDeletion(deletion) || deletion.status === 'processing') ? deletion : null;

  async function schedule() {
    setBusy(true);
    setError('');
    try {
      const created = await scheduleUserDeletion(token, user.id, { when, reason: reason.trim() });
      toast(when === 'now' ? `Suppression du compte de ${user.displayName} lancée.` : `Suppression du compte de ${user.displayName} programmée.`);
      setComposing(false);
      setReason('');
      notifyAttentionChanged();
      onChanged(created);
    } catch (failure) {
      setError(getError(failure));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setError('');
    try {
      await cancelUserDeletion(token, user.id);
      toast(`Suppression du compte de ${user.displayName} annulée.`);
      notifyAttentionChanged();
      onChanged(null);
    } catch (failure) {
      setError(getError(failure));
    } finally {
      setBusy(false);
    }
  }

  const description = current ? deletionLine(current)
    : 'Efface le compte et les données personnelles ; les chiffres d’usage sont gardés sans nom.';

  return (
    <>
      <SheetSection icon={<Trash2 size={18} />} title="Suppression du compte" tone="danger" description={description}>
        {self ? (
          <p className="admin-hint">Pour supprimer votre propre compte, passez par Mon profil › Connexion et sécurité.</p>
        ) : locked ? (
          <p className="admin-hint">{locked}</p>
        ) : current ? (
          <div className="acct-deletion-state">
            <span className="acct-row-tags">
              <Badge tone={deletionStatusLabels[current.status].tone}>{deletionStatusLabels[current.status].label}</Badge>
              <small>{requesterText(current, 'Demandée par la personne', 'Programmée par l’administration')} le {formatDate(current.requestedAt)}</small>
            </span>
            {current.status === 'waiting' && (
              <Callout tone="warning" title={current.learnersToReassign ? learnersText(current.learnersToReassign) : 'Élèves à confier'}>
                Confiez ses élèves à un autre professeur depuis leur fiche : la suppression s’exécutera au passage suivant.
              </Callout>
            )}
            {current.status === 'failed' && current.lastError && <Callout tone="warning" title="Dernière erreur">{current.lastError}</Callout>}
            {current.reason && <p className="acct-reason">Motif : {current.reason}</p>}
            <DeletionSteps deletion={current} />
            <div className="admin-confirm-actions">
              {cancellableDeletion(current) && (
                <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void cancel()}>
                  <RotateCcw size={17} aria-hidden="true" /> Annuler la suppression
                </button>
              )}
              {hastenable(current) && (
                <button type="button" className="btn btn-outline admin-danger-button" disabled={busy} onClick={() => setHastening(true)}>
                  <Trash2 size={17} aria-hidden="true" /> Supprimer définitivement maintenant
                </button>
              )}
            </div>
          </div>
        ) : !composing ? (
          <button type="button" className="btn btn-outline admin-danger-button" onClick={() => setComposing(true)}>
            <Trash2 size={17} aria-hidden="true" /> Supprimer le compte…
          </button>
        ) : (
          <form className="admin-form acct-deletion-form" onSubmit={(event) => { event.preventDefault(); if (reason.trim()) setConfirming(true); }}>
            <div className="admin-form-block">
              <span className="admin-field-label">Quand</span>
              <Segmented<DeletionWhen> label="Moment de la suppression" value={when} onChange={setWhen}
                options={[{ value: 'grace', label: `Dans ${DELETION_GRACE_DAYS} jours` }, { value: 'now', label: 'Immédiatement' }]} />
              <p className="admin-hint">{when === 'grace'
                ? `Le compte est bloqué tout de suite ; l’effacement a lieu le ${formatLongDate(new Date(Date.now() + DELETION_GRACE_DAYS * 86_400_000).toISOString())}, annulable d’ici là.`
                : 'Réservé à une demande écrite déjà vérifiée : l’effacement commence au prochain passage, sans délai.'}</p>
            </div>
            {user.role === 'teacher' && learners > 0 && (
              <Callout tone="warning" title={`${learners} élève${learners > 1 ? 's' : ''} suivi${learners > 1 ? 's' : ''}`}>
                L’exécution attendra que ses élèves soient confiés à un autre professeur.
              </Callout>
            )}
            <TextAreaField label="Motif interne" rows={3} required maxLength={SIGNUP_LIMITS.reasonMax} value={reason} showCount
              onChange={(event) => setReason(event.target.value)} placeholder="Demande reçue par écrit le…, compte inutilisé… (administration seulement)" />
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-ghost" onClick={() => { setComposing(false); setError(''); }}>Annuler</button>
              <button type="submit" className="btn btn-danger" disabled={busy || !reason.trim()}><Trash2 size={17} aria-hidden="true" /> Continuer</button>
            </div>
          </form>
        )}
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      </SheetSection>
      {hastening && (
        <HastenDialog token={token} userId={user.id} name={user.displayName} onClose={() => setHastening(false)}
          onDone={(next) => { setHastening(false); onChanged(next); }} />
      )}
      {confirming && (
        <Dialog title={when === 'now' ? 'Supprimer ce compte maintenant ?' : 'Programmer la suppression ?'} onClose={() => setConfirming(false)}>
          <div className="admin-confirm">
            <p>{when === 'now'
              ? <>Le compte de <strong>{user.displayName}</strong> et ses données personnelles seront effacés sans délai. Cette action est définitive.</>
              : <>Le compte de <strong>{user.displayName}</strong> est bloqué dès maintenant et sera effacé dans {DELETION_GRACE_DAYS} jours. La personne reçoit un courriel et peut demander l’annulation d’ici là.</>}</p>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>Annuler</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void schedule()}>
                <Trash2 size={17} aria-hidden="true" /> {when === 'now' ? 'Supprimer maintenant' : 'Programmer la suppression'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
