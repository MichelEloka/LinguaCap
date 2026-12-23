/**
 * « Mon école » côté professeur (EVO-098, EVO-099) : présentation (nom, description, couleur, logo), code d'invitation,
 * professeurs et élèves (référents), demandes d'adhésion, réglages du principal, départ de l'école. Le principal seul
 * modifie l'école, ses réglages, son code, ses membres et les référents ; tout professeur répond aux demandes d'élèves
 * si l'école le permet (`learnerApproval`).
 * Vague 2 (EVO-103, EVO-104) : le principal invite des professeurs par e-mail (onglet « Membres ») ; un professeur qui
 * part, ou que le principal retire, laisse ses élèves dans l'école, confiés au principal (il en est averti).
 */
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Check, Copy, Crown, Eye, Handshake, ImagePlus, Inbox, KeyRound, LogOut, Mail, MailPlus, Palette, PencilLine, RefreshCw, RotateCw, School, Send,
  Settings2, Trash2, UserMinus, UserRound, UsersRound, X,
} from 'lucide-react';
import { Badge, Dialog, EmptyState } from '../../components/ui';
import { Avatar, Callout, Card, Segmented, useToast } from '../../design/kit';
import { SubmitButton, TextAreaField, TextField } from '../../design/kit-form';
import { applyPalette, schoolColorNames, schoolColors, schoolColorSwatches, type SchoolColor } from '../../design/palette';
import { requestApi, type Profile } from '../../integration/api';
import { useLive } from '../../integration/live';
import {
  answerSchoolRequest, cancelTeacherInvitation, changeReferent, changeSchoolSettings, fetchTeacherInvitations, formatInviteCode, inviteTeacher,
  learnerApprovalLabels, leaveSchool, passPrincipalRole, regenerateInviteCode, removeSchoolMember, resendTeacherInvitation, setSchoolLogo,
  teacherInvitationKindLabels, teacherInvitationLimits, teacherInvitationStatusLabels, teacherLeaveText, updateSchool, type LearnerApproval,
  type SchoolDetail, type SchoolMember, type SchoolRequest, type SchoolSettings, type SchoolTeacherInvitation, type TeacherInvitationStatus,
} from '../../integration/schools';
import { depositPhoto } from '../profile/profile-model';
import { errorText, sinceMoment } from '../exchanges/common';
import { ConfirmDialog, memberCounts, MessageDialog, refreshProfile, RoleBadge, SchoolMark } from './school-parts';

type Change = (detail: SchoolDetail | null) => void;
const isPrincipal = (school: SchoolDetail) => school.me?.role === 'principal';

// ---------------------------------------------------------------------------------------------------------------------
// Présentation
// ---------------------------------------------------------------------------------------------------------------------

function IdentityCard({ token, school, onChange }: { token: string; school: SchoolDetail; onChange: Change }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(school.name);
  const [description, setDescription] = useState(school.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const principal = isPrincipal(school);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const change: { name?: string; description?: string } = {};
      if (name.trim() !== school.name) change.name = name.trim();
      if (description.trim() !== school.description) change.description = description.trim();
      if (change.name !== undefined || change.description !== undefined) {
        onChange(await updateSchool(token, school.id, change));
        if (change.name !== undefined) refreshProfile();
        toast('Présentation enregistrée.');
      }
      setEditing(false);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Présentation" icon={<UsersRound size={18} />}
      action={principal && !editing ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setName(school.name); setDescription(school.description); setEditing(true); }}>
        <PencilLine size={15} aria-hidden="true" /> Modifier</button> : undefined}>
      {editing ? (
        <form className="sc-form" onSubmit={(event) => void save(event)}>
          <TextField label="Nom de l’école" value={name} required minLength={3} maxLength={80} icon={<School size={17} />}
            counter={{ value: [...name].length, max: 80 }} onChange={(event) => setName(event.target.value)} />
          <TextAreaField label="Présentation" value={description} maxLength={1000} rows={5} maxRows={12}
            counter={{ value: [...description].length, max: 1000 }} onChange={(event) => setDescription(event.target.value)} />
          {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
          <div className="sc-row">
            <SubmitButton busy={busy} icon={<Check size={16} aria-hidden="true" />}>Enregistrer</SubmitButton>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(false)}>Annuler</button>
          </div>
        </form>
      ) : (
        <>
          <div className="sc-identity">
            <SchoolMark school={school} size={56} />
            <span className="sc-identity-text">
              <h2>{school.name}</h2>
              <p>{memberCounts(school)}</p>
              {school.principal && <p>Principal : <span translate="no">{school.principal.displayName}</span></p>}
            </span>
          </div>
          <p className={`sc-description${school.description ? '' : ' is-empty'}`} translate={school.description ? 'no' : undefined}>
            {school.description || 'Aucune présentation pour le moment.'}
          </p>
        </>
      )}
    </Card>
  );
}

