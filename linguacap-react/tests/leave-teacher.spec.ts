import { expect as baseExpect, test } from '@playwright/test';

// Fin de l'accompagnement (EVO-072) sur le simulateur (`npm run dev:mock`, port 5191) : l'élève quitte son professeur depuis
// « Mon contrat » et retrouve l'annuaire ; le professeur laisse un élève depuis sa fiche et ne le voit plus dans sa liste.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

test('l’élève quitte son professeur et retrouve « Professeurs »', async ({ page }) => {
  await page.goto('/espace/contrat?as=eleve-parcours&reset=1');
  const card = page.locator('.lct-teacher');
  await expect(card).toBeVisible(FIRST_LOAD);
  await card.getByRole('button', { name: 'Quitter mon professeur…' }).click();
  const dialog = page.getByRole('dialog', { name: /^Quitter .+ \?$/ });
  await expect(dialog).toContainText('Vous continuez en autonomie');
  await dialog.getByRole('button', { name: 'Quitter mon professeur' }).click();
  await expect(page.getByText(/^Vous ne suivez plus .+ : votre parcours continue en autonomie\.$/)).toBeVisible();
  await expect(page.locator('.lct-teacher')).toHaveCount(0);
  // Élève autonome : l'annuaire lui est ouvert.
  await page.goto('/espace/professeurs?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: 'Trouver un professeur' })).toBeVisible(FIRST_LOAD);
});

test('le professeur laisse un élève, qui disparaît de sa liste', async ({ page }) => {
  await page.goto('/espace/eleves?as=professeur&reset=1');
  await page.getByRole('link', { name: 'Voir le suivi de Yanis Benali' }).click(FIRST_LOAD);
  await page.getByRole('button', { name: 'Ne plus suivre…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ne plus suivre Yanis Benali ?' });
  await expect(dialog).toContainText('continue en autonomie');
  await dialog.getByRole('button', { name: 'Ne plus suivre cet élève' }).click();
  await expect(page.getByText('Vous ne suivez plus Yanis Benali.')).toBeVisible();
  await expect(page).toHaveURL(/\/espace\/eleves$/);
  await expect(page.getByRole('link', { name: 'Voir le suivi de Awa Diallo' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('link', { name: 'Voir le suivi de Yanis Benali' })).toHaveCount(0);
});
