import { expect as baseExpect, test, type Page } from '@playwright/test';

// « Devenir professeur » (EVO-108 à EVO-111) sur le simulateur (`npm run dev:mock`) : élève majeur titulaire d'un certificat
// LinguaKlar B1 (Hugo Petit) : demande contrôlée, « À traiter » de l'administration, refus motivé, nouvelle demande acceptée,
// le compte devient professeur (certificat gardé, qualification B1) ; élève de moins de 15 ans (Nora) : demande impossible,
// raison claire ; 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const applyCard = (page: Page) => page.getByRole('region', { name: 'Devenir professeur' });
const MOTIVATION = 'J’ai vécu trois ans à Leipzig ; j’aimerais accompagner des adultes débutants, le soir et le samedi matin.';

async function apply(page: Page, button: string) {
  const card = applyCard(page);
  await card.getByRole('button', { name: button }).click();
  await card.getByLabel('Votre projet d’enseignement').fill(MOTIVATION);
  await card.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(card.getByRole('alert')).toHaveText('Confirmez que vous êtes majeur pour devenir professeur.');
  await card.getByLabel('J’ai 18 ans ou plus').check();
  await card.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(page.getByRole('status').getByText('Demande envoyée : l’équipe LinguaKlar vous répondra dans votre cloche.')).toBeVisible();
  await expect(card).toContainText(/Demande envoyée le /);
}

test('élève majeur certifié B1 : demande, refus motivé, nouvelle demande acceptée, le compte devient professeur', async ({ page }) => {
  await page.goto('/espace/profil?onglet=certificats&as=eleve-autonome&reset=1');
  const card = applyCard(page);
  await expect(card).toContainText('Votre certificat B1 vous permettrait d’enseigner les niveaux A1 et A2 sur LinguaKlar.', FIRST_LOAD);
  await card.getByRole('button', { name: 'Demander à devenir professeur' }).click();
  await expect(card).toContainText('Votre compte devient un compte de professeur ; votre parcours d’élève s’arrête.');
  await expect(card.getByText('Allemand')).toBeVisible();
  await card.getByLabel('Votre projet d’enseignement').fill('Trop court.');
  await card.getByRole('button', { name: 'Envoyer ma demande' }).click();
  await expect(card.getByRole('alert')).toHaveText('Présentez votre projet en 40 caractères au moins.');
  await card.getByRole('button', { name: 'Annuler' }).click();
  await apply(page, 'Demander à devenir professeur');
  await expect(card).toContainText(MOTIVATION);

  // Administration : « À traiter », demande à côté des inscriptions, refus motivé.
  await page.goto('/espace?as=supra-admin');
  await bell(page).click(FIRST_LOAD);
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link', { name: /Demandes pour devenir professeur/ })).toContainText('1');
  await todo.getByRole('link', { name: /Demandes pour devenir professeur/ }).click();
  await expect(page).toHaveURL(/\/espace\/utilisateurs\?onglet=demandes/);
  const panel = page.getByRole('region', { name: 'Demandes pour devenir professeur' });
  await expect(panel).toContainText('Hugo Petit');
  await expect(panel).toContainText(MOTIVATION);
  await expect(panel.getByRole('link', { name: 'Vérifier le certificat B1 de Hugo Petit' })).toHaveAttribute('href', '/certificat/LK-B1-4MZP-8TRC');
  await panel.getByRole('button', { name: 'Refuser la demande de Hugo Petit' }).click();
  const refuse = page.getByRole('dialog', { name: 'Refuser la demande de Hugo Petit' });
  await refuse.getByRole('button', { name: 'Refuser la demande' }).click();
  await expect(refuse.getByRole('alert')).toHaveText('Indiquez le motif du refus.');
  await refuse.getByLabel('Motif du refus').fill('Précisez les élèves que vous souhaitez accompagner et vos disponibilités.');
  await refuse.getByRole('button', { name: 'Refuser la demande' }).click();
  await expect(page.getByRole('status').getByText('Demande de Hugo Petit refusée : le motif lui est envoyé.')).toBeVisible();
  await expect(panel).toContainText('Aucune demande à décider.');

  // Hugo : refus et motif, puis nouvelle demande.
  await page.goto('/espace/profil?onglet=certificats&as=eleve-autonome');
  await expect(card).toContainText(/Demande refusée le /, FIRST_LOAD);
  await expect(card).toContainText('Motif : Précisez les élèves que vous souhaitez accompagner et vos disponibilités.');
  await apply(page, 'Envoyer une nouvelle demande');

  // Acceptée : conséquences annoncées, le compte devient professeur.
  await page.goto('/espace/utilisateurs?onglet=demandes&as=supra-admin');
  await expect(page.getByRole('tab', { name: /Demandes d’inscription/ })).toContainText('3', FIRST_LOAD);
  await panel.getByRole('button', { name: 'Accepter la demande de Hugo Petit' }).click();
  const approve = page.getByRole('dialog', { name: 'Accepter la demande de Hugo Petit ?' });
  await expect(approve).toContainText('Son parcours d’élève s’arrête');
  await approve.getByRole('button', { name: 'Accepter la demande' }).click();
  await expect(page.getByRole('status').getByText('Hugo Petit devient professeur : son espace change à sa prochaine visite.')).toBeVisible();
  await panel.getByRole('radio', { name: 'Acceptées' }).click();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Hugo Petit' })).toContainText(/Acceptée le /);

  // Hugo, professeur : certificat gardé, qualifié B1 (A1 et A2).
  await page.goto('/espace/profil?onglet=certificats&as=eleve-autonome');
  const qualification = page.getByRole('status', { name: 'Qualification pour enseigner' });
  await expect(qualification).toContainText('Certifié B1', FIRST_LOAD);
  await expect(qualification.getByRole('listitem')).toHaveText(['A1', 'A2']);
  await expect(page.getByRole('article', { name: 'Certificat B1' })).toBeVisible();
  await expect(applyCard(page)).toHaveCount(0);
});

test('élève de moins de 15 ans : demande impossible, raison claire ; 390 px sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/profil?onglet=certificats&as=eleve-parcours&reset=1');
  await expect(page.getByRole('article', { name: 'Certificat B1' })).toBeVisible(FIRST_LOAD);
  await expect(applyCard(page)).toContainText('Il faut être majeur pour devenir professeur sur LinguaKlar.');
  await expect(applyCard(page).getByRole('button')).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto('/espace/profil?onglet=certificats&as=eleve-autonome');
  await applyCard(page).getByRole('button', { name: 'Demander à devenir professeur' }).click(FIRST_LOAD);
  await expect(applyCard(page).getByLabel('Votre projet d’enseignement')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
