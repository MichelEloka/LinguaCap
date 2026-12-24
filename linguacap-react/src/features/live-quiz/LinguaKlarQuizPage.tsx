/**
 * Quiz LinguaKlar (EVO-140), `/espace/jeux/quiz-linguaklar[?partie=<id>][&classements=<id>]` : les quiz ouverts à tous les
 * élèves du niveau de l'élève, au nom de LinguaKlar (pictogramme de la marque). Salle ouverte 15 minutes avant le début
 * (rejoindre, reprendre), prochain quiz du calendrier, quiz des 7 derniers jours à rejouer seul, classements du direct
 * et des rejeux (jamais mêlés). Relu au signal `notifications` (invitation reçue) et à l'ouverture d'une salle.
 *
 * `?partie=` : lien d'une invitation (avis, notification) ; le quiz est mis en avant. `?classements=` : classements
 * ouverts (fin de partie).
 *
 * EVO-147 : sans salle ouverte, le prochain quiz est en tête avec le temps qui reste avant lui (et avant l'ouverture de
 * la salle) ; salle ouverte : temps avant le début ; classements lisibles d'un coup d'œil (rang, joueur, bonnes réponses,
 * points ; votre rang au-dessus de chaque tableau).
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarClock, Clock, DoorOpen, Hourglass, ListOrdered, Play, RotateCcw, Users } from 'lucide-react';
import { Badge, PageHeading, type BadgeTone } from '../../components/ui';
import { Callout, Card, Drawer, SkeletonCard } from '../../design/kit';
import { LogoMark } from '../../components/Logo';
import { useLive } from '../../integration/live';
import {
  joinLinguaKlarQuiz, levelStatusLabels, linguaKlarQuizzes, linguaKlarRankings, parisHour, parisWhen, replayLinguaKlarQuiz,
  scheduleDays, scheduleHour, type LevelGame, type LevelQuizStatus, type LevelRankings, type Ranking,
} from '../../integration/live-linguaklar';
import { errorText } from '../exchanges/common';
import { rankText } from './live-ui';
import '../games/games.css';
import './live-quiz.css';

export const levelStatusTones: Record<LevelQuizStatus, BadgeTone> = {
  scheduled: 'neutral', open: 'green', running: 'blue', finished: 'neutral', cancelled: 'red',
};

export function LinguaKlarQuizPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const highlighted = params.get('partie');
  const rankingsOf = params.get('classements');
  const live = useLive('live-linguaklar', () => linguaKlarQuizzes(token), { kinds: ['notifications', 'live'] });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const overview = live.data;

  // La salle d'un quiz programmé ouvre à son heure : relecture à ce moment-là (dans l'heure qui vient).
  useEffect(() => {
    const next = overview?.games.filter((game) => game.status === 'scheduled').map((game) => Date.parse(game.opensAt) - Date.now())
      .filter((wait) => wait > 0 && wait < 3_600_000).sort((a, b) => a - b)[0];
    if (next === undefined) return undefined;
    const timer = window.setTimeout(() => { void live.reload(); }, next + 1000);
    return () => window.clearTimeout(timer);
  }, [overview, live]);

  async function join(game: LevelGame) {
    setBusy(game.id);
    setProblem('');
    try {
      const view = await joinLinguaKlarQuiz(token, game.id);
      navigate(`/espace/quiz/jouer/${view.id}`);
    } catch (failure) {
      setProblem(errorText(failure));
      void live.reload();
    } finally {
      setBusy(null);
    }
  }

  async function replay(game: LevelGame) {
    if (game.replay.gameId && game.replay.status === 'playing') { navigate(`/espace/quiz/jouer/${game.replay.gameId}`); return; }
    setBusy(game.id);
    setProblem('');
    try {
      const view = await replayLinguaKlarQuiz(token, game.id);
      navigate(`/espace/quiz/jouer/${view.id}`);
    } catch (failure) {
      setProblem(errorText(failure));
      void live.reload();
    } finally {
      setBusy(null);
    }
  }

  const openRankings = (id: string) => setParams((current) => { const next = new URLSearchParams(current); next.set('classements', id); return next; });
  const closeRankings = () => setParams((current) => { const next = new URLSearchParams(current); next.delete('classements'); return next; }, { replace: true });

  const games = overview?.games ?? [];
  const now = games.filter((game) => game.status === 'open' || game.status === 'running');
  const upcoming = games.filter((game) => game.status === 'scheduled' || (game.status === 'cancelled' && Date.parse(game.startsAt) > Date.now()));
  const past = games.filter((game) => game.status === 'finished');
  const invited = highlighted ? games.find((game) => game.id === highlighted) : undefined;

  return (
    <div className="gm-page lq-lk-page lc-enter">
      <PageHeading eyebrow="Jouer avec tout votre niveau" title="Quiz LinguaKlar"
        description={overview?.levelCode
          ? `Le ${scheduleDays(overview.schedule)} à ${scheduleHour(overview.schedule)}, un quiz de ${overview.schedule.questionCount} questions pour tous les élèves du niveau ${overview.levelCode}. Manqué ? Rejouez-le seul pendant ${overview.schedule.replayDays} jours.`
          : 'Des quiz ouverts à tous les élèves d’un même niveau, trois soirs par semaine.'}
        action={<Link className="btn btn-outline gm-all" to="/espace/jeux">Tous les jeux</Link>} />
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {live.loading ? <SkeletonCard lines={4} label="Chargement des quiz LinguaKlar…" /> : !overview ? (
        <div role="alert"><Callout tone="warning" title="Quiz LinguaKlar indisponibles"><p>{live.error ? errorText(live.error) : 'Réessayez dans un instant.'}</p></Callout></div>
      ) : !overview.levelCode ? (
        <Callout tone="info" title="Pas encore de niveau"><p>Commencez un parcours pour jouer avec les élèves de votre niveau.</p></Callout>
      ) : (
        <>
          {highlighted && invited?.status === 'cancelled' && (
            <Callout tone="warning" title="Quiz annulé"><p>Ce quiz LinguaKlar n’aura pas lieu : le prochain est au calendrier ci-dessous.</p></Callout>
          )}
          {highlighted && !invited && (
            <Callout tone="info" title="Ce quiz n’est plus ouvert"><p>Il est terminé depuis plus de 7 jours ou n’existe plus : jouez le prochain.</p></Callout>
          )}

          <section className="gm-section" aria-labelledby="lk-now">
            <h2 id="lk-now">Maintenant</h2>
            {now.length === 0 ? (
              <NextQuiz game={upcoming.find((game) => game.status === 'scheduled') ?? null} startsAt={overview.nextSlotAt}
                opensAt={overview.nextOpensAt} questionCount={overview.schedule.questionCount} levelCode={overview.levelCode} />
            ) : (
              <div className="lq-lk-grid">
                {now.map((game) => <LiveCard key={game.id} game={game} busy={busy === game.id} highlighted={game.id === highlighted}
                  onJoin={() => join(game)} />)}
              </div>
            )}
          </section>

          <section className="gm-section" aria-labelledby="lk-next">
            <h2 id="lk-next">Prochains quiz</h2>
            <Card className="lq-lk-schedule" icon={<CalendarClock size={18} />} title="Calendrier"
              description={`Le ${scheduleDays(overview.schedule)} à ${scheduleHour(overview.schedule)} (heure de Paris), ${overview.schedule.questionCount} questions de ${overview.schedule.questionSeconds} secondes tirées de vos cours.`}>
              <ul className="lq-lk-list">
                {upcoming.map((game) => (
                  <li key={game.id} className={game.id === highlighted ? 'is-highlighted' : ''}>
                    <span><strong>{game.title}</strong><small className="muted">{`${capitalize(parisWhen(game.startsAt))} · salle ouverte à ${parisHour(game.opensAt)}`}</small></span>
                    <Badge tone={levelStatusTones[game.status]}>{levelStatusLabels[game.status]}</Badge>
                  </li>
                ))}
                {upcoming.length === 0 && overview.nextSlotAt && (
                  <li><span><strong>Prochain quiz</strong><small className="muted">{capitalize(parisWhen(overview.nextSlotAt))}</small></span></li>
                )}
              </ul>
            </Card>
          </section>

          <section className="gm-section" aria-labelledby="lk-past">
            <h2 id="lk-past">Quiz des 7 derniers jours</h2>
            {past.length === 0 ? <p className="gm-muted">Aucun quiz terminé cette semaine.</p> : (
              <ul className="lq-lk-list lq-lk-past">
                {past.map((game) => (
                  <li key={game.id} className={game.id === highlighted ? 'is-highlighted' : ''}>
                    <span><strong>{game.title}</strong>
                      <small className="muted">{`${capitalize(parisWhen(game.startsAt))} · ${game.players} joueur${game.players > 1 ? 's' : ''}`}
                        {game.joined ? ' · joué en direct' : game.replay.status === 'finished' ? ' · rejoué' : ''}</small></span>
                    <span className="lq-lk-actions">
                      {game.replay.available && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy === game.id} onClick={() => replay(game)}>
                          <RotateCcw size={15} aria-hidden="true" /> {game.replay.status === 'playing' ? 'Reprendre le rejeu' : 'Rejouer seul'}
                        </button>
                      )}
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => openRankings(game.id)}>
                        <ListOrdered size={15} aria-hidden="true" /> Classements
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      {rankingsOf && <RankingsDrawer token={token} gameId={rankingsOf} onClose={closeRankings} />}
    </div>
  );
}

/** Durée avant un instant, en mots : « Dans 2 jours et 3 h », « Dans 1 h 20 min », « Dans 12 min », « Dans 45 s ». */
export function untilText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 1) return hours ? `Dans ${days} jours et ${hours} h` : `Dans ${days} jours`;
  if (days === 1) return hours ? `Dans 1 jour et ${hours} h` : 'Dans 1 jour';
  if (hours >= 1) return minutes ? `Dans ${hours} h ${String(minutes).padStart(2, '0')} min` : `Dans ${hours} h`;
  if (minutes >= 1) return `Dans ${minutes} min`;
  return `Dans ${total} s`;
}

