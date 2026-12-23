/**
 * Fil d'un élève sur un canal (EVO-012) : bulles (son côté à droite, l'interlocuteur à gauche avec son avatar),
 * séparateurs de jour, « Lu » sous le dernier message lu par l'autre partie, messages plus anciens à la demande, et
 * compositeur (texte qui grandit jusqu'à six lignes, compteur à partir de 1 800 caractères, Ctrl + Entrée, envoi
 * optimiste puis confirmé, « Réessayer » en cas d'échec). Le fil est relu toutes les 20 s quand l'onglet est visible et
 * marqué lu à l'ouverture. Signalement (EVO-048) : menu « ⋯ » des bulles de l'interlocuteur (« Signaler ce message ») ;
 * un message masqué par la modération se lit « Message masqué par la modération » (l'administration voit son texte).
 * Canal `follower` (EVO-022) : fil d'un élève et de l'un de ses suiveurs, désigné par `followerId` ; côtés `learner` (l'élève,
 * son côté à droite), `follower` (le suiveur, son côté à droite) et `staff` (l'administration, en lecture seule : le suiveur
 * à droite) ; fil fermé (lien retiré, suiveur effacé) : bandeau « Ce fil est fermé » et lecture seule.
 * EVO-129 : « … est en train d'écrire » (signal temps réel), émojis au curseur, réactions par émoji (menu « ⋯ » ou appui
 * long sur la bulle), réponse à un message précis (citation cliquable, qui ramène au message même ancien), suppression de
 * son propre message (« Message supprimé »).
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { AlertCircle, ArrowLeft, CheckCheck, Clock3, CloudOff, Loader2, Lock, MessageCircle, RotateCcw, Send } from 'lucide-react';
import { Callout, Chip, Skeleton, useToast } from '../../design/kit';
import { requestApi, tokenOwner } from '../../integration/api';
import { useLiveSignal } from '../../integration/live';
import { isOfflineQueued, useQueuedWrites } from '../../integration/offline';
import { realtimeStatus } from '../../integration/realtime';
import {
  channelLabels, messageLimits, messageProblem, ownerAuthored, ownTeamThread, roleNamesOf, threadKey, threadQuery, type MessageAttachment, type MessageChannel, type MessageReaction,
  type ReactionList, type ReadMessagesResult, type ReplyPreview, type SendMessageRequest, type Thread, type ThreadMessage, type ThreadPage,
  type ExchangeRole, type TypingRequest,
} from '../../integration/exchanges';
import type { Moderated } from '../../integration/reports';
import { dayHeading, dayKey, formatClock } from '../pilot/learner-calendar';
import { ModeratedText } from '../reports/ReportActions';
import { notifyAttentionChanged } from './attention';
import { errorText, firstNameOf, fullMoment, newClientId, PersonAvatar, TeamMark } from './common';
import {
  DeletedText, EmojiButton, excerptOf, jumpToMessage, MessageActions, ReactionBar, ReplyBanner, ReplyQuote, TypingIndicator,
  useLongPress, useTypingPeople, useTypingSender,
} from './MessageParts';
import { insertAt } from './emoji';
import { AttachButton, AttachmentList, ComposerFileList, useComposerFiles } from './Attachments';
import { OnlineBadge } from '../presence/OnlineBadge';
import { threadTitlePending, TitlePendingMention, useMyTeacherTitle } from '../certificates/teacher-title';
import './exchanges.css';

/** Point de vue : l'élève, le personnel (professeur, correcteur, administration) ou le suiveur (canal `follower`). */
export type ThreadSide = 'learner' | 'staff' | 'follower';
type Side = ThreadSide;
interface PendingMessage {
  clientId: string; text: string; sentAt: string; failed: boolean; alertId?: string; replyTo?: ReplyPreview | null;
  attachments?: MessageAttachment[];
}

const POLL = 20_000;

/** Avatar de l'interlocuteur d'un fil (photo, initiales, ou la marque pour l'équipe). */
export function ThreadAvatar({ thread, side, size = 40 }: { thread: Pick<Thread, 'channel' | 'counterpart' | 'title' | 'learnerName' | 'learnerPhotoUrl'>; side: Side; size?: number }) {
  if (side === 'staff' || side === 'follower') return <PersonAvatar name={thread.learnerName} photoUrl={thread.learnerPhotoUrl} size={size} />;
  // Suiveur effacé : initiales de « Ancien suiveur » (jamais la marque de l'équipe).
  if (thread.channel === 'follower') return <PersonAvatar name={thread.counterpart?.name ?? thread.title} photoUrl={thread.counterpart?.photoUrl} size={size} />;
  if (thread.channel === 'team' || !thread.counterpart) return <TeamMark size={size} />;
  return <PersonAvatar name={thread.counterpart.name} photoUrl={thread.counterpart.photoUrl} size={size} />;
}

