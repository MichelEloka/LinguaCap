import { expect as baseExpect, test } from '@playwright/test';

// Désactiver son compte (EVO-071) sur le simulateur (`npm run dev:mock`, port 5191) : depuis « Mon profil › Sécurité »,
// page « compte désactivé » à la reconnexion avec réactivation confirmée, élève masqué chez son professeur, mention
// « Mis en pause » pour l'administration ; le supra administrateur ne peut ni désactiver ni supprimer son compte.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

test('un élève met son compte en pause, disparaît chez son professeur, puis le réactive en se reconnectant', async ({ page }) => {
  await page.goto('/espace/profil?onglet=securite&as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Désactiver mon compte' })).toBeVisible(FIRST_LOAD);
  await page.getByRole('button', { name: 'Désactiver mon compte…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Désactiver votre compte ?' });
  await expect(dialog).toContainText('Vos données sont gardées');
  await dialog.getByRole('button', { name: 'Désactiver mon compte' }).click();
  await expect(page.getByRole('heading', { name: 'Vous avez désactivé votre compte' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Réactiver mon compte' })).toBeVisible();

  // Pendant la pause : son professeur ne la voit plus, l'administration la voit « Mis en pause ».
  await page.goto('/espace/eleves?as=professeur');
  await expect(page.getByRole('link', { name: 'Voir le suivi de Yanis Benali' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('link', { name: 'Voir le suivi de Nora Lefèvre' })).toHaveCount(0);
  await page.goto('/espace/utilisateurs?as=admin');
  const row = page.getByRole('row').filter({ hasText: 'Nora Lefèvre' });
  await expect(row).toContainText('Mis en pause', FIRST_LOAD);

  // Reconnexion : la page de réactivation s'affiche à la place de l'espace ; la réactivation rouvre tout.
  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: 'Vous avez désactivé votre compte' })).toBeVisible(FIRST_LOAD);
  await page.getByRole('button', { name: 'Réactiver mon compte' }).click();
  await expect(page.getByText('Votre compte est réactivé. Bon retour sur LinguaKarl !')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vous avez désactivé votre compte' })).toHaveCount(0);
  await page.goto('/espace/eleves?as=professeur');
  await expect(page.getByRole('link', { name: 'Voir le suivi de Nora Lefèvre' })).toBeVisible(FIRST_LOAD);
});

test('le supra administrateur ne peut ni désactiver ni supprimer son compte', async ({ page }) => {
  await page.goto('/espace/profil?onglet=securite&as=supra-admin&reset=1');
  await expect(page.getByRole('heading', { name: 'Désactiver mon compte' })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('button', { name: 'Désactiver mon compte…' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Supprimer mon compte…' })).toBeDisabled();
  await expect(page.getByText('Le supra administrateur ne peut ni désactiver ni supprimer son compte')).toBeVisible();
});
