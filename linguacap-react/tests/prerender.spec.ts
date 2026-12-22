import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import worker from '../../workers/web-proxy/src/index';
import { landingPages } from '../src/features/landing/landing-pages';
import { guideBySlug, guides } from '../src/features/learn/guides';
import { guideHeadOf, learnHubHead } from '../src/features/learn/learn-seo';
import { publicPages, sitemapXml } from '../src/seo/pages';
import { siteOrigin, type PageHead } from '../src/seo/site';

// Pages publiques prérendues (EVO-107) : le site est construit comme en production (`vite build`, prérendu compris) dans
// un dossier temporaire, puis servi par le Worker (workers/web-proxy) devant une copie fidèle des fichiers statiques de
// Cloudflare (`/apprendre` → apprendre.html, adresse inconnue → index.html). On vérifie le HTML reçu par un robot
// (titre, description, canonique, H1, données structurées), la coquille non indexée des espaces, puis, dans le
// navigateur, la reprise par l'application sans remplacer le contenu, sans erreur ni décalage de mise en page.
test.describe.configure({ mode: 'serial', timeout: 240_000 });
test.use({ serviceWorkers: 'block' });

const app = fileURLToPath(new URL('..', import.meta.url));
let dist = '';
let server: Server;
let origin = '';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.xml': 'application/xml', '.txt': 'text/plain',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon',
};

/** Fichiers statiques de Cloudflare : `html_handling: auto-trailing-slash`, `not_found_handling: single-page-application`. */
async function assets(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const file = (path: string) => {
    const full = join(dist, decodeURIComponent(path));
    return existsSync(full) && statSync(full).isFile() ? full : null;
  };
  const send = (path: string) => new Response(readFileSync(path), { headers: { 'content-type': types[extname(path)] ?? 'application/octet-stream' } });
  const moved = (location: string) => new Response(null, { status: 307, headers: { location } });
  if (pathname.endsWith('.html') && file(pathname)) return moved(pathname === '/index.html' ? '/' : pathname.slice(0, -5));
  if (pathname.length > 1 && pathname.endsWith('/') && file(`${pathname.slice(0, -1)}.html`)) return moved(pathname.slice(0, -1));
  const found = (!pathname.endsWith('/') && file(pathname)) || file(`${pathname}.html`) || file(`${pathname.replace(/\/$/, '')}/index.html`);
  return send(found || join(dist, 'index.html'));
}

