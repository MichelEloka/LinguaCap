/**
 * Calendrier (EVO-153) : vues mois, semaine, jour et liste, mini-calendrier de navigation. Accessibles au clavier :
 * dans les grilles de jours, les flèches changent de jour (Début et Fin : la semaine, Page précédente et suivante : le
 * mois) et Tab mène aux événements du jour choisi ; chaque événement est un bouton qui ouvre sa fiche.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { AlertTriangle, BookOpen, Check, ChevronLeft, ChevronRight, ClipboardCheck, Hourglass, Lock, Repeat2, Swords, Video, Zap } from 'lucide-react';
import { LogoMark } from '../../components/Logo';
import { kindNames, type CalendarEvent, type EventKind } from './calendar-model';
import {
  addDays, addMonths, capitalize, clockOf, dayNumber, firstOfMonth, lastOfMonth, longDay, longWeekday, mondayOf, monthTitle, parisDay, parisMinutes,
  periodOf, shortWeekday, type Period,
} from './calendar-time';

const kindIcons = { session: BookOpen, exam: ClipboardCheck, meeting: Video, live: Zap, challenge: Swords, deadline: Hourglass } as const;

/** Pictogramme du type : le logo LinguaKlar pour ses quiz, une icône concrète pour les autres. */
export function KindIcon({ kind, size = 14 }: { kind: EventKind; size?: number }) {
  if (kind === 'linguaklar') return <LogoMark size={size} className="cal-logo" />;
  const Icon = kindIcons[kind];
  return <Icon size={size} aria-hidden="true" />;
}

const stateMark = (event: CalendarEvent) => (event.state === 'late' || (event.urgent && event.state === 'upcoming') ? <AlertTriangle size={11} aria-hidden="true" />
  : event.state === 'done' ? <Check size={11} strokeWidth={3} aria-hidden="true" />
  : event.state === 'locked' ? <Lock size={11} aria-hidden="true" /> : event.state === 'projected' ? <Repeat2 size={11} aria-hidden="true" /> : null);
const eventClass = (event: CalendarEvent, base: string) => `${base} cal-k-${event.kind} is-${event.state}${event.urgent ? ' is-urgent' : ''}`;
/** Heure affichée devant un événement : début, ou rien pour une journée entière. */
const startText = (event: CalendarEvent) => (event.allDay || !event.start ? '' : clockOf(event.start));

/** Événement dans une case du mois ou dans le bandeau « Journée ». */
function EventChip({ event, onOpen, tabIndex }: { event: CalendarEvent; onOpen: (event: CalendarEvent) => void; tabIndex?: number }) {
  return (
    <button type="button" className={eventClass(event, `cal-chip${event.allDay ? ' is-allday' : ''}`)} tabIndex={tabIndex}
      title={event.title} onClick={() => onOpen(event)} data-event={event.id}>
      <span className="cal-chip-icon" aria-hidden="true"><KindIcon kind={event.kind} size={12} /></span>
      <span className="sr-only">{kindNames[event.kind]}</span>
      {startText(event) && <span className="cal-chip-time">{startText(event)}</span>}
      <span className="cal-chip-title">{event.title}</span>
      <span className="sr-only">{event.stateLabel}</span>
      {stateMark(event) && <span className="cal-chip-mark" aria-hidden="true">{stateMark(event)}</span>}
    </button>
  );
}

/** « Mardi 22 décembre, 3 événements » (case du mois, lue par les lecteurs d'écran). */
function dayCellLabel(day: string, count: number, today: boolean) {
  const name = capitalize(longDay(day));
  if (today) return count === 0 ? `${name}, aujourd’hui, aucun événement` : count === 1 ? `${name}, aujourd’hui, 1 événement` : `${name}, aujourd’hui, ${count} événements`;
  return count === 0 ? `${name}, aucun événement` : count === 1 ? `${name}, 1 événement` : `${name}, ${count} événements`;
}

// --- Grille de jours : navigation au clavier ------------------------------------------------------------------------------

