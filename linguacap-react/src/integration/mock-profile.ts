/*
 * Simulateur · profil modifiable (EVO-015) — fichier du lot F4, branché par mock-api.ts (routes d'extension : elles passent
 * avant celles de mock-api.ts et complètent ses réponses par `next()`).
 *
 * - `GET /me` ajoute l'adresse vérifiée (celle du compte Auth simulé, voir `mockAuthEmail` dans mock-auth.ts), la présentation et
 *   la photo ; `PUT /me/profile` `{ displayName?, bio?, photoId? }` (clé absente : inchangée ; `photoId: null` : retrait ;
 *   clé inconnue : 400 ; nom de 2 à 80 caractères ; présentation de 300 caractères pour un élève, 500 sinon ; 30
 *   modifications par heure, puis 409). Un professeur n'a qu'une présentation : celle de sa carte (`teacherProfile.bio`).
 * - Photo en trois temps, comme Médias : `POST /media/profile-photo` `{ mimeType, size }` (JPEG ou PNG, 512 Kio au plus)
 *   → `{ id, uploadUrl: null, maxBytes, expiresAt }` ; l'interface dépose alors le fichier par
 *   `mockUploadProfilePhoto` (aucun stockage réel) ; `POST /media/profile-photo/{id}/finalize` → `{ id, status, url }`
 *   (409 : fichier non reçu ou réservation expirée ; 422 : type, taille, image illisible, côté de moins de 128 px ou de plus
 *   de 6 000 px). Le simulateur garde le fichier tel qu'il a été envoyé (Médias, lui, le réencode en JPEG 256 × 256) : la
 *   photo affichée est exactement ce que le navigateur a envoyé. Plafonds : 10 réservations par 24 h, 3 en attente à la fois.
 * - Photo et présentation ajoutées aux profils lus par ceux qui les voient déjà : `/learners`, `/learners/{id}`,
 *   `/me/teacher`, `/admin/users`, `/admin/users/{id}` ; `DELETE /admin/users/{id}/photo` (administration) → fiche.
 * - Données initiales : Marie Weber (professeur) et Léa Durand (élève suivie) ont une photo (portrait dessiné) ; Hugo Petit
 *   (élève autonome) n'en a pas.
 */