function InviteCodeCard({ token, school, onChange }: { token: string; school: SchoolDetail; onChange: Change }) {
  const [renewing, setRenewing] = useState(false);
  const toast = useToast();
  const code = school.inviteCode;
  async function copy() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(formatInviteCode(code));
      toast('Code copié.');
    } catch {
      toast('Copie impossible : sélectionnez le code pour le copier.', 'warning');
    }
  }
  return (
    <Card title="Code d’invitation" icon={<KeyRound size={18} />}
      description="Donnez ce code à vos élèves : ils rejoignent l’école sans attendre d’acceptation, avec le principal pour référent s’ils n’en ont pas.">
      {code ? (
        <div className="sc-code">
          <output aria-label="Code d’invitation" translate="no">{formatInviteCode(code)}</output>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void copy()}><Copy size={15} aria-hidden="true" /> Copier</button>
          {isPrincipal(school) && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRenewing(true)}><RefreshCw size={15} aria-hidden="true" /> Nouveau code</button>
          )}
        </div>
      ) : <p className="sc-hint">Le code d’invitation est désactivé dans les réglages de l’école.</p>}
      {renewing && (
        <ConfirmDialog title="Nouveau code d’invitation" confirm="Créer un nouveau code" onClose={() => setRenewing(false)}
          onConfirm={async () => { onChange(await regenerateInviteCode(token, school.id)); toast('Nouveau code créé.'); }}>
          <p>L’ancien code ne fonctionnera plus. Les élèves déjà entrés restent dans l’école.</p>
        </ConfirmDialog>
      )}
    </Card>
  );
}

