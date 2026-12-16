import { expect as baseExpect, test, type Page } from '@playwright/test';

// Journal « qui a fait quoi » (EVO-099) sur le simulateur (`npm run dev:mock`) : page « Journal » de l'administration
// (filtres auteur, élève, école, type, dates ; pages suivantes par curseur), onglet « Historique » de la fiche d'un élève
// (professeur référent, administration), auteur « Prénom Nom · École », supra administrateur jamais présent ; message
// d'un professeur signé « Prénom Nom · École » chez l'élève de son école.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';

const filter = (page: Page, name: string) => page.getByRole('group', { name: 'Filtres du journal' }).getByRole('combobox', { name, exact: true });

async function openJournal(page: Page, query = '') {
  await page.goto(`/espace/journal?as=admin${query}`);
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible(FIRST_LOAD);
  const journal = page.getByRole('region', { name: 'Journal des actions' }).last();
  await expect(journal.locator('.jr-entry').first()).toBeVisible(FIRST_LOAD);
  return journal;
}

test('administration : jours, auteur « Prénom Nom · École », pages suivantes et filtres', async ({ page }) => {
  await page.goto('/espace?as=admin&reset=1');
  const journal = await openJournal(page);
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Journal' }).first()).toBeVisible();
  await expect(journal.locator('.jr-author', { hasText: 'Marie Weber · École des Tilleuls' }).first()).toBeVisible();
  await expect(journal.getByText('a envoyé un message').first()).toBeVisible();
  // Une page de 50 entrées, puis les plus anciennes par le curseur.
  await expect(journal.locator('.jr-entry')).toHaveCount(50);
  await journal.getByRole('button', { name: 'Voir les actions plus anciennes' }).click();
  await expect(journal.getByText('Début du journal.')).toBeVisible();
  expect(await journal.locator('.jr-entry').count()).toBeGreaterThan(50);
  await expect(journal.locator('.jr-entry', { hasText: 'a créé l’école' })).toBeVisible();

  // Auteur : la principale de l'École des Tilleuls, ses actions seulement.
  await filter(page, 'Auteur').selectOption({ label: 'Marie Weber' });
  await expect.poll(async () => [...new Set(await journal.locator('.jr-author').allTextContents())]).toEqual(['Marie Weber · École des Tilleuls']);

  // Type et école : la suspension de l'Institut par Inès Morel (administratrice, sans école).
  await page.getByRole('button', { name: 'Effacer les filtres' }).click();
  await filter(page, 'Type d’action').selectOption({ label: 'Comptes et écoles' });
  await filter(page, 'École').selectOption({ label: 'Institut franco-allemand' });
  const suspended = journal.locator('.jr-entry', { hasText: 'a suspendu l’école' });
  await expect(suspended).toHaveCount(1);
  await expect(suspended.locator('.jr-author')).toHaveText('Inès Morel');
  await expect(suspended).toContainText('Institut franco-allemand');

  // Dates : une période vide le dit.
  await page.getByRole('button', { name: 'Effacer les filtres' }).click();
  await page.getByRole('textbox', { name: 'Du', exact: true }).fill('2020-01-01');
  await page.getByRole('textbox', { name: 'Au', exact: true }).fill('2020-01-31');
  await expect(page.getByText('Aucune action pour ces filtres')).toBeVisible();
});

test('le supra administrateur n’apparaît jamais ; une action d’un administrateur y entre aussitôt', async ({ page }) => {
  // Le supra suspend le Lycée Victor-Hugo : rien au journal.
  await page.goto('/espace/ecoles?as=supra-admin&reset=1');
  await page.getByRole('button', { name: 'Ouvrir la fiche de Lycée Victor-Hugo' }).click(FIRST_LOAD);
  const sheet = page.getByRole('dialog', { name: 'Lycée Victor-Hugo' });
  await sheet.getByRole('button', { name: 'Suspendre l’école' }).click();
  const dialog = page.getByRole('dialog', { name: 'Suspendre l’école ?' });
  await dialog.getByLabel('Motif (interne, obligatoire)').fill('Contrôle de routine.');
  await dialog.getByRole('button', { name: 'Suspendre l’école' }).click();
  await expect(page.getByText('École suspendue.')).toBeVisible();

  const journal = await openJournal(page);
  await filter(page, 'École').selectOption({ label: 'Lycée Victor-Hugo' });
  await expect(journal.locator('.jr-entry').first()).toBeVisible();
  await expect(journal.locator('.jr-entry', { hasText: 'a suspendu l’école' })).toHaveCount(0);
  await expect(page.getByText('Hélène Vasseur')).toHaveCount(0);

  // Un professeur écrit à Nora : l'action entre au journal, sans le texte du message.
  await page.goto(`/espace/eleves/${NORA}?onglet=messages&as=professeur`);
  const text = 'Pense à la mission de jeudi : trois phrases au passé composé.';
  const thread = page.getByRole('region', { name: /^Conversation avec/ });
  await thread.getByRole('textbox', { name: 'Message' }).fill(text);
  await thread.getByRole('button', { name: 'Envoyer' }).click();
  // Message remis (heure affichée) avant de quitter la page.
  await expect(thread.getByRole('article').filter({ hasText: text }).locator('time')).toBeVisible();
  const after = await openJournal(page);
  const latest = after.locator('.jr-entry').first();
  await expect(latest).toContainText('Marie Weber · École des Tilleuls');
  await expect(latest).toContainText('a envoyé un message');
  await expect(latest).toContainText('Nora Lefèvre');
  await expect(page.getByText(text)).toHaveCount(0);
});

test('historique d’un élève : onglet de la fiche pour son professeur et pour l’administration', async ({ page }) => {
  await page.goto(`/espace/eleves/${NORA}?onglet=historique&as=professeur&reset=1`);
  await expect(page.getByRole('tab', { name: /Historique/ })).toHaveAttribute('aria-selected', 'true', FIRST_LOAD);
  const history = page.getByRole('region', { name: 'Historique de Nora Lefèvre' });
  await expect(history.locator('.jr-entry').first()).toBeVisible(FIRST_LOAD);
  await expect(history.locator('.jr-entry', { hasText: 'a validé le contrat' })).toContainText('Marie Weber · École des Tilleuls');
  await expect(history.locator('.jr-entry', { hasText: 'a créé le parcours' })).toContainText('Nora Lefèvre · École des Tilleuls');
  // L'élève est le sujet de l'onglet : pas de ligne « Élève : ».
  await expect(history.getByText('Élève :')).toHaveCount(0);

  await page.goto(`/espace/eleves/${NORA}?onglet=historique&as=admin`);
  const admin = page.getByRole('region', { name: 'Historique de Nora Lefèvre' });
  await expect(admin.locator('.jr-entry', { hasText: 'a validé le contrat' })).toBeVisible(FIRST_LOAD);
});

test('message d’un professeur de l’école : signé « Prénom Nom · École » chez l’élève', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-parcours&reset=1');
  const thread = page.getByRole('region', { name: 'Conversation avec Marie Weber' });
  await expect(thread).toBeVisible(FIRST_LOAD);
  await expect(thread.locator('.ex-msg-author', { hasText: 'Marie Weber' }).first()).toContainText('Marie Weber · École des Tilleuls');
});
