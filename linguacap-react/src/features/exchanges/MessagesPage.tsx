/**
 * Page « Messages » (/espace/messages, EVO-012) : liste des fils à gauche, fil à droite (à 390 px : la liste, puis le fil
 * en plein écran avec retour). Élève : ses fils ouverts (professeur, correcteur, équipe) et un fil par suiveur (EVO-022).
 * Suiveur : un fil par élève suivi. Professeur, correcteur et administration : boîte de réception (non-lus d'abord,
 * « Tous / Non lus », recherche par nom). Le fil choisi est dans l'adresse (`?fil=<élève>/<canal>`, ou
 * `?fil=<élève>/follower/<suiveur>` pour un fil élève–suiveur).
 * EVO-129 : groupes de discussion sous les fils (`?groupe=<id>`), « Nouveau groupe » (élèves et personnel enseignant ;
 * jamais l'administration ni un suiveur).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { HelpCircle, Inbox, MessagesSquare, RotateCcw, UsersRound } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, SearchField, Segmented, SkeletonCard, SplitView } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { useLive, useLiveTick } from '../../integration/live';
import { realtimeStatus } from '../../integration/realtime';
import { parseThreadKey, sameThread, threadKeyOf, type Thread, type ThreadList, type ThreadRef } from '../../integration/exchanges';
import { relationLabels, relationOf, type FollowedList, type FollowerLinkList } from '../../integration/followers';
import { groupPreview, type GroupList, type GroupSummary } from '../../integration/groups';
import { GroupRow, GroupThread } from './GroupThread';
import { CreateGroup } from './GroupPanels';
import { useAttention } from './attention';
import { errorText, plural, shortMoment } from './common';
import { ThreadAvatar, ThreadView, threadPersonId, threadRole, type ThreadSide } from './ThreadView';
import { OnlineBadge } from '../presence/OnlineBadge';
import { threadTitlePending, TitlePendingMention, useMyTeacherTitle } from '../certificates/teacher-title';
import './exchanges.css';

type Side = ThreadSide;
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

/**
 * Lien de chaque suiveur (élève : « parent », « tuteur ou tutrice »…) ou de chaque élève suivi (suiveur), lu seulement
 * si un fil suiveur est affiché : il complète le sous-titre des fils (« Suiveur · parent »). Une erreur est sans effet.
 */
function useRelations(token: string, side: Side, needed: boolean) {
  const [relations, setRelations] = useState<Map<string, string>>(() => new Map());
  // EVO-080 : lien de suiveur créé, changé ou clos : relu en direct.
  const live = useLiveTick(['followers'], { enabled: needed && side !== 'staff' });
  useEffect(() => {
    if (!needed || side === 'staff') return;
    let active = true;
    const read = side === 'learner'
      ? requestApi<FollowerLinkList>('/me/followers', token).then((list) => (list.followers ?? [])
        .filter((link) => link.followerId).map((link) => [link.followerId as string, relationLabels[relationOf(link.relation)].short] as const))
      : requestApi<FollowedList>('/me/followed', token).then((list) => (list.learners ?? [])
        .map((item) => [item.learnerId, relationLabels[relationOf(item.relation)].short] as const));
    read.then((entries) => { if (active) setRelations(new Map(entries)); }, () => undefined);
    return () => { active = false; };
  }, [token, side, needed, live]);
  return (thread: Pick<Thread, 'channel' | 'learnerId' | 'followerId'>) => thread.channel !== 'follower' ? null
    : relations.get(side === 'learner' ? thread.followerId ?? '' : thread.learnerId) ?? null;
}

