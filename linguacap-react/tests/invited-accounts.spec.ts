import { expect as baseExpect, test, type Page } from '@playwright/test';

// EVO-134 · comptes invités validés par l'administration, sur le simulateur : page d'attente qui dit qui a invité,
// file « Demandes d'inscription » de l'administration (invitant, aucun professeur à choisir), validation puis refus,
// compte ouvert après la validation ; affichage à 390 px sans défilement horizontal.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 90_000 });

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('compte invité en attente : la page dit qui a invité et ce qui s’ouvrira, sans rien de l’espace', async ({ page }) => {
  await page.goto('/espace?as=invitation-attente&reset=1');
  await expect(page.getByRole('heading', { name: 'Votre compte attend la validation de l’équipe', level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.getByText('Invité par l’école « École des Tilleuls » (Marie Weber)')).toBeVisible();
  await expect(page.getByText('Dès la validation, vous ferez partie de l’école « École des Tilleuls ».')).toBeVisible();
  await expect(page.getByText('Validation de votre compte par l’équipe')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections de l’application' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retirer ma demande' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Votre compte attend la validation de l’équipe', level: 1 })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('administration : comptes invités dans les demandes, validation sans choix du professeur, puis refus', async ({ page }) => {
  await page.goto('/espace/utilisateurs?onglet=demandes&as=admin&reset=1');
  const ines = page.getByRole('button', { name: 'Examiner la demande de Inès Bernard' });
  await expect(ines).toBeVisible(FIRST_LOAD);
  await expect(ines).toContainText('Invité par l’école « École des Tilleuls » (Marie Weber)');
  await expect(ines).toContainText('Invitation');
  await expect(page.getByRole('button', { name: 'Examiner la demande de Sophie Durand' })).toContainText('Invité par l’élève Nora Lefèvre');

  await ines.click();
  const sheet = page.getByRole('dialog', { name: 'Demande de Inès Bernard' });
  await expect(sheet.getByText('Compte invité d’un élève')).toBeVisible();
  await expect(sheet.getByText('Vérifiée par le lien d’invitation')).toBeVisible();
  await expect(sheet.getByText('Textes à accepter')).toBeVisible();
  await expect(sheet.getByRole('radio', { name: 'Avec un professeur' })).toHaveCount(0);
  await expect(sheet.getByText('Le compte s’ouvre et l’élève entre dans l’école, avec le professeur qui l’a invité. L’école est prévenue.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Valider le compte' }).click();
  await expect(page.getByText('Compte de Inès Bernard validé : il est ouvert.')).toBeVisible();
  await expect(ines).toHaveCount(0);

  const sophie = page.getByRole('button', { name: 'Examiner la demande de Sophie Durand' });
  await sophie.click();
  const sophieSheet = page.getByRole('dialog', { name: 'Demande de Sophie Durand' });
  await expect(sophieSheet.getByText('Suiveur invité pour suivre Nora Lefèvre.', { exact: false })).toBeVisible();
  await sophieSheet.getByRole('button', { name: 'Refuser', exact: true }).click();
  await expect(sophieSheet.getByText(/celle qui l’a invitée est prévenue/)).toBeVisible();
  await sophieSheet.getByLabel('Motif interne').fill('Adresse inconnue de l’élève.');
  await sophieSheet.getByRole('button', { name: 'Refuser la demande' }).click();
  await page.getByRole('dialog', { name: 'Refuser cette demande ?' }).getByRole('button', { name: 'Refuser' }).click();
  await expect(page.getByText('Demande de Sophie Durand refusée.')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('radio', { name: /^Traitées/ }).click();
  await expect(page.getByRole('button', { name: 'Examiner la demande de Sophie Durand' })).toContainText('Refusée');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Le compte validé s'ouvre : plus de page d'attente pour Inès.
  await page.goto('/espace?as=invitation-attente');
  await expect(page).toHaveURL(/\/espace/);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('heading', { name: 'Votre compte attend la validation de l’équipe' })).toHaveCount(0);
});
