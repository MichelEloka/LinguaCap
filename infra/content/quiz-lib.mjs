// Règles des banques de quiz LinguaKlar (EVO-156), partagées par la construction (build-quiz.mjs), l'importeur
// (import-content.mjs --quiz) et les tests ; le catalogue applique les mêmes (QuizBankDocument.java). Format et guide :
// content/quiz/README.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './content-lib.mjs';

/** Version du format du document d'import. */
export const FORMAT = 1;
export const THEMES = Object.freeze(['vocabulaire', 'genre', 'grammaire', 'conjugaison', 'expressions', 'culture']);
export const THEME_LABELS = Object.freeze({
  vocabulaire: 'Vocabulaire', genre: 'Genre et pluriel', grammaire: 'Grammaire', conjugaison: 'Conjugaison',
  expressions: 'Expressions et situations', culture: 'Culture',
});
export const KINDS = Object.freeze(['choice', 'true_false']);
export const LIMITS = Object.freeze({
  title: 120, description: 2000, note: 300, id: 60, prompt: 200, label: 80, explanation: 300,
  /** Questions au plus d'une banque, et au moins pour la publier. */
  questions: 1000, minQuestions: 30,
  minOptions: 2, maxOptions: 4, minShare: 0, maxShare: 50,
});
export const QUESTION_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const OPTION_ID = /^[a-z0-9]{1,8}$/;
export const LEVEL_ID = /^[abc][12]$/;
/** Énoncé qui renvoie à un support absent du quiz (texte, son, image), comme LiveGenerator.NEEDS_SUPPORT. */
export const NEEDS_SUPPORT = /(?<!\p{L})(écoutez|écoute|entendez|audio|enregistrement|le texte|ce texte|du texte|le document|ce document|le dialogue|ce dialogue|l[’']annonce|le message|ce message|l[’']image|la photo|d[’']après|selon le)(?!\p{L})/iu;
/** Bonne réponse trop longue à côté des autres : devinée à sa longueur. */
const LONG_ANSWER = { ratio: 1.6, minLength: 12 };

/** Dossier des documents construits et dossier des sources. */
export const quizDir = join(root, 'content', 'de-quiz');
export const quizSourceDir = join(root, 'content', 'quiz', 'source');

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const key = (value) => text(value).toLocaleLowerCase('fr').replace(/\s+/g, ' ');

/**
 * Erreurs de structure d'un document (le catalogue répond 400 sans rien enregistrer) : forme, champs connus, longueurs,
 * identifiants, genres et thèmes. Un brouillon peut rester incomplet (énoncé vide, bonne réponse à cocher) : ce sont des
 * points à compléter (checks), pas des erreurs de structure.
 */
export function structureErrors(document, { requireLevel = true } = {}) {
  const errors = [];
  if (!document || typeof document !== 'object' || Array.isArray(document)) return ['Un objet JSON est attendu.'];
  const allowed = new Set(['format', 'levelId', 'title', 'description', 'courseShare', 'note', 'questions']);
  for (const field of Object.keys(document)) if (!allowed.has(field)) errors.push(`Champ inconnu « ${field} ».`);
  if (document.format !== undefined && document.format !== FORMAT) errors.push(`Format ${document.format} inconnu (format ${FORMAT} attendu).`);
  if (requireLevel && !LEVEL_ID.test(String(document.levelId ?? ''))) errors.push('levelId : niveau a1 à c2 attendu.');
  for (const [field, max] of [['title', LIMITS.title], ['description', LIMITS.description], ['note', LIMITS.note]]) {
    if (document[field] !== undefined && document[field] !== null && typeof document[field] !== 'string') errors.push(`${field} : texte attendu.`);
    else if (text(document[field]).length > max) errors.push(`${field} : ${max} caractères au plus.`);
  }
  if (document.courseShare !== undefined && (!Number.isInteger(document.courseShare)
    || document.courseShare < LIMITS.minShare || document.courseShare > LIMITS.maxShare)) {
    errors.push(`courseShare : nombre entier de ${LIMITS.minShare} à ${LIMITS.maxShare} (pour cent).`);
  }
  if (!Array.isArray(document.questions)) return [...errors, 'questions : liste attendue.'];
  if (document.questions.length > LIMITS.questions) errors.push(`Une banque compte ${LIMITS.questions} questions au plus.`);
  const ids = new Set();
  document.questions.forEach((question, index) => {
    const at = `Question ${index + 1}${question && typeof question.id === 'string' ? ` (${question.id})` : ''}`;
    if (!question || typeof question !== 'object' || Array.isArray(question)) { errors.push(`${at} : objet attendu.`); return; }
    const fields = new Set(['id', 'kind', 'theme', 'difficulty', 'prompt', 'options', 'answer', 'explanation', 'points']);
    for (const field of Object.keys(question)) if (!fields.has(field)) errors.push(`${at} : champ inconnu « ${field} ».`);
    if (typeof question.id !== 'string' || !QUESTION_ID.test(question.id) || question.id.length > LIMITS.id) {
      errors.push(`${at} : identifiant en minuscules, chiffres et tirets (${LIMITS.id} caractères au plus).`);
    } else if (ids.has(question.id)) errors.push(`${at} : identifiant en double.`);
    else ids.add(question.id);
    if (!KINDS.includes(question.kind)) errors.push(`${at} : type choice ou true_false attendu.`);
    if (!THEMES.includes(question.theme)) errors.push(`${at} : thème inconnu (${THEMES.join(', ')}).`);
    if (question.difficulty !== undefined && ![1, 2, 3].includes(question.difficulty)) errors.push(`${at} : difficulté 1, 2 ou 3.`);
    if (question.points !== undefined && !['standard', 'double'].includes(question.points)) errors.push(`${at} : points standard ou double.`);
    if (typeof (question.prompt ?? '') !== 'string' || text(question.prompt).length > LIMITS.prompt) {
      errors.push(`${at} : énoncé de ${LIMITS.prompt} caractères au plus.`);
    }
    if (typeof (question.explanation ?? '') !== 'string' || text(question.explanation).length > LIMITS.explanation) {
      errors.push(`${at} : explication de ${LIMITS.explanation} caractères au plus.`);
    }
    if (question.kind === 'true_false') {
      if (question.options !== undefined) errors.push(`${at} : un vrai-faux n’a pas de réponses à écrire (answer: true ou false).`);
      if (question.answer !== undefined && question.answer !== null && typeof question.answer !== 'boolean') {
        errors.push(`${at} : answer vaut true (vrai) ou false (faux).`);
      }
    }
    if (question.kind === 'choice') {
      if (question.answer !== undefined) errors.push(`${at} : answer est réservé aux vrai-faux.`);
      if (!Array.isArray(question.options) || question.options.length > LIMITS.maxOptions) {
        errors.push(`${at} : de 2 à 4 réponses dans une liste « options ».`);
      } else {
        const optionIds = new Set();
        question.options.forEach((option, position) => {
          if (!option || typeof option !== 'object' || Array.isArray(option)) { errors.push(`${at}, réponse ${position + 1} : objet attendu.`); return; }
          for (const field of Object.keys(option)) {
            if (!['id', 'label', 'correct'].includes(field)) errors.push(`${at}, réponse ${position + 1} : champ inconnu « ${field} ».`);
          }
          if (typeof option.id !== 'string' || !OPTION_ID.test(option.id) || optionIds.has(option.id)) {
            errors.push(`${at}, réponse ${position + 1} : identifiant de 1 à 8 minuscules ou chiffres, unique.`);
          } else optionIds.add(option.id);
          if (typeof (option.label ?? '') !== 'string' || text(option.label).length > LIMITS.label) {
            errors.push(`${at}, réponse ${position + 1} : ${LIMITS.label} caractères au plus.`);
          }
          if (option.correct !== undefined && typeof option.correct !== 'boolean') errors.push(`${at}, réponse ${position + 1} : correct vaut true ou false.`);
        });
      }
    }
  });
  return errors;
}

/**
 * Contrôle de complétude (publication) et conseils : issues bloquent la publication, warnings non. Mêmes messages que le
 * catalogue (QuizBankDocument.check).
 */
export function checkBank(document) {
  const issues = [];
  const warnings = [];
  const questions = Array.isArray(document?.questions) ? document.questions : [];
  if (!text(document?.title)) issues.push({ path: 'title', message: 'Donnez un titre à la banque.' });
  if (questions.length < LIMITS.minQuestions) {
    issues.push({ path: 'questions', message: `Une banque publiée compte ${LIMITS.minQuestions} questions au moins (${questions.length} pour l’instant).` });
  }
  const prompts = new Map();
  questions.forEach((question, index) => {
    const path = `questions[${index}]`;
    const prompt = text(question.prompt);
    if (!prompt) issues.push({ path, message: `Question ${index + 1} : écrivez l’énoncé.` });
    else {
      const seen = prompts.get(key(prompt));
      if (seen !== undefined) issues.push({ path, message: `Question ${index + 1} : même énoncé que la question ${seen + 1}.` });
      else prompts.set(key(prompt), index);
      if (NEEDS_SUPPORT.test(prompt)) warnings.push({ path, message: `Question ${index + 1} : l’énoncé renvoie à un texte, un son ou une image que le quiz ne montre pas.` });
    }
    if (question.kind === 'true_false') {
      if (typeof question.answer !== 'boolean') issues.push({ path, message: `Question ${index + 1} : choisissez Vrai ou Faux.` });
    } else {
      const options = Array.isArray(question.options) ? question.options : [];
      const labels = options.map((option) => text(option.label));
      if (options.length < LIMITS.minOptions) issues.push({ path, message: `Question ${index + 1} : proposez de 2 à 4 réponses.` });
      if (labels.some((label) => !label)) issues.push({ path, message: `Question ${index + 1} : chaque réponse a un texte.` });
      if (new Set(labels.filter(Boolean).map(key)).size !== labels.filter(Boolean).length) {
        issues.push({ path, message: `Question ${index + 1} : deux réponses sont identiques.` });
      }
      const correct = options.filter((option) => option.correct === true);
      if (correct.length !== 1) issues.push({ path, message: `Question ${index + 1} : cochez une seule bonne réponse.` });
      else {
        const answer = text(correct[0].label).length;
        const longest = Math.max(0, ...options.filter((option) => option.correct !== true).map((option) => text(option.label).length));
        if (answer >= LONG_ANSWER.minLength && longest > 0 && answer > LONG_ANSWER.ratio * longest) {
          warnings.push({ path, message: `Question ${index + 1} : la bonne réponse, bien plus longue que les autres, se devine.` });
        }
      }
    }
    if (!text(question.explanation)) warnings.push({ path, message: `Question ${index + 1} : ajoutez une explication, montrée après la réponse.` });
  });
  const counts = countBank(questions);
  const total = questions.length;
  if (total >= LIMITS.minQuestions) {
    for (const theme of THEMES) {
      if (counts.themes[theme] > total / 2) warnings.push({ path: 'questions', message: `Plus de la moitié des questions sont du thème « ${THEME_LABELS[theme]} » : variez.` });
    }
    if (counts.kinds.true_false > total * 0.4) warnings.push({ path: 'questions', message: 'Plus de 40 % de vrai-faux : préférez des questions à choix.' });
  }
  return { publishable: issues.length === 0, issues, warnings, counts };
}

/** Questions par thème, par type et par difficulté. */
export function countBank(questions) {
  const themes = Object.fromEntries(THEMES.map((theme) => [theme, 0]));
  const kinds = { choice: 0, true_false: 0 };
  const difficulties = { 1: 0, 2: 0, 3: 0 };
  for (const question of questions ?? []) {
    if (question.theme in themes) themes[question.theme]++;
    if (question.kind in kinds) kinds[question.kind]++;
    difficulties[question.difficulty ?? 2] = (difficulties[question.difficulty ?? 2] ?? 0) + 1;
  }
  return { total: (questions ?? []).length, themes, kinds, difficulties };
}

/** Niveaux construits (content/de-quiz/<niveau>.json), dans l'ordre. */
export function builtQuizLevels(directory = quizDir) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).map((name) => /^([abc][12])\.json$/.exec(name)?.[1]).filter(Boolean).sort();
}

export function loadQuizBank(levelId, directory = quizDir) {
  const file = join(directory, `${levelId}.json`);
  if (!existsSync(file)) throw new Error(`Banque de quiz ${levelId} introuvable : ${file} (node infra/content/build-quiz.mjs).`);
  return JSON.parse(readFileSync(file, 'utf8'));
}
