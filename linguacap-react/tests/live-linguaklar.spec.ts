import { expect as baseExpect, test, type Page } from '@playwright/test';

// Quiz LinguaKlar ouverts à tout un niveau (EVO-140) et parties rapides entre élèves (EVO-141) sur le simulateur
// (`npm run dev:mock`) : page des jeux, salle ouverte et partie qui avance seule, rejeu et classements séparés, partie
// rapide à deux, attente seul puis joueur enregistré, annulation, invitation reçue (ouverte, complète), programmation et
// annulation par l'administration, droit absent, 390 px en thème sombre. Délais du simulateur divisés par 10.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const flags = (page: Page, values: Record<string, string>) => page.addInitScript((entries) => {
  for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
}, values);

test.beforeEach(async ({ page }) => {
  await flags(page, { 'linguacap-live-speed': '10' });
});

test('élève : quiz LinguaKlar du niveau, salle ouverte, partie animée par LinguaKlar', async ({ page }) => {
  await flags(page, { 'linguacap-mock-linguaklar': 'open' });
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: 'Avec les élèves de votre niveau' })).toBeVisible();
  await page.getByRole('link', { name: 'Voir les quiz' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/quiz-linguaklar$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Quiz LinguaKlar' })).toBeVisible();
  await expect(page.getByText(/Le lundi, mercredi et vendredi à 19 h, un quiz de 10 questions pour tous les élèves du niveau A1/)).toBeVisible();
  const live = page.locator('.lq-lk-live');
  await expect(live.getByText('Animé par LinguaKlar · 10 questions')).toBeVisible();
  await expect(live.getByText('Salle ouverte')).toBeVisible();
  // Prochain créneau du calendrier : à 19 h, salle ouverte à 18 h 45 (heure de Paris).
  await expect(page.locator('.lq-lk-schedule').getByText(/à 19 h · salle ouverte à 18 h 45/)).toBeVisible();

  await live.getByRole('button', { name: 'Rejoindre' }).click();
  await expect(page).toHaveURL(/\/espace\/quiz\/jouer\/[0-9a-f-]{36}$/);
  await expect(page.locator('.lq-brand-host')).toBeVisible();
  // Sans animateur : la première question arrive seule à l'heure prévue.
  await expect(page.locator('.lq-player-step')).toContainText('Question', { timeout: 30_000 });
  await expect(page.locator('.lq-tile').first()).toBeVisible();
});

test('élève : quiz manqué rejoué seul, classements du direct et des rejeux', async ({ page }) => {
  await page.goto('/espace/jeux/quiz-linguaklar?as=eleve-parcours&reset=1');
  // Sans salle ouverte, le prochain quiz est en tête : le temps qui reste et l'ouverture de la salle (EVO-147).
  const next = page.getByRole('article', { name: /Quiz LinguaKlar · A1/ });
  await expect(next.getByText('Prochain quiz')).toBeVisible();
  await expect(next.getByRole('timer')).toContainText(/^Dans \d/);
  await expect(next.getByText('Salle ouverte à 18 h 45')).toBeVisible();
  const past = page.locator('.lq-lk-past li').first();
  await expect(past).toContainText('4 joueurs');
  await past.getByRole('button', { name: 'Classements' }).click();
  const drawer = page.getByRole('dialog', { name: /Classements · Quiz LinguaKlar · A1/ });
  const direct = drawer.getByRole('region', { name: 'Classement : Direct' });
  // Rang, joueur, bonnes réponses, points (EVO-147).
  await expect(direct.getByRole('row', { name: /1er Emma B\. 9 8\s?120/ })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Classement : Rejeux' }).getByRole('cell', { name: 'Lucas M.' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Fermer' }).click();

  await past.getByRole('button', { name: 'Rejouer seul' }).click();
  await expect(page).toHaveURL(/\/espace\/quiz\/jouer\/[0-9a-f-]{36}$/);
  await expect(page.locator('.lq-player-step')).toContainText('Question', { timeout: 30_000 });
  // Retour à la page (navigation dans l'application, le simulateur vit dans la page) : le rejeu se reprend.
  await page.locator('.ws-nav a[href="/espace/jeux"]').click();
  await page.getByRole('link', { name: 'Voir les quiz' }).click();
  await expect(page.locator('.lq-lk-past li').first().getByRole('button', { name: 'Reprendre le rejeu' })).toBeVisible();
});

test('partie rapide à deux : un élève rejoint, la partie commence seule', async ({ page }) => {
  await page.goto('/espace/jeux?as=eleve-parcours&reset=1');
  await page.getByRole('link', { name: 'Lancer une partie rapide' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Partie rapide' })).toBeVisible();
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page.getByRole('list', { name: 'Joueurs de la salle' }).getByText('Nora L. (vous)')).toBeVisible();
  await expect(page).toHaveURL(/\/espace\/quiz\/jouer\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  await expect(page.locator('.lq-brand-host')).toBeVisible();
  await expect(page.locator('.lq-player-step')).toContainText('Question', { timeout: 30_000 });
});

test('partie rapide seul : invitations progressives, joueur enregistré, annulation', async ({ page }) => {
  await flags(page, { 'linguacap-mock-match': 'alone' });
  await page.goto('/espace/jeux/partie-rapide?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page.getByRole('heading', { name: 'Recherche d’adversaires…' })).toBeVisible();
  const steps = page.getByRole('list', { name: 'Invitations' });
  await expect(steps.getByText('Élèves connectés du niveau invités')).toBeVisible();
  await expect(steps.getByText('Notifications envoyées aux autres élèves du niveau')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Personne n’est disponible pour l’instant' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Jouer contre un joueur enregistré' }).click();
  await expect(page).toHaveURL(/\/espace\/quiz\/jouer\/[0-9a-f-]{36}$/);

  await page.goto('/espace/jeux/partie-rapide');
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page.getByRole('heading', { name: 'Recherche d’adversaires…' })).toBeVisible();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByText('Partie rapide annulée.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lancer une partie rapide' })).toBeVisible();
});

