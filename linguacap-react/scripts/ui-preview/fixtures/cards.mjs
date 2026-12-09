// Cartes de révision (EVO-047, lot F3) : page « Mes cartes » (accueil du jeu, recto, verso, faces « genre » et
// « prononciation », bilan de fin de séance, réglages, jeu vide), carte « Cartes du jour » de l'accueil élève, étape
// facultative « Cartes du jour » de la révision d'un module et statistiques en lecture seule sur la fiche élève.
//
// Comme 90-contenus-v4.mjs, les réponses viennent du simulateur de l'application (src/integration/mock-api.ts et son
// extension mock-cards.ts) : chaque écran part d'un état neuf. Léa (« eleve-suivi ») a un historique de révisions sur
// trois modules commencés, Nora (« eleve-parcours ») a commencé « a1-hallo », Hugo (« eleve-autonome ») aucun module.
// Ce module ne répond à aucune route par défaut.
//
//   node scripts/ui-preview/index.mjs cartes-accueil cartes-recto cartes-verso … --out <dossier>
import { scenario } from './90-contenus-v4.mjs';

const LEA = '00000000-0000-4000-8000-000000000102';
const NORA = '00000000-0000-4000-8000-000000000105';

const settle = (ms = 700) => async (page) => { await page.waitForTimeout(ms); };
const both = (...actions) => async (page, data) => { for (const action of actions) await action(page, data); };

/** Ouvre la séance de cartes de la page « Mes cartes ». */
const start = async (page) => {
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  await page.locator('.rc-card').waitFor();
  await page.waitForTimeout(500);
};
const flip = async (page) => {
  await page.getByRole('button', { name: 'Voir la réponse' }).click();
  await page.waitForTimeout(700);
};
const facetOf = async (page) => (await page.locator('.rc-card').getAttribute('class'))?.match(/is-(meaning|recall|gender|pronunciation)/)?.[1];

/** Passe les cartes (« Bien », ou une réponse sur la face « genre ») jusqu'à la face voulue. */
const advanceTo = (facet) => async (page) => {
  for (let index = 0; index < 40; index++) {
    if (await facetOf(page) === facet) { await page.waitForTimeout(500); return; }
    if (await facetOf(page) === 'gender') {
      await page.locator('.rc-gender').first().click();
      await page.getByRole('button', { name: 'Carte suivante' }).click();
    } else {
      await page.getByRole('button', { name: 'Voir la réponse' }).click();
      await page.getByRole('button', { name: /^Bien,/ }).click();
    }
    await page.waitForTimeout(150);
  }
  throw new Error(`Aucune face « ${facet} » dans la séance.`);
};
/** Face « genre » : choisit un article faux pour montrer la correction. */
const wrongArticle = async (page) => {
  // Le verso (déjà rendu, masqué) porte le bon article.
  const right = (await page.locator('.rc-card .rc-back .rc-article').first().textContent())?.trim();
  const wrong = ['der', 'die', 'das'].find((article) => article !== right);
  await page.locator(`.rc-gender.is-${wrong}`).click();
  await page.waitForTimeout(700);
};
/** Révise trois cartes puis termine : bilan de fin de séance. */
const finish = async (page) => {
  for (let index = 0; index < 3; index++) {
    if (await facetOf(page) === 'gender') {
      await page.locator('.rc-gender').first().click();
      await page.getByRole('button', { name: 'Carte suivante' }).click();
    } else {
      await page.getByRole('button', { name: 'Voir la réponse' }).click();
      await page.getByRole('button', { name: /^Bien,/ }).click();
    }
    await page.waitForTimeout(200);
  }
  await page.getByRole('button', { name: 'Terminer' }).click();
  await page.waitForTimeout(1200);
};

/** Séance de révision de Nora (« Révision » d'un module), créée par son planning de départ. */
async function reviewSession(mock) {
  const path = mock.state().paths.find((item) => item.learnerId === NORA);
  const session = path?.liveSessions.find((item) => item.items.some((activity) => activity.kind === 'review'));
  if (!session) throw new Error('Séance de révision de Nora introuvable dans le simulateur.');
  return session;
}
const openReview = async (page) => {
  await page.getByRole('button', { name: /Révision/ }).first().click().catch(() => undefined);
  await page.locator('.rc-step').waitFor();
  await page.locator('.rc-step').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
};
const none = async () => undefined;

export const screens = [
  // Élève : page « Mes cartes » et séance
  { name: 'cartes-accueil', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/cartes', settle()) },
  { name: 'cartes-recto', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/cartes', start) },
  { name: 'cartes-verso', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/cartes', both(start, flip)) },
  { name: 'cartes-genre', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/cartes', both(start, advanceTo('gender'))) },
  { name: 'cartes-genre-corrigee', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/cartes',
    both(start, advanceTo('gender'), wrongArticle)) },
  { name: 'cartes-prononciation', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/cartes',
    both(start, advanceTo('pronunciation'))) },
  { name: 'cartes-fin', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/cartes', both(start, finish)) },
  { name: 'cartes-reglages', role: 'learner', path: '/espace', setup: scenario('eleve-suivi', none, '/espace/cartes', async (page) => {
    await page.getByRole('button', { name: 'Réglages' }).first().click();
    await page.waitForTimeout(700);
  }) },
  { name: 'cartes-vide', role: 'learner', path: '/espace', setup: scenario('eleve-autonome', none, '/espace/cartes', settle()) },
  // Élève : accueil et révision d'un module
  { name: 'cartes-accueil-eleve', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', none, '/espace', async (page) => {
    await page.locator('.rc-today').first().scrollIntoViewIfNeeded().catch(() => undefined);
    await page.waitForTimeout(600);
  }) },
  { name: 'cartes-revision-etape', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', reviewSession,
    (session) => `/espace/seance/${session.id}`, openReview) },
  { name: 'cartes-revision-carte', role: 'learner', path: '/espace', setup: scenario('eleve-parcours', reviewSession,
    (session) => `/espace/seance/${session.id}`, both(openReview, async (page) => {
      await page.locator('.rc-step').getByRole('button', { name: 'Commencer les cartes' }).click();
      await page.locator('.rc-step .rc-card').waitFor();
      await page.waitForTimeout(600);
    })) },
  // Professeur : fiche de Léa, onglet « Mots et cartes » (lecture seule)
  { name: 'cartes-prof', role: 'teacher', path: '/espace', setup: scenario('professeur', (mock) => mock.as('eleve-suivi')('/learning/cards/summary'),
    `/espace/eleves/${LEA}?onglet=cine`, async (page) => {
    await page.locator('.rc-staff').first().scrollIntoViewIfNeeded().catch(() => undefined);
    await page.waitForTimeout(600);
  }) },
];
