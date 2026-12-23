/**
 * Centre de notifications (EVO-011) : cloche de la barre du haut avec son compteur (« 9+ » au-delà), panneau latéral
 * (feuille du bas sur mobile) avec les « À traiter » comptés en direct et l'activité récente (avis), page
 * « Notifications » (/espace/notifications). La cloche lance l'interrogation du résumé (attention.ts).
 * Point de vue (`role`, vague 4) : élève, personnel ou suiveur (EVO-022) ; les textes s'y adaptent (le suiveur n'a que ses
 * messages et ses avis de suivi, jamais d'« À traiter » du personnel). `learner` reste accepté (écrans d'avant).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlarmClock, ArrowRight, Award, Bell, BellOff, FileBadge, GraduationCap, ShieldOff, ShieldX, TimerOff, CalendarClock, CheckCheck, ChevronRight, CircleAlert, CircleCheck, ClipboardCheck, FileSignature, Flag, Handshake, HelpCircle,
  FlaskConical, History, Hourglass, IdCard, LogOut, MailPlus, MessageCircle, MessageSquareHeart, MessageSquareReply, Route as RouteIcon, School, Settings2, ShieldCheck, UserPlus, UserRoundCheck, UserRoundX, UsersRound, Video,
  Ban, Clapperboard, Crown, DoorClosed, Dumbbell, Eye, EyeOff, Gamepad2, Inbox, KeyRound, Mic, Newspaper, RotateCcw, SpellCheck, Undo2, UserCog, type LucideIcon,
} from 'lucide-react';
import { EmptyState, PageHeading } from '../../components/ui';
import { Card, Drawer, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { requestApi, type AccountRole } from '../../integration/api';
import { peekLive, useLive } from '../../integration/live';
import {
  notificationCategory, schoolNoticeLabels, unavailableLabels, type NotificationItem, type NotificationPage, type NotificationReadResult,
  type NotificationSummary, type TodoItem, type TodoKind,
} from '../../integration/exchanges';
import { notifyAttentionChanged, useAttention, useAttentionPolling } from './attention';
import { errorText, plural, sinceMoment } from './common';
import './exchanges.css';

/**
 * Genres « À traiter » de l'administration pour les comptes (contrat 1.15.0, vague 3) : demandes d'inscription à valider,
 * suppressions en attente (élèves à confier ou échec). Ajoutés ici sans élargir `TodoKind` (integration/exchanges.ts).
 * EVO-102 (contrat 1.35.0) : `minors`, élèves de moins de 15 ans sans suiveur à moins de 7 jours de l'échéance ;
 * `identity_checks`, pièces d'identité des suiveurs à vérifier (droit « identities.verify » seulement).
 * EVO-108 à EVO-111 : `language_certificates`, certificats de langue à vérifier (droit « certificates.verify ») ;
 * `certification_grading`, examens de passage à corriger par un correcteur indépendant (droit « certificates.grade ») ;
 * `teacher_applications`, demandes pour devenir professeur.
 * EVO-160 : `word_reports`, mots signalés « ce mot existe » à relire (droit « Quiz LinguaKlar »).
 */
type AccountTodoKind = 'signups' | 'deletions' | 'minors' | 'identity_checks' | 'language_certificates' | 'certification_grading' | 'teacher_applications'
  | 'word_reports';
type BellKind = TodoKind | AccountTodoKind;
const accountUnavailable: Record<AccountTodoKind, string> = {
  signups: 'Demandes d’inscription', deletions: 'Suppressions', minors: 'Élèves sans suiveur', identity_checks: 'Pièces d’identité',
  language_certificates: 'Certificats de langue', certification_grading: 'Examens de passage', teacher_applications: 'Demandes pour devenir professeur',
  word_reports: 'Mots signalés',
};
const unavailableText = (kind: string) => (unavailableLabels as Record<string, string | undefined>)[kind] ?? accountUnavailable[kind as AccountTodoKind] ?? 'Une source';

/** Point de vue de la cloche : élève, personnel (professeur, correcteur, équipe, administration) ou suiveur. */
export type BellViewer = 'learner' | 'staff' | 'follower';
/** Point de vue d'après le rôle du compte (ou l'ancien booléen `learner`). */
export function bellViewerOf(role?: AccountRole, learner?: boolean): BellViewer {
  if (role === 'follower') return 'follower';
  if (role) return role === 'learner' ? 'learner' : 'staff';
  return learner ? 'learner' : 'staff';
}

