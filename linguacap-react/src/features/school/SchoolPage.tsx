/**
 * « Mon école » (EVO-098 à EVO-101), page `/espace/ecole` de l'élève et du professeur, onglet choisi par `?onglet=`.
 * EVO-145 : le fil de l'école et les messages entre élèves sont dans les messages (onglets « École » et « Personnes ») ;
 * les anciennes adresses (`?onglet=fil`, `?onglet=messages[&eleve=]`, liens d'avis déjà envoyés) y mènent.
 * - Sans école : rejoindre (code, recherche et demande) ou, pour un professeur, créer une école.
 * - Demande en attente : l'école demandée, retrait possible.
 * - Membre : professeur (présentation, membres, demandes, réglages du principal, classement en lecture, journal) ; élève
 *   (camarades, classement, présentation de l'école).
 * La page relit l'école à chaque signal `school` (adhésion, réglages, fil, classement) et relance la lecture du profil
 * quand l'école, le rôle, la couleur ou le logo du profil ne sont plus à jour.
 * Vague 2 (EVO-103 à EVO-106) : le professeur est averti, avant de rejoindre ou de créer une école, que ses élèves l'y
 * suivent (`GET /schools/join-impact`) ; les invitations reçues d'un principal s'affichent en tête (accepter ou refuser) ;
 * le principal invite des professeurs (onglet « Membres ») ; le professeur qui part apprend que ses élèves restent ;
 * l'élève dont le professeur enseigne dans l'école la quitte par « Mon contrat ».
 */
import { useEffect, useRef } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpenText, Inbox, NotebookTabs, School, Settings2, Trophy, Users, UsersRound } from 'lucide-react';
import { SchoolClassesPanel } from '../classes/class-parts';
import '../classes/classes.css';
import { PageHeading } from '../../components/ui';
import { Callout, Card, SkeletonCard, TabPanel, Tabs, type TabItem } from '../../design/kit';
import type { Profile } from '../../integration/api';
import { useLive } from '../../integration/live';
import { fetchMySchool, type SchoolDetail } from '../../integration/schools';
import { fetchSchoolJournal } from '../../integration/journal';
import { JournalList } from '../journal/JournalList';
import { errorText } from '../exchanges/common';
import { NoSchool, PendingSchool, ReceivedInvitations } from './school-join';
import { memberCounts, refreshProfile, RoleBadge, SchoolMark } from './school-parts';
import { ClassmatesPanel, RankingPanel } from './school-ranking';
import { LeaveCard, TeacherMembers, TeacherPresentation, TeacherRequests, TeacherSettings } from './school-teacher';
import { GamesLinks } from '../games/GamesLinks';
import { peerThreadLink, SCHOOL_WALL_LINK } from '../../integration/exchanges';
import './school.css';

const signatureOf = (school: { id: string; status?: string; role?: string; color: string; logoUrl: string | null; name: string } | null) => (
  school ? [school.id, school.status, school.role, school.color, school.logoUrl ?? '', school.name].join('|') : 'none'
);

/** Le profil (navigation, couleur, logo) suit l'école lue ici : relu une fois par changement constaté. */
function useProfileSync(profile: Profile, school: SchoolDetail | null | undefined) {
  const asked = useRef('');
  const read = school === undefined ? '' : signatureOf(school && school.me
    ? { id: school.id, status: school.me.status, role: school.me.role, color: school.color, logoUrl: school.logoUrl, name: school.name } : null);
  const held = signatureOf(profile.school ?? null);
  useEffect(() => {
    if (!read || read === held || asked.current === read) return;
    asked.current = read;
    refreshProfile();
  }, [read, held]);
}

function SchoolHeader({ school }: { school: SchoolDetail }) {
  return (
    <div className="sc-identity">
      <SchoolMark school={school} size={44} />
      <span className="sc-identity-text">
        <p>{memberCounts(school)}</p>
      </span>
      {school.me && <RoleBadge role={school.me.role} />}
    </div>
  );
}

