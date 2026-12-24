/**
 * Contre-la-montre (EVO-068, refait à EVO-147) : un mot allemand et une traduction ; « Vrai » s'ils vont ensemble, « Faux »
 * sinon, le plus de bonnes réponses en 60 secondes. Plateau qui tient dans l'écran sans bouger : compteurs (points,
 * justes, erreurs, série), la paire en grand, le verdict du coup précédent sur une ligne fixe (la partie ne s'arrête
 * pas), puis les deux grands boutons, Faux à gauche et Vrai à droite, toujours à la même place. Dix dernières secondes :
 * le chrono et sa barre passent au rouge, sans plus.
 *
 * Traductions fausses (card-games.ts, speedDecoys) : sûres (jamais une traduction de même sens ou qui partage un mot, ni
 * celle du même mot allemand) et vraisemblables (même nature, même genre, même module) ; tirées parmi les cartes de la
 * manche, que le serveur connaît (il recalcule la bonne réponse et compte juste une traduction de même sens).
 *
 * Seul, avec les cartes du jour : la partie démarre tout de suite (la page du jeu sert de départ) et son chrono est
 * affiché ici ; chaque réponse est une révision (juste → « Bien », faux → « À revoir ») ; une carte manquée revient une
 * fois, trois cartes plus loin (deuxième chance : +5 si elle est retrouvée, comme Der, die, das chrono). En direct, sur
 * tout le niveau et au défi du jour (`live`) : chrono commun du cadre (`deadline`), pas de retour ni de révision ici.
 *
 * Clavier : ←, F ou 1 pour Faux ; →, V (ou T) ou 2 pour Vrai. Chaque verdict et chaque nouvelle paire sont annoncés.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Flame, Timer, X } from 'lucide-react';
import { activeLocale } from '../../i18n/locale';
import { cardHeadword, type ReviewCard } from '../../integration/cards';
import { pointWord } from '../../integration/games';
import { SPEED_SECONDS, speedPrompt } from './card-games';
import { useKeys, type GameProps } from './card-game-kit';
import { Article } from './Flashcard';
import './card-game.css';
import './speed.css';

/** Une carte manquée revient après trois autres (le serveur en demande une au moins). */
const RETURN_AFTER = 3;
/** Deux réponses à moins de 250 ms d'écart marquent la manche « trop rapide » : un double appui est ignoré. */
const MIN_GAP_MS = 260;
const LOW_MS = 10_000;
const PRESS_MS = 140;

interface Entry { card: ReviewCard; back: boolean }
interface Turn { seq: number; card: ReviewCard; shown: string; truth: boolean; said: boolean; right: boolean; back: boolean }

const pointsOf = (turn: Turn) => (turn.back ? (turn.right ? 5 : 0) : turn.right ? 10 : -5);

/**
 * File après une réponse : la carte répondue sort ; manquée (seul), elle revient une fois trois cartes plus loin (ou en
 * fin de file, jamais tout de suite : seule restante, elle ne revient pas).
 */
function nextQueue(queue: readonly Entry[], missed: boolean, retry: boolean): Entry[] {
  const [answered, ...rest] = queue;
  if (!answered || !retry || !missed || answered.back) return rest;
  if (!rest.length) return rest;
  const at = Math.min(RETURN_AFTER, rest.length);
  return [...rest.slice(0, at), { card: answered.card, back: true }, ...rest.slice(at)];
}

