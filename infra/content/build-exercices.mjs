#!/usr/bin/env node
// Construction des banques de l'espace exercices (EVO-045, format 6) à partir des sources content/exercices/source/<niveau> :
// un fichier par type d'entraînement (<type>.mjs : voc, gram, lect, ecout, pron, ecrit, oral), un par modèle de
// certification (certification-<n>.mjs), les réglages du niveau (_level.mjs) et les médias libres ajoutés (_media.mjs).
// Deux racines générées, une par genre de version du catalogue : content/de-entrainement/<niveau> (kind « practice ») et
// content/de-certification/<niveau> (kind « certification »), chacune avec son dossier media. Format et règles de
// rédaction : content/exercices/README.md ; plan P2 §7.6 et annexe « Banques ».
//
// Usage :
//   node infra/content/build-exercices.mjs                                  tous les niveaux, les deux genres, crédits
//   node infra/content/build-exercices.mjs --level b1 [--kind entrainement|certification]
//   node infra/content/build-exercices.mjs --level b1 --only gram,certification-1 --out target/x-preview-r2
//       aperçu partiel (level.json « partial: true », refusé à l'import) dans <out>/de-entrainement et <out>/de-certification ;
//       les fautes de _level.mjs et _media.mjs n'y sont que des avertissements (fichiers d'un autre lot)
//   node infra/content/build-exercices.mjs --essai                          banque d'essai de la recette
//       (content/exercices/source/_essai → content/exercices/essai, level.json « essai: true »)
//   options : --level (répétable ; défaut : tous les dossiers a1 … c2 des sources), --kind, --out <dossier parent des deux
//             racines> (défaut content), --only <fichier,fichier…> (noms sans .mjs ou identifiants de modules, exige --out),
//             --source <dossier> (défaut content/exercices/source), --quiet
//
// Examens de passage (EVO-017, plan vague 3 §8.9, genre de version exam) : --kind examen lit content/examens/source/<niveau>
// (_level.mjs : structure imposée ; variante-<n>.mjs : un sujet) et écrit content/de-examens/<niveau> (level.json avec la
// structure et les médias de toutes les variantes, variante-<n>.json : épreuves et parties au format des évaluations,
// corrigé compris) et content/de-examens/media/credits.json. Guide : content/examens/README.md.
//   node infra/content/build-exercices.mjs --kind examen [--level b1]
//   node infra/content/build-exercices.mjs --kind examen --level b1 --only variante-1 --out target/x-preview-r11
//       aperçu d'une variante (level.json « partial: true », refusé à l'import) dans <out>/de-examens
//   node infra/content/build-exercices.mjs --kind examen --essai             examens d'essai de la recette
//       (content/examens/source/_essai → content/examens/essai/de-examens, level.json « essai: true »)
//
// Fait automatiquement (fonctions partagées avec les cours, build-common.mjs) : séries et parties normalisées, sons des
// dictées et répétitions (<activité>-<question>, voix variées, profil lent du niveau), supports des questions, crédit des
// voix, transcription d'un son d'écoute après la réponse, compétences déduites du type ou de l'épreuve, métadonnées
// practice des modules et des activités, points des épreuves, attribution des textes libres, level.json au format 6 et
// media/credits.json de chaque racine. Les sons (synthesize-v3.py --content /repo/content/de-entrainement) et les images
// (render-images.mjs --content content/de-entrainement) sont produits ensuite par le lot de génération.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  baseCredits, clone, isObject, normalizeActivity, normalizePlacement, normalizeQuestion, pruneMedia, questionMedia, reporter,
  voiceCreditOf, writeJson, writeLevel,
} from './build-common.mjs';
import {
  BANKS, EXAM_SECTIONS, QUESTION_TYPES, allMedia, availableLevels, bankOf, blancsDir, examensDir, exercicesDir, isLibre, loadLevel,
  loadRegistry, mockKey, mockLabel, root, variantKey, variantLabel,
} from './content-lib.mjs';
import { MOCK, MOCK_FORMATS, isLevelId, profileOf } from './level-profiles.mjs';
import { GRILLES, LAUTE, SECTIONS, SECTION_ORDER, TYPES, consigne } from '../../content/exercices/lib.mjs';
import { FORMATS, MENTION_EXAMEN } from '../../content/examens/lib.mjs';
import { FORMATS_BLANC, LISTE } from '../../content/blancs/lib.mjs';
import { COMPETENCES_NOTEES, RETIRES, SEUIL_LINGUACAP, descripteur, formatOf, mentionBlanc } from '../../content/blancs/formats.mjs';

export const FORMAT = 6;
export const SOURCE_DIR = join(exercicesDir, 'source');
export const ESSAI_SOURCE = join(SOURCE_DIR, '_essai');
export const ESSAI_OUT = join(exercicesDir, 'essai');
const TYPE_IDS = Object.keys(TYPES);
const CERTIFICATION_FILE = /^certification-([1-9])$/;

const TYPE_KEYS = new Set(['type', 'title', 'objective', 'sources', 'audioProfile', 'series', 'media']);
const SERIES_KEYS = new Set(['id', 'kind', 'title', 'tags', 'difficulty', 'estimatedMinutes', 'competences', 'lesson', 'questions',
  'placements', 'mission', 'credits']);
const MODEL_KEYS = new Set(['model', 'title', 'objective', 'sources', 'audioProfile', 'passPercent', 'sections', 'media']);
const SECTION_KEYS = new Set(['section', 'label', 'minutes', 'strategies', 'passPercent', 'parts']);
const PART_KEYS = new Set(['teil', 'title', 'kind', 'estimatedMinutes', 'maxPoints', 'competences', 'lesson', 'questions', 'placements',
  'mission', 'tags', 'difficulty', 'credits']);
const LEVEL_KEYS = new Set(['levelId', 'themes', 'notions', 'entrainement', 'certification']);
const BANK_KEYS = { entrainement: new Set(['title', 'description', 'order', 'settings']),
  certification: new Set(['title', 'description', 'models', 'passPercent', 'settings']) };
const SETTINGS_KEYS = new Set(['expectedCompetences', 'successCriteria', 'passPercent']);
const ADDITION_KEYS = new Set(['module', 'media', 'placement', 'after', 'before', 'activity']);
const LESSON_KEYS = new Set(['title', 'description']);
const MISSION_KEYS = new Set(['oral', 'written', 'checklist', 'criteria']);
const QUESTION_KEYS = new Set(['id', 'type', 'prompt', 'explanation', 'options', 'text', 'blanks', 'answers', 'pairs', 'accept', 'voice',
  'threshold', 'showWordCount']);
const PLACEMENT_KEYS = new Set(['media', 'usage', 'alt', 'caption', 'transcriptVisibility', 'decorative', 'questionId', 'optionId']);
const MEDIA_KEYS = new Set(['key', 'kind', 'title', 'alt', 'script', 'segments', 'audioProfile', 'native', 'transcript', 'photo', 'image',
  'credit', 'license', 'sourceUrl']);
const COMPETENCES = ['lecture', 'ecoute', 'expression-ecrite', 'expression-orale'];
/** Licences admises pour un texte adapté (CC BY-SA réservé aux médias, consigne du chantier). */
const TEXT_LICENSES = new Set(['CC0', 'Domaine public', 'CC BY 2.0 FR', 'CC BY 2.5', 'CC BY 3.0', 'CC BY 4.0']);

const unknownKeys = (value, allowed) => Object.keys(value ?? {}).filter((key) => !allowed.has(key));
const where = (file) => relative(root, file).replace(/\\/g, '/');
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const importFile = (file) => import(`${pathToFileURL(file).href}?t=${Date.now()}`);
const isInteger = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;

// --- Lecture et forme des sources ---------------------------------------------------------------------------------------

function checkQuestionsShape(questions, at, report) {
  if (questions !== undefined && !Array.isArray(questions)) report.fail(at, 'questions : liste attendue');
  for (const question of Array.isArray(questions) ? questions : []) {
    const questionAt = `${at} › question ${question?.id}`;
    if (!isObject(question)) {
      report.fail(questionAt, 'objet attendu (choice(), fill()… de content/exercices/lib.mjs)');
      continue;
    }
    for (const key of unknownKeys(question, QUESTION_KEYS)) report.fail(questionAt, `clé « ${key} » inconnue`);
    if (question.type !== undefined && !QUESTION_TYPES.includes(question.type)) report.fail(questionAt, `type « ${question.type} » inconnu`);
  }
}

function checkActivityShape(activity, at, keys, report) {
  for (const key of unknownKeys(activity, keys)) report.fail(at, `clé « ${key} » inconnue (${[...keys].join(', ')})`);
  if (activity.lesson !== undefined && !isObject(activity.lesson)) report.fail(at, 'lesson : { description } attendu');
  for (const key of unknownKeys(activity.lesson, LESSON_KEYS)) report.fail(at, `lesson : clé « ${key} » inconnue`);
  if (activity.mission !== undefined && activity.mission !== null) {
    if (!isObject(activity.mission)) report.fail(at, 'mission : { oral, written, checklist, criteria } attendu');
    for (const key of unknownKeys(activity.mission, MISSION_KEYS)) report.fail(at, `mission : clé « ${key} » inconnue`);
  }
  checkQuestionsShape(activity.questions, at, report);
  if (activity.placements !== undefined && !Array.isArray(activity.placements)) report.fail(at, 'placements : liste attendue');
  for (const placement of Array.isArray(activity.placements) ? activity.placements : []) {
    for (const key of unknownKeys(placement, PLACEMENT_KEYS)) report.fail(`${at} › support ${placement?.media}`, `clé « ${key} » inconnue`);
  }
  if (activity.credits !== undefined && !(Array.isArray(activity.credits) && activity.credits.every(isLibre))) {
    report.fail(at, 'credits : liste de chemins « libre/… » du registre (content/exercices/libre/registre.json)');
  }
}

function checkMediaShape(list, at, report) {
  if (list !== undefined && !Array.isArray(list)) report.fail(at, 'media : liste attendue');
  for (const media of Array.isArray(list) ? list : []) {
    if (!isObject(media) || !media.key) report.fail(at, 'média sans clé');
    else for (const key of unknownKeys(media, MEDIA_KEYS)) report.fail(`${at} › média ${media.key}`, `clé « ${key} » inconnue`);
  }
}

