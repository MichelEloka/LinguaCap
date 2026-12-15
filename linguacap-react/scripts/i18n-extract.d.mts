/** Types de scripts/i18n-extract.mjs, pour le test de couverture (tests/i18n.spec.ts). */
export const dictionaryPath: string;
export function normalize(text: string): string;
export function looksLikeText(raw: string): boolean;
/** Textes relevés : clé normalisée → fichiers où elle apparaît. */
export function extractTexts(): Map<string, Set<string>>;
export function readDictionary(): Record<string, string>;
