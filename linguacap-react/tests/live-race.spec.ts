import { expect as baseExpect, test, type Page } from '@playwright/test';

// Parties en direct des jeux d'Apprentissage (EVO-154) sur le simulateur (`npm run dev:mock`) : partie rapide de Paires
// cachées avec Emma B. (compte à rebours, même tirage, course en direct, podium, record), défi en direct de Chloé sur
// Relier les mots depuis la page du jeu (révision des cartes dues de Nora seulement), invitation à une partie rapide d'un
// autre jeu (bandeau, salle, départ d'un joueur qui n'arrête pas les autres), choix du jeu sur « Partie rapide » (le mot
// mystère du jour ne se joue pas en direct), et 390 px en sombre. Délais du simulateur divisés par `linguacap-live-speed`.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const CHLOE = '00000000-0000-4000-8000-00000000ec21';
const RACE_URL = /\/espace\/jeux\/direct\/[0-9a-f-]{36}$/;

interface MockItem { id: string; word: string | null; article: string | null; translation: string | null; pair?: string }
interface MockRound { id: string; game: string; items: MockItem[]; status: string; learnerId: string; matchId?: string | null }
type Games = { rounds: MockRound[]; bests: { learnerId: string; game: string; score: number }[] };

const flags = (page: Page, values: Record<string, string>) => page.addInitScript((entries) => {
  for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
}, values);
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pause = (page: Page) => page.waitForTimeout(320);

async function games(page: Page): Promise<Games> {
  return page.evaluate(() => (window as unknown as { linguacapMock: { state: () => { extensions: { games: Games } } } })
    .linguacapMock.state().extensions.games);
}
/** Manche en direct ouverte de Nora pour ce jeu (celle de la course). */
async function liveRound(page: Page, game: string): Promise<MockRound> {
  let found: MockRound | undefined;
  await expect.poll(async () => {
    found = [...(await games(page)).rounds].reverse().find((item) => item.game === game && item.status === 'open' && item.learnerId === NORA && item.matchId);
    return Boolean(found);
  }).toBe(true);
  return found as MockRound;
}
async function noraGrades(page: Page) {
  return page.evaluate((learner) => {
    const mock = (window as unknown as { linguacapMock: { state: () => { extensions: { cards: { logs: { learnerId: string; grade: string }[] } } } } }).linguacapMock;
    return mock.state().extensions.cards.logs.filter((item) => item.learnerId === learner).map((item) => item.grade);
  }, NORA);
}

/** Paires cachées : chaque paire retournée, à un rythme humain (une réponse en moins de 250 ms rend la partie « trop rapide »). */
async function playMemory(page: Page) {
  const board = page.getByRole('list', { name: 'Cartes de Paires cachées' });
  await expect(board.getByRole('button')).toHaveCount(12);
  const round = await liveRound(page, 'memory');
  const index = (id: string) => round.items.findIndex((item) => item.id === id);
  const tiles = board.getByRole('button');
  for (const pair of [...new Set(round.items.map((item) => item.pair))]) {
    const [a, b] = round.items.filter((item) => item.pair === pair);
    await tiles.nth(index(a.id)).click();
    await pause(page);
    await tiles.nth(index(b.id)).click();
    await pause(page);
  }
}

