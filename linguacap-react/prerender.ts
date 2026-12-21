import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, type Plugin, type ResolvedConfig, type Rollup } from 'vite';
import type { PublicPage } from './src/seo/pages';
import type { HeadTag, PageHead } from './src/seo/site';

/**
 * Prérendu des pages publiques (EVO-107), à la fin de `vite build` (les deux modes : démonstration et hébergé).
 *
 * 1. Le code de chaque écran chargé à la demande (fiches, textes juridiques…) est relevé dans la construction : la page
 *    annonce son style (aucun saut de mise en page) et son code (reprise plus rapide).
 * 2. L'application est construite une seconde fois pour Node (`src/prerender/entry-server.tsx`) puis rendue à chaque
 *    adresse publique : `apprendre.html`, `apprendre/<fiche>.html`… (Cloudflare sert `/apprendre` depuis
 *    `apprendre.html`, sans redirection). La vitrine va dans `accueil.html`, que le Worker sert à l'adresse `/`.
 * 3. `index.html` reste la coquille de l'application (espaces connectés, adresses inconnues : repli de l'application
 *    d'une seule page), sans contenu de vitrine et marquée `noindex`.
 * 4. `sitemap.xml` est écrit à partir de la même liste de pages, avec la date de leur dernière modification.
 *
 * Pendant le développement, `/sitemap.xml` est calculé à la demande ; `vite preview` sert la vitrine à l'adresse `/`.
 */

/** Fichier de la vitrine, servi par le Worker à l'adresse `/` (workers/web-proxy). */
export const vitrineFile = 'accueil.html';
const serverEntry = 'src/prerender/entry-server.tsx';
/** Polices du texte et des titres (alphabet latin) : demandées dès la tête de chaque page. */
const preloadedFonts = /^assets\/(instrument-sans-latin-wght-normal|source-serif-4-latin-opsz-normal)-[\w-]+\.woff2$/;

interface ScreenFiles { css: string[]; js: string[] }
interface ServerEntry {
  renderPage(path: string): Promise<string>;
  publicPages(): PublicPage[];
  sitemapXml(pages?: PublicPage[]): string;
  headTags(head: PageHead): HeadTag[];
}

/** Fichier écrit pour une adresse : `/` → accueil.html, `/apprendre/x` → apprendre/x.html. */
export function pageFile(path: string): string {
  return path === '/' ? vitrineFile : `${path.slice(1)}.html`;
}

const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function tagHtml({ name, attributes, text }: HeadTag): string {
  const attrs = Object.entries(attributes).map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`).join('');
  return name === 'script' ? `<script${attrs} data-seo>${text ?? ''}</script>` : `<${name}${attrs} data-seo />`;
}

function replaceOnce(html: string, pattern: RegExp, replacement: string, what: string): string {
  if (!pattern.test(html)) throw new Error(`Prérendu : ${what} introuvable dans index.html.`);
  return html.replace(pattern, () => replacement);
}

const fontLinks = (fonts: string[]) => fonts.map((font) => `<link rel="preload" href="/${font}" as="font" type="font/woff2" crossorigin />`);

/** Page publique : tête de la page, style et code de son écran, contenu prérendu dans #root. */
export function pageHtml(template: string, page: PublicPage, body: string, files: ScreenFiles, fonts: string[], headTags: HeadTag[]): string {
  const { head } = page;
  let html = template;
  if (page.body) html = replaceOnce(html, /<html lang="fr">/, `<html lang="fr" data-prerendered="${escapeAttribute(head.path)}">`, 'la balise <html>');
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeText(head.title)}</title>`, 'le titre');
  html = replaceOnce(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${escapeAttribute(head.description)}" />`, 'la description');
  const extra = [
    ...fontLinks(fonts),
    ...files.css.map((file) => `<link rel="stylesheet" crossorigin href="/${file}">`),
    ...files.js.map((file) => `<link rel="modulepreload" crossorigin href="/${file}">`),
    ...headTags.map(tagHtml),
  ];
  html = replaceOnce(html, /<\/head>/, `  ${extra.join('\n    ')}\n  </head>`, 'la fin de la tête');
  return replaceOnce(html, /<div id="root"><\/div>/, `<div id="root">${body}</div>`, 'le point de montage');
}

/** Coquille de l'application : aucune page publique, jamais indexée. */
export function shellHtml(template: string, fonts: string[]): string {
  const extra = ['<meta name="robots" content="noindex" data-seo />', ...fontLinks(fonts)];
  return replaceOnce(template, /<\/head>/, `  ${extra.join('\n    ')}\n  </head>`, 'la fin de la tête');
}

/**
 * Fichiers de chaque module source : le morceau qui le contient et ceux qu'il importe, hors ceux déjà annoncés par
 * index.html (aucun pour un écran déjà dans le code de départ).
 */
