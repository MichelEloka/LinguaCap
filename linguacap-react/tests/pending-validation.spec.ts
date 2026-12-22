import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Compte à valider (EVO-149, demande du 22/12/2026) sur le simulateur (`npm run dev:mock`) : un compte ouvert par l'accès
// immédiat reste « à valider » par l'équipe LinguaKlar ; la personne le voit (bandeau de l'accueil et de « Mon profil »,
// encadré de la première connexion), sait qu'un refus supprime son compte, puis reçoit l'avis « Votre compte est validé ».
// Personas : `inscription-ouverte` (Léon Petit, élève sans langue) et `professeur-a-valider` (Mathis Roche).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

const TITLE = 'Votre compte doit encore être validé par l’équipe LinguaKlar';
const banner = (page: Page) => page.getByRole('region', { name: TITLE });
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });

/** Première connexion : la langue de l'interface est demandée d'abord (EVO-070), puis vient l'accueil attendu. */
async function pastInterfaceLanguage(page: Page, next: Locator) {
  const language = page.getByRole('heading', { name: 'Choisissez votre langue' });
  await expect(next.or(language)).toBeVisible(FIRST_LOAD);
  if (await language.isVisible()) await page.getByRole('button', { name: /^Français/ }).click();
  await expect(next).toBeVisible(FIRST_LOAD);
}

test('élève à valider : bandeau sur « Mon profil », encadré à la première connexion, puis validation annoncée et bandeau retiré', async ({ page }) => {
  await page.goto('/espace/profil?as=inscription-ouverte&reset=1');
  const pending = banner(page);
  await expect(pending).toBeVisible(FIRST_LOAD);
  await expect(pending).toContainText('S’il n’est pas validé, il sera supprimé avec ses données.');
  await expect(pending).toContainText('Aucune date limite n’est fixée');
  await expect(pending).toContainText('Vous serez prévenu par une notification dès que votre compte sera validé');
  await expect(pending).toContainText(/Inscription envoyée le /);
  // « Compléter mon profil » est pour le professeur, et jamais sur « Mon profil ».
  await expect(pending.getByRole('link', { name: 'Compléter mon profil' })).toHaveCount(0);

  // Première connexion : l'élève choisit sa langue (plus demandée à l'inscription), avec le même message.
  await page.goto('/espace?as=inscription-ouverte');
  await pastInterfaceLanguage(page, page.getByRole('heading', { name: 'Quelle langue voulez-vous apprendre ?' }));
  await expect(page.getByRole('note').filter({ hasText: TITLE }))
    .toContainText('S’il n’est pas validé, il sera supprimé avec ses données. En attendant, votre espace est ouvert');

  // L'équipe valide : la demande dit que le compte est déjà ouvert, la personne est prévenue.
  await page.goto('/espace/utilisateurs?onglet=demandes&as=admin');
  const request = page.getByRole('button', { name: 'Examiner la demande de Léon Petit' });
  await expect(request).toContainText('Compte déjà ouvert', FIRST_LOAD);
  await request.click();
  const sheet = page.getByRole('dialog', { name: 'Demande de Léon Petit' });
  await expect(sheet.getByText('Compte déjà ouvert par l’accès immédiat')).toBeVisible();
  await expect(sheet.getByText('Indiquée avec la demande.')).toHaveCount(0);
  await expect(sheet.getByText('La langue se choisit à l’accueil de l’élève, une fois son compte ouvert.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Valider l’inscription' }).click();
  await expect(page.getByText('Inscription de Léon Petit validée : le compte est ouvert.')).toBeVisible();

  // Plus de bandeau ; l'avis « Votre compte est validé » est dans la cloche.
  await page.goto('/espace/profil?as=inscription-ouverte');
  await expect(bell(page)).toBeVisible(FIRST_LOAD);
  await expect(banner(page)).toHaveCount(0);
  await bell(page).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' }).getByText('Votre compte est validé')).toBeVisible();
});

test('professeur à valider : l’accueil annonce la validation et demande la présentation, la fiche montre son lien', async ({ page }) => {
  await page.goto('/espace?as=professeur-a-valider&reset=1');
  await pastInterfaceLanguage(page, page.getByRole('heading', { name: 'Bienvenue Mathis !' }));
  await expect(page.getByRole('note').filter({ hasText: TITLE })).toContainText('complétez votre profil de professeur');
  await expect(page.getByText('Votre présentation', { exact: true })).toBeVisible();
  await expect(page.getByText('Quelques lignes pour vos élèves et pour l’équipe LinguaKlar.')).toBeVisible();

  // L'administration lit le lien professionnel ; langues et présentation viendront du questionnaire.
  await page.goto('/espace/utilisateurs?onglet=demandes&as=admin');
  await page.getByRole('button', { name: 'Examiner la demande de Mathis Roche' }).click(FIRST_LOAD);
  const sheet = page.getByRole('dialog', { name: 'Demande de Mathis Roche' });
  const link = sheet.getByRole('link', { name: /Lien professionnel/ });
  await expect(link).toHaveAttribute('href', 'https://www.exemple.fr/mathis-roche');
  await expect(link).toHaveAttribute('rel', /noopener/);
  await expect(sheet.getByText('Les langues enseignées et la présentation se lisent dans la fiche du compte (« Réponses d’accueil du professeur »), une fois son questionnaire rempli.')).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Présentation' })).toHaveCount(0);
});
