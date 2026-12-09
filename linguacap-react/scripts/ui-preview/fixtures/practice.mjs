// Espace exercices (EVO-045, lot F2) : accueil par niveau (recommandations, types, entrée « Préparer une certification »),
// page d'un type, série, modèle d'épreuves, partie avec chronomètre, production sur grille, bandeau de la bibliothèque,
// corrigé du bilan d'entraînement après la remise, carte « Exercices pour vous » de l'accueil, onglet « Entraînement » de
// la fiche élève et genres de versions dans l'éditeur du catalogue.
//
// Comme 90-contenus-v4.mjs, les réponses viennent du simulateur de l'application (src/integration/mock-api.ts et son
// extension mock-practice.ts) : chaque écran part d'un état neuf. Léa (« eleve-suivi ») a des séries faites en A1 et en B1,
// une série « à revoir », une production corrigée et une série proposée par Marie Weber ; Nora (« eleve-parcours ») n'a
// encore rien fait. Par défaut (écrans statiques de 00-core et suivants), `api` répond seulement à la vue d'ensemble et aux
// propositions, avec une vue sobre pour Camille Martin (A1) : une série de vocabulaire faite, le reste à découvrir.
//
//   node scripts/ui-preview/index.mjs exercices-accueil exercices-type exercices-serie … --out <dossier>
import { scenario } from './90-contenus-v4.mjs';

const LEA = '00000000-0000-4000-8000-000000000102';
const PRACTICE_B1 = 'e1000000-0000-4000-8000-0000000000b1';
const CERTIFICATION_B1 = 'e2000000-0000-4000-8000-0000000000b1';

const settle = (ms = 700) => async (page) => { await page.waitForTimeout(ms); };
const both = (...actions) => async (page, data) => { for (const action of actions) await action(page, data); };
const none = async () => undefined;
const scrollTo = (selector) => async (page) => {
  await page.locator(selector).first().scrollIntoViewIfNeeded().catch(() => undefined);
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.waitForTimeout(500);
};

