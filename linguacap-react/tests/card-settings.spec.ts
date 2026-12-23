import { expect as baseExpect, test, type Page } from '@playwright/test';
import { FSRS_W, initialMemory, intervalDays, retrievability, reviewMemory } from '../src/integration/card-memory';
import { normalizeSettings } from '../src/integration/cards';

// Cartes : réglages personnels et mémorisation FSRS-4.5 (lot B, EVO-124) sur le simulateur. Règles (mêmes valeurs de
// référence que CardFsrsTest côté service), panneau des réglages par sections, séance minutée, annonce du changement
// d'algorithme, révision notée en FSRS. Nora (élève en parcours) a dix cartes nouvelles du jour.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
async function cardsData(page: Page) {
  return page.evaluate(() => (window as unknown as { linguacapMock: { state: () => { extensions: { cards: {
    settings: Record<string, Record<string, unknown>>; cards: { learnerId: string; stability?: number | null; state: string }[];
  } } } } }).linguacapMock.state().extensions.cards);
}

test('FSRS-4.5 : valeurs de référence partagées avec le service', () => {
  expect(FSRS_W).toHaveLength(17);
  expect(retrievability(3.7, 3.7)).toBeCloseTo(0.9, 9);
  expect(initialMemory(3)).toEqual({ stability: 3.7145, difficulty: 5.162 });
  expect(reviewMemory(initialMemory(3), 3, 4)).toEqual({ stability: 14.8077, difficulty: 5.162 });
  expect(reviewMemory(initialMemory(3), 1, 4)).toEqual({ stability: 1.4332, difficulty: 6.901 });
  expect(intervalDays(0.9, 3.7145)).toBe(4);
  expect(intervalDays(0.8, 3.7145)).toBe(9);
  expect(intervalDays(0.95, 3.7145)).toBe(2);
  expect(normalizeSettings({ newPerDay: 12 })).toMatchObject({ newPerDay: 12, sessionMinutes: null, retention: 0.9, reminderHour: 18 });
});

test('réglages par sections : séance, ordres, exigence, rappel, affichage ; relus tels quels', async ({ page }) => {
  await page.goto('/espace/cartes?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /cartes à réviser/ })).toBeVisible();
  // Annonce du changement de mémorisation, jusqu'à « J'ai compris ».
  await expect(page.getByText('Nouveau : vos cartes reviennent au meilleur moment')).toBeVisible();
  await page.getByRole('button', { name: 'J’ai compris' }).click();
  await expect(page.getByText('Nouveau : vos cartes reviennent au meilleur moment')).toHaveCount(0);

  await page.getByRole('button', { name: 'Réglages' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Réglages des cartes' });
  for (const legend of ['Séance', 'Nouvelles cartes', 'Révisions', 'Faces des cartes', 'Mémorisation', 'Rappels', 'Affichage']) {
    await expect(drawer.locator('legend', { hasText: new RegExp(`^${legend}$`) })).toBeVisible();
  }
  await drawer.getByLabel('Durée d’une séance de « Mes cartes »').selectOption({ label: '10 minutes' });
  await drawer.getByLabel('Ordre des révisions').selectOption({ label: 'Par niveau' });
  await drawer.getByLabel('Place des nouvelles cartes').selectOption({ label: 'Mêlées aux révisions' });
  await drawer.getByLabel('Exigence').selectOption({ label: 'Exigeante (95 %)' });
  await expect(drawer.getByText('Les cartes reviennent plus souvent : plus de révisions, presque aucun oubli.')).toBeVisible();
  await drawer.getByLabel('Heure du rappel').selectOption({ label: '20 h' });
  await drawer.getByText('Exemples', { exact: true }).click();
  await drawer.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Réglages des cartes enregistrés.')).toBeVisible();
  const saved = (await cardsData(page)).settings[NORA];
  expect(saved).toMatchObject({ sessionMinutes: 10, reviewOrder: 'level', newPosition: 'mixed', retention: 0.95, reminderHour: 20, showExamples: false, reminderEnabled: true });

  await page.getByRole('button', { name: 'Réglages' }).first().click();
  const again = page.getByRole('dialog', { name: 'Réglages des cartes' });
  await expect(again.getByLabel('Durée d’une séance de « Mes cartes »')).toHaveValue('10');
  await expect(again.getByLabel('Exigence')).toHaveValue('0.95');
  // Rappel coupé : l'heure disparaît.
  await again.getByText('Me rappeler de réviser').click();
  await expect(again.getByLabel('Heure du rappel')).toHaveCount(0);
  await again.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(async () => (await cardsData(page)).settings[NORA].reminderEnabled).toBe(false);
});

test('séance minutée : minuteur affiché ; une révision pose la mémoire FSRS de la carte', async ({ page }) => {
  await page.goto('/espace/cartes?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Réglages' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Réglages des cartes' });
  await drawer.getByLabel('Durée d’une séance de « Mes cartes »').selectOption({ label: '5 minutes' });
  await drawer.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Réglages des cartes enregistrés.')).toBeVisible();
  // Sans « reset » : l'état du simulateur (réglages) est gardé.
  // EVO-154 : « Mes cartes » n'a plus de choix du jeu (les jeux de cartes sont dans « Jeux ») : la révision part d'emblée.
  await page.goto('/espace/cartes');
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  await expect(page.getByRole('timer', { name: /Temps restant : 5 min/ })).toBeVisible();
  await page.getByRole('button', { name: 'Voir la réponse' }).click();
  await page.keyboard.press('3');
  await expect.poll(async () => (await cardsData(page)).cards.filter((card) => card.learnerId === NORA && card.stability).length).toBeGreaterThan(0);
});

test('téléphone 390 px, thème sombre : réglages sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/espace/cartes?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Réglages' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Réglages des cartes' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
