#!/usr/bin/env node
/**
 * Textes français affichés par LinguaKlar (EVO-070), pour le dictionnaire anglais `src/i18n/en.json`.
 *
 * L'interface est écrite en français ; en anglais, le traducteur de la page (`src/i18n/translator.ts`) remplace à
 * l'affichage chaque texte connu par sa traduction. Ce script relève ces textes :
 *  - interface (src/**.ts, src/**.tsx, hors simulateur et textes juridiques) : textes JSX, chaînes et gabarits
 *    (`${…}` devient `{0}`, `{1}`…), en écartant ce qui est technique (classes, chemins, clés, comparaisons) ;
 *  - serveur (services/* /src/main/java) : messages d'erreur et avis, concaténations comprises (`"A " + x + " B"`
 *    devient `A {0} B`).
 *
 * Usage :
 *   node scripts/i18n-extract.mjs                 → résumé (textes relevés, traduits, manquants)
 *   node scripts/i18n-extract.mjs --missing FILE  → écrit les textes sans traduction (JSON : [clé, …])
 *   node scripts/i18n-extract.mjs --prune         → retire de en.json les clés qui ne sont plus relevées
 *
 * Exporte `extractTexts()` pour le test de couverture (tests/i18n.spec.ts).
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';

const traverse = traverseModule.default ?? traverseModule;
const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const repo = join(app, '..');
export const dictionaryPath = join(app, 'src', 'i18n', 'en.json');

/** Espaces fusionnés, bords retirés : la forme sous laquelle le traducteur cherche un texte. */
export function normalize(text) {
  return text.replace(/\s+/g, ' ').trim();
}

const LETTER = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]/;
const FRENCH_LETTER = /[À-ÖØ-öø-ÿŒœ’«»…]/;

