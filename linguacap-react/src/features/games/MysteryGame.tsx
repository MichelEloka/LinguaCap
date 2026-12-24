/**
 * Mot mystère du jour (lot B, EVO-123 ; refait par EVO-147) : le même mot pour toute l'école (un mot tiré des cours de
 * l'élève sans école), six essais vérifiés par le serveur, la solution seulement à la fin.
 *
 * Identité LinguaKlar, « corrections au stylo » sur une page de cahier : les cases vides sont des cases à remplir, les
 * lettres s'écrivent en minuscules (le ß reste un ß), et chaque lettre validée reçoit la marque d'une correction, lisible
 * sans la couleur : bien placée, case teintée, barre pleine et coche ; ailleurs dans le mot, lettre entourée et double
 * flèche ; absente, lettre barrée. Les marques se posent l'une après l'autre (rien avec `prefers-reduced-motion`) ; le
 * clavier à l'écran les reprend.
 *
 * Saisie : clavier allemand à l'écran (ä, ö, ü, ß ; touches au pouce) et clavier de l'ordinateur (lettres, Entrée, retour
 * arrière). Un clic sur une touche ne lui donne pas le focus : Entrée valide toujours le mot ; au clavier seul (Tab), Entrée
 * appuie la touche choisie. Un mot absent du lexique LinguaKlar ou déjà proposé est refusé sans coûter d'essai : les
 * lettres restent pour être corrigées. Après trois essais, un indice (la traduction) coûte 50 points.
 *
 * Fin : score, rang du jour dans l'école, série de jours joués, fiche du mot (article en couleur, pluriel, traduction,
 * son, exemple du cours), statistiques, mots refusés à signaler (« ce mot existe »), heure du mot suivant. Aucun défi
 * (un mot par jour, le même pour l'école) ; un partage en texte seul, sans le mot.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, Check, Clock3, CornerDownLeft, Delete, Flame, Lightbulb, Medal, Share2, Volume2 } from 'lucide-react';
import { Dialog } from '../../components/ui';
import { Bars, Callout, Facts, SkeletonCard, useToast } from '../../design/kit';
import { FormActions } from '../../design/kit-form';
import { activeLocale } from '../../i18n/locale';
import { translated } from '../../i18n/translator';
import { useLive } from '../../integration/live';
import {
  fetchBoard, fetchMystery, fetchScopes, gameLabels, guessMystery, hintMystery, notifyGamesChanged, type GameBoardRow, type GameScope,
  type LetterStatus, type MysteryGuess, type MysteryState,
} from '../../integration/games';
import { errorText } from '../cards/cards-data';
import { useFocusMode } from '../exchanges/focus';
import { GameOverFeedbackSlot } from './GameOver';
import { WordReportButton, WordReports } from './WordReport';
import { useWordSound, type SpokenItem } from './word-sound';
import './mystery.css';

/** Clavier allemand (QWERTZ) : trois rangées de lettres, puis Effacer, ä, ö, ü et Entrée. */
const ROWS: readonly string[][] = [[...'qwertzuiop'], [...'asdfghjkl'], [...'yxcvbnmß']];
const UMLAUTS = ['ä', 'ö', 'ü'];
const LETTER = /^[a-zäöüß]$/;
const rank: Record<LetterStatus, number> = { absent: 0, present: 1, correct: 2 };
/** Délai entre deux marques d'un essai (CSS : --mw-step). */
const STEP_MS = 90;
const MARK_MS = 360;

/** Lettre et son état, pour les lecteurs d'écran (« h, bien placée »). */
export function letterLabel(letter: string, status: LetterStatus): string {
  if (status === 'correct') return `${letter}, bien placée`;
  if (status === 'present') return `${letter}, ailleurs dans le mot`;
  return `${letter}, absente du mot`;
}
/** Majuscule d'une lettre annoncée (le ß reste un ß). */
const upper = (letter: string) => (letter === 'ß' ? 'ß' : letter.toLocaleUpperCase('de'));
const english = () => activeLocale() === 'en';
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/** Meilleur état connu de chaque lettre (bien placée l'emporte sur ailleurs, qui l'emporte sur absente). */
function knownLetters(guesses: readonly MysteryGuess[]) {
  const known = new Map<string, LetterStatus>();
  for (const guess of guesses) {
    for (const cell of guess.letters) {
      const before = known.get(cell.letter);
      if (!before || rank[cell.status] > rank[before]) known.set(cell.letter, cell.status);
    }
  }
  return known;
}