/** Personne de l'autre côté du fil, pour la mention « En ligne » (EVO-081) ; aucune pour le canal de l'équipe. */
export function threadPersonId(thread: Pick<Thread, 'channel' | 'counterpart' | 'learnerId'>, side: Side): string | null {
  if (side === 'staff' || side === 'follower') return thread.learnerId;
  if (thread.channel === 'team') return null;
  return thread.counterpart?.id ?? null;
}

const accountTeamRoles: Partial<Record<ExchangeRole, string>> = {
  teacher: 'Professeur · échange avec l’équipe LinguaKlar', staff: 'Équipe · échange avec l’équipe LinguaKlar',
  follower: 'Suiveur · échange avec l’équipe LinguaKlar',
};

/**
 * Sous-titre d'un fil : rôle de l'interlocuteur pour l'élève (« Suiveur · parent » avec `relation`), canal pour le
 * personnel (le suiveur nommé dans un fil suiveur), « Élève que vous suivez » pour le suiveur.
 */
export function threadRole(thread: Pick<Thread, 'channel' | 'counterpart'>, side: Side, relation?: string | null) {
  if (side === 'follower') return relation ? `Vous suivez ses progrès · ${relation}` : 'Élève que vous suivez';
  if (side === 'staff') {
    if (thread.channel === 'follower' && thread.counterpart) return `Échange avec son suiveur, ${thread.counterpart.name}`;
    // EVO-144 : titulaire qui n'est pas élève, nommé par son rôle (« Professeur · échange avec l'équipe LinguaKlar »).
    if (thread.channel === 'team' && thread.counterpart) return accountTeamRoles[thread.counterpart.role] ?? channelLabels.team.staffTitle;
    return channelLabels[thread.channel].staffTitle;
  }
  // Suiveur supprimé : « Ancien suiveur », sans identité (counterpart.id null).
  if (thread.channel === 'follower') return thread.counterpart && !thread.counterpart.id ? 'Compte supprimé' : relation ? `Suiveur · ${relation}` : 'Votre suiveur';
  if (thread.channel === 'team') return 'Compte, parcours, application';
  return thread.channel === 'teacher' ? 'Votre professeur référent' : 'Votre correcteur';
}

/** Message auquel on répond (bandeau du compositeur). */
export interface ComposerReply { authorName: string; preview: string }

/**
 * Compositeur d'un message (fil, groupe, fiche élève, encouragement). EVO-129 : bouton « Émojis » (insertion au curseur),
 * bandeau « Réponse à … » (`replying`, Échap ou la croix l'annule), `onTyping` à chaque frappe (« en train d'écrire »),
 * `attachToken` : pièces jointes (bouton « Joindre un fichier », envoi possible sans texte avec un fichier prêt) ;
 * `onSend` reçoit alors les fichiers prêts.
 */
