/**
 * Messages entre élèves de l'école (EVO-100) : conversations, plus récentes d'abord, et fil d'une conversation, du plus
 * ancien au plus récent. Jamais pour un élève de moins de 15 ans (le service répond 409 avec un message clair) ; une
 * conversation dont l'écriture n'est plus permise (réglage de l'école, camarade parti…) reste lisible, en lecture seule.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ChevronLeft, MessagesSquare, Send } from 'lucide-react';
import { EmptyState } from '../../components/ui';
import { Avatar, Callout, SkeletonCard } from '../../design/kit';
import { useLive } from '../../integration/live';
import {
  fetchPeerMessages, fetchPeerThreads, markPeerThreadRead, sendPeerMessage, type PeerPage, type PeerThread, type SchoolDetail,
} from '../../integration/schools';
import { ModeratedText, ReportLink } from '../reports/ReportActions';
import { notifyAttentionChanged } from '../exchanges/attention';
import { errorText, newClientId, shortMoment } from '../exchanges/common';

const PEER_MAX = 2000;

function Conversation({ token, learnerId, onBack, onChanged }: { token: string; learnerId: string; onBack: () => void; onChanged: () => void }) {
  const live = useLive<PeerPage>(`peers:messages:${learnerId}`, () => fetchPeerMessages(token, learnerId), { kinds: ['peers'] });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clientId = useRef(newClientId());
  const end = useRef<HTMLLIElement>(null);
  const page = live.data;
  const lastFromOther = page ? [...page.messages].reverse().find((message) => !message.mine) : undefined;
  const unread = page?.thread.unread ?? 0;

  // Lu : jusqu'au dernier message du camarade, dès que la conversation est affichée.
  useEffect(() => {
    if (!lastFromOther || !unread) return;
    let active = true;
    markPeerThreadRead(token, learnerId, lastFromOther.id)
      .then(() => { if (active) { onChanged(); notifyAttentionChanged(); } })
      .catch(() => undefined);
    return () => { active = false; };
  }, [token, learnerId, lastFromOther?.id, unread, onChanged]);

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [page?.messages.length]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError('');
    try {
      const sent = await sendPeerMessage(token, learnerId, message, clientId.current);
      clientId.current = newClientId();
      setText('');
      live.mutate((current) => (current ? { ...current, messages: [...current.messages.filter((item) => item.id !== sent.id), sent] } : current as unknown as PeerPage));
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  function keys(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  if (live.loading) return <div className="sc-conversation"><SkeletonCard lines={4} label="Chargement de la conversation…" /></div>;
  if (!page) {
    return (
      <div className="sc-conversation">
        <div className="sc-conversation-empty"><Callout tone="warning">{live.error ? errorText(live.error) : 'Cette conversation est momentanément indisponible.'}</Callout></div>
      </div>
    );
  }
  const { thread } = page;
  return (
    <section className="sc-conversation" aria-label={`Conversation avec ${thread.name}`}>
      <header className="sc-conversation-head">
        <button type="button" className="icon-button sc-back" onClick={onBack} aria-label="Toutes les conversations"><ChevronLeft size={20} aria-hidden="true" /></button>
        <Avatar name={thread.name} src={thread.photoUrl} id={thread.learnerId} size={32} />
        <strong translate="no">{thread.name}</strong>
      </header>
      {page.messages.length ? (
        <ol className="sc-bubbles" aria-label="Messages">
          {page.messages.map((message) => (
            <li key={message.id} className={`sc-bubble${message.mine ? ' is-mine' : ''}`}>
              <div><ModeratedText text={message.text} hidden={message.hidden} /></div>
              <small>
                <time dateTime={message.sentAt}>{shortMoment(message.sentAt)}</time>
                {message.mine && message.readByOther && <> · Lu</>}
                {!message.mine && !message.hidden && (
                  <ReportLink token={token} target={{ kind: 'peer_message', peerMessageId: message.id, excerpt: message.text, authorName: message.authorName }}
                    description={`Signaler le message de ${message.authorName}`} />
                )}
              </small>
            </li>
          ))}
          <li ref={end} aria-hidden="true" />
        </ol>
      ) : <div className="sc-conversation-empty"><p>{`Écrivez le premier message à ${thread.name}.`}</p></div>}
      {thread.canWrite ? (
        <form className="sc-send" onSubmit={(event) => void send(event)}>
          <label className="sr-only" htmlFor="sc-peer-text">{`Message à ${thread.name}`}</label>
          <textarea id="sc-peer-text" value={text} maxLength={PEER_MAX} rows={1} placeholder="Votre message" onKeyDown={keys}
            onChange={(event) => setText(event.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()} aria-label="Envoyer le message"><Send size={17} aria-hidden="true" /></button>
        </form>
      ) : (
        <div className="sc-readonly"><Callout tone="info" title="Conversation en lecture seule">{thread.readOnlyReason ?? 'Vous ne pouvez plus écrire dans cette conversation.'}</Callout></div>
      )}
      {error && <div className="sc-readonly" role="alert"><Callout tone="warning">{error}</Callout></div>}
    </section>
  );
}

export function PeersPanel({ token, school, selected, onSelect }: {
  token: string; school: SchoolDetail; selected: string | null; onSelect: (learnerId: string | null) => void;
}) {
  const live = useLive<PeerThread[]>('peers:threads', () => fetchPeerThreads(token), { kinds: ['peers'] });
  const threads = live.data;
  const { reload } = live;
  const changed = useCallback(() => { void reload(); }, [reload]);

  if (live.loading) return <SkeletonCard lines={4} label="Chargement des messages…" />;
  if (!threads) {
    // Moins de 15 ans, pas d'école… : le message du service, tel quel.
    return <Callout tone="info" title="Messages entre élèves">{live.error ? errorText(live.error) : 'Les messages sont momentanément indisponibles.'}</Callout>;
  }
  const peersOff = school.settings?.peerMessages === false;
  if (!threads.length && !selected) {
    return (
      <div className="sc-stack">
        {peersOff && <Callout tone="info">Les messages entre élèves sont désactivés dans cette école.</Callout>}
        <EmptyState title="Aucune conversation" icon={<MessagesSquare size={26} />}
          description={peersOff ? 'Vos conversations passées apparaîtraient ici, en lecture seule.' : 'Écrivez à un camarade depuis l’onglet « Camarades ».'} />
      </div>
    );
  }
  return (
    <div className="sc-stack">
      {peersOff && <Callout tone="info">Les messages entre élèves sont désactivés dans cette école : vos conversations restent lisibles.</Callout>}
      <div className={`sc-peers${selected ? ' has-thread' : ''}`}>
        <ul className="sc-threads" aria-label="Conversations">
          {threads.map((thread) => (
            <li key={thread.learnerId}>
              <button type="button" className="sc-thread" aria-current={thread.learnerId === selected ? 'true' : undefined} onClick={() => onSelect(thread.learnerId)}>
                <Avatar name={thread.name} src={thread.photoUrl} id={thread.learnerId} size={36} />
                <span>
                  <strong translate="no">{thread.name}</strong>
                  <small>{thread.lastMessage?.mine && <>Vous : </>}<span translate="no">{thread.lastMessage?.preview ?? ''}</span></small>
                </span>
                {thread.unread > 0 && <b className="ws-badge">{thread.unread}<span className="sr-only"> non lus</span></b>}
              </button>
            </li>
          ))}
        </ul>
        {selected ? <Conversation key={selected} token={token} learnerId={selected} onBack={() => onSelect(null)} onChanged={changed} />
          : <div className="sc-conversation"><div className="sc-conversation-empty"><p>Choisissez une conversation.</p></div></div>}
      </div>
    </div>
  );
}
