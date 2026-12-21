/**
 * Référencement de la rubrique « Apprendre l'allemand » (EVO-107) : tête de la liste des fiches et de chaque fiche.
 * Le titre d'une fiche dans les résultats de recherche précise la langue et le niveau (« … en allemand (A2) ») ; le
 * titre affiché sur la page reste celui de la fiche. Une fiche est un article pédagogique (Article et LearningResource).
 */
import { absoluteUrl, organizationId, pageId, shareImage, type PageHead } from '../../seo/site';
import { guidePath, guides, type Guide } from './guides';

/** Mise en ligne des fiches (EVO-088, production du 16/12/2026). */
const published = '2026-12-16';
/** Dernière modification d'une fiche, quand elle diffère de la mise en ligne : à tenir à jour à chaque changement de contenu. */
const modified: Record<string, string> = {};

/** Titres des résultats de recherche, par fiche (le titre de la fiche sinon). */
const searchTitles: Record<string, string> = {
  'genre-des-noms': 'der, die, das : le genre des noms en allemand (A1)',
  'se-presenter': 'Se présenter en allemand : phrases et exemples (A1)',
  'verbe-en-deuxieme-position': 'Le verbe en deuxième position en allemand (A1)',
  prononciation: 'Prononciation allemande : les sons difficiles (A1)',
  'heure-et-dates': 'Dire l’heure et la date en allemand (A1)',
  'accusatif-et-datif': 'Accusatif et datif en allemand : qui fait quoi à qui ?',
  'parfait-haben-sein': 'Le parfait allemand : haben ou sein ? (A2)',
  'verbes-separables': 'Les verbes à particule séparable en allemand (A2)',
  'au-cafe-et-au-restaurant': 'Commander au café et au restaurant en allemand (A2)',
  'subordonnees-weil-dass-wenn-ob': 'Subordonnées allemandes : weil, dass, wenn, ob (B1)',
  'prepositions-mixtes': 'Prépositions mixtes en allemand : wo ? ou wohin ? (B1)',
  'konjunktiv-2': 'Konjunktiv II en allemand : politesse et hypothèses (B2)',
  'niveaux-a1-a-b2': 'Niveaux d’allemand A1, A2, B1, B2 : que sait-on faire ?',
  'quinze-minutes-par-jour': 'Apprendre l’allemand avec 15 minutes par jour',
};

export const learnHubHead: PageHead = {
  path: '/apprendre',
  title: 'Fiches gratuites pour apprendre l’allemand (A1 à B2) · LinguaKarl',
  description: 'Fiches gratuites pour apprendre l’allemand du A1 au B2 : grammaire, vocabulaire, prononciation et conseils, avec des exercices corrigés.',
  updated: published,
  pageType: 'CollectionPage',
  breadcrumbs: [{ name: 'Accueil', path: '/' }, { name: 'Apprendre l’allemand', path: '/apprendre' }],
  data: [{
    '@type': 'ItemList',
    '@id': `${absoluteUrl('/apprendre')}#fiches`,
    name: 'Fiches pour apprendre l’allemand',
    numberOfItems: guides.length,
    itemListElement: guides.map((guide, index) => ({ '@type': 'ListItem', position: index + 1, url: absoluteUrl(guidePath(guide)), name: guide.title })),
  }],
};

const levelNames: Record<Guide['level'], string> = { A1: 'A1', A2: 'A2', B1: 'B1', B2: 'B2', tous: 'Tous niveaux (A1 à B2)' };

function guideHead(guide: Guide): PageHead {
  const path = guidePath(guide);
  const updated = modified[guide.slug] ?? published;
  return {
    path,
    title: `${searchTitles[guide.slug] ?? guide.title} · LinguaKarl`,
    description: guide.summary,
    updated,
    kind: 'article',
    breadcrumbs: [{ name: 'Accueil', path: '/' }, { name: 'Apprendre l’allemand', path: '/apprendre' }, { name: guide.title, path }],
    data: [{
      '@type': ['Article', 'LearningResource'],
      '@id': `${absoluteUrl(path)}#fiche`,
      headline: guide.title,
      description: guide.summary,
      inLanguage: 'fr-FR',
      image: absoluteUrl(shareImage.path),
      datePublished: published,
      dateModified: updated,
      author: { '@id': organizationId },
      publisher: { '@id': organizationId },
      mainEntityOfPage: { '@id': pageId(path) },
      isAccessibleForFree: true,
      learningResourceType: guide.exercise ? 'Fiche de cours avec exercice' : 'Fiche de conseils',
      educationalLevel: levelNames[guide.level],
      timeRequired: `PT${guide.minutes}M`,
      about: { '@type': 'Language', name: 'Allemand', alternateName: 'de' },
      teaches: guide.sections.map((section) => section.title),
      audience: { '@type': 'EducationalAudience', educationalRole: 'student', audienceType: 'Francophones qui apprennent l’allemand' },
    }],
  };
}

const heads = new Map(guides.map((guide) => [guide.slug, guideHead(guide)]));

/** Tête d'une fiche publiée (toujours la même instance : `usePageHead` ne la repose qu'au changement de fiche). */
export const guideHeadOf = (guide: Guide): PageHead => heads.get(guide.slug) ?? guideHead(guide);
export const guideHeads = () => guides.map(guideHeadOf);
