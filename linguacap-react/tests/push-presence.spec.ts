import { expect as baseExpect, test } from '@playwright/test';

// EVO-135 · notifications push hors connexion, sur le simulateur : le battement de présence dit si la personne se sert
// de l'appli (`active`) ; « Mon profil › Notifications » explique quand les notifications partent sur l'appareil.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 90_000 });

test('le battement dit que la personne se sert de l’appli ; le profil explique les notifications hors utilisation', async ({ page }) => {
  await page.goto('/espace/profil?onglet=notifications&as=eleve-autonome&reset=1');
  await expect(page.getByText('Recevez vos rappels, vos avis, vos messages (groupes compris), tout ce qui vous attend et les quiz en '
    + 'direct qui commencent, dès que vous n’utilisez plus LinguaKlar (appli fermée ou 2 minutes sans activité).')).toBeVisible(FIRST_LOAD);
  // EVO-138 : l'élève peut couper « Jeux et défis » (défis et débuts de quiz en direct sur l'appareil).
  await expect(page.getByRole('list', { name: 'Catégories d’avis' }).getByRole('switch', { name: /Jeux et défis/ })).toBeChecked();
  // Premier battement à l'ouverture de l'espace : appli visible et utilisée.
  await expect.poll(() => page.evaluate(() => Object.keys((window as unknown as { linguacapMock?: { state(): { extensions?: { presence?: { active?: Record<string, number> } } } } }).linguacapMock?.state().extensions?.presence?.active ?? {}).length))
    .toBeGreaterThan(0);
  const before = await page.evaluate(() => Math.max(...Object.values((window as unknown as { linguacapMock?: { state(): { extensions?: { presence?: { active?: Record<string, number> } } } } }).linguacapMock?.state().extensions?.presence?.active ?? {})));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.click(10, 300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(before).toBeGreaterThan(0);
});
