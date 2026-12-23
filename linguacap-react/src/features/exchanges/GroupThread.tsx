/**
 * Conversation d'un groupe (EVO-129) : en-tête (image, nom, membres, « Infos du groupe »), messages des membres (bulles
 * avec avatar et nom, réactions, réponses, suppression, signalement) et événements du groupe (« Nora a quitté le
 * groupe »), « Lu par N » sous son dernier message, « … est en train d'écrire », compositeur (émojis, réponse) ou raison
 * de la lecture seule. Relue à chaque signal `groups` ; marquée lue à l'ouverture.
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCheck, Clock3, Info, Loader2, Lock, RotateCcw, Users } from 'lucide-react';
import { Avatar, Callout, Skeleton, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { useLiveSignal } from '../../integration/live';
import { realtimeStatus } from '../../integration/realtime';
import { messageLimits, type MessageAttachment, type ReactionList, type ReplyPreview } from '../../integration/exchanges';
import {
  groupConversation, groupEventText, groupKindLabels, type GroupDetail, type GroupMessage, type GroupPage, type GroupSummary,
} from '../../integration/groups';
import { dayHeading, dayKey, formatClock } from '../pilot/learner-calendar';
import { notifyAttentionChanged } from './attention';
import { errorText, fullMoment, newClientId, PersonAvatar, plural, shortMoment } from './common';
import { excerptOf, jumpToMessage, ReplyQuote, RowTyping, rowTypingLabel, TypingIndicator, useTypingPeople, useTypingSender } from './MessageParts';
import { MessageBubble, MessageComposer, toggledReactions, useQueuePerMessage, type BubbleMessage } from './ThreadView';
import { GroupInfo } from './GroupPanels';
import './exchanges.css';

const POLL = 20_000;

interface Pending { clientId: string; text: string; sentAt: string; failed: boolean; replyTo: ReplyPreview | null; attachments: MessageAttachment[] }

/** Image du groupe, ou ses initiales. */
export function GroupAvatar({ group, size = 40 }: { group: Pick<GroupSummary, 'id' | 'name' | 'photoUrl'>; size?: number }) {
  return <Avatar name={group.name} src={group.photoUrl ?? undefined} id={group.id} size={size} />;
}

function sorted(list: GroupMessage[]) {
  return [...list].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
}

