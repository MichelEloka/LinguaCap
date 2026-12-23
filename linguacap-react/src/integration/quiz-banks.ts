/**
 * Banques de quiz LinguaKlar versionnées par niveau (EVO-156), aux formes de contracts/openapi.json (schémas `QuizBank*`,
 * routes `/catalogue/quiz-banks`). Droit « Quiz LinguaKlar » (`quizzes.linguaklar`), comme la programmation des quiz.
 *
 * Une banque par niveau : un brouillon au plus, une version publiée (celle que tirent les quiz du soir et les parties
 * rapides) et l'historique des versions retirées ; revenir à une version publie sa copie exacte sous un nouveau numéro.
 * Les contrôles ci-dessous reprennent ceux du catalogue (QuizBankDocument) et de l'outil d'import
 * (infra/content/quiz-lib.mjs), avec les mêmes messages : l'éditeur les montre pendant la saisie, le serveur tranche.
 * Format et règles de rédaction : content/quiz/README.md.
 */
import { requestApi } from './api';

export type QuizBankStatus = 'draft' | 'published' | 'retired';
export type QuizBankSource = 'editor' | 'import' | 'content_key' | 'restore';
export type QuizTheme = 'vocabulaire' | 'genre' | 'grammaire' | 'conjugaison' | 'expressions' | 'culture';
export type QuizBankKind = 'choice' | 'true_false';
export type QuizDifficulty = 1 | 2 | 3;
export type QuizPoints = 'standard' | 'double';

export interface QuizBankOption { id: string; label: string; correct: boolean }
export interface QuizBankQuestion {
  id: string; kind: QuizBankKind; theme: QuizTheme; difficulty: QuizDifficulty; prompt: string;
  options?: QuizBankOption[]; answer?: boolean | null; explanation?: string; points?: QuizPoints;
}
export interface QuizBankCounts {
  total: number; themes: Record<QuizTheme, number>; kinds: Record<QuizBankKind, number>; difficulties: Record<'1' | '2' | '3', number>;
}
export interface QuizBankSummary {
  id: string; levelId: string; levelCode: string; number: number; status: QuizBankStatus; title: string; questionCount: number;
  counts: QuizBankCounts; courseShare: number; source: QuizBankSource; savedVia: QuizBankSource; note: string;
  restoredFrom: number | null; revision: number; createdAt: string; updatedAt: string; publishedAt: string | null; retiredAt: string | null;
}
export interface QuizBankDocument extends Omit<QuizBankSummary, 'questionCount'> {
  description: string; questions: QuizBankQuestion[]; contentHash: string;
}
export interface QuizBankFinding { questionId: string | null; message: string }
export interface QuizBankChecks { publishable: boolean; issues: QuizBankFinding[]; warnings: QuizBankFinding[]; counts: QuizBankCounts }
export interface QuizBankChanges {
  against: number; added: number; changed: number; removed: number; addedIds: string[]; changedIds: string[]; removedIds: string[];
}
export interface QuizBankView { bank: QuizBankDocument; checks: QuizBankChecks; changes: QuizBankChanges | null }
export interface QuizBankLevel {
  levelId: string; levelCode: string; title: string; published: QuizBankSummary | null; draft: QuizBankSummary | null;
  versions: QuizBankSummary[];
}
export interface QuizBankOverview {
  levels: QuizBankLevel[]; themes: { id: QuizTheme; label: string }[]; minQuestions: number; maxQuestions: number; maxCourseShare: number;
}
/** Ce que l'éditeur enregistre (PUT) : la banque entière, avec la révision lue. */
export interface QuizBankContent {
  title: string; description: string; courseShare: number; note: string; questions: QuizBankQuestion[]; revision?: number;
}
/** Document d'import au format 1 (fichier, outil d'import, API). */
export interface QuizBankImportDocument {
  format?: number; levelId: string; title?: string; description?: string; courseShare?: number; note?: string; questions: QuizBankQuestion[];
}
export type QuizImportOutcome = 'unchanged' | 'draft_unchanged' | 'draft_saved' | 'published' | 'would_save' | 'would_publish';
export interface QuizBankImportResult {
  levelId: string; levelCode: string; dryRun: boolean; outcome: QuizImportOutcome; message: string; bank: QuizBankSummary | null;
  publishedNumber: number | null; checks: QuizBankChecks; changes: QuizBankChanges | null;
}

// ——— Règles (catalogue, quiz-lib.mjs) ———

