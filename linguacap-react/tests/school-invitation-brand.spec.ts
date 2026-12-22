import { expect as baseExpect, test, type Page } from '@playwright/test';

// EVO-117 · invitation d'une école à son image, sur le simulateur : Inès Bernard, invitée par Marie Weber dans l'École
// des Tilleuls (bleu marine, sans logo). La page d'activation et la page d'attente montrent d'abord l'école (initiale à
// défaut de logo, nom, « avec LinguaKlar ») à sa couleur ; une invitation hors école garde l'image de LinguaKlar.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 90_000 });

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const palette = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-palette'));

test('activation d’un compte invité par une école : logo ou initiale, nom « avec LinguaKlar », couleur de l’école', async ({ page }) => {
  await page.goto('/activer-compte?as=invitation-attente&reset=1');
  const brand = page.locator('.acc-school');
  await expect(brand).toBeVisible(FIRST_LOAD);
  await expect(brand).toContainText('École des Tilleuls');
  await expect(brand.getByRole('img', { name: 'LinguaKlar' })).toBeVisible();
  // Sans logo réglé : l'initiale de l'école sur sa couleur.
  await expect(brand.locator('.acc-school-initial')).toHaveText('É');
  await expect(page.getByRole('heading', { name: '« École des Tilleuls » vous invite à apprendre l’allemand.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Activer mon compte', level: 1 })).toBeVisible();
  await expect(page.getByText(/Bienvenue dans « École des Tilleuls » !/)).toBeVisible();
  await expect.poll(() => palette(page)).toBe('marine');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(brand).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(brand).toBeVisible();
});

test('page d’attente d’un compte invité par une école, puis invitation hors école à l’image de LinguaKlar', async ({ page }) => {
  await page.goto('/espace?as=invitation-attente&reset=1');
  await expect(page.getByRole('heading', { name: 'Votre compte attend la validation de l’équipe', level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.locator('.acc-school')).toContainText('École des Tilleuls');
  await expect.poll(() => palette(page)).toBe('marine');

  // Compte de l'école d'origine LinguaKlar : aucune école en tête, logo de LinguaKlar.
  await page.goto('/activer-compte?as=eleve-autonome');
  await expect(page.getByRole('heading', { name: 'Activer mon compte', level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.locator('.acc-school')).toHaveCount(0);
  await expect(page.locator('.acc-logo')).toBeVisible();
});
