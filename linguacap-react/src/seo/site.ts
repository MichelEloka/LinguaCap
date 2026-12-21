/**
 * Référencement (EVO-107) : adresse du site, image de partage et tête de chaque page publique (titre, description,
 * adresse canonique, balises de partage Open Graph et Twitter, données structurées JSON-LD).
 *
 * Une même description `PageHead` sert deux fois : à la construction, le prérendu l'écrit dans le HTML de la page
 * (`prerender.ts`) ; dans le navigateur, `usePageHead` (`head.ts`) remet la tête à jour quand on change de page sans
 * recharger. Les textes sont écrits pour les moteurs de recherche francophones : ils ne sont pas traduits.
 */

/**
 * Adresse publique du site (comme `siteOrigin` du Worker, workers/web-proxy). Le domaine garde l'ancien nom pour
 * l'instant : un changement de domaine est prévu (docs/referencement-google.md).
 */
export const siteOrigin = 'https://linguakarl.emichfer.org';
/** Nom de l'application (LinguaKarl), et son ancien nom, gardé dans les données structurées pendant la transition. */
export const siteName = 'LinguaKarl';
export const formerSiteName = 'LinguaCap';
export const siteHost = new URL(siteOrigin).host;
/** Description de la coquille de l'application (pages connectées, non indexées). */
export const defaultDescription = 'LinguaKarl organise vos cours d’allemand, votre planning et vos évaluations dans un espace de travail commun.';

/** Image de partage 1200 × 630 (réseaux sociaux, messageries), produite par scripts/share-image.mjs. */
export const shareImage = {
  path: '/brand/linguakarl-partage.png',
  width: 1200,
  height: 630,
  alt: 'LinguaKarl : apprendre l’allemand en ligne, du A1 au B2, avec un parcours sur mesure et un professeur.',
};
/** Logo carré des données structurées (Google demande au moins 112 × 112). */
export const logoImage = { path: '/icons/icon-512.png', width: 512, height: 512 };

/** Pages publiques de destination (EVO-107) : leurs adresses, connues de l'application sans charger leur contenu. */
export const landingPaths = ['/cours-allemand-en-ligne', '/allemand-debutant', '/allemand-a1-a2-b1-b2', '/preparer-examen-allemand'] as const;
export type LandingPath = (typeof landingPaths)[number];

/** Adresses publiques : chacune pose sa propre tête (titre, description, canonique) et peut être prérendue. */
const publicPattern = new RegExp(`^(/|/apprendre(/[a-z0-9-]+)?|/application|/conditions|/confidentialite|/connexion|/inscription|${landingPaths.join('|')})$`);
export const isPublicPath = (pathname: string) => publicPattern.test(pathname);

export const absoluteUrl = (path: string) => `${siteOrigin}${path}`;

export type JsonLd = Record<string, unknown>;

export interface Breadcrumb { name: string; path: string }

export interface PageHead {
  /** Adresse de la page, sans domaine ni barre finale (`/`, `/apprendre`, `/apprendre/genre-des-noms`). */
  path: string;
  /** Titre complet de l'onglet et du résultat de recherche (60 caractères environ). */
  title: string;
  /** Description du résultat de recherche (de 70 à 160 caractères). */
  description: string;
  /** Dernière modification du contenu (AAAA-MM-JJ) : `lastmod` du plan du site, `dateModified` des données. */
  updated: string;
  /** `article` pour une fiche ; `website` sinon. */
  kind?: 'website' | 'article';
  /** Type schema.org de la page (WebPage par défaut). */
  pageType?: 'WebPage' | 'CollectionPage' | 'AboutPage' | 'FAQPage';
  /** Fil d'Ariane, accueil compris (absent pour l'accueil). */
  breadcrumbs?: Breadcrumb[];
  /** Nœuds JSON-LD propres à la page (cours, fiche, questions fréquentes…). */
  data?: JsonLd[];
}

export const organizationId = `${siteOrigin}/#organisation`;
export const websiteId = `${siteOrigin}/#site`;
export const pageId = (path: string) => `${absoluteUrl(path)}#page`;

