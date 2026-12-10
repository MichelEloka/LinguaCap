/**
 * Accueil de l'espace exercices (/espace/exercices[/<niveau>]) : un seul niveau à la fois (onglets des niveaux ayant une
 * banque, par défaut le niveau en cours), « Recommandé pour vous » (trois cartes au plus, raison expliquée), les types
 * rangés par compétence (Comprendre, Connaître la langue, S'exprimer) avec leur progression, l'entrée distincte
 * « Préparer une certification » (mention générique, non-affiliation), précédée du bloc « Examens blancs » (EVO-018,
 * sujets complets au format des certificats), et le renvoi vers la bibliothèque pour les exercices des cours.
 */
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  Award, ArrowRight, BookOpenText, Check, ClipboardCheck, Compass, Dumbbell, Flag, Headphones, LibraryBig, Mic, PenLine, Sparkles, Target, Timer,
  UserRound, type LucideIcon,
} from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { CertificateEquivalences } from '../../components/CertificateEquivalences';
import { useLevelCertificates } from '../../integration/languages';
import { Card, ProgressRing, Skeleton } from '../../design/kit';
import {
  certificationHref, isPracticeSkill, practiceGroupOf, practiceGroups, practiceLevelHref, practiceSkillHints,
  practiceSkillHref, reasonLabels, resultPercent, type CertificationModel, type CertificationSection, type PracticeOverview, type PracticeReason,
  type PracticeRecommendationItem, type PracticeSkillView,
} from '../../integration/practice';
import { isMockKey } from '../../integration/blancs';
import { LevelMark, levelName } from '../onboarding/onboarding-kit';
import { EmptyScene, NightDecor } from '../pilot/learner-common';
import {
  CertificationNotice, minutesText, orderedSkills, PracticeError, plural, recommendationHref, SkillTile, usePractice,
} from './practice-common';
import { MockExamsBlock } from './practice-blancs';
import '../pilot/learner-dashboard.css';
import '../library/library.css';

const reasonIcons: Record<PracticeReason, LucideIcon> = { review: Flag, weak: Target, theme: Compass, teacher: UserRound, start: Sparkles, certificate: Award };
export const sectionIcons: Record<CertificationSection, LucideIcon> = { lesen: BookOpenText, hoeren: Headphones, schreiben: PenLine, sprechen: Mic };

/**
 * Carte d'une recommandation : raison, type, titre, explication donnée à l'élève. Un sujet d'examen blanc proposé par
 * l'équipe pédagogique (`activityId` « b1-m3 ») mène à la présentation du sujet ; son texte donne le nom exact du format.
 */
export function RecommendationCard({ overview, item }: { overview: PracticeOverview; item: PracticeRecommendationItem }) {
  const mock = isMockKey(item.activityId);
  const Icon = mock ? ClipboardCheck : reasonIcons[item.reason];
  const skill = isPracticeSkill(item.skill) ? item.skill : 'lecture';
  const series = overview.skills.flatMap((view) => view.series).find((entry) => entry.activityId === item.activityId);
  return (
    <Link className={`xs-reco is-${item.reason}`} to={recommendationHref(overview, item)}>
      <span className="xs-reco-reason"><Icon size={13} aria-hidden="true" />{mock ? 'Examen blanc proposé' : reasonLabels[item.reason]}</span>
      <span className="xs-reco-main">
        {mock ? <span className="xs-tile mk-tile" aria-hidden="true"><ClipboardCheck size={19} /></span>
          : item.skill === 'certification' || item.reason === 'certificate'
            ? <span className="xs-tile xs-tone-lecture" aria-hidden="true"><Award size={19} /></span> : <SkillTile skill={skill} />}
        <span><strong>{item.title}</strong><small>{item.text}</small></span>
      </span>
      <span className="xs-reco-foot">
        {series && <span>{series.estimatedMinutes} min{series.kind === 'mission' ? ' · production' : ` · ${plural(series.questionCount, 'question')}`}</span>}
        {mock && <span>Chronométré · corrigé à la fin</span>}
        <span className="xs-reco-go">{item.reason === 'review' ? 'Refaire' : item.reason === 'certificate' ? 'Choisir un sujet' : mock ? 'Voir le sujet' : 'Commencer'}<ArrowRight size={15} aria-hidden="true" /></span>
      </span>
    </Link>
  );
}

