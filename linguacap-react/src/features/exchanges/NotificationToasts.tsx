/**
 * Vignettes de notification (EVO-146) : ce qui arrive pendant qu'on se sert de LinguaKlar s'annonce dans une vignette,
 * en bas à droite sur ordinateur, en haut de l'écran sur téléphone (zone sûre respectée). Hors connexion, la notification
 * part sur l'appareil (Suivi, Pushes) : les deux ne se doublent pas.
 *
 * - Sources : les avis (`/notifications`, quand le nombre d'avis non lus augmente), les « À traiter » (hausse d'un compte
 *   du résumé) et les messages non lus (hausse des messages ou des messages de camarades : la conversation est relue
 *   dans `/messages/threads`, `/groups` et `/peers/threads`, sans le texte du message).
 * - Contenu : icône de la catégorie, titre, une ligne de texte, « Voir » (le lien de l'avis) et « Fermer ». Un clic ouvre
 *   le lien et marque l'avis lu.
 * - Durée : 6 secondes, en pause au survol ou au clavier ; « À traiter » et messages restent jusqu'à leur fermeture.
 * - Au plus 3 à l'écran : au-delà, une vignette « N nouvelles notifications » ouvre la cloche.
 * - Jamais pendant un écran concentré (focus.ts) : ce qui arrive est regroupé en une vignette à la sortie. Jamais pour
 *   un message dont la conversation est ouverte, ni pour un avis d'une catégorie masquée (le service ne le liste pas),
 *   ni pour les invitations qui ont leur bandeau (partie rapide, quiz LinguaKlar du niveau).
 * - Un seul onglet l'affiche : l'onglet visible, le premier qui la réclame (localStorage) ; un onglet masqué ne montre
 *   rien. Aucune prise du focus ; région annoncée poliment aux lecteurs d'écran ; jamais de publicité.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, type Location } from 'react-router-dom';
import { Bell, MessageCircle, UsersRound, X, type LucideIcon } from 'lucide-react';
import { requestApi, type AccountRole } from '../../integration/api';
import {
  notificationCategories, notificationCategory, schoolNoticeLabels, threadHref, threadKey,
  type NotificationPage, type NotificationSummary, type ThreadList,
} from '../../integration/exchanges';
import type { GroupList } from '../../integration/groups';
import { fetchPeerThreads } from '../../integration/schools';
import { notifyAttentionChanged, useAttention } from './attention';
import { focusLabels, useCurrentFocus, type FocusKind } from './focus';
import { shownOnScreen } from './on-screen';
import { useMediaQuery } from '../journey/motion';
import { noticeIconOf, openBell, ringBell, todoPresentation } from './NotificationBell';
import './toasts.css';

/** Durée d'une vignette qui part seule ; « À traiter » et messages restent jusqu'à leur fermeture. */
export const VIGNETTE_MS = 6_000;
const MAX_SHOWN = 3;
/** Téléphone : une seule vignette à la fois (la plus récente), les autres résumées dessous (« N autres notifications »). */
const PHONE_QUERY = '(max-width: 620px)';
/** Invitations qui ont déjà leur bandeau à l'écran (JoinPage.tsx). */
const BANNER_KINDS = new Set(['game_match_invite', 'game_duel_invite', 'game_linguaklar']);
/** Messages comptés à part (conversation relue) : jamais en vignette « À traiter ». */
const MESSAGE_TODOS = new Set(['messages', 'peers']);

type VignetteKind = 'avis' | 'todo' | 'message' | 'summary';
interface Vignette {
  /** Clé commune à tous les onglets (avis:…, todo:…, msg:…) : un seul l'affiche. */
  key: string;
  kind: VignetteKind;
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  body: string;
  /** null : ouvre la cloche. */
  link: string | null;
  sticky: boolean;
  avisId?: string;
  /** Conversation d'un message (pour ne rien montrer si elle est ouverte). */
  conversation?: Conversation;
  /** Vignette groupée : nombre de notifications qu'elle résume. */
  count?: number;
}
type Conversation = { kind: 'thread'; learnerId: string; key: string } | { kind: 'group'; id: string } | { kind: 'peer'; learnerId: string };

const accountEyebrows: Record<string, string> = {
  account: 'Compte', certificate: 'Certificat', teacher: 'Professeur', tester: 'Tests',
};
function eyebrowOf(kind: string) {
  const category = notificationCategory(kind);
  return schoolNoticeLabels[kind] ?? notificationCategories.find((item) => item.kind === category)?.label
    ?? accountEyebrows[category] ?? 'Notification';
}

