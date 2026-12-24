/**
 * Corrections d'une manche jouée hors de l'écran habituel du jeu (EVO-157 tout le niveau, EVO-161 défi) : les éléments
 * manqués et la bonne réponse, douze au plus (jeux de classement EVO-158 : la forme juste, « Écouter » sur le mot allemand). Jeux de cartes (EVO-147 :
 * Relier les mots, Contre-la-montre, Écrire le mot, Écoute) : CardWords, les mots de la partie, à revoir d'abord (article,
 * pluriel, traduction, son, traduction reliée, réponse donnée, mot écrit et l'écart, traduction choisie, carte retrouvée) ; Paires cachées (EVO-147) : MemoryPairs, la liste des paires de la partie (article,
 * pluriel, traduction, son) ; Der, die, das chrono (EVO-147) : ArticleWords, les noms de la partie, erreurs d'abord
 * (article, pluriel, traduction, son, règle du genre). Jeux de grille (EVO-159) : GridCorrections (réponses
 * possibles de chaque colonne, cases fausses de chaque tableau). Jeux de lettres (EVO-160) : LetterCorrections (mots
 * écrits, mots possibles). `token` : un mot refusé de Stadt, Land, Fluss ou d'un jeu de lettres peut se signaler
 * « ce mot existe ». Phrase en désordre (EVO-147) : SentenceList, les phrases de la partie, à revoir d'abord (phrase juste,
 * indice, son, phrase de l'élève, règle d'ordre des mots, points).
 */
import { isGridGame, isLetterGame, isSortGame, type GameResult, type GameRound } from '../../integration/games';
import { ArticleWords } from './ArticlesGame';
import { GridCorrections } from './GridBoards';
import { LetterCorrections } from './LetterBoards';
import { MemoryPairs } from './MemoryGame';
import { SayWord } from './SayWord';
import { SentenceList } from './SentenceGame';
import { cardWordRows, CardWords } from '../cards/CardWords';

export function RoundCorrections({ token, round, result }: { token?: string; round: GameRound | null; result: GameResult }) {
  if (!round || result.game === 'mystery') return null;
  if (result.game === 'memory') return <MemoryPairs round={round} result={result} />;
  if (result.game === 'articles') return <ArticleWords round={round} result={result} />;
  if (result.game === 'sentence') return <SentenceList round={round} result={result} />;
  if (result.game === 'match' || result.game === 'speed' || result.game === 'typing' || result.game === 'listening') {
    return <CardWords rows={cardWordRows(result.game, round, result)} />;
  }
  if (isGridGame(result.game)) return <GridCorrections token={token} round={round} result={result} />;
  if (isLetterGame(result.game)) return <LetterCorrections token={token} round={round} result={result} />;
  const byId = new Map(round.items.map((item) => [item.id, item]));
  const wrong = result.details.filter((detail) => !detail.correct && detail.expected).slice(0, 12);
  if (!wrong.length) return null;
  const game = result.game;
  return (
    <ul className="gm-details" aria-label="Corrections">
      {wrong.map((detail) => {
        const item = byId.get(detail.itemId);
        const asked = game === 'plurals' && item?.article ? `${item.article} ${item.word ?? ''}` : item?.word;
        const expected = detail.expected;
        const askedLang = isSortGame(game) ? 'de' : undefined;
        const expectedLang = isSortGame(game) ? 'de' : undefined;
        // Jeux de classement : « Inséparable · bezahlen », la case (française) puis la forme (allemande).
        const split = isSortGame(game) && expected ? /^(.+?) · (.+)$/.exec(expected) : null;
        return (
          <li key={detail.itemId}>
            <span className="gm-details-asked">
              {askedLang && asked && <SayWord id={detail.itemId} word={asked} audio={detail.audio ?? null} />}
              <span lang={askedLang} translate={askedLang ? 'no' : undefined}>{asked ?? '—'}</span>
            </span>
            {split ? <span><span>{split[1]}</span> · <span lang="de">{split[2]}</span></span> : <span lang={expectedLang}>{expected}</span>}</li>
        );
      })}
    </ul>
  );
}
