/**
 * Défi LinguaKlar du jour (EVO-161), `/espace/jeux/defi-du-jour[?defi=<id>][&classement=<id>]` : chaque jour à 17 h, un
 * jeu ou un quiz court tiré des cours du niveau de l'élève, ouvert 24 heures, et les défis envoyés par l'équipe
 * LinguaKlar au niveau (pictogramme de la marque).
 *
 * - Défis ouverts : jeu, contenu, fermeture, joueurs classés, trois premiers, ma partie (score et place) ; « Jouer »
 *   passe par un écran de départ (une seule partie compte, abandonnée elle ne se rejoue pas), « Reprendre ma partie »
 *   reprend la manche en cours ;
 * - partie : le plateau du jeu (celui des parties en direct) ou le quiz court, écran concentré ; fin : score, place au
 *   classement du niveau, corrections ;
 * - défis fermés des 7 derniers jours et leurs classements (« Prénom I. », points puis temps) ; prochain défi du jour.
 * `?defi=` : lien d'un avis (ouverture, annulation, résultats) ; le défi est mis en avant, son classement s'ouvre s'il est
 * fermé. Relu au signal `games` et à l'ouverture ou la fermeture d'un défi.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Clock, ListOrdered, Medal, Play, Trophy, Users } from 'lucide-react';
import { Badge, PageHeading } from '../../components/ui';
import { Callout, Drawer, SkeletonCard } from '../../design/kit';
import { LogoMark } from '../../components/Logo';
import { useLive } from '../../integration/live';
import { gameLabels, scoreText, type GameResult, type GameRound } from '../../integration/games';
import { parisWhen } from '../../integration/live-linguaklar';
import { durationText } from '../../integration/live-race';
import {
  dailyContentText, dailyGameLine, dailyStatusLabels, dailyStatusTones, fetchDaily, fetchDailyDetail, leftText, playDaily,
  type DailyBoardRow, type DailyChallenge, type DailyDetail, type DailyMyPlay,
} from '../../integration/daily-challenges';
import { errorText, newClientId } from '../exchanges/common';
import { rankText } from '../live-quiz/live-ui';
import { GameOverFeedbackSlot } from './GameOver';
import { RoundCorrections } from './RoundCorrections';
import { RoundPlay } from './RoundPlay';
import './games.css';
import '../live-quiz/live-quiz.css';
import './daily.css';

type Stage =
  | { kind: 'ready'; challenge: DailyChallenge }
  | { kind: 'playing'; challenge: DailyChallenge; round: GameRound }
  | { kind: 'over'; challenge: DailyChallenge; round: GameRound; result: GameResult };

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const players = (count: number) => `${count} joueur${count > 1 ? 's' : ''} classé${count > 1 ? 's' : ''}`;

export function DailyChallengePage({ token }: { token: string }) {
  const [params, setParams] = useSearchParams();
  const highlighted = params.get('defi');
  const boardOf = params.get('classement');
  const live = useLive('games:daily', () => fetchDaily(token), { kinds: ['games'] });
  const [stage, setStage] = useState<Stage | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const overview = live.data;
  const offset = useMemo(() => (overview ? Date.parse(overview.serverTime) - Date.now() : 0), [overview]);

  // Un défi qui ferme ou le défi du jour qui ouvre dans l'heure : relecture à ce moment-là.
  useEffect(() => {
    if (!overview) return undefined;
    const moments = [overview.nextDailyAt, ...overview.open.map((challenge) => challenge.closesAt)]
      .map((at) => Date.parse(at) - offset - Date.now()).filter((wait) => wait > 0 && wait < 3_600_000).sort((a, b) => a - b);
    if (!moments.length) return undefined;
    const timer = window.setTimeout(() => { void live.reload(); }, moments[0] + 1500);
    return () => window.clearTimeout(timer);
  }, [overview, offset, live]);

  const openBoard = (id: string) => setParams((current) => { const next = new URLSearchParams(current); next.set('classement', id); return next; });
  const closeBoard = () => setParams((current) => { const next = new URLSearchParams(current); next.delete('classement'); return next; }, { replace: true });

  // Lien d'un avis de résultats (ou d'un défi fermé) : son classement s'ouvre, une fois.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!highlighted || boardOf || opened.current === highlighted || !overview) return;
    if (overview.recent.some((challenge) => challenge.id === highlighted && challenge.status === 'closed')) {
      opened.current = highlighted;
      openBoard(highlighted);
    }
  }, [highlighted, boardOf, overview]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(challenge: DailyChallenge) {
    setBusy(challenge.id);
    setProblem('');
    try {
      const round = await playDaily(token, challenge.id, newClientId());
      setStage({ kind: 'playing', challenge, round });
    } catch (failure) {
      setProblem(errorText(failure));
      setStage(null);
      void live.reload();
    } finally {
      setBusy(null);
    }
  }
  const choose = (challenge: DailyChallenge) => (challenge.me?.resumable ? void start(challenge) : setStage({ kind: 'ready', challenge }));

  if (stage?.kind === 'playing') {
    const { challenge, round } = stage;
    return (
      <div className="gm-page lc-enter">
        <RoundPlay token={token} round={round} title={gameLabels[round.game].label} eyebrow={`${challenge.title} · niveau ${challenge.levelCode}`}
          abandonText={<p>Votre partie ne comptera pas au classement du niveau et vous ne pourrez pas rejouer ce défi.</p>}
          onFinished={(result) => { setStage({ kind: 'over', challenge, round, result }); void live.reload(); }}
          onAbandoned={() => { setStage(null); void live.reload(); }}
          onFailed={(message) => { setProblem(message); setStage(null); void live.reload(); }} />
      </div>
    );
  }
  if (stage?.kind === 'ready') {
    return (
      <div className="gm-page lc-enter">
        <DailyReady challenge={stage.challenge} serverNow={Date.now() + offset} busy={busy === stage.challenge.id} problem={problem}
          onStart={() => { void start(stage.challenge); }} onBack={() => { setProblem(''); setStage(null); }} />
      </div>
    );
  }
  if (stage?.kind === 'over') {
    const { challenge } = stage;
    return (
      <div className="gm-page lc-enter">
        <DailyOver token={token} challenge={challenge} round={stage.round} result={stage.result}
          onBoard={() => { setStage(null); openBoard(challenge.id); }} onBack={() => setStage(null)} />
      </div>
    );
  }

  const invited = highlighted ? [...(overview?.open ?? []), ...(overview?.recent ?? [])].find((challenge) => challenge.id === highlighted) : undefined;
  return (
    <div className="gm-page lq-lk-page dc-page lc-enter">
      <PageHeading eyebrow="Jouer avec tout votre niveau" title="Défi LinguaKlar du jour"
        description={overview?.levelCode
          ? `Chaque jour à 17 h, un jeu ou un quiz court tiré des cours du niveau ${overview.levelCode}, ouvert 24 heures. Une seule partie compte pour le classement du niveau.`
          : 'Chaque jour à 17 h, un jeu ou un quiz court tiré des cours de votre niveau, ouvert 24 heures.'}
        action={<Link className="btn btn-outline" to="/espace/jeux">Tous les jeux</Link>} />
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {live.loading ? <SkeletonCard lines={4} label="Chargement des défis…" /> : !overview ? (
        <div role="alert"><Callout tone="warning" title="Défis indisponibles"><p>{live.error ? errorText(live.error) : 'Réessayez dans un instant.'}</p></Callout></div>
      ) : !overview.levelCode ? (
        <Callout tone="info" title="Pas encore de niveau"><p>Commencez un parcours pour jouer avec les élèves de votre niveau.</p></Callout>
      ) : (
        <>
          {highlighted && invited?.status === 'cancelled' && (
            <Callout tone="warning" title="Défi annulé"><p>L’équipe LinguaKlar a annulé ce défi : le prochain défi du jour ouvre à 17 h.</p></Callout>
          )}
          {highlighted && !invited && (
            <Callout tone="info" title="Ce défi n’est plus visible"><p>Il est fermé depuis plus de 7 jours ou n’existe plus : jouez celui du jour.</p></Callout>
          )}

          <section className="gm-section" aria-labelledby="dc-open">
            <h2 id="dc-open">Ouvert maintenant</h2>
            {overview.open.length === 0 ? (
              <p className="gm-muted">{`Aucun défi ouvert pour l’instant : le prochain ouvre ${parisWhen(overview.nextDailyAt)}.`}</p>
            ) : (
              <div className="lq-lk-grid">
                {overview.open.map((challenge) => (
                  <DailyCard key={challenge.id} challenge={challenge} serverNow={Date.now() + offset} highlighted={challenge.id === highlighted}
                    busy={busy === challenge.id} onPlay={() => choose(challenge)} onBoard={() => openBoard(challenge.id)} />
                ))}
              </div>
            )}
            <p className="dc-next"><CalendarClock size={16} aria-hidden="true" />{` Prochain défi du jour : ${parisWhen(overview.nextDailyAt)} (heure de Paris).`}</p>
          </section>

          <section className="gm-section" aria-labelledby="dc-recent">
            <h2 id="dc-recent">Défis des 7 derniers jours</h2>
            {overview.recent.length === 0 ? <p className="gm-muted">Aucun défi fermé cette semaine.</p> : (
              <ul className="lq-lk-list dc-recent">
                {overview.recent.map((challenge) => (
                  <li key={challenge.id} className={challenge.id === highlighted ? 'is-highlighted' : ''}>
                    <span className="lq-lk-mark" aria-hidden="true"><LogoMark size={26} /></span>
                    <span>
                      <strong>{challenge.title}</strong>
                      <small className="muted">{`${capitalize(parisWhen(challenge.opensAt))} · ${dailyGameLine(challenge)} · ${players(challenge.players)}`}</small>
                      <small>{mineText(challenge.me, challenge.players)}</small>
                    </span>
                    <Badge tone={dailyStatusTones[challenge.status]}>{dailyStatusLabels[challenge.status]}</Badge>
                    {challenge.status !== 'cancelled' && (
                      <span className="lq-lk-actions">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => openBoard(challenge.id)}>
                          <ListOrdered size={15} aria-hidden="true" /> Classement
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {boardOf && <BoardDrawer token={token} challengeId={boardOf} onClose={closeBoard} />}
    </div>
  );
}

/** Ma partie d'un défi, en une ligne. */
function mineText(me: DailyMyPlay | null, count: number): string {
  if (!me) return 'Vous n’avez pas joué ce défi.';
  if (me.status === 'finished' && me.score !== null) {
    return `Votre partie : ${scoreText(me.score)}${me.rank ? ` · ${rankText(me.rank)} sur ${count}` : ''}`;
  }
  if (me.status === 'playing' && me.resumable) return 'Partie en cours : reprenez-la avant la fermeture du défi.';
  if (me.status === 'abandoned') return 'Partie abandonnée : elle ne compte pas au classement.';
  return 'Partie inachevée ou trop rapide : elle ne compte pas au classement.';
}

