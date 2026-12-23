/**
 * Direct plus vivant des parties sans animateur entre élèves (EVO-154) et longueur d'un quiz (EVO-155), d'après le bloc
 * `LiveState.live` (contracts/openapi.json, `LiveStateLive`) :
 *
 * - pendant la question, chaque adversaire : « a répondu en 2,4 s » ou « réfléchit… » (jamais si c'est juste) ;
 * - à la révélation, la réponse juste la plus rapide et, pour chaque joueur, juste ou faux, le temps, les points gagnés
 *   et la série de bonnes réponses ;
 * - au classement et à la fin, un classement qui bouge (chaque ligne part de sa place d'avant la question ; immobile si
 *   le système demande moins d'animations) avec les flèches de montée et de recul ;
 * - à la fin, « Rejouer », « Revanche » (défi en direct) ou « Rejouer en solo », à la même longueur.
 *
 * Aucun message entre joueurs : seuls les noms courts (« Prénom I. ») et les résultats s'affichent.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Check, Flame, Hourglass, Minus, RotateCcw, Swords, UserRound, UsersRound, X, Zap } from 'lucide-react';
import { RadioCards } from '../../design/kit-form';
// Styles du kit (develop les charge depuis styles.css : import en double sans effet après la fusion).
import '../../design/kit-form.css';
import type { LiveRow, LiveStateLive } from '../../integration/live-quiz';
import {
  livePlayPath, QUIZ_LENGTHS, quizLength, quizLengthLabels, readMatch, type LiveMatch, type QuizLength,
} from '../../integration/live-linguaklar';
import { rankText } from './live-ui';

/** Durée d'une réponse, au dixième de seconde : « 2,4 s ». */
export const msText = (ms: number) =>
  `${(Math.max(0, ms) / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;

const placesText = (count: number) => `${count} place${count > 1 ? 's' : ''}`;

/**
 * Choix de la longueur d'un quiz (court 5, normal 10, long 20) : `RadioCards` du kit des formulaires (EVO-148), vrais
 * boutons radio, flèches du clavier comprises ; une colonne sur téléphone.
 */
export function LengthChoice({ value, onChange, disabled = false, name = 'lq-length' }: {
  value: QuizLength; onChange: (length: QuizLength) => void; disabled?: boolean; name?: string;
}) {
  return (
    <RadioCards legend="Longueur du quiz" name={name} columns={3} className="lq-lengths" value={String(value)}
      onChange={(next) => onChange(quizLength(next))}
      options={QUIZ_LENGTHS.map((length) => ({ value: String(length), title: quizLengthLabels[length].label,
        description: quizLengthLabels[length].hint, disabled }))} />
  );
}

/** Pendant la question : chaque adversaire, dans un ordre fixe (alphabétique), a répondu (et en combien de temps) ou réfléchit. */
export function AnswerStrip({ live, meId }: { live?: LiveStateLive; meId: string }) {
  if (!live) return null;
  const others = [
    ...live.answered.map((row) => ({ playerId: row.playerId, name: row.name, ms: row.ms as number | null })),
    ...(live.waiting ?? []).map((row) => ({ playerId: row.playerId, name: row.name, ms: null as number | null })),
  ].filter((row) => row.playerId !== meId).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  if (!others.length) return null;
  return (
    <ul className="lq-pulse" aria-label="Vos adversaires" aria-live="polite">
      {others.map((row) => (
        <li key={row.playerId} className={row.ms !== null ? 'is-done' : ''}>
          {row.ms !== null ? <Check size={16} aria-hidden="true" /> : <Hourglass size={16} aria-hidden="true" />}
          <span className="lq-pulse-name">{row.name}</span>
          <span className="lq-pulse-what">{row.ms !== null ? `a répondu en ${msText(row.ms)}` : 'réfléchit…'}</span>
        </li>
      ))}
    </ul>
  );
}

/** À la révélation : la réponse juste la plus rapide, puis chaque joueur (juste ou faux, temps, points gagnés, série). */
export function RevealPulse({ live, meId }: { live?: LiveStateLive; meId: string }) {
  if (!live || (!live.fastest && live.rows.length < 2)) return null;
  const { fastest, rows } = live;
  return (
    <div className="lq-reveal-pulse">
      {fastest && (
        <p className="lq-fastest"><Zap size={18} aria-hidden="true" />
          {fastest.playerId === meId ? `Réponse juste la plus rapide : la vôtre, en ${msText(fastest.ms)}`
            : `Réponse juste la plus rapide : ${fastest.name}, en ${msText(fastest.ms)}`}</p>
      )}
      {rows.length > 1 && (
        <ul className="lq-pulse lq-pulse-reveal" aria-label="Réponses des joueurs">
          {rows.map((row) => (
            <li key={row.playerId} className={`${row.correct ? 'is-right' : row.answered ? 'is-wrong' : 'is-none'}${row.playerId === meId ? ' is-me' : ''}`}>
              {row.correct ? <Check size={16} aria-hidden="true" /> : row.answered ? <X size={16} aria-hidden="true" /> : <Minus size={16} aria-hidden="true" />}
              <span className="lq-pulse-name">{row.playerId === meId ? 'Vous' : row.name}</span>
              <span className="lq-pulse-what">{row.answered ? `${row.correct ? 'juste' : 'faux'} en ${msText(row.ms ?? 0)}` : 'pas de réponse'}</span>
              {row.points > 0 && <span className="lq-pulse-points">{`+${row.points.toLocaleString('fr-FR')}`}</span>}
              {row.streak >= 2 && <span className="lq-streak"><Flame size={14} aria-hidden="true" />{`série de ${row.streak}`}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Classement qui bouge : chaque ligne glisse depuis sa place d'avant la question (`previousRank`, ex aequo départagés
 * par le nom, comme le serveur) ; flèche et texte disent de combien de places elle monte ou recule. À la fin, les
 * bonnes réponses de chacun sur le nombre de questions.
 */
export function MovingBoard({ rows, meId, count, final = false }: { rows: LiveRow[]; meId: string; count: number; final?: boolean }) {
  const before = [...rows].sort((a, b) => (a.previousRank || 99) - (b.previousRank || 99) || a.name.localeCompare(b.name, 'fr'));
  const place = new Map(before.map((row, index) => [row.playerId, index]));
  return (
    <ol className="lq-board lq-board-small lq-moving" aria-label={final ? 'Classement final' : 'Classement'}>
      {rows.map((row, index) => {
        const from = (place.get(row.playerId) ?? index) - index;
        const moved = row.previousRank && row.rank ? row.previousRank - row.rank : 0;
        return (
          <li key={row.playerId} className={`${row.playerId === meId ? 'is-me' : ''}${from ? ' is-moving' : ''}`}
            style={{ '--lq-from': String(from) } as CSSProperties}>
            <span className="lq-board-rank">{rankText(row.rank)}</span>
            <span className="lq-board-name">
              {row.playerId === meId ? `${row.name} (vous)` : row.name}
              {final ? <small>{`${row.correctTotal} bonne${row.correctTotal > 1 ? 's' : ''} réponse${row.correctTotal > 1 ? 's' : ''} sur ${count}`}</small>
                : row.points > 0 ? <small>{`+${row.points.toLocaleString('fr-FR')} à cette question`}</small> : null}
            </span>
            <span className="lq-board-score">
              {!final && moved > 0 && <span className="lq-move is-up"><ArrowUp size={14} aria-hidden="true" /><span className="sr-only">{`monte de ${placesText(moved)}`}</span></span>}
              {!final && moved < 0 && <span className="lq-move is-down"><ArrowDown size={14} aria-hidden="true" /><span className="sr-only">{`recule de ${placesText(-moved)}`}</span></span>}
              {!final && row.streak >= 2 && <span className="lq-streak" title={`Série de ${row.streak} bonnes réponses`}><Flame size={14} aria-hidden="true" />{row.streak}</span>}
              {row.score.toLocaleString('fr-FR')}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Fin d'une partie entre élèves : la salle (`/live/matches/{id}`, identifiant du périmètre) dit sa sorte et sa longueur.
 * Partie rapide : « Rejouer » (nouvelle partie rapide tout de suite) ; défi en direct : « Revanche » (nouveau défi en
 * direct au même camarade) ; solo : « Rejouer en solo ». Toujours à la même longueur.
 */
export function MatchEndActions({ token, matchId }: { token: string; matchId: string }) {
  const [match, setMatch] = useState<LiveMatch | null>(null);
  useEffect(() => {
    let alive = true;
    readMatch(token, matchId).then((value) => { if (alive) setMatch(value); }, () => undefined);
    return () => { alive = false; };
  }, [token, matchId]);
  const length = match?.questionCount;
  if (match?.kind === 'solo') {
    return (
      <>
        <Link className="btn btn-primary" to={livePlayPath({ solo: true, length })}><RotateCcw size={16} aria-hidden="true" /> Rejouer en solo</Link>
        <Link className="btn btn-soft" to={livePlayPath({ length })}><UsersRound size={16} aria-hidden="true" /> Partie rapide</Link>
      </>
    );
  }
  if (match?.kind === 'duel' && match.opponent) {
    return (
      <>
        <Link className="btn btn-primary" to={livePlayPath({ opponentId: match.opponent.id, length })}>
          <Swords size={16} aria-hidden="true" /> {`Revanche contre ${match.opponent.name}`}</Link>
        <Link className="btn btn-soft" to={livePlayPath({ length, launch: true })}><UsersRound size={16} aria-hidden="true" /> Partie rapide</Link>
      </>
    );
  }
  return (
    <>
      <Link className="btn btn-primary" to={livePlayPath({ length, launch: true })}><RotateCcw size={16} aria-hidden="true" /> Rejouer</Link>
      <Link className="btn btn-soft" to={livePlayPath({ solo: true, length })}><UserRound size={16} aria-hidden="true" /> Jouer en solo</Link>
    </>
  );
}
