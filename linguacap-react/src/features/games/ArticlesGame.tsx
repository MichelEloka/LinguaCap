/**
 * Der, die, das chrono (EVO-147) : plateau et liste des noms de la fin.
 *
 * Plateau (`ArticlesBoard`, partie seule, défi en différé, tout le niveau, défi LinguaKlar du jour, parties en direct) :
 * un jeu de réflexe. Le nom en grand (taille calculée pour tenir sur la carte, coupé entre deux syllabes s'il le faut),
 * sa traduction en petit, trois grands boutons der, die, das aux couleurs des articles, toujours à la même place. Chaque
 * réponse part au serveur, qui la vérifie (`answerArticle`) : le nom suivant s'affiche tout de suite, le verdict du nom
 * précédent (juste, ou faux avec le bon article) dès qu'il arrive, sans arrêter le jeu. Un nom manqué revient une fois,
 * trois noms plus loin : retrouvé, il rend ses 5 points. Points, justes, erreurs et série au-dessus du nom ; la barre du
 * temps passe au rouge dans les dix dernières secondes. Touches 1, 2, 3 (rangée du haut, aussi en AZERTY sans Maj, et
 * pavé numérique) ou flèches gauche, bas, droite ; un lecteur d'écran entend « Juste. Lampe, la lampe. » ou « Faux,
 * c'est die Lampe. Tisch, la table. ». Aucune animation si l'appareil demande de les réduire.
 *
 * Sans vérification (Apprentissage plus ancien, réseau coupé dès la première réponse), la partie continue comme avant :
 * réponses comptées, corrections à la fin. Dans tous les cas, la fin envoie la liste des réponses : le serveur garde ses
 * réponses vérifiées et complète avec la liste celles qui lui manquent.
 *
 * Fin de partie (`ArticleWords`) : les noms de la partie, erreurs d'abord, avec l'article en couleur, le pluriel du cours,
 * la traduction, le son (son du cours ou voix allemande du navigateur), l'article donné, la règle du genre quand elle est
 * sûre et le nom retrouvé.
 */
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, type RefObject } from 'react';
import { Check, ChevronDown, Flame, Volume2, X } from 'lucide-react';
import { activeLocale } from '../../i18n/locale';
import { answerArticle, type GameAnswer, type GameDetail, type GameItem, type GameResult, type GameRound } from '../../integration/games';
import { useTicker } from './GameShell';
import { breaksOf, fontOf, useFontsReady, widthOf } from './MemoryGame';
import { spokenWord, useWordSound, type SpokenItem } from './word-sound';
import './articles.css';
import './word-list.css';

type Article = 'der' | 'die' | 'das';
const ARTICLES: readonly Article[] = ['der', 'die', 'das'];
const isArticle = (value: unknown): value is Article => value === 'der' || value === 'die' || value === 'das';

/** Touches : position sur le clavier (1, 2, 3 de la rangée du haut ou du pavé numérique, flèches), puis caractère tapé. */
const KEY_CODES: Record<string, Article> = {
  Digit1: 'der', Numpad1: 'der', ArrowLeft: 'der', Digit2: 'die', Numpad2: 'die', ArrowDown: 'die', Digit3: 'das', Numpad3: 'das', ArrowRight: 'das',
};
const KEY_VALUES: Record<string, Article> = { 1: 'der', 2: 'die', 3: 'das' };
const SHORTCUTS: Record<Article, string> = { der: '1 ArrowLeft', die: '2 ArrowDown', das: '3 ArrowRight' };

/** Un nom manqué revient après trois autres noms (le serveur en demande deux au moins). */
const RETURN_AFTER = 3;
const RETURN_GAP = 2;
/** Verdict attendu avant d'annoncer le nom suivant ; dernières vérifications attendues à la fin ; bouton enfoncé. */
const ANNOUNCE_WAIT_MS = 700;
const SETTLE_WAIT_MS = 1500;
const PRESS_MS = 140;
/** Dix dernières secondes : la barre du temps passe au rouge (le chrono aussi, dans le cadre du jeu). */
const LOW_MS = 10_000;
/** Taille minimale du nom ; en dessous, il se coupe entre deux syllabes. */
const MIN_WORD_PX = 22;

