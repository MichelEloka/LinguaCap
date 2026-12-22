/**
 * « Rejoindre un quiz » (EVO-122), `/espace/quiz/rejoindre[?code=]` : code à 6 chiffres (le lien du QR code le remplit et
 * rejoint aussitôt), et parties en cours des classes et de l'école de l'élève. Bandeau global « Quiz en direct »
 * (`LiveQuizBanner`) et carte « Rejoindre un quiz » de la page des jeux (`JoinQuizCard`, placée à l'intégration du lot B).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Radio, Zap } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Card } from '../../design/kit';
import { isMockMode } from '../../integration/api';
import { useLive } from '../../integration/live';
import { cleanCode, currentLiveGames, joinLiveGame, type LiveCurrentGame } from '../../integration/live-quiz';
import { errorText } from '../exchanges/common';
import './live-quiz.css';

const useCurrentGames = (token: string, enabled = true) =>
  useLive(enabled ? 'live-quiz-current' : null, () => currentLiveGames(token), { kinds: ['live'] });

const scopeText = (game: LiveCurrentGame) => (game.scopeKind === 'class' ? `Classe ${game.scopeName}` : game.scopeName);

export function JoinPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fieldId = useId();
  const [code, setCode] = useState(cleanCode(params.get('code') ?? ''));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const current = useCurrentGames(token);
  const auto = useRef(false);

  async function join(value: string) {
    if (value.length !== 6) { setProblem('Le code d’une partie compte 6 chiffres.'); return; }
    setBusy(true);
    setProblem('');
    try {
      const view = await joinLiveGame(token, value);
      navigate(`/espace/quiz/jouer/${view.id}`);
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  // Lien du QR code : la partie est rejointe sans autre geste.
  useEffect(() => {
    const fromLink = cleanCode(params.get('code') ?? '');
    if (auto.current || fromLink.length !== 6) return;
    auto.current = true;
    void join(fromLink);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function submit(event: FormEvent) {
    event.preventDefault();
    void join(code);
  }

  const games = current.data?.games ?? [];
  return (
    <div className="lq-page lq-join-page">
      <PageHeading title="Rejoindre un quiz" description="Saisissez le code affiché par votre professeur." />
      <form className="lq-join-form panel" onSubmit={submit}>
        <label htmlFor={fieldId}>Code de la partie</label>
        <input id={fieldId} className="lq-code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456"
          value={code} onChange={(event) => setCode(cleanCode(event.target.value))} aria-describedby={problem ? `${fieldId}-error` : undefined} />
        {problem && <p id={`${fieldId}-error`} className="inline-message warning" role="alert">{problem}</p>}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy || code.length !== 6}>
          {busy ? 'Connexion…' : 'Rejoindre'}
        </button>
        {isMockMode && <p className="muted lq-hint">Simulateur : une partie d’essai animée par Sophie L. vous attend avec le code 482913.</p>}
      </form>
      {games.length > 0 && (
        <Card title="Parties en cours" icon={<Radio size={18} aria-hidden="true" />}>
          <ul className="lq-current">
            {games.map((game) => (
              <li key={game.id}>
                <span><strong>{game.title}</strong><small className="muted">Quiz en direct · {scopeText(game)}</small></span>
                {game.joined
                  ? <Link className="btn btn-outline btn-sm" to={`/espace/quiz/jouer/${game.id}`}>Reprendre</Link>
                  : <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => join(game.code)}>Rejoindre</button>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/** Bandeau global de l'élève : une partie en cours dans sa classe ou son école (masqué sur les écrans du quiz). */
export function LiveQuizBanner({ token }: { token: string }) {
  const { pathname } = useLocation();
  const onQuiz = pathname.startsWith('/espace/quiz');
  const current = useCurrentGames(token, !onQuiz);
  const game = current.data?.games[0];
  if (onQuiz || !game) return null;
  return (
    <div className="lq-banner" role="status">
      <Zap size={18} aria-hidden="true" />
      <span>Quiz en direct · {scopeText(game)} : <strong>{game.title}</strong></span>
      <Link className="btn btn-primary btn-sm" to={game.joined ? `/espace/quiz/jouer/${game.id}` : `/espace/quiz/rejoindre?code=${game.code}`}>
        {game.joined ? 'Reprendre' : 'Rejoindre'} <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </div>
  );
}

/** Carte « Rejoindre un quiz » de la page des jeux (lot B) : deux lignes à ajouter à l'intégration. */
export function JoinQuizCard({ token }: { token: string }) {
  const current = useCurrentGames(token);
  const game = current.data?.games[0];
  return (
    <Card title="Quiz en direct" icon={<Zap size={18} aria-hidden="true" />} className="lq-card">
      <p className="muted">{game ? `Une partie vous attend : ${game.title}.` : 'Votre professeur lance un quiz ? Entrez son code pour jouer avec la classe.'}</p>
      <Link className="btn btn-primary" to={game ? (game.joined ? `/espace/quiz/jouer/${game.id}` : `/espace/quiz/rejoindre?code=${game.code}`) : '/espace/quiz/rejoindre'}>
        {game ? (game.joined ? 'Reprendre' : 'Rejoindre') : 'Rejoindre un quiz'}
      </Link>
    </Card>
  );
}
