/**
 * Mot mystère du jour (lot B, EVO-123) : le même mot pour toute l'école (un mot personnel sans école), six essais, chaque
 * essai vérifié par le serveur et rendu lettre par lettre (bien placée, ailleurs dans le mot, absente) ; la solution
 * n'arrive qu'à la fin. Clavier allemand à l'écran (ä, ö, ü, ß compris) et clavier de l'ordinateur (lettres, Entrée,
 * retour arrière).
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CornerDownLeft, Delete, Medal } from 'lucide-react';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { useLive } from '../../integration/live';
import { errorText } from '../cards/cards-data';
import {
  fetchMystery, gameLabels, guessMystery, notifyGamesChanged, type LetterStatus, type MysteryState,
} from '../../integration/games';
import { GameOverFeedbackSlot } from './GameOver';

const ROWS = ['qwertzuiopü', 'asdfghjklöä', 'yxcvbnmß'];
const LETTER = /^[a-zäöüß]$/;
const statusText: Record<LetterStatus, string> = { correct: 'bien placée', present: 'ailleurs dans le mot', absent: 'absente' };
const rank: Record<LetterStatus, number> = { absent: 0, present: 1, correct: 2 };

export function MysteryGame({ token }: { token: string }) {
  const toast = useToast();
  const live = useLive<MysteryState>('games:mystery', () => fetchMystery(token), { kinds: ['games'] });
  const [state, setState] = useState<MysteryState | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = state ?? live.data ?? null;

  const keyStatus = new Map<string, LetterStatus>();
  for (const guess of current?.guesses ?? []) {
    for (const cell of guess.letters) {
      const known = keyStatus.get(cell.letter);
      if (!known || rank[cell.status] > rank[known]) keyStatus.set(cell.letter, cell.status);
    }
  }

  const press = useCallback((key: string) => {
    if (!current || current.finished || busy) return;
    setError('');
    if (key === 'Backspace') { setTyped((value) => [...value].slice(0, -1).join('')); return; }
    if (key === 'Enter') return;
    if (LETTER.test(key) && [...typed].length < current.length) setTyped((value) => value + key);
  }, [busy, current, typed]);

  const submit = useCallback(async () => {
    if (!current || current.finished || busy) return;
    if ([...typed].length !== current.length) { setError(`Le mot doit avoir ${current.length} lettres.`); return; }
    setBusy(true);
    try {
      const next = await guessMystery(token, typed);
      setState(next);
      setTyped('');
      if (next.finished) notifyGamesChanged();
    } catch (cause) {
      setError(errorText(cause));
      toast(errorText(cause), 'warning');
    } finally {
      setBusy(false);
    }
  }, [busy, current, toast, token, typed]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, dialog')) return;
      const key = event.key.length === 1 ? event.key.toLocaleLowerCase('de') : event.key;
      if (key === 'Enter') {
        if (target?.closest('button, a')) return;
        event.preventDefault();
        void submit();
      } else if (key === 'Backspace' || LETTER.test(key)) {
        event.preventDefault();
        press(key);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, submit]);

  if (live.loading && !current) return <SkeletonCard lines={5} label="Chargement du mot du jour…" />;
  if (!current) return <Callout tone="warning">{live.error ? errorText(live.error) : 'Le mot du jour est momentanément indisponible.'}</Callout>;

  const rows = Array.from({ length: current.maxTries }, (_, index) => current.guesses[index] ?? null);
  const activeRow = current.finished ? -1 : current.guesses.length;
  return (
    <section className="gm-shell" aria-labelledby="gm-mystery-title">
      <header className="gm-shell-head">
        <div><p className="eyebrow">Jeux · {current.scope === 'school' ? 'le même mot pour toute l’école' : 'votre mot du jour'}</p>
          <h1 id="gm-mystery-title">{gameLabels.mystery.label}</h1></div>
        <Link className="btn btn-ghost btn-sm" to="/espace/jeux">Tous les jeux</Link>
      </header>
      <div className="gm-stage gm-mystery">
        <p className="gm-hint">Un mot allemand de {current.length} lettres, sans article. {current.finished ? '' : `Essai ${current.guesses.length + 1} sur ${current.maxTries}.`}</p>
        <ol className="gm-rows" aria-label="Essais">
          {rows.map((guess, index) => {
            const letters = guess ? guess.letters : [...(index === activeRow ? typed : '')].map((letter) => ({ letter, status: null as LetterStatus | null }));
            return (
              <li key={index}>
                <ol className="gm-row" aria-label={guess ? `Essai ${index + 1} : ${guess.word}` : index === activeRow ? 'Essai en cours' : `Essai ${index + 1}, vide`}>
                  {Array.from({ length: current.length }, (_, position) => {
                    const cell = letters[position];
                    const status = cell?.status ?? null;
                    return (
                      <li key={position} className={`gm-cell${status ? ` is-${status}` : cell ? ' is-typed' : ''}`}
                        aria-label={cell ? `${cell.letter}${status ? `, ${statusText[status]}` : ''}` : 'case vide'}>
                        {cell?.letter ?? ''}
                      </li>
                    );
                  })}
                </ol>
              </li>
            );
          })}
        </ol>
        {error && <p className="gm-solution" role="alert">{error}</p>}
        {current.finished ? (
          <div className="gm-over" role="status">
            <h2>{current.solved ? 'Trouvé, bravo !' : 'Ce sera pour demain !'}</h2>
            <p className="gm-solution">Le mot du jour : <strong lang="de">{current.article ? `${current.article} ` : ''}{current.solution}</strong>
              {current.translation ? ` (${current.translation})` : ''}</p>
            <p className="gm-over-score">{current.score ?? 0}<small> / 600 points</small></p>
            <div className="gm-actions">
              <Link className="btn btn-primary" to="/espace/jeux/classements?jeu=mystery&periode=day"><Medal size={16} aria-hidden="true" /> Classement du jour</Link>
              <Link className="btn btn-ghost" to="/espace/jeux">Autres jeux</Link>
            </div>
            <GameOverFeedbackSlot token={token} game="mystery" result={{
              roundId: current.roundId, game: 'mystery', score: current.score ?? 0, maxScore: 600, correct: current.solved ? 1 : 0, total: 1,
              durationMs: 0, flags: [], personalBest: false, previousBest: null, weekBest: null, details: [], challenge: null,
            }} />
          </div>
        ) : (
          <div className="gm-keyboard" role="group" aria-label="Clavier">
            {ROWS.map((row, index) => (
              <div key={row} className="gm-keys">
                {index === 2 && <button type="button" className="gm-key is-wide" onClick={() => press('Backspace')} aria-label="Effacer une lettre"><Delete size={18} aria-hidden="true" /></button>}
                {[...row].map((letter) => {
                  const status = keyStatus.get(letter);
                  return (
                    <button key={letter} type="button" className={`gm-key${status ? ` is-${status}` : ''}`} onClick={() => press(letter)} lang="de"
                      aria-label={status ? `${letter}, ${statusText[status]}` : letter}>{letter}</button>
                  );
                })}
                {index === 2 && <button type="button" className="gm-key is-wide" onClick={() => void submit()} disabled={busy}><CornerDownLeft size={16} aria-hidden="true" /> Valider</button>}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
