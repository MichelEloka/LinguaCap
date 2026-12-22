import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { pageFile } from '../prerender';
import { homeFaq } from '../src/features/home/home-seo';
import { landingPages } from '../src/features/landing/landing-pages';
import { guides } from '../src/features/learn/guides';
import { guideHeadOf } from '../src/features/learn/learn-seo';
import { publicPages, sitemapXml } from '../src/seo/pages';
import {
  formerSiteName, headTags, isPublicPath, landingPaths, logoImage, shareImage, siteName, siteOrigin, structuredData, type JsonLd, type PageHead,
} from '../src/seo/site';

// Référencement (EVO-107), sans navigateur : liste des pages publiques, titres et descriptions, balises de partage,
// forme des données structurées JSON-LD (schema.org) et plan du site. Le HTML prérendu servi par le Worker est vérifié
// par tests/prerender.spec.ts.

const pages = publicPages();
const heads = pages.map((page) => page.head);
type Node = JsonLd & { '@type': string | string[]; '@id'?: string };

const graphOf = (head: PageHead) => {
  const data = structuredData(head) as { '@context': string; '@graph': Node[] };
  expect(data['@context']).toBe('https://schema.org');
  return data['@graph'];
};
const typed = (graph: Node[], type: string) => graph.filter((node) => ([] as string[]).concat(node['@type']).includes(type));
/** Toutes les chaînes d'un nœud, à toute profondeur. */
const strings = (value: unknown): string[] => typeof value === 'string' ? [value]
  : Array.isArray(value) ? value.flatMap(strings)
    : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];

test('pages publiques : adresses uniques, toutes publiques, prérendues dans un fichier chacune', () => {
  const paths = heads.map((head) => head.path);
  expect(new Set(paths).size).toBe(paths.length);
  expect(paths).toEqual(expect.arrayContaining(['/', '/apprendre', '/application', '/conditions', '/confidentialite', ...landingPaths]));
  for (const guide of guides) expect(paths, guide.slug).toContain(`/apprendre/${guide.slug}`);
  for (const path of paths) {
    expect(isPublicPath(path), path).toBe(true);
    expect(path === '/' || !path.endsWith('/'), `${path} : sans barre finale`).toBe(true);
  }
  for (const path of ['/espace', '/espace/eleve', '/eleve', '/professeur', '/administration', '/integration', '/apprendre/a/b', '/accueil']) {
    expect(isPublicPath(path), path).toBe(false);
  }
  // Fichiers servis par Cloudflare sans redirection (/apprendre → apprendre.html) ; la vitrine à part de la coquille.
  expect(pageFile('/')).toBe('accueil.html');
  expect(pageFile('/apprendre')).toBe('apprendre.html');
  expect(pageFile('/apprendre/genre-des-noms')).toBe('apprendre/genre-des-noms.html');
  expect(new Set(paths.map(pageFile)).has('index.html')).toBe(false);
  // Seuls les formulaires de connexion et d'inscription ne sont prérendus que par leur tête.
  expect(pages.filter((page) => !page.body).map((page) => page.head.path).sort()).toEqual(['/connexion', '/inscription']);
});

