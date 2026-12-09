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
// Fait automatiquement (fonctions partagées avec les cours, build-common.mjs) : séries et parties normalisées, sons des
// dictées et répétitions (<activité>-<question>, voix variées, profil lent du niveau), supports des questions, crédit des
// voix, transcription d'un son d'écoute après la réponse, compétences déduites du type ou de l'épreuve, métadonnées
// practice des modules et des activités, points des épreuves, attribution des textes libres, level.json au format 6 et
// media/credits.json de chaque racine. Les sons (synthesize-v3.py --content /repo/content/de-entrainement) et les images
// (render-images.mjs --content content/de-entrainement) sont produits ensuite par le lot de génération.
import { existsSync, readdirSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  baseCredits, clone, isObject, normalizeActivity, normalizePlacement, pruneMedia, questionMedia, reporter, voiceCreditOf, writeJson,
  writeLevel,
} from './build-common.mjs';
import { BANKS, QUESTION_TYPES, allMedia, availableLevels, exercicesDir, isLibre, loadLevel, loadRegistry, root } from './content-lib.mjs';
import { isLevelId, profileOf } from './level-profiles.mjs';
import { LAUTE, SECTIONS, SECTION_ORDER, TYPES } from '../../content/exercices/lib.mjs';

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
    objective: text(source.objective), sources: source.sources ?? ['Exercices originaux LinguaCap.'],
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
    sources: source.sources ?? ['Épreuves originales LinguaCap, au format public des certifications (aucun sujet officiel repris).'],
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
  const label = bank.kind === 'practice' ? 'banques d’entraînement' : 'modèles d’épreuves de type certification';
  const base = baseCredits('v4').sources;
  const media = levels.flatMap((level) => allMedia(level).map((item) => ({ item, levelId: level.levelId })));
  const sources = [{
    name: 'Exercices LinguaCap', author: 'LinguaCap', license: 'Contenus originaux LinguaCap',
    used: `Textes, dialogues, consignes, questions, explications et productions des ${label} (${codes}).`,
    ...(bank.kind === 'certification' ? { changes: 'formats publics des épreuves imités, aucun sujet officiel repris ; LinguaCap n’est affilié à aucun organisme certificateur' } : {}),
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
    for (const activity of level.modules.flatMap((module) => module.activities)) {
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
  return { description: `Origine et licence des ressources des ${label} LinguaCap (${codes}).`, sources };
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
  const kinds = kindValue ? [BANKS[kindValue]?.kind ?? Object.values(BANKS).find((bank) => bank.kind === kindValue)?.kind] : ['practice', 'certification'];
  if (kinds.some((kind) => !kind)) throw new Error(`--kind « ${kindValue} » : entrainement ou certification.`);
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
