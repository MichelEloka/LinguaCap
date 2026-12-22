import { expect as baseExpect, test, type Page } from '@playwright/test';

// Vignettes de notification (EVO-146) sur le simulateur : ce qui arrive pendant qu'on est connecté s'annonce dans une
// vignette (en bas à droite sur ordinateur, en haut sur téléphone), 6 secondes sauf « À traiter » et messages, 3 au plus,
// rien pendant un écran concentré (regroupé à la sortie), rien pour une conversation ouverte, un seul onglet.
// Les avis sont écrits dans l'état du simulateur puis signalés (`window.linguacapRealtime.emit`), comme le ferait Suivi.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const NORA = id(0x105);
const WEBER = id(0x201);

interface Realtime { emit(signal: unknown): void; status(): string }
type Window = typeof window & { linguacapRealtime?: Realtime; linguacapMock?: { state(): Record<string, unknown> } };
interface Avis { id?: string; kind: string; title: string; body: string; link: string | null }

const region = (page: Page) => page.getByRole('log', { name: 'Notifications reçues' });
const vignette = (page: Page, name: string | RegExp) => region(page).getByRole('article', { name });
const bell = (page: Page) => page.locator('.ws-bell');

/** Espace ouvert, temps réel en direct et premier résumé reçu (référence des vignettes). */
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForFunction(() => (window as Window).linguacapRealtime?.status() === 'live');
  await expect(page.locator('.nt-region[data-ready="true"]')).toBeAttached();
}

/** Avis écrits pour `recipient` (du plus ancien au plus récent), puis signalés. */
async function addAvis(page: Page, items: Avis[], recipient = NORA) {
  await page.evaluate(({ list, to }) => {
    const store = (window as Window).linguacapMock!.state() as { extensions: { exchanges: { notifications: unknown[] } } };
    const start = Date.now() - list.length;
    list.forEach((item, index) => store.extensions.exchanges.notifications.push({
      id: item.id ?? crypto.randomUUID(), recipientId: to, kind: item.kind, title: item.title, body: item.body, link: item.link,
      learnerId: null, createdAt: new Date(start + index).toISOString(), readAt: null,
    }));
    (window as Window).linguacapRealtime!.emit({ kind: 'notifications' });
  }, { list: items, to: recipient });
}

/** Message du professeur à Nora, écrit dans le simulateur puis signalé. */
async function teacherMessage(page: Page, text: string) {
  await page.evaluate(({ learner, teacher, body }) => {
    const store = (window as Window).linguacapMock!.state() as { extensions: { exchanges: { messages: unknown[] } } };
    store.extensions.exchanges.messages.push({ id: crypto.randomUUID(), learnerId: learner, channel: 'teacher', authorId: teacher,
      authorRole: 'teacher', text: body, sentAt: new Date().toISOString(), clientId: null, alertId: null });
    (window as Window).linguacapRealtime!.emit({ kind: 'messages', learner });
  }, { learner: NORA, teacher: WEBER, body: text });
}

const classAvis: Avis = {
  kind: 'class_added', title: 'Vous faites partie de la classe « Allemand 2de B »',
  body: 'Retrouvez vos camarades, leur progression et le classement de la classe.', link: '/espace/classes',
};

test('ordinateur : vignette en bas à droite, cloche animée, focus gardé ; « Voir » ouvre le lien et marque l’avis lu', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, '/espace?as=eleve-parcours&reset=1');
  await expect(region(page)).toHaveAttribute('aria-live', 'polite');
  const focused = await page.evaluate(() => document.activeElement?.tagName);
  await addAvis(page, [{ ...classAvis, id: id(0x146001) }]);

  const card = vignette(page, classAvis.title);
  await expect(card).toBeVisible();
  await expect(card.getByText('Classes', { exact: true })).toBeVisible();
  await expect(card.getByText(classAvis.body)).toBeVisible();
  await expect(bell(page)).toHaveClass(/is-ringing/);
  expect(await page.evaluate(() => document.activeElement?.tagName), 'Jamais de prise du focus').toBe(focused);
  const box = (await card.boundingBox())!;
  expect(1440 - (box.x + box.width)).toBeLessThan(40);
  expect(900 - (box.y + box.height)).toBeLessThan(40);
  await page.screenshot({ path: test.info().outputPath('vignette-ordinateur.png') });

  await card.getByRole('button', { name: 'Voir' }).click();
  await expect(page).toHaveURL(/\/espace\/classes$/);
  await expect(card).toHaveCount(0);
  await expect.poll(() => page.evaluate((avisId) => {
    const store = (window as Window).linguacapMock!.state() as { extensions: { exchanges: { notifications: { id: string; readAt: string | null }[] } } };
    return store.extensions.exchanges.notifications.find((item) => item.id === avisId)?.readAt ?? null;
  }, id(0x146001))).not.toBeNull();
});

