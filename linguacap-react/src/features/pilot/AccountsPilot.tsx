import { useCallback, useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import { hasRight, type AdminRank, type AdminRight } from '../../integration/admin-rights';
import { useSearchParams } from 'react-router-dom';
import { Ban, ChevronRight, Clock3, FileBadge, FlaskConical, Hourglass, IdCard, Languages, MailCheck, RefreshCw, Send, TimerOff, UserPlus, UserRound, UserRoundX, UsersRound, X } from 'lucide-react';
import { Badge, Dialog, EmptyState } from '../../components/ui';
import { Avatar, Callout, Chip, Drawer, SearchField, Segmented, SkeletonCard, TabPanel, Tabs, Toolbar, useToast } from '../../design/kit';
import { fetchDeletions, fetchSignups, openDeletion, type AccountDeletion, type SignupRequest } from '../../integration/account';
import { SignupRequestsPanel } from '../account/SignupRequests';
import { SignupSettingsCard } from '../account/SignupSettings';
import { DeletionsPanel } from '../account/DeletionsPanel';
import { IdentityChecksPanel, MinorsPanel } from '../minors/AdminMinorsPanels';
import { fetchAdminIdentityChecks, fetchAdminMinors } from '../../integration/identity-checks';
import { fetchAdminCertificates, fetchAdminTeacherApplications } from '../../integration/language-certificates';
import { AdminCertificatesPanel } from '../certificates/AdminCertificatesPanel';
import { TeacherApplicationsPanel } from '../certificates/TeacherApplicationsPanel';
import { requestApi, type AccountRole, type Permission, type Profile } from '../../integration/api';
import { useLiveSignal } from '../../integration/live';
import { LanguagePicker } from '../../components/LanguagePicker';
import { availableLanguages, languageName, languages as allLanguages } from '../../domain/languages';
import { formatDate, formatRelative, getError, RoleBadge, StateBadge, TestingBadges } from './admin-common';
import { UserSheet } from './admin-user-sheet';
import { TesterInviteNote } from '../testing/tester-context';
import { ParentalConsentCheck } from '../../components/ParentalConsent';
import './admin.css';
import '../follower/follower.css';
import { OnlineBadge } from '../presence/OnlineBadge';

type InvitationStatus = 'pending' | 'accepted' | 'awaiting_approval' | 'expired' | 'cancelled';

export interface Invitation {
  id: string;
  email: string;
  displayName: string;
  role: AccountRole;
  teacherId: string | null;
  teacherName: string | null;
  invitedByName: string | null;
  status: InvitationStatus;
  sendCount: number;
  createdAt: string;
  lastSentAt: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  /** Langue apprise par l'élève invité (absente d'une passerelle antérieure aux parcours). */
  languageId?: string | null;
  /** Invitation d'un testeur (EVO-058, contrat 1.17.0) : le compte activé sera un compte de test, testeur lui aussi. */
  testAccount?: boolean;
}

export interface AdminUser {
  id: string;
  displayName: string;
  /** Rang d'un administrateur et droits effectifs (EVO-069, contrat 1.21.0). */
  adminRank?: AdminRank | null;
  rights?: AdminRight[];
  /** Désactivé par la personne elle-même (contrat 1.22.0, EVO-071). */
  selfDeactivated?: boolean;
  email: string | null;
  role: AccountRole;
  /** `pending` : inscription publique à valider ; `erased` : compte supprimé (absents de la liste sauf filtre explicite). */
  status: 'active' | 'disabled' | 'pending' | 'erased';
  permissions: Permission[];
  teacherId: string | null;
  teacherName: string | null;
  reviewerId: string | null;
  reviewerName: string | null;
  invitedAt: string | null;
  activatedAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  /** Langue apprise par un élève (null pour l'équipe ou un élève autonome qui ne l'a pas choisie). */
  languageId?: string | null;
  /** Recette (EVO-058, contrat 1.17.0) : testeur depuis `testerSince` ; compte de test masqué et exclu des indicateurs. */
  tester?: boolean;
  testAccount?: boolean;
  testerSince?: string | null;
  /** Publicités (EVO-085, contrat 1.29.0) : réglage du compte, activé par défaut ; sans effet sur le supra et le chef. */
  adsEnabled?: boolean;
  /** Téléphone vérifié (EVO-096, contrat 1.33.0) : lu par l'administration seule ; null sans numéro vérifié. */
  phone?: string | null;
  phoneVerified?: boolean;
}

const permissionNames: Record<Permission, string> = { catalogue: 'Catalogue', correction: 'Correction' };
/** États d'une invitation : pastilles neutres (contour pour les invitations closes) ; l'ocre seulement pour une invitation expirée. */
const invitationStatus: Record<InvitationStatus, { label: string; filter: string; tone: 'neutral' | 'violet' | 'amber'; icon: typeof Clock3 }> = {
  pending: { label: 'En attente', filter: 'En attente', tone: 'neutral', icon: Clock3 },
  accepted: { label: 'Acceptée', filter: 'Acceptées', tone: 'violet', icon: MailCheck },
  // EVO-134 : lien ouvert, le compte attend la validation de l'administration (référent et école en attente).
  awaiting_approval: { label: 'À valider par l’équipe', filter: 'À valider', tone: 'neutral', icon: Hourglass },
  expired: { label: 'Expirée', filter: 'Expirées', tone: 'amber', icon: TimerOff },
  cancelled: { label: 'Annulée', filter: 'Annulées', tone: 'violet', icon: Ban },
};

const normalize = (value: string) => value.toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '');

