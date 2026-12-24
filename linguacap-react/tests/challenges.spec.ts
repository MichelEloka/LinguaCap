import { expect as baseExpect, test, type Page } from '@playwright/test';

// Défis et classements des jeux (lot B, EVO-121) sur le simulateur : Nora (École des Tilleuls) a reçu de Chloé un défi
// sur Paires cachées (420 points à battre) ; elle le relève et le bat, puis défie un camarade depuis la fin de partie. Le
// professeur (Mme Weber, principale de l'école) lance un défi à toute l'école. Classement de l'école : ex æquo au même
// rang, l'élève qui joue y entre avec son record.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

interface MockItem { id: string; pair?: string }
async function memoryRound(page: Page) {
  return page.evaluate(() => {
    const state = (window as unknown as { linguacapMock: { state: () => { extensions: { games: { rounds: { game: string; status: string; items: MockItem[] }[] } } } } })
      .linguacapMock.state().extensions.games;
    return [...state.rounds].reverse().find((round) => round.game === 'memory' && round.status === 'open')?.items ?? [];
  });
}
async function playPerfectMemory(page: Page) {
  await page.getByRole('button', { name: 'Commencer' }).click();
  const tiles = page.getByRole('list', { name: 'Cartes de Paires cachées' }).getByRole('button');
  await expect(tiles).toHaveCount(12);
  const items = await memoryRound(page);
  for (const pair of [...new Set(items.map((item) => item.pair))]) {
    for (const item of items.filter((candidate) => candidate.pair === pair)) {
      await tiles.nth(items.findIndex((candidate) => candidate.id === item.id)).click();
      await page.waitForTimeout(320);
    }
  }
  await expect(page.getByRole('heading', { name: 'Paires cachées : partie terminée' })).toBeVisible();
}

test('défi reçu : relevé depuis « Défis », battu, puis défi lancé à un camarade et annulé', async ({ page }) => {
  await page.goto('/espace/jeux/defis?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Défis', level: 1 })).toBeVisible();
  const received = page.getByRole('list', { name: 'Défis' }).getByRole('listitem').filter({ hasText: 'Paires cachées · défi de Chloé M.' });
  await expect(received).toContainText('battre 420 points');
  await expect(received).toContainText('À relever');
  await received.getByRole('link', { name: 'Relever le défi' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/paires\?defi=/);
  // EVO-147 : le départ dit qui a lancé le défi et le score à battre.
  await expect(page.getByText('Défi de Chloé M. : battez 420 points ; votre meilleur score compte.')).toBeVisible();
  await playPerfectMemory(page);
  await expect(page.getByText('Défi battu, bravo !')).toBeVisible();

  // Défi lancé depuis la fin de partie : un camarade de l'école, score de la partie, échéance par défaut (3 jours).
  await page.getByRole('button', { name: 'Défier un camarade' }).click();
  const dialog = page.getByRole('dialog', { name: 'Lancer un défi' });
  await expect(dialog.getByText(/Score à battre : votre score de cette partie/)).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Camarade' }).selectOption({ label: 'Samuel N.' });
  await expect(dialog.getByLabel('Échéance')).toHaveValue('3');
  await dialog.getByRole('button', { name: 'Lancer le défi' }).click();
  await expect(page.getByText('Défi lancé.')).toBeVisible();

  await page.goto('/espace/jeux/defis');
  await page.getByRole('tab', { name: 'Envoyés' }).click();
  const sent = page.getByRole('list', { name: 'Défis' }).getByRole('listitem').filter({ hasText: 'Paires cachées · Samuel N.' });
  await expect(sent).toBeVisible();
  await sent.getByRole('button', { name: 'Détails' }).click();
  const detail = page.getByRole('dialog', { name: 'Paires cachées · Samuel N.' });
  await expect(detail.getByRole('list', { name: 'Participants' })).toContainText('Samuel N.');
  await detail.getByRole('button', { name: 'Annuler le défi' }).click();
  await expect(page.getByText('Défi annulé.')).toBeVisible();
  await detail.getByRole('button', { name: 'Fermer' }).click();
  await page.getByRole('radio', { name: 'Terminés' }).click();
  await expect(page.getByRole('list', { name: 'Défis' }).getByRole('listitem').filter({ hasText: 'Paires cachées · Samuel N.' })).toBeVisible();
});

test('refuser un défi reçu ; l’avis d’un défi ouvre son détail', async ({ page }) => {
  await page.goto('/espace/jeux/defis?as=eleve-parcours&reset=1&defi=00000000-0000-4000-8000-00000000ab01');
  const detail = page.getByRole('dialog', { name: 'Paires cachées · défi de Chloé M.' });
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Refuser' }).click();
  await expect(page.getByText('Défi refusé.')).toBeVisible();
  await expect(detail.getByRole('link', { name: 'Relever le défi' })).toHaveCount(0);
});

