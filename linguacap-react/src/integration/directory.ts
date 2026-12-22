/*
 * Annuaire des professeurs et demandes de suivi (EVO-023, contrat 1.16.0, plan vague 4 §8) : formes JSON d'Identités et
 * petites aides de libellés, sans appel réseau.
 *
 * - `GET /teachers?languageId=&level=` (élève autonome, administration) → `{ teachers: DirectoryTeacher[] }` ; fiches
 *   factuelles, **sans avis ni tarif** (décision Q3) ; 403 pour un élève suivi, un professeur ou un suiveur (décision Q4).
 * - `GET /me/directory-card` (professeur) → `DirectoryCardView` ; `GET|PUT /admin/teachers/{id}/directory` (administration).
 * - `POST /teacher-requests` `{ teacherId, message }` → 201 `TeacherRequest` (409 : demande ouverte, débit, professeur non
 *   listé, élève suivi) ; `GET /teacher-requests?status=` → `{ requests }` ; `GET /teacher-requests/{id}` ;
 *   `POST …/{id}/accept|decline|cancel|withdraw` → `TeacherRequest`.
 * Les lectures tolèrent un champ absent (service antérieur) : les parseurs remplacent ce qui manque par null ou [].
 * Vague 2 des écoles (EVO-105, contrat 1.36.0) : `DirectoryTeacher.school` (nom, logo et couleur de l'école du professeur ;
 * `schoolName` gardé pour la compatibilité) ; raison `not_listed` quand le professeur s'est retiré de la recherche
 * (`directoryListed` de son profil). Choisir un professeur d'une école fait rejoindre cette école.
 */
import { isSchoolColor, type SchoolColor } from '../design/palette';
import type { CourseCreationMode, GradingDelayHours, LevelCode, StartLevel } from './v2';

export type DirectoryAvailability = 'open' | 'few';
/** École d'un professeur de l'annuaire : l'élève qui le choisit la rejoint, avec lui pour professeur principal. */
export interface DirectorySchool { id: string; name: string; logoUrl: string | null; color: SchoolColor }

/** Fiche d'annuaire d'un professeur : aucune adresse, aucun contact, aucun avis, aucun tarif. */
export interface DirectoryTeacher {
  id: string;
  displayName: string;
  photoUrl: string | null;
  bio: string;
  languages: string[];
  levels: LevelCode[];
  gradingDelayHours: GradingDelayHours | null;
  courseCreationMode: CourseCreationMode | null;
  /** `few` : deux places ou moins. */
  availability: DirectoryAvailability;
  /** Arrivée sur LinguaKlar (date ISO). */
  since: string | null;
  /** Compte de test (EVO-058, contrat 1.17.0) : servi aux comptes de test et à l'administration seulement. */
  testAccount: boolean;
  /** Élèves suivis aujourd'hui (EVO-073, contrat 1.25.0 ; absent d'une passerelle antérieure). */
  learners?: number;
  /** Moyenne au dixième des avis visibles de ses élèves, null sans avis (1.25.0). */
  average?: number | null;
  /** Nombre d'avis visibles (1.25.0). */
  reviewCount?: number;
  /** École du professeur (EVO-105, 1.36.0), null s'il n'en a pas. */
  school: DirectorySchool | null;
  /**
   * Certificat qui le qualifie (EVO-108 à EVO-111) : niveau certifié, source (certificat LinguaKlar ou externe vérifié) et
   * organisme ; null d'une passerelle antérieure (un professeur non certifié n'est plus dans l'annuaire).
   */
  certification: DirectoryCertification | null;
  /**
   * EVO-142 : titre de professeur pas encore acquis (pendant son délai de 30 jours) : « Professeur en attente de
   * certificat » à la place du badge « Certifié ». Faux d'une passerelle antérieure.
   */
  certificatePending?: boolean;
}
export interface DirectoryCertification { level: string; source: 'linguaklar' | 'external'; organizationLabel: string | null }

/** Raisons pour lesquelles une fiche n'est pas proposée aux élèves. */
export type DirectoryReason =
  | 'not_onboarded' | 'not_accepting' | 'short_bio' | 'full' | 'too_many_requests' | 'hidden' | 'inactive'
  | 'deletion_pending' | 'no_language' | 'not_listed' | 'not_certified';

