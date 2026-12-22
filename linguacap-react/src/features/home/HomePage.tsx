import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Award, BookOpen, BookOpenText, CalendarDays, Check, CheckCircle2, ClipboardCheck, Clock3, Download, FileText, Flame, GraduationCap,
  Headphones, LayoutDashboard, Layers, LogIn, MessageSquare, Play, ShieldCheck, Smartphone, Sprout, Target, UserPlus, Users,
} from 'lucide-react';
import '@fontsource-variable/source-serif-4/opsz-italic.css';
import { isApiMode } from '../../app/config';
import { CertificateCorrespondence } from '../../components/CertificateEquivalences';
import { LogoMark } from '../../components/Logo';
import { availableLanguages, languages, languageStatusLabels } from '../../domain/languages';
import { useSignupAvailable } from '../../integration/account';
import { countWord, levelRange, levelSeries, usePublicLanguages, usePublicOffer } from '../../integration/languages';
import { levelLabel, type PublicLanguageLevel } from '../../integration/v2';
import { useToast } from '../../design/kit';
import { usePageHead } from '../../seo/head';
import { installedMessage, promptInstall, useInstall } from '../install/install';
import { weekdayInitials } from '../../i18n/locale';
import { featuredGuides } from './featured-guides';
import { homeFaq, homeHead } from './home-seo';
import './home.css';
import '../legal/legal.css';

const roles = [
  { title: 'Apprendre', name: 'Espace élève', path: '/eleve', icon: BookOpen,
    description: 'Vos séances du jour, des leçons avec images et voix natives, des exercices corrigés et vos résultats.' },
  { title: 'Accompagner', name: 'Espace professeur', path: '/professeur', icon: Users,
    description: 'Invitez vos élèves, fixez leurs objectifs, repérez les retards et corrigez leurs évaluations.' },
  { title: 'Organiser', name: 'Administration', path: '/administration', icon: LayoutDashboard,
    description: 'Gérez les accès, enrichissez le catalogue niveau par niveau et suivez les indicateurs du pilote.' },
];

const steps = [
  { icon: Target, title: 'Choisissez votre objectif', text: 'Niveau visé, date cible et jours d’étude : votre planning se construit tout seul.' },
  { icon: CalendarDays, title: 'Suivez vos séances', text: 'Leçon, écoute, exercices : chaque séance tient en quelques minutes et reprend là où vous vous êtes arrêté.' },
  { icon: MessageSquare, title: 'Progressez accompagné', text: 'Votre professeur voit vos résultats, corrige vos évaluations et vous encourage.' },
];

const week = weekdayInitials();

/** Piste sonore figée de la tuile « Des leçons vivantes » (hauteurs en %), la première partie « déjà écoutée ». */
const wave = [38, 62, 46, 80, 54, 70, 36, 58, 88, 64, 42, 74, 50, 66, 34, 56, 78, 48, 60, 40, 72, 52, 44, 68, 36, 58, 46, 30];

/** En-tête d'une section de la vitrine : surtitre, titre (h2) et phrase d'accompagnement facultative. */
function SectionHead({ eyebrow, title, id, children }: { eyebrow: string; title: string; id?: string; children?: ReactNode }) {
  return (
    <header className="home-section-head">
      <p className="eyebrow"><span className="eyebrow-line" /> {eyebrow}</p>
      <h2 id={id}>{title}</h2>
      {children && <p className="home-section-text">{children}</p>}
    </header>
  );
}

/**
 * Langues de LinguaKlar : les langues ouvertes en avant avec leurs niveaux publiés (catalogue, GET /public/languages) et la
 * correspondance de ces niveaux avec les certificats connus (EVO-019, bloc repliable, fermé), les suivantes annoncées. Sans
 * la liste publique, les langues ouvertes s'affichent sans niveau.
 */
