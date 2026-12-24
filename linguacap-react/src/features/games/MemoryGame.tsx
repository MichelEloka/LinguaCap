/**
 * Paires cachées (EVO-147) : plateau, taille de la partie et liste des paires de la fin.
 *
 * Plateau (`MemoryBoard`, partie seule, défi en différé, tout le niveau, défi LinguaKlar du jour, parties en direct) :
 * grandes cartes qui remplissent l'écran (4 × 3, 4 × 4 ou 5 × 4 sur un écran en largeur ; 3 × 4, 4 × 4 ou 4 × 5 en
 * hauteur), mot ajusté à la carte (taille calculée sur la carte, coupure allemande sinon), retournement en 3D (aucun
 * mouvement si l'appareil demande de les réduire), états cachée, retournée, trouvée, ratée et montrée par le coup de
 * pouce. Clavier : flèches, Début et Fin pour aller de carte en carte, Entrée ou Espace pour la retourner ; un lecteur
 * d'écran entend « Carte 3, cachée », « Carte 3 : der Apfel, trouvée » et le résultat de chaque coup.
 *
 * Règles servies par le serveur (GameRules.memory) : chaque coup (deux cartes) est journalisé avec son instant et rejoué
 * au serveur ; après trois coups manqués d'affilée, « Coup de pouce » (journal : `hint`, 20 points) montre la paire de la
 * carte retournée, ou une paire restante. Son : la carte allemande retournée se prononce (son du cours, sinon voix
 * allemande du navigateur s'il en a une), réglage gardé sur l'appareil.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Check, Lightbulb, Volume2, VolumeX } from 'lucide-react';
import { LogoMark } from '../../components/Logo';
import { RadioCards } from '../../design/kit-form';
import { activeLocale } from '../../i18n/locale';
import type { CardAudio } from '../../integration/cards';
import {
  fetchGames, memorySizes, type GameAnswer, type GameItem, type GameResult, type GameRound, type GamesOverview, type MemorySize,
} from '../../integration/games';
import { useLive } from '../../integration/live';
import { useSegmentAudio } from '../cards/card-media';
import './memory.css';

/** Coup de pouce : offert après trois coups manqués d'affilée, 20 points (GameRules.MEMORY_HINT_AFTER, MEMORY_HINT_COST). */
export const HINT_AFTER = 3;
export const HINT_COST = 20;
const HINT = 'hint';
/** Cartes ratées montrées avant de se refermer ; cartes montrées par le coup de pouce ; fin après la dernière paire. */
const MISS_MS = 900;
const PEEK_MS = 1800;
const DONE_MS = 650;

// ---------------------------------------------------------------------------------------------------------------------
// Taille de la partie
// ---------------------------------------------------------------------------------------------------------------------

const SIZE_KEY = 'linguacap.games.memory-pairs';
/** Taille gardée sur l'appareil (6 par défaut). */
export function storedMemorySize(): MemorySize {
  try {
    const value = Number(localStorage.getItem(SIZE_KEY));
    return memorySizes.includes(value as MemorySize) ? value as MemorySize : 6;
  } catch {
    return 6;
  }
}
function storeMemorySize(value: MemorySize) {
  try { localStorage.setItem(SIZE_KEY, String(value)); } catch { /* stockage indisponible : la taille vaut pour la page */ }
}
/** Taille jouable la plus proche de celle demandée (jamais au-dessus des mots disponibles). */
export function fittingSize(wanted: MemorySize, sizes: readonly MemorySize[]): MemorySize | null {
  if (!sizes.length) return null;
  if (sizes.includes(wanted)) return wanted;
  return [...sizes].reverse().find((size) => size <= wanted) ?? sizes[0];
}

/**
 * Choix de la taille avant la partie : 6, 8 ou 10 paires ; une taille sans assez de mots reste visible, grisée. `sizes`
 * absent (serveur plus ancien) : rien à choisir, six paires.
 */
