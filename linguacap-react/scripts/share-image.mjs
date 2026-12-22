#!/usr/bin/env node
// Image de partage de LinguaKlar (EVO-107) : 1200 × 630 px, montrée par Facebook, LinkedIn, WhatsApp, X… quand un lien du
// site est partagé (balises og:image et twitter:image de src/seo/site.ts). Dessinée ici en HTML aux couleurs et polices
// du site, puis photographiée par le navigateur de Playwright ; le PNG produit est publié avec le site
// (public/brand/linguaklar-partage.png). À relancer seulement pour changer l'image :
//
//   node scripts/share-image.mjs            (PLAYWRIGHT_CHANNEL=chrome pour le Chrome installé)
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const require = createRequire(join(app, 'package.json'));
const { chromium } = require('@playwright/test');

const out = join(app, 'public', 'brand', 'linguaklar-partage.png');
/** Polices du site, intégrées à la page (une page sans adresse ne charge aucun fichier local). */
const font = (name) => `data:font/woff2;base64,${readFileSync(join(app, 'node_modules', '@fontsource-variable', name)).toString('base64')}`;
/** Symbole du site (celui de l'onglet du navigateur). */
const mark = readFileSync(join(app, 'public', 'favicon.svg'), 'utf8');

const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<style>
  @font-face { font-family: 'Instrument Sans'; src: url('${font('instrument-sans/files/instrument-sans-latin-wght-normal.woff2')}') format('woff2'); font-weight: 400 700; }
  @font-face { font-family: 'Source Serif 4'; src: url('${font('source-serif-4/files/source-serif-4-latin-opsz-normal.woff2')}') format('woff2'); font-weight: 200 900; }
  @font-face { font-family: 'Source Serif 4'; font-style: italic; src: url('${font('source-serif-4/files/source-serif-4-latin-opsz-italic.woff2')}') format('woff2'); font-weight: 200 900; }
  * { box-sizing: border-box; margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; background: #f4f2ec; color: #1d1c1a; font-family: 'Instrument Sans', sans-serif; }
  .card { display: grid; grid-template-columns: 1fr 420px; height: 100%; }
  .copy { padding: 64px 56px 56px 72px; display: flex; flex-direction: column; }
  .brand { display: flex; align-items: center; gap: 18px; font-family: 'Source Serif 4', serif; font-size: 40px; font-weight: 600; letter-spacing: -.01em; }
  .brand svg { width: 64px; height: 64px; }
  h1 { margin-top: 54px; font-family: 'Source Serif 4', serif; font-size: 68px; line-height: 1.04; font-weight: 600; letter-spacing: -.02em; }
  h1 em { color: #1f5b47; font-style: italic; font-weight: 500; }
  p { margin-top: 26px; font-size: 27px; line-height: 1.38; color: #3b3934; max-width: 600px; }
  .site { margin-top: auto; font-size: 22px; font-weight: 600; color: #1f5b47; letter-spacing: .01em; }
  .ladder { background: #1f5b47; color: #f4f2ec; padding: 64px 52px 56px; display: flex; flex-direction: column; }
  .ladder-title { font-size: 21px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: #a9cdbd; }
  .steps { margin-top: auto; display: flex; align-items: flex-end; gap: 16px; height: 330px; }
  .step { flex: 1; border-radius: 12px 12px 4px 4px; background: rgb(169 205 189 / 22%); display: flex; align-items: flex-start; justify-content: center; padding-top: 16px;
    font-family: 'Source Serif 4', serif; font-size: 34px; font-weight: 600; }
  .step:nth-child(1) { height: 34%; }
  .step:nth-child(2) { height: 54%; }
  .step:nth-child(3) { height: 76%; }
  .step:nth-child(4) { height: 100%; background: #a9cdbd; color: #123a2d; }
  .ladder-note { margin-top: 26px; font-size: 21px; line-height: 1.4; color: #d5e4dc; }
</style>
</head>
<body>
  <div class="card">
    <div class="copy">
      <div class="brand">${mark}<span>LinguaKlar</span></div>
      <h1>Apprendre l’allemand <em>en ligne</em></h1>
      <p>Un parcours sur mesure, des voix natives, des exercices corrigés et un professeur à vos côtés.</p>
      <div class="site">linguaklar.emichfer.org</div>
    </div>
    <div class="ladder">
      <div class="ladder-title">Pour les francophones</div>
      <div class="steps"><div class="step">A1</div><div class="step">A2</div><div class="step">B1</div><div class="step">B2</div></div>
      <div class="ladder-note">Du premier mot au niveau B2,<br />à votre rythme.</div>
    </div>
  </div>
</body>
</html>`;

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {});
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, type: 'png' });
  console.log(`Image de partage écrite : ${out}`);
} finally {
  await browser.close();
}
