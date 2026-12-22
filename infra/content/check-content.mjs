#!/usr/bin/env node
// Contrôle des contenus pédagogiques (DEV-094) : structure, identifiants, corrigés, supports, textes alternatifs,
// transcriptions et couverture des quatre compétences. Au format 4 (V4 : level.json « format: 4 ») s'ajoutent les
// questions typées et leurs explications, les missions, le vocabulaire, les gabarits d'illustration V4, les budgets de
// durée, le débit des sons A1 et la taille du document importé. Au format 5 (niveaux B, build-b.mjs) s'ajoutent les
// consignes bilingues ([fr], [fr?]), la grille des missions, le gabarit des modules thème et atelier et les médias
// téléchargés sous licence libre (registre content/b/libre/registre.json). Les règles qui dépendent du niveau (durées,
// longueurs, nombres de questions, répétitions, dictées, missions, débit) viennent de level-profiles.mjs. Usage :
//   node infra/content/check-content.mjs                      tous les niveaux de content/de et le test de niveau
//   node infra/content/check-content.mjs target/v4-preview/a1   un niveau construit ailleurs (aperçu de build-v4 ou build-b)
//   node infra/content/check-content.mjs content/de/a1/02-zahlen.json   un module
//   node infra/content/check-content.mjs content/de/placement/placement.json   le test de niveau seul
//   --strict : les règles de complétude V4 (explications, vocabulaire, exercices typés, missions relues…) sont des
//   erreurs pour tous les modules ; sans --strict, elles ne le sont que pour les modules dotés d'une couche pédagogique
//   (V4) ou construits à partir d'une source native (niveaux B).
//   --level-only : level.json seul (diagnostic, évaluations, médias, bloc catalogue), sans relire les modules.
// Banques de l'espace exercices (format 6, build-exercices.mjs, content/exercices/README.md) :
//   node infra/content/check-content.mjs --strict --content content/de-entrainement [a1 …]   une racine de banque
//   node infra/content/check-content.mjs --strict target/x-preview/de-certification/b1       un niveau d'une banque
//   genre (kind) cohérent avec la racine, identifiants, métadonnées practice des modules et des activités, étiquettes des
//   listes fermées, séries de 6 à 12 questions et de 4 à 16 min, productions à grille (3 à 5 critères, 20 points) et
//   bornes du niveau, épreuves de certification (quatre, parties sans trou, points et durées cohérents, stratégies),
//   volumes de l'annexe (avertis sous 90 %), longueurs des textes et des écoutes, place et longueur des bonnes réponses,
//   questions en double, sons, images, crédits et taille du document (2 Mo, alerte à 85 %). Les règles des cours ne
//   changent pas.
// Examens de passage (genre exam, build-exercices.mjs --kind examen, content/examens/README.md) :
//   node infra/content/check-content.mjs --strict --content content/de-examens [b1 …]
//   structure imposée comparée au profil d'examen du niveau (level-profiles.mjs, bank.exam), variantes de structure
//   identique (épreuves, parties, questions, formats, grilles, bornes), consignes, marqueurs, supports masqués, voix
//   Kerstin et Thorsten seulement, parité des formes parallèles (texte ±20 %, sons ±25 %), fuites (aucune suite de 8 mots
//   commune avec content/de, content/de-entrainement, content/de-certification, content/de-blancs ou une autre variante,
//   formules exceptées), place des bonnes réponses, mention de non-affiliation, sons, images, crédits et taille du document.
// Examens blancs (genre mock, build-exercices.mjs --kind blanc, content/blancs/README.md) :
//   node infra/content/check-content.mjs --strict --content content/de-blancs [b1 …]
//   node infra/content/check-content.mjs --strict --content target/x-preview-r15/de-blancs        aperçu d'un lot
//   structure de chaque format comparée à son descripteur et à son profil (content/blancs/formats.mjs, level-profiles.mjs,
//   MOCK_FORMATS : ordre des épreuves, compétences notées, parties, questions, points, minutes, préparation de l'oral),
//   sujets conformes à la structure de leur format (identifiants <niveau>-m<n>-<compétence>-<teil>, listes partagées de 4 à
//   15 choix reprises par leurs questions, grilles, bornes), mention et libellé du format, aucun logo ni nom d'organisme dans
//   les parties et les médias, voix Kerstin et Thorsten, transcriptions masquées, parité entre sujets d'un même format,
//   fuites de 8 mots (cours, banques P2, sujets de passage publiés, autres sujets), sons, images, crédits, taille du document.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEVEL_ID, QUESTION_TYPES, audioManifest, availableLevels, baseAudioDir, isLibre, levelFormat, loadLevel, loadRegistry, loadVoices,
  questionType, sourceFile, spokenLines, transcriptOf,
} from './content-lib.mjs';
import { MAX_BODY, buildDocument } from './import-content.mjs';
import { consigneOf, consigneSites, contentStats, dictionary, hasMarker as hasGloss, paragraphs } from './consignes-lib.mjs';
import { MOCK, MOCK_FORMATS, PROFILES, isAtelier, profileOf } from './level-profiles.mjs';
import { SECTION_ORDER, TYPES } from '../../content/exercices/lib.mjs';
import { descripteur, formatOf } from '../../content/blancs/formats.mjs';
import { EXAM_LIMITS, examFormatAt, examFormatOf, formatAccepts, productionBounds, sameOptions } from './build-exercices.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const icons = new Set(readFileSync(join(root, 'infra/content/icons.txt'), 'utf8').split(/\r?\n/).filter(Boolean));
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const COMPETENCES = ['lecture', 'ecoute', 'expression-ecrite', 'expression-orale'];
// Voix : les quatre voix de base et celles de infra/content/tts/voices.json (voix prévues admises tant qu'il manque).
const { voices: knownVoices, configured: voicesConfigured } = loadVoices();
const VOICES = new Set(Object.keys(knownVoices));
const BASE_VOICE_NAMES = new Set(['sprecherin', 'sprecher', 'frau', 'mann']);
/** Licences admises pour les médias téléchargés (plan §3.4). */
const LIBRE_LICENSES = new Set(['CC0', 'Domaine public', 'CC BY 2.0 FR', 'CC BY 2.5', 'CC BY 3.0', 'CC BY 4.0', 'CC BY-SA 3.0',
  'CC BY-SA 4.0']);
/** Profil neutre d'un niveau inconnu au format 4 ou antérieur : règles V4 sans dictée ni prérequis imposés. */
const NEUTRAL = { ...PROFILES.a2, levelId: null, dictations: null, soundModules: [], prerequisiteLevelId: null };
/** Nombre lisible : 1 500, 2 500 (espace des milliers). */
const number = (value) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const decimal = (value) => String(value).replace('.', ',');
const SETTINGS = new Set(['cafe', 'street', 'home', 'classroom', 'office', 'station', 'park', 'shop', 'doctor', 'party',
  'kitchen', 'hotel', 'city', 'beach']);
const VISIBILITY = new Set(['on_demand', 'after_answer', 'hidden']);
const PARTS_OF_SPEECH = new Set(['noun', 'verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun', 'number',
  'expression', 'other']);
// Modules de sons du début de l'A1 (6 mots de vocabulaire suffisent, pas de dictée) : profil a1, soundModules.

const errors = [];
const warnings = [];
const fail = (where, message) => errors.push(`${where} : ${message}`);
const warn = (where, message) => warnings.push(`${where} : ${message}`);
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const sized = (where, value, min, max, label) => {
  const length = text(value).length;
  if (length < min || length > max) fail(where, `${label} doit compter ${min} à ${max} caractères (actuellement ${length})`);
};
const strict = process.argv.includes('--strict');
/** Règle de complétude V4 : erreur pour un module doté d'une couche (ou avec --strict), avertissement sinon. */
const need = (where, message, enforced) => (strict || enforced ? fail : warn)(where, message);
const normalized = (value) => text(value).toLowerCase().normalize('NFC').replace(/[.,;:!?¿¡"«»()[\]…–—/]/g, ' ')
  .replace(/\s+/g, ' ').trim();
const wordCount = (value) => text(value).split(/\s+/).filter(Boolean).length;
// Nombre écrit en lettres (mot entier). L'article ein, eine, einen… n'en est pas un ; seul « eins » compte. Les dizaines
// sont énumérées pour ne pas confondre Leipzig ou fleißig avec un nombre.
const TENS = '(?:zwanzig|dreißig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig)';
const NUMBER_WORD = new RegExp(`(?<!\\p{L})(?:null|eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf`
  + `|(?:drei|vier|fünf|sech|sieb|acht|neun)zehn|(?:(?:ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun)und)?${TENS}`
  + `|\\p{L}*hundert\\p{L}*|\\p{L}*tausend\\p{L}*)(?!\\p{L})`, 'iu');
// Graphies de remplacement (ä → ae, ß → ss…) à éviter dans les réponses canoniques : l'élève apprend la graphie exacte.
const TRANSLITERATED = /\b(fuer|ueber\w*|muess\w*|koenn\w*|moecht\w*|schoen\w*|maedchen|faehrt|frueh\w*|tuer|spaet\w*|zurueck|hoer\w*|groess\w*|natuerlich|kaese|buero|wuensch\w*|gruen\w*|fuenf\w*|zwoelf|schluessel|kueche|gemuese|muenchen|koeln|oesterreich|aerzt\w*|strasse|gross|heiss\w*|weiss|fuss\w*|gruss|suess|dreissig|schliess\w*|spass|aussen)\b/i;

// --- Langue des textes (niveaux B) -------------------------------------------------------------------------------------
// Mots-outils français absents de l'allemand (ni « du », ni « des », ni « in ») et lettres accentuées du français : deux
// indices au moins font un texte français (les accents ne comptent qu’une fois : « Café » n’en donne qu’un).
const FRENCH_WORDS = /(?<!\p{L})(?:le|la|les|une|est|sont|pas|vous|nous|que|qui|dans|avec|pour|sur|aux|cette|elle|ne|et|un|ce|il|ou|au|se|en)(?!\p{L})/giu;
const FRENCH_LETTERS = /[éèêàçùœ]/giu;
// Les passages cités („…“, »…«, « … », "…") sont exclus : une consigne allemande peut citer une phrase française à traduire.
const QUOTED = /„[^“”"]*[“”"]|»[^«]*«|«[^»]*»|"[^"]*"/g;
const frenchClues = (value) => {
  const plain = String(value ?? '').replace(QUOTED, ' ');
  return (plain.match(FRENCH_WORDS)?.length ?? 0) + Math.min(1, plain.match(FRENCH_LETTERS)?.length ?? 0);
};
const looksFrench = (value) => frenchClues(value) >= 2;
/** Partie allemande d'une ligne « allemand [fr?] français » (la ligne entière sans marqueur). */
const germanPart = (line) => {
  const found = /\s\[fr\??\]\s/.exec(String(line ?? ''));
  return found ? line.slice(0, found.index) : String(line ?? '');
};
/** Titres d'activité du B1 (français) : au B2, « Verstehen: … », « Üben: … », « Prüfen: … », « Mission: … ». */
const FRENCH_TITLE = /^(?:Mise en route|Comprendre|Découvrir|Retenir|À retenir|S[’']entraîner|S[’']exercer|Vocabulaire|Mots et formules|Répéter|Vérifier|Modèle|Réagir|Médiation|Corriger|Entraînement|Format d[’']examen|Faire le point)(?!\p{L})|\s[:;!?](?:\s|$)/u;
/** Consigne française en tête de ligne d'une description (au B2, l'aide française suit « [fr?] »). */
const FRENCH_INSTRUCTION = /^(?:Lisez|Écoutez|Complétez|Choisissez|Répondez|Associez|Remettez|Écrivez|Répétez|Cochez|Relisez|Observez|Comparez|Reformulez|Résumez|Présentez|Expliquez|Soulignez|Retrouvez)(?!\p{L})/u;
/** Choix vrai / faux / non mentionné : libellés fixes, hors des contrôles de longueur des distracteurs. */
const TRUE_FALSE = /^(?:richtig|falsch|steht nicht im text|nicht gesagt|wird nicht gesagt|das wird nicht gesagt|vrai|faux|non mentionné)(?!\p{L})/iu;
const listed = (ids, max = 6) => (ids.length <= max ? ids.join(', ') : `${ids.slice(0, max).join(', ')}… (${ids.length})`);

/**
 * Médias du niveau contrôlé : son dossier media (content/de/media ou la sortie de build-v4), puis content/de/media et,
 * pour les enregistrements natifs, la V2 de référence dont ils sont tirés.
 */
let mediaRoot = join(root, 'content/de/media');
const mediaFile = (kind, name) => [join(mediaRoot, kind, name), join(root, 'content/de/media', kind, name)].find(existsSync);

function checkQuestions(where, questions, { min, max, moduleRefs, typed = false, format = 3, enforced = false, profile = NEUTRAL,
  activityId = '', trueFalse = false, maxOptions = 4 }) {
  if (!Array.isArray(questions) || questions.length < min || questions.length > max) {
    fail(where, `${min} à ${max} questions attendues`);
    return;
  }
  const ids = new Set();
  // Niveaux B : constats regroupés par activité (une ligne par règle plutôt qu'une par question).
  const unglossed = [];
  const frenchPrompts = [];
  const frenchExplanations = [];
  const unhelped = [];
  const advisedHelp = profile.markers === 'fold'
    && (profile.foldAdvised?.explanations ?? []).some((suffix) => activityId.endsWith(suffix));
  questions.forEach((question, index) => {
    const at = `${where} › question ${question?.id ?? index + 1}`;
    if (!ID.test(question?.id ?? '') || ids.has(question.id)) fail(at, 'identifiant invalide ou en double');
    ids.add(question.id);
    sized(at, question.prompt, 3, 500, 'l’énoncé');
    if (format >= 5 && !checkPromptGloss(at, question.prompt, profile)) unglossed.push(question.id);
    if (format >= 5 && profile.language === 'de' && looksFrench(germanPart(question.prompt))) frenchPrompts.push(question.id);
    if (moduleRefs && !moduleRefs.has(question.moduleRef)) fail(at, `moduleRef « ${question.moduleRef} » inconnu`);
    if (format >= 4 && typed) {
      const { min: low, max: high, advised } = profile.explanation;
      const explanation = text(question.explanation);
      if (!explanation) need(at, `explication manquante (explanation, ${low} à ${high} caractères : pourquoi c’est juste)`, enforced);
      else if (explanation.length < low || explanation.length > high) fail(at, `explication de ${low} à ${high} caractères (actuellement ${explanation.length})`);
      else if (explanation.length > advised) warn(at, `explication longue (${explanation.length} caractères, ${advised} conseillés)`);
      if (explanation && format >= 5 && profile.language === 'de' && looksFrench(germanPart(explanation))) frenchExplanations.push(question.id);
      if (explanation && advisedHelp && !/ \[fr\?\] /.test(explanation)) unhelped.push(question.id);
    }
    const type = questionType(question);
    if (!QUESTION_TYPES.includes(type)) {
      fail(at, `type « ${type} » inconnu (${QUESTION_TYPES.join(', ')})`);
      return;
    }
    if (type !== 'choice') {
      if (!typed || format < 4) fail(at, 'seul le type choice est admis ici');
      else checkTypedQuestion(at, question, type, profile);
      return;
    }
    const options = question.options ?? [];
    // Banques (format 6) : « Richtig » / « Falsch » seuls, comme aux épreuves de certification.
    const binary = trueFalse && options.length === 2 && options.every((option) => TRUE_FALSE.test(text(option?.label)));
    // Examens blancs : une partie de format « liste » reprend dans chaque question sa liste partagée (4 à 15 choix).
    const most = Math.max(4, maxOptions);
    if ((options.length < 3 && !binary) || options.length > most) {
      const range = most > 4 ? `3 à ${most}` : '3 ou 4';
      fail(at, `${range} choix attendus${trueFalse ? ' (2 pour Richtig / Falsch)' : ''}${most > 4 ? ' ; liste partagée de la partie' : ''}`);
    }
    const optionIds = new Set();
    for (const option of options) {
      if (!ID.test(option?.id ?? '') || optionIds.has(option.id)) fail(at, `choix « ${option?.id} » invalide ou en double`);
      optionIds.add(option.id);
      sized(at, option.label, 1, 300, `le libellé du choix ${option.id}`);
      if (typeof option.correct !== 'boolean') fail(at, `le choix ${option.id} doit indiquer correct: true ou false`);
      if (option.feedback !== undefined && option.feedback !== null) sized(at, option.feedback, 1, 500, `le retour du choix ${option.id}`);
    }
    if (options.filter((option) => option.correct === true).length !== 1) fail(at, 'une seule bonne réponse attendue');
    const labels = options.map((option) => text(option.label).toLowerCase());
    if (new Set(labels).size !== labels.length) fail(at, 'deux choix ont le même libellé');
  });
  if (unglossed.length) warn(where, `énoncé sans aide française repliée (« … [fr?] … ») conseillée : ${listed(unglossed)}`);
  if (frenchPrompts.length) warn(where, `énoncé en français : au B2, la consigne est en allemand, l’aide française suit « [fr?] » (${listed(frenchPrompts)})`);
  if (frenchExplanations.length) {
    warn(where, `explication en français : au B2, elle est en allemand, l’aide française suit « [fr?] » (${listed(frenchExplanations)})`);
  }
  if (unhelped.length) warn(where, `explication de grammaire sans aide française repliée (« … [fr?] … ») conseillée : ${listed(unhelped)}`);
}

const stringList = (value, min, max, maxLength) => Array.isArray(value) && value.length >= min && value.length <= max
  && value.every((item) => typeof item === 'string' && item.trim().length >= 1 && item.length <= maxLength);
const transliterated = (at, value) => {
  const match = TRANSLITERATED.exec(text(value));
  if (match) warn(at, `« ${match[0]} » : écrire la graphie allemande exacte (ä, ö, ü, ß) dans la réponse canonique`);
};

// --- Consignes bilingues (format 5, plan §2.1) -------------------------------------------------------------------------
// « allemand [fr] français » (traduction affichée, B1) ou « allemand [fr?] français » (aide repliée, B2) sur la même ligne ;
// une ligne qui commence par « [fr] » ou « [fr?] » traduit le bloc qui la précède immédiatement (intertitre, paragraphe,
// puce). Un seul marqueur par ligne. Toute graphie approchante ([FR], [fr ], [ fr?]) est une faute.
const LOOSE_MARKER = /\[\s*fr\s*\??\s*\]/gi;
const hasMarker = (value) => typeof value === 'string' && new RegExp(LOOSE_MARKER.source, 'i').test(value);
/** Consigne allemande en tête de ligne (B1 : elle porte sa traduction). */
const GERMAN_INSTRUCTION = /^(Lesen|Hören|Schreiben|Sprechen|Ergänzen|Ordnen|Markieren|Wählen|Notieren|Beantworten|Verbinden|Vergleichen|Bilden|Erzählen|Begründen|Fassen|Achten|Sehen|Lösen|Unterstreichen|Antworten|Reagieren)\s+Sie\b/;
/** Champs où un marqueur est permis (chemins sans indices) ; l'explication seulement au B2 (aide repliée). */
const GLOSS_FIELDS = {
  module: new Set(['activities.questions.prompt', 'activities.lesson.description', 'activities.mission.oral.prompt',
    'activities.mission.written.prompt', 'activities.mission.checklist', 'activities.mission.criteria.label',
    'practice.sections.strategies']),
  level: new Set(['diagnostic.description', 'diagnostic.questions.prompt', 'assessments.description', 'assessments.parts.instructions',
    'assessments.parts.questions.prompt', 'assessments.parts.criteria.label']),
  explanation: new Set(['activities.questions.explanation', 'diagnostic.questions.explanation', 'assessments.parts.questions.explanation',
    'parts.questions.explanation']),
  // Variante d'examen de passage (genre exam) : présentation, conseils des épreuves, consignes servies, énoncés, grilles.
  exam: new Set(['description', 'sections.strategies', 'parts.instructions', 'parts.questions.prompt', 'parts.criteria.label']),
};
/** Champs d'une seule ligne : la glose y suit toujours l'allemand sur la même ligne. */
const SINGLE_LINE = /(?:prompt|checklist|label)$/;
const MULTI_LINE_PROMPT = /mission\.(?:oral|written)\.prompt$/;

/** Lignes d'un champ bilingue : fautes de forme, glose orpheline, partie allemande ou française vide, mode du niveau. */
function checkGlossText(at, value, { profile, singleLine = false, instructions = false }) {
  const lines = String(value).split('\n');
  let wrongMode = 0;
  lines.forEach((line, index) => {
    const found = line.match(LOOSE_MARKER) ?? [];
    if (!found.length) {
      if (instructions && profile.markers === 'beside' && GERMAN_INSTRUCTION.test(line.trim())) {
        // Consigne allemande sans glose : ni sur sa ligne, ni sur une ligne de glose qui suit son bloc.
        let next = index + 1;
        while (next < lines.length && lines[next].trim() && !/^\[fr\??\] /.test(lines[next])) next++;
        if (!(next < lines.length && /^\[fr\??\] /.test(lines[next]))) {
          fail(at, `consigne allemande sans traduction (« ${clipText(line.trim(), 60)} ») : ajouter « [fr] … »`);
        }
      }
      return;
    }
    if (found.length > 1) {
      fail(at, `deux marqueurs sur une ligne (« ${clipText(line.trim(), 60)} »)`);
      return;
    }
    const token = found[0];
    if (token !== '[fr]' && token !== '[fr?]') {
      fail(at, `marqueur mal formé « ${token} » : [fr] ou [fr?]`);
      return;
    }
    const mode = token === '[fr]' ? 'beside' : 'fold';
    if (profile.markers === 'beside' && mode === 'fold') fail(at, '[fr?] (aide repliée) est réservé au B2 : au B1, la traduction s’affiche à côté ([fr])');
    if (profile.markers === 'fold' && mode === 'beside') wrongMode++;
    if (line.startsWith(token)) {
      if (!line.startsWith(`${token} `) || !line.slice(token.length).trim()) fail(at, `glose vide ou mal séparée (« ${token} » suivi d’une espace et du français)`);
      if (singleLine) fail(at, `partie allemande vide : « allemand ${token} français » sur la même ligne`);
      else if (index === 0 || !lines[index - 1].trim() || /^\[fr\??\]/.test(lines[index - 1].trim())) {
        fail(at, `ligne « ${token} … » sans bloc allemand juste au-dessus (ligne ${index + 1})`);
      }
      return;
    }
    const position = line.indexOf(` ${token} `);
    if (position < 0) {
      fail(at, `marqueur « ${token} » mal séparé : une espace avant et après (« allemand ${token} français »)`);
      return;
    }
    if (!line.slice(0, position).trim()) fail(at, 'partie allemande vide avant le marqueur');
    if (!line.slice(position + token.length + 2).trim()) fail(at, 'partie française vide après le marqueur');
    if (looksFrench(line.slice(0, position))) warn(at, `français dans la partie allemande (« ${clipText(line.slice(0, position).trim(), 60)} »)`);
  });
  if (wrongMode) {
    fail(at, `[fr] est réservé au B1${wrongMode > 1 ? ` (${wrongMode} lignes)` : ''} : au B2, l’aide française est repliée ([fr?] : aide(), `
      + 'consignes C2, speakB2() et dictationB2() de content/b/lib.mjs)');
  }
  // Au B2, une consigne en français sans marqueur se lirait comme la consigne elle-même : l'allemand d'abord, l'aide ensuite.
  if (instructions && profile.language === 'de') {
    const french = lines.map((line) => line.trim()).filter((line) => FRENCH_INSTRUCTION.test(line));
    if (french.length) warn(at, `consigne en français sans marqueur (« ${clipText(french[0], 60)} ») : au B2, « consigne allemande [fr?] aide »`);
  }
}

const clipText = (value, max) => (value.length <= max ? value : `${value.slice(0, max - 1)}…`);

/**
 * Énoncé d'une question : B1 « allemand [fr] français » obligatoire ; B2 « [fr?] » conseillé (renvoie false s'il manque,
 * l'avertissement est regroupé par activité).
 */
function checkPromptGloss(at, prompt, profile) {
  if (typeof prompt !== 'string') return true;
  if (profile.markers === 'beside' && !/ \[fr\] /.test(prompt)) fail(at, 'énoncé sans traduction : « allemand [fr] français » attendu');
  return !(profile.markers === 'fold' && !/ \[fr\?\] /.test(prompt));
}

/**
 * Marqueurs d'un module ou d'un niveau : avant le format 5, tout marqueur est une faute ; au format 5, chaque champ texte
 * est contrôlé selon qu'il admet ou non une glose (GLOSS_FIELDS), puis ligne à ligne (checkGlossText).
 */
function checkMarkers(where, value, { format, profile, scope }) {
  const visit = (node, path, label) => {
    if (typeof node === 'string') {
      if (!hasMarker(node)) {
        if (format >= 5 && (profile.markers === 'beside' || profile.language === 'de')
            && /(?:description|instructions)$|mission\.(?:oral|written)\.prompt$/.test(path)) {
          checkGlossText(label, node, { profile, instructions: true });
        }
        return;
      }
      if (format < 5) {
        fail(label, `marqueur de consigne bilingue ([fr], [fr?]) réservé au format 5 (${path})`);
        return;
      }
      if (profile.markers === 'none') {
        // Banques A1 et A2 (format 6) : consignes, rappels et explications en français, sans marqueur.
        fail(label, `marqueur de consigne bilingue ([fr], [fr?]) interdit en ${String(profile.levelId ?? '').toUpperCase()} : consignes en français (${path})`);
        return;
      }
      const allowed = GLOSS_FIELDS[scope].has(path) || (profile.markers === 'fold' && GLOSS_FIELDS.explanation.has(path));
      if (!allowed) {
        fail(label, `marqueur [fr] interdit dans ${path} (titres, choix, réponses, scripts, lexique, textes alternatifs)`);
        return;
      }
      checkGlossText(label, node, { profile, singleLine: SINGLE_LINE.test(path) && !MULTI_LINE_PROMPT.test(path),
        instructions: /(?:description|instructions)$/.test(path) || MULTI_LINE_PROMPT.test(path) });
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, path, isObject(item) && item.id ? `${label} › ${item.id}` : `${label} › ${path.split('.').pop()} ${index + 1}`));
      return;
    }
    if (isObject(node)) {
      for (const [key, item] of Object.entries(node)) visit(item, path ? `${path}.${key}` : key, label);
    }
  };
  visit(value, '', where);
}
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Questions typées (format 4) : champs propres au type, tailles et cohérence des solutions. */
function checkTypedQuestion(at, question, type, profile = NEUTRAL) {
  if (question.options?.length) fail(at, `une question ${type} n’a pas de choix (options)`);
  if (type === 'fill') {
    sized(at, question.text, 3, 1000, 'le texte à trous');
    const markers = [...text(question.text).matchAll(/\[\[([^\]]*)\]\]/g)].map((match) => match[1]);
    const blanks = question.blanks ?? [];
    if (!Array.isArray(blanks) || blanks.length < 1 || blanks.length > 8) fail(at, '1 à 8 trous attendus');
    const ids = (blanks ?? []).map((blank) => String(blank?.id ?? ''));
    if (markers.length !== new Set(markers).size) fail(at, 'un marqueur [[id]] apparaît deux fois');
    if (ids.length !== new Set(ids).size) fail(at, 'deux trous ont le même identifiant');
    if (markers.slice().sort().join('|') !== ids.slice().sort().join('|')) {
      fail(at, `les marqueurs [[${markers.join(']], [[')}]] du texte doivent correspondre aux trous (${ids.join(', ')})`);
    }
    for (const blank of blanks ?? []) {
      if (!/^[a-z0-9]{1,8}$/.test(String(blank?.id ?? ''))) fail(at, `identifiant de trou « ${blank?.id} » invalide`);
      if (!stringList(blank?.accept, 1, 10, 80)) fail(at, `trou ${blank?.id} : 1 à 10 réponses acceptées de 80 caractères au plus`);
      else transliterated(at, blank.accept[0]);
      if (!Number.isInteger(blank?.size) || blank.size < 1 || blank.size > 60) fail(at, `trou ${blank?.id} : taille (size) de 1 à 60`);
      if (blank?.hint !== null && blank?.hint !== undefined) sized(at, blank.hint, 1, 120, `l’indice du trou ${blank.id}`);
    }
  } else if (type === 'order') {
    const answers = question.answers;
    if (!Array.isArray(answers) || answers.length < 1 || answers.length > 8
        || !answers.every((answer) => stringList(answer, 2, 16, 80))) {
      fail(at, 'answers : 1 à 8 solutions de 2 à 16 jetons (80 caractères au plus chacun)');
      return;
    }
    const multiset = (answer) => answer.map((token) => token.trim()).sort().join('\u0000');
    if (answers.some((answer) => multiset(answer) !== multiset(answers[0]))) fail(at, 'toutes les solutions utilisent les mêmes jetons');
    if (new Set(answers.map((answer) => answer.join('\u0000'))).size !== answers.length) fail(at, 'deux solutions identiques');
    // Comme au catalogue : il doit exister une disposition fausse (sinon les jetons ne peuvent pas être mélangés).
    const counts = {};
    for (const token of answers[0]) counts[token.trim()] = (counts[token.trim()] ?? 0) + 1;
    let arrangements = 1;
    let placed = 0;
    for (const count of Object.values(counts)) {
      for (let index = 1; index <= count && arrangements < 1e6; index++) arrangements = (arrangements * ++placed) / index;
    }
    const distinct = new Set(answers.map((answer) => answer.map((token) => token.trim()).join('\u0000'))).size;
    if (arrangements <= distinct) fail(at, 'toutes les dispositions des jetons sont justes : rien à remettre en ordre');
    if (answers[0].length < 3) warn(at, 'deux jetons seulement : l’exercice se réduit à un choix binaire');
    const tokens = profile.orderTokens;
    if (tokens && (answers[0].length < tokens[0] || answers[0].length > tokens[1])) {
      warn(at, `phrase de ${answers[0].length} jetons : ${tokens[0]} à ${tokens[1]} conseillés à ce niveau (phrase complexe, Mittelfeld)`);
    }
    transliterated(at, answers[0].join(' '));
  } else if (type === 'match') {
    const pairs = question.pairs;
    if (!Array.isArray(pairs) || pairs.length < 2 || pairs.length > 8) {
      fail(at, '2 à 8 paires attendues (6 conseillées)');
      return;
    }
    if (pairs.length > 6) warn(at, `${pairs.length} paires : 6 au plus sont conseillées`);
    else if (profile.matchPairs && pairs.length < profile.matchPairs[0]) {
      warn(at, `${pairs.length} paires : ${profile.matchPairs[0]} à ${profile.matchPairs[1]} conseillées à ce niveau`);
    }
    for (const pair of pairs) {
      sized(at, pair?.left, 1, 120, 'un élément de gauche');
      sized(at, pair?.right, 1, 120, 'un élément de droite');
    }
    const lefts = pairs.map((pair) => text(pair?.left).toLowerCase());
    const rights = pairs.map((pair) => text(pair?.right).toLowerCase());
    if (new Set(lefts).size !== lefts.length || new Set(rights).size !== rights.length) fail(at, 'paires uniques à gauche et à droite');
  } else if (type === 'dictation') {
    if (!stringList(question.accept, 1, 5, 300)) fail(at, 'accept : 1 à 5 phrases de 300 caractères au plus');
    else {
      transliterated(at, question.accept[0]);
      if (normalized(question.prompt).includes(normalized(question.accept[0]))) fail(at, 'la phrase dictée apparaît dans la consigne');
      const count = wordCount(question.accept[0]);
      const range = profile.dictations?.words;
      if (range && (count < range[0] || count > range[1])) fail(at, `dictée de ${range[0]} à ${range[1]} mots (actuellement ${count})`);
      else if (!range && count > 25) warn(at, `dictée longue (${count} mots)`);
    }
    if (question.voice !== undefined && !VOICES.has(question.voice)) fail(at, `voix « ${question.voice} » inconnue`);
    if (question.showWordCount !== undefined && typeof question.showWordCount !== 'boolean') fail(at, 'showWordCount : true ou false');
  } else if (type === 'speak') {
    sized(at, question.text, 2, 300, 'le texte à répéter');
    const count = wordCount(question.text);
    const [fewest, most] = profile.speakWords;
    if (count < fewest || count > most) fail(at, `${fewest} à ${most} mots à répéter (actuellement ${count})`);
    if (!stringList(question.accept, 1, 5, 300)) fail(at, 'accept : 1 à 5 formulations acceptées');
    if (!Number.isInteger(question.threshold) || question.threshold < 50 || question.threshold > 100) fail(at, 'seuil (threshold) de 50 à 100');
    else if (profile.speakThreshold && question.threshold !== profile.speakThreshold) {
      warn(at, `seuil ${question.threshold} : ${profile.speakThreshold} attendu à ce niveau (ne pas fixer threshold, la construction le pose)`);
    }
    if (question.voice !== undefined && !VOICES.has(question.voice)) fail(at, `voix « ${question.voice} » inconnue`);
    if (NUMBER_WORD.test(text(question.text)) && !(question.accept ?? []).some((value) => /\d/.test(value))) {
      warn(at, 'nombre en toutes lettres : ajouter dans accept une variante en chiffres (la reconnaissance vocale écrit souvent 15)');
    }
    transliterated(at, question.text);
  }
}