function useAdminUsers(token: string, enabled: boolean, refresh = 0) {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setError('');
    requestApi<AdminUser[]>('/admin/users', token).then(
      (data) => { if (active) setUsers(data); },
      (requestError: unknown) => { if (active) setError(getError(requestError)); },
    );
    return () => { active = false; };
  }, [token, enabled, refresh]);
  return { users, error };
}

/** Rôles invitables par ce formulaire : un suiveur s'invite depuis la fiche de son élève (EVO-022), jamais ici. */
type InviteRole = Exclude<AccountRole, 'admin' | 'follower'>;
const inviteRoles: { value: InviteRole; label: string }[] = [
  { value: 'learner', label: 'Élève' }, { value: 'teacher', label: 'Professeur' }, { value: 'staff', label: 'Équipe' },
];
const inviteRoleHints: Record<InviteRole, string> = {
  learner: 'Suit un parcours, avec un professeur référent ou en autonomie.',
  teacher: 'Suit ses élèves, définit leurs parcours et corrige leurs productions.',
  staff: 'Prépare le catalogue ou corrige ; les permissions se règlent ensuite dans sa fiche.',
};

/** Langues proposées à l'invitation : langues ouvertes, limitées à celles du professeur quand il les a indiquées. */
function invitationLanguages(teacherLanguages?: readonly string[]) {
  const open = availableLanguages.map((language) => language.id);
  const taught = (teacherLanguages ?? []).filter((id) => open.includes(id));
  return taught.length ? taught : open;
}

