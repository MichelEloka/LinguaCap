/**
 * Tableau de bord des avis et notes (EVO-091, administration) : leviers et indicateurs pour améliorer l'expérience.
 * Rangée de chiffres (note moyenne, note de recommandation, invitations suivies d'une note, avis à traiter), notes par
 * genre de contenu (barres de jauge, une seule teinte), note moyenne par semaine, motifs des notes basses (barres triées),
 * répartition de la note de recommandation (détracteurs, passifs, promoteurs, avec légende et chiffres) et tableaux par
 * rôle et par rubrique. Comptes de test exclus de tout calcul. Chaque graphique imprime ses chiffres (lecture sans couleur).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Gauge, HeartHandshake, Inbox, ListChecks, MessageSquareWarning, RefreshCw, Star, TrendingUp, UsersRound } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { Bars, Callout, Card, Segmented, SkeletonCard } from '../../design/kit';
import { useLiveSignal } from '../../integration/live';
import {
  areaProfileLabel, areaTitle, fetchFeedbackKpis, formatAverage, ratingTargetKinds, reasonLabels, targetKindLabels,
  type FeedbackKpis, type KpiFilters, type RatingTargetKind,
} from '../../integration/feedback';
import { reportRoleLabels, type ReportRole } from '../../integration/reports';
import { errorText } from '../exchanges/common';
import { useMediaQuery } from '../journey/motion';

type Period = '30' | '90' | '365';
const periods: { value: Period; label: string }[] = [{ value: '30', label: '30 jours' }, { value: '90', label: '90 jours' }, { value: '365', label: '12 mois' }];
const roles: ReportRole[] = ['learner', 'teacher', 'follower', 'staff', 'admin'];

const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const localDate = (iso: string) => new Date(`${iso}T12:00:00`);
const longDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const weekDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const compactDay = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit' });
const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' });
const percent = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)} %`);
const signed = (value: number | null) => (value === null ? '—' : value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '0');
const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('fr-FR')} ${count > 1 ? many : one}`;

function rangeOf(period: Period): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - (Number(period) - 1));
  return { from: isoDay(from), to: isoDay(to) };
}

/** Moyenne de toutes les notes de la période (pondérée par le nombre de notes de chaque genre). */
function overallAverage(kpis: FeedbackKpis): { average: number | null; count: number } {
  const count = kpis.ratingsByKind.reduce((sum, item) => sum + item.count, 0);
  if (!count) return { average: null, count };
  const total = kpis.ratingsByKind.reduce((sum, item) => sum + (item.average ?? 0) * item.count, 0);
  return { average: Math.round((total / count) * 10) / 10, count };
}

function StatTile({ icon, label, value, detail, children }: { icon: ReactNode; label: string; value: string; detail: string; children?: ReactNode }) {
  return (
    <li className="fb-stat">
      <span className="fb-stat-icon" aria-hidden="true">{icon}</span>
      <span className="fb-stat-label">{label}</span>
      <strong className="fb-stat-value">{value}</strong>
      <span className="fb-stat-detail">{detail}</span>
      {children}
    </li>
  );
}

