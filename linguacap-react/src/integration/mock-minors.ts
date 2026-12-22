/*
 * Simulateur · mineurs et suiveurs, pièces d'identité (EVO-102, contrat 1.35.0), aux formes de identity-checks.ts.
 * Branché par mock-api.ts après mock-consent, donc avant mock-account et mock-followers dont il complète des réponses par
 * `next()`. Données dans `extensionState('minors')` (`?reset` les efface) ; les fichiers déposés restent en mémoire
 * (adresses `blob:`), jamais dans sessionStorage : après un rechargement, l'administration voit un spécimen.
 *
 * - Compte simulé `?as=eleve-mineur` : Yanis Benali, élève de Marie Weber, moins de 15 ans, sans suiveur accepté
 *   (invitation d'Anne Rousseau encore ouverte), échéance dans quatre jours, rappel non lu dans sa cloche.
 * - Échéance (règles d'Identités) : 30 jours dès qu'un élève de moins de 15 ans n'a aucun lien actif ; effacée par un
 *   lien actif ou quand la mention « moins de 15 ans » est retirée ; relancée quand le dernier lien actif prend fin.
 *   `minor` de `GET /me` (et des profils de `PUT /me/…`) et de `GET /admin/users/{id}` ; `followerDeadline` des suiveurs
 *   d'un élève (par mock-followers) ; `GET /admin/minors`, échéance la plus proche d'abord, urgente sous 7 jours.
 * - Pièces d'identité : `POST /me/identity-document` (suiveur seulement, 10 envois par 24 h, 30 minutes pour déposer),
 *   dépôt simulé (`mockUploadIdentityDocument` : octets contrôlés à la finalisation comme Médias),
 *   `POST /me/identity-document/{id}/finalize`, `GET|DELETE /me/identity-check`. Administration, droit
 *   `identities.verify` : `GET /admin/identity-checks?status=`, `…/{id}/file` (60 secondes), `…/verify`, `…/refuse`.
 *   Anne Rousseau (`suiveur-tutrice`) a une pièce en attente (envoyée il y a deux jours) et une ancienne pièce refusée ;
 *   Claire Durand (`suiveur`) n'en a envoyé aucune. Badge « Identité vérifiée » des liens actifs (par mock-followers).
 * - Cloche : `minors` (élèves à moins de 7 jours de l'échéance) pour l'administration, `identity_checks` pour qui a le
 *   droit ; avis `account_identity_verified` et `account_identity_refused` au suiveur.
 * - `GET /admin/deletions` : une suppression automatique terminée (`requestedBy: system`), il y a trois jours.
 */
import {
  conflict, extensionState, fixedId, forbidden, HttpError, IDS, invalid, mockAccounts, newId, notFound, now, state, userById, UUID,
  type Context, type Json, type Route, type UserRec,
} from './mock-api';
import { activeRightsOf } from './mock-admins';
import { FOLLOWER_IDS, hasAcceptedFollower, learnerUnder15, linkedLearnersOf, pendingFollowerCount, setMinorRules } from './mock-followers';
import type { IdentityCheckStatus, IdentityMimeType } from './identity-checks';

const DAY = 86_400_000;
const GRACE_DAYS = 30;
const CHECK_DAYS = 30;
const URGENT_DAYS = 7;
const UPLOAD_MINUTES = 30;
const MAX_BYTES = 5 * 1024 * 1024;
const DAILY_UPLOADS = 10;
const REASON_MAX = 500;
const SYSTEM_REASON = 'Élève de moins de 15 ans sans suiveur accepté dans les 30 jours.';

interface CheckRec {
  id: string; followerId: string; documentId: string; mimeType: IdentityMimeType; submittedAt: string; expiresAt: string;
  status: IdentityCheckStatus; decidedAt: string | null; decidedBy: string | null; refusalReason: string | null; fileErased: boolean;
}
/** Dépôt réservé chez Médias : en attente, reçu (contrôlé) ou retiré avec sa raison. */
interface DocumentRec {
  id: string; ownerId: string; mimeType: IdentityMimeType; size: number; createdAt: string; expiresAt: string;
  status: 'pending' | 'received' | 'removed'; reason: string | null;
  received: { size: number; detected: string | null; pdfComplete: boolean } | null;
}
interface MinorsData { deadlines: Record<string, string>; checks: CheckRec[]; documents: DocumentRec[]; seededNotices: boolean }
interface NoticeRec {
  id: string; recipientId: string; kind: string; title: string; body: string; link: string | null; learnerId: string | null; createdAt: string; readAt: string | null;
}

