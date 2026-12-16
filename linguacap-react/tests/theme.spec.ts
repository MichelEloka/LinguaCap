import { expect as baseExpect, test, type Page } from '@playwright/test';

// Mode sombre (EVO-075) sur le simulateur (`npm run dev:mock`, port 5191) : thème de l'appareil par défaut, choix
// « Clair » ou « Sombre » dans le menu du compte et dans « Mon profil › Préférences », gardé dans le navigateur, posé
// avant le premier rendu ; page hors connexion au même thème.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const themeOf = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
/** Fond de la page : porté par <html> dans l'application, par <body> sur la page hors connexion. */
const pageBackground = (page: Page) => page.evaluate(() => {
  const html = getComputedStyle(document.documentElement).backgroundColor;
  return html === 'rgba(0, 0, 0, 0)' ? getComputedStyle(document.body).backgroundColor : html;
});
const barColor = (page: Page) => page.evaluate(() => document.querySelector('meta[name="theme-color"]')?.getAttribute('content'));

test('suit le thème de l’appareil tant que rien n’est choisi', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  expect(await themeOf(page)).toBe('dark');
  expect(await pageBackground(page)).toBe('rgb(18, 19, 17)');
  expect(await barColor(page)).toBe('#121311');

  // Le réglage de l'appareil change : la page suit, sans rechargement.
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => themeOf(page)).toBe('light');
  expect(await barColor(page)).toBe('#f4f2ec');
});

test('le menu du compte et les préférences du profil choisissent le thème, gardé au rechargement', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  expect(await themeOf(page)).toBe('light');

  await page.getByRole('button', { name: /Compte de Nora/ }).click();
  const menuDark = page.getByRole('menuitemradio', { name: 'Sombre' });
  await menuDark.click();
  await expect(menuDark).toHaveAttribute('aria-checked', 'true');
  expect(await themeOf(page)).toBe('dark');
  expect(await page.evaluate(() => localStorage.getItem('linguacap.theme'))).toBe('dark');

  // Posé avant le premier rendu : aucune image claire au rechargement.
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();

  await page.goto('/espace/profil?as=eleve-parcours&onglet=preferences');
  const picker = page.getByRole('radiogroup', { name: 'Thème de l’application' });
  await expect(picker.getByRole('radio', { name: 'Sombre' })).toHaveAttribute('aria-checked', 'true');
  await picker.getByRole('radio', { name: 'Clair' }).click();
  expect(await themeOf(page)).toBe('light');
  await picker.getByRole('radio', { name: 'Comme l’appareil' }).click();
  expect(await page.evaluate(() => localStorage.getItem('linguacap.theme'))).toBeNull();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => themeOf(page)).toBe('dark');
});

test('un autre onglet change de thème en même temps', async ({ context }) => {
  const first = await context.newPage();
  const second = await context.newPage();
  await first.emulateMedia({ colorScheme: 'light' });
  await second.emulateMedia({ colorScheme: 'light' });
  await first.goto('/espace?as=eleve-parcours&reset=1');
  await expect(first.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await second.goto('/espace/profil?as=eleve-parcours&onglet=preferences');
  await second.getByRole('radio', { name: 'Sombre' }).click();
  await expect.poll(() => themeOf(first)).toBe('dark');
});

test('la page hors connexion prend le thème choisi', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/offline.html');
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBeNull();
  await page.evaluate(() => localStorage.setItem('linguacap.theme', 'dark'));
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  expect(await pageBackground(page)).toBe('rgb(18, 19, 17)');
});

test('téléphone : thème sombre sans débordement, menu du compte compris', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await page.getByRole('button', { name: /Compte de Nora/ }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Comme l’appareil' })).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
