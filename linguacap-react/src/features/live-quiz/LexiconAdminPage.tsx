/**
 * Lexique LinguaKlar des jeux côté administration (EVO-160), `/espace/quiz-linguaklar/lexique` (droit « Quiz LinguaKlar »,
 * celui des quiz et des défis LinguaKlar) :
 *
 * - « Mots » : les mots qui entrent à chaque niveau (mots des cours publiés, pluriels et formes compris ; mots ajoutés
 *   par l'équipe ; mots signalés acceptés), recherche et filtres (source, thème de Stadt, Land, Fluss, état) ; ajouter,
 *   modifier, masquer et rétablir un mot ; un mot des cours ne se règle que par ses thèmes et son état ;
 * - « Signalements » (`?onglet=signalements`) : mots que des élèves pensent exister, réunis par mot ; accepter (niveau,
 *   article, traduction, thèmes) ou refuser (motif de la liste courte) ; chaque élève reçoit un avis. Un mot accepté
 *   compte pour les parties suivantes de tous les élèves, jamais pour les scores déjà enregistrés.
 *
 * Aucune liste de mots extérieure : le lexique ne se nourrit que des cours, de l'équipe et des signalements acceptés.
 * Formulaires dans un Drawer (kit EVO-148).
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookA, Check, EyeOff, Flag, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { Badge, PageHeading, type BadgeTone } from '../../components/ui';
import { Callout, Drawer, SearchField, Segmented, SkeletonCard, TabPanel, Tabs, useToast } from '../../design/kit';
import {
  Checkbox, FormActions, FormSection, RadioList, SelectField, SubmitButton, TextField,
} from '../../design/kit-form';
import { useLive } from '../../integration/live';
import { parisWhen } from '../../integration/live-linguaklar';
import { activeLocale } from '../../i18n/locale';
import {
  acceptWordReport, addLexiconWord, fetchLexicon, fetchWordReports, hideLexiconWord, lexiconParts, partLabels, refuseWordReport,
  reportGameLabels, restoreLexiconWord, setCourseWord, sourceLabels, stateLabels, updateLexiconWord, type LexiconPage, type LexiconPart,
  type LexiconQueue, type LexiconReason, type LexiconReportGroup, type LexiconSource, type LexiconState, type LexiconTheme, type LexiconWord,
  type LexiconWordRequest,
} from '../../integration/lexicon';
import { errorText, plural } from '../exchanges/common';
import '../games/games.css';
import './live-quiz.css';
import './quiz-banks.css';
import './lexicon.css';

type Tab = 'mots' | 'signalements';
type Article = 'der' | 'die' | 'das';
const sourceTones: Record<LexiconSource, BadgeTone> = { course: 'neutral', team: 'blue', report: 'violet' };
const shownWord = (word: { word: string; article: string | null }) => (word.article ? `${word.article} ${word.word}` : word.word);
const english = () => activeLocale() === 'en';
/** Libellé d'un thème selon la langue de l'interface (libellé allemand en appoint). */
const themeName = (theme: LexiconTheme | undefined, id: string) => (theme ? (english() ? theme.labelEn : theme.labelFr) || theme.label : id);
const partName = (part: string) => partLabels[part as LexiconPart] ?? part;
const reasonName = (reasons: LexiconReason[], id: string | null) => reasons.find((reason) => reason.id === id)?.label ?? id ?? '';

