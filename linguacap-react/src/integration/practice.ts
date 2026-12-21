/*
 * Contrat JSON de l'espace exercices (EVO-045, contrat 1.14.0, plan P2 §7) : banques d'entraînement par niveau et par type
 * (versions de parcours de genre `practice`), modèles d'épreuves au format des certifications (genre `certification`),
 * progression par type, recommandations et séries proposées par le professeur. Mêmes conventions que v2.ts, v4.ts et
 * cine.ts : records Java sérialisés tels quels, `null` explicite, aucun champ omis ; erreurs `{ code, message }`
 * (INVALID_INPUT 400, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409).
 *
 * Lecture d'une série, remise, répétition et production : routes existantes (`/learning/library/{versionId}/activities/
 * {activityId}`, `/assessments/exercises`, `/assessments/speech`, `/assessments/missions`). Le corrigé d'une série est celui
 * des exercices ; celui de l'entraînement au bilan est décrit plus bas (`PracticeExamReview`, décision du 25 novembre).
 *
 * Ce module ne contient que des types et de petites aides (libellés, regroupements, adresses de l'espace) : aucun appel réseau.
 */
import type { LevelCode } from './v2';
import type { ChoiceReview, MissionStatus } from './v4';

// ---------------------------------------------------------------------------------------------------------------------
// Types d'exercices, compétences et épreuves
// ---------------------------------------------------------------------------------------------------------------------

/** Type d'une banque d'entraînement (`modules.practice.skill`) ; sert aussi de segment d'adresse (`/espace/exercices/b1/grammaire`). */
export type PracticeSkill = 'vocabulaire' | 'grammaire' | 'lecture' | 'ecoute' | 'prononciation' | 'ecrit' | 'oral';
/** Regroupement des types sur l'accueil de l'espace : Comprendre, Connaître la langue, S'exprimer. */
export type PracticeGroup = 'comprendre' | 'langue' | 'exprimer';
/** Épreuve d'un modèle de certification. */
export type CertificationSection = 'lesen' | 'hoeren' | 'schreiben' | 'sprechen';
/** Genre d'une version de parcours (`catalogue.track_versions.kind`). */
export type TrackKind = 'course' | 'practice' | 'certification';
/**
 * Origine d'une recommandation, par ordre de priorité. `certificate` (vague 4, EVO-021) : élève qui vise un certificat, en tête
 * de son dernier niveau ; `activityId` vaut `mock:<famille>` et renvoie au bloc des examens blancs de cette famille.
 */
export type PracticeReason = 'review' | 'weak' | 'theme' | 'teacher' | 'start' | 'certificate';
export type PracticeRecommenderRole = 'teacher' | 'reviewer' | 'admin';

export const practiceSkills: readonly PracticeSkill[] = ['lecture', 'ecoute', 'vocabulaire', 'grammaire', 'prononciation', 'ecrit', 'oral'];
export const certificationSections: readonly CertificationSection[] = ['lesen', 'hoeren', 'schreiben', 'sprechen'];
export const trackKinds: readonly TrackKind[] = ['course', 'practice', 'certification'];

export const practiceSkillLabels: Record<PracticeSkill, string> = {
  vocabulaire: 'Vocabulaire', grammaire: 'Grammaire', lecture: 'Compréhension écrite', ecoute: 'Compréhension orale',
  prononciation: 'Prononciation', ecrit: 'Production écrite', oral: 'Production orale',
};
/** Ce que fait travailler chaque type (une ligne sous le titre de la carte). */
export const practiceSkillHints: Record<PracticeSkill, string> = {
  vocabulaire: 'Mots du quotidien, associations, phrases à compléter',
  grammaire: 'Une notion par série : compléter, ordonner, transformer',
  lecture: 'Annonces, messages, articles : repérer et comprendre',
  ecoute: 'Annonces, dialogues, messages vocaux et dictées',
  prononciation: 'Répéter des phrases modèles, sons et accent',
  ecrit: 'Messages, courriels, contributions corrigés sur grille',
  oral: 'Se présenter, raconter, argumenter, corrigé sur grille',
};
export const practiceGroupOf: Record<PracticeSkill, PracticeGroup> = {
  lecture: 'comprendre', ecoute: 'comprendre', vocabulaire: 'langue', grammaire: 'langue',
  prononciation: 'exprimer', ecrit: 'exprimer', oral: 'exprimer',
};
export const practiceGroups: readonly { id: PracticeGroup; label: string; hint: string }[] = [
  { id: 'comprendre', label: 'Comprendre', hint: 'Lire et écouter de vrais documents' },
  { id: 'langue', label: 'Connaître la langue', hint: 'Les mots et les règles, série par série' },
  { id: 'exprimer', label: 'S’exprimer', hint: 'Prononcer, écrire et parler' },
];
/** Productions corrigées sur grille (remises comme des missions). */
export const productionSkills: readonly PracticeSkill[] = ['ecrit', 'oral'];
export const isPracticeSkill = (value: string | undefined | null): value is PracticeSkill => practiceSkills.includes(value as PracticeSkill);

