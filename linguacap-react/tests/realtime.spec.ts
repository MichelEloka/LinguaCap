import { expect as baseExpect, test, type Page } from '@playwright/test';

// Temps réel (EVO-065) et série de jours (EVO-066) sur le simulateur (`npm run dev:mock`, port 5191) : canal simulé
// (`window.linguacapRealtime` : emit, drop, restore, status), écran revisité affiché sans rechargement, mise à jour par un
// signal, témoin de coupure, pas de « Actualiser » sur tablette et téléphone, « tirer pour actualiser » permis dans le
// navigateur et bloqué dans l'application installée (EVO-132) ; carte « Ma série »,
// félicitations avec confettis une seule fois, série vue par le professeur et le suiveur.
// Séries de démonstration (mock-streak.ts) : Nora 4 jours (record 9), Léa 6 jours (record 12) ; `?serie=7` fixe une série
// de 7 jours à fêter.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEA = id(0x102);
const NORA = id(0x105);
const WEBER = id(0x201);

interface Realtime { emit(signal: unknown): void; drop(): void; restore(): void; status(): string }
type Window = typeof window & { linguacapRealtime?: Realtime; linguacapMock?: { state(): Record<string, unknown> } };

const live = (page: Page) => page.waitForFunction(() => (window as Window).linguacapRealtime?.status() === 'live');
const streakCard = (page: Page) => page.getByRole('region', { name: 'Ma série' });
const celebration = (page: Page) => page.getByRole('dialog', { name: 'Une semaine d’affilée !' });

