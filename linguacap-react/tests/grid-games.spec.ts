import { expect as baseExpect, test, type Page } from '@playwright/test';

// Jeux de grille (EVO-159) sur le simulateur (`npm run dev:mock`) : section « Jeux de grille » de l'accueil des jeux (jouer
// seul, en direct, tout le niveau) ; Stadt, Land, Fluss (une lettre, un nom par colonne, article et umlauts tolérés, autre
// lettre signalée, touches ä ö ü ß, réponses possibles à la fin) ; Conjugaison au clavier (Entrée pour la case suivante,
// correction case par case, règle, tableau suivant) ; Déclinaison (cases données, corrections de fin) ; Stadt, Land, Fluss
// en direct (barème classique, scores cachés pendant la course, mots de la partie) ; défi LinguaKlar du jour en
// Conjugaison ; 390 px en thème sombre (tableau en cartes, grands champs). Les essais lisent le corrigé dans l'état du
// simulateur, comme un élève qui connaît ses formes, et espacent leurs réponses (moins de 250 ms : partie trop rapide).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const RACE_URL = /\/espace\/jeux\/direct\/[0-9a-f-]{36}$/;

interface GridWord { word: string; article: string; plural: string | null }
interface GridCellRec { id: string; before: string | null; answer: string; note: string | null; given: boolean }
interface GridItem {
  id: string; word: string; translation: string | null; kind: string | null; context: string | null; explanation?: string | null;
  grid: { words?: GridWord[]; columns?: { label: string }[]; rows?: { label: string; cells: GridCellRec[] }[] };
}
interface GridRound { id: string; game: string; status: string; items: GridItem[]; learnerId: string; matchId?: string | null }

const flags = (page: Page, values: Record<string, string>) => page.addInitScript((entries) => {
  for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
}, values);
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pause = (page: Page) => page.waitForTimeout(320);
/** « 1 case juste sur 3 », « 4 cases justes sur 6 » (comme le plateau). */
const justes = (right: number, total: number) => `${right} case${right > 1 ? 's justes' : ' juste'} sur ${total}`;

/** Dernière manche ouverte de Nora pour ce jeu (en direct : celle de la course). */
async function openRound(page: Page, game: string, live = false): Promise<GridRound> {
  let found: GridRound | undefined;
  await expect.poll(async () => {
    const rounds = await page.evaluate(() => (window as unknown as { linguacapMock?: { state: () => { extensions?: { games?: { rounds?: GridRound[] } } } } })
      .linguacapMock?.state().extensions?.games?.rounds ?? []);
    found = [...rounds].reverse().find((round) => round.game === game && round.status === 'open' && round.learnerId === NORA
      && Boolean(round.matchId) === live);
    return Boolean(found);
  }).toBe(true);
  return found as GridRound;
}
/** Cases à écrire d'un tableau (les cases données ne se corrigent pas). */
const inputsOf = (item: GridItem) => (item.grid.rows ?? []).flatMap((row) => row.cells).filter((cell) => !cell.given);
const cellField = (page: Page, item: GridItem, cell: GridCellRec) => page.locator(`#gm-cell-${item.id}-${cell.id}`);
/** Remplit un tableau (cases fausses : la forme juste suivie d'un « x »), vérifie et rend le bandeau de correction. */
async function fillTable(page: Page, item: GridItem, wrong: number[] = []) {
  await expect(page.locator('.gm-table-title')).toContainText(item.word);
  for (const [at, cell] of inputsOf(item).entries()) await cellField(page, item, cell).fill(wrong.includes(at) ? `${cell.answer}x` : cell.answer);
  await pause(page);
  await page.locator('.gm-table .gm-grid-foot').getByRole('button', { name: 'Vérifier' }).click();
  const reveal = page.locator('.gm-table-reveal');
  await expect(reveal).toBeVisible();
  return reveal;
}
async function nextTable(page: Page) {
  const button = page.locator('.gm-table-reveal').getByRole('button', { name: /Tableau suivant|Voir mon score/ });
  await expect(button).toBeFocused();
  await button.click();
}

test.beforeEach(async ({ page }) => {
  await page.clock.install();
});

