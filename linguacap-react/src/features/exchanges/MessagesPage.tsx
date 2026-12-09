/**
 * Page « Messages » (/espace/messages, EVO-012) : liste des fils à gauche, fil à droite (à 390 px : la liste, puis le fil
 * en plein écran avec retour). Élève : ses fils ouverts (professeur, correcteur, équipe). Professeur, correcteur et
 * administration : boîte de réception (non-lus d'abord, « Tous / Non lus », recherche par nom). Le fil choisi est dans
 * l'adresse (`?fil=<élève>/<canal>`).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { HelpCircle, Inbox, MessagesSquare, RotateCcw } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, SearchField, Segmented, SkeletonCard, SplitView } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { parseThreadKey, threadKey, type Thread, type ThreadList } from '../../integration/exchanges';
import { useAttention } from './attention';
import { errorText, plural, shortMoment } from './common';
import { ThreadAvatar, ThreadView, threadRole } from './ThreadView';
import './exchanges.css';

type Side = 'learner' | 'staff';
type Filter = 'all' | 'unread';

const compactQuery = '(max-width: 980px)';

function useCompact() {
  const [compact, setCompact] = useState(() => window.matchMedia(compactQuery).matches);
  useEffect(() => {
    const media = window.matchMedia(compactQuery);
    const change = () => setCompact(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return compact;
}

function ThreadRow({ thread, side, current, onOpen }: { thread: Thread; side: Side; current: boolean; onOpen: () => void }) {
  const last = thread.lastMessage;
  const own = last && (side === 'learner' ? last.authorRole === 'learner' : last.authorRole !== 'learner');
  const name = side === 'staff' ? thread.learnerName : thread.title;
  return (
    <li>
      <button type="button" className={`ex-row${thread.unread ? ' is-unread' : ''}`} aria-pressed={current} onClick={onOpen}
        aria-label={`${name}${thread.unread ? `, ${plural(thread.unread, 'message non lu', 'messages non lus')}` : ''}`}>
        <span className="ex-row-avatar"><ThreadAvatar thread={thread} side={side} size={44} />{thread.unread > 0 && <i aria-hidden="true" />}</span>
        <span className="ex-row-main">
          <span className="ex-row-top">
            <strong>{name}</strong>
            {last && <time dateTime={last.sentAt}>{shortMoment(last.sentAt)}</time>}
          </span>
          {(side === 'learner' || thread.channel !== 'teacher') && <small className="ex-row-role">{threadRole(thread, side)}</small>}
          <span className="ex-row-preview">
            <span>{last ? `${own ? 'Vous : ' : ''}${last.preview}` : side === 'staff' ? 'Aucun message pour le moment' : 'Écrivez le premier message'}</span>
            {thread.unread > 0 && <b className="ex-count" aria-hidden="true">{thread.unread > 9 ? '9+' : thread.unread}</b>}
          </span>
        </span>
      </button>
    </li>
  );
}

export function MessagesPage({ token, side }: { token: string; side: Side }) {
  const [params, setParams] = useSearchParams();
  const compact = useCompact();
  const attention = useAttention();
  const unreadSignal = attention.count('messages');
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [failure, setFailure] = useState('');
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const selected = parseThreadKey(params.get('fil'));

  // Liste relue au chargement et quand le nombre de messages non lus change (nouveau message reçu).
  useEffect(() => {
    let active = true;
    requestApi<ThreadList>('/messages/threads', token).then((list) => {
      if (!active) return;
      setFailure('');
      setThreads(list.threads);
    }, (error: unknown) => { if (active) setFailure(errorText(error)); });
    return () => { active = false; };
  }, [token, reload, unreadSignal]);

  const open = useCallback((thread: Pick<Thread, 'learnerId' | 'channel'> | null, replace = false) => {
    setParams(thread ? { fil: threadKey(thread.learnerId, thread.channel) } : {}, { replace });
  }, [setParams]);

  // Sur bureau, le premier fil s'ouvre d'emblée (non lus d'abord) ; sur mobile, la liste d'abord.
  useEffect(() => {
    if (compact || selected || !threads?.length) return;
    open(threads[0], true);
  }, [compact, selected, threads, open]);

  const update = useCallback((next: Thread) => {
    setThreads((list) => list && list.map((item) => item.learnerId === next.learnerId && item.channel === next.channel ? next : item));
  }, []);

  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return (threads ?? []).filter((thread) => (filter === 'all' || thread.unread > 0)
      && (!query || `${thread.learnerName} ${thread.title}`.toLocaleLowerCase('fr').includes(query)));
  }, [threads, filter, search]);
  const unread = (threads ?? []).reduce((sum, thread) => sum + thread.unread, 0);
  const current = selected && threads?.find((thread) => thread.learnerId === selected.learnerId && thread.channel === selected.channel);

  const list = (
    <section className="kit-card is-flush ex-list" aria-labelledby="ex-list-title">
      <header className="ex-list-head">
        <div>
          <h2 id="ex-list-title">{side === 'staff' ? 'Boîte de réception' : 'Conversations'}</h2>
          <p>{threads ? unread ? plural(unread, 'message non lu', 'messages non lus') : 'Tout est lu' : 'Chargement…'}</p>
        </div>
        <MessagesSquare size={20} aria-hidden="true" />
      </header>
      {side === 'staff' && (
        <div className="ex-list-tools">
          <Segmented<Filter> label="Filtrer les conversations" value={filter} onChange={setFilter}
            options={[{ value: 'all', label: 'Tous' }, { value: 'unread', label: unread ? `Non lus (${unread})` : 'Non lus' }]} />
          <SearchField label="Rechercher un élève" placeholder="Rechercher un élève" value={search} onChange={setSearch} />
        </div>
      )}
      {failure && !threads ? (
        <div className="ex-list-state" role="alert">
          <Callout tone="warning" title="Messages indisponibles"><p>{failure}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout>
        </div>
      ) : !threads ? (
        <div className="ex-list-state"><SkeletonCard lines={4} label="Chargement des conversations…" /></div>
      ) : shown.length === 0 ? (
        <div className="ex-list-empty">
          <span aria-hidden="true"><Inbox size={22} /></span>
          <strong>{filter === 'unread' ? 'Aucun message non lu' : search ? 'Aucun élève trouvé' : 'Aucune conversation'}</strong>
          <p>{filter === 'unread' ? 'Vous êtes à jour.' : search ? 'Vérifiez l’orthographe du nom.'
            : side === 'staff' ? 'Les conversations avec vos élèves apparaîtront ici.' : 'Vos conversations apparaîtront ici.'}</p>
        </div>
      ) : (
        <ul className="ex-rows lc-stagger" aria-label="Conversations">
          {shown.map((thread) => (
            <ThreadRow key={threadKey(thread.learnerId, thread.channel)} thread={thread} side={side}
              current={Boolean(selected && thread.learnerId === selected.learnerId && thread.channel === selected.channel)}
              onOpen={() => open(thread)} />
          ))}
        </ul>
      )}
    </section>
  );

  const detail = selected && (current || threads === null || side === 'staff') ? (
    <ThreadView key={threadKey(selected.learnerId, selected.channel)} token={token} learnerId={selected.learnerId} channel={selected.channel} side={side}
      onBack={compact ? () => open(null) : undefined} onChange={update} />
  ) : (
    <section className="kit-card ex-placeholder" aria-label="Aucune conversation ouverte">
      <span aria-hidden="true"><MessagesSquare size={28} /></span>
      <strong>{threads && !threads.length ? 'Pas encore de conversation' : 'Choisissez une conversation'}</strong>
      <p>{side === 'staff' ? 'Les messages de vos élèves s’affichent ici, avec leur réponse et l’accusé de lecture.' : 'Vos échanges s’affichent ici.'}</p>
    </section>
  );

  return (
    <div className={`ex-page ex-messages-page${selected ? ' has-thread' : ''}`}>
      <PageHeading title={side === 'staff' ? 'Messages' : 'Mes messages'}
        description={side === 'staff' ? 'Les fils de vos élèves, les non-lus d’abord.' : 'Vos échanges avec votre professeur et l’équipe LinguaCap.'}
        action={side === 'learner' ? <Link className="btn btn-outline" to="/espace/questions"><HelpCircle size={17} aria-hidden="true" /> Mes questions sur le cours</Link> : undefined} />
      <SplitView hasDetail={Boolean(selected)} list={list} detail={detail} />
    </div>
  );
}
