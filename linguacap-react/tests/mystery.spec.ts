import { expect as baseExpect, test, type Page } from '@playwright/test';

// Mot mystère du jour refait (EVO-147) sur le simulateur : grille « corrections au stylo » (états lisibles sans la couleur,
// annoncés aux lecteurs d'écran), clavier allemand à l'écran (ß compris) et de l'ordinateur, mot absent du lexique ou déjà
// proposé refusé sans coûter d'essai, indice après trois essais (−50 points), fin de partie (rang du jour dans l'école,
// série, fiche du mot, statistiques, mot refusé signalable), partie terminée relue, accueil des jeux, classement du jour,
// élève sans école, téléphone 390 px en sombre et interface en anglais.
// Nora (élève en parcours, École des Tilleuls) a déjà joué quatre jours d'affilée jusqu'à hier (simulateur) ; Chloé (500)
// et Lina (300) ont joué le mot du jour. Le mot du jour de l'école est fixé avant la première demande (« straße ») ; les
// essais faux sont des mots de la liste de repli, toujours acceptés.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const TILLEULS = '00000000-0000-4000-8000-00000000ec01';

/** Mot du jour de l'école fixé dans l'état du simulateur avant que la page ne le tire. */
async function fixSchoolWord(page: Page, word: string, article: 'der' | 'die' | 'das', translation: string) {
  await page.evaluate(({ school, word, article, translation }) => {
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const games = (window as unknown as { linguacapMock: { state: () => { extensions: { games: { words: unknown[] } } } } })
      .linguacapMock.state().extensions.games;
    games.words.push({ key: `school:${school}:${day}`, word, article, translation, scope: 'school', ref: `builtin/${word}` });
  }, { school: TILLEULS, word, article, translation });
}

/** Tape un mot : lettres sans accent au clavier de l'ordinateur, ä ö ü ß au clavier de l'écran ; Entrée valide. */
async function type(page: Page, word: string) {
  for (const letter of word) {
    if (/^[a-z]$/.test(letter)) await page.keyboard.type(letter);
    else await key(page, letter).click();
  }
  await page.keyboard.press('Enter');
}

/** Touche du clavier à l'écran (son nom dit aussi l'état connu de la lettre : « s, ailleurs dans le mot »). */
const key = (page: Page, letter: string) => page.locator('.mw-keyboard .mw-key', { hasText: new RegExp(`^${letter}$`) });
const row = (page: Page, index: number, word: string) => page.getByRole('list', { name: `Essai ${index} : ${word}` });

async function openGame(page: Page) {
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Mot mystère du jour' })).toBeVisible();
  await fixSchoolWord(page, 'straße', 'die', 'la rue');
  await page.getByRole('link', { name: 'Jouer au mot mystère' }).click();
  await expect(page.getByRole('heading', { name: 'Mot mystère du jour', level: 1 })).toBeVisible();
}

