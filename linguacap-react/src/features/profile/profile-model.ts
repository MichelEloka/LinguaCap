/**
 * Profil modifiable (EVO-015) : règles partagées par les écrans du profil, appels à Identités et à Médias, messages d'erreur.
 * Adresse e-mail et mot de passe ne passent jamais par l'API : ils sont confiés à Supabase Auth dans le navigateur
 * (voir SecurityPanel).
 */
import {
  mockProfilePhotoUpload, parseProfile, requestApi, supabase, uploadToStorage, type AccountRole, type ProfileV2,
} from '../../integration/api';

const length = (value: string) => [...value].length;

export const NAME_MIN = 2;
export const NAME_MAX = 80;
/** Présentation : 300 caractères pour un élève, 500 pour les autres (règle d'Identités). */
export const bioLimit = (role: AccountRole) => (role === 'learner' ? 300 : 500);
/**
 * Règle du mot de passe (décision Q13) : 10 caractères au moins, avec des lettres et des chiffres. Partagée avec
 * l'activation du compte et la réinitialisation (AccessPages) ; Supabase Auth l'applique aussi de son côté.
 */
export const PASSWORD_MIN = 10;
export const PASSWORD_RULE_TEXT = `${PASSWORD_MIN} caractères au moins, avec des lettres et des chiffres`;
const hasLetter = (value: string) => /\p{L}/u.test(value);
const hasDigit = (value: string) => /\d/.test(value);
/** Vrai si le mot de passe respecte la règle Q13. */
export const isStrongPassword = (value: string) => length(value) >= PASSWORD_MIN && hasLetter(value) && hasDigit(value);
/** Photo envoyée : JPEG recadré d'environ 512 px de côté (jamais moins de 128), sous 512 Kio. */
export const PHOTO_MAX_BYTES = 524_288;
export const PHOTO_SIDE = 512;
export const PHOTO_MIN_SIDE = 128;

export const cleanName = (value: string) => value.trim().replace(/\s+/g, ' ');

export function nameProblem(value: string): string {
  const name = cleanName(value);
  if (!name) return 'Indiquez le nom que les autres verront.';
  if (length(name) < NAME_MIN) return `Le nom doit compter au moins ${NAME_MIN} caractères.`;
  if (length(name) > NAME_MAX) return `Le nom ne doit pas dépasser ${NAME_MAX} caractères.`;
  return '';
}

export function bioProblem(value: string, role: AccountRole): string {
  const max = bioLimit(role);
  return length(value.trim()) > max ? `La présentation ne doit pas dépasser ${max} caractères.` : '';
}

/** Qui voit la photo, ou le nom et la présentation (décisions Q11 et Q12) : ceux qui voient déjà le profil. */
export function visibilityText(role: AccountRole, subject: 'photo' | 'identity' = 'identity'): string {
  const lead = subject === 'photo' ? 'Facultative, visible' : 'Visibles';
  switch (role) {
    case 'learner': return `${lead} par votre professeur, votre correcteur et l’équipe LinguaKarl.`;
    case 'teacher': return `${lead} par vos élèves et par l’équipe LinguaKarl.`;
    case 'follower': return `${lead} par les élèves que vous suivez et par l’équipe LinguaKarl.`;
    default: return `${lead} par les élèves que vous accompagnez et par l’équipe LinguaKarl.`;
  }
}

export interface PasswordRule { ok: boolean; text: string }

