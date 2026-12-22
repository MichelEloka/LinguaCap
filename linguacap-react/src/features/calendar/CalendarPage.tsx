/**
 * Calendrier de l'élève et du professeur (EVO-153), `/espace/calendrier[?vue=jour|semaine|mois|liste&date=AAAA-MM-JJ]`.
 *
 * Vues jour, semaine (pas sur téléphone), mois et liste (par défaut sur téléphone), « Aujourd’hui » et navigation par
 * période ; un type d'événement = une couleur et une icône, masquable dans la légende. Un clic sur un événement ouvre sa
 * fiche et son action (rejoindre, ouvrir, relever, programmer) : le calendrier mène aux écrans existants sans les
 * remplacer. Heures de Paris, avec une note quand l'appareil n'est pas à l'heure de Paris. Raccourcis quand le focus
 * est dans le calendrier : T (aujourd'hui), N et P (période suivante et précédente), J, S, M, L (vues).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarPlus, ChevronLeft, ChevronRight, Globe, RotateCcw } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Avatar, Callout, Segmented, useToast } from '../../design/kit';
import type { Profile } from '../../integration/api';
import { meetingWhen, rhythmText, type LearnerMeetings } from '../../integration/meetings';
import { useLearnerMeetings, ReportDialog } from '../meetings/meeting-parts';
import { planHint } from '../meetings/TeacherMeetingBanner';
import { eventKinds, kindPlurals, type CalendarEvent, type EventAction, type EventKind } from './calendar-model';
import {
  calendarViews, clockOf, deviceAwayFromParis, isDay, parisToday, periodOf, periodTitle, shiftAnchor, viewLabels, viewOfSlug, viewSlugs,
  type CalendarView, type Period,
} from './calendar-time';
import { EventDrawer } from './calendar-detail';
import { KindIcon, ListView, MiniMonth, MonthView, TimeGrid } from './calendar-views';
import { useLearnerCalendar, useNow, useTeacherCalendar, type CalendarData } from './use-calendar';
import './calendar.css';

const PHONE = '(max-width: 640px)';

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const change = () => setMatches(media.matches);
    change();
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, [query]);
  return matches;
}

interface Navigation {
  view: CalendarView; anchor: string; period: Period; compact: boolean; today: string;
  /** Vue, date, ou décalage d'un nombre de périodes (compté depuis l'adresse : deux appuis rapides font deux périodes). */
  go: (next: { view?: CalendarView; anchor?: string; shift?: number }) => void;
}

/** Vue de l'adresse : la semaine devient la liste sur téléphone ; par défaut, la semaine (la liste sur téléphone). */
function viewOfParams(params: URLSearchParams, compact: boolean): CalendarView {
  const asked = viewOfSlug(params.get('vue'));
  return asked === 'week' && compact ? 'list' : asked ?? (compact ? 'list' : 'week');
}
const anchorOfParams = (params: URLSearchParams, today: string) => {
  const date = params.get('date');
  return isDay(date) ? date : today;
};

/** Vue et date dans l'adresse : un retour arrière revient à la période précédente, un lien ouvre la bonne vue. */
function useNavigation(now: number): Navigation {
  const [params, setParams] = useSearchParams();
  const compact = useMedia(PHONE);
  const today = parisToday(new Date(now));
  const view = viewOfParams(params, compact);
  const anchor = anchorOfParams(params, today);
  const period = useMemo(() => periodOf(view, anchor), [view, anchor]);
  const go = useCallback((next: { view?: CalendarView; anchor?: string; shift?: number }) => {
    // L'adresse du navigateur, pas celle du dernier rendu : le routeur affiche la navigation en transition, et deux appuis
    // rapides sur « N » doivent avancer de deux périodes.
    const current = new URLSearchParams(window.location.search);
    const result = new URLSearchParams(current);
    const day = parisToday();
    const target = next.shift ? shiftAnchor(viewOfParams(current, compact), anchorOfParams(current, day), next.shift) : next.anchor;
    if (next.view) result.set('vue', viewSlugs[next.view]);
    if (target) {
      if (target === day) result.delete('date'); else result.set('date', target);
    }
    setParams(result);
  }, [setParams, compact]);
  return { view, anchor, period, compact, today, go };
}

