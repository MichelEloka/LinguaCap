/**
 * Écoute (EVO-068, refait à EVO-147) : le mot allemand est dit, l'élève choisit sa traduction parmi quatre.
 *
 * Plateau : compteurs (points, justes, erreurs, série) en haut ; un grand bouton « Écouter » (le mot est dit dès qu'il
 * arrive, Espace ou R le redit) et « Lentement » (L) ; quatre grandes propositions, touches 1 à 4 ; verdict bref sur une
 * ligne fixe, puis le mot écrit (article en couleur, pluriel) et « Mot suivant » (Entrée). Son du cours d'abord, sinon voix
 * allemande de l'appareil (word-sound.ts, `canSay`) ; si aucun son n'est possible (ni l'un ni l'autre, ou son illisible),
 * le plateau le dit et montre le mot écrit : la partie continue (la face « prononciation » ne se révise pas sans son).
 *
 * Traductions fausses (card-games.ts, listeningChoices) : sûres (jamais une traduction de même sens ou qui partage un mot,
 * ni celle du même mot allemand) et vraisemblables (même nature, même genre, même module), comme Contre-la-montre ; le
 * serveur recalcule le score (une traduction de même sens est juste).
 *
 * Seul, avec les cartes du jour : chaque réponse est une révision (juste → « Bien », faux → « À revoir ») ; un mot manqué
 * revient une fois en fin de partie (deuxième chance : +5 s'il est retrouvé). En direct, sur tout le niveau et au défi du
 * jour (`live`) : pas de retour ni de révision ici.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, EarOff, Flame, Snail, Volume2, X } from 'lucide-react';
import { activeLocale } from '../../i18n/locale';
import { cardHeadword, type ReviewCard } from '../../integration/cards';
import { pointWord } from '../../integration/games';
import type { LexiconAudio } from '../../integration/v4';
import { useWordSound, type SpokenItem } from '../games/word-sound';
import { listeningChoices, translationKey } from './card-games';
import { useKeys, useQueue, type GameProps } from './card-game-kit';
import { Article } from './Flashcard';
import './card-game.css';
import './listening.css';

/** Délai laissé à la voix de l'appareil pour se charger avant de montrer le mot écrit (aucun son possible). */
const VOICE_GRACE_MS = 900;

interface Turn { seq: number; card: ReviewCard; choice: string; right: boolean; back: boolean; points: number }

const spoken = (card: ReviewCard): SpokenItem => ({ id: card.id, word: card.word, article: card.article, audio: card.audio?.url ? card.audio as LexiconAudio : null });