const isText = (value, max = 300) => typeof value === 'string' && value.trim().length >= 1 && value.length <= max;
const isPoint = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const isRect = (value) => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite);
const checkIcon = (at, name, optional = false) => {
  if (optional && name === undefined) return;
  if (!icons.has(name)) fail(at, `pictogramme « ${name} » inconnu`);
};
/** Documents (affiche, carte, formulaire…) : titre, sous-titre, lignes et paires clé/valeur. */
function checkPaper(at, doc) {
  if (!isText(doc.title, 120)) fail(at, 'un document a un titre (120 caractères au plus)');
  if (doc.subtitle !== undefined && !isText(doc.subtitle, 160)) fail(at, 'sous-titre de 160 caractères au plus');
  checkIcon(at, doc.icon, true);
  for (const field of ['meta', 'rows']) {
    for (const pair of doc[field] ?? []) if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((cell) => isText(cell))) fail(at, `${field} : paires [clé, valeur]`);
  }
  for (const field of ['intro', 'lines']) {
    for (const line of doc[field] ?? []) {
      const entry = typeof line === 'string' ? { text: line } : line;
      if (!isText(entry?.text, 400)) fail(at, `${field} : ligne de 400 caractères au plus`);
      checkIcon(at, entry?.icon, true);
    }
  }
}

/** Gabarits ajoutés en V4 dans render-images.mjs : champs attendus par le rendu, pictogrammes et lieux connus. */
const LAYOUTS = {
  grid: (at, image) => {
    const items = image.items ?? [];
    if (items.length < 2 || items.length > 6) fail(at, 'une grille compte 2 à 6 pictogrammes');
    for (const cell of items) {
      checkIcon(at, cell.icon);
      sized(at, cell.label, 1, 32, 'une étiquette');
    }
  },
  single: (at, image) => checkIcon(at, image.icon),
  scene: (at, image) => {
    if (!SETTINGS.has(image.setting)) fail(at, `lieu « ${image.setting} » inconnu`);
    if ((image.people ?? []).length > 3) fail(at, 'trois personnes au plus');
    for (const person of image.people ?? []) {
      sized(at, person.name, 1, 20, 'le nom');
      if (person.say !== undefined) sized(at, person.say, 1, 32, 'une bulle');
    }
    if ((image.items ?? []).length > 4) fail(at, 'quatre objets au plus');
    for (const icon of image.items ?? []) checkIcon(at, icon);
  },
  document: (at, image) => {
    checkPaper(at, image);
    if (![image.meta, image.intro, image.rows, image.lines].some((list) => list?.length)) fail(at, 'un document a au moins une ligne');
  },
  cards: (at, image) => {
    if (!Array.isArray(image.cards) || image.cards.length < 2 || image.cards.length > 4) fail(at, '2 à 4 cartes');
    for (const card of image.cards ?? []) checkPaper(at, card);
  },
  form: (at, image) => {
    checkPaper(at, image);
    if (!Array.isArray(image.fields) || image.fields.length < 1 || image.fields.length > 12) fail(at, '1 à 12 champs');
    for (const field of image.fields ?? []) {
      if (!isText(field.label, 60)) fail(at, 'libellé de champ de 60 caractères au plus');
      if (field.value !== undefined && field.value !== null && typeof field.value !== 'string') fail(at, 'valeur de champ : texte');
    }
  },
  table: (at, image) => {
    checkPaper(at, { ...image, rows: undefined });
    if (!Array.isArray(image.rows) || image.rows.length < 1 || image.rows.length > 10) fail(at, '1 à 10 lignes de tableau');
    const width = image.columns?.length ?? image.rows?.[0]?.length;
    for (const row of image.rows ?? []) if (!Array.isArray(row) || row.length !== width || !row.every((cell) => typeof cell === 'string')) fail(at, `lignes de ${width} cellules`);
    for (const index of image.highlight ?? []) if (!Number.isInteger(index) || index < 0 || index >= (image.rows ?? []).length) fail(at, `ligne mise en avant ${index} inexistante`);
    if (image.rowIcons) {
      if (image.rowIcons.length !== (image.rows ?? []).length) fail(at, 'un pictogramme par ligne (rowIcons)');
      for (const icon of image.rowIcons) checkIcon(at, icon);
    }
  },
  messages: (at, image) => {
    checkPaper(at, image);
    if (!Array.isArray(image.messages) || image.messages.length < 1 || image.messages.length > 8) fail(at, '1 à 8 messages');
    for (const message of image.messages ?? []) {
      if (!isText(message.text, 400)) fail(at, 'message de 400 caractères au plus');
      if (message.side !== undefined && !['left', 'right'].includes(message.side)) fail(at, 'côté left ou right');
    }
  },
  receipt: (at, image) => {
    if (!isText(image.title, 80)) fail(at, 'un ticket de caisse a un titre');
    if (!Array.isArray(image.lines) || image.lines.length < 1 || image.lines.length > 10
        || !image.lines.every((line) => Array.isArray(line) && line.length === 2 && line.every((cell) => isText(cell, 80)))) {
      fail(at, '1 à 10 lignes [article, montant]');
    }
    if (!Array.isArray(image.total) || image.total.length !== 2 || !image.total.every((cell) => isText(cell, 40))) fail(at, 'total [libellé, montant]');
    checkIcon(at, image.icon, true);
  },
  ticket: (at, image) => {
    checkPaper(at, image);
    if (!Array.isArray(image.fields) || image.fields.length < 1 || image.fields.length > 9
        || !image.fields.every((field) => Array.isArray(field) && field.length === 2 && field.every((cell) => isText(cell, 60)))) {
      fail(at, '1 à 9 champs [libellé, valeur]');
    }
  },
  clocks: (at, image) => {
    if (!Array.isArray(image.items) || image.items.length < 1 || image.items.length > 4) fail(at, '1 à 4 horloges');
    for (const item of image.items ?? []) {
      if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(item.time ?? '')) fail(at, `heure « ${item.time} » au format hh:mm`);
      if (!isText(item.label, 60)) fail(at, 'chaque horloge a une étiquette');
      checkIcon(at, item.icon, true);
    }
  },
  route: (at, image) => {
    if (!Array.isArray(image.steps) || image.steps.length < 2 || image.steps.length > 5) fail(at, '2 à 5 étapes');
    for (const step of image.steps ?? []) {
      checkIcon(at, step.icon);
      if (!isText(step.label, 60)) fail(at, 'chaque étape a une étiquette');
    }
    if ((image.links ?? []).length > Math.max(0, (image.steps ?? []).length - 1)) fail(at, 'une liaison de moins que d’étapes');
    for (const link of image.links ?? []) if (link) checkIcon(at, link.icon, true);
    checkIcon(at, image.noteIcon, true);
  },
  plan: (at, image) => {
    for (const street of image.streets ?? []) if (!Array.isArray(street.points) || street.points.length < 2 || !street.points.every(isPoint)) fail(at, 'rue : 2 points [x, y] ou plus');
    if (image.room !== undefined && !isRect(image.room)) fail(at, 'pièce [x, y, largeur, hauteur]');
    for (const piece of image.furniture ?? []) if (!isRect(piece.rect) || !isText(piece.label, 40)) fail(at, 'meuble : rect [x, y, l, h] et étiquette');
    for (const opening of image.openings ?? []) if (!isRect(opening.at)) fail(at, 'ouverture : at [x1, y1, x2, y2]');
    for (const arrow of [...(image.route ? [{ points: image.route }] : []), ...(image.arrows ?? [])]) {
      if (!Array.isArray(arrow.points) || arrow.points.length < 2 || !arrow.points.every(isPoint)) fail(at, 'trajet : 2 points [x, y] ou plus');
    }
    for (const label of image.labels ?? []) if (!isPoint(label.at) || !isText(label.text, 60)) fail(at, 'étiquette : at [x, y] et texte');
    for (const place of image.places ?? []) {
      checkIcon(at, place.icon);
      if (!isPoint(place.at)) fail(at, 'lieu : at [x, y]');
    }
    if (!(image.streets?.length || image.room || image.places?.length)) fail(at, 'un plan a des rues, une pièce ou des lieux');
  },
  words: (at, image) => {
    if (!Array.isArray(image.groups) || image.groups.length < 1 || image.groups.length > 6) fail(at, '1 à 6 groupes de mots');
    for (const group of image.groups ?? []) {
      if (!isText(group.title, 40)) fail(at, 'chaque groupe a un titre');
      if (!stringList(group.words, 1, 8, 60)) fail(at, '1 à 8 mots par groupe');
    }
  },
  letters: (at, image) => {
    if (!Array.isArray(image.rows) || image.rows.length < 1 || image.rows.length > 5) fail(at, '1 à 5 rangées de lettres');
    for (const row of image.rows ?? []) {
      const entries = typeof row === 'string' ? [...row].map((letter) => ({ letter })) : row;
      if (!Array.isArray(entries) || entries.length < 1 || entries.length > 12 || !entries.every((entry) => isText(entry?.letter, 4))) {
        fail(at, 'rangée de 1 à 12 lettres');
      }
    }
  },
  dates: (at, image) => {
    if (!Array.isArray(image.items) || image.items.length < 1 || image.items.length > 5) fail(at, '1 à 5 dates');
    for (const item of image.items ?? []) {
      if (!isText(item.month, 20) || !isText(String(item.day ?? ''), 4) || !isText(item.label, 60)) fail(at, 'date : mois, jour et étiquette');
    }
  },
  // Gabarits des niveaux B (plan §3.6) : article de presse, graphique en barres, fil de forum.
  article: (at, image) => {
    if (!isText(image.title, 120)) fail(at, 'un article a un titre (120 caractères au plus)');
    if (image.kicker !== undefined && !isText(image.kicker, 60)) fail(at, 'surtitre (kicker) de 60 caractères au plus');
    if (image.byline !== undefined && !isText(image.byline, 80)) fail(at, 'signature (byline) de 80 caractères au plus');
    if (image.lead !== undefined && !isText(image.lead, 300)) fail(at, 'chapeau (lead) de 300 caractères au plus');
    if (!stringList(image.paragraphs, 1, 3, 600)) fail(at, '1 à 3 paragraphes de 600 caractères au plus');
    checkIcon(at, image.icon, true);
  },
  chart: (at, image) => {
    if (!isText(image.title, 120)) fail(at, 'un graphique a un titre (120 caractères au plus)');
    if (!isText(image.unit, 20)) fail(at, 'unité (unit) de 20 caractères au plus');
    if (image.source !== undefined && !isText(image.source, 120)) fail(at, 'source de 120 caractères au plus');
    if (![undefined, 'bars', 'line'].includes(image.kind)) fail(at, `graphique « ${image.kind} » inconnu (bars ou line)`);
    if (image.kind === 'line') {
      // Courbes d'évolution (B2) : 2 à 10 dates, 1 à 3 courbes d'une valeur par date.
      const points = image.points ?? [];
      if (!stringList(points, 2, 10, 12)) fail(at, 'points : 2 à 10 dates ou étiquettes de 12 caractères au plus');
      const lines = image.lines ?? [];
      if (!Array.isArray(lines) || lines.length < 1 || lines.length > 3) fail(at, 'lines : 1 à 3 courbes { name, values }');
      for (const line of Array.isArray(lines) ? lines : []) {
        if (!isText(line?.name, 24)) fail(at, 'courbe : nom (name) de 24 caractères au plus');
        if (!Array.isArray(line?.values) || line.values.length !== points.length || !line.values.every(Number.isFinite)) {
          fail(at, `courbe « ${line?.name} » : une valeur par date (${points.length})`);
        }
      }
      if (image.highlight !== undefined && !(Number.isInteger(image.highlight) && image.highlight >= 0 && image.highlight < points.length)) {
        fail(at, `date mise en avant ${image.highlight} inexistante`);
      }
      if (image.bars !== undefined || image.series !== undefined) fail(at, 'une courbe n’a ni bars ni series');
      return;
    }
    if (image.series !== undefined) {
      // Barres groupées (B2) : 2 ou 3 séries (par exemple deux années), une valeur par série et par barre.
      if (!stringList(image.series, 2, 3, 20)) fail(at, 'series : 2 ou 3 noms de série de 20 caractères au plus');
      const width = Array.isArray(image.series) ? image.series.length : 0;
      const bars = image.bars ?? [];
      if (!Array.isArray(bars) || bars.length < 2 || bars.length > 6) fail(at, '2 à 6 groupes de barres');
      for (const bar of Array.isArray(bars) ? bars : []) {
        if (!isText(bar?.label, 30) || !Array.isArray(bar?.values) || bar.values.length !== width
            || !bar.values.every((value) => Number.isFinite(value) && value >= 0)) {
          fail(at, `groupe : étiquette (30 caractères) et ${width} valeurs positives (values)`);
        }
      }
      if (image.highlight !== undefined && !(Number.isInteger(image.highlight) && image.highlight >= 0 && image.highlight < bars.length)) {
        fail(at, `groupe mis en avant ${image.highlight} inexistant`);
      }
      return;
    }
    const bars = image.bars ?? [];
    if (!Array.isArray(bars) || bars.length < 2 || bars.length > 8) fail(at, '2 à 8 barres');
    for (const bar of Array.isArray(bars) ? bars : []) {
      if (!isText(bar?.label, 30) || !(Number.isFinite(bar?.value) && bar.value >= 0)) fail(at, 'barre : étiquette (30 caractères) et valeur positive');
    }
    if (image.highlight !== undefined && !(Number.isInteger(image.highlight) && image.highlight >= 0 && image.highlight < bars.length)) {
      fail(at, `barre mise en avant ${image.highlight} inexistante`);
    }
  },
  forum: (at, image) => {
    if (!isText(image.title, 120)) fail(at, 'un forum a un titre (120 caractères au plus)');
    if (!Array.isArray(image.posts) || image.posts.length < 1 || image.posts.length > 4) fail(at, '1 à 4 messages');
    for (const post of image.posts ?? []) {
      if (!isText(post?.author, 30)) fail(at, 'message : auteur de 30 caractères au plus');
      if (post?.date !== undefined && !isText(post.date, 20)) fail(at, 'message : date de 20 caractères au plus');
      if (!isText(post?.text, 400)) fail(at, 'message : texte de 400 caractères au plus');
    }
  },
};

function checkImage(at, image) {
  const layout = LAYOUTS[image.layout];
  if (!layout) {
    fail(at, `mise en page « ${image.layout} » inconnue (${Object.keys(LAYOUTS).join(', ')})`);
    return;
  }
  if (image.setting !== undefined && !SETTINGS.has(image.setting)) fail(at, `lieu « ${image.setting} » inconnu`);
  layout(at, image);
}

const registry = loadRegistry();
const sha256Of = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
let voicesFallbackNoted = false;

/**
 * Média téléchargé sous licence libre (« libre/… », plan §3.7) : crédit, licence de la liste blanche, URL de la source,
 * entrée du registre content/b/libre/registre.json de même empreinte et de même licence, sans personne identifiable.
 */
function checkLibre(at, item, file) {
  if (!text(item.credit) || text(item.credit).length < 5) fail(at, 'un média téléchargé indique son crédit (credit, 5 caractères au moins)');
  if (!LIBRE_LICENSES.has(item.license)) fail(at, `licence « ${item.license} » hors de la liste admise (${[...LIBRE_LICENSES].join(', ')})`);
  if (!/^https:\/\/\S+$/.test(text(item.sourceUrl))) fail(at, 'un média téléchargé indique l’adresse de sa source (sourceUrl, https://…)');
  const entry = registry.get(file);
  if (!entry) {
    fail(at, `${file} absent des registres (content/b/libre/registre.json, content/exercices/libre/registre.json)`);
    return;
  }
  if (entry.license !== item.license) fail(at, `licence « ${item.license} » différente de celle du registre (« ${entry.license} »)`);
  if (item.kind === 'image' && entry.persons === true) fail(at, `${file} : personne identifiable signalée dans le registre`);
  const source = sourceFile(file);
  if (existsSync(source) && entry.sha256 !== sha256Of(source)) fail(at, `${file} : empreinte différente de celle du registre`);
}

function checkMedia(where, media, keys, profile = NEUTRAL) {
  if (!Array.isArray(media)) {
    fail(where, 'media doit être une liste');
    return;
  }
  for (const item of media) {
    const at = `${where} › média ${item?.key}`;
    if (!ID.test(item?.key ?? '') || item.key.length > 64) fail(at, 'clé invalide');
    if (keys.has(item.key)) fail(at, 'clé déjà utilisée dans le niveau');
    keys.set(item.key, item);
    sized(at, item.title, 3, 120, 'le titre');
    if (item.credit !== undefined) sized(at, item.credit, 5, 200, 'le crédit (source)');
    if (item.license !== undefined) sized(at, item.license, 2, 120, 'la licence');
    const libre = item.native?.file ?? item.photo?.file;
    if (isLibre(libre)) checkLibre(at, item, libre);
    else if (item.sourceUrl !== undefined && !/^https:\/\/\S+$/.test(text(item.sourceUrl))) fail(at, 'sourceUrl : adresse https://…');
    if (item.kind === 'audio') {
      if (item.segments !== undefined && typeof item.segments !== 'boolean') fail(at, 'segments : true ou false');
      if (item.native) {
        // Enregistrement repris d'une ressource libre : le MP3 préparé est versionné, la source peut manquer en CI.
        // En V4, le MP3 d'origine de la V2 de référence (content/base/de/media/audio) sert de source au son ralenti.
        if (!text(item.native.file)) fail(at, 'un enregistrement natif indique son fichier source');
        else if (!existsSync(sourceFile(item.native.file)) && !mediaFile('audio', `${item.key}.mp3`)
            && !existsSync(join(baseAudioDir, `${item.v3SourceKey ?? item.key}.mp3`))) {
          fail(at, `fichier source ${item.native.file} introuvable et son non préparé`);
        }
        const clip = item.native.clip;
        if (clip !== undefined && (!Array.isArray(clip) || clip.length !== 2 || !(clip[0] >= 0) || !(clip[1] > clip[0])
            || clip[1] - clip[0] > profile.nativeSeconds)) {
          fail(at, `extrait [début, fin] en secondes, ${profile.nativeSeconds / 60} minutes au plus`);
        }
        sized(at, item.transcript, 3, 12000, 'la transcription');
        continue;
      }
      if (!Array.isArray(item.script) || !item.script.some((line) => text(line.text))) {
        fail(at, 'un son de synthèse a un script');
        continue;
      }
      let characters = 0;
      for (const line of item.script) {
        if ('pause' in line) {
          if (typeof line.pause !== 'number' || line.pause < 0.3 || line.pause > 3) fail(at, 'pause de 0,3 à 3 secondes');
          continue;
        }
        if (!VOICES.has(line.voice)) fail(at, `voix « ${line.voice} » inconnue`);
        else if (!voicesConfigured && !BASE_VOICE_NAMES.has(line.voice) && !voicesFallbackNoted) {
          voicesFallbackNoted = true;
          warn(at, `voix « ${line.voice} » : infra/content/tts/voices.json absent, synthèse provisoire par les voix de base`);
        }
        sized(at, line.text, 1, 400, 'une réplique');
        if (line.say !== undefined) sized(at, line.say, 1, 400, 'la prononciation imposée (say)');
        if (line.name !== undefined) sized(at, line.name, 1, 20, 'le nom du locuteur');
        if (/[«»]|\bfrançais\b/i.test(line.text ?? '')) warn(at, 'le son ne doit contenir que de l’allemand');
        characters += text(line.text).length;
      }
      if (characters > profile.synthCharacters) fail(at, `son trop long (${number(profile.synthCharacters)} caractères au plus)`);
      // La transcription envoyée à la médiathèque (répliques précédées du nom du locuteur) : 12 000 caractères au plus.
      if (transcriptOf(item).length > 12000) fail(at, 'transcription de plus de 12 000 caractères (limite de la médiathèque)');
    } else if (item.kind === 'image') {
      sized(at, item.alt, 10, 300, 'le texte alternatif');
      const image = item.image ?? {};
      if (item.photo) {
        // Photo ou dessin repris d'un manuel ou téléchargé sous licence libre, recadrage facultatif [x, y, largeur, hauteur].
        if (!text(item.photo.file)) fail(at, 'une image reprise indique son fichier source');
        else if (!existsSync(sourceFile(item.photo.file)) && !mediaFile('images', `${item.key}.jpg`)) {
          fail(at, `fichier source ${item.photo.file} introuvable et image non préparée`);
        }
        const crop = item.photo.crop;
        if (crop !== undefined && (!Array.isArray(crop) || crop.length !== 4 || crop.some((value) => !(value >= 0 && value <= 1))
            || crop[0] + crop[2] > 1.0001 || crop[1] + crop[3] > 1.0001 || crop[2] < 0.1 || crop[3] < 0.1)) {
          fail(at, 'recadrage [x, y, largeur, hauteur] en fractions de l’image');
        }
        if (item.image) fail(at, 'une image est soit reprise (photo), soit composée (image)');
      } else {
        // Illustration composée : vignettes, image seule, scène et gabarits V4 de render-images.mjs.
        checkImage(at, image);
      }
    } else {
      fail(at, 'kind audio ou image attendu');
    }
  }
}

function checkPlacements(where, placements, questions, keys, used) {
  for (const placement of placements ?? []) {
    const at = `${where} › support ${placement?.media}`;
    const media = keys.get(placement?.media);
    if (!media) {
      fail(at, 'média inconnu');
      continue;
    }
    used.add(placement.media);
    if ((placement.usage === 'audio') !== (media.kind === 'audio') || !['audio', 'illustration'].includes(placement.usage)) {
      fail(at, 'usage audio pour un son, illustration pour une image');
    }
    if (!VISIBILITY.has(placement.transcriptVisibility ?? 'hidden')) fail(at, 'transcriptVisibility invalide');
    if (placement.usage === 'illustration' && !placement.decorative) sized(at, placement.alt ?? media.alt, 10, 300, 'le texte alternatif');
    if (placement.caption) sized(at, placement.caption, 1, 300, 'la légende');
    if (placement.questionId) {
      const question = (questions ?? []).find((item) => item.id === placement.questionId);
      if (!question) fail(at, `question « ${placement.questionId} » inconnue`);
      else if (placement.optionId && !(question.options ?? []).some((option) => option.id === placement.optionId)) {
        fail(at, `choix « ${placement.optionId} » inconnu`);
      }
    } else if (placement.optionId) {
      fail(at, 'un choix illustré indique aussi sa question');
    }
  }
}

// Une activité ne renvoie plus à un corrigé séparé : la correction s'affiche après la remise de l'exercice.
const ANNOUNCES_CORRECTION = /activité suivante|\b(?:le|un|du|au|ce|les|des|aux)\s+corrigés?(?!\p{L})|^\s*corrigés?(?!\p{L})/imu;
// Consignes à faire hors de l'application (papier, cartes, partenaire) ; « cahier » seul peut traduire das Heft.
const OFF_APP = /\btracez|\bdessinez|sur une (?:feuille|fiche papier)|(?:dans|sur|à) (?:votre|ton|un|le|son) cahier|\bcartons\b|\bpartenaire/i;
// Équivalents allemands (B2) : prise de notes sur papier, travail à deux ou en groupe.
const GERMAN_OFF_APP = /\bNotieren Sie\b|\bnotiere\b|auf (?:einem|einen|ein) (?:Blatt|Zettel)|\bin (?:Ihr|Ihrem|dein|deinem) Heft\b|\bmit (?:Ihrem|Ihrer|deinem|deiner) (?:Partner|Partnerin|Nachbarn|Nachbarin|Lernpartner|Lernpartnerin|Gruppe)\b|\b(?:Partner|Gruppen)arbeit\b|\bzu zweit\b|\bin (?:der|Ihrer) Gruppe\b/i;
// Durées conseillées par type d'activité (EVO-041) : profil du niveau (V4 : leçon 10–15, exercice 8–12, répétition 8–10,
// mission 15–20 minutes ; niveaux B : leçon 6–15, exercice 8–20, répétition 8–10, mission 20–30).

