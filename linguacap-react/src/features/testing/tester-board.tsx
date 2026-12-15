/**
 * Onglet « Mes tests » du testeur (EVO-058) : avancement, filtres et tableau en quatre colonnes (« À tester », « Ne marche
 * pas », « À retester », « Ça marche »). Une carte se valide d'un geste (« Ça marche », « Ne marche pas »), se glisse sur
 * ordinateur (déposée sur « Ça marche » : verdict enregistré ; sur « Ne marche pas » : le formulaire du retour s'ouvre),
 * et s'ouvre dans un panneau : scénario, verdict, idée d'amélioration et « Mes retours » avec les réponses de l'équipe.
 * Sur mobile (≤ 760 px), les colonnes deviennent des onglets. `?fonction=<id>` ouvre une fonctionnalité (lien des avis).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight, Check, CheckCircle2, ChevronDown, FlaskConical, Info, Lightbulb, MapPin, MessageSquareReply, Send, X, XCircle,
} from 'lucide-react';
import { Badge, ProgressBar } from '../../components/ui';
import { Callout, Drawer, SearchField, Skeleton, SkeletonCard, Toolbar, useToast } from '../../design/kit';
import type { Profile } from '../../integration/api';
import type { Report } from '../../integration/reports';
import {
  boardColumns, columnOf, feedbackState, fetchMyFeedback, isOpenFeedback, openFeedback, saveTestResult, sendTestIdea, testLimits, testTextProblem,
  type BoardColumn, type MyTests, type TestResult,
} from '../../integration/testing';
import { errorText, newClientId, plural, shortMoment } from '../exchanges/common';
import { notifyAttentionChanged } from '../exchanges/attention';
import { ReportHistory } from '../reports/ReportDetail';
import { calmTone } from '../reports/report-parts';
import { areaTitle, catalogFor, catalogProfileLabels, featureById, featureLink, matchesFeature, type CatalogFeature, type CatalogProfile } from './catalog';
import { publishMyTests, useMyTests } from './module-reviews';
import './testing.css';
import { useLiveTick } from '../../integration/live';

const PAGE = 30;

type DrawerMode = 'view' | 'ko' | 'idea';

/** Retours d'une fonctionnalité : ouverts (« ne marche pas »), idées, nouvelle réponse. */
function feedbackOf(reports: Report[]) {
  return {
    open: reports.filter((report) => report.category !== 'idea' && isOpenFeedback(report)).length,
    ideas: reports.filter((report) => report.category === 'idea').length,
    unseen: reports.some((report) => report.unseen),
  };
}

/** Pastille de l'état d'une fonctionnalité pour le testeur : neutre, l'état se lit à son point. */
export function ColumnBadge({ column }: { column: BoardColumn }) {
  const label = boardColumns.find((item) => item.id === column)?.label ?? '';
  return <span className={`ts-state is-${column}`}><span className={`ts-dot is-${column}`} aria-hidden="true" />{label}</span>;
}

