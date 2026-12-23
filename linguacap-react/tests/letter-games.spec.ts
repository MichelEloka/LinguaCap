import { expect as baseExpect, test, type Page } from '@playwright/test';

// Jeux de lettres et lexique LinguaKlar (EVO-160) sur le simulateur (`npm run dev:mock`) : section « Jeux de lettres » de
// l'accueil des jeux (jouer seul, en direct, tout le niveau) ; Moisson de mots (tuiles et clavier, champ sans majuscule ni
// correction automatiques, mot trouvé, déjà trouvé, mot inconnu, fin avec tous les mots possibles, « Ce mot existe ? ») ;
// Mot-fleuve (le plus long mot, 30 points de bonus) ; Lettres mêlées (deux essais, je passe) ; administration « Lexique
// des jeux » (recherche, masquer et rétablir, ajout, file des signalements : accepter, refuser avec motif, « À traiter ») ;
// sans le droit « Quiz LinguaKlar », ni lien ni page ; 390 px en thème sombre. Les essais lisent les mots acceptés dans
// l'état du simulateur, comme un élève qui les connaît, et espacent leurs réponses (moins de 250 ms : partie trop rapide).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const FIRST_LOAD = { timeout: 30_000 };

interface LetterWord { text: string; letters: string }
interface LetterItem { id: string; context: string | null; sentence?: string; letterWords?: LetterWord[] }
interface LetterRound { id: string; game: string; status: string; items: LetterItem[]; learnerId: string; matchId?: string | null }

const flags = (page: Page, values: Record<string, string>) => page.addInitScript((entries) => {
  for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
}, values);
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pause = (page: Page) => page.waitForTimeout(320);
const harvestPoints = (letters: number) => (letters >= 9 ? 100 : [0, 0, 0, 10, 20, 30, 40, 60, 80][letters]);
const capitalized = (word: string) => word.charAt(0).toLocaleUpperCase('de') + word.slice(1);

/** Dernière manche ouverte de Nora pour ce jeu. */
async function openRound(page: Page, game: string): Promise<LetterRound> {
  let found: LetterRound | undefined;
  await expect.poll(async () => {
    const rounds = await page.evaluate(() => (window as unknown as { linguacapMock?: { state: () => { extensions?: { games?: { rounds?: LetterRound[] } } } } })
      .linguacapMock?.state().extensions?.games?.rounds ?? []);
    found = [...rounds].reverse().find((round) => round.game === game && round.status === 'open' && round.learnerId === NORA && !round.matchId);
    return Boolean(found);
  }).toBe(true);
  return found as LetterRound;
}
/** Mot de quatre lettres pris dans le tirage (a à z), qui n'est pas un mot accepté. */
function invented(item: LetterItem) {
  const letters = Array.from(item.context ?? '');
  const known = new Set((item.letterWords ?? []).map((word) => word.letters));
  for (let start = 0; start < letters.length; start++) {
    const word = [0, 1, 2, 3].map((index) => letters[(start + index * 2) % letters.length]).join('');
    if (/^[a-z]{4}$/.test(word) && !/(ae|oe|ue|ss)/.test(word) && !known.has(word)) return word;
  }
  throw new Error(`Aucun mot inventé avec ${item.context}`);
}
const field = (page: Page, name = 'Votre mot') => page.getByRole('textbox', { name, exact: true });