test('partie rapide de Paires cachées : même tirage, course en direct, podium, record et « Rejouer »', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10' });
  await page.goto('/espace/jeux/partie-rapide?jeu=memory&as=eleve-parcours&reset=1');
  await expect(page.getByRole('combobox', { name: 'Jeu' })).toHaveValue('memory');
  await expect(page.getByText('Paires cachées contre un à trois élèves de votre niveau', { exact: false })).toBeVisible();
  // La longueur ne concerne que le quiz.
  await expect(page.getByRole('radio', { name: /Court/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();

  // Emma B. (simulée) rejoint : la course part, sur la page de la partie.
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  await expect(page.getByText('Partie rapide · niveau A1')).toBeVisible();
  const side = page.getByRole('complementary', { name: 'Course en direct' });
  await expect(side.getByRole('list', { name: 'Classement en direct' })).toContainText('Nora L. (vous)');
  await expect(side).toContainText('Emma B.');
  await playMemory(page);

  // Fin : score recalculé et record, puis, Emma ayant fini, classement final et podium.
  await expect(page.getByText('Nouveau record !')).toBeVisible();
  await expect(side.getByRole('heading', { name: 'Classement final' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: /Vous gagnez la partie !|Vous terminez/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Podium' })).toBeVisible();
  await expect(side.getByText(/a terminé en \d+ s/)).toBeVisible();
  // EVO-147 : les paires de la partie, mot allemand et traduction, toutes trouvées.
  const pairs = page.getByRole('region', { name: 'Les paires de la partie' });
  await expect(pairs.getByRole('listitem')).toHaveCount(6);
  await expect(pairs.getByText('Paire trouvée')).toHaveCount(6);
  await expect(page.getByRole('link', { name: 'Rejouer' })).toHaveAttribute('href', '/espace/jeux/partie-rapide?jeu=memory&lancer=1');
  await expect(page.getByRole('link', { name: 'Jouer seul' })).toHaveAttribute('href', '/espace/jeux/paires');
  const best = (await games(page)).bests.find((item) => item.game === 'memory' && item.learnerId === NORA);
  expect(best?.score).toBeGreaterThan(0);

  // « Rejouer » relance aussitôt une partie rapide du même jeu.
  await page.getByRole('link', { name: 'Rejouer' }).click();
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  await expect(page.getByRole('list', { name: 'Cartes de Paires cachées' }).getByRole('button')).toHaveCount(12, { timeout: 20_000 });
});

test('partie rapide de Der, die, das chrono : verdict à chaque réponse, avance en direct, noms de la partie à la fin', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10' });
  await page.goto('/espace/jeux/partie-rapide?jeu=articles&as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Partie rapide', level: 1 })).toBeVisible();
  // Nora n'a vu que quatre noms : douze noms notés dans son carnet (dix au moins pour jouer), sans recharger la page.
  await page.evaluate((learnerId) => {
    const state = (window as unknown as { linguacapMock: { state: () => { words: Record<string, unknown>[] } } }).linguacapMock.state();
    const now = new Date().toISOString();
    [['der Tisch', 'la table'], ['die Lampe', 'la lampe'], ['das Fenster', 'la fenêtre'], ['der Stuhl', 'la chaise'], ['die Tür', 'la porte'],
      ['das Buch', 'le livre'], ['die Zeitung', 'le journal'], ['das Mädchen', 'la fille'], ['der Bahnhof', 'la gare'],
      ['die Wohnung', 'l’appartement'], ['das Zimmer', 'la pièce'], ['der Schlüssel', 'la clé']].forEach(([word, note], index) => state.words.push({
      id: `c2000000-0000-4000-8000-${String(index).padStart(12, '0')}`, learnerId, languageId: 'de', word, note, sourceKind: 'manual', sourceId: null,
      createdAt: now, updatedAt: now,
    }));
  }, NORA);
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  const choices = page.getByRole('group', { name: 'Article' });
  await expect(choices).toBeVisible({ timeout: 20_000 });
  const round = await liveRound(page, 'articles');
  await pause(page);
  const items = round.items as (MockItem & { answer?: string })[];
  const word = page.locator('.gm-art-word');
  const over = page.getByRole('region', { name: 'Les noms de la partie' });
  const mine = page.getByRole('complementary', { name: 'Course en direct' }).getByRole('listitem').filter({ hasText: 'Nora L. (vous)' });
  for (let turn = 0; turn < items.length; turn++) {
    if (await over.isVisible()) break;
    const shown = ((await word.textContent()) ?? '').replace(/\u00AD/g, '').trim();
    const item = items.find((candidate) => candidate.word === shown);
    expect(item, `nom affiché « ${shown} »`).toBeTruthy();
    await choices.getByRole('button', { name: item?.answer as string, exact: true }).click();
    await expect(page.locator('.gm-art-verdict-chip')).toContainText('+10');
    // EVO-147 : l'avance en direct suit les réponses vérifiées par le service, sans attendre la fin.
    if (turn === 0) {
      await expect(mine).toContainText('1 réponse');
      await expect(mine.locator('.lq-board-score')).toHaveText(/(^|\D)10$/);
    }
    await pause(page);
  }
  // Fin : tous les noms justes du premier coup, avec article et traduction.
  await expect(over.getByRole('list', { name: /^Justes? du premier coup$/ }).getByRole('listitem')).toHaveCount(items.length, { timeout: 15_000 });
  await expect(page.getByText(`Meilleure série : ${items.length} d’affilée`)).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('défi en direct sur Relier les mots depuis la page du jeu : seules les cartes dues de Nora sont révisées', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10' });
  // Les cartes de Nora (créées à la lecture de « Mes cartes ») passent « à revoir » et dues : la partie les révise.
  await page.goto('/espace/cartes?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /cartes à réviser/ })).toBeVisible();
  await page.evaluate((learner) => {
    type Card = { learnerId: string; facet: string; state: string; dueAt: string | null; intervalDays: number; reps: number; ease: number;
      lastReviewedAt: string | null; stability?: number | null; difficulty?: number | null };
    const state = (window as unknown as { linguacapMock: { state: () => { extensions: { cards: { cards: Card[] } } } } }).linguacapMock.state();
    for (const card of state.extensions.cards.cards.filter((item) => item.learnerId === learner && item.facet === 'meaning')) {
      Object.assign(card, { state: 'review', dueAt: new Date(Date.now() - 86_400_000).toISOString(), intervalDays: 3, reps: 2, ease: 2.5,
        lastReviewedAt: new Date(Date.now() - 4 * 86_400_000).toISOString(), stability: 3, difficulty: 5 });
    }
    sessionStorage.setItem('linguacap-mock-state', JSON.stringify(state));
  }, NORA);
  expect(await noraGrades(page)).toHaveLength(0);

  await page.goto('/espace/jeux/relier?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: 'Relier les mots', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Défier un camarade' }).click();
  await page.getByRole('dialog', { name: 'Lancer un défi' }).getByRole('radio', { name: /En direct/ }).check();
  const dialog = page.getByRole('dialog', { name: 'Défier en direct' });
  await expect(dialog.getByLabel('Jeu')).toHaveValue('match');
  await expect(dialog.getByLabel('Jeu')).toBeDisabled();
  await expect(dialog.getByText('Le même tirage pour vous deux, au niveau le plus bas des deux.', { exact: false })).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Camarade' }).selectOption({ label: 'Chloé M.' });
  await dialog.getByRole('button', { name: 'Défier en direct' }).click();

  await expect(page).toHaveURL(/\/espace\/jeux\/partie-rapide\?jeu=match$/);
  await expect(page.getByRole('heading', { name: 'En attente de Chloé M.' })).toBeVisible();
  await expect(page.getByText(/Défi en direct · Relier les mots, \d+ mots à relier · niveau A1/)).toBeVisible();
  // Chloé (simulée) accepte : la course part.
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  await expect(page.getByText('Défi en direct contre Chloé M.')).toBeVisible();

  const round = await liveRound(page, 'match');
  const translations = new Map(round.items.map((item) => [item.word as string, item.translation as string]));
  const german = page.getByRole('list', { name: 'Mots allemands' }).getByRole('button');
  const french = page.getByRole('list', { name: 'Traductions' }).getByRole('button');
  await expect(german.first()).toBeVisible({ timeout: 20_000 });
  for (let played = 0; played < round.items.length;) {
    const count = await german.count();
    let progressed = false;
    for (let index = 0; index < count; index++) {
      if (await german.nth(index).isDisabled()) continue;
      const word = ((await german.nth(index).textContent())?.trim() ?? '').replace(/^(der|die|das) /, '');
      await german.nth(index).click();
      await pause(page);
      await french.filter({ hasText: translations.get(word) as string }).first().click();
      await pause(page);
      played += 1;
      progressed = true;
    }
    if (!progressed) await page.waitForTimeout(300);
    if (await page.getByRole('heading', { name: 'Classement final' }).isVisible()) break;
    if (!(await german.first().isVisible().catch(() => false))) break;
  }

  await expect(page.getByRole('heading', { name: 'Classement final' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('list', { name: 'Podium' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Revanche contre Chloé M.' })).toHaveAttribute('href', `/espace/jeux/partie-rapide?jeu=match&defi=${CHLOE}`);
  await expect(page.getByText('Les mots de la partie qui étaient dans vos cartes à revoir aujourd’hui ont compté comme une révision.')).toBeVisible();
  // Révisions : les mots du tirage qui sont des cartes dues de Nora, juste → « Bien », une fois par mot ; jamais plus que le tirage.
  await expect.poll(async () => (await noraGrades(page)).length).toBeGreaterThan(0);
  const grades = await noraGrades(page);
  expect(grades.length).toBeLessThanOrEqual(round.items.length);
  expect(grades.every((grade) => grade === 'good')).toBe(true);
});

test('invitation à une partie rapide de Paires cachées : bandeau, salle, départ d’un joueur sans arrêter les autres', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10', 'linguacap-mock-match-invite': 'open', 'linguacap-mock-invite-game': 'memory' });
  await page.goto('/espace/bibliotheque?as=eleve-parcours&reset=1');
  const banner = page.locator('.lq-match-banner');
  await expect(banner).toContainText('Un élève du niveau A1 lance une partie rapide (Paires cachées) : rejoignez-le maintenant.');
  await banner.getByRole('link', { name: 'Rejoindre' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/partie-rapide\?invitation=[0-9a-f-]{36}&jeu=memory$/);
  await expect(page.getByText('Partie rapide du niveau A1, Paires cachées (6 paires à retrouver) : 1 joueur sur 4 dans la salle.')).toBeVisible();
  await page.getByRole('button', { name: 'Rejoindre la partie' }).click();
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  const side = page.getByRole('complementary', { name: 'Course en direct' });
  await expect(side).toContainText('Hugo P.');
  await expect(page.getByRole('list', { name: 'Cartes de Paires cachées' }).getByRole('button')).toHaveCount(12, { timeout: 20_000 });
  // Pas de bandeau d'invitation pendant la course.
  await expect(page.locator('.lq-match-banner')).toHaveCount(0);
  await page.getByRole('button', { name: 'Quitter la partie' }).click();
  // EVO-147 : quitter se confirme, comme dans tous les jeux.
  const leaving = page.getByRole('dialog', { name: 'Quitter la partie ?' });
  await expect(leaving).toContainText('Les autres joueurs continuent sans vous');
  await leaving.getByRole('button', { name: 'Quitter la partie' }).click();
  await expect(page.getByText('Vous avez quitté la partie', { exact: true })).toBeVisible();
  await expect(page.getByText('Les autres joueurs continuent : votre manche ne compte pas.')).toBeVisible();
  await expect(side).toContainText('a quitté la partie');
  // Hugo finit sa manche : la course se termine sans attendre le joueur parti.
  await expect(side.getByRole('heading', { name: 'Classement final' })).toBeVisible({ timeout: 30_000 });
});

test('« Partie rapide » : choix du jeu, adresse gardée, le mot mystère du jour ne se joue pas en direct', async ({ page }) => {
  await page.goto('/espace/jeux/partie-rapide?jeu=mystery&as=eleve-parcours&reset=1');
  const game = page.getByRole('combobox', { name: 'Jeu' });
  await expect(game).toHaveValue('quiz');
  await expect(game.locator('option')).toHaveText(['Quiz', 'Paires cachées', 'Der, die, das chrono', 'Phrase en désordre', 'Relier les mots',
    'Écrire le mot', 'Écoute', 'Contre-la-montre', 'Genre avancé', 'Pluriels', 'Prépositions et cas', 'Verbes',
    'Stadt, Land, Fluss', 'Conjugaison', 'Déclinaison', 'Moisson de mots', 'Mot-fleuve', 'Lettres mêlées']); // EVO-159, EVO-160 : jeux de grille et de lettres en direct
  await expect(page.getByText('Le mot mystère du jour ne se joue pas en direct : c’est le même mot pour toute l’école, une partie par jour.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Normal/ })).toBeChecked();
  await game.selectOption('match');
  await expect(page).toHaveURL(/\/espace\/jeux\/partie-rapide\?jeu=match$/);
  await expect(page.getByText('Relier les mots contre un à trois élèves de votre niveau', { exact: false })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Normal/ })).toHaveCount(0);
  // « Jouer en solo » d'un autre jeu que le quiz : sa page (les cartes du jour pour un jeu de cartes).
  await page.getByRole('button', { name: 'Jouer en solo' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/relier$/);
  await expect(page.getByRole('button', { name: 'Jouer seul' })).toBeVisible();
  // Accueil des jeux : « En direct » sur chaque jeu, sauf le mot mystère.
  await page.goto('/espace/jeux');
  await expect(page.getByRole('link', { name: 'En direct : Contre-la-montre' })).toHaveAttribute('href', '/espace/jeux/partie-rapide?jeu=speed');
  await expect(page.getByRole('link', { name: /En direct : Mot mystère/ })).toHaveCount(0);
});

test('390 px en thème sombre : course de Paires cachées sans défilement horizontal, classement au-dessus du plateau', async ({ page }) => {
  await flags(page, { 'linguacap.theme': 'dark', 'linguacap-live-speed': '10' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/jeux/partie-rapide?jeu=memory&lancer=1&as=eleve-parcours&reset=1');
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  const board = page.getByRole('list', { name: 'Cartes de Paires cachées' });
  await expect(board.getByRole('button')).toHaveCount(12, { timeout: 20_000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  const sideBox = await page.getByRole('complementary', { name: 'Course en direct' }).boundingBox();
  const boardBox = await board.boundingBox();
  expect(sideBox && boardBox && sideBox.y < boardBox.y).toBe(true);
  await playMemory(page);
  await expect(page.getByRole('heading', { name: 'Classement final' })).toBeVisible({ timeout: 30_000 });
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
