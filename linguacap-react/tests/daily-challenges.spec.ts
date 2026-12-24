import { expect as baseExpect, test, type Page } from '@playwright/test';

// Défi LinguaKlar du jour (EVO-161) et jeux sur tout le niveau (EVO-157) sur le simulateur (`npm run dev:mock`) : carte de
// la page des jeux, quiz court joué jusqu'au bout (une seule partie, place au classement du niveau « Prénom I. »), avis
// de l'ouverture, partie de Paires cachées abandonnée (elle ne se rejoue pas), défi envoyé par l'équipe, jeux sur tout le
// niveau, envoi par l'administration (tirage, retrait d'un élément, ouverture et durée, annulation), droit absent,
// 390 px en thème sombre. Horloge fixée à 11 h (Paris) : le défi du jour, ouvert la veille à 17 h, l'est encore.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NOON = new Date('2027-01-13T10:00:00Z');
type MockWindow = typeof window & { linguacapMock?: { state(): Record<string, unknown> } };

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const flags = (page: Page, values: Record<string, string>) => page.addInitScript((entries) => {
  for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
}, values);
const noticesOf = (page: Page, prefix: string) => page.evaluate((kind) => {
  const store = (window as MockWindow).linguacapMock!.state() as { extensions: { exchanges?: { notifications?: { kind: string; title: string; body: string; link: string | null }[] } } };
  return (store.extensions.exchanges?.notifications ?? []).filter((item) => item.kind.startsWith(kind));
}, prefix);

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NOON });
});

/** Répond à chaque question du quiz court (première réponse proposée), jusqu'au score. */
async function playQuiz(page: Page) {
  for (let turn = 0; turn < 25; turn++) {
    const options = page.locator('.dc-quiz .lq-buttons button');
    await expect(options.first()).toBeEnabled();
    // Une réponse en moins de 250 ms rendrait la partie « trop rapide » (hors classement).
    await page.waitForTimeout(400);
    await options.first().click();
    const next = page.getByRole('button', { name: /Question suivante|Voir mon score/ });
    await expect(next).toBeVisible();
    const last = /Voir mon score/.test(await next.innerText());
    await next.click();
    if (last) return;
  }
  throw new Error('Le quiz ne finit pas.');
}