function ColorCard({ token, school, onChange }: { token: string; school: SchoolDetail; onChange: Change }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  async function choose(color: SchoolColor) {
    if (busy || color === school.color) return;
    // La couleur s'applique tout de suite à l'espace ; elle revient en arrière si l'enregistrement échoue.
    applyPalette(color);
    setBusy(true);
    setError('');
    try {
      onChange(await updateSchool(token, school.id, { color }));
      refreshProfile();
      toast('Couleur de l’école enregistrée.');
    } catch (failure) {
      applyPalette(school.color);
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Couleur de l’école" icon={<Palette size={18} />}
      description="Elle remplace le vert de LinguaKlar dans l’espace de tous les membres de l’école. Les pages publiques restent en vert.">
      <fieldset className="sc-colors" disabled={busy}>
        <legend className="sr-only">Couleur de l’école</legend>
        {schoolColors.map((color) => (
          <label key={color} className="sc-color">
            <input type="radio" name="school-color" value={color} checked={school.color === color} onChange={() => void choose(color)} />
            <span className="sc-swatch" style={{ background: schoolColorSwatches[color] }} aria-hidden="true" />
            {schoolColorNames[color]}
          </label>
        ))}
      </fieldset>
      <div className="sc-preview" aria-label="Aperçu de la couleur">
        <span className="btn btn-primary btn-sm" aria-hidden="true">Bouton principal</span>
        <Badge tone="green">Pastille</Badge>
        <span className="sc-hint">Aperçu : l’espace entier prend cette couleur.</span>
      </div>
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
    </Card>
  );
}

const LOGO_TYPES = ['image/jpeg', 'image/png'] as const;
const LOGO_MAX_BYTES = 512 * 1024;

function LogoCard({ token, school, onChange }: { token: string; school: SchoolDetail; onChange: Change }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const toast = useToast();
  useEffect(() => () => abort.current?.abort(), []);

  async function send(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const type = LOGO_TYPES.find((item) => item === file.type);
    if (!type || file.size > LOGO_MAX_BYTES) { setError('Le logo doit être une image JPEG ou PNG de 512 Ko au plus.'); return; }
    abort.current?.abort();
    abort.current = new AbortController();
    setBusy(true);
    setError('');
    try {
      const detail = await depositPhoto(token, file, type, (step, progress) => {
        setStatus(step === 'upload' ? `Envoi du logo… ${progress ?? 0} %` : step === 'finalize' ? 'Vérification de l’image…' : 'Préparation…');
      }, abort.current.signal, (finalized) => setSchoolLogo(token, school.id, finalized.id));
      onChange(detail);
      refreshProfile();
      toast('Logo enregistré.');
    } catch (failure) {
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) setError(errorText(failure));
    } finally {
      setBusy(false);
      setStatus('');
    }
  }

  return (
    <Card title="Logo" icon={<ImagePlus size={18} />}
      description="Affiché à côté de LinguaKlar pour les membres de l’école. Image JPEG ou PNG, carrée de préférence, 512 Ko au plus.">
      <div className="sc-logo-row">
        <SchoolMark school={school} size={64} />
        <span className="btn btn-outline btn-sm sc-file">
          <ImagePlus size={15} aria-hidden="true" /> {school.logoUrl ? 'Changer le logo' : 'Ajouter un logo'}
          <input type="file" accept="image/jpeg,image/png" disabled={busy} aria-label={school.logoUrl ? 'Changer le logo' : 'Ajouter un logo'}
            onChange={(event) => void send(event)} />
        </span>
        {school.logoUrl && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRemoving(true)}><Trash2 size={15} aria-hidden="true" /> Retirer le logo</button>
        )}
      </div>
      {status && <p className="sc-hint" role="status">{status}</p>}
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      {removing && (
        <ConfirmDialog title="Retirer le logo" confirm="Retirer le logo" danger onClose={() => setRemoving(false)}
          onConfirm={async () => { onChange(await setSchoolLogo(token, school.id, null)); refreshProfile(); toast('Logo retiré.'); }}>
          <p>L’initiale de l’école remplacera le logo.</p>
        </ConfirmDialog>
      )}
    </Card>
  );
}

/** Élèves de l'école dont ce professeur est le référent (ils restent dans l'école s'il part). */
const learnersOf = (school: SchoolDetail, teacherId: string) => (school.learners ?? []).filter((learner) => learner.referentId === teacherId).length;

/**
 * Départ d'un membre : professeur (règles du principal ; ses élèves restent, confiés au principal) ou élève. Un élève dont
 * le professeur enseigne dans l'école ne la quitte qu'en mettant fin à cet accompagnement, depuis « Mon contrat » (EVO-103).
 */