/** Réglages de _level.mjs : closed lists des étiquettes, genres, ordre des types, modèles, réglages du document. */
function checkLevelShape(levelSource, at, levelId, report) {
  for (const key of unknownKeys(levelSource, LEVEL_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...LEVEL_KEYS].join(', ')})`);
  if (levelSource.levelId !== undefined && levelSource.levelId !== levelId) report.fail(at, `levelId « ${levelSource.levelId} » : ${levelId} attendu (nom du dossier)`);
  for (const field of ['themes', 'notions']) {
    if (!isObject(levelSource[field])) report.fail(at, `${field} : objet { slug: libellé } attendu (liste fermée des étiquettes)`);
    for (const [slug, label] of Object.entries(levelSource[field] ?? {})) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || !text(label)) report.fail(`${at} › ${field}`, `« ${slug} » : slug en minuscules et tirets, avec un libellé`);
    }
  }
  for (const name of ['entrainement', 'certification']) {
    const bank = levelSource[name];
    if (!isObject(bank)) {
      report.fail(at, `${name} : objet attendu (titre, description, réglages)`);
      continue;
    }
    for (const key of unknownKeys(bank, BANK_KEYS[name])) report.fail(`${at} › ${name}`, `clé « ${key} » inconnue (${[...BANK_KEYS[name]].join(', ')})`);
    for (const key of unknownKeys(bank.settings, SETTINGS_KEYS)) report.fail(`${at} › ${name}.settings`, `clé « ${key} » inconnue`);
    if (!text(bank.title) || text(bank.title).length > 120) report.fail(`${at} › ${name}`, 'title : 1 à 120 caractères');
    if (typeof bank.description !== 'string' || bank.description.length > 2000) report.fail(`${at} › ${name}`, 'description : texte de 2 000 caractères au plus');
  }
  const order = levelSource.entrainement?.order;
  if (!Array.isArray(order) || !order.length || order.some((type) => !TYPE_IDS.includes(type)) || new Set(order).size !== order.length) {
    report.fail(`${at} › entrainement.order`, `liste de types sans doublon parmi ${TYPE_IDS.join(', ')}`);
  }
  const models = levelSource.certification?.models;
  if (!Array.isArray(models) || !models.length || models.some((model) => !isInteger(model, 1, 9)) || new Set(models).size !== models.length) {
    report.fail(`${at} › certification.models`, 'liste de numéros de modèles (1 à 9) sans doublon');
  }
}

/**
 * Sources d'un niveau : fichiers de types et de modèles (tous, ou ceux de --only), _level.mjs et _media.mjs. Les fautes
 * des fichiers de niveau passent par levelReport (avertissements dans un aperçu partiel).
 */
async function loadSources(directory, levelId, only, report, levelReport) {
  const types = new Map();
  const models = new Map();
  let levelSource = null;
  let additions = [];
  const files = readdirSync(directory).filter((name) => name.endsWith('.mjs') && !name.startsWith('.')).sort();
  for (const name of files) {
    const file = join(directory, name);
    const at = where(file);
    const stem = basename(name, '.mjs');
    if (stem.startsWith('_')) {
      if (!['_level', '_media'].includes(stem)) continue;
      let loaded;
      try {
        loaded = await importFile(file);
      } catch (error) {
        levelReport.fail(at, `lecture impossible (${error.message})`);
        continue;
      }
      if (stem === '_level') {
        if (!isObject(loaded.default)) levelReport.fail(at, 'export par défaut : { themes, notions, entrainement, certification } attendu');
        else {
          checkLevelShape(loaded.default, at, levelId, levelReport);
          levelSource = { ...loaded.default, where: at };
        }
      } else if (!Array.isArray(loaded.default)) levelReport.fail(at, 'export par défaut : une liste d’ajouts attendue');
      else additions = loaded.default.map((entry, index) => ({ entry, at: `${at} › [${index}]` }));
      continue;
    }
    const model = CERTIFICATION_FILE.exec(stem);
    if (!TYPE_IDS.includes(stem) && !model) {
      report.fail(at, `fichier inconnu : <type>.mjs (${TYPE_IDS.join(', ')}) ou certification-<n>.mjs`);
      continue;
    }
    const moduleId = model ? `${levelId}-c-modell-${model[1]}` : `${levelId}-x-${stem}`;
    if (only && !only.has(stem) && !only.has(moduleId)) continue;
    let loaded;
    try {
      loaded = (await importFile(file)).default;
    } catch (error) {
      report.fail(at, `lecture impossible (${error.message})`);
      continue;
    }
    if (!isObject(loaded)) {
      report.fail(at, model ? 'export par défaut : { model, title, passPercent, sections, media } attendu'
        : 'export par défaut : { type, title, objective, series, media } attendu');
      continue;
    }
    if (model) {
      for (const key of unknownKeys(loaded, MODEL_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...MODEL_KEYS].join(', ')})`);
      if (loaded.model !== Number(model[1])) report.fail(at, `model ${loaded.model} : le fichier doit s’appeler certification-${loaded.model}.mjs`);
      checkMediaShape(loaded.media, at, report);
      if (!Array.isArray(loaded.sections)) report.fail(at, 'sections : liste des épreuves attendue');
      for (const section of Array.isArray(loaded.sections) ? loaded.sections : []) {
        const sectionAt = `${at} › ${section?.section}`;
        for (const key of unknownKeys(section, SECTION_KEYS)) report.fail(sectionAt, `clé « ${key} » inconnue (${[...SECTION_KEYS].join(', ')})`);
        if (!Array.isArray(section?.parts)) report.fail(sectionAt, 'parts : liste des parties attendue');
        for (const part of Array.isArray(section?.parts) ? section.parts : []) {
          if (!isObject(part)) report.fail(sectionAt, 'partie : objet attendu');
          else checkActivityShape(part, `${sectionAt} › Teil ${part.teil}`, PART_KEYS, report);
        }
      }
      models.set(Number(model[1]), { source: clone(loaded), moduleId, where: at, stem });
    } else {
      for (const key of unknownKeys(loaded, TYPE_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...TYPE_KEYS].join(', ')})`);
      if (loaded.type !== stem) report.fail(at, `type « ${loaded.type} » : le fichier doit s’appeler ${loaded.type}.mjs`);
      checkMediaShape(loaded.media, at, report);
      if (!Array.isArray(loaded.series)) report.fail(at, 'series : liste des séries attendue');
      for (const series of Array.isArray(loaded.series) ? loaded.series : []) {
        if (!isObject(series) || !series.id) report.fail(at, 'série sans identifiant');
        else checkActivityShape(series, `${at} › ${series.id}`, SERIES_KEYS, report);
      }
      types.set(stem, { source: clone(loaded), moduleId, where: at, stem });
    }
  }
  for (const name of only ?? []) {
    const known = [...types.values(), ...models.values()].some((item) => item.stem === name || item.moduleId === name);
    if (!known && !files.some((file) => basename(file, '.mjs') === name)) report.fail(where(directory), `--only : « ${name} » introuvable (${name}.mjs)`);
  }
  return { types, models, levelSource, additions };
}

/**
 * Ajouts de _media.mjs (lot M1) : média ajouté à un module, support ajouté à une série ou à une partie, ou série complète
 * insérée après (ou avant) une série de référence d'un module d'entraînement. Un ajout visant un module non construit
 * (aperçu partiel) est ignoré.
 */
function mergeAdditions(additions, sourcesById, partial, report) {
  for (const { entry, at } of additions) {
    if (!isObject(entry)) {
      report.fail(at, '{ module, media, placement } ou { module, after, activity } attendu');
      continue;
    }
    for (const key of unknownKeys(entry, ADDITION_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...ADDITION_KEYS].join(', ')})`);
    const target = sourcesById.get(entry.module);
    if (!target) {
      if (!partial) report.fail(at, `module « ${entry.module} » inconnu du niveau (<niveau>-x-<type> ou <niveau>-c-modell-<n>)`);
      continue;
    }
    const added = [].concat(entry.media ?? []);
    checkMediaShape(added, at, report);
    for (const media of added) {
      if ((target.source.media ?? []).some((item) => item.key === media?.key)) report.fail(at, `média « ${media?.key} » déjà présent dans ${entry.module}`);
      else (target.source.media ??= []).push(clone(media));
    }
    if (entry.activity !== undefined) {
      if (!target.series) {
        report.fail(at, 'une série complète ne s’ajoute qu’à un module d’entraînement');
        continue;
      }
      const series = clone(entry.activity);
      checkActivityShape(series, `${at} › ${series?.id}`, SERIES_KEYS, report);
      const anchor = entry.after ?? entry.before;
      const position = anchor === undefined ? -1 : target.series.findIndex((item) => item.id === anchor);
      if (target.series.some((item) => item.id === series?.id)) report.fail(at, `série « ${series?.id} » déjà présente`);
      else if (anchor !== undefined && position < 0) report.fail(at, `série de référence « ${anchor} » absente de ${entry.module}`);
      else if (position < 0) target.series.push(series);
      else target.series.splice(entry.after !== undefined ? position + 1 : position, 0, series);
    }
    if (entry.placement !== undefined) {
      const { activity: activityId, ...placement } = entry.placement ?? {};
      const activity = target.activities().find((item) => item.id === activityId);
      const media = placement.media ?? (added.length === 1 ? added[0].key : undefined);
      for (const key of unknownKeys(placement, PLACEMENT_KEYS)) report.fail(`${at} › placement`, `clé « ${key} » inconnue`);
      if (!activity) report.fail(`${at} › placement`, `série ou partie « ${activityId} » absente de ${entry.module}`);
      else if (!media) report.fail(`${at} › placement`, 'média à placer non précisé (placement.media)');
      else (activity.placements ??= []).push({ ...placement, media });
    }
  }
}

// --- Normalisation -----------------------------------------------------------------------------------------------------

/** Supports : son d'un exercice d'écoute transcrit après la réponse (comme les cours B). */
function placementDefaults(activity, mediaByKey) {
  const listening = activity.kind === 'exercise' && (activity.competences ?? []).includes('ecoute');
  return (activity.placements ?? []).map((placement) => {
    const audio = (placement.usage ?? (mediaByKey.get(placement.media)?.kind === 'audio' ? 'audio' : 'illustration')) === 'audio';
    if (placement.transcriptVisibility !== undefined || !audio || !listening) return { ...placement };
    return { ...placement, transcriptVisibility: 'after_answer' };
  });
}

/** Médias d'un auteur : crédit des voix pour un son de synthèse (sauf crédit fourni). */
const withCredits = (media) => media.map((item) => (item.kind === 'audio' && Array.isArray(item.script) && !item.credit
  ? { ...item, ...voiceCreditOf(item.script) } : item));

/**
 * Compétences d'une activité : celles fournies, sinon celles du type ou de l'épreuve ; une mission les tire de ses parties
 * (écrite, orale) ; un exercice avec un son ou une dictée travaille aussi l'écoute, une répétition l'expression orale.
 */
function competencesOf(activity, defaults, mediaByKey) {
  if (Array.isArray(activity.competences)) return activity.competences;
  if (activity.kind === 'mission') {
    return [...(activity.mission?.written ? ['expression-ecrite'] : []), ...(activity.mission?.oral ? ['expression-orale'] : [])];
  }
  const found = new Set(defaults);
  const questions = activity.questions ?? [];
  const audio = (activity.placements ?? []).some((placement) => (placement.usage ?? mediaByKey.get(placement.media)?.kind) === 'audio')
    || questions.some((question) => ['dictation', 'speak'].includes(question.type));
  if (audio) found.add('ecoute');
  if (questions.some((question) => question.type === 'speak')) found.add('expression-orale');
  return COMPETENCES.filter((competence) => found.has(competence));
}

/** Attribution d'un texte adapté d'une source libre (registre), ajoutée à la fin de la description. */
function attribution(path, registry, at, report, partial) {
  const entry = registry.get(path);
  if (!entry) {
    (partial ? report.warn : report.fail)(at, `${path} absent des registres (content/exercices/libre/registre.json, lot M1)`);
    return null;
  }
  if (!TEXT_LICENSES.has(entry.license)) report.fail(at, `${path} : licence « ${entry.license} » non admise pour un texte (CC BY-SA réservé aux médias)`);
  return `Texte adapté de « ${entry.title ?? path.split('/').pop()} » (${[entry.source, entry.author].filter(Boolean).join(', ')}), `
    + `licence ${entry.license}${entry.url ? ` : ${entry.url}` : ''}.`;
}

/** Activité source (série ou partie) → activité du format 6 : leçon, compétences, métadonnées practice, attribution. */
function shapeActivity(source, { id, title, defaults, practice, registry, at, report, partial, mediaByKey }) {
  const kind = source.kind ?? (source.mission ? 'mission' : 'exercise');
  const credits = (source.credits ?? []).map((path) => ({ path, line: attribution(path, registry, at, report, partial) }));
  const description = [text(source.lesson?.description), ...credits.map((credit) => credit.line).filter(Boolean)].filter(Boolean).join('\n\n');
  const activity = {
    id, kind, title, estimatedMinutes: source.estimatedMinutes,
    lesson: { title: source.lesson?.title ?? title, description },
    questions: source.questions ?? [], placements: source.placements ?? [],
    ...(kind === 'mission' ? { mission: source.mission } : {}),
  };
  activity.competences = competencesOf({ ...activity, competences: source.competences }, defaults, mediaByKey);
  activity.placements = placementDefaults(activity, mediaByKey);
  return { ...activity, practice, ...(credits.length ? { credits: credits.map((credit) => credit.path) } : {}) };
}

/** Étiquettes d'une série : 1 à 6 (0 à 6 pour une partie de certification), toutes dans les listes fermées du niveau. */
function checkTags(tags, at, closed, report, { min }) {
  if (tags === undefined && min === 0) return [];
  if (!Array.isArray(tags) || tags.length < min || tags.length > 6 || new Set(tags).size !== (tags?.length ?? 0)) {
    report.fail(at, `tags : ${min} à 6 étiquettes sans doublon (thema:<slug>, gram:<slug>, laut:<slug>)`);
    return Array.isArray(tags) ? tags : [];
  }
  for (const tag of tags) {
    const [prefix, slug] = String(tag).split(':');
    const list = closed?.[prefix];
    if (!list) report.fail(at, `étiquette « ${tag} » : thema:, gram: ou laut: attendu`);
    else if (closed.checked && !Object.hasOwn(list, slug)) {
      report.fail(at, `étiquette « ${tag} » hors de la liste fermée (${prefix === 'laut' ? 'LAUTE de content/exercices/lib.mjs' : `_level.mjs, ${prefix === 'thema' ? 'themes' : 'notions'}`})`);
    }
  }
  return tags;
}

/** Module d'un type d'entraînement : séries normalisées, sons des questions, médias inutilisés, métadonnées. */
function buildTypeModule(item, context) {
  const { levelId, profile, report, registry, closed, partial } = context;
  const type = item.stem;
  const source = item.source;
  const meta = TYPES[type];
  const media = withCredits(source.media ?? []);
  const mediaByKey = new Map(media.map((entry) => [entry.key, entry]));
  const pattern = new RegExp(`^${levelId}-x-${type}-\\d{2}$`);
  const seen = new Set();
  const activities = (source.series ?? []).filter(isObject).map((series) => {
    const at = `${item.where} › ${series.id}`;
    if (!pattern.test(series.id ?? '')) report.fail(at, `identifiant ${levelId}-x-${type}-NN attendu (deux chiffres, ex. ${levelId}-x-${type}-01)`);
    if (seen.has(series.id)) report.fail(at, 'série en double');
    seen.add(series.id);
    if (!text(series.title)) report.fail(at, 'title : titre de la série attendu');
    if (!Number.isInteger(series.estimatedMinutes)) report.fail(at, 'estimatedMinutes : durée en minutes attendue');
    if (!isInteger(series.difficulty, 1, 3)) report.fail(at, 'difficulty : 1 (découverte), 2 (consolidation) ou 3 (défi)');
    const tags = checkTags(series.tags, at, closed, report, { min: 1 });
    const production = type === 'ecrit' || type === 'oral';
    const kind = series.kind ?? (series.mission ? 'mission' : 'exercise');
    if (production && kind !== 'mission') report.fail(at, `une production (${type}) est une mission : kind 'mission', mission { … } et grille`);
    if (!production && kind === 'mission') report.fail(at, `une série ${type} est corrigée automatiquement : questions, pas de mission`);
    return shapeActivity(series, { id: series.id, title: text(series.title), defaults: meta.competences,
      practice: { tags, difficulty: series.difficulty }, registry, at, report, partial, mediaByKey });
  });
  return finishModule({
    id: item.moduleId, title: text(source.title) || meta.title,
    objective: text(source.objective), sources: source.sources ?? ['Exercices originaux LinguaKarl.'],
    audioProfile: source.audioProfile ?? profile.bank.audioProfile, layer: item.where, practice: { skill: meta.skill },
  }, activities, media, context);
}

/** Module d'un modèle de certification : épreuves dans l'ordre, parties numérotées, points et seuils. */
function buildModelModule(item, context) {
  const { levelId, profile, report, registry, closed, partial, levelSource } = context;
  const source = item.source;
  const model = source.model;
  const media = withCredits(source.media ?? []);
  const mediaByKey = new Map(media.map((entry) => [entry.key, entry]));
  const passPercent = source.passPercent ?? levelSource?.certification?.passPercent ?? 60;
  const sections = Array.isArray(source.sections) ? source.sections : [];
  const names = sections.map((section) => section?.section);
  for (const name of names) if (!SECTION_ORDER.includes(name)) report.fail(item.where, `épreuve « ${name} » inconnue (${SECTION_ORDER.join(', ')})`);
  if (new Set(names).size !== names.length) report.fail(item.where, 'épreuve en double');
  const missing = SECTION_ORDER.filter((name) => !names.includes(name));
  // Un modèle en cours d'écriture (aperçu partiel) peut n'avoir que quelques épreuves : avertissement seulement.
  if (missing.length) (partial ? report.warn : report.fail)(item.where, `épreuve(s) manquante(s) : ${missing.join(', ')} (les quatre épreuves sont attendues)`);
  const activities = [];
  const summary = [];
  for (const name of SECTION_ORDER) {
    const section = sections.find((entry) => entry?.section === name);
    if (!section) continue;
    const at = `${item.where} › ${name}`;
    const parts = (section.parts ?? []).filter(isObject).slice().sort((left, right) => (left.teil ?? 0) - (right.teil ?? 0));
    parts.forEach((part, index) => {
      if (part.teil !== index + 1) report.fail(`${at} › Teil ${part.teil}`, `parties numérotées 1, 2, 3… sans trou (Teil ${index + 1} attendu)`);
    });
    let points = 0;
    for (const part of parts) {
      const partAt = `${at} › Teil ${part.teil}`;
      const id = `${levelId}-c${model}-${name}-${part.teil}`;
      const kind = part.kind ?? (part.mission ? 'mission' : 'exercise');
      if (!text(part.title)) report.fail(partAt, 'title : titre de la partie attendu');
      if (!Number.isInteger(part.estimatedMinutes)) report.fail(partAt, 'estimatedMinutes : durée en minutes attendue');
      const questions = Array.isArray(part.questions) ? part.questions.length : 0;
      let maxPoints = part.maxPoints;
      if (kind === 'exercise') {
        if (maxPoints === undefined) maxPoints = questions;
        else if (maxPoints !== questions) report.fail(partAt, `maxPoints ${maxPoints} : une partie fermée compte un point par item (${questions})`);
      } else if (!isInteger(maxPoints, 1, 100)) report.fail(partAt, 'maxPoints : points de la production (1 à 100), la grille de 20 points y est ramenée');
      points += Number.isInteger(maxPoints) ? maxPoints : 0;
      if (part.difficulty !== undefined && !isInteger(part.difficulty, 1, 3)) report.fail(partAt, 'difficulty : 1, 2 ou 3');
      const tags = checkTags(part.tags, partAt, closed, report, { min: 0 });
      const title = /^Teil\s/.test(text(part.title)) ? text(part.title) : `Teil ${part.teil} · ${text(part.title)}`;
      activities.push(shapeActivity(part, { id, title, defaults: SECTIONS[name].competences,
        practice: { tags, difficulty: part.difficulty ?? 2, section: name, teil: part.teil, maxPoints },
        registry, at: partAt, report, partial, mediaByKey }));
    }
    summary.push({ section: name, label: text(section.label) || SECTIONS[name].label, minutes: section.minutes, maxPoints: points,
      passPercent: section.passPercent ?? passPercent, strategies: text(section.strategies) });
  }
  const title = text(source.title);
  return finishModule({
    id: item.moduleId, title: title ? `Modell ${model} · ${title}` : `Modell ${model}`,
    objective: text(source.objective) || `Modèle ${model} : s’entraîner aux quatre épreuves (Lesen, Hören, Schreiben, Sprechen) au format `
      + `d’une certification de niveau ${levelId.toUpperCase()}, avec durées, barème et seuil indicatifs.`,
    sources: source.sources ?? ['Épreuves originales LinguaKarl, au format public des certifications (aucun sujet officiel repris).'],
    audioProfile: source.audioProfile ?? profile.bank.audioProfile, layer: item.where,
    practice: { skill: 'certification', model, passPercent, sections: summary },
  }, activities, media, context);
}

