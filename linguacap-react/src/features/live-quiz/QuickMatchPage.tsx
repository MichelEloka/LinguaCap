/**
 * Partie rapide (EVO-141), `/espace/jeux/partie-rapide[?invitation=<id>]` : 10 questions de 15 secondes contre 1 à 3 élèves
 * du même niveau. Salle d'attente : battement toutes les 3 s ; seul, les élèves connectés du niveau sont invités tout de
 * suite, les autres par notification après 30 s ; dès le 2e joueur, la partie part après une courte attente (tout de
 * suite à 4) ; après 2 minutes seul, partie contre le parcours enregistré d'un vrai joueur (anonyme) ou annulation.
 *
 * Lien d'une invitation : la salle est rejointe si elle a une place ; complète ou terminée, l'écran le dit et propose
 * d'en lancer une (jamais de partie fantôme).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BellRing, Check, Hourglass, Play, Smartphone, UserRound, UsersRound, X } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, Card, SkeletonCard } from '../../design/kit';
import { requestPushDispatch } from '../../integration/push';
import {
  joinMatch, launchMatch, leaveMatch, matchInvitation, MATCH_HEARTBEAT_MS, playRecordedRun, remainingText, waitMatch,
  type LiveMatch, type LiveMatchInvitation,
} from '../../integration/live-linguaklar';
import { clockOffset } from '../../integration/live-quiz-channel';
import { errorText, newClientId } from '../exchanges/common';
import '../games/games.css';
import './live-quiz.css';

type Screen = { kind: 'idle'; note?: string } | { kind: 'invitation'; invitation: LiveMatchInvitation | null; problem?: string }
  | { kind: 'room'; match: LiveMatch };

export function QuickMatchPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const invitationId = params.get('invitation');
  const [screen, setScreen] = useState<Screen>(invitationId ? { kind: 'invitation', invitation: null } : { kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [offset, setOffset] = useState(0);
  const roomId = screen.kind === 'room' && screen.match.status === 'waiting' ? screen.match.id : null;
  const leaving = useRef<string | null>(null);

  const show = useCallback((match: LiveMatch) => {
    setOffset(clockOffset(match.serverTime));
    // Invitations push parties (30 s seul) : envoi immédiat demandé, comme après une action.
    if (match.invited === 'offline') requestPushDispatch(token, '/live/matches');
    if (match.status === 'started' && match.gameId) {
      leaving.current = null;
      navigate(`/espace/quiz/jouer/${match.gameId}`, { replace: true });
      return;
    }
    setScreen({ kind: 'room', match });
  }, [navigate, token]);

  // Lien d'une invitation : état de la salle (ouverte, complète, terminée, déjà rejointe).
  useEffect(() => {
    if (!invitationId) return undefined;
    let alive = true;
    matchInvitation(token, invitationId).then((invitation) => {
      if (!alive) return;
      if (invitation.state === 'joined' && invitation.gameId) navigate(`/espace/quiz/jouer/${invitation.gameId}`, { replace: true });
      else setScreen({ kind: 'invitation', invitation });
    }, (failure) => {
      if (alive) setScreen({ kind: 'invitation', invitation: null, problem: (failure as { status?: number }).status === 404
        ? 'Cette invitation n’est plus valable : la partie rapide n’existe plus.' : errorText(failure) });
    });
    return () => { alive = false; };
  }, [invitationId, token, navigate]);

  // Salle d'attente : battement toutes les 3 s (étapes, départ, invitations).
  useEffect(() => {
    if (!roomId) return undefined;
    let stopped = false;
    const beat = async () => {
      try {
        const next = await waitMatch(token, roomId);
        if (!stopped) show(next);
      } catch (failure) {
        if (!stopped) setProblem(errorText(failure));
      }
    };
    const timer = window.setInterval(() => { void beat(); }, MATCH_HEARTBEAT_MS);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [roomId, token, show]);

  // Départ de l'écran pendant l'attente : la place est libérée (au mieux).
  useEffect(() => {
    leaving.current = roomId;
    return undefined;
  }, [roomId]);
  useEffect(() => () => {
    if (leaving.current) void leaveMatch(token, leaving.current).catch(() => undefined);
  }, [token]);

  async function run(action: () => Promise<LiveMatch>) {
    setBusy(true);
    setProblem('');
    try {
      show(await action());
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const launch = () => {
    if (invitationId) setParams({}, { replace: true });
    void run(() => launchMatch(token, newClientId()));
  };
  const join = (id: string) => run(() => joinMatch(token, id)).then(() => setParams({}, { replace: true }));
  async function cancel(id: string) {
    setBusy(true);
    try {
      leaving.current = null;
      await leaveMatch(token, id);
    } catch { /* la salle se vide seule après 20 s */ }
    setBusy(false);
    setScreen({ kind: 'idle', note: 'Partie rapide annulée.' });
  }

  return (
    <div className="gm-page lq-match-page lc-enter">
      <PageHeading eyebrow="Jouer avec les élèves de votre niveau" title="Partie rapide"
        description="Dix questions de quinze secondes contre un à trois élèves de votre niveau, tout de suite." />
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {screen.kind === 'idle' && (
        <Card className="lq-match-intro" icon={<UsersRound size={18} />} title="Lancer une partie">
          {screen.note && <p className="muted" role="status">{screen.note}</p>}
          <ol className="lq-match-how">
            <li>La partie commence dès qu’un autre élève vous rejoint (quatre joueurs au plus).</li>
            <li>Personne ? Les élèves connectés de votre niveau sont invités, puis les autres par notification au bout de 30 secondes.</li>
            <li>Après deux minutes, vous pouvez jouer contre la partie enregistrée d’un vrai joueur, ou annuler.</li>
          </ol>
          <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={launch}>
            <Play size={18} aria-hidden="true" /> {busy ? 'Recherche…' : 'Lancer une partie rapide'}
          </button>
        </Card>
      )}
      {screen.kind === 'invitation' && <InvitationCard screen={screen} busy={busy} onJoin={join} onLaunch={launch} />}
      {screen.kind === 'room' && <Room match={screen.match} offset={offset} busy={busy} onCancel={() => cancel(screen.match.id)}
        onGhost={() => run(() => playRecordedRun(token, screen.match.id))} onLaunch={launch} />}
    </div>
  );
}

