// Objectif « certificat » et date de session (EVO-021, lot F10) : choix du certificat à l'accueil (date de session,
// correctif, examens blancs au format dans le rythme), accueil, parcours et contrat de l'élève, élément « examen blanc »
// d'une séance (composant du lot F9), avenant ; côté professeur, fiche, parcours et contrats d'Awa et de Nora.
//
// Écrans « objectif-* » : les réponses viennent du simulateur de l'application (src/integration/mock-api.ts, avec
// mock-goals.ts), chaque écran partant d'un état neuf. Ce module ne répond à aucune route par défaut.
//
//   node scripts/ui-preview/index.mjs objectif-certificat objectif-parcours … --out <dossier>
import { scenario } from './90-contenus-v4.mjs';

const AWA = '00000000-0000-4000-8000-000000000104';
const TELC_A1 = { name: 'telc Deutsch A1', issuer: 'telc' };
const iso = (offset = 0) => { const date = new Date(); date.setDate(date.getDate() + offset); return date.toISOString().slice(0, 10); };
const none = () => undefined;
const settle = (ms = 700) => async (page) => { await page.waitForTimeout(ms); };
const scrollTo = (selector) => async (page) => {
  await page.locator(selector).first().scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(700);
};
const both = (...actions) => async (page, data) => { for (const action of actions) await action(page, data); };

/** Léa : débutante, objectif « telc Deutsch A1 » avec une session, planning validé ; contrat accepté si demandé. */
const certificatePath = (accepted = false) => async (mock) => {
  const lea = mock.as('eleve-suivi');
  const placement = await lea('/assessments/placements', { method: 'POST', body: { languageId: 'de', declaredBeginner: true } });
  const path = await lea('/learning/paths', { method: 'POST', body: {
    placementAttemptId: placement.id, targetLevel: 'A1', startDate: iso(), targetDate: iso(80), targetCertificate: TELC_A1, examDate: iso(110),
  } });
  const proposal = await lea(`/learning/paths/${path.id}/availability`, { method: 'PUT', body: { days: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, sessions: 1, minutes: 45 })) } });
  await lea(`/learning/paths/${path.id}/proposal/validate`, { method: 'POST', body: { number: proposal.number } });
  if (accepted) await mock.as('professeur')(`/learning/paths/${path.id}/contracts/1/accept`, { method: 'POST', body: {} });
  const record = mock.state().paths.find((item) => item.id === path.id);
  return { pathId: path.id, mockSession: record.liveSessions.find((session) => session.items.some((item) => item.kind === 'mock'))?.id };
};

/** Nora propose un avenant « telc Deutsch A2 » (en attente du professeur). */
async function noraAmendment(mock) {
  const nora = mock.as('eleve-parcours');
  const view = await nora('/learning/path');
  const terms = view.contract.current.terms;
  await nora(`/learning/paths/${view.id}/contracts`, { method: 'POST', body: {
    targetLevel: 'A2', targetDate: terms.targetDate, weeklyMinutes: terms.weeklyMinutes + 30,
    targetCertificate: { name: 'telc Deutsch A2', issuer: 'telc' }, examDate: null, note: 'Je voudrais passer le telc A2 en fin de parcours.',
  } });
  return { pathId: view.id };
}