export function MemorySizePicker({ sizes, value, onChange }: {
  sizes: readonly MemorySize[] | undefined; value: MemorySize | null; onChange: (value: MemorySize) => void;
}) {
  useEffect(() => {
    if (!sizes?.length) return;
    const fitting = fittingSize(value ?? storedMemorySize(), sizes);
    if (fitting !== null && fitting !== value) onChange(fitting);
  }, [onChange, sizes, value]);
  if (!sizes?.length) return null;
  return (
    <RadioCards<string> legend="Taille de la partie" className="gm-mem-sizes" columns={3} value={value === null ? null : String(value)}
      onChange={(choice) => { const size = Number(choice) as MemorySize; storeMemorySize(size); onChange(size); }}
      options={memorySizes.map((size) => ({
        value: String(size), title: `${size} paires`, disabled: !sizes.includes(size),
        description: sizes.includes(size) ? `${2 * size} cartes` : 'Pas encore assez de mots',
      }))} />
  );
}

/** Taille d'une partie seule (mots des cours vus) : tailles possibles lues dans l'accueil des jeux. */
export function MemorySizeChoice({ token, value, onChange }: { token: string; value: MemorySize | null; onChange: (value: MemorySize) => void }) {
  const live = useLive<GamesOverview>('games:overview', () => fetchGames(token), { kinds: ['games'] });
  const sizes = live.data?.games.find((summary) => summary.game === 'memory')?.pairs;
  return <MemorySizePicker sizes={sizes} value={value} onChange={onChange} />;
}

// ---------------------------------------------------------------------------------------------------------------------
// Son des mots allemands
// ---------------------------------------------------------------------------------------------------------------------

const SOUND_KEY = 'linguacap.games.memory-sound';
function readSound(): boolean {
  try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; }
}
const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
const germanVoice = () => (canSpeak() ? window.speechSynthesis.getVoices().find((voice) => voice.lang?.toLowerCase().startsWith('de')) ?? null : null);

/** Mot dit à voix haute : l'article avec le nom. */
const spokenWord = (tile: GameItem) => `${tile.article ? `${tile.article} ` : ''}${tile.word ?? ''}`.trim();

function speak(text: string) {
  const voice = germanVoice();
  if (!voice || !text) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice.lang || 'de-DE';
  utterance.voice = voice;
  utterance.rate = .9;
  synth.speak(utterance);
}

/** Voix allemande du navigateur (les voix se chargent parfois après la page). */
function useGermanVoice(): boolean {
  const [ready, setReady] = useState(() => Boolean(germanVoice()));
  useEffect(() => {
    if (!canSpeak()) return undefined;
    const synth = window.speechSynthesis;
    const update = () => setReady(Boolean(germanVoice()));
    synth.addEventListener?.('voiceschanged', update);
    update();
    return () => synth.removeEventListener?.('voiceschanged', update);
  }, []);
  return ready;
}

/**
 * Prononciation d'une carte allemande : segment du son du cours, sinon voix allemande du navigateur (jamais une voix
 * d'une autre langue). `available` : au moins une carte peut se dire.
 */
function useWordSound(tiles: readonly GameItem[]) {
  const voice = useGermanVoice();
  const fallback = useRef<GameItem | null>(null);
  const segment = useSegmentAudio(useCallback(() => {
    if (fallback.current) speak(spokenWord(fallback.current));
  }, []));
  const { play, stop: stopSegment } = segment;
  const say = useCallback((tile: GameItem) => {
    fallback.current = tile;
    if (tile.audio?.url) play(`memory:${tile.id}`, tile.audio as CardAudio, false);
    else speak(spokenWord(tile));
  }, [play]);
  const stop = useCallback(() => { stopSegment(); if (canSpeak()) window.speechSynthesis.cancel(); }, [stopSegment]);
  useEffect(() => stop, [stop]);
  const available = voice || tiles.some((tile) => tile.lang === 'de' && Boolean(tile.audio?.url));
  return { say, stop, available, playing: segment.playing };
}

