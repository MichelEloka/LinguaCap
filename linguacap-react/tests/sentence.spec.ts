import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyseSentence, SentenceContext, sentenceOrder, sentenceRule } from '../src/integration/mock-sentence-order';

// Phrase en désordre refaite (EVO-147) sur le simulateur : essai manqué coché mot par mot (coche et croix, pas seulement la
// couleur, légende, nombre de mots bien placés), bonne phrase et règle d'ordre des mots après le second essai, indice
// « premier mot » / « mot suivant » (5 points de moins), points de chaque phrase, gestes au clavier annoncés au lecteur
// d'écran, glisser-déposer à la souris et au doigt, liste des phrases de la fin (à revoir d'abord, phrase proposée,
// indice), partie reprise du défi LinguaKlar du jour, partie en direct, téléphone 390 px en sombre, interface en anglais.
// Le simulateur trie les phrases comme le service (cas partagés de contracts/sentence-order.json, SentenceOrderTest).
// Les essais lisent le corrigé dans l'état du simulateur, comme un élève qui connaît ses phrases, et espacent leurs
// vérifications (moins de 250 ms : partie trop rapide). Nora : élève en parcours, École des Tilleuls.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const RACE_URL = /\/espace\/jeux\/direct\/[0-9a-f-]{36}$/;

interface Token { id: string; text: string }
interface SentenceItem { id: string; word: string | null; translation: string | null; sentence: string; tokens: Token[]; explanation: string | null }
interface SentenceRound { id: string; game: string; status: string; items: SentenceItem[]; learnerId: string; matchId?: string | null }

const flags = (page: Page, values: Record<string, string>) => page.addInitScript((entries) => {
  for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
}, values);
const pause = (page: Page) => page.waitForTimeout(320);
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Dernière manche ouverte de Nora (en direct : celle de la course). */
async function openRound(page: Page, live = false): Promise<SentenceRound> {
  let found: SentenceRound | undefined;
  await expect.poll(async () => {
    const rounds = await page.evaluate(() => (window as unknown as { linguacapMock?: { state: () => { extensions?: { games?: { rounds?: SentenceRound[] } } } } })
      .linguacapMock?.state().extensions?.games?.rounds ?? []);
    found = [...rounds].reverse().find((round) => round.game === 'sentence' && round.status === 'open' && round.learnerId === NORA
      && Boolean(round.matchId) === live);
    return Boolean(found);
  }).toBe(true);
  return found as SentenceRound;
}

const wordsOf = (item: SentenceItem) => item.sentence.split(' ');
const bank = (page: Page) => page.getByRole('list', { name: 'Mots à placer' });
const line = (page: Page) => page.getByRole('list', { name: 'Votre phrase' });
const said = (page: Page) => page.locator('.gm-sen p.sr-only[aria-live="polite"]');
const chip = (page: Page, word: string) => bank(page).getByRole('button', { name: `Placer ${word}`, exact: true }).first();

/** Place des mots (dans l'ordre donné) en touchant les étiquettes des mots à placer. */
async function place(page: Page, words: string[]) {
  for (const word of words) await chip(page, word).click();
}
/** Vérifie la phrase en cours (après une courte pause : une vérification trop rapide rend la partie « trop rapide »). */
async function verify(page: Page) {
  await pause(page);
  await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
}
/** Phrase suivante, ou le score après la dernière. */
async function next(page: Page) {
  await page.getByRole('button', { name: /^(Phrase suivante|Voir mon score)$/ }).click();
}
/** Phrase trouvée du premier coup. */
async function solve(page: Page, item: SentenceItem) {
  await expect(bank(page).getByRole('button')).toHaveCount(item.tokens.length);
  await place(page, wordsOf(item));
  await verify(page);
  await expect(page.getByText('Bravo, c’est la bonne phrase.')).toBeVisible();
  await next(page);
}
/** Glisse un mot (souris) vers le bord gauche d'un autre : la barre d'insertion s'affiche, puis le mot y tombe. */
async function dragTo(page: Page, source: Locator, target: Locator, word: string) {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error('étiquette introuvable');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 3 });
  await page.mouse.move(to.x + 4, to.y + to.height / 2, { steps: 10 });
  await expect(page.locator('.gm-sen-chip.is-ghost')).toHaveText(word);
  await page.mouse.up();
  await expect(page.locator('.gm-sen-chip.is-ghost')).toHaveCount(0);
}