/** Jauge horizontale d'une ligne (une seule teinte), sa valeur imprimée à côté. */
function Meter({ value, max, label, hint }: { value: number | null; max: number; label: string; hint?: string }) {
  const width = value === null ? 0 : Math.max(2, Math.min(100, (value / max) * 100));
  return (
    <span className="fb-meter" title={hint} aria-hidden="true">
      <span className="fb-meter-fill" style={{ width: `${width}%` }} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function NpsSplit({ nps }: { nps: FeedbackKpis['nps'] }) {
  const parts = [
    { key: 'detractors', label: 'Détracteurs (0 à 6)', count: nps.detractors },
    { key: 'passives', label: 'Passifs (7 et 8)', count: nps.passives },
    { key: 'promoters', label: 'Promoteurs (9 et 10)', count: nps.promoters },
  ];
  const total = nps.responses || 1;
  return (
    <div className="fb-nps-split">
      <div className="fb-segbar" role="img" aria-label={parts.map((part) => `${part.label} : ${part.count}`).join(', ')}>
        {parts.filter((part) => part.count > 0).map((part) => (
          <span key={part.key} className={`fb-seg is-${part.key}`} style={{ flexGrow: part.count }} title={`${part.label} : ${part.count}`}>
            {part.count / total >= .12 && <b aria-hidden="true">{Math.round((part.count / total) * 100)} %</b>}
          </span>
        ))}
      </div>
      <ul className="fb-legend">
        {parts.map((part) => (
          <li key={part.key}><i className={`is-${part.key}`} aria-hidden="true" />{part.label}<b>{part.count}</b></li>
        ))}
      </ul>
    </div>
  );
}

export function FeedbackDashboard({ token }: { token: string }) {
  const [period, setPeriod] = useState<Period>('90');
  const [role, setRole] = useState<ReportRole | ''>('');
  const [kind, setKind] = useState<RatingTargetKind | ''>('');
  const [kpis, setKpis] = useState<FeedbackKpis | null>(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useLiveSignal(['feedback'], () => setRefresh((value) => value + 1), { minGapMs: 30_000 });
  const narrow = useMediaQuery('(max-width: 760px)');

  useEffect(() => {
    let active = true;
    setError('');
    const filters: KpiFilters = { ...rangeOf(period), ...(role ? { role } : {}), ...(kind ? { targetKind: kind } : {}) };
    fetchFeedbackKpis(token, filters).then((value) => { if (active) setKpis(value); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, period, role, kind, refresh]);

  const filters = (
    <form className="fb-filters" aria-label="Filtrer les indicateurs" onSubmit={(event) => event.preventDefault()}>
      <Segmented<Period> label="Période" value={period} onChange={setPeriod} options={periods} />
      <label className="fb-filter">Rôle
        <select value={role} onChange={(event) => setRole(event.target.value as ReportRole | '')}>
          <option value="">Tous les rôles</option>
          {roles.map((value) => <option key={value} value={value}>{reportRoleLabels[value]}</option>)}
        </select>
      </label>
      <label className="fb-filter">Contenu
        <select value={kind} onChange={(event) => setKind(event.target.value as RatingTargetKind | '')}>
          <option value="">Tous les contenus</option>
          {ratingTargetKinds.map((value) => <option key={value} value={value}>{targetKindLabels[value].many}</option>)}
        </select>
      </label>
    </form>
  );

  if (error && !kpis) {
    return <>{filters}<div role="alert"><Callout tone="warning" title="Indicateurs indisponibles">{error}</Callout></div></>;
  }
  if (!kpis) return <>{filters}<div className="fb-dash-skeleton"><SkeletonCard lines={3} label="Calcul des indicateurs…" /><SkeletonCard lines={5} /></div></>;

  const overall = overallAverage(kpis);
  // Dernières semaines de la période : 12 sur grand écran (dates courtes au-delà de 8), 6 sur téléphone.
  const trend = kpis.ratingTrend.slice(narrow ? -6 : -12);
  const weekLabel = trend.length > 8 ? compactDay : weekDay;
  const kinds = kind ? kpis.ratingsByKind.filter((item) => item.targetKind === kind) : kpis.ratingsByKind;

  return (
    <div className="fb-dash">
      {filters}
      <div className="fb-dash-meta">
        <p>Du <strong>{longDate.format(localDate(kpis.from))}</strong> au <strong>{longDate.format(localDate(kpis.to))}</strong>
          {kpis.testAccountsExcluded > 0 && <><span aria-hidden="true"> · </span>
            {plural(kpis.testAccountsExcluded, 'compte exclu des indicateurs', 'comptes exclus des indicateurs')} (tests ou sans accord d’analyse)</>}</p>
        <button type="button" className="icon-button" onClick={() => setRefresh((value) => value + 1)} aria-label="Actualiser les indicateurs" title="Actualiser">
          <RefreshCw size={17} aria-hidden="true" />
        </button>
      </div>

      <ul className="fb-stats" aria-label="Chiffres clés">
        <StatTile icon={<Star size={18} />} label="Note moyenne" value={overall.average === null ? '—' : `${formatAverage(overall.average)} / 5`}
          detail={overall.count ? plural(overall.count, 'note') : 'Aucune note sur la période'} />
        <StatTile icon={<HeartHandshake size={18} />} label="Note de recommandation" value={signed(kpis.nps.score)}
          detail={kpis.nps.responses ? `${plural(kpis.nps.responses, 'réponse')} · de −100 à +100` : 'Aucune réponse sur la période'} />
        <StatTile icon={<Gauge size={18} />} label="Invitations suivies d’une note" value={percent(kpis.promptFunnel.rate)}
          detail={kpis.promptFunnel.shown ? `${kpis.promptFunnel.answered} sur ${plural(kpis.promptFunnel.shown, 'invitation')}` : 'Aucune invitation montrée'}>
          <Meter value={kpis.promptFunnel.rate} max={1} label={percent(kpis.promptFunnel.rate)} />
        </StatTile>
        <StatTile icon={<Inbox size={18} />} label="Avis à traiter" value={kpis.inbox.new.toLocaleString('fr-FR')}
          detail={kpis.inbox.medianHoursToFirstReply === null ? `${plural(kpis.inbox.handled, 'avis traité', 'avis traités')}`
            : `Première réponse en ${kpis.inbox.medianHoursToFirstReply} h (médiane)`} />
      </ul>

      <div className="fb-dash-grid">
        <Card title="Notes par genre de contenu" icon={<ListChecks size={18} />} className="fb-card">
          {kinds.every((item) => item.count === 0)
            ? <EmptyState icon={<Star size={26} />} title="Aucune note sur la période" description="Élargissez la période ou retirez un filtre." />
            : (
              <ul className="fb-meters">
                {kinds.map((item) => (
                  <li key={item.targetKind}>
                    <span className="fb-meter-name">{targetKindLabels[item.targetKind].many}</span>
                    <Meter value={item.average} max={5} label={`${formatAverage(item.average)} sur 5`}
                      hint={item.distribution.map((count, index) => `${index + 1} ★ : ${count}`).join(' · ')} />
                    <span className="fb-meter-value"><b>{formatAverage(item.average)}</b><small>{plural(item.count, 'note')}</small></span>
                  </li>
                ))}
              </ul>
            )}
        </Card>

        <Card title="Note moyenne par semaine" icon={<TrendingUp size={18} />} className="fb-card">
          {trend.every((item) => item.count === 0)
            ? <EmptyState icon={<TrendingUp size={26} />} title="Aucune note sur ces semaines" />
            : <Bars label="Note moyenne par semaine, sur 5" height={170} max={5} data={trend.map((item) => ({
              label: weekLabel.format(localDate(item.weekStart)), value: item.average ?? 0, muted: item.count === 0,
              display: item.count ? formatAverage(item.average) : '—',
            }))} />}
          {kpis.ratingTrend.length > trend.length && <p className="fb-card-note">Les {trend.length} dernières semaines de la période (semaines commençant le lundi).</p>}
        </Card>

        <Card title="Motifs des notes de 3 ou moins" icon={<MessageSquareWarning size={18} />} className="fb-card">
          {kpis.reasons.length === 0
            ? <EmptyState icon={<MessageSquareWarning size={26} />} title="Aucun motif cité sur la période" />
            : (
              <>
                <ul className="fb-meters">
                  {kpis.reasons.map((item) => (
                    <li key={item.reason}>
                      <span className="fb-meter-name">{reasonLabels[item.reason]}</span>
                      <Meter value={item.share} max={1} label={percent(item.share)} />
                      <span className="fb-meter-value"><b>{percent(item.share)}</b><small>{item.count}</small></span>
                    </li>
                  ))}
                </ul>
                <p className="fb-card-note">Part des notes de 3 ou moins qui citent chaque motif (une note peut en citer plusieurs).</p>
              </>
            )}
        </Card>

        <Card title="Note de recommandation" icon={<HeartHandshake size={18} />} className="fb-card">
          {kpis.nps.responses === 0
            ? <EmptyState icon={<HeartHandshake size={26} />} title="Aucune réponse sur la période" />
            : (
              <>
                <p className="fb-nps-hero"><strong>{signed(kpis.nps.score)}</strong><span>Part des promoteurs moins part des détracteurs, sur {plural(kpis.nps.responses, 'réponse')}.</span></p>
                <NpsSplit nps={kpis.nps} />
              </>
            )}
          <details className="fb-details">
            <summary>Évolution sur 12 mois</summary>
            <table className="fb-table">
              <thead><tr><th scope="col">Mois</th><th scope="col">Note</th><th scope="col">Réponses</th></tr></thead>
              <tbody>
                {kpis.nps.trend.map((item) => (
                  <tr key={item.month}><th scope="row">{monthName.format(localDate(`${item.month}-15`))}</th><td>{signed(item.score)}</td><td>{item.responses}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </Card>

        <Card title="Par rôle" icon={<UsersRound size={18} />} className="fb-card">
          {kpis.byRole.length === 0 ? <p className="fb-card-note">Aucun avis ni aucune note sur la période.</p> : (
            <table className="fb-table">
              <thead><tr><th scope="col">Rôle</th><th scope="col">Avis</th><th scope="col">Notes</th><th scope="col">Moyenne</th></tr></thead>
              <tbody>
                {kpis.byRole.map((item) => (
                  <tr key={item.role}><th scope="row">{reportRoleLabels[item.role] ?? item.role}</th><td>{item.feedback}</td><td>{item.ratings}</td><td>{formatAverage(item.average)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title="Par fonctionnalité" icon={<ListChecks size={18} />} className="fb-card">
          {kpis.byArea.length === 0 ? <p className="fb-card-note">Aucun avis sur une fonctionnalité sur la période.</p> : (
            <table className="fb-table">
              <thead><tr><th scope="col">Fonctionnalité</th><th scope="col">Avis</th><th scope="col">Notes</th><th scope="col">Moyenne</th></tr></thead>
              <tbody>
                {kpis.byArea.map((item) => (
                  <tr key={item.area}>
                    <th scope="row">{areaTitle(item.area)}<small>{areaProfileLabel(item.area)}</small></th>
                    <td>{item.feedback}</td><td>{item.ratings}</td><td>{formatAverage(item.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