test('professeur : défi lancé à toute l’école, reçu par une élève de l’école', async ({ browser }) => {
  const teacher = await browser.newPage();
  await teacher.goto('/espace/jeux/defis?as=professeur&reset=1');
  await expect(teacher.getByRole('heading', { name: 'Défis', level: 1 })).toBeVisible();
  await teacher.getByRole('button', { name: 'Lancer un défi' }).click();
  const dialog = teacher.getByRole('dialog', { name: 'Lancer un défi' });
  // Mme Weber a aussi des classes (lot A) : la première est proposée d'abord.
  await expect(dialog.getByRole('radio', { name: 'Une classe' })).toBeChecked();
  await dialog.getByRole('radio', { name: 'Toute l’école' }).check();
  await expect(dialog.getByRole('radio', { name: 'Toute l’école' })).toBeChecked();
  await dialog.getByLabel('Jeu').selectOption({ label: 'Der, die, das chrono' });
  await dialog.getByLabel('Score à battre (facultatif)').fill('100');
  await dialog.getByLabel('Échéance').selectOption('7');
  await dialog.getByRole('button', { name: 'Lancer le défi' }).click();
  await expect(teacher.getByText('Défi lancé.')).toBeVisible();
  await expect(teacher.getByRole('list', { name: 'Défis' })).toContainText('Der, die, das chrono · toute l’école');
  // L'état du simulateur vit dans la page : l'élève le lit dans le même onglet.
  await teacher.goto('/espace/jeux/defis?as=eleve-parcours');
  await expect(teacher.getByRole('list', { name: 'Défis' })).toContainText('Der, die, das chrono · défi de');
  await teacher.close();
});

test('classement de l’école : ex æquo au même rang, record de l’élève, 390 px', async ({ page }) => {
  await page.goto('/espace/jeux/classements?as=eleve-parcours&reset=1');
  const board = page.getByRole('list', { name: /Classement : Paires cachées, cette semaine/ });
  await expect(board.getByRole('listitem')).toHaveCount(3);
  await expect(board.getByRole('listitem').nth(0)).toContainText('ex æquo');
  await expect(board.getByRole('listitem').nth(2)).toContainText('Samuel N.');
  await page.getByLabel('Jeu').selectOption({ label: 'Mot mystère du jour' });
  await expect(page.getByRole('radio', { name: 'Aujourd’hui' })).toBeVisible();
  await page.goto('/espace/jeux/paires');
  await playPerfectMemory(page);
  await page.goto('/espace/jeux/classements?jeu=memory');
  await expect(page.getByRole('list', { name: /Classement : Paires/ }).getByRole('listitem').first()).toContainText('(vous)');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('classe (lot A) : classement des jeux de la classe et défi lancé depuis la page de la classe', async ({ page }) => {
  // « A2 · objectif » (mock-classes) : Nora, Samuel et Lina ; Chloé est de l'école mais pas de la classe.
  const classId = '00000000-0000-4000-8000-00000000c1a1';
  await page.goto(`/espace/jeux/classements?as=eleve-parcours&reset=1&classe=${classId}`);
  await expect(page.getByRole('combobox', { name: 'Classement' })).toHaveValue(`class:${classId}`);
  const board = page.getByRole('list', { name: /Classement : Paires cachées, cette semaine/ });
  await expect(board.getByRole('listitem')).toHaveCount(2);
  await expect(board.getByRole('listitem').nth(0)).toContainText('Lina G.');
  await expect(board.getByRole('listitem').nth(1)).toContainText('Samuel N.');
  await expect(board).not.toContainText('Chloé M.');

  // Le professeur arrive de la page de la classe (« Lancer un défi ») : la classe est déjà choisie.
  await page.goto(`/espace/jeux/defis?as=professeur&classe=${classId}`);
  const dialog = page.getByRole('dialog', { name: 'Lancer un défi' });
  await expect(dialog.getByRole('radio', { name: 'Une classe' })).toBeChecked();
  await expect(dialog.getByRole('combobox', { name: 'Classe' })).toHaveValue(classId);
  await dialog.getByRole('button', { name: 'Lancer le défi' }).click();
  await expect(page.getByText('Défi lancé.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Défis' })).toContainText('Paires cachées · classe A2 · objectif');
  await page.goto('/espace/jeux/defis?as=eleve-parcours');
  await expect(page.getByRole('list', { name: 'Défis' })).toContainText('Paires cachées · défi de Marie Weber');
});