const english = () => activeLocale() === 'en';
/** Traduction montrée : anglaise si l'interface l'est et que le cours la donne. */
function meaningOf(item: GameItem | undefined): { text: string; lang: 'fr' | 'en' } {
  if (item && english() && item.translationEn?.trim()) return { text: item.translationEn.trim(), lang: 'en' };
  return { text: (item?.translation ?? '').trim(), lang: 'fr' };
}

// ---------------------------------------------------------------------------------------------------------------------
// Taille du nom
// ---------------------------------------------------------------------------------------------------------------------

/** Nom coupé entre ses syllabes (traits d'union conditionnels), chaque partie d'un nom à trait d'union à part. */
function syllabled(word: string): string {
  return word.split('-').map((part) => {
    let text = '';
    let last = 0;
    for (const at of breaksOf(part, 'de')) { text += `${part.slice(last, at)}\u00AD`; last = at; }
    return text + part.slice(last);
  }).join('-');
}

/**
 * Taille du nom sur la carte : la taille de la carte (`max`) si le nom y tient, sinon la plus grande qui tient (mesurée à
 * la taille où il s'écrit, police réelle), 22 px au moins ; au-delà, coupé entre deux syllabes.
 */
function fitWord(word: string, width: number, max: number): { size: number; text: string; shrunk: boolean } {
  const font = fontOf(true);
  const room = width * .96;
  let size = max;
  for (let step = 0; step < 4; step++) {
    const needed = widthOf(word, font, size) * size;
    if (needed <= room) return { size, text: word, shrunk: size < max };
    const next = Math.max(MIN_WORD_PX, Math.floor((size * room / needed) * 10) / 10);
    if (next >= size) break;
    size = next;
  }
  return { size, text: widthOf(word, font, size) * size <= room ? word : syllabled(word), shrunk: size < max };
}