const todoIcons: Record<BellKind, LucideIcon> = {
  contracts: FileSignature, corrections: ClipboardCheck, questions: HelpCircle, answers: MessageSquareReply, messages: MessageCircle, reports: Flag,
  signups: UserPlus, deletions: UserRoundX, teacher_requests: UserPlus, tests: FlaskConical, feedback: MessageSquareHeart, peers: UsersRound,
  minors: Hourglass, identity_checks: IdCard, school_invitations: MailPlus,
  language_certificates: FileBadge, certification_grading: Award, teacher_applications: GraduationCap,
  // EVO-160 : mots signalés « ce mot existe » à relire.
  word_reports: SpellCheck,
  // EVO-146 : demandes d'adhésion en attente dans l'école du principal.
  school_requests: Inbox,
};
/**
 * Traitement neutre pour chaque genre (charte « Cahier ») ; seule une demande d'inscription en attente depuis plus de
 * 14 jours (`detail.overdue`, si le service le précise) passe en rouge : c'est une vraie alerte.
 */
const toneOf = (item: TodoItem) => (((item.kind as BellKind) === 'signups' && (item.detail?.overdue ?? 0) > 0)
  // Élèves de moins de 15 ans à moins de 7 jours de la suppression de leur compte (EVO-102) : une vraie alerte aussi.
  || (item.kind as BellKind) === 'minors' ? 'red' : 'neutral');
/**
 * Lien d'un « À traiter » : Suivi envoie `/espace/utilisateurs` pour les demandes d'inscription et les suppressions ;
 * la cloche ouvre directement l'onglet concerné de la page Utilisateurs.
 */
const accountTabs: Partial<Record<BellKind, string>> = { signups: 'demandes', deletions: 'suppressions' };
function linkOf(item: TodoItem) {
  const tab = accountTabs[item.kind as BellKind];
  return tab && item.link === '/espace/utilisateurs' ? `${item.link}?onglet=${tab}` : item.link;
}
const noticeIcons: Record<string, LucideIcon> = {
  planning: CalendarClock, path: RouteIcon, contract: Handshake, grading: ClipboardCheck, assignment: UserRoundCheck, report: Flag,
  follow: UsersRound, directory: UserRoundCheck, tester: FlaskConical, reminder: AlarmClock, feedback: MessageSquareHeart,
  // EVO-102 : échéance du suiveur d'un élève de moins de 15 ans, décision sur la pièce d'identité d'un suiveur.
  account: ShieldCheck,
  // EVO-106 : avis de l'école (rattachement des élèves, professeur changé, départs, invitations de professeurs).
  school: School,
  // EVO-120 : classes (ajout, niveau, archivage).
  class: UsersRound,
  // EVO-145 : ajout à un groupe de discussion ou retrait (group_added, group_removed).
  group: MessageCircle,
  // EVO-108 à EVO-111 : certificat LinguaKlar délivré ou retiré ; certificat du professeur, demande pour devenir professeur.
  certificate: Award, teacher: GraduationCap,
  // EVO-137 : rencontres en visio (pictogramme de l'application, jamais un logo de marque).
  meeting: Video,
  // EVO-121, EVO-140/141 : défis, quiz LinguaKlar et parties rapides.
  game: Gamepad2,
};
/** EVO-146 : avis des événements inventoriés (docs/NOTIFICATIONS.md) dont l'icône précise le genre. */
const eventNoticeIcons: Record<string, LucideIcon> = {
  school_post: Newspaper, school_post_hidden: EyeOff, school_request_accepted: UserRoundCheck, school_request_refused: UserRoundX,
  school_member_joined: UserPlus, school_member_left: LogOut, school_removed: LogOut, school_closed: DoorClosed,
  school_suspended: Ban, school_reactivated: School, school_principal_changed: Crown, school_teacher_invitation_cancelled: MailPlus,
  class_removed: LogOut, directory_review_hidden: EyeOff, directory_review_shown: Eye,
  account_rank_changed: Crown, account_rights_changed: KeyRound, account_permissions_changed: KeyRound, account_role_changed: UserCog,
  account_enabled: UserRoundCheck, account_deletion_scheduled: CalendarClock, account_deletion_cancelled: Undo2,
  path_practice_proposed: Dumbbell, path_film_proposed: Clapperboard, path_course_removed: RouteIcon, planning_session_restored: RotateCcw,
  grading_speech: Mic, grading_section_reopened: RotateCcw,
};
/** Avis des certificats dont l'icône précise le genre (refus, échéance, retrait). */
const certificateNoticeIcons: Record<string, LucideIcon> = {
  certificate_revoked: ShieldOff, teacher_certificate_required: AlarmClock, teacher_certificate_verified: ShieldCheck,
  teacher_certificate_refused: ShieldX, teacher_certificate_expired: TimerOff, teacher_application_refused: ShieldX,
  // EVO-142 : exemption du certificat (professeur) et titre du professeur (élève).
  teacher_certificate_exempted: ShieldCheck, teacher_certificate_exemption_revoked: ShieldOff,
  teacher_title_pending: Hourglass, teacher_title_acquired: ShieldCheck,
};
/** Avis de l'école dont l'icône précise le genre (invitations, départs, arrivées). */
const schoolNoticeIcons: Record<string, LucideIcon> = {
  school_teacher_invitation: MailPlus, school_teacher_invitation_reminder: MailPlus, school_teacher_invitation_expired: Hourglass,
  school_teacher_invitation_accepted: UserRoundCheck, school_teacher_invitation_declined: UserRoundX, school_teacher_invited: UserPlus,
  school_learners_attached: UsersRound, school_joined_with_teacher: School, school_referent_changed: UserRoundCheck, school_learner_left: LogOut,
  school_requests_reminder: Hourglass,
};
/** Icône d'un avis : celle de son genre, sinon celle de sa catégorie, sinon la cloche. */
export const noticeIconOf = (kind: string): LucideIcon => eventNoticeIcons[kind] ?? schoolNoticeIcons[kind] ?? certificateNoticeIcons[kind]
  ?? noticeIcons[notificationCategory(kind)] ?? Bell;