/**
 * Grille de critères d'une mission (format 5, plan §2.2) : 6 critères au plus, identifiants uniques, libellés de 3 à 200
 * caractères, 1 à 20 points. Obligatoire aux niveaux B : 4 ou 5 critères pour 20 points (prononciation à l'oral).
 */
function checkCriteria(at, mission, profile, enforced) {
  const criteria = mission.criteria;
  if (criteria === undefined || criteria === null) {
    if (profile.missions.criteria === 'required') need(at, 'grille de critères manquante (criteria : GRIDS de content/b/lib.mjs)', enforced);
    return;
  }
  if (!Array.isArray(criteria) || criteria.length > 6) {
    fail(at, 'criteria : 6 critères au plus');
    return;
  }
  const ids = new Set();
  for (const criterion of criteria) {
    if (!ID.test(criterion?.id ?? '') || ids.has(criterion.id)) fail(at, `critère « ${criterion?.id} » invalide ou en double`);
    ids.add(criterion?.id);
    sized(at, criterion?.label, 3, 200, 'le libellé du critère');
    if (!Number.isInteger(criterion?.maxPoints) || criterion.maxPoints < 1 || criterion.maxPoints > 20) fail(at, `critère ${criterion?.id} : points de 1 à 20`);
  }
  if (profile.language === 'de') {
    const french = criteria.filter((criterion) => looksFrench(germanPart(criterion?.label))).map((criterion) => criterion?.id);
    if (french.length) need(at, `critère en français (${listed(french)}) : au B2, libellés allemands avec aide [fr?] (GRIDS.b2 de content/b/lib.mjs)`, enforced);
  }
  if (profile.foldAdvised?.mission) {
    const bare = criteria.filter((criterion) => !/ \[fr\?\] /.test(criterion?.label ?? '')).map((criterion) => criterion?.id);
    if (bare.length) warn(at, `critère sans aide française repliée (« … [fr?] … ») conseillée : ${listed(bare)}`);
  }
  if (profile.missions.criteria !== 'required') return;
  const total = criteria.reduce((sum, criterion) => sum + (Number.isInteger(criterion?.maxPoints) ? criterion.maxPoints : 0), 0);
  // Banques (format 6) : 3 à 5 critères (profil missions.criteriaCount) ; cours B : 4 (écrit) ou 5 (oral).
  const count = profile.missions.criteriaCount;
  if (count && (criteria.length < count[0] || criteria.length > count[1])) {
    need(at, `grille de ${count[0]} à ${count[1]} critères attendue (actuellement ${criteria.length})`, enforced);
  } else if (!count && (criteria.length < 4 || criteria.length > 5)) need(at, `grille de 4 critères (écrit) ou 5 (oral) attendue (actuellement ${criteria.length})`, enforced);
  if (total !== 20) need(at, `grille notée sur 20 points (actuellement ${total})`, enforced);
  if (mission.oral && !mission.written && !ids.has('aussprache')) warn(at, 'grille d’oral sans critère de prononciation (aussprache)');
}

/** Mission (format 4) : parties orale et écrite, liste de vérification et compétences cohérentes ; bornes du niveau. */
function checkMission(at, activity, enforced, profile = NEUTRAL) {
  const mission = activity.mission;
  if (!mission || typeof mission !== 'object') {
    fail(at, 'une activité mission décrit sa mission (oral, written, checklist)');
    return;
  }
  const bounds = profile.missions;
  if (!mission.oral && !mission.written) fail(at, 'une mission a une partie orale, une partie écrite ou les deux');
  if (mission.oral) {
    sized(at, mission.oral.prompt, 10, 1000, 'la consigne orale');
    const [low, high] = bounds.oralSeconds;
    if (!Number.isInteger(mission.oral.maxSeconds) || mission.oral.maxSeconds < low || mission.oral.maxSeconds > high) {
      fail(at, `durée d’enregistrement (maxSeconds) de ${low} à ${high} secondes`);
    }
  }
  if (mission.written) {
    sized(at, mission.written.prompt, 10, 1000, 'la consigne écrite');
    const [fewest, most] = bounds.maxChars;
    if (!Number.isInteger(mission.written.maxChars) || mission.written.maxChars < fewest || mission.written.maxChars > most) {
      fail(at, `texte (maxChars) de ${number(fewest)} à ${number(most)} caractères`);
    }
    const [low, high] = bounds.minWords;
    if (!Number.isInteger(mission.written.minWords) || mission.written.minWords < low || mission.written.minWords > high) {
      fail(at, `nombre minimal de mots (minWords) de ${low} à ${high}`);
    }
    if (mission.written.minWords * 4 > mission.written.maxChars) warn(at, 'minWords difficile à tenir dans maxChars');
  }
  checkCriteria(at, mission, profile, enforced);
  if (!stringList(mission.checklist, 2, 6, 160) || mission.checklist.some((item) => item.trim().length < 3)) {
    fail(at, '2 à 6 points de vérification de 160 caractères au plus');
  }
  if (profile.foldAdvised?.mission) {
    // B2 : tâche et liste de vérification en allemand, aide française repliée ; la liste reprend les objectifs « Ich kann … ».
    const prompts = [['écrite', mission.written?.prompt], ['orale', mission.oral?.prompt]]
      .filter(([, prompt]) => typeof prompt === 'string' && !/ \[fr\?\] |^\[fr\?\] /m.test(prompt)).map(([label]) => label);
    if (prompts.length) warn(at, `consigne ${prompts.join(' et ')} sans aide française repliée (« … [fr?] … ») conseillée`);
    const items = Array.isArray(mission.checklist) ? mission.checklist : [];
    const bare = items.filter((item) => typeof item === 'string' && !/ \[fr\?\] /.test(item)).length;
    if (bare) warn(at, `${bare} point(s) de la liste de vérification sans aide française repliée (« … [fr?] … ») conseillée`);
    const french = items.filter((item) => looksFrench(germanPart(item)));
    if (french.length) warn(at, `liste de vérification en français (« ${clipText(text(french[0]), 50)} ») : au B2, en allemand avec aide [fr?]`);
  }
  const competences = activity.competences ?? [];
  if (mission.oral && !competences.includes('expression-orale')) fail(at, 'une partie orale implique la compétence expression-orale');
  if (mission.written && !competences.includes('expression-ecrite')) fail(at, 'une partie écrite implique la compétence expression-ecrite');
  if (!mission.oral && competences.includes('expression-orale')) fail(at, 'expression-orale sans partie orale');
  if (!mission.written && competences.includes('expression-ecrite')) fail(at, 'expression-ecrite sans partie écrite');
  if ((activity.questions ?? []).length) fail(at, 'une mission n’a pas de questions');
  if (activity.draft) need(at, `mission provisoire (${activity.draft})`, enforced);
}

/** Vocabulaire du module (format 4) : champs, article et majuscule des noms, référence au son du lexique. */
function checkVocabulary(where, module, keys, enforced, used, profile = NEUTRAL) {
  const entries = module.vocabulary;
  if (!Array.isArray(entries)) {
    fail(where, 'vocabulary : liste attendue');
    return;
  }
  const sizes = profile.vocabulary;
  const [min, max] = profile.soundModules.includes(module.id) ? sizes.sound : isAtelier(module.id) ? sizes.atelier : sizes.theme;
  if (entries.length < min || entries.length > max) need(where, `vocabulaire de ${min} à ${max} entrées (actuellement ${entries.length})`, enforced);
  const ids = new Set();
  for (const entry of entries) {
    const at = `${where} › vocabulaire ${entry?.id ?? entry?.word}`;
    if (!ID.test(entry?.id ?? '') || entry.id.length > 64 || ids.has(entry.id)) fail(at, 'identifiant invalide ou en double');
    ids.add(entry?.id);
    sized(at, entry?.word, 1, 80, 'le mot');
    sized(at, entry?.translation, 1, 160, 'la traduction');
    if (entry?.translationEn !== null && entry?.translationEn !== undefined) sized(at, entry.translationEn, 1, 160, 'la traduction anglaise');
    if (!PARTS_OF_SPEECH.has(entry?.partOfSpeech)) fail(at, `nature « ${entry?.partOfSpeech} » inconnue (${[...PARTS_OF_SPEECH].join(', ')})`);
    if (![null, 'der', 'die', 'das'].includes(entry?.article ?? null)) fail(at, 'article der, die, das ou null');
    if (entry?.plural !== null && entry?.plural !== undefined) sized(at, entry.plural, 1, 80, 'le pluriel');
    if (entry?.note !== null && entry?.note !== undefined) sized(at, entry.note, 1, 120, 'la note');
    if (entry?.partOfSpeech === 'noun') {
      if (!entry.article && !/pluriel/i.test(entry.note ?? '')) fail(at, 'un nom a son article (sauf note « toujours au pluriel »)');
      if (!/^\p{Lu}/u.test(text(entry.word))) fail(at, 'un nom commence par une majuscule');
    } else if (entry?.article) {
      fail(at, 'seul un nom a un article');
    }
    transliterated(at, entry?.word);
    if (entry?.example === null || entry?.example === undefined) warn(at, 'exemple manquant');
    else {
      sized(at, entry.example, 3, 300, 'l’exemple');
      const example = text(entry.example).toLowerCase();
      const word = text(entry.word).toLowerCase().replace(/^(sich|der|die|das)\s+/, '');
      // Verbe séparable (note « séparable : an|fangen ») : la particule ou la base suffit (« Der Kurs fängt an »).
      const separable = /(\p{L}+)\|(\p{L}+)/u.exec(entry.note ?? '')?.slice(1) ?? [];
      const stems = [word, word.replace(/(en|n|e)$/, ''), text(entry.plural).toLowerCase(), ...word.split(/[|\s]+/),
        ...separable.map((part) => part.toLowerCase())].filter((stem) => stem.length >= 3);
      if (!stems.some((stem) => example.includes(stem))) warn(at, `l’exemple ne contient pas « ${entry.word} »`);
    }
    const audio = entry?.audio;
    const media = audio && keys.get(audio.media);
    if (!audio || !media) fail(at, 'référence audio { media, line } vers le son du lexique attendue');
    else {
      if (media.kind !== 'audio' || media.segments !== true) fail(at, `le son ${audio.media} doit être un son à segments (segments: true)`);
      if (!Number.isInteger(audio.line) || audio.line < 0 || audio.line >= spokenLines(media).length) fail(at, `ligne ${audio.line} absente du son ${audio.media}`);
      used.add(audio.media);
    }
  }
}

// --- Longueurs des documents des niveaux B (profil : reading, listening) ------------------------------------------------
const DOCUMENT_ASIDE = /^(?:STRATEGIE|AUFGABE|TIPP|HINWEIS|MERKE|ZUM MERKEN|ACHTUNG|SITUATION|REGEL)(?!\p{L})/u;
const DOCUMENT_INSTRUCTION = /^(?:Lesen|Hören|Schreiben|Sprechen|Ergänzen|Ordnen|Markieren|Wählen|Notieren|Beantworten|Verbinden|Vergleichen|Bilden|Erzählen|Begründen|Fassen|Achten|Sehen|Lösen|Unterstreichen|Antworten|Reagieren|Überlegen|Suchen|Überfliegen)\s+Sie\b/;
/**
 * Mots du document d'une description : hors consignes (ligne de consigne, ligne glosée ou suivie de sa glose), hors
 * encadrés (STRATEGIE, TIPP…) et intertitres en capitales. Sur le B1 livré : 269 à 388 mots pour les textes de 250 à 400.
 */
function documentWords(description) {
  let count = 0;
  for (const block of String(description ?? '').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    if (DOCUMENT_ASIDE.test(lines[0].trim())) continue;
    lines.forEach((line, index) => {
      const value = line.trim();
      if (!value || hasMarker(value) || DOCUMENT_INSTRUCTION.test(value)) return;
      if (index + 1 < lines.length && /^\[fr\??\] /.test(lines[index + 1])) return;
      if (value.length < 80 && /^[\p{Lu}\d\s:–—?!.,()/-]+$/u.test(value)) return;
      count += wordCount(value);
    });
  }
  return count;
}
const manifests = new Map();
/** Manifeste des sons générés : celui du dossier contrôlé, sinon celui de content/de/media. */
function manifestEntry(key) {
  for (const directory of [join(mediaRoot, 'audio'), join(root, 'content/de/media/audio')]) {
    if (!manifests.has(directory)) manifests.set(directory, audioManifest(directory));
    const entry = manifests.get(directory)[key];
    if (entry?.seconds) return entry;
  }
  return null;
}
/**
 * Durée d'un son en secondes : manifeste audio, sinon extrait natif [début, fin], sinon estimation d'après le script
 * (B1 livré : 16 à 18 caractères prononcés par seconde, 0,27 s entre deux répliques, pauses du script).
 */
function soundSeconds(media) {
  const entry = manifestEntry(media.key);
  if (entry) return { seconds: entry.seconds, estimated: false };
  const clip = media.native?.clip;
  if (media.native) return Array.isArray(clip) && clip.length === 2 ? { seconds: clip[1] - clip[0], estimated: false } : null;
  if (!Array.isArray(media.script)) return null;
  const seconds = media.script.reduce((total, line) => total + ('pause' in line ? Number(line.pause) || 0
    : text(line.text).length / 17 + 0.27), 0);
  return { seconds, estimated: true };
}
/** Longueur hors de la fourchette : avertissement ; hors de 80 % du minimum à 120 % du maximum : règle de complétude. */
function lengthRule(at, value, [low, high], message, enforced) {
  if (value >= low && value <= high) return;
  if (value < low * 0.8 || value > high * 1.2) need(at, message, enforced);
  else warn(at, message);
}
const suffixOf = (id, suffixes) => suffixes.find((suffix) => id.endsWith(suffix));

/**
 * Règles propres aux niveaux B d'une activité (profil) : langue du titre, aide repliée des leçons de règle, longueur du
 * texte principal et de l'écoute principale, prise de notes longue, questions d'inférence.
 */
function checkActivityB(at, activity, profile, keys, enforced) {
  const id = activity.id ?? '';
  const questions = activity.questions ?? [];
  if (profile.language === 'de') {
    const title = text(activity.title);
    if (FRENCH_TITLE.test(title)) {
      need(at, `titre en français (« ${clipText(title, 50)} ») : au B2, titre allemand (« Verstehen: … », « Üben: … », « Prüfen: … », « Mission: … »)`, enforced);
    } else if (looksFrench(title)) warn(at, `titre en français ? (« ${clipText(title, 50)} ») : au B2, titre allemand`);
  }
  if (profile.foldAdvised && suffixOf(id, profile.foldAdvised.lessons ?? []) && !/(?:^| )\[fr\?\] /m.test(activity.lesson?.description ?? '')) {
    warn(at, 'règle sans aide française repliée ([fr?]) conseillée');
  }
  if (profile.reading && suffixOf(id, profile.reading.suffixes)) {
    const count = documentWords(activity.lesson?.description);
    const [low, high] = profile.reading.words;
    lengthRule(at, count, [low, high], `texte d’environ ${count} mots hors consignes : ${low} à ${high} attendus à ce niveau`, enforced);
  }
  const listening = profile.listening ? suffixOf(id, Object.keys(profile.listening)) : null;
  if (listening) {
    const sounds = (activity.placements ?? []).filter((placement) => placement.usage === 'audio' && !placement.questionId)
      .map((placement) => keys.get(placement.media)).filter(Boolean).map(soundSeconds);
    if (sounds.length && sounds.every(Boolean)) {
      const seconds = Math.round(sounds.reduce((total, sound) => total + sound.seconds, 0));
      const [low, high] = profile.listening[listening];
      const how = sounds.some((sound) => sound.estimated) ? 'estimée d’après le script' : 'mesurée';
      lengthRule(at, seconds, [low, high], `écoute de ${seconds} s (${how}) : ${low} à ${high} s attendues à ce niveau`, enforced);
    }
  }
  const notes = profile.noteTaking;
  if (notes && id.endsWith(notes.suffix)) {
    const [fewest, most] = notes.blanks;
    const found = questions.filter((question) => question.type === 'fill' && (question.blanks ?? []).length >= fewest
      && (question.blanks ?? []).length <= most).length;
    if (found < notes.fills) warn(at, `prise de notes : ${notes.fills} questions fill de ${fewest} à ${most} trous conseillées (actuellement ${found})`);
  }
  const inference = profile.inference;
  if (inference && id.endsWith(inference.suffix)) {
    const found = questions.filter((question) => questionType(question) === 'choice' && (question.options ?? []).length === 4).length;
    if (found < inference.fourOptions) {
      warn(at, `inférence et points de vue : ${inference.fourOptions} questions à choix à 4 options conseillées (actuellement ${found})`);
    }
  }
}

function checkModule(file, module, context) {
  const where = basename(file);
  const format = context.format ?? 3;
  const profile = context.profile ?? NEUTRAL;
  // Complétude exigée pour un module doté d'une couche (V4) ou construit d'une source native (niveaux B, build-b.mjs).
  const enforced = Boolean(module.layer);
  if (!ID.test(module.id ?? '') || module.id.length > 40) fail(where, 'identifiant de module invalide');
  if (context.moduleIds.has(module.id)) fail(where, `module « ${module.id} » en double`);
  sized(where, module.title, 3, 120, 'le titre');
  if (format >= 5 && profile.language === 'de' && (FRENCH_TITLE.test(text(module.title)) || looksFrench(module.title))) {
    warn(where, `titre de module en français ? (« ${clipText(text(module.title), 50)} ») : au B2, titre allemand`);
  }
  sized(where, module.objective, 10, 500, 'l’objectif');
  if (!Array.isArray(module.sources) || module.sources.length === 0) fail(where, 'indiquer au moins une source');
  for (const prerequisite of module.prerequisites ?? []) {
    if (!context.moduleIds.has(prerequisite)) fail(where, `prérequis « ${prerequisite} » : un module précédent du niveau est attendu`);
  }
  checkMedia(where, module.media, context.keys, profile);
  checkMarkers(where, module, { format, profile, scope: 'module' });
  const activities = module.activities ?? [];
  const [minActivities, maxActivities] = format >= 4 ? profile.activities : [5, 12];
  if (activities.length < minActivities || activities.length > maxActivities) fail(where, `${minActivities} à ${maxActivities} activités attendues`);
  let minutes = 0;
  const used = new Set();
  const kinds = format >= 4 ? ['lesson', 'exercise', 'mission'] : ['lesson', 'exercise'];
  const [shortest, longest] = profile.activityMinutes;
  const [fewestCharacters, mostCharacters] = profile.description;
  for (const activity of activities) {
    const at = `${where} › ${activity?.id}`;
    if (!ID.test(activity?.id ?? '') || activity.id.length > 40 || !activity.id.startsWith(`${module.id}-`)
        || activity.id.startsWith('revision-')) {
      fail(at, `identifiant invalide : préfixe « ${module.id}- », 40 caractères au plus`);
    }
    if (context.activityIds.has(activity.id)) fail(at, 'identifiant d’activité en double dans le niveau');
    context.activityIds.add(activity.id);
    if (!kinds.includes(activity.kind)) fail(at, `kind ${kinds.join(', ')} attendu`);
    sized(at, activity.title, 3, 120, 'le titre');
    if (!Number.isInteger(activity.estimatedMinutes) || activity.estimatedMinutes < shortest || activity.estimatedMinutes > longest) {
      fail(at, `durée de ${shortest} à ${longest} minutes`);
    }
    minutes += activity.estimatedMinutes ?? 0;
    if (!Array.isArray(activity.competences) || activity.competences.length === 0
        || activity.competences.some((competence) => !COMPETENCES.includes(competence))) {
      fail(at, 'compétences invalides');
    }
    for (const competence of activity.competences ?? []) context.coverage[competence] = (context.coverage[competence] ?? 0) + 1;
    const lesson = activity.lesson ?? {};
    sized(at, lesson.title, 3, 120, 'le titre de la leçon');
    sized(at, lesson.description, fewestCharacters, mostCharacters, 'le texte affiché');
    const questions = activity.questions ?? [];
    if (activity.kind === 'exercise') {
      checkQuestions(at, questions, format >= 4
        ? { min: profile.questions[0], max: profile.questions[1], typed: true, format, enforced, profile, activityId: activity.id ?? '' }
        : { min: 4, max: 8 });
      context.questions += questions.length;
    } else if (questions.length > 0) {
      fail(at, activity.kind === 'mission' ? 'une mission n’a pas de questions' : 'une leçon n’a pas de questions');
    }
    if (format >= 4) {
      if (activity.id.endsWith('-correction')) fail(at, 'activité de correction séparée : la correction s’affiche après la remise de l’exercice');
      const shown = `${activity.title ?? ''}\n${lesson.title ?? ''}\n${lesson.description ?? ''}`;
      const announce = ANNOUNCES_CORRECTION.exec(shown);
      if (announce) fail(at, `le texte annonce un corrigé (« ${announce[0].trim()} ») : la correction s’affiche après la remise`);
      const offApp = OFF_APP.exec(`${lesson.description ?? ''}\n${JSON.stringify(activity.mission ?? '')}`);
      if (offApp && activity.kind !== 'exercise') warn(at, `consigne hors application (« ${offApp[0]} ») : à réécrire pour l’application`);
      if (profile.language === 'de') {
        // Consignes allemandes du B2 (description, énoncés, missions) : rien à faire sur papier ni avec un partenaire.
        // Dans une description, seules les lignes de consigne comptent (glosées ou « … Sie ») : le document peut dire « zu zweit ».
        const instructionLines = String(lesson.description ?? '').split('\n')
          .filter((line) => hasMarker(line) || DOCUMENT_INSTRUCTION.test(line.trim()));
        const shown = [...instructionLines, ...questions.map((question) => question.prompt), activity.mission?.oral?.prompt,
          activity.mission?.written?.prompt, ...(activity.mission?.checklist ?? [])].map(germanPart).join('\n');
        const german = GERMAN_OFF_APP.exec(shown);
        if (german) need(at, `consigne hors application (« ${german[0]} ») : « Überlegen Sie sich Stichwörter », « Achten Sie auf … »`, enforced);
      }
      if (activity.kind === 'mission') checkMission(at, activity, enforced, profile);
      else if (activity.mission !== undefined && activity.mission !== null) fail(at, 'seule une activité mission porte une mission');
      const speakOnly = activity.kind === 'exercise' && questions.length && questions.every((question) => question.type === 'speak');
      const [low, high] = profile.durations[speakOnly ? 'speak' : activity.kind] ?? [5, 20];
      if (enforced && (activity.estimatedMinutes < low || activity.estimatedMinutes > high)) {
        warn(at, `durée conseillée de ${low} à ${high} minutes (actuellement ${activity.estimatedMinutes})`);
      }
      checkQuestionSupports(at, activity);
    }
    if (format >= 5) checkActivityB(at, activity, profile, context.keys, enforced);
    checkPlacements(at, activity.placements, activity.questions, context.keys, used);
    const audio = (activity.placements ?? []).filter((placement) => placement.usage === 'audio');
    if (activity.competences?.includes('ecoute') && audio.length === 0) fail(at, 'une activité d’écoute a un son');
    const speakSupports = new Set(questions.filter((question) => question.type === 'speak').map((question) => question.id));
    if (activity.kind === 'exercise' && activity.competences?.includes('ecoute')
        && audio.some((placement) => placement.transcriptVisibility === 'on_demand' && !speakSupports.has(placement.questionId))) {
      warn(at, 'la transcription d’un exercice d’écoute s’affiche plutôt après la réponse (after_answer)');
    }
  }
  const [fewestMinutes, mostMinutes] = profile.moduleMinutes;
  if (minutes < fewestMinutes || minutes > mostMinutes) fail(where, `durée du module : ${fewestMinutes} à ${mostMinutes} minutes (actuellement ${minutes})`);
  if (format >= 4) {
    checkVocabulary(where, module, context.keys, enforced, used, profile);
    checkModuleCompleteness(where, module, context, enforced);
  }
  for (const item of module.media ?? []) if (!used.has(item.key)) fail(`${where} › média ${item.key}`, 'jamais utilisé');
  context.minutes += minutes;
  context.moduleIds.add(module.id);
  context.activities += activities.length;
}

/** Sons des questions dictation et speak : un son rattaché à la question, sans autre transcription consultable. */
function checkQuestionSupports(at, activity) {
  const placements = activity.placements ?? [];
  for (const question of activity.questions ?? []) {
    if (!['dictation', 'speak'].includes(question.type)) continue;
    const sounds = placements.filter((placement) => placement.questionId === question.id && placement.usage === 'audio');
    if (sounds.length !== 1) {
      fail(`${at} › question ${question.id}`, `un son rattaché à la question ${question.type} attendu (${sounds.length} trouvé)`);
      continue;
    }
    const visibility = sounds[0].transcriptVisibility ?? 'hidden';
    if (question.type === 'dictation' && !['after_answer', 'hidden'].includes(visibility)) {
      fail(`${at} › question ${question.id}`, 'la transcription d’une dictée reste masquée jusqu’à la réponse (after_answer ou hidden)');
    }
    if (question.type === 'speak' && visibility !== 'on_demand') warn(`${at} › question ${question.id}`, 'le modèle à répéter s’affiche à la demande (on_demand)');
  }
  if ((activity.questions ?? []).some((question) => question.type === 'dictation')) {
    const speak = new Set((activity.questions ?? []).filter((question) => question.type === 'speak').map((question) => question.id));
    const visible = placements.filter((placement) => placement.usage === 'audio' && placement.transcriptVisibility === 'on_demand'
      && !speak.has(placement.questionId));
    if (visible.length) fail(at, `une activité avec dictée n’affiche aucune autre transcription à la demande (${visible.map((item) => item.media).join(', ')})`);
  }
}

/**
 * Contenu attendu de chaque module (V4 §3.2, niveaux B §3.4) : exercices typés, répétition, dictées, illustration, grammaire,
 * et au format 5 le gabarit thème ou atelier, les deux missions de l'atelier et la place des bonnes réponses.
 */
