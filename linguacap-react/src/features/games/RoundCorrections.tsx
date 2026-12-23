/**
 * Corrections d'une manche jouée hors de l'écran habituel du jeu (EVO-157 tout le niveau, EVO-161 défi) : les éléments
 * manqués et la bonne réponse, douze au plus (jeux de classement EVO-158 : la forme juste). Paires cachées et
 * Contre-la-montre n'en ont pas (rien à corriger mot à mot). Jeux de grille (EVO-159) : GridCorrections (réponses
 * possibles de chaque colonne, cases fausses de chaque tableau).
 */
import { isGridGame, isSortGame, type GameResult, type GameRound } from '../../integration/games';
import { GridCorrections } from './GridBoards';

export function RoundCorrections({ round, result }: { round: GameRound | null; result: GameResult }) {
  if (!round || result.game === 'memory' || result.game === 'speed' || result.game === 'mystery') return null;
  if (isGridGame(result.game)) return <GridCorrections round={round} result={result} />;
  const byId = new Map(round.items.map((item) => [item.id, item]));
  const wrong = result.details.filter((detail) => !detail.correct && detail.expected).slice(0, 12);
  if (!wrong.length) return null;
  const game = result.game;
  return (
    <ul className="gm-details" aria-label="Corrections">
      {wrong.map((detail) => {
        const item = byId.get(detail.itemId);
        const asked = game === 'typing' ? item?.translation : game === 'sentence' ? item?.word || item?.translation || 'Phrase'
          : game === 'plurals' && item?.article ? `${item.article} ${item.word ?? ''}` : item?.word;
        const expected = game === 'articles' ? `${detail.expected} ${item?.word ?? ''}` : detail.expected;
        const askedLang = game === 'articles' || game === 'match' || game === 'listening' || isSortGame(game) ? 'de' : undefined;
        const expectedLang = game === 'articles' || game === 'typing' || game === 'sentence' || isSortGame(game) ? 'de' : undefined;
        // Jeux de classement : « Inséparable · bezahlen », la case (française) puis la forme (allemande).
        const split = isSortGame(game) && expected ? /^(.+?) · (.+)$/.exec(expected) : null;
        return (
          <li key={detail.itemId}><span lang={askedLang}>{asked ?? '—'}</span>
            {split ? <span><span>{split[1]}</span> · <span lang="de">{split[2]}</span></span> : <span lang={expectedLang}>{expected}</span>}</li>
        );
      })}
    </ul>
  );
}
