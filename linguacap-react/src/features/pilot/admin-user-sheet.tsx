/**
 * Fiche d'un compte dans le panneau latéral : identité (photo, adresse vérifiée, présentation), rôle et permissions,
 * rattachements, historique, accès. La photo d'un compte peut être retirée (modération, EVO-015). Suppression du compte
 * (EVO-049) : programmer, annuler, état des étapes. Vague 4 : suiveurs d'un élève (EVO-022, lecture des fils sans écriture),
 * élèves suivis par un suiveur (rôle fixe, sans permission) et panneau « Annuaire » d'un professeur (EVO-023, lot F12).
 * Recette (EVO-058) : « Testeur » (espace Tests) et « Compte de test » (masqué des vrais comptes, exclu des indicateurs).
 * EVO-102 : échéance du suiveur d'un élève de moins de 15 ans (`minor`) et pièce d'identité d'un suiveur (`identityCheck`).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRightLeft, Award, BookOpen, Camera, CircleCheck, Crown, EyeOff, FlaskConical, Gamepad2, GraduationCap, HeartHandshake, History, Hourglass, IdCard, KeyRound, Megaphone, MessageSquare, MessagesSquare, PenLine, Power, Quote, School, ShieldCheck, Star, Trash2, UserPlus, UserRoundCheck, UsersRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Dialog } from '../../components/ui';
import { LanguageFlag } from '../../components/LanguagePicker';
import { Avatar, Callout, Drawer, Facts, Segmented, SkeletonCard, Timeline, useToast } from '../../design/kit';
import { languageName } from '../../domain/languages';
import { parseMinorStatus, profileChangedEvent, requestApi, roleNames, type AccountRole, type Permission, type Profile } from '../../integration/api';
import {
  actOnRefusal, adjustableRights, hasRight, isChiefAdmin, isSuperAdmin, rankNames, rightDetails, rightsChangeRefusal,
  type AdminRight, type RightGroup, type RightsHolder,
} from '../../integration/admin-rights';
import {
  deadlineTone, identityDate, identityMimeLabels, parisDaysLeft, parseIdentityCheckState,
} from '../../integration/identity-checks';
import { deadlineShort } from '../minors/minor-parts';
import type { TeacherProfile } from '../../integration/v2';
import { formatPhone, parseDeletion, type AccountDeletion } from '../../integration/account';
import { DeletionSection } from '../account/DeletionsPanel';
import { DirectoryAdminPanel } from '../directory/DirectoryAdminPanel';
import { UserCertificates } from '../certificates/UserCertificates';
import { TeacherExemptionPanel } from '../certificates/TeacherExemptionPanel';
import { AdminTeacherReviews } from '../directory/teacher-reviews';
import { FollowersManager } from '../follower/FollowersManager';
import { FollowedLinks } from '../follower/FollowedLinks';
import { parseFollowerLink } from '../../integration/followers';
import { teamThreadLink } from '../../integration/exchanges';
import type { AdminUser } from './AccountsPilot';
import { formatDate, formatRelative, getError, RoleBadge, SheetSection, StateBadge, SwitchRow, TestingBadges } from './admin-common';
import '../profile/profile.css';
import { OnlineBadge } from '../presence/OnlineBadge';
import { useLiveTick } from '../../integration/live';

interface Assignment {
  personId: string;
  personName: string;
  assignedByName: string | null;
  startedAt: string;
  endedAt: string | null;
}

/** Compte vu par l'administration ; contrat 1.14.0 : `email` est l'adresse vérifiée (à défaut celle de l'invitation). */
type SheetUser = AdminUser & { bio?: string; photoUrl?: string | null };

interface AdminUserDetail {
  user: SheetUser;
  teacherHistory: Assignment[];
  reviewerHistory: Assignment[];
  teacherProfile?: TeacherProfile | null;
  /** Suppression ouverte ou dernière suppression du compte (contrat 1.15.0). */
  deletion?: unknown;
  /** Élève : ses liens de suivi ; suiveur : les élèves qu'il suit, liens de tous états (contrat 1.16.0). */
  followLinks?: unknown[];
  /** Élève de moins de 15 ans : échéance du suiveur accepté (contrat 1.35.0, EVO-102) ; absent sinon. */
  minor?: unknown;
  /** Suiveur : pièce d'identité (dernière envoyée) et vérification (contrat 1.35.0, EVO-102). */
  identityCheck?: unknown;
}