export const sectionLabels: Record<CertificationSection, { de: string; fr: string }> = {
  lesen: { de: 'Lesen', fr: 'Compréhension écrite' },
  hoeren: { de: 'Hören', fr: 'Compréhension orale' },
  schreiben: { de: 'Schreiben', fr: 'Production écrite' },
  sprechen: { de: 'Sprechen', fr: 'Production orale' },
};
export const trackKindLabels: Record<TrackKind, string> = { course: 'Cours', practice: 'Entraînement', certification: 'Certification' };
export const reasonLabels: Record<PracticeReason, string> = {
  review: 'À revoir', weak: 'Point à renforcer', theme: 'Avec votre séance', teacher: 'Proposée par votre professeur', start: 'À découvrir',
  certificate: 'Votre objectif certificat',
};
/** Famille visée par une recommandation `certificate` (`mock:telc` → `telc`) ; null pour une autre recommandation. */
export const mockRecommendationFamily = (activityId: string) => /^mock:([a-z]{2,20})$/.exec(activityId)?.[1] ?? null;
export const recommenderRoleLabels: Record<PracticeRecommenderRole, string> = { teacher: 'votre professeur', reviewer: 'votre correcteur', admin: 'l’équipe LinguaKarl' };
export const difficultyLabels: Record<number, string> = { 1: 'Découverte', 2: 'Consolidation', 3: 'Défi' };

/** Mention générique des certifications (décision Q18) : jamais de logo ni de nom en titre. */
export const certificationMention = 'Préparer une certification (format de type Goethe-Zertifikat, telc, ÖSD)';
export const certificationDisclaimer = 'LinguaKarl n’est affilié à aucun organisme certificateur.';
/** Seuil indicatif par épreuve (Q19). */
export const DEFAULT_PASS_PERCENT = 60;
/** Une série passe « à revoir » sous ce score (plan §7.3). */
export const REVIEW_BELOW_PERCENT = 60;

// ---------------------------------------------------------------------------------------------------------------------
// GET /learning/practice?level=&learnerId= (Apprentissage)
// ---------------------------------------------------------------------------------------------------------------------

/** Niveau publié ayant au moins une banque (entraînement ou certification). */
export interface PracticeLevel {
  levelCode: LevelCode;
  levelTitle: string;
  /** Niveau en cours du parcours de l'élève. */
  current: boolean;
  practiceVersionId: string | null;
  certificationVersionId: string | null;
}

export interface PracticeLastResult { correct: number; total: number; submittedAt: string }
/** Dernière production remise (missions) ; `score` et `maxScore` après le retour sur grille. */
export interface PracticeMissionState { status: MissionStatus; score: number | null; maxScore: number | null }

/** Série d'un type : exercice corrigé automatiquement (6 à 12 questions) ou production (`mission`). */
export interface PracticeSeries {
  activityId: string;
  title: string;
  kind: 'exercise' | 'mission' | 'lesson';
  estimatedMinutes: number;
  questionCount: number;
  /** `thema:<slug>`, `gram:<slug>` (1 à 6). */
  tags: string[];
  /** 1 découverte, 2 consolidation, 3 défi. */
  difficulty: number;
  lastResult: PracticeLastResult | null;
  /** Sous 60 % ou avec des questions à revoir. */
  toReview: boolean;
  mission: PracticeMissionState | null;
  /** Proposée par le professeur (proposition en cours). */
  proposed: boolean;
}

