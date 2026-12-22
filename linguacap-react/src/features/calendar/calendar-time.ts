/**
 * Calendrier (EVO-153) : jours, périodes et heures de Paris. Un jour se manipule en chaîne « AAAA-MM-JJ » (jour de
 * Paris), jamais en Date locale : l'appareil peut être réglé sur un autre fuseau, le calendrier reste à l'heure de Paris
 * comme le planning, les rencontres et les quiz.
 */
import { addParisDays, clockText, parisParts, parisToday } from '../../integration/meetings';

export type CalendarView = 'day' | 'week' | 'month' | 'list';
export const calendarViews: readonly CalendarView[] = ['day', 'week', 'month', 'list'];
/** Valeur du paramètre `vue` de l'adresse. */
export const viewSlugs: Record<CalendarView, string> = { day: 'jour', week: 'semaine', month: 'mois', list: 'liste' };
export const viewLabels: Record<CalendarView, string> = { day: 'Jour', week: 'Semaine', month: 'Mois', list: 'Liste' };
export const viewOfSlug = (slug: string | null): CalendarView | null =>
  (Object.entries(viewSlugs).find(([, value]) => value === slug)?.[0] as CalendarView | undefined) ?? null;

const DAY_MS = 86_400_000;
const pad = (value: number) => String(value).padStart(2, '0');
const noon = (day: string) => new Date(`${day}T12:00:00Z`);

export { parisToday };
export const addDays = addParisDays;
export const isDay = (value: string | null): value is string =>
  Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(noon(value).getTime()) && noon(value).toISOString().slice(0, 10) === value);

/** Jour de Paris d'un instant. */
export const parisDay = (iso: string) => parisParts(iso).day;
/** Minutes écoulées depuis minuit (Paris) à cet instant. */
export function parisMinutes(iso: string) {
  const { time } = parisParts(iso);
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}
/** Jour de la semaine d'un jour : 1 = lundi … 7 = dimanche. */
export function weekdayOf(day: string) {
  const value = noon(day).getUTCDay();
  return value === 0 ? 7 : value;
}
export const mondayOf = (day: string) => addDays(day, 1 - weekdayOf(day));
export const firstOfMonth = (day: string) => `${day.slice(0, 7)}-01`;
export function lastOfMonth(day: string) {
  const [year, month] = day.split('-').map(Number);
  return `${day.slice(0, 7)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
}
/** Même quantième n mois plus tard (ramené au dernier jour d'un mois plus court). */
export function addMonths(day: string, months: number) {
  const [year, month, date] = day.split('-').map(Number);
  const total = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  const last = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  return `${nextYear}-${pad(nextMonth)}-${pad(Math.min(date, last))}`;
}
export const daysBetween = (from: string, to: string) => Math.round((noon(to).getTime() - noon(from).getTime()) / DAY_MS);
export function dayList(from: string, to: string) {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** Période affichée : jours de Paris lus (from et to inclus). */
export interface Period { view: CalendarView; anchor: string; from: string; to: string; days: string[] }

export function periodOf(view: CalendarView, anchor: string): Period {
  let from = anchor;
  let to = anchor;
  if (view === 'week') {
    from = mondayOf(anchor);
    to = addDays(from, 6);
  } else if (view === 'month') {
    from = mondayOf(firstOfMonth(anchor));
    to = addDays(mondayOf(lastOfMonth(anchor)), 6);
  } else if (view === 'list') {
    from = firstOfMonth(anchor);
    to = lastOfMonth(anchor);
  }
  return { view, anchor, from, to, days: dayList(from, to) };
}

/** Période précédente ou suivante : un jour, une semaine ou un mois. */
export function shiftAnchor(view: CalendarView, anchor: string, delta: number) {
  if (view === 'day') return addDays(anchor, delta);
  if (view === 'week') return addDays(anchor, 7 * delta);
  return addMonths(anchor, delta);
}

// --- Textes -------------------------------------------------------------------------------------------------------------

const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options });
const longDayFormat = format({ weekday: 'long', day: 'numeric', month: 'long' });
const longDayYearFormat = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const monthFormat = format({ month: 'long', year: 'numeric' });
const shortWeekdayFormat = format({ weekday: 'short' });
const longWeekdayFormat = format({ weekday: 'long' });
const dayMonthFormat = format({ day: 'numeric', month: 'long' });
const dayMonthYearFormat = format({ day: 'numeric', month: 'long', year: 'numeric' });
const shortDayMonthFormat = format({ day: 'numeric', month: 'short' });

export const capitalize = (text: string) => (text ? text[0].toLocaleUpperCase('fr-FR') + text.slice(1) : text);
/** « mardi 22 décembre ». */
export const longDay = (day: string) => longDayFormat.format(noon(day));
/** « mardi 22 décembre 2026 ». */
export const longDayYear = (day: string) => longDayYearFormat.format(noon(day));
/** « 22 décembre 2026 ». */
export const dayMonthYear = (day: string) => dayMonthYearFormat.format(noon(day));
/** « 22 déc. ». */
export const shortDayMonth = (day: string) => shortDayMonthFormat.format(noon(day));
/** « lun. » */
export const shortWeekday = (day: string) => shortWeekdayFormat.format(noon(day)).replace('.', '');
export const longWeekday = (day: string) => longWeekdayFormat.format(noon(day));
export const dayNumber = (day: string) => String(Number(day.slice(8, 10)));
/** « Décembre 2026 ». */
export const monthTitle = (day: string) => capitalize(monthFormat.format(noon(day)));

/** Titre de la période : « Mardi 22 décembre 2026 », « 21 – 27 décembre 2026 », « Décembre 2026 ». */
export function periodTitle(period: Period) {
  if (period.view === 'day') return capitalize(longDayYear(period.anchor));
  if (period.view === 'month' || period.view === 'list') return monthTitle(period.anchor);
  const { from, to } = period;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8, 10))} – ${dayMonthYear(to)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${dayMonthFormat.format(noon(from))} – ${dayMonthYear(to)}`;
  return `${dayMonthYear(from)} – ${dayMonthYear(to)}`;
}

/** « 18 h », « 18 h 30 » (Paris). */
export const clockOf = (iso: string) => clockText(parisParts(iso).time);
/** « 18 h – 18 h 45 » (Paris). */
export const slotOf = (start: string, end: string | null) => (end && end !== start ? `${clockOf(start)} – ${clockOf(end)}` : clockOf(start));

/** Heure de l'appareil différente de celle de Paris à cet instant (voyage, réglage) : le calendrier le signale. */
export function deviceAwayFromParis(now = new Date()) {
  const paris = parisParts(now);
  const local = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return local !== `${paris.day} ${paris.time}`;
}
