/**
 * Rubrique publique « Apprendre l'allemand » (EVO-088) : liste des fiches (`/apprendre`, filtre par thème dans
 * l'adresse) et page d'une fiche (`/apprendre/:slug`) avec sommaire, exemples traduits, tableaux, astuces et exercice
 * d'essai corrigé tout de suite. Ouverte à tous sans compte, dans le cadre de la vitrine ; chaque page est prérendue à la
 * construction et pose sa tête pour les moteurs de recherche (EVO-107, `learn-seo.ts`). Les fiches sont un avant-goût :
 * chaque page invite à créer un compte ou à se connecter pour le parcours complet, et porte un emplacement publicitaire
 * discret pour les visiteurs (EVO-090).
 */
import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BookOpenText, CheckCircle2, ChevronRight, Clock3, Compass, Lightbulb, ListOrdered, PenLine, RotateCcw, XCircle,
} from 'lucide-react';
import { useHydrated } from '../../app/hydration';
import { NotFound } from '../../components/NotFound';
import { usePageHead } from '../../seo/head';
import { AdSlot, PublicAdsProvider } from '../ads/ads';
import { GuideCard } from './GuideCard';
import { guideBySlug, guidePath, guides, type Guide, type GuideBlock, type GuideQuestion, type GuideTheme } from './guides';
import { guideLevels, guideThemes, levelLabel } from './learn-labels';
import { guideHeadOf, learnHubHead } from './learn-seo';
import { LearnInvite } from './LearnInvite';
import './learn.css';

const themes = Object.keys(guideThemes) as GuideTheme[];

/** Pages de destination proposées en tête de la liste des fiches : par où commencer selon son besoin. */
const startingPoints = [
  { to: '/allemand-debutant', title: 'Je débute en allemand', text: 'Alphabet, sons, premiers mots : le niveau A1 pas à pas.' },
  { to: '/allemand-a1-a2-b1-b2', title: 'Les niveaux A1 à B2', text: 'Ce que l’on apprend à chaque niveau, du test au passage.' },
  { to: '/preparer-examen-allemand', title: 'Je prépare un examen', text: 'Examens blancs au format des certifications connues.' },
  { to: '/cours-allemand-en-ligne', title: 'Avec un professeur', text: 'Un professeur qui suit vos séances et corrige vos évaluations.' },
];

/** Liste des fiches, rangées par niveau, filtrables par thème. */
export function LearnHub() {
  return <PublicAdsProvider><LearnHubPage /></PublicAdsProvider>;
}

function LearnHubPage() {
  const [params, setParams] = useSearchParams();
  // Le prérendu montre toutes les fiches ; le thème demandé dans l'adresse s'applique juste après la reprise de la page.
  const hydrated = useHydrated();
  const requested = hydrated ? params.get('theme') : null;
  const theme = themes.find((value) => value === requested) ?? null;
  usePageHead(learnHubHead);
  const shown = guides.filter((guide) => !theme || guide.theme === theme);
  const exercises = guides.filter((guide) => guide.exercise).length;
  return (
    <div className="ln-page lc-enter">
      <header className="ln-hero">
        <div className="container ln-hero-inner">
          <span className="ln-hero-icon" aria-hidden="true"><BookOpenText size={20} strokeWidth={1.75} /></span>
          <p className="eyebrow"><span className="eyebrow-line" /> Apprendre l’allemand</p>
          <h1>Fiches gratuites pour apprendre l’allemand</h1>
          <p className="ln-summary">Grammaire, vocabulaire, prononciation et méthode : des explications claires pour les francophones,
            des exemples traduits et un exercice corrigé tout de suite pour vérifier que c’est acquis. Sans compte.</p>
          <p className="ln-facts">
            <span><strong>{guides.length}</strong> fiches</span>
            <span><strong>{exercises}</strong> exercices d’essai</span>
            <span>Du niveau A1 au niveau B2</span>
          </p>
        </div>
      </header>
      <div className="container ln-hub">
        <nav className="ln-start" aria-labelledby="ln-start-title">
          <h2 id="ln-start-title"><Compass size={18} strokeWidth={1.75} aria-hidden="true" />Par où commencer ?</h2>
          <ul>
            {startingPoints.map(({ to, title, text }) => (
              <li key={to}><Link to={to}><strong>{title}</strong><span>{text}</span><ArrowRight size={15} aria-hidden="true" /></Link></li>
            ))}
          </ul>
        </nav>
        <nav className="ln-filters" aria-label="Thèmes des fiches">
          <button type="button" className={`ln-filter${theme ? '' : ' is-active'}`} aria-pressed={!theme} onClick={() => setParams({}, { replace: true })}>
            Toutes
          </button>
          {themes.map((value) => (
            <button key={value} type="button" className={`ln-filter${theme === value ? ' is-active' : ''}`} aria-pressed={theme === value}
              onClick={() => setParams({ theme: value }, { replace: true })}>{guideThemes[value]}</button>
          ))}
        </nav>
        {guideLevels.map(({ level, title, text }) => {
          const list = shown.filter((guide) => guide.level === level);
          if (!list.length) return null;
          return (
            <section key={level} className="ln-level" aria-labelledby={`niveau-${level}`}>
              <header className="ln-level-head">
                <h2 id={`niveau-${level}`}>{title}</h2>
                <p>{text}</p>
              </header>
              <ul className="ln-cards lc-stagger">{list.map((guide) => <GuideCard key={guide.slug} guide={guide} />)}</ul>
            </section>
          );
        })}
        <LearnInvite />
        <AdSlot placement="fiches" className="ln-ad" />
      </div>
    </div>
  );
}

