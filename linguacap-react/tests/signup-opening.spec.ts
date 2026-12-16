import { expect as baseExpect, test, type Page } from '@playwright/test';

// Ouverture des inscriptions par rôle (EVO-092) sur le simulateur (`npm run dev:mock`, port 5191) : carte « Ouverture des
// inscriptions » de l'onglet « Demandes d'inscription », profil fermé grisé à l'inscription, « Créer un compte » retiré
// de l'accueil et de la connexion quand les deux profils sont fermés, droit « Ouvrir ou fermer les inscriptions » délégable.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 90_000 });

const INES = '00000000-0000-4000-8000-000000000301';

/** Visiteur sans session : la session simulée est fermée à chaque page, sauf `?as=<rôle>`. */
async function asVisitor(page: Page) {
  await page.addInitScript(() => { if (!/[?&]as=/.test(window.location.search)) window.sessionStorage.setItem('linguacap-mock-sortie', '1'); });
}

async function openingCard(page: Page, as: string) {
  await page.goto(`/espace/utilisateurs?onglet=demandes&as=${as}`);
  const card = page.locator('section.acct-opening');
  await expect(card.getByRole('heading', { name: 'Ouverture des inscriptions' })).toBeVisible(FIRST_LOAD);
  return card;
}

test('le supra administrateur ferme un profil puis les deux : inscription, accueil et connexion suivent', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  const card = await openingCard(page, 'supra-admin');
  const learners = card.getByRole('switch', { name: /^Élèves/ });
  const teachers = card.getByRole('switch', { name: /^Professeurs/ });
  await expect(learners).toBeChecked();
  await expect(teachers).toBeChecked();
  await expect(card.getByText('Ouvertes : un professeur peut demander à s’inscrire')).toBeVisible();
  // Les demandes déjà reçues restent à traiter sous la carte.
  await expect(page.getByRole('button', { name: 'Examiner la demande de Camille Martin' })).toBeVisible();

  await teachers.click();
  await expect(page.getByText('Inscriptions des professeurs fermées.')).toBeVisible();
  await expect(teachers).not.toBeChecked();
  await expect(card.getByText('Fermées : aucune nouvelle demande de professeur')).toBeVisible();
  await expect(card.getByText(/^Dernier changement :/)).toBeVisible();

  // Le visiteur voit « J'enseigne » grisé ; « J'apprends une langue » est déjà choisi.
  await page.goto('/inscription');
  await expect(page.getByRole('heading', { name: 'Créer un compte', level: 1 })).toBeVisible();
  await expect(page.getByRole('radio', { name: /J’enseigne/ })).toBeDisabled();
  await expect(page.locator('.acct-role.is-closed')).toContainText('Inscriptions fermées pour le moment.');
  await expect(page.getByRole('radio', { name: /J’apprends une langue/ })).toBeChecked();
  await page.getByRole('button', { name: /Continuer/ }).click();
  await expect(page.getByRole('heading', { name: 'Quelle langue voulez-vous apprendre ?' })).toBeVisible();
  // L'accueil garde « Créer un compte » tant qu'un profil est ouvert.
  await page.goto('/');
  await expect(page.locator('.home-hero').getByRole('link', { name: /Créer un compte/ })).toBeVisible();

  // Les deux profils fermés : plus de « Créer un compte », la pastille repasse « sur invitation ».
  const again = await openingCard(page, 'supra-admin');
  await again.getByRole('switch', { name: /^Élèves/ }).click();
  await expect(page.getByText('Inscriptions des élèves fermées.')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('.home-pill')).toContainText('sur invitation');
  await expect(page.locator('.home-hero').getByRole('link', { name: /Créer un compte/ })).toHaveCount(0);
  await expect(page.locator('.home-hero').getByRole('link', { name: /Se connecter/ })).toBeVisible();
  await page.goto('/connexion');
  await expect(page.getByText('Connectez-vous avec l’adresse associée à votre invitation.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Créer un compte' })).toHaveCount(0);
  await page.goto('/inscription');
  await expect(page.getByRole('heading', { name: 'Les inscriptions ouvriront bientôt' })).toBeVisible();

  // Rouverts, tout revient.
  const reopened = await openingCard(page, 'supra-admin');
  await reopened.getByRole('switch', { name: /^Élèves/ }).click();
  await expect(page.getByText('Inscriptions des élèves ouvertes.')).toBeVisible();
  await reopened.getByRole('switch', { name: /^Professeurs/ }).click();
  await expect(page.getByText('Inscriptions des professeurs ouvertes.')).toBeVisible();
  await page.goto('/inscription');
  await expect(page.getByRole('radio', { name: /J’enseigne/ })).toBeEnabled();
  await expect(page.locator('.acct-role.is-closed')).toHaveCount(0);
});

test('droit délégable : un administrateur sans le droit lit l’état, puis le change une fois le droit donné', async ({ page }) => {
  await page.goto('/espace/utilisateurs?onglet=demandes&as=admin&reset=1');
  const card = page.locator('section.acct-opening');
  await expect(card.getByRole('heading', { name: 'Ouverture des inscriptions' })).toBeVisible(FIRST_LOAD);
  await expect(card.getByRole('switch', { name: /^Élèves/ })).toBeDisabled();
  await expect(card.getByRole('switch', { name: /^Professeurs/ })).toBeDisabled();
  await expect(card.getByText('Il vous faut le droit « Ouvrir ou fermer les inscriptions », que le supra ou le chef administrateur peut vous donner.')).toBeVisible();

  // Le supra donne le droit à Inès Morel (groupe « Comptes » de sa fiche).
  await page.goto(`/espace/utilisateurs?as=supra-admin&fiche=${INES}`);
  const ines = page.getByRole('dialog', { name: 'Fiche de Inès Morel' });
  const right = ines.getByRole('switch', { name: /^Ouvrir ou fermer les inscriptions/ });
  await expect(right).not.toBeChecked(FIRST_LOAD);
  await right.click();
  await expect(page.getByText('Droit « Ouvrir ou fermer les inscriptions » donné.')).toBeVisible();

  const granted = await openingCard(page, 'admin');
  await expect(granted.getByText(/^Il vous faut le droit/)).toHaveCount(0);
  await granted.getByRole('switch', { name: /^Professeurs/ }).click();
  await expect(page.getByText('Inscriptions des professeurs fermées.')).toBeVisible();
  await granted.getByRole('switch', { name: /^Professeurs/ }).click();
  await expect(page.getByText('Inscriptions des professeurs ouvertes.')).toBeVisible();
});