/** Type d'exercices d'un niveau (un module de la banque). */
export interface PracticeSkillView {
  skill: PracticeSkill;
  group: string;
  label: string;
  moduleId: string;
  seriesCount: number;
  done: number;
  toReview: number;
  /** Moyenne des derniers résultats des séries faites ; null avant la première série. */
  averagePercent: number | null;
  series: PracticeSeries[];
}

/** Partie (Teil) d'une épreuve : une activité de la version de certification. */
export interface CertificationPart {
  activityId: string;
  teil: number;
  title: string;
  kind: 'exercise' | 'mission' | 'lesson';
  minutes: number;
  maxPoints: number;
  lastResult: PracticeLastResult | null;
  mission: PracticeMissionState | null;
}
export interface CertificationSectionView {
  section: CertificationSection;
  label: string;
  minutes: number;
  maxPoints: number;
  passPercent: number;
  /** Conseils de l'épreuve (lire les questions d'abord, gérer le temps…), texte balisé comme une consigne. */
  strategies: string;
  parts: CertificationPart[];
  /** Résultat de l'épreuve dès que toutes ses parties sont faites (écrit et oral : après le retour) ; null sinon. */
  points: number | null;
  percent: number | null;
  passed: boolean | null;
}
export interface CertificationModel {
  moduleId: string;
  title: string;
  model: number;
  passPercent: number;
  totalMinutes: number;
  sections: CertificationSectionView[];
}

export interface PracticeRecommendationItem {
  reason: PracticeReason;
  skill: PracticeSkill | 'certification' | null;
  activityId: string;
  title: string;
  /** Explication donnée à l'élève (« Votre moyenne en grammaire est de 58 % sur 3 séries »). */
  text: string;
}