const detailNames: Record<string, [string, string]> = {
  copies: ['copie', 'copies'], missions: ['mission', 'missions'], oral: ['répétition', 'répétitions'],
  overdue: ['en attente depuis plus de 14 jours', 'en attente depuis plus de 14 jours'],
  // Retours des testeurs (EVO-058) : « ne marche pas » et idées nouveaux, avis sur les modules à lire.
  feedback: ['retour nouveau', 'retours nouveaux'], reviews: ['avis sur un module', 'avis sur des modules'],
  // Avis des utilisateurs (EVO-091) : à traiter et contenus mal notés.
  new: ['avis à traiter', 'avis à traiter'], lowRated: ['contenu mal noté', 'contenus mal notés'],
};
function detailText(item: TodoItem) {
  if (!item.detail) return null;
  return Object.entries(item.detail).filter(([, count]) => count > 0)
    .map(([key, count]) => plural(count, detailNames[key]?.[0] ?? key, detailNames[key]?.[1])).join(' · ') || null;
}

/** Libellé d'un « À traiter » et sa précision, adaptés au rôle (l'élève répond à un contrat, le professeur le décide). */
const todoTexts: Record<BellKind, { title: string; learnerTitle?: string; hint: string; learnerHint?: string; followerHint?: string }> = {
  contracts: { title: 'Contrats à décider', learnerTitle: 'Votre contrat attend votre réponse', hint: 'Proposés par vos élèves', learnerHint: 'Une proposition de votre professeur' },
  corrections: { title: 'Remises à corriger', hint: 'Copies, missions et répétitions' },
  questions: { title: 'Questions d’élèves', hint: 'Sur un passage, une question ou un support du cours' },
  answers: { title: 'Réponses à vos questions', hint: 'À lire sous l’élément du cours' },
  // EVO-144 : l'équipe LinguaKlar écrit aussi aux professeurs, aux suiveurs et au personnel.
  messages: { title: 'Messages non lus', hint: 'Vos élèves ou l’équipe LinguaKlar vous ont écrit', learnerHint: 'Votre professeur, l’équipe ou un suiveur vous a écrit',
    followerHint: 'Un élève que vous suivez ou l’équipe LinguaKlar vous a écrit' },
  reports: { title: 'Signalements', hint: 'À examiner' },
  signups: { title: 'Demandes d’inscription', hint: 'À valider ou refuser' },
  deletions: { title: 'Suppressions en attente', hint: 'Élèves à confier ou exécution à reprendre' },
  teacher_requests: { title: 'Demandes de suivi', hint: 'Des élèves autonomes souhaitent votre accompagnement' },
  tests: { title: 'Retours des testeurs', hint: 'Retours et avis sur les modules à lire' },
  feedback: { title: 'Avis des utilisateurs', hint: 'Avis à traiter et contenus mal notés' },
  peers: { title: 'Messages de vos camarades', hint: 'Des élèves de votre école vous ont écrit' },
  school_invitations: { title: 'Invitations d’école', hint: 'Un principal vous invite à rejoindre son école' },
  minors: { title: 'Élèves sans suiveur', hint: 'Moins de 15 ans, compte supprimé dans moins de 7 jours sans suiveur accepté' },
  identity_checks: { title: 'Pièces d’identité à vérifier', hint: 'Envoyées par des suiveurs, effacées après la décision' },
  language_certificates: { title: 'Certificats de langue à vérifier', hint: 'Déposés par des professeurs, à contrôler sur le site de l’organisme' },
  certification_grading: { title: 'Examens de passage à corriger', hint: 'Écrit et oral, en correcteur indépendant' },
  teacher_applications: { title: 'Demandes pour devenir professeur', hint: 'Élèves titulaires d’un certificat LinguaKlar B1 ou plus' },
  word_reports: { title: 'Mots signalés à relire', hint: 'Des élèves pensent que ces mots existent : lexique LinguaKlar des jeux' },
  school_requests: { title: 'Demandes d’adhésion', hint: 'Des élèves ou des professeurs demandent à rejoindre votre école' },
};
// Un genre inconnu de cette version de l'interface (ajout du service) reste affiché, sous un libellé neutre.
const textsOf = (item: TodoItem) => todoTexts[item.kind] ?? { title: 'À consulter', hint: '' };
const todoTitle = (item: TodoItem, viewer: BellViewer) => (viewer === 'learner' && textsOf(item).learnerTitle) || textsOf(item).title;
const todoHint = (item: TodoItem, viewer: BellViewer) => detailText(item)
  ?? ((viewer === 'learner' && textsOf(item).learnerHint) || (viewer === 'follower' && textsOf(item).followerHint) || textsOf(item).hint) ?? null;

