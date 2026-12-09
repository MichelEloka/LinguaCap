/**
 * Étape « Cartes du jour » de la révision d'un module (séance) : au plus 15 cartes (cartes dues, puis nouvelles cartes du
 * module), environ la moitié du créneau, facultative (« Passer cette étape ») ; la révision se termine ensuite comme
 * avant. Lecture : GET /learning/cards?context=session&sessionId= ; aucune incidence sur la séance, ses durées ni ses
 * résultats. L'étape faite ou passée est retenue pour cette séance sur cet appareil.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Layers, Play, RotateCcw, SkipForward, Sparkles } from 'lucide-react';
import { requestApi } from '../../integration/api';
import { cardLimits, cardsHref, readableDeck, type CardsDeck } from '../../integration/cards';
import { CardSession, SessionRecap, type SessionTotals } from './CardSession';
import { estimateMinutes, plural } from './cards-data';
import './cards.css';

type Step = 'intro' | 'playing' | 'done' | 'skipped';
const storageKey = (sessionId: string) => `lc-cartes-revision-${sessionId}`;

function remembered(sessionId: string): Step | null {
  try {
    const value = window.sessionStorage.getItem(storageKey(sessionId));
    return value === 'done' || value === 'skipped' ? value : null;
  } catch {
    return null;
  }
}
function remember(sessionId: string, step: 'done' | 'skipped' | null) {
  try {
    if (step) window.sessionStorage.setItem(storageKey(sessionId), step);
    else window.sessionStorage.removeItem(storageKey(sessionId));
  } catch { /* stockage indisponible : l'étape sera proposée de nouveau */ }
}

export function ReviewCardsStep({ token, sessionId, moduleId }: { token: string; sessionId: string; moduleId: string | null }) {
  const [deck, setDeck] = useState<CardsDeck | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [step, setStep] = useState<Step>(() => remembered(sessionId) ?? 'intro');
  const [totals, setTotals] = useState<SessionTotals | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    requestApi<CardsDeck>(`/learning/cards?context=session&sessionId=${encodeURIComponent(sessionId)}&limit=${cardLimits.sessionCards}`, token).then(
      (value) => { if (active) { setDeck(readableDeck(value)); setUnavailable(false); } },
      () => { if (active) setUnavailable(true); },
    );
    return () => { active = false; };
  }, [sessionId, token, tick]);

  // Service antérieur ou séance hors parcours : l'étape s'efface, la révision reste entière.
  if (unavailable) return null;
  if (!deck) {
    return (
      <section className="rc-step is-loading" aria-label="Cartes du jour" aria-busy="true">
        <span className="rc-step-icon" aria-hidden="true"><Layers size={20} /></span>
        <div className="rc-step-text"><span className="kit-skeleton" style={{ width: '40%', height: 16 }} /><span className="kit-skeleton" style={{ width: '70%', height: 12 }} /></div>
      </section>
    );
  }

  const cards = deck.cards;
  const fromModule = moduleId ? cards.filter((card) => card.source.moduleId === moduleId).length : 0;
  const fresh = cards.filter((card) => card.state === 'new').length;

  if (step === 'playing' && cards.length) {
    return (
      <section className="rc-step is-playing" aria-labelledby="rc-step-title">
        <h3 id="rc-step-title" className="sr-only">Cartes du jour</h3>
        <CardSession token={token} context="session" sessionId={sessionId} deck={deck} compact
          onClose={(_summary, result) => { setTotals(result); setStep('done'); remember(sessionId, 'done'); }} />
      </section>
    );
  }

  if (!cards.length || step === 'done') {
    return (
      <section className="rc-step is-done" aria-labelledby="rc-step-title">
        {step === 'done' && totals ? (
          <>
            <h3 id="rc-step-title" className="sr-only">Cartes du jour</h3>
            <SessionRecap totals={totals} summary={deck.summary} compact
              actions={<Link className="btn btn-ghost btn-sm" to={cardsHref}>Mes cartes <ArrowRight size={15} aria-hidden="true" /></Link>} />
          </>
        ) : (
          <>
            <span className="rc-step-icon is-done" aria-hidden="true"><Check size={20} strokeWidth={3} /></span>
            <div className="rc-step-text">
              <h3 id="rc-step-title">Cartes du jour : tout est à jour</h3>
              <p>{step === 'done' ? 'Étape faite pour cette séance.' : 'Aucune carte à revoir pour ce module aujourd’hui.'} Poursuivez la révision ci-dessous.</p>
            </div>
            <Link className="btn btn-ghost btn-sm rc-step-link" to={cardsHref}>Mes cartes <ArrowRight size={15} aria-hidden="true" /></Link>
          </>
        )}
      </section>
    );
  }

  if (step === 'skipped') {
    return (
      <section className="rc-step is-skipped" aria-labelledby="rc-step-title">
        <span className="rc-step-icon" aria-hidden="true"><Layers size={20} /></span>
        <div className="rc-step-text">
          <h3 id="rc-step-title">Cartes du jour passées</h3>
          <p>{plural(cards.length, 'carte vous attend', 'cartes vous attendent')} ; vous pouvez y revenir à tout moment.</p>
        </div>
        <button type="button" className="btn btn-soft btn-sm rc-step-link" onClick={() => { remember(sessionId, null); setStep('intro'); setTick((value) => value + 1); }}>
          <RotateCcw size={15} aria-hidden="true" /> Reprendre
        </button>
      </section>
    );
  }

  return (
    <section className="rc-step" aria-labelledby="rc-step-title">
      <span className="rc-step-icon" aria-hidden="true"><Layers size={20} /></span>
      <div className="rc-step-text">
        <p className="rc-step-kicker">Étape 1 de la révision · facultative</p>
        <h3 id="rc-step-title">Cartes du jour</h3>
        <p>{plural(cards.length, 'carte')} · environ {estimateMinutes(cards.length)} min{fromModule === cards.length ? ', toutes de ce module' : fromModule ? `, dont ${fromModule} de ce module` : ''}. Ensuite, la révision continue ci-dessous.</p>
        <ul className="rc-step-tags">
          {cards.length - fresh > 0 && <li><RotateCcw size={13} aria-hidden="true" /> {plural(cards.length - fresh, 'à revoir', 'à revoir')}</li>}
          {fresh > 0 && <li><Sparkles size={13} aria-hidden="true" /> {plural(fresh, 'nouvelle', 'nouvelles')}</li>}
        </ul>
      </div>
      <div className="rc-step-actions">
        <button type="button" className="btn btn-primary" onClick={() => setStep('playing')}><Play size={16} fill="currentColor" aria-hidden="true" /> Commencer les cartes</button>
        <button type="button" className="btn btn-ghost" onClick={() => { setStep('skipped'); remember(sessionId, 'skipped'); }}>
          <SkipForward size={16} aria-hidden="true" /> Passer cette étape
        </button>
      </div>
    </section>
  );
}
