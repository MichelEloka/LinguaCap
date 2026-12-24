import { expect as baseExpect, test, type Page } from '@playwright/test';

// Paires cachées (EVO-147) sur le simulateur : 6, 8 ou 10 paires et score ramené à six paires, liste des paires de la fin
// (article, pluriel, traduction), clavier et lecteur d'écran, coup de pouce après trois coups manqués, mots longs lisibles
// à 1440, 1024, 768 et 390 px, sans animation quand l'appareil le demande, interface en anglais. Les essais lisent le
// tirage dans l'état du simulateur, comme un joueur qui connaît ses mots, et espacent leurs retournements (moins de
// 250 ms entre deux réponses rend la partie « trop rapide »). Nora (élève en parcours, École des Tilleuls) a des mots vus.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
interface MockItem { id: string; word: string | null; article?: string | null; plural?: string | null; pair?: string; lang?: string }
interface MockRound { id: string; game: string; items: MockItem[]; status: string; result: { score: number; hints?: number; moves?: number } | null }
type Games = { rounds: MockRound[]; bests: { learnerId: string; game: string; score: number }[] };

async function games(page: Page): Promise<Games> {
  return page.evaluate(() => (window as unknown as { linguacapMock: { state: () => { extensions: { games: Games } } } })
    .linguacapMock.state().extensions.games);
}
async function lastRound(page: Page) {
  const round = [...(await games(page)).rounds].reverse().find((item) => item.game === 'memory');
  expect(round, 'manche de Paires cachées').toBeTruthy();
  return round as MockRound;
}
const pause = (page: Page) => page.waitForTimeout(320);
const board = (page: Page) => page.getByRole('list', { name: 'Cartes de Paires cachées' });

/** Retourne chaque paire restante, carte allemande puis traduction. */
async function findAll(page: Page, round: MockRound, skip: string[] = []) {
  const tiles = board(page).getByRole('button');
  const index = (id: string) => round.items.findIndex((item) => item.id === id);
  for (const pair of [...new Set(round.items.map((item) => item.pair as string))].filter((value) => !skip.includes(value))) {
    for (const item of round.items.filter((candidate) => candidate.pair === pair)) {
      await tiles.nth(index(item.id)).click();
      await pause(page);
    }
  }
}