function ThreadRow({ thread, side, relation, current, onOpen, titlePending = false }: {
  thread: Thread; side: Side; relation: string | null; current: boolean; onOpen: () => void;
  /** EVO-142 : professeur référent de l'élève sans titre (« Professeur en attente de certificat »). */
  titlePending?: boolean;
}) {
  const last = thread.lastMessage;
  const own = last && (side === 'learner' ? last.authorRole === 'learner' : last.authorRole !== 'learner');
  const name = side === 'learner' ? thread.title : thread.learnerName;
  return (
    <li>
      <button type="button" className={`ex-row${thread.unread ? ' is-unread' : ''}${thread.channel === 'follower' && !thread.canWrite ? ' is-closed' : ''}`}
        aria-pressed={current} onClick={onOpen}
        aria-label={`${name}${thread.unread ? `, ${plural(thread.unread, 'message non lu', 'messages non lus')}` : ''}`}>
        <span className="ex-row-avatar"><ThreadAvatar thread={thread} side={side} size={44} />{thread.unread > 0 && <i aria-hidden="true" />}</span>
        <span className="ex-row-main">
          <span className="ex-row-top">
            <strong>{name}</strong>
            <OnlineBadge id={threadPersonId(thread, side)} />
            {last && <time dateTime={last.sentAt}>{shortMoment(last.sentAt)}</time>}
          </span>
          {(side !== 'staff' || thread.channel !== 'teacher') && <small className="ex-row-role">{threadRole(thread, side, relation)}</small>}
          {titlePending && <TitlePendingMention className="ex-row-title-pending" />}
          <span className="ex-row-preview">
            <span>{last ? <>{own && 'Vous : '}<span translate="no">{last.preview}</span></> : side === 'staff' ? 'Aucun message pour le moment' : 'Écrivez le premier message'}</span>
            {thread.unread > 0 && <b className="ex-count" aria-hidden="true">{thread.unread > 9 ? '9+' : thread.unread}</b>}
          </span>
        </span>
      </button>
    </li>
  );
}

const headings: Record<Side, { title: string; description: string; list: string; empty: string; placeholder: string }> = {
  learner: { title: 'Mes messages', description: 'Vos échanges avec votre professeur et l’équipe LinguaKlar.', list: 'Conversations',
    empty: 'Vos conversations apparaîtront ici.', placeholder: 'Vos échanges s’affichent ici.' },
  staff: { title: 'Messages', description: 'Les fils de vos élèves, les non-lus d’abord.', list: 'Boîte de réception',
    empty: 'Les conversations avec vos élèves apparaîtront ici.', placeholder: 'Les messages de vos élèves s’affichent ici, avec leur réponse et l’accusé de lecture.' },
  follower: { title: 'Messages', description: 'Un fil privé avec chaque élève que vous suivez.', list: 'Conversations',
    empty: 'Le fil avec un élève s’ouvre dès que vous suivez ses progrès.', placeholder: 'Choisissez un élève pour lui écrire.' },
};

