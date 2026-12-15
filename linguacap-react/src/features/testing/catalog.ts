/**
 * Catalogue des fonctionnalités à tester (EVO-058) : un fichier par profil dans `catalogue/` (commun, élève, professeur,
 * suiveur, administration), tenu par l'équipe produit. Ce module les relit avec prudence (un fichier incomplet ne casse
 * pas l'espace), compose le catalogue d'un testeur selon son profil et sert les titres aux retours (`featureTitleOf`).
 *
 * Composition : « Commun » pour tous, puis le catalogue du rôle. Élève : fonctionnalités sans `only`, plus `only: "suivi"`
 * avec un professeur référent ou `only: "autonome"` sans. Équipe (`staff`) : fonctionnalités de l'administration dont
 * `only` est une de ses permissions (`catalogue`, `correction`) ; celles sans `only` restent à l'administration.
 */
import commonFile from './catalogue/common.json';
import learnerFile from './catalogue/learner.json';
import teacherFile from './catalogue/teacher.json';
import followerFile from './catalogue/follower.json';
import adminFile from './catalogue/admin.json';
import type { Profile } from '../../integration/api';
import { setFeatureTitleLookup } from '../../integration/reports';
import { FEATURE_ID } from '../../integration/testing';
import { keepFrench } from '../../i18n/translator';

export type CatalogProfile = 'common' | 'learner' | 'teacher' | 'follower' | 'admin';
export type FeatureOnly = 'suivi' | 'autonome' | 'catalogue' | 'correction';

export interface CatalogArea { id: string; title: string }
export interface CatalogFeature {
  id: string;
  profile: CatalogProfile;
  area: string;
  title: string;
  /** Écran (adresse commençant par « / ») ou indication libre (« Écran d'accueil du téléphone »). */
  where: string;
  steps: string[];
  expected: string;
  /** Condition préalable (compte, état des données) ; absente quand aucune. */
  condition?: string;
  only?: FeatureOnly;
}
export interface Catalog { profile: CatalogProfile; areas: CatalogArea[]; features: CatalogFeature[] }

export const catalogProfiles: readonly CatalogProfile[] = ['common', 'learner', 'teacher', 'follower', 'admin'];
export const catalogProfileLabels: Record<CatalogProfile, string> = {
  common: 'Commun', learner: 'Élève', teacher: 'Professeur', follower: 'Suiveur', admin: 'Administration',
};

const onlyValues: readonly FeatureOnly[] = ['suivi', 'autonome', 'catalogue', 'correction'];
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

function parseCatalog(profile: CatalogProfile, raw: unknown): Catalog {
  const data = (raw && typeof raw === 'object' ? raw : {}) as { areas?: unknown; features?: unknown };
  const areas = (Array.isArray(data.areas) ? data.areas : []).flatMap((item): CatalogArea[] => {
    const area = (item ?? {}) as Record<string, unknown>;
    return text(area.id) && text(area.title) ? [{ id: text(area.id), title: text(area.title) }] : [];
  });
  const seen = new Set<string>();
  const features = (Array.isArray(data.features) ? data.features : []).flatMap((item): CatalogFeature[] => {
    const feature = (item ?? {}) as Record<string, unknown>;
    const id = text(feature.id);
    const title = text(feature.title);
    // Identifiant du contrat (`<profil>.<domaine>.<fonctionnalité>`), préfixé par le profil du fichier, unique.
    if (!FEATURE_ID.test(id) || !id.startsWith(`${profile}.`) || seen.has(id) || !title) return [];
    seen.add(id);
    const only = onlyValues.includes(feature.only as FeatureOnly) ? feature.only as FeatureOnly : undefined;
    return [{
      id, profile, title,
      area: text(feature.area) || id.split('.')[1],
      where: text(feature.where),
      steps: (Array.isArray(feature.steps) ? feature.steps : []).map(text).filter(Boolean),
      expected: text(feature.expected),
      ...(text(feature.condition) ? { condition: text(feature.condition) } : {}),
      ...(only ? { only } : {}),
    }];
  });
  // Un domaine cité par une fonctionnalité mais absent de la liste garde un titre lisible.
  for (const feature of features) {
    if (!areas.some((area) => area.id === feature.area)) areas.push({ id: feature.area, title: feature.area.replace(/-/g, ' ') });
  }
  return { profile, areas, features };
}

export const catalogs: Record<CatalogProfile, Catalog> = {
  common: parseCatalog('common', commonFile),
  learner: parseCatalog('learner', learnerFile),
  teacher: parseCatalog('teacher', teacherFile),
  follower: parseCatalog('follower', followerFile),
  admin: parseCatalog('admin', adminFile),
};

const byId = new Map(catalogProfiles.flatMap((profile) => catalogs[profile].features.map((feature) => [feature.id, feature] as const)));
const areaTitles = new Map(catalogProfiles.flatMap((profile) => catalogs[profile].areas.map((area) => [`${profile}.${area.id}`, area.title] as const)));

export const featureById = (id: string | null | undefined): CatalogFeature | null => (id && byId.get(id)) || null;
export const areaTitle = (feature: Pick<CatalogFeature, 'profile' | 'area'>) => areaTitles.get(`${feature.profile}.${feature.area}`) ?? feature.area;

// Les retours (signalements `feature`) affichent le titre de la fonctionnalité.
setFeatureTitleLookup((id) => byId.get(id)?.title ?? null);

/** Toutes les fonctionnalités, dans l'ordre des fichiers (synthèse de l'administration). */
export const allFeatures: CatalogFeature[] = catalogProfiles.flatMap((profile) => catalogs[profile].features);

// Le catalogue est écrit en français pour tous les testeurs (EVO-070) : jamais traduit à moitié dans l'interface anglaise.
keepFrench([
  ...catalogProfiles.flatMap((profile) => catalogs[profile].areas.map((area) => area.title)),
  ...allFeatures.flatMap((feature) => [feature.title, feature.where, feature.expected, feature.condition, ...feature.steps]),
]);

/** Catalogue d'un testeur : « Commun » puis celui de son rôle, filtré selon son suivi ou ses permissions. */
export function catalogFor(profile: Pick<Profile, 'role' | 'teacherId' | 'permissions'>): CatalogFeature[] {
  const common = catalogs.common.features;
  switch (profile.role) {
    case 'learner': {
      const mode: FeatureOnly = profile.teacherId ? 'suivi' : 'autonome';
      return [...common, ...catalogs.learner.features.filter((feature) => !feature.only || feature.only === mode)];
    }
    case 'teacher': return [...common, ...catalogs.teacher.features];
    case 'follower': return [...common, ...catalogs.follower.features];
    case 'admin': return [...common, ...catalogs.admin.features];
    default: return [...common, ...catalogs.admin.features.filter((feature) => feature.only && (profile.permissions ?? []).includes(feature.only as 'catalogue' | 'correction'))];
  }
}

/** Adresse ouvrable de `where` : un chemin de l'application sans segment à remplacer (`<élève>`, `:id`). */
export function featureLink(feature: Pick<CatalogFeature, 'where'>): string | null {
  const where = feature.where;
  if (!where.startsWith('/') || /[<>:{}\s]/.test(where)) return null;
  return where;
}

const normalize = (value: string) => value.toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Recherche plein texte (titre, domaine, étapes, résultat attendu), sans accents ni casse. */
export function matchesFeature(feature: CatalogFeature, query: string): boolean {
  const search = normalize(query.trim());
  if (!search) return true;
  return normalize([feature.title, areaTitle(feature), feature.where, feature.expected, ...feature.steps].join(' ')).includes(search);
}
