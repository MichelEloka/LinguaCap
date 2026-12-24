/**
 * Relier les mots (EVO-068, refait à EVO-147) : deux colonnes, les mots allemands (article en couleur) et leurs
 * traductions, cinq par manche ; on touche un mot puis sa traduction (ou l'inverse). Une paire juste se relie d'un trait
 * et porte son numéro des deux côtés (lisible sans la couleur) ; une paire fausse se barre un instant d'un trait
 * pointillé, les deux fiches marquées d'une croix. Compteurs : points (10 par mot relié du premier coup, comme le
 * serveur), erreurs, temps (seul : le cadre le donne ailleurs) et manche.
 *
 * Révisions (seul, avec les cartes du jour) : une par mot, à sa paire trouvée ; « À revoir » si le mot allemand a été
 * relié à une autre traduction avant, « Difficile » si sa traduction a été prise pour celle d'un autre mot (la paire a
 * été trouvée, mais il y a eu confusion), « Bien » sinon. En direct, sur tout le niveau et au défi du jour : aucune
 * révision de l'appareil (mots du niveau).
 *
 * Clavier : flèches haut et bas dans une colonne, gauche et droite d'une colonne à l'autre, Entrée ou Espace pour
 * choisir, Échap pour annuler ; après un mot choisi, le focus passe à l'autre colonne, puis revient. Chaque étape est
 * annoncée au lecteur d'écran.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Check, Clock3, X } from 'lucide-react';
import { cardHeadword, type CardGrade, type ReviewCard } from '../../integration/cards';
import { pointWord } from '../../integration/games';
import { nextPairsRound, PAIRS_PER_ROUND, shuffle } from './card-games';
import { useWordVoice, type GameProps } from './card-game-kit';
import { Article } from './Flashcard';
import './card-game.css';
import './match.css';

type Side = 'de' | 'fr';
interface Round { cards: ReviewCard[]; left: ReviewCard[]; right: ReviewCard[]; rest: ReviewCard[]; number: number }
interface Line { key: string; x1: number; y1: number; x2: number; y2: number; tone: 'match' | 'wrong' }
type Verdict =
  | { kind: 'right'; seq: number; card: ReviewCard; first: boolean }
  | { kind: 'wrong'; seq: number; de: ReviewCard; fr: ReviewCard }
  | { kind: 'round'; seq: number; number: number; right: number; total: number };

/** Pause entre deux manches : les traits de la manche finie restent un instant. */
const ROUND_PAUSE_MS = 1100;
/** Paire fausse : marquée ce temps-là, puis les deux fiches se libèrent. */
const WRONG_MS = 750;

function newRound(queue: readonly ReviewCard[], number: number): Round {
  const { round, rest } = nextPairsRound(queue);
  return { cards: round, left: shuffle(round), right: shuffle(round), rest, number };
}