test('6 secondes, en pause au survol ; « Fermer » la retire sans marquer l’avis lu', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await open(page, '/espace?as=eleve-parcours&reset=1');
  await addAvis(page, [classAvis]);
  const card = vignette(page, classAvis.title);
  await expect(card).toBeVisible();
  await card.hover();
  await page.waitForTimeout(7_500);
  await expect(card, 'En pause tant que la souris la survole').toBeVisible();
  await page.mouse.move(5, 5);
  await expect(card).toHaveCount(0, { timeout: 9_000 });

  await addAvis(page, [{ ...classAvis, title: 'Vous faites partie de la classe « Allemand 1re A »' }]);
  const second = vignette(page, 'Vous faites partie de la classe « Allemand 1re A »');
  await second.getByRole('button', { name: 'Fermer la notification' }).click();
  await expect(second).toHaveCount(0);
  await expect(bell(page)).toHaveAccessibleName(/Notifications, \d+ nouvelle/);
});

test('au plus 3 vignettes : au-delà, « N nouvelles notifications » ouvre la cloche', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await open(page, '/espace?as=eleve-parcours&reset=1');
  await addAvis(page, [1, 2, 3, 4].map((n) => ({ ...classAvis, title: `Avis numéro ${n}` })));
  await expect(region(page).getByRole('article')).toHaveCount(3);
  const grouped = vignette(page, '2 nouvelles notifications');
  await expect(grouped).toBeVisible();
  await expect(vignette(page, 'Avis numéro 3')).toBeVisible();
  await expect(vignette(page, 'Avis numéro 4')).toBeVisible();
  await expect(vignette(page, 'Avis numéro 1')).toHaveCount(0);
  await grouped.getByRole('button', { name: 'Voir' }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
  await expect(region(page).getByRole('article')).toHaveCount(2);
});

test('écran concentré (partie) : aucune vignette ni animation, puis « Pendant votre partie : 2 notifications » à la sortie', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await open(page, '/espace/jeux/paires?as=eleve-parcours&reset=1');
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('list', { name: 'Cartes de Paires' }).getByRole('button')).toHaveCount(12);
  await addAvis(page, [{ ...classAvis, title: 'Pendant la partie, un' }, { ...classAvis, title: 'Pendant la partie, deux' }]);
  await expect(bell(page)).toHaveAccessibleName(/Notifications, \d+ nouvelle/);
  await page.waitForTimeout(1_500);
  await expect(region(page).getByRole('article')).toHaveCount(0);
  await expect(bell(page)).not.toHaveClass(/is-ringing/);

  await page.getByRole('navigation', { name: 'Sections de l’application' }).getByRole('link', { name: /Aujourd’hui/ }).click();
  const grouped = vignette(page, 'Pendant votre partie : 2 notifications');
  await expect(grouped).toBeVisible();
  await grouped.getByRole('button', { name: 'Voir' }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
});

test('message : vignette sans le texte, gardée jusqu’à sa fermeture ; rien quand la conversation est ouverte', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await open(page, '/espace?as=eleve-parcours&reset=1');
  const text = 'On se voit jeudi pour l’oral ?';
  await teacherMessage(page, text);
  const card = vignette(page, 'Nouveau message de Marie Weber');
  await expect(card).toBeVisible();
  await expect(region(page).getByText(text)).toHaveCount(0);
  await page.waitForTimeout(7_000);
  await expect(card, 'Un message reste jusqu’à sa fermeture').toBeVisible();
  // Elle reste aussi quand on change de section.
  await page.getByRole('navigation', { name: 'Sections de l’application' }).getByRole('link', { name: /Exercices/ }).click();
  await expect(page).toHaveURL(/\/espace\/exercices/);
  await expect(card).toBeVisible();

  await card.getByRole('button', { name: 'Voir' }).click();
  await expect(page).toHaveURL(new RegExp(`fil=${NORA}(%2F|/)teacher`));
  await expect(card).toHaveCount(0);
  await expect(page.getByText(text).first()).toBeVisible();
  await teacherMessage(page, 'Et vendredi ?');
  await expect(page.getByText('Et vendredi ?').first()).toBeVisible();
  await page.waitForTimeout(1_500);
  await expect(region(page).getByRole('article')).toHaveCount(0);
});

