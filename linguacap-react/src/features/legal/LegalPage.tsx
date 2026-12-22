import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FileText, ListOrdered, ShieldCheck, TriangleAlert } from 'lucide-react';
import { usePageHead } from '../../seo/head';
import { legalHeads } from './legal-seo';
import { LEGAL_TEXTS_VALIDATED, legalDocuments, versionLabel, type LegalBlock, type LegalDocument } from './legal-texts';
import './legal.css';

/** Passages « [à compléter …] » mis en évidence : ils attendent une information de l'éditeur. */
function withPlaceholders(text: string): ReactNode {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((part, index) => (/^\[[^\]]+\]$/.test(part)
    ? <mark key={index} className="lg-todo">{part}</mark>
    : <Fragment key={index}>{part}</Fragment>));
}

function Block({ block }: { block: LegalBlock }) {
  if (typeof block === 'string') return <p>{withPlaceholders(block)}</p>;
  return <ul>{block.list.map((item) => <li key={item}>{withPlaceholders(item)}</li>)}</ul>;
}

/** Bandeau des textes non validés : visible en tête de chaque page juridique tant que le responsable produit n'a pas validé. */
export function ProvisionalNotice() {
  if (LEGAL_TEXTS_VALIDATED) return null;
  return (
    <div className="lg-provisional" role="note" aria-label="Texte provisoire">
      <TriangleAlert size={18} strokeWidth={1.75} aria-hidden="true" />
      <p><strong>Texte provisoire, à valider par le responsable produit.</strong> Il ne s’applique pas encore : les inscriptions
        publiques restent fermées tant que les conditions d’utilisation et la politique de confidentialité ne sont pas validées.</p>
    </div>
  );
}

/**
 * Page publique d'un texte juridique (`/conditions`, `/confidentialite`) : version, sommaire (repliable sur mobile),
 * sections numérotées, lien vers l'autre texte.
 */
export function LegalPage({ kind }: { kind: LegalDocument['kind'] }) {
  usePageHead(legalHeads[kind]);
  const document = legalDocuments[kind];
  const other = kind === 'terms' ? legalDocuments.privacy : legalDocuments.terms;
  const Icon = kind === 'terms' ? FileText : ShieldCheck;
  const toc = (
    <ol>
      {document.sections.map((section, index) => (
        <li key={section.id}><a href={`#${section.id}`}><span>{index + 1}.</span>{section.title}</a></li>
      ))}
    </ol>
  );
  return (
    <div className="lg-page lc-enter">
      <header className="lg-hero">
        <div className="container lg-hero-inner">
          <span className="lg-hero-icon" aria-hidden="true"><Icon size={20} strokeWidth={1.75} /></span>
          <p className="eyebrow"><span className="eyebrow-line" /> Textes juridiques</p>
          <h1>{document.title}</h1>
          <p className="lg-summary">{document.summary}</p>
          <p className="lg-version">Version de {versionLabel(document.version)} <span aria-hidden="true">·</span> <span>{document.version}</span></p>
        </div>
      </header>
      <div className="container lg-layout">
        <aside className="lg-aside" aria-label="Sommaire">
          <p className="lg-aside-title"><ListOrdered size={15} strokeWidth={1.75} aria-hidden="true" />Sommaire</p>
          {toc}
          <Link className="lg-other" to={other.path}>{other.title}<ArrowRight size={16} aria-hidden="true" /></Link>
        </aside>
        <article className="lg-article">
          <ProvisionalNotice />
          <details className="lg-toc-mobile">
            <summary><ListOrdered size={15} strokeWidth={1.75} aria-hidden="true" />Sommaire</summary>
            {toc}
          </details>
          {document.sections.map((section, index) => (
            <section key={section.id} id={section.id} className="lg-section" aria-labelledby={`${section.id}-titre`}>
              <h2 id={`${section.id}-titre`}><span className="lg-number">{index + 1}</span>{section.title}</h2>
              {section.blocks.map((block, position) => <Block key={position} block={block} />)}
            </section>
          ))}
          <footer className="lg-foot">
            <p>Une question sur ce texte ? Écrivez à l’équipe LinguaKlar depuis votre espace, ou à l’adresse de contact indiquée ci-dessus.</p>
            <Link className="btn btn-outline" to={other.path}>{kind === 'terms' ? 'Lire la politique de confidentialité' : 'Lire les conditions d’utilisation'}<ArrowRight size={16} aria-hidden="true" /></Link>
          </footer>
        </article>
      </div>
    </div>
  );
}

export function TermsPage() { return <LegalPage kind="terms" />; }
export function PrivacyPage() { return <LegalPage kind="privacy" />; }
