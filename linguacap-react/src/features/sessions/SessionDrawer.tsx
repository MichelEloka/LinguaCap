/**
 * Panneau d'une séance de l'élève, côté professeur référent et administration (EVO-014, §3.2 et §3.8), ouvert depuis
 * l'onglet « Séances » de la fiche élève. Chaque action crée une modification (`/learning/paths/{id}/adjustments`) : le
 * serveur calcule un nouveau planning, affiché ici avant « Valider le nouveau planning » ou « Annuler la modification ».
 *
 * - Changer la date (Q5) : le créneau quitte son jour et s'ajoute au jour choisi ; les contenus gardent leur ordre et
 *   remplissent les créneaux dans l'ordre du calendrier. L'aperçu compare, jour par jour, les semaines touchées.
 * - Réordonner (« Avancer », « Reporter », « Placer avant… », une activité ou tout le module), retirer, noter, ajouter.
 * - Séance en cours : ajout et note seulement ; séance terminée : lecture seule ; parcours en pause : lecture seule.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowDown, ArrowUp, CalendarClock, CalendarRange, Check, CircleCheck, CircleMinus, EllipsisVertical, ListPlus, ListStart, Lock,
  MessageSquareText, Plus, Undo2,
} from 'lucide-react';
import { Badge, EmptyState, type BadgeTone } from '../../components/ui';
import { Callout, Drawer, Facts, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  blockingReasonMessages, feasibilityLabels, formatMinutes,
  type PathProposal, type PathSession, type PathSessionActivity, type PathView, type PlannedSession,
} from '../../integration/v2';
import {
  SESSION_LIMITS, dayOf, formatLongDay, formatShortDayName, isoDay, shiftDay,
  type AdjustmentCancelled, type AdjustmentCreated, type AdjustmentList, type AdjustmentRequest, type PathAdjustment,
} from '../../integration/sessions';
import { PathProposalView } from '../onboarding/path-proposal';
import '../../components/certificate-goal.css';
import { activityIcons } from '../pilot/learner-common';
import { AddCourseDrawer, type BeforeTarget } from '../pilot/staff-add-course';
import { errorText, useLoad } from '../pilot/staff-contracts';
import { plural } from '../pilot/staff-kit';
import './sessions.css';

const kindLabels: Record<string, string> = {
  lesson: 'Leçon', exercise: 'Exercice', review: 'Révision', assessment: 'Évaluation', mission: 'Mission', resource: 'Ressource du professeur',
  mock: 'Examen blanc',
};
const statusBadges: Record<PathSession['status'], { label: string; tone: BadgeTone }> = {
  planned: { label: 'À venir', tone: 'blue' }, late: { label: 'En retard', tone: 'amber' }, in_progress: { label: 'En cours', tone: 'violet' },
  completed: { label: 'Terminée', tone: 'green' }, locked: { label: 'Niveau à venir', tone: 'neutral' },
};
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const ASSESSMENTS = new Set(['bilan-intermediaire', 'examen-blanc']);

interface Review {
  title: string;
  detail: string;
  adjustments: PathAdjustment[];
  proposal: PathProposal;
  /** Déplacement : jour quitté et jour choisi (aperçu des semaines touchées). */
  move?: { from: string; to: string };
  /** Autre modification : jour de la séance (aperçu de sa semaine). */
  around?: string;
}
type Panel = { kind: 'detail' } | { kind: 'move' } | { kind: 'place'; activity: PathSessionActivity } | { kind: 'note'; activity: PathSessionActivity };
interface Entry { activity: PathSessionActivity; session: PathSession }