function InvitationCard({ screen, busy, onJoin, onLaunch }: {
  screen: Extract<Screen, { kind: 'invitation' }>; busy: boolean; onJoin: (id: string) => void; onLaunch: () => void;
}) {
  const invitation = screen.invitation;
  if (!invitation && !screen.problem) return <SkeletonCard lines={3} label="Lecture de l’invitation…" />;
  if (!invitation || invitation.state !== 'open') {
    const text = screen.problem ?? (invitation?.state === 'full' ? 'Cette partie rapide est complète : quatre joueurs y sont déjà.'
      : 'Cette partie rapide est terminée : elle a commencé sans vous ou a été annulée.');
    return (
      <Card className="lq-match-intro" icon={<Hourglass size={18} />} title={invitation?.state === 'full' ? 'Partie complète' : 'Partie terminée'}>
        <p>{text}</p>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onLaunch}><Play size={16} aria-hidden="true" /> Lancer une partie rapide</button>
      </Card>
    );
  }
  return (
    <Card className="lq-match-intro" icon={<BellRing size={18} />} title="Un élève vous attend">
      <p>{`Partie rapide du niveau ${invitation.levelCode} : ${invitation.present} joueur${invitation.present > 1 ? 's' : ''} sur ${invitation.maxPlayers} dans la salle.`}</p>
      <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => onJoin(invitation.id)}>
        <Play size={18} aria-hidden="true" /> Rejoindre la partie
      </button>
    </Card>
  );
}

