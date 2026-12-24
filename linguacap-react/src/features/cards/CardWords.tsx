/**
 * Mots d'une partie d'un jeu de cartes, à la fin (EVO-147 : Relier les mots, Contre-la-montre, Écrire le mot, Écoute) : à
 * revoir d'abord, puis les justes du premier coup (repliés au-delà de huit quand il y a des erreurs) ; article en couleur
 * et mot, pluriel du cours, traduction, « Écouter » (son du cours, sinon voix allemande du navigateur), et pour une
 * erreur ce qui s'est passé : traduction reliée d'abord (Relier les mots), réponse donnée et traduction montrée
 * (Contre-la-montre), mot écrit et l'écart expliqué (Écrire le mot : un presque juste ou un mot trouvé avec l'indice est
 * aussi à revoir), traduction choisie (Écoute), carte retrouvée ou non à son retour. Même présentation que la liste de
 * Der, die, das chrono et Paires cachées (classes `gm-art-words`, word-list.css).
 *
 * Deux sources : une manche du serveur (tout le niveau, défi du jour, direct, corrections : `cardWordRows`) ou les cartes
 * du jour d'une partie seule (`cardWordRowsFromCards`, avec les réponses envoyées : la traduction montrée est celle de la
 * langue de l'interface).
 */
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Check, ChevronDown, EqualApproximately, Lightbulb, Volume2, X } from 'lucide-react';
import { activeLocale } from '../../i18n/locale';
import type { ReviewCard } from '../../integration/cards';
import type { GameAnswer, GameItem, GameResult, GameRound } from '../../integration/games';
import type { GermanArticle, LexiconAudio } from '../../integration/v4';
import { spokenWord, useWordSound, type SpokenItem } from '../games/word-sound';
import { checkTyped, translationKey } from './card-games';
import '../games/word-list.css';

/** Au-delà, les mots justes se replient quand la partie a des erreurs. */
const FOLD_AFTER = 8;

type Meaning = { text: string; lang: 'fr' | 'en' };
type WordGame = 'match' | 'speed' | 'typing' | 'listening';

/**
 * Ce qui s'est passé pour un mot à revoir : traduction reliée (Relier), réponse donnée à une traduction montrée
 * (Contre-la-montre), mot écrit et l'écart expliqué ou mot passé (Écrire le mot), traduction choisie (Écoute).
 */
type Slip = { kind: 'linked'; meaning: Meaning } | { kind: 'said'; said: boolean; meaning: Meaning }
  | { kind: 'typed'; text: string; close: boolean; note: string | null } | { kind: 'skipped' } | { kind: 'chose'; meaning: Meaning };

export interface CardWordRow {
  id: string; word: string; article: GermanArticle | null; plural: string | null; meaning: Meaning; correct: boolean;
  audio: LexiconAudio | null; slip: Slip | null; recovered: boolean | null;
  /** EVO-147, Écrire le mot : presque juste (à revoir), indice pris (à revoir). */
  close?: boolean; hint?: boolean;
}

const english = () => activeLocale() === 'en';
const isArticle = (value: unknown): value is GermanArticle => value === 'der' || value === 'die' || value === 'das';
const sameText = (a: string | null | undefined, b: string | null | undefined) => Boolean(a && b) && translationKey({ translation: a as string }) === translationKey({ translation: b as string });

function meaningOf(item: Pick<GameItem, 'translation' | 'translationEn'>): Meaning {
  if (english() && item.translationEn?.trim()) return { text: item.translationEn.trim(), lang: 'en' };
  return { text: (item.translation ?? '').trim(), lang: 'fr' };
}

/** Mot écrit à Écrire le mot : presque juste ou faux (et l'écart expliqué), ou passé ; rien pour une réponse exacte. */
function typedSlip(card: { word: string; article: GermanArticle | null; partOfSpeech?: string | null; facet?: string | null }, text: string | null | undefined,
  correct: boolean): { slip: Slip | null; close: boolean } {
  const typed = (text ?? '').trim();
  if (!typed) return { slip: { kind: 'skipped' }, close: false };
  const result = checkTyped({ word: card.word, article: card.article, partOfSpeech: (card.partOfSpeech ?? null) as never, facet: (card.facet ?? 'meaning') as never }, typed);
  if (result.verdict === 'exact' && correct) return { slip: null, close: false };
  const close = correct && result.verdict !== 'wrong';
  return { slip: { kind: 'typed', text: typed, close, note: result.note }, close };
}

