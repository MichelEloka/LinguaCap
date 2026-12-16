/*
 * Mineurs et suiveurs, pièces d'identité (EVO-102, contrat 1.35.0), routes d'Identités. Mêmes conventions que le reste de
 * la passerelle : `null` explicite, dates ISO 8601, erreurs `{ code, message }` (400, 403, 404, 409, 422) dont le message,
 * en français, s'affiche tel quel.
 *
 * - Élève de moins de 15 ans : `minor` de GET /me (`MinorStatus`, lu par api.ts) ; un suiveur doit accepter le lien dans
 *   les 30 jours, sinon le traitement quotidien supprime le compte. L'accès n'est jamais bloqué.
 * - Suiveur : POST /me/identity-document `{ mimeType, size }` → 201 `{ id, uploadUrl, maxBytes, expiresAt }` (dépôt direct
 *   dans l'espace privé de Médias, 30 minutes) ; POST /me/identity-document/{documentId}/finalize `{}` → `IdentityCheckState` ;
 *   GET /me/identity-check ; DELETE /me/identity-check (retrait avant la décision). Facultatif, jamais bloquant ; le fichier
 *   est effacé à la décision, au retrait ou à 30 jours sans décision.
 * - Administration : GET /admin/minors (tous les administrateurs) ; droit délégable `identities.verify` pour
 *   GET /admin/identity-checks?status=, GET /admin/identity-checks/{checkId}/file (adresse signée de 60 secondes),
 *   POST /admin/identity-checks/{checkId}/verify `{}` et POST /admin/identity-checks/{checkId}/refuse `{ reason }` (≤ 500).
 */
import { mockIdentityDocumentUpload, requestApi, safePhotoUrl, supabase, uploadToStorage } from './api';

// ---------------------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------------------

export type IdentityCheckStatus = 'pending' | 'verified' | 'refused' | 'withdrawn' | 'expired';
export const identityCheckStatuses: readonly IdentityCheckStatus[] = ['pending', 'verified', 'refused', 'withdrawn', 'expired'];
export type IdentityMimeType = 'image/jpeg' | 'image/png' | 'application/pdf';
export const identityMimeTypes: readonly IdentityMimeType[] = ['image/jpeg', 'image/png', 'application/pdf'];
/** 5 Mo au plus, comme Médias. */
export const IDENTITY_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
/** Durée de validité d'une pièce en attente, puis du compte à rebours d'un élève de moins de 15 ans. */
export const IDENTITY_CHECK_DAYS = 30;
export const MINOR_GRACE_DAYS = 30;
/** Sous ce nombre de jours, l'échéance d'un élève est urgente (« À traiter » de l'administration). */
export const MINOR_URGENT_DAYS = 7;
/** Motif d'un refus : 500 caractères au plus. */
export const REFUSAL_REASON_MAX = 500;

/** Pièce envoyée par le suiveur : en attente (30 jours), vérifiée, refusée (motif), retirée ou expirée. */
export interface IdentityCheck {
  id: string;
  status: IdentityCheckStatus;
  mimeType: IdentityMimeType;
  submittedAt: string;
  expiresAt: string;
  decidedAt: string | null;
  refusalReason: string | null;
}
/** État du suiveur : identité vérifiée (date de la dernière vérification) et dernière pièce envoyée. */
export interface IdentityCheckState { verified: boolean; verifiedAt: string | null; check: IdentityCheck | null }
export interface IdentityDocumentReservation { id: string; uploadUrl: string | null; maxBytes: number; expiresAt: string | null }

export interface IdentityLinkedLearner { learnerId: string; displayName: string; linkStatus: 'invited' | 'pending_learner' | 'active'; under15: boolean }
/** Pièce vue par l'administration : suiveur, élèves liés, auteur de la décision (jamais le nom du supra administrateur). */
export interface AdminIdentityCheck extends IdentityCheck {
  followerId: string;
  followerName: string;
  decidedByName: string | null;
  /** Fichier encore lisible (pièce en attente dont le fichier n'est pas effacé). */
  fileAvailable: boolean;
  learners: IdentityLinkedLearner[];
}
export type IdentityCheckFilter = IdentityCheckStatus | 'all';
/** Adresse signée de la pièce, valable 60 secondes pour l'administrateur qui l'a demandée. */
export interface IdentityFile { url: string; expiresAt: string; mimeType: IdentityMimeType }