function SchoolInfo({ token, school, viewer, onChange }: {
  token: string; school: SchoolDetail; viewer: Pick<Profile, 'id' | 'teacherId'>; onChange: (school: SchoolDetail | null) => void;
}) {
  return (
    <div className="sc-grid">
      <Card title="Présentation" icon={<BookOpenText size={18} />}>
        <div className="sc-identity">
          <SchoolMark school={school} size={56} />
          <span className="sc-identity-text">
            <h2>{school.name}</h2>
            <p>{memberCounts(school)}</p>
            {school.principal && <p>Principal : <span translate="no">{school.principal.displayName}</span></p>}
          </span>
        </div>
        <p className={`sc-description${school.description ? '' : ' is-empty'}`} translate={school.description ? 'no' : undefined}>
          {school.description || 'Aucune présentation pour le moment.'}
        </p>
      </Card>
      <Card title="Professeurs" icon={<UsersRound size={18} />}>
        <ul className="sc-people" aria-label="Professeurs de l’école">
          {(school.teachers ?? []).map((teacher) => (
            <li key={teacher.id} className="sc-person">
              <span className="sc-person-main"><strong translate="no">{teacher.displayName}</strong></span>
              <span className="sc-person-actions"><RoleBadge role={teacher.role} /></span>
            </li>
          ))}
        </ul>
      </Card>
      <LeaveCard token={token} school={school} viewer={viewer} onChange={onChange} />
    </div>
  );
}

type TabId = 'presentation' | 'membres' | 'demandes' | 'reglages' | 'camarades' | 'classement' | 'journal' | 'classes';

/** Anciennes adresses du fil et des messages entre élèves (EVO-145) : vers les onglets « École » et « Personnes » des messages. */
function movedTab(search: URLSearchParams): string | null {
  const tab = search.get('onglet');
  if (tab === 'fil') return SCHOOL_WALL_LINK;
  if (tab !== 'messages') return null;
  const peer = search.get('eleve');
  return peer && /^[0-9a-f-]{36}$/i.test(peer) ? peerThreadLink(peer) : '/espace/messages?onglet=personnes';
}

export function SchoolPage({ token, profile }: { token: string; profile: Profile }) {
  const [search] = useSearchParams();
  const moved = movedTab(search);
  if (moved) return <Navigate to={moved} replace />;
  return <SchoolSections token={token} profile={profile} />;
}

