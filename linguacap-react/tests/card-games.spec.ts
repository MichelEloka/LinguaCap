import { expect as baseExpect, test, type Page } from '@playwright/test';
import {
  checkTyped, editDistance, gameCards, gameUnavailable, listeningChoices, nextPairsRound, speedPrompt, translationKey,
} from '../src/features/cards/card-games';
import type { ReviewCard } from '../src/integration/cards';

// Jeux de cartes (EVO-068) sur le simulateur (`npm run dev:mock`, port 5191) : règles (faces exercées, correction écrite,
// manches de paires, propositions d'écoute) puis chaque jeu, seul avec les cartes du jour, depuis sa page dans « Jeux »
// (EVO-154 : réponses enregistrées comme des révisions, bilan ; anciennes adresses de « Mes cartes » redirigées), et
// 390 px sans débordement. Nora (élève en parcours) a dix cartes nouvelles du jour sur « a1-hallo » : la face « sens » de
// dix mots (Hallo!, Guten Morgen!, Tschüs!, heißen, kommen, der Name…).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

let serial = 0;
function card(word: string, translation: string, extra: Partial<ReviewCard> = {}): ReviewCard {
  serial += 1;
  return {
    id: `c${serial}`, facet: 'meaning', state: 'new', dueAt: null, intervalDays: 0,
    source: { kind: 'lexicon', levelCode: 'A1', moduleId: 'm', moduleTitle: 'M', entryId: `e${serial}`, wordId: null },
    word, article: null, plural: null, partOfSpeech: null, translation, example: null, audio: null, next: null, ...extra,
  };
}

test.describe('règles des jeux', () => {
  test('écrire le mot : exact, presque, faux, article', () => {
    const name = card('Name', 'le nom', { article: 'der', partOfSpeech: 'noun' });
    expect(checkTyped(name, 'der Name')).toMatchObject({ verdict: 'exact', grade: 'good' });
    expect(checkTyped(name, '  Der   Name ')).toMatchObject({ verdict: 'exact', grade: 'good' });
    expect(checkTyped(name, 'der name')).toMatchObject({ verdict: 'close', grade: 'hard' });
    expect(checkTyped(name, 'Name')).toMatchObject({ verdict: 'close', grade: 'hard', note: 'N’oubliez pas l’article : der.' });
    expect(checkTyped(name, 'die Name')).toMatchObject({ verdict: 'close', grade: 'hard' });
    expect(checkTyped({ ...name, facet: 'gender' }, 'die Name')).toMatchObject({ verdict: 'wrong', grade: 'again' });
    expect(checkTyped({ ...name, facet: 'gender' }, 'Name')).toMatchObject({ verdict: 'wrong', grade: 'again' });
    expect(checkTyped(name, 'der Nmae')).toMatchObject({ verdict: 'close', grade: 'hard' });
    expect(checkTyped(name, 'der Haus')).toMatchObject({ verdict: 'wrong', grade: 'again' });
    expect(checkTyped(name, '')).toMatchObject({ verdict: 'skipped', grade: 'again' });

    const greet = card('Tschüs!', 'Salut ! (pour partir)');
    expect(checkTyped(greet, 'tschüs')).toMatchObject({ verdict: 'exact' });
    expect(checkTyped(greet, 'Tschuess')).toMatchObject({ verdict: 'close', grade: 'hard' });
    expect(checkTyped(card('heißen', 's’appeler'), 'heissen')).toMatchObject({ verdict: 'close', note: 'Attention aux lettres ä, ö, ü et ß.' });
    expect(checkTyped(card('Entschuldigung / Entschuldigen Sie', 'pardon'), 'Entschuldigen Sie')).toMatchObject({ verdict: 'exact' });
    expect(editDistance('abcd', 'abdc')).toBe(1);
  });

  test('faces exercées, mots sans doublon et manches de paires sans ambiguïté', () => {
    const hallo = card('Hallo!', 'Salut !');
    const halloRecall = card('Hallo!', 'Salut !', { facet: 'recall' });
    const name = card('Name', 'le nom', { article: 'der', partOfSpeech: 'noun' });
    const nameGender = card('Name', 'le nom', { article: 'der', facet: 'gender', partOfSpeech: 'noun' });
    const namePron = card('Name', 'le nom', { article: 'der', facet: 'pronunciation', audio: { url: 'x', start: 0, end: 1 } });
    const land = card('Land', 'le pays', { article: 'das', partOfSpeech: 'noun' });
    const deck = [hallo, halloRecall, name, nameGender, namePron, land];
    expect(gameCards(deck, 'pairs').map((item) => item.id)).toEqual([hallo.id, name.id, land.id, halloRecall.id]);
    expect(gameCards(deck, 'typing').map((item) => item.id)).toEqual([hallo.id, name.id, land.id, halloRecall.id, nameGender.id]);
    expect(gameCards(deck, 'listening', (item) => Boolean(item.audio)).map((item) => item.id)).toEqual([namePron.id]);
    expect(gameUnavailable('listening', deck, () => false)).toBe('Aucun mot du jour n’a de son pour ce jeu.');
    expect(gameUnavailable('pairs', [hallo, name], () => true)).toBe('Il faut au moins trois mots différents.');
    expect(gameUnavailable('pairs', deck, () => true)).toBeNull();

    const { round, rest } = nextPairsRound(gameCards(deck, 'pairs'));
    expect(round.map((item) => item.id)).toEqual([hallo.id, name.id, land.id]);
    expect(rest.map((item) => item.id)).toEqual([halloRecall.id]);
  });

  test('propositions d’écoute et contre-la-montre', () => {
    const pool = [card('kommen', 'venir', { partOfSpeech: 'verb' }), card('wohnen', 'habiter', { partOfSpeech: 'verb' }),
      card('Land', 'le pays', { partOfSpeech: 'noun' }), card('sprechen', 'parler', { partOfSpeech: 'verb' }),
      card('komme', 'venir', { partOfSpeech: 'verb' }), card('Name', 'le nom', { partOfSpeech: 'noun' })];
    const choices = listeningChoices(pool[0], pool);
    expect(choices).toHaveLength(4);
    expect(choices).toContain('venir');
    expect(new Set(choices.map((choice) => translationKey({ translation: choice }))).size).toBe(4);
    // Intrus de même nature d'abord : les deux autres verbes sont proposés.
    expect(choices).toEqual(expect.arrayContaining(['habiter', 'parler']));
    expect(speedPrompt(pool[0], pool, () => .1)).toMatchObject({ translation: 'venir', truth: true, cardId: pool[0].id });
    expect(speedPrompt(pool[0], pool, () => .9).truth).toBe(false);
    expect(speedPrompt(pool[0], [pool[0], pool[4]], () => .9)).toMatchObject({ translation: 'venir', truth: true });
  });
});

