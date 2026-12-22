/*
 * Certificats de langue et professeurs certifiés (EVO-108 à EVO-111, décisions du 16/12/2026), routes d'Identités. Mêmes
 * conventions que le reste de la passerelle : `null` explicite, dates ISO 8601, erreurs `{ code, message }` dont le
 * message, en français, s'affiche tel quel.
 *
 * - `GET /me/certificates` → `{ certificates: MyCertificate[], teaching: TeachingQualification | null }` : certificats
 *   LinguaKlar (forme de `PublicCertificate`, avec `id` et `kind`) et certificats externes déposés, avec leur état.
 * - `GET /users/{userId}/certificates` (tout compte connecté) → `{ certificates: PublicCertificate[], external:
 *   [{ organizationLabel, levelCode, year, verified: true }] }` : ce que tout le monde voit (certificats retirés exclus,
 *   jamais le scan ni le numéro d'un certificat externe).
 * - Dépôt d'un certificat externe : `POST /me/language-certificates` `{ organization, levelCode, certificateNumber,
 *   issuedOn, mimeType, size }` → 201 `{ id, uploadUrl, maxBytes, expiresAt }` (dépôt direct dans l'espace privé de
 *   Médias, comme les pièces d'identité des suiveurs) ; `POST …/{id}/finalize` → `MyCertificate` ; `DELETE …/{id}` (retrait
 *   avant la décision) → `{ withdrawn: true }`.
 * - Administration, droit `certificates.verify` : `GET /admin/language-certificates?status=` ; `…/{id}/file` (adresse
 *   signée de 60 secondes) ; `POST …/{id}/verify` `{}` ; `POST …/{id}/refuse` `{ reason }` ; `POST
 *   /admin/certificates/{code}/revoke` `{ reason }` (certificat LinguaKlar).
 * - Devenir professeur : `GET|POST /me/teacher-application` ; administration (droit `signups.decide`), avec les demandes
 *   d'inscription : `GET /admin/teacher-applications?status=` et `POST /admin/teacher-applications/{id}/approve|refuse`.
 * - Exemption du certificat (EVO-142) : `GET /admin/teachers/{teacherId}/certificate-exemption` → `TeacherExemption` ;
 *   `POST …` `{ levelCode, reason }` (droit `certificates.exempt`) ; `POST …/revoke` `{ reason }` (chef ou supra
 *   administrateur). Exempté jusqu'au niveau X, le professeur enseigne de A1 à X inclus.
 * Règle d'enseignement : un professeur n'enseigne que des niveaux strictement inférieurs au sien (B1 → A1 et A2 ; B2 → A1
 * à B1 ; C1 ou C2 → A1 à B2, LinguaKlar s'arrêtant au B2).
 */
import { mockCertificateFileUpload, requestApi, supabase, uploadToStorage } from './api';
import { parsePublicCertificate, type PublicCertificate } from './certificates';

// ---------------------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------------------

export const externalOrganizations = ['goethe', 'telc', 'osd', 'testdaf', 'dsh', 'other'] as const;
export type ExternalOrganization = (typeof externalOrganizations)[number];
/** Niveaux d'un certificat de langue : A1 à C2 (un professeur a besoin du B1 au moins). */
export const languageLevels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type LanguageLevel = (typeof languageLevels)[number];
/** Niveaux qui permettent d'enseigner. */
export const teachingLevels = ['B1', 'B2', 'C1', 'C2'] as const;
export type TeachingLevel = (typeof teachingLevels)[number];
/** Niveaux du parcours LinguaKlar (enseignés par un professeur). */
const courseLevels = ['A1', 'A2', 'B1', 'B2'] as const;
/** EVO-142 : niveaux maximaux d'une exemption du certificat (A1 à B2, LinguaKlar s'arrêtant au B2). */
export const exemptionLevels = courseLevels;
export type ExemptionLevel = (typeof exemptionLevels)[number];

export type ExternalStatus = 'pending' | 'verified' | 'refused' | 'withdrawn';
export const externalStatuses: readonly ExternalStatus[] = ['pending', 'verified', 'refused', 'withdrawn'];