/** Libellé, précision, icône et lien d'un « À traiter » tels que la cloche les montre (vignettes, EVO-146). */
export function todoPresentation(item: TodoItem, role: AccountRole) {
  const viewer = bellViewerOf(role);
  return { title: todoTitle(item, viewer), hint: todoHint(item, viewer), icon: todoIcons[item.kind] ?? Bell, link: linkOf(item) };
}

/** EVO-146 : la cloche s'anime brièvement (arrivée d'une notification) ; son panneau s'ouvre (vignette groupée). */
export const bellRingEvent = 'linguacap:bell-ring';
export const bellOpenEvent = 'linguacap:bell-open';
export const ringBell = () => window.dispatchEvent(new Event(bellRingEvent));
export const openBell = () => window.dispatchEvent(new Event(bellOpenEvent));

/** Lignes « À traiter » : icône, libellé, détail, nombre et lien ; une source injoignable est signalée (jamais 0). */
export function TodoList({ summary, learner = false, role, onNavigate }: {
  summary: NotificationSummary; learner?: boolean; role?: AccountRole; onNavigate?: () => void;
}) {
  const viewer = bellViewerOf(role, learner);
  if (!summary.todo.length && !summary.unavailable.length) {
    return (
      <div className="ex-todo-clear">
        <span aria-hidden="true"><CircleCheck size={18} /></span>
        <p><strong>Rien à traiter</strong><small>{viewer === 'staff' ? 'Aucune action en attente pour le moment.' : 'Vous êtes à jour.'}</small></p>
      </div>
    );
  }
  return (
    <ul className="ex-todo" aria-label="À traiter">
      {summary.todo.map((item) => {
        const Icon = todoIcons[item.kind] ?? Bell;
        const detail = todoHint(item, viewer);
        return (
          <li key={item.kind}>
            <Link to={linkOf(item)} className="ex-todo-item" onClick={onNavigate}>
              <span className={`ex-todo-icon is-${toneOf(item)}`} aria-hidden="true"><Icon size={18} /></span>
              <span className="ex-todo-text"><strong>{todoTitle(item, viewer)}</strong>{detail && <small>{detail}</small>}</span>
              <b className="ex-todo-count">{item.count}</b>
              <ChevronRight size={17} aria-hidden="true" />
            </Link>
          </li>
        );
      })}
      {summary.unavailable.map((kind) => (
        <li key={`off-${kind}`} className="ex-todo-off" role="status">
          <span className="ex-todo-icon is-muted" aria-hidden="true"><CircleAlert size={18} /></span>
          <span className="ex-todo-text"><strong>{unavailableText(kind)} : indisponible pour le moment</strong><small>Le compte reviendra à la prochaine actualisation.</small></span>
        </li>
      ))}
    </ul>
  );
}

