/**
 * Mots d'une partie de Relier les mots ou de Contre-la-montre, à la fin (EVO-147) : à revoir d'abord, puis les justes du
 * premier coup (repliés au-delà de huit quand il y a des erreurs) ; article en couleur et mot, pluriel du cours,
 * traduction, « Écouter » (son du cours, sinon voix allemande du navigateur), et pour une erreur ce qui s'est passé :
 * traduction reliée d'abord (Relier les mots), réponse donnée et traduction montrée (Contre-la-montre), carte retrouvée
 * ou non à son retour. Même présentation que la liste de Der, die, das chrono (classes `gm-art-words`, articles.css).
 *
 * Deux sources : une manche du serveur (tout le niveau, défi du jour, direct, corrections : `cardWordRows`) ou les cartes
 * du jour d'une partie seule (`cardWordRowsFromCards`, avec les réponses envoyées : la traduction montrée est celle de la
 * langue de l'interface). Prévu pour servir aussi à Écrire le mot et à Écoute.
 */
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Volume2, X } from 'lucide-react';
import { activeLocale } from '../../i18n/locale';
import type { ReviewCard } from '../../integration/cards';
import type { GameAnswer, GameItem, GameResult, GameRound } from '../../integration/games';
import type { GermanArticle, LexiconAudio } from '../../integration/v4';
import { spokenWord, useWordSound, type SpokenItem } from '../games/word-sound';
import { translationKey } from './card-games';
import '../games/articles.css';

/** Au-delà, les mots justes se replient quand la partie a des erreurs. */
const FOLD_AFTER = 8;

type Meaning = { text: string; lang: 'fr' | 'en' };
type WordGame = 'match' | 'speed';

/** Ce qui s'est passé pour un mot manqué : traduction reliée (Relier), réponse donnée à une traduction montrée (Contre-la-montre). */
type Slip = { kind: 'linked'; meaning: Meaning } | { kind: 'said'; said: boolean; meaning: Meaning };

export interface CardWordRow {
  id: string; word: string; article: GermanArticle | null; plural: string | null; meaning: Meaning; correct: boolean;
  audio: LexiconAudio | null; slip: Slip | null; recovered: boolean | null;
}

const english = () => activeLocale() === 'en';
const isArticle = (value: unknown): value is GermanArticle => value === 'der' || value === 'die' || value === 'das';
const sameText = (a: string | null | undefined, b: string | null | undefined) => Boolean(a && b) && translationKey({ translation: a as string }) === translationKey({ translation: b as string });

function meaningOf(item: Pick<GameItem, 'translation' | 'translationEn'>): Meaning {
  if (english() && item.translationEn?.trim()) return { text: item.translationEn.trim(), lang: 'en' };
  return { text: (item.translation ?? '').trim(), lang: 'fr' };
}

/** Lignes d'une manche du serveur : mots de la manche, correction de chaque mot répondu. */
export function cardWordRows(game: WordGame, round: GameRound | null, result: GameResult): CardWordRow[] {
  const items = round?.items ?? [];
  const byId = new Map(items.map((item) => [item.id, item]));
  // La traduction donnée par le serveur est la française : retrouvée parmi les mots de la manche, elle suit la langue de l'interface.
  const meaningOfText = (text: string): Meaning => {
    const item = items.find((entry) => sameText(entry.translation, text));
    return item ? meaningOf(item) : { text, lang: 'fr' };
  };
  return result.details.flatMap((detail) => {
    const item = byId.get(detail.itemId);
    if (!item?.word) return [];
    let slip: Slip | null = null;
    if (!detail.correct && detail.given) {
      slip = game === 'match' ? { kind: 'linked', meaning: meaningOfText(detail.given) }
        : { kind: 'said', said: !sameText(detail.given, item.translation), meaning: meaningOfText(detail.given) };
    }
    return [{
      id: item.id, word: item.word, article: isArticle(item.article) ? item.article : null, plural: detail.plural ?? null, meaning: meaningOf(item),
      correct: detail.correct, audio: detail.audio ?? null, slip, recovered: typeof detail.recovered === 'boolean' ? detail.recovered : null,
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
    let slip: Slip | null = null;
    if (!detail.correct && answer) {
      const other = byId.get(game === 'match' ? String(answer.answer ?? '') : answer.shownCardId ?? '');
      if (other && game === 'match') slip = { kind: 'linked', meaning: meaning(other) };
      if (other && game === 'speed' && typeof answer.answer === 'boolean') slip = { kind: 'said', said: answer.answer, meaning: meaning(other) };
    }
    return [{
      id: card.id, word: card.word, article: card.article, plural: card.plural ?? detail.plural ?? null, meaning: meaning(card), correct: detail.correct,
      audio: card.audio?.url ? card.audio as LexiconAudio : detail.audio ?? null, slip, recovered: typeof detail.recovered === 'boolean' ? detail.recovered : null,
    }];
  });
}

function slipText(slip: Slip): ReactNode {
  if (slip.kind === 'linked') return <>Relié d’abord à <s lang={slip.meaning.lang} translate="no">{slip.meaning.text}</s></>;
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
  const missed = rows.filter((row) => !row.correct);
  const right = rows.filter((row) => row.correct);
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
              const more = Boolean(row.slip) || row.recovered !== null;
              return (
                <li key={row.id} className={[row.correct ? '' : 'is-missed', more ? 'has-more' : ''].filter(Boolean).join(' ') || undefined}>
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
                    {row.correct ? <><Check size={16} strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Juste</span></>
                      : <><X size={16} strokeWidth={2.25} aria-hidden="true" /><span className="sr-only">Faux</span></>}
                  </span>
                  {more && (
                    <span className="gm-art-word-more">
                      <span className="gm-art-answer">
                        {row.slip && <span className="gm-art-given cg-slip">{slipText(row.slip)}</span>}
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
