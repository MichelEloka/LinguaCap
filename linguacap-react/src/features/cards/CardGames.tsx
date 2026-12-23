/**
 * Jeux de cartes (EVO-068) : séances des quatre jeux (Relier les mots, Écrire le mot, Écoute, Contre-la-montre). Les
 * cartes sont celles du jour ; chaque réponse est enregistrée comme une révision (POST …/review, idempotent par
 * `clientId`, un nouvel essai si l'envoi échoue) et une carte manquée revient une fois en fin de jeu.
 * Règles (faces exercées, corrections, intrus) : card-games.ts.
 *
 * EVO-154 : les jeux se jouent depuis « Jeux » (page de chaque jeu : solo, défi, partie rapide) ; leurs plateaux
 * (`cardGameBoards`) servent aussi aux parties en direct (`live` : mots du niveau, pas de carte qui revient, chrono commun).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight, Check, CircleHelp, Ear, Headphones, Keyboard, Layers, Link2, RotateCw, Timer, Trophy, Volume2, X, Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useToast } from '../../design/kit';
import { useFocusMode } from '../exchanges/focus';
import { requestApi } from '../../integration/api';
import { isOfflineQueued } from '../../integration/offline';
import {
  cardHeadword, cardLimits, isCardReadable, notifyCardsChanged,
  type CardGrade, type CardReviewResult, type CardsDeck, type CardsSummary, type ReviewCard,
} from '../../integration/cards';
import { useSegmentAudio } from './card-media';
import { finishRound, notifyGamesChanged, startRound, type GameAnswer, type GameResult } from '../../integration/games';
import { RoundScore } from '../games/RoundScore';
import {
  checkTyped, gameCards, gameUnavailable, listeningChoices, nextPairsRound, roundGameOf, shuffle, speedPrompt, SPEED_SECONDS, translationKey,
  type CardGame, type TypedResult,
} from './card-games';
import { errorText, plural } from './cards-data';
import { newClientId, SessionRecap, totalsOf, type Answer, type SessionTotals } from './CardSession';
import { Article, GermanWord } from './Flashcard';
import './cards.css';

type PlayableGame = Exclude<CardGame, 'classic'>;

export const gameInfo: Record<CardGame, { label: string; description: string; start: string; icon: LucideIcon }> = {
  classic: { label: 'Cartes', description: 'Retournez chaque carte, puis notez-vous franchement.', start: 'Commencer la révision', icon: Layers },
  pairs: { label: 'Relier les mots', description: 'Toutes les cartes sont visibles : reliez chaque mot allemand à sa traduction, cinq par manche.', start: 'Relier les mots', icon: Link2 },
  typing: { label: 'Écrire le mot', description: 'Lisez la traduction et écrivez le mot allemand, avec son article pour un nom.', start: 'Écrire les mots', icon: Keyboard },
  listening: { label: 'Écoute', description: 'Écoutez le mot allemand et choisissez sa traduction parmi quatre.', start: 'Écouter les mots', icon: Headphones },
  speed: { label: 'Contre-la-montre', description: `Vrai ou faux : le mot et la traduction vont-ils ensemble ? Le plus de bonnes réponses en ${SPEED_SECONDS} secondes.`, start: 'Lancer le chrono', icon: Timer },
};

// ---------------------------------------------------------------------------------------------------------------------
// Voix : son du lexique si la carte en a un, sinon voix allemande du navigateur
// ---------------------------------------------------------------------------------------------------------------------

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
export const canHear = (card: ReviewCard) => Boolean(card.audio?.url) || canSpeak();

function speakGerman(text: string) {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'de-DE';
  utterance.rate = .9;
  const voice = synth.getVoices().find((item) => item.lang?.toLowerCase().startsWith('de'));
  if (voice) utterance.voice = voice;
  synth.speak(utterance);
}

/** Lecture d'un mot : segment du son du module, voix du navigateur si le son manque ou ne se lit pas. */
function useWordVoice() {
  const toast = useToast();
  const fallback = useRef<ReviewCard | null>(null);
  const segment = useSegmentAudio(useCallback(() => {
    const card = fallback.current;
    if (card && canSpeak()) speakGerman(cardHeadword(card));
    else toast('Le son n’a pas pu être lu. Réessayez dans un instant.', 'warning');
  }, [toast]));
  const say = useCallback((card: ReviewCard) => {
    fallback.current = card;
    if (card.audio?.url) segment.play(`${card.id}:game`, card.audio, false);
    else speakGerman(cardHeadword(card));
  }, [segment]);
  const stop = useCallback(() => { segment.stop(); if (canSpeak()) window.speechSynthesis.cancel(); }, [segment]);
  return { say, stop, playing: segment.playing };
}

