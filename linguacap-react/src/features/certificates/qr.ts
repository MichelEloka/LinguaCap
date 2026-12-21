/**
 * Encodeur de QR code (ISO/CEI 18004), sans dépendance, réduit à ce qu'imprime le certificat LinguaKlar : l'adresse de
 * vérification (`https://linguaklar.emichfer.org/certificat/LK-B1-7KQ4-M2XA`, 58 octets). Mode octet (UTF-8), niveau de
 * correction M (15 % de modules abîmés tolérés), versions 1 à 6 (21 à 41 modules de côté, 106 octets au plus) ; la
 * plus petite version qui suffit est choisie, puis le masque de moindre pénalité (règles N1 à N4 de la norme).
 *
 * Étapes, dans l'ordre de la norme : suite de bits (indicateur de mode, longueur, octets, terminateur, octets de
 * remplissage 0xEC 0x11), blocs et codes correcteurs de Reed-Solomon sur GF(256) (polynôme 0x11D), entrelacement,
 * motifs fixes (repères de position et séparateurs, lignes de synchronisation, repère d'alignement, module sombre),
 * placement en zigzag, masque, informations de format (BCH 15,5, polynôme 0x537, masque 0x5412).
 *
 * Module pur (ni DOM ni Vite) : vérifié par tests/certificate-qr.spec.ts, sur des vecteurs de la norme (générateur de
 * l'annexe A, codes correcteurs de l'exemple de l'annexe I, informations de format de l'annexe C) et sur des symboles
 * entiers produits par un encodeur indépendant (ZXing).
 */

/** Indices des niveaux de correction dans les informations de format (L = 01, M = 00, Q = 11, H = 10). */
const EC_FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 } as const;
export type QrErrorLevel = keyof typeof EC_FORMAT_BITS;

/** Blocs du niveau M : codes correcteurs par bloc et mots de données de chaque bloc (tableau 9 de la norme). */
const M_BLOCKS: Record<number, { ecPerBlock: number; dataPerBlock: readonly number[] }> = {
  1: { ecPerBlock: 10, dataPerBlock: [16] },
  2: { ecPerBlock: 16, dataPerBlock: [28] },
  3: { ecPerBlock: 26, dataPerBlock: [44] },
  4: { ecPerBlock: 18, dataPerBlock: [32, 32] },
  5: { ecPerBlock: 24, dataPerBlock: [43, 43] },
  6: { ecPerBlock: 16, dataPerBlock: [27, 27, 27, 27] },
};
export const QR_MAX_VERSION = 6;

/** Mots de données d'une version au niveau M. */
export const dataCodewords = (version: number) => M_BLOCKS[version].dataPerBlock.reduce((sum, count) => sum + count, 0);
/** Octets que peut porter une version au niveau M en mode octet (4 bits de mode, 8 bits de longueur). */
export const byteCapacity = (version: number) => Math.floor((dataCodewords(version) * 8 - 12) / 8);

// ---------------------------------------------------------------------------------------------------------------------
// Corps de Galois GF(256), polynôme primitif x⁸ + x⁴ + x³ + x² + 1 (0x11D)
// ---------------------------------------------------------------------------------------------------------------------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let value = 1;
  for (let power = 0; power < 255; power += 1) {
    EXP[power] = value;
    LOG[value] = power;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let power = 255; power < 512; power += 1) EXP[power] = EXP[power - 255];
}
const multiply = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

/** Exposant de α d'un élément non nul (pour comparer aux tables de la norme, écrites en puissances de α). */
export const gfLog = (value: number) => LOG[value];

/** Polynôme générateur de degré `degree` : (x − α⁰)(x − α¹)…, coefficients du plus haut degré au terme constant. */
export function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let root = 0; root < degree; root += 1) {
    const next = new Uint8Array(poly.length + 1);
    for (let index = 0; index < poly.length; index += 1) {
      next[index] ^= poly[index];
      next[index + 1] ^= multiply(poly[index], EXP[root]);
    }
    poly = next;
  }
  return poly;
}

