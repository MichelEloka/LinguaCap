#!/usr/bin/env node
// Inventaire des notifications (EVO-146) : chaque genre d'avis, de notification poussée ou d'« À traiter » créé par le
// code doit figurer au tableau de docs/NOTIFICATIONS.md, et chaque genre du tableau doit exister dans le code. Joué par
// la CI (job « Outils de livraison ») ; échoue en nommant le genre et le fichier.
//
//   node infra/ci/check-notifications.mjs [racine du dépôt, par défaut le dossier courant]
//
// Ce que le contrôle lit (sans compiler) :
// - Java des services (src/main/java) : le genre de chaque `new Avis(…)` (2e argument) ; les arguments placés là où une
//   méthode, un constructeur ou un enregistrement d'un fichier de notifications attend un paramètre `kind` ou
//   `precision` ; les constantes dont le nom contient KIND ; tout littéral `todo_…` (notification poussée d'un « À
//   traiter ») ; les « À traiter » de la cloche, `add(todo, "genre", …)` de NotificationResource. Un argument est lu
//   dans son texte (ternaires et `switch` compris), sa variable locale ou sa constante.
// - Migrations SQL (supabase/migrations) : le genre des éléments posés par un déclencheur dans tracking.push_queue.
// Un genre ne se fabrique pas par concaténation (`"school_" + précision`) : le contrôle le refuse, pour rester lisible.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Préfixes des genres : catégories masquables (ExchangeRules.AVIS_KINDS) et genres jamais masquables ou sans avis. */
export const FIXED_CATEGORIES = ['account', 'certificate', 'teacher', 'tester', 'todo', 'question', 'peer', 'group'];

/** Remplace commentaires par des espaces (lignes gardées) ; chaînes, blocs de texte et caractères intacts. */
export function stripComments(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') { out += ' '; i++; }
    } else if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end < 0 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === '"' || c === "'") {
      const stop = skipString(source, i);
      out += source.slice(i, stop);
      i = stop;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Index juste après la chaîne (ou le bloc de texte, ou le caractère) qui commence en `start`. */
function skipString(source, start) {
  const quote = source[start];
  if (quote === '"' && source.startsWith('"""', start)) {
    const end = source.indexOf('"""', start + 3);
    return end < 0 ? source.length : end + 3;
  }
  let i = start + 1;
  while (i < source.length && source[i] !== quote) {
    if (source[i] === '\\') i++;
    if (source[i] === '\n') break;
    i++;
  }
  return i + 1;
}

/** Arguments de l'appel dont la parenthèse ouvrante est en `open` : [{ text, start }], et l'index de fermeture. */
export function splitArgs(source, open) {
  const args = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'") { i = skipString(source, i) - 1; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) {
        const text = source.slice(start, i).trim();
        if (text || args.length) args.push({ text, start });
        return { args, end: i };
      }
    } else if (c === ',' && depth === 1) {
      args.push({ text: source.slice(start, i).trim(), start });
      start = i + 1;
    }
  }
  return { args, end: source.length };
}

/** Paramètres d'une déclaration (virgules des types génériques ignorées). */
function splitParams(text) {
  const params = [];
  let depth = 0;
  let current = '';
  for (const c of text) {
    if (c === '<') depth++;
    if (c === '>') depth--;
    if (c === ',' && depth === 0) { params.push(current.trim()); current = ''; continue; }
    current += c;
  }
  if (current.trim()) params.push(current.trim());
  return params;
}

/** Littéraux "…" d'une expression (hors blocs de texte). */
export function literals(text) {
  const found = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "'") { i = skipString(text, i) - 1; continue; }
    if (text[i] !== '"') continue;
    if (text.startsWith('"""', i)) { i = skipString(text, i) - 1; continue; }
    const stop = skipString(text, i);
    found.push(text.slice(i + 1, stop - 1));
    i = stop - 1;
  }
  return found;
}

/** Expression d'une déclaration `nom = …;` commençant en `from` (point-virgule hors parenthèses et accolades). */
function expressionAt(source, from) {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'") { i = skipString(source, i) - 1; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ';' && depth <= 0) return source.slice(from, i);
  }
  return source.slice(from);
}