/** Lignes d'une manche du serveur : mots de la manche, correction de chaque mot répondu. */
export function cardWordRows(game: WordGame, round: GameRound | null, result: GameResult): CardWordRow[] {
  const items = round?.items ?? [];
  const byId = new Map(items.map((item) => [item.id, item]));
  // La traduction donnée par le serveur (ou choisie à l'Écoute, dans la langue de l'interface) : retrouvée parmi les mots
  // de la manche, elle suit la langue de l'interface.
  const meaningOfText = (text: string): Meaning => {
    const item = items.find((entry) => sameText(entry.translation, text) || sameText(entry.translationEn, text));
    return item ? meaningOf(item) : { text, lang: english() ? 'en' : 'fr' };
  };
  return result.details.flatMap((detail) => {
    const item = byId.get(detail.itemId);
    if (!item?.word) return [];
    // Écrire le mot et Écoute : une carte pas jouée (sans points, la partie s'est arrêtée avant) n'est pas listée.
    if ((game === 'typing' || game === 'listening') && (detail.points === null || detail.points === undefined)) return [];
    let slip: Slip | null = null;
    let close = false;
    if (game === 'typing') {
      // Juste sans réponse donnée : exact ; juste avec : presque ; faux sans réponse : passé (ou pas répondu).
      if (detail.given || !detail.correct) {
        ({ slip, close } = typedSlip({ word: item.word, article: isArticle(item.article) ? item.article : null, partOfSpeech: item.kind }, detail.given, detail.correct));
      }
    } else if (!detail.correct && detail.given) {
      slip = game === 'match' ? { kind: 'linked', meaning: meaningOfText(detail.given) }
        : game === 'listening' ? { kind: 'chose', meaning: meaningOfText(detail.given) }
        : { kind: 'said', said: !sameText(detail.given, item.translation), meaning: meaningOfText(detail.given) };
    }
    return [{
      id: item.id, word: item.word, article: isArticle(item.article) ? item.article : null, plural: detail.plural ?? null, meaning: meaningOf(item),
      correct: detail.correct, audio: detail.audio ?? item.audio ?? null, slip, recovered: typeof detail.recovered === 'boolean' ? detail.recovered : null,
      ...(game === 'typing' ? { close, hint: Boolean(detail.hint) } : {}),
    }];
  });
}

/** Lignes d'une partie seule avec les cartes du jour : cartes de la partie, réponses envoyées (première de chaque carte). */
export function cardWordRowsFromCards(game: WordGame, cards: readonly ReviewCard[], result: GameResult, answers: readonly GameAnswer[]): CardWordRow[] {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const first = new Map<string, GameAnswer>();
  for (const answer of answers) if (!first.has(answer.itemId)) first.set(answer.itemId, answer);
  const meaning = (card: ReviewCard): Meaning => ({ text: card.translation, lang: english() && card.translationEn?.trim() ? 'en' : 'fr' });
  return result.details.flatMap((detail) => {
    const card = byId.get(detail.itemId);
    if (!card) return [];
    const answer = first.get(card.id);
    if ((game === 'typing' || game === 'listening') && !answer) return [];
    let slip: Slip | null = null;
    let close = false;
    if (game === 'typing') {
      if (answer || !detail.correct) ({ slip, close } = typedSlip(card, typeof answer?.answer === 'string' ? answer.answer : null, detail.correct));
    } else if (!detail.correct && answer) {
      if (game === 'listening' && typeof answer.answer === 'string' && answer.answer) {
        slip = { kind: 'chose', meaning: { text: answer.answer, lang: english() && card.translationEn?.trim() ? 'en' : 'fr' } };
      }
      const other = byId.get(game === 'match' ? String(answer.answer ?? '') : answer.shownCardId ?? '');
      if (other && game === 'match') slip = { kind: 'linked', meaning: meaning(other) };
      if (other && game === 'speed' && typeof answer.answer === 'boolean') slip = { kind: 'said', said: answer.answer, meaning: meaning(other) };
    }
    return [{
      id: card.id, word: card.word, article: card.article, plural: card.plural ?? detail.plural ?? null, meaning: meaning(card), correct: detail.correct,
      audio: card.audio?.url ? card.audio as LexiconAudio : detail.audio ?? null, slip, recovered: typeof detail.recovered === 'boolean' ? detail.recovered : null,
      ...(game === 'typing' ? { close, hint: Boolean(answer?.hint) } : {}),
    }];
  });
}

function slipText(slip: Slip): ReactNode {
  if (slip.kind === 'linked') return <>Relié d’abord à <s lang={slip.meaning.lang} translate="no">{slip.meaning.text}</s></>;
  if (slip.kind === 'chose') return <>Vous avez choisi <s lang={slip.meaning.lang} translate="no">{slip.meaning.text}</s></>;
  if (slip.kind === 'skipped') return <>Sans réponse</>;
  if (slip.kind === 'typed') {
    return (
      <>
        Vous avez écrit {slip.close ? <span lang="de" translate="no" className="cg-slip-typed">{slip.text}</span> : <s lang="de" translate="no">{slip.text}</s>}
        {slip.note && <span className="cg-slip-note">{slip.note}</span>}
      </>
    );
  }
  return slip.said
    ? <>Vous avez dit Vrai à <s lang={slip.meaning.lang} translate="no">{slip.meaning.text}</s></>
    : <>Vous avez dit Faux à la bonne traduction</>;
}