export function MessageComposer({ onSend, placeholder, suggestions, autoFocus = false, note, disabled = false, label, replying = null,
  onCancelReply, onTyping, attachToken = null, focusKey }: {
  onSend: (text: string, attachments: MessageAttachment[]) => Promise<boolean>; placeholder: string; suggestions?: { label: string; text: string }[];
  autoFocus?: boolean; note?: ReactNode; disabled?: boolean; label: string; replying?: ComposerReply | null; onCancelReply?: () => void;
  onTyping?: () => void; attachToken?: string | null; focusKey?: unknown;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const files = useComposerFiles(attachToken);
  const length = text.trim().length;
  const canSendEmpty = files.ready.length > 0;

  // Réponse choisie (ou autre demande de l'écran) : le champ reprend le focus.
  useEffect(() => {
    if (focusKey === undefined || focusKey === null) return;
    field.current?.focus({ preventScroll: true });
  }, [focusKey]);

  function insertEmoji(emoji: string) {
    const element = field.current;
    const next = insertAt(text, emoji, element?.selectionStart ?? null, element?.selectionEnd ?? null);
    if (next.text.length > messageLimits.max) return;
    setText(next.text);
    requestAnimationFrame(() => {
      element?.focus({ preventScroll: true });
      element?.setSelectionRange(next.caret, next.caret);
    });
  }

  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    // Hauteur au contenu, jusqu'à six lignes ; au-delà, défilement dans le champ.
    element.style.height = 'auto';
    const styles = getComputedStyle(element);
    const line = parseFloat(styles.lineHeight) || 22;
    const borders = parseFloat(styles.borderTopWidth) + parseFloat(styles.borderBottomWidth);
    const max = line * 6 + parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom) + borders;
    const wanted = element.scrollHeight + borders;
    element.style.height = `${Math.min(wanted, max)}px`;
    element.style.overflowY = wanted > max ? 'auto' : 'hidden';
  }, [text]);

  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (disabled) return;
    if (files.uploading) { setError('Attendez la fin de l’envoi des fichiers.'); return; }
    const problem = canSendEmpty && !text.trim() ? null : messageProblem(text);
    if (problem) { setError(problem); field.current?.focus(); return; }
    setError('');
    const value = text.trim();
    const attached = files.ready;
    setText('');
    files.clear();
    const sent = await onSend(value, attached);
    if (!sent) setText((current) => current || value);
    field.current?.focus();
  }

  function keyboard(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void submit(); }
    if (event.key === 'Escape' && replying && onCancelReply) { event.preventDefault(); onCancelReply(); }
  }

  return (
    <form className="ex-composer" onSubmit={submit} aria-label={label}>
      {replying && onCancelReply && <ReplyBanner authorName={replying.authorName} preview={replying.preview} onCancel={onCancelReply} />}
      {suggestions && suggestions.length > 0 && (
        <div className="ex-composer-suggestions" role="group" aria-label="Messages suggérés">
          {suggestions.map((suggestion) => (
            <Chip key={suggestion.label} selected={text === suggestion.text} onClick={() => { setText(suggestion.text); field.current?.focus(); }}>{suggestion.label}</Chip>
          ))}
        </div>
      )}
      <ComposerFileList files={files.files} onRemove={files.remove} />
      <div className="ex-composer-box">
        {/* Sur téléphone, émojis et pièce jointe dans le champ (une bulle, comme une messagerie de téléphone) ; sur
            ordinateur, ce bloc s'efface (display: contents) et la barre reste en ligne. */}
        <div className="ex-composer-input">
          <EmojiButton onPick={insertEmoji} disabled={disabled} />
          {attachToken && <AttachButton onFiles={files.add} disabled={disabled} />}
          <label className="ex-composer-field">
            <span className="sr-only">Message</span>
            <textarea ref={field} rows={1} value={text} maxLength={messageLimits.max} placeholder={placeholder} disabled={disabled}
              aria-describedby={error ? 'ex-composer-error' : undefined}
              onChange={(event) => { setText(event.target.value); if (error) setError(''); if (event.target.value.trim()) onTyping?.(); }}
              onKeyDown={keyboard} />
          </label>
        </div>
        {/* Nom accessible fixe : à 390 px le libellé visible est masqué et le titre (raccourci) ne doit pas le remplacer. */}
        <button type="submit" className="btn btn-primary ex-send" disabled={disabled || files.uploading || (!length && !canSendEmpty)} aria-keyshortcuts="Control+Enter"
          aria-label="Envoyer" title="Envoyer (Ctrl + Entrée)">
          <Send size={17} aria-hidden="true" /><span>Envoyer</span>
        </button>
      </div>
      <div className="ex-composer-foot">
        {error ? <p id="ex-composer-error" className="ex-composer-error" role="alert"><AlertCircle size={14} aria-hidden="true" /> {error}</p>
          : note ? <span className="ex-composer-note">{note}</span> : <span className="ex-composer-hint">Ctrl + Entrée pour envoyer</span>}
        {text.length >= messageLimits.counterFrom && (
          <small className={`ex-counter${text.length >= messageLimits.max ? ' is-full' : ''}`} aria-live="polite">
            {text.length.toLocaleString('fr-FR')} / {messageLimits.max.toLocaleString('fr-FR')}
          </small>
        )}
      </div>
    </form>
  );
}

function sortMessages(list: ThreadMessage[]) {
  return [...list].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
}

/** Message vu par une bulle (fil à deux ou groupe). */
export interface BubbleMessage {
  id: string; authorName: string; text: string; sentAt: string; mine: boolean; hidden?: boolean; deleted?: boolean;
  replyTo?: ReplyPreview | null; reactions?: MessageReaction[]; attachments?: MessageAttachment[];
}

/**
 * Bulle d'un message (fils et groupes) : citation, texte (masqué, supprimé), pièces jointes (`children`), heure,
 * réactions dessous, menu « ⋯ » (réagir, répondre, supprimer le sien, signaler celui d'un autre) ; appui long sur la
 * bulle : le menu.
 */
