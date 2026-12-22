/**
 * Formulaire « Signaler un problème » (EVO-048) : panneau latéral (feuille en bas sur mobile) ouvert depuis une activité
 * (élément choisi ou activité entière), un message d'un fil, une réponse à une question, ou un écran (menu du compte).
 * Catégorie, élément cité, texte (1 à 1 000 caractères), mention des informations techniques jointes ; envoi idempotent
 * (`clientId`), puis « Merci, l'équipe va regarder ». Pendant un examen (`context: "exam"`), le signalement est permis : il
 * cite la partie de l'épreuve et n'est lu que par l'administration ; le chronomètre continue.
 */
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bug, CheckCircle2, ImageOff, Info, Lightbulb, MessageSquareWarning, MoreHorizontal, Send, SpellCheck } from 'lucide-react';
import { Callout, Chip, Drawer } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { anchorKindLabels, type QuestionAnchor } from '../../integration/exchanges';
import {
  reportCategories, reportCategoryLabels, reportLimits, reportNumber, reportTextProblem, screenPattern, technicalContext,
  type CreateReportRequest, type Report, type ReportCategory, type ReportContext, type ReportTargetRequest,
} from '../../integration/reports';
import { errorText, newClientId } from '../exchanges/common';
import './reports.css';

/**
 * Élément signalé : activité (élément choisi ou activité entière), message d'un fil, réponse à une question, écran.
 * Activité sans version de parcours (`trackVersionId` absent) : séquence du Ciné-club (`context: "cine"`) ou partie d'un
 * examen (`context: "exam"`, `activityId` au format `[a-z0-9]+(-[a-z0-9]+)*`, extrait coupé à 300 caractères).
 */
export type ReportDialogTarget =
  | { kind: 'activity'; activity: { trackVersionId?: string | null; activityId: string; title: string }; anchor?: QuestionAnchor | null;
    context: ReportContext; sessionId?: string | null }
  | { kind: 'message'; messageId: string; excerpt: string; authorName: string }
  | { kind: 'question_message'; questionMessageId: string; excerpt: string; authorName: string }
  /** Message entre élèves, publication du fil d'une école (EVO-100). */
  | { kind: 'peer_message'; peerMessageId: string; excerpt: string; authorName: string }
  | { kind: 'wall_post'; wallPostId: string; excerpt: string; authorName: string }
  /** Message d'un groupe de discussion (EVO-129). */
  | { kind: 'group_message'; groupMessageId: string; excerpt: string; authorName: string }
  /** `screen` : chemin de l'écran (`location.pathname`) ; ramené à un modèle de route sans identifiant avant l'envoi. */
  | { kind: 'screen'; screen: string };

export const categoryIcons: Record<ReportCategory, typeof Bug> = {
  bug: Bug, content: SpellCheck, media: ImageOff, inappropriate: MessageSquareWarning, other: MoreHorizontal, idea: Lightbulb,
};

const placeholders: Record<ReportCategory, string> = {
  bug: 'Ce qui s’est passé, ce que vous attendiez, et comment le reproduire.',
  content: 'Par exemple : la réponse attendue « ist » devrait être « sind ».',
  media: 'Par exemple : le son s’arrête au bout de dix secondes.',
  inappropriate: 'Ce qui vous a gêné, en quelques mots.',
  other: 'Ce que l’équipe doit savoir.',
  idea: 'Ce qui rendrait cette fonctionnalité plus utile ou plus simple.',
};

function defaultCategory(target: ReportDialogTarget): ReportCategory {
  if (target.kind === 'screen') return 'bug';
  if (target.kind !== 'activity') return 'inappropriate';
  return target.anchor?.kind === 'media' ? 'media' : 'content';
}

function requestTarget(target: ReportDialogTarget): { target: ReportTargetRequest; screen?: string } {
  switch (target.kind) {
    case 'activity': {
      const given = target.anchor ?? { kind: 'activity', ref: null, index: null, excerpt: '' };
      const anchor = { ...given, excerpt: [...given.excerpt].slice(0, reportLimits.excerpt).join('') };
      const { trackVersionId, activityId } = target.activity;
      return { target: { kind: 'activity', ...(trackVersionId ? { trackVersionId } : {}), activityId, anchor,
        context: target.context, sessionId: target.context === 'session' ? target.sessionId ?? null : null } };
    }
    case 'message': return { target: { kind: 'message', messageId: target.messageId } };
    case 'question_message': return { target: { kind: 'question_message', questionMessageId: target.questionMessageId } };
    case 'peer_message': return { target: { kind: 'peer_message', peerMessageId: target.peerMessageId } };
    case 'group_message': return { target: { kind: 'group_message', groupMessageId: target.groupMessageId } };
    case 'wall_post': return { target: { kind: 'wall_post', wallPostId: target.wallPostId } };
    default: return { target: { kind: 'screen', context: 'screen' }, screen: screenPattern(target.screen) };
  }
}