/** Accueil de Léa jusqu'au choix « Viser un certificat » (telc Deutsch A1). */
const chooseCertificate = async (page) => {
  await page.getByRole('button', { name: /Je n’ai jamais étudié/ }).click();
  await page.getByRole('button', { name: /Choisir mon objectif/ }).click();
  await page.getByRole('radiogroup', { name: 'Type d’objectif' }).getByRole('radio', { name: 'Viser un certificat' }).click();
  await page.getByRole('group', { name: 'Certificats de niveau A1' }).getByRole('radio', { name: /telc Deutsch A1/ }).check();
  await page.waitForTimeout(900);
};
const sessionConflict = async (page) => {
  await chooseCertificate(page);
  await page.getByRole('button', { name: /^6 mois, jusqu’au/ }).click();
  await page.getByLabel(/Date de votre session d’examen/).fill(iso(60));
  await page.waitForTimeout(900);
  await scrollTo('.cg-choice')(page);
};
const moreWeeks = async (page) => {
  await page.getByRole('button', { name: /semaines? de plus/ }).click();
  await page.waitForTimeout(700);
};
/** Accueil complet de Léa jusqu'à « C'est parti » (objectif « telc Deutsch A1 », jours proposés, planning validé). */
const toStart = async (page) => {
  await chooseCertificate(page);
  await page.getByRole('button', { name: /Valider mon objectif/ }).click();
  await page.getByRole('button', { name: /Voir mon planning/ }).click({ timeout: 20_000 });
  await page.getByRole('button', { name: /Valider mon planning/ }).click({ timeout: 20_000 });
  await page.locator('.lo-start-certificate').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(3_000);
  await page.locator('.lo-start-certificate').evaluate((element) => element.scrollIntoView({ block: 'center' })).catch(() => undefined);
  await page.waitForTimeout(1_500);
};
const openMock = async (page) => {
  await page.getByRole('button', { name: /1er examen blanc au format/ }).first().click();
  await page.waitForTimeout(1_200);
};
const amendment = async (page) => {
  await page.getByRole('button', { name: /Proposer un avenant/ }).first().click();
  await page.waitForTimeout(1_000);
};
const learnerAmendment = async (page) => {
  await amendment(page);
  await page.getByRole('dialog').getByLabel('Mon objectif').selectOption({ label: 'telc Deutsch A2' });
  await page.waitForTimeout(1_000);
};
const openNora = async (page) => {
  await page.getByRole('button', { name: 'Nora Lefèvre', exact: true }).click();
  await page.waitForTimeout(1_000);
};

export const screens = [
  // Élève : accueil (choix du certificat)
  { name: 'objectif-certificat', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace', both(chooseCertificate, scrollTo('.cg-kind'))) },
  { name: 'objectif-certificat-choix', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace', both(chooseCertificate, scrollTo('.cg-choice'))) },
  { name: 'objectif-certificat-session', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace', sessionConflict) },
  { name: 'objectif-certificat-rythme', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace', both(chooseCertificate, scrollTo('.cg-mocks'))) },
  // Élève : « C'est parti » (planning validé, accueil pas encore quitté), puis accueil, parcours, contrat et séance
  { name: 'objectif-cest-parti', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace', toStart) },
  { name: 'objectif-accueil', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', certificatePath(true), '/espace', scrollTo('.ld-goal-certificate')) },
  { name: 'objectif-parcours', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', certificatePath(true), '/espace/planning', settle()) },
  { name: 'objectif-parcours-seances', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', certificatePath(true), '/espace/planning', both(moreWeeks, scrollTo('.cg-mock-badge'))) },
  { name: 'objectif-contrat', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', certificatePath(true), '/espace/contrat', scrollTo('.lct-current')) },
  { name: 'objectif-avenant', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', none, '/espace/contrat', learnerAmendment) },
  { name: 'objectif-seance-examen-blanc', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', certificatePath(true), (data) => `/espace/seance/${data.mockSession}`, openMock) },
  // Professeur
  { name: 'objectif-prof-fiche', role: 'teacher', path: '/espace', setup: scenario('professeur', none, `/espace/eleves/${AWA}`, settle(1_000)) },
  { name: 'objectif-prof-parcours', role: 'teacher', path: '/espace', setup: scenario('professeur', none, `/espace/eleves/${AWA}?onglet=parcours`, scrollTo('.spx-certificate')) },
  { name: 'objectif-prof-avenant', role: 'teacher', path: '/espace', setup: scenario('professeur', none, `/espace/eleves/${AWA}?onglet=parcours`, amendment) },
  { name: 'objectif-prof-contrats', role: 'teacher', path: '/espace', setup: scenario('professeur', noraAmendment, '/espace/contrats', settle(1_000)) },
  { name: 'objectif-prof-contrat-nora', role: 'teacher', path: '/espace', setup: scenario('professeur', noraAmendment, '/espace/contrats', openNora) },
];
