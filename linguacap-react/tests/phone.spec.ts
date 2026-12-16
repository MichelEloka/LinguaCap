import { expect as baseExpect, test } from '@playwright/test';

// Téléphone vérifié par SMS (EVO-096) sur le simulateur (`npm run dev:mock`, port 5191 ; code reçu : 123456) :
// vérification rendue obligatoire par le supra administrateur, écran avant l'espace, carte « Téléphone » du profil,
// numéro lu par l'administration seule ; jamais exigée du supra ni du chef administrateur.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';

test('obligatoire : le supra l’exige, l’élève vérifie son numéro avant son espace, l’administration le lit', async ({ page }) => {
  await page.goto('/espace/utilisateurs?onglet=demandes&as=supra-admin&reset=1');
  const card = page.locator('section.acct-opening');
  const required = card.getByRole('switch', { name: /^Téléphone vérifié obligatoire/ });
  await expect(required).not.toBeChecked(FIRST_LOAD);
  await required.click();
  await expect(page.getByText('Téléphone vérifié désormais obligatoire.')).toBeVisible();
  // Jamais exigé du supra administrateur lui-même.
  await page.goto('/espace?as=supra-admin');
  await expect(page.getByRole('heading', { name: 'Vérifiez votre numéro de téléphone' })).toHaveCount(0, FIRST_LOAD);

  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: 'Vérifiez votre numéro de téléphone' })).toBeVisible(FIRST_LOAD);
  const number = page.getByLabel('Numéro de téléphone mobile');
  await number.fill('06 12');
  await page.getByRole('button', { name: 'Recevoir un code par SMS' }).click();
  await expect(page.getByRole('alert')).toContainText('Indiquez un numéro de téléphone complet, avec l’indicatif du pays');
  await number.fill('+33 6 12 34 56 78');
  await page.getByRole('button', { name: 'Recevoir un code par SMS' }).click();
  await expect(page.getByText('Un code vient d’être envoyé par SMS au +33 6 12 34 56 78. Il est valable 10 minutes.')).toBeVisible();
  const code = page.getByLabel('Code reçu par SMS');
  await expect(code).toBeFocused();
  await code.fill('000000');
  await page.getByRole('button', { name: 'Valider le code' }).click();
  await expect(page.getByRole('alert')).toContainText('Code incorrect.');
  await code.fill('123456');
  await page.getByRole('button', { name: 'Valider le code' }).click();
  await expect(page.getByText('Votre numéro de téléphone est vérifié.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections de l’application' })).toBeVisible(FIRST_LOAD);

  // Un administrateur sans rang vérifie lui aussi son numéro ; le supra lit celui de l'élève dans sa fiche.
  await page.goto('/espace?as=admin');
  await expect(page.getByRole('heading', { name: 'Vérifiez votre numéro de téléphone' })).toBeVisible(FIRST_LOAD);
  await page.goto(`/espace/utilisateurs?as=supra-admin&fiche=${NORA}`);
  await expect(page.getByRole('dialog', { name: 'Fiche de Nora Lefèvre' }).getByText('+33 6 12 34 56 78 · vérifié')).toBeVisible(FIRST_LOAD);
});

test('facultatif : la carte « Téléphone » du profil ajoute puis change un numéro', async ({ page }) => {
  await page.goto('/espace/profil?as=eleve-parcours&reset=1&onglet=securite');
  const card = page.getByRole('region', { name: 'Téléphone' });
  await expect(card).toBeVisible(FIRST_LOAD);
  await card.getByRole('button', { name: 'Ajouter un numéro' }).click();
  await card.getByLabel('Numéro de téléphone mobile').fill('00237 6 77 12 34 56');
  await card.getByRole('button', { name: 'Recevoir un code par SMS' }).click();
  await card.getByLabel('Code reçu par SMS').fill('123 456');
  await card.getByRole('button', { name: 'Valider le code' }).click();
  await expect(page.getByText('Votre numéro de téléphone est vérifié.')).toBeVisible();
  await expect(card.getByTestId('telephone-actuel')).toHaveText('+237 677 123 456');
  await expect(card.getByText('Vérifié', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Changer de numéro' })).toBeVisible();
});
