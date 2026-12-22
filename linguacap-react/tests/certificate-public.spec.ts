import { expect as baseExpect, test, type Download, type Page } from '@playwright/test';

// Page publique de vérification d'un certificat LinguaKlar (`/certificat/:code`), sans compte, sur le simulateur
// (`npm run dev:mock`, port 5191) : code valide (bandeau d'attestation, certificat dessiné, adresse de vérification, page
// non indexée), adresse et saisie en minuscules avec espaces, code mal formé, code inconnu, certificat retiré ; exports
// PDF et PNG (signature et dimensions des fichiers) ; affichage à 390 px ; impression (Ctrl+P et bouton « Imprimer »).
// Codes du simulateur (src/integration/mock-certificates.ts) : B1 valide de Nora Lefèvre, A2 valide de Hugo Petit, B2
// retiré de Léa Durand. Le QR code lui-même est vérifié dans certificate-qr.spec.ts.
// LINGUACAP_MOCK_URL : un autre simulateur déjà lancé (port 5191 occupé par une autre exécution).
test.use({ baseURL: process.env.LINGUACAP_MOCK_URL ?? 'http://127.0.0.1:5191' });
const expect = baseExpect.configure({ timeout: 15_000 });
const FIRST_LOAD = { timeout: 30_000 };

const B1 = 'LK-B1-7KQ4-M2XA';
const A2 = 'LK-A2-9RTW-4HNC';
const REVOKED = 'LK-B2-3FPD-6YJH';
const AUTHENTIC = 'Certificat authentique délivré par LinguaKlar';

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const verdict = (page: Page) => page.getByRole('heading', { level: 2, name: AUTHENTIC });
const art = (page: Page) => page.locator('.cert-page .cert-art');

async function bytesOf(download: Download): Promise<Buffer> {
  const chunks = await (await download.createReadStream()).toArray();
  return Buffer.concat(chunks);
}

async function openCertificate(page: Page, code: string) {
  await page.goto(`/certificat/${code}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Vérifier un certificat' })).toBeVisible(FIRST_LOAD);
}

test('code valide : attestation, certificat dessiné avec l’adresse de vérification, page non indexée et sans publicité', async ({ page }) => {
  await openCertificate(page, B1);
  await expect(verdict(page)).toBeVisible();
  await expect(page.getByText('Nora Lefèvre a réussi l’examen de niveau B1 de LinguaKlar le 12 décembre 2026.')).toBeVisible();
  await expect(page.locator('.cert-facts')).toContainText(B1);
  await expect(page.getByRole('list', { name: 'Résultats par compétence' }).getByRole('listitem')).toHaveCount(4);

  // Le certificat : une image pour les lecteurs d'écran, un dessin vectoriel en français avec sa ligne allemande.
  await expect(page.getByRole('img', { name: /^Certificat LinguaKlar de langue allemande : Nora Lefèvre, niveau B1 du CECRL/ })).toBeVisible();
  const drawing = art(page).locator('svg');
  await expect(drawing).toContainText('Certificat de langue allemande');
  await expect(drawing).toContainText('Zertifikat Deutsch · Niveau B1');
  await expect(drawing).toContainText('LinguaKlar atteste que');
  await expect(drawing).toContainText('Nora Lefèvre');
  await expect(drawing).toContainText('Cadre européen commun de référence pour les langues');
  await expect(drawing).toContainText(`linguaklar.emichfer.org/certificat/${B1}`);
  await expect(drawing).not.toContainText('RETIRÉ');
  await expect(drawing.locator('[data-qr]')).toHaveAttribute('data-qr', `https://linguaklar.emichfer.org/certificat/${B1}`);

  await expect(page).toHaveTitle(`Certificat B1 de Nora Lefèvre · LinguaKlar`);
  await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(1);
  await expect(page.locator('.ad-slot')).toHaveCount(0);
  for (const name of ['Télécharger le PDF', 'Image PNG', 'Imprimer', 'Copier le lien']) {
    await expect(page.getByRole('group', { name: 'Exporter le certificat' }).getByRole('button', { name })).toBeVisible();
  }
});

