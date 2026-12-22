#!/usr/bin/env node
// Couverture des consignes en allemand (EVO-128) : pour chaque dossier (content/de, de-entrainement, de-certification,
// de-examens, de-blancs) et chaque niveau, les consignes qui ont une version allemande (marqueur des niveaux B séparé,
// ou dictionnaire content/i18n/consignes-de), celles qui n'en ont pas besoin (déjà en allemand) et celles qui manquent.
// Voir consignes-lib.mjs pour la forme des consignes bilingues.
//
// Usage :
//   node infra/content/consignes-de.mjs                       couverture par dossier, niveau et genre de consigne
//   node infra/content/consignes-de.mjs --missing <fichier>   écrit dans <fichier> (hors du dépôt de préférence) les
//                                                              consignes françaises sans version allemande, regroupées
//                                                              (texte identique traduit une fois), avec leur nombre et
//                                                              leur fichier de dictionnaire
//   node infra/content/consignes-de.mjs --splits [how]        exemples de séparation des marqueurs (full, suffix, keep…)
//   node infra/content/consignes-de.mjs --strict              code de sortie 1 s'il manque une consigne A1 ou A2 du cours
import { writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { BANKS, availableLevels, contentDir, loadLevel, root } from './content-lib.mjs';
import { consigneOf, consigneSites, dictionary, hasMarker, statsOf } from './consignes-lib.mjs';

/** Racines contrôlées et fichier de dictionnaire de leurs consignes (cours : un fichier par niveau). */
export const ROOTS = [
  { folder: 'de', directory: contentDir, file: (levelId) => levelId },
  { folder: 'de-entrainement', directory: BANKS.entrainement.directory, file: () => 'entrainement' },
  { folder: 'de-certification', directory: BANKS.certification.directory, file: () => 'certification' },
  { folder: 'de-examens', directory: BANKS.examens.directory, file: () => 'examens' },
  { folder: 'de-blancs', directory: BANKS.blancs.directory, file: () => 'blancs' },
];

/** Niveaux chargés de toutes les racines : { folder, levelId, level, file }. */
export function allLevels() {
  return ROOTS.flatMap((entry) => availableLevels(entry.directory).map((levelId) => ({
    folder: entry.folder, levelId, level: loadLevel(levelId, entry.directory), file: entry.file(levelId),
  })));
}

/** Bilan de couverture et consignes manquantes regroupées. */
export function coverage(levels = allLevels()) {
  const stats = statsOf(levels.map(({ level }) => level));
  const rows = new Map();
  const missing = new Map();
  const splits = new Map();
  const row = (key) => {
    if (!rows.has(key)) rows.set(key, { german: 0, translated: 0, inline: 0, missing: 0 });
    return rows.get(key);
  };
  for (const { folder, levelId, level, file } of levels) {
    for (const site of consigneSites(level)) {
      const value = site.holder?.[site.field];
      if (typeof value !== 'string' || !value.trim()) continue;
      const result = consigneOf(site, { stats });
      const counters = [row(`${folder}/${levelId}|${site.kind}`), row(`${folder}/${levelId}|*`)];
      const lacking = site.lead ? result.missing : (result.how === 'missing' ? [value] : []);
      const inline = site.lead ? hasMarker(value.split(/\n[ \t]*\n/)[0]) : result.how === 'inline';
      for (const counter of counters) {
        if (lacking.length) counter.missing++;
        else if (inline) counter.inline++;
        else if (result.de) counter.translated++;
        else counter.german++;
      }
      if (!site.lead && result.split) {
        const list = splits.get(result.split) ?? [];
        list.push({ source: value, fr: result.fr, de: result.de });
        splits.set(result.split, list);
      }
      for (const french of lacking) {
        const entry = missing.get(french) ?? { fr: french, count: 0, kinds: new Set(), where: [], file, levelId };
        entry.count++;
        entry.kinds.add(site.kind);
        if (entry.where.length < 3) entry.where.push(`${folder}/${site.where}`);
        missing.set(french, entry);
      }
    }
  }
  return { rows, missing: [...missing.values()].map((entry) => ({ ...entry, kinds: [...entry.kinds] })), splits };
}

const percent = (part, total) => (total ? `${Math.floor((part / total) * 1000) / 10} %` : '—');

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1:')}`
  || process.argv[1]?.endsWith('consignes-de.mjs')) {
  const args = process.argv.slice(2);
  const { entries, conflicts } = dictionary();
  const result = coverage();
  console.log(`Dictionnaire : ${entries.size} entrées (${[...entries.values()].filter((value) => value === null).length} sans version allemande).`);
  for (const conflict of conflicts) console.log(`Conflit · « ${conflict.french.slice(0, 80)} » : ${conflict.files.join(' et ')}`);
  console.log('\nDossier/niveau        genre          avec allemand  dont marqueurs  déjà allemand  manquantes  couverture');
  for (const [key, counter] of [...result.rows].sort(([a], [b]) => a.localeCompare(b))) {
    const [where, kind] = key.split('|');
    const withGerman = counter.translated + counter.inline;
    console.log(`${where.padEnd(22)}${(kind === '*' ? 'total' : kind).padEnd(15)}${String(withGerman).padStart(13)}`
      + `${String(counter.inline).padStart(16)}${String(counter.german).padStart(15)}${String(counter.missing).padStart(12)}`
      + `${percent(withGerman, withGerman + counter.missing).padStart(12)}`);
  }
  const groups = result.missing;
  console.log(`\n${groups.length} texte(s) français sans version allemande (${groups.reduce((sum, entry) => sum + entry.count, 0)} emplois).`);
  const index = args.indexOf('--missing');
  if (index >= 0) {
    const file = args[index + 1];
    if (!file || file.startsWith('--')) throw new Error('--missing <fichier> : fichier de sortie attendu.');
    writeFileSync(file, JSON.stringify(groups, null, 1) + '\n');
    console.log(`Liste écrite dans ${relative(root, file).startsWith('..') ? file : relative(root, file)}.`);
  }
  const splitIndex = args.indexOf('--splits');
  if (splitIndex >= 0) {
    for (const [how, list] of result.splits) console.log(`Marqueurs séparés · ${how} : ${list.length}`);
    const how = args[splitIndex + 1];
    for (const sample of (result.splits.get(how) ?? []).slice(0, 30)) {
      console.log(`- ${sample.source}\n    fr : ${sample.fr}\n    de : ${sample.de}`);
    }
  }
  if (args.includes('--strict')) {
    const course = groups.filter((entry) => ['a1', 'a2'].includes(entry.file));
    if (course.length) {
      console.error(`${course.length} consigne(s) A1 ou A2 du cours sans version allemande.`);
      process.exit(1);
    }
  }
}