/** Une chaîne qui ressemble à du texte lisible (et pas à une classe, une clé, un chemin ou une adresse). */
export function looksLikeText(raw) {
  const text = normalize(raw.replace(/\{\d+\}/g, ' '));
  if (!LETTER.test(text)) return false;
  if (/^(https?:|mailto:|tel:|data:|blob:|\/|\.\.?\/|#|@|\w+:\/\/)/.test(text)) return false;
  if (/^[\w.-]+@[\w.-]+$/.test(text)) return false;
  if (FRENCH_LETTER.test(text)) return true;
  const words = text.split(' ');
  // Un seul mot : un mot capitalisé (« Annuler », « Professeur »), jamais un identifiant (« learner », « btnPrimary »).
  if (words.length === 1) return /^[A-ZÀ-Ö][a-zà-ÿ]+[.!?:]?$/.test(text) || /^[A-ZÀ-Ö][a-zà-ÿ]+(['’-][A-Za-zà-ÿ]+)+[.!?]?$/.test(text);
  // Plusieurs mots : au moins deux mots alphabétiques et aucun jeton de classe ou de chemin (« btn btn-primary ») ;
  // un mot à traits d'union reste un mot (« a-t-il », « vont-ils »).
  if (words.some((word) => /[-_/=]|^[a-z]+[A-Z]/.test(word) && !/^[A-Za-zà-ÿ]+(-[a-zà-ÿ]+)+[.,!?]?$/.test(word))) return false;
  const alpha = words.filter((word) => /^[A-Za-zÀ-ÿ'’]{2,}[.,;:!?]?$/.test(word));
  return alpha.length >= 2;
}

// ---------------------------------------------------------------------------------------------------------------------
// Interface (TypeScript)
// ---------------------------------------------------------------------------------------------------------------------

const SKIPPED_FILES = [
  /^integration[\\/]mock-/, /\.d\.ts$/, /^features[\\/]legal[\\/]legal-texts\.ts$/, /^integration[\\/]contract-v2\.ts$/,
  /^demo[\\/]data\.ts$/,
  // Fiches « Apprendre l'allemand » (EVO-088) et leurs résumés sur la vitrine : contenu pédagogique écrit pour les
  // francophones, affiché sans traduction.
  /^features[\\/]learn[\\/]guides\.ts$/, /^features[\\/]home[\\/]featured-guides\.ts$/,
  // Référencement (EVO-107) : titres, descriptions et données structurées lus par les moteurs de recherche (jamais
  // affichés dans la page), questions fréquentes de la vitrine et contenu des pages de destination, écrits pour les
  // francophones comme les fiches ; prérendu à la construction (messages de construction).
  /^seo[\\/]/, /^prerender[\\/]/, /^features[\\/](home|learn|legal)[\\/][\w-]+-seo\.ts$/, /^features[\\/]landing[\\/]landing-pages\.ts$/,
  // Certificat LinguaKlar : le document lui-même (dessin, texte du PDF, nom des fichiers), en français pour tous, et ses
  // encodeurs (QR code, PDF), sans texte affiché.
  /^features[\\/]certificates[\\/](certificate-art|certificate-export|pdf|qr)\.ts$/,
];
/** Serveur : courriels (envoyés, jamais affichés) et fichiers sans message pour l'interface. */
const SKIPPED_JAVA = /(Mailer|SupabaseInvites|Mail\w*)\.java$/;
/** Attributs JSX techniques : leur valeur n'est jamais affichée. */
const TECHNICAL_ATTRIBUTES = new Set([
  'className', 'id', 'href', 'to', 'type', 'name', 'key', 'role', 'rel', 'target', 'htmlFor', 'variant', 'tone', 'size', 'icon',
  'mode', 'kind', 'method', 'autoComplete', 'inputMode', 'pattern', 'lang', 'dir', 'src', 'accept', 'step', 'min', 'max',
  'form', 'sizes', 'srcSet', 'align', 'side', 'color', 'layout', 'status', 'state', 'path', 'element', 'loading', 'decoding',
  'translate', 'enterKeyHint', 'autoCapitalize', 'spellCheck', 'wrap', 'width', 'height', 'viewBox', 'fill', 'stroke', 'd',
  'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'transform', 'points', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'x2',
  'y1', 'y2', 'preserveAspectRatio', 'xmlns', 'focusable', 'tabIndex', 'aria-hidden', 'aria-live', 'aria-current',
  'aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-haspopup', 'aria-expanded', 'aria-pressed', 'aria-selected',
  'aria-checked', 'aria-modal', 'aria-orientation', 'aria-sort', 'aria-autocomplete', 'aria-invalid', 'aria-busy',
  'aria-atomic', 'aria-relevant', 'aria-level', 'aria-posinset', 'aria-setsize', 'aria-valuemin', 'aria-valuemax',
  'aria-valuenow', 'download', 'capture', 'testId', 'accent', 'theme', 'placement', 'variantName', 'iconName', 'screen',
]);
/** Fonctions dont les arguments texte sont techniques (chemins d'API, clés, sélecteurs, journaux). */
const TECHNICAL_CALLS = new Set([
  'requestApi', 'fetch', 'getItem', 'setItem', 'removeItem', 'addEventListener', 'removeEventListener', 'dispatchEvent',
  'querySelector', 'querySelectorAll', 'getElementById', 'createElement', 'matchMedia', 'setAttribute', 'getAttribute',
  'removeAttribute', 'hasAttribute', 'toggleAttribute', 'closest', 'matches', 'navigate', 'require', 'import', 'log', 'warn',
  'debug', 'info', 'error', 'trace', 'startsWith', 'endsWith', 'includes', 'indexOf', 'split', 'replace', 'replaceAll',
  'join', 'padStart', 'padEnd', 'has', 'get', 'set', 'delete', 'add', 'contains', 'toggle', 'getPropertyValue',
  'setProperty', 'CustomEvent', 'Event', 'URL', 'URLSearchParams', 'RegExp', 'postMessage', 'channel', 'from', 'on',
  'Blob', 'File', 'toLocaleDateString', 'toLocaleTimeString', 'toLocaleString', 'DateTimeFormat', 'NumberFormat',
  'RelativeTimeFormat', 'PluralRules', 'ListFormat', 'Collator', 'localeCompare', 'useSearchParams', 'searchParams',
  'append', 'getAll', 'storageKey', 'encodeURIComponent', 'decodeURIComponent', 'createObjectURL', 'open', 'scrollTo',
  'register', 'subscribe', 'invoke', 'rpc', 'schema', 'execCommand', 'animate', 'getContext', 'cssVar', 'clsx', 'cx',
  'classNames', 'stringify', 'parse', 'test', 'exec', 'match', 'search', 'at', 'charAt', 'readAs', 'track', 'emit',
]);
/** Fonctions d'accord (« 3 cartes ») : leurs mots, au singulier comme au pluriel, sont toujours relevés. */
const PLURAL_CALLS = new Set(['plural', 'pluralize', 'countText', 'count']);

function walkFiles(directory, accept, files = []) {
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    const stats = statSync(path);
    if (stats.isDirectory()) {
      if (name === 'node_modules' || name === 'target' || name === 'test') continue;
      walkFiles(path, accept, files);
    } else if (accept(path)) files.push(path);
  }
  return files;
}

function calleeName(node) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') {
    return node.property.type === 'Identifier' ? node.property.name : '';
  }
  if (node.type === 'Import') return 'import';
  return '';
}

function templateKey(node) {
  let key = '';
  node.quasis.forEach((quasi, index) => {
    key += quasi.value.cooked ?? quasi.value.raw;
    if (index < node.expressions.length) key += `{${index}}`;
  });
  return key;
}

/** Contexte technique d'une chaîne : classe, chemin, clé, comparaison, argument d'une fonction technique… */
function technicalContext(path) {
  let current = path;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    const { parent, parentPath, node } = current;
    if (!parent) return false;
    switch (parent.type) {
      case 'ImportDeclaration': case 'ExportNamedDeclaration': case 'ExportAllDeclaration': case 'ImportExpression':
      case 'TSLiteralType': case 'TSEnumMember': case 'TSImportType': case 'TSExternalModuleReference':
        return true;
      case 'JSXAttribute': {
        const name = parent.name.type === 'JSXNamespacedName' ? `${parent.name.namespace.name}:${parent.name.name.name}` : parent.name.name;
        return TECHNICAL_ATTRIBUTES.has(name) || name.startsWith('data-') || /ClassName$|Class$|Id$|Key$|Href$|Path$|Icon$|Variant$|Tone$/.test(name);
      }
      case 'BinaryExpression':
        if (['===', '!==', '==', '!=', 'in', 'instanceof'].includes(parent.operator)) return true;
        if (parent.operator !== '+') return false;
        break;
      case 'SwitchCase':
        return parent.test === node;
      case 'ObjectProperty':
        if (parent.key === node && !parent.computed) return true;
        return false;
      case 'MemberExpression': case 'OptionalMemberExpression':
        return parent.property === node;
      case 'CallExpression': case 'OptionalCallExpression': case 'NewExpression': {
        if (parent.callee === node) return false;
        const name = calleeName(parent.callee);
        if (TECHNICAL_CALLS.has(name)) return true;
        if (PLURAL_CALLS.has(name)) return false;
        return false;
      }
      case 'TemplateLiteral': case 'ConditionalExpression': case 'LogicalExpression': case 'TSAsExpression':
      case 'TSSatisfiesExpression': case 'ParenthesizedExpression': case 'TSNonNullExpression': case 'SequenceExpression':
        break;
      default:
        return false;
    }
    current = parentPath;
  }
  return false;
}

function inPluralCall(path) {
  const parent = path.parent;
  return (parent.type === 'CallExpression' || parent.type === 'OptionalCallExpression') && parent.callee !== path.node
    && PLURAL_CALLS.has(calleeName(parent.callee));
}

/** Les autres chaînes d'un tableau ou d'un objet de libellés dont une au moins est du texte (« missions », « leçons »). */
function siblingsAreText(path) {
  const container = path.parentPath?.node.type === 'ObjectProperty' ? path.parentPath.parentPath : path.parentPath;
  const node = container?.node;
  if (!node) return false;
  const values = node.type === 'ArrayExpression' ? node.elements
    : node.type === 'ObjectExpression' ? node.properties.map((property) => property.value) : [];
  return values.some((value) => value && value.type === 'StringLiteral' && looksLikeText(value.value));
}

function extractTypeScript(files, add) {
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const where = relative(app, file).split(sep).join('/');
    let ast;
    try {
      ast = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'], errorRecovery: true });
    } catch (error) {
      throw new Error(`${where} : ${error.message}`);
    }
    traverse(ast, {
      JSXText(path) {
        const text = normalize(path.node.value);
        if (LETTER.test(text)) add(text, where);
      },
      StringLiteral(path) {
        if (path.parent.type === 'JSXAttribute' || path.parent.type === 'JSXExpressionContainer') {
          if (technicalContext(path)) return;
          if (LETTER.test(path.node.value) && (looksLikeText(path.node.value) || path.parent.type === 'JSXExpressionContainer')) add(path.node.value, where);
          return;
        }
        if (technicalContext(path)) return;
        const value = path.node.value;
        if (inPluralCall(path) && LETTER.test(value)) {
          add(value, where);
          const args = path.parent.arguments;
          // Pluriel implicite : `${one}s`.
          if (args.length === 2 && args[1] === path.node) add(`${value}s`, where);
          return;
        }
        if (looksLikeText(value) || (LETTER.test(value) && !/[-_/.@:#=]/.test(value) && siblingsAreText(path))) add(value, where);
      },
      TemplateLiteral(path) {
        if (path.parent.type === 'TaggedTemplateExpression' || technicalContext(path)) return;
        const key = templateKey(path.node);
        if (looksLikeText(key)) add(key, where);
      },
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Serveur (Java) : messages renvoyés à l'interface
// ---------------------------------------------------------------------------------------------------------------------

/** Découpe une source Java en jetons utiles : chaînes, `+`, parenthèses, séparateurs, autres. */
function javaTokens(source) {
  const tokens = [];
  let index = 0;
  const length = source.length;
  while (index < length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === '/' && next === '/') { index = source.indexOf('\n', index); if (index < 0) break; continue; }
    if (char === '/' && next === '*') { index = source.indexOf('*/', index + 2); if (index < 0) break; index += 2; continue; }
    if (char === '"' && next === '"' && source[index + 2] === '"') {
      const end = source.indexOf('"""', index + 3);
      tokens.push({ type: 'block' });
      index = end < 0 ? length : end + 3;
      continue;
    }
    if (char === '"') {
      let value = '';
      index += 1;
      while (index < length && source[index] !== '"') {
        if (source[index] === '\\') {
          const escaped = source[index + 1];
          if (escaped === 'u') { value += String.fromCharCode(parseInt(source.slice(index + 2, index + 6), 16)); index += 6; continue; }
          value += escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped;
          index += 2;
          continue;
        }
        value += source[index];
        index += 1;
      }
      index += 1;
      tokens.push({ type: 'str', value });
      continue;
    }
    if (char === "'") {
      const end = source[index + 1] === '\\' ? source.indexOf("'", index + 3) : index + 2;
      tokens.push({ type: 'other' });
      index = end + 1;
      continue;
    }
    if (/\s/.test(char)) { index += 1; continue; }
    if (char === '+' && next !== '+' && next !== '=' && source[index - 1] !== '+') { tokens.push({ type: 'plus' }); index += 1; continue; }
    if ('([{'.includes(char)) { tokens.push({ type: 'open' }); index += 1; continue; }
    if (')]}'.includes(char)) { tokens.push({ type: 'close' }); index += 1; continue; }
    if (',;?'.includes(char) || (char === ':' && next !== ':')) { tokens.push({ type: 'sep' }); index += 1; continue; }
    if (char === '-' && next === '>') { tokens.push({ type: 'sep' }); index += 2; continue; }
    if ('=&|<>!'.includes(char)) { tokens.push({ type: 'sep' }); index += 1; continue; }
    let end = index + 1;
    while (end < length && /[\w.$]/.test(source[end])) end += 1;
    tokens.push({ type: 'other', value: source.slice(index, end) });
    index = end;
  }
  return tokens;
}

/** `%s`, `%d`, `%02d`… d'un gabarit `formatted` ou `String.format` : `{0}`, `{1}`… */
function javaFormatKey(value) {
  let position = 0;
  return value.replace(/%(\d+\$)?[-#+ 0,(]*\d*(\.\d+)?[sdfx]/g, () => `{${position++}}`).replace(/%n/g, '\n').replace(/%%/g, '%');
}

function extractJava(files, add) {
  for (const file of files) {
    const where = relative(repo, file).split(sep).join('/');
    const tokens = javaTokens(readFileSync(file, 'utf8'));
    const used = new Set();
    for (let start = 0; start < tokens.length; start += 1) {
      if (tokens[start].type !== 'str' || used.has(start)) continue;
      // Remonte au début de la concaténation : opérandes séparés par `+` au même niveau de parenthèses.
      let first = start;
      for (;;) {
        let cursor = first - 1;
        if (cursor < 0 || tokens[cursor].type !== 'plus') break;
        let depth = 0;
        cursor -= 1;
        while (cursor >= 0) {
          const token = tokens[cursor];
          if (token.type === 'close') depth += 1;
          else if (token.type === 'open') { if (depth === 0) break; depth -= 1; }
          else if (depth === 0 && (token.type === 'plus' || token.type === 'sep')) break;
          cursor -= 1;
        }
        first = cursor + 1;
      }
      // Lit les opérandes jusqu'à la fin de la concaténation.
      const parts = [];
      let cursor = first;
      let sawString = false;
      for (;;) {
        const operandStart = cursor;
        let depth = 0;
        while (cursor < tokens.length) {
          const token = tokens[cursor];
          if (token.type === 'open') depth += 1;
          else if (token.type === 'close') { if (depth === 0) break; depth -= 1; }
          else if (depth === 0 && (token.type === 'plus' || token.type === 'sep')) break;
          cursor += 1;
        }
        const operand = tokens.slice(operandStart, cursor);
        if (operand.length === 1 && operand[0].type === 'str') {
          parts.push({ text: operand[0].value });
          used.add(operandStart);
          sawString = true;
        } else if (operand.length > 1 && operand[0].type === 'str' && operand[1].type === 'other' && operand[1].value === '.formatted') {
          parts.push({ text: operand[0].value, format: true });
          used.add(operandStart);
          sawString = true;
        } else {
          parts.push({ expression: true });
        }
        if (cursor < tokens.length && tokens[cursor].type === 'plus') { cursor += 1; continue; }
        break;
      }
      if (!sawString) continue;
      // Journaux et erreurs internes (jamais montrés : la passerelle répond un message générique).
      const call = first >= 2 && tokens[first - 1].type === 'open' ? tokens[first - 2].value ?? '' : '';
      if (/^(LOG|Log|log|LOGGER|logger)\.\w+$|^(Illegal\w*|Runtime|Unchecked\w*|UnsupportedOperation|Arithmetic|NullPointer)Exception$/.test(call)) continue;
      let key = '';
      let position = 0;
      for (const part of parts) {
        if (part.expression) key += `{${position++}}`;
        else if (part.format) {
          key += part.text.replace(/%(\d+\$)?[-#+ 0,(]*\d*(\.\d+)?[sdfx]/g, () => `{${position++}}`);
        } else key += part.text;
      }
      if (looksLikeJavaMessage(key)) add(key, where);
      // Chaque morceau seul aussi : le même message peut être composé ailleurs (« " + x + " »).
      for (const part of parts) {
        if (part.text && parts.length > 1 && looksLikeJavaMessage(part.text) && normalize(part.text).length > 12) add(javaFormatKey(part.text), where);
      }
    }
  }
}

function looksLikeJavaMessage(key) {
  const text = normalize(key);
  if (!looksLikeText(text)) return false;
  if (/^(select|insert|update|delete|with|create|alter|drop|grant|on conflict|where|and|or|from|join|left join|order by|group by|values|returning|set)\b/i.test(text)) return false;
  if (/\b(select|from|where|join)\b.*\b(identity|learning|tracking|catalogue|assessment|media)\./i.test(text)) return false;
  return FRENCH_LETTER.test(text) || /^[A-ZÀ-Ö][a-zà-ÿ]/.test(text);
}

// ---------------------------------------------------------------------------------------------------------------------

/** Textes relevés : clé normalisée → fichiers où elle apparaît. */
export function extractTexts() {
  const texts = new Map();
  const add = (raw, where) => {
    const key = normalize(raw);
    if (!key || key.length > 2000 || !LETTER.test(key.replace(/\{\d+\}/g, ''))) return;
    if (!texts.has(key)) texts.set(key, new Set());
    texts.get(key).add(where);
  };
  const source = join(app, 'src');
  const tsFiles = walkFiles(source, (path) => /\.(ts|tsx)$/.test(path) && !SKIPPED_FILES.some((pattern) => pattern.test(relative(source, path))));
  extractTypeScript(tsFiles, add);
  const services = join(repo, 'services');
  if (existsSync(services)) {
    const javaFiles = walkFiles(services, (path) => path.endsWith('.java') && path.includes(`${sep}src${sep}main${sep}java${sep}`) && !SKIPPED_JAVA.test(path));
    extractJava(javaFiles, add);
  }
  return texts;
}

export function readDictionary() {
  return existsSync(dictionaryPath) ? JSON.parse(readFileSync(dictionaryPath, 'utf8')) : {};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const texts = extractTexts();
  const dictionary = readDictionary();
  const missing = [...texts.keys()].filter((key) => !(key in dictionary));
  const args = process.argv.slice(2);
  if (args[0] === '--missing') {
    writeFileSync(args[1], `${JSON.stringify(missing, null, 1)}\n`);
    console.log(`${missing.length} textes sans traduction écrits dans ${args[1]}`);
  } else if (args[0] === '--prune') {
    const kept = Object.fromEntries(Object.entries(dictionary).filter(([key]) => texts.has(key)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    writeFileSync(dictionaryPath, `${JSON.stringify(kept, null, 1)}\n`);
    console.log(`${Object.keys(dictionary).length - Object.keys(kept).length} clés retirées ; ${Object.keys(kept).length} gardées`);
  } else if (args[0] === '--dump') {
    writeFileSync(args[1], `${JSON.stringify(Object.fromEntries([...texts].map(([key, files]) => [key, [...files]])), null, 1)}\n`);
    console.log(`${texts.size} textes écrits dans ${args[1]}`);
  } else {
    const characters = missing.reduce((total, key) => total + key.length, 0);
    console.log(`${texts.size} textes relevés ; ${texts.size - missing.length} traduits ; ${missing.length} sans traduction (${characters} caractères)`);
  }
}
