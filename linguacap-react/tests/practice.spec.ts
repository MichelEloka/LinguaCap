import { expect as baseExpect, test, type Page } from '@playwright/test';

// Espace exercices (EVO-045) sur le simulateur (`npm run dev:mock`, port 5191) : accueil par niveau, recommandations,
// types et séries corrigées, entrée « Préparer une certification » (mention générique, absence d'affiliation), modèle
// d'épreuves et chronomètre facultatif (avertissement à 5 minutes, remise possible après la fin), corrigé du bilan
// d'entraînement après la remise seulement, onglet « Entraînement » de la fiche élève, genres de versions dans l'éditeur
// du catalogue, affichage à 390 px.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const LEA = '00000000-0000-4000-8000-000000000102';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('accueil de l’espace : niveaux, recommandations, types et entrée certification avec sa mention', async ({ page }) => {
  await page.goto('/espace/exercices/b1?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Exercices' })).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /B1 · Seuil/ })).toHaveAttribute('aria-pressed', 'true');

  // Recommandations : série à revoir, type à renforcer, proposition du professeur (trois au plus).
  const recommendations = page.locator('.xs-recos > *');
  await expect(recommendations).toHaveCount(3);
  await expect(page.getByText('À revoir', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Proposée par votre professeur').first()).toBeVisible();
  await expect(page.getByText(/Marie Weber vous la propose/)).toBeVisible();

  // Sept types, regroupés en trois familles.
  for (const label of ['Compréhension écrite', 'Compréhension orale', 'Vocabulaire', 'Grammaire', 'Prononciation', 'Production écrite', 'Production orale']) {
    await expect(page.getByRole('link', { name: new RegExp(label) }).first()).toBeVisible();
  }

  // Entrée distincte « Préparer une certification » : mention générique et absence d'affiliation.
  await expect(page.getByRole('heading', { name: /Préparer une certification/ })).toBeVisible();
  await expect(page.getByText('(format de type Goethe-Zertifikat, telc, ÖSD)')).toBeVisible();
  await expect(page.getByText(/LinguaKarl n’est affilié à aucun organisme certificateur/).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Alltag und Freizeit/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Arbeit und Gesellschaft/ })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // Changement de niveau.
  await page.getByRole('button', { name: /A1 · Découverte/ }).click();
  await expect(page).toHaveURL(/\/espace\/exercices\/a1$/);
  await expect(page.getByRole('link', { name: /Premiers pas/ })).toBeVisible();
});

test('type et série : filtres, réponses corrigées tout de suite, série retirée de « À revoir »', async ({ page }) => {
  await page.goto('/espace/exercices/b1/grammaire?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Grammaire' })).toBeVisible();
  await page.getByRole('radio', { name: /^À revoir/ }).click();
  await expect(page.getByRole('link', { name: /Das Passiv im Präsens und Präteritum/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Relativsätze/ })).toHaveCount(0);
  await page.getByRole('link', { name: /Das Passiv im Präsens und Präteritum/ }).click();

  await expect(page).toHaveURL(/\/espace\/exercices\/b1\/grammaire\/b1-x-gram-03$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Das Passiv im Präsens und Präteritum' })).toBeVisible();
  await expect(page.getByText('Dernier score 4/8')).toBeVisible();
  const expected = page.locator('label').filter({ hasText: '(attendue dans le simulateur)' });
  await expect(expected).toHaveCount(8);
  for (const option of await expected.all()) await option.click();
  await page.getByRole('button', { name: 'Valider mes réponses' }).click();
  await expect(page.getByText('Très bonne série !')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refaire' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Série suivante/ })).toBeVisible();

  await page.getByRole('link', { name: 'Grammaire · B1' }).click();
  await expect(page.getByRole('radio', { name: /^À revoir · 0/ })).toBeVisible();
});

