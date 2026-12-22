import { expect as baseExpect, test, type Page } from '@playwright/test';

// Banques de questions des quiz LinguaKlar (EVO-156) sur le simulateur (`npm run dev:mock`) : cartes par niveau, droit
// « Quiz LinguaKlar », historique et retour à une version, brouillon créé puis question ajoutée et enregistrée, nouvelle
// version publiée depuis la version en cours, lecture seule d'une version publiée, import d'un fichier (essai à blanc,
// publication, brouillon de l'éditeur protégé, fichier mal formé), origine des questions dans l'aperçu d'un quiz, 390 px
// en thème sombre. Banques du simulateur : A1 version 1 retirée et 2 publiée (34 questions), A2 version 1 publiée,
// B1 brouillon de 12 questions (éditeur), B2 sans banque.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const levelCard = (page: Page, code: string) => page.locator('.qb-level').filter({ has: page.getByRole('heading', { name: `Niveau ${code}`, exact: true }) });
const toast = (page: Page, text: string | RegExp) => page.locator('.kit-toast').filter({ hasText: text });

const THEMES = ['vocabulaire', 'genre', 'grammaire', 'conjugaison', 'expressions', 'culture'];
/** Banque d'essai au format 1 : additions et vrai-faux sur les nombres (une question sur cinq), tous les thèmes. */
function bankFile(levelId: string, count: number) {
  return {
    format: 1, levelId, title: `Banque d’essai ${levelId.toUpperCase()}`, courseShare: 20, note: 'Import de la recette.',
    questions: Array.from({ length: count }, (_, index) => {
      const number = index + 1;
      const base = { id: `essai-${number}`, theme: THEMES[index % THEMES.length], explanation: 'Question de la recette.' };
      return index % 5 === 4
        ? { ...base, kind: 'true_false', difficulty: 1, prompt: `Essai ${number} : ce nombre est ${number % 2 ? 'impair' : 'pair'}.`, answer: true }
        : { ...base, kind: 'choice', difficulty: 2, prompt: `Essai ${number} : combien font ${number} et un ?`,
          options: [{ id: 'a', label: String(number + 1), correct: true }, { id: 'b', label: String(number + 2), correct: false },
            { id: 'c', label: String(number + 3), correct: false }] };
    }),
  };
}
const jsonFile = (name: string, content: unknown) => ({
  name, mimeType: 'application/json', buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)),
});

test('banques par niveau, historique et retour à une version ; administrateur sans le droit', async ({ page }) => {
  await page.goto('/espace/quiz-linguaklar?as=supra-admin&reset=1');
  await page.getByRole('link', { name: 'Banques de questions' }).click();
  await expect(page).toHaveURL(/\/espace\/quiz-linguaklar\/banques$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Banques de questions' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Banques par niveau' }).locator(':scope > li')).toHaveCount(4);
  await expect(levelCard(page, 'A1').getByText('Version 2 publiée')).toBeVisible();
  await expect(levelCard(page, 'A1')).toContainText('34');
  await expect(levelCard(page, 'A2').getByText('Version 1 publiée')).toBeVisible();
  await expect(levelCard(page, 'B1').getByText('Brouillon seulement')).toBeVisible();
  await expect(levelCard(page, 'B1').getByRole('button', { name: 'Reprendre le brouillon' })).toBeVisible();
  await expect(levelCard(page, 'B2').getByText('Sans banque')).toBeVisible();
  await expect(levelCard(page, 'B2').getByRole('button', { name: 'Créer la banque' })).toBeVisible();

  await levelCard(page, 'A1').getByRole('button', { name: 'Historique (2)' }).click();
  const history = page.getByRole('dialog', { name: 'Historique · niveau A1' });
  const first = history.getByRole('listitem').filter({ hasText: 'Version 1' });
  await expect(first.getByText('Retirée', { exact: true })).toBeVisible();
  await expect(history.getByRole('listitem').filter({ hasText: 'Version 2' }).getByText('Publiée', { exact: true })).toBeVisible();
  await first.getByRole('button', { name: 'Revenir à cette version' }).click();
  const confirm = page.getByRole('dialog', { name: 'Revenir à la version 1 ?' });
  await expect(confirm).toContainText('Sa copie exacte (31 questions) est publiée aussitôt sous un nouveau numéro');
  await confirm.getByRole('button', { name: 'Revenir à cette version' }).click();
  await expect(toast(page, 'Version 1 rétablie : elle est publiée sous le numéro 3.')).toBeVisible();
  await expect(levelCard(page, 'A1').getByText('Version 3 publiée')).toBeVisible();
  await levelCard(page, 'A1').getByRole('button', { name: 'Historique (3)' }).click();
  await expect(page.getByRole('dialog', { name: 'Historique · niveau A1' }).getByText(/31 questions · retour à la version 1/)).toBeVisible();

  // Administrateur sans le droit « Quiz LinguaKlar » : ni page des quiz, ni banques.
  await page.goto('/espace?as=admin&reset=1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/espace/quiz-linguaklar/banques');
  await expect(page).toHaveURL(/\/espace$/);
});

