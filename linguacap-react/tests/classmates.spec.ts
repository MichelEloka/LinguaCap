import { expect as baseExpect, test, type Page } from '@playwright/test';

// Profil d'un camarade (EVO-151) et « Mes progrès » (EVO-152) sur le simulateur : Nora (École des Tilleuls, classe
// « A2 · objectif ») ouvre le profil de Chloé depuis les camarades de l'école, de Samuel depuis le classement de sa classe ;
// chiffres montrés (niveau, progression, séances, points, rang, série, meilleurs scores, bilan des défis), « Défier » en
// différé avec le camarade choisi d'avance ; un camarade retiré du classement ne montre ni points, ni rang, ni scores ; un
// élève hors de l'école et des classes n'est pas visible ; le professeur garde la fiche de l'élève ; 390 px sans
// défilement horizontal. « Mes progrès » : une entrée de navigation, deux onglets, anciennes adresses redirigées.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const CHLOE = '00000000-0000-4000-8000-00000000ec21';
const SAMUEL = '00000000-0000-4000-8000-00000000ec22';
const NORA = '00000000-0000-4000-8000-000000000105';
const HUGO = '00000000-0000-4000-8000-000000000101';
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('élève : profil d’un camarade de l’école, ses chiffres et le bilan des défis', async ({ page }) => {
  await page.goto('/espace/ecole?onglet=camarades&as=eleve-parcours&reset=1');
  const mates = page.getByRole('list', { name: 'Élèves de l’école' });
  await mates.getByRole('link', { name: 'Chloé M.' }).click();
  await expect(page).toHaveURL(new RegExp(`/espace/camarades/${CHLOE}`));
  await expect(page.getByRole('heading', { level: 1, name: 'Chloé M.' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'En commun' })).toContainText('École des Tilleuls');

  const progress = page.getByRole('region', { name: 'Progression' });
  await expect(progress.getByText('62 %')).toBeVisible();
  await expect(progress.getByText('31 séances faites sur 50')).toBeVisible();
  const week = page.getByRole('region', { name: 'Cette semaine' });
  await expect(week.getByText('40', { exact: true })).toBeVisible();
  await expect(week.getByRole('list', { name: 'Rangs de la semaine' })).toContainText('1er sur 1');
  await expect(week.getByRole('list', { name: 'Rangs de la semaine' })).toContainText('objectif B1');
  const games = page.getByRole('region', { name: 'Meilleurs scores aux jeux' });
  await expect(games.getByRole('row', { name: /Paires cachées 520/ })).toBeVisible();
  await expect(games.getByRole('columnheader', { name: 'Chloé' })).toBeVisible();

  // Défi de Chloé à Nora sur Paires (données d'exemple) : en cours, objectif 420.
  const duels = page.getByRole('region', { name: 'Vos défis' });
  await expect(duels.getByText('En cours').first()).toBeVisible();
  const recent = duels.getByRole('list', { name: 'Derniers défis' });
  await expect(recent.getByRole('link')).toHaveCount(1);
  await expect(recent).toContainText('Chloé vous a défié');
  await expect(recent).toContainText('Objectif 420');
  await expect(recent.getByRole('link')).toHaveAttribute('href', /\/espace\/jeux\/defis\?defi=/);

  // « Écrire » : messages entre élèves ouverts dans l'école.
  await expect(page.getByRole('link', { name: 'Écrire' })).toHaveAttribute('href', `/espace/messages?onglet=personnes&eleve=${CHLOE}`);
  // « Défier » : défi en différé, Chloé choisie d'avance ; un défi lancé s'ajoute au bilan.
  await page.getByRole('button', { name: 'Défier' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Lancer un défi' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Camarade' })).toHaveValue(CHLOE);
  await dialog.getByRole('button', { name: 'Lancer le défi' }).click();
  await expect(dialog).toBeHidden();
  await expect(recent.getByRole('link')).toHaveCount(2);
  await expect(recent.getByRole('link').first()).toContainText('Vous avez défié Chloé');
});

