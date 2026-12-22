/**
 * Profil d'un camarade (EVO-151), `/espace/camarades/<learnerId>` : « Prénom I. », photo, école et classes en commun,
 * niveau et progression vers l'objectif, points et rang de la semaine, série de jours, séances faites, meilleurs scores aux
 * jeux (côte à côte avec les siens) et bilan des défis échangés. Jamais de résultat d'examen détaillé, de réponse ni de
 * message. Un camarade retiré du classement ne montre que son identité, les liens communs et le bilan des défis.
 *
 * « Défier » : défi en différé sur n'importe quel jeu ou en direct (partie privée à deux, 2 minutes pour accepter ;
 * ChallengeDialog, destinataire choisi d'avance). `?defi=differe[&jeu=<jeu>]` (lien de l'avis « a refusé » ou « n'a
 * pas répondu ») ou `?defi=direct` ouvre le dialogue d'emblée. Ouvert depuis les listes des membres d'une classe, les
 * classements (école, classe, jeux) et « Mon école ».
 */
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, EyeOff, Gamepad2, MessageSquare, Swords, Target, Trophy, UsersRound } from 'lucide-react';
import { Badge, EmptyState, ProgressBar, type BadgeTone } from '../../components/ui';
import { Avatar, Callout, Card, SkeletonCard } from '../../design/kit';
import {
  classmateMessageHref, duelOutcomeLabels, fetchClassmate, type ClassmateChallenges, type ClassmateDuel, type ClassmateProfile,
  type DuelOutcome,
} from '../../integration/classmates';
import { gameLabels, notifyGamesChanged } from '../../integration/games';
import { useLive } from '../../integration/live';
import { errorText, plural } from '../exchanges/common';
import { ChallengeDialog, type ChallengeWhen, type DialogGame } from '../games/ChallengeDialog';
import './classmate.css';

const outcomeTones: Record<DuelOutcome, BadgeTone> = {
  won: 'green', lost: 'red', even: 'blue', played: 'neutral', pending: 'amber', declined: 'neutral', expired: 'neutral', cancelled: 'neutral',
};
const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const firstName = (name: string) => name.split(/\s+/)[0] || name;
const rankText = (rank: number) => (rank === 1 ? '1er' : `${rank}e`);

