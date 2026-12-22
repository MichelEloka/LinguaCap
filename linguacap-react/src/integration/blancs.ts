/*
 * Contrat JSON des examens blancs (EVO-018, EVO-020, contrat 1.16.0, plan vague 4 §2 à §4) : sujets complets passés en
 * conditions d'examen (chronomètre strict tenu par le serveur, épreuves enchaînées, corrigé à la fin), au format propre à
 * chaque certificat (ordre et durée des épreuves, compétences notées, oral en binôme ou en groupe simulé, préparation,
 * règle de réussite), et les modèles P2 de l'espace exercices passés d'une traite. Mêmes conventions que practice.ts :
 * records Java sérialisés tels quels, `null` explicite ; erreurs `{ code, message }` (INVALID_INPUT 400, FORBIDDEN 403,
 * NOT_FOUND 404, CONFLICT 409).
 *
 * Routes (Évaluations) : GET /assessments/mock-exams?level=[&learnerId=], POST /assessments/mock-exams, GET …/{id},
 * PUT …/{id}/answers, POST …/{id}/sections/{section}/start|submit, POST …/{id}/recordings et …/recordings/{id}/finalize,
 * POST …/{id}/abandon|grading|self-assessment ; GET et PUT /assessments/grading-settings/{learnerId} (décision Q8).
 *
 * Ce module ne contient que des types et de petites aides (libellés, phrases du format, adresses) : aucun appel réseau.
 * Décision Q6 : nom exact de l'examen (« Format de type telc Deutsch B1 »), « Sujet original LinguaKarl » et
 * non-affiliation sur chaque écran d'un sujet ; aucun logo, aucune couleur ni typographie d'un organisme.
 */
import type { CertificationSection } from './practice';
import { practiceLevelHref } from './practice';
import type { QuestionReview } from './v4';
import type { LevelCertificate } from './languages';

// ---------------------------------------------------------------------------------------------------------------------
// Format d'un sujet (catalogue.exam_variants.format)
// ---------------------------------------------------------------------------------------------------------------------

/** Famille d'un format : `goethe`, `telc`, `osd`, `testdaf` (reporté) ou `linguacap` (modèles P2). */
export type MockFamily = string;
/**
 * Règle de réussite : `sections` (chaque épreuve au seuil), `global` (total au seuil), `blocks` (écrit et oral, chacun au
 * seuil), `bands` (une bande par épreuve, sans réussite ni échec : estimation LinguaKarl).
 */
