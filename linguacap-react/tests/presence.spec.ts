import { expect as baseExpect, test, type Page } from '@playwright/test';

// « En ligne » (EVO-081) et temps réel partout (EVO-080) sur le simulateur (`npm run dev:mock`, port 5191).
// Présence de démonstration (mock-presence.ts) : Marie Weber (professeur), Léa et Yanis en ligne au départ ; un battement
// met le compte connecté en ligne. Canal simulé : `window.linguacapRealtime.emit({ kind })`.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEA = id(0x102);
const NORA = id(0x105);
const WEBER = id(0x201);

interface Presence { seen: Record<string, number>; offline: string[] }
interface MockUser { id: string; displayName: string }
interface MockState { users: MockUser[]; extensions?: { presence?: Presence } }
type Window = typeof window & {
  linguacapRealtime?: { emit(signal: unknown): void; status(): string };
  linguacapMock?: { state(): MockState };
};

const live = (page: Page) => page.waitForFunction(() => (window as Window).linguacapRealtime?.status() === 'live');
const presence = (page: Page) => page.evaluate(() => (window as Window).linguacapMock?.state().extensions?.presence ?? null);

/** Un contact ferme LinguaKlar (état simulé), puis le signal `presence` arrive comme depuis la base. */
async function goesOffline(page: Page, person: string) {
  await page.evaluate((who) => {
    const store = (window as Window).linguacapMock?.state().extensions?.presence;
    if (store && !store.offline.includes(who)) store.offline.push(who);
    (window as Window).linguacapRealtime?.emit({ kind: 'presence' });
  }, person);
}

test('le professeur voit « En ligne » à côté des élèves qui ont l’application ouverte, et la mention suit en direct', async ({ page }) => {
  await page.goto('/espace/eleves?as=professeur&reset=1');
  const lea = page.getByRole('row', { name: /Léa Durand/ });
  const awa = page.getByRole('row', { name: /Awa Diallo/ });
  await expect(lea.getByText('En ligne', { exact: true })).toBeVisible();
  await expect(page.getByRole('row', { name: /Yanis Benali/ }).getByText('En ligne', { exact: true })).toBeVisible();
  await expect(awa).toBeVisible();
  await expect(awa.getByText('En ligne', { exact: true })).toHaveCount(0);
  // Le professeur bat lui aussi : il est en ligne pour ses élèves.
  await expect.poll(async () => Boolean((await presence(page))?.seen[WEBER])).toBe(true);

  await live(page);
  await goesOffline(page, LEA);
  await expect(lea.getByText('En ligne', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Yanis Benali/ }).getByText('En ligne', { exact: true })).toBeVisible();
});

test('l’élève voit son professeur « En ligne » dans sa messagerie et sur son contrat', async ({ page }) => {
  await page.goto('/espace/messages?as=eleve-parcours&reset=1');
  const thread = page.getByRole('button', { name: /^Marie Weber/ });
  await expect(thread.getByText('En ligne', { exact: true })).toBeVisible();

  await page.goto('/espace/contrat?as=eleve-parcours');
  const card = page.locator('.lct-teacher');
  await expect(card.getByText('Marie Weber')).toBeVisible();
  await expect(card.getByText('En ligne', { exact: true })).toBeVisible();
  await live(page);
  await goesOffline(page, WEBER);
  await expect(card.getByText('En ligne', { exact: true })).toHaveCount(0);
});

test('sur téléphone, l’application passée en arrière-plan est aussitôt hors ligne, puis de nouveau en ligne au retour', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect.poll(async () => Boolean((await presence(page))?.seen[NORA])).toBe(true);
  await expect.poll(async () => (await presence(page))?.offline.includes(NORA)).toBe(false);

  const setVisibility = (state: 'hidden' | 'visible') => page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { value, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await setVisibility('hidden');
  await expect.poll(async () => (await presence(page))?.offline.includes(NORA)).toBe(true);
  await setVisibility('visible');
  await expect.poll(async () => (await presence(page))?.offline.includes(NORA)).toBe(false);
  await context.close();
});

test('temps réel partout : un nom changé ailleurs s’affiche sans rechargement (liste des comptes, carte du professeur)', async ({ page }) => {
  await page.goto('/espace/utilisateurs?as=admin&reset=1');
  await expect(page.getByRole('row', { name: /Léa Durand/ })).toBeVisible();
  await live(page);
  await page.evaluate((who) => {
    const user = (window as Window).linguacapMock?.state().users.find((item) => item.id === who);
    if (user) user.displayName = 'Léa Martin';
    (window as Window).linguacapRealtime?.emit({ kind: 'learner', learner: who });
  }, LEA);
  await expect(page.getByRole('row', { name: /Léa Martin/ })).toBeVisible();

  await page.goto('/espace/contrat?as=eleve-parcours&reset=1');
  const card = page.locator('.lct-teacher');
  await expect(card.getByText('Marie Weber')).toBeVisible();
  await live(page);
  await page.evaluate((who) => {
    const user = (window as Window).linguacapMock?.state().users.find((item) => item.id === who);
    if (user) user.displayName = 'Marie Weber-Schmidt';
    (window as Window).linguacapRealtime?.emit({ kind: 'accounts' });
  }, WEBER);
  await expect(card.getByText('Marie Weber-Schmidt')).toBeVisible();
});