export function ClassmatePage({ token }: { token: string }) {
  const { learnerId = '' } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Lien d'un avis (« a refusé votre défi en direct ») : dialogue ouvert d'emblée, en différé, sur le jeu proposé.
  const [challenging, setChallenging] = useState<{ when: ChallengeWhen; game?: DialogGame } | null>(() => {
    const asked = params.get('defi');
    if (asked !== 'differe' && asked !== 'direct') return null;
    return { when: asked === 'direct' ? 'live' : 'later', game: (params.get('jeu') ?? undefined) as DialogGame | undefined };
  });
  const closeDialog = () => {
    setChallenging(null);
    if (params.has('defi')) setParams({}, { replace: true });
  };
  const live = useLive<ClassmateProfile>(`classmate:${learnerId}`, () => fetchClassmate(token, learnerId),
    { kinds: ['school', 'classes', 'games', 'learner'], minGapMs: 2_000 });
  const profile = live.data;
  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/espace/ecole'));
  const backButton = (
    <button type="button" className="btn btn-ghost btn-sm cm-back" onClick={back}>
      <ArrowLeft size={16} aria-hidden="true" /> Retour
    </button>
  );

  if (live.loading) {
    return <div className="cm-page">{backButton}<SkeletonCard lines={3} label="Chargement du profil…" /><SkeletonCard lines={4} /></div>;
  }
  if (!profile) {
    return (
      <div className="cm-page">
        {backButton}
        <Card>
          <EmptyState title="Profil indisponible" icon={<UsersRound size={26} />}
            description={live.error ? errorText(live.error) : 'Ce profil est momentanément indisponible.'}
            action={<Link className="btn btn-outline" to="/espace/ecole">Mon école</Link>} />
        </Card>
      </div>
    );
  }

  const links = [profile.school?.name, ...profile.classes.map((clazz) => `Classe ${clazz.name}`)].filter(Boolean) as string[];
  const who = firstName(profile.name);
  return (
    <div className="cm-page lc-enter">
      {backButton}
      <header className="cm-hero">
        <Avatar name={profile.name} src={profile.photoUrl} id={profile.learnerId} size={72} />
        <div className="cm-hero-text">
          <p className="eyebrow">{profile.me ? 'Votre profil' : 'Camarade'}</p>
          <h1 translate="no">{profile.name}</h1>
          {links.length > 0 && (
            <ul className="cm-links" aria-label="En commun">
              {links.map((link) => <li key={link}>{link}</li>)}
            </ul>
          )}
        </div>
        {!profile.me && (
          <div className="cm-actions">
            {profile.canChallenge && (
              <button type="button" className="btn btn-primary" onClick={() => setChallenging({ when: 'later' })}>
                <Swords size={17} aria-hidden="true" /> Défier
              </button>
            )}
            {profile.canMessage && (
              <Link className="btn btn-outline" to={classmateMessageHref(profile.learnerId)}>
                <MessageSquare size={17} aria-hidden="true" /> Écrire
              </Link>
            )}
          </div>
        )}
      </header>

      {profile.me && (
        <Callout tone="info" title="Votre profil vu par vos camarades">
          Ils vous voient en « Prénom I. », avec ces chiffres. {profile.hidden
            ? 'Vous êtes retiré du classement : ils ne voient ni votre niveau, ni vos points, ni vos scores.'
            : <>Pour ne plus apparaître dans les classements, <Link to="/espace/profil?onglet=preferences">changez-le dans Mon profil › Préférences</Link>.</>}
        </Callout>
      )}
      {profile.hidden && !profile.me ? (
        <Callout tone="info" title={`${who} ne partage pas ses statistiques`}>
          <span className="cm-hidden-note"><EyeOff size={16} aria-hidden="true" /> Cet élève s’est retiré du classement : ni niveau, ni points, ni rang, ni scores.</span>
        </Callout>
      ) : (
        <div className="cm-grid">
          <LevelCard profile={profile} />
          <WeekCard profile={profile} />
          <GamesCard profile={profile} who={who} />
        </div>
      )}
      {!profile.me && <ChallengesCard challenges={profile.challenges} who={who} onChallenge={profile.canChallenge ? () => setChallenging({ when: 'later' }) : null} />}

      {challenging && profile.canChallenge && (
        <ChallengeDialog token={token} defaultTo={{ kind: 'learner', id: profile.learnerId }} when={challenging.when} initialGame={challenging.game}
          onClose={closeDialog} onCreated={() => { closeDialog(); notifyGamesChanged(); void live.reload(); }} />
      )}
    </div>
  );
}

function LevelCard({ profile }: { profile: ClassmateProfile }) {
  const level = profile.level;
  return (
    <Card title="Progression" icon={<Target size={18} />}>
      {level && (level.targetLevel || level.currentLevel) ? (
        <div className="cm-level">
          <p className="cm-level-line">
            {level.currentLevel && <>Niveau en cours <span className="cm-tag" translate="no">{level.currentLevel}</span></>}
            {level.targetLevel && <>{level.currentLevel ? ' · ' : ''}Objectif <span className="cm-tag" translate="no">{level.targetLevel}</span></>}
          </p>
          {level.progressPercent !== null ? (
            <div className="cm-progress">
              <span><span>Parcours fait</span><strong>{`${level.progressPercent} %`}</strong></span>
              <ProgressBar value={level.progressPercent} label={`Progression de ${profile.name}`} />
            </div>
          ) : <p className="cm-muted">Pas de parcours en cours.</p>}
          {level.sessionsPlanned > 0 && (
            <p className="cm-fact"><CalendarCheck size={16} aria-hidden="true" />
              {`${plural(level.sessionsDone, 'séance faite', 'séances faites')} sur ${level.sessionsPlanned}`}</p>
          )}
        </div>
      ) : <p className="cm-muted">Pas encore de niveau visé.</p>}
    </Card>
  );
}