// ---------------------------------------------------------------------------------------------------------------------
// Choix du jeu (bandeau « Cartes du jour »)
// ---------------------------------------------------------------------------------------------------------------------

export function GamePicker({ value, onChange, cards }: { value: CardGame; onChange: (game: CardGame) => void; cards: readonly ReviewCard[] }) {
  const reasons = useMemo(() => Object.fromEntries((Object.keys(gameInfo) as CardGame[]).map((game) => [game, gameUnavailable(game, cards, canHear)])) as Record<CardGame, string | null>, [cards]);
  const fitting = value === 'classic' ? cards.length : gameCards(cards, value, canHear).length;
  return (
    <div className="rc-games">
      <div className="rc-game-list" role="radiogroup" aria-label="Jeu">
        {(Object.keys(gameInfo) as CardGame[]).map((game) => {
          const { label, icon: Icon } = gameInfo[game];
          const reason = reasons[game];
          return (
            <button key={game} type="button" role="radio" aria-checked={value === game} className={`rc-game${reason ? ' is-off' : ''}`}
              onClick={() => onChange(game)} title={reason ?? gameInfo[game].description}>
              <Icon size={16} aria-hidden="true" /> {label}
            </button>
          );
        })}
      </div>
      <p className="rc-game-note" aria-live="polite">
        {reasons[value] ?? gameInfo[value].description}
        {!reasons[value] && value !== 'classic' && fitting < cards.length
          ? ` ${plural(fitting, 'carte')} sur ${cards.length} pour ce jeu ; les autres faces se révisent avec « Cartes ».` : ''}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Enregistrement des réponses
// ---------------------------------------------------------------------------------------------------------------------

type RecordAnswer = (card: ReviewCard, grade: CardGrade, ms: number) => void;

function useReviewLog(token: string, initial: CardsSummary) {
  const toast = useToast();
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [pending, setPending] = useState(0);
  const [summary, setSummary] = useState(initial);
  const record = useCallback<RecordAnswer>((card, grade, ms) => {
    const clientId = newClientId();
    const durationMs = Math.min(cardLimits.maxDurationMs, Math.max(0, Math.round(ms)));
    setAnswers((list) => [...list, { clientId, cardId: card.id, grade, ms: durationMs, wasNew: card.state === 'new' }]);
    setPending((value) => value + 1);
    const attempt = async (retry: number): Promise<void> => {
      try {
        const result = await requestApi<CardReviewResult>(`/learning/cards/${encodeURIComponent(card.id)}/review`, token, {
          method: 'POST', body: { grade, durationMs, context: 'deck', sessionId: null, clientId }, offline: { label: 'Révision de carte' },
        });
        setSummary(result.summary);
        notifyCardsChanged();
      } catch (error) {
        // Hors ligne (EVO-067) : gardée sur l'appareil, envoyée au retour d'Internet.
        if (isOfflineQueued(error)) return;
        if (retry === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return attempt(1);
        }
        toast(`La réponse sur « ${cardHeadword(card)} » n’a pas été enregistrée (${errorText(error)}).`, 'warning');
        setAnswers((list) => list.filter((answer) => answer.clientId !== clientId));
      }
    };
    void attempt(0).finally(() => setPending((value) => value - 1));
  }, [toast, token]);
  return { answers, pending, summary, setSummary, record };
}

/** File d'un jeu : une carte manquée revient une seule fois, en fin de file (jamais en direct : `retry` faux). */
function useQueue(cards: readonly ReviewCard[], retry = true) {
  const [queue, setQueue] = useState<ReviewCard[]>(() => [...cards]);
  const [key, setKey] = useState(0);
  const requeued = useRef(new Set<string>());
  const advance = useCallback((card: ReviewCard, missed: boolean) => {
    setQueue((list) => {
      const rest = list.filter((item, index) => index !== 0 || item.id !== card.id);
      if (retry && missed && !requeued.current.has(card.id)) { requeued.current.add(card.id); return [...rest, card]; }
      return rest;
    });
    setKey((value) => value + 1);
  }, [retry]);
  return { current: queue[0] ?? null, left: queue.length, advance, key };
}

const missed = (grade: CardGrade) => grade === 'again';

/**
 * onAnswer : réponse de la manche notée par le serveur (lot B) ; onBegin : début réel d'un jeu chronométré (la manche
 * s'ouvre alors, pour que ses 60 secondes commencent au départ). EVO-154, partie en direct : `live` (une carte manquée
 * ne revient pas) et, pour Contre-la-montre, `deadline` (fin commune de la course, horloge de l'appareil : pas de
 * bouton « Partir »).
 */
export interface GameProps {
  cards: ReviewCard[]; pool: ReviewCard[]; record: RecordAnswer; onDone: (score?: SpeedScore) => void; onProgress: (done: number, left: number) => void;
  onAnswer: (answer: Omit<GameAnswer, 'atMs'>) => void; onBegin?: () => void; live?: boolean; deadline?: number;
}
interface SpeedScore { right: number; answered: number }

/** Raccourcis clavier d'un jeu, inactifs dans un champ de saisie (sauf `inFields`) et dans une fenêtre. */
function useKeys(handler: (event: KeyboardEvent) => void, enabled = true, inFields = false) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('dialog')) return;
      if (!inFields && target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      latest.current(event);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, inFields]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Paires
// ---------------------------------------------------------------------------------------------------------------------

interface PairsRound { cards: ReviewCard[]; left: ReviewCard[]; right: ReviewCard[]; rest: ReviewCard[]; number: number }

function newRound(queue: readonly ReviewCard[], number: number): PairsRound {
  const { round, rest } = nextPairsRound(queue);
  return { cards: round, left: shuffle(round), right: shuffle(round), rest, number };
}

function PairsGame({ cards, record, onDone, onProgress, onAnswer }: GameProps) {
  const voice = useWordVoice();
  const total = cards.length;
  const rounds = useRef(0);
  const [round, setRound] = useState<PairsRound>(() => newRound(cards, 1));
  const [picked, setPicked] = useState<{ side: 'de' | 'fr'; id: string } | null>(null);
  const [matched, setMatched] = useState<string[]>([]);
  const [wrong, setWrong] = useState<{ de: string; fr: string } | null>(null);
  const [message, setMessage] = useState('');
  const misses = useRef(new Map<string, number>());
  const answered = useRef(new Set<string>());
  const lastMatch = useRef(Date.now());
  if (!rounds.current) rounds.current = Math.max(1, Math.ceil(total / 5));

  useEffect(() => { onProgress(total - round.rest.length - round.cards.length + matched.length, round.rest.length + round.cards.length - matched.length); },
    [matched.length, onProgress, round, total]);

  useEffect(() => {
    if (!round.cards.length || matched.length < round.cards.length) return;
    const timer = window.setTimeout(() => {
      if (!round.rest.length) { onDone(); return; }
      setMatched([]);
      setPicked(null);
      lastMatch.current = Date.now();
      setRound((value) => newRound(value.rest, value.number + 1));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [matched.length, onDone, round]);

  function pick(side: 'de' | 'fr', id: string) {
    if (wrong || matched.includes(id)) return;
    if (side === 'de') { const card = round.cards.find((item) => item.id === id); if (card) voice.say(card); }
    if (!picked || picked.side === side) { setPicked(picked?.id === id && picked.side === side ? null : { side, id }); return; }
    const de = side === 'de' ? id : picked.id;
    const fr = side === 'fr' ? id : picked.id;
    setPicked(null);
    // Manche notée : la première association tentée pour chaque mot (le serveur compare les deux cartes).
    if (!answered.current.has(de)) { answered.current.add(de); onAnswer({ itemId: de, answer: fr }); }
    if (de === fr) {
      const card = round.cards.find((item) => item.id === de) as ReviewCard;
      const grade: CardGrade = misses.current.get(de) ? 'again' : 'good';
      record(card, grade, Date.now() - lastMatch.current);
      lastMatch.current = Date.now();
      setMatched((list) => [...list, de]);
      setMessage(`Bonne paire : ${cardHeadword(card)}, ${card.translation}.`);
      return;
    }
    for (const miss of [de, fr]) misses.current.set(miss, (misses.current.get(miss) ?? 0) + 1);
    setWrong({ de, fr });
    setMessage('Ces deux-là ne vont pas ensemble. Réessayez.');
    window.setTimeout(() => setWrong(null), 650);
  }

  const done = round.cards.length > 0 && matched.length === round.cards.length;
  const state = (side: 'de' | 'fr', id: string) => matched.includes(id) ? ' is-matched'
    : wrong && wrong[side] === id ? ' is-wrong' : picked?.side === side && picked.id === id ? ' is-picked' : '';
  return (
    <div className="rc-game-stage" key={round.number}>
      <p className="rc-game-round">Manche {round.number} sur {Math.max(round.number, rounds.current)} · {done ? 'Toutes les paires sont trouvées !' : 'Touchez un mot, puis sa traduction.'}</p>
      <div className="rc-pairs" role="group" aria-label="Associez chaque mot allemand à sa traduction">
        <ul className="rc-pairs-col" aria-label="Mots allemands">
          {round.left.map((card) => (
            <li key={card.id}>
              <button type="button" className={`rc-pair is-de${state('de', card.id)}`} onClick={() => pick('de', card.id)}
                aria-pressed={picked?.side === 'de' && picked.id === card.id} disabled={matched.includes(card.id)} lang="de">
                <Article article={card.article} />{card.article ? ' ' : ''}<span>{card.word}</span>
                {matched.includes(card.id) && <Check size={16} aria-label="trouvée" />}
              </button>
            </li>
          ))}
        </ul>
        <ul className="rc-pairs-col" aria-label="Traductions">
          {round.right.map((card) => (
            <li key={card.id}>
              <button type="button" className={`rc-pair is-fr${state('fr', card.id)}`} onClick={() => pick('fr', card.id)}
                aria-pressed={picked?.side === 'fr' && picked.id === card.id} disabled={matched.includes(card.id)}>
                <span>{card.translation}</span>
                {matched.includes(card.id) && <Check size={16} aria-label="trouvée" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p className="sr-only" aria-live="polite">{message}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Écrire le mot
// ---------------------------------------------------------------------------------------------------------------------

const SPECIAL_LETTERS = ['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü'];

function TypingGame({ cards, record, onDone, onProgress, onAnswer, live = false }: GameProps) {
  const voice = useWordVoice();
  const { current, left, advance, key } = useQueue(cards, !live);
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<TypedResult | null>(null);
  const [answered, setAnswered] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const shownAt = useRef(Date.now());

  useEffect(() => { onProgress(answered, left - (result ? 1 : 0)); }, [answered, left, onProgress, result]);
  useEffect(() => {
    if (!current) { onDone(); return; }
    shownAt.current = Date.now();
    setTyped('');
    setResult(null);
    window.setTimeout(() => input.current?.focus({ preventScroll: true }), 0);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  function submit(skip = false) {
    if (!current || result) return;
    const outcome = skip ? checkTyped(current, '') : checkTyped(current, typed);
    if (!skip && outcome.verdict === 'skipped') { input.current?.focus(); return; }
    setResult(outcome);
    setAnswered((value) => value + 1);
    onAnswer({ itemId: current.id, answer: skip ? '' : typed });
    record(current, outcome.grade, Date.now() - shownAt.current);
    voice.say(current);
    window.setTimeout(() => next.current?.focus({ preventScroll: true }), 0);
  }

  function proceed() {
    if (!current || !result) return;
    voice.stop();
    advance(current, missed(result.grade));
  }

  function insert(letter: string) {
    const field = input.current;
    if (!field || result) return;
    const start = field.selectionStart ?? typed.length;
    const end = field.selectionEnd ?? typed.length;
    const value = typed.slice(0, start) + letter + typed.slice(end);
    setTyped(value);
    window.setTimeout(() => { field.focus(); field.setSelectionRange(start + letter.length, start + letter.length); }, 0);
  }

  // Entrée hors du formulaire (après un clic ailleurs) passe aussi au mot suivant ; dans le formulaire, il s'en charge.
  useKeys((event) => {
    if (event.key === 'Enter' && result && !(event.target as HTMLElement | null)?.closest('form, button, a')) { event.preventDefault(); proceed(); }
  }, Boolean(result));

  if (!current) return null;
  const noun = Boolean(current.article);
  const tone = result ? (result.verdict === 'exact' ? 'is-right' : result.verdict === 'close' ? 'is-close' : 'is-wrong') : '';
  return (
    <div className="rc-game-stage" key={key}>
      <form className={`rc-type ${tone}`} onSubmit={(event) => { event.preventDefault(); if (result) proceed(); else submit(); }}>
        <p className="rc-prompt">Comment dit-on en allemand ?</p>
        <p className="rc-translation is-lg">{current.translation}</p>
        {noun && <p className="rc-pos">Nom · écrivez-le avec son article (der, die ou das)</p>}
        <label className="sr-only" htmlFor="rc-type-input">Votre réponse en allemand</label>
        <input id="rc-type-input" ref={input} className="rc-type-input" value={typed} onChange={(event) => setTyped(event.target.value)}
          lang="de" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} readOnly={Boolean(result)}
          placeholder={noun ? 'der, die ou das + mot' : 'Mot allemand'} aria-describedby={result ? 'rc-type-verdict' : undefined} />
        {!result && (
          <div className="rc-letters" role="group" aria-label="Lettres allemandes">
            {SPECIAL_LETTERS.map((letter) => (
              <button key={letter} type="button" className="rc-letter" onClick={() => insert(letter)} aria-label={`Insérer ${letter}`}>{letter}</button>
            ))}
          </div>
        )}
        {result && (
          <div className="rc-type-result" id="rc-type-verdict" role="status">
            <p className={`rc-verdict ${result.verdict === 'exact' ? 'is-right' : 'is-wrong'}`}>
              {result.verdict === 'exact' ? <><Check size={18} aria-hidden="true" /> Exact !</>
                : result.verdict === 'close' ? <><CircleHelp size={18} aria-hidden="true" /> Presque</>
                : result.verdict === 'skipped' ? <><Ear size={18} aria-hidden="true" /> La réponse était</>
                : <><X size={18} aria-hidden="true" /> Pas tout à fait</>}
            </p>
            <GermanWord card={current} size="md" plural />
            {result.note && <p className="rc-type-note">{result.note}</p>}
            {current.example && <p className="rc-example" lang="de">{current.example}</p>}
          </div>
        )}
        <div className="rc-actions">
          {result ? (
            <button ref={next} type="submit" className="btn btn-primary btn-lg btn-block">Mot suivant <ArrowRight size={18} aria-hidden="true" /></button>
          ) : (
            <>
              <button type="submit" className="btn btn-primary btn-lg rc-type-check" disabled={!typed.trim()}><Check size={18} aria-hidden="true" /> Vérifier</button>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => submit(true)}>Je ne sais pas</button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Écoute
// ---------------------------------------------------------------------------------------------------------------------

function ListeningGame({ cards, pool, record, onDone, onProgress, onAnswer, live = false }: GameProps) {
  const voice = useWordVoice();
  const { current, left, advance, key } = useQueue(cards, !live);
  const [chosen, setChosen] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);
  const shownAt = useRef(Date.now());
  const next = useRef<HTMLButtonElement>(null);
  const choices = useMemo(() => (current ? listeningChoices(current, pool) : []), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onProgress(answered, left - (chosen !== null ? 1 : 0)); }, [answered, chosen, left, onProgress]);
  useEffect(() => {
    if (!current) { onDone(); return; }
    shownAt.current = Date.now();
    setChosen(null);
    voice.say(current);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const right = current ? translationKey(current) : '';
  function choose(choice: string) {
    if (!current || chosen !== null) return;
    setChosen(choice);
    setAnswered((value) => value + 1);
    onAnswer({ itemId: current.id, answer: choice });
    record(current, translationKey({ translation: choice }) === right ? 'good' : 'again', Date.now() - shownAt.current);
    window.setTimeout(() => next.current?.focus({ preventScroll: true }), 0);
  }
  function proceed() {
    if (!current || chosen === null) return;
    voice.stop();
    advance(current, translationKey({ translation: chosen }) !== right);
  }

  useKeys((event) => {
    if (!current) return;
    const digit = Number(event.key);
    if (chosen === null && Number.isInteger(digit) && digit >= 1 && digit <= choices.length) { event.preventDefault(); choose(choices[digit - 1]); return; }
    if (event.key === ' ' && !(event.target as HTMLElement | null)?.closest('button')) { event.preventDefault(); voice.say(current); return; }
    if (event.key === 'Enter' && chosen !== null && !(event.target as HTMLElement | null)?.closest('button')) { event.preventDefault(); proceed(); }
  });

  if (!current) return null;
  const success = chosen !== null && translationKey({ translation: chosen }) === right;
  return (
    <div className="rc-game-stage" key={key}>
      <div className={`rc-listen${chosen === null ? '' : success ? ' is-right' : ' is-wrong'}`}>
        <p className="rc-prompt">Écoutez, puis choisissez la traduction</p>
        <button type="button" className={`rc-listen-play${voice.playing ? ' is-playing' : ''}`} onClick={() => voice.say(current)} aria-label="Réécouter le mot">
          <Volume2 size={34} aria-hidden="true" />
        </button>
        {chosen !== null && <GermanWord card={current} size="md" />}
        <div className="rc-choices" role="group" aria-label="Traductions proposées">
          {choices.map((choice, index) => {
            const isRight = translationKey({ translation: choice }) === right;
            const state = chosen === null ? '' : isRight ? ' is-right' : choice === chosen ? ' is-wrong' : ' is-faded';
            return (
              <button key={choice} type="button" className={`rc-choice${state}`} onClick={() => choose(choice)} disabled={chosen !== null && !isRight && choice !== chosen}
                aria-keyshortcuts={String(index + 1)}>
                <kbd aria-hidden="true">{index + 1}</kbd><span>{choice}</span>
                {chosen !== null && isRight && <Check size={17} aria-label="bonne réponse" />}
                {chosen === choice && !isRight && <X size={17} aria-label="votre réponse" />}
              </button>
            );
          })}
        </div>
        <p className="sr-only" role="status">{chosen === null ? '' : success ? 'Bonne réponse.' : `La bonne réponse était : ${current.translation}.`}</p>
      </div>
      <div className="rc-actions">
        {chosen === null
          ? <p className="rc-actions-hint">Espace : réécouter · 1 à {choices.length} : choisir</p>
          : <button ref={next} type="button" className="btn btn-primary btn-lg btn-block" onClick={proceed}>Mot suivant <ArrowRight size={18} aria-hidden="true" /></button>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Contre-la-montre
// ---------------------------------------------------------------------------------------------------------------------

function SpeedGame({ cards, pool, record, onDone, onProgress, onAnswer, onBegin, live = false, deadline: shared }: GameProps) {
  const { current, left, advance, key } = useQueue(cards, !live);
  const [phase, setPhase] = useState<'ready' | 'running'>(shared ? 'running' : 'ready');
  const [deadline, setDeadline] = useState(shared ?? 0);
  const [now, setNow] = useState(Date.now());
  const [score, setScore] = useState<SpeedScore>({ right: 0, answered: 0 });
  const [flash, setFlash] = useState<'right' | 'wrong' | null>(null);
  const [combo, setCombo] = useState(0);
  const shownAt = useRef(Date.now());
  const finished = useRef(false);
  const prompt = useMemo(() => (current ? speedPrompt(current, pool) : null), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const remaining = phase === 'running' ? Math.max(0, deadline - now) : SPEED_SECONDS * 1000;

  useEffect(() => { onProgress(score.answered, left); }, [left, onProgress, score.answered]);
  useEffect(() => { shownAt.current = Date.now(); }, [key]);
  useEffect(() => {
    if (phase !== 'running') return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [phase]);
  useEffect(() => {
    if (phase !== 'running' || finished.current) return;
    if (remaining <= 0 || !current) { finished.current = true; onDone(score); }
  }, [current, onDone, phase, remaining, score]);

  function start() {
    onBegin?.();
    setDeadline(Date.now() + SPEED_SECONDS * 1000);
    setNow(Date.now());
    setPhase('running');
    shownAt.current = Date.now();
  }
  function answer(said: boolean) {
    if (phase !== 'running' || !current || !prompt || flash || remaining <= 0) return;
    const right = said === prompt.truth;
    onAnswer({ itemId: current.id, shownCardId: prompt.cardId, answer: said });
    record(current, right ? 'good' : 'again', Date.now() - shownAt.current);
    setScore((value) => ({ right: value.right + (right ? 1 : 0), answered: value.answered + 1 }));
    setCombo((value) => (right ? value + 1 : 0));
    setFlash(right ? 'right' : 'wrong');
    window.setTimeout(() => { setFlash(null); advance(current, !right); }, right ? 260 : 700);
  }

  useKeys((event) => {
    if (phase === 'ready') { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); start(); } return; }
    const pressed = event.key.toLowerCase();
    if (pressed === 'arrowleft' || pressed === 'f') { event.preventDefault(); answer(false); }
    if (pressed === 'arrowright' || pressed === 'v') { event.preventDefault(); answer(true); }
  });

  if (phase === 'ready') {
    return (
      <div className="rc-game-stage">
        <div className="rc-speed-ready">
          <span className="rc-speed-icon" aria-hidden="true"><Zap size={30} /></span>
          <h2>{SPEED_SECONDS} secondes, {plural(cards.length, 'mot')}</h2>
          <p>Un mot allemand et une traduction s’affichent : répondez « Vrai » s’ils vont ensemble, « Faux » sinon. Chaque bonne réponse compte comme une révision.</p>
          <p className="rc-actions-hint">Clavier : ← ou F pour Faux, → ou V pour Vrai.</p>
          <button type="button" className="btn btn-primary btn-lg" onClick={start}><Timer size={18} aria-hidden="true" /> Partir</button>
        </div>
      </div>
    );
  }
  if (!current || !prompt) return null;
  const seconds = Math.ceil(remaining / 1000);
  return (
    <div className="rc-game-stage">
      <div className="rc-speed-head">
        <span className={`rc-speed-clock${seconds <= 10 ? ' is-low' : ''}`} role="timer" aria-label={`${seconds} secondes restantes`}>
          <Timer size={17} aria-hidden="true" /> {seconds} s
        </span>
        <span className="rc-speed-score" aria-live="polite"><Trophy size={16} aria-hidden="true" /> {score.right} <small>/ {score.answered}</small></span>
        {combo >= 3 && <span className="rc-speed-combo">Série de {combo} !</span>}
      </div>
      <div className="rc-speed-track" aria-hidden="true"><span style={{ width: `${(remaining / (SPEED_SECONDS * 1000)) * 100}%` }} /></div>
      <div className={`rc-speed-card${flash ? ` is-${flash}` : ''}`} key={key}>
        <GermanWord card={current} size="lg" />
        <span className="rc-speed-equals" aria-hidden="true">=</span>
        <p className="rc-translation is-lg">{prompt.translation}</p>
        {flash === 'wrong' && <p className="rc-speed-fix">{prompt.truth ? 'C’était vrai.' : `Non : ${current.translation}.`}</p>}
      </div>
      <div className="rc-speed-buttons" role="group" aria-label="Vrai ou faux ?">
        <button type="button" className="btn btn-lg rc-speed-no" onClick={() => answer(false)} aria-keyshortcuts="ArrowLeft F"><X size={20} aria-hidden="true" /> Faux</button>
        <button type="button" className="btn btn-lg rc-speed-yes" onClick={() => answer(true)} aria-keyshortcuts="ArrowRight V"><Check size={20} aria-hidden="true" /> Vrai</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Séance d'un jeu
// ---------------------------------------------------------------------------------------------------------------------

const games: Record<PlayableGame, (props: GameProps) => ReactNode> = {
  pairs: PairsGame, typing: TypingGame, listening: ListeningGame, speed: SpeedGame,
};
/** Plateaux des jeux de cartes par jeu noté du serveur (parties en direct, EVO-154). */
export const cardGameBoards: Record<'match' | 'typing' | 'listening' | 'speed', (props: GameProps) => ReactNode> = {
  match: PairsGame, typing: TypingGame, listening: ListeningGame, speed: SpeedGame,
};

/**
 * Manche notée d'un jeu de cartes (lot B) : ouverte au début du jeu avec les cartes du jeu (2 à 50), réponses envoyées à
 * la fin, score recalculé par le serveur. Si elle ne s'ouvre pas (hors ligne, service indisponible), le jeu continue sans
 * score : les révisions restent enregistrées.
 */
function useCardRound(token: string, game: PlayableGame, challengeId: string | null) {
  const [result, setResult] = useState<GameResult | null>(null);
  const round = useRef<{ id: string | null; startedAt: number; answers: GameAnswer[]; opening: Promise<void> | null }>({ id: null, startedAt: 0, answers: [], opening: null });
  const begin = useCallback((cards: readonly ReviewCard[]) => {
    const ids = [...new Set(cards.map((card) => card.id))].slice(0, 50);
    if (ids.length < (game === 'pairs' ? 3 : 2) || round.current.opening) return;
    round.current = { id: null, startedAt: Date.now(), answers: [], opening: null };
    const current = round.current;
    current.opening = startRound(token, roundGameOf[game], { clientId: newClientId(), challengeId, cardIds: ids })
      .then((opened) => { current.id = opened.id; }, () => { current.id = null; });
  }, [challengeId, game, token]);
  const answer = useCallback((value: Omit<GameAnswer, 'atMs'>) => {
    if (!round.current.opening) return;
    round.current.answers.push({ ...value, atMs: Math.max(0, Date.now() - round.current.startedAt) });
  }, []);
  const finish = useCallback(async () => {
    const current = round.current;
    if (!current.opening) return;
    await current.opening;
    round.current = { id: null, startedAt: 0, answers: [], opening: null };
    if (!current.id) return;
    try {
      const done = await finishRound(token, current.id, { answers: current.answers, durationMs: Date.now() - current.startedAt, clientId: newClientId() });
      setResult(done);
      notifyGamesChanged();
    } catch { /* score indisponible : les révisions sont enregistrées */ }
  }, [token]);
  return { result, setResult, begin, answer, finish };
}

export function CardGameSession({ game, token, deck, loadMore, onClose, challengeId = null }: {
  game: PlayableGame; token: string; deck: CardsDeck;
  onClose: (summary: CardsSummary, totals: SessionTotals) => void;
  loadMore?: () => Promise<CardsDeck>;
  /** Défi relevé (lot B, `?defi=` de « Mes cartes ») : la manche compte pour lui. */
  challengeId?: string | null;
}) {
  const toast = useToast();
  const log = useReviewLog(token, deck.summary);
  const scored = useCardRound(token, game, challengeId);
  const [round, setRound] = useState(() => ({ key: 0, pool: deck.cards.filter(isCardReadable), cards: gameCards(deck.cards, game, canHear) }));
  const [ended, setEnded] = useState(false);
  const [speed, setSpeed] = useState<SpeedScore | null>(null);
  const [progress, setProgress] = useState({ done: 0, left: round.cards.length });
  const [loadingMore, setLoadingMore] = useState(false);
  const onProgress = useCallback((done: number, left: number) => setProgress((value) => (value.done === done && value.left === left ? value : { done, left })), []);
  const onDone = useCallback((score?: SpeedScore) => { if (score) setSpeed(score); setEnded(true); }, []);
  const { begin, finish } = scored;
  // EVO-146 : partie en cours, notifications retenues jusqu'au bilan.
  useFocusMode('partie', !ended);
  // Jeux sans chrono : la manche s'ouvre avec la séance ; Contre-la-montre : au départ (« Partir »).
  useEffect(() => { if (game !== 'speed') begin(round.cards); }, [begin, game, round]);
  useEffect(() => { if (ended) void finish(); }, [ended, finish]);
  const totals = useMemo(() => totalsOf(log.answers), [log.answers]);
  const Game = games[game];

  async function more() {
    if (!loadMore) return;
    setLoadingMore(true);
    try {
      const next = await loadMore();
      log.setSummary(next.summary);
      const cards = gameCards(next.cards, game, canHear);
      if (gameUnavailable(game, next.cards, canHear)) {
        toast(`Plus de carte pour « ${gameInfo[game].label} » aujourd’hui : les autres se révisent dans « Mes cartes ».`);
        onClose(next.summary, totals);
        return;
      }
      setRound((value) => ({ key: value.key + 1, pool: next.cards.filter(isCardReadable), cards }));
      setProgress({ done: 0, left: cards.length });
      scored.setResult(null);
      setSpeed(null);
      setEnded(false);
    } catch (error) {
      toast(errorText(error), 'warning');
    } finally {
      setLoadingMore(false);
    }
  }

  if (ended) {
    if (log.pending > 0) {
      return (
        <section className="rc-session" aria-busy="true">
          <p className="rc-saving" role="status"><RotateCw size={16} aria-hidden="true" className="rc-spin" /> Enregistrement de vos réponses…</p>
        </section>
      );
    }
    const leftToday = log.summary.due + log.summary.newAvailable;
    return (
      <div className="rc-game-end">
        {scored.result && <RoundScore token={token} result={scored.result} />}
        {speed && (
          <p className="rc-speed-final" role="status">
            <Trophy size={20} aria-hidden="true" /> {plural(speed.right, 'bonne réponse', 'bonnes réponses')} sur {speed.answered} en {SPEED_SECONDS} secondes
          </p>
        )}
        <SessionRecap totals={totals} summary={log.summary} actions={(
          <>
            {loadMore && leftToday > 0 && (
              <button type="button" className="btn btn-primary btn-lg" onClick={() => void more()} disabled={loadingMore}>
                {(() => { const Icon = gameInfo[game].icon; return <Icon size={18} aria-hidden="true" />; })()} {loadingMore ? 'Chargement…' : 'Rejouer avec d’autres cartes'}
              </button>
            )}
            <button type="button" className={`btn ${loadMore && leftToday > 0 ? 'btn-ghost' : 'btn-primary'} btn-lg`} onClick={() => onClose(log.summary, totals)}>
              Revenir au jeu
            </button>
          </>
        )} />
      </div>
    );
  }

  const percent = progress.done + progress.left ? (progress.done / (progress.done + progress.left)) * 100 : 0;
  return (
    <section className={`rc-session rc-game-session is-${game}`} aria-label={`Jeu : ${gameInfo[game].label}`}>
      <header className="rc-session-head">
        {game !== 'speed' && (
          <div className="rc-meter" role="progressbar" aria-label="Avancement du jeu" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
            <span style={{ width: `${percent}%` }} />
          </div>
        )}
        <div className="rc-session-meta">
          <span className="rc-counts"><span>{progress.left} <small>{progress.left > 1 ? 'restantes' : 'restante'}</small></span></span>
          <button type="button" className="btn btn-ghost btn-sm rc-end" onClick={() => setEnded(true)}>Terminer</button>
        </div>
      </header>
      <Game key={round.key} cards={round.cards} pool={round.pool} record={log.record} onDone={onDone} onProgress={onProgress}
        onAnswer={scored.answer} onBegin={() => begin(round.cards)} />
    </section>
  );
}
