/**
 * Ajustement du texte dans une case de taille fixe (EVO-147), commun aux jeux : cartes de Paires cachées, nom de
 * Der, die, das chrono. Largeur réelle des mots dans la police de la case (mesurée à chaque taille, polices chargées),
 * coupures en syllabes (allemand, français) et aux jointures des mots composés allemands, plus grande taille où le texte
 * tient (`fitFace`). Sorti de MemoryGame.tsx, sans changement de comportement.
 */
import { useEffect, useState } from 'react';

/** Place du texte dans une case, marges intérieures déduites. */
export interface Box { width: number; height: number }

/** Polices chargées : les largeurs mesurées avant leur arrivée sont refaites. */
export function useFontsReady(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (!fonts) return undefined;
    let alive = true;
    const loaded = () => { if (alive) { measured.clear(); pen = undefined; setVersion((value) => value + 1); } };
    fonts.ready.then(loaded, () => undefined);
    fonts.addEventListener?.('loadingdone', loaded);
    // Les deux polices des cartes, demandées tout de suite : mesurées avec elles, jamais avec une police de secours.
    for (const german of [true, false]) {
      const [weight, family] = fontOf(german).split('|');
      fonts.load?.(`${weight} 100px ${family}`).then(loaded, () => undefined);
    }
    return () => { alive = false; fonts.removeEventListener?.('loadingdone', loaded); };
  }, []);
  return version;
}

let pen: CanvasRenderingContext2D | null | undefined;
let penFont = '';
const measured = new Map<string, number>();
/**
 * Largeur d'un texte en em, mesurée à la taille où il s'écrit, avec la police réelle de la carte (une fois par taille).
 * La police des mots allemands suit la taille optique : en petit, ses lettres s'élargissent (« betreuung » prend 16 % de
 * plus en 14 px qu'en 100 px) ; une mesure faite en grand puis réduite laisserait le mot déborder de la carte.
 */
export function widthOf(text: string, font: string, size: number): number {
  const key = `${font}|${size}|${text}`;
  const known = measured.get(key);
  if (known !== undefined) return known;
  if (pen === undefined) { pen = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); penFont = ''; }
  let value = text.length * .6;
  if (pen) {
    const [weight, family] = font.split('|');
    const wanted = `${weight} ${size}px ${family}`;
    if (penFont !== wanted) { pen.font = wanted; penFont = wanted; }
    value = pen.measureText(text).width / size;
  }
  if (measured.size > 50_000) measured.clear();
  measured.set(key, value);
  return value;
}
export const fontOf = (german: boolean) => {
  const family = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(german ? '--font-display' : '--font-body').trim();
  return `${german ? 600 : 500}|${family || 'serif'}`;
};

export type FaceLang = 'de' | 'fr' | 'en';
const VOWEL = /[aeiouyäöüàâéèêëîïôûùœæ]/;
/**
 * Débuts de syllabe que la coupure ne sépare pas, les plus longs d'abord : sch, ch, ck, ph, th, qu et consonne + l ou r
 * en allemand (Kühl-schrank, Arbeits-platz, be-treuen), consonne + l ou r, ch, gn, ph, qu, th en français (ré-fri-gé-ra-teur).
 */
