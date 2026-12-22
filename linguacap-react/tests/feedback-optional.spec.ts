import { expect as baseExpect, test, type Page } from '@playwright/test';

// Avis facultatifs (EVO-127) sur le simulateur (`npm run dev:mock`, port 5191) : note en un geste, « Plus tard » et « Ne
// plus demander pour ceci », règles du service (fin de module toujours, fin de séance ou de jeu une fois par jour,
// première utilisation une fois, jamais deux demandes le même jour), bulle de première utilisation à un moment calme
// et demande reportée reposée le lendemain. Navigateur piloté : bulle d'avis seulement sur demande (`linguacap-bulles`).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 120_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
interface Decision { ask: boolean; promptKey: string | null; retryAfter: string | null }
type Body = Record<string, unknown>;

/** Appel du simulateur sous le compte de Nora (même instance que l'application). */
function call<T>(page: Page, path: string, body: Body): Promise<T> {
  return page.evaluate(async ({ path: route, body: payload }) => {
    const simulator = '/src/integration/mock-api.ts';
    const api = await import(simulator) as { mockRequest: <R>(path: string, token?: string, options?: { method: 'POST'; body?: unknown }) => Promise<R> };
    return api.mockRequest(route, 'mock-eleve-parcours', { method: 'POST', body: payload });
  }, { path, body }) as Promise<T>;
}
const ask = (page: Page, body: Body) => call<Decision>(page, '/feedback/prompts', body);

async function ready(page: Page) {
  await page.waitForFunction(() => Boolean((window as unknown as { linguacapMock?: { state: () => unknown } }).linguacapMock?.state()));
}

async function finishCards(page: Page) {
  await page.getByRole('button', { name: 'Commencer la révision' }).click();
  await expect(page.locator('.rc-card')).toBeVisible();
  if (/is-gender/.test(await page.locator('.rc-card').getAttribute('class') ?? '')) {
    await page.locator('.rc-gender').first().click();
    await page.getByRole('button', { name: 'Carte suivante' }).click();
  } else {
    await page.getByRole('button', { name: 'Voir la réponse' }).click();
    await page.getByRole('button', { name: /^Bien,/ }).click();
  }
  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('heading', { name: 'Séance terminée, bravo !' })).toBeVisible();
}

test('règles du service : fin de séance une fois par jour, jamais deux demandes le même jour, fin de module toujours', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await ready(page);
  const session = await ask(page, { targetKind: 'feature', targetRef: 'learner.seance', occasion: 'session_end' });
  expect(session.ask).toBe(true);
  expect(session.promptKey).toMatch(/^session:\d{4}-\d{2}-\d{2}$/);
  expect((await ask(page, { targetKind: 'feature', targetRef: 'learner.seance', occasion: 'session_end' })).ask).toBe(false);
  // Fin de jeu le même jour : non (séance ou jeu, une fois par jour ; pas deux demandes le même jour).
  expect((await ask(page, { targetKind: 'feature', targetRef: 'learner.jeux', occasion: 'game_end', game: 'paires' })).ask).toBe(false);
  // Première utilisation et fin de module le même jour : gardées pour demain.
  const firstUse = await ask(page, { targetKind: 'feature', targetRef: 'learner.cine', occasion: 'first_use' });
  expect(firstUse.ask).toBe(false);
  expect(Date.parse(firstUse.retryAfter ?? '')).toBeGreaterThan(Date.now());
  const moduleEnd = await ask(page, { targetKind: 'module', targetRef: 'a1-hallo', occasion: 'module_end' });
  expect([moduleEnd.ask, Boolean(moduleEnd.retryAfter)]).toEqual([false, true]);
  // Contenu qui ne correspond pas au moment : 400.
  await expect(ask(page, { targetKind: 'feature', targetRef: 'learner.cartes', occasion: 'session_end' })).rejects.toThrow();
  // « Ne plus demander pour ceci » sur les fins de séance : plus jamais, même un autre jour.
  await call(page, '/feedback/prompts/dismiss', { promptKey: session.promptKey, choice: 'never' });
  const declined = await page.evaluate((id) => (window as unknown as { linguacapMock: { state(): { extensions: { feedback: { declined?: Record<string, string[]> } } } } })
    .linguacapMock.state().extensions.feedback.declined?.[id] ?? [], NORA);
  expect(declined).toEqual(['session']);
});