export interface LinguaKlarCertificate extends PublicCertificate { id: string; kind: 'linguaklar' }
export interface ExternalCertificate {
  id: string;
  kind: 'external';
  levelCode: LanguageLevel;
  status: ExternalStatus;
  organization: ExternalOrganization;
  organizationLabel: string;
  certificateNumber: string;
  /** Date portée sur le certificat (AAAA-MM-JJ). */
  issuedOn: string;
  submittedAt: string;
  decidedAt: string | null;
  refusalReason: string | null;
  /** Scan encore lisible par l'administration (effacé après la décision ou au retrait). */
  fileAvailable: boolean;
}
export type MyCertificate = LinguaKlarCertificate | ExternalCertificate;

export type QualificationStatus = 'qualified' | 'pending' | 'missing' | 'expired';
/** Qualification d'un professeur : niveau certifié, source, niveaux enseignables, état et échéance des 30 jours. */
export interface TeachingQualification {
  level: TeachingLevel | null;
  source: 'linguaklar' | 'external' | null;
  teachableLevels: string[];
  status: QualificationStatus;
  deadline: string | null;
  /** EVO-142 : niveau maximal de l'exemption du certificat en cours (A1 à X inclus), ou null. */
  exemptUpTo?: ExemptionLevel | null;
}
export interface MyCertificates { certificates: MyCertificate[]; teaching: TeachingQualification | null }

/** Résumé public d'un certificat externe vérifié : jamais le numéro, la date exacte ni le scan. */
export interface PublicExternalCertificate { organizationLabel: string; levelCode: LanguageLevel; year: number | null; verified: true }
export interface UserCertificates { certificates: PublicCertificate[]; external: PublicExternalCertificate[] }

export interface CertificateDeposit {
  organization: ExternalOrganization; levelCode: LanguageLevel; certificateNumber: string; issuedOn: string;
}
export interface CertificateReservation { id: string; uploadUrl: string | null; maxBytes: number; expiresAt: string | null }

export interface CertificatePerson { id: string; displayName: string; role: string }
export interface AdminLanguageCertificate {
  id: string;
  user: CertificatePerson;
  organization: ExternalOrganization;
  organizationLabel: string;
  levelCode: LanguageLevel;
  certificateNumber: string;
  issuedOn: string;
  submittedAt: string;
  status: ExternalStatus;
  /** Site officiel de vérification de l'organisme, null s'il n'y en a pas. */
  verifyUrl: string | null;
  /** Résultats des contrôles automatiques à regarder (niveau, organisme, numéro, date, doublon). */
  checks: string[];
  fileAvailable: boolean;
  decidedAt: string | null;
  decidedByName: string | null;
  refusalReason: string | null;
}
export type AdminCertificateFilter = 'pending' | 'verified' | 'refused' | 'all';
export interface CertificateFile { url: string; expiresAt: string; mimeType: CertificateMimeType }

export type TeacherApplicationStatus = 'none' | 'pending' | 'approved' | 'refused';
export interface TeacherApplication {
  status: TeacherApplicationStatus;
  submittedAt: string | null;
  decidedAt: string | null;
  refusalReason: string | null;
  motivation: string;
  languages: string[];
  /** Demande possible (élève majeur titulaire d'un certificat LinguaKlar B1 ou plus) ; null si le service ne le dit pas. */
  eligible: boolean | null;
  /** Raison d'une demande impossible, en français. */
  reason: string | null;
}
export interface AdminTeacherApplication {
  id: string;
  user: CertificatePerson;
  motivation: string;
  languages: string[];
  certificate: { code: string; levelCode: string; issuedAt: string | null } | null;
  status: Exclude<TeacherApplicationStatus, 'none'>;
  submittedAt: string;
  decidedAt: string | null;
  refusalReason: string | null;
}
export type TeacherApplicationFilter = 'pending' | 'approved' | 'refused' | 'all';

export type CertificateMimeType = 'image/jpeg' | 'image/png' | 'application/pdf';
export const certificateMimeTypes: readonly CertificateMimeType[] = ['image/jpeg', 'image/png', 'application/pdf'];
/** 5 Mo au plus, comme Médias. */
export const CERTIFICATE_FILE_MAX_BYTES = 5 * 1024 * 1024;
export const CERTIFICATE_LIMITS = { number: 60, reason: 500, motivation: 1500, minMotivation: 40 } as const;
/** Délai des professeurs déjà inscrits sans certificat vérifié. */
export const TEACHER_CERTIFICATE_DAYS = 30;

// ---------------------------------------------------------------------------------------------------------------------
// Libellés et règles
// ---------------------------------------------------------------------------------------------------------------------