export const QUIZ_FORMAT = 1;
export const QUIZ_THEMES: readonly QuizTheme[] = ['vocabulaire', 'genre', 'grammaire', 'conjugaison', 'expressions', 'culture'];
export const quizThemeLabels: Record<QuizTheme, string> = {
  vocabulaire: 'Vocabulaire', genre: 'Genre et pluriel', grammaire: 'Grammaire', conjugaison: 'Conjugaison',
  expressions: 'Expressions et situations', culture: 'Culture',
};
/** Préfixe des identifiants de questions par thème (`a1-voc-012`), comme les sources du dépôt. */
export const quizThemePrefixes: Record<QuizTheme, string> = {
  vocabulaire: 'voc', genre: 'gen', grammaire: 'gram', conjugaison: 'conj', expressions: 'exp', culture: 'cult',
};
export const quizKindLabels: Record<QuizBankKind, string> = { choice: 'Choix', true_false: 'Vrai-faux' };
export const quizDifficultyLabels: Record<QuizDifficulty, string> = { 1: 'Facile', 2: 'Moyen', 3: 'Difficile' };
export const quizStatusLabels: Record<QuizBankStatus, string> = { draft: 'Brouillon', published: 'Publiée', retired: 'Retirée' };
export const quizStatusTones: Record<QuizBankStatus, 'amber' | 'green' | 'neutral'> = { draft: 'amber', published: 'green', retired: 'neutral' };
export const quizSourceLabels: Record<QuizBankSource, string> = {
  editor: 'Éditeur', import: 'Import', content_key: 'Clé de contenu', restore: 'Retour à une version',
};
export const QUIZ_LIMITS = Object.freeze({
  title: 120, description: 2000, note: 300, id: 60, prompt: 200, label: 80, explanation: 300,
  questions: 1000, minQuestions: 30, minOptions: 2, maxOptions: 4, minShare: 0, maxShare: 50, defaultShare: 20,
});
export const OPTION_IDS = ['a', 'b', 'c', 'd'] as const;

