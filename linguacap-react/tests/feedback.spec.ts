import { readFileSync } from 'node:fs';
import { expect as baseExpect, test, type Page } from '@playwright/test';

// Avis et notes, côté utilisateur (EVO-091) sur le simulateur (`npm run dev:mock`, port 5191) : « Donner mon avis » depuis
// le menu du compte (LinguaKlar en général, une fonctionnalité avec une note), « Mes retours », boutons « Noter ce cours »
// et « Noter ce module » de la bibliothèque, invitation à noter en fin de révision des cartes, note de recommandation
// (proposée dans le simulateur seulement avec `?note-recommandation`), et affichage à 390 px. Les rubriques des avis sur
// une fonctionnalité doivent exister dans le catalogue des testeurs (même identifiant `profil.rubrique`).
// LINGUACAP_MOCK_URL : un autre simulateur déjà lancé (port 5191 occupé par une autre exécution).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const feedbackDialog = (page: Page) => page.getByRole('dialog', { name: 'Votre avis sur LinguaKlar' });

async function openFeedback(page: Page, name: string) {
  await page.getByRole('button', { name: `Compte de ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Donner mon avis' }).click();
  await expect(feedbackDialog(page)).toBeVisible();
}

test('rubriques des avis sur une fonctionnalité : toutes présentes dans le catalogue des testeurs', () => {
  const source = readFileSync(new URL('../src/integration/feedback.ts', import.meta.url), 'utf8');
  const block = source.match(/const areaTitles: Record<string, string> = \{([\s\S]*?)\n\};/)?.[1] ?? '';
  const ids = [...block.matchAll(/'([a-z]+\.[a-z0-9-]+)':/g)].map((match) => match[1]);
  expect(ids.length).toBeGreaterThan(40);
  const known = new Set<string>();
  for (const profile of ['common', 'learner', 'teacher', 'follower', 'admin']) {
    const file = JSON.parse(readFileSync(new URL(`../src/features/testing/catalogue/${profile}.json`, import.meta.url), 'utf8')) as {
      areas: { id: string }[];
    };
    for (const area of file.areas) known.add(`${profile}.${area.id}`);
  }
  expect(ids.filter((id) => !known.has(id))).toEqual([]);
});

test('« Donner mon avis » : avis général puis avis noté sur une fonctionnalité, retrouvés dans « Mes retours »', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await openFeedback(page, 'Nora Lefèvre');
  const dialog = feedbackDialog(page);
  // Un avis vide est refusé avec un message clair ; l'écran actuel est joint par défaut.
  await dialog.getByRole('button', { name: 'Envoyer mon avis' }).click();
  await expect(dialog.getByText('Écrivez votre avis en quelques mots.')).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: /Joindre l’écran actuel/ })).toBeChecked();
  await dialog.getByLabel('Votre avis').fill('Les séances courtes me conviennent très bien, merci !');
  await dialog.getByRole('button', { name: 'Envoyer mon avis' }).click();
  const thanks = page.getByRole('dialog', { name: 'Merci pour votre avis' });
  await expect(thanks.getByText(/^Avis n° \d+$/)).toBeVisible();
  await thanks.getByRole('button', { name: 'Fermer' }).last().click();

  // Une fonctionnalité : la liste ne propose que celles de l'élève et les communes ; la note est enregistrée à part.
  await openFeedback(page, 'Nora Lefèvre');
  await dialog.getByRole('radio', { name: 'Une fonctionnalité' }).click();
  const select = dialog.getByLabel('Fonctionnalité', { exact: true });
  await expect(select.locator('option', { hasText: 'Carnet de mots' })).toHaveCount(1);
  await expect(select.locator('option', { hasText: 'Corrections' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Envoyer mon avis' }).click();
  await expect(dialog.getByText('Choisissez la fonctionnalité concernée.')).toBeVisible();
  await select.selectOption('learner.mots');
  await dialog.getByRole('radio', { name: '4 sur 5 : Bon' }).click();
  await dialog.getByLabel('Votre avis').fill('J’aimerais trier le carnet par module.');
  await dialog.getByRole('button', { name: 'Envoyer mon avis' }).click();
  await thanks.getByRole('link', { name: 'Mes retours' }).click();

  await expect(page).toHaveURL(/\/espace\/mes-retours$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mes retours' })).toBeVisible();
  const items = page.locator('.fb-item');
  await expect(items.filter({ hasText: 'Les séances courtes me conviennent très bien' })).toContainText('LinguaKlar en général');
  await expect(items.filter({ hasText: 'Les séances courtes me conviennent très bien' })).toContainText('Envoyé');
  await expect(items.filter({ hasText: 'J’aimerais trier le carnet par module.' })).toContainText('Fonctionnalité · Carnet de mots');
  // L'avis déjà traité de Nora (thème sombre) figure dans « Vous avez dit, nous avons fait ».
  await expect(page.locator('.fb-done')).toContainText('Les boutons secondaires sont plus contrastés en thème sombre.');
  const rating = page.locator('.fb-rating-row').filter({ hasText: 'Carnet de mots' });
  await expect(rating.getByRole('img', { name: /4 sur 5/ })).toBeVisible();
});

test('bibliothèque : « Noter ce cours » avec un motif, « Noter ce module » déjà noté puis modifié', async ({ page }) => {
  await page.goto('/espace/bibliotheque?as=eleve-suivi&reset=1');
  await page.getByRole('button', { name: 'Noter ce cours' }).click();
  const drawer = page.getByRole('dialog', { name: 'Noter ce cours' });
  await expect(drawer.getByText('Allemand A1')).toBeVisible();
  // Les motifs n'apparaissent que pour une note de 3 ou moins.
  await drawer.getByRole('radio', { name: '4 sur 5 : Bon' }).click();
  await expect(drawer.getByRole('button', { name: 'Trop long' })).toHaveCount(0);
  await drawer.getByRole('radio', { name: '2 sur 5 : Insuffisant' }).click();
  await drawer.getByRole('button', { name: 'Trop long' }).click();
  await expect(drawer.getByRole('button', { name: 'Trop long' })).toHaveAttribute('aria-pressed', 'true');
  await drawer.getByLabel(/Un commentaire/).fill('Les dialogues du module 2 vont trop vite.');
  await drawer.getByRole('button', { name: 'Enregistrer ma note' }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('button', { name: 'Modifier ma note : 2 sur 5' }).first()).toBeVisible();

  // Léa a déjà noté « Hallo ! » 4 sur 5 : le bouton rouvre sa note.
  await page.getByRole('button', { name: 'Modifier ma note : 4 sur 5' }).click();
  const edit = page.getByRole('dialog', { name: 'Modifier ma note' });
  await expect(edit.getByRole('radio', { name: '4 sur 5 : Bon' })).toHaveAttribute('aria-checked', 'true');
  await edit.getByRole('radio', { name: '5 sur 5 : Excellent' }).click();
  await edit.getByRole('button', { name: 'Enregistrer ma note' }).click();
  await expect(page.getByRole('button', { name: 'Modifier ma note : 5 sur 5' })).toBeVisible();

  await page.goto('/espace/mes-retours');
  const course = page.locator('.fb-rating-row').filter({ hasText: 'Allemand A1' });
  await expect(course).toContainText('Trop long');
  await expect(course.getByRole('img', { name: /2 sur 5/ })).toBeVisible();
  // Le commentaire devient un avis lu par l'administration.
  await expect(page.locator('.fb-item').filter({ hasText: 'Les dialogues du module 2 vont trop vite.' })).toContainText('Cours · Allemand A1');
});

test('cartes : invitation à noter en fin de révision, une seule fois', async ({ page }) => {
  await page.goto('/espace/cartes?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  await expect(page.locator('.rc-card')).toBeVisible();
  if (/is-gender/.test(await page.locator('.rc-card').getAttribute('class') ?? '')) {
    await page.locator('.rc-gender').first().click();
    await page.getByRole('button', { name: 'Carte suivante' }).click();
  } else {
    await page.getByRole('button', { name: 'Voir la réponse' }).click();
    await page.getByRole('button', { name: /^Bien,/ }).click();
  }
  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
  const prompt = page.locator('.fb-prompt').filter({ hasText: 'Que pensez-vous des cartes de révision ?' });
  await expect(prompt).toBeVisible();
  // EVO-127 : une note en un geste, puis motifs et commentaire facultatifs.
  await expect(prompt.getByRole('button', { name: 'Plus tard' })).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'Ne plus demander pour ceci' })).toBeVisible();
  await prompt.getByRole('radio', { name: '3 sur 5 : Correct' }).click();
  await expect(page.getByRole('heading', { name: 'Merci pour votre note !' })).toBeVisible();
  const rated = page.locator('.fb-prompt').filter({ hasText: 'Merci pour votre note !' });
  await expect(rated.getByRole('button', { name: 'Envoyer mon commentaire' })).toBeDisabled();
  await rated.getByRole('button', { name: 'Problème de son' }).click();
  await rated.getByRole('button', { name: 'Envoyer mon commentaire' }).click();
  await expect(page.getByRole('heading', { name: 'Merci pour votre avis !' })).toBeVisible();

  // Une fonctionnalité déjà notée n'est plus proposée.
  await page.getByRole('button', { name: /Revenir à mes cartes/ }).click();
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  if (/is-gender/.test(await page.locator('.rc-card').getAttribute('class') ?? '')) {
    await page.locator('.rc-gender').first().click();
    await page.getByRole('button', { name: 'Carte suivante' }).click();
  } else {
    await page.getByRole('button', { name: 'Voir la réponse' }).click();
    await page.getByRole('button', { name: /^Bien,/ }).click();
  }
  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
  await expect(page.locator('.fb-prompt')).toHaveCount(0);
});

test('note de recommandation : de 0 à 10 au clavier, commentaire, plus proposée ensuite', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1&note-recommandation');
  const card = page.locator('.fb-nps');
  await expect(card.getByRole('heading', { name: 'Recommanderiez-vous LinguaKlar à un proche ?' })).toBeVisible();
  await card.getByRole('button', { name: 'Envoyer ma réponse' }).click();
  await expect(card.getByText('Choisissez une note de 0 à 10.')).toBeVisible();
  await card.getByRole('radio', { name: '8', exact: true }).click();
  await page.keyboard.press('ArrowRight');
  await expect(card.getByRole('radio', { name: '9', exact: true })).toHaveAttribute('aria-checked', 'true');
  await card.getByLabel(/Qu’est-ce qui vous plaît le plus/).fill('Le suivi par le professeur.');
  await card.getByRole('button', { name: 'Envoyer ma réponse' }).click();
  await expect(card.getByRole('heading', { name: 'Merci pour votre réponse !' })).toBeVisible();

  await page.goto('/espace/mes-retours');
  await expect(page.locator('.fb-item').filter({ hasText: 'Le suivi par le professeur.' })).toContainText('Note de recommandation · 9 sur 10');
  await page.goto('/espace');
  await expect(page.locator('.ld-home-grid')).toBeVisible();
  await expect(page.locator('.fb-nps')).toHaveCount(0);
});

test('390 px : avis, « Mes retours » et note d’un cours sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/mes-retours?as=eleve-suivi&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Mes retours' })).toBeVisible();
  await expect(page.locator('.fb-rating-row').first()).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Donner mon avis' }).click();
  await expect(feedbackDialog(page)).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await page.goto('/espace/bibliotheque');
  await page.getByRole('button', { name: 'Noter ce cours' }).click();
  await page.getByRole('dialog', { name: 'Noter ce cours' }).getByRole('radio', { name: '1 sur 5 : À revoir' }).click();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