/** Heure actuelle, relue chaque minute (heure du mot suivant). */
function useNow(every = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(timer);
  }, [every]);
  return now;
}

/** « 5 h 12 min », « 42 min », « moins d'une minute ». */
function waitText(ms: number) {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  if (minutes < 1) return 'moins d’une minute';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function MysteryGame({ token }: { token: string }) {
  const toast = useToast();
  const live = useLive<MysteryState>('games:mystery', () => fetchMystery(token), { kinds: ['games'] });
  const [state, setState] = useState<MysteryState | null>(null);
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState<{ text: string; refused: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<number | null>(null);
  const [announce, setAnnounce] = useState<{ guess: MysteryGuess; index: number } | null>(null);
  // Fin montrée après la dernière marque posée (tout de suite au retour sur la page).
  const [overShown, setOverShown] = useState(true);
  const [asking, setAsking] = useState(false);
  const current = state ?? live.data ?? null;
  const finished = current?.finished ?? false;
  useFocusMode('partie', Boolean(current) && !finished);

  const known = useMemo(() => knownLetters(current?.guesses ?? []), [current?.guesses]);
  const length = current?.length ?? 0;

  const press = useCallback((key: string) => {
    if (!current || current.finished || busy) return;
    setMessage(null);
    if (key === 'Backspace') { setTyped((value) => [...value].slice(0, -1).join('')); return; }
    if (LETTER.test(key)) setTyped((value) => ([...value].length < current.length ? value + key : value));
  }, [busy, current]);

  const submit = useCallback(async () => {
    if (!current || current.finished || busy) return;
    if ([...typed].length !== current.length) {
      setMessage({ text: `Le mot doit avoir ${current.length} lettres.`, refused: false });
      return;
    }
    setBusy(true);
    try {
      const next = await guessMystery(token, typed);
      setState(next);
      if (next.rejected) {
        const word = next.rejected.word;
        setMessage({
          refused: true,
          text: next.rejected.reason === 'repeated' ? `Vous avez déjà proposé « ${word} » : aucun essai compté.`
            : `« ${word} » n’est pas dans le lexique LinguaKlar : aucun essai compté.`,
        });
        return;
      }
      const index = next.guesses.length - 1;
      setTyped('');
      setMessage(null);
      setFresh(index);
      setAnnounce({ guess: next.guesses[index], index });
      if (next.finished) {
        notifyGamesChanged();
        if (reducedMotion()) setOverShown(true);
        else {
          setOverShown(false);
          window.setTimeout(() => setOverShown(true), next.length * STEP_MS + MARK_MS + 250);
        }
      }
    } catch (cause) {
      setMessage({ text: errorText(cause), refused: false });
      toast(errorText(cause), 'warning');
      void live.reload();
    } finally {
      setBusy(false);
    }
  }, [busy, current, live, toast, token, typed]);

  async function takeHint() {
    setAsking(false);
    try {
      setState(await hintMystery(token));
    } catch (cause) {
      toast(errorText(cause), 'warning');
      void live.reload();
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, dialog, [contenteditable="true"]')) return;
      const key = event.key.length === 1 ? event.key.toLocaleLowerCase('de') : event.key;
      if (key === 'Enter') {
        // Au clavier seul, Entrée appuie la touche ou le bouton choisi (Tab) ; sinon elle valide le mot.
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

  // Nouveau jour : le mot suivant arrive à minuit (heure de Paris).
  const now = useNow();
  const nextAt = current?.nextAt ? Date.parse(current.nextAt) : null;
  useEffect(() => {
    if (nextAt !== null && now >= nextAt) {
      setState(null);
      setTyped('');
      setFresh(null);
      void live.reload();
    }
  }, [live, nextAt, now]);

  if (live.loading && !current) return <SkeletonCard lines={5} label="Chargement du mot du jour…" />;
  if (!current) return <Callout tone="warning">{live.error ? errorText(live.error) : 'Le mot du jour est momentanément indisponible.'}</Callout>;

  const school = current.scope === 'school';
  const tries = current.guesses.length;
  const hintAfter = current.hintAfter ?? 3;
  const hintCost = current.hintCost ?? 50;
  const hintReady = !finished && !current.hintUsed && tries >= hintAfter && current.hintAfter !== undefined;
  const clue = current.hint ? (english() && current.hint.translationEn ? { text: current.hint.translationEn, lang: 'en' } : { text: current.hint.translation, lang: 'fr' }) : null;
  const over = finished && overShown;

  return (
    <section className={`gm-shell mw${over ? ' is-over' : ' is-playing'}`} aria-labelledby="mw-title"
      style={{ ['--mw-len' as string]: String(current.length) } as CSSProperties}>
      <header className="gm-shell-head mw-head">
        <div className="mw-head-main"><p className="eyebrow">{school ? 'Jeux · le même mot pour toute l’école' : 'Jeux · votre mot du jour'}</p>
          <h1 id="mw-title">{gameLabels.mystery.label}</h1>
          {!finished && (
            <p className="mw-sub"><span className="mw-wide">{`Un mot allemand de ${current.length} lettres, sans article.`}</span>
              <span className="mw-narrow">{`${current.length} lettres, sans article`}</span></p>
          )}</div>
        <div className="mw-head-side">
          {!finished && <span className="gm-meter mw-try">{`Essai ${Math.min(tries + 1, current.maxTries)} sur ${current.maxTries}`}</span>}
          <Link className="btn btn-ghost btn-sm gm-all" to="/espace/jeux">Tous les jeux</Link>
        </div>
      </header>
      <div className="gm-stage mw-stage">
        <div className="mw-play">
          <Board state={current} typed={typed} fresh={fresh} refused={Boolean(message?.refused)} />
          {message && <p className={`mw-message${message.refused ? ' is-refused' : ''}`} role="alert">{message.text}</p>}
          {/* Légende, indice : sur téléphone, l'indice (bouton ou traduction) et un message prennent la place de la légende. */}
          <div className={`mw-tools${hintReady || clue ? ' has-hint' : ''}`}>
            {!finished && <Legend />}
            {hintReady && (
              <button type="button" className="btn btn-outline btn-sm mw-hint-button" onClick={() => setAsking(true)}>
                <Lightbulb size={15} strokeWidth={1.75} aria-hidden="true" /> {`Indice (−${hintCost} points)`}
              </button>
            )}
            {clue && (
              <p className="mw-clue"><Lightbulb size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Indice : <q lang={clue.lang} translate="no">{clue.text}</q></span>
                {!finished && <small>{`−${hintCost} points si vous trouvez`}</small>}</p>
            )}
          </div>
          {!finished && <Keyboard known={known} busy={busy} onPress={press} onSubmit={() => void submit()} />}
          {!finished && <p className="mw-keys-help">Au clavier : tapez les lettres, Entrée pour valider, retour arrière pour effacer.</p>}
        </div>
        {over && <MysteryOver token={token} state={current} nextAt={nextAt} now={now} />}
        {finished && !over && <p className="sr-only" role="status">Correction de l’essai…</p>}
      </div>
      <p className="sr-only" aria-live="polite">
        {announce && (
          <>
            <span>{`Essai ${announce.index + 1} :`}</span>{' '}
            {announce.guess.letters.map((cell, index) => <span key={index}>{letterLabel(upper(cell.letter), cell.status)}{index < length - 1 ? ' ; ' : '.'}</span>)}
            {finished && current.solved && <span>{tries > 1 ? ` Trouvé en ${tries} essais.` : ' Trouvé du premier coup.'}</span>}
            {finished && !current.solved && <span> Les six essais sont joués.</span>}
          </>
        )}
      </p>
      {asking && (
        <Dialog title="Prendre l’indice ?" onClose={() => setAsking(false)}>
          <p>{`L’indice donne la traduction du mot du jour. Si vous trouvez le mot, votre score aura ${hintCost} points de moins ; sans indice, il reste inchangé.`}</p>
          <FormActions>
            <button type="button" className="btn btn-ghost" onClick={() => setAsking(false)}>Annuler</button>
            <button type="button" className="btn btn-primary" onClick={() => void takeHint()}><Lightbulb size={16} aria-hidden="true" /> Voir l’indice</button>
          </FormActions>
        </Dialog>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Grille et clavier
// ---------------------------------------------------------------------------------------------------------------------

/** Marque d'une lettre validée (coche, double flèche ; la barre et le trait sont dessinés en CSS). */
function Mark({ status }: { status: LetterStatus }) {
  if (status === 'correct') return <span className="mw-mark" aria-hidden="true"><Check strokeWidth={2.5} /></span>;
  if (status === 'present') return <span className="mw-mark" aria-hidden="true"><ArrowLeftRight strokeWidth={2.25} /></span>;
  return null;
}

function Cell({ letter, status, index }: { letter: string; status: LetterStatus; index: number }) {
  return (
    <li className={`mw-cell is-${status}`} aria-label={letterLabel(letter, status)} style={{ ['--i' as string]: String(index) } as CSSProperties}>
      <span className="mw-letter" lang="de" aria-hidden="true">{letter}</span>
      <Mark status={status} />
    </li>
  );
}

function Board({ state, typed, fresh, refused }: { state: MysteryState; typed: string; fresh: number | null; refused: boolean }) {
  const active = state.finished ? -1 : state.guesses.length;
  const letters = [...typed];
  return (
    <ol className="mw-board" aria-label="Essais">
      {Array.from({ length: state.maxTries }, (_, row) => {
        const guess = state.guesses[row];
        const number = <span className="mw-row-num" aria-hidden="true">{row + 1}</span>;
        if (guess) {
          return (
            <li key={row} className={`mw-row is-played${fresh === row ? ' is-new' : ''}${guess.word === state.solution ? ' is-solution' : ''}`}>
              {number}
              <ol className="mw-cells" aria-label={`Essai ${row + 1} : ${guess.word}`}>
                {guess.letters.map((cell, index) => <Cell key={index} letter={cell.letter} status={cell.status} index={index} />)}
              </ol>
            </li>
          );
        }
        if (row === active) {
          return (
            <li key={row} className={`mw-row is-active${refused ? ' is-refused' : ''}`}>
              {number}
              <div className="mw-cells" role="group" aria-label={letters.length ? `Essai ${row + 1}, en cours : ${typed}` : `Essai ${row + 1}, en cours : aucune lettre`}>
                {Array.from({ length: state.length }, (_, index) => (
                  <span key={index} className={`mw-cell${letters[index] ? ' is-typed' : ''}${index === letters.length ? ' is-caret' : ''}`} aria-hidden="true">
                    <span className="mw-letter" lang="de">{letters[index] ?? ''}</span>
                  </span>
                ))}
              </div>
            </li>
          );
        }
        return (
          <li key={row} className="mw-row is-empty">
            {number}
            <span className="sr-only">{`Essai ${row + 1}, à venir`}</span>
            <div className="mw-cells" aria-hidden="true">
              {Array.from({ length: state.length }, (_, index) => <span key={index} className="mw-cell" />)}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Légende des marques, sous la grille. */
function Legend() {
  return (
    <ul className="mw-legend" aria-label="Lecture des corrections">
      <li><span className="mw-cell is-correct is-mini" aria-hidden="true"><span className="mw-letter" lang="de">a</span><Mark status="correct" /></span> Bien placée</li>
      <li><span className="mw-cell is-present is-mini" aria-hidden="true"><span className="mw-letter" lang="de">a</span><Mark status="present" /></span> Ailleurs</li>
      <li><span className="mw-cell is-absent is-mini" aria-hidden="true"><span className="mw-letter" lang="de">a</span></span> Absente du mot</li>
    </ul>
  );
}

function Keyboard({ known, busy, onPress, onSubmit }: {
  known: Map<string, LetterStatus>; busy: boolean; onPress: (key: string) => void; onSubmit: () => void;
}) {
  // Un clic ou un toucher ne donne pas le focus à la touche : Entrée, au clavier de l'ordinateur, valide toujours le mot.
  const keep = (event: MouseEvent) => event.preventDefault();
  const key = (letter: string) => {
    const status = known.get(letter);
    return (
      <button key={letter} type="button" className={`mw-key${status ? ` is-${status}` : ''}`} onMouseDown={keep} onClick={() => onPress(letter)}
        aria-label={status ? letterLabel(letter, status) : letter}>
        <span className="mw-key-letter" lang="de">{letter}</span>
        {status && <Mark status={status} />}
      </button>
    );
  };
  return (
    <div className="mw-keyboard" role="group" aria-label="Clavier">
      {ROWS.map((row) => <div key={row.join('')} className="mw-keys">{row.map(key)}</div>)}
      <div className="mw-keys">
        <button type="button" className="mw-key is-action" onMouseDown={keep} onClick={() => onPress('Backspace')} aria-label="Effacer une lettre">
          <Delete size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
        {UMLAUTS.map(key)}
        <button type="button" className="mw-key is-action is-submit" onMouseDown={keep} onClick={onSubmit} disabled={busy}>
          <CornerDownLeft size={17} strokeWidth={1.75} aria-hidden="true" /><span className="mw-key-text">Entrée</span>
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Fin de partie
// ---------------------------------------------------------------------------------------------------------------------

/** Rang de l'élève au classement du jour de son école (classement masqué par l'école : rien). */
function useSchoolRank(token: string, active: boolean) {
  const [rank, setRank] = useState<{ row: GameBoardRow; scope: GameScope } | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    fetchScopes(token).then(async ({ scopes }) => {
      const scope = scopes.find((item) => item.kind === 'school');
      if (!scope) return;
      const board = await fetchBoard(token, scope, 'mystery', 'day');
      if (alive && !board.hidden && board.me) setRank({ row: board.me, scope });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [active, token]);
  return rank;
}

/** Date du jour du mot (« 24 décembre »). */
function dayLabel(day: string) {
  const date = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? day
    : date.toLocaleDateString(english() ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** Partage en texte seul, sans le mot ni la grille : la partie, le nombre d'essais et la série. */
function shareText(state: MysteryState) {
  const tries = state.guesses.length;
  const streak = state.stats?.streak ?? 0;
  const result = !state.solved ? translated('pas trouvé cette fois')
    : tries > 1 ? translated(`trouvé en ${tries} essais sur ${state.maxTries}`) : translated('trouvé du premier coup');
  const series = streak > 1 ? translated(`série de ${streak} jours`) : null;
  const title = translated(`LinguaKlar · Mot mystère du jour, ${dayLabel(state.day)}`);
  return `${title} : ${result}${series ? ` · ${series}` : ''}.`;
}

function MysteryOver({ token, state, nextAt, now }: { token: string; state: MysteryState; nextAt: number | null; now: number }) {
  const toast = useToast();
  const titleId = useId();
  const statsId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const school = state.scope === 'school';
  const rank = useSchoolRank(token, school && state.solved);
  const tries = state.guesses.length;
  const stats = state.stats;
  const entry = state.entry;
  const article = entry?.article ?? state.article;
  const word = entry?.word ?? state.solution ?? '';
  const meaning = english() && entry?.translationEn ? { text: entry.translationEn, lang: 'en' } : { text: entry?.translation ?? state.translation ?? '', lang: 'fr' };
  const spoken = useMemo<SpokenItem[]>(() => (word ? [{ id: 'w', word, article, audio: entry?.audio ?? null }] : []), [article, entry?.audio, word]);
  const voice = useWordSound(spoken, 'mystery');
  const refused = state.refused ?? [];
  const canShare = typeof navigator !== 'undefined' && (typeof navigator.share === 'function' || Boolean(navigator.clipboard));
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  async function share() {
    const text = shareText(state);
    const url = typeof window !== 'undefined' ? window.location.origin : '';
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      toast('Résultat copié : collez-le où vous voulez.', 'success');
    } catch (cause) {
      if ((cause as { name?: string })?.name !== 'AbortError') toast('Le partage n’a pas abouti.', 'warning');
    }
  }

  const distribution = stats?.distribution ?? [];
  const solvedShare = stats && stats.played ? Math.round((stats.solved / stats.played) * 100) : 0;
  return (
    <div className="mw-over" aria-labelledby={titleId}>
      <div className="mw-over-head">
        <h2 id={titleId} ref={heading} tabIndex={-1}>
          {!state.solved ? 'Pas trouvé cette fois' : tries > 1 ? `Trouvé en ${tries} essais` : 'Trouvé du premier coup'}
        </h2>
        <p className="gm-over-score">{state.score ?? 0}<small> / 600 points</small></p>
        {state.solved && state.hintUsed && <p className="gm-muted">{`Indice pris : ${state.hintCost ?? 50} points de moins.`}</p>}
        <ul className="gm-badges">
          {rank && <li><Medal size={15} strokeWidth={1.75} aria-hidden="true" /> {rank.row.rank === 1 ? `1er du jour · ${rank.scope.name}` : `${rank.row.rank}e du jour · ${rank.scope.name}`}</li>}
          {stats && stats.streak > 0 && (
            <li className={stats.streak > 1 && stats.streak >= stats.best ? 'is-best' : undefined}>
              <Flame size={15} strokeWidth={1.75} aria-hidden="true" /> {stats.streak > 1 ? `Série : ${stats.streak} jours d’affilée` : 'Série : 1 jour'}
            </li>
          )}
        </ul>
      </div>

      <article className="mw-entry" aria-labelledby={`${titleId}-word`}>
        <p className="eyebrow" id={`${titleId}-word`}>Le mot du jour</p>
        <div className="mw-entry-head">
          <p className="mw-entry-word" lang="de" translate="no">
            {article && <span className={`mw-article is-${article}`}>{article}</span>}
            <strong>{word}</strong>
          </p>
          {voice.available && spoken[0] && voice.canSay(spoken[0]) && (
            <button type="button" className="btn btn-outline btn-sm mw-listen" onClick={() => voice.say(spoken[0])}
              aria-pressed={voice.playing === 'mystery:w' || undefined}>
              <Volume2 size={16} strokeWidth={1.75} aria-hidden="true" /> Écouter
            </button>
          )}
        </div>
        {entry?.plural && <p className="mw-entry-plural"><span>Pluriel</span> <span lang="de" translate="no">die {entry.plural}</span></p>}
        {meaning.text && <p className="mw-entry-meaning" lang={meaning.lang} translate="no">{meaning.text}</p>}
        {entry?.example && (
          <figure className="mw-entry-example">
            <blockquote lang="de" translate="no">{entry.example}</blockquote>
            <figcaption>Exemple de votre cours</figcaption>
          </figure>
        )}
      </article>

      {stats && stats.played > 0 && (
        <section className="mw-stats" aria-labelledby={statsId}>
          <h3 id={statsId}>Vos statistiques</h3>
          <Facts items={[
            { label: 'Parties jouées', value: stats.played },
            { label: 'Mots trouvés', value: `${solvedShare} %` },
            { label: 'Série', value: `${stats.streak} ${stats.streak > 1 ? 'jours' : 'jour'}` },
            { label: 'Meilleure série', value: `${stats.best} ${stats.best > 1 ? 'jours' : 'jour'}` },
          ]} />
          {stats.solved > 0 && (
            <div className="mw-distribution">
              <p className="mw-distribution-title">Mots trouvés selon le nombre d’essais</p>
              <Bars height={112} label="Mots trouvés selon le nombre d’essais" data={distribution.map((count, index) => ({
                label: `${index + 1}`, value: count, muted: !(state.solved && index + 1 === tries),
              }))} />
            </div>
          )}
        </section>
      )}

      {refused.length > 0 && (
        <section className="mw-refused" aria-labelledby={`${statsId}-refused`}>
          <h3 id={`${statsId}-refused`}>Mots refusés</h3>
          <p className="gm-muted">Ces mots ne sont pas (encore) dans le lexique LinguaKlar et n’ont coûté aucun essai. Un mot existe ? Signalez-le : l’équipe LinguaKlar le relit.</p>
          <WordReports token={token} roundId={state.roundId} enabled>
            <ul>
              {refused.map((text) => (
                <li key={text}><span lang="de" translate="no">{text}</span><WordReportButton itemId="w" word={text} /></li>
              ))}
            </ul>
          </WordReports>
        </section>
      )}

      {nextAt !== null && nextAt > now && (
        <p className="mw-next"><Clock3 size={16} strokeWidth={1.75} aria-hidden="true" /> {`Prochain mot dans ${waitText(nextAt - now)}`}</p>
      )}
      <div className="gm-actions">
        {school && <Link className="btn btn-primary" to="/espace/jeux/classements?jeu=mystery&periode=day"><Medal size={16} aria-hidden="true" /> Classement du jour</Link>}
        {canShare && <button type="button" className="btn btn-soft" onClick={() => void share()}><Share2 size={16} aria-hidden="true" /> Partager mon résultat</button>}
        <Link className={`btn ${school ? 'btn-ghost' : 'btn-primary'}`} to="/espace/jeux">Autres jeux</Link>
      </div>
      <GameOverFeedbackSlot token={token} game="mystery" result={{
        roundId: state.roundId, game: 'mystery', score: state.score ?? 0, maxScore: 600, correct: state.solved ? 1 : 0, total: 1,
        durationMs: 0, flags: [], personalBest: false, previousBest: null, weekBest: null, details: [], challenge: null,
      }} />
    </div>
  );
}
