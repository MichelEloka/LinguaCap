/**
 * Page « Mes ressources » du professeur (« Ressources » pour l'administration), EVO-014 §3.4 et §3.8 : liste filtrable
 * (genre, niveau, archivées), éditeur dans un panneau, aperçu, « Ajouter au parcours d'un élève » (nouvelle proposition de
 * planning à valider) et « Proposer à un élève » (hors planning). Insérée par F5 sur la route `/espace/ressources`.
 */
import { useId, useMemo, useState } from 'react';
import { Archive, CircleCheck, FolderOpen, ListPlus, PencilLine, Plus, Send } from 'lucide-react';
import { Badge, EmptyState, PageHeading } from '../../components/ui';
import { Callout, Card, Chip, Drawer, Facts, SearchField, Segmented, SkeletonCard, Toolbar, useToast } from '../../design/kit';
import { requestApi, type Profile } from '../../integration/api';
import {
  additionPlacementLabels, blockingReasonMessages, feasibilityLabels, formatMinutes,
  type AdditionCreated, type LevelCode, type PathView,
} from '../../integration/v2';
import {
  SESSION_LIMITS, resourceKindLabels, resourceKindPlurals, resourceKinds,
  type CourseRecommendation, type ResourceKind, type ResourceList, type TeacherResource,
} from '../../integration/sessions';
import { errorText, formatDay, useLoad } from '../pilot/staff-contracts';
import { plural, StaffError } from '../pilot/staff-kit';
import { ResourceEditor } from './ResourceEditor';
import { ResourceLine, ResourceView } from './ResourceView';
import './sessions.css';

interface LearnerRow { id: string; displayName: string; role: string; teacherId: string | null; languageId: string | null }
const normalize = (value: string) => value.toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '');

