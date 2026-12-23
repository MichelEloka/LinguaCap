/**
 * Rencontres en ligne (EVO-137) : page « Mes rencontres » de l'élève (/espace/rencontres), agenda « Rencontres » du
 * professeur (/espace/rencontres) et cartes reprises ailleurs : accueil (invitation après le contrat, proposition à
 * accepter, prochaine rencontre avec « Rejoindre »), contrat, planning et statistiques.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck2, CalendarClock, ClipboardPen, Inbox, UserRound, Video } from 'lucide-react';
import { Badge, PageHeading } from '../../components/ui';
import { Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { useLive } from '../../integration/live';
import {
  joinSoon, meetingDay, meetingsApi, meetingWhen, parisParts, rhythmText,
  type LearnerMeetings, type Meeting, type MeetingAgenda, type MeetingAgendaItem,
} from '../../integration/meetings';
import { errorText } from '../onboarding/onboarding-kit';
import {
  DateTile, JoinLink, MeetingPlanner, ReportDialog, ServiceLabel, slotText, useLearnerMeetings,
} from './meeting-parts';
import { MeetingInvite, MeetingsPanel, MeetingStatsLine } from './MeetingsPanel';
import { CalendarLink } from '../calendar/CalendarLink';

// --- « Plus tard » ---------------------------------------------------------------------------------------------------------

const LATER_DAYS = 7;
const laterKey = (learnerId: string) => `linguacap.meetings-later.${learnerId}`;
/** L'invitation a été remise à plus tard il y a moins de sept jours (sur cet appareil). */
export function postponed(learnerId: string) {
  try {
    const at = Number(window.localStorage.getItem(laterKey(learnerId)) ?? 0);
    return at > 0 && Date.now() - at < LATER_DAYS * 86_400_000;
  } catch {
    return false;
  }
}
export function postpone(learnerId: string) {
  try { window.localStorage.setItem(laterKey(learnerId), String(Date.now())); } catch { /* stockage indisponible : l'invitation revient */ }
}

/** Prochaine rencontre prévue (pas encore terminée), ou undefined. */
export const nextMeeting = (data: LearnerMeetings | undefined) => data?.upcoming.find((meeting) => meeting.status === 'planned');

// --- Élève ------------------------------------------------------------------------------------------------------------------

export function LearnerMeetingsPage({ token }: { token: string }) {
  return (
    <div className="ld-page lc-enter">
      <PageHeading title="Mes rencontres" description="Vos rencontres en visio avec votre professeur : recommandées, au moins une par semaine de préférence. Heures de Paris."
        action={<CalendarLink />} />
      <MeetingsPanel token={token} />
    </div>
  );
}

/**
 * Carte de l'accueil et du contrat : proposition à accepter, prochaine rencontre (« Rejoindre la rencontre ») ou, une fois
 * le contrat signé et sans rencontre, l'invitation à fixer une première rencontre (« Plus tard » la masque sept jours).
 * Rien pour un élève sans professeur.
 */
