/**
 * Mes cartes (/espace/cartes) : cartes du jour (à revoir, nouvelles), choix du jeu (EVO-068 : Cartes, Paires, Écrire le
 * mot, Écoute, Contre-la-montre ; gardé dans ce navigateur), séance de révision ou de jeu (bilan), statistiques (cartes,
 * apprises, réussite sur 30 jours, série), avancement par niveau, explications et réglages.
 * Lectures : GET /learning/cards?context=deck (file du jour, le jeu se complète) et GET /learning/cards/summary ; relues
 * au retour sur l'onglet et après chaque séance.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen, Brain, CalendarCheck, CheckCircle2, Ear, Flame, Languages, Layers, LibraryBig, NotebookPen, Play, Plus, RotateCcw, Shapes,
  SlidersHorizontal, Target, Trophy,
} from 'lucide-react';
import { PageHeading, StatCard } from '../../components/ui';
import { Callout, Card, SkeletonCard } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  cardLimits, facetLabels, memoryNotice, readableDeck, retentionPercent, type CardFacet, type CardsDeck, type CardsOverview, type CardsSummary, type CardSettings,
} from '../../integration/cards';
import { EmptyScene } from '../pilot/learner-common';
import { canHear, CardGameSession, GamePicker, gameInfo } from './CardGames';
import { gameUnavailable, readGame, saveGame, type CardGame } from './card-games';
import { CardSession } from './CardSession';
import { CardSettingsDrawer } from './CardSettingsDrawer';
import { errorText, estimateMinutes, plural, useCardsOverview, useLiveRefresh } from './cards-data';
import '../pilot/learner-dashboard.css';
import './cards.css';

const facetIcons: Record<CardFacet, typeof BookOpen> = { meaning: BookOpen, recall: Languages, gender: Shapes, pronunciation: Ear };

/** File du jour : cartes à revoir (révisions et étapes) et nouvelles cartes de la liste reçue. */
function queueCounts(deck: CardsDeck) {
  const fresh = deck.cards.filter((card) => card.state === 'new').length;
  return { fresh, review: deck.cards.length - fresh };
}

/** Pile de fiches : aperçu sobre de la séance (le bandeau de la fiche du dessus porte la couleur du genre). */
function CardStack() {
  return (
    <span className="rc-stack" aria-hidden="true">
      <span className="rc-stack-card is-das"><b>das</b> Land</span>
      <span className="rc-stack-card is-die"><b>die</b> Sprache</span>
      <span className="rc-stack-card is-der"><b>der</b> Name</span>
    </span>
  );
}

