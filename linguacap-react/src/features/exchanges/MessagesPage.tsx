/**
 * Page « Messages » (/espace/messages, EVO-012), en trois onglets depuis EVO-145 (`?onglet=personnes|groupes|ecole`) :
 * - « Personnes » : les fils à deux. Élève : professeur, correcteur, l'équipe LinguaKlar, suiveurs (EVO-022) et camarades
 *   de l'école (`?eleve=<camarade>`, ancien onglet « Messages » de « Mon école »). Professeur, correcteur : leurs élèves ;
 *   suiveur : les élèves suivis ; administration : les conversations « L'équipe LinguaKlar » de tous les comptes et
 *   « Nouveau message » (droit « Écrire aux utilisateurs », EVO-144). Professeur, équipe et suiveur y retrouvent leur
 *   propre conversation avec l'équipe. Le fil choisi est dans l'adresse (`?fil=<titulaire>/<canal>`, ou
 *   `?fil=<élève>/follower/<suiveur>`).
 * - « Groupes » : groupes de discussion et conversations de classe (`?groupe=<id>`, `?conversation=class:<id>`, EVO-129),
 *   « Nouveau groupe » (élèves et personnel enseignant ; jamais l'administration ni un suiveur).
 * - « École » : le fil de l'école (membres d'une école au fil ouvert ; absent sinon), lu en l'ouvrant.
 * Recherche, « Tous / Non lus » et non-lus par onglet ; sans onglet demandé, celui qui a des non-lus (Personnes, puis
 * Groupes, puis École), sinon Personnes. À droite d'une conversation, « … est en train d'écrire » (« Prénom écrit… »
 * dans un groupe) remplace l'heure le temps du signal. Liste à gauche, conversation à droite ; jusqu'à 980 px, la liste
 * puis la conversation en plein écran avec retour.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { HelpCircle, Inbox, Megaphone, MessagesSquare, PenSquare, RotateCcw, UserRound, UsersRound } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, SearchField, Segmented, SkeletonCard, SplitView, TabPanel, Tabs, type TabItem } from '../../design/kit';
import { requestApi, tokenOwner, type Profile } from '../../integration/api';
import { hasRight } from '../../integration/admin-rights';
import { useLive, useLiveTick } from '../../integration/live';
import { realtimeStatus } from '../../integration/realtime';
import {
  ownerAuthored, ownTeamThread, parseThreadKey, sameThread, teamThreadLink, threadKeyOf, type Thread, type ThreadList, type ThreadRef,
} from '../../integration/exchanges';
import { relationLabels, relationOf, type FollowedList, type FollowerLinkList } from '../../integration/followers';
import { groupPreview, type GroupDetail, type GroupList, type GroupSummary } from '../../integration/groups';
import { fetchMySchool, fetchPeerThreads, fetchWall, type PeerThread, type SchoolDetail, type WallPage } from '../../integration/schools';
import { GroupRow, GroupThread } from './GroupThread';
import { CreateGroup } from './GroupPanels';
import { useAttention } from './attention';
import { errorText, PersonAvatar, plural, shortMoment } from './common';
import { RowTyping, useTypingByConversation } from './MessageParts';
import { PeerThreadView } from './PeerThread';
import { TeamMessageDialog } from './TeamMessageDialog';
import { ThreadAvatar, ThreadView, threadPersonId, threadRole, type ThreadSide } from './ThreadView';
import { OnlineBadge } from '../presence/OnlineBadge';
import { threadTitlePending, TitlePendingMention, useMyTeacherTitle } from '../certificates/teacher-title';
import { WallPanel } from '../school/school-wall';
import '../school/school.css';
import './exchanges.css';

type Side = ThreadSide;
type Filter = 'all' | 'unread';
type TabId = 'personnes' | 'groupes' | 'ecole';
const tabIds: readonly TabId[] = ['personnes', 'groupes', 'ecole'];

const compactQuery = '(max-width: 980px)';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/**
 * Noms des membres des groupes où quelqu'un écrit (« Prénom écrit… ») : lus une fois par groupe, au premier signal.
 */
