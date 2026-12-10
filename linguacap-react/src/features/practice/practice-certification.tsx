/**
 * Modèle d'épreuves au format des certifications (/espace/exercices/<niveau>/certification/<modèle>) : les quatre épreuves
 * (Lesen, Hören, Schreiben, Sprechen) avec durée, points et seuil indicatif, leurs parties, le résultat de chaque épreuve
 * dès que ses parties sont faites (écrit et oral : après le retour), et les stratégies, repliées. Mention générique et
 * avertissement de non-affiliation (décision Q18).
 */
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Award, Check, ChevronRight, Clock, Hourglass, Lightbulb, Target } from 'lucide-react';
import { CertificateEquivalences } from '../../components/CertificateEquivalences';
import { Callout, Card, Facts, ListItem, ProgressRing, SkeletonCard, Steps } from '../../design/kit';
import { useLevelCertificates } from '../../integration/languages';
import {
  certificationPartHref, practiceLevelHref, resultPercent, sectionLabels, type CertificationPart, type CertificationSectionView,
} from '../../integration/practice';
import { missionDecisionLabels } from '../../integration/v4';
import { LessonContent } from '../pilot/LessonContent';
import { EmptyScene, NightDecor } from '../pilot/learner-common';
import { CertificationNotice, minutesText, PracticeError, plural, sectionSkill, SkillTile, usePractice } from './practice-common';
import '../pilot/learner-dashboard.css';

const partDone = (part: CertificationPart) => Boolean(part.lastResult || (part.mission && part.mission.status !== 'draft'));

function PartState({ part, passPercent }: { part: CertificationPart; passPercent: number }) {
  if (part.kind === 'mission') {
    if (!part.mission || part.mission.status === 'draft') return <span className="xs-state is-todo">{part.mission ? 'Brouillon' : 'À faire'}</span>;
    if (part.mission.status === 'reviewed' && part.mission.score !== null && part.mission.maxScore) {
      const ok = part.mission.score * 100 >= passPercent * part.mission.maxScore;
      return <span className={`xs-state ${ok ? 'is-good' : 'is-low'}`}>{part.mission.score}/{part.mission.maxScore}{ok ? '' : ` · ${missionDecisionLabels.to_redo}`}</span>;
    }
    return <span className="xs-state is-sent"><Hourglass size={12} aria-hidden="true" />{part.mission.status === 'sent' ? 'Envoyée' : 'En correction'}</span>;
  }
  if (!part.lastResult) return <span className="xs-state is-todo">À faire</span>;
  const ok = resultPercent(part.lastResult) >= passPercent;
  return <span className={`xs-state ${ok ? 'is-good' : 'is-low'}`}>{part.lastResult.correct}/{part.lastResult.total}</span>;
}

function SectionResult({ section }: { section: CertificationSectionView }) {
  const done = section.parts.filter(partDone).length;
  if (section.percent === null) {
    return <span className="xs-section-result is-pending">{done ? `${done}/${section.parts.length} parties` : 'À commencer'}</span>;
  }
  return (
    <span className={`xs-section-result ${section.passed ? 'is-passed' : 'is-low'}`}>
      {section.passed ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : <Target size={14} aria-hidden="true" />}
      {section.passed ? 'Seuil atteint' : 'À renforcer'} · {section.points}/{section.maxPoints} pts ({section.percent} %)
    </span>
  );
}

