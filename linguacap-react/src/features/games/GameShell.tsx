/**
 * Cadre commun d'un jeu (lot B) : titre, chrono (compte à rebours d'un jeu de 60 s, temps écoulé sinon), avancement et
 * « Abandonner ». Le chrono part de l'heure du serveur corrigée du décalage de l'appareil : il n'est qu'indicatif, le
 * serveur borne lui-même le temps compté.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Timer, Trophy } from 'lucide-react';
import type { GameRound } from '../../integration/games';
import { gameLabels } from '../../integration/games';

/** Instant de départ de la manche sur l'horloge de l'appareil (décalage serveur/appareil retiré). */
export function useRoundClock(round: GameRound | null) {
  const offset = useRef(0);
  const [startedAt, setStartedAt] = useState(0);
  useEffect(() => {
    if (!round) return;
    offset.current = Date.parse(round.serverTime) - Date.now();
    setStartedAt(Date.parse(round.startedAt) - offset.current);
  }, [round]);
  return { startedAt, elapsed: () => (startedAt ? Math.max(0, Date.now() - startedAt) : 0) };
}

export function useTicker(active: boolean, every = 200) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), every);
    return () => window.clearInterval(timer);
  }, [active, every]);
}

export function GameShell({ round, title, eyebrow = 'Jeux', score, progress, running, startedAt, onAbandon, children }: {
  round: GameRound; title?: string; eyebrow?: string; score?: ReactNode; progress?: { done: number; total: number } | null; running: boolean;
  startedAt: number; onAbandon?: () => void; children: ReactNode;
}) {
  useTicker(running);
  const limit = round.timeLimitSeconds ? round.timeLimitSeconds * 1000 : null;
  const elapsed = running && startedAt ? Date.now() - startedAt : 0;
  const shownMs = limit ? Math.max(0, limit - elapsed) : elapsed;
  const seconds = Math.ceil(shownMs / 1000);
  const clock = limit ? `${seconds} s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <section className="gm-shell" aria-label={`Jeu : ${title ?? gameLabels[round.game].label}`}>
      <header className="gm-shell-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title ?? gameLabels[round.game].label}</h1>
        </div>
        <div className="gm-meters">
          <span className={`gm-meter${limit && seconds <= 10 && running ? ' is-low' : ''}`} role="timer"
            aria-label={limit ? `${seconds} secondes restantes` : `Temps écoulé : ${clock}`}>
            <Timer size={16} aria-hidden="true" /> {clock}
          </span>
          {score !== undefined && <span className="gm-meter" aria-live="polite"><Trophy size={16} aria-hidden="true" /> {score}</span>}
          {onAbandon && <button type="button" className="btn btn-ghost btn-sm" onClick={onAbandon}>Abandonner</button>}
        </div>
      </header>
      {limit ? (
        <div className="gm-track" aria-hidden="true"><span style={{ width: `${(shownMs / limit) * 100}%` }} /></div>
      ) : progress ? (
        <div className="gm-track" role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
          <span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
        </div>
      ) : null}
      {round.challenge && (
        <p className="gm-hint">
          Défi en cours{round.challenge.targetScore !== null ? ` : battez ${round.challenge.targetScore} points` : ' : faites de votre mieux'}.
        </p>
      )}
      {children}
    </section>
  );
}
