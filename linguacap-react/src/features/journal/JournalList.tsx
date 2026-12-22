/*
 * Journal « qui a fait quoi » (EVO-099), composant commun aux trois lectures : journal de l'administration, historique
 * d'un élève (fiche) et onglet « Journal » de « Mon école ». La page hôte fournit la fonction de lecture (`read`) et les
 * listes de ses filtres ; le composant groupe les entrées par jour (heure de Paris), montre l'auteur « Prénom Nom ·
 * École », la phrase, l'élève concerné, et charge les pages suivantes avec le curseur. Une entrée ne porte jamais le
 * texte d'un message ; le supra administrateur n'y figure jamais (le service l'exclut).
 *
 * Exemple (« Mon école ›  Journal ») :
 *   <JournalList label="Journal de l’école"
 *     read={(filters, cursor) => fetchSchoolJournal(token, school.id, filters, cursor)}
 *     filters={{ actors: school.teachers.map((t) => ({ id: t.id, name: t.displayName })), dates: true }} />
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, History, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { Avatar, Callout, SkeletonCard } from '../../design/kit';
import { DateField, SelectField } from '../../design/kit-form';
import { journalProducers, type JournalEntry, type JournalFilters, type JournalReader } from '../../integration/journal';
import { getError } from '../pilot/admin-common';
import './journal.css';

/** Personne ou école proposée par un filtre. `group` range les auteurs (« Professeurs », « Élèves »…). */
export interface JournalOption { id: string; name: string; group?: string }

export interface JournalListProps {
  /** Lecture d'une page (filtres, curseur null pour la première) ; gardée dans une référence : une fonction recréée à chaque rendu ne relit rien. */
  read: JournalReader;
  /** Filtres proposés : listes d'auteurs, d'élèves, d'écoles (absentes ou vides : pas de filtre), type d'action, dates. */
  filters?: { actors?: JournalOption[]; learners?: JournalOption[]; schools?: JournalOption[]; types?: boolean; dates?: boolean };
  /** Filtres appliqués au départ (élève d'un lien, par exemple). */
  initialFilters?: JournalFilters;
  /** Montre l'élève concerné (« Élève : Nora Lefèvre »). Faux dans l'historique d'un élève. */
  showLearner?: boolean;
  /** Adresse de la fiche d'un élève (le nom devient un lien) ; null : pas de lien. */
  learnerHref?: (learnerId: string) => string | null;
  /** Nom accessible de la liste (« Journal de l’école »). */
  label?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Change de valeur pour relire la première page (bouton « Actualiser » de la page hôte, par exemple). */
  reloadKey?: unknown;
}

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; entries: JournalEntry[]; next: string | null };

const PARIS = 'Europe/Paris';
const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: PARIS, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, weekday: 'long', day: 'numeric', month: 'long' });
const dayYearFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, hour: '2-digit', minute: '2-digit' });
const fullFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, dateStyle: 'full', timeStyle: 'short' });

const dayKey = (value: string | number) => dayKeyFormat.format(new Date(value));