test('série : carte « Ma série » avec flamme, semaine et prochain palier ; pastille dans l’en-tête', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  const card = streakCard(page);
  await expect(card).toBeVisible();
  await expect(card.getByText('4', { exact: true })).toBeVisible();
  await expect(card.getByText('jours prévus tenus d’affilée')).toBeVisible();
  await expect(card.getByText('Terminez la séance du jour pour passer à 5 jours.')).toBeVisible();
  await expect(card.getByText('Record : 9 jours')).toBeVisible();
  await expect(card.getByRole('list', { name: 'Cette semaine' }).getByRole('listitem')).toHaveCount(7);
  await expect(card.getByRole('progressbar', { name: 'Vers 7 jours' })).toHaveAttribute('aria-valuenow', '4');
  await expect(page.getByTitle('Série : 4 jours prévus tenus d’affilée, record 9 jours')).toBeVisible();
  // Aucune fête : le palier 3 de cette série est déjà fêté.
  await page.waitForTimeout(1_500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('félicitations : confettis et message au palier atteint, une seule fois', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1&serie=7');
  await expect(celebration(page)).toBeVisible();
  await expect(celebration(page).getByText('Sept jours prévus, sept jours tenus.')).toBeVisible();
  await expect(page.getByTestId('streak-confetti')).toBeAttached();
  await celebration(page).getByRole('button', { name: 'Continuer' }).click();
  await expect(celebration(page)).toHaveCount(0);
  await expect(streakCard(page).getByText('7', { exact: true })).toBeVisible();

  // Nouvelle ouverture de l'espace : le palier est fêté, rien ne revient.
  await page.goto('/espace?as=eleve-parcours');
  await expect(streakCard(page)).toBeVisible();
  await page.waitForTimeout(2_000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('félicitations sans animation quand l’utilisateur les limite : message seul, pas de confettis', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/espace?as=eleve-parcours&reset=1&serie=7');
  await expect(celebration(page)).toBeVisible();
  await expect(page.getByTestId('streak-confetti')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(celebration(page)).toHaveCount(0);
});

test('temps réel : écran revisité affiché sans rechargement, message reçu affiché par un signal', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(streakCard(page)).toBeVisible();
  await live(page);

  // Retour sur l'accueil : la lecture gardée s'affiche aussitôt, jamais le squelette de chargement.
  await page.evaluate(() => {
    const seen = window as Window & { sawSkeleton?: boolean };
    seen.sawSkeleton = false;
    new MutationObserver(() => {
      if (document.querySelector('[aria-label="Chargement de votre accueil…"]')) seen.sawSkeleton = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const navigation = page.getByRole('navigation', { name: 'Sections de l’application' });
  await navigation.getByRole('link', { name: /Mes messages/ }).click();
  await expect(page).toHaveURL(/\/espace\/messages/);
  // Liste chargée (sur ordinateur, le premier fil s'ouvre alors) avant de repartir ; EVO-145 : liste de l'onglet « Personnes ».
  await expect(page.getByRole('region', { name: 'Liste des personnes' }).getByRole('list', { name: 'Conversations' })).toBeVisible();
  await expect(page).toHaveURL(/fil=/);
  await navigation.getByRole('link', { name: /Aujourd’hui/ }).click();
  await expect(streakCard(page)).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { sawSkeleton?: boolean }).sawSkeleton)).toBe(false);

  // Un message du professeur arrive (écrit dans le simulateur, puis signalé) : la messagerie l'affiche sans rechargement.
  await navigation.getByRole('link', { name: /Mes messages/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const text = 'Bravo pour ta régularité, Nora !';
  await page.evaluate(({ learner, teacher, body }) => {
    const store = (window as Window).linguacapMock!.state() as { extensions: { exchanges: { messages: unknown[] } } };
    store.extensions.exchanges.messages.push({ id: crypto.randomUUID(), learnerId: learner, channel: 'teacher', authorId: teacher,
      authorRole: 'teacher', text: body, sentAt: new Date().toISOString(), clientId: null, alertId: null });
    (window as Window).linguacapRealtime!.emit({ kind: 'messages', learner });
  }, { learner: NORA, teacher: WEBER, body: text });
  await expect(page.getByText(text).first()).toBeVisible();
});

test('coupure du temps réel : témoin de reconnexion, retiré au retour du canal', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(streakCard(page)).toBeVisible();
  await live(page);
  await page.evaluate(() => (window as Window).linguacapRealtime!.drop());
  await expect(page.getByRole('status').filter({ hasText: 'Reconnexion…' })).toBeVisible();
  await page.evaluate(() => (window as Window).linguacapRealtime!.restore());
  await expect(page.getByRole('status').filter({ hasText: 'Reconnexion…' })).toHaveCount(0);
});

/** « Tirer pour actualiser » (EVO-132) : défilement élastique de la page et du corps (« auto » permis, « none » bloqué). */
const overscroll = (page: Page) => page.evaluate(() =>
  `${getComputedStyle(document.documentElement).overscrollBehaviorY} ${getComputedStyle(document.body).overscrollBehaviorY}`);
/** Fenêtre modale quelconque (tiroir, fenêtre) ouverte puis refermée dans la page. */
const withModal = async (page: Page, check: () => Promise<void>) => {
  await page.evaluate(() => { const dialog = document.createElement('dialog'); dialog.id = 'test-modal'; document.body.append(dialog); dialog.showModal(); });
  await check();
  await page.evaluate(() => { const dialog = document.getElementById('test-modal') as HTMLDialogElement; dialog.close(); dialog.remove(); });
};

test('tablette et téléphone : pas de « Actualiser », mais « tirer pour actualiser » dans le navigateur (EVO-132) ; ordinateur : « Actualiser » reste', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/espace/eleves?as=professeur&reset=1');
  await expect(page.getByRole('heading', { name: 'Mes élèves', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Actualiser' })).toBeHidden();
  expect(await overscroll(page)).toBe('auto auto');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/espace/eleves/${LEA}?as=professeur`);
  await expect(page.getByRole('heading', { name: 'Léa Durand', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Actualiser la fiche' })).toBeHidden();
  expect(await overscroll(page)).toBe('auto auto');
  // Fenêtre modale ou tiroir ouvert : un geste vers le bas ne recharge pas la page (contenu perdu).
  await withModal(page, async () => { expect(await overscroll(page)).toBe('none none'); });
  expect(await overscroll(page)).toBe('auto auto');

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/espace/eleves?as=professeur');
  await expect(page.getByRole('button', { name: 'Actualiser' })).toBeVisible();
  expect(await overscroll(page)).toBe('auto auto');
  // Connexion, dans le navigateur (visiteur sorti du simulateur) : le geste aussi.
  await page.evaluate(() => sessionStorage.setItem('linguacap-mock-sortie', '1'));
  await page.goto('/connexion');
  await expect(page.getByRole('heading', { name: 'Se connecter à LinguaKlar' })).toBeVisible();
  expect(await overscroll(page)).toBe('auto auto');
});

test.describe('application installée (EVO-132)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('écran d’accueil d’iPhone : « tirer pour actualiser » bloqué partout', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.goto('/espace?as=eleve-parcours&reset=1');
    await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
    expect(await overscroll(page)).toBe('none none');
    await page.evaluate(() => sessionStorage.setItem('linguacap-mock-sortie', '1'));
    await page.goto('/connexion');
    await expect(page.getByRole('heading', { name: 'Se connecter à LinguaKlar' })).toBeVisible();
    expect(await overscroll(page)).toBe('none none');
  });

  test('appli Android : reconnue à sa première page, le geste reste bloqué aux pages suivantes', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('test.app-opened')) return;
      sessionStorage.setItem('test.app-opened', '1');
      Object.defineProperty(Document.prototype, 'referrer', { get: () => 'android-app://org.linguacap.app/' });
    });
    await page.goto('/espace?as=eleve-parcours&reset=1');
    await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
    expect(await overscroll(page)).toBe('none none');
    await page.reload();
    await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
    expect(await overscroll(page)).toBe('none none');
  });

  test('appli installée depuis le navigateur (affichage standalone) : bloqué ; la fenêtre modale ne le débloque pas', async ({ page }) => {
    await page.addInitScript(() => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query: string) => query.includes('display-mode: standalone')
        ? { ...original(query), matches: true, media: query } as MediaQueryList : original(query);
    });
    await page.goto('/espace?as=eleve-parcours&reset=1');
    await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
    expect(await overscroll(page)).toBe('none none');
    await withModal(page, async () => { expect(await overscroll(page)).toBe('none none'); });
    expect(await overscroll(page)).toBe('none none');
  });
});

test('série vue par le professeur (fiche) et par le suiveur (synthèse), sans fête', async ({ page }) => {
  await page.goto(`/espace/eleves/${LEA}?as=professeur&reset=1`);
  await expect(page.getByRole('heading', { name: 'Léa Durand', level: 1 })).toBeVisible();
  await expect(page.getByTitle('Série : 6 jours prévus tenus d’affilée, record 12 jours')).toBeVisible();

  await page.goto('/espace?as=suiveur&reset=1');
  await expect(page.getByRole('heading', { name: 'Léa Durand', level: 1 })).toBeVisible();
  await expect(page.getByTitle('Série : 6 jours prévus tenus d’affilée, record 12 jours')).toBeVisible();
  await expect(page.getByText('jours prévus tenus d’affilée', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
