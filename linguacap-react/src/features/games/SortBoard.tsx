/**
 * Plateau des jeux de classement (EVO-158) : Genre avancé, Pluriels, Prépositions et cas, Verbes. Un élément à la fois
 * (mot, préposition, groupe d'une phrase du cours ou verbe), à ranger dans une case en un temps limité (12 s pour le
 * genre, 15 s sinon) ; la case part au serveur, qui corrige tout de suite (une seule réponse ; temps écoulé : sans
 * réponse) et renvoie la forme juste, la règle en phrases simples et l'exemple du cours. Cases en grands boutons, au
 * toucher ou au clavier (1 à n ; Entrée pour l'élément suivant). Partie reprise : elle repart du premier élément pas
 * encore rangé (`closed`). Le même plateau sert en solo, « Tout le niveau », défis, défi du jour et parties en direct.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, Clock, X } from 'lucide-react';
import { useToast } from '../../design/kit';
import { activeLocale } from '../../i18n/locale';
import { translated } from '../../i18n/translator';
import { answerQuiz, type GameItem, type GameRound, type QuizChoice, type SentenceCheck, type SortGameId } from '../../integration/games';
import { errorText } from '../exchanges/common';
import { Countdown } from '../live-quiz/live-ui';
import { useTicker } from './GameShell';
import '../live-quiz/live-quiz.css';
import './games.css';

const firstOpen = (round: GameRound, from: number) => {
  const closed = new Set(round.closed ?? []);
  let index = from;
  while (index < round.items.length && closed.has(round.items[index].id)) index++;
  return index;
};

/** Question posée, d'après le jeu et le type d'élément. */
function promptOf(game: SortGameId, item: GameItem): string {
  if (game === 'genders') return 'Quel article ?';
  if (game === 'plurals') return 'Comment se forme son pluriel ?';
  switch (item.kind) {
    case 'preposition': return 'Quel cas après cette préposition ?';
    case 'rection': return 'Quel cas après la préposition ?';
    case 'object': return 'Quel cas pour son complément ?';
    case 'place': return 'Avec une préposition mixte, quel cas ?';
    case 'group': return 'Dans cette phrase du cours, quel cas ?';
    case 'separable': return 'Séparable ou inséparable ?';
    case 'auxiliary': return 'Parfait avec haben ou avec sein ?';
    case 'strength': return 'Fort, faible ou mixte ?';
    default: return 'Dans quelle case ?';
  }
}

/**
 * Précision sous une case, quand elle aide sans donner la réponse (¨ : inflexion ; -(e)n n'en prend jamais). Des mots
 * seulement, sans terminaison isolée (« -e ») : l'extraction des traductions ne relève pas ces textes.
 */
const binHints: Record<string, string> = {
  e: 'sans inflexion', 'umlaut-e': 'avec inflexion', er: 'sans inflexion', 'umlaut-er': 'avec inflexion', en: 'jamais d’inflexion',
  s: 'mots d’emprunt', none: 'même forme', umlaut: 'inflexion seule',
};

/**
 * Une ligne de la règle, traduite (interface en anglais), ses terminaisons gardées d'un bloc : « -(e)n », « -ung » ne se
 * coupent pas après le trait d'union en fin de ligne (trait d'union insécable). Traduite ici, avant le changement : le
 * texte affiché ne correspond plus aux clés du dictionnaire.
 */