const MINOR_IDS = {
  refusedCheck: fixedId(0x1d01), pendingCheck: fixedId(0x1d02), refusedDocument: fixedId(0x1d11), pendingDocument: fixedId(0x1d12),
  systemDeletion: fixedId(0x1d21), erasedMinor: fixedId(0x1d31),
} as const;

const ago = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000).toISOString();
const ahead = (days: number, hours = 0) => new Date(Date.now() + days * DAY + hours * 3_600_000).toISOString();
const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Midi (heure de Paris) dans `days` jours civils : un nombre de jours restants stable à toute heure. */
const parisNoonIn = (days: number) => new Date(Date.parse(`${parisDay.format(new Date())}T11:00:00Z`) + days * DAY).toISOString();

function seed(): MinorsData {
  return {
    // Yanis : échéance dans quatre jours (rappels de J+23 à J+29), invitation d'Anne Rousseau pas encore acceptée.
    deadlines: { [IDS.yanis]: parisNoonIn(4) },
    checks: [
      { id: MINOR_IDS.refusedCheck, followerId: FOLLOWER_IDS.anne, documentId: MINOR_IDS.refusedDocument, mimeType: 'image/jpeg',
        submittedAt: ago(22), expiresAt: ago(22 - CHECK_DAYS), status: 'refused', decidedAt: ago(21), decidedBy: IDS.morel,
        refusalReason: 'La photo est floue : le nom et la date de naissance ne se lisent pas.', fileErased: true },
      { id: MINOR_IDS.pendingCheck, followerId: FOLLOWER_IDS.anne, documentId: MINOR_IDS.pendingDocument, mimeType: 'image/png',
        submittedAt: ago(2), expiresAt: ahead(CHECK_DAYS - 2), status: 'pending', decidedAt: null, decidedBy: null, refusalReason: null,
        fileErased: false },
    ],
    documents: [],
    seededNotices: false,
  };
}
const data = () => extensionState<MinorsData>('minors', seed);

/** Compte simulé de l'élève de moins de 15 ans sans suiveur accepté. */
mockAccounts['eleve-mineur'] = IDS.yanis;

/** Fichiers déposés dans cette page (adresse `blob:` par document) : jamais recopiés dans sessionStorage. */
const files = new Map<string, string>();

// ---------------------------------------------------------------------------------------------------------------------
// Échéances
// ---------------------------------------------------------------------------------------------------------------------

const dayNumber = (date: Date) => Math.round(Date.parse(`${parisDay.format(date)}T00:00:00Z`) / DAY);
/** Jours civils de Paris restants (0 le jour même ou après), comme `MinorRules.daysLeft`. */
const daysLeft = (deadline: string) => Math.max(0, dayNumber(new Date(deadline)) - dayNumber(new Date()));
const urgent = (deadline: string) => Date.parse(deadline) < Date.now() + URGENT_DAYS * DAY;
const longDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
/** « 20 décembre » (« 1er » le premier du mois), comme les avis de Suivi. */
function dayText(value: string) {
  const text = longDay.format(new Date(value));
  return text.startsWith('1 ') ? `1er ${text.slice(2)}` : text;
}