function useNow(enabled: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 500);
    return () => window.clearInterval(timer);
  }, [enabled]);
}

function Room({ match, offset, busy, onCancel, onGhost, onLaunch }: {
  match: LiveMatch; offset: number; busy: boolean; onCancel: () => void; onGhost: () => void; onLaunch: () => void;
}) {
  const waiting = match.status === 'waiting';
  useNow(waiting);
  const now = Date.now() + offset;
  const left = (at: string | null) => (at ? Date.parse(at) - now : 0);
  if (!waiting) {
    return (
      <Card className="lq-match-intro" icon={<Hourglass size={18} />} title={match.status === 'expired' ? 'Attente terminée' : 'Partie annulée'}>
        <p>{match.status === 'expired' ? 'Personne n’a rejoint la salle en dix minutes.' : 'La salle s’est vidée avant le début de la partie.'}</p>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onLaunch}><Play size={16} aria-hidden="true" /> Relancer une partie rapide</button>
      </Card>
    );
  }
  const seats = Array.from({ length: match.maxPlayers }, (_, index) => match.players[index] ?? null);
  const steps = [
    { done: true, icon: UsersRound, text: 'Élèves connectés du niveau invités' },
    { done: match.stage === 'offline' || match.stage === 'ghost' || left(match.offlineInvitesAt) <= 0, icon: Smartphone,
      text: left(match.offlineInvitesAt) > 0 ? `Notifications aux autres élèves dans ${remainingText(left(match.offlineInvitesAt))}` : 'Notifications envoyées aux autres élèves du niveau' },
    { done: match.ghostAvailable, icon: UserRound,
      text: match.ghostAvailable ? 'Partie contre un joueur enregistré possible' : `Partie contre un joueur enregistré dans ${remainingText(left(match.ghostAt))}` },
  ];
  return (
    <section className="lq-match-room panel" aria-labelledby="lq-match-title" aria-live="polite">
      <header className="lq-match-head">
        <h2 id="lq-match-title">{match.stage === 'filling'
          ? (left(match.startsAt) > 0 ? `La partie commence dans ${Math.ceil(left(match.startsAt) / 1000)} s` : 'La partie commence…')
          : match.stage === 'ghost' ? 'Personne n’est disponible pour l’instant' : 'Recherche d’adversaires…'}</h2>
        <p className="muted">{`Niveau ${match.levelCode} · ${match.questionCount} questions de ${match.questionSeconds} s · ${match.present} joueur${match.present > 1 ? 's' : ''} sur ${match.maxPlayers}`}</p>
      </header>
      <ul className="lq-match-seats" aria-label="Joueurs de la salle">
        {seats.map((seat, index) => (
          <li key={index} className={seat ? 'is-taken' : ''}>
            {seat ? <><UserRound size={18} aria-hidden="true" /> {seat.name}{seat.me ? ' (vous)' : ''}</> : <span className="muted">Place libre</span>}
          </li>
        ))}
      </ul>
      {match.stage !== 'filling' && (
        <ol className="lq-match-steps" aria-label="Invitations">
          {steps.map(({ done, icon: Icon, text }) => (
            <li key={text} className={done ? 'is-done' : ''}>
              {done ? <Check size={16} aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />} {text}
            </li>
          ))}
        </ol>
      )}
      {match.stage === 'ghost' && (
        <Callout tone="info" title="Jouer contre un joueur enregistré">
          <p>{`Vous affrontez les réponses et les temps d’une partie déjà jouée par un élève du niveau ${match.levelCode}, sans son nom.`}</p>
        </Callout>
      )}
      <div className="lq-match-actions">
        {match.stage === 'ghost' && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onGhost}>
            <Play size={16} aria-hidden="true" /> Jouer contre un joueur enregistré
          </button>
        )}
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onCancel}><X size={16} aria-hidden="true" /> Annuler</button>
      </div>
    </section>
  );
}