/** « Aujourd’hui », « Hier », « Lundi 14 décembre » (année ajoutée si elle diffère). */
function dayTitle(key: string, sample: string, now = Date.now()) {
  if (key === dayKey(now)) return 'Aujourd’hui';
  if (key === dayKey(now - 86_400_000)) return 'Hier';
  const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
  const text = (sameYear ? dayFormat : dayYearFormat).format(new Date(sample));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function groupByDay(entries: JournalEntry[]) {
  const days: { key: string; entries: JournalEntry[] }[] = [];
  for (const entry of entries) {
    const key = dayKey(entry.occurredAt);
    const last = days[days.length - 1];
    if (last && last.key === key) last.entries.push(entry); else days.push({ key, entries: [entry] });
  }
  return days;
}

const clean = (filters: JournalFilters): JournalFilters =>
  Object.fromEntries(Object.entries(filters).filter(([, value]) => typeof value === 'string' && value !== '')) as JournalFilters;

export function JournalList({
  read, filters: offered = {}, initialFilters = {}, showLearner = true, learnerHref, label = 'Journal des actions',
  emptyTitle = 'Aucune action à afficher', emptyDescription = 'Les actions des professeurs, des élèves et de l’administration apparaîtront ici, les plus récentes d’abord.',
  reloadKey,
}: JournalListProps) {
  const reader = useRef(read);
  reader.current = read;
  const [filters, setFilters] = useState<JournalFilters>(() => clean(initialFilters));
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [more, setMore] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  const sequence = useRef(0);
  const filterKey = JSON.stringify(filters);

  useEffect(() => {
    const ticket = ++sequence.current;
    setLoad({ status: 'loading' });
    setMore({ busy: false, error: '' });
    reader.current(JSON.parse(filterKey) as JournalFilters, null).then(
      (page) => { if (ticket === sequence.current) setLoad({ status: 'ready', entries: page.entries, next: page.nextCursor }); },
      (problem: unknown) => { if (ticket === sequence.current) setLoad({ status: 'error', message: getError(problem) }); },
    );
  }, [filterKey, reloadKey]);

  async function loadMore() {
    if (load.status !== 'ready' || !load.next || more.busy) return;
    const ticket = sequence.current;
    setMore({ busy: true, error: '' });
    try {
      const page = await reader.current(filters, load.next);
      if (ticket !== sequence.current) return;
      setLoad({ status: 'ready', entries: [...load.entries, ...page.entries.filter((entry) => !load.entries.some((known) => known.id === entry.id))], next: page.nextCursor });
      setMore({ busy: false, error: '' });
    } catch (problem) {
      if (ticket === sequence.current) setMore({ busy: false, error: getError(problem) });
    }
  }

  const set = (key: keyof JournalFilters, value: string) => setFilters((current) => clean({ ...current, [key]: value }));
  const activeCount = Object.keys(filters).length;
  const active = activeCount > 0;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = `jr-filters-${useId().replace(/:/g, '')}`;
  const days = useMemo(() => (load.status === 'ready' ? groupByDay(load.entries) : []), [load]);
  const hasFilters = Boolean(offered.actors?.length || offered.learners?.length || offered.schools?.length || offered.types || offered.dates);

  return (
    <div className="jr">
      {hasFilters && (
        // Sur téléphone, les filtres se replient derrière « Filtres » : le journal reste visible dès l'arrivée.
        <button type="button" className="btn btn-outline jr-filters-toggle" aria-expanded={filtersOpen} aria-controls={filtersId}
          onClick={() => setFiltersOpen((open) => !open)}>
          <SlidersHorizontal size={17} aria-hidden="true" /> Filtres
          {activeCount > 0 && <span className="jr-filters-count">{activeCount}</span>}
        </button>
      )}
      {hasFilters && (
        <div id={filtersId} className={`jr-filters${filtersOpen ? ' is-open' : ''}`} role="group" aria-label="Filtres du journal">
          {offered.actors && offered.actors.length > 0 && (
            <SelectField label="Auteur" value={filters.actorId ?? ''} onChange={(event) => set('actorId', event.target.value)}>
              <option value="">Tous les auteurs</option>
              <OptionList options={offered.actors} />
            </SelectField>
          )}
          {offered.learners && offered.learners.length > 0 && (
            <SelectField label="Élève" value={filters.learnerId ?? ''} onChange={(event) => set('learnerId', event.target.value)}>
              <option value="">Tous les élèves</option>
              <OptionList options={offered.learners} />
            </SelectField>
          )}
          {offered.schools && offered.schools.length > 0 && (
            <SelectField label="École" value={filters.schoolId ?? ''} onChange={(event) => set('schoolId', event.target.value)}>
              <option value="">Toutes les écoles</option>
              <OptionList options={offered.schools} />
            </SelectField>
          )}
          {offered.types && (
            <SelectField label="Type d’action" value={filters.type ?? ''} onChange={(event) => set('type', event.target.value)}
              options={[{ value: '', label: 'Tous les types' }, ...journalProducers.map((producer) => ({ value: producer.value, label: producer.label }))]} />
          )}
          {offered.dates && (
            <>
              <DateField label="Du" value={filters.from ?? ''} max={filters.to || undefined} onChange={(event) => set('from', event.target.value)} />
              <DateField label="Au" value={filters.to ?? ''} min={filters.from || undefined} onChange={(event) => set('to', event.target.value)} />
            </>
          )}
          {active && (
            <button type="button" className="btn btn-ghost btn-sm jr-reset" onClick={() => setFilters({})}>
              <X size={15} aria-hidden="true" /> Effacer les filtres
            </button>
          )}
        </div>
      )}

      {load.status === 'loading' ? <SkeletonCard lines={5} label="Chargement du journal…" />
        : load.status === 'error' ? <div role="alert"><Callout tone="warning">{load.message}</Callout></div>
        : load.entries.length === 0 ? (
          <EmptyState icon={active ? <CalendarRange size={26} /> : <History size={26} />}
            title={active ? 'Aucune action pour ces filtres' : emptyTitle}
            description={active ? 'Élargissez la période ou retirez un filtre.' : emptyDescription} />
        ) : (
          <div className="jr-days" aria-label={label} role="region">
            {days.map((day) => (
              <section key={day.key} className="jr-day" aria-labelledby={`jr-day-${day.key}`}>
                <h3 id={`jr-day-${day.key}`} className="jr-day-title">{dayTitle(day.key, day.entries[0].occurredAt)}</h3>
                <ol className="jr-entries">
                  {day.entries.map((entry) => (
                    <JournalItem key={entry.id} entry={entry} showLearner={showLearner} learnerHref={learnerHref} />
                  ))}
                </ol>
              </section>
            ))}
            {more.error && <div role="alert"><Callout tone="warning">{more.error}</Callout></div>}
            {load.next ? (
              <button type="button" className="btn btn-outline jr-more" onClick={() => void loadMore()} disabled={more.busy}>
                <RefreshCw size={16} aria-hidden="true" />
                {more.busy ? 'Chargement…' : 'Voir les actions plus anciennes'}
              </button>
            ) : <p className="jr-end">Début du journal.</p>}
          </div>
        )}
    </div>
  );
}

function OptionList({ options }: { options: JournalOption[] }) {
  const groups = new Map<string, JournalOption[]>();
  for (const option of options) {
    const key = option.group ?? '';
    groups.set(key, [...(groups.get(key) ?? []), option]);
  }
  return (
    <>
      {[...groups.entries()].map(([group, items]) => {
        const list = items.map((option) => <option key={option.id} value={option.id} translate="no">{option.name}</option>);
        return group ? <optgroup key={group} label={group}>{list}</optgroup> : list;
      })}
    </>
  );
}

function JournalItem({ entry, showLearner, learnerHref }: { entry: JournalEntry; showLearner: boolean; learnerHref?: (id: string) => string | null }) {
  const { actor, learner, target, school } = entry;
  const author = actor.schoolName ? `${actor.name} · ${actor.schoolName}` : actor.name;
  const learnerName = showLearner ? learner?.name ?? null : null;
  const learnerLink = learnerName && learner?.id && learnerHref ? learnerHref(learner.id) : null;
  const targetName = target?.name && target.name !== learner?.name && target.name !== actor.name ? target.name : null;
  const schoolName = school?.name && school.name !== actor.schoolName ? school.name : null;
  return (
    <li className="jr-entry">
      <Avatar name={actor.name} id={actor.id ?? undefined} size={34} />
      <div className="jr-entry-main">
        <p className="jr-line">
          <strong className="jr-author" translate="no">{author}</strong>
          <span className="jr-summary">{entry.summary}</span>
        </p>
        {(learnerName || targetName || schoolName) && (
          <p className="jr-refs">
            {learnerName && (
              <span><span>Élève :</span> {learnerLink ? <Link to={learnerLink} translate="no">{learnerName}</Link> : <span translate="no">{learnerName}</span>}</span>
            )}
            {targetName && <span><span>Concerne :</span> <span translate="no">{targetName}</span></span>}
            {schoolName && <span><span>École :</span> <span translate="no">{schoolName}</span></span>}
          </p>
        )}
      </div>
      <time className="jr-time" dateTime={entry.occurredAt} title={fullFormat.format(new Date(entry.occurredAt))}>{timeFormat.format(new Date(entry.occurredAt))}</time>
    </li>
  );
}
