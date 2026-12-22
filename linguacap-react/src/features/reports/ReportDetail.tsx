/**
 * Détail d'un signalement pour l'équipe (EVO-048) : élément signalé (« Voir dans l'activité » en mode surlignage, fil du
 * message), auteur et rôle, contexte technique, historique ; actions « Prendre en charge », « Répondre » (visible du
 * signaleur, signée « L'équipe LinguaKarl »), « Note interne », « Résoudre », « Rejeter », « Rouvrir » et, pour un message,
 * « Masquer le message » (administration). À 390 px : plein écran avec retour, actions dans une barre fixée en bas.
 * `ReportHistory` sert aussi à « Mes signalements » (réponses visibles seulement).
 * Retour d'un testeur (cible `feature`, EVO-058) : mêmes actions, libellés de la recette (« Prendre en compte »,
 * « Corrigé, à retester »), fonctionnalité du catalogue à la place de l'élément signalé.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, CheckCircle2, CircleSlash, Eye, EyeOff, Flag, Hand, MessageSquareReply, MessagesSquare, MoreHorizontal, NotebookPen, RotateCcw, Send,
  XCircle,
} from 'lucide-react';
import { Dialog } from '../../components/ui';
import { Avatar, Callout, Chip, Drawer, Facts, Skeleton, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import {
  chosenResolutions, hiddenMessageText, isClosedReport, reportCategoryLabels, reportLimits, reportNumber, reportResolutionLabels,
  reportRoleLabels, reportTextProblem, type Report, type ReportEvent, type ReportResolution, type ReportResolveRequest,
} from '../../integration/reports';
import { notifyAttentionChanged } from '../exchanges/attention';
import { errorText, fullMoment, newClientId, shortMoment, TeamMark } from '../exchanges/common';
import { ActivityPreviewDrawer } from '../exchanges/QuestionsPage';
import { CategoryTile, ReportQuote, StatusBadge, targetMeta, targetTitle } from './report-parts';
import './reports.css';
import { useLiveTick } from '../../integration/live';

type Action = 'take' | 'reply' | 'note' | 'resolve' | 'reject' | 'reopen' | 'hide-message';

/** Libellé d'une étape de l'historique. */
function eventTitle(event: ReportEvent, index: number, events: ReportEvent[], side: 'reporter' | 'staff', feature = false) {
  if (event.kind === 'reply') return side === 'reporter' ? 'Réponse de l’équipe' : `Réponse de ${event.mine ? 'vous' : event.authorName}`;
  if (event.kind === 'note') return `Note interne de ${event.mine ? 'vous' : event.authorName}`;
  if (event.status === 'in_progress') {
    const reopened = events.slice(0, index).some((item) => item.kind === 'status' && (item.status === 'resolved' || item.status === 'rejected'));
    const taken = feature ? 'Pris en compte' : 'Pris en charge';
    return reopened ? 'Rouvert' : side === 'reporter' ? `${taken} par l’équipe` : `${taken} par ${event.mine ? 'vous' : event.authorName}`;
  }
  if (event.status === 'resolved') {
    if (feature && event.resolution === 'fixed') return 'Corrigé, à retester';
    const how = event.resolution ? ` · ${resolutionLabel(event.resolution, feature)}` : '';
    return side === 'reporter' ? `${feature ? 'Clos' : 'Traité'}${how}` : `Résolu${how}`;
  }
  return side === 'reporter' ? feature ? 'Refusé par l’équipe' : 'Clos par l’équipe' : 'Rejeté';
}

/** Libellé d'une résolution : « Corrigé, à retester » pour un retour de testeur corrigé. */
const resolutionLabel = (resolution: ReportResolution, feature: boolean) =>
  feature && resolution === 'fixed' ? 'Corrigé, à retester' : reportResolutionLabels[resolution];

const eventIcon = (event: ReportEvent) => event.kind === 'reply' ? MessageSquareReply : event.kind === 'note' ? NotebookPen
  : event.status === 'resolved' ? CheckCircle2 : event.status === 'rejected' ? XCircle : event.status === 'in_progress' ? Hand : Flag;

