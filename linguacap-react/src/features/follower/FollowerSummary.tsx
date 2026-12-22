/**
 * Synthèse d'un élève lue par son suiveur (EVO-022, plan vague 4 §7.3 et §7.6) : en-tête (photo, nom, objectif), anneau
 * du niveau, barres des 7 jours et des 4 semaines, pastilles par compétence, examens blancs, jalons en frise verticale,
 * « Écrire à Léa » (fil du canal `follower`) et « Ce que vous voyez ». Aucune réponse, copie, note de professeur ni
 * autre fil : la route GET /tracking/followed/{learnerId} ne sert qu'une liste blanche de champs.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Award, CalendarClock, CalendarDays, Check, ClipboardCheck, Eye, EyeOff, Flag, GraduationCap, ListChecks, Lock, LogOut, MessageCircle,
  MessageSquareQuote, RefreshCw, Target, Timer, TrendingUp, Video,
} from 'lucide-react';
import { Badge, Dialog, EmptyState } from '../../components/ui';
import { Avatar, Bars, Card, Drawer, ProgressRing, SkeletonCard, Timeline, useToast, type TimelineEntry } from '../../design/kit';
import { requestApi, type Profile } from '../../integration/api';
import { threadHref } from '../../integration/exchanges';
import {
  followerNeverSees, followerSees, followStatusLabels, mockFamilyLabels, mockSectionLabels, parseFollowedList, parseFollowerView, relationLabels,
  type FollowedLearner, type FollowerView,
} from '../../integration/followers';
import { competenceLabels, formatMinutes, levelLabel, type TargetCertificate } from '../../integration/v2';
import { useLiveSignal, useLiveTick } from '../../integration/live';
import { StreakChip } from '../streak/streak-ui';
import { meetingDay } from '../../integration/meetings';
import '../meetings/meetings.css';
import { CertificateGoalLine } from '../../components/CertificateEquivalences';
import { capitalize } from '../pilot/learner-calendar';
import { errorText, firstNameOf, plural, sinceMoment } from '../exchanges/common';
import { dayText } from './follower-parts';
import './follower.css';
import { OnlineBadge } from '../presence/OnlineBadge';
import { TitlePendingMention } from '../certificates/teacher-title';

const weekdayShort = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const weekdayLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const dateOf = (value: string) => new Date(value.length === 10 ? `${value}T12:00:00` : value);
const shortDate = (value: string) => dayMonth.format(dateOf(value)).replace('.', '');
const ringColors = { on_track: 'var(--brand)', late: 'var(--warning)', paused: 'var(--subtle)', completed: 'var(--brand)', not_started: 'var(--brand)' } as const;
const milestoneIcons: Record<string, typeof Flag> = { level_validated: Award, path_completed: Award, goal_reached: Award, mock_submitted: ClipboardCheck, path_started: Flag };

/** Lecture de la synthèse et du lien du suiveur avec l'élève (relation, lien imposé). */
export function useFollowerView(token: string, learnerId: string, reload = 0) {
  const [view, setView] = useState<FollowerView | null>(null);
  const [error, setError] = useState<{ status: number | null; text: string } | null>(null);
  useEffect(() => {
    let active = true;
    setError(null);
    requestApi(`/tracking/followed/${encodeURIComponent(learnerId)}`, token).then(
      (raw) => { if (active) setView(parseFollowerView(raw)); },
      (failure: unknown) => {
        if (!active) return;
        const status = typeof (failure as { status?: unknown }).status === 'number' ? (failure as { status: number }).status : null;
        setError({ status, text: errorText(failure) });
      },
    );
    return () => { active = false; };
  }, [token, learnerId, reload]);
  return { view, error };
}

