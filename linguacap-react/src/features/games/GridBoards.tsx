/**
 * Plateaux des jeux de grille (EVO-159), les mêmes en solo, « Tout le niveau », défis, défi du jour et parties en direct.
 *
 * - Stadt, Land, Fluss (CategoriesBoard) : une lettre, une colonne par thème des cours ; un mot par colonne en deux
 *   minutes, Entrée pour passer à la colonne suivante. Rien n'est corrigé pendant la partie : les réponses partent à la fin
 *   (instant de la dernière frappe de chaque colonne) et le serveur seul les juge (StadtLandFluss.judge). Seule aide : un
 *   mot qui ne commence pas par la lettre est signalé tout de suite.
 * - Conjugaison et Déclinaison (TableBoard) : un tableau à la fois, de vrais tableaux sur un écran large, des cartes par
 *   ligne sur un écran étroit (requête de conteneur) ; Entrée pour la case suivante, flèches haut et bas pour changer de
 *   ligne, Entrée sur la dernière case pour vérifier. Le serveur corrige case par case : forme juste, remarque courte et
 *   règle du tableau. Partie reprise : elle repart du premier tableau pas encore corrigé (`closed`).
 * - Fin de partie : GridCorrections (réponses possibles de chaque colonne, cases fausses de chaque tableau) et, en direct,
 *   LiveGridBoard (mots de chaque joueur et barème classique).
 *
 * Champs pour l'allemand : ni majuscule automatique, ni correction, ni vérification d'orthographe ; barre ä ö ü ß qui
 * écrit dans le dernier champ utilisé sans fermer le clavier du téléphone.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowRight, Check, CircleHelp, Minus, X } from 'lucide-react';
import { useToast } from '../../design/kit';
import { activeLocale } from '../../i18n/locale';
import { translated } from '../../i18n/translator';
import {
  answerTable, type CellCheck, type GameAnswer, type GameDetail, type GameItem, type GameResult, type GameRound, type GridCell,
  type GridHeader, type GridLine, type SentenceCheck,
} from '../../integration/games';
import type { LiveGrid, LiveGridMark } from '../../integration/live-race';
import { errorText } from '../exchanges/common';
import { GermanKeys } from '../pilot/german-keys';
import { WordReportButton, WordReports } from './WordReport';
import '../pilot/study-exercise.css';
import './games.css';
import './grid.css';

const english = () => activeLocale() === 'en';
/** Traduction choisie d'après la langue de l'interface (les textes allemands et leurs gloses ne passent pas au traducteur). */
const gloss = (french: string | null | undefined, inEnglish: string | null | undefined) =>
  (english() && inEnglish?.trim() ? inEnglish : french) ?? '';
const hintOf = (part: GridHeader | GridLine | undefined) => (part ? gloss(part.hint, part.hintEn) : '');

/**
 * Une ligne de règle ou de remarque, traduite (interface en anglais), ses terminaisons gardées d'un bloc (« -en » ne se
 * coupe pas après le trait d'union).
 */
