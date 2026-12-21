/**
 * « Avis et notes » de l'administration (EVO-091, `/espace/avis`) : trois onglets (`?onglet=`).
 * - « Tableau de bord » (`tableau`) : indicateurs (admin-dashboard.tsx).
 * - « Contenus à revoir » (`contenus`) : contenus en alerte (moyenne inférieure à 3 sur 5 avec au moins 5 notes, comptes de
 *   test exclus, toutes périodes), leurs motifs et le détail des notes.
 * - « Boîte de réception » (`boite`, lien de la cloche) : avis à traiter et traités ; répondre (avis à l'auteur), marquer
 *   « traité » avec ce que l'équipe a fait (« Vous avez dit, nous avons fait »), remettre à traiter. `?avis=<id>` ouvre un avis.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FlaskConical, Inbox, LayoutDashboard, MessageSquareReply, RotateCcw, Send, Star, TriangleAlert } from 'lucide-react';
import { Badge, EmptyState, PageHeading } from '../../components/ui';
import { Callout, Drawer, Segmented, SkeletonCard, TabPanel, Tabs, useToast } from '../../design/kit';
import { useLiveSignal } from '../../integration/live';
import {
  areaTitle, feedbackKindLabels, feedbackLimits, feedbackStatusLabels, feedbackTextProblem, fetchContentRatings, fetchFeedbackInbox, fetchFeedbackKpis,
  formatAverage, handleFeedback, reasonLabels, reopenFeedback, replyToFeedback, targetKindLabels,
  type FeedbackInbox, type FeedbackItem, type FeedbackKind, type FeedbackStatus, type LowRatedContent, type RatingList, type RatingTargetKind,
} from '../../integration/feedback';
import { reportRoleLabels, type ReportRole } from '../../integration/reports';
import { attentionChangedEvent } from '../../integration/exchanges';
import { errorText, newClientId } from '../exchanges/common';
import { FeedbackDashboard } from './admin-dashboard';
import { Stars } from './ratings';
import './feedback.css';

type Tab = 'tableau' | 'contenus' | 'boite';
const tabIds: Tab[] = ['tableau', 'contenus', 'boite'];
const dateTime = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const kinds: FeedbackKind[] = ['app', 'feature', 'rating', 'nps'];
const roles: ReportRole[] = ['learner', 'teacher', 'follower', 'staff', 'admin'];

function subjectOf(item: FeedbackItem) {
  if (item.rating) return `${targetKindLabels[item.rating.targetKind].one} · ${item.rating.targetTitle}`;
  if (item.kind === 'feature' || item.area) return `${feedbackKindLabels.feature} · ${areaTitle(item.area)}`;
  if (item.kind === 'nps') return `${feedbackKindLabels.nps} · ${item.npsScore ?? '—'} sur 10`;
  return feedbackKindLabels[item.kind];
}
const authorOf = (item: FeedbackItem) => item.author ? `${item.author.name}${item.author.role ? ` · ${reportRoleLabels[item.author.role]}` : ''}` : 'Auteur inconnu';
const excerpt = (text: string, max = 110) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Notes d'un contenu : synthèse (comptes de test exclus) et notes une à une. */
function ContentRatingsDrawer({ token, target, onClose }: {
  token: string; target: { kind: RatingTargetKind; ref: string; title: string }; onClose: () => void;
}) {
  const [list, setList] = useState<RatingList | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    fetchContentRatings(token, target).then((value) => { if (active) setList(value); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, target]);
  const summary = list?.summary;
  const top = summary ? Math.max(1, ...summary.distribution) : 1;
  return (
    <Drawer title={target.title} description={`${targetKindLabels[target.kind].one} · notes des utilisateurs`} onClose={onClose} wide
      footer={<button type="button" className="btn btn-primary" onClick={onClose}>Fermer</button>}>
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      {!list && !error && <SkeletonCard lines={4} label="Chargement des notes…" />}
      {summary && list && (
        <div className="fb-ratings-detail">
          <div className="fb-ratings-summary">
            <p className="fb-nps-hero"><strong>{formatAverage(summary.average)}</strong><span>sur 5 · {summary.count} note{summary.count > 1 ? 's' : ''} (comptes de test exclus)</span></p>
            <ul className="fb-meters fb-distribution" aria-label="Répartition des notes">
              {[5, 4, 3, 2, 1].map((value) => {
                const count = summary.distribution[value - 1] ?? 0;
                return (
                  <li key={value}>
                    <span className="fb-meter-name">{value} ★</span>
                    <span className="fb-meter" aria-hidden="true"><span className="fb-meter-fill" style={{ width: `${count ? Math.max(2, (count / top) * 100) : 0}%` }} /></span>
                    <span className="fb-meter-value"><b>{count}</b></span>
                  </li>
                );
              })}
            </ul>
            {summary.reasons.length > 0 && (
              <p className="fb-reason-line">Motifs : {summary.reasons.map((item) => `${reasonLabels[item.reason]} (${item.count})`).join(' · ')}</p>
            )}
          </div>
          <ul className="fb-rater-list">
            {list.items.map((item) => (
              <li key={item.id}>
                <div className="fb-rater-head">
                  <strong>{item.rater.name}</strong>
                  {item.rater.role && <span>{reportRoleLabels[item.rater.role]}</span>}
                  {item.testAccount && <Badge tone="violet"><FlaskConical size={12} aria-hidden="true" /> Compte de test</Badge>}
                  <Stars value={item.rating} />
                </div>
                {item.reasons.length > 0 && <p className="fb-rating-reasons">{item.reasons.map((reason) => reasonLabels[reason]).join(' · ')}</p>}
                {item.comment && <p className="fb-rating-comment">« {item.comment} »</p>}
                <small>{shortDate.format(new Date(item.updatedAt))} · {item.source === 'prompt' ? 'après une invitation à noter' : 'note spontanée'}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Drawer>
  );
}

function LowRatedTab({ token }: { token: string }) {
  const [contents, setContents] = useState<LowRatedContent[] | null>(null);
  const [rule, setRule] = useState({ below: 3, minCount: 5 });
  const [error, setError] = useState('');
  const [open, setOpen] = useState<LowRatedContent | null>(null);
  const [reload, setReload] = useState(0);
  useLiveSignal(['feedback'], () => setReload((value) => value + 1), { minGapMs: 30_000 });
  useEffect(() => {
    let active = true;
    fetchFeedbackKpis(token).then((value) => { if (active) { setContents(value.lowRated); setRule(value.alertRule); } },
      (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, reload]);
  const target = useMemo(() => (open ? { kind: open.targetKind, ref: open.targetRef, title: open.targetTitle } : null), [open]);
  if (error) return <div role="alert"><Callout tone="warning" title="Liste indisponible">{error}</Callout></div>;
  if (!contents) return <SkeletonCard lines={4} label="Chargement des contenus à revoir…" />;
  return (
    <div className="fb-low">
      <p className="fb-intro">Contenus dont la note moyenne est inférieure à {rule.below.toLocaleString('fr-FR')} sur 5 avec au moins {rule.minCount} notes,
        toutes périodes confondues (comptes de test exclus). Les plus mal notés d’abord.</p>
      {contents.length === 0 ? (
        <EmptyState icon={<CheckCircle2 size={26} />} title="Aucun contenu en alerte" description="Les contenus notés restent au-dessus du seuil." />
      ) : (
        <ul className="fb-low-list">
          {contents.map((item) => (
            <li key={`${item.targetKind}/${item.targetRef}`} className="fb-low-item">
              <span className="fb-low-icon" aria-hidden="true"><TriangleAlert size={18} /></span>
              <div className="fb-low-main">
                <span className="fb-rating-kind">{targetKindLabels[item.targetKind].one}{item.levelCode ? ` · ${item.levelCode}` : ''}</span>
                <strong>{item.targetTitle}</strong>
                {item.topReasons.length > 0 && <span className="fb-rating-reasons">{item.topReasons.map((reason) => reasonLabels[reason]).join(' · ')}</span>}
              </div>
              <span className="fb-low-score"><Stars value={item.average} /><small>{formatAverage(item.average)} · {item.count} notes</small></span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(item)} aria-label={`Voir les notes : ${item.targetTitle}`}>Voir les notes</button>
            </li>
          ))}
        </ul>
      )}
      {target && <ContentRatingsDrawer token={token} target={target} onClose={() => setOpen(null)} />}
    </div>
  );
}

function FeedbackDetail({ token, item, onChanged, onBack }: {
  token: string; item: FeedbackItem; onChanged: (item: FeedbackItem) => void; onBack: () => void;
}) {
  const toast = useToast();
  const [reply, setReply] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ratings, setRatings] = useState(false);
  const clientId = useRef(newClientId());
  useEffect(() => { setReply(''); setDone(null); setError(''); clientId.current = newClientId(); }, [item.id]);
  const status = feedbackStatusLabels[item.status];
  const first = item.author?.name.split(' ')[0] ?? 'l’auteur';
  const ratingTarget = useMemo(() => (item.rating ? { kind: item.rating.targetKind, ref: item.rating.targetRef, title: item.rating.targetTitle } : null), [item.rating]);

  async function run(action: () => Promise<FeedbackItem>, message: string) {
    setBusy(true);
    setError('');
    try {
      const updated = await action();
      onChanged(updated);
      toast(message);
      window.dispatchEvent(new Event(attentionChangedEvent));
      return true;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function sendReply() {
    const problem = feedbackTextProblem(reply, { max: feedbackLimits.reply });
    if (problem) { setError(problem === 'Écrivez votre avis en quelques mots.' ? 'Écrivez votre réponse.' : problem); return; }
    if (await run(() => replyToFeedback(token, item.id, { text: reply.trim(), clientId: clientId.current }), `Réponse envoyée à ${first}.`)) {
      setReply('');
      clientId.current = newClientId();
    }
  }
  async function markHandled() {
    const problem = feedbackTextProblem(done ?? '', { required: false, max: feedbackLimits.reply });
    if (problem) { setError(problem); return; }
    const text = done?.trim();
    if (await run(() => handleFeedback(token, item.id, text ? { text } : {}), 'Avis marqué comme traité.')) setDone(null);
  }

  return (
    <article className="fb-detail" aria-labelledby="fb-detail-title">
      <button type="button" className="btn btn-ghost btn-sm fb-detail-back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> Boîte de réception</button>
      <header className="fb-detail-head">
        <div>
          <h2 id="fb-detail-title">Avis n° {item.number}</h2>
          <p>{authorOf(item)} · {dateTime.format(new Date(item.createdAt))}</p>
        </div>
        <span className="fb-detail-badges">
          {item.testAccount && <Badge tone="violet"><FlaskConical size={12} aria-hidden="true" /> Compte de test</Badge>}
          <Badge tone={item.status === 'new' ? 'amber' : 'green'}>{status.staff}</Badge>
        </span>
      </header>
      <p className="fb-detail-subject">{subjectOf(item)}</p>
      {item.rating && (
        <div className="fb-detail-rating">
          <Stars value={item.rating.rating} withLabel />
          {item.rating.reasons.length > 0 && <span className="fb-rating-reasons">{item.rating.reasons.map((reason) => reasonLabels[reason]).join(' · ')}</span>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRatings(true)}><Star size={15} aria-hidden="true" /> Toutes les notes de ce contenu</button>
        </div>
      )}
      <blockquote className="fb-detail-text">{item.text}</blockquote>
      {item.screen && <p className="fb-detail-screen">Écran : <code className="fb-path">{item.screen}</code></p>}

      {item.replies.length > 0 && (
        <ol className="fb-replies" aria-label="Réponses de l’équipe">
          {item.replies.map((entry) => (
            <li key={entry.id} className={`fb-reply is-${entry.kind}`}>
              <strong>{entry.kind === 'handled' ? <><CheckCircle2 size={15} aria-hidden="true" /> Traité par {entry.author}</> : entry.author}</strong>
              {entry.text && <p>{entry.text}</p>}
              <small>{dateTime.format(new Date(entry.createdAt))}</small>
            </li>
          ))}
        </ol>
      )}

      {item.author?.id && (
        <form className="fb-reply-form" onSubmit={(event) => { event.preventDefault(); void sendReply(); }}>
          <label htmlFor="fb-reply-text">Répondre à {first}</label>
          <textarea id="fb-reply-text" rows={3} maxLength={feedbackLimits.reply} value={reply} onChange={(event) => { setReply(event.target.value); setError(''); }}
            placeholder="Merci pour votre avis…" />
          <small className="ex-field-hint">Signée « L’équipe LinguaKlar » ; {first} est prévenu dans la cloche.</small>
          <div className="fb-detail-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !reply.trim()}><Send size={15} aria-hidden="true" /> Envoyer la réponse</button>
          </div>
        </form>
      )}

      {item.status === 'new' ? (
        done === null ? (
          <div className="fb-detail-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setDone('')} disabled={busy}><CheckCircle2 size={15} aria-hidden="true" /> Marquer comme traité</button>
          </div>
        ) : (
          <form className="fb-reply-form" onSubmit={(event) => { event.preventDefault(); void markHandled(); }}>
            <label htmlFor="fb-done-text">Ce que l’équipe a fait <span className="fb-optional">(facultatif, montré à l’auteur)</span></label>
            <textarea id="fb-done-text" rows={2} maxLength={feedbackLimits.reply} value={done} onChange={(event) => { setDone(event.target.value); setError(''); }}
              placeholder="Par exemple : la dictée se réécoute désormais plus lentement." />
            <div className="fb-detail-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDone(null)} disabled={busy}>Annuler</button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}><CheckCircle2 size={15} aria-hidden="true" /> Confirmer : traité</button>
            </div>
          </form>
        )
      ) : (
        <div className="fb-detail-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void run(() => reopenFeedback(token, item.id), 'Avis remis à traiter.')} disabled={busy}>
            <RotateCcw size={15} aria-hidden="true" /> Remettre à traiter
          </button>
        </div>
      )}
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      {ratings && ratingTarget && <ContentRatingsDrawer token={token} target={ratingTarget} onClose={() => setRatings(false)} />}
    </article>
  );
}

function InboxTab({ token }: { token: string }) {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<FeedbackStatus | 'all'>('new');
  const [kind, setKind] = useState<FeedbackKind | ''>('');
  const [role, setRole] = useState<ReportRole | ''>('');
  const [inbox, setInbox] = useState<FeedbackInbox | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const selectedId = params.get('avis');
  useLiveSignal(['feedback'], () => setReload((value) => value + 1), { minGapMs: 5_000 });

  useEffect(() => {
    let active = true;
    setError('');
    fetchFeedbackInbox(token, { ...(status !== 'all' ? { status } : {}), ...(kind ? { kind } : {}), ...(role ? { role } : {}) })
      .then((value) => { if (active) setInbox(value); }, (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [token, status, kind, role, reload]);

  const select = (id: string | null) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id) next.set('avis', id); else next.delete('avis');
    return next;
  });
  const selected = inbox?.items.find((item) => item.id === selectedId) ?? null;
  function changed(updated: FeedbackItem) {
    setInbox((current) => current && ({
      counts: {
        new: current.counts.new + (updated.status === 'new' ? 1 : 0) - (current.items.find((item) => item.id === updated.id)?.status === 'new' ? 1 : 0),
        handled: current.counts.handled + (updated.status === 'handled' ? 1 : 0) - (current.items.find((item) => item.id === updated.id)?.status === 'handled' ? 1 : 0),
      },
      items: current.items.map((item) => (item.id === updated.id ? updated : item)),
    }));
  }

  return (
    <div className={`fb-inbox${selected ? ' has-detail' : ''}`}>
      <form className="fb-filters" aria-label="Filtrer les avis" onSubmit={(event) => event.preventDefault()}>
        <Segmented<FeedbackStatus | 'all'> label="État" value={status} onChange={setStatus} options={[
          { value: 'new', label: `À traiter${inbox ? ` (${inbox.counts.new})` : ''}` },
          { value: 'handled', label: `Traités${inbox ? ` (${inbox.counts.handled})` : ''}` },
          { value: 'all', label: 'Tous' },
        ]} />
        <label className="fb-filter">Genre
          <select value={kind} onChange={(event) => setKind(event.target.value as FeedbackKind | '')}>
            <option value="">Tous les genres</option>
            {kinds.map((value) => <option key={value} value={value}>{feedbackKindLabels[value]}</option>)}
          </select>
        </label>
        <label className="fb-filter">Rôle
          <select value={role} onChange={(event) => setRole(event.target.value as ReportRole | '')}>
            <option value="">Tous les rôles</option>
            {roles.map((value) => <option key={value} value={value}>{reportRoleLabels[value]}</option>)}
          </select>
        </label>
      </form>
      {error && <div role="alert"><Callout tone="warning" title="Boîte de réception indisponible">{error}</Callout></div>}
      {!inbox && !error && <SkeletonCard lines={5} label="Chargement des avis…" />}
      {inbox && (
        <div className="fb-inbox-layout">
          <div className="fb-inbox-list">
            {inbox.items.length === 0 ? (
              <EmptyState icon={<Inbox size={26} />} title={status === 'new' ? 'Aucun avis à traiter' : 'Aucun avis'} description="Les nouveaux avis arrivent ici." />
            ) : (
              <ul aria-label="Avis">
                {inbox.items.map((item) => (
                  <li key={item.id}>
                    <button type="button" className="fb-inbox-item" aria-current={item.id === selectedId ? 'true' : undefined} onClick={() => select(item.id)}>
                      <span className="fb-inbox-line">
                        <strong>{item.author?.name ?? 'Auteur inconnu'}</strong>
                        <small>{shortDate.format(new Date(item.createdAt))}</small>
                      </span>
                      <span className="fb-inbox-subject">{subjectOf(item)}</span>
                      <span className="fb-inbox-excerpt">{excerpt(item.text)}</span>
                      <span className="fb-inbox-tags">
                        <Badge tone={item.status === 'new' ? 'amber' : 'green'}>{feedbackStatusLabels[item.status].staff}</Badge>
                        {item.replies.some((entry) => entry.kind === 'reply') && <span className="fb-inbox-replied"><MessageSquareReply size={13} aria-hidden="true" /> Répondu</span>}
                        {item.testAccount && <Badge tone="violet">Compte de test</Badge>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="fb-inbox-detail">
            {selected
              ? <FeedbackDetail token={token} item={selected} onChanged={changed} onBack={() => select(null)} />
              : <div className="fb-inbox-placeholder"><MessageSquareReply size={26} aria-hidden="true" /><p>Choisissez un avis pour le lire et y répondre.</p></div>}
          </div>
        </div>
      )}
    </div>
  );
}

export function FeedbackAdminPage({ token }: { token: string }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('onglet') as Tab | null;
  const tab: Tab = requested && tabIds.includes(requested) ? requested : 'tableau';
  const [counts, setCounts] = useState<{ low: number; new: number } | null>(null);
  const [reload, setReload] = useState(0);
  useLiveSignal(['feedback'], () => setReload((value) => value + 1), { minGapMs: 10_000 });
  useEffect(() => {
    let active = true;
    Promise.all([fetchFeedbackKpis(token), fetchFeedbackInbox(token, { status: 'new' })]).then(([kpis, inbox]) => {
      if (active) setCounts({ low: kpis.lowRated.length, new: inbox.counts.new });
    }, () => undefined);
    return () => { active = false; };
  }, [token, reload]);
  const change = (id: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    next.set('onglet', id);
    next.delete('avis');
    return next;
  });
  return (
    <div className="fb-page fb-admin">
      <PageHeading title="Avis et notes"
        description="Ce que les utilisateurs pensent de LinguaKlar : notes des contenus, note de recommandation et avis, pour décider quoi améliorer." />
      <Tabs label="Avis et notes" idPrefix="fb" value={tab} onChange={change} tabs={[
        { id: 'tableau', label: 'Tableau de bord', icon: <LayoutDashboard size={16} aria-hidden="true" /> },
        { id: 'contenus', label: 'Contenus à revoir', icon: <TriangleAlert size={16} aria-hidden="true" />, ...(counts ? { count: counts.low } : {}) },
        { id: 'boite', label: 'Boîte de réception', icon: <Inbox size={16} aria-hidden="true" />, ...(counts ? { count: counts.new } : {}) },
      ]} />
      <TabPanel id={tab} idPrefix="fb">
        {tab === 'tableau' ? <FeedbackDashboard token={token} /> : tab === 'contenus' ? <LowRatedTab token={token} /> : <InboxTab token={token} />}
      </TabPanel>
    </div>
  );
}
