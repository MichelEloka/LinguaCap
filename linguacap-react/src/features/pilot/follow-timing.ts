/**
 * Écoute suivie : découpage d'une transcription en unités (lettres, éléments d'une liste ou répliques) et repérage, dans
 * le son lui-même, du moment où chacune est prononcée. Aucun repère n'est stocké : les zones de parole sont trouvées dans
 * l'enveloppe du son (silences entre les lettres, les mots d'une liste ou les répliques), puis rapprochées des unités.
 * Sans correspondance sûre, rien n'est synchronisé (la transcription reste lisible telle quelle).
 *
 * Module pur, sans dépendance au navigateur : `envelope` reçoit les échantillons décodés, les autres fonctions des nombres.
 */

/** Pas de l'enveloppe (secondes). */
export const ENVELOPE_STEP = 0.02;

export type FollowMode = 'letters' | 'items' | 'lines';

export interface FollowUnit {
  index: number;
  /** Texte affiché et attendu à l'oral (sans le nom de la personne qui parle). */
  text: string;
  speaker: string | null;
  /** Ligne de la transcription (groupe de lettres, ligne d'une liste). */
  row: number;
  /** Nombre de lettres prononcées : la durée attendue en dépend. */
  weight: number;
  /** Traduction de la ligne (« [fr] … » des niveaux B), affichée sous la réplique ; jamais prononcée. */
  gloss: string | null;
}

export interface FollowScript { mode: FollowMode; units: FollowUnit[]; rows: number }

export interface Segment { start: number; end: number }

const SPEAKER = /^([A-ZÄÖÜÉ][\p{L}’'-]*(?:\s[A-ZÄÖÜÉ][\p{L}’'-]*){0,2})\s?:\s+(.+)$/u;
/** Traduction ou note des niveaux B (« [fr] … », « [fr?] … ») : affichée ailleurs, jamais prononcée. */
const GLOSS = /\s*\[fr\??\]\s*(.*)$/u;
const LETTER = /^[A-ZÄÖÜ]$|^ß$/u;

/** Lettres prononcées ; un chiffre se dit en plusieurs lettres (« 1961 », « neunzehnhunderteinundsechzig »). */
const weightOf = (text: string) => (text.match(/\p{L}/gu) ?? []).length + 4 * (text.match(/\p{Nd}/gu) ?? []).length;

/** Réplique « Nom : texte » (même règle que les bulles de dialogue du cours), sinon texte seul. */
function speakerLine(line: string): { speaker: string | null; text: string } {
  const match = line.match(SPEAKER);
  if (!match || match[1].length > 26 || match[1] === match[1].toUpperCase()) return { speaker: null, text: line };
  return { speaker: match[1], text: match[2] };
}

/**
 * Éléments d'une ligne qui énumère des mots courts séparés par des virgules (« das Buch, die Bücher »), sinon null. Une
 * question, une exclamation ou plusieurs phrases (« Noch einmal, bitte. Langsam, bitte. ») ne sont pas des listes.
 */
function listItems(line: string): string[] | null {
  if (speakerLine(line).speaker || /[?!]|[.;:]\s/.test(line)) return null;
  const items = line.split(',').map((item) => item.trim().replace(/[.!?;]+$/, '')).filter(Boolean);
  return items.length >= 2 && items.every((item) => item.split(/\s+/).length <= 3 && weightOf(item) > 0) ? items : null;
}

/**
 * Unités d'une transcription. Une ligne qui énumère des éléments courts séparés par des virgules (alphabet, paires de
 * sons, singulier et pluriel) se suit élément par élément, toute autre ligne (réplique, phrase, titre) d'un bloc :
 * `letters` si toutes les unités sont des lettres, `items` si une ligne au moins est découpée, `lines` sinon.
 * `granular: false` force le suivi ligne par ligne. Null : moins de deux unités.
 */
export function followScript(transcript: string | null | undefined, granular = true): FollowScript | null {
  if (!transcript) return null;
  const lines = transcript.split('\n').map((raw) => {
    const gloss = raw.match(GLOSS)?.[1]?.trim() || null;
    return { text: raw.replace(GLOSS, '').trim(), gloss };
  }).filter((line) => line.text);
  if (!lines.length) return null;
  const units: FollowUnit[] = [];
  let split = false;
  lines.forEach((line, row) => {
    const items = granular ? listItems(line.text) : null;
    if (items) {
      split = true;
      for (const text of items) units.push({ index: units.length, text, speaker: null, row, weight: weightOf(text), gloss: null });
      return;
    }
    const { speaker, text } = speakerLine(line.text);
    units.push({ index: units.length, text, speaker, row, weight: Math.max(1, weightOf(text)), gloss: line.gloss });
  });
  if (units.length < 2) return null;
  const mode: FollowMode = units.every((unit) => LETTER.test(unit.text)) ? 'letters' : split ? 'items' : 'lines';
  return { mode, units, rows: lines.length };
}

