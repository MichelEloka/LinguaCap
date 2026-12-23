/**
 * Accueil des jeux : carte du défi LinguaKlar du jour (EVO-161, jeu du jour, fermeture, ma place) et jeux sur tout le
 * niveau (EVO-157, les jeux que le réservoir des cours publiés du niveau permet). Relus au signal `games`.
 */
import { Link } from 'react-router-dom';
import { BookOpenCheck, Clock, Trophy } from 'lucide-react';
import { LogoMark } from '../../components/Logo';
import { useLive } from '../../integration/live';
import { dailyContentText, dailyPath, fetchDaily, leftText } from '../../integration/daily-challenges';
import { gameLabels, levelGameHref, type RoundGameId } from '../../integration/games';
import { rankText } from '../live-quiz/live-ui';
import './daily.css';

export function DailyChallengeCard({ token }: { token: string }) {
  const live = useLive('games:daily', () => fetchDaily(token), { kinds: ['games'] });
  const overview = live.data;
  const today = overview?.open.find((challenge) => challenge.kind === 'daily') ?? overview?.open[0] ?? null;
  const offset = overview ? Date.parse(overview.serverTime) - Date.now() : 0;
  const me = today?.me ?? null;
  return (
    <article className="gm-card dc-home" aria-labelledby="gm-card-daily">
      <div className="gm-card-head">
        <span className="gm-card-icon" aria-hidden="true"><LogoMark size={20} /></span>
        <h3 id="gm-card-daily">Défi LinguaKlar du jour</h3>
      </div>
      <div className="gm-section">
        <p>Chaque jour à 17 h, un jeu ou un quiz court tiré des cours de votre niveau, ouvert 24 heures, avec le classement du niveau.</p>
        {today && (
          <ul className="gm-card-stats" aria-label="Défi du jour">
            <li>{`${gameLabels[today.game].label} · ${dailyContentText(today.game, today.itemCount)}`}</li>
            <li><Clock size={13} aria-hidden="true" /> {`Ferme dans ${leftText(Date.parse(today.closesAt) - (Date.now() + offset))}`}</li>
            {me?.status === 'finished' && me.rank && <li><Trophy size={13} aria-hidden="true" /> {`${rankText(me.rank)} sur ${today.players}`}</li>}
          </ul>
        )}
      </div>
      <div className="gm-card-actions">
        <Link className="btn btn-primary btn-sm" to={dailyPath(today?.id)}>
          {!today ? 'Voir les défis' : !me ? 'Relever le défi' : me.resumable ? 'Reprendre ma partie' : 'Voir le classement'}
        </Link>
      </div>
    </article>
  );
}

/** Jeux sur tout le niveau : un bouton par jeu que le réservoir du niveau permet. */
export function LevelGames({ level }: { level: { levelCode: string; games: RoundGameId[] } | null | undefined }) {
  if (!level || level.games.length === 0) return null;
  return (
    <section className="gm-section dc-level" aria-labelledby="gm-level-pool">
      <h2 id="gm-level-pool"><BookOpenCheck size={18} aria-hidden="true" /> {`Tout le niveau ${level.levelCode}`}</h2>
      <p className="gm-muted">Seul, avec les mots, les noms et les phrases de tous les cours publiés du niveau, même les modules que vous n’avez pas encore commencés.</p>
      <ul className="dc-level-games">
        {level.games.map((game) => (
          <li key={game}><Link className="btn btn-outline" to={levelGameHref(game)} aria-label={`Tout le niveau : ${gameLabels[game].label}`}>{gameLabels[game].label}</Link></li>
        ))}
      </ul>
    </section>
  );
}