test('certification : modèle d’épreuves, chronomètre facultatif, avertissement à 5 minutes et remise après la fin', async ({ page }) => {
  await page.clock.install();
  await page.goto('/espace/exercices/b1/certification/1?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: /Modell 1 · Alltag und Freizeit/ })).toBeVisible();
  for (const section of ['Lesen', 'Hören', 'Schreiben', 'Sprechen']) await expect(page.getByRole('heading', { name: new RegExp(`^${section}`) })).toBeVisible();
  await expect(page.getByText(/LinguaKarl n’est affilié à aucun organisme certificateur/)).toBeVisible();

  await page.getByRole('link', { name: /Teil 3 · Anzeigen: Was passt zu wem\?/ }).click();
  await expect(page.getByText('Mode examen')).toBeVisible();
  await page.getByRole('button', { name: 'Lancer le chronomètre' }).click();
  const timer = page.getByRole('timer');
  await expect(timer).toHaveAccessibleName(/Temps restant : 10:00|Temps restant : 09:5\d/);

  await page.clock.fastForward('05:05');
  await expect(page.getByText('Plus que quelques minutes.')).toBeVisible();
  await expect(page.locator('.xs-timer.is-warning')).toBeVisible();

  await page.clock.fastForward('05:10');
  await expect(page.locator('.xs-timer strong', { hasText: 'Temps écoulé' })).toBeVisible();
  await expect(page.getByText('Vous pouvez tout de même remettre la partie.')).toBeVisible();
  await expect(timer).toHaveAccessibleName(/Temps dépassé de/);

  // La remise reste possible après la fin du temps.
  for (const option of await page.locator('label').filter({ hasText: '(attendue dans le simulateur)' }).all()) await option.click();
  await page.getByRole('button', { name: 'Valider mes réponses' }).click();
  await expect(page.getByText('Partie remise')).toBeVisible();
  await expect(page.getByRole('button', { name: /Hören : partie 1|Partie suivante/ })).toBeVisible();
});

test('bilan d’entraînement : aucun corrigé avant la remise, corrigé question par question après', async ({ page }) => {
  await page.goto('/espace/bibliotheque?niveau=B1&as=eleve-suivi&reset=1');
  await page.getByRole('button', { name: 'Commencer l’entraînement' }).click();
  await expect(page).toHaveURL(/\/espace\/bibliotheque\/entrainement\//);
  await expect(page.getByText('Corrigé après la remise')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Corrigé question par question' })).toHaveCount(0);

  // Première question fausse, les autres justes (le simulateur attend la première proposition).
  const questions = page.locator('fieldset.study-question');
  const count = await questions.count();
  expect(count).toBeGreaterThan(2);
  for (let index = 0; index < count; index += 1) {
    const choices = questions.nth(index).locator('.study-choice-hit');
    if (await choices.count() > 1) await choices.nth(index === 0 ? 1 : 0).click();
  }
  await page.getByRole('button', { name: 'Remettre mon entraînement' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remettre' }).click();

  const correction = page.locator('.px-correction');
  await expect(correction.getByRole('heading', { name: 'Corrigé question par question' })).toBeVisible();
  await expect(page.getByText('Corrigé disponible')).toBeVisible();
  await expect(correction.getByText('1 à corriger')).toBeVisible();
  await correction.getByRole('radio', { name: 'À corriger' }).click();
  await expect(correction.getByText('Bonne réponse', { exact: true })).toHaveCount(1);
  await expect(correction.getByText('Faux', { exact: true })).toHaveCount(1);
});

test('fiche élève, onglet Entraînement : progression par type et proposition d’une série', async ({ page }) => {
  await page.goto(`/espace/eleves/${LEA}?onglet=entrainement&as=professeur&reset=1`);
  await expect(page.getByRole('heading', { name: 'Progression par type' })).toBeVisible();
  await expect(page.getByText('Eine Durchsage im Zug')).toBeVisible();
  await page.getByRole('button', { name: 'Proposer une série' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Proposer une série' });
  await drawer.getByLabel('Type d’exercices').selectOption('vocabulaire');
  await drawer.getByLabel('Un mot pour l’élève (facultatif)').fill('Avant notre séance sur le logement.');
  await drawer.getByRole('button', { name: 'Proposer' }).click();
  await expect(page.getByText(/Série proposée à Léa Durand/)).toBeVisible();
  await expect(page.getByText('2 séries proposées')).toBeVisible();
  await expect(page.getByText(/« Avant notre séance sur le logement\. »/)).toBeVisible();
});

test('éditeur du catalogue : genres de versions, brouillon de banque et champs d’entraînement', async ({ page }) => {
  await page.goto('/espace/catalogue?as=admin&reset=1');
  await expect(page.getByRole('radio', { name: 'Cours' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: /^Entraînement/ }).click();
  await expect(page.getByText('Banques publiées')).toBeVisible();
  const b1 = page.locator('article.ed-level').filter({ has: page.getByRole('heading', { name: 'Allemand B1' }) });
  await b1.getByRole('button', { name: 'Nouvelle version' }).click();

  await expect(page).toHaveURL(/\/espace\/catalogue\/versions\//);
  await expect(page.getByRole('heading', { name: 'B1 · entraînement · version 2' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Types d’exercices/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Diagnostic/ })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Plan de la banque' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Série d’entraînement' })).toBeVisible();
  await page.getByRole('radio', { name: 'Défi' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText(/Brouillon enregistré/).first()).toBeVisible();

  // Modèles d'épreuves : un brouillon de certification garde les quatre épreuves.
  await page.goto('/espace/catalogue/versions/e2000000-0000-4000-8000-0000000000b1?as=admin');
  await expect(page.getByRole('heading', { name: 'B1 · certification · version 1' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Plan des modèles' }).getByRole('button', { name: /Modell 1/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Modèle d’épreuves' })).toBeVisible();
  for (const section of ['Lesen', 'Hören', 'Schreiben', 'Sprechen']) await expect(page.locator('.xs-ed-section-title strong', { hasText: section })).toBeVisible();
});

test('390 px : accueil, partie d’épreuve avec chronomètre et type sans débordement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/exercices/b1?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Exercices' })).toBeVisible();
  await expect(page.getByText('(format de type Goethe-Zertifikat, telc, ÖSD)')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto('/espace/exercices/b1/certification/1/b1-c1-lesen-3?as=eleve-suivi');
  await page.getByRole('button', { name: 'Lancer le chronomètre' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  const stop = page.getByRole('button', { name: 'Arrêter' });
  const box = await stop.boundingBox();
  expect(box && box.height >= 40 && box.width >= 40, 'bouton « Arrêter » d’au moins 40 px').toBe(true);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto('/espace/exercices/b1/grammaire?as=eleve-suivi');
  await expect(page.getByRole('heading', { level: 1, name: 'Grammaire' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