export function GroupThread({ token, groupId, onBack, onChange, onLeft }: {
  token: string; groupId: string; onBack?: () => void; onChange?: (group: GroupSummary) => void; onLeft: () => void;
}) {
  const toast = useToast();
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState('');
  const [olderBusy, setOlderBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [replyTo, setReplyTo] = useState<BubbleMessage | null>(null);
  const [saving, setSaving] = useState<ReadonlySet<string>>(() => new Set());
  const oneAtATime = useQueuePerMessage();
  const [info, setInfo] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const loaded = useRef(false);
  const cursor = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  cursor.current = nextBefore;
  const group = detail?.group ?? null;
  const self = detail?.members.find((member) => member.me)?.id ?? null;

  const { typing, clear: clearTyping } = useTypingPeople(groupConversation(groupId), self);
  const sendTyping = useTypingSender(token, detail?.canWrite ? { groupId } : null);

  const publish = useCallback((next: GroupSummary) => onChangeRef.current?.(next), []);

  useLiveSignal(['groups'], () => setReload((count) => count + 1));
  useEffect(() => {
    let active = true;
    const load = () => Promise.all([
      requestApi<GroupDetail>(`/groups/${encodeURIComponent(groupId)}`, token),
      requestApi<GroupPage>(`/groups/${encodeURIComponent(groupId)}/messages?limit=${messageLimits.page}`, token),
    ]).then(([nextDetail, page]) => {
      if (!active) return;
      setError('');
      setDetail(nextDetail);
      publish(page.group);
      setMessages((current) => {
        const known = new Map(current.map((message) => [message.id, message]));
        for (const message of page.messages) known.set(message.id, message);
        return sorted([...known.values()]);
      });
      if (!loaded.current) { setNextBefore(page.nextBefore); loaded.current = true; }
    }, (failure: unknown) => { if (active && !loaded.current) setError(errorText(failure)); });
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && realtimeStatus() !== 'live') void load();
    }, POLL);
    return () => { active = false; window.clearInterval(timer); };
  }, [groupId, token, publish, reload]);

  const lastId = messages.at(-1)?.id;
  const unread = group?.unread ?? 0;
  useEffect(() => {
    if (!unread || !lastId) return;
    let active = true;
    requestApi<{ unread: number }>(`/groups/${encodeURIComponent(groupId)}/read`, token, { method: 'POST', body: { upTo: lastId } }).then((result) => {
      if (!active || !detail) return;
      const next = { ...detail.group, unread: result.unread };
      setDetail({ ...detail, group: next });
      publish(next);
      notifyAttentionChanged();
    }, () => undefined);
    return () => { active = false; };
  }, [unread, lastId, groupId, token, detail, publish]);

  const last = messages.at(-1);
  useEffect(() => { if (last?.authorId && !last.mine) clearTyping(last.authorId); }, [last, clearTyping]);

  useLayoutEffect(() => {
    const element = body.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  }, [messages.length, pending.length]);

  async function older(): Promise<boolean> {
    const before = cursor.current;
    if (!before) return false;
    setOlderBusy(true);
    const element = body.current;
    const fromBottom = element ? element.scrollHeight - element.scrollTop : 0;
    try {
      const page = await requestApi<GroupPage>(`/groups/${encodeURIComponent(groupId)}/messages?before=${encodeURIComponent(before)}&limit=${messageLimits.page}`, token);
      stick.current = false;
      setMessages((current) => sorted([...page.messages, ...current.filter((message) => !page.messages.some((item) => item.id === message.id))]));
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
    if (!await jumpToMessage(body.current, id, older)) toast('Ce message n’est plus disponible.', 'warning');
  }

  async function deliver(item: Pending) {
    stick.current = true;
    try {
      const message = await requestApi<GroupMessage>(`/groups/${encodeURIComponent(groupId)}/messages`, token, { method: 'POST',
        body: { text: item.text, clientId: item.clientId, ...(item.replyTo ? { replyTo: item.replyTo.id } : {}),
          ...(item.attachments.length ? { attachments: item.attachments.map((file) => file.id) } : {}) } });
      setPending((list) => list.filter((entry) => entry.clientId !== item.clientId));
      setMessages((current) => sorted([...current.filter((entry) => entry.id !== message.id), message]));
      notifyAttentionChanged();
      return true;
    } catch (failure) {
      setPending((list) => list.map((entry) => entry.clientId === item.clientId ? { ...entry, failed: true } : entry));
      toast(errorText(failure), 'warning');
      return true;
    }
  }

  function send(text: string, attachments: MessageAttachment[]) {
    const quoted = replyTo ? { id: replyTo.id, authorName: replyTo.authorName, preview: excerptOf(replyTo.text), deleted: false } : null;
    const item: Pending = { clientId: newClientId(), text, sentAt: new Date().toISOString(), failed: false, replyTo: quoted, attachments };
    setReplyTo(null);
    setPending((list) => [...list, item]);
    return deliver(item);
  }

  const patch = (id: string, change: (message: GroupMessage) => GroupMessage) =>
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

  const photos = useMemo(() => new Map((detail?.members ?? []).map((member) => [member.id, member.photoUrl])), [detail]);
  const typingNames = useMemo(() => typing.map((id) => detail?.members.find((member) => member.id === id)?.name ?? 'Un membre'), [typing, detail]);
  const lastOwn = [...messages].reverse().find((message) => message.mine && message.kind === 'text' && !message.deleted);

  const days: { key: string; date: Date; items: GroupMessage[] }[] = [];
  for (const message of messages) {
    const date = new Date(message.sentAt);
    const key = dayKey(date);
    const current = days.at(-1);
    if (current?.key === key) current.items.push(message); else days.push({ key, date, items: [message] });
  }

  const title = group?.name ?? '';
  const subtitle = group ? `${plural(group.memberCount, 'membre')} · ${groupKindLabels[group.kind]}` : '';

  return (
    <section className="ex-thread ex-group" aria-label={group ? `Groupe ${title}` : 'Groupe'}>
      <header className="ex-thread-head">
        {onBack && <button type="button" className="icon-button ex-back" onClick={onBack} aria-label="Retour aux conversations"><ArrowLeft size={20} aria-hidden="true" /></button>}
        {group ? <GroupAvatar group={group} size={42} /> : <Skeleton width={42} height={42} radius={21} />}
        <div className="ex-thread-title">
          {group ? <><h2 translate="no">{title}</h2><p>{subtitle}</p></> : <><Skeleton width="40%" height={16} /><Skeleton width="28%" height={12} /></>}
        </div>
        {detail && (
          <button type="button" className="btn btn-ghost btn-sm ex-group-info" onClick={() => setInfo(true)} aria-haspopup="dialog" aria-label="Infos du groupe">
            <Info size={16} aria-hidden="true" /><span>Infos du groupe</span>
          </button>
        )}
      </header>
      <div className="ex-thread-body" ref={body} aria-live="polite" aria-busy={!detail && !error}
        onScroll={(event) => { const element = event.currentTarget; stick.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80; }}>
        {error ? (
          <div className="ex-thread-error" role="alert">
            <Callout tone="warning" title="Groupe indisponible"><p>{error}</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { loaded.current = false; setError(''); setReload((value) => value + 1); }}>
                <RotateCcw size={15} aria-hidden="true" /> Réessayer</button></Callout>
          </div>
        ) : !detail ? (
          <div className="ex-thread-skeleton" aria-hidden="true"><Skeleton width="62%" height={56} radius={16} /><Skeleton width="48%" height={44} radius={16} /></div>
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
                  if (message.kind === 'event') {
                    return (
                      <p key={message.id} className="ex-event" data-message-id={message.id}>
                        <span translate="no">{groupEventText(message, self)}</span>
                        <time dateTime={message.sentAt} title={fullMoment(message.sentAt)}>{formatClock(message.sentAt)}</time>
                      </p>
                    );
                  }
                  const previous = day.items[index - 1];
                  const grouped = Boolean(previous && previous.kind === 'text' && previous.authorId === message.authorId);
                  const name = message.authorName ?? 'Compte supprimé';
                  return (
                    <Fragment key={message.id}>
                      <MessageBubble token={token} own={message.mine} grouped={grouped} canWrite={detail.canWrite} reportKind="group_message"
                        saving={saving.has(message.id)} message={{ ...message, authorName: name }}
                        avatar={<PersonAvatar name={name} size={32} photoUrl={message.authorId ? photos.get(message.authorId) : null} />}
                        author={message.mine ? null : <span className="ex-msg-author" translate="no">{name}</span>}
                        onReact={(item, emoji) => void react(item, emoji)} onReply={(item) => setReplyTo(item)} onDelete={remove}
                        onJump={(id) => void jump(id)} />
                      {message === lastOwn && message.readBy > 0 && !pending.length && (
                        <p className="ex-seen" title={message.readers.join(', ')}>
                          <CheckCheck size={14} aria-hidden="true" /> {message.readBy >= (group?.memberCount ?? 0) - 1 ? 'Lu par tous' : `Lu par ${message.readBy}`}
                        </p>
                      )}
                    </Fragment>
                  );
                })}
              </section>
            ))}
            {pending.map((item) => (
              <article key={item.clientId} className={`ex-msg is-own is-pending${item.failed ? ' is-failed' : ''}`}>
                <div className="ex-msg-main">
                  <div className="ex-bubble">
                    {item.replyTo && <ReplyQuote reply={item.replyTo} />}
                    {item.text && <p translate="no">{item.text}</p>}
                    {item.attachments.map((file) => <span key={file.id} className="ex-file-pending" translate="no">{file.name}</span>)}
                    <span className="ex-msg-state">{item.failed ? <><AlertCircle size={13} aria-hidden="true" /> Non envoyé</> : <><Clock3 size={13} aria-hidden="true" /> Envoi…</>}</span>
                  </div>
                  {item.failed && (
                    <p className="ex-retry">
                      <button type="button" className="text-link" onClick={() => { setPending((list) => list.map((entry) => entry.clientId === item.clientId ? { ...entry, failed: false } : entry)); void deliver(item); }}>
                        <RotateCcw size={14} aria-hidden="true" /> Réessayer</button>
                      <button type="button" className="text-link" onClick={() => setPending((list) => list.filter((entry) => entry.clientId !== item.clientId))}>Annuler</button>
                    </p>
                  )}
                </div>
              </article>
            ))}
          </>
        )}
      </div>
      <div className="ex-thread-compose">
        {detail && (detail.canWrite ? (
          <>
            <TypingIndicator names={typingNames} />
            <MessageComposer label={`Écrire au groupe ${title}`} onSend={send} onTyping={sendTyping} placeholder="Écrire au groupe…" attachToken={token}
              replying={replyTo ? { authorName: replyTo.mine ? 'vous-même' : replyTo.authorName, preview: excerptOf(replyTo.text) } : null}
              onCancelReply={() => setReplyTo(null)} focusKey={replyTo?.id ?? null} />
          </>
        ) : (
          <div className="ex-readonly"><Lock size={15} aria-hidden="true" /><p>{detail.readOnlyReason ?? 'Ce groupe est en lecture seule.'}</p></div>
        ))}
      </div>
      {info && detail && (
        <GroupInfo token={token} detail={detail} onClose={() => setInfo(false)} onChange={(next) => { setDetail(next); publish(next.group); }}
          onLeft={() => { setInfo(false); onLeft(); }} />
      )}
    </section>
  );
}

