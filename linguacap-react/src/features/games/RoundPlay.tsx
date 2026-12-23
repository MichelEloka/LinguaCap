/**
 * Partie d'une manche déjà ouverte (EVO-157 « tout le niveau », EVO-161 défi LinguaKlar) : cadre du jeu (chrono, score,
 * « Abandonner » après confirmation), plateau du jeu (ceux des parties en direct ; le quiz court pour un défi), réponses
 * suivies au fil du jeu, fin de manche (score recalculé par le serveur). La manche se termine seule juste avant son
 * échéance (défi qui ferme, jeu sans chrono de 30 minutes). Écran concentré pendant la partie (EVO-146).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SkeletonCard } from '../../design/kit';
import {
  abandonRound, finishRound, notifyGamesChanged, type GameAnswer, type GameResult, type GameRound, type RoundGameId,
} from '../../integration/games';
import { errorText, newClientId } from '../exchanges/common';
import { useFocusMode } from '../exchanges/focus';
import { ConfirmDialog } from '../pilot/editor-parts';
import { GameShell } from './GameShell';
import { RaceBoardFor } from './LiveRacePage';
import { QuizBoard } from './QuizBoard';

export function RoundPlay({ token, round, title, eyebrow, abandonText, onFinished, onAbandoned, onFailed }: {
  token: string; round: GameRound; title: string; eyebrow: string; abandonText: ReactNode;
  onFinished: (result: GameResult) => void; onAbandoned: () => void; onFailed: (message: string) => void;
}) {
  const [phase, setPhase] = useState<'playing' | 'finishing'>('playing');
  const [confirming, setConfirming] = useState(false);
  const answers = useRef<GameAnswer[]>([]);
  const finishing = useRef(false);
  useFocusMode('partie', true);
  // Départ et échéance sur l'horloge de l'appareil (décalage avec le serveur retiré), figés pour la manche.
  const offset = useMemo(() => Date.parse(round.serverTime) - Date.now(), [round.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const startedAt = Date.parse(round.startedAt) - offset;
  const expiresAt = Date.parse(round.expiresAt) - offset;

  const finish = useCallback(async (list?: GameAnswer[]) => {
    if (finishing.current) return;
    finishing.current = true;
    setPhase('finishing');
    const final = round.game === 'sentence' || round.game === 'quiz' ? [] : list ?? answers.current;
    try {
      const done = await finishRound(token, round.id, { answers: final, durationMs: Math.round(Math.max(0, Date.now() - startedAt)), clientId: newClientId() });
      notifyGamesChanged();
      onFinished(done);
    } catch (error) {
      onFailed(errorText(error));
    }
  }, [onFailed, onFinished, round.game, round.id, startedAt, token]);

  // Rappels stables pour les plateaux (le cadre se redessine plusieurs fois par seconde : leurs minuteries ne repartent pas).
  const latest = useRef(finish);
  latest.current = finish;
  const done = useCallback((list?: GameAnswer[]) => { void latest.current(list); }, []);
  const quizDone = useCallback(() => { void latest.current(); }, []);
  const track = useCallback((list: GameAnswer[]) => { answers.current = [...list]; }, []);
  const trackOne = useCallback((answer: Omit<GameAnswer, 'atMs'>) => {
    answers.current = [...answers.current, { ...answer, atMs: Math.max(0, Date.now() - startedAt) }];
  }, [startedAt]);
  const checked = useCallback(() => undefined, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void latest.current(); }, Math.max(0, expiresAt - Date.now() - 2000));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  async function abandon() {
    finishing.current = true;
    await abandonRound(token, round.id).catch(() => undefined);
    notifyGamesChanged();
    onAbandoned();
  }

  return (
    <>
      <GameShell round={round} title={title} eyebrow={eyebrow} running={phase === 'playing'} startedAt={startedAt}
        onAbandon={phase === 'playing' ? () => setConfirming(true) : undefined}>
        {phase === 'finishing' ? <SkeletonCard lines={3} label="Calcul de votre score…" />
          : round.game === 'quiz' ? <QuizBoard token={token} round={round} onDone={quizDone} />
          : <RaceBoardFor token={token} game={round.game as RoundGameId} round={round} startedAt={startedAt}
              deadline={round.game === 'speed' ? startedAt + (round.timeLimitSeconds ?? 60) * 1000 : undefined}
              onAnswers={track} onAnswer={trackOne} onChecked={checked} onDone={done} />}
      </GameShell>
      {confirming && (
        <ConfirmDialog title="Abandonner la partie ?" confirm="Abandonner la partie" tone="danger" onConfirm={() => { void abandon(); }}
          onClose={() => setConfirming(false)}>
          {abandonText}
        </ConfirmDialog>
      )}
    </>
  );
}
