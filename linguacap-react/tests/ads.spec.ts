import { expect as baseExpect, test, type Page } from '@playwright/test';
import { adsense, servesAds } from '../src/features/ads/ads-config';

// Publicités Google AdSense (EVO-085) sur le simulateur (`npm run dev:mock`, port 5191). Aucun accès réel à Google : le
// script d'AdSense est remplacé par une régie locale qui remplit chaque bloc (ou le laisse vide sur demande) et note les
// demandes. Les identifiants fictifs passent par `lc-ads-test` : sans eux, le simulateur n'affiche aucune annonce.
// L'état du simulateur suit d'un compte à l'autre sans `reset`.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

const NORA = '00000000-0000-4000-8000-000000000105';
const INES = '00000000-0000-4000-8000-000000000301';
const testConfig = {
  client: 'ca-pub-0000000000000001',
  slots: { accueil: '1111111111', bibliotheque: '2222222222', resultats: '3333333333', cartes: '4444444444' },
};
const fakeAdsense = `(function () {
  var queued = window.adsbygoogle || [];
  window.__adRequests = window.__adRequests || [];
  function fill() {
    document.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])').forEach(function (ins) {
      ins.setAttribute('data-adsbygoogle-status', 'done');
      var slot = ins.getAttribute('data-ad-slot');
      window.__adRequests.push({ client: ins.getAttribute('data-ad-client'), slot: slot, age: ins.getAttribute('data-tag-for-age-treatment') });
      var empty = (localStorage.getItem('test.ads-empty') || '').split(',').indexOf(slot) >= 0;
      ins.setAttribute('data-ad-status', empty ? 'unfilled' : 'filled');
      if (!empty) ins.innerHTML = '<div class="fake-ad" style="height:90px">Annonce de test ' + slot + '</div>';
    });
  }
  window.adsbygoogle = { push: function () { setTimeout(fill, 30); } };
  if (queued.length) setTimeout(fill, 30);
})();`;

/** Régie locale et identifiants fictifs ; renvoie les adresses du script demandées. */
async function fakeAds(page: Page, { configured = true, empty = [] as string[] } = {}) {
  const scripts: string[] = [];
  await page.route('https://pagead2.googlesyndication.com/**', (route) => {
    scripts.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: fakeAdsense });
  });
  await page.addInitScript(({ config, configured, empty }) => {
    if (configured) localStorage.setItem('lc-ads-test', JSON.stringify(config));
    else localStorage.removeItem('lc-ads-test');
    localStorage.setItem('test.ads-empty', empty.join(','));
  }, { config: testConfig, configured, empty });
  return scripts;
}

const adRequests = (page: Page) => page.evaluate(() => (window as unknown as { __adRequests?: { slot: string; age: string | null; client: string }[] }).__adRequests ?? []);

test('élève : annonce sous la mention « Publicité » à l’accueil et dans la bibliothèque, traitement des enfants pour une élève de moins de 15 ans', async ({ page }) => {
  const scripts = await fakeAds(page);
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  const ad = page.getByRole('complementary', { name: 'Publicité' });
  await expect(ad).toBeVisible();
  await expect(ad.getByText('Publicité', { exact: true })).toBeVisible();
  await expect(ad.getByText('Annonce de test 1111111111')).toBeVisible();
  expect(scripts).toHaveLength(1);
  expect(new URL(scripts[0]).searchParams.get('client')).toBe(testConfig.client);
  // Nora est marquée « moins de 15 ans » : aucune annonce ciblée.
  expect(await adRequests(page)).toEqual([{ client: testConfig.client, slot: '1111111111', age: '1' }]);

  await page.goto('/espace/bibliotheque?as=eleve-parcours');
  await expect(page.getByRole('complementary', { name: 'Publicité' }).getByText('Annonce de test 2222222222')).toBeVisible();
  expect(await page.locator('.ad-slot').count()).toBe(1);

  // Jamais dans une séquence du Ciné-club ni dans les exercices.
  await page.goto('/espace/cine/nicos-weg-a1/nicos-weg-a1-01?as=eleve-parcours&etape=regarder');
  await expect(page.getByRole('heading', { name: 'Hallo! · Bonjour !', level: 1 })).toBeVisible();
  await expect(page.locator('.ad-slot')).toHaveCount(0);
});