function checkModuleCompleteness(where, module, context, enforced) {
  const profile = context.profile ?? NEUTRAL;
  const format = context.format ?? 3;
  const atelier = isAtelier(module.id);
  const inScope = (scope) => scope === 'all' || (scope === 'theme' && !atelier) || (scope === 'atelier' && atelier);
  const activities = module.activities ?? [];
  const exercises = activities.filter((activity) => activity.kind === 'exercise');
  const typedOf = (activity) => activity.questions.filter((question) => ['fill', 'order', 'match', 'dictation'].includes(question.type)).length;
  if (!exercises.some((activity) => typedOf(activity) >= 4)) {
    need(where, 'un exercice d’au moins 4 questions typées (fill, order, match ou dictation) attendu', enforced);
  }
  const drill = profile.speakDrill;
  if (drill?.suffix && inScope(drill.scope)) {
    // B2 : les répétitions sont dans une activité précise de l'atelier (-diskussion : choice et speak de 8 à 20 mots).
    const [low, high] = drill.count;
    const id = `${module.id}${drill.suffix}`;
    const speaks = (exercises.find((activity) => activity.id === id)?.questions ?? []).filter((question) => question.type === 'speak').length;
    if (speaks < low || speaks > high) need(where, `${id} : ${low} à ${high} questions speak attendues (actuellement ${speaks})`, enforced);
  } else if (drill && inScope(drill.scope)) {
    const [low, high] = drill.count;
    const found = exercises.some((activity) => {
      const speaks = activity.questions.filter((question) => question.type === 'speak').length;
      return drill.speakOnly ? activity.questions.length >= low && activity.questions.length <= high && speaks === activity.questions.length
        : speaks >= low && speaks <= high;
    });
    if (!found) {
      need(where, drill.speakOnly ? `un exercice « Répéter à voix haute » de ${low} à ${high} questions speak attendu`
        : `un exercice avec ${low} à ${high} questions speak attendu`, enforced);
    }
  }
  const dictations = exercises.flatMap((activity) => activity.questions).filter((question) => question.type === 'dictation').length;
  const rule = profile.dictations;
  const wantsDictation = Boolean(rule) && (rule.scope === 'from'
    ? context.dictationFrom !== undefined && context.moduleIndex >= context.dictationFrom : inScope(rule.scope));
  if (wantsDictation && (dictations < rule.count[0] || dictations > rule.count[1])) {
    need(where, `${rule.count[0]} à ${rule.count[1]} dictées attendues (actuellement ${dictations})`, enforced);
  }
  const illustrated = activities.some((activity) => (activity.placements ?? []).some((placement) =>
    placement.usage === 'illustration' && !placement.decorative));
  if (!illustrated) need(where, 'au moins une illustration non décorative attendue', enforced);
  const grammar = profile.grammar;
  if (grammar.by === 'title') {
    if (module.grammarFocus?.length && !exercises.some((activity) => grammar.pattern.test(activity.title ?? '') && activity.questions.length >= grammar.min)) {
      need(where, `module de grammaire (${module.grammarFocus.join(', ')}) : un exercice « S’entraîner : … » d’au moins ${grammar.min} questions attendu`, enforced);
    }
  } else if (inScope(grammar.scope ?? 'all')) {
    const id = `${module.id}${grammar.suffix}`;
    const practice = exercises.find((activity) => activity.id === id);
    if (!practice || practice.questions.length < grammar.min) need(where, `exercice ${id} d’au moins ${grammar.min} questions attendu (grammaire du module)`, enforced);
    if (!module.grammarFocus?.length) need(where, 'grammarFocus attendu dans un module thème (repères de grammaire)', enforced);
  }
  if (module.grammarFocus !== undefined && !stringList(module.grammarFocus, 0, 6, 40)) fail(where, 'grammarFocus : liste de repères courts');
  if (profile.template) {
    const part = atelier ? 'atelier' : 'thème';
    for (const [suffixes, kind] of profile.template[atelier ? 'atelier' : 'theme']) {
      const ids = [].concat(suffixes).map((suffix) => `${module.id}-${suffix}`);
      const found = activities.filter((activity) => ids.includes(activity.id));
      if (!found.length) need(where, `activité ${ids.join(' ou ')} du gabarit ${part} absente`, enforced);
      for (const activity of found) if (activity.kind !== kind) need(`${where} › ${activity.id}`, `activité de type ${kind} attendue (gabarit ${part})`, enforced);
    }
  }
  const missions = activities.filter((activity) => activity.kind === 'mission');
  const perAtelier = profile.missions.perAtelier;
  if (perAtelier && atelier) {
    if (missions.length !== perAtelier) need(where, `${perAtelier} missions attendues dans un atelier (écrit et oral), actuellement ${missions.length}`, enforced);
    const written = activities.find((activity) => activity.id === `${module.id}-schreiben`);
    const oral = activities.find((activity) => activity.id === `${module.id}-sprechen`);
    if (written?.kind === 'mission' && !written.mission?.written) need(`${where} › ${written.id}`, 'la mission d’écrit a une partie écrite', enforced);
    if (oral?.kind === 'mission' && !oral.mission?.oral) need(`${where} › ${oral.id}`, 'la mission d’oral a une partie orale', enforced);
  } else if (perAtelier && missions.length) {
    warn(where, `mission dans un module thème (${missions.map((activity) => activity.id).join(', ')}) : les missions sont dans l’atelier`);
  }
  if (format >= 5) {
    // La bonne réponse n'a pas de place prévisible : l'auteur la varie (choice() garde l'ordre donné).
    const balance = profile.choiceBalance ?? { rankShare: 0.5 };
    const choices = exercises.flatMap((activity) => activity.questions.map((question) => ({ activity, question })))
      .filter(({ question }) => question.type === 'choice');
    const ranks = choices.map(({ question }) => (question.options ?? []).findIndex((option) => option.correct === true)).filter((rank) => rank >= 0);
    const counts = ranks.reduce((total, rank) => ({ ...total, [rank]: (total[rank] ?? 0) + 1 }), {});
    const [rank, count] = Object.entries(counts).sort(([, left], [, right]) => right - left)[0] ?? [];
    if (ranks.length >= 4 && count > ranks.length * balance.rankShare) {
      warn(where, `bonne réponse en position ${'abcd'[rank]} dans ${count} questions à choix sur ${ranks.length} `
        + `(${Math.round(balance.rankShare * 100)} % au plus) : varier sa place`);
    }
    // Longueur des options (hors vrai / faux / non mentionné) : la bonne réponse ne se repère pas à sa longueur.
    const lengths = choices.map(({ activity, question }) => {
      const options = question.options ?? [];
      if (options.some((option) => TRUE_FALSE.test(text(option.label)))) return null;
      const right = options.find((option) => option.correct === true);
      const others = options.filter((option) => option !== right).map((option) => text(option.label).length);
      if (!right || !others.length) return null;
      const length = text(right.label).length;
      const longest = Math.max(...others);
      return { id: `${activity.id.slice(module.id.length + 1)}/${question.id}`, tooLong: length > longest * balance.lengthRatio && length - longest > 8,
        longest: length > longest };
    }).filter(Boolean);
    if (balance.lengthRatio) {
      const tooLong = lengths.filter((item) => item.tooLong).map((item) => item.id);
      if (tooLong.length) {
        warn(where, `bonne réponse plus de ${decimal(balance.lengthRatio)} fois plus longue que le plus long distracteur : ${listed(tooLong)}`);
      }
    }
    const longest = lengths.filter((item) => item.longest).length;
    if (balance.longestShare && lengths.length >= 6 && longest > lengths.length * balance.longestShare) {
      warn(where, `bonne réponse strictement la plus longue dans ${longest} questions à choix sur ${lengths.length} `
        + `(${Math.round(balance.longestShare * 100)} % au plus) : allonger des distracteurs`);
    }
  }
}

// --- Consignes en allemand (EVO-128, consignes-lib.mjs) ----------------------------------------------------------------
/** Longueurs maximales des versions allemandes, celles du champ français dans le catalogue. */
const GERMAN_LIMITS = { prompt: 500, hint: 120, title: 120, mission: 1000, description: 4000, instructions: 4000 };
let dictionaryChecked = false;

/**
 * Consignes d'un niveau : version allemande de chaque consigne (marqueur séparé ou dictionnaire content/i18n/consignes-de)
 * sans marqueur ni ligne vide de trop, aux longueurs du catalogue ; couverture du niveau ; conflits du dictionnaire.
 */
function checkConsignes(directory) {
  const { entries, conflicts, origin } = dictionary();
  if (!dictionaryChecked) {
    dictionaryChecked = true;
    for (const conflict of conflicts) fail(`content/i18n/consignes-de`, `« ${clipText(conflict.french, 60)} » traduit deux fois autrement (${conflict.files.join(', ')})`);
    for (const [french, german] of entries) {
      const at = `content/i18n/consignes-de/${origin.get(french)}`;
      if (german !== null && (typeof german !== 'string' || !german.trim())) fail(at, `« ${clipText(french, 60)} » : version allemande vide (null s'il n'en faut pas)`);
      else if (german && hasGloss(german)) fail(at, `« ${clipText(french, 60)} » : marqueur [fr] interdit dans la version allemande`);
      else if (german && german !== german.trim()) fail(at, `« ${clipText(french, 60)} » : espaces en début ou en fin`);
    }
  }
  let level;
  try {
    level = loadLevel(basename(directory), dirname(directory));
  } catch {
    return;
  }
  const counts = { german: 0, missing: 0, keep: 0 };
  for (const site of consigneSites(level)) {
    const value = site.holder?.[site.field];
    if (typeof value !== 'string' || !value.trim()) continue;
    const result = consigneOf(site, { stats: contentStats() });
    const at = `${basename(directory)} › ${site.where} › ${site.field}`;
    if (site.lead ? result.missing.length : result.how === 'missing') counts.missing++;
    if (result.split === 'keep') counts.keep++;
    if (!result.de) continue;
    counts.german++;
    if (hasGloss(result.de) || (!site.lead && hasGloss(result.fr))) fail(at, 'marqueur [fr] resté dans la consigne séparée');
    if (result.de.length > GERMAN_LIMITS[site.kind]) fail(at, `version allemande de ${result.de.length} caractères : ${GERMAN_LIMITS[site.kind]} au plus`);
    if (site.lead && paragraphs(result.de).length > paragraphs(result.fr).length) fail(at, 'version allemande plus longue que le texte (paragraphes de tête seulement)');
    if (!site.lead && result.de.includes('\n\n')) fail(at, 'ligne vide dans la version allemande d’une consigne courte');
  }
  const label = `${basename(dirname(directory))}/${basename(directory)}`;
  if (counts.missing) warn(label, `${counts.missing} consigne(s) française(s) sans version allemande (node infra/content/consignes-de.mjs --missing <fichier>)`);
  console.log(`Consignes en allemand · ${label} · ${counts.german} avec version allemande · ${counts.missing} manquante(s)`
    + (counts.keep ? ` · ${counts.keep} énoncé(s) dont la traduction ne porte que sur la consigne (allemand gardé en entier)` : ''));
}

function checkLevel(directory) {
  checkConsignes(directory);
  const levelFile = join(directory, 'level.json');
  const level = JSON.parse(readFileSync(levelFile, 'utf8'));
  const where = `${basename(directory)}/level.json`;
  const format = levelFormat(level);
  if (format >= 6) {
    if (level.kind === 'exam') checkExamLevel(directory, level);
    else if (level.kind === 'mock') checkMockLevel(directory, level);
    else checkBankLevel(directory, level);
    return;
  }
  mediaRoot = join(directory, '..', 'media');
  const entries = level.modules ?? [];
  const profile = profileOf(level.levelId, { warn: (message) => warn(where, message) }) ?? NEUTRAL;
  // Aperçu partiel de build-b (--only) : modules seuls, sans règles de niveau (budget, couverture, évaluations, bilan).
  const partial = level.partial === true;
  const anchor = profile.dictations?.scope === 'from' ? profile.dictations.from : null;
  const context = { moduleIds: new Set(), activityIds: new Set(), keys: new Map(), coverage: {}, minutes: 0, activities: 0, questions: 0,
    format, levelId: level.levelId, profile, dictationFrom: anchor ? entries.findIndex((entry) => entry.id === anchor) : -1 };
  if (context.dictationFrom < 0) context.dictationFrom = undefined;
  if (!LEVEL_ID.test(level.levelId ?? '') || level.levelId !== basename(directory)) {
    fail(where, `levelId attendu : un niveau a1 … c2, nom de son dossier (${basename(directory)})`);
  }
  if (profile.format >= 5 && format !== profile.format) fail(where, `format ${profile.format} attendu pour le niveau ${level.levelId} (actuellement ${format})`);
  const modules = [];
  for (const [index, entry] of entries.entries()) {
    if (levelOnly) {
      context.moduleIds.add(entry.id);
      continue;
    }
    const file = join(directory, entry.file ?? '');
    if (!existsSync(file)) {
      fail(where, `module ${entry.file} introuvable`);
      continue;
    }
    const module = JSON.parse(readFileSync(file, 'utf8'));
    if (module.id !== entry.id) fail(where, `le fichier ${entry.file} doit contenir le module ${entry.id}`);
    context.moduleIndex = index;
    checkModule(file, module, context);
    modules.push(module);
  }
  const used = new Set();
  // Aperçu partiel avec --level-only : le diagnostic et les évaluations se contrôlent avant que les 24 modules existent ;
  // les modules prévus par _level.mjs (plannedOrder) sont des moduleRef admis.
  if (partial && levelOnly) for (const id of level.plannedOrder ?? []) context.moduleIds.add(id);
  if (!partial || levelOnly) {
    checkSettings(where, level, format);
    checkMedia(where, level.media ?? [], context.keys, profile);
    const { modules: _files, ...rest } = level;
    checkMarkers(where, rest, { format, profile, scope: 'level' });
    checkEvaluations(where, level, context, used, { format, profile });
    for (const item of level.media ?? []) if (!used.has(item.key)) fail(`${where} › média ${item.key}`, 'jamais utilisé');
  }
  for (const competence of levelOnly || partial ? [] : COMPETENCES) {
    if ((context.coverage[competence] ?? 0) < 4) fail(where, `compétence ${competence} trop peu travaillée (${context.coverage[competence] ?? 0} activités)`);
  }
  if (format >= 4 && !levelOnly) checkLevelV4(where, level, modules, context);
  const audio = [...context.keys.values()].filter((item) => item.kind === 'audio').length;
  const images = context.keys.size - audio;
  const typed = modules.flatMap((module) => module.activities ?? []).flatMap((activity) => activity.questions ?? [])
    .filter((question) => questionType(question) !== 'choice').length;
  const v4 = format >= 4 ? ` dont ${typed} typées · ${modules.flatMap((module) => module.activities ?? [])
    .filter((activity) => activity.kind === 'mission').length} missions · ${modules.reduce((total, module) => total + (module.vocabulary ?? []).length, 0)} mots` : '';
  console.log(`${level.levelId.toUpperCase()}${partial ? ' (aperçu partiel)' : ''} · ${context.moduleIds.size} modules · ${context.activities} activités · ${context.minutes} min · `
    + `${context.questions} questions d’exercice${v4} · ${audio} sons · ${images} images · compétences ${COMPETENCES.map((c) => `${c} ${context.coverage[c] ?? 0}`).join(', ')}`);
}

/** Réglages du niveau ; au format 5, bornes du catalogue et bloc catalogue (titre, description, position, prérequis). */
function checkSettings(where, level, format) {
  const settings = level.settings ?? {};
  if (COMPETENCES.some((competence) => !(settings.expectedCompetences ?? []).includes(competence))) {
    fail(where, 'les quatre compétences sont attendues');
  }
  sized(where, settings.successCriteria, 20, 2000, 'les critères de réussite');
  if (!(settings.passPercent >= 50 && settings.passPercent <= 80)) fail(where, 'seuil de réussite de 50 à 80 %');
  if (format < 5) return;
  for (const [field, max] of [['reviewMinutes', 120], ['midtermMinutes', 240], ['finalMinutes', 300]]) {
    if (!Number.isInteger(settings[field]) || settings[field] < 0 || settings[field] > max) fail(where, `${field} : entier de 0 à ${max} minutes`);
  }
  const catalogue = level.catalogue;
  if (!isObject(catalogue)) {
    fail(where, 'bloc catalogue { title, description, position, prerequisiteLevelId } attendu au format 5 (_level.mjs)');
    return;
  }
  sized(`${where} › catalogue`, catalogue.title, 3, 120, 'le titre');
  if (catalogue.description !== undefined && (typeof catalogue.description !== 'string' || catalogue.description.length > 2000)) {
    fail(`${where} › catalogue`, 'description de 2 000 caractères au plus');
  }
  if (!Number.isInteger(catalogue.position) || catalogue.position < 1 || catalogue.position > 50) fail(`${where} › catalogue`, 'position de 1 à 50');
  const prerequisite = catalogue.prerequisiteLevelId ?? null;
  if (prerequisite !== null && (!LEVEL_ID.test(prerequisite) || prerequisite === level.levelId)) {
    fail(`${where} › catalogue`, 'prerequisiteLevelId : un autre niveau (a1 … c2) ou null');
  }
}

/** Diagnostic (avec questions « prerequis » si le niveau a un prérequis), bilan et examen blanc. */
function checkEvaluations(where, level, context, used, { format, profile }) {
  const moduleRefs = new Set([...context.moduleIds, 'prerequis']);
  const diagnostic = level.diagnostic ?? {};
  sized(`${where} › diagnostic`, diagnostic.title, 3, 120, 'le titre');
  checkQuestions(`${where} › diagnostic`, diagnostic.questions, { min: 8, max: 16, moduleRefs, format, profile });
  const refs = new Set((diagnostic.questions ?? []).map((question) => question.moduleRef));
  // Prérequis du niveau : celui du bloc catalogue (format 5), sinon celui du profil (A2 → A1).
  const prerequisite = isObject(level.catalogue) ? level.catalogue.prerequisiteLevelId ?? null : profile.prerequisiteLevelId;
  if (prerequisite && !refs.has('prerequis')) {
    fail(`${where} › diagnostic`, 'le diagnostic vérifie les acquis du niveau précédent');
  }
  for (const kind of ['midterm', 'final']) {
    const assessment = (level.assessments ?? []).find((item) => item.kind === kind);
    const at = `${where} › ${kind}`;
    if (!assessment) {
      fail(at, 'évaluation manquante');
      continue;
    }
    sized(at, assessment.title, 3, 120, 'le titre');
    const parts = assessment.parts ?? [];
    const covered = new Set(parts.map((part) => part.competence));
    if (COMPETENCES.some((competence) => !covered.has(competence))) fail(at, 'une partie par compétence attendue');
    const partIds = new Set();
    for (const part of parts) {
      const partAt = `${at} › ${part.id}`;
      if (!ID.test(part.id ?? '') || partIds.has(part.id)) fail(partAt, 'identifiant invalide ou en double');
      partIds.add(part.id);
      sized(partAt, part.title, 3, 120, 'le titre');
      sized(partAt, part.instructions, 10, 4000, 'la consigne');
      const expectedMode = part.competence === 'expression-ecrite' ? 'written' : part.competence === 'expression-orale' ? 'oral' : 'closed';
      if (part.mode !== expectedMode) fail(partAt, `mode ${expectedMode} attendu pour ${part.competence}`);
      if (part.mode === 'closed') {
        checkQuestions(partAt, part.questions, { min: 4, max: 10, format, profile });
        if ((part.criteria ?? []).length) fail(partAt, 'une partie fermée n’a pas de grille');
      } else {
        if ((part.questions ?? []).length) fail(partAt, 'une production n’a pas de questions fermées');
        const criteria = part.criteria ?? [];
        if (criteria.length < 2 || criteria.length > 5) fail(partAt, '2 à 5 critères de grille');
        for (const criterion of criteria) {
          if (!ID.test(criterion.id ?? '')) fail(partAt, `critère « ${criterion.id} » invalide`);
          sized(partAt, criterion.label, 3, 200, 'le libellé du critère');
          if (!Number.isInteger(criterion.maxPoints) || criterion.maxPoints < 1 || criterion.maxPoints > 20) fail(partAt, 'points de 1 à 20');
        }
      }
      checkPlacements(partAt, part.placements, part.questions, context.keys, used);
      if (part.competence === 'ecoute' && !(part.placements ?? []).some((placement) => placement.usage === 'audio')) {
        fail(partAt, 'la partie d’écoute a un son');
      }
    }
  }
}

/**
 * Règles de niveau du format 4 : budget de durée (EVO-041), place du bilan, débit des sons d'après le manifeste audio
 * (A1 ralenti, EVO-040 ; fourchettes des niveaux B), segments du lexique et taille du document importé (2 Mo).
 */
function checkLevelV4(where, level, modules, context) {
  const enforced = Boolean(level.layer || level.source);
  const partial = level.partial === true;
  const profile = context.profile ?? NEUTRAL;
  const budget = level.activityMinutes;
  if (!budget || !Number.isInteger(budget.min) || !Number.isInteger(budget.max) || budget.min > budget.max) {
    fail(where, `activityMinutes { min, max } attendu (${level.source ? 'build-b' : 'build-v4'})`);
  } else if (!partial && (context.minutes < budget.min || context.minutes > budget.max)) {
    need(where, `durée des activités ${context.minutes} min hors de la fourchette ${budget.min}–${budget.max} min (_level.mjs)`, enforced);
  }
  const ids = modules.map((module) => module.id);
  const midterm = Math.ceil(ids.length / 2);
  if (!partial && ids[midterm] === `${ids[midterm - 1]}-atelier`) {
    warn(where, `le bilan intermédiaire tombe après le module ${midterm} (${ids[midterm - 1]}) et le sépare de son atelier`);
  }
  // Un titre ou une description qui cite des numéros de modules doit suivre le point de coupure (⌈n/2⌉).
  const bilan = (level.assessments ?? []).find((assessment) => assessment.kind === 'midterm');
  for (const [field, value] of partial ? [] : [['midtermTitle', bilan?.title], ['midtermDescription', bilan?.description]]) {
    // « modules 1 à 12 » (B1) ou « Module 1 bis 12 » (titres allemands du B2).
    const range = /modules?\s+(\d+)\s*(?:à|-|–|bis)\s*(\d+)/i.exec(value ?? '');
    if (range && Number(range[2]) !== midterm) {
      warn(`${where} › midterm`, `« ${range[0]} » alors que le bilan porte sur les modules 1 à ${midterm} : corriger ${field} dans _level.mjs`);
    }
  }
  const audioDirectory = join(mediaRoot, 'audio');
  const manifest = audioManifest(audioDirectory);
  const sounds = [...context.keys.values()].filter((item) => item.kind === 'audio');
  const code = String(level.levelId ?? '').toUpperCase();
  const rate = profile.rate;
  if (!Object.keys(manifest).length) {
    warn(where, `manifeste audio absent (${join(audioDirectory, 'manifest-v3.json')}) : débit et segments non contrôlés`);
  } else {
    let missing = 0;
    for (const media of sounds) {
      const entry = manifest[media.key];
      if (!entry || !existsSync(join(audioDirectory, `${media.key}.mp3`))) {
        missing++;
        continue;
      }
      const at = `${where} › son ${media.key}`;
      if (rate?.lengthScaleMin !== undefined && media.script && !(entry.lengthScale >= rate.lengthScaleMin)) {
        fail(at, `débit ${code} trop rapide (lengthScale ${entry.lengthScale}, ${decimal(rate.lengthScaleMin.toFixed(2))} au moins)`);
      }
      if (rate?.nativeTempoMax !== undefined && media.native && !(entry.nativeTempo <= rate.nativeTempoMax)) {
        fail(at, `enregistrement ${code} trop rapide (tempo ${entry.nativeTempo}, ${decimal(rate.nativeTempoMax.toFixed(2))} au plus)`);
      }
      if (rate?.lengthScale && media.script && !(entry.lengthScale >= rate.lengthScale[0] && entry.lengthScale <= rate.lengthScale[1])) {
        fail(at, `débit ${code} hors de la fourchette (lengthScale ${entry.lengthScale}, ${decimal(rate.lengthScale[0].toFixed(2))} à ${decimal(rate.lengthScale[1].toFixed(2))})`);
      }
      if (media.segments) {
        const segments = entry.segments ?? [];
        if (segments.length !== spokenLines(media).length
            || segments.some((segment) => !(segment.start >= 0) || !(segment.end > segment.start) || segment.end > entry.seconds + 0.05)) {
          fail(at, `segments du lexique incohérents (${segments.length} pour ${spokenLines(media).length} lignes) : régénérer le son`);
        }
      }
    }
    if (missing) warn(where, `${missing} son(s) pas encore générés (synthesize-v3.py)`);
  }
  if (partial) return;
  // Taille du document envoyé au catalogue (PUT /catalogue/versions/{id}), médias résolus par des identifiants fictifs.
  const assets = new Map([...context.keys.keys()].map((key) => [key, { assetId: `a-${key}`.slice(0, 60), version: 1 }]));
  try {
    const size = Buffer.byteLength(JSON.stringify(buildDocument({ ...level, modules }, assets, { manifest })));
    if (size > MAX_BODY) fail(where, `document d’import de ${(size / 1024).toFixed(0)} Ko : 2 Mo au plus`);
    else if (size > MAX_BODY * 0.85) warn(where, `document d’import de ${(size / 1024).toFixed(0)} Ko, proche de la limite de 2 Mo`);
    console.log(`${level.levelId.toUpperCase()} · document d’import ${(size / 1024).toFixed(0)} Ko`);
  } catch (error) {
    fail(where, `document d’import impossible à construire : ${error.message}`);
  }
}

// --- Banques de l'espace exercices (format 6, EVO-045) -----------------------------------------------------------------
// Une racine par genre de version du catalogue (content/de-entrainement : practice ; content/de-certification :
// certification), un niveau par dossier, un module par type ou par modèle. Règles du profil du niveau, bloc bank.
const BANK_KINDS = { practice: 'de-entrainement', certification: 'de-certification' };
/** Mention de non-affiliation exigée par le catalogue dans la présentation d'un examen de passage. */
const NON_AFFILIATION = 'n’est affilié à aucun organisme certificateur';
const SKILL_OF_TYPE = Object.fromEntries(Object.entries(TYPES).map(([type, meta]) => [type, meta.skill]));
const PRODUCTION_TYPES = new Set(['ecrit', 'oral']);
/** Clé de comparaison d'une question (doublons) et réponse attendue (mots en double dans une série). */
const questionKey = (question) => normalized([question.prompt, question.text, ...(question.options ?? []).map((option) => option.label),
  JSON.stringify(question.answers ?? question.pairs ?? question.accept ?? question.blanks?.map((blank) => blank.accept) ?? '')].join(' | '));
function answerOf(question) {
  switch (questionType(question)) {
    case 'choice': {
      const right = (question.options ?? []).find((option) => option.correct === true);
      return right && !TRUE_FALSE.test(text(right.label)) ? normalized(right.label) : null;
    }
    case 'fill': return normalized((question.blanks ?? []).map((blank) => blank.accept?.[0] ?? '').join(' '));
    case 'order': return normalized((question.answers?.[0] ?? []).join(' '));
    case 'dictation': return normalized(question.accept?.[0]);
    case 'speak': return normalized(question.text);
    default: return null;
  }
}

/** Réglages d'une banque : compétences, critères, seuil ; ni diagnostic, ni bilan, ni examen blanc, ni médias de niveau. */
function checkBankSettings(where, level) {
  const settings = level.settings ?? {};
  if (COMPETENCES.some((competence) => !(settings.expectedCompetences ?? []).includes(competence))) fail(where, 'les quatre compétences sont attendues');
  sized(where, settings.successCriteria, 20, 2000, 'les critères de réussite (settings.successCriteria)');
  if (!(settings.passPercent >= 50 && settings.passPercent <= 80)) fail(where, 'seuil de réussite de 50 à 80 %');
  for (const field of ['reviewMinutes', 'midtermMinutes', 'finalMinutes']) {
    if (settings[field] !== 0) fail(where, `${field} : 0 pour une banque (ni révision, ni bilan, ni examen blanc)`);
  }
  if (level.diagnostic) fail(where, 'une banque n’a pas de diagnostic');
  if ((level.assessments ?? []).length) fail(where, 'une banque n’a ni bilan ni examen blanc (assessments vide)');
  if ((level.media ?? []).length) fail(where, 'les médias d’une banque sont portés par ses modules (media du niveau vide)');
  if (level.catalogue) fail(where, 'une banque ne modifie pas le niveau du catalogue (pas de bloc catalogue)');
  sized(`${where} › bank`, level.bank?.title, 3, 120, 'le titre de la banque');
  if (typeof level.bank?.description !== 'string' || level.bank.description.length > 2000) fail(`${where} › bank`, 'description de 2 000 caractères au plus');
}

/**
 * Métadonnées practice d'une activité : étiquettes (1 à 6, 0 à 6 pour une partie de certification) des listes fermées de
 * level.json, difficulté 1 à 3 ; pour une partie, épreuve et numéro conformes à l'identifiant, points.
 */
function checkActivityPractice(at, activity, context) {
  const { bank, kind, closed } = context;
  const practice = activity.practice;
  if (!isObject(practice)) {
    fail(at, 'practice { tags, difficulty } attendu (build-exercices.mjs)');
    return;
  }
  const [fewest, most] = kind === 'certification' ? [0, bank.tags[1]] : bank.tags;
  const tags = practice.tags;
  if (!Array.isArray(tags) || tags.length < fewest || tags.length > most || new Set(tags).size !== tags.length) {
    fail(at, `practice.tags : ${fewest} à ${most} étiquettes sans doublon`);
  }
  for (const tag of Array.isArray(tags) ? tags : []) {
    const [prefix, slug, extra] = String(tag).split(':');
    if (extra !== undefined || !closed[prefix] || !Object.hasOwn(closed[prefix], slug ?? '')) {
      fail(at, `étiquette « ${tag} » hors des listes fermées (thema:, gram: de _level.mjs ; laut: de content/exercices/lib.mjs)`);
    }
  }
  if (!Number.isInteger(practice.difficulty) || practice.difficulty < bank.difficulty[0] || practice.difficulty > bank.difficulty[1]) {
    fail(at, `practice.difficulty : ${bank.difficulty[0]} à ${bank.difficulty[1]}`);
  }
  if (kind !== 'certification') {
    for (const key of ['section', 'teil', 'maxPoints']) if (practice[key] !== undefined) fail(at, `practice.${key} réservé aux parties de certification`);
    return;
  }
  const found = /-c\d-([a-z]+)-(\d+)$/.exec(activity.id ?? '') ?? [];
  if (practice.section !== found[1] || practice.teil !== Number(found[2])) fail(at, `practice.section et practice.teil doivent reprendre l’identifiant (${found[1]}, ${found[2]})`);
  if (!Number.isInteger(practice.maxPoints) || practice.maxPoints < 1 || practice.maxPoints > 100) fail(at, 'practice.maxPoints : points de la partie (1 à 100)');
  else if (activity.kind === 'exercise' && practice.maxPoints !== (activity.questions ?? []).length) {
    fail(at, `practice.maxPoints ${practice.maxPoints} : un point par item (${(activity.questions ?? []).length})`);
  }
}

