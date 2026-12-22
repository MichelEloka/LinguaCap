/**
 * Identifiants Google AdSense de LinguaKlar (EVO-085). Ils ne sont pas secrets : ils figurent dans toute page qui affiche
 * une annonce. Tant que `client` est vide, aucune annonce ni aucun script de Google n'est chargé ; un emplacement sans
 * numéro de bloc ne montre rien non plus.
 * `client` : identifiant d'éditeur (« ca-pub-… ») ; `slots` : numéro de chaque bloc d'annonces display responsive créé
 * dans AdSense (Annonces › Par bloc d'annonces), pour suivre ce que chacun rapporte.
 * Le même identifiant d'éditeur figure dans `public/ads.txt` et dans la balise `google-adsense-account` d'`index.html`.
 */
export const adUnits = ['accueil', 'bibliotheque', 'resultats', 'cartes'] as const;
export type AdUnit = typeof adUnits[number];

/**
 * Emplacements réglables par l'administration (page « Publicités », droit « Régler les publicités ») ; même liste que
 * le serveur. « Après une séance ou un module » et « résultats d'examens » partagent le bloc AdSense des résultats ; les
 * fiches gratuites, celui de la bibliothèque.
 */
export const adPlacements = ['accueil', 'bibliotheque', 'module', 'examens', 'cartes', 'fiches'] as const;
export type AdPlacement = typeof adPlacements[number];
/**
 * Emplacements publics (EVO-090) : pages ouvertes sans compte (fiches « Apprendre l'allemand »), lus par
 * `GET /public/ads`, jamais dans `GET /me` → `ads.placements` (les autres emplacements, ceux d'un compte).
 */
export const publicAdPlacements: readonly AdPlacement[] = ['fiches'];
export const accountAdPlacements: readonly AdPlacement[] = adPlacements.filter((placement) => !publicAdPlacements.includes(placement));
export const adUnitOf: Record<AdPlacement, AdUnit> = {
  accueil: 'accueil', bibliotheque: 'bibliotheque', module: 'resultats', examens: 'resultats', cartes: 'cartes', fiches: 'bibliotheque',
};

export interface AdsenseConfig { client: string; slots: Record<AdUnit, string> }

export const adsense: AdsenseConfig = {
  client: 'ca-pub-1150668704722562',
  slots: { accueil: '1446847874', bibliotheque: '6882861590', resultats: '5335131155', cartes: '2476712724' },
};

/**
 * Domaine de LinguaKlar en production (site, application installée, appli Android) : seul endroit où Google est appelé.
 * Une copie locale, de recette ou de démonstration ne demande jamais d'annonce (trafic que Google tiendrait pour non
 * valable) ; le domaine racine `emichfer.org` redirige ici.
 */
export const adsHosts: ReadonlySet<string> = new Set(['linguaklar.emichfer.org']);
export const servesAds = (hostname: string) => adsHosts.has(hostname);
