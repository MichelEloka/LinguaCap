/**
 * Page d'un jeu de cartes dans « Jeux » (EVO-154) : /espace/jeux/relier, /ecrire, /ecoute, /contre-la-montre.
 *
 * - Seul : les cartes du jour (GET /learning/cards?context=deck), chaque réponse compte comme une révision, comme dans
 *   « Mes cartes », avec un score et un record (manche notée par le serveur) ; `?defi=<id>` relève un défi en différé ;
 * - « Défier un camarade » (en différé ou en direct) et « Partie rapide en direct » : en ligne, tout le monde joue avec
 *   les mots du niveau commun (tirage commun) ; une réponse ne compte comme révision que si le mot est dans votre jeu de
 *   cartes et à revoir aujourd'hui.
 * Les anciennes adresses `/espace/cartes?jeu=…` renvoient ici ; « Mes cartes » garde la révision et les réglages.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Layers, Play, RotateCcw } from 'lucide-react';
import { Callout, SkeletonCard } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { cardLimits, readableDeck, type CardsDeck } from '../../integration/cards';
import { cardGameKeys, gameLabels, notifyGamesChanged } from '../../integration/games';
import { canHear, CardGameSession, gameInfo } from '../cards/CardGames';
import { gameCards, gameUnavailable } from '../cards/card-games';
import { errorText, plural } from '../cards/cards-data';
import { OtherModes } from './GameModes';
import '../cards/cards.css';
import './games.css';

export type CardRoundGame = 'match' | 'typing' | 'listening' | 'speed';

/** EVO-147 : barème annoncé au départ d'Écrire le mot et d'Écoute (les mêmes points que le serveur). */
const RULES: Partial<Record<CardRoundGame, string>> = {
  typing: '+10 par mot exact, +5 presque juste · l’indice coûte 5 points · un mot manqué revient une fois, +5 s’il est retrouvé.',
  listening: '+10 par bonne réponse · réécoutez autant que vous voulez, aussi lentement · un mot manqué revient une fois, +5 s’il est retrouvé.',
};

export function CardGamePage({ token, game }: { token: string; game: CardRoundGame }) {
  const [params] = useSearchParams();
  const challengeId = params.get('defi');
  const key = cardGameKeys[game];
  const [deck, setDeck] = useState<CardsDeck | null>(null);
  const [failure, setFailure] = useState('');
  const [playing, setPlaying] = useState(false);
  const [tick, setTick] = useState(0);
  const Icon = gameInfo[key].icon;

  const fetchDeck = useCallback(() => requestApi<CardsDeck>(`/learning/cards?context=deck&limit=${cardLimits.deckLimit}`, token).then(readableDeck), [token]);
  useEffect(() => {
    if (playing) return undefined;
    let alive = true;
    fetchDeck().then((value) => { if (alive) { setDeck(value); setFailure(''); } }, (error: unknown) => { if (alive) setFailure(errorText(error)); });
    return () => { alive = false; };
  }, [fetchDeck, playing, tick]);

  if (playing && deck) {
    const close = () => { setPlaying(false); setTick((value) => value + 1); notifyGamesChanged(); window.dispatchEvent(new Event('linguacap:attention-changed')); };
    return (
      <div className="rc-page is-session lc-enter">
        <div className="rc-session-title">
          <p className="eyebrow">Jeux · seul avec vos cartes du jour</p>
          <h1>{gameLabels[game].label}</h1>
        </div>
        <CardGameSession game={key} token={token} deck={deck} loadMore={fetchDeck} onClose={close} challengeId={challengeId} />
      </div>
    );
  }

  const reason = deck ? gameUnavailable(key, deck.cards, canHear) : null;
  const fitting = deck ? gameCards(deck.cards, key, canHear).length : 0;
  return (
    <div className="gm-page lc-enter">
      <section className="gm-shell" aria-labelledby="gm-card-game-title">
        <div className="gm-shell-head">
          <div><p className="eyebrow">Jeux</p><h1 id="gm-card-game-title">{gameLabels[game].label}</h1></div>
          <Link className="btn btn-ghost btn-sm gm-all" to="/espace/jeux">Tous les jeux</Link>
        </div>
        <div className="gm-stage gm-ready">
          <span className="gm-card-icon" aria-hidden="true"><Icon size={22} /></span>
          <p>{gameInfo[key].description}</p>
          {RULES[game] && <p className="gm-hint">{RULES[game]}</p>}
          <p className="gm-hint">Seul, vous jouez avec vos cartes du jour : chaque réponse compte comme une révision.</p>
          {challengeId && <p className="gm-hint">Vous relevez un défi : votre meilleur score compte.</p>}
          {failure && (
            <div role="alert"><Callout tone="warning" title="Cartes indisponibles"><p>{failure}</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setTick((value) => value + 1)}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
            </Callout></div>
          )}
          {!deck && !failure ? <SkeletonCard lines={2} label="Chargement de vos cartes du jour…" /> : deck && (
            <>
              <p className="gm-muted" aria-live="polite">{reason ?? `${plural(fitting, 'carte du jour', 'cartes du jour')} pour ce jeu.`}</p>
              <div className="gm-actions">
                <button type="button" className="btn btn-primary btn-lg" disabled={Boolean(reason)} onClick={() => setPlaying(true)}>
                  <Play size={18} aria-hidden="true" /> Jouer seul
                </button>
                <Link className="btn btn-ghost" to="/espace/cartes"><Layers size={16} aria-hidden="true" /> Mes cartes</Link>
              </div>
            </>
          )}
          {!challengeId && <OtherModes token={token} game={game} />}
        </div>
      </section>
    </div>
  );
}