function NoticeRow({ item, onOpen }: { item: NotificationItem; onOpen: (item: NotificationItem) => void }) {
  const Icon = noticeIconOf(item.kind);
  // Genre d'un avis d'école (EVO-106), au-dessus du titre ; omis s'il le répète.
  const label = schoolNoticeLabels[item.kind] !== item.title ? schoolNoticeLabels[item.kind] : undefined;
  const content = (
    <>
      <span className="ex-notice-icon" aria-hidden="true"><Icon size={17} /></span>
      <span className="ex-notice-text">
        {label && <span className="ex-notice-kind">{label}</span>}
        <strong>{item.title}</strong>
        {item.body && <small>{item.body}</small>}
        <time dateTime={item.createdAt}>{sinceMoment(item.createdAt)}</time>
      </span>
      {!item.readAt && <i className="ex-unread-dot" aria-label="Non lu" role="img" />}
    </>
  );
  return (
    <li className={item.readAt ? undefined : 'is-unread'}>
      {item.link
        ? <Link className="ex-notice" to={item.link} onClick={() => onOpen(item)}>{content}</Link>
        : <button type="button" className="ex-notice" onClick={() => onOpen(item)}>{content}</button>}
    </li>
  );
}

interface NoticePage { items: NotificationItem[]; nextBefore: string | null }

/**
 * Avis récents (lecture, « Tout marquer comme lu », pagination) ; partagé par le panneau et la page. Lecture gardée
 * (EVO-065) : un nouvel avis s'ajoute en direct, panneau ouvert ; les pages plus anciennes déjà lues restent affichées.
 */
function useNotices(token: string, limit: number, enabled = true) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const key = enabled ? `notices:${limit}` : null;
  const live = useLive<NoticePage>(key, async () => {
    const page = await requestApi<NotificationPage>(`/notifications?limit=${limit}`, token);
    const kept = key ? peekLive<NoticePage>(key) : undefined;
    const oldest = page.items.at(-1)?.createdAt;
    if (!kept || !page.nextBefore || !oldest || kept.items.length <= page.items.length) return { items: page.items, nextBefore: page.nextBefore };
    const older = kept.items.filter((item) => item.createdAt < oldest);
    return { items: [...page.items, ...older], nextBefore: older.length ? kept.nextBefore : page.nextBefore };
  }, { kinds: ['notifications'] });
  const items = live.data?.items ?? null;
  const nextBefore = live.data?.nextBefore ?? null;
  const error = live.error ? errorText(live.error) : '';
  const { mutate } = live;

  const more = useCallback(async () => {
    if (!nextBefore || busy) return;
    setBusy(true);
    try {
      const page = await requestApi<NotificationPage>(`/notifications?before=${encodeURIComponent(nextBefore)}&limit=${limit}`, token);
      mutate((current) => ({ items: [...(current?.items ?? []), ...page.items], nextBefore: page.nextBefore }));
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(false);
    }
  }, [nextBefore, busy, limit, token, toast, mutate]);

  const read = useCallback(async (body: { ids: string[] } | { all: true }) => {
    const at = new Date().toISOString();
    mutate((current) => ({ nextBefore: current?.nextBefore ?? null,
      items: (current?.items ?? []).map((item) => ('all' in body || body.ids.includes(item.id)) && !item.readAt ? { ...item, readAt: at } : item) }));
    try {
      await requestApi<NotificationReadResult>('/notifications/read', token, { method: 'POST', body });
      notifyAttentionChanged();
    } catch (failure) {
      toast(errorText(failure), 'warning');
    }
  }, [token, toast, mutate]);

  return { items, nextBefore, error, busy, more, read };
}

