/*
 * Contrat JSON de EVO-014 (contrat 1.15.0) : séance modifiée par le professeur (modifications du planificateur), ressources
 * du professeur (Apprentissage et Médias) et cours proposés hors planning. Les records Java sérialisent à l'identique :
 * un champ facultatif vaut `null`. Erreurs : `{ code, message }` (400 forme, 403 tiers, 404 séance ou activité, 409 règle
 * ou débit, 422 fichier non conforme).
 *
 * Ce module ne contient que des types, des libellés, de petites aides et le dépôt d'un fichier de ressource.
 */
import { isMockMode, requestApi, supabase, uploadToStorage } from './api';
import type { LevelCode, PathProposal } from './v2';

// ---------------------------------------------------------------------------------------------------------------------
// Modifications d'une séance (learning.path_adjustments)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Genres enregistrés : `day` (exception d'un jour : nombre et durée des séances de ce jour), `skip` (activité retirée),
 * `order` (activité ou module placé avant une autre activité, ou en tête si `beforeActivityId` est null), `note` (note pour
 * l'élève attachée à une activité). « Changer la date » (`move_session`) crée deux exceptions `day` liées par `groupId`.
 */
export type AdjustmentKind = 'day' | 'skip' | 'order' | 'note';

/** Corps de POST /learning/paths/{pathId}/adjustments. */
export type AdjustmentRequest =
  | { kind: 'day'; date: string; sessions: number; minutes: number }
  | { kind: 'move_session'; sessionId: string; toDate: string }
  | { kind: 'skip'; activityId: string }
  | { kind: 'order'; activityId?: string; moduleId?: string; beforeActivityId: string | null }
  | { kind: 'note'; activityId: string; note: string };

export interface PathAdjustment {
  id: string;
  kind: AdjustmentKind;
  /** Exception de jour : date, nombre de séances (0 à 6) et durée (10 à 240 min) ; null pour les autres genres. */
  date: string | null;
  sessions: number | null;
  minutes: number | null;
  activityId: string | null;
  moduleId: string | null;
  beforeActivityId: string | null;
  /** Titre de l'activité ou du module concerné (null pour une exception de jour). */
  title: string | null;
  note: string | null;
  /** Les deux exceptions d'un déplacement partagent ce groupe et s'annulent ensemble. */
  groupId: string | null;
  /** Moitié d'un déplacement : jour quitté (`from`) ou jour choisi (`to`) ; null hors déplacement (absent d'un service antérieur). */
  move?: 'from' | 'to' | null;
  createdBy: { id: string; name: string };
  createdAt: string;
  cancelledAt: string | null;
}

/** Réponse 201 de POST …/adjustments. */
export interface AdjustmentCreated { adjustments: PathAdjustment[]; proposal: PathProposal }
/** GET /learning/paths/{pathId}/adjustments (référent, administration ; l'élève en lecture). */
export interface AdjustmentList { adjustments: PathAdjustment[] }
/** Réponse de POST …/adjustments/{id}/cancel (le groupe d'un déplacement s'annule ensemble). */
export interface AdjustmentCancelled { proposal: PathProposal }

/** Limites du contrat (contrôlées aussi par le service). */
export const SESSION_LIMITS = {
  note: 500, recommendationNote: 300, title: 120, instructions: 3000, minutes: { min: 1, max: 120 }, url: 2048,
} as const;

/** Note du professeur affichée à l'élève au-dessus d'une activité (ActivityDetail.teacherNote). */
export interface TeacherNote { text: string; authorName: string; createdAt: string }

// ---------------------------------------------------------------------------------------------------------------------
// Ressources du professeur (learning.teacher_resources, media.teacher_files)
// ---------------------------------------------------------------------------------------------------------------------

export type ResourceKind = 'document' | 'image' | 'audio' | 'link' | 'instruction';
export const resourceKinds: readonly ResourceKind[] = ['document', 'image', 'audio', 'link', 'instruction'];
/** Genres qui portent un fichier déposé chez Médias. */
export const fileKinds: readonly ResourceKind[] = ['document', 'image', 'audio'];
export const isFileKind = (kind: ResourceKind) => fileKinds.includes(kind);

/** Fichier lisible : adresse signée de 300 s, servie seulement à un lecteur autorisé. */
export interface ResourceFile { url: string; mimeType: string; size: number; expiresAt: string }

export interface TeacherResource {
  id: string;
  ownerId: string;
  kind: ResourceKind;
  title: string;
  /** Consigne (texte du professeur, rendu par LessonContent) ; « » si aucune. */
  instructions: string;
  /** Lien `https://` (genre `link`) ; null sinon. */
  url: string | null;
  /** Fichier chez Médias (document, image, son) ; null sinon. */
  fileId: string | null;
  estimatedMinutes: number;
  languageId: string;
  levelCode: LevelCode | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  /** Adresse signée (GET /learning/resources/{id}) ; null dans la liste ou sans fichier. */
  file?: ResourceFile | null;
  /**
   * Ressources d'école (EVO-126) : école qui la partage (null : personnelle), auteur, dernier à l'avoir modifiée, version
   * à renvoyer au PUT (409 si un collègue l'a modifiée entre-temps) et droits de l'appelant. Absents d'un service
   * antérieur : ressource personnelle de son auteur.
   */
  schoolId?: string | null;
  shared?: boolean;
  author?: { id: string; name: string } | null;
  updatedBy?: { id: string; name: string } | null;
  version?: number;
  canEdit?: boolean;
  canArchive?: boolean;
  canShare?: boolean;
}
/** Entrée de l'historique d'une ressource (GET /learning/resources/{id}/history). */
export interface ResourceRevision {
  version: number; editedAt: string; editor: { id: string; name: string };
  change: 'created' | 'edited' | 'shared' | 'unshared' | 'archived' | 'duplicated';
  fields: ('title' | 'instructions' | 'url' | 'fileId' | 'levelCode' | 'estimatedMinutes')[];
}
export interface ResourceHistory { revisions: ResourceRevision[] }
export const revisionLabels: Record<ResourceRevision['change'], string> = {
  created: 'a créé la ressource', edited: 'a modifié la ressource', shared: 'l’a partagée avec l’école',
  unshared: 'l’a retirée du partage', archived: 'l’a archivée', duplicated: 'l’a créée par copie',
};
export const revisionFieldLabels: Record<ResourceRevision['fields'][number], string> = {
  title: 'titre', instructions: 'consigne', url: 'lien', fileId: 'fichier', levelCode: 'niveau', estimatedMinutes: 'durée',
};
/** Ressource vue dans une séance ou une proposition (ActivityDetail.resource) : sans propriétaire ni dates. */
export type TeacherResourceView = Pick<TeacherResource, 'id' | 'kind' | 'title' | 'instructions' | 'url' | 'estimatedMinutes'> & {
  file?: ResourceFile | null;
  levelCode?: LevelCode | null;
  archivedAt?: string | null;
};

/** GET /learning/resources[?ownerId=] */
export interface ResourceList { resources: TeacherResource[] }
/** Corps de POST /learning/resources et PUT /learning/resources/{id}. */
export interface ResourceRequest {
  kind: ResourceKind; title: string; instructions: string; url?: string; fileId?: string;
  estimatedMinutes: number; languageId: string; levelCode?: LevelCode | null;
  /** Création (EVO-126) : partagée avec l'école (vrai par défaut pour un professeur d'école). */
  shareWithSchool?: boolean;
  /** Modification (EVO-126) : version lue, exigée pour une ressource d'école. */
  version?: number;
}

/**
 * Formats acceptés (décision Q6) : PDF (10 Mo), images JPEG, PNG, WebP (5 Mo, réencodées sans métadonnées), sons MP3, WAV,
 * M4A (15 Mo). Pas de fichiers Word ni de vidéos : un lien suffit.
 */
export const resourceFormats: Record<'document' | 'image' | 'audio', { types: Record<string, string>; maxBytes: number; accept: string; hint: string }> = {
  document: { types: { 'application/pdf': 'PDF' }, maxBytes: 10 * 1024 * 1024, accept: 'application/pdf,.pdf', hint: 'PDF, 10 Mo au plus' },
  image: {
    types: { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP' }, maxBytes: 5 * 1024 * 1024,
    accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp', hint: 'JPEG, PNG ou WebP, 5 Mo au plus',
  },
  audio: {
    types: { 'audio/mpeg': 'MP3', 'audio/wav': 'WAV', 'audio/x-wav': 'WAV', 'audio/mp4': 'M4A', 'audio/x-m4a': 'M4A' },
    maxBytes: 15 * 1024 * 1024, accept: 'audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,.mp3,.wav,.m4a', hint: 'MP3, WAV ou M4A, 15 Mo au plus',
  },
};

/** Type d'un fichier choisi : celui du navigateur, sinon déduit de l'extension (certains systèmes n'en donnent pas). */
export function fileTypeOf(file: File): string {
  if (file.type) return file.type === 'audio/x-m4a' ? 'audio/mp4' : file.type === 'audio/x-wav' ? 'audio/wav' : file.type;
  const extension = file.name.toLowerCase().split('.').pop() ?? '';
  return ({ pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp3: 'audio/mpeg',
    wav: 'audio/wav', m4a: 'audio/mp4' } as Record<string, string>)[extension] ?? '';
}

/** Contrôle local avant tout envoi (le service contrôle le type réel à la finalisation). */
export function checkResourceFile(kind: 'document' | 'image' | 'audio', file: File): string | null {
  const format = resourceFormats[kind];
  const type = fileTypeOf(file);
  if (!format.types[type]) return `Format non accepté : ${format.hint}.`;
  if (file.size > format.maxBytes) return `Fichier trop lourd (${formatBytes(file.size)}) : ${format.hint}.`;
  if (file.size === 0) return 'Ce fichier est vide.';
  return null;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} o`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} Ko`;
  return `${(size / (1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
}

/** Domaine affiché à côté d'un lien (« exemple.fr ») ; « » si l'adresse est illisible. */
export function linkDomain(url: string | null | undefined): string {
  if (!url) return '';
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
/** Lien accepté : `https://` seulement, sans espace. */
export const isHttpsUrl = (value: string) => /^https:\/\/[^\s]{4,2040}$/.test(value.trim()) && Boolean(linkDomain(value.trim()));

export const resourceKindLabels: Record<ResourceKind, string> = {
  document: 'Document', image: 'Image', audio: 'Son', link: 'Lien', instruction: 'Consigne',
};
export const resourceKindPlurals: Record<ResourceKind, string> = {
  document: 'Documents', image: 'Images', audio: 'Sons', link: 'Liens', instruction: 'Consignes',
};

// Médias : dépôt direct, sur le modèle des photos de profil (réservation, dépôt avec le jeton, finalisation et sonde du type réel).

/** Genre d'un fichier chez Médias. */
export type ResourceFileKind = 'document' | 'image' | 'audio';
/**
 * Réponse 201 de POST /media/resource-files `{ mimeType, size }` (`uploadUrl` null dans le simulateur). `mimeType` est le
 * type canonique retenu par Médias (un `.m4a` devient `audio/mp4`) : c'est lui qui part en `Content-Type` du dépôt.
 * Limites (409) : 20 dépôts en attente, 100 par 24 h, 300 fichiers, 500 Mo par professeur.
 */
export interface ResourceUploadTicket { id: string; uploadUrl: string | null; maxBytes: number; expiresAt: string; mimeType?: string; kind?: ResourceFileKind }
/**
 * Réponse de POST /media/resource-files/{id}/finalize `{}` : 422 type réel (lu dans les octets) ou taille non conformes,
 * WebP de plus de 2 000 pixels ou animée ; 409 dépôt expiré ou clos.
 */
export interface ResourceFileFinalized {
  id: string; status: string; kind?: ResourceFileKind; mimeType: string; size: number; width?: number | null; height?: number | null;
}

/** Côté WebP, Médias refuse une image animée ou de plus de 2 000 pixels (pas de réencodage) : le dire avant l'envoi. */
export const WEBP_MAX_PIXELS = 2000;
export const webpMessages = {
  animated: 'Les images WebP animées ne sont pas acceptées : exportez une image fixe (JPEG, PNG ou WebP).',
  tooLarge: `Cette image WebP dépasse ${WEBP_MAX_PIXELS.toLocaleString('fr-FR')} pixels de côté : réduisez-la, ou exportez-la en JPEG ou en PNG (réduites automatiquement).`,
} as const;
const readUint24 = (bytes: Uint8Array, offset: number) => bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);

/** Contrôle d'une image WebP avant l'envoi (en-tête VP8X : animation et dimensions ; sinon dimensions décodées). */
export async function checkWebp(file: Blob): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const text = (from: number, length: number) => String.fromCharCode(...head.slice(from, from + length));
  if (text(0, 4) !== 'RIFF' || text(8, 4) !== 'WEBP') return null;
  if (text(12, 4) === 'VP8X') {
    if (head[20] & 0x02) return webpMessages.animated;
    const width = readUint24(head, 24) + 1;
    const height = readUint24(head, 27) + 1;
    return width > WEBP_MAX_PIXELS || height > WEBP_MAX_PIXELS ? webpMessages.tooLarge : null;
  }
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const bitmap = await createImageBitmap(file);
    const large = bitmap.width > WEBP_MAX_PIXELS || bitmap.height > WEBP_MAX_PIXELS;
    bitmap.close();
    return large ? webpMessages.tooLarge : null;
  } catch {
    return null;
  }
}

