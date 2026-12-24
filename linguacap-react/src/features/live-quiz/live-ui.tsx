/**
 * Éléments partagés du quiz en direct (EVO-122), refaits pour EVO-147 : tuiles de réponse à l'identité de LinguaKlar
 * (fond de carte, filet, lettre A à D dans une pastille ; aucune couleur propre à une réponse, jamais de vert ni de rouge
 * avant la révélation ; juste ou faux dit ensuite par un mot et un signe, pas seulement par la couleur), compte à rebours à
 * l'horloge du serveur (chiffres et barre), QR code de la page « Rejoindre », podium, rangs écrits dans la langue de la page.
 *
 * Partagés aussi par le quiz court du défi du jour (`QuizBoard`), les jeux de lettres et de classement (`Countdown`) et les
 * pages des défis et de la course en direct (`rankText`, `Podium`).
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Check, Flame, X } from 'lucide-react';
import { encodeQr, qrPath } from '../certificates/qr';
import { secondsLeft } from '../../integration/live-quiz-channel';
import type { LiveOption } from '../../integration/live-quiz';
import { activeLocale } from '../../i18n/locale';
import { pointWord } from '../../integration/games';

const LETTERS = ['A', 'B', 'C', 'D'];

/** Lettre d'une réponse : A, B, C, D (touches A à D et 1 à 4). */
export const letterOf = (index: number) => LETTERS[index % LETTERS.length];

/** Pastille de la lettre d'une réponse (lue par les lecteurs d'écran avant le texte de la tuile). */
export function TileLetter({ index }: { index: number }) {
  return <span className="lq-tile-letter" aria-hidden="true">{letterOf(index)}</span>;
}

/** État d'une tuile : choisie (avant la révélation), bonne réponse, réponse fausse choisie, autre réponse estompée. */
export type TileState = 'chosen' | 'right' | 'wrong' | 'faded';

export const tileClass = (index: number, state?: TileState) => `lq-tile lq-tile-${index % 4}${state ? ` is-${state}` : ''}`;

/** Marque d'une tuile après la révélation (ou d'une réponse envoyée) : signe et mot, lisibles sans la couleur. */
export function TileMark({ state, mine = false }: { state?: TileState; mine?: boolean }) {
  if (state === 'right') return <span className="lq-tile-mark is-right"><Check size={16} strokeWidth={2.5} aria-hidden="true" />{mine ? 'Votre réponse, juste' : 'Bonne réponse'}</span>;
  if (state === 'wrong') return <span className="lq-tile-mark is-wrong"><X size={16} strokeWidth={2.5} aria-hidden="true" />Votre réponse</span>;
  if (state === 'chosen') return <span className="lq-tile-mark is-chosen">Votre choix</span>;
  return null;
}

/**
 * Tuile d'une réponse affichée (écran de l'animateur) : lettre, texte ; à la révélation, bonne réponse marquée, autres
 * estompées, et la part des joueurs qui l'ont choisie (barre dans la tuile, nombre et pourcentage).
 */
export function AnswerTile({ option, index, state, count, answered }: {
  option: LiveOption; index: number; state?: TileState; count?: number; answered?: number;
}) {
  const share = count !== undefined && answered ? count / answered : 0;
  return (
    <div className={tileClass(index, state)} style={count !== undefined ? { '--lq-share': String(share) } as CSSProperties : undefined}>
      {count !== undefined && <span className="lq-tile-fill" aria-hidden="true" />}
      <TileLetter index={index} />
      <span className="lq-tile-label">{option.label}</span>
      <TileMark state={state} />
      {count !== undefined && (
        <span className="lq-tile-count">
          <strong>{count}</strong>
          <small>{`${Math.round(share * 100)} %`}</small>
          <span className="sr-only">{` (${count} réponse${count > 1 ? 's' : ''})`}</span>
        </span>
      )}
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

/**
 * Temps restant en chiffres et en barre ; les cinq dernières secondes en rouge (chiffres et barre), comme les jeux
 * chronométrés. `wide` : la barre prend toute la largeur (écrans du quiz en direct).
 */
export function Countdown({ seconds, total, wide = false }: { seconds: number; total: number | null; wide?: boolean }) {
  const ratio = total ? Math.max(0, Math.min(1, seconds / total)) : 0;
  return (
    <div className={`lq-countdown${wide ? ' is-wide' : ''}${seconds <= 5 ? ' is-low' : ''}`} role="timer" aria-live="off"
      aria-label={`${seconds} seconde${seconds > 1 ? 's' : ''} restante${seconds > 1 ? 's' : ''}`}>
      <span className="lq-countdown-value">{seconds}<small> s</small></span>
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

/** Podium : 1er au centre, 2e à gauche, 3e à droite ; ex aequo au même rang (le serveur départage d'abord). */
export function Podium({ top, meId }: { top: { playerId: string; name: string; score: number; rank: number }[]; meId?: string }) {
  if (!top.length) return <p className="muted">Personne n’a marqué de point.</p>;
  const order = [top[1], top[0], top[2]].filter(Boolean);
  return (
    <ol className="lq-podium" aria-label="Podium">
      {order.map((row, place) => (
        <li key={row.playerId} className={`lq-step lq-step-${Math.min(row.rank, 3)} lq-place-${place}${row.playerId === meId ? ' is-me' : ''}`}>
          <span className="lq-step-name">{row.name}{row.playerId === meId && <small> (vous)</small>}</span>
          <span className="lq-step-score">{pointsText(row.score)}</span>
          <span className="lq-step-block" aria-hidden="true">{row.rank}</span>
          <span className="sr-only">{rankText(row.rank)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Rang écrit dans la langue de la page : « 1er », « 2e » ; « 1st », « 2nd », « 3rd », « 4th » en anglais. */
export function rankText(rank: number | null | undefined) {
  if (!rank) return '—';
  if (activeLocale() === 'en') {
    const tens = rank % 100;
    const suffix = tens >= 11 && tens <= 13 ? 'th' : rank % 10 === 1 ? 'st' : rank % 10 === 2 ? 'nd' : rank % 10 === 3 ? 'rd' : 'th';
    return `${rank}${suffix}`;
  }
  return rank === 1 ? '1er' : `${rank}e`;
}
export const pointsText = (points: number) => `${points.toLocaleString('fr-FR')} ${pointWord(points)}`;

/** Série de bonnes réponses en cours (à partir de 2) : flamme et nombre, sobre. */
export function StreakBadge({ streak, compact = false }: { streak: number; compact?: boolean }) {
  if (streak < 2) return null;
  return (
    <span className="lq-streak" title={compact ? `Série de ${streak} bonnes réponses` : undefined}>
      <Flame size={14} aria-hidden="true" />
      {compact ? <><span aria-hidden="true">{streak}</span><span className="sr-only">{`Série de ${streak} bonnes réponses`}</span></> : `Série de ${streak}`}
    </span>
  );
}
