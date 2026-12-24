/**
 * Écrire le mot (EVO-068) : la traduction est montrée, l'élève écrit le mot allemand (avec son article pour un nom) ;
 * tolérance de frappe partagée avec le serveur (card-games.ts, contracts/typing-tolerance.json). Plateau sorti tel quel
 * de CardGames.tsx (EVO-147), sans changement.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, CircleHelp, Ear, X } from 'lucide-react';
import { checkTyped, type TypedResult } from './card-games';
import { missed, useKeys, useQueue, useWordVoice, type GameProps } from './card-game-kit';
import { GermanWord } from './Flashcard';

const SPECIAL_LETTERS = ['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü'];

export function TypingGame({ cards, record, onDone, onProgress, onAnswer, live = false }: GameProps) {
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
