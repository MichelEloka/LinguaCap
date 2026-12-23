/**
 * Lancer un défi (lot B, EVO-121) : jeu, destinataire (élève : un camarade de son école ou de ses classes, ou une de ses
 * classes ; professeur : une de ses classes ou toute son école), score à battre (celui de la partie qu'on vient de jouer,
 * un score choisi, ou « faire de son mieux ») et échéance de 1 à 14 jours (3 par défaut). Pas de texte libre.
 *
 * EVO-151/154 : un élève peut aussi défier un camarade « En direct » : salle privée à deux (page « Partie rapide »,
 * `defi=<camarade>`), 2 minutes pour accepter ; refus ou silence : le lanceur est prévenu et peut envoyer un défi en
 * différé. Le quiz ne se joue qu'en direct (longueur au choix : court, normal ou long) ; les autres jeux (hors mot
 * mystère) se jouent des deux façons : en direct, une course sur le même tirage (`/espace/jeux/partie-rapide?jeu=…`).
 */
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Zap } from 'lucide-react';
import { Callout, Drawer, SkeletonCard, useToast } from '../../design/kit';
import { RadioCards } from '../../design/kit-form';
import { newClientId } from '../exchanges/common';
import { errorText } from '../cards/cards-data';
import {
  createChallenge, fetchRecipients, gameLabels, notifyGamesChanged, type Challenge, type ChallengeRecipients, type ChallengeScopeKind,
  type RoundGameId,
} from '../../integration/games';
import { livePlayPath, type QuizLength } from '../../integration/live-linguaklar';
import { LengthChoice } from '../live-quiz/LivePulse';
// Ouvert aussi hors des pages des jeux (profil d'un camarade, partie rapide) : ses styles viennent avec lui.
import './games.css';

const ROUND_GAMES: RoundGameId[] = ['memory', 'articles', 'sentence', 'match', 'typing', 'listening', 'speed', 'genders', 'plurals', 'cases',
  'verbs', 'categories', 'conjugation', 'declension', 'letters', 'longest', 'anagrams'];
/** Jeux qui se jouent en direct contre un camarade (EVO-154) : tous, sauf le mot mystère du jour (même mot pour tous). */
export const LIVE_GAMES: DialogGame[] = ['quiz', ...ROUND_GAMES];
const DAYS = Array.from({ length: 14 }, (_, index) => index + 1);

export type DialogGame = RoundGameId | 'quiz';
export type ChallengeWhen = 'later' | 'live';
const LATER: ChallengeWhen = 'later';
const LIVE: ChallengeWhen = 'live';