export const organizationLabels: Record<ExternalOrganization, string> = {
  goethe: 'Goethe-Institut', telc: 'telc', osd: 'ÖSD', testdaf: 'TestDaF', dsh: 'DSH', other: 'Autre organisme',
};
/** Aide de la vérification sur le site officiel, pour l'administrateur. */
export const organizationVerifyHints: Record<ExternalOrganization, string> = {
  goethe: 'Saisissez le numéro et la date sur le service de vérification du Goethe-Institut.',
  telc: 'Scannez le QR code du certificat : il ouvre la vérification sur telc.net.',
  osd: 'Contrôlez le certificat avec l’application « ÖSD Cert Checker ».',
  testdaf: 'Contrôlez le certificat sur le site de TestDaF avec le numéro du candidat.',
  dsh: 'Le DSH est délivré par une université : contactez-la avec le numéro du certificat.',
  other: 'Organisme inconnu : cherchez son service officiel de vérification avant de décider.',
};
export const externalStatusLabels: Record<ExternalStatus, { label: string; tone: 'blue' | 'green' | 'red' | 'neutral' }> = {
  pending: { label: 'En cours de vérification', tone: 'blue' },
  verified: { label: 'Vérifié par LinguaKlar', tone: 'green' },
  refused: { label: 'Refusé', tone: 'red' },
  withdrawn: { label: 'Retiré', tone: 'neutral' },
};
export const adminFilterLabels: Record<AdminCertificateFilter, string> = {
  pending: 'À vérifier', verified: 'Vérifiés', refused: 'Refusés', all: 'Tous',
};
export const qualificationLabels: Record<QualificationStatus, { label: string; tone: 'green' | 'blue' | 'amber' | 'red' }> = {
  qualified: { label: 'Certifié', tone: 'green' },
  pending: { label: 'Certificat en cours de vérification', tone: 'blue' },
  missing: { label: 'Certificat à déposer', tone: 'amber' },
  expired: { label: 'Échéance passée', tone: 'red' },
};
export const mimeLabels: Record<CertificateMimeType, string> = {
  'image/jpeg': 'Photo JPEG', 'image/png': 'Image PNG', 'application/pdf': 'Document PDF',
};

const rank = (level: string) => (languageLevels as readonly string[]).indexOf(level);
/** Niveaux qu'un certificat permet d'enseigner : strictement inférieurs, dans les niveaux de LinguaKlar (A1 à B2). */
export function teachableLevelsOf(level: string | null | undefined): string[] {
  if (!level || rank(level) < rank('B1')) return [];
  return courseLevels.filter((course) => rank(course) < rank(level));
}
/** « Votre certificat B1 vous permet d'enseigner jusqu'au niveau A2. » */
export function teachingSentence(level: string | null | undefined): string {
  const levels = teachableLevelsOf(level);
  if (!level || !levels.length) return 'Il faut un certificat de niveau B1 au moins pour enseigner.';
  return `Votre certificat ${level} vous permet d’enseigner jusqu’au niveau ${levels[levels.length - 1]}.`;
}
/** « A1 et A2 », « A1, A2 et B1 ». */
export function levelList(levels: readonly string[]): string {
  if (levels.length <= 1) return levels.join('');
  return `${levels.slice(0, -1).join(', ')} et ${levels[levels.length - 1]}`;
}

const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayNumber = (date: Date) => Math.round(Date.parse(`${parisDay.format(date)}T00:00:00Z`) / 86_400_000);
/** Jours civils de Paris jusqu'à l'échéance : négatif une fois passée. */
export function daysUntil(deadline: string, now: Date = new Date()): number {
  const end = new Date(deadline);
  if (Number.isNaN(end.getTime())) return 0;
  return dayNumber(end) - dayNumber(now);
}
/** « aujourd’hui », « demain », « dans 4 jours », « hier », « il y a 3 jours ». */
export function relativeDays(days: number): string {
  if (days === 0) return 'aujourd’hui';
  if (days === 1) return 'demain';
  if (days > 1) return `dans ${days} jours`;
  if (days === -1) return 'hier';
  return `il y a ${-days} jours`;
}
const longDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
/** « 20 décembre 2026 » (« 1er » le premier du mois) ; vide sans date. */
export function certificateDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const text = longDate.format(date);
  return text.startsWith('1 ') ? `1er ${text.slice(2)}` : text;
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
const textOrNull = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
const levelOf = (value: unknown): LanguageLevel | null => ((languageLevels as readonly string[]).includes(value as string) ? value as LanguageLevel : null);
const organizationOf = (value: unknown): ExternalOrganization =>
  ((externalOrganizations as readonly string[]).includes(value as string) ? value as ExternalOrganization : 'other');