/** Codes correcteurs d'un bloc : reste de la division de données·x^degré par le générateur. */
export function rsEncode(data: ArrayLike<number>, degree: number): Uint8Array {
  const generator = rsGenerator(degree);
  const remainder = new Uint8Array(degree);
  for (let index = 0; index < data.length; index += 1) {
    const factor = data[index] ^ remainder[0];
    remainder.copyWithin(0, 1);
    remainder[degree - 1] = 0;
    for (let term = 0; term < degree; term += 1) remainder[term] ^= multiply(generator[term + 1], factor);
  }
  return remainder;
}

// ---------------------------------------------------------------------------------------------------------------------
// Suite de bits et mots de code
// ---------------------------------------------------------------------------------------------------------------------

/** Plus petite version (1 à 6) qui porte `length` octets au niveau M ; erreur au-delà de 106 octets. */
export function versionFor(length: number): number {
  for (let version = 1; version <= QR_MAX_VERSION; version += 1) if (length <= byteCapacity(version)) return version;
  throw new RangeError(`Texte trop long pour un QR code de version ${QR_MAX_VERSION} (${length} octets, ${byteCapacity(QR_MAX_VERSION)} au plus).`);
}

/** Mots de données d'un texte en mode octet : mode 0100, longueur sur 8 bits, octets, terminateur, remplissage. */
export function dataCodewordsOf(bytes: Uint8Array, version: number): Uint8Array {
  const capacity = dataCodewords(version);
  if (bytes.length > byteCapacity(version)) throw new RangeError('Texte trop long pour cette version.');
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let bit = length - 1; bit >= 0; bit -= 1) bits.push((value >>> bit) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, 8);
  bytes.forEach((byte) => push(byte, 8));
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words = new Uint8Array(capacity);
  for (let index = 0; index < bits.length / 8; index += 1) {
    words[index] = bits.slice(index * 8, index * 8 + 8).reduce((byte, bit) => (byte << 1) | bit, 0);
  }
  for (let index = bits.length / 8, pad = 0; index < capacity; index += 1, pad += 1) words[index] = pad % 2 ? 0x11 : 0xec;
  return words;
}

/** Suite finale : mots de données des blocs entrelacés, puis leurs codes correcteurs entrelacés. */
export function interleavedCodewords(data: Uint8Array, version: number): Uint8Array {
  const { ecPerBlock, dataPerBlock } = M_BLOCKS[version];
  const blocks: Uint8Array[] = [];
  let offset = 0;
  for (const count of dataPerBlock) {
    blocks.push(data.subarray(offset, offset + count));
    offset += count;
  }
  const corrections = blocks.map((block) => rsEncode(block, ecPerBlock));
  const result: number[] = [];
  const longest = Math.max(...dataPerBlock);
  for (let index = 0; index < longest; index += 1) blocks.forEach((block) => { if (index < block.length) result.push(block[index]); });
  for (let index = 0; index < ecPerBlock; index += 1) corrections.forEach((block) => result.push(block[index]));
  return Uint8Array.from(result);
}

// ---------------------------------------------------------------------------------------------------------------------
// Matrice
// ---------------------------------------------------------------------------------------------------------------------

