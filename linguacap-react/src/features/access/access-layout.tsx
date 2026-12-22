import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck2, Headphones, ListChecks, MessageSquare } from 'lucide-react';
import { levelSeries, usePublicOffer } from '../../integration/languages';
import { Logo } from '../../components/Logo';
import { isInstalledApp } from '../../app/device';
import { LocaleSwitch } from '../../i18n/LocaleSwitch';
import { fetchMyInvitation, type InvitationOrigin } from '../../integration/account';
import { applyPalette } from '../../design/palette';
import './access.css';

/**
 * Écran d'accès en deux panneaux : présentation de l'application (papier) et formulaire (feuille blanche), empilés sur
 * mobile. Les niveaux annoncés sont ceux du catalogue (« Allemand · niveaux A1, A2 et B1 ») ; sans la liste, « Parcours
 * d’allemand ». `pitch` remplace l'argumentaire du panneau de présentation (inscription, pages d'état d'un compte) ; `wide`
 * élargit le panneau du formulaire (inscription en étapes). En haut du formulaire : la bascule de langue FR | EN.
 */
export function AccessLayout({ children, pitch, wide = false, languageSwitch = true, school = null }: {
  children: ReactNode; pitch?: ReactNode; wide?: boolean;
  /** Bascule FR | EN (EVO-070) : sur les pages d'accès, pas sur celles d'un compte connecté (la langue du profil l'emporte). */
  languageSwitch?: boolean;
  /**
   * Invitation d'une école (EVO-117) : son logo (à défaut, son initiale sur sa couleur) et son nom passent en tête, « avec
   * LinguaKlar » ; la couleur de l'école est posée par la page (applyPalette).
   */
  school?: SchoolBrand | null;
}) {
  const offer = usePublicOffer();
  const kicker = offer.codes.length
    ? `${offer.languages} · ${offer.codes.length > 1 ? 'niveaux' : 'niveau'} ${levelSeries(offer.codes)}` : `Parcours ${offer.of}`;
  return (
    <div className={`acc${wide ? ' is-wide' : ''}${school ? ' is-school' : ''}`}>
      <aside className="acc-brand">
        {school ? <SchoolHead school={school} />
          // Dans l'application installée, pas de vitrine (EVO-077, EVO-084) : le logo n'y mène pas.
          : isInstalledApp()
            ? <span className="acc-logo"><Logo size={28} /></span>
            : <Link to="/" className="acc-logo" aria-label="LinguaKarl, page d’accueil"><Logo size={28} /></Link>}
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
      <div className="acc-panel">
        {languageSwitch && <div className="acc-locale"><LocaleSwitch /></div>}
        {children}
      </div>
    </div>
  );
}

/**
 * Invitation qui a ouvert le compte de cette session (EVO-117), lue une fois ; l'école d'une invitation pose sa couleur
 * sur la page (sans toucher au souvenir du navigateur), retirée en quittant la page. token null : rien n'est lu.
 */
export function useInvitationOrigin(token: string | null): InvitationOrigin | null {
  const [origin, setOrigin] = useState<InvitationOrigin | null>(null);
  useEffect(() => {
    if (!token) return;
    let active = true;
    void fetchMyInvitation(token).then((value) => { if (active) setOrigin(value); });
    return () => { active = false; };
  }, [token]);
  const color = origin?.school?.color ?? null;
  useEffect(() => {
    if (!color) return;
    applyPalette(color, false);
    return () => applyPalette(null, false);
  }, [color]);
  return origin;
}

/** École d'une invitation (EVO-117) : nom et logo (adresse publique, ou null). */
export interface SchoolBrand { name: string; logoUrl: string | null }

/** Logo de l'école (ou son initiale sur sa couleur), son nom, puis « avec LinguaKlar » et le logo de LinguaKlar. */
function SchoolHead({ school }: { school: SchoolBrand }) {
  const [broken, setBroken] = useState(false);
  const initial = school.name.trim().charAt(0).toLocaleUpperCase('fr') || '·';
  return (
    <div className="acc-school">
      {school.logoUrl && !broken
        ? <img className="acc-school-logo" src={school.logoUrl} alt={`Logo de ${school.name}`} onError={() => setBroken(true)} />
        : <span className="acc-school-initial" aria-hidden="true">{initial}</span>}
      <div className="acc-school-name">
        <strong translate="no">{school.name}</strong>
        <span className="acc-school-with">avec <Logo size={14} alt="LinguaKlar" /></span>
      </div>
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
