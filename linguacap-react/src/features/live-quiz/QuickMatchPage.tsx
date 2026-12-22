/**
 * Partie rapide (EVO-141), `/espace/jeux/partie-rapide[?invitation=<id>]` : un quiz de 15 secondes par question contre
 * 1 à 3 élèves du même niveau. Salle d'attente : battement toutes les 3 s ; seul, les élèves connectés du niveau sont
 * invités tout de suite, les autres par notification après 30 s ; dès le 2e joueur, la partie part après une courte
 * attente (tout de suite à 4) ; après 2 minutes seul, partie contre le parcours enregistré d'un vrai joueur (anonyme) ou
 * annulation.
 *
 * EVO-154/155 :
 * - longueur choisie par le lanceur : court (5), normal (10) ou long (20) ; une partie rapide rejointe garde la sienne,
 *   que les invités voient avant d'accepter ;
 * - « Jouer en solo » : le même quiz, seul, tout de suite (scores comptés) ;
 * - « Défier un camarade » : salle privée à deux, 2 minutes pour accepter (avis, vignette, notification sur l'appareil
 *   sauf entre 21 h et 8 h) ; refus ou silence : le lanceur est prévenu et peut envoyer un défi en différé ;
 * - lancements directs (« Rejouer », « Revanche », dialogue « Défier ») : `longueur=`, `defi=<camarade>`, `solo=1`,
 *   `lancer=1` (paramètres retirés de l'adresse aussitôt lus).
 *
 * Lien d'une invitation : la salle est rejointe si elle a une place ; complète ou terminée, l'écran le dit et propose
 * d'en lancer une (jamais de partie fantôme). Défi en direct : « Accepter » ou « Refuser », avec le temps qui reste.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BellRing, Check, Hourglass, Play, Smartphone, Swords, UserRound, UsersRound, X } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, Card, SkeletonCard } from '../../design/kit';
import { requestPushDispatch } from '../../integration/push';
import {
  declineMatch, DUEL_ACCEPT_MS, joinMatch, launchMatch, leaveMatch, matchInvitation, MATCH_HEARTBEAT_MS, playRecordedRun, quizLength,
  remainingText, startSoloQuiz, waitMatch, type LiveMatch, type LiveMatchInvitation, type QuizLength,
} from '../../integration/live-linguaklar';
import { clockOffset } from '../../integration/live-quiz-channel';
import { errorText, newClientId } from '../exchanges/common';
import { ChallengeDialog } from '../games/ChallengeDialog';
import { LengthChoice } from './LivePulse';
import '../games/games.css';
import './live-quiz.css';

type Screen = { kind: 'idle'; note?: string } | { kind: 'invitation'; invitation: LiveMatchInvitation | null; problem?: string }
  | { kind: 'room'; match: LiveMatch };

/** Lien « défi en différé » vers le profil du camarade (dialogue ouvert d'emblée). */
const delayedPath = (learnerId: string) => `/espace/camarades/${learnerId}?defi=differe`;
const questionsText = (count: number) => `${count} question${count > 1 ? 's' : ''}`;

