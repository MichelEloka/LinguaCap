/**
 * Lancer un défi (lot B, EVO-121) : jeu, destinataire (élève : un camarade de son école ou de ses classes, ou une de ses
 * classes ; professeur : une de ses classes ou toute son école), score à battre (celui de la partie qu'on vient de jouer,
 * un score choisi, ou « faire de son mieux ») et échéance de 1 à 14 jours (3 par défaut). Pas de texte libre.
 */
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Callout, Drawer, SkeletonCard, useToast } from '../../design/kit';
import { newClientId } from '../exchanges/common';
import { errorText } from '../cards/cards-data';
import {
  createChallenge, fetchRecipients, gameLabels, notifyGamesChanged, type Challenge, type ChallengeRecipients, type ChallengeScopeKind,
  type RoundGameId,
} from '../../integration/games';

const ROUND_GAMES: RoundGameId[] = ['memory', 'articles', 'sentence', 'match', 'typing', 'listening', 'speed'];
const DAYS = Array.from({ length: 14 }, (_, index) => index + 1);

export function ChallengeDialog({ token, game: fixedGame, round, defaultTo, onClose, onCreated }: {
  token: string; game?: RoundGameId; round?: { id: string; score: number }; defaultTo?: { kind: ChallengeScopeKind; id: string };
  onClose: () => void; onCreated?: (challenge: Challenge) => void;
}) {
  const toast = useToast();
  const formId = useId();
  const [recipients, setRecipients] = useState<ChallengeRecipients | null>(null);
  const [failure, setFailure] = useState('');
  const [game, setGame] = useState<RoundGameId>(fixedGame ?? 'memory');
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

  const options = recipients ? [
    ...(recipients.role === 'learner' && recipients.classmates.length ? [{ kind: 'learner' as const, label: 'Un camarade' }] : []),
    ...(recipients.classes.length ? [{ kind: 'class' as const, label: recipients.role === 'learner' ? 'Ma classe' : 'Une classe' }] : []),
    ...(recipients.school ? [{ kind: 'school' as const, label: 'Toute l’école' }] : []),
  ] : [];

  function choose(next: ChallengeScopeKind) {
    setKind(next);
    if (!recipients) return;
    setTarget(next === 'learner' ? recipients.classmates[0]?.id ?? '' : next === 'class' ? recipients.classes[0]?.id ?? '' : recipients.school?.id ?? '');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target) { setError('Choisissez à qui lancer le défi.'); return; }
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
    <Drawer title="Lancer un défi" description="Vos camarades reçoivent un avis et jouent quand ils veulent avant l’échéance." onClose={onClose}
      footer={<div className="rc-drawer-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={!recipients || busy || !options.length}>
          {busy ? 'Envoi…' : 'Lancer le défi'}
        </button>
      </div>}>
      {failure ? (
        <div role="alert"><Callout tone="warning" title="Destinataires indisponibles"><p>{failure}</p></Callout></div>
      ) : !recipients ? (
        <SkeletonCard lines={4} label="Chargement des destinataires…" />
      ) : !options.length ? (
        <Callout tone="info" title="Personne à défier pour le moment">
          <p>{recipients.role === 'learner' ? 'Rejoignez une école ou une classe pour défier vos camarades.' : 'Créez une classe ou rejoignez une école pour lancer un défi.'}</p>
        </Callout>
      ) : (
        <form id={formId} className="gm-form" onSubmit={submit}>
          <label>Jeu
            <select value={game} onChange={(event) => setGame(event.target.value as RoundGameId)} disabled={Boolean(fixedGame)}>
              {ROUND_GAMES.map((value) => <option key={value} value={value}>{gameLabels[value].label}</option>)}
            </select>
          </label>
          <fieldset>
            <legend>À qui</legend>
            <div className="gm-options" role="radiogroup" aria-label="Destinataire du défi">
              {options.map((option) => (
                <label key={option.kind}><input type="radio" name="gm-kind" checked={kind === option.kind} onChange={() => choose(option.kind)} /> {option.label}</label>
              ))}
            </div>
          </fieldset>
          {kind === 'learner' && (
            <label>Camarade
              <select value={target} onChange={(event) => setTarget(event.target.value)}>
                {recipients.classmates.map((mate) => <option key={mate.id} value={mate.id}>{mate.shortName}</option>)}
              </select>
            </label>
          )}
          {kind === 'class' && (
            <label>Classe
              <select value={target} onChange={(event) => setTarget(event.target.value)}>
                {recipients.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          {kind === 'school' && recipients.school && <p className="gm-muted">Tous les élèves de {recipients.school.name} recevront le défi.</p>}
          {round ? (
            <p className="gm-muted">Score à battre : votre score de cette partie, {round.score} points.</p>
          ) : (
            <label>Score à battre (facultatif)
              <input type="number" min={0} max={100000} inputMode="numeric" value={score} onChange={(event) => setScore(event.target.value)}
                placeholder="Vide : faire de son mieux" />
            </label>
          )}
          <label>Échéance
            <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
              {DAYS.map((value) => <option key={value} value={value}>{value === 1 ? 'Demain' : `Dans ${value} jours`}</option>)}
            </select>
          </label>
          {error && <Callout tone="warning"><p role="alert">{error}</p></Callout>}
        </form>
      )}
    </Drawer>
  );
}