export function SpeedGame({ cards, record, onDone, onProgress, onAnswer, live = false, deadline: shared }: GameProps) {
  const english = activeLocale() === 'en';
  const [queue, setQueue] = useState<Entry[]>(() => cards.map((card) => ({ card, back: false })));
  const [key, setKey] = useState(0);
  const [deadline] = useState(() => shared ?? Date.now() + SPEED_SECONDS * 1000);
  const [now, setNow] = useState(() => Date.now());
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pressed, setPressed] = useState<boolean | null>(null);
  const shownAt = useRef(Date.now());
  const finished = useRef(false);
  const pressTimer = useRef(0);
  const entry = queue[0] ?? null;
  const current = entry?.card ?? null;
  // Paire tirée une fois par carte montrée (gardée d'un rendu à l'autre), sans reprendre la carte montrée juste avant.
  const drawn = useRef<{ key: number; value: ReturnType<typeof speedPrompt> | null } | null>(null);
  if (!drawn.current || drawn.current.key !== key) {
    drawn.current = { key, value: current ? speedPrompt(current, cards, Math.random, { previous: drawn.current?.value?.cardId ?? null, english }) : null };
  }
  const prompt = drawn.current.value;
  const remaining = Math.max(0, deadline - now);
  const over = remaining <= 0 || !current;

  const tally = useMemo(() => {
    let points = 0;
    let streak = 0;
    let right = 0;
    let wrong = 0;
    for (const turn of turns) {
      points += pointsOf(turn);
      streak = turn.right ? streak + 1 : 0;
      if (!turn.back) { if (turn.right) right++; else wrong++; }
    }
    return { points: Math.max(0, points), streak, right, wrong };
  }, [turns]);

  useEffect(() => { onProgress(turns.length, queue.length); }, [onProgress, queue.length, turns.length]);
  useEffect(() => { shownAt.current = Date.now(); }, [key]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => () => window.clearTimeout(pressTimer.current), []);
  useEffect(() => {
    if (finished.current || !over) return;
    finished.current = true;
    onDone({ right: turns.filter((turn) => turn.right).length, answered: turns.length });
  }, [onDone, over, turns]);

  const answer = useCallback((said: boolean) => {
    if (finished.current || !entry || !prompt || Date.now() >= deadline) return;
    if (Date.now() - shownAt.current < MIN_GAP_MS) return;
    const card = entry.card;
    const right = said === prompt.truth;
    onAnswer({ itemId: card.id, shownCardId: prompt.cardId, answer: said });
    record(card, right ? 'good' : 'again', Date.now() - shownAt.current);
    setTurns((list) => [...list, { seq: list.length + 1, card, shown: prompt.translation, truth: prompt.truth, said, right, back: entry.back }]);
    setQueue((list) => nextQueue(list, !right, !live));
    setKey((value) => value + 1);
    setPressed(said);
    window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => setPressed(null), PRESS_MS);
  }, [deadline, entry, live, onAnswer, prompt, record]);

  useKeys((event) => {
    const pressedKey = event.key.toLowerCase();
    if (pressedKey === 'arrowleft' || pressedKey === 'f' || event.code === 'Digit1' || event.code === 'Numpad1') { event.preventDefault(); answer(false); }
    // T (« true ») aussi, pour l'interface en anglais.
    if (pressedKey === 'arrowright' || pressedKey === 'v' || pressedKey === 't' || event.code === 'Digit2' || event.code === 'Numpad2') { event.preventDefault(); answer(true); }
  });

  const last = turns[turns.length - 1] ?? null;
  const seconds = Math.ceil(remaining / 1000);
  const low = remaining <= LOW_MS && !over;
  const lastWord = last ? cardHeadword(last.card) : '';
  return (
    <div className={`cg-speed is-playing${low ? ' is-low' : ''}`}>
      <div className="cg-bar">
        <p className="cg-stats">
          {/* « point(s) » s'écrit de même en anglais ; seul, le mot prendrait le sens de « point d'une liste ». */}
          <span className="cg-stat"><strong>{tally.points}</strong>{' '}<span translate="no">{pointWord(tally.points)}</span></span>
          <span className="cg-stat"><strong>{tally.right}</strong>{' '}<span>{tally.right > 1 ? 'justes' : 'juste'}</span></span>
          <span className="cg-stat"><strong>{tally.wrong}</strong>{' '}<span>{tally.wrong > 1 ? 'erreurs' : 'erreur'}</span></span>
        </p>
        <span className="cg-speed-meters">
          <span className={`cg-pill${tally.streak >= 3 ? ' is-hot' : ''}`} title="Bonnes réponses d’affilée">
            <Flame size={16} aria-hidden="true" /><strong>{tally.streak}</strong><span className="cg-pill-text">d’affilée</span>
          </span>
          {!live && (
            <span className={`cg-pill cg-speed-clock${low ? ' is-low' : ''}`} role="timer" aria-label={`${seconds} secondes restantes`}>
              <Timer size={16} aria-hidden="true" /><strong>{seconds}</strong> s
            </span>
          )}
        </span>
      </div>
      {!live && <div className="cg-track" aria-hidden="true"><span style={{ width: `${(remaining / (SPEED_SECONDS * 1000)) * 100}%` }} /></div>}
      <div className={`cg-speed-card${entry?.back && !over ? ' is-again' : ''}`}>
        {entry?.back && !over && <span className="cg-again">Deuxième chance · +5</span>}
        {over ? <strong className="cg-speed-over">{remaining <= 0 ? 'Temps écoulé' : 'Toutes les cartes sont passées'}</strong> : current && prompt && (
          <>
            <p className="cg-speed-de" lang="de" translate="no"><Article article={current.article} />{current.article ? ' ' : ''}<strong>{current.word}</strong></p>
            <span className="cg-speed-equals" aria-hidden="true">=</span>
            <p className="cg-speed-fr">{prompt.translation}</p>
          </>
        )}
      </div>
      <p className="cg-verdict" aria-hidden="true">
        {last ? (
          <span key={last.seq} className={`cg-verdict-chip ${last.right ? 'is-right' : 'is-wrong'}`}>
            {last.right ? <Check size={16} strokeWidth={2.5} /> : <X size={16} strokeWidth={2.5} />}
            <span>
              {!last.right && (last.truth ? 'C’était vrai : ' : 'Mauvaise réponse : ')}
              <span lang="de" translate="no" className="cg-verdict-de">{lastWord}</span>
              {last.right && !last.truth ? ` ≠ ${last.shown}` : ` = ${last.truth ? last.shown : last.card.translation}`}
            </span>
            <span className="cg-points">{last.back ? (last.right ? 'retrouvé · +5' : '0') : last.right ? '+10' : '−5'}</span>
          </span>
        ) : <span className="cg-rule">+10 par bonne réponse · −5 par erreur</span>}
      </p>
      <div className="cg-speed-choices" role="group" aria-label="Vrai ou faux ?">
        <button type="button" className={`cg-speed-choice is-no${pressed === false ? ' is-pressed' : ''}`} onClick={() => answer(false)} disabled={over}
          aria-keyshortcuts="ArrowLeft F 1">
          <X size={22} strokeWidth={2.5} aria-hidden="true" /><span>Faux</span><kbd aria-hidden="true">←</kbd>
        </button>
        <button type="button" className={`cg-speed-choice is-yes${pressed === true ? ' is-pressed' : ''}`} onClick={() => answer(true)} disabled={over}
          aria-keyshortcuts="ArrowRight V T 2">
          <Check size={22} strokeWidth={2.5} aria-hidden="true" /><span>Vrai</span><kbd aria-hidden="true">→</kbd>
        </button>
      </div>
      <p className="gm-hint cg-keys">Clavier : ←, F ou 1 pour Faux · →, V ou 2 pour Vrai.</p>
      <p className="sr-only" aria-live="polite">
        <Fragment key={key}>
          {last && (last.right ? 'Juste. ' : <>Mauvaise réponse : <span lang="de">{lastWord}</span>{` veut dire « ${last.card.translation} ». `}</>)}
          {!over && current && prompt && <>{entry?.back && 'Deuxième chance : '}<span lang="de">{cardHeadword(current)}</span>{` : « ${prompt.translation} » ? Vrai ou faux.`}</>}
          {over && (remaining <= 0 ? 'Temps écoulé.' : 'Toutes les cartes sont passées.')}
        </Fragment>
      </p>
    </div>
  );
}