/** LinguaKarl, éditeur de toutes les pages. */
export function organizationData(): JsonLd {
  return {
    '@type': 'EducationalOrganization',
    '@id': organizationId,
    name: siteName,
    alternateName: formerSiteName,
    url: absoluteUrl('/'),
    logo:{ '@type': 'ImageObject', url: absoluteUrl(logoImage.path), width: logoImage.width, height: logoImage.height },
    image: absoluteUrl(shareImage.path),
    description: 'Plateforme d’apprentissage de l’allemand en ligne pour les francophones, du niveau A1 au niveau B2 : parcours sur mesure, '
      + 'leçons avec voix natives, exercices corrigés, examens blancs et professeurs qui suivent les progrès.',
    knowsLanguage: ['fr', 'de'],
  };
}

export function websiteData(): JsonLd {
  return {
    '@type': 'WebSite',
    '@id': websiteId,
    url: absoluteUrl('/'),
    name: siteName,
    alternateName: formerSiteName,
    inLanguage: 'fr-FR',
    publisher: { '@id': organizationId },
  };
}

export function breadcrumbData(head: PageHead): JsonLd | null {
  if (!head.breadcrumbs?.length) return null;
  return {
    '@type': 'BreadcrumbList',
    '@id': `${absoluteUrl(head.path)}#ariane`,
    itemListElement: head.breadcrumbs.map((crumb, index) => ({
      '@type': 'ListItem', position: index + 1, name: crumb.name, item: absoluteUrl(crumb.path),
    })),
  };
}

/** Question fréquente, affichée sur la page et reprise telle quelle dans les données structurées. */
export interface Faq { question: string; answer: string }

export function faqData(path: string, faq: Faq[]): JsonLd {
  return {
    '@type': 'FAQPage',
    '@id': `${absoluteUrl(path)}#questions`,
    mainEntity: faq.map(({ question, answer }) => ({ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } })),
  };
}

/** Graphe JSON-LD complet de la page : éditeur, site, page, fil d'Ariane, puis les nœuds propres à la page. */
export function structuredData(head: PageHead): JsonLd {
  const breadcrumb = breadcrumbData(head);
  const page: JsonLd = {
    '@type': head.pageType ?? 'WebPage',
    '@id': pageId(head.path),
    url: absoluteUrl(head.path),
    name: head.title,
    description: head.description,
    inLanguage: 'fr-FR',
    isPartOf: { '@id': websiteId },
    publisher: { '@id': organizationId },
    primaryImageOfPage: { '@type': 'ImageObject', url: absoluteUrl(shareImage.path), width: shareImage.width, height: shareImage.height },
    dateModified: head.updated,
    ...(breadcrumb ? { breadcrumb: { '@id': breadcrumb['@id'] } } : {}),
  };
  return {
    '@context': 'https://schema.org',
    '@graph': [organizationData(), websiteData(), page, ...(breadcrumb ? [breadcrumb] : []), ...(head.data ?? [])],
  };
}

/** Balise de la tête gérée par le référencement (`data-seo` : remplacée à chaque changement de page). */
export interface HeadTag { name: 'meta' | 'link' | 'script'; attributes: Record<string, string>; text?: string }

/** JSON sûr dans une balise <script> : `<` échappé (pas de `</script>` possible dans le contenu). */
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

/** Balises de la tête d'une page : canonique, partage Open Graph et Twitter, données structurées. */
export function headTags(head: PageHead): HeadTag[] {
  const url = absoluteUrl(head.path);
  const image = absoluteUrl(shareImage.path);
  const property = (name: string, content: string): HeadTag => ({ name: 'meta', attributes: { property: name, content } });
  const named = (name: string, content: string): HeadTag => ({ name: 'meta', attributes: { name, content } });
  return [
    { name: 'link', attributes: { rel: 'canonical', href: url } },
    property('og:type', head.kind ?? 'website'),
    property('og:site_name', siteName),
    property('og:locale', 'fr_FR'),
    property('og:title', head.title),
    property('og:description', head.description),
    property('og:url', url),
    property('og:image', image),
    property('og:image:width', String(shareImage.width)),
    property('og:image:height', String(shareImage.height)),
    property('og:image:alt', shareImage.alt),
    named('twitter:card', 'summary_large_image'),
    named('twitter:title', head.title),
    named('twitter:description', head.description),
    named('twitter:image', image),
    named('twitter:image:alt', shareImage.alt),
    { name: 'script', attributes: { type: 'application/ld+json' }, text: scriptJson(structuredData(head)) },
  ];
}
