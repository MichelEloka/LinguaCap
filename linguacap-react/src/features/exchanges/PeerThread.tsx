/**
 * Conversation avec un camarade de l'école (EVO-100), dans l'onglet « Personnes » des messages depuis EVO-145
 * (`/espace/messages?onglet=personnes&eleve=<camarade>`) : mêmes bulles, séparateurs de jour, « Lu », émojis et
 * « … est en train d'écrire » que les autres fils ; ni réaction, ni réponse citée, ni pièce jointe, ni suppression (le
 * service ne les connaît pas pour ces messages). Signalement d'un message du camarade. Une conversation dont l'écriture
 * n'est plus permise (réglage de l'école, camarade parti) reste lisible.
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCheck, Loader2, Lock, MessageCircle, RotateCcw, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Callout, Skeleton, useToast } from '../../design/kit';
import { classmateHref } from '../../integration/classmates';
import { useLive } from '../../integration/live';
import {
  fetchPeerMessages, markPeerThreadRead, sendPeerMessage, type PeerMessage, type PeerPage, type PeerThread,
} from '../../integration/schools';
import { dayHeading, dayKey } from '../pilot/learner-calendar';
import { OnlineBadge } from '../presence/OnlineBadge';
import { notifyAttentionChanged } from './attention';
import { errorText, firstNameOf, newClientId, PersonAvatar } from './common';
import { TypingIndicator, useTypingPeople, useTypingSender } from './MessageParts';
import { MessageBubble, MessageComposer } from './ThreadView';
import './exchanges.css';

const noop = () => undefined;
const sorted = (list: PeerMessage[]) => [...list].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));

export function PeerThreadView({ token, learnerId, schoolName, self, onBack, onChange }: {
  token: string; learnerId: string; schoolName: string | null; self: string | null; onBack?: () => void;
  /** Conversation lue ou message envoyé : la liste se relit. */
  onChange?: (thread: PeerThread) => void;
}) {
  const toast = useToast();
  const live = useLive<PeerPage>(`peers:messages:${learnerId}`, () => fetchPeerMessages(token, learnerId), { kinds: ['peers'] });
  const page = live.data;
  const [older, setOlder] = useState<PeerMessage[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [olderBusy, setOlderBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const thread = page?.thread ?? null;
  const known = new Set((page?.messages ?? []).map((message) => message.id));
  const messages = sorted([...older.filter((message) => !known.has(message.id)), ...(page?.messages ?? [])]);
  const nextBefore = cursor === undefined ? page?.nextBefore ?? null : cursor;
  const conversation = `peer:${learnerId}`;
  const { typing, clear } = useTypingPeople(conversation, self);
  const sendTyping = useTypingSender(token, thread?.canWrite ? { peerId: learnerId } : null);

  // Lu jusqu'au dernier message du camarade, dès que la conversation est affichée. La liste reçoit la réponse même si l'on a
  // déjà ouvert une autre conversation (la ligne ne doit plus afficher « non lu ») ; la vue, elle, ne se met à jour que si
  // elle montre encore ce camarade.
  const lastFromOther = [...messages].reverse().find((message) => !message.mine);
  const unread = thread?.unread ?? 0;
  useEffect(() => {
    if (!lastFromOther || !unread || !thread) return;
    let active = true;
    markPeerThreadRead(token, learnerId, lastFromOther.id).then((left) => {
      if (active) live.mutate((current) => (current ? { ...current, thread: { ...current.thread, unread: left } } : current as unknown as PeerPage));
      onChangeRef.current?.({ ...thread, unread: left });
      notifyAttentionChanged();
    }, () => undefined);
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, learnerId, lastFromOther?.id, unread]);

  // Un message reçu efface la mention « en train d'écrire ».
  useEffect(() => { if (lastFromOther) clear(learnerId); }, [lastFromOther?.id, learnerId, clear]);

  useLayoutEffect(() => {
    const element = body.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  }, [messages.length]);

  const send = useCallback(async (text: string) => {
    stick.current = true;
    try {
      const sent = await sendPeerMessage(token, learnerId, text, newClientId());
      live.mutate((current) => (current ? { ...current, messages: [...current.messages.filter((item) => item.id !== sent.id), sent] } : current as unknown as PeerPage));
      if (thread) onChangeRef.current?.({ ...thread, lastMessage: { id: sent.id, mine: true, preview: sent.text.slice(0, 140), sentAt: sent.sentAt } });
      notifyAttentionChanged();
      return true;
    } catch (failure) {
      toast(errorText(failure), 'warning');
      return false;
    }
  }, [token, learnerId, live, thread, toast]);

  async function loadOlder() {
    if (!nextBefore) return;
    setOlderBusy(true);
    const element = body.current;
    const fromBottom = element ? element.scrollHeight - element.scrollTop : 0;
    try {
      const previous = await fetchPeerMessages(token, learnerId, nextBefore);
      stick.current = false;
      setOlder((current) => [...previous.messages, ...current]);
      setCursor(previous.nextBefore);
      requestAnimationFrame(() => { if (element) element.scrollTop = element.scrollHeight - fromBottom; });
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setOlderBusy(false);
    }
  }

  const name = thread?.name ?? '';
  const first = firstNameOf(name);
  const lastMine = [...messages].reverse().find((message) => message.mine);
  const days: { key: string; date: Date; items: PeerMessage[] }[] = [];
  for (const message of messages) {
    const date = new Date(message.sentAt);
    const key = dayKey(date);
    const last = days.at(-1);
    if (last?.key === key) last.items.push(message); else days.push({ key, date, items: [message] });
  }

  return (
    <section className="ex-thread" aria-label={thread ? `Conversation avec ${name}` : 'Conversation'}>
      <header className="ex-thread-head">
        {onBack && (
          <button type="button" className="icon-button ex-back" onClick={onBack} aria-label="Retour aux conversations"><ArrowLeft size={20} aria-hidden="true" /></button>
        )}
        {thread ? <PersonAvatar name={name} photoUrl={thread.photoUrl} id={thread.learnerId} size={42} /> : <Skeleton width={42} height={42} radius={21} />}
        <div className="ex-thread-title">
          {thread ? <><h2 translate="no">{name}</h2><p>{schoolName ? <>Camarade · <span translate="no">{schoolName}</span></> : 'Camarade de votre école'} <OnlineBadge id={thread.learnerId} /></p></>
            : <><Skeleton width="40%" height={16} /><Skeleton width="28%" height={12} /></>}
        </div>
        {/* EVO-151 : profil du camarade (progression, meilleurs scores, bilan des défis, « Défier »). */}
        {thread && (
          <Link className="btn btn-ghost btn-sm ex-peer-profile" to={classmateHref(thread.learnerId)} aria-label={`Voir le profil de ${name}`}>
            <UserRound size={16} aria-hidden="true" /><span>Voir son profil</span>
          </Link>
        )}
      </header>
      <div className="ex-thread-body" ref={body} aria-live="polite" aria-busy={live.loading}
        onScroll={(event) => { const element = event.currentTarget; stick.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80; }}>
        {!page && live.error ? (
          <div className="ex-thread-error" role="alert">
            <Callout tone="warning" title="Conversation indisponible"><p>{errorText(live.error)}</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => { void live.reload(); }}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button></Callout>
          </div>
        ) : !page ? (
          <div className="ex-thread-skeleton" aria-hidden="true">
            <Skeleton width="62%" height={56} radius={16} /><span className="is-own"><Skeleton width="48%" height={44} radius={16} /></span><Skeleton width="56%" height={64} radius={16} />
          </div>
        ) : messages.length === 0 ? (
          <div className="ex-thread-empty">
            <span className="ex-thread-empty-icon" aria-hidden="true"><MessageCircle size={24} /></span>
            <strong>{`Écrivez à ${first}`}</strong>
            <p>Une question sur un exercice, un conseil, une bonne nouvelle : seuls vous deux lisez cette conversation.</p>
          </div>
        ) : (
          <>
            {nextBefore && (
              <button type="button" className="btn btn-ghost btn-sm ex-older" onClick={() => void loadOlder()} disabled={olderBusy}>
                {olderBusy ? <Loader2 size={15} className="ex-spin" aria-hidden="true" /> : null} Afficher les messages précédents
              </button>
            )}
            {days.map((day) => (
              <section key={day.key} className="ex-day" aria-label={dayHeading(day.date)}>
                <p className="ex-day-label"><span>{dayHeading(day.date)}</span></p>
                {day.items.map((message, index) => {
                  const previous = day.items[index - 1];
                  const grouped = Boolean(previous && previous.mine === message.mine);
                  return (
                    <Fragment key={message.id}>
                      <MessageBubble token={token} own={message.mine} grouped={grouped} canWrite={false} deletable={false} reportKind="peer_message"
                        message={{ id: message.id, authorName: message.authorName, text: message.text, sentAt: message.sentAt, mine: message.mine, hidden: message.hidden }}
                        avatar={<PersonAvatar name={name} photoUrl={thread?.photoUrl} size={32} />}
                        onReact={noop} onReply={noop} onDelete={async () => undefined} onJump={noop} />
                      {message === lastMine && message.readByOther && <p className="ex-seen"><CheckCheck size={14} aria-hidden="true" /> Lu</p>}
                    </Fragment>
                  );
                })}
              </section>
            ))}
          </>
        )}
      </div>
      <div className="ex-thread-compose">
        {thread && (thread.canWrite ? (
          <>
            <TypingIndicator names={typing.length ? [name] : []} />
            <MessageComposer label={`Écrire à ${name}`} onSend={(text) => send(text)} onTyping={sendTyping}
              placeholder={`Écrire à ${first}…`} note="Conversation privée entre camarades de l’école" />
          </>
        ) : (
          <div className="ex-readonly"><Lock size={15} aria-hidden="true" /><p>{thread.readOnlyReason ?? 'Vous ne pouvez plus écrire dans cette conversation.'}</p></div>
        ))}
      </div>
    </section>
  );
}
