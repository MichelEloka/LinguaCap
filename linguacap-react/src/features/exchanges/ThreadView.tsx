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
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { AlertCircle, ArrowLeft, CheckCheck, Clock3, CloudOff, Loader2, Lock, MessageCircle, RotateCcw, Send } from 'lucide-react';
import { Callout, Chip, Skeleton, useToast } from '../../design/kit';
import { requestApi, tokenOwner } from '../../integration/api';
import { useLiveSignal } from '../../integration/live';
import { isOfflineQueued, useQueuedWrites } from '../../integration/offline';
import { realtimeStatus } from '../../integration/realtime';
import {
  channelLabels, messageLimits, messageProblem, roleNamesOf, threadKey, threadQuery, type MessageChannel, type ReadMessagesResult,
  type SendMessageRequest, type Thread, type ThreadMessage, type ThreadPage,
} from '../../integration/exchanges';
import type { Moderated } from '../../integration/reports';
import { dayHeading, dayKey, formatClock } from '../pilot/learner-calendar';
import { MessageMenu, ModeratedText } from '../reports/ReportActions';
import { notifyAttentionChanged } from './attention';
import { errorText, firstNameOf, fullMoment, newClientId, PersonAvatar, TeamMark } from './common';
import { OnlineBadge } from '../presence/OnlineBadge';
import './exchanges.css';

/** Point de vue : l'élève, le personnel (professeur, correcteur, administration) ou le suiveur (canal `follower`). */
export type ThreadSide = 'learner' | 'staff' | 'follower';
type Side = ThreadSide;
interface PendingMessage { clientId: string; text: string; sentAt: string; failed: boolean; alertId?: string }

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

/**
 * Sous-titre d'un fil : rôle de l'interlocuteur pour l'élève (« Suiveur · parent » avec `relation`), canal pour le
 * personnel (le suiveur nommé dans un fil suiveur), « Élève que vous suivez » pour le suiveur.
 */
export function threadRole(thread: Pick<Thread, 'channel' | 'counterpart'>, side: Side, relation?: string | null) {
  if (side === 'follower') return relation ? `Vous suivez ses progrès · ${relation}` : 'Élève que vous suivez';
  if (side === 'staff') {
    return thread.channel === 'follower' && thread.counterpart ? `Échange avec son suiveur, ${thread.counterpart.name}` : channelLabels[thread.channel].staffTitle;
  }
  // Suiveur supprimé : « Ancien suiveur », sans identité (counterpart.id null).
  if (thread.channel === 'follower') return thread.counterpart && !thread.counterpart.id ? 'Compte supprimé' : relation ? `Suiveur · ${relation}` : 'Votre suiveur';
  if (thread.channel === 'team') return 'Compte, parcours, application';
  return thread.channel === 'teacher' ? 'Votre professeur référent' : 'Votre correcteur';
}

