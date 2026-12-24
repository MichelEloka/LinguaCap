/**
 * Score d'un jeu de cartes de « Mes cartes » (lot B) : bandeau court au-dessus du bilan des révisions (score recalculé
 * par le serveur, record, semaine, défi), « Défier un camarade », « Classements » et l'avis de fin de jeu (EVO-127).
 * EVO-147 : `details`, les mots ou corrections de la partie (fin d'une partie en direct), placés avant les actions et
 * l'avis, comme dans la fin commune (GameOver).
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Flame, Medal, Swords, Trophy } from 'lucide-react';
import { gameLabels, scoreText, type GameResult, type RoundGameId } from '../../integration/games';
import { ChallengeDialog } from './ChallengeDialog';
import { GameOverFeedbackSlot, streakText } from './GameOver';
import './games.css';

export function RoundScore({ token, result, details, ranking = true }: {
  token: string; result: GameResult; details?: ReactNode;
  /** « Classements » (faux : déjà proposé à côté, fin d'une course en direct). */
  ranking?: boolean;
}) {
  const [challenging, setChallenging] = useState(false);
  const tooFast = result.flags.includes('too_fast');
  return (
    <section className="gm-stage gm-over" aria-label={`Score : ${gameLabels[result.game].label}`}>
      <p className="gm-over-score">{result.score}<small> / {result.maxScore} points</small></p>
      <ul className="gm-badges">
        {result.personalBest && !tooFast && <li className="is-best"><Trophy size={15} aria-hidden="true" /> Nouveau record !</li>}
        {!result.personalBest && result.previousBest !== null && <li>Votre record : {scoreText(result.previousBest)}</li>}
        {result.weekBest !== null && <li>Meilleur de la semaine : {scoreText(result.weekBest)}</li>}
        {result.challenge?.beaten && <li className="is-best">Défi battu, bravo !</li>}
        {streakText(result) && <li><Flame size={15} aria-hidden="true" /> {streakText(result)}</li>}
        {tooFast && <li className="is-warning">Partie trop rapide : elle ne compte ni pour les classements ni pour les défis.</li>}
      </ul>
      {details}
      <div className="gm-actions">
        {!tooFast && <button type="button" className="btn btn-soft btn-sm" onClick={() => setChallenging(true)}><Swords size={15} aria-hidden="true" /> Défier un camarade</button>}
        {ranking && <Link className="btn btn-ghost btn-sm" to={`/espace/jeux/classements?jeu=${result.game}`}><Medal size={15} aria-hidden="true" /> Classements</Link>}
      </div>
      <GameOverFeedbackSlot token={token} game={result.game} result={result} />
      {challenging && <ChallengeDialog token={token} game={result.game as RoundGameId} round={{ id: result.roundId, score: result.score }} onClose={() => setChallenging(false)} />}
    </section>
  );
}
