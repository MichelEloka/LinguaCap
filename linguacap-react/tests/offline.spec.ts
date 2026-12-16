import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Mode hors ligne (EVO-067) sur le simulateur (`npm run dev:mock`, port 5191). L'appareil est coupé du réseau par
// Playwright (`setOffline`, comme le mode avion) : bandeau, écrans déjà ouverts resservis depuis l'appareil, révisions de
// cartes et messages gardés puis envoyés au retour d'Internet, action non rejouable refusée avec un message clair.
// Les écrans sont ouverts par la navigation de l'espace (sans rechargement : le serveur de développement est coupé lui aussi).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const offlineBanner = (page: Page) => page.getByText(/^Hors ligne : vous pouvez continuer/);
const backOnline = (page: Page) => page.getByText(/^Connexion rétablie/);
const navigation = (page: Page) => page.getByRole('navigation').first();

/** Révisions de Nora enregistrées par le simulateur (journal des notes). */
async function noraReviews(page: Page) {
  return page.evaluate((learner) => {
    const mock = (window as unknown as { linguacapMock: { state: () => { extensions: { cards: { logs: { learnerId: string }[] } } } } }).linguacapMock;
    return mock.state().extensions.cards.logs.filter((item) => item.learnerId === learner).length;
  }, NORA);
}

async function gradeCard(page: Page) {
  await page.getByRole('button', { name: 'Voir la réponse' }).click();
  await page.getByRole('button', { name: /^Bien,/ }).click();
  await page.waitForTimeout(80);
}

test('hors ligne : bandeau, écrans déjà ouverts, révisions gardées puis envoyées au retour d’Internet', async ({ page, context }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await navigation(page).getByRole('link', { name: 'Mes cartes' }).click();
  await expect(page.getByRole('heading', { name: /cartes à réviser/ })).toBeVisible();
  await navigation(page).getByRole('link', { name: 'Aujourd’hui' }).click();
  await expect(page).toHaveURL(/\/espace$/);

  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();
  // Écran déjà ouvert : il s'affiche depuis l'appareil, avec ses cartes du jour.
  await navigation(page).getByRole('link', { name: 'Mes cartes' }).click();
  await expect(page.getByRole('heading', { name: /cartes à réviser/ })).toBeVisible();
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  await expect(page.locator('.rc-card')).toBeVisible();
  await gradeCard(page);
  await gradeCard(page);
  // Les deux révisions attendent sur l'appareil : rien n'est arrivé au service, aucune erreur affichée.
  await expect(offlineBanner(page)).toContainText('(2 en attente)');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await noraReviews(page)).toBe(0);

  await context.setOffline(false);
  await expect(backOnline(page)).toBeVisible();
  await expect(backOnline(page)).toContainText('2 réponses envoyées');
  await expect(offlineBanner(page)).toHaveCount(0);
  await expect.poll(() => noraReviews(page)).toBe(2);
  // Une file vide : rien ne repart une seconde fois.
  await page.waitForTimeout(500);
  expect(await noraReviews(page)).toBe(2);
});

test('hors ligne : un message attend dans le fil puis part au retour d’Internet', async ({ page, context }) => {
  await page.goto('/espace/messages?as=eleve-suivi&reset=1');
  await page.getByRole('list', { name: 'Conversations' }).getByRole('button', { name: /^Marie Weber/ }).click();
  const thread = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  const field = thread.getByRole('textbox', { name: 'Message' });
  await expect(field).toBeVisible();

  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();
  const text = 'Message écrit dans le train, sans réseau.';
  await field.fill(text);
  await thread.getByRole('button', { name: 'Envoyer' }).click();
  const waiting: Locator = thread.getByRole('article').filter({ hasText: text });
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toContainText('Hors ligne : partira au retour d’Internet');
  await expect(field).toHaveValue('');

  await context.setOffline(false);
  await expect(backOnline(page)).toBeVisible();
  // Le message part une seule fois et prend sa place dans le fil, avec son heure.
  await expect(thread.getByRole('article').filter({ hasText: text }).locator('time')).toBeVisible();
  await expect(thread.getByRole('article').filter({ hasText: text })).toHaveCount(1);
  await expect(thread.getByText('Hors ligne : partira au retour d’Internet')).toHaveCount(0);
});

test('hors ligne : une action non rejouable est refusée avec un message clair, la saisie reste à l’écran', async ({ page, context }) => {
  await page.goto('/espace/profil?as=eleve-parcours&reset=1');
  const bio = page.getByLabel(/Présentation/);
  await expect(bio).toBeVisible();

  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();
  await bio.fill('J’apprends l’allemand dans le métro.');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText(/Vous êtes hors ligne : cette action sera possible au retour d’Internet/)).toBeVisible();
  await expect(bio).toHaveValue('J’apprends l’allemand dans le métro.');

  await context.setOffline(false);
  await expect(backOnline(page)).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('status').getByText('Votre profil est enregistré.')).toBeVisible();
});