/** Informations de format : niveau et masque (5 bits), code BCH(15,5) de générateur 0x537, masque 0x5412. */
export function formatBits(level: QrErrorLevel, mask: number): number {
  const data = (EC_FORMAT_BITS[level] << 3) | mask;
  let remainder = data;
  for (let step = 0; step < 10; step += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  return ((data << 10) | (remainder & 0x3ff)) ^ 0x5412;
}

/** Centres des repères d'alignement (versions 2 à 6 : un seul repère, en bas à droite). */
export const alignmentCenters = (version: number): number[] => (version === 1 ? [] : [6, version * 4 + 10]);

/** Masques de la norme : `true` si le module (ligne, colonne) est inversé. */
export const MASKS: readonly ((row: number, column: number) => boolean)[] = [
  (row, column) => (row + column) % 2 === 0,
  (row) => row % 2 === 0,
  (_row, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0,
  (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => ((row * column) % 2) + ((row * column) % 3) === 0,
  (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2 === 0,
  (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2 === 0,
];

class Grid {
  readonly size: number;
  readonly dark: boolean[][];
  readonly fixed: boolean[][];

  constructor(size: number) {
    this.size = size;
    this.dark = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }

  set(row: number, column: number, dark: boolean) {
    this.dark[row][column] = dark;
    this.fixed[row][column] = true;
  }
}

/** Motifs fixes : repères de position et séparateurs, synchronisation, alignement, module sombre, zones de format. */
function drawFunctionPatterns(grid: Grid, version: number) {
  const { size } = grid;
  // Lignes de synchronisation (ligne 6 et colonne 6), modules sombres aux indices pairs.
  for (let index = 0; index < size; index += 1) {
    grid.set(6, index, index % 2 === 0);
    grid.set(index, 6, index % 2 === 0);
  }
  // Repères de position (7 × 7) entourés de leur séparateur clair.
  for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const row = top + dr;
        const column = left + dc;
        if (row < 0 || row >= size || column < 0 || column >= size) continue;
        const ring = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        grid.set(row, column, ring !== 2 && ring !== 4);
      }
    }
  }
  // Repères d'alignement (5 × 5), sauf ceux qui chevauchent un repère de position.
  const centers = alignmentCenters(version);
  for (const row of centers) {
    for (const column of centers) {
      if ((row === 6 && column === 6) || (row === 6 && column === size - 7) || (row === size - 7 && column === 6)) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) grid.set(row + dr, column + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }
  }
  // Zones de format réservées (écrites après le choix du masque) et module sombre.
  drawFormat(grid, 0);
}

/**
 * Informations de format, en deux copies : autour du repère du haut à gauche (bit 14 en ligne 8, colonne 0 ; bit 0 en
 * colonne 8, ligne 0), puis réparties entre le bas à gauche (colonne 8) et le haut à droite (ligne 8). Module sombre en
 * (4·version + 9, 8).
 */
function drawFormat(grid: Grid, bits: number) {
  const { size } = grid;
  const bit = (index: number) => ((bits >>> index) & 1) === 1;
  for (let index = 0; index <= 5; index += 1) grid.set(index, 8, bit(index));
  grid.set(7, 8, bit(6));
  grid.set(8, 8, bit(7));
  grid.set(8, 7, bit(8));
  for (let index = 9; index < 15; index += 1) grid.set(8, 14 - index, bit(index));
  for (let index = 0; index < 8; index += 1) grid.set(8, size - 1 - index, bit(index));
  for (let index = 8; index < 15; index += 1) grid.set(size - 15 + index, 8, bit(index));
  grid.set(size - 8, 8, true);
}

/** Ordre de placement des bits : colonnes deux par deux depuis la droite, en montant puis en descendant, colonne 6 sautée. */
export function placementOrder(size: number, fixed: boolean[][]): [number, number][] {
  const order: [number, number][] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (const column of [right, right - 1]) if (!fixed[row][column]) order.push([row, column]);
    }
  }
  return order;
}

