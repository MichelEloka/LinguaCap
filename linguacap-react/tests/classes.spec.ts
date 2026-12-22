import { expect as baseExpect, test, type Page } from '@playwright/test';

// Classes (EVO-120, lot A) sur le simulateur (`npm run dev:mock`, mock-classes.ts) : dans l'École des Tilleuls,
// « A2 · objectif » (Marie Weber, Sophie Klein ; Nora, Samuel, Lina) et « Niveau B1 » (Sophie Klein ; Chloé) ;
// Lukas Braun (`professeur-nouveau`) sans école crée des classes personnelles.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections de l’application' });
const wizard = (page: Page) => page.getByRole('dialog', { name: 'Créer une classe' });
const classTabs = (page: Page) => page.getByRole('tablist', { name: 'Sections de la classe' });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('professeur : création guidée d’une classe par niveau visé, page et réglages', async ({ page }) => {
  await page.goto('/espace?as=professeur&reset=1');
  await sections(page).getByRole('link', { name: 'Mes classes' }).click();
  await expect(page.getByRole('heading', { name: 'Mes classes', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /A2 · objectif/ })).toBeVisible();

  await page.getByRole('button', { name: 'Créer une classe' }).first().click();
  const dialog = wizard(page);
  await dialog.getByText('Même objectif (niveau visé)').click();
  await dialog.getByRole('radio', { name: 'B1' }).click();
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  // Chloé vise B1 : proposée et cochée ; les autres élèves de l'école sont repliés.
  await expect(dialog.getByRole('checkbox', { name: /Chloé Martin/ })).toBeChecked();
  await dialog.getByText(/Ajouter d’autres élèves/).click();
  await dialog.getByRole('checkbox', { name: /Samuel Ngoma/ }).check();
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Nom de la classe' })).toHaveValue('B1 · objectif');
  await dialog.getByRole('textbox', { name: 'Nom de la classe' }).fill('Groupe B1 du jeudi');
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await expect(dialog.getByText('votre école')).toBeVisible();
  await dialog.getByRole('button', { name: 'Créer la classe' }).click();

  await expect(page.getByRole('heading', { name: 'Groupe B1 du jeudi', level: 1 })).toBeVisible();
  await expect(classTabs(page).getByRole('tab')).toHaveText([/Élèves et progression/, 'Classement', 'Discussion', 'Jeux', 'Quiz', 'Réglages']);
  await expect(page.getByRole('table')).toContainText('Chloé Martin');
  await expect(page.getByRole('table')).toContainText('Samuel Ngoma');

  // Discussion, jeux et quiz : liens vers la messagerie et les lots B et C.
  await classTabs(page).getByRole('tab', { name: 'Discussion' }).click();
  await expect(page.getByRole('link', { name: 'Ouvrir la discussion' })).toHaveAttribute('href', /\/espace\/messages\?conversation=class:/);
  await classTabs(page).getByRole('tab', { name: 'Jeux' }).click();
  await expect(page.getByRole('link', { name: 'Voir les classements' })).toHaveAttribute('href', /\/espace\/jeux\/classements\?classe=/);

  // Réglages : renommer, changer le niveau visé, retirer un élève.
  await classTabs(page).getByRole('tab', { name: 'Réglages' }).click();
  await page.getByRole('textbox', { name: 'Nom de la classe' }).fill('Groupe B1');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('La classe est enregistrée.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Groupe B1', level: 1 })).toBeVisible();
  await page.getByRole('radiogroup', { name: 'Niveau visé de la classe' }).getByRole('radio', { name: 'B2' }).click();
  await expect(page.getByText('La classe vise désormais le niveau B2.')).toBeVisible();
  await page.getByRole('button', { name: 'Retirer Samuel Ngoma' }).click();
  await page.getByRole('button', { name: 'Confirmer le retrait de Samuel Ngoma' }).click();
  await expect(page.getByText('Samuel Ngoma ne fait plus partie de la classe.')).toBeVisible();

  // Archivée puis rétablie.
  await page.getByRole('button', { name: 'Archiver la classe' }).click();
  await page.getByRole('button', { name: 'Archiver', exact: true }).click();
  await expect(page.getByText('Classe archivée').first()).toBeVisible();
  await page.getByRole('button', { name: 'Rétablir la classe' }).click();
  await expect(page.getByText('« Groupe B1 » est rétablie.')).toBeVisible();
});