/** Place et longueur des bonnes réponses d'une série (hors vrai ou faux), équilibre des vrais et des faux. */
function checkBankChoices(at, questions, balance) {
  const choices = questions.filter((question) => questionType(question) === 'choice');
  const binary = choices.filter((question) => (question.options ?? []).some((option) => TRUE_FALSE.test(text(option.label))));
  const open = choices.filter((question) => !binary.includes(question));
  const ranks = open.map((question) => (question.options ?? []).findIndex((option) => option.correct === true)).filter((rank) => rank >= 0);
  const counts = ranks.reduce((total, rank) => ({ ...total, [rank]: (total[rank] ?? 0) + 1 }), {});
  const [rank, count] = Object.entries(counts).sort(([, left], [, right]) => right - left)[0] ?? [];
  if (ranks.length >= 4 && count > ranks.length * balance.rankShare) {
    warn(at, `bonne réponse en position ${'abcd'[rank]} dans ${count} questions à choix sur ${ranks.length} (${Math.round(balance.rankShare * 100)} % au plus) : varier sa place`);
  }
  const answers = binary.map((question) => text((question.options ?? []).find((option) => option.correct === true)?.label).toLowerCase());
  const most = Math.max(0, ...Object.values(answers.reduce((total, answer) => ({ ...total, [answer]: (total[answer] ?? 0) + 1 }), {})));
  if (answers.length >= 4 && most > answers.length * 0.75) warn(at, `vrai ou faux : la même réponse dans ${most} affirmations sur ${answers.length} : varier`);
  const lengths = open.map((question) => {
    const right = (question.options ?? []).find((option) => option.correct === true);
    const others = (question.options ?? []).filter((option) => option !== right).map((option) => text(option.label).length);
    if (!right || !others.length) return null;
    const length = text(right.label).length;
    const longest = Math.max(...others);
    return { id: question.id, tooLong: length > longest * balance.lengthRatio && length - longest > 8, longest: length > longest };
  }).filter(Boolean);
  const tooLong = lengths.filter((item) => item.tooLong).map((item) => item.id);
  if (tooLong.length) warn(at, `bonne réponse plus de ${decimal(balance.lengthRatio)} fois plus longue que le plus long distracteur : ${listed(tooLong)}`);
  const longest = lengths.filter((item) => item.longest).length;
  if (lengths.length >= 6 && longest > lengths.length * balance.longestShare) {
    warn(at, `bonne réponse strictement la plus longue dans ${longest} questions à choix sur ${lengths.length} (${Math.round(balance.longestShare * 100)} % au plus) : allonger des distracteurs`);
  }
}

/** Une activité d'une banque : forme, durée, compétences, métadonnées, questions ou mission, textes, supports, longueurs. */
function checkBankActivity(at, activity, module, context, used) {
  const { profile, bank, kind, levelId, type } = context;
  const enforced = true;
  const lesson = activity.lesson ?? {};
  const questions = activity.questions ?? [];
  const section = activity.practice?.section;
  const pattern = kind === 'certification'
    ? new RegExp(`^${levelId}-c${module.practice?.model}-(${SECTION_ORDER.join('|')})-\\d+$`) : new RegExp(`^${module.id}-\\d{2}$`);
  if (!pattern.test(activity.id ?? '') || activity.id.length > 40) {
    fail(at, kind === 'certification' ? `identifiant ${levelId}-c<n>-<épreuve>-<teil> attendu` : `identifiant ${module.id}-NN attendu (deux chiffres)`);
  }
  if (context.activityIds.has(activity.id)) fail(at, 'identifiant d’activité en double dans le niveau');
  context.activityIds.add(activity.id);
  const production = kind === 'certification' ? ['schreiben', 'sprechen'].includes(section) : PRODUCTION_TYPES.has(type);
  const expectedKind = production ? 'mission' : 'exercise';
  if (activity.kind !== expectedKind) fail(at, `kind ${expectedKind} attendu (${kind === 'certification' ? `épreuve ${section}` : `type ${type}`})`);
  sized(at, activity.title, 3, 120, 'le titre');
  sized(at, lesson.title, 3, 120, 'le titre de la leçon');
  sized(at, lesson.description, profile.description[0], profile.description[1], 'le texte affiché');
  const [shortest, longest] = kind === 'certification' ? bank.partMinutes : production ? bank.productionMinutes : bank.seriesMinutes;
  if (!Number.isInteger(activity.estimatedMinutes) || activity.estimatedMinutes < shortest || activity.estimatedMinutes > longest) {
    fail(at, `durée de ${shortest} à ${longest} minutes (actuellement ${activity.estimatedMinutes})`);
  }
  context.minutes += Number.isInteger(activity.estimatedMinutes) ? activity.estimatedMinutes : 0;
  if (!Array.isArray(activity.competences) || activity.competences.length === 0
      || activity.competences.some((competence) => !COMPETENCES.includes(competence))) {
    fail(at, 'compétences invalides');
  }
  for (const competence of activity.competences ?? []) context.coverage[competence] = (context.coverage[competence] ?? 0) + 1;
  checkActivityPractice(at, activity, context);
  if (activity.kind === 'exercise') {
    const [fewest, most] = kind === 'certification' ? bank.certificationQuestions : bank.questions;
    checkQuestions(at, questions, { min: fewest, max: most, typed: true, format: 6, enforced, profile, activityId: activity.id ?? '', trueFalse: true });
    context.questions += questions.length;
    checkBankChoices(at, questions, bank.choiceBalance);
    // Questions en double dans la série (erreur) ou dans la banque (avertissement) ; même réponse attendue deux fois.
    const keys = new Set();
    const answers = new Map();
    for (const question of questions) {
      const key = questionKey(question);
      if (keys.has(key)) fail(`${at} › question ${question.id}`, 'question en double dans la série');
      keys.add(key);
      const elsewhere = context.questionKeys.get(key);
      if (elsewhere && elsewhere !== activity.id) warn(`${at} › question ${question.id}`, `question identique dans ${elsewhere}`);
      else context.questionKeys.set(key, activity.id);
      // Mots en double : tout le vocabulaire, ailleurs les phrases dictées ou répétées (une grammaire reprend nicht, weil…).
      const answer = type === 'voc' || ['dictation', 'speak'].includes(question.type) ? answerOf(question) : null;
      if (answer && answers.has(answer)) warn(`${at} › question ${question.id}`, `même réponse attendue que ${answers.get(answer)} (« ${clipText(answer, 40)} ») : mot en double dans la série`);
      else if (answer) answers.set(answer, question.id);
    }
  } else if (questions.length) fail(at, 'une production n’a pas de questions');
  if (activity.kind === 'mission') {
    if (production && kind !== 'certification' && type === 'ecrit' && !activity.mission?.written) fail(at, 'une production écrite a une partie écrite (mission.written)');
    if (production && kind !== 'certification' && type === 'oral' && !activity.mission?.oral) fail(at, 'une production orale a une partie orale (mission.oral)');
    if (section === 'schreiben' && !activity.mission?.written) fail(at, 'une partie Schreiben a une partie écrite (mission.written)');
    if (section === 'sprechen' && !activity.mission?.oral) fail(at, 'une partie Sprechen a une partie orale (mission.oral)');
    checkMission(at, activity, enforced, context.missionProfile);
  } else if (activity.mission !== undefined && activity.mission !== null) fail(at, 'seule une production porte une mission');
  // Textes affichés : pas de corrigé annoncé, aucune consigne hors application (français et allemand).
  const shown = `${activity.title ?? ''}\n${lesson.title ?? ''}\n${lesson.description ?? ''}`;
  const announce = ANNOUNCES_CORRECTION.exec(shown);
  if (announce) fail(at, `le texte annonce un corrigé (« ${announce[0].trim()} ») : la correction s’affiche après la remise`);
  const offApp = OFF_APP.exec(`${lesson.description ?? ''}\n${JSON.stringify(activity.mission ?? '')}\n${questions.map((question) => question.prompt).join('\n')}`);
  if (offApp) warn(at, `consigne hors application (« ${offApp[0]} ») : à réécrire pour l’application`);
  const instructionLines = String(lesson.description ?? '').split('\n').filter((line) => hasMarker(line) || DOCUMENT_INSTRUCTION.test(line.trim()));
  const german = GERMAN_OFF_APP.exec([...instructionLines, ...questions.map((question) => question.prompt), activity.mission?.oral?.prompt,
    activity.mission?.written?.prompt, ...(activity.mission?.checklist ?? [])].map(germanPart).join('\n'));
  if (german) need(at, `consigne hors application (« ${german[0]} ») : « Überlegen Sie sich Stichwörter », « Achten Sie auf … »`, enforced);
  if (profile.format >= 5) checkActivityB(at, activity, profile, context.keys, enforced);
  checkQuestionSupports(at, activity);
  checkPlacements(at, activity.placements, questions, context.keys, used);
  const audio = (activity.placements ?? []).filter((placement) => placement.usage === 'audio');
  if (activity.competences?.includes('ecoute') && audio.length === 0) fail(at, 'une activité d’écoute a un son');
  const speakSupports = new Set(questions.filter((question) => question.type === 'speak').map((question) => question.id));
  if (activity.kind === 'exercise' && activity.competences?.includes('ecoute')
      && audio.some((placement) => placement.transcriptVisibility === 'on_demand' && !speakSupports.has(placement.questionId))) {
    warn(at, 'la transcription d’un exercice d’écoute s’affiche plutôt après la réponse (after_answer)');
  }
  // Longueurs du niveau : texte à lire (lect) et écoute principale (ecout, hors séries de dictées).
  if (type === 'lect') {
    const count = documentWords(lesson.description);
    const [low, high] = bank.reading;
    const illustrated = (activity.placements ?? []).some((placement) => placement.usage === 'illustration' && !placement.decorative);
    if ((count < low || count > high) && !(illustrated && count < low)) warn(at, `texte d’environ ${count} mots hors consignes : ${low} à ${high} attendus à ce niveau`);
  }
  if (type === 'ecout' && !questions.every((question) => question.type === 'dictation')) {
    const sounds = audio.filter((placement) => !placement.questionId).map((placement) => context.keys.get(placement.media)).filter(Boolean).map(soundSeconds);
    if (sounds.length && sounds.every(Boolean)) {
      const seconds = Math.round(sounds.reduce((total, sound) => total + sound.seconds, 0));
      const [low, high] = bank.listening;
      const how = sounds.some((sound) => sound.estimated) ? 'estimée d’après le script' : 'mesurée';
      if (seconds < low || seconds > high) warn(at, `écoute de ${seconds} s (${how}) : ${low} à ${high} s attendues à ce niveau`);
    }
  }
}

/** Métadonnées practice d'un modèle de certification : quatre épreuves dans l'ordre, durées, points, seuils, stratégies. */
function checkModelPractice(where, module, context) {
  const { bank, levelId } = context;
  const practice = module.practice ?? {};
  const model = Number(/-c-modell-([1-9])$/.exec(module.id ?? '')?.[1]);
  if (practice.skill !== 'certification') fail(where, 'practice.skill : certification');
  if (practice.model !== model) fail(where, `practice.model : ${model} attendu (identifiant du module)`);
  if (!(practice.passPercent >= bank.passPercent[0] && practice.passPercent <= bank.passPercent[1])) {
    fail(where, `practice.passPercent : ${bank.passPercent[0]} à ${bank.passPercent[1]}`);
  }
  const sections = Array.isArray(practice.sections) ? practice.sections : [];
  if (sections.map((section) => section?.section).join(',') !== SECTION_ORDER.join(',')) {
    // Aperçu partiel d'un modèle en cours d'écriture : épreuves manquantes signalées sans bloquer.
    (context.partial ? warn : fail)(where, `practice.sections : les quatre épreuves dans l’ordre ${SECTION_ORDER.join(', ')} (actuellement ${sections.map((section) => section?.section).join(', ') || 'aucune'})`);
  }
  const structure = bank.certification ?? {};
  for (const section of sections) {
    const at = `${where} › ${section?.section}`;
    const parts = (module.activities ?? []).filter((activity) => activity.practice?.section === section?.section);
    sized(at, section?.label, 3, 120, 'le libellé');
    const [low, high] = bank.sectionMinutes;
    if (!Number.isInteger(section?.minutes) || section.minutes < low || section.minutes > high) fail(at, `minutes : ${low} à ${high}`);
    if (!(section?.passPercent >= bank.passPercent[0] && section?.passPercent <= bank.passPercent[1])) fail(at, `passPercent : ${bank.passPercent[0]} à ${bank.passPercent[1]}`);
    sized(at, section?.strategies, 20, 2000, 'les stratégies');
    if (!parts.length) {
      fail(at, 'aucune partie : chaque épreuve compte au moins une partie (activité)');
      continue;
    }
    const numbers = parts.map((activity) => activity.practice?.teil).sort((left, right) => left - right);
    if (numbers.some((teil, index) => teil !== index + 1)) fail(at, `parties numérotées 1 à ${parts.length} sans trou (actuellement ${numbers.join(', ')})`);
    const points = parts.reduce((total, activity) => total + (Number.isInteger(activity.practice?.maxPoints) ? activity.practice.maxPoints : 0), 0);
    if (section?.maxPoints !== points) fail(at, `maxPoints ${section?.maxPoints} : somme des parties ${points} attendue`);
    const minutes = parts.reduce((total, activity) => total + (activity.estimatedMinutes ?? 0), 0);
    if (Number.isInteger(section?.minutes) && Math.abs(minutes - section.minutes) > Math.max(3, section.minutes * 0.2)) {
      warn(at, `durée des parties ${minutes} min pour une épreuve de ${section.minutes} min : à rapprocher`);
    }
    const expected = structure[section?.section];
    if (expected && !context.essai) {
      if (parts.length !== expected.parts) warn(at, `${parts.length} partie(s) : ${expected.parts} attendue(s) au ${levelId.toUpperCase()} (annexe §5)`);
      const items = parts.reduce((total, activity) => total + (activity.questions ?? []).length, 0);
      if (expected.items && (items < expected.items * 0.7 || items > expected.items * 1.3)) warn(at, `${items} items : environ ${expected.items} attendus au ${levelId.toUpperCase()}`);
      if (Number.isInteger(section?.minutes) && Math.abs(section.minutes - expected.minutes) > expected.minutes * 0.25) {
        warn(at, `épreuve de ${section.minutes} min : environ ${expected.minutes} au ${levelId.toUpperCase()}`);
      }
    }
  }
}

/** Un module d'une banque : identifiant, métadonnées, médias, marqueurs, activités, médias inutilisés. */
function checkBankModule(file, module, context) {
  const where = `${basename(dirname(file))}/${basename(file)}`;
  const { kind, levelId } = context;
  const type = kind === 'practice' ? /^[abc][12]-x-([a-z]+)$/.exec(module.id ?? '')?.[1] : null;
  if (kind === 'practice' && (!module.id?.startsWith(`${levelId}-x-`) || !SKILL_OF_TYPE[type])) {
    fail(where, `identifiant ${levelId}-x-<type> attendu (${Object.keys(TYPES).join(', ')})`);
  }
  if (kind === 'certification' && !new RegExp(`^${levelId}-c-modell-[1-9]$`).test(module.id ?? '')) fail(where, `identifiant ${levelId}-c-modell-<n> attendu`);
  if (context.moduleIds.has(module.id)) fail(where, `module « ${module.id} » en double`);
  sized(where, module.title, 3, 120, 'le titre');
  sized(where, module.objective, 10, 500, 'l’objectif');
  if (!Array.isArray(module.sources) || module.sources.length === 0) fail(where, 'indiquer au moins une source');
  if ((module.prerequisites ?? []).length) fail(where, 'un module de banque n’a pas de prérequis');
  if ((module.vocabulary ?? []).length) fail(where, 'un module de banque n’a pas de lexique (les cartes viennent des cours)');
  if (kind === 'practice') {
    if (module.practice?.skill !== SKILL_OF_TYPE[type]) fail(where, `practice.skill : « ${SKILL_OF_TYPE[type]} » attendu pour le type ${type}`);
    for (const key of Object.keys(module.practice ?? {})) if (key !== 'skill') fail(where, `practice.${key} réservé aux modèles de certification`);
  } else checkModelPractice(where, module, context);
  checkMedia(where, module.media, context.keys, context.profile);
  checkMarkers(where, module, { format: 6, profile: context.profile, scope: 'module' });
  const activities = module.activities ?? [];
  if (!activities.length) fail(where, 'au moins une série ou une partie attendue');
  const used = new Set();
  context.type = type;
  for (const activity of activities) checkBankActivity(`${where} › ${activity?.id}`, activity, module, context, used);
  for (const item of module.media ?? []) if (!used.has(item.key)) fail(`${where} › média ${item.key}`, 'jamais utilisé');
  context.moduleIds.add(module.id);
  context.activities += activities.length;
  return type;
}

/** Sons d'une banque d'après son manifeste : débit du niveau, fichiers pas encore générés. */
function checkBankSounds(where, sounds, profile, code) {
  const audioDirectory = join(mediaRoot, 'audio');
  const manifest = audioManifest(audioDirectory);
  if (!Object.keys(manifest).length) {
    if (sounds.length) warn(where, `manifeste audio absent (${join(audioDirectory, 'manifest-v3.json')}) : sons et débit non contrôlés`);
    return manifest;
  }
  const rate = profile.rate;
  let missing = 0;
  for (const media of sounds) {
    const entry = manifest[media.key];
    if (!entry || !existsSync(join(audioDirectory, `${media.key}.mp3`))) {
      missing++;
      continue;
    }
    const at = `${where} › son ${media.key}`;
    if (rate?.lengthScaleMin !== undefined && media.script && !(entry.lengthScale >= rate.lengthScaleMin)) {
      fail(at, `débit ${code} trop rapide (lengthScale ${entry.lengthScale}, ${decimal(rate.lengthScaleMin.toFixed(2))} au moins)`);
    }
    if (rate?.lengthScale && media.script && !(entry.lengthScale >= rate.lengthScale[0] && entry.lengthScale <= rate.lengthScale[1])) {
      fail(at, `débit ${code} hors de la fourchette (lengthScale ${entry.lengthScale}, ${decimal(rate.lengthScale[0].toFixed(2))} à ${decimal(rate.lengthScale[1].toFixed(2))})`);
    }
  }
  if (missing) warn(where, `${missing} son(s) pas encore générés (synthesize-v3.py --content …)`);
  return manifest;
}

/** Niveau d'une banque (format 6) : genre, réglages, modules, volumes ou structure, sons, images, crédits, taille. */
function checkBankLevel(directory, level) {
  const rootName = basename(dirname(directory));
  const where = `${rootName}/${basename(directory)}/level.json`;
  mediaRoot = join(directory, '..', 'media');
  const profile = profileOf(level.levelId, { warn: (message) => warn(where, message) }) ?? PROFILES.b2;
  const bank = profile.bank;
  const kind = level.kind;
  const partial = level.partial === true;
  const essai = level.essai === true;
  if (!LEVEL_ID.test(level.levelId ?? '') || level.levelId !== basename(directory)) fail(where, `levelId attendu : nom du dossier (${basename(directory)})`);
  if (level.format !== 6) fail(where, `format 6 attendu (actuellement ${level.format})`);
  if (!BANK_KINDS[kind]) {
    fail(where, `kind « ${kind} » : practice ou certification attendu au format 6`);
    return;
  }
  const expected = Object.entries(BANK_KINDS).find(([, folder]) => rootName === folder)?.[0];
  if (expected && expected !== kind) fail(where, `kind « ${kind} » dans ${rootName} : ${expected} attendu`);
  else if (!expected) warn(where, `racine « ${rootName} » : ${Object.values(BANK_KINDS).join(' ou ')} attendue (genre non vérifié)`);
  checkBankSettings(where, level);
  const closed = { thema: level.tags?.thema ?? {}, gram: level.tags?.gram ?? {}, laut: level.tags?.laut ?? {} };
  if (!Object.keys(closed.thema).length || !Object.keys(closed.gram).length) fail(where, 'tags : listes fermées thema et gram attendues (_level.mjs)');
  const missionProfile = { ...profile, missions: { ...bank.missions, criteria: 'required', perAtelier: null, criteriaCount: bank.criteria } };
  const context = { moduleIds: new Set(), activityIds: new Set(), keys: new Map(), coverage: {}, minutes: 0, activities: 0, questions: 0,
    format: 6, levelId: level.levelId, profile, bank, kind, closed, essai, partial, missionProfile, questionKeys: new Map() };
  const modules = [];
  const counts = new Map();
  for (const entry of level.modules ?? []) {
    const file = join(directory, entry.file ?? '');
    if (!existsSync(file)) {
      fail(where, `module ${entry.file} introuvable`);
      continue;
    }
    const module = JSON.parse(readFileSync(file, 'utf8'));
    if (module.id !== entry.id) fail(where, `le fichier ${entry.file} doit contenir le module ${entry.id}`);
    const before = { activities: context.activities, questions: context.questions };
    const type = checkBankModule(file, module, context);
    const missions = (module.activities ?? []).filter((activity) => activity.kind === 'mission').length;
    if (type) counts.set(type, { series: context.activities - before.activities - missions, questions: context.questions - before.questions, tasks: missions });
    modules.push(module);
  }
  if (!modules.length) fail(where, 'aucun module');
  const code = String(level.levelId ?? '').toUpperCase();
  // Volumes de l'annexe §4 (entraînement) : avertissement sous 90 %, sauf aperçu partiel et banque d'essai.
  if (kind === 'practice' && !partial && !essai) {
    for (const [type, target] of Object.entries(bank.volumes)) {
      const found = counts.get(type) ?? { series: 0, questions: 0, tasks: 0 };
      if (target.tasks !== undefined && found.tasks < target.tasks * bank.volumeShare) warn(where, `${type} : ${found.tasks} production(s) sur ${target.tasks} prévues au ${code}`);
      if (target.series !== undefined && found.series < target.series * bank.volumeShare) warn(where, `${type} : ${found.series} série(s) sur ${target.series} prévues au ${code}`);
      if (target.questions !== undefined && found.questions < target.questions * bank.volumeShare) warn(where, `${type} : ${found.questions} questions sur ${target.questions} prévues au ${code}`);
    }
  }
  if (kind === 'certification' && !partial && !essai && modules.length < 2) warn(where, `${modules.length} modèle(s) : 2 prévus au ${code} (annexe §5)`);
  const sounds = [...context.keys.values()].filter((item) => item.kind === 'audio');
  const manifest = checkBankSounds(where, sounds, profile, code);
  const images = [...context.keys.values()].filter((item) => item.kind === 'image');
  const missingImages = images.filter((item) => !existsSync(join(mediaRoot, 'images', `${item.key}.${item.photo ? 'jpg' : 'png'}`))).length;
  if (missingImages) warn(where, `${missingImages} image(s) pas encore rendues (render-images.mjs --content …)`);
  // Crédits de la racine : chaque fichier libre employé y figure (build-exercices.mjs les compose).
  const creditsFile = join(mediaRoot, 'credits.json');
  const libreFiles = [...context.keys.values()].map((item) => item.photo?.file ?? item.native?.file).filter(isLibre);
  const textFiles = modules.flatMap((module) => module.activities ?? []).flatMap((activity) => activity.credits ?? []);
  for (const file of textFiles) {
    const entry = registry.get(file);
    if (!entry) fail(where, `texte ${file} absent des registres (content/exercices/libre/registre.json)`);
    else if (!['CC0', 'Domaine public', 'CC BY 2.0 FR', 'CC BY 2.5', 'CC BY 3.0', 'CC BY 4.0'].includes(entry.license)) {
      fail(where, `texte ${file} : licence « ${entry.license} » non admise pour un texte (CC BY-SA réservé aux médias)`);
    }
  }
  if (!existsSync(creditsFile)) warn(where, `crédits absents (${creditsFile}) : build-exercices.mjs les compose`);
  else {
    const credited = new Set((JSON.parse(readFileSync(creditsFile, 'utf8')).sources ?? []).map((source) => source.file).filter(Boolean));
    const absent = [...new Set([...libreFiles, ...textFiles])].filter((file) => !credited.has(file));
    if (absent.length) fail(where, `crédits incomplets (${listed(absent)}) : reconstruire avec build-exercices.mjs`);
  }
  if (!partial) {
    const assets = new Map([...context.keys.keys()].map((key) => [key, { assetId: `a-${key}`.slice(0, 60), version: 1 }]));
    try {
      const size = Buffer.byteLength(JSON.stringify(buildDocument({ ...level, modules }, assets, { manifest })));
      if (size > MAX_BODY) fail(where, `document d’import de ${(size / 1024).toFixed(0)} Ko : 2 Mo au plus`);
      else if (size > MAX_BODY * 0.85) warn(where, `document d’import de ${(size / 1024).toFixed(0)} Ko, proche de la limite de 2 Mo`);
      console.log(`${code} · ${kind === 'practice' ? 'entraînement' : 'certification'} · document d’import ${(size / 1024).toFixed(0)} Ko`);
    } catch (error) {
      fail(where, `document d’import impossible à construire : ${error.message}`);
    }
  }
  const missions = modules.flatMap((module) => module.activities ?? []).filter((activity) => activity.kind === 'mission').length;
  const unit = kind === 'practice' ? `${modules.length} type(s) · ${context.activities - missions} série(s)` : `${modules.length} modèle(s) · ${context.activities} partie(s)`;
  console.log(`${code} · ${kind === 'practice' ? 'entraînement' : 'certification'}${partial ? ' (aperçu partiel)' : ''}${essai ? ' (essai)' : ''} · ${unit} · `
    + `${context.questions} questions · ${missions} production(s) · ${context.minutes} min · ${sounds.length} sons · ${images.length} images · `
    + `compétences ${COMPETENCES.map((competence) => `${competence} ${context.coverage[competence] ?? 0}`).join(', ')}`);
}

// --- Examens de passage (EVO-017, genre exam, build-exercices.mjs --kind examen) ---------------------------------------
// Racine content/de-examens : un niveau par dossier, level.json (structure imposée, médias de toutes les variantes) et un
// document par variante. Profil d'examen du niveau (level-profiles.mjs, bank.exam).
const EXAM_ROOT = 'de-examens';
/** Voix admises : Kerstin, Thorsten et leurs variantes de hauteur (jamais une voix MLS). */
const EXAM_VOICE_MODEL = /kerstin|thorsten/i;
/** Racines de référence du contrôle de fuite : cours, banques d'entraînement, modèles P2 (et examens publiés). */
const LEAK_ROOTS = [['cours', 'content/de'], ['entraînement', 'content/de-entrainement'], ['certification', 'content/de-certification']];
/** Racine des examens blancs (genre mock, build-exercices.mjs --kind blanc). */
const MOCK_ROOT = 'de-blancs';
/**
 * Références croisées (plan vague 4 §5.4) : les sujets de passage sont comparés aussi aux examens blancs publiés, et les
 * examens blancs aux sujets de passage publiés (scellés), dans les deux sens, sur des suites de 8 mots.
 */
const EXAM_LEAK_ROOTS = [...LEAK_ROOTS, ['examen blanc publié', `content/${MOCK_ROOT}`]];
const MOCK_LEAK_ROOTS = [...LEAK_ROOTS, ['examen de passage publié', 'content/de-examens']];