/** Relit l'heure : chaque seconde à moins de 2 minutes de l'instant, sinon toutes les 30 secondes. */
function useClock(at: string | null) {
  const [, setTick] = useState(0);
  const left = at ? Date.parse(at) - Date.now() : null;
  const step = left !== null && left < 120_000 ? 1000 : 30_000;
  useEffect(() => {
    if (!at) return undefined;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), step);
    return () => window.clearInterval(timer);
  }, [at, step]);
  return left;
}

/** Sans salle ouverte : le prochain quiz du niveau, le temps qui reste et l'ouverture de la salle (15 minutes avant). */
function NextQuiz({ game, startsAt, opensAt, questionCount, levelCode }: {
  game: LevelGame | null; startsAt: string | null; opensAt: string | null; questionCount: number; levelCode: string;
}) {
  const start = game?.startsAt ?? startsAt;
  const open = game?.opensAt ?? opensAt;
  const left = useClock(start);
  const toOpen = open ? Date.parse(open) - Date.now() : null;
  if (!start || left === null) {
    return <p className="gm-muted">Aucune salle ouverte pour l’instant. Elle ouvre 15 minutes avant chaque quiz : vous recevrez une invitation.</p>;
  }
  return (
    <article className="lq-lk-next" aria-labelledby="lk-next-title">
      <span className="lq-lk-mark"><LogoMark size={44} /></span>
      <div className="lq-lk-next-main">
        <p className="lq-eyebrow">Prochain quiz</p>
        <h3 id="lk-next-title">{game?.title ?? `Quiz LinguaKlar · ${levelCode}`}</h3>
        <p className="muted">{`${capitalize(parisWhen(start))} · ${game?.questionCount ?? questionCount} questions`}</p>
      </div>
      <div className="lq-lk-next-when" role="timer" aria-live="off">
        <strong>{untilText(left)}</strong>
        {open && toOpen !== null && <span><DoorOpen size={14} aria-hidden="true" />
          {toOpen > 0 ? `Salle ouverte à ${parisHour(open)}` : 'Salle bientôt ouverte'}</span>}
      </div>
      <p className="lq-lk-next-note">La salle ouvre 15 minutes avant : vous recevrez une invitation.</p>
    </article>
  );
}

