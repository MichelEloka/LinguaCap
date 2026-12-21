import { expect, test } from '@playwright/test';
import {
  alignmentCenters, byteCapacity, dataCodewordsOf, encodeQr, formatBits, gfLog, interleavedCodewords, MASKS, penalty, rsEncode, rsGenerator,
  versionFor,
} from '../src/features/certificates/qr';

/**
 * Encodeur de QR code du certificat LinguaKarl (src/features/certificates/qr.ts), sans navigateur : vecteurs de la norme
 * ISO/CEI 18004 (générateur de Reed-Solomon de l'annexe A, codes correcteurs de l'exemple de l'annexe I, informations
 * de format de l'annexe C, capacités du tableau 7) et symboles entiers comparés, module par module, à ceux de
 * l'encodeur indépendant ZXing 3.4.0 (`Encoder.encode(texte, ErrorCorrectionLevel.M)`), masque compris.
 */

const bits = (value: number) => value.toString(2).padStart(15, '0');
/** Matrice en lignes hexadécimales (bits de gauche à droite, complétés par des zéros), comme les vecteurs ZXing. */
const hexRows = (modules: boolean[][]) => modules.map((row) => {
  const line = row.map((dark) => (dark ? '1' : '0')).join('').padEnd(Math.ceil(row.length / 4) * 4, '0');
  return line.match(/.{4}/g)!.map((nibble) => parseInt(nibble, 2).toString(16)).join('');
}).join(' ');

