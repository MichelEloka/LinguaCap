/**
 * Plateaux des jeux de lettres (EVO-160), les mêmes en solo, « Tout le niveau », défis, défi du jour et parties en direct :
 *
 * - Moisson de mots (LettersBoard) : 7 à 9 lettres tirées d'un mot du lexique LinguaKlar du niveau, deux minutes pour
 *   écrire le plus de mots possible (3 lettres au moins) ; chaque mot part au serveur, qui le juge tout de suite (points
 *   selon la longueur, déjà trouvé, pas dans le lexique) ;
 * - Mot-fleuve (LongestBoard) : un tirage à la fois, 40 secondes pour le mot le plus long possible ; le plus long mot du
 *   tirage s'affiche ensuite ;
 * - Lettres mêlées (AnagramsBoard) : un mot de vos cours aux lettres mélangées, la traduction pour indice ; deux essais
 *   ou « Je passe ».
 *
 * Tuiles en grands boutons (toucher ou clic : la lettre s'ajoute au mot, la tuile se grise), « Mélanger », « Effacer », un
 * champ pour l'allemand (ni majuscule automatique, ni correction, ni vérification d'orthographe) et la barre ä ö ü ß quand
 * le tirage a ces lettres. Majuscules ignorées, article facultatif ; ae, oe, ue, ss acceptés pour ä, ö, ü, ß du tirage.
 * Une faute de frappe (lettre absente du tirage, mot trop court) ne coûte rien. La seule validation est celle du serveur
 * (LetterGames.judge). Fin de partie : LetterCorrections (mots écrits, mots possibles, « Ce mot existe ? »).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowRight, Check, CircleHelp, Clock, CornerDownLeft, Delete, Lightbulb, Minus, Shuffle, SkipForward, X } from 'lucide-react';
import { useToast } from '../../design/kit';
import { activeLocale } from '../../i18n/locale';
import { translated } from '../../i18n/translator';
import {
  answerWord, type GameDetail, type GameItem, type GameResult, type GameRound, type GridWord, type LetterProposal, type SentenceCheck,
} from '../../integration/games';
import { errorText } from '../exchanges/common';
import { Countdown } from '../live-quiz/live-ui';
import { GermanKeys } from '../pilot/german-keys';
import { useTicker } from './GameShell';
import { SayWord } from './SayWord';
import { WordReportButton, WordReports } from './WordReport';
import '../live-quiz/live-quiz.css';
import './games.css';
import './letters.css';

const english = () => activeLocale() === 'en';
/** Traduction choisie d'après la langue de l'interface (les gloses ne passent pas au traducteur). */
const gloss = (french: string | null | undefined, inEnglish: string | null | undefined) =>
  (english() && inEnglish?.trim() ? inEnglish : french) ?? '';
/** Remarque du serveur, traduite (interface en anglais). */
const noteText = (note: string | null | undefined) => (note ? translated(note) : '');
/** Bouton sous le champ : le champ garde le focus (et le clavier du téléphone reste ouvert). */
const keepField = (event: { preventDefault: () => void }) => event.preventDefault();
const ARTICLES = ['der', 'die', 'das'];
const UMLAUTS: [string, string][] = [['ä', 'ae'], ['ö', 'oe'], ['ü', 'ue'], ['ß', 'ss']];

/** Lettre d'une tuile, en capitale (ß reste ß). */
const tileText = (letter: string) => (letter === 'ß' ? 'ß' : letter.toLocaleUpperCase('de'));
/** Lettres d'un tirage (minuscules, ä ö ü ß comprises). */
const lettersOf = (item: GameItem | undefined) => Array.from((item?.context ?? '').normalize('NFC').toLocaleLowerCase('de'));
/** Mot sans son article. */
const bare = (text: string) => {
  const lower = text.normalize('NFC').trim().replace(/\s+/g, ' ');
  const space = lower.indexOf(' ');
  return space > 0 && ARTICLES.includes(lower.slice(0, space).toLocaleLowerCase('de')) ? lower.slice(space + 1) : lower;
};
/** Nombre de lettres d'un mot (article et signes retirés). */
const lengthOf = (text: string) => Array.from(bare(text).replace(/[^\p{L}]/gu, '')).length;