function SkillCard({ level, view }: { level: string; view: PracticeSkillView }) {
  const progress = view.seriesCount ? (view.done / view.seriesCount) * 100 : 0;
  return (
    <Link className={`xs-skill xs-tone-${view.skill}`} to={practiceSkillHref(level, view.skill)}>
      <span className="xs-skill-top">
        <SkillTile skill={view.skill} />
        <ProgressRing value={progress} size={46} stroke={5} color="var(--xs)" label={`${view.done} séries faites sur ${view.seriesCount}`}>
          <small className="xs-ring-mini">{view.done}<i>/{view.seriesCount}</i></small>
        </ProgressRing>
      </span>
      <strong className="xs-skill-name">{view.label}</strong>
      <small className="xs-skill-hint">{practiceSkillHints[view.skill]}</small>
      <span className="xs-skill-foot">
        <span>{plural(view.seriesCount, 'série')}</span>
        {view.averagePercent !== null && <span>Moyenne {view.averagePercent} %</span>}
        {view.toReview > 0 && <span className="xs-review-chip"><Flag size={11} aria-hidden="true" />{view.toReview} à revoir</span>}
      </span>
    </Link>
  );
}

function ModelCard({ level, model }: { level: string; model: CertificationModel }) {
  const parts = model.sections.flatMap((section) => section.parts);
  const done = parts.filter((part) => part.lastResult || (part.mission && part.mission.status !== 'draft')).length;
  return (
    <Link className="xs-model" to={certificationHref(level, model.model)}>
      <span className="xs-model-head">
        <span className="xs-model-num" aria-hidden="true">{model.model}</span>
        <span><small>Modèle {model.model}</small><strong>{model.title.replace(/^(Modell|Modèle) \d+ · /, '')}</strong></span>
        <ArrowRight size={17} aria-hidden="true" className="xs-model-arrow" />
      </span>
      <ul className="xs-model-sections" aria-label={`Épreuves du modèle ${model.model}`}>
        {model.sections.map((section) => {
          const Icon = sectionIcons[section.section];
          const state = section.passed === true ? 'is-passed' : section.passed === false ? 'is-low' : section.parts.some((part) => part.lastResult || part.mission) ? 'is-started' : '';
          return (
            <li key={section.section} className={state}>
              {section.passed ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <Icon size={13} aria-hidden="true" />}
              <span>{section.label.split(' · ')[0]}</span><small>{section.minutes} min</small>
            </li>
          );
        })}
      </ul>
      <span className="xs-model-foot">
        <span className="xs-model-bar" aria-hidden="true"><i style={{ width: `${parts.length ? Math.max(3, (done / parts.length) * 100) : 0}%` }} /></span>
        <small>{done}/{parts.length} parties · {minutesText(model.totalMinutes)}</small>
      </span>
    </Link>
  );
}

function HomeSkeleton() {
  return (
    <div className="xs-loading" role="status" aria-label="Chargement de l’espace exercices…">
      <span className="lib-skel-levels" aria-hidden="true">{[0, 1, 2].map((index) => <Skeleton key={index} width={170} height={60} radius={16} />)}</span>
      <span className="lib-skel-banner" aria-hidden="true" />
      <span className="xs-skel-grid" aria-hidden="true">{[0, 1, 2].map((index) => <span key={index} className="kit-skeleton-card"><Skeleton width="40%" height={16} /><Skeleton width="85%" /><Skeleton width="70%" /></span>)}</span>
    </div>
  );
}