function useGroupNames(token: string, groupIds: readonly string[]) {
  const [names, setNames] = useState<ReadonlyMap<string, ReadonlyMap<string, string>>>(() => new Map());
  const asked = useRef(new Set<string>());
  const wanted = groupIds.join(',');
  useEffect(() => {
    for (const id of wanted ? wanted.split(',') : []) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      requestApi<GroupDetail>(`/groups/${encodeURIComponent(id)}`, token).then((detail) => {
        setNames((current) => new Map(current).set(id, new Map(detail.members.map((member) => [member.id, member.name]))));
      }, () => undefined);
    }
  }, [token, wanted]);
  return (groupId: string, userId: string) => names.get(groupId)?.get(userId) ?? null;
}

/** Côté d'où se lit un fil : sa propre conversation avec l'équipe se lit côté titulaire (EVO-144). */
const viewOf = (thread: Pick<Thread, 'channel' | 'counterpart'>, side: Side): Side => (side !== 'learner' && ownTeamThread(thread) ? 'learner' : side);

function ThreadRow({ thread, side, relation, current, onOpen, typing, titlePending = false }: {
  thread: Thread; side: Side; relation: string | null; current: boolean; onOpen: () => void; typing: boolean;
  /** EVO-142 : professeur référent de l'élève sans titre (« Professeur en attente de certificat »). */
  titlePending?: boolean;
}) {
  const view = viewOf(thread, side);
  const last = thread.lastMessage;
  const own = last && (view === 'learner' ? ownerAuthored(last.authorRole) : !ownerAuthored(last.authorRole));
  const name = view === 'learner' ? thread.title : thread.learnerName;
  return (
    <li>
      <button type="button" className={`ex-row${thread.unread ? ' is-unread' : ''}${thread.channel === 'follower' && !thread.canWrite ? ' is-closed' : ''}`}
        aria-pressed={current} onClick={onOpen}
        aria-label={`${name}${thread.unread ? `, ${plural(thread.unread, 'message non lu', 'messages non lus')}` : ''}${typing ? ', est en train d’écrire' : ''}`}>
        <span className="ex-row-avatar"><ThreadAvatar thread={thread} side={view} size={44} />{thread.unread > 0 && <i aria-hidden="true" />}</span>
        <span className="ex-row-main">
          <span className="ex-row-top">
            <strong>{name}</strong>
            {!typing && <OnlineBadge id={threadPersonId(thread, view)} />}
            {typing ? <RowTyping /> : last && <time dateTime={last.sentAt}>{shortMoment(last.sentAt)}</time>}
          </span>
          {(view !== 'staff' || thread.channel !== 'teacher') && <small className="ex-row-role">{threadRole(thread, view, relation)}</small>}
          {titlePending && <TitlePendingMention className="ex-row-title-pending" />}
          <span className="ex-row-preview">
            <span>{last ? <>{own && 'Vous : '}<span translate="no">{last.preview}</span></> : view === 'staff' ? 'Aucun message pour le moment' : 'Écrivez le premier message'}</span>
            {thread.unread > 0 && <b className="ex-count" aria-hidden="true">{thread.unread > 9 ? '9+' : thread.unread}</b>}
          </span>
        </span>
      </button>
    </li>
  );
}