export function InviteDialog({ profile, token, teacherLanguages, onClose, onDone }: {
  profile: Profile;
  token: string;
  /** Langues enseignées par le professeur qui invite (profil professeur). */
  teacherLanguages?: readonly string[];
  onClose: () => void;
  onDone: (invitation: Invitation) => void;
}) {
  const admin = profile.role === 'admin';
  const { users } = useAdminUsers(token, admin);
  const teachers = (users ?? []).filter((user) => user.role === 'teacher' && user.status === 'active');
  const [role, setRole] = useState<InviteRole>('learner');
  // Âge de l'élève invité (EVO-089) : question obligatoire ; moins de 15 ans, l'auteur confirme l'accord d'un parent.
  const [age, setAge] = useState<'under15' | 'over15' | null>(null);
  const [parentalConsent, setParentalConsent] = useState(false);
  const under15 = age === 'under15';
  // Administration testeuse : compte de test par défaut, décochable (un vrai compte invité par un testeur).
  const [testAccount, setTestAccount] = useState(true);
  const tester = profile.tester === true;
  // École du professeur (EVO-098) : l'élève invité y entre à l'activation de son compte, le professeur restant son référent.
  const school = !admin && profile.role === 'teacher' && profile.school?.status === 'active' ? profile.school : null;
  const [addToSchool, setAddToSchool] = useState(true);
  const selectable = invitationLanguages(admin ? undefined : teacherLanguages);
  const [languageId, setLanguageId] = useState<string | null>(selectable[0] ?? null);
  const learnerInvite = !admin || role === 'learner';
  // Les langues ouvertes, celles du professeur, puis quelques langues à venir pour situer l'offre.
  const shownLanguages = allLanguages.filter((language) => selectable.includes(language.id) || language.status === 'available');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const teacherId = String(form.get('teacherId') ?? '');
    setBusy(true);
    setError('');
    try {
      onDone(await requestApi<Invitation>('/invitations', token, {
        method: 'POST',
        body: {
          email: String(form.get('email') ?? '').trim().toLowerCase(),
          displayName: String(form.get('displayName') ?? '').trim(),
          role: admin ? role : 'learner',
          teacherId: admin && role === 'learner' && teacherId ? teacherId : null,
          // La langue ne concerne que les invitations d'élèves (le serveur refuse les autres).
          ...(learnerInvite && languageId ? { languageId } : {}),
          // Élève de moins de 15 ans (1.16.0) : un suiveur invité ensuite par le référent ou l'administration est rattaché sans son accord ;
          // l'accord d'un parent est confirmé par l'auteur (1.30.0).
          ...(learnerInvite && under15 ? { under15: true, parentalConsent } : {}),
          // Recette (1.17.0) : seule l'administration testeuse choisit ; les autres invitations d'un testeur sont des comptes de test.
          ...(admin && tester ? { testAccount } : {}),
          ...(school && addToSchool ? { schoolId: school.id } : {}),
        },
      }));
    } catch (requestError) {
      setError(getError(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={admin ? 'Inviter un utilisateur' : 'Inviter un élève'} onClose={onClose}
      description="La personne reçoit un lien d’activation par e-mail."
      footer={<>
        <button className="btn btn-outline" type="button" onClick={onClose}>Fermer</button>
        <button className="btn btn-primary" type="submit" form="admin-invite-form" disabled={busy}>
          <Send size={17} aria-hidden="true" /> {busy ? 'Envoi en cours…' : 'Envoyer l’invitation'}
        </button>
      </>}>
      <form id="admin-invite-form" className="admin-form" onSubmit={submit}>
        {admin && (
          <div className="admin-form-block">
            <span className="admin-field-label">Rôle</span>
            <Segmented label="Rôle" options={inviteRoles} value={role} onChange={setRole} />
            <p className="admin-hint">{inviteRoleHints[role]}</p>
          </div>
        )}
        <label>Nom complet<input name="displayName" autoComplete="name" required maxLength={140} placeholder="Prénom Nom" /></label>
        <label>Adresse e-mail<input name="email" type="email" autoComplete="email" required maxLength={254} placeholder="prenom.nom@exemple.fr" /></label>
        {admin && role === 'learner' && (
          <label>Professeur référent
            <select name="teacherId" defaultValue="">
              <option value="">Aucun : élève autonome</option>
              {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.displayName}</option>)}
            </select>
          </label>
        )}
        {learnerInvite && (
          <div className="admin-form-block">
            <LanguagePicker label="Langue apprise" languages={shownLanguages} selectable={selectable} value={languageId}
              onChange={setLanguageId} className="staff-invite-languages"
              description={admin ? 'L’élève commencera son parcours dans cette langue.' : 'Parmi les langues que vous enseignez. Les autres langues ouvriront bientôt.'} />
          </div>
        )}
        {learnerInvite && (
          <fieldset className="fl-age">
            <legend>L’élève a-t-il moins de 15 ans ?</legend>
            <div className="fl-age-options">
              <label><input type="radio" name="age" value="over15" required checked={age === 'over15'} onChange={() => setAge('over15')} /> Non, 15 ans ou plus</label>
              <label><input type="radio" name="age" value="under15" required checked={under15} onChange={() => setAge('under15')} /> Oui, moins de 15 ans</label>
            </div>
            {under15 && (
              <>
                <p className="admin-hint">Un parent ou un tuteur que vous inviterez ensuite le suivra sans attendre l’accord de l’élève.</p>
                <ParentalConsentCheck checked={parentalConsent} onChange={setParentalConsent} />
              </>
            )}
          </fieldset>
        )}
        {tester && admin && (
          <label className="fl-under15 is-compact">
            <span className="fl-under15-text">
              <strong>Compte de test</strong>
              <small>Masqué des vrais comptes et exclu des indicateurs ; la personne sera testeuse elle aussi.</small>
            </span>
            <input type="checkbox" className="fl-switch" checked={testAccount} onChange={(event) => setTestAccount(event.target.checked)} />
          </label>
        )}
        {school && (
          <label className="fl-under15 is-compact">
            <span className="fl-under15-text">
              <strong>Ajouter à mon école</strong>
              <small>{`L’élève entrera dans ${school.name} à l’activation de son compte ; vous restez son professeur référent.`}</small>
            </span>
            <input type="checkbox" className="fl-switch" checked={addToSchool} onChange={(event) => setAddToSchool(event.target.checked)} />
          </label>
        )}
        {tester && !admin && <TesterInviteNote />}
        <Callout tone="info" title="Valable sept jours">Inviter de nouveau la même adresse renvoie l’invitation existante.</Callout>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      </form>
    </Drawer>
  );
}

