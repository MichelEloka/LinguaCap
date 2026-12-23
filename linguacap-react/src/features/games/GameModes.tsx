/**
 * Jouer à plusieurs (EVO-154) : sous le départ en solo de chaque jeu, « Défier un camarade » (en différé, avec un score
 * à battre, ou en direct, à deux) et « Partie rapide en direct » (deux à quatre élèves du même niveau, le même tirage pour
 * tous). Le mot mystère du jour n'en a pas : c'est le même mot pour toute l'école, une partie par jour.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Swords, UsersRound } from 'lucide-react';
import type { RoundGameId } from '../../integration/games';
import { livePlayPath } from '../../integration/live-linguaklar';
import { ChallengeDialog } from './ChallengeDialog';
import './games.css';

export function OtherModes({ token, game }: { token: string; game: RoundGameId }) {
  const [challenging, setChallenging] = useState(false);
  return (
    <div className="gm-modes">
      <p className="gm-modes-title">Ou jouez à plusieurs</p>
      <div className="gm-modes-actions">
        <button type="button" className="btn btn-outline" onClick={() => setChallenging(true)}>
          <Swords size={16} aria-hidden="true" /> Défier un camarade
        </button>
        <Link className="btn btn-outline" to={livePlayPath({ game, launch: true })}>
          <UsersRound size={16} aria-hidden="true" /> Partie rapide en direct
        </Link>
      </div>
      <p className="gm-hint">Défi en différé ou en direct, ou partie rapide avec deux à quatre élèves de votre niveau : le même tirage pour tous.</p>
      {challenging && <ChallengeDialog token={token} game={game} onClose={() => setChallenging(false)} />}
    </div>
  );
}