export function passwordRules(next: string, confirmation: string, current: string): PasswordRule[] {
  return [
    { ok: length(next) >= PASSWORD_MIN, text: `Au moins ${PASSWORD_MIN} caractères` },
    { ok: hasLetter(next) && hasDigit(next), text: 'Des lettres et des chiffres' },
    { ok: next.length > 0 && next !== current, text: 'Différent du mot de passe actuel' },
    { ok: next.length > 0 && next === confirmation, text: 'Les deux saisies correspondent' },
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// Identités
// ---------------------------------------------------------------------------------------------------------------------

/** Corps de PUT /me/profile : chaque clé est facultative (absente = inchangée) ; `photoId: null` retire la photo. */
export interface ProfileChange { displayName?: string; bio?: string; photoId?: string | null }

export async function saveProfile(token: string, change: ProfileChange): Promise<ProfileV2> {
  return parseProfile(await requestApi('/me/profile', token, { method: 'PUT', body: change }));
}

export async function readProfile(token: string): Promise<ProfileV2> {
  return parseProfile(await requestApi('/me', token));
}

// ---------------------------------------------------------------------------------------------------------------------
// Photo (Médias, en trois temps)
// ---------------------------------------------------------------------------------------------------------------------

export interface PhotoReservation { id: string; uploadUrl: string | null; maxBytes: number; expiresAt?: string }
export interface PhotoFinalized { id: string; status: string; url: string | null }
export type PhotoStep = 'reserve' | 'upload' | 'finalize' | 'attach';

const statusOf = (error: unknown) => {
  const carried = (error as { status?: unknown } | null)?.status;
  if (typeof carried === 'number') return carried;
  const match = error instanceof Error ? /statut HTTP (\d{3})/.exec(error.message) : null;
  return match ? Number(match[1]) : 0;
};
/** Message de l'API s'il est explicite (les services répondent en français), sinon `fallback`. */
function apiText(error: unknown, fallback: string) {
  if (error instanceof Error && error.name === 'TimeoutError') return 'Le service a mis trop de temps à répondre. Réessayez.';
  const message = error instanceof Error ? error.message.trim() : '';
  return message && !/statut HTTP \d{3}/.test(message) && !/^Failed to fetch/i.test(message) ? message : fallback;
}

/** Message clair pour chaque refus de l'envoi d'une photo (422, 409, 404), selon l'étape. */
export function photoErrorText(step: PhotoStep, error: unknown): string {
  const status = statusOf(error);
  if (step === 'upload') return error instanceof Error && error.message ? error.message : 'L’envoi a échoué. Réessayez.';
  if (status === 422) return apiText(error, 'Cette image a été refusée : envoyez une photo JPEG ou PNG d’au moins 128 pixels de côté.');
  if (status === 409) {
    return apiText(error, step === 'reserve' ? 'Vous avez atteint la limite de 10 photos par jour : réessayez demain.'
      : step === 'attach' ? 'Cette photo n’est plus disponible : recommencez l’envoi.' : 'Le dépôt n’a pas abouti ou a expiré : recommencez l’envoi.');
  }
  if (status === 404) return apiText(error, 'Cette photo est introuvable : recommencez l’envoi.');
  return apiText(error, 'L’enregistrement de la photo est momentanément impossible. Réessayez.');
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
 * Envoie la photo recadrée et l'associe au profil : réservation (Médias), dépôt direct dans le stockage, finalisation
 * (contrôle du fichier), puis PUT /me/profile `{ photoId }`. Renvoie le profil à jour ; une erreur porte un message prêt
 * à afficher.
 */
export async function sendProfilePhoto(token: string, photo: Blob, onStep: (step: PhotoStep, progress?: number) => void,
  signal: AbortSignal): Promise<ProfileV2> {
  return depositPhoto(token, photo, 'image/jpeg', onStep, signal, (finalized) => saveProfile(token, { photoId: finalized.id }));
}

/**
 * Dépôt d'une image par la route des photos de profil, en trois temps (réservation, dépôt, finalisation), puis `attach`
 * (photo du profil, logo d'une école : EVO-098). Une erreur porte un message prêt à afficher.
 */
export async function depositPhoto<T>(token: string, photo: Blob, mimeType: 'image/jpeg' | 'image/png',
  onStep: (step: PhotoStep, progress?: number) => void, signal: AbortSignal, attach: (finalized: PhotoFinalized) => Promise<T>): Promise<T> {
  let step: PhotoStep = 'reserve';
  try {
    onStep(step);
    const reservation = await requestApi<PhotoReservation>('/media/profile-photo', token,
      { method: 'POST', body: { mimeType, size: photo.size } });
    step = 'upload';
    onStep(step, 0);
    if (reservation.uploadUrl) {
      // Dépôt direct (POST, apikey, jeton de session, type), comme les productions orales.
      const file = new File([photo], mimeType === 'image/png' ? 'photo.png' : 'photo.jpg', { type: mimeType });
      await uploadToStorage(reservation.uploadUrl, file, mimeType, await storageToken(token), (value) => onStep('upload', value), signal);
    } else {
      await mockProfilePhotoUpload(reservation.id, photo);
    }
    onStep(step, 100);
    step = 'finalize';
    onStep(step);
    const finalized = await requestApi<PhotoFinalized>(`/media/profile-photo/${encodeURIComponent(reservation.id)}/finalize`, token,
      { method: 'POST', body: {} });
    step = 'attach';
    onStep(step);
    return await attach(finalized);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new Error(photoErrorText(step, error));
  }
}

/** Message d'une erreur d'enregistrement du profil (400, 409…) : celui du service, sinon un texte générique. */
export function profileErrorText(error: unknown): string {
  return apiText(error, statusOf(error) === 409
    ? 'Trop de modifications du profil en peu de temps : réessayez un peu plus tard.'
    : 'L’enregistrement est momentanément impossible. Réessayez.');
}

// ---------------------------------------------------------------------------------------------------------------------
// Supabase Auth (adresse, mot de passe)
// ---------------------------------------------------------------------------------------------------------------------

interface AuthFailure { code?: string; status?: number; message?: string }

/** Erreur de Supabase Auth traduite pour l'écran (codes de GoTrue, puis statut). */
export function authErrorText(error: unknown, context: 'email' | 'password' | 'verify' | 'signout'): string {
  const failure = (error ?? {}) as AuthFailure;
  const code = failure.code ?? '';
  const message = failure.message ?? '';
  if (code === 'invalid_credentials' || (context === 'verify' && failure.status === 400)) return 'Le mot de passe actuel est incorrect.';
  if (code === 'email_exists' || /already been registered|already registered/i.test(message)) return 'Cette adresse est déjà utilisée par un autre compte.';
  if (code === 'email_address_invalid' || /invalid format|valid email/i.test(message)) return 'Cette adresse n’est pas valide : vérifiez-la.';
  if (code === 'same_password' || /different from the old/i.test(message)) return 'Choisissez un mot de passe différent de l’actuel.';
  if (code === 'weak_password' || /password should/i.test(message)) {
    return `Ce mot de passe est trop faible : ${PASSWORD_RULE_TEXT}.`;
  }
  if (code === 'reauthentication_needed') return 'Pour votre sécurité, reconnectez-vous puis recommencez.';
  if (code.startsWith('over_') || failure.status === 429) return 'Trop de demandes en peu de temps : réessayez dans quelques minutes.';
  if (code === 'session_not_found' || failure.status === 401) return 'Votre session a expiré : reconnectez-vous puis recommencez.';
  if (context === 'email') return 'Le changement d’adresse n’a pas pu être demandé. Réessayez.';
  if (context === 'signout') return 'La déconnexion des autres appareils a échoué. Réessayez.';
  return 'Le mot de passe n’a pas pu être changé. Réessayez.';
}