/** Élément cité en tête du formulaire. */
function Quoted({ target }: { target: ReportDialogTarget }) {
  if (target.kind === 'activity') {
    const anchor = target.anchor;
    return (
      <figure className="ex-quote rp-quote">
        <figcaption>{anchor && anchor.kind !== 'activity' ? anchorKindLabels[anchor.kind] : 'Toute l’activité'}</figcaption>
        {anchor && anchor.kind !== 'activity' && anchor.excerpt ? <blockquote>{anchor.excerpt}</blockquote> : <p>{target.activity.title}</p>}
      </figure>
    );
  }
  if (target.kind === 'screen') {
    return (
      <figure className="ex-quote rp-quote">
        <figcaption>Écran actuel</figcaption>
        <p><code className="rp-path">{screenPattern(target.screen)}</code></p>
      </figure>
    );
  }
  return (
    <figure className="ex-quote rp-quote">
      <figcaption>{target.kind === 'message' || target.kind === 'peer_message' || target.kind === 'group_message' ? 'Message de' : target.kind === 'wall_post' ? 'Publication de' : 'Réponse de'} {target.authorName}</figcaption>
      <blockquote>{target.excerpt.length > reportLimits.excerpt ? `${target.excerpt.slice(0, reportLimits.excerpt)}…` : target.excerpt}</blockquote>
    </figure>
  );
}

export function ReportDialog({ token, target, onClose, onSent }: {
  token: string; target: ReportDialogTarget; onClose: () => void; onSent?: (report: Report) => void;
}) {
  const [category, setCategory] = useState<ReportCategory>(() => defaultCategory(target));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Report | null>(null);
  const clientId = useRef(newClientId());
  const technical = useMemo(() => technicalContext(), []);
  const exam = target.kind === 'activity' && target.context === 'exam';

  async function submit() {
    const problem = reportTextProblem(text);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError('');
    const body: CreateReportRequest = { category, ...requestTarget(target), technical: technicalContext(), text: text.trim(), clientId: clientId.current };
    try {
      const report = await requestApi<Report>('/reports', token, { method: 'POST', body });
      setSent(report);
      onSent?.(report);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Drawer title="Signalement envoyé" description={`Signalement ${reportNumber(sent)}`} onClose={onClose}
        footer={<>
          <Link className="btn btn-ghost" to="/espace/signalements" onClick={onClose}>Mes signalements</Link>
          <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>Fermer</button>
        </>}>
        <div className="rp-thanks" role="status">
          <span className="rp-thanks-icon" aria-hidden="true"><CheckCircle2 size={30} /></span>
          <strong>Merci, l’équipe va regarder.</strong>
          <p>Vous serez prévenu dans la cloche dès qu’elle vous répond ou clôt le signalement. Retrouvez-le à tout moment dans
            « Mes signalements ».</p>
        </div>
      </Drawer>
    );
  }

  const Icon = categoryIcons[category];
  return (
    <Drawer title="Signaler un problème"
      description={target.kind === 'activity' ? target.activity.title : target.kind === 'screen' ? 'Sur cet écran' : 'Pour l’équipe LinguaKlar'}
      onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy || !text.trim()}>
          <Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : 'Envoyer'}</button>
      </>}>
      <div className="rp-form">
        <Quoted target={target} />
        <fieldset className="rp-categories">
          <legend>Quel est le problème ?</legend>
          <div className="rp-chips">
            {reportCategories.map((value) => {
              const ChipIcon = categoryIcons[value];
              return (
                <Chip key={value} selected={category === value} onClick={() => { setCategory(value); setError(''); }}>
                  <ChipIcon size={15} aria-hidden="true" /> {reportCategoryLabels[value].label}
                </Chip>
              );
            })}
          </div>
          <p className="rp-category-hint" key={category}><Icon size={15} aria-hidden="true" /> {reportCategoryLabels[category].hint}</p>
        </fieldset>
        <div className="field">
          <label htmlFor="rp-text">Décrivez le problème</label>
          <textarea id="rp-text" rows={5} maxLength={reportLimits.text} value={text} autoFocus placeholder={placeholders[category]}
            aria-describedby="rp-text-count" onChange={(event) => { setText(event.target.value); setError(''); }} />
          <small id="rp-text-count" className="ex-field-hint">{text.length} / {reportLimits.text.toLocaleString('fr-FR')}</small>
        </div>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <details className="rp-tech">
          <summary><Info size={15} aria-hidden="true" /> <span>Informations jointes : navigateur, taille d’écran, version de l’application</span></summary>
          <dl>
            <div><dt>Navigateur</dt><dd>{technical.browser ?? '—'} · {technical.os ?? '—'}</dd></div>
            <div><dt>Taille d’écran</dt><dd>{technical.viewport?.replace('x', ' × ') ?? '—'}</dd></div>
            <div><dt>Application</dt><dd>{technical.app}</dd></div>
            {technical.lastError && <div><dt>Dernière erreur</dt><dd>{technical.lastError}</dd></div>}
          </dl>
          <p>Ni votre adresse IP ni le contenu de la page ne sont transmis.</p>
        </details>
        {exam ? (
          <Callout tone="warning">
            <span className="rp-private">Le chronomètre de l’épreuve continue pendant que vous écrivez. Seule
              l’administration lit ce signalement ; en cas d’incident, votre professeur peut rouvrir l’épreuve.</span>
          </Callout>
        ) : target.kind !== 'screen' && (
          <Callout tone="info">
            <span className="rp-private">Seule l’équipe qui traite les signalements le lit{target.kind === 'activity' ? '' : ' ; l’auteur du message n’est pas prévenu'}.</span>
          </Callout>
        )}
      </div>
    </Drawer>
  );
}