/** `groups` : groupes de discussion (EVO-129) affichés ; faux pour l'administration et le suiveur. */
export function MessagesPage({ token, side, groups: withGroups = side !== 'follower' }: { token: string; side: Side; groups?: boolean }) {
  const [params, setParams] = useSearchParams();
  const compact = useCompact();
  const attention = useAttention();
  const unreadSignal = attention.count('messages');
  // Liste gardée (EVO-065) : affichée aussitôt au retour sur l'écran, relue à chaque signal de la messagerie.
  const live = useLive<Thread[]>('message-threads', () => requestApi<ThreadList>('/messages/threads', token).then((list) => list.threads),
    { kinds: ['messages', 'assignments', 'followers', 'accounts'] });
  // Le suiveur ne voit que ses fils (le service n'en sert pas d'autre ; garde de l'interface en plus).
  const threads = useMemo(() => live.data && (side === 'follower' ? live.data.filter((thread) => thread.channel === 'follower') : live.data),
    [live.data, side]);
  const failure = live.error ? errorText(live.error) : '';
  const { reload, mutate } = live;
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const selected = parseThreadKey(params.get('fil'));
  const selectedGroup = withGroups ? params.get('groupe') : null;
  const groupsLive = useLive<GroupSummary[]>(withGroups ? 'message-groups' : null,
    () => requestApi<GroupList>('/groups', token).then((list) => list.groups), { kinds: ['groups'] });
  const groupList = groupsLive.data ?? null;
  const [creating, setCreating] = useState(false);
  const hasFollowerThreads = Boolean(threads?.some((thread) => thread.channel === 'follower'));
  const relationOfThread = useRelations(token, side, hasFollowerThreads);
  // EVO-142 : la mention « Professeur en attente de certificat » suit le nom du professeur référent de l'élève.
  const teacherTitle = useMyTeacherTitle(token, side === 'learner');
  const text = headings[side];

  // Sans temps réel : liste relue quand le nombre de messages non lus change (nouveau message reçu).
  const seenSignal = useRef(unreadSignal);
  useEffect(() => {
    if (seenSignal.current === unreadSignal) return;
    seenSignal.current = unreadSignal;
    if (realtimeStatus() !== 'live') void reload();
  }, [unreadSignal, reload]);

  const open = useCallback((thread: ThreadRef | null, replace = false) => {
    setParams(thread ? { fil: threadKeyOf(thread) } : {}, { replace });
  }, [setParams]);
  const openGroup = useCallback((id: string | null, replace = false) => {
    setParams(id ? { groupe: id } : {}, { replace });
  }, [setParams]);

  // Lien « Discussion » d'une classe (EVO-120) : `?conversation=class:<id de la classe>` ouvre la conversation de groupe de
  // cette classe (groupe tenu par la classe, EVO-129) dès que la liste des groupes est lue.
  const classConversation = /^class:([0-9a-f-]{36})$/i.exec(params.get('conversation') ?? '')?.[1] ?? null;
  useEffect(() => {
    if (!classConversation || !groupList) return;
    const group = groupList.find((item) => item.kind === 'class' && item.refId === classConversation);
    if (group) setParams({ groupe: group.id }, { replace: true });
  }, [classConversation, groupList, setParams]);

  // Sur bureau, le premier fil s'ouvre d'emblée (non lus d'abord), sinon le premier groupe ; sur mobile, la liste d'abord.
  useEffect(() => {
    if (compact || selected || selectedGroup) return;
    if (threads?.length) open(threads[0], true);
    else if (threads && groupList?.length) openGroup(groupList[0].id, true);
  }, [compact, selected, selectedGroup, threads, groupList, open, openGroup]);

  const updateGroup = useCallback((next: GroupSummary) => {
    groupsLive.mutate((list) => (list ?? []).map((item) => item.id === next.id ? next : item));
  }, [groupsLive.mutate]);

  const update = useCallback((next: Thread) => {
    mutate((list) => (list ?? []).map((item) => sameThread(item, next) ? next : item));
  }, [mutate]);

  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return (threads ?? []).filter((thread) => (filter === 'all' || thread.unread > 0)
      && (!query || `${thread.learnerName} ${thread.title}`.toLocaleLowerCase('fr').includes(query)));
  }, [threads, filter, search]);
  const unread = (threads ?? []).reduce((sum, thread) => sum + thread.unread, 0)
    + (groupList ?? []).reduce((sum, group) => sum + group.unread, 0);
  const current = selected && threads?.find((thread) => sameThread(thread, selected));
  const shownGroups = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return (groupList ?? []).filter((group) => (filter === 'all' || group.unread > 0) && (!query || group.name.toLocaleLowerCase('fr').includes(query)));
  }, [groupList, filter, search]);

  const list = (
    <section className="kit-card is-flush ex-list" aria-labelledby="ex-list-title">
      <header className="ex-list-head">
        <div>
          <h2 id="ex-list-title">{text.list}</h2>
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
            <button type="button" className="btn btn-outline btn-sm" onClick={() => { void reload(); }}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout>
        </div>
      ) : !threads ? (
        <div className="ex-list-state"><SkeletonCard lines={4} label="Chargement des conversations…" /></div>
      ) : shown.length === 0 && !shownGroups.length ? (
        <div className="ex-list-empty">
          <span aria-hidden="true"><Inbox size={22} /></span>
          <strong>{filter === 'unread' ? 'Aucun message non lu' : search ? 'Aucun élève trouvé' : 'Aucune conversation'}</strong>
          <p>{filter === 'unread' ? 'Vous êtes à jour.' : search ? 'Vérifiez l’orthographe du nom.' : text.empty}</p>
        </div>
      ) : shown.length > 0 ? (
        <ul className="ex-rows lc-stagger" aria-label="Conversations">
          {shown.map((thread) => (
            <ThreadRow key={threadKeyOf(thread)} thread={thread} side={side} relation={relationOfThread(thread)}
              titlePending={threadTitlePending(thread, teacherTitle)}
              current={Boolean(selected && sameThread(thread, selected))} onOpen={() => open(thread)} />
          ))}
        </ul>
      ) : null}
      {withGroups && (
        <div className="ex-groups">
          <header className="ex-groups-head">
            <h3 id="ex-groups-title"><UsersRound size={16} aria-hidden="true" /> Groupes</h3>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setCreating(true)}>Nouveau groupe</button>
          </header>
          {groupList === null ? (groupsLive.error ? <p className="ex-muted ex-groups-empty">{errorText(groupsLive.error)}</p> : null)
            : shownGroups.length === 0 ? (
              <p className="ex-muted ex-groups-empty">{groupList.length ? 'Aucun groupe ne correspond.' : 'Réunissez votre professeur, vos élèves ou vos camarades dans une même conversation.'}</p>
            ) : (
              <ul className="ex-rows" aria-labelledby="ex-groups-title">
                {shownGroups.map((group) => (
                  <GroupRow key={group.id} group={group} current={selectedGroup === group.id} onOpen={() => openGroup(group.id)}
                    preview={groupPreview(group.lastMessage, null)} />
                ))}
              </ul>
            )}
        </div>
      )}
    </section>
  );

  const detail = selectedGroup ? (
    <GroupThread key={selectedGroup} token={token} groupId={selectedGroup} onBack={compact ? () => openGroup(null) : undefined}
      onChange={updateGroup} onLeft={() => { openGroup(null); void groupsLive.reload(); }} />
  ) : selected && (current || threads === null || side === 'staff') ? (
    <ThreadView key={threadKeyOf(selected)} token={token} learnerId={selected.learnerId} channel={selected.channel} followerId={selected.followerId ?? null}
      relation={relationOfThread({ channel: selected.channel, learnerId: selected.learnerId, followerId: selected.followerId ?? null })} side={side}
      onBack={compact ? () => open(null) : undefined} onChange={update} />
  ) : (
    <section className="kit-card ex-placeholder" aria-label="Aucune conversation ouverte">
      <span aria-hidden="true"><MessagesSquare size={28} /></span>
      <strong>{threads && !threads.length ? 'Pas encore de conversation' : 'Choisissez une conversation'}</strong>
      <p>{text.placeholder}</p>
    </section>
  );

  const description = side === 'learner' && hasFollowerThreads
    ? 'Vos échanges avec votre professeur, l’équipe LinguaKlar et vos suiveurs.' : text.description;
  return (
    <div className={`ex-page ex-messages-page${selected || selectedGroup ? ' has-thread' : ''}`}>
      <PageHeading title={text.title} description={description}
        action={side === 'learner' ? <Link className="btn btn-outline" to="/espace/questions"><HelpCircle size={17} aria-hidden="true" /> Mes questions sur le cours</Link> : undefined} />
      <SplitView hasDetail={Boolean(selected || selectedGroup)} list={list} detail={detail} />
      {creating && (
        <CreateGroup token={token} staff={side === 'staff'} onClose={() => setCreating(false)}
          onCreated={(created) => { setCreating(false); groupsLive.mutate((list) => [created.group, ...(list ?? []).filter((item) => item.id !== created.group.id)]); openGroup(created.group.id); }} />
      )}
    </div>
  );
}
