/**
 * Petit générateur PDF (PDF 1.7), sans dépendance : une page qui porte une image pleine page, un texte invisible posé
 * aux mêmes endroits (le PDF se cherche, se copie et se lit à voix haute) et des liens cliquables. Sert au certificat
 * LinguaKlar : image du document à 300 ppp, compressée sans perte (FlateDecode avec prédicteur PNG) ou en JPEG
 * (DCTDecode) si le navigateur ne sait pas compresser.
 *
 * Module pur (ni DOM ni Vite).
 */

export interface PdfImage {
  width: number;
  height: number;
  /** Octets du flux : pixels RVB filtrés et compressés (FlateDecode) ou fichier JPEG entier (DCTDecode). */
  data: Uint8Array;
  filter: 'FlateDecode' | 'DCTDecode';
  /** FlateDecode : chaque ligne commence par l'octet de filtre PNG (prédicteur 15). */
  pngPredictor?: boolean;
}

/** Texte invisible (mode de rendu 3), en points depuis le bas à gauche de la page. */
export interface PdfText { x: number; y: number; size: number; text: string }
/** Zone cliquable [x1, y1, x2, y2] en points, ouvrant une adresse. */
export interface PdfLink { rect: [number, number, number, number]; uri: string }

export interface PdfPage {
  width: number;
  height: number;
  image: PdfImage;
  texts?: PdfText[];
  links?: PdfLink[];
  info?: { title?: string; author?: string; subject?: string; keywords?: string; creator?: string };
  /** Langue du document (« fr-FR »). */
  lang?: string;
  /** Date de création (par défaut : maintenant). */
  created?: Date;
}

const encoder = new TextEncoder();
const ascii = (value: string) => encoder.encode(value);

/** Caractères de WinAnsiEncoding hors Latin-1 (guillemets et apostrophes typographiques, points de suspension…). */
const WIN_ANSI_EXTRA: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c,
  'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f, ' ': 0x20, ' ': 0x20,
};

/** Chaîne littérale PDF en WinAnsiEncoding (police standard Helvetica) ; un caractère absent devient « ? ». */
export function winAnsiLiteral(text: string): string {
  let out = '(';
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const byte = WIN_ANSI_EXTRA[char] ?? (code < 0x100 && (code >= 0xa0 || (code >= 0x20 && code < 0x7f)) ? code : 0x3f);
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) out += `\\${String.fromCharCode(byte)}`;
    else if (byte < 0x20 || byte > 0x7e) out += `\\${byte.toString(8).padStart(3, '0')}`;
    else out += String.fromCharCode(byte);
  }
  return `${out})`;
}

/** Chaîne de texte PDF en UTF-16BE avec marque d'ordre (métadonnées : titre, auteur…). */
export function utf16Hex(text: string): string {
  let hex = '<FEFF';
  for (let index = 0; index < text.length; index += 1) hex += text.charCodeAt(index).toString(16).padStart(4, '0').toUpperCase();
  return `${hex}>`;
}

const number = (value: number) => (Math.round(value * 100) / 100).toString();

function pdfDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

/** Document PDF d'une page ; renvoie ses octets. */
export function buildPdf(page: PdfPage): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (bytes: Uint8Array) => {
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = length;
    push(ascii(`${id} 0 obj\n${body}\n`));
    if (stream) {
      push(ascii('stream\n'));
      push(stream);
      push(ascii('\nendstream\n'));
    }
    push(ascii('endobj\n'));
  };

  // En-tête, avec une ligne de commentaire binaire pour que les outils le traitent comme un fichier binaire.
  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const { width, height, image } = page;
  const texts = page.texts ?? [];
  const links = page.links ?? [];
  const firstLink = 7;
  const linkIds = links.map((_, index) => firstLink + index);
  const infoId = firstLink + links.length;

  object(1, `<< /Type /Catalog /Pages 2 0 R /Lang ${utf16Hex(page.lang ?? 'fr-FR')} /ViewerPreferences << /DisplayDocTitle true >> >>`);
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${number(width)} ${number(height)}] `
    + '/Resources << /XObject << /Im1 4 0 R >> /Font << /F1 6 0 R >> >> /Contents 5 0 R'
    + `${linkIds.length ? ` /Annots [${linkIds.map((id) => `${id} 0 R`).join(' ')}]` : ''} >>`);
  const parms = image.filter === 'FlateDecode' && image.pngPredictor
    ? ` /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${image.width} >>` : '';
  object(4, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB `
    + `/BitsPerComponent 8 /Filter /${image.filter}${parms} /Length ${image.data.length} >>`, image.data);
  let content = `q ${number(width)} 0 0 ${number(height)} 0 0 cm /Im1 Do Q\n`;
  if (texts.length) {
    content += 'BT 3 Tr\n';
    for (const text of texts) content += `/F1 ${number(text.size)} Tf 1 0 0 1 ${number(text.x)} ${number(text.y)} Tm ${winAnsiLiteral(text.text)} Tj\n`;
    content += 'ET\n';
  }
  const contentBytes = ascii(content);
  object(5, `<< /Length ${contentBytes.length} >>`, contentBytes);
  object(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  links.forEach((link, index) => {
    object(linkIds[index], `<< /Type /Annot /Subtype /Link /Rect [${link.rect.map(number).join(' ')}] /Border [0 0 0] `
      + `/A << /Type /Action /S /URI /URI ${winAnsiLiteral(link.uri)} >> >>`);
  });
  const info = page.info ?? {};
  const entries = Object.entries({ Title: info.title, Author: info.author, Subject: info.subject, Keywords: info.keywords, Creator: info.creator, Producer: info.creator })
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '')
    .map(([key, value]) => `/${key} ${utf16Hex(value)}`);
  object(infoId, `<< ${entries.join(' ')} /CreationDate (${pdfDate(page.created ?? new Date())}) >>`);

  const xref = length;
  const size = infoId + 1;
  let table = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let id = 1; id < size; id += 1) table += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(ascii(`${table}trailer\n<< /Size ${size} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`));

  const result = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    result.set(chunk, position);
    position += chunk.length;
  }
  return result;
}

/**
 * Pixels RVBA d'un canevas en lignes RVB filtrées pour le prédicteur PNG 15 : pour chaque ligne, le filtre « Sub » ou
 * « Up » qui donne les plus petits écarts (heuristique de la spécification PNG), précédé de son numéro.
 */
export function pngPredicted(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array<ArrayBuffer> {
  const stride = width * 3;
  const out = new Uint8Array(height * (stride + 1));
  const previous = new Uint8Array(stride);
  const current = new Uint8Array(stride);
  const sub = new Uint8Array(stride);
  const up = new Uint8Array(stride);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0, source = row * width * 4; column < width; column += 1, source += 4) {
      current[column * 3] = rgba[source];
      current[column * 3 + 1] = rgba[source + 1];
      current[column * 3 + 2] = rgba[source + 2];
    }
    let subCost = 0;
    let upCost = 0;
    for (let index = 0; index < stride; index += 1) {
      const s = (current[index] - (index >= 3 ? current[index - 3] : 0)) & 0xff;
      const u = (current[index] - previous[index]) & 0xff;
      sub[index] = s;
      up[index] = u;
      subCost += s < 128 ? s : 256 - s;
      upCost += u < 128 ? u : 256 - u;
    }
    const target = row * (stride + 1);
    const useUp = row > 0 && upCost <= subCost;
    out[target] = useUp ? 2 : 1;
    out.set(useUp ? up : sub, target + 1);
    previous.set(current);
  }
  return out;
}