function screenFiles(bundle: Rollup.OutputBundle, root: string): Map<string, ScreenFiles> {
  const chunks = Object.values(bundle).filter((item): item is Rollup.OutputChunk => item.type === 'chunk');
  const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const walk = (file: string, seen: Set<string>) => {
    if (seen.has(file)) return seen;
    seen.add(file);
    for (const imported of byFile.get(file)?.imports ?? []) walk(imported, seen);
    return seen;
  };
  const cssOf = (files: Set<string>) => [...files].flatMap((file) => [...(byFile.get(file)?.viteMetadata?.importedCss ?? [])]);
  const initial = new Set<string>();
  for (const entry of chunks.filter((chunk) => chunk.isEntry)) walk(entry.fileName, initial);
  const initialCss = new Set(cssOf(initial));
  const screens = new Map<string, ScreenFiles>();
  for (const chunk of chunks) {
    const files = walk(chunk.fileName, new Set());
    const screen: ScreenFiles = {
      js: [...files].filter((file) => !initial.has(file)),
      css: [...new Set(cssOf(files))].filter((file) => !initialCss.has(file)),
    };
    for (const id of chunk.moduleIds) screens.set(relative(root, id).replace(/\\/g, '/'), screen);
  }
  return screens;
}

function write(outDir: string, file: string, content: string) {
  const target = join(outDir, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

async function prerender(config: ResolvedConfig, screens: Map<string, ScreenFiles>, fonts: string[]) {
  const outDir = resolve(config.root, config.build.outDir);
  // Construction pour Node sous node_modules : les dépendances externes s'y résolvent comme pour l'application.
  const serverDir = join(config.cacheDir, 'linguacap-prerender');
  await build({
    configFile: config.configFile, mode: config.mode, root: config.root, logLevel: 'warn',
    build: { ssr: serverEntry, outDir: serverDir, emptyOutDir: true, copyPublicDir: false, rollupOptions: { output: { entryFileNames: 'entry-server.mjs' } } },
  });
  try {
    const server = await import(`${pathToFileURL(join(serverDir, 'entry-server.mjs')).href}?t=${Date.now()}`) as ServerEntry;
    const template = readFileSync(join(outDir, 'index.html'), 'utf8');
    const pages = server.publicPages();
    for (const page of pages) {
      const files = (page.screen && screens.get(page.screen)) || { css: [], js: [] };
      if (page.screen && !screens.has(page.screen)) throw new Error(`Prérendu : écran ${page.screen} absent de la construction.`);
      const body = page.body ? await server.renderPage(page.head.path) : '';
      // Page sans route (rendue « introuvable ») ou sans titre principal unique : la construction échoue.
      if (page.body && (/<h1[^>]*>Page introuvable<\/h1>/.test(body) || (body.match(/<h1[\s>]/g) ?? []).length !== 1)) {
        throw new Error(`Prérendu de ${page.head.path} : page introuvable ou sans titre principal unique (<h1>).`);
      }
      write(outDir, pageFile(page.head.path), pageHtml(template, page, body, files, fonts, server.headTags(page.head)));
    }
    write(outDir, 'index.html', shellHtml(template, fonts));
    write(outDir, 'sitemap.xml', server.sitemapXml(pages));
    config.logger.info(`Prérendu : ${pages.length} pages publiques, coquille de l'application et plan du site écrits.`);
  } finally {
    rmSync(serverDir, { recursive: true, force: true });
  }
}

export function prerenderPublicPages(): Plugin {
  let config: ResolvedConfig;
  let screens = new Map<string, ScreenFiles>();
  let fonts: string[] = [];
  return {
    name: 'linguacap-prerender',
    // Jamais dans la construction pour Node qu'il lance lui-même.
    apply: (userConfig, env) => !(env.command === 'build' && userConfig.build?.ssr),
    configResolved(resolved) { config = resolved; },
    configureServer(server) {
      server.middlewares.use('/sitemap.xml', (_request, response, next) => {
        server.ssrLoadModule('/src/seo/pages.ts').then((module) => {
          response.setHeader('content-type', 'application/xml; charset=utf-8');
          response.end((module as Pick<ServerEntry, 'sitemapXml'>).sitemapXml());
        }, next);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (request.url === '/' || request.url?.startsWith('/?')) request.url = `/${vitrineFile}${request.url.slice(1)}`;
        next();
      });
    },
    generateBundle(_options, bundle) {
      screens = screenFiles(bundle, config.root);
      fonts = Object.keys(bundle).filter((name) => preloadedFonts.test(name)).sort();
    },
    closeBundle: {
      sequential: true,
      order: 'post',
      async handler() {
        if (config.command === 'build') await prerender(config, screens, fonts);
      },
    },
  };
}