/** Jour visé par une touche de navigation, ou null (touche sans effet). */
function dayForKey(key: string, day: string): string | null {
  switch (key) {
    case 'ArrowLeft': return addDays(day, -1);
    case 'ArrowRight': return addDays(day, 1);
    case 'ArrowUp': return addDays(day, -7);
    case 'ArrowDown': return addDays(day, 7);
    case 'Home': return mondayOf(day);
    case 'End': return addDays(mondayOf(day), 6);
    case 'PageUp': return addMonths(day, -1);
    case 'PageDown': return addMonths(day, 1);
    default: return null;
  }
}

/**
 * Focus suivi d'une grille de jours : le jour actif garde le focus quand la grille se redessine (mois suivant…). Le
 * jour visé peut n'apparaître qu'au rendu suivant (la période suit l'adresse) : la demande attend qu'il soit là.
 */
function useDayFocus(container: RefObject<HTMLElement | null>, active: string) {
  const wanted = useRef(false);
  useLayoutEffect(() => {
    if (!wanted.current) return;
    const target = container.current?.querySelector<HTMLElement>(`[data-day="${active}"]`);
    if (!target) return;
    wanted.current = false;
    target.focus();
  });
  return () => { wanted.current = true; };
}

// --- Mois ------------------------------------------------------------------------------------------------------------------

const MONTH_CHIPS = 3;