test('accueil : section « Jeux de grille », chaque jeu seul, en direct et sur tout le niveau', async ({ page }) => {
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  const section = page.getByRole('region', { name: 'Jeux de grille' });
  await expect(section.getByText('Écrivez vous-même les mots et les formes', { exact: false })).toBeVisible();
  const games = { 'Stadt, Land, Fluss': ['stadt-land-fluss', 'categories'], Conjugaison: ['conjugaison', 'conjugation'],
    Déclinaison: ['declinaison', 'declension'] } as const;
  for (const [name, [slug, id]] of Object.entries(games)) {
    await expect(section.getByRole('heading', { level: 3, name, exact: true })).toBeVisible();
    await expect(section.getByRole('link', { name: `Jouer : ${name}` })).toHaveAttribute('href', `/espace/jeux/${slug}`);
    await expect(section.getByRole('link', { name: `En direct : ${name}` })).toHaveAttribute('href', `/espace/jeux/partie-rapide?jeu=${id}`);
    await expect(page.getByRole('link', { name: `Tout le niveau : ${name}` })).toHaveAttribute('href', `/espace/jeux/niveau/${slug}`);
  }
  // Tout le niveau : trois tableaux tirés de tous les cours publiés du niveau.
  await page.getByRole('link', { name: 'Tout le niveau : Déclinaison' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/niveau\/declinaison$/);
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.locator('.gm-table .gm-sort-count')).toContainText('Tableau 1 sur 3');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('Stadt, Land, Fluss seul : une lettre, un nom par colonne, autre lettre signalée, réponses possibles à la fin', async ({ page }) => {
  await page.goto('/espace/jeux/stadt-land-fluss?as=eleve-parcours&reset=1');
  await expect(page.getByText('Une lettre tirée au sort et cinq thèmes de vos cours', { exact: false })).toBeVisible();
  await expect(page.getByText('Clavier : Entrée pour la colonne suivante.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'categories');
  const n = round.items.length;
  const letter = round.items[0].context ?? '';
  const board = page.locator('.gm-slf');
  await expect(board.getByRole('img', { name: `Lettre ${letter}` })).toBeVisible();
  await expect(board.locator('.gm-slf-title')).toHaveText(`Un nom allemand par colonne, commençant par ${letter}.`);
  const fields = board.locator('input.gm-grid-input');
  await expect(fields).toHaveCount(n);
  await expect(board.locator('.gm-slf-theme')).toHaveText(round.items.map((item) => item.word));
  // Champs sans majuscule, correction ni vérification automatiques ; le premier a le focus.
  await expect(fields.first()).toBeFocused();
  await expect(fields.first()).toHaveAttribute('autocapitalize', 'off');
  await expect(fields.first()).toHaveAttribute('autocorrect', 'off');
  await expect(fields.first()).toHaveAttribute('spellcheck', 'false');

  // 1. Un nom sans article ni majuscule, ä écrit ae : Entrée pour la colonne suivante.
  const [first, second, third] = round.items;
  const word1 = first.grid.words?.[0] as GridWord;
  const typed1 = word1.word.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  await page.waitForTimeout(600);
  await page.keyboard.type(typed1);
  await page.keyboard.press('Enter');
  await expect(fields.nth(1)).toBeFocused();
  await expect(board.locator('.gm-sort-count')).toHaveText(`1 colonne remplie sur ${n}`);

  // 2. Autre lettre : signalée tout de suite ; remplacée par le nom avec un article faux (le mot compte, l'article est signalé).
  await page.keyboard.type('Xylophon');
  await expect(board.getByText(`Le mot doit commencer par la lettre ${letter}.`)).toBeVisible();
  await expect(fields.nth(1)).toHaveAttribute('aria-invalid', 'true');
  const word2 = second.grid.words?.[0] as GridWord;
  const article2 = word2.article === 'der' ? 'das' : 'der';
  await pause(page);
  await fields.nth(1).fill(`${article2} ${word2.word}`);
  await expect(board.getByText(`Le mot doit commencer par la lettre ${letter}.`)).toHaveCount(0);

  // 3. Touches ä ö ü ß : la lettre s'écrit dans le champ en cours, qui garde le focus.
  await fields.nth(2).focus();
  await board.getByRole('button', { name: 'Insérer ü', exact: true }).click();
  await expect(fields.nth(2)).toHaveValue('ü');
  await fields.nth(2).fill('');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Fin : deux mots acceptés, la remarque sur l'article, les réponses possibles de chaque colonne.
  await board.getByRole('button', { name: 'J’ai fini' }).click();
  await expect(page.getByRole('heading', { name: 'Stadt, Land, Fluss : partie terminée' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toHaveText(`20 / ${10 * n} points`);
  const fix = page.getByRole('region', { name: `Les réponses avec la lettre ${letter}` });
  const columns = fix.locator('.gm-slf-fix > li');
  await expect(columns).toHaveCount(n);
  await expect(columns.nth(0)).toHaveClass(/is-right/);
  await expect(columns.nth(0).locator('.gm-slf-fix-points')).toHaveText('+10');
  await expect(columns.nth(0).locator('.gm-slf-answers .is-mine')).toHaveText(new RegExp(`^${word1.article} ${word1.word}`));
  await expect(columns.nth(1)).toHaveClass(/is-right/);
  await expect(columns.nth(1).locator('.gm-slf-fix-note')).toContainText(`${word2.article} ${word2.word}`);
  await expect(columns.nth(2)).toHaveClass(/is-empty/);
  await expect(columns.nth(2)).toContainText('Pas de mot');
  await expect(columns.nth(2).locator('.gm-slf-answers li')).toHaveCount(third.grid.words?.length ?? 0);
  await expect(fix.getByText(/^Réponses? possibles?$/)).toHaveCount(n);
});

test('Conjugaison au clavier : case suivante avec Entrée, correction case par case, règle, tableau suivant', async ({ page }) => {
  await page.goto('/espace/jeux/conjugaison?as=eleve-parcours&reset=1');
  await expect(page.getByText('Quatre tableaux à compléter avec les verbes de vos cours', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'conjugation');
  const tables = round.items;
  const board = page.locator('.gm-table');
  const table = tables[0];
  const cells = inputsOf(table);
  await expect(board.locator('.gm-table-kind')).toHaveText('Présent');
  await expect(board.locator('.gm-table-title')).toContainText(table.word);
  await expect(board.locator('.gm-table-task')).toHaveText('Conjuguez le verbe au présent, à chaque personne.');
  await expect(board.locator('.gm-table-grid tbody th[scope="row"]')).toHaveCount(table.grid.rows?.length ?? 0);
  await expect(board.getByRole('button', { name: 'Vérifier' })).toBeDisabled();

  // 1. Au clavier : chaque forme puis Entrée ; la première case fausse, la deuxième laissée vide.
  await expect(cellField(page, table, cells[0])).toBeFocused();
  await page.waitForTimeout(600);
  for (const [at, cell] of cells.entries()) {
    if (at !== 1) await page.keyboard.type(at === 0 ? `${cell.answer}x` : cell.answer);
    await page.keyboard.press(at === cells.length - 1 ? 'Tab' : 'Enter');
    if (at < cells.length - 1) await expect(cellField(page, table, cells[at + 1])).toBeFocused();
  }
  await expect(board.locator('.gm-table-progress')).toHaveText(`${cells.length - 1} case${cells.length - 1 > 1 ? 's remplies' : ' remplie'} sur ${cells.length}`);
  // Entrée sur la dernière case : la première case vide reprend le focus.
  await cellField(page, table, cells[cells.length - 1]).focus();
  await page.keyboard.press('Enter');
  await expect(cellField(page, table, cells[1])).toBeFocused();
  await pause(page);
  await board.getByRole('button', { name: 'Vérifier' }).click();

  // 2. Correction : chaque case marquée, la forme juste sous les fausses, les remarques et la règle du tableau.
  const reveal = board.locator('.gm-table-reveal');
  await expect(reveal.locator('.gm-sort-verdict')).toContainText(justes(cells.length - 2, cells.length));
  await expect(reveal.locator('.gm-table-gain')).toHaveText(`+${10 * (cells.length - 2)} points`);
  await expect(board.locator('.gm-table-cell.is-wrong')).toHaveCount(2);
  await expect(board.locator('.gm-table-cell.is-right')).toHaveCount(cells.length - 2);
  await expect(board.locator('.gm-table-cell.is-wrong .gm-table-expected')).toHaveText([cells[0].answer, cells[1].answer].map((form) => `Forme juste : ${form}`));
  await expect(cellField(page, table, cells[0])).toHaveAttribute('readonly', '');
  await expect(reveal.getByRole('list', { name: 'Remarques' }).getByRole('listitem')).not.toHaveCount(0);
  await expect(reveal.locator('.gm-table-rule-title')).toHaveText('La règle');
  await expect(board.locator('.gm-sort-count')).toContainText(`Tableau 1 sur ${tables.length} · ${10 * (cells.length - 2)} points`);
  await nextTable(page);

  // 3. Les autres tableaux justes ; fin : score et corrections de fin.
  for (const item of tables.slice(1)) {
    const done = await fillTable(page, item);
    await expect(done.locator('.gm-sort-verdict')).toContainText('Tableau sans faute !');
    await nextTable(page);
  }
  const total = tables.reduce((sum, item) => sum + inputsOf(item).length, 0);
  await expect(page.getByRole('heading', { name: 'Conjugaison : partie terminée' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toHaveText(`${10 * (total - 2)} / ${10 * total} points`);
  const fix = page.getByRole('region', { name: 'Vos tableaux' });
  await expect(fix.locator('.gm-table-fix > li')).toHaveCount(tables.length);
  await expect(fix.locator('.gm-table-fix > li').first()).toContainText(justes(cells.length - 2, cells.length));
  await expect(fix.locator('.gm-table-fix > li').first().locator('.gm-table-fix-cells > li')).toHaveCount(2);
  await expect(fix.locator('.gm-table-fix > li').first()).toContainText('vide');
  await expect(fix.getByText('Sans faute.')).toHaveCount(tables.length - 1);
});

test('Déclinaison : cases données, tableau juste, corrections de fin', async ({ page }) => {
  await page.goto('/espace/jeux/declinaison?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'declension');
  const kinds = { case: 'Cas', determiner: 'Déterminant', pronoun: 'Pronoms personnels', adjective: 'Adjectif' } as Record<string, string>;
  for (const [index, item] of round.items.entries()) {
    await expect(page.locator('.gm-table-kind')).toHaveText(kinds[item.kind ?? '']);
    const given = (item.grid.rows ?? []).flatMap((row) => row.cells).filter((cell) => cell.given);
    await expect(page.locator('.gm-table-given')).toHaveCount(given.length);
    await expect(page.locator('.gm-table input.gm-grid-input')).toHaveCount(inputsOf(item).length);
    const reveal = await fillTable(page, item, index === 0 ? [0] : []);
    await expect(reveal.locator('.gm-sort-verdict')).toContainText(index === 0 ? justes(inputsOf(item).length - 1, inputsOf(item).length) : 'Tableau sans faute !');
    await nextTable(page);
  }
  const total = round.items.reduce((sum, item) => sum + inputsOf(item).length, 0);
  await expect(page.getByRole('heading', { name: 'Déclinaison : partie terminée' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toHaveText(`${10 * (total - 1)} / ${10 * total} points`);
  const firstFix = page.getByRole('region', { name: 'Vos tableaux' }).locator('.gm-table-fix > li').first();
  await expect(firstFix.locator('.gm-table-fix-cells > li')).toHaveCount(1);
  await expect(firstFix.locator('.gm-table-fix-cells s')).toContainText(`${inputsOf(round.items[0])[0].answer}x`);
});

test('Stadt, Land, Fluss en direct : barème classique annoncé, scores cachés pendant la course, mots de la partie', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10' });
  await page.goto('/espace/jeux/partie-rapide?jeu=categories&as=eleve-parcours&reset=1');
  await expect(page.getByRole('combobox', { name: 'Jeu' })).toHaveValue('categories');
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  const side = page.getByRole('complementary', { name: 'Course en direct' });
  await expect(side.getByRole('list', { name: 'Classement en direct' })).toContainText('Nora L. (vous)');
  const board = page.locator('.gm-slf');
  await expect(board).toBeVisible({ timeout: 20_000 });
  await expect(board).toContainText('20 points si vous êtes seul à trouver un mot dans la colonne');
  const round = await openRound(page, 'categories', true);
  const fields = board.locator('input.gm-grid-input');
  await page.waitForTimeout(600);
  for (const [at, item] of round.items.slice(0, 2).entries()) {
    const word = item.grid.words?.[0] as GridWord;
    await fields.nth(at).fill(`${word.article} ${word.word}`);
    await pause(page);
  }
  // Pendant la course, aucun point affiché : seulement les colonnes remplies.
  await expect(side.getByRole('list', { name: 'Classement en direct' })).toContainText('—');
  await board.getByRole('button', { name: 'J’ai fini' }).click();
  await expect(side.getByRole('heading', { name: 'Classement final' })).toBeVisible({ timeout: 60_000 });
  const words = page.getByRole('region', { name: 'Les mots de la partie' });
  await expect(words).toBeVisible();
  await expect(words.locator('.gm-slf-live-columns > li')).toHaveCount(round.items.length);
  await expect(words.locator('.is-me').first()).toContainText('Nora L. (vous)');
  await expect(words.locator('.is-me').first().locator('.gm-slf-live-word')).toHaveText(
    `${round.items[0].grid.words?.[0].article} ${round.items[0].grid.words?.[0].word}`);
  await expect(page.getByRole('link', { name: 'Jouer seul' })).toHaveAttribute('href', '/espace/jeux/stadt-land-fluss');
});

test('défi LinguaKlar du jour en Conjugaison : une seule partie, place au classement du niveau', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2027-01-13T10:00:00Z'));
  await flags(page, { 'linguacap-mock-daily-game': 'conjugation' });
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  const card = page.getByRole('article', { name: 'Défi LinguaKlar du jour' });
  await expect(card).toContainText('Conjugaison');
  await card.getByRole('link', { name: 'Relever le défi' }).click();
  const daily = page.locator('.dc-card').filter({ hasText: 'Défi LinguaKlar du jour' });
  await daily.getByRole('button', { name: 'Jouer : Défi LinguaKlar du jour' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Conjugaison' })).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByText('Défi LinguaKlar du jour · niveau A1')).toBeVisible();
  const round = await openRound(page, 'conjugation');
  for (const item of round.items) {
    await fillTable(page, item);
    await nextTable(page);
  }
  await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
  await expect(page.getByText(/sur \d+ au niveau A1$/)).toBeVisible();
});

test('390 px en thème sombre : tableau en cartes, grands champs, touches sur une ligne, sans défilement horizontal', async ({ page }) => {
  await flags(page, { 'linguacap.theme': 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/jeux/conjugaison?as=eleve-parcours&reset=1');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'conjugation');
  const table = round.items[0];
  const cells = inputsOf(table);
  await expect(cellField(page, table, cells[0])).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // Champs d'au moins 44 px de haut et 16 px de texte (pas de zoom automatique sur téléphone).
  const field = await cellField(page, table, cells[0]).evaluate((node) => ({ height: node.getBoundingClientRect().height,
    font: Number.parseFloat(getComputedStyle(node).fontSize) }));
  expect(field.height).toBeGreaterThanOrEqual(44);
  expect(field.font).toBeGreaterThanOrEqual(16);
  // Les sept touches ä ö ü ß Ä Ö Ü sur une seule ligne.
  const keys = await page.locator('.gm-grid-keys button').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().y));
  expect(keys.length).toBeGreaterThanOrEqual(4);
  expect(new Set(keys.map((y) => Math.round(y))).size).toBe(1);
  await fillTable(page, table, [0]);
  await expect(page.locator('.gm-table-cell.is-wrong .gm-table-expected')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  const board = await page.locator('.gm-table').boundingBox();
  const button = await page.locator('.gm-table-reveal .btn-primary').boundingBox();
  expect(board && button && button.width >= board.width * 0.8).toBe(true);

  // Stadt, Land, Fluss au téléphone : un champ par ligne, pleine largeur.
  await page.goto('/espace/jeux/stadt-land-fluss?as=eleve-parcours');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const fields = page.locator('.gm-slf input.gm-grid-input');
  await expect(fields.first()).toBeVisible();
  const boxes = await fields.evaluateAll((items) => items.map((item) => item.getBoundingClientRect()).map(({ y, width }) => ({ y, width })));
  expect(boxes[1].y).toBeGreaterThan(boxes[0].y);
  expect(Math.min(...boxes.map((box) => box.width))).toBeGreaterThanOrEqual(280);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
