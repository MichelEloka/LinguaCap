import { expect as baseExpect, test, type Page } from '@playwright/test';

// Logo de la bande de gauche (EVO-116), sur le simulateur : repliée sur ordinateur, la miniature est le logo de l'école
// d'un membre actif (sinon celle de LinguaKarl) ; dépliée, le logo LinguaKarl reste entier, à sa taille, avec le logo de
// l'école à côté ; la ligne du logo est alignée sur la barre du haut. Téléphone : inchangé.
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });

/** Logo PNG fabriqué dans la page (largeur × hauteur), d'au moins 128 pixels de côté. */
async function pngLogo(page: Page, width: number, height: number) {
  const data = await page.evaluate(([w, h]) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    context.fillStyle = '#1d4f8b';
    context.fillRect(0, 0, w, h);
    context.fillStyle = '#ffffff';
    context.fillRect(w * .25, h * .25, w * .5, h * .5);
    return canvas.toDataURL('image/png').split(',')[1];
  }, [width, height]);
  return { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

const brand = (page: Page) => page.locator('.ws-sidebar .ws-brand');
const toggle = (page: Page) => page.getByRole('button', { name: /la barre latérale$/ });
const centerY = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => {
  const box = node.getBoundingClientRect();
  return box.top + box.height / 2;
});
const wordmarkWidth = (page: Page) => page.locator('.ws-sidebar .ws-logo').evaluate((node) => node.getBoundingClientRect().width);

async function setLogo(page: Page, width: number, height: number, label: 'Ajouter un logo' | 'Changer le logo') {
  await page.goto('/espace/ecole?as=professeur');
  await page.getByLabel(label).setInputFiles(await pngLogo(page, width, height));
  await expect(page.getByText('Logo enregistré.')).toBeVisible();
}

test('ordinateur : bande repliée, miniature de l’école ; dépliée, logo LinguaKarl entier et logo de l’école à côté', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  const fullWidth = await wordmarkWidth(page);
  // Sans logo d'école : miniature LinguaKarl une fois repliée.
  await toggle(page).click();
  await expect(brand(page).locator('svg.ws-logo-mark')).toBeVisible();
  await expect(brand(page).locator('.ws-school-mark')).toHaveCount(0);
  // La ligne du logo est centrée sur la barre du haut (défaut corrigé : 7 px plus bas auparavant).
  const offset = Math.abs(await centerY(page, '.ws-sidebar .ws-logo-mark') - await centerY(page, '.ws-top .ws-toggle'));
  expect(offset).toBeLessThanOrEqual(1.5);
  await toggle(page).click();

  // Logo large posé par le principal (Nora est élève de l'école).
  await setLogo(page, 480, 180, 'Ajouter un logo');
  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await expect(page.locator('.ws-sidebar').getByRole('img', { name: 'École des Tilleuls' })).toBeVisible();
  await expect(page.locator('.ws-sidebar .ws-logo')).toBeVisible();
  expect(await wordmarkWidth(page), 'Le logo LinguaKarl garde sa taille à côté d’un logo large').toBeCloseTo(fullWidth, 0);
  expect(Math.abs(await centerY(page, '.ws-sidebar .ws-logo') - await centerY(page, '.ws-top .ws-toggle'))).toBeLessThanOrEqual(1.5);

  await toggle(page).click();
  const mark = brand(page).locator('.ws-school-mark');
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute('title', 'École des Tilleuls');
  await expect(mark.locator('img')).toHaveAttribute('src', /^(data:image\/png|blob:|https?:)/);
  await expect(page.locator('.ws-sidebar .ws-logo')).toBeHidden();
  await expect(page.locator('.ws-sidebar .ws-school-logo')).toBeHidden();
  await expect(brand(page).locator('svg.ws-logo-mark')).toHaveCount(0);
  const box = await mark.boundingBox();
  expect(box && Math.round(box.width)).toBe(32);
  expect(box && Math.round(box.height)).toBe(32);
  // Le choix (repliée) est gardé au rechargement, thème sombre compris.
  await page.evaluate(() => localStorage.setItem('linguacap.theme', 'dark'));
  await page.reload();
  await expect(brand(page).locator('.ws-school-mark')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('téléphone : barre du haut inchangée, logo LinguaKarl et logo de l’école à côté', async ({ page }) => {
  await page.goto('/espace?as=eleve-parcours&reset=1');
  await setLogo(page, 160, 160, 'Ajouter un logo');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/espace?as=eleve-parcours');
  await expect(page.getByRole('heading', { name: /Bonjour Nora/ })).toBeVisible();
  await expect(page.locator('.ws-top .ws-top-brand svg')).toBeVisible();
  await expect(page.locator('.ws-top').getByRole('img', { name: 'École des Tilleuls' })).toBeVisible();
  await expect(page.locator('.ws-sidebar .ws-school-mark')).toBeHidden();
});