test('cas partagés avec le service : phrases à un seul ordre juste, règle d’ordre des mots, ordre attendu des morceaux', () => {
  const appRoot = fileURLToPath(new URL('..', import.meta.url));
  const shared = JSON.parse(readFileSync(join(appRoot, '..', 'contracts', 'sentence-order.json'), 'utf8')) as {
    lexicon: { word: string; article: string | null; plural: string | null; partOfSpeech: string }[];
    cases: { tokens: string[]; unique: boolean; reason?: string; rule: string | null }[];
    orders: { tokens: string[]; sentence: string; order: number[] }[];
  };
  const context = SentenceContext.of(shared.lexicon, []);
  expect(shared.cases.length).toBeGreaterThanOrEqual(15);
  for (const item of shared.cases) {
    const verdict = analyseSentence(item.tokens, context);
    expect(verdict.unique, item.tokens.join(' ')).toBe(item.unique);
    if (item.reason) expect(verdict.reason, item.tokens.join(' ')).toBe(item.reason);
    expect(sentenceRule(item.tokens, context), item.tokens.join(' ')).toBe(item.rule);
  }
  for (const item of shared.orders) expect(sentenceOrder(item.tokens, item.sentence), item.sentence).toEqual(item.order);
});

test('essai manqué coché mot par mot, bonne phrase et règle, indice, clavier, glisser-déposer, liste des phrases de la fin', async ({ page }) => {
  await page.goto('/espace/jeux/phrase?as=eleve-parcours&reset=1');
  await expect(page.getByText(/Un indice par phrase donne le mot suivant, contre 5 points\./)).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(bank(page)).toBeVisible();
  const round = await openRound(page);
  const total = round.items.length;
  expect(total).toBeGreaterThanOrEqual(4);
  const [missed, hinted, keyed, dragged] = round.items;
  await expect(page.getByText(`Phrase 1 sur ${total}`)).toBeVisible();
  await expect(page.locator('.gm-sen-points')).toHaveText('0 point');
  if (missed.word) await expect(page.locator('.gm-sen-clue')).toContainText(`Avec ${missed.word}`);

  // 1. Deux essais manqués (les mots dans l'ordre servi) : marques lisibles sans la couleur, puis la bonne phrase.
  const served = missed.tokens.map((token) => token.text);
  const rightAt = served.map((word, at) => word === wordsOf(missed)[at]);
  const rightCount = rightAt.filter(Boolean).length;
  for (let at = 0; at < served.length; at++) await bank(page).getByRole('button').first().click();
  await expect(said(page)).toHaveText(`« ${served[served.length - 1]} » placé en ${served.length}e position.`);
  await verify(page);
  await expect(page.getByText('Pas encore : il vous reste 1 essai.')).toBeVisible();
  await expect(page.locator('.gm-sen-verdict-sub')).toHaveText(rightCount ? `Bien placés : ${rightCount} sur ${served.length}.` : 'Aucun mot n’est encore à sa place.');
  for (const [at, word] of served.entries()) {
    await expect(line(page).getByRole('button').nth(at)).toHaveAttribute('aria-label', `Retirer ${word}, ${rightAt[at] ? 'bien placé' : 'à déplacer'}`);
  }
  await expect(line(page).locator('.gm-sen-chip.is-wrong .gm-sen-mark svg')).toHaveCount(served.length - rightCount);
  await expect(line(page).locator('.gm-sen-chip.is-right .gm-sen-mark svg')).toHaveCount(rightCount);
  await expect(page.getByRole('list', { name: 'Lecture des corrections' }).getByRole('listitem')).toHaveText(['bien placé', 'à déplacer']);
  // Le premier mot à déplacer reçoit le focus.
  await expect(line(page).getByRole('button').nth(rightAt.indexOf(false))).toBeFocused();
  await verify(page);
  await expect(page.getByText('Mauvaise réponse : voici la bonne phrase.')).toBeVisible();
  await expect(page.locator('.gm-sen-solution')).toHaveText(`La bonne phrase : ${missed.sentence}`);
  await expect(bank(page)).toHaveCount(0);
  if (missed.explanation) await expect(page.locator('.gm-sen-rule')).toContainText(`Ordre des mots${missed.explanation.split('\n')[0]}`);
  await expect(page.locator('.gm-sen-points')).toHaveText('0 point');
  const following = page.getByRole('button', { name: 'Phrase suivante' });
  await expect(following).toBeFocused();
  await page.keyboard.press('Enter');

  // 2. Indice « premier mot » : le premier mot posé (ampoule), 5 points de moins ; le reste au clavier (Entrée).
  await expect(page.getByText(`Phrase 2 sur ${total}`)).toBeVisible();
  await expect(bank(page).getByRole('button').first()).toBeFocused();
  await page.getByRole('button', { name: 'Indice : premier mot, 5 points de moins sur cette phrase' }).click();
  const words = wordsOf(hinted);
  await expect(page.getByText(`Indice : la phrase commence par « ${words[0]} ».`)).toBeVisible();
  await expect(page.getByText('5 points de moins si vous trouvez la phrase.')).toBeVisible();
  await expect(line(page).getByRole('button')).toHaveCount(1);
  await expect(line(page).getByRole('button').first()).toHaveAttribute('aria-label', `Retirer ${words[0]}, donné par l’indice`);
  await expect(page.getByRole('button', { name: 'Indice déjà pris pour cette phrase' })).toBeDisabled();
  for (const [at, word] of words.slice(1).entries()) {
    await chip(page, word).focus();
    await page.keyboard.press('Enter');
    await expect(said(page)).toHaveText(`« ${word} » placé en ${at + 2}e position.`);
  }
  await expect(page.getByRole('button', { name: 'Vérifier', exact: true })).toBeFocused();
  await pause(page);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Bravo, c’est la bonne phrase.')).toBeVisible();
  await expect(page.locator('.gm-sen-gain')).toHaveText('+15 points');
  await expect(page.getByText('Avec l’indice : 5 points de moins.')).toBeVisible();
  await expect(page.locator('.gm-sen-points')).toHaveText('15 points');
  await next(page);

  // 3. Au clavier dans la phrase : flèche droite pour déplacer, Suppr pour retirer, flèche gauche pour remettre à sa place.
  const keyWords = wordsOf(keyed);
  expect(keyWords[0]).not.toBe(keyWords[1]);
  await place(page, [keyWords[1], keyWords[0], ...keyWords.slice(2)]);
  await line(page).getByRole('button').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(said(page)).toHaveText(`« ${keyWords[1]} » déplacé en 2e position.`);
  await expect(line(page).getByRole('button').nth(1)).toBeFocused();
  await expect(line(page).getByRole('button').nth(1)).toHaveAttribute('aria-label', `Retirer ${keyWords[1]}`);
  await page.keyboard.press('Delete');
  await expect(said(page)).toHaveText(`« ${keyWords[1]} » retiré de votre phrase.`);
  await expect(line(page).getByRole('button')).toHaveCount(keyWords.length - 1);
  await chip(page, keyWords[1]).click();
  await line(page).getByRole('button').last().focus();
  for (let at = keyWords.length; at > 2; at--) await page.keyboard.press('ArrowLeft');
  await expect(said(page)).toHaveText(`« ${keyWords[1]} » déplacé en 2e position.`);
  await expect(line(page).getByRole('button')).toHaveText(keyWords);
  await verify(page);
  await expect(page.locator('.gm-sen-gain')).toHaveText('+20 points');
  await next(page);

  // 4. Glisser-déposer à la souris : du plateau au début de la phrase, de la phrase au plateau, puis de nouveau.
  const dragWords = wordsOf(dragged);
  await place(page, dragWords.slice(1));
  await dragTo(page, bank(page).getByRole('button').first(), line(page).getByRole('button').first(), dragWords[0]);
  await expect(said(page)).toHaveText(`« ${dragWords[0]} » placé en 1re position.`);
  await expect(line(page).getByRole('button')).toHaveText(dragWords);
  await dragTo(page, line(page).getByRole('button').first(), page.locator('.gm-sen-zone.is-bank'), dragWords[0]);
  await expect(said(page)).toHaveText(`« ${dragWords[0]} » retiré de votre phrase.`);
  await dragTo(page, bank(page).getByRole('button').first(), line(page).getByRole('button').first(), dragWords[0]);
  await expect(line(page).getByRole('button')).toHaveText(dragWords);
  await verify(page);
  await expect(page.locator('.gm-sen-gain')).toHaveText('+20 points');
  await next(page);
  for (const item of round.items.slice(4)) await solve(page, item);

  // Fin : score du serveur, phrases à revoir d'abord (manquée : la phrase proposée), indice noté, rejouer ou défier.
  await expect(page.getByRole('heading', { name: 'Phrase en désordre : partie terminée' })).toBeVisible();
  const score = 15 + 20 * (total - 2);
  await expect(page.locator('.gm-over-score')).toHaveText(`${score} / ${20 * total} points`);
  const list = page.getByRole('region', { name: 'Les phrases de la partie' });
  const review = list.getByRole('list', { name: 'À revoir' }).getByRole('listitem');
  await expect(review).toHaveCount(1);
  await expect(review.first().locator('.gm-sen-row-de')).toHaveText(missed.sentence);
  await expect(review.first().locator('.gm-sen-row-given')).toHaveText(`Votre phrase : ${served.join(' ')}`);
  await expect(review.first().locator('.gm-sen-row-state')).toHaveText('Manquée, 0');
  if (missed.explanation) await expect(review.first().locator('.gm-sen-row-rule')).toContainText(missed.explanation.split('\n')[0]);
  const found = list.getByRole('list', { name: 'Trouvées du premier coup' }).getByRole('listitem');
  await expect(found).toHaveCount(total - 1);
  const hintedRow = found.filter({ hasText: hinted.sentence });
  await expect(hintedRow.locator('.gm-sen-row-meta')).toHaveText('Avec l’indice');
  await expect(hintedRow.locator('.gm-sen-row-state')).toHaveText('Juste, +15');
  await expect(found.filter({ hasText: keyed.sentence }).locator('.gm-sen-row-state')).toHaveText('Juste, +20');
  await expect(page.getByRole('button', { name: 'Rejouer' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Défier un camarade' })).toBeVisible();
});

test('phrase trouvée au second essai : 10 points, à revoir avec la phrase proposée ; second indice refusé', async ({ page }) => {
  await page.goto('/espace/jeux/phrase?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  const round = await openRound(page);
  const [first] = round.items;
  const words = wordsOf(first);
  expect(words[0]).not.toBe(words[1]);
  // Les deux premiers mots échangés : un essai manqué, puis l'indice « mot suivant » garde le début juste.
  const swapped = [words[1], words[0], ...words.slice(2)];
  await place(page, swapped);
  await verify(page);
  await expect(page.getByText('Pas encore : il vous reste 1 essai.')).toBeVisible();
  await page.getByRole('button', { name: 'Effacer' }).click();
  await expect(said(page)).toHaveText('Phrase effacée : tous les mots sont revenus dans les mots à placer.');
  await place(page, [words[0]]);
  await page.getByRole('button', { name: 'Indice : mot suivant, 5 points de moins sur cette phrase' }).click();
  await expect(page.getByText(`Indice : votre premier mot est juste, « ${words[1]} » vient ensuite.`)).toBeVisible();
  await expect(line(page).getByRole('button')).toHaveText(words.slice(0, 2));
  await place(page, words.slice(2));
  await verify(page);
  // Second essai juste avec l'indice : 10 − 5.
  await expect(page.locator('.gm-sen-gain')).toHaveText('+5 points');
  await next(page);
  for (const item of round.items.slice(1)) await solve(page, item);
  await expect(page.locator('.gm-over-score')).toHaveText(`${5 + 20 * (round.items.length - 1)} / ${20 * round.items.length} points`);
  const review = page.getByRole('list', { name: 'À revoir' }).getByRole('listitem');
  await expect(review).toHaveCount(1);
  await expect(review.first().locator('.gm-sen-row-given')).toHaveText(`Votre phrase : ${swapped.join(' ')}`);
  await expect(review.first().locator('.gm-sen-row-meta')).toHaveText('Trouvée au second essai, avec l’indice');
  await expect(review.first().locator('.gm-sen-row-state')).toHaveText('Juste, +5');
  await expect(page.getByRole('list', { name: 'Trouvées du premier coup' }).getByRole('listitem')).toHaveCount(round.items.length - 1);
});

test('défi LinguaKlar du jour en Phrase en désordre : partie reprise à la phrase suivante, phrases de la partie à la fin', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2027-01-13T10:00:00Z'));
  await flags(page, { 'linguacap-mock-daily-game': 'sentence' });
  await page.goto('/espace/jeux/defi-du-jour?as=eleve-parcours&reset=1');
  const daily = page.locator('.dc-card').filter({ hasText: 'Défi LinguaKlar du jour' });
  await daily.getByRole('button', { name: 'Jouer : Défi LinguaKlar du jour' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Phrase en désordre' })).toBeVisible();
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByText('Défi LinguaKlar du jour · niveau A1')).toBeVisible();
  const round = await openRound(page);
  await expect(page.getByText(`Phrase 1 sur ${round.items.length}`)).toBeVisible();
  await solve(page, round.items[0]);
  await expect(page.getByText(`Phrase 2 sur ${round.items.length}`)).toBeVisible();

  // La page rechargée : la partie reprend à la première phrase encore ouverte (score de la partie masqué : déjà compté).
  await page.goto('/espace/jeux/defi-du-jour');
  await page.locator('.dc-card').filter({ hasText: 'Défi LinguaKlar du jour' })
    .getByRole('button', { name: 'Reprendre ma partie : Défi LinguaKlar du jour' }).click();
  await expect(page.getByText(`Phrase 2 sur ${round.items.length}`)).toBeVisible();
  await expect(page.locator('.gm-sen-pip').first()).toHaveClass(/is-done/);
  await expect(page.locator('.gm-sen-points')).toHaveCount(0);
  for (const item of round.items.slice(1)) await solve(page, item);
  await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
  await expect(page.getByText(/sur \d+ au niveau A1$/)).toBeVisible();
  const list = page.getByRole('region', { name: 'Les phrases de la partie' });
  await expect(list.getByRole('list', { name: 'Trouvées du premier coup' }).getByRole('listitem')).toHaveCount(round.items.length);
});

test('en direct : chaque phrase vérifiée au fil de la course, phrases de la partie au classement final', async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10' });
  await page.goto('/espace/jeux/partie-rapide?jeu=sentence&as=eleve-parcours&reset=1');
  await expect(page.getByRole('combobox', { name: 'Jeu' })).toHaveValue('sentence');
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page).toHaveURL(RACE_URL, { timeout: 30_000 });
  await expect(bank(page)).toBeVisible({ timeout: 20_000 });
  const round = await openRound(page, true);
  for (const item of round.items) await solve(page, item);
  const side = page.getByRole('complementary', { name: 'Course en direct' });
  await expect(side.getByRole('heading', { name: 'Classement final' })).toBeVisible({ timeout: 60_000 });
  const list = page.getByRole('region', { name: 'Les phrases de la partie' });
  await expect(list.getByRole('listitem')).toHaveCount(round.items.length);
  await expect(list.locator('.gm-sen-row-de').first()).toHaveText(round.items[0].sentence);
});

test.describe('téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('390 px en sombre : étiquettes de 44 px sans débordement, « Vérifier » sous le pouce, glisser au doigt, barre du bas masquée', async ({ page }) => {
    await flags(page, { 'linguacap.theme': 'dark' });
    await page.goto('/espace/jeux/phrase?as=eleve-parcours&reset=1');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Commencer' }).click();
    await expect(bank(page)).toBeVisible();
    await expect(page.locator('.ws-tabbar')).toBeHidden();
    const round = await openRound(page);
    const words = wordsOf(round.items[0]);
    for (const word of words.slice(1)) await chip(page, word).tap();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    for (const box of await line(page).getByRole('button').evaluateAll((chips) => chips.map((item) => item.getBoundingClientRect().toJSON()))) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(390);
    }
    // Glisser au doigt (événements de pointeur tactiles) : le dernier mot au début de la phrase, au pas d'un doigt qui
    // s'arrête avant de lever (un glissement instantané lance un « fling » dont Chrome avale le toucher suivant).
    const source = await bank(page).getByRole('button').first().boundingBox();
    const target = await line(page).getByRole('button').first().boundingBox();
    if (!source || !target) throw new Error('étiquette introuvable');
    const cdp = await page.context().newCDPSession(page);
    const at = (x: number, y: number) => [{ x, y, id: 1 }];
    const [x0, y0, x1, y1] = [source.x + source.width / 2, source.y + source.height / 2, target.x + 4, target.y + target.height / 2];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(x0, y0) });
    for (let step = 1; step <= 10; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(x0 + (x1 - x0) * step / 10, y0 + (y1 - y0) * step / 10) });
      await page.waitForTimeout(20);
    }
    await expect(page.locator('.gm-sen-caret')).toBeVisible();
    await expect(page.locator('.gm-sen-chip.is-ghost')).toHaveText(words[0]);
    await page.waitForTimeout(150);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(line(page).getByRole('button')).toHaveText(words);
    // « Vérifier » : en bas de l'écran, à la taille du pouce.
    const check = await page.getByRole('button', { name: 'Vérifier', exact: true }).boundingBox();
    expect(check && check.height).toBeGreaterThanOrEqual(44);
    expect(check && check.y + check.height).toBeLessThanOrEqual(844);
    expect(check && check.y).toBeGreaterThan(844 / 2);
    await pause(page);
    await page.getByRole('button', { name: 'Vérifier', exact: true }).tap();
    await expect(page.getByText('Bravo, c’est la bonne phrase.')).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await next(page);
    for (const item of round.items.slice(1)) await solve(page, item);
    await expect(page.getByRole('heading', { name: 'Phrase en désordre : partie terminée' })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await expect(page.locator('.ws-tabbar')).toBeVisible();
  });
});

