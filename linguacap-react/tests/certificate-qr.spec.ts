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
  // Adresse de vérification d'un certificat : 58 octets, version 4 (33 × 33).
  expect(versionFor('https://linguakarl.emichfer.org/certificat/LK-B1-7KQ4-M2XA'.length)).toBe(4);
  expect(() => versionFor(107)).toThrow(RangeError);
  // Mots de données : mode 0100, longueur, octets, terminateur, remplissage 0xEC 0x11.
  expect([...dataCodewordsOf(new TextEncoder().encode('hi'), 1)].slice(0, 5)).toEqual([0x40, 0x26, 0x86, 0x90, 0xec]);
  // Version 4 : deux blocs de 32 mots de données et 18 codes correcteurs, entrelacés.
  expect(interleavedCodewords(new Uint8Array(64), 4)).toHaveLength(100);
});

test('motifs fixes : repères de position, séparateurs, synchronisation, alignement et module sombre', () => {
  const code = encodeQr('https://linguakarl.emichfer.org/certificat/LK-B1-7KQ4-M2XA');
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
  { text: 'https://linguakarl.emichfer.org/certificat', version: 3, mask: 0, rows: 'fe6f33f8 82c51a08 ba100ae8 ba23a2e8 bac372e8 823b5a08 feaaabf8 002c5800 aa145890 91f8ca48 a6324738 1107d810 c294ce58 61e4ce48 83ee0a58 61e668d0 7fccde58 589ce668 9f126998 78c6dbd0 abc5ff80 00d618b8 fe585ad8 8254c8d8 bae2cf80 ba0099b8 ba8ec9c8 82506d10 fe8e5f18' },
  // Adresses de vérification des quatre certificats du simulateur (mock-certificates.ts).
  { text: 'https://linguakarl.emichfer.org/certificat/LK-B1-7KQ4-M2XA', version: 4, mask: 4, rows: 'fef1a53f8 823894208 ba7c4dae8 baaa1b2e8 bace682e8 82b2b0a08 feaaaabf8 00b9e5800 8bb85f7c8 3457e5470 be29eda50 293a6cc18 ff7712ad8 c9fcb4560 cba48bf10 f01474e80 ae954fad0 2d9b61470 e60de3150 8194fef18 d2aa6dac0 f83a53d30 36754f6f0 196bdd908 c35cdefd0 009baa8b0 fefd06ac0 82454c898 baac04fc8 ba7489be0 ba33abbc0 825bce800 fec54fa08' },
  { text: 'https://linguakarl.emichfer.org/certificat/LK-A2-9RTW-4HNC', version: 4, mask: 2, rows: 'fe76b93f8 825fc8208 bae48e2e8 bad2f8ae8 bab96c2e8 82e5a4a08 feaaaabf8 00810e000 be7f433e0 cd90f9368 36110e2b0 6d628f4f8 0a906edc0 ac2388278 571c607f0 5cb497660 df5243dc8 545c3d368 ae33049b0 09ee3f7f8 e3e319dd8 bd456fa28 baddace10 9542261e8 b28bd2fc8 0098f68a8 fe01a1aa0 82f9ad8f8 baa718fd0 bab1b5cf8 ba9b48320 8262ad0e0 fe9253d10' },
  { text: 'https://linguakarl.emichfer.org/certificat/LK-B2-3FPD-6YJH', version: 4, mask: 1, rows: 'fe80623f8 8236aca08 ba92752e8 ba7bd42e8 ba17b72e8 82ac80208 feaaaabf8 004022800 a34998128 5599dda48 1bc7d5468 f92babdd8 2386b5b18 787aacb58 2a2abb128 cdfdbbf40 b2f498b10 c41519a48 8b879bf68 dde719ed8 4ad7cab00 6c866b308 e6e3f78c8 359a128c8 fe2c19f90 0095d2888 fed57aaf8 8274a98d8 ba1bc3f88 ba42915d8 baad935f8 8233099c0 feb488bc8' },
  { text: 'https://linguakarl.emichfer.org/certificat/LK-B1-4MZP-8TRC', version: 4, mask: 2, rows: 'fe76b93f8 821fa8208 bac4ae2e8 ba9af8ae8 ba896c2e8 82fda4a08 feaaaabf8 008116000 be7f533e0 cd90f9368 b6710e2b0 a1028f4f8 92986edc0 a93b88278 669c687f0 4db48f660 df5253dc8 dc587d368 aa71209b0 c5ca3d7f8 37e911dd8 ad754fa28 aadda4e10 95ca2e1e8 938bc2fc8 00d8b68a8 fe0385aa0 8299af8f8 ba8918fd0 ba8b95cf8 ba9348320 82622d0e0 fe9353d10' },
  // Autres adresses de même longueur, puis les plus longues que les versions 5 et 6 contiennent (84 et 106 octets).
  { text: 'https://linguakarl.emichfer.org/certificat/LC-B1-7KQ4-M2XA', version: 4, mask: 1, rows: 'fec0663f8 8276aca08 baf2752e8 ba33dc2e8 ba3faf2e8 82a488208 feaaaabf8 004822800 a35998128 d599dda48 5b87d5468 752babdd8 f36ed5b18 39d28cb58 1baab3128 fcf5b3f40 92f488b10 445159a48 4be5dbf68 d9c739ed8 5eb9aab00 780e6b308 e77b778c8 35021a8c8 fe3d19f90 00d192888 fe953eaf8 82528b8d8 ba77c3f88 ba5ab15d8 baa5935f8 823a099c0 fea488bc8' },
  { text: 'https://linguakarl.emichfer.org/certificat/LC-A1-2345-6789', version: 4, mask: 2, rows: 'fe36bd3f8 823f88208 bae48e2e8 badaf8ae8 baa1742e8 82e5a4a08 feaaaabf8 00810e000 be7f433e0 c590f9368 ba110e2b0 69428f4f8 96386edc0 c98390278 5714687f0 5c3c97660 ff4243dc8 dc5c3d368 aa37449b0 41e83f7f8 27af79dd8 ace557a28 8bd5a4e10 a4c3361e8 b38ac2fc8 00dcb68a8 fe41c5aa0 82ff8f8f8 bae7f8fd0 bab015cf8 ba8b48320 826b2d0e0 fe8253d10' },
  { text: 'https://linguakarl.emichfer.org/certificat/LC-B2-XXXX-XXXX?source=pdf&lang=fr-FR&x=1', version: 5, mask: 2, rows: 'fe499d23f8 8239029208 baf59cb2e8 ba99c2e2e8 baac1d6ae8 82aceefa08 feaaaaabf8 00be34a000 be41636be0 2ddb3d3f50 f645ee5438 bd372e12c8 3e61d3e6f8 483cdf0908 67738a59d8 acf11db388 83d7987f30 7db235df30 9ec5883018 6903bc1688 dbe440c6c0 693ab54848 1fbdca79d8 25c43cbb90 0b2183fb30 915e597940 b2ef227578 bd391d91c8 ae2252efb8 00e0b908c0 fe67e62aa8 82873428c8 bacae3ffb8 baf6b92ed8 baeb4aa078 8210a7a4c8 fef94ae6f8' },
  { text: 'https://linguakarl.emichfer.org/certificat/LC-B2-XXXX-XXXX?source=qr&lang=fr-FR&note=verification-publique', version: 6, mask: 4, rows: 'fee1315c3f8 8215b0cb208 ba116e9eae8 baa1b87aae8 bad8d7fe2e8 82dfbe69a08 feaaaaaabf8 008c462d000 8b87ce85fc8 e9f2e5fa6c8 ce454d16908 385dd5b5bd0 4b1f130cc18 98d8015a690 97a7a9d06a8 e4d4c59d048 524d8dad158 14bb0b3a7c8 ab94e592918 4d3e7535950 66ad5694520 e570b03e288 56e2ad54868 8cf04dbe850 12c84f9dd88 510e617efa8 57b04b34b08 b048c607dd0 1f9d0ca4410 858f07fa388 36148570df8 2473cc8ed58 caa8e78df88 00f521378d8 feffe375a88 8201ffb78c8 ba90bf85fb0 ba08ec7e128 ba5ec59a408 823714a4f58 fe9d3f04fd0' },
];

test('symboles entiers identiques à ceux de ZXing, versions 1 à 6, masque choisi compris', () => {
  for (const reference of ZXING) {
    const code = encodeQr(reference.text);
    expect(code.version, reference.text).toBe(reference.version);
    expect(code.mask, reference.text).toBe(reference.mask);
    expect(hexRows(code.modules), reference.text).toBe(reference.rows);
  }
});