const QUESTION_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const OPTION_ID = /^[a-z0-9]{1,8}$/;
const LEVEL_ID = /^[abc][12]$/;
const NEEDS_SUPPORT = /(?<!\p{L})(écoutez|écoute|entendez|audio|enregistrement|le texte|ce texte|du texte|le document|ce document|le dialogue|ce dialogue|l[’']annonce|le message|ce message|l[’']image|la photo|d[’']après|selon le)(?!\p{L})/iu;
const LONG_ANSWER = { ratio: 1.6, minLength: 12 };
const BANK_FIELDS = new Set(['format', 'levelId', 'title', 'description', 'courseShare', 'note', 'questions']);
const QUESTION_FIELDS = new Set(['id', 'kind', 'theme', 'difficulty', 'prompt', 'options', 'answer', 'explanation', 'points']);

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const key = (value: unknown) => text(value).toLocaleLowerCase('fr').replace(/\s+/g, ' ');
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Erreurs de structure d'un document d'import (champ inconnu, type, limite) : un document mal formé est refusé (400).
 * Mêmes messages que le catalogue.
 */
export function structureErrors(document: unknown, requireLevel = true): string[] {
  if (!isObject(document)) return ['Un objet JSON est attendu.'];
  const errors: string[] = [];
  for (const field of Object.keys(document)) if (!BANK_FIELDS.has(field)) errors.push(`Champ inconnu « ${field} ».`);
  if (document.format !== undefined && document.format !== QUIZ_FORMAT) errors.push(`Format ${String(document.format)} inconnu (format 1 attendu).`);
  if (requireLevel && !LEVEL_ID.test(String(document.levelId ?? ''))) errors.push('levelId : niveau a1 à c2 attendu.');
  for (const [field, max] of [['title', QUIZ_LIMITS.title], ['description', QUIZ_LIMITS.description], ['note', QUIZ_LIMITS.note]] as const) {
    const value = document[field];
    if (value !== undefined && value !== null && typeof value !== 'string') errors.push(`${field} : texte attendu.`);
    else if (text(value).length > max) errors.push(`${field} : ${max} caractères au plus.`);
  }
  const share = document.courseShare;
  if (share !== undefined && (!Number.isInteger(share) || (share as number) < QUIZ_LIMITS.minShare || (share as number) > QUIZ_LIMITS.maxShare)) {
    errors.push('courseShare : nombre entier de 0 à 50 (pour cent).');
  }
  if (!Array.isArray(document.questions)) return [...errors, 'questions : liste attendue.'];
  if (document.questions.length > QUIZ_LIMITS.questions) errors.push('Une banque compte 1000 questions au plus.');
  const ids = new Set<string>();
  document.questions.forEach((question: unknown, index) => {
    const named = isObject(question) && typeof question.id === 'string' ? question.id : null;
    const at = named ? `Question ${index + 1} (${named})` : `Question ${index + 1}`;
    if (!isObject(question)) { errors.push(`${at} : objet attendu.`); return; }
    for (const field of Object.keys(question)) if (!QUESTION_FIELDS.has(field)) errors.push(`${at} : champ inconnu « ${field} ».`);
    if (typeof question.id !== 'string' || !QUESTION_ID.test(question.id) || question.id.length > QUIZ_LIMITS.id) {
      errors.push(`${at} : identifiant en minuscules, chiffres et tirets (60 caractères au plus).`);
    } else if (ids.has(question.id)) errors.push(`${at} : identifiant en double.`);
    else ids.add(question.id);
    if (question.kind !== 'choice' && question.kind !== 'true_false') errors.push(`${at} : type choice ou true_false attendu.`);
    if (!QUIZ_THEMES.includes(question.theme as QuizTheme)) {
      errors.push(`${at} : thème inconnu (vocabulaire, genre, grammaire, conjugaison, expressions, culture).`);
    }
    if (question.difficulty !== undefined && ![1, 2, 3].includes(question.difficulty as number)) errors.push(`${at} : difficulté 1, 2 ou 3.`);
    if (question.points !== undefined && question.points !== 'standard' && question.points !== 'double') errors.push(`${at} : points standard ou double.`);
    if (typeof (question.prompt ?? '') !== 'string' || text(question.prompt).length > QUIZ_LIMITS.prompt) {
      errors.push(`${at} : énoncé de 200 caractères au plus.`);
    }
    if (typeof (question.explanation ?? '') !== 'string' || text(question.explanation).length > QUIZ_LIMITS.explanation) {
      errors.push(`${at} : explication de 300 caractères au plus.`);
    }
    if (question.kind === 'true_false') {
      if (question.options !== undefined) errors.push(`${at} : un vrai-faux n’a pas de réponses à écrire (answer: true ou false).`);
      if (question.answer !== undefined && question.answer !== null && typeof question.answer !== 'boolean') {
        errors.push(`${at} : answer vaut true (vrai) ou false (faux).`);
      }
    }
    if (question.kind === 'choice') {
      if (question.answer !== undefined) errors.push(`${at} : answer est réservé aux vrai-faux.`);
      if (!Array.isArray(question.options) || question.options.length > QUIZ_LIMITS.maxOptions) {
        errors.push(`${at} : de 2 à 4 réponses dans une liste « options ».`);
      } else {
        const optionIds = new Set<string>();
        question.options.forEach((option: unknown, position) => {
          const where = `${at}, réponse ${position + 1}`;
          if (!isObject(option)) { errors.push(`${where} : objet attendu.`); return; }
          for (const field of Object.keys(option)) {
            if (field !== 'id' && field !== 'label' && field !== 'correct') errors.push(`${where} : champ inconnu « ${field} ».`);
          }
          if (typeof option.id !== 'string' || !OPTION_ID.test(option.id) || optionIds.has(option.id)) {
            errors.push(`${where} : identifiant de 1 à 8 minuscules ou chiffres, unique.`);
          } else optionIds.add(option.id);
          if (typeof (option.label ?? '') !== 'string' || text(option.label).length > QUIZ_LIMITS.label) {
            errors.push(`${where} : 80 caractères au plus.`);
          }
          if (option.correct !== undefined && typeof option.correct !== 'boolean') errors.push(`${where} : correct vaut true ou false.`);
        });
      }
    }
  });
  return errors;
}

/** Répartition par thème, type et difficulté. */
export function countQuestions(questions: readonly QuizBankQuestion[]): QuizBankCounts {
  const counts: QuizBankCounts = {
    total: questions.length,
    themes: Object.fromEntries(QUIZ_THEMES.map((theme) => [theme, 0])) as Record<QuizTheme, number>,
    kinds: { choice: 0, true_false: 0 }, difficulties: { 1: 0, 2: 0, 3: 0 },
  };
  for (const question of questions) {
    if (question.theme in counts.themes) counts.themes[question.theme] += 1;
    if (question.kind in counts.kinds) counts.kinds[question.kind] += 1;
    const level = String(question.difficulty ?? 2) as '1' | '2' | '3';
    if (level in counts.difficulties) counts.difficulties[level] += 1;
  }
  return counts;
}

/** Ce qui bloque la publication (issues) et les conseils (warnings), comme le catalogue. */
export function checkBank(content: Pick<QuizBankContent, 'title' | 'questions'>): QuizBankChecks {
  const issues: QuizBankFinding[] = [];
  const warnings: QuizBankFinding[] = [];
  const questions = content.questions;
  if (!text(content.title)) issues.push({ questionId: null, message: 'Donnez un titre à la banque.' });
  if (questions.length < QUIZ_LIMITS.minQuestions) {
    issues.push({ questionId: null, message: `Une banque publiée compte 30 questions au moins (${questions.length} pour l’instant).` });
  }
  const prompts = new Map<string, number>();
  questions.forEach((question, index) => {
    const at = `Question ${index + 1}`;
    const questionId = question.id;
    const prompt = text(question.prompt);
    if (!prompt) issues.push({ questionId, message: `${at} : écrivez l’énoncé.` });
    else {
      const seen = prompts.get(key(prompt));
      if (seen !== undefined) issues.push({ questionId, message: `${at} : même énoncé que la question ${seen + 1}.` });
      else prompts.set(key(prompt), index);
      if (NEEDS_SUPPORT.test(prompt)) {
        warnings.push({ questionId, message: `${at} : l’énoncé renvoie à un texte, un son ou une image que le quiz ne montre pas.` });
      }
    }
    if (question.kind === 'true_false') {
      if (typeof question.answer !== 'boolean') issues.push({ questionId, message: `${at} : choisissez Vrai ou Faux.` });
    } else {
      const options = question.options ?? [];
      const labels = options.map((option) => text(option.label));
      const filled = labels.filter(Boolean);
      if (options.length < QUIZ_LIMITS.minOptions) issues.push({ questionId, message: `${at} : proposez de 2 à 4 réponses.` });
      if (filled.length < labels.length) issues.push({ questionId, message: `${at} : chaque réponse a un texte.` });
      if (new Set(filled.map(key)).size < filled.length) issues.push({ questionId, message: `${at} : deux réponses sont identiques.` });
      const correct = options.filter((option) => option.correct);
      if (correct.length !== 1) issues.push({ questionId, message: `${at} : cochez une seule bonne réponse.` });
      else {
        const answer = text(correct[0].label).length;
        const longest = Math.max(0, ...options.filter((option) => !option.correct).map((option) => text(option.label).length));
        if (answer >= LONG_ANSWER.minLength && longest > 0 && answer > LONG_ANSWER.ratio * longest) {
          warnings.push({ questionId, message: `${at} : la bonne réponse, bien plus longue que les autres, se devine.` });
        }
      }
    }
    if (!text(question.explanation)) warnings.push({ questionId, message: `${at} : ajoutez une explication, montrée après la réponse.` });
  });
  const counts = countQuestions(questions);
  if (counts.total >= QUIZ_LIMITS.minQuestions) {
    for (const theme of QUIZ_THEMES) {
      if (counts.themes[theme] * 2 > counts.total) {
        warnings.push({ questionId: null, message: `Plus de la moitié des questions sont du thème « ${quizThemeLabels[theme]} » : variez.` });
      }
    }
    if (counts.kinds.true_false * 10 > counts.total * 4) {
      warnings.push({ questionId: null, message: 'Plus de 40 % de vrai-faux : préférez des questions à choix.' });
    }
  }
  return { publishable: issues.length === 0, issues, warnings, counts };
}

/** Question nettoyée comme au serveur : espaces retirés, champs propres à son type seulement. */
export function cleanQuestion(question: QuizBankQuestion): QuizBankQuestion {
  const base = {
    id: question.id, kind: question.kind, theme: question.theme, difficulty: question.difficulty ?? 2, prompt: text(question.prompt),
  };
  const tail = { explanation: text(question.explanation), points: question.points ?? 'standard' };
  if (question.kind === 'true_false') return { ...base, answer: typeof question.answer === 'boolean' ? question.answer : null, ...tail };
  return {
    ...base, options: (question.options ?? []).map((option) => ({ id: option.id, label: text(option.label), correct: Boolean(option.correct) })),
    ...tail,
  };
}

const sameQuestion = (a: QuizBankQuestion, b: QuizBankQuestion) => JSON.stringify(cleanQuestion(a)) === JSON.stringify(cleanQuestion(b));

/** Écart avec une version (questions ajoutées, modifiées, retirées), comme le catalogue. */
export function changesOf(questions: readonly QuizBankQuestion[], against: Pick<QuizBankDocument, 'number' | 'questions'> | null): QuizBankChanges | null {
  if (!against) return null;
  const before = new Map(against.questions.map((question) => [question.id, question]));
  const seen = new Set<string>();
  const addedIds: string[] = [];
  const changedIds: string[] = [];
  for (const question of questions) {
    seen.add(question.id);
    const previous = before.get(question.id);
    if (!previous) addedIds.push(question.id);
    else if (!sameQuestion(previous, question)) changedIds.push(question.id);
  }
  const removedIds = [...before.keys()].filter((id) => !seen.has(id));
  return {
    against: against.number, added: addedIds.length, changed: changedIds.length, removed: removedIds.length,
    addedIds: addedIds.slice(0, 200), changedIds: changedIds.slice(0, 200), removedIds: removedIds.slice(0, 200),
  };
}

/** Identifiant neuf pour une question du thème : `a1-voc-161` (suite des numéros du thème dans la banque). */
export function nextQuestionId(levelId: string, theme: QuizTheme, questions: readonly QuizBankQuestion[]): string {
  const prefix = `${levelId}-${quizThemePrefixes[theme]}-`;
  const taken = new Set(questions.map((question) => question.id));
  let number = 1 + Math.max(0, ...questions.filter((question) => question.id.startsWith(prefix))
    .map((question) => Number(question.id.slice(prefix.length)) || 0));
  while (taken.has(`${prefix}${String(number).padStart(3, '0')}`)) number += 1;
  return `${prefix}${String(number).padStart(3, '0')}`;
}

/** Question vide d'un thème : quatre réponses à écrire, la première cochée. */
export function blankQuestion(levelId: string, theme: QuizTheme, questions: readonly QuizBankQuestion[]): QuizBankQuestion {
  return {
    id: nextQuestionId(levelId, theme, questions), kind: 'choice', theme, difficulty: 2, prompt: '',
    options: OPTION_IDS.map((id, index) => ({ id, label: '', correct: index === 0 })), explanation: '', points: 'standard',
  };
}

/** Contenu enregistrable d'une version (ce que l'éditeur modifie). */
export const contentOf = (bank: QuizBankDocument): QuizBankContent => ({
  title: bank.title, description: bank.description, courseShare: bank.courseShare, note: bank.note,
  questions: bank.questions.map(cleanQuestion),
});

/** Messages du catalogue que l'éditeur reconnaît (conflits à traiter autrement qu'en avertissement). */
export const STALE_DRAFT = 'Ce brouillon a été modifié entre-temps (autre onglet ou import) : rechargez-le avant d’enregistrer.';
export const isEditorDraftConflict = (message: string) => message.startsWith('Un brouillon modifié dans l’éditeur existe pour ce niveau');

// ——— Appels ———

// Adresses écrites en entier : le test du contrat (tests/contract.spec.ts) les relit dans le code.
export const quizBanksOverview = (token: string) => requestApi<QuizBankOverview>('/catalogue/quiz-banks', token);
export const readQuizBank = (token: string, bankId: string) =>
  requestApi<QuizBankView>(`/catalogue/quiz-banks/${encodeURIComponent(bankId)}`, token);
export const createQuizBankDraft = (token: string, levelId: string, fromBankId?: string) =>
  requestApi<QuizBankView>('/catalogue/quiz-banks', token, { method: 'POST', body: fromBankId ? { levelId, fromBankId } : { levelId } });
export const saveQuizBankDraft = (token: string, bankId: string, content: QuizBankContent) =>
  requestApi<QuizBankView>(`/catalogue/quiz-banks/${encodeURIComponent(bankId)}`, token, {
    method: 'PUT', body: { ...content, questions: content.questions.map(cleanQuestion) },
  });
export const discardQuizBankDraft = (token: string, bankId: string) =>
  requestApi<void>(`/catalogue/quiz-banks/${encodeURIComponent(bankId)}`, token, { method: 'DELETE' });
export const publishQuizBank = (token: string, bankId: string) =>
  requestApi<QuizBankView>(`/catalogue/quiz-banks/${encodeURIComponent(bankId)}/publish`, token, { method: 'POST', body: {} });
export const restoreQuizBank = (token: string, bankId: string) =>
  requestApi<QuizBankView>(`/catalogue/quiz-banks/${encodeURIComponent(bankId)}/restore`, token, { method: 'POST', body: {} });
export const importQuizBank = (token: string, request: { bank: QuizBankImportDocument; dryRun?: boolean; publish?: boolean; replaceDraft?: boolean }) =>
  requestApi<QuizBankImportResult>('/catalogue/quiz-banks/import', token, { method: 'POST', body: request });

/** Adresses de l'administration. */
export const quizBanksPath = '/espace/quiz-linguaklar/banques';
export const quizBankPath = (bankId: string) => `${quizBanksPath}/${bankId}`;
