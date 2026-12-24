/**
 * Fin de partie commune (lot B) : score recalculé par le serveur, record, meilleur score de la semaine, rang dans le
 * premier classement de l'élève (école, puis classe), issue du défi relevé, corrections, puis « Rejouer », « Défier un
 * camarade » et « Classements ».
 *
 * Avis de fin de jeu (EVO-127) : `GameOverFeedbackSlot`, rendu tout en bas de l'écran avec `{ token, game, result }`,
 * seul point d'accroche : il pose `GameEndPrompt` (une fois par jour au plus, « Ne plus demander pour ceci » par jeu).
 * Les écrans de jeu vivent sous `/espace/jeux` et `/espace/cartes`, déjà comptés comme activité par l'aide contextuelle
 * (`features/help/calm.ts`) : aucune bulle d'aide pendant une partie.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { GameEndPrompt } from '../feedback/prompts';
import { Link } from 'react-router-dom';
import { Flame, Medal, RotateCcw, Swords, Trophy } from 'lucide-react';
import {
  fetchBoard, fetchScopes, gameLabels, scoreText, type GameBoardRow, type GameId, type GameResult, type GameScope, type PlayedGameId,
  type RoundGameId,
} from '../../integration/games';
import { ChallengeDialog } from './ChallengeDialog';

/** EVO-127 : invitation à donner son avis après un jeu (jamais après une partie trop rapide). */
export function GameOverFeedbackSlot({ token, game, result }: { token: string; game: PlayedGameId; result: GameResult }): ReactNode {
  // EVO-161 : le quiz court d'un défi n'a pas d'avis de fin de jeu à lui (il n'existe qu'au défi).
  if (result.flags.includes('too_fast') || game === 'quiz') return null;
  return <GameEndPrompt token={token} game={game} title={gameLabels[game].label} />;
}

/**
 * Bilan d'une partie : « 6 sur 6 réussis ». Paires cachées (EVO-147) : paires trouvées, coups et coups de pouce
 * (« 6 paires sur 6 en 9 coups », « Sans faute : 6 paires en 6 coups »).
 */
export function countText(result: GameResult): string {
  if (result.game === 'memory' && typeof result.moves === 'number') {
    const hints = result.hints ?? 0;
    if (result.correct === result.total && result.moves === result.total && !hints) return `Sans faute : ${result.total} paires en ${result.moves} coups`;
    const pairs = `${result.correct} paire${result.correct > 1 ? 's' : ''} sur ${result.total} en ${result.moves} coup${result.moves > 1 ? 's' : ''}`;
    return hints ? `${pairs}, ${hints} coup${hints > 1 ? 's' : ''} de pouce` : pairs;
  }
  return `${result.correct} sur ${result.total} réussi${result.correct > 1 ? 's' : ''}`;
}

/** Der, die, das chrono (EVO-147) : meilleure série de bonnes réponses de la partie, à partir de deux ; null sinon. */
export function streakText(result: GameResult): string | null {
  return typeof result.bestStreak === 'number' && result.bestStreak >= 2 ? `Meilleure série : ${result.bestStreak} d’affilée` : null;
}

/** Rang de l'élève dans son premier classement (cette semaine), ou null (quiz d'un défi : pas de classement d'école). */
function useRank(token: string, played: PlayedGameId, active: boolean) {
  const [rank, setRank] = useState<{ row: GameBoardRow; scope: GameScope } | null>(null);
  const game: GameId | null = played === 'quiz' ? null : played;
  useEffect(() => {
    if (!active || !game) return;
    let alive = true;
    fetchScopes(token).then(async ({ scopes }) => {
      const scope = scopes[0];
      if (!scope) return;
      const board = await fetchBoard(token, scope, game, game === 'mystery' ? 'day' : 'week');
      if (alive && board.me) setRank({ row: board.me, scope });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [active, game, token]);
  return rank;
}

export function GameOver({ token, result, onReplay, replayLabel = 'Rejouer', canChallenge = true, details }: {
  token: string; result: GameResult; onReplay?: () => void; replayLabel?: string; canChallenge?: boolean; details?: ReactNode;
}) {
  const [challenging, setChallenging] = useState(false);
  const tooFast = result.flags.includes('too_fast');
  const rank = useRank(token, result.game, !tooFast);
  const challenge = result.challenge;
  return (
    <section className="gm-over gm-stage" aria-labelledby="gm-over-title" role="status">
      <h2 id="gm-over-title">{`${gameLabels[result.game].label} : partie terminée`}</h2>
      <p className="gm-over-score">{result.score}<small> / {result.maxScore} points</small></p>
      <ul className="gm-badges">
        {result.personalBest && !tooFast && <li className="is-best"><Trophy size={15} aria-hidden="true" /> Nouveau record !</li>}
        {!result.personalBest && result.previousBest !== null && <li>Votre record : {scoreText(result.previousBest)}</li>}
        {result.weekBest !== null && <li>Meilleur de la semaine : {scoreText(result.weekBest)}</li>}
        {rank && <li><Medal size={15} aria-hidden="true" /> {rank.row.rank}{rank.row.rank === 1 ? 'er' : 'e'} · {rank.scope.name}</li>}
        <li>{countText(result)}</li>
        {streakText(result) && <li><Flame size={15} aria-hidden="true" /> {streakText(result)}</li>}
        {tooFast && <li className="is-warning">Partie trop rapide : elle ne compte ni pour les classements ni pour les défis.</li>}
        {result.flags.includes('late') && <li className="is-warning">Les réponses données après le temps imparti ne comptent pas.</li>}
      </ul>
      {challenge && (
        <p className="gm-muted">
          {challenge.beaten ? 'Défi battu, bravo !' : challenge.status === 'won' ? 'Vous aviez déjà battu ce défi.'
            : challenge.targetScore !== null ? `Défi : il fallait plus de ${challenge.targetScore} points. Retentez votre chance avant l’échéance.`
            : 'Défi relevé : votre meilleur score compte à la clôture.'}
        </p>
      )}
      {details}
      <div className="gm-actions">
        {onReplay && <button type="button" className="btn btn-primary" onClick={onReplay}><RotateCcw size={16} aria-hidden="true" /> {replayLabel}</button>}
        {canChallenge && result.game !== 'mystery' && !tooFast && (
          <button type="button" className="btn btn-soft" onClick={() => setChallenging(true)}><Swords size={16} aria-hidden="true" /> Défier un camarade</button>
        )}
        <Link className="btn btn-ghost" to={`/espace/jeux/classements?jeu=${result.game}`}><Medal size={16} aria-hidden="true" /> Classements</Link>
      </div>
      <GameOverFeedbackSlot token={token} game={result.game} result={result} />
      {challenging && (
        <ChallengeDialog token={token} game={result.game as RoundGameId} round={{ id: result.roundId, score: result.score }}
          onClose={() => setChallenging(false)} />
      )}
    </section>
  );
}