/**
 * Fin commune : activités normalisées (build-common), sons des questions (répétitions lues par Kerstin et Thorsten en
 * alternance, dictées par la voix de la question, sinon en rotation), supports, médias inutilisés.
 */
function finishModule(head, activities, media, { profile, report }) {
  const module = { ...head, prerequisites: [], vocabulary: [], media,
    activities: activities.map((activity) => normalizeActivity(activity, profile)) };
  questionMedia(module, { ...profile, build: { ...profile.build, speakVoices: ['sprecherin', 'sprecher'],
    dictationVoices: profile.format >= 5 ? profile.build.dictationVoices : ['sprecherin', 'sprecher'] } });
  const byKey = new Map(module.media.map((item) => [item.key, item]));
  for (const activity of module.activities) activity.placements = activity.placements.map((placement) => normalizePlacement(placement, byKey));
  pruneMedia(module, new Set(media.map((item) => item.key)), new Map(), report);
  const { id, title, objective, prerequisites, audioProfile, sources, layer, practice, vocabulary, activities: shaped } = module;
  return { id, title, objective, prerequisites, audioProfile, sources, layer, practice, vocabulary, activities: shaped, media: module.media };
}

/**
 * Construit les deux banques d'un niveau. Renvoie { practice, certification } (null pour un genre absent de l'aperçu),
 * chacune { level, modules, numbers }.
 */
export async function buildLevel(levelId, { sourceDir = SOURCE_DIR, only = null, kinds = ['practice', 'certification'], essai = false, report }) {
  const profile = profileOf(levelId, { warn: (message) => report.warn(levelId, message) });
  const directory = join(sourceDir, levelId);
  const partial = Boolean(only);
  if (!existsSync(directory)) {
    report.fail(where(directory), 'dossier de sources introuvable');
    return {};
  }
  const levelReport = partial
    ? { fail: (at, message) => report.warn(at, `${message} (ignoré dans l’aperçu partiel)`), warn: report.warn } : report;
  const { types, models, levelSource, additions } = await loadSources(directory, levelId, only, report, levelReport);
  const levelWhere = levelSource?.where ?? `${where(directory)}/_level.mjs`;
  if (!levelSource && !partial) report.fail(levelWhere, 'fichier de niveau manquant (étiquettes, ordre des types, modèles, réglages)');
  const closed = levelSource
    ? { thema: levelSource.themes ?? {}, gram: levelSource.notions ?? {}, laut: LAUTE, checked: true }
    : { thema: {}, gram: {}, laut: LAUTE, checked: false };
  if (!levelSource) report.warn(levelWhere, 'étiquettes non contrôlées sans _level.mjs (aperçu partiel)');
  const registry = loadRegistry();

  // Sources par module (ajouts de _media.mjs compris) : séries d'un type, parties d'un modèle.
  const sourcesById = new Map();
  for (const item of types.values()) {
    item.source.series ??= [];
    sourcesById.set(item.moduleId, { source: item.source, series: item.source.series, activities: () => item.source.series });
  }
  for (const item of models.values()) {
    const parts = () => (item.source.sections ?? []).flatMap((section) => (section?.parts ?? [])
      .map((part) => Object.assign(part, { id: `${levelId}-c${item.source.model}-${section.section}-${part.teil}` })));
    sourcesById.set(item.moduleId, { source: item.source, series: null, activities: parts });
  }
  mergeAdditions(additions, sourcesById, partial, levelReport);
  for (const item of models.values()) for (const section of item.source.sections ?? []) for (const part of section?.parts ?? []) delete part.id;

  const context = { levelId, profile, report, registry, closed, partial, levelSource };
  const result = {};
  const settingsOf = (name) => ({
    expectedCompetences: COMPETENCES, successCriteria: '', passPercent: 60, ...clone(levelSource?.[name]?.settings ?? {}),
    reviewMinutes: 0, midtermMinutes: 0, finalMinutes: 0,
  });
  const head = (name, kind) => ({
    levelId, format: FORMAT, kind, layer: null, source: where(directory),
    ...(essai ? { essai: true } : {}), ...(partial ? { partial: true } : {}),
    bank: { title: text(levelSource?.[name]?.title), description: levelSource?.[name]?.description ?? '' },
    tags: { thema: clone(closed.thema), gram: clone(closed.gram), laut: clone(LAUTE) },
    settings: settingsOf(name), assessments: [], media: [],
  });

  if (kinds.includes('practice') && (!partial || types.size)) {
    const order = Array.isArray(levelSource?.entrainement?.order) ? levelSource.entrainement.order : null;
    if (order && !partial) {
      const absent = order.filter((type) => !types.has(type));
      const extra = [...types.keys()].filter((type) => !order.includes(type));
      if (absent.length) report.fail(`${levelWhere} › entrainement.order`, `fichier absent pour ${absent.map((type) => `${type}.mjs`).join(', ')}`);
      if (extra.length) report.fail(`${levelWhere} › entrainement.order`, `type absent de l’ordre : ${extra.join(', ')}`);
    }
    const ids = [...(order ?? []).filter((type) => types.has(type)), ...[...types.keys()].filter((type) => !order?.includes(type)).sort()];
    const rank = new Map((order ?? ids).map((type, index) => [`${levelId}-x-${type}`, index + 1]));
    const modules = ids.map((type) => buildTypeModule(types.get(type), context));
    result.practice = { level: { ...head('entrainement', 'practice'), ...(order ? { plannedOrder: order } : {}) }, modules,
      numbers: new Map(modules.map((module, index) => [module.id, rank.get(module.id) ?? index + 1])) };
  }
  if (kinds.includes('certification') && (!partial || models.size)) {
    const planned = Array.isArray(levelSource?.certification?.models) ? levelSource.certification.models : null;
    if (planned && !partial) {
      const absent = planned.filter((model) => !models.has(model));
      const extra = [...models.keys()].filter((model) => !planned.includes(model));
      if (absent.length) report.fail(`${levelWhere} › certification.models`, `fichier absent pour ${absent.map((model) => `certification-${model}.mjs`).join(', ')}`);
      if (extra.length) report.fail(`${levelWhere} › certification.models`, `modèle absent de la liste : ${extra.join(', ')}`);
    }
    const numbers = [...models.keys()].sort((left, right) => left - right);
    const modules = numbers.map((model) => buildModelModule(models.get(model), context));
    result.certification = { level: { ...head('certification', 'certification'), ...(planned ? { plannedModels: planned } : {}) }, modules,
      numbers: new Map(modules.map((module, index) => [module.id, numbers[index]])) };
  }
  return result;
}

// --- Examens de passage (EVO-017, plan vague 3 §8.9) ---------------------------------------------------------------------

export const EXAM_SOURCE_DIR = join(examensDir, 'source');
export const EXAM_ESSAI_SOURCE = join(EXAM_SOURCE_DIR, '_essai');
export const EXAM_ESSAI_OUT = join(examensDir, 'essai');
const VARIANT_FILE = /^variante-([1-9]\d?)$/;
const EXAM_LEVEL_KEYS = new Set(['levelId', 'examen', 'epreuves', 'variantes', 'dejaPris']);
const EXAMEN_KEYS = new Set(['title', 'description', 'passPercent', 'variants', 'settings']);
const EPREUVE_KEYS = new Set(['minutes', 'strategies', 'parts']);
const IMPOSED_KEYS = new Set(['teil', 'kind', 'title', 'task', 'items', 'formats', 'maxPoints', 'estimatedMinutes', 'consigne', 'words',
  'seconds', 'supports', 'grille', 'mission']);
const VARIANT_KEYS = new Set(['variante', 'title', 'description', 'sources', 'audioProfile', 'sections', 'media']);
const VARIANT_SECTION_KEYS = new Set(['section', 'label', 'minutes', 'strategies', 'passPercent', 'parts']);
const VARIANT_PART_KEYS = new Set(['teil', 'title', 'kind', 'estimatedMinutes', 'maxPoints', 'lesson', 'questions', 'placements', 'mission',
  'credits']);
const EXAM_MISSION_KEYS = new Set(['written', 'oral', 'criteria']);
/** Troisième choix d'un vrai ou faux étendu (rfn). */
const EXAM_THIRD = ['Steht nicht im Text', 'Wird nicht gesagt'];
/** Bornes du catalogue (VersionDocument) : titres, présentation, consigne d'une partie, conseils d'une épreuve, critère. */
export const EXAM_LIMITS = Object.freeze({ title: 120, description: 2000, instructions: 12000, strategies: 2000, criterion: 200 });
const GRID_OF = { schreiben: 'ecrit', sprechen: 'oral' };
const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Format d'une question fermée d'examen d'après ses choix : rf, rfn, c3, c4 (sinon « n choix »). */
export function examFormatOf(question) {
  const labels = (question.options ?? []).map((option) => text(option.label));
  if (labels[0] === 'Richtig' && labels[1] === 'Falsch') {
    if (labels.length === 2) return 'rf';
    if (labels.length === 3 && EXAM_THIRD.includes(labels[2])) return 'rfn';
  }
  return labels.length === 3 ? 'c3' : labels.length === 4 ? 'c4' : `${labels.length} choix`;
}
/** Format attendu de la question de rang index (formats appliqués dans l'ordre et répétés) ; « c3|c4 » admet les deux. */
export const examFormatAt = (formats, index) => formats[index % formats.length];
export const formatAccepts = (expected, found) => String(expected).split('|').includes(found);
/** Choix d'une question identiques à la liste partagée de sa partie (mêmes identifiants, mêmes libellés, même ordre). */
export const sameOptions = (options, shared) => (options ?? []).length === shared.length
  && shared.every((option, index) => options[index]?.id === option.id && text(options[index]?.label) === text(option.label));

/**
 * Grille de 20 points ramenée aux points de la partie : critères entiers d'au moins 1 point, répartis au plus fort reste
 * (ordre des critères en cas d'égalité) ; leur somme vaut maxPoints (Évaluations additionne les critères).
 */
export function scaleCriteria(criteria, maxPoints) {
  const total = criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);
  const raw = criteria.map((criterion) => (criterion.maxPoints * maxPoints) / total);
  const points = raw.map((value) => Math.max(1, Math.floor(value)));
  let rest = maxPoints - points.reduce((sum, value) => sum + value, 0);
  const order = raw.map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  for (let rank = 0; rest > 0; rank = (rank + 1) % order.length, rest -= 1) points[order[rank].index] += 1;
  return criteria.map((criterion, index) => ({ id: criterion.id, label: criterion.label, maxPoints: points[index] }));
}

/** Durée lisible d'un enregistrement : « 3 Minuten » ou « 90 Sekunden » (et en français). */
const duration = (seconds) => (seconds % 60 === 0 && seconds >= 120
  ? [`${seconds / 60} Minuten`, `${seconds / 60} minutes`] : [`${seconds} Sekunden`, `${seconds} secondes`]);

/** Ligne des bornes d'une production, ajoutée à la consigne servie (marquée selon le niveau). */
export function productionBounds(levelId, production) {
  if (production.maxSeconds) {
    const [de, fr] = duration(production.maxSeconds);
    return consigne(levelId, `Aufnahme: höchstens ${de}.`, `Enregistrement : ${fr} au plus.`);
  }
  return consigne(levelId, `Länge: mindestens ${production.minWords} Wörter, höchstens ${production.maxChars} Zeichen.`,
    `Longueur : au moins ${production.minWords} mots, ${production.maxChars} caractères au plus.`);
}

const isRange = (value, low, high) => Array.isArray(value) && value.length === 2 && value.every((entry) => isInteger(entry, low, high))
  && value[0] <= value[1];

/** Grille imposée d'une production : celle du niveau (ecrit, oral) ou une grille propre de 3 à 5 critères sur 20 points. */
function imposedGrid(grille, levelId, name, at, exam, report) {
  const expected = GRID_OF[name];
  let criteria;
  if (typeof grille === 'string') {
    if (grille !== expected) report.fail(at, `grille : « ${expected} » attendue pour ${name}`);
    criteria = (GRILLES[levelId] ?? GRILLES.b2)[expected] ?? [];
  } else if (Array.isArray(grille)) {
    criteria = grille;
  } else {
    report.fail(at, `grille : « ${expected} » (grille du niveau) ou liste de critères { id, label, maxPoints } attendue`);
    return [];
  }
  const ids = criteria.map((criterion) => criterion?.id);
  if (criteria.some((criterion) => !ID_PATTERN.test(String(criterion?.id ?? '')) || !text(criterion?.label)
    || !isInteger(criterion?.maxPoints, 1, 20)) || new Set(ids).size !== ids.length) {
    report.fail(at, 'grille : critères { id (minuscules, tirets), label, maxPoints entier } sans doublon');
  }
  const [low, high] = exam.criteria;
  if (criteria.length < low || criteria.length > high) report.fail(at, `grille : ${low} à ${high} critères (${criteria.length})`);
  const total = criteria.reduce((sum, criterion) => sum + (criterion?.maxPoints ?? 0), 0);
  if (total !== exam.criteriaPoints) report.fail(at, `grille : ${exam.criteriaPoints} points au total (${total})`);
  return criteria.map(({ id, label, maxPoints }) => ({ id, label: text(label), maxPoints }));
}