interface MockCard { id: string; learnerId: string; facet: string; snapshot: { word: string; article: string | null; translation: string } }
const NORA = '00000000-0000-4000-8000-000000000105';

async function noraCards(page: Page) {
  return page.evaluate((learner) => {
    const mock = (window as unknown as { linguacapMock: { state: () => { extensions: { cards: { cards: MockCard[] } } } } }).linguacapMock;
    return mock.state().extensions.cards.cards.filter((item) => item.learnerId === learner);
  }, NORA);
}
/** Révisions de Nora enregistrées par le simulateur (journal des notes). */
async function noraGrades(page: Page) {
  return page.evaluate((learner) => {
    const mock = (window as unknown as { linguacapMock: { state: () => { extensions: { cards: { logs: { learnerId: string; grade: string }[] } } } } }).linguacapMock;
    return mock.state().extensions.cards.logs.filter((item) => item.learnerId === learner).map((item) => item.grade);
  }, NORA);
}
const reviewedCount = async (page: Page) => (await noraGrades(page)).length;

const slugs: Record<string, string> = { 'Relier les mots': 'relier', 'Écrire le mot': 'ecrire', Écoute: 'ecoute', 'Contre-la-montre': 'contre-la-montre' };

/** Page du jeu dans « Jeux », puis « Jouer seul » (cartes du jour). */
async function openGame(page: Page, label: string) {
  await page.goto(`/espace/jeux/${slugs[label]}?as=eleve-parcours&reset=1`);
  await expect(page.getByRole('heading', { name: label, level: 1 })).toBeVisible();
  await expect(page.getByText('Seul, vous jouez avec vos cartes du jour : chaque réponse compte comme une révision.')).toBeVisible();
  await expect(page.getByText(/\d+ cartes du jour pour ce jeu\./)).toBeVisible();
  await page.getByRole('button', { name: 'Jouer seul' }).click();
  await expect(page.getByRole('region', { name: `Jeu : ${label}` })).toBeVisible();
}

