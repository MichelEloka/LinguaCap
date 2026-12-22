import { expect, test } from '@playwright/test';
import {
  alignmentCenters, byteCapacity, dataCodewordsOf, encodeQr, formatBits, gfLog, interleavedCodewords, MASKS, penalty, rsEncode, rsGenerator,
  versionFor,
} from '../src/features/certificates/qr';

/**
 * Encodeur de QR code du certificat LinguaKlar (src/features/certificates/qr.ts), sans navigateur : vecteurs de la norme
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
  // Adresse de vérification d'un certificat : 58 octets, version 4 (33 × 33).
  expect(versionFor('https://linguaklar.emichfer.org/certificat/LK-B1-7KQ4-M2XA'.length)).toBe(4);
  expect(() => versionFor(107)).toThrow(RangeError);
  // Mots de données : mode 0100, longueur, octets, terminateur, remplissage 0xEC 0x11.
  expect([...dataCodewordsOf(new TextEncoder().encode('hi'), 1)].slice(0, 5)).toEqual([0x40, 0x26, 0x86, 0x90, 0xec]);
  // Version 4 : deux blocs de 32 mots de données et 18 codes correcteurs, entrelacés.
  expect(interleavedCodewords(new Uint8Array(64), 4)).toHaveLength(100);
});

test('motifs fixes : repères de position, séparateurs, synchronisation, alignement et module sombre', () => {
  const code = encodeQr('https://linguaklar.emichfer.org/certificat/LK-B1-7KQ4-M2XA');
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
  { text: 'https://linguaklar.emichfer.org/certificat', version: 3, mask: 5, rows: 'fe4263f8 82a86a08 bac382e8 bad45ae8 ba78fae8 821e2a08 feaaabf8 00d12800 829fd670 f4a735b0 dab9c900 9052adc0 c6a19b08 2471bb98 ff958460 c0799728 43375060 99e193b8 ee0f3cc8 a93bb600 877e6fb8 00e9f8c0 fe1bdae0 8269b888 ba479fd0 ba05f468 ba3747f0 827b84e8 feafd520' },
  // Adresses de vérification des quatre certificats du simulateur (mock-certificates.ts).
  { text: 'https://linguaklar.emichfer.org/certificat/LK-B1-7KQ4-M2XA', version: 4, mask: 3, rows: 'feaeb93f8 82bce5a08 ba3118ae8 ba92f8ae8 ba1219ae8 82581a208 feaaaabf8 00fa6b800 b75af5a58 4028f9368 864a639d8 7cff39948 8eb00edc0 84a4c5910 92d1dea40 3c0e97660 ff4d3e6a0 a01bcbed8 7a25009b0 88f770c90 5b00c7068 89bd4ba28 0a90c3578 481c8ac58 aa5bc2fc8 008fd98c0 feb053a90 82fdb78f8 ba2065fb8 ba9e23148 ba8f4c320 827a42b88 feebed0a0' },
  { text: 'https://linguaklar.emichfer.org/certificat/LK-A2-9RTW-4HNC', version: 4, mask: 4, rows: 'fea9a53f8 8200d4208 ba446dae8 baea1b2e8 babe702e8 82e2b8a08 feaaaabf8 0099ed800 8bf05f7c8 b9efe5470 baa9eda50 e1ca6cc18 7b5772ad8 55a094560 d70483f10 90ae74e80 3a515fad0 00b121470 321be7150 b456dcf18 b32405ac0 ccc277d30 32e34d6f0 1d58c7908 db8ccefd0 00d7e88b0 fea142ac0 824156898 baf014fc8 ba36a9be0 ba27afbc0 82184c800 fed147a08' },
  { text: 'https://linguaklar.emichfer.org/certificat/LK-B2-3FPD-6YJH', version: 4, mask: 3, rows: 'feaeb93f8 82bce5a08 ba5118ae8 bab2f0ae8 ba3a01ae8 824812208 feaaaabf8 00f26b800 b75af5a58 c068f9368 c22a639d8 b09f39948 4e306edc0 d4ace5910 92d1d6a40 1d969f660 ff5d2e6a0 a81b8bed8 f621409b0 c8f550c90 df0ca7068 fc8f4ba28 3b8843578 789c82c58 8b5ac2fc8 008f998c0 fe9617a90 82bd958f8 ba6665fb8 baa603148 ba9f4c320 826342b88 feebed0a0' },
  { text: 'https://linguaklar.emichfer.org/certificat/LK-B1-4MZP-8TRC', version: 4, mask: 2, rows: 'fe6eb93f8 8207a8208 badcae2e8 ba9af8ae8 bac96c2e8 82bda4a08 feaaaabf8 00a116000 be37533e0 c828f9368 b6f10e2b0 a1928f4f8 92986edc0 217f88278 6abc687f0 0d968f660 4b9653dc8 f9727d368 ba61209b0 f44a3d7f8 16e911dd8 ad354ba28 aedba6e10 91e82c1e8 8b4bc2fc8 00d0b48a8 fe1b85aa0 8299b78f8 ba9908fd0 bacb95cf8 ba974c320 82202f0e0 fe975bd10' },
  // Autres adresses de même longueur, puis les plus longues que les versions 5 et 6 contiennent (84 et 106 octets).
  { text: 'https://linguaklar.emichfer.org/certificat/LC-B1-7KQ4-M2XA', version: 4, mask: 1, rows: 'fed8663f8 826eaca08 baea752e8 ba33dc2e8 ba7faf2e8 82e488208 feaaaabf8 006822800 a31198128 d021dda48 5b07d5468 75bbabdd8 f36ed5b18 b1968cb58 178ab3128 bcd7b3f40 063088b10 617b59a48 5bf5dbf68 e84739ed8 7fb9aab00 784e6f308 e37d758c8 3120188c8 e6fd19f90 00d990888 fe8d3eaf8 8252938d8 ba67d3f88 ba1ab15d8 baa1975f8 82780b9c0 fea080bc8' },
  { text: 'https://linguaklar.emichfer.org/certificat/LC-A1-2345-6789', version: 4, mask: 4, rows: 'fee9a13f8 826094208 ba446dae8 bae21b2e8 baa6682e8 82e2b8a08 feaaaabf8 0099ed800 8bf05f7c8 b1efe5470 36a9eda50 e5ea6cc18 e7ff72ad8 30008c560 d70c8bf10 902674e80 1a415fad0 88b121470 361fa7150 fc50dcf18 776865ac0 dd624fd30 03eb456f0 2cd9d7908 da8ddefd0 0093a88b0 fee126ac0 824774898 bab0f4fc8 ba3709be0 ba37afbc0 8211cc800 fec147a08' },
  { text: 'https://linguaklar.emichfer.org/certificat/LC-B2-XXXX-XXXX?source=pdf&lang=fr-FR&x=1', version: 5, mask: 2, rows: 'fe0d9d63f8 827d02b208 bad79c92e8 badbc2e2e8 ba951d4ae8 82adeefa08 feaaaaabf8 00bfb4a000 be40636be0 a59f3d3f50 b263ee1438 35532e32c8 fe07d3e6f8 3d8cdf2908 57f38a59d8 8d611db388 a2c7987f30 f5b2359f30 1ee7885018 6d25bc1688 d3ce40c6c0 6db8b54848 1e2dca79d8 34d43cbb90 0a3183fb30 995e597940 baef227578 b95f1d91c8 ba0e52efb8 00e0b908c0 fe7fe62aa8 829f3428c8 bacae3ffb8 baf2b92ed8 bac94aa078 8274a7a4c8 fe934ae6f8' },
  { text: 'https://linguaklar.emichfer.org/certificat/LC-B2-XXXX-XXXX?source=qr&lang=fr-FR&note=verification-publique', version: 6, mask: 4, rows: 'fee1315c3f8 8215b0cb208 ba116e9eae8 baa1b87aae8 ba9cd7fe2e8 82f9be69a08 feaaaaaabf8 00e8462d000 8b83ce85fc8 e9d265fa6c8 ce5ccd16908 38555435bd0 4b0e120cc18 90d8015a690 dba7a9d06a8 a0d4c59d048 824d8dad158 61bb0b3a7c8 9b14e592918 6c3e7535950 67ad5694520 e530b03e288 56a4ad54868 8cd44dbe850 12a6cf1dd88 5125e17efa8 57a9cbb4b08 b0584707dd0 1f9d0ca4410 8d8f07fa388 36148570df8 2473cc8ed58 d2a8e78df88 00f521378d8 feffe375a88 8201ffb78c8 ba90bf85fb0 ba08ec3e128 ba3885ba408 82713484f58 feb71f84fd0' },
];

test('symboles entiers identiques à ceux de ZXing, versions 1 à 6, masque choisi compris', () => {
  for (const reference of ZXING) {
    const code = encodeQr(reference.text);
    expect(code.version, reference.text).toBe(reference.version);
    expect(code.mask, reference.text).toBe(reference.mask);
    expect(hexRows(code.modules), reference.text).toBe(reference.rows);
  }
});
