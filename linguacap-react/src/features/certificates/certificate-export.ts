/**
 * Exports du certificat LinguaKarl, sans dépendance :
 * - PNG : le SVG du certificat, polices et logo intégrés en data URI (une image SVG ne charge aucune ressource
 *   externe : sans cela, le texte tomberait sur les polices du système), rendu dans un canevas A4 à 300 ppp
 *   (3508 × 2480 px), avec la résolution inscrite dans le fichier (bloc pHYs) pour s'imprimer au format A4 ;
 * - PDF : une page A4 paysage qui porte cette image sans perte (FlateDecode, prédicteur PNG, via CompressionStream ;
 *   JPEG sinon), le texte du certificat en calque invisible (recherche, copie, lecture vocale) et des liens cliquables
 *   vers l'adresse de vérification (QR code et adresse) ;
 * - impression : une feuille A4 paysage sans marge, le certificat seul, quel que soit l'écran qui l'imprime ;
 * - « Enregistrer dans mes photos » : partage du PNG (`navigator.share({ files })`, qui propose « Enregistrer l'image »
 *   sur téléphone), sinon téléchargement ; partage du lien de vérification, sinon copie.
 */
import serifLatinUrl from '@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2?url';
import serifLatinExtUrl from '@fontsource-variable/source-serif-4/files/source-serif-4-latin-ext-opsz-normal.woff2?url';
import serifItalicUrl from '@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-italic.woff2?url';
import sansLatinUrl from '@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2?url';
import sansLatinExtUrl from '@fontsource-variable/instrument-sans/files/instrument-sans-latin-ext-wght-normal.woff2?url';
import { certificateUrl, CERTIFICATE_SITE, type PublicCertificate } from '../../integration/certificates';
import {
  A4_LANDSCAPE_PT, ART_HEIGHT, ART_WIDTH, certificateSummary, certificateSvg, frenchDate, INK, LAYOUT, levelDescriptors, skillLabels,
} from './certificate-art';
import { buildPdf, pngPredicted, type PdfImage, type PdfLink, type PdfText } from './pdf';

/** A4 à 300 ppp. */
export const EXPORT_WIDTH = 3508;
export const EXPORT_HEIGHT = 2480;
const DPI = 300;
const LOGO_URL = '/linguakarl-logo.png';

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF';