/** Pièce d'identité d'un suiveur, dans sa fiche (EVO-102) : état de la vérification, lien vers l'onglet de décision. */
function IdentitySection({ raw, canVerify }: { raw: unknown; canVerify: boolean }) {
  const state = parseIdentityCheckState(raw);
  const check = state.check;
  return (
    <SheetSection icon={<IdCard size={18} />} title="Pièce d’identité"
      description="Facultative : envoyée par le suiveur, vérifiée par l’administration, effacée dès la décision.">
      {state.verified ? (
        <p className="admin-hint"><Badge tone="green">Identité vérifiée</Badge> le {identityDate(state.verifiedAt)}</p>
      ) : !check ? (
        <p className="admin-history-empty">Aucune pièce envoyée.</p>
      ) : check.status === 'pending' ? (
        <div className="acct-deletion-state">
          <p className="admin-hint"><Badge tone="blue">En attente de vérification</Badge> {identityMimeLabels[check.mimeType]} envoyée le {identityDate(check.submittedAt)}, à décider avant le {identityDate(check.expiresAt)}.</p>
          {canVerify ? <Link className="btn btn-soft btn-sm" to="/espace/utilisateurs?onglet=identites">Examiner la pièce</Link>
            : <p className="admin-hint">Il vous faut le droit « {rightDetails['identities.verify'].title} » pour l’examiner.</p>}
        </div>
      ) : (
        <p className="admin-hint">
          {check.status === 'refused' ? `Dernière pièce refusée le ${identityDate(check.decidedAt)}${check.refusalReason ? ` : ${check.refusalReason}` : '.'}`
            : check.status === 'withdrawn' ? `Dernière pièce retirée par le suiveur le ${identityDate(check.decidedAt)}.`
            : `Dernière pièce expirée sans décision le ${identityDate(check.decidedAt ?? check.expiresAt)}.`}
        </p>
      )}
    </SheetSection>
  );
}

const permissionDetails: Record<Permission, { title: string; description: string; icon: typeof BookOpen }> = {
  catalogue: { title: 'Catalogue', description: 'Niveaux, contenus et médiathèque', icon: BookOpen },
  correction: { title: 'Correction', description: 'Productions des élèves autonomes désignés', icon: PenLine },
};
const staffRoles: { value: Exclude<AccountRole, 'learner'>; label: string }[] = [
  { value: 'teacher', label: 'Professeur' }, { value: 'staff', label: 'Équipe' }, { value: 'admin', label: 'Administration' },
];

/** Liste déroulante et bouton d'enregistrement, actif seulement si le choix diffère de la valeur enregistrée. */
function AssignmentField({ label, value, options, emptyLabel, actionLabel, busy, onSave }: {
  label: string; value: string; options: Pick<AdminUser, 'id' | 'displayName'>[]; emptyLabel: string; actionLabel: string; busy: boolean; onSave: (value: string) => void;
}) {
  const [choice, setChoice] = useState(value);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave(choice);
  }
  return (
    <form className="admin-assign" onSubmit={submit}>
      <label>{label}
        <select value={choice} onChange={(event) => setChoice(event.target.value)}>
          <option value="">{emptyLabel}</option>
          {options.map((option) => <option key={option.id} value={option.id}>{option.displayName}</option>)}
        </select>
      </label>
      <button type="submit" className="btn btn-soft" disabled={busy || choice === value}>{actionLabel}</button>
    </form>
  );
}

function AssignmentTimeline({ title, entries, empty }: { title: string; entries: Assignment[]; empty: string }) {
  return (
    <div className="admin-history">
      <h4>{title}</h4>
      {entries.length === 0 ? <p className="admin-history-empty">{empty}</p> : (
        <Timeline items={entries.map((entry) => ({
          id: `${entry.personId}-${entry.startedAt}`,
          title: entry.personName,
          tone: entry.endedAt ? undefined : 'brand',
          icon: entry.endedAt ? <History size={14} /> : <CircleCheck size={14} />,
          meta: <>{entry.endedAt ? `Du ${formatDate(entry.startedAt)} au ${formatDate(entry.endedAt)}` : `Depuis le ${formatDate(entry.startedAt)} · en cours`}
            {entry.assignedByName && ` · par ${entry.assignedByName}`}</>,
        }))} />
      )}
    </div>
  );
}

