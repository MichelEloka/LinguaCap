import { expect as baseExpect, test } from '@playwright/test';
import { versionLabel } from '../src/app/version';

// Mise à jour annoncée avec sa version (EVO-125), sur le simulateur (version « dev » du serveur de développement) :
// rien à la toute première visite ; une version différente de la dernière ouverte sur l'appareil est annoncée une fois ;
// une version publiée plus récente pendant que l'application reste ouverte propose « Mettre à jour » ; « Version … » dans
// le profil et le pied de page.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const announced = 'LinguaKlar a été mis à jour';

test('version lisible : date et commit court, « dev » sinon', () => {
  expect(versionLabel('2026.12.22-3a1227e')).toBe('2026.12.22 · 3a1227e');
  expect(versionLabel('dev')).toBe('dev');
});

test('rien à la première visite ; une nouvelle version est annoncée une seule fois', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await expect(page.getByRole('dialog', { name: announced })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('linguacap.app-version'))).toBe('dev');

  // Version précédente ouverte sur cet appareil : la nouvelle est annoncée avec son numéro.
  await page.evaluate(() => localStorage.setItem('linguacap.app-version', '2026.12.01-abcdef0'));
  await page.goto('/espace?as=eleve-parcours');
  const dialog = page.getByRole('dialog', { name: announced });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Vous utilisez maintenant la version dev.');
  // « Préparer cet appareil » ne s'ouvre pas par-dessus.
  await expect(page.getByRole('dialog', { name: 'Préparer cet appareil' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await expect(page.getByRole('dialog', { name: announced })).toHaveCount(0);

  // Version dans le profil.
  await page.goto('/espace/profil');
  await expect(page.getByText('Version dev', { exact: true })).toBeVisible();
});

test('application restée ouverte : une version publiée plus récente propose « Mettre à jour »', async ({ page }) => {
  await page.route('**/version.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '2026.12.30-1234567' }) }));
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  // Retour sur l'application (fenêtre reprise) : la version publiée est relue.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const banner = page.getByRole('status').filter({ hasText: 'Une nouvelle version de LinguaKlar est prête' });
  await expect(banner).toContainText('2026.12.30 · 1234567');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(banner).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await banner.getByRole('button', { name: 'Plus tard' }).click();
  await expect(banner).toHaveCount(0);
});

test('pied de page des pages publiques : « Version … »', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('linguacap-mock-sortie', '1'));
  await page.goto('/application');
  await expect(page.getByRole('contentinfo').getByText('Version dev')).toBeVisible();
});
