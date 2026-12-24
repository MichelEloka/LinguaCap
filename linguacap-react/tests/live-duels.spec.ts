import { expect as baseExpect, test, type Page } from '@playwright/test';

// Défis en direct entre camarades (EVO-151, EVO-154), longueur du quiz (EVO-155) et direct plus vivant sur le simulateur
// (`npm run dev:mock`). Nora (École des Tilleuls) défie Chloé : accepté (partie à deux, 5 questions), refusé (défi en
// différé proposé, profil ouvert sur le dialogue), sans réponse (2 minutes) ; Nora reçoit le défi de Hugo (bandeau,
// accepter, refuser, défi expiré) ; quiz en solo (ni rang ni podium, « Rejouer en solo ») ; partie rapide de 20 questions
// avec Emma : qui a répondu et en combien de temps, réponses de chacun à la révélation, classement ; 390 px en sombre.
// Délais du simulateur divisés par `linguacap-live-speed` (10 par défaut ici).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const CHLOE = '00000000-0000-4000-8000-00000000ec21';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const flags = (page: Page, values: Record<string, string>) => page.addInitScript((entries) => {
  for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
}, values);
const GAME_URL = /\/espace\/quiz\/jouer\/[0-9a-f-]{36}$/;

test('profil d’un camarade : « Défier » en direct, longueur courte, le camarade accepte et la partie commence à deux', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10' });
  await page.goto(`/espace/camarades/${CHLOE}?as=eleve-parcours&reset=1`);
  await expect(page.getByRole('heading', { level: 1, name: 'Chloé M.' })).toBeVisible();
  await page.locator('.cm-hero').getByRole('button', { name: 'Défier' }).click();
  const dialog = page.getByRole('dialog', { name: 'Lancer un défi' });
  await dialog.getByRole('radio', { name: /En direct/ }).check();
  const live = page.getByRole('dialog', { name: 'Défier en direct' });
  // EVO-154 : tous les jeux se jouent en direct ; le jeu choisi en différé est gardé, le quiz se choisit ici.
  await expect(live.getByLabel('Jeu')).toHaveValue('memory');
  await live.getByLabel('Jeu').selectOption('quiz');
  await expect(live.getByRole('combobox', { name: 'Camarade' })).toHaveValue(CHLOE);
  await expect(live.getByRole('combobox', { name: 'Échéance' })).toHaveCount(0);
  await expect(live.getByText('Pas de notification sur l’appareil entre 21 h et 8 h.', { exact: false })).toBeVisible();
  await live.getByRole('radio', { name: /Court/ }).check();
  await live.getByRole('button', { name: 'Défier en direct' }).click();

  await expect(page).toHaveURL(/\/espace\/jeux\/partie-rapide$/);
  await expect(page.getByRole('heading', { name: 'En attente de Chloé M.' })).toBeVisible();
  await expect(page.getByText(/Défi en direct · Quiz de 5 questions de 15 s · niveau A1/)).toBeVisible();
  await expect(page.getByRole('timer')).toContainText('pour accepter');
  // Chloé (simulée) accepte : la partie à deux part toute seule.
  await expect(page).toHaveURL(GAME_URL, { timeout: 20_000 });
  await expect(page.locator('.lq-player-step')).toContainText(/Question \d \/ 5/, { timeout: 30_000 });
});