test('mot mystère : essais lettre par lettre, mot refusé sans essai coûté, indice, fin de partie, partie relue', async ({ page }) => {
  await openGame(page);
  await expect(page.getByText('Jeux · le même mot pour toute l’école')).toBeVisible();
  await expect(page.getByText('Un mot allemand de 6 lettres, sans article.')).toBeVisible();
  await expect(page.getByText('Essai 1 sur 6')).toBeVisible();
  // Légende des marques : lisibles sans la couleur (coche, double flèche, trait).
  await expect(page.getByRole('list', { name: 'Lecture des corrections' }).getByRole('listitem')).toHaveText([/Bien placée$/, /Ailleurs$/, /Absente du mot$/]);

  // Premier essai au clavier de l'ordinateur : « wasser » contre « straße ».
  await type(page, 'wasser');
  const first = row(page, 1, 'wasser').getByRole('listitem');
  await expect(first).toHaveCount(6);
  await expect(first.nth(0)).toHaveAttribute('aria-label', 'w, absente du mot');
  await expect(first.nth(1)).toHaveAttribute('aria-label', 'a, ailleurs dans le mot');
  await expect(first.nth(2)).toHaveAttribute('aria-label', 's, ailleurs dans le mot');
  await expect(first.nth(3)).toHaveAttribute('aria-label', 's, absente du mot');
  await expect(first.nth(5)).toHaveAttribute('aria-label', 'r, ailleurs dans le mot');
  // Annonce aux lecteurs d'écran, lettre par lettre.
  await expect(page.locator('.mw p.sr-only[aria-live="polite"]')).toContainText('Essai 1 : W, absente du mot');
  // Le clavier reprend l'état des lettres.
  const keyboard = page.getByRole('group', { name: 'Clavier' });
  await expect(keyboard.getByRole('button', { name: 'w, absente du mot' })).toBeVisible();
  await expect(keyboard.getByRole('button', { name: 'a, ailleurs dans le mot' })).toBeVisible();
  await expect(page.getByText('Essai 2 sur 6')).toBeVisible();

  // Mot absent du lexique LinguaKlar : refusé, aucun essai coûté, les lettres restent pour être corrigées.
  await type(page, 'qqqqqq');
  await expect(page.locator('.mw-message')).toHaveText('« qqqqqq » n’est pas dans le lexique LinguaKlar : aucun essai compté.');
  await expect(page.getByText('Essai 2 sur 6')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Essai 2, en cours : qqqqqq' })).toBeVisible();
  for (let index = 0; index < 6; index++) await page.keyboard.press('Backspace');
  await expect(page.getByRole('group', { name: 'Essai 2, en cours : aucune lettre' })).toBeVisible();
  // Mot déjà proposé : refusé lui aussi.
  await type(page, 'wasser');
  await expect(page.locator('.mw-message')).toHaveText('Vous avez déjà proposé « wasser » : aucun essai compté.');
  await expect(page.getByText('Essai 2 sur 6')).toBeVisible();
  for (let index = 0; index < 6; index++) await page.keyboard.press('Backspace');

  // Un clic sur une touche ne lui donne pas le focus : Entrée, au clavier de l'ordinateur, valide le mot.
  for (const letter of 'schule') await key(page, letter).click();
  await page.keyboard.press('Enter');
  await expect(row(page, 2, 'schule')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Indice/ })).toHaveCount(0);
  await type(page, 'garten');
  await expect(row(page, 3, 'garten')).toBeVisible();

  // Indice après trois essais : confirmation, puis la traduction (−50 points si le mot est trouvé).
  await page.getByRole('button', { name: 'Indice (−50 points)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Prendre l’indice ?' });
  await expect(dialog).toContainText('votre score aura 50 points de moins');
  await dialog.getByRole('button', { name: 'Voir l’indice' }).click();
  await expect(page.locator('.mw-clue q')).toHaveText('la rue');
  await expect(page.getByRole('button', { name: /^Indice/ })).toHaveCount(0);

  // La solution n'est servie qu'à la fin ; « ß » au clavier de l'écran.
  await expect(page.getByText('Le mot du jour', { exact: true })).toHaveCount(0);
  await type(page, 'straße');
  await expect(page.getByRole('heading', { name: 'Trouvé en 4 essais' })).toBeVisible();
  // (7 − 4) × 100 − 50 pour l'indice.
  await expect(page.locator('.gm-over-score')).toContainText('250');
  await expect(page.getByText('Indice pris : 50 points de moins.')).toBeVisible();
  await expect(page.getByText('3e du jour · École des Tilleuls')).toBeVisible();
  await expect(page.getByText('Série : 5 jours d’affilée')).toBeVisible();
  const entry = page.locator('.mw-entry');
  await expect(entry.locator('.mw-article.is-die')).toHaveText('die');
  await expect(entry.locator('strong')).toHaveText('Straße');
  await expect(entry).toContainText('la rue');
  // Statistiques : dix jours d'avant et aujourd'hui.
  const stats = page.getByRole('region', { name: 'Vos statistiques' });
  await expect(stats).toContainText('Parties jouées');
  await expect(stats).toContainText('11');
  await expect(stats.getByRole('img', { name: /Mots trouvés selon le nombre d’essais : 1 0, 2 1, 3 3, 4 4/ })).toBeVisible();
  await expect(page.locator('.mw-next')).toHaveText(/Prochain mot dans \d+ h|Prochain mot dans \d+ min/);
  await expect(page.getByRole('link', { name: 'Classement du jour' })).toHaveAttribute('href', '/espace/jeux/classements?jeu=mystery&periode=day');
  await expect(page.getByRole('group', { name: 'Clavier' })).toHaveCount(0);

  // Mot refusé de la partie : « ce mot existe » à l'équipe LinguaKlar.
  const refused = page.getByRole('region', { name: 'Mots refusés' });
  await expect(refused.getByRole('listitem')).toHaveCount(1);
  await refused.getByRole('button', { name: 'Ce mot existe ? Signaler « qqqqqq » à l’équipe' }).click();
  await page.getByRole('button', { name: 'Signaler le mot' }).click();
  await expect(refused.getByText('Signalé à l’équipe')).toBeVisible();

  // Retour sur la page : la partie terminée se relit telle quelle.
  await page.goto('/espace/jeux/mot-mystere');
  await expect(page.getByRole('heading', { name: 'Trouvé en 4 essais' })).toBeVisible();
  await expect(row(page, 4, 'straße').getByRole('listitem').first()).toHaveAttribute('aria-label', 's, bien placée');
  await expect(page.locator('.gm-over-score')).toContainText('250');
  await expect(page.getByRole('group', { name: 'Clavier' })).toHaveCount(0);

  // Accueil des jeux : partie du jour terminée, série prolongée.
  await page.goto('/espace/jeux');
  await expect(page.getByText('Trouvé en 4 essais : revenez demain pour un nouveau mot.')).toBeVisible();
  await expect(page.getByText('Série : 5 jours', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Voir le mot du jour' })).toBeVisible();

  // Classement du jour de l'école : Nora troisième, derrière Chloé et Lina.
  await page.goto('/espace/jeux/classements?jeu=mystery&periode=day');
  const board = page.getByRole('list', { name: /Classement : Mot mystère du jour/ });
  await expect(board.getByRole('listitem')).toHaveCount(3);
  await expect(board.getByRole('listitem').nth(2)).toContainText('(vous)');
});

test('mot mystère perdu : solution et fiche du mot à la fin, aucun point', async ({ page }) => {
  await openGame(page);
  for (const [index, word] of ['wasser', 'schule', 'garten', 'freund', 'zimmer', 'kaffee'].entries()) {
    await type(page, word);
    await expect(row(page, index + 1, word)).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: 'Pas trouvé cette fois' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toHaveText(/^0 \/ 600/);
  await expect(page.locator('.mw-entry strong')).toHaveText('Straße');
  // Mot manqué : pas de rang du jour, la série compte quand même ce jour joué.
  await expect(page.getByText(/du jour · École des Tilleuls/)).toHaveCount(0);
  await expect(page.getByText('Série : 5 jours d’affilée')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mots refusés' })).toHaveCount(0);
});

test('élève sans école : son mot du jour, tiré de ses cours, sans classement d’école', async ({ page }) => {
  await page.goto('/espace/jeux?as=eleve-suivi&reset=1');
  await expect(page.getByText('Chaque jour · un mot tiré de vos cours')).toBeVisible();
  await page.getByRole('link', { name: 'Jouer au mot mystère' }).click();
  await expect(page.getByText('Jeux · votre mot du jour')).toBeVisible();
  const word = await page.evaluate(() => {
    const games = (window as unknown as { linguacapMock: { state: () => { extensions: { games: { words: { key: string; word: string; ref: string }[] } } } } })
      .linguacapMock.state().extensions.games;
    return games.words.find((item) => item.key.startsWith('learner:')) ?? null;
  });
  expect(word?.ref).toMatch(/^lexicon:/);
  await type(page, word?.word as string);
  await expect(page.getByRole('heading', { name: 'Trouvé du premier coup' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toContainText('600');
  await expect(page.getByRole('link', { name: 'Classement du jour' })).toHaveCount(0);
  // Fiche du mot tirée de son cours (traduction ; exemple du cours quand il en a un).
  await expect(page.locator('.mw-entry')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Autres jeux' })).toBeVisible();
});

test('téléphone 390 px en sombre : grille et clavier dans l’écran, barre du bas masquée pendant la partie', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await openGame(page);
  const keyboard = page.getByRole('group', { name: 'Clavier' });
  await expect(keyboard).toBeVisible();
  await type(page, 'wasser');
  // Les lettres tapées pendant la vérification d'un essai ne comptent pas : on attend la ligne corrigée.
  await expect(row(page, 1, 'wasser')).toBeVisible();
  await type(page, 'qqqqqq');
  await expect(page.locator('.mw-message')).toBeVisible();
  // Tout le clavier reste visible, sans défilement horizontal ; les touches sont à la taille du pouce.
  const box = await keyboard.boundingBox();
  expect(box && box.y + box.height).toBeLessThanOrEqual(844);
  const q = await key(page, 'q').boundingBox();
  expect(q?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.locator('.ws-tabbar')).toBeHidden();
  for (let index = 0; index < 6; index++) await page.keyboard.press('Backspace');
  await type(page, 'straße');
  await expect(page.getByRole('heading', { name: 'Trouvé en 2 essais' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
});

test('interface en anglais : consignes et marques traduites, mots allemands gardés', async ({ page }) => {
  await page.goto('/espace/profil?onglet=preferences&as=eleve-parcours&reset=1');
  await page.getByRole('radiogroup', { name: 'Langue de l’interface' }).getByRole('radio', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
  await page.goto('/espace/jeux');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
  await expect(page.getByRole('heading', { name: 'Mystery word of the day' })).toBeVisible();
  await fixSchoolWord(page, 'straße', 'die', 'la rue');
  await page.getByRole('link', { name: 'Play the mystery word' }).click();
  await expect(page.getByText('A 6-letter German word, without its article.')).toBeVisible();
  await expect(page.getByText('Try 1 of 6')).toBeVisible();
  await expect(page.getByRole('list', { name: 'How to read the marks' }).getByRole('listitem')).toHaveText([/Right spot$/, /Elsewhere$/, /Not in the word$/]);
  await type(page, 'wasser');
  await expect(page.getByRole('list', { name: /1.*wasser/ }).getByRole('listitem').first()).toHaveAttribute('aria-label', 'w, not in the word');
  await type(page, 'straße');
  await expect(page.getByRole('heading', { name: 'Found in 2 tries' })).toBeVisible();
  await expect(page.locator('.mw-entry strong')).toHaveText('Straße');
});