test('minuscules et espaces : adresse ramenée à la forme canonique, saisie mise en forme à la frappe, codes mal formés', async ({ page }) => {
  await openCertificate(page, 'lk-b1-7kq4%20m2xa');
  await expect(page).toHaveURL(new RegExp(`/certificat/${B1}$`));
  await expect(verdict(page)).toBeVisible();
  await expect(page.getByLabel('Code du certificat')).toHaveValue(B1);

  await page.goto('/certificat');
  await expect(page.getByRole('heading', { name: 'Ce que garantit un certificat LinguaKlar' })).toBeVisible(FIRST_LOAD);
  const field = page.getByLabel('Code du certificat');
  await field.pressSequentially('lk a2 9rtw 4hnc');
  await expect(field).toHaveValue(A2);
  await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/certificat/${A2}$`));
  await expect(verdict(page)).toBeVisible();
  await expect(page.getByText('Hugo Petit a réussi l’examen de niveau A2 de LinguaKlar le 28 octobre 2026.')).toBeVisible();

  // Une adresse de vérification collée en entier donne son code.
  await field.fill(`https://linguaklar.emichfer.org/certificat/${B1.toLowerCase()}`);
  await expect(field).toHaveValue(B1);

  await field.fill('');
  await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Saisissez le code inscrit sur le certificat.');
  await field.fill('abc');
  await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/^Un code de certificat a la forme LK-B1-7KQ4-M2XA/);
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.fill('LK-B1-0OIL-7KQ4');
  await page.getByRole('button', { name: 'Vérifier', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/^Les codes n’emploient jamais .*0.*O.*I.*L/);
  await expect(page).toHaveURL(new RegExp(`/certificat/${A2}$`));
});

test('code inconnu : aucun certificat, ni dessin ni export', async ({ page }) => {
  await openCertificate(page, 'LK-B1-ZZZZ-ZZZZ');
  await expect(page.getByRole('heading', { level: 2, name: 'Aucun certificat ne porte ce code.' })).toBeVisible();
  await expect(page.getByText('Vérifiez chaque caractère du code LK-B1-ZZZZ-ZZZZ')).toBeVisible();
  await expect(art(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Télécharger le PDF' })).toHaveCount(0);
  await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(1);
});

test('certificat retiré : date et motif du retrait, mention « RETIRÉ » sur le certificat', async ({ page }) => {
  await openCertificate(page, REVOKED);
  await expect(page.getByRole('heading', { level: 2, name: 'Certificat retiré le 9 décembre 2026' })).toBeVisible();
  await expect(page.getByText('Motif du retrait : Fraude constatée lors de l’épreuve d’expression écrite.')).toBeVisible();
  await expect(page.getByText('Ce certificat n’atteste plus le niveau B2 de Léa Durand.')).toBeVisible();
  await expect(verdict(page)).toHaveCount(0);
  await expect(art(page)).toHaveClass(/is-revoked/);
  await expect(page.getByRole('img', { name: /^Certificat LinguaKlar de langue allemande \(retiré\) : Léa Durand/ })).toBeVisible();
  await expect(art(page).locator('svg')).toContainText('RETIRÉ');
  await expect(art(page).locator('svg')).toContainText('ce certificat n’atteste plus ce niveau');
});

test('exports : PDF A4 paysage d’une page et image PNG 300 dpi, téléchargés et bien formés', async ({ page }) => {
  test.setTimeout(90_000);
  await openCertificate(page, B1);
  await expect(verdict(page)).toBeVisible();
  const toolbar = page.getByRole('group', { name: 'Exporter le certificat' });

  const pdfDownload = page.waitForEvent('download');
  await toolbar.getByRole('button', { name: 'Télécharger le PDF' }).click();
  const pdfFile = await pdfDownload;
  expect(pdfFile.suggestedFilename()).toBe(`certificat-linguaklar-${B1}.pdf`);
  const pdf = await bytesOf(pdfFile);
  const pdfText = pdf.toString('latin1');
  expect(pdf.length).toBeGreaterThan(100_000);
  expect(pdfText.startsWith('%PDF-1.7')).toBe(true);
  expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);
  expect(pdfText).toContain('/Type /Pages /Kids [3 0 R] /Count 1');
  expect(pdfText).toContain('/MediaBox [0 0 841.89 595.28]');
  expect(pdfText).toContain('/Subtype /Image /Width 3508 /Height 2480');
  expect(pdfText).toContain(`/URI (https://linguaklar.emichfer.org/certificat/${B1})`);
  await expect(page.getByText('PDF du certificat téléchargé.')).toBeVisible();

  const pngDownload = page.waitForEvent('download');
  await toolbar.getByRole('button', { name: 'Image PNG' }).click();
  const pngFile = await pngDownload;
  expect(pngFile.suggestedFilename()).toBe(`certificat-linguaklar-${B1}.png`);
  const png = await bytesOf(pngFile);
  expect(png.length).toBeGreaterThan(100_000);
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(png.toString('latin1', 12, 16)).toBe('IHDR');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3508, 2480]);
  // Résolution inscrite dans le fichier : 300 dpi, soit 11 811 points par mètre.
  const phys = png.indexOf('pHYs', 0, 'latin1');
  expect(phys).toBeGreaterThan(0);
  expect([png.readUInt32BE(phys + 4), png.readUInt32BE(phys + 8), png[phys + 12]]).toEqual([11811, 11811, 1]);
  await expect(page.getByText('Image du certificat téléchargée.')).toBeVisible();
});