const lineOf = (source, index) => source.slice(0, index).split('\n').length;

function walk(folder, test, files = []) {
  let names;
  try {
    names = readdirSync(folder);
  } catch {
    return files;
  }
  for (const name of names) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) walk(path, test, files);
    else if (test(path)) files.push(path);
  }
  return files;
}

const MARKERS = /new (?:NotificationFeed\.)?Avis\(|new (?:PushRules\.)?Todo\(|insert into tracking\.(?:notifications|push_queue)/;

/**
 * Genres créés par le code. `files` : [{ path, source }] des Java ; `migrations` : [{ path, source }] des SQL ;
 * `categories` : catégories masquables lues dans ExchangeRules. Renvoie { kinds: Map(genre → [lieux]), todo:
 * Map(genre → [lieux]), problems: [texte] }.
 */
export function codeKinds(files, migrations, categories) {
  const prefixes = [...new Set([...categories, ...FIXED_CATEGORIES])];
  const kindPattern = new RegExp(`^(?:${prefixes.join('|')})_[a-z0-9]+(?:_[a-z0-9]+)*$`);
  const kinds = new Map();
  const todo = new Map();
  const problems = [];
  const add = (map, kind, where) => {
    if (!map.has(kind)) map.set(kind, []);
    if (!map.get(kind).includes(where)) map.get(kind).push(where);
  };
  const java = files.map(({ path, source }) => {
    const clean = stripComments(source);
    const className = (clean.match(/\b(?:final\s+)?(?:class|interface|record|enum)\s+(\w+)/) || [])[1];
    return { path, clean, className, notifications: MARKERS.test(clean) };
  });

  // Constantes : NOM (dans son fichier) et Classe.NOM (partout) → littéraux.
  const constants = new Map();
  for (const file of java) {
    for (const match of file.clean.matchAll(/\bstatic\s+final\s+String\s+(\w+)\s*=\s*/g)) {
      const values = literals(expressionAt(file.clean, match.index + match[0].length));
      constants.set(`${file.path}#${match[1]}`, values);
      if (file.className) constants.set(`${file.className}.${match[1]}`, values);
      if (/KIND/.test(match[1])) {
        for (const value of values) {
          if (kindPattern.test(value)) add(kinds, value, `${file.path}:${lineOf(file.clean, match.index)}`);
        }
      }
    }
  }

  // Déclarations à paramètre `kind` ou `precision` des fichiers de notifications.
  const declarations = [];
  for (const file of java.filter((item) => item.notifications)) {
    const pattern = /\b(record\s+)?(\w+)\s*\(([^()]*\bString\s+(?:kind|precision)\b[^()]*)\)\s*(?:throws\s+[\w.,\s]+)?(\{|implements)/g;
    for (const match of file.clean.matchAll(pattern)) {
      const params = splitParams(match[3]);
      const index = params.findIndex((param) => /\bString\s+(?:kind|precision)$/.test(param));
      if (index < 0) continue;
      declarations.push({ file, name: match[2], arity: params.length, index, at: match.index, record: Boolean(match[1]) });
    }
  }

  /** Littéraux des déclarations `String nom = …;` du fichier (variable locale, ternaire ou switch). */
  const locals = (file, name) => [...file.clean.matchAll(new RegExp(`\\b(?:final\\s+)?(?:String|var)\\s+${name}\\s*=\\s*`, 'g'))]
    .flatMap((match) => literals(expressionAt(file.clean, match.index + match[0].length)));

  /**
   * Genres d'un argument. strict (new Avis) : un argument illisible est un problème ; sinon (paramètre « kind » d'une
   * autre méthode, qui peut désigner autre chose qu'un avis), seuls les littéraux de forme catégorie_précision comptent.
   */
  const resolve = (file, text, where, map, pattern, strict) => {
    const keep = (values) => {
      const found = values.filter((value) => pattern.test(value));
      for (const kind of found) add(map, kind, where);
      return found.length > 0;
    };
    if (/"[a-z]+_"\s*\+/.test(text)) {
      problems.push(`${where} : genre fabriqué par concaténation (${text}) ; écrivez chaque genre en entier.`);
      return;
    }
    if (keep(literals(text))) return;
    if (text.startsWith('"')) {
      if (strict) problems.push(`${where} : genre « ${literals(text)[0]} » mal formé (catégorie_précision, catégorie connue).`);
      return;
    }
    const qualified = text.match(/^(\w+)\.([A-Z][A-Z0-9_]*)$/);
    if (qualified) {
      const values = constants.get(`${qualified[1]}.${qualified[2]}`);
      if (values && keep(values)) return;
      if (strict) problems.push(`${where} : constante ${text} introuvable ou sans genre.`);
      return;
    }
    // Genre relu d'une ligne ou d'un objet (row.kind(), text[0]) : déjà compté là où il est écrit.
    if (!/^\w+$/.test(text)) return;
    if (keep(constants.get(`${file.path}#${text}`) ?? [])) return;
    if (keep(locals(file, text))) return;
    // Paramètre « kind » ou « precision » : lu aux appels de la méthode.
    if (text === 'kind' || text === 'precision' || !strict) return;
    problems.push(`${where} : genre illisible (${text}) ; écrivez-le en toutes lettres, dans une variable « kind » ou une constante.`);
  };

  for (const file of java) {
    // Avis : 2e argument de new Avis(…).
    for (const match of file.clean.matchAll(/new\s+(?:NotificationFeed\.)?Avis\s*\(/g)) {
      const { args } = splitArgs(file.clean, match.index + match[0].length - 1);
      if (args.length !== 6) continue;
      resolve(file, args[1].text, `${file.path}:${lineOf(file.clean, match.index)}`, kinds, kindPattern, true);
    }
    // Appels des déclarations à paramètre kind : `new Nom(` pour un enregistrement ou un constructeur ; `nom(` dans le
    // fichier de la méthode, `Classe.nom(` ailleurs.
    for (const declaration of declarations) {
      const owner = declaration.file;
      const constructor = declaration.record || /^[A-Z]/.test(declaration.name);
      let callPattern;
      if (constructor) callPattern = new RegExp(`new\\s+(?:\\w+\\.)?${declaration.name}\\s*\\(`, 'g');
      else if (file === owner) callPattern = new RegExp(`(?<![\\w.])${declaration.name}\\s*\\(`, 'g');
      else if (owner.className) callPattern = new RegExp(`(?<![\\w.])${owner.className}\\.${declaration.name}\\s*\\(`, 'g');
      else continue;
      for (const match of file.clean.matchAll(callPattern)) {
        const { args } = splitArgs(file.clean, match.index + match[0].length - 1);
        if (args.length !== declaration.arity) continue;
        const arg = args[declaration.index].text;
        if (/\bString\s+\w+$/.test(arg)) continue; // La déclaration elle-même.
        const where = `${file.path}:${lineOf(file.clean, match.index)}`;
        if (owner.className === 'NotificationResource' && declaration.name === 'add') {
          resolve(file, arg, where, todo, /^[a-z]+(?:_[a-z]+)*$/, false);
        } else {
          resolve(file, arg, where, kinds, kindPattern, false);
        }
      }
    }
    // Notifications poussées d'un « À traiter » : tout littéral todo_….
    if (file.notifications || /PushRules|AttentionWatch/.test(file.className ?? '')) {
      for (const value of literals(file.clean)) {
        if (/^todo_[a-z]+(?:_[a-z]+)*$/.test(value)) {
          const index = file.clean.indexOf(`"${value}"`);
          add(kinds, value, `${file.path}:${lineOf(file.clean, index)}`);
        }
      }
    }
  }

  // Déclencheurs SQL : genre des éléments posés dans tracking.push_queue.
  for (const { path, source } of migrations) {
    const clean = source.replace(/--[^\n]*/g, '');
    for (const match of clean.matchAll(/insert\s+into\s+tracking\.push_queue\s*\(([^)]*)\)\s*(select|values)/gi)) {
      const columns = match[1].split(',').map((column) => column.trim());
      const index = columns.indexOf('kind');
      if (index < 0) continue;
      const after = clean.slice(match.index + match[0].length);
      const kind = after.match(/^\s+(?:distinct\s+on\s*\([^)]*\)\s+)?[\w.]+,\s*'([a-z_]+)'/i);
      const where = `${path}:${lineOf(clean, match.index)}`;
      if (index !== 1 || !kind) {
        problems.push(`${where} : genre de la notification poussée illisible (2e colonne : un littéral 'genre').`);
        continue;
      }
      add(kinds, kind[1], where);
    }
    if (/insert\s+into\s+tracking\.notifications\b/i.test(clean)) {
      problems.push(`${path} : avis créé en SQL ; créez-le en Java (NotificationFeed) pour qu'il soit traduit et inventorié.`);
    }
  }
  return { kinds, todo, problems };
}

/**
 * Genres du tableau : tout `genre` entre accents graves de la colonne « Genre » d'un tableau. Les tableaux dont l'en-tête
 * a une colonne « À traiter » donnent les « À traiter » de la cloche ; les autres, les avis et notifications poussées.
 */
export function docKinds(markdown) {
  const kinds = new Set();
  const todo = new Set();
  let columns = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) { columns = null; continue; }
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
    if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) continue;
    if (!columns) {
      columns = cells;
      continue;
    }
    const genre = columns.findIndex((cell) => /^genre$/i.test(cell));
    if (genre < 0 || !cells[genre]) continue;
    const target = columns.some((cell) => /^à traiter$/i.test(cell)) ? todo : kinds;
    for (const match of cells[genre].matchAll(/`([a-z0-9_]+)`/g)) target.add(match[1]);
  }
  return { kinds, todo };
}