/** Conversation avec un camarade de l'école (EVO-145, ancien onglet « Messages » de « Mon école »). */
function PeerRow({ peer, schoolName, current, onOpen, typing }: { peer: PeerThread; schoolName: string | null; current: boolean; onOpen: () => void; typing: boolean }) {
  const last = peer.lastMessage;
  return (
    <li>
      <button type="button" className={`ex-row${peer.unread ? ' is-unread' : ''}${!peer.canWrite ? ' is-closed' : ''}`} aria-pressed={current} onClick={onOpen}
        aria-label={`${peer.name}${peer.unread ? `, ${plural(peer.unread, 'message non lu', 'messages non lus')}` : ''}${typing ? ', est en train d’écrire' : ''}`}>
        <span className="ex-row-avatar"><PersonAvatar name={peer.name} photoUrl={peer.photoUrl} id={peer.learnerId} size={44} />{peer.unread > 0 && <i aria-hidden="true" />}</span>
        <span className="ex-row-main">
          <span className="ex-row-top">
            <strong translate="no">{peer.name}</strong>
            {!typing && <OnlineBadge id={peer.learnerId} />}
            {typing ? <RowTyping /> : last && <time dateTime={last.sentAt}>{shortMoment(last.sentAt)}</time>}
          </span>
          <small className="ex-row-role">{schoolName ? <>Camarade · <span translate="no">{schoolName}</span></> : 'Camarade de votre école'}</small>
          <span className="ex-row-preview">
            <span>{last ? <>{last.mine && 'Vous : '}<span translate="no">{last.preview}</span></> : 'Écrivez le premier message'}</span>
            {peer.unread > 0 && <b className="ex-count" aria-hidden="true">{peer.unread > 9 ? '9+' : peer.unread}</b>}
          </span>
        </span>
      </button>
    </li>
  );
}

type PersonItem =
  | { kind: 'thread'; key: string; thread: Thread; at: string; unread: number; search: string }
  | { kind: 'peer'; key: string; peer: PeerThread; at: string; unread: number; search: string };

const headings: Record<Side, { title: string; description: string; empty: string; placeholder: string }> = {
  learner: { title: 'Mes messages', description: 'Vos échanges avec votre professeur et l’équipe LinguaKlar.',
    empty: 'Vos conversations apparaîtront ici.', placeholder: 'Vos échanges s’affichent ici.' },
  staff: { title: 'Messages', description: 'Les fils de vos élèves, les non-lus d’abord.',
    empty: 'Les conversations avec vos élèves apparaîtront ici.', placeholder: 'Les messages de vos élèves s’affichent ici, avec leur réponse et l’accusé de lecture.' },
  follower: { title: 'Messages', description: 'Un fil privé avec chaque élève que vous suivez.',
    empty: 'Le fil avec un élève s’ouvre dès que vous suivez ses progrès.', placeholder: 'Choisissez un élève pour lui écrire.' },
};

/**
 * `groups` : groupes de discussion (EVO-129) affichés ; faux pour l'administration et le suiveur. `profile` : compte
 * connecté (école, droits, identifiant) ; sans lui, ni onglet « École » ni camarades.
 */