/** Segments d'un texte pour la recherche de fuites : lignes, partie allemande des lignes glosées, sans marqueur. */
function leakSegments(value) {
  return String(value ?? '').split('\n').filter((line) => !/^\s*\[fr\??\]/.test(line)).map((line) => germanPart(line));
}
const leakTokens = (segment) => segment.toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Suites de n mots d'un segment (clés de l'index). */
function shingles(segment, size) {
  const tokens = leakTokens(segment);
  const found = [];
  for (let index = 0; index + size <= tokens.length; index++) found.push(tokens.slice(index, index + size).join(' '));
  return found;
}
/** Index des suites de n mots : suite → { owner (premier propriétaire), owners (nombre de propriétaires distincts) }. */
function addToIndex(index, owner, segments, size) {
  for (const segment of segments) {
    for (const key of shingles(segment, size)) {
      const entry = index.get(key);
      if (!entry) index.set(key, { owner, last: owner, owners: 1 });
      else if (entry.last !== owner) Object.assign(entry, { last: owner, owners: entry.owners + 1 });
    }
  }
}
const scriptText = (media) => (Array.isArray(media?.script) ? media.script.map((line) => line.text ?? '').filter(Boolean) : []);
/** Textes d'une activité (cours, banque) ou d'une partie d'évaluation : leçon, questions, choix, missions. */
function activityTexts(activity) {
  return [activity.lesson?.description, activity.instructions, activity.mission?.oral?.prompt, activity.mission?.written?.prompt,
    ...(activity.questions ?? []).flatMap((question) => [question.prompt, question.text, ...(question.options ?? []).map((option) => option.label)])]
    .flatMap(leakSegments);
}
/** Racine construite → propriétaires (activité, son, partie) et leurs textes. */
function* rootOwners(label, directory, { skipVariant = null } = {}) {
  for (const levelId of availableLevels(directory)) {
    let level;
    try {
      level = JSON.parse(readFileSync(join(directory, levelId, 'level.json'), 'utf8'));
    } catch {
      continue;
    }
    for (const entry of level.modules ?? []) {
      const file = join(directory, levelId, entry.file ?? '');
      if (!existsSync(file)) continue;
      const module = JSON.parse(readFileSync(file, 'utf8'));
      for (const activity of module.activities ?? []) yield [`${label} ${activity.id}`, activityTexts(activity)];
      for (const media of module.media ?? []) yield [`${label} ${media.key}`, scriptText(media).flatMap(leakSegments)];
    }
    for (const assessment of level.assessments ?? []) {
      for (const part of assessment.parts ?? []) yield [`${label} ${levelId}-${assessment.kind}-${part.id}`, activityTexts(part)];
    }
    if (level.diagnostic) yield [`${label} ${levelId}-diagnostic`, activityTexts({ questions: level.diagnostic.questions })];
    const examMedia = new Map((level.media ?? []).map((media) => [media.key, media]));
    if (level.kind !== 'exam' && level.kind !== 'mock') {
      for (const media of level.media ?? []) yield [`${label} ${media.key}`, scriptText(media).flatMap(leakSegments)];
      continue;
    }
    // Sujets de passage (<niveau>-<n>) et sujets d'examen blanc (<niveau>-m<n>) : un propriétaire par sujet.
    for (const entry of level.variants ?? []) {
      const key = level.kind === 'mock' ? `${levelId}-m${entry.number}` : `${levelId}-${entry.number}`;
      const file = join(directory, levelId, entry.file ?? '');
      if (key === skipVariant || !existsSync(file)) continue;
      const variant = JSON.parse(readFileSync(file, 'utf8'));
      yield [`${label} ${key}`, examVariantTexts(variant, level, examMedia)];
    }
  }
}
/**
 * Textes propres d'une variante : documents (consigne imposée et bornes retirées), questions, choix et sons placés. Un
 * même propriétaire par variante (ses explications et ses images reprennent ses textes sans fuite).
 */
function examVariantTexts(variant, level, mediaByKey) {
  const structure = new Map(variantShapes(variant, level).map((part) => [partPlace(part), part]));
  const segments = [];
  for (const part of variant.parts ?? []) {
    segments.push(...leakSegments(examOwnText(part, structure.get(partPlace(part)), level.levelId)));
    for (const question of part.questions ?? []) segments.push(...leakSegments(question.prompt), ...(question.options ?? []).map((option) => option.label));
    for (const key of new Set((part.placements ?? []).map((placement) => placement.media))) segments.push(...scriptText(mediaByKey.get(key)).flatMap(leakSegments));
  }
  return segments;
}
/**
 * Structure imposée d'un sujet : level.exam.parts (passage) ou, pour un examen blanc, celle de son format
 * (level.mock.formats.<id>.parts). Place d'une partie : épreuve, compétence notée (l'épreuve par défaut) et numéro.
 */
function variantShapes(variant, level) {
  if (level.kind === 'mock') return level.mock?.formats?.[variant.format?.id]?.parts ?? [];
  return level.exam?.parts ?? [];
}
const partPlace = (part) => `${part?.section}-${part?.skill ?? part?.section}-${part?.teil}`;
/** Texte propre d'une partie : consigne servie sans la consigne imposée (tête) ni le rappel des bornes (fin). */
function examOwnText(part, shape, levelId) {
  let value = String(part.instructions ?? '');
  if (shape?.consigne && value.startsWith(shape.consigne)) value = value.slice(shape.consigne.length);
  const bounds = shape?.production ? productionBounds(levelId, shape.production) : null;
  if (bounds && value.includes(bounds)) value = value.replace(bounds, '');
  return value.trim();
}

const leakIndexes = new Map();
/**
 * Index des racines de référence (cours, banques P2 et, selon le contrôle, examens blancs ou sujets de passage publiés),
 * construit une fois par contrôle et par liste de racines.
 */
function referenceIndex(size, roots = EXAM_LEAK_ROOTS) {
  const cacheKey = `${size}|${roots.map(([, path]) => path).join('|')}`;
  if (leakIndexes.has(cacheKey)) return leakIndexes.get(cacheKey);
  const index = new Map();
  for (const [label, path] of roots) {
    const directory = join(root, path);
    if (!existsSync(directory)) continue;
    for (const [owner, segments] of rootOwners(label, directory)) addToIndex(index, owner, segments, size);
  }
  leakIndexes.set(cacheKey, index);
  return index;
}

/** Réglages d'un niveau d'examens : compétences, critères, seuil, ni diagnostic ni évaluation ni module, présentation. */
function checkExamSettings(where, level) {
  const settings = level.settings ?? {};
  if (COMPETENCES.some((competence) => !(settings.expectedCompetences ?? []).includes(competence))) fail(where, 'les quatre compétences sont attendues');
  sized(where, settings.successCriteria, 20, 2000, 'les critères de réussite (settings.successCriteria)');
  if (!(settings.passPercent >= 50 && settings.passPercent <= 80)) fail(where, 'seuil de réussite de 50 à 80 %');
  for (const field of ['reviewMinutes', 'midtermMinutes', 'finalMinutes']) if (settings[field] !== 0) fail(where, `${field} : 0 pour une banque d’examens`);
  if (level.diagnostic) fail(where, 'une banque d’examens n’a pas de diagnostic');
  if ((level.assessments ?? []).length) fail(where, 'une banque d’examens n’a ni bilan ni examen blanc (assessments vide)');
  if ((level.modules ?? []).length) fail(where, 'une banque d’examens n’a ni module ni activité (variantes seulement)');
  if (level.catalogue) fail(where, 'une banque d’examens ne modifie pas le niveau du catalogue (pas de bloc catalogue)');
  sized(`${where} › bank`, level.bank?.title, 3, 120, 'le titre de la banque');
  if (!text(level.bank?.description).includes(NON_AFFILIATION)) fail(`${where} › bank`, 'description : mention de non-affiliation attendue');
}

/** Structure imposée (level.exam) comparée au profil d'examen du niveau (écarts résumés pour un examen d'essai). */
function checkExamStructure(where, level, exam, essai) {
  const structure = level.exam ?? {};
  const sections = Array.isArray(structure.sections) ? structure.sections : [];
  const parts = Array.isArray(structure.parts) ? structure.parts : [];
  if (sections.map((section) => section?.section).join(',') !== SECTION_ORDER.join(',')) {
    fail(where, `exam.sections : les quatre épreuves dans l’ordre ${SECTION_ORDER.join(', ')}`);
  }
  const deviations = [];
  const report = essai ? (message) => deviations.push(message) : (message) => fail(where, message);
  for (const section of sections) {
    const at = `${where} › ${section?.section}`;
    const own = parts.filter((part) => part.section === section?.section);
    const expected = exam.sections?.[section?.section];
    sized(at, section?.label, 3, 120, 'le libellé');
    sized(at, section?.strategies, 20, EXAM_LIMITS.strategies, 'les stratégies');
    if (!(section?.passPercent >= exam.passPercent[0] && section?.passPercent <= exam.passPercent[1])) fail(at, `passPercent : ${exam.passPercent.join(' à ')}`);
    const [low, high] = exam.sectionMinutes;
    if (!Number.isInteger(section?.minutes) || section.minutes < low || section.minutes > high) fail(at, `minutes : ${low} à ${high}`);
    const numbers = own.map((part) => part.teil).sort((left, right) => left - right);
    if (!own.length || numbers.some((teil, index) => teil !== index + 1)) fail(at, `parties numérotées 1 à ${own.length} sans trou`);
    const points = own.reduce((total, part) => total + (part.maxPoints ?? 0), 0);
    const minutes = own.reduce((total, part) => total + (part.estimatedMinutes ?? 0), 0);
    const items = own.reduce((total, part) => total + (part.items ?? 0), 0);
    if (section?.maxPoints !== points) fail(at, `maxPoints ${section?.maxPoints} : somme des parties ${points} attendue`);
    if (section?.minutes !== minutes) fail(at, `durée des parties ${minutes} min pour une épreuve de ${section?.minutes} min`);
    if (!expected) continue;
    if (own.length !== expected.parts) report(`${section.section} : ${expected.parts} parties attendues par le profil (${own.length})`);
    if (section.minutes !== expected.minutes) report(`${section.section} : ${expected.minutes} min attendues par le profil (${section.minutes})`);
    if (points !== expected.points) report(`${section.section} : ${expected.points} points attendus par le profil (${points})`);
    if (items !== expected.items) report(`${section.section} : ${expected.items} questions attendues par le profil (${items})`);
  }
  for (const part of parts) {
    const at = `${where} › ${part.section} Teil ${part.teil}`;
    if (part.mode === 'closed') {
      if (!(part.items >= exam.partQuestions[0] && part.items <= exam.partQuestions[1]) || part.maxPoints !== part.items) {
        fail(at, `${exam.partQuestions.join(' à ')} questions, un point chacune`);
      }
      if (!Array.isArray(part.formats) || !part.formats.length) fail(at, 'formats des questions attendus');
    } else {
      const criteria = part.criteria ?? [];
      if (criteria.length < exam.criteria[0] || criteria.length > exam.criteria[1]) fail(at, `grille de ${exam.criteria.join(' à ')} critères`);
      if (criteria.reduce((total, criterion) => total + criterion.maxPoints, 0) !== exam.criteriaPoints) fail(at, `grille sur ${exam.criteriaPoints} points`);
      if (!part.production) fail(at, 'bornes de la production attendues (production)');
    }
    sized(at, part.consigne, 10, 1000, 'la consigne imposée');
  }
  const questions = parts.reduce((total, part) => total + (part.items ?? 0), 0);
  const productions = parts.filter((part) => part.mode !== 'closed').length;
  if (questions !== exam.questions) report(`${exam.questions} questions par variante attendues par le profil (${questions})`);
  if (productions !== exam.productions) report(`${exam.productions} productions par variante attendues par le profil (${productions})`);
  if (parts.length > exam.maxParts) fail(where, `${exam.maxParts} parties au plus par variante (${parts.length})`);
  const minutes = sections.reduce((total, section) => total + (section.minutes ?? 0), 0);
  if (structure.minutes !== minutes) fail(where, `exam.minutes ${structure.minutes} : somme des épreuves ${minutes} attendue`);
  if (structure.writtenMinutes !== minutes - (sections.find((section) => section.section === 'sprechen')?.minutes ?? 0)) {
    fail(where, 'exam.writtenMinutes : durée de Lesen, Hören et Schreiben attendue');
  }
  if (deviations.length) warn(where, `essai : structure réduite, ${deviations.length} écart(s) au profil d’examen (${deviations[0]}…)`);
}

