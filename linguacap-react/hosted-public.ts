import { readdirSync } from 'node:fs';

/**
 * Fichiers du dossier public publiés par la version hébergée (`vite build --mode integration`, qui ne copie pas le dossier
 * public : ses médias de démonstration restent hors ligne). La marque et l'application installable : manifeste, service
 * worker, page hors connexion, icônes et captures de la fenêtre d'installation, `ads.txt` (vendeurs publicitaires
 * autorisés, EVO-085), `robots.txt` (moteurs de recherche, EVO-088). Tout nouveau fichier cité par le manifeste, le
 * service worker ou index.html doit figurer ici (contrôlé par tests/install.spec.ts et tests/learn.spec.ts).
 */
const folders = ['brand', 'icons', 'screenshots'];

export function hostedPublicFiles(publicDir = new URL('./public/', import.meta.url)): string[] {
  return [
    // Anciens noms du logo (courriels déjà envoyés, modèles de courriels) : même dessin que linguaklar-logo.png.
    'favicon.svg', 'linguaklar-logo.png', 'linguacap-logo.png', /* ancien nom */ 'linguakarl-logo.png', 'manifest.webmanifest', 'sw.js', 'offline.html', 'ads.txt', 'robots.txt',
    ...folders.flatMap((folder) => readdirSync(new URL(`${folder}/`, publicDir)).map((name) => `${folder}/${name}`)),
  ];
}

/**
 * Fichiers produits par le build lui-même (vite.config.ts, prerender.ts), publiés dans les deux modes : liste des
 * fichiers du service worker, plan du site (EVO-107, daté par page) et version publiée (EVO-125).
 */
export const generatedPublicFiles = ['asset-list.json', 'sitemap.xml', 'version.json'];