/** Échéance d'un élève, tenue à jour à la lecture : aucune sans la mention ou avec un lien actif, sinon 30 jours. */
function deadlineOf(learnerId: string): string | null {
  const store = data();
  if (!learnerUnder15(learnerId) || hasAcceptedFollower(learnerId)) {
    if (learnerId in store.deadlines) delete store.deadlines[learnerId];
    return null;
  }
  store.deadlines[learnerId] ??= ahead(GRACE_DAYS);
  return store.deadlines[learnerId];
}
function minorOf(learnerId: string) {
  if (!learnerUnder15(learnerId)) return undefined;
  const deadline = deadlineOf(learnerId);
  return { deadline, followerAccepted: hasAcceptedFollower(learnerId), daysLeft: deadline ? daysLeft(deadline) : null };
}
const erasedIds = () => (state().extensions?.account as { erased?: string[] } | undefined)?.erased ?? [];
function minors() {
  const erased = new Set(erasedIds());
  return state().users.filter((user) => user.role === 'learner' && !erased.has(user.id))
    .flatMap((user) => {
      const deadline = deadlineOf(user.id);
      if (!deadline) return [];
      const teacher = user.teacherId ? userById(user.teacherId) : undefined;
      return [{ learnerId: user.id, displayName: user.displayName, photoUrl: photoOf(user.id), teacherId: user.teacherId,
        teacherName: teacher?.displayName ?? null, deadline, daysLeft: daysLeft(deadline), urgent: urgent(deadline),
        pendingFollowers: pendingFollowerCount(user.id) }];
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.learnerId.localeCompare(b.learnerId));
}
const photoOf = (id: string) => {
  const people = (state().extensions?.profile as { people?: Record<string, { photoUrl?: string | null }> } | undefined)?.people;
  return people?.[id]?.photoUrl ?? null;
};

// ---------------------------------------------------------------------------------------------------------------------
// Pièces d'identité
// ---------------------------------------------------------------------------------------------------------------------

const isFollower = (user: UserRec) => (user.role as string) === 'follower';
/** Une pièce en attente dont les 30 jours sont passés compte comme expirée (`liveStatus` d'Identités). */
const liveStatus = (check: CheckRec): IdentityCheckStatus =>
  (check.status === 'pending' && Date.parse(check.expiresAt) <= Date.now() ? 'expired' : check.status);
const checksOf = (followerId: string) => data().checks.filter((check) => check.followerId === followerId)
  .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
const verifiedAtOf = (followerId: string) => checksOf(followerId).find((check) => check.status === 'verified')?.decidedAt ?? null;
const pendingOf = (followerId: string) => checksOf(followerId).find((check) => liveStatus(check) === 'pending') ?? null;

function checkView(check: CheckRec) {
  return { id: check.id, status: liveStatus(check), mimeType: check.mimeType, submittedAt: check.submittedAt, expiresAt: check.expiresAt,
    decidedAt: check.decidedAt ?? (liveStatus(check) === 'expired' ? check.expiresAt : null), refusalReason: check.refusalReason };
}
function stateOf(followerId: string) {
  const verifiedAt = verifiedAtOf(followerId);
  const latest = checksOf(followerId)[0];
  return { verified: verifiedAt !== null, verifiedAt, check: latest ? checkView(latest) : null };
}
/** Nom de l'auteur d'une décision : jamais le supra administrateur, remplacé par l'équipe. */
function deciderName(id: string | null) {
  if (!id) return null;
  const rank = (state().extensions?.admins as { ranks?: Record<string, string> } | undefined)?.ranks?.[id];
  return rank === 'super' ? 'L’équipe LinguaKlar' : userById(id)?.displayName ?? null;
}
function adminView(check: CheckRec) {
  const status = liveStatus(check);
  return { ...checkView(check), followerId: check.followerId, followerName: userById(check.followerId)?.displayName ?? 'Suiveur',
    decidedByName: deciderName(check.decidedBy), fileAvailable: status === 'pending' && !check.fileErased,
    learners: linkedLearnersOf(check.followerId) };
}

/** Comme `MinorRules.checkSubmission` : un suiveur, sans pièce vérifiée ni pièce en attente. */
function checkSubmission(actor: UserRec) {
  if (!isFollower(actor)) throw forbidden('Seuls les suiveurs envoient une pièce d’identité.');
  if (verifiedAtOf(actor.id)) throw conflict('Votre identité est déjà vérifiée.');
  if (pendingOf(actor.id)) throw conflict('Une pièce attend déjà la vérification : retirez-la pour en envoyer une autre.');
}
const mimeTypes: readonly string[] = ['image/jpeg', 'image/png', 'application/pdf'];
const resourceLabel = (mime: string) => (mime === 'image/jpeg' ? 'image JPEG' : mime === 'image/png' ? 'image PNG' : 'document PDF');

function reserve({ actor, body }: Context) {
  checkSubmission(actor);
  if (typeof body.mimeType !== 'string' || typeof body.size !== 'number') throw invalid('Décrivez la pièce à déposer : mimeType et size.');
  if (!mimeTypes.includes(body.mimeType)) throw invalid('Choisissez une photo JPEG ou PNG, ou un PDF, de votre pièce d’identité.');
  if (body.size <= 0 || body.size > MAX_BYTES) throw invalid('Une pièce d’identité pèse 5 Mo au plus.');
  const store = data();
  if (store.documents.filter((item) => item.ownerId === actor.id && Date.parse(item.createdAt) > Date.now() - DAY).length >= DAILY_UPLOADS) {
    throw conflict('Trop d’envois de pièce aujourd’hui : réessayez demain.');
  }
  const document: DocumentRec = { id: newId(), ownerId: actor.id, mimeType: body.mimeType as IdentityMimeType, size: Math.round(body.size),
    createdAt: now(), expiresAt: new Date(Date.now() + UPLOAD_MINUTES * 60_000).toISOString(), status: 'pending', reason: null, received: null };
  store.documents.push(document);
  // Pas d'adresse de stockage dans le simulateur : l'interface dépose par `mockUploadIdentityDocument`.
  return { status: 201, body: { id: document.id, uploadUrl: null, maxBytes: MAX_BYTES, expiresAt: document.expiresAt } };
}

/** Type réel lu dans les premiers octets (JPEG, PNG, PDF), et marqueur de fin d'un PDF. */
function sniff(bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
  const detected = starts(0xff, 0xd8, 0xff) ? 'image/jpeg' : starts(0x89, 0x50, 0x4e, 0x47) ? 'image/png'
    : starts(0x25, 0x50, 0x44, 0x46) ? 'application/pdf' : null;
  const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
  return { detected, pdfComplete: tail.includes('%%EOF') };
}

/** Dépôt simulé d'une pièce réservée sans adresse de stockage (appelé par api.ts, simulateur seulement). */
export async function mockUploadIdentityDocument(id: string, file: Blob): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 150));
  const document = data().documents.find((item) => item.id === id);
  if (!document || document.status !== 'pending') throw new Error('Le stockage a refusé le fichier. Réessayez ou recommencez le dépôt.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  document.received = { size: bytes.length, ...sniff(bytes) };
  const previous = files.get(id);
  if (previous) URL.revokeObjectURL(previous);
  files.set(id, URL.createObjectURL(new Blob([bytes], { type: document.mimeType })));
}