const pathOf = (link: string | null) => (link ?? '').split(/[?#]/)[0];

/** Conversation ouverte à l'écran : fil, groupe ou conversation entre élèves de la page des messages ; fiche d'un élève. */
function isOpen(conversation: Conversation | undefined, location: Location) {
  if (!conversation || document.visibilityState !== 'visible') return false;
  const params = new URLSearchParams(location.search);
  if (location.pathname === '/espace/messages') {
    if (conversation.kind === 'thread') return params.get('fil') === conversation.key;
    if (conversation.kind === 'group') return params.get('groupe') === conversation.id;
    return params.get('eleve') === conversation.learnerId;
  }
  const sheet = location.pathname.match(/^\/espace\/eleves\/([^/]+)$/);
  return conversation.kind === 'thread' && sheet?.[1] === conversation.learnerId && params.get('onglet') === 'messages';
}

// --- Un seul onglet ---------------------------------------------------------------------------------------------------

const CLAIMS = 'linguacap:vignettes';
const CLAIM_TTL = 10 * 60_000;
const tabId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
type Claims = Record<string, { tab: string; at: number }>;
function readClaims(): Claims {
  try {
    const value = JSON.parse(window.localStorage.getItem(CLAIMS) ?? '{}') as unknown;
    return value && typeof value === 'object' ? value as Claims : {};
  } catch {
    return {};
  }
}
/**
 * Garde les vignettes que cet onglet est le premier à réclamer : l'onglet actif réclame aussitôt, un onglet visible sans
 * le focus 300 ms plus tard (l'onglet actif l'emporte). Sans stockage (navigation privée stricte) : toutes.
 */
function claim(keys: string[]): Promise<string[]> {
  if (!keys.length) return Promise.resolve([]);
  return new Promise((resolve) => {
    window.setTimeout(() => {
      try {
        const now = Date.now();
        const claims = Object.fromEntries(Object.entries(readClaims()).filter(([, value]) => now - value.at < CLAIM_TTL));
        const mine = keys.filter((key) => !claims[key] || claims[key].tab === tabId);
        for (const key of mine) claims[key] = { tab: tabId, at: now };
        window.localStorage.setItem(CLAIMS, JSON.stringify(claims));
        window.setTimeout(() => {
          const after = readClaims();
          resolve(mine.filter((key) => !after[key] || after[key].tab === tabId));
        }, 60);
      } catch {
        resolve(keys);
      }
    }, document.hasFocus() ? 0 : 300);
  });
}

// --- Sources ----------------------------------------------------------------------------------------------------------

const countOf = (summary: NotificationSummary, kind: string) =>
  summary.todo.filter((item) => item.kind === kind).reduce((sum, item) => sum + item.count, 0);

/** « de Marie », « d’Anna » (comme ExchangeRules.of côté service). */
const ofName = (name: string) => (/^[aeiouyâàéèêëîïôûù]/i.test(name) ? `d’${name}` : `de ${name}`);

/** Dernier message connu de chaque conversation (null : pas encore relu). */
type Snapshot = Map<string, string>;

/** Avis nouveaux : les `count` plus récents non lus, jamais déjà annoncés, du plus ancien au plus récent. */
async function avisVignettes(token: string, count: number, seen: Set<string>): Promise<Vignette[]> {
  const page = await requestApi<NotificationPage>('/notifications?limit=10', token);
  const fresh = page.items.filter((item) => !item.readAt && !seen.has(item.id)).slice(0, Math.max(0, Math.min(count, 10)));
  for (const item of page.items) seen.add(item.id);
  // Bandeau d'invitation à l'écran, ou écran qui montre déjà l'événement (défi en direct refusé sur l'écran d'attente…) :
  // pas de vignette en double, l'avis reste dans la cloche.
  return fresh.filter((item) => !BANNER_KINDS.has(item.kind) && !shownOnScreen(item.kind)).reverse().map((item) => ({
    key: `avis:${item.id}`, kind: 'avis', icon: noticeIconOf(item.kind), eyebrow: eyebrowOf(item.kind), title: item.title,
    body: item.body, link: item.link, sticky: false, avisId: item.id,
  }));
}

/** Messages nouveaux : conversations dont le dernier message a changé et qui ont des non-lus (jamais le texte). */
async function messageVignettes(token: string, which: { messages: boolean; peers: boolean }, snapshot: { current: Snapshot | null }) {
  const [threads, groups, peers] = await Promise.all([
    which.messages ? requestApi<ThreadList>('/messages/threads', token).catch(() => null) : null,
    which.messages ? requestApi<GroupList>('/groups', token).catch(() => null) : null,
    which.peers ? fetchPeerThreads(token).catch(() => null) : null,
  ]);
  const primed = snapshot.current;
  const next: Snapshot = new Map(primed ?? []);
  const recent = (sentAt: string) => Date.now() - Date.parse(sentAt) < 2 * 60_000;
  const isNew = (key: string, id: string, sentAt: string) => (primed ? primed.get(key) !== id : recent(sentAt));
  const found: Vignette[] = [];
  for (const thread of threads?.threads ?? []) {
    const last = thread.lastMessage;
    if (!last) continue;
    const key = threadKey(thread.learnerId, thread.channel, thread.followerId);
    if (thread.unread > 0 && isNew(`t:${key}`, last.id, last.sentAt)) {
      const who = thread.counterpart?.name ?? thread.title;
      found.push({
        key: `msg:t:${key}:${last.id}`, kind: 'message', icon: MessageCircle, eyebrow: 'Message', title: `Nouveau message ${ofName(who)}`,
        body: 'Ouvrez la conversation pour le lire et répondre.', link: threadHref(thread.learnerId, thread.channel, thread.followerId),
        sticky: true, conversation: { kind: 'thread', learnerId: thread.learnerId, key },
      });
    }
    next.set(`t:${key}`, last.id);
  }
  for (const group of groups?.groups ?? []) {
    const last = group.lastMessage;
    if (!last) continue;
    if (group.unread > 0 && !last.mine && isNew(`g:${group.id}`, last.id, last.sentAt)) {
      found.push({
        key: `msg:g:${group.id}:${last.id}`, kind: 'message', icon: UsersRound, eyebrow: 'Message de groupe',
        title: `Nouveau message dans « ${group.name} »`,
        body: last.authorName ? `${last.authorName} a écrit : ouvrez le groupe pour lire et répondre.` : 'Ouvrez le groupe pour lire et répondre.',
        link: `/espace/messages?groupe=${encodeURIComponent(group.id)}`, sticky: true, conversation: { kind: 'group', id: group.id },
      });
    }
    next.set(`g:${group.id}`, last.id);
  }
  for (const peer of peers ?? []) {
    const last = peer.lastMessage;
    if (!last) continue;
    if (peer.unread > 0 && !last.mine && isNew(`p:${peer.learnerId}`, last.id, last.sentAt)) {
      found.push({
        key: `msg:p:${peer.learnerId}:${last.id}`, kind: 'message', icon: UsersRound, eyebrow: 'Message d’un camarade',
        title: `Nouveau message ${ofName(peer.name)}`, body: 'Ouvrez la conversation pour le lire et répondre.',
        link: `/espace/messages?onglet=personnes&eleve=${encodeURIComponent(peer.learnerId)}`, sticky: true,
        conversation: { kind: 'peer', learnerId: peer.learnerId },
      });
    }
    next.set(`p:${peer.learnerId}`, last.id);
  }
  // Une source relue en entier sert de référence pour la suite ; une source injoignable garde l'ancienne.
  if ((!which.messages || (threads && groups)) && (!which.peers || peers)) snapshot.current = next;
  else if (primed) snapshot.current = next;
  return found;
}

/** « N nouvelles notifications », ou « Pendant votre séance : N notifications ». */
function groupedVignette(key: string, title: string, count: number, sticky: boolean): Vignette {
  return {
    key, kind: 'summary', icon: Bell, eyebrow: 'Notifications', title, body: 'Ouvrez la cloche pour les voir.', link: null, sticky, count,
  };
}

// --- Vignette -----------------------------------------------------------------------------------------------------------

function VignetteCard({ item, paused, onOpen, onClose }: {
  item: Vignette; paused: boolean; onOpen: (item: Vignette) => void; onClose: (item: Vignette) => void;
}) {
  const remaining = useRef(VIGNETTE_MS);
  const started = useRef(0);
  useEffect(() => {
    if (item.sticky || paused) return undefined;
    started.current = Date.now();
    const timer = window.setTimeout(() => onClose(item), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(800, remaining.current - (Date.now() - started.current));
    };
  }, [item, paused, onClose]);
  const Icon = item.icon;
  const titleId = `nt-title-${item.key.replace(/[^a-z0-9-]/gi, '-')}`;
  return (
    <article className={`nt-toast is-${item.kind}${item.sticky ? ' is-sticky' : ''}`} aria-labelledby={titleId}
      onClick={(event) => { if (!(event.target as HTMLElement).closest('button')) onOpen(item); }}>
      <span className="nt-icon" aria-hidden="true"><Icon size={18} /></span>
      <span className="nt-text">
        <span className="nt-eyebrow">{item.eyebrow}</span>
        <strong id={titleId}>{item.title}</strong>
        {item.body && <small>{item.body}</small>}
      </span>
      <span className="nt-actions">
        <button type="button" className="btn btn-outline btn-sm nt-open" onClick={() => onOpen(item)}>Voir</button>
        <button type="button" className="nt-close" onClick={() => onClose(item)} aria-label="Fermer la notification" title="Fermer">
          <X size={16} aria-hidden="true" />
        </button>
      </span>
    </article>
  );
}

/** Vignettes de la session ouverte (montées une fois dans le cadre de l'espace). `paused` : textes juridiques à accepter. */
export function NotificationToasts({ token, role, paused = false }: { token: string; role: AccountRole; paused?: boolean }) {
  const { summary } = useAttention();
  const location = useLocation();
  const navigate = useNavigate();
  const focus = useCurrentFocus();
  const phone = useMediaQuery(PHONE_QUERY);
  const [items, setItems] = useState<Vignette[]>([]);
  const [hover, setHover] = useState(false);
  /** Premier résumé reçu : la référence est posée, les arrivées suivantes s'annoncent. */
  const [ready, setReady] = useState(false);
  const previous = useRef<NotificationSummary | null>(null);
  const seenAvis = useRef(new Set<string>());
  const snapshot = useRef<Snapshot | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const deferred = useRef<Vignette[]>([]);
  const focusRef = useRef<FocusKind | null>(focus);
  const focusStart = useRef<FocusKind | null>(null);
  const locationRef = useRef(location);
  const pausedRef = useRef(paused);
  locationRef.current = location;
  pausedRef.current = paused;
  focusRef.current = focus;

  const offer = useCallback(async (vignettes: Vignette[]) => {
    if (!vignettes.length || pausedRef.current || document.visibilityState !== 'visible') return;
    const here = locationRef.current;
    // Page des notifications ouverte : tout y est déjà ; la cloche seule s'anime.
    const kept = vignettes.filter((item) => !isOpen(item.conversation, here)
      && !(here.pathname === '/espace/notifications' && item.kind !== 'message'));
    if (!kept.length) return;
    const allowed = new Set(await claim(kept.map((item) => item.key)));
    const mine = kept.filter((item) => allowed.has(item.key));
    if (!mine.length || pausedRef.current) return;
    if (focusRef.current) {
      deferred.current.push(...mine);
      return;
    }
    setItems((list) => [...list.filter((item) => !mine.some((added) => added.key === item.key)), ...mine]);
    ringBell();
  }, []);

  // Nouvelles arrivées : comparaison avec le résumé précédent (le premier sert de référence, rien n'est annoncé).
  useEffect(() => {
    if (!summary) { previous.current = null; return; }
    const before = previous.current;
    previous.current = summary;
    if (!before) { setReady(true); return; }
    const newAvis = summary.unreadUpdates - before.unreadUpdates;
    const rises = summary.todo.filter((item) => !MESSAGE_TODOS.has(item.kind) && item.count > countOf(before, item.kind)
      && !summary.unavailable.includes(item.kind));
    const messages = countOf(summary, 'messages') > countOf(before, 'messages');
    const peers = countOf(summary, 'peers') > countOf(before, 'peers');
    if (newAvis <= 0 && !rises.length && !messages && !peers) return;
    // Onglet masqué : rien à montrer (l'appareil a la notification) ; les conversations seront relues à neuf.
    if (document.visibilityState !== 'visible' || pausedRef.current) { snapshot.current = null; return; }
    chain.current = chain.current.then(async () => {
      const found: Vignette[] = [];
      if (newAvis > 0) found.push(...await avisVignettes(token, newAvis, seenAvis.current).catch(() => []));
      // Un « À traiter » déjà annoncé par un avis de même écran (invitation d'école…) n'a pas sa propre vignette.
      const avisPaths = new Set(found.map((item) => pathOf(item.link)));
      for (const item of rises) {
        const shown = todoPresentation(item, role);
        if (avisPaths.has(pathOf(shown.link))) continue;
        found.push({
          key: `todo:${item.kind}:${item.count}`, kind: 'todo', icon: shown.icon, eyebrow: 'À traiter', title: shown.title,
          body: shown.hint ? `${item.count} en attente · ${shown.hint}` : `${item.count} en attente`, link: shown.link, sticky: true,
        });
      }
      if (messages || peers) {
        const conversations = await messageVignettes(token, { messages, peers }, snapshot).catch(() => []);
        if (conversations.length) found.push(...conversations);
        else {
          const total = countOf(summary, 'messages') + countOf(summary, 'peers');
          found.push({
            key: `msgs:${countOf(summary, 'messages')}:${countOf(summary, 'peers')}`, kind: 'message', icon: MessageCircle,
            eyebrow: 'Message', title: total > 1 ? `${total} messages non lus` : 'Nouveau message',
            body: 'Ouvrez vos messages pour le lire et répondre.', link: '/espace/messages', sticky: true,
          });
        }
      }
      await offer(found);
    });
  }, [summary, token, role, offer]);

  // Sortie d'un écran concentré : une seule vignette pour ce qui est arrivé pendant.
  useEffect(() => {
    if (focus) {
      if (!focusStart.current) focusStart.current = focus;
      return;
    }
    const kind = focusStart.current;
    focusStart.current = null;
    const waiting = deferred.current;
    deferred.current = [];
    if (!kind || !waiting.length || pausedRef.current) return;
    const count = waiting.length;
    setItems((list) => [...list, groupedVignette(`focus:${Date.now()}`,
      `Pendant ${focusLabels[kind]} : ${count} notification${count > 1 ? 's' : ''}`, count, waiting.some((item) => item.sticky))]);
    ringBell();
  }, [focus]);

  // Textes juridiques à accepter, déconnexion : rien ne reste à l'écran.
  useEffect(() => { if (paused) setItems([]); }, [paused]);

  // Ce qui est réglé ailleurs s'efface : conversation ouverte, « À traiter » vidé, messages tous lus.
  useEffect(() => {
    setItems((list) => {
      const kept = list.filter((item) => {
        if (item.conversation && isOpen(item.conversation, location)) return false;
        if (!summary) return true;
        if (item.kind === 'message') return countOf(summary, 'messages') + countOf(summary, 'peers') > 0;
        if (item.kind === 'todo') return countOf(summary, item.key.split(':')[1]) > 0;
        return true;
      });
      return kept.length === list.length ? list : kept;
    });
  }, [location, summary]);

  const close = useCallback((item: Vignette) => {
    setItems((list) => {
      if (item.key !== 'overflow') return list.filter((other) => other.key !== item.key);
      // La vignette groupée retire celles qu'elle résume (les plus anciennes).
      return list.slice(list.length - (MAX_SHOWN - 1));
    });
  }, []);

  // Téléphone : la ligne « N autres notifications » ouvre la cloche et retire les vignettes qu'elle résume.
  const openPile = useCallback(() => {
    setItems((list) => list.slice(-1));
    openBell();
  }, []);

  const open = useCallback((item: Vignette) => {
    close(item);
    if (item.avisId) {
      void requestApi('/notifications/read', token, { method: 'POST', body: { ids: [item.avisId] } })
        .then(() => notifyAttentionChanged(), () => undefined);
    }
    if (item.link) navigate(item.link);
    else openBell();
  }, [close, navigate, token]);

  // Au plus 3 : au-delà, les 2 plus récentes et une vignette groupée pour les autres. Écran concentré : aucune.
  // Téléphone : la plus récente seule ; fermée, la suivante prend sa place.
  let shown = focus ? [] : items;
  let pile = 0;
  if (!focus && phone && items.length > 1) {
    pile = items.slice(0, -1).reduce((sum, item) => sum + (item.count ?? 1), 0);
    shown = items.slice(-1);
  } else if (!focus && items.length > MAX_SHOWN) {
    const hidden = items.slice(0, items.length - (MAX_SHOWN - 1));
    const count = hidden.reduce((sum, item) => sum + (item.count ?? 1), 0);
    shown = [groupedVignette('overflow', `${count} nouvelles notifications`, count, hidden.some((item) => item.sticky)),
      ...items.slice(items.length - (MAX_SHOWN - 1))];
  }

  // Rendue dans <body> : aucun conteneur animé (transform) ne décale la position fixe.
  return createPortal(
    <div className="nt-region" role="log" aria-live="polite" aria-relevant="additions" aria-label="Notifications reçues"
      data-ready={ready ? 'true' : undefined}
      onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHover(false); }}>
      {shown.map((item) => <VignetteCard key={item.key} item={item} paused={hover} onOpen={open} onClose={close} />)}
      {pile > 0 && (
        <button type="button" className="nt-pile" onClick={openPile}>
          <Bell size={14} aria-hidden="true" />
          <span>{pile > 1 ? `${pile} autres notifications` : '1 autre notification'}</span>
          <span className="nt-pile-hint">Ouvrir la cloche</span>
        </button>
      )}
    </div>,
    document.body,
  );
}
