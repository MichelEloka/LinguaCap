/**
 * Vues de l'administration dans l'espace « Tests » (EVO-058) :
 * - « Synthèse » : couverture du catalogue entier (cinq profils) d'après GET /tests/overview, filtres par profil, état et
 *   recherche, liste par profil puis domaine avec la barre ça marche / ne marche pas / à retester ; une fonctionnalité
 *   s'ouvre dans un panneau (scénario, verdicts, retours ouverts et leurs testeurs) ;
 * - « Retours » : file des retours (GET /reports?scope=queue&target=feature), détail et actions de `ReportDetail`
 *   (`?retour=<id>`) ;
 * - « Modules » : avis des testeurs par module (moyenne, nombre, à lire), « Marquer pris en compte » ;
 * - « Testeurs » : comptes testeurs, leur avancement et le lien vers leur fiche.
 * Le panneau d'une fonctionnalité montre aussi qui a marqué quoi (EVO-133, GET /tests/features/{id}/results) : le verdict
 * de chaque testeur avec sa date, et l'historique des marques et des « à retester » avec leur auteur.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive, ArrowRight, CheckCircle2, CircleCheck, CircleDashed, ClipboardList, FlaskConical, Gauge, Inbox, Lightbulb, MessageSquareText, RotateCcw, Star, UserRound, XCircle,
} from 'lucide-react';
import { Badge, EmptyState, StatCard } from '../../components/ui';
import { Avatar, Callout, Chip, Drawer, SearchField, Segmented, SkeletonCard, SplitView, Toolbar, useToast } from '../../design/kit';
import { roleNames } from '../../integration/api';
import type { Report, ReportStatus } from '../../integration/reports';
import {
  feedbackState, fetchFeatureResults, fetchFeedbackQueue, fetchModuleReviews, handleModuleReview, ratingLabels,
  type FeatureStat, type ModuleReview, type ModuleStat, type TestFeatureResults, type TestOverview, type TestVerdict,
} from '../../integration/testing';
import type { AdminUser } from '../pilot/AccountsPilot';
import { formatDate, formatRelative, TestingBadges } from '../pilot/admin-common';
import { errorText, plural, shortMoment } from '../exchanges/common';
import { notifyAttentionChanged, useAttention } from '../exchanges/attention';
import { ReportDetail } from '../reports/ReportDetail';
import { calmTone, targetTitle, useCompact } from '../reports/report-parts';
import { allFeatures, areaTitle, catalogProfileLabels, catalogProfiles, catalogs, featureById, matchesFeature, type CatalogFeature, type CatalogProfile } from './catalog';
import { FeatureScenario } from './tester-board';
import { RatingStars } from './module-reviews';
import '../exchanges/exchanges.css';
import './testing.css';
import { useLiveTick } from '../../integration/live';

type FeatureState = 'todo' | 'ko' | 'retest' | 'ok';
/** État d'une fonctionnalité pour l'équipe : un « ne marche pas » l'emporte, puis « à retester », puis « ça marche ». */
const stateOf = (stat?: FeatureStat): FeatureState => !stat ? 'todo' : stat.ko > 0 ? 'ko' : stat.retest > 0 ? 'retest' : stat.ok > 0 ? 'ok' : 'todo';
const stateLabels: Record<FeatureState, string> = { todo: 'Jamais testée', ko: 'Ne marche pas', retest: 'À retester', ok: 'Ça marche' };

type StateFilter = 'all' | 'ko' | 'retest' | 'never' | 'ideas';
const stateFilters: { value: StateFilter; label: string }[] = [
  { value: 'all', label: 'Toutes' }, { value: 'ko', label: 'Ne marche pas' }, { value: 'retest', label: 'À retester' },
  { value: 'never', label: 'Jamais testées' }, { value: 'ideas', label: 'Idées ouvertes' },
];
const GROUP_PAGE = 40;
const allStatuses: ReportStatus[] = ['new', 'in_progress', 'resolved', 'rejected'];