function take(tiles: string[], letters: string[]) {
  const used = new Set<number>();
  let missing = false;
  for (const letter of letters) {
    const at = tiles.findIndex((tile, index) => tile === letter && !used.has(index));
    if (at < 0) missing = true; else used.add(at);
  }
  return { used, missing };
}
/**
 * Tuiles prises par le mot écrit (chaque tuile une fois) ; `missing` : une lettre n'est pas, ou plus, dans le tirage.
 * Simple aide à l'écran : ae, oe, ue, ss comptent pour ä, ö, ü, ß quand le tirage les a (le serveur juge seul).
 */
function usedTiles(tiles: string[], value: string) {
  const letters = Array.from(bare(value).toLocaleLowerCase('de').replace(/[^\p{L}]/gu, ''));
  const literal = take(tiles, letters);
  if (!literal.missing) return literal;
  let text = letters.join('');
  for (const [umlaut, pair] of UMLAUTS) if (tiles.includes(umlaut)) text = text.split(pair).join(umlaut);
  const folded = take(tiles, Array.from(text));
  return folded.missing ? literal : folded;
}

const firstOpen = (round: GameRound, from: number) => {
  const closed = new Set(round.closed ?? []);
  let index = from;
  while (index < round.items.length && closed.has(round.items[index].id)) index++;
  return index;
};
const typo = (proposal: LetterProposal | null | undefined) => proposal?.status === 'letters' || proposal?.status === 'short' || proposal?.status === 'empty';
/** Points marqués, toujours des dizaines ; « Aucun point » plutôt que « 0 point » (lu « 0 item » en anglais). */
const pointsText = (points: number) => (points > 0 ? `${points} points` : 'Aucun point');
/** Champ prêt à écrire sur un ordinateur ; sur un téléphone, les tuiles d'abord (le clavier ne s'ouvre pas tout seul). */
const finePointer = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;

// ---------------------------------------------------------------------------------------------------------------------
// Tuiles et champ
// ---------------------------------------------------------------------------------------------------------------------

function LetterRack({ id, letters, value, onChange, onSubmit, busy, disabled = false, exact = false, submitLabel = 'Valider', extra }: {
  id: string; letters: string[]; value: string; onChange: (value: string) => void; onSubmit: () => void; busy: boolean; disabled?: boolean;
  /** Lettres mêlées : toutes les lettres, chacune une fois. */
  exact?: boolean; submitLabel?: string; extra?: ReactNode;
}) {
  const key = letters.join('');
  const [order, setOrder] = useState(() => letters.map((_, index) => index));
  useEffect(() => { setOrder(Array.from(key, (_, index) => index)); }, [key]);
  const field = useRef<HTMLInputElement | null>(null);
  useEffect(() => { if (!disabled && finePointer()) field.current?.focus({ preventScroll: true }); }, [disabled, key]);
  const { used, missing } = usedTiles(letters, value);
  const german = letters.some((letter) => 'äöüß'.includes(letter));

  function mix() {
    setOrder((current) => {
      const next = [...current];
      for (let at = next.length - 1; at > 0; at--) {
        const other = Math.floor(Math.random() * (at + 1));
        [next[at], next[other]] = [next[other], next[at]];
      }
      return next;
    });
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!busy && value.trim()) onSubmit();
  }

  return (
    <div className="gm-rack">
      <div className={`gm-letter-tiles is-${letters.length}`} role="group" aria-label="Lettres du tirage">
        {order.map((index) => {
          const letter = letters[index];
          if (letter === undefined) return null;
          const taken = used.has(index);
          return (
            <button key={index} type="button" className={`gm-letter-tile${taken ? ' is-used' : ''}`} disabled={disabled || taken}
              onMouseDown={keepField} onClick={() => onChange(`${value}${letter}`)} translate="no"
              aria-label={taken ? `Lettre ${tileText(letter)}, déjà prise` : `Ajouter la lettre ${tileText(letter)}`}>
              <span aria-hidden="true">{tileText(letter)}</span>
            </button>
          );
        })}
      </div>
      <div className="gm-rack-row">
        <label className="sr-only" htmlFor={id}>{exact ? 'Le mot retrouvé' : 'Votre mot'}</label>
        <input id={id} ref={field} className={`gm-grid-input gm-rack-input${missing ? ' is-off' : ''}`} value={value} maxLength={40}
          onChange={(event) => onChange(event.target.value)} onKeyDown={keyDown} disabled={disabled}
          lang="de" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send" inputMode="text"
          placeholder={exact ? 'Le mot retrouvé…' : 'Votre mot…'} aria-invalid={missing || undefined} aria-describedby={missing ? `${id}-off` : undefined} />
        <button type="button" className="btn btn-primary gm-rack-send" onMouseDown={keepField} onClick={onSubmit}
          disabled={disabled || busy || !value.trim()}>
          <CornerDownLeft size={16} aria-hidden="true" /> {submitLabel}
        </button>
      </div>
      {missing && (
        <p id={`${id}-off`} className="gm-rack-off">{exact ? 'Seulement les lettres du tirage, chacune une fois.' : 'Une lettre n’est pas, ou plus, dans le tirage.'}</p>
      )}
      <div className="gm-rack-tools">
        <button type="button" className="btn btn-ghost btn-sm" onMouseDown={keepField} onClick={mix} disabled={disabled}>
          <Shuffle size={15} aria-hidden="true" /> Mélanger
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onMouseDown={keepField} onClick={() => onChange(Array.from(value).slice(0, -1).join(''))}
          disabled={disabled || !value}>
          <Delete size={15} aria-hidden="true" /> Effacer
        </button>
        {extra}
      </div>
      {german && <div className="gm-grid-keys gm-rack-keys"><GermanKeys target={() => field.current} /></div>}
    </div>
  );
}