export function SessionDrawer({ token, learnerId, learnerName, sessionId, onClose, onChanged }: {
  token: string; learnerId: string; learnerName: string; sessionId: string; onClose: () => void;
  /** Le planning a changé (validation, annulation, ajout) : la fiche se recharge. */
  onChanged: () => void;
}) {
  const toast = useToast();
  const lid = encodeURIComponent(learnerId);
  const first = learnerName.trim().split(/\s+/)[0] || learnerName;
  const [tick, setTick] = useState(0);
  const path = useLoad<PathView | null>(() => requestApi<PathView | null>(`/learning/path?learnerId=${lid}`, token), [lid, token, tick],
    { kinds: ['path', 'learner'], learner: learnerId });
  const pathId = path.data?.id;
  const pid = encodeURIComponent(pathId ?? '');
  const adjustments = useLoad<PathAdjustment[]>(
    () => pathId ? requestApi<AdjustmentList>(`/learning/paths/${pid}/adjustments`, token).then((list) => list.adjustments) : Promise.resolve([]),
    [pathId, token, tick],
    { kinds: ['path'], learner: learnerId },
  );
  const [currentId, setCurrentId] = useState(sessionId);
  const anchor = useRef<{ date: string; slot: number; levelCode: string } | null>(null);
  const [panel, setPanel] = useState<Panel>({ kind: 'detail' });
  const [menu, setMenu] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [adding, setAdding] = useState<BeforeTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const view = path.data ?? null;
  const session = view?.sessions.find((item) => item.id === currentId)
    ?? (anchor.current ? view?.sessions.find((item) => !item.locked && item.date === anchor.current?.date && item.slot === anchor.current?.slot
      && item.levelCode === anchor.current?.levelCode) : undefined);
  useEffect(() => {
    if (!session) return;
    anchor.current = { date: session.date, slot: session.slot, levelCode: session.levelCode };
    if (session.id && session.id !== currentId) setCurrentId(session.id);
  }, [session, currentId]);

  // Ordre courant des activités restantes du niveau (pour « Avancer », « Reporter » et « Placer avant… »).
  const order = useMemo<Entry[]>(() => !view || !session ? [] : view.sessions
    .filter((item) => !item.locked && item.levelCode === session.levelCode)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.slot - b.slot)
    .flatMap((item) => item.activities.filter((activity) => activity.status !== 'completed').map((activity) => ({ activity, session: item }))),
  [view, session]);
  const active = (adjustments.data ?? []).filter((item) => !item.cancelledAt);
  const noteOf = (activityId: string) => active.find((item) => item.kind === 'note' && item.activityId === activityId);

  if (!view || !session) {
    return (
      <Drawer title="Séance" onClose={onClose}>
        {path.error ? <Callout tone="warning" title="Séance indisponible">{path.error}</Callout>
          : path.loading || !view ? <SkeletonCard lines={6} label="Chargement de la séance…" />
          : <EmptyState icon={<CalendarRange size={26} />} title="Séance introuvable" description="Le planning a changé : cette séance n’existe plus sous cette forme."
              action={<button type="button" className="btn btn-soft btn-sm" onClick={onClose}>Fermer</button>} />}
      </Drawer>
    );
  }

  const day = formatLongDay(session.date);
  const started = session.status === 'in_progress' || session.activities.some((activity) => activity.status !== 'todo');
  const done = session.status === 'completed';
  const allowed = view.permissions.canAddCourses && view.status === 'active';
  const editable = allowed && !view.paused && !done && !session.locked;
  const fullEdit = editable && !started;
  const exception = active.find((item) => item.kind === 'day' && item.date === session.date);
  const weekday = ((dayOf(session.date).getDay() + 6) % 7) + 1;
  const capacity = exception?.minutes ?? view.availability.find((item) => item.weekday === weekday)?.minutes ?? session.estimatedMinutes;
  const status = statusBadges[session.status];
  const firstOpen = session.activities.find((activity) => activity.status !== 'completed');

  function reload() { setTick((count) => count + 1); }

  async function submit(request: AdjustmentRequest, title: string, detail: string, extra: Partial<Review> = {}) {
    setBusy(true);
    setError('');
    try {
      const created = await requestApi<AdjustmentCreated>(`/learning/paths/${pid}/adjustments`, token, { method: 'POST', body: request });
      setMenu(null);
      setPanel({ kind: 'detail' });
      if (request.kind === 'note') {
        toast(`Note enregistrée : ${first} la verra au-dessus de l’activité.`);
        reload();
        onChanged();
      } else {
        setReview({ title, detail, adjustments: created.adjustments, proposal: created.proposal, around: session?.date, ...extra });
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(items: PathAdjustment[], message: string) {
    setBusy(true);
    setError('');
    try {
      const groups = new Set<string>();
      for (const item of items) {
        if (item.groupId && groups.has(item.groupId)) continue;
        if (item.groupId) groups.add(item.groupId);
        await requestApi<AdjustmentCancelled>(`/learning/paths/${pid}/adjustments/${encodeURIComponent(item.id)}/cancel`, token, { method: 'POST', body: {} });
      }
      toast(message);
      setReview(null);
      reload();
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function validate() {
    if (!review) return;
    setBusy(true);
    setError('');
    try {
      await requestApi<PathView>(`/learning/paths/${pid}/proposal/validate`, token, { method: 'POST', body: { number: review.proposal.number } });
      onChanged();
      if (review.move) {
        toast(`Séance déplacée au ${formatLongDay(review.move.to)} : le planning de ${first} est à jour.`);
        onClose();
        return;
      }
      toast(`Planning validé : les séances de ${first} sont à jour.`);
      setReview(null);
      reload();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  /** Échap et clic à côté ferment d'abord un menu, un formulaire ou l'aperçu, puis le panneau. */
  function close() {
    if (menu) { setMenu(null); return; }
    if (panel.kind !== 'detail') { setPanel({ kind: 'detail' }); setError(''); return; }
    onClose();
  }

  const position = (activity: PathSessionActivity) => order.findIndex((entry) => entry.activity.id === activity.id);
  function actionsOf(activity: PathSessionActivity): MenuAction[] {
    const index = position(activity);
    const previous = index > 0 ? order[index - 1] : undefined;
    const afterNext = index >= 0 ? order[index + 2] : undefined;
    const assessment = activity.kind === 'assessment' || ASSESSMENTS.has(activity.id);
    const untouched = activity.status === 'todo';
    const note = noteOf(activity.id);
    const list: MenuAction[] = [];
    if (fullEdit && untouched) {
      list.push(
        { id: 'up', label: 'Avancer', hint: previous ? `Avant « ${previous.activity.title} »` : 'Déjà la première activité restante', icon: <ArrowUp size={17} />,
          disabled: !previous || assessment,
          run: () => previous && void submit({ kind: 'order', activityId: activity.id, beforeActivityId: previous.activity.id },
            `« ${activity.title} » est avancée`, `Elle passe avant « ${previous.activity.title} ».`) },
        { id: 'down', label: 'Reporter', hint: afterNext ? `Après « ${order[index + 1].activity.title} »` : 'Déjà en fin de niveau', icon: <ArrowDown size={17} />,
          disabled: !afterNext || assessment,
          run: () => afterNext && void submit({ kind: 'order', activityId: activity.id, beforeActivityId: afterNext.activity.id },
            `« ${activity.title} » est reportée`, `Elle passe après « ${order[index + 1].activity.title} ».`) },
        { id: 'place', label: 'Placer avant…', hint: 'Choisir sa nouvelle place', icon: <ListStart size={17} />, disabled: assessment,
          run: () => { setMenu(null); setError(''); setPanel({ kind: 'place', activity }); } },
        { id: 'skip', label: 'Retirer de la séance', hint: assessment ? 'Le bilan et l’examen restent au programme' : 'Elle reste dans la bibliothèque',
          icon: <CircleMinus size={17} />, disabled: assessment, danger: true,
          run: () => void submit({ kind: 'skip', activityId: activity.id }, `« ${activity.title} » est retirée`,
            'Elle ne sera plus planifiée ; elle reste dans la bibliothèque de l’élève.') },
      );
    }
    if (editable && activity.status !== 'completed') {
      list.push({ id: 'note', label: note ? 'Modifier la note' : 'Note pour l’élève', hint: note ? 'Affichée au-dessus de l’activité' : '500 caractères au plus',
        icon: <MessageSquareText size={17} />, run: () => { setMenu(null); setError(''); setPanel({ kind: 'note', activity }); } });
    }
    return list;
  }

  const footer = review ? (
    <div className="ssd-foot">
      <button type="button" className="btn btn-outline" onClick={() => void cancel(review.adjustments, 'Modification annulée : le planning reste celui en vigueur.')} disabled={busy}>
        <Undo2 size={17} aria-hidden="true" /> Annuler la modification
      </button>
      <button type="button" className="btn btn-primary" onClick={() => void validate()} disabled={busy || !review.proposal.validatable}>
        <CircleCheck size={17} aria-hidden="true" /> {busy ? 'Validation…' : 'Valider le nouveau planning'}
      </button>
    </div>
  ) : panel.kind === 'detail' ? (
    editable ? (
      <div className="ssd-foot">
        <button type="button" className="btn btn-outline" onClick={() => { setError(''); setPanel({ kind: 'move' }); }} disabled={!fullEdit || busy}>
          <CalendarClock size={17} aria-hidden="true" /> Changer la date
        </button>
        <button type="button" className="btn btn-primary" disabled={!firstOpen || busy}
          onClick={() => firstOpen && setAdding({ activityId: firstOpen.id, levelCode: session.levelCode, sessionLabel: day })}>
          <ListPlus size={17} aria-hidden="true" /> Ajouter à cette séance
        </button>
      </div>
    ) : undefined
  ) : undefined;

  return (
    <Drawer wide title={`Séance du ${day}`} onClose={close} footer={footer}
      description={`${learnerName} · ${session.levelCode} · ${session.title}`}>
      <div className="ssd">
        {review ? (
          <ReviewView review={review} before={view.sessions} error={error} />
        ) : panel.kind === 'move' ? (
          <MoveForm session={session} targetDate={view.targetDate} busy={busy} error={error} onBack={() => { setPanel({ kind: 'detail' }); setError(''); }}
            onSubmit={(toDate) => session.id && void submit({ kind: 'move_session', sessionId: session.id, toDate }, `Séance déplacée au ${formatLongDay(toDate)}`,
              `Le créneau du ${day} passe au ${formatLongDay(toDate)} ; les contenus gardent leur ordre.`, { move: { from: session.date, to: toDate }, around: undefined })} />
        ) : panel.kind === 'place' ? (
          <PlaceForm activity={panel.activity} session={session} order={order} busy={busy} error={error}
            onBack={() => { setPanel({ kind: 'detail' }); setError(''); }}
            onSubmit={(request, title, detail) => void submit(request, title, detail)} />
        ) : panel.kind === 'note' ? (
          <NoteForm activity={panel.activity} note={noteOf(panel.activity.id)} learnerFirst={first} busy={busy} error={error}
            onBack={() => { setPanel({ kind: 'detail' }); setError(''); }}
            onRemove={(note) => void cancel([note], 'Note retirée.').then(() => setPanel({ kind: 'detail' }))}
            onSubmit={async (text) => {
              const previous = noteOf(panel.activity.id);
              if (previous) {
                // Une seule note active par activité : l'ancienne est annulée avant d'enregistrer la nouvelle.
                try {
                  await requestApi<AdjustmentCancelled>(`/learning/paths/${pid}/adjustments/${encodeURIComponent(previous.id)}/cancel`, token, { method: 'POST', body: {} });
                } catch (failure) { setError(errorText(failure)); return; }
              }
              await submit({ kind: 'note', activityId: panel.activity.id, note: text }, '', '');
            }} />
        ) : (
          <>
            <div className="ssd-head lc-enter">
              <span className="ssd-day" aria-hidden="true"><small>{formatShortDayName(session.date).split(' ')[0].replace('.', '')}</small><strong>{dayOf(session.date).getDate()}</strong></span>
              <div className="ssd-head-text">
                <span className="staff-tags">
                  <Badge tone={status.tone}>{status.label}</Badge>
                  {session.modified && <Badge tone="violet">Modifiée</Badge>}
                  {exception && <Badge tone="neutral">Jour ajusté</Badge>}
                </span>
                <Facts items={[
                  { label: 'Prévu', value: <>{formatMinutes(session.estimatedMinutes)}<small className="ssd-fact-note"> sur {formatMinutes(capacity)}</small></> },
                  { label: 'Activités', value: `${session.activities.filter((activity) => activity.status === 'completed').length} / ${session.activities.length}` },
                  { label: 'Séance', value: `n° ${session.position} · ${session.levelCode}` },
                ]} />
              </div>
            </div>
            {!allowed ? <Callout tone="info" title="Lecture seule">Les séances sont modifiées par le professeur référent ou l’administration, sur un parcours démarré.</Callout>
              : view.paused ? <Callout tone="warning" title="Parcours en pause">Reprenez d’abord le parcours (onglet « Parcours ») pour modifier ses séances.</Callout>
              : done ? <Callout tone="success" title="Séance terminée">{first} a terminé cette séance : elle reste en lecture seule.</Callout>
              : started ? <Callout tone="info" title="Séance commencée">{first} a commencé cette séance : vous pouvez encore ajouter un cours ou écrire une note.</Callout>
              : null}
            {error && <div role="alert"><Callout tone="warning" title="Modification impossible">{error}</Callout></div>}
            <ol className="ssd-activities lc-stagger" aria-label="Activités de la séance">
              {session.activities.map((activity) => {
                const note = noteOf(activity.id);
                const actions = actionsOf(activity);
                return (
                  <li key={activity.id} className={`ssd-activity is-${activity.status}${menu === activity.id ? ' is-menu-open' : ''}`}>
                    <span className={`ssd-icon is-${activity.kind}`} aria-hidden="true">
                      {activity.status === 'completed' ? <Check size={15} strokeWidth={3} /> : activityIcons[activity.kind] ?? <Plus size={15} />}
                    </span>
                    <span className="ssd-main">
                      <strong>{activity.title}</strong>
                      <small>{kindLabels[activity.kind] ?? 'Activité'} · {activity.estimatedMinutes} min
                        {activity.status === 'completed' ? ' · terminée' : activity.status === 'started' ? ' · commencée' : ''}</small>
                      {(activity.added || note) && (
                        <span className="staff-tags">
                          {activity.added && <Badge tone="blue">Ajoutée</Badge>}
                          {note && <Badge tone="violet">Note</Badge>}
                        </span>
                      )}
                      {note && <q className="ssd-note">{note.note}</q>}
                    </span>
                    {actions.length > 0 ? (
                      <ActivityMenu label={activity.title} actions={actions} open={menu === activity.id} busy={busy}
                        onToggle={(open) => setMenu(open ? activity.id : null)} />
                    ) : activity.status === 'completed' ? null : !editable ? <Lock className="ssd-lock" size={16} aria-label="Lecture seule" /> : null}
                  </li>
                );
              })}
            </ol>
            {fullEdit && <p className="ssd-hint">Chaque modification calcule un nouveau planning : vous le voyez avant de le valider, et vous pouvez l’annuler plus tard dans l’onglet « Parcours ».</p>}
          </>
        )}
      </div>
      {adding && (
        <AddCourseDrawer path={view} learnerName={learnerName} token={token} before={adding} onClose={() => setAdding(null)}
          onChanged={() => { setAdding(null); reload(); onChanged(); }} />
      )}
    </Drawer>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Menu d'une activité : liste sous le bouton sur grand écran, feuille du bas sur mobile
// ---------------------------------------------------------------------------------------------------------------------

interface MenuAction { id: string; label: string; hint?: string; icon: ReactNode; disabled?: boolean; danger?: boolean; run: () => void }

function ActivityMenu({ label, actions, open, busy, onToggle }: {
  label: string; actions: MenuAction[]; open: boolean; busy: boolean; onToggle: (open: boolean) => void;
}) {
  const menuId = useId();
  const list = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [open]);
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (event.key === 'Tab') {
      onToggle(false);
    }
  }
  return (
    <span className="ssd-menu-wrap">
      <button ref={button} type="button" className="icon-button ssd-menu-button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        aria-label={`Actions pour « ${label} »`} onClick={() => onToggle(!open)} disabled={busy}>
        <EllipsisVertical size={18} aria-hidden="true" />
      </button>
      {open && (
        <>
          <span className="ssd-menu-backdrop" aria-hidden="true" onClick={() => { onToggle(false); button.current?.focus(); }} />
          <div ref={list} id={menuId} className="ssd-menu" role="menu" aria-label={`Actions pour « ${label} »`} onKeyDown={keyboard}>
            <strong className="ssd-menu-title" aria-hidden="true">{label}</strong>
            {actions.map((action) => (
              <button key={action.id} type="button" role="menuitem" className={action.danger ? 'is-danger' : undefined} disabled={action.disabled || busy}
                onClick={() => action.run()}>
                <span className="ssd-menu-icon" aria-hidden="true">{action.icon}</span>
                <span className="ssd-menu-text"><span>{action.label}</span>{action.hint && <small>{action.hint}</small>}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Formulaires : changer la date, placer avant…, note pour l'élève
// ---------------------------------------------------------------------------------------------------------------------

function MoveForm({ session, targetDate, busy, error, onBack, onSubmit }: {
  session: PathSession; targetDate: string; busy: boolean; error: string; onBack: () => void; onSubmit: (toDate: string) => void;
}) {
  const inputId = useId();
  const tomorrow = shiftDay(isoDay(new Date()), 1);
  const [date, setDate] = useState('');
  const quick = Array.from({ length: 8 }, (_, index) => shiftDay(tomorrow, index)).filter((item) => item !== session.date && item <= targetDate).slice(0, 7);
  const valid = date >= tomorrow && date <= targetDate && date !== session.date;
  return (
    <form className="ssd-form lc-enter" onSubmit={(event) => { event.preventDefault(); if (valid) onSubmit(date); }}>
      <h3>Changer la date</h3>
      <p className="ssd-hint">Le créneau du {formatLongDay(session.date)} passe au jour choisi. Les contenus gardent leur ordre : ils remplissent les créneaux dans l’ordre du calendrier, si bien qu’une séance plus proche peut recevoir le contenu suivant. L’aperçu montre les semaines touchées avant la validation.</p>
      <div className="ssd-quick" role="group" aria-label="Jours proches">
        {quick.map((item) => (
          <button key={item} type="button" className={`ssd-chip${date === item ? ' is-selected' : ''}`} aria-pressed={date === item} onClick={() => setDate(item)}>
            <small>{formatShortDayName(item).split(' ')[0].replace('.', '')}</small><strong>{dayOf(item).getDate()}</strong>
          </button>
        ))}
      </div>
      <label htmlFor={inputId}>Ou un autre jour, jusqu’au {formatLongDay(targetDate)}
        <input id={inputId} type="date" min={tomorrow} max={targetDate} value={date} onChange={(event) => setDate(event.target.value)} required />
      </label>
      {date && !valid && <p className="ssd-error" role="alert">Choisissez un jour entre demain et la date cible, autre que le {formatLongDay(session.date)}.</p>}
      {error && <div role="alert"><Callout tone="warning" title="Déplacement impossible">{error}</Callout></div>}
      <div className="ssd-form-actions">
        <button type="button" className="btn btn-ghost" onClick={onBack} disabled={busy}>Retour</button>
        <button type="submit" className="btn btn-primary" disabled={!valid || busy}><CalendarClock size={17} aria-hidden="true" /> {busy ? 'Calcul…' : 'Voir l’aperçu'}</button>
      </div>
    </form>
  );
}

function PlaceForm({ activity, session, order, busy, error, onBack, onSubmit }: {
  activity: PathSessionActivity; session: PathSession; order: Entry[]; busy: boolean; error: string; onBack: () => void;
  onSubmit: (request: AdjustmentRequest, title: string, detail: string) => void;
}) {
  const selectId = useId();
  const moduleMovable = Boolean(session.moduleId) && !ASSESSMENTS.has(session.moduleId);
  const [scope, setScope] = useState<'activity' | 'module'>('activity');
  const [target, setTarget] = useState('');
  const choices = order.filter((entry) => entry.activity.id !== activity.id);
  const chosen = choices.find((entry) => entry.activity.id === target);
  const subject = scope === 'module' ? `Le module « ${session.title} »` : `« ${activity.title} »`;
  function send() {
    const beforeActivityId = target || null;
    const where = chosen ? `avant « ${chosen.activity.title} »` : 'en tête des activités restantes';
    const request: AdjustmentRequest = scope === 'module' ? { kind: 'order', moduleId: session.moduleId, beforeActivityId }
      : { kind: 'order', activityId: activity.id, beforeActivityId };
    onSubmit(request, `${subject} est déplacé${scope === 'module' ? '' : 'e'}`, `Nouvelle place : ${where}.`);
  }
  return (
    <form className="ssd-form lc-enter" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <h3>Placer avant…</h3>
      {moduleMovable && (
        <Segmented label="Élément à déplacer" value={scope} onChange={setScope}
          options={[{ value: 'activity', label: 'Cette activité' }, { value: 'module', label: 'Tout le module' }]} />
      )}
      <p className="ssd-hint">{scope === 'module' ? `Toutes les activités restantes du module « ${session.title} », avec sa révision, se placent ensemble.`
        : `« ${activity.title} » se place juste avant l’activité choisie.`} Une activité ne passe jamais avant un module dont elle dépend et qui n’est pas encore acquis.</p>
      <label htmlFor={selectId}>Nouvelle place
        <select id={selectId} value={target} onChange={(event) => setTarget(event.target.value)}>
          <option value="">En tête des activités restantes</option>
          {choices.map((entry) => (
            <option key={`${entry.session.id}-${entry.activity.id}`} value={entry.activity.id}>
              Avant « {entry.activity.title} » · {capitalize(formatShortDayName(entry.session.date))}
            </option>
          ))}
        </select>
      </label>
      {error && <div role="alert"><Callout tone="warning" title="Déplacement impossible">{error}</Callout></div>}
      <div className="ssd-form-actions">
        <button type="button" className="btn btn-ghost" onClick={onBack} disabled={busy}>Retour</button>
        <button type="submit" className="btn btn-primary" disabled={busy}><ListStart size={17} aria-hidden="true" /> {busy ? 'Calcul…' : 'Voir l’aperçu'}</button>
      </div>
    </form>
  );
}

function NoteForm({ activity, note, learnerFirst, busy, error, onBack, onSubmit, onRemove }: {
  activity: PathSessionActivity; note: PathAdjustment | undefined; learnerFirst: string; busy: boolean; error: string;
  onBack: () => void; onSubmit: (text: string) => void; onRemove: (note: PathAdjustment) => void;
}) {
  const fieldId = useId();
  const [text, setText] = useState(note?.note ?? '');
  const trimmed = text.trim();
  return (
    <form className="ssd-form lc-enter" onSubmit={(event) => { event.preventDefault(); if (trimmed && trimmed !== note?.note) onSubmit(trimmed); }}>
      <h3>Note pour {learnerFirst}</h3>
      <p className="ssd-hint">Elle s’affiche au-dessus de « {activity.title} », même si l’activité change de séance.</p>
      <label htmlFor={fieldId}>Votre note
        <textarea id={fieldId} rows={4} maxLength={SESSION_LIMITS.note} value={text} onChange={(event) => setText(event.target.value)}
          placeholder="Relisez d’abord le tableau des terminaisons : c’est la clé de l’exercice." />
        <small className="ssd-count" aria-live="polite">{text.length} / {SESSION_LIMITS.note}</small>
      </label>
      {error && <div role="alert"><Callout tone="warning" title="Note impossible">{error}</Callout></div>}
      <div className="ssd-form-actions">
        {note && <button type="button" className="btn btn-ghost ssd-danger" onClick={() => onRemove(note)} disabled={busy}><CircleMinus size={16} aria-hidden="true" /> Retirer la note</button>}
        <button type="button" className="btn btn-ghost" onClick={onBack} disabled={busy}>Retour</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !trimmed || trimmed === note?.note}>
          <MessageSquareText size={17} aria-hidden="true" /> {busy ? 'Enregistrement…' : 'Enregistrer la note'}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Aperçu : semaines touchées, avant et après
// ---------------------------------------------------------------------------------------------------------------------

interface Slot { date: string; slot: number; title: string; minutes: number; items: string[] }
const mondayOf = (iso: string) => shiftDay(iso, -((dayOf(iso).getDay() + 6) % 7));

function ReviewView({ review, before, error }: { review: Review; before: PathSession[]; error: string }) {
  const { proposal } = review;
  const from = review.move ? [review.move.from, review.move.to].sort()[0] : review.around ?? proposal.startDate;
  const to = review.move ? [review.move.from, review.move.to].sort()[1] : shiftDay(review.around ?? proposal.startDate, 7);
  return (
    <div className="ssd-review lc-enter" ref={(node) => node?.scrollIntoView({ block: 'start' })}>
      <Callout tone="success" title={review.title}>{review.detail} Le planning ne change pour l’élève qu’à la validation.</Callout>
      <PlanDiff before={before.filter((session) => !session.locked).map((session) => ({
        date: session.date, slot: session.slot, title: session.title, minutes: session.estimatedMinutes, items: session.activities.map((activity) => activity.title),
      }))} after={proposal.sessions.map((session: PlannedSession) => ({
        date: session.date, slot: session.slot, title: session.title, minutes: session.minutes, items: session.items.map((item) => item.title),
      }))} from={from} to={to} move={review.move} />
      <Facts items={[
        { label: 'Séances prévues', value: proposal.sessions.length },
        { label: 'Programme', value: formatMinutes(proposal.requiredMinutes) },
        { label: 'Faisabilité', value: <Badge tone={proposal.feasibility.code === 'comfortable' ? 'green' : proposal.feasibility.code === 'tight' ? 'amber' : 'red'}>
          {feasibilityLabels[proposal.feasibility.code]} · {proposal.feasibility.loadPercent} %</Badge> },
      ]} />
      {proposal.overflowCount > 0 && (
        <Callout tone="warning" title={`${plural(proposal.overflowCount, 'activité ne tient', 'activités ne tiennent')} pas avant la date cible`}>{blockingReasonMessages.overflow}</Callout>
      )}
      {!proposal.validatable && proposal.blockingReason && proposal.overflowCount === 0 && <Callout tone="info">{blockingReasonMessages[proposal.blockingReason]}</Callout>}
      <details className="ssd-full">
        <summary>Voir tout le planning proposé</summary>
        <PathProposalView proposal={proposal} canValidate={false} />
      </details>
      {error && <div role="alert"><Callout tone="warning" title="Action impossible">{error}</Callout></div>}
    </div>
  );
}

/** Comparaison jour par jour des semaines touchées : contenu avant, contenu après, créneau retiré ou ajouté. */
function PlanDiff({ before, after, from, to, move }: { before: Slot[]; after: Slot[]; from: string; to: string; move?: { from: string; to: string } }) {
  const start = mondayOf(from);
  const end = shiftDay(mondayOf(to), 6);
  const inRange = (slot: Slot) => slot.date >= start && slot.date <= end;
  const dates = [...new Set([...before.filter(inRange), ...after.filter(inRange)].map((slot) => slot.date))].sort();
  const weeks = new Map<string, string[]>();
  for (const date of dates) weeks.set(mondayOf(date), [...(weeks.get(mondayOf(date)) ?? []), date]);
  const describe = (slots: Slot[]) => slots.sort((a, b) => a.slot - b.slot);
  if (!dates.length) return null;
  return (
    <section className="ssd-diff" aria-label="Aperçu des semaines touchées">
      <div className="ssd-diff-legend" aria-hidden="true"><span>Jour</span><span>Avant</span><span>Après</span></div>
      {[...weeks.entries()].map(([monday, days]) => (
        <div key={monday} className="ssd-diff-week">
          <h4>Semaine du {formatLongDay(monday).replace(/^lundi /, '')}</h4>
          <ul>
            {days.map((date) => {
              const was = describe(before.filter((slot) => slot.date === date));
              const now = describe(after.filter((slot) => slot.date === date));
              const changed = JSON.stringify(was.map((slot) => slot.items)) !== JSON.stringify(now.map((slot) => slot.items));
              const tag = move?.from === date ? 'Créneau retiré' : move?.to === date ? 'Nouveau créneau' : changed ? 'Contenu décalé' : null;
              return (
                <li key={date} className={`ssd-diff-row${changed ? ' is-changed' : ''}${move?.from === date ? ' is-from' : ''}${move?.to === date ? ' is-to' : ''}`}>
                  <span className="ssd-diff-day"><strong>{capitalize(formatShortDayName(date))}</strong>{tag && <small>{tag}</small>}</span>
                  <SlotCell slots={was} label="Avant" />
                  <SlotCell slots={now} label="Après" />
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function SlotCell({ slots, label }: { slots: Slot[]; label: string }) {
  if (!slots.length) return <span className="ssd-diff-cell is-empty"><em className="sr-only">{label} : </em>Aucune séance</span>;
  return (
    <span className="ssd-diff-cell">
      <em className="ssd-diff-label">{label}</em>
      {slots.map((slot) => (
        <span key={slot.slot} className="ssd-diff-slot">
          <strong>{slot.title}</strong>
          <small>{plural(slot.items.length, 'activité', 'activités')} · {formatMinutes(slot.minutes)}{slot.items[0] ? ` · ${slot.items[0]}${slot.items.length > 1 ? '…' : ''}` : ''}</small>
        </span>
      ))}
    </span>
  );
}
