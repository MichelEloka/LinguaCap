import { expect as baseExpect, test, type Page } from '@playwright/test';

// Ressources partagées entre les professeurs d'une école (EVO-126, lot A) sur le simulateur (`npm run dev:mock`,
// mock-sessions.ts) : Marie Weber (`professeur`, principale de l'École des Tilleuls) a cinq ressources personnelles
// actives ; Sophie Klein a partagé « Podcast : une journée à Berlin » avec l'école. Lukas Braun (`professeur-nouveau`)
// n'a pas d'école.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const PODCAST = 'd6000000-0000-4000-8000-000000000007';
const tabs = (page: Page) => page.getByRole('tablist', { name: 'Ressources' });
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('professeur d’une école : onglets, partage en une fois et badge « Partagée avec l’école »', async ({ page }) => {
  await page.goto('/espace/ressources?as=professeur&reset=1');
  await expect(page.getByRole('heading', { name: 'Ressources', level: 1 })).toBeVisible();
  await expect(tabs(page).getByRole('tab')).toHaveText(['Les miennes', 'Ressources de l’école']);
  // Rien n'est partagé d'office : le bandeau propose de partager les cinq ressources actives.
  await expect(page.getByText('Partager mes 5 ressources avec l’école')).toBeVisible();
  await page.getByRole('button', { name: 'Tout partager' }).click();
  await expect(page.getByText('5 ressources sont partagées avec votre école.')).toBeVisible();
  await expect(page.getByText('Partager mes 5 ressources avec l’école')).toHaveCount(0);
  await expect(page.getByText('Partagée avec l’école').first()).toBeVisible();

  await tabs(page).getByRole('tab', { name: 'Ressources de l’école' }).click();
  await expect(page).toHaveURL(/onglet=ecole/);
  await expect(page.getByRole('button', { name: /Podcast : une journée à Berlin/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Fiche : les verbes séparables/ })).toBeVisible();
});

test('ressource d’un collègue : modifiée avec la version lue, 409 si elle a changé, historique, copie', async ({ page }) => {
  await page.goto('/espace/ressources?as=professeur&reset=1&onglet=ecole');
  await page.getByRole('button', { name: /Podcast : une journée à Berlin/ }).click();
  const detail = page.getByRole('dialog', { name: 'Podcast : une journée à Berlin' });
  await expect(detail.getByText('Partagée avec l’école', { exact: true })).toBeVisible();
  await expect(detail.getByText(/Créée par Sophie Klein/)).toBeVisible();

  // Un collègue la modifie pendant que l'éditeur est ouvert : la version lue est dépassée.
  await detail.getByRole('button', { name: 'Modifier' }).click();
  const editor = page.getByRole('dialog', { name: 'Modifier la ressource' });
  await page.evaluate((id) => {
    const mock = (window as unknown as { linguacapMock: { state: () => { extensions: { sessions: { resources: { id: string; version: number }[] } } } } }).linguacapMock;
    const resource = mock.state().extensions.sessions.resources.find((item) => item.id === id);
    if (resource) resource.version += 1;
  }, PODCAST);
  await editor.getByRole('textbox', { name: 'Titre' }).fill('Podcast : Berlin en une journée');
  await editor.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(editor.getByText('Un autre professeur vient de modifier cette ressource : rechargez-la avant de l’enregistrer.')).toBeVisible();
  await editor.getByRole('button', { name: 'Recharger la ressource' }).click();
  await expect(editor).toHaveCount(0);

  // Relue, elle s'enregistre ; l'historique en garde la trace.
  await page.getByRole('button', { name: /Podcast : une journée à Berlin/ }).click();
  await page.getByRole('dialog', { name: 'Podcast : une journée à Berlin' }).getByRole('button', { name: 'Modifier' }).click();
  await page.getByRole('dialog', { name: 'Modifier la ressource' }).getByRole('textbox', { name: 'Titre' }).fill('Podcast : Berlin en une journée');
  await page.getByRole('dialog', { name: 'Modifier la ressource' }).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('« Podcast : Berlin en une journée » est enregistrée.')).toBeVisible();
  const saved = page.getByRole('dialog', { name: 'Podcast : Berlin en une journée' });
  await saved.getByRole('button', { name: 'Historique' }).click();
  const history = page.getByRole('dialog', { name: 'Historique' });
  await expect(history.getByText(/Marie Weber a modifié la ressource/)).toBeVisible();
  await expect(history.getByText(/titre/)).toBeVisible();
  await history.getByRole('button', { name: 'Fermer' }).click();

  // Copie personnelle.
  await saved.getByRole('button', { name: 'Dupliquer' }).click();
  await expect(page.getByText('« Podcast : Berlin en une journée (copie) » rejoint vos ressources.')).toBeVisible();
});

test('création : partagée avec l’école par défaut, et rien à partager sans école', async ({ page }) => {
  await page.goto('/espace/ressources?as=professeur&reset=1');
  await page.getByRole('button', { name: 'Nouvelle ressource' }).click();
  const editor = page.getByRole('dialog', { name: 'Nouvelle ressource' });
  await editor.getByRole('radio', { name: 'Consigne' }).click();
  await editor.getByRole('textbox', { name: 'Titre' }).fill('Écrire : ma ville en trois phrases');
  await editor.getByRole('textbox', { name: /^Consigne/ }).fill('Présentez votre ville en trois phrases.');
  await expect(editor.getByRole('checkbox', { name: 'Partager avec les professeurs de mon école' })).toBeChecked();
  await editor.getByRole('button', { name: 'Créer la ressource' }).click();
  await expect(page.getByText('« Écrire : ma ville en trois phrases » est partagée avec votre école.')).toBeVisible();

  // L'administration n'a pas d'école : ni onglets ni partage.
  await page.goto('/espace/ressources?as=admin&reset=1');
  await expect(page.getByRole('heading', { name: 'Ressources', level: 1 })).toBeVisible();
  await expect(tabs(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Nouvelle ressource' }).first().click();
  await expect(page.getByRole('checkbox', { name: 'Partager avec les professeurs de mon école' })).toHaveCount(0);
});

test('ressources de l’école à 390 px, en thème sombre, sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('linguacap.theme', 'dark'));
  await page.goto('/espace/ressources?as=professeur&reset=1&onglet=ecole');
  await expect(page.getByRole('button', { name: /Podcast : une journée à Berlin/ })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: /Podcast : une journée à Berlin/ }).click();
  await expect(page.getByRole('dialog', { name: 'Podcast : une journée à Berlin' }).getByRole('button', { name: 'Historique' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