/** `GET /me/directory-card` (professeur) et `GET|PUT /admin/teachers/{id}/directory` (administration). */
export interface DirectoryCardView {
  listed: boolean;
  reasons: DirectoryReason[];
  card: DirectoryTeacher;
  /** Masquage par l'administration (modération) ; null si la fiche n'est pas masquée. */
  hidden: { at: string; reason: string | null } | null;
}
/** Corps de `PUT /admin/teachers/{id}/directory` (`DirectoryVisibilityRequest` du contrat). */
export interface DirectoryHideRequest { hidden: boolean; reason?: string }

export type TeacherRequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired' | 'withdrawn';
export type DeclineReason = 'full' | 'levels' | 'availability' | 'other';

export interface RequestPerson { id: string; displayName: string; photoUrl: string | null }

/** Résumé de l'élève (lu chez Apprentissage) : tout ce que le professeur voit avant d'accepter, jamais la fiche élève. */
export interface RequestSummary {
  currentLevel: StartLevel | null;
  targetLevel: LevelCode | null;
  targetDate: string | null;
  /** Objectif « certificat » (EVO-021) : intitulé du certificat visé (`TargetCertificate.name`). */
  targetCertificate: string | null;
  weeklyMinutes: number | null;
}

export interface TeacherRequest {
  id: string;
  status: TeacherRequestStatus;
  languageId: string;
  /** Message facultatif de l'élève (500 caractères au plus) ; chaîne vide sans message. */
  message: string;
  learner: RequestPerson;
  teacher: RequestPerson;
  summary: RequestSummary | null;
  declineReason: DeclineReason | null;
  declineMessage: string | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}
export interface TeacherRequestList { requests: TeacherRequest[] }
/** Corps de `POST /teacher-requests`. */
export interface TeacherRequestCreate { teacherId: string; message: string }
/** Corps de `POST /teacher-requests/{id}/decline`. */
export interface TeacherRequestDecline { reason: DeclineReason; message?: string }

export const directoryLimits = { message: 500, declineMessage: 300, hideReason: 300, minBio: 80, responseDays: 7, reminderDays: 5 } as const;

export const declineReasonLabels: Record<DeclineReason, string> = {
  full: 'Je n’ai plus de place',
  levels: 'Je n’enseigne pas ce niveau',
  availability: 'Mes disponibilités ne conviennent pas',
  other: 'Autre raison',
};
/** Motif vu par l'élève, à la troisième personne. */
export const declineReasonForLearner: Record<DeclineReason, string> = {
  full: 'Ce professeur n’a plus de place pour le moment.',
  levels: 'Ce professeur n’enseigne pas votre niveau.',
  availability: 'Ses disponibilités ne correspondent pas à votre rythme.',
  other: 'Ce professeur ne peut pas vous accompagner pour le moment.',
};

export const requestStatusLabels: Record<TeacherRequestStatus, string> = {
  pending: 'En attente', accepted: 'Acceptée', declined: 'Refusée', cancelled: 'Annulée', expired: 'Expirée', withdrawn: 'Retirée',
};

export const directoryReasonLabels: Record<DirectoryReason, { title: string; hint: string }> = {
  not_onboarded: { title: 'Accueil à terminer', hint: 'Terminez le questionnaire d’accueil du professeur.' },
  not_accepting: { title: 'Vous avez indiqué avoir déjà vos élèves', hint: 'Choisissez « J’accueille de nouveaux élèves » ci-dessus.' },
  short_bio: { title: 'Ajoutez une présentation', hint: `Au moins ${directoryLimits.minBio} caractères, dans « Identité » : votre parcours, votre façon d’enseigner.` },
  full: { title: 'Capacité atteinte', hint: 'Augmentez le nombre d’élèves envisagé ci-dessus pour réapparaître.' },
  too_many_requests: { title: 'Trop de demandes en attente', hint: 'Répondez aux demandes de suivi reçues : la fiche revient ensuite.' },
  hidden: { title: 'Masquée par l’administration', hint: 'Écrivez à l’équipe LinguaKlar pour en savoir plus.' },
  inactive: { title: 'Compte désactivé', hint: 'Votre compte n’est pas actif pour le moment.' },
  deletion_pending: { title: 'Suppression du compte programmée', hint: 'Annulez la suppression pour réapparaître.' },
  no_language: { title: 'Aucune langue enseignée', hint: 'Choisissez au moins une langue ouverte ci-dessus.' },
  not_listed: { title: 'Retirée de la recherche des élèves', hint: 'Activez « Apparaître dans la recherche des élèves » ci-dessus pour réapparaître.' },
  not_certified: { title: 'Certificat de langue à faire vérifier', hint: 'Déposez un certificat de niveau B1 au moins dans « Certificats » : la fiche revient dès qu’il est vérifié.' },
};

