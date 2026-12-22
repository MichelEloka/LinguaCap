/**
 * Le certificat LinguaKlar dessiné en SVG vectoriel, A4 paysage (1485 × 1050 unités : 5 unités par millimètre).
 *
 * Document en français (une ligne en allemand), identique à l'écran, à l'impression et dans les exports : couleurs fixes
 * de la marque (encre et vert sapin sur papier ivoire, indépendantes du thème clair ou sombre), lisible imprimé en noir et
 * blanc (aucune information portée par la seule couleur). Composition de diplôme : cadre à double filet et bande guillochée
 * (courbes sinusoïdales entrelacées calculées ici), rosaces aux angles, logo, titre, mention d'attestation, nom du
 * titulaire, niveau du CECRL et descripteur propre à LinguaKlar, résultats par compétence, date, sceau du niveau, code,
 * QR code et adresse de vérification. Certificat retiré : filigrane « RETIRÉ » en travers et date du retrait.
 *
 * Fonction pure qui rend une chaîne : la page l'insère telle quelle (polices de la page), l'export y ajoute les polices
 * et le logo en data URI (une image SVG ne charge aucune ressource externe). Textes du document, jamais traduits :
 * fichier écarté du relevé des textes de l'interface (scripts/i18n-extract.mjs).
 */
import { certificateUrl, type CertificateLevel, type CertificateSkill, type PublicCertificate } from '../../integration/certificates';
import { CERTIFICATE_SITE } from '../../integration/certificates';
import { encodeQr, qrPath } from './qr';

export const ART_WIDTH = 1485;
export const ART_HEIGHT = 1050;
/** A4 paysage en points PDF (1 pt = 1/72 po). */
export const A4_LANDSCAPE_PT = { width: 841.89, height: 595.28 } as const;

/** Couleurs du document : celles de la marque, fixes (pas les jetons du thème). */
export const INK = {
  paper: '#fdfcf8',
  ink: '#1d1c1a',
  ink2: '#3b3934',
  muted: '#625e55',
  green: '#1f5b47',
  greenDark: '#123a2d',
  wave: '#a9cdbd',
  pale: '#d5e4dc',
  rule: '#d8d2c4',
  danger: '#a8321f',
} as const;

export const SERIF = "'Source Serif 4 Variable', 'Source Serif 4', Georgia, 'Times New Roman', serif";
export const SANS = "'Instrument Sans Variable', 'Instrument Sans', 'Segoe UI', Arial, sans-serif";

export const skillLabels: Record<CertificateSkill, { fr: string; de: string }> = {
  lecture: { fr: 'Compréhension écrite', de: 'Lesen' },
  ecoute: { fr: 'Compréhension orale', de: 'Hören' },
  ecrit: { fr: 'Expression écrite', de: 'Schreiben' },
  oral: { fr: 'Expression orale', de: 'Sprechen' },
};

/** Descripteurs propres à LinguaKlar (rédaction originale), deux lignes chacun. */
export const levelDescriptors: Record<CertificateLevel, [string, string]> = {
  A1: ['Premiers pas solides en allemand : se présenter, parler de son quotidien avec des mots simples,',
    'comprendre une annonce, un message court ou un échange lent et bien articulé.'],
  A2: ['Allemand de tous les jours : échanger sur sa famille, son travail ou ses loisirs, faire des achats,',
    'réserver, s’orienter et raconter en quelques phrases ce qui s’est passé.'],
  B1: ['Allemand autonome : suivre une conversation courante, se tirer d’affaire en voyage comme au travail,',
    'raconter une expérience et défendre un avis simple, à l’oral comme à l’écrit.'],
  B2: ['Allemand assuré : saisir l’essentiel d’un débat, d’un reportage ou d’un article, échanger avec aisance',
    'et argumenter clairement, à l’écrit comme à l’oral, sur des sujets variés.'],
};

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/**
 * Date du document en français, au fuseau de Paris (« 12 décembre 2026 », « 1er mars 2027 ») : mois écrits ici, car
 * l'interface anglaise convertit les formats « fr-FR » (i18n/intl.ts) et le document reste en français.
 */
export function frenchDate(iso: string): string {
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(new Date(iso));
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  const day = part('day');
  return `${day === 1 ? '1er' : day} ${MONTHS[part('month') - 1]} ${part('year')}`;
}