/** Une variante : présentation, épreuves identiques à la structure, parties, questions, grilles, supports, marqueurs. */
function checkExamVariant(file, variant, level, context) {
  const { levelId, profile, exam, keys, used, partial } = context;
  const where = `${basename(dirname(file))}/${basename(file)}`;
  const number = variant.number;
  if (!Number.isInteger(number) || number < 1 || number > 26) fail(where, 'number : 1 à 26');
  if (variant.key !== `${levelId}-${number}`) fail(where, `key : ${levelId}-${number} attendu`);
  sized(where, variant.title, 3, EXAM_LIMITS.title, 'le titre');
  sized(where, variant.description, 20, EXAM_LIMITS.description, 'la présentation');
  if (!text(variant.description).replace(/'/g, '’').includes(NON_AFFILIATION)) fail(where, 'présentation : mention de non-affiliation attendue');
  if (!Array.isArray(variant.sources) || !variant.sources.length) fail(where, 'indiquer au moins une source');
  if (JSON.stringify(variant.sections) !== JSON.stringify(level.exam?.sections)) fail(where, 'épreuves différentes de la structure imposée (level.json, exam.sections)');
  checkMarkers(where, variant, { format: 6, profile, scope: 'exam' });
  const structure = level.exam?.parts ?? [];
  const byPlace = new Map((variant.parts ?? []).map((part) => [`${part.section}-${part.teil}`, part]));
  for (const shape of structure) if (!byPlace.has(`${shape.section}-${shape.teil}`)) (partial ? warn : fail)(where, `${shape.section} Teil ${shape.teil} manquante`);
  const ids = new Set();
  const closedQuestions = [];
  for (const part of variant.parts ?? []) {
    const at = `${where} › ${part.id}`;
    const shape = structure.find((entry) => entry.section === part.section && entry.teil === part.teil);
    if (!shape) {
      fail(at, 'partie hors de la structure imposée');
      continue;
    }
    if (part.id !== `${levelId}-e${number}-${part.section}-${part.teil}` || ids.has(part.id) || part.id.length > 64) {
      fail(at, `identifiant ${levelId}-e${number}-${part.section}-${part.teil} attendu`);
    }
    ids.add(part.id);
    for (const key of ['maxPoints', 'competence', 'mode', 'estimatedMinutes']) if (part[key] !== shape[key]) fail(at, `${key} : ${shape[key]} imposé`);
    sized(at, part.title, 3, EXAM_LIMITS.title, 'le titre');
    const instructions = text(part.instructions);
    if (instructions.length > EXAM_LIMITS.instructions) fail(at, `consigne servie de ${instructions.length} caractères (${EXAM_LIMITS.instructions} au plus)`);
    else if (instructions.length > exam.instructionsChars[0]) warn(at, `consigne servie de ${instructions.length} caractères (${exam.instructionsChars[0]} conseillés au plus)`);
    if (!instructions.startsWith(shape.consigne)) fail(at, 'la consigne servie commence par la consigne imposée (build-exercices.mjs)');
    if (!examOwnText(part, shape, levelId)) fail(at, 'document de la partie vide');
    const announce = ANNOUNCES_CORRECTION.exec(instructions);
    if (announce) fail(at, `le texte annonce un corrigé (« ${announce[0].trim()} ») : aucun corrigé à l’examen`);
    const questions = part.questions ?? [];
    if (part.mode === 'closed') {
      checkQuestions(at, questions, { min: shape.items, max: shape.items, typed: true, format: 6, enforced: true, profile,
        activityId: part.id, trueFalse: true });
      questions.forEach((question, index) => {
        if (questionType(question) !== 'choice') return;
        const expected = examFormatAt(shape.formats ?? [], index);
        const found = examFormatOf(question);
        if (expected && !formatAccepts(expected, found)) fail(`${at} › question ${question.id}`, `format ${found} : ${expected} imposé`);
      });
      closedQuestions.push(...questions);
      if ((part.criteria ?? []).length) fail(at, 'une partie fermée n’a pas de grille');
    } else {
      if (questions.length) fail(at, 'une production n’a pas de questions');
      const criteria = part.criteria ?? [];
      const shapeIds = (shape.criteria ?? []).map((criterion) => criterion.id).join(',');
      if (criteria.map((criterion) => criterion.id).join(',') !== shapeIds) fail(at, `critères ${shapeIds} imposés`);
      if (criteria.some((criterion) => !Number.isInteger(criterion.maxPoints) || criterion.maxPoints < 1)) fail(at, 'critères d’un point au moins');
      if (criteria.reduce((total, criterion) => total + (criterion.maxPoints ?? 0), 0) !== part.maxPoints) {
        fail(at, `grille sur ${part.maxPoints} points attendue (somme des critères)`);
      }
      for (const criterion of criteria) sized(`${at} › critère ${criterion.id}`, criterion.label, 3, EXAM_LIMITS.criterion, 'le libellé');
      if (JSON.stringify(part.production) !== JSON.stringify(shape.production)) fail(at, 'bornes de la production différentes de la structure imposée');
    }
    checkPlacements(at, part.placements, questions, keys, used);
    for (const placement of part.placements ?? []) {
      if (placement.transcriptVisibility !== 'hidden') fail(`${at} › support ${placement.media}`, 'transcription masquée (hidden) dans un examen');
      if (!String(placement.media).startsWith(`${levelId}-e${number}-`)) fail(`${at} › support ${placement.media}`, `média d’une autre variante (préfixe ${levelId}-e${number}-)`);
    }
    const distinct = (kind) => new Set((part.placements ?? []).filter((placement) => keys.get(placement.media)?.kind === kind)
      .map((placement) => placement.media)).size;
    if (distinct('audio') !== shape.supports?.audio) fail(at, `${shape.supports?.audio} son(s) imposé(s) (${distinct('audio')})`);
    if (distinct('image') !== shape.supports?.images) warn(at, `${shape.supports?.images} image(s) prévue(s) (${distinct('image')})`);
    if (part.section === 'hoeren' && !distinct('audio')) fail(at, 'une partie d’écoute a un son');
  }
  checkBankChoices(where, closedQuestions, exam.choiceBalance);
}

/**
 * Formes parallèles : longueur du texte propre d'une même partie à ±20 % de la moyenne des variantes, durée de ses sons à
 * ±25 % (mesurée après synthèse, estimée d'après le script avant : avertissement seulement).
 */
function checkExamParity(where, level, variants, keys, exam, shapes = level.exam?.parts ?? []) {
  for (const shape of shapes) {
    const place = `${shape.skill ?? shape.section} Teil ${shape.teil}`;
    const parts = variants.map((variant) => [variant.number, (variant.parts ?? []).find((part) => partPlace(part) === partPlace(shape))])
      .filter(([, part]) => part);
    if (parts.length < 2) continue;
    const words = parts.map(([number, part]) => [number, wordCount(examOwnText(part, shape, level.levelId))]);
    const meanWords = words.reduce((total, [, count]) => total + count, 0) / words.length;
    const longer = words.filter(([, count]) => Math.abs(count - meanWords) > meanWords * exam.parity.text);
    if (meanWords >= 30 && longer.length) {
      need(`${where} › ${place}`, `textes de longueurs trop différentes (${words.map(([number, count]) => `sujet ${number} : ${count} mots`).join(', ')} ; `
        + `±${Math.round(exam.parity.text * 100)} % de la moyenne)`, false);
    }
    const sounds = parts.map(([number, part]) => {
      const list = [...new Set((part.placements ?? []).map((placement) => placement.media))].map((key) => keys.get(key))
        .filter((media) => media?.kind === 'audio').map(soundSeconds).filter(Boolean);
      return [number, list.reduce((total, sound) => total + sound.seconds, 0), list.some((sound) => sound.estimated)];
    }).filter(([, seconds]) => seconds > 0);
    if (sounds.length < 2) continue;
    const meanSeconds = sounds.reduce((total, [, seconds]) => total + seconds, 0) / sounds.length;
    if (sounds.some(([, seconds]) => Math.abs(seconds - meanSeconds) > meanSeconds * exam.parity.audio)) {
      const estimated = sounds.some(([, , guess]) => guess);
      (estimated ? warn : fail)(`${where} › ${place}`, `sons de durées trop différentes (${sounds.map(([number, seconds]) => `sujet ${number} : ${Math.round(seconds)} s`).join(', ')}`
        + ` ; ±${Math.round(exam.parity.audio * 100)} %${estimated ? ', estimées d’après les scripts' : ''})`);
    }
  }
  // Structure identique entre variantes (le catalogue refuse la publication sinon).
  const shapeOf = (variant) => JSON.stringify((variant.parts ?? []).map((part) => [part.section, part.skill ?? part.section, part.teil, part.mode, part.maxPoints,
    (part.questions ?? []).length, (part.criteria ?? []).map((criterion) => `${criterion.id}:${criterion.maxPoints}`)]));
  const reference = variants[0] ? shapeOf(variants[0]) : null;
  for (const variant of variants.slice(1)) if (shapeOf(variant) !== reference) fail(where, `sujet ${variant.number} : structure différente du sujet ${variants[0].number}`);
}

/**
 * Fuites : aucune suite de huit mots commune avec les cours, les banques P2, les examens blancs publiés (content/de-blancs)
 * ou une autre variante (formules exceptées).
 */
function checkExamLeaks(where, level, variants, directory, { essai }) {
  const exam = profileOf(level.levelId, { warn: () => {} })?.bank?.exam ?? {};
  const size = exam.sharedWords ?? 8;
  const formula = exam.formulaOwners ?? 3;
  const reference = referenceIndex(size, EXAM_LEAK_ROOTS);
  // Variantes de la racine contrôlée (tous niveaux) et, hors essai, celles de content/de-examens (sauf les mêmes sujets).
  const exams = new Map();
  const collect = (owner, segments) => {
    for (const segment of segments) {
      for (const key of shingles(segment, size)) {
        if (!exams.has(key)) exams.set(key, new Set());
        exams.get(key).add(owner);
      }
    }
  };
  const rootDir = dirname(directory);
  for (const [owner, segments] of rootOwners('examen', rootDir)) collect(owner, segments);
  const published = join(root, 'content', EXAM_ROOT);
  if (!essai && resolve(rootDir) !== resolve(published) && existsSync(published)) {
    const own = new Set(variants.map((variant) => `${level.levelId}-${variant.number}`));
    for (const [owner, segments] of rootOwners('examen publié', published)) if (!own.has(owner.split(' ').pop())) collect(owner, segments);
  }
  const mediaByKey = new Map((level.media ?? []).map((media) => [media.key, media]));
  for (const variant of variants) {
    const self = `examen ${level.levelId}-${variant.number}`;
    const leaks = new Map();
    for (const segment of examVariantTexts(variant, level, mediaByKey)) {
      for (const key of shingles(segment, size)) {
        const course = reference.get(key);
        const others = [...(exams.get(key) ?? [])].filter((owner) => owner !== self);
        const owners = (course?.owners ?? 0) + others.length;
        // Présente chez trois propriétaires au moins : formule (consigne, salutation), pas un contenu.
        if (!owners || owners >= formula) continue;
        const source = course?.owner ?? others[0];
        if (!leaks.has(source)) leaks.set(source, key);
      }
    }
    for (const [source, key] of leaks) fail(`${where} › sujet ${variant.number}`, `suite de ${size} mots commune avec ${source} (« ${clipText(key, 80)} ») : réécrire`);
  }
}

/** Niveau d'examens de passage (genre exam) : réglages, structure, variantes, parité, fuites, médias, crédits, taille. */
function checkExamLevel(directory, level) {
  const rootName = basename(dirname(directory));
  const where = `${rootName}/${basename(directory)}/level.json`;
  mediaRoot = join(directory, '..', 'media');
  const profile = profileOf(level.levelId, { warn: (message) => warn(where, message) }) ?? PROFILES.b2;
  const exam = profile.bank?.exam;
  const partial = level.partial === true;
  const essai = level.essai === true;
  const code = String(level.levelId ?? '').toUpperCase();
  if (!exam) {
    fail(where, `aucun profil d’examen pour ${level.levelId} (level-profiles.mjs, bank.exam)`);
    return;
  }
  if (!LEVEL_ID.test(level.levelId ?? '') || level.levelId !== basename(directory)) fail(where, `levelId attendu : nom du dossier (${basename(directory)})`);
  if (level.format !== 6) fail(where, `format 6 attendu (actuellement ${level.format})`);
  if (rootName !== EXAM_ROOT) warn(where, `racine « ${rootName} » : ${EXAM_ROOT} attendue`);
  checkExamSettings(where, level);
  checkExamStructure(where, level, exam, essai);
  const keys = new Map();
  checkMedia(where, level.media ?? [], keys, profile);
  for (const media of level.media ?? []) {
    const at = `${where} › média ${media.key}`;
    if (!/^[abc][12]-e\d{1,2}-/.test(media.key ?? '') || !media.key.startsWith(`${level.levelId}-e`)) fail(at, `clé ${level.levelId}-e<numéro>-… attendue`);
    if (media.kind === 'audio' && media.native) fail(at, 'un examen n’emploie que des sons de synthèse (Kerstin, Thorsten)');
    for (const line of media.script ?? []) {
      if ('pause' in line) continue;
      const model = knownVoices[line.voice]?.model ?? line.voice;
      if (!EXAM_VOICE_MODEL.test(String(model)) && !BASE_VOICE_NAMES.has(line.voice)) fail(at, `voix « ${line.voice} » : Kerstin, Thorsten ou leurs variantes seulement (jamais MLS)`);
    }
  }
  const variants = [];
  const used = new Set();
  const entries = Array.isArray(level.variants) ? level.variants : [];
  for (const entry of entries) {
    const file = join(directory, entry.file ?? '');
    if (!existsSync(file)) {
      fail(where, `variante ${entry.file} introuvable`);
      continue;
    }
    const variant = JSON.parse(readFileSync(file, 'utf8'));
    if (variant.number !== entry.number || variant.key !== entry.key || variant.title !== entry.title) fail(where, `${entry.file} : numéro, clé et titre de level.json attendus`);
    checkExamVariant(file, variant, level, { levelId: level.levelId, profile, exam, keys, used, partial });
    variants.push(variant);
  }
  const numbers = variants.map((variant) => variant.number);
  if (new Set(numbers).size !== numbers.length) fail(where, 'numéro de variante en double');
  if (!partial) {
    const planned = level.exam?.plannedVariants ?? [];
    const absent = planned.filter((number) => !numbers.includes(number));
    if (absent.length) fail(where, `variante(s) prévue(s) absente(s) : ${absent.join(', ')}`);
    if (variants.length < exam.variants) fail(where, `${exam.variants} variantes au moins (${variants.length}) : le catalogue en exige 3 pour publier`);
  }
  for (const media of level.media ?? []) if (!used.has(media.key)) fail(`${where} › média ${media.key}`, 'jamais utilisé');
  checkExamParity(where, level, variants, keys, exam);
  checkExamLeaks(where, level, variants, directory, { essai });
  const sounds = [...keys.values()].filter((item) => item.kind === 'audio');
  const manifest = checkBankSounds(where, sounds, profile, code);
  const images = [...keys.values()].filter((item) => item.kind === 'image');
  const missingImages = images.filter((item) => !existsSync(join(mediaRoot, 'images', `${item.key}.${item.photo ? 'jpg' : 'png'}`))).length;
  if (missingImages) warn(where, `${missingImages} image(s) pas encore rendues (render-images.mjs --content …)`);
  const creditsFile = join(mediaRoot, 'credits.json');
  const libreFiles = [...keys.values()].map((item) => item.photo?.file ?? item.native?.file).filter(isLibre);
  const textFiles = variants.flatMap((variant) => variant.parts ?? []).flatMap((part) => part.credits ?? []);
  if (!existsSync(creditsFile)) warn(where, `crédits absents (${creditsFile}) : build-exercices.mjs --kind examen les compose`);
  else {
    const credited = new Set((JSON.parse(readFileSync(creditsFile, 'utf8')).sources ?? []).map((source) => source.file).filter(Boolean));
    const absent = [...new Set([...libreFiles, ...textFiles])].filter((file) => !credited.has(file));
    if (absent.length) fail(where, `crédits incomplets (${listed(absent)}) : reconstruire avec build-exercices.mjs --kind examen`);
  }
  let size = null;
  if (!partial) {
    const assets = new Map([...keys.keys()].map((key) => [key, { assetId: `a-${key}`.slice(0, 60), version: 1 }]));
    try {
      size = Buffer.byteLength(JSON.stringify(buildDocument({ ...level, modules: [], variants }, assets, { manifest })));
      if (size > MAX_BODY) fail(where, `document d’import de ${(size / 1024).toFixed(0)} Ko : 2 Mo au plus`);
      else if (size > MAX_BODY * 0.85) warn(where, `document d’import de ${(size / 1024).toFixed(0)} Ko, proche de la limite de 2 Mo`);
    } catch (error) {
      fail(where, `document d’import impossible à construire : ${error.message}`);
    }
  }
  const parts = variants.flatMap((variant) => variant.parts ?? []);
  console.log(`${code} · examens${partial ? ' (aperçu partiel)' : ''}${essai ? ' (essai)' : ''} · ${variants.length} variante(s) · ${parts.length} partie(s) · `
    + `${parts.reduce((total, part) => total + (part.questions ?? []).length, 0)} questions · ${parts.filter((part) => part.mode !== 'closed').length} production(s) · `
    + `${level.exam?.minutes ?? 0} min par variante · ${sounds.length} sons · ${images.length} images${size !== null ? ` · document d’import ${(size / 1024).toFixed(0)} Ko` : ''}`);
}

// --- Examens blancs (EVO-018, EVO-020, genre mock, build-exercices.mjs --kind blanc, content/blancs/README.md) -------------
// Racine content/de-blancs : un niveau par dossier, level.json (structures des formats du niveau, médias de tous les
// sujets) et subject-<n>.json (un sujet avec son descripteur de format). Profils : level-profiles.mjs, MOCK et MOCK_FORMATS.
/** Logo ou nom d'un organisme certificateur : jamais dans les parties d'un sujet ni dans ses médias (décision Q6). */
const CERTIFIER = /(?<!\p{L})(?:logos?|goethe-(?:institut|zertifikat)|telc|ösd|osd|testdaf)(?!\p{L})/iu;
const LIST_IDS = 'abcdefghijklmno';
const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right);

/**
 * Structures des formats du niveau (level.mock.formats) : descripteur identique à content/blancs/formats.mjs, épreuves dans
 * l'ordre du format, compétences notées et parties numérotées, durées (préparation de l'oral comprise), points, questions,
 * listes partagées, grilles et bornes ; écarts au profil du format résumés pour un essai.
 */
function checkMockFormats(where, level, essai) {
  const formats = isObject(level.mock?.formats) ? level.mock.formats : {};
  const deviations = [];
  const report = essai ? (message) => deviations.push(message) : (message) => fail(where, message);
  if (!Object.keys(formats).length) fail(where, 'mock.formats : structure d’au moins un format attendue');
  for (const [id, entry] of Object.entries(formats)) {
    const at = `${where} › mock.formats.${id}`;
    const format = formatOf(id);
    const profile = MOCK_FORMATS[id];
    if (!format || !profile) {
      fail(at, 'format inconnu (content/blancs/formats.mjs)');
      continue;
    }
    if (format.levelId !== level.levelId) fail(at, `format du niveau ${format.levelId}`);
    if (!sameJson(entry.format, descripteur(format))) fail(at, 'descripteur différent de content/blancs/formats.mjs : reconstruire (build-exercices.mjs --kind blanc)');
    if (Buffer.byteLength(JSON.stringify(entry.format ?? {})) > MOCK.descriptorBytes) fail(at, `descripteur de ${MOCK.descriptorBytes} octets au plus`);
    const sections = Array.isArray(entry.sections) ? entry.sections : [];
    const parts = Array.isArray(entry.parts) ? entry.parts : [];
    if (sections.map((section) => section?.section).join(',') !== format.order.join(',')) fail(at, `épreuves dans l’ordre du format (${format.order.join(', ')})`);
    for (const section of sections) {
      const sectionAt = `${at} › ${section?.section}`;
      const expected = profile.sections[section?.section];
      sized(sectionAt, section?.label, 3, 120, 'le libellé');
      sized(sectionAt, section?.strategies, 20, EXAM_LIMITS.strategies, 'les stratégies');
      if (!(section?.passPercent >= MOCK.passPercent[0] && section?.passPercent <= MOCK.passPercent[1])) fail(sectionAt, `passPercent : ${MOCK.passPercent.join(' à ')}`);
      if (!Number.isInteger(section?.minutes) || section.minutes < MOCK.sectionMinutes[0] || section.minutes > MOCK.sectionMinutes[1]) {
        fail(sectionAt, `minutes : ${MOCK.sectionMinutes.join(' à ')}`);
      }
      const own = parts.filter((part) => part.section === section?.section);
      const points = own.reduce((total, part) => total + (part.maxPoints ?? 0), 0);
      const minutes = own.reduce((total, part) => total + (part.estimatedMinutes ?? 0), 0);
      const preparation = section?.section === 'sprechen' ? entry.preparationMinutes ?? 0 : 0;
      if (section?.maxPoints !== points) fail(sectionAt, `maxPoints ${section?.maxPoints} : somme des parties ${points} attendue`);
      if (minutes !== section?.minutes - preparation) {
        fail(sectionAt, `durée des parties ${minutes} min : ${section?.minutes - preparation} attendues (épreuve de ${section?.minutes} min`
          + `${preparation ? `, dont ${preparation} de préparation` : ''})`);
      }
      if (!expected) continue;
      if (section.label !== expected.label) fail(sectionAt, `libellé « ${expected.label} » du format attendu`);
      if (section.minutes !== expected.minutes) report(`${id} › ${section.section} : ${expected.minutes} min attendues par le format (${section.minutes})`);
      for (const skill of expected.skills) {
        const skillParts = own.filter((part) => part.skill === skill);
        const numbers = skillParts.map((part) => part.teil).sort((left, right) => left - right);
        if (numbers.some((teil, index) => teil !== index + 1)) fail(sectionAt, `${skill} : parties numérotées 1 à ${numbers.length} sans trou`);
        const skillProfile = profile.skills[skill];
        const total = skillParts.reduce((sum, part) => sum + (part.maxPoints ?? 0), 0);
        if (skillParts.length !== skillProfile.parts) report(`${id} › ${skill} : ${skillProfile.parts} partie(s) attendue(s) par le format (${skillParts.length})`);
        if (total !== skillProfile.points) report(`${id} › ${skill} : ${skillProfile.points} points attendus par le format (${total})`);
      }
    }
    for (const part of parts) {
      const partAt = `${at} › ${part.skill} Teil ${part.teil}`;
      const skillProfile = profile.skills[part.skill];
      if (!skillProfile || skillProfile.section !== part.section) {
        fail(partAt, `compétence notée « ${part.skill} » hors de l’épreuve ${part.section} dans ce format`);
        continue;
      }
      if (part.mode !== skillProfile.mode || part.competence !== skillProfile.competence) fail(partAt, `mode ${skillProfile.mode} et compétence ${skillProfile.competence} du format attendus`);
      if (!(part.estimatedMinutes >= MOCK.partMinutes[0] && part.estimatedMinutes <= MOCK.partMinutes[1])) fail(partAt, `estimatedMinutes : ${MOCK.partMinutes.join(' à ')}`);
      if (part.mode === 'closed') {
        if (!(part.items >= MOCK.partQuestions[0] && part.items <= MOCK.partQuestions[1]) || part.maxPoints !== part.items) {
          fail(partAt, `${MOCK.partQuestions.join(' à ')} questions, un point chacune`);
        }
        const list = Array.isArray(part.formats) ? part.formats : [];
        if (!list.length) fail(partAt, 'formats des questions attendus');
        const listed = list.some((value) => String(value).split('|').includes('liste'));
        if (listed !== (part.liste !== undefined) || (listed && !(part.liste >= MOCK.liste[0] && part.liste <= MOCK.liste[1]))) {
          fail(partAt, `liste : ${MOCK.liste.join(' à ')} choix partagés, avec le format « liste » seulement`);
        }
      } else {
        const criteria = part.criteria ?? [];
        if (criteria.length < MOCK.criteria[0] || criteria.length > MOCK.criteria[1]) fail(partAt, `grille de ${MOCK.criteria.join(' à ')} critères`);
        if (criteria.reduce((total, criterion) => total + criterion.maxPoints, 0) !== MOCK.criteriaPoints) fail(partAt, `grille sur ${MOCK.criteriaPoints} points`);
        if (!part.production) fail(partAt, 'bornes de la production attendues (production)');
      }
      sized(partAt, part.consigne, 10, 1000, 'la consigne imposée');
    }
    if (parts.length > MOCK.maxParts) fail(at, `${MOCK.maxParts} parties au plus par sujet (${parts.length})`);
    const total = sections.reduce((sum, section) => sum + (section.minutes ?? 0), 0);
    if (entry.minutes !== total) fail(at, `minutes ${entry.minutes} : somme des épreuves ${total} attendue`);
    if (entry.writtenMinutes !== total - (sections.find((section) => section.section === 'sprechen')?.minutes ?? 0)) fail(at, 'writtenMinutes : durée des épreuves écrites attendue');
    if (entry.preparationMinutes !== format.oral.preparationMinutes) fail(at, `preparationMinutes : ${format.oral.preparationMinutes} (format)`);
    const items = parts.reduce((sum, part) => sum + (part.mode === 'closed' ? part.items ?? 0 : 0), 0);
    const productions = parts.filter((part) => part.mode !== 'closed').length;
    if (items !== profile.questions) report(`${id} : ${profile.questions} questions attendues par le format (${items})`);
    if (productions !== profile.productions) report(`${id} : ${profile.productions} productions attendues par le format (${productions})`);
  }
  for (const planned of level.mock?.plannedSubjects ?? []) {
    if (!formats[planned.format]) fail(where, `sujet ${planned.number} prévu au format ${planned.format} : structure absente (mock.formats)`);
  }
  if (deviations.length) warn(where, `essai : structure réduite, ${deviations.length} écart(s) au profil des formats (${deviations[0]}…)`);
  return formats;
}

/** Textes d'une partie qui ne nomment ni organisme ni logo : titre, consigne servie, questions, choix, explications, liste. */
const partWording = (part) => [part.title, part.instructions, ...(part.sharedOptions ?? []).map((option) => option.label),
  ...(part.questions ?? []).flatMap((question) => [question.prompt, question.explanation, ...(question.options ?? []).map((option) => option.label)])]
  .filter(Boolean).join('\n');

/**
 * Un sujet : présentation, mention et descripteur du format, épreuves de la structure du format, parties (compétence notée,
 * identifiant, points, durées, consigne), questions (formats imposés, liste partagée), grilles, supports, marqueurs.
 */
function checkMockSubject(file, subject, level, context) {
  const { levelId, profile, keys, used, partial, formats } = context;
  const where = `${basename(dirname(file))}/${basename(file)}`;
  const number = subject.number;
  if (!Number.isInteger(number) || number < 1 || number > 99) fail(where, 'number : 1 à 99');
  if (subject.key !== `${levelId}-m${number}`) fail(where, `key : ${levelId}-m${number} attendu`);
  if (subject.label !== `Sujet ${number}`) fail(where, `label : « Sujet ${number} » attendu`);
  sized(where, subject.title, 3, EXAM_LIMITS.title, 'le titre');
  sized(where, subject.description, 20, EXAM_LIMITS.description, 'la présentation');
  const id = subject.format?.id;
  const structure = formats[id];
  if (!structure || !formatOf(id)) {
    fail(where, `format « ${id} » sans structure dans level.json (mock.formats)`);
    return;
  }
  if (!sameJson(subject.format, structure.format)) fail(where, 'descripteur de format différent de level.json (mock.formats)');
  const mention = text(subject.format?.mention);
  if (!mention.startsWith('Sujet original LinguaKlar') || !mention.replace(/'/g, '’').includes(NON_AFFILIATION)) {
    fail(where, 'format.mention : « Sujet original LinguaKlar au format de type … LinguaKlar n’est affilié à aucun organisme certificateur. »');
  }
  if (!text(subject.format?.label).startsWith('Format de type ')) fail(where, 'format.label : « Format de type … » (nom exact de l’examen, sans logo)');
  if (!mention || !text(subject.description).includes(mention)) fail(where, 'présentation : mention du format attendue (ajoutée par la construction)');
  if (subject.totalMinutes !== structure.minutes || subject.writtenMinutes !== structure.writtenMinutes) {
    fail(where, `durées du format attendues (totalMinutes ${structure.minutes}, writtenMinutes ${structure.writtenMinutes})`);
  }
  if (!Array.isArray(subject.sources) || !subject.sources.length) fail(where, 'indiquer au moins une source');
  if (!sameJson(subject.sections, structure.sections)) fail(where, 'épreuves différentes de la structure du format (level.json, mock.formats)');
  checkMarkers(where, { ...subject, format: undefined }, { format: 6, profile, scope: 'exam' });
  const shapes = structure.parts ?? [];
  const places = new Set((subject.parts ?? []).map(partPlace));
  for (const shape of shapes) if (!places.has(partPlace(shape))) (partial ? warn : fail)(where, `${shape.skill} Teil ${shape.teil} manquante`);
  const ids = new Set();
  const closedQuestions = [];
  for (const part of subject.parts ?? []) {
    const at = `${where} › ${part.id}`;
    const shape = shapes.find((entry) => partPlace(entry) === partPlace(part));
    if (!shape) {
      fail(at, 'partie hors de la structure du format');
      continue;
    }
    const expectedId = `${levelId}-m${number}-${shape.skill}-${shape.teil}`;
    if (part.id !== expectedId || ids.has(part.id) || part.id.length > 64) fail(at, `identifiant ${expectedId} attendu`);
    ids.add(part.id);
    for (const key of ['skill', 'maxPoints', 'competence', 'mode', 'estimatedMinutes']) if (part[key] !== shape[key]) fail(at, `${key} : ${shape[key]} imposé`);
    sized(at, part.title, 3, EXAM_LIMITS.title, 'le titre');
    const instructions = text(part.instructions);
    if (instructions.length > EXAM_LIMITS.instructions) fail(at, `consigne servie de ${instructions.length} caractères (${EXAM_LIMITS.instructions} au plus)`);
    else if (instructions.length > MOCK.instructionsChars[0]) warn(at, `consigne servie de ${instructions.length} caractères (${MOCK.instructionsChars[0]} conseillés au plus)`);
    if (!instructions.startsWith(shape.consigne)) fail(at, 'la consigne servie commence par la consigne imposée (build-exercices.mjs)');
    if (!examOwnText(part, shape, levelId)) fail(at, 'document de la partie vide');
    const announce = ANNOUNCES_CORRECTION.exec(instructions);
    if (announce) fail(at, `le texte annonce un corrigé (« ${announce[0].trim()} ») : le corrigé n’est servi qu’après la remise`);
    const named = CERTIFIER.exec(partWording(part));
    if (named) fail(at, `« ${named[0]} » : ni logo ni organisme certificateur dans un sujet (mention et descripteur seulement)`);
    const questions = part.questions ?? [];
    if (part.mode === 'closed') {
      const listed = shape.liste !== undefined;
      const shared = Array.isArray(part.sharedOptions) ? part.sharedOptions : null;
      if (listed) {
        const labels = (shared ?? []).map((option) => text(option?.label).toLowerCase());
        if (!shared || shared.length !== shape.liste || shared.some((option, index) => option?.id !== LIST_IDS[index] || !labels[index])
          || new Set(labels).size !== labels.length) {
          fail(at, `sharedOptions : liste partagée de ${shape.liste} choix (a, b, c…) aux libellés distincts attendue`);
        }
        for (const option of shared ?? []) sized(`${at} › liste ${option?.id}`, option?.label, 1, 300, 'le libellé');
      } else if (part.sharedOptions !== undefined) fail(at, 'sharedOptions : réservée aux parties de format « liste »');
      checkQuestions(at, questions, { min: shape.items, max: shape.items, typed: true, format: 6, enforced: true, profile,
        activityId: part.id, trueFalse: true, maxOptions: listed ? shape.liste : 4 });
      const fromList = (question) => Boolean(shared) && sameOptions(question.options, shared);
      questions.forEach((question, index) => {
        if (questionType(question) !== 'choice') return;
        const expected = examFormatAt(shape.formats ?? [], index);
        const found = fromList(question) ? 'liste' : examFormatOf(question);
        if (expected && !formatAccepts(expected, found)) fail(`${at} › question ${question.id}`, `format ${found} : ${expected} imposé`);
      });
      const answers = questions.filter(fromList).map((question) => question.options.find((option) => option.correct === true)?.id).filter(Boolean);
      const counts = answers.reduce((total, answer) => ({ ...total, [answer]: (total[answer] ?? 0) + 1 }), {});
      const repeated = Object.entries(counts).filter(([, count]) => count > 2).map(([answer, count]) => `${answer} (${count} fois)`);
      if (repeated.length) warn(at, `liste partagée : même choix juste plus de deux fois (${repeated.join(', ')}) : varier`);
      closedQuestions.push(...questions.filter((question) => !fromList(question)));
      if ((part.criteria ?? []).length) fail(at, 'une partie fermée n’a pas de grille');
    } else {
      if (questions.length) fail(at, 'une production n’a pas de questions');
      if (part.sharedOptions !== undefined) fail(at, 'sharedOptions : réservée aux parties de format « liste »');
      const criteria = part.criteria ?? [];
      const shapeIds = (shape.criteria ?? []).map((criterion) => criterion.id).join(',');
      if (criteria.map((criterion) => criterion.id).join(',') !== shapeIds) fail(at, `critères ${shapeIds} imposés`);
      if (criteria.some((criterion) => !Number.isInteger(criterion.maxPoints) || criterion.maxPoints < 1)) fail(at, 'critères d’un point au moins');
      if (criteria.reduce((total, criterion) => total + (criterion.maxPoints ?? 0), 0) !== part.maxPoints) fail(at, `grille sur ${part.maxPoints} points attendue (somme des critères)`);
      for (const criterion of criteria) sized(`${at} › critère ${criterion.id}`, criterion.label, 3, EXAM_LIMITS.criterion, 'le libellé');
      if (!sameJson(part.production, shape.production)) fail(at, 'bornes de la production différentes de la structure du format');
    }
    checkPlacements(at, part.placements, questions, keys, used);
    for (const placement of part.placements ?? []) {
      if (placement.transcriptVisibility !== 'hidden') fail(`${at} › support ${placement.media}`, 'transcription masquée (hidden) pendant l’examen blanc');
      if (!String(placement.media).startsWith(`${levelId}-m${number}-`)) fail(`${at} › support ${placement.media}`, `média d’un autre sujet (préfixe ${levelId}-m${number}-)`);
    }
    const distinct = (kind) => new Set((part.placements ?? []).filter((placement) => keys.get(placement.media)?.kind === kind)
      .map((placement) => placement.media)).size;
    if (distinct('audio') !== shape.supports?.audio) fail(at, `${shape.supports?.audio} son(s) imposé(s) (${distinct('audio')})`);
    if (distinct('image') !== shape.supports?.images) warn(at, `${shape.supports?.images} image(s) prévue(s) (${distinct('image')})`);
    if (part.skill === 'hoeren' && !distinct('audio')) fail(at, 'une partie d’écoute a un son');
  }
  checkBankChoices(where, closedQuestions, MOCK.choiceBalance);
}

/**
 * Fuites d'un examen blanc : aucune suite de huit mots commune avec les cours, les banques P2, les sujets de passage publiés
 * (content/de-examens, scellés), les autres sujets de la racine contrôlée ni, hors essai, ceux de content/de-blancs
 * (formules présentes chez trois propriétaires au moins exceptées).
 */
function checkMockLeaks(where, level, subjects, directory, { essai }) {
  const size = MOCK.sharedWords;
  const formula = MOCK.formulaOwners;
  const reference = referenceIndex(size, MOCK_LEAK_ROOTS);
  const others = new Map();
  const collect = (owner, segments) => {
    for (const segment of segments) {
      for (const key of shingles(segment, size)) {
        if (!others.has(key)) others.set(key, new Set());
        others.get(key).add(owner);
      }
    }
  };
  const rootDir = dirname(directory);
  for (const [owner, segments] of rootOwners('examen blanc', rootDir)) collect(owner, segments);
  const published = join(root, 'content', MOCK_ROOT);
  if (!essai && resolve(rootDir) !== resolve(published) && existsSync(published)) {
    const own = new Set(subjects.map((subject) => `${level.levelId}-m${subject.number}`));
    for (const [owner, segments] of rootOwners('examen blanc publié', published)) if (!own.has(owner.split(' ').pop())) collect(owner, segments);
  }
  const mediaByKey = new Map((level.media ?? []).map((media) => [media.key, media]));
  for (const subject of subjects) {
    const self = `examen blanc ${level.levelId}-m${subject.number}`;
    const leaks = new Map();
    for (const segment of examVariantTexts(subject, level, mediaByKey)) {
      for (const key of shingles(segment, size)) {
        const course = reference.get(key);
        const shared = [...(others.get(key) ?? [])].filter((owner) => owner !== self);
        const owners = (course?.owners ?? 0) + shared.length;
        if (!owners || owners >= formula) continue;
        const source = course?.owner ?? shared[0];
        if (!leaks.has(source)) leaks.set(source, key);
      }
    }
    for (const [source, key] of leaks) fail(`${where} › sujet ${subject.number}`, `suite de ${size} mots commune avec ${source} (« ${clipText(key, 80)} ») : réécrire`);
  }
}

/**
 * Niveau d'examens blancs (genre mock) : réglages, structures des formats, médias (clés, voix, aucun logo), sujets,
 * parité entre sujets d'un même format, fuites, sons, images, crédits et taille du document d'import.
 */
function checkMockLevel(directory, level) {
  const rootName = basename(dirname(directory));
  const where = `${rootName}/${basename(directory)}/level.json`;
  mediaRoot = join(directory, '..', 'media');
  const profile = profileOf(level.levelId, { warn: (message) => warn(where, message) }) ?? PROFILES.b2;
  const partial = level.partial === true;
  const essai = level.essai === true;
  const code = String(level.levelId ?? '').toUpperCase();
  if (!LEVEL_ID.test(level.levelId ?? '') || level.levelId !== basename(directory)) fail(where, `levelId attendu : nom du dossier (${basename(directory)})`);
  if (level.format !== 6) fail(where, `format 6 attendu (actuellement ${level.format})`);
  if (rootName !== MOCK_ROOT) warn(where, `racine « ${rootName} » : ${MOCK_ROOT} attendue`);
  checkExamSettings(where, level);
  const formats = checkMockFormats(where, level, essai);
  const keys = new Map();
  checkMedia(where, level.media ?? [], keys, profile);
  for (const media of level.media ?? []) {
    const at = `${where} › média ${media.key}`;
    if (!/^[abc][12]-m\d{1,2}-/.test(media.key ?? '') || !media.key.startsWith(`${level.levelId}-m`)) fail(at, `clé ${level.levelId}-m<numéro>-… attendue`);
    if (media.kind === 'audio' && media.native) fail(at, 'un examen blanc n’emploie que des sons de synthèse (Kerstin, Thorsten)');
    for (const line of media.script ?? []) {
      if ('pause' in line) continue;
      const model = knownVoices[line.voice]?.model ?? line.voice;
      if (!EXAM_VOICE_MODEL.test(String(model)) && !BASE_VOICE_NAMES.has(line.voice)) fail(at, `voix « ${line.voice} » : Kerstin, Thorsten ou leurs variantes seulement (jamais MLS)`);
    }
    const named = CERTIFIER.exec([media.title, media.alt, media.caption, media.image ? JSON.stringify(media.image) : '',
      ...scriptText(media)].filter(Boolean).join('\n'));
    if (named) fail(at, `« ${named[0]} » : ni logo ni organisme certificateur dans un média (titre, texte alternatif, gabarit, script)`);
  }
  const subjects = [];
  const used = new Set();
  for (const entry of Array.isArray(level.variants) ? level.variants : []) {
    const file = join(directory, entry.file ?? '');
    if (entry.file !== `subject-${entry.number}.json`) fail(where, `sujet ${entry.number} : fichier subject-${entry.number}.json attendu`);
    if (!existsSync(file)) {
      fail(where, `sujet ${entry.file} introuvable`);
      continue;
    }
    const subject = JSON.parse(readFileSync(file, 'utf8'));
    if (subject.number !== entry.number || subject.key !== entry.key || subject.title !== entry.title || subject.format?.id !== entry.format) {
      fail(where, `${entry.file} : numéro, clé, titre et format de level.json attendus`);
    }
    checkMockSubject(file, subject, level, { levelId: level.levelId, profile, keys, used, partial, formats });
    subjects.push(subject);
  }
  const numbers = subjects.map((subject) => subject.number);
  if (new Set(numbers).size !== numbers.length) fail(where, 'numéro de sujet en double');
  const planned = level.mock?.plannedSubjects ?? [];
  for (const subject of subjects) {
    const plan = planned.find((entry) => entry.number === subject.number);
    if (!plan || plan.format !== subject.format?.id) fail(where, `sujet ${subject.number} : absent des sujets prévus ou d’un autre format (mock.plannedSubjects)`);
  }
  if (!partial) {
    const absent = planned.filter((entry) => !numbers.includes(entry.number)).map((entry) => `${entry.number} (${entry.format})`);
    if (absent.length) fail(where, `sujet(s) prévu(s) absent(s) : ${absent.join(', ')}`);
    if (!subjects.length) fail(where, 'au moins un sujet attendu');
  }
  for (const media of level.media ?? []) if (!used.has(media.key)) fail(`${where} › média ${media.key}`, 'jamais utilisé');
  for (const [id, structure] of Object.entries(formats)) {
    const same = subjects.filter((subject) => subject.format?.id === id);
    if (same.length >= 2) checkExamParity(`${where} › ${id}`, level, same, keys, MOCK, structure.parts ?? []);
  }
  checkMockLeaks(where, level, subjects, directory, { essai });
  const sounds = [...keys.values()].filter((item) => item.kind === 'audio');
  const manifest = checkBankSounds(where, sounds, profile, code);
  const images = [...keys.values()].filter((item) => item.kind === 'image');
  const missingImages = images.filter((item) => !existsSync(join(mediaRoot, 'images', `${item.key}.${item.photo ? 'jpg' : 'png'}`))).length;
  if (missingImages) warn(where, `${missingImages} image(s) pas encore rendues (render-images.mjs --bank ${essai ? 'essai-blancs' : 'blancs'})`);
  const creditsFile = join(mediaRoot, 'credits.json');
  const libreFiles = [...keys.values()].map((item) => item.photo?.file ?? item.native?.file).filter(isLibre);
  const textFiles = subjects.flatMap((subject) => subject.parts ?? []).flatMap((part) => part.credits ?? []);
  if (!existsSync(creditsFile)) warn(where, `crédits absents (${creditsFile}) : build-exercices.mjs --kind blanc les compose`);
  else {
    const credited = new Set((JSON.parse(readFileSync(creditsFile, 'utf8')).sources ?? []).map((source) => source.file).filter(Boolean));
    const absent = [...new Set([...libreFiles, ...textFiles])].filter((file) => !credited.has(file));
    if (absent.length) fail(where, `crédits incomplets (${listed(absent)}) : reconstruire avec build-exercices.mjs --kind blanc`);
  }
  let size = null;
  if (!partial) {
    const assets = new Map([...keys.keys()].map((key) => [key, { assetId: `a-${key}`.slice(0, 60), version: 1 }]));
    try {
      size = Buffer.byteLength(JSON.stringify(buildDocument({ ...level, modules: [], variants: subjects }, assets, { manifest })));
      if (size > MAX_BODY) fail(where, `document d’import de ${(size / 1024).toFixed(0)} Ko : 2 Mo au plus`);
      else if (size > MAX_BODY * 0.85) warn(where, `document d’import de ${(size / 1024).toFixed(0)} Ko, proche de la limite de 2 Mo`);
    } catch (error) {
      fail(where, `document d’import impossible à construire : ${error.message}`);
    }
  }
  const parts = subjects.flatMap((subject) => subject.parts ?? []);
  console.log(`${code} · examens blancs${partial ? ' (aperçu partiel)' : ''}${essai ? ' (essai)' : ''} · ${subjects.length} sujet(s) `
    + `(${subjects.map((subject) => `${subject.key} ${subject.format?.id} ${subject.totalMinutes} min`).join(', ')}) · ${parts.length} partie(s) · `
    + `${parts.reduce((total, part) => total + (part.questions ?? []).length, 0)} questions · ${parts.filter((part) => part.mode !== 'closed').length} production(s) · `
    + `${sounds.length} sons · ${images.length} images${size !== null ? ` · document d’import ${(size / 1024).toFixed(0)} Ko` : ''}`);
}

const TIER_CODES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/**
 * Test de niveau : paliers successifs à partir de A1, banque de 18 questions par palier (12 lecture, 6 écoute) pour
 * 12 tirées (8 et 4), trois choix et une seule bonne réponse, un son par question d'écoute (transcription masquée).
 */
function checkPlacement(file) {
  const placement = JSON.parse(readFileSync(file, 'utf8'));
  const where = 'placement/placement.json';
  const keys = new Map();
  if (!/^[a-z]{2}$/.test(placement.languageId ?? '')) fail(where, 'languageId : code de langue à deux lettres');
  sized(where, placement.title, 3, 120, 'le titre');
  sized(where, placement.description, 20, 2000, 'la présentation');
  if (!Array.isArray(placement.sources) || placement.sources.length === 0) fail(where, 'indiquer au moins une source');
  checkMedia(where, placement.media ?? [], keys);
  // Modules des parcours de chaque niveau : moduleRef (facultatif) rattache une question à un module pour les statistiques.
  const modulesOf = (code) => {
    const levelFile = join(root, 'content/de', code.toLowerCase(), 'level.json');
    return existsSync(levelFile) ? new Set((JSON.parse(readFileSync(levelFile, 'utf8')).modules ?? []).map((entry) => entry.id)) : null;
  };
  const ids = new Set();
  const used = new Set();
  const tiers = placement.tiers ?? [];
  if (tiers.length === 0) fail(where, 'au moins un palier attendu');
  tiers.forEach((tier, index) => {
    const at = `${where} › palier ${tier.code}`;
    if (TIER_CODES.indexOf(tier.code) !== index) fail(at, 'les paliers se suivent à partir de A1 (A1, A2, B1…)');
    sized(at, tier.title, 3, 120, 'le titre');
    if (!(tier.passPercent >= 50 && tier.passPercent <= 90)) fail(at, 'seuil de réussite de 50 à 90 %');
    if (!(tier.minCompetencePercent >= 0 && tier.minCompetencePercent <= tier.passPercent)) {
      fail(at, 'seuil par compétence de 0 % au seuil de réussite');
    }
    const questions = tier.questions ?? [];
    if (!Number.isInteger(tier.drawCount) || tier.drawCount < 1 || tier.drawCount > questions.length) {
      fail(at, `drawCount de 1 à ${questions.length} (taille de la banque)`);
    }
    const count = { lecture: 0, ecoute: 0 };
    let longest = 0;
    const keysUsed = {};
    const modules = modulesOf(tier.code ?? '');
    for (const question of questions) {
      const questionAt = `${at} › question ${question?.id}`;
      if (!ID.test(question?.id ?? '') || ids.has(question.id)) fail(questionAt, 'identifiant invalide ou en double dans le test');
      ids.add(question.id);
      if (!['lecture', 'ecoute'].includes(question.competence)) fail(questionAt, 'compétence lecture ou ecoute attendue');
      else count[question.competence]++;
      sized(questionAt, question.prompt, 10, 1500, 'l’énoncé');
      if (question.moduleRef !== null && question.moduleRef !== undefined
          && !(modules ? modules.has(question.moduleRef) : ID.test(question.moduleRef))) {
        fail(questionAt, `moduleRef « ${question.moduleRef} » : un module du parcours ${tier.code} ou null`);
      }
      const options = question.options ?? [];
      if (options.length !== 3) fail(questionAt, 'trois choix attendus (le choix « Je ne sais pas » est ajouté au test)');
      const optionIds = new Set();
      for (const option of options) {
        if (!ID.test(option?.id ?? '') || option.id === 'dontknow' || optionIds.has(option.id)) {
          fail(questionAt, `choix « ${option?.id} » invalide, réservé ou en double`);
        }
        optionIds.add(option.id);
        sized(questionAt, option.label, 1, 300, `le libellé du choix ${option.id}`);
        if (typeof option.correct !== 'boolean') fail(questionAt, `le choix ${option.id} doit indiquer correct: true ou false`);
      }
      const right = options.filter((option) => option.correct === true);
      if (right.length !== 1) fail(questionAt, 'une seule bonne réponse attendue');
      const labels = options.map((option) => text(option.label).toLowerCase());
      if (new Set(labels).size !== labels.length) fail(questionAt, 'deux choix ont le même libellé');
      if (right.length === 1) {
        keysUsed[right[0].id] = (keysUsed[right[0].id] ?? 0) + 1;
        const lengths = options.map((option) => text(option.label).length);
        const max = Math.max(...lengths);
        if (text(right[0].label).length === max && lengths.filter((length) => length === max).length === 1) longest++;
      }
      checkPlacements(questionAt, question.placements, [], keys, used);
      const sounds = (question.placements ?? []).filter((item) => item.usage === 'audio');
      if (question.competence === 'ecoute' && sounds.length !== 1) fail(questionAt, 'une question d’écoute a exactement un son');
      if (question.competence === 'lecture' && sounds.length > 0) fail(questionAt, 'une question de lecture n’a pas de son');
      if (sounds.some((item) => (item.transcriptVisibility ?? 'hidden') !== 'hidden')) {
        fail(questionAt, 'la transcription d’un son du test reste masquée (hidden)');
      }
      for (const item of sounds) {
        if (!existsSync(join(root, 'content/de/media/audio', `${item.media}.mp3`))) warn(questionAt, `son ${item.media}.mp3 pas encore généré`);
      }
    }
    if (count.lecture < 8 || count.ecoute < 4) fail(at, `au moins 8 questions de lecture et 4 d’écoute (actuellement ${count.lecture} et ${count.ecoute})`);
    if (count.lecture !== 12 || count.ecoute !== 6) warn(at, `banque attendue : 12 lecture et 6 écoute (actuellement ${count.lecture} et ${count.ecoute})`);
    // Pas d'indice de forme : la bonne réponse n'est ni toujours au même rang, ni trop souvent le choix le plus long.
    if (Object.values(keysUsed).some((value) => value > questions.length / 2)) warn(at, 'bonne réponse trop souvent au même rang');
    if (longest > questions.length / 3) warn(at, `bonne réponse strictement la plus longue dans ${longest} questions sur ${questions.length}`);
    console.log(`Test de niveau ${tier.code} · ${questions.length} questions (${count.lecture} lecture, ${count.ecoute} écoute) · `
      + `${tier.drawCount} tirées · seuil ${tier.passPercent} %`);
  });
  for (const item of placement.media ?? []) {
    if (!used.has(item.key)) fail(`${where} › média ${item.key}`, 'jamais utilisé');
    if (!/^placement-/.test(item.key ?? '')) fail(`${where} › média ${item.key}`, 'la clé d’un son du test commence par « placement- »');
  }
}

// --- Ciné-club (EVO-055) : documents de film content/<langue>/cine/<filmId>.json (build-cine.mjs) -----------------------
// Le document est le corps de PUT /catalogue/films/{id} : clés connues seulement (le catalogue refuse les autres), vidéo
// de la liste autorisée content/cine/videos.json (chaîne, cours et crédit repris tels quels), séquences de 3 à 15 minutes
// (6 à 10 conseillées) dans l'ordre et sans chevauchement, contexte bilingue au format du niveau avec 2 ou 3 questions
// d'anticipation, 4 à 10 mots-clés, 5 à 8 questions corrigées (choice, fill, order, match) avec explication, aucune
// citation de plus de 12 mots (droits : rien n'est recopié du film ni du cours de l'éditeur).
const FILM_TOP_KEYS = new Set(['format', 'film', 'sequences']);
const FILM_KEYS = new Set(['id', 'languageId', 'levelId', 'title', 'description', 'provider', 'videoId', 'channel', 'videoUrl',
  'courseUrl', 'credit', 'licenseNote', 'durationSeconds', 'position']);
const FILM_SEQUENCE_KEYS = new Set(['id', 'position', 'title', 'start', 'end', 'approx', 'context', 'keywords', 'questions']);
const FILM_KEYWORD_KEYS = new Set(['word', 'article', 'plural', 'translation', 'note']);
const FILM_QUESTION_KEYS = new Set(['id', 'type', 'prompt', 'moduleRef', 'explanation', 'options', 'spec']);
const FILM_QUESTION_TYPES = new Set(['choice', 'fill', 'order', 'match']);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** Citation la plus longue admise (mots), entre guillemets, dans une partie allemande (plan Ciné-club, §3). */
const MAX_QUOTE_WORDS = 12;
const filmRegistryFile = join(root, 'content', 'cine', 'videos.json');
let filmRegistry = null;
/** Liste autorisée des vidéos : videoId → { filmId, channel, courseUrl, credit… }. */
function videoRegistry() {
  if (!filmRegistry) {
    filmRegistry = new Map();
    if (existsSync(filmRegistryFile)) {
      for (const entry of JSON.parse(readFileSync(filmRegistryFile, 'utf8')).videos ?? []) filmRegistry.set(entry.videoId, entry);
    }
  }
  return filmRegistry;
}
/**
 * Règles d'un film selon son niveau : explications et types de question du niveau ; consignes « allemand [fr] français »
 * jusqu'au B1 (traduction affichée, A1 et A2 compris : la séquence montre un film en allemand), « [fr?] » à partir du B2.
 */
function filmProfile(levelId) {
  const base = PROFILES[levelId] ?? profileOf(levelId) ?? PROFILES.b2;
  const fold = !['a1', 'a2', 'b1'].includes(levelId);
  return { ...base, markers: fold ? 'fold' : 'beside', language: fold ? 'de' : null, foldAdvised: null, orderTokens: null,
    matchPairs: null, choiceBalance: { rankShare: 0.43, lengthRatio: 1.35, longestShare: 0.45 } };
}
const unknownFilmKeys = (at, value, allowed) => {
  for (const key of Object.keys(isObject(value) ? value : {})) if (!allowed.has(key)) fail(at, `clé « ${key} » inconnue (le catalogue la refuserait)`);
};
/** Citations allemandes trop longues d'un texte (passages entre guillemets, hors traductions françaises). */
function longQuotes(at, value) {
  for (const match of String(value ?? '').matchAll(QUOTED)) {
    const inner = match[0].slice(1, -1);
    if (looksFrench(inner)) continue;
    const count = wordCount(inner);
    if (count > MAX_QUOTE_WORDS) fail(at, `citation de ${count} mots (« ${clipText(inner.trim(), 50)} ») : ${MAX_QUOTE_WORDS} au plus, rien n’est recopié du film`);
  }
}
const offApp = (at, value) => {
  const french = OFF_APP.exec(String(value ?? ''));
  if (french) fail(at, `consigne hors application (« ${french[0]} »)`);
  const german = GERMAN_OFF_APP.exec(String(value ?? ''));
  if (german) fail(at, `consigne hors application (« ${german[0]} »)`);
};

function checkFilmKeywords(at, keywords) {
  if (!Array.isArray(keywords) || keywords.length < 4 || keywords.length > 10) {
    fail(at, `4 à 10 mots-clés attendus (actuellement ${Array.isArray(keywords) ? keywords.length : 0})`);
    if (!Array.isArray(keywords)) return;
  }
  const seen = new Set();
  keywords.forEach((keyword, index) => {
    const here = `${at} › mot-clé ${keyword?.word ?? index + 1}`;
    unknownFilmKeys(here, keyword, FILM_KEYWORD_KEYS);
    sized(here, keyword?.word, 1, 80, 'le mot');
    sized(here, keyword?.translation, 1, 160, 'la traduction');
    if (![null, 'der', 'die', 'das'].includes(keyword?.article ?? null)) fail(here, 'article : der, die, das ou null');
    if (keyword?.plural !== null && keyword?.plural !== undefined) sized(here, keyword.plural, 1, 80, 'le pluriel');
    if (keyword?.note !== null && keyword?.note !== undefined) sized(here, keyword.note, 1, 120, 'la remarque');
    if (keyword?.article && !/^\p{Lu}/u.test(text(keyword.word))) warn(here, 'un nom commence par une majuscule');
    if (hasMarker(keyword?.word) || hasMarker(keyword?.translation)) fail(here, 'pas de marqueur [fr] dans un mot-clé');
    const key = text(keyword?.word).toLowerCase();
    if (seen.has(key)) fail(here, 'mot-clé en double dans la séquence');
    seen.add(key);
    transliterated(here, keyword?.word);
  });
}

/** Questions d'une séquence : forme du document de version, puis règles des questions typées (checkQuestions). */
function checkFilmQuestions(at, questions, profile) {
  if (!Array.isArray(questions)) {
    fail(at, 'questions : liste attendue');
    return [];
  }
  const flat = questions.map((question, index) => {
    const here = `${at} › question ${question?.id ?? index + 1}`;
    unknownFilmKeys(here, question, FILM_QUESTION_KEYS);
    const type = question?.type ?? 'choice';
    if (!FILM_QUESTION_TYPES.has(type)) fail(here, `type « ${type} » : choice, fill, order ou match dans une séquence`);
    if (question?.moduleRef !== null && question?.moduleRef !== undefined) fail(here, 'moduleRef : null dans une séquence');
    if (type === 'choice' && question?.spec) fail(here, 'une question à choix n’a pas de clé « spec »');
    if (type !== 'choice' && !isObject(question?.spec)) fail(here, `clé « spec » attendue pour une question ${type}`);
    for (const option of question?.options ?? []) {
      unknownFilmKeys(`${here} › choix ${option?.id}`, option, new Set(['id', 'label', 'correct', 'feedback']));
    }
    for (const value of [question?.prompt, question?.explanation, ...(question?.options ?? []).map((option) => option?.label)]) {
      longQuotes(here, value);
    }
    offApp(here, question?.prompt);
    // Les champs de la clé (text, blanks, answers, pairs) sont relus comme dans un module (format source).
    return { ...question, ...(isObject(question?.spec) ? question.spec : {}) };
  });
  checkQuestions(at, flat, { min: 5, max: 8, typed: true, format: 5, enforced: true, profile, activityId: '' });
  return flat;
}

/** Place et longueur des bonnes réponses des choix d'un film (même règle que les niveaux B). */
function checkFilmChoices(where, questions, profile) {
  const balance = profile.choiceBalance;
  const choices = questions.filter(({ question }) => (question.type ?? 'choice') === 'choice');
  const ranks = choices.map(({ question }) => (question.options ?? []).findIndex((option) => option.correct === true)).filter((rank) => rank >= 0);
  const counts = ranks.reduce((total, rank) => ({ ...total, [rank]: (total[rank] ?? 0) + 1 }), {});
  const [rank, count] = Object.entries(counts).sort(([, left], [, right]) => right - left)[0] ?? [];
  if (ranks.length >= 4 && count > ranks.length * balance.rankShare) {
    warn(where, `bonne réponse en position ${'abcd'[rank]} dans ${count} questions à choix sur ${ranks.length} `
      + `(${Math.round(balance.rankShare * 100)} % au plus) : varier sa place`);
  }
  const lengths = choices.map(({ id, question }) => {
    const options = question.options ?? [];
    if (options.some((option) => TRUE_FALSE.test(text(option.label)))) return null;
    const right = options.find((option) => option.correct === true);
    const others = options.filter((option) => option !== right).map((option) => text(option.label).length);
    if (!right || !others.length) return null;
    const length = text(right.label).length;
    const longest = Math.max(...others);
    return { id, tooLong: length > longest * balance.lengthRatio && length - longest > 8, longest: length > longest };
  }).filter(Boolean);
  const tooLong = lengths.filter((item) => item.tooLong).map((item) => item.id);
  if (tooLong.length) warn(where, `bonne réponse plus de ${decimal(balance.lengthRatio)} fois plus longue que le plus long distracteur : ${listed(tooLong)}`);
  const longest = lengths.filter((item) => item.longest).length;
  if (lengths.length >= 6 && longest > lengths.length * balance.longestShare) {
    warn(where, `bonne réponse strictement la plus longue dans ${longest} questions à choix sur ${lengths.length} `
      + `(${Math.round(balance.longestShare * 100)} % au plus) : allonger des distracteurs`);
  }
}

/** Contexte « avant de regarder » : longueur, balisage du niveau, 2 ou 3 questions d'anticipation, consignes dans l'application. */
function checkFilmContext(at, context, profile) {
  sized(at, context, 1, 4000, 'le contexte');
  if (typeof context !== 'string') return;
  if (text(context).length < 200) warn(at, `contexte court (${text(context).length} caractères) : situation, questions d’anticipation, consignes`);
  checkGlossText(at, context, { profile, instructions: true });
  if (profile.markers === 'beside') {
    // Toute ligne porte sa traduction, sauf les intertitres en capitales (traduits par la ligne « [fr] … » qui suit) et
    // les consignes, déjà signalées par checkGlossText.
    const bare = context.split('\n').filter((line) => line.trim() && !hasMarker(line) && !GERMAN_INSTRUCTION.test(line.trim())
      && !/^\p{Lu}[\p{Lu}\s?!.:,’'-]*$/u.test(line.trim()));
    if (bare.length) fail(at, `ligne sans traduction (« ${clipText(bare[0].trim(), 60)} ») : « allemand [fr] français »`);
  }
  const anticipation = context.split('\n').filter((line) => /^•\s/.test(line.trim()) && /\?\s*$/.test(germanPart(line).trim()));
  if (anticipation.length < 2 || anticipation.length > 3) warn(at, `${anticipation.length} question(s) d’anticipation : 2 ou 3 attendues (« • Frage? [fr] … »)`);
  longQuotes(at, context);
  offApp(at, context);
}

function checkFilm(file) {
  const name = basename(file);
  let document;
  try {
    document = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    fail(name, `JSON illisible : ${error.message}`);
    return;
  }
  unknownFilmKeys(name, document, FILM_TOP_KEYS);
  if (document.format !== undefined && document.format !== 1) fail(name, 'format : 1');
  const film = document.film ?? {};
  const where = `cine/${film.id ?? name}`;
  unknownFilmKeys(`${where} › film`, film, FILM_KEYS);
  if (!ID.test(film.id ?? '') || film.id.length > 48) fail(where, 'id : identifiant en minuscules et tirets, 48 caractères au plus');
  if (`${film.id}.json` !== name) fail(where, `le fichier doit s’appeler ${film.id}.json`);
  if (!/^[a-z]{2}$/.test(film.languageId ?? '')) fail(where, 'languageId : code de langue à deux lettres');
  if (!LEVEL_ID.test(film.levelId ?? '')) fail(where, 'levelId : niveau a1 … c2 en minuscules');
  else if (!existsSync(join(root, 'content', film.languageId ?? 'de', film.levelId, 'level.json'))) warn(where, `niveau ${film.levelId} absent de content/${film.languageId}`);
  sized(where, film.title, 1, 120, 'le titre');
  if (typeof film.description !== 'string' || film.description.length > 2000) fail(where, 'description : texte de 2 000 caractères au plus');
  else if (text(film.description).length < 20) warn(where, 'description absente ou très courte');
  if (film.provider !== 'youtube') fail(where, 'provider : youtube');
  if (!VIDEO_ID.test(film.videoId ?? '')) fail(where, 'videoId : identifiant YouTube de 11 caractères');
  const allowed = videoRegistry().get(film.videoId);
  if (!allowed) {
    fail(where, `vidéo ${film.videoId} hors de la liste autorisée (content/cine/videos.json)`);
  } else {
    if (allowed.filmId && allowed.filmId !== film.id) fail(where, `la vidéo ${film.videoId} est réservée au film ${allowed.filmId}`);
    if (allowed.levelId && allowed.levelId !== film.levelId) fail(where, `la vidéo ${film.videoId} est inscrite au niveau ${allowed.levelId}`);
    for (const key of ['channel', 'courseUrl', 'credit']) {
      if (allowed[key] && film[key] !== allowed[key]) fail(where, `${key} : « ${allowed[key]} » attendu (liste autorisée)`);
    }
  }
  if (film.videoUrl !== `https://www.youtube.com/watch?v=${film.videoId}`) fail(where, 'videoUrl : https://www.youtube.com/watch?v=<videoId>');
  sized(where, film.channel, 1, 120, 'la chaîne');
  if (!/^https:\/\/\S+$/.test(film.courseUrl ?? '') || film.courseUrl.length > 300) fail(where, 'courseUrl : adresse https de 300 caractères au plus');
  sized(where, film.credit, 1, 300, 'le crédit');
  if (typeof film.licenseNote !== 'string' || film.licenseNote.length > 1000) fail(where, 'licenseNote : texte de 1 000 caractères au plus');
  else if (!text(film.licenseNote)) warn(where, 'licenseNote vide : préciser les conditions de diffusion');
  const duration = film.durationSeconds;
  if (!Number.isInteger(duration) || duration < 60 || duration > 14400) fail(where, 'durationSeconds : entier de 60 à 14 400');
  if (!Number.isInteger(film.position) || film.position < 1 || film.position > 100) fail(where, 'position : entier de 1 à 100');

  const profile = filmProfile(film.levelId);
  const sequences = Array.isArray(document.sequences) ? document.sequences : [];
  if (!Array.isArray(document.sequences)) fail(where, 'sequences : liste attendue');
  if (sequences.length < 1 || sequences.length > 40) fail(where, `1 à 40 séquences attendues (actuellement ${sequences.length})`);
  const ids = new Set();
  const positions = new Set();
  const allQuestions = [];
  let previous = null;
  let covered = 0;
  let approx = 0;
  let keywordCount = 0;
  sequences.forEach((sequence, index) => {
    const at = `${where} › séquence ${sequence?.id ?? index + 1}`;
    unknownFilmKeys(at, sequence, FILM_SEQUENCE_KEYS);
    if (!ID.test(sequence?.id ?? '') || !String(sequence.id).startsWith(`${film.id}-`) || sequence.id.length > 59) {
      fail(at, `id : « ${film.id}-… » en minuscules et tirets, 59 caractères au plus`);
    }
    if (ids.has(sequence?.id)) fail(at, 'identifiant en double');
    ids.add(sequence?.id);
    if (!Number.isInteger(sequence?.position) || sequence.position < 1 || sequence.position > 100 || positions.has(sequence.position)) {
      fail(at, 'position : entier de 1 à 100, unique dans le film');
    } else if (sequence.position !== index + 1) warn(at, `position ${sequence.position} au rang ${index + 1} : numéroter dans l’ordre du film`);
    positions.add(sequence?.position);
    sized(at, sequence?.title, 1, 160, 'le titre');
    if (hasMarker(sequence?.title)) fail(at, 'pas de marqueur [fr] dans un titre');
    const { start, end } = sequence ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || (Number.isInteger(duration) && end > duration)) {
      fail(at, `bornes : entiers, 0 ≤ start < end ≤ ${duration} (durée du film)`);
    } else {
      const length = end - start;
      if (length < 180 || length > 900) fail(at, `durée de ${Math.round(length / 6) / 10} min : 3 à 15 minutes`);
      else if (length < 360 || length > 600) warn(at, `durée de ${decimal(Math.round(length / 6) / 10)} min : 6 à 10 minutes conseillées`);
      if (previous) {
        if (start < previous.end) fail(at, `chevauche la séquence ${previous.id} (début ${start} s avant sa fin ${previous.end} s)`);
        else if (start - previous.end > 30) warn(at, `${start - previous.end} s du film entre ${previous.id} et cette séquence ne sont dans aucune séquence`);
      }
      previous = { id: sequence.id, end };
      covered += length;
    }
    if (sequence?.approx !== undefined && typeof sequence.approx !== 'boolean') fail(at, 'approx : true ou false');
    if (sequence?.approx === true) approx++;
    checkFilmContext(`${at} › contexte`, sequence?.context, profile);
    checkFilmKeywords(at, sequence?.keywords);
    keywordCount += Array.isArray(sequence?.keywords) ? sequence.keywords.length : 0;
    const flat = checkFilmQuestions(at, sequence?.questions, profile);
    allQuestions.push(...flat.map((question) => ({ id: `${String(sequence?.id).slice(film.id.length + 1)}/${question.id}`, question })));
  });
  checkFilmChoices(where, allQuestions, profile);
  const size = Buffer.byteLength(JSON.stringify(document));
  if (size > MAX_BODY) fail(where, `document de ${(size / 1024).toFixed(0)} Ko : 2 Mo au plus`);
  console.log(`Film ${film.id} (${String(film.levelId).toUpperCase()}) · ${sequences.length} séquences · ${Math.round(covered / 60)} min sur `
    + `${Math.round((duration ?? 0) / 60)} · ${allQuestions.length} questions · ${keywordCount} mots-clés`
    + (approx ? ` · ${approx} séquence(s) à bornes approchées (à vérifier dans l’éditeur)` : '') + ` · ${(size / 1024).toFixed(0)} Ko`);
}

/** Films d'un dossier cine (ou de tous les content/<langue>/cine avec --films). */
function checkFilms(directory) {
  const files = existsSync(directory) ? readdirSync(directory).filter((name) => name.endsWith('.json')).sort() : [];
  if (!files.length) warn(directory, 'aucun film (node infra/content/build-cine.mjs)');
  for (const name of files) checkFilm(join(directory, name));
}
const filmDirectories = () => readdirSync(join(root, 'content'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^[a-z]{2}$/.test(entry.name) && existsSync(join(root, 'content', entry.name, 'cine')))
  .map((entry) => join(root, 'content', entry.name, 'cine'));
const isFilmDocument = (path) => {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'));
    return isObject(value?.film) && Array.isArray(value?.sequences);
  } catch {
    return false;
  }
};

// --level-only : contrôle level.json (diagnostic, évaluations, médias) sans relire les fichiers de modules.
// --films : documents de film (Ciné-club) seuls, de tous les content/<langue>/cine ; un dossier « cine » ou un document de
// film donné en argument est contrôlé de la même façon. Sans argument, le contrôle des niveaux est inchangé.
const levelOnly = process.argv.includes('--level-only');
const filmsOnly = process.argv.includes('--films');
// --content <racine> : niveaux d'une autre racine (banques content/de-entrainement, content/de-certification, aperçus),
// tous ou ceux nommés ensuite (a1, b1…).
const contentIndex = process.argv.indexOf('--content');
const contentRoot = contentIndex >= 0 ? resolve(process.argv[contentIndex + 1] ?? '') : null;
const targets = process.argv.slice(2).filter((argument, index) => !['--level-only', '--strict', '--films', '--content'].includes(argument)
  && (contentIndex < 0 || index + 2 !== contentIndex + 1));
if (contentRoot) {
  const levels = availableLevels(contentRoot).filter((levelId) => !targets.length || targets.includes(levelId));
  if (!levels.length) fail(contentRoot, 'aucun niveau (dossier a1 … c2 avec level.json) à contrôler');
  for (const levelId of levels) checkLevel(join(contentRoot, levelId));
} else if (filmsOnly && targets.length === 0) {
  for (const directory of filmDirectories()) checkFilms(directory);
} else if (targets.length === 0) {
  for (const level of availableLevels()) {
    const directory = join(root, 'content/de', level);
    checkLevel(directory);
  }
  const placement = join(root, 'content/de/placement/placement.json');
  if (existsSync(placement) && !levelOnly) checkPlacement(placement);
} else {
  for (const target of targets) {
    const path = resolve(target);
    if (basename(path) === 'placement.json') {
      checkPlacement(path);
    } else if (statSync(path).isDirectory() && basename(path) === 'cine') {
      checkFilms(path);
    } else if (!statSync(path).isDirectory() && isFilmDocument(path)) {
      checkFilm(path);
    } else if (statSync(path).isDirectory()) {
      checkLevel(path);
    } else {
      const context = { moduleIds: new Set(), activityIds: new Set(), keys: new Map(), coverage: {}, minutes: 0, activities: 0, questions: 0 };
      const module = JSON.parse(readFileSync(path, 'utf8'));
      mediaRoot = join(dirname(path), '..', 'media');
      // Un module seul peut citer des prérequis du niveau : ils sont acceptés s'ils figurent dans level.json.
      const levelFile = join(dirname(path), 'level.json');
      if (existsSync(levelFile)) {
        // Les modules qui précèdent dans level.json sont des prérequis possibles, même s'ils ne sont pas encore écrits.
        const level = JSON.parse(readFileSync(levelFile, 'utf8'));
        const profile = profileOf(level.levelId, { warn: (message) => warn(basename(path), message) }) ?? NEUTRAL;
        const anchor = profile.dictations?.scope === 'from' ? profile.dictations.from : null;
        Object.assign(context, { format: levelFormat(level), levelId: level.levelId, profile });
        for (const [index, entry] of (level.modules ?? []).entries()) {
          if (anchor && entry.id === anchor) context.dictationFrom = index;
          if (entry.id === module.id) {
            context.moduleIndex = index;
            break;
          }
          context.moduleIds.add(entry.id);
        }
      } else {
        for (const prerequisite of module.prerequisites ?? []) context.moduleIds.add(prerequisite);
      }
      checkModule(path, module, context);
      console.log(`${basename(path)} · ${context.activities} activités · ${context.minutes} min · ${context.questions} questions · ${context.keys.size} médias`);
    }
  }
}
for (const message of warnings) console.log(`Avertissement · ${message}`);
for (const message of errors) console.error(`Erreur · ${message}`);
if (errors.length) {
  console.error(`${errors.length} erreur(s).`);
  process.exit(1);
}
console.log('Contenus conformes.');