function refusalOf(document: DocumentRec): string | null {
  const received = document.received;
  if (!received || received.size === 0) return 'La pièce reçue est vide.';
  if (received.size > MAX_BYTES) return 'La pièce dépasse 5 Mo.';
  if (received.size !== document.size) return 'La pièce reçue ne correspond pas à celle annoncée : relancez l’envoi.';
  if (received.detected !== document.mimeType) return `Le contenu du fichier ne correspond pas à son type (${resourceLabel(document.mimeType)} attendu).`;
  if (document.mimeType === 'application/pdf' && !received.pdfComplete) return 'Le PDF reçu est incomplet : relancez l’envoi.';
  return null;
}

function finalize({ actor, params }: Context) {
  if (!isFollower(actor)) throw forbidden('Seuls les suiveurs envoient une pièce d’identité.');
  const store = data();
  const document = store.documents.find((item) => item.id === params[0]);
  if (!document || document.ownerId !== actor.id) throw notFound('Pièce introuvable.');
  // Rejouée sur une pièce déjà confiée à l'administration : même état.
  if (store.checks.some((check) => check.documentId === document.id)) return stateOf(actor.id);
  if (document.status !== 'pending') throw conflict(`${document.reason ?? 'Cet envoi est clos.'} Choisissez de nouveau votre pièce.`);
  if (Date.parse(document.expiresAt) <= Date.now()) {
    document.status = 'removed';
    document.reason = `Envoi non finalisé dans les ${UPLOAD_MINUTES} minutes.`;
    files.delete(document.id);
    throw conflict('L’envoi de la pièce a expiré : recommencez.');
  }
  if (!document.received) throw conflict('La pièce n’a pas été reçue en entier : relancez l’envoi.');
  const refusal = refusalOf(document);
  if (refusal) {
    document.status = 'removed';
    document.reason = refusal;
    files.delete(document.id);
    throw new HttpError(422, 'UNPROCESSABLE', refusal);
  }
  document.status = 'received';
  try {
    checkSubmission(actor);
  } catch (error) {
    // Pièce vérifiée ou déjà en attente entre la réservation et la finalisation : le fichier reçu est retiré.
    files.delete(document.id);
    throw error;
  }
  store.checks.push({ id: newId(), followerId: actor.id, documentId: document.id, mimeType: document.mimeType, submittedAt: now(),
    expiresAt: new Date(Date.now() + CHECK_DAYS * DAY).toISOString(), status: 'pending', decidedAt: null, decidedBy: null,
    refusalReason: null, fileErased: false });
  return stateOf(actor.id);
}