export function PracticeHome({ token }: { token: string }) {
  const { level: param } = useParams();
  const navigate = useNavigate();
  const { overview, error, reload } = usePractice(token, param ?? null);
  // Équivalences indicatives du niveau affiché (EVO-019), sous les modèles de certification.
  const certificates = useLevelCertificates(token, overview?.languageId, overview?.level);
  const heading = <PageHeading eyebrow="Entraînement libre" title="Exercices"
    description="Des séries courtes par compétence, corrigées tout de suite, et des épreuves au format des certifications." />;

  if (!overview) {
    return <div className="xs-page lc-enter">{heading}{error ? <PracticeError message={error} onRetry={reload} /> : <HomeSkeleton />}</div>;
  }
  // Niveau demandé sans banque : le serveur a choisi un autre niveau, l'adresse suit.
  if (param && overview.level && overview.level.toLowerCase() !== param.toLowerCase()) return <Navigate to={practiceLevelHref(overview.level)} replace />;
  const level = overview.level;
  if (!level || !overview.levels.length) {
    return (
      <div className="xs-page lc-enter">{heading}
        <Card><EmptyScene art="books" title="Pas encore d’exercices pour votre langue" description="Les séries d’entraînement apparaîtront ici dès leur publication. En attendant, la bibliothèque propose les exercices de vos cours."
          action={<Link className="btn btn-soft btn-sm" to="/espace/bibliotheque">Ouvrir la bibliothèque</Link>} /></Card>
      </div>
    );
  }

  const skills = orderedSkills(overview);
  const series = skills.flatMap((view) => view.series);
  const total = series.length;
  const done = skills.reduce((sum, view) => sum + view.done, 0);
  const toReview = skills.reduce((sum, view) => sum + view.toReview, 0);
  const scored = series.filter((item) => item.lastResult);
  const average = scored.length ? Math.round(scored.reduce((sum, item) => sum + resultPercent(item.lastResult), 0) / scored.length) : null;
  const current = overview.levels.find((item) => item.levelCode === level);
  const models = overview.certification?.models ?? [];

  return (
    <div className="xs-page lc-enter">
      {heading}
      {overview.levels.length > 1 && (
        <nav className="lib-levels lc-stagger" aria-label="Niveaux">
          {overview.levels.map((item) => (
            <button key={item.levelCode} type="button" className={`lib-level lvl-${item.levelCode}`} aria-pressed={item.levelCode === level}
              onClick={() => navigate(practiceLevelHref(item.levelCode))}>
              <LevelMark code={item.levelCode} size="md" />
              <span className="lib-level-text"><strong>{levelName(item.levelCode)}</strong><small>{item.current ? 'Votre niveau en cours' : item.certificationVersionId ? 'Séries et certification' : 'Séries'}</small></span>
            </button>
          ))}
        </nav>
      )}

      <section className={`lib-banner xs-banner lvl-${level}`} aria-labelledby="xs-banner-title">
        <NightDecor />
        <span className="lib-banner-glyph" aria-hidden="true">{level}</span>
        <LevelMark code={level} size="lg" />
        <div className="lib-banner-text">
          <p className="lib-banner-kicker">Banque d’exercices{current?.current ? ' · votre niveau en cours' : ''}</p>
          <h2 id="xs-banner-title">{current?.levelTitle ?? levelName(level)}</h2>
          <ul className="lib-banner-facts">
            <li><strong>{total}</strong> séries</li>
            <li><strong>{done}</strong> faites</li>
            {average !== null && <li><strong>{average} %</strong> de moyenne</li>}
            {toReview > 0 && <li><strong>{toReview}</strong> à revoir</li>}
            {models.length > 0 && <li><strong>{models.length}</strong> modèles d’épreuves</li>}
          </ul>
          {total > 0 && (
            <div className="lib-banner-progress" role="img" aria-label={`${done} séries faites sur ${total}`}>
              <span>{done ? `${Math.round((done / total) * 100)} % des séries déjà faites` : 'Aucune série faite pour l’instant : choisissez un type ci-dessous.'}</span>
              <i><b style={{ width: `${Math.max(2, (done / total) * 100)}%` }} /></i>
            </div>
          )}
        </div>
      </section>

      {overview.recommendations.length > 0 && (
        <section className="xs-section" aria-labelledby="xs-reco-title">
          <header className="xs-section-head">
            <span className="xs-section-icon" aria-hidden="true"><Sparkles size={18} /></span>
            <div><h2 id="xs-reco-title">Recommandé pour vous</h2><p>Choisi d’après vos derniers résultats et les propositions de votre professeur.</p></div>
          </header>
          <div className="xs-recos lc-stagger">
            {overview.recommendations.slice(0, 3).map((item) => <RecommendationCard key={`${item.reason}-${item.activityId}`} overview={overview} item={item} />)}
          </div>
        </section>
      )}

      {skills.length > 0 && (
        <section className="xs-section" aria-labelledby="xs-train-title">
          <header className="xs-section-head">
            <span className="xs-section-icon" aria-hidden="true"><Dumbbell size={18} /></span>
            <div><h2 id="xs-train-title">S’entraîner par compétence</h2><p>Une série dure de 6 à 12 minutes ; le corrigé s’affiche dès la remise.</p></div>
          </header>
          <div className="xs-groups">
            {practiceGroups.map((group) => {
              const views = skills.filter((view) => practiceGroupOf[view.skill] === group.id);
              if (!views.length) return null;
              return (
                <div key={group.id} className="xs-group">
                  <h3 className="xs-group-title">{group.label}<small>{group.hint}</small></h3>
                  <div className="xs-group-cards lc-stagger">{views.map((view) => <SkillCard key={view.skill} level={level} view={view} />)}</div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Une seule mention de non-affiliation par écran : celle de l'entrée certification quand elle est affichée. */}
      <MockExamsBlock token={token} level={level} certificates={certificates} affiliation={models.length === 0} />

      {models.length > 0 && (
        <section className="xs-cert" aria-labelledby="xs-cert-title">
          <NightDecor />
          <header className="xs-cert-head">
            <span className="xs-cert-icon" aria-hidden="true"><Award size={24} /></span>
            <div>
              <p className="xs-cert-kicker">Entrée distincte · niveau {level}</p>
              <h2 id="xs-cert-title">Préparer une certification <span className="xs-cert-format">(format de type Goethe-Zertifikat, telc, ÖSD)</span></h2>
              <p className="xs-cert-lead">{plural(models.length, 'modèle complet', 'modèles complets')} : Lesen, Hören, Schreiben et Sprechen, partie par partie, avec la durée, le barème et un seuil indicatif de {models[0].passPercent} % par épreuve.</p>
            </div>
            <span className="xs-cert-timer"><Timer size={15} aria-hidden="true" />Chronomètre facultatif</span>
          </header>
          <div className="xs-models lc-stagger">{models.map((model) => <ModelCard key={model.model} level={level} model={model} />)}</div>
          <CertificateEquivalences certificates={certificates} levelCode={level} variant="list" dark title={`Examens de niveau ${level}`} disclaimer="indicative" />
          <CertificationNotice dark>Format de type Goethe-Zertifikat, telc, ÖSD</CertificationNotice>
        </section>
      )}

      <Link className="xs-library-link" to={`/espace/bibliotheque?niveau=${level}`}>
        <span className="xs-library-icon" aria-hidden="true"><LibraryBig size={19} /></span>
        <span><strong>Les exercices de vos cours</strong><small>Leçons, exercices, missions et lexiques de chaque module restent dans la bibliothèque.</small></span>
        <ArrowRight size={17} aria-hidden="true" />
      </Link>
    </div>
  );
}