const externalStatusOf = (value: unknown): ExternalStatus => (externalStatuses.includes(value as ExternalStatus) ? value as ExternalStatus : 'pending');
const mimeOf = (value: unknown): CertificateMimeType =>
  (certificateMimeTypes.includes(value as CertificateMimeType) ? value as CertificateMimeType : 'application/pdf');
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
const exemptionLevelOf = (value: unknown): ExemptionLevel | null =>
  ((exemptionLevels as readonly string[]).includes(value as string) ? value as ExemptionLevel : null);

export function parseExternalCertificate(raw: unknown): ExternalCertificate | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null;
  const level = levelOf(raw.levelCode);
  if (!level) return null;
  const organization = organizationOf(raw.organization);
  return {
    id: raw.id, kind: 'external', levelCode: level, status: externalStatusOf(raw.status), organization,
    organizationLabel: textOrNull(raw.organizationLabel) ?? organizationLabels[organization],
    certificateNumber: text(raw.certificateNumber), issuedOn: text(raw.issuedOn), submittedAt: text(raw.submittedAt),
    decidedAt: textOrNull(raw.decidedAt), refusalReason: textOrNull(raw.refusalReason), fileAvailable: raw.fileAvailable === true,
  };
}

export function parseMyCertificate(raw: unknown): MyCertificate | null {
  if (!isObject(raw)) return null;
  if (raw.kind === 'external') return parseExternalCertificate(raw);
  try {
    const certificate = parsePublicCertificate(raw);
    return { ...certificate, id: typeof raw.id === 'string' ? raw.id : certificate.code, kind: 'linguaklar' };
  } catch {
    return null;
  }
}

export function parseTeachingQualification(raw: unknown): TeachingQualification | null {
  if (!isObject(raw)) return null;
  const level = (teachingLevels as readonly string[]).includes(raw.level as string) ? raw.level as TeachingLevel : null;
  const status: QualificationStatus = raw.status === 'qualified' || raw.status === 'pending' || raw.status === 'expired' ? raw.status : 'missing';
  const served = strings(raw.teachableLevels).filter((item) => (courseLevels as readonly string[]).includes(item));
  return {
    level, source: raw.source === 'linguaklar' || raw.source === 'external' ? raw.source : null,
    // Service muet sur les niveaux : la règle « strictement inférieurs » les déduit du niveau certifié.
    teachableLevels: Array.isArray(raw.teachableLevels) ? served : status === 'qualified' ? teachableLevelsOf(level) : [],
    status, deadline: textOrNull(raw.deadline),
    exemptUpTo: exemptionLevelOf(raw.exemptUpTo),
  };
}

export function parseMyCertificates(raw: unknown): MyCertificates {
  const data = isObject(raw) ? raw : {};
  return {
    certificates: list(data.certificates).map(parseMyCertificate).filter((item): item is MyCertificate => item !== null),
    teaching: parseTeachingQualification(data.teaching),
  };
}

export function parseUserCertificates(raw: unknown): UserCertificates {
  const data = isObject(raw) ? raw : {};
  const certificates: PublicCertificate[] = [];
  for (const item of list(data.certificates)) {
    try {
      const certificate = parsePublicCertificate(item);
      if (certificate.status === 'valid') certificates.push(certificate);
    } catch { /* certificat mal formé : écarté plutôt qu'affiché faux */ }
  }
  const external = list(data.external).flatMap((item): PublicExternalCertificate[] => {
    const level = levelOf(item.levelCode);
    if (!level || item.verified !== true) return [];
    const year = typeof item.year === 'number' && Number.isFinite(item.year) ? Math.round(item.year) : null;
    return [{ organizationLabel: text(item.organizationLabel, 'Organisme certificateur'), levelCode: level, year, verified: true }];
  });
  return { certificates, external };
}

function personOf(raw: unknown): CertificatePerson {
  const data = isObject(raw) ? raw : {};
  return { id: text(data.id), displayName: text(data.displayName, 'Compte'), role: text(data.role, 'teacher') };
}