export function CertificationModelPage({ token }: { token: string }) {
  const { level = '', model: modelParam = '' } = useParams();
  const { overview, error, reload } = usePractice(token, level);
  // Équivalences indicatives du niveau (EVO-019), sous l'en-tête du modèle.
  const certificates = useLevelCertificates(token, overview?.languageId, level.toUpperCase());
  const number = Number(modelParam);
  const back = <Link className="study-back xs-back" to={practiceLevelHref(level)}><ArrowLeft size={16} aria-hidden="true" /> Exercices · {level.toUpperCase()}</Link>;
  if (!overview) {
    return <div className="xs-page lc-enter">{back}{error ? <PracticeError message={error} onRetry={reload} /> : <><SkeletonCard lines={3} label="Chargement du modèle…" /><SkeletonCard lines={6} /></>}</div>;
  }
  const model = overview.certification?.models.find((item) => item.model === number);
  if (!model) {
    return (
      <div className="xs-page lc-enter">{back}
        <Card><EmptyScene art="books" title="Modèle introuvable" description={`Ce modèle n’est pas proposé au niveau ${level.toUpperCase()}.`}
          action={<Link className="btn btn-soft btn-sm" to={practiceLevelHref(level)}>Retour à l’espace exercices</Link>} /></Card>
      </div>
    );
  }
  const parts = model.sections.flatMap((section) => section.parts);
  const done = parts.filter(partDone).length;
  const passed = model.sections.filter((section) => section.passed).length;

  return (
    <div className="xs-page lc-enter">
      {back}
      <header className="xs-model-hero">
        <NightDecor />
        <span className="xs-cert-icon" aria-hidden="true"><Award size={26} /></span>
        <div className="xs-model-hero-text">
          <p className="xs-cert-kicker">Préparer une certification · niveau {level.toUpperCase()}</p>
          <h1>{model.title}</h1>
          <p className="xs-cert-format">Format de type Goethe-Zertifikat, telc, ÖSD · durées et barème indicatifs</p>
        </div>
        <dl className="xs-hero-facts">
          <div><dt>Durée totale</dt><dd>{minutesText(model.totalMinutes)}</dd></div>
          <div><dt>Épreuves</dt><dd>{model.sections.length}</dd></div>
          <div><dt>Parties faites</dt><dd>{done}/{parts.length}</dd></div>
          <div><dt>Seuil indicatif</dt><dd>{model.passPercent} % par épreuve</dd></div>
        </dl>
      </header>
      <CertificateEquivalences certificates={certificates} levelCode={level.toUpperCase()} variant="details" disclaimer="indicative" />

      <ol className="xs-overview lc-stagger" aria-label="Épreuves du modèle">
        {model.sections.map((section, index) => {
          const sectionDone = section.parts.filter(partDone).length;
          const labels = sectionLabels[section.section];
          return (
            <li key={section.section}>
              <a className={`xs-overview-item xs-tone-${sectionSkill[section.section]}${section.passed ? ' is-passed' : section.passed === false ? ' is-low' : ''}`}
                href={`#xs-section-${section.section}`}
                onClick={(event) => { event.preventDefault(); document.getElementById(`xs-section-${section.section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
                <ProgressRing value={section.percent ?? (sectionDone / Math.max(1, section.parts.length)) * 100} size={52} stroke={6}
                  color={section.passed === false ? 'var(--warning)' : section.passed ? 'var(--success)' : 'var(--xs)'}
                  label={section.percent !== null ? `${labels.de} : ${section.percent} %` : `${labels.de} : ${sectionDone} parties faites sur ${section.parts.length}`}>
                  <small className="xs-ring-mini">{section.percent !== null ? `${section.percent}%` : `${sectionDone}/${section.parts.length}`}</small>
                </ProgressRing>
                <span><small>Épreuve {index + 1}</small><strong>{labels.de}</strong><em>{labels.fr}</em></span>
              </a>
            </li>
          );
        })}
      </ol>
      {passed > 0 && <p className="xs-summary-line"><Check size={15} strokeWidth={3} aria-hidden="true" /> {plural(passed, 'épreuve réussie', 'épreuves réussies')} au seuil indicatif sur {model.sections.length}.</p>}

      {model.sections.map((section, index) => {
        const labels = sectionLabels[section.section];
        const sectionDone = section.parts.filter(partDone).length;
        return (
          <section key={section.section} id={`xs-section-${section.section}`} className={`kit-card is-flush xs-exam xs-tone-${sectionSkill[section.section]}`}
            aria-labelledby={`xs-exam-${section.section}`}>
            <header className="xs-exam-head">
              <SkillTile skill={sectionSkill[section.section]} size="lg" />
              <div className="xs-exam-title">
                <p className="xs-kicker">Épreuve {index + 1} sur {model.sections.length}</p>
                <h2 id={`xs-exam-${section.section}`}>{labels.de} <small>{labels.fr}</small></h2>
              </div>
              <SectionResult section={section} />
            </header>
            <div className="xs-exam-facts">
              <Facts items={[
                { label: 'Durée', value: <><Clock size={14} aria-hidden="true" /> {section.minutes} min</> },
                { label: 'Points', value: section.maxPoints },
                { label: 'Seuil', value: `${section.passPercent} %` },
                { label: 'Parties', value: <span className="xs-steps-value"><Steps total={section.parts.length} current={-1} done={sectionDone} label={`${sectionDone} parties faites sur ${section.parts.length}`} />{sectionDone}/{section.parts.length}</span> },
              ]} />
            </div>
            <ul className="kit-list xs-parts">
              {section.parts.map((part) => (
                <ListItem key={part.activityId} as="li" href={certificationPartHref(level, model.model, part.activityId)}
                  leading={<span className={`xs-teil${partDone(part) ? ' is-done' : ''}`} aria-hidden="true">{partDone(part) ? <Check size={15} strokeWidth={3} /> : part.teil}</span>}
                  title={<>Teil {part.teil} · {part.title}</>}
                  subtitle={<>{part.minutes} min · {plural(part.maxPoints, 'point')} · {part.kind === 'mission' ? 'production sur grille' : 'questions corrigées'}</>}
                  trailing={<><PartState part={part} passPercent={section.passPercent} /><ChevronRight size={18} aria-hidden="true" className="xs-chevron" /></>} />
              ))}
            </ul>
            <details className="xs-strategies">
              <summary><Lightbulb size={16} aria-hidden="true" /> Stratégies pour l’épreuve {labels.de}</summary>
              <div className="xs-strategies-body"><LessonContent text={section.strategies} compact /></div>
            </details>
          </section>
        );
      })}

      <Callout tone="info" title="Comment le résultat est calculé">
        <ul className="xs-howto">
          <li>Lesen et Hören : un point par item juste.</li>
          <li>Schreiben et Sprechen : la grille sur 20 points, ramenée au barème de la partie, après le retour de votre professeur.</li>
          <li>Le résultat d’une épreuve s’affiche quand toutes ses parties sont faites. Chronomètre facultatif, corrigé après chaque remise.</li>
        </ul>
      </Callout>
      <CertificationNotice />
    </div>
  );
}
