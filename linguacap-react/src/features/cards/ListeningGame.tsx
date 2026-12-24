/**
 * Écoute (EVO-068) : le mot allemand est dit, l'élève choisit sa traduction parmi quatre. Plateau sorti tel quel de
 * CardGames.tsx (EVO-147), sans changement.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Volume2, X } from 'lucide-react';
import { listeningChoices, translationKey } from './card-games';
import { useKeys, useQueue, useWordVoice, type GameProps } from './card-game-kit';
import { GermanWord } from './Flashcard';

export function ListeningGame({ cards, pool, record, onDone, onProgress, onAnswer, live = false }: GameProps) {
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
