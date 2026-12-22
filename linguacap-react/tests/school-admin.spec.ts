import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

// Administration « Écoles » (EVO-098) sur le simulateur (`npm run dev:mock`) : toute l'administration consulte la liste
// (recherche, filtre d'état) et la fiche (membres, demandes, réglages, compteurs) ; le droit délégable « Gérer les
// écoles » (supra et chef d'office) permet de modifier, suspendre, réactiver, supprimer (motif, confirmation) une école
// et d'en changer le principal. Les messages du service sont affichés tels quels.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

const INES = '00000000-0000-4000-8000-000000000301';
const MANAGE_HINT = 'Il vous faut le droit « Gérer les écoles », que le supra ou le chef administrateur peut vous donner.';

async function openSchools(page: Page, as: string, reset = false) {
  await page.goto(`/espace/ecoles?as=${as}${reset ? '&reset=1' : ''}`);
  await expect(page.getByRole('heading', { name: 'Écoles', level: 1 })).toBeVisible(FIRST_LOAD);
  await expect(page.getByRole('list', { name: 'Écoles' })).toBeVisible(FIRST_LOAD);
}

async function openSheet(page: Page, name: string): Promise<Locator> {
  await page.getByRole('button', { name: `Ouvrir la fiche de ${name}` }).click();
  const sheet = page.getByRole('dialog', { name });
  await expect(sheet.getByRole('heading', { name: 'Présentation' })).toBeVisible();
  return sheet;
}