const ruleLine = (line: string) => translated(line).replace(/(^|[\s(/«“])-(?=[\p{L}(])/gu, '$1‑');

/**
 * Bouton sous les champs : le champ garde le focus au toucher. Sinon, sur un téléphone, le clavier se ferme et la barre
 * du bas revient sous le doigt avant la fin du toucher, qui n'atteint plus le bouton.
 */
const keepField = (event: { preventDefault: () => void }) => event.preventDefault();

const firstOpen = (round: GameRound, from: number) => {
  const closed = new Set(round.closed ?? []);
  let index = from;
  while (index < round.items.length && closed.has(round.items[index].id)) index++;
  return index;
};

// ---------------------------------------------------------------------------------------------------------------------
// Stadt, Land, Fluss
// ---------------------------------------------------------------------------------------------------------------------

/** Articles tolérés devant le mot (StadtLandFluss.judge) : der, die, das. */
const ARTICLES = ['der', 'die', 'das'];
const letterOf = (word: string) => {
  const first = word.charAt(0).toLocaleUpperCase('de');
  return first === 'Ä' ? 'A' : first === 'Ö' ? 'O' : first === 'Ü' ? 'U' : first;
};
/** Mot écrit qui ne commence pas par la lettre (article mis à part) ; un article en cours de frappe ne compte pas. */
function offLetter(value: string, letter: string): boolean {
  const lower = value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
  if (!lower || !letter) return false;
  if (ARTICLES.some((article) => article.startsWith(lower))) return false;
  const space = lower.indexOf(' ');
  const rest = space > 0 && ARTICLES.includes(lower.slice(0, space)) ? lower.slice(space + 1).trim() : lower;
  return Boolean(rest) && letterOf(rest) !== letter;
}

export function CategoriesBoard({ round, startedAt, onDone, onAnswers, classic = false }: {
  round: GameRound; startedAt: number; onDone: (answers: GameAnswer[]) => void; onAnswers?: (answers: GameAnswer[]) => void;
  /** Partie en direct : le barème classique s'affiche. */
  classic?: boolean;
}) {
  const columns = round.items;
  const letter = (columns[0]?.context ?? '').toLocaleUpperCase('de');
  const [values, setValues] = useState<Record<string, string>>({});
  const current = useRef<Record<string, string>>({});
  const times = useRef<Record<string, number>>({});
  const fields = useRef<(HTMLInputElement | null)[]>([]);
  const lastField = useRef<HTMLInputElement | null>(null);
  const finishButton = useRef<HTMLButtonElement | null>(null);
  const done = useRef(false);

  const answersOf = useCallback((list: Record<string, string>): GameAnswer[] => columns
    .filter((column) => (list[column.id] ?? '').trim())
    .map((column) => ({ itemId: column.id, answer: list[column.id].trim(), atMs: times.current[column.id] ?? 0 })), [columns]);

  const end = useCallback(() => {
    if (done.current) return;
    done.current = true;
    onDone(answersOf(current.current));
  }, [answersOf, onDone]);

  // Fin à l'échéance (deux minutes) : les colonnes remplies partent telles quelles.
  useEffect(() => {
    if (!startedAt) return undefined;
    const limit = (round.timeLimitSeconds ?? 120) * 1000;
    const timer = window.setTimeout(end, Math.max(0, startedAt + limit - Date.now()));
    return () => window.clearTimeout(timer);
  }, [end, round.timeLimitSeconds, startedAt]);
  useEffect(() => { fields.current[0]?.focus({ preventScroll: true }); }, []);

  function change(id: string, value: string) {
    times.current[id] = startedAt ? Math.max(0, Date.now() - startedAt) : 0;
    const next = { ...current.current, [id]: value };
    current.current = next;
    setValues(next);
    onAnswers?.(answersOf(next));
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.key === 'Enter') {
      event.preventDefault();
      const following = fields.current[index + 1];
      if (following) following.focus();
      else finishButton.current?.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const target = fields.current[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (target) { event.preventDefault(); target.focus(); }
    }
  }

  const filled = columns.filter((column) => (values[column.id] ?? '').trim()).length;
  return (
    <div className="gm-stage gm-slf">
      <div className="gm-slf-head">
        <span className="gm-slf-letter" role="img" aria-label={`Lettre ${letter}`}><span aria-hidden="true" translate="no">{letter}</span></span>
        <div className="gm-slf-intro">
          <p className="gm-slf-title">{`Un nom allemand par colonne, commençant par ${letter}.`}</p>
          <p className="gm-muted">L’article est facultatif ; ä, ö, ü et ß peuvent s’écrire ae, oe, ue et ss.</p>
          <p className="gm-muted">{classic
            ? 'À la fin : 20 points si vous êtes seul à trouver un mot dans la colonne, 10 pour un mot que personne d’autre n’a donné, 5 pour un mot partagé.'
            : 'À la fin : 10 points par mot trouvé dans les mots de vos cours, et toutes les réponses possibles.'}</p>
        </div>
      </div>
      <ol className="gm-slf-fields">
        {columns.map((column, index) => {
          const value = values[column.id] ?? '';
          const off = offLetter(value, letter);
          const id = `gm-slf-${column.id}`;
          return (
            <li key={column.id} className={`gm-slf-field${value.trim() ? ' is-filled' : ''}${off ? ' is-off' : ''}`}>
              <label htmlFor={id} className="gm-slf-label">
                <span className="gm-slf-theme" lang="de" translate="no">{column.word}</span>
                <span className="gm-slf-gloss" translate="no">{gloss(column.translation, column.translationEn)}</span>
              </label>
              <input id={id} ref={(node) => { fields.current[index] = node; }} className="gm-grid-input" value={value} maxLength={40}
                onChange={(event) => change(column.id, event.target.value)} onKeyDown={(event) => keyDown(event, index)}
                onFocus={(event) => { lastField.current = event.currentTarget; }}
                lang="de" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                enterKeyHint={index + 1 < columns.length ? 'next' : 'done'} placeholder={`${letter}…`}
                aria-invalid={off || undefined} aria-describedby={off ? `${id}-off` : undefined} />
              {off && <p id={`${id}-off`} className="gm-slf-off">{`Le mot doit commencer par la lettre ${letter}.`}</p>}
            </li>
          );
        })}
      </ol>
      <div className="gm-grid-keys">
        <GermanKeys target={() => lastField.current ?? fields.current[0] ?? null} />
      </div>
      <div className="gm-grid-foot">
        <p className="gm-sort-count" aria-live="polite">{filled > 1
          ? `${filled} colonnes remplies sur ${columns.length}` : `${filled} colonne remplie sur ${columns.length}`}</p>
        <button ref={finishButton} type="button" className="btn btn-primary" onClick={end} onMouseDown={keepField}>
          <Check size={16} aria-hidden="true" /> J’ai fini
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Tableaux : Conjugaison, Déclinaison
// ---------------------------------------------------------------------------------------------------------------------

/** Type de tableau et consigne (Déclinaison : la consigne dépend aussi du modèle et des colonnes). */
const tableKinds: Record<string, string> = {
  present: 'Présent', preterite: 'Prétérit', perfect: 'Parfait', principal: 'Formes principales',
  case: 'Cas', determiner: 'Déterminant', pronoun: 'Pronoms personnels', adjective: 'Adjectif',
};
export const tableKindText = (kind: string | null | undefined) => tableKinds[kind ?? ''] ?? 'Tableau';

function taskOf(item: GameItem): string {
  const columns = item.grid?.columns ?? [];
  switch (item.kind) {
    case 'present': return 'Conjuguez le verbe au présent, à chaque personne.';
    case 'preterite': return 'Conjuguez le verbe au prétérit, à chaque personne.';
    case 'perfect': return 'Pour chaque verbe : l’auxiliaire (hat ou ist) et le participe passé.';
    case 'principal': return 'Pour chaque verbe : le prétérit et le parfait à la 3e personne (er/sie/es), auxiliaire compris.';
    case 'case': return 'Écrivez chaque déterminant à ce cas, devant chaque nom.';
    case 'determiner': return 'Déclinez ce déterminant à chaque cas, devant chaque nom.';
    case 'pronoun': return columns.length > 2 ? 'Écrivez chaque pronom à l’accusatif et au datif.' : 'Écrivez chaque pronom à l’accusatif.';
    case 'adjective':
      return item.context === 'der' ? 'Écrivez la terminaison de l’adjectif après der, die, das, à chaque cas.'
        : item.context === 'ein' ? 'Écrivez la terminaison de l’adjectif après ein et kein (keine au pluriel), à chaque cas.'
        : 'Écrivez la terminaison de l’adjectif sans article, à chaque cas.';
    default: return 'Complétez chaque case du tableau.';
  }
}

/** Case d'une terminaison (« den blau » + « en ») : le texte devant finit par une lettre (GridGames.suffixCell). */
const isSuffix = (cell: GridCell) => Boolean(cell.before && /\p{L}$/u.test(cell.before));
/** Forme entière d'une case : « den blauen » pour une terminaison, la forme seule sinon. */
const wholeForm = (cell: GridCell | undefined, form: string | null | undefined) =>
  !form ? '' : cell && isSuffix(cell) ? `${cell.before}${form.replace(/^-/, '')}` : cell?.before ? `${cell.before} ${form}` : form;

export function TableBoard({ token, round, onDone, onChecked }: {
  token: string; round: GameRound; onDone: () => void; onChecked?: () => void;
}) {
  const [index, setIndex] = useState(() => firstOpen(round, 0));
  const [points, setPoints] = useState(0);
  const ended = useRef(false);
  const item = round.items[index];
  const perCell = round.rules.perCorrect || 10;

  const end = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    onDone();
  }, [onDone]);
  // Partie reprise dont tous les tableaux sont déjà corrigés : le score se calcule tout de suite.
  useEffect(() => { if (!item && round.items.length) end(); }, [end, item, round.items.length]);

  const next = useCallback(() => {
    const following = firstOpen(round, index + 1);
    if (following >= round.items.length) { end(); return; }
    setIndex(following);
  }, [end, index, round]);
  const checked = useCallback((right: number) => {
    setPoints((value) => value + right * perCell);
    onChecked?.();
  }, [onChecked, perCell]);

  if (!item) return null;
  return (
    <TableCard key={item.id} token={token} round={round} item={item} index={index} points={points} perCell={perCell}
      last={firstOpen(round, index + 1) >= round.items.length} onChecked={checked} onNext={next} onEnd={end} />
  );
}

function TableCard({ token, round, item, index, points, perCell, last, onChecked, onNext, onEnd }: {
  token: string; round: GameRound; item: GameItem; index: number; points: number; perCell: number; last: boolean;
  onChecked: (right: number) => void; onNext: () => void; onEnd: () => void;
}) {
  const toast = useToast();
  const columns = useMemo(() => item.grid?.columns ?? [], [item]);
  const rows = useMemo(() => item.grid?.rows ?? [], [item]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<'filling' | 'sending' | 'checked'>('filling');
  const [check, setCheck] = useState<SentenceCheck | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const fields = useRef(new Map<string, HTMLInputElement>());
  const lastField = useRef<HTMLInputElement | null>(null);
  const nextButton = useRef<HTMLButtonElement | null>(null);
  const order = useMemo(() => rows.flatMap((row) => row.cells.filter((cell) => !cell.given).map((cell) => cell.id)), [rows]);
  const position = useMemo(() => {
    const map = new Map<string, { row: number; col: number }>();
    rows.forEach((row, rowAt) => row.cells.forEach((cell, colAt) => map.set(cell.id, { row: rowAt, col: colAt })));
    return map;
  }, [rows]);
  const checks = useMemo(() => new Map((check?.cells ?? []).map((cell) => [cell.id, cell])), [check]);
  const filled = order.filter((id) => (values[id] ?? '').trim()).length;

  // Nouveau tableau : il revient en haut de l'écran s'il commence plus haut, puis la première case prend le focus.
  useEffect(() => {
    const top = stage.current?.getBoundingClientRect().top ?? 0;
    if (index > 0 && top < 0) stage.current?.scrollIntoView({ block: 'start' });
    const first = order[0];
    if (first) fields.current.get(first)?.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (phase === 'checked') nextButton.current?.focus({ preventScroll: true }); }, [phase]);

  async function verify() {
    if (phase !== 'filling') return;
    setPhase('sending');
    const cells: Record<string, string> = {};
    for (const id of order) {
      const text = (values[id] ?? '').trim();
      if (text) cells[id] = text;
    }
    try {
      const result = await answerTable(token, round.id, item.id, cells);
      setCheck(result);
      setPhase('checked');
      onChecked((result.cells ?? []).filter((cell) => cell.correct).length);
    } catch (error) {
      const message = errorText(error);
      const status = (error as { status?: number }).status;
      toast(message, 'warning');
      // Manche échue ou terminée : la page fait le point ; tableau déjà corrigé (autre onglet) : on passe au suivant.
      if (status === 409 && /terminée|écoulé/.test(message)) { onEnd(); return; }
      if (status === 409 && /déjà corrigé/.test(message)) { onNext(); return; }
      setPhase('filling');
    }
  }

  function move(id: string, step: 'next' | 'up' | 'down'): boolean {
    if (step === 'next') {
      const following = order[order.indexOf(id) + 1];
      // Dernière case : la première case encore vide, sinon la vérification.
      const target = following ?? order.find((other) => other !== id && !(values[other] ?? '').trim());
      if (target) fields.current.get(target)?.focus();
      else void verify();
      return true;
    }
    const from = position.get(id);
    if (!from) return false;
    const delta = step === 'down' ? 1 : -1;
    for (let rowAt = from.row + delta; rowAt >= 0 && rowAt < rows.length; rowAt += delta) {
      const cell = rows[rowAt].cells[from.col];
      if (cell && !cell.given) { fields.current.get(cell.id)?.focus(); return true; }
    }
    return false;
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>, id: string) {
    if (event.key === 'Enter') { event.preventDefault(); move(id, 'next'); return; }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && move(id, event.key === 'ArrowDown' ? 'down' : 'up')) event.preventDefault();
  }

  const right = (check?.cells ?? []).filter((cell) => cell.correct).length;
  const total = order.length;
  const perfect = Boolean(check) && right === total && total > 0;
  // Remarques des cases fausses, chacune une fois (« Avec du, la terminaison est -st. »).
  const notes = [...new Set((check?.cells ?? []).filter((cell) => !cell.correct && cell.note).map((cell) => cell.note as string))];
  const rule = (check?.explanation ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const translation = gloss(item.translation, item.translationEn);
  const context = item.context && item.context !== item.word ? item.context : null;
  const titleId = `gm-table-title-${item.id}`;

  function cellView(cell: GridCell, row: GridLine, colAt: number): ReactNode {
    const column = columns[colAt];
    const result = checks.get(cell.id);
    const suffix = isSuffix(cell);
    const state = result ? (result.correct ? ' is-right' : ' is-wrong') : '';
    const inputId = `gm-cell-${item.id}-${cell.id}`;
    const columnHint = hintOf(column);
    return (
      <td key={cell.id} className={`gm-table-cell${cell.given ? ' is-given' : ''}${state}`}>
        <span className="gm-table-cell-label" aria-hidden="true">
          <span lang="de" translate="no">{column?.label}</span>{columnHint && <small translate="no">{columnHint}</small>}
        </span>
        {cell.given ? (
          <span className="gm-table-given" lang="de" translate="no">{wholeForm(cell, cell.answer)}</span>
        ) : (
          <span className={`gm-table-entry${suffix ? ' is-suffix' : ''}`}>
            {cell.before && <span className="gm-table-before" lang="de" translate="no">{cell.before}</span>}
            <input id={inputId} ref={(node) => { if (node) fields.current.set(cell.id, node); else fields.current.delete(cell.id); }}
              className={`gm-grid-input${state}`} value={values[cell.id] ?? ''} maxLength={40} readOnly={phase !== 'filling'}
              onChange={(event) => setValues((list) => ({ ...list, [cell.id]: event.target.value }))}
              onKeyDown={(event) => keyDown(event, cell.id)} onFocus={(event) => { lastField.current = event.currentTarget; }}
              lang="de" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
              enterKeyHint={order[order.length - 1] === cell.id ? 'done' : 'next'}
              aria-label={`${row.label} · ${column?.label ?? ''}${cell.before ? ` · ${cell.before}` : ''}`}
              aria-invalid={result ? !result.correct : undefined} aria-describedby={result && !result.correct ? `${inputId}-fix` : undefined} />
            {result && (result.correct
              ? <Check className="gm-table-mark" size={16} aria-label="juste" />
              : <X className="gm-table-mark" size={16} aria-label="faux" />)}
          </span>
        )}
        {result && !result.correct && (
          <span className="gm-table-expected" id={`${inputId}-fix`}>
            <span className="sr-only">Forme juste : </span>
            <span lang="de" translate="no">{suffix ? <>{cell.before}<b>{(result.expected ?? '').replace(/^-/, '')}</b></> : result.expected}</span>
          </span>
        )}
      </td>
    );
  }

  return (
    <div ref={stage} className={`gm-stage gm-table is-${item.kind ?? 'table'}`}>
      <div className="gm-sort-top">
        <p className="gm-sort-count">
          {`Tableau ${index + 1} sur ${round.items.length}`}
          <span className="muted">{` · ${points} point${points > 1 ? 's' : ''}`}</span>
        </p>
        <p className="gm-table-progress">{filled > 1 ? `${filled} cases remplies sur ${total}` : `${filled} case remplie sur ${total}`}</p>
      </div>
      <header className="gm-table-head">
        <p className="gm-table-kind">{tableKindText(item.kind)}</p>
        <h2 id={titleId} className="gm-table-title">
          <span lang="de" translate="no">{item.word}</span>
          {context && <span className="gm-table-context" lang="de" translate="no">{context}</span>}
        </h2>
        {translation && <p className="gm-table-translation" translate="no">{translation}</p>}
        <p className="gm-table-task">{taskOf(item)}</p>
      </header>
      <div className="gm-table-frame">
        <table className={`gm-table-grid is-cols-${columns.length}`} aria-labelledby={titleId}>
          <thead>
            <tr>
              <td className="gm-table-corner" />
              {columns.map((column, at) => (
                <th key={at} scope="col"><span lang="de" translate="no">{column.label}</span>{hintOf(column) && <small translate="no">{hintOf(column)}</small>}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowAt) => (
              <tr key={rowAt}>
                <th scope="row"><span lang="de" translate="no">{row.label}</span>{hintOf(row) && <small translate="no">{hintOf(row)}</small>}</th>
                {row.cells.map((cell, colAt) => cellView(cell, row, colAt))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {phase !== 'checked' && (
        <>
          <div className="gm-grid-keys"><GermanKeys target={() => lastField.current ?? fields.current.get(order[0]) ?? null} /></div>
          <div className="gm-grid-foot">
            <p className="gm-muted">Une case vide compte comme fausse.</p>
            <button type="button" className="btn btn-primary" onClick={() => void verify()} onMouseDown={keepField}
              disabled={phase !== 'filling' || filled === 0}>
              <Check size={16} aria-hidden="true" /> {phase === 'sending' ? 'Vérification…' : 'Vérifier'}
            </button>
          </div>
        </>
      )}
      {check && (
        <div className={`gm-table-reveal${perfect ? ' is-right' : ' is-wrong'}`} role="status">
          <p className="gm-sort-verdict">
            {perfect ? <Check size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
            {perfect ? 'Tableau sans faute !' : right > 1 ? `${right} cases justes sur ${total}` : `${right} case juste sur ${total}`}
            {right > 0 && <span className="gm-table-gain">{`+${right * perCell} points`}</span>}
          </p>
          {notes.length > 0 && (
            <ul className="gm-table-notes" aria-label="Remarques">{notes.map((note) => <li key={note}>{ruleLine(note)}</li>)}</ul>
          )}
          {rule.length > 0 && (
            <div className="gm-table-rule">
              <p className="gm-table-rule-title">La règle</p>
              {rule.map((line, at) => <p key={at}>{ruleLine(line)}</p>)}
            </div>
          )}
          <button ref={nextButton} type="button" className="btn btn-primary" onClick={onNext}>
            {last ? 'Voir mon score' : 'Tableau suivant'} <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Corrections de fin de partie
// ---------------------------------------------------------------------------------------------------------------------

/** Mot comparable (ä → ae, ß → ss, sans article ni majuscules) : repère le mot du joueur parmi les réponses possibles. */
const folded = (text: string) => {
  const lower = text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
  const space = lower.indexOf(' ');
  const word = space > 0 && ARTICLES.includes(lower.slice(0, space)) ? lower.slice(space + 1) : lower;
  return word.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
};

/** `token` : correction d'une partie de l'élève, où un mot refusé de Stadt, Land, Fluss peut se signaler (EVO-160). */
export function GridCorrections({ token, round, result }: { token?: string; round: GameRound | null; result: GameResult }) {
  if (!round) return null;
  const details = new Map(result.details.map((detail) => [detail.itemId, detail]));
  if (result.game === 'categories') {
    return (
      <WordReports token={token} roundId={result.roundId} enabled={result.details.some((detail) => detail.reportable)}>
        <CategoryCorrections round={round} details={details} />
      </WordReports>
    );
  }
  return <TableCorrections round={round} details={details} />;
}

function CategoryCorrections({ round, details }: { round: GameRound; details: Map<string, GameDetail> }) {
  const letter = (round.items[0]?.context ?? '').toLocaleUpperCase('de');
  return (
    <section className="gm-grid-fix" aria-labelledby="gm-slf-fix-title">
      <h2 id="gm-slf-fix-title" className="gm-grid-fix-title">
        <span className="gm-slf-letter is-small" aria-hidden="true" translate="no">{letter}</span>
        {`Les réponses avec la lettre ${letter}`}
      </h2>
      <ul className="gm-slf-fix">
        {round.items.map((column) => {
          const detail = details.get(column.id);
          const given = detail?.given ?? null;
          const state = detail?.correct ? 'right' : !given ? 'empty' : detail?.expected ? 'near' : 'wrong';
          const answers = detail?.answers ?? [];
          const mine = detail?.correct && given ? folded(given) : null;
          return (
            <li key={column.id} className={`is-${state}`}>
              <div className="gm-slf-fix-head">
                <p className="gm-slf-label">
                  <span className="gm-slf-theme" lang="de" translate="no">{column.word}</span>
                  <span className="gm-slf-gloss" translate="no">{gloss(column.translation, column.translationEn)}</span>
                </p>
                <span className="gm-slf-fix-points">{detail?.points ? `+${detail.points}` : '0'}</span>
              </div>
              <p className="gm-slf-fix-given">
                {state === 'right' ? <Check size={16} aria-hidden="true" /> : state === 'near' ? <CircleHelp size={16} aria-hidden="true" />
                  : state === 'empty' ? <Minus size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />}
                {given ? <span lang="de" translate="no">{given}</span> : <span>Pas de mot</span>}
              </p>
              {detail?.note && <p className="gm-slf-fix-note">{ruleLine(detail.note)}</p>}
              {detail?.reportable && given && <WordReportButton itemId={column.id} word={given} />}
              {answers.length > 0 ? (
                <>
                  <p className="gm-slf-fix-label">{answers.length > 1 ? 'Réponses possibles' : 'Réponse possible'}</p>
                  <ul className="gm-slf-answers">
                    {answers.map((word) => {
                      const meaning = gloss(word.translation, word.translationEn);
                      return (
                        <li key={word.text} className={mine && folded(word.text) === mine ? 'is-mine' : undefined}>
                          <span lang="de" translate="no">{word.text}</span>{meaning && <small translate="no">{meaning}</small>}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : <p className="gm-muted">Aucun mot du lexique LinguaKlar dans cette colonne pour cette lettre.</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TableCorrections({ round, details }: { round: GameRound; details: Map<string, GameDetail> }) {
  return (
    <section className="gm-grid-fix" aria-labelledby="gm-table-fix-title">
      <h2 id="gm-table-fix-title" className="gm-grid-fix-title">Vos tableaux</h2>
      <ul className="gm-table-fix">
        {round.items.map((table) => {
          const cells: CellCheck[] = details.get(table.id)?.cells ?? [];
          const wrong = cells.filter((cell) => !cell.correct);
          const right = cells.length - wrong.length;
          const columns = table.grid?.columns ?? [];
          const rows = table.grid?.rows ?? [];
          const locate = (id: string) => {
            for (const row of rows) {
              const at = row.cells.findIndex((cell) => cell.id === id);
              if (at >= 0) return { row, cell: row.cells[at], column: columns[at] };
            }
            return null;
          };
          return (
            <li key={table.id} className={wrong.length ? 'is-wrong' : 'is-right'}>
              <div className="gm-table-fix-head">
                <p><span lang="de" translate="no">{table.word}</span> <small>{tableKindText(table.kind)}</small></p>
                <span className="gm-slf-fix-points">{right > 1 ? `${right} cases justes sur ${cells.length}` : `${right} case juste sur ${cells.length}`}</span>
              </div>
              {wrong.length === 0 ? <p className="gm-muted"><Check size={14} aria-hidden="true" /> Sans faute.</p> : (
                <ul className="gm-table-fix-cells">
                  {wrong.slice(0, 16).map((check) => {
                    const where = locate(check.id);
                    return (
                      <li key={check.id}>
                        <span className="gm-table-fix-where" lang="de" translate="no">{where ? `${where.row.label} · ${where.column?.label ?? ''}` : check.id}</span>
                        <span className="gm-table-fix-forms">
                          {check.given ? <s lang="de" translate="no">{wholeForm(where?.cell, check.given)}</s> : <span className="muted">vide</span>}
                          <ArrowRight size={14} aria-label="forme juste" />
                          <strong lang="de" translate="no">{wholeForm(where?.cell, check.expected)}</strong>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Stadt, Land, Fluss en direct : la grille de fin
// ---------------------------------------------------------------------------------------------------------------------

function markText(mark: LiveGridMark | undefined): string {
  if (!mark || !mark.word) return '0';
  switch (mark.reason) {
    case 'alone': return `+${mark.points} · seul dans la colonne`;
    case 'unique': return `+${mark.points} · mot unique`;
    case 'shared': return `+${mark.points} · mot partagé`;
    default: return `+${mark.points}`;
  }
}

export function LiveGridBoard({ grid }: { grid: LiveGrid }) {
  const letter = (grid.letter ?? '').toLocaleUpperCase('de');
  return (
    <section className="gm-stage gm-slf-live" aria-labelledby="gm-slf-live-title">
      <div className="gm-slf-live-head">
        <span className="gm-slf-letter is-small" aria-hidden="true" translate="no">{letter}</span>
        <div>
          <h2 id="gm-slf-live-title">Les mots de la partie</h2>
          <p className="gm-muted">{grid.classic
            ? 'Barème classique : 20 points si vous êtes seul à trouver un mot dans la colonne, 10 pour un mot que personne d’autre n’a donné, 5 pour un mot partagé.'
            : 'Un seul joueur a terminé : 10 points par mot trouvé.'}</p>
        </div>
      </div>
      <ul className="gm-slf-live-columns">
        {grid.columns.map((column) => (
          <li key={column.id}>
            <p className="gm-slf-label">
              <span className="gm-slf-theme" lang="de" translate="no">{column.label}</span>
              <span className="gm-slf-gloss" translate="no">{gloss(column.translation, column.translationEn)}</span>
            </p>
            <ul className="gm-slf-live-words">
              {grid.runners.map((runner) => {
                const mark = runner.cells.find((cell) => cell.itemId === column.id);
                return (
                  <li key={runner.id} className={`is-${mark?.word ? mark.reason : 'none'}${runner.me ? ' is-me' : ''}`}>
                    <span className="gm-slf-live-name">{runner.me ? `${runner.name} (vous)` : runner.name}</span>
                    <span className="gm-slf-live-word" lang="de" translate="no">{mark?.word ?? '—'}</span>
                    <span className="gm-slf-live-points">{markText(mark)}</span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
      <p className="gm-muted">Votre score seul (10 points par mot trouvé) compte pour vos records et les classements.</p>
    </section>
  );
}
