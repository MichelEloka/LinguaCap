/**
 * Page « Signalements » (/espace/signalements, EVO-048).
 * - `side="reporter"` : « Mes signalements » : état, réponse de l'équipe (signée « L'équipe LinguaKlar »), historique ;
 *   les réponses non vues sont marquées lues à l'affichage (le badge « Nouvelle réponse » reste jusqu'au départ). La liste
 *   ne porte pas l'historique : celui des signalements pris en charge ou clos est lu à part (dernière réponse).
 * - `side="staff"` : file de l'équipe (administration pour tout ; permission Catalogue pour les activités hors examen, Q7)
 *   en `SplitView` : « Nouveaux / En cours / Traités », filtres de catégorie, de niveau et d'élément ; détail à droite
 *   (`ReportDetail`). À 390 px : la liste, puis le détail plein écran avec retour. « Mes signalements » reste accessible
 *   (`?vue=mes`). Le signalement ouvert est dans l'adresse (`?report=<id>`, comme les liens des avis ; identifiant sans
 *   donnée personnelle).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, ArrowLeft, ArrowRight, BookOpen, CircleCheck, Flag, Inbox, ListChecks, RotateCcw } from 'lucide-react';
import { Badge, EmptyState, PageHeading } from '../../components/ui';
import { Callout, Card, Drawer, Segmented, SkeletonCard, SplitView } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { useLiveSignal, useLiveTick } from '../../integration/live';
import {
  isClosedReport, reportCategories, reportCategoryLabels, reportNumber, reportTargetLabels, type Report, type ReportCategory, type ReportEvent,
  type ReportList, type ReportTargetKind,
} from '../../integration/reports';
import { notifyAttentionChanged, useAttention } from '../exchanges/attention';
import { errorText, fullMoment, plural, shortMoment, TeamMark } from '../exchanges/common';
import { ReportDetail, ReportHistory } from './ReportDetail';
import { CategoryTile, hasQuote, lastAnswer, ReportQuote, StatusBadge, targetMeta, targetTitle, useCompact } from './report-parts';
import './reports.css';

type Tab = 'new' | 'in_progress' | 'done';

// ---------------------------------------------------------------------------------------------------------------------
// « Mes signalements »
// ---------------------------------------------------------------------------------------------------------------------

function MyReportCard({ report, events, seenNow, onOpen }: { report: Report; events: ReportEvent[]; seenNow: boolean; onOpen: () => void }) {
  const answer = lastAnswer(events);
  const fresh = report.unseen || seenNow;
  return (
    <article className={`rp-card is-${report.status}${fresh ? ' is-unseen' : ''}`} aria-label={`Signalement ${reportNumber(report)} : ${targetTitle(report)}`}>
      <header className="rp-card-head">
        <CategoryTile report={report} />
        <div className="rp-card-who">
          <strong>{targetTitle(report)}</strong>
          <small>{reportCategoryLabels[report.category].label} · <time dateTime={report.createdAt} title={fullMoment(report.createdAt)}>{shortMoment(report.createdAt)}</time></small>
        </div>
        <span className="rp-card-tags">
          {fresh && <Badge tone="neutral">{isClosedReport(report.status) ? 'Nouveau' : 'Nouvelle réponse'}</Badge>}
          <StatusBadge report={report} side="reporter" />
        </span>
      </header>
      {hasQuote(report) && <ReportQuote report={report} compact />}
      <p className="rp-card-text"><span>Vous :</span> {report.text}</p>
      {answer ? (
        <div className="rp-answer">
          <span className="rp-signature"><TeamMark size={22} /> L’équipe LinguaKlar <time dateTime={answer.createdAt}>· {shortMoment(answer.createdAt)}</time></span>
          <p>{answer.text}</p>
        </div>
      ) : !isClosedReport(report.status) && (
        <p className="rp-waiting">{report.status === 'new' ? 'L’équipe va le lire : vous serez prévenu de sa réponse.' : 'L’équipe s’en occupe.'}</p>
      )}
      <footer className="rp-card-actions">
        {report.target.kind === 'activity' && report.target.link && (
          <Link className="btn btn-ghost btn-sm" to={report.target.link}><BookOpen size={15} aria-hidden="true" /> Voir l’activité</Link>
        )}
        <button type="button" className="btn btn-outline btn-sm" onClick={onOpen}><ListChecks size={15} aria-hidden="true" /> Historique</button>
      </footer>
    </article>
  );
}

function MyReports({ token }: { token: string }) {
  const [params, setParams] = useSearchParams();
  const attention = useAttention();
  const signal = attention.summary?.unreadUpdates ?? 0;
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useLiveSignal(['reports'], () => setReload((value) => value + 1));
  const [filter, setFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [seenNow, setSeenNow] = useState<Set<string>>(() => new Set());
  const [events, setEvents] = useState<Record<string, ReportEvent[]>>({});
  const openId = params.get('report');

  useEffect(() => {
    let active = true;
    requestApi<ReportList>('/reports?scope=mine', token).then((list) => {
      if (!active) return;
      setError('');
      setReports(list.reports);
    }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, reload, signal]);

  // Historique des signalements pris en charge ou clos (la liste n'en porte pas) : dernière réponse sur la carte. Les
  // réponses non vues sont marquées lues (le badge reste pendant la visite) ; `read` renvoie aussi l'historique.
  const changedKey = (reports ?? []).map((report) => `${report.id}:${report.updatedAt}`).join('|');
  useEffect(() => {
    let active = true;
    for (const report of reports ?? []) {
      if (report.status === 'new' && !report.unseen) continue;
      if (report.unseen) setSeenNow((current) => new Set(current).add(report.id));
      const call = report.unseen ? requestApi<Report>(`/reports/${report.id}/read`, token, { method: 'POST', body: {} })
        : requestApi<Report>(`/reports/${report.id}`, token);
      call.then((detail) => {
        if (!active) return;
        setEvents((current) => ({ ...current, [detail.id]: detail.events }));
        if (!report.unseen) return;
        setReports((list) => list && list.map((item) => item.id === detail.id ? { ...detail, events: [] } : item));
        notifyAttentionChanged();
      }, () => undefined);
    }
    return () => { active = false; };
  }, [changedKey, token]); // eslint-disable-line react-hooks/exhaustive-deps

  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('report', id); else next.delete('report');
    setParams(next, { replace: !id });
  };

  const counts = useMemo(() => ({
    open: (reports ?? []).filter((report) => !isClosedReport(report.status)).length,
    closed: (reports ?? []).filter((report) => isClosedReport(report.status)).length,
  }), [reports]);
  const shown = (reports ?? []).filter((report) => filter === 'all' || (filter === 'open') !== isClosedReport(report.status));

  if (error && !reports) {
    return (
      <div role="alert"><Callout tone="warning" title="Signalements indisponibles"><p>{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button></Callout></div>
    );
  }
  return (
    <div className="rp-mine">
      {reports && reports.length > 0 && (
        <div className="rp-tools">
          <Segmented label="État des signalements" value={filter} onChange={setFilter} options={[
            { value: 'all', label: 'Tous' },
            { value: 'open', label: `En cours${counts.open ? ` (${counts.open})` : ''}` },
            { value: 'closed', label: `Traités${counts.closed ? ` (${counts.closed})` : ''}` },
          ]} />
        </div>
      )}
      {!reports ? <SkeletonCard lines={4} label="Chargement de vos signalements…" /> : shown.length === 0 ? (
        <Card>
          <EmptyState icon={<Flag size={26} />} title={reports.length ? 'Aucun signalement dans cette catégorie' : 'Aucun signalement pour le moment'}
            description="Un problème dans une activité, un message ou un écran ? Touchez « Signaler » en tête de l’activité, ou « Signaler un problème » dans le menu de votre compte." />
        </Card>
      ) : (
        <div className="rp-grid lc-stagger">
          {shown.map((report) => <MyReportCard key={report.id} report={report} events={events[report.id] ?? report.events} seenNow={seenNow.has(report.id)}
            onOpen={() => setOpen(report.id)} />)}
        </div>
      )}
      {openId && <MyReportDrawer token={token} id={openId} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Historique d'un de mes signalements (réponses visibles seulement). */