/**
 * Structure imposée d'un niveau (_level.mjs), contrôlée contre le profil d'examen (level-profiles.mjs, bank.exam) : épreuves
 * dans l'ordre, parties numérotées, items, formats, points, minutes, consignes, grilles et bornes des productions. Les écarts
 * au profil sont des erreurs, des avertissements pour les examens d'essai (structure réduite).
 */
function examStructure(levelSource, levelId, profile, { report, essai, at }) {
  const exam = profile.bank?.exam;
  if (!exam) {
    report.fail(at, `aucun profil d’examen pour ${levelId} (level-profiles.mjs, bank.exam)`);
    return null;
  }
  // Essai : structure réduite, écarts au profil résumés en un avertissement.
  const deviations = [];
  const profileReport = essai ? { fail: (where, message) => deviations.push(`${where.split(' › ').pop()} : ${message}`) } : report;
  for (const key of unknownKeys(levelSource, EXAM_LEVEL_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...EXAM_LEVEL_KEYS].join(', ')})`);
  if (levelSource.levelId !== levelId) report.fail(at, `levelId : « ${levelId} » attendu`);
  const examen = isObject(levelSource.examen) ? levelSource.examen : {};
  const examAt = `${at} › examen`;
  for (const key of unknownKeys(examen, EXAMEN_KEYS)) report.fail(examAt, `clé « ${key} » inconnue (${[...EXAMEN_KEYS].join(', ')})`);
  for (const key of unknownKeys(examen.settings, SETTINGS_KEYS)) report.fail(`${examAt}.settings`, `clé « ${key} » inconnue`);
  if (!text(examen.title) || text(examen.title).length > EXAM_LIMITS.title) report.fail(examAt, `title : titre de ${EXAM_LIMITS.title} caractères au plus`);
  if (!text(examen.description).includes(MENTION_EXAMEN)) report.fail(examAt, 'description : la mention MENTION_EXAMEN est exigée');
  const passPercent = examen.passPercent ?? 60;
  if (!isInteger(passPercent, ...exam.passPercent)) report.fail(examAt, `passPercent : seuil de ${exam.passPercent.join(' à ')} %`);
  const planned = Array.isArray(examen.variants) ? examen.variants : [];
  if (!planned.length || planned.some((number) => !isInteger(number, 1, 26)) || new Set(planned).size !== planned.length) {
    report.fail(examAt, 'variants : numéros des variantes prévues, distincts, de 1 à 26 (Sujet A à Z) : [1, 2, 3]');
  } else if (planned.length < exam.variants) {
    report.fail(examAt, `variants : ${exam.variants} variantes au moins (formes parallèles ; le catalogue en exige 3 pour publier)`);
  }
  const sections = [];
  const parts = [];
  for (const name of SECTION_ORDER) {
    const sectionAt = `${at} › epreuves.${name}`;
    const epreuve = levelSource.epreuves?.[name];
    if (!isObject(epreuve)) {
      report.fail(sectionAt, 'épreuve manquante (lesen, hoeren, schreiben et sprechen sont imposées)');
      continue;
    }
    for (const key of unknownKeys(epreuve, EPREUVE_KEYS)) report.fail(sectionAt, `clé « ${key} » inconnue (${[...EPREUVE_KEYS].join(', ')})`);
    const { mode, competence } = EXAM_SECTIONS[name];
    if (!isInteger(epreuve.minutes, ...exam.sectionMinutes)) report.fail(sectionAt, `minutes : ${exam.sectionMinutes.join(' à ')} minutes`);
    const strategies = text(epreuve.strategies);
    if (!strategies || strategies.length > EXAM_LIMITS.strategies) report.fail(sectionAt, `strategies : conseils de ${EXAM_LIMITS.strategies} caractères au plus`);
    const list = (Array.isArray(epreuve.parts) ? epreuve.parts : []).filter(isObject).slice().sort((left, right) => (left.teil ?? 0) - (right.teil ?? 0));
    if (!list.length) report.fail(sectionAt, 'parts : parties imposées attendues');
    let minutes = 0;
    let points = 0;
    let items = 0;
    list.forEach((part, index) => {
      const partAt = `${sectionAt} › Teil ${part.teil}`;
      if (part.teil !== index + 1) report.fail(partAt, `parties numérotées 1, 2, 3… sans trou (Teil ${index + 1} attendu)`);
      for (const key of unknownKeys(part, IMPOSED_KEYS)) report.fail(partAt, `clé « ${key} » inconnue (fermee() ou production() de content/examens/lib.mjs)`);
      const closed = mode === 'closed';
      if (part.kind !== (closed ? 'exercise' : 'mission')) report.fail(partAt, closed ? `${name} : parties fermées (fermee())` : `${name} : productions (production())`);
      if (!text(part.title) || text(part.title).length > 100) report.fail(partAt, 'title : titre de 100 caractères au plus');
      if (!text(part.task)) report.fail(partAt, 'task : description de la tâche pour le rédacteur attendue');
      if (!text(part.consigne)) report.fail(partAt, 'consigne : consigne servie en tête de la partie attendue');
      if (!isInteger(part.estimatedMinutes, ...exam.partMinutes)) report.fail(partAt, `estimatedMinutes : ${exam.partMinutes.join(' à ')} minutes`);
      const supports = { audio: part.supports?.audio ?? 0, images: part.supports?.images ?? 0 };
      if (!isInteger(supports.audio, 0, 20) || !isInteger(supports.images, 0, 20)) report.fail(partAt, 'supports : { audio, images } entiers de 0 à 20');
      if (name === 'hoeren' && !(supports.audio >= 1)) report.fail(partAt, 'supports.audio : une partie d’écoute a au moins un son');
      if (part.words !== undefined && !isRange(part.words, 10, 2000)) report.fail(partAt, 'words : [minimum, maximum] de mots');
      if (part.seconds !== undefined && !isRange(part.seconds, 5, 600)) report.fail(partAt, 'seconds : [minimum, maximum] de secondes');
      const shaped = {
        section: name, teil: part.teil, kind: part.kind, mode, competence, title: text(part.title), task: text(part.task),
        consigne: text(part.consigne), estimatedMinutes: part.estimatedMinutes, maxPoints: part.maxPoints, supports,
        ...(part.words ? { words: part.words } : {}), ...(part.seconds ? { seconds: part.seconds } : {}),
      };
      if (closed) {
        if (!isInteger(part.items, ...exam.partQuestions)) report.fail(partAt, `items : ${exam.partQuestions.join(' à ')} questions`);
        if (part.maxPoints !== part.items) report.fail(partAt, 'maxPoints : un point par question');
        const formats = Array.isArray(part.formats) ? part.formats : [];
        if (!formats.length || formats.some((format) => !String(format).split('|').every((entry) => FORMATS.includes(entry)))) {
          report.fail(partAt, `formats : liste de ${FORMATS.join(', ')} (ou « c3|c4 »)`);
        }
        if (part.grille !== undefined || part.mission !== undefined) report.fail(partAt, 'grille et mission concernent les productions');
        Object.assign(shaped, { items: part.items, formats });
        items += Number.isInteger(part.items) ? part.items : 0;
      } else {
        if (!isInteger(part.maxPoints, 1, 200)) report.fail(partAt, 'maxPoints : points de la production (1 à 200)');
        if (part.items !== undefined || part.formats !== undefined) report.fail(partAt, 'items et formats concernent les parties fermées');
        const criteria = imposedGrid(part.grille, levelId, name, partAt, exam, report);
        if (Number.isInteger(part.maxPoints) && part.maxPoints < criteria.length) {
          report.fail(partAt, `maxPoints ${part.maxPoints} : au moins un point par critère (${criteria.length} critères) ; donnez une grille propre plus courte`);
        }
        const written = part.mission?.written;
        const oral = part.mission?.oral;
        let production = null;
        if (mode === 'written') {
          if (oral || !isInteger(written?.minWords, 1, 400) || !isInteger(written?.maxChars, 100, 8000) || written.minWords * 5 > written.maxChars) {
            report.fail(partAt, 'written : { minWords (1 à 400), maxChars (100 à 8 000, au moins 5 caractères par mot) } attendu, sans oral');
          } else production = { minWords: written.minWords, maxChars: written.maxChars };
        } else if (written || !isInteger(oral?.maxSeconds, 30, 600)) {
          report.fail(partAt, 'oral : { maxSeconds (30 à 600) } attendu, sans written');
        } else production = { maxSeconds: oral.maxSeconds };
        Object.assign(shaped, { grille: typeof part.grille === 'string' ? part.grille : 'propre', criteria, production });
      }
      minutes += Number.isInteger(part.estimatedMinutes) ? part.estimatedMinutes : 0;
      points += Number.isInteger(part.maxPoints) ? part.maxPoints : 0;
      parts.push(shaped);
    });
    if (minutes !== epreuve.minutes) report.fail(sectionAt, `durées des parties (${minutes} min) différentes de la durée de l’épreuve (${epreuve.minutes} min)`);
    const expected = exam.sections[name];
    if (list.length !== expected.parts) profileReport.fail(sectionAt, `${expected.parts} parties attendues par le profil (${list.length})`);
    if (epreuve.minutes !== expected.minutes) profileReport.fail(sectionAt, `${expected.minutes} minutes attendues par le profil (${epreuve.minutes})`);
    if (points !== expected.points) profileReport.fail(sectionAt, `${expected.points} points attendus par le profil (${points})`);
    if (items !== expected.items) profileReport.fail(sectionAt, `${expected.items} questions attendues par le profil (${items})`);
    sections.push({ section: name, label: SECTIONS[name].label, minutes: epreuve.minutes, maxPoints: points, passPercent, strategies });
  }
  const questions = parts.reduce((sum, part) => sum + (part.items ?? 0), 0);
  const productions = parts.filter((part) => part.mode !== 'closed').length;
  if (questions !== exam.questions) profileReport.fail(at, `${exam.questions} questions par variante attendues par le profil (${questions})`);
  if (productions !== exam.productions) profileReport.fail(at, `${exam.productions} productions par variante attendues par le profil (${productions})`);
  if (parts.length > exam.maxParts) report.fail(at, `${exam.maxParts} parties au plus par variante (${parts.length})`);
  if (deviations.length) report.warn(at, `essai : structure réduite, ${deviations.length} écart(s) au profil d’examen (${deviations[0]}…)`);
  const minutes = sections.reduce((sum, section) => sum + section.minutes, 0);
  const writtenMinutes = sections.filter((section) => section.section !== 'sprechen').reduce((sum, section) => sum + section.minutes, 0);
  return { title: text(examen.title), description: text(examen.description), settings: examen.settings ?? {}, passPercent, planned,
    themes: levelSource.variantes ?? {}, minutes, writtenMinutes, sections, parts };
}

/** Sources d'un niveau d'examens : _level.mjs et variante-<n>.mjs (seulement celles de --only pour un aperçu). */
async function loadExamSources(directory, only, report) {
  const variants = new Map();
  let levelSource = null;
  for (const name of readdirSync(directory).filter((entry) => entry.endsWith('.mjs')).sort()) {
    const stem = basename(name, '.mjs');
    const file = join(directory, name);
    const at = where(file);
    const match = VARIANT_FILE.exec(stem);
    if (stem !== '_level' && !match) {
      report.fail(at, 'fichier inattendu : _level.mjs (lot C1) ou variante-<n>.mjs');
      continue;
    }
    if (match && only && !only.has(stem)) continue;
    let loaded;
    try {
      loaded = (await importFile(file)).default;
    } catch (error) {
      report.fail(at, `lecture impossible : ${error.message}`);
      continue;
    }
    if (!isObject(loaded)) {
      report.fail(at, 'export par défaut attendu (objet)');
      continue;
    }
    if (stem === '_level') {
      levelSource = loaded;
      continue;
    }
    const number = Number(match[1]);
    if (loaded.variante !== number) report.fail(at, `variante : ${number} attendu (numéro du nom de fichier)`);
    for (const key of unknownKeys(loaded, VARIANT_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...VARIANT_KEYS].join(', ')})`);
    variants.set(number, { number, stem, where: at, source: loaded });
  }
  for (const stem of only ?? []) {
    if (!variants.has(Number(VARIANT_FILE.exec(stem)?.[1] ?? 0))) report.fail(where(directory), `--only : ${stem}.mjs introuvable (variante-<n>)`);
  }
  return { levelSource, variants };
}

/**
 * Variante d'un niveau : épreuves et parties au format des évaluations (plan vague 3 §8.3 et §8.6), consigne imposée en tête
 * de chaque partie, questions à choix seulement (formats imposés), grilles ramenées aux points, supports masqués (jamais de
 * transcription servie), médias préfixés <niveau>-e<numéro>-.
 */
function buildVariant(item, structure, context) {
  const { levelId, profile, report, partial } = context;
  const { number, source } = item;
  const prefix = `${levelId}-e${number}-`;
  const media = withCredits((Array.isArray(source.media) ? source.media : []).filter(isObject)).map((entry) => (entry.kind === 'audio'
    && source.audioProfile && !entry.audioProfile ? { ...entry, audioProfile: source.audioProfile } : entry));
  checkMediaShape(media, item.where, report);
  const mediaByKey = new Map();
  for (const entry of media) {
    if (!String(entry.key ?? '').startsWith(prefix)) report.fail(`${item.where} › média ${entry.key}`, `clé préfixée ${prefix} attendue (cles('${levelId}', ${number}))`);
    if (mediaByKey.has(entry.key)) report.fail(`${item.where} › média ${entry.key}`, 'média en double');
    mediaByKey.set(entry.key, entry);
  }
  const sectionSources = Array.isArray(source.sections) ? source.sections.filter(isObject) : [];
  const names = sectionSources.map((section) => section.section);
  for (const name of names) if (!SECTION_ORDER.includes(name)) report.fail(item.where, `épreuve « ${name} » inconnue (${SECTION_ORDER.join(', ')})`);
  if (new Set(names).size !== names.length) report.fail(item.where, 'épreuve en double');
  const missing = SECTION_ORDER.filter((name) => !names.includes(name));
  if (missing.length) (partial ? report.warn : report.fail)(item.where, `épreuve(s) manquante(s) : ${missing.join(', ')}`);
  const parts = [];
  const sections = [];
  for (const imposed of structure.sections) {
    const name = imposed.section;
    const sectionSource = sectionSources.find((section) => section.section === name);
    if (!sectionSource) continue;
    const sectionAt = `${item.where} › ${name}`;
    for (const key of unknownKeys(sectionSource, VARIANT_SECTION_KEYS)) report.fail(sectionAt, `clé « ${key} » inconnue (epreuve('${name}', { parts }))`);
    for (const key of ['label', 'minutes', 'strategies', 'passPercent']) {
      const value = typeof sectionSource[key] === 'string' ? text(sectionSource[key]) : sectionSource[key];
      if (value !== undefined && value !== imposed[key]) report.fail(sectionAt, `${key} : imposé par _level.mjs (ne l’écrivez pas dans la variante)`);
    }
    const byTeil = new Map();
    for (const part of (Array.isArray(sectionSource.parts) ? sectionSource.parts : []).filter(isObject)) {
      if (byTeil.has(part.teil)) report.fail(`${sectionAt} › Teil ${part.teil}`, 'partie en double');
      byTeil.set(part.teil, part);
    }
    const expected = structure.parts.filter((part) => part.section === name);
    for (const teil of byTeil.keys()) {
      if (!expected.some((part) => part.teil === teil)) report.fail(`${sectionAt} › Teil ${teil}`, `partie hors de la structure imposée (Teil 1 à ${expected.length})`);
    }
    for (const shape of expected) {
      const partAt = `${sectionAt} › Teil ${shape.teil}`;
      const part = byTeil.get(shape.teil);
      if (!part) report.fail(partAt, 'partie manquante');
      else parts.push(buildExamPart(part, shape, { ...context, number, partAt, mediaByKey }));
    }
    sections.push({ ...imposed });
  }
  // Médias jamais placés : retirés (ni synthèse ni import inutiles), signalés.
  const used = new Set(parts.flatMap((part) => part.placements.map((placement) => placement.media)));
  const kept = media.filter((entry) => {
    if (used.has(entry.key)) return true;
    report.warn(`${item.where} › média ${entry.key}`, 'déclaré mais jamais placé : retiré');
    return false;
  });
  const title = text(source.title) || text(structure.themes?.[number]?.title) || variantLabel(number);
  if (title.length > EXAM_LIMITS.title) report.fail(item.where, `title : ${EXAM_LIMITS.title} caractères au plus`);
  const description = [text(source.description), structure.description].filter(Boolean).join('\n\n');
  if (description.length > EXAM_LIMITS.description) {
    report.fail(item.where, `présentation de ${description.length} caractères (${EXAM_LIMITS.description} au plus, mention comprise)`);
  }
  const variant = {
    number, key: variantKey(levelId, number), label: variantLabel(number), title, description,
    sources: source.sources ?? ['Épreuves originales LinguaKarl, rédigées pour l’examen de passage (formats publics imités, aucun sujet officiel repris).'],
    audioProfile: source.audioProfile ?? profile.bank.audioProfile, layer: item.where, sections, parts,
  };
  return { variant, media: kept };
}