export type UploadStep = 'reserve' | 'upload' | 'finalize';

async function storageToken(token: string) {
  try {
    const result = await supabase?.auth.getSession();
    return result?.data.session?.access_token ?? token;
  } catch {
    return token;
  }
}

/**
 * Dépose un fichier de ressource : réservation chez Médias, dépôt direct dans l'espace privé `linguacap-resources` (avec
 * la progression), finalisation (contrôle du type réel et de la taille). Renvoie le fichier finalisé ; une erreur porte un
 * message prêt à afficher.
 */
export async function sendResourceFile(token: string, file: File, onStep: (step: UploadStep, progress?: number) => void,
  signal: AbortSignal): Promise<ResourceFileFinalized> {
  let step: UploadStep = 'reserve';
  const mimeType = fileTypeOf(file);
  try {
    onStep(step);
    if (mimeType === 'image/webp') {
      const problem = await checkWebp(file);
      if (problem) throw new Error(problem);
    }
    const ticket = await requestApi<ResourceUploadTicket>('/media/resource-files', token, { method: 'POST', body: { mimeType, size: file.size } });
    step = 'upload';
    onStep(step, 0);
    if (ticket.uploadUrl) {
      // Le type canonique de la réservation part en Content-Type (sinon la finalisation répond 422).
      await uploadToStorage(ticket.uploadUrl, file, ticket.mimeType ?? mimeType, await storageToken(token), (value) => onStep('upload', value), signal);
    } else if (import.meta.env.DEV && isMockMode) {
      // Simulateur seulement : aucun stockage réel. `import.meta.env.DEV`, remplacé par false au build, retire la branche
      // et le module du simulateur du paquet de production (un `isMockMode` importé seul ne suffit pas à Rollup).
      const { mockUploadResourceFile } = await import('./mock-sessions');
      await mockUploadResourceFile(ticket.id, file, (value) => onStep('upload', value));
    }
    onStep(step, 100);
    step = 'finalize';
    onStep(step);
    return await requestApi<ResourceFileFinalized>(`/media/resource-files/${encodeURIComponent(ticket.id)}/finalize`, token, { method: 'POST', body: {} });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    const raw = error instanceof Error && error.name !== 'TimeoutError' ? error.message : '';
    // Le message de Médias prime ; un message générique de la passerelle laisse place au texte propre au statut.
    const message = /^La passerelle API a répondu/.test(raw) ? '' : raw;
    const status = (error as { status?: number } | null)?.status;
    const fallback = uploadFailureText(step, status);
    throw new Error(message || fallback);
  }
}

