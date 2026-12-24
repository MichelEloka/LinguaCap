import { expect as baseExpect, test, type Page } from '@playwright/test';
import {
  checkTyped, closeMeanings, editDistance, gameCards, gameUnavailable, listeningChoices, meaningWords, nextPairsRound, speedDecoys, speedPrompt,
  translationKey,
} from '../src/features/cards/card-games';
import type { ReviewCard } from '../src/integration/cards';

// Jeux de cartes (EVO-068) sur le simulateur (`npm run dev:mock`, port 5191) : règles (faces exercées, correction écrite,
// manches de paires, propositions d'écoute, traductions fausses sûres de Contre-la-montre) puis chaque jeu, seul avec les
// cartes du jour, depuis sa page dans « Jeux » (EVO-154 : réponses enregistrées comme des révisions, bilan ; anciennes
// adresses de « Mes cartes » redirigées), et 390 px sans débordement. EVO-147 : Relier les mots et Contre-la-montre
// refaits (traits et numéros des paires, clavier et annonces, verdict bref, deuxième chance, fin commune avec la liste des
// mots). Nora (élève en parcours) a dix cartes nouvelles du jour sur « a1-hallo » : la face « sens » de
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

  test('Relier les mots : deux traductions proches vont dans des manches différentes quand c’est possible', () => {
    const hallo = card('Hallo!', 'Salut ! Bonjour !');
    const tschuess = card('Tschüs!', 'Salut ! (pour partir)');
    const others = [card('kommen', 'venir'), card('Name', 'le nom', { article: 'der' }), card('Land', 'le pays', { article: 'das' }),
      card('wohnen', 'habiter')];
    const apart = nextPairsRound([hallo, tschuess, ...others]);
    expect(apart.round.map((item) => item.word)).toEqual(['Hallo!', 'kommen', 'Name', 'Land', 'wohnen']);
    expect(apart.rest.map((item) => item.word)).toEqual(['Tschüs!']);
    // Pas assez d'autres cartes : la manche se complète plutôt que de laisser une paire seule.
    const filled = nextPairsRound([hallo, tschuess, others[0]]);
    expect(filled.round.map((item) => item.word)).toEqual(['Hallo!', 'kommen', 'Tschüs!']);
    expect(filled.rest).toEqual([]);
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

  test('contre-la-montre : traductions fausses sûres (jamais un sens proche) et vraisemblables', () => {
    // Sens proches : même traduction, mot porteur de sens en commun, même racine (français ou anglais).
    expect(meaningWords('Salut ! (pour partir)')).toEqual(['salut', 'partir']);
    expect(meaningWords('l’école')).toEqual(['école']);
    expect(closeMeanings({ translation: 'Salut ! Bonjour !' }, { translation: 'Salut ! (pour partir)' })).toBe(true);
    expect(closeMeanings({ translation: 'Salut ! Bonjour !' }, { translation: 'Bonjour ! (le matin)' })).toBe(true);
    expect(closeMeanings({ translation: 'le soir' }, { translation: 'la soirée' })).toBe(true);
    expect(closeMeanings({ translation: 'le soir', translationEn: 'evening' }, { translation: 'le dîner', translationEn: 'evening meal' })).toBe(true);
    expect(closeMeanings({ translation: 'venir' }, { translation: 'habiter' })).toBe(false);
    expect(closeMeanings({ translation: 'le nom' }, { translation: 'le pays' })).toBe(false);

    const hund = card('Hund', 'le chien', { article: 'der', partOfSpeech: 'noun', translationEn: 'dog' });
    const pool = [hund, card('Katze', 'le chat', { article: 'die', partOfSpeech: 'noun', translationEn: 'cat' }),
      card('Tisch', 'la table', { article: 'der', partOfSpeech: 'noun', translationEn: 'table' }),
      card('gehen', 'aller', { partOfSpeech: 'verb', translationEn: 'to go' }),
      card('Hund', 'le cabot', { article: 'der', partOfSpeech: 'noun' }),
      card('Hündchen', 'le petit chien', { article: 'das', partOfSpeech: 'noun' }),
      card('Bank', 'la banque', { article: 'die', partOfSpeech: 'noun' })];
    // Ni le même mot allemand (homographe), ni un sens proche ; d'abord même nature et même genre, puis même nature.
    expect(speedDecoys(hund, pool).map((item) => item.word)).toEqual(['Tisch', 'Katze', 'Bank', 'gehen']);
    // En anglais : seulement des traductions anglaises (une française trahirait la réponse).
    expect(speedDecoys(hund, pool, true).map((item) => item.word)).toEqual(['Tisch', 'Katze', 'gehen']);
    // Tirée parmi les trois plus vraisemblables, sans reprendre la carte montrée juste avant.
    expect(speedPrompt(hund, pool, () => .99)).toMatchObject({ truth: false, cardId: pool[6].id });
    expect(speedPrompt(hund, pool, () => .6, { previous: pool[2].id })).toMatchObject({ truth: false, cardId: pool[6].id });
    const sequence = (...values: number[]) => { let at = 0; return () => values[at++ % values.length]; };
    expect(speedPrompt(hund, pool, sequence(.9, .1), { previous: pool[2].id })).toMatchObject({ truth: false, cardId: pool[1].id });
    // Aucune traduction fausse sûre : la paire est juste.
    expect(speedPrompt(hund, [hund, pool[4], pool[5]], () => .99)).toMatchObject({ truth: true, cardId: hund.id });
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

test('Relier les mots : une erreur fait revoir le mot (« Difficile » pour la traduction confondue), chaque paire trouvée est une révision', async ({ page }) => {
  await openGame(page, 'Relier les mots');
  const translations = new Map((await noraCards(page)).map((item) => [item.snapshot.word, item.snapshot.translation]));
  await expect(page.getByRole('heading', { name: 'Relier les mots', level: 1 })).toBeVisible();
  const german = page.getByRole('list', { name: 'Mots allemands' }).getByRole('button');
  const french = page.getByRole('list', { name: 'Traductions' }).getByRole('button');
  await expect(german).toHaveCount(5);

  await expect(page.locator('.cg-match')).toContainText('0 point');
  // Mauvaise paire : les deux fiches marquées d'une croix et reliées d'un trait pointillé, rien n'est enregistré.
  const firstWord = ((await german.first().textContent())?.trim() ?? '').replace(/^(der|die|das) /, '');
  const shown = await french.allTextContents();
  const wrongTranslation = shown.map((text) => text.trim()).find((text) => text !== translations.get(firstWord)) as string;
  await german.first().click();
  await expect(german.first()).toHaveAttribute('aria-pressed', 'true');
  await french.filter({ hasText: wrongTranslation }).click();
  await expect(page.locator('.cg-match-card.is-wrong')).toHaveCount(2);
  await expect(page.locator('.cg-match-link.is-wrong')).toHaveCount(1);
  await expect(page.locator('.cg-verdict')).toContainText(`${firstWord} ≠ ${wrongTranslation}`);
  await expect(page.locator('.cg-match')).toContainText('1 erreur');
  expect(await reviewedCount(page)).toBe(0);
  await expect(page.locator('.cg-match-card.is-wrong')).toHaveCount(0);

  // Deux manches de cinq paires.
  for (const round of [1, 2]) {
    await expect(page.locator('.cg-round')).toHaveText(`Manche ${round} sur 2`);
    for (let index = 0; index < 5; index++) {
      const word = ((await german.nth(index).textContent())?.trim() ?? '').replace(/^(der|die|das) /, '');
      await german.nth(index).click();
      await french.filter({ hasText: translations.get(word) as string }).click();
      await expect(german.nth(index)).toBeDisabled();
      // Paire trouvée : un trait la relie, son numéro est des deux côtés.
      await expect(page.locator('.cg-match-link.is-match')).toHaveCount(index + 1);
      await expect(german.nth(index).locator('.cg-match-mark b')).toHaveText(String(index + 1));
    }
  }
  // Fin commune des jeux : score du serveur (10 par mot relié du premier coup), série, cartes révisées, mots de la partie.
  await expect(page.getByRole('heading', { name: 'Relier les mots : partie terminée' })).toBeVisible();
  await expect(page.locator('.gm-over-score')).toHaveText('90 / 100 points');
  await expect(page.getByText('9 sur 10 réussis')).toBeVisible();
  await expect(page.getByText('Meilleure série : 9 d’affilée')).toBeVisible();
  await expect(page.getByText(/10 cartes révisées · 90\s%\sde réussite/)).toBeVisible();
  const missed = page.getByRole('list', { name: 'À revoir' });
  await expect(missed.getByRole('listitem')).toHaveCount(1);
  await expect(missed).toContainText(firstWord);
  await expect(missed).toContainText(`Relié d’abord à ${wrongTranslation}`);
  await expect(page.getByRole('button', { name: 'Afficher les 9 mots justes' })).toBeVisible();
  // (Partie jouée par le robot en quelques millisecondes : « trop rapide », pas de défi à proposer ; les classements restent.)
  await expect(page.getByRole('link', { name: 'Classements' })).toHaveAttribute('href', '/espace/jeux/classements?jeu=match');
  await expect.poll(() => reviewedCount(page)).toBe(10);
  // Le mot relié d'abord à une autre traduction : « À revoir » ; la traduction confondue : « Difficile » ; les huit autres : « Bien ».
  const grades = await noraGrades(page);
  expect(grades.filter((grade) => grade === 'again')).toHaveLength(1);
  expect(grades.filter((grade) => grade === 'hard')).toHaveLength(1);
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

test('Contre-la-montre : la partie part tout de suite, vrai ou faux au clavier, dernières secondes, fin commune', async ({ page }) => {
  await page.clock.install();
  await openGame(page, 'Contre-la-montre');
  // Pas d'écran « Partir » : la page du jeu sert de départ, le chrono tourne.
  await expect(page.getByRole('timer')).toHaveText(/60\s*s/);
  await expect(page.getByRole('button', { name: 'Partir' })).toHaveCount(0);
  await expect(page.locator('.cg-verdict')).toHaveText('+10 par bonne réponse · −5 par erreur');
  await page.clock.runFor(400);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.cg-verdict-chip')).toBeVisible();
  await page.clock.runFor(400);
  await page.getByRole('button', { name: 'Faux' }).click();
  await page.clock.runFor(400);
  const answered = await page.locator('.cg-stats .cg-stat').nth(1).locator('strong').textContent()
    .then(async (right) => Number(right) + Number(await page.locator('.cg-stats .cg-stat').nth(2).locator('strong').textContent()));
  expect(answered).toBe(2);
  // Dix dernières secondes : chrono et barre au rouge.
  await page.clock.runFor(50_000);
  await expect(page.locator('.cg-speed')).toHaveClass(/is-low/);
  await expect(page.locator('.cg-speed-clock')).toHaveClass(/is-low/);
  await page.clock.runFor(11_000);
  await expect(page.getByRole('heading', { name: 'Contre-la-montre : partie terminée' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Les mots de la partie' })).toBeVisible();
  await expect.poll(() => reviewedCount(page)).toBe(2);
});

test('Contre-la-montre : une carte manquée revient trois cartes plus loin, deuxième chance à +5, liste de la fin', async ({ page }) => {
  // Tirage figé : toutes les paires montrées sont justes (la part des paires justes est tirée au hasard).
  await page.addInitScript(() => { Math.random = () => .1; });
  await page.clock.install();
  await openGame(page, 'Contre-la-montre');
  const words = async () => ((await page.locator('.cg-speed-de strong').textContent()) ?? '').trim();
  const first = await words();
  await page.clock.runFor(400);
  await page.getByRole('button', { name: 'Faux' }).click();
  await expect(page.locator('.cg-verdict-chip.is-wrong')).toContainText(`C’était vrai : ${first}`);
  await expect(page.locator('.cg-verdict-chip.is-wrong')).toContainText('−5');
  for (let turn = 0; turn < 3; turn++) {
    await page.clock.runFor(400);
    expect(await words()).not.toBe(first);
    await page.getByRole('button', { name: 'Vrai' }).click();
  }
  // Retour de la carte manquée : « Deuxième chance · +5 ».
  await expect(page.locator('.cg-again')).toHaveText('Deuxième chance · +5');
  expect(await words()).toBe(first);
  await page.clock.runFor(400);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.cg-verdict-chip.is-right')).toContainText('retrouvé · +5');
  await expect(page.locator('.cg-pill').first()).toContainText('4');
  await expect(page.locator('.cg-stats')).toContainText('30');
  await page.getByRole('button', { name: 'Terminer' }).click();
  // Score du serveur : −5 + 3 × 10 + 5 ; la carte reste à revoir, retrouvée ensuite.
  await expect(page.locator('.gm-over-score')).toHaveText('30 / 100 points');
  await expect(page.getByText('3 sur 4 réussis')).toBeVisible();
  await expect(page.getByText('Meilleure série : 4 d’affilée')).toBeVisible();
  const missed = page.getByRole('list', { name: 'À revoir' });
  await expect(missed).toContainText(first);
  await expect(missed).toContainText('Vous avez dit Faux à la bonne traduction');
  await expect(missed).toContainText('Retrouvé ensuite : +5');
  // Révisions : une par réponse (la carte revenue compte une deuxième fois, « Bien » cette fois).
  await expect.poll(() => reviewedCount(page)).toBe(5);
  const grades = await noraGrades(page);
  expect(grades.filter((grade) => grade === 'again')).toHaveLength(1);
  expect(grades.filter((grade) => grade === 'good')).toHaveLength(4);
});

test('Relier les mots au clavier : flèches, Entrée, Échap, annonces au lecteur d’écran', async ({ page }) => {
  await openGame(page, 'Relier les mots');
  const translations = new Map((await noraCards(page)).map((item) => [item.snapshot.word, item.snapshot.translation]));
  const german = page.getByRole('list', { name: 'Mots allemands' }).getByRole('button');
  const french = page.getByRole('list', { name: 'Traductions' }).getByRole('button');
  const live = page.locator('.cg-match .sr-only[aria-live="polite"]');
  const focusedText = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  const focusedList = () => page.evaluate(() => document.activeElement?.closest('ul')?.getAttribute('aria-label') ?? null);
  await german.first().focus();
  // Échap annule un choix.
  await page.keyboard.press('Enter');
  await expect(german.first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(german.first()).toHaveAttribute('aria-pressed', 'false');
  await expect(live).toHaveText('Choix annulé.');
  await german.first().focus();
  for (let pair = 0; pair < 5; pair++) {
    const word = (await focusedText()).replace(/^(der|die|das)\s*/, '');
    await page.keyboard.press('Enter');
    await expect(live).toContainText('choisissez sa traduction');
    await expect.poll(focusedList).toBe('Traductions');
    // Le focus est passé dans la colonne des traductions : flèches jusqu'à la bonne.
    const texts = (await french.allTextContents()).map((text) => text.trim());
    const target = texts.findIndex((text) => text === translations.get(word));
    for (let step = 0; step < 8 && (await focusedText()) !== texts[target]; step++) {
      const at = texts.indexOf(await focusedText());
      await page.keyboard.press(at < target ? 'ArrowDown' : 'ArrowUp');
    }
    expect(await focusedText()).toBe(texts[target]);
    await page.keyboard.press('Enter');
    await expect(live).toContainText(pair < 4 ? 'Bonne paire' : 'Manche 1 finie : 5 sur 5 du premier coup. Manche 2 sur 2.');
    if (pair < 4) await expect.poll(focusedList).toBe('Mots allemands');
  }
  await expect(page.locator('.cg-round')).toHaveText('Manche 2 sur 2');
  // Nouvelle manche : le focus revient sur le premier mot allemand.
  await expect.poll(focusedList).toBe('Mots allemands');
  await expect.poll(() => reviewedCount(page)).toBe(5);
  expect((await noraGrades(page)).every((grade) => grade === 'good')).toBe(true);
});

test('téléphone : page du jeu, deux colonnes de paires et Vrai ou Faux sans débordement, barre du bas cachée', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.goto('/espace/jeux/relier?as=eleve-parcours&reset=1');
  await expect(page.getByRole('button', { name: 'Jouer seul' })).toBeEnabled();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Jouer seul' }).click();
  await expect(page.getByRole('list', { name: 'Mots allemands' }).getByRole('button')).toHaveCount(5);
  expect(await overflow()).toBeLessThanOrEqual(0);
  // Les deux colonnes restent côte à côte.
  const [left, right] = await Promise.all(['Mots allemands', 'Traductions'].map((name) => page.getByRole('list', { name }).boundingBox()));
  expect((right?.x ?? 0)).toBeGreaterThan((left?.x ?? 0) + (left?.width ?? 0));
  await expect(page.locator('.ws-tabbar')).toBeHidden();

  await page.goto('/espace/jeux/contre-la-montre?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Jouer seul' }).click();
  const yes = page.getByRole('button', { name: 'Vrai' });
  await expect(yes).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await expect(page.locator('.ws-tabbar')).toBeHidden();
  // Les deux boutons tiennent dans l'écran, sans défiler, à portée du pouce.
  const box = await yes.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(844);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(64);
});

/** Interface en anglais (préférences de Nora), avant d'ouvrir un jeu sans `reset`. */
async function toEnglish(page: Page) {
  await page.goto('/espace/profil?onglet=preferences&as=eleve-parcours&reset=1');
  await page.getByRole('radiogroup', { name: 'Langue de l’interface' }).getByRole('radio', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
}

test('interface en anglais : Relier les mots traduit (consigne, manches, compteurs, verdicts, liste de la fin), mots allemands gardés', async ({ page }) => {
  await toEnglish(page);

  // Relier les mots : traductions anglaises, consigne et compteurs traduits, verdict d'une mauvaise paire.
  await page.goto('/espace/jeux/relier');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Play solo' }).click();
  const cards = await page.evaluate((learner) => {
    const mock = (window as unknown as { linguacapMock: { state: () => { extensions: { cards: { cards: (MockCard & { snapshot: { translationEn?: string | null } })[] } } } } }).linguacapMock;
    return mock.state().extensions.cards.cards.filter((item) => item.learnerId === learner);
  }, NORA);
  const english = new Map(cards.map((item) => [item.snapshot.word, item.snapshot.translationEn ?? item.snapshot.translation]));
  const german = page.getByRole('list', { name: 'German words' }).getByRole('button');
  const translated = page.getByRole('list', { name: 'Translations' }).getByRole('button');
  await expect(german).toHaveCount(5);
  await expect(page.locator('.cg-round')).toHaveText('Round 1 of 2');
  await expect(page.locator('.cg-verdict')).toHaveText('Tap a word, then its translation · 10 points on the first try');
  const firstWord = ((await german.first().textContent())?.trim() ?? '').replace(/^(der|die|das) /, '');
  const shown = (await translated.allTextContents()).map((text) => text.trim());
  expect(shown.every((text) => [...english.values()].some((value) => text.includes(value)))).toBe(true);
  const wrong = shown.find((text) => !text.includes(english.get(firstWord) as string)) as string;
  await german.first().click();
  await expect(page.locator('.cg-verdict')).toHaveText('Choose its translation.');
  await translated.filter({ hasText: wrong }).click();
  await expect(page.locator('.cg-match')).toContainText('1 error');
  await expect(page.locator('.cg-match-card.is-wrong')).toHaveCount(0);
  for (const round of [1, 2]) {
    await expect(page.locator('.cg-round')).toHaveText(`Round ${round} of 2`);
    for (let index = 0; index < 5; index++) {
      const word = ((await german.nth(index).textContent())?.trim() ?? '').replace(/^(der|die|das) /, '');
      await german.nth(index).click();
      await translated.filter({ hasText: english.get(word) as string }).click();
      await expect(german.nth(index)).toBeDisabled();
    }
  }
  await expect(page.getByRole('heading', { name: 'Link the words: game over' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Words of the game' })).toBeVisible();
  const missed = page.getByRole('list', { name: 'To review' });
  await expect(missed).toContainText(firstWord);
  await expect(missed).toContainText(`First matched with ${wrong}`);
});

test('interface en anglais : Contre-la-montre traduit (Vrai et Faux, compteurs, verdict), rien de français dans le plateau', async ({ page }) => {
  await toEnglish(page);
  await page.goto('/espace/jeux/contre-la-montre');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Play solo' }).click();
  await expect(page.getByRole('button', { name: 'True' })).toBeVisible();
  await expect(page.locator('.cg-verdict')).toHaveText('+10 per correct answer · −5 per mistake');
  // (Un appui dans les 260 ms qui suivent l'arrivée d'une carte est ignoré : double appui.)
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'True' }).click();
  await expect(page.locator('.cg-verdict-chip')).toBeVisible();
  await expect(page.locator('.cg-verdict-chip')).toContainText(/It was true:|No:|=|≠/);
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'False' }).click();
  await expect(page.locator('.cg-stats')).toContainText(/correct/);
  await expect(page.locator('.cg-speed')).not.toContainText(/justes?|erreurs?|restantes?|Vrai|Faux/);
  await expect(page.locator('.rc-counts')).toContainText('left');
});