function Block({ block }: { block: GuideBlock }) {
  if (typeof block === 'string') return <p>{block}</p>;
  if ('list' in block) return <ul>{block.list.map((item) => <li key={item}>{item}</li>)}</ul>;
  if ('tip' in block) {
    return <aside className="ln-tip"><Lightbulb size={18} strokeWidth={1.75} aria-hidden="true" /><p><strong>Astuce. </strong>{block.tip}</p></aside>;
  }
  if ('examples' in block) {
    return (
      <dl className="ln-examples">
        {block.examples.map((example) => (
          <div key={example.de}><dt lang="de">{example.de}</dt><dd>{example.fr}</dd></div>
        ))}
      </dl>
    );
  }
  const { caption, head, rows, de } = block.table;
  return (
    <div className="ln-table" role="region" aria-label={caption} tabIndex={0}>
      <table>
        <caption>{caption}</caption>
        <thead><tr>{head.map((cell, index) => <th key={index} scope="col">{cell}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.join('|')}>
              {/* Coin vide : la première colonne nomme la ligne. */}
              {row.map((cell, index) => (index === 0 && head[0] === ''
                ? <th key={index} scope="row">{cell}</th>
                : <td key={index} lang={de.includes(index) ? 'de' : undefined}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Exercice d'essai : choix uniques, corrigé et explications après « Vérifier mes réponses ». */
function GuideExercise({ questions }: { questions: GuideQuestion[] }) {
  const [answers, setAnswers] = useState<(number | null)[]>(() => questions.map(() => null));
  const [checked, setChecked] = useState(false);
  const [round, setRound] = useState(0);
  const missing = answers.filter((answer) => answer === null).length;
  const score = answers.filter((answer, index) => answer === questions[index].answer).length;
  const submit = (event: FormEvent) => { event.preventDefault(); if (!missing) setChecked(true); };
  const restart = () => { setAnswers(questions.map(() => null)); setChecked(false); setRound((value) => value + 1); };
  return (
    <section className="ln-exercise" id="exercice" aria-labelledby="exercice-titre">
      <header>
        <span className="ln-exercise-icon" aria-hidden="true"><PenLine size={18} strokeWidth={1.75} /></span>
        <div>
          <h2 id="exercice-titre">Exercice d’essai</h2>
          <p>{questions.length} questions, corrigées tout de suite.</p>
        </div>
      </header>
      <form onSubmit={submit} noValidate>
        <ol className="ln-questions">
          {questions.map((question, index) => {
            const chosen = answers[index];
            const right = checked && chosen === question.answer;
            return (
              <li key={`${round}-${index}`} className={checked ? (right ? 'is-right' : 'is-wrong') : undefined}>
                <fieldset>
                  <legend translate="no" lang="fr">{question.prompt}</legend>
                  <div className="ln-options">
                    {question.options.map((option, position) => {
                      const state = !checked ? '' : position === question.answer ? ' is-answer' : position === chosen ? ' is-chosen' : '';
                      return (
                        <label key={option} className={`ln-option${state}`}>
                          <input type="radio" name={`question-${round}-${index}`} checked={chosen === position} disabled={checked}
                            onChange={() => setAnswers((current) => current.map((value, at) => (at === index ? position : value)))} />
                          <span translate="no" lang={question.de ? 'de' : 'fr'}>{option}</span>
                        </label>
                      );
                    })}
                  </div>
                  {checked && (
                    <p className="ln-why">
                      {right ? <CheckCircle2 size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
                      <span><strong>{right ? 'Juste.' : 'Pas tout à fait.'}</strong> <span translate="no" lang="fr">{question.why}</span></span>
                    </p>
                  )}
                </fieldset>
              </li>
            );
          })}
        </ol>
        <div className="ln-exercise-foot">
          <p role="status" className="ln-score">
            {checked ? `Bonnes réponses : ${score} sur ${questions.length}.` : missing ? `Questions sans réponse : ${missing}.` : 'Toutes les questions ont une réponse.'}
          </p>
          {checked
            ? <button type="button" className="btn btn-outline" onClick={restart}><RotateCcw size={16} aria-hidden="true" /> Recommencer</button>
            : (
              <button type="submit" className="btn btn-primary" disabled={missing > 0}>
                Vérifier mes réponses
              </button>
            )}
        </div>
      </form>
    </section>
  );
}

/** Page d'une fiche. Adresse inconnue : page introuvable, non indexée. */
export function GuidePage() {
  const { slug } = useParams();
  const guide = guideBySlug(slug);
  if (!guide) return <NotFound />;
  return <PublicAdsProvider><GuideArticle key={guide.slug} guide={guide} /></PublicAdsProvider>;
}

/**
 * Fiches à lire ensuite : même niveau d'abord, puis même thème, sans la fiche ni ses voisines (déjà proposées en bas
 * de la fiche). Liens internes utiles aux lecteurs comme aux moteurs de recherche.
 */
function relatedGuides(guide: Guide, neighbours: (Guide | null)[]): Guide[] {
  const excluded = new Set([guide, ...neighbours]);
  const candidates = guides.filter((item) => !excluded.has(item));
  const sameLevel = candidates.filter((item) => item.level === guide.level);
  const sameTheme = candidates.filter((item) => item.level !== guide.level && item.theme === guide.theme);
  return [...sameLevel, ...sameTheme].slice(0, 3);
}

function GuideArticle({ guide }: { guide: Guide }) {
  usePageHead(guideHeadOf(guide));
  const index = guides.indexOf(guide);
  const previous = index > 0 ? guides[index - 1] : null;
  const next = index < guides.length - 1 ? guides[index + 1] : null;
  const related = relatedGuides(guide, [previous, next]);
  const toc = (
    <ol>
      {guide.sections.map((section, position) => (
        <li key={section.id}><a href={`#${section.id}`}><span>{position + 1}.</span><span translate="no" lang="fr">{section.title}</span></a></li>
      ))}
      {guide.exercise && <li><a href="#exercice"><span><PenLine size={13} aria-hidden="true" /></span>Exercice d’essai</a></li>}
    </ol>
  );
  return (
    <div className="ln-page lc-enter">
      <header className="ln-hero">
        <div className="container ln-hero-inner">
          <nav className="ln-crumbs" aria-label="Fil d’Ariane">
            <Link to="/apprendre">Apprendre l’allemand</Link>
            <ChevronRight size={14} aria-hidden="true" />
            <Link to={`/apprendre?theme=${guide.theme}`}>{guideThemes[guide.theme]}</Link>
          </nav>
          <h1 translate="no" lang="fr">{guide.title}</h1>
          <p className="ln-summary" translate="no" lang="fr">{guide.summary}</p>
          <p className="ln-facts">
            <span>Niveau <strong>{levelLabel(guide.level)}</strong></span>
            <span><Clock3 size={14} aria-hidden="true" /> {guide.minutes} min de lecture</span>
            {guide.exercise && <span><PenLine size={14} aria-hidden="true" /> Exercice d’essai</span>}
          </p>
        </div>
      </header>
      <div className="container ln-layout">
        <aside className="ln-aside" aria-label="Sommaire">
          <p className="ln-aside-title"><ListOrdered size={15} strokeWidth={1.75} aria-hidden="true" />Sommaire</p>
          {toc}
          <Link className="ln-back" to="/apprendre"><ArrowLeft size={16} aria-hidden="true" />Toutes les fiches</Link>
        </aside>
        <article className="ln-article">
          <details className="ln-toc-mobile">
            <summary><ListOrdered size={15} strokeWidth={1.75} aria-hidden="true" />Sommaire</summary>
            {toc}
          </details>
          <div className="ln-content" translate="no" lang="fr">
            {guide.sections.map((section) => (
              <section key={section.id} id={section.id} className="ln-section" aria-labelledby={`${section.id}-titre`}>
                <h2 id={`${section.id}-titre`}>{section.title}</h2>
                {section.blocks.map((block, position) => <Block key={position} block={block} />)}
              </section>
            ))}
          </div>
          {guide.exercise && <GuideExercise questions={guide.exercise} />}
          <AdSlot placement="fiches" className="ln-ad" />
          <nav className="ln-pager" aria-label="Autres fiches">
            {previous
              ? <Link className="ln-pager-link" to={guidePath(previous)}><ArrowLeft size={16} aria-hidden="true" /><span><small>Fiche précédente</small><span translate="no" lang="fr">{previous.title}</span></span></Link>
              : <span />}
            {next && <Link className="ln-pager-link is-next" to={guidePath(next)}><span><small>Fiche suivante</small><span translate="no" lang="fr">{next.title}</span></span><ArrowRight size={16} aria-hidden="true" /></Link>}
          </nav>
        </article>
      </div>
      <div className="container">
        {related.length > 0 && (
          <section className="ln-related" aria-labelledby="ln-related-title">
            <h2 id="ln-related-title">À lire aussi</h2>
            <ul className="ln-cards">{related.map((item) => <GuideCard key={item.slug} guide={item} />)}</ul>
            <p><Link className="text-link" to={guide.level === 'A1' ? '/allemand-debutant' : '/allemand-a1-a2-b1-b2'}>
              {guide.level === 'A1' ? 'Bien débuter en allemand' : 'Les niveaux d’allemand, du A1 au B2'}</Link></p>
          </section>
        )}
        <LearnInvite />
      </div>
    </div>
  );
}

export default LearnHub;
