/**
 * Éditeur d'une version de banque de quiz LinguaKlar (EVO-156), `/espace/quiz-linguaklar/banques/<id>` (droit « Quiz
 * LinguaKlar »). Un brouillon se modifie question par question (fiche dans un tiroir, aperçu comme dans le quiz), avec la
 * présentation et la part des questions tirées des cours ; les contrôles du catalogue sont refaits pendant la saisie
 * (points à compléter, conseils, écart avec la version publiée) et le serveur tranche à l'enregistrement (révision : 409 si
 * le brouillon a changé ailleurs). Publier retire la version précédente. Une version publiée ou retirée se lit seulement :
 * on en ouvre un brouillon, ou l'on revient à une version retirée (copie publiée sous un nouveau numéro).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, BarChart3, Eye, ListChecks, PenLine, Plus, RotateCcw, Save, Send, Settings2, Trash2,
} from 'lucide-react';
import { Badge, EmptyState } from '../../components/ui';
import { Callout, Card, Drawer, Facts, SearchField, Segmented, SkeletonCard, TabPanel, Tabs, useToast } from '../../design/kit';
import {
  Checkbox, FormActions, FormSection, NumberField, RadioList, SegmentedField, SelectField, SubmitButton, Switch, TextAreaField, TextField,
} from '../../design/kit-form';
import {
  blankQuestion, changesOf, checkBank, cleanQuestion, contentOf, createQuizBankDraft, discardQuizBankDraft, OPTION_IDS, publishQuizBank,
  QUIZ_LIMITS, QUIZ_THEMES, quizBankPath, quizBanksOverview, quizBanksPath, quizDifficultyLabels, quizKindLabels, quizSourceLabels,
  quizStatusLabels, quizStatusTones, quizThemeLabels, readQuizBank, restoreQuizBank, saveQuizBankDraft, STALE_DRAFT,
  type QuizBankContent, type QuizBankDocument, type QuizBankFinding, type QuizBankKind, type QuizBankLevel, type QuizBankQuestion,
  type QuizBankView, type QuizTheme,
} from '../../integration/quiz-banks';
import { ConfirmDialog } from '../pilot/editor-parts';
import { errorText, plural } from '../exchanges/common';
import { answerText, BankMeters, Findings, frenchText, LevelTile, QuestionPreview, shortTime, versionDate } from './quiz-bank-parts';
import './quiz-banks.css';

type Tab = 'questions' | 'settings';
type Busy = 'save' | 'publish' | 'discard' | 'restore' | 'copy' | null;
type Confirm = 'publish' | 'discard' | 'restore' | 'reload' | null;
const PAGE = 100;

export function QuizBankEditorPage({ token }: { token: string }) {
  const { bankId = '' } = useParams();
  return <QuizBankEditor key={bankId} token={token} bankId={bankId} />;
}

function QuizBankEditor({ token, bankId }: { token: string; bankId: string }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [view, setView] = useState<QuizBankView | null>(null);
  const [level, setLevel] = useState<QuizBankLevel | null>(null);
  const [published, setPublished] = useState<QuizBankDocument | null>(null);
  const [content, setContent] = useState<QuizBankContent | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [stale, setStale] = useState(false);
  const [tab, setTab] = useState<Tab>('questions');
  const [editing, setEditing] = useState<{ index: number | null; question: QuizBankQuestion } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<'all' | QuizBankKind>('all');
  const [theme, setTheme] = useState<'all' | QuizTheme>('all');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const read = await readQuizBank(token, bankId);
      setView(read);
      setContent(contentOf(read.bank));
      setDirty(false);
      setStale(false);
      const overview = await quizBanksOverview(token);
      const found = overview.levels.find((item) => item.levelId === read.bank.levelId) ?? null;
      setLevel(found);
      setPublished(read.bank.status === 'draft' && found?.published ? (await readQuizBank(token, found.published.id)).bank : null);
    } catch (failure) {
      setLoadError(errorText(failure));
    }
  }, [token, bankId]);
  useEffect(() => { void load(); }, [load]);

  const bank = view?.bank ?? null;
  const readOnly = !bank || bank.status !== 'draft';
  const checks = useMemo(() => (content ? checkBank(content) : null), [content]);
  const changes = useMemo(() => (content && !readOnly ? changesOf(content.questions, published) : null), [content, readOnly, published]);
  const marks = useMemo(() => {
    const added = new Set(changes?.addedIds ?? []);
    const changed = new Set(changes?.changedIds ?? []);
    const issues = new Set((checks?.issues ?? []).map((finding) => finding.questionId).filter(Boolean));
    const warnings = new Set((checks?.warnings ?? []).map((finding) => finding.questionId).filter(Boolean));
    return { added, changed, issues, warnings };
  }, [changes, checks]);

  const save = useCallback(async (quiet = false): Promise<QuizBankView | null> => {
    if (!bank || !content) return null;
    setBusy('save');
    try {
      const saved = await saveQuizBankDraft(token, bank.id, { ...content, revision: bank.revision });
      setView(saved);
      setContent(contentOf(saved.bank));
      setDirty(false);
      if (!quiet) toast(saved.checks.publishable ? 'Brouillon enregistré : il est prêt à être publié.' : 'Brouillon enregistré. Vous pourrez le reprendre plus tard.');
      return saved;
    } catch (failure) {
      const message = errorText(failure);
      if (message === STALE_DRAFT) setStale(true);
      else toast(message, 'warning');
      return null;
    } finally {
      setBusy(null);
    }
  }, [bank, content, token, toast]);

  // Ctrl + S (ou Cmd + S) enregistre ; quitter la page avec des modifications demande confirmation.
  const saveRef = useRef<() => void>(() => undefined);
  saveRef.current = () => { if (!readOnly && dirty && !busy) void save(); };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); saveRef.current(); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  useEffect(() => {
    if (!dirty) return undefined;
    const leave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [dirty]);

  async function run(label: Exclude<Busy, null>, action: () => Promise<void>) {
    setBusy(label);
    try {
      await action();
    } catch (failure) {
      const message = errorText(failure);
      if (message === STALE_DRAFT) setStale(true);
      else toast(message, 'warning');
    } finally {
      setBusy(null);
    }
  }

  const publish = () => run('publish', async () => {
    if (!bank) return;
    if (dirty) {
      const saved = await save(true);
      if (!saved) return;
      if (!saved.checks.publishable) throw new Error('Le brouillon est enregistré, mais des points restent à compléter avant la publication.');
      setBusy('publish');
    }
    const done = await publishQuizBank(token, bank.id);
    setView(done);
    setContent(contentOf(done.bank));
    setPublished(null);
    toast(`Version ${done.bank.number} publiée : les prochains quiz du niveau ${done.bank.levelCode} la tirent.`);
    void load();
  });
  const discard = () => run('discard', async () => {
    if (!bank) return;
    await discardQuizBankDraft(token, bank.id);
    setDirty(false);
    toast('Brouillon abandonné : la version publiée reste celle des quiz.');
    navigate(quizBanksPath);
  });
  const restore = () => run('restore', async () => {
    if (!bank) return;
    const done = await restoreQuizBank(token, bank.id);
    toast(`Version ${bank.number} rétablie : elle est publiée sous le numéro ${done.bank.number}.`);
    navigate(quizBankPath(done.bank.id));
  });
  const copy = () => run('copy', async () => {
    if (!bank) return;
    const created = await createQuizBankDraft(token, bank.levelId, bank.id);
    navigate(quizBankPath(created.bank.id));
  });

  if (loadError && !view) {
    return (
      <div className="staff-page qb-editor">
        <Link className="study-back qb-back" to={quizBanksPath}><ArrowLeft size={16} aria-hidden="true" /> Banques de questions</Link>
        <div role="alert"><Callout tone="warning" title="Banque de questions indisponible"><p>{loadError}</p></Callout></div>
      </div>
    );
  }
  if (!view || !bank || !content || !checks) {
    return <div className="staff-page qb-editor"><SkeletonCard lines={6} label="Chargement de la banque de questions…" /></div>;
  }

  const change = (patch: Partial<QuizBankContent>) => { setContent({ ...content, ...patch }); setDirty(true); };
  const openQuestion = (index: number) => setEditing({ index, question: structuredClone(content.questions[index]) });
  const addQuestion = () => setEditing({ index: null, question: blankQuestion(bank.levelId, theme === 'all' ? 'vocabulaire' : theme, content.questions) });
  const select = (finding: QuizBankFinding) => {
    const index = finding.questionId ? content.questions.findIndex((question) => question.id === finding.questionId) : -1;
    if (index >= 0) { setTab('questions'); openQuestion(index); } else if (/titre/.test(finding.message)) setTab('settings');
    else setTab('questions');
  };

  const query = search.trim().toLocaleLowerCase('fr');
  const listed = content.questions.map((question, index) => ({ question, index })).filter(({ question }) => (
    (kind === 'all' || question.kind === kind) && (theme === 'all' || question.theme === theme)
    && (!onlyIssues || marks.issues.has(question.id))
    && (!query || [question.prompt, question.explanation ?? '', question.id, ...(question.options ?? []).map((option) => option.label)]
      .some((value) => value.toLocaleLowerCase('fr').includes(query)))
  ));
  const shown = listed.slice(0, limit);
  const filtered = kind !== 'all' || theme !== 'all' || onlyIssues || Boolean(query);
  const saveState = busy === 'save' ? { tone: 'busy', text: 'Enregistrement…' }
    : busy === 'publish' ? { tone: 'busy', text: 'Publication…' }
    : dirty ? { tone: 'dirty', text: 'Modifications non enregistrées · Ctrl + S pour enregistrer' }
    : { tone: 'saved', text: `Brouillon enregistré le ${shortTime(bank.updatedAt)}` };
  const themesCovered = QUIZ_THEMES.filter((item) => checks.counts.themes[item] > 0).length;

  return (
    <div className={`staff-page qb-editor lc-enter${readOnly ? ' is-readonly' : ''}`}>
      <Link className="study-back qb-back" to={quizBanksPath}><ArrowLeft size={16} aria-hidden="true" /> Banques de questions</Link>
      <section className="kit-card qb-hero" aria-labelledby="qb-title">
        <div className="qb-hero-main">
          <LevelTile code={bank.levelCode} large />
          <div className="qb-hero-text">
            <p className="eyebrow">Banque de quiz LinguaKlar</p>
            <h1 id="qb-title">{`Niveau ${bank.levelCode} · version ${bank.number}`}</h1>
            <p>{`${content.title.trim() || 'Sans titre'} · ${versionDate(bank)} · ${bank.restoredFrom ? `retour à la version ${bank.restoredFrom}` : quizSourceLabels[bank.savedVia]}`}</p>
          </div>
          <Badge tone={quizStatusTones[bank.status]}>{quizStatusLabels[bank.status]}</Badge>
        </div>
        <dl className="qb-hero-stats">
          <div><dt>Questions</dt><dd>{content.questions.length}</dd></div>
          <div><dt>Vrai-faux</dt><dd>{checks.counts.kinds.true_false}</dd></div>
          <div><dt>Part des cours</dt><dd>{`${content.courseShare} %`}</dd></div>
          <div><dt>Thèmes</dt><dd>{`${themesCovered} / ${QUIZ_THEMES.length}`}</dd></div>
        </dl>
        {readOnly ? (
          <div className="qb-hero-bar">
            <p className="qb-hero-note">
              {bank.status === 'published'
                ? 'Version publiée : c’est elle que tirent les quiz du soir et les parties rapides. Elle ne change plus ; ouvrez un brouillon pour la faire évoluer.'
                : 'Version retirée, gardée dans l’historique. Vous pouvez la rétablir ou partir d’elle pour un nouveau brouillon.'}
            </p>
            <div className="qb-hero-actions">
              {level?.draft ? (
                <Link className="btn btn-primary" to={quizBankPath(level.draft.id)}><PenLine size={17} aria-hidden="true" /> Reprendre le brouillon</Link>
              ) : (
                <>
                  {bank.status === 'retired' && (
                    <button type="button" className="btn btn-outline" disabled={busy !== null} onClick={() => setConfirm('restore')}>
                      <RotateCcw size={17} aria-hidden="true" /> Revenir à cette version
                    </button>
                  )}
                  <SubmitButton type="button" busy={busy === 'copy'} busyLabel="Création du brouillon…" disabled={busy !== null}
                    icon={<PenLine size={17} aria-hidden="true" />} onClick={() => { void copy(); }}>Nouveau brouillon à partir de cette version</SubmitButton>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="qb-hero-bar">
            <p className={`qb-save is-${saveState.tone}`} role="status">{saveState.text}</p>
            <div className="qb-hero-actions">
              <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => setConfirm('discard')}>
                <Trash2 size={17} aria-hidden="true" /> Abandonner le brouillon
              </button>
              <SubmitButton type="button" variant="outline" busy={busy === 'save'} disabled={!dirty || busy !== null}
                icon={<Save size={17} aria-hidden="true" />} onClick={() => { void save(); }}>Enregistrer</SubmitButton>
              <SubmitButton type="button" busy={busy === 'publish'} busyLabel="Publication…" disabled={!checks.publishable || busy !== null || stale}
                icon={<Send size={17} aria-hidden="true" />} onClick={() => setConfirm('publish')}>Publier</SubmitButton>
            </div>
          </div>
        )}
      </section>

      {stale && (
        <div role="alert" className="qb-stale">
          <Callout tone="warning" title="Brouillon modifié ailleurs">
            <p>{STALE_DRAFT}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirm('reload')}>Recharger le brouillon</button>
          </Callout>
        </div>
      )}

      <div className="qb-layout">
        <div className="qb-main">
          <Tabs label="Parties de la banque" idPrefix="qb" value={tab} onChange={(value) => setTab(value as Tab)} tabs={[
            { id: 'questions', label: 'Questions', icon: <ListChecks size={16} aria-hidden="true" />, count: content.questions.length },
            { id: 'settings', label: 'Réglages', icon: <Settings2 size={16} aria-hidden="true" /> },
          ]} />
          <TabPanel id={tab} idPrefix="qb">
            {tab === 'questions' ? (
              <div className="qb-questions-panel">
                <div className="qb-toolbar">
                  <SearchField label="Rechercher une question" placeholder="Rechercher dans les énoncés et les réponses" value={search}
                    onChange={(value) => { setSearch(value); setLimit(PAGE); }} />
                  <SelectField label="Thème" hideLabel value={theme} className="qb-toolbar-theme"
                    onChange={(event) => { setTheme(event.target.value as 'all' | QuizTheme); setLimit(PAGE); }}
                    options={[{ value: 'all', label: `Tous les thèmes (${content.questions.length})` },
                      ...QUIZ_THEMES.map((item) => ({ value: item, label: `${quizThemeLabels[item]} (${checks.counts.themes[item]})` }))]} />
                  <Segmented label="Type de question" value={kind} onChange={(value) => { setKind(value); setLimit(PAGE); }}
                    options={[{ value: 'all', label: 'Tous les types' }, { value: 'choice', label: 'Choix' }, { value: 'true_false', label: 'Vrai-faux' }]} />
                  {!readOnly && (
                    <button type="button" className="btn btn-outline qb-toolbar-add" onClick={addQuestion}>
                      <Plus size={17} aria-hidden="true" /> Ajouter une question
                    </button>
                  )}
                </div>
                <div className="qb-count-row">
                  <p className="qb-count" aria-live="polite">{filtered ? `${listed.length} sur ${plural(content.questions.length, 'question')}` : plural(content.questions.length, 'question')}</p>
                  {marks.issues.size > 0 && (
                    <Checkbox label={`À compléter seulement (${marks.issues.size})`} checked={onlyIssues} onChange={(checked) => { setOnlyIssues(checked); setLimit(PAGE); }} />
                  )}
                </div>
                {listed.length === 0 ? (
                  content.questions.length === 0 ? (
                    <EmptyState title="Aucune question pour l’instant" icon={<ListChecks size={26} />}
                      description={`Ajoutez des questions une à une, ou importez un fichier depuis la page des banques : il en faut ${QUIZ_LIMITS.minQuestions} pour publier.`}
                      action={!readOnly ? <button type="button" className="btn btn-primary" onClick={addQuestion}><Plus size={17} aria-hidden="true" /> Ajouter une question</button> : undefined} />
                  ) : <p className="qb-empty">Aucune question ne correspond à ces filtres.</p>
                ) : (
                  <ol className="qb-questions">
                    {shown.map(({ question, index }) => (
                      <li key={question.id}>
                        <QuestionRow question={question} index={index} issue={marks.issues.has(question.id)} warning={marks.warnings.has(question.id)}
                          state={marks.added.has(question.id) ? 'added' : marks.changed.has(question.id) ? 'changed' : null} onOpen={() => openQuestion(index)} />
                      </li>
                    ))}
                  </ol>
                )}
                {listed.length > shown.length && (
                  <button type="button" className="btn btn-ghost qb-more" onClick={() => setLimit((value) => value + PAGE)}>
                    {`Afficher ${Math.min(PAGE, listed.length - shown.length)} questions de plus`}
                  </button>
                )}
              </div>
            ) : readOnly ? (
              <Card title="Réglages de la version">
                <Facts items={[
                  { label: 'Titre', value: content.title || 'Sans titre' },
                  { label: 'Présentation', value: content.description || '—' },
                  { label: 'Part des questions tirées des cours', value: `${content.courseShare} %` },
                  { label: 'Note de version', value: content.note || '—' },
                ]} />
              </Card>
            ) : (
              <SettingsForm content={content} onChange={change} />
            )}
          </TabPanel>
        </div>

        <aside className="qb-side" aria-label="Contrôles de la banque">
          <Card title={readOnly ? 'Contrôles' : 'Avant de publier'} icon={<ListChecks size={18} />}>
            {changes && (
              <p className="qb-changes">
                {changes.added + changes.changed + changes.removed === 0 ? `Identique à la version publiée ${changes.against}.`
                  : `Par rapport à la version ${changes.against} : ${plural(changes.added, 'question ajoutée', 'questions ajoutées')}, ${plural(changes.changed, 'modifiée')}, ${plural(changes.removed, 'retirée')}.`}
              </p>
            )}
            {!readOnly && !published && <p className="qb-changes">Première version publiée du niveau : les quiz la tireront dès sa publication.</p>}
            <Findings checks={checks} onSelect={select} />
          </Card>
          <Card title="Répartition" icon={<BarChart3 size={18} />}>
            <BankMeters counts={checks.counts} />
          </Card>
        </aside>
      </div>

      {editing && (
        <QuestionDrawer key={editing.question.id} levelCode={bank.levelCode} editing={editing} content={content} readOnly={readOnly}
          onClose={() => setEditing(null)}
          onApply={(question) => {
            const questions = editing.index === null ? [...content.questions, question]
              : content.questions.map((item, position) => (position === editing.index ? question : item));
            change({ questions });
            setEditing(null);
            toast(editing.index === null ? 'Question ajoutée au brouillon (pensez à enregistrer).' : 'Question modifiée dans le brouillon (pensez à enregistrer).');
          }}
          onRemove={() => {
            if (editing.index === null) return;
            change({ questions: content.questions.filter((_, position) => position !== editing.index) });
            setEditing(null);
            toast('Question retirée du brouillon (pensez à enregistrer).');
          }} />
      )}

      {confirm === 'publish' && (
        <ConfirmDialog title={`Publier la version ${bank.number} ?`} confirm="Publier" onConfirm={() => { void publish(); }} onClose={() => setConfirm(null)}>
          <p>{`Les prochains quiz du niveau ${bank.levelCode} et les parties rapides tireront ces ${plural(content.questions.length, 'question')}${published ? ` ; la version ${published.number} passe dans l’historique` : ''}. Les quiz déjà programmés gardent leurs questions.`}</p>
        </ConfirmDialog>
      )}
      {confirm === 'discard' && (
        <ConfirmDialog title="Abandonner ce brouillon ?" confirm="Abandonner le brouillon" tone="danger" onConfirm={() => { void discard(); }} onClose={() => setConfirm(null)}>
          <p>Le brouillon et ses modifications sont supprimés. La version publiée et l’historique ne changent pas.</p>
        </ConfirmDialog>
      )}
      {confirm === 'restore' && (
        <ConfirmDialog title={`Revenir à la version ${bank.number} ?`} confirm="Revenir à cette version" onConfirm={() => { void restore(); }} onClose={() => setConfirm(null)}>
          <p>{`Sa copie exacte (${plural(content.questions.length, 'question')}) est publiée aussitôt sous un nouveau numéro ; la version publiée actuelle passe dans l’historique.`}</p>
        </ConfirmDialog>
      )}
      {confirm === 'reload' && (
        <ConfirmDialog title="Recharger le brouillon ?" confirm="Recharger" tone="danger" onConfirm={() => { void load(); }} onClose={() => setConfirm(null)}>
          <p>Vos modifications non enregistrées sont perdues ; le brouillon s’affiche tel qu’il est enregistré.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function QuestionRow({ question, index, issue, warning, state, onOpen }: {
  question: QuizBankQuestion; index: number; issue: boolean; warning: boolean; state: 'added' | 'changed' | null; onOpen: () => void;
}) {
  return (
    <button type="button" className={`qb-question${issue ? ' has-issue' : ''}`} onClick={onOpen}>
      <span className="qb-question-num" aria-hidden="true">{index + 1}</span>
      <span className="qb-question-body">
        <strong>{question.prompt.trim() ? frenchText(question.prompt.trim()) : 'Énoncé à écrire'}</strong>
        <small>{`Réponse : ${answerText(question)}`}</small>
      </span>
      <span className="qb-question-tags">
        <span className="qb-tag">{quizThemeLabels[question.theme]}</span>
        <span className="qb-tag">{quizKindLabels[question.kind]}</span>
        <span className="qb-tag">{quizDifficultyLabels[question.difficulty]}</span>
        {question.points === 'double' && <span className="qb-tag">Points doublés</span>}
        {state && <Badge tone="neutral">{state === 'added' ? 'Nouvelle' : 'Modifiée'}</Badge>}
        {issue ? <span className="qb-flag is-issue"><AlertCircle size={15} aria-hidden="true" /> À compléter</span>
          : warning ? <span className="qb-flag is-warning">Conseil</span> : null}
      </span>
    </button>
  );
}

function SettingsForm({ content, onChange }: { content: QuizBankContent; onChange: (patch: Partial<QuizBankContent>) => void }) {
  const wanted = 10 - Math.round(10 * content.courseShare / 100);
  return (
    <form className="qb-settings" onSubmit={(event) => event.preventDefault()}>
      <FormSection title="Présentation" description="Ce que voit l’équipe dans la liste des banques et l’historique.">
        <TextField label="Titre" value={content.title} maxLength={QUIZ_LIMITS.title} required
          counter={{ value: content.title.length, max: QUIZ_LIMITS.title }} error={content.title.trim() ? undefined : 'Donnez un titre à la banque.'}
          onChange={(event) => onChange({ title: event.target.value })} />
        <TextAreaField label="Présentation" optional value={content.description} maxLength={QUIZ_LIMITS.description} showCount rows={3}
          hint="Le public visé et ce que couvrent les questions." onChange={(event) => onChange({ description: event.target.value })} />
      </FormSection>
      <FormSection title="Tirage des quiz">
        <NumberField label="Part des questions tirées des cours" value={content.courseShare} min={QUIZ_LIMITS.minShare} max={QUIZ_LIMITS.maxShare}
          step={5} suffix="%" onValue={(value) => onChange({ courseShare: value ?? QUIZ_LIMITS.defaultShare })}
          hint={`Dans un quiz de 10 questions : ${plural(wanted, 'question')} de la banque et ${10 - wanted} construites à partir des cours publiés du niveau (de 0 à ${QUIZ_LIMITS.maxShare} %).`} />
      </FormSection>
      <FormSection title="Version">
        <TextField label="Note de version" optional value={content.note} maxLength={QUIZ_LIMITS.note}
          counter={{ value: content.note.length, max: QUIZ_LIMITS.note }} hint="Ce qui change dans cette version, visible dans l’historique."
          onChange={(event) => onChange({ note: event.target.value })} />
      </FormSection>
    </form>
  );
}

/** Fiche d'une question : formulaire (brouillon) ou lecture seule, avec l'aperçu comme dans le quiz. */
function QuestionDrawer({ levelCode, editing, content, readOnly, onClose, onApply, onRemove }: {
  levelCode: string; editing: { index: number | null; question: QuizBankQuestion }; content: QuizBankContent; readOnly: boolean;
  onClose: () => void; onApply: (question: QuizBankQuestion) => void; onRemove: () => void;
}) {
  const [question, setQuestion] = useState<QuizBankQuestion>(() => ({
    ...editing.question,
    options: editing.question.options?.length ? editing.question.options : OPTION_IDS.map((id, index) => ({ id, label: '', correct: index === 0 })),
  }));
  const [removing, setRemoving] = useState(false);
  // Les zones de texte du kit prennent leur hauteur au montage ; la fenêtre du tiroir ne s'ouvre qu'après (showModal),
  // d'où un second montage du formulaire à l'image suivante, fenêtre ouverte, pour qu'elles se mesurent.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setOpened(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const position = editing.index ?? content.questions.length;
  const update = (patch: Partial<QuizBankQuestion>) => setQuestion((current) => ({ ...current, ...patch }));
  const options = question.options ?? [];
  const setOptions = (next: NonNullable<QuizBankQuestion['options']>) => update({ options: next.map((option, index) => ({ ...option, id: OPTION_IDS[index] })) });
  const cleaned = cleanQuestion(question);
  // Contrôle de la banque avec cette question à sa place : mêmes messages (et même numéro) que la liste et le serveur.
  const findings = useMemo(() => {
    const questions = editing.index === null ? [...content.questions, cleaned]
      : content.questions.map((item, index) => (index === editing.index ? cleaned : item));
    const checked = checkBank({ title: content.title, questions });
    return { issues: checked.issues.filter((item) => item.questionId === question.id), warnings: checked.warnings.filter((item) => item.questionId === question.id) };
  }, [cleaned, content, editing.index, question.id]);
  const title = editing.index === null ? 'Nouvelle question' : `Question ${position + 1}`;

  if (readOnly) {
    return (
      <Drawer title={title} wide onClose={onClose} description={`Niveau ${levelCode} · identifiant ${question.id}`}
        footer={<FormActions><button type="button" className="btn btn-outline" onClick={onClose}>Fermer</button></FormActions>}>
        <div className="qb-drawer">
          <QuestionPreview question={cleaned} />
          <Facts items={[
            { label: 'Thème', value: quizThemeLabels[question.theme] }, { label: 'Type', value: quizKindLabels[question.kind] },
            { label: 'Difficulté', value: quizDifficultyLabels[question.difficulty] },
            { label: 'Points', value: question.points === 'double' ? 'Doublés' : 'Standard' },
          ]} />
        </div>
      </Drawer>
    );
  }

  const footer = (
    <FormActions align="between">
      <span>
        {editing.index !== null && (
          <button type="button" className="btn btn-ghost qb-remove" onClick={() => setRemoving(true)}>
            <Trash2 size={17} aria-hidden="true" /> Retirer la question
          </button>
        )}
      </span>
      <span className="qb-drawer-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form="qb-question-form" className="btn btn-primary">
          {editing.index === null ? 'Ajouter au brouillon' : 'Appliquer'}
        </button>
      </span>
    </FormActions>
  );

  return (
    <Drawer title={title} wide onClose={onClose} footer={footer}
      description={`Niveau ${levelCode} · identifiant ${question.id} (il ne change pas : la rotation des quiz s’y fie)`}>
      <form key={opened ? 'open' : 'mount'} id="qb-question-form" className="qb-drawer" onSubmit={(event) => { event.preventDefault(); onApply(cleaned); }}>
        <div className="qb-drawer-grid">
          <SegmentedField label="Type" value={question.kind} onChange={(value) => update({ kind: value })}
            options={[{ value: 'choice', label: 'Choix' }, { value: 'true_false', label: 'Vrai-faux' }]} />
          <SelectField label="Thème" value={question.theme} onChange={(event) => update({ theme: event.target.value as QuizTheme })}
            options={QUIZ_THEMES.map((item) => ({ value: item, label: quizThemeLabels[item] }))} />
          <SegmentedField label="Difficulté" value={String(question.difficulty) as '1' | '2' | '3'}
            onChange={(value) => update({ difficulty: Number(value) as 1 | 2 | 3 })}
            options={([1, 2, 3] as const).map((value) => ({ value: String(value) as '1' | '2' | '3', label: quizDifficultyLabels[value] }))} />
        </div>
        <TextAreaField label={question.kind === 'true_false' ? 'Affirmation' : 'Énoncé'} value={question.prompt} maxLength={QUIZ_LIMITS.prompt} showCount rows={2}
          hint="En français ; les mots allemands entre « ». Le quiz ne montre ni texte, ni son, ni image."
          onChange={(event) => update({ prompt: event.target.value })} />
        {question.kind === 'choice' ? (
          <fieldset className="qb-options">
            <legend className="kit-field-label">Réponses</legend>
            <p className="kit-field-hint">De 2 à 4 réponses ; cochez la seule bonne. L’ordre change à chaque partie.</p>
            {options.map((option, index) => (
              <div key={option.id} className={`qb-option${option.correct ? ' is-correct' : ''}`}>
                <label className="qb-option-correct">
                  <input type="radio" name="qb-correct" checked={option.correct}
                    onChange={() => setOptions(options.map((item, at) => ({ ...item, correct: at === index })))} />
                  <span className="sr-only">{`Bonne réponse : réponse ${'ABCD'[index]}`}</span>
                </label>
                <TextField label={`Réponse ${'ABCD'[index]}`} hideLabel value={option.label} maxLength={QUIZ_LIMITS.label}
                  placeholder={option.correct ? 'Bonne réponse' : 'Réponse plausible mais fausse'}
                  onChange={(event) => setOptions(options.map((item, at) => (at === index ? { ...item, label: event.target.value } : item)))} />
                <button type="button" className="icon-button" aria-label={`Retirer la réponse ${'ABCD'[index]}`} disabled={options.length <= QUIZ_LIMITS.minOptions}
                  onClick={() => {
                    const next = options.filter((_, at) => at !== index);
                    if (option.correct && next.length) next[0] = { ...next[0], correct: true };
                    setOptions(next);
                  }}>
                  <Trash2 size={17} aria-hidden="true" />
                </button>
              </div>
            ))}
            {options.length < QUIZ_LIMITS.maxOptions && (
              <button type="button" className="btn btn-ghost btn-sm qb-option-add" onClick={() => setOptions([...options, { id: 'x', label: '', correct: false }])}>
                <Plus size={15} aria-hidden="true" /> Ajouter une réponse
              </button>
            )}
          </fieldset>
        ) : (
          <RadioList legend="Réponse" inline value={question.answer === true ? 'true' : question.answer === false ? 'false' : null}
            onChange={(value) => update({ answer: value === 'true' })}
            options={[{ value: 'true', label: 'Vrai' }, { value: 'false', label: 'Faux' }]} />
        )}
        <TextAreaField label="Explication" value={question.explanation ?? ''} maxLength={QUIZ_LIMITS.explanation} showCount rows={2}
          hint="Montrée après la réponse : pourquoi c’est juste, et le piège à éviter." onChange={(event) => update({ explanation: event.target.value })} />
        <Switch label="Points doublés" description="Pour une question difficile, à garder rare." checked={question.points === 'double'}
          onChange={(checked) => update({ points: checked ? 'double' : 'standard' })} />
        {(findings.issues.length > 0 || findings.warnings.length > 0) && (
          <div className="qb-drawer-findings" aria-live="polite">
            {findings.issues.map((item) => <p key={item.message} className="qb-flag is-issue"><AlertCircle size={15} aria-hidden="true" /> {item.message}</p>)}
            {findings.warnings.map((item) => <p key={item.message} className="qb-flag is-warning">{item.message}</p>)}
          </div>
        )}
        <div className="qb-drawer-preview">
          <p className="qb-drawer-preview-title"><Eye size={16} aria-hidden="true" /> Comme dans le quiz</p>
          <QuestionPreview question={cleaned} />
        </div>
      </form>
      {removing && (
        <ConfirmDialog title="Retirer cette question ?" confirm="Retirer la question" tone="danger" onConfirm={onRemove} onClose={() => setRemoving(false)}>
          <p>Elle disparaît du brouillon à l’enregistrement ; les versions publiées et l’historique la gardent.</p>
        </ConfirmDialog>
      )}
    </Drawer>
  );
}