function NoticeList({ items, onOpen }: { items: NotificationItem[]; onOpen: (item: NotificationItem) => void }) {
  return <ul className="ex-notices lc-stagger" aria-label="Activité récente">{items.map((item) => <NoticeRow key={item.id} item={item} onOpen={onOpen} />)}</ul>;
}

function NotificationPanel({ token, role, onClose }: { token: string; role: AccountRole; onClose: () => void }) {
  const attention = useAttention();
  const notices = useNotices(token, 8);
  const unread = notices.items?.filter((item) => !item.readAt).length ?? 0;
  const open = (item: NotificationItem) => {
    if (!item.readAt) void notices.read({ ids: [item.id] });
    onClose();
  };
  return (
    <Drawer title="Notifications" onClose={onClose}
      description={attention.summary?.total ? plural(attention.summary.total, 'nouveauté', 'nouveautés') : 'Vous êtes à jour'}
      footer={<>
        <Link className="btn btn-ghost btn-sm" to="/espace/profil?onglet=notifications" onClick={onClose}><Settings2 size={16} aria-hidden="true" /> Réglages</Link>
        <Link className="btn btn-outline btn-sm" to="/espace/notifications" onClick={onClose}>Voir tout <ArrowRight size={16} aria-hidden="true" /></Link>
      </>}>
      <section className="ex-panel-section" aria-labelledby="ex-panel-todo">
        <h3 id="ex-panel-todo">À traiter</h3>
        {attention.summary ? <TodoList summary={attention.summary} role={role} onNavigate={onClose} />
          : attention.status === 'error' ? <p className="ex-muted" role="status">Le résumé est momentanément indisponible.</p>
          : <SkeletonCard lines={2} label="Chargement du résumé…" />}
      </section>
      <section className="ex-panel-section" aria-labelledby="ex-panel-recent">
        <div className="ex-panel-row">
          <h3 id="ex-panel-recent">Activité récente</h3>
          {unread > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => void notices.read({ all: true })}><CheckCheck size={16} aria-hidden="true" /> Tout marquer comme lu</button>}
        </div>
        {notices.error && !notices.items ? <p className="ex-muted" role="status">{notices.error}</p>
          : !notices.items ? <SkeletonCard lines={3} label="Chargement de l’activité…" />
          : notices.items.length ? <NoticeList items={notices.items} onOpen={open} />
          : <p className="ex-muted">{role === 'follower' ? 'Aucune activité récente. Les étapes franchies par les élèves que vous suivez apparaîtront ici.'
            : 'Aucune activité récente. Les nouvelles de votre parcours et de vos élèves apparaîtront ici.'}</p>}
      </section>
    </Drawer>
  );
}

/** Cloche de la barre du haut : compteur, nom accessible, panneau ; lance l'interrogation du résumé. */
export function NotificationBell({ token, role }: { token: string; role: AccountRole }) {
  const { pathname } = useLocation();
  useAttentionPolling(token, pathname);
  const attention = useAttention();
  const [open, setOpen] = useState(false);
  // EVO-146 : brève animation à l'arrivée d'une notification (une fois ; mouvement réduit : aucune).
  const [ringing, setRinging] = useState(false);
  const total = attention.summary?.total ?? 0;
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    let timer = 0;
    // Une seule animation à la fois : une arrivée pendant l'animation ne la relance pas.
    const ring = () => {
      if (timer) return;
      setRinging(true);
      timer = window.setTimeout(() => { timer = 0; setRinging(false); }, 1_000);
    };
    const show = () => setOpen(true);
    window.addEventListener(bellRingEvent, ring);
    window.addEventListener(bellOpenEvent, show);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(bellRingEvent, ring);
      window.removeEventListener(bellOpenEvent, show);
    };
  }, []);
  const label = total ? `Notifications, ${total} nouvelle${total > 1 ? 's' : ''}` : 'Notifications';
  return (
    <>
      <button type="button" className={`ws-icon-button ws-bell${total ? ' has-count' : ''}${ringing ? ' is-ringing' : ''}`} onClick={() => setOpen(true)}
        aria-label={label} aria-haspopup="dialog" aria-expanded={open} title="Notifications">
        <Bell size={20} aria-hidden="true" />
        {total > 0 && <b className="ws-bell-count" key={total} aria-hidden="true">{total > 9 ? '9+' : total}</b>}
      </button>
      {open && <NotificationPanel token={token} role={role} onClose={() => setOpen(false)} />}
    </>
  );
}