/** Énergie (moyenne quadratique) des échantillons par tranche de `step` secondes. */
export function envelope(samples: Float32Array, rate: number, step = ENVELOPE_STEP): Float32Array {
  const size = Math.max(1, Math.round(rate * step));
  const out = new Float32Array(Math.ceil(samples.length / size));
  for (let index = 0; index < out.length; index++) {
    const from = index * size;
    const to = Math.min(samples.length, from + size);
    let sum = 0;
    for (let k = from; k < to; k++) sum += samples[k] * samples[k];
    out[index] = Math.sqrt(sum / Math.max(1, to - from));
  }
  return out;
}

/**
 * Zones de parole de l'enveloppe : au-dessus d'un seuil tiré du bruit de fond et du niveau de la voix, séparées par au
 * moins `minGap` secondes de silence ; les sursauts plus courts que `minLength` sont ignorés.
 */
export function speechRegions(env: ArrayLike<number>, step = ENVELOPE_STEP, minGap = 0.12, minLength = 0.05): Segment[] {
  if (!env.length) return [];
  const sorted = Array.from(env).sort((a, b) => a - b);
  const noise = sorted[Math.floor(sorted.length * 0.1)];
  const peak = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))];
  if (peak <= 0) return [];
  const threshold = Math.max(noise * 3, noise + (peak - noise) * 0.08);
  const gapFrames = Math.max(1, Math.round(minGap / step));
  const regions: Segment[] = [];
  let start = -1;
  let quiet = 0;
  for (let index = 0; index < env.length; index++) {
    if (env[index] > threshold) {
      if (start < 0) start = index;
      quiet = 0;
    } else if (start >= 0 && ++quiet >= gapFrames) {
      regions.push({ start: start * step, end: (index - quiet + 1) * step });
      start = -1;
      quiet = 0;
    }
  }
  if (start >= 0) regions.push({ start: start * step, end: (env.length - quiet) * step });
  return regions.filter((region) => region.end - region.start >= minLength);
}

/** Durée fixe d'une unité, en lettres : une lettre isolée ou un mot court se dit plus longuement que sa longueur. */
const UNIT_OVERHEAD = 3;
/** Poids d'un long silence dans le choix des coupures (face à l'écart de durée). */
const GAP_WEIGHT = 0.6;

/**
 * Rapproche les zones de parole des unités, dans l'ordre : chaque unité reçoit une suite de zones consécutives (les mots
 * d'une réplique). Le découpage retenu (programmation dynamique) accorde au mieux le temps de parole de chaque unité à sa
 * longueur, en coupant de préférence aux longs silences. Il est refusé si une unité reste trop loin de sa durée attendue
 * (une réplique de deux mots n'occupe pas la moitié du son). Null : pas de correspondance sûre.
 */
export function alignUnits(regions: Segment[], weights: number[]): Segment[] | null {
  const count = weights.length;
  const size = regions.length;
  if (count < 2 || size < count) return null;
  const spoken = [0];
  for (const region of regions) spoken.push(spoken[spoken.length - 1] + (region.end - region.start));
  const loads = weights.map((weight) => weight + UNIT_OVERHEAD);
  const load = loads.reduce((sum, value) => sum + value, 0);
  const expected = loads.map((value) => (value / load) * spoken[size]);
  const gaps = regions.slice(1).map((region, index) => Math.max(0.01, region.start - regions[index].end));
  const typical = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0.1;
  // best[i][b] : coût minimal des i premières unités sur les b premières zones ; from[i][b] : début de la i-ème unité.
  const best = Array.from({ length: count + 1 }, () => new Float64Array(size + 1).fill(Infinity));
  const from = Array.from({ length: count + 1 }, () => new Int32Array(size + 1));
  best[0][0] = 0;
  for (let unit = 1; unit <= count; unit++) {
    // Chaque unité garde au moins une zone, et il en reste une pour chacune des suivantes.
    for (let end = unit; end <= size - (count - unit); end++) {
      for (let start = unit - 1; start < end; start++) {
        const previous = best[unit - 1][start];
        if (previous === Infinity) continue;
        const ratio = (spoken[end] - spoken[start]) / expected[unit - 1];
        const cut = unit > 1 ? -GAP_WEIGHT * Math.log(gaps[start - 1] / typical) : 0;
        const cost = previous + Math.log(ratio) ** 2 + cut;
        if (cost < best[unit][end]) { best[unit][end] = cost; from[unit][end] = start; }
      }
    }
  }
  if (best[count][size] === Infinity) return null;
  const segments: Segment[] = new Array(count);
  let end = size;
  for (let unit = count; unit >= 1; unit--) {
    const start = from[unit][end];
    segments[unit - 1] = { start: regions[start].start, end: regions[end - 1].end };
    if (unit > 1 && regions[start].start - regions[start - 1].end < 0.1) return null;
    const ratio = (spoken[end] - spoken[start]) / expected[unit - 1];
    if (ratio < 0.3 || ratio > 3.3) return null;
    end = start;
  }
  return segments;
}

/** Unité prononcée à l'instant `time` : la dernière commencée, gardée jusqu'au début de la suivante. */
export function activeUnit(segments: Segment[], time: number): number {
  let active = -1;
  for (let index = 0; index < segments.length; index++) {
    if (time >= segments[index].start - 0.08) active = index;
    else break;
  }
  if (active >= 0 && active === segments.length - 1 && time > segments[active].end + 1.2) return -1;
  return active;
}
