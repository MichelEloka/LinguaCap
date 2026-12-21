/**
 * Carte « Examen de passage » de l'onglet Parcours de la fiche élève (professeur, correcteur, administration) — EVO-017.
 * Signature partagée (plan vague 3, §10.4) : `StaffExamCard({ token, path })`, insérée par le lot F6 dans staff-path.tsx.
 *
 * Dernière tentative du niveau en cours, épreuve par épreuve (chronomètre, remise, réouverture), sujets déjà passés,
 * résultat par épreuve et date du nouvel essai. Le professeur référent et l'administration (`permissions.canAdvance`)
 * rouvrent une épreuve après un incident (+1 à 30 min, une fois par épreuve) et peuvent ouvrir le niveau suivant malgré
 * un échec (route `advance` existante). Rien n'est rendu tant que le niveau en cours n'a pas de tentative d'examen de
 * passage (niveau sans banque : examen blanc du cours).
 */
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, Check, CircleAlert, ClipboardCheck, Hourglass, Lock, Minus, Plus, RotateCcw, Timer } from 'lucide-react';
import { Badge, Dialog } from '../../components/ui';
import { Callout, Card, Drawer, SkeletonCard, Timeline, useToast, type TimelineEntry } from '../../design/kit';
import { requestApi } from '../../integration/api';
import type { PathView } from '../../integration/v2';
import {
  REOPEN_LIMITS, dateTime, getError, longDay, minutesText, passageSections, sectionNames, shortDate, statusBadge, timeOnly,
  type ExamSummary, type ExamView, type PassageSection,
} from './exams-shared';
import './exams.css';

const SECTION_STATUS: Record<PassageSection['status'], string> = { locked: 'Pas encore ouverte', ready: 'À passer', running: 'En cours', done: 'Terminée' };

/** Réouverture d'une épreuve terminée après un incident : minutes ajoutées et motif, une seule fois par épreuve. */
function ReopenDrawer({ token, exam, section, onClose, onDone }: {
  token: string; exam: ExamView; section: PassageSection; onClose: () => void; onDone: (exam: ExamView) => void;
}) {
  const id = useId();
  const [minutes, setMinutes] = useState(10);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = sectionNames[section.section].de;
  const valid = Number.isInteger(minutes) && minutes >= REOPEN_LIMITS.min && minutes <= REOPEN_LIMITS.max && reason.trim().length >= 3;
  const clamp = (value: number) => Math.max(REOPEN_LIMITS.min, Math.min(REOPEN_LIMITS.max, Math.round(value)));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      onDone(await requestApi<ExamView>(`/assessments/exams/${encodeURIComponent(exam.id)}/sections/${section.section}/reopen`, token, {
        method: 'POST', body: { extraMinutes: minutes, reason: reason.trim() },
      }));
    } catch (failure) {
      setError(getError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={`Rouvrir l’épreuve ${name}`} description={`${exam.variantLabel ?? 'Examen de passage'} · tentative ${exam.number}`} onClose={onClose}
      footer={(
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <button type="submit" form={id} className="btn btn-primary" disabled={!valid || busy}>
            <RotateCcw size={17} aria-hidden="true" /> {busy ? 'Réouverture…' : `Rouvrir pour ${minutesText(minutes)}`}</button>
        </>
      )}>
      <form id={id} className="ev-reopen" onSubmit={(event) => void submit(event)}>
        <Callout tone="info" title="Une seule réouverture par épreuve">
          L’épreuve redevient « à passer » : l’élève la relance dans les sept jours et dispose alors du temps accordé. Ses réponses enregistrées sont gardées ; les épreuves suivantes attendent sa remise.
        </Callout>
        <div className="ev-reopen-field">
          <label htmlFor={`${id}-minutes`}>Temps ajouté (minutes)</label>
          <div className="ev-stepper">
            <button type="button" onClick={() => setMinutes((value) => clamp(value - 1))} disabled={minutes <= REOPEN_LIMITS.min} aria-label="Une minute de moins">
              <Minus size={16} aria-hidden="true" /></button>
            <input id={`${id}-minutes`} type="number" inputMode="numeric" min={REOPEN_LIMITS.min} max={REOPEN_LIMITS.max} step={1} value={minutes}
              aria-describedby={`${id}-minutes-help`} onChange={(event) => setMinutes(clamp(Number(event.target.value) || REOPEN_LIMITS.min))} />
            <button type="button" onClick={() => setMinutes((value) => clamp(value + 1))} disabled={minutes >= REOPEN_LIMITS.max} aria-label="Une minute de plus">
              <Plus size={16} aria-hidden="true" /></button>
          </div>
          <small id={`${id}-minutes-help`}>De {REOPEN_LIMITS.min} à {REOPEN_LIMITS.max} minutes.</small>
        </div>
        <div className="ev-reopen-field">
          <label htmlFor={`${id}-reason`}>Incident constaté</label>
          <textarea id={`${id}-reason`} rows={4} maxLength={500} required value={reason} onChange={(event) => setReason(event.target.value)}
            placeholder="Par exemple : coupure de connexion pendant Hören, signalée par l’élève à 10 h 12." />
          <small>Gardé avec la tentative ; {500 - reason.length} caractères restants.</small>
        </div>
        {error && <div role="alert"><Callout tone="warning" title="La réouverture n’a pas abouti">{error}</Callout></div>}
      </form>
    </Drawer>
  );
}

