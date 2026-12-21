/**
 * Référencement des textes juridiques (EVO-107) : tête de `/conditions` et de `/confidentialite`, datée par leur version.
 * Les descriptions des résultats de recherche sont écrites ici : le résumé affiché sur la page appartient au texte
 * validé (legal-texts.ts), qui n'est pas modifié pour le référencement.
 */
import { siteName, type PageHead } from '../../seo/site';
import { legalDocuments, type LegalDocument } from './legal-texts';

const descriptions: Record<LegalDocument['kind'], string> = {
  terms: `Conditions d’utilisation de ${siteName}, plateforme d’apprentissage de l’allemand : inscription, engagements de chacun et garanties de la plateforme.`,
  privacy: `Politique de confidentialité de ${siteName} : données traitées, finalités, destinataires, durées de conservation et exercice de vos droits.`,
};

function legalHead(document: LegalDocument): PageHead {
  return {
    path: document.path,
    title: `${document.title} · ${siteName}`,
    description: descriptions[document.kind],
    updated: document.version,
    breadcrumbs: [{ name: 'Accueil', path: '/' }, { name: document.title, path: document.path }],
  };
}

export const legalHeads: Record<LegalDocument['kind'], PageHead> = {
  terms: legalHead(legalDocuments.terms),
  privacy: legalHead(legalDocuments.privacy),
};