export function LexiconAdminPage({ token }: { token: string }) {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('onglet') === 'signalements' ? 'signalements' : 'mots';
  const [pending, setPending] = useState<number | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [level, setLevel] = useState('A1');
  const [version, setVersion] = useState(0);
  const [themes, setThemes] = useState<LexiconTheme[]>([]);
  const changeTab = (value: string) => setParams(value === 'signalements' ? { onglet: 'signalements' } : {}, { replace: true });

  return (
    <div className="staff-page lq-lk-page lq-lk-admin lx-page">
      <Link className="study-back qb-back" to="/espace/quiz-linguaklar"><ArrowLeft size={16} aria-hidden="true" /> Quiz LinguaKlar</Link>
      <PageHeading eyebrow="Quiz LinguaKlar" title="Lexique des jeux"
        description="Les mots que reconnaissent les jeux de lettres et Stadt, Land, Fluss, niveau par niveau : ceux des cours publiés, ceux que l’équipe ajoute et les mots signalés acceptés. Aucune liste de mots extérieure."
        action={<button type="button" className="btn btn-primary" onClick={() => setAdding(level)}><Plus size={17} aria-hidden="true" /> Ajouter un mot</button>} />
      <Tabs label="Parties du lexique" idPrefix="lx" value={tab} onChange={changeTab} tabs={[
        { id: 'mots', label: 'Mots', icon: <BookA size={16} aria-hidden="true" /> },
        { id: 'signalements', label: 'Signalements', icon: <Flag size={16} aria-hidden="true" />, ...(pending ? { count: pending } : {}) },
      ]} />
      <TabPanel id={tab} idPrefix="lx">
        {tab === 'mots'
          ? <WordsPanel token={token} level={level} onLevel={setLevel} version={version} onPending={setPending} onThemes={setThemes} />
          : <ReportsPanel token={token} onPending={setPending} onThemes={setThemes} onDecided={() => setVersion((value) => value + 1)} />}
      </TabPanel>
      {adding && (
        <WordDrawer token={token} levels={LEVEL_CODES} initial={null} levelCode={adding} themes={themes} onClose={() => setAdding(null)}
          onSaved={(word) => { setAdding(null); setLevel(word.levelCode); setVersion((value) => value + 1); if (tab !== 'mots') changeTab('mots'); }} />
      )}
    </div>
  );
}

/** Niveaux d'un mot ajouté (le service accepte tous les niveaux du CECRL). */
const LEVEL_CODES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

// ---------------------------------------------------------------------------------------------------------------------
// Mots
// ---------------------------------------------------------------------------------------------------------------------