/**
 * Partie d'une variante : forme des évaluations (id, section, teil, maxPoints, competence, mode, title, instructions…).
 * mock (examens blancs, --kind blanc) : { id, prefix, keys, instructionsChars } ; la partie porte alors sa compétence notée
 * (skill), son titre est préfixé par la compétence quand l'épreuve en regroupe plusieurs (« Sprachbausteine, Teil 1 · … ») et une
 * partie de format « liste » porte sa liste partagée (sharedOptions), reprise par chacune de ses questions.
 */
function buildExamPart(part, shape, { levelId, profile, report, registry, partial, number, partAt, mediaByKey, mock = null }) {
  const partKeys = mock?.keys ?? VARIANT_PART_KEYS;
  for (const key of unknownKeys(part, partKeys)) report.fail(partAt, `clé « ${key} » inconnue (${[...partKeys].join(', ')})`);
  for (const key of unknownKeys(part.lesson, LESSON_KEYS)) report.fail(partAt, `lesson : clé « ${key} » inconnue`);
  for (const key of ['kind', 'estimatedMinutes', 'maxPoints']) {
    if (part[key] !== undefined && part[key] !== shape[key]) report.fail(partAt, `${key} : imposé par _level.mjs (${shape[key]})`);
  }
  const closed = shape.mode === 'closed';
  const ownTitle = text(part.title) || shape.title;
  const teilLabel = mock?.prefix ? `${mock.prefix}, Teil ${shape.teil}` : `Teil ${shape.teil}`;
  const title = /^Teil\s/.test(ownTitle) || (mock?.prefix && ownTitle.startsWith(mock.prefix)) ? ownTitle : `${teilLabel} · ${ownTitle}`;
  if (title.length > EXAM_LIMITS.title) report.fail(partAt, `title : ${EXAM_LIMITS.title} caractères au plus, « Teil n · » compris`);
  const document = text(part.lesson?.description);
  if (!document) report.fail(partAt, 'lesson.description : document de la partie attendu (texte, situation, cartes…)');
  if (part.credits !== undefined && !(Array.isArray(part.credits) && part.credits.every(isLibre))) {
    report.fail(partAt, 'credits : chemins libre/… du registre (content/exercices/libre/registre.json) attendus');
  }
  const credits = (Array.isArray(part.credits) ? part.credits : []).map((path) => attribution(path, registry, partAt, report, partial)).filter(Boolean);
  const questions = [];
  let criteria = [];
  let prompt = '';
  // Liste partagée (examens blancs, format « liste ») : { id, label } de 4 à 15 choix, reprise par chaque question de ce format.
  const listed = closed && (shape.formats ?? []).some((format) => String(format).split('|').includes('liste'));
  let sharedOptions = null;
  if (listed) {
    const list = Array.isArray(part.sharedOptions) ? part.sharedOptions : [];
    const labels = list.map((option) => text(option?.label).toLowerCase());
    if (list.length !== shape.liste || list.some((option, index) => option?.id !== 'abcdefghijklmno'[index] || !labels[index])
      || new Set(labels).size !== labels.length) {
      report.fail(partAt, `sharedOptions : liste partagée de ${shape.liste} choix attendue (partagee() de content/blancs/lib.mjs)`);
    } else sharedOptions = list.map(({ id, label }) => ({ id, label: text(label) }));
  } else if (part.sharedOptions !== undefined) report.fail(partAt, 'sharedOptions : réservée aux parties de format « liste »');
  if (closed) {
    if (part.mission !== undefined) report.fail(partAt, 'mission : réservée aux productions');
    const list = Array.isArray(part.questions) ? part.questions.filter(isObject) : [];
    if (list.length !== shape.items) report.fail(partAt, `${shape.items} questions imposées (${list.length})`);
    const ids = new Set();
    list.forEach((source, index) => {
      const questionAt = `${partAt} › ${source.id ?? `question ${index + 1}`}`;
      for (const key of unknownKeys(source, QUESTION_KEYS)) report.fail(questionAt, `clé « ${key} » inconnue`);
      const question = normalizeQuestion(source, profile);
      if (!ID_PATTERN.test(String(question.id ?? '')) || ids.has(question.id)) report.fail(questionAt, 'identifiant unique dans la partie attendu (q1, q2…)');
      ids.add(question.id);
      if (question.type !== 'choice') {
        report.fail(questionAt, `type « ${question.type} » : un examen n’a que des questions à choix (choice(), richtigFalsch())`);
        return;
      }
      if (!text(question.prompt)) report.fail(questionAt, 'prompt : énoncé attendu');
      const options = question.options ?? [];
      if (options.filter((option) => option.correct === true).length !== 1) report.fail(questionAt, 'une seule bonne réponse attendue');
      if (options.some((option) => !text(option.label))) report.fail(questionAt, 'choix sans libellé');
      const expected = examFormatAt(shape.formats, index);
      const found = sharedOptions && sameOptions(options, sharedOptions) ? 'liste' : examFormatOf(question);
      if (!formatAccepts(expected, found)) report.fail(questionAt, `format ${found} : ${expected} imposé à la question ${index + 1} (formats ${shape.formats.join(', ')})`);
      if (!text(question.explanation)) report.warn(questionAt, 'explanation : justification attendue pour la relecture et la correction (jamais servie à l’élève)');
      questions.push({ id: question.id, type: 'choice', prompt: question.prompt, explanation: text(question.explanation) || null,
        options: options.map(({ id, label, correct }) => ({ id, label, correct: correct === true })) });
    });
  } else {
    if (part.questions?.length) report.fail(partAt, 'questions : une production n’a pas de questions');
    const mission = isObject(part.mission) ? part.mission : {};
    for (const key of unknownKeys(mission, EXAM_MISSION_KEYS)) {
      report.fail(partAt, `mission : clé « ${key} » inconnue (${[...EXAM_MISSION_KEYS].join(', ')})${key === 'checklist' ? ' ; aucune liste de vérification à l’examen' : ''}`);
    }
    const own = shape.mode === 'written' ? 'written' : 'oral';
    const other = own === 'written' ? 'oral' : 'written';
    if (mission[other]) report.fail(partAt, `mission.${other} : cette partie est une production ${own === 'written' ? 'écrite' : 'orale'}`);
    if (mission[own] !== undefined && (!isObject(mission[own]) || unknownKeys(mission[own], new Set(['prompt'])).length)) {
      report.fail(partAt, `mission.${own} : seule la consigne (prompt) s’écrit dans la variante, les bornes sont imposées`);
    }
    prompt = text(mission[own]?.prompt);
    let grid = shape.criteria;
    if (mission.criteria !== undefined) {
      const adapted = Array.isArray(mission.criteria) ? mission.criteria : [];
      const same = adapted.length === grid.length && adapted.every((criterion, index) => criterion?.id === grid[index].id
        && criterion?.maxPoints === grid[index].maxPoints && text(criterion?.label));
      if (!same) report.fail(partAt, `mission.criteria : grille imposée adaptée avec adapte() (critères ${grid.map((criterion) => criterion.id).join(', ')}, mêmes points)`);
      else grid = adapted.map(({ id, label, maxPoints }) => ({ id, label: text(label), maxPoints }));
    }
    for (const criterion of grid) {
      if (criterion.label.length > EXAM_LIMITS.criterion) report.fail(partAt, `critère ${criterion.id} : libellé de ${EXAM_LIMITS.criterion} caractères au plus`);
    }
    criteria = grid.length && shape.maxPoints >= grid.length ? scaleCriteria(grid, shape.maxPoints) : grid;
  }
  const questionIds = new Set(questions.map((question) => question.id));
  const placements = (Array.isArray(part.placements) ? part.placements : []).filter(isObject).map((placement) => {
    const placementAt = `${partAt} › support ${placement.media}`;
    for (const key of unknownKeys(placement, PLACEMENT_KEYS)) report.fail(placementAt, `clé « ${key} » inconnue`);
    const target = mediaByKey.get(placement.media);
    if (!target) report.fail(placementAt, 'média absent de la liste media de la variante');
    if (placement.transcriptVisibility !== undefined && placement.transcriptVisibility !== 'hidden') {
      report.fail(placementAt, 'transcriptVisibility : la transcription reste masquée dans un examen (hidden, valeur par défaut)');
    }
    if (placement.questionId !== undefined && !questionIds.has(placement.questionId)) report.fail(placementAt, `questionId « ${placement.questionId} » inconnu dans la partie`);
    const shaped = normalizePlacement(placement, mediaByKey);
    if (target && (shaped.usage === 'audio') !== (target.kind === 'audio')) report.fail(placementAt, `usage « ${shaped.usage} » incompatible avec un média ${target.kind}`);
    return { ...shaped, transcriptVisibility: 'hidden' };
  });
  const distinct = (kind) => new Set(placements.filter((placement) => mediaByKey.get(placement.media)?.kind === kind).map((placement) => placement.media)).size;
  const audio = distinct('audio');
  const images = distinct('image');
  if (audio !== shape.supports.audio) report.fail(partAt, `${shape.supports.audio} son(s) imposé(s) par la structure (${audio})`);
  if (images !== shape.supports.images) report.warn(partAt, `${shape.supports.images} image(s) prévue(s) par la structure (${images})`);
  if (shape.words && closed && document) {
    const count = document.split(/\s+/).filter(Boolean).length;
    if (count < shape.words[0] || count > shape.words[1]) report.warn(partAt, `document de ${count} mots (${shape.words.join(' à ')} conseillés)`);
  }
  const bounds = shape.production ? productionBounds(levelId, shape.production) : '';
  const instructions = [shape.consigne, document, prompt, bounds, ...credits].filter(Boolean).join('\n\n');
  const [advised] = mock?.instructionsChars ?? profile.bank.exam.instructionsChars;
  if (instructions.length > EXAM_LIMITS.instructions) report.fail(partAt, `consigne servie de ${instructions.length} caractères (${EXAM_LIMITS.instructions} au plus)`);
  else if (instructions.length > advised) report.warn(partAt, `consigne servie de ${instructions.length} caractères (${advised} conseillés au plus)`);
  return {
    id: mock?.id ?? `${levelId}-e${number}-${shape.section}-${shape.teil}`, section: shape.section, ...(mock ? { skill: shape.skill } : {}),
    teil: shape.teil, maxPoints: shape.maxPoints,
    competence: shape.competence, mode: shape.mode, title, estimatedMinutes: shape.estimatedMinutes, instructions, questions, criteria,
    placements, ...(sharedOptions ? { sharedOptions } : {}), ...(shape.production ? { production: shape.production } : {}),
    ...(Array.isArray(part.credits) && part.credits.length ? { credits: part.credits } : {}),
  };
}

/**
 * Construit les examens d'un niveau : structure imposée (_level.mjs), variantes (variante-<n>.mjs). Renvoie { level, variants }
 * (level.json au format 6, kind « exam », structure et médias de toutes les variantes ; un document par variante) ou null.
 */
export async function buildExamLevel(levelId, { sourceDir = EXAM_SOURCE_DIR, only = null, essai = false, report }) {
  const profile = profileOf(levelId, { warn: (message) => report.warn(levelId, message) });
  const directory = join(sourceDir, levelId);
  const partial = Boolean(only);
  if (!existsSync(directory)) {
    report.fail(where(directory), 'dossier de sources introuvable');
    return null;
  }
  const { levelSource, variants } = await loadExamSources(directory, only, report);
  const levelWhere = `${where(directory)}/_level.mjs`;
  if (!levelSource) {
    report.fail(levelWhere, 'fichier de niveau manquant (structure imposée, lot C1)');
    return null;
  }
  const structure = examStructure(levelSource, levelId, profile, { report, essai, at: levelWhere });
  if (!structure) return null;
  if (!partial) {
    const absent = structure.planned.filter((number) => !variants.has(number));
    const extra = [...variants.keys()].filter((number) => !structure.planned.includes(number));
    if (absent.length) report.fail(`${levelWhere} › examen.variants`, `fichier absent pour ${absent.map((number) => `variante-${number}.mjs`).join(', ')}`);
    if (extra.length) report.fail(`${levelWhere} › examen.variants`, `variante absente de la liste : ${extra.join(', ')}`);
  }
  const context = { levelId, profile, report, registry: loadRegistry(), partial };
  const built = [...variants.values()].sort((left, right) => left.number - right.number).map((item) => buildVariant(item, structure, context));
  const { title, description, settings, passPercent, planned, minutes, writtenMinutes, sections, parts } = structure;
  const level = {
    levelId, format: FORMAT, kind: 'exam', layer: null, source: where(directory),
    ...(essai ? { essai: true } : {}), ...(partial ? { partial: true } : {}),
    bank: { title, description },
    settings: { expectedCompetences: COMPETENCES, successCriteria: '', passPercent: 60, ...clone(settings),
      reviewMinutes: 0, midtermMinutes: 0, finalMinutes: 0 },
    exam: { passPercent, minutes, writtenMinutes, plannedVariants: planned, sections,
      parts: parts.map(({ task: _task, ...part }) => part) },
    assessments: [], media: built.flatMap((entry) => entry.media),
  };
  return { level, variants: built.map((entry) => entry.variant) };
}