test('professeur et suiveur : annonce à l’accueil, sans traitement des enfants ; bloc sans annonce replié', async ({ page }) => {
  await fakeAds(page, { empty: ['2222222222'] });
  await page.goto('/espace?as=professeur&reset=1');
  await expect(page.getByRole('complementary', { name: 'Publicité' }).getByText('Annonce de test 1111111111')).toBeVisible();
  expect((await adRequests(page)).map((request) => request.age)).toEqual([null]);

  await page.goto('/espace?as=suiveur');
  await expect(page.getByRole('complementary', { name: 'Publicité' }).getByText('Annonce de test 1111111111')).toBeVisible();

  // Google n'a pas d'annonce pour la bibliothèque : l'emplacement se replie, sans cadre vide.
  await page.goto('/espace/bibliotheque?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: /Bibliothèque/ }).first()).toBeVisible();
  await expect.poll(() => adRequests(page)).toHaveLength(1);
  await expect(page.locator('.ad-slot.is-unfilled')).toHaveCount(1);
  await expect(page.getByRole('complementary', { name: 'Publicité' })).toBeHidden();
});

test('supra administrateur : jamais d’annonce ; il coupe les publicités d’une élève, qui n’en voit plus ; un administrateur ne le peut pas', async ({ page }) => {
  const scripts = await fakeAds(page);
  await page.goto('/espace/utilisateurs?as=supra-admin&reset=1');
  await expect(page.getByRole('button', { name: 'Ouvrir la fiche de Nora Lefèvre' })).toBeVisible();
  await page.goto('/espace?as=supra-admin');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.ad-slot')).toHaveCount(0);
  expect(scripts, 'le script de Google n’est jamais chargé pour le supra administrateur').toEqual([]);

  // Sa propre fiche : publicités toujours coupées.
  await page.goto('/espace/utilisateurs?as=supra-admin&fiche=00000000-0000-4000-8000-000000000d01');
  const own = page.getByRole('dialog', { name: 'Fiche de Hélène Vasseur' });
  await expect(own.getByRole('switch', { name: /^Publicités activées/ })).toBeDisabled();
  await expect(own.getByText('Le supra administrateur et le chef administrateur ne voient jamais de publicité.')).toBeVisible();

  await page.goto(`/espace/utilisateurs?as=supra-admin&fiche=${NORA}`);
  const nora = page.getByRole('dialog', { name: 'Fiche de Nora Lefèvre' });
  const ads = nora.getByRole('switch', { name: /^Publicités activées/ });
  await expect(ads).toBeChecked();
  await ads.click();
  await expect(page.getByText('Publicités coupées pour Nora Lefèvre.')).toBeVisible();
  await expect(ads).not.toBeChecked();

  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.ad-slot')).toHaveCount(0);
  expect(scripts).toEqual([]);

  // Une administratrice sans rang voit le réglage sans pouvoir le changer.
  await page.goto(`/espace/utilisateurs?as=admin&fiche=${NORA}`);
  const seen = page.getByRole('dialog', { name: 'Fiche de Nora Lefèvre' });
  await expect(seen.getByRole('switch', { name: /^Publicités activées/ })).toBeDisabled();
  await expect(seen.getByText('Il vous faut le droit « Régler les publicités », que le supra ou le chef administrateur peut vous donner.')).toBeVisible();

  // Le supra les réactive : l'annonce revient.
  await page.goto(`/espace/utilisateurs?as=supra-admin&fiche=${NORA}`);
  await page.getByRole('dialog', { name: 'Fiche de Nora Lefèvre' }).getByRole('switch', { name: /^Publicités activées/ }).click();
  await expect(page.getByText('Publicités activées pour Nora Lefèvre.')).toBeVisible();
  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('complementary', { name: 'Publicité' }).getByText('Annonce de test 1111111111')).toBeVisible();
});

test('page « Publicités » : le supra coupe un emplacement puis toute la plateforme, et donne le droit de les régler à une administratrice', async ({ page }) => {
  await fakeAds(page);
  // Une administratrice sans le droit ne voit ni le menu ni la page.
  await page.goto('/espace?as=admin&reset=1');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Publicités' })).toHaveCount(0);
  await page.goto('/espace/publicites?as=admin');
  await expect(page).toHaveURL(/\/espace(\?|$)/);

  await page.goto('/espace?as=supra-admin');
  await page.getByRole('link', { name: 'Publicités' }).first().click();
  await expect(page.getByRole('heading', { name: 'Publicités', level: 1 })).toBeVisible();
  const platform = page.getByRole('switch', { name: /^Publicités sur LinguaKlar/ });
  await expect(platform).toBeChecked();
  await expect(page.getByText('Actives à 6 emplacements sur 6')).toBeVisible();
  await page.getByRole('switch', { name: /^Accueil/ }).click();
  await expect(page.getByText('Emplacement « Accueil » coupé.')).toBeVisible();
  await expect(page.getByText('Actives à 5 emplacements sur 6')).toBeVisible();

  // L'élève n'a plus d'annonce à l'accueil, mais en garde une dans la bibliothèque.
  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.ad-slot')).toHaveCount(0);
  await page.goto('/espace/bibliotheque?as=eleve-parcours');
  await expect(page.getByRole('complementary', { name: 'Publicité' }).getByText('Annonce de test 2222222222')).toBeVisible();

  // Toute la plateforme coupée : plus aucune annonce ; l'état de l'accueil est gardé pour la remise en route.
  await page.goto('/espace/publicites?as=supra-admin');
  await page.getByRole('switch', { name: /^Publicités sur LinguaKlar/ }).click();
  await expect(page.getByText('Publicités coupées sur toute la plateforme.')).toBeVisible();
  await expect(page.getByText('Coupées : personne ne voit d’annonce')).toBeVisible();
  await expect(page.getByRole('switch', { name: /^Accueil/ })).not.toBeChecked();
  await page.goto('/espace/bibliotheque?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: /Bibliothèque/ }).first()).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.ad-slot')).toHaveCount(0);

  // Le supra donne le droit « Régler les publicités » à Inès Morel, qui retrouve la page et rétablit tout.
  await page.goto(`/espace/utilisateurs?as=supra-admin&fiche=${INES}`);
  const ines = page.getByRole('dialog', { name: 'Fiche de Inès Morel' });
  const right = ines.getByRole('switch', { name: /^Régler les publicités/ });
  await expect(right).not.toBeChecked();
  await right.click();
  await expect(page.getByText('Droit « Régler les publicités » donné.')).toBeVisible();

  await page.goto('/espace?as=admin');
  await page.getByRole('link', { name: 'Publicités' }).first().click();
  await expect(page.getByRole('heading', { name: 'Publicités', level: 1 })).toBeVisible();
  await page.getByRole('switch', { name: /^Publicités sur LinguaKlar/ }).click();
  await expect(page.getByText('Publicités rétablies sur LinguaKlar.')).toBeVisible();
  await page.getByRole('switch', { name: /^Accueil/ }).click();
  await expect(page.getByText('Emplacement « Accueil » rétabli.')).toBeVisible();
  await expect(page.getByText('Actives à 6 emplacements sur 6')).toBeVisible();
  // Elle règle aussi les publicités d'un compte.
  await page.goto(`/espace/utilisateurs?as=admin&fiche=${NORA}`);
  await expect(page.getByRole('dialog', { name: 'Fiche de Nora Lefèvre' }).getByRole('switch', { name: /^Publicités activées/ })).toBeEnabled();

  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('complementary', { name: 'Publicité' }).getByText('Annonce de test 1111111111')).toBeVisible();
});

