/**
 * Page « Mes ressources » du professeur (« Ressources » pour l'administration), EVO-014 §3.4 et §3.8 : liste filtrable
 * (genre, niveau, archivées), éditeur dans un panneau, aperçu, « Ajouter au parcours d'un élève » (nouvelle proposition de
 * planning à valider) et « Proposer à un élève » (hors planning). Insérée par F5 sur la route `/espace/ressources`.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, CircleCheck, Copy, FolderOpen, History, ListPlus, Lock, PencilLine, Plus, Send, Share2 } from 'lucide-react';
import { Badge, EmptyState, PageHeading } from '../../components/ui';
import { Callout, Card, Chip, Drawer, Facts, SearchField, Segmented, SkeletonCard, Tabs, Toolbar, useToast } from '../../design/kit';
import { requestApi, type Profile } from '../../integration/api';
import {
  additionPlacementLabels, blockingReasonMessages, feasibilityLabels, formatMinutes,
  type AdditionCreated, type LevelCode, type PathView,
} from '../../integration/v2';
import {
  SESSION_LIMITS, resourceKindLabels, resourceKindPlurals, resourceKinds, revisionFieldLabels, revisionLabels,
  type CourseRecommendation, type ResourceHistory, type ResourceKind, type ResourceList, type TeacherResource,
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
  // EVO-126 : « Les miennes » et « Ressources de l'école » (professeur membre actif d'une école).
  const inSchool = profile.role === 'teacher' && profile.school?.status === 'active' && profile.school.role !== 'learner';
  const [params, setParams] = useSearchParams();
  const scope: 'mine' | 'school' = inSchool && params.get('onglet') === 'ecole' ? 'school' : 'mine';
  // EVO-080 : ressource créée, modifiée ou archivée sur un autre appareil (ou par l'administration) : relue en direct.
  const list = useLoad<TeacherResource[]>(() => (scope === 'school'
    ? requestApi<ResourceList>('/learning/resources?scope=school', token)
    : requestApi<ResourceList>('/learning/resources', token)).then((data) => data.resources), [token, tick, scope],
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
  // Ressource modifiée entre-temps par un collègue (409) : l'éditeur ne se ferme qu'une fois la liste relue, sinon la
  // ressource rouverte aussitôt porterait encore l'ancienne version (409 de nouveau).
  const [reloading, setReloading] = useState(false);
  const reloadStarted = useRef(false);
  useEffect(() => {
    if (!reloading) return;
    if (list.loading) { reloadStarted.current = true; return; }
    if (!reloadStarted.current) return;
    reloadStarted.current = false;
    setReloading(false);
    setEditing(null);
    setOpened(null);
  }, [reloading, list.loading]);
  const toShare = scope === 'mine' && inSchool ? all.filter((item) => !item.archivedAt && !item.shared && item.ownerId === profile.id) : [];

  return (
    <div className="staff-page res-page">
      <PageHeading title="Ressources"
        description={list.data ? `${plural(activeCount, 'ressource active', 'ressources actives')} · documents, images, sons, liens et consignes à placer dans les séances ou à proposer` : 'Documents, images, sons, liens et consignes à placer dans les séances ou à proposer'}
        action={<button type="button" className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={17} aria-hidden="true" /> Nouvelle ressource</button>} />
      {inSchool && (
        <Tabs label="Ressources" idPrefix="res" value={scope} onChange={(id) => {
          const next = new URLSearchParams(params);
          if (id === 'school') next.set('onglet', 'ecole'); else next.delete('onglet');
          setParams(next, { replace: true });
        }} tabs={[{ id: 'mine', label: 'Les miennes' }, { id: 'school', label: 'Ressources de l’école' }]} />
      )}
      {toShare.length > 0 && <ShareAllBanner token={token} resources={toShare} onDone={reload} />}
      {scope === 'school' && list.data && (
        <p className="res-help">Ressources partagées par les professeurs de votre école : chacun peut les lire, les modifier, les ajouter aux parcours de ses élèves ou les dupliquer.</p>
      )}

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
                          {item.shared && <Badge tone="neutral">Partagée avec l’école</Badge>}
                          {item.archivedAt ? <Badge tone="neutral">Archivée</Badge> : <small>{changedText(item, profile.id)}</small>}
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
          onSaved={(saved) => { setEditing(null); setOpened(saved); reload(); }}
          reloading={reloading} onReload={() => { reloadStarted.current = false; setReloading(true); reload(); }} />
      )}
      {opened && !editing && (
        <ResourceDetail token={token} profile={profile} resource={opened} onClose={() => setOpened(null)} onEdit={(current) => setEditing(current)}
          onChanged={(changed) => { reload(); if (changed) setOpened(changed); else setOpened(null); }} />
      )}
    </div>
  );
}

/** « Modifiée le … », ou « Modifiée par X le … » quand un collègue l'a modifiée en dernier (EVO-126). */
function changedText(item: TeacherResource, me: string) {
  return item.updatedBy && item.updatedBy.id !== me
    ? `Modifiée par ${item.updatedBy.name} le ${formatDay(item.updatedAt)}` : `Modifiée le ${formatDay(item.updatedAt)}`;
}

/**
 * Bandeau d'un professeur déjà membre d'une école (EVO-126) : rien n'est partagé d'office par la mise à jour ; il
 * partage ses ressources personnelles en une fois (une demande par ressource).
 */