const ruleLine = (line: string) => translated(line).replace(/(^|[\s(/«“])-(?=[\p{L}(])/gu, '$1‑');

/** Phrase du cours, le groupe à ranger mis en évidence (sans tenir compte de la majuscule en début de phrase). */
function marked(sentence: string, group: string): ReactNode {
  let at = sentence.indexOf(group);
  if (at < 0) at = sentence.toLowerCase().indexOf(group.toLowerCase());
  if (at < 0) return sentence;
  return <>{sentence.slice(0, at)}<mark>{sentence.slice(at, at + group.length)}</mark>{sentence.slice(at + group.length)}</>;
}

export function SortBoard({ token, round, onDone, onChecked }: {
  token: string; round: GameRound; onDone: () => void; onChecked?: () => void;
}) {
  const toast = useToast();
  const game = round.game as SortGameId;
  const seconds = round.rules.questionSeconds ?? 15;
  const perWrong = round.rules.perWrong;
  const [index, setIndex] = useState(() => firstOpen(round, 0));
  const [shownAt, setShownAt] = useState(() => Date.now());
  const [phase, setPhase] = useState<'asking' | 'sending' | 'reveal'>('asking');
  const [reveal, setReveal] = useState<{ choice: string | null; check: SentenceCheck } | null>(null);
  const [tally, setTally] = useState({ right: 0, wrong: 0 });
  const ended = useRef(false);
  const nextButton = useRef<HTMLButtonElement | null>(null);
  const item = round.items[index];
  const options: QuizChoice[] = item?.options ?? [];
  const last = firstOpen(round, index + 1) >= round.items.length;

  useTicker(phase === 'asking', 250);
  const left = Math.max(0, Math.ceil((shownAt + seconds * 1000 - Date.now()) / 1000));

  const end = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    onDone();
  }, [onDone]);
  // Partie reprise dont tous les éléments sont déjà rangés : le score se calcule tout de suite.
  useEffect(() => { if (!item && round.items.length) end(); }, [end, item, round.items.length]);

  const send = useCallback(async (choice: string | null) => {
    if (!item || phase !== 'asking') return;
    setPhase('sending');
    try {
      const check = await answerQuiz(token, round.id, item.id, choice);
      setReveal({ choice, check });
      setTally((value) => (check.correct ? { ...value, right: value.right + 1 } : { ...value, wrong: value.wrong + 1 }));
      setPhase('reveal');
      onChecked?.();
    } catch (error) {
      const status = (error as { status?: number }).status;
      toast(errorText(error), 'warning');
      // Manche échue ou terminée : la page fait le point ; élément déjà rangé (autre onglet) : on passe au suivant.
      if (status === 409 && /terminée|écoulé/.test(errorText(error))) { end(); return; }
      setReveal({ choice, check: { correct: false, attemptsLeft: 0, solution: null, correctIds: [], explanation: null } });
      setPhase('reveal');
    }
  }, [end, item, onChecked, phase, round.id, toast, token]);

  // Temps écoulé : l'élément part sans réponse.
  useEffect(() => { if (phase === 'asking' && item && left <= 0) void send(null); }, [item, left, phase, send]);

  const next = useCallback(() => {
    if (phase !== 'reveal') return;
    const following = firstOpen(round, index + 1);
    if (following >= round.items.length) { end(); return; }
    setIndex(following);
    setReveal(null);
    setPhase('asking');
    setShownAt(Date.now());
  }, [end, index, phase, round]);

  useEffect(() => { if (phase === 'reveal') nextButton.current?.focus(); }, [phase]);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || phase !== 'asking') return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const position = Number(event.key) - 1;
      if (Number.isInteger(position) && position >= 0 && position < options.length) { event.preventDefault(); void send(options[position].id); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [options, phase, send]);

  if (!item) return null;
  const correctIds = reveal?.check.correctIds ?? [];
  const expected = options.filter((option) => correctIds.includes(option.id)).map((option) => option.label).join(' ou ');
  const outcome = !reveal ? null : reveal.check.correct ? 'right' : reveal.choice === null ? 'timeout' : 'wrong';
  const translation = activeLocale() === 'en' && item.translationEn?.trim() ? item.translationEn : item.translation;
  const shown = game === 'plurals' && item.article ? `${item.article} ${item.word ?? ''}` : item.word ?? '';
  const lines = (reveal?.check.explanation ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const points = Math.max(0, tally.right * round.rules.perCorrect + tally.wrong * perWrong);
  // +10 par bonne case dans les quatre jeux ; la pénalité (Genre avancé : −5) s'affiche à part, la même dans les deux langues.
  const verdict = outcome === 'right' ? 'Juste ! +10 points' : outcome === 'timeout' ? 'Temps écoulé' : 'Mauvaise réponse';
  const penalty = outcome !== 'right' && perWrong < 0 ? ` · ${String(perWrong).replace('-', '−')} points` : '';
  const promptId = `gm-sort-q-${item.id}`;

  return (
    <div className={`gm-stage gm-sort is-${game}`}>
      <div className="gm-sort-top">
        <p className="gm-sort-count">
          {`Élément ${index + 1} sur ${round.items.length}`}
          <span className="muted">{` · ${points} point${points > 1 ? 's' : ''}`}</span>
        </p>
        {phase !== 'reveal' && <Countdown seconds={left} total={seconds} />}
      </div>
      <div className="gm-sort-card" aria-live="polite">
        <p className="gm-sort-prompt" id={promptId}>{promptOf(game, item)}</p>
        <strong className="gm-sort-word" lang="de" translate="no">{shown}</strong>
        {item.kind === 'group' && item.context && (
          <p className="gm-sort-context" lang="de" translate="no">{marked(item.context, item.word ?? '')}</p>
        )}
        {translation && <span className="gm-sort-translation" translate="no">{translation}</span>}
      </div>
      <div className={`gm-sort-bins is-${options.length}${reveal ? ' is-revealed' : ''}`} role="group" aria-labelledby={promptId}>
        {options.map((option, at) => {
          const good = correctIds.includes(option.id);
          const mine = reveal?.choice === option.id;
          const state = reveal ? (good ? ' is-right' : mine ? ' is-wrong' : ' is-other') : '';
          const article = game === 'genders' ? ` is-article is-${option.id}` : '';
          const hint = game === 'plurals' ? binHints[option.id] : '';
          const german = game === 'genders' || item.kind === 'auxiliary';
          return (
            <button key={option.id} type="button" className={`gm-sort-bin${article}${state}`} disabled={phase !== 'asking'}
              onClick={() => { void send(option.id); }} aria-keyshortcuts={String(at + 1)}
              aria-label={reveal ? `${option.label}${good ? ', bonne case' : ''}${mine ? ', votre réponse' : ''}` : undefined}>
              <span className="gm-sort-bin-label" lang={german ? 'de' : undefined} translate={german ? 'no' : undefined}>{option.label}</span>
              {hint && <small>{hint}</small>}
              {reveal && good && <Check className="gm-sort-mark" size={18} aria-hidden="true" />}
              {reveal && mine && !good && <X className="gm-sort-mark" size={18} aria-hidden="true" />}
              {!reveal && <kbd aria-hidden="true">{at + 1}</kbd>}
            </button>
          );
        })}
      </div>
      {reveal && (
        <div className={`gm-sort-reveal is-${outcome}`} role="status">
          <p className="gm-sort-verdict">
            {outcome === 'right' ? <Check size={18} aria-hidden="true" /> : outcome === 'timeout' ? <Clock size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
            {verdict}{penalty && <span>{penalty}</span>}
          </p>
          {outcome !== 'right' && expected && game !== 'genders' && <p>Bonne case : <strong>{expected}</strong></p>}
          {reveal.check.solution && <p className="gm-sort-solution" lang="de" translate="no">{reveal.check.solution}</p>}
          {lines.length > 0 && (
            <div className="gm-sort-rule">
              {lines.map((line, at) => <p key={at} className={at ? 'muted' : undefined}>{ruleLine(line)}</p>)}
            </div>
          )}
          {reveal.check.example && (
            <p className="gm-sort-example"><span>Dans le cours :</span> <em lang="de" translate="no">{reveal.check.example}</em></p>
          )}
          <button ref={nextButton} type="button" className="btn btn-primary" onClick={next}>
            {last ? 'Voir mon score' : 'Élément suivant'} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
