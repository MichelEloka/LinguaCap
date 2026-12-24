import { expect as baseExpect, test, type Page } from '@playwright/test';

// Jeux de classement (EVO-158) sur le simulateur (`npm run dev:mock`) : section « Jeux de classement » de l'accueil des
// jeux (jouer seul, en direct, tout le niveau) ; Genre avancé au clavier (règle après chaque réponse, −5 par erreur, temps
// écoulé, corrections) ; Pluriels au toucher (huit cases, bonne case et forme juste) ; Prépositions et cas (« mixte »
// seulement pour une préposition seule, groupe surligné dans la phrase du cours) ; Verbes (trois sortes de questions) ;
// partie rapide en direct ; défi LinguaKlar du jour ; 390 px en thème sombre. Les essais lisent le corrigé dans l'état du
// simulateur, comme un élève qui connaît ses règles, et espacent leurs réponses (moins de 250 ms : partie trop rapide).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const RACE_URL = /\/espace\/jeux\/direct\/[0-9a-f-]{36}$/;

interface SortItem {
  id: string; word: string | null; article: string | null; kind?: string | null; context?: string | null;
  options: { id: string; label: string }[]; correctIds: string[]; sentence: string | null; explanation: string | null; example?: string | null;
}
interface SortRound { id: string; game: string; status: string; items: SortItem[]; learnerId: string; matchId?: string | null }
type Mode = 'right' | 'wrong' | 'timeout';

const flags = (page: Page, values: Record<string, string>) => page.addInitScript((entries) => {
  for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
}, values);
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pause = (page: Page) => page.waitForTimeout(320);

/** Dernière manche ouverte de Nora pour ce jeu (en direct : celle de la course). */
async function openRound(page: Page, game: string, live = false): Promise<SortRound> {
  let found: SortRound | undefined;
  await expect.poll(async () => {
    // L'état des jeux n'existe qu'après la première manche ouverte : vide jusque-là.
    const rounds = await page.evaluate(() => (window as unknown as { linguacapMock?: { state: () => { extensions?: { games?: { rounds?: SortRound[] } } } } })
      .linguacapMock?.state().extensions?.games?.rounds ?? []);
    found = [...rounds].reverse().find((round) => round.game === game && round.status === 'open' && round.learnerId === NORA
      && Boolean(round.matchId) === live);
    return Boolean(found);
  }).toBe(true);
  return found as SortRound;
}
const choiceOf = (item: SortItem, mode: 'right' | 'wrong') =>
  item.options.findIndex((option) => item.correctIds.includes(option.id) === (mode === 'right'));
