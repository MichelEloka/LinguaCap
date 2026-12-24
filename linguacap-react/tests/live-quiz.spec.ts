import { expect as baseExpect, test, type Page } from '@playwright/test';

// Quiz en direct (EVO-122) et quiz partagés de l'école (EVO-126) sur le simulateur (`npm run dev:mock`) : bibliothèque,
// quiz de l'école et historique, éditeur avec génération par LinguaKlar et version dépassée (409), partie animée à 1440 px
// (salle d'attente, code et QR code, question, révélation, classement, podium, résultats) avec des élèves fictifs, écran
// du joueur à 390 px en thème sombre et au clavier (partie d'essai animée par le simulateur), bandeau et code inconnu.
// EVO-147 : tuiles lettrées A à D, réponse envoyée sans verdict, verdict en mots, barre d'onglets masquée pendant la
// partie sur téléphone, questions à revoir en fin de partie, élèves et raccourcis de l'animateur, résultats par élève
// (meilleure série, réponse à chaque question) et par question.
// Délais du simulateur divisés par 10 (`linguacap-live-speed`).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const SCHOOL_QUIZ = '00000000-0000-4000-8000-000000009a02';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('linguacap-live-speed', '10'));
});

test('professeur : mes quiz, quiz de l’école, badges et historique', async ({ page }) => {
  await page.goto('/espace/quiz?as=professeur&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Quiz en direct' })).toBeVisible();
  await expect(page.locator('.ws-nav a[href="/espace/quiz"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Les nombres de 1 à 20' })).toBeVisible();
  await expect(page.getByText('Quiz personnel').first()).toBeVisible();

  await page.getByRole('tab', { name: /Quiz de l’école/ }).click();
  const shared = page.locator('.lq-quiz').filter({ hasText: 'Au café : commander' });
  await expect(shared.getByText('Partagé avec l’école')).toBeVisible();
  await expect(shared.getByText('Proposé par LinguaKlar')).toBeVisible();
  await expect(shared.getByText(/Créé par Sophie Lambert · Modifié par Marie Weber le/)).toBeVisible();
  await expect(shared.getByRole('button', { name: 'Archiver' })).toBeVisible();

  await shared.getByRole('button', { name: 'Historique' }).click();
  const drawer = page.getByRole('dialog', { name: 'Historique' });
  await expect(drawer.getByText('Version 2 · Modifié')).toBeVisible();
  await expect(drawer.getByText(/Marie Weber · .* · questions/)).toBeVisible();
  await expect(drawer.getByText('Version 1 · Créé')).toBeVisible();
  await drawer.getByRole('button', { name: 'Fermer' }).click();

  await page.getByRole('tab', { name: 'Parties passées' }).click();
  const past = page.locator('.lq-game').filter({ hasText: 'Les nombres de 1 à 20' });
  await expect(past.getByText('Terminée')).toBeVisible();
  await past.getByRole('button', { name: 'Résultats' }).click();
  const results = page.getByRole('dialog', { name: /Résultats · Les nombres de 1 à 20/ });
  await expect(results.getByRole('cell', { name: 'Léa D.' })).toBeVisible();
  await expect(results.getByRole('cell', { name: '4 310' })).toBeVisible();
  // Réponse de chaque élève à chaque question (EVO-147) : meilleure série et marques, lues en mots.
  const lea = results.locator('tbody tr').filter({ hasText: 'Léa D.' });
  await expect(lea.getByText('Question 1 : bonne réponse')).toBeAttached();
  await expect(results.getByRole('columnheader', { name: 'Meilleure série' })).toBeVisible();
  await results.getByRole('radio', { name: 'Par question' }).click();
  await expect(results.getByText('Les questions les moins réussies d’abord.')).toBeVisible();
});