function WeekCard({ profile }: { profile: ClassmateProfile }) {
  return (
    <Card title="Cette semaine" icon={<Trophy size={18} />} description="Points depuis lundi : séances, exercices, missions et jours travaillés.">
      <p className="cm-points"><strong>{profile.week?.points ?? 0}</strong> pts</p>
      {profile.ranks.length > 0 && (
        <ul className="cm-ranks" aria-label="Rangs de la semaine">
          {profile.ranks.map((rank) => (
            <li key={`${rank.scope}-${rank.id}`}>
              <strong>{rankText(rank.rank)}</strong> sur {rank.total}
              <span className="cm-muted"> · {rank.scope === 'school' ? rank.name : `Classe ${rank.name}`}{rank.scope === 'school' && rank.level ? ` · objectif ${rank.level}` : ''}</span>
            </li>
          ))}
        </ul>
      )}
      {profile.streak && (
        <p className="cm-fact"><CalendarCheck size={16} aria-hidden="true" />
          {profile.streak.current > 0 ? `Série de ${plural(profile.streak.current, 'jour')}` : 'Pas de série en cours'}
          {profile.streak.best > 0 && <span className="cm-muted"> · record {plural(profile.streak.best, 'jour')}</span>}</p>
      )}
    </Card>
  );
}

function GamesCard({ profile, who }: { profile: ClassmateProfile; who: string }) {
  return (
    <Card title="Meilleurs scores aux jeux" icon={<Gamepad2 size={18} />}>
      {profile.games.length ? (
        <table className="cm-table">
          <caption className="sr-only">Meilleurs scores de tous les temps</caption>
          <thead><tr><th scope="col">Jeu</th><th scope="col" translate="no">{profile.me ? 'Vous' : who}</th>{!profile.me && <th scope="col">Vous</th>}</tr></thead>
          <tbody>
            {profile.games.map((game) => (
              <tr key={game.game}>
                <th scope="row">{gameLabels[game.game]?.label ?? game.game}</th>
                <td>{game.best ?? '—'}</td>
                {!profile.me && <td className={game.mine !== null && game.best !== null && game.mine > game.best ? 'is-ahead' : ''}>{game.mine ?? '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="cm-muted">{profile.me ? 'Jouez à un jeu pour voir vos records ici.' : 'Aucun score pour le moment.'}</p>}
    </Card>
  );
}

function duelLine(duel: ClassmateDuel, who: string) {
  const game = gameLabels[duel.game]?.label ?? duel.game;
  // Scores des deux côtés (vous – camarade) ; un seul connu : l'objectif à battre ou votre score.
  const scores = duel.myScore !== null && duel.theirScore !== null ? `${duel.myScore} – ${duel.theirScore}`
    : duel.theirScore !== null ? `Objectif ${duel.theirScore}` : duel.myScore !== null ? `Votre score ${duel.myScore}` : null;
  return { game, way: duel.direction === 'sent' ? `Vous avez défié ${who}` : `${who} vous a défié`, scores };
}

function ChallengesCard({ challenges, who, onChallenge }: { challenges: ClassmateChallenges | null; who: string; onChallenge: (() => void) | null }) {
  return (
    <Card title="Vos défis" icon={<Swords size={18} />} description={`Les défis en différé entre ${who} et vous.`}
      action={<Link className="text-link" to="/espace/jeux/defis">Tous mes défis</Link>}>
      {!challenges ? <p className="cm-muted">Le bilan des défis est momentanément indisponible.</p>
        : challenges.total === 0 ? (
          <EmptyState title="Pas encore de défi" icon={<Swords size={26} />} description={`Lancez un défi à ${who} sur le jeu de votre choix.`}
            action={onChallenge ? <button type="button" className="btn btn-outline" onClick={onChallenge}><Swords size={16} aria-hidden="true" /> Défier</button> : undefined} />
        ) : (
          <>
            <dl className="cm-tally">
              <div><dt>Gagnés</dt><dd>{challenges.won}</dd></div>
              <div><dt>Perdus</dt><dd>{challenges.lost}</dd></div>
              <div><dt>Égalités</dt><dd>{challenges.even}</dd></div>
              <div><dt>En cours</dt><dd>{challenges.open}</dd></div>
            </dl>
            <ul className="cm-duels" aria-label="Derniers défis">
              {challenges.recent.map((duel) => {
                const line = duelLine(duel, who);
                return (
                  <li key={duel.id}>
                    <Link className="cm-duel" to={`/espace/jeux/defis?defi=${encodeURIComponent(duel.id)}`}>
                      <span className="cm-duel-text"><strong>{line.game}</strong><small>{line.way} · {dayFormat.format(new Date(duel.createdAt))}</small></span>
                      {line.scores && <span className="cm-duel-score">{line.scores}</span>}
                      <Badge tone={outcomeTones[duel.outcome]}>{duelOutcomeLabels[duel.outcome]}</Badge>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
    </Card>
  );
}