test('administrateur sans le droit : liste, recherche, filtre d’état et fiche en lecture seule', async ({ page }) => {
  await openSchools(page, 'admin', true);
  await expect(page.getByText(`Vous consultez les écoles sans pouvoir les modifier. ${MANAGE_HINT}`)).toBeVisible();
  const list = page.getByRole('list', { name: 'Écoles' });
  await expect(list.getByRole('button', { name: 'Ouvrir la fiche de École des Tilleuls' })).toContainText('Principal : Marie Weber');
  await expect(list.getByRole('button', { name: 'Ouvrir la fiche de École des Tilleuls' })).toContainText('2 demandes en attente');
  await expect(list.getByRole('button', { name: 'Ouvrir la fiche de Institut franco-allemand' })).toContainText('Suspendue');
  // Les écoles supprimées n'apparaissent qu'avec leur filtre.
  await expect(list.getByRole('button', { name: 'Ouvrir la fiche de Atelier des langues' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Supprimées' }).click();
  await expect(list.getByRole('button', { name: 'Ouvrir la fiche de Atelier des langues' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Ouvrir la fiche de École des Tilleuls' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Actives et suspendues' }).click();
  await page.getByLabel('Rechercher une école').fill('lycée');
  await expect(list.getByRole('button')).toHaveCount(1);
  await expect(list.getByRole('button', { name: 'Ouvrir la fiche de Lycée Victor-Hugo' })).toBeVisible();
  await page.getByLabel('Rechercher une école').fill('');

  const sheet = await openSheet(page, 'École des Tilleuls');
  await expect(page).toHaveURL(/ecole=00000000-0000-4000-8000-00000000ec01/);
  await expect(sheet.getByText('DEUTSCH2')).toBeVisible();
  const teachers = sheet.getByRole('list', { name: 'Professeurs de l’école' });
  await expect(teachers.getByRole('listitem').filter({ hasText: 'Marie Weber' })).toContainText('Principal');
  await expect(teachers.getByText('Sophie Lambert')).toBeVisible();
  const learners = sheet.getByRole('list', { name: 'Élèves de l’école' });
  await expect(learners.getByRole('listitem').filter({ hasText: 'Nora Lefèvre' })).toContainText('Référent : Marie Weber');
  await expect(learners.getByRole('listitem').filter({ hasText: 'Chloé Martin' })).toContainText('Référent : Sophie Lambert');
  const requests = sheet.getByRole('list', { name: 'Demandes en attente' });
  await expect(requests.getByText('Élise Fontaine')).toBeVisible();
  await expect(requests.getByText('Tom Girard')).toBeVisible();
  await expect(sheet.getByText('Acceptées par tout professeur de l’école')).toBeVisible();
  // Lecture seule : aucune action, la raison expliquée.
  await expect(sheet.getByRole('button', { name: 'Modifier' })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: /^Nommer .* principal$/ })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Suspendre l’école' })).toHaveCount(0);
  await expect(sheet.getByText(MANAGE_HINT)).toBeVisible();

  // Fiche d'une école suspendue : motif interne visible de l'administration.
  await page.goto('/espace/ecoles?as=admin');
  const institut = await openSheet(page, 'Institut franco-allemand');
  await expect(institut.getByText(/^École suspendue le /)).toBeVisible();
  await expect(institut.getByText(/Motif interne : /)).toBeVisible();
});

test('supra administrateur : présentation, principal, suspension, réactivation et suppression motivée', async ({ page }) => {
  await openSchools(page, 'supra-admin', true);
  await expect(page.getByText(/^Vous consultez les écoles sans pouvoir les modifier/)).toHaveCount(0);
  const sheet = await openSheet(page, 'École des Tilleuls');

  // Présentation : nom, description, couleur.
  await sheet.getByRole('button', { name: 'Modifier' }).click();
  await sheet.getByLabel('Description').fill('École primaire et collège : allemand dès le CE2, échanges avec Fribourg.');
  await sheet.getByRole('radio', { name: 'Vert sapin (LinguaKlar)' }).check();
  await sheet.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('École modifiée.')).toBeVisible();
  await expect(sheet.getByText('École primaire et collège : allemand dès le CE2, échanges avec Fribourg.')).toBeVisible();
  await expect(sheet.getByText('Couleur : Vert sapin (LinguaKlar)')).toBeVisible();

  // Nouveau principal : un professeur de l'école ; l'ancien reste professeur.
  await sheet.getByRole('button', { name: 'Nommer Sophie Lambert principal' }).click();
  const principal = page.getByRole('dialog', { name: 'Nommer Sophie Lambert principal ?' });
  await expect(principal.getByText('Marie Weber reste professeur de l’école.')).toBeVisible();
  await principal.getByRole('button', { name: 'Nommer principal' }).click();
  await expect(page.getByText('Sophie Lambert est maintenant principal de l’école.')).toBeVisible();
  const teachers = sheet.getByRole('list', { name: 'Professeurs de l’école' });
  await expect(teachers.getByRole('listitem').filter({ hasText: 'Sophie Lambert' })).toContainText('Principal');
  await expect(sheet.getByRole('button', { name: 'Nommer Marie Weber principal' })).toBeVisible();

  // Suspension : motif obligatoire ; réactivation : motif facultatif.
  await sheet.getByRole('button', { name: 'Suspendre l’école' }).click();
  const suspend = page.getByRole('dialog', { name: 'Suspendre l’école ?' });
  await suspend.getByRole('button', { name: 'Suspendre l’école' }).click();
  await expect(suspend.getByText('Indiquez le motif.')).toBeVisible();
  await suspend.getByLabel('Motif (interne, obligatoire)').fill('Vérification de l’établissement en cours.');
  await suspend.getByRole('button', { name: 'Suspendre l’école' }).click();
  await expect(page.getByText('École suspendue.')).toBeVisible();
  await expect(sheet.getByText('Motif interne : Vérification de l’établissement en cours.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Réactiver l’école' }).click();
  await page.getByRole('dialog', { name: 'Réactiver l’école ?' }).getByRole('button', { name: 'Réactiver l’école' }).click();
  await expect(page.getByText('École réactivée.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Suspendre l’école' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Fermer' }).first().click();

  // Suppression : motif et confirmation explicite ; les membres quittent l'école, la fiche reste.
  const lycee = await openSheet(page, 'Lycée Victor-Hugo');
  await lycee.getByRole('button', { name: 'Supprimer l’école' }).click();
  const remove = page.getByRole('dialog', { name: 'Supprimer l’école ?' });
  const confirm = remove.getByRole('button', { name: 'Supprimer l’école' });
  await expect(confirm).toBeDisabled();
  await remove.getByRole('checkbox', { name: 'Je confirme la suppression définitive de cette école' }).check();
  await confirm.click();
  await expect(remove.getByText('Indiquez le motif.')).toBeVisible();
  await remove.getByLabel('Motif (interne, obligatoire)').fill('Fermeture de l’établissement.');
  await confirm.click();
  await expect(page.getByText('École supprimée.')).toBeVisible();
  await expect(lycee.getByText(/^École supprimée le /)).toBeVisible();
  await expect(lycee.getByText('Aucun professeur.')).toBeVisible();
  await expect(lycee.getByRole('button', { name: 'Supprimer l’école' })).toHaveCount(0);
  await lycee.getByRole('button', { name: 'Fermer' }).first().click();
  await expect(page.getByRole('list', { name: 'Écoles' }).getByRole('button', { name: 'Ouvrir la fiche de Lycée Victor-Hugo' })).toHaveCount(0);
});

test('droit délégable « Gérer les écoles » : donné par le supra, il ouvre les actions ; le service refuse un nom pris', async ({ page }) => {
  await page.goto(`/espace/utilisateurs?as=supra-admin&reset=1&fiche=${INES}`);
  const ines = page.getByRole('dialog', { name: 'Fiche de Inès Morel' });
  const group = ines.getByRole('group', { name: 'Droits · Écoles' });
  await expect(group).toBeVisible(FIRST_LOAD);
  const right = group.getByRole('switch', { name: /^Gérer les écoles/ });
  await expect(right).not.toBeChecked();
  await right.click();
  await expect(page.getByText('Droit « Gérer les écoles » donné.')).toBeVisible();

  await openSchools(page, 'admin');
  await expect(page.getByText(/^Vous consultez les écoles sans pouvoir les modifier/)).toHaveCount(0);
  const sheet = await openSheet(page, 'École des Tilleuls');
  await sheet.getByRole('button', { name: 'Modifier' }).click();
  await sheet.getByLabel('Nom de l’école').fill('Lycée Victor-Hugo');
  await sheet.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(sheet.getByRole('alert').filter({ hasText: 'Ce nom d’école est déjà pris.' })).toBeVisible();
  await sheet.getByLabel('Nom de l’école').fill('École des Tilleuls de Colmar');
  await sheet.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('École modifiée.')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'École des Tilleuls de Colmar' })).toBeVisible();
});
