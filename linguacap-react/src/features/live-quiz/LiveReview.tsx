/**
 * Fin d'une partie en direct, côté joueur (EVO-147) : bilan (points, bonnes réponses, meilleure série) et « Les questions
 * de la partie », à revoir d'abord (réponse fausse ou pas de réponse : la question, la réponse donnée barrée, la bonne,
 * l'explication), puis les questions justes, repliées au-delà de huit quand il y a des questions à revoir — comme la fin
 * des jeux refaits (Phrase en désordre, Der, die, das chrono, jeux de cartes).
 */
import { useId, useMemo, useState } from 'react';
import { Check, ChevronDown, Minus, X } from 'lucide-react';
import type { LiveResultQuestion, LiveResults } from '../../integration/live-quiz';

const FOLD_AFTER = 8;

const labelsOf = (question: LiveResultQuestion, ids: readonly string[]) =>
  question.options.filter((option) => ids.includes(option.id)).map((option) => option.label).join(' ou ');

/** Plus longue série de bonnes réponses : donnée par le serveur, sinon recomptée sur les questions. */
export function bestStreakOf(results: LiveResults | null): number | null {
  if (!results?.me) return null;
  if (typeof results.me.bestStreak === 'number') return results.me.bestStreak;
  let best = 0;
  let streak = 0;
  for (const question of [...results.questions].sort((a, b) => a.index - b.index)) {
    streak = question.myCorrect ? streak + 1 : 0;
    best = Math.max(best, streak);
  }
  return best;
}

/** Bilan chiffré de la fin : points, bonnes réponses, meilleure série (quand elle est connue). */
export function EndStats({ score, correct, count, bestStreak }: { score: number; correct: number; count: number; bestStreak: number | null }) {
  return (
    <dl className="lq-end-stats">
      <div><dt>Points</dt><dd>{score.toLocaleString('fr-FR')}</dd></div>
      <div><dt>Bonnes réponses</dt><dd>{correct}<small>{` / ${count}`}</small></dd></div>
      {bestStreak !== null && <div><dt>Meilleure série</dt><dd>{bestStreak}</dd></div>}
    </dl>
  );
}

export function LiveReview({ results }: { results: LiveResults }) {
  const titleId = useId();
  const rightId = useId();
  const [showRight, setShowRight] = useState(false);
  const questions = useMemo(() => [...results.questions].sort((a, b) => a.index - b.index), [results.questions]);
  if (!questions.length) return null;
  const review = questions.filter((question) => !question.myCorrect);
  const right = questions.filter((question) => question.myCorrect);
  const fold = review.length > 0 && right.length > FOLD_AFTER;
  const groups = [
    { review: true, title: 'À revoir', rows: review },
    { review: false, title: right.length > 1 ? 'Justes' : 'Juste', rows: right },
  ].filter((group) => group.rows.length);
  return (
    <section className="lq-review" aria-labelledby={titleId}>
      <h2 id={titleId}>Les questions de la partie</h2>
      {groups.map((group) => (
        <div key={String(group.review)} className={`lq-review-group ${group.review ? 'is-review' : 'is-right'}`}>
          <div className="lq-review-head">
            <h3><span>{group.title}</span><span className="lq-review-count">{group.rows.length}</span></h3>
            {!group.review && fold && (
              <button type="button" className="btn btn-ghost btn-sm lq-review-fold" aria-expanded={showRight} aria-controls={rightId}
                aria-label={showRight ? 'Masquer les questions justes' : `Afficher les ${right.length} questions justes`}
                onClick={() => setShowRight((shown) => !shown)}>
                {showRight ? 'Masquer' : 'Afficher'}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <ol aria-label={group.title} id={group.review ? undefined : rightId} hidden={!group.review && fold && !showRight}>
            {group.rows.map((question) => {
              const given = question.myOptionId ? question.options.find((option) => option.id === question.myOptionId)?.label ?? null : null;
              const points = question.myPoints ?? 0;
              return (
                <li key={question.index} className={question.myCorrect ? 'is-right' : given ? 'is-wrong' : 'is-none'}>
                  <span className="lq-review-number" aria-hidden="true">{question.index + 1}</span>
                  <div className="lq-review-main">
                    <p className="lq-review-prompt"><span className="sr-only">{`Question ${question.index + 1} : `}</span>{question.prompt}</p>
                    {question.myCorrect ? (
                      <p className="lq-review-answer">Votre réponse : <strong>{given}</strong></p>
                    ) : (
                      <>
                        <p className="lq-review-given">{given ? <>Votre réponse : <s>{given}</s></> : 'Pas de réponse'}</p>
                        <p className="lq-review-answer">Bonne réponse : <strong>{labelsOf(question, question.correctIds)}</strong></p>
                      </>
                    )}
                    {question.explanation && <p className="lq-review-explanation">{question.explanation}</p>}
                  </div>
                  <span className="lq-review-state">
                    {question.myCorrect ? <Check size={16} strokeWidth={2.25} aria-hidden="true" />
                      : given ? <X size={16} strokeWidth={2.25} aria-hidden="true" /> : <Minus size={16} strokeWidth={2.25} aria-hidden="true" />}
                    <span className="sr-only">{question.myCorrect ? 'Juste, ' : given ? 'Mauvaise réponse, ' : 'Sans réponse, '}</span>
                    <span>{points ? `+${points.toLocaleString('fr-FR')}` : '0'}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </section>
  );
}
