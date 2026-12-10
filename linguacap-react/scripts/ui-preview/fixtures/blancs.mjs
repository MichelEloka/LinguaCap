// Examens blancs de l'espace exercices (EVO-018, EVO-020, lot F9) : bloc de l'accueil, présentation d'un sujet au format
// de type telc Deutsch B1, Lesen au chronomètre et Sprachbausteine (banque de 15 mots), pause entre deux épreuves écrites,
// oral à la suite, préparation de l'oral, résultat par blocs (écrit et oral) avec le corrigé, copie à corriger, carte de
// la fiche élève avec le réglage d'auto-évaluation, banque d'examens blancs lue dans le catalogue.
//
// Écrans « blanc-* » : comme exams.mjs, les réponses viennent du simulateur de l'application (src/integration/mock-api.ts
// et son extension mock-blancs.ts), chaque écran partant d'un état neuf. Léa (B1) a un sujet telc corrigé (oral sous le
// seuil) ; l'écran de la copie lui fait d'abord remettre le sujet Goethe. Ce module ne répond à aucune route par défaut.
//
//   node scripts/ui-preview/index.mjs blanc-bloc blanc-presentation blanc-sprachbausteine … --out <dossier>
import { scenario } from './90-contenus-v4.mjs';

const LEA = '00000000-0000-4000-8000-000000000102';
const B1_BANK = 'f0000000-0000-4000-8000-0000000000b1';
const SUBJECT = '/espace/exercices/b1/blancs/b1-m1';
const LETTER = 'Sehr geehrte Frau Weber,\nich schreibe Ihnen wegen der neuen Hausordnung. Die Ruhezeiten sind für mich kein Problem, aber die Fahrräder im Hof sind wichtig.\nMit freundlichen Grüßen\nLéa';

const settle = (ms = 900) => async (page) => { await page.waitForTimeout(ms); };
const none = () => undefined;
const unwrap = (result) => (result && typeof result === 'object' && 'body' in result && 'status' in result ? result.body : result);
const scrollTo = (selector) => async (page) => {
  await page.locator(selector).first().scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(700);
};

/** Léa remet le sujet Goethe B1 (la graine n'a aucune copie en attente) : productions à corriger par Marie Weber. */
async function goetheSubmitted(mock) {
  const lea = mock.as('eleve-suivi');
  const exam = unwrap(await lea('/assessments/mock-exams', { method: 'POST', body: { levelCode: 'B1', source: 'mock', number: 2 } }));
  const base = `/assessments/mock-exams/${exam.id}`;
  for (const section of ['lesen', 'hoeren', 'schreiben', 'sprechen']) {
    await lea(`${base}/sections/${section}/start`, { method: 'POST', body: {} });
    const view = unwrap(await lea(base));
    const parts = view.definition.parts.filter((part) => part.section === section);
    const answers = Object.fromEntries(parts.filter((part) => part.mode === 'closed')
      .map((part) => [part.id, Object.fromEntries(part.questions.map((question) => [question.id, question.options[0]?.id ?? '']))]));
    const texts = Object.fromEntries(parts.filter((part) => part.mode === 'written').map((part) => [part.id, LETTER]));
    if (section !== 'sprechen') await lea(`${base}/answers`, { method: 'PUT', body: { answers, texts } });
    await lea(`${base}/sections/${section}/submit`, { method: 'POST', body: {} });
  }
  return attempts(mock);
}

/** Tentatives de Léa en B1 (sujets telc et Goethe). */
async function attempts(mock) {
  const list = await mock.as('eleve-suivi')('/assessments/mock-exams?level=B1');
  const subjects = list.formats.flatMap((group) => group.subjects);
  const of = (key) => subjects.find((subject) => subject.key === key)?.attempts[0] ?? null;
  return { graded: of('b1-m1'), pending: of('b1-m2') };
}