function DailyCard({ challenge, serverNow, highlighted, busy, onPlay, onBoard }: {
  challenge: DailyChallenge; serverNow: number; highlighted: boolean; busy: boolean; onPlay: () => void; onBoard: () => void;
}) {
  const me = challenge.me;
  const canPlay = !me || me.resumable;
  return (
    <article className={`lq-lk-live dc-card${highlighted ? ' is-highlighted' : ''}`} aria-labelledby={`dc-${challenge.id}`}>
      <header>
        <span className="lq-lk-mark"><LogoMark size={36} /></span>
        <div>
          <h3 id={`dc-${challenge.id}`}>{challenge.title}</h3>
          <p className="muted">{dailyGameLine(challenge)}</p>
        </div>
        <Badge tone={dailyStatusTones[challenge.status]}>{dailyStatusLabels[challenge.status]}</Badge>
      </header>
      <p className="dc-card-text">{challenge.kind === 'team' ? 'Envoyé par l’équipe LinguaKlar à tout le niveau. ' : ''}{gameLabels[challenge.game].description}</p>
      <ul className="gm-card-stats">
        <li><Clock size={13} aria-hidden="true" /> {`Ferme dans ${leftText(Date.parse(challenge.closesAt) - serverNow)}`}</li>
        <li><Users size={13} aria-hidden="true" /> {players(challenge.players)}</li>
      </ul>
      {me && (
        <p className={`dc-mine${me.status === 'finished' ? ' is-finished' : ''}`}>
          {me.status === 'finished' && <Trophy size={15} aria-hidden="true" />}{mineText(me, challenge.players)}
        </p>
      )}
      {challenge.top.length > 0 && <TopRows rows={challenge.top} />}
      <div className="lq-lk-actions">
        {canPlay && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onPlay} aria-label={`${me?.resumable ? 'Reprendre ma partie' : 'Jouer'} : ${challenge.title}`}>
            <Play size={16} aria-hidden="true" /> {me?.resumable ? 'Reprendre ma partie' : 'Jouer'}
          </button>
        )}
        <button type="button" className="btn btn-outline" onClick={onBoard} aria-label={`Classement : ${challenge.title}`}>
          <ListOrdered size={16} aria-hidden="true" /> Classement
        </button>
      </div>
    </article>
  );
}