export function QuickMatchPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const invitationId = params.get('invitation');
  const [screen, setScreen] = useState<Screen>(invitationId ? { kind: 'invitation', invitation: null } : { kind: 'idle' });
  const [length, setLength] = useState<QuizLength>(() => quizLength(params.get('longueur')));
  const [challenging, setChallenging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [offset, setOffset] = useState(0);
  const roomId = screen.kind === 'room' && screen.match.status === 'waiting' ? screen.match.id : null;
  const leaving = useRef<string | null>(null);
  const launched = useRef('');

  const show = useCallback((match: LiveMatch) => {
    setOffset(clockOffset(match.serverTime));
    // Invitations push d'un battement (30 s seul) : envoi immédiat demandé, comme après une action (le lancement d'un
    // défi en direct est une écriture : l'envoi est déjà demandé).
    if (match.invited === 'offline') requestPushDispatch(token, '/live/matches');
    if (match.status === 'started' && match.gameId) {
      leaving.current = null;
      navigate(`/espace/quiz/jouer/${match.gameId}`, { replace: true });
      return;
    }
    setScreen({ kind: 'room', match });
  }, [navigate, token]);

  const run = useCallback(async (action: () => Promise<LiveMatch>) => {
    setBusy(true);
    setProblem('');
    try {
      show(await action());
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }, [show]);

  // Lien d'une invitation : état de la salle (ouverte, complète, terminée, déjà rejointe) ou du défi en direct.
  useEffect(() => {
    if (!invitationId) return undefined;
    let alive = true;
    matchInvitation(token, invitationId).then((invitation) => {
      if (!alive) return;
      setOffset(clockOffset(invitation.serverTime));
      if (invitation.state === 'joined' && invitation.gameId) navigate(`/espace/quiz/jouer/${invitation.gameId}`, { replace: true });
      else setScreen({ kind: 'invitation', invitation });
    }, (failure) => {
      if (alive) setScreen({ kind: 'invitation', invitation: null, problem: (failure as { status?: number }).status === 404
        ? 'Cette invitation n’est plus valable : la partie n’existe plus.' : errorText(failure) });
    });
    return () => { alive = false; };
  }, [invitationId, token, navigate]);

  // Lancements directs (« Rejouer », « Revanche », dialogue « Défier ») : une seule fois par adresse.
  useEffect(() => {
    const opponentId = params.get('defi');
    const solo = params.get('solo') === '1';
    const now = params.get('lancer') === '1';
    if (invitationId || (!opponentId && !solo && !now)) return;
    const key = params.toString();
    if (launched.current === key) return;
    launched.current = key;
    const chosen = quizLength(params.get('longueur'));
    setLength(chosen);
    setParams({}, { replace: true });
    const clientId = newClientId();
    void run(() => (solo ? startSoloQuiz(token, clientId, chosen)
      : launchMatch(token, clientId, { questionCount: chosen, ...(opponentId ? { opponentId } : {}) })));
  }, [params, invitationId, setParams, run, token]);

  // Salle d'attente : battement toutes les 3 s (étapes, départ, invitations, réponse du camarade défié).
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

  // Départ de l'écran pendant l'attente : la place est libérée (au mieux) ; un défi en direct est annulé.
  useEffect(() => {
    leaving.current = roomId;
    return undefined;
  }, [roomId]);
  useEffect(() => () => {
    if (leaving.current) void leaveMatch(token, leaving.current).catch(() => undefined);
  }, [token]);

  const clearInvitation = () => { if (invitationId) setParams({}, { replace: true }); };
  const launch = () => {
    clearInvitation();
    void run(() => launchMatch(token, newClientId(), { questionCount: length }));
  };
  const solo = () => {
    clearInvitation();
    void run(() => startSoloQuiz(token, newClientId(), length));
  };
  // Adresse nettoyée avant l'appel : un défi accepté part aussitôt vers la partie (rien ne doit ramener ici ensuite).
  const join = (id: string) => {
    clearInvitation();
    void run(() => joinMatch(token, id));
  };
  const decline = (id: string) => {
    clearInvitation();
    void run(() => declineMatch(token, id));
  };
  async function cancel(match: LiveMatch) {
    setBusy(true);
    try {
      leaving.current = null;
      await leaveMatch(token, match.id);
    } catch { /* la salle se vide seule après 20 s */ }
    setBusy(false);
    setScreen({ kind: 'idle', note: match.kind === 'duel' ? 'Défi en direct annulé.' : 'Partie rapide annulée.' });
  }
  const restart = () => setScreen({ kind: 'idle' });

  return (
    <div className="gm-page lq-match-page lc-enter">
      <PageHeading eyebrow="Jouer avec les élèves de votre niveau" title="Partie rapide"
        description="Un quiz de quinze secondes par question contre un à trois élèves de votre niveau, tout de suite. Ou défiez un camarade en direct, ou jouez seul." />
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {screen.kind === 'idle' && (
        <Card className="lq-match-intro" icon={<UsersRound size={18} />} title="Lancer une partie">
          {screen.note && <p className="muted" role="status">{screen.note}</p>}
          <LengthChoice value={length} onChange={setLength} disabled={busy} />
          <ol className="lq-match-how">
            <li>La partie commence dès qu’un autre élève vous rejoint (quatre joueurs au plus).</li>
            <li>Personne ? Les élèves connectés de votre niveau sont invités, puis les autres par notification au bout de 30 secondes.</li>
            <li>Après deux minutes, vous pouvez jouer contre la partie enregistrée d’un vrai joueur, ou annuler.</li>
          </ol>
          <div className="lq-match-actions">
            <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={launch}>
              <Play size={18} aria-hidden="true" /> {busy ? 'Recherche…' : 'Lancer une partie rapide'}
            </button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setChallenging(true)}>
              <Swords size={16} aria-hidden="true" /> Défier un camarade
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={solo}>
              <UserRound size={16} aria-hidden="true" /> Jouer en solo
            </button>
          </div>
        </Card>
      )}
      {screen.kind === 'invitation' && (
        <InvitationCard screen={screen} offset={offset} busy={busy} onJoin={join} onDecline={decline} onLaunch={launch}
          onRestart={() => { clearInvitation(); restart(); }} />
      )}
      {screen.kind === 'room' && (screen.match.kind === 'duel'
        ? <DuelRoom match={screen.match} offset={offset} busy={busy} onCancel={() => cancel(screen.match)} onRestart={restart} />
        : <Room match={screen.match} offset={offset} busy={busy} onCancel={() => cancel(screen.match)}
          onGhost={() => run(() => playRecordedRun(token, screen.match.id))} onLaunch={launch} />)}
      {challenging && <ChallengeDialog token={token} game="quiz" length={length} onClose={() => setChallenging(false)} />}
    </div>
  );
}