function withdraw({ actor }: Context) {
  if (!isFollower(actor)) throw forbidden('Cet espace est réservé aux suiveurs.');
  const pending = pendingOf(actor.id);
  if (!pending) throw notFound('Aucune pièce n’attend la vérification.');
  pending.status = 'withdrawn';
  pending.decidedAt = now();
  pending.fileErased = true;
  files.delete(pending.documentId);
  return stateOf(actor.id);
}

/** Administration avec le droit « identities.verify » (supra et chef par défaut, délégable). */
function verifier(actor: UserRec) {
  if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
  if (!activeRightsOf(actor.id).includes('identities.verify')) throw forbidden('Vous n’avez pas le droit de vérifier les pièces d’identité.');
}
const canVerify = (actor: UserRec) => actor.role === 'admin' && activeRightsOf(actor.id).includes('identities.verify');

function listChecks({ actor, query }: Context) {
  verifier(actor);
  const status = query.get('status') || 'pending';
  if (status !== 'all' && !['pending', 'verified', 'refused', 'withdrawn', 'expired'].includes(status)) {
    throw invalid('Filtre inconnu : pending, verified, refused, withdrawn, expired ou all.');
  }
  const checks = data().checks.filter((check) => status === 'all' || liveStatus(check) === status);
  // En attente : les plus anciennes d'abord ; sinon les plus récentes.
  checks.sort(status === 'pending' ? (a, b) => a.submittedAt.localeCompare(b.submittedAt)
    : status === 'all' || status === 'expired' ? (a, b) => b.submittedAt.localeCompare(a.submittedAt)
      : (a, b) => (b.decidedAt ?? b.submittedAt).localeCompare(a.decidedAt ?? a.submittedAt));
  return { checks: checks.slice(0, 200).map(adminView) };
}
function findCheck(id: string) {
  const check = data().checks.find((item) => item.id === id);
  if (!check) throw notFound('Vérification introuvable.');
  return check;
}