export function parseAdminCertificate(raw: unknown): AdminLanguageCertificate | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null;
  const level = levelOf(raw.levelCode);
  if (!level) return null;
  const organization = organizationOf(raw.organization);
  const verifyUrl = textOrNull(raw.verifyUrl);
  return {
    id: raw.id, user: personOf(raw.user), organization, organizationLabel: textOrNull(raw.organizationLabel) ?? organizationLabels[organization],
    levelCode: level, certificateNumber: text(raw.certificateNumber), issuedOn: text(raw.issuedOn), submittedAt: text(raw.submittedAt),
    status: externalStatusOf(raw.status), verifyUrl: verifyUrl && /^https:\/\//.test(verifyUrl) ? verifyUrl : null,
    checks: strings(raw.checks).map(checkText).filter((item): item is string => item !== null), fileAvailable: raw.fileAvailable === true,
    decidedAt: textOrNull(raw.decidedAt), decidedByName: textOrNull(raw.decidedByName), refusalReason: textOrNull(raw.refusalReason),
  };
}

/** Contrôles automatiques d'un dépôt, codes d'Identités (`LanguageCertificateCheck`), en clair pour l'administrateur. */
export const certificateCheckLabels: Record<string, string> = {
  duplicate: 'Ce numéro de certificat est aussi déposé sur un autre compte.',
  organization_other: 'Organisme hors liste : vérifiez qu’il existe et qu’il délivre bien ce niveau.',
  issued_long_ago: 'Certificat délivré il y a plus de 15 ans : vérifiez qu’il est toujours reconnu.',
};
/** Libellé d'un contrôle : code connu traduit, phrase gardée telle quelle, code inconnu écarté. */
function checkText(item: string): string | null {
  const value = item.trim();
  if (!value) return null;
  if (certificateCheckLabels[value]) return certificateCheckLabels[value];
  return /^[a-z_]+$/.test(value) ? null : value;
}