/** Compositeur d'un message (fil, fiche élève, encouragement). */
export function MessageComposer({ onSend, placeholder, suggestions, autoFocus = false, note, disabled = false, label }: {
  onSend: (text: string) => Promise<boolean>; placeholder: string; suggestions?: { label: string; text: string }[];
  autoFocus?: boolean; note?: ReactNode; disabled?: boolean; label: string;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const length = text.trim().length;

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
    const problem = messageProblem(text);
    if (problem) { setError(problem); field.current?.focus(); return; }
    setError('');
    const value = text.trim();
    setText('');
    const sent = await onSend(value);
    if (!sent) setText((current) => current || value);
    field.current?.focus();
  }

  function keyboard(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void submit(); }
  }

  return (
    <form className="ex-composer" onSubmit={submit} aria-label={label}>
      {suggestions && suggestions.length > 0 && (
        <div className="ex-composer-suggestions" role="group" aria-label="Messages suggérés">
          {suggestions.map((suggestion) => (
            <Chip key={suggestion.label} selected={text === suggestion.text} onClick={() => { setText(suggestion.text); field.current?.focus(); }}>{suggestion.label}</Chip>
          ))}
        </div>
      )}
      <div className="ex-composer-box">
        <label className="ex-composer-field">
          <span className="sr-only">Message</span>
          <textarea ref={field} rows={1} value={text} maxLength={messageLimits.max} placeholder={placeholder} disabled={disabled}
            aria-describedby={error ? 'ex-composer-error' : undefined}
            onChange={(event) => { setText(event.target.value); if (error) setError(''); }} onKeyDown={keyboard} />
        </label>
        {/* Nom accessible fixe : à 390 px le libellé visible est masqué et le titre (raccourci) ne doit pas le remplacer. */}
        <button type="submit" className="btn btn-primary ex-send" disabled={disabled || !length} aria-keyshortcuts="Control+Enter"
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
  const body = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const loaded = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const ref = { learnerId, channel, followerId };
  const sendPath = `/messages/threads/${encodeURIComponent(learnerId)}/${channel}${threadQuery(ref)}`;
  // Messages écrits hors ligne (EVO-067), encore sur l'appareil.
  const queued = useQueuedWrites(tokenOwner(token), sendPath);
  const key = threadKey(learnerId, channel, followerId);

  const publish = useCallback((next: Thread) => { setThread(next); onChangeRef.current?.(next); }, []);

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

  // Marqué lu jusqu'au dernier message dès qu'il y a du nouveau de l'autre partie.
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    if (!thread || !thread.unread || !lastId) return;
    let active = true;
    requestApi<ReadMessagesResult>(`/messages/threads/${encodeURIComponent(learnerId)}/${channel}/read${threadQuery(ref)}`, token, { method: 'POST', body: { upTo: lastId } }).then((result) => {
      if (!active) return;
      publish({ ...thread, unread: result.unread });
      notifyAttentionChanged();
    }, () => undefined);
    return () => { active = false; };
  }, [thread, lastId, key, token, publish]);

  // Défilement en bas à l'ouverture et à chaque nouveau message (sauf si l'on relit plus haut).
  useLayoutEffect(() => {
    const element = body.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  }, [messages.length, pending.length]);

  async function older() {
    if (!nextBefore || olderBusy) return;
    setOlderBusy(true);
    const element = body.current;
    const fromBottom = element ? element.scrollHeight - element.scrollTop : 0;
    try {
      const page = await requestApi<ThreadPage>(`/messages/threads/${encodeURIComponent(learnerId)}/${channel}${threadQuery(ref, { before: nextBefore, limit: messageLimits.page })}`, token);
      stick.current = false;
      setMessages((current) => sortMessages([...page.messages, ...current.filter((message) => !page.messages.some((item) => item.id === message.id))]));
      setNextBefore(page.nextBefore);
      requestAnimationFrame(() => { if (element) element.scrollTop = element.scrollHeight - fromBottom; });
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setOlderBusy(false);
    }
  }

  async function deliver(item: PendingMessage) {
    stick.current = true;
    const request: SendMessageRequest = { text: item.text, clientId: item.clientId, ...(item.alertId ? { alertId: item.alertId } : {}) };
    try {
      const message = await requestApi<ThreadMessage>(sendPath, token, { method: 'POST', body: request, offline: { label: 'Message' } });
      setPending((list) => list.filter((entry) => entry.clientId !== item.clientId));
      setMessages((current) => sortMessages([...current.filter((entry) => entry.id !== message.id), message]));
      if (thread) publish({ ...thread, lastMessage: { id: message.id, authorRole: message.authorRole, preview: message.text.slice(0, messageLimits.preview), sentAt: message.sentAt }, unread: 0 });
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

  function send(text: string) {
    const item: PendingMessage = { clientId: newClientId(), text, sentAt: new Date().toISOString(), failed: false, ...(alertId ? { alertId } : {}) };
    setPending((list) => [...list, item]);
    return deliver(item);
  }

  // Son côté à droite : l'élève ; le suiveur (côté suiveur, et pour l'administration dans un fil suiveur) ; le personnel.
  const ownSide = (message: ThreadMessage) => side === 'learner' ? message.authorRole === 'learner' : message.authorRole !== 'learner';
  const lastOwn = [...messages].reverse().find(ownSide);
  const name = thread ? side === 'learner' ? thread.title : thread.learnerName : '';
  const first = firstNameOf(name);
  const closedFollower = channel === 'follower' && thread && !thread.canWrite && side === 'learner';

  const days: { key: string; date: Date; items: ThreadMessage[] }[] = [];
  for (const message of messages) {
    const date = new Date(message.sentAt);
    const key = dayKey(date);
    const last = days.at(-1);
    if (last?.key === key) last.items.push(message); else days.push({ key, date, items: [message] });
  }

  const composerNode = thread && (thread.canWrite ? (
    <MessageComposer label={`Écrire à ${name}`} onSend={send} autoFocus={autoFocus} suggestions={suggestions}
      placeholder={side !== 'learner' ? `Écrire à ${first}…` : channel === 'team' ? 'Écrire à l’équipe LinguaKarl…' : `Écrire à ${first}…`}
      note={alertId ? 'Message rattaché à l’alerte en cours' : channel === 'follower' ? 'Fil privé : ni le professeur ni le correcteur ne le lisent' : undefined} />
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
          {thread ? <ThreadAvatar thread={thread} side={side} size={42} /> : <Skeleton width={42} height={42} radius={21} />}
          <div className="ex-thread-title">
            {thread ? <><h2>{name}</h2><p>{threadRole(thread, side, relation)} <OnlineBadge id={threadPersonId(thread, side)} /></p></>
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
            <strong>{side === 'staff' ? `Aucun message avec ${first} pour le moment` : side === 'follower' ? `Écrivez à ${first}` : 'Commencez la conversation'}</strong>
            <p>{side === 'staff' ? channel === 'follower' ? 'Aucun message dans ce fil pour le moment.' : `Écrivez le premier message : ${first} le verra dans son espace et pourra vous répondre.`
              : side === 'follower' ? `Un encouragement, une question, une bonne nouvelle : ${first} le verra dans sa messagerie et pourra vous répondre.`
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
                  const grouped = previous && ownSide(previous) === own && previous.authorId === message.authorId;
                  const hidden = (message as ThreadMessage & Moderated).hidden === true;
                  // Signaler : messages de l'autre partie, encore visibles (pas les siens ni ceux de son propre côté).
                  const reportable = !own && !message.mine && !hidden;
                  return (
                    <Fragment key={message.id}>
                      <article className={`ex-msg ${own ? 'is-own' : 'is-other'}${grouped ? ' is-grouped' : ''}${reportable ? ' rp-has-menu' : ''}${hidden ? ' rp-is-hidden' : ''}`}>
                        {!own && (grouped ? <span className="ex-msg-gap" aria-hidden="true" />
                          : side === 'learner' && message.authorRole === 'admin' ? <TeamMark size={32} />
                          : <PersonAvatar name={message.authorName} size={32} photoUrl={side === 'staff' ? thread.learnerPhotoUrl : thread.counterpart?.photoUrl} />)}
                        <div className="ex-bubble">
                          {!grouped && (!own || side === 'staff') && (
                            <span className="ex-msg-author">{own && message.mine ? 'Vous' : message.authorName}
                              {message.authorSchoolName && !(own && message.mine) ? <span className="ex-msg-school" translate="no"> · {message.authorSchoolName}</span> : null}
                              {side === 'staff' && message.authorRole !== 'learner' && !message.mine ? <small> · {roleNamesOf[message.authorRole]}</small> : null}</span>
                          )}
                          <ModeratedText text={message.text} hidden={hidden} />
                          <time dateTime={message.sentAt} title={fullMoment(message.sentAt)}>{formatClock(message.sentAt)}</time>
                        </div>
                        {reportable && <MessageMenu token={token} messageId={message.id} excerpt={message.text}
                          authorName={side === 'learner' && message.authorRole === 'admin' ? 'L’équipe LinguaKarl' : message.authorName} />}
                      </article>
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
                  <div className="ex-bubble"><p translate="no">{item.text}</p>
                    <span className="ex-msg-state">{item.failed ? <><AlertCircle size={13} aria-hidden="true" /> Non envoyé</> : <><Clock3 size={13} aria-hidden="true" /> Envoi…</>}</span>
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
                <div className="ex-bubble"><p>{(item.body as { text?: string } | null)?.text ?? ''}</p>
                  <span className="ex-msg-state"><CloudOff size={13} aria-hidden="true" /> Hors ligne : partira au retour d’Internet</span>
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
