/**
 * Éléments partagés des examens blancs (EVO-018, EVO-020) : lecture de la liste des sujets d'un niveau, épreuves dans
 * l'ordre du format (pastilles, icônes), fiche « Le format en bref », mention de non-affiliation (décision Q6), phrase du
 * résultat selon la règle du format, et adaptation d'une tentative à la forme des examens (composants du passage).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Award, BookOpenText, Check, Headphones, Hourglass, Info, Mic, PenLine, Target, type LucideIcon } from 'lucide-react';
import { Card } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  formatMention, oralModeLabels, ruleSentence, type MockExam, type MockExamList, type MockFormat, type MockResult, type MockSubjectSection,
} from '../../integration/blancs';
import type { CertificationSection } from '../../integration/practice';
import type { ExamPart, ExamView, Score } from '../pilot/exams-shared';
import { errorText, minutesText } from './practice-common';
import './blancs.css';
import { useLiveTick } from '../../integration/live';

export const mockSectionIcons: Record<CertificationSection, LucideIcon> = { lesen: BookOpenText, hoeren: Headphones, schreiben: PenLine, sprechen: Mic };
export const mockSectionNames: Record<CertificationSection, { de: string; fr: string }> = {
  lesen: { de: 'Lesen', fr: 'Compréhension écrite' }, hoeren: { de: 'Hören', fr: 'Compréhension orale' },
  schreiben: { de: 'Schreiben', fr: 'Production écrite' }, sprechen: { de: 'Sprechen', fr: 'Production orale' },
};
/** Couleur d'une épreuve (classes `.xs-tone-*` de l'espace exercices). */
export const sectionTone: Record<CertificationSection, string> = { lesen: 'lecture', hoeren: 'ecoute', schreiben: 'ecrit', sprechen: 'oral' };

/** Épreuves dans l'ordre du format (celles absentes de `order` à la fin). */
export function inOrder<T extends { section: CertificationSection }>(sections: readonly T[], order: readonly CertificationSection[] = []): T[] {
  const rank = (section: CertificationSection) => { const index = order.indexOf(section); return index === -1 ? 99 : index; };
  return [...sections].sort((a, b) => rank(a.section) - rank(b.section));
}

