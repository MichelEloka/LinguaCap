/*
 * Demandes d'inscription (EVO-016, §7.2 étape 5) : onglet « Demandes d'inscription » de la page Utilisateurs. Liste par état
 * (à valider, adresse à confirmer, traitées), fiche de décision dans un panneau latéral : présentation, lien, versions des
 * textes acceptées ; « Valider » (élève : autonome ou rattaché à un professeur) ou « Refuser » (motif interne, message
 * facultatif). Un refus efface le compte aussitôt.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BadgeCheck, CalendarClock, Check, ExternalLink, FileCheck2, GraduationCap, Hourglass, MailPlus, MailQuestion, Quote, RefreshCw, UserCheck,
  UserPlus, UserX, X,
} from 'lucide-react';
import { Badge, Dialog, EmptyState } from '../../components/ui';
import { LanguageFlag } from '../../components/LanguagePicker';
import { Avatar, Callout, Drawer, Facts, SearchField, Segmented, SkeletonCard, Toolbar, useToast } from '../../design/kit';
import { SegmentedField, SelectField, TextAreaField } from '../../design/kit-form';
import { languageName } from '../../domain/languages';
import { requestApi } from '../../integration/api';
import {
  ACTIVATION_LINK_DAYS, approveSignup, daysSince, fetchSignup, invitedByLabel, rejectSignup, SIGNUP_LIMITS, type SignupRequest, type SignupStatus,
} from '../../integration/account';
import type { AdminUser } from '../pilot/AccountsPilot';
import { formatDate, formatRelative, getError, RoleBadge } from '../pilot/admin-common';
import { notifyAttentionChanged } from '../exchanges/attention';
import './account.css';
import { useLiveTick } from '../../integration/live';

type SignupFilter = 'awaiting' | 'email' | 'closed';
const filterOf = (status: SignupStatus): SignupFilter =>
  status === 'awaiting_approval' ? 'awaiting' : status === 'email_pending' ? 'email' : 'closed';
/** Demande en attente depuis plus de 14 jours : rappel en rouge (§7.8). */
export const OVERDUE_DAYS = 14;

const statusLabels: Record<SignupStatus, { label: string; tone: 'blue' | 'green' | 'amber' | 'neutral' | 'red' }> = {
  awaiting_approval: { label: 'À valider', tone: 'blue' },
  email_pending: { label: 'Adresse à confirmer', tone: 'amber' },
  approved: { label: 'Validée', tone: 'green' },
  rejected: { label: 'Refusée', tone: 'red' },
  expired: { label: 'Expirée', tone: 'neutral' },
  withdrawn: { label: 'Retirée', tone: 'neutral' },
};

const normalize = (value: string) => value.toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '');
const languagesOf = (signup: SignupRequest) => (signup.role === 'learner' ? (signup.languageId ? [signup.languageId] : []) : signup.languages);

function Languages({ ids }: { ids: string[] }) {
  if (!ids.length) return <span className="acct-muted">Langue non précisée</span>;
  return <span className="acct-flags">{ids.map((id) => <span key={id}><LanguageFlag languageId={id} />{languageName(id)}</span>)}</span>;
}

/** Compte déjà ouvert par l'accès immédiat (EVO-095) ; inscription par Google (EVO-097) ; compte invité (EVO-134). */
function OriginBadges({ signup }: { signup: SignupRequest }) {
  return (
    <>
      {signup.accessOpened && signup.status === 'awaiting_approval' && <Badge tone="blue">Compte déjà ouvert</Badge>}
      {signup.source === 'google' && <Badge tone="neutral">Google</Badge>}
      {signup.source === 'invitation' && <Badge tone="violet"><MailPlus size={13} aria-hidden="true" />Invitation</Badge>}
    </>
  );
}