function TeacherResponses({ response }: { response: TeacherProfile | null | undefined }) {
  return (
    <SheetSection icon={<GraduationCap size={18} />} title="Réponses d’accueil du professeur">
      {!response?.onboardedAt ? <p className="admin-history-empty">Le professeur n’a pas encore terminé son accueil.</p> : <>
        <Facts items={[
          { label: 'Langues enseignées', value: response.languages.length ? (
            <span className="admin-response-flags">
              {response.languages.map((id) => <span key={id}><LanguageFlag languageId={id} />{languageName(id)}</span>)}
            </span>
          ) : 'Non renseignées' },
          { label: 'Niveaux enseignés', value: response.levels.join(', ') || 'Non renseignés' },
          { label: 'Nouveaux élèves', value: response.acceptingNewStudents === true ? 'Disponible'
            : response.acceptingNewStudents === false ? 'A déjà ses élèves' : 'Non renseigné' },
          { label: 'Construction des cours', value: response.courseCreationMode === 'self' ? 'Par le professeur'
            : response.courseCreationMode === 'linguacap' ? 'Avec LinguaKlar' : 'Non renseignée' },
          { label: 'Nombre d’élèves envisagé', value: response.maxLearners ?? 'Non renseigné' },
          { label: 'Délai de correction', value: response.gradingDelayHours === null ? 'Non renseigné' : `${response.gradingDelayHours} h` },
        ]} />
        {response.bio && <div className="admin-response-bio"><h4>Présentation</h4><p translate="no">{response.bio}</p></div>}
      </>}
    </SheetSection>
  );
}

const rightGroups: { group: RightGroup; label: string; icon: typeof UserPlus }[] = [
  { group: 'invite', label: 'Invitations', icon: UserPlus },
  { group: 'accounts', label: 'Comptes', icon: UsersRound },
  { group: 'admins', label: 'Administrateurs', icon: Crown },
  { group: 'ads', label: 'Publicités', icon: Megaphone },
  { group: 'schools', label: 'Écoles', icon: School },
  { group: 'identities', label: 'Pièces d’identité', icon: IdCard },
  { group: 'certificates', label: 'Certificats', icon: Award },
  { group: 'games', label: 'Jeux', icon: Gamepad2 },
  { group: 'messages', label: 'Messages', icon: MessagesSquare },
];

/**
 * Droits du compte (EVO-069) : chaque droit réglable, coché s'il est effectif. Réglable par qui a le droit voulu
 * (« Gérer les droits des administrateurs » pour un administrateur, « Retirer le droit d'inviter » pour un élève ou un
 * professeur) ; on ne donne ni ne retire un droit qu'on n'a pas.
 */
function RightsSection({ caller, target, rights, busy, onSave }: {
  caller: RightsHolder; target: RightsHolder; rights: readonly AdminRight[]; busy: boolean; onSave: (rights: AdminRight[], message: string) => void;
}) {
  const adjustable = adjustableRights(target.role);
  if (adjustable.length === 0) return null;
  const refusal = rightsChangeRefusal(caller, target);
  const superTarget = isSuperAdmin(target);
  function toggle(right: AdminRight, enabled: boolean) {
    const next = adjustable.filter((item) => item === right ? enabled : rights.includes(item));
    onSave(next, `Droit « ${rightDetails[right].title} » ${enabled ? 'donné' : 'retiré'}.`);
  }
  return (
    <SheetSection icon={<KeyRound size={18} />} title="Droits"
      description={superTarget ? 'Le supra administrateur a tous les droits, sans retrait possible.'
        : target.role === 'admin' ? 'Ce que cet administrateur peut faire. Par défaut, un administrateur n’agit pas sur les autres administrateurs.'
        : 'L’administration peut retirer le droit d’inviter, puis le rendre à tout moment.'}>
      {refusal && !superTarget && <p className="admin-hint">{refusal}</p>}
      {rightGroups.map(({ group, label, icon: Icon }) => {
        const list = adjustable.filter((right) => rightDetails[right].group === group);
        if (list.length === 0) return null;
        return (
          <div key={group} className="admin-switches" role="group" aria-label={`Droits · ${label}`}>
            {list.map((right) => (
              <SwitchRow key={right} icon={<Icon size={18} />} title={rightDetails[right].title} description={rightDetails[right].description}
                checked={rights.includes(right)} disabled={busy || Boolean(refusal) || superTarget || !hasRight(caller, right)}
                onChange={(enabled) => toggle(right, enabled)} />
            ))}
          </div>
        );
      })}
    </SheetSection>
  );
}