/** Place du nom sur la carte (largeur sans les marges, taille de la carte), suivie quand l'écran change. */
function useWordFit(card: RefObject<HTMLDivElement | null>, word: string) {
  const fonts = useFontsReady();
  const [box, setBox] = useState<{ width: number; max: number } | null>(null);
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return undefined;
    const measure = () => {
      const style = getComputedStyle(element);
      const width = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const max = parseFloat(style.fontSize);
      if (!(width > 0 && max > 0)) return;
      setBox((old) => (old && Math.abs(old.width - width) < .5 && old.max === max ? old : { width, max }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [card]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fonts : les largeurs se mesurent de nouveau, polices chargées.
  return useMemo(() => (box && word ? fitWord(word, box.width, box.max) : null), [box, word, fonts]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Plateau
// ---------------------------------------------------------------------------------------------------------------------

/** Réponse donnée : rang, nom, article, retour d'un nom manqué, place dans la file, verdict du serveur. */
interface Turn {
  seq: number; itemId: string; choice: Article; back: boolean; at: number;
  state: 'pending' | 'right' | 'wrong' | 'unchecked'; article: Article | null;
}
/** Annonce d'un lecteur d'écran : verdict de la réponse, puis le nom suivant. */
interface Spoken { key: number; verdict: { right: boolean; article: Article | null; word: string } | null; word: string | null; meaning: string; again: boolean }

/** Points d'une réponse vérifiée : +10 juste, −5 erreur ; retour d'un nom manqué : +5 retrouvé, 0 sinon (GameRules). */
function pointsOf(turn: Turn): number {
  if (turn.state === 'right') return turn.back ? 5 : 10;
  if (turn.state === 'wrong') return turn.back ? 0 : -5;
  return 0;
}
/** Compteurs de la partie : points (0 au moins), noms justes et manqués du premier coup, série en cours. */
function tally(turns: readonly Turn[]) {
  let points = 0;
  let right = 0;
  let wrong = 0;
  let streak = 0;
  for (const turn of turns) {
    points += pointsOf(turn);
    if (turn.state === 'right') { streak++; if (!turn.back) right++; }
    if (turn.state === 'wrong') { streak = 0; if (!turn.back) wrong++; }
  }
  return { points: Math.max(0, points), right, wrong, streak, answered: turns.filter((turn) => !turn.back).length };
}

export function ArticlesBoard({ token, round, startedAt, onDone, onAnswers }: {
  token?: string; round: GameRound; startedAt: number; onDone: (answers: GameAnswer[]) => void; onAnswers?: (answers: GameAnswer[]) => void;
}) {
  const items = useMemo(() => new Map(round.items.map((item) => [item.id, item])), [round.items]);
  const [, render] = useReducer((value: number) => value + 1, 0);
  // File des noms (un nom manqué y revient), réponses, verdicts : tenus à jour d'une réponse à l'autre sans attendre l'écran.
  const queue = useRef<string[]>([]);
  if (!queue.current.length && round.items.length) {
    const closed = new Set(round.closed ?? []);
    queue.current = round.items.filter((item) => !closed.has(item.id)).map((item) => item.id);
  }
  const position = useRef(0);
  const turns = useRef<Turn[]>([]);
  const answers = useRef<GameAnswer[]>([]);
  const seen = useRef(new Map<string, number>());
  const returned = useRef(new Set<string>());
  const chain = useRef<Promise<void>>(Promise.resolve());
  const checking = useRef(Boolean(token));
  const checkedOnce = useRef(false);
  const done = useRef(false);
  const [ending, setEnding] = useState(false);
  const [pressed, setPressed] = useState<Article | null>(null);
  const pressTimer = useRef(0);
  const [spoken, setSpoken] = useState<Spoken | null>(null);
  const waiting = useRef<{ seq: number; timer: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useTicker(!ending, 250);
  const limit = (round.timeLimitSeconds ?? 60) * 1000;
  const left = startedAt ? limit - (Date.now() - startedAt) : limit;

  const itemId = queue.current[position.current] ?? null;
  const item = itemId ? items.get(itemId) : undefined;
  const again = itemId ? (seen.current.get(itemId) ?? 0) > 0 : false;
  const fit = useWordFit(card, item?.word ?? '');

  /** Nom affiché pour un lecteur d'écran (nom, traduction, retour). */
  const nounOf = useCallback((id: string | null): Omit<Spoken, 'key' | 'verdict'> => {
    const shown = id ? items.get(id) : undefined;
    return { word: shown?.word ?? null, meaning: meaningOf(shown).text, again: id ? (seen.current.get(id) ?? 0) > 0 : false };
  }, [items]);
  const say = useCallback((verdict: Spoken['verdict']) => {
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = null;
    setSpoken((old) => ({ key: (old?.key ?? 0) + 1, verdict, ...nounOf(queue.current[position.current] ?? null) }));
  }, [nounOf]);

  const end = useCallback(() => {
    if (done.current) return;
    done.current = true;
    setEnding(true);
    const list = answers.current;
    // Les dernières vérifications partent avant la fin (1,5 s au plus) : la correction montre les verdicts vus en jouant.
    const wait = new Promise<void>((resolve) => { window.setTimeout(resolve, SETTLE_WAIT_MS); });
    void Promise.race([chain.current, wait]).then(() => onDone(list));
  }, [onDone]);
  useEffect(() => { if (startedAt && left <= 0) end(); }, [end, left, startedAt]);
  // Partie reprise dont tous les noms ont déjà leur réponse : le score se calcule tout de suite.
  useEffect(() => { if (!queue.current.length && round.items.length) end(); }, [end, round.items.length]);
  useEffect(() => () => {
    window.clearTimeout(pressTimer.current);
    if (waiting.current) window.clearTimeout(waiting.current.timer);
  }, []);
  // Premier nom annoncé une fois la partie affichée.
  useEffect(() => { say(null); }, [say]);

  /** Verdict reçu : compteurs, annonce, retour du nom manqué trois noms plus loin. */
  const settle = useCallback((turn: Turn, state: Turn['state'], article: Article | null, canReturn: boolean) => {
    turns.current = turns.current.map((value) => (value.seq === turn.seq ? { ...value, state, article } : value));
    if (canReturn && !turn.back && !returned.current.has(turn.itemId) && !done.current) {
      const target = Math.max(turn.at + 1 + RETURN_AFTER, position.current + 1);
      const at = Math.min(target, queue.current.length);
      if (at - turn.at - 1 >= RETURN_GAP) {
        returned.current.add(turn.itemId);
        queue.current = [...queue.current.slice(0, at), turn.itemId, ...queue.current.slice(at)];
      }
    }
    if (waiting.current?.seq === turn.seq) {
      const word = items.get(turn.itemId)?.word ?? '';
      say(state === 'right' || state === 'wrong' ? { right: state === 'right', article, word } : null);
    }
    render();
  }, [items, say]);

  const check = useCallback((turn: Turn, atMs: number) => {
    chain.current = chain.current.then(async () => {
      if (!checking.current || !token) { settle(turn, 'unchecked', null, false); return; }
      try {
        const verdict = await answerArticle(token, round.id, turn.itemId, turn.choice, atMs);
        checkedOnce.current = true;
        const article = isArticle(verdict.correctIds?.[0]) ? verdict.correctIds[0] as Article : verdict.correct ? turn.choice : null;
        settle(turn, verdict.correct ? 'right' : 'wrong', article, !verdict.correct && verdict.attemptsLeft > 0);
      } catch {
        // Aucune vérification possible dès la première réponse (Apprentissage plus ancien) : la partie continue sans.
        if (!checkedOnce.current) checking.current = false;
        settle(turn, 'unchecked', null, false);
      }
    });
  }, [round.id, settle, token]);

  const answer = useCallback((choice: Article) => {
    if (done.current) return;
    const current = queue.current[position.current];
    if (!current) return;
    const atMs = Math.max(0, Math.round(Date.now() - startedAt));
    if (startedAt && atMs >= limit) { end(); return; }
    answers.current = [...answers.current, { itemId: current, answer: choice, atMs }];
    onAnswers?.(answers.current);
    const count = seen.current.get(current) ?? 0;
    seen.current.set(current, count + 1);
    const turn: Turn = { seq: turns.current.length + 1, itemId: current, choice, back: count > 0, at: position.current,
      state: checking.current ? 'pending' : 'unchecked', article: null };
    turns.current = [...turns.current, turn];
    position.current += 1;
    setPressed(choice);
    window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => setPressed(null), PRESS_MS);
    if (turn.state === 'pending') {
      if (waiting.current) window.clearTimeout(waiting.current.timer);
      waiting.current = { seq: turn.seq, timer: window.setTimeout(() => say(null), ANNOUNCE_WAIT_MS) };
      check(turn, atMs);
    } else {
      say(null);
    }
    // File épuisée : un nom manqué peut encore revenir quand les derniers verdicts arrivent ; sinon, la partie s'arrête.
    if (position.current >= queue.current.length) {
      void chain.current.then(() => { if (position.current >= queue.current.length) end(); });
    }
    render();
  }, [check, end, limit, onAnswers, say, startedAt]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const target = event.target as Element | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"], dialog')) return;
      const choice = KEY_CODES[event.code] ?? KEY_VALUES[event.key];
      if (!choice) return;
      event.preventDefault();
      answer(choice);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answer]);

  const counts = tally(turns.current);
  const checked = checking.current || turns.current.some((turn) => turn.state === 'right' || turn.state === 'wrong');
  const last = [...turns.current].reverse().find((turn) => turn.state === 'right' || turn.state === 'wrong') ?? null;
  const lastWord = last ? items.get(last.itemId)?.word ?? '' : '';
  const meaning = meaningOf(item);
  const low = Boolean(startedAt) && left <= LOW_MS && !ending;
  return (
    <div className={`gm-stage gm-art${low ? ' is-low' : ''}`}>
      <div className="gm-art-bar">
        {checked ? (
          <p className="gm-art-stats">
            {/* « point(s) » s'écrit de même en anglais ; seul, le mot prendrait le sens de « point d'une liste ». */}
            <span className="gm-art-stat is-points"><strong>{counts.points}</strong><span translate="no">point{counts.points > 1 ? 's' : ''}</span></span>
            <span className="gm-art-stat is-right"><strong>{counts.right}</strong><span>juste{counts.right > 1 ? 's' : ''}</span></span>
            <span className="gm-art-stat is-wrong"><strong>{counts.wrong}</strong><span>erreur{counts.wrong > 1 ? 's' : ''}</span></span>
          </p>
        ) : (
          <p className="gm-art-stats">
            <span className="gm-art-stat"><strong>{counts.answered}</strong><span>réponse{counts.answered > 1 ? 's' : ''}</span></span>
          </p>
        )}
        {checked && (
          <span className={`gm-art-streak${counts.streak >= 3 ? ' is-hot' : ''}`} title="Bonnes réponses d’affilée">
            <Flame size={16} aria-hidden="true" /><strong>{counts.streak}</strong><span>d’affilée</span>
          </span>
        )}
      </div>
      <div ref={card} className={`gm-art-card${again ? ' is-again' : ''}`}>
        {again && !ending && <span className="gm-art-again">Deuxième chance · +5</span>}
        {ending ? <strong className="gm-art-word is-over">Temps écoulé</strong> : item ? (
          <strong className="gm-art-word" lang="de" translate="no" style={fit?.shrunk ? { fontSize: `${fit.size}px` } : undefined}>
            {fit?.text ?? item.word}
          </strong>
        ) : <strong className="gm-art-word is-over" aria-hidden="true">…</strong>}
        {!ending && item && meaning.text && <span className="gm-art-meaning" lang={meaning.lang} translate="no">{meaning.text}</span>}
      </div>
      <p className="gm-art-verdict" aria-hidden="true">
        {last ? (
          <span key={last.seq} className={`gm-art-verdict-chip is-${last.state}`}>
            {last.state === 'right' ? <Check size={16} strokeWidth={2.5} /> : <X size={16} strokeWidth={2.5} />}
            <span lang="de" translate="no">{last.article && <b className={`is-${last.article}`}>{last.article}</b>} {lastWord}</span>
            <span className="gm-art-points">{last.back ? (last.state === 'right' ? 'retrouvé · +5' : '0') : last.state === 'right' ? '+10' : '−5'}</span>
          </span>
        ) : checked ? <span className="gm-art-rule">+10 par bonne réponse · −5 par erreur</span>
          : turns.current.length ? <span className="gm-art-rule">Les corrections s’affichent à la fin</span> : null}
      </p>
      <div className="gm-art-choices" role="group" aria-label="Article">
        {ARTICLES.map((article, index) => (
          <button key={article} type="button" className={`gm-art-choice is-${article}${pressed === article ? ' is-pressed' : ''}`}
            onClick={() => answer(article)} disabled={ending || !item} aria-keyshortcuts={SHORTCUTS[article]} lang="de" translate="no">
            <span className="gm-art-choice-label">{article}</span><kbd aria-hidden="true">{index + 1}</kbd>
          </button>
        ))}
      </div>
      <p className="gm-hint gm-art-keys">Clavier : 1, 2, 3 ou les flèches gauche, bas, droite.</p>
      <p className="sr-only" aria-live="polite">
        {spoken && (
          <Fragment key={spoken.key}>
            {spoken.verdict && (spoken.verdict.right ? <>Juste. </> : <>Mauvaise réponse, c’est <span lang="de">{`${spoken.verdict.article ?? ''} ${spoken.verdict.word}`.trim()}</span>. </>)}
            {spoken.word && <>{spoken.again && <>Deuxième chance : </>}<span lang="de">{spoken.word}</span>{spoken.meaning && <>, <span translate="no">{spoken.meaning}</span></>}.</>}
          </Fragment>
        )}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Fin de partie
// ---------------------------------------------------------------------------------------------------------------------

/** Au-delà, les noms justes se replient quand la partie a des erreurs. */
const FOLD_AFTER = 8;

/** Ligne de la liste : nom (de la manche), correction du serveur, article sûr (bonne réponse, ou celle d'une erreur). */
interface WordRow { item: GameItem; detail: GameDetail; article: Article | null }

/**
 * Noms de la partie, à la fin (partie seule, tout le niveau, défi du jour, direct) : erreurs d'abord, puis noms justes ;
 * article en couleur et nom, pluriel du cours, traduction, son (bouton « Écouter »), article donné et règle du genre
 * quand elle est sûre, nom retrouvé à son retour. Une longue partie (tout le niveau, défi du jour) replie les noms justes
 * derrière un bouton quand il y a des erreurs : la liste commence par ce qui est à revoir.
 */
export function ArticleWords({ round, result }: { round: GameRound | null; result: GameResult }) {
  const titleId = useId();
  const rightId = useId();
  const [showRight, setShowRight] = useState(false);
  const rows = useMemo<WordRow[]>(() => {
    const byId = new Map((round?.items ?? []).map((item) => [item.id, item]));
    return result.details.flatMap((detail) => {
      const item = byId.get(detail.itemId);
      return item?.word ? [{ item, detail, article: isArticle(detail.expected) ? detail.expected : null }] : [];
    });
  }, [result.details, round]);
  const spokenItems = useMemo<SpokenItem[]>(() => rows.map(({ item, detail, article }) => ({ id: item.id, word: item.word, article, audio: detail.audio ?? null })), [rows]);
  const voice = useWordSound(spokenItems, 'articles');
  if (!rows.length) return null;
  const missed = rows.filter((row) => !row.detail.correct);
  const right = rows.filter((row) => row.detail.correct);
  const fold = missed.length > 0 && right.length > FOLD_AFTER;
  const groups = [
    { missed: true, title: 'À revoir', rows: missed },
    { missed: false, title: right.length > 1 ? 'Justes du premier coup' : 'Juste du premier coup', rows: right },
  ].filter((group) => group.rows.length);
  return (
    <section className={`gm-art-words${voice.available ? ' has-sound' : ''}`} aria-labelledby={titleId}>
      <h3 id={titleId}>Les noms de la partie</h3>
      {groups.map((group) => (
        <div key={String(group.missed)} className={`gm-art-group ${group.missed ? 'is-missed' : 'is-right'}`}>
          <div className="gm-art-group-head">
            <h4><span>{group.title}</span><span className="gm-art-group-count">{group.rows.length}</span></h4>
            {!group.missed && fold && (
              <button type="button" className="btn btn-ghost btn-sm gm-art-fold" aria-expanded={showRight} aria-controls={rightId}
                aria-label={showRight ? 'Masquer les noms justes' : `Afficher les ${right.length} noms justes`} onClick={() => setShowRight((shown) => !shown)}>
                {showRight ? <>Masquer</> : <>Afficher</>}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <ul aria-label={group.title} id={group.missed ? undefined : rightId} hidden={!group.missed && fold && !showRight}>
            {group.rows.map(({ item, detail, article }) => {
              const meaning = meaningOf(item);
              const sound = spokenItems.find((entry) => entry.id === item.id) as SpokenItem;
              const given = isArticle(detail.given) ? detail.given : null;
              const rule = !detail.correct && detail.note ? detail.note.split('\n').filter(Boolean) : [];
              const more = !detail.correct || rule.length > 0 || typeof detail.recovered === 'boolean';
              return (
                <li key={item.id} className={[detail.correct ? '' : 'is-missed', more ? 'has-more' : ''].filter(Boolean).join(' ') || undefined}>
                  {/* Colonne du son gardée pour l'alignement ; bouton seulement si ce nom-là peut se dire (son du cours ou voix). */}
                  {voice.available && (voice.canSay(sound) ? (
                    <button type="button" className="icon-button gm-art-listen" onClick={() => voice.say(sound)} aria-label={`Écouter : ${spokenWord(sound)}`}
                      aria-pressed={voice.playing === `articles:${item.id}` || undefined}>
                      <Volume2 size={17} aria-hidden="true" />
                    </button>
                  ) : <span className="gm-art-listen" aria-hidden="true" />)}
                  <span className="gm-art-word-de" lang="de" translate="no">
                    {article && <span className={`gm-art-article is-${article}`}>{article}</span>}
                    <strong>{item.word}</strong>
                    {detail.plural && <small><span className="sr-only">pluriel : </span><span aria-hidden="true">pl. </span>die {detail.plural}</small>}
                  </span>
                  <span className="gm-art-word-meaning" lang={meaning.lang} translate="no">{meaning.text}</span>
                  <span className="gm-art-word-state">
                    {detail.correct ? <><Check size={16} strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Juste</span></>
                      : <><X size={16} strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Mauvaise réponse</span></>}
                  </span>
                  {more && (
                    <span className="gm-art-word-more">
                      {(given || typeof detail.recovered === 'boolean') && (
                        <span className="gm-art-answer">
                          {given && <span className="gm-art-given">Votre réponse : <s lang="de" translate="no">{given}</s></span>}
                          {detail.recovered === true && <span className="gm-art-back is-right"><Check size={14} strokeWidth={2.5} aria-hidden="true" /> Retrouvé ensuite : +5</span>}
                          {detail.recovered === false && <span className="gm-art-back">Manqué de nouveau ensuite</span>}
                        </span>
                      )}
                      {rule.length > 0 && <span className="gm-art-word-rule">{rule.map((line, at) => <span key={at}>{line}</span>)}</span>}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