/** Écrit un niveau d'examens dans <racine>/<niveau> : level.json et variante-<n>.json (anciens fichiers JSON retirés). */
export function writeExamLevel(rootDir, { level, variants }) {
  const directory = join(rootDir, level.levelId);
  const files = variants.map((variant) => ({ number: variant.number, key: variant.key, label: variant.label, title: variant.title,
    file: `variante-${variant.number}.json` }));
  mkdirSync(directory, { recursive: true });
  const keep = new Set(['level.json', ...files.map(({ file }) => file)]);
  for (const name of readdirSync(directory)) if (name.endsWith('.json') && !keep.has(name)) rmSync(join(directory, name));
  writeJson(join(directory, 'level.json'), { ...level, modules: [], variants: files });
  variants.forEach((variant, index) => writeJson(join(directory, files[index].file), variant));
  return files;
}

// --- Examens blancs (EVO-018, EVO-020, plan vague 4 §2.2 et §5.4, genre de version mock) ------------------------------------
// Sources content/blancs/source/<niveau> : _level.mjs (sujets prévus et leur format, structure imposée de chaque format,
// thèmes réservés, sujets déjà pris) et <famille>-<n>.mjs (un sujet, numéro n unique dans le niveau). Sortie
// content/de-blancs/<niveau> : level.json (genre mock, structures des formats, médias de tous les sujets) et subject-<n>.json
// (épreuves dans l'ordre du format, parties avec leur compétence notée, descripteur de format, corrigé compris).

export const MOCK_SOURCE_DIR = join(blancsDir, 'source');
export const MOCK_ESSAI_SOURCE = join(MOCK_SOURCE_DIR, '_essai');
export const MOCK_ESSAI_OUT = join(blancsDir, 'essai');
const SUBJECT_FILE = /^(goethe|telc|osd)-([1-9]\d?)$/;
const MOCK_LEVEL_KEYS = new Set(['levelId', 'banque', 'sujets', 'structures', 'dejaPris']);
const BANQUE_KEYS = new Set(['title', 'description', 'settings']);
const SUJET_KEYS = new Set(['numero', 'format', 'title', 'themes']);
const STRUCTURE_KEYS = new Set(['description', 'epreuves']);
const MOCK_EPREUVE_KEYS = new Set(['strategies', 'parts']);
const MOCK_IMPOSED_KEYS = new Set([...IMPOSED_KEYS, 'skill', 'liste']);
const SUBJECT_KEYS = new Set(['sujet', 'format', 'title', 'description', 'sources', 'audioProfile', 'sections', 'media']);
const MOCK_PART_KEYS = new Set([...VARIANT_PART_KEYS, 'skill', 'sharedOptions']);
/** Mention de non-affiliation exigée dans chaque présentation (décision Q6). */
const NON_AFFILIATION = 'n’est affilié à aucun organisme certificateur';
const ORAL_MODE = { group: 'en groupe simulé (partenaires enregistrés)', pair: 'en binôme simulé (partenaire enregistré)',
  solo: 'avec un examinateur simulé (questions enregistrées)' };

/** Présentation factuelle d'un format : épreuves et durées, oral, seuil retenu par LinguaKarl. */
function formatDescription(format, sections, own) {
  const epreuves = sections.map((section) => `${section.label} ${section.minutes} min`).join(' · ');
  const preparation = format.oral.preparationMinutes
    ? `, après ${format.oral.preparationMinutes} minutes de préparation (comprises dans la durée de Sprechen)` : ', sans préparation';
  const seuil = format.scoring.rule === 'sections'
    ? `${format.scoring.passPercent} % dans chaque épreuve`
    : format.scoring.blocks.map((block) => `${block.passPercent} % ${block.id === 'oral' ? 'à l’oral' : 'à l’écrit'}`).join(' et ');
  return [own, `Examen blanc complet, chronométré : ${epreuves}. Oral ${ORAL_MODE[format.oral.mode]}${preparation}. `
    + `Seuil retenu par LinguaKarl : ${seuil}. Corrigé détaillé après la remise.`].filter(Boolean).join('\n\n');
}

/**
 * Structure imposée d'un format dans un niveau (_level.mjs, structures.<format>) contrôlée contre son profil
 * (level-profiles.mjs, MOCK_FORMATS) : épreuves de l'ordre du format, compétences notées et leurs parties numérotées,
 * items, formats des questions, liste partagée, points, minutes (préparation de l'oral déduite), consignes, grilles, bornes.
 */
function formatStructure(source, formatId, levelId, { report, profileReport, at }) {
  const format = formatOf(formatId);
  const profile = MOCK_FORMATS[formatId];
  if (!isObject(source)) {
    report.fail(at, 'structure imposée du format manquante ({ description?, epreuves })');
    return null;
  }
  for (const key of unknownKeys(source, STRUCTURE_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...STRUCTURE_KEYS].join(', ')})`);
  const epreuves = isObject(source.epreuves) ? source.epreuves : {};
  for (const name of Object.keys(epreuves)) if (!format.order.includes(name)) report.fail(at, `épreuve « ${name} » absente du format (${format.order.join(', ')})`);
  const sections = [];
  const parts = [];
  for (const name of format.order) {
    const sectionAt = `${at} › epreuves.${name}`;
    const epreuve = epreuves[name];
    if (!isObject(epreuve)) {
      report.fail(sectionAt, `épreuve manquante (le format ${formatId} impose ${format.order.join(', ')})`);
      continue;
    }
    for (const key of unknownKeys(epreuve, MOCK_EPREUVE_KEYS)) report.fail(sectionAt, `clé « ${key} » inconnue (strategies, parts)`);
    const strategies = text(epreuve.strategies);
    if (!strategies || strategies.length > EXAM_LIMITS.strategies) report.fail(sectionAt, `strategies : conseils de ${EXAM_LIMITS.strategies} caractères au plus`);
    const sectionProfile = profile.sections[name];
    const list = (Array.isArray(epreuve.parts) ? epreuve.parts : []).filter(isObject);
    for (const part of list) {
      if (!sectionProfile.skills.includes(part.skill ?? name)) {
        report.fail(`${sectionAt} › ${part.skill ?? name} Teil ${part.teil}`, `compétence hors de l’épreuve (${sectionProfile.skills.join(', ')})`);
      }
    }
    let minutes = 0;
    let points = 0;
    for (const skill of sectionProfile.skills) {
      const skillProfile = profile.skills[skill];
      const closed = skillProfile.mode === 'closed';
      const own = list.filter((part) => (part.skill ?? name) === skill).sort((left, right) => (left.teil ?? 0) - (right.teil ?? 0));
      let items = 0;
      let skillPoints = 0;
      own.forEach((part, index) => {
        const partAt = `${sectionAt} › ${skill} Teil ${part.teil}`;
        if (part.teil !== index + 1) report.fail(partAt, `parties numérotées 1, 2, 3… sans trou dans la compétence (Teil ${index + 1} attendu)`);
        for (const key of unknownKeys(part, MOCK_IMPOSED_KEYS)) report.fail(partAt, `clé « ${key} » inconnue (fermee() ou production() de content/blancs/lib.mjs)`);
        if (part.kind !== (closed ? 'exercise' : 'mission')) report.fail(partAt, closed ? `${skill} : parties fermées (fermee())` : `${skill} : productions (production())`);
        if (!text(part.title) || text(part.title).length > 100) report.fail(partAt, 'title : titre de 100 caractères au plus');
        if (!text(part.task)) report.fail(partAt, 'task : description de la tâche pour le rédacteur attendue');
        if (!text(part.consigne)) report.fail(partAt, 'consigne : consigne servie en tête de la partie attendue');
        if (!isInteger(part.estimatedMinutes, ...MOCK.partMinutes)) report.fail(partAt, `estimatedMinutes : ${MOCK.partMinutes.join(' à ')} minutes`);
        const supports = { audio: part.supports?.audio ?? 0, images: part.supports?.images ?? 0 };
        if (!isInteger(supports.audio, 0, 20) || !isInteger(supports.images, 0, 20)) report.fail(partAt, 'supports : { audio, images } entiers de 0 à 20');
        if (skill === 'hoeren' && !(supports.audio >= 1)) report.fail(partAt, 'supports.audio : une partie d’écoute a au moins un son');
        if (part.words !== undefined && !isRange(part.words, 10, 2000)) report.fail(partAt, 'words : [minimum, maximum] de mots');
        if (part.seconds !== undefined && !isRange(part.seconds, 5, 600)) report.fail(partAt, 'seconds : [minimum, maximum] de secondes');
        const shaped = {
          section: name, skill, teil: part.teil, kind: part.kind, mode: skillProfile.mode, competence: skillProfile.competence,
          title: text(part.title), task: text(part.task), consigne: text(part.consigne), estimatedMinutes: part.estimatedMinutes,
          maxPoints: part.maxPoints, supports, ...(part.words ? { words: part.words } : {}), ...(part.seconds ? { seconds: part.seconds } : {}),
        };
        if (closed) {
          if (!isInteger(part.items, ...MOCK.partQuestions)) report.fail(partAt, `items : ${MOCK.partQuestions.join(' à ')} questions`);
          if (part.maxPoints !== part.items) report.fail(partAt, 'maxPoints : un point par question');
          const formats = Array.isArray(part.formats) ? part.formats : [];
          if (!formats.length || formats.some((entry) => !String(entry).split('|').every((value) => FORMATS_BLANC.includes(value)))) {
            report.fail(partAt, `formats : liste de ${FORMATS_BLANC.join(', ')} (ou « c3|c4 »)`);
          }
          const listed = formats.some((entry) => String(entry).split('|').includes('liste'));
          if (listed && !isInteger(part.liste, LISTE.min, LISTE.max)) report.fail(partAt, `liste : ${LISTE.min} à ${LISTE.max} choix partagés (format « liste »)`);
          if (!listed && part.liste !== undefined) report.fail(partAt, 'liste : réservée au format « liste »');
          if (part.grille !== undefined || part.mission !== undefined) report.fail(partAt, 'grille et mission concernent les productions');
          Object.assign(shaped, { items: part.items, formats, ...(listed ? { liste: part.liste } : {}) });
          items += Number.isInteger(part.items) ? part.items : 0;
        } else {
          if (!isInteger(part.maxPoints, 1, 200)) report.fail(partAt, 'maxPoints : points de la production (1 à 200)');
          if (part.items !== undefined || part.formats !== undefined || part.liste !== undefined) report.fail(partAt, 'items, formats et liste concernent les parties fermées');
          const criteria = imposedGrid(part.grille, levelId, skill, partAt, MOCK, report);
          if (Number.isInteger(part.maxPoints) && part.maxPoints < criteria.length) {
            report.fail(partAt, `maxPoints ${part.maxPoints} : au moins un point par critère (${criteria.length} critères) ; donnez une grille propre plus courte`);
          }
          const written = part.mission?.written;
          const oral = part.mission?.oral;
          let production = null;
          if (skillProfile.mode === 'written') {
            if (oral || !isInteger(written?.minWords, 1, 400) || !isInteger(written?.maxChars, 100, 8000) || written.minWords * 5 > written.maxChars) {
              report.fail(partAt, 'written : { minWords (1 à 400), maxChars (100 à 8 000, au moins 5 caractères par mot) } attendu, sans oral');
            } else production = { minWords: written.minWords, maxChars: written.maxChars };
          } else if (written || !isInteger(oral?.maxSeconds, 30, 600)) {
            report.fail(partAt, 'oral : { maxSeconds (30 à 600) } attendu, sans written');
          } else production = { maxSeconds: oral.maxSeconds };
          Object.assign(shaped, { grille: typeof part.grille === 'string' ? part.grille : 'propre', criteria, production });
        }
        minutes += Number.isInteger(part.estimatedMinutes) ? part.estimatedMinutes : 0;
        points += Number.isInteger(part.maxPoints) ? part.maxPoints : 0;
        skillPoints += Number.isInteger(part.maxPoints) ? part.maxPoints : 0;
        parts.push(shaped);
      });
      const skillAt = `${sectionAt} › ${skill}`;
      if (own.length !== skillProfile.parts) profileReport.fail(skillAt, `${skillProfile.parts} partie(s) imposée(s) par le format (${own.length})`);
      if (closed && items !== skillProfile.items) profileReport.fail(skillAt, `${skillProfile.items} questions attendues par le profil du format (${items})`);
      if (!closed && skillPoints !== skillProfile.points) profileReport.fail(skillAt, `${skillProfile.points} points attendus par le profil du format (${skillPoints})`);
    }
    const preparation = name === 'sprechen' ? profile.preparationMinutes : 0;
    if (minutes !== sectionProfile.minutes - preparation) {
      report.fail(sectionAt, `durées des parties (${minutes} min) : ${sectionProfile.minutes - preparation} min attendues (épreuve de ${sectionProfile.minutes} min`
        + `${preparation ? `, dont ${preparation} de préparation` : ''})`);
    }
    sections.push({ section: name, label: sectionProfile.label, minutes: sectionProfile.minutes, maxPoints: points,
      passPercent: SEUIL_LINGUACAP, strategies });
  }
  if (parts.length > MOCK.maxParts) report.fail(at, `${MOCK.maxParts} parties au plus par sujet (${parts.length})`);
  const descriptor = descripteur(format);
  if (Buffer.byteLength(JSON.stringify(descriptor)) > MOCK.descriptorBytes) report.fail(at, `descripteur de format de plus de ${MOCK.descriptorBytes} octets`);
  return { format: formatId, descriptor, description: formatDescription(format, sections, text(source.description)),
    minutes: profile.minutes, writtenMinutes: profile.writtenMinutes, preparationMinutes: profile.preparationMinutes, sections, parts };
}

/** Réglages d'un niveau d'examens blancs (_level.mjs) : banque, sujets prévus et leur format, structures des formats. */
function mockStructure(levelSource, levelId, { report, essai, at }) {
  const deviations = [];
  const profileReport = essai ? { fail: (place, message) => deviations.push(`${place.split(' › ').slice(-2).join(' › ')} : ${message}`) } : report;
  for (const key of unknownKeys(levelSource, MOCK_LEVEL_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...MOCK_LEVEL_KEYS].join(', ')})`);
  if (levelSource.levelId !== levelId) report.fail(at, `levelId : « ${levelId} » attendu`);
  const banque = isObject(levelSource.banque) ? levelSource.banque : {};
  const banqueAt = `${at} › banque`;
  for (const key of unknownKeys(banque, BANQUE_KEYS)) report.fail(banqueAt, `clé « ${key} » inconnue (${[...BANQUE_KEYS].join(', ')})`);
  for (const key of unknownKeys(banque.settings, SETTINGS_KEYS)) report.fail(`${banqueAt}.settings`, `clé « ${key} » inconnue`);
  if (!text(banque.title) || text(banque.title).length > EXAM_LIMITS.title) report.fail(banqueAt, `title : titre de ${EXAM_LIMITS.title} caractères au plus`);
  const description = text(banque.description);
  if (!description.includes(NON_AFFILIATION)) report.fail(banqueAt, 'description : « LinguaKarl n’est affilié à aucun organisme certificateur. » exigée');
  if (description.length > EXAM_LIMITS.description) report.fail(banqueAt, `description de ${EXAM_LIMITS.description} caractères au plus`);
  const planned = [];
  for (const sujet of (Array.isArray(levelSource.sujets) ? levelSource.sujets : []).filter(isObject)) {
    const sujetAt = `${at} › sujets[${sujet.numero}]`;
    for (const key of unknownKeys(sujet, SUJET_KEYS)) report.fail(sujetAt, `clé « ${key} » inconnue (${[...SUJET_KEYS].join(', ')})`);
    const format = formatOf(sujet.format);
    if (!isInteger(sujet.numero, 1, 99) || planned.some((entry) => entry.numero === sujet.numero)) report.fail(sujetAt, 'numero : 1 à 99, distinct dans le niveau');
    if (!format) {
      report.fail(sujetAt, `format « ${sujet.format} » inconnu (content/blancs/formats.mjs ; retirés faute de confirmation : ${Object.keys(RETIRES).join(', ')})`);
    } else if (format.levelId !== levelId) report.fail(sujetAt, `format ${format.id} : niveau ${format.levelId}, pas ${levelId}`);
    if (!text(sujet.title) || text(sujet.title).length > EXAM_LIMITS.title) report.fail(sujetAt, `title : titre de ${EXAM_LIMITS.title} caractères au plus`);
    if (!Array.isArray(sujet.themes) || !sujet.themes.length) report.fail(sujetAt, 'themes : situations réservées au sujet attendues');
    if (format && format.levelId === levelId) {
      planned.push({ numero: sujet.numero, format: format.id, fichier: `${format.family}-${sujet.numero}`, title: text(sujet.title) });
    }
  }
  if (!planned.length) report.fail(at, 'sujets : au moins un sujet prévu ({ numero, format, title, themes })');
  const formats = new Map();
  for (const formatId of new Set(planned.map((entry) => entry.format))) {
    const built = formatStructure(levelSource.structures?.[formatId], formatId, levelId, { report, profileReport, at: `${at} › structures.${formatId}` });
    if (built) formats.set(formatId, built);
  }
  for (const key of Object.keys(levelSource.structures ?? {})) {
    if (!planned.some((entry) => entry.format === key)) report.warn(`${at} › structures.${key}`, 'structure sans sujet prévu (ignorée)');
  }
  if (deviations.length) report.warn(at, `essai : structure réduite, ${deviations.length} écart(s) au profil des formats (${deviations[0]}…)`);
  return { title: text(banque.title), description, settings: banque.settings ?? {}, planned, formats };
}