/** Scénario d'une fonctionnalité : où, étapes, résultat attendu, condition. */
export function FeatureScenario({ feature }: { feature: CatalogFeature }) {
  const link = featureLink(feature);
  return (
    <div className="ts-scenario">
      {feature.condition && <Callout tone="tip" title="Condition">{feature.condition}</Callout>}
      <section aria-label="Où">
        <h3><MapPin size={15} aria-hidden="true" /> Où</h3>
        <p>{link ? <Link to={link} className="ts-where-link">{feature.where}<ArrowUpRight size={14} aria-hidden="true" /></Link> : feature.where || 'Partout'}</p>
      </section>
      {feature.steps.length > 0 && (
        <section aria-label="Étapes">
          <h3>Étapes</h3>
          <ol className="ts-steps">{feature.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
        </section>
      )}
      {feature.expected && (
        <section aria-label="Résultat attendu">
          <h3>Résultat attendu</h3>
          <p className="ts-expected">{feature.expected}</p>
        </section>
      )}
    </div>
  );
}

/** Retour du testeur dans « Mes retours » : état, texte, échange avec l'équipe (dépliable). */
function FeedbackItem({ token, report, onSeen }: { token: string; report: Report; onSeen: (report: Report) => void }) {
  const [open, setOpen] = useState(report.unseen);
  const [thread, setThread] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const state = feedbackState(report);
  const seenRef = useRef(onSeen);
  seenRef.current = onSeen;

  useEffect(() => {
    if (!open || thread) return;
    let active = true;
    setError('');
    openFeedback(token, report).then((value) => {
      if (!active) return;
      setThread(value);
      if (report.unseen) { seenRef.current({ ...value, unseen: false }); notifyAttentionChanged(); }
    }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [open, thread, token, report]);

  return (
    <li className={`ts-fb${report.unseen ? ' is-unseen' : ''}`}>
      <div className="ts-fb-head">
        <span className={`ts-fb-kind is-${report.category === 'idea' ? 'idea' : 'bug'}`}>
          {report.category === 'idea' ? <><Lightbulb size={13} aria-hidden="true" />Idée</> : <><XCircle size={13} aria-hidden="true" />Ne marche pas</>}
        </span>
        <Badge tone={calmTone(state.tone)}>{state.label}</Badge>
        {report.unseen && <Badge tone="blue">Nouvelle réponse</Badge>}
        <time dateTime={report.createdAt}>{shortMoment(report.createdAt)}</time>
      </div>
      <p className="ts-fb-text">{report.text}</p>
      <button type="button" className="btn btn-ghost btn-sm ts-fb-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MessageSquareReply size={15} aria-hidden="true" /> {open ? 'Masquer l’échange' : 'Voir l’échange'}
        <ChevronDown size={15} aria-hidden="true" className={open ? 'is-open' : ''} />
      </button>
      {open && (error ? <p className="ts-field-error" role="alert">{error}</p>
        : thread ? <ReportHistory report={thread} side="reporter" /> : <Skeleton height={48} radius={6} />)}
    </li>
  );
}

/** Panneau d'une fonctionnalité : scénario, verdict, idée, retours. */
function FeatureDrawer({ token, feature, result, reports, initialMode, onVerdict, onIdea, onSeen, onClose }: {
  token: string; feature: CatalogFeature; result: TestResult | null; reports: Report[]; initialMode: DrawerMode;
  onVerdict: (verdict: 'ok' | 'ko', text: string | undefined, clientId: string) => Promise<void>;
  onIdea: (text: string, clientId: string) => Promise<void>;
  onSeen: (report: Report) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<DrawerMode>(initialMode);
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const clientId = useRef(newClientId());
  const column = columnOf(result?.verdict);
  const problem = testTextProblem(text, mode === 'idea' ? { empty: 'Décrivez votre proposition en quelques mots.' } : {});
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (mode !== 'view') textRef.current?.focus(); }, [mode]);

  function switchMode(next: DrawerMode) {
    setMode(next);
    setText('');
    setTouched(false);
    setError('');
    clientId.current = newClientId();
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
      switchMode('view');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    if (busy || problem) return;
    void run(() => mode === 'idea' ? onIdea(text.trim(), clientId.current) : onVerdict('ko', text.trim(), clientId.current));
  }

  return (
    <Drawer wide title={feature.title} onClose={onClose}
      description={`${areaTitle(feature)} · ${catalogProfileLabels[feature.profile]}`}>
      <div className="ts-drawer">
        <div className="ts-drawer-state">
          <ColumnBadge column={column} />
          {result && <small>Dernier verdict {shortMoment(result.updatedAt).toLowerCase()}</small>}
        </div>
        {column === 'retest' && (
          <Callout tone="info" title="Corrigé par l’équipe : à retester">Refaites le scénario, puis dites si la fonctionnalité marche maintenant.</Callout>
        )}
        <FeatureScenario feature={feature} />

        <section className="ts-verdict" aria-labelledby="ts-verdict-title">
          <h3 id="ts-verdict-title">Votre verdict</h3>
          <div className="ts-verdict-buttons">
            <button type="button" className={`btn ts-verdict-ok${column === 'ok' ? ' is-current' : ''}`} disabled={busy} aria-pressed={column === 'ok'}
              onClick={() => void run(() => onVerdict('ok', undefined, newClientId()))}>
              <CheckCircle2 size={18} aria-hidden="true" /> Ça marche
            </button>
            <button type="button" className={`btn ts-verdict-ko${mode === 'ko' ? ' is-current' : ''}`} disabled={busy} aria-expanded={mode === 'ko'}
              onClick={() => switchMode(mode === 'ko' ? 'view' : 'ko')}>
              <XCircle size={18} aria-hidden="true" /> Ne marche pas
            </button>
          </div>
          {mode !== 'idea' && error && <p className="ts-field-error" role="alert">{error}</p>}
          {mode === 'ko' && (
            <form className="ts-form ts-inline-form" onSubmit={submit} noValidate>
              <label className="ts-field">
                <span>Qu’est-ce qui ne va pas ?</span>
                <textarea ref={textRef} rows={4} required maxLength={testLimits.text} value={text} onChange={(event) => setText(event.target.value)}
                  aria-invalid={touched && Boolean(problem)} placeholder="Ce que vous avez fait, ce qui s’est passé, ce que vous attendiez." />
                <small className="ts-counter">{[...text.trim()].length.toLocaleString('fr-FR')} / {testLimits.text.toLocaleString('fr-FR')}</small>
                {touched && problem && <span className="ts-field-error" role="alert">{problem}</span>}
              </label>
              <div className="ts-form-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => switchMode('view')}>Annuler</button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}><Send size={15} aria-hidden="true" /> {busy ? 'Envoi…' : 'Envoyer le retour'}</button>
              </div>
            </form>
          )}
        </section>

        <section className="ts-idea" aria-labelledby="ts-idea-title">
          <h3 id="ts-idea-title">Une idée pour l’améliorer ?</h3>
          {mode === 'idea' ? (
            <form className="ts-form ts-inline-form" onSubmit={submit} noValidate>
              <label className="ts-field">
                <span>Votre proposition</span>
                <textarea ref={textRef} rows={4} required maxLength={testLimits.text} value={text} onChange={(event) => setText(event.target.value)}
                  aria-invalid={touched && Boolean(problem)} placeholder="Ce qui rendrait cette fonctionnalité plus utile ou plus simple." />
                <small className="ts-counter">{[...text.trim()].length.toLocaleString('fr-FR')} / {testLimits.text.toLocaleString('fr-FR')}</small>
                {touched && problem && <span className="ts-field-error" role="alert">{problem}</span>}
              </label>
              {error && <p className="ts-field-error" role="alert">{error}</p>}
              <div className="ts-form-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => switchMode('view')}>Annuler</button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}><Send size={15} aria-hidden="true" /> {busy ? 'Envoi…' : 'Envoyer l’idée'}</button>
              </div>
            </form>
          ) : (
            <button type="button" className="btn btn-soft btn-sm" onClick={() => switchMode('idea')}><Lightbulb size={15} aria-hidden="true" /> Proposer une amélioration</button>
          )}
        </section>

        <section className="ts-feedback" aria-labelledby="ts-feedback-title">
          <h3 id="ts-feedback-title">Mes retours</h3>
          {reports.length === 0 ? <p className="ts-muted">Aucun retour sur cette fonctionnalité pour l’instant.</p> : (
            <ul className="ts-fb-list">{reports.map((report) => <FeedbackItem key={report.id} token={token} report={report} onSeen={onSeen} />)}</ul>
          )}
        </section>
      </div>
    </Drawer>
  );
}

/** Carte du tableau. */
function FeatureCard({ feature, column, reports, showProfile, busy, onOpen, onOk, onKo }: {
  feature: CatalogFeature; column: BoardColumn; reports: Report[]; showProfile: boolean; busy: boolean;
  onOpen: () => void; onOk: () => void; onKo: () => void;
}) {
  const feedback = feedbackOf(reports);
  function dragStart(event: DragEvent<HTMLLIElement>) {
    event.dataTransfer.setData('text/plain', feature.id);
    event.dataTransfer.effectAllowed = 'move';
  }
  return (
    <li className={`ts-card is-${column}${feedback.unseen ? ' has-news' : ''}`} draggable onDragStart={dragStart} data-feature={feature.id}>
      <button type="button" className="ts-card-open" onClick={onOpen}>
        <strong>{feature.title}</strong>
      </button>
      <span className="ts-card-chips">
        <span className="ts-chip">{areaTitle(feature)}</span>
        {showProfile && <span className={`ts-chip is-profile is-${feature.profile}`}>{catalogProfileLabels[feature.profile]}</span>}
      </span>
      {feature.condition && <small className="ts-card-condition"><Info size={13} aria-hidden="true" />{feature.condition}</small>}
      {(feedback.open > 0 || feedback.ideas > 0 || feedback.unseen) && (
        <span className="ts-card-badges">
          {feedback.unseen && <Badge tone="blue">Nouvelle réponse</Badge>}
          {feedback.open > 0 && <Badge tone="red">{plural(feedback.open, 'retour ouvert', 'retours ouverts')}</Badge>}
          {feedback.ideas > 0 && <Badge tone="neutral"><Lightbulb size={12} aria-hidden="true" />{plural(feedback.ideas, 'idée')}</Badge>}
        </span>
      )}
      <span className="ts-card-actions">
        {column !== 'ok' && (
          <button type="button" className="ts-quick is-ok" disabled={busy} onClick={onOk} aria-label={`Ça marche : ${feature.title}`}>
            <Check size={15} aria-hidden="true" /> Ça marche
          </button>
        )}
        {column !== 'ko' && (
          <button type="button" className="ts-quick is-ko" disabled={busy} onClick={onKo} aria-label={`Ne marche pas : ${feature.title}`}>
            <X size={15} aria-hidden="true" /> Ne marche pas
          </button>
        )}
      </span>
    </li>
  );
}

export function TesterBoard({ token, profile }: { token: string; profile: Profile }) {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const features = useMemo(() => catalogFor(profile), [profile]);
  const profiles = useMemo(() => [...new Set(features.map((feature) => feature.profile))], [features]);
  const { tests, error: testsError, retry } = useMyTests(token);
  const [reports, setReports] = useState<Report[] | null>(null);
  const [reportsError, setReportsError] = useState('');
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState('');
  const [area, setArea] = useState('');
  const [shownProfile, setShownProfile] = useState<'' | CatalogProfile>('');
  const [active, setActive] = useState<BoardColumn>('todo');
  const [limits, setLimits] = useState<Record<BoardColumn, number>>({ todo: PAGE, ko: PAGE, retest: PAGE, ok: PAGE });
  const [over, setOver] = useState<BoardColumn | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mode, setMode] = useState<DrawerMode>('view');
  const openId = params.get('fonction');
  const opened = openId ? featureById(openId) : null;
  // EVO-080 : retour traité ou à retester par l'administration : relu en direct.
  const liveReports = useLiveTick(['reports'], { minGapMs: 2000 });

  useEffect(() => {
    let active = true;
    setReportsError('');
    fetchMyFeedback(token).then((list) => { if (active) setReports(list.reports); }, (failure: unknown) => { if (active) setReportsError(errorText(failure)); });
    return () => { active = false; };
  }, [token, reload, liveReports]);

  const results = useMemo(() => new Map((tests?.results ?? []).map((result) => [result.featureId, result])), [tests]);
  const byFeature = useMemo(() => {
    const map = new Map<string, Report[]>();
    for (const report of reports ?? []) {
      const id = report.target.featureId;
      if (id) map.set(id, [...(map.get(id) ?? []), report]);
    }
    return map;
  }, [reports]);

  const open = useCallback((id: string | null, nextMode: DrawerMode = 'view') => {
    setMode(nextMode);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id) next.set('fonction', id); else next.delete('fonction');
      return next;
    }, { replace: !id });
  }, [setParams]);

  const updateTests = useCallback((change: (current: MyTests) => MyTests) => {
    publishMyTests(token, change(tests ?? { results: [], reviews: [] }));
  }, [token, tests]);

  const verdict = useCallback(async (feature: CatalogFeature, value: 'ok' | 'ko', text: string | undefined, clientId: string) => {
    const response = await saveTestResult(token, { featureId: feature.id, verdict: value, ...(text ? { text } : {}), clientId });
    updateTests((current) => ({ ...current, results: [response.result, ...current.results.filter((item) => item.featureId !== feature.id)] }));
    if (response.report) {
      const created = response.report;
      setReports((current) => [created, ...(current ?? []).filter((item) => item.id !== created.id)]);
    }
    toast(value === 'ok' ? `C’est noté : « ${feature.title} » marche.` : 'Merci : votre retour est parti à l’équipe.');
  }, [token, toast, updateTests]);

  const idea = useCallback(async (feature: CatalogFeature, text: string, clientId: string) => {
    const created = await sendTestIdea(token, { featureId: feature.id, text, clientId });
    setReports((current) => [created, ...(current ?? []).filter((item) => item.id !== created.id)]);
    toast('Merci pour votre idée : l’équipe la lira.');
  }, [token, toast]);

  async function quickOk(feature: CatalogFeature) {
    if (busy) return;
    setBusy(feature.id);
    try {
      await verdict(feature, 'ok', undefined, newClientId());
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(null);
    }
  }

  function drop(event: DragEvent<HTMLElement>, column: BoardColumn) {
    event.preventDefault();
    setOver(null);
    const feature = featureById(event.dataTransfer.getData('text/plain'));
    if (!feature || !features.includes(feature)) return;
    if (column === 'ok' && columnOf(results.get(feature.id)?.verdict) !== 'ok') void quickOk(feature);
    if (column === 'ko') open(feature.id, 'ko');
  }

  const areas = useMemo(() => {
    const seen = new Map<string, { value: string; label: string; profile: CatalogProfile }>();
    for (const feature of features) {
      if (shownProfile && feature.profile !== shownProfile) continue;
      const value = `${feature.profile}.${feature.area}`;
      if (!seen.has(value)) seen.set(value, { value, label: areaTitle(feature), profile: feature.profile });
    }
    return [...seen.values()];
  }, [features, shownProfile]);

  const filtered = features.filter((feature) => (!shownProfile || feature.profile === shownProfile)
    && (!area || `${feature.profile}.${feature.area}` === area) && matchesFeature(feature, query));
  const columns = boardColumns.map((column) => ({ ...column, items: filtered.filter((feature) => columnOf(results.get(feature.id)?.verdict) === column.id) }));

  const tested = features.filter((feature) => results.has(feature.id)).length;
  const count = (value: BoardColumn) => features.filter((feature) => columnOf(results.get(feature.id)?.verdict) === value).length;
  const percent = features.length ? Math.round((tested / features.length) * 100) : 0;
  const news = features.filter((feature) => (byFeature.get(feature.id) ?? []).some((report) => report.unseen));

  if (testsError || reportsError) {
    return (
      <div role="alert"><Callout tone="warning" title="Tests indisponibles"><p>{testsError || reportsError}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => { retry(); setReload((value) => value + 1); }}>Réessayer</button>
      </Callout></div>
    );
  }
  if (!tests || !reports) return <SkeletonCard lines={6} label="Chargement de vos tests…" />;

  if (!features.length) {
    return <Callout tone="info" title="Catalogue en préparation">Les fonctionnalités à tester pour votre profil arrivent bientôt.</Callout>;
  }

  return (
    <div className="ts-tester">
      <section className="kit-card ts-hero" aria-labelledby="ts-hero-title">
        <div className="ts-hero-main">
          <span className="ts-hero-icon" aria-hidden="true"><FlaskConical size={20} /></span>
          <div>
            <h2 id="ts-hero-title">Mes tests</h2>
            <p>Suivez le scénario de chaque fonctionnalité, puis dites si elle marche. Un « ne marche pas » part à l’équipe avec votre description ; sa réponse arrive ici.</p>
          </div>
        </div>
        <div className="ts-hero-progress">
          <p className="ts-hero-figure"><strong>{percent}&nbsp;%</strong> <span>testées · {tested} sur {plural(features.length, 'fonctionnalité')}</span></p>
          <ProgressBar value={percent} label="Fonctionnalités testées" />
          <dl className="ts-hero-stats">
            <div className="is-ok"><dt>Ça marche</dt><dd>{count('ok')}</dd></div>
            <div className="is-ko"><dt>Ne marche pas</dt><dd>{count('ko')}</dd></div>
            <div className="is-retest"><dt>À retester</dt><dd>{count('retest')}</dd></div>
          </dl>
        </div>
      </section>

      {news.length > 0 && (
        <div className="ts-news" role="status">
          <MessageSquareReply size={18} aria-hidden="true" />
          <span>{news.length > 1 ? `${news.length} nouvelles réponses de l’équipe :` : 'Nouvelle réponse de l’équipe :'}</span>
          {news.slice(0, 3).map((feature) => (
            <button key={feature.id} type="button" className="btn btn-soft btn-sm" onClick={() => open(feature.id)}>{feature.title}</button>
          ))}
        </div>
      )}

      <Toolbar label="Filtrer les fonctionnalités">
        <SearchField value={query} onChange={setQuery} label="Rechercher une fonctionnalité" placeholder="Rechercher une fonctionnalité" />
        {profiles.length > 1 && (
          <label className="ex-select ts-select"><span className="sr-only">Profil</span>
            <select value={shownProfile} onChange={(event) => { setShownProfile(event.target.value as '' | CatalogProfile); setArea(''); }}>
              <option value="">Tous les profils</option>
              {profiles.map((value) => <option key={value} value={value}>{catalogProfileLabels[value]}</option>)}
            </select>
          </label>
        )}
        <label className="ex-select ts-select"><span className="sr-only">Domaine</span>
          <select value={area} onChange={(event) => setArea(event.target.value)}>
            <option value="">Tous les domaines</option>
            {profiles.filter((value) => !shownProfile || value === shownProfile).map((value) => (
              <optgroup key={value} label={catalogProfileLabels[value]}>
                {areas.filter((item) => item.profile === value).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
      </Toolbar>

      <div className="ts-col-tabs" role="tablist" aria-label="Colonnes du tableau">
        {columns.map((column) => (
          <button key={column.id} type="button" role="tab" id={`ts-tab-${column.id}`} aria-controls={`ts-col-${column.id}`} aria-selected={active === column.id}
            className={`ts-col-tab is-${column.id}`} onClick={() => setActive(column.id)}>
            <span>{column.label}</span><span className="ts-col-tab-count">{column.items.length}</span>
          </button>
        ))}
      </div>

      <div className="ts-board" data-active={active}>
        {columns.map((column) => {
          const droppable = column.id === 'ok' || column.id === 'ko';
          const shown = column.items.slice(0, limits[column.id]);
          return (
            <section key={column.id} id={`ts-col-${column.id}`} className={`ts-col is-${column.id}${over === column.id ? ' is-over' : ''}${active === column.id ? ' is-active' : ''}`}
              aria-labelledby={`ts-col-title-${column.id}`} data-column={column.id}
              onDragOver={droppable ? (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOver(column.id); } : undefined}
              onDragLeave={droppable ? () => setOver(null) : undefined}
              onDrop={droppable ? (event) => drop(event, column.id) : undefined}>
              <header className="ts-col-head">
                <span className={`ts-col-dot is-${column.id}`} aria-hidden="true" />
                <h3 id={`ts-col-title-${column.id}`}>{column.label}</h3>
                <span className="ts-col-count" aria-label={plural(column.items.length, 'fonctionnalité')}>{column.items.length}</span>
              </header>
              {shown.length === 0 ? (
                <p className="ts-col-empty">{column.id === 'todo' ? 'Tout est testé pour ces filtres.' : column.id === 'ko' ? 'Rien de cassé pour l’instant.'
                  : column.id === 'retest' ? 'Aucune correction à vérifier.' : 'Glissez ici ce qui marche.'}</p>
              ) : (
                <ul className="ts-cards" aria-label={column.label}>
                  {shown.map((feature) => (
                    <FeatureCard key={feature.id} feature={feature} column={column.id} reports={byFeature.get(feature.id) ?? []} showProfile={profiles.length > 1}
                      busy={busy === feature.id} onOpen={() => open(feature.id)} onOk={() => void quickOk(feature)} onKo={() => open(feature.id, 'ko')} />
                  ))}
                </ul>
              )}
              {column.items.length > shown.length && (
                <button type="button" className="btn btn-ghost btn-sm ts-more" onClick={() => setLimits((current) => ({ ...current, [column.id]: current[column.id] + PAGE }))}>
                  Afficher plus ({column.items.length - shown.length})
                </button>
              )}
            </section>
          );
        })}
      </div>

      {opened && features.includes(opened) && (
        <FeatureDrawer key={opened.id} token={token} feature={opened} result={results.get(opened.id) ?? null} reports={byFeature.get(opened.id) ?? []}
          initialMode={mode} onClose={() => open(null)}
          onVerdict={(value, text, clientId) => verdict(opened, value, text, clientId)}
          onIdea={(text, clientId) => idea(opened, text, clientId)}
          onSeen={(seen) => setReports((current) => current && current.map((item) => item.id === seen.id ? { ...item, unseen: false, status: seen.status, resolution: seen.resolution } : item))} />
      )}
    </div>
  );
}
