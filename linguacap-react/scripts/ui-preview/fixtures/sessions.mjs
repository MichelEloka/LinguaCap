// Séances et ressources du professeur (EVO-014, lot F6) : panneau d'une séance (activités, menu, note), changement de
// date avec l'aperçu jour par jour, « Mes ressources » (liste, fiche, nouvelle ressource), séance de l'élève avec la
// ressource et la note de son professeur, carte « Proposé par votre professeur » sur l'accueil de l'élève.
//
// Écrans « seances-* », « ressources-* » : comme exchanges.mjs, les réponses viennent du simulateur de l'application
// (src/integration/mock-api.ts et son extension mock-sessions.ts), chaque écran partant d'un état neuf. Données d'exemple :
// Marie Weber, référente de Nora Lefèvre (parcours A1 → A2 commencé aujourd'hui), avec cinq ressources actives.
//
//   node scripts/ui-preview/index.mjs seances-panneau seances-deplacement ressources … --out <dossier>
import { scenario, scrollTo } from './90-contenus-v4.mjs';

const NOTE = 'Écoutez d’abord le dialogue sans lire : notez seulement les prénoms et les villes.';
const MARKET = 'Au marché : les quantités';
const WRITING = 'Écrire : mon week-end en cinq phrases';

const nothing = async () => undefined;

/** Parcours de Nora (vue du professeur) et la deuxième séance à venir. */
async function noraPath(mock) {
  const nora = await mock.as('eleve-parcours')('/me');
  const path = await mock.as('professeur')(`/learning/path?learnerId=${nora.id}`);
  const session = path.sessions.filter((item) => item.status !== 'completed')[1];
  return { nora, path, session };
}
const resourceNamed = async (mock, title) => {
  const { resources } = await mock.as('professeur')('/learning/resources');
  return resources.find((item) => item.title === title);
};

/** Note sur la première activité de la séance, puis la ressource « Au marché » placée avant elle (planning validé). */
async function noteAndResource(mock) {
  const teacher = mock.as('professeur');
  const { path, session } = await noraPath(mock);
  const first = session.activities[0];
  await teacher(`/learning/paths/${path.id}/adjustments`, { method: 'POST', body: { kind: 'note', activityId: first.id, note: NOTE } });
  const resource = await resourceNamed(mock, MARKET);
  const added = await teacher(`/learning/paths/${path.id}/additions`, { method: 'POST',
    body: { stepLevel: session.levelCode, placement: 'before', beforeActivityId: first.id, resourceId: resource.id } });
  await teacher(`/learning/paths/${path.id}/proposal/validate`, { method: 'POST', body: { number: added.proposal.number } });
  const after = await mock.as('eleve-parcours')('/learning/path');
  const target = after.sessions.find((item) => item.activities.some((activity) => activity.id === first.id));
  return { session: target, first };
}

/** Proposition hors planning : la consigne « Écrire : mon week-end », avec une note. */
async function recommended(mock) {
  const { nora } = await noraPath(mock);
  const resource = await resourceNamed(mock, WRITING);
  await mock.as('professeur')('/learning/course-recommendations', { method: 'POST',
    body: { learnerId: nora.id, resourceId: resource.id, note: 'Pour vous entraîner au Perfekt, quand vous aurez un moment.' } });
}

const settle = (ms = 800) => async (page) => { await page.waitForTimeout(ms); };
const both = (...actions) => async (page, data) => { for (const action of actions) await action(page, data); };

/** Fiche de Nora, onglet « Séances », panneau de la deuxième séance à venir. */
const openSession = async (page) => {
  await page.getByRole('link', { name: 'Nora Lefèvre', exact: true }).click();
  await page.getByRole('tab', { name: /Séances/ }).click();
  await page.locator('.staff-session.is-openable .staff-session-body').nth(1).click();
  await page.getByRole('dialog', { name: /^Séance du / }).waitFor();
  await page.waitForTimeout(700);
};
const openMenu = async (page) => {
  await page.getByRole('dialog', { name: /^Séance du / }).getByRole('button', { name: /^Actions pour/ }).first().click();
  await page.waitForTimeout(500);
};
const previewMove = async (page) => {
  const drawer = page.getByRole('dialog', { name: /^Séance du / });
  await drawer.getByRole('button', { name: 'Changer la date' }).click();
  await drawer.locator('.ssd-chip').nth(2).click();
  await drawer.getByRole('button', { name: 'Voir l’aperçu' }).click();
  await drawer.getByText('Créneau retiré').first().waitFor();
  await page.waitForTimeout(700);
};
const openResource = (title) => async (page) => {
  await page.locator('.res-row', { hasText: title }).first().click();
  await page.waitForTimeout(800);
};
const newResource = async (page) => {
  await page.getByRole('button', { name: 'Nouvelle ressource' }).click();
  await page.waitForTimeout(700);
};
const openActivity = (title) => async (page) => {
  await page.getByRole('navigation', { name: 'Activités de la séance' }).getByRole('button', { name: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
    .first().click().catch(() => undefined);
  await page.waitForTimeout(800);
};

export const screens = [
  // Professeur : panneau de séance (avec note et ressource ajoutée), menu d'une activité, aperçu d'un changement de date
  { name: 'seances-panneau', role: 'teacher', path: '/espace', setup: scenario('professeur', noteAndResource, '/espace/eleves', openSession) },
  { name: 'seances-menu', role: 'teacher', path: '/espace', setup: scenario('professeur', nothing, '/espace/eleves', both(openSession, openMenu)) },
  { name: 'seances-deplacement', role: 'teacher', path: '/espace', setup: scenario('professeur', nothing, '/espace/eleves', both(openSession, previewMove)) },
  // Professeur : « Mes ressources »
  { name: 'ressources', role: 'teacher', path: '/espace', setup: scenario('professeur', nothing, '/espace/ressources', settle()) },
  { name: 'ressources-fiche', role: 'teacher', path: '/espace', setup: scenario('professeur', nothing, '/espace/ressources', openResource(MARKET)) },
  { name: 'ressources-nouvelle', role: 'teacher', path: '/espace', setup: scenario('professeur', nothing, '/espace/ressources', newResource) },
  // Élève : séance avec la ressource du professeur, puis la note sur l'activité suivante ; carte de proposition
  { name: 'seances-eleve-ressource', role: 'learner', path: '/espace',
    setup: scenario('eleve-parcours', noteAndResource, (data) => `/espace/seance/${data.session.id}`, openActivity(MARKET)) },
  { name: 'seances-eleve-note', role: 'learner', path: '/espace',
    setup: scenario('eleve-parcours', noteAndResource, (data) => `/espace/seance/${data.session.id}`, async (page, data) => openActivity(data.first.title)(page)) },
  { name: 'seances-eleve-proposition', role: 'learner', path: '/espace',
    setup: scenario('eleve-parcours', recommended, '/espace', scrollTo('Proposé par votre professeur')) },
];
