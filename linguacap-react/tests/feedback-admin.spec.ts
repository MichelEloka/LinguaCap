import { expect as baseExpect, test, type Page } from '@playwright/test';

// Avis et notes, côté administration (EVO-091) sur le simulateur (`npm run dev:mock`, port 5191) : tableau de bord et
// filtres, contenus à revoir et détail des notes (compte de test signalé, exclu de la moyenne), boîte de réception
// (filtres, réponse, « Marquer comme traité », « Remettre à traiter »), avis à l'auteur dans sa cloche et dans « Mes
// retours », ligne « Avis des utilisateurs » de la cloche et badge du menu, affichage à 390 px. L'état du simulateur est
// gardé dans l'onglet : changer de rôle avec `?as=` sans `reset` montre à l'autre compte ce que le premier vient de faire.
// LINGUACAP_MOCK_URL : un autre simulateur déjà lancé (port 5191 occupé par une autre exécution).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const bell = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const LEA_TEXT = 'J’aime beaucoup les séances courtes';

test('tableau de bord : chiffres clés, période, filtres et évolution sur 12 mois', async ({ page }) => {
  await page.goto('/espace/avis?as=admin&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Avis et notes' })).toBeVisible();
  const stats = page.getByRole('list', { name: 'Chiffres clés' });
  await expect(stats).toContainText('Note moyenne');
  await expect(stats).toContainText('Note de recommandation');
  await expect(stats).toContainText('Invitations suivies d’une note');
  await expect(stats).toContainText('Avis à traiter');
  // Le compte de test (Tom) est exclu et annoncé.
  await expect(page.locator('.fb-dash-meta')).toContainText('1 compte exclu des indicateurs (tests ou sans accord d’analyse)');
  await expect(page.getByRole('heading', { name: 'Notes par genre de contenu' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Note moyenne par semaine, sur 5 :/ })).toBeVisible();

  const before = await page.locator('.fb-dash-meta').textContent();
  await page.getByRole('radio', { name: '12 mois' }).click();
  await expect(page.locator('.fb-dash-meta')).not.toHaveText(before ?? '');
  await page.getByRole('combobox', { name: /^Contenu/ }).selectOption('module');
  const byKind = page.locator('.fb-card').filter({ has: page.getByRole('heading', { name: 'Notes par genre de contenu' }) });
  await expect(byKind.locator('.fb-meters li')).toHaveCount(1);
  await expect(byKind.locator('.fb-meters')).toContainText('Modules');
  await page.getByText('Évolution sur 12 mois').click();
  await expect(page.locator('details table')).toBeVisible();
  await expect(page.getByRole('table').filter({ hasText: 'Rôle' }).first()).toContainText('Élève');
});

test('contenus à revoir : module mal noté, détail des notes avec le compte de test à part', async ({ page }) => {
  await page.goto('/espace/avis?onglet=contenus&as=admin&reset=1');
  const item = page.locator('.fb-low-item').filter({ hasText: 'Nombres, couleurs et coordonnées' });
  await expect(item).toContainText('2,0');
  await expect(item).toContainText('Trop long');
  await item.getByRole('button', { name: /Voir les notes/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Nombres, couleurs et coordonnées' });
  await expect(drawer).toContainText('5 notes (comptes de test exclus)');
  await expect(drawer.locator('.fb-rater-list li').filter({ hasText: 'Tom Mercier' })).toContainText('Compte de test');
  await drawer.getByRole('button', { name: 'Fermer' }).last().click();
  await expect(drawer).toBeHidden();
});

test('boîte de réception : réponse et traitement, l’auteur prévenu, puis avis remis à traiter', async ({ page }) => {
  await page.goto('/espace?as=admin&reset=1');
  // Cloche : avis à traiter et contenus mal notés, comme le badge du menu.
  await bell(page).click();
  const todo = page.getByRole('link', { name: /Avis des utilisateurs/ });
  await expect(todo).toContainText('5 avis à traiter');
  await expect(todo).toContainText('1 contenu mal noté');
  await todo.click();
  await expect(page).toHaveURL(/\/espace\/avis\?onglet=boite/);
  await expect(page.locator('a[href="/espace/avis"]').first()).toContainText('5');

  await expect(page.getByRole('radio', { name: 'À traiter (5)' })).toBeChecked();
  await expect(page.locator('.fb-inbox-item').filter({ hasText: 'Tom Mercier' })).toContainText('Compte de test');
  // Filtres : genre puis retour à tous les genres.
  await page.getByRole('combobox', { name: /^Genre/ }).selectOption('nps');
  await expect(page.locator('.fb-inbox-item')).toHaveCount(1);
  await expect(page.locator('.fb-inbox-item')).toContainText('Anne Rousseau');
  await page.getByRole('combobox', { name: /^Genre/ }).selectOption('');

  await page.locator('.fb-inbox-item').filter({ hasText: LEA_TEXT }).click();
  const detail = page.locator('.fb-detail');
  await expect(detail).toContainText('Léa Durand');
  await detail.getByLabel('Répondre à Léa').fill('Merci Léa ! Nous regardons la vitesse de réécoute.');
  await detail.getByRole('button', { name: 'Envoyer la réponse' }).click();
  await expect(detail.getByRole('list', { name: 'Réponses de l’équipe' })).toContainText('Nous regardons la vitesse de réécoute.');
  await detail.getByRole('button', { name: 'Marquer comme traité' }).click();
  await detail.getByLabel(/Ce que l’équipe a fait/).fill('Les dialogues se réécoutent désormais au ralenti.');
  await detail.getByRole('button', { name: 'Confirmer : traité' }).click();
  await expect(page.getByText('Avis marqué comme traité.')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'À traiter (4)' })).toBeVisible();
  await expect(page.locator('.fb-inbox-item').filter({ hasText: LEA_TEXT })).toHaveCount(0);

  // Léa : avis dans la cloche, « Mes retours » sur l'avis, rubrique « Vous avez dit, nous avons fait ».
  await page.goto('/espace/bibliotheque?as=eleve-suivi');
  await bell(page).click();
  await page.getByRole('dialog', { name: 'Notifications' }).getByRole('link', { name: /Vous avez dit, nous avons fait/ }).click();
  await expect(page).toHaveURL(/\/espace\/mes-retours\?retour=/);
  const mine = page.locator('.fb-item.is-highlighted');
  await expect(mine).toContainText(LEA_TEXT);
  await expect(mine).toContainText('Traité');
  await expect(mine).toContainText('Nous regardons la vitesse de réécoute.');
  await expect(page.locator('.fb-done')).toContainText('Les dialogues se réécoutent désormais au ralenti.');

  // Retour à l'administration : l'avis traité peut être remis à traiter.
  await page.goto('/espace/avis?onglet=boite&as=admin');
  await page.getByRole('radio', { name: /^Traités/ }).click();
  await page.locator('.fb-inbox-item').filter({ hasText: LEA_TEXT }).click();
  await page.locator('.fb-detail').getByRole('button', { name: 'Remettre à traiter' }).click();
  await expect(page.getByText('Avis remis à traiter.')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'À traiter (5)' })).toBeVisible();
});

test('390 px : onglets, tableau de bord et détail d’un avis sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/avis?as=admin&reset=1');
  await expect(page.getByRole('list', { name: 'Chiffres clés' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto('/espace/avis?onglet=boite');
  await page.locator('.fb-inbox-item').first().click();
  await expect(page.locator('.fb-detail')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
