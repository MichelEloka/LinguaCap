/**
 * Pièces partagées des banques de quiz LinguaKlar (EVO-156) : niveau, répartition, dates, points à compléter et conseils,
 * aperçu d'une question.
 */
import { useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Lightbulb } from 'lucide-react';
import {
  QUIZ_THEMES, quizDifficultyLabels, quizThemeLabels, type QuizBankChecks, type QuizBankCounts, type QuizBankFinding, type QuizBankQuestion,
  type QuizBankSummary,
} from '../../integration/quiz-banks';
import { plural } from '../exchanges/common';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const shortDate = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : '');
export const shortTime = (iso: string | null) => (iso ? timeFormat.format(new Date(iso)) : '');

/** Date qui compte pour une version : publication, retrait ou dernière modification du brouillon. */
export function versionDate(version: Pick<QuizBankSummary, 'status' | 'publishedAt' | 'retiredAt' | 'updatedAt'>) {
  if (version.status === 'published') return `Publiée le ${shortDate(version.publishedAt)}`;
  if (version.status === 'retired') return `Retirée le ${shortDate(version.retiredAt)}`;
  return `Modifiée le ${shortTime(version.updatedAt)}`;
}

export function LevelTile({ code, large = false }: { code: string; large?: boolean }) {
  return <span className={`qb-tile${large ? ' is-lg' : ''}`} aria-hidden="true">{code}</span>;
}

/** Répartition par thème (et, en entier, par type et difficulté) : barres neutres, nombres alignés. */
export function BankMeters({ counts, compact = false }: { counts: QuizBankCounts; compact?: boolean }) {
  const top = Math.max(1, ...QUIZ_THEMES.map((theme) => counts.themes[theme] ?? 0));
  const share = (value: number) => (counts.total ? Math.round((value / counts.total) * 100) : 0);
  return (
    <div className={`qb-meters${compact ? ' is-compact' : ''}`}>
      <ul aria-label="Questions par thème">
        {QUIZ_THEMES.map((theme) => {
          const value = counts.themes[theme] ?? 0;
          return (
            <li key={theme}>
              <span className="qb-meter-label">{quizThemeLabels[theme]}</span>
              <span className="qb-meter-track" aria-hidden="true"><span style={{ width: `${(value / top) * 100}%` }} /></span>
              <span className="qb-meter-value">{value}</span>
            </li>
          );
        })}
      </ul>
      {!compact && (
        <dl className="qb-meter-facts">
          <div><dt>Choix</dt><dd>{`${counts.kinds.choice} · ${share(counts.kinds.choice)} %`}</dd></div>
          <div><dt>Vrai-faux</dt><dd>{`${counts.kinds.true_false} · ${share(counts.kinds.true_false)} %`}</dd></div>
          {([1, 2, 3] as const).map((level) => (
            <div key={level}><dt>{quizDifficultyLabels[level]}</dt><dd>{`${counts.difficulties[level] ?? 0} · ${share(counts.difficulties[level] ?? 0)} %`}</dd></div>
          ))}
        </dl>
      )}
    </div>
  );
}

/**
 * Ce qui bloque la publication et les conseils ; `onSelect` ouvre la question visée (ou les réglages pour une remarque sur
 * la banque entière). Les conseils au-delà de cinq se déplient.
 */
export function Findings({ checks, onSelect }: { checks: QuizBankChecks; onSelect?: (finding: QuizBankFinding) => void }) {
  const [allWarnings, setAllWarnings] = useState(false);
  const warnings = allWarnings ? checks.warnings : checks.warnings.slice(0, 5);
  const item = (finding: QuizBankFinding, index: number) => (
    <li key={`${finding.questionId ?? 'bank'}-${index}`}>
      {onSelect ? <button type="button" className="qb-finding" onClick={() => onSelect(finding)}>{finding.message}</button>
        : <span className="qb-finding">{finding.message}</span>}
    </li>
  );
  return (
    <div className="qb-findings">
      {checks.issues.length === 0 ? (
        <p className="qb-findings-ok"><CheckCircle2 size={17} aria-hidden="true" /> Rien ne bloque la publication.</p>
      ) : (
        <div className="qb-findings-group is-issue">
          <h3><AlertCircle size={16} aria-hidden="true" /> {`À compléter avant de publier (${checks.issues.length})`}</h3>
          <ul>{checks.issues.slice(0, 30).map(item)}</ul>
          {checks.issues.length > 30 && <p className="qb-findings-more">{`Et ${plural(checks.issues.length - 30, 'autre point', 'autres points')}.`}</p>}
        </div>
      )}
      {checks.warnings.length > 0 && (
        <div className="qb-findings-group is-warning">
          <h3><Lightbulb size={16} aria-hidden="true" /> {`Conseils (${checks.warnings.length})`}</h3>
          <ul>{warnings.map(item)}</ul>
          {checks.warnings.length > 5 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAllWarnings((value) => !value)} aria-expanded={allWarnings}>
              {allWarnings ? 'Moins de conseils' : `Voir les ${checks.warnings.length} conseils`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Espaces insécables de la typographie française (après « et avant », ?, !, :, ;), pour l'affichage seulement. */
export function frenchText(text: string) {
  return text.replace(/« /g, '« ').replace(/ ([»?!:;])/g, ' $1');
}

/** Réponse attendue en une ligne : « Vrai », « Faux » ou le texte de la bonne réponse. */
export function answerText(question: QuizBankQuestion) {
  if (question.kind === 'true_false') return question.answer === true ? 'Vrai' : question.answer === false ? 'Faux' : 'Réponse à choisir';
  const correct = (question.options ?? []).filter((option) => option.correct);
  return correct.length === 1 && correct[0].label.trim() ? correct[0].label : 'Bonne réponse à cocher';
}

/** Aperçu comme dans le quiz : énoncé, réponses lettrées, bonne réponse marquée, explication montrée après la réponse. */
export function QuestionPreview({ question }: { question: QuizBankQuestion }) {
  const options = question.kind === 'true_false'
    ? [{ id: 'a', label: 'Vrai', correct: question.answer === true }, { id: 'b', label: 'Faux', correct: question.answer === false }]
    : question.options ?? [];
  return (
    <section className="qb-preview" aria-label="Aperçu dans le quiz">
      <p className="qb-preview-eyebrow">{`Aperçu dans le quiz · ${quizThemeLabels[question.theme]} · ${quizDifficultyLabels[question.difficulty]}${question.points === 'double' ? ' · points doublés' : ''}`}</p>
      <p className="qb-preview-prompt">{question.prompt.trim() ? frenchText(question.prompt.trim()) : 'L’énoncé s’affichera ici.'}</p>
      <ul className={`qb-preview-options${question.kind === 'true_false' ? ' is-pair' : ''}`}>
        {options.map((option, index) => (
          <li key={option.id} className={option.correct ? 'is-correct' : undefined}>
            <span className="qb-preview-letter" aria-hidden="true">{'ABCD'[index]}</span>
            <span className="qb-preview-label">{option.label.trim() || 'Réponse à écrire'}</span>
            {option.correct && <span className="qb-preview-mark"><Check size={15} strokeWidth={2.5} aria-hidden="true" /><span>Bonne réponse</span></span>}
          </li>
        ))}
      </ul>
      {question.explanation?.trim() && <p className="qb-preview-explanation">{frenchText(question.explanation)}</p>}
    </section>
  );
}