export function MeetingHomeCard({ token, contractSigned, compact = false }: { token: string; contractSigned: boolean; compact?: boolean }) {
  const live = useLearnerMeetings(token);
  const toast = useToast();
  const [planning, setPlanning] = useState(false);
  const [, setLater] = useState(0);
  const data = live.data;
  if (!data || !data.accompanied || data.viewerParty !== 'learner') return null;
  const series = data.series && data.series.status !== 'stopped' ? data.series : null;
  const teacher = data.teacherName ?? 'votre professeur';
  const next = nextMeeting(data);
  const planner = planning && (
    <MeetingPlanner token={token} party="learner" otherName={teacher} title="Proposer une première rencontre" onClose={() => setPlanning(false)}
      onDone={(view) => { live.mutate(view); setPlanning(false); toast('Proposition envoyée à votre professeur.'); }} />
  );
  if (series?.proposal?.canAccept) {
    return (
      <section className={`mt-banner lc-enter${compact ? ' is-compact' : ''}`} aria-labelledby="mt-banner-title">
        <span className="mt-invite-icon" aria-hidden="true"><Video size={22} /></span>
        <div className="mt-banner-text">
          <p className="mt-kicker">Rencontres en visio · votre réponse est attendue</p>
          <h2 id="mt-banner-title">{series.terms ? `${teacher} propose de changer vos rencontres` : `${teacher} vous propose des rencontres en visio`}</h2>
          <p>{rhythmText(series.proposal.terms)}</p>
        </div>
        <Link className="btn btn-primary mt-banner-action" to="/espace/rencontres">Voir la proposition <ArrowRight size={16} aria-hidden="true" /></Link>
      </section>
    );
  }
  if (next) {
    const soon = joinSoon(next, new Date());
    return (
      <section className={`mt-banner is-next lc-enter${compact ? ' is-compact' : ''}`} aria-labelledby="mt-next-title">
        <span className="mt-invite-icon" aria-hidden="true"><Video size={22} /></span>
        <div className="mt-banner-text">
          <p className="mt-kicker">Prochaine rencontre en visio{soon ? ' · bientôt' : ''}</p>
          <h2 id="mt-next-title">{meetingWhen(next.startsAt)}</h2>
          <p>Avec {teacher} · {next.durationMinutes} min · {next.link ? <ServiceLabel service={next.service} link={next.link} /> : 'lien à venir'}</p>
        </div>
        <div className="mt-banner-actions">
          {next.link ? <JoinLink meeting={next} prominent /> : null}
          <Link className="btn btn-ghost" to="/espace/rencontres">Mes rencontres</Link>
        </div>
      </section>
    );
  }
  if (!series && contractSigned && !postponed(data.learnerId)) {
    return (
      <>
        <MeetingInvite party="learner" otherName={teacher} compact={compact} onPlan={() => setPlanning(true)}
          onLater={() => { postpone(data.learnerId); setLater((value) => value + 1); toast('D’accord : vous retrouverez l’invitation dans « Mes rencontres ».'); }} />
        {planner}
      </>
    );
  }
  return planner || null;
}

/** Planning de l'élève : ses prochaines rencontres (trois), avec « Rejoindre » et le lien vers « Mes rencontres ». */
export function PlanningMeetingsCard({ token }: { token: string }) {
  const live = useLearnerMeetings(token);
  const data = live.data;
  if (!data || !data.accompanied) return null;
  const upcoming = data.upcoming.filter((meeting) => meeting.status === 'planned').slice(0, 3);
  const series = data.series && data.series.status !== 'stopped' ? data.series : null;
  return (
    <Card className="mt-planning" title="Mes rencontres en visio" icon={<Video size={19} />}
      description={series?.terms ? rhythmText(series.terms) : 'Recommandé : au moins une rencontre par semaine avec votre professeur'}>
      {upcoming.length ? (
        <ul className="mt-list is-compact">
          {upcoming.map((meeting) => (
            <li key={meeting.id} className="mt-item">
              <DateTile iso={meeting.startsAt} />
              <div className="mt-item-main"><p className="mt-item-title"><strong>{meetingWhen(meeting.startsAt)}</strong> <span>{meeting.durationMinutes} min</span></p>
                {meeting.link && <p className="mt-item-meta"><ServiceLabel service={meeting.service} link={meeting.link} /></p>}</div>
              <div className="mt-item-actions"><JoinLink meeting={meeting} compact prominent={joinSoon(meeting, new Date())} /></div>
            </li>
          ))}
        </ul>
      ) : <p className="mt-empty">{series ? 'Aucune rencontre prévue pour le moment.' : 'Aucune rencontre fixée : proposez-en une à votre professeur.'}</p>}
      <Link className="text-link ld-card-link" to="/espace/rencontres">Gérer mes rencontres <ArrowRight size={15} aria-hidden="true" /></Link>
    </Card>
  );
}

/** « Mes statistiques » (EVO-130) et fiche de l'élève : régularité des rencontres. */
export function MeetingStatsCard({ token, learnerId }: { token: string; learnerId?: string }) {
  const live = useLearnerMeetings(token, learnerId);
  const data = live.data;
  if (!data || (!data.stats.held && !data.stats.weeks && !data.upcoming.length)) return null;
  const next = nextMeeting(data);
  return (
    <Card className="mt-stats-card" title="Rencontres en visio" icon={<Video size={19} />}
      description={next ? `Prochaine : ${meetingWhen(next.startsAt)}` : 'Aucune rencontre prévue'}>
      <MeetingStatsLine stats={data.stats} />
      {!data.stats.weeks && <p className="mt-empty">Aucune rencontre passée pour le moment.</p>}
    </Card>
  );
}

