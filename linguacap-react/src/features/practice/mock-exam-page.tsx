/**
 * Examen blanc d'un sujet (/espace/exercices/<niveau>/blancs/<clé>[?tentative=<id>], EVO-018, EVO-020) : présentation
 * (épreuves dans l'ordre du format, règle de réussite, règles du passage, format en bref, équivalences), épreuve en cours
 * (composants du passage : bandeau de temps, une partie à la fois, écoutes comptées, remise automatique), pause plein écran
 * entre deux épreuves, préparation de l'oral avec la feuille de tâches, puis résultat selon la règle du format, corrigé
 * question par question et productions (correction attendue ou auto-évaluation, décision Q8).
 * Décision Q6 : nom exact du format, « Sujet original LinguaKlar » et non-affiliation sur chaque écran, aucun logo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlarmClock, ArrowLeft, ArrowRight, Award, BookOpenCheck, CalendarClock, Check, CheckCircle2, CircleAlert, ClipboardCheck, Coffee, Flag, Headphones,
  Hourglass, ListChecks, LoaderCircle, LogOut, Mic, PenLine, Play, RotateCcw, ShieldCheck, Target, Timer, UserRound, Users,
} from 'lucide-react';
import { Badge, Dialog } from '../../components/ui';
import { CertificateEquivalences } from '../../components/CertificateEquivalences';
import { AudioPlayer, Callout, Card, Facts, ProgressRing, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  formatChip, MOCK_NAME, mockBlockHref, mockLimits, oralModeLabels, preparedCertificates, ruleSentence, ruleShort, statusLabels,
  type GradingSettings, type MockExam, type MockResult, type MockSectionState, type MockSubject,
} from '../../integration/blancs';
import { useLevelCertificates } from '../../integration/languages';
import { practiceLevelHref } from '../../integration/practice';
import type { QuestionReview } from '../../integration/v4';
import { LessonContent } from '../pilot/LessonContent';
import { CriterionControl } from '../pilot/exams-grading';
import { clock, TimedSectionRunner, useCountdown } from '../pilot/exams-passage';
import { ConsigneChoice, ConsigneLanguageProvider, useConsigneScope } from '../pilot/consignes';
import { countWords, ProductionText, passageSections, type ExamView } from '../pilot/exams-shared';
import { ReviewCard } from '../pilot/study-review';
import { EmptyScene } from '../pilot/learner-common';
import { errorText, minutesText, plural, PracticeError, usePractice } from './practice-common';
import {
  asExamView, FormatBrief, inOrder, isMockExam, MockMention, MockRuleCard, mockSectionIcons, mockSectionNames, resultSentence, sectionTone, useMockList,
} from './mock-common';
import '../pilot/learner-dashboard.css';
import '../pilot/exams.css';
import { useLiveSignal } from '../../integration/live';
import { AdSlot } from '../ads/ads';
import { examTarget } from '../../integration/feedback';
import { RatingPrompt } from '../feedback/ratings';
import { useFocusMode } from '../exchanges/focus';

const dayTime = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const timeOnly = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const shortDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

const RULES = [
  { icon: <Timer size={18} />, title: 'Chronomètre strict, tenu par le serveur', text: 'Il démarre avec l’épreuve et continue si vous fermez la page. À zéro, vos réponses enregistrées sont remises.' },
  { icon: <ListChecks size={18} />, title: 'Épreuves écrites enchaînées', text: `Pause de ${mockLimits.breakMinutes} minutes au plus entre deux épreuves écrites : ensuite, la suivante commence seule.` },
  { icon: <Mic size={18} />, title: 'Sprechen à la suite ou dans les 24 heures', text: 'Prévoyez un endroit calme et un micro. La préparation fait partie du temps de l’épreuve.' },
  { icon: <Headphones size={18} />, title: 'Deux écoutes par support', text: 'Chaque document sonore s’écoute deux fois au plus, sans retour en arrière.' },
  { icon: <BookOpenCheck size={18} />, title: 'Corrigé à la fin', text: `Le corrigé question par question s’affiche après la dernière épreuve. Nouvel essai du même sujet ${mockLimits.retryHours} heures après la remise.` },
];

const sectionsOf = (mock: MockExam) => inOrder(mock.sections, mock.format.order);
const prepKey = (attemptId: string) => `linguacap.mock-prep.${attemptId}`;
const prepDone = (attemptId: string) => { try { return window.sessionStorage.getItem(prepKey(attemptId)) === '1'; } catch { return false; } };
const keyNumber = (key: string) => Number(/(\d+)$/.exec(key)?.[1] ?? 0);

// ---------------------------------------------------------------------------------------------------------------------
// En-têtes
// ---------------------------------------------------------------------------------------------------------------------

function Hero({ level, title, format, chip, children }: { level: string; title: string; format: MockExam['format']; chip: string; children?: ReactNode }) {
  return (
    <header className="xs-model-hero mk-hero">
      <span className="xs-cert-icon" aria-hidden="true"><ClipboardCheck size={26} /></span>
      <div className="xs-model-hero-text">
        <p className="xs-cert-kicker">{MOCK_NAME} · {chip}</p>
        <h1>{title}</h1>
        <p className="xs-cert-format">{format.label} · sujet original LinguaKlar</p>
      </div>
      {children}
    </header>
  );
}

/** En-tête discret pendant l'examen (épreuve, pause, préparation) : nom de l'examen et du sujet. */
function SlimHead({ mock }: { mock: MockExam }) {
  return (
    <header className="mk-slimhead">
      <span className="mk-slimhead-icon" aria-hidden="true"><ClipboardCheck size={18} /></span>
      <div>
        <p>{MOCK_NAME} · {formatChip(mock.format, mock.levelCode)}</p>
        <h1>{mock.title}</h1>
      </div>
    </header>
  );
}