test('fiches gratuites : une annonce discrète pour le visiteur, aucune pour un compte connecté ; emplacement coupable', async ({ page }) => {
  await fakeAds(page);
  // Visiteur : la session simulée est fermée à chaque page (`?as=` la rouvre).
  await page.addInitScript(() => window.sessionStorage.setItem('linguacap-mock-sortie', '1'));
  await page.goto('/apprendre');
  const ad = page.getByRole('complementary', { name: 'Publicité' });
  await expect(ad.getByText('Annonce de test 2222222222')).toBeVisible();
  await expect(page.locator('.ad-slot')).toHaveCount(1);
  await expect(page.locator('.ad-slot')).toHaveAttribute('data-placement', 'fiches');
  // Sous l'appel à créer un compte, jamais au milieu des fiches.
  await expect(page.locator('.ln-invite + .ad-slot')).toHaveCount(1);
  expect((await adRequests(page)).map(({ age }) => age)).toEqual([null]);

  // Fiche : une seule annonce, après l'exercice d'essai.
  await page.goto('/apprendre/genre-des-noms');
  await expect(ad.getByText('Annonce de test 2222222222')).toBeVisible();
  await expect(page.locator('.ad-slot')).toHaveCount(1);
  await expect(page.locator('.ln-exercise + .ad-slot')).toHaveCount(1);

  // Compte connecté sur l'appareil : aucune annonce sur les fiches (ses réglages valent dans son espace).
  await page.goto('/apprendre?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: 'Fiches gratuites pour apprendre l’allemand', level: 1 })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.ad-slot')).toHaveCount(0);

  // Le supra coupe l'emplacement « Fiches gratuites » : plus d'annonce pour les visiteurs.
  await page.goto('/espace/publicites?as=supra-admin');
  await page.getByRole('switch', { name: /^Fiches gratuites/ }).click();
  await expect(page.getByText('Emplacement « Fiches gratuites » coupé.')).toBeVisible();
  await expect(page.getByText('Actives à 5 emplacements sur 6')).toBeVisible();
  await page.goto('/apprendre');
  await expect(page.getByRole('heading', { name: 'Fiches gratuites pour apprendre l’allemand', level: 1 })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.ad-slot')).toHaveCount(0);
});

test('sans identifiants AdSense, aucune annonce ni aucun script de Google', async ({ page }) => {
  const scripts = await fakeAds(page, { configured: false });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator('.ad-slot')).toHaveCount(0);
  expect(scripts).toEqual([]);
});

test('identifiants de LinguaKlar complets ; Google appelé sur le domaine de production seulement', () => {
  baseExpect(adsense.client).toMatch(/^ca-pub-\d{10,20}$/);
  for (const slot of Object.values(adsense.slots)) baseExpect(slot).toMatch(/^\d{10}$/);
  baseExpect(servesAds('linguaklar.emichfer.org')).toBe(true);
  for (const host of ['127.0.0.1', 'localhost', 'emichfer.org', 'www.emichfer.org', 'linguaklar.emichfer.org.example.com']) {
    baseExpect(servesAds(host), host).toBe(false);
  }
});

test('390 px : l’annonce de l’accueil tient sans débordement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeAds(page);
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('complementary', { name: 'Publicité' }).getByText('Annonce de test 1111111111')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