function MyReportDrawer({ token, id, onClose }: { token: string; id: string; onClose: () => void }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  // EVO-080 : réponse ou décision reçue pendant la lecture : relue en direct.
  const live = useLiveTick(['reports'], { minGapMs: 1500 });
  useEffect(() => {
    let active = true;
    requestApi<Report>(`/reports/${encodeURIComponent(id)}`, token).then((value) => {
      if (!active) return;
      setReport(value);
      if (value.unseen) requestApi(`/reports/${value.id}/read`, token, { method: 'POST', body: {} }).then(() => notifyAttentionChanged(), () => undefined);
    }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [id, token, live]);
  return (
    <Drawer title={report ? targetTitle(report) : 'Signalement'} description={report ? `${reportCategoryLabels[report.category].label} · ${reportNumber(report)}` : undefined}
      onClose={onClose} footer={<button type="button" className="btn btn-primary" onClick={onClose}>Fermer</button>}>
      {error ? <p className="inline-message warning" role="alert">{error}</p> : !report ? <SkeletonCard lines={5} label="Chargement du signalement…" /> : (
        <div className="rp-form">
          <div className="rp-drawer-status"><StatusBadge report={report} side="reporter" /><span className="rp-meta">{targetMeta(report)}</span></div>
          {hasQuote(report) && <ReportQuote report={report} />}
          <section className="rp-block" aria-label="Votre signalement">
            <h3>Votre signalement</h3>
            <p className="rp-text">{report.text}</p>
          </section>
          <section className="rp-block" aria-label="Suivi">
            <h3>Suivi</h3>
            <ReportHistory report={report} side="reporter" />
          </section>
        </div>
      )}
    </Drawer>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// File de l'équipe
// ---------------------------------------------------------------------------------------------------------------------

function QueueRow({ report, current, onOpen }: { report: Report; current: boolean; onOpen: () => void }) {
  return (
    <li>
      <button type="button" className={`rp-row${report.status === 'new' ? ' is-new' : ''}`} aria-pressed={current} onClick={onOpen}
        aria-label={`${targetTitle(report)}, ${reportCategoryLabels[report.category].label}, signalé par ${report.reporter?.name ?? 'un compte supprimé'}`}>
        <CategoryTile report={report} size={40} />
        <span className="rp-row-main">
          <span className="rp-row-top">
            <strong>{targetTitle(report)}</strong>
            <time dateTime={report.createdAt}>{shortMoment(report.createdAt)}</time>
          </span>
          <small className="rp-row-meta">{reportCategoryLabels[report.category].label}{report.target.levelCode ? ` · ${report.target.levelCode}` : ''} · {report.reporter?.name ?? 'Compte supprimé'}</small>
          <span className="rp-row-text">{report.text}</span>
          {(report.target.context === 'exam' || report.target.messageHidden || (isClosedReport(report.status))) && (
            <span className="rp-row-tags">
              {report.target.context === 'exam' && <Badge tone="violet">Examen</Badge>}
              {report.target.messageHidden && <Badge tone="neutral">Masqué</Badge>}
              {isClosedReport(report.status) && <StatusBadge report={report} side="staff" />}
            </span>
          )}
        </span>
        {report.status === 'new' && <i className="ex-unread-dot rp-row-dot" aria-hidden="true" />}
      </button>
    </li>
  );
}

function ReportQueue({ token }: { token: string }) {
  const [params, setParams] = useSearchParams();
  const compact = useCompact();
  const attention = useAttention();
  const signal = attention.count('reports') ?? 0;
  const [tab, setTab] = useState<Tab>('new');
  const [category, setCategory] = useState<'' | ReportCategory>('');
  const [level, setLevel] = useState('');
  const [kind, setKind] = useState<'' | ReportTargetKind>('');
  const [reports, setReports] = useState<Report[] | null>(null);
  const [counts, setCounts] = useState<ReportList['counts'] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useLiveSignal(['reports'], () => setReload((value) => value + 1));
  const selected = params.get('report');

  useEffect(() => {
    let active = true;
    const extra = category ? `&category=${category}` : '';
    const statuses = tab === 'done' ? ['resolved', 'rejected'] : [tab];
    Promise.all(statuses.map((status) => requestApi<ReportList>(`/reports?scope=queue&status=${status}${extra}`, token))).then((lists) => {
      if (!active) return;
      setError('');
      setCounts(lists[0].counts);
      const merged = lists.flatMap((list) => list.reports);
      setReports(tab === 'new' ? merged : merged.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, tab, category, reload, signal]);

  const open = useCallback((id: string | null, replace = false) => {
    const next = new URLSearchParams(params);
    if (id) next.set('report', id); else next.delete('report');
    setParams(next, { replace });
  }, [params, setParams]);

  const levels = useMemo(() => [...new Set((reports ?? []).map((report) => report.target.levelCode).filter((code): code is string => Boolean(code)))].sort(), [reports]);
  const shown = (reports ?? []).filter((report) => (!level || report.target.levelCode === level) && (!kind || report.target.kind === kind));

  // Sur bureau, le premier signalement s'ouvre d'emblée ; sur mobile, la liste d'abord.
  useEffect(() => {
    if (compact || selected || !shown.length) return;
    open(shown[0].id, true);
  }, [compact, selected, shown, open]);

  const update = useCallback((next: Report) => {
    setReports((list) => list && list.map((item) => item.id === next.id ? { ...next } : item));
    setReload((value) => value + 1);
  }, []);

  const empty = tab === 'new' ? { icon: <CircleCheck size={22} />, title: 'Aucun nouveau signalement', text: 'Tout est pris en charge. Les nouveaux signalements arriveront ici.' }
    : tab === 'in_progress' ? { icon: <Inbox size={22} />, title: 'Aucun signalement en cours', text: 'Prenez en charge un nouveau signalement pour le suivre ici.' }
    : { icon: <Archive size={22} />, title: 'Aucun signalement traité', text: 'Les signalements résolus ou rejetés sont rangés ici.' };

  const list = (
    <section className="kit-card is-flush rp-list" aria-labelledby="rp-list-title">
      <header className="rp-list-head">
        <div>
          <h2 id="rp-list-title">File des signalements</h2>
          <p>{counts ? counts.new || counts.inProgress ? `${plural(counts.new, 'nouveau', 'nouveaux')} · ${counts.inProgress} en cours` : 'Tout est traité' : 'Chargement…'}</p>
        </div>
        <Flag size={20} aria-hidden="true" />
      </header>
      <div className="rp-list-tools">
        <Segmented<Tab> label="État des signalements" value={tab} onChange={(value) => { setTab(value); setReports(null); if (!compact) open(null, true); }} options={[
          { value: 'new', label: `Nouveaux${counts?.new ? ` (${counts.new})` : ''}` },
          { value: 'in_progress', label: `En cours${counts?.inProgress ? ` (${counts.inProgress})` : ''}` },
          { value: 'done', label: 'Traités' },
        ]} />
        <div className="rp-filters">
          <label className="ex-select"><span className="sr-only">Catégorie</span>
            <select value={category} onChange={(event) => setCategory(event.target.value as '' | ReportCategory)}>
              <option value="">Toutes catégories</option>
              {reportCategories.map((value) => <option key={value} value={value}>{reportCategoryLabels[value].label}</option>)}
            </select>
          </label>
          <label className="ex-select"><span className="sr-only">Élément</span>
            <select value={kind} onChange={(event) => setKind(event.target.value as '' | ReportTargetKind)}>
              <option value="">Tous éléments</option>
              {/* Les retours des testeurs (`feature`) vivent dans l'espace « Tests », jamais dans cette file. */}
              {(Object.keys(reportTargetLabels) as ReportTargetKind[]).filter((value) => value !== 'feature')
                .map((value) => <option key={value} value={value}>{reportTargetLabels[value]}</option>)}
            </select>
          </label>
          {levels.length > 0 && (
            <label className="ex-select"><span className="sr-only">Niveau</span>
              <select value={level} onChange={(event) => setLevel(event.target.value)}>
                <option value="">Tous niveaux</option>
                {levels.map((code) => <option key={code} value={code}>{code}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>
      {error && !reports ? (
        <div className="rp-list-state" role="alert">
          <Callout tone="warning" title="Signalements indisponibles"><p>{error}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout>
        </div>
      ) : !reports ? (
        <div className="rp-list-state"><SkeletonCard lines={4} label="Chargement des signalements…" /></div>
      ) : shown.length === 0 ? (
        <div className="ex-list-empty">
          <span aria-hidden="true">{empty.icon}</span>
          <strong>{reports.length ? 'Aucun signalement pour ces filtres' : empty.title}</strong>
          <p>{reports.length ? 'Élargissez les filtres pour voir les autres.' : empty.text}</p>
        </div>
      ) : (
        <ul className="rp-rows lc-stagger" aria-label="Signalements">
          {shown.map((report) => <QueueRow key={report.id} report={report} current={report.id === selected} onOpen={() => open(report.id)} />)}
        </ul>
      )}
    </section>
  );

  const detail = selected ? (
    <ReportDetail key={selected} token={token} id={selected} others={reports ?? []} onBack={compact ? () => open(null) : undefined} onChange={update} />
  ) : (
    <section className="kit-card ex-placeholder" aria-label="Aucun signalement ouvert">
      <span aria-hidden="true"><Flag size={28} /></span>
      <strong>Choisissez un signalement</strong>
      <p>L’élément signalé, le contexte technique et l’historique s’affichent ici, avec les actions.</p>
    </section>
  );

  return <SplitView hasDetail={Boolean(selected)} list={list} detail={detail} />;
}

/** Page /espace/signalements : « Mes signalements » ou file de l'équipe. */
export function ReportsPage({ token, side }: { token: string; side: 'reporter' | 'staff' }) {
  const [params] = useSearchParams();
  const mine = side === 'reporter' || params.get('vue') === 'mes';
  const selected = Boolean(params.get('report'));
  return (
    <div className={`rp-page${side === 'staff' && !mine ? ' rp-queue-page' : ''}${selected ? ' has-detail' : ''}`}>
      <PageHeading title={mine ? 'Mes signalements' : 'Signalements'}
        description={mine ? 'Les problèmes que vous avez signalés et les réponses de l’équipe. Seule l’équipe qui les traite les lit.'
          : 'Problèmes signalés dans les activités, les messages et les écrans : les nouveaux d’abord, les plus récents en tête.'}
        action={side === 'staff' ? mine
          ? <Link className="btn btn-outline" to="/espace/signalements"><ArrowLeft size={17} aria-hidden="true" /> File de l’équipe</Link>
          : <Link className="btn btn-outline" to="/espace/signalements?vue=mes">Mes signalements <ArrowRight size={17} aria-hidden="true" /></Link>
          : undefined} />
      {mine ? <MyReports token={token} /> : <ReportQueue token={token} />}
    </div>
  );
}
