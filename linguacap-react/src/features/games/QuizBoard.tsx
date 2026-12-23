/**
 * Quiz court d'un défi LinguaKlar (EVO-161) : une question à la fois, 20 secondes chacune, réponses en tuiles de couleur
 * et de forme (celles du quiz en direct, lisibles sans la couleur), corrigée tout de suite par le serveur (une seule
 * réponse ; temps écoulé : sans réponse) avec la bonne réponse et l'explication. Clavier : 1 à 4 pour répondre, Entrée
 * pour la question suivante. Partie reprise : elle repart de la première question sans réponse (`closed`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Clock, X } from 'lucide-react';
import { useToast } from '../../design/kit';
import { answerQuiz, type GameRound, type SentenceCheck } from '../../integration/games';
import { errorText } from '../exchanges/common';
import { Countdown, Shape, tileClass } from '../live-quiz/live-ui';
import { useTicker } from './GameShell';
import '../live-quiz/live-quiz.css';
import './daily.css';

const firstOpen = (round: GameRound, from: number) => {
  const closed = new Set(round.closed ?? []);
  let index = from;
  while (index < round.items.length && closed.has(round.items[index].id)) index++;
  return index;
};

export function QuizBoard({ token, round, onDone }: { token: string; round: GameRound; onDone: () => void }) {
  const toast = useToast();
  const seconds = round.rules.questionSeconds ?? 20;
  const [index, setIndex] = useState(() => firstOpen(round, 0));
  const [shownAt, setShownAt] = useState(() => Date.now());
  const [phase, setPhase] = useState<'asking' | 'sending' | 'reveal'>('asking');
  const [reveal, setReveal] = useState<{ choice: string | null; check: SentenceCheck } | null>(null);
  const [right, setRight] = useState(0);
  const ended = useRef(false);
  const nextButton = useRef<HTMLButtonElement | null>(null);
  const item = round.items[index];
  const options = item?.options ?? [];
  const last = firstOpen(round, index + 1) >= round.items.length;
  useTicker(phase === 'asking', 250);
  const left = Math.max(0, Math.ceil((shownAt + seconds * 1000 - Date.now()) / 1000));

  const end = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    onDone();
  }, [onDone]);
  // Partie reprise dont toutes les questions ont déjà leur réponse : le score se calcule tout de suite.
  useEffect(() => { if (!item && round.items.length) end(); }, [end, item, round.items.length]);

  const send = useCallback(async (choice: string | null) => {
    if (!item || phase !== 'asking') return;
    setPhase('sending');
    try {
      const check = await answerQuiz(token, round.id, item.id, choice);
      setReveal({ choice, check });
      if (check.correct) setRight((value) => value + 1);
      setPhase('reveal');
    } catch (error) {
      const status = (error as { status?: number }).status;
      toast(errorText(error), 'warning');
      // Manche échue ou terminée : la page fait le point ; question déjà répondue (autre onglet) : on passe à la suivante.
      if (status === 409 && /terminée|écoulé/.test(errorText(error))) { end(); return; }
      setReveal({ choice, check: { correct: false, attemptsLeft: 0, solution: null, correctIds: [], explanation: null } });
      setPhase('reveal');
    }
  }, [end, item, phase, round.id, toast, token]);

  // Temps écoulé : la question part sans réponse.
  useEffect(() => { if (phase === 'asking' && item && left <= 0) void send(null); }, [item, left, phase, send]);

  const next = useCallback(() => {
    if (phase !== 'reveal') return;
    const following = firstOpen(round, index + 1);
    if (following >= round.items.length) { end(); return; }
    setIndex(following);
    setReveal(null);
    setPhase('asking');
    setShownAt(Date.now());
  }, [end, index, phase, round]);

  useEffect(() => { if (phase === 'reveal') nextButton.current?.focus(); }, [phase]);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (phase === 'asking') {
        const position = Number(event.key) - 1;
        if (Number.isInteger(position) && position >= 0 && position < options.length) { event.preventDefault(); void send(options[position].id); }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [options, phase, send]);

  if (!item) return null;
  const correctIds = reveal?.check.correctIds ?? [];
  const expected = options.filter((option) => correctIds.includes(option.id)).map((option) => option.label).join(' ou ');
  const outcome = !reveal ? null : reveal.check.correct ? 'right' : reveal.choice === null ? 'timeout' : 'wrong';
  return (
    <div className="gm-stage dc-quiz">
      <div className="dc-quiz-top">
        <p className="dc-quiz-count">{`Question ${index + 1} sur ${round.items.length}`}<span className="muted">{` · ${right} bonne${right > 1 ? 's' : ''} réponse${right > 1 ? 's' : ''}`}</span></p>
        {phase !== 'reveal' && <Countdown seconds={left} total={seconds} />}
      </div>
      <h2 className="lq-player-prompt" id={`dc-q-${item.id}`}>{item.word}</h2>
      <div className={`lq-buttons lq-buttons-${options.length}${reveal ? ' is-revealed' : ''}`} role="group" aria-labelledby={`dc-q-${item.id}`}>
        {options.map((option, position) => {
          const good = correctIds.includes(option.id);
          const mine = reveal?.choice === option.id;
          const state = reveal ? (good ? ' is-right' : ' is-wrong') : '';
          return (
            <button key={option.id} type="button" className={`${tileClass(position)}${state}`} disabled={phase !== 'asking'}
              onClick={() => { void send(option.id); }} aria-keyshortcuts={String(position + 1)}
              aria-label={reveal ? `${option.label}${good ? ', bonne réponse' : ''}${mine ? ', votre réponse' : ''}` : undefined}>
              <Shape index={position} /><span className="lq-tile-label">{option.label}</span>
              {reveal && good && <span className="lq-tile-mark">Bonne réponse</span>}
              {reveal && mine && !good && <span className="lq-tile-mark">Votre réponse</span>}
              {!reveal && <span className="lq-key" aria-hidden="true">{position + 1}</span>}
            </button>
          );
        })}
      </div>
      {reveal && (
        <div className={`dc-quiz-reveal is-${outcome}`} role="status">
          <p className="dc-quiz-verdict">
            {outcome === 'right' ? <Check size={18} aria-hidden="true" /> : outcome === 'timeout' ? <Clock size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
            {outcome === 'right' ? 'Juste ! +10 points' : outcome === 'timeout' ? 'Temps écoulé' : 'Pas cette fois'}
          </p>
          {outcome !== 'right' && expected && <p>Bonne réponse : <strong>{expected}</strong></p>}
          {reveal.check.explanation && <p className="muted">{reveal.check.explanation}</p>}
          <button ref={nextButton} type="button" className="btn btn-primary" onClick={next}>
            {last ? 'Voir mon score' : 'Question suivante'} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