export type MockRule = 'sections' | 'global' | 'blocks' | 'bands';
/** Oral : en groupe (partenaires simulés), en binôme simulé (répliques du partenaire en sons de synthèse) ou seul. */
export type OralMode = 'group' | 'pair' | 'solo';
/** Compétence notée d'une épreuve chronométrée (Leseverstehen, Sprachbausteine…) ; chaque partie porte `skill`. */
export interface MockSkill { id: string; label: string; section: CertificationSection }
/** Borne de la règle `bands` (TestDaF, estimation LinguaKarl) : à partir de `from` %. */
export interface MockBand { from: number; label: string }
/** Bloc de la règle `blocks` : épreuves réunies et seuil. */
export interface MockBlock { id: string; label: string; sections: CertificationSection[]; passPercent: number }
export interface MockFormat {
  family: MockFamily;
  /** « telc-b1 », « goethe-a1 », « linguacap-b1 ». */
  id: string;
  /** Nom exact : « Format de type telc Deutsch B1 ». */
  label: string;
  /** Familles des certificats auxquels le sujet prépare (EVO-019, `LevelCertificate.format`). */
  prepares: MockFamily[];
  /** Ordre des épreuves chronométrées (Hören avant Lesen chez telc A1, par exemple). */
  order: CertificationSection[];
  skills: MockSkill[];
  /**
   * `passPercent` : seuil de la règle `global` (et seuil commun indicatif des autres règles) ; `bands` : bornes de la règle
   * `bands` (pourcentage minimal et libellé « proche de TDN 4 »), dans l'ordre croissant.
   */
  scoring: { rule: MockRule; passPercent?: number; blocks?: MockBlock[]; bands?: MockBand[] };
  oral: { mode: OralMode; preparationMinutes: number };
  /** « Sujet original LinguaKarl au format de type telc Deutsch B1. LinguaKarl n’est affilié à aucun organisme certificateur. » */
  mention: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// GET /assessments/mock-exams?level=[&learnerId=]
// ---------------------------------------------------------------------------------------------------------------------

/** Sujet de la banque `mock` (`b1-m3`) ou modèle P2 passé en conditions d'examen (`b1-c1`). */
export type MockSource = 'mock' | 'model';
/** Épreuve d'un sujet : durée (préparation de l'oral comprise), points, seuil, nombre de parties. */
export interface MockSubjectSection {
  section: CertificationSection; label: string; minutes: number; maxPoints: number; passPercent: number;
  preparationMinutes?: number; parts?: number;
}
export interface MockSubject {
  source: MockSource;
  versionId: string;
  /** Numéro du sujet (`mock`) ; null pour un modèle. */
  number: number | null;
  /** Numéro du modèle P2 (`model`) ; null pour un sujet. */
  model: number | null;
  /** `b1-m3`, `b1-c1` : segment d'adresse de la présentation. */
  key: string;
  title: string;
  format: MockFormat;
  totalMinutes: number;
  /** Minutes des épreuves écrites (sans Sprechen). */
  writtenMinutes?: number;
  sections: MockSubjectSection[];
  /** Modèle P2 : parties déjà faites dans l'espace exercices (« Déjà travaillé en partie ») ; 0 pour un sujet. */
  partsSeen: number;
  /** Tentatives de l'élève sur ce sujet, de la plus récente à la plus ancienne. */
  attempts: MockAttemptSummary[];
}
export interface MockFormatGroup { family: MockFamily; label: string; subjects: MockSubject[] }
export interface MockExamList {
  levelCode: string;
  /** Formats présents au niveau, modèles LinguaKarl en dernier (`family: "linguacap"`). */
  formats: MockFormatGroup[];
  /** Tentative ouverte de l'élève (une seule à la fois, tous niveaux confondus). */
  open: MockAttemptSummary | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Tentative (assessment.mock_attempts)
// ---------------------------------------------------------------------------------------------------------------------

export type MockStatus = 'in_progress' | 'submitted' | 'graded' | 'abandoned';
export type MockSectionStatus = 'locked' | 'ready' | 'running' | 'done';
/**
 * Chronomètre d'une épreuve, tenu par le serveur (forme des épreuves du passage) : `startBy` limite le départ d'une épreuve
 * prête (épreuve écrite enchaînée : fin de la pause de 10 minutes, après quoi elle commence seule ; Sprechen : 24 heures) ;
 * `preparationMinutes` (0 à 20) est compté dans `minutes`, au début de l'épreuve.
 */
export interface MockSectionState {
  section: CertificationSection; label?: string; minutes: number; status: MockSectionStatus;
  startedAt: string | null; deadline: string | null; submittedAt: string | null; startBy: string | null;
  extraMinutes: number; maxPoints?: number | null; passPercent?: number | null; preparationMinutes: number;
}
export interface MockOption { id: string; label: string }
export interface MockQuestion { id: string; prompt: string; options: MockOption[]; /** EVO-128 : énoncé en allemand. */ promptDe?: string | null }
export interface MockPlacement {
  assetId: string; assetVersion: number; usage: 'illustration' | 'audio'; alt: string | null; caption: string | null; decorative: boolean;
  questionId: string | null; optionId: string | null;
}
/** Partie d'un sujet (forme des parties du passage) ; `skill` : compétence notée ; `sharedOptions` : banque de mots. */
export interface MockPart {
  id: string; section: CertificationSection; teil: number; skill?: string; competence: string; mode: 'closed' | 'written' | 'oral';
  title: string; instructions: string; maxPoints: number; questions: MockQuestion[];
  /** EVO-128 : paragraphes de tête de la consigne en allemand (absents sans version allemande). */
  instructionsDe?: string | null;
  criteria: { id: string; label: string; maxPoints: number }[]; placements: MockPlacement[];
  /** Sprachbausteine : liste commune (15 mots au plus) ; les questions de la partie y choisissent leur réponse. */
  sharedOptions?: MockOption[];
  /** Écoutes permises de chaque son (Hören, répliques du partenaire). */
  maxPlays?: number;
}
export interface MockSectionDef {
  section: CertificationSection; label: string; minutes: number; maxPoints: number; passPercent: number; strategies: string;
  preparationMinutes?: number;
}
/** Sujet figé dans la tentative : pendant l'épreuve, seules ses parties ; jamais de corrigé avant la fin. */
export interface MockDefinition {
  title: string; description: string; levelCode: string; sections: MockSectionDef[]; parts: MockPart[];
}
/** Résultat d'une épreuve ; `passed` null tant que ses productions attendent leur correction (`pending`). */
export interface MockSectionResult {
  section: CertificationSection; points: number; max: number; percent: number; passed: boolean | null; pending?: boolean;
  parts?: { id: string; title: string; teil: number | null; points: number; max: number }[];
}
export interface MockBlockResult {
  id: string; label: string; sections?: CertificationSection[]; points: number; max: number; percent: number;
  passPercent?: number; passed: boolean | null; pending?: boolean;
}
/** Bande TestDaF (estimation LinguaKarl, jamais présentée comme une note officielle). */
export interface MockBandResult { section: CertificationSection; label: string }
export interface MockSkillResult { id: string; label: string; points: number; max: number }
/**
 * Résultat selon la règle du format : dès la remise pour les parties fermées, complet après la correction des productions
 * (ou l'auto-évaluation). `passed` vaut null tant qu'une production attend sa correction, et pour la règle `bands`.
 */
export interface MockResult {
  rule: MockRule; passed: boolean | null; percent: number;
  sections: MockSectionResult[]; blocks?: MockBlockResult[]; bands?: MockBandResult[]; skills: MockSkillResult[];
}
/** Corrigé des parties fermées remises (`partId` → questions dans l'ordre), servi après la fin de la tentative. */
export type MockReview = Record<string, QuestionReview[]>;
export type MockGraderRole = 'teacher' | 'reviewer' | 'admin' | 'self';
/** Notes des productions : grille de la partie (critère → points) et commentaire ; `self` : estimation personnelle. */
export interface MockGrading {
  parts: Record<string, { points: Record<string, number>; comment: string }>;
  feedback: string | null;
  graderRole: MockGraderRole;
}
export interface MockRecording { partId: string; productionId: string; mimeType: string; url: string | null }
export interface MockExam {
  id: string;
  learnerId: string;
  levelCode: string;
  source: MockSource;
  subjectKey: string;
  title: string;
  format: MockFormat;
  status: MockStatus;
  /** Épreuves dans l'ordre du format. */
  sections: MockSectionState[];
  definition: MockDefinition;
  answers: Record<string, Record<string, string>>;
  texts: Record<string, string>;
  recordings: MockRecording[];
  /** Adresses signées des supports (`assetId@version` → adresse). */
  media: Record<string, string>;
  result: MockResult | null;
  review: MockReview | null;
  grading: MockGrading | null;
  /** Productions notées par l'élève lui-même (« estimation personnelle »). */
  selfAssessed: boolean;
  /** Référent, correcteur désigné ou administration, tentative remise et productions à noter. */
  canGrade: boolean;
  /** Élève sans correcteur, ou réglage d'auto-évaluation actif, productions remises et pas encore notées. */
  canSelfAssess: boolean;
  /** Personne qui corrigera les productions (null : auto-évaluation). */
  grader: 'teacher' | 'reviewer' | null;
  expiresAt: string;
  startedAt: string;
  submittedAt: string | null;
  gradedAt: string | null;
  /** Nouvel essai du même sujet possible à partir de cette date (12 heures après la remise). */
  retryAfter: string | null;
}
export interface MockAttemptSummary {
  id: string; levelCode: string; source: MockSource; subjectKey: string; title: string; family: MockFamily; status: MockStatus;
  startedAt: string; submittedAt: string | null; gradedAt: string | null; expiresAt: string; selfAssessed: boolean;
  retryAfter: string | null; result: MockResult | null;
}
/** POST /assessments/mock-exams. `number` : numéro du sujet, ou du modèle pour `source: "model"`. */
export interface MockExamRequest { levelCode: string; source: MockSource; number: number }
/** POST …/{id}/self-assessment. */
export interface MockSelfAssessmentRequest { parts: { partId: string; criteria: Record<string, number> }[] }

// ---------------------------------------------------------------------------------------------------------------------
// GET et PUT /assessments/grading-settings/{learnerId} (décision Q8)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * « Productions d'entraînement en auto-évaluation » : posé par le référent (élève autonome : son correcteur désigné) ou
 * l'administration ; les productions des examens blancs et de l'espace exercices n'entrent plus dans la file.
 */
export interface GradingSettings {
  learnerId: string; selfAssessPractice: boolean; setByRole: 'teacher' | 'reviewer' | 'admin' | null; setAt: string | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Libellés et phrases
// ---------------------------------------------------------------------------------------------------------------------

export const MOCK_NAME = 'Examen blanc';
/** Règles du passage d'un examen blanc (décision Q8). */
export const mockLimits = { breakMinutes: 10, speakingWindowHours: 24, expiresHours: 48, retryHours: 12 } as const;
export const familyLabels: Record<string, string> = { goethe: 'Goethe', telc: 'telc', osd: 'ÖSD', testdaf: 'TestDaF', linguacap: 'LinguaKarl' };
export const familyLabel = (family: string) => familyLabels[family] ?? family;
export const oralModeLabels: Record<OralMode, string> = { group: 'en groupe simulé', pair: 'en binôme simulé', solo: 'seul' };
export const statusLabels: Record<MockStatus, string> = {
  in_progress: 'En cours', submitted: 'Productions en attente', graded: 'Terminé', abandoned: 'Abandonné',
};
const DISCLAIMER = 'LinguaKarl n’est affilié à aucun organisme certificateur.';

/** Mention à chaque écran d'un sujet (décision Q6) : celle du format, sinon reconstruite d'après son nom. */
export function formatMention(format: Pick<MockFormat, 'family' | 'label' | 'mention'>) {
  if (format.mention?.trim()) return format.mention.trim();
  if (format.family === 'linguacap') return `Sujet original LinguaKarl (modèle d’entraînement, format de type Goethe-Zertifikat, telc, ÖSD). ${DISCLAIMER}`;
  const label = format.label.replace(/^Format de type/i, 'format de type');
  return `Sujet original LinguaKarl au ${label}. ${DISCLAIMER}`;
}

/** Libellé court du format sur une puce : « telc B1 », « Goethe A1 », « Modèle LinguaKarl ». */
export function formatChip(format: Pick<MockFormat, 'family' | 'label'>, levelCode: string) {
  if (format.family === 'linguacap') return 'Modèle LinguaKarl';
  return `${familyLabel(format.family)} ${levelCode.toUpperCase()}`;
}

/** Bloc d'une règle : « à l’écrit », « à l’oral », sinon « en <libellé> ». */
function blockPlace(block: Pick<MockBlock, 'id' | 'label'>) {
  if (block.id === 'written' || /écrit/i.test(block.label)) return 'à l’écrit';
  if (block.id === 'oral' || /oral/i.test(block.label)) return 'à l’oral';
  return `en ${block.label.charAt(0).toLowerCase()}${block.label.slice(1)}`;
}

/** Règle de réussite en une phrase : « 60 % à l’écrit et 60 % à l’oral », « 60 % dans chaque épreuve »… */
export function ruleSentence(format: Pick<MockFormat, 'scoring'>, sections: readonly { passPercent: number }[] = []) {
  const { rule, blocks = [], passPercent } = format.scoring;
  if (rule === 'blocks' && blocks.length) {
    const parts = blocks.map((block) => `${block.passPercent} % ${blockPlace(block)}`);
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}` : parts[0];
  }
  if (rule === 'global') return `${passPercent ?? sections[0]?.passPercent ?? 60} % du total des points`;
  if (rule === 'bands') return 'Une bande par épreuve (estimation LinguaKarl)';
  const values = [...new Set(sections.map((section) => section.passPercent))];
  return values.length === 1 ? `${values[0]} % dans chaque épreuve` : 'Le seuil de chaque épreuve';
}
/** Règle courte (faits d'un sujet) : « 60 % écrit et oral », « 60 % par épreuve », « 60 % au total ». */
export function ruleShort(format: Pick<MockFormat, 'scoring'>, sections: readonly { passPercent: number }[] = []) {
  const { rule, blocks = [], passPercent } = format.scoring;
  if (rule === 'blocks' && blocks.length) {
    const values = [...new Set(blocks.map((block) => block.passPercent))];
    return values.length === 1 ? `${values[0]} % écrit et oral` : blocks.map((block) => `${block.label} ${block.passPercent} %`).join(' · ');
  }
  if (rule === 'global') return `${passPercent ?? sections[0]?.passPercent ?? 60} % au total`;
  if (rule === 'bands') return 'Bandes indicatives';
  return `${sections[0]?.passPercent ?? passPercent ?? 60} % par épreuve`;
}

/** Certificats du niveau préparés par ce format (EVO-019 filtré par `prepares` ; tous si aucun n'est relié). */
export function preparedCertificates(certificates: readonly LevelCertificate[], format: Pick<MockFormat, 'family' | 'prepares'>) {
  const families = new Set([...(format.prepares ?? []), ...(format.family === 'linguacap' ? [] : [format.family])]);
  const linked = certificates.filter((certificate) => certificate.format && families.has(certificate.format));
  if (linked.length) return linked;
  return format.family === 'linguacap' || certificates.every((certificate) => !certificate.format) ? [...certificates] : [];
}

/** Dernière tentative terminée d'un sujet (résultat à afficher sur sa carte). */
export const lastFinished = (subject: Pick<MockSubject, 'attempts'>) =>
  subject.attempts.find((attempt) => attempt.status === 'graded' || attempt.status === 'submitted') ?? null;
/** Numéro à envoyer à l'ouverture : celui du sujet, ou du modèle. */
export const subjectNumber = (subject: Pick<MockSubject, 'source' | 'number' | 'model'>) =>
  (subject.source === 'model' ? subject.model ?? subject.number : subject.number ?? subject.model) ?? 0;
/** Clé d'un sujet : `b1-m3` (banque des examens blancs) ou `b1-c1` (modèle P2). */
export const MOCK_KEY = /^[abc][12]-(m[0-9]{1,2}|c[1-9])$/;
export const isMockKey = (value: string | null | undefined): value is string => typeof value === 'string' && MOCK_KEY.test(value);

// ---------------------------------------------------------------------------------------------------------------------
// Adresses
// ---------------------------------------------------------------------------------------------------------------------

/** Présentation d'un sujet (et sa tentative ouverte) : /espace/exercices/b1/blancs/b1-m3. */
export const mockSubjectHref = (level: string, key: string) => `${practiceLevelHref(level)}/blancs/${encodeURIComponent(key)}`;
/** Résultat d'une tentative passée (l'identifiant de tentative n'est pas une donnée personnelle). */
export const mockAttemptHref = (level: string, key: string, attemptId: string) => `${mockSubjectHref(level, key)}?tentative=${encodeURIComponent(attemptId)}`;
/** Bloc « Examens blancs » de l'accueil du niveau. */
export const mockBlockHref = (level: string) => `${practiceLevelHref(level)}#examens-blancs`;
/** Bloc « Examens blancs » filtré sur une famille (recommandation « objectif certificat ») : ?format=telc#examens-blancs. */
export const mockFamilyHref = (level: string, family: string) => `${practiceLevelHref(level)}?format=${encodeURIComponent(family)}#examens-blancs`;
