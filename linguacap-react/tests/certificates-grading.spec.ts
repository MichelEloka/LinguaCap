import { expect as baseExpect, test, type Page } from '@playwright/test';

// Examen de passage et certificat LinguaKarl (EVO-108 à EVO-111) sur le simulateur (`npm run dev:mock`) : la copie remise
// de Yanis Benali (A1, sujet B) est lue par son professeur référent sans pouvoir la noter (absente de sa file, bandeau,
// carte de la fiche élève), corrigée par un correcteur indépendant (supra-administration, droit « Corriger les examens de
// passage », « À traiter » de la cloche) ; la réussite délivre le certificat LinguaKarl A1, l'élève et son référent sont
// prévenus ; 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 90_000 });

const YANIS = '00000000-0000-4000-8000-000000000103';
const YANIS_EXAM = 'e5a00000-0000-4000-8000-000000000a01';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });

/** Chaque critère de l'onglet ouvert à son maximum. */
async function fillMax(page: Page) {
  for (const input of await page.locator('.ev-rubric input[type="number"]').all()) await input.fill((await input.getAttribute('max')) ?? '0');
}

test('le référent lit la copie sans la noter ; le correcteur indépendant la corrige ; le certificat est délivré', async ({ page }) => {
  // Marie Weber, référente de Yanis : copie absente de sa file, lisible, sans grille ni enregistrement.
  await page.goto('/espace/corrections?as=professeur&reset=1');
  await expect(page.getByRole('region', { name: 'Copies à corriger' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('link', { name: /Examen de passage A1 de Yanis/ })).toHaveCount(0);
  await page.goto(`/espace/corrections/${YANIS_EXAM}?as=professeur`);
  await expect(page.getByText('Correction par un correcteur indépendant')).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('button', { name: 'Enregistrer la correction' })).toHaveCount(0);
  await page.goto(`/espace/eleves/${YANIS}?onglet=parcours&as=professeur`);
  const card = page.locator('.ev-staff');
  await expect(card).toContainText('En attente d’un correcteur indépendant', FIRST_LOAD);
  await expect(card.getByRole('link', { name: /Voir la copie/ })).toHaveAttribute('href', `/espace/corrections/${YANIS_EXAM}`);
  await expect(card.getByRole('link', { name: /Corriger la copie/ })).toHaveCount(0);

  // Correcteur indépendant : « À traiter », file, correction complète.
  await page.goto('/espace?as=supra-admin');
  await bell(page).click(FIRST_LOAD);
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link', { name: /Examens de passage à corriger/ })).toContainText('1');
  await todo.getByRole('link', { name: /Examens de passage à corriger/ }).click();
  await expect(page).toHaveURL(/\/espace\/corrections/);
  await page.getByRole('link', { name: /Corriger Examen de passage A1 de Yanis/ }).click();
  await expect(page.getByRole('heading', { name: /Examen de passage · A1 · sujet B · tentative 1/ })).toBeVisible();
  await expect(page.getByText('Correction par un correcteur indépendant')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Schreiben' }).click();
  await fillMax(page);
  await page.getByRole('tab', { name: 'Sprechen' }).click();
  await fillMax(page);
  await page.getByRole('tab', { name: 'Synthèse' }).click();
  await page.getByRole('button', { name: 'Enregistrer la correction' }).click();
  await expect(page.getByText('Niveau validé').first()).toBeVisible();

  // Yanis : certificat LinguaKarl A1 délivré, vérifiable ; avis dans la cloche.
  await page.goto('/espace/profil?onglet=certificats&as=eleve-mineur');
  const certificate = page.getByRole('article', { name: 'Certificat A1' });
  await expect(certificate).toContainText('Certificat de langue allemande A1', FIRST_LOAD);
  await expect(certificate.getByText('Authentique')).toBeVisible();
  await expect(certificate.getByRole('link', { name: 'Voir', exact: true })).toHaveAttribute('href', /^\/certificat\/LK-A1-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  await bell(page).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Votre certificat LinguaKarl A1 est délivré')).toBeVisible();
  await page.keyboard.press('Escape');

  // Marie : prévenue de la réussite.
  await page.goto('/espace?as=professeur');
  await bell(page).click(FIRST_LOAD);
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Yanis Benali obtient le certificat A1')).toBeVisible();
});

test('390 px : copie en lecture seule pour le référent, sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/espace/corrections/${YANIS_EXAM}?as=professeur&reset=1`);
  await expect(page.getByText('Correction par un correcteur indépendant')).toBeVisible(FIRST_LOAD);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto(`/espace/eleves/${YANIS}?onglet=parcours&as=professeur`);
  await expect(page.locator('.ev-staff')).toContainText('En attente d’un correcteur indépendant', FIRST_LOAD);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