/** Texte d'un échec de dépôt quand Médias ne donne pas de message (422 type ou taille, 409 limite ou dépôt expiré). */
function uploadFailureText(step: UploadStep, status?: number) {
  if (status === 422) {
    return step === 'finalize'
      ? 'Le fichier ne correspond pas au format annoncé : choisissez un autre fichier.'
      : 'Ce fichier n’est pas accepté : PDF jusqu’à 10 Mo ; JPEG, PNG ou WebP jusqu’à 5 Mo ; MP3, WAV ou M4A jusqu’à 15 Mo.';
  }
  if (status === 409) {
    return step === 'finalize'
      ? 'Ce dépôt a expiré ou est déjà clos : relancez l’envoi du fichier.'
      : 'Limite de dépôt atteinte (20 envois en attente, 100 par 24 h, 300 fichiers ou 500 Mo par professeur) : réessayez plus tard.';
  }
  return step === 'upload' ? 'L’envoi a échoué : vérifiez la connexion puis réessayez.' : 'Le dépôt est momentanément indisponible. Réessayez.';
}

// ---------------------------------------------------------------------------------------------------------------------
// Cours proposés hors planning (learning.course_recommendations)
// ---------------------------------------------------------------------------------------------------------------------

export type RecommenderRole = 'teacher' | 'admin';
/**
 * Cours proposé à l'élève, sans effet sur le planning, le contrat ni les durées (règle du Ciné-club) : une activité ou un
 * module d'une version de cours publiée (`trackVersionId`, `moduleId`, `activityId?`), ou une ressource (`resourceId`,
 * avec sa vue `resource` et une adresse signée pour l'élève).
 */