export function MessageBubble({ token, message, own, grouped = false, avatar, author, canWrite, onReact, onReply, onDelete, onJump,
  report = true, reportKind = 'message', saving = false, deletable = true, children }: {
  token: string; message: BubbleMessage; own: boolean; grouped?: boolean; avatar?: ReactNode; author?: ReactNode; canWrite: boolean;
  /** Réaction en cours d'enregistrement (réactions `aria-busy`). */
  saving?: boolean;
  onReact: (message: BubbleMessage, emoji: string) => void; onReply: (message: BubbleMessage) => void;
  onDelete: (message: BubbleMessage) => Promise<void>; onJump: (id: string) => void;
  /** Faux : pas de « Signaler » (administration en lecture). */
  report?: boolean;
  /**
   * Cible du signalement : message d'un fil (`message`), d'un groupe (`group_message`, EVO-129) ou d'une conversation
   * entre élèves de l'école (`peer_message`, EVO-145).
   */
  reportKind?: 'message' | 'group_message' | 'peer_message'; children?: ReactNode;
  /** Faux : pas de « Supprimer le message » sur les siens (conversations entre élèves). */
  deletable?: boolean;
}) {
  const { openRef, handlers } = useLongPress();
  const hidden = message.hidden === true;
  const deleted = message.deleted === true;
  const active = !hidden && !deleted;
  const reactions = message.reactions ?? [];
  const mineEmoji = reactions.find((reaction) => reaction.mine)?.emoji ?? null;
  const reportable = report && !own && !message.mine && active;
  const actions = active && (canWrite || reportable || (message.mine && deletable && !deleted));
  return (
    <article data-message-id={message.id}
      className={`ex-msg ${own ? 'is-own' : 'is-other'}${grouped ? ' is-grouped' : ''}${actions ? ' rp-has-menu' : ''}${hidden ? ' rp-is-hidden' : ''}${deleted ? ' is-deleted' : ''}`}>
      {!own && (grouped ? <span className="ex-msg-gap" aria-hidden="true" /> : avatar)}
      <div className="ex-msg-main">
        <div className="ex-bubble" tabIndex={-1} {...(actions ? handlers : {})}>
          {!grouped && author}
          {message.replyTo && active && <ReplyQuote reply={message.replyTo} onJump={onJump} />}
          {deleted ? <DeletedText /> : (message.text || hidden) ? <ModeratedText text={message.text} hidden={hidden} /> : null}
          {active && <AttachmentList token={token} attachments={message.attachments} />}
          {active && children}
          <time dateTime={message.sentAt} title={fullMoment(message.sentAt)}>{formatClock(message.sentAt)}</time>
        </div>
        {active && <ReactionBar reactions={reactions} disabled={!canWrite} busy={saving}
          onToggle={canWrite ? (emoji) => onReact(message, emoji) : undefined} />}
      </div>
      {actions && (
        <MessageActions token={token} authorName={message.authorName} openRef={openRef} mineEmoji={mineEmoji}
          onReact={canWrite ? (emoji) => onReact(message, emoji) : undefined}
          onReply={canWrite ? () => onReply(message) : undefined}
          onDelete={message.mine && deletable ? () => onDelete(message) : undefined}
          report={!reportable ? null : reportKind === 'group_message'
            ? { kind: 'group_message', groupMessageId: message.id, excerpt: message.text, authorName: message.authorName }
            : reportKind === 'peer_message' ? { kind: 'peer_message', peerMessageId: message.id, excerpt: message.text, authorName: message.authorName }
            : { kind: 'message', messageId: message.id, excerpt: message.text, authorName: message.authorName }} />
      )}
    </article>
  );
}

/** Réactions après le geste de l'appelant (même émoji : retirée ; autre : remplacée), en attendant la réponse. */
export function toggledReactions(list: MessageReaction[], emoji: string): { reactions: MessageReaction[]; chosen: string | null } {
  const previous = list.find((reaction) => reaction.mine)?.emoji ?? null;
  const chosen = previous === emoji ? null : emoji;
  let next = list.map((reaction) => reaction.mine ? { ...reaction, mine: false, count: reaction.count - 1 } : reaction)
    .filter((reaction) => reaction.count > 0);
  if (chosen) {
    const found = next.find((reaction) => reaction.emoji === chosen);
    next = found ? next.map((reaction) => reaction === found ? { ...reaction, mine: true, count: reaction.count + 1 } : reaction)
      : [...next, { emoji: chosen, count: 1, mine: true, people: [] }];
  }
  return { reactions: next, chosen };
}

/** Issue d'un envoi de la file : `latest` faux si un geste plus récent sur le même message suit (sa réponse décidera). */
export type QueuedOutcome<T> = { latest: boolean } & ({ ok: true; value: T } | { ok: false; error: unknown });

/**
 * Envois d'une conversation un par un pour un même message (réactions) : deux gestes rapprochés (❤️ puis 👍) ne peuvent
 * pas arriver au service dans le désordre, ce qui y laisserait l'ancien choix alors que l'écran montre le nouveau.
 */
export function useQueuePerMessage() {
  const queues = useRef(new Map<string, { tail: Promise<unknown>; last: number }>());
  return useCallback(async <T,>(id: string, send: () => Promise<T>): Promise<QueuedOutcome<T>> => {
    const entry = queues.current.get(id) ?? { tail: Promise.resolve(), last: 0 };
    queues.current.set(id, entry);
    const turn = ++entry.last;
    const result = entry.tail.then(send, send);
    entry.tail = result.catch(() => undefined);
    const outcome = await result.then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }));
    const latest = entry.last === turn;
    if (latest && queues.current.get(id) === entry) queues.current.delete(id);
    return { ...outcome, latest };
  }, []);
}

