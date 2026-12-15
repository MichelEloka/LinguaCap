/**
 * Identifiants Google AdSense de LinguaCap (EVO-085). Ils ne sont pas secrets : ils figurent dans toute page qui affiche
 * une annonce. Tant que `client` est vide, aucune annonce ni aucun script de Google n'est chargé ; un emplacement sans
 * numéro de bloc ne montre rien non plus.
 * `client` : identifiant d'éditeur (« ca-pub-… ») ; `slots` : numéro de chaque bloc d'annonces display responsive créé
 * dans AdSense (Annonces › Par bloc d'annonces), un par emplacement pour suivre ce que chacun rapporte.
 * Le même identifiant d'éditeur figure dans `public/ads.txt` et dans la balise `google-adsense-account` d'`index.html`.
 */
export const adPlacements = ['accueil', 'bibliotheque', 'resultats', 'cartes'] as const;
export type AdPlacement = typeof adPlacements[number];

export interface AdsenseConfig { client: string; slots: Record<AdPlacement, string> }

export const adsense: AdsenseConfig = {
  client: 'ca-pub-1150668704722562',
  slots: { accueil: '', bibliotheque: '', resultats: '', cartes: '' },
};