test('élève : défi du jour en quiz court, une seule partie, place au classement du niveau, avis de l’ouverture', async ({ page }) => {
  await flags(page, { 'linguacap-mock-daily-game': 'quiz' });
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  const card = page.getByRole('article', { name: 'Défi LinguaKlar du jour' });
  await expect(card).toContainText('Quiz · 10 questions');
  await card.getByRole('link', { name: 'Relever le défi' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/defi-du-jour\?defi=[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Défi LinguaKlar du jour' })).toBeVisible();
  await expect(page.getByText(/tiré des cours du niveau A1, ouvert 24 heures\. Une seule partie compte/)).toBeVisible();

  // Avis de l'ouverture : élèves du niveau, lien vers le défi (vignette et notification par la file commune).
  const opened = await noticesOf(page, 'game_daily');
  expect(opened).toHaveLength(1);
  expect(opened[0].title).toBe('Défi LinguaKlar du jour');
  expect(opened[0].body).toBe('Niveau A1 · Quiz, 10 questions : ouvert 24 heures. Une seule partie compte pour le classement du niveau.');
  expect(opened[0].link).toMatch(/^\/espace\/jeux\/defi-du-jour\?defi=[0-9a-f-]{36}$/);

  const daily = page.locator('.dc-card').filter({ hasText: 'Défi LinguaKlar du jour' });
  await expect(daily.getByRole('list', { name: 'Trois premiers' }).getByRole('listitem')).toHaveCount(3);
  await daily.getByRole('button', { name: 'Jouer : Défi LinguaKlar du jour' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Quiz' })).toBeVisible();
  await expect(page.getByText('10 questions des cours du niveau A1, les mêmes pour tous.')).toBeVisible();
  await expect(page.getByText('Abandonnée ou inachevée, elle ne compte pas et ne se rejoue pas.')).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByText('Défi LinguaKlar du jour · niveau A1')).toBeVisible();
  await playQuiz(page);

  await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
  await expect(page.getByText(/sur 5 au niveau A1$/)).toBeVisible();
  await expect(page.getByText('Nouveau record !')).toHaveCount(0);
  await page.getByRole('button', { name: 'Voir le classement' }).click();
  const drawer = page.getByRole('dialog', { name: 'Classement · Défi LinguaKlar du jour' });
  await expect(drawer.getByRole('row')).toHaveCount(6);
  await expect(drawer.getByRole('cell', { name: 'Nora L. (vous)' })).toBeVisible();
  await expect(drawer.getByRole('cell', { name: 'Emma B.' })).toBeVisible();
  await expect(drawer.getByText('Seuls le prénom et l’initiale du nom s’affichent.', { exact: false })).toBeVisible();
  await drawer.getByRole('button', { name: 'Fermer' }).click();

  // Une seule partie compte : plus de bouton « Jouer », la partie et la place restent affichées.
  await expect(daily.getByRole('button', { name: /^Jouer/ })).toHaveCount(0);
  await expect(daily).toContainText(/Votre partie : \d+ points? · \d+(er|e) sur 5/);
  await expect(page.locator('.dc-recent li').first()).toContainText('Classement');
});

test('élève : Paires cachées abandonnée, elle ne compte pas et ne se rejoue pas ; défi envoyé par l’équipe', async ({ page }) => {
  await flags(page, { 'linguacap-mock-daily-game': 'memory', 'linguacap-mock-daily-team': 'open' });
  await page.goto('/espace/jeux/defi-du-jour?as=eleve-parcours&reset=1');
  const team = page.locator('.dc-card').filter({ hasText: 'Défi LinguaKlar · Paires cachées' });
  await expect(team).toContainText('Envoyé par l’équipe LinguaKlar à tout le niveau.');
  await expect(team.locator('header p')).toHaveText('4 paires');

  const daily = page.locator('.dc-card').filter({ hasText: 'Défi LinguaKlar du jour' });
  await expect(daily.locator('header p')).toHaveText('Paires cachées · 6 paires');
  await daily.getByRole('button', { name: 'Jouer : Défi LinguaKlar du jour' }).click();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('list', { name: 'Cartes de Paires cachées' }).getByRole('listitem')).toHaveCount(12);
  await page.getByRole('button', { name: 'Quitter la partie' }).click();
  const dialog = page.getByRole('dialog', { name: 'Quitter la partie ?' });
  await expect(dialog).toContainText('vous ne pourrez pas rejouer ce défi');
  await dialog.getByRole('button', { name: 'Quitter la partie' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Défi LinguaKlar du jour' })).toBeVisible();
  await expect(daily).toContainText('Partie abandonnée : elle ne compte pas au classement.');
  await expect(daily.getByRole('button', { name: /^Jouer/ })).toHaveCount(0);
  // Le défi de l'équipe se joue toujours.
  await expect(team.getByRole('button', { name: 'Jouer : Défi LinguaKlar · Paires cachées' })).toBeVisible();
});

test('élève : jeux sur tout le niveau, tirés du réservoir des cours publiés', async ({ page }) => {
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Tout le niveau/ })).toBeVisible();
  await page.getByRole('link', { name: 'Tout le niveau : Paires cachées' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/niveau\/paires$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Paires cachées' })).toBeVisible();
  await expect(page.getByText('Jeux · tout le niveau A1')).toBeVisible();
  await expect(page.getByText(/même les modules que vous n’avez pas encore commencés/)).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('list', { name: 'Cartes de Paires cachées' }).getByRole('listitem')).toHaveCount(12);
  await page.getByRole('button', { name: 'Quitter la partie' }).click();
  await expect(page.getByRole('dialog', { name: 'Quitter la partie ?' })).toContainText('ni pour vos records ni pour les classements');
  await page.getByRole('dialog', { name: 'Quitter la partie ?' }).getByRole('button', { name: 'Quitter la partie' }).click();
  await expect(page.getByRole('button', { name: 'Commencer' })).toBeVisible();

  await page.getByRole('link', { name: 'Tous les jeux' }).click();
  await page.getByRole('link', { name: 'Tout le niveau : Phrase en désordre' }).click();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByText('Jeux · tout le niveau A1')).toBeVisible();
  await expect(page.locator('.gm-stage').first()).toBeVisible();
});

test('administration : tirage vérifié, élément retiré, défi programmé puis annulé ; droit absent', async ({ page }) => {
  await page.goto('/espace?as=supra-admin&reset=1');
  await page.locator('.ws-nav a[href="/espace/quiz-linguaklar"]').click();
  await page.getByRole('link', { name: 'Défis LinguaKlar' }).click();
  await expect(page).toHaveURL(/\/espace\/quiz-linguaklar\/defis$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Défis LinguaKlar' })).toBeVisible();
  await expect(page.getByText(/Chaque jour à 17 h \(heure de Paris\), un défi par niveau publié, ouvert 24 heures/)).toBeVisible();
  await expect(page.locator('.dc-pools li').first()).toContainText(/Niveau A1.*modules? · \d+ mots? dont/s);

  await page.getByLabel('Jeu', { exact: true }).selectOption('memory');
  await page.getByRole('button', { name: 'Voir le tirage' }).click();
  const draft = page.getByRole('region', { name: 'Tirage du niveau A1' });
  await expect(draft.getByRole('heading', { name: 'Niveau A1 · Paires cachées' })).toBeVisible();
  await expect(draft).toContainText('À jouer : 6 paires sur 6 · au moins 3');
  // Le corrigé (traduction) n'est visible qu'ici ; un élément décoché n'est pas joué.
  await draft.getByRole('checkbox').first().uncheck();
  await expect(draft).toContainText('À jouer : 5 paires sur 6 · au moins 3');

  await page.getByRole('radio', { name: 'À une date et une heure' }).check();
  await page.getByLabel('Date', { exact: true }).fill('2027-01-14');
  await page.getByLabel('Heure', { exact: true }).fill('18:30');
  await page.getByLabel('Durée', { exact: true }).selectOption('120');
  await page.getByRole('button', { name: 'Envoyer le défi' }).click();
  await expect(page.getByText(/^Défi programmé : ouverture /)).toBeVisible();

  await page.getByRole('radio', { name: 'De l’équipe' }).click();
  const row = page.locator('.lq-lk-admin-list li').filter({ hasText: 'Défi LinguaKlar · Paires cachées · niveau A1' });
  await expect(row).toContainText('5 paires · envoyé par l’équipe');
  await expect(row).toContainText(/18 h 30 → .*20 h 30 · annonce /);
  await expect(row.getByText('À venir', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Annuler : Défi LinguaKlar · Paires cachées, niveau A1' }).click();
  const confirm = page.getByRole('dialog', { name: 'Annuler ce défi ?' });
  await expect(confirm).toContainText('« Défi LinguaKlar · Paires cachées » du niveau A1 ne pourra plus être joué.');
  await expect(confirm).toContainText('Il n’a pas encore été annoncé : personne n’est prévenu.');
  await confirm.getByRole('button', { name: 'Annuler le défi' }).click();
  await expect(page.getByText('Défi annulé : il ne sera pas annoncé.')).toBeVisible();
  await expect(row.getByText('Annulé', { exact: true })).toBeVisible();

  // Administrateur sans le droit « Quiz LinguaKlar » : ni lien ni page.
  await page.goto('/espace?as=admin&reset=1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.ws-nav a[href="/espace/quiz-linguaklar"]')).toHaveCount(0);
  await page.goto('/espace/quiz-linguaklar/defis');
  await expect(page).toHaveURL(/\/espace$/);
});

test('390 px en thème sombre : défi du jour, quiz et administration sans défilement horizontal', async ({ page }) => {
  await flags(page, { 'linguacap.theme': 'dark', 'linguacap-mock-daily-game': 'quiz', 'linguacap-mock-daily-team': 'open' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/jeux/defi-du-jour?as=eleve-parcours&reset=1');
  await expect(page.locator('.dc-card').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await expect(page.locator('.ws-tabbar')).toBeVisible();
  await page.locator('.dc-card').first().getByRole('button', { name: 'Jouer : Défi LinguaKlar du jour' }).click();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.locator('.dc-quiz .lq-buttons button').first()).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // EVO-147 : pendant une partie, la barre du bas laisse toute la place au jeu (règle commune de l'espace).
  await expect(page.locator('.ws-tabbar')).toBeHidden();
  // Réponses du quiz : cibles de 44 px au moins au téléphone.
  const box = await page.locator('.dc-quiz .lq-buttons button').first().boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  await page.goto('/espace/quiz-linguaklar/defis?as=supra-admin&reset=1');
  await page.getByRole('button', { name: 'Voir le tirage' }).click();
  await expect(page.getByRole('region', { name: 'Tirage du niveau A1' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