test('« À traiter » : la demande d’adhésion reçue par le principal reste jusqu’à sa fermeture', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await open(page, '/espace?as=professeur&reset=1');
  await page.evaluate(() => {
    const store = (window as Window).linguacapMock!.state() as { extensions: { schools: { schools: { principalId: string; members: unknown[] }[] } } };
    const school = store.extensions.schools.schools.find((item) => item.principalId === '00000000-0000-4000-8000-000000000201')!;
    school.members.push({ id: '00000000-0000-4000-8000-000000146999', role: 'learner', status: 'pending', requestedAt: new Date().toISOString(),
      joinedAt: null, message: null, referentId: null });
    (window as Window).linguacapRealtime!.emit({ kind: 'school' });
  });
  const card = vignette(page, 'Demandes d’adhésion');
  await expect(card).toBeVisible();
  await expect(card.getByText('À traiter', { exact: true })).toBeVisible();
  // Deux demandes attendaient déjà (référence, rien d'annoncé) : la troisième s'annonce.
  await expect(card.getByText(/^3 en attente/)).toBeVisible();
  await page.waitForTimeout(7_000);
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Voir' }).click();
  await expect(page).toHaveURL(/\/espace\/ecole\?onglet=demandes$/);
});

test('téléphone, thème sombre : vignette en haut de l’écran, cibles de 44 px ; mouvement réduit : cloche immobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await open(page, '/espace?as=eleve-parcours&reset=1');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await addAvis(page, [classAvis]);
  const card = vignette(page, classAvis.title);
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.y).toBeLessThan(60);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  for (const name of ['Voir', 'Fermer la notification']) {
    expect((await card.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  // Fond sombre : la vignette suit le thème.
  const background = await card.evaluate((node) => getComputedStyle(node).backgroundColor);
  const [r, g, b] = (background.match(/\d+/g) ?? ['255', '255', '255']).map(Number);
  expect((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255).toBeLessThan(0.35);
  expect(await page.locator('.ws-bell svg').first().evaluate((node) => getComputedStyle(node).animationName)).toBe('none');
  await page.screenshot({ path: test.info().outputPath('vignette-telephone-sombre.png') });
});

test('téléphone : une seule vignette, la plus récente ; « N autres notifications » ouvre la cloche, fermer montre la suivante', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/espace?as=eleve-parcours&reset=1');
  await addAvis(page, [1, 2, 3].map((n) => ({ ...classAvis, title: `Avis numéro ${n}` })));
  await expect(vignette(page, 'Avis numéro 3')).toBeVisible();
  await expect(region(page).getByRole('article')).toHaveCount(1);
  const pile = region(page).getByRole('button', { name: /2 autres notifications/ });
  await expect(pile).toBeVisible();
  // Discrète : la vignette et sa ligne tiennent en haut de l'écran, sous 160 px.
  const bottom = await pile.boundingBox();
  expect(bottom!.y + bottom!.height).toBeLessThan(160);
  expect(bottom!.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: test.info().outputPath('vignette-telephone-une.png') });
  // Fermer la plus récente montre la suivante ; la ligne compte une notification de moins.
  await vignette(page, 'Avis numéro 3').getByRole('button', { name: 'Fermer la notification' }).click();
  await expect(vignette(page, 'Avis numéro 2')).toBeVisible();
  await expect(region(page).getByRole('button', { name: /1 autre notification/ })).toBeVisible();
  await region(page).getByRole('button', { name: /1 autre notification/ }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible();
  await expect(region(page).getByRole('button', { name: /autres? notifications?/ })).toHaveCount(0);
});

test('deux onglets ouverts : un seul montre la vignette', async ({ context }) => {
  const first = await context.newPage();
  const second = await context.newPage();
  for (const page of [first, second]) {
    await page.setViewportSize({ width: 1280, height: 860 });
    await open(page, '/espace?as=eleve-parcours&reset=1');
  }
  const shared = { ...classAvis, id: id(0x146777), title: 'Une seule vignette pour deux onglets' };
  await addAvis(first, [shared]);
  await addAvis(second, [shared]);
  await expect.poll(async () => (await vignette(first, shared.title).count()) + (await vignette(second, shared.title).count())).toBe(1);
  await first.waitForTimeout(1_500);
  expect((await vignette(first, shared.title).count()) + (await vignette(second, shared.title).count())).toBe(1);
});