export function MonthView({ period, events, today, active, compact, onActive, onOpenDay, onOpen }: {
  period: Period; events: CalendarEvent[]; today: string; active: string; compact: boolean;
  onActive: (day: string) => void; onOpenDay: (day: string) => void; onOpen: (event: CalendarEvent) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const keepFocus = useDayFocus(grid, active);
  const byDay = useMemo(() => groupByDay(events), [events]);
  const weeks = useMemo(() => chunk(period.days, 7), [period.days]);
  const month = period.anchor.slice(0, 7);

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const next = dayForKey(event.key, day);
    if (!next) return;
    event.preventDefault();
    keepFocus();
    onActive(next);
  }

  const selected = byDay.get(active) ?? [];
  return (
    <div className={`cal-month${compact ? ' is-compact' : ''}`}>
      <div className="cal-month-grid" role="grid" aria-label={monthTitle(period.anchor)} ref={grid}>
        <div className="cal-month-head" role="row">
          {period.days.slice(0, 7).map((day) => (
            <span key={day} role="columnheader" className="cal-month-weekday"><abbr title={capitalize(longWeekday(day))}>{shortWeekday(day)}</abbr></span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} className="cal-month-week" role="row">
            {week.map((day) => {
              const list = byDay.get(day) ?? [];
              const shown = compact ? [] : list.slice(0, list.length > MONTH_CHIPS ? MONTH_CHIPS - 1 : MONTH_CHIPS);
              const more = list.length - shown.length;
              const tab = day === active ? 0 : -1;
              const classes = ['cal-month-cell', day.slice(0, 7) !== month && 'is-outside', day === today && 'is-today', day < today && 'is-past',
                day === active && 'is-active', list.length > 0 && 'has-events'].filter(Boolean).join(' ');
              return (
                <div key={day} role="gridcell" className={classes} aria-selected={compact ? day === active : undefined}>
                  <button type="button" className="cal-month-day" data-day={day} tabIndex={tab}
                    aria-label={dayCellLabel(day, list.length, day === today)}
                    aria-current={day === today ? 'date' : undefined}
                    onClick={() => (compact ? onActive(day) : onOpenDay(day))} onFocus={() => { if (day !== active) onActive(day); }}
                    onKeyDown={(event) => keyboard(event, day)}>
                    <span className="cal-month-number">{dayNumber(day)}</span>
                    {compact && list.length > 0 && (
                      <span className="cal-month-dots" aria-hidden="true">
                        {list.slice(0, 4).map((item) => <span key={item.id} className={`cal-dot cal-k-${item.kind}`} />)}
                      </span>
                    )}
                  </button>
                  {shown.length > 0 && (
                    <div className="cal-month-events">
                      {shown.map((item) => <EventChip key={item.id} event={item} onOpen={onOpen} tabIndex={tab} />)}
                    </div>
                  )}
                  {!compact && more > 0 && (
                    <button type="button" className="cal-month-more" tabIndex={tab} onClick={() => onOpenDay(day)}
                      aria-label={more === 1 ? `1 autre événement le ${longDay(day)} : voir la journée` : `${more} autres événements le ${longDay(day)} : voir la journée`}>
                      {more === 1 ? '+ 1 autre' : `+ ${more} autres`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {compact && (
        <section className="cal-month-agenda" aria-label={`Événements du ${longDay(active)}`} aria-live="polite">
          <h3>{capitalize(longDay(active))}{active === today && <span className="cal-today-tag">Aujourd’hui</span>}</h3>
          {selected.length ? <ul className="cal-rows">{selected.map((item) => <li key={item.id}><EventRow event={item} onOpen={onOpen} /></li>)}</ul>
            : <p className="cal-empty-day">Rien de prévu ce jour-là.</p>}
        </section>
      )}
    </div>
  );
}

// --- Semaine et jour ------------------------------------------------------------------------------------------------------

const HOUR = 56;
/** Marge au-dessus de l'heure affichée en haut de la grille, pour la moitié haute de son étiquette. */
const LABEL_ROOM = 12;
const MIN_BLOCK_MINUTES = 24;
const ALLDAY_SHOWN = 3;
const hours = Array.from({ length: 24 }, (_, hour) => hour);

interface Placed { event: CalendarEvent; top: number; bottom: number; column: number; columns: number }

/** Disposition des événements à l'heure d'un jour : colonnes côte à côte quand ils se chevauchent. */
export function layoutDay(events: CalendarEvent[], day: string): Placed[] {
  const items = events.filter((event) => !event.allDay && event.start).map((event) => {
    const top = parisMinutes(event.start as string);
    const end = event.end ? (parisDay(event.end) !== day ? 1440 : parisMinutes(event.end)) : top + 30;
    return { event, top, bottom: Math.min(1440, Math.max(end, top + MIN_BLOCK_MINUTES)), column: 0, columns: 1 };
  }).sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  const placed: Placed[] = [];
  let cluster: Placed[] = [];
  let columns: number[] = [];
  let clusterEnd = -1;
  const close = () => { for (const item of cluster) item.columns = columns.length; cluster = []; columns = []; };
  for (const item of items) {
    if (item.top >= clusterEnd) { close(); clusterEnd = -1; }
    let column = columns.findIndex((end) => end <= item.top);
    if (column < 0) { column = columns.length; columns.push(item.bottom); } else columns[column] = item.bottom;
    item.column = column;
    clusterEnd = Math.max(clusterEnd, item.bottom);
    cluster.push(item);
    placed.push(item);
  }
  close();
  return placed;
}

const hourText = (hour: number) => `${hour} h`;

export function TimeGrid({ period, events, today, now, onOpen, onOpenDay }: {
  period: Period; events: CalendarEvent[]; today: string; now: number; onOpen: (event: CalendarEvent) => void; onOpenDay: (day: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const byDay = useMemo(() => groupByDay(events), [events]);
  const [openBands, setOpenBands] = useState<Set<string>>(new Set());
  const single = period.days.length === 1;
  const nowIso = new Date(now).toISOString();
  const nowMinutes = parisMinutes(nowIso);
  const showsToday = period.days.includes(today);
  // Les événements d'abord (le premier de la période, à une heure près), sinon l'heure actuelle, sinon 7 h.
  const firstTimed = events.filter((event) => !event.allDay && event.start).map((event) => parisMinutes(event.start as string));
  const focusHour = firstTimed.length ? Math.floor(Math.min(...firstTimed) / 60) - 1 : showsToday ? Math.floor(nowMinutes / 60) - 1 : 7;
  const scrollKey = `${period.from}:${period.to}`;
  const touched = useRef(false);
  const programmatic = useRef(false);

  // À chaque période, puis quand les événements arrivent : la grille défile jusqu'à l'heure utile, tant que la personne
  // n'a pas fait défiler elle-même.
  useEffect(() => { touched.current = false; }, [scrollKey]);
  useEffect(() => {
    const element = scroller.current;
    if (!element || touched.current) return;
    // Quelques pixels au-dessus de l'heure visée : son étiquette (centrée sur le filet) reste entière en haut de la grille.
    const target = Math.min(Math.max(0, Math.max(0, Math.min(16, focusHour)) * HOUR - LABEL_ROOM), element.scrollHeight - element.clientHeight);
    if (Math.abs(element.scrollTop - target) < 1) return;
    programmatic.current = true;
    element.scrollTop = target;
  }, [scrollKey, focusHour]);
  const scrolled = () => {
    if (programmatic.current) programmatic.current = false; else touched.current = true;
  };

  const allDayCount = Math.max(0, ...period.days.map((day) => (byDay.get(day) ?? []).filter((event) => event.allDay).length));
  return (
    <div className={`cal-time${single ? ' is-single' : ''}`} style={{ '--cal-days': period.days.length, '--cal-hour': `${HOUR}px` } as CSSProperties}>
      <div className="cal-time-head">
        <span className="cal-time-gutter" aria-hidden="true" />
        {period.days.map((day) => (
          <div key={day} className={`cal-time-day${day === today ? ' is-today' : ''}${day < today ? ' is-past' : ''}`}>
            {single ? (
              <span className="cal-time-dayname"><span>{shortWeekday(day)}</span><strong>{dayNumber(day)}</strong></span>
            ) : (
              <button type="button" className="cal-time-dayname" onClick={() => onOpenDay(day)} aria-current={day === today ? 'date' : undefined}
                aria-label={day === today ? `${capitalize(longDay(day))}, aujourd’hui : voir la journée` : `${capitalize(longDay(day))} : voir la journée`}>
                <span>{shortWeekday(day)}</span><strong>{dayNumber(day)}</strong>
              </button>
            )}
          </div>
        ))}
      </div>
      {allDayCount > 0 && (
        <div className="cal-time-band" role="group" aria-label="Toute la journée">
          <span className="cal-time-gutter cal-band-label">Journée</span>
          {period.days.map((day) => {
            const list = (byDay.get(day) ?? []).filter((event) => event.allDay);
            const open = single || openBands.has(day);
            const shown = open ? list : list.slice(0, list.length > ALLDAY_SHOWN ? ALLDAY_SHOWN - 1 : ALLDAY_SHOWN);
            return (
              <div key={day} className={`cal-band-day${day === today ? ' is-today' : ''}`}>
                {shown.map((event) => <EventChip key={event.id} event={event} onOpen={onOpen} />)}
                {shown.length < list.length && (
                  <button type="button" className="cal-month-more" onClick={() => setOpenBands((current) => new Set(current).add(day))}
                    aria-label={`Afficher les ${list.length - shown.length} autres du ${longDay(day)}`}>
                    {`+ ${list.length - shown.length}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="cal-time-scroll" ref={scroller} tabIndex={0} role="region" aria-label="Heures de la journée" onScroll={scrolled}>
        <div className="cal-time-grid">
          <div className="cal-time-gutter cal-hours" aria-hidden="true">
            {hours.map((hour) => <span key={hour} style={{ top: hour * HOUR }}>{hour ? hourText(hour) : ''}</span>)}
          </div>
          {period.days.map((day) => (
            <div key={day} className={`cal-time-col${day === today ? ' is-today' : ''}${day < today ? ' is-past' : ''}`} role="group"
              aria-label={capitalize(longDay(day))}>
              {layoutDay(byDay.get(day) ?? [], day).map(({ event, top, bottom, column, columns }) => {
                const height = ((bottom - top) / 60) * HOUR;
                const short = height < 38;
                return (
                  <button key={event.id} type="button" className={eventClass(event, `cal-block${short ? ' is-short' : ''}`)}
                    style={{ top: (top / 60) * HOUR, height: height - 2, left: `calc(${(column / columns) * 100}% + 2px)`,
                      width: `calc(${100 / columns}% - 4px)` }}
                    title={event.title} onClick={() => onOpen(event)} data-event={event.id}>
                    <span className="sr-only">{kindNames[event.kind]}</span>
                    {short ? (
                      <span className="cal-block-line">
                        <KindIcon kind={event.kind} size={13} /><span className="cal-block-time">{clockOf(event.start as string)}</span>
                        <span className="cal-block-name">{event.title}</span>
                      </span>
                    ) : <>
                      <span className="cal-block-title"><KindIcon kind={event.kind} size={13} /><span>{event.title}</span></span>
                      <span className="cal-block-time">{event.start ? clockOf(event.start) : ''}{event.end && event.end !== event.start ? <span className="cal-block-end">{` – ${clockOf(event.end)}`}</span> : null}</span>
                    </>}
                    {height >= 74 ? <span className="cal-block-detail">{event.state === 'upcoming' ? <Parts parts={event.detail} /> : event.stateLabel}</span>
                      : <span className="sr-only">{event.stateLabel}</span>}
                  </button>
                );
              })}
              {day === today && (
                <span className="cal-now" style={{ top: (nowMinutes / 60) * HOUR }} role="img" aria-label={`Il est ${clockOf(nowIso)}`} />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// --- Liste --------------------------------------------------------------------------------------------------------------

export function EventRow({ event, onOpen }: { event: CalendarEvent; onOpen: (event: CalendarEvent) => void }) {
  return (
    <button type="button" className={eventClass(event, 'cal-row')} onClick={() => onOpen(event)} data-event={event.id}>
      <span className="cal-row-time">
        {event.allDay ? <span>Journée</span> : event.start ? <><span>{clockOf(event.start)}</span>{event.end && <small>{clockOf(event.end)}</small>}</> : null}
      </span>
      <span className="cal-row-icon" aria-hidden="true"><KindIcon kind={event.kind} size={16} /></span>
      <span className="cal-row-main">
        <strong>{event.title}</strong>
        <small><Parts parts={[kindNames[event.kind], ...event.detail]} /></small>
      </span>
      <span className="cal-row-state">{event.stateLabel}</span>
    </button>
  );
}

export function ListView({ period, events, today, onOpen, empty }: {
  period: Period; events: CalendarEvent[]; today: string; onOpen: (event: CalendarEvent) => void; empty: ReactNode;
}) {
  const [showPast, setShowPast] = useState(false);
  const byDay = useMemo(() => groupByDay(events), [events]);
  const days = period.days.filter((day) => byDay.has(day));
  const current = period.days.includes(today);
  const pastDays = current ? days.filter((day) => day < today) : [];
  const shown = current && !showPast ? days.filter((day) => day >= today) : days;
  useEffect(() => { setShowPast(false); }, [period.from]);

  if (!days.length) return <div className="cal-list-empty">{empty}</div>;
  return (
    <div className="cal-list">
      {pastDays.length > 0 && (
        <button type="button" className="btn btn-ghost btn-sm cal-list-past" aria-expanded={showPast} onClick={() => setShowPast((value) => !value)}>
          {showPast ? 'Masquer les jours passés' : `Afficher les jours passés (${pastDays.length})`}
        </button>
      )}
      {shown.length === 0 && <p className="cal-empty-day">Plus rien de prévu ce mois-ci.</p>}
      {shown.map((day) => (
        <section key={day} className={`cal-list-day${day === today ? ' is-today' : ''}${day < today ? ' is-past' : ''}`} aria-labelledby={`cal-list-${day}`}>
          <h3 id={`cal-list-${day}`} className="cal-list-date">
            <span className="cal-list-number">{dayNumber(day)}</span>
            <span className="cal-list-name">{capitalize(longDay(day))}</span>
            {day === today && <span className="cal-today-tag">Aujourd’hui</span>}
          </h3>
          <ul className="cal-rows">{(byDay.get(day) ?? []).map((event) => <li key={event.id}><EventRow event={event} onOpen={onOpen} /></li>)}</ul>
        </section>
      ))}
    </div>
  );
}

// --- Mini-calendrier --------------------------------------------------------------------------------------------------------

/** Mois de navigation (colonne de gauche) : un jour choisi devient la date affichée, dans la vue en cours. */
export function MiniMonth({ anchor, today, period, onPick }: { anchor: string; today: string; period: Period; onPick: (day: string) => void }) {
  const [month, setMonth] = useState(firstOfMonth(anchor));
  const [active, setActive] = useState(anchor);
  const grid = useRef<HTMLDivElement>(null);
  const keepFocus = useDayFocus(grid, active);
  useEffect(() => { setMonth(firstOfMonth(anchor)); setActive(anchor); }, [anchor]);
  const shown = periodOf('month', month);
  const focusDay = active.slice(0, 7) === month.slice(0, 7) ? active : month;

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const next = dayForKey(event.key, day);
    if (!next) return;
    event.preventDefault();
    keepFocus();
    setActive(next);
    if (next < firstOfMonth(month) || next > lastOfMonth(month)) setMonth(firstOfMonth(next));
  }

  return (
    <div className="cal-mini">
      <div className="cal-mini-head">
        <strong>{monthTitle(month)}</strong>
        <span>
          <button type="button" className="icon-button cal-mini-nav" aria-label="Mois précédent" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={16} aria-hidden="true" /></button>
          <button type="button" className="icon-button cal-mini-nav" aria-label="Mois suivant" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={16} aria-hidden="true" /></button>
        </span>
      </div>
      <div className="cal-mini-grid" role="grid" aria-label={`Choisir un jour, ${monthTitle(month)}`} ref={grid}>
        <div role="row" className="cal-mini-row">
          {shown.days.slice(0, 7).map((day) => <span key={day} role="columnheader" className="cal-mini-weekday">{shortWeekday(day).slice(0, 1).toUpperCase()}</span>)}
        </div>
        {chunk(shown.days, 7).map((week) => (
          <div role="row" key={week[0]} className="cal-mini-row">
            {week.map((day) => {
              // Jour ou semaine affichés repérés dans le petit mois ; un mois entier n'a pas besoin de l'être.
              const inPeriod = period.days.length <= 7 && day >= period.from && day <= period.to;
              const classes = ['cal-mini-day', day.slice(0, 7) !== month.slice(0, 7) && 'is-outside', day === today && 'is-today', inPeriod && 'is-shown']
                .filter(Boolean).join(' ');
              return (
                <span role="gridcell" key={day}>
                  <button type="button" className={classes} data-day={day} tabIndex={day === focusDay ? 0 : -1}
                    aria-label={day === today ? `${capitalize(longDay(day))}, aujourd’hui` : capitalize(longDay(day))} aria-current={day === today ? 'date' : undefined}
                    onClick={() => onPick(day)} onKeyDown={(event) => keyboard(event, day)}>
                    {dayNumber(day)}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// --- Outils -----------------------------------------------------------------------------------------------------------------

/** Morceaux d'une ligne, chacun dans son nœud (traduit à part), séparés par « · ». */
export function Parts({ parts }: { parts: string[] }) {
  return <>{parts.map((part, index) => <span key={`${index}:${part}`}>{index > 0 && ' · '}{part}</span>)}</>;
}

export function groupByDay(events: CalendarEvent[]) {
  const map = new Map<string, CalendarEvent[]>();
  for (const event of events) map.set(event.day, [...(map.get(event.day) ?? []), event]);
  return map;
}
function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += size) rows.push(items.slice(index, index + size));
  return rows;
}
