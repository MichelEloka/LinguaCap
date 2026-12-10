// Examen de passage (EVO-017, lot F8) : présentation, épreuves au chronomètre (Lesen, Hören, Schreiben, Sprechen), pause
// de 10 minutes avant l'épreuve écrite suivante, copie remise, correction par épreuve, résultats (à repasser, validé avec
// les équivalences du niveau), carte de la fiche élève, réouverture d'une épreuve et sa reprise par l'élève, banque
// d'examens lue dans le catalogue.
//
// Écrans « examen-* » : comme reports.mjs, les réponses viennent du simulateur de l'application (src/integration/mock-api.ts
// et son extension mock-exams.ts), chaque écran partant d'un état neuf. Nora (A1 vers A2) passe l'examen A1 ; Awa a
// échoué à l'examen A2 (Hören sous le seuil). Ce module ne répond à aucune route par défaut.
//
//   node scripts/ui-preview/index.mjs examen-presentation examen-hoeren examen-correction … --out <dossier>
import { scenario } from './90-contenus-v4.mjs';

const NORA = '00000000-0000-4000-8000-000000000105';
const AWA = '00000000-0000-4000-8000-000000000104';
const A1_BANK = 'e0000000-0000-4000-8000-0000000000a1';
const SECTIONS = ['lesen', 'hoeren', 'schreiben', 'sprechen'];
const LETTER = 'Liebe Anna,\nvielen Dank für die Einladung! Ich komme gern am Samstag um 19 Uhr. Ich bringe einen Kuchen mit.\nViele Grüße\nNora';

const settle = (ms = 900) => async (page) => { await page.waitForTimeout(ms); };
const none = () => undefined;
const unwrap = (result) => (result && typeof result === 'object' && 'body' in result && 'status' in result ? result.body : result);

const enrollmentOf = (mock) => mock.state().paths.find((path) => path.learnerId === NORA).steps.find((step) => step.status === 'active').enrollmentId;
const examPage = (data) => `/espace/evaluation/${data.enrollmentId}/final`;

/** Nora ouvre l'examen A1 : sujet tiré au sort, aucune épreuve commencée. */
async function opened(mock) {
  await mock.as('eleve-parcours')('/learning/path');
  const enrollmentId = enrollmentOf(mock);
  const exam = unwrap(await mock.as('eleve-parcours')('/assessments/exams', { method: 'POST', body: { enrollmentId, kind: 'final' } }));
  return { enrollmentId, exam };
}

/** Sujet tiré (avec le corrigé) lu dans la banque du catalogue. */
async function variantOf(mock, exam) {
  const doc = await mock.as('admin')(`/catalogue/versions/${A1_BANK}`);
  return doc.variants.find((variant) => variant.label === exam.variantLabel) ?? doc.variants[0];
}

/** Épreuves passées dans l'ordre jusqu'à `until` (exclue, puis démarrée si `start`) ; `correct` : bonnes réponses et productions. */
const passed = (until, { start = false, correct = false } = {}) => async (mock) => {
  const data = await opened(mock);
  const nora = mock.as('eleve-parcours');
  const variant = await variantOf(mock, data.exam);
  const base = `/assessments/exams/${data.exam.id}`;
  for (const section of SECTIONS) {
    if (section === until && !start) break;
    await nora(`${base}/sections/${section}/start`, { method: 'POST', body: {} });
    if (section === until) break;
    const parts = variant.parts.filter((part) => part.section === section);
    const answers = {};
    const texts = {};
    for (const part of parts) {
      if (part.mode === 'closed') {
        answers[part.id] = Object.fromEntries(part.questions.map((question, index) => {
          const right = question.options.find((option) => option.correct) ?? question.options[0];
          // Échec : une réponse sur deux fausse en Hören.
          const wrong = !correct && section === 'hoeren' && index % 2 === 0;
          return [question.id, (wrong ? question.options.find((option) => !option.correct) ?? right : right).id];
        }));
      } else if (part.mode === 'written') texts[part.id] = LETTER;
      else if (correct) {
        const reservation = unwrap(await nora(`${base}/recordings`, { method: 'POST', body: { partId: part.id, mimeType: 'audio/webm', size: 48_000 } }));
        await nora(`${base}/recordings/${reservation.id}/finalize`, { method: 'POST', body: {} });
      }
    }
    if (section !== 'sprechen') await nora(`${base}/answers`, { method: 'PUT', body: { answers, texts } });
    await nora(`${base}/sections/${section}/submit`, { method: 'POST', body: {} });
  }
  return { ...data, variant };
};