test('Paires cachées à 8 paires : grandes cartes, score ramené à six paires, liste des paires avec article et pluriel', async ({ page }) => {
  await page.goto('/espace/jeux/paires?as=eleve-parcours&reset=1');
  const sizes = page.getByRole('group', { name: 'Taille de la partie' });
  await expect(sizes.getByRole('radio', { name: /6 paires/ })).toBeChecked();
  await expect(page.getByText('Le score est ramené à six paires', { exact: false })).toBeVisible();
  await sizes.getByRole('radio', { name: /8 paires/ }).check();
  await expect(sizes.getByRole('radio', { name: /8 paires/ })).toBeChecked();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(board(page).getByRole('button')).toHaveCount(16);
  // De grandes cartes : quatre colonnes sur l'écran de 1280 px, plus de 150 px de large.
  const width = await board(page).getByRole('button').first().evaluate((card) => card.getBoundingClientRect().width);
  expect(width).toBeGreaterThan(150);
  const round = await lastRound(page);
  expect(round.items).toHaveLength(16);
  await findAll(page, round);

  await expect(page.getByRole('heading', { name: 'Paires cachées : partie terminée' })).toBeVisible();
  await expect(page.getByText('Sans faute : 8 paires en 8 coups')).toBeVisible();
  const best = (await games(page)).bests.find((item) => item.game === 'memory' && item.learnerId === NORA);
  // (800 − ⌊secondes/2⌋) × 6/8 : sur 600, comme une partie de six paires.
  expect(best?.score).toBeGreaterThan(560);
  expect(best?.score).toBeLessThanOrEqual(600);
  await expect(page.locator('.gm-over-score')).toContainText('/ 600 points');

  const pairs = page.getByRole('region', { name: 'Les paires de la partie' });
  await expect(pairs.getByRole('listitem')).toHaveCount(8);
  await expect(pairs.getByText('Paire trouvée')).toHaveCount(8);
  for (const item of round.items.filter((tile) => tile.lang === 'de')) {
    const row = pairs.getByRole('listitem').filter({ hasText: item.word as string });
    if (item.article) await expect(row.locator('.gm-art-article')).toHaveText(item.article);
    if (item.plural) await expect(row).toContainText(`die ${item.plural.replace(/^die /, '')}`);
  }
  await expect(page.getByRole('button', { name: 'Rejouer' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Défier un camarade' })).toBeVisible();
  // EVO-147 : « Rejouer » relance aussitôt une partie de la même taille (comme les jeux de cartes et le direct).
  await page.getByRole('button', { name: 'Rejouer' }).click();
  await expect(board(page).getByRole('button')).toHaveCount(16);

  // La taille choisie est gardée pour la partie suivante.
  await page.goto('/espace/jeux/paires?as=eleve-parcours');
  await expect(page.getByRole('group', { name: 'Taille de la partie' }).getByRole('radio', { name: /8 paires/ })).toBeChecked();
});

test('Paires cachées : clavier, lecteur d’écran, coup de pouce après trois coups manqués (moins 20 points)', async ({ page }) => {
  await page.goto('/espace/jeux/paires?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const tiles = board(page).getByRole('button');
  await expect(tiles).toHaveCount(12);
  const round = await lastRound(page);

  // Flèches de carte en carte (quatre colonnes), Début et Fin ; Entrée retourne la carte.
  await expect(tiles.first()).toHaveAttribute('aria-label', 'Carte 1, cachée');
  await tiles.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tiles.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(tiles.nth(5)).toBeFocused();
  await page.keyboard.press('End');
  await expect(tiles.nth(11)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tiles.first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tiles.first()).toHaveAttribute('aria-label', /^Carte 1 : .+, retournée$/);
  await expect(page.locator('.gm-mem [aria-live]')).toHaveText(/^Carte 1 : .+\.$/);
  await expect(page.getByRole('button', { name: /^Coup de pouce/ })).toHaveCount(0);

  // Trois coups manqués d'affilée : une carte de chaque paire.
  const index = (id: string) => round.items.findIndex((item) => item.id === id);
  const singles = [round.items[0], ...[...new Set(round.items.map((item) => item.pair))].filter((pair) => pair !== round.items[0].pair)
    .map((pair) => round.items.find((item) => item.pair === pair) as MockItem)];
  for (const item of singles.slice(1, 6)) {
    await pause(page);
    await tiles.nth(index(item.id)).click();
  }
  await expect(page.locator('.gm-mem [aria-live]')).toHaveText(/Un coup de pouce est possible\.$/);
  const hint = page.getByRole('button', { name: 'Coup de pouce : montrer une paire (moins 20 points)' });
  await expect(hint).toBeVisible();
  await pause(page);
  await hint.click();
  await expect(board(page).getByRole('button', { name: /montrée par le coup de pouce$/ })).toHaveCount(2);
  await expect(page.locator('.gm-mem [aria-live]')).toHaveText(/^Coup de pouce : les cartes \d+ et \d+ forment une paire\.$/);
  await expect(hint).toHaveCount(0);
  await expect(page.locator('.gm-mem-stat.is-hints')).toContainText('1coup de pouce');
  await pause(page);
  await findAll(page, round);

  await expect(page.getByText('6 paires sur 6 en 9 coups, 1 coup de pouce')).toBeVisible();
  const result = (await lastRound(page)).result;
  expect(result?.hints).toBe(1);
  expect(result?.moves).toBe(9);
  // 600 − 3 coups manqués × 10 − 20 − ⌊secondes/2⌋.
  expect(result?.score).toBeGreaterThan(500);
  expect(result?.score).toBeLessThanOrEqual(550);
});

/** Tirage aux mots les plus longs permis (24 caractères en allemand, 32 en français), rejoué au départ de la partie. */
async function longRound(page: Page) {
  const words: [string, string | null, string][] = [
    ['Veranstaltungskalender', 'der', 'le calendrier des manifestations'], ['Lebensmittelgeschäft', 'das', 'l’épicerie'],
    ['Sehenswürdigkeit', 'die', 'la curiosité touristique'], ['Hausaufgabenbetreuung', 'die', 'l’aide aux devoirs'],
    ['sich kennenlernen', null, 'faire connaissance (rencontre)'], ['Entschuldigung!', null, 'Excusez-moi !'],
    ['Vorstellungsgespräch', 'das', 'l’entretien d’embauche'], ['Ich hätte gern ein Brot.', null, 'Je voudrais un pain.'],
    ['Straßenbahnhaltestelle', 'die', 'l’arrêt de tram'], ['Kühlschrank', 'der', 'le réfrigérateur']];
  await page.evaluate(([list, learner]) => {
    type Store = { rounds: unknown[] };
    const store = (window as unknown as { linguacapMock: { state: () => { extensions: { games: Store } } } }).linguacapMock.state().extensions.games;
    const items = (list as [string, string | null, string][]).flatMap(([word, article, translation], index) => [
      { id: '', word, article, translation: null, translationEn: null, lang: 'de', tokens: null, pair: `p${index + 1}`, plural: null, audio: null },
      { id: '', word: translation, article: null, translation: null, translationEn: null, lang: 'fr', tokens: null, pair: `p${index + 1}` },
    ]).map((item, index, all) => ({ ...all[(index * 7) % all.length], id: `t${index + 1}` }));
    const id = '00000000-0000-4000-8000-00000000c147';
    const now = new Date();
    store.rounds.push({ id: crypto.randomUUID(), learnerId: learner, game: 'memory', items, status: 'open', startedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 1_800_000).toISOString(), finishedAt: null, result: null, challengeId: null, clientId: id,
      attempts: {}, guesses: [], dailyWord: null });
    // La page demande un identifiant de manche : celui du tirage préparé, que le simulateur rejoue.
    crypto.randomUUID = () => id;
  }, [words, NORA] as const);
}

for (const [width, height] of [[1440, 900], [1024, 768], [768, 1024], [390, 844]]) {
  test(`Paires cachées à ${width} px : mots longs entiers ou coupés en syllabes, plateau sans défilement`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/espace/jeux/paires?as=eleve-parcours&reset=1');
    await expect(page.getByRole('group', { name: 'Taille de la partie' })).toBeVisible();
    await longRound(page);
    await page.getByRole('button', { name: 'Commencer' }).click();
    await expect(board(page).getByRole('button')).toHaveCount(20);
    const measure = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.gm-mem-front')].map((face) => {
      const word = face.querySelector<HTMLElement>('.gm-mem-word') as HTMLElement;
      return { text: word.textContent ?? '', size: parseFloat(getComputedStyle(face).fontSize),
        over: face.scrollHeight > face.clientHeight + 1 || word.scrollWidth > word.clientWidth + 1 };
    }));
    // Les tailles se calculent une fois le plateau posé et les polices chargées (un instant sur une machine chargée).
    await expect.poll(async () => (await measure()).filter((face) => face.over).map((face) => face.text),
      { message: 'textes qui débordent de leur carte', timeout: 10_000 }).toEqual([]);
    const faces = await measure();
    expect(faces).toHaveLength(20);
    expect(Math.min(...faces.map((face) => face.size))).toBeGreaterThanOrEqual(12);
    // Le plateau tient dans l'écran, sans défilement ni débordement.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
    // Aucune animation quand l'appareil demande de les réduire (une milliseconde au plus, règle générale du thème).
    const flip = await page.locator('.gm-mem-inner').first().evaluate((inner) => parseFloat(getComputedStyle(inner).transitionDuration));
    expect(flip).toBeLessThanOrEqual(.001);
    if (width === 390) {
      // Sur le téléphone, les longs mots allemands se coupent entre deux syllabes (trait d'union conditionnel).
      expect(faces.find((face) => face.text.replace(/­/g, '') === 'Hausaufgabenbetreuung')?.text).toContain('­');
    }
  });
}

test('Paires cachées en anglais : taille de la partie, cartes et annonces traduites', async ({ page }) => {
  // Langue choisie dans les préférences, comme l'élève (le simulateur la garde avec le profil).
  await page.goto('/espace/profil?onglet=preferences&as=eleve-parcours&reset=1');
  await page.getByRole('radiogroup', { name: 'Langue de l’interface' }).getByRole('radio', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
  await page.goto('/espace/jeux/paires');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
  const sizes = page.getByRole('group', { name: 'Game size' });
  await expect(sizes).toBeVisible();
  await expect(sizes.getByText('10 pairs', { exact: true })).toBeVisible();
  await expect(sizes.getByText('20 cards', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  const tiles = page.getByRole('list', { name: 'Hidden pairs cards' }).getByRole('button');
  await expect(tiles).toHaveCount(12);
  await expect(tiles.first()).toHaveAttribute('aria-label', 'Card 1, face down');
  await tiles.first().click();
  await expect(tiles.first()).toHaveAttribute('aria-label', /^Card 1: .+, turned over$/);
  await expect(page.getByText('of 6 pairs')).toBeVisible();
});