/** Spécimen montré quand le fichier n'est plus dans cette page (données d'exemple, page rechargée). */
function specimen(name: string): string {
  const safe = name.replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">`
    + `<rect width="640" height="400" rx="28" fill="#eef3fb"/><rect x="24" y="24" width="592" height="352" rx="20" fill="#fff" stroke="#9db4d8" stroke-width="3"/>`
    + `<rect x="56" y="96" width="150" height="190" rx="12" fill="#d7e2f3"/><circle cx="131" cy="160" r="38" fill="#9db4d8"/>`
    + `<rect x="78" y="212" width="106" height="60" rx="30" fill="#9db4d8"/>`
    + `<text x="56" y="70" font-family="Arial, sans-serif" font-size="24" font-weight="700" fill="#24477a">CARTE D’IDENTITÉ · SPÉCIMEN</text>`
    + `<text x="236" y="130" font-family="Arial, sans-serif" font-size="18" fill="#5a6b85">Nom</text>`
    + `<text x="236" y="160" font-family="Arial, sans-serif" font-size="26" font-weight="700" fill="#1d2b40">${safe}</text>`
    + `<text x="236" y="210" font-family="Arial, sans-serif" font-size="18" fill="#5a6b85">Simulateur LinguaKlar</text>`
    + `<text x="236" y="240" font-family="Arial, sans-serif" font-size="18" fill="#5a6b85">Document fictif, sans valeur</text>`
    + `<rect x="56" y="310" width="528" height="34" rx="8" fill="#f4f7fc"/>`
    + `<text x="72" y="333" font-family="Courier New, monospace" font-size="18" fill="#5a6b85">IDFRA&lt;&lt;SPECIMEN&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
/** PDF d'une page, quand le fichier n'est plus dans cette page. */
function specimenPdf(): string {
  const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
  return URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
}

function fileOf({ actor, params }: Context) {
  verifier(actor);
  const check = findCheck(params[0]);
  if (liveStatus(check) !== 'pending' || check.fileErased) {
    throw notFound('Cette pièce n’est plus disponible : la décision est prise ou le délai est passé.');
  }
  let url = files.get(check.documentId);
  if (!url) {
    url = check.mimeType === 'application/pdf' ? specimenPdf() : specimen(userById(check.followerId)?.displayName ?? 'Suiveur');
    if (check.mimeType === 'application/pdf') files.set(check.documentId, url);
  }
  return { url, expiresAt: new Date(Date.now() + 60_000).toISOString(), mimeType: check.mimeType };
}

/** Avis ajouté au magasin de mock-exchanges, créé par sa première lecture (une route des notifications suffit). */
async function notify(request: Context['request'], recipientId: string, kind: string, title: string, body: string, link: string | null,
  learnerId: string | null = null, createdAt = now()) {
  await request('/notifications/settings');
  const store = extensionState<{ notifications: NoticeRec[] }>('exchanges', () => { throw new Error('Échanges non initialisés.'); });
  store.notifications.push({ id: newId(), recipientId, kind, title, body, link, learnerId, createdAt, readAt: null });
}

async function decide({ actor, params, body, request }: Context, verified: boolean) {
  verifier(actor);
  let reason: string | null = null;
  if (!verified) {
    reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason) throw invalid('Indiquez le motif du refus.');
    if (reason.length > REASON_MAX) throw invalid('Le motif du refus compte 500 caractères au plus.');
  }
  const check = findCheck(params[0]);
  const status = liveStatus(check);
  if (status !== 'pending') {
    throw conflict(status === 'expired' ? 'Cette pièce a expiré : le suiveur peut en envoyer une nouvelle.' : 'Cette pièce a déjà été traitée.');
  }
  check.status = verified ? 'verified' : 'refused';
  check.decidedAt = now();
  check.decidedBy = actor.id;
  check.refusalReason = reason;
  check.fileErased = true;
  const url = files.get(check.documentId);
  if (url) URL.revokeObjectURL(url);
  files.delete(check.documentId);
  if (verified) {
    await notify(request, check.followerId, 'account_identity_verified', 'Votre identité est vérifiée',
      'L’équipe LinguaKlar a vérifié votre pièce d’identité ; le fichier a été effacé.', '/espace/profil?onglet=identite');
  } else {
    await notify(request, check.followerId, 'account_identity_refused', 'Votre pièce d’identité n’a pas été acceptée',
      'Lisez le motif dans votre espace ; le fichier a été effacé et vous pouvez en envoyer une autre.', '/espace/profil?onglet=identite');
  }
  return adminView(check);
}

// ---------------------------------------------------------------------------------------------------------------------
// Compléments des réponses des autres modules
// ---------------------------------------------------------------------------------------------------------------------

async function mapNext<T>(context: Context, change: (payload: T) => T | void) {
  const result = await context.next();
  const wrapped = typeof result === 'object' && result !== null && 'status' in result && 'body' in result && Object.keys(result).length === 2;
  const payload = (wrapped ? (result as { body: unknown }).body : result) as T;
  if (!payload || typeof payload !== 'object') return result;
  const changed = change(payload) ?? payload;
  return wrapped ? { ...(result as { status: number }), body: changed } : changed;
}

/** Profil de l'appelant : `minor` pour un élève de moins de 15 ans (jamais de `request()` ici : la garde relit GET /me). */
const withMinor = (context: Context) => mapNext<Json>(context, (profile) => {
  if (profile.id !== context.actor.id || context.actor.role !== 'learner') return profile;
  const minor = minorOf(context.actor.id);
  return minor ? { ...profile, minor } : profile;
});

/** Rappel non lu de Yanis (J+26), ajouté une fois au magasin des avis. */
async function seedNotices(request: Context['request']) {
  const store = data();
  if (store.seededNotices) return;
  store.seededNotices = true;
  const deadline = deadlineOf(IDS.yanis);
  if (!deadline) return;
  // Envoyé il y a deux heures, au passage du traitement quotidien.
  await notify(request, IDS.yanis, 'account_minor_reminder', 'Votre compte a besoin d’un suiveur',
    `Sans parent ou tuteur qui accepte de vous suivre d’ici le ${dayText(deadline)}, votre compte sera supprimé. Invitez-le depuis « Mes suiveurs ».`,
    '/espace/profil?onglet=suiveurs', IDS.yanis, ago(0, 2));
}

interface SummaryShape { total: number; todo: { kind: string; count: number; link: string; detail?: Record<string, number> | null }[] }
async function withTodos(context: Context) {
  await seedNotices(context.request);
  const summary = await context.next() as SummaryShape;
  const { actor } = context;
  if (actor.role !== 'admin' || !summary || !Array.isArray(summary.todo)) return summary;
  const todo = [...summary.todo];
  const due = minors().filter((minor) => minor.urgent).length;
  if (due) todo.push({ kind: 'minors', count: due, link: '/espace/utilisateurs?onglet=mineurs', detail: null });
  if (canVerify(actor)) {
    const pending = data().checks.filter((check) => liveStatus(check) === 'pending').length;
    if (pending) todo.push({ kind: 'identity_checks', count: pending, link: '/espace/utilisateurs?onglet=identites', detail: null });
  }
  const added = todo.slice(summary.todo.length).reduce((sum, item) => sum + item.count, 0);
  return { ...summary, todo, total: summary.total + added };
}

/** Suppression automatique terminée (traitement quotidien), il y a trois jours. */
function systemDeletion() {
  const at = ago(3);
  const steps = Object.fromEntries(['tracking', 'assessments', 'learning', 'media', 'storage', 'identity'].map((key) => [key, { status: 'done' }]));
  return { id: MINOR_IDS.systemDeletion, userId: MINOR_IDS.erasedMinor, displayName: 'Compte supprimé', role: 'learner', status: 'done',
    requestedBy: 'system', requestedByName: null, requestedAt: at, scheduledFor: at, reason: SYSTEM_REASON, steps, lastError: null,
    waitingLearners: 0, cancelledAt: null, completedAt: at };
}

// Règles branchées sur mock-followers : badge des liens actifs, échéance des suiveurs d'un élève.
setMinorRules({ identityVerified: (followerId) => verifiedAtOf(followerId) !== null, deadline: deadlineOf });

export const routes: Route[] = [
  // Profil de l'appelant
  ['GET', /^\/me$/, withMinor],
  ['PUT', /^\/me\/(profile|teacher-profile|language|native-language)$/, withMinor],
  // Suiveur : pièce d'identité
  ['POST', /^\/me\/identity-document$/, reserve],
  ['POST', new RegExp(`^/me/identity-document/${UUID}/finalize$`), finalize],
  ['GET', /^\/me\/identity-check$/, ({ actor }) => {
    if (!isFollower(actor)) throw forbidden('Cet espace est réservé aux suiveurs.');
    return stateOf(actor.id);
  }],
  ['DELETE', /^\/me\/identity-check$/, withdraw],
  // Administration
  ['GET', /^\/admin\/minors$/, ({ actor }) => {
    if (actor.role !== 'admin') throw forbidden('Cette action est réservée à l’administration.');
    return { minors: minors() };
  }],
  ['GET', /^\/admin\/identity-checks$/, listChecks],
  ['GET', new RegExp(`^/admin/identity-checks/${UUID}/file$`), fileOf],
  ['POST', new RegExp(`^/admin/identity-checks/${UUID}/verify$`), (context) => decide(context, true)],
  ['POST', new RegExp(`^/admin/identity-checks/${UUID}/refuse$`), (context) => decide(context, false)],
  // Fiche d'un compte : échéance d'un élève de moins de 15 ans, pièce d'un suiveur.
  ['GET', new RegExp(`^/admin/users/${UUID}$`), (context) => mapNext<Json>(context, (detail) => {
    const user = userById(context.params[0]);
    if (!user || context.actor.role !== 'admin') return detail;
    if (user.role === 'learner') {
      const minor = minorOf(user.id);
      return minor ? { ...detail, minor } : detail;
    }
    return isFollower(user) ? { ...detail, identityCheck: stateOf(user.id) } : detail;
  })],
  // Suppressions : la suppression automatique d'un élève sans suiveur (liste par défaut ou terminées).
  ['GET', /^\/admin\/deletions$/, (context) => mapNext<{ deletions?: unknown[] }>(context, (list) => {
    const status = context.query.get('status');
    if (!Array.isArray(list.deletions) || (status && status !== 'done')) return list;
    return { ...list, deletions: [...list.deletions, systemDeletion()] };
  })],
  // Cloche : rappel d'exemple de Yanis, « À traiter » de l'administration.
  ['GET', /^\/notifications\/summary$/, withTodos],
  ['GET', /^\/notifications$/, async (context) => { await seedNotices(context.request); return context.next(); }],
];
