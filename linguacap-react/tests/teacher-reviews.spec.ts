import { expect as baseExpect, test } from '@playwright/test';

// Avis des élèves sur leur professeur (EVO-074) sur le simulateur (`npm run dev:mock`, port 5191) : le professeur lit ses
// avis et en demande à ses élèves depuis son profil ; l'élève sollicité note son professeur depuis « Mon contrat ».
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

test('le professeur demande un avis, l’élève le donne depuis son contrat', async ({ page }) => {
  await page.goto('/espace/profil?onglet=avis&as=professeur&reset=1');
  const panel = page.locator('.rv-panel');
  await expect(panel).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('tab', { name: 'Mes avis' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.locator('.rv-panel-average')).toHaveText('4,5');
  await expect(panel).toContainText('2 avis');
  await expect(panel).toContainText('Yanis B.');
  await expect(panel).toContainText('Corrections rapides et toujours expliquées.');

  // Demande d'avis : une fois par élève tous les 30 jours.
  await panel.getByRole('button', { name: 'Demander un avis à mes élèves' }).click();
  const ask = page.getByRole('dialog', { name: 'Demander un avis à vos élèves ?' });
  await expect(ask).toContainText('moins de 30 jours');
  await ask.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(page.getByText(/^Demande envoyée à \d+ élèves\.$/)).toBeVisible();
  await panel.getByRole('button', { name: 'Demander un avis à mes élèves' }).click();
  await page.getByRole('dialog', { name: 'Demander un avis à vos élèves ?' }).getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(page.getByText('Vos élèves ont déjà été sollicités il y a moins de 30 jours.')).toBeVisible();

  // L'élève suit le lien de l'avis : la notation s'ouvre.
  await page.goto('/espace/contrat?avis=1&as=eleve-parcours');
  const dialog = page.getByRole('dialog', { name: 'Votre avis sur Marie Weber' });
  await expect(dialog).toBeVisible(FIRST_LOAD);
  await dialog.getByRole('button', { name: 'Publier mon avis' }).click();
  await expect(dialog.getByText('Choisissez une note de 1 à 5 étoiles.')).toBeVisible();
  await dialog.getByRole('radio', { name: '4 étoiles : Très bien' }).click();
  await dialog.getByLabel(/Votre commentaire/).fill('Des explications claires et beaucoup de patience.');
  await dialog.getByRole('button', { name: 'Publier mon avis' }).click();
  await expect(page.getByText('Merci : votre avis est publié.')).toBeVisible();
  const card = page.locator('.lct-teacher');
  await expect(card).toContainText('Votre avis');
  await expect(card).toContainText('Des explications claires et beaucoup de patience.');
  await expect(card).not.toContainText('aimerait votre avis');

  // Modifié à tout moment.
  await card.getByRole('button', { name: 'Modifier mon avis' }).click();
  const edit = page.getByRole('dialog', { name: 'Modifier votre avis' });
  await edit.getByRole('radio', { name: '5 étoiles : Excellent' }).click();
  await edit.getByRole('button', { name: 'Enregistrer mon avis' }).click();
  await expect(page.getByText('Votre avis est modifié.')).toBeVisible();
  await expect(card.getByRole('img', { name: '5 étoiles sur 5' })).toBeVisible();

  // Le professeur voit le nouvel avis et sa moyenne : (5 + 4 + 5) / 3.
  await page.goto('/espace/profil?onglet=avis&as=professeur');
  await expect(page.locator('.rv-panel-average')).toHaveText('4,7', FIRST_LOAD);
  await expect(page.locator('.rv-panel')).toContainText('Nora L.');
});

// EVO-073 : l'administration masque un avis (il sort de la moyenne), puis le rend visible.
test('l’administration masque un avis, qui sort de la moyenne, puis le rend visible', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=admin&reset=1');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Marie Weber' }).click(FIRST_LOAD);
  const section = page.locator('.admin-sheet-section', { hasText: 'Avis des élèves' });
  await expect(section).toContainText('4,5');
  await expect(section).toContainText('2 avis');
  await section.locator('.rv-item', { hasText: 'Yanis B.' }).getByRole('button', { name: 'Masquer…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Masquer cet avis ?' });
  await dialog.getByRole('button', { name: 'Masquer l’avis' }).click();
  await expect(dialog.getByText('Indiquez pourquoi cet avis est masqué.')).toBeVisible();
  await dialog.getByLabel(/Motif/).fill('Propos hors sujet.');
  await dialog.getByRole('button', { name: 'Masquer l’avis' }).click();
  await expect(page.getByText('L’avis est masqué.')).toBeVisible();
  await expect(section).toContainText('1 avis masqué, hors de la moyenne.');
  await expect(section).toContainText('Masqué : Propos hors sujet.');
  await expect(section).toContainText('4,0');
  await section.getByRole('button', { name: 'Rendre visible' }).click();
  await expect(page.getByText('L’avis est de nouveau visible.')).toBeVisible();
  await expect(section).toContainText('4,5');
});

// EVO-073 : un ancien élève retrouve son professeur dans l'annuaire, avec ses avis, et peut le noter.
test('un ancien élève voit les avis dans l’annuaire et peut noter son ancien professeur', async ({ page }) => {
  await page.goto('/espace/contrat?as=eleve-parcours&reset=1');
  const card = page.locator('.lct-teacher');
  await card.getByRole('button', { name: 'Quitter mon professeur…' }).click(FIRST_LOAD);
  await page.getByRole('dialog', { name: /^Quitter .+ \?$/ }).getByRole('button', { name: 'Quitter mon professeur' }).click();
  await expect(page.locator('.lct-teacher')).toHaveCount(0);
  await page.goto('/espace/professeurs?as=eleve-parcours');
  const weber = page.getByRole('article', { name: 'Fiche de Marie Weber' });
  await expect(weber).toContainText('Note moyenne 4,5 sur 5', FIRST_LOAD);
  await weber.getByRole('button', { name: 'Voir la fiche de Marie Weber' }).click();
  const reviews = page.getByRole('dialog', { name: 'Marie Weber' }).getByRole('region', { name: 'Avis des élèves' });
  await expect(reviews).toContainText('Awa D.');
  await expect(reviews).toContainText('Vous avez été suivi par ce professeur');
  await reviews.getByRole('button', { name: 'Donner mon avis' }).click();
  const dialog = page.getByRole('dialog', { name: 'Votre avis sur Marie Weber' });
  await dialog.getByRole('radio', { name: '3 étoiles : Bien' }).click();
  await dialog.getByRole('button', { name: 'Publier mon avis' }).click();
  await expect(page.getByText('Merci : votre avis est publié.')).toBeVisible();
  await expect(reviews).toContainText('Nora L.');
  await expect(reviews).toContainText('Modifier mon avis');
});