// ---------------------------------------------------------------------------------------------------------------------
// Texte des cartes
// ---------------------------------------------------------------------------------------------------------------------

const english = () => activeLocale() === 'en';
/** Mot d'un compteur accordé au nombre, écrit à part du nombre (« coup », « coups »). */
const pluralize = (count: number, one: string, many: string) => (count > 1 ? many : one);
/** Texte d'une carte : mot allemand, ou traduction (en anglais si l'interface l'est et que le cours la donne). */
function faceText(tile: GameItem): string {
  if (tile.lang !== 'de' && english() && tile.translationEn?.trim()) return tile.translationEn.trim();
  return (tile.word ?? '').trim();
}
const faceLang = (tile: GameItem): 'de' | 'fr' | 'en' => (tile.lang === 'de' ? 'de' : english() && tile.translationEn?.trim() ? 'en' : 'fr');
/** Nom d'une carte pour un lecteur d'écran : « der Apfel », « la pomme ». */
const cardName = (tile: GameItem) => (tile.lang === 'de' ? spokenWord(tile) : faceText(tile));
/** Espace fine insécable devant ! ? ; : et dans « » : la ponctuation française ne part jamais seule à la ligne. */
const tight = (text: string) => text.replace(/\s+([!?;:»])/g, '\u202F$1').replace(/«\s+/g, '«\u202F');

/** Place du texte sur une carte, marges intérieures déduites (la même pour toutes les cartes). */
interface Box { width: number; height: number }

