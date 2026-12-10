#!/usr/bin/env node
// Écrit le texte attendu de chaque son (clé → texte prononcé) pour le contrôle par reconnaissance vocale.
// Usage : node infra/content/expected-transcripts.mjs <fichier de sortie> [a1|a2|b1|placement …] [--segments]
//   sans niveau : tous les niveaux disponibles (dossiers content/de/<niveau> avec level.json) et le test de niveau.
//   --content <dossier> : niveaux construits ailleurs (aperçu de build-v4 ou build-b), manifeste dans <dossier>/media/audio.
//   --bank entrainement|certification|examens|blancs : banques de l'espace exercices (content/de-entrainement,
//   content/de-certification), examens de passage (content/de-examens) ou examens blancs (content/de-blancs).
//   --segments : ajoute une entrée par ligne des sons à segments (lexique) : « clé@n » → { key, text, start, end },
//                d'après le manifeste audio (le segment est découpé puis retranscrit seul).
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  allMedia, audioManifest, availableLevels, bankOf, contentDir, loadLevel, loadPlacement, placementMedia, spokenLines, spokenText,
} from './content-lib.mjs';

const args = process.argv.slice(2);
const contentIndex = args.indexOf('--content');
const bankIndex = args.indexOf('--bank');
const bank = bankIndex >= 0 ? bankOf(args[bankIndex + 1]) : null;
if (bankIndex >= 0 && !bank) throw new Error(`--bank « ${args[bankIndex + 1]} » : entrainement, certification, examens ou blancs.`);
const base = bank?.directory ?? (contentIndex >= 0 ? resolve(args[contentIndex + 1]) : contentDir);
const [output, ...targets] = args.filter((value, index) => !value.startsWith('--') && (contentIndex < 0 || index !== contentIndex + 1)
  && (bankIndex < 0 || index !== bankIndex + 1));
const withSegments = args.includes('--segments');
const manifest = withSegments ? audioManifest(join(base, 'media', 'audio')) : {};
const levels = availableLevels(base);
const expected = {};
for (const target of targets.length ? targets : [...levels, ...(base === contentDir ? ['placement'] : [])]) {
  if (target === 'placement') {
    for (const media of placementMedia(loadPlacement())) if (media.kind === 'audio') expected[media.key] = spokenText(media);
    continue;
  }
  let level;
  try {
    level = loadLevel(target, base);
  } catch {
    // Niveau en cours de rédaction : seuls les modules présents sont contrôlés.
    continue;
  }
  for (const media of allMedia(level)) {
    if (media.kind !== 'audio') continue;
    expected[media.key] = spokenText(media);
    const segments = manifest[media.key]?.segments;
    if (!media.segments || !segments) continue;
    spokenLines(media).forEach((line, index) => {
      if (segments[index]) expected[`${media.key}@${index}`] = { key: media.key, text: line.text.trim(), ...segments[index] };
    });
  }
}
writeFileSync(output, JSON.stringify(expected, null, 2));
console.log(`${Object.keys(expected).length} son(s) ou segment(s) attendus.`);
