import { readFileSync } from 'node:fs';
import { expect as baseExpect, test, type Page } from '@playwright/test';
import { generatedPublicFiles, hostedPublicFiles } from '../hosted-public';
import { installHead } from '../src/seo/app-heads';
import { shareImage } from '../src/seo/site';

// Application installable sur le simulateur : bandeau des téléphones dans l'espace, guide (menu du compte, page publique
// /application, vitrine, connexion), invite d'installation du navigateur simulée (`beforeinstallprompt`), appli déjà
// ouverte depuis l'écran d'accueil.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const INSTALLED = 'LinguaKarl est installée : retrouvez-la sur votre écran d’accueil.';

const banner = (page: Page) => page.getByRole('complementary', { name: 'Installer l’application' });
const guide = (page: Page) => page.getByRole('dialog', { name: 'Installer l’application' });

/** Invite d'installation simulée : `prompt()` est compté, le choix vient de `window.__installChoice` (accepté par défaut). */
async function offerInstall(page: Page) {
  await page.evaluate(() => {
    const scope = window as unknown as { __prompted?: number; __installChoice?: 'accepted' | 'dismissed' };
    let choose: (choice: { outcome: string }) => void = () => undefined;
    const userChoice = new Promise<{ outcome: string }>((resolve) => { choose = resolve; });
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      userChoice,
      prompt: async () => { scope.__prompted = (scope.__prompted ?? 0) + 1; choose({ outcome: scope.__installChoice ?? 'accepted' }); },
    });
    window.dispatchEvent(event);
  });
}
const prompted = (page: Page) => page.evaluate(() => (window as unknown as { __prompted?: number }).__prompted ?? 0);

async function asVisitor(page: Page) {
  await page.addInitScript(() => { if (!/[?&]as=/.test(window.location.search)) window.sessionStorage.setItem('linguacap-mock-sortie', '1'); });
}