import { mockAuthEmail } from './mock-auth';
import {
  conflict, extensionState, forbidden, HttpError, IDS, invalid, mockAccounts, newId, notFound, now, profileOf, userById, UUID,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';

const MAX_PHOTO_BYTES = 524_288;
const MIN_PHOTO_SIDE = 128;
const MAX_PHOTO_SIDE = 6000;
const MAX_PHOTO_PIXELS = 36_000_000;
const PENDING_AT_ONCE = 3;
const PHOTO_TTL_MS = 30 * 60_000;
const EDITS_PER_HOUR = 30;
const RESERVATIONS_PER_DAY = 10;

interface PersonRec { bio: string; photoId: string | null; photoUrl: string | null }
interface PhotoRec {
  id: string; ownerId: string; mimeType: string; size: number; status: 'pending' | 'available' | 'rejected' | 'removed';
  url: string | null; received: { mimeType: string; size: number; width: number; height: number } | null;
  createdAt: string; expiresAt: string;
}
interface ProfileState { people: Record<string, PersonRec>; photos: Record<string, PhotoRec>; edits: Record<string, string[]> }

/** Portrait dessiné (simulateur seulement) : fond dégradé, épaules, visage et coiffure. */
function portrait(colors: { from: string; to: string; skin: string; hair: string; top: string }, long: boolean): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const background = context.createLinearGradient(0, 0, 256, 256);
  background.addColorStop(0, colors.from);
  background.addColorStop(1, colors.to);
  context.fillStyle = background;
  context.fillRect(0, 0, 256, 256);
  context.fillStyle = colors.hair;
  if (long) {
    context.beginPath();
    context.ellipse(128, 128, 64, 78, 0, 0, Math.PI * 2);
    context.fill();
    context.fillRect(64, 120, 128, 86);
  }
  context.fillStyle = colors.top;
  context.beginPath();
  context.ellipse(128, 262, 98, 76, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = colors.skin;
  context.fillRect(112, 150, 32, 40);
  context.beginPath();
  context.ellipse(128, 118, 46, 54, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = colors.hair;
  context.beginPath();
  context.ellipse(128, 86, 50, 32, 0, Math.PI, Math.PI * 2);
  context.ellipse(128, 84, 50, 24, 0, 0, Math.PI);
  context.fill();
  return canvas.toDataURL('image/jpeg', 0.9);
}

function profileState(): ProfileState {
  return extensionState<ProfileState>('profile', () => {
    const seeded: ProfileState = { people: {}, photos: {}, edits: {} };
    const seedPhoto = (ownerId: string, url: string | null) => {
      if (!url) return;
      const id = newId();
      seeded.photos[id] = { id, ownerId, mimeType: 'image/jpeg', size: Math.round(url.length * .75), status: 'available', url,
        received: { mimeType: 'image/jpeg', size: Math.round(url.length * .75), width: 256, height: 256 }, createdAt: now(), expiresAt: now() };
      seeded.people[ownerId] = { bio: '', photoId: id, photoUrl: url };
    };
    seedPhoto(IDS.weber, portrait({ from: '#dfe9ff', to: '#9fbcf5', skin: '#f2c7a5', hair: '#6b3f22', top: '#1557dd' }, true));
    seedPhoto(IDS.suivi, portrait({ from: '#ffe9d2', to: '#f7b98a', skin: '#e0a47c', hair: '#2b1b14', top: '#0b9b6a' }, true));
    seeded.people[IDS.suivi] = { ...(seeded.people[IDS.suivi] ?? { photoId: null, photoUrl: null }),
      bio: 'J’apprends l’allemand pour rejoindre ma sœur à Hambourg l’an prochain.' };
    return seeded;
  });
}

const person = (id: string): PersonRec => profileState().people[id] ?? { bio: '', photoId: null, photoUrl: null };

/** Photo de profil d'un compte (mock-schools : membres d'une école), null sans photo. */
export const mockPhotoOf = (id: string): string | null => person(id).photoUrl;
/** Photo déposée et finalisée par `ownerId` (logo d'une école, EVO-098), null si elle n'est pas disponible. */
export function mockAvailablePhoto(photoId: string, ownerId: string): string | null {
  const photo = profileState().photos[photoId];
  return photo && photo.ownerId === ownerId && photo.status === 'available' ? photo.url : null;
}
function updatePerson(id: string, change: Partial<PersonRec>) {
  profileState().people[id] = { ...person(id), ...change };
}
/** Rôle du simulateur d'un compte (null pour un compte sans rôle de connexion). */
const roleOf = (userId: string) => Object.entries(mockAccounts).find(([, id]) => id === userId)?.[0] ?? null;
/** Adresse vérifiée : celle du compte Auth simulé quand le compte a un rôle de connexion, sinon celle de l'invitation. */
function verifiedEmail(user: UserRec) {
  const role = roleOf(user.id);
  return role ? mockAuthEmail(role) : user.email;
}
/** Présentation : celle de la carte pour un professeur (unique), celle du profil pour les autres. */
const bioOf = (user: UserRec) => (user.role === 'teacher' ? user.teacherProfile?.bio ?? person(user.id).bio : person(user.id).bio);
const extras = (user: UserRec) => ({ bio: bioOf(user), photoUrl: person(user.id).photoUrl });
const currentProfile = (user: UserRec) => ({ ...profileOf(user), email: verifiedEmail(user), ...extras(user), photoId: person(user.id).photoId });

const asRecord = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : null);
/** Ajoute photo et présentation à une ligne de profil (`{ id, … }`), sans rien changer d'autre. */
function decorate(value: unknown): unknown {
  const row = asRecord(value);
  const user = row && typeof row.id === 'string' ? userById(row.id) : undefined;
  return row && user ? { ...row, ...extras(user) } : value;
}
const decorateAdmin = (value: unknown) => {
  const row = asRecord(value);
  const user = row && typeof row.id === 'string' ? userById(row.id) : undefined;
  return row && user ? { ...row, email: verifiedEmail(user), ...extras(user) } : value;
};
function decorateDetail(value: unknown) {
  const detail = asRecord(value);
  return detail && detail.user ? { ...detail, user: decorateAdmin(detail.user) } : value;
}

/** PUT /me/profile : clés facultatives (absente = inchangée), règles et débit du service Identités. */
function saveProfile({ actor, body }: Context) {
  const unknown = Object.keys(body).find((key) => !['displayName', 'bio', 'photoId'].includes(key));
  if (unknown) throw invalid(`Champ inconnu : ${unknown}.`);
  const data = profileState();
  const recent = (data.edits[actor.id] ?? []).filter((at) => Date.now() - new Date(at).getTime() < 3_600_000);
  if (recent.length >= EDITS_PER_HOUR) throw conflict('Trop de modifications du profil en une heure : réessayez un peu plus tard.');
  let displayName: string | undefined;
  if ('displayName' in body) {
    if (typeof body.displayName !== 'string') throw invalid('Le nom affiché doit être un texte.');
    displayName = body.displayName.trim().replace(/\s+/g, ' ');
    if ([...displayName].length < 2 || [...displayName].length > 80) throw invalid('Le nom affiché doit compter de 2 à 80 caractères.');
  }
  let bio: string | undefined;
  if ('bio' in body) {
    if (typeof body.bio !== 'string') throw invalid('La présentation doit être un texte.');
    bio = body.bio.trim();
    const max = actor.role === 'learner' ? 300 : 500;
    if ([...bio].length > max) throw invalid(`La présentation ne doit pas dépasser ${max} caractères.`);
  }
  let photo: PhotoRec | null | undefined;
  if ('photoId' in body) {
    if (body.photoId !== null && (typeof body.photoId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.photoId))) throw invalid('Identifiant de photo invalide.');
    photo = body.photoId === null ? null : data.photos[body.photoId as string];
    if (photo === undefined || (photo && photo.ownerId !== actor.id)) throw notFound('Photo introuvable.');
    if (photo && photo.status !== 'available') throw conflict('Cette photo n’est pas disponible : déposez-la de nouveau.');
  }
  if (displayName !== undefined) actor.displayName = displayName;
  if (bio !== undefined) {
    if (actor.role === 'teacher' && actor.teacherProfile) actor.teacherProfile = { ...actor.teacherProfile, bio };
    updatePerson(actor.id, { bio });
  }
  if (photo !== undefined) {
    const previous = person(actor.id).photoId;
    if (previous && previous !== photo?.id && data.photos[previous]) data.photos[previous].status = 'removed';
    updatePerson(actor.id, { photoId: photo?.id ?? null, photoUrl: photo?.url ?? null });
  }
  data.edits[actor.id] = [...recent, now()];
  return currentProfile(actor);
}