/** Léa ouvre le sujet telc B1 et passe les épreuves jusqu'à `until` (exclue, puis démarrée si `start`). */
const passed = (until, { start = false } = {}) => async (mock) => {
  const lea = mock.as('eleve-suivi');
  const exam = unwrap(await lea('/assessments/mock-exams', { method: 'POST', body: { levelCode: 'B1', source: 'mock', number: 1 } }));
  const base = `/assessments/mock-exams/${exam.id}`;
  for (const section of ['lesen', 'hoeren', 'schreiben', 'sprechen']) {
    if (section === until && !start) break;
    await lea(`${base}/sections/${section}/start`, { method: 'POST', body: {} });
    if (section === until) break;
    const view = unwrap(await lea(base));
    const parts = view.definition.parts.filter((part) => part.section === section);
    const answers = {};
    const texts = {};
    for (const part of parts) {
      if (part.mode === 'closed') answers[part.id] = Object.fromEntries(part.questions.map((question) => [question.id, question.options[0]?.id ?? '']));
      else if (part.mode === 'written') texts[part.id] = LETTER;
    }
    if (section !== 'sprechen') await lea(`${base}/answers`, { method: 'PUT', body: { answers, texts } });
    await lea(`${base}/sections/${section}/submit`, { method: 'POST', body: {} });
  }
  return { exam };
};

const wordBank = async (page) => {
  // Bureau : partie choisie dans la colonne ; mobile (colonne masquée) : « Partie suivante » trois fois.
  const teil = page.getByRole('button', { name: /Teil 4 · Sprachbausteine/ });
  if (await teil.isVisible().catch(() => false)) await teil.click();
  else for (let index = 0; index < 3; index += 1) await page.getByRole('button', { name: 'Partie suivante' }).click().catch(() => undefined);
  const gaps = page.locator('.ev-gap select');
  await gaps.nth(0).selectOption({ index: 1 }).catch(() => undefined);
  await gaps.nth(1).selectOption({ index: 2 }).catch(() => undefined);
  await page.locator('.ev-wordbank-part').scrollIntoViewIfNeeded().catch(() => undefined);
  await page.waitForTimeout(900);
};
const openReview = async (page) => {
  await page.locator('.mk-correction summary').first().click().catch(() => undefined);
  await scrollTo('.mk-correction')(page);
};

export const screens = [
  { name: 'blanc-bloc', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1#examens-blancs', scrollTo('#examens-blancs')) },
  { name: 'blanc-presentation', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, SUBJECT, settle()) },
  { name: 'blanc-lesen', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', passed('lesen', { start: true }), SUBJECT, settle()) },
  { name: 'blanc-sprachbausteine', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', passed('lesen', { start: true }), SUBJECT, wordBank) },
  { name: 'blanc-pause', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', passed('hoeren'), SUBJECT, settle()) },
  { name: 'blanc-oral-suite', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', passed('sprechen'), SUBJECT, settle()) },
  { name: 'blanc-preparation', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', passed('sprechen', { start: true }), SUBJECT, settle()) },
  { name: 'blanc-resultat', role: 'learner', path: '/espace',
    setup: scenario('eleve-suivi', attempts, (data) => `${SUBJECT}?tentative=${data.graded?.id ?? ''}`, settle(1_200)) },
  { name: 'blanc-corrige', role: 'learner', path: '/espace',
    setup: scenario('eleve-suivi', attempts, (data) => `${SUBJECT}?tentative=${data.graded?.id ?? ''}`, openReview) },
  { name: 'blanc-copie', role: 'teacher', path: '/espace',
    setup: scenario('professeur', goetheSubmitted, (data) => `/espace/corrections/${data.pending?.id ?? ''}?blanc=1`, settle(1_200)) },
  { name: 'blanc-fiche', role: 'teacher', path: '/espace', setup: scenario('professeur', none, `/espace/eleves/${LEA}?onglet=entrainement`, scrollTo('.mk-staff')) },
  { name: 'blanc-catalogue', role: 'admin', path: '/espace', setup: scenario('admin', none, `/espace/catalogue/versions/${B1_BANK}`, settle(1_200)) },
];
