/**
 * Écrire le mot (EVO-068, refait à EVO-147) : la traduction est montrée en grand, l'élève écrit le mot allemand. Pour un
 * nom, l'article se choisit d'un geste (der, die, das à côté du champ ; « der » tapé au début du champ y passe tout seul).
 * Tolérance de frappe partagée avec le serveur (card-games.ts `checkTyped`, contracts/typing-tolerance.json), qui
 * recalcule le score.
 *
 * Plateau : compteurs (points, justes, erreurs, série) en haut ; la carte (traduction, nature du mot) ; le champ large et
 * clair, les lettres allemandes en dessous (ä ö ü ß et majuscules : elles ne prennent pas le focus, le clavier du
 * téléphone reste ouvert) ; « Vérifier » (Entrée), « Indice » (première lettre et nombre de lettres, 5 points de moins)
 * et « Je ne sais pas ». Verdict lisible sans couleur : « Juste ! », « Presque juste » (l'écart expliqué : article,
 * majuscule, tréma, faute de frappe, lettres à corriger soulignées dans la bonne réponse et barrées dans la réponse), ou
 * « Pas tout à fait » avec la bonne réponse ; « Écouter » le mot (son du cours, sinon voix allemande de l'appareil).
 *
 * Seul, avec les cartes du jour : chaque réponse est une révision (exact → « Bien », presque ou avec l'indice →
 * « Difficile », faux → « À revoir ») ; un mot manqué revient une fois en fin de partie (deuxième chance : +5 s'il est
 * retrouvé). En direct, sur tout le niveau et au défi du jour (`live`) : pas de retour ni de révision ici.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, EqualApproximately, Flame, Lightbulb, Volume2, X } from 'lucide-react';
import { cardHeadword, type CardGrade, type ReviewCard } from '../../integration/cards';
import { pointWord } from '../../integration/games';
import { partOfSpeechLabels, type GermanArticle, type LexiconAudio } from '../../integration/v4';
import { GermanKeys } from '../pilot/german-keys';
import { spokenWord, useWordSound, type SpokenItem } from '../games/word-sound';
import {
  checkTyped, typedMarks, typingHint, typingHintText, typingPoints, TYPING_HINT_COST, type TypedMark, type TypedResult,
} from './card-games';
import { missed, useKeys, useQueue, type GameProps } from './card-game-kit';
import '../pilot/study-exercise.css';
import './card-game.css';
import './typing.css';

const ARTICLES: readonly GermanArticle[] = ['der', 'die', 'das'];
const LEADING_ARTICLE = /^(der|die|das)\s+/i;

interface Turn { seq: number; card: ReviewCard; result: TypedResult; hint: boolean; back: boolean; points: number; right: boolean }

const spoken = (card: ReviewCard): SpokenItem => ({ id: card.id, word: card.word, article: card.article, audio: card.audio?.url ? card.audio as LexiconAudio : null });

/** Lettres d'un mot, celles à corriger marquées (soulignées dans la bonne réponse, barrées dans la réponse écrite). */
function Marked({ marks, kind }: { marks: readonly TypedMark[]; kind: 'answer' | 'given' }) {
  return (
    <>
      {marks.map((mark, index) => (mark.wrong
        ? <span key={index} className={`cg-type-mark is-${kind}`}>{mark.text}</span>
        : <Fragment key={index}>{mark.text}</Fragment>))}
    </>
  );
}

function verdictLabel(turn: Turn): string {
  if (turn.result.verdict === 'skipped') return 'Voici la réponse';
  if (turn.result.verdict === 'wrong') return 'Pas tout à fait';
  if (turn.result.verdict === 'close') return 'Presque juste';
  return turn.hint ? 'Juste, avec l’indice' : 'Juste !';
}

function pointsText(turn: Turn): string {
  // Une phrase entière par cas (traduite telle quelle).
  if (!turn.right) return 'aucun point';
  if (turn.back) return turn.hint ? `retrouvé · +${turn.points} · −${TYPING_HINT_COST} pour l’indice` : `retrouvé · +${turn.points}`;
  return turn.hint ? `+${turn.points} · −${TYPING_HINT_COST} pour l’indice` : `+${turn.points}`;
}