export function CardWords({ rows, title = 'Les mots de la partie' }: { rows: readonly CardWordRow[]; title?: string }) {
  const titleId = useId();
  const rightId = useId();
  const [showRight, setShowRight] = useState(false);
  const spokenItems = useMemo<SpokenItem[]>(() => rows.map((row) => ({ id: row.id, word: row.word, article: row.article, audio: row.audio })), [rows]);
  const voice = useWordSound(spokenItems, 'card-words');
  if (!rows.length) return null;
  // EVO-147 : un presque juste ou un mot trouvé avec l'indice (Écrire le mot) est aussi à revoir.
  const review = (row: CardWordRow) => !row.correct || Boolean(row.close) || Boolean(row.hint);
  const missed = rows.filter(review);
  const right = rows.filter((row) => !review(row));
  const fold = missed.length > 0 && right.length > FOLD_AFTER;
  const groups = [
    { missed: true, title: 'À revoir', rows: missed },
    { missed: false, title: right.length > 1 ? 'Justes du premier coup' : 'Juste du premier coup', rows: right },
  ].filter((group) => group.rows.length);
  return (
    <section className={`gm-art-words cg-words${voice.available ? ' has-sound' : ''}`} aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      {groups.map((group) => (
        <div key={String(group.missed)} className={`gm-art-group ${group.missed ? 'is-missed' : 'is-right'}`}>
          <div className="gm-art-group-head">
            <h4><span>{group.title}</span><span className="gm-art-group-count">{group.rows.length}</span></h4>
            {!group.missed && fold && (
              <button type="button" className="btn btn-ghost btn-sm gm-art-fold" aria-expanded={showRight} aria-controls={rightId}
                aria-label={showRight ? 'Masquer les mots justes' : `Afficher les ${right.length} mots justes`} onClick={() => setShowRight((shown) => !shown)}>
                {showRight ? <>Masquer</> : <>Afficher</>}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <ul aria-label={group.title} id={group.missed ? undefined : rightId} hidden={!group.missed && fold && !showRight}>
            {group.rows.map((row) => {
              const sound = spokenItems.find((entry) => entry.id === row.id) as SpokenItem;
              const more = Boolean(row.slip) || row.recovered !== null || Boolean(row.hint);
              return (
                <li key={row.id} className={[review(row) ? 'is-missed' : '', row.correct && review(row) ? 'is-close' : '', more ? 'has-more' : ''].filter(Boolean).join(' ') || undefined}>
                  {/* Colonne du son gardée pour l'alignement ; bouton seulement si ce mot-là peut se dire (son du cours ou voix). */}
                  {voice.available && (voice.canSay(sound) ? (
                    <button type="button" className="icon-button gm-art-listen" onClick={() => voice.say(sound)} aria-label={`Écouter : ${spokenWord(sound)}`}
                      aria-pressed={voice.playing === `card-words:${row.id}` || undefined}>
                      <Volume2 size={17} aria-hidden="true" />
                    </button>
                  ) : <span className="gm-art-listen" aria-hidden="true" />)}
                  <span className="gm-art-word-de" lang="de" translate="no">
                    {row.article && <span className={`gm-art-article is-${row.article}`}>{row.article}</span>}
                    <strong>{row.word}</strong>
                    {row.plural && <small><span className="sr-only">pluriel : </span><span aria-hidden="true">pl. </span>die {row.plural}</small>}
                  </span>
                  <span className="gm-art-word-meaning" lang={row.meaning.lang} translate="no">{row.meaning.text}</span>
                  <span className="gm-art-word-state">
                    {row.correct && row.close ? <><EqualApproximately size={16} strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Presque juste</span></>
                      : row.correct ? <><Check size={16} strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Juste</span></>
                      : <><X size={16} strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Mauvaise réponse</span></>}
                  </span>
                  {more && (
                    <span className="gm-art-word-more">
                      <span className="gm-art-answer">
                        {row.slip && <span className="gm-art-given cg-slip">{slipText(row.slip)}</span>}
                        {row.hint && <span className="gm-art-back cg-slip-hint"><Lightbulb size={14} aria-hidden="true" /> {row.correct ? 'Trouvé avec l’indice' : 'Indice pris'}</span>}
                        {row.recovered === true && <span className="gm-art-back is-right"><Check size={14} strokeWidth={2.5} aria-hidden="true" /> Retrouvé ensuite : +5</span>}
                        {row.recovered === false && <span className="gm-art-back">Manqué de nouveau ensuite</span>}
                      </span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
