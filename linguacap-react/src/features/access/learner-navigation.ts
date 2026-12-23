/**
 * Menu de l'élève en trois groupes (EVO-150, reprise UX) : « Apprendre », « Mon suivi », « Ensemble ». Appliqué une fois
 * tous les liens posés (jeux, annuaire, école, classes, calendrier, tests…) : chaque lien connu rejoint son groupe, dans
 * l'ordre ci-dessous ; un lien inconnu (« Tests »…) ferme la liste, sans groupe.
 *
 * La barre du bas sur téléphone garde ses quatre raccourcis (Aujourd'hui, Planning, Bibliothèque, Messages), désignés
 * ici (`tab`) et non plus par leur rang : « Mes messages » est rangé dans « Ensemble » sans quitter la barre du bas.
 */
const groups: { name: string; paths: string[] }[] = [
  { name: 'Apprendre', paths: ['/espace', '/espace/planning', '/espace/bibliotheque', '/espace/exercices', '/espace/cartes', '/espace/jeux', '/espace/mots'] },
  { name: 'Mon suivi', paths: ['/espace/calendrier', '/espace/progres', '/espace/contrat', '/espace/rencontres'] },
  { name: 'Ensemble', paths: ['/espace/messages', '/espace/professeurs', '/espace/ecole', '/espace/classes'] },
];
const tabs = new Set(['/espace', '/espace/planning', '/espace/bibliotheque', '/espace/messages']);

export function groupedLearnerLinks<T extends { path: string }>(links: readonly T[]): (T & { group?: string; tab?: boolean })[] {
  const placed: (T & { group?: string; tab?: boolean })[] = [];
  for (const { name, paths } of groups) {
    for (const path of paths) {
      const link = links.find((item) => item.path === path);
      if (link) placed.push({ ...link, group: name, ...(tabs.has(path) ? { tab: true } : {}) });
    }
  }
  const known = new Set(groups.flatMap(({ paths }) => paths));
  return [...placed, ...links.filter((link) => !known.has(link.path))];
}