/** Liste des sujets d'un niveau (GET /assessments/mock-exams), relue à l'ouverture de l'écran ; `reload()` après une action. */
export function useMockList(token: string, level: string | null | undefined, learnerId?: string) {
  const [list, setList] = useState<MockExamList | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  // EVO-080 : sujet proposé, copie remise ou corrigée, réglage d'auto-évaluation changé ailleurs : relus en direct.
  const live = useLiveTick(['results', 'learner', 'recommendations'], { learner: learnerId ?? null, enabled: Boolean(level), minGapMs: 1500 });
  useEffect(() => {
    if (!level) return undefined;
    let active = true;
    setError('');
    const code = encodeURIComponent(level.toUpperCase());
    const read = learnerId
      ? requestApi<MockExamList>(`/assessments/mock-exams?level=${code}&learnerId=${encodeURIComponent(learnerId)}`, token)
      : requestApi<MockExamList>(`/assessments/mock-exams?level=${code}`, token);
    read.then((view) => { if (active) setList(view); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, level, learnerId, version, live]);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const current = list && level && list.levelCode.toUpperCase() === level.toUpperCase() ? list : null;
  return { list: current, error, reload };
}

/** Pastilles des épreuves : icône, nom allemand, durée (préparation de l'oral précisée). */
export function SectionPills({ sections, order }: { sections: readonly MockSubjectSection[]; order?: readonly CertificationSection[] }) {
  return (
    <ul className="mk-pills" aria-label="Épreuves">
      {inOrder(sections, order).map((section) => {
        const Icon = mockSectionIcons[section.section];
        return (
          <li key={section.section} className={`xs-tone-${sectionTone[section.section]}`}>
            <Icon size={13} aria-hidden="true" />
            <span lang="de">{mockSectionNames[section.section].de}</span>
            <small>{section.minutes} min</small>
          </li>
        );
      })}
    </ul>
  );
}

/** Description courte d'un format : « Lesen et Sprachbausteine en 90 min, oral en binôme simulé après 20 min de préparation ». */
export function formatSummary(format: MockFormat, sections: readonly MockSubjectSection[]) {
  const parts: string[] = [];
  const reading = sections.find((section) => section.section === 'lesen');
  const readingSkills = format.skills.filter((skill) => skill.section === 'lesen');
  if (reading && readingSkills.length > 1) parts.push(`${readingSkills.map((skill) => skill.label).join(' et ')} en ${minutesText(reading.minutes)}`);
  const speaking = sections.find((section) => section.section === 'sprechen');
  if (speaking) {
    parts.push(`oral ${oralModeLabels[format.oral.mode]}${format.oral.preparationMinutes ? ` après ${format.oral.preparationMinutes} min de préparation` : ', sans préparation'}`);
  }
  parts.push(`réussite : ${ruleSentence(format, sections)}`);
  const text = parts.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** Fiche « Le format en bref », repliable : épreuves, durées, préparation, compétences notées, règle de réussite. */
export function FormatBrief({ format, sections, open = false }: { format: MockFormat; sections: readonly MockSubjectSection[]; open?: boolean }) {
  return (
    <details className="mk-brief" open={open}>
      <summary><Info size={16} aria-hidden="true" /> Le format en bref<small>{format.label}</small></summary>
      <div className="mk-brief-body">
        <ol className="mk-brief-list">
          {inOrder(sections, format.order).map((section) => {
            const skills = format.skills.filter((skill) => skill.section === section.section);
            return (
              <li key={section.section}>
                <strong lang="de">{mockSectionNames[section.section].de}</strong>
                <span>{minutesText(section.minutes)}{section.preparationMinutes ? ` (dont ${section.preparationMinutes} min de préparation)` : ''}
                  {section.parts ? ` · ${section.parts} partie${section.parts > 1 ? 's' : ''}` : ''} · {section.maxPoints} points</span>
                {skills.length > 1 && <small>Compétences notées : <span lang="de">{skills.map((skill) => skill.label).join(', ')}</span></small>}
              </li>
            );
          })}
        </ol>
        <p><strong>Oral</strong> {oralModeLabels[format.oral.mode]}{format.oral.mode !== 'solo' ? ' : les répliques des autres candidats sont des sons de synthèse' : ''}.</p>
        <p><strong>Réussite</strong> {ruleSentence(format, sections)}.</p>
      </div>
    </details>
  );
}

/** Mention de chaque écran d'un sujet : « Sujet original LinguaKlar au format de type … » et non-affiliation. */
export function MockMention({ format, children }: { format: Pick<MockFormat, 'family' | 'label' | 'mention'>; children?: ReactNode }) {
  return (
    <p className="mk-mention"><Info size={14} aria-hidden="true" /><span>{formatMention(format)}{children ? <> {children}</> : null}</span></p>
  );
}

/** Nom court d'un bloc : « Écrit », « Oral ». */
export const blockShort = (label: string) => (/écrit/i.test(label) ? 'Écrit' : /oral/i.test(label) ? 'Oral' : label);

/** Phrase du résultat selon la règle : « Écrit 68 % · Oral 57 % : seuil de l’oral non atteint ». */
export function resultSentence(result: MockResult, format: MockFormat) {
  if (result.rule === 'blocks' && result.blocks?.length) {
    const figures = result.blocks.map((block) => `${blockShort(block.label)} ${block.pending ? 'en attente' : `${block.percent} %`}`).join(' · ');
    if (result.passed === null) return `${figures}${result.blocks.some((block) => block.pending) ? ' : résultat complet après la correction' : ''}`;
    const failed = result.blocks.filter((block) => block.passed === false).map((block) => blockShort(block.label).toLowerCase());
    return failed.length ? `${figures} : seuil ${failed.length > 1 ? 'de l’écrit et de l’oral' : failed[0] === 'oral' ? 'de l’oral' : failed[0] === 'écrit' ? 'de l’écrit' : `du bloc ${failed[0]}`} non atteint`
      : `${figures} : les deux seuils sont atteints`;
  }
  if (result.rule === 'global') {
    const pass = format.scoring.passPercent ?? 60;
    if (result.passed === null) return `${result.percent} % des points pour l’instant : résultat complet après la correction`;
    return `${result.percent} % du total : seuil de ${pass} % ${result.passed ? 'atteint' : 'non atteint'}`;
  }
  const figures = inOrder(result.sections, format.order).map((section) => `${mockSectionNames[section.section].de} ${section.pending ? 'en attente' : `${section.percent} %`}`).join(' · ');
  if (result.passed === null) return figures;
  const failed = result.sections.filter((section) => section.passed === false).map((section) => mockSectionNames[section.section].de);
  return failed.length ? `${figures} : ${failed.join(', ')} sous le seuil` : `${figures} : chaque épreuve au seuil`;
}

/**
 * Compétences notées distinctes des épreuves : Sprachbausteine dans Lesen (telc B1, B2), écrit dans Lesen (telc A1, A2).
 * Le résultat par compétence s'affiche alors en plus du résultat par épreuve.
 */
export const skillsDiffer = (result: MockResult) => result.skills.length !== result.sections.length
  || result.skills.some((skill) => !result.sections.some((section) => section.section === skill.id));

/** Barre d'un bloc ou d'une épreuve, avec le trait du seuil. */
function ScoreBar({ label, sub, points, max, percent, pass, pending, passed }: {
  label: ReactNode; sub?: ReactNode; points: number; max: number; percent: number; pass: number; pending?: boolean; passed: boolean | null;
}) {
  const state = pending ? 'is-pending' : passed === false ? 'is-low' : passed ? 'is-pass' : '';
  return (
    <li className={`mk-bar ${state}`}>
      <span className="mk-bar-label"><strong>{label}</strong>{sub && <small>{sub}</small>}</span>
      <span className="mk-bar-value">{pending ? 'En attente' : `${percent} %`}<small>{points}/{max} pts</small></span>
      <span className="mk-bar-track" role="img" aria-label={pending ? `${typeof label === 'string' ? label : ''} : productions en attente de correction` : `${percent} %, seuil ${pass} %`}
        style={{ ['--p' as string]: `${pending ? 0 : Math.min(100, percent)}%`, ['--seuil' as string]: `${pass}%` }}>
        <i /><b aria-hidden="true" />
      </span>
      <span className="mk-bar-state" aria-hidden="true">{pending ? <Hourglass size={15} /> : passed === false ? <Target size={15} /> : passed ? <Check size={15} strokeWidth={3} /> : null}</span>
    </li>
  );
}

export function MockRuleCard({ mock, result }: { mock: MockExam; result: MockResult }) {
  const sections = inOrder(result.sections, mock.format.order);
  const passOf = (section: string) => mock.sections.find((item) => item.section === section)?.passPercent ?? mock.format.scoring.passPercent ?? 60;
  return (
    <Card className="mk-rule-card" title="Résultat selon la règle du format" icon={<Award size={18} />} description={`Réussite : ${ruleSentence(mock.format, mock.sections.map((item) => ({ passPercent: item.passPercent ?? 60 })))}.`}>
      {result.rule === 'blocks' && result.blocks?.length ? (
        <ul className="mk-bars">
          {result.blocks.map((block) => (
            <ScoreBar key={block.id} label={blockShort(block.label)} sub={(block.sections ?? []).map((section) => mockSectionNames[section].de).join(' · ')}
              points={block.points} max={block.max} percent={block.percent} pass={block.passPercent ?? 60} pending={block.pending} passed={block.passed} />
          ))}
        </ul>
      ) : result.rule === 'global' ? (
        <ul className="mk-bars">
          <ScoreBar label="Total" points={sections.reduce((sum, item) => sum + item.points, 0)} max={sections.reduce((sum, item) => sum + item.max, 0)}
            percent={result.percent} pass={mock.format.scoring.passPercent ?? 60} pending={sections.some((item) => item.pending)} passed={result.passed} />
        </ul>
      ) : null}
      <ul className={`mk-bars${result.rule === 'sections' ? '' : ' is-detail'}`} aria-label="Par épreuve">
        {sections.map((section) => (
          <ScoreBar key={section.section} label={<span lang="de">{mockSectionNames[section.section].de}</span>} sub={mockSectionNames[section.section].fr}
            points={section.points} max={section.max} percent={section.percent} pass={passOf(section.section)} pending={section.pending}
            passed={result.rule === 'sections' ? section.passed : null} />
        ))}
      </ul>
      {skillsDiffer(result) ? (
        <div className="mk-skills">
          <p className="mk-kicker">Points par compétence notée</p>
          <ul>
            {result.skills.map((skill) => (
              <li key={skill.id} className={result.sections.some((section) => section.section === skill.id) ? undefined : 'is-accent'}>
                <span lang="de">{skill.label}</span><b>{skill.points}/{skill.max}</b>
                <i style={{ ['--p' as string]: `${skill.max ? Math.round((skill.points / skill.max) * 100) : 0}%` }} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

/**
 * Tentative d'examen blanc à la forme des examens (`ExamView`) pour les composants partagés du passage (épreuve en cours,
 * copie à corriger) : règle `passage` (épreuves chronométrées), points des parties fermées tirés du résultat.
 */
export function asExamView(mock: MockExam): ExamView {
  const closedScores: Record<string, Score> = {};
  for (const section of mock.result?.sections ?? []) {
    for (const part of section.parts ?? []) {
      const definition = mock.definition.parts.find((item) => item.id === part.id);
      if (definition?.mode === 'closed') closedScores[part.id] = { points: part.points, max: part.max, percent: part.max ? Math.round((part.points / part.max) * 100) : 0 };
    }
  }
  return {
    id: mock.id, enrollmentId: '', learnerId: mock.learnerId, kind: 'final', number: 1,
    status: mock.status === 'in_progress' ? 'in_progress' : mock.status === 'graded' ? 'graded' : 'submitted',
    definition: {
      title: mock.title, description: mock.definition.description, passPercent: mock.format.scoring.passPercent ?? 60, levelCode: mock.levelCode,
      parts: mock.definition.parts as ExamPart[], sections: mock.definition.sections,
    },
    answers: mock.answers, texts: mock.texts, recordings: mock.recordings, media: mock.media,
    closedScores: mock.result ? closedScores : null, dueAt: null, startedAt: mock.startedAt, submittedAt: mock.submittedAt, onTime: true,
    canGrade: mock.canGrade, result: null, rule: 'passage', variantLabel: null,
    sections: mock.sections.map((section) => ({ ...section, maxPoints: section.maxPoints ?? null, passPercent: section.passPercent ?? null })),
  };
}
/** Réponse du serveur (examen blanc) ou copie locale mise à jour par l'épreuve en cours (forme des examens). */
export const isMockExam = (value: unknown): value is MockExam => typeof value === 'object' && value !== null && 'format' in value && 'subjectKey' in value;
