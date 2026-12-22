/**
 * Pièces jointes de la messagerie (EVO-129) : choix et envoi des fichiers depuis le compositeur (dépôt direct dans
 * l'espace privé, contrôle du type par le service, progression, retrait avant l'envoi) et affichage dans une bulle (aperçu
 * des images, lecteur des sons, téléchargement des documents). Les fichiers ne sont jamais publics : chaque lecture
 * demande une adresse signée de 5 minutes, gardée le temps de sa validité.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, FileText, Loader2, Music, Paperclip, X } from 'lucide-react';
import { mockMessageFileUpload, requestApi, uploadToStorage, supabase } from '../../integration/api';
import {
  attachmentAccept, attachmentLimits, attachmentMime, attachmentProblem, fileSizeLabel, type AttachmentLink, type AttachmentUpload,
  type MessageAttachment,
} from '../../integration/exchanges';
import { errorText } from './common';

// ---------------------------------------------------------------------------------------------------------------------
// Adresses de lecture (mémoire de l'onglet, le temps de leur validité)
// ---------------------------------------------------------------------------------------------------------------------

const links = new Map<string, { url: string; until: number }>();
const waiting = new Map<string, Promise<string | null>>();

/** Adresse signée d'une pièce jointe (null si elle n'est plus lisible) ; regroupe les demandes simultanées. */
export function attachmentUrl(token: string, id: string): Promise<string | null> {
  const known = links.get(id);
  if (known && known.until > Date.now() + 15_000) return Promise.resolve(known.url);
  const pending = waiting.get(id);
  if (pending) return pending;
  const request = requestApi<{ links: AttachmentLink[] }>('/messages/attachments/links', token, { method: 'POST', body: { ids: [id] } })
    .then((result) => {
      const link = result.links.find((item) => item.id === id);
      if (!link) return null;
      links.set(id, { url: link.url, until: link.expiresAt ? new Date(link.expiresAt).getTime() : Date.now() + 240_000 });
      return link.url;
    })
    .finally(() => waiting.delete(id));
  waiting.set(id, request);
  return request;
}

function useAttachmentUrl(token: string, id: string, enabled: boolean) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    attachmentUrl(token, id).then((value) => { if (active) { setUrl(value); setFailed(!value); } }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [token, id, enabled]);
  return { url, failed };
}

// ---------------------------------------------------------------------------------------------------------------------
// Affichage dans une bulle
// ---------------------------------------------------------------------------------------------------------------------

function ImageAttachment({ token, attachment }: { token: string; attachment: MessageAttachment }) {
  const { url, failed } = useAttachmentUrl(token, attachment.id, true);
  if (failed) return <FileAttachment token={token} attachment={attachment} />;
  return (
    <a className="ex-file-image" href={url ?? undefined} target="_blank" rel="noopener noreferrer"
      aria-label={`Ouvrir l’image ${attachment.name}`} onClick={(event) => { if (!url) event.preventDefault(); }}>
      {url ? <img src={url} alt={attachment.name} loading="lazy" /> : <span className="ex-file-placeholder" aria-hidden="true"><Loader2 size={18} className="ex-spin" /></span>}
    </a>
  );
}

function AudioAttachment({ token, attachment }: { token: string; attachment: MessageAttachment }) {
  const [listen, setListen] = useState(false);
  const { url, failed } = useAttachmentUrl(token, attachment.id, listen);
  if (listen && url) {
    return (
      <span className="ex-file-audio">
        <span className="ex-file-name" translate="no">{attachment.name}</span>
        {/* Son d'une personne : pas de transcription disponible. */}
        <audio controls src={url} autoPlay aria-label={`Écouter ${attachment.name}`} />
      </span>
    );
  }
  return (
    <span className="ex-file">
      <Music size={18} aria-hidden="true" />
      <span className="ex-file-text"><span className="ex-file-name" translate="no">{attachment.name}</span><small>{fileSizeLabel(attachment.size)}</small></span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setListen(true)} disabled={listen && !failed}>
        {listen && !url && !failed ? <Loader2 size={15} className="ex-spin" aria-hidden="true" /> : null} Écouter</button>
    </span>
  );
}