test('éditeur : banque créée pour un niveau sans banque, question ajoutée puis enregistrée, publication bloquée sous 30 questions', async ({ page }) => {
  await page.goto('/espace/quiz-linguaklar/banques?as=supra-admin&reset=1');
  await levelCard(page, 'B2').getByRole('button', { name: 'Créer la banque' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Niveau B2 · version 1' })).toBeVisible();
  await expect(page.getByText('Aucune question pour l’instant')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publier', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'Ajouter une question' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Nouvelle question' });
  await expect(drawer).toContainText('identifiant b2-voc-001');
  await drawer.getByLabel('Énoncé', { exact: true }).fill('Que veut dire « die Gelassenheit » ?');
  await drawer.getByLabel('Réponse A', { exact: true }).fill('le calme');
  await drawer.getByLabel('Réponse B', { exact: true }).fill('la colère');
  await drawer.getByLabel('Réponse C', { exact: true }).fill('la fatigue');
  // Deux réponses identiques : signalé dans la fiche, comme au catalogue.
  await drawer.getByLabel('Réponse D', { exact: true }).fill('la fatigue');
  await expect(drawer.getByText('Question 1 : deux réponses sont identiques.')).toBeVisible();
  await drawer.getByLabel('Réponse D', { exact: true }).fill('la hâte');
  await expect(drawer.getByText('Question 1 : deux réponses sont identiques.')).toHaveCount(0);
  await expect(drawer.getByText('Question 1 : ajoutez une explication, montrée après la réponse.')).toBeVisible();
  await drawer.getByLabel('Explication', { exact: true }).fill('Gelassenheit : le calme intérieur, la sérénité.');
  await expect(drawer.getByRole('region', { name: 'Aperçu dans le quiz' })).toContainText('le calme');
  await drawer.getByRole('button', { name: 'Ajouter au brouillon' }).click();
  await expect(toast(page, 'Question ajoutée au brouillon (pensez à enregistrer).')).toBeVisible();
  await expect(page.getByText('Modifications non enregistrées · Ctrl + S pour enregistrer')).toBeVisible();
  await expect(page.locator('.qb-question')).toHaveCount(1);
  await expect(page.locator('.qb-question').first()).toContainText('Réponse : le calme');
  await expect(page.getByRole('complementary', { name: 'Contrôles de la banque' }))
    .toContainText('Une banque publiée compte 30 questions au moins (1 pour l’instant).');
  await expect(page.getByRole('button', { name: 'Publier', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(toast(page, 'Brouillon enregistré. Vous pourrez le reprendre plus tard.')).toBeVisible();
  await expect(page.getByText(/^Brouillon enregistré le /)).toBeVisible();
  await page.getByRole('link', { name: 'Banques de questions' }).click();
  await expect(levelCard(page, 'B2').getByText('Brouillon seulement')).toBeVisible();
  await expect(levelCard(page, 'B2')).toContainText('Le brouillon compte 1 question ; une banque se publie à partir de 30 questions.');

  // Brouillon abandonné : le niveau revient sans banque.
  await levelCard(page, 'B2').getByRole('button', { name: 'Reprendre le brouillon' }).click();
  await page.getByRole('button', { name: 'Abandonner le brouillon' }).click();
  await page.getByRole('dialog', { name: 'Abandonner ce brouillon ?' }).getByRole('button', { name: 'Abandonner le brouillon' }).click();
  await expect(toast(page, 'Brouillon abandonné : la version publiée reste celle des quiz.')).toBeVisible();
  await expect(levelCard(page, 'B2').getByText('Sans banque')).toBeVisible();
});

test('éditeur : nouvelle version publiée depuis la version en cours, puis lue sans pouvoir la modifier', async ({ page }) => {
  await page.goto('/espace/quiz-linguaklar/banques?as=supra-admin&reset=1');
  await levelCard(page, 'A1').getByRole('button', { name: 'Modifier la banque' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Niveau A1 · version 3' })).toBeVisible();
  const side = page.getByRole('complementary', { name: 'Contrôles de la banque' });
  await expect(side).toContainText('Identique à la version publiée 2.');

  await page.locator('.qb-question').first().click();
  const drawer = page.getByRole('dialog', { name: 'Question 1' });
  await expect(drawer.getByLabel('Énoncé', { exact: true })).toHaveValue(/der Apfel/);
  await drawer.getByLabel('Explication', { exact: true }).fill('Der Apfel : la pomme, nom masculin ; au pluriel, die Äpfel.');
  await drawer.getByRole('button', { name: 'Appliquer' }).click();
  await expect(toast(page, 'Question modifiée dans le brouillon (pensez à enregistrer).')).toBeVisible();
  await expect(page.locator('.qb-question').first().getByText('Modifiée')).toBeVisible();
  await expect(side).toContainText(/Par rapport à la version 2 : 0 question ajoutée, 1 modifiée, 0 retirée\./);

  await page.keyboard.press('Control+s');
  await expect(toast(page, 'Brouillon enregistré : il est prêt à être publié.')).toBeVisible();
  await page.getByRole('button', { name: 'Publier', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Publier la version 3 ?' });
  await expect(confirm).toContainText('tireront ces 34 questions ; la version 2 passe dans l’historique');
  await confirm.getByRole('button', { name: 'Publier', exact: true }).click();
  await expect(toast(page, 'Version 3 publiée : les prochains quiz du niveau A1 la tirent.')).toBeVisible();

  // Version publiée : lecture seule (ni enregistrement, ni ajout), fiche d'une question en aperçu.
  const hero = page.getByRole('region', { name: 'Niveau A1 · version 3' });
  await expect(hero.getByText('Publiée', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nouveau brouillon à partir de cette version' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enregistrer' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ajouter une question' })).toHaveCount(0);
  await page.locator('.qb-question').first().click();
  const reading = page.getByRole('dialog', { name: 'Question 1' });
  await expect(reading.getByRole('region', { name: 'Aperçu dans le quiz' })).toContainText('Der Apfel : la pomme, nom masculin');
  await expect(reading.getByRole('button', { name: 'Appliquer' })).toHaveCount(0);
  await reading.getByRole('button', { name: 'Fermer' }).last().click();

  await page.getByRole('link', { name: 'Banques de questions' }).click();
  await expect(levelCard(page, 'A1').getByText('Version 3 publiée')).toBeVisible();
  await expect(levelCard(page, 'A1').getByRole('button', { name: 'Historique (3)' })).toBeVisible();
});

test('import : fichier vérifié à blanc puis publié ; brouillon de l’éditeur remplacé sur demande ; fichiers refusés', async ({ page }) => {
  await page.goto('/espace/quiz-linguaklar/banques?as=supra-admin&reset=1');
  await page.getByRole('button', { name: 'Importer un fichier' }).click();
  let drawer = page.getByRole('dialog', { name: 'Importer une banque de questions' });
  const input = () => drawer.locator('input[type="file"]');

  // Fichier illisible, puis mal formé : rien n'est envoyé au catalogue.
  await input().setInputFiles(jsonFile('banque.json', '{ pas du JSON'));
  await expect(drawer.getByText('Fichier illisible : un document JSON au format 1 est attendu.')).toBeVisible();
  await input().setInputFiles(jsonFile('banque.json', { levelId: 'b2', questions: [{ id: 'Q1', kind: 'choice', theme: 'sport' }] }));
  await expect(drawer.getByRole('alert')).toContainText('Fichier mal formé : 3 erreurs à corriger');
  await expect(drawer.getByRole('alert')).toContainText('Question 1 (Q1) : thème inconnu');
  await expect(drawer.getByRole('button', { name: 'Vérifier l’import' })).toBeDisabled();

  // Banque B2 complète : essai à blanc, puis publication.
  await input().setInputFiles(jsonFile('b2.json', bankFile('b2', 32)));
  await expect(drawer.locator('.qb-import-facts')).toContainText('Banque d’essai B2');
  await drawer.getByRole('switch', { name: /^Publier si la banque est complète/ }).check();
  await drawer.getByRole('button', { name: 'Vérifier l’import' }).click();
  const trial = drawer.getByRole('region', { name: 'Résultat de la vérification' });
  await expect(trial).toContainText('Vérification réussie');
  await expect(trial).toContainText('La banque B2 serait enregistrée et publiée (32 questions).');
  await expect(trial).toContainText('Rien ne bloque la publication.');
  await drawer.getByRole('button', { name: 'Importer et publier' }).click();
  await expect(toast(page, 'Banque B2 : version 1 publiée (32 questions).')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Niveau B2 · version 1' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Niveau B2 · version 1' }).getByText('Publiée', { exact: true })).toBeVisible();

  // Le même fichier une seconde fois : rien à importer.
  await page.getByRole('link', { name: 'Banques de questions' }).click();
  await expect(levelCard(page, 'B2').getByText('Version 1 publiée')).toBeVisible();
  await page.getByRole('button', { name: 'Importer un fichier' }).click();
  drawer = page.getByRole('dialog', { name: 'Importer une banque de questions' });
  await input().setInputFiles(jsonFile('b2.json', bankFile('b2', 32)));
  await drawer.getByRole('button', { name: 'Vérifier l’import' }).click();
  await expect(drawer.getByRole('region', { name: 'Résultat de la vérification' })).toContainText('Banque B2 identique à la version publiée 1 : rien à faire.');
  await expect(drawer.getByRole('button', { name: 'Importer en brouillon' })).toBeDisabled();

  // B1 : le brouillon de l'éditeur n'est remplacé que si on le demande.
  await input().setInputFiles(jsonFile('b1.json', bankFile('b1', 31)));
  await drawer.getByRole('button', { name: 'Vérifier l’import' }).click();
  await expect(drawer.getByText('Brouillon en cours dans l’éditeur')).toBeVisible();
  await expect(drawer.getByText(/Un brouillon modifié dans l’éditeur existe pour ce niveau/)).toBeVisible();
  await drawer.getByRole('checkbox', { name: /^Remplacer ce brouillon par le fichier/ }).check();
  await expect(drawer.getByRole('region', { name: 'Résultat de la vérification' })).toContainText('La banque B1 serait enregistrée en brouillon (31 questions).');
  await drawer.getByRole('button', { name: 'Importer en brouillon' }).click();
  await expect(toast(page, 'Banque B1 enregistrée en brouillon (version 1, 31 questions).')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Niveau B1 · version 1' })).toBeVisible();
  await expect(page.locator('.qb-question')).toHaveCount(31);
  await expect(page.getByRole('button', { name: 'Publier', exact: true })).toBeEnabled();
});

test('aperçu d’un quiz LinguaKlar : questions de la banque du niveau et des cours publiés', async ({ page }) => {
  await page.goto('/espace/quiz-linguaklar?as=supra-admin&reset=1');
  await expect(page.getByText(/tirées de la banque de questions du niveau et des cours publiés\./)).toBeVisible();
  await page.getByRole('button', { name: 'Voir les questions proposées' }).click();
  const proposed = page.getByRole('region', { name: 'Questions proposées' });
  await expect(proposed.getByRole('listitem')).toHaveCount(10);
  await expect(proposed.getByRole('listitem').filter({ hasText: 'Banque de questions · Réponse :' })).toHaveCount(8);
  await expect(proposed.getByRole('listitem').filter({ hasText: 'Cours publié · Réponse :' })).toHaveCount(2);
});

test('390 px en thème sombre : banques, historique, éditeur et fiche d’une question sans défilement horizontal', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('linguacap.theme', 'dark'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/quiz-linguaklar/banques?as=supra-admin&reset=1');
  await expect(levelCard(page, 'A1')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await levelCard(page, 'A1').getByRole('button', { name: 'Historique (2)' }).click();
  await expect(page.getByRole('dialog', { name: 'Historique · niveau A1' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await levelCard(page, 'B1').getByRole('button', { name: 'Reprendre le brouillon' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Niveau B1 · version 1' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.locator('.qb-question').first().click();
  await expect(page.getByRole('dialog', { name: 'Question 1' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