/** Sources d'un niveau d'examens blancs : _level.mjs et <famille>-<n>.mjs (seulement ceux de --only pour un aperçu). */
async function loadMockSources(directory, only, report) {
  const subjects = new Map();
  let levelSource = null;
  for (const name of readdirSync(directory).filter((entry) => entry.endsWith('.mjs')).sort()) {
    const stem = basename(name, '.mjs');
    const file = join(directory, name);
    const at = where(file);
    const match = SUBJECT_FILE.exec(stem);
    if (stem !== '_level' && !match) {
      report.fail(at, 'fichier inattendu : _level.mjs ou <famille>-<n>.mjs (goethe, telc, osd ; n = numéro du sujet dans le niveau)');
      continue;
    }
    if (match && only && !only.has(stem)) continue;
    let loaded;
    try {
      loaded = (await importFile(file)).default;
    } catch (error) {
      report.fail(at, `lecture impossible : ${error.message}`);
      continue;
    }
    if (!isObject(loaded)) {
      report.fail(at, 'export par défaut attendu (objet)');
      continue;
    }
    if (stem === '_level') {
      levelSource = loaded;
      continue;
    }
    const number = Number(match[2]);
    if (loaded.sujet !== number) report.fail(at, `sujet : ${number} attendu (numéro du nom de fichier)`);
    for (const key of unknownKeys(loaded, SUBJECT_KEYS)) report.fail(at, `clé « ${key} » inconnue (${[...SUBJECT_KEYS].join(', ')})`);
    if (subjects.has(number)) report.fail(at, `numéro ${number} déjà pris par ${subjects.get(number).stem}.mjs`);
    subjects.set(number, { number, stem, where: at, source: loaded });
  }
  for (const stem of only ?? []) {
    if (![...subjects.values()].some((item) => item.stem === stem)) report.fail(where(directory), `--only : ${stem}.mjs introuvable (<famille>-<n>)`);
  }
  return { levelSource, subjects };
}

/**
 * Sujet d'un niveau : épreuves dans l'ordre du format, parties (forme des évaluations, plus skill et sharedOptions) dans
 * l'ordre de la structure imposée, médias préfixés <niveau>-m<numéro>-, descripteur du format, présentation avec mention.
 */
function buildMockSubject(item, plan, built, context) {
  const { levelId, profile, report, partial } = context;
  const { number, source } = item;
  const format = formatOf(built.format);
  const prefix = `${levelId}-m${number}-`;
  if (source.format !== built.format) report.fail(item.where, `format : « ${built.format} » attendu (_level.mjs, sujets)`);
  const media = withCredits((Array.isArray(source.media) ? source.media : []).filter(isObject)).map((entry) => (entry.kind === 'audio'
    && source.audioProfile && !entry.audioProfile ? { ...entry, audioProfile: source.audioProfile } : entry));
  checkMediaShape(media, item.where, report);
  const mediaByKey = new Map();
  for (const entry of media) {
    if (!String(entry.key ?? '').startsWith(prefix)) report.fail(`${item.where} › média ${entry.key}`, `clé préfixée ${prefix} attendue (cles('${levelId}', ${number}))`);
    if (mediaByKey.has(entry.key)) report.fail(`${item.where} › média ${entry.key}`, 'média en double');
    mediaByKey.set(entry.key, entry);
  }
  const sectionSources = Array.isArray(source.sections) ? source.sections.filter(isObject) : [];
  const names = sectionSources.map((section) => section.section);
  for (const name of names) if (!format.order.includes(name)) report.fail(item.where, `épreuve « ${name} » absente du format (${format.order.join(', ')})`);
  if (new Set(names).size !== names.length) report.fail(item.where, 'épreuve en double');
  const missing = format.order.filter((name) => !names.includes(name));
  if (missing.length) (partial ? report.warn : report.fail)(item.where, `épreuve(s) manquante(s) : ${missing.join(', ')}`);
  const parts = [];
  const sections = [];
  for (const imposed of built.sections) {
    const name = imposed.section;
    const sectionSource = sectionSources.find((section) => section.section === name);
    if (!sectionSource) continue;
    const sectionAt = `${item.where} › ${name}`;
    for (const key of unknownKeys(sectionSource, VARIANT_SECTION_KEYS)) report.fail(sectionAt, `clé « ${key} » inconnue (epreuve('${name}', { parts }))`);
    for (const key of ['label', 'minutes', 'strategies', 'passPercent']) {
      const value = typeof sectionSource[key] === 'string' ? text(sectionSource[key]) : sectionSource[key];
      if (value !== undefined && value !== imposed[key]) report.fail(sectionAt, `${key} : imposé par _level.mjs et le format (ne l’écrivez pas dans le sujet)`);
    }
    const byPlace = new Map();
    for (const part of (Array.isArray(sectionSource.parts) ? sectionSource.parts : []).filter(isObject)) {
      const place = `${part.skill ?? name} Teil ${part.teil}`;
      if (byPlace.has(place)) report.fail(`${sectionAt} › ${place}`, 'partie en double');
      byPlace.set(place, part);
    }
    const expected = built.parts.filter((part) => part.section === name);
    // Épreuve qui regroupe plusieurs compétences notées (Lesen und Schreiben, Lesen und Sprachbausteine) : titres préfixés.
    const grouped = new Set(expected.map((part) => part.skill)).size > 1;
    for (const place of byPlace.keys()) {
      if (!expected.some((part) => `${part.skill} Teil ${part.teil}` === place)) {
        report.fail(`${sectionAt} › ${place}`, `partie hors de la structure imposée (${expected.map((part) => `${part.skill} Teil ${part.teil}`).join(', ')})`);
      }
    }
    for (const shape of expected) {
      const partAt = `${sectionAt} › ${shape.skill} Teil ${shape.teil}`;
      const part = byPlace.get(`${shape.skill} Teil ${shape.teil}`);
      if (!part) {
        report.fail(partAt, 'partie manquante');
        continue;
      }
      parts.push(buildExamPart(part, shape, { ...context, number, partAt, mediaByKey, mock: {
        id: `${prefix}${shape.skill}-${shape.teil}`, keys: MOCK_PART_KEYS, instructionsChars: MOCK.instructionsChars,
        prefix: grouped ? COMPETENCES_NOTEES[shape.skill].label : null } }));
    }
    sections.push({ ...imposed });
  }
  const used = new Set(parts.flatMap((part) => part.placements.map((placement) => placement.media)));
  const kept = media.filter((entry) => {
    if (used.has(entry.key)) return true;
    report.warn(`${item.where} › média ${entry.key}`, 'déclaré mais jamais placé : retiré');
    return false;
  });
  const title = text(source.title) || plan.title || mockLabel(number);
  if (title.length > EXAM_LIMITS.title) report.fail(item.where, `title : ${EXAM_LIMITS.title} caractères au plus`);
  if (text(source.description).includes(NON_AFFILIATION)) report.warn(item.where, 'description : la mention est ajoutée par la construction (ne l’écrivez pas)');
  const description = [text(source.description), built.description, mentionBlanc(format)].filter(Boolean).join('\n\n');
  if (description.length > EXAM_LIMITS.description) {
    report.fail(item.where, `présentation de ${description.length} caractères (${EXAM_LIMITS.description} au plus, mention comprise)`);
  }
  const subject = {
    number, key: mockKey(levelId, number), label: mockLabel(number), title, description, format: built.descriptor,
    totalMinutes: built.minutes, writtenMinutes: built.writtenMinutes,
    sources: source.sources ?? ['Sujet original LinguaKarl, rédigé pour les examens blancs (format public imité, aucun sujet officiel repris).'],
    audioProfile: source.audioProfile ?? profile.bank.audioProfile, layer: item.where, sections, parts,
  };
  return { subject, media: kept };
}

/**
 * Construit les examens blancs d'un niveau : _level.mjs (sujets prévus, structures des formats) et <famille>-<n>.mjs.
 * Renvoie { level, subjects } (level.json au format 6, genre mock ; un document par sujet) ou null.
 */
export async function buildMockLevel(levelId, { sourceDir = MOCK_SOURCE_DIR, only = null, essai = false, report }) {
  const profile = profileOf(levelId, { warn: (message) => report.warn(levelId, message) });
  const directory = join(sourceDir, levelId);
  const partial = Boolean(only);
  if (!existsSync(directory)) {
    report.fail(where(directory), 'dossier de sources introuvable');
    return null;
  }
  const { levelSource, subjects } = await loadMockSources(directory, only, report);
  const levelWhere = `${where(directory)}/_level.mjs`;
  if (!levelSource) {
    report.fail(levelWhere, 'fichier de niveau manquant (sujets et structures imposées, lot C2)');
    return null;
  }
  const structure = mockStructure(levelSource, levelId, { report, essai, at: levelWhere });
  if (!partial) {
    for (const plan of structure.planned) {
      if (![...subjects.values()].some((item) => item.number === plan.numero)) report.fail(`${levelWhere} › sujets`, `fichier absent : ${plan.fichier}.mjs`);
    }
  }
  const context = { levelId, profile, report, registry: loadRegistry(), partial };
  const built = [];
  for (const item of [...subjects.values()].sort((left, right) => left.number - right.number)) {
    const plan = structure.planned.find((entry) => entry.numero === item.number);
    if (!plan) {
      report.fail(item.where, `sujet ${item.number} absent de _level.mjs (sujets)`);
      continue;
    }
    if (item.stem !== plan.fichier) report.fail(item.where, `nom de fichier ${plan.fichier}.mjs attendu (famille du format ${plan.format})`);
    const formatBuilt = structure.formats.get(plan.format);
    if (formatBuilt) built.push(buildMockSubject(item, plan, formatBuilt, context));
  }
  const { title, description, settings, planned, formats } = structure;
  const level = {
    levelId, format: FORMAT, kind: 'mock', layer: null, source: where(directory),
    ...(essai ? { essai: true } : {}), ...(partial ? { partial: true } : {}),
    bank: { title, description },
    settings: { expectedCompetences: COMPETENCES,
      successCriteria: 'Examen blanc d’entraînement : résultat calculé selon la règle du format de chaque sujet (seuils retenus '
        + 'par LinguaKarl), corrigé détaillé servi après la remise.', passPercent: SEUIL_LINGUACAP, ...clone(settings),
      reviewMinutes: 0, midtermMinutes: 0, finalMinutes: 0 },
    mock: {
      plannedSubjects: planned.map(({ numero, format }) => ({ number: numero, format })),
      formats: Object.fromEntries([...formats].map(([id, entry]) => [id, { format: entry.descriptor, minutes: entry.minutes,
        writtenMinutes: entry.writtenMinutes, preparationMinutes: entry.preparationMinutes, sections: entry.sections,
        parts: entry.parts.map(({ task: _task, ...part }) => part) }])),
    },
    assessments: [], media: built.flatMap((entry) => entry.media),
  };
  return { level, subjects: built.map((entry) => entry.subject) };
}

/** Écrit un niveau d'examens blancs dans <racine>/<niveau> : level.json et subject-<n>.json (anciens fichiers JSON retirés). */
export function writeMockLevel(rootDir, { level, subjects }) {
  const directory = join(rootDir, level.levelId);
  const files = subjects.map((subject) => ({ number: subject.number, key: subject.key, label: subject.label, title: subject.title,
    format: subject.format.id, file: `subject-${subject.number}.json` }));
  mkdirSync(directory, { recursive: true });
  const keep = new Set(['level.json', ...files.map(({ file }) => file)]);
  for (const name of readdirSync(directory)) if (name.endsWith('.json') && !keep.has(name)) rmSync(join(directory, name));
  writeJson(join(directory, 'level.json'), { ...level, modules: [], variants: files });
  subjects.forEach((subject, index) => writeJson(join(directory, files[index].file), subject));
  return files;
}