export function LeaveCard({ token, school, viewer, onChange }: {
  token: string; school: SchoolDetail; viewer: Pick<Profile, 'id' | 'teacherId'>; onChange: Change;
}) {
  const [leaving, setLeaving] = useState(false);
  const toast = useToast();
  const principal = isPrincipal(school);
  const learner = school.me?.role === 'learner';
  const alone = (school.teachers ?? []).length <= 1;
  const ownTeacher = learner && viewer.teacherId ? (school.teachers ?? []).find((teacher) => teacher.id === viewer.teacherId) ?? null : null;
  const kept = learner ? 0 : learnersOf(school, viewer.id);

  if (ownTeacher) {
    return (
      <Card title="Quitter l’école" icon={<LogOut size={18} />}
        description={`Votre professeur, ${ownTeacher.displayName}, enseigne dans l’école : vous en faites partie tant qu’il vous accompagne.`}>
        <p className="sc-hint">Pour quitter l’école, mettez d’abord fin à l’accompagnement de votre professeur, dans « Mon contrat ». Vous sortirez alors de l’école et poursuivrez en autonomie.</p>
        <div className="sc-row">
          <Link className="btn btn-outline" to="/espace/contrat"><Handshake size={16} aria-hidden="true" /> Ouvrir Mon contrat</Link>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Quitter l’école" icon={<LogOut size={18} />}
      description={learner
        ? 'Vous ne verrez plus vos camarades, le classement ni le fil.'
        : principal
          ? alone ? 'Vous êtes le seul professeur : en partant, vous supprimez l’école.' : 'Transmettez d’abord votre rôle de principal à un autre professeur de l’école (onglet « Membres »).'
          : teacherLeaveText(kept)}>
      <div className="sc-row">
        <button type="button" className="btn btn-outline" disabled={principal && !alone} onClick={() => setLeaving(true)}>
          <LogOut size={16} aria-hidden="true" /> {principal && alone ? 'Quitter et supprimer l’école' : 'Quitter l’école'}
        </button>
      </div>
      {leaving && (
        <ConfirmDialog title="Quitter l’école" confirm="Quitter l’école" danger onClose={() => setLeaving(false)}
          onConfirm={async () => {
            const result = await leaveSchool(token, school.id);
            toast(result.schoolDeleted ? 'Vous avez quitté l’école, qui est supprimée.' : 'Vous avez quitté l’école.');
            refreshProfile();
            onChange(null);
          }}>
          <p>{principal && alone ? `${school.name} sera supprimée, avec son fil.` : `Vous ne ferez plus partie de ${school.name}.`}</p>
          {!learner && !(principal && alone) && kept > 0 && <Callout tone="info">{teacherLeaveText(kept)}</Callout>}
        </ConfirmDialog>
      )}
    </Card>
  );
}

export function TeacherPresentation({ token, school, viewer, onChange }: {
  token: string; school: SchoolDetail; viewer: Pick<Profile, 'id' | 'teacherId'>; onChange: Change;
}) {
  const principal = isPrincipal(school);
  return (
    <div className="sc-grid">
      <div className="sc-col">
        <IdentityCard key={`${school.name}|${school.description}`} token={token} school={school} onChange={onChange} />
        {principal && <ColorCard token={token} school={school} onChange={onChange} />}
      </div>
      <div className="sc-col">
        <InviteCodeCard token={token} school={school} onChange={onChange} />
        {principal && <LogoCard token={token} school={school} onChange={onChange} />}
        <LeaveCard token={token} school={school} viewer={viewer} onChange={onChange} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Membres
// ---------------------------------------------------------------------------------------------------------------------

type MemberAction = { kind: 'principal' | 'remove'; member: SchoolMember };

export function TeacherMembers({ token, school, onChange }: { token: string; school: SchoolDetail; onChange: Change }) {
  const [action, setAction] = useState<MemberAction | null>(null);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const toast = useToast();
  const principal = isPrincipal(school);
  const teachers = school.teachers ?? [];
  const learners = school.learners ?? [];
  const teacherName = (id: string | null) => teachers.find((teacher) => teacher.id === id)?.displayName ?? null;

  // « Voir la fiche » : seulement pour les élèves que ce professeur suit déjà (liste « Mes élèves »).
  useEffect(() => {
    let active = true;
    requestApi<{ id?: unknown }[]>('/learners', token)
      .then((rows) => { if (active) setMine(new Set((Array.isArray(rows) ? rows : []).map((row) => String(row.id)))); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [token]);

  async function referent(learner: SchoolMember, teacherId: string) {
    setError('');
    try {
      onChange(await changeReferent(token, school.id, learner.id, teacherId));
      toast(`Référent de ${learner.displayName} : ${teacherName(teacherId) ?? ''}`.trim());
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return (
    <div className="sc-grid">
      <div className="sc-col">
      <Card title="Professeurs" icon={<UsersRound size={18} />} description={teachers.length > 1 ? `${teachers.length} professeurs` : '1 professeur'}>
        <ul className="sc-people" aria-label="Professeurs de l’école">
          {teachers.map((teacher) => (
            <li key={teacher.id} className="sc-person">
              <Avatar name={teacher.displayName} src={teacher.photoUrl} id={teacher.id} size={36} />
              <span className="sc-person-main">
                <strong translate="no">{teacher.displayName}</strong>
                {teacher.joinedAt && <small>Membre · <time dateTime={teacher.joinedAt}>{sinceMoment(teacher.joinedAt)}</time></small>}
              </span>
              <span className="sc-person-actions">
                {/* « Professeur » va de soi dans cette liste : seul le principal porte une pastille (EVO-150). */}
                {teacher.role === 'principal' && <RoleBadge role={teacher.role} />}
                {principal && teacher.role !== 'principal' && (
                  <>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAction({ kind: 'principal', member: teacher })}
                      aria-label={`Transmettre le rôle de principal à ${teacher.displayName}`}><Crown size={15} aria-hidden="true" /> Nommer principal</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAction({ kind: 'remove', member: teacher })}
                      aria-label={`Retirer ${teacher.displayName} de l’école`}><UserMinus size={15} aria-hidden="true" /> Retirer</button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {principal && <TeacherInvitations token={token} school={school} />}
      </div>
      <Card title="Élèves" icon={<UsersRound size={18} />}
        description={principal ? 'Chaque élève a un professeur référent dans l’école ; vous pouvez le changer.' : 'Chaque élève a un professeur référent dans l’école.'}>
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        {learners.length ? (
          <ul className="sc-people is-stacked" aria-label="Élèves de l’école">
            {learners.map((learner) => (
              <li key={learner.id} className="sc-person">
                <Avatar name={learner.displayName} src={learner.photoUrl} id={learner.id} size={36} />
                <span className="sc-person-main">
                  <strong translate="no">{learner.displayName}</strong>
                  <small>Référent : <span translate="no">{teacherName(learner.referentId) ?? 'aucun'}</span></small>
                </span>
                <span className="sc-person-actions">
                  {principal && (
                    <label className="sr-only" htmlFor={`sc-referent-${learner.id}`}>{`Référent de ${learner.displayName}`}</label>
                  )}
                  {principal && (
                    <select id={`sc-referent-${learner.id}`} value={learner.referentId ?? ''} onChange={(event) => void referent(learner, event.target.value)}>
                      {!learner.referentId && <option value="" disabled>Choisir un référent</option>}
                      {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.displayName}</option>)}
                    </select>
                  )}
                  {mine.has(learner.id) && (
                    <Link className="btn btn-ghost btn-sm" to={`/espace/eleves/${learner.id}`}><Eye size={15} aria-hidden="true" /> Voir la fiche</Link>
                  )}
                  {principal && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAction({ kind: 'remove', member: learner })}
                      aria-label={`Retirer ${learner.displayName} de l’école`}><UserMinus size={15} aria-hidden="true" /> Retirer</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="sc-hint">Aucun élève pour le moment : partagez le code d’invitation ou invitez vos élèves.</p>}
      </Card>
      {action?.kind === 'principal' && (
        <ConfirmDialog title="Transmettre le rôle de principal" confirm="Transmettre le rôle" onClose={() => setAction(null)}
          onConfirm={async () => {
            onChange(await passPrincipalRole(token, school.id, action.member.id));
            refreshProfile();
            toast(`${action.member.displayName} est désormais principal de l’école.`);
          }}>
          <p>{`${action.member.displayName} deviendra principal : il réglera l’école, ses membres et ses référents. Vous resterez professeur de l’école.`}</p>
        </ConfirmDialog>
      )}
      {action?.kind === 'remove' && (
        <ConfirmDialog title="Retirer de l’école" confirm="Retirer" danger onClose={() => setAction(null)}
          onConfirm={async () => {
            onChange(await removeSchoolMember(token, school.id, action.member.id));
            toast(`${action.member.displayName} ne fait plus partie de l’école.`);
          }}>
          <p>{action.member.role === 'learner'
            ? `${action.member.displayName} quittera l’école, son fil et son classement.`
            : `${action.member.displayName} quittera l’école.`}</p>
          {action.member.role !== 'learner' && <Callout tone="info">{teacherLeaveText(learnersOf(school, action.member.id), 'other', action.member.displayName)}</Callout>}
        </ConfirmDialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Invitations de professeurs (principal, EVO-104)
// ---------------------------------------------------------------------------------------------------------------------

const invitationTones: Record<TeacherInvitationStatus, 'green' | 'amber' | 'neutral' | 'red'> = {
  pending: 'amber', accepted: 'green', declined: 'neutral', cancelled: 'neutral', expired: 'neutral',
};
const invitationDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
const dayOf = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? invitationDate.format(new Date(iso)) : '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** État d'une invitation en une ligne : envoyée, échéance ou décision. */
function invitationLine(invitation: SchoolTeacherInvitation) {
  const kind = teacherInvitationKindLabels[invitation.kind];
  if (invitation.status === 'pending') return `${kind} · à accepter avant le ${dayOf(invitation.expiresAt)}`;
  if (invitation.status === 'expired') return `${kind} · expirée le ${dayOf(invitation.expiresAt)}`;
  return invitation.decidedAt ? `${kind} · ${teacherInvitationStatusLabels[invitation.status].toLowerCase()} le ${dayOf(invitation.decidedAt)}` : kind;
}

/** Fenêtre « Inviter un professeur » : adresse et nom affiché, avec ce qui se passe selon l'adresse. */
function InviteTeacherDialog({ token, school, onClose, onSent }: {
  token: string; school: SchoolDetail; onClose: () => void; onSent: (invitation: SchoolTeacherInvitation) => void;
}) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.replace(/\s+/g, ' ').trim();
    if (!EMAIL.test(email.trim()) || email.trim().length > teacherInvitationLimits.emailMax) { setError('Indiquez une adresse e-mail valide.'); return; }
    if ([...cleanName].length < teacherInvitationLimits.nameMin || [...cleanName].length > teacherInvitationLimits.nameMax) {
      setError('Le nom affiché doit contenir entre 2 et 80 caractères.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      onSent(await inviteTeacher(token, school.id, email, cleanName));
      onClose();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Inviter un professeur" onClose={onClose}>
      <form className="sc-form" onSubmit={(event) => void submit(event)} noValidate>
        <ul className="sc-points">
          <li>{`Adresse nouvelle sur LinguaKlar : le compte du professeur s’ouvre directement dans ${school.name}, sans validation d’inscription. L’équipe LinguaKlar en est prévenue.`}</li>
          <li>Professeur déjà inscrit : il reçoit l’invitation dans LinguaKlar et par e-mail, puis l’accepte ou la refuse. Ses élèves le suivent dans l’école.</li>
          <li>{`L’invitation expire au bout de ${teacherInvitationLimits.days} jours.`}</li>
        </ul>
        <TextField label="Adresse e-mail" type="email" inputMode="email" value={email} maxLength={teacherInvitationLimits.emailMax} autoComplete="off"
          spellCheck={false} icon={<Mail size={17} />} placeholder="prenom.nom@exemple.fr" onChange={(event) => setEmail(event.target.value)} />
        <TextField label="Nom affiché" value={name} maxLength={teacherInvitationLimits.nameMax} autoComplete="off" placeholder="Prénom Nom"
          icon={<UserRound size={17} />} onChange={(event) => setName(event.target.value)} />
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
        <div className="sc-row is-end">
          <button type="button" className="btn btn-outline" onClick={onClose}>Annuler</button>
          <SubmitButton busy={busy} busyLabel="Envoi…" icon={<Send size={16} aria-hidden="true" />}>Envoyer l’invitation</SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}

/** Invitations de professeurs envoyées par le principal : état, renvoi et annulation. */
function TeacherInvitations({ token, school }: { token: string; school: SchoolDetail }) {
  const live = useLive<SchoolTeacherInvitation[]>(`school:teacher-invitations:${school.id}`, () => fetchTeacherInvitations(token, school.id),
    { kinds: ['school'] });
  const [inviting, setInviting] = useState(false);
  const [cancelling, setCancelling] = useState<SchoolTeacherInvitation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const toast = useToast();
  const invitations = live.data ?? [];
  const replace = (next: SchoolTeacherInvitation) => live.mutate((current) => {
    const list = current ?? [];
    return list.some((item) => item.id === next.id) ? list.map((item) => (item.id === next.id ? next : item)) : [next, ...list];
  });

  async function resend(invitation: SchoolTeacherInvitation) {
    setBusy(invitation.id);
    setError('');
    try {
      replace(await resendTeacherInvitation(token, school.id, invitation.id));
      toast(`Invitation renvoyée à ${invitation.email}.`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="Invitations de professeurs" icon={<MailPlus size={18} />}
      description="Invitez un professeur par son adresse e-mail. Nouvelle adresse : son compte s’ouvre directement dans l’école. Professeur déjà inscrit : il accepte l’invitation."
      action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setInviting(true)}><MailPlus size={15} aria-hidden="true" /> Inviter un professeur</button>}>
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      {live.error && !live.data ? <p className="sc-hint" role="status">{errorText(live.error)}</p>
        : invitations.length ? (
          <ul className="sc-people" aria-label="Invitations envoyées">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="sc-person">
                <Avatar name={invitation.teacher?.displayName ?? invitation.displayName} src={invitation.teacher?.photoUrl ?? null} id={invitation.teacher?.id ?? invitation.id} size={36} />
                <span className="sc-person-main">
                  <strong translate="no">{invitation.teacher?.displayName ?? invitation.displayName}</strong>
                  <small translate="no">{invitation.email}</small>
                  <small>{invitationLine(invitation)}</small>
                </span>
                <span className="sc-person-actions">
                  <Badge tone={invitationTones[invitation.status]}>{teacherInvitationStatusLabels[invitation.status]}</Badge>
                  {(invitation.status === 'pending' || invitation.status === 'expired') && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy === invitation.id} onClick={() => void resend(invitation)}
                      aria-label={`Renvoyer l’invitation à ${invitation.email}`}><RotateCw size={15} aria-hidden="true" /> Renvoyer</button>
                  )}
                  {invitation.status === 'pending' && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCancelling(invitation)}
                      aria-label={`Annuler l’invitation à ${invitation.email}`}><X size={15} aria-hidden="true" /> Annuler</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : live.data ? <p className="sc-hint">Aucune invitation pour le moment.</p> : null}
      {inviting && (
        <InviteTeacherDialog token={token} school={school} onClose={() => setInviting(false)}
          onSent={(invitation) => {
            replace(invitation);
            toast(invitation.kind === 'existing_teacher'
              ? `Invitation envoyée à ${invitation.displayName} : elle l’attend dans LinguaKlar.`
              : `Invitation envoyée à ${invitation.email} : son compte s’ouvrira dans l’école.`);
          }} />
      )}
      {cancelling && (
        <ConfirmDialog title="Annuler l’invitation" confirm="Annuler l’invitation" danger onClose={() => setCancelling(null)}
          onConfirm={async () => {
            replace(await cancelTeacherInvitation(token, school.id, cancelling.id));
            toast('Invitation annulée.');
          }}>
          <p>{`L’invitation de ${cancelling.displayName} (${cancelling.email}) ne pourra plus être acceptée. Vous pourrez l’inviter de nouveau.`}</p>
        </ConfirmDialog>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Demandes
// ---------------------------------------------------------------------------------------------------------------------

export function TeacherRequests({ token, school, onChange }: { token: string; school: SchoolDetail; onChange: Change }) {
  const [answering, setAnswering] = useState<{ request: SchoolRequest; decision: 'accept' | 'refuse' } | null>(null);
  const toast = useToast();
  const requests = school.requests ?? [];
  const principalOnly = school.settings?.learnerApproval === 'principal' && !isPrincipal(school);
  return (
    <Card title="Demandes d’adhésion" icon={<Inbox size={18} />}
      description={principalOnly ? 'Dans cette école, le principal répond aux demandes des élèves.' : 'Acceptez ou refusez, avec un message si vous le souhaitez : la personne est prévenue.'}>
      {requests.length ? (
        <ul className="sc-people is-stacked" aria-label="Demandes en attente">
          {requests.map((request) => (
            <li key={request.memberId} className="sc-person">
              <Avatar name={request.displayName} src={request.photoUrl} id={request.memberId} size={36} />
              <span className="sc-person-main">
                <strong translate="no">{request.displayName}</strong>
                <small>{request.role === 'teacher' ? 'Professeur' : 'Élève'}{request.requestedAt && <> · <time dateTime={request.requestedAt}>{sinceMoment(request.requestedAt)}</time></>}</small>
                {request.message && <p className="sc-message" translate="no">{request.message}</p>}
              </span>
              <span className="sc-person-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setAnswering({ request, decision: 'accept' })}
                  aria-label={`Accepter la demande de ${request.displayName}`}><Check size={15} aria-hidden="true" /> Accepter</button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setAnswering({ request, decision: 'refuse' })}
                  aria-label={`Refuser la demande de ${request.displayName}`}><X size={15} aria-hidden="true" /> Refuser</button>
              </span>
            </li>
          ))}
        </ul>
      ) : <EmptyState title="Aucune demande en attente" description="Les demandes d’adhésion à l’école apparaîtront ici." icon={<Inbox size={26} />} />}
      {answering && (
        <MessageDialog key={`${answering.request.memberId}-${answering.decision}`} onClose={() => setAnswering(null)}
          title={answering.decision === 'accept' ? 'Accepter la demande' : 'Refuser la demande'}
          confirm={answering.decision === 'accept' ? 'Accepter' : 'Refuser'} danger={answering.decision === 'refuse'}
          placeholder={answering.decision === 'accept' ? 'Un mot de bienvenue (facultatif).' : 'La raison du refus (facultatif).'}
          intro={answering.decision === 'accept'
            ? answering.request.role === 'learner' ? `${answering.request.displayName} entrera dans l’école ; s’il n’a pas de professeur référent, ce sera vous.` : `${answering.request.displayName} entrera dans l’école comme professeur.`
            : `${answering.request.displayName} sera prévenu du refus.`}
          onSend={async (message) => {
            onChange(await answerSchoolRequest(token, school.id, answering.request.memberId, answering.decision, message));
            toast(answering.decision === 'accept' ? 'Demande acceptée.' : 'Demande refusée.');
          }} />
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Réglages (principal)
// ---------------------------------------------------------------------------------------------------------------------

type Toggle = Exclude<keyof SchoolSettings, 'learnerApproval'>;
const toggles: { key: Toggle; title: string; hint: string }[] = [
  { key: 'codeEnabled', title: 'Code d’invitation', hint: 'Les élèves entrent avec le code de l’école. Le désactiver l’efface ; le réactiver en crée un nouveau.' },
  { key: 'wallEnabled', title: 'Fil de l’école', hint: 'Les membres y publient des nouvelles ; les professeurs le modèrent.' },
  { key: 'peerMessages', title: 'Messages entre élèves', hint: 'Les élèves de l’école s’écrivent en privé, à tout âge.' },
  { key: 'rankingEnabled', title: 'Classement', hint: 'Classement par niveau visé : progression du parcours et points de la semaine.' },
  { key: 'listed', title: 'École visible dans la recherche',
    hint: 'Élèves et professeurs la trouvent par son nom, dans LinguaKlar et à l’inscription. Masquée, elle reste joignable par son code et par invitation.' },
];

export function TeacherSettings({ token, school, onChange }: { token: string; school: SchoolDetail; onChange: Change }) {
  const [busy, setBusy] = useState<string | null>(null);
  // Changement affiché tout de suite, le temps de l'enregistrement (retiré s'il échoue).
  const [draft, setDraft] = useState<Partial<SchoolSettings>>({});
  const [error, setError] = useState('');
  const toast = useToast();
  if (!school.settings) return null;
  const settings: SchoolSettings = { ...school.settings, ...draft };

  async function save(change: Partial<SchoolSettings>, key: string) {
    setBusy(key);
    setDraft(change);
    setError('');
    try {
      onChange(await changeSchoolSettings(token, school.id, change));
      toast('Réglage enregistré.');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setDraft({});
      setBusy(null);
    }
  }

  return (
    <Card title="Réglages de l’école" icon={<Settings2 size={18} />} description="Chaque changement s’applique tout de suite à tous les membres.">
      <div className="sc-stack sc-approval">
        <span className="kit-field-label" aria-hidden="true">Demandes des élèves</span>
        <Segmented<LearnerApproval> label="Qui répond aux demandes des élèves" value={settings.learnerApproval}
          options={(['any_teacher', 'principal'] as const).map((value) => ({ value, label: learnerApprovalLabels[value] }))}
          onChange={(value) => { if (value !== settings.learnerApproval) void save({ learnerApproval: value }, 'learnerApproval'); }} />
      </div>
      <div className="sc-settings">
        {toggles.map((toggle) => (
          <label key={toggle.key} className="sc-switch-row">
            <span className="sc-switch-text"><strong>{toggle.title}</strong><small>{toggle.hint}</small></span>
            <input type="checkbox" className="sc-switch" checked={settings[toggle.key]} disabled={busy !== null}
              onChange={(event) => void save({ [toggle.key]: event.target.checked }, toggle.key)} />
          </label>
        ))}
      </div>
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
    </Card>
  );
}