test('cartes : « Plus tard » garde la demande pour dans trois jours ; « Ne plus demander » la retire', async ({ page }) => {
  await page.goto('/espace/cartes?as=eleve-parcours&reset=1');
  await finishCards(page);
  const prompt = page.locator('.fb-prompt').filter({ hasText: 'Que pensez-vous des cartes de révision ?' });
  await expect(prompt).toBeVisible();
  await expect(prompt.getByText('Facultatif, lu seulement par l’équipe LinguaKlar.')).toBeVisible();
  await prompt.getByRole('button', { name: 'Plus tard' }).click();
  await expect(prompt).toHaveCount(0);
  // Gardée sur l'appareil pour dans trois jours ; le service la refuse jusque-là.
  await expect.poll(() => page.evaluate((id) => JSON.parse(window.localStorage.getItem(`linguacap-avis-reportes:${id}`) ?? '[]') as { target: { ref: string }; retryAfter: string }[], NORA))
    .toEqual([expect.objectContaining({ target: expect.objectContaining({ ref: 'learner.cartes' }) })]);
  const later = await ask(page, { targetKind: 'feature', targetRef: 'learner.cartes' });
  expect(later.ask).toBe(false);
  expect(Date.parse(later.retryAfter ?? '') - Date.now()).toBeGreaterThan(2.9 * 24 * 3_600_000);

  // Trois jours plus tard (date de retour passée dans le simulateur) : reposée ; « Ne plus demander pour ceci » la retire.
  await page.evaluate(() => {
    const store = (window as unknown as { linguacapMock: { state(): { extensions: { feedback: { prompts: { key?: string; postponedUntil?: string | null; shownAt: string }[] } } } } })
      .linguacapMock.state().extensions.feedback;
    for (const item of store.prompts) {
      if (item.key === 'feature:learner.cartes') { item.postponedUntil = new Date(Date.now() - 60_000).toISOString(); item.shownAt = new Date(Date.now() - 4 * 86_400_000).toISOString(); }
    }
  });
  await page.getByRole('button', { name: /Revenir à mes cartes/ }).click();
  // La décision gardée par l'interface pour un écran remonté est oubliée au bout de 2 s.
  await page.waitForTimeout(2_500);
  await finishCards(page);
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', { name: 'Ne plus demander pour ceci' }).click();
  await expect(prompt).toHaveCount(0);
  expect((await ask(page, { targetKind: 'feature', targetRef: 'learner.cartes' })).ask).toBe(false);
});

test('première utilisation : bulle à un moment calme, note en un geste ; une demande reportée revient à sa date', async ({ page }) => {
  await page.addInitScript((id) => {
    window.localStorage.setItem('linguacap-bulles', 'avis');
    // Ciné-club essayé il y a une minute sur cet appareil.
    const first = new Date(Date.now() - 60_000).toISOString();
    window.localStorage.setItem(`linguacap-usage:${id}`, JSON.stringify({ 'learner.cine': { first, count: 1, last: first.slice(0, 10) } }));
  }, NORA);
  await page.goto('/espace?as=eleve-parcours&reset=1');
  const bubble = page.locator('aside.fb-float');
  await expect(bubble).toBeVisible({ timeout: 20_000 });
  await expect(bubble.getByRole('heading', { name: 'Vous avez essayé « Ciné-club » : qu’en pensez-vous ?' })).toBeVisible();
  await expect(bubble.getByRole('status').first()).toHaveText(/Demande d’avis/);
  await bubble.getByRole('radio', { name: '5 sur 5 : Excellent' }).click();
  await expect(bubble.getByRole('heading', { name: 'Merci pour votre note !' })).toBeVisible();
  await bubble.getByLabel(/Un commentaire/).fill('Les extraits sont très bien choisis.');
  await bubble.getByRole('button', { name: 'Envoyer mon commentaire' }).click();
  await expect(bubble.getByRole('heading', { name: 'Merci pour votre avis !' })).toBeVisible();
  await expect(bubble).toHaveCount(0, { timeout: 8_000 });
  await page.goto('/espace/mes-retours');
  await expect(page.locator('.fb-item').filter({ hasText: 'Les extraits sont très bien choisis.' })).toBeVisible();

  // Fin de module reportée (une autre demande ce jour-là), arrivée à sa date : reposée en bulle.
  await page.evaluate(({ id }) => {
    window.localStorage.setItem(`linguacap-avis-reportes:${id}`, JSON.stringify([{ target: { kind: 'module', ref: 'a1-zahlen', title: 'Die Zahlen', levelCode: 'A1' },
      occasion: 'module_end', retryAfter: new Date(Date.now() - 60_000).toISOString() }]));
    // Le lendemain : la demande d'aujourd'hui date d'hier.
    const store = (window as unknown as { linguacapMock: { state(): { extensions: { feedback: { prompts: { shownAt: string }[] } } } } }).linguacapMock.state().extensions.feedback;
    for (const item of store.prompts) item.shownAt = new Date(Date.parse(item.shownAt) - 86_400_000).toISOString();
  }, { id: NORA });
  // Navigation dans l'application (l'état modifié du simulateur reste en mémoire).
  await page.locator('.ws-nav a[href="/espace"]').click();
  await expect(bubble.getByRole('heading', { name: 'Qu’avez-vous pensé de ce module ?' })).toBeVisible({ timeout: 30_000 });
  await bubble.getByRole('button', { name: 'Plus tard' }).click();
  await expect(bubble).toHaveCount(0);
});

test('390 px : la bulle d’avis tient au-dessus de la barre du bas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((id) => {
    window.localStorage.setItem('linguacap-bulles', 'avis');
    const first = new Date(Date.now() - 60_000).toISOString();
    window.localStorage.setItem(`linguacap-usage:${id}`, JSON.stringify({ 'learner.planning': { first, count: 1, last: first.slice(0, 10) } }));
  }, NORA);
  await page.goto('/espace?as=eleve-parcours&reset=1');
  const bubble = page.locator('aside.fb-float');
  await expect(bubble).toBeVisible({ timeout: 20_000 });
  const box = await bubble.boundingBox();
  const bar = await page.locator('.ws-tabbar').boundingBox();
  expect(box && bar).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y + box!.height).toBeLessThanOrEqual(bar!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await bubble.getByRole('button', { name: 'Ne plus demander pour ceci' }).click();
  await expect(bubble).toHaveCount(0);
});