/** Description courte (lecteurs d'écran, titre du document SVG, métadonnées des exports). */
export function certificateSummary(certificate: PublicCertificate): string {
  const state = certificate.status === 'revoked' ? ' (retiré)' : '';
  return `Certificat LinguaKlar de langue allemande${state} : ${certificate.holderName}, niveau ${certificate.levelCode} du CECRL, `
    + `délivré le ${frenchDate(certificate.issuedAt)}, code ${certificate.code}.`;
}

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[char]!);
const r1 = (value: number) => Math.round(value * 10) / 10;
/** Largeur approchée d'un texte (moyenne des chasses de la police), pour réduire un nom trop long. */
const approxWidth = (text: string, size: number, ratio = 0.5) => text.length * size * ratio;

// ---------------------------------------------------------------------------------------------------------------------
// Guillochis
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Sinusoïde en demi-périodes de Bézier cubiques (écart à la vraie courbe < 1,5 % de l'amplitude) le long d'un axe :
 * `map(u, v)` place le point d'abscisse u (le long du côté) et d'écart v (perpendiculaire).
 */
function sinePath(length: number, amplitude: number, wavelength: number, phase: number, map: (u: number, v: number) => [number, number]): string {
  const half = wavelength / 2;
  const handle = (4 / 3) * (half / Math.PI);
  const lift = (4 / 3) * amplitude;
  let u = -((phase / (2 * Math.PI)) % 1) * wavelength - wavelength;
  const point = (a: number, b: number) => map(a, b).map(r1).join(' ');
  let path = `M${point(u, 0)}C${point(u + handle, -lift)} ${point(u + half - handle, -lift)} ${point(u + half, 0)}`;
  let sign = 1;
  for (u += half; u < length + wavelength; u += half) {
    path += `S${point(u + half - handle, sign * lift)} ${point(u + half, 0)}`;
    sign = -sign;
  }
  return path;
}

/** Bande guillochée d'un côté : deux familles de courbes entrelacées, déphasées régulièrement. */
function bandSide(length: number, map: (u: number, v: number) => [number, number]): string {
  const periods = Math.round(length / 46);
  const wavelength = length / periods;
  const curves: string[] = [];
  for (let index = 0; index < 6; index += 1) curves.push(sinePath(length, 14.5, wavelength, (index * Math.PI) / 3, map));
  for (let index = 0; index < 3; index += 1) curves.push(sinePath(length, 7, wavelength / 2, (index * 2 * Math.PI) / 3 + Math.PI / 6, map));
  return curves.join('');
}

/** Rosace guillochée : cercles ondulés r(θ) = R + a·cos(nθ), tournés et superposés. */
function rosettePath(cx: number, cy: number, radius: number, wave: number, petals: number, copies: number): string {
  const samples = petals * 12;
  let path = '';
  for (let copy = 0; copy < copies; copy += 1) {
    const turn = (copy * 2 * Math.PI) / petals / copies;
    for (let step = 0; step <= samples; step += 1) {
      const angle = (step / samples) * 2 * Math.PI;
      const r = radius + wave * Math.cos(petals * angle);
      path += `${step ? 'L' : 'M'}${r1(cx + r * Math.cos(angle + turn))} ${r1(cy + r * Math.sin(angle + turn))}`;
    }
    path += 'Z';
  }
  return path;
}

/** Bord festonné du sceau. */
function scallopPath(cx: number, cy: number, radius: number, depth: number, bumps: number): string {
  const samples = bumps * 8;
  let path = '';
  for (let step = 0; step <= samples; step += 1) {
    const angle = (step / samples) * 2 * Math.PI;
    const r = radius - depth * (1 - Math.abs(Math.cos((bumps * angle) / 2)));
    path += `${step ? 'L' : 'M'}${r1(cx + r * Math.cos(angle))} ${r1(cy + r * Math.sin(angle))}`;
  }
  return `${path}Z`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------------------------------------------------

export interface ArtOptions {
  /** Préfixe des identifiants internes (plusieurs certificats sur une même page). */
  idPrefix?: string;
  /** Règles @font-face à intégrer (export : polices en data URI). */
  fontFaces?: string;
  /** Logo de la marque (adresse publique à l'écran, data URI à l'export). */
  logoHref?: string;
  /** Taille du document SVG (export : pixels de l'image) ; sinon il prend la largeur de son conteneur. */
  width?: number;
  height?: number;
  /** Dessin inséré dans un élément qui le décrit déjà (image de la page) : ni titre ni rôle propre, masqué aux lecteurs d'écran. */
  embedded?: boolean;
}

/** Positions utiles aux exports (lien cliquable du PDF, texte sélectionnable), en unités du dessin. */
export const LAYOUT = {
  title: 246, german: 290, attests: 372, name: 446, sentence: 516, descriptor: [560, 586] as const, skillsTop: 628,
  labels: [812, 876] as const, date: 842, exam: 902, note: 930, seal: { x: ART_WIDTH / 2, y: 858, r: 82 },
  qr: { x: 1213, y: 800, size: 126 }, code: 842, url: 902, textRight: 1195, left: 150,
} as const;

export function certificateSvg(certificate: PublicCertificate, options: ArtOptions = {}): string {
  const id = (name: string) => `${options.idPrefix ?? 'lcc'}-${name}`;
  const W = ART_WIDTH;
  const H = ART_HEIGHT;
  const cx = W / 2;
  const level = certificate.levelCode;
  const revoked = certificate.status === 'revoked';
  const out: string[] = [];
  const size = options.width ? ` width="${options.width}" height="${options.height ?? Math.round((options.width * H) / W)}"` : '';
  const hidden = options.embedded ? ' aria-hidden="true" focusable="false"' : '';
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"${size}${hidden} text-rendering="geometricPrecision" `
    + `font-family="${escapeXml(SERIF)}">`);
  if (!options.embedded) out.push(`<title>${escapeXml(certificateSummary(certificate))}</title>`);
  out.push('<defs>');
  if (options.fontFaces) out.push(`<style>${options.fontFaces}</style>`);
  out.push(`<clipPath id="${id('band')}"><path clip-rule="evenodd" d="M42 42H${W - 42}V${H - 42}H42Z M82 82V${H - 82}H${W - 82}V82Z"/></clipPath>`);
  out.push(`<path id="${id('arc-top')}" d="M${cx - 57} ${LAYOUT.seal.y}A57 57 0 0 1 ${cx + 57} ${LAYOUT.seal.y}"/>`);
  out.push(`<path id="${id('arc-bottom')}" d="M${cx - 65.5} ${LAYOUT.seal.y}A65.5 65.5 0 0 0 ${cx + 65.5} ${LAYOUT.seal.y}"/>`);
  out.push(`<g id="${id('corner')}"><circle r="31" fill="${INK.paper}" stroke="${INK.green}" stroke-width="1.1"/>`
    + `<circle r="26.5" fill="none" stroke="${INK.green}" stroke-width=".5"/>`
    + `<path d="${rosettePath(0, 0, 16, 6.5, 9, 4)}" fill="none" stroke="${INK.green}" stroke-width=".55"/>`
    + `<circle r="3.2" fill="${INK.green}"/></g>`);
  out.push('</defs>');

  // Papier et cadre : filet extérieur, bande guillochée, double filet intérieur, rosaces d'angle.
  out.push(`<rect width="${W}" height="${H}" fill="${INK.paper}"/>`);
  out.push(`<rect x="34" y="34" width="${W - 68}" height="${H - 68}" fill="none" stroke="${INK.green}" stroke-width="1.6"/>`);
  out.push(`<rect x="42" y="42" width="${W - 84}" height="${H - 84}" fill="none" stroke="${INK.green}" stroke-width=".6"/>`);
  const band = [
    bandSide(W - 124, (u, v) => [62 + u, 62 + v]),
    bandSide(W - 124, (u, v) => [62 + u, H - 62 - v]),
    bandSide(H - 124, (u, v) => [62 + v, 62 + u]),
    bandSide(H - 124, (u, v) => [W - 62 - v, 62 + u]),
  ].join('');
  out.push(`<g clip-path="url(#${id('band')})"><path d="${band}" fill="none" stroke="${INK.green}" stroke-width=".6" stroke-opacity=".9"/></g>`);
  out.push(`<rect x="82" y="82" width="${W - 164}" height="${H - 164}" fill="none" stroke="${INK.green}" stroke-width=".6"/>`);
  out.push(`<rect x="90" y="90" width="${W - 180}" height="${H - 180}" fill="none" stroke="${INK.green}" stroke-width="2"/>`);
  out.push(`<rect x="95.5" y="95.5" width="${W - 191}" height="${H - 191}" fill="none" stroke="${INK.green}" stroke-width=".5"/>`);
  // Rosace de fond, à peine visible derrière l'attestation (sécurité du papier, effacée à l'impression en noir et blanc).
  out.push(`<path d="${rosettePath(cx, 470, 236, 34, 22, 3)}${rosettePath(cx, 470, 150, 22, 16, 2)}" fill="none" stroke="${INK.green}" stroke-width=".7" stroke-opacity=".075"/>`);
  for (const [x, y] of [[62, 62], [W - 62, 62], [62, H - 62], [W - 62, H - 62]]) out.push(`<use href="#${id('corner')}" x="${x}" y="${y}"/>`);

  // En-tête : logo, titre, ligne allemande, ornement.
  const logoWidth = 196;
  const logoHeight = r1(logoWidth / (2012 / 503));
  out.push(`<image href="${escapeXml(options.logoHref ?? '/linguaklar-logo.png')}" x="${r1(cx - logoWidth / 2)}" y="122" width="${logoWidth}" height="${logoHeight}"/>`);
  out.push(`<text x="${cx}" y="${LAYOUT.title}" text-anchor="middle" font-size="60" font-weight="500" fill="${INK.ink}" letter-spacing="-.4">Certificat de langue allemande</text>`);
  out.push(`<text x="${cx}" y="${LAYOUT.german}" text-anchor="middle" font-size="23" font-style="italic" fill="${INK.green}" letter-spacing=".6">Zertifikat Deutsch · Niveau ${level}</text>`);
  const ornamentY = 324;
  out.push(`<g stroke="${INK.green}" fill="none"><path d="M${cx - 168} ${ornamentY}H${cx - 24}M${cx + 24} ${ornamentY}H${cx + 168}" stroke-width=".9"/>`
    + `<path d="M${cx - 168} ${ornamentY}h-6M${cx + 168} ${ornamentY}h6" stroke-width="2.4" stroke-linecap="round"/>`
    + `<path d="M${cx} ${ornamentY - 9}L${cx + 9} ${ornamentY}L${cx} ${ornamentY + 9}L${cx - 9} ${ornamentY}Z" stroke-width="1.1"/>`
    + `<circle cx="${cx}" cy="${ornamentY}" r="2.6" fill="${INK.green}" stroke="none"/>`
    + `<circle cx="${cx - 16}" cy="${ornamentY}" r="1.6" fill="${INK.green}" stroke="none"/><circle cx="${cx + 16}" cy="${ornamentY}" r="1.6" fill="${INK.green}" stroke="none"/></g>`);

  // Attestation : nom du titulaire, niveau, descripteur.
  out.push(`<text x="${cx}" y="${LAYOUT.attests}" text-anchor="middle" font-size="24" font-style="italic" fill="${INK.muted}">LinguaKlar atteste que</text>`);
  const name = certificate.holderName;
  const nameSize = Math.max(30, Math.min(58, 980 / Math.max(1, name.length * 0.5)));
  const nameWidth = Math.min(1000, approxWidth(name, nameSize, 0.5));
  out.push(`<text x="${cx}" y="${LAYOUT.name}" text-anchor="middle" font-size="${r1(nameSize)}" font-weight="500" fill="${INK.ink}" letter-spacing=".2">${escapeXml(name)}</text>`);
  const ruleHalf = Math.max(250, nameWidth / 2 + 70);
  out.push(`<path d="M${r1(cx - ruleHalf)} ${LAYOUT.name + 22}H${r1(cx + ruleHalf)}" stroke="${INK.green}" stroke-width=".9"/>`);
  out.push(`<text x="${cx}" y="${LAYOUT.sentence}" text-anchor="middle" font-size="23" fill="${INK.ink2}">a réussi l’examen de niveau `
    + `<tspan font-weight="600" fill="${INK.green}">${level}</tspan> du Cadre européen commun de référence pour les langues</text>`);
  levelDescriptors[level].forEach((line, index) => {
    out.push(`<text x="${cx}" y="${LAYOUT.descriptor[index]}" text-anchor="middle" font-size="18.5" font-style="italic" fill="${INK.muted}">${escapeXml(line)}</text>`);
  });

  // Résultats par compétence : quatre colonnes séparées par des filets, score et jauge fine.
  const columns = certificate.skills;
  const pitch = 222;
  const top = LAYOUT.skillsTop;
  const firstCenter = cx - ((columns.length - 1) * pitch) / 2;
  out.push(`<path d="M${r1(cx - 470)} ${top}H${r1(cx + 470)}" stroke="${INK.rule}" stroke-width=".8"/>`);
  columns.forEach(({ skill, score }, index) => {
    const x = r1(firstCenter + index * pitch);
    const labels = skillLabels[skill];
    if (index > 0) out.push(`<path d="M${r1(x - pitch / 2)} ${top + 22}V${top + 118}" stroke="${INK.rule}" stroke-width=".8"/>`);
    out.push(`<text x="${x}" y="${top + 38}" text-anchor="middle" font-family="${escapeXml(SANS)}" font-size="12.5" font-weight="600" letter-spacing="1.6" fill="${INK.ink2}">${escapeXml(labels.fr.toUpperCase())}</text>`);
    out.push(`<text x="${x}" y="${top + 58}" text-anchor="middle" font-size="14.5" font-style="italic" fill="${INK.muted}" lang="de">${labels.de}</text>`);
    out.push(`<text x="${x}" y="${top + 104}" text-anchor="middle" fill="${INK.ink}"><tspan font-size="40" font-weight="500">${score}</tspan>`
      + `<tspan font-family="${escapeXml(SANS)}" font-size="13.5" fill="${INK.muted}" dx="4">/ 100</tspan></text>`);
    const barStart = x - 64;
    out.push(`<path d="M${r1(barStart)} ${top + 122}h128" stroke="${INK.pale}" stroke-width="3" stroke-linecap="round"/>`);
    if (score > 0) out.push(`<path d="M${r1(barStart)} ${top + 122}h${r1(1.28 * score)}" stroke="${INK.green}" stroke-width="3" stroke-linecap="round"/>`);
  });
  out.push(`<path d="M${r1(cx - 470)} ${top + 146}H${r1(cx + 470)}" stroke="${INK.rule}" stroke-width=".8"/>`);

  // Pied : date et épreuve à gauche, sceau au centre, vérification à droite.
  const label = (x: number, y: number, text: string, anchor: 'start' | 'end') =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${escapeXml(SANS)}" font-size="11.5" font-weight="600" letter-spacing="2" fill="${INK.muted}">${text}</text>`;
  const left = LAYOUT.left;
  const [labelTop, labelBottom] = LAYOUT.labels;
  out.push(label(left, labelTop, 'DÉLIVRÉ LE', 'start'));
  out.push(`<text x="${left}" y="${LAYOUT.date}" font-size="25" fill="${INK.ink}">${escapeXml(frenchDate(certificate.issuedAt))}</text>`);
  out.push(label(left, labelBottom, 'ÉPREUVE', 'start'));
  out.push(`<text x="${left}" y="${LAYOUT.exam}" font-size="19" font-style="italic" fill="${INK.ink2}">${escapeXml(certificate.examTitle)}</text>`);
  out.push(`<text x="${left}" y="${LAYOUT.note}" font-family="${escapeXml(SANS)}" font-size="11.5" fill="${INK.muted}">Expression écrite et orale corrigées par un correcteur indépendant.</text>`);

  const seal = LAYOUT.seal;
  out.push(`<g>`
    + `<path d="${scallopPath(seal.x, seal.y, seal.r, 3.2, 60)}" fill="${INK.green}"/>`
    + `<circle cx="${seal.x}" cy="${seal.y}" r="${seal.r - 8}" fill="none" stroke="${INK.paper}" stroke-width="1.3"/>`
    + `<circle cx="${seal.x}" cy="${seal.y}" r="${seal.r - 11}" fill="none" stroke="${INK.paper}" stroke-width=".5"/>`
    + `<text font-family="${escapeXml(SANS)}" font-size="10.5" font-weight="600" letter-spacing="3" fill="${INK.paper}">`
    + `<textPath href="#${id('arc-top')}" startOffset="50%" text-anchor="middle">LINGUAKLAR</textPath></text>`
    + `<text font-family="${escapeXml(SANS)}" font-size="9.5" font-weight="600" letter-spacing="1.4" fill="${INK.paper}">`
    + `<textPath href="#${id('arc-bottom')}" startOffset="50%" text-anchor="middle">DEUTSCH · ALLEMAND</textPath></text>`
    + `<circle cx="${seal.x - 61}" cy="${seal.y}" r="1.8" fill="${INK.paper}"/><circle cx="${seal.x + 61}" cy="${seal.y}" r="1.8" fill="${INK.paper}"/>`
    + `<circle cx="${seal.x}" cy="${seal.y}" r="47" fill="${INK.greenDark}" stroke="${INK.paper}" stroke-width=".9"/>`
    + `<path d="${rosettePath(seal.x, seal.y, 34, 9, 12, 5)}" fill="none" stroke="${INK.wave}" stroke-width=".45" stroke-opacity=".85"/>`
    + `<circle cx="${seal.x}" cy="${seal.y}" r="25" fill="${INK.greenDark}" stroke="${INK.wave}" stroke-width=".8"/>`
    + `<text x="${seal.x}" y="${seal.y + 11.5}" text-anchor="middle" font-size="33" font-weight="600" fill="${INK.paper}" letter-spacing=".5">${level}</text>`
    + `</g>`);

  // Vérification, en miroir du bloc de gauche : code, adresse, QR code (sa zone de silence est le papier lui-même).
  const right = LAYOUT.textRight;
  out.push(label(right, labelTop, 'CODE DU CERTIFICAT', 'end'));
  out.push(`<text x="${right}" y="${LAYOUT.code}" text-anchor="end" font-family="${escapeXml(SANS)}" font-size="22" font-weight="600" letter-spacing="1.4" fill="${INK.ink}">${escapeXml(certificate.code)}</text>`);
  out.push(label(right, labelBottom, 'VÉRIFIABLE SUR', 'end'));
  out.push(`<text x="${right}" y="${LAYOUT.url}" text-anchor="end" font-family="${escapeXml(SANS)}" font-size="13" font-weight="500" fill="${INK.green}">`
    + `${CERTIFICATE_SITE}/certificat/${escapeXml(certificate.code)}</text>`);
  out.push(`<text x="${right}" y="${LAYOUT.note}" text-anchor="end" font-family="${escapeXml(SANS)}" font-size="11.5" fill="${INK.muted}">Vérification gratuite et sans compte, ou par le QR code.</text>`);
  const qr = LAYOUT.qr;
  const verification = certificateUrl(certificate.code);
  out.push(`<path data-qr="${escapeXml(verification)}" d="${qrPath(encodeQr(verification), qr.size, qr.x, qr.y)}" fill="${INK.ink}" shape-rendering="crispEdges"/>`);

  // Certificat retiré : tampon en travers de l'attestation, lisible en noir et blanc (cadre, mot et date du retrait).
  if (revoked) {
    const when = certificate.revokedAt ? `le ${frenchDate(certificate.revokedAt)} · ` : '';
    // Sous le nom du titulaire, qui reste lisible.
    const stampY = 568;
    out.push(`<g transform="rotate(-6 ${cx} ${stampY})" font-family="${escapeXml(SANS)}" text-anchor="middle">`
      + `<rect x="${cx - 380}" y="${stampY - 100}" width="760" height="200" rx="16" fill="${INK.paper}" fill-opacity=".74" stroke="${INK.danger}" stroke-width="6"/>`
      + `<rect x="${cx - 367}" y="${stampY - 87}" width="734" height="174" rx="9" fill="none" stroke="${INK.danger}" stroke-width="1.6"/>`
      + `<text x="${cx + 9}" y="${stampY + 30}" font-size="122" font-weight="600" letter-spacing="18" fill="${INK.danger}">RETIRÉ</text>`
      + `<text x="${cx}" y="${stampY + 70}" font-size="21" font-weight="600" letter-spacing="1.2" fill="${INK.danger}">`
      + `${escapeXml(when)}ce certificat n’atteste plus ce niveau</text></g>`);
  }
  out.push('</svg>');
  return out.join('');
}
