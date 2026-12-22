#!/usr/bin/env node
// Ordre des migrations (22/12/2026) : `supabase db push` refuse d'appliquer en production une migration dont le numéro
// est plus ancien que la dernière déjà appliquée (« Found local migration files to be inserted before the last
// migration on remote database »), et la publication s'arrête. Ce contrôle, joué par la CI, le détecte avant :
// chaque migration absente de la dernière version publiée doit porter un numéro plus récent que la dernière migration
// de cette version. Référence : la dernière étiquette `vAAAA.MM.JJ.N` (posée après chaque mise en production réussie ;
// la branche production, elle, peut contenir des migrations d'un déploiement refusé, jamais appliquées).
//
//   node infra/ci/check-migration-order.mjs [référence, par défaut la dernière étiquette v*]
//
// Sans référence lisible (copie sans étiquettes), le contrôle est sauté avec un avertissement.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const latestTag = () => {
  try {
    return execFileSync('git', ['tag', '-l', 'v*', '--sort=-v:refname'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n').map((tag) => tag.trim()).find(Boolean);
  } catch {
    return undefined;
  }
};
const reference = process.argv[2] ?? latestTag();
if (!reference) {
  console.log('Avertissement : aucune étiquette de version lisible, ordre des migrations non contrôlé.');
  process.exit(0);
}
const folder = 'supabase/migrations';
const version = (name) => name.slice(0, 14);

let deployed;
try {
  deployed = execFileSync('git', ['ls-tree', '--name-only', `${reference}:${folder}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n').filter((name) => name.endsWith('.sql'));
} catch {
  console.log(`Avertissement : ${reference} est illisible, ordre des migrations non contrôlé.`);
  process.exit(0);
}
const latest = deployed.map(version).sort().at(-1) ?? '';
const known = new Set(deployed);
const pending = readdirSync(folder).filter((name) => name.endsWith('.sql') && !known.has(name)).sort();
const late = pending.filter((name) => version(name) <= latest);
if (late.length) {
  console.error(`Dernière migration publiée (${reference}) : ${latest}. Ces migrations ont un numéro plus ancien et seraient refusées :`);
  for (const name of late) console.error(`  ${name}`);
  console.error('Renumérotez-les après la dernière migration de production (et mettez à jour leurs références).');
  process.exit(1);
}
console.log(`Ordre des migrations correct (${reference}) : ${pending.length} à appliquer, toutes après ${latest || 'aucune'}.`);
