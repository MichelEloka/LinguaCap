/**
 * Éditeur d'une ressource du professeur (EVO-014, §3.4), dans un panneau : genre (document, image, son, lien, consigne),
 * titre, dépôt du fichier avec sa progression et son aperçu, lien `https://`, consigne, durée estimée, langue et niveau
 * facultatif. Formats (Q6) : PDF 10 Mo ; JPEG, PNG, WebP 5 Mo ; MP3, WAV, M4A 15 Mo.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Save, Upload, X } from 'lucide-react';
import { ProgressBar } from '../../components/ui';
import { AudioPlayer, Callout, Drawer, Segmented, useToast } from '../../design/kit';
import type { Profile } from '../../integration/api';
import { requestApi } from '../../integration/api';
import { useLanguages } from '../../integration/languages';
import { languageName } from '../../domain/languages';
import { levelCodes, type LevelCode } from '../../integration/v2';
import {
  SESSION_LIMITS, checkResourceFile, formatBytes, isFileKind, isHttpsUrl, linkDomain, resourceFormats, resourceKindLabels, resourceKinds,
  sendResourceFile, type ResourceKind, type ResourceRequest, type TeacherResource, type UploadStep,
} from '../../integration/sessions';
import { errorText } from '../pilot/staff-contracts';
import { ResourceView } from './ResourceView';
import './sessions.css';

type FileKind = 'document' | 'image' | 'audio';
interface Upload { name: string; size: number; preview: string | null; step: UploadStep | 'done' | 'failed'; progress: number; fileId: string | null; error: string }

const stepLabels: Record<UploadStep | 'done' | 'failed', string> = {
  reserve: 'Préparation du dépôt…', upload: 'Envoi du fichier…', finalize: 'Vérification du fichier…', done: 'Fichier déposé', failed: 'Dépôt impossible',
};
const fileHints: Record<FileKind, string> = {
  document: 'Exportez votre document sans métadonnées (auteur, logiciel) : celles d’un PDF ne sont pas retirées.',
  image: 'Les images JPEG et PNG sont réencodées sans métadonnées (lieu, appareil), 2 000 pixels au plus ; une image WebP doit déjà tenir dans 2 000 pixels et ne pas être animée.',
  audio: 'Un enregistrement court et net : l’élève l’écoute autant de fois qu’il veut.',
};

export function ResourceEditor({ token, profile, resource, onClose, onSaved, onReload, reloading = false }: {
  token: string; profile: Profile; resource: TeacherResource | null; onClose: () => void; onSaved: (resource: TeacherResource) => void;
  /** Ressource d'école modifiée entre-temps par un collègue (409) : fermer et relire la version à jour. */
  onReload?: () => void;
  /** Relecture en cours après « Recharger la ressource » : l'éditeur se fermera quand la version à jour sera lue. */
  reloading?: boolean;
}) {
  const toast = useToast();
  const ids = { title: useId(), url: useId(), text: useId(), minutes: useId(), level: useId(), file: useId() };
  const { languages } = useLanguages(token);
  const available = (languages ?? []).filter((language) => language.status === 'available');
  const preferred = resource?.languageId ?? profile.teacherProfile?.languages.find((code) => available.some((language) => language.id === code))
    ?? profile.languageId ?? available[0]?.id ?? 'de';
  const [kind, setKind] = useState<ResourceKind>(resource?.kind ?? 'document');
  const [title, setTitle] = useState(resource?.title ?? '');
  const [url, setUrl] = useState(resource?.url ?? '');
  const [instructions, setInstructions] = useState(resource?.instructions ?? '');
  const [minutes, setMinutes] = useState(String(resource?.estimatedMinutes ?? 10));
  const [languageId, setLanguageId] = useState(preferred);
  const [levelCode, setLevelCode] = useState<LevelCode | ''>(resource?.levelCode ?? '');
  const [upload, setUpload] = useState<Upload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  // EVO-126 : professeur membre d'une école (partage par défaut à la création), conflit de version (409).
  const inSchool = profile.role === 'teacher' && profile.school?.status === 'active' && profile.school.role !== 'learner';
  const [share, setShare] = useState(true);
  const [stale, setStale] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => { abort.current?.abort(); }, []);
  useEffect(() => () => { if (upload?.preview?.startsWith('blob:')) URL.revokeObjectURL(upload.preview); }, [upload?.preview]);

  const fileKind = isFileKind(kind) ? kind as FileKind : null;
  const keepsFile = Boolean(resource?.fileId && resource.kind === kind);
  const fileId = upload?.fileId ?? (keepsFile ? resource?.fileId ?? null : null);
  const duration = Number(minutes);
  const problems = {
    title: title.trim().length < 2 ? 'Donnez un titre (2 caractères au moins).' : '',
    url: kind === 'link' && !isHttpsUrl(url) ? 'Collez une adresse qui commence par https://.' : '',
    text: kind === 'instruction' && !instructions.trim() ? 'Écrivez la consigne.' : '',
    minutes: !Number.isInteger(duration) || duration < SESSION_LIMITS.minutes.min || duration > SESSION_LIMITS.minutes.max ? 'Durée de 1 à 120 minutes.' : '',
    file: fileKind && !fileId ? 'Déposez le fichier de la ressource.' : '',
  };
  const invalid = Object.values(problems).some(Boolean) || (upload !== null && upload.step !== 'done' && upload.step !== 'failed');

  async function choose(file: File | undefined) {
    if (!file || !fileKind) return;
    abort.current?.abort();
    const problem = checkResourceFile(fileKind, file);
    if (problem) { setUpload({ name: file.name, size: file.size, preview: null, step: 'failed', progress: 0, fileId: null, error: problem }); return; }
    const preview = fileKind === 'document' ? null : URL.createObjectURL(file);
    setUpload({ name: file.name, size: file.size, preview, step: 'reserve', progress: 0, fileId: null, error: '' });
    if (!title.trim()) setTitle(file.name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[-_]+/g, ' ').slice(0, SESSION_LIMITS.title));
    const controller = new AbortController();
    abort.current = controller;
    try {
      const done = await sendResourceFile(token, file, (step, progress) => {
        setUpload((current) => current && { ...current, step, progress: progress ?? (step === 'finalize' ? 100 : current.progress) });
      }, controller.signal);
      setUpload((current) => current && { ...current, step: 'done', progress: 100, fileId: done.id });
    } catch (failure) {
      if (controller.signal.aborted) return;
      setUpload((current) => current && { ...current, step: 'failed', error: errorText(failure) });
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (invalid || busy) return;
    setBusy(true);
    setError('');
    const body: ResourceRequest = {
      kind, title: title.trim(), instructions: instructions.trim(), estimatedMinutes: duration, languageId, levelCode: levelCode || null,
      ...(kind === 'link' ? { url: url.trim() } : {}), ...(fileKind && fileId ? { fileId } : {}),
      // EVO-126 : version lue (409 si un collègue l'a modifiée entre-temps) ; partage avec l'école à la création.
      ...(resource && typeof resource.version === 'number' ? { version: resource.version } : {}),
      ...(!resource && inSchool ? { shareWithSchool: share } : {}),
    };
    try {
      const saved = resource
        ? await requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(resource.id)}`, token, { method: 'PUT', body })
        : await requestApi<TeacherResource>('/learning/resources', token, { method: 'POST', body });
      toast(resource ? `« ${saved.title} » est enregistrée.` : saved.shared ? `« ${saved.title} » est partagée avec votre école.` : `« ${saved.title} » rejoint vos ressources.`);
      onSaved(saved);
    } catch (failure) {
      setError(errorText(failure));
      setStale((failure as { status?: unknown }).status === 409 && Boolean(resource?.shared));
    } finally {
      setBusy(false);
    }
  }

  const show = (field: keyof typeof problems) => (touched ? problems[field] : '');
  const domain = kind === 'link' ? linkDomain(url.trim()) : '';
  const footer = (
    <div className="res-editor-foot">
      <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Annuler</button>
      <button type="submit" form={ids.file} className="btn btn-primary" disabled={busy || (touched && invalid)}>
        <Save size={17} aria-hidden="true" /> {busy ? 'Enregistrement…' : resource ? 'Enregistrer' : 'Créer la ressource'}
      </button>
    </div>
  );

  return (
    <Drawer wide title={resource ? 'Modifier la ressource' : 'Nouvelle ressource'} onClose={onClose} footer={footer}
      description="Réutilisable pour plusieurs élèves : dans une séance, ou proposée hors planning.">
      <form id={ids.file} className="res-editor" onSubmit={(event) => void save(event)} noValidate>
        <div className="res-field">
          <span className="res-label" id={`${ids.title}-kind`}>Genre</span>
          <Segmented label="Genre de ressource" value={kind} onChange={(value) => { setKind(value); setUpload(null); abort.current?.abort(); }}
            options={resourceKinds.map((value) => ({ value, label: resourceKindLabels[value] }))} />
        </div>

        <label htmlFor={ids.title} className="res-field">Titre
          <input id={ids.title} value={title} maxLength={SESSION_LIMITS.title} onChange={(event) => setTitle(event.target.value)}
            placeholder="Fiche : les verbes séparables" aria-invalid={Boolean(show('title'))} aria-describedby={show('title') ? `${ids.title}-error` : undefined} />
          {show('title') && <small className="res-error" id={`${ids.title}-error`}>{show('title')}</small>}
        </label>

        {fileKind && (
          <div className="res-field">
            <span className="res-label">Fichier <small>· {resourceFormats[fileKind].hint}</small></span>
            <div className={`res-drop${upload?.step === 'failed' ? ' is-failed' : upload?.step === 'done' ? ' is-done' : ''}`}>
              {upload ? (
                <div className="res-upload" aria-live="polite">
                  <span className="res-upload-head">
                    <strong>{upload.name}</strong><small>{formatBytes(upload.size)} · {stepLabels[upload.step]}</small>
                    {upload.step !== 'done' && upload.step !== 'failed' && (
                      <button type="button" className="icon-button" aria-label="Annuler le dépôt" onClick={() => { abort.current?.abort(); setUpload(null); }}><X size={17} aria-hidden="true" /></button>
                    )}
                  </span>
                  {upload.step !== 'failed' && upload.step !== 'done' && <ProgressBar value={upload.progress} label={`Dépôt de ${upload.name} : ${upload.progress} %`} />}
                  {upload.step === 'done' && <span className="res-upload-ok"><CheckCircle2 size={16} aria-hidden="true" /> Fichier vérifié et déposé</span>}
                  {upload.step === 'failed' && <span className="res-error" role="alert">{upload.error}</span>}
                  {upload.preview && fileKind === 'image' && upload.step !== 'failed' && <img className="res-thumb" src={upload.preview} alt={`Aperçu de ${upload.name}`} />}
                  {upload.preview && fileKind === 'audio' && upload.step === 'done' && <AudioPlayer src={upload.preview} title={upload.name} compact />}
                </div>
              ) : keepsFile ? (
                <p className="res-drop-note">Le fichier actuel est conservé. Choisissez-en un autre pour le remplacer.</p>
              ) : (
                <p className="res-drop-note">Aucun fichier déposé.</p>
              )}
              <label className="btn btn-soft res-pick">
                <Upload size={17} aria-hidden="true" /> {upload || keepsFile ? 'Choisir un autre fichier' : 'Choisir un fichier'}
                <input type="file" className="sr-only" accept={resourceFormats[fileKind].accept}
                  onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ''; }} />
              </label>
            </div>
            <small className="res-help">{fileHints[fileKind]}</small>
            {show('file') && <small className="res-error">{show('file')}</small>}
          </div>
        )}

        {kind === 'link' && (
          <label htmlFor={ids.url} className="res-field">Adresse du lien
            <input id={ids.url} type="url" inputMode="url" value={url} maxLength={SESSION_LIMITS.url} onChange={(event) => setUrl(event.target.value)}
              placeholder="https://" aria-invalid={Boolean(show('url'))} />
            <small className={show('url') ? 'res-error' : 'res-help'}>{show('url') || (domain ? `S’ouvrira sur ${domain}, dans un nouvel onglet.` : 'Liens https:// seulement ; pour une vidéo, un lien suffit.')}</small>
          </label>
        )}

        <label htmlFor={ids.text} className="res-field">{kind === 'instruction' ? 'Consigne' : 'Consigne pour l’élève (facultative)'}
          <textarea id={ids.text} rows={kind === 'instruction' ? 7 : 3} maxLength={SESSION_LIMITS.instructions} value={instructions}
            onChange={(event) => setInstructions(event.target.value)} aria-invalid={Boolean(show('text'))}
            placeholder={kind === 'instruction' ? 'Écrivez cinq phrases au passé composé sur votre week-end.\n\n- Utilisez au moins deux verbes avec « sein ».' : 'Écoutez deux fois, puis notez les trois informations demandées.'} />
          <small className={show('text') ? 'res-error' : 'res-help'}>{show('text') || `Une ligne qui commence par « - » devient une liste. ${instructions.length} / ${SESSION_LIMITS.instructions}`}</small>
        </label>

        <div className="res-fields">
          <label htmlFor={ids.minutes} className="res-field">Durée estimée (minutes)
            <input id={ids.minutes} type="number" inputMode="numeric" min={1} max={120} value={minutes} onChange={(event) => setMinutes(event.target.value)}
              aria-invalid={Boolean(show('minutes'))} />
            {show('minutes') && <small className="res-error">{show('minutes')}</small>}
          </label>
          <label htmlFor={ids.level} className="res-field">Niveau (facultatif)
            <select id={ids.level} value={levelCode} onChange={(event) => setLevelCode(event.target.value as LevelCode | '')}>
              <option value="">Tous niveaux</option>
              {levelCodes.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
          {available.length > 1 ? (
            <label className="res-field">Langue
              <select value={languageId} onChange={(event) => setLanguageId(event.target.value)}>
                {available.map((language) => <option key={language.id} value={language.id}>{language.name}</option>)}
              </select>
            </label>
          ) : (
            <span className="res-field"><span className="res-label">Langue</span><span className="res-static">{languageName(languageId)}</span></span>
          )}
        </div>

        {resource && kind === resource.kind && !upload && (kind === 'instruction' || kind === 'link') && (
          <div className="res-field">
            <span className="res-label">Aperçu côté élève</span>
            <ResourceView resource={{ ...resource, title: title || resource.title, instructions, url: kind === 'link' ? url : null }} token={token} showInstructions={false} />
          </div>
        )}
        {!resource && inSchool && (
          <label className="res-field res-share-toggle">
            <span><input type="checkbox" checked={share} onChange={(event) => setShare(event.target.checked)} /> Partager avec les professeurs de mon école</span>
            <small className="res-help">Ils pourront la lire, la modifier et l’ajouter aux parcours de leurs élèves ; l’historique garde chaque modification.</small>
          </label>
        )}
        {error && (
          <div role="alert">
            <Callout tone="warning" title="Enregistrement impossible">
              {error}
              {stale && onReload && <> <button type="button" className="btn btn-soft btn-sm" onClick={onReload} disabled={reloading} aria-busy={reloading}>
                {reloading ? 'Rechargement…' : 'Recharger la ressource'}</button></>}
            </Callout>
          </div>
        )}
      </form>
    </Drawer>
  );
}