/** Ce que la validation d'un compte invité ouvre (EVO-134), selon qui l'a invité. */
function invitedApprovalText(signup: SignupRequest): string {
  switch (signup.invitedBy?.kind) {
    case 'school': return signup.role === 'teacher'
      ? 'Le compte s’ouvre et le professeur devient membre de l’école qui l’a invité. L’école est prévenue.'
      : 'Le compte s’ouvre et l’élève entre dans l’école, avec le professeur qui l’a invité. L’école est prévenue.';
    case 'follower': return 'Le compte s’ouvre : le suiveur peut alors accepter de suivre l’élève. L’élève est prévenu.';
    case 'tester': return 'Le compte de test s’ouvre avec l’espace « Tests ». Le testeur qui l’a invité est prévenu.';
    default: return 'Le compte s’ouvre et l’élève est rattaché au professeur qui l’a invité. Le professeur est prévenu.';
  }
}

function VerifiedBadge({ signup }: { signup: SignupRequest }) {
  return signup.emailVerified
    ? <Badge tone="green"><BadgeCheck size={13} aria-hidden="true" />Adresse vérifiée</Badge>
    : <Badge tone="amber"><MailQuestion size={13} aria-hidden="true" />Adresse non confirmée</Badge>;
}

/** Domaine d'un lien professionnel, affiché à côté du lien (jamais un lien sans son domaine). */
function domainOf(link: string) {
  try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return link; }
}

