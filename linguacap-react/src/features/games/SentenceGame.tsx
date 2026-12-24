/**
 * Phrase en désordre (EVO-147) : plateau et liste des phrases de la fin.
 *
 * Plateau (`SentenceBoard` : partie seule, défi en différé, tout le niveau, défi LinguaKlar du jour, parties en direct) :
 * deux zones, « Votre phrase » (une ligne de cahier) et « Mots à placer ». Toucher ou cliquer un mot le place au bout de
 * la phrase, ou le retire ; le faire glisser (souris ou doigt, événements de pointeur, sans bibliothèque) le pose à la
 * place voulue, une barre montrant où il tombera. Au clavier : Tab pour choisir un mot, Entrée ou Espace pour le placer
 * ou le retirer, flèches gauche et droite (Début, Fin) pour le déplacer dans la phrase, Suppr pour le retirer, flèches
 * haut et bas pour passer d'une zone à l'autre ; chaque geste est dit au lecteur d'écran (« « Gehe » placé en
 * 2e position. »).
 *
 * Chaque phrase est vérifiée au serveur (deux essais : 20 points au premier, 10 au second). Un essai manqué coche les mots
 * bien placés et marque d'une croix ceux à déplacer (coche, croix et trait, pas seulement la couleur) ; après le second,
 * la bonne phrase s'affiche sous celle de l'élève. Phrase close : ses points (ceux du serveur), la règle d'ordre des mots
 * quand elle est sûre et le son de la phrase (voix allemande du navigateur, s'il en a une). Un indice par phrase donne le
 * mot suivant (le premier si le début n'est pas juste), contre 5 points sur la phrase réussie. Score de la partie en
 * haut (sauf partie reprise, dont les premières phrases sont déjà comptées), avancement phrase par phrase. Sur
 * téléphone, la barre du bas de l'espace s'efface pendant la partie et « Vérifier » reste sous le pouce. Aucun mouvement
 * si l'appareil demande de les réduire.
 *
 * Fin de partie (`SentenceList`) : les phrases de la partie, à revoir d'abord (manquées ou trouvées au second essai),
 * avec la phrase juste, l'indice (mot du cours et traduction, ou consigne), le son, la phrase de l'élève, la règle et les
 * points.
 */
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, ChevronDown, Lightbulb, RotateCcw, Volume2, X } from 'lucide-react';
import { useToast } from '../../design/kit';
import { activeLocale } from '../../i18n/locale';
import { translated } from '../../i18n/translator';
import {
  checkSentence, pointWord, SENTENCE_HINT_COST, sentenceHint, type GameDetail, type GameItem, type GameResult, type GameRound, type GameToken,
  type SentenceCheck,
} from '../../integration/games';
import { errorText } from '../cards/cards-data';
import { useWordSound, type SpokenItem } from './word-sound';
import './sentence.css';

const english = () => activeLocale() === 'en';
/** Place dans la phrase, pour le lecteur d'écran : « en 1re position », « en 2e position ». */
const where = (position: number) => (position === 1 ? 'en 1re position' : `en ${position}e position`);
/** Place du mot dans une annonce : le gabarit est traduit, le mot allemand reste tel quel (« du? » n'est pas « Du »). */
const SLOT = '§§';
/** Annonce pour le lecteur d'écran, déjà dans la langue de l'interface (la zone d'annonce n'est plus retraduite). */
const announcement = (template: string, word = '') => translated(template).replace(SLOT, word);

function meaningOf(item: GameItem): { text: string; lang: 'fr' | 'en' } {
  if (english() && item.translationEn?.trim()) return { text: item.translationEn.trim(), lang: 'en' };
  return { text: (item.translation ?? '').trim(), lang: 'fr' };
}

/** Première phrase encore ouverte d'une manche reprise (EVO-161 : `closed`), sinon la longueur de la manche. */
function firstOpen(round: GameRound, from: number) {
  const closed = new Set(round.closed ?? []);
  let index = from;
  while (index < round.items.length && closed.has(round.items[index].id)) index++;
  return index;
}