test('interface en anglais : consignes, marques et annonces traduites, phrases allemandes gardées', async ({ page }) => {
  await page.goto('/espace/profil?onglet=preferences&as=eleve-parcours&reset=1');
  await page.getByRole('radiogroup', { name: 'Langue de l’interface' }).getByRole('radio', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
  await page.goto('/espace/jeux/phrase');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Start' }).click();
  const round = await openRound(page);
  const item = round.items[0];
  await expect(page.getByText(`Sentence 1 of ${round.items.length}`)).toBeVisible();
  const served = item.tokens.map((token) => token.text);
  const rightCount = served.filter((word, at) => word === wordsOf(item)[at]).length;
  for (let at = 0; at < served.length; at++) await page.getByRole('list', { name: 'Words to place' }).getByRole('button').first().click();
  await expect(page.locator('.gm-sen p.sr-only[aria-live="polite"]')).toHaveText(`“${served[served.length - 1]}” placed in position ${served.length}.`);
  await pause(page);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByText('Not yet: you have 1 try left.')).toBeVisible();
  await expect(page.locator('.gm-sen-verdict-sub')).toHaveText(rightCount ? `In the right place: ${rightCount} of ${served.length}.` : 'No word is in the right place yet.');
  await expect(page.getByRole('list', { name: 'How to read the marks' }).getByRole('listitem')).toHaveText(['in the right place', 'to move']);
  // Les mots allemands ne sont jamais traduits.
  await expect(page.getByRole('list', { name: 'Your sentence' }).getByRole('button').first()).toHaveText(served[0]);
  await pause(page);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByText('Wrong answer: here is the right sentence.')).toBeVisible();
  await expect(page.locator('.gm-sen-solution')).toHaveText(`The right sentence: ${item.sentence}`);
  await expect(page.getByRole('button', { name: 'Next sentence' })).toBeVisible();

  // EVO-147 : fin de partie en anglais : le bilan dit ce qu'il compte, jamais « item » pour « point ».
  await page.getByRole('button', { name: 'Next sentence' }).click();
  for (let at = 1; at < round.items.length; at++) {
    await expect(page.getByText(`Sentence ${at + 1} of ${round.items.length}`)).toBeVisible();
    for (let left = round.items[at].tokens.length; left > 0; left--) {
      await page.getByRole('list', { name: 'Words to place' }).getByRole('button').first().click();
    }
    const onward = page.getByRole('button', { name: at === round.items.length - 1 ? 'See my score' : 'Next sentence' });
    for (let attempt = 0; attempt < 2 && !await onward.isVisible(); attempt++) {
      await pause(page);
      await page.getByRole('button', { name: 'Check', exact: true }).click();
      await expect(onward.or(page.getByText('Not yet: you have 1 try left.'))).toBeVisible();
    }
    await onward.click();
  }
  await expect(page.getByRole('heading', { name: 'Jumbled sentence: game over' })).toBeVisible();
  await expect(page.locator('.gm-badges')).toContainText(new RegExp(`\\d of ${round.items.length} sentences correct`));
  await expect(page.locator('.gm-over')).not.toContainText(/\bitems?\b/);
});
