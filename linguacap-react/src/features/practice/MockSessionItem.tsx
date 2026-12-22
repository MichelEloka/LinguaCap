/**
 * Élément « Examen blanc au format … » d'une séance (EVO-021, signature partagée du plan vague 4 §11.4, insérée par F10 dans
 * LearnerSession.tsx) : sujets du niveau au format du certificat visé (ou d'une famille qui le prépare), accès à la
 * présentation du sujet, reprise d'une tentative ouverte, puis « Valider avec cet examen blanc » quand une tentative remise
 * de la bonne famille existe (PUT …/progress avec `mockAttemptId` : Apprentissage la vérifie auprès d'Évaluations).
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Award, Check, CheckCircle2, Clock, LoaderCircle, PlayCircle, RotateCcw } from 'lucide-react';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  familyLabel, formatChip, formatMention, lastFinished, mockFamilyHref, mockSubjectHref, ruleShort, type MockAttemptSummary, type MockExamList, type MockSubject,
} from '../../integration/blancs';
import { minutesText } from './practice-common';
import { SectionPills } from './mock-common';
import './blancs.css';
import { useLiveTick } from '../../integration/live';

const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/**
 * Sujets d'une famille, comme l'offre d'Apprentissage (`CertificateRules.offer`, banque « mock » puis modèles) : examens
 * blancs au format exact, sinon examens blancs qui préparent la famille, sinon modèles LinguaKlar qui la préparent.
 */
export function subjectsOfFamily(list: MockExamList | null, family: string): MockSubject[] {
  const subjects = (list?.formats ?? []).flatMap((group) => group.subjects);
  const mocks = subjects.filter((subject) => subject.source === 'mock');
  const exact = mocks.filter((subject) => subject.format.family === family);
  if (exact.length) return exact;
  const preparing = mocks.filter((subject) => subject.format.prepares.includes(family));
  if (preparing.length) return preparing;
  return subjects.filter((subject) => subject.source === 'model' && (subject.format.family === family || subject.format.prepares.includes(family)));
}

export function MockSessionItem({ token, levelCode, family, sessionId, activityId, completed = false, onCompleted }: {
  token: string; levelCode: string; family: string; sessionId: string; activityId: string;
  /** Élément déjà fait (statut de l'activité de la séance). */
  completed?: boolean;
  /** Appelé après la validation de l'élément, avec la séance renvoyée par Apprentissage. */
  onCompleted?: (session: unknown) => void;
}) {
  const toast = useToast();
  const [list, setList] = useState<MockExamList | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  // EVO-080 : copie remise ou corrigée ailleurs : relue en direct (jamais pendant une validation).
  const live = useLiveTick(['results', 'learner'], { enabled: !busy, minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    setError('');
    requestApi<MockExamList>(`/assessments/mock-exams?level=${encodeURIComponent(levelCode.toUpperCase())}`, token)
      .then((view) => { if (active) setList(view); }, (failure: unknown) => {
        if (active) setError(failure instanceof Error && failure.message ? failure.message : 'Les examens blancs sont momentanément indisponibles.');
      });
    return () => { active = false; };
  }, [token, levelCode, reload, live]);

  const validate = useCallback(async (attempt: MockAttemptSummary) => {
    setBusy(true);
    try {
      const session = await requestApi<unknown>(`/learning/sessions/${encodeURIComponent(sessionId)}/activities/${encodeURIComponent(activityId)}/progress`, token, {
        method: 'PUT', body: { completed: true, mockAttemptId: attempt.id },
      });
      toast('Examen blanc validé pour cette séance.');
      onCompleted?.(session);
    } catch (failure) {
      toast(failure instanceof Error && failure.message ? failure.message : 'La validation n’a pas abouti. Réessayez.', 'warning');
    } finally {
      setBusy(false);
    }
  }, [activityId, onCompleted, sessionId, toast, token]);

  if (error) {
    return (
      <div role="alert" className="mk-session">
        <Callout tone="warning" title="Examens blancs indisponibles">
          <p>{error}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
        </Callout>
      </div>
    );
  }
  if (!list) return <SkeletonCard lines={3} label="Chargement de l’examen blanc…" />;

  const subjects = subjectsOfFamily(list, family);
  const exact = subjects.some((subject) => subject.format.family === family);
  const familyName = familyLabel(family);
  if (!subjects.length) {
    return (
      <div className="mk-session">
        <Callout tone="info" title={`Examens blancs au format ${familyName} ${levelCode.toUpperCase()} bientôt disponibles`}>
          En attendant, les modèles LinguaKlar de l’espace exercices préparent aux mêmes épreuves.
          <p><Link className="text-link" to={mockFamilyHref(levelCode, family)}>Voir les examens blancs du niveau <ArrowRight size={15} aria-hidden="true" /></Link></p>
        </Callout>
      </div>
    );
  }
  const keys = new Set(subjects.map((subject) => subject.key));
  const open = list.open && keys.has(list.open.subjectKey) ? list.open : null;
  const finished = subjects.flatMap((subject) => subject.attempts)
    .filter((attempt) => attempt.status === 'submitted' || attempt.status === 'graded')
    .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''))[0] ?? null;
  // Sujet proposé : la tentative ouverte, sinon un sujet jamais passé, sinon le plus ancien.
  const subject = (open && subjects.find((item) => item.key === open.subjectKey))
    ?? subjects.find((item) => !item.attempts.length)
    ?? [...subjects].sort((a, b) => (a.attempts[0]?.startedAt ?? '').localeCompare(b.attempts[0]?.startedAt ?? ''))[0];
  const last = lastFinished(subject);

  return (
    <section className="mk-session lc-enter" aria-labelledby={`mk-session-${activityId}`}>
      <header className="mk-session-head">
        <span className="mk-session-icon" aria-hidden="true"><Award size={22} /></span>
        <div>
          <p className="mk-kicker">Examen blanc · {formatChip(subject.format, levelCode)}</p>
          <h3 id={`mk-session-${activityId}`}>{subject.title}</h3>
          {!exact && <p className="mk-session-note">Pas encore de sujet au format exact {familyName} : ce sujet prépare aux mêmes épreuves.</p>}
        </div>
      </header>
      <ul className="mk-session-facts">
        <li><Clock size={14} aria-hidden="true" />{minutesText(subject.totalMinutes)}</li>
        <li>{ruleShort(subject.format, subject.sections)}</li>
        {last?.result && <li className="mk-session-last">Dernier résultat : {last.result.percent} %</li>}
      </ul>
      <SectionPills sections={subject.sections} order={subject.format.order} />
      <div className="mk-session-actions">
        {completed ? (
          <p className="mk-session-done" role="status"><CheckCircle2 size={18} aria-hidden="true" /> Élément validé</p>
        ) : finished ? (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void validate(finished)}>
            {busy ? <LoaderCircle size={17} className="ev-spin" aria-hidden="true" /> : <Check size={17} strokeWidth={2.6} aria-hidden="true" />}
            Valider avec l’examen blanc du {day.format(new Date(finished.submittedAt ?? finished.startedAt))}
          </button>
        ) : null}
        <Link className={`btn ${finished || completed ? 'btn-outline' : 'btn-primary'}`} to={mockSubjectHref(levelCode, subject.key)}>
          <PlayCircle size={17} aria-hidden="true" /> {open ? 'Reprendre l’examen blanc' : 'Voir le sujet et commencer'}
        </Link>
      </div>
      <p className="mk-mention">{formatMention(subject.format)}</p>
    </section>
  );
}
