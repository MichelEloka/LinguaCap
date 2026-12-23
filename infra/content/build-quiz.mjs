#!/usr/bin/env node
// Construction des banques de quiz LinguaKlar (EVO-156) à partir des sources content/quiz/source/<niveau>.mjs : un
// document d'import par niveau, content/de-quiz/<niveau>.json, que l'importeur envoie au catalogue
// (node infra/content/import-content.mjs --quiz). Format, règles de rédaction et façons d'importer : content/quiz/README.md.
//
// Usage :
//   node infra/content/build-quiz.mjs                    tous les niveaux des sources, écrit content/de-quiz/<niveau>.json
//   node infra/content/build-quiz.mjs --level a1         un niveau (répétable)
//   node infra/content/build-quiz.mjs --check            vérifie sans rien écrire (et signale un document construit périmé)
//   options : --out <dossier> (défaut content/de-quiz), --quiet
//
// Fait automatiquement : identifiants préfixés du niveau (« voc-001 » → « a1-voc-001 »), réponses des questions à choix
// mélangées par un tirage stable (empreinte de l'identifiant : reconstruire ne change rien) et nommées a à d, vrai-faux sans
// réponses écrites (answer), difficulté 2 et points standard par défaut, textes nettoyés des espaces, contrôles du
// catalogue (structure, complétude, conseils) et répartition par thème, type et difficulté.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from './content-lib.mjs';
import { FORMAT, LEVEL_ID, THEMES, THEME_LABELS, checkBank, countBank, quizDir, quizSourceDir, structureErrors } from './quiz-lib.mjs';

const OPTION_IDS = ['a', 'b', 'c', 'd'];
const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value);

/** Entier pseudo-aléatoire stable tiré de l'empreinte d'un texte. */
function seeded(text) {
  let state = createHash('sha256').update(text).digest().readUInt32BE(0) || 1;
  return () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state / 0x100000000;
  };
}

function shuffled(values, key) {
  const random = seeded(key);
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

/** Question de la source → question du document d'import. */
export function buildQuestion(levelId, question, at) {
  if (!question || typeof question !== 'object') throw new Error(`${at} : question attendue (choix(…) ou vf(…)).`);
  const id = `${levelId}-${question.id}`;
  const built = { id, kind: question.kind, theme: question.theme, difficulty: question.difficulty ?? 2, prompt: clean(question.prompt) };
  if (question.source === 'choix') {
    if (!Array.isArray(question.answers)) throw new Error(`${at} (${question.id}) : liste de réponses attendue.`);
    const answers = question.answers.map((label, position) => ({ label: clean(label), correct: position === 0 }));
    built.options = shuffled(answers, id).map((option, position) => ({ id: OPTION_IDS[position] ?? `o${position + 1}`, ...option }));
  } else if (question.source === 'vf') {
    built.answer = question.answer;
  } else {
    throw new Error(`${at} (${question.id ?? '?'}) : question écrite avec choix(…) ou vf(…) attendue.`);
  }
  if (clean(question.explanation)) built.explanation = clean(question.explanation);
  built.points = question.points ?? 'standard';
  return built;
}

/** Source d'un niveau → document d'import (format 1). */
export function buildBank(source, levelId) {
  if (!source || source.levelId !== levelId) throw new Error(`${levelId} : la source exporte banque('${levelId}', { … }).`);
  const document = {
    format: FORMAT,
    levelId,
    title: clean(source.title),
    description: clean(source.description) ?? '',
    courseShare: source.courseShare,
    note: clean(source.note) ?? '',
    questions: (source.questions ?? []).map((question, index) => buildQuestion(levelId, question, `Question ${index + 1}`)),
  };
  return document;
}

export function sourceLevels(directory = quizSourceDir) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).map((name) => /^([abc][12])\.mjs$/.exec(name)?.[1]).filter(Boolean).sort();
}

async function loadSource(levelId, directory) {
  const file = join(directory, `${levelId}.mjs`);
  if (!existsSync(file)) throw new Error(`Source ${relative(root, file)} introuvable.`);
  const module = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
  return module.default;
}

function percent(part, total) {
  return total ? `${Math.round((part / total) * 100)} %` : '0 %';
}

function summary(levelId, document, check) {
  const counts = countBank(document.questions);
  const themes = THEMES.map((theme) => `${THEME_LABELS[theme]} ${counts.themes[theme]} (${percent(counts.themes[theme], counts.total)})`).join(', ');
  const lines = [
    `${levelId.toUpperCase()} : ${counts.total} questions, ${check.publishable ? 'publiable' : 'NON publiable'}`
      + `${check.warnings.length ? `, ${check.warnings.length} conseil(s)` : ''}`,
    `   thèmes : ${themes}`,
    `   types : choix ${counts.kinds.choice}, vrai-faux ${counts.kinds.true_false} (${percent(counts.kinds.true_false, counts.total)})`
      + ` ; difficulté : 1 → ${counts.difficulties[1]}, 2 → ${counts.difficulties[2]}, 3 → ${counts.difficulties[3]}`,
  ];
  return lines.join('\n');
}

async function main(argv) {
  const levels = [];
  let check = false;
  let quiet = false;
  let out = quizDir;
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === '--level') levels.push(String(argv[++index] ?? '').toLowerCase());
    else if (argument === '--check') check = true;
    else if (argument === '--quiet') quiet = true;
    else if (argument === '--out') out = resolve(argv[++index] ?? '');
    else throw new Error(`Option inconnue : ${argument}`);
  }
  for (const level of levels) if (!LEVEL_ID.test(level)) throw new Error(`Niveau inconnu : ${level || '(vide)'}`);
  const targets = levels.length ? levels : sourceLevels();
  if (!targets.length) throw new Error(`Aucune source dans ${relative(root, quizSourceDir)}.`);
  let failed = false;
  for (const levelId of targets) {
    const document = buildBank(await loadSource(levelId, quizSourceDir), levelId);
    const errors = structureErrors(document);
    const result = checkBank(document);
    if (errors.length || !result.publishable) failed = true;
    for (const error of errors) console.error(`${levelId} : ${error}`);
    for (const issue of result.issues) console.error(`${levelId} : ${issue.message}`);
    if (!quiet) {
      console.log(summary(levelId, document, result));
      for (const warning of result.warnings) console.log(`   conseil : ${warning.message}`);
    }
    const json = `${JSON.stringify(document, null, 2)}\n`;
    const file = join(out, `${levelId}.json`);
    if (check) {
      // Fins de ligne comparées sans tenir compte de la conversion de Git sous Windows (core.autocrlf).
      if (!existsSync(file) || readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== json) {
        console.log(`   ${relative(root, file)} est à reconstruire (node infra/content/build-quiz.mjs --level ${levelId}).`);
      }
    } else if (!errors.length) {
      mkdirSync(out, { recursive: true });
      writeFileSync(file, json);
      if (!quiet) console.log(`   écrit : ${relative(root, file)}`);
    }
  }
  if (failed) {
    console.error('Banque(s) à corriger avant la publication.');
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
