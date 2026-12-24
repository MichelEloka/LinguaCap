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
 *
 * EVO-154 : tous les jeux d'Apprentissage se jouent aussi en direct (`?jeu=memory|articles|sentence|match|typing|
 * listening|speed`, quiz par défaut ; choix « Jeu » avant de lancer) : mêmes salles et mêmes invitations, puis la course
 * (`/espace/jeux/direct/<partie>`) ; le quiz part sur l'écran du joueur. Le mot mystère du jour ne se joue pas en direct.
 *
 * EVO-147 : la salle d'attente montre aussi le temps en barre (avant le départ, avant la partie enregistrée) et chaque
 * place libre dit ce qu'elle attend.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BellRing, Check, Hourglass, Play, Smartphone, Swords, UserRound, UsersRound, X } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, Card, SkeletonCard } from '../../design/kit';
import { SelectField } from '../../design/kit-form';
import { gameHref } from '../../integration/games';
import { requestPushDispatch } from '../../integration/push';
import {
  DUEL_ACCEPT_MS, MATCH_HEARTBEAT_MS, quizLength, remainingText, type LiveMatch, type LiveMatchInvitation, type QuizLength,
} from '../../integration/live-linguaklar';
import {
  liveContentText, liveGameName, liveGameOf, liveGames, matchCalls, startedMatchPath, type LiveGame,
} from '../../integration/live-race';
import { clockOffset } from '../../integration/live-quiz-channel';
import { errorText, newClientId } from '../exchanges/common';
import { ChallengeDialog } from '../games/ChallengeDialog';
import { useShownOnScreen } from '../exchanges/on-screen';
import { LengthChoice } from './LivePulse';
import '../games/games.css';
import './live-quiz.css';

type Screen = { kind: 'idle'; note?: string } | { kind: 'invitation'; invitation: LiveMatchInvitation | null; problem?: string }
  | { kind: 'room'; match: LiveMatch };

/** Lien « défi en différé » vers le profil du camarade (dialogue ouvert d'emblée, sur le même jeu). */
const delayedPath = (learnerId: string, game: LiveGame) => `/espace/camarades/${learnerId}?defi=differe${game === 'quiz' ? '' : `&jeu=${game}`}`;
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** Ce qui se joue : « Quiz de 10 questions de 15 s », « Paires cachées, 6 paires à retrouver »… */
const gameLine = (game: LiveGame, count: number, seconds: number) => (game === 'quiz'
  ? capitalized(liveContentText('quiz', count, seconds)) : `${liveGameName(game)}, ${liveContentText(game, count, seconds)}`);
/** Sous-titre d'une salle : « 10 questions de 15 s » pour le quiz, le jeu et son contenu sinon. */
const roomLine = (game: LiveGame, count: number, seconds: number) => (game === 'quiz'
  ? `${count} question${count > 1 ? 's' : ''} de ${seconds} s` : gameLine(game, count, seconds));
/** Invitation à une salle ouverte : « quiz de 10 questions » ou « Paires cachées (6 paires à retrouver) ». */
const openLine = (game: LiveGame, count: number, seconds: number) => (game === 'quiz'
  ? `quiz de ${count} question${count > 1 ? 's' : ''}` : `${liveGameName(game)} (${liveContentText(game, count, seconds)})`);

/** Textes de la page selon le jeu (phrases entières, traduites d'un bloc). */
const pageTexts: Record<LiveGame, { description: string; first: string }> = {
  quiz: { description: 'Un quiz de quinze secondes par question contre un à trois élèves de votre niveau, tout de suite. Ou défiez un camarade en direct, ou jouez seul.',
    first: 'La partie commence dès qu’un autre élève vous rejoint (quatre joueurs au plus).' },
  memory: { description: 'Paires cachées contre un à trois élèves de votre niveau : les mêmes cartes pour tous, le premier qui retrouve toutes les paires prend l’avantage.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : chacun retourne les mêmes cartes.' },
  articles: { description: 'Der, die, das chrono contre un à trois élèves de votre niveau : les mêmes noms pour tous, soixante secondes pour en placer le plus.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : soixante secondes pour tous.' },
  sentence: { description: 'Phrase en désordre contre un à trois élèves de votre niveau : les mêmes phrases pour tous, deux essais par phrase.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes phrases pour tous.' },
  match: { description: 'Relier les mots contre un à trois élèves de votre niveau : les mêmes mots pour tous, le plus juste et le plus rapide gagne.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes mots pour tous.' },
  typing: { description: 'Écrire le mot contre un à trois élèves de votre niveau : les mêmes mots pour tous, avec leur article pour les noms.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes mots pour tous.' },
  listening: { description: 'Écoute contre un à trois élèves de votre niveau : les mêmes mots pour tous, à reconnaître à l’oreille.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes mots pour tous.' },
  speed: { description: 'Contre-la-montre contre un à trois élèves de votre niveau : les mêmes mots pour tous, soixante secondes de vrai ou faux.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : soixante secondes pour tous.' },
  genders: { description: 'Genre avancé contre un à trois élèves de votre niveau : les mêmes noms pour tous, un article à trouver en 12 secondes, la règle après chaque réponse.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes noms pour tous.' },
  plurals: { description: 'Pluriels contre un à trois élèves de votre niveau : les mêmes noms pour tous, à ranger selon la formation de leur pluriel.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes noms pour tous.' },
  cases: { description: 'Prépositions et cas contre un à trois élèves de votre niveau : les mêmes éléments pour tous, à ranger selon leur cas.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes éléments pour tous.' },
  verbs: { description: 'Verbes contre un à trois élèves de votre niveau : les mêmes verbes pour tous, séparables ou non, avec haben ou sein, forts, faibles ou mixtes.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes verbes pour tous.' },
  categories: { description: 'Stadt, Land, Fluss contre un à trois élèves de votre niveau : la même lettre et les mêmes colonnes pour tous, deux minutes. 20 points si vous êtes seul à trouver un mot dans la colonne, 10 pour un mot que personne d’autre n’a donné, 5 pour un mot partagé.',
    first: 'La partie commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : la même lettre pour tous.' },
  conjugation: { description: 'Conjugaison contre un à trois élèves de votre niveau : les mêmes tableaux pour tous, 10 points par case juste.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes tableaux pour tous.' },
  declension: { description: 'Déclinaison contre un à trois élèves de votre niveau : les mêmes tableaux pour tous, 10 points par case juste.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes tableaux pour tous.' },
  letters: { description: 'Moisson de mots contre un à trois élèves de votre niveau : les mêmes lettres pour tous, deux minutes pour trouver le plus de mots.',
    first: 'La partie commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes lettres pour tous.' },
  longest: { description: 'Mot-fleuve contre un à trois élèves de votre niveau : les mêmes tirages pour tous, le mot le plus long possible à chaque fois.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes tirages pour tous.' },
  anagrams: { description: 'Lettres mêlées contre un à trois élèves de votre niveau : les mêmes mots mélangés pour tous, deux essais par mot.',
    first: 'La course commence dès qu’un autre élève vous rejoint (quatre joueurs au plus) : les mêmes mots pour tous.' },
};

export function QuickMatchPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const invitationId = params.get('invitation');
  const jeu = params.get('jeu');
  const [game, setGame] = useState<LiveGame>(() => liveGameOf(jeu));
  // Lien suivi sur la même page (bandeau d'invitation, « Rejouer ») : le jeu de l'adresse l'emporte.
  useEffect(() => { setGame(liveGameOf(jeu)); }, [jeu]);
  const calls = useMemo(() => matchCalls(token, game), [token, game]);
  // Adresse nettoyée : seul le jeu y reste (rechargement, lien partagé).
  const keepGame = useCallback((value: LiveGame): Record<string, string> => (value === 'quiz' ? {} : { jeu: value }), []);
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
    if (match.invited === 'offline') requestPushDispatch(token, match.game === 'quiz' ? '/live/matches' : '/learning/live/matches');
    const started = match.status === 'started' ? startedMatchPath(match) : null;
    if (started) {
      leaving.current = null;
      navigate(started, { replace: true });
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
    calls.invitation(invitationId).then((invitation) => {
      if (!alive) return;
      setOffset(clockOffset(invitation.serverTime));
      const started = invitation.state === 'joined' ? startedMatchPath({ id: invitation.id, game, gameId: invitation.gameId }) : null;
      if (started) navigate(started, { replace: true });
      else setScreen({ kind: 'invitation', invitation });
    }, (failure) => {
      if (alive) setScreen({ kind: 'invitation', invitation: null, problem: (failure as { status?: number }).status === 404
        ? 'Cette invitation n’est plus valable : la partie n’existe plus.' : errorText(failure) });
    });
    return () => { alive = false; };
  }, [invitationId, calls, game, navigate]);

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
    setParams(keepGame(game), { replace: true });
    // Seul : le quiz en solo ici, un autre jeu sur sa page (cartes du jour pour les jeux de cartes).
    if (solo && !calls.solo) { navigate(gameHref(game as Exclude<LiveGame, 'quiz'>), { replace: true }); return; }
    const clientId = newClientId();
    void run(() => (solo && calls.solo ? calls.solo(clientId, chosen)
      : calls.launch(clientId, { questionCount: chosen, ...(opponentId ? { opponentId } : {}) })));
  }, [params, invitationId, setParams, run, calls, game, keepGame, navigate]);

  // Salle d'attente : battement toutes les 3 s (étapes, départ, invitations, réponse du camarade défié).
  useEffect(() => {
    if (!roomId) return undefined;
    let stopped = false;
    const beat = async () => {
      try {
        const next = await calls.wait(roomId);
        if (!stopped) show(next);
      } catch (failure) {
        if (!stopped) setProblem(errorText(failure));
      }
    };
    const timer = window.setInterval(() => { void beat(); }, MATCH_HEARTBEAT_MS);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [roomId, calls, show]);

  // Départ de l'écran pendant l'attente : la place est libérée (au mieux) ; un défi en direct est annulé.
  useEffect(() => {
    leaving.current = roomId;
    return undefined;
  }, [roomId]);
  const leaveCall = useRef(calls.leave);
  leaveCall.current = calls.leave;
  useEffect(() => () => {
    if (leaving.current) void leaveCall.current(leaving.current).catch(() => undefined);
  }, []);

  const clearInvitation = () => { if (invitationId) setParams(keepGame(game), { replace: true }); };
  const launch = () => {
    clearInvitation();
    void run(() => calls.launch(newClientId(), { questionCount: length }));
  };
  const solo = () => {
    clearInvitation();
    if (!calls.solo) { navigate(gameHref(game as Exclude<LiveGame, 'quiz'>)); return; }
    const start = calls.solo;
    void run(() => start(newClientId(), length));
  };
  const choose = (value: LiveGame) => {
    setGame(value);
    setParams(keepGame(value), { replace: true });
  };
  // Adresse nettoyée avant l'appel : un défi accepté part aussitôt vers la partie (rien ne doit ramener ici ensuite).
  const join = (id: string) => {
    clearInvitation();
    void run(() => calls.join(id));
  };
  const decline = (id: string) => {
    clearInvitation();
    void run(() => calls.decline(id));
  };
  async function cancel(match: LiveMatch) {
    setBusy(true);
    try {
      leaving.current = null;
      await calls.leave(match.id);
    } catch { /* la salle se vide seule après 20 s */ }
    setBusy(false);
    setScreen({ kind: 'idle', note: match.kind === 'duel' ? 'Défi en direct annulé.' : 'Partie rapide annulée.' });
  }
  const restart = () => setScreen({ kind: 'idle' });

  return (
    <div className="gm-page lq-match-page lc-enter">
      <PageHeading eyebrow="Jouer avec les élèves de votre niveau" title="Partie rapide" description={pageTexts[game].description} />
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {screen.kind === 'idle' && (
        <Card className="lq-match-intro" icon={<UsersRound size={18} />} title="Lancer une partie">
          {screen.note && <p className="muted" role="status">{screen.note}</p>}
          <SelectField label="Jeu" value={game} disabled={busy} onChange={(event) => choose(event.target.value as LiveGame)}
            hint="Le mot mystère du jour ne se joue pas en direct : c’est le même mot pour toute l’école, une partie par jour."
            options={liveGames.map((value) => ({ value, label: liveGameName(value) }))} />
          {game === 'quiz' && <LengthChoice value={length} onChange={setLength} disabled={busy} />}
          <ol className="lq-match-how">
            <li>{pageTexts[game].first}</li>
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
        <InvitationCard screen={screen} game={game} offset={offset} busy={busy} onJoin={join} onDecline={decline} onLaunch={launch}
          onRestart={() => { clearInvitation(); restart(); }} />
      )}
      {screen.kind === 'room' && (screen.match.kind === 'duel'
        ? <DuelRoom match={screen.match} offset={offset} busy={busy} onCancel={() => cancel(screen.match)} onRestart={restart} />
        : <Room match={screen.match} offset={offset} busy={busy} onCancel={() => cancel(screen.match)}
          onGhost={() => run(() => calls.ghost(screen.match.id))} onLaunch={launch} />)}
      {challenging && <ChallengeDialog token={token} game={game} when="live" length={length} onClose={() => setChallenging(false)} />}
    </div>
  );
}

function InvitationCard({ screen, game, offset, busy, onJoin, onDecline, onLaunch, onRestart }: {
  screen: Extract<Screen, { kind: 'invitation' }>; game: LiveGame; offset: number; busy: boolean; onJoin: (id: string) => void;
  onDecline: (id: string) => void; onLaunch: () => void; onRestart: () => void;
}) {
  const invitation = screen.invitation;
  const played = invitation?.game ?? game;
  const duel = invitation?.kind === 'duel';
  const left = useLeft(duel && invitation?.state === 'open' ? invitation.acceptBy : null, offset);
  if (!invitation && !screen.problem) return <SkeletonCard lines={3} label="Lecture de l’invitation…" />;
  if (invitation && duel && invitation.state === 'open' && (left === null || left > 0)) {
    return (
      <Card className="lq-match-intro lq-duel" icon={<Swords size={18} />} title={`${invitation.launcherName ?? 'Un camarade'} vous défie en direct`}>
        <p>{`${gameLine(played, invitation.questionCount, invitation.questionSeconds)}, niveau ${invitation.levelCode}, à deux.`}</p>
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
      <p>{`Partie rapide du niveau ${invitation.levelCode}, ${openLine(played, invitation.questionCount, invitation.questionSeconds)} : ${invitation.present} joueur${invitation.present > 1 ? 's' : ''} sur ${invitation.maxPlayers} dans la salle.`}</p>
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

const DUEL_OUTCOMES = ['game_duel_declined', 'game_duel_missed'] as const;

/** Défi en direct, côté lanceur (attente de la réponse, refus, silence, annulation) et côté défié après un refus. */
function DuelRoom({ match, offset, busy, onCancel, onRestart }: {
  match: LiveMatch; offset: number; busy: boolean; onCancel: () => void; onRestart: () => void;
}) {
  const waiting = match.status === 'waiting';
  const left = useLeft(waiting ? match.acceptBy : null, offset);
  const name = match.opponent?.name ?? 'Votre camarade';
  const opponentId = match.opponent?.id;
  const iInvited = match.opponent?.role !== 'launcher';
  // Refus ou silence du camarade : cet écran le dit en grand, sans vignette en double (l'avis reste dans la cloche).
  useShownOnScreen(DUEL_OUTCOMES, iInvited);
  const what = `${gameLine(match.game, match.questionCount, match.questionSeconds)} · niveau ${match.levelCode}`;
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
          <Link className="btn btn-primary" to={delayedPath(opponentId, match.game)}><Swords size={16} aria-hidden="true" /> Envoyer un défi en différé</Link>
        )}
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onRestart}><Play size={16} aria-hidden="true" /> Autre partie</button>
      </div>
    </Card>
  );
}

/** Barre du temps d'attente (avant le départ ou avant la partie enregistrée) : le texte est déjà à l'écran. */
function WaitBar({ left, total }: { left: number; total: number }) {
  const ratio = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return <span className="lq-countdown-track lq-match-bar" aria-hidden="true"><span style={{ transform: `scaleX(${ratio})` }} /></span>;
}

function Room({ match, offset, busy, onCancel, onGhost, onLaunch }: {
  match: LiveMatch; offset: number; busy: boolean; onCancel: () => void; onGhost: () => void; onLaunch: () => void;
}) {
  const waiting = match.status === 'waiting';
  useNow(waiting);
  const now = Date.now() + offset;
  const left = (at: string | null) => (at ? Date.parse(at) - now : 0);
  // Départ annoncé : la barre part du premier temps lu (le serveur ne donne que l'heure du départ).
  const startTotal = useRef<{ at: string; ms: number } | null>(null);
  if (match.startsAt && startTotal.current?.at !== match.startsAt) startTotal.current = { at: match.startsAt, ms: Math.max(1000, left(match.startsAt)) };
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
        <p className="muted">{`Niveau ${match.levelCode} · ${roomLine(match.game, match.questionCount, match.questionSeconds)} · ${match.present} joueur${match.present > 1 ? 's' : ''} sur ${match.maxPlayers}`}</p>
      </header>
      {match.stage === 'filling' && match.startsAt && <WaitBar left={left(match.startsAt)} total={startTotal.current?.ms ?? 1} />}
      {match.stage !== 'filling' && match.stage !== 'ghost' && match.ghostAt && (
        <WaitBar left={left(match.ghostAt)} total={Date.parse(match.ghostAt) - Date.parse(match.createdAt)} />
      )}
      <ul className="lq-match-seats" aria-label="Joueurs de la salle">
        {seats.map((seat, index) => (
          <li key={index} className={`${seat ? 'is-taken' : ''}${seat?.me ? ' is-me' : ''}`}>
            {seat ? <><UserRound size={18} aria-hidden="true" /> {seat.name}{seat.me ? ' (vous)' : ''}</>
              : <span className="muted">{match.stage === 'filling' ? 'Place libre jusqu’au départ' : 'Place libre'}</span>}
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