export function ResourcesPage({ token, profile }: { token: string; profile: Profile }) {
  const admin = profile.role === 'admin';
  const [tick, setTick] = useState(0);
  // EVO-080 : ressource créée, modifiée ou archivée sur un autre appareil (ou par l'administration) : relue en direct.
  const list = useLoad<TeacherResource[]>(() => requestApi<ResourceList>('/learning/resources', token).then((data) => data.resources), [token, tick],
    { kinds: ['resources'], minGapMs: 1500 });
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<ResourceKind | 'all'>('all');
  const [level, setLevel] = useState<LevelCode | 'all'>('all');
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<TeacherResource | 'new' | null>(null);
  const [opened, setOpened] = useState<TeacherResource | null>(null);
  const all = list.data ?? [];
  const pool = all.filter((item) => Boolean(item.archivedAt) === archived);
  const levels = [...new Set(all.map((item) => item.levelCode).filter((code): code is LevelCode => Boolean(code)))].sort();
  const search = normalize(query.trim());
  const visible = useMemo(() => pool
    .filter((item) => kind === 'all' || item.kind === kind)
    .filter((item) => level === 'all' || item.levelCode === level || item.levelCode === null)
    .filter((item) => !search || normalize(`${item.title} ${item.instructions}`).includes(search)), [pool, kind, level, search]);
  const activeCount = all.filter((item) => !item.archivedAt).length;
  const reload = () => setTick((count) => count + 1);

  return (
    <div className="staff-page res-page">
      <PageHeading title={admin ? 'Ressources' : 'Mes ressources'}
        description={list.data ? `${plural(activeCount, 'ressource active', 'ressources actives')} · documents, images, sons, liens et consignes à placer dans les séances ou à proposer` : 'Documents, images, sons, liens et consignes à placer dans les séances ou à proposer'}
        action={<button type="button" className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={17} aria-hidden="true" /> Nouvelle ressource</button>} />

      {list.error && !list.data ? <StaffError message={list.error} onRetry={list.reload} />
        : !list.data ? <SkeletonCard lines={6} label="Chargement de vos ressources…" />
        : all.length === 0 ? (
          <Card>
            <EmptyState icon={<FolderOpen size={26} />} title="Aucune ressource pour le moment"
              description="Déposez une fiche PDF, une image, un enregistrement, un lien ou une consigne : vous l’ajouterez ensuite à une séance ou la proposerez à un élève."
              action={<button type="button" className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={17} aria-hidden="true" /> Créer une ressource</button>} />
          </Card>
        ) : (
          <div className="staff-page-body">
            <div className="staff-filters">
              <Toolbar>
                <SearchField value={query} onChange={setQuery} label="Rechercher une ressource" placeholder="Rechercher une ressource" />
                {levels.length > 0 && (
                  <Segmented label="Niveau" value={level} onChange={setLevel}
                    options={[{ value: 'all' as const, label: 'Tous niveaux' }, ...levels.map((code) => ({ value: code, label: code }))]} />
                )}
              </Toolbar>
              <div className="staff-chips" role="group" aria-label="Filtrer par genre">
                <Chip selected={kind === 'all'} onClick={() => setKind('all')}>Toutes<span className="staff-chip-count">{pool.length}</span></Chip>
                {resourceKinds.map((value) => (
                  <Chip key={value} selected={kind === value} onClick={() => setKind(value)}>
                    {resourceKindPlurals[value]}<span className="staff-chip-count">{pool.filter((item) => item.kind === value).length}</span>
                  </Chip>
                ))}
                <Chip selected={archived} onClick={() => setArchived(!archived)}>
                  <Archive size={14} aria-hidden="true" /> Archivées<span className="staff-chip-count">{all.filter((item) => item.archivedAt).length}</span>
                </Chip>
              </div>
            </div>
            <Card flush aria-label={archived ? 'Ressources archivées' : 'Ressources actives'} className="res-list-card">
              {visible.length === 0 ? (
                <EmptyState icon={<FolderOpen size={26} />} title={archived ? 'Aucune ressource archivée' : 'Aucune ressource ne correspond'}
                  action={search || kind !== 'all' || level !== 'all'
                    ? <button type="button" className="btn btn-soft btn-sm" onClick={() => { setQuery(''); setKind('all'); setLevel('all'); }}>Effacer les filtres</button> : undefined} />
              ) : (
                <ul className="res-list lc-stagger">
                  {visible.map((item) => (
                    <li key={item.id}>
                      <button type="button" className="res-row" onClick={() => setOpened(item)} aria-haspopup="dialog">
                        <ResourceLine resource={item} />
                        <span className="res-row-end">
                          {item.archivedAt ? <Badge tone="neutral">Archivée</Badge> : <small>Modifiée le {formatDay(item.updatedAt)}</small>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}

      {editing && (
        <ResourceEditor token={token} profile={profile} resource={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={(saved) => { setEditing(null); setOpened(saved); reload(); }} />
      )}
      {opened && !editing && (
        <ResourceDetail token={token} resource={opened} onClose={() => setOpened(null)} onEdit={() => setEditing(opened)}
          onChanged={(changed) => { reload(); if (changed) setOpened(changed); else setOpened(null); }} />
      )}
    </div>
  );
}

/** Fiche d'une ressource : aperçu côté élève, puis actions (modifier, ajouter au parcours, proposer, archiver). */
function ResourceDetail({ token, resource, onClose, onEdit, onChanged }: {
  token: string; resource: TeacherResource; onClose: () => void; onEdit: () => void; onChanged: (resource: TeacherResource | null) => void;
}) {
  const toast = useToast();
  const full = useLoad<TeacherResource>(() => requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(resource.id)}`, token), [resource.id, resource.updatedAt, token]);
  const [share, setShare] = useState<'add' | 'recommend' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = full.data ?? resource;

  async function archive() {
    setBusy(true);
    setError('');
    try {
      const saved = await requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(resource.id)}/archive`, token, { method: 'POST', body: {} });
      toast(`« ${saved.title} » est archivée : elle reste visible dans les séances où elle est déjà placée.`);
      onChanged(null);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  const footer = current.archivedAt ? undefined : (
    <div className="res-detail-foot">
      <button type="button" className="btn btn-outline" onClick={() => setShare('recommend')}><Send size={17} aria-hidden="true" /> Proposer à un élève</button>
      <button type="button" className="btn btn-primary" onClick={() => setShare('add')}><ListPlus size={17} aria-hidden="true" /> Ajouter au parcours d’un élève</button>
    </div>
  );

  return (
    <Drawer wide title={current.title} onClose={onClose} footer={footer}
      description={`${resourceKindLabels[current.kind]} · ${current.estimatedMinutes} min${current.levelCode ? ` · niveau ${current.levelCode}` : ' · tous niveaux'}`}>
      <div className="res-detail">
        {current.archivedAt && <Callout tone="info" title={`Archivée le ${formatDay(current.archivedAt)}`}>Elle reste visible dans les séances où elle est déjà placée, mais ne se propose plus.</Callout>}
        <div className="res-detail-preview">
          <span className="res-label">Aperçu côté élève</span>
          {full.error ? <Callout tone="warning">{full.error}</Callout> : !full.data ? <SkeletonCard lines={3} label="Chargement de l’aperçu…" />
            : <ResourceView resource={full.data} token={token} />}
        </div>
        {!current.archivedAt && (
          <div className="res-detail-tools">
            <button type="button" className="btn btn-soft btn-sm" onClick={onEdit}><PencilLine size={15} aria-hidden="true" /> Modifier</button>
            {confirm ? (
              <span className="res-confirm" role="group" aria-label="Confirmer l’archivage">
                <span>Archiver cette ressource ?</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)} disabled={busy}>Non</button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => void archive()} disabled={busy}><Archive size={15} aria-hidden="true" /> {busy ? 'Archivage…' : 'Archiver'}</button>
              </span>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(true)}><Archive size={15} aria-hidden="true" /> Archiver</button>
            )}
          </div>
        )}
        {error && <div role="alert"><Callout tone="warning" title="Action impossible">{error}</Callout></div>}
      </div>
      {share && <ShareDrawer token={token} resource={current} mode={share} onClose={() => setShare(null)} />}
    </Drawer>
  );
}

/** Choix d'un élève, puis ajout au parcours (proposition de planning à valider) ou proposition hors planning. */
function ShareDrawer({ token, resource, mode, onClose }: { token: string; resource: TeacherResource; mode: 'add' | 'recommend'; onClose: () => void }) {
  const toast = useToast();
  const ids = { learner: useId(), note: useId(), group: useId() };
  const learners = useLoad<LearnerRow[]>(() => requestApi<LearnerRow[]>('/learners', token), [token]);
  const [learnerId, setLearnerId] = useState('');
  const [placement, setPlacement] = useState<'next' | 'end_of_level'>('next');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ result: AdditionCreated; path: PathView } | null>(null);
  const eligible = (learners.data ?? []).filter((item) => item.role === 'learner' && (!item.languageId || item.languageId === resource.languageId))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'));
  const learner = eligible.find((item) => item.id === learnerId);
  const first = learner?.displayName.trim().split(/\s+/)[0] ?? '';
  const limit = mode === 'recommend' ? SESSION_LIMITS.recommendationNote : SESSION_LIMITS.note;

  async function send() {
    if (!learner || busy) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'recommend') {
        const result = await requestApi<CourseRecommendation>('/learning/course-recommendations', token,
          { method: 'POST', body: { learnerId: learner.id, resourceId: resource.id, note: note.trim() } });
        toast(`« ${result.title} » est proposée à ${first}, hors planning.`);
        onClose();
        return;
      }
      const path = await requestApi<PathView | null>(`/learning/path?learnerId=${encodeURIComponent(learner.id)}`, token);
      const step = path?.steps.find((item) => item.status === 'active');
      if (!path || path.status !== 'active' || !step) throw new Error(`${first} n’a pas de parcours démarré : proposez-lui plutôt la ressource hors planning.`);
      const result = await requestApi<AdditionCreated>(`/learning/paths/${encodeURIComponent(path.id)}/additions`, token, {
        method: 'POST', body: { stepLevel: step.levelCode, placement, resourceId: resource.id, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      setCreated({ result, path });
      toast(`« ${resource.title} » est ajoutée au parcours de ${learner.displayName}.`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function validate() {
    if (!created || busy) return;
    setBusy(true);
    setError('');
    try {
      await requestApi<PathView>(`/learning/paths/${encodeURIComponent(created.path.id)}/proposal/validate`, token,
        { method: 'POST', body: { number: created.result.proposal.number } });
      toast(`Planning validé : la ressource est dans les séances de ${first}.`);
      onClose();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const proposal = created?.result.proposal;
  const footer = created ? (
    <div className="res-detail-foot">
      <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Plus tard</button>
      <button type="button" className="btn btn-primary" onClick={() => void validate()} disabled={busy || !proposal?.validatable}>
        <CircleCheck size={17} aria-hidden="true" /> {busy ? 'Validation…' : 'Valider le nouveau planning'}
      </button>
    </div>
  ) : (
    <div className="res-detail-foot">
      <button type="button" className="btn btn-outline" onClick={onClose}>Annuler</button>
      <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={busy || !learner}>
        {mode === 'recommend' ? <Send size={17} aria-hidden="true" /> : <ListPlus size={17} aria-hidden="true" />}
        {' '}{busy ? 'Envoi…' : mode === 'recommend' ? 'Proposer' : 'Ajouter au parcours'}
      </button>
    </div>
  );

  return (
    <Drawer title={mode === 'recommend' ? 'Proposer à un élève' : 'Ajouter au parcours d’un élève'} onClose={onClose} footer={footer}
      description={`« ${resource.title} » · ${resource.estimatedMinutes} min`}>
      {created && proposal ? (
        <div className="res-share lc-enter">
          <Callout tone="success" title={`Ajoutée au parcours de ${learner?.displayName ?? ''}`}>
            {additionPlacementLabels[created.result.addition.placement]}, au niveau {created.result.addition.stepLevel}. Les séances ne changent qu’à la validation.
          </Callout>
          <Facts items={[
            { label: 'Séances prévues', value: proposal.sessions.length },
            { label: 'Programme', value: formatMinutes(proposal.requiredMinutes) },
            { label: 'Faisabilité', value: <Badge tone={proposal.feasibility.code === 'comfortable' ? 'green' : proposal.feasibility.code === 'tight' ? 'amber' : 'red'}>
              {feasibilityLabels[proposal.feasibility.code]} · {proposal.feasibility.loadPercent} %</Badge> },
          ]} />
          {!proposal.validatable && proposal.blockingReason && <Callout tone="info">{blockingReasonMessages[proposal.blockingReason]}</Callout>}
          {error && <div role="alert"><Callout tone="warning" title="Validation impossible">{error}</Callout></div>}
        </div>
      ) : (
        <div className="res-share">
          {learners.error ? <Callout tone="warning">{learners.error}</Callout>
            : !learners.data ? <SkeletonCard lines={2} label="Chargement de vos élèves…" />
            : eligible.length === 0 ? <Callout tone="info" title="Aucun élève dans cette langue">Les élèves que vous suivez dans la langue de la ressource apparaîtront ici.</Callout>
            : (
              <label htmlFor={ids.learner} className="res-field">Élève
                <select id={ids.learner} value={learnerId} onChange={(event) => setLearnerId(event.target.value)}>
                  <option value="">Choisir un élève</option>
                  {eligible.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}
                </select>
              </label>
            )}
          {mode === 'add' && (
            <div className="res-field">
              <span className="res-label">Placement</span>
              <Segmented label="Placement dans le parcours" value={placement} onChange={setPlacement}
                options={[{ value: 'next', label: additionPlacementLabels.next }, { value: 'end_of_level', label: additionPlacementLabels.end_of_level }]} />
              <small className="res-help">Pour l’ajouter à une séance précise, ouvrez la séance depuis la fiche de l’élève (onglet « Séances »).</small>
            </div>
          )}
          <label htmlFor={ids.note} className="res-field">Note pour l’élève (facultative)
            <textarea id={ids.note} rows={3} maxLength={limit} value={note} onChange={(event) => setNote(event.target.value)}
              placeholder={mode === 'recommend' ? 'Pour aller plus loin, quand vous aurez un moment.' : 'À faire avant le bilan intermédiaire.'} />
            <small className="res-help">{note.length} / {limit}{mode === 'recommend' ? ' · sans effet sur les séances, le contrat ni la durée du parcours' : ''}</small>
          </label>
          {error && <div role="alert"><Callout tone="warning" title={mode === 'recommend' ? 'Proposition impossible' : 'Ajout impossible'}>{error}</Callout></div>}
        </div>
      )}
    </Drawer>
  );
}