function InvitationCard({ screen, offset, busy, onJoin, onDecline, onLaunch, onRestart }: {
  screen: Extract<Screen, { kind: 'invitation' }>; offset: number; busy: boolean; onJoin: (id: string) => void;
  onDecline: (id: string) => void; onLaunch: () => void; onRestart: () => void;
}) {
  const invitation = screen.invitation;
  const duel = invitation?.kind === 'duel';
  const left = useLeft(duel && invitation?.state === 'open' ? invitation.acceptBy : null, offset);
  if (!invitation && !screen.problem) return <SkeletonCard lines={3} label="Lecture de l’invitation…" />;
  if (invitation && duel && invitation.state === 'open' && (left === null || left > 0)) {
    return (
      <Card className="lq-match-intro lq-duel" icon={<Swords size={18} />} title={`${invitation.launcherName ?? 'Un camarade'} vous défie en direct`}>
        <p>{`Quiz de ${questionsText(invitation.questionCount)} de ${invitation.questionSeconds} s, niveau ${invitation.levelCode}, à deux.`}</p>
        {left !== null && <DuelTimer left={left} text={`Il vous reste ${remainingText(left)} pour accepter.`} />}
        <div className="lq-match-actions">
          <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => onJoin(invitation.id)}>
            <Check size={18} aria-hidden="true" /> Accepter le défi
          </button>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => onDecline(invitation.id)}>
            <X size={16} aria-hidden="true" /> Refuser
          </button>
        </div>
      </Card>
    );
  }
  if (!invitation || invitation.state !== 'open' || duel) {
    const ended = duel ? duelEndedText(invitation) : null;
    const text = screen.problem ?? ended?.text ?? (invitation?.state === 'full' ? 'Cette partie rapide est complète : quatre joueurs y sont déjà.'
      : 'Cette partie rapide est terminée : elle a commencé sans vous ou a été annulée.');
    return (
      <Card className="lq-match-intro" icon={<Hourglass size={18} />}
        title={ended?.title ?? (invitation?.state === 'full' ? 'Partie complète' : 'Partie terminée')}>
        <p>{text}</p>
        {ended ? <button type="button" className="btn btn-primary" disabled={busy} onClick={onRestart}><Play size={16} aria-hidden="true" /> Autre partie</button>
          : <button type="button" className="btn btn-primary" disabled={busy} onClick={onLaunch}><Play size={16} aria-hidden="true" /> Lancer une partie rapide</button>}
      </Card>
    );
  }
  return (
    <Card className="lq-match-intro" icon={<BellRing size={18} />} title="Un élève vous attend">
      <p>{`Partie rapide du niveau ${invitation.levelCode}, quiz de ${questionsText(invitation.questionCount)} : ${invitation.present} joueur${invitation.present > 1 ? 's' : ''} sur ${invitation.maxPlayers} dans la salle.`}</p>
      <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => onJoin(invitation.id)}>
        <Play size={18} aria-hidden="true" /> Rejoindre la partie
      </button>
    </Card>
  );
}

