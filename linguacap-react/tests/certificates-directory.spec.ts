import { expect as baseExpect, test, type Page } from '@playwright/test';

// Annuaire et professeurs certifiés (EVO-108 à EVO-111) sur le simulateur (`npm run dev:mock`) : niveau certifié et sa
// source sur chaque fiche, professeur à l'échéance passée absent (raison « Certificat de langue à faire vérifier » dans sa
// fiche), certificats visibles dans la fiche complète (résumé vérifié, jamais le scan ni le numéro), invitation d'un
// nouvel élève refusée après l'échéance ; 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const teachers = (page: Page) => page.getByRole('list', { name: 'Professeurs disponibles' });
const card = (page: Page, name: string) => teachers(page).getByRole('article', { name: `Fiche de ${name}` });

/** Hugo Petit (élève autonome) choisit l'allemand, puis ouvre l'annuaire. */
async function openDirectory(page: Page) {
  await page.goto('/espace?as=eleve-autonome&reset=1');
  await page.getByRole('radio', { name: /Allemand/ }).check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Choisir cette langue' }).click();
  await expect(page.getByRole('heading', { name: /Situons votre niveau/ })).toBeVisible();
  await page.goto('/espace/professeurs');
  await expect(card(page, 'Marie Weber')).toBeVisible(FIRST_LOAD);
}

test('fiches : niveau certifié et source, professeur non certifié absent, certificats dans la fiche complète', async ({ page }) => {
  await openDirectory(page);
  await expect(teachers(page).getByRole('article')).toHaveCount(4);
  await expect(card(page, 'Marie Weber').getByText('Certifié B2 · Goethe-Institut')).toBeVisible();
  await expect(card(page, 'Anna Keller').getByText('Certifié B2 · telc')).toBeVisible();
  await expect(card(page, 'Sophie Lambert').getByText('Certifié C1 · Goethe-Institut')).toBeVisible();
  await expect(card(page, 'Karim Haddad').getByText('Certifié C1 · TestDaF')).toBeVisible();
  // Échéance passée (Bruno Lefort accueille de nouveaux élèves, mais n'a pas de certificat vérifié) : absent.
  await expect(card(page, 'Bruno Lefort')).toHaveCount(0);

  await card(page, 'Sophie Lambert').getByRole('button', { name: 'Voir la fiche de Sophie Lambert' }).click();
  const sheet = page.getByRole('dialog', { name: 'Sophie Lambert' });
  await expect(sheet.getByText('Certifié C1 · Goethe-Institut')).toBeVisible();
  const certificates = sheet.getByRole('list', { name: 'Certificats de Sophie Lambert' });
  await expect(certificates).toContainText('Goethe-Institut C1');
  await expect(certificates).toContainText('Obtenu en 2015');
  await expect(certificates.getByText('Vérifié par LinguaKarl')).toBeVisible();
  await expect(certificates).not.toContainText('GZC1');
});

test('échéance passée : fiche retirée avec sa raison, plus d’invitation de nouvel élève', async ({ page }) => {
  await page.goto('/espace/profil?as=professeur-expire&reset=1');
  await expect(page.getByText('Certificat de langue à faire vérifier')).toBeVisible(FIRST_LOAD);
  await expect(page.getByText('Déposez un certificat de niveau B1 au moins dans « Certificats » : la fiche revient dès qu’il est vérifié.')).toBeVisible();

  await page.goto('/espace/invitations?as=professeur-expire');
  await page.getByRole('button', { name: 'Inviter un élève' }).click(FIRST_LOAD);
  const drawer = page.getByRole('dialog', { name: 'Inviter un élève' });
  await drawer.getByLabel('Nom complet').fill('Sami Ndiaye');
  await drawer.getByLabel('Adresse e-mail').fill('sami.ndiaye@exemple.fr');
  await drawer.getByRole('radio', { name: 'Non, 15 ans ou plus' }).check();
  await drawer.getByRole('button', { name: 'Envoyer l’invitation' }).click();
  await expect(drawer.getByText(/Votre échéance de certificat est passée : vous gardez vos élèves actuels mais n’en prenez plus de nouveaux/)).toBeVisible();
});

test('390 px : fiche certifiée et certificats de la fiche complète sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDirectory(page);
  await expect(card(page, 'Karim Haddad').getByText('Certifié C1 · TestDaF')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await card(page, 'Karim Haddad').getByRole('button', { name: 'Voir la fiche de Karim Haddad' }).click();
  await expect(page.getByRole('dialog', { name: 'Karim Haddad' }).getByRole('list', { name: 'Certificats de Karim Haddad' })).toContainText('TestDaF C1');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
