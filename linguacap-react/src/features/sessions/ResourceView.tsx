/**
 * Ressource du professeur affichée à l'élève (séance, proposition) ou en aperçu au professeur (EVO-014, §3.4) : image,
 * lecteur de son, « Ouvrir le document » (nouvel onglet, jamais dans un cadre), lien avec son domaine, consigne.
 * L'adresse signée d'un fichier vit 300 s : elle est redemandée avant expiration et après une erreur de lecture.
 */
import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, Link2 } from 'lucide-react';
import { AudioPlayer, Callout } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { formatBytes, linkDomain, resourceKindLabels, type ResourceFile, type TeacherResource, type TeacherResourceView } from '../../integration/sessions';
import { LessonContent } from '../pilot/LessonContent';
import { ResourceKindIcon } from './resource-kinds';
import './sessions.css';

/** Adresse signée tenue à jour (lecture de `GET /learning/resources/{id}` avant expiration). */
function useSignedFile(resource: TeacherResourceView, token: string | undefined) {
  const [file, setFile] = useState<ResourceFile | null>(resource.file ?? null);
  const [failed, setFailed] = useState(false);
  const refreshing = useRef(false);
  useEffect(() => { setFile(resource.file ?? null); setFailed(false); }, [resource.id, resource.file?.url]);

  async function refresh() {
    if (!token || refreshing.current) return;
    refreshing.current = true;
    try {
      const fresh = await requestApi<TeacherResource>(`/learning/resources/${encodeURIComponent(resource.id)}`, token);
      setFile(fresh.file ?? null);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      refreshing.current = false;
    }
  }
  useEffect(() => {
    if (!file || !token) return;
    const delay = Date.parse(file.expiresAt) - Date.now() - 20_000;
    if (!Number.isFinite(delay)) return;
    const timer = window.setTimeout(() => void refresh(), Math.max(1_000, delay));
    return () => window.clearTimeout(timer);
  }, [file?.expiresAt, token]);
  return { file, failed, retry: () => void refresh() };
}

export function ResourceView({ resource, token, showInstructions = true }: {
  /** `null` : ressource retirée (professeur supprimé, EVO-049) ou inaccessible. */
  resource: TeacherResourceView | null | undefined;
  /** Jeton du lecteur : sert à renouveler l'adresse signée d'un fichier. */
  token?: string;
  showInstructions?: boolean;
}) {
  if (!resource) {
    return <Callout tone="info" title="Ressource retirée">Cette ressource n’est plus disponible. Passez à l’activité suivante ou écrivez à votre professeur.</Callout>;
  }
  return <ResourceBody resource={resource} token={token} showInstructions={showInstructions} />;
}

function ResourceBody({ resource, token, showInstructions }: { resource: TeacherResourceView; token?: string; showInstructions: boolean }) {
  const { file, failed, retry } = useSignedFile(resource, token);
  const instructions = resource.instructions.trim();
  const unavailable = <Callout tone="warning" title="Fichier momentanément indisponible">
    Le fichier ne s’ouvre pas pour le moment. {token ? <button type="button" className="text-link" onClick={retry}>Réessayer</button> : null}
  </Callout>;

  return (
    <div className={`res-view is-${resource.kind}`}>
      {showInstructions && instructions && resource.kind !== 'instruction' && (
        <div className="res-instructions">
          <span className="res-label">Consigne du professeur</span>
          <LessonContent text={instructions} compact />
        </div>
      )}
      {resource.kind === 'instruction' ? (
        <div className="res-instruction-body"><LessonContent text={instructions || resource.title} compact /></div>
      ) : resource.kind === 'image' ? (
        file && !failed ? (
          <figure className="res-figure">
            <img src={file.url} alt={resource.title} loading="lazy" onError={retry} />
            <figcaption>{resource.title}</figcaption>
          </figure>
        ) : unavailable
      ) : resource.kind === 'audio' ? (
        file && !failed ? <AudioPlayer src={file.url} title={resource.title} onError={retry} /> : unavailable
      ) : resource.kind === 'document' ? (
        file && !failed ? (
          <div className="res-open">
            <span className="res-open-icon" aria-hidden="true"><FileText size={22} /></span>
            <span className="res-open-text"><strong>{resource.title}</strong><small>Document PDF · {formatBytes(file.size)} · s’ouvre dans un nouvel onglet</small></span>
            <a className="btn btn-primary" href={file.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={17} aria-hidden="true" /> Ouvrir le document
            </a>
          </div>
        ) : unavailable
      ) : resource.url ? (
        <div className="res-open">
          <span className="res-open-icon is-link" aria-hidden="true"><Link2 size={22} /></span>
          <span className="res-open-text"><strong>{resource.title}</strong><small>Site externe : {linkDomain(resource.url) || 'adresse illisible'}</small></span>
          <a className="btn btn-primary" href={resource.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={17} aria-hidden="true" /> Ouvrir le lien
          </a>
        </div>
      ) : unavailable}
    </div>
  );
}

/** Ligne compacte d'une ressource (listes) : icône du genre, titre, genre et durée. */
export function ResourceLine({ resource }: { resource: Pick<TeacherResourceView, 'kind' | 'title' | 'estimatedMinutes'> & { levelCode?: string | null } }) {
  return (
    <span className="res-line">
      <ResourceKindIcon kind={resource.kind} />
      <span className="res-line-text"><strong>{resource.title}</strong>
        <small>{resourceKindLabels[resource.kind]} · {resource.estimatedMinutes} min{resource.levelCode ? ` · ${resource.levelCode}` : ''}</small></span>
    </span>
  );
}