test('titres et descriptions : uniques, de longueur utile, dates de mise à jour valides', () => {
  const titles = heads.map((head) => head.title);
  const descriptions = heads.map((head) => head.description);
  expect(new Set(titles).size, 'titres uniques').toBe(titles.length);
  expect(new Set(descriptions).size, 'descriptions uniques').toBe(descriptions.length);
  for (const head of heads) {
    expect(head.title, head.path).toContain(siteName);
    expect(`${head.title} ${head.description}`, `${head.path} : ancien nom`).not.toContain(formerSiteName);
    expect(head.title.length, `${head.path} : titre de 20 à 70 caractères`).toBeGreaterThanOrEqual(20);
    expect(head.title.length, `${head.path} : titre de 20 à 70 caractères`).toBeLessThanOrEqual(70);
    expect(head.description.length, `${head.path} : description de 70 à 200 caractères`).toBeGreaterThanOrEqual(70);
    expect(head.description.length, `${head.path} : description de 70 à 200 caractères`).toBeLessThanOrEqual(200);
    expect(head.updated, head.path).toMatch(/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
    expect(Number.isNaN(Date.parse(head.updated)), head.path).toBe(false);
  }
  // Les recherches visées figurent dans les titres de l'accueil et des pages de destination.
  expect(heads.find((head) => head.path === '/')!.title).toMatch(/Apprendre l’allemand en ligne/);
  expect(heads.find((head) => head.path === '/cours-allemand-en-ligne')!.title).toMatch(/Cours d’allemand en ligne/);
});

test('balises de partage : canonique absolue, Open Graph et Twitter complets, image 1200 × 630', () => {
  for (const head of heads) {
    const tags = headTags(head);
    const url = `${siteOrigin}${head.path}`;
    const canonical = tags.filter((tag) => tag.attributes.rel === 'canonical');
    expect(canonical, head.path).toHaveLength(1);
    expect(canonical[0].attributes.href).toBe(url);
    const meta = (key: string) => tags.find((tag) => tag.attributes.property === key || tag.attributes.name === key)?.attributes.content;
    expect(meta('og:url'), head.path).toBe(url);
    expect(meta('og:title'), head.path).toBe(head.title);
    expect(meta('og:description'), head.path).toBe(head.description);
    expect(meta('og:locale'), head.path).toBe('fr_FR');
    expect(meta('og:type'), head.path).toBe(head.path.startsWith('/apprendre/') ? 'article' : 'website');
    expect(meta('og:image'), head.path).toBe(`${siteOrigin}${shareImage.path}`);
    expect(meta('twitter:card'), head.path).toBe('summary_large_image');
    expect(meta('twitter:image'), head.path).toBe(`${siteOrigin}${shareImage.path}`);
    const scripts = tags.filter((tag) => tag.name === 'script');
    expect(scripts, head.path).toHaveLength(1);
    expect(scripts[0].attributes.type).toBe('application/ld+json');
    expect(scripts[0].text, head.path).not.toContain('<');
    expect(JSON.parse(scripts[0].text!)).toEqual(structuredData(head));
  }
  // Image publiée (public/brand), au format annoncé : largeur et hauteur lues dans l'en-tête PNG.
  const png = readFileSync(new URL(`../public${shareImage.path}`, import.meta.url));
  expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([shareImage.width, shareImage.height]);
  const logo = readFileSync(new URL(`../public${logoImage.path}`, import.meta.url));
  expect([logo.readUInt32BE(16), logo.readUInt32BE(20)]).toEqual([logoImage.width, logoImage.height]);
});

test('données structurées : éditeur, site, page et fil d’Ariane sur chaque page, adresses absolues', () => {
  for (const head of heads) {
    const graph = graphOf(head);
    const ids = graph.map((node) => node['@id']).filter(Boolean);
    expect(new Set(ids).size, `${head.path} : identifiants uniques`).toBe(ids.length);
    for (const node of graph) expect(node['@type'], head.path).toBeTruthy();

    const [organization] = typed(graph, 'EducationalOrganization');
    // Nouveau nom (LinguaKlar), l'ancien gardé comme autre nom pendant la transition.
    expect(organization, head.path).toMatchObject({ name: 'LinguaKlar', alternateName: 'LinguaCap', url: `${siteOrigin}/` });
    expect((organization.logo as { url: string }).url).toBe(`${siteOrigin}${logoImage.path}`);
    expect(typed(graph, 'WebSite')[0], head.path).toMatchObject({ url: `${siteOrigin}/`, name: 'LinguaKlar', alternateName: 'LinguaCap', inLanguage: 'fr-FR' });

    const page = graph.find((node) => node['@id'] === `${siteOrigin}${head.path}#page`);
    expect(page, `${head.path} : nœud de la page`).toBeDefined();
    expect(page).toMatchObject({ url: `${siteOrigin}${head.path}`, name: head.title, description: head.description, dateModified: head.updated });

    const trails = typed(graph, 'BreadcrumbList');
    if (head.path === '/') expect(trails).toHaveLength(0);
    else {
      expect(trails, `${head.path} : fil d’Ariane`).toHaveLength(1);
      const items = trails[0].itemListElement as { position: number; name: string; item: string }[];
      expect(items.map((item) => item.position)).toEqual(items.map((_, index) => index + 1));
      expect(items[0]).toMatchObject({ name: 'Accueil', item: `${siteOrigin}/` });
      expect(items.at(-1)!.item, head.path).toBe(`${siteOrigin}${head.path}`);
      for (const item of items) expect(item.name.length, head.path).toBeGreaterThan(1);
    }
    // Toute adresse citée est absolue, sur le site ; aucun texte vide.
    for (const value of strings(graph)) {
      expect(value.trim().length, head.path).toBeGreaterThan(0);
      if (/^(https?:)?\/\//.test(value)) expect(value, head.path).toMatch(/^https:\/\/linguaklar\.emichfer\.org\//);
    }
  }
});

test('données structurées : fiches (Article), niveaux (Course), questions fréquentes (FAQPage)', () => {
  for (const guide of guides) {
    const graph = graphOf(guideHeadOf(guide));
    const [article] = typed(graph, 'Article');
    expect(article, guide.slug).toBeDefined();
    expect(([] as string[]).concat(article['@type'])).toContain('LearningResource');
    expect(article, guide.slug).toMatchObject({
      headline: guide.title, inLanguage: 'fr-FR', isAccessibleForFree: true,
      author: { '@id': `${siteOrigin}/#organisation` }, publisher: { '@id': `${siteOrigin}/#organisation` },
      mainEntityOfPage: { '@id': `${siteOrigin}/apprendre/${guide.slug}#page` },
    });
    expect(String(article.headline).length, `${guide.slug} : titre d’article de 110 caractères au plus`).toBeLessThanOrEqual(110);
    expect(article.datePublished, guide.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(article.dateModified, guide.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }

  const levels = graphOf(publicPages().find((page) => page.head.path === '/allemand-a1-a2-b1-b2')!.head);
  const courses = levels.flatMap((node) => strings(node['@type']).includes('ItemList')
    ? (node.itemListElement as { item: Node }[]).map((element) => element.item) : []);
  expect(courses.map((course) => course['@type'])).toEqual(['Course', 'Course', 'Course', 'Course']);
  expect(courses.map((course) => course.educationalLevel)).toEqual(['A1 (CECRL)', 'A2 (CECRL)', 'B1 (CECRL)', 'B2 (CECRL)']);
  for (const course of courses) {
    expect(course, String(course.name)).toMatchObject({ provider: { '@id': `${siteOrigin}/#organisation` }, hasCourseInstance: { courseMode: 'Online' } });
    expect(String(course.name)).toMatch(/^Cours d’allemand niveau [AB][12]$/);
    expect(String(course.description).length).toBeGreaterThan(30);
  }

  // Questions fréquentes : exactement celles affichées sur la page (accueil et pages de destination).
  const faqOf = (path: string) => typed(graphOf(heads.find((head) => head.path === path)!), 'FAQPage')[0];
  const questions = (node: Node) => (node.mainEntity as { '@type': string; name: string; acceptedAnswer: { '@type': string; text: string } }[]);
  expect(questions(faqOf('/')).map((entry) => [entry.name, entry.acceptedAnswer.text])).toEqual(homeFaq.map((entry) => [entry.question, entry.answer]));
  for (const page of landingPages) {
    const entries = questions(faqOf(page.head.path));
    expect(entries.length, page.head.path).toBe(page.faq.length);
    expect(entries.length, page.head.path).toBeGreaterThanOrEqual(3);
    for (const entry of entries) {
      expect(entry['@type']).toBe('Question');
      expect(entry.acceptedAnswer['@type']).toBe('Answer');
      expect(entry.acceptedAnswer.text, entry.name).not.toMatch(/\]\(\//); // liens internes retirés
    }
  }
  // L'examen : la mention de non-affiliation est affichée.
  const exam = landingPages.find((page) => page.head.path === '/preparer-examen-allemand')!;
  expect(exam.notice).toMatch(/n’est affilié à aucun organisme certificateur/);
});

test('pages de destination : liens internes valides, sections et fiches existantes', () => {
  const known = new Set([...heads.map((head) => head.path), '/espace']);
  const slugs = new Set(guides.map((guide) => guide.slug));
  for (const page of landingPages) {
    expect(page.sections.length, page.head.path).toBeGreaterThanOrEqual(3);
    expect(new Set(page.sections.map((section) => section.id)).size, page.head.path).toBe(page.sections.length);
    const texts = [...page.sections.flatMap((section) => section.paragraphs), ...page.faq.map((entry) => entry.answer)];
    for (const [, , target] of texts.flatMap((text) => [...text.matchAll(/\[([^\]]+)\]\((\/[^)#]*)(#[\w-]+)?\)/g)])) {
      expect(known.has(target), `${page.head.path} → ${target}`).toBe(true);
    }
    for (const slug of [...page.guides, ...page.sections.flatMap((section) => section.guides ?? [])]) {
      expect(slugs.has(slug), `${page.head.path} → fiche ${slug}`).toBe(true);
    }
    for (const section of page.sections) {
      for (const row of section.table?.rows ?? []) expect(row.length, `${page.head.path} : ${section.table!.caption}`).toBe(section.table!.head.length);
    }
  }
});

test('plan du site : chaque page publique une fois, adresse absolue et date de mise à jour', () => {
  const xml = sitemapXml();
  expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
  const entries = [...xml.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod><\/url>/g)].map(([, loc, lastmod]) => [loc, lastmod]);
  expect(entries).toEqual(heads.map((head) => [`${siteOrigin}${head.path}`, head.updated]));
  expect(xml).not.toMatch(/\/espace|\/accueil|&(?!amp;)/);
});
