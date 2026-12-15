/**
 * Carte « Modifications du professeur » de l'onglet « Parcours » (EVO-014, §3.8) : modifications actives des séances
 * (jour déplacé, activité retirée ou déplacée, note pour l'élève), chacune annulable. Un déplacement (deux exceptions de
 * jour liées) tient sur une ligne et s'annule d'un bloc.
 */
import { useState } from 'react';
import { ArrowRightLeft, CalendarClock, CircleMinus, ListStart, MessageSquareText, SlidersHorizontal, Undo2 } from 'lucide-react';
import { Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import type { PathView } from '../../integration/v2';
import { dayOf, formatLongDay, type AdjustmentCancelled, type AdjustmentList, type PathAdjustment } from '../../integration/sessions';
import { errorText, formatDay, useLoad } from '../pilot/staff-contracts';
import { plural } from '../pilot/staff-kit';
import './sessions.css';

interface Row { key: string; items: PathAdjustment[]; icon: typeof CalendarClock; title: string; detail?: string; quote?: string }

/** Lignes lisibles : un déplacement réunit ses deux exceptions (`move` : jour quitté, jour choisi ; à défaut, le jour quitté perd un créneau). */
function rowsOf(adjustments: PathAdjustment[], path: PathView): Row[] {
  const titles = new Map(path.sessions.flatMap((session) => session.activities.map((activity) => [activity.id, activity.title] as const)));
  const usual = (date: string) => path.availability.find((day) => day.weekday === ((dayOf(date).getDay() + 6) % 7) + 1)?.sessions ?? 0;
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const item of adjustments) {
    if (item.groupId && item.kind === 'day') {
      if (seen.has(item.groupId)) continue;
      seen.add(item.groupId);
      const group = adjustments.filter((other) => other.groupId === item.groupId);
      const from = group.find((other) => other.move === 'from')
        ?? group.find((other) => other.date && (other.sessions ?? 0) < usual(other.date)) ?? group[0];
      const to = group.find((other) => other.move === 'to') ?? group.find((other) => other !== from) ?? group[1];
      rows.push({ key: item.groupId, items: group, icon: ArrowRightLeft, title: `Séance déplacée${item.title ? ` · ${item.title}` : ''}`,
        detail: from?.date && to?.date ? `Du ${formatLongDay(from.date)} au ${formatLongDay(to.date)}` : undefined });
      continue;
    }
    const subject = item.title ? `« ${item.title} »` : 'L’activité';
    if (item.kind === 'day') {
      rows.push({ key: item.id, items: [item], icon: CalendarClock, title: `Jour ajusté : ${item.date ? formatLongDay(item.date) : ''}`,
        detail: item.sessions ? `${plural(item.sessions, 'séance', 'séances')} de ${item.minutes} min` : 'Aucune séance ce jour-là' });
    } else if (item.kind === 'skip') {
      rows.push({ key: item.id, items: [item], icon: CircleMinus, title: `${subject} retirée`, detail: 'Elle reste dans la bibliothèque de l’élève' });
    } else if (item.kind === 'order') {
      const before = item.beforeActivityId ? titles.get(item.beforeActivityId) ?? 'une autre activité' : null;
      rows.push({ key: item.id, items: [item], icon: ListStart, title: `${item.moduleId && !item.activityId ? `Module « ${item.title} »` : subject} déplacé${item.moduleId && !item.activityId ? '' : 'e'}`,
        detail: before ? `Avant « ${before} »` : 'En tête des activités restantes' });
    } else {
      rows.push({ key: item.id, items: [item], icon: MessageSquareText, title: `Note sur ${subject}`, quote: item.note ?? '' });
    }
  }
  return rows;
}

export function AdjustmentsCard({ path, token, refresh, onChanged }: { path: PathView; token: string; refresh: number; onChanged: () => void }) {
  const toast = useToast();
  const pid = encodeURIComponent(path.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const list = useLoad<PathAdjustment[]>(() => requestApi<AdjustmentList>(`/learning/paths/${pid}/adjustments`, token).then((data) => data.adjustments),
    [pid, token, refresh], { kinds: ['path'], learner: path.learnerId });
  const active = (list.data ?? []).filter((item) => !item.cancelledAt);
  const rows = rowsOf(active, path);
  const canEdit = path.permissions.canAddCourses && !path.paused;

  async function cancel(row: Row) {
    setBusy(row.key);
    setError('');
    try {
      await requestApi<AdjustmentCancelled>(`/learning/paths/${pid}/adjustments/${encodeURIComponent(row.items[0].id)}/cancel`, token, { method: 'POST', body: {} });
      toast(row.items[0].kind === 'note' ? 'Note retirée.' : 'Modification annulée : validez le nouveau planning dans la carte « Planning ».');
      list.reload();
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card flush title="Modifications du professeur" icon={<SlidersHorizontal size={18} />} className="spx-adjustments"
      description={rows.length ? plural(rows.length, 'modification active', 'modifications actives') : 'Séances déplacées, activités retirées ou réordonnées, notes'}>
      {error && <div className="spx-card-message" role="alert"><Callout tone="warning">{error}</Callout></div>}
      {list.error ? <div className="spx-card-message"><Callout tone="warning">{list.error}</Callout></div>
        : !list.data ? <div className="spx-card-message"><SkeletonCard lines={2} label="Chargement des modifications…" /></div>
        : rows.length === 0 ? (
          <p className="adj-empty">Aucune modification pour le moment. Ouvrez une séance à venir dans l’onglet « Séances » pour la déplacer, la réordonner ou y laisser une note.</p>
        ) : (
          <ul className="adj-list lc-stagger">
            {rows.map((row) => {
              const Icon = row.icon;
              const author = row.items[0].createdBy;
              return (
                <li key={row.key} className={`adj-row is-${row.items[0].kind}`}>
                  <span className="adj-icon" aria-hidden="true"><Icon size={16} /></span>
                  <span className="adj-main">
                    <strong>{row.title}</strong>
                    {row.detail && <small>{row.detail}</small>}
                    {row.quote && <q>{row.quote}</q>}
                    <small className="adj-meta">{author.name} · {formatDay(row.items[0].createdAt)}</small>
                  </span>
                  {canEdit && (
                    <button type="button" className="btn btn-ghost btn-sm adj-cancel" onClick={() => void cancel(row)} disabled={busy !== null}
                      aria-label={`Annuler : ${row.title}`}>
                      <Undo2 size={15} aria-hidden="true" /> {busy === row.key ? 'Annulation…' : 'Annuler'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
    </Card>
  );
}