function LanguagesSection() {
  const { languages: published } = usePublicLanguages();
  const openLanguages = published?.length
    ? published.map((language) => ({ ...language, levels: language.levels }))
    : availableLanguages.map((language) => ({ ...language, levels: [] as PublicLanguageLevel[] }));
  const open = new Set(openLanguages.map((language) => language.id));
  const soonLanguages = languages.filter((language) => !open.has(language.id) && language.status !== 'available');
  return (
    <section className="home-section" id="langues">
      <div className="container home-split">
        <SectionHead eyebrow="Les langues" title="L’allemand aujourd’hui, d’autres langues bientôt.">
          Chaque langue ouvre avec son test de niveau, ses parcours et ses professeurs.
        </SectionHead>
        <div className="home-languages">
          {openLanguages.map((language) => (
            <article key={language.id} className="home-lang-feature">
              <div className="home-lang-feature-top">
                <span className="home-lang-mono" aria-hidden="true">{language.id.toUpperCase()}</span>
                <span className="home-lang-open"><i aria-hidden="true" />{languageStatusLabels.available}</span>
              </div>
              <div className="home-lang-title">
                <h3>{language.name}</h3>
                <p className="home-lang-native" lang={language.id}>{language.nativeName}</p>
              </div>
              {language.levels.length > 0 && (
                <ul className="home-lang-levels lc-stagger" aria-label="Niveaux proposés">
                  {language.levels.map((level) => <li key={level.code}>{levelLabel(level.code)}</li>)}
                </ul>
              )}
              <p className="home-lang-text">Test de niveau, parcours sur mesure jusqu’à votre objectif et professeur qui vous accompagne.</p>
              <CertificateCorrespondence levels={language.levels} className="home-lang-certificates" />
            </article>
          ))}
          <div className="home-lang-soon">
            <p className="home-lang-soon-title"><Clock3 size={15} aria-hidden="true" /> {languageStatusLabels.coming_soon} sur LinguaKlar</p>
            <ul className="home-lang-grid lc-stagger" aria-label="Langues bientôt disponibles">
              {soonLanguages.map((language) => (
                <li key={language.id} className="home-lang">
                  <span className="home-lang-mono" aria-hidden="true">{language.id.toUpperCase()}</span>
                  <span className="home-lang-name"><strong>{language.name}</strong><small lang={language.id} dir="auto">{language.nativeName}</small></span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Fiche « Aujourd'hui » de l'élève, à plat (décorative) : objectif, semaine, séance du jour, mots et réponse corrigée. */
function AppMockup() {
  return (
    <div className="home-sheet" aria-hidden="true">
      <div className="home-sheet-head">
        <div><small>Mercredi</small><strong>Bonjour Camille</strong></div>
        <span className="home-sheet-streak"><Flame size={14} strokeWidth={1.75} /> 4 jours</span>
      </div>
      <div className="home-sheet-goal">
        <div><small>Objectif</small><strong>Allemand A1</strong></div>
        <b>38 %</b>
        <span className="home-sheet-bar"><i /></span>
        <em>3 séances sur 8</em>
      </div>
      <div className="home-sheet-week lc-stagger">
        {week.map((day, index) => (
          <span key={index} className={index < 2 ? 'is-done' : index === 2 ? 'is-today' : undefined}>
            <small>{day}</small><b>{index < 2 && <Check size={12} strokeWidth={2.25} />}</b>
          </span>
        ))}
      </div>
      <div className="home-sheet-next">
        <span className="home-sheet-icon"><Headphones size={18} strokeWidth={1.75} /></span>
        <div><small>Séance du jour</small><strong>Au café</strong></div>
        <span className="home-sheet-play"><Play size={14} strokeWidth={1.75} /></span>
      </div>
      <ul className="home-sheet-words">
        <li><span className="is-der">der</span><strong>Kaffee</strong></li>
        <li><span className="is-die">die</span><strong>Milch</strong></li>
      </ul>
      <div className="home-sheet-answer">
        <CheckCircle2 size={17} strokeWidth={1.75} />
        <div><strong>Bonne réponse</strong><small>Ich möchte einen Kaffee.</small></div>
      </div>
    </div>
  );
}

/** Preuves du héros : les niveaux publiés (« A1 → B1 · trois niveaux complets »), puis les voix et le professeur. */
function HeroProof() {
  const offer = usePublicOffer();
  const count = offer.codes.length;
  const levels = count
    ? <><b>{levelRange(offer.codes)}</b><span>{countWord(count)} niveau{count > 1 ? 'x' : ''} complet{count > 1 ? 's' : ''}</span></>
    : <><b>Pas à pas</b><span>niveau après niveau</span></>;
  return (
    <ul className="home-proof">
      {offer.pending ? <li aria-hidden="true" style={{ visibility: 'hidden' }}>{levels}</li> : <li className="lc-enter">{levels}</li>}
      <li><b>Voix natives</b><span>dans chaque leçon</span></li>
      <li><b>1 professeur</b><span>qui suit vos progrès</span></li>
    </ul>
  );
}

/**
 * Pastille du héros : « Pilote d’allemand A1, A2 et B1 sur invitation », sans « sur invitation » quand les inscriptions sont
 * ouvertes pour un rôle au moins (démonstration : « Parcours d’allemand A1 et A2 »).
 */
function HeroPill() {
  const offer = usePublicOffer();
  const signupAvailable = useSignupAvailable();
  const levels = offer.codes.length ? ` ${levelSeries(offer.codes)}` : '';
  const label = isApiMode ? `Pilote ${offer.of}${levels}${signupAvailable ? '' : ' sur invitation'}` : `Parcours ${offer.of}${levels}`;
  return offer.pending
    ? <p className="home-pill" aria-hidden="true" style={{ visibility: 'hidden' }}>{label}</p>
    : <p className="home-pill lc-enter">{label}</p>;
}

/** Liens vers les textes juridiques (inscriptions ouvertes) : conditions d'utilisation et politique de confidentialité. */
function LegalLinks() {
  return (
    <nav className="container lg-home-links" aria-label="Textes juridiques">
      <Link to="/conditions"><FileText size={15} strokeWidth={1.75} aria-hidden="true" />Conditions d’utilisation</Link>
      <Link to="/confidentialite"><ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" />Politique de confidentialité</Link>
    </nav>
  );
}

/** Application : installation depuis le navigateur (Android, iPhone, PC et Mac : EVO-115), guide complet sur /application. */
function MobileAppSection() {
  const install = useInstall();
  const toast = useToast();
  const direct = install.canPrompt && !install.installed;
  async function installNow() {
    if (await promptInstall() === 'accepted') toast(installedMessage(install.device));
  }
  return (
    <section className="home-section home-app" id="application" aria-labelledby="home-app-title">
      <div className="container home-split">
        <SectionHead eyebrow="Application" title="LinguaKlar dans votre poche et sur votre ordinateur." id="home-app-title" />
        <div className="home-app-body">
          <div className="home-app-copy">
            <p className="home-app-intro">Installez l’application depuis votre navigateur, en quelques secondes : une icône sur l’écran d’accueil
              ou dans le Dock, sa propre fenêtre, et une progression qui vous suit du téléphone à l’ordinateur.</p>
            <div className="home-actions">
              {direct && <button type="button" className="btn btn-primary btn-lg" onClick={() => void installNow()}><Download size={18} aria-hidden="true" /> Installer l’application</button>}
              <Link className={`btn btn-lg ${direct ? 'btn-secondary' : 'btn-primary'}`} to="/application"><Smartphone size={18} aria-hidden="true" /> Comment l’installer</Link>
            </div>
            <ul className="home-app-platforms">
              <li><Check size={16} aria-hidden="true" /> Android : Chrome, Samsung Internet, Edge</li>
              <li><Check size={16} aria-hidden="true" /> iPhone et iPad : Safari</li>
              <li><Check size={16} aria-hidden="true" /> PC et Mac : Chrome, Edge, Safari (Mac)</li>
            </ul>
          </div>
          <div className="home-app-icon" aria-hidden="true">
            <LogoMark size={64} />
            <small>LinguaKlar</small>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Apprendre l'allemand en ligne (EVO-107) : pages de destination selon le besoin, pour les visiteurs comme pour les
 * moteurs de recherche (liens internes vers les pages publiques).
 */
const paths = [
  { to: '/allemand-debutant', icon: Sprout, title: 'Débuter en allemand', text: 'Alphabet, sons et premiers mots : le niveau A1 pas à pas, expliqué en français.' },
  { to: '/allemand-a1-a2-b1-b2', icon: Layers, title: 'Les niveaux d’allemand', text: 'Ce que vous apprenez à chaque niveau, du test de départ à l’examen de passage.' },
  { to: '/cours-allemand-en-ligne', icon: GraduationCap, title: 'Un professeur d’allemand en ligne', text: 'Il suit vos séances, corrige vos évaluations et adapte votre planning.' },
  { to: '/preparer-examen-allemand', icon: Award, title: 'Préparer un examen d’allemand', text: 'Des examens blancs au format des certifications connues, niveau par niveau.' },
];

/** Questions fréquentes de la vitrine, reprises dans les données structurées de la page (home-seo.ts). */
function HomeFaq() {
  return (
    <section className="home-section" id="questions" aria-labelledby="home-faq-title">
      <div className="container home-split">
        <SectionHead eyebrow="Questions fréquentes" title="Apprendre l’allemand en ligne : vos questions." id="home-faq-title" />
        <div className="home-faq" translate="no" lang="fr">
          {homeFaq.map(({ question, answer }) => (
            <div key={question} className="home-faq-item"><h3>{question}</h3><p>{answer}</p></div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function HomePage() {
  usePageHead(homeHead);
  // EVO-092 : « Créer un compte » tant que l'administration laisse un rôle au moins ouvert.
  const signupAvailable = useSignupAvailable();
  const signup = isApiMode && signupAvailable;
  const primary = !isApiMode
    ? <Link className="btn btn-primary btn-lg" to="/eleve">Essayer l’espace élève <ArrowRight size={18} /></Link>
    : signup ? <Link className="btn btn-primary btn-lg" to="/inscription">Créer un compte <ArrowRight size={18} /></Link>
      : <Link className="btn btn-primary btn-lg" to="/connexion">Se connecter <ArrowRight size={18} /></Link>;
  const secondary = signup
    ? <Link className="btn btn-secondary btn-lg" to="/connexion"><LogIn size={18} aria-hidden="true" /> Se connecter</Link>
    : <a className="btn btn-secondary btn-lg" href="#parcours">Découvrir le parcours</a>;

  return (
    <div className="home">
      <section className="home-hero">
        <div className="container home-hero-grid">
          <div className="home-hero-copy">
            <HeroPill />
            <h1><span className="home-h1-topic">Apprendre l’allemand en ligne<span className="sr-only"> : </span></span>
              Un objectif clair.<br /><span>Un parcours qui s’adapte.</span></h1>
            <p className="home-intro">Apprenez l’allemand à votre rythme, du premier mot au niveau visé : votre planning organise leçons, exercices et évaluations, et votre professeur vous accompagne séance après séance.</p>
            <div className="home-actions">
              {primary}
              {secondary}
            </div>
            <HeroProof />
          </div>
          <AppMockup />
        </div>
      </section>

      <section className="home-section" id="parcours">
        <div className="container home-split">
          <SectionHead eyebrow="Le parcours" title="Trois étapes, puis une habitude." />
          <ol className="home-steps lc-stagger">
            {steps.map(({ icon: Icon, title, text }, index) => (
              <li key={title}>
                <span className="home-step-number">{index + 1}</span>
                <span className="home-step-icon"><Icon size={18} strokeWidth={1.75} /></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="home-section" id="methode">
        <div className="container home-split">
          <SectionHead eyebrow="La méthode" title="Tout ce qu’il faut pour pratiquer, au même endroit." />
          <div className="home-bento lc-stagger">
            <article className="home-tile">
              <span className="icon-tile"><Headphones size={18} strokeWidth={1.75} /></span>
              <h3>Des leçons vivantes</h3>
              <p>Vocabulaire classé par genre, dialogues illustrés et enregistrements de voix natives, avec vitesse réglable.</p>
              <div className="home-tile-art home-vocab" aria-hidden="true">
                <span><i className="is-der">der</i>Bahnhof</span>
                <span><i className="is-die">die</i>Straße</span>
                <span><i className="is-das">das</i>Brötchen</span>
                <div className="home-wave">{wave.map((height, index) => <b key={index} className={index < 11 ? 'is-played' : undefined} style={{ height: `${height}%` }} />)}</div>
              </div>
            </article>
            <article className="home-tile">
              <span className="icon-tile"><ClipboardCheck size={18} strokeWidth={1.75} /></span>
              <h3>Des évaluations pour valider chaque niveau</h3>
              <p>Compréhension, expression et vocabulaire : vos résultats montrent clairement ce qui est acquis.</p>
              <div className="home-tile-art home-bars" aria-hidden="true">
                {[62, 78, 54, 88, 71].map((value, index) => <span key={index} style={{ height: `${value}%`, animationDelay: `${120 + index * 60}ms` }} />)}
              </div>
            </article>
            <article className="home-tile">
              <span className="icon-tile"><CheckCircle2 size={18} strokeWidth={1.75} /></span>
              <h3>Corrigé tout de suite</h3>
              <p>Chaque exercice vous dit ce qui est juste et pourquoi, sans attendre.</p>
            </article>
            <article className="home-tile">
              <span className="icon-tile"><CalendarDays size={18} strokeWidth={1.75} /></span>
              <h3>Un planning qui s’adapte</h3>
              <p>Une séance manquée ? Le planning se réorganise pour tenir votre date.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="home-section" id="en-ligne" aria-labelledby="home-paths-title">
        <div className="container home-split">
          <SectionHead eyebrow="Cours d’allemand en ligne" title="Du premier mot à l’examen, à votre rythme." id="home-paths-title">
            Que vous débutiez, repreniez l’allemand ou prépariez un examen, LinguaKlar construit votre parcours à partir de votre niveau
            et de votre objectif, avec des explications pensées pour les francophones.
          </SectionHead>
          <div className="home-roles lc-stagger">
            {paths.map(({ to, icon: Icon, title, text }) => (
              <Link className="home-role is-link" to={to} key={to}>
                <span className="icon-tile"><Icon size={18} strokeWidth={1.75} /></span>
                <h3>{title}</h3>
                <p>{text}</p>
                <span className="home-role-link">En savoir plus <ArrowRight size={16} /></span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="home-section" id="fiches" aria-labelledby="home-guides-title">
        <div className="container home-split">
          <SectionHead eyebrow="Fiches gratuites" title="Commencez tout de suite, sans compte." id="home-guides-title">
            Des explications claires pour les francophones, des exemples traduits et un exercice corrigé à chaque fiche.
          </SectionHead>
          <div className="home-guides">
            <div className="home-roles lc-stagger">
              {featuredGuides.map(({ slug, title, level, text }) => (
                <Link className="home-role is-link" to={`/apprendre/${slug}`} key={slug}>
                  <span className="icon-tile"><BookOpenText size={18} strokeWidth={1.75} /></span>
                  <h3><span translate="no" lang="fr">{title}</span> <small>{level}</small></h3>
                  <p translate="no" lang="fr">{text}</p>
                  <span className="home-role-link">Lire la fiche <ArrowRight size={16} /></span>
                </Link>
              ))}
            </div>
            <Link className="btn btn-secondary home-guides-all" to="/apprendre">Toutes les fiches <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </div>
      </section>

      <section className="home-section" id="espaces">
        <div className="container home-split">
          <SectionHead eyebrow={isApiMode ? 'Pour qui' : 'Démonstration'} title={isApiMode ? 'Les espaces LinguaKlar' : 'Explorez les trois espaces'}>
            {!isApiMode && 'Les comptes et les contenus présentés ici sont des exemples.'}
          </SectionHead>
          <div className="home-roles lc-stagger">
            {roles.map(({ title, name, path, icon: Icon, description }) => {
              const body = (
                <>
                  <span className="icon-tile"><Icon size={18} strokeWidth={1.75} /></span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  {!isApiMode && <span className="home-role-link">{name} <ArrowRight size={16} /></span>}
                </>
              );
              return isApiMode
                ? <article className="home-role" key={path}>{body}</article>
                : <Link className="home-role is-link" to={path} key={path}>{body}</Link>;
            })}
          </div>
        </div>
      </section>

      <LanguagesSection />

      <MobileAppSection />

      <HomeFaq />

      <section className="home-cta">
        <div className="container">
          <div className="home-cta-inner">
            {signup ? (
              <>
                <div>
                  <h2>Prêt à commencer ?</h2>
                  <p>Créez votre compte en quelques minutes : l’équipe valide chaque demande avant d’ouvrir l’espace.</p>
                  <p className="lg-home-invite">Vous avez reçu une invitation ? Ouvrez le lien reçu par e-mail, puis <Link to="/connexion">connectez-vous</Link>.</p>
                </div>
                <Link className="btn btn-primary btn-lg home-cta-button" to="/inscription"><UserPlus size={18} aria-hidden="true" /> Créer un compte</Link>
              </>
            ) : (
              <>
                <div>
                  <h2>{isApiMode ? 'Vous avez reçu une invitation ?' : 'Prêt à commencer ?'}</h2>
                  <p>{isApiMode ? 'Ouvrez le lien reçu par e-mail pour activer votre compte, puis connectez-vous.' : 'Ouvrez l’espace élève et suivez votre première séance.'}</p>
                </div>
                {isApiMode
                  ? <Link className="btn btn-primary btn-lg home-cta-button" to="/connexion">Se connecter <ArrowRight size={18} /></Link>
                  : <Link className="btn btn-primary btn-lg home-cta-button" to="/eleve/seances/premiere-seance">Essayer une séance <ArrowRight size={18} /></Link>}
              </>
            )}
          </div>
        </div>
      </section>
      {isApiMode && <LegalLinks />}
    </div>
  );
}