test('défi en direct refusé : le lanceur est prévenu et envoie un défi en différé depuis le profil', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10', 'linguacap-mock-duel': 'decline' });
  await page.goto('/espace/jeux/partie-rapide?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Défier un camarade' }).click();
  const dialog = page.getByRole('dialog', { name: 'Défier en direct' });
  // Depuis la partie rapide : le quiz, en direct seulement, à la longueur choisie sur la page.
  await expect(dialog.getByRole('radio', { name: /En différé/ })).toHaveCount(0);
  await dialog.getByRole('combobox', { name: 'Camarade' }).selectOption({ label: 'Chloé M.' });
  await dialog.getByRole('button', { name: 'Défier en direct' }).click();
  await expect(page.getByRole('heading', { name: 'En attente de Chloé M.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Chloé M. a refusé votre défi en direct' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Envoyez plutôt un défi en différé, à relever quand ce sera possible.')).toBeVisible();
  // L'écran le dit déjà : pas de vignette en double (l'avis reste dans la cloche, EVO-146).
  await expect(page.getByRole('log', { name: 'Notifications reçues' }).getByText(/a refusé votre défi/)).toHaveCount(0);
  await page.getByRole('link', { name: 'Envoyer un défi en différé' }).click();
  await expect(page).toHaveURL(new RegExp(`/espace/camarades/${CHLOE}\\?defi=differe$`));
  const later = page.getByRole('dialog', { name: 'Lancer un défi' });
  await expect(later.getByRole('radio', { name: /En différé/ })).toBeChecked();
  await expect(later.getByRole('combobox', { name: 'Camarade' })).toHaveValue(CHLOE);
  await later.getByRole('button', { name: 'Lancer le défi' }).click();
  await expect(page.getByText('Défi lancé.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/espace/camarades/${CHLOE}$`));
  // L'avis du refus est dans la cloche.
  await page.locator('.ws-bell').first().click();
  await expect(page.getByText('Chloé M. a refusé votre défi en direct').first()).toBeVisible();
});

test('défi en direct sans réponse : au bout de 2 minutes, le lanceur est prévenu', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10', 'linguacap-mock-duel': 'silent' });
  await page.goto(`/espace/jeux/partie-rapide?defi=${CHLOE}&longueur=20&as=eleve-parcours&reset=1`);
  await expect(page.getByRole('heading', { name: 'En attente de Chloé M.' })).toBeVisible();
  await expect(page.getByText(/Quiz de 20 questions/)).toBeVisible();
  // Paramètres de lancement retirés de l'adresse (un rechargement ne relance pas de défi).
  await expect(page).toHaveURL(/\/espace\/jeux\/partie-rapide$/);
  await expect(page.getByRole('heading', { name: 'Chloé M. n’a pas répondu à temps' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Envoyer un défi en différé' })).toHaveAttribute('href', `/espace/camarades/${CHLOE}?defi=differe`);
  await page.getByRole('button', { name: 'Autre partie' }).click();
  await expect(page.getByRole('button', { name: 'Lancer une partie rapide' })).toBeVisible();
});

test('défi en direct annulé par le lanceur pendant l’attente', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '1', 'linguacap-mock-duel': 'silent' });
  await page.goto(`/espace/jeux/partie-rapide?defi=${CHLOE}&as=eleve-parcours&reset=1`);
  await expect(page.getByRole('heading', { name: 'En attente de Chloé M.' })).toBeVisible();
  await expect(page.getByRole('timer')).toContainText(/Chloé M\. a [12] min/);
  await page.getByRole('button', { name: 'Annuler le défi' }).click();
  await expect(page.getByText('Défi en direct annulé.')).toBeVisible();
});

test('défi en direct reçu : bandeau « Voir le défi », temps restant, accepter', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '1', 'linguacap-mock-duel-invite': 'open' });
  await page.goto('/espace/bibliotheque?as=eleve-parcours&reset=1');
  const banner = page.locator('.lq-match-banner.is-duel');
  await expect(banner).toContainText('Hugo P. vous défie en direct');
  await banner.getByRole('link', { name: 'Voir le défi' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/partie-rapide\?invitation=[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Hugo P. vous défie en direct' })).toBeVisible();
  // La longueur choisie par Hugo se voit avant d'accepter.
  await expect(page.getByText('Quiz de 5 questions de 15 s, niveau A1, à deux.')).toBeVisible();
  await expect(page.getByRole('timer')).toContainText(/Il vous reste 1 min \d\d s pour accepter\./);
  await page.getByRole('button', { name: 'Accepter le défi' }).click();
  await expect(page).toHaveURL(GAME_URL, { timeout: 20_000 });
  await expect(page.locator('.lq-player-step')).toContainText('Question 1 / 5', { timeout: 30_000 });
});

test('défi en direct reçu puis refusé : l’écran le dit et propose un défi en différé, sans partie', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '1', 'linguacap-mock-duel-invite': 'open' });
  await page.goto('/espace/bibliotheque?as=eleve-parcours&reset=1');
  await page.locator('.lq-match-banner.is-duel').getByRole('link', { name: 'Voir le défi' }).click();
  await page.getByRole('button', { name: 'Refuser' }).click();
  await expect(page.getByRole('heading', { name: 'Défi refusé' })).toBeVisible();
  await expect(page.getByText('Vous avez refusé le défi de Hugo P.', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Envoyer un défi en différé' })).toHaveAttribute('href', /\/espace\/camarades\/[0-9a-f-]{36}\?defi=differe$/);
});

test('défi en direct reçu trop tard : délai passé, ni accepter ni refuser', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10', 'linguacap-mock-duel-invite': 'ended' });
  await page.goto('/espace/bibliotheque?as=eleve-parcours&reset=1');
  const banner = page.locator('.lq-match-banner.is-duel');
  await expect(banner).toBeVisible();
  await banner.getByRole('link', { name: 'Voir le défi' }).click();
  await expect(page.getByText('Le délai de 2 minutes est passé : ce défi en direct n’attend plus de réponse.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accepter le défi' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Autre partie' }).click();
  await expect(page.getByRole('radio', { name: /Normal/ })).toBeChecked();
});

test('quiz en solo, court : pas de rang ni de podium, « Rejouer en solo » à la même longueur', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '4' });
  await page.goto('/espace/jeux/partie-rapide?as=eleve-parcours&reset=1');
  await page.getByRole('radio', { name: /Court/ }).check();
  await page.getByRole('button', { name: 'Jouer en solo' }).click();
  await expect(page).toHaveURL(GAME_URL);
  await expect(page.locator('.lq-player-title')).toHaveText('Quiz en solo');
  await expect(page.locator('.lq-player-step')).toContainText('Question 1 / 5', { timeout: 30_000 });
  // Seul : ni adversaires pendant la question, ni rang à la révélation.
  await expect(page.getByRole('list', { name: 'Vos adversaires' })).toHaveCount(0);
  await page.locator('.lq-buttons .lq-tile').first().click();
  await expect(page.locator('.lq-verdict .lq-rank')).toContainText('Total :', { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.lq-end-rank')).toContainText(/bonnes? réponses? sur 5/);
  await expect(page.getByRole('list', { name: 'Podium' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Rejouer en solo' }).click();
  await expect(page).toHaveURL(GAME_URL);
  await expect(page.locator('.lq-player-step')).toContainText('/ 5', { timeout: 30_000 });
});

test('partie rapide longue : qui a répondu et en combien de temps, réponses à la révélation, classement', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '2' });
  await page.goto('/espace/jeux/partie-rapide?as=eleve-parcours&reset=1');
  await page.getByRole('radio', { name: /Long/ }).check();
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page.getByText(/20 questions de 15 s/)).toBeVisible();
  await expect(page).toHaveURL(GAME_URL, { timeout: 30_000 });
  await expect(page.locator('.lq-player-step')).toContainText('Question 1 / 20', { timeout: 30_000 });
  // Emma répond (jamais si c'est juste) : son temps s'affiche avant la fin de la question.
  const rivals = page.getByRole('list', { name: 'Vos adversaires' });
  await expect(rivals.getByText(/Emma B\.\s*a répondu en \d+,\d s/)).toBeVisible({ timeout: 10_000 });
  await page.locator('.lq-buttons .lq-tile').first().click();
  // Révélation : chaque joueur, juste ou faux, et son temps.
  const answers = page.getByRole('list', { name: 'Réponses des joueurs' });
  await expect(answers).toBeVisible({ timeout: 15_000 });
  await expect(answers.getByText('Vous')).toBeVisible();
  await expect(answers.getByText('Emma B.')).toBeVisible();
  await expect(answers.getByText(/(juste|faux) en \d+,\d s/).first()).toBeVisible();
  // Classement : les deux joueurs, la ligne de l'élève marquée.
  const board = page.getByRole('list', { name: 'Classement', exact: true });
  await expect(board).toBeVisible({ timeout: 15_000 });
  await expect(board.getByText('Nora L. (vous)')).toBeVisible();
  await expect(board.getByText('Emma B.')).toBeVisible();
});

test('390 px en thème sombre : longueur, défi en attente et invitation sans défilement horizontal', async ({ page }) => {
  await flags(page, { 'linguacap.theme': 'dark', 'linguacap-live-speed': '1', 'linguacap-mock-duel': 'silent' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/jeux/partie-rapide?as=eleve-parcours&reset=1');
  await expect(page.getByRole('radio', { name: /Long/ })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto(`/espace/jeux/partie-rapide?defi=${CHLOE}`);
  await expect(page.getByRole('heading', { name: 'En attente de Chloé M.' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
