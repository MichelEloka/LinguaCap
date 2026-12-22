/**
 * Réglages d'une classe (EVO-120, plan §2.5), pour ses gestionnaires (professeurs de la classe, principal,
 * administration) : nom et description, niveau (classe « par objectif » ; une classe « par niveau atteint » suit ses
 * élèves), responsable, membres (retrait), propositions et ajout d'élèves ou de professeurs, archivage et rétablissement.
 * Chaque action renvoie la fiche à jour (`onChange`) ; les messages d'Identités s'affichent tels quels.
 */
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Archive, ArchiveRestore, Gauge, PencilLine, UserMinus, UserPlus, UserRoundCog, UsersRound } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { Avatar, Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { levelCodes, type LevelCode } from '../../integration/v2';
import {
  addClassMembers, archiveClass, classLimits, fetchCandidates, removeClassMember, restoreClass, updateClass,
  type ClassCandidate, type ClassCandidates, type ClassDetail, type ClassMember,
} from '../../integration/classes';
import { formatDay } from '../pilot/staff-contracts';
import { errorText } from '../exchanges/common';
import { LevelTag } from './class-parts';

type Change = (clazz: ClassDetail) => void;

/** Action asynchrone avec état d'attente et message d'erreur. */
function useAction() {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function run(key: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy('');
    }
  }
  return { busy, error, run, setError };
}

const candidateText = (candidate: ClassCandidate) => [candidate.currentLevel ? `en cours ${candidate.currentLevel}` : 'sans parcours en cours',
  candidate.targetLevel ? `vise ${candidate.targetLevel}` : ''].filter(Boolean).join(' · ');

function NameCard({ token, clazz, onChange }: { token: string; clazz: ClassDetail; onChange: Change }) {
  const toast = useToast();
  const ids = { name: useId(), description: useId() };
  const [name, setName] = useState(clazz.name);
  const [description, setDescription] = useState(clazz.description);
  const action = useAction();
  useEffect(() => { setName(clazz.name); setDescription(clazz.description); }, [clazz.name, clazz.description]);
  const changed = name.trim() !== clazz.name || description.trim() !== clazz.description;
  function save(event: FormEvent) {
    event.preventDefault();
    void action.run('name', async () => {
      const saved = await updateClass(token, clazz.id, { name: name.trim(), description: description.trim() });
      toast('La classe est enregistrée.');
      onChange(saved);
    });
  }
  return (
    <Card title="Nom et description" icon={<PencilLine size={18} />}>
      <form className="cl-form" onSubmit={save}>
        <label htmlFor={ids.name}>Nom de la classe
          <input id={ids.name} value={name} maxLength={classLimits.nameMax} onChange={(event) => setName(event.target.value)} />
        </label>
        <label htmlFor={ids.description}>Description (facultative)
          <textarea id={ids.description} rows={3} maxLength={classLimits.descriptionMax} value={description}
            onChange={(event) => setDescription(event.target.value)} />
        </label>
        <small className="cl-count">{description.length} / {classLimits.descriptionMax}</small>
        {action.error && <div role="alert"><Callout tone="warning">{action.error}</Callout></div>}
        <div className="sc-row is-end">
          <button type="submit" className="btn btn-primary btn-sm" disabled={!changed || name.trim().length < classLimits.nameMin || Boolean(action.busy)}>
            {action.busy ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </form>
    </Card>
  );
}

function LevelCard({ token, clazz, onChange }: { token: string; clazz: ClassDetail; onChange: Change }) {
  const toast = useToast();
  const action = useAction();
  if (clazz.mode === 'reached') {
    return (
      <Card title="Niveau" icon={<Gauge size={18} />}>
        <p className="cl-hint">
          La classe suit le niveau atteint par la majorité de ses élèves : <LevelTag level={clazz.levelCode} />
          {clazz.levelSince ? ` depuis le ${formatDay(clazz.levelSince)}` : ''}. Il change seul quand la majorité progresse.
        </p>
      </Card>
    );
  }
  const choose = (level: LevelCode) => void action.run(level, async () => {
    const saved = await updateClass(token, clazz.id, { levelCode: level });
    toast(`La classe vise désormais le niveau ${level}.`);
    onChange(saved);
  });
  return (
    <Card title="Niveau visé" icon={<Gauge size={18} />} description="Les élèves sont prévenus d’un changement de niveau.">
      <div className="cl-levels" role="radiogroup" aria-label="Niveau visé de la classe">
        {levelCodes.map((code) => (
          <button key={code} type="button" role="radio" aria-checked={clazz.levelCode === code} className="kit-chip"
            disabled={Boolean(action.busy)} onClick={() => { if (code !== clazz.levelCode) choose(code); }}>{code}</button>
        ))}
      </div>
      {action.error && <div role="alert"><Callout tone="warning">{action.error}</Callout></div>}
    </Card>
  );
}

function OwnerCard({ token, clazz, onChange }: { token: string; clazz: ClassDetail; onChange: Change }) {
  const toast = useToast();
  const id = useId();
  const action = useAction();
  const others = clazz.teachers.filter((teacher) => teacher.id !== clazz.owner.id);
  return (
    <Card title="Professeur responsable" icon={<UserRoundCog size={18} />}>
      <p className="cl-hint">Responsable : <strong translate="no">{clazz.owner.name}</strong>. Il reste dans la classe tant qu’il en est responsable.</p>
      {others.length > 0 && (
        <label htmlFor={id} className="cl-form">Confier la classe à
          <select id={id} defaultValue="" disabled={Boolean(action.busy)} onChange={(event) => {
            const ownerId = event.target.value;
            if (!ownerId) return;
            void action.run('owner', async () => {
              const saved = await updateClass(token, clazz.id, { ownerId });
              toast('La classe a changé de responsable.');
              onChange(saved);
            });
          }}>
            <option value="">Choisir un professeur de la classe</option>
            {others.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
          </select>
        </label>
      )}
      {action.error && <div role="alert"><Callout tone="warning">{action.error}</Callout></div>}
    </Card>
  );
}

function MembersCard({ token, clazz, onChange }: { token: string; clazz: ClassDetail; onChange: Change }) {
  const toast = useToast();
  const action = useAction();
  const [confirm, setConfirm] = useState('');
  const remove = (member: ClassMember) => void action.run(member.id, async () => {
    const saved = await removeClassMember(token, clazz.id, member.id);
    toast(`${member.name} ne fait plus partie de la classe.`);
    setConfirm('');
    onChange(saved);
  });
  const row = (member: ClassMember) => (
    <li key={member.id} className="sc-person">
      <Avatar name={member.name} src={member.photoUrl} id={member.id} size={32} />
      <span className="sc-person-main">
        <strong translate="no">{member.name}</strong>
        <small>{member.role === 'teacher' ? (member.id === clazz.owner.id ? 'Professeur responsable' : 'Professeur') : 'Élève'}
          {member.addedAt ? ` · depuis le ${formatDay(member.addedAt)}` : ''}</small>
      </span>
      {member.id !== clazz.owner.id && (
        <span className="cl-member-actions">
          {confirm === member.id ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm('')}>Non</button>
              <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(action.busy)} onClick={() => remove(member)}
                aria-label={`Confirmer le retrait de ${member.name}`}>Retirer</button>
            </>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(member.id)} aria-label={`Retirer ${member.name}`}>
              <UserMinus size={15} aria-hidden="true" /> Retirer
            </button>
          )}
        </span>
      )}
    </li>
  );
  return (
    <Card title="Membres" icon={<UsersRound size={18} />}
      description={`${clazz.teachers.length} professeur${clazz.teachers.length > 1 ? 's' : ''} sur 5 · ${clazz.learners.length} élève${clazz.learners.length > 1 ? 's' : ''} sur 60`}>
      <ul className="sc-people" aria-label="Membres de la classe">{[...clazz.teachers, ...clazz.learners].map(row)}</ul>
      {action.error && <div role="alert"><Callout tone="warning">{action.error}</Callout></div>}
    </Card>
  );
}