const ONSETS: Record<'de' | 'fr', string[]> = {
  de: ['schr', 'schl', 'schm', 'schn', 'schw', 'pfl', 'pfr', 'spl', 'spr', 'str', 'sch', 'bl', 'br', 'ch', 'ck', 'dr', 'fl', 'fr',
    'gl', 'gr', 'kl', 'kr', 'ph', 'pl', 'pr', 'qu', 'th', 'tr', 'zw'],
  fr: ['chr', 'phr', 'thr', 'bl', 'br', 'ch', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gn', 'gr', 'ph', 'pl', 'pr', 'qu', 'th', 'tr', 'vr'],
};
const SILENT_E = /^[^aeiouyäöüàâéèêëîïôûùœæ]+(e|es|ent)$/;
/** Fins fréquentes du premier mot d'un mot composé allemand : la coupure y est préférée (Lebensmittel-geschäft). */
const JOINTS = ['s', 'en', 'er', 'el', 'ung', 'heit', 'keit', 'schaft', 'chen', 'lich', 'ig'];
/** Préfixes allemands, les plus longs d'abord : la coupure suit le préfixe (Vor-stellung, Aus-stellung, Ver-ab-redung). */
const PREFIX = /^(zurück|unter|miss|über|nach|auf|aus|bei|ein|emp|ent|mit|ver|vor|weg|zer|ab|an|be|er|ge|um|un|zu)/;
/** Préfixes souvent suivis d'une voyelle (Ver-ein, Er-in-ne-rung, Mit-ar-bei-ter, über-all). */
const BEFORE_VOWEL = /^(unter|über|auf|aus|mit|ver|vor|zer|er)$/;

/**
 * Fins de préfixes en tête d'un mot allemand, enchaînés (Ver-an-staltung) : seulement devant une consonne qui peut
 * commencer une syllabe (pas Er-dbeere) ou, pour quelques préfixes, devant une voyelle suivie de deux lettres au moins.
 */
function prefixEnds(lower: string): number[] {
  const ends: number[] = [];
  for (let at = 0; ;) {
    const prefix = PREFIX.exec(lower.slice(at))?.[1];
    if (!prefix) break;
    const end = at + prefix.length;
    const rest = lower.slice(end);
    const lead = /^[^aeiouyäöü]*/.exec(rest)?.[0] ?? '';
    const starts = lead ? lead.length === 1 || lead === 'st' || lead === 'sp' || ONSETS.de.includes(lead) : BEFORE_VOWEL.test(prefix) && rest.length >= 3;
    if (!starts || rest.length < 2 || !VOWEL.test(rest)) break;
    ends.push(end);
    at = end;
  }
  return ends;
}

/**
 * Coupures possibles d'un mot (indices) : entre deux syllabes, avant la dernière consonne d'un groupe ou avant un début
 * de syllabe insécable (Le-bens-mit-tel-ge-schäft, ré-fri-gé-ra-teur), deux lettres au moins de chaque côté, jamais
 * devant un e muet final en français. En allemand, après un préfixe (Vor-stel-lungs) et après le s de liaison d'un mot
 * composé (Arbeits-platz). Aucune en anglais : le navigateur coupe le mot s'il le faut.
 */
export function breaksOf(word: string, lang: FaceLang): number[] {
  if (lang === 'en') return [];
  const lower = word.toLocaleLowerCase(lang);
  const nuclei: [number, number][] = [];
  for (let index = 0; index < lower.length; index++) {
    if (!VOWEL.test(lower[index])) continue;
    const last = nuclei[nuclei.length - 1];
    if (last && last[1] === index) last[1] = index + 1; else nuclei.push([index, index + 1]);
  }
  const breaks: number[] = [];
  const prefixes = lang === 'de' ? prefixEnds(lower) : [];
  for (let index = 1; index < nuclei.length; index++) {
    const from = nuclei[index - 1][1];
    const to = nuclei[index][0];
    const run = lower.slice(from, to);
    if (!run || !/^\p{L}+$/u.test(run)) continue;
    // st et sp seuls entre deux voyelles restent ensemble en allemand (Halte-stelle, et non Haltes-telle) ; dans un groupe
    // plus long, la coupure ordinaire (Geburts-tag, Fens-ter).
    const onset = lang === 'de' && (run === 'st' || run === 'sp') ? run : ONSETS[lang].find((part) => run.length >= part.length && run.endsWith(part));
    // s de liaison après t, g, k ou ng, devant un groupe qui commence une syllabe : Arbeits-platz, et non Arbeit-splatz.
    const linking = lang === 'de' ? /^(t|g|k|ng)s(.{2,})$/.exec(run) : null;
    const prefix = prefixes.find((end) => end >= from && end <= to);
    let at = prefix ?? (linking && !linking[2].startsWith('ch') && ONSETS.de.includes(linking[2]) ? from + linking[1].length + 1 : to - (onset?.length ?? 1));
    if (prefix === undefined && lang === 'de') {
      // tsch ne se sépare pas (Deutsch-land, mais Zeit-schrift) ; -lich, -ling, -ler, -lein, -lung partent seuls (mög-lich, Lieb-lings, Tisch-ler).
      if (run.length > 4 && run.startsWith('tsch') && run[4] !== 'r') at = from + 4;
      else if (run.length > 1 && /^l(ich(?!t)|ing|er|ein|ung)/.test(lower.slice(to - 1))) at = to - 1;
    }
    if (at < 2 || word.length - at < 2 || !/\p{L}/u.test(word.slice(0, at))) continue;
    if (lang === 'fr' && SILENT_E.test(lower.slice(at))) continue;
    breaks.push(at);
  }
  return breaks;
}

/** Morceau d'un mot : sa largeur (em) et la coupure qui le suit (trait d'union ajouté, déjà écrit, aucune). */
interface Piece { text: string; width: number; after: 'soft' | 'hard' | null }
/** Mot du texte : coupures possibles (après un trait d'union écrit, entre syllabes), morceaux déjà choisis par taille. */
interface Token { text: string; lang: FaceLang; font: string; cuts: { at: number; soft: boolean }[]; split: Map<string, Piece[] | null> }

/** Largeur d'un mot (em) à cette taille. */
const wide = (token: Token, size: number) => widthOf(token.text, token.font, size);

function piecesAt(token: Token, ends: { at: number; soft: boolean }[], size: number): Piece[] {
  let from = 0;
  return [...ends, { at: token.text.length, soft: false }].map((end, index, all) => {
    const text = token.text.slice(from, end.at);
    from = end.at;
    return { text, width: widthOf(text, token.font, size), after: index === all.length - 1 ? null : end.soft ? 'soft' : 'hard' };
  });
}

/** Morceaux d'un mot coupé seulement après ses traits d'union écrits, à cette taille. */
function hardPieces(token: Token, size: number): Piece[] {
  const key = `h${size}`;
  let pieces = token.split.get(key);
  if (!pieces) { pieces = piecesAt(token, token.cuts.filter((cut) => !cut.soft), size); token.split.set(key, pieces); }
  return pieces;
}

function tokenOf(word: string, lang: FaceLang, font: string): Token {
  const cuts: { at: number; soft: boolean }[] = [];
  let offset = 0;
  for (const chunk of word.split(/(?<=-)(?=\p{L})/u)) {
    for (const at of breaksOf(chunk.replace(/-$/, ''), lang)) cuts.push({ at: offset + at, soft: true });
    offset += chunk.length;
    if (offset < word.length) cuts.push({ at: offset, soft: false });
  }
  return { text: word, lang, font, cuts, split: new Map() };
}

/**
 * Coupures d'un mot trop long pour la ligne (largeur en em) : le moins de lignes possible, puis des lignes de longueurs
 * proches, de préférence à la jointure d'un mot composé allemand (seulement là si joints) ; null si rien ne tient.
 */
function piecesFor(token: Token, size: number, room: number, joints = false): Piece[] | null {
  const key = `${size}|${room.toFixed(3)}${joints ? 'j' : ''}`;
  if (token.split.has(key)) return token.split.get(key) ?? null;
  const hyphen = widthOf('-', token.font, size);
  const points = [{ at: 0, soft: false }, ...token.cuts, { at: token.text.length, soft: false }];
  const best: ({ cost: number; from: number } | null)[] = points.map((_, index) => (index ? null : { cost: 0, from: -1 }));
  for (let end = 1; end < points.length; end++) {
    const last = end === points.length - 1;
    for (let start = end - 1; start >= 0; start--) {
      const width = widthOf(token.text.slice(points[start].at, points[end].at), token.font, size) + (!last && points[end].soft ? hyphen : 0);
      if (width > room) break;
      const before = best[start];
      if (!before) continue;
      const head = token.text.slice(0, points[end].at).toLocaleLowerCase('de');
      const joint = token.lang === 'de' && JOINTS.some((ending) => head.endsWith(ending));
      if (joints && !last && points[end].soft && !joint) continue;
      const penalty = last || !points[end].soft ? 0 : joint ? 1 : 4;
      const slack = 1 - width / room;
      const cost = before.cost + 1000 + penalty + 3 * slack * slack;
      if (!best[end] || cost < (best[end] as { cost: number }).cost) best[end] = { cost, from: start };
    }
  }
  let pieces: Piece[] | null = null;
  if (best[points.length - 1]) {
    const chosen: { at: number; soft: boolean }[] = [];
    for (let index = (best[points.length - 1] as { from: number }).from; index > 0; index = (best[index] as { from: number }).from) chosen.unshift(points[index]);
    const ends = token.cuts.filter((cut) => !cut.soft || chosen.includes(cut));
    pieces = piecesAt(token, ends, size);
  }
  token.split.set(key, pieces);
  return pieces;
}

/**
 * Nombre de lignes d'un texte à cette taille, comme le navigateur le compose (ligne remplie au plus, coupure au dernier
 * endroit possible qui tient) ; null si un morceau dépasse la largeur. Coupures en syllabes (soft) seulement dans un mot
 * trop long pour tenir seul sur une ligne.
 */
function lineCount(tokens: Token[], size: number, width: number, soft: 'no' | 'joints' | 'any'): number | null {
  const room = width / size;
  const font = tokens[0]?.font ?? '';
  const space = widthOf(' ', font, size);
  const hyphen = widthOf('-', font, size);
  let lines = 1;
  let used = 0;
  for (const token of tokens) {
    const lead = used ? space : 0;
    const span = wide(token, size);
    if (used + lead + span <= room) { used += lead + span; continue; }
    const pieces = soft !== 'no' && span > room ? piecesFor(token, size, room, soft === 'joints') : hardPieces(token, size);
    if (!pieces) return null;
    let start = 0;
    let at = used ? used + space : 0;
    while (start < pieces.length) {
      const rest = pieces.slice(start).reduce((sum, piece) => sum + piece.width, 0);
      if (at + rest <= room) { at += rest; break; }
      let sum = 0;
      let cut = -1;
      for (let index = start; index < pieces.length - 1; index++) {
        sum += pieces[index].width;
        if (!pieces[index].after) continue;
        if (at + sum + (pieces[index].after === 'soft' ? hyphen : 0) <= room) cut = index; else break;
      }
      if (cut >= 0) { lines++; at = 0; start = cut + 1; continue; }
      if (at > 0) { lines++; at = 0; continue; }
      return null;
    }
    used = at;
  }
  return lines;
}

const SHY = '­';
const SMALLEST = 12;

export interface Fit { size: number; text: string; fits: boolean }

/**
 * Taille du texte d'une carte (en px) et texte à écrire : la plus grande taille, jusqu'à 36 px (ou au plafond donné),
 * où chaque mot tient sur sa ligne et tout le texte dans la carte, d'après la largeur réelle des mots dans la police de
 * la carte, à chaque taille essayée. Un mot qui ne s'écrirait d'un bloc qu'en dessous de 15 px se coupe en syllabes (trait d'union) si la carte
 * y gagne nettement, à la jointure d'un mot composé allemand si possible (Hausaufgaben-betreuung plutôt que
 * Hausaufga-benbetreuung, quitte à écrire un peu plus petit). fits : faux si le texte ne tient pas même en 12 px (le
 * navigateur coupe alors le mot).
 */
export function fitFace(text: string, lang: FaceLang, article: boolean, box: Box, ceiling = 36): Fit {
  const font = fontOf(lang === 'de');
  // Marge de sûreté : le rendu du navigateur diffère un peu de la mesure (arrondis, crénage).
  const width = Math.max(8, box.width * .97 - 1);
  const height = Math.max(8, box.height * .98);
  const largest = Math.max(SMALLEST, Math.min(36, ceiling, box.height * .4));
  // Seules les espaces ordinaires séparent les mots : l'espace fine insécable de « Enchanté ! » lie le signe au mot.
  const tokens = text.split(/[ \t\n]+/).filter(Boolean).map((word) => tokenOf(word, lang, font));
  const articleHeight = (size: number) => (article ? Math.max(11, size * .45) * 1.55 + size * .3 : 0);
  type Soft = 'no' | 'joints' | 'any';
  const fitsAt = (size: number, soft: Soft) => {
    const lines = lineCount(tokens, size, width, soft);
    return lines !== null && lines * size * 1.15 + articleHeight(size) <= height;
  };
  // Tailles essayées de demi-pixel en demi-pixel ; un texte qui tient à une taille tient aux plus petites : recherche
  // par dichotomie (chaque taille demande ses propres mesures).
  const steps = Math.floor((largest - SMALLEST) / .5);
  const best = (soft: Soft) => {
    if (!fitsAt(largest - steps * .5, soft)) return null;
    let low = 0;
    let high = steps;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (fitsAt(largest - middle * .5, soft)) high = middle; else low = middle + 1;
    }
    return largest - low * .5;
  };
  const written = (size: number, soft: Soft) => tokens.map((token) => {
    const pieces = wide(token, size) * size > width ? piecesFor(token, size, width / size, soft === 'joints') : null;
    return pieces ? pieces.map((piece) => piece.text + (piece.after === 'soft' ? SHY : '')).join('') : token.text;
  }).join(' ');
  const plain = best('no');
  if (plain !== null && (plain >= 15 || lang === 'en')) return { size: plain, text, fits: true };
  const broken = lang === 'en' ? null : best('any');
  const joined = lang === 'de' && broken !== null ? best('joints') : null;
  const gains = (size: number | null): size is number => size !== null && (plain === null || size > plain * 1.2);
  if (gains(joined) && joined >= (broken as number) * .85) return { size: joined, text: written(joined, 'joints'), fits: true };
  if (gains(broken)) return { size: broken, text: written(broken, 'any'), fits: true };
  if (plain !== null) return { size: plain, text, fits: true };
  return { size: SMALLEST, text: written(SMALLEST, 'any'), fits: false };
}
