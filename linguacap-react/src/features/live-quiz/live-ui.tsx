/**
 * Éléments partagés du quiz en direct (EVO-122) : tuiles de réponse en couleur ET en forme (triangle, losange, rond,
 * carré, lisibles sans la couleur), compte à rebours à l'horloge du serveur, QR code de la page « Rejoindre », podium.
 */
import { useEffect, useMemo, useState } from 'react';
import { encodeQr, qrPath } from '../certificates/qr';
import { secondsLeft } from '../../integration/live-quiz-channel';
import type { LiveOption } from '../../integration/live-quiz';

export const shapeNames = ['triangle', 'losange', 'rond', 'carré'] as const;

/** Forme d'une réponse (a : triangle, b : losange, c : rond, d : carré). */
export function Shape({ index, size = 28 }: { index: number; size?: number }) {
  const shape = index % 4;
  return (
    <svg className="lq-shape" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {shape === 0 && <path d="M12 3 22 20H2z" />}
      {shape === 1 && <path d="M12 2 22 12 12 22 2 12z" />}
      {shape === 2 && <circle cx="12" cy="12" r="10" />}
      {shape === 3 && <rect x="3" y="3" width="18" height="18" rx="1.5" />}
    </svg>
  );
}

export const tileClass = (index: number) => `lq-tile lq-tile-${index % 4}`;

/** Tuile d'une réponse, affichée (écran de l'animateur) : forme, couleur, texte ; état juste ou faux à la révélation. */
export function AnswerTile({ option, index, state, count }: {
  option: LiveOption; index: number; state?: 'right' | 'wrong'; count?: number;
}) {
  return (
    <div className={`${tileClass(index)}${state === 'right' ? ' is-right' : state === 'wrong' ? ' is-wrong' : ''}`}>
      <Shape index={index} />
      <span className="lq-tile-label">{option.label}</span>
      {state === 'right' && <span className="lq-tile-mark">Bonne réponse</span>}
      {count !== undefined && <span className="lq-tile-count" aria-label={`${count} réponse${count > 1 ? 's' : ''}`}>{count}</span>}
    </div>
  );
}

/** Secondes restantes, calculées à chaque rendu (dès la nouvelle échéance) et relues 4 fois par seconde. */
export function useCountdown(deadline: string | null, offset: number): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!deadline) return undefined;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 250);
    return () => window.clearInterval(timer);
  }, [deadline]);
  return secondsLeft(deadline, offset);
}

export function Countdown({ seconds, total }: { seconds: number; total: number | null }) {
  const ratio = total ? Math.max(0, Math.min(1, seconds / total)) : 0;
  return (
    <div className={`lq-countdown${seconds <= 5 ? ' is-low' : ''}`} role="timer" aria-live="off" aria-label={`${seconds} secondes restantes`}>
      <span className="lq-countdown-value">{seconds}</span>
      <span className="lq-countdown-track" aria-hidden="true"><span style={{ transform: `scaleX(${ratio})` }} /></span>
    </div>
  );
}

/** QR code de la page « Rejoindre » (modules sombres sur fond clair, dans les deux thèmes : lisible par les téléphones). */
export function JoinQr({ url, size = 200 }: { url: string; size?: number }) {
  const path = useMemo(() => qrPath(encodeQr(url), 100), [url]);
  return (
    <svg className="lq-qr" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="QR code pour rejoindre la partie">
      <rect width="100" height="100" className="lq-qr-paper" />
      <path d={path} className="lq-qr-ink" shapeRendering="crispEdges" />
    </svg>
  );
}

/** Podium : 1er au centre, 2e à gauche, 3e à droite. */
export function Podium({ top }: { top: { playerId: string; name: string; score: number; rank: number }[] }) {
  if (!top.length) return <p className="muted">Personne n’a marqué de point.</p>;
  const order = [top[1], top[0], top[2]].filter(Boolean);
  return (
    <ol className="lq-podium" aria-label="Podium">
      {order.map((row) => (
        <li key={row.playerId} className={`lq-step lq-step-${Math.min(row.rank, 3)}`}>
          <span className="lq-step-name">{row.name}</span>
          <span className="lq-step-score">{row.score.toLocaleString('fr-FR')} points</span>
          <span className="lq-step-block" aria-hidden="true">{row.rank}</span>
          <span className="sr-only">{row.rank === 1 ? '1er' : `${row.rank}e`}</span>
        </li>
      ))}
    </ol>
  );
}

export const rankText = (rank: number | null | undefined) => (rank ? (rank === 1 ? '1er' : `${rank}e`) : '—');
export const pointsText = (points: number) => `${points.toLocaleString('fr-FR')} point${points > 1 ? 's' : ''}`;
