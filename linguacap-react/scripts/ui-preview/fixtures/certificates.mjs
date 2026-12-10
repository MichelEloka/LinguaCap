// Équivalences avec les certificats (EVO-019, lot F8) : choix de l'objectif, parcours de l'élève, espace exercices
// (liste du niveau, bloc repliable du modèle de certification) et saisie dans l'éditeur du catalogue (B2 avec TestDaF,
// examen qui couvre plusieurs niveaux). Le résultat validé de l'examen de passage, avec ses équivalences, est dans exams.mjs.
//
// Écrans « equivalences-* » : les réponses viennent du simulateur de l'application (src/integration/mock-api.ts), chaque
// écran partant d'un état neuf. Ce module ne répond à aucune route par défaut.
//
//   node scripts/ui-preview/index.mjs equivalences-objectif equivalences-editeur … --out <dossier>
import { scenario } from './90-contenus-v4.mjs';

const none = () => undefined;
const scrollTo = (selector) => async (page) => {
  await page.locator(selector).first().scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(700);
};
/** Accueil d'Hugo : allemand, débutant déclaré, puis objectif B1. */
const objective = async (page) => {
  await page.getByRole('radio', { name: /Allemand/ }).check();
  await page.getByRole('button', { name: 'Choisir cette langue' }).click();
  await page.getByRole('button', { name: /Je n’ai jamais étudié/ }).click();
  await page.getByRole('button', { name: /Choisir mon objectif/ }).click();
  await page.getByRole('group', { name: 'Niveau visé' }).getByRole('radio', { name: /B1 · Seuil/ }).check();
  await scrollTo('.lo-certificates')(page);
};
const openDetails = async (page) => {
  await page.locator('details.ceq summary').first().click();
  await scrollTo('details.ceq')(page);
};
const editLevel = (code) => async (page) => {
  await page.getByRole('button', { name: `Modifier le niveau ${code}` }).click();
  await page.waitForTimeout(600);
  await page.getByRole('group', { name: 'Équivalences avec les certificats' }).getByText('TestDaF').first()
    .scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
  await page.locator('.ed-certificate').last().scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(700);
};

export const screens = [
  { name: 'equivalences-objectif', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', none, '/espace', objective) },
  { name: 'equivalences-parcours', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', none, '/espace/planning', scrollTo('.lpa-certificates')) },
  { name: 'equivalences-exercices', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1', scrollTo('.ceq.is-list')) },
  { name: 'equivalences-certification', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/exercices/b1/certification/1', openDetails) },
  { name: 'equivalences-editeur', role: 'admin', path: '/espace', setup: scenario('admin', none, '/espace/catalogue', editLevel('B2')) },
];
