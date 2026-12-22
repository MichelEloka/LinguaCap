/**
 * Page d'une classe `/espace/classes/:classId` (EVO-120, plan §2.5), onglet choisi par `?onglet=` :
 * - Élèves et progression (tableau pour le personnel, fiches pour l'élève) ;
 * - Classement (progression ou semaine, sans filtre de niveau) ;
 * - Discussion (lien vers la messagerie de la classe, `/espace/messages?conversation=class:<id>`) ;
 * - Jeux (classements et défis de la classe, lot B) ; Quiz (quiz en direct, lot C, professeurs) : simples liens ;
 * - Réglages (gestionnaires) : nom, niveau, responsable, membres, propositions, archivage.
 * La fiche se relit à chaque signal `classes` ; une classe archivée disparaît pour ses élèves (404).
 */
import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Dices, Gamepad2, MessagesSquare, Presentation, Settings2, Swords, Trophy, UsersRound } from 'lucide-react';
import { PageHeading } from '../../components/ui';
import { Callout, Card, SkeletonCard, TabPanel, Tabs, type TabItem } from '../../design/kit';
import type { Profile } from '../../integration/api';
import { useLive } from '../../integration/live';
import {
  CLASSES_PATH, archiveReasonLabels, classLinks, classModeLabels, classRoleLabels, fetchClass, type ClassDetail,
} from '../../integration/classes';
import { errorText } from '../exchanges/common';
import { ClassmatesPanel, ClassRankingPanel, ClassTags } from './class-parts';
import { ClassSettings } from './class-settings';
import './classes.css';
import '../school/school.css';

type TabId = 'eleves' | 'classement' | 'discussion' | 'jeux' | 'quiz' | 'reglages';

function LinkCard({ icon, title, text, to, action }: { icon: ReactNode; title: string; text: string; to: string; action: string }) {
  return (
    <Card title={title} icon={icon}>
      <p className="cl-hint">{text}</p>
      <div className="sc-row"><Link className="btn btn-outline btn-sm" to={to}>{action}</Link></div>
    </Card>
  );
}

export function ClassPage({ token, profile }: { token: string; profile: Profile }) {
  const { classId = '' } = useParams();
  const [search, setSearch] = useSearchParams();
  const live = useLive<ClassDetail>(`classes:detail:${classId}`, () => fetchClass(token, classId), { kinds: ['classes', 'school'] });
  const clazz = live.data;
  const back = <Link to={CLASSES_PATH} className="text-link"><ArrowLeft size={15} aria-hidden="true" /> Mes classes</Link>;

  if (live.loading) return <div className="cl-page">{back}<SkeletonCard lines={5} label="Chargement de la classe…" /></div>;
  if (!clazz) {
    return (
      <div className="cl-page">
        {back}
        <PageHeading eyebrow="Classe" title="Classe indisponible" />
        <Callout tone="warning">{live.error ? errorText(live.error) : 'Cette classe est momentanément indisponible.'}</Callout>
      </div>
    );
  }

  const learner = clazz.me.role === 'learner';
  const teaching = clazz.me.role === 'teacher' || clazz.me.role === 'principal' || profile.role === 'teacher';
  const tabs: TabItem[] = [
    { id: 'eleves', label: 'Élèves et progression', icon: <UsersRound size={16} aria-hidden="true" />, count: clazz.learners.length },
    { id: 'classement', label: 'Classement', icon: <Trophy size={16} aria-hidden="true" /> },
    ...(clazz.archivedAt ? [] : [
      { id: 'discussion', label: 'Discussion', icon: <MessagesSquare size={16} aria-hidden="true" /> },
      { id: 'jeux', label: 'Jeux', icon: <Gamepad2 size={16} aria-hidden="true" /> },
      ...(teaching && !learner ? [{ id: 'quiz', label: 'Quiz', icon: <Presentation size={16} aria-hidden="true" /> }] : []),
    ]),
    ...(clazz.me.canManage ? [{ id: 'reglages', label: 'Réglages', icon: <Settings2 size={16} aria-hidden="true" /> }] : []),
  ];
  const asked = search.get('onglet') as TabId | null;
  const tab = (tabs.some((item) => item.id === asked) ? asked : tabs[0].id) as TabId;
  const choose = (id: string) => {
    const next = new URLSearchParams(search);
    next.set('onglet', id);
    setSearch(next, { replace: true });
  };
  const facts = (
    <span className="cl-head-facts">
      <ClassTags clazz={clazz} />
      <span className="cl-hint">{classRoleLabels[clazz.me.role]}</span>
    </span>
  );

  return (
    <div className="cl-page">
      {back}
      <PageHeading eyebrow={clazz.school ? `Classe · ${clazz.school.name}` : 'Classe personnelle'} title={clazz.name}
        description={`${classModeLabels[clazz.mode]} · niveau ${clazz.levelCode} · responsable : ${clazz.owner.name}`} action={facts} />
      {clazz.description && <p className="sc-description" translate="no">{clazz.description}</p>}
      {clazz.archivedAt && (
        <Callout tone="info" title="Classe archivée">
          {clazz.archiveReason ? archiveReasonLabels[clazz.archiveReason] : 'Archivée'}. Ses élèves ne la voient plus.
          {clazz.me.canManage && clazz.archiveReason !== 'school_deleted' && clazz.archiveReason !== 'owner_erased' && ' Vous pouvez la rétablir dans « Réglages ».'}
        </Callout>
      )}
      <Tabs tabs={tabs} value={tab} onChange={choose} label="Sections de la classe" idPrefix="cl" />
      <TabPanel id={tab} idPrefix="cl">
        {tab === 'eleves' && <ClassmatesPanel token={token} clazz={clazz} staff={!learner} />}
        {tab === 'classement' && <ClassRankingPanel token={token} clazz={clazz} learner={learner} />}
        {tab === 'discussion' && (
          <LinkCard icon={<MessagesSquare size={18} />} title="Discussion de la classe" to={classLinks.discussion(clazz.id)}
            text="Un fil réservé aux membres de la classe : élèves et professeurs y échangent ; chacun peut signaler un message."
            action="Ouvrir la discussion" />
        )}
        {tab === 'jeux' && (
          <div className="cl-links">
            <LinkCard icon={<Dices size={18} />} title="Classements des jeux" to={classLinks.leaderboards(clazz.id)}
              text="Les meilleurs scores de la classe, jeu par jeu, cette semaine et depuis toujours." action="Voir les classements" />
            <LinkCard icon={<Swords size={18} />} title="Défis" to={classLinks.challenges(clazz.id)}
              text={learner ? 'Défiez la classe ou un camarade, et relevez les défis reçus.' : 'Lancez un défi à toute la classe.'}
              action={learner ? 'Voir les défis' : 'Lancer un défi'} />
          </div>
        )}
        {tab === 'quiz' && (
          <LinkCard icon={<Presentation size={18} />} title="Quiz en direct" to={classLinks.quiz(clazz.id)}
            text="Lancez un quiz en direct pour la classe : les élèves rejoignent la partie avec un code." action="Lancer un quiz" />
        )}
        {tab === 'reglages' && <ClassSettings token={token} clazz={clazz} onChange={(next) => live.mutate(next)} />}
      </TabPanel>
    </div>
  );
}