export function SignupRequestsPanel({ token, signups, error, onReload }: {
  token: string; signups: SignupRequest[] | null; error: string; onReload: () => void;
}) {
  const [filter, setFilter] = useState<SignupFilter>('awaiting');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const counts = useMemo(() => {
    const result: Record<SignupFilter, number> = { awaiting: 0, email: 0, closed: 0 };
    for (const signup of signups ?? []) result[filterOf(signup.status)] += 1;
    return result;
  }, [signups]);
  const search = normalize(query.trim());
  const visible = (signups ?? [])
    .filter((signup) => filterOf(signup.status) === filter && (!search || normalize(`${signup.displayName} ${signup.email}`).includes(search)))
    .sort((a, b) => (filter === 'closed' ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt)));
  const current = signups?.find((signup) => signup.id === selected) ?? null;

  return (
    <section className="kit-card is-flush admin-panel lc-enter" aria-labelledby="acct-signups-title">
      <h2 id="acct-signups-title" className="sr-only">Demandes d’inscription</h2>
      <div className="admin-panel-head acct-signups-head">
        <Toolbar>
          <SearchField value={query} onChange={setQuery} label="Rechercher une demande" placeholder="Nom ou adresse e-mail" />
          <button className="icon-button admin-refresh lc-refresh" type="button" onClick={onReload} aria-label="Actualiser les demandes" title="Actualiser">
            <RefreshCw size={18} aria-hidden="true" />
          </button>
        </Toolbar>
        <Segmented<SignupFilter> label="État des demandes" value={filter} onChange={setFilter} options={[
          { value: 'awaiting', label: `À valider · ${counts.awaiting}` },
          { value: 'email', label: `Adresse à confirmer · ${counts.email}` },
          { value: 'closed', label: `Traitées · ${counts.closed}` },
        ]} />
      </div>
      {error ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{error}</Callout></div>
        : signups === null ? <div className="admin-panel-message"><SkeletonCard lines={4} label="Chargement des demandes…" /></div>
        : visible.length === 0 ? (
          <EmptyState icon={<UserPlus size={26} />}
            title={search ? 'Aucune demande pour cette recherche' : filter === 'awaiting' ? 'Aucune demande à valider' : filter === 'email' ? 'Aucune adresse en attente' : 'Aucune demande traitée'}
            description={filter === 'awaiting' ? 'Les demandes dont l’adresse est confirmée apparaîtront ici.' : filter === 'email'
              ? `Une demande attend ici que la personne ouvre le lien reçu (valable ${ACTIVATION_LINK_DAYS} jours).` : 'Les demandes validées, refusées, expirées ou retirées restent visibles 30 jours.'} />
        ) : (
          <ul className="acct-rows lc-stagger" aria-label="Demandes d’inscription">
            {visible.map((signup) => {
              const waited = daysSince(signup.emailVerifiedAt ?? signup.createdAt);
              const overdue = signup.status === 'awaiting_approval' && waited > OVERDUE_DAYS;
              return (
                <li key={signup.id}>
                  <button type="button" className={`acct-row${overdue ? ' is-overdue' : ''}`} onClick={() => setSelected(signup.id)}
                    aria-label={`Examiner la demande de ${signup.displayName}`}>
                    <Avatar name={signup.displayName} size={40} />
                    <span className="acct-row-main">
                      <strong>{signup.displayName}</strong>
                      <small>{signup.email}</small>
                      {signup.invitedBy && <small className="acct-invited-by">{invitedByLabel(signup.invitedBy)}</small>}
                      <span className="acct-row-tags">
                        <RoleBadge role={signup.role} />
                        <Languages ids={languagesOf(signup)} />
                        <OriginBadges signup={signup} />
                      </span>
                    </span>
                    <span className="acct-row-side">
                      {signup.status === 'awaiting_approval' || signup.status === 'email_pending'
                        ? <VerifiedBadge signup={signup} /> : <Badge tone={statusLabels[signup.status].tone}>{statusLabels[signup.status].label}</Badge>}
                      <small className={overdue ? 'is-overdue' : undefined}>
                        {overdue ? <><Hourglass size={13} aria-hidden="true" />En attente depuis {waited} jours</> : `Demande ${formatRelative(signup.createdAt)}`}
                      </small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      {signups && signups.length > 0 && (
        <p className="admin-panel-foot">{visible.length} demande{visible.length > 1 ? 's' : ''} affichée{visible.length > 1 ? 's' : ''} sur {signups.length}</p>
      )}
      {current && <SignupSheet token={token} signup={current} onClose={() => setSelected(null)} onDecided={() => { setSelected(null); onReload(); }} />}
    </section>
  );
}

type Mode = 'review' | 'reject';

/** Fiche d'une demande : détails, validation (rattachement d'un élève), refus (motif interne et message). */
function SignupSheet({ token, signup: initial, onClose, onDecided }: {
  token: string; signup: SignupRequest; onClose: () => void; onDecided: () => void;
}) {
  const toast = useToast();
  const [signup, setSignup] = useState(initial);
  const [teachers, setTeachers] = useState<AdminUser[]>([]);
  const [attachment, setAttachment] = useState<'autonomous' | 'teacher'>('autonomous');
  const [teacherId, setTeacherId] = useState('');
  const [note, setNote] = useState('');
  const [mode, setMode] = useState<Mode>('review');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = signup.status === 'awaiting_approval' || signup.status === 'email_pending';
  const invited = signup.source === 'invitation';
  // Compte invité (EVO-134) : son professeur est celui de son invitation, rien à choisir à la validation.
  const learner = signup.role === 'learner';
  const attachable = learner && !invited;

  // Détail relu (présentation complète, décision) ; la ligne de la liste suffit en attendant. EVO-080 : décision prise
  // par un autre administrateur, adresse confirmée : relu en direct.
  const live = useLiveTick(['signups'], { minGapMs: 2000 });
  useEffect(() => {
    let active = true;
    fetchSignup(token, signup.id).then((value) => { if (active) setSignup(value); }, () => undefined);
    return () => { active = false; };
  }, [token, signup.id, live]);

  // Professeurs actifs qui enseignent la langue de l'élève (sinon tous les professeurs actifs).
  useEffect(() => {
    if (!attachable || !open) return;
    let active = true;
    requestApi<AdminUser[]>('/admin/users', token).then((users) => {
      if (active) setTeachers(users.filter((user) => user.role === 'teacher' && user.status === 'active'));
    }, () => undefined);
    return () => { active = false; };
  }, [token, attachable, open]);

  async function approve(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    if (attachable && attachment === 'teacher' && !teacherId) { setError('Choisissez le professeur référent de l’élève.'); return; }
    setBusy(true);
    setError('');
    try {
      await approveSignup(token, signup.id, { teacherId: attachable && attachment === 'teacher' ? teacherId : null, ...(note.trim() ? { note: note.trim() } : {}) });
      toast(invited ? `Compte de ${signup.displayName} validé : il est ouvert.` : `Inscription de ${signup.displayName} validée : le compte est ouvert.`);
      notifyAttentionChanged();
      onDecided();
    } catch (failure) {
      setError(getError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await rejectSignup(token, signup.id, { note: reason.trim(), ...(message.trim() ? { message: message.trim() } : {}) });
      toast(`Demande de ${signup.displayName} refusée.`);
      notifyAttentionChanged();
      onDecided();
    } catch (failure) {
      setError(getError(failure));
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  const waited = daysSince(signup.emailVerifiedAt ?? signup.createdAt);
  const footer = !open ? <button type="button" className="btn btn-outline" onClick={onClose}>Fermer</button>
    : mode === 'reject' ? (
      <>
        <button type="button" className="btn btn-ghost" onClick={() => { setMode('review'); setError(''); }}>Retour</button>
        <button type="button" className="btn btn-danger" disabled={busy || !reason.trim()} onClick={() => setConfirming(true)}>
          <UserX size={17} aria-hidden="true" /> Refuser la demande
        </button>
      </>
    ) : (
      <>
        <button type="button" className="btn btn-outline admin-danger-button" disabled={busy} onClick={() => { setMode('reject'); setError(''); }}>
          <X size={17} aria-hidden="true" /> Refuser
        </button>
        <button type="submit" form="acct-approve-form" className="btn btn-primary" disabled={busy || signup.status !== 'awaiting_approval'}>
          <UserCheck size={17} aria-hidden="true" /> {busy ? 'Validation…' : invited ? 'Valider le compte' : 'Valider l’inscription'}
        </button>
      </>
    );

  return (
    <>
      <Drawer title={`Demande de ${signup.displayName}`} onClose={onClose} footer={footer}
        description={invited
          ? (signup.role === 'follower' ? 'Compte invité d’un suiveur' : learner ? 'Compte invité d’un élève' : 'Compte invité d’un professeur')
          : learner ? 'Inscription d’un élève' : 'Inscription d’un professeur'}>
        <div className="admin-sheet acct-sheet">
          <div className="admin-identity">
            <Avatar name={signup.displayName} size={56} />
            <div>
              <strong>{signup.displayName}</strong>
              <small>{signup.email}</small>
              <span className="admin-identity-badges"><RoleBadge role={signup.role} /><Badge tone={statusLabels[signup.status].tone}>{statusLabels[signup.status].label}</Badge><OriginBadges signup={signup} /></span>
            </div>
          </div>
          {signup.status === 'awaiting_approval' && signup.accessOpened && (
            <Callout tone="info" title="Compte déjà ouvert par l’accès immédiat">
              La personne utilise déjà LinguaKlar ; un bandeau lui dit que son compte attend votre validation. Validez pour clore
              l’examen (elle reçoit l’avis « Votre compte est validé »), ou refusez : son compte est alors supprimé, avec ce
              qu’elle y a fait.
            </Callout>
          )}
          {invited && signup.invitedBy && (
            <Callout tone="info" title={invitedByLabel(signup.invitedBy)}>
              {signup.invitedBy.kind === 'follower' && signup.invitedBy.learnerName
                ? `Suiveur invité pour suivre ${signup.invitedBy.learnerName}. `
                : ''}La personne a ouvert le lien de son invitation et choisi son mot de passe ; son compte attend votre
              décision avant d’accéder à LinguaKlar.
            </Callout>
          )}
          {signup.status === 'awaiting_approval' && !signup.accessOpened && waited > OVERDUE_DAYS && (
            <Callout tone="warning" title={`En attente depuis ${waited} jours`}>La personne attend une réponse : validez ou refusez sa demande.</Callout>
          )}
          {signup.status === 'email_pending' && (
            <Callout tone="info" title="Adresse pas encore confirmée">
              La personne n’a pas encore ouvert le lien reçu par e-mail. Sans confirmation, la demande expire {ACTIVATION_LINK_DAYS} jours après l’envoi.
              Vous pourrez la valider une fois l’adresse confirmée.
            </Callout>
          )}
          <Facts items={[
            { label: 'Demande envoyée', value: formatDate(signup.createdAt, true) },
            { label: 'Adresse', value: signup.emailVerified ? <span className="acct-ok"><BadgeCheck size={14} aria-hidden="true" />{signup.source === 'google' ? 'Vérifiée par Google' : invited ? 'Vérifiée par le lien d’invitation' : signup.emailVerifiedAt ? `Confirmée le ${formatDate(signup.emailVerifiedAt)}` : 'Confirmée'}</span> : 'Pas encore confirmée' },
            ...(invited ? [] : [{ label: 'Âge', value: `${SIGNUP_LIMITS.minimumAge} ans ou plus (déclaré)` }]),
          ]} />
          {/* EVO-149 : le professeur ne donne plus qu'un lien facultatif à l'inscription ; langues et présentation se
              choisissent en construisant le profil (fiche du compte, « Réponses d'accueil du professeur »). Une ancienne
              demande garde les siennes, affichées ici. */}
          {signup.role === 'teacher' && !invited && (
            <section className="admin-sheet-section">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><ExternalLink size={18} /></span>
                <div><h3>Lien professionnel</h3><p>Donné par la personne pour aider à vérifier son profil.</p></div>
              </header>
              {signup.link ? (
                <a className="acct-link" href={signup.link} target="_blank" rel="noopener noreferrer">
                  <ExternalLink size={16} aria-hidden="true" /><span><strong>Lien professionnel</strong><small>{domainOf(signup.link)}</small></span>
                </a>
              ) : <p className="acct-muted">Aucun lien donné.</p>}
            </section>
          )}
          {signup.role !== 'follower' && languagesOf(signup).length > 0 && (
            <section className="admin-sheet-section">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><GraduationCap size={18} /></span>
                <div><h3>{learner ? 'Langue apprise' : 'Langues enseignées'}</h3>{!invited && <p>Indiquée avec la demande.</p>}</div>
              </header>
              <Languages ids={languagesOf(signup)} />
            </section>
          )}
          {!learner && !invited && signup.motivation && (
            <section className="admin-sheet-section">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><Quote size={18} /></span>
                <div><h3>Présentation</h3><p>Écrite par la personne pour accompagner sa demande.</p></div>
              </header>
              <p className="acct-quote">{signup.motivation}</p>
            </section>
          )}
          {signup.role !== 'follower' && !invited && languagesOf(signup).length === 0 && (
            <p className="acct-hint acct-later-note">
              {learner
                ? 'La langue se choisit à l’accueil de l’élève, une fois son compte ouvert.'
                : 'Les langues enseignées et la présentation se lisent dans la fiche du compte (« Réponses d’accueil du professeur »), une fois son questionnaire rempli.'}
            </p>
          )}
          {invited ? (
            <section className="admin-sheet-section">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><FileCheck2 size={18} /></span>
                <div><h3>Textes à accepter</h3><p>À la première connexion, une fois le compte validé.</p></div>
              </header>
            </section>
          ) : (
            <section className="admin-sheet-section">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><FileCheck2 size={18} /></span>
                <div><h3>Textes acceptés</h3><p>{signup.acceptedAt ? `Le ${formatDate(signup.acceptedAt, true)}` : 'À l’envoi de la demande'}</p></div>
              </header>
              <ul className="acct-checks">
                <li><Check size={15} aria-hidden="true" />Conditions d’utilisation <span>version {signup.termsVersion || '—'}</span></li>
                <li><Check size={15} aria-hidden="true" />Politique de confidentialité <span>version {signup.privacyVersion || '—'}</span></li>
              </ul>
            </section>
          )}
          {!open && (
            <section className="admin-sheet-section">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><CalendarClock size={18} /></span>
                <div><h3>Décision</h3><p>{statusLabels[signup.status].label}{signup.decidedAt ? ` le ${formatDate(signup.decidedAt, true)}` : ''}{signup.decidedByName ? ` par ${signup.decidedByName}` : ''}</p></div>
              </header>
              {signup.decisionNote && <p className="acct-quote">{signup.decisionNote}</p>}
            </section>
          )}
          {open && mode === 'review' && (
            <form id="acct-approve-form" className="admin-sheet-section acct-decision" onSubmit={approve}>
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><UserCheck size={18} /></span>
                <div><h3>{invited ? 'Valider le compte' : 'Valider l’inscription'}</h3><p>{signup.accessOpened
                  ? 'Le compte est déjà ouvert : la validation clôt l’examen et retire son bandeau « compte à valider » ; la personne en est avertie.'
                  : invited ? invitedApprovalText(signup)
                  : learner
                    ? 'Le compte s’ouvre et l’accueil de l’élève commence à sa prochaine connexion.'
                    : 'Le compte s’ouvre et l’accueil du professeur commence : il y choisit ses langues et écrit sa présentation. Aucune permission Catalogue ni Correction n’est donnée.'}</p></div>
              </header>
              {attachable && (
                <div className="admin-form-block">
                  <SegmentedField label="Suivi de l’élève" value={attachment} onChange={setAttachment}
                    options={[{ value: 'autonomous', label: 'Élève autonome' }, { value: 'teacher', label: 'Avec un professeur' }]} />
                  {attachment === 'teacher' && (
                    <SelectField label="Professeur référent" value={teacherId} onChange={(event) => setTeacherId(event.target.value)} required
                      placeholder="Choisir un professeur" options={teachers.map((teacher) => ({ value: teacher.id, label: teacher.displayName }))} />
                  )}
                </div>
              )}
              <TextAreaField label="Note interne" optional rows={2} maxLength={SIGNUP_LIMITS.reasonMax} value={note} showCount
                onChange={(event) => setNote(event.target.value)} placeholder="Visible de l’administration seulement" />
            </form>
          )}
          {open && mode === 'reject' && (
            <div className="admin-sheet-section is-danger acct-decision">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><UserX size={18} /></span>
                <div><h3>Refuser la demande</h3><p>{signup.accessOpened
                  ? 'La demande est close et le compte, déjà ouvert, est supprimé tout de suite avec ce que la personne y a fait. Elle reçoit un courriel de refus.'
                  : invited ? 'La demande est close, le compte effacé tout de suite et les liens de l’invitation retirés. La personne reçoit un courriel de refus ; celle qui l’a invitée est prévenue.'
                  : 'La demande est close et le compte effacé tout de suite. La personne reçoit un courriel de refus.'}</p></div>
              </header>
              <TextAreaField label="Motif interne" rows={3} required maxLength={SIGNUP_LIMITS.reasonMax} value={reason} showCount
                onChange={(event) => setReason(event.target.value)} placeholder="Pourquoi la demande est refusée (administration seulement)" />
              <TextAreaField label="Message à la personne" optional rows={3} maxLength={SIGNUP_LIMITS.messageMax} value={message} showCount
                onChange={(event) => setMessage(event.target.value)} placeholder="Ajouté au courriel de refus" />
            </div>
          )}
          {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        </div>
      </Drawer>
      {confirming && (
        <Dialog title="Refuser cette demande ?" onClose={() => setConfirming(false)}>
          <div className="admin-confirm">
            <p>La demande de <strong>{signup.displayName}</strong> sera close et son compte effacé. {invited
              ? 'Une nouvelle invitation restera possible.' : 'La personne pourra refaire une demande plus tard.'}</p>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>Annuler</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void reject()}><UserX size={17} aria-hidden="true" /> Refuser</button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