/** `learnersOnly` : vue d'un professeur, qui n'invite que des élèves (la colonne Rôle n'apporte rien). */
export function InvitationsPanel({ token, refresh, learnersOnly = false }: { token: string; refresh: number; learnersOnly?: boolean }) {
  const toast = useToast();
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // Invitation acceptée, annulée ou expirée (EVO-065).
  useLiveSignal(['accounts'], () => setReload((count) => count + 1));
  const [status, setStatus] = useState<InvitationStatus | null>(null);
  const [query, setQuery] = useState('');
  const [cancelling, setCancelling] = useState<Invitation | null>(null);

  useEffect(() => {
    let active = true;
    setLoadError('');
    requestApi<Invitation[]>('/invitations', token).then(
      (data) => { if (active) setInvitations(data); },
      (error: unknown) => { if (active) setLoadError(getError(error)); },
    );
    return () => { active = false; };
  }, [token, refresh, reload]);

  async function act(invitation: Invitation, action: 'resend' | 'cancel') {
    setBusy(invitation.id);
    setActionError('');
    try {
      const id = encodeURIComponent(invitation.id);
      const updated = action === 'resend'
        ? await requestApi<Invitation>(`/invitations/${id}/resend`, token, { method: 'POST' })
        : await requestApi<Invitation>(`/invitations/${id}/cancel`, token, { method: 'POST' });
      setInvitations((current) => current?.map((item) => item.id === updated.id ? updated : item) ?? [updated]);
      toast(action === 'resend' ? `Invitation renvoyée à ${updated.email}.` : `Invitation de ${updated.email} annulée.`);
    } catch (error) {
      setActionError(getError(error));
    } finally {
      setBusy(null);
    }
  }

  const counts = useMemo(() => {
    const result: Record<InvitationStatus, number> = { pending: 0, accepted: 0, awaiting_approval: 0, expired: 0, cancelled: 0 };
    for (const invitation of invitations ?? []) result[invitation.status] += 1;
    return result;
  }, [invitations]);
  const search = normalize(query.trim());
  const visible = (invitations ?? []).filter((invitation) => (!status || invitation.status === status)
    && (!search || normalize(`${invitation.displayName} ${invitation.email}`).includes(search)));

  return (
    <section className="kit-card is-flush admin-panel lc-enter" aria-label="Invitations envoyées">
      <div className="admin-panel-head">
        <Toolbar>
          <SearchField value={query} onChange={setQuery} label="Rechercher une invitation" placeholder="Nom ou adresse e-mail" />
          <button className="icon-button admin-refresh lc-refresh" type="button" onClick={() => setReload((count) => count + 1)} aria-label="Actualiser les invitations" title="Actualiser">
            <RefreshCw size={18} aria-hidden="true" />
          </button>
        </Toolbar>
        <div className="admin-filter-row">
          <div className="admin-chips" role="group" aria-label="Filtrer par état">
            <Chip selected={status === null} onClick={() => setStatus(null)}>Toutes <span className="admin-chip-count">{invitations?.length ?? 0}</span></Chip>
            {(Object.keys(invitationStatus) as InvitationStatus[]).map((key) => (
              <Chip key={key} selected={status === key} onClick={() => setStatus(status === key ? null : key)}>
                {invitationStatus[key].filter} <span className="admin-chip-count">{counts[key]}</span>
              </Chip>
            ))}
          </div>
        </div>
      </div>
      {actionError && <div className="admin-panel-message" role="alert"><Callout tone="warning">{actionError}</Callout></div>}
      {loadError ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{loadError}</Callout></div>
        : invitations === null ? <div className="admin-panel-message"><SkeletonCard lines={4} label="Chargement des invitations…" /></div>
        : invitations.length === 0 ? <EmptyState icon={<Send size={26} />} title="Aucune invitation" description="Les invitations envoyées apparaîtront ici, avec leur état." />
        : visible.length === 0 ? <EmptyState icon={<Send size={26} />} title="Aucune invitation pour ce filtre" description="Modifiez la recherche ou choisissez un autre état."
          action={<button type="button" className="btn btn-soft btn-sm" onClick={() => { setStatus(null); setQuery(''); }}>Tout afficher</button>} />
        : (
          <div className="admin-table-wrap">
            <table className="admin-table admin-invitations-table">
              <thead><tr>
                <th scope="col">Personne</th>{!learnersOnly && <th scope="col">Rôle</th>}<th scope="col">État</th>
                <th scope="col">Dernier envoi</th><th scope="col"><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody className="lc-stagger">
                {visible.map((invitation) => {
                  const state = invitationStatus[invitation.status];
                  const StateIcon = state.icon;
                  const open = invitation.status === 'pending' || invitation.status === 'expired';
                  return (
                    <tr key={invitation.id} className={open ? undefined : 'is-closed'}>
                      <th scope="row" className="admin-cell-person">
                        <span className="admin-person">
                          <Avatar name={invitation.displayName} size={36} />
                          <span><strong>{invitation.displayName}</strong><small>{invitation.email}</small>
                            {invitation.role === 'learner' && invitation.languageId && <span className="staff-language"><Languages size={12} aria-hidden="true" />{languageName(invitation.languageId)}</span>}
                            {invitation.testAccount && <TestingBadges testAccount />}</span>
                        </span>
                      </th>
                      {!learnersOnly && <td className="admin-cell-role">
                        <span className="admin-cell-stack">
                          <RoleBadge role={invitation.role} />
                          {invitation.role === 'learner' && <small>{invitation.teacherName ? `Avec ${invitation.teacherName}` : 'Autonome'}</small>}
                        </span>
                      </td>}
                      <td className="admin-cell-state">
                        <span className="admin-cell-stack">
                          <Badge tone={state.tone}><StateIcon size={13} aria-hidden="true" />{state.label}</Badge>
                          {invitation.status === 'pending' && invitation.sendCount === 0 && <small className="is-warning">Envoi à relancer</small>}
                          {invitation.status === 'pending' && <small>Expire le {formatDate(invitation.expiresAt)}</small>}
                          {invitation.status === 'expired' && <small>Depuis le {formatDate(invitation.expiresAt)}</small>}
                          {invitation.status === 'accepted' && <small>Le {formatDate(invitation.acceptedAt)}</small>}
                        </span>
                      </td>
                      <td className="admin-cell-sent">
                        <span className="admin-cell-stack">
                          <span>{invitation.lastSentAt ? formatRelative(invitation.lastSentAt) : 'Pas encore envoyée'}</span>
                          <small>{invitation.sendCount > 1 ? `${invitation.sendCount} envois` : invitation.invitedByName ? `Par ${invitation.invitedByName}` : ''}</small>
                        </span>
                      </td>
                      <td className="admin-cell-actions">
                        {open && (
                          <span className="admin-actions">
                            <button type="button" className="btn btn-soft btn-sm" disabled={busy !== null} onClick={() => void act(invitation, 'resend')}
                              aria-label={`Renvoyer l’invitation de ${invitation.email}`}><Send size={15} aria-hidden="true" /> Renvoyer</button>
                            <button type="button" className="btn btn-ghost btn-sm admin-cancel" disabled={busy !== null} onClick={() => setCancelling(invitation)}
                              aria-label={`Annuler l’invitation de ${invitation.email}`}><X size={15} aria-hidden="true" /> Annuler</button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      {invitations && invitations.length > 0 && (
        <p className="admin-panel-foot">{visible.length} invitation{visible.length > 1 ? 's' : ''} affichée{visible.length > 1 ? 's' : ''} sur {invitations.length}</p>
      )}
      {cancelling && (
        <Dialog title="Annuler cette invitation ?" onClose={() => setCancelling(null)}>
          <div className="admin-confirm">
            <p>Le lien envoyé à <strong>{cancelling.email}</strong> ne fonctionnera plus. Vous pourrez inviter de nouveau cette adresse plus tard.</p>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setCancelling(null)}>Garder l’invitation</button>
              <button type="button" className="btn btn-danger" onClick={() => { const target = cancelling; setCancelling(null); void act(target, 'cancel'); }}>
                <X size={17} aria-hidden="true" /> Annuler l’invitation
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}

const roleFilters: { value: AccountRole; label: string }[] = [
  { value: 'learner', label: 'Élèves' }, { value: 'teacher', label: 'Professeurs' },
  { value: 'staff', label: 'Équipe' }, { value: 'follower', label: 'Suiveurs' }, { value: 'admin', label: 'Administration' },
];

function Attachment({ user, learners }: { user: AdminUser; learners: number }) {
  if (user.role !== 'learner') {
    const followed = user.role === 'teacher' ? <small>{learners ? `${learners} élève${learners > 1 ? 's' : ''} suivi${learners > 1 ? 's' : ''}` : 'Aucun élève suivi'}</small> : null;
    if (user.role === 'admin') return <span className="admin-muted">Accès complet</span>;
    if (user.role === 'follower') return <span className="admin-muted">Suit des élèves : voir sa fiche</span>;
    return user.permissions.length || followed
      ? <span className="admin-permissions">{followed}{user.permissions.map((item) => <span key={item}>{permissionNames[item]}</span>)}</span>
      : <span className="admin-muted">Aucune permission</span>;
  }
  const language = <span className={`staff-language${user.languageId ? '' : ' is-empty'}`}><Languages size={12} aria-hidden="true" />{user.languageId ? languageName(user.languageId) : 'Langue à choisir'}</span>;
  if (user.teacherName) {
    return (
      <span className="staff-attach-stack">
        <span className="admin-attach"><Avatar name={user.teacherName} size={24} /><span>{user.teacherName}<small>Professeur référent</small></span></span>
        {user.languageId !== undefined && language}
      </span>
    );
  }
  return (
    <span className="staff-attach-stack">
      <span className="admin-attach is-autonomous">
        <span className="admin-attach-icon" aria-hidden="true"><UserRound size={14} /></span>
        <span>Autonome<small>{user.reviewerName ? `Correcteur : ${user.reviewerName}` : 'Sans correcteur désigné'}</small></span>
      </span>
      {user.languageId !== undefined && language}
    </span>
  );
}

export function UsersPanel({ profile, token, initialSelected = null, onChanged }: {
  profile: Profile; token: string;
  /** Fiche ouverte à l'arrivée (depuis l'onglet Suppressions). */
  initialSelected?: string | null;
  /** Une fiche a changé (suppression programmée ou annulée) : les compteurs des onglets se relisent. */
  onChanged?: () => void;
}) {
  const [refresh, setRefresh] = useState(0);
  // EVO-080 : aussi le profil ou le statut d'un élève (`learner`), les droits et le profil des autres comptes (`accounts`).
  useLiveSignal(['accounts', 'assignments', 'signups', 'deletions', 'learner'], () => setRefresh((count) => count + 1), { minGapMs: 2_000 });
  const { users: listed, error } = useAdminUsers(token, true, refresh);
  // Une inscription à valider ou un compte effacé ne sont pas des comptes à gérer ici (onglets dédiés).
  const users = useMemo(() => listed?.filter((user) => user.status === 'active' || user.status === 'disabled') ?? null, [listed]);
  const [role, setRole] = useState<AccountRole | null>(null);
  const [state, setState] = useState<'all' | 'active' | 'disabled'>('all');
  const [testers, setTesters] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(initialSelected);
  const search = normalize(query.trim());
  const visible = useMemo(() => (users ?? []).filter((user) => (!role || user.role === role)
    && (state === 'all' || user.status === state) && (!testers || user.tester === true)
    && (!search || normalize(`${user.displayName} ${user.email ?? ''}`).includes(search))), [users, role, state, testers, search]);
  const testerCount = (users ?? []).filter((user) => user.tester === true).length;
  const roleCount = (value: AccountRole) => (users ?? []).filter((user) => user.role === value).length;
  const disabledCount = (users ?? []).filter((user) => user.status === 'disabled').length;
  const activeCount = (users ?? []).filter((user) => user.status === 'active').length;
  const followers = useMemo(() => {
    const result = new Map<string, number>();
    for (const user of users ?? []) if (user.teacherId && user.status === 'active') result.set(user.teacherId, (result.get(user.teacherId) ?? 0) + 1);
    return result;
  }, [users]);

  function openRow(event: MouseEvent<HTMLTableRowElement>, id: string) {
    if ((event.target as HTMLElement).closest('button, a')) return;
    setSelected(id);
  }

  return (
    <section className="kit-card is-flush admin-panel lc-enter" aria-labelledby="admin-users-title">
      <h2 id="admin-users-title" className="sr-only">Comptes</h2>
      <div className="admin-panel-head">
        <Toolbar>
          <SearchField value={query} onChange={setQuery} label="Rechercher un compte" placeholder="Nom ou adresse e-mail" />
          <button className="icon-button admin-refresh lc-refresh" type="button" onClick={() => setRefresh((count) => count + 1)} aria-label="Actualiser les comptes" title="Actualiser">
            <RefreshCw size={18} aria-hidden="true" />
          </button>
        </Toolbar>
        <div className="admin-filter-row">
          <div className="admin-chips" role="group" aria-label="Filtrer par rôle">
            <Chip selected={role === null} onClick={() => setRole(null)}>Tous <span className="admin-chip-count">{users?.length ?? 0}</span></Chip>
            {roleFilters.map((item) => (
              <Chip key={item.value} selected={role === item.value} onClick={() => setRole(role === item.value ? null : item.value)}>
                {item.label} <span className="admin-chip-count">{roleCount(item.value)}</span>
              </Chip>
            ))}
          </div>
          <div className="admin-chips" role="group" aria-label="Filtrer par état">
            {(['active', 'disabled'] as const).map((value) => (
              <Chip key={value} selected={state === value} onClick={() => setState(state === value ? 'all' : value)}>
                <i className={`admin-dot${value === 'active' ? ' is-active' : ''}`} aria-hidden="true" />
                {value === 'active' ? 'Actifs' : 'Désactivés'} <span className="admin-chip-count">{value === 'active' ? activeCount : disabledCount}</span>
              </Chip>
            ))}
          </div>
          <div className="admin-chips" role="group" aria-label="Filtrer la recette">
            <Chip selected={testers} onClick={() => setTesters(!testers)}>
              <FlaskConical size={14} aria-hidden="true" /> Testeurs <span className="admin-chip-count">{testerCount}</span>
            </Chip>
          </div>
        </div>
      </div>
      {error ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{error}</Callout></div>
        : users === null ? <div className="admin-panel-message"><SkeletonCard lines={5} label="Chargement des comptes…" /></div>
        : visible.length === 0 ? <EmptyState icon={<UsersRound size={26} />} title="Aucun compte pour ce filtre" description="Modifiez la recherche ou les filtres."
          action={<button type="button" className="btn btn-soft btn-sm" onClick={() => { setRole(null); setState('all'); setTesters(false); setQuery(''); }}>Tout afficher</button>} />
        : (
          <div className="admin-table-wrap">
            <table className="admin-table admin-users-table">
              <thead><tr>
                <th scope="col">Compte</th><th scope="col">Rôle</th><th scope="col">Rattachement et accès</th>
                <th scope="col">Dernière activité</th><th scope="col">État</th><th scope="col"><span className="sr-only">Fiche</span></th>
              </tr></thead>
              <tbody className="lc-stagger">
                {visible.map((user) => (
                  <tr key={user.id} className={`is-clickable${user.status === 'disabled' ? ' is-disabled' : ''}${selected === user.id ? ' is-selected' : ''}`}
                    onClick={(event) => openRow(event, user.id)}>
                    <th scope="row" className="admin-cell-person">
                      <span className="admin-person">
                        <Avatar name={user.displayName} size={38} />
                        <span><strong>{user.displayName}{user.id === profile.id && <em className="admin-you">vous</em>}</strong>
                          <small>{user.email ?? 'Adresse non liée à une invitation'}</small>
                          <OnlineBadge id={user.id} />
                          <TestingBadges tester={user.tester} testAccount={user.testAccount} /></span>
                      </span>
                    </th>
                    <td className="admin-cell-role"><RoleBadge role={user.role} rank={user.adminRank} /></td>
                    <td className="admin-cell-attach"><Attachment user={user} learners={followers.get(user.id) ?? 0} /></td>
                    <td className="admin-cell-seen">
                      {user.lastSeenAt ? <span className="admin-cell-stack"><span><span className="admin-mobile-label">Dernière activité </span>{formatRelative(user.lastSeenAt)}</span><small>{formatDate(user.lastSeenAt, true)}</small></span>
                        : <span className="admin-muted">{user.activatedAt ? 'Jamais connecté' : 'Pas encore activé'}</span>}
                    </td>
                    <td className="admin-cell-state"><StateBadge active={user.status === 'active'} selfDeactivated={user.selfDeactivated} /></td>
                    <td className="admin-cell-open">
                      <button type="button" className="icon-button admin-open" onClick={() => setSelected(user.id)} aria-label={`Ouvrir la fiche de ${user.displayName}`} title="Ouvrir la fiche">
                        <ChevronRight size={18} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {users && users.length > 0 && (
        <p className="admin-panel-foot">{visible.length} compte{visible.length > 1 ? 's' : ''} affiché{visible.length > 1 ? 's' : ''} sur {users.length}</p>
      )}
      {selected && users && (
        <UserSheet userId={selected} token={token} users={users} currentUserId={profile.id} caller={profile}
          onClose={() => setSelected(null)} onChanged={() => { setRefresh((count) => count + 1); onChanged?.(); }} />
      )}
    </section>
  );
}

type UsersTab = 'comptes' | 'demandes' | 'suppressions' | 'mineurs' | 'identites' | 'certificats';
const usersTabs: readonly UsersTab[] = ['comptes', 'demandes', 'suppressions', 'mineurs', 'identites', 'certificats'];

/**
 * Page Utilisateurs de l'administration : comptes, demandes d'inscription (EVO-016) et suppressions (EVO-049) ; élèves de
 * moins de 15 ans sans suiveur (EVO-102, toute l'administration) et pièces d'identité des suiveurs (EVO-102, droit
 * « identities.verify »). L'onglet est dans l'adresse (`?onglet=demandes`, `?onglet=suppressions`, `?onglet=mineurs`,
 * `?onglet=identites`, `?onglet=certificats`) : la cloche y mène directement ; l'onglet Comptes garde l'adresse
 * `/espace/utilisateurs`. EVO-108 à EVO-111 : « Certificats » (droit « certificates.verify ») et, dans les demandes
 * d'inscription, les demandes pour devenir professeur.
 * `?fiche=<id>` ouvre la fiche d'un compte (lien de l'onglet « Testeurs » des Tests).
 */
export function UsersWorkspace({ profile, token }: { profile: Profile; token: string }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('onglet');
  const admin = profile.role === 'admin';
  const verifier = admin && hasRight(profile, 'identities.verify');
  const certifier = admin && hasRight(profile, 'certificates.verify');
  // Un onglet absent pour ce compte (droit manquant) ramène aux comptes.
  const allowed = (value: UsersTab) => (value !== 'mineurs' || admin) && (value !== 'identites' || verifier) && (value !== 'certificats' || certifier);
  const tab: UsersTab = usersTabs.includes(requested as UsersTab) && allowed(requested as UsersTab) ? requested as UsersTab : 'comptes';
  const [signups, setSignups] = useState<SignupRequest[] | null>(null);
  const [signupsError, setSignupsError] = useState('');
  const [deletions, setDeletions] = useState<AccountDeletion[] | null>(null);
  const [deletionsError, setDeletionsError] = useState('');
  const [reload, setReload] = useState({ signups: 0, deletions: 0, minors: 0, checks: 0 });
  const [minorCount, setMinorCount] = useState<number | null>(null);
  const [checkCount, setCheckCount] = useState<number | null>(null);
  const [certificateCount, setCertificateCount] = useState<number | null>(null);
  const [applicationCount, setApplicationCount] = useState<number | null>(null);
  // Nouvelle inscription, suppression programmée ou effacée (EVO-065).
  useLiveSignal(['signups'], () => setReload((current) => ({ ...current, signups: current.signups + 1 })));
  useLiveSignal(['deletions'], () => setReload((current) => ({ ...current, deletions: current.deletions + 1 })));
  // EVO-102 : suiveur accepté, mention « moins de 15 ans » changée, pièce envoyée ou décidée.
  useLiveSignal(['followers', 'accounts'], () => setReload((current) => ({ ...current, minors: current.minors + 1, checks: current.checks + 1 })),
    { minGapMs: 2000 });
  const [focusUser, setFocusUser] = useState<string | null>(() => params.get('fiche'));

  // La fiche demandée par l'adresse s'ouvre une fois ; l'adresse redevient celle de l'onglet.
  useEffect(() => {
    if (!params.get('fiche')) return;
    setParams((current) => { const updated = new URLSearchParams(current); updated.delete('fiche'); return updated; }, { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    let active = true;
    setSignupsError('');
    fetchSignups(token).then(
      (list) => { if (active) setSignups(list); },
      (error: unknown) => { if (active) { setSignups(null); setSignupsError(getError(error)); } },
    );
    return () => { active = false; };
  }, [token, reload.signups]);

  useEffect(() => {
    let active = true;
    setDeletionsError('');
    fetchDeletions(token).then(
      (list) => { if (active) setDeletions(list); },
      (error: unknown) => { if (active) { setDeletions(null); setDeletionsError(getError(error)); } },
    );
    return () => { active = false; };
  }, [token, reload.deletions]);

  // Compteurs des onglets EVO-102 : élèves sans suiveur, pièces à vérifier (pour qui a le droit).
  useEffect(() => {
    if (!admin) return;
    let active = true;
    fetchAdminMinors(token).then((list) => { if (active) setMinorCount(list.length); }, () => { if (active) setMinorCount(null); });
    return () => { active = false; };
  }, [token, admin, reload.minors]);
  useEffect(() => {
    if (!verifier) return;
    let active = true;
    fetchAdminIdentityChecks(token, 'pending').then((list) => { if (active) setCheckCount(list.length); }, () => { if (active) setCheckCount(null); });
    return () => { active = false; };
  }, [token, verifier, reload.checks]);
  // EVO-108 à EVO-111 : certificats à vérifier (droit « certificates.verify »), demandes pour devenir professeur.
  useEffect(() => {
    if (!certifier) return;
    let active = true;
    fetchAdminCertificates(token, 'pending').then((list) => { if (active) setCertificateCount(list.length); }, () => { if (active) setCertificateCount(null); });
    return () => { active = false; };
  }, [token, certifier, reload.checks]);
  useEffect(() => {
    if (!admin) return;
    let active = true;
    fetchAdminTeacherApplications(token, 'pending').then((list) => { if (active) setApplicationCount(list.length); }, () => { if (active) setApplicationCount(null); });
    return () => { active = false; };
  }, [token, admin, reload.signups]);

  const select = useCallback((next: UsersTab) => {
    setParams((current) => {
      const updated = new URLSearchParams(current);
      if (next === 'comptes') updated.delete('onglet'); else updated.set('onglet', next);
      return updated;
    }, { replace: true });
  }, [setParams]);

  const awaiting = signups?.filter((signup) => signup.status === 'awaiting_approval').length;
  const pendingDeletions = deletions?.filter((deletion) => openDeletion(deletion) || deletion.status === 'processing').length;

  // Sur mobile, la rangée d'onglets défile : l'onglet ouvert (lien de la cloche, par exemple) est ramené dans le cadre,
  // à nouveau quand les compteurs arrivent (ils élargissent les onglets).
  useEffect(() => {
    const button = document.getElementById(`utilisateurs-${tab}`);
    const list = button?.parentElement;
    if (!button || !list || list.scrollWidth <= list.clientWidth) return;
    const shown = list.getBoundingClientRect();
    const target = button.getBoundingClientRect();
    list.scrollLeft += target.left - shown.left - (shown.width - target.width) / 2;
  }, [tab, awaiting, pendingDeletions, minorCount, checkCount, certificateCount, applicationCount]);

  return (
    <div className="acct-users">
      <Tabs label="Utilisateurs" idPrefix="utilisateurs" value={tab} onChange={(id) => { setFocusUser(null); select(id as UsersTab); }} tabs={[
        { id: 'comptes', label: 'Comptes', icon: <UsersRound size={16} aria-hidden="true" /> },
        { id: 'demandes', label: 'Demandes d’inscription', icon: <UserPlus size={16} aria-hidden="true" />, count: ((awaiting ?? 0) + (applicationCount ?? 0)) || undefined },
        { id: 'suppressions', label: 'Suppressions', icon: <UserRoundX size={16} aria-hidden="true" />, count: pendingDeletions || undefined },
        ...(admin ? [{ id: 'mineurs', label: 'Mineurs sans suiveur', icon: <Hourglass size={16} aria-hidden="true" />, count: minorCount || undefined }] : []),
        ...(verifier ? [{ id: 'identites', label: 'Pièces d’identité', icon: <IdCard size={16} aria-hidden="true" />, count: checkCount || undefined }] : []),
        ...(certifier ? [{ id: 'certificats', label: 'Certificats', icon: <FileBadge size={16} aria-hidden="true" />, count: certificateCount || undefined }] : []),
      ]} />
      <TabPanel id={tab} idPrefix="utilisateurs">
        {tab === 'comptes' && (
          <UsersPanel key={focusUser ?? 'comptes'} profile={profile} token={token} initialSelected={focusUser}
            onChanged={() => setReload((count) => ({ ...count, deletions: count.deletions + 1 }))} />
        )}
        {tab === 'demandes' && (
          <>
            {/* Ouverture des inscriptions par rôle (EVO-092) : visible de toute l'administration. */}
            {profile.role === 'admin' && <SignupSettingsCard token={token} caller={profile} />}
            {admin && (
              <TeacherApplicationsPanel token={token} canDecide={hasRight(profile, 'signups.decide')} onLoaded={setApplicationCount} />
            )}
            <SignupRequestsPanel token={token} signups={signups} error={signupsError}
              onReload={() => setReload((count) => ({ ...count, signups: count.signups + 1 }))} />
          </>
        )}
        {tab === 'suppressions' && (
          <DeletionsPanel token={token} deletions={deletions} error={deletionsError}
            onReload={() => setReload((count) => ({ ...count, deletions: count.deletions + 1 }))}
            onOpenUser={(userId) => { setFocusUser(userId); select('comptes'); }} />
        )}
        {tab === 'mineurs' && admin && (
          <MinorsPanel token={token} onLoaded={(list) => setMinorCount(list.length)}
            onOpenUser={(userId) => { setFocusUser(userId); select('comptes'); }} />
        )}
        {tab === 'identites' && verifier && (
          <IdentityChecksPanel token={token} onChanged={() => setReload((count) => ({ ...count, checks: count.checks + 1 }))} />
        )}
        {tab === 'certificats' && certifier && (
          <AdminCertificatesPanel token={token} onChanged={() => setReload((count) => ({ ...count, checks: count.checks + 1 }))} />
        )}
      </TabPanel>
    </div>
  );
}
