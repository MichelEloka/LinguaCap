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

  // EVO-147 : accès rapide aux familles de jeux ; la section choisie vient en haut et son titre prend le focus.
  const families = page.getByRole('navigation', { name: 'Familles de jeux' });
  await expect(families.getByRole('link').first()).toHaveText('Avec votre niveau');
  expect((await families.getByRole('link').allInnerTexts()).slice(0, 6)).toEqual(['Avec votre niveau', 'Jeux de mémoire',
    'Jeux de classement', 'Jeux de grille', 'Jeux de lettres', 'Avec vos cartes du jour']);
  await families.getByRole('link', { name: 'Jeux de lettres' }).click();
  await expect(page.locator('#gm-letter-games')).toBeFocused();
  await expect.poll(() => page.locator('#gm-letter-games').evaluate((node) => Math.round(node.getBoundingClientRect().top)))
    .toBeLessThan(200);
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

test('Der, die, das chrono : verdict à chaque réponse, nom manqué qui revient, noms de la partie à la fin', async ({ page }) => {
  await page.goto('/espace/jeux/der-die-das?as=eleve-suivi&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const choices = page.getByRole('group', { name: 'Article' });
  await expect(choices).toBeVisible();
  const round = await lastRound(page, 'articles');
  expect(round.items.length).toBeGreaterThanOrEqual(10);
  expect(round.items.every((item) => ['der', 'die', 'das'].includes(item.answer as string))).toBe(true);
  // EVO-147 : noms sûrs, jamais un nom employé seulement au pluriel (« die Leute » du lexique A1).
  expect(round.items.some((item) => ['Leute', 'Eltern', 'Geschwister', 'Ferien'].includes(item.word as string))).toBe(false);
  // L'article n'est jamais montré au joueur avant sa réponse.
  const word = page.locator('.gm-art-word');
  await expect(word).not.toContainText(/\b(der|die|das)\b/);
  const over = page.getByRole('heading', { name: 'Der, die, das chrono : partie terminée' });
  const live = page.locator('.gm-art [aria-live="polite"]');
  const verdict = page.locator('.gm-art-verdict-chip');
  // Chiffres, flèches et clics : chacun prend la commande qu'il préfère.
  const keys: Record<string, string[]> = { der: ['1', 'ArrowLeft'], die: ['2', 'ArrowDown'], das: ['3', 'ArrowRight'] };
  let expected = 0;
  let missed: MockItem | null = null;
  let recovered = false;
  // Première réponse 250 ms au moins après le départ (sinon « Partie trop rapide », hors record).
  await pause(page);
  for (let turn = 0; turn <= round.items.length; turn++) {
    if (await over.isVisible()) break;
    const shown = ((await word.textContent()) ?? '').replace(/\u00AD/g, '').trim();
    const item = round.items.find((candidate) => candidate.word === shown) as MockItem;
    expect(item, `nom affiché « ${shown} »`).toBeTruthy();
    const answer = item.answer as string;
    if (turn === 0) {
      // Une erreur d'abord : verdict tout de suite (−5) et annonce « Mauvaise réponse, c'est die Lampe ».
      missed = item;
      expected -= 5;
      await page.keyboard.press(answer === 'der' ? '2' : '1');
      await expect(verdict).toHaveClass(/is-wrong/);
      await expect(verdict).toContainText('−5');
      await expect(verdict).toContainText(`${answer} ${shown}`);
      await expect(live).toContainText(`Mauvaise réponse, c’est ${answer} ${shown}`);
      await expect(page.locator('.gm-art-stat.is-wrong')).toContainText('1');
    } else if (item.id === missed?.id) {
      // Le nom manqué revient quelques noms plus loin : le retrouver rend 5 points (l'erreur est effacée).
      await expect(page.locator('.gm-art-again')).toHaveText('Deuxième chance · +5');
      await expect(live).toContainText('Deuxième chance');
      expected += 5;
      recovered = true;
      await choices.getByRole('button', { name: answer, exact: true }).click();
      await expect(verdict).toContainText('retrouvé · +5');
    } else {
      expected += 10;
      await page.keyboard.press(keys[answer][turn % 2]);
      await expect(verdict).toHaveClass(/is-right/);
      await expect(live).toContainText('Juste.');
    }
    await pause(page);
  }
  expect(recovered, 'le nom manqué est revenu').toBe(true);
  await expect(over).toBeVisible();
  await expect(page.locator('.gm-over-score')).toContainText(String(Math.max(0, expected)));
  const right = round.items.length - 1;
  // Toutes les autres réponses justes à la suite : la meilleure série les compte toutes, nom retrouvé compris.
  await expect(page.getByText(`Meilleure série : ${right + 1} d’affilée`)).toBeVisible();
  const best = (await games(page)).bests.find((item) => item.game === 'articles' && item.learnerId === '00000000-0000-4000-8000-000000000102');
  expect(best?.score).toBe(expected);
  // Fin : erreurs d'abord, avec la réponse donnée et le retour ; les noms justes repliés derrière un bouton.
  const words = page.getByRole('region', { name: 'Les noms de la partie' });
  const again = words.getByRole('list', { name: 'À revoir' });
  await expect(again.getByRole('listitem')).toHaveCount(1);
  await expect(again).toContainText(`${missed?.answer}${missed?.word}`);
  await expect(again).toContainText('Votre réponse :');
  await expect(again).toContainText('Retrouvé ensuite : +5');
  const fold = words.getByRole('button', { name: `Afficher les ${right} noms justes` });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(words.getByRole('list', { name: 'Justes du premier coup' })).toBeHidden();
  await fold.click();
  await expect(words.getByRole('button', { name: 'Masquer les noms justes' })).toHaveAttribute('aria-expanded', 'true');
  await expect(words.getByRole('list', { name: 'Justes du premier coup' }).getByRole('listitem')).toHaveCount(right);
  await noOverflow(page);
});

test('Der, die, das chrono : article vérifié par le simulateur comme par le service (refus, nom déjà répondu, temps écoulé)', async ({ page }) => {
  await page.goto('/espace/jeux/der-die-das?as=eleve-suivi&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('group', { name: 'Article' })).toBeVisible();
  const round = await lastRound(page, 'articles');
  // Les deux derniers noms : la partie affichée n'y répond pas pendant l'essai.
  const [first, second] = round.items.slice(-2);
  const post = (body: Record<string, unknown>) => page.evaluate(`(async () => {
    const { mockRequest } = await import('/src/integration/mock-api.ts');
    try {
      return { status: 200, body: await mockRequest('/learning/games/rounds/${round.id}/answers', 'mock-eleve-suivi', { method: 'POST', body: ${JSON.stringify(body)} }) };
    } catch (error) {
      return { status: error.status, message: error.message };
    }
  })()`) as Promise<{ status: number; body?: Record<string, unknown>; message?: string }>;
  expect(await post({ itemId: first.id, choice: 'den', atMs: 1000 })).toMatchObject({ status: 400, message: 'Choisissez l’article : der, die ou das.' });
  expect(await post({ itemId: 'inconnu', choice: 'der', atMs: 1000 })).toMatchObject({ status: 404, message: 'Nom introuvable.' });
  expect(await post({ itemId: first.id, choice: first.answer, atMs: 1000 }))
    .toMatchObject({ status: 200, body: { correct: true, solution: `${first.answer} ${first.word}`, correctIds: [first.answer] } });
  expect(await post({ itemId: first.id, choice: first.answer, atMs: 1500 })).toMatchObject({ status: 409, message: 'Ce nom a déjà sa réponse.' });
  // Erreur : le nom pourra revenir (attemptsLeft 1), la bonne réponse est donnée.
  expect(await post({ itemId: second.id, choice: second.answer === 'der' ? 'die' : 'der', atMs: 2000 }))
    .toMatchObject({ status: 200, body: { correct: false, attemptsLeft: 1, solution: `${second.answer} ${second.word}` } });
  // Le nom manqué ne revient qu'après deux autres réponses.
  expect(await post({ itemId: second.id, choice: second.answer, atMs: 2500 })).toMatchObject({ status: 409, message: 'Ce nom a déjà sa réponse.' });
  // Partie commencée il y a 70 secondes : la réponse arrive après les 60 secondes et ne compte pas.
  await page.evaluate((id) => {
    const rounds = (window as unknown as { linguacapMock: { state: () => { extensions: { games: { rounds: { id: string; startedAt: string }[] } } } } })
      .linguacapMock.state().extensions.games.rounds;
    const open = rounds.find((item) => item.id === id) as { startedAt: string };
    open.startedAt = new Date(Date.now() - 70_000).toISOString();
  }, round.id);
  expect(await post({ itemId: round.items[0].id, choice: 'der' })).toMatchObject({ status: 409, message: 'Le temps est écoulé : cette réponse ne compte pas.' });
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
      // Deux essais faux : la solution s'affiche, puis « Phrase suivante ». L'ordre inverse des mots servis peut être la
      // bonne phrase (mots servis exactement à l'envers) : il est alors décalé d'un mot, pour rester faux.
      const reversed = [...tokens].reverse();
      const wrong = reversed.map((token) => token.text).join(' ') === item.sentence ? [...reversed.slice(1), reversed[0]] : reversed;
      for (let attempt = 0; attempt < 2; attempt++) {
        for (const token of wrong) await page.getByRole('list', { name: 'Mots à placer' }).getByRole('button', { name: `Placer ${token.text}` }).first().click();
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
    // EVO-147 : la phrase juste reste à l'écran (points, règle, son) jusqu'à « Phrase suivante ». Parcours complet : sentence.spec.ts.
    await page.getByRole('button', { name: position === round.items.length - 1 ? 'Voir mon score' : 'Phrase suivante' }).click();
    await pause(page);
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
  // EVO-147 : un essai doit être un mot du lexique LinguaKlar (sinon il est refusé sans coûter d'essai) ; les mots de
  // repli du mot du jour y sont toujours. Le parcours complet (indice, mot refusé, statistiques) : mystery.spec.ts.
  const known = ['haus', 'hund', 'buch', 'brot', 'katze', 'tisch', 'apfel', 'stadt', 'milch', 'blume', 'wasser', 'schule', 'freund',
    'garten', 'zimmer', 'kaffee', 'bahnhof', 'fenster'];
  const wrong = known.find((item) => item.length === [...word].length && item !== word) as string;
  // Clavier de l'ordinateur pour le premier essai (lettres sans accent), clavier à l'écran pour le second.
  await page.keyboard.type(wrong);
  await page.keyboard.press('Enter');
  const firstRow = page.getByRole('list', { name: `Essai 1 : ${wrong}` }).getByRole('listitem');
  await expect(firstRow).toHaveCount([...word].length);
  for (const [position, letter] of [...wrong].entries()) {
    const status = letter === [...word][position] ? 'bien placée' : word.includes(letter) ? null : 'absente du mot';
    if (status) await expect(firstRow.nth(position)).toHaveAttribute('aria-label', `${letter}, ${status}`);
  }
  // La solution n'est servie qu'à la fin.
  await expect(page.getByText('Le mot du jour', { exact: true })).toHaveCount(0);
  for (const letter of word) await page.locator('.mw-key', { hasText: new RegExp(`^${letter}$`) }).first().click();
  await page.getByRole('button', { name: 'Entrée' }).click();
  await expect(page.getByRole('heading', { name: 'Trouvé en 2 essais' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toContainText('500');
  await expect(page.getByText('Le mot du jour', { exact: true })).toBeVisible();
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
