import { expect as baseExpect, test, type Page } from '@playwright/test';

// « Mes statistiques » (EVO-130), onglet de « Mes progrès » (EVO-152), sur le simulateur (`npm run dev:mock`, port 5191) : temps de travail par jour, semaine et
// mois avec tableau des données, comparaison avec la période précédente, régularité, réussite par compétence et par type
// d'exercice, examens, cartes ; même vue pour le professeur référent (onglet « Statistiques » de la fiche) ; un autre
// professeur est refusé ; états vides (Nora, parcours commencé aujourd'hui) ; 390 px sans défilement horizontal.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const LEA = '00000000-0000-4000-8000-000000000102';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('élève : temps de travail, comparaison, régularité, compétences, examens et cartes', async ({ page }) => {
  // L'ancienne adresse mène à l'onglet « Statistiques » de « Mes progrès », seule entrée de la navigation (EVO-152).
  await page.goto('/espace/statistiques?as=eleve-suivi&reset=1');
  await expect(page).toHaveURL(/\/espace\/progres(\?|$)/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mes progrès' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Statistiques' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.ws-nav a[href="/espace/progres"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.ws-nav a[href="/espace/statistiques"], .ws-nav a[href="/espace/resultats"]')).toHaveCount(0);
  const summary = page.getByRole('region', { name: 'En bref, comparé à la période précédente' });
  await expect(summary.getByText('Temps de travail · 7 jours')).toBeVisible();
  await expect(summary.getByText('Jours actifs · 30 jours')).toBeVisible();
  // Chaque évolution est dite en toutes lettres aux lecteurs d'écran.
  await expect(summary.locator('.st-delta').first()).toContainText(/(par rapport aux 7 jours précédents|Nouveau)/);

  // Temps de travail : jours, semaines, mois ; texte équivalent et tableau des données.
  const time = page.locator('.st-time');
  await expect(time.getByRole('img', { name: /^Minutes de travail des 14 derniers jours :/ })).toBeVisible();
  await time.getByRole('radio', { name: 'Semaines' }).click();
  await expect(time.getByRole('img', { name: /^Minutes de travail des 12 dernières semaines :/ })).toBeVisible();
  await time.getByText('Voir les données en tableau').click();
  await expect(time.getByRole('table')).toBeVisible();
  await expect(time.getByRole('table').locator('tbody tr')).toHaveCount(12);
  await time.getByRole('radio', { name: 'Mois' }).click();
  await expect(time.getByRole('table').locator('tbody tr')).toHaveCount(6);

  // Régularité : série et calendrier de cinq semaines.
  const regularity = page.locator('.st-regularity');
  await expect(regularity.getByText(/jours actifs sur les 35 derniers jours/)).toBeVisible();
  await expect(regularity.getByRole('img')).toHaveCount(1);

  // Réussite par compétence : les quatre compétences ; par type d'exercice ; examens ; cartes.
  const skills = page.getByRole('table', { name: 'Réussite par compétence, en pourcentage' });
  await expect(skills.locator('tbody tr')).toHaveCount(4);
  await expect(skills.getByRole('rowheader', { name: 'Compréhension écrite' })).toBeVisible();
  await expect(page.locator('.st-types').getByText('Exercices des cours', { exact: true })).toBeVisible();
  const exams = page.locator('.st-exams');
  await expect(exams.getByText('Examen de fin de niveau A1')).toBeVisible();
  await expect(exams.getByText('Examen blanc telc A1')).toBeVisible();
  await expect(page.locator('.st-cards').getByText('Mots appris')).toBeVisible();
  await expect(page.locator('.st-cards').getByRole('link', { name: /Réviser mes cartes/ })).toBeVisible();
});

test('professeur référent : la même vue en lecture seule ; un autre professeur est refusé', async ({ page }) => {
  await page.goto(`/espace/eleves/${LEA}?onglet=statistiques&as=professeur&reset=1`);
  await expect(page.getByRole('tab', { name: /Statistiques/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.st-tiles')).toBeVisible();
  await expect(page.locator('.st-time').getByRole('img', { name: /^Minutes de travail/ })).toBeVisible();
  await expect(page.locator('.st-cards').getByRole('link')).toHaveCount(0);

  const refused = await page.evaluate(async (id) => {
    const simulator = '/src/integration/mock-api.ts';
    const api = await import(simulator) as { mockRequest: (path: string, token?: string) => Promise<unknown> };
    try { await api.mockRequest(`/tracking/stats?learnerId=${id}`, 'mock-professeur-nouveau'); return 'servi'; } catch (error) {
      return (error as { status?: number }).status ?? 'erreur';
    }
  }, LEA);
  expect(refused).toBe(403);
});

test('sans activité : chaque carte explique ce qui viendra', async ({ page }) => {
  await page.goto('/espace/progres?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Mes progrès' })).toBeVisible();
  await expect(page.getByText('Aucun temps de travail enregistré sur cette période : il apparaîtra dès vos premières activités.')).toBeVisible();
  await expect(page.getByText('Aucun examen corrigé pour l’instant : les bilans et les examens blancs s’afficheront ici.')).toBeVisible();
  await expect(page.locator('.st-tile').first().locator('.st-delta')).toHaveText(/=/);
});

test('390 px : graphique d’une semaine, compétences en blocs, sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace/progres?as=eleve-suivi&reset=1');
  await expect(page.locator('.st-tiles')).toBeVisible();
  await expect(page.locator('.st-time').getByRole('img', { name: /^Minutes de travail des 7 derniers jours :/ })).toBeVisible();
  await expect(page.locator('.st-skill-table .st-cell-label').first()).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.locator('.st-time').getByRole('radio', { name: 'Semaines' }).click();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