/** POST /media/profile-photo : réservation d'un dépôt (JPEG ou PNG, 512 Kio au plus, 10 par 24 h). */
function reservePhoto({ actor, body }: Context) {
  if (body.mimeType !== 'image/jpeg' && body.mimeType !== 'image/png') throw invalid('La photo doit être une image JPEG ou PNG.');
  if (!Number.isInteger(body.size) || Number(body.size) < 1 || Number(body.size) > MAX_PHOTO_BYTES) {
    throw invalid('La photo doit peser 512 Ko au plus.');
  }
  const data = profileState();
  const today = Object.values(data.photos).filter((photo) => photo.ownerId === actor.id && Date.now() - new Date(photo.createdAt).getTime() < 86_400_000);
  if (today.length >= RESERVATIONS_PER_DAY) throw conflict('Vous avez déjà envoyé 10 photos aujourd’hui : réessayez demain.');
  const waiting = today.filter((photo) => photo.status === 'pending' && Date.now() <= new Date(photo.expiresAt).getTime());
  if (waiting.length >= PENDING_AT_ONCE) throw conflict('Trois envois de photo sont déjà en cours : terminez-les ou réessayez dans une demi-heure.');
  const created = new Date();
  const photo: PhotoRec = { id: newId(), ownerId: actor.id, mimeType: body.mimeType, size: Number(body.size), status: 'pending', url: null,
    received: null, createdAt: created.toISOString(), expiresAt: new Date(created.getTime() + PHOTO_TTL_MS).toISOString() };
  data.photos[photo.id] = photo;
  return { status: 201, body: { id: photo.id, uploadUrl: null, maxBytes: MAX_PHOTO_BYTES, expiresAt: photo.expiresAt } };
}