test('élève : profil d’un camarade de classe ouvert depuis le classement de la classe', async ({ page }) => {
  await page.goto('/espace/classes?as=eleve-parcours&reset=1');
  await page.getByRole('link', { name: /A2 · objectif/ }).first().click();
  await page.getByRole('tab', { name: /Classement/ }).click();
  await page.getByRole('list', { name: /Classement/ }).getByRole('link', { name: 'Samuel N.' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Samuel N.' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'En commun' })).toContainText('Classe A2 · objectif');
  await expect(page.getByRole('region', { name: 'Progression' }).getByText('9 séances faites sur 30')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Rangs de la semaine' })).toContainText('Classe A2 · objectif');
});

test('confidentialité : retiré du classement, hors de l’école, et son propre profil', async ({ page }) => {
  await page.goto(`/espace/camarades/${CHLOE}?as=eleve-parcours&reset=1`);
  await expect(page.getByRole('heading', { level: 1, name: 'Chloé M.' })).toBeVisible();
  // Chloé se retire du classement (réglage de Mon profil) : ni niveau, ni points, ni rang, ni scores.
  await page.evaluate((chloe) => {
    type State = { extensions: { schools: { rankingHidden: string[] } } };
    const state = (window as unknown as { linguacapMock: { state: () => State } }).linguacapMock.state();
    state.extensions.schools.rankingHidden.push(chloe);
    sessionStorage.setItem('linguacap-mock-state', JSON.stringify(state));
  }, CHLOE);
  // Sans « reset » : l'état modifié est relu tel quel.
  await page.goto(`/espace/camarades/${CHLOE}?as=eleve-parcours`);
  await expect(page.getByText('Chloé ne partage pas ses statistiques')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Progression' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Cette semaine' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Meilleurs scores aux jeux' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Vos défis' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Défier' }).first()).toBeVisible();

  // Hugo (élève autonome) n'est ni dans l'école ni dans les classes de Nora.
  await page.goto(`/espace/camarades/${HUGO}?as=eleve-parcours`);
  await expect(page.getByText('Ce profil n’est visible que de vos camarades d’école et de classe.')).toBeVisible();

  // Son propre profil : nom complet, ce que voient les camarades, ni « Défier » ni « Écrire ».
  await page.goto(`/espace/camarades/${NORA}?as=eleve-parcours`);
  await expect(page.getByRole('heading', { level: 1, name: 'Nora Lefèvre' })).toBeVisible();
  await expect(page.getByText('Votre profil vu par vos camarades')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Défier' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Écrire' })).toHaveCount(0);
});

test('professeur : rien ne change, le classement ne mène pas au profil d’un camarade', async ({ page }) => {
  await page.goto('/espace/jeux/classements?as=professeur&reset=1');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('a[href^="/espace/camarades/"]')).toHaveCount(0);
});

test('« Mes progrès » : une entrée, deux onglets, anciennes adresses redirigées', async ({ page }) => {
  await page.goto('/espace/resultats?as=eleve-suivi&reset=1');
  await expect(page).toHaveURL(/\/espace\/progres\?.*onglet=resultats/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mes progrès' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Résultats' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Tous mes résultats')).toBeVisible();
  await page.getByRole('tab', { name: 'Statistiques' }).click();
  await expect(page).not.toHaveURL(/onglet=resultats/);
  await expect(page.getByRole('region', { name: 'En bref, comparé à la période précédente' })).toBeVisible();
  await expect(page.locator('.ws-nav a[href="/espace/progres"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.ws-nav').getByRole('link', { name: /Mes résultats|Mes statistiques/ })).toHaveCount(0);
});

test('390 px : profil et « Mes progrès » sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/espace/camarades/${CHLOE}?as=eleve-parcours&reset=1`);
  await expect(page.getByRole('region', { name: 'Vos défis' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto('/espace/progres?onglet=resultats&as=eleve-suivi');
  await expect(page.getByRole('tab', { name: 'Résultats' })).toBeVisible();
  await expect.poll(() => horizontalOverflow(page)).toBeLessThanOrEqual(0);
});
