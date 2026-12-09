/**
 * Fiche élève du professeur (et du correcteur, de l'administration), onglet « Entraînement » : progression par type,
 * résultats des modèles de certification, dernières séries faites, propositions envoyées et leur suite ; action
 * « Proposer une série » (type, série, mot facultatif). Lectures : GET /learning/practice et
 * /learning/practice-recommendations avec `learnerId`.
 */
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Award, CheckCircle2, Dumbbell, Flag, History, Send, Sparkles, Target, Trophy } from 'lucide-react';
import { Badge, StatCard } from '../../components/ui';
import { Card, Drawer, ListItem, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  practiceLimits, resultPercent, sectionLabels, type PracticeOverview, type PracticeRecommendation, type PracticeSkill,
} from '../../integration/practice';
import type { LevelCode } from '../../integration/v2';
import { EmptyScene } from '../pilot/learner-common';
import { bucketOf, errorText, orderedSkills, PracticeError, plural, SeriesState, SkillTile, usePractice } from './practice-common';
import '../pilot/learner-dashboard.css';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

function ProposeDrawer({ overview, learnerId, learnerName, proposals, token, onClose, onDone }: {
  overview: PracticeOverview; learnerId: string; learnerName: string; proposals: PracticeRecommendation[]; token: string; onClose: () => void; onDone: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const skills = orderedSkills(overview);
  const pending = new Set(proposals.filter((item) => !item.dismissedAt).map((item) => item.activityId));
  const firstOpen = (skill: PracticeSkill | undefined) => skills.find((view) => view.skill === skill)?.series
    .find((series) => !pending.has(series.activityId) && bucketOf(series) !== 'done')?.activityId ?? '';
  const weakest = [...skills].filter((view) => view.averagePercent !== null).sort((a, b) => (a.averagePercent ?? 0) - (b.averagePercent ?? 0))[0]?.skill ?? skills[0]?.skill;
  const [skill, setSkill] = useState<PracticeSkill | undefined>(weakest);
  const [activityId, setActivityId] = useState(() => firstOpen(weakest));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const view = skills.find((item) => item.skill === skill);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activityId || !overview.level) { setError('Choisissez une série à proposer.'); return; }
    setBusy(true);
    setError('');
    try {
      await requestApi<PracticeRecommendation>('/learning/practice-recommendations', token, {
        method: 'POST', body: { learnerId, levelCode: overview.level, activityId, note: note.trim() },
      });
      toast(`Série proposée à ${learnerName}.`);
      onDone();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Drawer title="Proposer une série" description={`À ${learnerName}, niveau ${overview.level} : elle apparaîtra dans ses recommandations.`} onClose={onClose}
      footer={<div className="xs-drawer-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={busy || !activityId}><Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : 'Proposer'}</button>
      </div>}>
      <form id={formId} className="xs-propose" onSubmit={submit}>
        <label>Type d’exercices
          <select value={skill ?? ''} onChange={(event) => { const next = event.target.value as PracticeSkill; setSkill(next); setActivityId(firstOpen(next)); }}>
            {skills.map((item) => <option key={item.skill} value={item.skill}>{item.label}{item.averagePercent !== null ? ` · moyenne ${item.averagePercent} %` : ''}</option>)}
          </select>
        </label>
        <label>Série
          <select value={activityId} onChange={(event) => setActivityId(event.target.value)} required>
            <option value="" disabled>Choisir une série</option>
            {view?.series.map((series, index) => {
              const state = pending.has(series.activityId) ? ' · déjà proposée' : series.toReview ? ' · à revoir'
                : series.lastResult ? ` · faite (${series.lastResult.correct}/${series.lastResult.total})` : '';
              return <option key={series.activityId} value={series.activityId} disabled={pending.has(series.activityId)}>{index + 1}. {series.title}{state}</option>;
            })}
          </select>
        </label>
        <label>Un mot pour l’élève (facultatif)
          <textarea rows={3} maxLength={practiceLimits.noteChars} value={note} onChange={(event) => setNote(event.target.value)}
            placeholder="Par exemple : pour revoir les subordonnées avant notre prochaine séance." />
          <small className="xs-propose-note">{note.length}/{practiceLimits.noteChars}</small>
        </label>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
      </form>
    </Drawer>
  );
}