function SchoolSections({ token, profile }: { token: string; profile: Profile }) {
  const live = useLive<SchoolDetail | null>(`school:mine:${profile.id}`, () => fetchMySchool(token), { kinds: ['school', 'accounts'] });
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const school = live.data;
  useProfileSync(profile, school);
  const teacher = profile.role === 'teacher';
  const change = (detail: SchoolDetail | null) => live.mutate(detail);

  const heading = (description: string) => <PageHeading eyebrow="Mon école" title={school?.me?.status === 'active' ? school.name : 'Mon école'} description={description} />;

  if (live.loading) return <div className="sc-page">{heading('Votre école sur LinguaKlar.')}<SkeletonCard lines={4} label="Chargement de votre école…" /></div>;
  if (school === undefined) {
    return (
      <div className="sc-page">
        {heading('Votre école sur LinguaKlar.')}
        <Callout tone="warning">{live.error ? errorText(live.error) : 'Votre école est momentanément indisponible.'}</Callout>
      </div>
    );
  }
  if (school === null || !school.me) {
    return (
      <div className="sc-page">
        {heading(teacher
          ? 'Rejoignez l’école où vous enseignez, ou créez la vôtre : professeurs et élèves y partagent un fil, un classement et une couleur.'
          : 'Rejoignez votre école : vous y retrouvez vos camarades, le fil de l’école et le classement de votre niveau.')}
        <NoSchool token={token} teacher={teacher} viewerId={profile.id} onDone={change} />
      </div>
    );
  }
  if (school.me.status === 'pending') {
    return (
      <div className="sc-page">
        {heading('Votre demande d’adhésion attend la réponse de l’école.')}
        {teacher && <ReceivedInvitations token={token} viewerId={profile.id} onDone={change} />}
        <PendingSchool token={token} school={school} onDone={change} />
      </div>
    );
  }

  const settings = school.settings;
  const principal = school.me.role === 'principal';
  const tabs: TabItem[] = teacher ? [
    { id: 'presentation', label: 'Présentation', icon: <School size={16} aria-hidden="true" /> },
    { id: 'membres', label: 'Membres', icon: <UsersRound size={16} aria-hidden="true" /> },
    // Lot A (EVO-120) : classes de l'école.
    { id: 'classes', label: 'Classes', icon: <Users size={16} aria-hidden="true" /> },
    { id: 'demandes', label: 'Demandes', icon: <Inbox size={16} aria-hidden="true" />, count: school.requests?.length || undefined },
    ...(settings?.rankingEnabled ? [{ id: 'classement', label: 'Classement', icon: <Trophy size={16} aria-hidden="true" /> }] : []),
    { id: 'journal', label: 'Journal', icon: <NotebookTabs size={16} aria-hidden="true" /> },
    ...(principal ? [{ id: 'reglages', label: 'Réglages', icon: <Settings2 size={16} aria-hidden="true" /> }] : []),
  ] : [
    { id: 'camarades', label: 'Camarades', icon: <UsersRound size={16} aria-hidden="true" /> },
    ...(settings?.rankingEnabled ? [{ id: 'classement', label: 'Classement', icon: <Trophy size={16} aria-hidden="true" /> }] : []),
    { id: 'presentation', label: 'L’école', icon: <School size={16} aria-hidden="true" /> },
  ];
  const asked = search.get('onglet') as TabId | null;
  const tab = (tabs.some((item) => item.id === asked) ? asked : tabs[0].id) as TabId;
  const choose = (id: string) => {
    const next = new URLSearchParams(search);
    next.set('onglet', id);
    setSearch(next, { replace: true });
  };

  // Journal de l'école (EVO-099) : actions des professeurs de l'école, filtrables par professeur, élève et dates.
  const journal = (
    <JournalList label="Journal de l’école"
      read={(filters, cursor) => fetchSchoolJournal(token, school.id, filters, cursor)}
      filters={{
        actors: (school.teachers ?? []).map((member) => ({ id: member.id, name: member.displayName })),
        learners: (school.learners ?? []).map((member) => ({ id: member.id, name: member.displayName })),
        dates: true,
      }}
      learnerHref={(id) => `/espace/eleves/${encodeURIComponent(id)}?onglet=historique`}
      emptyTitle="Aucune action pour le moment"
      emptyDescription="Les actions des professeurs de l’école auprès de ses élèves s’afficheront ici." />
  );

  return (
    <div className="sc-page">
      <PageHeading eyebrow="Mon école" title={school.name} action={<SchoolHeader school={school} />} />
      <Tabs tabs={tabs} value={tab} onChange={(id) => choose(id)} label="Sections de l’école" idPrefix="sc" />
      <TabPanel id={tab} idPrefix="sc">
        {teacher ? (
          <>
            {tab === 'presentation' && <TeacherPresentation token={token} school={school} viewer={profile} onChange={change} />}
            {tab === 'membres' && <TeacherMembers token={token} school={school} onChange={change} />}
            {tab === 'classes' && <SchoolClassesPanel token={token} schoolId={school.id} />}
            {tab === 'demandes' && <TeacherRequests token={token} school={school} onChange={change} />}
            {tab === 'reglages' && <TeacherSettings token={token} school={school} onChange={change} />}
            {tab === 'classement' && <RankingPanel token={token} school={school} learner={false} />}
            {tab === 'classement' && <GamesLinks schoolId={school.id} teacher />}
            {tab === 'journal' && journal}
          </>
        ) : (
          <>
            {tab === 'camarades' && (profile.classCount ?? 0) > 0 && (
              <p className="cl-hint"><Link className="text-link" to="/espace/classes">Mes classes</Link> : vos camarades de classe et le classement de chaque classe.</p>
            )}
            {tab === 'camarades' && <ClassmatesPanel token={token} school={school} onWrite={(learnerId) => navigate(peerThreadLink(learnerId))} />}
            {tab === 'classement' && <RankingPanel token={token} school={school} learner />}
            {tab === 'classement' && <GamesLinks schoolId={school.id} teacher={false} />}
            {tab === 'presentation' && <SchoolInfo token={token} school={school} viewer={profile} onChange={change} />}
          </>
        )}
      </TabPanel>
    </div>
  );
}