export function UserSheet({ userId, token, users, currentUserId, caller, onClose, onChanged }: {
  userId: string;
  token: string;
  users: AdminUser[];
  currentUserId: string;
  /** Administrateur qui consulte la fiche : ses droits décident des actions proposées (EVO-069). */
  caller: Pick<Profile, 'id' | 'role' | 'adminRank' | 'rights' | 'email'>;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [roleChoice, setRoleChoice] = useState<AccountRole | null>(null);
  const [rankConfirm, setRankConfirm] = useState<'chief' | 'admin' | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [transferEmail, setTransferEmail] = useState('');
  const id = encodeURIComponent(userId);
  // EVO-080 : compte changé par un autre administrateur ou par la personne : fiche relue en direct (jamais pendant une
  // action ou une confirmation ouverte).
  const live = useLiveTick(['accounts', 'assignments', 'deletions', 'learner', 'followers'], {
    enabled: !busy && !confirming && !removingPhoto && !roleChoice && !rankConfirm && !transferring, minGapMs: 2000,
  });

  useEffect(() => {
    let active = true;
    requestApi<AdminUserDetail>(`/admin/users/${id}`, token).then(
      (data) => { if (active) setDetail(data); },
      (requestError: unknown) => { if (active) setError(getError(requestError)); },
    );
    return () => { active = false; };
  }, [token, id, live]);

  // Chaque modification garde son adresse en toutes lettres : le test de contrat vérifie chaque appel.
  const requests = {
    status: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/status`, token, { method: 'PUT', body }),
    role: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/role`, token, { method: 'PUT', body }),
    permissions: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/permissions`, token, { method: 'PUT', body }),
    teacher: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/teacher`, token, { method: 'PUT', body }),
    reviewer: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/reviewer`, token, { method: 'PUT', body }),
    photo: (_body?: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/photo`, token, { method: 'DELETE' }),
    testing: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/testing`, token, { method: 'PUT', body }),
    rights: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/rights`, token, { method: 'PUT', body }),
    rank: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/rank`, token, { method: 'PUT', body }),
    ads: (body: unknown) => requestApi<AdminUserDetail>(`/admin/users/${id}/ads`, token, { method: 'PUT', body }),
  };

  /** Transfert du rôle de supra administrateur : l'appelant devient chef administrateur, son espace se relit. */
  async function transfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setBusy(true);
    setError('');
    try {
      await requestApi<AdminUserDetail>(`/admin/users/${id}/super-admin`, token, { method: 'POST', body: { confirmEmail: transferEmail } });
      setTransferring(false);
      toast(`${user.displayName} est maintenant supra administrateur. Vous êtes chef administrateur.`);
      onChanged();
      window.dispatchEvent(new Event(profileChangedEvent));
      onClose();
    } catch (requestError) {
      setError(getError(requestError));
      setTransferring(false);
    } finally {
      setBusy(false);
    }
  }

  async function change(path: keyof typeof requests, body: unknown, message: string) {
    setBusy(true);
    setError('');
    try {
      setDetail(await requests[path](body));
      setRoleChoice(null);
      toast(message);
      onChanged();
    } catch (requestError) {
      setError(getError(requestError));
    } finally {
      setBusy(false);
    }
  }

  const user = detail?.user;
  const teachers = users.filter((item) => item.role === 'teacher' && item.status === 'active');
  const reviewers = users.filter((item) => item.role !== 'learner' && item.status === 'active' && item.permissions.includes('correction'));
  const self = user?.id === currentUserId;
  const active = user?.status === 'active';
  // Droits de l'appelant sur ce compte (EVO-069) : chaque action indique pourquoi elle est fermée.
  const target: RightsHolder | null = user ? { id: user.id, role: user.role, status: user.status, adminRank: user.adminRank ?? null, rights: user.rights } : null;
  const refusal = (accountsRight: AdminRight, adminsRight?: AdminRight) => (target && !self ? actOnRefusal(caller, target, accountsRight, adminsRight) : null);
  const editRefusal = refusal('accounts.edit');
  // Publicités (EVO-085) : droit « Régler les publicités » (supra et chef par défaut) ; ces deux-là n'en voient jamais.
  const adsNever = Boolean(target && (isSuperAdmin(target) || isChiefAdmin(target)));
  const adsRefusal = adsNever ? 'Le supra administrateur et le chef administrateur ne voient jamais de publicité.'
    : !hasRight(caller, 'ads.manage') ? `Il vous faut le droit « ${rightDetails['ads.manage'].title} », que le supra ou le chef administrateur peut vous donner.`
      : user && (user.status === 'pending' || user.status === 'erased') ? 'Ce compte n’est pas ouvert : rien à régler.' : null;
  const statusRefusal = refusal('accounts.disable', 'admins.disable');
  const deleteRefusal = refusal('accounts.delete', 'admins.delete');
  const roleRefusal = target && isChiefAdmin(target) && !isSuperAdmin(caller) ? refusal('admins.appoint', 'admins.appoint')
    : target && isChiefAdmin(target) ? 'Destituez d’abord le chef administrateur pour changer son rôle.'
    : refusal(user?.role === 'admin' ? 'admins.appoint' : 'accounts.role', 'admins.appoint');
  const callerIsSuper = isSuperAdmin(caller);
  // EVO-144 : écrire au nom de l'équipe à tout compte ouvert qui n'est pas administrateur (droit « Écrire aux utilisateurs »).
  const canWrite = Boolean(user && user.role !== 'admin' && (user.status === 'active' || user.status === 'disabled')
    && hasRight(caller, 'messages.team'));
  const [deletionOverride, setDeletionOverride] = useState<{ value: AccountDeletion | null } | null>(null);
  const deletion = deletionOverride ? deletionOverride.value : parseDeletion(detail?.deletion ?? null);
  const minor = user?.role === 'learner' ? parseMinorStatus(detail?.minor) : undefined;
  const followedLearners = users.filter((item) => item.teacherId === userId && item.status === 'active').length;
  // La personne actuellement rattachée reste proposée même si elle n'est plus disponible.
  const withCurrent = (list: AdminUser[], id: string | null | undefined, name: string | null | undefined) =>
    id && !list.some((item) => item.id === id) ? [...list, { id, displayName: `${name ?? 'Personne actuelle'} · plus disponible` }] : list;

  function togglePermission(permission: Permission, enabled: boolean) {
    if (!user) return;
    const next = (['catalogue', 'correction'] as Permission[]).filter((item) => item === permission ? enabled : user.permissions.includes(item));
    void change('permissions', { permissions: next },
      `Permission ${permissionDetails[permission].title} ${enabled ? 'accordée' : 'retirée'}.`);
  }

  return (
    <>
      <Drawer title={user ? `Fiche de ${user.displayName}` : 'Fiche du compte'} onClose={onClose}>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        {!detail ? (!error && <SkeletonCard lines={5} label="Chargement de la fiche…" />) : user && (
          <div className="admin-sheet">
            <div className="admin-identity">
              <Avatar name={user.displayName} src={user.photoUrl ?? null} size={56} />
              <div>
                <strong>{user.displayName}</strong>
                <small>{user.email ?? 'Adresse inconnue'}</small>
                {user.phone && <small className="admin-phone">{formatPhone(user.phone)}{user.phoneVerified ? ' · vérifié' : ''}</small>}
                <span className="admin-identity-badges"><OnlineBadge id={user.id} /><RoleBadge role={user.role} rank={user.adminRank} /><StateBadge active={active} selfDeactivated={user.selfDeactivated} /><TestingBadges tester={user.tester} testAccount={user.testAccount} />
                  {minor?.deadline && !minor.followerAccepted && (
                    <Badge tone={deadlineTone(parisDaysLeft(minor.deadline)) === 'urgent' ? 'red' : 'amber'}>
                      <Hourglass size={12} aria-hidden="true" />{deadlineShort(minor.deadline)}
                    </Badge>
                  )}
                </span>
                {canWrite && (
                  <Link className="btn btn-soft btn-sm admin-identity-write" to={teamThreadLink(user.id)}>
                    <MessageSquare size={16} aria-hidden="true" /> Écrire
                  </Link>
                )}
              </div>
            </div>
            <Facts items={[
              { label: 'Invité le', value: formatDate(user.invitedAt) },
              { label: 'Activé le', value: formatDate(user.activatedAt) },
              { label: 'Dernière activité', value: user.lastSeenAt ? <span title={formatDate(user.lastSeenAt, true)}>{formatRelative(user.lastSeenAt)}</span> : 'Jamais' },
            ]} />
            {user.role === 'teacher' && <TeacherResponses response={detail.teacherProfile} />}
            {user.role === 'teacher' && <DirectoryAdminPanel token={token} teacherId={user.id} />}
            {(user.role === 'teacher' || user.role === 'learner') && (
              <SheetSection icon={<Award size={18} />} title="Certificats"
                description={user.role === 'teacher'
                  ? 'Ce que tout le monde voit sur son profil. Les certificats à vérifier sont dans l’onglet « Certificats » de la page Utilisateurs.'
                  : 'Ce que tout le monde voit sur son profil : certificats LinguaKlar et certificats d’autres organismes vérifiés.'}>
                <UserCertificates token={token} userId={user.id} name={user.displayName} canRevoke={hasRight(caller, 'certificates.verify')}
                  empty="Aucun certificat pour le moment." />
              </SheetSection>
            )}
            {user.role === 'teacher' && user.status !== 'pending' && (
              <SheetSection icon={<ShieldCheck size={18} />} title="Exemption du certificat"
                description="Donner le titre de professeur sans certificat de langue, jusqu’à un niveau choisi. Tant que le titre n’est pas acquis, ses élèves voient « Professeur en attente de certificat ».">
                <TeacherExemptionPanel token={token} teacherId={user.id} name={user.displayName}
                  hasExemptRight={hasRight(caller, 'certificates.exempt')} />
              </SheetSection>
            )}
            {user.role === 'teacher' && (
              <SheetSection icon={<Star size={18} />} title="Avis des élèves"
                description="Notes et commentaires de ses élèves, actuels ou anciens, publiés dans l’annuaire. Un avis masqué n’est plus affiché ni compté.">
                <AdminTeacherReviews token={token} teacherId={user.id} canModerate={hasRight(caller, 'accounts.edit')} />
              </SheetSection>
            )}
            {user.role !== 'teacher' && user.bio && (
              <SheetSection icon={<Quote size={18} />} title="Présentation"><p className="pf-admin-bio" translate="no">{user.bio}</p></SheetSection>
            )}
            {user.photoUrl && (
              <SheetSection icon={<Camera size={18} />} title="Photo de profil"
                description="Visible par les personnes qui voient déjà ce profil. Si elle ne convient pas, retirez-la. La personne pourra en déposer une autre.">
                <div className="pf-admin-photo">
                  <Avatar name={user.displayName} src={user.photoUrl} size={72} />
                  <button type="button" className="btn btn-outline admin-danger-button" disabled={busy || Boolean(editRefusal)} title={editRefusal ?? undefined}
                    onClick={() => setRemovingPhoto(true)}>
                    <Trash2 size={17} aria-hidden="true" /> Retirer la photo
                  </button>
                </div>
              </SheetSection>
            )}

            {user.role === 'learner' ? (
              <>
                <SheetSection icon={<GraduationCap size={18} />} title="Suivi pédagogique"
                  description={user.teacherId ? 'Le professeur suit le parcours et corrige les productions.' : 'Élève autonome : ses productions vont au correcteur désigné.'}>
                  <AssignmentField key={`teacher-${user.teacherId ?? ''}`} label="Professeur référent" value={user.teacherId ?? ''} options={withCurrent(teachers, user.teacherId, user.teacherName)}
                    emptyLabel="Aucun : élève autonome" actionLabel="Réaffecter" busy={busy || Boolean(editRefusal)}
                    onSave={(teacherId) => void change('teacher', { teacherId: teacherId || null }, teacherId ? 'Professeur référent mis à jour.' : 'L’élève est maintenant autonome.')} />
                  {!user.teacherId && (
                    <AssignmentField key={`reviewer-${user.reviewerId ?? ''}`} label="Correcteur désigné" value={user.reviewerId ?? ''} options={withCurrent(reviewers, user.reviewerId, user.reviewerName)}
                      emptyLabel="Aucun correcteur" actionLabel="Désigner" busy={busy || Boolean(editRefusal)}
                      onSave={(reviewerId) => void change('reviewer', { reviewerId: reviewerId || null }, reviewerId ? 'Correcteur désigné.' : 'Désignation retirée.')} />
                  )}
                </SheetSection>
                <SheetSection icon={<History size={18} />} title="Historique des rattachements">
                  <AssignmentTimeline title="Professeurs" entries={detail.teacherHistory} empty="Aucun professeur à ce jour." />
                  <AssignmentTimeline title="Correcteurs" entries={detail.reviewerHistory} empty="Aucun correcteur désigné." />
                </SheetSection>
                <SheetSection icon={<UsersRound size={18} />} title="Suiveurs"
                  description="Les proches qui suivent ses progrès. L’administration lit leurs échanges sans y écrire et peut retirer un suivi.">
                  <FollowersManager token={token} learnerId={user.id} learnerName={user.displayName} viewerRole="admin" />
                </SheetSection>
              </>
            ) : user.role === 'follower' ? (
              <>
                <SheetSection icon={<HeartHandshake size={18} />} title="Élèves suivis"
                  description="Un suiveur n’a ni rôle à changer ni permission : il lit la synthèse des élèves qui l’ont accepté et leur écrit.">
                  <FollowedLinks links={(detail.followLinks ?? []).map(parseFollowerLink).filter((link) => link.id)} users={users} />
                </SheetSection>
                {detail.identityCheck !== undefined && <IdentitySection raw={detail.identityCheck} canVerify={hasRight(caller, 'identities.verify')} />}
              </>
            ) : (
              <SheetSection icon={<ShieldCheck size={18} />} title="Rôle et permissions"
                description="Le rôle ouvre un espace ; les permissions ajoutent le catalogue ou la correction.">
                {self ? <Callout tone="info">Vous ne pouvez pas changer votre propre rôle.</Callout> : roleRefusal ? <p className="admin-hint">{roleRefusal}</p> : (
                  <div className="admin-role-picker">
                    <span className="admin-field-label">Rôle</span>
                    <Segmented label="Rôle du compte" options={staffRoles} value={(roleChoice ?? user.role) as Exclude<AccountRole, 'learner'>}
                      onChange={(value) => setRoleChoice(value === user.role ? null : value)} />
                    {roleChoice && roleChoice !== user.role && (
                      <div className="admin-role-confirm">
                        <p>Passer de <strong>{roleNames[user.role]}</strong> à <strong>{roleNames[roleChoice]}</strong> ?</p>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRoleChoice(null)}>Annuler</button>
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy || (roleChoice === 'admin' && !hasRight(caller, 'admins.appoint'))}
                          title={roleChoice === 'admin' && !hasRight(caller, 'admins.appoint') ? 'Il vous faut le droit « Nommer des administrateurs ».' : undefined}
                          onClick={() => void change('role', { role: roleChoice }, `Rôle changé : ${roleNames[roleChoice]}.`)}>
                          Changer le rôle
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="admin-switches" role="group" aria-label="Permissions">
                  {(['catalogue', 'correction'] as Permission[]).map((permission) => {
                    const Icon = permissionDetails[permission].icon;
                    return <SwitchRow key={permission} icon={<Icon size={18} />} title={permissionDetails[permission].title}
                      description={permissionDetails[permission].description} checked={user.permissions.includes(permission)} disabled={busy || Boolean(editRefusal)}
                      onChange={(enabled) => togglePermission(permission, enabled)} />;
                  })}
                </div>
              </SheetSection>
            )}

            <SheetSection icon={<FlaskConical size={18} />} title="Recette"
              description={user.tester && user.testerSince ? `Testeur depuis le ${formatDate(user.testerSince)}. Ses retours arrivent dans l’espace « Tests ».`
                : 'Un testeur vérifie chaque fonctionnalité et donne son avis depuis l’espace « Tests ».'}>
              <div className="admin-switches" role="group" aria-label="Recette">
                <SwitchRow icon={<FlaskConical size={18} />} title="Testeur" description="Accède à l’espace Tests" checked={user.tester === true} disabled={busy || Boolean(editRefusal)}
                  onChange={(enabled) => void change('testing', { tester: enabled, testAccount: user.testAccount === true },
                    enabled ? `${user.displayName} est maintenant testeur.` : `${user.displayName} n’est plus testeur.`)} />
                <SwitchRow icon={<EyeOff size={18} />} title="Compte de test" description="Masqué des vrais comptes, exclu des indicateurs" checked={user.testAccount === true} disabled={busy || Boolean(editRefusal)}
                  onChange={(enabled) => void change('testing', { tester: user.tester === true, testAccount: enabled },
                    enabled ? 'Compte marqué comme compte de test.' : 'Ce compte redevient un vrai compte.')} />
              </div>
            </SheetSection>

            <SheetSection icon={<Megaphone size={18} />} title="Publicités"
              description="Annonces Google à l’accueil, dans la bibliothèque, sur les résultats et en fin de cartes ; jamais pendant un cours, un exercice ou un examen.">
              <div className="admin-switches" role="group" aria-label="Publicités">
                <SwitchRow icon={<Megaphone size={18} />} title="Publicités activées"
                  description={adsNever ? 'Toujours coupées pour ce compte' : user.adsEnabled === false ? 'Ce compte ne voit aucune annonce' : 'Ce compte voit les annonces'}
                  checked={!adsNever && user.adsEnabled !== false} disabled={busy || Boolean(adsRefusal)}
                  onChange={(enabled) => void change('ads', { enabled },
                    enabled ? `Publicités activées pour ${user.displayName}.` : `Publicités coupées pour ${user.displayName}.`)} />
              </div>
              {adsRefusal && <p className="admin-hint">{adsRefusal}</p>}
            </SheetSection>

            <SheetSection icon={active ? <KeyRound size={18} /> : <UserRoundCheck size={18} />} title="Accès au compte" tone={active ? 'danger' : undefined}
              description={active ? 'Le compte peut se connecter et utiliser LinguaKlar.' : user.selfDeactivated
                ? 'La personne a mis son compte en pause : elle le réactive en se reconnectant. Personne ne le voit en attendant.'
                : 'Toutes les actions de ce compte sont refusées.'}>
              {self ? <p className="admin-hint">Vous ne pouvez pas désactiver votre propre compte.</p> : statusRefusal ? <p className="admin-hint">{statusRefusal}</p> : active ? (
                <button type="button" className="btn btn-outline admin-danger-button" disabled={busy} onClick={() => setConfirming(true)}>
                  <Power size={17} aria-hidden="true" /> Désactiver le compte
                </button>
              ) : (
                <button type="button" className="btn btn-primary" disabled={busy}
                  onClick={() => void change('status', { status: 'active' }, 'Compte réactivé.')}>
                  <UserRoundCheck size={17} aria-hidden="true" /> Réactiver le compte
                </button>
              )}
            </SheetSection>
            {target && (user.role === 'admin' || adjustableRights(user.role).length > 0) && (
              <RightsSection caller={caller} target={target} rights={user.rights ?? []} busy={busy}
                onSave={(rights, message) => void change('rights', { rights }, message)} />
            )}
            {user.role === 'admin' && callerIsSuper && !self && (
              <SheetSection icon={<Crown size={18} />} title="Rang dans l’administration"
                description={user.adminRank === 'chief' ? 'Chef administrateur : tous les droits par défaut, que vous pouvez lui retirer.'
                  : 'Le chef administrateur, facultatif et unique, a par défaut les mêmes droits que vous. Vous pouvez le destituer à tout moment.'}>
                <div className="admin-rank-actions">
                  {user.adminRank === 'chief' ? (
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setRankConfirm('admin')}>
                      Destituer le chef administrateur
                    </button>
                  ) : (
                    <button type="button" className="btn btn-soft" disabled={busy || !active} onClick={() => setRankConfirm('chief')}>
                      <Crown size={17} aria-hidden="true" /> Nommer chef administrateur
                    </button>
                  )}
                  <button type="button" className="btn btn-outline admin-danger-button" disabled={busy || !active}
                    onClick={() => { setTransferEmail(''); setTransferring(true); }}>
                    <ArrowRightLeft size={17} aria-hidden="true" /> Transférer mon rôle de supra administrateur
                  </button>
                </div>
              </SheetSection>
            )}
            <DeletionSection token={token} user={user} deletion={deletion} self={self} learners={followedLearners} locked={deleteRefusal}
              onChanged={(value) => { setDeletionOverride({ value }); onChanged(); }} />
          </div>
        )}
      </Drawer>
      {rankConfirm && user && (
        <Dialog title={rankConfirm === 'chief' ? 'Nommer le chef administrateur ?' : 'Destituer le chef administrateur ?'} onClose={() => setRankConfirm(null)}>
          <div className="admin-confirm">
            <p>{rankConfirm === 'chief'
              ? <><strong>{user.displayName}</strong> aura par défaut les mêmes droits que vous, sauf transférer votre rôle. S’il y a déjà un chef administrateur, il redevient administrateur.</>
              : <><strong>{user.displayName}</strong> redevient administrateur, avec les droits par défaut d’un administrateur.</>}</p>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setRankConfirm(null)}>Annuler</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => {
                const rank = rankConfirm;
                setRankConfirm(null);
                void change('rank', { rank }, rank === 'chief' ? `${user.displayName} est chef administrateur.` : `${user.displayName} n’est plus chef administrateur.`);
              }}>{rankConfirm === 'chief' ? 'Nommer' : 'Destituer'}</button>
            </div>
          </div>
        </Dialog>
      )}
      {transferring && user && (
        <Dialog title="Transférer votre rôle de supra administrateur ?" onClose={() => setTransferring(false)}>
          <form className="admin-confirm" onSubmit={(event) => void transfer(event)}>
            <p><strong>{user.displayName}</strong> deviendra supra administrateur : invisible des autres comptes, avec tous les droits.
              Vous deviendrez chef administrateur, et seul le nouveau supra administrateur pourra vous rendre ce rôle.</p>
            <div className="field">
              <label htmlFor="admin-transfer-email">Votre adresse électronique, pour confirmer</label>
              <input id="admin-transfer-email" type="email" autoComplete="email" required value={transferEmail}
                onChange={(event) => setTransferEmail(event.target.value)} />
            </div>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setTransferring(false)}>Annuler</button>
              <button type="submit" className="btn btn-danger" disabled={busy || !transferEmail.trim()}>
                <ArrowRightLeft size={17} aria-hidden="true" /> Transférer
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {removingPhoto && user && (
        <Dialog title="Retirer cette photo ?" onClose={() => setRemovingPhoto(false)}>
          <div className="admin-confirm">
            <p>La photo de <strong>{user.displayName}</strong> sera remplacée par ses initiales partout dans LinguaKlar.</p>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setRemovingPhoto(false)}>Annuler</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => {
                setRemovingPhoto(false);
                void change('photo', undefined, `Photo de ${user.displayName} retirée.`);
              }}><Trash2 size={17} aria-hidden="true" /> Retirer la photo</button>
            </div>
          </div>
        </Dialog>
      )}
      {confirming && user && (
        <Dialog title="Désactiver ce compte ?" onClose={() => setConfirming(false)}>
          <div className="admin-confirm">
            <p><strong>{user.displayName}</strong> ne pourra plus se connecter et toutes ses actions seront refusées. Vous pourrez réactiver le compte à tout moment.</p>
            <div className="admin-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>Annuler</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => {
                setConfirming(false);
                void change('status', { status: 'disabled' }, `Compte de ${user.displayName} désactivé.`);
              }}><Power size={17} aria-hidden="true" /> Désactiver</button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