/**
 * Fil complet. `side` : élève, personnel ou suiveur (son côté s'affiche à droite). `composer` : `top` place le compositeur
 * au-dessus des messages sur bureau (fiche élève), toujours en bas sur mobile. `onBack` : retour à la liste (mobile).
 * `followerId` : suiveur du fil (canal `follower`, obligatoire) ; `relation` : lien du suiveur, pour le sous-titre.
 */
export function ThreadView({ token, learnerId, channel, followerId = null, relation = null, side, onBack, onChange, suggestions, alertId, autoFocus = false, composer = 'bottom', heading = true }: {
  token: string; learnerId: string; channel: MessageChannel; followerId?: string | null; relation?: string | null; side: Side; onBack?: () => void;
  onChange?: (thread: Thread) => void; suggestions?: { label: string; text: string }[]; alertId?: string | null; autoFocus?: boolean;
  composer?: 'top' | 'bottom'; heading?: boolean;
}) {
  const toast = useToast();
  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [error, setError] = useState('');
  const [olderBusy, setOlderBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [replyTo, setReplyTo] = useState<BubbleMessage | null>(null);
  const [saving, setSaving] = useState<ReadonlySet<string>>(() => new Set());
  const oneAtATime = useQueuePerMessage();
  const body = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const loaded = useRef(false);
  const cursor = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const ref = { learnerId, channel, followerId };
  const sendPath = `/messages/threads/${encodeURIComponent(learnerId)}/${channel}${threadQuery(ref)}`;
  // Messages écrits hors ligne (EVO-067), encore sur l'appareil.
  const queued = useQueuedWrites(tokenOwner(token), sendPath);
  const key = threadKey(learnerId, channel, followerId);
  cursor.current = nextBefore;

  const publish = useCallback((next: Thread) => { setThread(next); onChangeRef.current?.(next); }, []);

  // « En train d'écrire » (EVO-129) : les autres participants, d'après le temps réel ; l'appelant le signale en écrivant.
  const { typing, clear: clearTyping } = useTypingPeople(key, null);
  const typingTarget: TypingRequest | null = thread?.canWrite
    ? { learnerId, channel, ...(channel === 'follower' && followerId ? { followerId } : {}) } : null;
  const sendTyping = useTypingSender(token, typingTarget);

  // Lecture du fil (page la plus récente) ; puis à chaque signal de la messagerie pour cet élève (EVO-065), ou toutes les
  // 20 s quand l'onglet est visible si le temps réel n'est pas ouvert.
  useLiveSignal(['messages'], () => setReload((count) => count + 1), { learner: learnerId });
  useEffect(() => {
    let active = true;
    const load = () => requestApi<ThreadPage>(`/messages/threads/${encodeURIComponent(learnerId)}/${channel}${threadQuery(ref, { limit: messageLimits.page })}`, token).then((page) => {
      if (!active) return;
      setError('');
      publish(page.thread);
      setMessages((current) => {
        const known = new Map(current.map((message) => [message.id, message]));
        for (const message of page.messages) known.set(message.id, message);
        return sortMessages([...known.values()]);
      });
      if (!loaded.current) { setNextBefore(page.nextBefore); loaded.current = true; }
    }, (failure: unknown) => { if (active && !loaded.current) setError(errorText(failure)); });
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && realtimeStatus() !== 'live') void load();
    }, POLL);
    return () => { active = false; window.clearInterval(timer); };
  }, [key, token, publish, reload]);

  // Marqué lu jusqu'au dernier message dès qu'il y a du nouveau de l'autre partie. La réponse est reportée dans la liste même
  // si l'on a déjà ouvert une autre conversation : le service l'a lue, la ligne ne doit plus afficher « non lu » (la liste
  // garde le fil d'origine, `publish` le retrouve par son identité).
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    if (!thread || !thread.unread || !lastId) return;
    requestApi<ReadMessagesResult>(`/messages/threads/${encodeURIComponent(learnerId)}/${channel}/read${threadQuery(ref)}`, token, { method: 'POST', body: { upTo: lastId } }).then((result) => {
      publish({ ...thread, unread: result.unread });
      notifyAttentionChanged();
    }, () => undefined);
  }, [thread, lastId, key, token, publish]);

  // Un message reçu d'une personne efface sa mention « en train d'écrire ».
  const last = messages.at(-1);
  useEffect(() => { if (last && !last.mine) clearTyping(last.authorId); }, [last, clearTyping]);

  // Défilement en bas à l'ouverture et à chaque nouveau message (sauf si l'on relit plus haut).
  useLayoutEffect(() => {
    const element = body.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  }, [messages.length, pending.length]);

  /** Page plus ancienne ; faux s'il n'y en a plus (début du fil) ou en cas d'échec. */
  async function older(): Promise<boolean> {
    const before = cursor.current;
    if (!before) return false;
    setOlderBusy(true);
    const element = body.current;
    const fromBottom = element ? element.scrollHeight - element.scrollTop : 0;
    try {
      const page = await requestApi<ThreadPage>(`/messages/threads/${encodeURIComponent(learnerId)}/${channel}${threadQuery(ref, { before, limit: messageLimits.page })}`, token);
      stick.current = false;
      setMessages((current) => sortMessages([...page.messages, ...current.filter((message) => !page.messages.some((item) => item.id === message.id))]));
      setNextBefore(page.nextBefore);
      cursor.current = page.nextBefore;
      requestAnimationFrame(() => { if (element) element.scrollTop = element.scrollHeight - fromBottom; });
      return true;
    } catch (failure) {
      toast(errorText(failure), 'warning');
      return false;
    } finally {
      setOlderBusy(false);
    }
  }

  async function jump(id: string) {
    stick.current = false;
    const found = await jumpToMessage(body.current, id, older);
    if (!found) toast('Ce message n’est plus disponible.', 'warning');
  }

  async function deliver(item: PendingMessage) {
    stick.current = true;
    const request: SendMessageRequest = { text: item.text, clientId: item.clientId, ...(item.alertId ? { alertId: item.alertId } : {}),
      ...(item.replyTo ? { replyTo: item.replyTo.id } : {}), ...(item.attachments?.length ? { attachments: item.attachments.map((file) => file.id) } : {}) };
    try {
      const message = await requestApi<ThreadMessage>(sendPath, token, { method: 'POST', body: request, offline: { label: 'Message' } });
      setPending((list) => list.filter((entry) => entry.clientId !== item.clientId));
      setMessages((current) => sortMessages([...current.filter((entry) => entry.id !== message.id), message]));
      if (thread) {
        publish({ ...thread, lastMessage: { id: message.id, authorRole: message.authorRole, sentAt: message.sentAt,
          preview: message.text ? message.text.slice(0, messageLimits.preview) : 'Pièce jointe' }, unread: 0 });
      }
      notifyAttentionChanged();
      return true;
    } catch (failure) {
      // Hors ligne (EVO-067) : le message est gardé sur l'appareil (même écran ou non) et partira au retour d'Internet ;
      // il s'affiche depuis la file d'attente jusque-là.
      if (isOfflineQueued(failure)) { setPending((list) => list.filter((entry) => entry.clientId !== item.clientId)); return true; }
      setPending((list) => list.map((entry) => entry.clientId === item.clientId ? { ...entry, failed: true } : entry));
      toast(errorText(failure), 'warning');
      return true;
    }
  }

  function send(text: string, attachments: MessageAttachment[]) {
    const quoted = replyTo ? { id: replyTo.id, authorName: replyTo.authorName, preview: excerptOf(replyTo.text), deleted: false } : null;
    const item: PendingMessage = { clientId: newClientId(), text, sentAt: new Date().toISOString(), failed: false, ...(alertId ? { alertId } : {}),
      replyTo: quoted, attachments };
    setReplyTo(null);
    setPending((list) => [...list, item]);
    return deliver(item);
  }

  const patch = (id: string, change: (message: ThreadMessage) => ThreadMessage) =>
    setMessages((current) => current.map((message) => message.id === id ? change(message) : message));

  async function react(message: BubbleMessage, emoji: string) {
    const before = message.reactions ?? [];
    const { reactions, chosen } = toggledReactions(before, emoji);
    patch(message.id, (current) => ({ ...current, reactions }));
    setSaving((current) => new Set(current).add(message.id));
    const outcome = await oneAtATime(message.id, () => requestApi<ReactionList>(`/messages/${encodeURIComponent(message.id)}/reaction`, token,
      { method: 'PUT', body: { emoji: chosen } }));
    // Un geste plus récent sur ce message suit : sa réponse décide de l'affichage et de la fin de « en cours ».
    if (!outcome.latest) return;
    if (outcome.ok) patch(message.id, (current) => ({ ...current, reactions: outcome.value.reactions }));
    else {
      patch(message.id, (current) => ({ ...current, reactions: before }));
      toast(errorText(outcome.error), 'warning');
    }
    setSaving((current) => { const next = new Set(current); next.delete(message.id); return next; });
  }

  async function remove(message: BubbleMessage) {
    try {
      await requestApi(`/messages/${encodeURIComponent(message.id)}/delete`, token, { method: 'POST', body: {} });
      patch(message.id, (current) => ({ ...current, deleted: true, text: '', reactions: [] }));
      if (replyTo?.id === message.id) setReplyTo(null);
      toast('Message supprimé.', 'success');
    } catch (failure) {
      toast(errorText(failure), 'warning');
    }
  }

  // EVO-144 : sa propre conversation avec l'équipe (professeur, équipe, suiveur) se lit du côté de son titulaire.
  const view: Side = side !== 'learner' && thread && ownTeamThread(thread) ? 'learner' : side;
  // Son côté à droite : le titulaire du fil (élève, ou compte dans sa conversation avec l'équipe) ; le suiveur (côté
  // suiveur, et pour l'administration dans un fil suiveur) ; le personnel.
  const ownSide = (message: ThreadMessage) => view === 'learner' ? ownerAuthored(message.authorRole) : !ownerAuthored(message.authorRole);
  const lastOwn = [...messages].reverse().find(ownSide);
  const name = thread ? view === 'learner' ? thread.title : thread.learnerName : '';
  const first = firstNameOf(name);
  // EVO-142 : professeur référent sans titre, mention à côté de son nom dans l'en-tête du fil.
  const teacherTitle = useMyTeacherTitle(token, view === 'learner' && channel === 'teacher');
  const closedFollower = channel === 'follower' && thread && !thread.canWrite && view === 'learner';

  // Noms des personnes qui écrivent : auteurs du fil, interlocuteur, élève ; l'équipe pour l'administration.
  const typingNames = useMemo(() => typing.map((id) => {
    const known = [...messages].reverse().find((message) => message.authorId === id);
    if (known) return known.authorName;
    if (thread?.counterpart?.id === id) return thread.counterpart.name;
    if (thread?.learnerId === id) return thread.learnerName;
    return view === 'learner' && channel === 'team' ? (thread?.counterpart?.name ?? name) : name;
  }), [typing, messages, thread, view, channel, name]);

  const days: { key: string; date: Date; items: ThreadMessage[] }[] = [];
  for (const message of messages) {
    const date = new Date(message.sentAt);
    const key = dayKey(date);
    const last = days.at(-1);
    if (last?.key === key) last.items.push(message); else days.push({ key, date, items: [message] });
  }

  const composerNode = thread && (thread.canWrite ? (
    <>
      <TypingIndicator names={typingNames} />
      <MessageComposer label={`Écrire à ${name}`} onSend={send} autoFocus={autoFocus} suggestions={suggestions} onTyping={sendTyping} attachToken={token}
        replying={replyTo ? { authorName: replyTo.mine ? 'vous-même' : replyTo.authorName, preview: excerptOf(replyTo.text) } : null}
        onCancelReply={() => setReplyTo(null)} focusKey={replyTo?.id ?? null}
        placeholder={view !== 'learner' ? `Écrire à ${first}…` : channel === 'team' ? 'Écrire à l’équipe LinguaKlar…' : `Écrire à ${first}…`}
        note={alertId ? 'Message rattaché à l’alerte en cours' : channel === 'follower' ? 'Fil privé : ni le professeur ni le correcteur ne le lisent' : undefined} />
    </>
  ) : closedFollower ? (
    <div className="ex-readonly is-closed" role="status"><Lock size={15} aria-hidden="true" />
      <p><strong>Ce fil est fermé</strong>{thread.readOnlyReason ?? 'Cet échange reste consultable.'}</p></div>
  ) : (
    <div className="ex-readonly"><Lock size={15} aria-hidden="true" /><p>{thread.readOnlyReason ?? 'Ce fil est en lecture seule.'}</p></div>
  ));

  return (
    <section className={`ex-thread${composer === 'top' ? ' is-composer-top' : ''}`} aria-label={thread ? `Conversation avec ${name}` : 'Conversation'}>
      {heading && (
        <header className="ex-thread-head">
          {onBack && (
            <button type="button" className="icon-button ex-back" onClick={onBack} aria-label="Retour aux conversations"><ArrowLeft size={20} aria-hidden="true" /></button>
          )}
          {thread ? <ThreadAvatar thread={thread} side={view} size={42} /> : <Skeleton width={42} height={42} radius={21} />}
          <div className="ex-thread-title">
            {thread ? <><h2>{name}</h2><p>{threadRole(thread, view, relation)} <OnlineBadge id={threadPersonId(thread, view)} />
              {view === 'learner' && threadTitlePending(thread, teacherTitle) && <TitlePendingMention className="ex-thread-title-pending" />}</p></>
              : <><Skeleton width="40%" height={16} /><Skeleton width="28%" height={12} /></>}
          </div>
        </header>
      )}
      <div className="ex-thread-body" ref={body} aria-live="polite" aria-busy={!thread && !error}
        onScroll={(event) => { const element = event.currentTarget; stick.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80; }}>
        {error ? (
          <div className="ex-thread-error" role="alert">
            <Callout tone="warning" title="Conversation indisponible"><p>{error}</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { loaded.current = false; setError(''); setReload((value) => value + 1); }}>
                <RotateCcw size={15} aria-hidden="true" /> Réessayer</button></Callout>
          </div>
        ) : !thread ? (
          <div className="ex-thread-skeleton" aria-hidden="true">
            <Skeleton width="62%" height={56} radius={16} /><span className="is-own"><Skeleton width="48%" height={44} radius={16} /></span><Skeleton width="56%" height={64} radius={16} />
          </div>
        ) : messages.length === 0 && pending.length === 0 ? (
          <div className="ex-thread-empty">
            <span className="ex-thread-empty-icon" aria-hidden="true"><MessageCircle size={24} /></span>
            <strong>{view === 'staff' ? `Aucun message avec ${first} pour le moment` : view === 'follower' ? `Écrivez à ${first}` : 'Commencez la conversation'}</strong>
            <p>{view === 'staff' ? channel === 'follower' ? 'Aucun message dans ce fil pour le moment.' : `Écrivez le premier message : ${first} le verra dans son espace et pourra vous répondre.`
              : view === 'follower' ? `Un encouragement, une question, une bonne nouvelle : ${first} le verra dans sa messagerie et pourra vous répondre.`
              : channelLabels[channel].empty}</p>
          </div>
        ) : (
          <>
            {nextBefore && (
              <button type="button" className="btn btn-ghost btn-sm ex-older" onClick={() => void older()} disabled={olderBusy}>
                {olderBusy ? <Loader2 size={15} className="ex-spin" aria-hidden="true" /> : null} Afficher les messages précédents
              </button>
            )}
            {days.map((day) => (
              <section key={day.key} className="ex-day" aria-label={dayHeading(day.date)}>
                <p className="ex-day-label"><span>{dayHeading(day.date)}</span></p>
                {day.items.map((message, index) => {
                  const own = ownSide(message);
                  const previous = day.items[index - 1];
                  const grouped = Boolean(previous && ownSide(previous) === own && previous.authorId === message.authorId);
                  const hidden = (message as ThreadMessage & Moderated).hidden === true;
                  const shownName = view === 'learner' && message.authorRole === 'admin' ? 'L’équipe LinguaKlar' : message.authorName;
                  return (
                    <Fragment key={message.id}>
                      <MessageBubble token={token} own={own} grouped={grouped} canWrite={thread.canWrite} saving={saving.has(message.id)}
                        message={{ ...message, authorName: shownName, hidden }}
                        avatar={view === 'learner' && message.authorRole === 'admin' ? <TeamMark size={32} />
                          : <PersonAvatar name={message.authorName} size={32} photoUrl={view === 'staff' ? thread.learnerPhotoUrl : thread.counterpart?.photoUrl} />}
                        author={(!own || view === 'staff') ? (
                          <span className="ex-msg-author">{own && message.mine ? 'Vous' : message.authorName}
                            {message.authorSchoolName && !(own && message.mine) ? <span className="ex-msg-school" translate="no"> · {message.authorSchoolName}</span> : null}
                            {view === 'staff' && !ownerAuthored(message.authorRole) && !message.mine && message.authorName !== channelLabels.team.title
                              ? <small> · {roleNamesOf[message.authorRole]}</small> : null}</span>
                        ) : null}
                        onReact={(item, emoji) => void react(item, emoji)} onReply={(item) => setReplyTo(item)} onDelete={remove}
                        onJump={(id) => void jump(id)} />
                      {message === lastOwn && message.readByOther && !pending.length && (
                        <p className="ex-seen"><CheckCheck size={14} aria-hidden="true" /> Lu</p>
                      )}
                    </Fragment>
                  );
                })}
              </section>
            ))}
            {pending.map((item) => (
              <div key={item.clientId}>
                <article className={`ex-msg is-own is-pending${item.failed ? ' is-failed' : ''}`}>
                  <div className="ex-msg-main">
                    <div className="ex-bubble">
                      {item.replyTo && <ReplyQuote reply={item.replyTo} />}
                      {item.text && <p translate="no">{item.text}</p>}
                      {item.attachments?.map((file) => <span key={file.id} className="ex-file-pending" translate="no">{file.name}</span>)}
                      <span className="ex-msg-state">{item.failed ? <><AlertCircle size={13} aria-hidden="true" /> Non envoyé</> : <><Clock3 size={13} aria-hidden="true" /> Envoi…</>}</span>
                    </div>
                  </div>
                </article>
                {item.failed && (
                  <p className="ex-retry">
                    <button type="button" className="text-link" onClick={() => { setPending((list) => list.map((entry) => entry.clientId === item.clientId ? { ...entry, failed: false } : entry)); void deliver(item); }}>
                      <RotateCcw size={14} aria-hidden="true" /> Réessayer</button>
                    <button type="button" className="text-link" onClick={() => setPending((list) => list.filter((entry) => entry.clientId !== item.clientId))}>Annuler</button>
                  </p>
                )}
              </div>
            ))}
            {queued.map((item) => (
              <article key={item.id} className="ex-msg is-own is-pending is-offline">
                <div className="ex-msg-main">
                  <div className="ex-bubble"><p>{(item.body as { text?: string } | null)?.text ?? ''}</p>
                    <span className="ex-msg-state"><CloudOff size={13} aria-hidden="true" /> Hors ligne : partira au retour d’Internet</span>
                  </div>
                </div>
              </article>
            ))}
          </>
        )}
      </div>
      <div className="ex-thread-compose">{composerNode}</div>
    </section>
  );
}