function mockStats({ level, subjects }) {
  const parts = subjects.flatMap((subject) => subject.parts);
  return `${level.levelId.toUpperCase()} · examens blancs${level.partial ? ' (aperçu partiel)' : ''}${level.essai ? ' (essai)' : ''} · `
    + `${subjects.length} sujet(s) (${subjects.map((subject) => `${subject.key} ${subject.format.id} ${subject.totalMinutes} min`).join(', ')}) · `
    + `${parts.length} partie(s) · ${parts.reduce((sum, part) => sum + part.questions.length, 0)} questions · `
    + `${parts.filter((part) => part.mode !== 'closed').length} production(s) · `
    + `${level.media.filter((item) => item.kind === 'audio').length} sons · ${level.media.filter((item) => item.kind === 'image').length} images`;
}

/** Ligne de commande des examens blancs (--kind blanc) : niveaux des sources, aperçu (--only <famille>-<n>, --out), essai. */
async function mainBlancs(args, values) {
  const sourceDir = values('source')[0] ? resolve(values('source')[0]) : args.includes('--essai') ? MOCK_ESSAI_SOURCE : MOCK_SOURCE_DIR;
  const essai = args.includes('--essai') || sourceDir === MOCK_ESSAI_SOURCE;
  const levels = values('level').length ? values('level')
    : existsSync(sourceDir) ? readdirSync(sourceDir).filter((name) => isLevelId(name)).sort() : [];
  if (!levels.length) throw new Error(`Aucun niveau d’examens blancs à construire dans ${where(sourceDir)} (--level a1).`);
  for (const levelId of levels) if (!isLevelId(levelId)) throw new Error(`Niveau « ${levelId} » invalide (a1 … c2).`);
  const only = values('only').length
    ? new Set(values('only').flatMap((value) => String(value).split(',')).map((id) => id.trim().replace(/\.mjs$/, '')).filter(Boolean)) : null;
  const contentRoot = join(root, 'content');
  const output = values('out')[0] ? resolve(values('out')[0]) : essai ? MOCK_ESSAI_OUT : contentRoot;
  if (only && (output === contentRoot || output === MOCK_ESSAI_OUT)) {
    throw new Error('--only construit un aperçu partiel : indiquez --out <dossier> (rien de partiel dans content/de-blancs).');
  }
  const bank = BANKS.blancs;
  const report = reporter();
  const built = [];
  for (const levelId of levels) {
    const result = await buildMockLevel(levelId, { sourceDir, only, essai, report });
    if (result) built.push(result);
  }
  if (!args.includes('--quiet')) for (const message of report.warnings) console.log(`Avertissement · ${message}`);
  if (report.errors.length) {
    for (const message of report.errors) console.error(`Erreur · ${message}`);
    console.error(`${report.errors.length} erreur(s) dans les sources : rien n’a été écrit.`);
    process.exit(1);
  }
  if (!built.length) throw new Error('Rien à construire (aucun niveau d’examens blancs trouvé).');
  const rootDir = join(output, bank.folder);
  for (const result of built) {
    const files = writeMockLevel(rootDir, result);
    console.log(mockStats(result));
    if (result.level.partial) console.log(`  Sujets : ${files.map(({ file }) => `${bank.folder}/${result.level.levelId}/${file}`).join(', ')}`);
  }
  writeJson(join(rootDir, 'media', 'credits.json'), bankCredits(rootDir, bank));
  console.log(`Écrit dans ${relative(root, rootDir).replace(/\\/g, '/')}.`);
}

// --- Crédits et statistiques --------------------------------------------------------------------------------------------

/**
 * Crédits d'une racine de banque (<racine>/media/credits.json) : contenus originaux, voix Piper et pictogrammes Lucide
 * s'ils sont employés, puis chaque fichier du registre réellement employé (photos, sons et textes adaptés).
 */
export function bankCredits(rootDir, bank) {
  const levels = availableLevels(rootDir).map((levelId) => {
    try {
      return loadLevel(levelId, rootDir);
    } catch {
      return null;
    }
  }).filter((level) => level?.format === FORMAT);
  const codes = levels.map((level) => level.levelId.toUpperCase()).join(', ') || 'aucun niveau';
  const label = { practice: 'banques d’entraînement', certification: 'modèles d’épreuves de type certification',
    exam: 'examens de passage', mock: 'examens blancs' }[bank.kind] ?? 'banques';
  const base = baseCredits('v4').sources;
  const media = levels.flatMap((level) => allMedia(level).map((item) => ({ item, levelId: level.levelId })));
  const sources = [{
    name: 'Exercices LinguaKarl', author: 'LinguaKarl', license: 'Contenus originaux LinguaKarl',
    used: `Textes, dialogues, consignes, questions, explications et productions des ${label} (${codes}).`,
    ...(['certification', 'exam', 'mock'].includes(bank.kind)
      ? { changes: 'formats publics des épreuves imités, aucun sujet officiel repris ; LinguaKarl n’est affilié à aucun organisme certificateur' } : {}),
  }];
  if (media.some(({ item }) => item.kind === 'audio' && Array.isArray(item.script))) {
    const piper = base.find(({ name }) => name.startsWith('Piper'));
    sources.push({ ...piper, used: `Toutes les synthèses vocales des ${label} (${codes}), Kerstin, Thorsten et leurs variantes de hauteur.` });
  }
  if (media.some(({ item }) => item.kind === 'image' && item.image)) {
    sources.push({ ...base.find(({ name }) => name === 'Lucide'), used: 'pictogrammes des illustrations composées' });
  }
  const registry = loadRegistry();
  const usedFiles = new Map();
  const use = (file, label) => {
    if (!usedFiles.has(file)) usedFiles.set(file, []);
    usedFiles.get(file).push(label);
  };
  for (const { item, levelId } of media) {
    const file = item.photo?.file ?? item.native?.file;
    if (isLibre(file)) use(file, `${item.key} (${levelId.toUpperCase()})`);
  }
  for (const level of levels) {
    // Activités des banques, parties des variantes d'examen.
    for (const activity of [...level.modules.flatMap((module) => module.activities), ...(level.variants ?? []).flatMap((variant) => variant.parts ?? [])]) {
      for (const file of activity.credits ?? []) use(file, `texte de ${activity.id} (${level.levelId.toUpperCase()})`);
    }
  }
  for (const [file, keys] of [...usedFiles].sort(([left], [right]) => left.localeCompare(right))) {
    const entry = registry.get(file) ?? {};
    sources.push({
      name: entry.title ?? file.split('/').pop(), author: entry.author ?? 'inconnu (registre à compléter)',
      license: entry.license ?? 'inconnue (registre à compléter)', url: entry.url ?? null, licenseUrl: entry.licenseUrl ?? null,
      used: `${entry.source ? `${entry.source} · ` : ''}${keys.join(', ')}`, changes: entry.changes ?? 'aucune', file,
    });
  }
  return { description: `Origine et licence des ressources des ${label} LinguaKarl (${codes}).`, sources };
}

function examStats({ level, variants }) {
  const parts = variants.flatMap((variant) => variant.parts);
  const questions = parts.reduce((sum, part) => sum + part.questions.length, 0);
  const productions = parts.filter((part) => part.mode !== 'closed').length;
  return `${level.levelId.toUpperCase()} · examens${level.partial ? ' (aperçu partiel)' : ''}${level.essai ? ' (essai)' : ''} · `
    + `${variants.length} variante(s) · ${parts.length} partie(s) · ${questions} questions · ${productions} production(s) · `
    + `${level.exam.minutes} min par variante (${level.exam.sections.map((section) => section.minutes).join('/')}) · `
    + `${level.media.filter((item) => item.kind === 'audio').length} sons · ${level.media.filter((item) => item.kind === 'image').length} images`;
}

/** Ligne de commande des examens (--kind examen) : niveaux des sources, aperçu (--only variante-<n>, --out), essai. */
async function mainExamens(args, values) {
  const sourceDir = values('source')[0] ? resolve(values('source')[0]) : args.includes('--essai') ? EXAM_ESSAI_SOURCE : EXAM_SOURCE_DIR;
  // Sources d'essai (--essai ou --source content/examens/source/_essai) : structure réduite admise.
  const essai = args.includes('--essai') || sourceDir === EXAM_ESSAI_SOURCE;
  const levels = values('level').length ? values('level')
    : existsSync(sourceDir) ? readdirSync(sourceDir).filter((name) => isLevelId(name)).sort() : [];
  if (!levels.length) throw new Error(`Aucun niveau d’examens à construire dans ${where(sourceDir)} (--level a1).`);
  for (const levelId of levels) if (!isLevelId(levelId)) throw new Error(`Niveau « ${levelId} » invalide (a1 … c2).`);
  const only = values('only').length
    ? new Set(values('only').flatMap((value) => String(value).split(',')).map((id) => id.trim().replace(/\.mjs$/, '')).filter(Boolean)) : null;
  const contentRoot = join(root, 'content');
  const output = values('out')[0] ? resolve(values('out')[0]) : essai ? EXAM_ESSAI_OUT : contentRoot;
  if (only && (output === contentRoot || output === EXAM_ESSAI_OUT)) {
    throw new Error('--only construit un aperçu partiel : indiquez --out <dossier> (rien de partiel dans content/de-examens).');
  }
  const bank = BANKS.examens;
  const report = reporter();
  const built = [];
  for (const levelId of levels) {
    const result = await buildExamLevel(levelId, { sourceDir, only, essai, report });
    if (result) built.push(result);
  }
  if (!args.includes('--quiet')) for (const message of report.warnings) console.log(`Avertissement · ${message}`);
  if (report.errors.length) {
    for (const message of report.errors) console.error(`Erreur · ${message}`);
    console.error(`${report.errors.length} erreur(s) dans les sources : rien n’a été écrit.`);
    process.exit(1);
  }
  if (!built.length) throw new Error('Rien à construire (aucun niveau d’examens trouvé).');
  const rootDir = join(output, bank.folder);
  for (const result of built) {
    const files = writeExamLevel(rootDir, result);
    console.log(examStats(result));
    if (result.level.partial) console.log(`  Variantes : ${files.map(({ file }) => `${bank.folder}/${result.level.levelId}/${file}`).join(', ')}`);
  }
  writeJson(join(rootDir, 'media', 'credits.json'), bankCredits(rootDir, bank));
  console.log(`Écrit dans ${relative(root, rootDir).replace(/\\/g, '/')}.`);
}

function stats(result, bankName) {
  const activities = result.modules.flatMap((module) => module.activities);
  const questions = activities.flatMap((activity) => activity.questions);
  const media = result.modules.flatMap((module) => module.media);
  const missions = activities.filter((activity) => activity.kind === 'mission').length;
  const count = (type) => questions.filter((question) => question.type === type).length;
  const minutes = activities.reduce((total, activity) => total + (activity.estimatedMinutes ?? 0), 0);
  const unit = result.level.kind === 'practice' ? `${result.modules.length} type(s) · ${activities.length - missions} série(s)`
    : `${result.modules.length} modèle(s) · ${activities.length} partie(s)`;
  return `${result.level.levelId.toUpperCase()} · ${bankName}${result.level.partial ? ' (aperçu partiel)' : ''}${result.level.essai ? ' (essai)' : ''} · `
    + `${unit} · ${questions.length} questions (${count('dictation')} dictées, ${count('speak')} répétitions) · ${missions} production(s) · `
    + `${minutes} min · ${media.filter((item) => item.kind === 'audio').length} sons · ${media.filter((item) => item.kind === 'image').length} images`;
}

// --- Ligne de commande -------------------------------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const values = (name) => args.flatMap((value, index) => (value === `--${name}` ? [args[index + 1]] : []));
  const essai = args.includes('--essai');
  const sourceDir = values('source')[0] ? resolve(values('source')[0]) : essai ? ESSAI_SOURCE : SOURCE_DIR;
  const levels = values('level').length ? values('level')
    : existsSync(sourceDir) ? readdirSync(sourceDir).filter((name) => isLevelId(name)).sort() : [];
  if (!levels.length) throw new Error(`Aucun niveau à construire dans ${where(sourceDir)} (--level a1).`);
  for (const levelId of levels) if (!isLevelId(levelId)) throw new Error(`Niveau « ${levelId} » invalide (a1 … c2).`);
  const kindValue = values('kind')[0];
  // Examens de passage : chaîne à part (sources content/examens/source, racine content/de-examens).
  if (kindValue === 'examen' || bankOf(kindValue)?.kind === 'exam') return mainExamens(args, values);
  // Examens blancs : chaîne à part (sources content/blancs/source, racine content/de-blancs).
  if (kindValue === 'blanc' || bankOf(kindValue)?.kind === 'mock') return mainBlancs(args, values);
  const kinds = kindValue ? [BANKS[kindValue]?.kind ?? Object.values(BANKS).find((bank) => bank.kind === kindValue)?.kind] : ['practice', 'certification'];
  if (kinds.some((kind) => !kind)) throw new Error(`--kind « ${kindValue} » : entrainement, certification, examen ou blanc.`);
  const only = values('only').length
    ? new Set(values('only').flatMap((value) => String(value).split(',')).map((id) => id.trim().replace(/\.mjs$/, '')).filter(Boolean)) : null;
  const contentRoot = join(root, 'content');
  const output = values('out')[0] ? resolve(values('out')[0]) : essai ? ESSAI_OUT : contentRoot;
  if (only && (output === contentRoot || output === ESSAI_OUT)) {
    throw new Error('--only construit un aperçu partiel : indiquez --out <dossier> (rien de partiel dans content/de-entrainement ni content/de-certification).');
  }
  const report = reporter();
  const built = [];
  for (const levelId of levels) {
    const result = await buildLevel(levelId, { sourceDir, only, kinds, essai, report });
    for (const bank of Object.values(BANKS)) if (result[bank.kind]) built.push({ bank, result: result[bank.kind] });
  }
  if (!args.includes('--quiet')) for (const message of report.warnings) console.log(`Avertissement · ${message}`);
  if (report.errors.length) {
    for (const message of report.errors) console.error(`Erreur · ${message}`);
    console.error(`${report.errors.length} erreur(s) dans les sources : rien n’a été écrit.`);
    process.exit(1);
  }
  if (!built.length) throw new Error('Rien à construire (aucun fichier de type ni de modèle trouvé).');
  const roots = new Map();
  for (const { bank, result } of built) {
    const rootDir = join(output, bank.folder);
    roots.set(bank.folder, { rootDir, bank });
    const files = writeLevel(rootDir, result, { numbers: result.numbers });
    console.log(stats(result, bank.name === 'entrainement' ? 'entraînement' : 'certification'));
    if (result.level.partial) console.log(`  Modules : ${files.map(({ file }) => `${bank.folder}/${result.level.levelId}/${file}`).join(', ')}`);
  }
  for (const { rootDir, bank } of roots.values()) writeJson(join(rootDir, 'media', 'credits.json'), bankCredits(rootDir, bank));
  console.log(`Écrit dans ${[...roots.values()].map(({ rootDir }) => relative(root, rootDir).replace(/\\/g, '/')).join(' et ')}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error.stack ?? error.message);
    process.exit(1);
  });
}
