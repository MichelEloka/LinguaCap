import { expect as baseExpect, test, type Page } from '@playwright/test';

// Jeux de LinguaKlar (lot B, EVO-121 et EVO-123) sur le simulateur : accueil des jeux, Paires cachées, Der/die/das chrono, Phrase en
// désordre et Mot mystère du jour, à 1440 px puis à 390 px (sans débordement, thème sombre). Le simulateur recalcule le
// score comme le service (jamais reçu du client) ; les essais lisent le corrigé dans l'état du simulateur, comme un
// joueur qui connaît ses mots, et espacent leurs réponses (une réponse en moins de 250 ms rend la partie « trop rapide »).
// Nora (élève en parcours, École des Tilleuls) a commencé « a1-hallo » ; Léa (élève suivie, sans école) a trois modules.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

interface MockItem { id: string; word: string | null; pair?: string; sentence?: string; tokens: { id: string; text: string }[] | null; answer?: string }
interface MockRound { id: string; game: string; items: MockItem[]; status: string }
type Games = { rounds: MockRound[]; words: { key: string; word: string }[]; bests: { learnerId: string; game: string; score: number }[] };

async function games(page: Page): Promise<Games> {
  return page.evaluate(() => (window as unknown as { linguacapMock: { state: () => { extensions: { games: Games } } } })
    .linguacapMock.state().extensions.games);
}
async function lastRound(page: Page, game: string) {
  const state = await games(page);
  const round = [...state.rounds].reverse().find((item) => item.game === game && item.status === 'open');
  expect(round, `manche ouverte de ${game}`).toBeTruthy();
  return round as MockRound;
}
const pause = (page: Page) => page.waitForTimeout(320);
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test('accueil des jeux : entrée « Jeux », jeux de mémoire, jeux des cartes, mot mystère, raison d’un jeu fermé', async ({ page }) => {
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Jeux', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Jeux', exact: true }).first()).toHaveAttribute('href', '/espace/jeux');
  await expect(page.getByRole('heading', { name: 'Mot mystère du jour' })).toBeVisible();
  for (const name of ['Paires cachées', 'Der, die, das chrono', 'Phrase en désordre', 'Relier les mots', 'Écrire le mot', 'Écoute', 'Contre-la-montre']) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  // Nora n'a que quatre noms avec article : Der/die/das en demande dix.
  const articles = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Der, die, das chrono' }) });
  await expect(articles.getByText('Terminez quelques leçons pour débloquer ce jeu.')).toBeVisible();
  // EVO-154 : les jeux de cartes ont leur page dans « Jeux » ; chaque jeu sauf le mot mystère se joue aussi en direct.
  await expect(page.getByRole('link', { name: 'Jouer : Relier les mots' })).toHaveAttribute('href', '/espace/jeux/relier');
  await expect(page.getByRole('link', { name: 'En direct : Paires cachées' })).toHaveAttribute('href', '/espace/jeux/partie-rapide?jeu=memory');
  await expect(page.getByRole('link', { name: 'En direct : Der, die, das chrono' })).toHaveAttribute('href', '/espace/jeux/partie-rapide?jeu=articles');
  // EVO-158 : plus les quatre jeux de classement, en direct sur les mots du niveau ; EVO-159 : plus les trois jeux de grille ;
  // EVO-160 : plus les trois jeux de lettres.
  await expect(page.getByRole('link', { name: /^En direct : / })).toHaveCount(17);
  await expect(page.getByRole('link', { name: /Défis · 1 à relever/ })).toBeVisible();
});