export function TypingGame({ cards, record, onDone, onProgress, onAnswer, live = false }: GameProps) {
  const { current, back, left, advance, key } = useQueue(cards, !live);
  const [typed, setTyped] = useState('');
  const [article, setArticle] = useState<GermanArticle | null>(null);
  const [hinted, setHinted] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [shown, setShown] = useState<Turn | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const shownAt = useRef(Date.now());
  const spokenItems = useMemo(() => cards.map(spoken), [cards]);
  const voice = useWordSound(spokenItems, 'typing');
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

  useEffect(() => { onProgress(answered, left - (shown ? 1 : 0)); }, [answered, left, onProgress, shown]);
  useEffect(() => {
    if (!current) { onDone(); return; }
    shownAt.current = Date.now();
    setTyped('');
    setArticle(null);
    setHinted(false);
    setShown(null);
    window.setTimeout(() => input.current?.focus({ preventScroll: true }), 0);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  function change(value: string) {
    // « der Kopf » tapé d'un trait : l'article passe dans son bouton, le champ garde le mot.
    const leading = current?.article ? LEADING_ARTICLE.exec(value) : null;
    if (leading) {
      setArticle(leading[1].toLocaleLowerCase('de') as GermanArticle);
      setTyped(value.slice(leading[0].length));
      return;
    }
    setTyped(value);
  }

  function submit(skip = false) {
    if (!current || shown) return;
    const text = skip ? '' : `${article ? `${article} ` : ''}${typed}`.trim();
    const result = checkTyped(current, text);
    if (!skip && (!typed.trim() || result.verdict === 'skipped')) { input.current?.focus(); return; }
    const right = result.verdict === 'exact' || result.verdict === 'close';
    const hint = hinted && !skip;
    // Trouvé avec l'indice : au mieux « Difficile » (le mot n'est pas encore sûr).
    const grade: CardGrade = hint && result.grade === 'good' ? 'hard' : result.grade;
    const turn: Turn = { seq: turns.length + 1, card: current, result, hint, back, points: typingPoints(result.verdict, hint, back), right };
    setShown(turn);
    setTurns((list) => [...list, turn]);
    onAnswer({ itemId: current.id, answer: text, ...(hint ? { hint: true } : {}) });
    record(current, grade, Date.now() - shownAt.current);
    window.setTimeout(() => next.current?.focus({ preventScroll: true }), 0);
  }

  function proceed() {
    if (!current || !shown) return;
    voice.stop();
    const grade: CardGrade = shown.hint && shown.result.grade === 'good' ? 'hard' : shown.result.grade;
    advance(current, missed(grade));
  }

  function takeHint() {
    if (!current || shown || hinted) return;
    setHinted(true);
    window.setTimeout(() => input.current?.focus({ preventScroll: true }), 0);
  }

  // Entrée hors du formulaire (après un clic ailleurs) passe aussi au mot suivant ; dans le formulaire, il s'en charge.
  useKeys((event) => {
    if (event.key === 'Enter' && shown && !(event.target as HTMLElement | null)?.closest('form, button, a')) { event.preventDefault(); proceed(); }
  }, Boolean(shown));

  if (!current) return null;
  const noun = Boolean(current.article);
  const hint = hinted ? typingHint(current) : null;
  const kind = current.partOfSpeech ?? (noun ? 'noun' : null);
  const result = shown?.result ?? null;
  const tone = !result ? '' : result.verdict === 'exact' ? ' is-right' : result.verdict === 'close' ? ' is-close' : ' is-wrong';
  // Bonne réponse : la forme visée, ses lettres à corriger soulignées (presque) ; réponse écrite : ses lettres barrées.
  const marks = result && result.verdict === 'close' && result.written ? typedMarks(result.target, result.written) : null;
  const articleWrong = result ? result.issue === 'article-missing' || result.issue === 'article-wrong' : false;
  const showGiven = Boolean(result && result.verdict !== 'exact' && result.verdict !== 'skipped');
  const sound = spoken(current);
  const headword = cardHeadword(current);
  return (
    <div className={`cg-type${shown ? ' is-answered' : ''} is-playing`}>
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

      <form key={key} className={`cg-type-card${tone}${back ? ' is-again' : ''}`} onSubmit={(event) => { event.preventDefault(); if (shown) proceed(); else submit(); }}>
        <div className="cg-type-prompt">
          {back && <span className="cg-again">Deuxième chance · +5</span>}
          <p className="cg-type-ask">Comment dit-on en allemand ?</p>
          <p className="cg-type-fr" id="cg-type-fr">{current.translation}</p>
          {/* Une phrase par cas (« Nom » seul se traduirait « Name » en anglais). */}
          {kind && (
            <p className="cg-type-kind">
              {noun ? (current.facet === 'gender' ? 'Nom · le genre compte : choisissez l’article' : 'Nom · avec son article') : kind === 'noun' ? 'Nom commun' : partOfSpeechLabels[kind]}
            </p>
          )}
        </div>

        <div className={`cg-type-entry${noun ? ' has-article' : ''}`}>
          {noun && (
            <div className="cg-type-articles" role="group" aria-label="Article">
              {ARTICLES.map((value) => (
                <button key={value} type="button" lang="de" translate="no" className={`cg-type-article is-${value}`} aria-pressed={article === value}
                  disabled={Boolean(shown)} onMouseDown={(event) => event.preventDefault()}
                  onClick={() => { setArticle((chosen) => (chosen === value ? null : value)); input.current?.focus({ preventScroll: true }); }}>
                  {value}
                </button>
              ))}
            </div>
          )}
          <label className="sr-only" htmlFor="cg-type-input">{noun ? 'Le nom en allemand (l’article à part, ou tapé devant)' : 'Le mot en allemand'}</label>
          <input id="cg-type-input" ref={input} className="cg-type-input" value={typed} onChange={(event) => change(event.target.value)}
            lang="de" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} readOnly={Boolean(shown)} enterKeyHint={shown ? 'next' : 'done'}
            placeholder={noun ? 'Nom allemand' : 'Mot allemand'} aria-describedby={`cg-type-fr${hint ? ' cg-type-hint' : ''}${shown ? ' cg-type-verdict' : ''}`} />
        </div>

        {hint && !shown && (
          <div className="cg-type-hint" id="cg-type-hint">
            <span className="cg-type-slots" aria-hidden="true" lang="de" translate="no">
              {hint.slots.map((slot, index) => (slot.kind === 'space' ? <span key={index} className="cg-type-gap" />
                : <span key={index} className={`cg-type-slot is-${slot.kind}`}>{slot.kind === 'hidden' ? '' : slot.text}</span>))}
            </span>
            <span className="cg-type-hint-text">{typingHintText(hint)}</span>
          </div>
        )}

        {!shown && <div className="cg-type-keys"><GermanKeys target={() => input.current} /></div>}

        {shown && result ? (
          <div className={`cg-type-verdict${tone}`} id="cg-type-verdict">
            <p className="cg-type-verdict-head">
              {result.verdict === 'exact' ? <Check size={20} strokeWidth={2.5} aria-hidden="true" />
                : result.verdict === 'close' ? <EqualApproximately size={20} strokeWidth={2.5} aria-hidden="true" />
                : <X size={20} strokeWidth={2.5} aria-hidden="true" />}
              <strong>{verdictLabel(shown)}</strong>
              <span className="cg-points">{pointsText(shown)}</span>
            </p>
            {showGiven && (
              <p className="cg-type-line">
                <span className="cg-type-label">Vous avez écrit</span>
                <span className="cg-type-given" lang="de" translate="no">
                  {result.article && <span className={articleWrong ? 'cg-type-mark is-given' : undefined}>{result.article} </span>}
                  {marks ? <Marked marks={marks.given} kind="given" /> : result.written}
                </span>
              </p>
            )}
            <div className="cg-type-line is-answer">
              {result.verdict !== 'exact' && <span className="cg-type-label">{result.verdict === 'close' ? 'Il fallait écrire' : 'La bonne réponse'}</span>}
              <span className="cg-type-answer" lang="de" translate="no">
                {current.article && <span className={`rc-article is-${current.article}${articleWrong ? ' is-marked' : ''}`}>{current.article}</span>}
                <strong>{marks ? <Marked marks={marks.expected} kind="answer" /> : result.verdict === 'exact' ? result.target : current.word}</strong>
              </span>
              {current.plural && <span className="cg-type-plural"><span className="sr-only">pluriel : </span><span aria-hidden="true">pl. </span><span lang="de" translate="no">die {current.plural}</span></span>}
            </div>
            {result.note && <p className="cg-type-note">{result.note}</p>}
          </div>
        ) : null}

        <div className="cg-type-actions">
          {shown ? (
            <>
              {voice.canSay(sound) && (
                <button type="button" className="btn btn-outline btn-lg cg-type-listen" onClick={() => voice.say(sound)} aria-label={`Écouter : ${spokenWord(sound)}`}
                  aria-pressed={voice.playing === `typing:${current.id}` || undefined}>
                  <Volume2 size={18} aria-hidden="true" /> Écouter
                </button>
              )}
              <button ref={next} type="submit" className="btn btn-primary btn-lg cg-type-next">Mot suivant <ArrowRight size={18} aria-hidden="true" /></button>
            </>
          ) : (
            <>
              <button type="submit" className="btn btn-primary btn-lg cg-type-check" disabled={!typed.trim()}><Check size={18} aria-hidden="true" /> Vérifier</button>
              <button type="button" className="btn btn-outline btn-lg cg-type-hint-button" onClick={takeHint} disabled={hinted}
                aria-describedby="cg-type-hint-cost">
                <Lightbulb size={17} aria-hidden="true" /> {hinted ? 'Indice affiché' : 'Indice'}
                <span className="cg-type-cost" id="cg-type-hint-cost">−{TYPING_HINT_COST} points</span>
              </button>
              <button type="button" className="btn btn-ghost btn-lg cg-type-skip" onClick={() => submit(true)}>Je ne sais pas</button>
            </>
          )}
        </div>
      </form>
      <p className="gm-hint cg-keys">{shown ? 'Entrée : mot suivant.' : 'Entrée : vérifier.'}</p>
      <p className="sr-only" aria-live="polite">
        <Fragment key={`${key}-${shown ? 'answered' : 'asked'}`}>
          {shown && result && (
            <>
              {`${verdictLabel(shown)} `}
              {result.verdict !== 'exact' && <>{'La réponse : '}<span lang="de">{headword}</span>{'. '}</>}
              {result.note ? `${result.note} ` : ''}
              {shown.hint && shown.right ? `Indice : moins ${TYPING_HINT_COST} points. ` : ''}
              {`${shown.points} point${shown.points > 1 ? 's' : ''}.`}
            </>
          )}
          {!shown && hint && typingHintText(hint)}
        </Fragment>
      </p>
    </div>
  );
}