const isString = (value: unknown): value is string => typeof value === 'string';
const stringOrNull = (value: unknown) => (isString(value) && value ? value : null);
const levelSet = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const startSet = new Set(['A0', ...levelSet]);
const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? value as Record<string, unknown> : {});

/** École de la fiche : `school`, sinon le seul nom (`schoolName`, service antérieur à 1.36.0). */
function parseDirectorySchool(data: Record<string, unknown>): DirectorySchool | null {
  const school = typeof data.school === 'object' && data.school !== null ? record(data.school) : null;
  if (school && isString(school.name) && school.name) {
    const logo = school.logoUrl;
    return {
      id: isString(school.id) ? school.id : '', name: school.name,
      logoUrl: isString(logo) && /^(https:|data:image\/|blob:)/.test(logo) ? logo : null,
      color: isSchoolColor(school.color) ? school.color : 'sapin',
    };
  }
  return isString(data.schoolName) && data.schoolName ? { id: '', name: data.schoolName, logoUrl: null, color: 'sapin' } : null;
}

export function parseDirectoryTeacher(value: unknown): DirectoryTeacher {
  const data = record(value);
  const delay = data.gradingDelayHours;
  return {
    id: isString(data.id) ? data.id : '',
    displayName: isString(data.displayName) ? data.displayName : '',
    photoUrl: stringOrNull(data.photoUrl),
    bio: isString(data.bio) ? data.bio : '',
    languages: Array.isArray(data.languages) ? data.languages.filter(isString) : [],
    levels: Array.isArray(data.levels) ? data.levels.filter((code): code is LevelCode => isString(code) && levelSet.has(code)) : [],
    gradingDelayHours: delay === 24 || delay === 48 || delay === 72 || delay === 168 ? delay : null,
    courseCreationMode: data.courseCreationMode === 'self' || data.courseCreationMode === 'linguacap' ? data.courseCreationMode : null,
    availability: data.availability === 'few' ? 'few' : 'open',
    since: stringOrNull(data.since),
    testAccount: data.testAccount === true,
    // Annuaire enrichi (EVO-073, 1.25.0) : absents d'une passerelle antérieure, la fiche s'en passe.
    ...(typeof data.learners === 'number' ? {
      learners: data.learners,
      average: typeof data.average === 'number' ? data.average : null,
      reviewCount: typeof data.reviewCount === 'number' ? data.reviewCount : 0,
    } : {}),
    school: parseDirectorySchool(data),
    certification: parseCertification(data),
    certificatePending: data.certificatePending === true,
  };
}

/** Certificat de la fiche : `certification` `{ level, source, organizationLabel }`, ou à défaut `teaching` du profil. */
function parseCertification(data: Record<string, unknown>): DirectoryCertification | null {
  const raw = typeof data.certification === 'object' && data.certification !== null ? record(data.certification)
    : typeof data.teaching === 'object' && data.teaching !== null ? record(data.teaching) : null;
  if (!raw || !isString(raw.level) || !['B1', 'B2', 'C1', 'C2'].includes(raw.level)) return null;
  return {
    level: raw.level, source: raw.source === 'linguaklar' ? 'linguaklar' : 'external',
    organizationLabel: stringOrNull(raw.organizationLabel),
  };
}
/** « Certifié B2 · Goethe-Institut », « Certifié B1 · LinguaKlar ». */
export function certificationLabel(certification: DirectoryCertification) {
  const source = certification.source === 'linguaklar' ? 'LinguaKlar' : certification.organizationLabel;
  return `Certifié ${certification.level}${source ? ` · ${source}` : ''}`;
}