/** Élève de moins de 15 ans sans suiveur accepté, vu par l'administration (échéance la plus proche d'abord). */
export interface AdminMinor {
  learnerId: string;
  displayName: string;
  photoUrl: string | null;
  teacherId: string | null;
  teacherName: string | null;
  deadline: string;
  daysLeft: number;
  urgent: boolean;
  /** Invitations encore ouvertes (en attente du suiveur ou de l'élève). */
  pendingFollowers: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// Libellés et dates
// ---------------------------------------------------------------------------------------------------------------------

export const identityStatusLabels: Record<IdentityCheckStatus, { label: string; tone: 'blue' | 'green' | 'amber' | 'neutral' | 'red' }> = {
  pending: { label: 'En attente de vérification', tone: 'blue' },
  verified: { label: 'Vérifiée', tone: 'green' },
  refused: { label: 'Refusée', tone: 'red' },
  withdrawn: { label: 'Retirée', tone: 'neutral' },
  expired: { label: 'Expirée', tone: 'amber' },
};
export const identityFilterLabels: Record<IdentityCheckFilter, string> = {
  pending: 'À vérifier', verified: 'Vérifiées', refused: 'Refusées', withdrawn: 'Retirées', expired: 'Expirées', all: 'Toutes',
};
export const identityMimeLabels: Record<IdentityMimeType, string> = {
  'image/jpeg': 'Photo JPEG', 'image/png': 'Image PNG', 'application/pdf': 'Document PDF',
};

const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayNumber = (date: Date) => Math.round(Date.parse(`${parisDay.format(date)}T00:00:00Z`) / 86_400_000);
/** Jours civils de Paris jusqu'à l'échéance (0 le jour même ou après), comme Identités. */
export function parisDaysLeft(deadline: string | Date, now: Date = new Date()): number {
  const end = typeof deadline === 'string' ? new Date(deadline) : deadline;
  if (Number.isNaN(end.getTime())) return 0;
  return Math.max(0, dayNumber(end) - dayNumber(now));
}
/** Moins de 7 jours avant l'échéance (règle d'Identités : échéance avant maintenant + 7 jours). */
export const minorUrgent = (deadline: string, now: Date = new Date()) => Date.parse(deadline) < now.getTime() + MINOR_URGENT_DAYS * 86_400_000;

/** « aujourd'hui », « demain », « dans 4 jours ». */
export function daysLeftText(days: number) {
  if (days <= 0) return 'aujourd’hui';
  if (days === 1) return 'demain';
  return `dans ${days} jours`;
}
/** Ton de l'échéance : calme au-delà de 14 jours, avertissement jusqu'à 7, urgent en dessous. */
export type DeadlineTone = 'calm' | 'soon' | 'urgent';
export const deadlineTone = (days: number): DeadlineTone => (days < MINOR_URGENT_DAYS ? 'urgent' : days <= 14 ? 'soon' : 'calm');

const longDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
const longDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
/** « 20 décembre » (« 1er » le premier du mois), heure de Paris, comme les rappels d'Identités. */
export function deadlineDay(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const text = longDay.format(date);
  return text.startsWith('1 ') ? `1er ${text.slice(2)}` : text;
}
/** « 20 décembre 2026 » ; vide sans date. */
export function identityDate(value: string | null | undefined) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? longDate.format(date) : '';
}
/** « 1,2 Mo », « 350 Ko ». */
export function fileSizeText(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
  return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lectures sûres
// ---------------------------------------------------------------------------------------------------------------------

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const textOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);
const statusOf = (value: unknown): IdentityCheckStatus =>
  (identityCheckStatuses.includes(value as IdentityCheckStatus) ? value as IdentityCheckStatus : 'expired');
const mimeOf = (value: unknown): IdentityMimeType =>
  (identityMimeTypes.includes(value as IdentityMimeType) ? value as IdentityMimeType : 'application/pdf');
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