/** Catégories masquables : littéraux de ExchangeRules.AVIS_KINDS. */
export function mutedCategories(exchangeRules) {
  const clean = stripComments(exchangeRules);
  const start = clean.search(/AVIS_KINDS\s*=\s*List\.of\(/);
  if (start < 0) return [];
  return literals(expressionAt(clean, start));
}

/** Contrôle complet : renvoie les problèmes (vide si l'inventaire est à jour). */
export function check(root) {
  const relativePath = (path) => relative(root, path).split(sep).join('/');
  const files = walk(join(root, 'services'), (path) => path.endsWith('.java') && path.split(sep).join('/').includes('/src/main/java/'))
    .map((path) => ({ path: relativePath(path), source: readFileSync(path, 'utf8') }));
  const migrations = walk(join(root, 'supabase', 'migrations'), (path) => path.endsWith('.sql'))
    .map((path) => ({ path: relativePath(path), source: readFileSync(path, 'utf8') }));
  const rules = files.find((file) => file.path.endsWith('/ExchangeRules.java'));
  const categories = rules ? mutedCategories(rules.source) : [];
  const problems = [];
  if (!categories.length) problems.push('ExchangeRules.AVIS_KINDS introuvable : catégories des avis inconnues.');
  const code = codeKinds(files, migrations, categories);
  problems.push(...code.problems);
  let markdown;
  try {
    markdown = readFileSync(join(root, 'docs', 'NOTIFICATIONS.md'), 'utf8');
  } catch {
    return [...problems, 'docs/NOTIFICATIONS.md introuvable.'];
  }
  const doc = docKinds(markdown);
  for (const [kind, places] of [...code.kinds].sort()) {
    if (!doc.kinds.has(kind)) problems.push(`Genre « ${kind} » absent de docs/NOTIFICATIONS.md (créé dans ${places[0]}).`);
  }
  for (const [kind, places] of [...code.todo].sort()) {
    if (!doc.todo.has(kind)) problems.push(`« À traiter » « ${kind} » absent de docs/NOTIFICATIONS.md (${places[0]}).`);
  }
  for (const kind of [...doc.kinds].sort()) {
    if (!code.kinds.has(kind)) problems.push(`Genre « ${kind} » du tableau introuvable dans le code (retiré ou mal écrit ?).`);
  }
  for (const kind of [...doc.todo].sort()) {
    if (!code.todo.has(kind)) problems.push(`« À traiter » « ${kind} » du tableau introuvable dans NotificationResource.`);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = process.argv[2] ?? process.cwd();
  const problems = check(root);
  if (problems.length) {
    console.error('Inventaire des notifications à mettre à jour (docs/NOTIFICATIONS.md) :');
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log('Inventaire des notifications à jour : chaque genre du code figure dans docs/NOTIFICATIONS.md.');
}