/** POST /media/profile-photo/{id}/finalize : contrôle du fichier reçu, puis photo disponible. */
function finalizePhoto({ actor, params }: Context) {
  const photo = profileState().photos[params[0]];
  if (!photo || photo.ownerId !== actor.id) throw notFound('Photo introuvable.');
  if (photo.status === 'available') return { id: photo.id, status: photo.status, url: photo.url };
  if (photo.status !== 'pending' || !photo.received || !photo.url) throw conflict('Le fichier n’a pas été reçu : recommencez l’envoi.');
  if (Date.now() > new Date(photo.expiresAt).getTime()) throw conflict('Le dépôt a expiré : recommencez l’envoi.');
  const { mimeType, size, width, height } = photo.received;
  const refuse = (message: string) => {
    photo.status = 'rejected';
    throw new HttpError(422, 'UNPROCESSABLE', message);
  };
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') refuse('Le fichier reçu n’est pas une image JPEG ou PNG.');
  if (size > MAX_PHOTO_BYTES) refuse('Le fichier reçu dépasse 512 Ko.');
  if (!width || !height) refuse('L’image est illisible.');
  if (Math.min(width, height) < MIN_PHOTO_SIDE) refuse('L’image est trop petite : 128 pixels de côté au minimum.');
  if (Math.max(width, height) > MAX_PHOTO_SIDE || width * height > MAX_PHOTO_PIXELS) refuse('L’image est trop grande : 6 000 pixels de côté au plus.');
  photo.status = 'available';
  return { id: photo.id, status: photo.status, url: photo.url };
}

/**
 * Dépôt simulé (le simulateur n'a pas de stockage) : l'interface y envoie le fichier recadré au lieu de `uploadUrl`.
 * Le fichier est gardé en ligne (data:) avec ses dimensions, contrôlées à la finalisation.
 */
export async function mockUploadProfilePhoto(id: string, file: Blob): Promise<void> {
  const photo = profileState().photos[id];
  if (!photo || photo.status !== 'pending') throw new Error('Le stockage a refusé le fichier. Réessayez ou recommencez le dépôt.');
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('L’envoi a été interrompu : vérifiez la connexion puis réessayez.'));
    reader.readAsDataURL(file);
  });
  const bitmap = await createImageBitmap(file).catch(() => null);
  photo.received = { mimeType: file.type, size: file.size, width: bitmap?.width ?? 0, height: bitmap?.height ?? 0 };
  bitmap?.close();
  photo.url = url;
}

/** DELETE /admin/users/{id}/photo : retrait par l'administration (modération), puis la fiche. */
async function removePhoto({ actor, params, request }: Context) {
  if (actor.role !== 'admin') throw forbidden('Réservé à l’administration.');
  const user = userById(params[0]);
  if (!user) throw notFound('Compte introuvable.');
  const photoId = person(user.id).photoId;
  if (photoId && profileState().photos[photoId]) profileState().photos[photoId].status = 'removed';
  updatePerson(user.id, { photoId: null, photoUrl: null });
  return request(`/admin/users/${user.id}`);
}

export const routes: Route[] = [
  ['GET', /^\/me$/, ({ actor }) => currentProfile(actor)],
  ['PUT', /^\/me\/profile$/, saveProfile],
  ['PUT', /^\/me\/teacher-profile$/, async ({ actor, body, next }) => {
    const result = asRecord(await next());
    if (typeof body.bio === 'string') updatePerson(actor.id, { bio: body.bio.trim() });
    return result ? { ...result, ...currentProfile(actor) } : result;
  }],
  ['PUT', /^\/me\/language$/, async ({ actor, next }) => ({ ...asRecord(await next()), ...currentProfile(actor) })],
  ['GET', /^\/me\/teacher$/, async ({ next }) => decorate(await next())],
  ['GET', /^\/learners$/, async ({ next }) => {
    const rows = await next();
    return Array.isArray(rows) ? rows.map(decorate) : rows;
  }],
  ['GET', /^\/learners\/([^/]+)$/, async ({ next }) => decorate(await next())],
  ['GET', /^\/admin\/users$/, async ({ next }) => {
    const rows = await next();
    return Array.isArray(rows) ? rows.map(decorateAdmin) : rows;
  }],
  ['GET', /^\/admin\/users\/([^/]+)$/, async ({ next }) => decorateDetail(await next())],
  ['PUT', /^\/admin\/users\/([^/]+)\/(status|role|permissions|teacher|reviewer)$/, async ({ next }) => decorateDetail(await next())],
  ['DELETE', /^\/admin\/users\/([^/]+)\/photo$/, removePhoto],
  ['POST', /^\/media\/profile-photo$/, reservePhoto],
  ['POST', new RegExp(`^/media/profile-photo/${UUID}/finalize$`), finalizePhoto],
];