function FileAttachment({ token, attachment }: { token: string; attachment: MessageAttachment }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function open() {
    setBusy(true);
    setError('');
    try {
      const url = await attachmentUrl(token, attachment.id);
      if (!url) { setError('Ce fichier n’est plus disponible.'); return; }
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.relList.add('noopener', 'noreferrer');
      link.download = attachment.name;
      document.body.append(link);
      link.click();
      link.remove();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="ex-file">
      <FileText size={18} aria-hidden="true" />
      <span className="ex-file-text"><span className="ex-file-name" translate="no">{attachment.name}</span>
        <small>{error || fileSizeLabel(attachment.size)}</small></span>
      <button type="button" className="icon-button ex-file-get" onClick={() => void open()} disabled={busy}
        aria-label={`Télécharger ${attachment.name}`} title="Télécharger">
        {busy ? <Loader2 size={16} className="ex-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
      </button>
    </span>
  );
}

/** Pièces jointes d'un message : images en aperçu, sons à écouter, documents à télécharger. */
export function AttachmentList({ token, attachments }: { token: string; attachments: readonly MessageAttachment[] | undefined }) {
  if (!attachments?.length) return null;
  const images = attachments.filter((item) => item.kind === 'image');
  const others = attachments.filter((item) => item.kind !== 'image');
  return (
    <div className="ex-files" role="group" aria-label="Pièces jointes">
      {images.length > 0 && <div className={`ex-file-images${images.length > 1 ? ' is-many' : ''}`}>
        {images.map((item) => <ImageAttachment key={item.id} token={token} attachment={item} />)}</div>}
      {others.map((item) => item.kind === 'audio' ? <AudioAttachment key={item.id} token={token} attachment={item} />
        : <FileAttachment key={item.id} token={token} attachment={item} />)}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Compositeur : choix, envoi, retrait
// ---------------------------------------------------------------------------------------------------------------------

export interface ComposerFile {
  key: string; name: string; size: number; status: 'uploading' | 'ready' | 'failed'; progress: number;
  attachment: MessageAttachment | null; error: string;
}

async function storageToken(token: string) {
  try {
    const result = await supabase?.auth.getSession();
    return result?.data.session?.access_token ?? token;
  } catch {
    return token;
  }
}

/**
 * Fichiers joints d'un message en cours d'écriture : chaque fichier choisi est réservé, déposé puis contrôlé ; « prêt »
 * quand le service l'a accepté. `clear` vide la liste après l'envoi.
 */
export function useComposerFiles(token: string | null) {
  const [files, setFiles] = useState<ComposerFile[]>([]);
  const aborts = useRef(new Map<string, AbortController>());
  useEffect(() => () => { aborts.current.forEach((controller) => controller.abort()); }, []);
  const update = (key: string, change: Partial<ComposerFile>) =>
    setFiles((list) => list.map((item) => item.key === key ? { ...item, ...change } : item));

  async function send(file: File, key: string) {
    if (!token) return;
    const mimeType = attachmentMime(file) as string;
    const controller = new AbortController();
    aborts.current.set(key, controller);
    try {
      const upload = await requestApi<AttachmentUpload>('/messages/attachments', token, { method: 'POST',
        body: { fileName: file.name, mimeType, size: file.size } });
      if (upload.uploadUrl) {
        await uploadToStorage(upload.uploadUrl, file, upload.mimeType ?? mimeType, await storageToken(token),
          (value) => update(key, { progress: value }), controller.signal);
      } else {
        await mockMessageFileUpload(upload.id, file);
      }
      update(key, { progress: 100 });
      const attachment = await requestApi<MessageAttachment>(`/messages/attachments/${encodeURIComponent(upload.id)}/finalize`, token,
        { method: 'POST', body: {} });
      update(key, { status: 'ready', attachment });
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') return;
      update(key, { status: 'failed', error: errorText(failure) });
    } finally {
      aborts.current.delete(key);
    }
  }

  function add(list: FileList | File[]) {
    const chosen = [...list];
    const room = attachmentLimits.perMessage - files.length;
    const accepted = chosen.slice(0, Math.max(0, room));
    const added: ComposerFile[] = accepted.map((file) => {
      const problem = attachmentProblem(file);
      return { key: crypto.randomUUID(), name: file.name, size: file.size, status: problem ? 'failed' : 'uploading', progress: 0,
        attachment: null, error: problem ?? '' };
    });
    if (chosen.length > accepted.length) {
      added.push({ key: crypto.randomUUID(), name: 'Pièces jointes', size: 0, status: 'failed', progress: 0, attachment: null,
        error: 'Un message porte 5 pièces jointes au plus.' });
    }
    setFiles((current) => [...current, ...added]);
    accepted.forEach((file, index) => { if (added[index].status === 'uploading') void send(file, added[index].key); });
  }

  function remove(key: string) {
    aborts.current.get(key)?.abort();
    setFiles((list) => list.filter((item) => item.key !== key));
  }

  const ready = files.filter((item) => item.status === 'ready' && item.attachment).map((item) => item.attachment as MessageAttachment);
  const uploading = files.some((item) => item.status === 'uploading');
  return { files, ready, uploading, add, remove, clear: () => setFiles([]) };
}

/** Bouton « Joindre un fichier » (choix multiple). */
export function AttachButton({ onFiles, disabled }: { onFiles: (files: FileList) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="icon-button ex-tool" aria-label="Joindre un fichier" title="Joindre un fichier (10 Mo au plus)"
        disabled={disabled} onClick={() => input.current?.click()}>
        <Paperclip size={19} aria-hidden="true" />
      </button>
      <input ref={input} type="file" multiple accept={attachmentAccept} hidden tabIndex={-1} aria-hidden="true"
        onChange={(event) => { if (event.target.files?.length) onFiles(event.target.files); event.target.value = ''; }} />
    </>
  );
}

/** Fichiers choisis au-dessus du champ : progression, prêt ou refusé (raison), retrait. */
export function ComposerFileList({ files, onRemove }: { files: ComposerFile[]; onRemove: (key: string) => void }) {
  if (!files.length) return null;
  return (
    <ul className="ex-composer-files" aria-label="Fichiers joints">
      {files.map((file) => (
        <li key={file.key} className={`ex-composer-file is-${file.status}`}>
          {file.status === 'failed' ? <AlertCircle size={15} aria-hidden="true" /> : file.status === 'uploading'
            ? <Loader2 size={15} className="ex-spin" aria-hidden="true" /> : <Paperclip size={15} aria-hidden="true" />}
          <span className="ex-file-text">
            <span className="ex-file-name" translate="no">{file.name}</span>
            <small role={file.status === 'failed' ? 'alert' : undefined}>
              {file.status === 'failed' ? file.error : file.status === 'uploading' ? `Envoi… ${file.progress} %` : `Prêt · ${fileSizeLabel(file.size)}`}
            </small>
          </span>
          <button type="button" className="icon-button" onClick={() => onRemove(file.key)} aria-label={`Retirer ${file.name}`} title="Retirer">
            <X size={15} aria-hidden="true" /></button>
        </li>
      ))}
    </ul>
  );
}