function WordsPanel({ token, level, onLevel, version, onPending, onThemes }: {
  token: string; level: string; onLevel: (level: string) => void; version: number; onPending: (count: number) => void;
  onThemes: (themes: LexiconTheme[]) => void;
}) {
  const toast = useToast();
  const [source, setSource] = useState<LexiconSource | ''>('');
  const [theme, setTheme] = useState('');
  const [state, setState] = useState<LexiconState | ''>('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<LexiconWord | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(search.trim()); setOffset(0); }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const key = `lexicon|${level}|${source}|${theme}|${state}|${query}|${offset}|${version}`;
  const live = useLive(key, () => fetchLexicon(token, { level, source, state, theme, q: query, offset }), { kinds: ['games'] });
  const last = useRef<LexiconPage | null>(null);
  if (live.data) last.current = live.data;
  const data = live.data ?? last.current;
  useEffect(() => { if (live.data) { onPending(live.data.pendingReports); onThemes(live.data.themes); } }, [live.data, onPending, onThemes]);
  const themes = data?.themes ?? [];
  const levelInfo = data?.levels.find((item) => item.levelCode === level);
  const filtered = Boolean(source || theme || state || query);
  const resetPage = () => setOffset(0);

  async function toggle(word: LexiconWord) {
    const hide = word.state === 'active';
    setBusy(word.key);
    setProblem('');
    try {
      if (word.source === 'course') {
        await setCourseWord(token, { levelCode: word.levelCode, word: word.word, article: word.article, themes: word.themes, state: hide ? 'hidden' : 'active' });
      } else if (word.id) {
        await (hide ? hideLexiconWord(token, word.id) : restoreLexiconWord(token, word.id));
      }
      toast(hide ? `« ${shownWord(word)} » est masqué : il ne compte plus dans les jeux, dès la prochaine partie.`
        : `« ${shownWord(word)} » est rétabli : il compte de nouveau dans les jeux, dès la prochaine partie.`);
      void live.reload();
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="lx-panel">
      <div className="lx-levels">
        <Segmented label="Niveau du lexique" value={level} onChange={(value) => { onLevel(value); resetPage(); }}
          options={(data?.levels.map((item) => item.levelCode) ?? LEVEL_CODES.slice(0, 4)).map((code) => ({ value: code, label: code }))} />
        {levelInfo && (
          <p className="lx-level-facts muted">{[`Mots qui entrent au niveau ${level} (les niveaux suivants les gardent)`,
            ...(levelInfo.added ? [plural(levelInfo.added, 'mot ajouté', 'mots ajoutés')] : []),
            ...(levelInfo.hidden ? [plural(levelInfo.hidden, 'mot masqué', 'mots masqués')] : []),
            ...(levelInfo.reports ? [plural(levelInfo.reports, 'mot signalé', 'mots signalés')] : [])].join(' · ')}</p>
        )}
      </div>
      <div className="qb-toolbar lx-toolbar">
        <SearchField label="Rechercher un mot" placeholder="Mot, pluriel ou traduction" value={search} onChange={setSearch} />
        <SelectField label="Source" hideLabel value={source} className="lx-filter" onChange={(event) => { setSource(event.target.value as LexiconSource | ''); resetPage(); }}
          options={[{ value: '', label: 'Toutes les sources' }, ...(['course', 'team', 'report'] as LexiconSource[]).map((value) => ({ value, label: sourceLabels[value] }))]} />
        <SelectField label="Thème de Stadt, Land, Fluss" hideLabel value={theme} className="lx-filter" onChange={(event) => { setTheme(event.target.value); resetPage(); }}
          options={[{ value: '', label: 'Tous les thèmes' }, { value: 'none', label: 'Sans thème' }, ...themes.map((item) => ({ value: item.id, label: themeName(item, item.id) }))]} />
        <SelectField label="État" hideLabel value={state} className="lx-filter" onChange={(event) => { setState(event.target.value as LexiconState | ''); resetPage(); }}
          options={[{ value: '', label: 'Actifs et masqués' }, { value: 'active', label: stateLabels.active }, { value: 'hidden', label: stateLabels.hidden }]} />
      </div>
      {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      {!data ? (live.error ? <div role="alert"><Callout tone="warning" title="Lexique indisponible"><p>{errorText(live.error)}</p></Callout></div>
        : <SkeletonCard lines={6} label="Chargement du lexique…" />) : (
        <>
          <p className="qb-count" aria-live="polite">{data.total === 0 ? 'Aucun mot' : data.total <= data.limit ? plural(data.total, 'mot', 'mots')
            : `Mots ${data.offset + 1} à ${Math.min(data.total, data.offset + data.limit)} sur ${data.total}`}</p>
          {data.words.length === 0 ? (
            <p className="gm-muted">{filtered ? 'Aucun mot ne correspond à ces filtres.' : `Aucun mot n’entre encore au niveau ${level} : publiez son cours ou ajoutez des mots.`}</p>
          ) : (
            <ul className="lq-lk-list lq-lk-admin-list lx-words">
              {data.words.map((word) => (
                <li key={`${word.key}|${word.source}`} className={word.state === 'hidden' ? 'is-hidden' : undefined}>
                  <span>
                    <strong lang="de" translate="no">{shownWord(word)}{word.plural && word.plural !== word.word ? <span className="lx-plural">{`, die ${word.plural}`}</span> : null}</strong>
                    <small className="muted">{[partName(word.partOfSpeech), english() && word.translationEn ? word.translationEn : word.translation].filter(Boolean).join(' · ')}</small>
                    {word.themes.length > 0 && (
                      <small className="lx-themes">{word.themes.map((id) => <span key={id} className="lx-theme">{themeName(themes.find((item) => item.id === id), id)}</span>)}</small>
                    )}
                  </span>
                  <Badge tone={sourceTones[word.source]}>{sourceLabels[word.source]}</Badge>
                  {word.state === 'hidden' && <Badge tone="amber">{stateLabels.hidden}</Badge>}
                  <span className="lq-lk-actions">
                    {(word.source !== 'course' || word.article) && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(word)} aria-label={word.source === 'course' ? `Régler les thèmes de « ${shownWord(word)} »` : `Modifier « ${shownWord(word)} »`}>
                        <Pencil size={15} aria-hidden="true" /> {word.source === 'course' ? 'Thèmes' : 'Modifier'}
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy === word.key} onClick={() => { void toggle(word); }}
                      aria-label={word.state === 'active' ? `Masquer « ${shownWord(word)} »` : `Rétablir « ${shownWord(word)} »`}>
                      {word.state === 'active' ? <EyeOff size={15} aria-hidden="true" /> : <RotateCcw size={15} aria-hidden="true" />}
                      {word.state === 'active' ? ' Masquer' : ' Rétablir'}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {data.total > data.limit && (
            <div className="lx-pages">
              <button type="button" className="btn btn-outline btn-sm" disabled={data.offset === 0} onClick={() => setOffset(Math.max(0, data.offset - data.limit))}>Précédents</button>
              <button type="button" className="btn btn-outline btn-sm" disabled={data.offset + data.limit >= data.total} onClick={() => setOffset(data.offset + data.limit)}>Suivants</button>
            </div>
          )}
        </>
      )}
      {editing && (editing.source === 'course'
        ? <CourseDrawer token={token} word={editing} themes={themes} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); toast('Thèmes enregistrés : ils comptent dès la prochaine partie.'); void live.reload(); }} />
        : <WordDrawer token={token} levels={LEVEL_CODES} initial={editing} levelCode={editing.levelCode} themes={themes} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void live.reload(); }} />)}
    </div>
  );
}

/** Champs d'un mot écrit par l'équipe (ajout, modification, acceptation d'un signalement). */
interface WordForm {
  levelCode: string; word: string; partOfSpeech: string; article: Article | ''; plural: string; translation: string; translationEn: string; themes: string[];
}
const formOf = (word: Partial<LexiconWord> & { levelCode: string }): WordForm => ({
  levelCode: word.levelCode, word: word.word ?? '', partOfSpeech: word.partOfSpeech ?? 'noun',
  article: (word.article ?? '') as Article | '', plural: word.plural ?? '', translation: word.translation ?? '', translationEn: word.translationEn ?? '',
  themes: word.themes ?? [],
});
const requestOf = (form: WordForm): LexiconWordRequest => {
  const noun = form.partOfSpeech === 'noun';
  return {
    levelCode: form.levelCode, word: form.word.trim(), article: noun && form.article ? form.article : null, plural: noun && form.plural.trim() ? form.plural.trim() : null,
    partOfSpeech: form.partOfSpeech, translation: form.translation.trim(), translationEn: form.translationEn.trim() || null, themes: noun && form.article ? form.themes : [],
  };
};
/** Erreurs avant l'envoi (le service revérifie tout). */
function formErrors(form: WordForm) {
  const errors: Partial<Record<keyof WordForm, string>> = {};
  const word = form.word.trim();
  if (!word) errors.word = 'Écrivez le mot.';
  else if (/^(der|die|das)\s/i.test(word)) errors.word = 'Écrivez le mot sans son article : choisissez-le à part.';
  else if (!/^\p{L}([\p{L}'’ -]{0,58}\p{L})?$/u.test(word)) errors.word = 'Des lettres seulement (60 au plus).';
  if (form.partOfSpeech === 'noun' && !form.article) errors.article = 'Choisissez l’article du nom.';
  if (form.plural.trim() && !/^\p{L}([\p{L}'’ -]{0,58}\p{L})?$/u.test(form.plural.trim())) errors.plural = 'Le pluriel sans article, en lettres seulement.';
  if (!form.translation.trim()) errors.translation = 'Indiquez la traduction française.';
  else if (form.translation.trim().length > 120) errors.translation = '120 caractères au plus.';
  if (form.translationEn.trim().length > 120) errors.translationEn = '120 caractères au plus.';
  if (form.themes.length > 6) errors.themes = '6 thèmes au plus.';
  return errors;
}

/** Champs communs d'un mot (Drawer d'ajout, de modification et d'acceptation). */
function WordFields({ form, onChange, errors, levels, themes }: {
  form: WordForm; onChange: (next: WordForm) => void; errors: Partial<Record<keyof WordForm, string>>; levels: string[]; themes: LexiconTheme[];
}) {
  const set = <K extends keyof WordForm>(field: K, value: WordForm[K]) => onChange({ ...form, [field]: value });
  const noun = form.partOfSpeech === 'noun';
  return (
    <>
      <FormSection title="Le mot">
        <div className="lq-lk-fields lx-fields">
          <SelectField label="Niveau" value={form.levelCode} onChange={(event) => set('levelCode', event.target.value)}
            options={levels.map((code) => ({ value: code, label: `Niveau ${code}` }))} hint="Le mot compte à ce niveau et aux suivants." />
          <SelectField label="Nature" value={form.partOfSpeech} onChange={(event) => set('partOfSpeech', event.target.value)}
            options={lexiconParts.map((part) => ({ value: part, label: partLabels[part] }))} />
        </div>
        <TextField label="Mot" value={form.word} onChange={(event) => set('word', event.target.value)} error={errors.word} required lang="de"
          autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={60} hint={noun ? 'Sans article, avec sa majuscule : Wolke, Igel.' : 'Tel qu’il s’écrit : laufen, schnell, heute.'} />
        {noun && (
          <div className="lq-lk-fields lx-fields">
            <RadioList legend="Article" inline value={form.article || null} onChange={(value) => set('article', value)} error={errors.article}
              options={(['der', 'die', 'das'] as Article[]).map((value) => ({ value, label: <span lang="de" translate="no">{value}</span> }))} />
            <TextField label="Pluriel" optional value={form.plural} onChange={(event) => set('plural', event.target.value)} error={errors.plural} lang="de"
              autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={60} hint="Sans article : Wolken. Vide s’il n’y en a pas." />
          </div>
        )}
      </FormSection>
      <FormSection title="Traductions">
        <TextField label="Traduction française" value={form.translation} onChange={(event) => set('translation', event.target.value)} error={errors.translation}
          required maxLength={120} hint="Avec l’article français pour un nom : le nuage." />
        <TextField label="Traduction anglaise" optional value={form.translationEn} onChange={(event) => set('translationEn', event.target.value)}
          error={errors.translationEn} maxLength={120} hint="Montrée dans l’interface en anglais : the cloud." />
      </FormSection>
      {noun && (
        <ThemeChoice themes={themes} value={form.themes} onChange={(value) => set('themes', value)} error={errors.themes} />
      )}
    </>
  );
}

/** Thèmes de Stadt, Land, Fluss d'un nom (liste fermée des colonnes, 6 au plus). */
function ThemeChoice({ themes, value, onChange, error }: { themes: LexiconTheme[]; value: string[]; onChange: (value: string[]) => void; error?: string }) {
  return (
    <FormSection title="Colonnes de Stadt, Land, Fluss" description="Le nom compte dans ces colonnes, pour sa première lettre (6 au plus). Aucune : seulement les jeux de lettres.">
      <div className="lx-theme-grid">
        {themes.map((theme) => (
          <Checkbox key={theme.id} label={themeName(theme, theme.id)} description={<span lang="de" translate="no">{theme.label}</span>}
            checked={value.includes(theme.id)} onChange={(on) => onChange(on ? [...value, theme.id] : value.filter((id) => id !== theme.id))} />
        ))}
      </div>
      {error && <p className="inline-message warning" role="alert">{error}</p>}
    </FormSection>
  );
}

function WordDrawer({ token, levels, initial, levelCode, themes, onClose, onSaved }: {
  token: string; levels: string[]; initial: LexiconWord | null; levelCode: string; themes: LexiconTheme[]; onClose: () => void;
  onSaved: (word: LexiconWord) => void;
}) {
  const toast = useToast();
  const formId = useId();
  const [form, setForm] = useState<WordForm>(() => formOf(initial ?? { levelCode }));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const errors = tried ? formErrors(form) : {};

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (Object.keys(formErrors(form)).length) return;
    setBusy(true);
    setProblem('');
    try {
      const saved = initial?.id ? await updateLexiconWord(token, initial.id, requestOf(form)) : await addLexiconWord(token, requestOf(form));
      toast(initial ? `« ${shownWord(saved)} » est enregistré : il compte dès la prochaine partie.` : `« ${shownWord(saved)} » rejoint le lexique du niveau ${saved.levelCode}.`);
      onSaved(saved);
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={initial ? `Modifier « ${shownWord(initial)} »` : 'Ajouter un mot'} onClose={onClose}
      description={initial ? `${sourceLabels[initial.source]} · niveau ${initial.levelCode}. Les scores déjà enregistrés ne changent pas.`
        : 'Un mot que les élèves du niveau connaissent sans qu’un cours le donne. Il comptera dès la prochaine partie, jamais pour les scores déjà enregistrés.'}
      footer={(
        <FormActions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <SubmitButton form={formId} busy={busy} icon={<Check size={16} aria-hidden="true" />}>{initial ? 'Enregistrer' : 'Ajouter le mot'}</SubmitButton>
        </FormActions>
      )}>
      <form id={formId} className="lx-form" onSubmit={submit} noValidate>
        <WordFields form={form} onChange={setForm} errors={errors} levels={levels} themes={themes} />
        {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      </form>
    </Drawer>
  );
}

/** Mot des cours : son texte et ses traductions viennent du cours ; seuls ses thèmes se règlent ici. */
function CourseDrawer({ token, word, themes, onClose, onSaved }: {
  token: string; word: LexiconWord; themes: LexiconTheme[]; onClose: () => void; onSaved: () => void;
}) {
  const formId = useId();
  const [chosen, setChosen] = useState<string[]>(word.themes);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (chosen.length > 6) { setProblem('6 thèmes au plus.'); return; }
    setBusy(true);
    setProblem('');
    try {
      await setCourseWord(token, { levelCode: word.levelCode, word: word.word, article: word.article, themes: chosen, state: word.state });
      onSaved();
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={`Thèmes de « ${shownWord(word)} »`} onClose={onClose}
      description={`Mot des cours du niveau ${word.levelCode} : son texte, son pluriel et ses traductions viennent du cours.`}
      footer={(
        <FormActions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <SubmitButton form={formId} busy={busy} icon={<Check size={16} aria-hidden="true" />}>Enregistrer les thèmes</SubmitButton>
        </FormActions>
      )}>
      <form id={formId} className="lx-form" onSubmit={submit} noValidate>
        <dl className="lx-facts">
          <div><dt>Mot</dt><dd lang="de" translate="no">{shownWord(word)}{word.plural ? `, die ${word.plural}` : ''}</dd></div>
          <div><dt>Traduction</dt><dd>{(english() && word.translationEn) || word.translation || '—'}</dd></div>
        </dl>
        <ThemeChoice themes={themes} value={chosen} onChange={setChosen} />
        {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      </form>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Signalements
// ---------------------------------------------------------------------------------------------------------------------

function ReportsPanel({ token, onPending, onThemes, onDecided }: {
  token: string; onPending: (count: number) => void; onThemes: (themes: LexiconTheme[]) => void; onDecided: () => void;
}) {
  const toast = useToast();
  const live = useLive('lexicon-reports', () => fetchWordReports(token), { kinds: ['games'] });
  const [accepting, setAccepting] = useState<LexiconReportGroup | null>(null);
  const [refusing, setRefusing] = useState<LexiconReportGroup | null>(null);
  const data = live.data;
  useEffect(() => { if (data) { onPending(data.pending.length); onThemes(data.themes); } }, [data, onPending, onThemes]);
  const themeOf = (id: string) => themeName(data?.themes.find((theme) => theme.id === id), id);
  const done = (text: string) => { setAccepting(null); setRefusing(null); toast(text); onDecided(); void live.reload(); };

  if (live.loading && !data) return <SkeletonCard lines={5} label="Chargement des mots signalés…" />;
  if (!data) return <div role="alert"><Callout tone="warning" title="Signalements indisponibles"><p>{live.error ? errorText(live.error) : 'Réessayez dans un instant.'}</p></Callout></div>;
  return (
    <div className="lx-panel">
      <p className="muted lx-intro">Des élèves pensent qu’un mot refusé dans un jeu existe. Un mot accepté compte pour les parties suivantes de tous les élèves du niveau, jamais pour les scores, records ou classements déjà enregistrés ; chaque élève qui l’a signalé reçoit la décision.</p>
      {data.pending.length === 0 ? <p className="gm-muted">Aucun mot signalé en attente.</p> : (
        <ul className="lq-lk-list lq-lk-admin-list lx-reports" aria-label="Mots signalés en attente">
          {data.pending.map((group) => (
            <li key={group.id}>
              <span>
                <strong lang="de" translate="no">{group.word}</strong>
                <small className="muted">{[`Niveau ${group.levelCode}`, group.games.map((game) => reportGameLabels[game] ?? game).join(', '),
                  plural(group.learners, 'élève', 'élèves'), group.letters.length ? `lettre ${group.letters.join(', ')}` : ''].filter(Boolean).join(' · ')}</small>
                {group.themes.length > 0 && <small className="lx-themes">{group.themes.map((id) => <span key={id} className="lx-theme">{themeOf(id)}</span>)}</small>}
                {group.meanings.map((meaning, index) => <small key={index} className="lx-meaning">{`Sens proposé : « ${meaning} »`}</small>)}
                {group.known && (
                  <small className="muted">{`Déjà au lexique : ${shownWord(group.known)} (${sourceLabels[group.known.source].toLocaleLowerCase('fr')}, niveau ${group.known.levelCode}${group.known.state === 'hidden' ? ', masqué' : ''})`}</small>
                )}
                <small className="muted">{`Dernier signalement : ${parisWhen(group.lastAt)}`}</small>
              </span>
              <span className="lq-lk-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRefusing(group)} aria-label={`Refuser « ${group.word} »`}>
                  <X size={15} aria-hidden="true" /> Refuser
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setAccepting(group)} aria-label={`Accepter « ${group.word} »`}>
                  <Check size={15} aria-hidden="true" /> Accepter
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <section className="gm-section lx-decided" aria-labelledby="lx-decided-title">
        <h2 id="lx-decided-title">Décisions des 30 derniers jours</h2>
        {data.decided.length === 0 ? <p className="gm-muted">Aucune décision pour l’instant.</p> : (
          <ul className="lq-lk-list">
            {data.decided.map((item) => (
              <li key={item.id}>
                <span>
                  <strong lang="de" translate="no">{item.word}</strong>
                  <small className="muted">{[`Niveau ${item.levelCode}`, reportGameLabels[item.game] ?? item.game, item.decidedAt ? parisWhen(item.decidedAt) : '']
                    .filter(Boolean).join(' · ')}</small>
                  {item.status === 'refused' && item.reason && <small className="muted">{`Motif : ${reasonName(data.reasons, item.reason)}`}</small>}
                </span>
                <Badge tone={item.status === 'accepted' ? 'green' : 'neutral'}>{item.status === 'accepted' ? 'Accepté' : 'Refusé'}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
      {accepting && <AcceptDrawer token={token} group={accepting} queue={data} onClose={() => setAccepting(null)} onDone={done} />}
      {refusing && <RefuseDrawer token={token} group={refusing} reasons={data.reasons} onClose={() => setRefusing(null)} onDone={done} />}
    </div>
  );
}

/** Acceptation : le mot tel qu'il entrera au lexique (niveau, nature, article, traductions, thèmes), prérempli. */
function AcceptDrawer({ token, group, queue, onClose, onDone }: {
  token: string; group: LexiconReportGroup; queue: LexiconQueue; onClose: () => void; onDone: (text: string) => void;
}) {
  const formId = useId();
  const initial = useMemo<WordForm>(() => {
    const known = group.known;
    const column = group.games.includes('categories') || group.themes.length > 0;
    const word = known?.word ?? (column ? group.word.charAt(0).toLocaleUpperCase('de') + group.word.slice(1) : group.word);
    const noun = column || /^\p{Lu}/u.test(group.word);
    return formOf({ levelCode: known?.levelCode ?? group.levelCode, word, partOfSpeech: known?.partOfSpeech ?? (noun ? 'noun' : 'other'),
      article: known?.article ?? null, plural: known?.plural ?? null, translation: known?.translation ?? null, translationEn: known?.translationEn ?? null,
      themes: [...new Set([...(known?.themes ?? []), ...group.themes])] });
  }, [group]);
  const [form, setForm] = useState<WordForm>(initial);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const errors = tried ? formErrors(form) : {};

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (Object.keys(formErrors(form)).length) return;
    setBusy(true);
    setProblem('');
    try {
      const decision = await acceptWordReport(token, group.id, requestOf(form));
      const shown = decision.word ? shownWord(decision.word) : form.word;
      onDone(decision.reports > 1 ? `« ${shown} » accepté : ${decision.reports} élèves sont prévenus.` : `« ${shown} » accepté : l’élève est prévenu.`);
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={`Accepter « ${group.word} »`} onClose={onClose}
      description="Le mot rejoint le lexique du niveau choisi et compte pour les parties suivantes de tous les élèves. Les scores, records et classements déjà enregistrés ne changent pas."
      footer={(
        <FormActions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <SubmitButton form={formId} busy={busy} icon={<Check size={16} aria-hidden="true" />}>Accepter le mot</SubmitButton>
        </FormActions>
      )}>
      <form id={formId} className="lx-form" onSubmit={submit} noValidate>
        {group.meanings.length > 0 && (
          <div className="lx-meanings">
            <p className="kit-field-label">Ce que disent les élèves</p>
            <ul>{group.meanings.map((meaning, index) => <li key={index}>{`« ${meaning} »`}</li>)}</ul>
          </div>
        )}
        <WordFields form={form} onChange={setForm} errors={errors} levels={LEVEL_CODES} themes={queue.themes} />
        {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      </form>
    </Drawer>
  );
}

function RefuseDrawer({ token, group, reasons, onClose, onDone }: {
  token: string; group: LexiconReportGroup; reasons: LexiconReason[]; onClose: () => void; onDone: (text: string) => void;
}) {
  const formId = useId();
  const [reason, setReason] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (!reason) return;
    setBusy(true);
    setProblem('');
    try {
      const decision = await refuseWordReport(token, group.id, reason);
      onDone(decision.reports > 1 ? `« ${group.word} » refusé : ${decision.reports} élèves sont prévenus.` : `« ${group.word} » refusé : l’élève est prévenu.`);
    } catch (failure) {
      setProblem(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={`Refuser « ${group.word} »`} onClose={onClose}
      description="Chaque élève qui l’a signalé reçoit un avis avec ce motif. Le mot reste refusé dans les jeux."
      footer={(
        <FormActions>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
          <SubmitButton form={formId} busy={busy} variant="danger" icon={<X size={16} aria-hidden="true" />}>Refuser le mot</SubmitButton>
        </FormActions>
      )}>
      <form id={formId} className="lx-form" onSubmit={submit} noValidate>
        <RadioList legend="Motif" value={reason} onChange={setReason} options={reasons.map((item) => ({ value: item.id, label: item.label }))}
          error={tried && !reason ? 'Choisissez le motif du refus.' : undefined} />
        {problem && <p className="inline-message warning" role="alert">{problem}</p>}
      </form>
    </Drawer>
  );
}