export function ListeningGame({ cards, pool, record, onDone, onProgress, onAnswer, live = false }: GameProps) {
  const english = activeLocale() === 'en';
  const { current, back, left, advance, key } = useQueue(cards, !live);
  const [chosen, setChosen] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [waiting, setWaiting] = useState(false);
  const shownAt = useRef(Date.now());
  const next = useRef<HTMLButtonElement>(null);
  const currentId = useRef<string | null>(null);
  currentId.current = current?.id ?? null;
  const spokenItems = useMemo(() => cards.map(spoken), [cards]);
  const voice = useWordSound(spokenItems, 'listening', () => {
    const id = currentId.current;
    if (id) setFailed((set) => new Set(set).add(id));
  });
  const choices = useMemo(() => (current ? listeningChoices(current, pool, undefined, Math.random, english) : []), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const sound = current ? spoken(current) : null;
  const audible = Boolean(sound && voice.canSay(sound) && !failed.has(sound.id));
  // Sans son possible (après le délai laissé à la voix), le mot est montré écrit.
  const written = !audible && !waiting;
  const answered = turns.length;

  const tally = useMemo(() => {
    let points = 0;
    let streak = 0;
    let right = 0;
    let wrong = 0;
    for (const turn of turns) {
      points += turn.points;
      streak = turn.right ? streak + 1 : 0;
      if (!turn.back) { if (turn.right) right++; else wrong++; }
    }
    return { points, streak, right, wrong };
  }, [turns]);

  useEffect(() => { onProgress(answered, left - (chosen !== null ? 1 : 0)); }, [answered, chosen, left, onProgress]);
  useEffect(() => {
    if (!current) { onDone(); return undefined; }
    shownAt.current = Date.now();
    setChosen(null);
    const item = spoken(current);
    if (voice.canSay(item)) { setWaiting(false); voice.say(item); return undefined; }
    setWaiting(true);
    const timer = window.setTimeout(() => setWaiting(false), VOICE_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // La voix de l'appareil arrive pendant le délai : le mot est dit.
  useEffect(() => {
    if (!waiting || !audible || !current) return;
    setWaiting(false);
    voice.say(spoken(current));
  }, [audible, waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  const right = current ? translationKey(current) : '';
  const isRight = (choice: string) => translationKey({ translation: choice }) === right;

  function choose(choice: string) {
    if (!current || chosen !== null || waiting) return;
    const success = isRight(choice);
    setChosen(choice);
    setTurns((list) => [...list, { seq: list.length + 1, card: current, choice, right: success, back, points: back ? (success ? 5 : 0) : success ? 10 : 0 }]);
    onAnswer({ itemId: current.id, answer: choice });
    // Sans son, la face « prononciation » n'a pas été exercée : elle attend une vraie écoute.
    if (!(written && current.facet === 'pronunciation')) record(current, success ? 'good' : 'again', Date.now() - shownAt.current);
    window.setTimeout(() => next.current?.focus({ preventScroll: true }), 0);
  }
  function proceed() {
    if (!current || chosen === null) return;
    voice.stop();
    advance(current, !isRight(chosen));
  }
  function listen(slow = false) {
    if (sound && audible) voice.say(sound, { slow });
  }

  useKeys((event) => {
    if (!current) return;
    const digit = /^Digit([1-9])$/.exec(event.code)?.[1] ?? /^Numpad([1-9])$/.exec(event.code)?.[1] ?? (/^[1-9]$/.test(event.key) ? event.key : null);
    if (chosen === null && digit && Number(digit) <= choices.length) { event.preventDefault(); choose(choices[Number(digit) - 1]); return; }
    const onButton = Boolean((event.target as HTMLElement | null)?.closest('button, a'));
    const pressed = event.key.toLowerCase();
    if ((event.key === ' ' && !onButton) || pressed === 'r') { event.preventDefault(); listen(); return; }
    if (pressed === 'l') { event.preventDefault(); listen(true); return; }
    if (event.key === 'Enter' && chosen !== null && !onButton) { event.preventDefault(); proceed(); }
  });

  if (!current) return null;
  const last = chosen !== null ? turns[turns.length - 1] ?? null : null;
  const playing = voice.playing === `listening:${current.id}`;
  const headword = cardHeadword(current);
  return (
    <div className={`cg-listen${chosen !== null ? ' is-answered' : ''} is-playing`}>
      <div className="cg-bar">
        <p className="cg-stats">
          <span className="cg-stat"><strong>{tally.points}</strong>{' '}<span translate="no">{pointWord(tally.points)}</span></span>
          <span className="cg-stat"><strong>{tally.right}</strong>{' '}<span>{tally.right > 1 ? 'justes' : 'juste'}</span></span>
          <span className="cg-stat"><strong>{tally.wrong}</strong>{' '}<span>{tally.wrong > 1 ? 'erreurs' : 'erreur'}</span></span>
        </p>
        <span className={`cg-pill${tally.streak >= 3 ? ' is-hot' : ''}`} title="Bonnes réponses d’affilée">
          <Flame size={16} aria-hidden="true" /><strong>{tally.streak}</strong><span className="cg-pill-text">d’affilée</span>
        </span>
      </div>

      <div key={key} className={`cg-listen-card${back ? ' is-again' : ''}${written ? ' is-written' : ''}`}>
        {back && <span className="cg-again">Deuxième chance · +5</span>}
        <p className="cg-listen-ask">{written ? 'Lisez le mot, puis choisissez sa traduction' : 'Écoutez, puis choisissez la traduction'}</p>
        {written ? (
          <>
            <p className="cg-listen-nosound" role="note"><EarOff size={16} aria-hidden="true" />
              {' '}{failed.has(current.id) ? 'Le son n’a pas pu être lu : voici le mot écrit.' : 'Pas de son sur cet appareil : voici le mot écrit.'}</p>
            <p className="cg-listen-de" lang="de" translate="no"><Article article={current.article} />{current.article ? ' ' : ''}<strong>{current.word}</strong></p>
          </>
        ) : (
          <div className="cg-listen-sound">
            <button type="button" className={`cg-listen-play${playing ? ' is-playing' : ''}`} onClick={() => listen()} disabled={waiting}
              aria-label={waiting ? 'Préparation du son…' : chosen === null ? 'Réécouter le mot' : `Réécouter : ${headword}`} aria-keyshortcuts="Space R">
              <Volume2 size={40} aria-hidden="true" />
            </button>
            <button type="button" className="btn btn-outline btn-sm cg-listen-slow" onClick={() => listen(true)} disabled={waiting} aria-keyshortcuts="L">
              <Snail size={16} aria-hidden="true" /> Lentement
            </button>
          </div>
        )}
        {chosen !== null && !written && (
          <p className="cg-listen-de is-after" lang="de" translate="no"><Article article={current.article} />{current.article ? ' ' : ''}<strong>{current.word}</strong>
            {current.plural && <small><span className="sr-only">pluriel : </span><span aria-hidden="true">pl. </span>die {current.plural}</small>}</p>
        )}
        {chosen !== null && written && current.plural && (
          <p className="cg-listen-plural" lang="de" translate="no"><span className="sr-only">pluriel : </span><span aria-hidden="true">pl. </span>die {current.plural}</p>
        )}
      </div>

      <p className="cg-verdict" aria-hidden="true">
        {last ? (
          <span key={last.seq} className={`cg-verdict-chip ${last.right ? 'is-right' : 'is-wrong'}`}>
            {last.right ? <Check size={16} strokeWidth={2.5} /> : <X size={16} strokeWidth={2.5} />}
            <span>
              {last.right ? 'Juste : ' : 'Mauvaise réponse : '}
              <span lang="de" translate="no" className="cg-verdict-de">{headword}</span>
              {` = ${current.translation}`}
            </span>
            <span className="cg-points">{!last.right ? 'aucun point' : last.back ? 'retrouvé · +5' : '+10'}</span>
          </span>
        ) : <span className="cg-rule">+10 par bonne réponse</span>}
      </p>

      <div className="cg-listen-choices" role="group" aria-label="Traductions proposées">
        {choices.map((choice, index) => {
          const good = isRight(choice);
          const state = chosen === null ? '' : good ? ' is-right' : choice === chosen ? ' is-wrong' : ' is-faded';
          return (
            <button key={choice} type="button" className={`cg-listen-choice${state}`} onClick={() => choose(choice)}
              disabled={waiting || (chosen !== null && !good && choice !== chosen)} aria-keyshortcuts={String(index + 1)}
              aria-disabled={chosen !== null || undefined}>
              <kbd aria-hidden="true">{index + 1}</kbd>
              <span className="cg-listen-text">{choice}</span>
              {chosen !== null && good && <span className="cg-listen-tag"><Check size={16} strokeWidth={2.5} aria-hidden="true" /> bonne réponse</span>}
              {chosen === choice && !good && <span className="cg-listen-tag"><X size={16} strokeWidth={2.5} aria-hidden="true" /> votre choix</span>}
            </button>
          );
        })}
      </div>

      <div className="cg-listen-actions">
        {chosen !== null && (
          <button ref={next} type="button" className="btn btn-primary btn-lg cg-listen-next" onClick={proceed}>Mot suivant <ArrowRight size={18} aria-hidden="true" /></button>
        )}
      </div>
      <p className="gm-hint cg-keys">
        {chosen !== null ? 'Entrée : mot suivant.' : written ? `Clavier : 1 à ${choices.length} pour choisir.`
          : `Clavier : 1 à ${choices.length} pour choisir · Espace ou R : réécouter · L : lentement.`}
      </p>
      <p className="sr-only" aria-live="polite">
        <Fragment key={`${key}-${chosen === null ? 'asked' : 'answered'}`}>
          {last && (last.right ? 'Juste. ' : `Mauvaise réponse. La bonne réponse : ${current.translation}. `)}
          {last && <><span lang="de">{headword}</span>{'. '}</>}
          {!last && written && <>{'Pas de son : le mot est écrit. '}<span lang="de">{headword}</span>{'. '}</>}
          {!last && back && 'Deuxième chance. '}
        </Fragment>
      </p>
    </div>
  );
}
