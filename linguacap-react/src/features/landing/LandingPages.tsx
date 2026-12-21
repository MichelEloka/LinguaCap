/**
 * Pages publiques de destination (EVO-107) : cours d'allemand en ligne avec un professeur, allemand pour débutants,
 * niveaux A1 à B2, préparation d'un examen. Une même mise en page : en-tête (fil d'Ariane, titre, introduction, appel
 * à créer un compte), sections, questions fréquentes, fiches gratuites pour commencer, autres pages, puis l'appel vers
 * le parcours complet. Contenu dans `landing-pages.ts`, prérendu à la construction comme les fiches.
 */
import { Fragment } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, BookOpenText, ChevronRight, Info, LogIn, UserPlus } from 'lucide-react';
import { NotFound } from '../../components/NotFound';
import { useSignupAvailable } from '../../integration/account';
import { usePageHead } from '../../seo/head';
import { GuideCard } from '../learn/GuideCard';
import { guideBySlug, guidePath, type Guide } from '../learn/guides';
import { LearnInvite, useLocalSession } from '../learn/LearnInvite';
import { landingByPath, landingHeadOf, landingPages, type LandingPage as Landing, type LandingSection } from './landing-pages';
import './landing.css';

const inlineLink = /\[([^\]]+)\]\((\/[^)]*)\)/g;

/** Paragraphe dont les `[texte](/adresse)` deviennent des liens internes. */
function RichText({ text }: { text: string }) {
  const parts = text.split(inlineLink);
  // split avec deux groupes : texte, libellé, adresse, texte, libellé, adresse…
  return (
    <>
      {parts.map((part, index) => {
        if (index % 3 === 0) return <Fragment key={index}>{part}</Fragment>;
        if (index % 3 === 1) return <Link key={index} className="text-link" to={parts[index + 1]}>{part}</Link>;
        return null;
      })}
    </>
  );
}

const guidesOf = (slugs: readonly string[]) => slugs.map((slug) => guideBySlug(slug)).filter((guide): guide is Guide => Boolean(guide));

function Section({ section }: { section: LandingSection }) {
  const related = guidesOf(section.guides ?? []);
  return (
    <section id={section.id} className="lp-section" aria-labelledby={`${section.id}-titre`}>
      <h2 id={`${section.id}-titre`}>{section.title}</h2>
      {section.paragraphs.map((paragraph) => <p key={paragraph}><RichText text={paragraph} /></p>)}
      {section.list && <ul>{section.list.map((item) => <li key={item}>{item}</li>)}</ul>}
      {section.table && (
        <div className="ln-table" role="region" aria-label={section.table.caption} tabIndex={0}>
          <table>
            <caption>{section.table.caption}</caption>
            <thead><tr>{section.table.head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead>
            <tbody>{section.table.rows.map(([first, ...rest]) => <tr key={first}><th scope="row">{first}</th>{rest.map((cell) => <td key={cell}>{cell}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      {related.length > 0 && (
        <div className="lp-guides">
          <span className="lp-guides-label">Fiches gratuites</span>
          <ul>{related.map((guide) => <li key={guide.slug}><Link to={guidePath(guide)}>{guide.title}</Link></li>)}</ul>
        </div>
      )}
    </section>
  );
}

/** Page de destination de l'adresse affichée ; adresse inconnue : page introuvable. */
export default function LandingPage() {
  const { pathname } = useLocation();
  const page = landingByPath(pathname);
  if (!page) return <NotFound />;
  return <LandingArticle key={page.head.path} page={page} />;
}

function LandingArticle({ page }: { page: Landing }) {
  usePageHead(landingHeadOf(page));
  const signedIn = useLocalSession();
  const signupAvailable = useSignupAvailable();
  const crumb = page.head.breadcrumbs?.at(-1)?.name ?? page.title;
  const others = landingPages.filter((other) => other !== page);
  return (
    <div className="ln-page lp-page lc-enter">
      <header className="ln-hero">
        <div className="container ln-hero-inner">
          <nav className="ln-crumbs" aria-label="Fil d’Ariane">
            <Link to="/">Accueil</Link>
            <ChevronRight size={14} aria-hidden="true" />
            <span aria-current="page" translate="no" lang="fr">{crumb}</span>
          </nav>
          <p className="eyebrow"><span className="eyebrow-line" /> <span translate="no" lang="fr">{page.eyebrow}</span></p>
          <h1 translate="no" lang="fr">{page.title}</h1>
          <p className="ln-summary" translate="no" lang="fr">{page.intro}</p>
          {page.notice && <p className="lp-notice"><Info size={15} aria-hidden="true" /><span translate="no" lang="fr">{page.notice}</span></p>}
          <div className="lp-actions">
            {signedIn
              ? <Link className="btn btn-primary" to="/espace">Retrouver mon espace <ArrowRight size={16} aria-hidden="true" /></Link>
              : signupAvailable
                ? <Link className="btn btn-primary" to="/inscription"><UserPlus size={16} aria-hidden="true" />Créer un compte</Link>
                : <Link className="btn btn-primary" to="/connexion"><LogIn size={16} aria-hidden="true" />Se connecter</Link>}
            <Link className="btn btn-secondary" to="/apprendre"><BookOpenText size={16} aria-hidden="true" />Voir les fiches gratuites</Link>
          </div>
        </div>
      </header>
      <div className="container lp-layout">
        <article className="ln-article lp-article" translate="no" lang="fr">
          {page.sections.map((section) => <Section key={section.id} section={section} />)}
        </article>
        <section className="lp-faq" aria-labelledby="lp-faq-title">
          <h2 id="lp-faq-title">Questions fréquentes</h2>
          <div className="lp-questions" translate="no" lang="fr">
            {page.faq.map(({ question, answer }) => (
              <div key={question} className="lp-question"><h3>{question}</h3><p><RichText text={answer} /></p></div>
            ))}
          </div>
        </section>
        <section className="ln-related" aria-labelledby="lp-guides-title">
          <h2 id="lp-guides-title">Fiches gratuites pour commencer</h2>
          <ul className="ln-cards">{guidesOf(page.guides).map((guide) => <GuideCard key={guide.slug} guide={guide} />)}</ul>
        </section>
        <nav className="lp-more" aria-labelledby="lp-more-title">
          <h2 id="lp-more-title">Aller plus loin</h2>
          <ul>
            {others.map((other) => (
              <li key={other.head.path}>
                <Link to={other.head.path}><span translate="no" lang="fr">{other.title}</span><ArrowRight size={15} aria-hidden="true" /></Link>
              </li>
            ))}
            <li><Link to="/apprendre"><span>Toutes les fiches pour apprendre l’allemand</span><ArrowRight size={15} aria-hidden="true" /></Link></li>
          </ul>
        </nav>
        <LearnInvite kicker="Prêt à commencer ?" />
      </div>
    </div>
  );
}