export function StaffPracticeTab({ token, learnerId, learnerName }: { token: string; learnerId: string; learnerName: string }) {
  const [level, setLevel] = useState<LevelCode | null>(null);
  const { overview, error, reload } = usePractice(token, level, learnerId);
  const [proposals, setProposals] = useState<PracticeRecommendation[]>([]);
  const [proposalsVersion, setProposalsVersion] = useState(0);
  const [proposing, setProposing] = useState(false);

  useEffect(() => {
    let active = true;
    requestApi<PracticeRecommendation[]>(`/learning/practice-recommendations?learnerId=${encodeURIComponent(learnerId)}`, token)
      .then((list) => { if (active) setProposals(Array.isArray(list) ? list : []); }, () => undefined);
    return () => { active = false; };
  }, [token, learnerId, proposalsVersion]);

  const skills = useMemo(() => orderedSkills(overview), [overview]);
  const latest = useMemo(() => skills.flatMap((view) => view.series.filter((series) => series.lastResult).map((series) => ({ view, series })))
    .sort((a, b) => (b.series.lastResult?.submittedAt ?? '').localeCompare(a.series.lastResult?.submittedAt ?? '')).slice(0, 6), [skills]);

  if (!overview) return error ? <PracticeError message={error} onRetry={reload} title="Entraînement indisponible" /> : <SkeletonCard lines={5} label="Chargement de l’entraînement…" />;
  if (!overview.level || !overview.levels.length) {
    return <Card><EmptyScene art="chart" title="Pas encore d’espace exercices" description="Les banques d’exercices de la langue de l’élève ne sont pas encore publiées." /></Card>;
  }

  const series = skills.flatMap((view) => view.series);
  const done = skills.reduce((sum, view) => sum + view.done, 0);
  const scored = series.filter((item) => item.lastResult);
  const average = scored.length ? Math.round(scored.reduce((sum, item) => sum + resultPercent(item.lastResult), 0) / scored.length) : null;
  const toReview = skills.reduce((sum, view) => sum + view.toReview, 0);
  const productions = series.filter((item) => item.mission && item.mission.status !== 'draft').length;
  const titleOf = (activityId: string) => series.find((item) => item.activityId === activityId)?.title
    ?? overview.certification?.models.flatMap((model) => model.sections.flatMap((section) => section.parts)).find((part) => part.activityId === activityId)?.title;

  return (
    <div className="xs-staff lc-enter">
      <div className="xs-staff-bar">
        {overview.levels.length > 1 ? (
          <Segmented<LevelCode> label="Niveau consulté" value={overview.level} onChange={(value) => setLevel(value)}
            options={overview.levels.map((item) => ({ value: item.levelCode, label: `${item.levelCode}${item.current ? ' · en cours' : ''}` }))} />
        ) : <Badge tone="blue">Niveau {overview.level}</Badge>}
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setProposing(true)}><Sparkles size={16} aria-hidden="true" /> Proposer une série</button>
      </div>

      <div className="xs-staff-stats lc-stagger">
        <StatCard label="Séries faites" value={`${done}/${series.length}`} icon={<Dumbbell size={20} />} />
        <StatCard label="Moyenne" value={average !== null ? `${average} %` : '—'} note={scored.length ? plural(scored.length, 'série notée', 'séries notées') : undefined} icon={<Target size={20} />} />
        <StatCard label="À revoir" value={toReview} icon={<Flag size={20} />} />
        <StatCard label="Productions" value={productions} note="écrit et oral" icon={<Trophy size={20} />} />
      </div>

      <div className="xs-staff-grid">
        <Card title="Progression par type" description={`Niveau ${overview.level} · moyenne des derniers résultats`} icon={<Target size={18} />}>
          <ul className="xs-skill-bars">
            {skills.map((view) => {
              const value = view.averagePercent ?? 0;
              return (
                <li key={view.skill} className={`xs-tone-${view.skill}`}>
                  <SkillTile skill={view.skill} size="sm" />
                  <span className="xs-bar-name">{view.label}</span>
                  <span className="xs-bar-value">{view.averagePercent !== null ? `${view.averagePercent} %` : '—'}<small>{view.done}/{view.seriesCount} séries{view.toReview ? ` · ${view.toReview} à revoir` : ''}</small></span>
                  <span className={`xs-bar${view.averagePercent !== null && value < 70 ? ' is-low' : ''}`} role="img"
                    aria-label={`${view.label} : ${view.averagePercent !== null ? `${value} %` : 'aucune série notée'}`}><i style={{ width: `${Math.max(view.averagePercent !== null ? 3 : 0, value)}%` }} /></span>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="xs-group">
          {overview.certification && (
            <Card title="Certification" description="Résultat par épreuve dès que ses parties sont faites" icon={<Award size={18} />}>
              <div className="xs-cert-mini">
                {overview.certification.models.map((model) => {
                  const parts = model.sections.flatMap((section) => section.parts);
                  const partsDone = parts.filter((part) => part.lastResult || (part.mission && part.mission.status !== 'draft')).length;
                  return (
                    <div key={model.model} className="xs-cert-mini-row">
                      <strong>{model.title}</strong>
                      <small>{partsDone}/{parts.length} parties</small>
                      <span className="xs-cert-mini-sections">
                        {model.sections.map((section) => (
                          <span key={section.section} className={section.passed === true ? 'is-passed' : section.passed === false ? 'is-low' : undefined}>
                            {sectionLabels[section.section].de}{section.percent !== null ? ` ${section.percent} %` : ` ${section.parts.filter((part) => part.lastResult || (part.mission && part.mission.status !== 'draft')).length}/${section.parts.length}`}
                          </span>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
          <Card flush title="Propositions" description={proposals.length ? plural(proposals.length, 'série proposée', 'séries proposées') : 'Aucune série proposée pour l’instant'} icon={<Sparkles size={18} />}>
            {proposals.length === 0 ? (
              <EmptyScene art="messages" compact title="Proposez une série" description="Elle apparaîtra en tête des recommandations de l’élève."
                action={<button type="button" className="btn btn-soft btn-sm" onClick={() => setProposing(true)}>Proposer une série</button>} />
            ) : (
              <ul className="kit-list">
                {proposals.slice(0, 6).map((item) => {
                  const found = series.find((entry) => entry.activityId === item.activityId);
                  const state = item.dismissedAt ? { tone: 'neutral' as const, label: 'Écartée' } : found && !found.proposed && (found.lastResult || found.mission)
                    ? { tone: 'green' as const, label: 'Faite' } : { tone: 'amber' as const, label: 'En attente' };
                  return (
                    <ListItem key={item.id} as="li" title={titleOf(item.activityId) ?? item.activityId}
                      subtitle={`${item.levelCode} · le ${dateFormat.format(new Date(item.createdAt))}${item.note ? ` · « ${item.note} »` : ''}`}
                      trailing={<Badge tone={state.tone}>{state.label}</Badge>} />
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card flush title="Dernières séries" description={latest.length ? `Niveau ${overview.level}` : undefined} icon={<History size={18} />}>
        {latest.length === 0 ? (
          <EmptyScene art="chart" compact title="Aucune série faite à ce niveau" description={`${learnerName} n’a pas encore fait de série d’entraînement au niveau ${overview.level}.`} />
        ) : (
          <ul className="kit-list">
            {latest.map(({ view, series: item }) => (
              <ListItem key={item.activityId} as="li" leading={<SkillTile skill={view.skill} size="sm" />} title={item.title}
                subtitle={`${view.label} · ${dateFormat.format(new Date(item.lastResult?.submittedAt ?? ''))}`}
                trailing={<>{item.toReview ? <Badge tone="violet">À revoir</Badge> : <CheckCircle2 size={16} aria-hidden="true" />}<SeriesState series={item} compact /></>} />
            ))}
          </ul>
        )}
      </Card>

      {proposing && <ProposeDrawer overview={overview} learnerId={learnerId} learnerName={learnerName} proposals={proposals} token={token}
        onClose={() => setProposing(false)} onDone={() => { setProposing(false); setProposalsVersion((value) => value + 1); reload(); }} />}
    </div>
  );
}