const clockText = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export function MatchGame({ cards, record, onDone, onProgress, onAnswer, live = false }: GameProps) {
  const voice = useWordVoice();
  const total = cards.length;
  const rounds = useMemo(() => Math.max(1, Math.ceil(total / PAIRS_PER_ROUND)), [total]);
  const [round, setRound] = useState<Round>(() => newRound(cards, 1));
  const [picked, setPicked] = useState<{ side: Side; id: string } | null>(null);
  /** Paires trouvées de la manche, dans l'ordre : leur numéro est leur rang. */
  const [matched, setMatched] = useState<string[]>([]);
  const [wrong, setWrong] = useState<{ de: string; fr: string } | null>(null);
  const [stats, setStats] = useState({ points: 0, errors: 0 });
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [message, setMessage] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const startedAt = useRef(Date.now());
  /** Mots allemands déjà reliés une fois (la première association compte pour le score). */
  const answered = useRef(new Set<string>());
  /** Mots allemands manqués (À revoir) et traductions confondues (Difficile). */
  const missedWords = useRef(new Set<string>());
  const confused = useRef(new Set<string>());
  const lastMatch = useRef(Date.now());
  const seq = useRef(0);
  const keyboard = useRef(false);
  const board = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const done = round.cards.length > 0 && matched.length === round.cards.length;

  useEffect(() => {
    onProgress(total - round.rest.length - round.cards.length + matched.length, round.rest.length + round.cards.length - matched.length);
  }, [matched.length, onProgress, round, total]);

  // Temps de la partie (seul : en direct et sur tout le niveau, le cadre l'affiche).
  useEffect(() => {
    if (live) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);

  // Manche finie : bilan bref, puis la suivante (ou la fin).
  useEffect(() => {
    if (!done) return undefined;
    const right = round.cards.filter((card) => !missedWords.current.has(card.id)).length;
    seq.current += 1;
    setVerdict({ kind: 'round', seq: seq.current, number: round.number, right, total: round.cards.length });
    const last = !round.rest.length;
    setMessage(last ? `Toutes les paires sont trouvées : ${right} sur ${round.cards.length} du premier coup.`
      : `Manche ${round.number} finie : ${right} sur ${round.cards.length} du premier coup. Manche ${round.number + 1} sur ${rounds}.`);
    const timer = window.setTimeout(() => {
      if (last) { onDone(); return; }
      setMatched([]);
      setPicked(null);
      setWrong(null);
      lastMatch.current = Date.now();
      setRound((value) => newRound(value.rest, value.number + 1));
    }, ROUND_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nouvelle manche au clavier : le focus revient sur le premier mot allemand.
  useEffect(() => {
    if (keyboard.current) window.setTimeout(() => focusFirst('de'), 0);
  }, [round.number]); // eslint-disable-line react-hooks/exhaustive-deps

  // Traits des paires (et de la paire fausse), du bord intérieur d'une fiche à l'autre ; redessinés quand la mise en page change.
  const measure = useCallback(() => {
    const frame = board.current;
    if (!frame) return;
    const box = frame.getBoundingClientRect();
    const link = (id: string, fr: string, tone: Line['tone']): Line | null => {
      const left = buttons.current.get(`de:${id}`)?.getBoundingClientRect();
      const right = buttons.current.get(`fr:${fr}`)?.getBoundingClientRect();
      if (!left || !right) return null;
      return { key: `${tone}:${id}:${fr}`, tone, x1: left.right - box.left, y1: left.top + left.height / 2 - box.top,
        x2: right.left - box.left, y2: right.top + right.height / 2 - box.top };
    };
    const next = matched.map((id) => link(id, id, 'match'));
    if (wrong) next.push(link(wrong.de, wrong.fr, 'wrong'));
    setLines(next.filter((line): line is Line => Boolean(line)));
  }, [matched, wrong]);
  useLayoutEffect(() => { measure(); }, [measure, round]);
  useEffect(() => {
    const frame = board.current;
    if (!frame || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => measure());
    observer.observe(frame);
    return () => observer.disconnect();
  }, [measure]);

  function cardOf(id: string) {
    return round.cards.find((item) => item.id === id) as ReviewCard;
  }

  function column(side: Side) {
    return side === 'de' ? round.left : round.right;
  }

  /** Focus sur la fiche libre la plus proche de la ligne demandée (lue dans la page : appelé après la mise à jour). */
  function focusAt(side: Side, index: number) {
    const all = [...(board.current?.querySelectorAll<HTMLButtonElement>(`button[data-side="${side}"]`) ?? [])];
    const free = all.map((button, at) => ({ button, at })).filter(({ button }) => !button.disabled);
    free.sort((a, b) => Math.abs(a.at - index) - Math.abs(b.at - index));
    free[0]?.button.focus();
  }

  function focusFirst(side: Side) {
    focusAt(side, 0);
  }

  function pick(side: Side, id: string) {
    if (wrong || done || matched.includes(id)) return;
    if (side === 'de') voice.say(cardOf(id));
    if (!picked || picked.side === side) {
      const same = picked?.id === id && picked.side === side;
      setPicked(same ? null : { side, id });
      const card = cardOf(id);
      setMessage(same ? 'Choix annulé.' : side === 'de' ? `${cardHeadword(card)} : choisissez sa traduction.` : `${card.translation} : choisissez le mot allemand.`);
      if (!same && keyboard.current) {
        const index = column(side).findIndex((card) => card.id === id);
        window.setTimeout(() => focusAt(side === 'de' ? 'fr' : 'de', index), 0);
      }
      return;
    }
    const de = side === 'de' ? id : picked.id;
    const fr = side === 'fr' ? id : picked.id;
    setPicked(null);
    seq.current += 1;
    // Manche notée : la première association tentée pour chaque mot allemand (le serveur compare les deux cartes).
    const first = !answered.current.has(de);
    if (first) { answered.current.add(de); onAnswer({ itemId: de, answer: fr }); }
    const deCard = cardOf(de);
    if (de === fr) {
      const grade: CardGrade = missedWords.current.has(de) ? 'again' : confused.current.has(de) ? 'hard' : 'good';
      record(deCard, grade, Date.now() - lastMatch.current);
      lastMatch.current = Date.now();
      if (first) setStats((value) => ({ ...value, points: value.points + 10 }));
      setMatched((list) => [...list, de]);
      setVerdict({ kind: 'right', seq: seq.current, card: deCard, first });
      const left = round.cards.length - matched.length - 1;
      setMessage(left > 0 ? `Bonne paire : ${cardHeadword(deCard)}, ${deCard.translation}. Encore ${left} à relier.`
        : `Bonne paire : ${cardHeadword(deCard)}, ${deCard.translation}.`);
      if (keyboard.current && left > 0) window.setTimeout(() => focusFirst('de'), 0);
      return;
    }
    const frCard = cardOf(fr);
    missedWords.current.add(de);
    confused.current.add(fr);
    setStats((value) => ({ ...value, errors: value.errors + 1 }));
    setWrong({ de, fr });
    setVerdict({ kind: 'wrong', seq: seq.current, de: deCard, fr: frCard });
    setMessage(`Pas ensemble : ${cardHeadword(deCard)} ne veut pas dire « ${frCard.translation} ». Réessayez.`);
    window.setTimeout(() => {
      setWrong(null);
      if (keyboard.current) {
        const index = column('de').findIndex((card) => card.id === de);
        focusAt('de', index);
      }
    }, WRONG_MS);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    keyboard.current = true;
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-side]');
    if (!target) return;
    const side = target.dataset.side as Side;
    const index = column(side).findIndex((card) => card.id === target.dataset.id);
    const free = (list: ReviewCard[]) => list.map((card, at) => ({ card, at })).filter(({ card }) => !matched.includes(card.id));
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const options = free(column(side));
      const next = step > 0 ? options.find(({ at }) => at > index) : [...options].reverse().find(({ at }) => at < index);
      if (next) buttons.current.get(`${side}:${next.card.id}`)?.focus();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      focusAt(event.key === 'ArrowLeft' ? 'de' : 'fr', index);
    } else if (event.key === 'Escape' && picked) {
      event.preventDefault();
      setPicked(null);
      setMessage('Choix annulé.');
    }
  }

  const state = (side: Side, id: string) => matched.includes(id) ? ' is-matched'
    : wrong && wrong[side] === id ? ' is-wrong' : picked?.side === side && picked.id === id ? ' is-picked' : '';
  const number = (id: string) => matched.indexOf(id) + 1;
  const elapsed = now - startedAt.current;
  const hint = done ? null : picked ? (picked.side === 'de' ? 'Choisissez sa traduction.' : 'Choisissez le mot allemand.') : null;

  return (
    <div className="cg-match is-playing">
      <div className="cg-bar">
        <p className="cg-stats">
          {/* « point(s) » s'écrit de même en anglais ; seul, le mot prendrait le sens de « point d'une liste ». */}
          <span className="cg-stat"><strong>{stats.points}</strong>{' '}<span translate="no">{pointWord(stats.points)}</span></span>
          <span className="cg-stat"><strong>{stats.errors}</strong>{' '}<span>{stats.errors > 1 ? 'erreurs' : 'erreur'}</span></span>
          {!live && <span className="cg-stat is-time"><Clock3 size={15} aria-hidden="true" /><strong>{clockText(elapsed)}</strong>{' '}<span className="sr-only">de jeu</span></span>}
        </p>
        <span className="cg-round">{`Manche ${round.number} sur ${Math.max(round.number, rounds)}`}</span>
      </div>
      <div ref={board} className="cg-match-board" role="group" aria-label="Associez chaque mot allemand à sa traduction" onKeyDown={onKeyDown}
        onPointerDown={() => { keyboard.current = false; }} key={round.number}>
        <svg className="cg-match-links" aria-hidden="true" focusable="false">
          {lines.map((line) => (
            <g key={line.key} className={`cg-match-link is-${line.tone}`}>
              <line x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
              <circle cx={line.x1} cy={line.y1} r="3.5" />
              <circle cx={line.x2} cy={line.y2} r="3.5" />
            </g>
          ))}
        </svg>
        {(['de', 'fr'] as const).map((side) => (
          <ul key={side} className={`cg-match-col is-${side}`} aria-label={side === 'de' ? 'Mots allemands' : 'Traductions'}>
            {column(side).map((card) => {
              const linked = matched.includes(card.id);
              const isWrong = Boolean(wrong && wrong[side] === card.id);
              const isPicked = picked?.side === side && picked.id === card.id;
              return (
                <li key={card.id}>
                  <button type="button" ref={(node) => { if (node) buttons.current.set(`${side}:${card.id}`, node); else buttons.current.delete(`${side}:${card.id}`); }}
                    className={`cg-match-card is-${side}${card.article && side === 'de' ? ` is-${card.article}` : ''}${state(side, card.id)}`}
                    data-side={side} data-id={card.id} onClick={() => pick(side, card.id)} aria-pressed={isPicked} disabled={linked}
                    lang={side === 'de' ? 'de' : undefined} translate={side === 'de' ? 'no' : undefined}>
                    <span className="cg-match-text">
                      {side === 'de' ? <><Article article={card.article} />{card.article ? ' ' : ''}<span className="cg-match-word">{card.word}</span></>
                        : <span className="cg-match-meaning">{card.translation}</span>}
                    </span>
                    <span className="cg-match-mark" aria-hidden="true">
                      {linked ? <><Check size={15} strokeWidth={2.5} /><b>{number(card.id)}</b></> : isWrong ? <X size={16} strokeWidth={2.5} /> : null}
                    </span>
                    {linked && <span className="sr-only">{side === 'de' ? `, relié à « ${card.translation} »` : `, relié à ${cardHeadword(card)}`}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        ))}
      </div>
      <p className="cg-verdict" aria-hidden="true">
        {hint ? <span className="cg-rule">{hint}</span> : verdict?.kind === 'right' ? (
          <span key={verdict.seq} className="cg-verdict-chip is-right">
            <Check size={16} strokeWidth={2.5} />
            <span><span lang="de" translate="no" className="cg-verdict-de">{cardHeadword(verdict.card)}</span> = {verdict.card.translation}</span>
            {verdict.first && <span className="cg-points">+10</span>}
          </span>
        ) : verdict?.kind === 'wrong' ? (
          <span key={verdict.seq} className="cg-verdict-chip is-wrong">
            <X size={16} strokeWidth={2.5} />
            <span><span lang="de" translate="no" className="cg-verdict-de">{cardHeadword(verdict.de)}</span> ≠ {verdict.fr.translation}</span>
          </span>
        ) : verdict?.kind === 'round' ? (
          <span key={verdict.seq} className={`cg-verdict-chip ${verdict.right === verdict.total ? 'is-right' : 'is-round'}`}>
            <Check size={16} strokeWidth={2.5} />
            <span>{verdict.right === verdict.total ? `Manche ${verdict.number} sans faute` : `Manche ${verdict.number} : ${verdict.right} sur ${verdict.total} du premier coup`}</span>
          </span>
        ) : <span className="cg-rule">Touchez un mot, puis sa traduction · 10 points du premier coup</span>}
      </p>
      <p className="gm-hint cg-keys">Clavier : flèches pour passer d’un mot à l’autre, Entrée pour choisir, Échap pour annuler.</p>
      <p className="sr-only" aria-live="polite">{message}</p>
    </div>
  );
}