function ShareAllBanner({ token, resources, onDone }: { token: string; resources: TeacherResource[]; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  async function shareAll() {
    setBusy(true);
    setError('');
    let shared = 0;
    try {
      for (const item of resources) {
        await requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(item.id)}/share`, token, { method: 'POST', body: {} });
        shared += 1;
      }
      toast(shared > 1 ? `${shared} ressources sont partagées avec votre école.` : 'Votre ressource est partagée avec votre école.');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
      onDone();
    }
  }
  return (
    <Callout tone="tip" title={resources.length > 1 ? `Partager mes ${resources.length} ressources avec l’école` : 'Partager ma ressource avec l’école'}>
      Les professeurs de votre école pourront les lire, les modifier et les ajouter aux parcours de leurs élèves. Vous pourrez retirer
      une ressource du partage à tout moment.
      <span className="res-banner-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void shareAll()} disabled={busy}>
          <Share2 size={15} aria-hidden="true" /> {busy ? 'Partage…' : 'Tout partager'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDismissed(true)} disabled={busy}>Plus tard</button>
      </span>
      {error && <span role="alert" className="res-error">{error}</span>}
    </Callout>
  );
}

/** Historique d'une ressource : versions, auteurs, champs modifiés (EVO-126). */
function HistoryDrawer({ token, resource, onClose }: { token: string; resource: TeacherResource; onClose: () => void }) {
  const history = useLoad<ResourceHistory>(() => requestApi<ResourceHistory>(`/learning/resources/${encodeURIComponent(resource.id)}/history`, token),
    [resource.id, resource.version, token]);
  return (
    <Drawer title="Historique" description={`« ${resource.title} »`} onClose={onClose}>
      {history.error ? <Callout tone="warning">{history.error}</Callout>
        : !history.data ? <SkeletonCard lines={3} label="Chargement de l’historique…" />
        : !history.data.revisions.length ? <EmptyState icon={<History size={26} />} title="Aucune modification enregistrée" />
        : (
          <ol className="res-history">
            {history.data.revisions.map((revision) => (
              <li key={revision.version}>
                <strong><span translate="no">{revision.editor.name}</span> {revisionLabels[revision.change]}</strong>
                <small>Le {formatDay(revision.editedAt)} · version {revision.version}
                  {revision.fields.length > 0 && ` · ${revision.fields.map((field) => revisionFieldLabels[field]).join(', ')}`}</small>
              </li>
            ))}
          </ol>
        )}
    </Drawer>
  );
}

/** Fiche d'une ressource : aperçu côté élève, puis actions (modifier, ajouter au parcours, proposer, archiver). */
function ResourceDetail({ token, profile, resource, onClose, onEdit, onChanged }: {
  token: string; profile: Profile; resource: TeacherResource; onClose: () => void; onEdit: (resource: TeacherResource) => void;
  onChanged: (resource: TeacherResource | null) => void;
}) {
  const toast = useToast();
  const full = useLoad<TeacherResource>(() => requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(resource.id)}`, token), [resource.id, resource.updatedAt, token]);
  const [share, setShare] = useState<'add' | 'recommend' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState(false);
  const current = full.data ?? resource;
  const canEdit = current.canEdit !== false;
  const canArchive = current.canArchive !== false;

  // EVO-126 : partage avec l'école, retrait du partage, copie personnelle.
  async function act(action: 'share' | 'unshare' | 'duplicate') {
    setBusy(true);
    setError('');
    try {
      const saved = action === 'share'
        ? await requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(resource.id)}/share`, token, { method: 'POST', body: {} })
        : action === 'unshare'
          ? await requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(resource.id)}/unshare`, token, { method: 'POST', body: {} })
          : await requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(resource.id)}/duplicate`, token, { method: 'POST', body: {} });
      toast(action === 'share' ? `« ${saved.title} » est partagée avec votre école.`
        : action === 'unshare' ? `« ${saved.title} » n’est plus partagée : elle redevient une ressource personnelle de son auteur.`
        : `« ${saved.title} » rejoint vos ressources.`);
      onChanged(action === 'unshare' && saved.ownerId !== profile.id ? null : saved);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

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
        {current.shared && (
          <Callout tone="info" title="Partagée avec l’école">
            Créée par <span translate="no">{current.author?.name ?? 'un professeur de l’école'}</span>
            {current.updatedBy ? <>, modifiée par <span translate="no">{current.updatedBy.name}</span> le {formatDay(current.updatedAt)}</> : null}.
            Les professeurs de l’école peuvent la modifier ; l’historique garde chaque version.
          </Callout>
        )}
        {current.archivedAt && <Callout tone="info" title={`Archivée le ${formatDay(current.archivedAt)}`}>Elle reste visible dans les séances où elle est déjà placée, mais ne se propose plus.</Callout>}
        <div className="res-detail-preview">
          <span className="res-label">Aperçu côté élève</span>
          {full.error ? <Callout tone="warning">{full.error}</Callout> : !full.data ? <SkeletonCard lines={3} label="Chargement de l’aperçu…" />
            : <ResourceView resource={full.data} token={token} />}
        </div>
        <div className="res-detail-tools">
          {current.canShare && (current.shared
            ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => void act('unshare')} disabled={busy}><Lock size={15} aria-hidden="true" /> Retirer du partage</button>
            : <button type="button" className="btn btn-soft btn-sm" onClick={() => void act('share')} disabled={busy}><Share2 size={15} aria-hidden="true" /> Partager avec l’école</button>)}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void act('duplicate')} disabled={busy}><Copy size={15} aria-hidden="true" /> Dupliquer</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setHistory(true)}><History size={15} aria-hidden="true" /> Historique</button>
        </div>
        {!current.archivedAt && (canEdit || canArchive) && (
          <div className="res-detail-tools">
            {canEdit && <button type="button" className="btn btn-soft btn-sm" onClick={() => onEdit(current)}><PencilLine size={15} aria-hidden="true" /> Modifier</button>}
            {!canArchive ? null : confirm ? (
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
      {history && <HistoryDrawer token={token} resource={current} onClose={() => setHistory(false)} />}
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