test.beforeAll(async () => {
  test.setTimeout(240_000); // construction complète du site, prérendu compris
  dist = mkdtempSync(join(tmpdir(), 'linguacap-prerendu-'));
  // Dans un processus à part, comme `npm run build` : React y est chargé une seule fois, en version de production (le
  // processus des tests a pu charger d'autres modules React avant).
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_ENV;
  delete env.VITE_LINGUACAP_MODE;
  await promisify(execFile)(process.execPath, [join(app, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', dist, '--emptyOutDir',
    '--logLevel', 'error'], { cwd: app, env, maxBuffer: 64 * 1024 * 1024 });
  server = createServer((incoming, outgoing) => {
    const request = new Request(`https://linguacap.test${incoming.url}`, { headers: { 'user-agent': incoming.headers['user-agent'] ?? '' } });
    void worker.fetch(request, { ASSETS: { fetch: assets } }).then(async (response) => {
      const headers = Object.fromEntries(response.headers);
      if (headers.location) headers.location = headers.location.replace('https://linguacap.test', '');
      outgoing.writeHead(response.status, headers);
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

test.afterAll(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  if (dist) rmSync(dist, { recursive: true, force: true });
});

const decode = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

async function served(path: string) {
  const response = await fetch(`${origin}${path}`, { redirect: 'manual' });
  return { response, html: await response.text() };
}

/** Titre principal attendu de chaque page prérendue. */
function headingOf(head: PageHead): string {
  if (head.path === '/') return 'Apprendre l’allemand en ligne : Un objectif clair.Un parcours qui s’adapte.';
  if (head.path === learnHubHead.path) return 'Fiches gratuites pour apprendre l’allemand';
  const guide = guideBySlug(head.path.replace('/apprendre/', ''));
  if (guide && head === guideHeadOf(guide)) return guide.title;
  const landing = landingPages.find((page) => page.head.path === head.path);
  if (landing) return landing.title;
  return { '/application': 'LinguaKlar sur votre téléphone et votre ordinateur', '/conditions': 'Conditions d’utilisation', '/confidentialite': 'Politique de confidentialité' }[head.path] ?? '';
}

test('HTML servi aux robots : titre, description, canonique, H1 et données structurées de chaque page publique', async () => {
  for (const { head, body } of publicPages()) {
    const { response, html } = await served(head.path);
    expect(response.status, head.path).toBe(200);
    expect(response.headers.get('content-type'), head.path).toContain('text/html');
    expect(html, head.path).toContain('<html lang="fr"');
    expect(html, head.path).toContain(`<title>${head.title}</title>`);
    expect(html, head.path).toContain(`<meta name="description" content="${attribute(head.description)}" />`);
    expect(html.match(/<link rel="canonical"[^>]*>/g), head.path).toEqual([`<link rel="canonical" href="${siteOrigin}${head.path}" data-seo />`]);
    expect(html, head.path).toContain(`<meta property="og:url" content="${siteOrigin}${head.path}" data-seo />`);
    expect(html, head.path).not.toContain('noindex');
    // AdSense (EVO-085) : la validation du compte reste sur toutes les pages.
    expect(html, head.path).toContain('<meta name="google-adsense-account"');
    const json = [...html.matchAll(/<script type="application\/ld\+json" data-seo>(.*?)<\/script>/g)].map((match) => JSON.parse(match[1]));
    expect(json, head.path).toHaveLength(1);
    expect(json[0]['@graph'].some((node: { url?: string }) => node.url === `${siteOrigin}${head.path}`), head.path).toBe(true);
    if (!body) {
      expect(html, head.path).toContain('<div id="root"></div>');
      expect(html, head.path).toContain('<html lang="fr">');
      continue;
    }
    expect(html, head.path).toContain(`<html lang="fr" data-prerendered="${head.path}"`);
    const headings = [...html.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((match) => decode(match[1]));
    expect(headings, head.path).toEqual([headingOf(head)]);
    // Contenu écrit à sa place, lisible sans JavaScript (aucun bloc caché déplacé ensuite par un script).
    expect(html, head.path).not.toMatch(/<template|<div hidden id="S:|\$RC\(/);
  }
  // Les fiches citent leurs sections et leurs liens internes figurent dans la page.
  const guide = await served('/apprendre/accusatif-et-datif');
  for (const section of guideBySlug('accusatif-et-datif')!.sections) expect(guide.html).toContain(`id="${section.id}"`);
  const landing = await served('/allemand-debutant');
  expect(landing.html).toContain('href="/apprendre/prononciation"');
  expect(landing.html).toMatch(/class="btn btn-primary" href="\/(inscription|connexion)"/);
  expect(guides.length).toBeGreaterThan(10);
});

test('espaces connectés et adresses inconnues : coquille de l’application, non indexée, sans contenu de vitrine', async () => {
  for (const path of ['/espace', '/espace/eleve', '/apprendre/fiche-inconnue', '/n-importe-quoi', '/eleve']) {
    const { response, html } = await served(path);
    expect(response.status, path).toBe(200);
    expect(html, path).toContain('<meta name="robots" content="noindex" data-seo />');
    expect(html, path).toContain('<div id="root"></div>');
    expect(html, path).toContain('<html lang="fr">');
    expect(html, path).not.toMatch(/rel="canonical"|application\/ld\+json|<h1/);
    expect(html, path).toContain('<meta name="google-adsense-account"');
  }
  // Une seule adresse pour l'accueil : le fichier de la vitrine renvoie à « / ».
  const vitrine = await served('/accueil');
  expect(vitrine.response.status).toBe(301);
  expect(vitrine.response.headers.get('location')).toBe('/');
  // Plan du site et robots.txt produits par la construction.
  const sitemap = await served('/sitemap.xml');
  expect(sitemap.response.status).toBe(200);
  expect(sitemap.html).toBe(sitemapXml());
  const robots = await served('/robots.txt');
  expect(robots.html).toContain(`Sitemap: ${siteOrigin}/sitemap.xml`);
  expect(robots.html).toContain('Disallow: /espace');
});

/** Suivi de la page dès son arrivée : titre principal reçu, erreurs, décalages de mise en page. */
async function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    const state = window as unknown as { __shift: number; __heading: Element | null; __canonical: Element | null };
    state.__shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) state.__shift += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
    // Avant tout script de l'application : le titre principal reçu du serveur.
    document.addEventListener('readystatechange', () => {
      if (document.readyState !== 'interactive') return;
      state.__heading = document.querySelector('h1');
      state.__canonical = document.querySelector('link[rel="canonical"]');
    });
  });
  return errors;
}

/** Application démarrée : racine React posée sur #root (reprise ou rendu), page de nouveau visible. */
const started = (page: Page) => page.waitForFunction(() => {
  const root = document.getElementById('root');
  return root !== null && Object.keys(root).some((key) => key.startsWith('__reactContainer$'))
    && !document.documentElement.hasAttribute('data-boot');
});

test('reprise par l’application : contenu prérendu gardé tel quel, sans erreur ni décalage', async ({ page }) => {
  const errors = await watch(page);
  for (const path of ['/', '/apprendre', '/apprendre/genre-des-noms', '/allemand-a1-a2-b1-b2', '/conditions', '/application']) {
    await page.goto(`${origin}${path}`);
    await started(page);
    // Effets de l'application passés (reprise terminée) : la tête de la page a été reposée par usePageHead.
    await page.waitForFunction(() => {
      const state = window as unknown as { __canonical: Element | null };
      return state.__canonical !== null && document.querySelector('link[rel="canonical"]') !== state.__canonical;
    });
    await expect(page.locator('h1')).toHaveCount(1);
    // Hydratation : le titre principal est l'élément même reçu du serveur, pas une copie redessinée.
    expect(await page.evaluate(() => {
      const state = window as unknown as { __heading: Element | null };
      return state.__heading !== null && state.__heading === document.querySelector('h1') && state.__heading.isConnected;
    }), path).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __shift: number }).__shift), `${path} : décalage cumulé`).toBeLessThan(0.1);
  }
  expect(errors).toEqual([]);

  // Navigation dans l'application : la tête suit la page (une seule canonique, titre, données structurées).
  await page.goto(`${origin}/apprendre`);
  await started(page);
  const guide = guideBySlug('genre-des-noms')!;
  await page.locator('.ln-card').filter({ hasText: guide.title }).first().click();
  await expect(page).toHaveURL(/\/apprendre\/genre-des-noms$/);
  await expect(page).toHaveTitle(guideHeadOf(guide).title);
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${siteOrigin}/apprendre/genre-des-noms`);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', guide.summary);
  // Vers un espace : plus aucune balise de page publique.
  await page.goto(`${origin}/eleve`);
  await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('interface en anglais : la page prérendue reste masquée jusqu’à sa traduction, puis s’affiche', async ({ page }) => {
  const errors = await watch(page);
  await page.addInitScript(() => window.localStorage.setItem('linguacap.locale', 'en'));
  await page.goto(`${origin}/apprendre`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await started(page);
  await expect(page.locator('#root')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Free guides to learn German');
  await expect(page.getByRole('heading', { name: 'Where to start?', level: 2 })).toBeVisible();
  expect(errors).toEqual([]);
});