test('accueil : section « Jeux de lettres », chaque jeu seul, en direct et sur tout le niveau', async ({ page }) => {
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  const section = page.getByRole('region', { name: 'Jeux de lettres' });
  await expect(section.getByText('Des lettres tirées des mots de vos cours', { exact: false })).toBeVisible(FIRST_LOAD);
  const games = { 'Moisson de mots': ['moisson-de-mots', 'letters'], 'Mot-fleuve': ['mot-fleuve', 'longest'],
    'Lettres mêlées': ['lettres-melees', 'anagrams'] } as const;
  for (const [name, [slug, id]] of Object.entries(games)) {
    await expect(section.getByRole('heading', { level: 3, name, exact: true })).toBeVisible();
    await expect(section.getByRole('link', { name: `Jouer : ${name}` })).toHaveAttribute('href', `/espace/jeux/${slug}`);
    await expect(section.getByRole('link', { name: `En direct : ${name}` })).toHaveAttribute('href', `/espace/jeux/partie-rapide?jeu=${id}`);
    await expect(page.getByRole('link', { name: `Tout le niveau : ${name}` })).toHaveAttribute('href', `/espace/jeux/niveau/${slug}`);
  }
  // Tout le niveau : des mots tirés de tous les cours publiés du niveau.
  await page.getByRole('link', { name: 'Tout le niveau : Lettres mêlées' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/niveau\/lettres-melees$/);
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.locator('.gm-letters .gm-sort-count')).toContainText(/^Mot 1 sur \d+/);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('Moisson de mots : tuiles et clavier, mot trouvé, déjà trouvé, mot inconnu, fin et « Ce mot existe ? »', async ({ page }) => {
  await page.goto('/espace/jeux/moisson-de-mots?as=eleve-parcours&reset=1');
  await expect(page.getByText('Neuf lettres tirées d’un mot de vos cours', { exact: false })).toBeVisible(FIRST_LOAD);
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page, 'letters');
  const item = round.items[0];
  const words = item.letterWords ?? [];
  const tiles = page.getByRole('group', { name: 'Lettres du tirage' }).getByRole('button');
  await expect(tiles).toHaveCount(9);
  await expect(page.locator('.gm-letters .gm-sort-count')).toContainText(`0 mot trouvé sur ${words.length}`);
  const input = field(page);
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('autocapitalize', 'off');
  await expect(input).toHaveAttribute('autocorrect', 'off');
  await expect(input).toHaveAttribute('spellcheck', 'false');

  // 1. Le plus long mot : sa première lettre à la tuile (prise ensuite), le reste au clavier, avec une majuscule.
  const longest = words.reduce((best, word) => (word.letters.length > best.letters.length ? word : best));
  const first = longest.letters.charAt(0);
  const tileName = first === 'ß' ? 'ß' : first.toLocaleUpperCase('de');
  await page.getByRole('button', { name: `Ajouter la lettre ${tileName}`, exact: true }).first().click();
  await expect(input).toHaveValue(first);
  await expect(page.getByRole('button', { name: `Lettre ${tileName}, déjà prise`, exact: true }).first()).toBeDisabled();
  await input.fill(capitalized(longest.letters));
  await pause(page);
  await input.press('Enter');
  const last = page.locator('.gm-letters-last');
  await expect(last).toHaveClass(/is-right/);
  await expect(last).toContainText(`+${harvestPoints(longest.letters.length)}`);
  await expect(input).toHaveValue('');
  await expect(page.getByRole('list', { name: 'Mots trouvés' }).getByRole('listitem')).toHaveCount(1);

  // 2. Déjà trouvé, puis lettres absentes (rien de gardé, le mot reste dans le champ), puis un mot inconnu.
  await pause(page);
  await input.fill(longest.letters);
  await input.press('Enter');
  await expect(last).toHaveClass(/is-same/);
  await expect(last).toContainText('Déjà trouvé');
  const absent = Array.from('bcdfghjklmnpqrstvwxyz').find((letter) => !(item.context ?? '').includes(letter)) as string;
  await input.fill(absent.repeat(3));
  await expect(page.getByText('Une lettre n’est pas, ou plus, dans le tirage.')).toBeVisible();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  const unknown = invented(item);
  await pause(page);
  await input.fill(unknown);
  await input.press('Enter');
  await expect(last).toHaveClass(/is-wrong/);
  await expect(last).toContainText(`« ${unknown} » n’est pas (encore) dans le lexique LinguaKlar du niveau.`);
  await expect(last).toContainText('Vous pourrez le signaler à la fin de la partie.');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // 3. Fin : le score, tous les mots possibles (le trouvé mis en avant), le mot refusé à signaler.
  await page.getByRole('button', { name: 'J’ai fini' }).click();
  await expect(page.getByRole('heading', { name: 'Moisson de mots : partie terminée' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toContainText(`${harvestPoints(longest.letters.length)} /`);
  const fix = page.getByRole('region', { name: 'Votre moisson' });
  await expect(fix.getByText(`Les ${words.length} mots possibles · 1 trouvé`, { exact: true })).toBeVisible();
  await expect(fix.locator('.gm-possible .is-mine')).toHaveCount(1);
  await expect(fix.locator('.gm-proposals .is-unknown')).toContainText('Pas dans le lexique LinguaKlar');

  // 4. « Ce mot existe ? » : une phrase de sens facultative, signalements restants, puis « Signalé à l'équipe ».
  await fix.getByRole('button', { name: `Ce mot existe ? Signaler « ${unknown} » à l’équipe` }).click();
  const drawer = page.getByRole('dialog', { name: 'Ce mot existe ?' });
  await expect(drawer.getByText('Mot signalé', { exact: true })).toBeVisible();
  await expect(drawer.getByText(/^Encore \d+ signalements possibles aujourd’hui\.$/)).toBeVisible();
  await drawer.getByRole('textbox', { name: /Ce que veut dire ce mot/ }).fill('Un mot que j’ai lu dans un livre.');
  await drawer.getByRole('button', { name: 'Signaler le mot' }).click();
  await expect(page.getByText('Mot signalé : l’équipe LinguaKlar le relit et vous dira sa décision.')).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await expect(fix.getByText('Signalé à l’équipe')).toBeVisible();
  await expect(fix.getByRole('button', { name: /^Ce mot existe \?/ })).toHaveCount(0);
});

test('Mot-fleuve : le plus long mot, 10 points par lettre et 30 de bonus ; tirage suivant', async ({ page }) => {
  await page.goto('/espace/jeux/mot-fleuve?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click(FIRST_LOAD);
  const round = await openRound(page, 'longest');
  const [first] = round.items;
  const longest = (first.letterWords ?? []).reduce((best, word) => (word.letters.length > best.letters.length ? word : best));
  const board = page.locator('.gm-letters.is-longest');
  await expect(board.locator('.gm-sort-count')).toContainText(`Tirage 1 sur ${round.items.length}`);
  await expect(board.locator('.gm-letters-task')).toHaveText(`Le mot le plus long possible : le plus long en a ${longest.letters.length}. 10 points par lettre, 30 de plus pour le plus long.`);
  await pause(page);
  await field(page).fill(longest.letters);
  await page.getByRole('button', { name: 'Proposer ce mot' }).click();
  const reveal = board.locator('.gm-sort-reveal');
  await expect(reveal).toHaveClass(/is-right/);
  await expect(reveal.locator('.gm-sort-verdict')).toHaveText(`Juste ! +${10 * longest.letters.length + 30} points`);
  await expect(reveal.getByText('Le plus long mot possible : 30 points de bonus.')).toBeVisible();
  await reveal.getByRole('button', { name: 'Tirage suivant' }).click();
  await expect(board.locator('.gm-sort-count')).toContainText(`Tirage 2 sur ${round.items.length}`);
  await expect(field(page)).toHaveValue('');
});

test('Lettres mêlées : la traduction pour indice, deux essais, je passe', async ({ page }) => {
  await page.goto('/espace/jeux/lettres-melees?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click(FIRST_LOAD);
  const round = await openRound(page, 'anagrams');
  const [first] = round.items;
  const board = page.locator('.gm-letters.is-anagram');
  await expect(board.locator('.gm-ana-meaning')).not.toHaveText('—');
  await expect(board.locator('.gm-letters-tries')).toHaveText('2 essais');
  const answer = (first.letterWords ?? [])[0].letters;
  const known = new Set((first.letterWords ?? []).map((word) => word.letters));
  const wrong = Array.from({ length: answer.length }, (_, at) => answer.slice(at) + answer.slice(0, at)).find((text) => !known.has(text)) as string;
  const input = field(page, 'Le mot retrouvé');
  await pause(page);
  await input.fill(wrong);
  await input.press('Enter');
  await expect(board.getByText('Pas encore : encore un essai.')).toBeVisible();
  await expect(board.locator('.gm-letters-tries')).toHaveText('1 essai');
  await pause(page);
  await input.fill(capitalized(answer));
  await input.press('Enter');
  const reveal = board.locator('.gm-sort-reveal');
  await expect(reveal.locator('.gm-sort-verdict')).toHaveText('Juste ! +10 points');
  await expect(reveal.locator('.gm-sort-solution')).toHaveText(first.sentence ?? answer);
  await reveal.getByRole('button', { name: 'Mot suivant' }).click();
  await board.getByRole('button', { name: 'Je passe' }).click();
  await expect(reveal.locator('.gm-sort-verdict')).toHaveText('Mot passé');
  await expect(reveal.locator('.gm-sort-solution')).not.toBeEmpty();
});

test('Lexique des jeux : recherche, masquer et rétablir, ajout, mots signalés acceptés et refusés', async ({ page }) => {
  await page.goto('/espace?as=supra-admin&reset=1');
  await page.getByRole('button', { name: /^Notifications/ }).click(FIRST_LOAD);
  const todo = page.getByRole('dialog', { name: 'Notifications' }).getByRole('list', { name: 'À traiter' });
  await expect(todo.getByRole('link', { name: /Mots signalés à relire/ })).toContainText('2');
  await todo.getByRole('link', { name: /Mots signalés à relire/ }).click();
  await expect(page).toHaveURL(/\/espace\/quiz-linguaklar\/lexique\?onglet=signalements$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Lexique des jeux' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Signalements/ })).toHaveAttribute('aria-selected', 'true');

  // 1. Mots : recherche, masquer puis rétablir un mot de l'équipe.
  await page.getByRole('tab', { name: 'Mots' }).click();
  await page.getByRole('searchbox', { name: 'Rechercher un mot' }).fill('Mond');
  const list = page.locator('.lx-words');
  const mond = list.getByRole('listitem').filter({ hasText: 'der Mond' }).first();
  await expect(mond).toContainText('la lune');
  await list.getByRole('button', { name: 'Masquer « der Mond »' }).click();
  await expect(page.getByText('« der Mond » est masqué : il ne compte plus dans les jeux, dès la prochaine partie.')).toBeVisible();
  await expect(mond).toHaveClass(/is-hidden/);
  await expect(mond.getByText('Masqué', { exact: true })).toBeVisible();
  await list.getByRole('button', { name: 'Rétablir « der Mond »' }).click();
  await expect(page.getByText('« der Mond » est rétabli : il compte de nouveau dans les jeux, dès la prochaine partie.')).toBeVisible();
  await expect(mond).not.toHaveClass(/is-hidden/);

  // 2. Ajouter un mot : erreurs avant l'envoi, puis le nom avec son article et sa traduction.
  await page.getByRole('button', { name: 'Ajouter un mot' }).click();
  const add = page.getByRole('dialog', { name: 'Ajouter un mot' });
  await add.getByRole('button', { name: 'Ajouter le mot' }).click();
  await expect(add.getByText('Écrivez le mot.')).toBeVisible();
  await expect(add.getByText('Choisissez l’article du nom.')).toBeVisible();
  await expect(add.getByText('Indiquez la traduction française.')).toBeVisible();
  await add.getByRole('textbox', { name: /^Mot/ }).fill('der Seestern');
  await add.getByRole('button', { name: 'Ajouter le mot' }).click();
  await expect(add.getByText('Écrivez le mot sans son article : choisissez-le à part.')).toBeVisible();
  await add.getByRole('textbox', { name: /^Mot/ }).fill('Seestern');
  await add.getByRole('radio', { name: 'der', exact: true }).check();
  await add.getByRole('textbox', { name: /^Traduction française/ }).fill('l’étoile de mer');
  await add.getByRole('button', { name: 'Ajouter le mot' }).click();
  await expect(page.getByText('« der Seestern » rejoint le lexique du niveau A1.')).toBeVisible();
  await expect(add).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Rechercher un mot' }).fill('Seestern');
  await expect(list.getByRole('listitem').filter({ hasText: 'der Seestern' }).first()).toContainText('Équipe');

  // 3. Signalements : accepter « Igel » (prérempli, sens des élèves), refuser « Ofen » avec un motif.
  await page.getByRole('tab', { name: /Signalements/ }).click();
  const pending = page.getByRole('list', { name: 'Mots signalés en attente' });
  await expect(pending.getByRole('listitem')).toHaveCount(2);
  await pending.getByRole('button', { name: 'Accepter « Igel »' }).click();
  const accept = page.getByRole('dialog', { name: 'Accepter « Igel »' });
  await expect(accept.getByText('« le hérisson, un petit animal avec des piquants »')).toBeVisible();
  await expect(accept.getByRole('textbox', { name: /^Mot/ })).toHaveValue('Igel');
  await accept.getByRole('radio', { name: 'der', exact: true }).check();
  const translation = accept.getByRole('textbox', { name: /^Traduction française/ });
  if (!(await translation.inputValue())) await translation.fill('le hérisson');
  await accept.getByRole('button', { name: 'Accepter le mot' }).click();
  await expect(page.getByText('« der Igel » accepté : l’élève est prévenu.')).toBeVisible();
  await expect(pending.getByRole('listitem')).toHaveCount(1);
  await pending.getByRole('button', { name: 'Refuser « Ofen »' }).click();
  const refuse = page.getByRole('dialog', { name: 'Refuser « Ofen »' });
  await refuse.getByRole('button', { name: 'Refuser le mot' }).click();
  await expect(refuse.getByText('Choisissez le motif du refus.')).toBeVisible();
  await refuse.getByRole('radio', { name: 'Hors du niveau' }).check();
  await refuse.getByRole('button', { name: 'Refuser le mot' }).click();
  await expect(page.getByText('« Ofen » refusé : l’élève est prévenu.')).toBeVisible();
  await expect(page.getByText('Aucun mot signalé en attente.')).toBeVisible();
  await expect(page.getByText('Accepté', { exact: true })).toBeVisible();
  await expect(page.getByText('Refusé', { exact: true })).toBeVisible();
});

test('sans le droit « Quiz LinguaKlar » : ni lien ni page du lexique', async ({ page }) => {
  await page.goto('/espace?as=admin&reset=1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible(FIRST_LOAD);
  await page.goto('/espace/quiz-linguaklar/lexique');
  await expect(page).toHaveURL(/\/espace$/);
});

test('390 px en thème sombre : Moisson de mots et lexique sans défilement horizontal', async ({ page }) => {
  await flags(page, { 'linguacap.theme': 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/jeux/moisson-de-mots?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click(FIRST_LOAD);
  const tiles = page.getByRole('group', { name: 'Lettres du tirage' }).getByRole('button');
  await expect(tiles).toHaveCount(9);
  const size = await tiles.first().boundingBox();
  expect(size?.width ?? 0).toBeGreaterThanOrEqual(40);
  expect(size?.height ?? 0).toBeGreaterThanOrEqual(40);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  await page.goto('/espace/quiz-linguaklar/lexique?as=supra-admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Lexique des jeux' })).toBeVisible(FIRST_LOAD);
  await expect(page.locator('.lx-words li').first()).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Ajouter un mot' }).click();
  await expect(page.getByRole('dialog', { name: 'Ajouter un mot' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