test('les jeux de cartes passent dans « Jeux » : liens de « Mes cartes », anciennes adresses, autres façons de jouer', async ({ page }) => {
  await page.goto('/espace/cartes?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /cartes à réviser/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Commencer la révision' })).toBeEnabled();
  await expect(page.getByRole('radiogroup', { name: 'Jeu' })).toHaveCount(0);
  const links = page.getByRole('navigation', { name: 'Jeux avec vos cartes' }).getByRole('link');
  await expect(links).toHaveText(['Relier les mots', 'Écrire le mot', 'Écoute', 'Contre-la-montre']);
  await links.filter({ hasText: 'Écrire le mot' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/ecrire$/);
  await expect(page.getByText('Lisez la traduction et écrivez le mot allemand, avec son article pour un nom.')).toBeVisible();
  // Jouer à plusieurs : défi (en différé ou en direct) et partie rapide en direct du même jeu.
  await expect(page.getByRole('button', { name: 'Défier un camarade' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Partie rapide en direct' })).toHaveAttribute('href', '/espace/jeux/partie-rapide?jeu=typing&lancer=1');
  await page.getByRole('main').locator('.gm-stage').getByRole('link', { name: 'Mes cartes' }).click();
  await expect(page.getByRole('heading', { name: 'Mes cartes', level: 1 })).toBeVisible();

  // Anciennes adresses (`?jeu=` de « Mes cartes ») : la page du jeu, défi compris.
  for (const [old, slug] of [['pairs', 'relier'], ['typing', 'ecrire'], ['listening', 'ecoute'], ['speed', 'contre-la-montre']]) {
    await page.goto(`/espace/cartes?jeu=${old}`);
    await expect(page).toHaveURL(new RegExp(`/espace/jeux/${slug}$`));
  }
  await page.goto('/espace/cartes?jeu=pairs&defi=00000000-0000-4000-8000-0000000000aa');
  await expect(page).toHaveURL(/\/espace\/jeux\/relier\?defi=00000000-0000-4000-8000-0000000000aa$/);
  await expect(page.getByText('Vous relevez un défi : votre meilleur score compte.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Partie rapide en direct' })).toHaveCount(0);
});

test('Relier les mots : une erreur fait revoir les deux mots, chaque paire trouvée est une révision', async ({ page }) => {
  await openGame(page, 'Relier les mots');
  const translations = new Map((await noraCards(page)).map((item) => [item.snapshot.word, item.snapshot.translation]));
  await expect(page.getByRole('heading', { name: 'Relier les mots', level: 1 })).toBeVisible();
  const german = page.getByRole('list', { name: 'Mots allemands' }).getByRole('button');
  const french = page.getByRole('list', { name: 'Traductions' }).getByRole('button');
  await expect(german).toHaveCount(5);

  // Mauvaise paire : les deux fiches tremblent, rien n'est enregistré.
  const firstWord = ((await german.first().textContent())?.trim() ?? '').replace(/^(der|die|das) /, '');
  const shown = await french.allTextContents();
  const wrongTranslation = shown.map((text) => text.trim()).find((text) => text !== translations.get(firstWord)) as string;
  await german.first().click();
  await expect(german.first()).toHaveAttribute('aria-pressed', 'true');
  await french.filter({ hasText: wrongTranslation }).click();
  await expect(page.locator('.rc-pair.is-wrong')).toHaveCount(2);
  expect(await reviewedCount(page)).toBe(0);
  await expect(page.locator('.rc-pair.is-wrong')).toHaveCount(0);

  // Deux manches de cinq paires.
  for (const round of [1, 2]) {
    await expect(page.getByText(new RegExp(`Manche ${round} sur 2`))).toBeVisible();
    for (let index = 0; index < 5; index++) {
      const word = ((await german.nth(index).textContent())?.trim() ?? '').replace(/^(der|die|das) /, '');
      await german.nth(index).click();
      await french.filter({ hasText: translations.get(word) as string }).click();
      await expect(german.nth(index)).toBeDisabled();
    }
  }
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
  await expect.poll(() => reviewedCount(page)).toBe(10);
  // La première fiche touchée (erreur) et la traduction confondue sont notées « À revoir », les huit autres « Bien ».
  const grades = await noraGrades(page);
  expect(grades.filter((grade) => grade === 'again')).toHaveLength(2);
  expect(grades.filter((grade) => grade === 'good')).toHaveLength(8);
  await page.getByRole('button', { name: 'Revenir au jeu' }).click();
  await expect(page.getByRole('heading', { name: 'Relier les mots', level: 1 })).toBeVisible();
  await expect(page.getByText(/Il faut au moins trois mots différents|Aucune carte du jour ne se prête à ce jeu|cartes? du jour pour ce jeu/)).toBeVisible();
});

test('Écrire le mot : exact, faute de frappe, « Je ne sais pas », lettres allemandes, Entrée', async ({ page }) => {
  await openGame(page, 'Écrire le mot');
  const words = new Map((await noraCards(page)).map((item) => [item.snapshot.translation, item.snapshot]));
  const field = page.getByRole('textbox', { name: 'Votre réponse en allemand' });
  await expect(field).toBeFocused();

  const prompt = async () => words.get((await page.locator('.rc-type .rc-translation').textContent())?.trim() ?? '') as MockCard['snapshot'];
  // 1. Réponse exacte, au clavier (Entrée vérifie puis passe au mot suivant).
  const first = await prompt();
  await field.fill(first.article ? `${first.article} ${first.word}` : first.word);
  await field.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Exact !' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('');

  // 2. Faute de frappe : « Presque ».
  const second = await prompt();
  const typo = second.word.replace(/!$/, '');
  await field.fill(`${typo.slice(0, -2)}${typo.at(-1)}${typo.at(-2)}`);
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expect(page.getByText('Presque', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mot suivant' }).click();

  // 3. « Je ne sais pas » montre la réponse ; la carte reviendra en fin de jeu.
  await page.getByRole('button', { name: 'Je ne sais pas' }).click();
  await expect(page.getByText('La réponse était')).toBeVisible();
  await page.getByRole('button', { name: 'Mot suivant' }).click();

  // 4. Lettres allemandes insérées à la place du curseur.
  await field.fill('Tsch');
  await page.getByRole('button', { name: 'Insérer ü', exact: true }).click();
  await field.press('End');
  await field.pressSequentially('s');
  await expect(field).toHaveValue('Tschüs');
  await expect(field).toBeFocused();

  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
  await expect.poll(() => reviewedCount(page)).toBe(3);
});

test('Écoute : choisir la traduction, la bonne réponse est montrée, chiffres et Entrée au clavier', async ({ page }) => {
  await openGame(page, 'Écoute');
  const choices = page.getByRole('group', { name: 'Traductions proposées' }).getByRole('button');
  await expect(choices).toHaveCount(4);
  await page.keyboard.press('1');
  await expect(page.locator('.rc-choice.is-right')).toHaveCount(1);
  await expect(page.locator('.rc-listen .rc-word')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('.rc-choice.is-right')).toHaveCount(0);
  await choices.nth(1).click();
  await expect(page.locator('.rc-choice.is-right')).toHaveCount(1);
  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
  await expect.poll(() => reviewedCount(page)).toBe(2);
});

test('Contre-la-montre : soixante secondes, vrai ou faux au clavier, score final', async ({ page }) => {
  await page.clock.install();
  await openGame(page, 'Contre-la-montre');
  await expect(page.getByRole('heading', { name: /60 secondes, 10 mots/ })).toBeVisible();
  await page.getByRole('button', { name: 'Partir' }).click();
  await expect(page.getByRole('timer')).toHaveText(/60 s/);
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(800);
  await page.getByRole('button', { name: 'Faux' }).click();
  await page.clock.runFor(800);
  await expect(page.locator('.rc-speed-score')).toContainText('/ 2');
  await page.clock.runFor(61_000);
  await expect(page.getByText(/sur 2 en 60 secondes/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
  await expect.poll(() => reviewedCount(page)).toBe(2);
});

test('téléphone : page du jeu et paires sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.goto('/espace/jeux/relier?as=eleve-parcours&reset=1');
  await expect(page.getByRole('button', { name: 'Jouer seul' })).toBeEnabled();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Jouer seul' }).click();
  await expect(page.getByRole('list', { name: 'Mots allemands' }).getByRole('button')).toHaveCount(5);
  expect(await overflow()).toBeLessThanOrEqual(0);
});
