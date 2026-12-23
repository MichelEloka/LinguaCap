/**
 * Corrections d'une manche jouée hors de l'écran habituel du jeu (EVO-157 tout le niveau, EVO-161 défi) : les éléments
 * manqués et la bonne réponse, douze au plus. Paires cachées et Contre-la-montre n'en ont pas (rien à corriger mot à mot).
 */
import type { GameResult, GameRound } from '../../integration/games';

export function RoundCorrections({ round, result }: { round: GameRound | null; result: GameResult }) {
  if (!round || result.game === 'memory' || result.game === 'speed' || result.game === 'mystery') return null;
  const byId = new Map(round.items.map((item) => [item.id, item]));
  const wrong = result.details.filter((detail) => !detail.correct && detail.expected).slice(0, 12);
  if (!wrong.length) return null;
  const game = result.game;
  return (
    <ul className="gm-details" aria-label="Corrections">
      {wrong.map((detail) => {
        const item = byId.get(detail.itemId);
        const asked = game === 'typing' ? item?.translation : game === 'sentence' ? item?.word || item?.translation || 'Phrase' : item?.word;
        const expected = game === 'articles' ? `${detail.expected} ${item?.word ?? ''}` : detail.expected;
        const askedLang = game === 'articles' || game === 'match' || game === 'listening' ? 'de' : undefined;
        const expectedLang = game === 'articles' || game === 'typing' || game === 'sentence' ? 'de' : undefined;
        return <li key={detail.itemId}><span lang={askedLang}>{asked ?? '—'}</span><span lang={expectedLang}>{expected}</span></li>;
      })}
    </ul>
  );
}
