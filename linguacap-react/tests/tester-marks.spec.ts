import { expect as baseExpect, test, type Page } from '@playwright/test';

// Tests : l'administration voit qui a marqué quoi (EVO-133), sur le simulateur. Dans la synthèse, le panneau d'une
// fonctionnalité donne le verdict de chaque testeur (nom, verdict, date) et l'historique des marques et des « à retester »
// (avec l'administrateur qui a corrigé) ; une nouvelle marque du testeur y apparaît.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 45_000 };
test.describe.configure({ timeout: 90_000 });

type Result = { userId: string; featureId: string; verdict: string };

/** Verdicts d'exemple du simulateur (données de recette, extension « testing »). */
async function seededResults(page: Page): Promise<Result[]> {
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
  return page.evaluate(() => {
    const state = (window as unknown as { linguacapMock: { state: () => { extensions?: { testing?: { results: Result[] } } } } }).linguacapMock.state();
    return state.extensions?.testing?.results ?? [];
  });
}

test('synthèse : verdict de chaque testeur avec sa date, historique avec l’administrateur qui a remis à retester', async ({ page }) => {
  await page.goto('/espace/tests?as=admin&reset=1');
  await expect(page.getByRole('heading', { level: 1, name: 'Tests' })).toBeVisible(FIRST_LOAD);
  const results = await seededResults(page);
  const retest = results.find((item) => item.verdict === 'retest');
  const shared = results.find((item) => results.filter((other) => other.featureId === item.featureId).length > 1);
  expect(retest && shared).toBeTruthy();

  // « À retester » : Awa avait marqué « Ne marche pas », Inès Morel a corrigé.
  await page.goto(`/espace/tests?as=admin&fonction=${retest?.featureId}`);
  const drawer = page.getByRole('dialog');
  const marks = drawer.getByRole('list', { name: 'Verdicts des testeurs' });
  await expect(marks).toBeVisible(FIRST_LOAD);
  const awa = marks.getByRole('listitem').filter({ hasText: 'Awa Diallo' });
  await expect(awa).toContainText('À retester');
  await expect(awa.locator('time')).toHaveText(/\d{4}/);
  const history = drawer.getByRole('list', { name: 'Historique des verdicts' });
  await expect(history.getByRole('listitem').first()).toContainText('Inès Morel a remis à retester le verdict de Awa Diallo');
  await expect(history.getByRole('listitem').nth(1)).toContainText('Awa Diallo a marqué « Ne marche pas »');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(marks).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Fonctionnalité marquée par deux testeurs : un nom par verdict.
  await page.goto(`/espace/tests?as=admin&fonction=${shared?.featureId}`);
  await expect(page.getByRole('dialog').getByRole('list', { name: 'Verdicts des testeurs' }).getByRole('listitem')).toHaveCount(
    results.filter((item) => item.featureId === shared?.featureId).length, FIRST_LOAD);
});

test('une nouvelle marque du testeur apparaît avec son nom dans le panneau de l’administration', async ({ page }) => {
  await page.goto('/espace/tests?as=eleve-testeur&reset=1');
  const todo = page.getByRole('region', { name: 'À tester', exact: true });
  await expect(todo).toBeVisible(FIRST_LOAD);
  const card = todo.getByRole('listitem').first();
  const featureId = (await card.getAttribute('data-feature')) ?? '';
  const title = (await card.locator('.ts-card-open').innerText()).trim();
  await todo.getByRole('button', { name: `Ça marche : ${title}` }).click();
  await expect(page.getByText(`C’est noté : « ${title} » marche.`)).toBeVisible();

  await page.goto(`/espace/tests?as=admin&fonction=${featureId}`);
  const drawer = page.getByRole('dialog', { name: title });
  await expect(drawer.getByRole('list', { name: 'Verdicts des testeurs' }).getByRole('listitem').filter({ hasText: 'Awa Diallo' }))
    .toContainText('Ça marche', FIRST_LOAD);
  await expect(drawer.getByRole('list', { name: 'Historique des verdicts' }).getByRole('listitem').first())
    .toContainText('Awa Diallo a marqué « Ça marche »');
});