/** Étapes de l'examen : épreuves dans l'ordre du format, terminées, en cours, prête ou à venir. */
function SectionTrack({ sections, current }: { sections: MockSectionState[]; current?: string }) {
  return (
    <ol className="mk-track" aria-label="Épreuves de l’examen blanc">
      {sections.map((section) => {
        const Icon = mockSectionIcons[section.section];
        const state = section.status === 'done' ? (section.startedAt ? 'is-done' : 'is-skipped') : section.section === current ? 'is-current' : `is-${section.status}`;
        return (
          <li key={section.section} className={`${state} xs-tone-${sectionTone[section.section]}`} aria-current={section.section === current ? 'step' : undefined}>
            <span className="mk-track-dot" aria-hidden="true">{section.status === 'done' && section.startedAt ? <Check size={14} strokeWidth={3} /> : <Icon size={14} />}</span>
            <span lang="de">{mockSectionNames[section.section].de}</span>
            <small>{section.status === 'done' ? (section.startedAt ? 'Remise' : 'Non passée') : section.status === 'running' ? 'En cours' : section.status === 'ready' ? 'Prête' : `${section.minutes} min`}</small>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Présentation
// ---------------------------------------------------------------------------------------------------------------------

function StartDialog({ section, busy, onConfirm, onClose }: { section: { section: MockSectionState['section']; minutes: number; preparationMinutes?: number }; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  const name = mockSectionNames[section.section].de;
  return (
    <Dialog title={`Commencer l’épreuve ${name} ?`} onClose={onClose}>
      <div className="ev-confirm">
        <Callout tone="warning" title={`${minutesText(section.minutes)} à partir de maintenant`}>
          Le chronomètre ne s’arrête plus, même si vous fermez la page. À zéro, vos réponses enregistrées sont remises
          {section.section !== 'sprechen' ? ` ; les épreuves écrites suivantes s’enchaînent après ${mockLimits.breakMinutes} minutes de pause au plus.` : '.'}
        </Callout>
        <ul className="mk-checklist">
          <li><CheckCircle2 size={16} aria-hidden="true" /> Un endroit calme, sans dictionnaire ni traducteur.</li>
          <li><CheckCircle2 size={16} aria-hidden="true" /> {section.section === 'hoeren' || section.section === 'sprechen' ? 'Le son activé et un casque ou des écouteurs.' : 'De quoi tenir toute l’épreuve sans interruption.'}</li>
          {section.section === 'sprechen' && <li><CheckCircle2 size={16} aria-hidden="true" /> Un micro autorisé dans le navigateur.</li>}
        </ul>
        <div className="ev-confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Pas maintenant</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
            {busy ? <LoaderCircle size={17} className="ev-spin" aria-hidden="true" /> : <Timer size={17} aria-hidden="true" />} Démarrer le chronomètre
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function Overview({ level, subject, otherOpen, busy, certificates, onStart }: {
  level: string; subject: MockSubject; otherOpen: { title: string; href: string } | null; busy: boolean;
  certificates: ReturnType<typeof useLevelCertificates>; onStart: () => void;
}) {
  const sections = inOrder(subject.sections, subject.format.order);
  const first = sections[0];
  const last = subject.attempts.find((attempt) => attempt.status !== 'in_progress' && attempt.status !== 'abandoned');
  const retry = last?.retryAfter && Date.parse(last.retryAfter) > Date.now() ? last.retryAfter : null;
  const prepared = preparedCertificates(certificates, subject.format);
  const speaking = sections.find((section) => section.section === 'sprechen');
  return (
    <div className="mk-overview">
      {subject.partsSeen > 0 && (
        <Callout tone="info" title="Déjà travaillé en partie">
          Vous avez déjà fait {plural(subject.partsSeen, 'partie', 'parties')} de ce modèle dans l’espace exercices : le résultat sera moins représentatif.
        </Callout>
      )}
      <Card className="mk-sections-card" title="Les épreuves, dans l’ordre" icon={<ClipboardCheck size={18} />}
        description={`Réussite : ${ruleSentence(subject.format, subject.sections)}.`}>
        <ol className="mk-sections lc-stagger">
          {sections.map((section, index) => {
            const Icon = mockSectionIcons[section.section];
            const skills = subject.format.skills.filter((skill) => skill.section === section.section);
            return (
              <li key={section.section} className={`mk-section xs-tone-${sectionTone[section.section]}`}>
                <span className="mk-section-num" aria-hidden="true">{index + 1}</span>
                <span className="xs-tile is-sm" aria-hidden="true"><Icon size={16} /></span>
                <span className="mk-section-name">
                  <strong lang="de">{mockSectionNames[section.section].de}</strong>
                  <small>{skills.length > 1 ? <span lang="de">{skills.map((skill) => skill.label).join(' · ')}</span> : mockSectionNames[section.section].fr}</small>
                </span>
                <dl className="mk-section-meta">
                  <div><dt>Durée</dt><dd>{minutesText(section.minutes)}</dd></div>
                  <div><dt>Points</dt><dd>{section.maxPoints}</dd></div>
                  {section.preparationMinutes ? <div><dt>Préparation</dt><dd>{section.preparationMinutes} min</dd></div> : section.parts ? <div><dt>Parties</dt><dd>{section.parts}</dd></div> : null}
                </dl>
              </li>
            );
          })}
        </ol>
        <div className="mk-start">
          {otherOpen ? (
            <Callout tone="warning" title="Un autre examen blanc est en cours">
              Terminez ou abandonnez « {otherOpen.title} » avant d’en commencer un autre. <Link className="text-link" to={otherOpen.href}>Reprendre cet examen</Link>
            </Callout>
          ) : retry ? (
            <p className="mk-start-note"><CalendarClock size={16} aria-hidden="true" /> Ce sujet se repasse {mockLimits.retryHours} heures après la remise : à partir du {dayTime.format(new Date(retry))}.</p>
          ) : (
            <p className="mk-start-note"><AlarmClock size={16} aria-hidden="true" /> Prévoyez {minutesText(subject.writtenMinutes ?? subject.totalMinutes)} d’affilée pour l’écrit{speaking ? `, puis ${minutesText(speaking.minutes)} pour l’oral, à la suite ou dans les 24 heures` : ''}.</p>
          )}
          <button type="button" className="btn btn-primary btn-lg mk-start-btn" disabled={busy || Boolean(otherOpen) || Boolean(retry)} onClick={onStart}>
            {busy ? <LoaderCircle size={18} className="ev-spin" aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            <span>Commencer <span lang="de">{mockSectionNames[first.section].de}</span> · {minutesText(first.minutes)}</span>
          </button>
        </div>
      </Card>

      <Card className="ev-rules mk-rules" title="Conditions de l’examen" icon={<ShieldCheck size={18} />}>
        <ul className="ev-tips lc-stagger">
          {RULES.map((rule) => (
            <li key={rule.title}><span className="ev-icon-tile is-brand" aria-hidden="true">{rule.icon}</span><div><strong>{rule.title}</strong><small>{rule.text}</small></div></li>
          ))}
          {subject.format.oral.mode !== 'solo' && (
            <li><span className="ev-icon-tile is-accent" aria-hidden="true"><Users size={18} /></span><div><strong>Oral {oralModeLabels[subject.format.oral.mode]}</strong>
              <small>Les répliques du partenaire sont des sons de synthèse : écoutez-les, puis enregistrez votre réponse partie par partie.</small></div></li>
          )}
        </ul>
      </Card>

      <FormatBrief format={subject.format} sections={subject.sections} />
      {prepared.length > 0 && (
        <CertificateEquivalences certificates={prepared} levelCode={level.toUpperCase()} variant="list" title={`Certificats de niveau ${level.toUpperCase()} préparés par ce format`} disclaimer="indicative" />
      )}
    </div>
  );
}

/** Tentatives passées du sujet, avec leur résultat. */
function History({ level, subject }: { level: string; subject: MockSubject }) {
  const done = subject.attempts.filter((attempt) => attempt.status !== 'in_progress');
  if (!done.length) return null;
  return (
    <Card flush title="Vos tentatives" icon={<RotateCcw size={18} />} description={plural(done.length, 'tentative', 'tentatives')}>
      <ul className="kit-list">
        {done.map((attempt) => (
          <li key={attempt.id}>
            <Link className="kit-list-item" to={`${practiceLevelHref(level)}/blancs/${encodeURIComponent(subject.key)}?tentative=${encodeURIComponent(attempt.id)}`}>
              <span className="kit-list-main">
                <strong>{dayTime.format(new Date(attempt.submittedAt ?? attempt.startedAt))}</strong>
                <small>{attempt.result ? resultSentence(attempt.result, subject.format) : statusLabels[attempt.status]}</small>
              </span>
              <span className="kit-list-end">
                {attempt.status === 'abandoned' ? <Badge tone="neutral">Abandonné</Badge> : attempt.status === 'submitted' ? <Badge tone="amber">En attente</Badge>
                  : attempt.result?.passed ? <Badge tone="green">Réussi</Badge> : attempt.result?.passed === false ? <Badge tone="amber">À retravailler</Badge> : <Badge tone="blue">Corrigé</Badge>}
                <ArrowRight size={16} aria-hidden="true" className="xs-chevron" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Pause et préparation de l'oral
// ---------------------------------------------------------------------------------------------------------------------

function BreakScreen({ mock, busy, onStart, onReload }: { mock: MockExam; busy: boolean; onStart: (section: MockSectionState) => void; onReload: () => void }) {
  const sections = sectionsOf(mock);
  const next = sections.find((section) => section.status === 'ready');
  const done = [...sections].reverse().find((section) => section.status === 'done' && section.startedAt);
  const speaking = next?.section === 'sprechen';
  const startBy = next?.startBy ?? null;
  const left = useCountdown(startBy);
  const total = (speaking ? mockLimits.speakingWindowHours * 60 : mockLimits.breakMinutes) * 60;
  // Fin de la pause : l'épreuve écrite suivante commence seule ; l'écran se recharge pour l'afficher.
  const reload = useRef(onReload);
  useEffect(() => { reload.current = onReload; });
  useEffect(() => {
    if (!startBy || speaking) return undefined;
    const id = window.setTimeout(() => reload.current(), Math.max(0, Date.parse(startBy) - Date.now() + 1500));
    return () => window.clearTimeout(id);
  }, [startBy, speaking]);
  if (!next) return null;
  const name = mockSectionNames[next.section].de;
  return (
    <section className="mk-break lc-enter" aria-labelledby="mk-break-title">
      <span className="mk-break-icon" aria-hidden="true">{speaking ? <Mic size={26} /> : <Coffee size={26} />}</span>
      {done && <p className="mk-break-done"><CheckCircle2 size={16} aria-hidden="true" /> <span>Épreuve <span lang="de">{mockSectionNames[done.section].de}</span> remise</span></p>}
      <h2 id="mk-break-title">{speaking ? 'Dernière épreuve : l’oral' : 'Pause'}</h2>
      {speaking ? (
        <p className="mk-break-lead">Passez <span lang="de">Sprechen</span> à la suite ou dans les 24 heures{startBy ? `, avant le ${dayTime.format(new Date(startBy))}` : ''}. Il dure {minutesText(next.minutes)}{next.preparationMinutes ? `, dont ${next.preparationMinutes} minutes de préparation` : ''}.</p>
      ) : (
        <p className="mk-break-lead">Respirez, buvez un verre d’eau. <span lang="de">{name}</span> ({minutesText(next.minutes)}) commence seule à la fin du compte à rebours, ou dès que vous êtes prêt.</p>
      )}
      <div className="mk-break-clock" role="timer" aria-label={speaking ? `Sprechen à commencer dans les ${Math.max(0, Math.floor(left / 3600))} heures` : `Début de ${name} dans ${Math.max(0, Math.floor(left / 60))} minutes`}>
        <ProgressRing value={startBy ? Math.max(0, Math.min(100, (left / total) * 100)) : 100} size={168} stroke={9} color="var(--brand)">
          <span className="mk-break-time">{speaking ? `${Math.max(0, Math.floor(left / 3600))} h ${String(Math.max(0, Math.floor((left % 3600) / 60))).padStart(2, '0')}` : clock(left)}<small>{speaking ? 'pour commencer' : 'avant le départ'}</small></span>
        </ProgressRing>
      </div>
      <SectionTrack sections={sections} current={next.section} />
      <div className="mk-break-actions">
        <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => onStart(next)}>
          {busy ? <LoaderCircle size={18} className="ev-spin" aria-hidden="true" /> : <Play size={18} aria-hidden="true" />} <span>Commencer <span lang="de">{name}</span> maintenant</span>
        </button>
        {speaking && <Link className="btn btn-ghost" to={mockBlockHref(mock.levelCode)}>Plus tard</Link>}
      </div>
      {speaking && <p className="mk-break-note"><CalendarClock size={15} aria-hidden="true" /> Sans enregistrement dans les 24 heures, l’oral compte pour 0 point et l’examen est remis.</p>}
    </section>
  );
}

function PrepScreen({ mock, section, onReady }: { mock: MockExam; section: MockSectionState; onReady: () => void }) {
  const end = section.startedAt ? new Date(Date.parse(section.startedAt) + section.preparationMinutes * 60_000).toISOString() : null;
  const left = useCountdown(end);
  const total = Math.max(1, section.preparationMinutes * 60);
  const parts = mock.definition.parts.filter((part) => part.section === 'sprechen');
  const notesKey = `linguacap.mock-notes.${mock.id}`;
  const [notes, setNotes] = useState(() => { try { return window.sessionStorage.getItem(notesKey) ?? ''; } catch { return ''; } });
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; });
  useEffect(() => { if (end && left <= 0) ready.current(); }, [end, left]);
  return (
    <section className="mk-prep lc-enter" aria-labelledby="mk-prep-title">
      <div className="mk-prep-head">
        <ProgressRing value={(left / total) * 100} size={92} stroke={7} color="var(--brand)" label={`Préparation : ${Math.max(0, Math.ceil(left / 60))} minutes restantes`}>
          <span className="mk-prep-time" role="timer">{clock(left)}</span>
        </ProgressRing>
        <div>
          <p className="mk-kicker"><span lang="de">Sprechen</span> · préparation</p>
          <h2 id="mk-prep-title">Préparez l’oral</h2>
          <p>Lisez les tâches et notez des mots-clés. L’enregistrement s’ouvre à la fin de la préparation, ou dès que vous êtes prêt ; le temps de l’épreuve continue.</p>
        </div>
      </div>
      <ol className="mk-tasks">
        {parts.map((part) => (
          <li key={part.id}>
            <p className="mk-task-kicker" lang="de">Teil {part.teil}</p>
            <h3 lang="de">{part.title}</h3>
            <LessonContent text={part.instructions} compact />
          </li>
        ))}
      </ol>
      <label className="mk-notes">Vos notes <small>(gardées sur cet appareil, jamais envoyées)</small>
        <textarea rows={4} value={notes} lang="de" placeholder="Mots-clés, idées, questions à poser…"
          onChange={(event) => { setNotes(event.target.value); try { window.sessionStorage.setItem(notesKey, event.target.value); } catch { /* stockage indisponible */ } }} />
      </label>
      <button type="button" className="btn btn-primary btn-lg mk-prep-go" onClick={onReady}><Mic size={18} aria-hidden="true" /> Je suis prêt : commencer l’enregistrement</button>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Résultat
// ---------------------------------------------------------------------------------------------------------------------

function Verdict({ mock, result }: { mock: MockExam; result: MockResult }) {
  const pending = mock.status === 'submitted';
  const tone = mock.status === 'abandoned' ? 'is-neutral' : pending ? 'is-pending' : result.passed === false ? 'is-low' : result.passed ? 'is-pass' : 'is-neutral';
  const title = mock.status === 'abandoned' ? 'Examen blanc abandonné'
    : pending ? 'Parties fermées corrigées, productions en attente'
      : result.passed ? 'Réussi selon la règle du format' : result.passed === false ? 'Seuil non atteint : à retravailler' : 'Examen blanc corrigé';
  const Icon = mock.status === 'abandoned' ? LogOut : pending ? Hourglass : result.passed ? Award : result.passed === false ? Target : CheckCircle2;
  return (
    <section className={`mk-verdict ${tone} lc-enter`} aria-labelledby="mk-verdict-title">
      <ProgressRing value={result.percent} size={96} stroke={8} color={result.passed === false ? 'var(--warning)' : result.passed ? 'var(--brand)' : 'var(--ink-2)'} label={`${result.percent} % des points`}>
        <span className="mk-verdict-percent">{result.percent}<small>%</small></span>
      </ProgressRing>
      <div className="mk-verdict-text">
        <p className="mk-verdict-kicker"><Icon size={15} aria-hidden="true" /> {mock.submittedAt ? `Remis le ${dayTime.format(new Date(mock.submittedAt))}` : 'Examen blanc'}</p>
        <h2 id="mk-verdict-title">{title}</h2>
        <p>{mock.status === 'abandoned' ? 'Le corrigé des épreuves remises reste disponible ci-dessous.' : resultSentence(result, mock.format)}</p>
        <span className="mk-verdict-badges">
          {mock.selfAssessed && <Badge tone="violet">Estimation personnelle</Badge>}
          {mock.grading && mock.grading.graderRole !== 'self' && <Badge tone="blue"><UserRound size={12} aria-hidden="true" /> Corrigé par {mock.grading.graderRole === 'teacher' ? 'votre professeur' : mock.grading.graderRole === 'reviewer' ? 'votre correcteur' : 'l’équipe LinguaKlar'}</Badge>}
          {mock.source === 'model' && <Badge tone="neutral">Modèle LinguaKlar</Badge>}
        </span>
      </div>
    </section>
  );
}

/** Grille d'auto-évaluation des productions (élève sans correcteur, ou réglage du professeur). */
function SelfAssessment({ token, mock, onDone }: { token: string; mock: MockExam; onDone: (mock: MockExam) => void }) {
  const toast = useToast();
  const productions = mock.definition.parts.filter((part) => (part.mode === 'written' ? Boolean(mock.texts[part.id]?.trim())
    : part.mode === 'oral' ? mock.recordings.some((item) => item.partId === part.id) : false));
  const [points, setPoints] = useState<Record<string, Record<string, number | null>>>({});
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [proposed, setProposed] = useState(false);
  useEffect(() => {
    let active = true;
    requestApi<GradingSettings>(`/assessments/grading-settings/${encodeURIComponent(mock.learnerId)}`, token)
      .then((settings) => { if (active) setProposed(settings.selfAssessPractice); }, () => undefined);
    return () => { active = false; };
  }, [mock.learnerId, token]);
  const filled = (partId: string, criteria: { id: string }[]) => criteria.every((criterion) => typeof points[partId]?.[criterion.id] === 'number');

  async function submit() {
    if (productions.some((part) => !filled(part.id, part.criteria))) { setMissing(true); setError('Notez chaque critère de chaque production.'); return; }
    setBusy(true);
    setError('');
    try {
      const view = await requestApi<MockExam>(`/assessments/mock-exams/${encodeURIComponent(mock.id)}/self-assessment`, token, {
        method: 'POST', body: { parts: productions.map((part) => ({ partId: part.id, criteria: Object.fromEntries(part.criteria.map((criterion) => [criterion.id, Number(points[part.id]?.[criterion.id] ?? 0)])) })) },
      });
      toast('Auto-évaluation enregistrée : estimation personnelle.');
      onDone(view);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mk-self" title="Auto-évaluez vos productions" icon={<PenLine size={18} />}
      description="Relisez ou réécoutez chaque production et notez-la sur sa grille : le résultat sera marqué « estimation personnelle ».">
      {proposed && <p className="mk-self-note"><UserRound size={15} aria-hidden="true" /> Votre professeur vous propose de vous auto-évaluer sur l’entraînement.</p>}
      {productions.map((part) => {
        const recording = mock.recordings.find((item) => item.partId === part.id);
        const subtotal = part.criteria.reduce((sum, criterion) => sum + (points[part.id]?.[criterion.id] ?? 0), 0);
        return (
          <section key={part.id} className="mk-self-part" aria-labelledby={`mk-self-${part.id}`}>
            <header><p className="mk-kicker" lang="de">{part.section ? mockSectionNames[part.section].de : ''}{part.teil ? ` · Teil ${part.teil}` : ''}</p><h3 id={`mk-self-${part.id}`} lang="de">{part.title}</h3></header>
            {part.mode === 'written'
              ? <article className="ev-paper"><header><PenLine size={15} aria-hidden="true" /> Votre texte<span>{plural(countWords(mock.texts[part.id] ?? ''), 'mot', 'mots')}</span></header><ProductionText text={mock.texts[part.id] ?? ''} /></article>
              : recording?.url ? <AudioPlayer src={recording.url} title={`Votre enregistrement · ${part.title}`} /> : null}
            <fieldset className="ev-rubric" disabled={busy}>
              <legend>Grille</legend>
              {part.criteria.map((criterion) => (
                <CriterionControl key={criterion.id} id={`self-${part.id}-${criterion.id}`} name={`${part.id}:${criterion.id}`} label={criterion.label} max={criterion.maxPoints}
                  value={points[part.id]?.[criterion.id] ?? null} missing={missing}
                  onChange={(value) => setPoints((current) => ({ ...current, [part.id]: { ...current[part.id], [criterion.id]: value } }))} />
              ))}
              <div className="ev-rubric-total"><span>Sous-total</span><strong>{subtotal} / {part.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0)}</strong></div>
            </fieldset>
          </section>
        );
      })}
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      <button type="button" className="btn btn-primary mk-self-submit" disabled={busy} onClick={() => void submit()}>
        {busy ? <LoaderCircle size={17} className="ev-spin" aria-hidden="true" /> : <Check size={17} aria-hidden="true" />} Enregistrer mon estimation
      </button>
    </Card>
  );
}

/** Corrigé question par question, replié par épreuve (parties fermées des épreuves passées). */
function Correction({ mock }: { mock: MockExam }) {
  const review = mock.review ?? {};
  const sections = sectionsOf(mock).filter((section) => mock.definition.parts.some((part) => part.section === section.section && part.mode === 'closed' && review[part.id]?.length));
  if (!sections.length) return null;
  return (
    <Card className="mk-correction" title="Corrigé question par question" icon={<BookOpenCheck size={18} />} description="Votre réponse, la réponse attendue et l’explication, épreuve par épreuve.">
      {sections.map((section) => {
        const parts = mock.definition.parts.filter((part) => part.section === section.section && part.mode === 'closed' && review[part.id]?.length);
        const items = parts.flatMap((part) => review[part.id] ?? []);
        const right = items.filter((item) => item.status === 'correct').length;
        const Icon = mockSectionIcons[section.section];
        return (
          <details key={section.section} className={`mk-review xs-tone-${sectionTone[section.section]}`}>
            <summary>
              <span className="xs-tile is-sm" aria-hidden="true"><Icon size={15} /></span>
              <span><strong lang="de">{mockSectionNames[section.section].de}</strong><small>{right}/{items.length} réponses justes</small></span>
            </summary>
            <div className="mk-review-body">
              {parts.map((part) => (
                <section key={part.id} className="mk-review-part" aria-label={part.title}>
                  <p className="mk-kicker" lang="de">Teil {part.teil} · {part.title}</p>
                  <div className="sx-review-list">
                    {(review[part.id] as QuestionReview[]).map((item, index) => <ReviewCard key={item.id} review={item} index={index} />)}
                  </div>
                </section>
              ))}
            </div>
          </details>
        );
      })}
    </Card>
  );
}

function ResultView({ token, mock, subject, onMock }: { token: string; mock: MockExam; subject: MockSubject | undefined; onMock: (mock: MockExam) => void }) {
  const navigate = useNavigate();
  const result = mock.result;
  if (!result) return <Callout tone="info" title="Résultat en préparation">Rechargez la page dans un instant.</Callout>;
  const retry = mock.retryAfter && Date.parse(mock.retryAfter) > Date.now() ? mock.retryAfter : null;
  const comments = Object.entries(mock.grading?.parts ?? {}).filter(([, value]) => value.comment?.trim());
  const pendingWith = mock.status === 'submitted' && !mock.canSelfAssess;
  return (
    <div className="mk-result">
      <Verdict mock={mock} result={result} />
      {pendingWith && (
        <Callout tone="info" title="Productions en attente de correction">
          {mock.grader === 'reviewer' ? 'Votre correcteur' : 'Votre professeur'} corrige vos productions écrites et orales sur leur grille. Le résultat complet s’affichera ici ; le corrigé des parties fermées est déjà disponible.
        </Callout>
      )}
      {mock.canSelfAssess && <SelfAssessment token={token} mock={mock} onDone={onMock} />}
      <MockRuleCard mock={mock} result={result} />
      {mock.grading && mock.grading.graderRole !== 'self' && (mock.grading.feedback || comments.length > 0) && (
        <Card className="mk-feedback" title="Retour sur vos productions" icon={<UserRound size={18} />}>
          {mock.grading.feedback && <p className="mk-feedback-main">{mock.grading.feedback}</p>}
          {comments.length > 0 && (
            <ul className="mk-feedback-list">
              {comments.map(([partId, value]) => {
                const part = mock.definition.parts.find((item) => item.id === partId);
                return <li key={partId}><strong lang="de">{part ? `${part.section ? mockSectionNames[part.section].de : ''} · ${part.title}` : 'Production'}</strong><span translate="no">{value.comment}</span></li>;
              })}
            </ul>
          )}
        </Card>
      )}
      <Correction mock={mock} />
      <div className="mk-result-actions">
        {retry
          ? <button type="button" className="btn btn-outline" disabled><CalendarClock size={17} aria-hidden="true" /> Refaire plus tard · à partir du {shortDay.format(new Date(retry))} à {timeOnly.format(new Date(retry))}</button>
          : <button type="button" className="btn btn-primary" onClick={() => navigate(`${practiceLevelHref(mock.levelCode)}/blancs/${encodeURIComponent(mock.subjectKey)}`)}><RotateCcw size={17} aria-hidden="true" /> Refaire ce sujet</button>}
        <Link className="btn btn-soft" to={practiceLevelHref(mock.levelCode)}><Flag size={17} aria-hidden="true" /> Voir les exercices à revoir</Link>
        <Link className="btn btn-ghost" to={mockBlockHref(mock.levelCode)}>Autres examens blancs <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      {/* Examen blanc remis : invitation discrète à noter le sujet (EVO-091). */}
      <RatingPrompt token={token} target={examTarget(`blanc-${mock.subjectKey}`, mock.title, mock.levelCode)} />
      {subject && <History level={mock.levelCode} subject={subject} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------------------------------

export function MockExamPage({ token }: { token: string }) {
  const { level = '', key = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const requested = params.get('tentative');
  const { list, error: listError, reload: reloadList } = useMockList(token, level);
  const { overview } = usePractice(token, level);
  const certificates = useLevelCertificates(token, overview?.languageId, level.toUpperCase());
  const subject = list?.formats.flatMap((group) => group.subjects).find((item) => item.key === key);
  const openHere = list?.open && list.open.subjectKey === key ? list.open.id : null;
  const attemptId = requested ?? openHere;
  const [mock, setMock] = useState<MockExam | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [abandoning, setAbandoning] = useState(false);
  const [version, setVersion] = useState(0);
  const [prepReady, setPrepReady] = useState(false);
  const shownId = useRef<string | null>(null);
  const readVersion = useRef(0);
  shownId.current = mock?.id ?? null;
  // Langue des consignes (EVO-128) : choix propre aux examens blancs du niveau, sinon profil ou défaut du niveau.
  const consigne = useConsigneScope(token, level ? `mock-${level.toLowerCase()}` : null, level);

  useEffect(() => {
    if (!attemptId) { setMock(null); return undefined; }
    // Tentative créée par « Commencer » puis retrouvée dans la liste : déjà affichée, pas de relecture (sa réponse, partie
    // avant le premier enregistrement, effacerait un choix fait entre-temps). Une relecture demandée (version) repart.
    if (attemptId === shownId.current && readVersion.current === version) return undefined;
    readVersion.current = version;
    let active = true;
    requestApi<MockExam>(`/assessments/mock-exams/${encodeURIComponent(attemptId)}`, token).then(
      (view) => { if (active) { setMock(view); setError(''); } },
      (failure: unknown) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [attemptId, token, version]);
  useEffect(() => { if (mock) setPrepReady(prepDone(mock.id)); }, [mock?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // EVO-080 : copie remise attendant sa correction : le résultat s'affiche en direct (jamais pendant que l'élève compose).
  useLiveSignal(['results', 'learner'], () => setVersion((value) => value + 1),
    { enabled: mock?.status === 'submitted' || mock?.status === 'graded', minGapMs: 1500 });
  // EVO-146 : examen blanc en cours, écran concentré.
  useFocusMode('examen', mock?.status === 'in_progress');

  const reload = useCallback(() => { setVersion((value) => value + 1); reloadList(); }, [reloadList]);
  // Fin de l'examen : l'adresse garde la tentative (résultat retrouvé au rechargement).
  const show = useCallback((view: MockExam) => {
    setMock(view);
    if (view.status !== 'in_progress' && !requested) setParams({ tentative: view.id }, { replace: true });
  }, [requested, setParams]);

  const onExam = useCallback((view: ExamView) => {
    setMock((current) => (isMockExam(view) ? view : current && { ...current, answers: view.answers, texts: view.texts, recordings: view.recordings }));
  }, []);
  const onClosed = useCallback((view: ExamView, expired: boolean) => {
    if (!isMockExam(view)) { reload(); return; }
    show(view);
    reloadList();
    toast(view.status !== 'in_progress' ? 'Examen blanc remis : voici votre résultat et le corrigé.'
      : expired ? 'Temps écoulé : l’épreuve est remise.' : 'Épreuve remise.', expired ? 'warning' : 'success');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [reload, reloadList, show, toast]);

  async function startSection(attempt: MockExam, section: string) {
    const view = await requestApi<MockExam>(`/assessments/mock-exams/${encodeURIComponent(attempt.id)}/sections/${section}/start`, token, { method: 'POST' });
    setMock(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function begin() {
    if (!subject) return;
    setBusy(true);
    setError('');
    try {
      const source = subject.source;
      const number = source === 'model' ? subject.model ?? keyNumber(subject.key) : subject.number ?? keyNumber(subject.key);
      const created = mock?.status === 'in_progress' ? mock
        : await requestApi<MockExam>('/assessments/mock-exams', token, { method: 'POST', body: { levelCode: level.toUpperCase(), source, number } });
      const first = sectionsOf(created).find((section) => section.status === 'ready');
      if (first) await startSection(created, first.section);
      else setMock(created);
      setStarting(false);
      reloadList();
    } catch (failure) {
      setStarting(false);
      setError(errorText(failure));
      reloadList();
    } finally {
      setBusy(false);
    }
  }

  async function startNext(section: MockSectionState) {
    if (!mock) return;
    setBusy(true);
    setError('');
    try { await startSection(mock, section.section); } catch (failure) { setError(errorText(failure)); reload(); } finally { setBusy(false); }
  }

  async function abandon() {
    if (!mock) return;
    setBusy(true);
    try {
      const view = await requestApi<MockExam>(`/assessments/mock-exams/${encodeURIComponent(mock.id)}/abandon`, token, { method: 'POST' });
      setAbandoning(false);
      show(view);
      reloadList();
      toast('Examen blanc abandonné : le corrigé des épreuves remises est disponible.', 'warning');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const levelCode = level.toUpperCase();
  const back = <Link className="study-back xs-back" to={mockBlockHref(level)}><ArrowLeft size={16} aria-hidden="true" /> Examens blancs · {levelCode}</Link>;
  const errorBox = error ? <div role="alert"><Callout tone="warning" title="Une action n’a pas abouti">{error}</Callout></div> : null;
  const running = mock?.status === 'in_progress' ? sectionsOf(mock).find((section) => section.status === 'running') : undefined;
  const examView = useMemo(() => (mock ? asExamView(mock) : null), [mock]);

  if (!list && !mock) {
    return <div className="xs-page lc-enter">{back}{listError ? <PracticeError message={listError} onRetry={reloadList} title="Examens blancs indisponibles" /> : <><SkeletonCard lines={3} label="Chargement de l’examen blanc…" /><SkeletonCard lines={6} /></>}</div>;
  }
  if (!subject && !mock) {
    if (attemptId && !error) return <div className="xs-page lc-enter">{back}<SkeletonCard lines={4} label="Chargement de la tentative…" /></div>;
    return (
      <div className="xs-page lc-enter">{back}
        <Card><EmptyScene art="books" title="Sujet introuvable" description={`Cet examen blanc n’est pas proposé au niveau ${levelCode}.`}
          action={<Link className="btn btn-soft btn-sm" to={mockBlockHref(level)}>Voir les examens blancs</Link>} /></Card>
      </div>
    );
  }
  if (attemptId && !mock) {
    return <div className="xs-page lc-enter">{back}{error ? <PracticeError message={error} onRetry={reload} title="Examen blanc indisponible" /> : <SkeletonCard lines={5} label="Chargement de la tentative…" />}</div>;
  }

  const format = mock?.format ?? subject?.format;
  const title = mock?.title ?? subject?.title ?? '';
  if (!format) return null;
  const chip = formatChip(format, levelCode);

  // Épreuve en cours : préparation de l'oral, puis l'épreuve (composants du passage).
  if (mock && examView && mock.status === 'in_progress' && running) {
    const prepEnd = running.startedAt ? Date.parse(running.startedAt) + running.preparationMinutes * 60_000 : 0;
    const preparing = running.section === 'sprechen' && running.preparationMinutes > 0 && Date.now() < prepEnd && !prepReady;
    const section = passageSections(examView).find((item) => item.section === running.section);
    return (
      <div className="xs-page mk-page is-running">
        <SlimHead mock={mock} />
        {errorBox}
        {preparing ? (
          <PrepScreen mock={mock} section={running} onReady={() => { try { window.sessionStorage.setItem(prepKey(mock.id), '1'); } catch { /* stockage indisponible */ } setPrepReady(true); }} />
        ) : section ? (
          <>
            <ConsigneChoice state={consigne} label="cet examen blanc" />
            <ConsigneLanguageProvider language={consigne.language}>
              <TimedSectionRunner key={`${running.section}-${running.deadline}`} token={token} exam={examView} section={section} mock
                examLabel={`${MOCK_NAME} ${chip}`} onExam={onExam} onClosed={onClosed} onReload={reload}
                asideExtra={<button type="button" className="btn btn-ghost btn-sm mk-abandon" onClick={() => setAbandoning(true)}><LogOut size={15} aria-hidden="true" /> Abandonner l’examen blanc</button>} />
            </ConsigneLanguageProvider>
          </>
        ) : null}
        <MockMention format={format} />
        {abandoning && <AbandonDialog busy={busy} onConfirm={() => void abandon()} onClose={() => setAbandoning(false)} />}
      </div>
    );
  }

  // Entre deux épreuves : pause plein écran (ou oral à passer dans les 24 heures).
  if (mock && mock.status === 'in_progress' && sectionsOf(mock).some((section) => section.startedAt)) {
    return (
      <div className="xs-page mk-page is-break">
        <SlimHead mock={mock} />
        {errorBox}
        <BreakScreen mock={mock} busy={busy} onStart={(section) => void startNext(section)} onReload={reload} />
        <div className="mk-break-foot">
          <button type="button" className="btn btn-ghost btn-sm mk-abandon" onClick={() => setAbandoning(true)}><LogOut size={15} aria-hidden="true" /> Abandonner l’examen blanc</button>
        </div>
        <MockMention format={format} />
        {abandoning && <AbandonDialog busy={busy} onConfirm={() => void abandon()} onClose={() => setAbandoning(false)} />}
      </div>
    );
  }

  const facts = subject ? [
    { label: 'Durée totale', value: minutesText(subject.totalMinutes) },
    { label: 'Épreuves', value: subject.sections.length },
    { label: 'Réussite', value: ruleShort(subject.format, subject.sections) },
    { label: 'Oral', value: `${oralModeLabels[subject.format.oral.mode].replace(/^en /, '')}${subject.format.oral.preparationMinutes ? ` · ${subject.format.oral.preparationMinutes} min de prép.` : ''}` },
  ] : [];

  // Résultat d'une tentative terminée.
  if (mock && mock.status !== 'in_progress') {
    return (
      <div className="xs-page mk-page lc-enter">
        {back}
        <Hero level={level} title={title} format={format} chip={chip} />
        {errorBox}
        <ResultView token={token} mock={mock} subject={subject} onMock={(view) => { setMock(view); reloadList(); }} />
        {mock.status === 'graded' && <AdSlot placement="examens" />}
        <MockMention format={format} />
      </div>
    );
  }

  // Présentation du sujet (tentative créée mais pas commencée comprise).
  const otherOpen = list?.open && list.open.subjectKey !== key
    ? { title: list.open.title, href: `${practiceLevelHref(list.open.levelCode)}/blancs/${encodeURIComponent(list.open.subjectKey)}` } : null;
  const first = subject ? inOrder(subject.sections, subject.format.order)[0] : undefined;
  return (
    <div className="xs-page mk-page lc-enter">
      {back}
      <Hero level={level} title={title} format={format} chip={chip}>
        <div className="mk-hero-facts"><Facts items={facts} /></div>
      </Hero>
      {errorBox}
      {subject && (
        <>
          <Overview level={level} subject={subject} otherOpen={otherOpen} busy={busy} certificates={certificates} onStart={() => setStarting(true)} />
          <History level={level} subject={subject} />
        </>
      )}
      <MockMention format={format} />
      {starting && first && <StartDialog section={first} busy={busy} onConfirm={() => void begin()} onClose={() => setStarting(false)} />}
    </div>
  );
}

function AbandonDialog({ busy, onConfirm, onClose }: { busy: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog title="Abandonner l’examen blanc ?" onClose={onClose}>
      <div className="ev-confirm">
        <Callout tone="warning" title="L’épreuve en cours est remise telle quelle">
          Les épreuves suivantes ne seront pas passées. Vous verrez le corrigé des épreuves remises ; ce sujet pourra être repris depuis le début.
        </Callout>
        <div className="ev-confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Continuer l’examen</button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={onConfirm}>
            {busy ? <LoaderCircle size={17} className="ev-spin" aria-hidden="true" /> : <CircleAlert size={17} aria-hidden="true" />} Abandonner
          </button>
        </div>
      </div>
    </Dialog>
  );
}