export function CalendarPage({ token, profile }: { token: string; profile: Profile }) {
  const now = useNow();
  const navigation = useNavigation(now);
  return profile.role === 'teacher'
    ? <TeacherCalendar token={token} profile={profile} navigation={navigation} now={now} />
    : <LearnerCalendar token={token} profile={profile} navigation={navigation} now={now} />;
}

// --- Élève --------------------------------------------------------------------------------------------------------------------

function LearnerCalendar({ token, profile, navigation, now }: { token: string; profile: Profile; navigation: Navigation; now: number }) {
  const data = useLearnerCalendar(token, profile, navigation.period, now);
  const meetings = useLearnerMeetings(token, undefined, Boolean(profile.teacherId));
  const kinds = eventKinds.filter((kind) => kind !== 'meeting' || profile.teacherId || data.events.some((event) => event.kind === 'meeting'));
  return (
    <CalendarShell title="Mon calendrier" role="learner" navigation={navigation} now={now} data={data} kinds={kinds}
      description="Vos séances, rencontres, quiz, défis et échéances au même endroit. Heures de Paris."
      aside={profile.teacherId && meetings.data ? <LearnerMeetingsCard data={meetings.data} /> : null} />
  );
}

/** État des rencontres de l'élève accompagné : programmer, répondre, reprendre ou rappel du rythme. */
function LearnerMeetingsCard({ data }: { data: LearnerMeetings }) {
  if (!data.accompanied) return null;
  const series = data.series && data.series.status !== 'stopped' ? data.series : null;
  const next = data.upcoming.find((meeting) => meeting.status === 'planned');
  let title = 'Aucune rencontre fixée';
  let text = 'Une courte visio chaque semaine avec votre professeur aide à garder le rythme. C’est recommandé, jamais obligatoire.';
  let action = 'Programmer une rencontre';
  if (series?.proposal?.canAccept) [title, text, action] = ['Rencontres proposées', 'Votre professeur vous propose des rencontres en visio : répondez-lui.', 'Répondre'];
  else if (series?.proposal?.mine) [title, text, action] = ['Proposition envoyée', 'Votre proposition attend la réponse de votre professeur.', 'Voir ma proposition'];
  else if (series?.status === 'paused') [title, text, action] = ['Rencontres suspendues', 'Reprenez-les quand vous voulez, au rythme prévu.', 'Reprendre'];
  else if (series?.terms) {
    [title, text, action] = [rhythmText(series.terms), next ? `Prochaine : ${meetingWhen(next.startsAt)}` : 'Aucune rencontre prévue pour le moment.', 'Gérer mes rencontres'];
  }
  return (
    <section className="cal-side-card" aria-labelledby="cal-meetings-title">
      <p className="cal-side-kicker cal-k-meeting"><KindIcon kind="meeting" size={14} /> Rencontres en visio</p>
      <h2 id="cal-meetings-title">{title}</h2>
      <p>{text}</p>
      <Link className={`btn btn-sm ${series?.status === 'active' && !series.proposal ? 'btn-outline' : 'btn-primary'}`} to="/espace/rencontres">
        {(!series || series.status !== 'active') && <CalendarPlus size={15} aria-hidden="true" />}{action}
      </Link>
    </section>
  );
}

// --- Professeur ---------------------------------------------------------------------------------------------------------------

const TO_PLAN_SHOWN = 5;