/** Page « /espace/suivi/:learnerId » : la synthèse, avec retour à la liste quand le suiveur suit plusieurs élèves. */
export function FollowerSummaryPage({ token, profile }: { token: string; profile: Profile }) {
  const { learnerId = '' } = useParams();
  const [link, setLink] = useState<FollowedLearner | null>(null);
  const [several, setSeveral] = useState(false);
  // EVO-080 : lien changé (relation, fin du suivi) : relu en direct.
  const live = useLiveTick(['followers']);
  useEffect(() => {
    let active = true;
    requestApi('/me/followed', token).then((raw) => {
      if (!active) return;
      const list = parseFollowedList(raw);
      setLink(list.learners.find((item) => item.learnerId === learnerId) ?? null);
      setSeveral(list.learners.length > 1);
    }, () => { /* relation inconnue : la synthèse reste lisible */ });
    return () => { active = false; };
  }, [token, learnerId, live]);
  return <FollowerSummary key={learnerId} token={token} profile={profile} learnerId={learnerId} link={link} backToList={several} />;
}

export function FollowerSummary({ token, profile, learnerId, link, backToList = false, onLeft }: {
  token: string; profile: Profile; learnerId: string; link: FollowedLearner | null; backToList?: boolean; onLeft?: () => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [reload, setReload] = useState(0);
  // Synthèse relue quand l'élève progresse, change de parcours ou de série (EVO-065).
  useLiveSignal(['learner', 'path', 'contracts', 'followers', 'streak', 'messages', 'results'], () => setReload((value) => value + 1),
    { learner: learnerId, minGapMs: 1500 });
  const { view, error } = useFollowerView(token, learnerId, reload);
  const [seeing, setSeeing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);

  async function leave() {
    if (!link) return;
    setBusy(true);
    try {
      await requestApi(`/me/followed/${encodeURIComponent(link.linkId)}/leave`, token, { method: 'POST', body: {} });
      toast(`Vous ne suivez plus ${view?.learner.displayName ?? 'cet élève'}.`);
      setLeaving(false);
      if (onLeft) onLeft(); else navigate('/espace', { replace: true });
    } catch (failure) {
      toast(errorText(failure), 'warning');
      setBusy(false);
    }
  }

  const back = backToList && (
    <Link className="text-link fl-back-link" to="/espace"><ArrowLeft size={16} aria-hidden="true" /> Tous les élèves suivis</Link>
  );

  if (error) {
    return (
      <div className="fl-page lc-enter">
        {back}
        {error.status === 404 || error.status === 403 ? (
          <EmptyState icon={<Lock size={24} />} title="Ce suivi n’est plus actif"
            description="Le lien a pris fin ou le compte de l’élève n’est plus actif : sa synthèse n’est plus visible. Vos échanges restent dans « Messages » tant qu’ils existent."
            action={<Link className="btn btn-outline" to="/espace">Retour au suivi</Link>} />
        ) : (
          <div className="fl-error">
            <p className="inline-message warning" role="alert">{error.text}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}><RefreshCw size={15} aria-hidden="true" /> Réessayer</button>
          </div>
        )}
      </div>
    );
  }
  if (!view) return <div className="fl-page">{back}<SkeletonCard lines={5} label="Chargement de la synthèse…" /></div>;

  const first = firstNameOf(view.learner.displayName);
  const href = threadHref(learnerId, 'follower', profile.id);
  const relation = link ? relationLabels[link.relation].label : null;

  return (
    <div className="fl-page fl-summary lc-enter">
      {back}
      <SummaryHero view={view} relation={relation} since={link?.since ?? null}
        actions={(
          <>
            <Link className="btn btn-primary fl-write" to={href}>
              <MessageCircle size={17} aria-hidden="true" /> Écrire à {first}
              {view.thread.unread > 0 && <span className="fl-unread" aria-label={plural(view.thread.unread, 'message non lu', 'messages non lus')}>{view.thread.unread}</span>}
            </Link>
            <button type="button" className="btn btn-outline" onClick={() => setSeeing(true)}>
              <Eye size={17} aria-hidden="true" /> Ce que vous voyez
            </button>
          </>
        )} />

      <div className="fl-grid lc-stagger">
        <LevelCard view={view} />
        <WeekCard view={view} />
        <CompetencesCard view={view} />
        <MockCard view={view} />
        <MilestonesCard view={view} />
        {/* EVO-137 : rencontres en visio avec le professeur (élève de moins de 15 ans). */}
        {view.meetings && <MeetingsCard meetings={view.meetings} />}
      </div>

      <footer className="fl-summary-foot">
        <p className="fl-freshness">
          <RefreshCw size={14} aria-hidden="true" />
          {view.freshness?.syncedAt ? `Données mises à jour ${sinceMoment(view.freshness.syncedAt).toLowerCase()}` : 'Données mises à jour régulièrement'}
        </p>
        {link && (link.imposed ? (
          <p className="fl-note"><Lock size={15} aria-hidden="true" />Ce suivi a été mis en place par le professeur de {first} : pour l’arrêter, écrivez à l’équipe LinguaKlar.</p>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm fl-danger" onClick={() => setLeaving(true)}>
            <LogOut size={15} aria-hidden="true" /> Ne plus suivre {first}
          </button>
        ))}
      </footer>

      {seeing && <WhatYouSee onClose={() => setSeeing(false)} name={first} />}
      {leaving && (
        <Dialog title={`Ne plus suivre ${first} ?`} onClose={() => setLeaving(false)}>
          <div className="fl-confirm">
            <p>Vous ne verrez plus ses progrès et ne pourrez plus lui écrire. {first} pourra vous inviter de nouveau.</p>
            <div className="fl-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setLeaving(false)}>Continuer à suivre</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void leave()}>Ne plus suivre</button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** En-tête : photo, nom, lien, objectif (niveau, date, certificat, date d'examen), professeur, actions. */
function SummaryHero({ view, relation, since, actions }: { view: FollowerView; relation: string | null; since: string | null; actions: ReactNode }) {
  const objective = view.objective;
  return (
    <section className="fl-hero" aria-label={`Synthèse de ${view.learner.displayName}`}>
      <div className="fl-hero-main">
        <Avatar name={view.learner.displayName} src={view.learner.photoUrl} id={view.learner.id} size={76} />
        <div className="fl-hero-text">
          <h1>{view.learner.displayName}</h1>
          <OnlineBadge id={view.learner.id} />
          <p className="fl-hero-sub">
            {relation ? `${relation} · suivi depuis le ${dayText(since)}` : since ? `Vous suivez ses progrès depuis le ${dayText(since)}` : 'Vous suivez ses progrès'}
          </p>
          <ul className="fl-hero-facts">
            {objective?.targetLevel && (
              <li><Target size={15} aria-hidden="true" /><span>Niveau visé <strong>{objective.targetLevel}</strong>{objective.targetDate && <> d’ici le {dayText(objective.targetDate)}</>}</span></li>
            )}
            <li><GraduationCap size={15} aria-hidden="true" /><span>{view.teacher ? <>Professeur : {view.teacher.displayName}
              {view.teacher.certificatePending && <> <TitlePendingMention /></>}</> : 'Apprend en autonomie'}</span></li>
          </ul>
          {/* Certificat visé : seulement celui de la synthèse (Suivi), en lecture seule ; aucune route d'Apprentissage. */}
          <CertificateGoalLine certificate={objective?.targetCertificate as TargetCertificate | null | undefined} examDate={objective?.examDate ?? null}
            disclaimer="goal" className="fl-hero-certificate" />
        </div>
      </div>
      <div className="fl-hero-actions">{actions}</div>
    </section>
  );
}

function LevelCard({ view }: { view: FollowerView }) {
  const level = view.level;
  if (!level) {
    return (
      <Card title="Niveau en cours" icon={<TrendingUp size={18} />} className="fl-level-card">
        <p className="fl-muted">Le parcours n’a pas encore commencé : la progression apparaîtra dès la première séance.</p>
      </Card>
    );
  }
  const status = followStatusLabels[level.status];
  const planned = view.week.sessionsPlanned;
  return (
    <Card title="Niveau en cours" icon={<TrendingUp size={18} />} className="fl-level-card" action={<Badge tone={status.tone}>{status.label}</Badge>}>
      <div className="fl-level-body">
        <ProgressRing value={level.progressPercent} size={104} stroke={10} color={ringColors[level.status]}
          label={`Niveau ${level.code} : ${level.progressPercent} % parcouru`}>
          <span className="fl-ring-label"><strong>{level.code}</strong><small>{level.progressPercent} %</small></span>
        </ProgressRing>
        <div className="fl-level-text">
          <strong>{levelLabel(level.code)}</strong>
          {level.title && !levelLabel(level.code).includes(level.title) && <span className="fl-muted">{level.title}</span>}
          <ul className="fl-level-facts">
            <li><CalendarDays size={15} aria-hidden="true" />
              <span>Cette semaine : <strong>{planned ? `${view.week.sessionsDone} / ${plural(planned, 'séance', 'séances')}` : plural(view.week.sessionsDone, 'séance', 'séances')}</strong></span></li>
            <li className={view.lateSessions ? 'is-late' : undefined}><Timer size={15} aria-hidden="true" />
              <span>{view.lateSessions ? <>En retard : <strong>{plural(view.lateSessions, 'séance', 'séances')}</strong></> : 'Aucune séance en retard'}</span></li>
            {view.streak && (view.streak.current > 0 || view.streak.best > 0) && (
              <li className="fl-streak"><StreakChip current={view.streak.current} best={view.streak.best} compact />
                <span>{view.streak.current ? 'jours prévus tenus d’affilée' : `Record : ${plural(view.streak.best, 'jour', 'jours')}`}</span></li>
            )}
            {view.nextDueDate && (
              <li><CalendarClock size={15} aria-hidden="true" /><span>Prochaine échéance : <strong>{capitalize(weekdayLong.format(dateOf(view.nextDueDate)))}</strong></span></li>
            )}
          </ul>
        </div>
      </div>
    </Card>
  );
}

function WeekCard({ view }: { view: FollowerView }) {
  const days = view.week.days ?? [];
  const weeks = view.weeks;
  return (
    <Card title="Temps de travail" icon={<Timer size={18} />} className="fl-week"
      description={`${formatMinutes(view.week.minutes)} ces 7 derniers jours`}>
      <div className="fl-bars-pair">
      {days.length > 0 && (
        <div className="fl-bars">
          <h3>7 derniers jours</h3>
          <Bars label="Minutes de travail des 7 derniers jours" height={124}
            data={days.map((day, index) => ({
              label: index === days.length - 1 ? 'auj.' : weekdayShort.format(dateOf(day.date)).replace('.', ''),
              value: day.minutes, display: day.minutes ? `${day.minutes}` : '0', muted: day.minutes === 0,
            }))} />
        </div>
      )}
      {weeks.length > 0 && (
        <div className="fl-bars">
          <h3>4 dernières semaines</h3>
          <Bars label="Minutes de travail par semaine" height={124}
            data={weeks.map((week, index) => ({
              label: index === weeks.length - 1 ? 'Cette sem.' : shortDate(week.weekStart),
              value: week.minutes, display: formatMinutes(week.minutes).replace(' min', ' m'), muted: index !== weeks.length - 1,
            }))} />
        </div>
      )}
      </div>
      {!days.length && !weeks.length && <p className="fl-muted">Aucune activité enregistrée pour l’instant.</p>}
    </Card>
  );
}

function CompetencesCard({ view }: { view: FollowerView }) {
  return (
    <Card title="Compétences" icon={<ListChecks size={18} />} className="fl-competences" description="Moyenne des exercices notés, par compétence">
      {view.competences.length ? (
        <ul className="fl-skills">
          {view.competences.map((item) => (
            <li key={item.competence} className={`fl-skill${item.percent >= 75 ? ' is-strong' : item.percent < 50 ? ' is-weak' : ''}`}>
              <span>{competenceLabels[item.competence] ?? capitalize(item.competence.replace(/-/g, ' '))}</span>
              <strong>{item.percent} %</strong>
              <i aria-hidden="true" style={{ ['--p' as string]: `${item.percent}%` }} />
            </li>
          ))}
        </ul>
      ) : <p className="fl-muted">Les pourcentages apparaîtront après les premiers exercices notés.</p>}
    </Card>
  );
}

function MockCard({ view }: { view: FollowerView }) {
  const last = view.mockExams.last;
  return (
    <Card title="Examens blancs" icon={<ClipboardCheck size={18} />} className="fl-mock"
      action={<span className="fl-count">{view.mockExams.count}</span>}>
      {last ? (
        <>
          <p className="fl-muted">Dernier examen : {mockFamilyLabels[last.family] ?? last.family} {last.levelCode}</p>
          <ul className="fl-sections">
            {last.sections.map((section) => (
              <li key={section.section}>
                <span>{mockSectionLabels[section.section] ?? section.section}</span>
                <span className="fl-meter" aria-hidden="true"><i style={{ width: `${section.percent}%` }} /></span>
                <strong>{section.percent} %</strong>
              </li>
            ))}
          </ul>
        </>
      ) : <p className="fl-muted">Aucun examen blanc pour l’instant : ils entraînent aux épreuves des certificats.</p>}
    </Card>
  );
}

/** Rencontres en visio avec le professeur : nombre, date de la dernière et dernier compte rendu (EVO-137). */
function MeetingsCard({ meetings }: { meetings: NonNullable<FollowerView['meetings']> }) {
  return (
    <Card title="Rencontres" icon={<Video size={18} />} className="fl-meetings" action={<span className="fl-count">{meetings.held}</span>}
      description="Rencontres en visio avec son professeur">
      <div className="mt-follow">
        <p className="fl-muted">{meetings.held
          ? `${plural(meetings.held, 'rencontre tenue', 'rencontres tenues')}${meetings.lastHeldAt ? ` · dernière le ${meetingDay(meetings.lastHeldAt)}` : ''}`
          : 'Aucune rencontre tenue pour l’instant.'}</p>
        {meetings.lastReport && (
          <blockquote className="mt-report"><MessageSquareQuote size={15} aria-hidden="true" />
            <p><strong>Compte rendu{meetings.lastReportAt ? ` du ${meetingDay(meetings.lastReportAt)}` : ''} : </strong>{meetings.lastReport}</p></blockquote>
        )}
      </div>
    </Card>
  );
}

function MilestonesCard({ view }: { view: FollowerView }) {
  const items: TimelineEntry[] = view.milestones.map((milestone, index) => {
    const Icon = milestoneIcons[milestone.kind] ?? Check;
    return {
      id: `${milestone.kind}-${milestone.date}-${index}`, title: milestone.label, meta: capitalize(dayText(milestone.date)),
      icon: <Icon size={13} />, tone: milestone.kind === 'path_started' ? 'brand' : 'success',
    };
  });
  return (
    <Card title="Étapes franchies" icon={<Flag size={18} />} className="fl-milestones">
      {items.length ? <Timeline items={items} /> : <p className="fl-muted">Les étapes franchies (niveau validé, examen blanc…) s’afficheront ici.</p>}
    </Card>
  );
}

/** « Ce que vous voyez » : la liste blanche de la synthèse et ce qui n'est jamais montré. */
export function WhatYouSee({ onClose, name }: { onClose: () => void; name?: string }) {
  return (
    <Drawer title="Ce que vous voyez" description={`Le suivi respecte la vie privée de ${name ?? 'l’élève'} : vous voyez ses progrès, jamais son travail.`} onClose={onClose}>
      <div className="fl-privacy">
        <section>
          <h3><Eye size={17} aria-hidden="true" /> Vous voyez</h3>
          <ul>{followerSees.map((item) => <li key={item}><Check size={15} aria-hidden="true" />{item}</li>)}</ul>
        </section>
        <section className="is-never">
          <h3><EyeOff size={17} aria-hidden="true" /> Vous ne voyez jamais</h3>
          <ul>{followerNeverSees.map((item) => <li key={item}><Lock size={15} aria-hidden="true" />{item}</li>)}</ul>
        </section>
      </div>
    </Drawer>
  );
}