/** Défi en direct terminé, vu par le camarade défié. */
function duelEndedText(invitation: LiveMatchInvitation | null): { title: string; text: string } {
  const who = invitation?.launcherName ?? 'Votre camarade';
  switch (invitation?.duelStatus) {
    case 'declined': return { title: 'Défi refusé', text: 'Vous avez refusé ce défi en direct.' };
    case 'cancelled': return { title: 'Défi annulé', text: `${who} a annulé ce défi en direct avant votre réponse.` };
    case 'started': return { title: 'Défi commencé', text: 'Ce défi en direct a déjà commencé.' };
    default: return { title: 'Défi terminé', text: 'Le délai de 2 minutes est passé : ce défi en direct n’attend plus de réponse.' };
  }
}

/** Millisecondes restantes avant une heure du serveur, relues deux fois par seconde ; null sans heure. */
function useLeft(at: string | null, offset: number): number | null {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!at) return undefined;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 500);
    return () => window.clearInterval(timer);
  }, [at]);
  return at ? Date.parse(at) - (Date.now() + offset) : null;
}

function useNow(enabled: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 500);
    return () => window.clearInterval(timer);
  }, [enabled]);
}

/** Temps qui reste pour accepter un défi en direct : texte et barre (2 minutes). */
function DuelTimer({ left, text }: { left: number; text: string }) {
  const ratio = Math.max(0, Math.min(1, left / DUEL_ACCEPT_MS));
  return (
    <div className={`lq-duel-timer${left <= 20_000 ? ' is-low' : ''}`} role="timer" aria-live="off">
      <p><Hourglass size={16} aria-hidden="true" /> {text}</p>
      <span className="lq-countdown-track" aria-hidden="true"><span style={{ transform: `scaleX(${ratio})` }} /></span>
    </div>
  );
}

/** Défi en direct, côté lanceur (attente de la réponse, refus, silence, annulation) et côté défié après un refus. */
function DuelRoom({ match, offset, busy, onCancel, onRestart }: {
  match: LiveMatch; offset: number; busy: boolean; onCancel: () => void; onRestart: () => void;
}) {
  const waiting = match.status === 'waiting';
  const left = useLeft(waiting ? match.acceptBy : null, offset);
  const name = match.opponent?.name ?? 'Votre camarade';
  const opponentId = match.opponent?.id;
  const iInvited = match.opponent?.role !== 'launcher';
  const what = `Quiz de ${questionsText(match.questionCount)} de ${match.questionSeconds} s · niveau ${match.levelCode}`;
  if (waiting) {
    return (
      <section className="lq-match-room lq-duel panel" aria-labelledby="lq-match-title" aria-live="polite">
        <header className="lq-match-head">
          <h2 id="lq-match-title">{`En attente de ${name}`}</h2>
          <p className="muted">{`Défi en direct · ${what}`}</p>
        </header>
        {left !== null && <DuelTimer left={left} text={left > 0 ? `${name} a ${remainingText(left)} pour accepter.` : 'Le délai est passé…'} />}
        <p className="muted">Votre camarade a reçu un avis et, sauf entre 21 h et 8 h, une notification sur son appareil : la partie commence dès son accord.</p>
        <div className="lq-match-actions">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onCancel}><X size={16} aria-hidden="true" /> Annuler le défi</button>
        </div>
      </section>
    );
  }
  const ended = !iInvited
    ? { title: 'Défi refusé', text: `Vous avez refusé le défi de ${name}. Vous pouvez lui en envoyer un en différé, quand vous voulez.` }
    : match.status === 'declined' ? { title: `${name} a refusé votre défi en direct`, text: 'Envoyez plutôt un défi en différé, à relever quand ce sera possible.' }
      : match.status === 'missed' ? { title: `${name} n’a pas répondu à temps`, text: 'Pas de réponse en 2 minutes : envoyez plutôt un défi en différé, à relever quand ce sera possible.' }
        : { title: 'Défi annulé', text: 'Ce défi en direct a été annulé avant de commencer.' };
  return (
    <Card className="lq-match-intro lq-duel" icon={<Swords size={18} />} title={ended.title}>
      <p>{ended.text}</p>
      <div className="lq-match-actions">
        {opponentId && (
          <Link className="btn btn-primary" to={delayedPath(opponentId)}><Swords size={16} aria-hidden="true" /> Envoyer un défi en différé</Link>
        )}
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onRestart}><Play size={16} aria-hidden="true" /> Autre partie</button>
      </div>
    </Card>
  );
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
        <p className="muted">{`Niveau ${match.levelCode} · ${questionsText(match.questionCount)} de ${match.questionSeconds} s · ${match.present} joueur${match.present > 1 ? 's' : ''} sur ${match.maxPlayers}`}</p>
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