function LiveCard({ game, busy, highlighted, onJoin }: { game: LevelGame; busy: boolean; highlighted: boolean; onJoin: () => void }) {
  const left = useClock(game.status === 'open' ? game.startsAt : null);
  return (
    <article className={`lq-lk-live${highlighted ? ' is-highlighted' : ''}`} aria-labelledby={`lk-${game.id}`}>
      <header>
        <span className="lq-lk-mark"><LogoMark size={36} /></span>
        <div>
          <h3 id={`lk-${game.id}`}>{game.title}</h3>
          <p className="muted">{`Animé par LinguaKlar · ${game.questionCount} questions`}</p>
        </div>
        <Badge tone={levelStatusTones[game.status]}>{levelStatusLabels[game.status]}</Badge>
      </header>
      <ul className="gm-card-stats">
        <li><Clock size={13} aria-hidden="true" /> {game.status === 'open' ? `Début à ${parisHour(game.startsAt)}` : `Commencé à ${parisHour(game.startsAt)}`}</li>
        {left !== null && left > 0 && <li className="lq-lk-left"><Hourglass size={13} aria-hidden="true" /> {untilText(left)}</li>}
        <li><Users size={13} aria-hidden="true" /> {`${game.players} joueur${game.players > 1 ? 's' : ''}`}</li>
      </ul>
      {game.canJoin ? (
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onJoin}>
          <Play size={16} aria-hidden="true" /> {game.joined ? 'Reprendre' : 'Rejoindre'}
        </button>
      ) : <p className="gm-muted">La dernière question a commencé : rejouez ce quiz après la fin.</p>}
    </article>
  );
}