/** Indice de la phrase : le mot du cours (avec son article) et sa traduction, ou la consigne de l'exercice. */
function Clue({ item, compact = false }: { item: GameItem; compact?: boolean }) {
  const word = item.word?.trim();
  const meaning = meaningOf(item);
  const Tag = compact ? 'span' : 'p';
  if (word) {
    return (
      <Tag className={compact ? 'gm-sen-row-clue' : 'gm-sen-clue'}>
        <span className="gm-sen-clue-label">Avec</span>{' '}
        <strong lang="de" translate="no">{word}</strong>
        {meaning.text && <><span aria-hidden="true" className="gm-sen-clue-sep">·</span><span className="sr-only">, </span>
          <span lang={meaning.lang} translate="no">{meaning.text}</span></>}
      </Tag>
    );
  }
  if (!meaning.text) return null;
  return <Tag className={compact ? 'gm-sen-row-clue' : 'gm-sen-clue'}><span className="gm-sen-clue-label">Consigne</span>{' '}<span>{meaning.text}</span></Tag>;
}

/** Marque d'un mot vérifié : coche (bien placé), croix (à déplacer) ou ampoule (donné par l'indice). */
function Mark({ state }: { state: 'right' | 'wrong' | 'given' }) {
  return (
    <span className={`gm-sen-mark is-${state}`} aria-hidden="true">
      {state === 'wrong' ? <X size={11} strokeWidth={3} /> : state === 'given' ? <Lightbulb size={11} strokeWidth={2.5} /> : <Check size={11} strokeWidth={3} />}
    </span>
  );
}

type Zone = 'line' | 'bank';
interface Press { id: string; from: Zone; pointerId: number; x: number; y: number; rect: DOMRect }
interface Drag {
  id: string; from: Zone; x: number; y: number; dx: number; dy: number; width: number; over: Zone | null; at: number;
  caret: { left: number; top: number; height: number } | null;
}
type Verdict =
  | { kind: 'wrong'; left: number; right: number | null; total: number }
  | { kind: 'right'; points: number; hinted: boolean }
  | { kind: 'missed' }
  | { kind: 'hint'; position: number; word: string }
  | { kind: 'already' }
  | { kind: 'taken' };
/** Mots vérifiés (essai ou indice) : ordre vérifié et justesse de chaque place ; un mot garde sa marque tant qu'il ne bouge pas. */
interface Marks { order: string[]; right: boolean[]; given: string | null }

const DRAG_FROM = 6;