test('invitation à une partie rapide : bandeau, salle rejointe, partie lancée', async ({ page }) => {
  await flags(page, { 'linguacap-mock-match-invite': 'open' });
  await page.goto('/espace/bibliotheque?as=eleve-parcours&reset=1');
  const banner = page.locator('.lq-match-banner');
  await expect(banner).toContainText('Partie rapide : un élève vous attend');
  await banner.getByRole('link', { name: 'Rejoindre' }).click();
  await expect(page).toHaveURL(/\/espace\/jeux\/partie-rapide\?invitation=[0-9a-f-]{36}$/);
  await expect(page.getByText('Partie rapide du niveau A1, quiz de 10 questions : 1 joueur sur 4 dans la salle.')).toBeVisible();
  await page.getByRole('button', { name: 'Rejoindre la partie' }).click();
  await expect(page.getByRole('list', { name: 'Joueurs de la salle' }).getByText('Hugo P.')).toBeVisible();
  await expect(page).toHaveURL(/\/espace\/quiz\/jouer\/[0-9a-f-]{36}$/, { timeout: 20_000 });
});

const staleInvitations = [
  ['full', 'Cette partie rapide est complète : quatre joueurs y sont déjà.'],
  ['ended', 'Cette partie rapide est terminée : elle a commencé sans vous ou a été annulée.'],
] as const;
for (const [mode, text] of staleInvitations) test(`invitation périmée (${mode}) : l’écran le dit et propose d’en lancer une, sans partie fantôme`, async ({ page }) => {
  await flags(page, { 'linguacap-mock-match-invite': mode });
  await page.goto('/espace/bibliotheque?as=eleve-parcours&reset=1');
  const banner = page.locator('.lq-match-banner');
  await expect(banner).toBeVisible();
  await banner.getByRole('link', { name: 'Rejoindre' }).click();
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rejoindre la partie' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lancer une partie rapide' })).toBeVisible();
});

test('administration : quiz programmé pour tout un niveau puis annulé ; droit absent', async ({ page }) => {
  await page.goto('/espace?as=supra-admin&reset=1');
  await page.locator('.ws-nav a[href="/espace/quiz-linguaklar"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Quiz LinguaKlar' })).toBeVisible();
  await expect(page.getByText(/Le lundi, mercredi et vendredi à 19 h \(heure de Paris\), un quiz par niveau/)).toBeVisible();
  await page.getByLabel('Titre (facultatif)').fill('Quiz du soir');
  await page.getByRole('button', { name: 'Voir les questions proposées' }).click();
  await expect(page.getByRole('region', { name: 'Questions proposées' }).getByRole('listitem')).toHaveCount(10);
  await page.getByRole('button', { name: 'Programmer le quiz' }).click();
  await expect(page.getByText(/Quiz programmé : Quiz du soir, /)).toBeVisible();
  const row = page.locator('.lq-lk-admin-list li').filter({ hasText: 'Quiz du soir' });
  await expect(row).toContainText('programmé à la main');
  await expect(row.getByText('Programmé', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Annuler' }).click();
  await page.getByRole('dialog', { name: 'Annuler ce quiz ?' }).getByRole('button', { name: 'Annuler le quiz' }).click();
  await expect(row.getByText('Annulé', { exact: true })).toBeVisible();

  // Administrateur sans le droit « Quiz LinguaKlar » : ni lien ni page.
  await page.goto('/espace?as=admin&reset=1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.ws-nav a[href="/espace/quiz-linguaklar"]')).toHaveCount(0);
  await page.goto('/espace/quiz-linguaklar');
  await expect(page).toHaveURL(/\/espace$/);
});

test('390 px en thème sombre : quiz LinguaKlar et partie rapide sans défilement horizontal', async ({ page }) => {
  await flags(page, { 'linguacap.theme': 'dark', 'linguacap-mock-linguaklar': 'open', 'linguacap-mock-match': 'alone' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/jeux/quiz-linguaklar?as=eleve-parcours&reset=1');
  await expect(page.locator('.lq-lk-live')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.locator('.lq-lk-past li').first().getByRole('button', { name: 'Classements' }).click();
  await expect(page.getByRole('region', { name: 'Classement : Direct' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto('/espace/jeux/partie-rapide');
  await page.getByRole('button', { name: 'Lancer une partie rapide' }).click();
  await expect(page.getByRole('list', { name: 'Joueurs de la salle' })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