/** Historique : création, puis les étapes (réponses en bulle, notes internes en jaune, changements d'état). */
export function ReportHistory({ report, side }: { report: Report; side: 'reporter' | 'staff' }) {
  const feature = report.target.kind === 'feature';
  const created = side === 'reporter' ? feature ? 'Retour envoyé' : 'Signalement envoyé'
    : `${feature ? 'Envoyé' : 'Signalé'} par ${report.reporter?.name ?? 'un compte supprimé'}`;
  return (
    <ol className="rp-history">
      <li className="is-created">
        <span className="rp-history-dot" aria-hidden="true"><Flag size={14} /></span>
        <div>
          <p className="rp-history-head"><strong>{created}</strong>
            <time dateTime={report.createdAt} title={fullMoment(report.createdAt)}>{shortMoment(report.createdAt)}</time></p>
        </div>
      </li>
      {report.events.map((event, index) => {
        const Icon = eventIcon(event);
        return (
          <li key={event.id} className={`is-${event.kind}${event.status ? ` is-${event.status}` : ''}`}>
            <span className="rp-history-dot" aria-hidden="true"><Icon size={14} /></span>
            <div>
              <p className="rp-history-head"><strong>{eventTitle(event, index, report.events, side, feature)}</strong>
                <time dateTime={event.createdAt} title={fullMoment(event.createdAt)}>{shortMoment(event.createdAt)}</time></p>
              {event.text && (
                <div className="rp-history-text">
                  {side === 'reporter' && event.kind !== 'note' && <span className="rp-signature"><TeamMark size={20} /> L’équipe LinguaKarl</span>}
                  <p>{event.text}</p>
                  {side === 'staff' && event.kind !== 'note' && event.visibleToReporter && <small>{feature ? 'Visible du testeur' : 'Visible du signaleur'}</small>}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Formulaire d'une action (réponse, note, résolution, rejet) dans un panneau. */
function ActionDrawer({ report, action, token, others, onClose, onDone }: {
  report: Report; action: 'reply' | 'note' | 'resolve' | 'reject'; token: string; others: Report[]; onClose: () => void;
  onDone: (report: Report, message: string) => void;
}) {
  const [text, setText] = useState('');
  const [resolution, setResolution] = useState<ReportResolution>('fixed');
  const [duplicateOf, setDuplicateOf] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const clientId = useRef(newClientId());
  const optional = action === 'resolve' || action === 'reject';
  const feature = report.target.kind === 'feature';
  const titles = feature
    ? { reply: 'Répondre au testeur', note: 'Note interne', resolve: 'Clore le retour', reject: 'Refuser le retour' }
    : { reply: 'Répondre au signaleur', note: 'Note interne', resolve: 'Résoudre le signalement', reject: 'Rejeter le signalement' };
  const who = feature ? 'testeur' : 'signaleur';

  async function submit() {
    const value = text.trim();
    if (!optional || value) {
      const problem = reportTextProblem(value, reportLimits.reply);
      if (problem) { setError(action === 'note' && !value ? 'Écrivez la note.' : !value ? 'Écrivez votre réponse.' : problem); return; }
    }
    if (action === 'resolve' && resolution === 'duplicate' && !duplicateOf) { setError('Choisissez le signalement d’origine.'); return; }
    setBusy(true);
    setError('');
    const body = action === 'reply' ? { text: value, clientId: clientId.current }
      : action === 'note' ? { text: value }
      : action === 'resolve' ? { resolution, ...(value ? { text: value } : {}), ...(resolution === 'duplicate' ? { duplicateOf } : {}) } satisfies ReportResolveRequest
      : value ? { text: value } : {};
    try {
      // Chemins écrits en entier : la vérification du contrat (tests/contract.spec.ts) lit chaque appel.
      const path = action === 'reply' ? `/reports/${report.id}/reply` : action === 'note' ? `/reports/${report.id}/note`
        : action === 'resolve' ? `/reports/${report.id}/resolve` : `/reports/${report.id}/reject`;
      const updated = await requestApi<Report>(path, token, { method: 'POST', body });
      onDone(updated, action === 'reply' ? `Réponse envoyée au ${who}.` : action === 'note' ? 'Note ajoutée.'
        : feature ? action === 'resolve' ? resolution === 'fixed' ? 'Corrigé : le testeur est invité à retester.' : 'Retour clos : le testeur est prévenu.'
          : 'Retour refusé : le testeur est prévenu.'
        : action === 'resolve' ? 'Signalement résolu : le signaleur est prévenu.' : 'Signalement rejeté : le signaleur est prévenu.');
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  const label = action === 'note' ? 'Note pour l’équipe' : optional ? `Message au ${who} (facultatif)` : 'Votre réponse';
  return (
    <Drawer title={titles[action]} description={`${reportNumber(report)} · ${targetTitle(report)}`} onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="button" className={`btn ${action === 'reject' ? 'btn-danger' : 'btn-primary'}`} onClick={() => void submit()}
          disabled={busy || (!optional && !text.trim())}>
          {action === 'reply' ? <Send size={16} aria-hidden="true" /> : action === 'resolve' ? <CheckCircle2 size={16} aria-hidden="true" />
            : action === 'reject' ? <XCircle size={16} aria-hidden="true" /> : <NotebookPen size={16} aria-hidden="true" />}
          {busy ? 'Envoi…' : action === 'reply' ? 'Envoyer' : action === 'note' ? 'Ajouter la note' : action === 'resolve' ? feature ? 'Clore' : 'Résoudre'
            : feature ? 'Refuser' : 'Rejeter'}
        </button>
      </>}>
      <div className="rp-form">
        {action === 'resolve' && (
          <fieldset className="rp-categories">
            <legend>Issue</legend>
            <div className="rp-chips">
              {chosenResolutions.map((value) => <Chip key={value} selected={resolution === value} onClick={() => { setResolution(value); setError(''); }}>{resolutionLabel(value, feature)}</Chip>)}
            </div>
          </fieldset>
        )}
        {action === 'resolve' && resolution === 'duplicate' && (
          <div className="field">
            <label htmlFor="rp-duplicate">Signalement d’origine</label>
            <select id="rp-duplicate" value={duplicateOf} onChange={(event) => { setDuplicateOf(event.target.value); setError(''); }}>
              <option value="">Choisir…</option>
              {others.filter((item) => item.id !== report.id).map((item) => (
                <option key={item.id} value={item.id}>{reportNumber(item)} · {targetTitle(item)}</option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="rp-action-text">{label}</label>
          <textarea id="rp-action-text" rows={action === 'reply' ? 6 : 4} maxLength={reportLimits.reply} value={text} autoFocus={action !== 'resolve'}
            placeholder={action === 'reply' ? feature ? 'Merci pour ce retour. Nous…' : 'Merci pour votre signalement. Nous…' : action === 'note' ? 'Diagnostic, fichier en cause, personne à prévenir…'
              : 'Ce qui a été fait, ou pourquoi aucun changement n’est prévu.'}
            onChange={(event) => { setText(event.target.value); setError(''); }} />
          <small className="ex-field-hint">{text.length} / {reportLimits.reply.toLocaleString('fr-FR')}</small>
        </div>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <p className="rp-form-note">
          {action === 'note' ? <><EyeOff size={15} aria-hidden="true" /> Visible de l’équipe seulement.</>
            : <><TeamMark size={18} /> Le {who} lit ce message signé « L’équipe LinguaKarl »{action === 'reply' ? ' et reçoit un avis' : ' avec l’avis de clôture'}.</>}
        </p>
      </div>
    </Drawer>
  );
}

/** Actions du personnel : deux en vue, les autres sous « Plus ». */
function ActionBar({ report, busy, onAction }: { report: Report; busy: boolean; onAction: (action: Action) => void }) {
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setMenu(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [menu]);
  const closed = isClosedReport(report.status);
  const hide = report.canHide;
  const feature = report.target.kind === 'feature';
  const entries: { action: Action; label: string; icon: typeof Hand }[] = [
    ...(report.status === 'new' ? [{ action: 'take' as const, label: feature ? 'Prendre en compte' : 'Prendre en charge', icon: Hand }] : []),
    ...(closed ? [{ action: 'reopen' as const, label: 'Rouvrir', icon: RotateCcw }] : [{ action: 'reply' as const, label: 'Répondre', icon: MessageSquareReply }]),
    ...(!closed && report.status !== 'new' ? [{ action: 'resolve' as const, label: feature ? 'Clore' : 'Résoudre', icon: CheckCircle2 }] : []),
    { action: 'note', label: 'Note interne', icon: NotebookPen },
    ...(report.status === 'new' ? [{ action: 'resolve' as const, label: feature ? 'Clore' : 'Résoudre', icon: CheckCircle2 }] : []),
    ...(!closed ? [{ action: 'reject' as const, label: feature ? 'Refuser' : 'Rejeter', icon: CircleSlash }] : []),
    ...(hide ? [{ action: 'hide-message' as const, label: 'Masquer le message', icon: EyeOff }] : []),
  ];
  const [first, second, ...rest] = entries;
  return (
    <div className="rp-actions" role="group" aria-label={feature ? 'Actions sur le retour' : 'Actions sur le signalement'}>
      {[first, second].filter(Boolean).map((entry, index) => (
        // Sur mobile, la seconde action n'affiche que son icône : son nom reste lu (aria-label) et affiché au survol (title).
        <button key={entry.action} type="button" className={`btn ${index === 0 ? 'btn-primary rp-action-main' : 'btn-outline rp-action-second'}`} disabled={busy}
          onClick={() => onAction(entry.action)} aria-label={index === 0 ? undefined : entry.label} title={index === 0 ? undefined : entry.label}>
          <entry.icon size={16} aria-hidden="true" /> <span className="rp-action-text">{entry.label}</span>
        </button>
      ))}
      {rest.length > 0 && (
        <div className={`rp-more-actions${menu ? ' is-open' : ''}`} ref={box}>
          <button type="button" className="btn btn-ghost rp-more-button" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} disabled={busy}>
            <MoreHorizontal size={17} aria-hidden="true" /> <span>Plus</span>
          </button>
          {menu && (
            <div className="rp-menu is-up" role="menu" aria-label="Autres actions">
              {rest.map((entry) => (
                <button key={entry.action} type="button" role="menuitem" className={entry.action === 'hide-message' || entry.action === 'reject' ? 'is-danger' : undefined}
                  onClick={() => { setMenu(false); onAction(entry.action); }}>
                  <entry.icon size={15} aria-hidden="true" /> {entry.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Détail d'un signalement de la file. `others` : signalements chargés (choix d'un doublon). */
export function ReportDetail({ token, id, others, onBack, onChange }: {
  token: string; id: string; others: Report[]; onBack?: () => void; onChange?: (report: Report) => void;
}) {
  const toast = useToast();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState<'reply' | 'note' | 'resolve' | 'reject' | null>(null);
  const [confirmHide, setConfirmHide] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // EVO-080 : signalement traité par une autre personne, réponse de l'auteur : relu en direct (jamais pendant une action).
  const live = useLiveTick(['reports'], { enabled: !busy, minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    setError('');
    requestApi<Report>(`/reports/${encodeURIComponent(id)}`, token).then((value) => { if (active) setReport(value); },
      (failure: unknown) => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [id, token, reload, live]);

  function done(updated: Report, message: string) {
    setReport(updated);
    setForm(null);
    onChangeRef.current?.(updated);
    toast(message);
    notifyAttentionChanged();
  }

  async function direct(action: 'take' | 'reopen' | 'hide-message') {
    if (!report) return;
    setBusy(true);
    try {
      const path = action === 'take' ? `/reports/${report.id}/take` : action === 'reopen' ? `/reports/${report.id}/reopen`
        : `/reports/${report.id}/hide-message`;
      const updated = await requestApi<Report>(path, token, { method: 'POST', body: {} });
      const feature = report.target.kind === 'feature';
      done(updated, action === 'take' ? feature ? 'Retour pris en compte.' : 'Signalement pris en charge.' : action === 'reopen' ? feature ? 'Retour rouvert.' : 'Signalement rouvert.'
        : 'Message masqué : les signalements ouverts sur ce message sont résolus.');
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(false);
      setConfirmHide(false);
    }
  }

  function run(action: Action) {
    if (action === 'take' || action === 'reopen') void direct(action);
    else if (action === 'hide-message') setConfirmHide(true);
    else setForm(action);
  }

  if (error && !report) {
    return (
      <section className="kit-card rp-detail" aria-label="Signalement">
        <div className="rp-detail-body" role="alert">
          {onBack && <button type="button" className="btn btn-ghost btn-sm rp-back-inline" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> Retour</button>}
          <Callout tone="warning" title="Signalement indisponible"><p>{error}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout>
        </div>
      </section>
    );
  }
  if (!report) {
    return (
      <section className="kit-card rp-detail" aria-busy="true" aria-label="Chargement du signalement">
        <header className="rp-detail-head"><Skeleton width={44} height={44} radius={6} /><div className="rp-detail-title"><Skeleton width="60%" height={18} /><Skeleton width="35%" height={12} /></div></header>
        <div className="rp-detail-body"><Skeleton height={80} radius={8} /><Skeleton height={64} radius={8} /><Skeleton height={120} radius={8} /></div>
      </section>
    );
  }

  const { target } = report;
  const technical = report.technical ?? {};
  const exam = target.context === 'exam';
  const feature = target.kind === 'feature';
  // Un retour de testeur n'a souvent aucun contexte technique (verdict envoyé depuis l'espace « Tests ») : section omise.
  const hasTechnical = !feature || Object.values(technical).some((value) => value !== undefined && value !== null && value !== '');
  const canPreview = target.kind === 'activity' && !exam && target.trackVersionId && target.activityId;
  return (
    <section className="kit-card rp-detail lc-enter" aria-labelledby="rp-detail-title" key={report.id}>
      <header className="rp-detail-head">
        {onBack && <button type="button" className="icon-button rp-back" onClick={onBack} aria-label={feature ? 'Retour à la liste des retours' : 'Retour aux signalements'}><ArrowLeft size={20} aria-hidden="true" /></button>}
        <CategoryTile report={report} size={44} />
        <div className="rp-detail-title">
          <h2 id="rp-detail-title">{targetTitle(report)}</h2>
          <p>{reportCategoryLabels[report.category].label} · {reportNumber(report)}</p>
        </div>
        <StatusBadge report={report} side="staff" />
      </header>
      <div className="rp-detail-body">
        <section className="rp-block" aria-labelledby="rp-target-title">
          <h3 id="rp-target-title">{feature ? 'Fonctionnalité' : 'Élément signalé'}</h3>
          <ReportQuote report={report} />
          <div className="rp-target-foot">
            <span className="rp-meta">{targetMeta(report)}{exam && <> · <b>Épreuve scellée</b></>}</span>
            {canPreview && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setViewing(true)}><Eye size={15} aria-hidden="true" /> Voir dans l’activité</button>
            )}
            {(target.kind === 'message' || target.kind === 'question_message') && target.link && (
              <Link className="btn btn-outline btn-sm" to={target.link}><MessagesSquare size={15} aria-hidden="true" /> {target.kind === 'message' ? 'Ouvrir le fil' : 'Ouvrir la question'}</Link>
            )}
            {(target.kind === 'peer_message' || target.kind === 'wall_post' || target.kind === 'group_message') && target.link && (
              <Link className="btn btn-outline btn-sm" to={target.link}><MessagesSquare size={15} aria-hidden="true" /> {target.kind === 'wall_post' ? 'Ouvrir le fil de l’école' : 'Ouvrir la conversation'}</Link>
            )}
          </div>
          {target.messageHidden && (
            <p className="rp-hidden-note"><EyeOff size={15} aria-hidden="true" /> Message masqué : hors administration, le fil affiche « {hiddenMessageText} ». Son auteur n’est pas prévenu.</p>
          )}
        </section>

        <section className="rp-block" aria-labelledby="rp-report-title">
          <h3 id="rp-report-title">{feature ? 'Retour du testeur' : 'Signalement'}</h3>
          <div className="rp-reporter">
            <Avatar name={report.reporter?.name ?? '?'} size={36} id={report.reporter?.id ?? undefined} />
            <p><strong>{report.reporter?.name ?? 'Compte supprimé'}</strong>
              <small>{report.reporter?.role ? `${reportRoleLabels[report.reporter.role]} · ` : ''}<time dateTime={report.createdAt} title={fullMoment(report.createdAt)}>{shortMoment(report.createdAt)}</time></small></p>
          </div>
          <p className="rp-text">{report.text}</p>
          {report.assignee && <p className="rp-meta">{feature ? 'Pris en compte' : 'Pris en charge'} par {report.assignee.name}</p>}
          {report.duplicateOf && <p className="rp-meta">Doublon du signalement {report.duplicateOfNumber ? `n° ${report.duplicateOfNumber}` : 'd’origine'}</p>}
        </section>

        {hasTechnical && <section className="rp-block" aria-labelledby="rp-tech-title">
          <h3 id="rp-tech-title">Contexte technique</h3>
          <Facts items={[
            { label: 'Navigateur', value: `${technical.browser || '—'} · ${technical.os || '—'}` },
            { label: 'Écran', value: technical.viewport ? technical.viewport.replace('x', ' × ') : '—' },
            { label: 'Application', value: technical.app || '—' },
            { label: 'Connexion', value: technical.online === undefined ? '—' : technical.online ? 'En ligne' : 'Hors ligne' },
            ...(technical.lastError ? [{ label: 'Dernière erreur', value: <code className="rp-error">{technical.lastError}</code> }] : []),
          ]} />
        </section>}

        <section className="rp-block" aria-labelledby="rp-history-title">
          <h3 id="rp-history-title">Historique</h3>
          <ReportHistory report={report} side="staff" />
        </section>
      </div>
      {report.canHandle && <ActionBar report={report} busy={busy} onAction={run} />}

      {form && <ActionDrawer report={report} action={form} token={token} others={others} onClose={() => setForm(null)} onDone={done} />}
      {confirmHide && (
        <Dialog title="Masquer ce message ?" onClose={() => setConfirmHide(false)}>
          <div className="rp-confirm">
            <p>Le fil affichera « {hiddenMessageText} » aux élèves et aux professeurs ; l’administration le lit encore.
              Les signalements ouverts sur ce message seront résolus (« Message masqué ») et leurs auteurs prévenus. L’auteur du
              message n’est pas prévenu automatiquement : écrivez-lui si besoin.</p>
            <div className="rp-confirm-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmHide(false)}>Annuler</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void direct('hide-message')}><EyeOff size={16} aria-hidden="true" /> Masquer</button>
            </div>
          </div>
        </Dialog>
      )}
      {viewing && target.trackVersionId && target.activityId && (
        <ActivityPreviewDrawer token={token} trackVersionId={target.trackVersionId} activityId={target.activityId} title={target.activityTitle ?? 'Activité'}
          description={`${targetMeta(report)} · signalé par ${report.reporter?.name ?? 'un compte supprimé'}`}
          mark={target.anchor ? { id: report.id, anchor: target.anchor, title: `Signalé ici · ${reportCategoryLabels[report.category].label}`, text: report.text, tone: 'report' } : null}
          onClose={() => setViewing(false)} />
      )}
    </section>
  );
}