/** Erreur d'un envoi : la manche est finie ou échue (la page fait le point), sinon un simple avertissement. */
function useSendFailure(end: () => void) {
  const toast = useToast();
  return useCallback((error: unknown) => {
    const status = (error as { status?: number }).status;
    toast(errorText(error), 'warning');
    if (status === 409 && /terminée|écoulé|plein/.test(errorText(error))) end();
  }, [end, toast]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Moisson de mots
// ---------------------------------------------------------------------------------------------------------------------

const HARVEST_POINTS = '3 lettres : 10 points · 4 : 20 · 5 : 30 · 6 : 40 · 7 : 60 · 8 : 80 · 9 : 100';

export function LettersBoard({ token, round, startedAt, onDone, onChecked }: {
  token: string; round: GameRound; startedAt: number; onDone: () => void; onChecked?: () => void;
}) {
  const item = round.items[0];
  const letters = useMemo(() => lettersOf(item), [item]);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ word: string; points: number }[]>([]);
  const [last, setLast] = useState<{ tone: 'right' | 'same' | 'wrong' | 'typo'; text: string; note?: string } | null>(null);
  const ended = useRef(false);
  const end = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    onDone();
  }, [onDone]);
  const failed = useSendFailure(end);

  // Fin à l'échéance (deux minutes) : les mots déjà envoyés comptent.
  useEffect(() => {
    if (!startedAt) return undefined;
    const limit = (round.timeLimitSeconds ?? 120) * 1000;
    const timer = window.setTimeout(end, Math.max(0, startedAt + limit - Date.now()));
    return () => window.clearTimeout(timer);
  }, [end, round.timeLimitSeconds, startedAt]);
  useEffect(() => { if (!item) end(); }, [end, item]);

  async function send() {
    const text = value.trim();
    if (!item || !text || busy || ended.current) return;
    setBusy(true);
    try {
      const check: SentenceCheck = await answerWord(token, round.id, item.id, text);
      const proposal = check.word;
      onChecked?.();
      const word = proposal?.word ?? text;
      if (proposal?.status === 'accepted') {
        const points = proposal.points ?? 0;
        setFound((list) => [{ word, points }, ...list]);
        setLast({ tone: 'right', text: `+${points} · ${word}`, note: noteText(proposal.note) });
      } else if (proposal?.status === 'found') {
        setLast({ tone: 'same', text: `Déjà trouvé : ${word}` });
      } else if (proposal?.status === 'unknown') {
        setLast({ tone: 'wrong', text: `« ${text} » n’est pas (encore) dans le lexique LinguaKlar du niveau.`, note: 'Vous pourrez le signaler à la fin de la partie.' });
      } else {
        setLast({ tone: 'typo', text: noteText(proposal?.note) || 'Ce mot ne se forme pas avec ces lettres.' });
      }
      if (!typo(proposal)) setValue((current) => (current.trim() === text ? '' : current));
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  }

  if (!item) return null;
  const goal = item.goal ?? null;
  const points = found.reduce((sum, entry) => sum + entry.points, 0);
  return (
    <div className="gm-stage gm-letters is-harvest">
      <div className="gm-sort-top">
        <p className="gm-sort-count" aria-live="polite">
          {goal !== null ? (found.length > 1 ? `${found.length} mots trouvés sur ${goal}` : `${found.length} mot trouvé sur ${goal}`)
            : found.length > 1 ? `${found.length} mots trouvés` : `${found.length} mot trouvé`}
          <span className="muted">{` · ${pointsText(points)}`}</span>
        </p>
        <p className="gm-letters-scale">{HARVEST_POINTS}</p>
      </div>
      <p className="gm-letters-task">Écrivez tous les mots allemands que vous trouvez avec ces lettres, trois lettres au moins. Chaque lettre sert autant de fois qu’elle est tirée.</p>
      <LetterRack id={`gm-harvest-${item.id}`} letters={letters} value={value} onChange={setValue} onSubmit={() => void send()} busy={busy} />
      <div className={`gm-letters-last${last ? ` is-${last.tone}` : ''}`} role="status" aria-live="polite">
        {last && (
          <>
            <p>
              {last.tone === 'right' ? <Check size={16} aria-hidden="true" /> : last.tone === 'same' ? <Minus size={16} aria-hidden="true" />
                : last.tone === 'wrong' ? <X size={16} aria-hidden="true" /> : <CircleHelp size={16} aria-hidden="true" />}
              <span>{last.text}</span>
            </p>
            {last.note && <small>{last.note}</small>}
          </>
        )}
      </div>
      {found.length > 0 && (
        <ul className="gm-found" aria-label="Mots trouvés">
          {found.map((entry) => (
            <li key={entry.word}><span lang="de" translate="no">{entry.word}</span><small>{`+${entry.points}`}</small></li>
          ))}
        </ul>
      )}
      <div className="gm-grid-foot">
        <p className="gm-hint">L’article est facultatif ; ä, ö, ü et ß peuvent s’écrire ae, oe, ue et ss.</p>
        <button type="button" className="btn btn-outline" onClick={end} onMouseDown={keepField}><Check size={16} aria-hidden="true" /> J’ai fini</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Mot-fleuve
// ---------------------------------------------------------------------------------------------------------------------

export function LongestBoard({ token, round, onDone, onChecked }: {
  token: string; round: GameRound; onDone: () => void; onChecked?: () => void;
}) {
  const seconds = round.rules.questionSeconds ?? 40;
  const [index, setIndex] = useState(() => firstOpen(round, 0));
  const [shownAt, setShownAt] = useState(() => Date.now());
  const [phase, setPhase] = useState<'asking' | 'sending' | 'reveal'>('asking');
  const [value, setValue] = useState('');
  const [hint, setHint] = useState('');
  const [reveal, setReveal] = useState<{ proposal: LetterProposal | null; solution: string | null } | null>(null);
  const [points, setPoints] = useState(0);
  const ended = useRef(false);
  const nextButton = useRef<HTMLButtonElement | null>(null);
  const item = round.items[index];
  const letters = useMemo(() => lettersOf(item), [item]);
  const last = firstOpen(round, index + 1) >= round.items.length;

  useTicker(phase === 'asking', 250);
  const left = Math.max(0, Math.ceil((shownAt + seconds * 1000 - Date.now()) / 1000));
  const end = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    onDone();
  }, [onDone]);
  const failed = useSendFailure(end);
  // Partie reprise dont tous les tirages ont leur réponse : le score se calcule tout de suite.
  useEffect(() => { if (!item && round.items.length) end(); }, [end, item, round.items.length]);

  const send = useCallback(async (word: string | null) => {
    if (!item || phase !== 'asking') return;
    setPhase('sending');
    try {
      const check = await answerWord(token, round.id, item.id, word);
      const proposal = check.word ?? null;
      onChecked?.();
      if (word !== null && typo(proposal)) {
        setHint(noteText(proposal?.note));
        setPhase('asking');
        return;
      }
      setPoints((total) => total + (proposal?.points ?? 0));
      setReveal({ proposal, solution: check.solution });
      setPhase('reveal');
    } catch (error) {
      failed(error);
      setReveal({ proposal: null, solution: null });
      setPhase('reveal');
    }
  }, [failed, item, onChecked, phase, round.id, token]);

  // Temps écoulé : le tirage se clôt sans mot.
  useEffect(() => { if (phase === 'asking' && item && left <= 0) void send(null); }, [item, left, phase, send]);
  useEffect(() => { if (phase === 'reveal') nextButton.current?.focus(); }, [phase]);

  const next = useCallback(() => {
    const following = firstOpen(round, index + 1);
    if (following >= round.items.length) { end(); return; }
    setIndex(following);
    setReveal(null);
    setValue('');
    setHint('');
    setPhase('asking');
    setShownAt(Date.now());
  }, [end, index, round]);

  if (!item) return null;
  const goal = item.goal ?? null;
  const proposal = reveal?.proposal ?? null;
  const outcome = !reveal ? null : proposal?.status === 'accepted' ? 'right' : !proposal || proposal.status === 'pass' ? 'timeout' : 'wrong';
  const best = outcome === 'right' && goal !== null && proposal?.word ? lengthOf(proposal.word) >= goal : false;
  return (
    <div className="gm-stage gm-letters is-longest">
      <div className="gm-sort-top">
        <p className="gm-sort-count">
          {`Tirage ${index + 1} sur ${round.items.length}`}
          <span className="muted">{` · ${pointsText(points)}`}</span>
        </p>
        {phase !== 'reveal' && <Countdown seconds={left} total={seconds} />}
      </div>
      <p className="gm-letters-task">
        {goal !== null ? `Le mot le plus long possible : le plus long en a ${goal}. 10 points par lettre, 30 de plus pour le plus long.`
          : 'Le mot le plus long possible : 10 points par lettre, 30 de plus pour le plus long.'}
      </p>
      {phase !== 'reveal' ? (
        <>
          <LetterRack id={`gm-longest-${item.id}`} letters={letters} value={value} onChange={(text) => { setValue(text); setHint(''); }}
            onSubmit={() => void send(value)} busy={phase === 'sending'} submitLabel="Proposer ce mot" />
          {hint && <p className="gm-rack-off" role="status">{hint}</p>}
        </>
      ) : (
        <div className={`gm-sort-reveal is-${outcome}`} role="status">
          <p className="gm-sort-verdict">
            {outcome === 'right' ? <Check size={18} aria-hidden="true" /> : outcome === 'timeout' ? <Clock size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
            {outcome === 'right' ? `Juste ! +${proposal?.points ?? 0} points` : outcome === 'timeout' ? 'Temps écoulé' : 'Pas dans le lexique LinguaKlar'}
          </p>
          {(proposal?.word ?? proposal?.text) && <p className="gm-sort-solution" lang="de" translate="no">{proposal?.word ?? proposal?.text}</p>}
          {best && <p>Le plus long mot possible : 30 points de bonus.</p>}
          {outcome === 'wrong' && proposal?.reportable && <p className="gm-muted">Vous pourrez signaler ce mot à la fin de la partie.</p>}
          {proposal?.note && outcome === 'right' && <p className="gm-muted">{noteText(proposal.note)}</p>}
          {reveal?.solution && !best && <p className="gm-letters-solution"><span>Le plus long :</span> <strong lang="de" translate="no">{reveal.solution}</strong></p>}
          <button ref={nextButton} type="button" className="btn btn-primary" onClick={next}>
            {last ? 'Voir mon score' : 'Tirage suivant'} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Lettres mêlées
// ---------------------------------------------------------------------------------------------------------------------

const partLabels: Record<string, string> = {
  noun: 'Nom commun', verb: 'Verbe', adjective: 'Adjectif', adverb: 'Adverbe', preposition: 'Préposition', conjunction: 'Conjonction', pronoun: 'Pronom',
  number: 'Nombre', expression: 'Expression', other: 'Mot',
};

export function AnagramsBoard({ token, round, onDone, onChecked }: {
  token: string; round: GameRound; onDone: () => void; onChecked?: () => void;
}) {
  const attempts = round.rules.attempts ?? 2;
  const [index, setIndex] = useState(() => firstOpen(round, 0));
  const [phase, setPhase] = useState<'asking' | 'sending' | 'reveal'>('asking');
  const [value, setValue] = useState('');
  const [left, setLeft] = useState(attempts);
  const [hint, setHint] = useState('');
  const [reveal, setReveal] = useState<{ correct: boolean; points: number; solution: string | null; passed: boolean } | null>(null);
  const [points, setPoints] = useState(0);
  const ended = useRef(false);
  const nextButton = useRef<HTMLButtonElement | null>(null);
  const item = round.items[index];
  const letters = useMemo(() => lettersOf(item), [item]);
  const last = firstOpen(round, index + 1) >= round.items.length;
  const end = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    onDone();
  }, [onDone]);
  const failed = useSendFailure(end);
  useEffect(() => { if (!item && round.items.length) end(); }, [end, item, round.items.length]);
  useEffect(() => { if (phase === 'reveal') nextButton.current?.focus(); }, [phase]);

  async function send(word: string | null) {
    if (!item || phase !== 'asking') return;
    setPhase('sending');
    try {
      const check = await answerWord(token, round.id, item.id, word);
      const proposal = check.word ?? null;
      onChecked?.();
      if (word !== null && typo(proposal)) {
        setHint(noteText(proposal?.note));
        setPhase('asking');
        return;
      }
      if (!check.correct && check.attemptsLeft > 0) {
        setLeft(check.attemptsLeft);
        setHint(check.attemptsLeft > 1 ? `Pas encore : encore ${check.attemptsLeft} essais.` : 'Pas encore : encore un essai.');
        setValue('');
        setPhase('asking');
        return;
      }
      const gained = proposal?.points ?? 0;
      setPoints((total) => total + gained);
      setReveal({ correct: check.correct, points: gained, solution: check.solution, passed: word === null });
      setPhase('reveal');
    } catch (error) {
      failed(error);
      setReveal({ correct: false, points: 0, solution: null, passed: false });
      setPhase('reveal');
    }
  }

  function next() {
    const following = firstOpen(round, index + 1);
    if (following >= round.items.length) { end(); return; }
    setIndex(following);
    setReveal(null);
    setValue('');
    setHint('');
    setLeft(attempts);
    setPhase('asking');
  }

  if (!item) return null;
  const meaning = gloss(item.translation, item.translationEn);
  const part = partLabels[item.kind ?? ''] ?? null;
  return (
    <div className="gm-stage gm-letters is-anagram">
      <div className="gm-sort-top">
        <p className="gm-sort-count">
          {`Mot ${index + 1} sur ${round.items.length}`}
          <span className="muted">{` · ${pointsText(points)}`}</span>
        </p>
        {phase !== 'reveal' && <p className="gm-letters-tries">{left > 1 ? `${left} essais` : '1 essai'}</p>}
      </div>
      <div className="gm-ana-clue">
        <p className="gm-ana-meaning"><Lightbulb size={17} aria-hidden="true" /> <span translate="no">{meaning || '—'}</span></p>
        <p className="gm-ana-facts">
          {part && <span className="gm-ana-part">{part}</span>}
          {item.article && <span className="gm-ana-article" lang="de" translate="no">{item.article}</span>}
          <span>{`Mot de ${letters.length} lettres`}</span>
        </p>
      </div>
      {phase !== 'reveal' ? (
        <>
          <LetterRack id={`gm-ana-${item.id}`} letters={letters} value={value} exact onChange={(text) => { setValue(text); setHint(''); }}
            onSubmit={() => void send(value)} busy={phase === 'sending'} submitLabel="Vérifier"
            extra={(
              <button type="button" className="btn btn-ghost btn-sm" onMouseDown={keepField} onClick={() => void send(null)} disabled={phase === 'sending'}>
                <SkipForward size={15} aria-hidden="true" /> Je passe
              </button>
            )} />
          {hint && <p className="gm-rack-off" role="status">{hint}</p>}
        </>
      ) : (
        <div className={`gm-sort-reveal is-${reveal?.correct ? 'right' : reveal?.passed ? 'timeout' : 'wrong'}`} role="status">
          <p className="gm-sort-verdict">
            {reveal?.correct ? <Check size={18} aria-hidden="true" /> : reveal?.passed ? <SkipForward size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
            {reveal?.correct ? `Juste ! +${reveal.points} points` : reveal?.passed ? 'Mot passé' : 'Mauvaise réponse'}
          </p>
          {reveal?.solution && <p className="gm-sort-solution" lang="de" translate="no">{reveal.solution}</p>}
          {meaning && <p className="gm-muted" translate="no">{meaning}</p>}
          <button ref={nextButton} type="button" className="btn btn-primary" onClick={next}>
            {last ? 'Voir mon score' : 'Mot suivant'} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Corrections de fin de partie
// ---------------------------------------------------------------------------------------------------------------------

/** Petites tuiles d'un tirage, pour les corrections. */
function MiniTiles({ item }: { item: GameItem }) {
  const letters = lettersOf(item);
  return (
    <span className="gm-mini-tiles" role="img" aria-label={`Lettres du tirage : ${letters.map(tileText).join(' ')}`}>
      {letters.map((letter, at) => <span key={at} aria-hidden="true" translate="no">{tileText(letter)}</span>)}
    </span>
  );
}

const statusIcon = (status: LetterProposal['status']) => (status === 'accepted' ? <Check size={15} aria-hidden="true" />
  : status === 'pass' ? <SkipForward size={15} aria-hidden="true" /> : status === 'found' ? <Minus size={15} aria-hidden="true" /> : <X size={15} aria-hidden="true" />);

/** Mots écrits d'un tirage, corrigés : points, remarque et « Ce mot existe ? » pour un mot refusé du lexique. */
function Proposals({ itemId, proposals }: { itemId: string; proposals: LetterProposal[] }) {
  if (!proposals.length) return <p className="gm-muted">Aucun mot proposé.</p>;
  return (
    <ul className="gm-proposals">
      {proposals.map((proposal, at) => (
        <li key={`${proposal.text ?? 'pass'}-${at}`} className={`is-${proposal.status}`}>
          <span className="gm-proposal-word">
            {statusIcon(proposal.status)}
            {proposal.status === 'pass' ? <span>Sans réponse</span> : <span lang="de" translate="no">{proposal.word ?? proposal.text}</span>}
          </span>
          {proposal.status === 'accepted' ? <b>{`+${proposal.points ?? 0}`}</b>
            : proposal.status === 'unknown' ? <small>Pas dans le lexique LinguaKlar</small> : null}
          {proposal.note && proposal.status === 'accepted' && <small className="gm-proposal-note">{noteText(proposal.note)}</small>}
          {proposal.reportable && proposal.text && <WordReportButton itemId={itemId} word={proposal.text} />}
        </li>
      ))}
    </ul>
  );
}

/** Mots possibles d'un tirage : trouvés mis en avant, traduction, forme de base (pluriel, verbe conjugué) et points. */
function Possible({ words, limit = 48 }: { words: GridWord[]; limit?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? words : words.slice(0, limit);
  if (!words.length) return null;
  return (
    <>
      <ul className="gm-slf-answers gm-possible">
        {shown.map((word) => {
          const meaning = gloss(word.translation, word.translationEn);
          return (
            <li key={word.text} className={word.found ? 'is-mine' : undefined}>
              <span lang="de" translate="no">{word.text}{word.points ? <b>{` ${word.points}`}</b> : null}</span>
              {word.base && <small lang="de" translate="no">{`(${word.base})`}</small>}
              {meaning && <small translate="no">{meaning}</small>}
            </li>
          );
        })}
      </ul>
      {words.length > shown.length && (
        <button type="button" className="btn btn-ghost btn-sm gm-possible-more" onClick={() => setAll(true)}>
          {words.length - shown.length > 1 ? `Voir les ${words.length - shown.length} autres mots` : 'Voir l’autre mot'}
        </button>
      )}
    </>
  );
}

export function LetterCorrections({ token, round, result }: { token?: string; round: GameRound | null; result: GameResult }) {
  if (!round) return null;
  const details = new Map(result.details.map((detail) => [detail.itemId, detail]));
  const reportable = result.details.some((detail) => detail.reportable);
  return (
    <WordReports token={token} roundId={result.roundId} enabled={reportable}>
      <section className="gm-grid-fix gm-letters-fix" aria-labelledby="gm-letters-fix-title">
        <h2 id="gm-letters-fix-title" className="gm-grid-fix-title">
          {result.game === 'letters' ? 'Votre moisson' : result.game === 'longest' ? 'Vos tirages' : 'Les mots à retrouver'}
        </h2>
        {reportable && (
          <p className="gm-muted">Un mot refusé existe vraiment ? Signalez-le : l’équipe LinguaKlar le relit, et s’il est accepté, il compte pour tous dès la partie suivante.</p>
        )}
        <ul className="gm-slf-fix gm-letters-fix-list">
          {round.items.map((item, at) => (
            <LetterFix key={item.id} game={result.game} item={item} position={at + 1} detail={details.get(item.id)} />
          ))}
        </ul>
      </section>
    </WordReports>
  );
}

function LetterFix({ game, item, position, detail }: { game: string; item: GameItem; position: number; detail: GameDetail | undefined }) {
  const proposals = detail?.words ?? [];
  const answers = detail?.answers ?? [];
  const state = detail?.correct ? 'right' : proposals.some((proposal) => proposal.status !== 'pass') ? 'wrong' : 'empty';
  if (game === 'anagrams') {
    const meaning = gloss(item.translation, item.translationEn);
    return (
      <li className={`is-${state}`}>
        <div className="gm-slf-fix-head">
          <p className="gm-slf-label">
            <span className="gm-slf-word">
              <span className="gm-slf-theme" lang="de" translate="no">{detail?.expected ?? '—'}</span>
              {detail?.expected && <SayWord id={item.id} word={detail.expected} />}
            </span>
            {meaning && <span className="gm-slf-gloss" translate="no">{meaning}</span>}
          </p>
          <span className="gm-slf-fix-points">{detail?.points ? `+${detail.points}` : '0'}</span>
        </div>
        <MiniTiles item={item} />
        <Proposals itemId={item.id} proposals={proposals} />
      </li>
    );
  }
  const found = answers.filter((word) => word.found).length;
  return (
    <li className={`is-${state}${game === 'letters' ? ' is-wide' : ''}`}>
      <div className="gm-slf-fix-head">
        <p className="gm-slf-label">
          <span className="gm-slf-theme">{game === 'letters' ? 'Le tirage' : `Tirage ${position}`}</span>
          <MiniTiles item={item} />
        </p>
        <span className="gm-slf-fix-points">{detail?.points ? `+${detail.points}` : '0'}</span>
      </div>
      <p className="gm-slf-fix-label">{game === 'letters' ? 'Vos mots' : 'Votre mot'}</p>
      <Proposals itemId={item.id} proposals={proposals} />
      {game === 'longest' && detail?.expected && (
        <p className="gm-letters-solution"><span>Le plus long :</span> <strong lang="de" translate="no">{detail.expected}</strong>
          <SayWord id={item.id} word={detail.expected} /></p>
      )}
      {answers.length > 0 && (
        <>
          <p className="gm-slf-fix-label">{game === 'letters'
            ? (answers.length > 1 ? `Les ${answers.length} mots possibles · ${found} trouvé${found > 1 ? 's' : ''}` : 'Le mot possible')
            : 'Autres mots possibles'}</p>
          <Possible words={answers} limit={game === 'letters' ? 48 : 12} />
        </>
      )}
    </li>
  );
}