test('Reed-Solomon : polynôme générateur de degré 10 (annexe A) et codes correcteurs de l’exemple « 01234567 » (annexe I)', () => {
  // g(x) = α⁰x¹⁰ + α²⁵¹x⁹ + α⁶⁷x⁸ + α⁴⁶x⁷ + α⁶¹x⁶ + α¹¹⁸x⁵ + α⁷⁰x⁴ + α⁶⁴x³ + α⁹⁴x² + α³²x + α⁴⁵
  expect([...rsGenerator(10)].map(gfLog)).toEqual([0, 251, 67, 46, 61, 118, 70, 64, 94, 32, 45]);
  // « 01234567 » en 1-M : 16 mots de données, 10 codes correcteurs.
  const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
  expect([...rsEncode(data, 10)]).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  // « HELLO WORLD » en 1-M (exemple classique de la littérature).
  expect([...rsEncode([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10)])
    .toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('informations de format : exemple de l’annexe C et table complète du niveau M', () => {
  // Niveau M (00), masque 101 : données 00101, BCH 0011011100, après masque 0x5412 : 100000011001110.
  expect(bits(formatBits('M', 5))).toBe('100000011001110');
  expect(Array.from({ length: 8 }, (_, mask) => bits(formatBits('M', mask)))).toEqual([
    '101010000010010', '101000100100101', '101111001111100', '101101101001011',
    '100010111111001', '100000011001110', '100111110010111', '100101010100000',
  ]);
  expect(bits(formatBits('L', 0))).toBe('111011111000100');
  expect(bits(formatBits('Q', 0))).toBe('011010101011111');
  expect(bits(formatBits('H', 0))).toBe('001011010001001');
});

test('capacités en mode octet au niveau M (tableau 7) et choix de la version', () => {
  expect([1, 2, 3, 4, 5, 6].map(byteCapacity)).toEqual([14, 26, 42, 62, 84, 106]);
  expect(versionFor(14)).toBe(1);
  expect(versionFor(15)).toBe(2);
  // Adresse de vérification d'un certificat : 57 octets, version 4 (33 × 33).
  expect(versionFor('https://linguacap.emichfer.org/certificat/LK-B1-7KQ4-M2XA'.length)).toBe(4);
  expect(() => versionFor(107)).toThrow(RangeError);
  // Mots de données : mode 0100, longueur, octets, terminateur, remplissage 0xEC 0x11.
  expect([...dataCodewordsOf(new TextEncoder().encode('hi'), 1)].slice(0, 5)).toEqual([0x40, 0x26, 0x86, 0x90, 0xec]);
  // Version 4 : deux blocs de 32 mots de données et 18 codes correcteurs, entrelacés.
  expect(interleavedCodewords(new Uint8Array(64), 4)).toHaveLength(100);
});

test('motifs fixes : repères de position, séparateurs, synchronisation, alignement et module sombre', () => {
  const code = encodeQr('https://linguacap.emichfer.org/certificat/LK-B1-7KQ4-M2XA');
  expect(code.version).toBe(4);
  expect(code.size).toBe(33);
  const at = (row: number, column: number) => code.modules[row][column];
  const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  for (const [top, left] of [[0, 0], [0, 26], [26, 0]]) {
    finder.forEach((line, dr) => [...line].forEach((cell, dc) => expect(at(top + dr, left + dc), `repère ${top},${left}`).toBe(cell === '1')));
  }
  // Séparateurs clairs autour des repères.
  for (let index = 0; index < 8; index += 1) {
    expect(at(7, index)).toBe(false);
    expect(at(index, 7)).toBe(false);
    expect(at(7, 32 - index)).toBe(false);
    expect(at(25, index)).toBe(false);
  }
  // Lignes de synchronisation : alternance sombre/clair entre les repères.
  for (let index = 8; index <= 24; index += 1) {
    expect(at(6, index)).toBe(index % 2 === 0);
    expect(at(index, 6)).toBe(index % 2 === 0);
  }
  // Repère d'alignement centré en (26, 26) pour la version 4.
  expect(alignmentCenters(4)).toEqual([6, 26]);
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) expect(at(26 + dr, 26 + dc)).toBe(Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  // Module sombre (4·V + 9, 8).
  expect(at(25, 8)).toBe(true);
  // Informations de format lues dans les deux copies : niveau M et masque retenu.
  const first = [0, 1, 2, 3, 4, 5].map((row) => at(row, 8)).concat([at(7, 8), at(8, 8), at(8, 7), ...[5, 4, 3, 2, 1, 0].map((column) => at(8, column))]);
  const second = Array.from({ length: 8 }, (_, index) => at(8, 32 - index)).concat(Array.from({ length: 7 }, (_, index) => at(26 + index, 8)));
  const read = (cells: boolean[]) => cells.reduce((value, dark, index) => value | (Number(dark) << index), 0);
  expect(read(first)).toBe(formatBits('M', code.mask));
  expect(read(second)).toBe(formatBits('M', code.mask));
});

test('masques : formules de la norme sur la ligne i et la colonne j', () => {
  const expected = [
    (i: number, j: number) => (i + j) % 2 === 0, (i: number) => i % 2 === 0, (_: number, j: number) => j % 3 === 0,
    (i: number, j: number) => (i + j) % 3 === 0, (i: number, j: number) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
    (i: number, j: number) => ((i * j) % 2) + ((i * j) % 3) === 0, (i: number, j: number) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
    (i: number, j: number) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0,
  ];
  for (let mask = 0; mask < 8; mask += 1) {
    for (let i = 0; i < 21; i += 1) for (let j = 0; j < 21; j += 1) expect(MASKS[mask](i, j)).toBe(expected[mask](i, j));
  }
  // Pénalité N2 d'un damier : aucun bloc 2 × 2 ; d'un aplat clair : tout y passe.
  const checker = Array.from({ length: 21 }, (_, i) => Array.from({ length: 21 }, (__, j) => (i + j) % 2 === 0));
  const flat = Array.from({ length: 21 }, () => new Array<boolean>(21).fill(false));
  expect(penalty(checker)).toBeLessThan(penalty(flat));
});

/** Symboles entiers de ZXing 3.4.0 (niveau M, mode octet), une ligne de modules par groupe hexadécimal. */
const ZXING = [
  { text: 'hello', version: 1, mask: 7, rows: 'fe63f8 826208 ba4ae8 ba32e8 ba6ae8 829a08 feabf8 001800 96c500 2c2218 1bcc68 ec9058 6b2a80 00d1a8 fe2570 82bd80 ba1388 bad178 ba68a8 826600 fef950' },
  { text: 'linguacap', version: 1, mask: 6, rows: 'fe93f8 82f208 ba9ae8 ba02e8 badae8 820208 feabf8 000000 9fb4b8 b47a00 e61e38 d96d20 6a79c0 00ced0 fef480 82c3f8 ba8340 baee20 ba3c98 821978 feacc0' },
  { text: 'https://linguacap.fr/x', version: 2, mask: 1, rows: 'fecabf8 826e208 badfae8 ba36ae8 ba362e8 82fea08 feaabf8 0018000 a339928 0453b58 6aab5e8 81295c0 e253b08 1d45b18 d351068 28623c0 da99f90 00ae888 feaea88 8239888 ba07f88 ba054b0 bab0dd8 8245d80 fe9c848' },
  { text: 'https://linguacap.emichfer.org/certificat', version: 3, mask: 6, rows: 'fea623f8 82d0b208 bacda2e8 ba05cae8 baaef2e8 82288a08 feaaabf8 002cb800 9f9b44b8 00f335b0 7b6f4020 4d3bcec8 37210b08 29ef83f8 bf657e28 a8102728 4a1d2940 d4d338b0 eb651ec8 cc7f2660 d64dcff0 00b768c0 fea59ac0 82c54898 ba9c9fd0 baab1c08 ba2375b8 821332e8 fee11800' },
  // Adresses de vérification des trois certificats du simulateur (mock-certificates.ts).
  { text: 'https://linguacap.emichfer.org/certificat/LK-B1-7KQ4-M2XA', version: 4, mask: 6, rows: 'fea6223f8 828612208 bab6942e8 ba4298ae8 baf9fcae8 8227a3208 feaaaabf8 007d93800 9fc8514b8 0d4f730f0 4fbdc12f8 d5254a730 6fac23b08 e4924a520 1fa13aa80 3c68a8468 d6ab0af80 bdb97a2a8 cf65b7f68 7cebb32e0 5ef49b950 c89c025e0 9654055f8 a997701b0 e27488fd0 009b668b0 fef7b5aa0 8299b18f0 bab959f90 bae8e8d58 ba6f575b8 8208003f8 fee552d80' },
  { text: 'https://linguacap.emichfer.org/certificat/LK-A2-9RTW-4HNC', version: 4, mask: 2, rows: 'fe10f93f8 82410e208 bad2062e8 bae176ae8 baeb95ae8 82ce6c208 feaaaabf8 00a29f800 be7cc33e0 b5acbd378 ab6f8c0b0 0d14af6f0 ce3298dd0 c4cd6e238 7715a0e10 140b2e7e0 d33943dc8 a988fd368 e691289b0 cd48ad5f8 9b3a09dc0 d4ffac668 a356447b0 a466b7070 8fd243f88 00d87a8a8 fe1347ab0 829c3f8f8 ba8b18fd8 bab92fc98 bad98c360 825e044e0 fec1d0910' },
  { text: 'https://linguacap.emichfer.org/certificat/LK-B2-3FPD-6YJH', version: 4, mask: 6, rows: 'fee6223f8 828612208 bab6942e8 ba6af8ae8 bac1dcae8 822fa3208 feaaaabf8 007d93800 9fd8514b8 0d4f330f0 8fdd812f8 9d656a730 af6c4bb08 d03a52520 0f3932a80 2de8a8468 f6ab0af80 3dfd3a2a8 8361f3f68 f8c9912e0 56149b950 a98c225e0 b75c0d5f8 a987781b0 e36498fd0 009b668b0 fe91f5aa0 82b9b18f0 bab559f90 bafae8d58 ba6fd75b8 8208083f8 fee452d80' },
  // Autres adresses de même longueur (mêmes versions, autres masques).
  { text: 'https://linguacap.emichfer.org/certificat/LC-B1-7KQ4-M2XA', version: 4, mask: 0, rows: 'fe33773f8 829d7fa08 ba31882e8 ba5d672e8 ba803bae8 825a15a08 feaaaabf8 003efe000 aa0f4c090 78b08cf08 d7ac06338 4408fca80 ee5176e58 55f127e48 5efe26d98 c10f57b90 ebdacde40 6cd0ccf18 9a14e2a38 8056de988 ef9987e48 4059fda18 9bbdc2438 7062c6c00 b631ddf80 00840b8d8 fe56a9ab8 82464e888 bae89efd0 ba2d5e0e8 baa2020e8 82436d890 fea24ea98' },
  { text: 'https://linguacap.emichfer.org/certificat/LC-A1-2345-6789', version: 4, mask: 1, rows: 'fee6223f8 82282aa08 ba84dd2e8 ba28522e8 ba754eae8 828f48a08 feaaaabf8 0063ab000 a35a19128 ade599a58 c6f917668 151d8bfd0 f78423b08 759c72b18 3abb7b8c8 95420aec0 be8f98b10 b1c599a48 0f0797f68 9165abcd8 36a0b2b18 0136b0f48 de7897168 342793950 c36498fd0 00955e888 fee1fcae8 82571b8d8 ba57a3f80 ba6a335b8 baff5f5b8 820e30dc0 fef61bfc8' },
  { text: 'https://linguacap.emichfer.org/certificat/LC-B2-XXXX-XXXX?source=pdf&lang=fr-FR&x=1', version: 5, mask: 6, rows: 'feabee43f8 829e7aea08 baff2462e8 ba4b44dae8 bad5960ae8 8210cdc208 feaaaaabf8 005b915000 9f9f9ab4b8 e98e333fd0 de6a49b088 a4057b8ef8 8f709bab68 29cd2138c0 c369d8b0e8 d8223a8b70 ca014a5fb8 a96a9e6520 e66b711dc8 d156106708 978d41af80 c5d93730a8 de7fa71948 ac22faa3f8 1af5211280 b95d2dce80 ee7b587d58 9032300830 8f1c0bcff8 00a17018b8 fe87172a88 82c922f890 ba8151bf90 bac1d37658 ba27690488 8202dabcf8 fe84898f28' },
  { text: 'https://linguacap.emichfer.org/certificat/LC-B2-XXXX-XXXX?source=pdf&lang=fr-FR&note=verification-publique', version: 6, mask: 0, rows: 'fe7723373f8 82cf5d75208 ba5b0321ae8 ba0caa3b2e8 bab900372e8 8234b7df208 feaaaaaabf8 002157f5800 aa295dcc890 79d78cc8a78 7b9aae82538 505bd4de898 22899765e50 04476ecca20 371cc446b58 ddd257d6290 b2a79fec340 8cf0e68ca78 eed6882c2b8 2d93e775b18 a290c4cc770 59b3d848f38 2e148862bd8 89b17666218 57b1dcc4f40 94db2c0c718 e3b626c46b8 e8dc456cf98 679bee8d658 38b2484cf40 8aade8c0118 51335ec7e00 aa8675c6f90 008c4c8a8f8 fe340ec3aa8 822dedfe898 babca5dcfe8 ba0e19c8c98 ba80c2a51b8 82153ff4910 fea17d5df98' },
];

test('symboles entiers identiques à ceux de ZXing, versions 1 à 6, masque choisi compris', () => {
  for (const reference of ZXING) {
    const code = encodeQr(reference.text);
    expect(code.version, reference.text).toBe(reference.version);
    expect(code.mask, reference.text).toBe(reference.mask);
    expect(hexRows(code.modules), reference.text).toBe(reference.rows);
  }
});
