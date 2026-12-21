/**
 * Déverrouillage par empreinte (EVO-079). Quand la session est encore ouverte sur l'appareil mais que LinguaKarl n'a pas
 * servi depuis 30 minutes (application fermée, onglet caché ou laissée ouverte sans rien faire), l'espace se verrouille :
 * l'empreinte (ou le visage, Windows Hello…) le rouvre, sans mot de passe.
 *
 * - WebAuthn, clé de l'appareil lui-même (`authenticatorAttachment: 'platform'`) et vérification de la personne exigée
 *   (`userVerification: 'required'`, drapeau UV contrôlé dans la réponse). Le défi est tiré au hasard à chaque fois ;
 *   rien ne part au serveur : c'est un verrou de l'appareil sur une session déjà ouverte, comme celui d'une messagerie.
 * - Activé par appareil et par compte (identifiant de la clé gardé dans ce navigateur), proposé après chaque connexion
 *   par mot de passe ; une déconnexion volontaire l'oublie (rien n'est demandé ensuite, la connexion le repropose).
 * - L'identifiant de compte de la clé (`user.id`) est tiré au hasard : il ne révèle rien du compte LinguaKarl.
 */

export const LOCK_AFTER_MS = 30 * 60 * 1000;
const enrollmentKey = 'linguacap.unlock';
const activityKey = 'linguacap.last-active';
const activitySpacingMs = 15_000;

export interface UnlockEnrollment {
  userId: string;
  credentialId: string;
  createdAt: string;
}

function bytesToBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (const value of view) binary += String.fromCharCode(value);
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  return bytes;
}

/** L'appareil sait-il vérifier la personne (empreinte, visage, Windows Hello) ? */
export async function biometricAvailable(): Promise<boolean> {
  try {
    if (!window.isSecureContext || !('PublicKeyCredential' in window) || !navigator.credentials) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function unlockEnrollment(userId: string): UnlockEnrollment | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(enrollmentKey) ?? 'null') as Partial<UnlockEnrollment> | null;
    if (!value || value.userId !== userId || typeof value.credentialId !== 'string' || !value.credentialId) return null;
    return { userId: value.userId, credentialId: value.credentialId, createdAt: String(value.createdAt ?? '') };
  } catch {
    return null;
  }
}

/** Oublie le déverrouillage de cet appareil (déconnexion volontaire, désactivation dans le profil). */
export function forgetUnlock() {
  try { window.localStorage.removeItem(enrollmentKey); } catch { /* rien à oublier */ }
}

/** Erreur lisible d'une opération WebAuthn (annulation, délai, appareil sans clé). */
export function unlockErrorText(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') return 'Empreinte annulée ou non reconnue. Réessayez.';
  if (name === 'InvalidStateError') return 'Cette empreinte est déjà enregistrée sur cet appareil. Réessayez.';
  if (name === 'NotSupportedError' || name === 'SecurityError') return 'Cet appareil ne permet pas le déverrouillage par empreinte ici.';
  return 'L’empreinte n’a pas pu être vérifiée. Réessayez.';
}

/**
 * Active le déverrouillage : l'appareil crée une clé protégée par l'empreinte (fenêtre du système). Lance une erreur
 * (voir unlockErrorText) si la personne annule ou si l'appareil refuse.
 */
export async function enrollUnlock(userId: string, displayName: string): Promise<UnlockEnrollment> {
  const name = displayName.trim() || 'LinguaKarl';
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: 'LinguaKarl' },
      user: { id: randomBytes(16), name, displayName: name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: {
        authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged', requireResidentKey: false,
      },
      attestation: 'none',
      timeout: 60_000,
    },
  }) as PublicKeyCredential | null;
  if (!credential) throw Object.assign(new Error('Aucune clé créée.'), { name: 'NotAllowedError' });
  const enrollment = { userId, credentialId: bytesToBase64Url(credential.rawId), createdAt: new Date().toISOString() };
  window.localStorage.setItem(enrollmentKey, JSON.stringify(enrollment));
  noteActivity(true);
  return enrollment;
}

/**
 * Vérifie l'empreinte de la personne avec la clé de cet appareil : défi, type, origine et drapeaux « présence » et
 * « vérification » contrôlés. Vrai si tout concorde ; lance une erreur si la personne annule.
 */
export async function verifyUnlock(userId: string): Promise<boolean> {
  const enrollment = unlockEnrollment(userId);
  if (!enrollment) return false;
  const challenge = randomBytes(32);
  const credential = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [{ type: 'public-key', id: base64UrlToBytes(enrollment.credentialId), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60_000,
    },
  }) as PublicKeyCredential | null;
  if (!credential || bytesToBase64Url(credential.rawId) !== enrollment.credentialId) return false;
  const response = credential.response as AuthenticatorAssertionResponse;
  const client = JSON.parse(new TextDecoder().decode(response.clientDataJSON)) as { type?: string; challenge?: string; origin?: string };
  if (client.type !== 'webauthn.get' || client.challenge !== bytesToBase64Url(challenge) || client.origin !== window.location.origin) return false;
  const flags = new Uint8Array(response.authenticatorData)[32] ?? 0;
  const verified = (flags & 0x01) !== 0 && (flags & 0x04) !== 0;
  if (verified) noteActivity(true);
  return verified;
}

let lastWrite = 0;

/** Retient la dernière utilisation (au plus toutes les 15 s, ou tout de suite avec `now`). */
export function noteActivity(now = false) {
  const time = Date.now();
  if (!now && time - lastWrite < activitySpacingMs) return;
  lastWrite = time;
  try { window.localStorage.setItem(activityKey, String(time)); } catch { /* stockage indisponible : pas de verrou */ }
}

export function lastActivity(): number | null {
  try {
    const value = Number(window.localStorage.getItem(activityKey));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Le verrou est-il dû pour ce compte (déverrouillage activé et 30 minutes sans utilisation) ? */
export function lockDue(userId: string, now = Date.now()): boolean {
  if (!unlockEnrollment(userId)) return false;
  const last = lastActivity();
  return last !== null && now - last >= LOCK_AFTER_MS;
}