// --- Professeur --------------------------------------------------------------------------------------------------------------

interface AgendaMeeting { meeting: Meeting; item: MeetingAgendaItem }

/** Agenda du professeur : à compléter, propositions à traiter, prochaines rencontres par jour, élèves sans rencontre. */
export function TeacherMeetingsPage({ token }: { token: string }) {
  const live = useLive<MeetingAgenda>('meetings:agenda', () => meetingsApi.agenda(token), { kinds: ['meetings'], minGapMs: 1500 });
  const toast = useToast();
  const [planFor, setPlanFor] = useState<MeetingAgendaItem | null>(null);
  const [report, setReport] = useState<AgendaMeeting | null>(null);
  const data = live.data;
  const heading = <PageHeading title="Rencontres" description="Vos rencontres en visio avec vos élèves : recommandées, au moins une par semaine de préférence. Heures de Paris."
    action={<CalendarLink view="semaine" />} />;
  if (!data) {
    return (
      <div className="staff-page">{heading}
        {live.error ? <div role="alert"><Callout tone="warning" title="Agenda indisponible">{errorText(live.error)}</Callout></div>
          : <SkeletonCard lines={4} label="Chargement de l’agenda…" />}
      </div>
    );
  }
  const toReport: AgendaMeeting[] = data.learners.flatMap((item) => item.toReport.map((meeting) => ({ meeting, item })))
    .sort((a, b) => a.meeting.startsAt.localeCompare(b.meeting.startsAt));
  const proposals = data.learners.filter((item) => item.series?.proposal?.canAccept);
  const waiting = data.learners.filter((item) => item.series?.proposal?.mine);
  const upcoming: AgendaMeeting[] = data.learners.flatMap((item) => item.upcoming.map((meeting) => ({ meeting, item })))
    .sort((a, b) => a.meeting.startsAt.localeCompare(b.meeting.startsAt));
  const days = new Map<string, AgendaMeeting[]>();
  for (const entry of upcoming) {
    const day = parisParts(entry.meeting.startsAt).day;
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  // Prochaine rencontre de chaque élève : bouton « Rejoindre » entier ; les suivantes, une simple icône (liste moins chargée).
  const nextOf = new Set(data.learners.map((item) => item.upcoming.find((meeting) => meeting.status === 'planned')?.id).filter(Boolean));
  const without = data.learners.filter((item) => !item.series);
  const sheet = (learnerId: string) => `/espace/eleves/${learnerId}?onglet=rencontres`;
  const now = new Date(data.now);

  return (
    <div className="staff-page mt-agenda">
      {heading}
      {data.learners.length === 0 && <Card><p className="mt-text">Vous n’êtes le professeur référent d’aucun élève pour le moment.</p></Card>}

      {toReport.length > 0 && (
        <Card flush className="mt-list-card" title="À compléter" icon={<ClipboardPen size={19} />} description="Notez la présence et, si vous le souhaitez, un court compte rendu.">
          <ul className="mt-list">
            {toReport.map(({ meeting, item }) => (
              <li key={meeting.id} className="mt-item">
                <DateTile iso={meeting.startsAt} />
                <div className="mt-item-main">
                  <p className="mt-item-title"><strong>{item.learnerName}</strong> <span>{meetingDay(meeting.startsAt)} · {slotText(meeting)}</span></p>
                </div>
                <div className="mt-item-actions">
                  <button type="button" className="btn btn-primary btn-sm" aria-label={`Noter la rencontre avec ${item.learnerName} du ${meetingDay(meeting.startsAt)}`}
                    onClick={() => setReport({ meeting, item })}><ClipboardPen size={15} aria-hidden="true" /> Noter la rencontre</button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {(proposals.length > 0 || waiting.length > 0) && (
        <Card flush className="mt-list-card" title="Propositions" icon={<Inbox size={19} />} description="Propositions de rencontres en attente">
          <ul className="mt-list">
            {[...proposals, ...waiting].map((item) => item.series?.proposal && (
              <li key={item.learnerId} className="mt-item">
                <span className="mt-tile is-person" aria-hidden="true"><UserRound size={18} /></span>
                <div className="mt-item-main">
                  <p className="mt-item-title"><strong>{item.learnerName}</strong> <span>{rhythmText(item.series.proposal.terms)}</span></p>
                  <p className="mt-item-meta"><Badge tone={item.series.proposal.canAccept ? 'amber' : 'neutral'}>
                    {item.series.proposal.canAccept ? 'Votre réponse est attendue' : 'En attente de l’élève'}</Badge></p>
                </div>
                <div className="mt-item-actions">
                  <Link className={`btn btn-sm ${item.series.proposal.canAccept ? 'btn-primary' : 'btn-ghost'}`} to={sheet(item.learnerId)}
                    aria-label={`${item.series.proposal.canAccept ? 'Répondre' : 'Voir'} : rencontres avec ${item.learnerName}`}>
                    {item.series.proposal.canAccept ? 'Répondre' : 'Voir'}</Link>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card flush className="mt-list-card" title="Prochaines rencontres" icon={<CalendarCheck2 size={19} />}
        description={upcoming.length ? 'Les huit semaines à venir' : 'Aucune rencontre prévue'}>
        {upcoming.length ? (
          <div className="mt-days">
            {[...days.entries()].map(([day, entries]) => (
              <section key={day} className="mt-day" aria-label={meetingDay(entries[0].meeting.startsAt)}>
                <h3>{meetingDay(entries[0].meeting.startsAt)}</h3>
                <ul className="mt-list is-compact">
                  {entries.map(({ meeting, item }) => (
                    <li key={meeting.id} className={`mt-item${meeting.status === 'cancelled' ? ' is-cancelled' : ''}`}>
                      <span className="mt-time">{slotText(meeting)}</span>
                      <div className="mt-item-main">
                        <p className="mt-item-title"><Link to={sheet(item.learnerId)}><strong>{item.learnerName}</strong></Link></p>
                        <p className="mt-item-meta">
                          {meeting.status === 'cancelled' ? <Badge tone="neutral">Annulée</Badge>
                            : meeting.link ? <ServiceLabel service={meeting.service} link={meeting.link} /> : <span className="mt-muted">Lien de la visio à ajouter</span>}
                        </p>
                      </div>
                      <div className="mt-item-actions">{meeting.status === 'planned' && <JoinLink meeting={meeting} compact prominent={joinSoon(meeting, now)}
                        quiet={!nextOf.has(meeting.id)} />}</div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : <p className="mt-empty">Aucune rencontre prévue. Proposez-en une à vos élèves.</p>}
      </Card>

      {without.length > 0 && (
        <Card flush className="mt-list-card" title="Sans rencontre prévue" icon={<CalendarClock size={19} />}
          description="Recommandé : au moins une rencontre par semaine ; jamais obligatoire.">
          <ul className="mt-list">
            {without.map((item) => (
              <li key={item.learnerId} className="mt-item">
                <span className="mt-tile is-person" aria-hidden="true"><UserRound size={18} /></span>
                <div className="mt-item-main"><p className="mt-item-title"><Link to={sheet(item.learnerId)}><strong>{item.learnerName}</strong></Link></p></div>
                <div className="mt-item-actions">
                  <button type="button" className="btn btn-outline btn-sm" aria-label={`Proposer des rencontres à ${item.learnerName}`} onClick={() => setPlanFor(item)}>
                    <CalendarClock size={15} aria-hidden="true" /> Proposer</button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {planFor && (
        <MeetingPlanner token={token} party="teacher" learnerId={planFor.learnerId} otherName={planFor.learnerName}
          title={`Proposer des rencontres à ${planFor.learnerName}`} onClose={() => setPlanFor(null)}
          onDone={() => { setPlanFor(null); void live.reload(); toast(`Proposition envoyée à ${planFor.learnerName}.`); }} />
      )}
      {report && (
        <ReportDialog token={token} meeting={report.meeting} learnerName={report.item.learnerName} onClose={() => setReport(null)}
          onDone={() => { setReport(null); void live.reload(); toast('Rencontre notée.'); }} />
      )}
    </div>
  );
}