/** Copie remise puis corrigée par Marie Weber : tout juste (validé) ou Hören sous le seuil et oral absent (à repasser). */
const graded = (correct) => async (mock) => {
  const data = await passed(null, { correct })(mock);
  const parts = Object.fromEntries(data.variant.parts.filter((part) => part.mode !== 'closed').map((part) => [part.id, {
    points: Object.fromEntries((part.criteria ?? []).map((criterion) => [criterion.id, correct ? criterion.maxPoints : Math.ceil(criterion.maxPoints / 2)])),
    comment: correct ? 'Message complet, clair et bien construit.' : '',
  }]));
  await mock.as('professeur')(`/assessments/exams/${data.exam.id}/grading`, { method: 'POST', body: {
    parts, feedback: correct ? 'Très bon examen, Nora : le niveau A2 s’ouvre.' : 'Reprenez l’écoute des annonces avant le prochain essai.',
  } });
  return data;
};

/** Lesen terminée, puis rouverte par Marie Weber (+5 min) : l'élève la reprend. */
async function reopenedLesen(mock) {
  const data = await passed('hoeren')(mock);
  await mock.as('professeur')(`/assessments/exams/${data.exam.id}/sections/lesen/reopen`, { method: 'POST',
    body: { extraMinutes: 5, reason: 'Coupure de connexion pendant la partie 2, signalée par l’élève.' } });
  return data;
}

const startDialog = async (page) => {
  await page.getByRole('button', { name: /Commencer l’épreuve Lesen/ }).click();
  await page.waitForTimeout(700);
};
const writing = async (page) => {
  await page.getByRole('textbox', { name: 'Votre texte' }).first().fill(LETTER);
  await page.waitForTimeout(1_200);
};
const scrollTo = (selector) => async (page) => {
  await page.locator(selector).first().scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(700);
};
const reopenDrawer = async (page) => {
  await page.getByRole('button', { name: 'Rouvrir l’épreuve Lesen' }).click();
  const drawer = page.getByRole('dialog', { name: 'Rouvrir l’épreuve Lesen' });
  await drawer.getByLabel('Incident constaté').fill('Coupure de connexion pendant la partie 2, signalée par l’élève.');
  await page.waitForTimeout(700);
};
const synthesis = async (page) => {
  await page.getByRole('tab', { name: 'Synthèse' }).click();
  await page.waitForTimeout(700);
};

export const screens = [
  { name: 'examen-presentation', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', opened, examPage, settle()) },
  { name: 'examen-demarrer', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', opened, examPage, startDialog) },
  { name: 'examen-lesen', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', passed('lesen', { start: true }), examPage, settle()) },
  { name: 'examen-hoeren', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', passed('hoeren', { start: true }), examPage, settle()) },
  { name: 'examen-schreiben', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', passed('schreiben', { start: true }), examPage, writing) },
  { name: 'examen-sprechen', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', passed('sprechen', { start: true }), examPage, settle()) },
  { name: 'examen-pause', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', passed('hoeren'), examPage, settle()) },
  { name: 'examen-reprise', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', reopenedLesen, examPage, settle()) },
  { name: 'examen-suite', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', passed('schreiben'), examPage, settle()) },
  { name: 'examen-remis', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', passed(null), examPage, settle()) },
  { name: 'examen-correction', role: 'teacher', path: '/espace', setup: scenario('professeur', passed(null), (data) => `/espace/corrections/${data.exam.id}`, settle(1_200)) },
  { name: 'examen-correction-synthese', role: 'teacher', path: '/espace', setup: scenario('professeur', passed(null), (data) => `/espace/corrections/${data.exam.id}`, synthesis) },
  { name: 'examen-resultat-echec', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', graded(false), examPage, settle()) },
  { name: 'examen-resultat-valide', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', graded(true), examPage, settle()) },
  { name: 'examen-parcours-echec', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', graded(false), '/espace/planning', settle(1_200)) },
  { name: 'examen-fiche-awa', role: 'teacher', path: '/espace', setup: scenario('professeur', none, `/espace/eleves/${AWA}?onglet=parcours`, scrollTo('.ev-staff')) },
  { name: 'examen-reouverture', role: 'teacher', path: '/espace', setup: scenario('professeur', passed('hoeren'), `/espace/eleves/${NORA}?onglet=parcours`, reopenDrawer) },
  { name: 'examen-catalogue', role: 'admin', path: '/espace', setup: scenario('admin', none, `/espace/catalogue/versions/${A1_BANK}`, settle(1_200)) },
];
