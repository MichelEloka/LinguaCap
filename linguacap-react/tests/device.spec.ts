import { expect as baseExpect, test, type Page } from '@playwright/test';

// Téléphone, tablette et appareil (EVO-077 à EVO-079, EVO-084) :
// - vitrine dans tout navigateur, téléphone compris ; dans l'application installée, l'adresse d'accueil mène à la
//   connexion (démonstration, port 5183) ;
// - « Préparer cet appareil » après une connexion : notifications, micro (simulés), empreinte, son, photos ;
// - déverrouillage par empreinte avec un lecteur d'empreinte virtuel de Chrome (WebAuthn), sur « localhost » (une
//   adresse IP ne peut pas porter de clé WebAuthn).
const expect = baseExpect.configure({ timeout: 15_000 });
const mock = process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191';
const mockLocal = mock.replace('127.0.0.1', 'localhost');
const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

test.describe('téléphone', () => {
  test.use({ userAgent: android, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('dans le navigateur, la vitrine reste l’adresse d’accueil, sans débordement', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByRole('link', { name: 'LinguaKarl, accueil' }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // Le logo de la page de connexion ramène à la vitrine.
    await page.goto('/connexion');
    await page.getByRole('link', { name: 'LinguaKarl, page d’accueil' }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  });

  test('dans l’application installée, l’adresse d’accueil mène à la connexion, sans vitrine', async ({ page }) => {
    // Application installée depuis le navigateur : affichage « standalone » du manifeste.
    await page.addInitScript(() => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query: string) => query.includes('display-mode: standalone')
        ? { ...original(query), matches: true, media: query } as MediaQueryList : original(query);
    });
    await page.goto('/');
    await expect(page).toHaveURL(/\/connexion$/);
    await expect(page.getByRole('heading', { name: 'Se connecter à LinguaKarl' })).toBeVisible();
    // Le logo de la page de connexion ne ramène pas à la vitrine.
    await expect(page.getByRole('link', { name: 'LinguaKarl, page d’accueil' })).toHaveCount(0);
  });

  test('l’appli Android, reconnue à sa première page, reste sans vitrine dans la session', async ({ page }) => {
    // L'appli ne se signale qu'à la page qu'elle ouvre (provenance « android-app:// ») ; les suivantes s'en souviennent.
    await page.addInitScript(() => {
      if (sessionStorage.getItem('test.app-opened')) return;
      sessionStorage.setItem('test.app-opened', '1');
      Object.defineProperty(Document.prototype, 'referrer', { get: () => 'android-app://org.linguacap.app/' });
    });
    await page.goto('/connexion');
    await expect(page.getByRole('heading', { name: 'Se connecter à LinguaKarl' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'LinguaKarl, page d’accueil' })).toHaveCount(0);
    await page.goto('/');
    await expect(page).toHaveURL(/\/connexion$/);
  });
});

test('sur ordinateur, la vitrine reste l’adresse d’accueil', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await expect(page.getByRole('link', { name: 'LinguaKarl, accueil' }).first()).toBeVisible();
});

async function openFreshSpace(page: Page, base = mock) {
  await page.goto(`${base}/espace?as=eleve-parcours&reset=1`);
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  // Connexion par mot de passe qui vient d'aboutir (le simulateur ouvre la session sans l'écran de connexion).
  await page.evaluate(() => sessionStorage.setItem('linguacap.just-signed-in', '1'));
  await page.goto(`${base}/espace?as=eleve-parcours`);
}

test('après une connexion, l’espace propose de préparer l’appareil', async ({ page }) => {
  await openFreshSpace(page);
  const sheet = page.getByRole('dialog', { name: 'Préparer cet appareil' });
  await expect(sheet).toBeVisible();
  for (const row of ['Notifications', 'Micro', 'Son', 'Photos et fichiers']) {
    await expect(sheet.getByText(row, { exact: true })).toBeVisible();
  }

  const notifications = sheet.getByRole('listitem').filter({ hasText: 'Notifications' });
  await notifications.getByRole('button', { name: 'Autoriser' }).click();
  await expect(notifications.getByText('Autorisées')).toBeVisible();
  await expect(page.getByText('Notifications activées sur cet appareil.')).toBeVisible();

  const microphone = sheet.getByRole('listitem').filter({ hasText: 'Micro' });
  await microphone.getByRole('button', { name: 'Autoriser' }).click();
  await expect(microphone.getByText('Autorisé', { exact: true })).toBeVisible();

  await sheet.getByRole('button', { name: 'Terminé' }).click();
  await expect(sheet).toBeHidden();

  // Proposée une seule fois par connexion.
  await page.reload();
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await page.waitForTimeout(1800);
  await expect(page.getByRole('dialog', { name: 'Préparer cet appareil' })).toHaveCount(0);

  // L'appareil est abonné et les mêmes réglages restent dans « Mon profil › Préférences ».
  await page.goto(`${mock}/espace/profil?as=eleve-parcours&onglet=preferences`);
  const device = page.getByRole('region', { name: 'Cet appareil' }).or(page.locator('section', { hasText: 'Cet appareil' }).first());
  await expect(device.getByText('Autorisées')).toBeVisible();
  await page.goto(`${mock}/espace/profil?as=eleve-parcours&onglet=notifications`);
  await expect(page.getByRole('switch', { name: /Notifications sur cet appareil/ })).toBeChecked();
});