test.describe('Android', () => {
  test.use({ userAgent: ANDROID, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

  test('bandeau : « Installer » ouvre l’invite du système, puis disparaît avec l’entrée du menu', async ({ page }) => {
    await page.goto('/espace?as=eleve-parcours&reset=1');
    await expect(banner(page)).toBeVisible();
    // Avant l'invite du navigateur : le bandeau mène au guide.
    await expect(banner(page).getByRole('button', { name: 'Comment faire' })).toBeVisible();
    await offerInstall(page);
    await banner(page).getByRole('button', { name: 'Installer', exact: true }).click();
    await expect.poll(() => prompted(page)).toBe(1);
    await expect(page.getByText(INSTALLED)).toBeVisible();
    await expect(banner(page)).toBeHidden();
    await page.getByRole('button', { name: /^Compte de / }).click();
    await expect(page.getByRole('menuitem', { name: 'Mon profil' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Installer l’application' })).toHaveCount(0);
  });

  test('« Plus tard » masque le bandeau, rechargement compris ; le menu du compte garde le guide Android', async ({ page }) => {
    await page.goto('/espace?as=eleve-parcours&reset=1');
    await banner(page).getByRole('button', { name: 'Plus tard' }).click();
    await expect(banner(page)).toBeHidden();
    await page.reload();
    await expect(page.getByRole('button', { name: /^Compte de / })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);

    await page.getByRole('button', { name: /^Compte de / }).click();
    await page.getByRole('menuitem', { name: 'Installer l’application' }).click();
    const first = guide(page).locator('.ins-platform').first();
    await expect(first.getByRole('heading', { level: 3 })).toHaveText('Android');
    await expect(first.getByText('Votre appareil')).toBeVisible();
    await expect(first).toContainText('« Installer l’application »');
    await guide(page).getByRole('button', { name: 'Fermer' }).click();
    await expect(guide(page)).toBeHidden();
  });

  test('pas de bandeau pendant une séance ou une leçon', async ({ page }) => {
    await page.goto('/espace/bibliotheque/b1000000-0000-4000-8000-0000000000a1/a1-hallo-dialog?as=eleve-suivi&reset=1');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
  });

  test('appli ouverte depuis l’écran d’accueil : ni bandeau ni entrée de menu, la page le confirme', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.goto('/espace?as=eleve-parcours&reset=1');
    await expect(page.getByRole('button', { name: /^Compte de / })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Compte de / }).click();
    await expect(page.getByRole('menuitem', { name: 'Mon profil' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Installer l’application' })).toHaveCount(0);
    await page.goto('/application');
    await expect(page.getByText('LinguaKarl est installée sur cet appareil')).toBeVisible();
  });
});

test.describe('iPhone', () => {
  test.use({ userAgent: IPHONE, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('bandeau « Comment faire » : guide iPhone en premier, Partager puis « Sur l’écran d’accueil »', async ({ page }) => {
    await page.goto('/espace?as=eleve-parcours&reset=1');
    await banner(page).getByRole('button', { name: 'Comment faire' }).click();
    const first = guide(page).locator('.ins-platform').first();
    await expect(first.getByRole('heading', { level: 3 })).toHaveText('iPhone et iPad');
    await expect(first.getByText('Votre appareil')).toBeVisible();
    await expect(first).toContainText('Partager');
    await expect(first).toContainText('Sur l’écran d’accueil');
    // Safari ne propose aucune invite programmable : pas de bouton d'installation direct.
    await expect(guide(page).getByRole('button', { name: 'Installer LinguaKarl' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('balises de l’écran d’accueil : plein écran, titre, icône et bords de l’écran', async ({ page }) => {
    await asVisitor(page);
    await page.goto('/application');
    await expect(page.getByRole('heading', { name: 'LinguaKlar sur votre téléphone et votre ordinateur', level: 1 })).toBeVisible();
    const meta = (name: string) => page.locator(`meta[name="${name}"]`);
    await expect(meta('apple-mobile-web-app-capable')).toHaveAttribute('content', 'yes');
    await expect(meta('apple-mobile-web-app-title')).toHaveAttribute('content', 'LinguaKarl');
    await expect(meta('viewport')).toHaveAttribute('content', /viewport-fit=cover/);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/icons/apple-touch-icon.png');
    const first = page.locator('.ins-platform').first();
    await expect(first.getByRole('heading', { level: 3 })).toHaveText('iPhone et iPad');
  });
});

test('vitrine et connexion mènent au guide ; sur ordinateur, l’invite du navigateur installe directement', async ({ page }) => {
  await asVisitor(page);
  await page.goto('/?reset=1');
  const section = page.locator('#application');
  await expect(section.getByRole('heading', { name: 'LinguaKlar dans votre poche et sur votre ordinateur.' })).toBeVisible();
  await section.getByRole('link', { name: 'Comment l’installer' }).click();
  await expect(page).toHaveURL(/\/application$/);
  await expect(page.getByRole('heading', { name: 'LinguaKlar sur votre téléphone et votre ordinateur', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Android', level: 3 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'iPhone et iPad', level: 3 })).toBeVisible();
  // Ordinateur (EVO-115) : son guide en premier, Chrome et Edge reconnus, Safari sur Mac, Firefox expliqué.
  const first = page.locator('.ins-platform').first();
  await expect(first.getByRole('heading', { level: 3 })).toHaveText('Ordinateur (PC et Mac)');
  await expect(first.getByText('Votre appareil')).toBeVisible();
  await expect(first.getByRole('heading', { name: /^Chrome et Edge/, level: 4 })).toContainText('Votre navigateur');
  await expect(first.getByRole('heading', { name: /^Safari sur Mac/, level: 4 })).not.toContainText('Votre navigateur');
  await expect(first).toContainText('Fichier › Ajouter au Dock');
  await expect(first).toContainText('Firefox ne permet pas d’installer une application web sur ordinateur');
  await expect(page.getByText('Votre appareil')).toHaveCount(1);
  await expect(page).toHaveTitle(installHead.title);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // Invite refusée : le bouton disparaît (une invite ne sert qu'une fois), rien n'est annoncé.
  await offerInstall(page);
  await page.evaluate(() => { (window as unknown as { __installChoice?: string }).__installChoice = 'dismissed'; });
  await page.getByRole('button', { name: 'Installer LinguaKarl' }).click();
  await expect.poll(() => prompted(page)).toBe(1);
  await expect(page.getByRole('button', { name: 'Installer LinguaKarl' })).toHaveCount(0);
  await expect(page.getByText(INSTALLED)).toHaveCount(0);

  await page.getByRole('contentinfo').getByRole('link', { name: 'Application', exact: true }).click();
  await expect(page).toHaveURL(/\/application$/);
  await page.goto('/connexion');
  await page.getByRole('link', { name: 'Installer l’application sur cet appareil' }).click();
  await expect(page.getByRole('heading', { name: 'LinguaKlar sur votre téléphone et votre ordinateur', level: 1 })).toBeVisible();
});

const DESKTOP_INSTALLED = 'LinguaKlar est installée : elle s’ouvre dans sa propre fenêtre et se retrouve parmi vos applications.';

test('ordinateur : bandeau seulement quand Chrome ou Edge proposent l’installation ; le menu du compte propose le guide (EVO-115)', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('button', { name: /^Compte de / })).toBeVisible();
  // Sans invite du navigateur (déjà installée, navigateur qui n'installe pas) : pas de bandeau.
  await expect(banner(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Compte de / }).click();
  await page.getByRole('menuitem', { name: 'Installer l’application' }).click();
  await expect(guide(page).locator('.ins-platform').first().getByRole('heading', { level: 3 })).toHaveText('Ordinateur (PC et Mac)');
  await expect(guide(page).getByRole('heading', { name: 'Android', level: 3 })).toBeVisible();
  await expect(guide(page).getByRole('heading', { name: 'iPhone et iPad', level: 3 })).toBeVisible();
  await guide(page).getByRole('button', { name: 'Fermer' }).click();

  // Invite de Chrome : le bandeau propose « Installer », qui ouvre la fenêtre du système.
  await offerInstall(page);
  await expect(banner(page)).toBeVisible();
  await expect(banner(page)).toContainText('Dans sa propre fenêtre, avec son icône dans le Dock ou la barre des tâches.');
  await banner(page).getByRole('button', { name: 'Installer', exact: true }).click();
  await expect.poll(() => prompted(page)).toBe(1);
  await expect(page.getByText(DESKTOP_INSTALLED)).toBeVisible();
  await expect(banner(page)).toBeHidden();
});

test.describe('Firefox sur ordinateur', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0' });

  test('pas de bandeau ; le guide dit que Firefox n’installe pas et renvoie vers Chrome, Edge ou Safari', async ({ page }) => {
    await page.goto('/espace?as=eleve-parcours&reset=1');
    await expect(page.getByRole('button', { name: /^Compte de / })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Compte de / }).click();
    await page.getByRole('menuitem', { name: 'Installer l’application' }).click();
    await expect(guide(page).getByText('Firefox ne sait pas installer LinguaKlar sur ordinateur')).toBeVisible();
    await expect(guide(page).getByRole('heading', { name: /^Chrome et Edge/, level: 4 })).not.toContainText('Votre navigateur');
  });
});

test.describe('Safari sur Mac', () => {
  const safari = (version: string) => `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Safari/605.1.15`;

  test.describe('Safari 17', () => {
    test.use({ userAgent: safari('17.2') });
    test('bandeau « Comment faire » vers « Fichier › Ajouter au Dock »', async ({ page }) => {
      await page.goto('/espace?as=eleve-parcours&reset=1');
      await banner(page).getByRole('button', { name: 'Comment faire' }).click();
      const first = guide(page).locator('.ins-platform').first();
      await expect(first.getByRole('heading', { name: /^Safari sur Mac/, level: 4 })).toContainText('Votre navigateur');
      await expect(first).toContainText('Fichier › Ajouter au Dock');
      await expect(guide(page).getByRole('button', { name: 'Installer LinguaKarl' })).toHaveCount(0);
    });
  });

  test.describe('Safari 16', () => {
    test.use({ userAgent: safari('16.6') });
    test('pas de bandeau (pas d’« Ajouter au Dock »), le guide reste dans le menu', async ({ page }) => {
      await page.goto('/espace?as=eleve-parcours&reset=1');
      await expect(page.getByRole('button', { name: /^Compte de / })).toBeVisible();
      await expect(banner(page)).toHaveCount(0);
      await page.getByRole('button', { name: /^Compte de / }).click();
      await expect(page.getByRole('menuitem', { name: 'Installer l’application' })).toBeVisible();
    });
  });
});

test('appli installée sur ordinateur : ni bandeau ni entrée de menu, même avec une invite', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => query.includes('display-mode: standalone')
      ? { ...original(query), matches: true, media: query } as MediaQueryList : original(query);
  });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('button', { name: /^Compte de / })).toBeVisible();
  await offerInstall(page);
  await expect(banner(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Compte de / }).click();
  await expect(page.getByRole('menuitem', { name: 'Mon profil' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Installer l’application' })).toHaveCount(0);
});

test('version hébergée : le manifeste, le service worker et tout ce qu’ils citent sont publiés', () => {
  const published = new Set([...hostedPublicFiles(), ...generatedPublicFiles]);
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const manifest = JSON.parse(read('../public/manifest.webmanifest')) as { icons: { src: string }[]; screenshots: { src: string }[] };
  const fromWorker = [...read('../public/sw.js').matchAll(/'(\/[\w./-]+\.\w+)'/g)].map((match) => match[1]);
  const fromPage = [...read('../index.html').matchAll(/href="(\/[^"]+\.(?:png|svg|webmanifest))"/g)].map((match) => match[1]);
  const cited = ['/manifest.webmanifest', '/sw.js', ...manifest.icons.map((icon) => icon.src), ...manifest.screenshots.map((shot) => shot.src),
    ...fromWorker, ...fromPage];
  expect(fromWorker).toContain('/offline.html');
  expect(fromPage).toContain('/icons/apple-touch-icon.png');
  // Vendeurs autorisés d'AdSense (EVO-085), lus par Google à la racine du domaine.
  expect(published.has('ads.txt'), 'ads.txt doit être publié par la version hébergée').toBe(true);
  // Image des liens partagés (EVO-107), citée par les balises og:image de chaque page publique.
  expect(published.has(shareImage.path.slice(1)), `${shareImage.path} doit être publié par la version hébergée`).toBe(true);
  for (const path of cited) expect(published.has(path.slice(1)), `${path} doit être publié par la version hébergée`).toBe(true);
});