/** Trois premiers du défi. */
function TopRows({ rows }: { rows: DailyBoardRow[] }) {
  return (
    <ol className="dc-top" aria-label="Trois premiers">
      {rows.map((row, index) => (
        <li key={`${row.rank}-${row.name}-${index}`} className={row.me ? 'is-me' : ''}>
          <span className={`dc-top-rank is-${Math.min(row.rank, 3)}`}>{rankText(row.rank)}</span>
          <span className="dc-top-name">{row.me ? `${row.name} (vous)` : row.name}</span>
          <span className="dc-top-score">{row.score.toLocaleString('fr-FR')}</span>
        </li>
      ))}
    </ol>
  );
}

function DailyReady({ challenge, serverNow, busy, problem, onStart, onBack }: {
  challenge: DailyChallenge; serverNow: number; busy: boolean; problem: string; onStart: () => void; onBack: () => void;
}) {
  const info = gameLabels[challenge.game];
  return (
    <section className="gm-shell" aria-labelledby="dc-ready-title">
      <div className="gm-shell-head">
        <div><p className="eyebrow">{`${challenge.title} · niveau ${challenge.levelCode}`}</p><h1 id="dc-ready-title">{info.label}</h1></div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" /> Retour aux défis</button>
      </div>
      <div className="gm-stage gm-ready">
        <span className="gm-card-icon" aria-hidden="true"><LogoMark size={22} /></span>
        <p>{info.description}</p>
        <ul className="dc-rules">
          <li>{`${capitalize(dailyContentText(challenge.game, challenge.itemCount))} tiré${['quiz', 'memory', 'sentence'].includes(challenge.game) ? 'e' : ''}${challenge.itemCount > 1 ? 's' : ''} des cours du niveau ${challenge.levelCode}, les mêmes pour tous.`}</li>
          <li>Une seule partie : elle compte pour le classement du niveau dès qu’elle est terminée.</li>
          <li>Abandonnée ou inachevée, elle ne compte pas et ne se rejoue pas.</li>
          <li>{`Le défi ferme dans ${leftText(Date.parse(challenge.closesAt) - serverNow)}.`}</li>
        </ul>
        {problem && <div role="alert"><Callout tone="warning" title="Partie impossible pour le moment"><p>{problem}</p></Callout></div>}
        <button type="button" className="btn btn-primary btn-lg" onClick={onStart} disabled={busy}>
          <Play size={18} aria-hidden="true" /> {busy ? 'Préparation…' : 'Commencer'}
        </button>
      </div>
    </section>
  );
}