export function ChallengeDialog({ token, game: fixedGame, initialGame, round, defaultTo, when: initialWhen, length: initialLength = 10, onClose, onCreated }: {
  token: string; game?: DialogGame; round?: { id: string; score: number }; defaultTo?: { kind: ChallengeScopeKind; id: string };
  /** Jeu proposé d'abord (modifiable), quand `game` ne l'impose pas. */
  initialGame?: DialogGame;
  /** « En différé » (par défaut) ou « En direct » ; le quiz ne se joue qu'en direct. */
  when?: ChallengeWhen; length?: QuizLength;
  onClose: () => void; onCreated?: (challenge: Challenge) => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const formId = useId();
  const liveOnly = fixedGame === 'quiz';
  const liveAllowed = !round && (!fixedGame || LIVE_GAMES.includes(fixedGame));
  const [when, setWhen] = useState<ChallengeWhen>(liveOnly ? 'live' : initialWhen === 'live' && liveAllowed ? 'live' : 'later');
  const [recipients, setRecipients] = useState<ChallengeRecipients | null>(null);
  const [failure, setFailure] = useState('');
  const [game, setGame] = useState<DialogGame>(() => {
    if (fixedGame) return fixedGame;
    const pool: DialogGame[] = when === 'live' ? LIVE_GAMES : ROUND_GAMES;
    return initialGame && pool.includes(initialGame) ? initialGame : pool[0];
  });
  const [length, setLength] = useState<QuizLength>(initialLength);
  const [kind, setKind] = useState<ChallengeScopeKind>(defaultTo?.kind ?? 'learner');
  const [target, setTarget] = useState(defaultTo?.id ?? '');
  const [score, setScore] = useState<string>('');
  const [days, setDays] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [clientId] = useState(newClientId);

  useEffect(() => {
    let alive = true;
    fetchRecipients(token).then((value) => {
      if (!alive) return;
      setRecipients(value);
      if (defaultTo) return;
      const first = value.role === 'learner'
        ? (value.classmates[0] ? { kind: 'learner' as const, id: value.classmates[0].id } : value.classes[0] ? { kind: 'class' as const, id: value.classes[0].id } : null)
        : (value.classes[0] ? { kind: 'class' as const, id: value.classes[0].id } : value.school ? { kind: 'school' as const, id: value.school.id } : null);
      if (first) { setKind(first.kind); setTarget(first.id); }
    }, (cause: unknown) => { if (alive) setFailure(errorText(cause)); });
    return () => { alive = false; };
  }, [defaultTo, token]);

  const live = when === 'live';
  // En direct : un camarade seulement (salle privée à deux).
  const options = recipients ? [
    ...(recipients.role === 'learner' && recipients.classmates.length ? [{ kind: 'learner' as const, label: 'Un camarade' }] : []),
    ...(!live && recipients.classes.length ? [{ kind: 'class' as const, label: recipients.role === 'learner' ? 'Ma classe' : 'Une classe' }] : []),
    ...(!live && recipients.school ? [{ kind: 'school' as const, label: 'Toute l’école' }] : []),
  ] : [];
  const canGoLive = liveAllowed && recipients?.role === 'learner';
  const games: DialogGame[] = live ? LIVE_GAMES : ROUND_GAMES;

  function switchWhen(next: ChallengeWhen) {
    setWhen(next);
    setError('');
    if (!fixedGame) setGame((current) => ((next === 'live' ? LIVE_GAMES : ROUND_GAMES) as DialogGame[]).includes(current) ? current
      : next === 'live' ? LIVE_GAMES[0] : 'memory');
    if (next === 'live' && recipients) {
      setKind('learner');
      setTarget((current) => (recipients.classmates.some((mate) => mate.id === current) ? current : recipients.classmates[0]?.id ?? ''));
    }
  }

  function choose(next: ChallengeScopeKind) {
    setKind(next);
    if (!recipients) return;
    setTarget(next === 'learner' ? recipients.classmates[0]?.id ?? '' : next === 'class' ? recipients.classes[0]?.id ?? '' : recipients.school?.id ?? '');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target) { setError('Choisissez à qui lancer le défi.'); return; }
    if (live) {
      // Salle privée à deux : la page « Partie rapide » lance le défi et attend la réponse (2 minutes).
      onClose();
      navigate(livePlayPath({ game, length: game === 'quiz' ? length : undefined, opponentId: target }));
      return;
    }
    if (game === 'quiz') { setError('Le quiz se joue en direct : choisissez « En direct ».'); return; }
    const chosen = score.trim() === '' ? null : Number(score);
    if (!round && chosen !== null && (!Number.isInteger(chosen) || chosen < 0 || chosen > 100_000)) { setError('Le score à battre : de 0 à 100 000 points.'); return; }
    setBusy(true);
    setError('');
    try {
      const created = await createChallenge(token, {
        game, roundId: round?.id ?? null, targetScore: round ? null : chosen, to: { kind, id: target }, dueInDays: days, clientId,
      });
      toast('Défi lancé.');
      notifyGamesChanged();
      onCreated?.(created);
      onClose();
    } catch (cause) {
      setError(errorText(cause));
      setBusy(false);
    }
  }

  return (
    <Drawer title={live ? 'Défier en direct' : 'Lancer un défi'}
      description={live ? 'Votre camarade reçoit un avis et une notification, et a 2 minutes pour accepter ; sinon, envoyez-lui un défi en différé.'
        : 'Vos camarades reçoivent un avis et jouent quand ils veulent avant l’échéance.'} onClose={onClose}
      footer={<div className="rc-drawer-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={!recipients || busy || !options.length}>
          {busy ? 'Envoi…' : live ? 'Défier en direct' : 'Lancer le défi'}
        </button>
      </div>}>
      {failure ? (
        <div role="alert"><Callout tone="warning" title="Destinataires indisponibles"><p>{failure}</p></Callout></div>
      ) : !recipients ? (
        <SkeletonCard lines={4} label="Chargement des destinataires…" />
      ) : !options.length ? (
        <Callout tone="info" title="Personne à défier pour le moment">
          <p>{recipients.role === 'learner' ? (live ? 'Rejoignez une école ou une classe pour défier vos camarades en direct.'
            : 'Rejoignez une école ou une classe pour défier vos camarades.')
            : 'Créez une classe ou rejoignez une école pour lancer un défi.'}</p>
        </Callout>
      ) : (
        <form id={formId} className="gm-form" onSubmit={submit}>
          {canGoLive && !liveOnly && (
            <RadioCards<ChallengeWhen> legend="Quand" name="gm-when" columns={2} value={when} onChange={switchWhen} options={[
              { value: LATER, title: 'En différé', description: 'Avant l’échéance, quand on veut', icon: <CalendarClock size={19} /> },
              { value: LIVE, title: 'En direct', description: 'Tout de suite, à deux', icon: <Zap size={19} /> },
            ]} />
          )}
          <label>Jeu
            <select value={game} onChange={(event) => setGame(event.target.value as DialogGame)} disabled={Boolean(fixedGame) || games.length < 2}>
              {games.map((value) => <option key={value} value={value}>{value === 'quiz' ? 'Quiz' : gameLabels[value].label}</option>)}
            </select>
          </label>
          {live && game === 'quiz' && <LengthChoice value={length} onChange={setLength} name="gm-length" />}
          {!live && <fieldset>
            <legend>À qui</legend>
            <div className="gm-options" role="radiogroup" aria-label="Destinataire du défi">
              {options.map((option) => (
                <label key={option.kind}><input type="radio" name="gm-kind" checked={kind === option.kind} onChange={() => choose(option.kind)} /> {option.label}</label>
              ))}
            </div>
          </fieldset>}
          {kind === 'learner' && (
            <label>Camarade
              <select value={target} onChange={(event) => setTarget(event.target.value)}>
                {recipients.classmates.map((mate) => <option key={mate.id} value={mate.id}>{mate.shortName}</option>)}
              </select>
            </label>
          )}
          {!live && kind === 'class' && (
            <label>Classe
              <select value={target} onChange={(event) => setTarget(event.target.value)}>
                {recipients.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          {!live && kind === 'school' && recipients.school && <p className="gm-muted">Tous les élèves de {recipients.school.name} recevront le défi.</p>}
          {live ? (
            <p className="gm-muted">{game === 'quiz' ? 'Pas de réponse en 2 minutes ou un refus : vous pourrez lui envoyer un défi en différé. Pas de notification sur l’appareil entre 21 h et 8 h.'
              : 'Le même tirage pour vous deux, au niveau le plus bas des deux. Pas de réponse en 2 minutes ou un refus : vous pourrez lui envoyer un défi en différé. Pas de notification sur l’appareil entre 21 h et 8 h.'}</p>
          ) : round ? (
            <p className="gm-muted">Score à battre : votre score de cette partie, {round.score} points.</p>
          ) : (
            <label>Score à battre (facultatif)
              <input type="number" min={0} max={100000} inputMode="numeric" value={score} onChange={(event) => setScore(event.target.value)}
                placeholder="Vide : faire de son mieux" />
            </label>
          )}
          {!live && (
            <label>Échéance
              <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
                {DAYS.map((value) => <option key={value} value={value}>{value === 1 ? 'Demain' : `Dans ${value} jours`}</option>)}
              </select>
            </label>
          )}
          {error && <Callout tone="warning"><p role="alert">{error}</p></Callout>}
        </form>
      )}
    </Drawer>
  );
}
