/**
 * Panneaux des groupes (EVO-129) : « Nouveau groupe » (nom, type, personnes à qui l'on peut déjà écrire) et « Infos du
 * groupe » (nom et image pour le propriétaire et les administrateurs, membres et rôles, ajout, retrait, départ).
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Crown, ImagePlus, LogOut, ShieldCheck, Trash2, UserMinus, UserPlus, Users } from 'lucide-react';
import { Dialog } from '../../components/ui';
import { Avatar, Callout, Drawer, SearchField, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  contactRelationLabels, groupKindLabels, groupLimits, groupNameProblem, groupRoleLabels, type GroupContact, type GroupDetail,
  type GroupMember,
} from '../../integration/groups';
import { depositPhoto } from '../profile/profile-model';
import { errorText, newClientId, plural } from './common';
import { GroupAvatar } from './GroupThread';

/** Choix de personnes : recherche, cases à cocher, nombre choisi. */
function ContactPicker({ contacts, chosen, onChange, exclude = [] }: {
  contacts: GroupContact[]; chosen: ReadonlySet<string>; onChange: (next: Set<string>) => void; exclude?: readonly string[];
}) {
  const [search, setSearch] = useState('');
  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return contacts.filter((contact) => !exclude.includes(contact.id) && (!query || contact.name.toLocaleLowerCase('fr').includes(query)));
  }, [contacts, search, exclude]);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange(next);
  };
  return (
    <fieldset className="ex-picker">
      <legend>Membres <small>{chosen.size ? plural(chosen.size, 'personne choisie', 'personnes choisies') : 'Personne pour le moment'}</small></legend>
      <SearchField label="Rechercher une personne" placeholder="Rechercher une personne" value={search} onChange={setSearch} />
      {shown.length === 0 ? (
        <p className="ex-muted">{contacts.length ? 'Aucune personne trouvée.' : 'Aucune personne à ajouter : vous pouvez ajouter les personnes à qui vous écrivez déjà (professeur, élèves, membres de votre école).'}</p>
      ) : (
        <ul className="ex-picker-list" aria-label="Personnes">
          {shown.map((contact) => (
            <li key={contact.id}>
              <label className={`ex-picker-row${chosen.has(contact.id) ? ' is-on' : ''}`}>
                <input type="checkbox" checked={chosen.has(contact.id)} onChange={() => toggle(contact.id)} />
                <Avatar name={contact.name} src={contact.photoUrl ?? undefined} id={contact.id} size={34} />
                <span><strong translate="no">{contact.name}</strong><small>{contactRelationLabels[contact.relation]}</small></span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

function useContacts(token: string) {
  const [contacts, setContacts] = useState<GroupContact[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    requestApi<{ contacts: GroupContact[] }>('/groups/contacts', token).then((list) => { if (active) setContacts(list.contacts); },
      (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token]);
  return { contacts, error };
}

/** « Nouveau groupe » : nom, type (groupe libre ou de l'école), membres. */
export function CreateGroup({ token, staff, onClose, onCreated }: {
  token: string; staff: boolean; onClose: () => void; onCreated: (detail: GroupDetail) => void;
}) {
  const { contacts, error: loadError } = useContacts(token);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'group' | 'school'>('group');
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const clientId = useRef(newClientId());
  const schoolId = contacts?.find((contact) => contact.relation === 'school')?.schoolId ?? null;
  // Groupe de l'école : réservé au personnel de l'école (le service le vérifie) ; seuls ses membres s'y ajoutent.
  const staffInSchool = staff && Boolean(schoolId);
  const shown = useMemo(() => (contacts ?? []).filter((contact) => kind === 'group' || contact.relation === 'school'), [contacts, kind]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = groupNameProblem(name);
    if (problem) { setError(problem); return; }
    const members = [...chosen].filter((id) => shown.some((contact) => contact.id === id));
    if (!members.length) { setError('Choisissez au moins une personne.'); return; }
    if (members.length > groupLimits.added) { setError('Un groupe compte au plus 60 membres.'); return; }
    setBusy(true);
    setError('');
    try {
      const detail = await requestApi<GroupDetail>('/groups', token, { method: 'POST', body: {
        name: name.trim(), memberIds: members, clientId: clientId.current, ...(kind === 'school' && schoolId ? { kind, refId: schoolId } : {}),
      } });
      onCreated(detail);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title="Nouveau groupe" description="Réunissez des personnes à qui vous pouvez déjà écrire." onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-outline" onClick={onClose}>Annuler</button>
        <button type="submit" form="ex-create-group" className="btn btn-primary" disabled={busy || !contacts}>
          <Users size={16} aria-hidden="true" /> Créer le groupe</button>
      </>}>
      <form id="ex-create-group" className="ex-group-form" onSubmit={(event) => void submit(event)}>
        <label className="field">
          <span>Nom du groupe</span>
          <input type="text" value={name} maxLength={groupLimits.name} required autoComplete="off" onChange={(event) => setName(event.target.value)} />
        </label>
        {staffInSchool && (
          <Segmented<'group' | 'school'> label="Type de groupe" value={kind} onChange={setKind}
            options={[{ value: 'group', label: groupKindLabels.group }, { value: 'school', label: groupKindLabels.school }]} />
        )}
        {loadError ? <Callout tone="warning">{loadError}</Callout> : !contacts ? <SkeletonCard lines={3} label="Chargement des personnes…" />
          : <ContactPicker contacts={shown} chosen={chosen} onChange={setChosen} />}
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      </form>
    </Drawer>
  );
}

const PHOTO_TYPES = ['image/jpeg', 'image/png'] as const;
const PHOTO_MAX_BYTES = 512 * 1024;

/** « Infos du groupe » : nom, image, membres et rôles, ajout, retrait et départ. */
export function GroupInfo({ token, detail, onClose, onChange, onLeft }: {
  token: string; detail: GroupDetail; onClose: () => void; onChange: (detail: GroupDetail) => void; onLeft: () => void;
}) {
  const toast = useToast();
  const { group } = detail;
  const [name, setName] = useState(group.name);
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [removing, setRemoving] = useState<GroupMember | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoStatus, setPhotoStatus] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function act(run: () => Promise<GroupDetail | null>, done?: string) {
    setBusy(true);
    setError('');
    try {
      const next = await run();
      if (next) onChange(next);
      if (done) toast(done, 'success');
      return true;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function rename(event: FormEvent) {
    event.preventDefault();
    const problem = groupNameProblem(name);
    if (problem) { setError(problem); return; }
    if (name.trim() === group.name) return;
    await act(() => requestApi<GroupDetail>(`/groups/${encodeURIComponent(group.id)}`, token, { method: 'PUT', body: { name: name.trim() } }), 'Groupe renommé.');
  }

  async function photo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const type = PHOTO_TYPES.find((item) => item === file.type);
    if (!type || file.size > PHOTO_MAX_BYTES) { setError('L’image doit être un fichier JPEG ou PNG de 512 Ko au plus.'); return; }
    abort.current?.abort();
    abort.current = new AbortController();
    const signal = abort.current.signal;
    await act(async () => {
      try {
        return await depositPhoto(token, file, type, (step, progress) => {
          setPhotoStatus(step === 'upload' ? `Envoi de l’image… ${progress ?? 0} %` : step === 'finalize' ? 'Vérification de l’image…' : 'Préparation…');
        }, signal, (finalized) => requestApi<GroupDetail>(`/groups/${encodeURIComponent(group.id)}/photo`, token, { method: 'PUT', body: { photoId: finalized.id } }));
      } finally {
        setPhotoStatus('');
      }
    }, 'Image du groupe enregistrée.');
  }

  const setRole = (member: GroupMember, role: 'owner' | 'admin' | 'member', done: string) =>
    act(() => requestApi<GroupDetail>(`/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(member.id)}`, token, { method: 'PUT', body: { role } }), done);

  return (
    <Drawer title="Infos du groupe" description={`${groupKindLabels[group.kind]} · ${plural(group.memberCount, 'membre')}`} onClose={onClose}>
      <div className="ex-group-panel">
        <div className="ex-group-identity">
          <GroupAvatar group={group} size={64} />
          {detail.canManage ? (
            <form className="ex-group-rename" onSubmit={(event) => void rename(event)}>
              <label className="field"><span>Nom du groupe</span>
                <input type="text" value={name} maxLength={groupLimits.name} onChange={(event) => setName(event.target.value)} /></label>
              <button type="submit" className="btn btn-outline btn-sm" disabled={busy || name.trim() === group.name}>Renommer</button>
            </form>
          ) : <strong className="ex-group-name" translate="no">{group.name}</strong>}
        </div>
        {detail.canManage && (
          <div className="ex-group-photo">
            <span className="btn btn-outline btn-sm ex-file">
              <ImagePlus size={15} aria-hidden="true" /> {group.photoUrl ? 'Changer l’image' : 'Ajouter une image'}
              <input type="file" accept="image/jpeg,image/png" disabled={busy} aria-label={group.photoUrl ? 'Changer l’image' : 'Ajouter une image'}
                onChange={(event) => void photo(event)} />
            </span>
            {group.photoUrl && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                onClick={() => void act(() => requestApi<GroupDetail>(`/groups/${encodeURIComponent(group.id)}/photo`, token, { method: 'PUT', body: { photoId: null } }), 'Image retirée.')}>
                <Trash2 size={15} aria-hidden="true" /> Retirer l’image</button>
            )}
            {photoStatus && <p className="ex-muted" role="status">{photoStatus}</p>}
          </div>
        )}
        {group.managed && <Callout tone="info">Ce groupe suit sa classe ou son école : ses membres changent avec elle.</Callout>}
        {!detail.canWrite && detail.readOnlyReason && <Callout tone="info">{detail.readOnlyReason}</Callout>}
        {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}

        <section className="ex-group-members" aria-labelledby="ex-group-members-title">
          <header>
            <h3 id="ex-group-members-title">Membres</h3>
            {detail.canManage && !adding && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setAdding(true)}><UserPlus size={15} aria-hidden="true" /> Ajouter des membres</button>
            )}
          </header>
          {adding && <AddMembers token={token} detail={detail} onCancel={() => setAdding(false)}
            onAdded={(next) => { onChange(next); setAdding(false); toast('Membres ajoutés.', 'success'); }} />}
          <ul className="ex-member-list" aria-label="Membres du groupe">
            {detail.members.map((member) => (
              <li key={member.id} className="ex-member">
                <Avatar name={member.name} src={member.photoUrl ?? undefined} id={member.id} size={36} />
                <span className="ex-member-name"><strong translate="no">{member.me ? `${member.name} (vous)` : member.name}</strong>
                  <small>{member.role === 'owner' ? <Crown size={12} aria-hidden="true" /> : member.role === 'admin' ? <ShieldCheck size={12} aria-hidden="true" /> : null}
                    {groupRoleLabels[member.role]}</small></span>
                {!member.me && detail.canManage && member.role !== 'owner' && (
                  <span className="ex-member-actions">
                    {detail.canChangeRoles && (member.role === 'member'
                      ? <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                        onClick={() => void setRole(member, 'admin', `${member.name} est administrateur du groupe.`)}>Nommer administrateur</button>
                      : <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                        onClick={() => void setRole(member, 'member', `${member.name} n’est plus administrateur du groupe.`)}>Retirer l’administration</button>)}
                    {detail.canChangeRoles && (
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                        onClick={() => void setRole(member, 'owner', `${member.name} est propriétaire du groupe.`)}>Transmettre la propriété</button>
                    )}
                    {(detail.canChangeRoles || member.role === 'member') && (
                      <button type="button" className="btn btn-ghost btn-sm is-danger" disabled={busy} onClick={() => setRemoving(member)}
                        aria-label={`Retirer ${member.name} du groupe`}><UserMinus size={15} aria-hidden="true" /> Retirer</button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
        {!group.managed && (
          <button type="button" className="btn btn-outline ex-group-leave" onClick={() => setLeaving(true)}><LogOut size={16} aria-hidden="true" /> Quitter le groupe</button>
        )}
      </div>
      {removing && (
        <Dialog title={`Retirer ${removing.name} ?`} onClose={() => setRemoving(null)}>
          <p className="ex-confirm-text">Cette personne ne lira plus le groupe et n’y écrira plus. Ses messages restent.</p>
          <div className="ex-confirm-actions">
            <button type="button" className="btn btn-outline" onClick={() => setRemoving(null)}>Annuler</button>
            <button type="button" className="btn btn-danger" onClick={() => {
              const member = removing;
              setRemoving(null);
              void act(() => requestApi<GroupDetail>(`/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(member.id)}/remove`, token, { method: 'POST', body: {} }),
                `${member.name} a été retiré du groupe.`);
            }}>Retirer du groupe</button>
          </div>
        </Dialog>
      )}
      {leaving && (
        <Dialog title="Quitter le groupe ?" onClose={() => setLeaving(false)}>
          <p className="ex-confirm-text">{group.role === 'owner' ? 'Votre rôle de propriétaire passera à un administrateur, sinon au membre le plus ancien. ' : ''}
            Vous ne lirez plus ce groupe ; les autres membres verront que vous l’avez quitté.</p>
          <div className="ex-confirm-actions">
            <button type="button" className="btn btn-outline" onClick={() => setLeaving(false)}>Annuler</button>
            <button type="button" className="btn btn-danger" onClick={() => {
              setLeaving(false);
              void act(async () => { await requestApi(`/groups/${encodeURIComponent(group.id)}/leave`, token, { method: 'POST', body: {} }); onLeft(); return null; }, 'Vous avez quitté le groupe.');
            }}><LogOut size={16} aria-hidden="true" /> Quitter</button>
          </div>
        </Dialog>
      )}
    </Drawer>
  );
}

function AddMembers({ token, detail, onCancel, onAdded }: { token: string; detail: GroupDetail; onCancel: () => void; onAdded: (detail: GroupDetail) => void }) {
  const { contacts, error: loadError } = useContacts(token);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const members = useMemo(() => detail.members.map((member) => member.id), [detail]);
  const shown = useMemo(() => (contacts ?? []).filter((contact) => detail.group.kind !== 'school' || contact.relation === 'school'), [contacts, detail]);

  async function add() {
    if (!chosen.size) { setError('Choisissez au moins une personne.'); return; }
    setBusy(true);
    setError('');
    try {
      onAdded(await requestApi<GroupDetail>(`/groups/${encodeURIComponent(detail.group.id)}/members`, token, { method: 'POST', body: { memberIds: [...chosen] } }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ex-add-members">
      {loadError ? <Callout tone="warning">{loadError}</Callout> : !contacts ? <SkeletonCard lines={2} label="Chargement des personnes…" />
        : <ContactPicker contacts={shown} chosen={chosen} onChange={setChosen} exclude={members} />}
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      <div className="ex-confirm-actions">
        <button type="button" className="btn btn-outline btn-sm" onClick={onCancel}>Annuler</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !chosen.size} onClick={() => void add()}>
          <UserPlus size={15} aria-hidden="true" /> Ajouter</button>
      </div>
    </div>
  );
}