function DailyOver({ token, challenge, round, result, onBoard, onBack }: {
  token: string; challenge: DailyChallenge; round: GameRound; result: GameResult; onBoard: () => void; onBack: () => void;
}) {
  const [detail, setDetail] = useState<DailyDetail | null>(null);
  useEffect(() => {
    let alive = true;
    fetchDailyDetail(token, challenge.id).then((value) => { if (alive) setDetail(value); }, () => undefined);
    return () => { alive = false; };
  }, [challenge.id, token]);
  const tooFast = result.flags.includes('too_fast');
  const mine = detail?.mine ?? null;
  return (
    <section className="gm-shell" aria-labelledby="dc-over-title">
      <div className="gm-shell-head">
        <div><p className="eyebrow">{`${challenge.title} · niveau ${challenge.levelCode}`}</p><h1>{gameLabels[result.game].label}</h1></div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" /> Retour aux défis</button>
      </div>
      <div className="gm-over gm-stage" role="status">
        <h2 id="dc-over-title">Partie terminée</h2>
        <p className="gm-over-score">{result.score}<small> / {result.maxScore} points</small></p>
        <ul className="gm-badges">
          {!tooFast && mine && detail && (
            <li className="is-best"><Medal size={15} aria-hidden="true" /> {`${rankText(mine.rank)} sur ${detail.challenge.players} au niveau ${challenge.levelCode}`}</li>
          )}
          <li>{`${result.correct} sur ${result.total} réussi${result.correct > 1 ? 's' : ''}`}</li>
          {result.personalBest && !tooFast && result.game !== 'quiz' && <li className="is-best"><Trophy size={15} aria-hidden="true" /> Nouveau record !</li>}
          {tooFast && <li className="is-warning">Partie trop rapide : elle ne compte pas au classement du défi.</li>}
          {result.flags.includes('late') && <li className="is-warning">Les réponses données après le temps imparti ne comptent pas.</li>}
        </ul>
        {!tooFast && <p className="gm-muted">{`Votre place peut encore changer jusqu’à la fermeture du défi, ${parisWhen(challenge.closesAt)} : vous recevrez alors votre résultat.`}</p>}
        <RoundCorrections round={round} result={result} />
        <div className="gm-actions">
          <button type="button" className="btn btn-primary" onClick={onBoard}><ListOrdered size={16} aria-hidden="true" /> Voir le classement</button>
          <Link className="btn btn-outline" to="/espace/jeux">Tous les jeux</Link>
        </div>
        <GameOverFeedbackSlot token={token} game={result.game} result={result} />
      </div>
    </section>
  );
}