/** Classements d'un quiz LinguaKlar : le direct et les rejeux, côte à côte (l'un sous l'autre sur téléphone). */
export function RankingsDrawer({ token, gameId, onClose }: { token: string; gameId: string; onClose: () => void }) {
  const [data, setData] = useState<LevelRankings | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let alive = true;
    linguaKlarRankings(token, gameId).then((value) => { if (alive) setData(value); }, (failure) => { if (alive) setProblem(errorText(failure)); });
    return () => { alive = false; };
  }, [token, gameId]);
  return (
    <Drawer title={data ? `Classements · ${data.title}` : 'Classements'} onClose={onClose} wide
      description={data ? `${capitalize(parisWhen(data.startsAt))} · le direct et les rejeux sont classés à part.` : undefined}>
      {problem ? <p className="inline-message warning" role="alert">{problem}</p> : !data ? <SkeletonCard lines={4} label="Chargement des classements…" /> : (
        <div className="lq-lk-boards">
          <RankingTable title="Direct" empty="Personne n’a joué ce quiz en direct." ranking={data.live} />
          <RankingTable title="Rejeux" empty="Personne n’a encore rejoué ce quiz." ranking={data.replays} />
        </div>
      )}
    </Drawer>
  );
}

function RankingTable({ title, empty, ranking }: { title: string; empty: string; ranking: Ranking }) {
  const meOutside = ranking.me && !ranking.top.some((row) => row.me) ? ranking.me : null;
  return (
    <section className="lq-lk-board" aria-label={`Classement : ${title}`}>
      <h3>{title} <small className="muted">{`· ${ranking.players} joueur${ranking.players > 1 ? 's' : ''}`}</small></h3>
      {ranking.me && <p className="lq-lk-mine">{`Votre rang : ${rankText(ranking.me.rank)} sur ${ranking.players}`}</p>}
      {ranking.players === 0 ? <p className="gm-muted">{empty}</p> : (
        <table className="lq-lk-table">
          <thead><tr><th scope="col">Rang</th><th scope="col">Joueur</th><th scope="col">Bonnes réponses</th><th scope="col">Points</th></tr></thead>
          <tbody>
            {[...ranking.top, ...(meOutside ? [meOutside] : [])].map((row, index) => (
              <tr key={`${row.rank}-${row.name}-${index}`} className={`${row.me ? 'is-me' : ''}${meOutside === row ? ' is-apart' : ''}`}>
                <td className="lq-lk-rank">{rankText(row.rank)}</td>
                <td>{row.name}{row.me ? ' (vous)' : ''}</td>
                <td>{row.correct}</td>
                <td>{row.score.toLocaleString('fr-FR')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