async function dataUri(url: string, type: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Ressource du certificat introuvable (${response.status}).`);
  const blob = new Blob([await response.arrayBuffer()], { type });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Lecture impossible.'));
    reader.readAsDataURL(blob);
  });
}

let assets: Promise<{ fontFaces: string; logo: string }> | null = null;

/** Polices (Source Serif 4 et Instrument Sans, latin et latin étendu) et logo en data URI, chargés une fois. */
function exportAssets() {
  assets ??= (async () => {
    const [serif, serifExt, italic, sans, sansExt, logo] = await Promise.all([
      dataUri(serifLatinUrl, 'font/woff2'), dataUri(serifLatinExtUrl, 'font/woff2'), dataUri(serifItalicUrl, 'font/woff2'),
      dataUri(sansLatinUrl, 'font/woff2'), dataUri(sansLatinExtUrl, 'font/woff2'), dataUri(LOGO_URL, 'image/png'),
    ]);
    const face = (family: string, style: string, weight: string, src: string, range: string) =>
      `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};src:url(${src}) format('woff2');unicode-range:${range}}`;
    const fontFaces = [
      face('Source Serif 4 Variable', 'normal', '200 900', serif, LATIN),
      face('Source Serif 4 Variable', 'normal', '200 900', serifExt, LATIN_EXT),
      face('Source Serif 4 Variable', 'italic', '200 900', italic, LATIN),
      face('Instrument Sans Variable', 'normal', '400 700', sans, LATIN),
      face('Instrument Sans Variable', 'normal', '400 700', sansExt, LATIN_EXT),
    ].join('');
    return { fontFaces, logo };
  })();
  assets.catch(() => { assets = null; });
  return assets;
}

const nextFrame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });

/** Le certificat rendu dans un canevas (A4 à 300 ppp par défaut). */
export async function renderCertificateCanvas(certificate: PublicCertificate, width = EXPORT_WIDTH): Promise<HTMLCanvasElement> {
  const { fontFaces, logo } = await exportAssets();
  const height = Math.round((width * ART_HEIGHT) / ART_WIDTH);
  const svg = certificateSvg(certificate, { idPrefix: 'export', fontFaces, logoHref: logo, width, height });
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // Les polices intégrées sont décodées avec l'image ; une image de plus laisse le temps à un navigateur lent.
    await nextFrame();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Le navigateur ne permet pas de dessiner le certificat.');
    context.fillStyle = INK.paper;
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const canvasBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Image du certificat impossible à produire.'))), type, quality);
});

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Résolution inscrite dans un PNG (bloc pHYs, en pixels par mètre), juste après l'en-tête IHDR. */
export function withPngResolution(png: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  const perMeter = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4);
  view.setUint32(8, perMeter);
  view.setUint32(12, perMeter);
  chunk[16] = 1;
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  const ihdrEnd = 8 + 25;
  const result = new Uint8Array(png.length + chunk.length);
  result.set(png.subarray(0, ihdrEnd), 0);
  result.set(chunk, ihdrEnd);
  result.set(png.subarray(ihdrEnd), ihdrEnd + chunk.length);
  return result;
}

const pngCache = new Map<string, Promise<Blob>>();
const cacheKey = (certificate: PublicCertificate) => `${certificate.code}:${certificate.status}:${certificate.holderName}`;

/** Le certificat en PNG A4 à 300 ppp (gardé en mémoire : le partage sur téléphone doit partir sans attente). */
export function certificatePng(certificate: PublicCertificate): Promise<Blob> {
  const key = cacheKey(certificate);
  let pending = pngCache.get(key);
  if (!pending) {
    pending = (async () => {
      const blob = await canvasBlob(await renderCertificateCanvas(certificate), 'image/png');
      return new Blob([withPngResolution(new Uint8Array(await blob.arrayBuffer()), DPI)], { type: 'image/png' });
    })();
    pngCache.set(key, pending);
    pending.catch(() => pngCache.delete(key));
  }
  return pending;
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function pdfImage(canvas: HTMLCanvasElement): Promise<PdfImage> {
  const { width, height } = canvas;
  if (typeof CompressionStream === 'function') {
    const context = canvas.getContext('2d')!;
    const pixels = context.getImageData(0, 0, width, height).data;
    return { width, height, filter: 'FlateDecode', pngPredictor: true, data: await deflate(pngPredicted(pixels, width, height)) };
  }
  const jpeg = await canvasBlob(canvas, 'image/jpeg', 0.92);
  return { width, height, filter: 'DCTDecode', data: new Uint8Array(await jpeg.arrayBuffer()) };
}

/** Texte du certificat posé aux mêmes endroits que le dessin, en points PDF (Helvetica : chasse moyenne 0,5 em). */
function pdfTexts(certificate: PublicCertificate): PdfText[] {
  const scale = A4_LANDSCAPE_PT.width / ART_WIDTH;
  const texts: PdfText[] = [];
  const at = (x: number, y: number, size: number, text: string, align: 'start' | 'middle' | 'end' = 'middle') => {
    const width = text.length * size * scale * 0.5;
    const left = x * scale - (align === 'middle' ? width / 2 : align === 'end' ? width : 0);
    texts.push({ x: left, y: A4_LANDSCAPE_PT.height - y * scale, size: size * scale, text });
  };
  const cx = ART_WIDTH / 2;
  at(cx, LAYOUT.title, 60, 'Certificat de langue allemande');
  at(cx, LAYOUT.german, 23, `Zertifikat Deutsch · Niveau ${certificate.levelCode}`);
  at(cx, LAYOUT.attests, 24, 'LinguaKarl atteste que');
  at(cx, LAYOUT.name, 50, certificate.holderName);
  at(cx, LAYOUT.sentence, 23, `a réussi l’examen de niveau ${certificate.levelCode} du Cadre européen commun de référence pour les langues`);
  levelDescriptors[certificate.levelCode].forEach((line, index) => at(cx, LAYOUT.descriptor[index], 18.5, line));
  const pitch = 222;
  const first = cx - ((certificate.skills.length - 1) * pitch) / 2;
  certificate.skills.forEach(({ skill, score }, index) => {
    at(first + index * pitch, LAYOUT.skillsTop + 104, 13, `${skillLabels[skill].fr} : ${score} / 100`);
  });
  at(LAYOUT.left, LAYOUT.date, 22, `Délivré le ${frenchDate(certificate.issuedAt)}`, 'start');
  at(LAYOUT.left, LAYOUT.exam, 19, certificate.examTitle, 'start');
  at(LAYOUT.left, LAYOUT.note, 11.5, 'Expression écrite et orale corrigées par un correcteur indépendant.', 'start');
  at(LAYOUT.textRight, LAYOUT.code, 20, `Code du certificat : ${certificate.code}`, 'end');
  at(LAYOUT.textRight, LAYOUT.url, 12.5, `Vérifiable sur ${CERTIFICATE_SITE}/certificat/${certificate.code}`, 'end');
  if (certificate.status === 'revoked') {
    at(cx, ART_HEIGHT / 2, 26, `Certificat retiré${certificate.revokedAt ? ` le ${frenchDate(certificate.revokedAt)}` : ''} : il n’atteste plus ce niveau`);
  }
  return texts;
}

/** Zones cliquables : le QR code et l'adresse de vérification. */
function pdfLinks(certificate: PublicCertificate): PdfLink[] {
  const scale = A4_LANDSCAPE_PT.width / ART_WIDTH;
  const flip = (y: number) => A4_LANDSCAPE_PT.height - y * scale;
  const uri = certificateUrl(certificate.code);
  const { qr } = LAYOUT;
  return [
    { rect: [qr.x * scale, flip(qr.y + qr.size), (qr.x + qr.size) * scale, flip(qr.y)], uri },
    { rect: [(LAYOUT.textRight - 330) * scale, flip(LAYOUT.url + 6), LAYOUT.textRight * scale, flip(LAYOUT.url - 14)], uri },
  ];
}

/** Le certificat en PDF A4 paysage d'une page. */
export async function certificatePdf(certificate: PublicCertificate): Promise<Blob> {
  const canvas = await renderCertificateCanvas(certificate);
  const bytes = buildPdf({
    width: A4_LANDSCAPE_PT.width,
    height: A4_LANDSCAPE_PT.height,
    image: await pdfImage(canvas),
    texts: pdfTexts(certificate),
    links: pdfLinks(certificate),
    lang: 'fr-FR',
    info: {
      title: `Certificat de langue allemande ${certificate.levelCode} · ${certificate.holderName}`,
      author: 'LinguaKarl',
      subject: certificateSummary(certificate),
      keywords: `${certificate.code}, ${certificateUrl(certificate.code)}`,
      creator: 'LinguaKarl',
    },
  });
  return new Blob([bytes], { type: 'application/pdf' });
}

/** Nom des fichiers téléchargés : `certificat-linguakarl-LK-B1-7KQ4-M2XA.pdf`. */
export const certificateFileName = (certificate: PublicCertificate, extension: 'pdf' | 'png') =>
  `certificat-linguakarl-${certificate.code}.${extension}`;

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function downloadCertificatePdf(certificate: PublicCertificate) {
  downloadBlob(await certificatePdf(certificate), certificateFileName(certificate, 'pdf'));
}

export async function downloadCertificatePng(certificate: PublicCertificate) {
  downloadBlob(await certificatePng(certificate), certificateFileName(certificate, 'png'));
}

/** Appareil tactile (téléphone, tablette) : où « Enregistrer dans mes photos » a un sens. */
export const isTouchDevice = () => typeof window !== 'undefined' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;

/**
 * « Enregistrer dans mes photos » : le PNG est partagé (le téléphone propose « Enregistrer l'image »), sinon
 * téléchargé. Renvoie ce qui s'est passé, pour le message affiché.
 */
export async function saveCertificateImage(certificate: PublicCertificate): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await certificatePng(certificate);
  const file = new File([blob], certificateFileName(certificate, 'png'), { type: 'image/png' });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `Certificat ${certificate.levelCode} · LinguaKarl` });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(blob, file.name);
  return 'downloaded';
}

/** Partage du lien de vérification (feuille de partage du système), sinon copie dans le presse-papiers. */
export async function shareCertificateLink(certificate: PublicCertificate): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  const url = certificateUrl(certificate.code);
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: `Certificat ${certificate.levelCode} · LinguaKarl`, text: `Certificat de langue allemande ${certificate.levelCode} de ${certificate.holderName}, vérifiable sur LinguaKarl :`, url });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

const PRINT_STYLE = `@page{size:A4 landscape;margin:0}
.lcc-print-sheet{display:none}
@media print{
html.lcc-printing,html.lcc-printing body{margin:0!important;padding:0!important;background:#fff!important;min-height:0!important;height:auto!important}
html.lcc-printing body>*:not(.lcc-print-sheet){display:none!important}
html.lcc-printing .lcc-print-sheet{display:block;width:297mm;height:209.5mm;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.lcc-print-sheet svg{display:block;width:297mm;height:209.5mm}
}`;

/**
 * Impression du certificat seul, depuis n'importe quel écran : une feuille ajoutée à la page le temps de l'impression,
 * tout le reste masqué, page A4 paysage sans marge.
 */
export async function printCertificate(certificate: PublicCertificate) {
  document.querySelectorAll('.lcc-print-sheet, style[data-lcc-print]').forEach((node) => node.remove());
  const style = document.createElement('style');
  style.dataset.lccPrint = '';
  style.textContent = PRINT_STYLE;
  const sheet = document.createElement('div');
  sheet.className = 'lcc-print-sheet';
  sheet.setAttribute('aria-hidden', 'true');
  sheet.innerHTML = certificateSvg(certificate, { idPrefix: 'print' });
  document.head.append(style);
  document.body.append(sheet);
  document.documentElement.classList.add('lcc-printing');
  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup);
    document.documentElement.classList.remove('lcc-printing');
    sheet.remove();
    style.remove();
  };
  window.addEventListener('afterprint', cleanup);
  await document.fonts.ready;
  window.print();
}