type NoticeFilter = 'all' | 'unread';

/** Page « Notifications » : tous les « À traiter » et l'historique des avis (90 jours). `role` prime sur `learner`. */
export function NotificationsPage({ token, learner = false, role }: { token: string; learner?: boolean; role?: AccountRole }) {
  const viewer = bellViewerOf(role, learner);
  const attention = useAttention();
  const notices = useNotices(token, 20);
  const [filter, setFilter] = useState<NoticeFilter>('all');
  const shown = (notices.items ?? []).filter((item) => filter === 'all' || !item.readAt);
  const unread = notices.items?.filter((item) => !item.readAt).length ?? 0;
  // Un avis avec lien est un <Link> : il navigue seul ; l'ouvrir le marque lu.
  const open = (item: NotificationItem) => {
    if (!item.readAt) void notices.read({ ids: [item.id] });
  };
  let recent: ReactNode;
  if (notices.error && !notices.items) recent = <p className="ex-muted" role="alert">{notices.error}</p>;
  else if (!notices.items) recent = <SkeletonCard lines={4} label="Chargement de l’activité…" />;
  else if (!shown.length) {
    recent = <EmptyState icon={<BellOff size={26} />} title={filter === 'unread' ? 'Tout est lu' : 'Aucune activité pour le moment'}
      description={filter === 'unread' ? 'Les nouveaux avis apparaîtront ici.' : viewer === 'follower'
        ? 'Niveau validé, examen blanc terminé, synthèse du lundi : chaque nouvelle s’affichera ici.'
        : 'Planning modifié, mission corrigée, contrat accepté : chaque nouvelle s’affichera ici.'} />;
  } else recent = <NoticeList items={shown} onOpen={open} />;

  return (
    <div className="ex-page ex-notifications-page">
      <PageHeading title="Notifications" description="Ce qui attend une action et les dernières nouvelles de votre espace."
        action={<Link className="btn btn-outline" to="/espace/profil?onglet=notifications"><Settings2 size={17} aria-hidden="true" /> Réglages</Link>} />
      <div className="ex-notifications-grid">
        <Card title="À traiter" description="Comptés en direct, à chaque actualisation" icon={<Bell size={18} />}>
          {attention.summary ? <TodoList summary={attention.summary} role={role} learner={learner} />
            : attention.status === 'error' ? <p className="ex-muted" role="status">Le résumé est momentanément indisponible.</p>
            : <SkeletonCard lines={2} label="Chargement du résumé…" />}
        </Card>
        <Card title="Activité récente" icon={<History size={18} />} flush
          description={notices.items ? unread ? plural(unread, 'avis non lu', 'avis non lus') : 'Tout est lu' : undefined}
          action={unread > 0 ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => void notices.read({ all: true })}><CheckCheck size={16} aria-hidden="true" /> Tout marquer comme lu</button> : undefined}>
          <div className="ex-notices-tools">
            <Segmented<NoticeFilter> label="Filtrer l’activité" value={filter} onChange={setFilter}
              options={[{ value: 'all', label: 'Tout' }, { value: 'unread', label: unread ? `Non lus (${unread})` : 'Non lus' }]} />
          </div>
          {recent}
          {notices.nextBefore && filter === 'all' && (
            <div className="ex-more"><button type="button" className="btn btn-ghost btn-sm" onClick={() => void notices.more()} disabled={notices.busy}>Afficher plus</button></div>
          )}
        </Card>
      </div>
    </div>
  );
}
