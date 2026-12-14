import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck2, Headphones, ListChecks, MessageSquare } from 'lucide-react';
import { levelSeries, usePublicOffer } from '../../integration/languages';
import { Logo } from '../../components/Logo';
import './access.css';

/**
 * Écran d'accès en deux panneaux : présentation de l'application (papier) et formulaire (feuille blanche), empilés sur
 * mobile. Les niveaux annoncés sont ceux du catalogue (« Allemand · niveaux A1, A2 et B1 ») ; sans la liste, « Parcours
 * d’allemand ». `pitch` remplace l'argumentaire du panneau de présentation (inscription, pages d'état d'un compte) ; `wide`
 * élargit le panneau du formulaire (inscription en étapes).
 */
export function AccessLayout({ children, pitch, wide = false }: { children: ReactNode; pitch?: ReactNode; wide?: boolean }) {
  const offer = usePublicOffer();
  const kicker = offer.codes.length
    ? `${offer.languages} · ${offer.codes.length > 1 ? 'niveaux' : 'niveau'} ${levelSeries(offer.codes)}` : `Parcours ${offer.of}`;
  return (
    <div className={`acc${wide ? ' is-wide' : ''}`}>
      <aside className="acc-brand">
        <Link to="/" className="acc-logo" aria-label="LinguaCap, page d’accueil"><Logo size={28} /></Link>
        <div className="acc-pitch">
          {offer.pending
            ? <p className="acc-kicker" aria-hidden="true" style={{ visibility: 'hidden' }}>{kicker}</p>
            : <p className="acc-kicker lc-enter">{kicker}</p>}
          {pitch ?? (
            <>
              <h2>Votre parcours d’allemand, séance après séance.</h2>
              <ul>
                <li><CalendarCheck2 size={18} strokeWidth={1.75} aria-hidden="true" />Un planning adapté à votre rythme</li>
                <li><Headphones size={18} strokeWidth={1.75} aria-hidden="true" />Des leçons avec des voix natives et des exercices corrigés</li>
                <li><MessageSquare size={18} strokeWidth={1.75} aria-hidden="true" />Le suivi et les encouragements de votre professeur</li>
              </ul>
            </>
          )}
        </div>
        <div className="acc-preview" aria-hidden="true">
          <div className="acc-card acc-card-session">
            <span className="acc-ring"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" /></svg></span>
            <div><small>Ma prochaine séance</small><strong>Au café</strong><em>45 min · aujourd’hui</em></div>
          </div>
          <div className="acc-card acc-card-word"><span className="acc-article">der</span><strong>Kaffee</strong><em>le café</em></div>
          <div className="acc-card acc-card-score"><ListChecks size={16} strokeWidth={1.75} /><strong>6 / 6</strong><em>Exercice réussi</em></div>
        </div>
      </aside>
      <div className="acc-panel">{children}</div>
    </div>
  );
}

/** En-tête du formulaire d'accès : pictogramme, titre (h1) et phrase d'accompagnement. */
export function AccessHead({ icon, title, children, tone }: { icon: ReactNode; title: string; children?: ReactNode; tone?: 'success' | 'warning' | 'danger' }) {
  return (
    <header className="acc-head">
      <span className={`acc-head-icon${tone ? ` is-${tone}` : ''}`}>{icon}</span>
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  );
}