/** Place du texte sur les cartes du plateau, mesurée sur la face d'une carte et suivie quand l'écran change. */
function useCardBox(board: RefObject<HTMLUListElement | null>, count: number): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const card = board.current?.firstElementChild as HTMLElement | null;
    const face = card?.querySelector<HTMLElement>('.gm-mem-front');
    if (!card || !face) return undefined;
    const measure = () => {
      const style = getComputedStyle(face);
      const width = face.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = face.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (!(width > 0 && height > 0)) return;
      setBox((old) => (old && Math.abs(old.width - width) < .5 && Math.abs(old.height - height) < .5 ? old : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [board, count]);
  return box;
}

/** Polices chargées : les largeurs mesurées avant leur arrivée sont refaites. */
function useFontsReady(): number {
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
function widthOf(text: string, font: string, size: number): number {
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
const fontOf = (german: boolean) => {
  const family = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(german ? '--font-display' : '--font-body').trim();
  return `${german ? 600 : 500}|${family || 'serif'}`;
};

type FaceLang = 'de' | 'fr' | 'en';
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
const PREFIXES = ['zurück', 'unter', 'miss', 'über', 'nach', 'auf', 'aus', 'bei', 'ein', 'emp', 'ent', 'mit', 'ver', 'vor', 'weg', 'zer',
  'ab', 'an', 'be', 'er', 'ge', 'um', 'un', 'zu'];
/** Préfixes souvent suivis d'une voyelle (Ver-ein, Er-in-ne-rung, Mit-ar-bei-ter, über-all). */
const BEFORE_VOWEL = ['unter', 'über', 'auf', 'aus', 'mit', 'ver', 'vor', 'zer', 'er'];

/**
 * Fins de préfixes en tête d'un mot allemand, enchaînés (Ver-an-staltung) : seulement devant une consonne qui peut
 * commencer une syllabe (pas Er-dbeere) ou, pour quelques préfixes, devant une voyelle suivie de deux lettres au moins.
 */
function prefixEnds(lower: string): number[] {
  const ends: number[] = [];
  for (let at = 0; ;) {
    const prefix = PREFIXES.find((part) => lower.startsWith(part, at));
    if (!prefix) break;
    const end = at + prefix.length;
    const rest = lower.slice(end);
    const lead = /^[^aeiouyäöü]*/.exec(rest)?.[0] ?? '';
    const starts = lead ? lead.length === 1 || lead === 'st' || lead === 'sp' || ONSETS.de.includes(lead) : BEFORE_VOWEL.includes(prefix) && rest.length >= 3;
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
function breaksOf(word: string, lang: FaceLang): number[] {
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

interface Fit { size: number; text: string; fits: boolean }

/**
 * Taille du texte d'une carte (en px) et texte à écrire : la plus grande taille, jusqu'à 36 px (ou au plafond donné),
 * où chaque mot tient sur sa ligne et tout le texte dans la carte, d'après la largeur réelle des mots dans la police de
 * la carte, à chaque taille essayée. Un mot qui ne s'écrirait d'un bloc qu'en dessous de 15 px se coupe en syllabes (trait d'union) si la carte
 * y gagne nettement, à la jointure d'un mot composé allemand si possible (Hausaufgaben-betreuung plutôt que
 * Hausaufga-benbetreuung, quitte à écrire un peu plus petit). fits : faux si le texte ne tient pas même en 12 px (le
 * navigateur coupe alors le mot).
 */
function fitFace(text: string, lang: FaceLang, article: boolean, box: Box, ceiling = 36): Fit {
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

/** Texte sans ses précisions entre parenthèses : « faire la connaissance (de quelqu'un) » → « faire la connaissance ». */
const bare = (text: string) => text.replace(/\s*\([^()]*\)/g, '').replace(/\s{2,}/g, ' ').trim();

/**
 * Tailles et textes de toutes les cartes. Une même taille pour le plateau, celle que permettent les deux tiers des
 * cartes, un texte plus long s'écrivant plus petit : les mots courts ne s'affichent pas en géant à côté des longs. Un
 * texte qui ne tient pas même en petit perd ses précisions entre parenthèses, si aucune autre carte du plateau ne
 * s'écrit alors pareil (la liste de la fin et le lecteur d'écran les gardent).
 */
function fitBoard(tiles: GameItem[], box: Box): Map<string, Fit> {
  const texts = tiles.map((tile) => tight(faceText(tile)));
  const fitOne = (index: number, ceiling?: number): Fit => {
    const tile = tiles[index];
    const lang = faceLang(tile);
    const article = Boolean(tile.lang === 'de' && tile.article);
    const fit = fitFace(texts[index], lang, article, box, ceiling);
    const short = bare(texts[index]);
    if (fit.fits || !short || short === texts[index] || texts.some((other, at) => at !== index && bare(other) === short)) return fit;
    const shorter = fitFace(short, lang, article, box, ceiling);
    return shorter.fits || shorter.size > fit.size ? shorter : fit;
  };
  const first = tiles.map((_, index) => fitOne(index));
  const sizes = first.map((fit) => fit.size).sort((a, b) => a - b);
  const ceiling = sizes[Math.floor((sizes.length - 1) / 3)] ?? 36;
  return new Map(tiles.map((tile, index) => [tile.id, first[index].size > ceiling ? fitOne(index, ceiling) : first[index]]));
}

// ---------------------------------------------------------------------------------------------------------------------
// Plateau
// ---------------------------------------------------------------------------------------------------------------------

/** Partie en cours : cartes retournées (ids), paires trouvées, coups, coups manqués d'affilée, coups de pouce. */
interface Play { open: string[]; found: string[]; wrong: boolean; moves: number; missed: number; hints: number; peek: string[]; last: string | null }
const START: Play = { open: [], found: [], wrong: false, moves: 0, missed: 0, hints: 0, peek: [], last: null };

export function MemoryBoard({ round, startedAt, onDone, onAnswers }: {
  round: GameRound; startedAt: number; onDone: (answers: GameAnswer[]) => void; onAnswers?: (answers: GameAnswer[]) => void;
}) {
  const tiles = round.items;
  const byId = useMemo(() => new Map(tiles.map((tile) => [tile.id, tile])), [tiles]);
  const pairs = useMemo(() => new Set(tiles.map((tile) => tile.pair)).size, [tiles]);
  const [play, setPlay] = useState<Play>(START);
  const current = useRef(play);
  const flips = useRef<GameAnswer[]>([]);
  const timers = useRef<number[]>([]);
  const missTimer = useRef(0);
  const finished = useRef(false);
  const [message, setMessage] = useState('');
  const [focus, setFocus] = useState(0);
  const [sound, setSound] = useState(readSound);
  const voice = useWordSound(tiles);
  const board = useRef<HTMLUListElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const box = useCardBox(board, tiles.length);
  const fonts = useFontsReady();
  const fits = useMemo(() => (box ? fitBoard(tiles, box) : new Map<string, Fit>()), [box, fonts, tiles]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { timers.current.forEach((timer) => window.clearTimeout(timer)); }, []);
  const later = (action: () => void, delay: number) => {
    const timer = window.setTimeout(action, delay);
    timers.current.push(timer);
    return timer;
  };
  const commit = (next: Play) => { current.current = next; setPlay(next); };
  const record = (itemId: string) => {
    flips.current.push({ itemId, atMs: Math.max(0, Date.now() - startedAt) });
    onAnswers?.([...flips.current]);
  };
  /** Deux cartes ratées encore montrées : elles se referment tout de suite (un nouveau coup commence). */
  const settled = (): Play => {
    const now = current.current;
    if (!now.wrong) return now;
    window.clearTimeout(missTimer.current);
    return { ...now, open: [], wrong: false };
  };

  function flip(index: number) {
    if (finished.current) return;
    setFocus(index);
    const tile = tiles[index];
    if (!tile || (tile.pair && current.current.found.includes(tile.pair))) return;
    const now = settled();
    if (now.open.includes(tile.id)) { commit(now); return; }
    record(tile.id);
    if (sound && tile.lang === 'de') voice.say(tile);
    if (!now.open.length) {
      commit({ ...now, open: [tile.id], last: null });
      setMessage(`Carte ${index + 1} : ${cardName(tile)}.`);
      return;
    }
    const first = byId.get(now.open[0]) as GameItem;
    const moves = now.moves + 1;
    if (first.pair && first.pair === tile.pair) {
      const found = [...now.found, tile.pair];
      commit({ ...now, open: [], found, moves, missed: 0, peek: [], last: tile.pair });
      const [german, meaning] = first.lang === 'de' ? [first, tile] : [tile, first];
      if (found.length >= pairs) {
        finished.current = true;
        setMessage(`Paire trouvée : ${cardName(german)}, ${cardName(meaning)}. Toutes les paires sont trouvées.`);
        later(() => onDone([...flips.current]), DONE_MS);
      } else {
        setMessage(`Paire trouvée : ${cardName(german)}, ${cardName(meaning)}. ${found.length} paires sur ${pairs}.`);
      }
      return;
    }
    commit({ ...now, open: [first.id, tile.id], wrong: true, moves, missed: now.missed + 1, last: null });
    setMessage(now.missed + 1 === HINT_AFTER ? `Pas une paire : ${cardName(first)} et ${cardName(tile)}. Un coup de pouce est possible.`
      : `Pas une paire : ${cardName(first)} et ${cardName(tile)}.`);
    missTimer.current = later(() => {
      if (current.current.wrong) commit({ ...current.current, open: [], wrong: false });
    }, MISS_MS);
  }

  /** Coup de pouce : la paire de la carte retournée, sinon la première paire restante, montrée un instant. */
  function hint() {
    if (finished.current) return;
    const now = settled();
    if (now.missed < HINT_AFTER || now.found.length >= pairs) return;
    record(HINT);
    const open = now.open.length === 1 ? byId.get(now.open[0]) ?? null : null;
    const remaining = tiles.find((tile) => tile.pair && !now.found.includes(tile.pair)) as GameItem;
    const shown = open ? tiles.filter((tile) => tile.pair === open.pair && tile.id !== open.id)
      : tiles.filter((tile) => tile.pair === remaining.pair);
    commit({ ...now, missed: 0, hints: now.hints + 1, peek: shown.map((tile) => tile.id) });
    const numbers = shown.map((tile) => tiles.indexOf(tile) + 1);
    setMessage(open ? `Coup de pouce : la carte ${numbers[0]} va avec ${cardName(open)}.`
      : `Coup de pouce : les cartes ${numbers[0]} et ${numbers[1]} forment une paire.`);
    later(() => commit({ ...current.current, peek: [] }), PEEK_MS);
  }

  function toggleSound() {
    const next = !sound;
    setSound(next);
    if (!next) voice.stop();
    try { localStorage.setItem(SOUND_KEY, next ? 'on' : 'off'); } catch { /* réglage pour la page seulement */ }
  }

  /** Flèches, Début et Fin : de carte en carte, ligne par ligne selon les colonnes affichées. */
  function onKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    const columns = board.current ? Math.max(1, getComputedStyle(board.current).gridTemplateColumns.split(' ').filter(Boolean).length) : 4;
    const last = tiles.length - 1;
    const next = event.key === 'ArrowLeft' ? focus - 1 : event.key === 'ArrowRight' ? focus + 1
      : event.key === 'ArrowUp' ? focus - columns : event.key === 'ArrowDown' ? focus + columns
      : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (next === null) return;
    event.preventDefault();
    const target = Math.min(last, Math.max(0, next));
    setFocus(target);
    buttons.current[target]?.focus();
  }

  const offered = play.missed >= HINT_AFTER && play.found.length < pairs && !finished.current;
  const layout = tiles.length <= 12 ? 'is-12' : tiles.length <= 16 ? 'is-16' : 'is-20';
  return (
    <div className="gm-stage gm-mem">
      <div className="gm-mem-bar">
        <p className="gm-mem-stats">
          <span className="gm-mem-stat"><strong>{play.found.length}</strong><span>{`sur ${pairs} paires`}</span></span>
          <span className="gm-mem-stat"><strong>{play.moves}</strong><span>{pluralize(play.moves, 'coup', 'coups')}</span></span>
          {play.hints > 0 && <span className="gm-mem-stat is-hints"><strong>{play.hints}</strong><span>{pluralize(play.hints, 'coup de pouce', 'coups de pouce')}</span></span>}
        </p>
        <span className="gm-mem-pips" aria-hidden="true">
          {Array.from({ length: pairs }, (_, index) => <span key={index} className={index < play.found.length ? 'is-on' : undefined} />)}
        </span>
        <div className="gm-mem-tools">
          {offered && (
            <button type="button" className="btn btn-soft btn-sm gm-mem-hint" onClick={hint}
              aria-label={`Coup de pouce : montrer une paire (moins ${HINT_COST} points)`} title={`Coup de pouce : montrer une paire (moins ${HINT_COST} points)`}>
              <Lightbulb size={16} aria-hidden="true" /> <span className="gm-mem-hint-label">Coup de pouce</span>
              <span className="gm-mem-cost" aria-hidden="true">{`−${HINT_COST}`}</span>
            </button>
          )}
          {voice.available && (
            <button type="button" className="icon-button gm-mem-sound" aria-pressed={sound} onClick={toggleSound}
              aria-label="Prononcer les mots allemands" title={sound ? 'Couper le son des mots' : 'Remettre le son des mots'}>
              {sound ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
      <ul ref={board} className={`gm-mem-board ${layout}`} aria-label="Cartes de Paires cachées" onKeyDown={onKeyDown}>
        {tiles.map((tile, index) => {
          const isFound = Boolean(tile.pair && play.found.includes(tile.pair));
          const isOpen = play.open.includes(tile.id);
          const isPeek = !isFound && !isOpen && play.peek.includes(tile.id);
          const shown = isFound || isOpen || isPeek;
          const text = faceText(tile);
          const article = tile.lang === 'de' ? tile.article : null;
          const fit = box ? fits.get(tile.id) ?? null : null;
          const number = index + 1;
          const label = isFound ? `Carte ${number} : ${cardName(tile)}, trouvée` : isOpen ? `Carte ${number} : ${cardName(tile)}, retournée`
            : isPeek ? `Carte ${number} : ${cardName(tile)}, montrée par le coup de pouce` : `Carte ${number}, cachée`;
          const state = `${shown ? ' is-shown' : ''}${isFound ? ' is-found' : ''}${isOpen && play.wrong ? ' is-wrong' : ''}${isPeek ? ' is-peek' : ''}${isFound && tile.pair === play.last ? ' is-new' : ''}`;
          return (
            <li key={tile.id}>
              <button type="button" ref={(element) => { buttons.current[index] = element; }} className={`gm-mem-card${state}`}
                tabIndex={index === focus ? 0 : -1} aria-disabled={isFound || undefined} aria-label={label}
                onClick={() => flip(index)} onFocus={() => setFocus(index)}>
                <span className="gm-mem-inner">
                  <span className="gm-mem-face gm-mem-back" aria-hidden="true"><LogoMark size={40} className="gm-mem-mark" /></span>
                  <span className={`gm-mem-face gm-mem-front is-${tile.lang ?? 'fr'}`} aria-hidden="true"
                    style={fit ? { fontSize: `${fit.size}px` } : undefined}>
                    {article && <span className={`gm-mem-article is-${article}`} lang="de" translate="no">{article}</span>}
                    <span className="gm-mem-word" lang={faceLang(tile)} translate="no">{fit?.text ?? tight(text)}</span>
                    {isFound && <Check className="gm-mem-check" size={16} strokeWidth={2.5} aria-hidden="true" />}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="sr-only" aria-live="polite">{message}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Fin de partie
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Paires de la partie, à la fin (partie seule, tout le niveau, défi du jour, direct) : article et mot allemand, pluriel
 * du cours, traduction, son (bouton « Écouter ») et paire trouvée ou non.
 */
export function MemoryPairs({ round, result }: { round: GameRound | null; result: GameResult }) {
  const tiles = useMemo(() => round?.items ?? [], [round]);
  const voice = useWordSound(tiles);
  const titleId = useId();
  const rows = useMemo(() => {
    const found = new Set(result.details.filter((detail) => detail.correct).map((detail) => detail.itemId));
    const byPair = new Map<string, { german: GameItem | null; meaning: GameItem | null }>();
    for (const tile of tiles) {
      if (!tile.pair) continue;
      const row = byPair.get(tile.pair) ?? { german: null, meaning: null };
      if (tile.lang === 'de') row.german = tile; else row.meaning = tile;
      byPair.set(tile.pair, row);
    }
    return [...byPair.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .filter(([, row]) => row.german && row.meaning)
      .map(([pair, row]) => ({ pair, german: row.german as GameItem, meaning: row.meaning as GameItem, found: found.has(pair) }));
  }, [result.details, tiles]);
  if (!rows.length) return null;
  return (
    <section className="gm-mem-pairs" aria-labelledby={titleId}>
      <h3 id={titleId}>Les paires de la partie</h3>
      <ul>
        {rows.map(({ pair, german, meaning, found }) => (
          <li key={pair} className={found ? undefined : 'is-missed'}>
            {voice.available && (
              <button type="button" className="icon-button gm-mem-listen" onClick={() => voice.say(german)} aria-label={`Écouter : ${spokenWord(german)}`}
                aria-pressed={voice.playing === `memory:${german.id}` || undefined}>
                <Volume2 size={17} aria-hidden="true" />
              </button>
            )}
            <span className="gm-mem-pair-de" lang="de" translate="no">
              {german.article && <span className={`gm-mem-article is-${german.article}`}>{german.article}</span>}
              <strong>{german.word}</strong>
              {german.plural && <small><span className="sr-only">pluriel : </span><span aria-hidden="true">pl. </span>die {german.plural}</small>}
            </span>
            <span className="gm-mem-pair-meaning" lang={faceLang(meaning)} translate="no">{tight(faceText(meaning))}</span>
            <span className="gm-mem-pair-state">
              {found ? <><Check size={16} strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Paire trouvée</span></> : 'Non trouvée'}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
