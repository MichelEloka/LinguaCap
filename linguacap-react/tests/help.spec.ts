import { expect as baseExpect, test, type Page } from '@playwright/test';

// Aide contextuelle (EVO-119) sur le simulateur (`npm run dev:mock`, port 5191) : une bulle de temps en temps, qui pointe
// la fonctionnalité ou explique le chemin, « Revoir l'aide plus tard » et « Je maîtrise déjà : ne plus revoir » gardés
// par compte (simulateur : `extensions.help`), une bulle par jour et par appareil (`linguacap-aide-jour:<compte>`), jamais
// pendant une activité ni une fenêtre ouverte, réglage dans Mon profil › Préférences, clavier et 390 px.
// Navigateur piloté : les bulles ne paraissent que sur demande (`linguacap-bulles`), posée ici avant chaque page.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const bubble = (page: Page) => page.locator('aside.hp-bubble');
const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
type MockWindow = typeof window & { linguacapMock?: { state(): { extensions?: { help?: { choices: Record<string, { tipId: string; choice: string; until: string | null }[]> } } } } };
const choices = (page: Page) => page.evaluate((id) => (window as MockWindow).linguacapMock?.state().extensions?.help?.choices[id] ?? [], NORA);
/** Un autre jour sur cet appareil : la bulle du jour est oubliée. */
const nextDay = (page: Page) => page.evaluate((id) => window.localStorage.removeItem(`linguacap-aide-jour:${id}`), NORA);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('linguacap-bulles', 'aide'));
});

test('une bulle pointe « Mes cartes », « Je maîtrise déjà » la retire sur le compte, une seule par jour', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.locator('.ld-home-grid')).toBeVisible();
  const tip = bubble(page);
  await expect(tip).toBeVisible();
  await expect(tip.getByRole('heading', { name: 'Vos cartes du jour sont ici' })).toBeVisible();
  // L'élément pointé est le lien de la navigation, mis en valeur ; la bulle est annoncée sans prendre le focus.
  await expect(page.locator('.ws-nav a[href="/espace/cartes"]')).toHaveClass(/hp-target/);
  await expect(tip.getByRole('status')).toHaveText('Aide : Vos cartes du jour sont ici.');
  await expect(tip).not.toBeFocused();
  await tip.getByRole('button', { name: 'Je maîtrise déjà : ne plus revoir' }).click();
  await expect(tip).toHaveCount(0);
  await expect(page.locator('.hp-target')).toHaveCount(0);
  await expect.poll(() => choices(page)).toEqual([expect.objectContaining({ tipId: 'learner-cards', choice: 'mastered', until: null })]);

  // Même jour, même appareil : plus de bulle.
  await page.goto('/espace');
  await expect(page.locator('.ld-home-grid')).toBeVisible();
  await page.waitForTimeout(7_000);
  await expect(tip).toHaveCount(0);

  // Le lendemain : une autre aide (jamais celle maîtrisée).
  await nextDay(page);
  await page.goto('/espace');
  await expect(tip).toBeVisible();
  await expect(tip).not.toHaveAttribute('data-help-tip', 'learner-cards');
  await expect(tip.getByRole('heading', { name: 'Écrivez à votre professeur depuis Messages' })).toBeVisible();
});

test('clavier : Échap remet l’aide à plus tard ; jamais pendant une activité ni une fenêtre ouverte', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  const tip = bubble(page);
  await expect(tip).toBeVisible();
  // Les boutons se rejoignent au clavier.
  await tip.getByRole('button', { name: 'Revoir l’aide plus tard' }).focus();
  await expect(tip.getByRole('button', { name: 'Revoir l’aide plus tard' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await expect.poll(() => choices(page)).toEqual([expect.objectContaining({ tipId: 'learner-cards', choice: 'later' })]);
  const later = (await choices(page))[0];
  expect(Date.parse(later.until ?? '') - Date.now()).toBeGreaterThan(3.9 * 24 * 3_600_000);

  // Écran d'activité (cartes de révision) : aucune bulle.
  await nextDay(page);
  await page.goto('/espace/cartes');
  await expect(page.getByRole('button', { name: 'Commencer la révision' })).toBeVisible();
  await page.waitForTimeout(7_000);
  await expect(tip).toHaveCount(0);

  // Fenêtre ouverte (« Donner mon avis ») : aucune bulle tant qu'elle l'est.
  await page.goto('/espace');
  await page.getByRole('button', { name: 'Compte de Nora Lefèvre' }).click();
  await page.getByRole('menuitem', { name: 'Donner mon avis' }).click();
  await expect(page.getByRole('dialog', { name: 'Votre avis sur LinguaKlar' })).toBeVisible();
  await page.waitForTimeout(7_000);
  await expect(tip).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Votre avis sur LinguaKlar' })).toHaveCount(0);
  // Fenêtre fermée : l'aide suivante (« Mes cartes » est remise à plus tard).
  await expect(tip).toBeVisible();
  await expect(tip.getByRole('heading', { name: 'Écrivez à votre professeur depuis Messages' })).toBeVisible();
});

test('Mon profil › Préférences : couper l’aide, puis revoir toutes les aides', async ({ page }) => {
  await page.goto('/espace/profil?onglet=preferences&as=eleve-parcours&reset=1');
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Aide contextuelle' }) });
  const toggle = card.getByRole('switch', { name: /Montrer l’aide de temps en temps/ });
  await expect(toggle).toBeChecked();
  // La bulle du jour paraît aussi sur le profil : on la remet à plus tard.
  const tip = bubble(page);
  await expect(tip).toBeVisible();
  await tip.getByRole('button', { name: 'Revoir l’aide plus tard' }).click();
  await expect(tip).toHaveCount(0);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(card.getByText('Aide coupée : aucune bulle d’aide ne s’affiche.')).toBeVisible();
  await nextDay(page);
  await page.goto('/espace');
  await expect(page.locator('.ld-home-grid')).toBeVisible();
  await page.waitForTimeout(7_000);
  await expect(tip).toHaveCount(0);

  await page.goto('/espace/profil?onglet=preferences');
  await card.getByRole('button', { name: 'Revoir toutes les aides' }).click();
  await expect(page.getByText('Toutes les aides reviendront, une à la fois.')).toBeVisible();
  await expect(toggle).toBeChecked();
  expect(await choices(page)).toEqual([]);
  await nextDay(page);
  await page.goto('/espace');
  await expect(tip.getByRole('heading', { name: 'Vos cartes du jour sont ici' })).toBeVisible();
});

test('390 px : la bulle tient dans l’écran et montre le chemin par « Plus »', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  const tip = bubble(page);
  await expect(tip).toBeVisible();
  await expect(tip.getByRole('heading', { name: 'Vos cartes du jour sont ici' })).toBeVisible();
  // « Mes cartes » est sous « Plus » sur téléphone : la bulle pointe ce bouton et donne le chemin.
  await expect(page.locator('.ws-tabbar > button')).toHaveClass(/hp-target/);
  await expect(tip.getByText('Touchez « Plus », puis : Mes cartes')).toBeVisible();
  const box = await tip.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await tip.getByRole('button', { name: 'Je maîtrise déjà : ne plus revoir' }).click();
  await expect(tip).toHaveCount(0);
});