function AddMembersCard({ token, clazz, onChange }: { token: string; clazz: ClassDetail; onChange: Change }) {
  const toast = useToast();
  const action = useAction();
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<ClassCandidates | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!open) return;
    let active = true;
    setCandidates(null);
    fetchCandidates(token, clazz.mode, clazz.levelCode, clazz.id).then((found) => { if (active) setCandidates(found); },
      (failure: unknown) => { if (active) action.setError(errorText(failure)); });
    return () => { active = false; };
  }, [open, token, clazz.id, clazz.mode, clazz.levelCode, clazz.learners.length, clazz.teachers.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = (learnerIds: string[], teacherIds: string[] = []) => void action.run('add', async () => {
    const saved = await addClassMembers(token, clazz.id, learnerIds, teacherIds);
    const count = learnerIds.length + teacherIds.length;
    toast(count > 1 ? `${count} membres rejoignent la classe.` : 'Un membre rejoint la classe.');
    setPicked(new Set());
    onChange(saved);
  });
  const suggestions = clazz.suggestions ?? [];
  return (
    <Card title="Ajouter des membres" icon={<UserPlus size={18} />}>
      {suggestions.length > 0 && (
        <>
          <p className="cl-hint">{clazz.mode === 'reached' ? `Élèves qui ont atteint le niveau ${clazz.levelCode}` : `Élèves qui visent le niveau ${clazz.levelCode}`}, pas encore dans la classe :</p>
          <ul className="sc-people" aria-label="Élèves proposés">
            {suggestions.map((candidate) => (
              <li key={candidate.id} className="sc-person">
                <Avatar name={candidate.displayName} src={candidate.photoUrl} id={candidate.id} size={32} />
                <span className="sc-person-main"><strong translate="no">{candidate.displayName}</strong><small>{candidateText(candidate)}</small></span>
                <span className="cl-member-actions">
                  <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(action.busy) || candidate.classCount >= classLimits.learnerClasses}
                    onClick={() => add([candidate.id])} aria-label={`Ajouter ${candidate.displayName}`}><UserPlus size={15} aria-hidden="true" /> Ajouter</button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {!open ? (
        <div className="sc-row"><button type="button" className="btn btn-soft btn-sm" onClick={() => setOpen(true)}>Ajouter d’autres élèves ou professeurs</button></div>
      ) : !candidates ? <SkeletonCard lines={3} label="Recherche des élèves…" /> : (
        <div className="cl-form">
          {candidates.learners.length ? (
            <ul className="cl-picks" aria-label="Élèves possibles">
              {candidates.learners.map((candidate) => (
                <li key={candidate.id}>
                  <label className={`cl-pick${candidate.classCount >= classLimits.learnerClasses ? ' is-disabled' : ''}`}>
                    <input type="checkbox" checked={picked.has(candidate.id)} disabled={candidate.classCount >= classLimits.learnerClasses}
                      onChange={() => { const next = new Set(picked); if (next.has(candidate.id)) next.delete(candidate.id); else next.add(candidate.id); setPicked(next); }} />
                    <span><strong translate="no">{candidate.displayName}</strong><small>{candidateText(candidate)}</small></span>
                  </label>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="Tous les élèves possibles sont déjà dans la classe" icon={<UsersRound size={26} />} />}
          {candidates.teachers.length > 0 && (
            <ul className="cl-picks" aria-label="Professeurs de l’école">
              {candidates.teachers.map((teacher) => (
                <li key={teacher.id}>
                  <label className="cl-pick">
                    <input type="checkbox" checked={picked.has(teacher.id)}
                      onChange={() => { const next = new Set(picked); if (next.has(teacher.id)) next.delete(teacher.id); else next.add(teacher.id); setPicked(next); }} />
                    <span><strong translate="no">{teacher.displayName}</strong><small>Professeur de l’école</small></span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="sc-row is-end">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setOpen(false); setPicked(new Set()); }}>Fermer</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={!picked.size || Boolean(action.busy)}
              onClick={() => add(candidates.learners.filter((item) => picked.has(item.id)).map((item) => item.id),
                candidates.teachers.filter((item) => picked.has(item.id)).map((item) => item.id))}>
              {action.busy ? 'Ajout…' : `Ajouter (${picked.size})`}
            </button>
          </div>
        </div>
      )}
      {action.error && <div role="alert"><Callout tone="warning">{action.error}</Callout></div>}
    </Card>
  );
}

function ArchiveCard({ token, clazz, onChange }: { token: string; clazz: ClassDetail; onChange: Change }) {
  const toast = useToast();
  const action = useAction();
  const [confirm, setConfirm] = useState(false);
  if (clazz.archivedAt) {
    return (
      <Card title="Classe archivée" icon={<ArchiveRestore size={18} />}>
        <p className="cl-hint">Elle n’apparaît plus à ses élèves. La rétablir la leur rend, avec ses membres.</p>
        <div className="sc-row">
          <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(action.busy)} onClick={() => void action.run('restore', async () => {
            const saved = await restoreClass(token, clazz.id);
            toast(`« ${saved.name} » est rétablie.`);
            onChange(saved);
          })}><ArchiveRestore size={15} aria-hidden="true" /> {action.busy ? 'Rétablissement…' : 'Rétablir la classe'}</button>
        </div>
        {action.error && <div role="alert"><Callout tone="warning">{action.error}</Callout></div>}
      </Card>
    );
  }
  return (
    <Card title="Archiver la classe" icon={<Archive size={18} />}>
      <p className="cl-hint">Ses élèves ne la voient plus ; leurs parcours ne changent pas. Vous pourrez la rétablir.</p>
      <div className="sc-row">
        {confirm ? (
          <>
            <span>Archiver cette classe ?</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>Non</button>
            <button type="button" className="btn btn-outline btn-sm" disabled={Boolean(action.busy)} onClick={() => void action.run('archive', async () => {
              const saved = await archiveClass(token, clazz.id);
              toast(`« ${saved.name} » est archivée.`);
              setConfirm(false);
              onChange(saved);
            })}><Archive size={15} aria-hidden="true" /> {action.busy ? 'Archivage…' : 'Archiver'}</button>
          </>
        ) : <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(true)}><Archive size={15} aria-hidden="true" /> Archiver la classe</button>}
      </div>
      {action.error && <div role="alert"><Callout tone="warning">{action.error}</Callout></div>}
    </Card>
  );
}

export function ClassSettings({ token, clazz, onChange }: { token: string; clazz: ClassDetail; onChange: Change }) {
  if (clazz.archivedAt) {
    return (
      <div className="cl-settings">
        <ArchiveCard token={token} clazz={clazz} onChange={onChange} />
        <MembersCard token={token} clazz={clazz} onChange={onChange} />
      </div>
    );
  }
  return (
    <div className="cl-settings">
      <NameCard token={token} clazz={clazz} onChange={onChange} />
      <LevelCard token={token} clazz={clazz} onChange={onChange} />
      <OwnerCard token={token} clazz={clazz} onChange={onChange} />
      <MembersCard token={token} clazz={clazz} onChange={onChange} />
      <AddMembersCard token={token} clazz={clazz} onChange={onChange} />
      <ArchiveCard token={token} clazz={clazz} onChange={onChange} />
    </div>
  );
}