export function MessagesPage({ token, side, groups: withGroups = side !== 'follower', profile }: {
  token: string; side: Side; groups?: boolean; profile?: Pick<Profile, 'id' | 'role' | 'adminRank' | 'rights' | 'school'> | null;
}) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const compact = useCompact();
  const attention = useAttention();
  const unreadSignal = `${attention.count('messages')}/${attention.count('peers')}`;
  const self = profile?.id ?? tokenOwner(token);
  const admin = profile?.role === 'admin';
  const teamWriter = Boolean(admin && profile && hasRight(profile, 'messages.team'));
  // Liste gardée (EVO-065) : affichée aussitôt au retour sur l'écran, relue à chaque signal de la messagerie.
  const live = useLive<Thread[]>('message-threads', () => requestApi<ThreadList>('/messages/threads', token).then((list) => list.threads),
    { kinds: ['messages', 'assignments', 'followers', 'accounts'] });
  // Le suiveur ne voit que ses fils et sa conversation avec l'équipe (garde de l'interface en plus du service).
  const threads = useMemo(() => live.data && (side === 'follower' ? live.data.filter((thread) => thread.channel === 'follower' || ownTeamThread(thread)) : live.data),
    [live.data, side]);
  const failure = live.error ? errorText(live.error) : '';
  const { reload, mutate } = live;

  // École (EVO-145) : membre actif d'une école ; camarades pour l'élève, fil si l'école l'a ouvert.
  const schoolMember = Boolean(profile?.school && profile.school.status === 'active') && side !== 'follower' && !admin;
  const schoolLive = useLive<SchoolDetail | null>(schoolMember && profile ? `school:mine:${profile.id}` : null, () => fetchMySchool(token),
    { kinds: ['school', 'accounts'] });
  const school = schoolLive.data && schoolLive.data.me?.status === 'active' ? schoolLive.data : null;
  // Compte ou école encore en lecture : ni conversation ouverte d'office, ni lien `?eleve=` écarté entre-temps.
  const schoolPending = profile === undefined || (schoolMember && schoolLive.data === undefined && !schoolLive.error);
  const wallOn = Boolean(school?.settings?.wallEnabled);
  const peersOn = side === 'learner' && Boolean(school);
  const peersLive = useLive<PeerThread[]>(peersOn ? 'peers:threads' : null, () => fetchPeerThreads(token), { kinds: ['peers'] });
  const peers = peersOn ? peersLive.data ?? (peersLive.error ? [] : undefined) : [];
  const wallLive = useLive<WallPage>(wallOn && school ? `school:wall:${school.id}` : null, () => fetchWall(token, school?.id ?? ''), { kinds: ['school'] });
  const wallUnread = wallOn ? wallLive.data?.unread ?? 0 : 0;

  const groupsLive = useLive<GroupSummary[]>(withGroups ? 'message-groups' : null,
    () => requestApi<GroupList>('/groups', token).then((list) => list.groups), { kinds: ['groups'] });
  const groupList = withGroups ? groupsLive.data ?? (groupsLive.error ? null : undefined) : null;

  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [writing, setWriting] = useState(false);
  const selected = parseThreadKey(params.get('fil'));
  const peerParam = params.get('eleve');
  const selectedPeer = (peersOn || (side === 'learner' && schoolPending)) && peerParam && uuid.test(peerParam) ? peerParam : null;
  const selectedGroup = withGroups ? params.get('groupe') : null;
  const classConversation = /^class:([0-9a-f-]{36})$/i.exec(params.get('conversation') ?? '')?.[1] ?? null;
  const hasFollowerThreads = Boolean(threads?.some((thread) => thread.channel === 'follower'));
  const relationOfThread = useRelations(token, side, hasFollowerThreads);
  // EVO-142 : la mention « Professeur en attente de certificat » suit le nom du professeur référent de l'élève.
  const teacherTitle = useMyTeacherTitle(token, side === 'learner');
  const text = headings[side];
  const { typingIn, clearConversation } = useTypingByConversation(self);

  // Sans temps réel : liste relue quand le nombre de messages non lus change (nouveau message reçu).
  const seenSignal = useRef(unreadSignal);
  useEffect(() => {
    if (seenSignal.current === unreadSignal) return;
    seenSignal.current = unreadSignal;
    if (realtimeStatus() !== 'live') { void reload(); if (peersOn) void peersLive.reload(); }
  }, [unreadSignal, reload, peersOn, peersLive.reload]);

  // Conversations de l'onglet « Personnes » : fils et camarades, non lus d'abord, puis les plus récents.
  const items = useMemo<PersonItem[] | undefined>(() => {
    if (!threads) return undefined;
    const list: PersonItem[] = threads.map((thread) => ({
      kind: 'thread', key: threadKeyOf(thread), thread, at: thread.lastMessage?.sentAt ?? '', unread: thread.unread,
      search: `${thread.learnerName} ${thread.title}`.toLocaleLowerCase('fr'),
    }));
    for (const peer of peers ?? []) {
      list.push({ kind: 'peer', key: `peer:${peer.learnerId}`, peer, at: peer.lastMessage?.sentAt ?? '', unread: peer.unread, search: peer.name.toLocaleLowerCase('fr') });
    }
    // Non lus d'abord ; sinon l'ordre du service pour les fils (professeur, correcteur, équipe, suiveurs), puis les
    // camarades, les plus récents d'abord.
    return list.map((item, index) => ({ item, index })).sort((a, b) => Number(b.item.unread > 0) - Number(a.item.unread > 0)
      || (a.item.kind === 'peer' && b.item.kind === 'peer' ? b.item.at.localeCompare(a.item.at) : 0) || a.index - b.index)
      .map(({ item }) => item);
  }, [threads, peers]);

  // Un message reçu efface aussitôt la mention « en train d'écrire » de sa conversation.
  const lastSeen = useRef(new Map<string, string>());
  useEffect(() => {
    const signatures: [string, string][] = [
      ...(items ?? []).map((item) => [item.key, item.kind === 'thread' ? item.thread.lastMessage?.id ?? '' : item.peer.lastMessage?.id ?? ''] as [string, string]),
      ...(groupList ?? []).map((group) => [`group:${group.id}`, group.lastMessage?.sentAt ?? ''] as [string, string]),
    ];
    for (const [key, signature] of signatures) {
      const before = lastSeen.current.get(key);
      if (before !== undefined && before !== signature) clearConversation(key);
      lastSeen.current.set(key, signature);
    }
  }, [items, groupList, clearConversation]);

  const personUnread = (items ?? []).reduce((sum, item) => sum + item.unread, 0);
  const groupUnread = (groupList ?? []).reduce((sum, group) => sum + group.unread, 0);
  const available: TabId[] = ['personnes', ...(withGroups ? ['groupes' as const] : []), ...(wallOn || (schoolPending && params.get('onglet') === 'ecole') ? ['ecole' as const] : [])];

  // Onglet par défaut (sans onglet ni conversation dans l'adresse) : choisi une fois, quand les listes sont lues.
  const asked = params.get('onglet') as TabId | null;
  const explicit = asked && tabIds.includes(asked) && available.includes(asked) ? asked : null;
  const [defaultTab, setDefaultTab] = useState<TabId | null>(null);
  const ready = items !== undefined && peers !== undefined && (!withGroups || groupList !== undefined) && !schoolPending
    && (!wallOn || wallLive.data !== undefined || Boolean(wallLive.error));
  useEffect(() => {
    if (defaultTab || !ready) return;
    setDefaultTab(personUnread > 0 ? 'personnes' : groupUnread > 0 ? 'groupes' : wallUnread > 0 ? 'ecole' : 'personnes');
  }, [defaultTab, ready, personUnread, groupUnread, wallUnread]);
  const tab: TabId = explicit ?? (selected || selectedPeer ? 'personnes' : selectedGroup || classConversation ? 'groupes' : defaultTab ?? 'personnes');
  const tabResolved = Boolean(explicit || selected || selectedPeer || selectedGroup || classConversation || defaultTab);

  const go = useCallback((next: Record<string, string>, replace = false) => setParams(next, { replace }), [setParams]);
  const open = useCallback((thread: ThreadRef | null, replace = false) => {
    go(thread ? { onglet: 'personnes', fil: threadKeyOf(thread) } : { onglet: 'personnes' }, replace);
  }, [go]);
  const openPeer = useCallback((id: string | null, replace = false) => {
    go(id ? { onglet: 'personnes', eleve: id } : { onglet: 'personnes' }, replace);
  }, [go]);
  const openGroup = useCallback((id: string | null, replace = false) => {
    go(id ? { onglet: 'groupes', groupe: id } : { onglet: 'groupes' }, replace);
  }, [go]);
  const chooseTab = (id: string) => {
    setSearch('');
    setFilter('all');
    go({ onglet: id });
  };

  // Ouverture d'office (lien de classe, première conversation) : jamais par-dessus un choix fait entre-temps. Un clic sur un
  // onglet ou une conversation pendant la lecture des listes change l'adresse avant que l'effet de ce rendu ne passe ;
  // l'effet, qui voit encore l'ancienne adresse, la remplacerait. Le rendu suivant, sur la nouvelle adresse, décide.
  const addressMoved = useCallback(() => new URLSearchParams(window.location.search).toString() !== params.toString(), [params]);

  // Lien « Discussion » d'une classe (EVO-120) : `?conversation=class:<id de la classe>` ouvre la conversation de groupe de
  // cette classe (groupe tenu par la classe, EVO-129) dès que la liste des groupes est lue.
  useEffect(() => {
    if (!classConversation || !groupList || addressMoved()) return;
    const group = groupList.find((item) => item.kind === 'class' && item.refId === classConversation);
    if (group) openGroup(group.id, true);
  }, [classConversation, groupList, openGroup, addressMoved]);

  // Sur bureau, la première conversation de l'onglet s'ouvre d'emblée (non lus d'abord) ; sur mobile, la liste d'abord.
  useEffect(() => {
    if (compact || !tabResolved || !ready || addressMoved()) return;
    if (tab === 'personnes' && !selected && !selectedPeer && items?.length) {
      const first = items[0];
      if (first.kind === 'thread') open(first.thread, true); else openPeer(first.peer.learnerId, true);
    }
    if (tab === 'groupes' && !selectedGroup && !classConversation && groupList?.length) openGroup(groupList[0].id, true);
  }, [compact, tabResolved, ready, tab, selected, selectedPeer, selectedGroup, classConversation, items, groupList, open, openPeer, openGroup, addressMoved]);

  const updateGroup = useCallback((next: GroupSummary) => {
    groupsLive.mutate((list) => (list ?? []).map((item) => item.id === next.id ? next : item));
  }, [groupsLive.mutate]);
  const update = useCallback((next: Thread) => {
    mutate((list) => (list ?? []).map((item) => sameThread(item, next) ? next : item));
  }, [mutate]);
  const updatePeer = useCallback((next: PeerThread) => {
    peersLive.mutate((list) => {
      const current = list ?? [];
      return current.some((item) => item.learnerId === next.learnerId) ? current.map((item) => item.learnerId === next.learnerId ? next : item) : [next, ...current];
    });
  }, [peersLive.mutate]);

  const query = search.trim().toLocaleLowerCase('fr');
  const shownItems = useMemo(() => (items ?? []).filter((item) => (filter === 'all' || item.unread > 0) && (!query || item.search.includes(query))),
    [items, filter, query]);
  const shownGroups = useMemo(() => (groupList ?? []).filter((group) => (filter === 'all' || group.unread > 0)
    && (!query || group.name.toLocaleLowerCase('fr').includes(query))), [groupList, filter, query]);
  const current = selected && threads?.find((thread) => sameThread(thread, selected));
  const groupNames = useGroupNames(token, (groupList ?? []).filter((group) => typingIn(`group:${group.id}`).length).map((group) => group.id));

  const tabs: TabItem[] = [
    { id: 'personnes', label: 'Personnes', icon: <UserRound size={16} aria-hidden="true" />, count: personUnread || undefined },
    ...(available.includes('groupes') ? [{ id: 'groupes', label: 'Groupes', icon: <UsersRound size={16} aria-hidden="true" />, count: groupUnread || undefined }] : []),
    ...(available.includes('ecole') ? [{ id: 'ecole', label: 'École', icon: <Megaphone size={16} aria-hidden="true" />, count: wallUnread || undefined }] : []),
  ];
  const tabUnread = tab === 'groupes' ? groupUnread : personUnread;
  const searchLabel = tab === 'groupes' ? 'Rechercher un groupe' : 'Rechercher une personne';

  // Avec les onglets, la liste n'a pas de titre (l'onglet le donne) : son action rejoint la ligne du filtre.
  const withTabs = tabs.length > 1;
  const tools = (action?: ReactNode) => (
    <div className="ex-list-tools">
      <div className="ex-list-tools-row">
        <Segmented<Filter> label="Filtrer les conversations" value={filter} onChange={setFilter}
          options={[{ value: 'all', label: 'Tous' }, { value: 'unread', label: tabUnread ? `Non lus (${tabUnread})` : 'Non lus' }]} />
        {withTabs && action}
      </div>
      <SearchField label={searchLabel} placeholder={searchLabel} value={search} onChange={setSearch} />
    </div>
  );
  const writeAction = teamWriter
    ? <button type="button" className="btn btn-outline btn-sm" onClick={() => setWriting(true)}><PenSquare size={15} aria-hidden="true" /> Nouveau message</button>
    : null;
  const groupAction = <button type="button" className="btn btn-outline btn-sm" onClick={() => setCreating(true)}><UsersRound size={15} aria-hidden="true" /> Nouveau groupe</button>;
  const emptyList = (what: 'personnes' | 'groupes') => (
    <div className="ex-list-empty">
      <span aria-hidden="true">{what === 'groupes' ? <UsersRound size={22} /> : <Inbox size={22} />}</span>
      <strong>{filter === 'unread' ? 'Aucun message non lu' : query ? 'Aucune conversation trouvée' : what === 'groupes' ? 'Aucun groupe' : 'Aucune conversation'}</strong>
      <p>{filter === 'unread' ? 'Vous êtes à jour.' : query ? 'Vérifiez l’orthographe du nom.'
        : what === 'groupes' ? 'Réunissez votre professeur, vos élèves ou vos camarades dans une même conversation.' : text.empty}</p>
    </div>
  );

  const personList = (
    <section className="kit-card is-flush ex-list" {...(withTabs ? { 'aria-label': 'Liste des personnes' } : { 'aria-labelledby': 'ex-list-title' })}>
      {!withTabs && (
        <header className="ex-list-head">
          <div>
            <h2 id="ex-list-title">Conversations</h2>
            <p>{items ? personUnread ? plural(personUnread, 'message non lu', 'messages non lus') : 'Tout est lu' : 'Chargement…'}</p>
          </div>
          {writeAction ?? <MessagesSquare size={20} aria-hidden="true" />}
        </header>
      )}
      {tools(writeAction)}
      {failure && !threads ? (
        <div className="ex-list-state" role="alert">
          <Callout tone="warning" title="Messages indisponibles"><p>{failure}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => { void reload(); }}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout>
        </div>
      ) : !items ? (
        <div className="ex-list-state"><SkeletonCard lines={4} label="Chargement des conversations…" /></div>
      ) : shownItems.length === 0 ? emptyList('personnes') : (
        <ul className="ex-rows lc-stagger" aria-label="Conversations">
          {shownItems.map((item) => item.kind === 'thread' ? (
            <ThreadRow key={item.key} thread={item.thread} side={side} relation={relationOfThread(item.thread)}
              titlePending={threadTitlePending(item.thread, teacherTitle)} typing={typingIn(item.key).length > 0}
              current={Boolean(selected && sameThread(item.thread, selected))} onOpen={() => open(item.thread)} />
          ) : (
            <PeerRow key={item.key} peer={item.peer} schoolName={school?.name ?? null} current={selectedPeer === item.peer.learnerId}
              typing={typingIn(item.key).length > 0} onOpen={() => openPeer(item.peer.learnerId)} />
          ))}
        </ul>
      )}
    </section>
  );

  const groupListNode = (
    <section className="kit-card is-flush ex-list" aria-label="Liste des groupes">
      {tools(groupAction)}
      {groupList === null ? (
        <div className="ex-list-state" role="alert">
          <Callout tone="warning" title="Groupes indisponibles"><p>{errorText(groupsLive.error)}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => { void groupsLive.reload(); }}><RotateCcw size={15} aria-hidden="true" /> Réessayer</button>
          </Callout>
        </div>
      ) : groupList === undefined ? (
        <div className="ex-list-state"><SkeletonCard lines={4} label="Chargement des groupes…" /></div>
      ) : shownGroups.length === 0 ? emptyList('groupes') : (
        <ul className="ex-rows lc-stagger" aria-label="Groupes">
          {shownGroups.map((group) => {
            const typists = typingIn(`group:${group.id}`);
            return (
              <GroupRow key={group.id} group={group} current={selectedGroup === group.id} onOpen={() => openGroup(group.id)}
                preview={groupPreview(group.lastMessage, null)}
                typing={typists.length ? { count: typists.length, name: typists.length === 1 ? groupNames(group.id, typists[0]) : null } : null} />
            );
          })}
        </ul>
      )}
    </section>
  );

  const placeholder = (
    <section className="kit-card ex-placeholder" aria-label="Aucune conversation ouverte">
      <span aria-hidden="true"><MessagesSquare size={28} /></span>
      <strong>{tab === 'groupes' ? groupList && !groupList.length ? 'Pas encore de groupe' : 'Choisissez un groupe'
        : items && !items.length ? 'Pas encore de conversation' : 'Choisissez une conversation'}</strong>
      <p>{tab === 'groupes' ? 'Les messages du groupe choisi s’affichent ici.' : text.placeholder}</p>
    </section>
  );

  const personDetail = selectedPeer ? (
    <PeerThreadView key={`peer:${selectedPeer}`} token={token} learnerId={selectedPeer} schoolName={school?.name ?? null} self={self}
      onBack={compact ? () => openPeer(null) : undefined} onChange={updatePeer} />
  ) : selected && (current || threads === null || threads === undefined || side === 'staff' || selected.channel === 'team') ? (
    <ThreadView key={threadKeyOf(selected)} token={token} learnerId={selected.learnerId} channel={selected.channel} followerId={selected.followerId ?? null}
      relation={relationOfThread({ channel: selected.channel, learnerId: selected.learnerId, followerId: selected.followerId ?? null })} side={side}
      onBack={compact ? () => open(null) : undefined} onChange={update} />
  ) : placeholder;

  const groupDetail = selectedGroup ? (
    <GroupThread key={selectedGroup} token={token} groupId={selectedGroup} onBack={compact ? () => openGroup(null) : undefined}
      onChange={updateGroup} onLeft={() => { openGroup(null); void groupsLive.reload(); }} />
  ) : placeholder;

  const hasDetail = tab === 'personnes' ? Boolean(selected || selectedPeer) : tab === 'groupes' ? Boolean(selectedGroup) : false;
  const description = side === 'learner'
    ? school ? 'Vos échanges avec votre professeur, l’équipe LinguaKlar, vos camarades et vos groupes.'
      : hasFollowerThreads ? 'Vos échanges avec votre professeur, l’équipe LinguaKlar et vos suiveurs.' : text.description
    : side === 'follower' ? 'Un fil privé avec chaque élève que vous suivez, et l’équipe LinguaKlar.'
    : admin ? teamWriter ? 'Les conversations « L’équipe LinguaKlar » de tous les comptes, les non-lus d’abord.'
      : 'Les conversations « L’équipe LinguaKlar », en lecture : il faut le droit « Écrire aux utilisateurs » pour y répondre.'
    : school ? 'Vos élèves, l’équipe LinguaKlar, vos groupes et le fil de votre école.' : 'Vos élèves, l’équipe LinguaKlar et vos groupes, les non-lus d’abord.';

  return (
    <div className={`ex-page ex-messages-page${hasDetail ? ' has-thread' : ''}${tabs.length > 1 ? ' has-tabs' : ''}`}>
      <PageHeading title={text.title} description={description}
        action={side === 'learner' ? <Link className="btn btn-outline" to="/espace/questions"><HelpCircle size={17} aria-hidden="true" /> Mes questions sur le cours</Link> : undefined} />
      {tabs.length > 1 && <div className="ex-tabs"><Tabs tabs={tabs} value={tab} onChange={chooseTab} label="Conversations" idPrefix="ex" /></div>}
      {tabs.length > 1 ? (
        <TabPanel id={tab} idPrefix="ex">
          {tab === 'ecole' ? (
            <div className="ex-wall">
              {school ? <WallPanel token={token} school={school} /> : <SkeletonCard lines={4} label="Chargement du fil de l’école…" />}
            </div>
          ) : (
            <SplitView hasDetail={hasDetail} list={tab === 'groupes' ? groupListNode : personList} detail={tab === 'groupes' ? groupDetail : personDetail} />
          )}
        </TabPanel>
      ) : (
        <SplitView hasDetail={hasDetail} list={personList} detail={personDetail} />
      )}
      {creating && (
        <CreateGroup token={token} staff={side === 'staff'} onClose={() => setCreating(false)}
          onCreated={(created) => { setCreating(false); groupsLive.mutate((list) => [created.group, ...(list ?? []).filter((item) => item.id !== created.group.id)]); openGroup(created.group.id); }} />
      )}
      {writing && (
        <TeamMessageDialog token={token} onClose={() => setWriting(false)}
          onPick={(accountId) => { setWriting(false); navigate(teamThreadLink(accountId)); }} />
      )}
    </div>
  );
}