/**
 * Prochaine page : dernière utilisation 31 minutes plus tôt. Posée avant le chargement de l'application (en quittant la
 * page, l'espace retient l'heure de départ, qui écraserait une valeur posée plus tôt).
 */
async function agedNextLoad(page: Page) {
  await page.evaluate(() => sessionStorage.setItem('test.aged', '1'));
}

test.describe('empreinte', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('test.aged') !== '1') return;
      sessionStorage.removeItem('test.aged');
      localStorage.setItem('linguacap.last-active', String(Date.now() - 31 * 60 * 1000));
    });
  });

  test('activée dans le profil, elle rouvre l’espace verrouillé après 30 minutes sans utilisation', async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });

    await page.goto(`${mockLocal}/espace/profil?as=eleve-parcours&reset=1&onglet=preferences`);
    const row = page.getByRole('listitem').filter({ hasText: 'Empreinte digitale' });
    await row.getByRole('button', { name: 'Activer' }).click();
    await expect(page.getByText(/Empreinte activée/)).toBeVisible();
    await expect(row.getByText('Activée', { exact: true })).toBeVisible();

    // Moins de 30 minutes : rien n'est demandé.
    await page.goto(`${mockLocal}/espace?as=eleve-parcours`);
    await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
    await expect(page.getByRole('dialog', { name: /Bonjour Nora/ })).toHaveCount(0);

    // 31 minutes sans utilisation, empreinte d'abord refusée par le lecteur : l'espace reste verrouillé.
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await agedNextLoad(page);
    await page.reload();
    const lock = page.getByRole('dialog', { name: 'Bonjour Nora' });
    await expect(lock).toBeVisible();
    await expect(lock.getByText(/verrouillé après 30 minutes/)).toBeVisible();
    await lock.getByRole('button', { name: 'Déverrouiller avec l’empreinte' }).click();
    await expect(lock.getByRole('alert')).toBeVisible();
    await expect(lock).toBeVisible();

    // Empreinte reconnue : l'espace se rouvre là où il était.
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
    await lock.getByRole('button', { name: 'Déverrouiller avec l’empreinte' }).click();
    await expect(lock).toBeHidden();
    await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
    expect(await page.evaluate(() => document.getElementById('root')?.hasAttribute('inert'))).toBe(false);

    // Textes juridiques à accepter pendant le verrou : une seule fenêtre à la fois, le verrou d'abord, les textes ensuite.
    const terms = page.getByRole('dialog', { name: 'Conditions d’utilisation et confidentialité' });
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await agedNextLoad(page);
    await page.goto(`${mockLocal}/espace?as=eleve-parcours&textes-a-accepter`);
    await expect(lock).toBeVisible();
    await expect(lock.getByRole('button', { name: 'Déverrouiller avec l’empreinte' })).toBeEnabled();
    await expect(terms).toHaveCount(0);
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
    await lock.getByRole('button', { name: 'Déverrouiller avec l’empreinte' }).click();
    await expect(lock).toBeHidden();
    await expect(terms).toBeVisible();
    await terms.getByRole('button', { name: 'J’accepte' }).click();
    await expect(terms).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();

    // Désactivée dans le profil : plus de verrou.
    await page.goto(`${mockLocal}/espace/profil?as=eleve-parcours&onglet=preferences`);
    await page.getByRole('listitem').filter({ hasText: 'Empreinte digitale' }).getByRole('button', { name: 'Désactiver' }).click();
    await agedNextLoad(page);
    await page.goto(`${mockLocal}/espace?as=eleve-parcours`);
    await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Bonjour Nora' })).toHaveCount(0);
  });
});