test('Paires cachées : journal des retournements rejoué, record, défi possible', async ({ page }) => {
  await page.goto('/espace/jeux/paires?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const board = page.getByRole('list', { name: 'Cartes de Paires cachées' });
  await expect(board.getByRole('button')).toHaveCount(12);
  const round = await lastRound(page, 'memory');
  const index = (id: string) => round.items.findIndex((item) => item.id === id);
  const tiles = board.getByRole('button');
  // Une carte cachée occupe toute sa case (pas une simple bordure de quelques pixels).
  const cell = await tiles.first().evaluate((tile) => [tile.getBoundingClientRect().width, (tile.parentElement as HTMLElement).getBoundingClientRect().width]);
  expect(cell[0]).toBeGreaterThan(cell[1] - 2);
  // Un coup manqué d'abord : deux tuiles de paires différentes.
  const [first, other] = [round.items[0], round.items.find((item) => item.pair !== round.items[0].pair) as MockItem];
  await tiles.nth(index(first.id)).click();
  await pause(page);
  await tiles.nth(index(other.id)).click();
  await expect(page.locator('.gm-mem-card.is-wrong')).toHaveCount(2);
  await page.waitForTimeout(1000);
  for (const pair of [...new Set(round.items.map((item) => item.pair))]) {
    const [a, b] = round.items.filter((item) => item.pair === pair);
    await tiles.nth(index(a.id)).click();
    await pause(page);
    await tiles.nth(index(b.id)).click();
    await pause(page);
  }
  await expect(page.getByRole('heading', { name: 'Paires cachées : partie terminée' })).toBeVisible();
  await expect(page.getByText('Nouveau record !')).toBeVisible();
  await expect(page.getByText('6 paires sur 6 en 7 coups')).toBeVisible();
  const best = (await games(page)).bests.find((item) => item.game === 'memory' && item.learnerId === '00000000-0000-4000-8000-000000000105');
  // 6 paires, 7 coups : 600 − 10 − ⌊secondes/2⌋.
  expect(best?.score).toBeGreaterThan(560);
  expect(best?.score).toBeLessThanOrEqual(590);
  await expect(page.locator('.gm-over-score')).toContainText(String(best?.score));
  await expect(page.getByRole('button', { name: 'Défier un camarade' })).toBeVisible();
  // Rang dans le classement de l'école (Chloé et Lina ont 520 cette semaine).
  await expect(page.getByText(/1er · École des Tilleuls/)).toBeVisible();
});

test('Der, die, das chrono : réponses au clavier, corrections à la fin, score recalculé', async ({ page }) => {
  await page.goto('/espace/jeux/der-die-das?as=eleve-suivi&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('group', { name: 'Article' })).toBeVisible();
  const round = await lastRound(page, 'articles');
  expect(round.items.length).toBeGreaterThanOrEqual(10);
  expect(round.items.every((item) => item.answer)).toBe(true);
  // L'article n'est jamais montré au joueur.
  await expect(page.locator('.gm-noun')).not.toContainText(/\b(der|die|das)\b/);
  let expected = 0;
  for (const [position, item] of round.items.entries()) {
    const right = position % 4 !== 3;
    const key = right ? String(['der', 'die', 'das'].indexOf(item.answer as string) + 1) : (item.answer === 'der' ? '2' : '1');
    expected += right ? 10 : -5;
    await page.keyboard.press(key);
    await pause(page);
  }
  await expect(page.getByRole('heading', { name: 'Der, die, das chrono : partie terminée' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toContainText(String(Math.max(0, expected)));
  await expect(page.getByRole('list', { name: 'Corrections' })).toBeVisible();
});

test('Phrase en désordre : vérification par phrase, deux essais, solution montrée', async ({ page }) => {
  await page.goto('/espace/jeux/phrase?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('list', { name: 'Mots à placer' })).toBeVisible();
  const round = await lastRound(page, 'sentence');
  for (const [position, item] of round.items.entries()) {
    const tokens = item.tokens ?? [];
    const words = (item.sentence ?? '').split(' ');
    if (position === 0) {
      // Deux essais faux : la solution s'affiche, puis « Phrase suivante ».
      for (let attempt = 0; attempt < 2; attempt++) {
        for (const token of [...tokens].reverse()) await page.getByRole('list', { name: 'Mots à placer' }).getByRole('button', { name: `Placer ${token.text}` }).first().click();
        if ([...tokens].reverse().map((token) => token.text).join(' ') === item.sentence) break;
        await page.getByRole('button', { name: 'Vérifier' }).click();
        await pause(page);
        if (attempt === 0) {
          await expect(page.getByText('Pas encore : il vous reste 1 essai.')).toBeVisible();
          await page.getByRole('button', { name: 'Effacer' }).click();
        }
      }
      await expect(page.getByText(`La bonne phrase : ${item.sentence}`)).toBeVisible();
      await page.getByRole('button', { name: 'Phrase suivante' }).click();
      continue;
    }
    const used = new Set<string>();
    for (const word of words) {
      const token = tokens.find((candidate) => candidate.text === word && !used.has(candidate.id)) as { id: string; text: string };
      used.add(token.id);
      await page.getByRole('list', { name: 'Mots à placer' }).getByRole('button', { name: `Placer ${token.text}` }).first().click();
    }
    await page.getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.getByText('Bravo, c’est la bonne phrase.')).toBeVisible();
    await page.waitForTimeout(1000);
  }
  await expect(page.getByRole('heading', { name: 'Phrase en désordre : partie terminée' })).toBeVisible();
  // 4 phrases justes au premier essai, une manquée : 80 points sur 100.
  await expect(page.locator('.gm-over-score')).toContainText(`${(round.items.length - 1) * 20}`);
});

test('Mot mystère du jour : le même mot pour l’école, retour lettre par lettre, solution à la fin', async ({ page }) => {
  await page.goto('/espace/jeux/mot-mystere?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Mot mystère du jour', level: 1 })).toBeVisible();
  await expect(page.getByText('le même mot pour toute l’école', { exact: false })).toBeVisible();
  const word = (await games(page)).words.find((item) => item.key.startsWith('school:'))?.word as string;
  expect(word).toMatch(/^[a-zäöüß]{4,8}$/);
  const reversed = [...word].reverse().join('');
  const wrong = reversed === word ? 'z'.repeat(word.length) : reversed;
  // Clavier de l'ordinateur pour le premier essai (lettres sans accent), clavier à l'écran pour le second.
  await page.keyboard.type(wrong);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: `Essai 1 : ${wrong}` })).toBeVisible();
  const firstRow = page.getByRole('list', { name: `Essai 1 : ${wrong}` }).getByRole('listitem');
  await expect(firstRow).toHaveCount(word.length);
  for (const [position, letter] of [...wrong].entries()) {
    const status = letter === word[position] ? 'bien placée' : word.includes(letter) ? null : 'absente';
    if (status) await expect(firstRow.nth(position)).toHaveAttribute('aria-label', `${letter}, ${status}`);
  }
  // La solution n'est servie qu'à la fin.
  await expect(page.getByText('Le mot du jour :')).toHaveCount(0);
  for (const letter of word) await page.locator('.gm-key', { hasText: new RegExp(`^${letter}$`) }).first().click();
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByRole('heading', { name: 'Trouvé, bravo !' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toContainText('500');
  await expect(page.getByText(`Le mot du jour :`)).toBeVisible();
  await page.goto('/espace/jeux');
  await expect(page.getByText('Trouvé en 2 essais : revenez demain pour un nouveau mot.')).toBeVisible();
});

test('téléphone 390 px et thème sombre : accueil, Paires cachées et mot mystère sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Jeux', level: 1 })).toBeVisible();
  await noOverflow(page);
  await page.goto('/espace/jeux/paires');
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('list', { name: 'Cartes de Paires cachées' }).getByRole('button')).toHaveCount(12);
  await noOverflow(page);
  await page.goto('/espace/jeux/mot-mystere');
  await expect(page.getByRole('group', { name: 'Clavier' })).toBeVisible();
  await noOverflow(page);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  await page.goto('/espace/jeux/classements');
  await expect(page.getByRole('heading', { name: 'Classements', level: 1 })).toBeVisible();
  await noOverflow(page);
});