function TodayHero({ deck, game, onGame, onStart, onSettings }: {
  deck: CardsDeck; game: CardGame; onGame: (game: CardGame) => void; onStart: () => void; onSettings: () => void;
}) {
  const { fresh, review } = queueCounts(deck);
  const total = deck.cards.length;
  const more = deck.summary.due + deck.summary.newAvailable > total;
  if (!total) {
    return (
      <section className="rc-hero is-done" aria-labelledby="rc-hero-title">
        <div className="rc-hero-copy">
          <p className="rc-hero-kicker"><CalendarCheck size={15} aria-hidden="true" /> Aujourd’hui</p>
          <h2 id="rc-hero-title">Tout est à jour, bravo !</h2>
          <p className="rc-hero-text">
            {deck.summary.reviewedToday ? `Vous avez fait ${plural(deck.summary.reviewedToday, 'révision')} aujourd’hui. ` : ''}
            Vos prochaines cartes reviendront demain, juste avant que vous ne les oubliiez.
          </p>
          <div className="rc-hero-actions">
            <button type="button" className="btn btn-outline rc-hero-ghost" onClick={onSettings}><SlidersHorizontal size={17} aria-hidden="true" /> Plus de nouvelles cartes par jour</button>
          </div>
        </div>
        <span className="rc-hero-check" aria-hidden="true"><CheckCircle2 size={40} strokeWidth={1.5} /></span>
      </section>
    );
  }
  return (
    <section className="rc-hero" aria-labelledby="rc-hero-title">
      <div className="rc-hero-copy">
        <p className="rc-hero-kicker"><Layers size={15} aria-hidden="true" /> Cartes du jour</p>
        <h2 id="rc-hero-title">{plural(total, 'carte')} à réviser{more ? ', et d’autres ensuite' : ''}</h2>
        <ul className="rc-hero-tags">
          {review > 0 && <li><RotateCcw size={14} aria-hidden="true" /> {plural(review, 'à revoir', 'à revoir')}</li>}
          {fresh > 0 && <li><Plus size={14} aria-hidden="true" /> {plural(fresh, 'nouvelle', 'nouvelles')}</li>}
          <li><Target size={14} aria-hidden="true" /> environ {estimateMinutes(total)} min</li>
        </ul>
        <GamePicker value={game} onChange={onGame} cards={deck.cards} />
        <div className="rc-hero-actions">
          <button type="button" className="btn btn-primary btn-lg rc-hero-start" onClick={onStart} disabled={Boolean(gameUnavailable(game, deck.cards, canHear))}>
            <Play size={18} fill="currentColor" aria-hidden="true" /> {gameInfo[game].start}
          </button>
        </div>
      </div>
      <CardStack />
    </section>
  );
}

