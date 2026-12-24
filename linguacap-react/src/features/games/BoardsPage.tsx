/**
 * Classements des jeux (/espace/jeux/classements, lot B, EVO-121) : école ou classe (`?ecole=` ou `?classe=`
 * présélectionne), jeu (`?jeu=`), période (cette semaine, depuis toujours, aujourd'hui pour le mot mystère). Ex æquo au
 * même rang ; un élève retiré du classement s'y voit seul. Un classement se relit à l'affichage (aucun signal à toute
 * l'école) et au signal `games` de ses propres records.
 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Medal } from 'lucide-react';
import { EmptyState, PageHeading } from '../../components/ui';
import { Avatar, Callout, Card, Segmented, SkeletonCard } from '../../design/kit';
import { useLive } from '../../integration/live';
import { errorText } from '../cards/cards-data';
import {
  fetchBoard, fetchScopes, gameIds, gameLabels, periodLabels, scoreText, type GameBoard, type GameId, type GamePeriod, type GameScope,
} from '../../integration/games';
import { ClassmateName } from '../classmate/ClassmateLink';
// Rangs (sc-ranks) : styles des classements de l'école, chargés ici aussi quand la page s'ouvre en premier.
import '../school/school.css';
import './games.css';

export function BoardsPage({ token, teacher = false }: { token: string; teacher?: boolean }) {
  const [search, setSearch] = useSearchParams();
  const scopesLive = useLive<{ scopes: GameScope[] }>('games:scopes', () => fetchScopes(token), { kinds: ['school', 'classes'] });
  const scopes = scopesLive.data?.scopes ?? [];
  const wantedSchool = search.get('ecole');
  const wantedClass = search.get('classe');
  const asked = scopes.find((scope) => (scope.kind === 'school' && scope.id === wantedSchool) || (scope.kind === 'class' && scope.id === wantedClass));
  const [scopeKey, setScopeKey] = useState<string | null>(null);
  const scope = scopes.find((item) => `${item.kind}:${item.id}` === scopeKey) ?? asked ?? scopes[0] ?? null;
  const askedGame = search.get('jeu') as GameId | null;
  const [game, setGame] = useState<GameId>(askedGame && gameIds.includes(askedGame) ? askedGame : 'memory');
  const askedPeriod = search.get('periode') as GamePeriod | null;
  const [period, setPeriod] = useState<GamePeriod>(askedPeriod && ['week', 'all', 'day'].includes(askedPeriod) ? askedPeriod : 'week');
  useEffect(() => { if (period === 'day' && game !== 'mystery') setPeriod('week'); }, [game, period]);
  const board = useLive<GameBoard>(scope ? `games:board:${scope.kind}:${scope.id}:${game}:${period}` : null,
    () => fetchBoard(token, scope as GameScope, game, period), { kinds: ['games'] });

  function choose(next: { scope?: string; game?: GameId }) {
    const params = new URLSearchParams(search);
    if (next.game) { setGame(next.game); params.set('jeu', next.game); }
    if (next.scope) {
      setScopeKey(next.scope);
      const [kind, id] = next.scope.split(':');
      params.delete('ecole');
      params.delete('classe');
      params.set(kind === 'school' ? 'ecole' : 'classe', id);
    }
    setSearch(params, { replace: true });
  }

  const periods: { value: GamePeriod; label: string }[] = [{ value: 'week', label: periodLabels.week }, { value: 'all', label: periodLabels.all },
    ...(game === 'mystery' ? [{ value: 'day' as const, label: periodLabels.day }] : [])];
  const data = board.data;
  const shared = (rank: number) => (data?.rows.filter((row) => row.rank === rank).length ?? 0) > 1;

  return (
    <div className="gm-page lc-enter">
      <PageHeading eyebrow="Jeux" title="Classements"
        description={teacher ? 'Les meilleurs scores des élèves de votre école et de vos classes, jeu par jeu.' : 'Les meilleurs scores de votre école et de vos classes, jeu par jeu. Le classement de la semaine repart à zéro le lundi.'}
        action={teacher ? undefined : <Link className="btn btn-outline gm-all" to="/espace/jeux">Tous les jeux</Link>} />
      {scopesLive.loading ? <SkeletonCard lines={4} label="Chargement des classements…" /> : !scope ? (
        <EmptyState icon={<Medal size={26} />} title="Pas encore de classement"
          description="Rejoignez une école ou une classe pour vous mesurer à vos camarades (les écoles peuvent aussi désactiver le classement)." />
      ) : (
        <Card title={`${gameLabels[game].label} · ${scope.name}`} icon={<Medal size={18} />}>
          <div className="gm-toolbar">
            {scopes.length > 1 && (
              <label>Classement
                <select value={`${scope.kind}:${scope.id}`} onChange={(event) => choose({ scope: event.target.value })}>
                  {scopes.map((item) => <option key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`}>{item.kind === 'school' ? `École · ${item.name}` : `Classe · ${item.name}`}</option>)}
                </select>
              </label>
            )}
            <label>Jeu
              <select value={game} onChange={(event) => choose({ game: event.target.value as GameId })}>
                {gameIds.map((value) => <option key={value} value={value}>{gameLabels[value].label}</option>)}
              </select>
            </label>
            <Segmented<GamePeriod> label="Période" value={period} options={periods} onChange={setPeriod} />
          </div>
          {data?.hidden && !teacher && (
            <Callout tone="info" title="Vous êtes retiré du classement">
              Les autres élèves ne vous y voient pas. <Link to="/espace/profil?onglet=preferences">Modifier dans Mon profil › Préférences</Link>
            </Callout>
          )}
          {board.loading ? <SkeletonCard lines={4} label="Chargement du classement…" /> : !data ? (
            <Callout tone="warning">{board.error ? errorText(board.error) : 'Le classement est momentanément indisponible.'}</Callout>
          ) : data.rows.length ? (
            <ol className="sc-ranks" aria-label={`Classement : ${gameLabels[game].label}, ${periodLabels[period].toLowerCase()}`}>
              {data.rows.map((row) => (
                <li key={row.learnerId} className={`sc-rank${row.me ? ' is-me' : ''}`} aria-current={row.me ? 'true' : undefined}>
                  <span className="sc-rank-number">{row.rank}{shared(row.rank) && <small>ex æquo</small>}</span>
                  <Avatar name={row.name} src={row.photoUrl} id={row.learnerId} size={32} />
                  <span className="sc-rank-name"><ClassmateName id={row.learnerId} name={row.name} me={row.me} enabled={!teacher} />{row.me && <> (vous)</>}</span>
                  <span className="sc-rank-value">{scoreText(row.score)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState icon={<Medal size={26} />} title="Personne n’est encore classé"
              description={period === 'week' ? 'Les scores de la semaine repartent de zéro chaque lundi : à vous de jouer !' : 'Jouez une partie pour ouvrir le classement.'} />
          )}
        </Card>
      )}
    </div>
  );
}
