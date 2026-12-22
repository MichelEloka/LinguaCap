/*
 * Administration · « Écoles » (EVO-098, `/espace/ecoles`) : toute l'administration consulte la liste (recherche par nom,
 * filtre d'état) et la fiche de chaque école (membres, demandes, réglages, compteurs, motifs internes). Le droit délégable
 * « Gérer les écoles » (`schools.manage`, supra et chef administrateur d'office) permet de modifier le nom, la
 * description et la couleur, de suspendre, de réactiver, de supprimer une école (motif obligatoire, confirmation) et de
 * changer son principal. `?ecole=<id>` ouvre une fiche. Les messages d'Identités sont affichés tels quels.
 * Vague 2 (EVO-104) : la fiche liste les invitations de professeurs du principal (l'avis `school_teacher_invited` y mène)
 * et, avec le même droit, retire un professeur ou un élève avec un motif (jamais le principal).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Ban, Building2, Crown, GraduationCap, Hourglass, KeyRound, MailPlus, PenLine, RefreshCw, RotateCcw, School, Settings2, Trash2, UserMinus, UsersRound,
} from 'lucide-react';
import { Badge, Dialog, EmptyState, PageHeading } from '../../components/ui';
import { Avatar, Callout, Drawer, Facts, SearchField, Segmented, SkeletonCard, Toolbar, useToast } from '../../design/kit';
import { Field, TextAreaField } from '../../design/kit-form';
import { schoolColorNames, schoolColors, schoolColorSwatches, type SchoolColor } from '../../design/palette';
import { hasRight, rightDetails } from '../../integration/admin-rights';
import type { Profile } from '../../integration/api';
import {
  changeSchoolPrincipal, deleteSchool, fetchAdminSchool, fetchAdminSchools, reactivateSchool, removeAdminSchoolMember, suspendSchool,
  updateAdminSchool, type AdminSchool, type AdminSchoolDetail, type SchoolMember, type SchoolStatus,
} from '../../integration/admin-schools';
import { SCHOOL_LIMITS } from '../../integration/public-schools';
import {
  teacherInvitationKindLabels, teacherInvitationStatusLabels, type SchoolTeacherInvitation, type TeacherInvitationStatus,
} from '../../integration/schools';
import { formatDate, formatRelative, getError } from '../pilot/admin-common';
import '../account/account.css';
import './admin-schools.css';

type StatusFilter = 'open' | SchoolStatus;

const statusBadges: Record<SchoolStatus, { label: string; tone: 'green' | 'amber' | 'neutral' }> = {
  active: { label: 'Active', tone: 'green' },
  suspended: { label: 'Suspendue', tone: 'amber' },
  deleted: { label: 'Supprimée', tone: 'neutral' },
};

const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`);
const manageHint = `Il vous faut le droit « ${rightDetails['schools.manage'].title} », que le supra ou le chef administrateur peut vous donner.`;

function SchoolMark({ name, color, size = 40 }: { name: string; color: SchoolColor; size?: number }) {
  return (
    <span className="sc-mark" style={{ background: schoolColorSwatches[color], width: size, height: size }} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function AdminSchoolsPage({ profile, token }: { profile: Profile; token: string }) {
  const toast = useToast();
  const canManage = hasRight(profile, 'schools.manage');
  const [params, setParams] = useSearchParams();
  const selected = params.get('ecole');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('open');
  const [schools, setSchools] = useState<AdminSchool[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const typed = query.replace(/\s+/g, ' ').trim();
  const search = typed.length >= SCHOOL_LIMITS.queryMin ? typed : '';

  useEffect(() => {
    let active = true;
    setError('');
    const timer = window.setTimeout(() => {
      fetchAdminSchools(token, { q: search, status: filter === 'open' ? undefined : filter }).then(
        (list) => { if (active) setSchools(list); },
        (problem: unknown) => { if (active) { setSchools(null); setError(getError(problem)); } },
      );
    }, search ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [token, search, filter, reload]);

  const open = (id: string | null) => setParams((current) => {
    const updated = new URLSearchParams(current);
    if (id) updated.set('ecole', id); else updated.delete('ecole');
    return updated;
  }, { replace: true });

  return (
    <div className="staff-page sc-page">
      <PageHeading title="Écoles" description="Les écoles de LinguaKlar, leurs membres, leurs demandes et leurs réglages. Une école suspendue n’apparaît plus ; une école supprimée garde sa fiche, sans membre." />
      {!canManage && <p className="inline-message" role="status">{`Vous consultez les écoles sans pouvoir les modifier. ${manageHint}`}</p>}
      <section className="kit-card is-flush admin-panel lc-enter" aria-labelledby="sc-list-title">
        <h2 id="sc-list-title" className="sr-only">Liste des écoles</h2>
        <div className="admin-panel-head">
          <Toolbar>
            <SearchField value={query} onChange={setQuery} label="Rechercher une école" placeholder="Nom de l’école (2 lettres au moins)" />
            <button className="icon-button admin-refresh lc-refresh" type="button" onClick={() => setReload((count) => count + 1)}
              aria-label="Actualiser les écoles" title="Actualiser">
              <RefreshCw size={18} aria-hidden="true" />
            </button>
          </Toolbar>
          <Segmented<StatusFilter> label="État des écoles" value={filter} onChange={setFilter} options={[
            { value: 'open', label: 'Actives et suspendues' },
            { value: 'active', label: 'Actives' },
            { value: 'suspended', label: 'Suspendues' },
            { value: 'deleted', label: 'Supprimées' },
          ]} />
        </div>
        {error ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{error}</Callout></div>
          : schools === null ? <div className="admin-panel-message"><SkeletonCard lines={4} label="Chargement des écoles…" /></div>
          : schools.length === 0 ? (
            <EmptyState icon={<School size={26} />} title={search ? 'Aucune école pour cette recherche' : 'Aucune école dans cette liste'}
              description="Les professeurs créent leur école à l’inscription ou depuis « Mon école »." />
          ) : (
            <ul className="acct-rows lc-stagger" aria-label="Écoles">
              {schools.map((school) => (
                <li key={school.id}>
                  <button type="button" className="acct-row sc-row" onClick={() => open(school.id)} aria-label={`Ouvrir la fiche de ${school.name}`}>
                    <SchoolMark name={school.name} color={school.color} />
                    <span className="acct-row-main">
                      <strong translate="no">{school.name}</strong>
                      <small>{school.principal ? `Principal : ${school.principal.displayName}` : 'Sans principal'}</small>
                      <span className="acct-row-tags">
                        <small>{plural(school.teacherCount, 'professeur', 'professeurs')}</small>
                        <small>{plural(school.learnerCount, 'élève', 'élèves')}</small>
                        {!school.listed && school.status !== 'deleted' && <Badge tone="neutral">Hors de la recherche</Badge>}
                      </span>
                    </span>
                    <span className="acct-row-side">
                      <Badge tone={statusBadges[school.status].tone}>{statusBadges[school.status].label}</Badge>
                      {school.pendingRequests > 0 && (
                        <small><Hourglass size={13} aria-hidden="true" />{plural(school.pendingRequests, 'demande en attente', 'demandes en attente')}</small>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        {schools && schools.length > 0 && <p className="admin-panel-foot">{plural(schools.length, 'école', 'écoles')}</p>}
      </section>
      {selected && (
        <SchoolSheet key={selected} id={selected} token={token} canManage={canManage} onClose={() => open(null)}
          onChanged={(message) => { toast(message); setReload((count) => count + 1); }} />
      )}
    </div>
  );
}

type Pending = { kind: 'suspend' | 'reactivate' | 'delete' } | { kind: 'principal' | 'remove'; member: SchoolMember } | null;

const invitationTones: Record<TeacherInvitationStatus, 'amber' | 'green' | 'neutral'> = {
  pending: 'amber', accepted: 'green', declined: 'neutral', cancelled: 'neutral', expired: 'neutral',
};

/** Invitations de professeurs envoyées par le principal (EVO-104), les 50 dernières. */
function TeacherInvitationList({ invitations }: { invitations: SchoolTeacherInvitation[] }) {
  if (!invitations.length) return <p className="admin-hint">Aucune invitation de professeur.</p>;
  return (
    <ul className="sc-people" aria-label="Invitations de professeurs">
      {invitations.map((invitation) => (
        <li key={invitation.id}>
          <Avatar name={invitation.displayName} src={invitation.teacher?.photoUrl ?? null} size={36} />
          <span className="sc-person">
            <strong translate="no">{invitation.displayName}</strong>
            <small translate="no">{invitation.email}</small>
            <small>{invitation.status === 'pending' && invitation.expiresAt
              ? `${teacherInvitationKindLabels[invitation.kind]} · à accepter avant le ${formatDate(invitation.expiresAt)}`
              : invitation.invitedAt ? `${teacherInvitationKindLabels[invitation.kind]} · envoyée ${formatRelative(invitation.invitedAt)}`
                : teacherInvitationKindLabels[invitation.kind]}</small>
          </span>
          <Badge tone={invitationTones[invitation.status]}>{teacherInvitationStatusLabels[invitation.status]}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** Fiche d'une école dans un panneau latéral ; les actions demandent le droit « Gérer les écoles ». */
function SchoolSheet({ id, token, canManage, onClose, onChanged }: {
  id: string; token: string; canManage: boolean; onClose: () => void; onChanged: (message: string) => void;
}) {
  const [school, setSchool] = useState<AdminSchoolDetail | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState<Pending>(null);

  useEffect(() => {
    let active = true;
    fetchAdminSchool(token, id).then(
      (detail) => { if (active) setSchool(detail); },
      (problem: unknown) => { if (active) setError(getError(problem)); },
    );
    return () => { active = false; };
  }, [id, token]);

  const done = (detail: AdminSchoolDetail, message: string) => {
    setSchool(detail);
    setPending(null);
    setEditing(false);
    onChanged(message);
  };
  const names = new Map((school?.teachers ?? []).map((member) => [member.id, member.displayName]));
  const deleted = school?.status === 'deleted';

  return (
    <Drawer wide title={school?.name ?? 'Fiche de l’école'} onClose={onClose}
      description={school ? `${statusBadges[school.status].label} · créée le ${formatDate(school.createdAt)}` : undefined}>
      {error ? <div role="alert"><Callout tone="warning">{error}</Callout></div>
        : !school ? <SkeletonCard lines={6} label="Chargement de la fiche…" /> : (
          <div className="admin-sheet sc-sheet">
            {school.status === 'suspended' && (
              <Callout tone="warning" title={school.suspendedAt ? `École suspendue le ${formatDate(school.suspendedAt, true)}` : 'École suspendue'}>
                {school.suspensionReason ? `Motif interne : ${school.suspensionReason}` : 'Aucun motif noté.'}
              </Callout>
            )}
            {deleted && (
              <Callout tone="info" title={school.deletedAt ? `École supprimée le ${formatDate(school.deletedAt, true)}` : 'École supprimée'}>
                {school.deletionReason ? `Motif interne : ${school.deletionReason}` : 'Aucun motif noté.'}
              </Callout>
            )}
            <Facts items={[
              { label: 'État', value: <Badge tone={statusBadges[school.status].tone}>{statusBadges[school.status].label}</Badge> },
              { label: 'Principal', value: school.principal?.displayName ?? '—' },
              { label: 'Code d’invitation', value: school.inviteCode ? <code className="sc-code">{school.inviteCode}</code> : 'Désactivé' },
              { label: 'Professeurs', value: String(school.teacherCount) },
              { label: 'Élèves', value: String(school.learnerCount) },
              { label: 'Demandes en attente', value: String(school.pendingRequests) },
            ]} />

            <section className="admin-sheet-section" aria-labelledby="sc-presentation">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><PenLine /></span>
                <div><h3 id="sc-presentation">Présentation</h3><p>{`Modifiée ${formatRelative(school.updatedAt)}.`}</p></div>
              </header>
              {editing ? <EditSchoolForm school={school} token={token} onCancel={() => setEditing(false)}
                onSaved={(detail) => done(detail, 'École modifiée.')} /> : (
                <>
                  <p className="sc-description" translate="no">{school.description || 'Aucune description.'}</p>
                  <p className="sc-color"><span className="sc-swatch" style={{ background: schoolColorSwatches[school.color] }} aria-hidden="true" />
                    {`Couleur : ${schoolColorNames[school.color]}`}</p>
                  {canManage && !deleted && (
                    <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}><PenLine size={16} aria-hidden="true" /> Modifier</button>
                  )}
                </>
              )}
            </section>

            <section className="admin-sheet-section" aria-labelledby="sc-teachers">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><UsersRound /></span>
                <div><h3 id="sc-teachers">Professeurs</h3><p>Le principal gère l’école : membres, demandes, code, réglages et référents.</p></div>
              </header>
              {school.teachers.length === 0 ? <p className="admin-hint">Aucun professeur.</p> : (
                <ul className="sc-people" aria-label="Professeurs de l’école">
                  {school.teachers.map((member) => (
                    <li key={member.id}>
                      <Avatar name={member.displayName} src={member.photoUrl} size={36} />
                      <span className="sc-person">
                        <strong translate="no">{member.displayName}</strong>
                        <small>{member.joinedAt ? `Membre depuis le ${formatDate(member.joinedAt)}` : 'Membre'}</small>
                      </span>
                      {member.role === 'principal' ? <Badge tone="violet"><Crown size={12} aria-hidden="true" />Principal</Badge>
                        : canManage && !deleted && (
                          <span className="sc-member-actions">
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPending({ kind: 'principal', member })}
                              aria-label={`Nommer ${member.displayName} principal`}>Nommer principal</button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPending({ kind: 'remove', member })}
                              aria-label={`Retirer ${member.displayName} de l’école`}><UserMinus size={15} aria-hidden="true" /> Retirer</button>
                          </span>
                        )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="admin-sheet-section" aria-labelledby="sc-learners">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><GraduationCap /></span>
                <div><h3 id="sc-learners">Élèves</h3><p>Chaque élève de l’école a un professeur référent, choisi par le principal.</p></div>
              </header>
              {school.learners.length === 0 ? <p className="admin-hint">Aucun élève.</p> : (
                <ul className="sc-people" aria-label="Élèves de l’école">
                  {school.learners.map((member) => (
                    <li key={member.id}>
                      <Avatar name={member.displayName} src={member.photoUrl} size={36} />
                      <span className="sc-person">
                        <strong translate="no">{member.displayName}</strong>
                        <small>{member.referentId ? `Référent : ${names.get(member.referentId) ?? 'professeur hors de l’école'}` : 'Sans référent'}</small>
                      </span>
                      {canManage && !deleted && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPending({ kind: 'remove', member })}
                          aria-label={`Retirer ${member.displayName} de l’école`}><UserMinus size={15} aria-hidden="true" /> Retirer</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="admin-sheet-section" aria-labelledby="sc-teacher-invitations">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><MailPlus /></span>
                <div><h3 id="sc-teacher-invitations">Invitations de professeurs</h3>
                  <p>Envoyées par le principal. Une adresse inconnue ouvre un compte de professeur directement dans l’école ; un professeur déjà inscrit accepte ou refuse l’invitation.</p></div>
              </header>
              <TeacherInvitationList invitations={school.teacherInvitations} />
            </section>

            <section className="admin-sheet-section" aria-labelledby="sc-requests">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><Hourglass /></span>
                <div><h3 id="sc-requests">Demandes en attente</h3><p>Les professeurs de l’école y répondent depuis « Mon école ».</p></div>
              </header>
              {school.requests.length === 0 ? <p className="admin-hint">Aucune demande en attente.</p> : (
                <ul className="sc-people" aria-label="Demandes en attente">
                  {school.requests.map((request) => (
                    <li key={request.memberId}>
                      <Avatar name={request.displayName} src={request.photoUrl} size={36} />
                      <span className="sc-person">
                        <strong translate="no">{request.displayName}</strong>
                        <small>{request.role === 'teacher' ? 'Professeur' : 'Élève'}{request.requestedAt ? ` · ${formatRelative(request.requestedAt)}` : ''}</small>
                        {request.message && <q className="sc-quote" translate="no">{request.message}</q>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="admin-sheet-section" aria-labelledby="sc-settings">
              <header>
                <span className="admin-sheet-icon" aria-hidden="true"><Settings2 /></span>
                <div><h3 id="sc-settings">Réglages</h3><p>Choisis par le principal de l’école.</p></div>
              </header>
              <Facts items={[
                { label: 'Demandes des élèves', value: school.settings.learnerApproval === 'principal' ? 'Acceptées par le principal seul' : 'Acceptées par tout professeur de l’école' },
                { label: 'Code d’invitation', value: school.settings.codeEnabled ? 'Actif' : 'Désactivé' },
                { label: 'Fil de l’école', value: school.settings.wallEnabled ? 'Ouvert' : 'Fermé' },
                { label: 'Messages entre élèves', value: school.settings.peerMessages ? 'Permis (15 ans ou plus)' : 'Fermés' },
                { label: 'Classement', value: school.settings.rankingEnabled ? 'Ouvert' : 'Fermé' },
                { label: 'Recherche d’écoles', value: school.settings.listed ? 'Visible' : 'Masquée' },
              ]} />
            </section>

            {!deleted && (
              <section className="admin-sheet-section is-danger" aria-labelledby="sc-danger">
                <header>
                  <span className="admin-sheet-icon" aria-hidden="true"><KeyRound /></span>
                  <div><h3 id="sc-danger">Suspension et suppression</h3>
                    <p>Suspendue, l’école disparaît de la recherche et ses pages se ferment ; supprimée, ses membres la quittent, leurs comptes restent intacts.</p></div>
                </header>
                {canManage ? (
                  <div className="sc-danger-actions">
                    {school.status === 'active'
                      ? <button type="button" className="btn btn-outline" onClick={() => setPending({ kind: 'suspend' })}><Ban size={16} aria-hidden="true" /> Suspendre l’école</button>
                      : <button type="button" className="btn btn-outline" onClick={() => setPending({ kind: 'reactivate' })}><RotateCcw size={16} aria-hidden="true" /> Réactiver l’école</button>}
                    <button type="button" className="btn btn-danger" onClick={() => setPending({ kind: 'delete' })}><Trash2 size={16} aria-hidden="true" /> Supprimer l’école</button>
                  </div>
                ) : <p className="admin-hint">{manageHint}</p>}
              </section>
            )}
          </div>
        )}
      {school && pending?.kind === 'principal' && (
        <PrincipalDialog school={school} member={pending.member} token={token} onClose={() => setPending(null)}
          onDone={(detail) => done(detail, `${pending.member.displayName} est maintenant principal de l’école.`)} />
      )}
      {school && pending?.kind === 'remove' && (
        <RemoveMemberDialog school={school} member={pending.member} token={token} onClose={() => setPending(null)}
          onDone={(detail) => done(detail, `${pending.member.displayName} ne fait plus partie de l’école.`)} />
      )}
      {school && pending && pending.kind !== 'principal' && pending.kind !== 'remove' && (
        <StatusDialog school={school} kind={pending.kind} token={token} onClose={() => setPending(null)}
          onDone={(detail, message) => done(detail, message)} />
      )}
    </Drawer>
  );
}

/** Nom, description et couleur ; seuls les champs changés partent (« Indiquez le nom, la description ou la couleur. »). */
function EditSchoolForm({ school, token, onCancel, onSaved }: {
  school: AdminSchoolDetail; token: string; onCancel: () => void; onSaved: (detail: AdminSchoolDetail) => void;
}) {
  const [name, setName] = useState(school.name);
  const [description, setDescription] = useState(school.description);
  const [color, setColor] = useState<SchoolColor>(school.color);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const cleanName = name.replace(/\s+/g, ' ').trim();
    const length = [...cleanName].length;
    if (length < SCHOOL_LIMITS.nameMin || length > SCHOOL_LIMITS.nameMax) { setError('Le nom de l’école doit contenir entre 3 et 80 caractères.'); return; }
    const change = {
      ...(cleanName !== school.name ? { name: cleanName } : {}),
      ...(description.trim() !== school.description ? { description: description.trim() } : {}),
      ...(color !== school.color ? { color } : {}),
    };
    if (Object.keys(change).length === 0) { onCancel(); return; }
    setBusy(true);
    setError('');
    try {
      onSaved(await updateAdminSchool(token, school.id, change));
    } catch (problem) {
      setError(getError(problem));
      setBusy(false);
    }
  }

  return (
    <form className="admin-form" onSubmit={submit} noValidate>
      <Field label="Nom de l’école" counter={{ value: name.length, max: SCHOOL_LIMITS.nameMax }}>
        {(control) => (
          <input ref={first} {...control} className="kit-control" value={name} maxLength={SCHOOL_LIMITS.nameMax} onChange={(event) => setName(event.target.value)} />
        )}
      </Field>
      <TextAreaField label="Description" rows={4} maxRows={10} value={description} maxLength={SCHOOL_LIMITS.descriptionMax} showCount
        onChange={(event) => setDescription(event.target.value)} />
      <fieldset className="sc-colors">
        <legend className="admin-field-label">Couleur principale</legend>
        {schoolColors.map((value) => (
          <label key={value} className={`sc-color-choice${color === value ? ' is-selected' : ''}`}>
            <input type="radio" name="sc-color" value={value} checked={color === value} onChange={() => setColor(value)} />
            <span className="sc-swatch" style={{ background: schoolColorSwatches[value] }} aria-hidden="true" />
            {schoolColorNames[value]}
          </label>
        ))}
      </fieldset>
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      <div className="admin-confirm-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </form>
  );
}

const statusTexts = {
  suspend: {
    title: 'Suspendre l’école ?', action: 'Suspendre l’école', done: 'École suspendue.', reasonLabel: 'Motif (interne, obligatoire)', required: true,
    points: [
      'L’école n’apparaît plus dans la recherche et ses pages répondent « Cette école est suspendue » à ses membres.',
      'Ses professeurs ne voient plus que les élèves dont ils sont les référents.',
      'Vous pourrez la réactiver à tout moment.',
    ],
  },
  reactivate: {
    title: 'Réactiver l’école ?', action: 'Réactiver l’école', done: 'École réactivée.', reasonLabel: 'Motif (interne, facultatif)', required: false,
    points: ['L’école réapparaît dans la recherche et ses membres retrouvent ses pages.'],
  },
  delete: {
    title: 'Supprimer l’école ?', action: 'Supprimer l’école', done: 'École supprimée.', reasonLabel: 'Motif (interne, obligatoire)', required: true,
    points: [
      'Tous les membres quittent l’école et les demandes en attente sont refusées.',
      'Les comptes restent intacts : chaque élève garde son professeur référent, comme élève personnel.',
      'La fiche de l’école reste consultable ici. La suppression ne s’annule pas.',
    ],
  },
} as const;

/** Suspendre, réactiver ou supprimer : motif (obligatoire sauf pour réactiver), confirmation explicite pour supprimer. */
function StatusDialog({ school, kind, token, onClose, onDone }: {
  school: AdminSchoolDetail; kind: 'suspend' | 'reactivate' | 'delete'; token: string; onClose: () => void;
  onDone: (detail: AdminSchoolDetail, message: string) => void;
}) {
  const texts = statusTexts[kind];
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (texts.required && !reason.trim()) { setError('Indiquez le motif.'); return; }
    setBusy(true);
    setError('');
    try {
      const detail = kind === 'suspend' ? await suspendSchool(token, school.id, reason.trim())
        : kind === 'reactivate' ? await reactivateSchool(token, school.id, reason.trim())
        : await deleteSchool(token, school.id, reason.trim());
      onDone(detail, texts.done);
    } catch (problem) {
      setError(getError(problem));
      setBusy(false);
    }
  }

  return (
    <Dialog title={texts.title} onClose={onClose}>
      <form className="admin-confirm" onSubmit={submit} noValidate>
        <p className="sc-dialog-school"><Building2 size={16} aria-hidden="true" /><strong translate="no">{school.name}</strong></p>
        <ul className="sc-points">{texts.points.map((point) => <li key={point}>{point}</li>)}</ul>
        <label>{texts.reasonLabel}
          <textarea rows={3} value={reason} maxLength={SCHOOL_LIMITS.reasonMax} onChange={(event) => setReason(event.target.value)}
            placeholder="Visible de l’administration seulement" />
        </label>
        {kind === 'delete' && (
          <label className="sc-confirm-check">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            Je confirme la suppression définitive de cette école
          </label>
        )}
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="admin-confirm-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Annuler</button>
          <button type="submit" className={`btn ${kind === 'delete' ? 'btn-danger' : 'btn-primary'}`} disabled={busy || (kind === 'delete' && !confirmed)}>
            {busy ? 'Un instant…' : texts.action}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Retrait d'un professeur ou d'un élève par l'administration (EVO-104) : motif obligatoire, jamais le principal. Les élèves
 * d'un professeur retiré restent dans l'école et le principal devient leur référent.
 */
function RemoveMemberDialog({ school, member, token, onClose, onDone }: {
  school: AdminSchoolDetail; member: SchoolMember; token: string; onClose: () => void; onDone: (detail: AdminSchoolDetail) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const teacher = member.role !== 'learner';
  const kept = school.learners.filter((learner) => learner.referentId === member.id).length;
  const principal = school.principal?.displayName ?? 'le principal';
  const points = teacher ? [
    kept > 1 ? `Ses ${kept} élèves restent dans l’école ; ${principal} devient leur professeur.`
      : kept === 1 ? `Son élève reste dans l’école ; ${principal} devient son professeur.` : 'Aucun élève de l’école ne l’a pour référent.',
    `${member.displayName} garde son compte et ses élèves personnels ; le principal et les élèves concernés sont prévenus.`,
  ] : [
    `${member.displayName} quitte l’école : camarades, fil et classement ne lui sont plus ouverts.`,
    'Son compte, son parcours et son historique restent intacts.',
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!reason.trim()) { setError('Indiquez le motif.'); return; }
    setBusy(true);
    setError('');
    try {
      onDone(await removeAdminSchoolMember(token, school.id, member.id, reason.trim()));
    } catch (problem) {
      setError(getError(problem));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Retirer ${member.displayName} de l’école ?`} onClose={onClose}>
      <form className="admin-confirm" onSubmit={submit} noValidate>
        <p className="sc-dialog-school"><Building2 size={16} aria-hidden="true" /><strong translate="no">{school.name}</strong></p>
        <ul className="sc-points">{points.map((point) => <li key={point}>{point}</li>)}</ul>
        <label>Motif (interne, obligatoire)
          <textarea rows={3} value={reason} maxLength={SCHOOL_LIMITS.reasonMax} onChange={(event) => setReason(event.target.value)}
            placeholder="Visible de l’administration seulement" />
        </label>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="admin-confirm-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Annuler</button>
          <button type="submit" className="btn btn-danger" disabled={busy}>
            <UserMinus size={16} aria-hidden="true" /> {busy ? 'Un instant…' : 'Retirer de l’école'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Nouveau principal : un professeur actif de l'école ; l'ancien principal reste professeur de l'école. */
function PrincipalDialog({ school, member, token, onClose, onDone }: {
  school: AdminSchoolDetail; member: SchoolMember; token: string; onClose: () => void; onDone: (detail: AdminSchoolDetail) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onDone(await changeSchoolPrincipal(token, school.id, member.id));
    } catch (problem) {
      setError(getError(problem));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Nommer ${member.displayName} principal ?`} onClose={onClose}>
      <div className="admin-confirm">
        <ul className="sc-points">
          <li>{`${member.displayName} gère désormais l’école : membres, demandes, code, réglages et référents.`}</li>
          <li>{school.principal ? `${school.principal.displayName} reste professeur de l’école.` : 'L’école n’avait plus de principal.'}</li>
        </ul>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="admin-confirm-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Annuler</button>
          <button type="button" className="btn btn-primary" onClick={() => void confirm()} disabled={busy}>
            <Crown size={16} aria-hidden="true" /> {busy ? 'Un instant…' : 'Nommer principal'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