function LevelsCard({ overview }: { overview: CardsOverview | null }) {
  const rows = overview?.byLevel ?? [];
  return (
    <Card title="Par niveau" description="Cartes apprises : elles tiennent au moins trois semaines." icon={<Trophy size={18} />}>
      {!overview ? <SkeletonCard lines={3} label="Chargement de l’avancement…" /> : rows.length === 0 ? (
        <p className="rc-muted">Aucune carte pour le moment.</p>
      ) : (
        <ul className="rc-levels lc-stagger">
          {rows.map((row) => {
            const percent = row.total ? Math.round((row.learned / row.total) * 100) : 0;
            return (
              <li key={row.levelCode ?? 'carnet'}>
                <span className={`rc-level-mark${row.levelCode ? '' : ' is-notebook'}`} aria-hidden="true">
                  {row.levelCode ?? <NotebookPen size={15} />}
                </span>
                <span className="rc-level-main">
                  <strong>{row.levelCode ? `Niveau ${row.levelCode}` : 'Mon carnet'}</strong>
                  <span className="rc-level-meter" role="img" aria-label={`${row.learned} cartes apprises sur ${row.total}`}><i style={{ width: `${percent}%` }} /></span>
                </span>
                <span className="rc-level-count"><b>{row.learned}</b>/{row.total}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Annonce du changement de mémorisation (EVO-124), jusqu'à « J'ai compris » (gardé dans ce navigateur). */
const NOTICE_KEY = 'linguacap.cards.memory-notice';
function MemoryNotice() {
  const [seen, setSeen] = useState(() => { try { return window.localStorage.getItem(NOTICE_KEY) === '1'; } catch { return false; } });
  if (seen) return null;
  const close = () => { setSeen(true); try { window.localStorage.setItem(NOTICE_KEY, '1'); } catch { /* navigation privée */ } };
  return (
    <Callout tone="info" title={memoryNotice.title}>
      <p>{memoryNotice.text}</p>
      <button type="button" className="btn btn-soft btn-sm" onClick={close}>J’ai compris</button>
    </Callout>
  );
}

function HowCard({ settings, onSettings }: { settings: CardSettings | null; onSettings: () => void }) {
  return (
    <Card title="Comment fonctionnent vos cartes" icon={<Brain size={18} />}
      action={<button type="button" className="btn btn-soft btn-sm" onClick={onSettings}><SlidersHorizontal size={15} aria-hidden="true" /> Réglages</button>}>
      <ol className="rc-how">
        <li><span aria-hidden="true">1</span><p><strong>Vos mots deviennent des cartes.</strong> Ceux du lexique de chaque module commencé, et ceux de votre carnet qui ont une traduction.</p></li>
        <li><span aria-hidden="true">2</span><p><strong>Notez-vous franchement.</strong> « À revoir » fait revenir la carte dans quelques minutes, « Facile » l’éloigne de plusieurs jours.</p></li>
        <li><span aria-hidden="true">3</span><p><strong>Chaque carte revient au bon moment</strong>, juste avant l’oubli : quelques minutes par jour suffisent.</p></li>
        <li><span aria-hidden="true">4</span><p><strong>Variez les jeux.</strong> Associer, Écrire le mot, Écoute et Contre-la-montre révisent aussi vos cartes : une bonne réponse vaut « Bien », une erreur fait revenir la carte. Chaque partie a son score et son record.</p></li>
      </ol>
      {settings && (
        <div className="rc-active-facets">
          <small>Faces actives · {plural(settings.newPerDay, 'nouvelle carte', 'nouvelles cartes')} par jour</small>
          <ul>
            {settings.facets.map((facet) => {
              const Icon = facetIcons[facet];
              return <li key={facet}><Icon size={14} aria-hidden="true" /> {facetLabels[facet].label}</li>;
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}

function Stats({ summary, overview }: { summary: CardsSummary; overview: CardsOverview | null }) {
  const retention = retentionPercent(overview?.retention30d);
  const streak = summary.streakDays;
  return (
    <div className="rc-stats lc-stagger">
      <StatCard label="Cartes dans le jeu" value={summary.total} note={summary.learning ? `${summary.learning} en cours d’apprentissage` : undefined} icon={<Layers size={20} />} />
      <StatCard label="Apprises" value={summary.learned} note="tiennent trois semaines" icon={<Trophy size={20} />} />
      <StatCard label="Réussite sur 30 jours" value={retention === null ? '—' : `${retention} %`} note={retention === null ? 'aucune révision encore' : undefined} icon={<Target size={20} />} />
      {streak !== undefined
        ? <StatCard label="Série" value={plural(streak, 'jour')} note={streak ? 'de suite' : 'commencez aujourd’hui'} icon={<Flame size={20} />} />
        : <StatCard label="Aujourd’hui" value={plural(summary.reviewedToday, 'révision')} icon={<CalendarCheck size={20} />} />}
    </div>
  );
}

export function CardsPage({ token }: { token: string }) {
  const [deck, setDeck] = useState<CardsDeck | null>(null);
  const [failure, setFailure] = useState('');
  const [tick, setTick] = useState(0);
  const [mode, setMode] = useState<'overview' | 'session'>('overview');
  // Lot B : « ?jeu=pairs|typing|listening|speed » choisit le jeu (accueil des jeux), « ?defi= » relève un défi.
  const [search] = useSearchParams();
  const asked = search.get('jeu') as CardGame | null;
  const challengeId = search.get('defi');
  const [game, setGame] = useState<CardGame>(() => (asked && ['pairs', 'typing', 'listening', 'speed'].includes(asked) ? asked : readGame()));
  const chooseGame = (value: CardGame) => { setGame(value); saveGame(value); };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<CardSettings | null>(null);
  // EVO-124 : la file attend les réglages (durée de séance) ; un échec de lecture des réglages ne la bloque pas.
  const [settingsRead, setSettingsRead] = useState(false);
  const overviewState = useCardsOverview(token, undefined, mode === 'overview');
  const reload = useCallback(() => setTick((value) => value + 1), []);
  useLiveRefresh(reload, mode === 'overview');

  // Cartes dont le contenu a disparu (mot et traduction vides) sautées : jamais de carte cassée. EVO-124 : avec une durée
  // de séance réglée, la file est demandée sans limit (le service compte les cartes d'après votre rythme).
  const timed = Boolean(settings?.sessionMinutes);
  const fetchDeck = useCallback(() => requestApi<CardsDeck>(timed ? '/learning/cards?context=deck'
    : `/learning/cards?context=deck&limit=${cardLimits.deckLimit}`, token).then(readableDeck), [timed, token]);

  useEffect(() => {
    if (mode !== 'overview' || !settingsRead) return;
    let active = true;
    fetchDeck().then(
      (value) => { if (active) { setDeck(value); setFailure(''); } },
      (error: unknown) => { if (active) setFailure(errorText(error)); },
    );
    return () => { active = false; };
  }, [fetchDeck, mode, settingsRead, tick]);

  useEffect(() => {
    let active = true;
    requestApi<CardSettings>('/learning/cards/settings', token).then((value) => { if (active) setSettings(value); }, () => undefined)
      .finally(() => { if (active) setSettingsRead(true); });
    return () => { active = false; };
  }, [token, tick]);

  const openSettings = () => setSettingsOpen(true);

  if (mode === 'session' && deck) {
    const close = () => { setMode('overview'); reload(); overviewState.reload(); window.dispatchEvent(new Event('linguacap:attention-changed')); };
    return (
      <div className="rc-page is-session lc-enter">
        <div className="rc-session-title">
          <p className="eyebrow">Mes cartes</p>
          <h1>{game === 'classic' ? 'Séance du jour' : gameInfo[game].label}</h1>
        </div>
        {game === 'classic'
          ? <CardSession token={token} context="deck" deck={deck} loadMore={fetchDeck} onClose={close}
            autoplayAudio={settings?.autoplayAudio ?? true} showExamples={settings?.showExamples ?? true} />
          : <CardGameSession game={game} token={token} deck={deck} loadMore={fetchDeck} onClose={close} challengeId={challengeId} />}
      </div>
    );
  }

  return (
    <div className="rc-page lc-enter">
      <PageHeading eyebrow="Vocabulaire" title="Mes cartes"
        description="Quelques minutes par jour pour retenir les mots de vos modules et de votre carnet : chaque carte revient juste avant l’oubli."
        action={<button type="button" className="btn btn-outline" onClick={openSettings}><SlidersHorizontal size={17} aria-hidden="true" /> Réglages</button>} />

      {failure && (
        <div role="alert"><Callout tone="warning" title="Cartes indisponibles">
          <p>{failure}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={reload}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
        </Callout></div>
      )}

      {!deck ? (
        !failure && <div className="rc-loading"><SkeletonCard lines={4} label="Chargement de vos cartes…" /></div>
      ) : deck.summary.total === 0 ? (
        <Card><EmptyScene art="books" title="Votre jeu de cartes se prépare"
          description="Dès que vous commencez un module, les mots de son lexique deviennent des cartes. Les mots de votre carnet qui ont une traduction s’y ajoutent."
          action={<span className="rc-empty-actions">
            <Link className="btn btn-primary btn-sm" to="/espace/bibliotheque"><LibraryBig size={15} aria-hidden="true" /> Ouvrir la bibliothèque</Link>
            <Link className="btn btn-soft btn-sm" to="/espace/mots"><NotebookPen size={15} aria-hidden="true" /> Mon carnet de mots</Link>
          </span>} /></Card>
      ) : (
        <>
          <MemoryNotice />
          <TodayHero deck={deck} game={game} onGame={chooseGame} onStart={() => setMode('session')} onSettings={openSettings} />
          <Stats summary={deck.summary} overview={overviewState.overview} />
          <div className="rc-grid">
            <LevelsCard overview={overviewState.overview} />
            <HowCard settings={settings} onSettings={openSettings} />
          </div>
        </>
      )}

      {settingsOpen && <CardSettingsDrawer token={token} onClose={() => setSettingsOpen(false)} onSaved={(value) => { setSettings(value); reload(); }} />}
    </div>
  );
}