function TeacherCalendar({ token, profile, navigation, now }: { token: string; profile: Profile; navigation: Navigation; now: number }) {
  const data = useTeacherCalendar(token, profile, navigation.period, now);
  const [report, setReport] = useState<NonNullable<CalendarEvent['report']> | null>(null);
  const toast = useToast();
  const learners = data.toPlan?.learners ?? [];
  const aside = data.toPlan && data.toPlan.accompanied > 0 ? (
    <section className="cal-side-card" aria-labelledby="cal-toplan-title">
      <p className="cal-side-kicker cal-k-meeting"><KindIcon kind="meeting" size={14} /> Rencontres en visio</p>
      <h2 id="cal-toplan-title">{learners.length ? 'À programmer' : 'Tout est programmé'}</h2>
      <p>{learners.length === 0 ? 'Chacun de vos élèves a une rencontre prévue dans les 7 jours.'
        : learners.length === 1 ? '1 élève sans rencontre prévue dans les 7 jours.' : `${learners.length} élèves sans rencontre prévue dans les 7 jours.`}
      {learners.length > 0 && <span className="cal-side-hint">Recommandé, jamais obligatoire.</span>}</p>
      {learners.length > 0 && (
        <ul className="cal-toplan">
          {learners.slice(0, TO_PLAN_SHOWN).map((item) => (
            <li key={item.learnerId}>
              <Avatar name={item.learnerName} id={item.learnerId} size={30} />
              <span className="cal-toplan-who"><strong translate="no">{item.learnerName}</strong><small>{planHint(item)}</small></span>
              <Link className="btn btn-outline btn-sm" to={`/espace/eleves/${encodeURIComponent(item.learnerId)}?onglet=rencontres&programmer=1`}
                aria-label={`Programmer une rencontre avec ${item.learnerName}`}>Programmer</Link>
            </li>
          ))}
        </ul>
      )}
      {learners.length > TO_PLAN_SHOWN && (
        <Link className="text-link cal-side-link" to="/espace/rencontres">{`Voir les ${learners.length - TO_PLAN_SHOWN} autres dans l’agenda`}</Link>
      )}
    </section>
  ) : null;
  return (
    <>
      <CalendarShell title="Calendrier" role="teacher" navigation={navigation} now={now} data={data}
        kinds={['meeting', 'live', 'challenge', 'deadline']} aside={aside}
        description="Vos rencontres avec chaque élève, vos quiz en direct, vos défis et les échéances. Heures de Paris."
        onReport={setReport} />
      {report && (
        <ReportDialog token={token} meeting={report.meeting} learnerName={report.learnerName} onClose={() => setReport(null)}
          onDone={() => { setReport(null); toast('Rencontre notée.'); data.reload(); }} />
      )}
    </>
  );
}

// --- Calendrier commun ----------------------------------------------------------------------------------------------------------

function useHiddenKinds(role: 'learner' | 'teacher') {
  const key = `linguacap-calendar-hidden:${role}`;
  const [hidden, setHidden] = useState<Set<EventKind>>(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(key) ?? '[]') as string[];
      return new Set(saved.filter((kind): kind is EventKind => (eventKinds as readonly string[]).includes(kind)));
    } catch {
      return new Set();
    }
  });
  const toggle = (kind: EventKind) => setHidden((current) => {
    const next = new Set(current);
    if (next.has(kind)) next.delete(kind); else next.add(kind);
    try { window.localStorage.setItem(key, JSON.stringify([...next])); } catch { /* stockage indisponible : réglage de la visite */ }
    return next;
  });
  return { hidden, toggle };
}

const moveLabels: Record<CalendarView, [string, string]> = {
  day: ['Jour précédent', 'Jour suivant'], week: ['Semaine précédente', 'Semaine suivante'], month: ['Mois précédent', 'Mois suivant'],
  list: ['Mois précédent', 'Mois suivant'],
};

const shortcuts: { keys: string[]; label: string }[] = [
  { keys: ['T'], label: 'Aujourd’hui' }, { keys: ['P', 'N'], label: 'Période précédente, suivante' },
  { keys: ['J', 'S', 'M', 'L'], label: 'Jour, semaine, mois, liste' }, { keys: ['←', '→', '↑', '↓'], label: 'Changer de jour dans le mois' },
];