export interface CourseRecommendation {
  id: string;
  learnerId: string;
  levelCode: LevelCode | null;
  trackVersionId: string | null;
  moduleId: string | null;
  activityId: string | null;
  resourceId: string | null;
  title: string;
  recommendedBy: string;
  recommendedByRole: RecommenderRole;
  note: string;
  createdAt: string;
  doneAt: string | null;
  dismissedAt: string | null;
  resource?: TeacherResourceView | null;
}
/** GET /learning/course-recommendations[?learnerId=] */
export interface CourseRecommendationList { recommendations: CourseRecommendation[] }
/** Corps de POST /learning/course-recommendations. */
export type CourseRecommendationRequest = { learnerId: string; note: string }
  & ({ trackVersionId: string; moduleId: string; activityId?: string } | { resourceId: string });

export const recommendationTarget = (item: Pick<CourseRecommendation, 'resourceId' | 'activityId'>): 'resource' | 'activity' | 'module' =>
  item.resourceId ? 'resource' : item.activityId ? 'activity' : 'module';
export const isOpenRecommendation = (item: CourseRecommendation) => !item.doneAt && !item.dismissedAt;

/** Adresse d'une proposition du catalogue dans la bibliothèque de l'élève ; null pour une ressource. */
export function recommendationHref(item: CourseRecommendation): string | null {
  if (item.resourceId) return null;
  if (item.activityId && item.trackVersionId) {
    return `/espace/bibliotheque/${encodeURIComponent(item.trackVersionId)}/${encodeURIComponent(item.activityId)}`;
  }
  const params = new URLSearchParams();
  if (item.levelCode) params.set('niveau', item.levelCode);
  if (item.moduleId) params.set('module', item.moduleId);
  return `/espace/bibliotheque${params.size ? `?${params}` : ''}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Aides de dates (jours locaux « AAAA-MM-JJ »)
// ---------------------------------------------------------------------------------------------------------------------

const pad = (value: number) => String(value).padStart(2, '0');
export const isoDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export function dayOf(iso: string): Date {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}
export function shiftDay(iso: string, days: number): string {
  const date = dayOf(iso);
  date.setDate(date.getDate() + days);
  return isoDay(date);
}
const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
/** « jeudi 17 décembre ». */
export const formatLongDay = (iso: string) => longDay.format(dayOf(iso));
/** « jeu. 17 déc. ». */
export const formatShortDayName = (iso: string) => shortDay.format(dayOf(iso));