const personOf = (value: unknown): RequestPerson => {
  const data = record(value);
  return { id: isString(data.id) ? data.id : '', displayName: isString(data.displayName) ? data.displayName : '', photoUrl: stringOrNull(data.photoUrl) };
};
const statuses = new Set<string>(['pending', 'accepted', 'declined', 'cancelled', 'expired', 'withdrawn']);
const reasons = new Set<string>(['full', 'levels', 'availability', 'other']);

/** Certificat visé (`TargetCertificate` du contrat 1.16.0 : `{ name, issuer, format, levelCode }`) : son intitulé. */
function certificateName(value: unknown): string | null {
  if (isString(value)) return value || null;
  const name = record(value).name;
  return isString(name) && name ? name : null;
}

export function parseTeacherRequest(value: unknown): TeacherRequest {
  const data = record(value);
  const summary = typeof data.summary === 'object' && data.summary !== null ? record(data.summary) : null;
  return {
    id: isString(data.id) ? data.id : '',
    status: isString(data.status) && statuses.has(data.status) ? data.status as TeacherRequestStatus : 'pending',
    languageId: isString(data.languageId) ? data.languageId : '',
    message: isString(data.message) ? data.message : '',
    learner: personOf(data.learner),
    teacher: personOf(data.teacher),
    summary: summary ? {
      currentLevel: isString(summary.currentLevel) && startSet.has(summary.currentLevel) ? summary.currentLevel as StartLevel : null,
      targetLevel: isString(summary.targetLevel) && levelSet.has(summary.targetLevel) ? summary.targetLevel as LevelCode : null,
      targetDate: stringOrNull(summary.targetDate),
      targetCertificate: certificateName(summary.targetCertificate),
      weeklyMinutes: typeof summary.weeklyMinutes === 'number' ? summary.weeklyMinutes : null,
    } : null,
    declineReason: isString(data.declineReason) && reasons.has(data.declineReason) ? data.declineReason as DeclineReason : null,
    declineMessage: stringOrNull(data.declineMessage),
    createdAt: isString(data.createdAt) ? data.createdAt : new Date().toISOString(),
    expiresAt: isString(data.expiresAt) ? data.expiresAt : new Date().toISOString(),
    decidedAt: stringOrNull(data.decidedAt),
  };
}

export function parseRequestList(value: unknown): TeacherRequest[] {
  const list = record(value).requests;
  return Array.isArray(list) ? list.map(parseTeacherRequest).filter((request) => request.id) : [];
}

const directoryReasons = new Set<string>(Object.keys(directoryReasonLabels));
export function parseDirectoryCard(value: unknown): DirectoryCardView {
  const data = record(value);
  const hidden = typeof data.hidden === 'object' && data.hidden !== null ? record(data.hidden) : null;
  return {
    listed: data.listed === true,
    reasons: Array.isArray(data.reasons) ? data.reasons.filter((reason): reason is DirectoryReason => isString(reason) && directoryReasons.has(reason)) : [],
    card: parseDirectoryTeacher(data.card),
    hidden: hidden && isString(hidden.at) ? { at: hidden.at, reason: stringOrNull(hidden.reason) } : null,
  };
}

const DAY = 86_400_000;
/** Jours restants avant l'expiration d'une demande (0 le dernier jour). */
export function daysLeft(request: Pick<TeacherRequest, 'expiresAt'>, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(request.expiresAt) - now) / DAY));
}
/** Demande en attente depuis cinq jours ou plus : rappel au professeur (compteur en rouge). */
export function isOverdue(request: Pick<TeacherRequest, 'status' | 'createdAt'>, now = Date.now()) {
  return request.status === 'pending' && now - Date.parse(request.createdAt) >= directoryLimits.reminderDays * DAY;
}

const monthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
/** « Sur LinguaKlar depuis novembre 2026 ». */
export function sinceLabel(since: string | null) {
  if (!since || Number.isNaN(Date.parse(since))) return null;
  return `Sur LinguaKlar depuis ${monthYear.format(new Date(since))}`;
}
export const courseModeLabels: Record<CourseCreationMode, string> = {
  self: 'Prépare vos cours sur mesure',
  linguacap: 'S’appuie sur les cours LinguaKlar',
};
export const availabilityLabels: Record<DirectoryAvailability, string> = { open: 'Disponible', few: 'Peu de places' };