export function SentenceBoard({ token, round, onDone, onChecked }: { token: string; round: GameRound; onDone: () => void; onChecked?: () => void }) {
  const toast = useToast();
  const [resumed] = useState(() => new Set(round.closed ?? []));
  const [index, setIndex] = useState(() => firstOpen(round, 0));
  const [placed, setPlaced] = useState<string[]>([]);
  const [phase, setPhase] = useState<'open' | 'right' | 'missed'>('open');
  const [left, setLeft] = useState(2);
  const [marks, setMarks] = useState<Marks | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [rule, setRule] = useState<string[]>([]);
  const [solution, setSolution] = useState<string | null>(null);
  const [hinted, setHinted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [earned, setEarned] = useState(0);
  const [results, setResults] = useState<Record<string, 'right' | 'missed'>>({});
  const [announce, setAnnounce] = useState('');
  const [drag, setDrag] = useState<Drag | null>(null);
  const item = round.items[index];
  const tokens = useMemo<GameToken[]>(() => item?.tokens ?? [], [item]);
  const textOf = useCallback((id: string) => tokens.find((entry) => entry.id === id)?.text ?? '', [tokens]);
  const bank = tokens.filter((entry) => !placed.includes(entry.id));
  const editable = phase === 'open' && !busy;
  const complete = tokens.length > 0 && bank.length === 0;
  const last = firstOpen(round, index + 1) >= round.items.length;
  const closedSentence = phase === 'right' ? placed.map(textOf).join(' ') : solution;
  const spoken = useMemo<SpokenItem[]>(() => (item && closedSentence ? [{ id: item.id, word: closedSentence, article: null, audio: null }] : []), [closedSentence, item]);
  const voice = useWordSound(spoken, 'sentence');

  // Partie reprise dont toutes les phrases sont déjà corrigées : le score se calcule tout de suite.
  const allClosed = !item && round.items.length > 0;
  const ended = useRef(false);
  useEffect(() => {
    if (!allClosed || ended.current) return;
    ended.current = true;
    onDone();
  }, [allClosed, onDone]);

  // Focus après un geste au clavier (mot placé, retiré, déplacé ; bouton suivant).
  const refs = useRef(new Map<string, HTMLElement | null>());
  const focusNext = useRef<string | null>(null);
  const bind = (key: string) => (element: HTMLElement | null) => { refs.current.set(key, element); };
  useLayoutEffect(() => {
    const key = focusNext.current;
    if (!key) return;
    focusNext.current = null;
    refs.current.get(key)?.focus({ preventScroll: false });
  });

  const say = (text: string) => setAnnounce((previous) => (previous === text ? `${text} ` : text));

  function placeAt(id: string, at?: number, focus?: string | null) {
    if (!editable) return;
    const rest = placed.filter((value) => value !== id);
    const position = Math.max(0, Math.min(at ?? rest.length, rest.length));
    rest.splice(position, 0, id);
    if (rest.join(' ') === placed.join(' ')) return;
    const moved = placed.includes(id);
    setPlaced(rest);
    say(announcement(moved ? `« ${SLOT} » déplacé ${where(position + 1)}.` : `« ${SLOT} » placé ${where(position + 1)}.`, textOf(id)));
    if (focus !== undefined) focusNext.current = focus;
  }

  function remove(id: string, focusNeighbour: boolean) {
    if (!editable) return;
    const at = placed.indexOf(id);
    const rest = placed.filter((value) => value !== id);
    setPlaced(rest);
    say(announcement(`« ${SLOT} » retiré de votre phrase.`, textOf(id)));
    if (focusNeighbour) {
      const neighbour = rest[Math.min(at, rest.length - 1)];
      focusNext.current = neighbour ? `line:${neighbour}` : `bank:${id}`;
    }
  }

  function placeFromBank(id: string) {
    const at = bank.findIndex((entry) => entry.id === id);
    const following = bank[at + 1] ?? bank[at - 1];
    placeAt(id, undefined, following ? `bank:${following.id}` : 'verify');
  }

  function clear() {
    if (!editable || !placed.length) return;
    setPlaced([]);
    say(announcement('Phrase effacée : tous les mots sont revenus dans les mots à placer.'));
  }

  function next() {
    const following = firstOpen(round, index + 1);
    voice.stop();
    if (following >= round.items.length) { onDone(); return; }
    setIndex(following);
    setPlaced([]);
    setPhase('open');
    setLeft(2);
    setMarks(null);
    setVerdict(null);
    setRule([]);
    setSolution(null);
    setHinted(false);
    setAnnounce('');
    const first = round.items[following]?.tokens?.[0];
    focusNext.current = first ? `bank:${first.id}` : null;
  }

  /** Résultat d'un essai vérifié par le serveur : phrase juste, essai manqué (marques) ou phrase manquée (solution). */
  function applyCheck(order: string[], check: SentenceCheck) {
    if (!item) return;
    onChecked?.();
    const lines = (check.explanation ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
    if (check.correct) {
      const points = check.points ?? Math.max(0, (left >= 2 ? 20 : 10) - (hinted ? SENTENCE_HINT_COST : 0));
      setPhase('right');
      setLeft(0);
      setMarks({ order, right: order.map(() => true), given: marks?.given ?? null });
      setVerdict({ kind: 'right', points, hinted });
      setRule(lines);
      setEarned((value) => value + points);
      setResults((value) => ({ ...value, [item.id]: 'right' }));
      focusNext.current = 'next';
      return;
    }
    // Un Apprentissage plus ancien ne renvoie pas les places justes : pas de marques, le verdict seul.
    const right = check.placed ?? null;
    setMarks(right ? { order, right, given: null } : null);
    setLeft(check.attemptsLeft);
    if (check.solution || check.attemptsLeft <= 0) {
      setPhase('missed');
      setSolution(check.solution ?? null);
      setVerdict({ kind: 'missed' });
      setRule(lines);
      setResults((value) => ({ ...value, [item.id]: 'missed' }));
      focusNext.current = 'next';
      return;
    }
    setVerdict({ kind: 'wrong', left: check.attemptsLeft, right: right ? right.filter(Boolean).length : null, total: order.length });
    const firstWrong = right ? order.find((_, at) => !right[at]) : undefined;
    if (firstWrong) focusNext.current = `line:${firstWrong}`;
  }

  async function verify() {
    if (!item || !complete || !editable) return;
    setBusy(true);
    const order = [...placed];
    try {
      applyCheck(order, await checkSentence(token, round.id, item.id, order));
    } catch (error) {
      toast(errorText(error), 'warning');
    } finally {
      setBusy(false);
    }
  }

  async function takeHint() {
    if (!item || !editable || hinted) return;
    setBusy(true);
    try {
      const order = [...placed];
      const check = await sentenceHint(token, round.id, item.id, order);
      const hint = check.hint;
      // Apprentissage plus ancien (sans indice) : la demande a été comptée comme un essai.
      if (!hint) { applyCheck(order, check); return; }
      if (!hint.tokenId) {
        setVerdict({ kind: 'already' });
        return;
      }
      const kept = order.slice(0, hint.position).filter((id) => id !== hint.tokenId);
      const given = [...kept, hint.tokenId];
      setPlaced(given);
      setHinted(true);
      setMarks({ order: given, right: given.map(() => true), given: hint.tokenId });
      setVerdict({ kind: 'hint', position: hint.position, word: textOf(hint.tokenId) });
      const following = tokens.find((entry) => !given.includes(entry.id));
      focusNext.current = following ? `bank:${following.id}` : 'verify';
    } catch (error) {
      const message = errorText(error);
      if (message.includes('déjà pris')) { setHinted(true); setVerdict({ kind: 'taken' }); } else toast(message, 'warning');
    } finally {
      setBusy(false);
    }
  }

  // Glisser-déposer : souris et doigt (événements de pointeur) ; un simple toucher reste un clic.
  const press = useRef<Press | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const dropped = useRef(false);
  const lineZone = useRef<HTMLDivElement | null>(null);
  const bankZone = useRef<HTMLDivElement | null>(null);
  const lineList = useRef<HTMLOListElement | null>(null);

  const spotAt = useCallback((x: number, y: number, id: string) => {
    const inside = (element: HTMLElement | null) => {
      if (!element) return false;
      const box = element.getBoundingClientRect();
      return x >= box.left - 12 && x <= box.right + 12 && y >= box.top - 12 && y <= box.bottom + 12;
    };
    const over: Zone | null = inside(lineZone.current) ? 'line' : inside(bankZone.current) ? 'bank' : null;
    if (over !== 'line' || !lineList.current) return { over, at: -1, caret: null };
    const list = lineList.current.getBoundingClientRect();
    const rest = placed.filter((value) => value !== id);
    const boxes = rest.map((value) => refs.current.get(`line:${value}`)?.getBoundingClientRect() ?? null);
    let at = rest.length;
    for (let position = 0; position < rest.length; position++) {
      const box = boxes[position];
      if (!box) continue;
      if (y < box.top - 4 || (y <= box.bottom + 4 && x < box.left + box.width / 2)) { at = position; break; }
    }
    const before = boxes[at];
    const after = boxes[at - 1];
    // Barre d'insertion un peu plus haute que les mots : visible à côté de l'étiquette qui suit le pointeur.
    const caret = before ? { left: before.left - list.left - 5.5, top: before.top - list.top - 6, height: before.height + 12 }
      : after ? { left: after.right - list.left + 2.5, top: after.top - list.top - 6, height: after.height + 12 } : null;
    return { over, at, caret };
  }, [placed]);

  const latest = useRef({ spotAt, editable, placeAt, remove });
  latest.current = { spotAt, editable, placeAt, remove };

  useEffect(() => {
    function move(event: PointerEvent) {
      const start = press.current;
      if (!start || event.pointerId !== start.pointerId) return;
      if (!dragRef.current && Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG_FROM) return;
      if (!latest.current.editable) { press.current = null; return; }
      event.preventDefault();
      const spot = latest.current.spotAt(event.clientX, event.clientY, start.id);
      const next: Drag = {
        id: start.id, from: start.from, x: event.clientX, y: event.clientY, dx: start.x - start.rect.left, dy: start.y - start.rect.top,
        width: start.rect.width, ...spot,
      };
      dragRef.current = next;
      setDrag(next);
    }
    function up(event: PointerEvent) {
      const start = press.current;
      if (!start || event.pointerId !== start.pointerId) return;
      press.current = null;
      const current = dragRef.current;
      if (!current) return;
      dragRef.current = null;
      setDrag(null);
      dropped.current = true;
      window.setTimeout(() => { dropped.current = false; }, 0);
      if (current.over === 'line') latest.current.placeAt(current.id, current.at);
      else if (current.over === 'bank' && current.from === 'line') latest.current.remove(current.id, false);
    }
    function cancel() {
      press.current = null;
      dragRef.current = null;
      setDrag(null);
    }
    function key(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape' && dragRef.current) cancel();
    }
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
    };
  }, []);

  function pressStart(event: ReactPointerEvent<HTMLButtonElement>, id: string, from: Zone) {
    if (!editable || (event.pointerType === 'mouse' && event.button !== 0)) return;
    press.current = { id, from, pointerId: event.pointerId, x: event.clientX, y: event.clientY, rect: event.currentTarget.getBoundingClientRect() };
  }

  function lineKey(event: KeyboardEvent<HTMLButtonElement>, id: string, at: number) {
    const key = event.key;
    if (key === 'ArrowDown') { event.preventDefault(); refs.current.get(bank[0] ? `bank:${bank[0].id}` : 'verify')?.focus(); return; }
    if (!editable) return;
    if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const to = key === 'Home' ? 0 : key === 'End' ? placed.length - 1 : at + (key === 'ArrowLeft' ? -1 : 1);
      if (to < 0 || to >= placed.length || to === at) return;
      placeAt(id, to, `line:${id}`);
    } else if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault();
      remove(id, true);
    }
  }

  function bankKey(event: KeyboardEvent<HTMLButtonElement>, at: number) {
    const key = event.key;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      event.preventDefault();
      const target = bank[at + (key === 'ArrowLeft' ? -1 : 1)];
      if (target) refs.current.get(`bank:${target.id}`)?.focus();
    } else if (key === 'ArrowUp' && placed.length) {
      event.preventDefault();
      refs.current.get(`line:${placed[placed.length - 1]}`)?.focus();
    }
  }

  if (!item) return null;
  const markOf = (id: string, at: number): 'right' | 'wrong' | 'given' | null => {
    if (!marks || marks.order[at] !== id) return null;
    if (marks.given === id && marks.right[at]) return 'given';
    return marks.right[at] ? 'right' : 'wrong';
  };
  const shownMarks = placed.map((id, at) => markOf(id, at));
  const wrongShown = shownMarks.includes('wrong');
  const total = round.items.length;
  const draggedText = drag ? textOf(drag.id) : '';
  const hintLabel = placed.length ? 'Mot suivant' : 'Premier mot';
  return (
    <div className={`gm-stage gm-sen is-playing${drag ? ' is-dragging' : ''}`}>
      <div className="gm-sen-bar">
        <div className="gm-sen-progress">
          <p>{`Phrase ${index + 1} sur ${total}`}</p>
          <ol className="gm-sen-pips" aria-hidden="true">
            {round.items.map((entry, at) => {
              const state = results[entry.id] ?? (resumed.has(entry.id) ? 'done' : at === index ? 'current' : 'todo');
              return <li key={entry.id} className={`gm-sen-pip is-${state}`} />;
            })}
          </ol>
        </div>
        {resumed.size === 0 && (
          <p className="gm-sen-points">
            {/* « point(s) » s'écrit de même en anglais ; seul, le mot prendrait le sens de « point d'une liste ». */}
            <strong>{earned}</strong> <span translate="no">{pointWord(earned)}</span>
          </p>
        )}
      </div>

      <Clue item={item} />

      <div className={`gm-sen-zone is-line${drag?.over === 'line' ? ' is-over' : ''}`} ref={lineZone}>
        <div className="gm-sen-zone-head" aria-hidden="true">
          <span>Votre phrase</span>
          <span className="gm-sen-count">{placed.length} / {tokens.length}</span>
        </div>
        <div className="gm-sen-line-wrap">
          <ol ref={lineList} className={`gm-sen-line${phase === 'right' ? ' is-right' : phase === 'missed' ? ' is-missed' : ''}`} aria-label="Votre phrase">
            {placed.map((id, at) => {
              const mark = shownMarks[at];
              const word = textOf(id);
              const label = mark === 'right' ? `Retirer ${word}, bien placé` : mark === 'given' ? `Retirer ${word}, donné par l’indice`
                : mark === 'wrong' ? `Retirer ${word}, à déplacer` : `Retirer ${word}`;
              return (
                <li key={id}>
                  <button type="button" ref={bind(`line:${id}`)} lang="de" translate="no"
                    className={`gm-sen-chip${mark ? ` is-${mark === 'given' ? 'right is-given' : mark}` : ''}${drag?.id === id ? ' is-lifted' : ''}`}
                    disabled={!editable && phase === 'open'} aria-disabled={phase !== 'open' || undefined} aria-label={label}
                    onPointerDown={(event) => pressStart(event, id, 'line')} onKeyDown={(event) => lineKey(event, id, at)}
                    onClick={() => { if (!dropped.current && phase === 'open') remove(id, true); }}>
                    {word}
                    {mark && <Mark state={mark} />}
                  </button>
                </li>
              );
            })}
          </ol>
          {drag?.over === 'line' && drag.caret && (
            <span className="gm-sen-caret" aria-hidden="true" style={{ left: drag.caret.left, top: drag.caret.top, height: drag.caret.height }} />
          )}
          {!placed.length && <p className="gm-sen-empty" aria-hidden="true">Touchez les mots dans l’ordre, ou faites-les glisser ici.</p>}
        </div>
        {wrongShown && phase === 'open' && (
          <ul className="gm-sen-legend" aria-label="Lecture des corrections">
            <li><Mark state="right" /> bien placé</li>
            <li><Mark state="wrong" /> à déplacer</li>
          </ul>
        )}
      </div>

      {phase === 'missed' && solution ? (
        <div className="gm-sen-zone is-solution">
          <div className="gm-sen-zone-head"><span>La bonne phrase</span></div>
          <p className="gm-sen-solution"><span className="sr-only">La bonne phrase : </span>
            {/* Espaces entre les mots pour les lecteurs d'écran (sans effet dans la boîte flexible). */}
            <span lang="de" translate="no">{solution.split(' ').map((word, at) => <Fragment key={at}>{at > 0 && ' '}<span className="gm-sen-word">{word}</span></Fragment>)}</span>
          </p>
        </div>
      ) : phase === 'open' ? (
        <div className={`gm-sen-zone is-bank${drag?.over === 'bank' && drag.from === 'line' ? ' is-over' : ''}`} ref={bankZone}>
          <div className="gm-sen-zone-head" aria-hidden="true"><span>Mots à placer</span></div>
          <ul className="gm-sen-bank" aria-label="Mots à placer">
            {bank.map((entry, at) => (
              <li key={entry.id}>
                <button type="button" ref={bind(`bank:${entry.id}`)} lang="de" translate="no"
                  className={`gm-sen-chip${drag?.id === entry.id ? ' is-lifted' : ''}`} disabled={!editable} aria-label={`Placer ${entry.text}`}
                  onPointerDown={(event) => pressStart(event, entry.id, 'bank')} onKeyDown={(event) => bankKey(event, at)}
                  onClick={() => { if (!dropped.current) placeFromBank(entry.id); }}>
                  {entry.text}
                </button>
              </li>
            ))}
          </ul>
          {!bank.length && <p className="gm-sen-empty is-bank" aria-hidden="true">Tous les mots sont placés : vérifiez votre phrase.</p>}
        </div>
      ) : null}

      <div className={`gm-sen-verdict${verdict ? ` is-${verdict.kind}` : ''}`} role="status">
        {verdict?.kind === 'right' && (
          <>
            <p className="gm-sen-verdict-main"><Check size={18} strokeWidth={2.5} aria-hidden="true" /> Bravo, c’est la bonne phrase.
              <span className="gm-sen-gain">+{verdict.points} <span translate="no">{pointWord(verdict.points)}</span></span></p>
            {verdict.hinted && <p className="gm-sen-verdict-sub">Avec l’indice : 5 points de moins.</p>}
          </>
        )}
        {verdict?.kind === 'wrong' && (
          <>
            <p className="gm-sen-verdict-main"><X size={18} strokeWidth={2.5} aria-hidden="true" />{' '}
              {verdict.left > 1 ? `Pas encore : il vous reste ${verdict.left} essais.` : 'Pas encore : il vous reste 1 essai.'}</p>
            {verdict.right !== null && (
              <p className="gm-sen-verdict-sub">{verdict.right ? `Bien placés : ${verdict.right} sur ${verdict.total}.` : 'Aucun mot n’est encore à sa place.'}</p>
            )}
          </>
        )}
        {verdict?.kind === 'missed' && (
          <p className="gm-sen-verdict-main"><X size={18} strokeWidth={2.5} aria-hidden="true" /> Mauvaise réponse : voici la bonne phrase.</p>
        )}
        {verdict?.kind === 'hint' && (
          <>
            <p className="gm-sen-verdict-main"><Lightbulb size={18} aria-hidden="true" />
              {verdict.position === 0 ? `Indice : la phrase commence par « ${verdict.word} ».`
                : verdict.position === 1 ? `Indice : votre premier mot est juste, « ${verdict.word} » vient ensuite.`
                : `Indice : vos ${verdict.position} premiers mots sont justes, « ${verdict.word} » vient ensuite.`}</p>
            <p className="gm-sen-verdict-sub">5 points de moins si vous trouvez la phrase.</p>
          </>
        )}
        {verdict?.kind === 'already' && <p className="gm-sen-verdict-main"><Check size={18} strokeWidth={2.5} aria-hidden="true" /> Votre phrase est déjà juste : vérifiez-la.</p>}
        {verdict?.kind === 'taken' && <p className="gm-sen-verdict-main"><Lightbulb size={18} aria-hidden="true" /> L’indice de cette phrase est déjà pris.</p>}
      </div>

      {phase !== 'open' && rule.length > 0 && (
        <div className="gm-sen-rule">
          <p className="eyebrow">Ordre des mots</p>
          {rule.map((line, at) => <p key={at}>{line}</p>)}
        </div>
      )}

      <div className={`gm-sen-actions${phase === 'open' ? '' : ' is-closed'}`}>
        {phase === 'open' ? (
          <>
            <button key="hint" type="button" className="btn btn-ghost gm-sen-hint" onClick={() => void takeHint()} disabled={hinted || !editable}
              aria-label={hinted ? 'Indice déjà pris pour cette phrase' : placed.length ? 'Indice : mot suivant, 5 points de moins sur cette phrase'
                : 'Indice : premier mot, 5 points de moins sur cette phrase'}>
              <Lightbulb size={16} aria-hidden="true" /> {hinted ? 'Indice pris' : hintLabel}
              {!hinted && <span className="gm-sen-cost" aria-hidden="true">−{SENTENCE_HINT_COST}</span>}
            </button>
            <button key="clear" type="button" className="btn btn-ghost" onClick={clear} disabled={!placed.length || !editable}>
              <RotateCcw size={16} aria-hidden="true" /> Effacer
            </button>
            <button key="verify" type="button" ref={bind('verify')} className="btn btn-primary gm-sen-check" onClick={() => void verify()} disabled={!complete || !editable}>
              <Check size={16} aria-hidden="true" /> {busy ? 'Vérification…' : 'Vérifier'}
            </button>
          </>
        ) : (
          <>
            {voice.available && spoken[0] && (
              <button key="listen" type="button" className="btn btn-ghost" onClick={() => voice.say(spoken[0])} aria-pressed={voice.playing === `sentence:${item.id}` || undefined}>
                <Volume2 size={16} aria-hidden="true" /> Écouter
              </button>
            )}
            <button key="next" type="button" ref={bind('next')} className="btn btn-primary gm-sen-check" onClick={next}>
              {last ? 'Voir mon score' : 'Phrase suivante'} <ArrowRight size={16} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {phase === 'open' && (
        <p className="gm-sen-keys">Clavier : Entrée place ou retire le mot choisi ; dans votre phrase, flèches gauche et droite pour le déplacer.</p>
      )}
      <p className="sr-only" aria-live="polite" translate="no">{announce}</p>
      {drag && createPortal(
        <span className="gm-sen-chip is-ghost" lang="de" translate="no" aria-hidden="true"
          style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, minWidth: drag.width }}>{draggedText}</span>,
        document.body,
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Phrases de la partie (fin)
// ---------------------------------------------------------------------------------------------------------------------

/** Au-delà de 8 phrases justes (et s'il y en a à revoir), les justes se replient. */
const FOLD_AFTER = 8;

interface SentenceRow { item: GameItem; detail: GameDetail; review: boolean; hinted: boolean }

export function SentenceList({ round, result }: { round: GameRound | null; result: GameResult }) {
  const titleId = useId();
  const rightId = useId();
  const [showRight, setShowRight] = useState(false);
  const rows = useMemo<SentenceRow[]>(() => {
    const byId = new Map((round?.items ?? []).map((item) => [item.id, item]));
    return result.details.flatMap((detail) => {
      const item = byId.get(detail.itemId);
      if (!item || !detail.expected) return [];
      // Phrase réussie avec l'indice : 15 ou 5 points (20 ou 10 sans).
      const hinted = detail.correct && typeof detail.points === 'number' && detail.points % 10 === 5;
      return [{ item, detail, review: !detail.correct || Boolean(detail.given), hinted }];
    });
  }, [result.details, round]);
  const spoken = useMemo<SpokenItem[]>(() => rows.map(({ item, detail }) => ({ id: item.id, word: detail.expected, article: null, audio: null })), [rows]);
  const voice = useWordSound(spoken, 'sentences');
  if (!rows.length) return null;
  const review = rows.filter((row) => row.review);
  const right = rows.filter((row) => !row.review);
  const fold = review.length > 0 && right.length > FOLD_AFTER;
  const groups = [
    { review: true, title: 'À revoir', rows: review },
    { review: false, title: right.length > 1 ? 'Trouvées du premier coup' : 'Trouvée du premier coup', rows: right },
  ].filter((group) => group.rows.length);
  return (
    <section className={`gm-sen-words${voice.available ? ' has-sound' : ''}`} aria-labelledby={titleId}>
      <h3 id={titleId}>Les phrases de la partie</h3>
      {groups.map((group) => (
        <div key={String(group.review)} className={`gm-sen-group ${group.review ? 'is-review' : 'is-right'}`}>
          <div className="gm-sen-group-head">
            <h4><span>{group.title}</span><span className="gm-sen-group-count">{group.rows.length}</span></h4>
            {!group.review && fold && (
              <button type="button" className="btn btn-ghost btn-sm gm-sen-fold" aria-expanded={showRight} aria-controls={rightId}
                aria-label={showRight ? 'Masquer les phrases justes' : `Afficher les ${right.length} phrases justes`} onClick={() => setShowRight((shown) => !shown)}>
                {showRight ? 'Masquer' : 'Afficher'}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <ul aria-label={group.title} id={group.review ? undefined : rightId} hidden={!group.review && fold && !showRight}>
            {group.rows.map(({ item, detail, hinted }) => {
              const sound = spoken.find((entry) => entry.id === item.id) as SpokenItem;
              const lines = group.review && detail.note ? detail.note.split('\n').map((line) => line.trim()).filter(Boolean) : [];
              const points = detail.points ?? 0;
              const meta = !detail.correct ? null : detail.given ? (hinted ? 'Trouvée au second essai, avec l’indice' : 'Trouvée au second essai')
                : hinted ? 'Avec l’indice' : null;
              return (
                <li key={item.id} className={detail.correct ? undefined : 'is-missed'}>
                  {voice.available && (voice.canSay(sound) ? (
                    <button type="button" className="icon-button gm-sen-listen" onClick={() => voice.say(sound)} aria-label={`Écouter : ${detail.expected}`}
                      aria-pressed={voice.playing === `sentences:${item.id}` || undefined}>
                      <Volume2 size={17} aria-hidden="true" />
                    </button>
                  ) : <span className="gm-sen-listen" aria-hidden="true" />)}
                  <div className="gm-sen-row-main">
                    <p className="gm-sen-row-de" lang="de" translate="no">{detail.expected}</p>
                    <Clue item={item} compact />
                    {detail.given && (
                      <p className="gm-sen-row-given">Votre phrase : <s lang="de" translate="no">{detail.given}</s></p>
                    )}
                    {meta && <p className="gm-sen-row-meta">{meta}</p>}
                    {lines.length > 0 && <p className="gm-sen-row-rule">{lines.map((line, at) => <span key={at}>{line}</span>)}</p>}
                  </div>
                  <span className="gm-sen-row-state">
                    {detail.correct ? <Check size={16} strokeWidth={2.25} aria-hidden="true" /> : <X size={16} strokeWidth={2.25} aria-hidden="true" />}
                    <span className="sr-only">{detail.correct ? 'Juste' : 'Manquée'}, </span>
                    <span>{points ? `+${points}` : '0'}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
