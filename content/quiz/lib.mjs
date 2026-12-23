// Aides de rédaction des banques de quiz LinguaKlar (EVO-156). Guide et format : content/quiz/README.md. Construit par
// infra/content/build-quiz.mjs (content/de-quiz/<niveau>.json, document d'import du catalogue) ; règles partagées avec
// l'importeur et le serveur : infra/content/quiz-lib.mjs.
//
// Une source content/quiz/source/<niveau>.mjs exporte par défaut banque('<niveau>', { … }) :
//
//   import { banque, choix, vf } from '../lib.mjs';
//   export default banque('a1', {
//     description: 'Questions du soir pour les élèves A1 : mots du quotidien, articles, verbes, situations.',
//     questions: [
//       choix('voc-001', 'vocabulaire', 1, 'Que veut dire « der Bahnhof » ?',
//         ['la gare', 'la banque', 'le jardin', 'la poste'], 'der Bahnhof : la gare.'),
//       vf('exp-001', 'expressions', 1, '« Tschüss » sert à dire au revoir.', true, 'Tschüss : au revoir, entre proches.'),
//     ],
//   });
//
// - choix(id, thème, difficulté, énoncé, réponses, explication, { points }) : la PREMIÈRE réponse est la bonne (2 à 4
//   réponses) ; la construction mélange l'ordre (tirage stable par question) et le quiz le mélange encore à chaque partie.
// - vf(id, thème, difficulté, affirmation, vrai ou faux, explication, { points }) : vrai-faux, réponses « Vrai » et « Faux ».
// - id : minuscules, chiffres et tirets, unique dans la banque et STABLE (la rotation des quiz et l'historique des versions
//   s'y fient : on corrige une question sans changer son identifiant, on en ajoute une avec un identifiant neuf). Le
//   document construit le préfixe du niveau : « voc-001 » devient « a1-voc-001 ».
// - thème : vocabulaire, genre (articles et pluriels), grammaire, conjugaison, expressions (situations et formules),
//   culture (pays germanophones) ; difficulté : 1 (facile), 2 (moyen), 3 (difficile).

export { THEMES, THEME_LABELS } from '../../infra/content/quiz-lib.mjs';

/** Banque d'un niveau : titre par défaut « Quiz LinguaKlar · A1 », part des questions tirées des cours 20 % par défaut. */
export function banque(levelId, { title, description = '', courseShare = 20, note = '', questions = [] } = {}) {
  return {
    levelId,
    title: title ?? `Quiz LinguaKlar · ${String(levelId).toUpperCase()}`,
    description,
    courseShare,
    note,
    questions,
  };
}

/** Question à choix : answers[0] est la bonne réponse. */
export function choix(id, theme, difficulty, prompt, answers, explanation = '', extra = {}) {
  return { source: 'choix', id, kind: 'choice', theme, difficulty, prompt, answers, explanation, ...extra };
}

/** Vrai-faux : answer vaut true (vrai) ou false (faux). */
export function vf(id, theme, difficulty, prompt, answer, explanation = '', extra = {}) {
  return { source: 'vf', id, kind: 'true_false', theme, difficulty, prompt, answer, explanation, ...extra };
}