/** Première ligne de la règle, comme affichée : terminaisons (« -ung », « -(e)n ») avec un trait d'union insécable. */
const firstLine = (item: SortItem) => (item.explanation ?? '').split('\n')[0].trim().replace(/(^|[\s(/«“])-(?=[\p{L}(])/gu, '$1‑');

/** Range un élément (case juste ou fausse, ou temps écoulé) et vérifie la correction ; rend la correction affichée. */
async function sortOne(page: Page, item: SortItem, mode: Mode, { keyboard = false } = {}) {
  const board = page.locator('.gm-sort');
  await expect(board.locator('.gm-sort-word')).toContainText(item.word ?? '');
  await pause(page);
  if (mode === 'timeout') {
    await page.clock.fastForward(16_000);
  } else if (keyboard) {
    await page.keyboard.press(String(choiceOf(item, mode) + 1));
  } else {
    await board.locator('.gm-sort-bin').nth(choiceOf(item, mode)).click();
  }
  const reveal = board.locator('.gm-sort-reveal');
  await expect(reveal).toBeVisible();
  await expect(reveal.locator('.gm-sort-verdict')).toContainText(mode === 'right' ? 'Juste ! +10 points' : mode === 'timeout' ? 'Temps écoulé' : 'Mauvaise réponse');
  if (item.sentence) await expect(reveal.locator('.gm-sort-solution')).toHaveText(item.sentence);
  if (firstLine(item)) await expect(reveal.locator('.gm-sort-rule')).toContainText(firstLine(item));
  if (item.example) await expect(reveal.locator('.gm-sort-example')).toContainText(item.example);
  return reveal;
}
async function next(page: Page, { keyboard = false } = {}) {
  const button = page.locator('.gm-sort-reveal').getByRole('button', { name: /Élément suivant|Voir mon score/ });
  await expect(button).toBeFocused();
  if (keyboard) await page.keyboard.press('Enter');
  else await button.click();
}
/** Range tous les éléments restants dans la bonne case, à partir de `from`. */
async function sortRest(page: Page, round: SortRound, from: number) {
  for (const item of round.items.slice(from)) {
    await sortOne(page, item, 'right');
    await next(page);
  }
}

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test('accueil : section « Jeux de classement », chaque jeu seul, en direct et sur tout le niveau', async ({ page }) => {
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  const section = page.getByRole('region', { name: 'Jeux de classement' });
  await expect(section.getByText('Rangez chaque mot de vos cours dans la bonne case', { exact: false })).toBeVisible();
  const games = { 'Genre avancé': ['genre-avance', 'genders'], Pluriels: ['pluriels', 'plurals'],
    'Prépositions et cas': ['prepositions-et-cas', 'cases'], Verbes: ['verbes', 'verbs'] } as const;
  for (const [name, [slug, id]] of Object.entries(games)) {
    await expect(section.getByRole('heading', { level: 3, name, exact: true })).toBeVisible();
    await expect(section.getByRole('link', { name: `Jouer : ${name}` })).toHaveAttribute('href', `/espace/jeux/${slug}`);
    await expect(section.getByRole('link', { name: `En direct : ${name}` })).toHaveAttribute('href', `/espace/jeux/partie-rapide?jeu=${id}`);
    await expect(page.getByRole('link', { name: `Tout le niveau : ${name}` })).toHaveAttribute('href', `/espace/jeux/niveau/${slug}`);
  }
  // Tout le niveau : douze éléments tirés de tous les cours publiés du niveau.
  await page.getByRole('link', { name: 'Tout le niveau : Verbes' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/niveau\/verbes$/);
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.locator('.gm-sort-count')).toContainText('Élément 1 sur 12');
  const round = await openRound(page, 'verbs');
  await sortOne(page, round.items[0], 'right');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('Genre avancé au clavier : règle après chaque réponse, −5 par erreur, temps écoulé, corrections de fin', async ({ page }) => {
  await page.goto('/espace/jeux/genre-avance?as=eleve-parcours&reset=1');
  await expect(page.getByText('donnez leur article en 12 secondes', { exact: false })).toBeVisible();
  await expect(page.getByText('Clavier : 1 pour der, 2 pour die, 3 pour das ; Entrée pour le nom suivant.')).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'genders');
  const n = round.items.length;
  const board = page.locator('.gm-sort');
  await expect(board.locator('.gm-sort-prompt')).toHaveText('Quel article ?');
  await expect(board.getByRole('group', { name: 'Quel article ?' }).locator('.gm-sort-bin-label')).toHaveText(['der', 'die', 'das']);
  // Le nom seul : son article est la réponse.
  await expect(board.locator('.gm-sort-word')).toHaveText(round.items[0].word ?? '');

  // 1. Mauvaise case au clavier : la bonne est marquée, la forme juste et la règle s'affichent ; −5 points.
  const wrong = await sortOne(page, round.items[0], 'wrong', { keyboard: true });
  await expect(wrong.locator('.gm-sort-verdict')).toContainText('· −5 points');
  await expect(wrong.getByText('Bonne case :')).toHaveCount(0);
  const right = round.items[0].options.find((option) => round.items[0].correctIds.includes(option.id));
  await expect(board.getByRole('button', { name: `${right?.label}, bonne case` })).toBeVisible();
  await expect(board.locator('.gm-sort-bin.is-wrong')).toHaveCount(1);
  await next(page, { keyboard: true });

  // 2. Bonne case : +10 (le compteur ne descend jamais sous 0).
  await expect(board.locator('.gm-sort-count')).toContainText(`Élément 2 sur ${n} · 0 point`);
  await sortOne(page, round.items[1], 'right');
  await expect(board.locator('.gm-sort-count')).toContainText(`Élément 2 sur ${n} · 5 points`);
  await next(page);

  // 3. Temps écoulé (12 s) : compté comme une erreur.
  await expect(board.locator('.gm-sort-count')).toContainText(`Élément 3 sur ${n}`);
  const late = await sortOne(page, round.items[2], 'timeout');
  await expect(late.locator('.gm-sort-verdict')).toContainText('· −5 points');
  await next(page);
  await sortRest(page, round, 3);

  // Fin : score du simulateur (comme le service), les deux noms manqués avec leur article.
  await expect(page.getByRole('heading', { name: 'Genre avancé : partie terminée' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toHaveText(`${Math.max(0, 10 * (n - 2) - 10)} / ${10 * n} points`);
  const corrections = page.getByRole('list', { name: 'Corrections' }).getByRole('listitem');
  await expect(corrections).toHaveCount(2);
  await expect(corrections.first()).toContainText(round.items[0].sentence ?? '');
  await expect(corrections.nth(1)).toContainText(round.items[2].sentence ?? '');
});

test('Pluriels au toucher : huit cases, la bonne case et le pluriel juste, corrections « case · forme »', async ({ page }) => {
  await page.goto('/espace/jeux/pluriels?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'plurals');
  const board = page.locator('.gm-sort');
  const first = round.items[0];
  await expect(board.locator('.gm-sort-word')).toHaveText(`${first.article} ${first.word}`);
  await expect(board.locator('.gm-sort-bin')).toHaveCount(8);
  await expect(board.locator('.gm-sort-bin').first()).toContainText('sans inflexion');
  const reveal = await sortOne(page, first, 'wrong');
  const label = first.options.find((option) => first.correctIds.includes(option.id))?.label ?? '';
  await expect(reveal.getByText('Bonne case :')).toContainText(label);
  await expect(reveal.locator('.gm-sort-verdict')).not.toContainText('points');
  await next(page);
  await sortRest(page, round, 1);
  await expect(page.getByRole('heading', { name: 'Pluriels : partie terminée' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toHaveText(`${10 * (round.items.length - 1)} / ${10 * round.items.length} points`);
  const corrections = page.getByRole('list', { name: 'Corrections' }).getByRole('listitem');
  await expect(corrections).toHaveCount(1);
  await expect(corrections.first()).toContainText(`${first.article} ${first.word}`);
  await expect(corrections.first()).toContainText(`${label} · ${first.sentence}`);
});

test('Prépositions et cas : « mixte » pour une préposition seule, groupe surligné dans la phrase du cours', async ({ page }) => {
  await page.goto('/espace/jeux/prepositions-et-cas?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'cases');
  const board = page.locator('.gm-sort');
  const prompts: Record<string, string> = { preposition: 'Quel cas après cette préposition ?', rection: 'Quel cas après la préposition ?',
    object: 'Quel cas pour son complément ?', place: 'Avec une préposition mixte, quel cas ?', group: 'Dans cette phrase du cours, quel cas ?' };
  const kinds = new Set<string>();
  for (const item of round.items) {
    const kind = item.kind ?? '';
    kinds.add(kind);
    await expect(board.locator('.gm-sort-prompt')).toHaveText(prompts[kind]);
    await expect(board.locator('.gm-sort-bin')).toHaveCount(kind === 'preposition' ? 4 : 3);
    await expect(board.getByRole('button', { name: /Mixte : acc\. ou dat\./ })).toHaveCount(kind === 'preposition' ? 1 : 0);
    // Le groupe surligné tel qu'écrit dans la phrase (majuscule possible en tête de phrase).
    if (kind === 'group') {
      const group = (item.word ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await expect(board.locator('.gm-sort-context mark')).toHaveText(new RegExp(`^${group}$`, 'i'));
    }
    await sortOne(page, item, 'right');
    await next(page);
  }
  expect(kinds.size).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('heading', { name: 'Prépositions et cas : partie terminée' })).toBeVisible();
  await expect(page.getByText('Nouveau record !')).toBeVisible();
});

test('Verbes : la question et les cases suivent le type de verbe (séparable, haben ou sein, fort, faible ou mixte)', async ({ page }) => {
  await page.goto('/espace/jeux/verbes?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'verbs');
  const board = page.locator('.gm-sort');
  // Au niveau A1 du simulateur (Nora), tous les verbes se rangent « séparable ou non » ; haben ou sein et fort, faible ou
  // mixte viennent aux niveaux suivants. Chaque type garde sa question et ses cases.
  const prompts: Record<string, [string, number]> = { separable: ['Séparable ou inséparable ?', 2],
    auxiliary: ['Parfait avec haben ou avec sein ?', 2], strength: ['Fort, faible ou mixte ?', 3] };
  for (const [index, item] of round.items.entries()) {
    const [prompt, bins] = prompts[item.kind ?? ''];
    await expect(board.locator('.gm-sort-prompt')).toHaveText(prompt);
    await expect(board.locator('.gm-sort-bin')).toHaveCount(bins);
    await sortOne(page, item, index === 0 ? 'wrong' : 'right');
    await next(page);
  }
  expect(new Set(round.items.map((item) => item.correctIds[0])).size).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('heading', { name: 'Verbes : partie terminée' })).toBeVisible();
  const first = round.items[0];
  const label = first.options.find((option) => first.correctIds.includes(option.id))?.label ?? '';
  await expect(page.getByRole('list', { name: 'Corrections' })).toContainText(`${label} · ${first.sentence}`);
});

test('partie rapide de Pluriels en direct : même plateau, règle après chaque réponse, classement en direct', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10' });
  await page.goto('/espace/jeux/partie-rapide?jeu=plurals&as=eleve-parcours&reset=1');
  await expect(page.getByRole('combobox', { name: 'Jeu' })).toHaveValue('plurals');
  await expect(page.getByText('Pluriels contre un à trois élèves de votre niveau', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  const side = page.getByRole('complementary', { name: 'Course en direct' });
  await expect(side.getByRole('list', { name: 'Classement en direct' })).toContainText('Nora L. (vous)');
  await expect(page.locator('.gm-sort')).toBeVisible({ timeout: 20_000 });
  const round = await openRound(page, 'plurals', true);
  await sortRest(page, round, 0);
  await expect(side.getByRole('heading', { name: 'Classement final' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Rejouer' })).toHaveAttribute('href', '/espace/jeux/partie-rapide?jeu=plurals&lancer=1');
  await expect(page.getByRole('link', { name: 'Jouer seul' })).toHaveAttribute('href', '/espace/jeux/pluriels');
});

test('défi LinguaKlar du jour en Prépositions et cas : une seule partie, place au classement du niveau', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2027-01-13T10:00:00Z'));
  await flags(page, { 'linguacap-mock-daily-game': 'cases' });
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  const card = page.getByRole('article', { name: 'Défi LinguaKlar du jour' });
  await expect(card).toContainText('Prépositions et cas');
  await card.getByRole('link', { name: 'Relever le défi' }).click();
  const daily = page.locator('.dc-card').filter({ hasText: 'Défi LinguaKlar du jour' });
  await daily.getByRole('button', { name: 'Jouer : Défi LinguaKlar du jour' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Prépositions et cas' })).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByText('Défi LinguaKlar du jour · niveau A1')).toBeVisible();
  const round = await openRound(page, 'cases');
  await sortRest(page, round, 0);
  await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
  await expect(page.getByText(/sur \d+ au niveau A1$/)).toBeVisible();
});

test('390 px en thème sombre : cases larges sur deux colonnes, sans défilement horizontal', async ({ page }) => {
  await flags(page, { 'linguacap.theme': 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/jeux/pluriels?as=eleve-parcours&reset=1');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'plurals');
  const bins = page.locator('.gm-sort-bin');
  await expect(bins).toHaveCount(8);
  const boxes = await bins.evaluateAll((items) => items.map((item) => item.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x, y, width, height })));
  expect(boxes[0].y).toBe(boxes[1].y);
  expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
  expect(Math.min(...boxes.map((box) => box.height))).toBeGreaterThanOrEqual(54);
  expect(Math.min(...boxes.map((box) => box.width))).toBeGreaterThanOrEqual(140);
  await expect(page.locator('.gm-sort-bin kbd').first()).toBeHidden();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await sortOne(page, round.items[0], 'wrong');
  const board = await page.locator('.gm-sort').boundingBox();
  const button = await page.locator('.gm-sort-reveal .btn-primary').boundingBox();
  expect(board && button && button.width >= board.width * 0.8).toBe(true);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