export function StaffExamCard({ token, path, onChanged }: { token: string; path: PathView; onChanged?: () => void }) {
  const toast = useToast();
  const step = path.steps.find((item) => item.status === 'active');
  const enrollmentId = step?.enrollmentId ?? null;
  const [attempts, setAttempts] = useState<ExamSummary[] | null>(null);
  const [exam, setExam] = useState<ExamView | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [reopening, setReopening] = useState<PassageSection | null>(null);
  const [forcing, setForcing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enrollmentId) return;
    let active = true;
    requestApi<ExamSummary[]>(`/assessments/exams?enrollmentId=${encodeURIComponent(enrollmentId)}`, token).then(async (list) => {
      const passage = list.filter((item) => item.rule === 'passage');
      const detail = passage[0] ? await requestApi<ExamView>(`/assessments/exams/${encodeURIComponent(passage[0].id)}`, token) : null;
      if (!active) return;
      setAttempts(passage);
      setExam(detail);
      setError('');
    }).catch((failure: unknown) => { if (active) setError(getError(failure)); });
    return () => { active = false; };
  }, [enrollmentId, token, reload, path]);

  if (!step || !enrollmentId) return null;
  // Niveau sans tentative d'examen de passage (ou examen blanc du cours) : la carte ne s'affiche pas.
  if (attempts && !attempts.length && !error) return null;

  const sections = exam ? passageSections(exam) : [];
  const canManage = path.permissions.canAdvance;
  const failed = exam?.status === 'graded' && exam.result?.decision === 'to_consolidate';
  const hasNext = path.steps.some((item) => item.status === 'planned');
  const used = [...new Map((attempts ?? []).filter((item) => item.variantLabel).map((item) => [item.variantLabel, item])).values()];

  const items: TimelineEntry[] = sections.map((section, index) => {
    // Comme le service : une fois par épreuve, épreuve terminée, aucune épreuve suivante commencée, copie pas encore corrigée.
    const laterStarted = sections.slice(index + 1).some((item) => item.startedAt || item.status === 'done');
    const reopenable = canManage && exam?.status !== 'graded' && section.status === 'done' && Boolean(section.startedAt) && !section.reopenedAt && !laterStarted;
    const when = [
      section.status === 'running' && section.deadline ? `Fin prévue à ${timeOnly.format(new Date(section.deadline))}`
        : section.status === 'ready' && section.startBy ? `À commencer avant le ${dateTime.format(new Date(section.startBy))}`
          : section.submittedAt ? `Remise le ${dateTime.format(new Date(section.submittedAt))}` : '',
      section.reopenReason ? `Incident : ${section.reopenReason}` : '',
    ].filter(Boolean).join(' · ');
    return {
      id: section.section,
      tone: section.status === 'done' ? (section.startedAt ? 'success' : 'warning') : section.status === 'running' ? 'brand' : undefined,
      icon: section.status === 'done' ? (section.startedAt ? <Check size={14} /> : <CircleAlert size={14} />)
        : section.status === 'running' ? <Timer size={14} /> : section.status === 'locked' ? <Lock size={14} /> : <Hourglass size={14} />,
      title: (
        <span className="ev-staff-section">
          <strong lang="de">{sectionNames[section.section].de}</strong>
          <span>{section.status === 'done' && !section.startedAt ? 'Non passée' : SECTION_STATUS[section.status]}{section.reopenedAt ? ` · rouverte (+${section.extraMinutes} min)` : ''}</span>
          {reopenable && (
            <button type="button" className="btn btn-ghost ev-staff-reopen" onClick={() => setReopening(section)}
              aria-label={`Rouvrir l’épreuve ${sectionNames[section.section].de}`}>
              <RotateCcw size={14} aria-hidden="true" /> Rouvrir</button>
          )}
        </span>
      ),
      meta: when || undefined,
    };
  });

  async function force() {
    setBusy(true);
    try {
      await requestApi<PathView>(`/learning/paths/${encodeURIComponent(path.id)}/advance`, token, { method: 'POST', body: {} });
      setForcing(false);
      toast('Niveau suivant ouvert.');
      onChanged?.();
    } catch (failure) {
      toast(getError(failure), 'warning');
    } finally {
      setBusy(false);
    }
  }

  const count = attempts?.length ?? 0;
  return (
    <Card className="ev-staff" title="Examen de passage" icon={<ClipboardCheck size={18} />}
      description={`Niveau ${step.levelCode}${count ? ` · ${count} tentative${count > 1 ? 's' : ''}` : ''}`}>
      {error && <Callout tone="warning" title="Examen indisponible">{error}</Callout>}
      {!error && !exam && <SkeletonCard lines={3} label="Chargement de l’examen…" />}
      {exam && (
        <div className="ev-staff-body">
          <div className="ev-staff-head">
            <strong>Tentative {exam.number}{exam.variantLabel ? ` · ${exam.variantLabel}` : ''}</strong>
            {statusBadge({ status: exam.status, decision: exam.result?.decision ?? null, rule: exam.rule })}
          </div>

          {exam.status === 'graded' && exam.result?.sectionScores && (
            <ul className="ev-staff-scores" aria-label="Résultat par épreuve">
              {exam.result.sectionScores.map((score) => (
                <li key={score.section} className={score.passed ? 'is-pass' : 'is-low'}>
                  <span lang="de">{sectionNames[score.section].de}</span><b>{score.percent} %</b>
                  <small>{score.passed ? 'réussie' : 'sous le seuil'}</small>
                </li>
              ))}
            </ul>
          )}
          {failed && exam.retakeAfter && (
            <p className="ev-retake-note"><CalendarClock size={16} aria-hidden="true" /> Nouvel essai possible à partir du {longDay.format(new Date(exam.retakeAfter))}</p>
          )}

          <Timeline items={items} />

          {exam.status === 'submitted' && (exam.canGrade ? (
            <Link className="btn btn-outline ev-staff-action" to={`/espace/corrections/${exam.id}`}>Corriger la copie <ArrowRight size={16} aria-hidden="true" /></Link>
          ) : (
            // EVO-108 à EVO-111 : un correcteur indépendant note l'écrit et l'oral ; le professeur lit la copie.
            <>
              <p className="ev-retake-note"><Hourglass size={16} aria-hidden="true" /> En attente d’un correcteur indépendant : le certificat LinguaKarl est délivré à la réussite.</p>
              <Link className="btn btn-outline ev-staff-action" to={`/espace/corrections/${exam.id}`}>Voir la copie <ArrowRight size={16} aria-hidden="true" /></Link>
            </>
          ))}

          {used.length > 0 && (
            <div className="ev-staff-used">
              <span>Sujets déjà passés</span>
              <ul>
                {used.map((item) => (
                  <li key={item.id}><Badge tone="violet">{item.variantLabel}</Badge><small>{shortDate.format(new Date(item.startedAt))}</small></li>
                ))}
              </ul>
            </div>
          )}

          {failed && canManage && hasNext && (
            <div className="ev-staff-force">
              <p>Le niveau suivant reste fermé jusqu’à la réussite. Vous pouvez l’ouvrir malgré l’échec.</p>
              <button type="button" className="btn btn-outline" onClick={() => setForcing(true)}>Ouvrir le niveau suivant</button>
            </div>
          )}
        </div>
      )}

      {reopening && exam && (
        <ReopenDrawer token={token} exam={exam} section={reopening} onClose={() => setReopening(null)}
          onDone={(view) => {
            setExam(view);
            setReopening(null);
            toast(`Épreuve ${sectionNames[reopening.section].de} rouverte : l’élève peut la reprendre.`);
            setReload((value) => value + 1);
            onChanged?.();
          }} />
      )}
      {forcing && (
        <Dialog title="Ouvrir le niveau suivant ?" onClose={() => setForcing(false)}>
          <div className="ev-confirm">
            <p>L’examen de passage n’est pas réussi. Le niveau suivant s’ouvrira quand même et le niveau actuel sera clos.</p>
            <div className="ev-confirm-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setForcing(false)}>Annuler</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void force()}>Ouvrir le niveau suivant</button>
            </div>
          </div>
        </Dialog>
      )}
    </Card>
  );
}