test('professeur : classe par niveau atteint, nom proposé et niveau qui suit les élèves', async ({ page }) => {
  await page.goto('/espace/classes?as=professeur&reset=1');
  await page.getByRole('button', { name: 'Créer une classe' }).first().click();
  const dialog = wizard(page);
  await dialog.getByText('Même niveau atteint (la classe suit le niveau)').click();
  await dialog.getByRole('radio', { name: 'A2' }).click();
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  // Nora et Lina ont atteint A2 ; Samuel est encore en A1.
  await expect(dialog.getByRole('checkbox', { name: /Nora Lefèvre/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Lina Garcia/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Nom de la classe' })).toHaveValue('Niveau A2');
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await dialog.getByRole('button', { name: 'Créer la classe' }).click();
  await expect(page.getByRole('heading', { name: 'Niveau A2', level: 1 })).toBeVisible();
  await classTabs(page).getByRole('tab', { name: 'Réglages' }).click();
  await expect(page.getByText(/La classe suit le niveau atteint par la majorité de ses élèves/)).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Niveau visé de la classe' })).toHaveCount(0);
});

test('élève : « Mes classes », camarades en « Prénom I. » et classement, à 390 px et en thème sombre', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('linguacap.theme', 'dark'));
  await page.goto('/espace/classes?as=eleve-parcours&reset=1');
  // Premier chargement de l'espace de l'élève (accueil, parcours) : plus long que les autres écrans.
  await expect(page.getByRole('heading', { name: 'Mes classes', level: 1 })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: /A2 · objectif/ }).click();
  await expect(page.getByRole('heading', { name: 'A2 · objectif', level: 1 })).toBeVisible();
  await expect(classTabs(page).getByRole('tab', { name: 'Réglages' })).toHaveCount(0);
  await expect(classTabs(page).getByRole('tab', { name: 'Quiz' })).toHaveCount(0);
  const mates = page.getByRole('list', { name: 'Élèves de la classe' });
  await expect(mates).toContainText('Samuel N.');
  await expect(mates).toContainText('Lina G.');
  await expect(mates).toContainText('Nora Lefèvre (vous)');
  await expect(mates).not.toContainText('Samuel Ngoma');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');

  await classTabs(page).getByRole('tab', { name: 'Classement' }).click();
  await expect(page.getByRole('list', { name: 'Classement par progression' })).toBeVisible();
  await page.getByRole('radio', { name: 'Cette semaine' }).click();
  const week = page.getByRole('list', { name: 'Classement de la semaine' });
  await expect(week.getByText('ex æquo').first()).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('professeur : page d’une classe et création à 390 px, sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/classes?as=professeur&reset=1');
  await page.getByRole('link', { name: /A2 · objectif/ }).click();
  await expect(page.getByRole('heading', { name: 'A2 · objectif', level: 1 })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('Lina Garcia');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await classTabs(page).getByRole('tab', { name: 'Réglages' }).click();
  await expect(page.getByRole('list', { name: 'Membres de la classe' })).toContainText('Sophie Klein');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto('/espace/classes?as=professeur');
  await page.getByRole('button', { name: 'Créer une classe' }).first().click();
  await expect(wizard(page).getByText('Même objectif (niveau visé)')).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('« Mon école » : onglet « Classes » du professeur, lien « Mes classes » de l’élève', async ({ page }) => {
  await page.goto('/espace/ecole?as=professeur&reset=1&onglet=classes');
  const list = page.getByRole('list', { name: 'Classes de l’école' });
  await expect(list).toContainText('A2 · objectif');
  await expect(list).toContainText('Niveau B1');
  await page.goto('/espace/ecole?as=eleve-parcours&reset=1&onglet=camarades');
  await page.getByRole('link', { name: 'Mes classes' }).first().click();
  await expect(page.getByRole('heading', { name: 'Mes classes', level: 1 })).toBeVisible();
});