test('professeur : nouveau quiz, génération par LinguaKlar, enregistrement, version dépassée', async ({ page }) => {
  await page.goto('/espace/quiz?as=professeur&reset=1');
  await page.getByRole('link', { name: 'Nouveau quiz' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Nouveau quiz' })).toBeVisible();
  await page.getByLabel('Titre').fill('Au marché');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Question 1 : l’énoncé compte de 1 à 200 caractères.')).toBeVisible();

  const first = page.locator('.lq-edit-question').first();
  await first.getByLabel('Énoncé').fill('Que veut dire « der Apfel » ?');
  await first.getByRole('textbox', { name: 'Réponse 1' }).fill('la pomme');
  await first.getByRole('textbox', { name: 'Réponse 2' }).fill('la poire');
  await first.getByRole('button', { name: 'Ajouter une réponse' }).click();
  await first.getByRole('textbox', { name: 'Réponse 3' }).fill('le pain');
  await first.getByRole('checkbox', { name: 'Bonne réponse' }).first().check();
  await first.getByRole('checkbox', { name: 'Points doubles' }).check();

  await page.getByRole('button', { name: 'Générer avec LinguaKlar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Générer avec LinguaKlar' });
  await dialog.getByLabel('Nombre de questions').selectOption('5');
  await dialog.getByRole('button', { name: 'Proposer des questions' }).click();
  const proposals = dialog.getByRole('list', { name: 'Questions proposées' });
  await expect(proposals.getByRole('listitem')).toHaveCount(5);
  await expect(dialog.getByText('Les nombres')).toBeVisible();
  await proposals.getByRole('checkbox').first().uncheck();
  await dialog.getByRole('button', { name: 'Ajouter 4 questions' }).click();
  await expect(page.locator('.lq-edit-question')).toHaveCount(5);
  await expect(page.locator('.lq-edit-question').nth(1).getByText('Proposée par LinguaKlar')).toBeVisible();

  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page).toHaveURL(/\/espace\/quiz\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Modifier le quiz' })).toBeVisible();
  await expect(page.getByText(/Quiz de l’école · créé par Marie Weber · version 1/)).toBeVisible();

  // Version dépassée : un collègue enregistre le quiz de l'école pendant qu'il est ouvert.
  await page.goto(`/espace/quiz/${SCHOOL_QUIZ}`);
  await expect(page.getByLabel('Titre')).toHaveValue('Au café : commander');
  const status = await page.evaluate(async (id) => {
    const simulator = '/src/integration/mock-api.ts';
    const api = await import(simulator) as { mockRequest: (path: string, token?: string, options?: unknown) => Promise<unknown> };
    await api.mockRequest(`/live/quizzes/${id}`, 'mock-professeur', { method: 'PUT', body: { version: 2, title: 'Au café : commander un thé' } });
    return 'modifié';
  }, SCHOOL_QUIZ);
  expect(status).toBe('modifié');
  await page.getByLabel('Titre').fill('Au café : commander (révisé)');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Un autre professeur vient de modifier ce quiz : rechargez-le avant de l’enregistrer.')).toBeVisible();
  await page.getByRole('button', { name: 'Recharger le quiz' }).click();
  await expect(page.getByLabel('Titre')).toHaveValue('Au café : commander un thé');
});

test('professeur : partie animée à 1440 px, de la salle d’attente au podium', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/espace/quiz?as=professeur&reset=1');
  await page.locator('.lq-quiz').filter({ hasText: 'Les nombres de 1 à 20' }).getByRole('button', { name: 'Lancer' }).click();
  const launch = page.getByRole('dialog', { name: 'Lancer « Les nombres de 1 à 20 »' });
  await expect(launch.getByRole('radio', { name: /Classe B1 · objectif/ })).toBeChecked();
  await expect(launch.getByRole('radio', { name: /Toute l’école · École des Tilleuls/ })).toBeVisible();
  await launch.getByRole('button', { name: 'Lancer la partie' }).click();

  await expect(page).toHaveURL(/\/espace\/quiz\/partie\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Rejoignez la partie' })).toBeVisible();
  await expect(page.locator('.lq-code')).toHaveText(/^\d{3} \d{3}$/);
  await expect(page.getByRole('img', { name: 'QR code pour rejoindre la partie' })).toBeVisible();
  await expect(page.locator('.lq-url')).toContainText('/espace/quiz/rejoindre?code=');
  await expect(page.getByRole('heading', { name: '6 élèves sur 60' })).toBeVisible();
  await page.getByRole('button', { name: 'Retirer Nathan D.' }).click();
  await expect(page.getByRole('heading', { name: '5 élèves sur 60' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Commencer la partie' }).click();
  for (let index = 0; index < 4; index++) {
    await expect(page.locator('.lq-prompt')).toBeVisible();
    // Tuiles lettrées A à D (jamais de formes ni de couleurs vives) ; révélation automatique quand les cinq élèves ont
    // répondu : bonne réponse en mots et répartition.
    await expect(page.locator('.lq-tile-letter').first()).toHaveText('A');
    await expect(page.getByRole('button', { name: 'Afficher le classement' })).toBeVisible();
    await expect(page.getByText('Bonne réponse', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Répartition des réponses')).toBeVisible();
    await expect(page.locator('.lq-answered')).toHaveText('5 / 5 réponses');
    if (index === 0) {
      // Élèves de la partie à tout moment, en fenêtre.
      await page.getByRole('button', { name: 'Élèves (5)' }).click();
      const roster = page.getByRole('dialog', { name: 'Élèves de la partie' });
      await expect(roster.getByText('Retiré de la partie', { exact: true })).toBeVisible();
      await roster.getByRole('button', { name: 'Fermer' }).click();
      // Raccourci de l'animateur : → passe au classement.
      await page.keyboard.press('ArrowRight');
    } else {
      await page.getByRole('button', { name: 'Afficher le classement' }).click();
    }
    await expect(page.getByRole('heading', { name: 'Classement' })).toBeVisible();
    await expect(page.locator('.lq-board li')).toHaveCount(5);
    await page.getByRole('button', { name: index < 3 ? 'Question suivante' : 'Voir le podium' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Podium' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Podium' }).getByRole('listitem')).not.toHaveCount(0);
  await expect(page.getByText('Réussite moyenne')).toBeVisible();
  await page.getByRole('button', { name: 'Voir les résultats' }).click();
  const results = page.getByRole('dialog', { name: /Résultats · Les nombres de 1 à 20/ });
  await expect(results.getByRole('cell', { name: 'Retiré de la partie' })).toBeVisible();
  await expect(results.locator('tbody tr')).toHaveCount(6);
  await expect(results.getByRole('columnheader', { name: 'Meilleure série' })).toBeVisible();
  await results.getByRole('radio', { name: 'Par question' }).click();
  await expect(results.getByText('Comment dit-on « douze » en allemand ?')).toBeVisible();
});

test('élève : partie d’essai à 390 px, thème sombre et clavier', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('linguacap.theme', 'dark'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/quiz/rejoindre?as=eleve-parcours&reset=1');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('heading', { level: 1, name: 'Rejoindre un quiz' })).toBeVisible();
  await page.getByLabel('Code de la partie').fill('111 111');
  await page.getByRole('button', { name: 'Rejoindre' }).click();
  await expect(page.getByText('Aucune partie en cours ne porte ce code.')).toBeVisible();

  await page.getByLabel('Code de la partie').fill('482913');
  await page.getByRole('button', { name: 'Rejoindre' }).click();
  await expect(page).toHaveURL(/\/espace\/quiz\/jouer\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Vous êtes dans la partie !' })).toBeVisible();
  await expect(page.locator('.lq-player-name')).toHaveText('Nora L.');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Question 1 : « der Kaffee » → « le café », première réponse (touche 1).
  await expect(page.getByRole('heading', { name: 'Que veut dire « der Kaffee » ?' })).toBeVisible();
  await expect(page.locator('.lq-buttons .lq-tile')).toHaveCount(4);
  await expect(page.locator('.lq-buttons .lq-tile').first().locator('.lq-tile-letter')).toHaveText('A');
  await expect(page.getByRole('button', { name: 'le café' })).toHaveAttribute('aria-keyshortcuts', '1 A');
  await expect(page.getByRole('timer')).toHaveAccessibleName(/^\d+ secondes? restantes?$/);
  // En partie sur téléphone, la barre d'onglets laisse la place aux réponses.
  await expect(page.locator('.ws-tabbar')).toBeHidden();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.keyboard.press('1');
  await expect(page.getByRole('heading', { name: 'Juste !' })).toBeVisible();
  await expect(page.locator('.lq-points')).toContainText(/\+\d/);
  await expect(page.getByText(/^Vous êtes \d+(er|e) sur 4$/)).toBeVisible();

  // Question 2 : « die Tasse » (deuxième réponse), au toucher.
  await expect(page.getByRole('heading', { name: 'Quel est l’article de « Tasse » ?' })).toBeVisible();
  await page.getByRole('button', { name: 'die' }).click();
  await expect(page.getByRole('heading', { name: 'Juste !' })).toBeVisible();

  // Question 3 (vrai-faux) : mauvaise réponse exprès.
  await expect(page.getByRole('heading', { name: /Ich möchte einen Tee/ })).toBeVisible();
  await page.keyboard.press('2');
  await expect(page.getByRole('heading', { name: 'Mauvaise réponse' })).toBeVisible();
  await expect(page.locator('.lq-verdict')).toContainText('Bonne réponse : Vrai');
  await expect(page.locator('.lq-buttons .lq-tile.is-wrong')).toContainText('Votre réponse');

  await expect(page.getByRole('heading', { name: 'Partie terminée' })).toBeVisible();
  await expect(page.getByText(/^Vous finissez \d+(er|e) sur 4/)).toBeVisible();
  await expect(page.locator('.lq-end-stats')).toContainText('Meilleure série');
  await expect(page.locator('.lq-end-stats')).toContainText('2 / 3');
  // Fin de partie : la question manquée d'abord (votre réponse, la bonne), les justes ensuite.
  const review = page.getByRole('region', { name: 'Les questions de la partie' });
  const missed = review.locator('.lq-review-group.is-review li');
  await expect(missed).toHaveCount(1);
  await expect(missed).toContainText('Bonne réponse : Vrai');
  await expect(review.locator('.lq-review-group.is-right li')).toHaveCount(2);
  await expect(page.locator('.ws-tabbar')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('élève : bandeau « Quiz en direct » et lien du QR code', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('linguacap-mock-live', '1'));
  await page.goto('/espace/bibliotheque?as=eleve-parcours&reset=1');
  const banner = page.locator('.lq-banner');
  await expect(banner).toContainText('Quiz en direct · École des Tilleuls : Quiz d’essai : au café');
  await banner.getByRole('link', { name: 'Rejoindre' }).click();
  // Le lien porte le code : la partie est rejointe sans autre geste.
  await expect(page).toHaveURL(/\/espace\/quiz\/jouer\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: /Vous êtes dans la partie|Que veut dire/ })).toBeVisible();
  // Navigation dans l'application (le simulateur vit dans la page) : la partie rejointe se reprend.
  await page.locator('.ws-nav a[href="/espace/bibliotheque"]').click();
  await expect(page.locator('.lq-banner').getByRole('link', { name: 'Reprendre' })).toBeVisible();
});

test('390 px : bibliothèque, éditeur et écran de l’animateur sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/quiz?as=professeur&reset=1');
  await expect(page.getByRole('link', { name: 'Les nombres de 1 à 20' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('link', { name: 'Les nombres de 1 à 20' }).click();
  await expect(page.getByLabel('Titre')).toHaveValue('Les nombres de 1 à 20');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Lancer' }).click();
  await page.getByRole('dialog', { name: /Lancer/ }).getByRole('button', { name: 'Lancer la partie' }).click();
  await expect(page.getByRole('heading', { name: 'Rejoignez la partie' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