/** Classement d'un défi : 50 premiers, ma place si je suis plus loin ; points, puis temps le plus court. */
function BoardDrawer({ token, challengeId, onClose }: { token: string; challengeId: string; onClose: () => void }) {
  const [data, setData] = useState<DailyDetail | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let alive = true;
    fetchDailyDetail(token, challengeId).then((value) => { if (alive) setData(value); }, (failure) => { if (alive) setProblem(errorText(failure)); });
    return () => { alive = false; };
  }, [token, challengeId]);
  const challenge = data?.challenge;
  const rows = data ? [...data.board, ...(data.mine && !data.board.some((row) => row.me) ? [data.mine] : [])] : [];
  return (
    <Drawer title={challenge ? `Classement · ${challenge.title}` : 'Classement'} onClose={onClose} wide
      description={challenge ? `Niveau ${challenge.levelCode} · ${gameLabels[challenge.game].label} · ${challenge.status === 'open'
        ? `ferme ${parisWhen(challenge.closesAt)}` : `fermé ${parisWhen(challenge.closesAt)}`} · ${players(challenge.players)}` : undefined}>
      {problem ? <p className="inline-message warning" role="alert">{problem}</p> : !data || !challenge ? <SkeletonCard lines={4} label="Chargement du classement…" /> : (
        <div className="dc-board">
          {rows.length === 0 ? (
            <p className="gm-muted">{challenge.status === 'open' ? 'Personne n’a encore terminé ce défi : soyez le premier !' : 'Personne n’a terminé ce défi.'}</p>
          ) : (
            <table className="lq-lk-table">
              <thead><tr><th scope="col">Rang</th><th scope="col">Joueur</th><th scope="col">Temps</th><th scope="col">Points</th></tr></thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.rank}-${row.name}-${index}`} className={row.me ? 'is-me' : ''}>
                    <td>{rankText(row.rank)}</td>
                    <td>{row.me ? `${row.name} (vous)` : row.name}</td>
                    <td>{durationText(row.durationMs)}</td>
                    <td>{row.score.toLocaleString('fr-FR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="gm-muted">Classement du niveau : les points, puis le temps le plus court. Seuls le prénom et l’initiale du nom s’affichent.</p>
        </div>
      )}
    </Drawer>
  );
}