const applicationStatuses = new Set(['none', 'pending', 'approved', 'refused']);
export function parseTeacherApplication(raw: unknown): TeacherApplication {
  const data = isObject(raw) ? raw : {};
  return {
    status: applicationStatuses.has(data.status as string) ? data.status as TeacherApplicationStatus : 'none',
    submittedAt: textOrNull(data.submittedAt), decidedAt: textOrNull(data.decidedAt), refusalReason: textOrNull(data.refusalReason),
    motivation: text(data.motivation), languages: strings(data.languages),
    eligible: typeof data.eligible === 'boolean' ? data.eligible : null, reason: textOrNull(data.reason),
  };
}
export function parseAdminTeacherApplication(raw: unknown): AdminTeacherApplication | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null;
  // Identités : `certificateCode` et `levelCode` à plat (contrat 1.37.0) ; forme imbriquée `certificate` acceptée aussi.
  const certificate = isObject(raw.certificate) && typeof raw.certificate.code === 'string'
    ? { code: raw.certificate.code, levelCode: text(raw.certificate.levelCode), issuedAt: textOrNull(raw.certificate.issuedAt) }
    : typeof raw.certificateCode === 'string' && raw.certificateCode
      ? { code: raw.certificateCode, levelCode: text(raw.levelCode), issuedAt: null } : null;
  const status = raw.status === 'approved' || raw.status === 'refused' ? raw.status : 'pending';
  return {
    id: raw.id, user: personOf(raw.user), motivation: text(raw.motivation), languages: strings(raw.languages), certificate, status,
    submittedAt: text(raw.submittedAt), decidedAt: textOrNull(raw.decidedAt), refusalReason: textOrNull(raw.refusalReason),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------------------------------------------------------

export async function fetchMyCertificates(token: string): Promise<MyCertificates> {
  return parseMyCertificates(await requestApi('/me/certificates', token));
}
export async function fetchUserCertificates(token: string, userId: string): Promise<UserCertificates> {
  return parseUserCertificates(await requestApi(`/users/${encodeURIComponent(userId)}/certificates`, token));
}

// ---------------------------------------------------------------------------------------------------------------------
// Dépôt d'un certificat externe
// ---------------------------------------------------------------------------------------------------------------------

export type DepositStep = 'reserve' | 'upload' | 'finalize';

/** Type accepté d'un fichier choisi (d'après son type, à défaut son extension), ou null. */
export function certificateMimeOf(file: Pick<File, 'type' | 'name'>): CertificateMimeType | null {
  if (certificateMimeTypes.includes(file.type as CertificateMimeType)) return file.type as CertificateMimeType;
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  if (extension === 'pdf') return 'application/pdf';
  return null;
}
/** Contrôle avant l'envoi, avec les messages de Médias : type, puis taille. */
export function certificateFileProblem(file: Pick<File, 'type' | 'name' | 'size'>): string | null {
  if (!certificateMimeOf(file)) return 'Choisissez une photo JPEG ou PNG, ou un PDF, de votre certificat.';
  if (file.size <= 0) return 'Le fichier reçu est vide.';
  if (file.size > CERTIFICATE_FILE_MAX_BYTES) return 'Un certificat pèse 5 Mo au plus.';
  return null;
}
/** Contrôles du formulaire avant l'envoi (le service refait les siens : niveau, date, numéro, doublon). */
export function depositProblem(deposit: Partial<CertificateDeposit>, today = new Date()): string | null {
  if (!deposit.organization) return 'Choisissez l’organisme qui a délivré le certificat.';
  if (!deposit.levelCode) return 'Choisissez le niveau du certificat.';
  if (rank(deposit.levelCode) < rank('B1')) return 'Pour enseigner, le certificat doit être de niveau B1 au moins.';
  const number = deposit.certificateNumber?.trim() ?? '';
  if (number.length < 3) return 'Recopiez le numéro du certificat tel qu’il y figure.';
  if (number.length > CERTIFICATE_LIMITS.number) return `Le numéro compte ${CERTIFICATE_LIMITS.number} caractères au plus.`;
  if (!deposit.issuedOn || !/^\d{4}-\d{2}-\d{2}$/.test(deposit.issuedOn)) return 'Indiquez la date de délivrance du certificat.';
  if (deposit.issuedOn > parisDay.format(today)) return 'La date de délivrance ne peut pas être dans le futur.';
  return null;
}

const statusCode = (error: unknown) => {
  const carried = (error as { status?: unknown } | null)?.status;
  return typeof carried === 'number' ? carried : 0;
};
/** Message du service s'il est explicite (les services répondent en français), sinon `fallback`. */
export function apiText(error: unknown, fallback: string) {
  if (error instanceof Error && error.name === 'TimeoutError') return 'Le service a mis trop de temps à répondre. Réessayez.';
  const message = error instanceof Error ? error.message.trim() : '';
  return message && !/statut HTTP \d{3}/.test(message) && !/^Failed to fetch/i.test(message) ? message : fallback;
}
/** Message clair pour chaque refus du dépôt, selon l'étape. */
export function depositErrorText(step: DepositStep, error: unknown): string {
  if (step === 'upload') return error instanceof Error && error.message ? error.message : 'L’envoi a échoué. Réessayez.';
  const status = statusCode(error);
  if (status === 422) return apiText(error, 'Ce fichier a été refusé par le contrôle : choisissez de nouveau votre certificat.');
  if (status === 409) {
    return apiText(error, step === 'reserve' ? 'Un certificat attend déjà la vérification.' : 'L’envoi du certificat a expiré : recommencez.');
  }
  if (status === 400) return apiText(error, 'Vérifiez les informations du certificat.');
  return apiText(error, 'Le dépôt du certificat est momentanément impossible. Réessayez.');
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
 * Dépose un certificat externe en trois temps : réservation (Identités et Médias, contrôles du formulaire), dépôt direct
 * du scan dans l'espace privé, finalisation (contrôle des octets) → le certificat, en cours de vérification. Une erreur
 * porte un message prêt à afficher.
 */
export async function sendExternalCertificate(token: string, deposit: CertificateDeposit, file: File,
  onStep: (step: DepositStep, progress?: number) => void, signal: AbortSignal): Promise<MyCertificate | null> {
  const mimeType = certificateMimeOf(file);
  const problem = depositProblem(deposit) ?? certificateFileProblem(file);
  if (problem || !mimeType) throw new Error(problem ?? 'Choisissez une photo JPEG ou PNG, ou un PDF, de votre certificat.');
  let step: DepositStep = 'reserve';
  try {
    onStep(step);
    const raw = await requestApi('/me/language-certificates', token, {
      method: 'POST',
      body: { organization: deposit.organization, levelCode: deposit.levelCode, certificateNumber: deposit.certificateNumber.trim(),
        issuedOn: deposit.issuedOn, mimeType, size: file.size },
    });
    const data = isObject(raw) ? raw : {};
    const reservation: CertificateReservation = {
      id: text(data.id), uploadUrl: textOrNull(data.uploadUrl), maxBytes: count(data.maxBytes) || CERTIFICATE_FILE_MAX_BYTES,
      expiresAt: textOrNull(data.expiresAt),
    };
    if (!reservation.id) throw new Error('La réservation du dépôt est incomplète. Réessayez.');
    step = 'upload';
    onStep(step, 0);
    if (reservation.uploadUrl) {
      await uploadToStorage(reservation.uploadUrl, file, mimeType, await storageToken(token), (value) => onStep('upload', value), signal);
    } else {
      await mockCertificateFileUpload(reservation.id, file);
    }
    onStep(step, 100);
    step = 'finalize';
    onStep(step);
    return parseMyCertificate(await requestApi(`/me/language-certificates/${encodeURIComponent(reservation.id)}/finalize`, token,
      { method: 'POST', body: {} }));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new Error(depositErrorText(step, error));
  }
}

/** Retire un certificat externe avant la décision ; son scan est effacé. */
export async function withdrawExternalCertificate(token: string, id: string): Promise<void> {
  await requestApi(`/me/language-certificates/${encodeURIComponent(id)}`, token, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------------------------------------------------
// Administration
// ---------------------------------------------------------------------------------------------------------------------

export async function fetchAdminCertificates(token: string, status: AdminCertificateFilter = 'pending'): Promise<AdminLanguageCertificate[]> {
  const raw = await requestApi(`/admin/language-certificates?status=${encodeURIComponent(status)}`, token);
  return list(isObject(raw) ? raw.certificates : null).map(parseAdminCertificate).filter((item): item is AdminLanguageCertificate => item !== null);
}
/** Adresse signée du scan (60 secondes) ; 404 une fois la décision prise. */
export async function fetchCertificateFile(token: string, id: string): Promise<CertificateFile> {
  const raw = await requestApi(`/admin/language-certificates/${encodeURIComponent(id)}/file`, token);
  const data = isObject(raw) ? raw : {};
  const url = text(data.url);
  // Adresse signée de Storage (https), ou image et fichier locaux du simulateur (data:, blob:).
  if (!/^(https:|blob:|data:image\/)/.test(url)) throw new Error('L’adresse du certificat est invalide. Réessayez.');
  return { url, expiresAt: text(data.expiresAt), mimeType: mimeOf(data.mimeType) };
}
export async function verifyLanguageCertificate(token: string, id: string): Promise<void> {
  await requestApi(`/admin/language-certificates/${encodeURIComponent(id)}/verify`, token, { method: 'POST', body: {} });
}
export async function refuseLanguageCertificate(token: string, id: string, reason: string): Promise<void> {
  await requestApi(`/admin/language-certificates/${encodeURIComponent(id)}/refuse`, token, { method: 'POST', body: { reason } });
}
/** Retire un certificat LinguaKlar (fraude constatée, erreur) : la page publique l'annonce avec le motif. */
export async function revokeLinguaKlarCertificate(token: string, code: string, reason: string): Promise<PublicCertificate | null> {
  const raw = await requestApi(`/admin/certificates/${encodeURIComponent(code)}/revoke`, token, { method: 'POST', body: { reason } });
  try {
    return parsePublicCertificate(raw);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Devenir professeur
// ---------------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------------
// Exemption du certificat d'un professeur (EVO-142)
// ---------------------------------------------------------------------------------------------------------------------

/** Exemption (en cours si `revokedAt` est null) ; auteur « L’équipe LinguaKlar » pour le supra administrateur. */
export interface CertificateExemption {
  id: string;
  levelCode: ExemptionLevel;
  teachableLevels: string[];
  reason: string;
  grantedAt: string;
  grantedByName: string | null;
  revokedAt: string | null;
  revokedByName: string | null;
  revokedReason: string | null;
}
/** Exemption d'un professeur vue par l'administration. */
export interface TeacherExemption {
  teacherId: string;
  teacherName: string;
  teaching: TeachingQualification | null;
  exemption: CertificateExemption | null;
  history: CertificateExemption[];
  canExempt: boolean;
  canRevoke: boolean;
}

/** Niveaux ouverts par une exemption : de A1 jusqu'au niveau choisi inclus (B1 → A1, A2, B1). */
export function exemptionLevelsUpTo(level: string | null | undefined): string[] {
  const index = (exemptionLevels as readonly string[]).indexOf(level ?? '');
  return index < 0 ? [] : exemptionLevels.slice(0, index + 1);
}
/** « A1 à B1 », ou « A1 » pour une exemption jusqu'au A1. */
export function exemptionSpan(level: string): string {
  return level === 'A1' ? 'A1' : `A1 à ${level}`;
}
/**
 * Phrase des niveaux permis au professeur : celle de l'exemption quand elle ouvre plus de niveaux que son certificat
 * (« Votre exemption du certificat vous permet d’enseigner jusqu’au niveau B1. »), celle du certificat sinon.
 */
export function qualificationSentence(teaching: Pick<TeachingQualification, 'level' | 'exemptUpTo'> | null | undefined): string {
  const upTo = teaching?.exemptUpTo ?? null;
  if (upTo && exemptionLevelsUpTo(upTo).length > teachableLevelsOf(teaching?.level).length) {
    return `Votre exemption du certificat vous permet d’enseigner jusqu’au niveau ${upTo}.`;
  }
  return teachingSentence(teaching?.level);
}

export function parseCertificateExemption(raw: unknown): CertificateExemption | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null;
  const level = exemptionLevelOf(raw.levelCode);
  if (!level) return null;
  const served = strings(raw.teachableLevels).filter((item) => (courseLevels as readonly string[]).includes(item));
  return {
    id: raw.id, levelCode: level, teachableLevels: served.length ? served : exemptionLevelsUpTo(level), reason: text(raw.reason),
    grantedAt: text(raw.grantedAt), grantedByName: textOrNull(raw.grantedByName), revokedAt: textOrNull(raw.revokedAt),
    revokedByName: textOrNull(raw.revokedByName), revokedReason: textOrNull(raw.revokedReason),
  };
}

export function parseTeacherExemption(raw: unknown): TeacherExemption {
  const data = isObject(raw) ? raw : {};
  const history = list(data.history).map(parseCertificateExemption).filter((item): item is CertificateExemption => item !== null);
  const exemption = parseCertificateExemption(data.exemption);
  return {
    teacherId: text(data.teacherId), teacherName: text(data.teacherName), teaching: parseTeachingQualification(data.teaching),
    exemption: exemption && !exemption.revokedAt ? exemption : null, history, canExempt: data.canExempt === true,
    canRevoke: data.canRevoke === true,
  };
}

export async function fetchTeacherExemption(token: string, teacherId: string): Promise<TeacherExemption> {
  return parseTeacherExemption(await requestApi(`/admin/teachers/${encodeURIComponent(teacherId)}/certificate-exemption`, token));
}
export async function exemptTeacher(token: string, teacherId: string, levelCode: ExemptionLevel, reason: string): Promise<TeacherExemption> {
  return parseTeacherExemption(await requestApi(`/admin/teachers/${encodeURIComponent(teacherId)}/certificate-exemption`, token,
    { method: 'POST', body: { levelCode, reason } }));
}
export async function revokeTeacherExemption(token: string, teacherId: string, reason: string): Promise<TeacherExemption> {
  return parseTeacherExemption(await requestApi(`/admin/teachers/${encodeURIComponent(teacherId)}/certificate-exemption/revoke`,
    token, { method: 'POST', body: { reason } }));
}

export async function fetchTeacherApplication(token: string): Promise<TeacherApplication> {
  try {
    return parseTeacherApplication(await requestApi('/me/teacher-application', token));
  } catch (error) {
    // Aucune demande : le service peut répondre 404.
    if (statusCode(error) === 404) return parseTeacherApplication({ status: 'none' });
    throw error;
  }
}
/** Demande de l'élève, avec sa déclaration d'être majeur (`adult`, exigée par Identités : 400 sinon). */
export async function sendTeacherApplication(token: string, motivation: string, languages: string[], adult: boolean): Promise<TeacherApplication> {
  return parseTeacherApplication(await requestApi('/me/teacher-application', token, { method: 'POST', body: { motivation, languages, adult } }));
}
export async function fetchAdminTeacherApplications(token: string, status: TeacherApplicationFilter = 'pending'): Promise<AdminTeacherApplication[]> {
  const raw = await requestApi(`/admin/teacher-applications?status=${encodeURIComponent(status)}`, token);
  return list(isObject(raw) ? raw.applications : null).map(parseAdminTeacherApplication)
    .filter((item): item is AdminTeacherApplication => item !== null);
}
export async function approveTeacherApplication(token: string, id: string): Promise<void> {
  await requestApi(`/admin/teacher-applications/${encodeURIComponent(id)}/approve`, token, { method: 'POST', body: {} });
}
export async function refuseTeacherApplication(token: string, id: string, reason: string): Promise<void> {
  await requestApi(`/admin/teacher-applications/${encodeURIComponent(id)}/refuse`, token, { method: 'POST', body: { reason } });
}