test('affichage à 390 px : rien ne déborde, certificat à la largeur de l’écran', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCertificate(page, REVOKED);
  await expect(page.getByRole('heading', { level: 2, name: /^Certificat retiré le / })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await openCertificate(page, B1);
  await expect(verdict(page)).toBeVisible();
  await expect(art(page)).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  const box = await art(page).boundingBox();
  expect(box!.width).toBeLessThanOrEqual(390);
  expect(box!.width).toBeGreaterThan(300);
  for (const name of ['Télécharger le PDF', 'Image PNG', 'Imprimer']) {
    const button = await page.getByRole('button', { name }).boundingBox();
    expect(button!.x).toBeGreaterThanOrEqual(0);
    expect(button!.x + button!.width).toBeLessThanOrEqual(390);
  }

  await page.goto('/certificat');
  await expect(page.getByLabel('Code du certificat')).toBeVisible(FIRST_LOAD);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('impression : le certificat seul, sur une feuille A4 paysage, depuis Ctrl+P comme depuis le bouton « Imprimer »', async ({ page }) => {
  test.setTimeout(90_000);
  await openCertificate(page, B1);
  await expect(verdict(page)).toBeVisible();

  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.site-header')).toBeHidden();
  await expect(page.getByRole('search', { name: 'Vérifier un certificat' })).toBeHidden();
  await expect(verdict(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Télécharger le PDF' })).toBeHidden();
  await expect(art(page)).toBeVisible();
  // 297 mm sur 209,5 mm à 96 points par pouce.
  const box = await art(page).boundingBox();
  expect(Math.abs(box!.width - 1122.5)).toBeLessThan(2);
  expect(Math.abs(box!.height - 791.8)).toBeLessThan(2);
  expect(box!.x).toBeLessThanOrEqual(1);
  const printed = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
  expect(printed.match(/\/Type\s*\/Page(?![a-z])/g) ?? []).toHaveLength(1);
  const [, width, height] = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(printed)!;
  expect(Math.abs(Number(width) - 841.89)).toBeLessThan(1.5);
  expect(Math.abs(Number(height) - 595.28)).toBeLessThan(1.5);

  // Bouton « Imprimer » : une feuille dédiée remplace la page le temps de l'impression, puis disparaît.
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => {
    window.print = () => { document.documentElement.dataset.printed = 'oui'; };
  });
  await page.getByRole('button', { name: 'Imprimer' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-printed', 'oui');
  await expect(page.locator('html')).toHaveClass(/lcc-printing/);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.lcc-print-sheet svg')).toBeVisible();
  await expect(page.locator('#root')).toBeHidden();
  const sheet = await page.locator('.lcc-print-sheet').boundingBox();
  expect(Math.abs(sheet!.width - 1122.5)).toBeLessThan(2);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('.lcc-print-sheet')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/lcc-printing/);
});