/** Barre empilée ça marche / ne marche pas / à retester. */
function VerdictBar({ stat }: { stat?: FeatureStat }) {
  const ok = stat?.ok ?? 0; const ko = stat?.ko ?? 0; const retest = stat?.retest ?? 0;
  const total = ok + ko + retest;
  return (
    <span className={`ts-stack${total ? '' : ' is-empty'}`} role="img"
      aria-label={total ? `${ok} ça marche, ${ko} ne marche pas, ${retest} à retester` : 'Jamais testée'}>
      {ok > 0 && <i className="is-ok" style={{ flexGrow: ok }} />}
      {ko > 0 && <i className="is-ko" style={{ flexGrow: ko }} />}
      {retest > 0 && <i className="is-retest" style={{ flexGrow: retest }} />}
    </span>
  );
}

/** Retours d'une fonctionnalité (tous états), pour le panneau de la synthèse. */
function useFeatureFeedback(token: string, featureId: string) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState('');
  // EVO-080 : retour envoyé ou traité ailleurs : relu en direct.
  const live = useLiveTick(['reports'], { minGapMs: 2000 });
  useEffect(() => {
    let active = true;
    Promise.all(allStatuses.map((status) => fetchFeedbackQueue(token, status))).then((lists) => {
      if (!active) return;
      setReports(lists.flatMap((list) => list.reports).filter((report) => report.target.featureId === featureId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, featureId, live]);
  return { reports, error };
}

const verdictLabels: Record<TestVerdict, string> = { ok: 'Ça marche', ko: 'Ne marche pas', retest: 'À retester' };
/** Marque du testeur, phrase entière (traduite d'un bloc). */
const markedTexts: Record<TestVerdict, string> = { ok: 'a marqué « Ça marche »', ko: 'a marqué « Ne marche pas »', retest: 'a marqué « À retester »' };
/** Date et heure d'une marque, au format de l'interface. */
const longMoment = (iso: string) => formatDate(iso, true);

/**
 * Qui a marqué quoi (EVO-133) : verdict courant de chaque testeur (nom, verdict, date) et historique des marques et des
 * changements d'état (« à retester » : l'administrateur qui a corrigé), relus en direct.
 */
function FeatureMarks({ token, featureId }: { token: string; featureId: string }) {
  const [data, setData] = useState<TestFeatureResults | null>(null);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const live = useLiveTick(['tests', 'reports'], { minGapMs: 2000 });
  useEffect(() => {
    let active = true;
    fetchFeatureResults(token, featureId).then((next) => { if (active) { setData(next); setError(''); } },
      (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, featureId, live]);
  const history = data ? (all ? data.history : data.history.slice(0, 8)) : [];
  return (
    <>
      <section className="ts-marks" aria-labelledby="ts-marks-title">
        <h3 id="ts-marks-title">Qui a marqué quoi</h3>
        {error ? <p className="ts-field-error" role="alert">{error}</p> : !data ? <SkeletonCard lines={2} label="Chargement des verdicts…" />
          : data.results.length === 0 ? <p className="ts-muted">Aucun testeur n’a encore marqué cette fonctionnalité.</p> : (
            <ul className="ts-mark-list" aria-label="Verdicts des testeurs">
              {data.results.map((item) => (
                <li key={`${item.tester.id ?? 'supprime'}-${item.updatedAt}`} className="ts-mark">
                  <Avatar name={item.tester.name} size={28} />
                  <span className="ts-mark-who"><strong>{item.tester.name}</strong>
                    <small>{item.tester.role ? roleNames[item.tester.role as keyof typeof roleNames] ?? '' : ''}</small></span>
                  <span className="ts-mark-verdict"><span className={`ts-dot is-${item.verdict}`} aria-hidden="true" />{verdictLabels[item.verdict]}</span>
                  <time dateTime={item.updatedAt} title={longMoment(item.updatedAt)}>{longMoment(item.updatedAt)}</time>
                </li>
              ))}
            </ul>
          )}
      </section>
      {data && data.history.length > 0 && (
        <section className="ts-marks" aria-labelledby="ts-history-title">
          <h3 id="ts-history-title">Historique des verdicts</h3>
          <ol className="ts-history" aria-label="Historique des verdicts">
            {history.map((item, index) => {
              const byTeam = item.changedBy && item.changedBy.id !== item.tester.id;
              return (
                <li key={`${item.at}-${index}`}>
                  <span className={`ts-dot is-${item.verdict}`} aria-hidden="true" />
                  <span className="ts-history-text">
                    {byTeam
                      ? <><strong>{item.changedBy?.name}</strong> a remis à retester le verdict de <strong>{item.tester.name}</strong></>
                      : !item.changedBy && item.verdict === 'retest'
                        ? <>Verdict de <strong>{item.tester.name}</strong> remis à retester</>
                        : <><strong>{item.tester.name}</strong> {markedTexts[item.verdict]}</>}
                  </span>
                  <time dateTime={item.at}>{longMoment(item.at)}</time>
                </li>
              );
            })}
          </ol>
          {data.history.length > 8 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(!all)}>
              {all ? 'Réduire' : `Voir les ${data.history.length} changements`}
            </button>
          )}
        </section>
      )}
    </>
  );
}

function AdminFeatureDrawer({ token, feature, stat, onClose, onOpenRetour }: {
  token: string; feature: CatalogFeature; stat?: FeatureStat; onClose: () => void; onOpenRetour: (id: string) => void;
}) {
  const { reports, error } = useFeatureFeedback(token, feature.id);
  const state = stateOf(stat);
  return (
    <Drawer wide title={feature.title} description={`${areaTitle(feature)} · ${catalogProfileLabels[feature.profile]}`} onClose={onClose}>
      <div className="ts-drawer">
        <div className="ts-drawer-state">
          <span className={`ts-state is-${state}`}><span className={`ts-dot is-${state}`} aria-hidden="true" />{stateLabels[state]}</span>
          {stat?.lastAt && <small>Dernier verdict {formatRelative(stat.lastAt)}</small>}
          <code className="ts-feature-id">{feature.id}</code>
        </div>
        <dl className="ts-verdict-counts">
          <div className="is-ok"><dt>Ça marche</dt><dd>{stat?.ok ?? 0}</dd></div>
          <div className="is-ko"><dt>Ne marche pas</dt><dd>{stat?.ko ?? 0}</dd></div>
          <div className="is-retest"><dt>À retester</dt><dd>{stat?.retest ?? 0}</dd></div>
        </dl>
        {/* Qui a marqué quoi (EVO-133) : nom du testeur et date de chaque verdict, historique des changements. */}
        <FeatureMarks token={token} featureId={feature.id} />
        <FeatureScenario feature={feature} />
        <section className="ts-feedback" aria-labelledby="ts-admin-feedback-title">
          <h3 id="ts-admin-feedback-title">Retours des testeurs</h3>
          {error ? <p className="ts-field-error" role="alert">{error}</p> : !reports ? <SkeletonCard lines={2} label="Chargement des retours…" />
            : reports.length === 0 ? <p className="ts-muted">Aucun retour sur cette fonctionnalité.</p> : (
              <ul className="ts-fb-list">
                {reports.map((report) => {
                  const shown = feedbackState(report);
                  return (
                    <li key={report.id} className="ts-fb">
                      <div className="ts-fb-head">
                        <span className={`ts-fb-kind is-${report.category === 'idea' ? 'idea' : 'bug'}`}>
                          {report.category === 'idea' ? <><Lightbulb size={13} aria-hidden="true" />Idée</> : <><XCircle size={13} aria-hidden="true" />Ne marche pas</>}
                        </span>
                        <Badge tone={calmTone(shown.tone)}>{shown.label}</Badge>
                        <span className="ts-fb-author"><UserRound size={13} aria-hidden="true" />{report.reporter?.name ?? 'Compte supprimé'}</span>
                        <time dateTime={report.createdAt}>{shortMoment(report.createdAt)}</time>
                      </div>
                      <p className="ts-fb-text">{report.text}</p>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenRetour(report.id)}>
                        Ouvrir le retour <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
        </section>
      </div>
    </Drawer>
  );
}

/** Onglet « Synthèse ». */
export function AdminSynthesis({ token, overview, onOpenRetour }: { token: string; overview: TestOverview; onOpenRetour: (id: string) => void }) {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [profile, setProfile] = useState<'' | CatalogProfile>('');
  const [filter, setFilter] = useState<StateFilter>('all');
  const [limits, setLimits] = useState<Record<string, number>>({});
  const stats = useMemo(() => new Map(overview.features.map((stat) => [stat.featureId, stat])), [overview]);
  const opened = featureById(params.get('fonction'));

  const total = allFeatures.length;
  const states = allFeatures.map((feature) => stateOf(stats.get(feature.id)));
  const tested = states.filter((state) => state !== 'todo').length;
  const countOf = (value: FeatureState) => states.filter((state) => state === value).length;
  const coverage = total ? Math.round((tested / total) * 100) : 0;

  const visible = allFeatures.filter((feature) => {
    const stat = stats.get(feature.id);
    const state = stateOf(stat);
    return (!profile || feature.profile === profile) && matchesFeature(feature, query)
      && (filter === 'all' || (filter === 'never' ? state === 'todo' : filter === 'ideas' ? (stat?.ideasOpen ?? 0) > 0 : state === filter));
  });

  const open = (id: string | null) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id) next.set('fonction', id); else next.delete('fonction');
    return next;
  }, { replace: !id });

  return (
    <div className="ts-admin">
      <div className="ts-stats">
        <StatCard label="Fonctionnalités" value={total} icon={<ClipboardList size={20} />} note={`${catalogProfiles.length} profils`} />
        <StatCard label="Testées" value={tested} icon={<FlaskConical size={20} />} note={`Couverture ${coverage} %`} />
        <StatCard label="Ça marche" value={countOf('ok')} icon={<CheckCircle2 size={20} />} />
        <div className={`ts-stat${countOf('ko') > 0 ? ' is-alert' : ''}`}><StatCard label="Ne marche pas" value={countOf('ko')} icon={<XCircle size={20} />} /></div>
        <StatCard label="À retester" value={countOf('retest')} icon={<RotateCcw size={20} />} />
        <StatCard label="Couverture" value={`${coverage} %`} icon={<Gauge size={20} />} note={`${total - tested} jamais testées`} />
      </div>

      <section className="kit-card ts-filters" aria-label="Filtres de la synthèse">
        <Toolbar>
          <SearchField value={query} onChange={setQuery} label="Rechercher une fonctionnalité" placeholder="Rechercher une fonctionnalité" />
          <label className="ex-select ts-select"><span className="sr-only">Profil</span>
            <select value={profile} onChange={(event) => setProfile(event.target.value as '' | CatalogProfile)}>
              <option value="">Tous les profils</option>
              {catalogProfiles.map((value) => <option key={value} value={value}>{catalogProfileLabels[value]}</option>)}
            </select>
          </label>
        </Toolbar>
        <div className="admin-chips ts-chips" role="group" aria-label="Filtrer par état">
          {stateFilters.map((item) => <Chip key={item.value} selected={filter === item.value} onClick={() => setFilter(item.value)}>{item.label}</Chip>)}
        </div>
      </section>

      {visible.length === 0 ? (
        <EmptyState icon={<FlaskConical size={26} />} title="Aucune fonctionnalité pour ces filtres" description="Modifiez la recherche ou choisissez un autre état."
          action={<button type="button" className="btn btn-soft btn-sm" onClick={() => { setQuery(''); setProfile(''); setFilter('all'); }}>Tout afficher</button>} />
      ) : catalogProfiles.map((value) => {
        const items = visible.filter((feature) => feature.profile === value);
        if (!items.length) return null;
        const shown = items.slice(0, limits[value] ?? GROUP_PAGE);
        const areas = catalogs[value].areas.filter((area) => shown.some((feature) => feature.area === area.id));
        const groupTested = items.filter((feature) => stats.has(feature.id) && stateOf(stats.get(feature.id)) !== 'todo').length;
        return (
          <section key={value} className="kit-card is-flush ts-group" aria-labelledby={`ts-group-${value}`}>
            <header className="ts-group-head">
              <h2 id={`ts-group-${value}`}>{catalogProfileLabels[value]}</h2>
              <p>{plural(items.length, 'fonctionnalité')} · {groupTested} testée{groupTested > 1 ? 's' : ''}</p>
            </header>
            {areas.map((area) => (
              <div key={area.id} className="ts-area">
                <h3>{area.title}</h3>
                <ul className="ts-rows">
                  {shown.filter((feature) => feature.area === area.id).map((feature) => {
                    const stat = stats.get(feature.id);
                    return (
                      <li key={feature.id}>
                        <button type="button" className={`ts-row is-${stateOf(stat)}`} onClick={() => open(feature.id)}>
                          <span className="ts-row-main">
                            <strong>{feature.title}</strong>
                            <small>{stat ? `${stat.ok} ✓ · ${stat.ko} ✗ · ${stat.retest} à retester` : 'Jamais testée'}</small>
                          </span>
                          <span className="ts-row-tags">
                            {(stat?.feedbackOpen ?? 0) > 0 && <Badge tone="red">{plural(stat?.feedbackOpen ?? 0, 'retour', 'retours')}</Badge>}
                            {(stat?.ideasOpen ?? 0) > 0 && <Badge tone="neutral"><Lightbulb size={12} aria-hidden="true" />{plural(stat?.ideasOpen ?? 0, 'idée')}</Badge>}
                          </span>
                          <VerdictBar stat={stat} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {items.length > shown.length && (
              <button type="button" className="btn btn-ghost btn-sm ts-more" onClick={() => setLimits((current) => ({ ...current, [value]: shown.length + GROUP_PAGE }))}>
                Afficher plus ({items.length - shown.length})
              </button>
            )}
          </section>
        );
      })}

      {opened && <AdminFeatureDrawer key={opened.id} token={token} feature={opened} stat={stats.get(opened.id)} onClose={() => open(null)} onOpenRetour={onOpenRetour} />}
    </div>
  );
}

type QueueTab = 'new' | 'in_progress' | 'done';

function FeedbackRow({ report, current, onOpen }: { report: Report; current: boolean; onOpen: () => void }) {
  const idea = report.category === 'idea';
  return (
    <li>
      <button type="button" className={`rp-row ts-queue-row${report.status === 'new' ? ' is-new' : ''}`} aria-pressed={current} onClick={onOpen}
        aria-label={`${targetTitle(report)}, ${idea ? 'idée' : 'ne marche pas'}, par ${report.reporter?.name ?? 'un compte supprimé'}`}>
        <span className={`ts-queue-tile is-${idea ? 'idea' : 'bug'}`} aria-hidden="true">{idea ? <Lightbulb size={18} /> : <XCircle size={18} />}</span>
        <span className="rp-row-main">
          <span className="rp-row-top">
            <strong>{targetTitle(report)}</strong>
            <time dateTime={report.createdAt}>{shortMoment(report.createdAt)}</time>
          </span>
          <small className="rp-row-meta">{idea ? 'Idée' : 'Ne marche pas'} · {report.reporter?.name ?? 'Compte supprimé'}</small>
          <span className="rp-row-text">{report.text}</span>
          {report.status !== 'new' && <span className="rp-row-tags"><Badge tone={calmTone(feedbackState(report).tone)}>{feedbackState(report).label}</Badge></span>}
        </span>
        {report.status === 'new' && <i className="ex-unread-dot rp-row-dot" aria-hidden="true" />}
      </button>
    </li>
  );
}

/** Onglet « Retours » : file des retours des testeurs et détail. */
export function AdminFeedback({ token, onChanged }: { token: string; onChanged: () => void }) {
  const [params, setParams] = useSearchParams();
  const compact = useCompact();
  const attention = useAttention();
  const signal = attention.count('tests') ?? 0;
  const [tab, setTab] = useState<QueueTab>('new');
  const [kind, setKind] = useState<'' | 'bug' | 'idea'>('');
  const [reports, setReports] = useState<Report[] | null>(null);
  const [counts, setCounts] = useState<{ new: number; inProgress: number } | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const selected = params.get('retour');
  const liveQueue = useLiveTick(['reports'], { minGapMs: 2000 });

  useEffect(() => {
    let active = true;
    const statuses: ReportStatus[] = tab === 'done' ? ['resolved', 'rejected'] : [tab];
    Promise.all(statuses.map((status) => fetchFeedbackQueue(token, status))).then((lists) => {
      if (!active) return;
      setError('');
      setCounts(lists[0].counts);
      const merged = lists.flatMap((list) => list.reports);
      setReports(tab === 'new' ? merged : merged.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, tab, reload, signal, liveQueue]);

  const open = useCallback((id: string | null, replace = false) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id) next.set('retour', id); else next.delete('retour');
      return next;
    }, { replace });
  }, [setParams]);

  const shown = (reports ?? []).filter((report) => !kind || (kind === 'idea' ? report.category === 'idea' : report.category !== 'idea'));

  useEffect(() => {
    if (compact || selected || !shown.length) return;
    open(shown[0].id, true);
  }, [compact, selected, shown, open]);

  const update = useCallback((next: Report) => {
    setReports((list) => list && list.map((item) => item.id === next.id ? { ...next } : item));
    setReload((value) => value + 1);
    onChanged();
  }, [onChanged]);

  const empty = tab === 'new' ? { icon: <CircleCheck size={22} />, title: 'Aucun nouveau retour', text: 'Les « ne marche pas » et les idées des testeurs arriveront ici.' }
    : tab === 'in_progress' ? { icon: <Inbox size={22} />, title: 'Aucun retour pris en compte', text: 'Prenez en compte un nouveau retour pour le suivre ici.' }
    : { icon: <Archive size={22} />, title: 'Aucun retour traité', text: 'Les retours corrigés, clos ou refusés sont rangés ici.' };

  const list = (
    <section className="kit-card is-flush rp-list" aria-labelledby="ts-queue-title">
      <header className="rp-list-head">
        <div>
          <h2 id="ts-queue-title">Retours des testeurs</h2>
          <p>{counts ? counts.new || counts.inProgress ? `${plural(counts.new, 'nouveau', 'nouveaux')} · ${counts.inProgress} pris en compte` : 'Tout est traité' : 'Chargement…'}</p>
        </div>
        <FlaskConical size={20} aria-hidden="true" className="ts-queue-icon" />
      </header>
      <div className="rp-list-tools">
        <Segmented<QueueTab> label="État des retours" value={tab} onChange={(value) => { setTab(value); setReports(null); if (!compact) open(null, true); }} options={[
          { value: 'new', label: `Nouveaux${counts?.new ? ` (${counts.new})` : ''}` },
          { value: 'in_progress', label: `Pris en compte${counts?.inProgress ? ` (${counts.inProgress})` : ''}` },
          { value: 'done', label: 'Traités' },
        ]} />
        <div className="admin-chips" role="group" aria-label="Filtrer par genre">
          <Chip selected={kind === ''} onClick={() => setKind('')}>Tous</Chip>
          <Chip selected={kind === 'bug'} onClick={() => setKind(kind === 'bug' ? '' : 'bug')}>Ne marche pas</Chip>
          <Chip selected={kind === 'idea'} onClick={() => setKind(kind === 'idea' ? '' : 'idea')}>Idées</Chip>
        </div>
      </div>
      {error && !reports ? (
        <div className="rp-list-state" role="alert">
          <Callout tone="warning" title="Retours indisponibles"><p>{error}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout>
        </div>
      ) : !reports ? (
        <div className="rp-list-state"><SkeletonCard lines={4} label="Chargement des retours…" /></div>
      ) : shown.length === 0 ? (
        <div className="ex-list-empty">
          <span aria-hidden="true">{empty.icon}</span>
          <strong>{reports.length ? 'Aucun retour pour ce filtre' : empty.title}</strong>
          <p>{reports.length ? 'Choisissez un autre genre pour voir les autres.' : empty.text}</p>
        </div>
      ) : (
        <ul className="rp-rows lc-stagger" aria-label="Retours">
          {shown.map((report) => <FeedbackRow key={report.id} report={report} current={report.id === selected} onOpen={() => open(report.id)} />)}
        </ul>
      )}
    </section>
  );

  const detail = selected ? (
    <ReportDetail key={selected} token={token} id={selected} others={reports ?? []} onBack={compact ? () => open(null) : undefined} onChange={update} />
  ) : (
    <section className="kit-card ex-placeholder" aria-label="Aucun retour ouvert">
      <span aria-hidden="true"><FlaskConical size={28} /></span>
      <strong>Choisissez un retour</strong>
      <p>La fonctionnalité testée, le retour du testeur et l’historique s’affichent ici, avec les actions.</p>
    </section>
  );

  return <div className={`ts-retours${selected ? ' has-detail' : ''}`}><SplitView hasDetail={Boolean(selected)} list={list} detail={detail} /></div>;
}

function ReviewItem({ token, review, onHandled }: { token: string; review: ModuleReview; onHandled: (review: ModuleReview) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function handle() {
    setBusy(true);
    try {
      onHandled(await handleModuleReview(token, review.id));
      toast('Avis marqué pris en compte.');
      notifyAttentionChanged();
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className={`ts-review${review.handledAt ? ' is-handled' : ''}`}>
      <div className="ts-review-head">
        <Avatar name={review.reviewer?.name ?? 'Compte supprimé'} size={32} />
        <span className="ts-review-who"><strong>{review.reviewer?.name ?? 'Compte supprimé'}</strong>
          <small>{review.reviewer?.role ? roleNames[review.reviewer.role] ?? review.reviewer.role : 'Testeur'} · {formatRelative(review.updatedAt)}</small></span>
        <RatingStars value={review.rating} withLabel />
      </div>
      {review.opinion && <div className="ts-review-text"><h4>Avis sur la qualité</h4><p>{review.opinion}</p></div>}
      {review.improvements && <div className="ts-review-text"><h4>Axes d’amélioration</h4><p>{review.improvements}</p></div>}
      {!review.opinion && !review.improvements && <p className="ts-muted">Note seule, sans commentaire.</p>}
      <div className="ts-review-foot">
        {review.handledAt ? <Badge tone="green"><CheckCircle2 size={12} aria-hidden="true" />Pris en compte le {formatDate(review.handledAt)}</Badge> : (
          <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={() => void handle()}>
            <CheckCircle2 size={15} aria-hidden="true" /> Marquer pris en compte
          </button>
        )}
      </div>
    </li>
  );
}

function ModuleReviewsDrawer({ token, module, onClose, onChanged }: { token: string; module: ModuleStat; onClose: () => void; onChanged: () => void }) {
  const [reviews, setReviews] = useState<ModuleReview[] | null>(null);
  const [error, setError] = useState('');
  const live = useLiveTick(['tests'], { minGapMs: 2000 });
  useEffect(() => {
    let active = true;
    fetchModuleReviews(token, module.moduleId).then((list) => { if (active) setReviews(list.reviews); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, module.moduleId, live]);
  return (
    <Drawer wide title={module.moduleTitle} description={`${module.levelCode ? `${module.levelCode} · ` : ''}${plural(module.reviews, 'avis', 'avis')} · moyenne ${module.average.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} sur 5`} onClose={onClose}>
      {error ? <div role="alert"><Callout tone="warning">{error}</Callout></div> : !reviews ? <SkeletonCard lines={4} label="Chargement des avis…" />
        : reviews.length === 0 ? <p className="ts-muted">Aucun avis sur ce module.</p> : (
          <ul className="ts-reviews">
            {reviews.map((review) => <ReviewItem key={review.id} token={token} review={review}
              onHandled={(next) => { setReviews((current) => current && current.map((item) => item.id === next.id ? next : item)); onChanged(); }} />)}
          </ul>
        )}
    </Drawer>
  );
}

/** Onglet « Modules » de l'administration : avis des testeurs par module. */
export function AdminModules({ token, overview, onChanged }: { token: string; overview: TestOverview; onChanged: () => void }) {
  const [params, setParams] = useSearchParams();
  const [onlyUnhandled, setOnlyUnhandled] = useState(false);
  const opened = overview.modules.find((module) => module.moduleId === params.get('module')) ?? null;
  const modules = [...overview.modules].filter((module) => !onlyUnhandled || module.unhandled > 0)
    .sort((a, b) => b.unhandled - a.unhandled || (a.levelCode ?? '').localeCompare(b.levelCode ?? '') || a.moduleTitle.localeCompare(b.moduleTitle, 'fr'));
  const open = (id: string | null) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id) next.set('module', id); else next.delete('module');
    return next;
  }, { replace: !id });
  const unhandled = overview.modules.reduce((sum, module) => sum + module.unhandled, 0);

  if (!overview.modules.length) {
    return <EmptyState icon={<Star size={26} />} title="Aucun avis sur les modules" description="Les élèves testeurs notent les modules depuis la bibliothèque, une séance ou leur espace Tests." />;
  }
  return (
    <div className="ts-admin">
      <div className="ts-modules-tools">
        <p>{plural(overview.modules.length, 'module noté', 'modules notés')} · {plural(unhandled, 'avis à lire', 'avis à lire')}</p>
        <Chip selected={onlyUnhandled} onClick={() => setOnlyUnhandled(!onlyUnhandled)}>À lire seulement</Chip>
      </div>
      <ul className="ts-module-grid">
        {modules.map((module) => (
          <li key={module.moduleId}>
            <button type="button" className="kit-card is-interactive ts-module-stat" onClick={() => open(module.moduleId)}>
              <span className="ts-module-stat-top">
                {module.levelCode && <span className="ts-level-code is-small">{module.levelCode}</span>}
                <strong>{module.moduleTitle}</strong>
              </span>
              <span className="ts-module-stat-rating">
                <RatingStars value={module.average} />
                <span>{module.average.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} · {ratingLabels[Math.round(module.average)]}</span>
              </span>
              <span className="ts-module-stat-foot">
                <span><MessageSquareText size={14} aria-hidden="true" /> {plural(module.reviews, 'avis', 'avis')}</span>
                {module.unhandled > 0 ? <Badge tone="blue">{module.unhandled} à lire</Badge> : <Badge tone="neutral">Tout est lu</Badge>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {opened && <ModuleReviewsDrawer key={opened.moduleId} token={token} module={opened} onClose={() => open(null)} onChanged={onChanged} />}
    </div>
  );
}

/** Onglet « Testeurs » : comptes testeurs et leur avancement. */
export function AdminTesters({ overview, users, error }: { overview: TestOverview; users: AdminUser[] | null; error: string }) {
  const progress = useMemo(() => new Map(overview.testers.map((tester) => [tester.testerId, tester])), [overview]);
  const testers = (users ?? []).filter((user) => user.tester === true && user.status !== 'erased')
    .sort((a, b) => (progress.get(b.id)?.lastActivityAt ?? '').localeCompare(progress.get(a.id)?.lastActivityAt ?? '') || a.displayName.localeCompare(b.displayName, 'fr'));
  return (
    <div className="ts-admin">
      <Callout tone="tip" title="Ajouter un testeur">
        Ouvrez la fiche du compte dans « Utilisateurs », puis activez « Testeur » dans la section « Recette ». Une personne invitée par un testeur devient testeuse elle aussi, avec un compte de test.
      </Callout>
      {error ? <div role="alert"><Callout tone="warning">{error}</Callout></div> : !users ? <SkeletonCard lines={4} label="Chargement des testeurs…" />
        : testers.length === 0 ? <EmptyState icon={<FlaskConical size={26} />} title="Aucun testeur" description="Activez « Testeur » dans la fiche d’un compte pour lui ouvrir l’espace Tests." /> : (
          <ul className="ts-testers">
            {testers.map((user) => {
              const stat = progress.get(user.id);
              const verdicts = (stat?.ok ?? 0) + (stat?.ko ?? 0) + (stat?.retest ?? 0);
              return (
                <li key={user.id} className="kit-card ts-tester-card">
                  <div className="ts-tester-head">
                    <Avatar name={user.displayName} size={42} />
                    <span className="ts-tester-who">
                      <strong>{user.displayName}</strong>
                      <small>{roleNames[user.role]}{user.testerSince ? ` · testeur depuis le ${formatDate(user.testerSince)}` : ''}</small>
                      <TestingBadges testAccount={user.testAccount} />
                    </span>
                    <Link className="btn btn-ghost btn-sm" to={`/espace/utilisateurs?fiche=${encodeURIComponent(user.id)}`}
                      aria-label={`Voir la fiche de ${user.displayName}`}>Fiche <ArrowRight size={15} aria-hidden="true" /></Link>
                  </div>
                  <dl className="ts-tester-stats">
                    <div className="is-ok"><dt>Ça marche</dt><dd>{stat?.ok ?? 0}</dd></div>
                    <div className="is-ko"><dt>Ne marche pas</dt><dd>{stat?.ko ?? 0}</dd></div>
                    <div className="is-retest"><dt>À retester</dt><dd>{stat?.retest ?? 0}</dd></div>
                    <div><dt>Idées</dt><dd>{stat?.ideas ?? 0}</dd></div>
                    <div><dt>Avis modules</dt><dd>{stat?.reviews ?? 0}</dd></div>
                  </dl>
                  <p className="ts-tester-foot">
                    {verdicts ? <><CircleDashed size={14} aria-hidden="true" /> {plural(verdicts, 'fonctionnalité testée', 'fonctionnalités testées')}</> : 'Pas encore de verdict'}
                    {stat?.lastActivityAt && <> · dernière activité {formatRelative(stat.lastActivityAt)}</>}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