function CalendarShell({ title, description, role, navigation, now, data, kinds, aside, onReport }: {
  title: string; description: string; role: 'learner' | 'teacher'; navigation: Navigation; now: number; data: CalendarData;
  kinds: EventKind[]; aside: ReactNode; onReport?: (report: NonNullable<CalendarEvent['report']>) => void;
}) {
  const { view, anchor, period, compact, today, go } = navigation;
  const { hidden, toggle } = useHiddenKinds(role);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [active, setActive] = useState(anchor);
  const board = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { setActive((current) => (current >= period.from && current <= period.to && view !== 'day' ? current : anchor)); }, [anchor, period, view]);

  const visible = useMemo(() => data.events.filter((event) => !hidden.has(event.kind)), [data.events, hidden]);
  const counts = useMemo(() => {
    const map = new Map<EventKind, number>();
    for (const event of data.events) map.set(event.kind, (map.get(event.kind) ?? 0) + 1);
    return map;
  }, [data.events]);
  // L'événement ouvert suit les relectures (état, lien de la visio) ; disparu de la période, la fiche se ferme.
  const shown = selected ? data.events.find((event) => event.id === selected.id) ?? selected : null;

  // Après un changement de vue ou de période demandé dans le calendrier, l'élément qui avait le focus (jour du mois,
  // bouton d'une vue) peut avoir disparu : le focus passe alors au titre de la période, une fois la nouvelle vue affichée.
  const refocusUntil = useRef(0);
  const keepFocus = () => { refocusUntil.current = Date.now() + 1000; };
  useEffect(() => {
    if (Date.now() > refocusUntil.current) return;
    refocusUntil.current = 0;
    if (!board.current?.contains(document.activeElement)) heading.current?.focus();
  }, [view, period.from, period.to]);
  const move = (delta: number) => { go({ shift: delta }); keepFocus(); };
  const goToday = () => { go({ anchor: today }); setActive(today); keepFocus(); };
  const show = (next: CalendarView) => { if (next !== view) { go({ view: next, ...(next === 'day' ? { anchor: active } : {}) }); keepFocus(); } };
  const openDay = (day: string) => { go({ view: 'day', anchor: day }); keepFocus(); };
  const changeActive = (day: string) => {
    setActive(day);
    if (day < period.from || day > period.to || (view === 'month' && day.slice(0, 7) !== anchor.slice(0, 7))) go({ anchor: day });
  };

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"], dialog')) return;
    const key = event.key.toLowerCase();
    const actions: Record<string, () => void> = {
      t: goToday, n: () => move(1), p: () => move(-1), j: () => show('day'), m: () => show('month'), l: () => show('list'),
      ...(compact ? {} : { s: () => show('week') }),
    };
    if (!actions[key]) return;
    event.preventDefault();
    actions[key]();
  }

  function run(action: EventAction) {
    if (action.run === 'report' && shown?.report && onReport) {
      const report = shown.report;
      setSelected(null);
      onReport(report);
    }
  }

  const views = calendarViews.filter((item) => !(compact && item === 'week')).map((item) => ({ value: item, label: viewLabels[item] }));
  const nowIso = new Date(now).toISOString();
  const emptyText = data.loading ? 'Chargement du calendrier…' : hidden.size && data.events.length
    ? 'Rien à afficher : des types d’événements sont masqués dans la légende.' : `Rien de prévu en ${periodTitle({ ...period, view: 'month' }).toLowerCase()}.`;
  const [previousLabel, nextLabel] = moveLabels[view];

  return (
    <div className="cal-page lc-enter">
      <PageHeading title={title} description={description} />
      {deviceAwayFromParis(new Date(now)) && (
        <p className="cal-zone"><Globe size={15} aria-hidden="true" /> <span>{`Les heures sont celles de Paris (il y est ${clockOf(nowIso)}), pas celles de votre appareil.`}</span></p>
      )}
      {data.failures.length > 0 && (
        <div role="alert" className="cal-alert">
          <Callout tone="warning" title="Calendrier incomplet">
            <p>Ces informations n’ont pas pu être lues pour le moment ; le reste du calendrier est à jour :</p>
            <ul className="cal-alert-list">{data.failures.map((item) => <li key={item}>{item}</li>)}</ul>
            <button type="button" className="btn btn-outline btn-sm" onClick={data.reload}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout>
        </div>
      )}
      <div className={`cal-layout${aside ? ' has-extra' : ''}`}>
        <section className="cal-board" ref={board} aria-labelledby="cal-period" onKeyDown={keyboard}>
          <header className="cal-toolbar">
            <div className="cal-nav">
              <button type="button" className="btn btn-outline btn-sm cal-today" onClick={goToday} aria-keyshortcuts="T">Aujourd’hui</button>
              <span className="cal-arrows">
                <button type="button" className="icon-button" onClick={() => move(-1)} aria-label={previousLabel} aria-keyshortcuts="P">
                  <ChevronLeft size={19} aria-hidden="true" />
                </button>
                <button type="button" className="icon-button" onClick={() => move(1)} aria-label={nextLabel} aria-keyshortcuts="N">
                  <ChevronRight size={19} aria-hidden="true" />
                </button>
              </span>
              <h2 id="cal-period" className="cal-title" ref={heading} tabIndex={-1} aria-live="polite">{periodTitle(period)}</h2>
            </div>
            <Segmented options={views} value={view} onChange={show} label="Affichage du calendrier" />
          </header>
          <div className="cal-legend" role="group" aria-label="Types d’événements affichés">
            {kinds.map((kind) => (
              <button key={kind} type="button" className={`cal-legend-item cal-k-${kind}`} aria-pressed={!hidden.has(kind)} onClick={() => toggle(kind)}>
                <span className="cal-legend-swatch" aria-hidden="true"><KindIcon kind={kind} size={12} /></span>
                {kindPlurals[kind]}
                {counts.get(kind) ? <span className="cal-legend-count">{counts.get(kind)}</span> : null}
              </button>
            ))}
          </div>
          {data.loading && <p className="cal-loading" role="status"><span className="sr-only">Chargement du calendrier…</span></p>}
          <div className="cal-view">
            {view === 'month' && (
              <MonthView period={period} events={visible} today={today} active={active} compact={compact} onActive={changeActive}
                onOpenDay={openDay} onOpen={setSelected} />
            )}
            {(view === 'week' || view === 'day') && (
              <TimeGrid period={period} events={visible} today={today} now={now} onOpen={setSelected} onOpenDay={openDay} />
            )}
            {view === 'list' && <ListView period={period} events={visible} today={today} onOpen={setSelected} empty={<p>{emptyText}</p>} />}
          </div>
          {view === 'day' && !data.loading && visible.length === 0 && <p className="cal-day-empty">{hidden.size && data.events.length ? emptyText : 'Rien de prévu ce jour-là.'}</p>}
        </section>
        <aside className="cal-aside" aria-label="Navigation et rappels du calendrier">
          <MiniMonth anchor={anchor} today={today} period={period} onPick={(day) => { go({ anchor: day }); setActive(day); }} />
          {aside}
          <section className="cal-keys" aria-labelledby="cal-keys-title">
            <h2 id="cal-keys-title">Raccourcis clavier</h2>
            <dl>
              {shortcuts.map((item) => (
                <div key={item.label}><dt>{item.keys.map((key) => <kbd key={key}>{key}</kbd>)}</dt><dd>{item.label}</dd></div>
              ))}
            </dl>
          </section>
        </aside>
      </div>
      {shown && <EventDrawer event={shown} onClose={() => setSelected(null)} onRun={run} />}
    </div>
  );
}