/** Lance le chronomètre d'une partie, puis descend jusqu'aux questions (bandeau collant). */
const startTimer = async (page) => {
  await page.getByRole('button', { name: 'Lancer le chronomètre' }).click();
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.scrollBy(0, 420));
  await page.waitForTimeout(500);
};
/** Passe le bilan d'entraînement B1 (première réponse fausse), le remet et montre le corrigé filtré « À corriger ». */
const submitExam = async (page) => {
  await page.getByRole('button', { name: 'Commencer l’entraînement' }).click();
  await page.locator('fieldset.study-question').first().waitFor();
  const questions = page.locator('fieldset.study-question');
  const count = await questions.count();
  for (let index = 0; index < count; index += 1) {
    const choices = questions.nth(index).locator('.study-choice-hit');
    if (await choices.count() > 1) await choices.nth(index === 0 ? 1 : 0).click();
  }
  await page.getByRole('button', { name: 'Remettre mon entraînement' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remettre' }).click();
  await page.locator('.px-correction').waitFor();
  await page.locator('.px-correction').getByRole('radio', { name: 'À corriger' }).click();
  await scrollTo('.px-correction')(page);
};

// ---------------------------------------------------------------------------------------------------------------------
// Réponses par défaut (écrans statiques) : Camille Martin, niveau A1
// ---------------------------------------------------------------------------------------------------------------------

const labels = {
  lecture: 'Compréhension écrite', ecoute: 'Compréhension orale', vocabulaire: 'Vocabulaire', grammaire: 'Grammaire',
  prononciation: 'Prononciation', ecrit: 'Production écrite', oral: 'Production orale',
};
const groups = { lecture: 'comprendre', ecoute: 'comprendre', vocabulaire: 'langue', grammaire: 'langue', prononciation: 'exprimer', ecrit: 'exprimer', oral: 'exprimer' };
const series = (activityId, title, { kind = 'exercise', minutes = 8, questions = 8, tags = [], difficulty = 1, result = null } = {}) => ({
  activityId, title, kind, estimatedMinutes: minutes, questionCount: kind === 'mission' ? 0 : questions, tags, difficulty,
  lastResult: result, toReview: false, mission: null, proposed: false,
});
const banks = {
  lecture: [series('a1-x-lect-01', 'Une annonce de logement', { questions: 6, tags: ['thema:wohnen'] }), series('a1-x-lect-02', 'Un message de Lena', { questions: 6, tags: ['thema:freizeit'], difficulty: 2 })],
  ecoute: [series('a1-x-ecout-01', 'À la gare : les annonces', { questions: 6, tags: ['thema:reisen'] }), series('a1-x-ecout-02', 'Au café : commander', { questions: 6, tags: ['thema:essen'], difficulty: 2 })],
  vocabulaire: [
    series('a1-x-voc-01', 'La famille', { tags: ['thema:familie'], result: { correct: 7, total: 8, submittedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() } }),
    series('a1-x-voc-02', 'Les nombres et les prix', { tags: ['thema:zahlen', 'thema:einkaufen'] }),
  ],
  grammaire: [series('a1-x-gram-01', 'Le verbe « sein »', { tags: ['gram:sein-haben'] }), series('a1-x-gram-02', 'Les articles der, die, das', { tags: ['gram:artikel'], difficulty: 2 })],
  prononciation: [series('a1-x-pron-01', 'Voyelles longues et courtes', { questions: 6 })],
  ecrit: [series('a1-x-ecrit-01', 'Un message pour se présenter', { kind: 'mission', minutes: 15, tags: ['thema:familie'] })],
  oral: [series('a1-x-oral-01', 'Se présenter en quelques phrases', { kind: 'mission', minutes: 6 })],
};
const skillView = (skill) => {
  const items = banks[skill];
  const scored = items.filter((item) => item.lastResult);
  return {
    skill, group: groups[skill], label: labels[skill], moduleId: `a1-x-${skill}`, seriesCount: items.length, done: scored.length, toReview: 0,
    averagePercent: scored.length ? Math.round(scored.reduce((sum, item) => sum + item.lastResult.correct / item.lastResult.total, 0) / scored.length * 100) : null,
    series: items,
  };
};
const overview = () => ({
  languageId: 'de',
  levels: [
    { levelCode: 'A1', levelTitle: 'Allemand A1', current: true, practiceVersionId: 'p-a1-1', certificationVersionId: null },
    { levelCode: 'A2', levelTitle: 'Allemand A2', current: false, practiceVersionId: 'p-a2-1', certificationVersionId: null },
  ],
  level: 'A1',
  skills: ['lecture', 'ecoute', 'vocabulaire', 'grammaire', 'prononciation', 'ecrit', 'oral'].map(skillView),
  certification: null,
  recommendations: [
    { reason: 'start', skill: 'lecture', activityId: 'a1-x-lect-01', title: 'Une annonce de logement', text: 'Une première série de compréhension écrite, courte, pour vous lancer.' },
    { reason: 'start', skill: 'ecoute', activityId: 'a1-x-ecout-01', title: 'À la gare : les annonces', text: 'Une première série de compréhension orale, courte, pour vous lancer.' },
    { reason: 'start', skill: 'grammaire', activityId: 'a1-x-gram-01', title: 'Le verbe « sein »', text: 'Une première série de grammaire, courte, pour vous lancer.' },
  ],
});

/** Vue d'ensemble (avec ou sans `?level=`) et propositions ; rien d'autre. */
export function api(role, method, rawPath) {
  const [path] = rawPath.split('?');
  if (method !== 'GET') return undefined;
  if (path === '/learning/practice') return overview();
  if (path === '/learning/practice-recommendations') return [];
  return undefined;
}

export const screens = [
  // Élève : espace exercices
  { name: 'exercices-accueil', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1', settle()) },
  { name: 'exercices-certification-entree', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1', scrollTo('.xs-cert')) },
  { name: 'exercices-debutant', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', none, '/espace/exercices', settle()) },
  { name: 'exercices-type', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1/grammaire', settle()) },
  { name: 'exercices-type-ecrit', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1/ecrit', settle()) },
  { name: 'exercices-serie', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1/grammaire/b1-x-gram-02', settle(1000)) },
  { name: 'exercices-modele', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1/certification/1', settle()) },
  { name: 'exercices-partie', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1/certification/1/b1-c1-lesen-1', settle(1000)) },
  { name: 'exercices-chronometre', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1/certification/1/b1-c1-lesen-3', startTimer) },
  { name: 'exercices-sprechen', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1/certification/1/b1-c1-sprechen-1', settle(1000)) },
  // Élève : bibliothèque (bandeau), corrigé du bilan d'entraînement, accueil
  { name: 'exercices-bibliotheque', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/bibliotheque?niveau=B1', scrollTo('.xs-lib-banner')) },
  { name: 'exercices-bilan-corrige', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/bibliotheque?niveau=B1', submitExam) },
  { name: 'exercices-accueil-eleve', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', none, '/espace', scrollTo('.xs-home-card')) },
  // Professeur : fiche de Léa, onglet « Entraînement »
  { name: 'exercices-prof', role: 'teacher', path: '/espace', setup: scenario('professeur', none, `/espace/eleves/${LEA}?onglet=entrainement`, settle(900)) },
  { name: 'exercices-prof-proposer', role: 'teacher', path: '/espace', setup: scenario('professeur', none, `/espace/eleves/${LEA}?onglet=entrainement`, async (page) => {
    await page.getByRole('button', { name: 'Proposer une série' }).first().click();
    await page.waitForTimeout(700);
  }) },
  // Administration : genres de versions dans l'éditeur du catalogue
  { name: 'exercices-catalogue', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/catalogue', async (page) => {
    await page.getByRole('radio', { name: /^Entraînement/ }).click();
    await page.waitForTimeout(600);
  }) },
  { name: 'exercices-editeur-banque', role: 'admin', path: '/espace', setup: scenario('admin', none, `/espace/catalogue/versions/${PRACTICE_B1}`, scrollTo('[data-path="modules[0].activities[0].practice"]')) },
  { name: 'exercices-editeur-modele', role: 'admin', path: '/espace', setup: scenario('admin', none, `/espace/catalogue/versions/${CERTIFICATION_B1}`, async (page) => {
    // Plan ouvert en grand écran ; sur mobile, il est replié et l'éditeur montre la première partie.
    await page.getByRole('navigation', { name: 'Plan des modèles' }).getByRole('button', { name: /Modell 1/ }).first().click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    await scrollTo('[data-path="modules[0].practice"]')(page);
  }) },
];