export interface PracticeOverview {
  /** Null sans langue en cours (aucune inscription ni parcours). */
  languageId: string | null;
  levels: PracticeLevel[];
  /** Niveau affiché (paramètre `level`, sinon le niveau en cours, sinon le premier) ; null sans banque publiée. */
  level: LevelCode | null;
  skills: PracticeSkillView[];
  certification: { models: CertificationModel[] } | null;
  /** Trois au plus, dans l'ordre de priorité. */
  recommendations: PracticeRecommendationItem[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Séries proposées par le professeur (comme les séquences du Ciné-club)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * `learning.practice_recommendations` : une seule ouverte par série ; `note` vaut '' sans mot du professeur. `activityId` :
 * série, partie d'un modèle, ou clé d'un sujet d'examen blanc (`b1-m3`, `b1-c1`, vague 4 : recommandation « teacher » au
 * titre du sujet, qui mène à sa présentation ; voir `isMockKey` de blancs.ts).
 */
export interface PracticeRecommendation {
  id: string;
  learnerId: string;
  levelCode: LevelCode;
  activityId: string;
  recommendedBy: string;
  recommendedByRole: PracticeRecommenderRole;
  note: string;
  createdAt: string;
  dismissedAt: string | null;
}
/** POST /learning/practice-recommendations (référent, correcteur désigné, administration ; 403 pour un tiers). */
export interface NewPracticeRecommendation { learnerId: string; levelCode: LevelCode; activityId: string; note: string }
export const practiceLimits = { noteChars: 300, minQuestions: 6, maxQuestions: 12 } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Document de version (éditeur du catalogue) : genre et métadonnées d'entraînement
// ---------------------------------------------------------------------------------------------------------------------

/** Épreuve d'un modèle (`modules[].practice.sections[]`) : durée, barème et seuil indicatifs, conseils. */
export interface PracticeSectionMeta {
  section: CertificationSection; label?: string; minutes: number; maxPoints?: number; passPercent?: number; strategies?: string;
}
/** Module d'une banque : type d'exercices (entraînement) ou modèle d'épreuves (certification). */
export interface PracticeModuleMeta {
  skill: PracticeSkill | 'certification'; model?: number; passPercent?: number; sections?: PracticeSectionMeta[];
}
/** Activité d'une banque : étiquettes, difficulté (1 à 3) ; pour une partie d'épreuve, épreuve, numéro et points. */
export interface PracticeActivityMeta {
  tags: string[]; difficulty: number; section?: CertificationSection; teil?: number; maxPoints?: number;
}
/** Bornes de saisie de l'éditeur (le service Catalogue les vérifie aussi). */
export const practiceEditorLimits = { tags: 6, tagChars: 40, modelPassMin: 50, modelPassMax: 80, sectionMinutesMin: 5, sectionMinutesMax: 90, strategiesChars: 1500 } as const;

// ---------------------------------------------------------------------------------------------------------------------
// Corrigé de l'entraînement au bilan (décision du 25 novembre, serveur : lot P1)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Corrigé d'une question fermée de l'entraînement au bilan : forme `choice` de QuestionReview des exercices
 * (`{ id, type, status, prompt, given: { choice, label } | null, expected: { optionId, label }, explanation, feedback, notices,
 * detail }`). Jamais pour l'examen blanc du parcours.
 */
export type PracticeExamQuestionReview = ChoiceReview;
/** Corrigé par partie fermée (`partId` → questions dans l'ordre de la définition). */
export type PracticeExamReview = Record<string, PracticeExamQuestionReview[]>;
/**
 * Ajout du contrat 1.14.0 à PracticeView (GET /assessments/practice/{id}, POST, PUT answers et POST submit) : `review` vaut
 * `null` tant que l'entraînement est en cours (aucune fuite du corrigé), puis le corrigé après la remise.
 */
export interface PracticeViewReview { review: PracticeExamReview | null }

// ---------------------------------------------------------------------------------------------------------------------
// Adresses de l'espace
// ---------------------------------------------------------------------------------------------------------------------

export const PRACTICE_ROOT = '/espace/exercices';
const segment = (value: string) => encodeURIComponent(value.toLowerCase());
export const practiceLevelHref = (level: string) => `${PRACTICE_ROOT}/${segment(level)}`;
export const practiceSkillHref = (level: string, skill: PracticeSkill) => `${practiceLevelHref(level)}/${skill}`;
export const practiceSeriesHref = (level: string, skill: PracticeSkill, activityId: string) => `${practiceSkillHref(level, skill)}/${encodeURIComponent(activityId)}`;
export const certificationHref = (level: string, model: number) => `${practiceLevelHref(level)}/certification/${model}`;
export const certificationPartHref = (level: string, model: number, activityId: string) => `${certificationHref(level, model)}/${encodeURIComponent(activityId)}`;

/** Pourcentage d'un résultat (0 sans question). */
export const resultPercent = (result: { correct: number; total: number } | null | undefined) =>
  (result && result.total ? Math.round((result.correct / result.total) * 100) : 0);

/** Étiquettes dont le libellé ne se déduit pas de l'identifiant (trémas, chiffres romains). */
const tagWords: Record<string, string> = {
  'infinitiv-zu': 'Infinitiv mit zu', 'konjunktiv-2': 'Konjunktiv II', praepositionalverben: 'Präpositionalverben',
  praesens: 'Präsens', praeteritum: 'Präteritum', 'sein-haben': 'sein und haben', 'w-fragen': 'W-Fragen',
  wechselpraepositionen: 'Wechselpräpositionen', 'reflexive-verben': 'Reflexive Verben', 'trennbare-verben': 'Trennbare Verben',
};

/** Libellé d'une étiquette : « thema:wohnen » → « Wohnen », « gram:praeteritum » → « Präteritum ». */
export function tagLabel(tag: string) {
  const value = tag.includes(':') ? tag.slice(tag.indexOf(':') + 1) : tag;
  if (tagWords[value]) return tagWords[value];
  return value.split('-').map((part, index) => (index === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part)).join(' ');
}
export const tagKind = (tag: string): 'thema' | 'gram' | 'other' => (tag.startsWith('thema:') ? 'thema' : tag.startsWith('gram:') ? 'gram' : 'other');
