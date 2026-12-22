/**
 * Calendrier (EVO-153) : fiche d'un événement (panneau latéral, bas de l'écran sur mobile). Type, état, faits utiles et
 * actions vers l'écran existant : rejoindre une visio ou un quiz, ouvrir une séance, relever un défi, programmer.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarPlus, ClipboardPen, ExternalLink, Play, RotateCcw, Video } from 'lucide-react';
import { Drawer, Facts } from '../../design/kit';
import { kindNames, type CalendarEvent, type EventAction } from './calendar-model';
import { capitalize, clockOf, longDay, slotOf } from './calendar-time';
import { KindIcon, Parts } from './calendar-views';

const actionIcons = { join: Video, open: ArrowRight, play: Play, replay: RotateCcw, plan: CalendarPlus, report: ClipboardPen } as const;

/** « Mardi 22 décembre · 18 h – 18 h 45 », « Mardi 22 décembre · toute la journée » (morceaux traduits un à un). */
export function whenParts(event: CalendarEvent) {
  const day = capitalize(longDay(event.day));
  if (!event.allDay && event.start) return [day, slotOf(event.start, event.end)];
  if (event.start && event.kind === 'challenge') return [day, `fin à ${clockOf(event.start)}`];
  if (event.start && event.kind !== 'deadline' && !event.id.startsWith('exam-date:')) return [day, `à faire avant ${clockOf(event.start)}`];
  return [day, 'toute la journée'];
}

function ActionButton({ action, onRun, onLeave }: { action: EventAction; onRun: (action: EventAction) => void; onLeave: () => void }) {
  const Icon = action.icon ? actionIcons[action.icon] : null;
  const className = `btn ${action.primary ? 'btn-primary' : 'btn-outline'}`;
  const content = <>{Icon && action.icon !== 'open' && <Icon size={16} aria-hidden="true" />}{action.label}{action.icon === 'open' && <ArrowRight size={15} aria-hidden="true" />}</>;
  if (action.href) {
    return (
      <a className={className} href={action.href} target="_blank" rel="noopener noreferrer" aria-label={`${action.label} (nouvel onglet)`}>
        {content}<ExternalLink size={14} aria-hidden="true" />
      </a>
    );
  }
  if (action.to) return <Link className={className} to={action.to} onClick={onLeave}>{content}</Link>;
  return <button type="button" className={className} onClick={() => onRun(action)}>{content}</button>;
}

export function EventDrawer({ event, onClose, onRun }: { event: CalendarEvent; onClose: () => void; onRun: (action: EventAction) => void }) {
  const actions = [...event.actions].sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)));
  return (
    <Drawer title={event.title} description={<span className="cal-detail-when"><Parts parts={whenParts(event)} /> <span className="cal-detail-zone">(heure de Paris)</span></span>}
      onClose={onClose}
      footer={actions.length ? <div className="cal-detail-actions">{actions.map((action) => <ActionButton key={action.label} action={action} onRun={onRun} onLeave={onClose} />)}</div> : undefined}>
      <div className={`cal-detail cal-k-${event.kind} is-${event.state}`}>
        <p className="cal-detail-tags">
          <span className="cal-kind-tag"><KindIcon kind={event.kind} size={14} />{kindNames[event.kind]}</span>
          <span className={`cal-state-tag is-${event.state}${event.urgent ? ' is-urgent' : ''}`}>{event.stateLabel}</span>
        </p>
        {event.facts.length > 0 && <Facts items={event.facts} />}
        {event.note && <p className="cal-detail-note">{event.note}</p>}
      </div>
    </Drawer>
  );
}
