import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// L'interface ne doit appeler que des opérations déclarées dans contracts/openapi.json.
// La passerelle vérifie l'autre sens dans ContractRoutesTest.

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const contract = JSON.parse(readFileSync(join(appRoot, '..', 'contracts', 'openapi.json'), 'utf8')) as {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: { Error: { required: string[] } } };
};

const methods = ['get', 'post', 'put', 'patch', 'delete'] as const;
const operations = Object.entries(contract.paths).flatMap(([template, item]) => methods
  .filter((method) => method in item)
  .map((method) => ({
    method: method.toUpperCase(),
    template,
    pattern: new RegExp('^' + template.replace(/\{[A-Za-z]+\}/g, '[^/?]+') + '(\\?.*)?$'),
  })));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

/** Fin d'une chaîne '…' ou "…" commencée à `start`. */
function stringEnd(source: string, start: number): number {
  for (let index = start + 1; index < source.length; index++) {
    if (source[index] === '\\') index++;
    else if (source[index] === source[start]) return index;
  }
  return source.length;
}
/** Fin d'une expression `${…}` commencée à `start` (après « ${ ») : accolades, chaînes et gabarits imbriqués compris. */
function interpolationEnd(source: string, start: number): number {
  let depth = 1;
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (char === '\'' || char === '"') index = stringEnd(source, index);
    else if (char === '`') index = templateOf(source, index).end;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return index;
  }
  return source.length;
}
/**
 * Gabarit `…` commencé à `start` : morceaux littéraux et interpolations (null), dans l'ordre, et position de sa fin. Un
 * gabarit imbriqué dans une interpolation (`${status ? `?status=${status}` : ''}`) est sauté entier.
 */
function templateOf(source: string, start: number): { parts: (string | null)[]; end: number } {
  const parts: (string | null)[] = [];
  let text = '';
  for (let index = start + 1; index < source.length; index++) {
    const char = source[index];
    if (char === '\\') {
      text += source[++index] ?? '';
    } else if (char === '`') {
      parts.push(text);
      return { parts, end: index };
    } else if (char === '$' && source[index + 1] === '{') {
      parts.push(text, null);
      text = '';
      index = interpolationEnd(source, index + 2);
    } else {
      text += char;
    }
  }
  parts.push(text);
  return { parts, end: source.length };
}
/**
 * Chemin appelé : une interpolation qui forme un segment (après « / ») ou qui précède encore du chemin devient « exemple » ;
 * collée en fin de chemin (`/admin/signups${query}` : chaîne de recherche facultative), elle est retirée.
 */
function pathOf(parts: (string | null)[]): string {
  let path = '';
  parts.forEach((part, index) => {
    if (part !== null) path += part;
    else if (path === '' || path.endsWith('/')
      || parts.slice(index + 1).some((rest) => rest !== null && rest !== '' && !rest.startsWith('?'))) path += 'exemple';
  });
  return path;
}

function apiCalls() {
  const calls: { file: string; method: string; path: string }[] = [];
  const call = /requestApi(?:<[^()]*?>)?\(\s*(['`])/g;
  for (const file of sourceFiles(join(appRoot, 'src'))) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(call)) {
      const open = match.index + match[0].length - 1;
      const literal = match[1] === '`' ? templateOf(source, open)
        : { parts: [source.slice(open + 1, stringEnd(source, open))], end: stringEnd(source, open) };
      const rest = source.slice(literal.end + 1);
      const next = rest.indexOf('requestApi');
      const options = rest.slice(0, next === -1 ? 400 : Math.min(next, 400));
      const method = /method:\s*'(POST|PUT|PATCH|DELETE)'/.exec(options)?.[1] ?? 'GET';
      calls.push({ file: relative(appRoot, file), method, path: pathOf(literal.parts) });
    }
  }
  return calls;
}

test('l’interface n’appelle que des routes déclarées dans le contrat', () => {
  const calls = apiCalls();
  expect(calls.length, 'aucun appel requestApi détecté : le test ne lit plus le code').toBeGreaterThan(10);
  const undeclared = calls.filter(({ method, path }) =>
    !operations.some((operation) => operation.method === method && operation.pattern.test(path)));
  expect(undeclared, 'appels absents de contracts/openapi.json').toEqual([]);
});

test('le format d’erreur du contrat correspond à celui que lit l’interface', () => {
  expect(contract.components.schemas.Error.required).toEqual(['code', 'message']);
  const client = readFileSync(join(appRoot, 'src', 'integration', 'api.ts'), 'utf8');
  expect(client).toContain("'message' in details");
});