export function parseIdentityCheck(raw: unknown): IdentityCheck | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null;
  return {
    id: raw.id, status: statusOf(raw.status), mimeType: mimeOf(raw.mimeType), submittedAt: text(raw.submittedAt),
    expiresAt: text(raw.expiresAt), decidedAt: textOrNull(raw.decidedAt), refusalReason: textOrNull(raw.refusalReason),
  };
}
export function parseIdentityCheckState(raw: unknown): IdentityCheckState {
  const data = isObject(raw) ? raw : {};
  return { verified: data.verified === true, verifiedAt: textOrNull(data.verifiedAt), check: parseIdentityCheck(data.check) };
}
function parseLinkedLearner(raw: Raw): IdentityLinkedLearner {
  const status = raw.linkStatus === 'invited' || raw.linkStatus === 'pending_learner' ? raw.linkStatus : 'active';
  return { learnerId: text(raw.learnerId), displayName: text(raw.displayName, 'Élève'), linkStatus: status, under15: raw.under15 === true };
}
export function parseAdminIdentityCheck(raw: unknown): AdminIdentityCheck | null {
  const check = parseIdentityCheck(raw);
  if (!check || !isObject(raw)) return null;
  return {
    ...check, followerId: text(raw.followerId), followerName: text(raw.followerName, 'Suiveur'),
    decidedByName: textOrNull(raw.decidedByName), fileAvailable: raw.fileAvailable === true,
    learners: list(raw.learners).map(parseLinkedLearner).filter((learner) => learner.learnerId),
  };
}
export function parseAdminMinor(raw: unknown): AdminMinor | null {
  if (!isObject(raw) || typeof raw.learnerId !== 'string' || typeof raw.deadline !== 'string') return null;
  return {
    learnerId: raw.learnerId, displayName: text(raw.displayName, 'Élève'), photoUrl: safePhotoUrl(raw.photoUrl),
    teacherId: textOrNull(raw.teacherId), teacherName: textOrNull(raw.teacherName), deadline: raw.deadline,
    daysLeft: typeof raw.daysLeft === 'number' ? Math.max(0, Math.round(raw.daysLeft)) : parisDaysLeft(raw.deadline),
    urgent: typeof raw.urgent === 'boolean' ? raw.urgent : minorUrgent(raw.deadline), pendingFollowers: count(raw.pendingFollowers),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Suiveur : envoi, état, retrait
// ---------------------------------------------------------------------------------------------------------------------

export type IdentityStep = 'reserve' | 'upload' | 'finalize';

/** Type accepté d'un fichier choisi (d'après son type, à défaut son extension), ou null. */
export function identityMimeOf(file: Pick<File, 'type' | 'name'>): IdentityMimeType | null {
  if (identityMimeTypes.includes(file.type as IdentityMimeType)) return file.type as IdentityMimeType;
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  if (extension === 'pdf') return 'application/pdf';
  return null;
}
/** Contrôle avant l'envoi, avec les messages de Médias : type, puis taille. */
export function identityFileProblem(file: Pick<File, 'type' | 'name' | 'size'>): string | null {
  if (!identityMimeOf(file)) return 'Choisissez une photo JPEG ou PNG, ou un PDF, de votre pièce d’identité.';
  if (file.size <= 0) return 'La pièce reçue est vide.';
  if (file.size > IDENTITY_DOCUMENT_MAX_BYTES) return 'Une pièce d’identité pèse 5 Mo au plus.';
  return null;
}

const statusCode = (error: unknown) => {
  const carried = (error as { status?: unknown } | null)?.status;
  return typeof carried === 'number' ? carried : 0;
};
/** Message du service s'il est explicite (les services répondent en français), sinon `fallback`. */
function apiText(error: unknown, fallback: string) {
  if (error instanceof Error && error.name === 'TimeoutError') return 'Le service a mis trop de temps à répondre. Réessayez.';
  const message = error instanceof Error ? error.message.trim() : '';
  return message && !/statut HTTP \d{3}/.test(message) && !/^Failed to fetch/i.test(message) ? message : fallback;
}
/** Message clair pour chaque refus de l'envoi de la pièce, selon l'étape. */
export function identityErrorText(step: IdentityStep, error: unknown): string {
  if (step === 'upload') return error instanceof Error && error.message ? error.message : 'L’envoi a échoué. Réessayez.';
  const status = statusCode(error);
  if (status === 422) return apiText(error, 'Cette pièce a été refusée par le contrôle du fichier : choisissez de nouveau votre pièce.');
  if (status === 409) {
    return apiText(error, step === 'reserve' ? 'Une pièce attend déjà la vérification.' : 'L’envoi de la pièce a expiré : recommencez.');
  }
  return apiText(error, 'L’envoi de la pièce est momentanément impossible. Réessayez.');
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
 * Envoie la pièce d'identité du suiveur en trois temps : réservation (Identités et Médias), dépôt direct dans l'espace
 * privé, finalisation (contrôle des octets) → nouvel état. Une erreur porte un message prêt à afficher.
 */
export async function sendIdentityDocument(token: string, file: File, onStep: (step: IdentityStep, progress?: number) => void,
  signal: AbortSignal): Promise<IdentityCheckState> {
  const mimeType = identityMimeOf(file);
  const problem = identityFileProblem(file);
  if (problem || !mimeType) throw new Error(problem ?? 'Choisissez une photo JPEG ou PNG, ou un PDF, de votre pièce d’identité.');
  let step: IdentityStep = 'reserve';
  try {
    onStep(step);
    const raw = await requestApi('/me/identity-document', token, { method: 'POST', body: { mimeType, size: file.size } });
    const data = isObject(raw) ? raw : {};
    const reservation: IdentityDocumentReservation = {
      id: text(data.id), uploadUrl: textOrNull(data.uploadUrl), maxBytes: count(data.maxBytes) || IDENTITY_DOCUMENT_MAX_BYTES,
      expiresAt: textOrNull(data.expiresAt),
    };
    if (!reservation.id) throw new Error('La réservation de l’envoi est incomplète. Réessayez.');
    step = 'upload';
    onStep(step, 0);
    if (reservation.uploadUrl) {
      await uploadToStorage(reservation.uploadUrl, file, mimeType, await storageToken(token), (value) => onStep('upload', value), signal);
    } else {
      await mockIdentityDocumentUpload(reservation.id, file);
    }
    onStep(step, 100);
    step = 'finalize';
    onStep(step);
    return parseIdentityCheckState(await requestApi(`/me/identity-document/${encodeURIComponent(reservation.id)}/finalize`, token,
      { method: 'POST', body: {} }));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new Error(identityErrorText(step, error));
  }
}

export async function fetchIdentityCheck(token: string): Promise<IdentityCheckState> {
  return parseIdentityCheckState(await requestApi('/me/identity-check', token));
}
/** Retire la pièce en attente (404 sans pièce en attente) ; son fichier est effacé. */
export async function withdrawIdentityCheck(token: string): Promise<IdentityCheckState> {
  return parseIdentityCheckState(await requestApi('/me/identity-check', token, { method: 'DELETE' }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------------------------------------------------

export async function fetchAdminMinors(token: string): Promise<AdminMinor[]> {
  const raw = await requestApi('/admin/minors', token);
  return list(isObject(raw) ? raw.minors : null).map(parseAdminMinor).filter((minor): minor is AdminMinor => minor !== null);
}
export async function fetchAdminIdentityChecks(token: string, status: IdentityCheckFilter = 'pending'): Promise<AdminIdentityCheck[]> {
  const query = `?status=${encodeURIComponent(status)}`;
  const raw = await requestApi(`/admin/identity-checks${query}`, token);
  return list(isObject(raw) ? raw.checks : null).map(parseAdminIdentityCheck).filter((check): check is AdminIdentityCheck => check !== null);
}
/** Adresse signée de la pièce (60 secondes) ; 404 une fois la décision prise ou le délai passé. */
export async function fetchIdentityFile(token: string, checkId: string): Promise<IdentityFile> {
  const raw = await requestApi(`/admin/identity-checks/${encodeURIComponent(checkId)}/file`, token);
  const data = isObject(raw) ? raw : {};
  const url = text(data.url);
  // Adresse signée de Storage (https), ou image et fichier locaux du simulateur (data:, blob:).
  if (!/^(https:|blob:|data:image\/)/.test(url)) throw new Error('L’adresse de la pièce est invalide. Réessayez.');
  return { url, expiresAt: text(data.expiresAt), mimeType: mimeOf(data.mimeType) };
}
export async function verifyIdentityCheck(token: string, checkId: string): Promise<AdminIdentityCheck | null> {
  return parseAdminIdentityCheck(await requestApi(`/admin/identity-checks/${encodeURIComponent(checkId)}/verify`, token,
    { method: 'POST', body: {} }));
}
export async function refuseIdentityCheck(token: string, checkId: string, reason: string): Promise<AdminIdentityCheck | null> {
  return parseAdminIdentityCheck(await requestApi(`/admin/identity-checks/${encodeURIComponent(checkId)}/refuse`, token,
    { method: 'POST', body: { reason } }));
}