/** Pénalité d'un symbole (règles N1 à N4 de la norme) : le masque retenu est celui de plus faible pénalité. */
export function penalty(dark: boolean[][]): number {
  const size = dark.length;
  let score = 0;
  const lines = [
    ...dark,
    ...Array.from({ length: size }, (_, column) => dark.map((row) => row[column])),
  ];
  // N1 : suites de 5 modules ou plus de même couleur dans une ligne ou une colonne (3 + longueur − 5).
  for (const line of lines) {
    let run = 1;
    for (let index = 1; index <= size; index += 1) {
      if (index < size && line[index] === line[index - 1]) run += 1;
      else {
        if (run >= 5) score += 3 + run - 5;
        run = 1;
      }
    }
  }
  // N2 : blocs de 2 × 2 de même couleur (3 chacun).
  for (let row = 0; row < size - 1; row += 1) {
    for (let column = 0; column < size - 1; column += 1) {
      const color = dark[row][column];
      if (color === dark[row][column + 1] && color === dark[row + 1][column] && color === dark[row + 1][column + 1]) score += 3;
    }
  }
  // N3 : motif 1:1:3:1:1 (sombre, clair, sombre ×3, clair, sombre) précédé ou suivi de 4 modules clairs (40 chacun) ;
  // l'extérieur du symbole compte comme clair (zone de silence).
  const pattern = [true, false, true, true, true, false, true];
  for (const line of lines) {
    const at = (index: number) => index >= 0 && index < size && line[index];
    for (let start = -4; start + 7 <= size + 4; start += 1) {
      if (!pattern.every((value, offset) => at(start + offset) === value)) continue;
      const lightBefore = [1, 2, 3, 4].every((gap) => !at(start - gap));
      const lightAfter = [0, 1, 2, 3].every((gap) => !at(start + 7 + gap));
      if (lightBefore || lightAfter) score += 40;
    }
  }
  // N4 : écart de la proportion de modules sombres à 50 %, par tranche de 5 % (10 chacune).
  const darkCount = dark.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
  const total = size * size;
  score += 10 * Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  return score;
}

export interface QrCode {
  version: number;
  size: number;
  mask: number;
  /** `modules[ligne][colonne]` : vrai pour un module sombre (sans la zone de silence de 4 modules). */
  modules: boolean[][];
}

/**
 * QR code d'un texte (mode octet UTF-8, niveau M). `mask` impose un masque (0 à 7) : utile aux tests, qui comparent à
 * un encodeur de référence ; sinon le masque de plus faible pénalité est retenu.
 */
export function encodeQr(text: string, options: { mask?: number } = {}): QrCode {
  const bytes = new TextEncoder().encode(text);
  const version = versionFor(bytes.length);
  const codewords = interleavedCodewords(dataCodewordsOf(bytes, version), version);
  const size = version * 4 + 17;
  const base = new Grid(size);
  drawFunctionPatterns(base, version);
  const order = placementOrder(size, base.fixed);
  // Bits restants (7 pour les versions 2 à 6) : laissés clairs avant masque, comme le veut la norme.
  order.forEach(([row, column], index) => {
    base.dark[row][column] = index < codewords.length * 8 && ((codewords[index >>> 3] >>> (7 - (index & 7))) & 1) === 1;
  });
  const masked = (mask: number) => {
    const grid = new Grid(size);
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        grid.dark[row][column] = base.fixed[row][column] ? base.dark[row][column] : base.dark[row][column] !== MASKS[mask](row, column);
        grid.fixed[row][column] = base.fixed[row][column];
      }
    }
    drawFormat(grid, formatBits('M', mask));
    return grid;
  };
  let chosen = options.mask ?? -1;
  if (chosen < 0) {
    let best = Infinity;
    for (let mask = 0; mask < MASKS.length; mask += 1) {
      const score = penalty(masked(mask).dark);
      if (score < best) {
        best = score;
        chosen = mask;
      }
    }
  }
  return { version, size, mask: chosen, modules: masked(chosen).dark };
}

/**
 * Tracé SVG des modules sombres (un seul chemin, un rectangle par suite horizontale), dans un carré de `size` unités
 * dont la zone de silence (4 modules) est comprise : à poser sur un fond clair.
 */
export function qrPath(code: QrCode, size: number, x = 0, y = 0): string {
  const unit = size / (code.size + 8);
  const parts: string[] = [];
  const round = (value: number) => Math.round(value * 1000) / 1000;
  code.modules.forEach((row, rowIndex) => {
    for (let column = 0; column < code.size; column += 1) {
      if (!row[column]) continue;
      let end = column;
      while (end + 1 < code.size && row[end + 1]) end += 1;
      parts.push(`M${round(x + (column + 4) * unit)} ${round(y + (rowIndex + 4) * unit)}h${round((end - column + 1) * unit)}v${round(unit)}h${round(-(end - column + 1) * unit)}z`);
      column = end;
    }
  });
  return parts.join('');
}