/** Ligne d'un groupe dans la liste des conversations. */
/** Groupe dans la liste ; `typing` (EVO-145) : « Prénom écrit… » à la place de l'heure le temps du signal. */
export function GroupRow({ group, current, onOpen, preview, typing = null }: {
  group: GroupSummary; current: boolean; onOpen: () => void; preview: string; typing?: { count: number; name: string | null } | null;
}) {
  return (
    <li>
      <button type="button" className={`ex-row${group.unread ? ' is-unread' : ''}${group.closed ? ' is-closed' : ''}`} aria-pressed={current}
        onClick={onOpen} aria-label={`Groupe ${group.name}${group.unread ? `, ${plural(group.unread, 'message non lu', 'messages non lus')}` : ''}${typing ? `, ${rowTypingLabel(typing)}` : ''}`}>
        <span className="ex-row-avatar"><GroupAvatar group={group} size={44} />{group.unread > 0 && <i aria-hidden="true" />}</span>
        <span className="ex-row-main">
          <span className="ex-row-top">
            <strong translate="no">{group.name}</strong>
            {typing ? <RowTyping group={typing} /> : group.lastMessage && <time dateTime={group.lastMessage.sentAt}>{shortMoment(group.lastMessage.sentAt)}</time>}
          </span>
          <small className="ex-row-role"><Users size={12} aria-hidden="true" /> {plural(group.memberCount, 'membre')}</small>
          <span className="ex-row-preview">
            <span translate="no">{preview}</span>
            {group.unread > 0 && <b className="ex-count" aria-hidden="true">{group.unread > 9 ? '9+' : group.unread}</b>}
          </span>
        </span>
      </button>
    </li>
  );
}
