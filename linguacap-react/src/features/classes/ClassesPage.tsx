/**
 * « Mes classes » `/espace/classes` (EVO-120, plan §2.5) : classes du professeur (création guidée, archivées à la
 * demande) ou de l'élève (ses classes actives). Liste relue à chaque signal `classes`.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, UsersRound } from 'lucide-react';
import { EmptyState, PageHeading } from '../../components/ui';
import { Callout, Card, SkeletonCard } from '../../design/kit';
import type { Profile } from '../../integration/api';
import { useLive } from '../../integration/live';
import { CLASSES_PATH, fetchClasses, type ClassSummary } from '../../integration/classes';
import { errorText } from '../exchanges/common';
import { refreshProfile } from '../school/school-parts';
import { ClassCards } from './class-parts';
import { ClassCreateWizard } from './ClassCreateWizard';
import './classes.css';
import '../school/school.css';

export function ClassesPage({ token, profile }: { token: string; profile: Profile }) {
  const navigate = useNavigate();
  const teacher = profile.role === 'teacher';
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const live = useLive<ClassSummary[]>(`classes:mine:${profile.id}:${archived}`, () => fetchClasses(token, { archived: teacher && archived }),
    { kinds: ['classes', 'school'] });
  const classes = live.data;
  const create = teacher ? (
    <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={17} aria-hidden="true" /> Créer une classe</button>
  ) : undefined;
  const inSchool = profile.school?.status === 'active';

  return (
    <div className="cl-page">
      <PageHeading eyebrow={teacher ? 'Professeur' : 'Mon apprentissage'} title="Mes classes" action={create}
        description={teacher
          ? inSchool ? 'Regroupez les élèves de votre école par niveau visé ou par niveau atteint : ils se voient, suivent leurs progrès et se défient.'
            : 'Regroupez vos élèves par niveau visé ou par niveau atteint : ils se voient et suivent leurs progrès ensemble.'
          : 'Vos camarades de classe, leur progression et le classement de chaque classe.'} />
      {teacher && (
        <div className="cl-toolbar">
          <label className="cl-hint"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} /> Afficher les classes archivées</label>
        </div>
      )}
      {live.loading ? <SkeletonCard lines={4} label="Chargement de vos classes…" />
        : !classes ? <Callout tone="warning">{live.error ? errorText(live.error) : 'Vos classes sont momentanément indisponibles.'}</Callout>
        : classes.length ? <ClassCards classes={classes} label={teacher ? 'Vos classes' : 'Vos classes'} />
        : (
          <Card>
            <EmptyState icon={<UsersRound size={26} />} title={teacher ? 'Aucune classe pour le moment' : 'Vous n’êtes dans aucune classe'}
              description={teacher ? 'Créez une classe : choisissez un critère et un niveau, LinguaKlar vous propose les élèves qui correspondent.'
                : 'Votre professeur vous ajoutera à une classe.'}
              action={create} />
          </Card>
        )}
      {creating && (
        <ClassCreateWizard token={token} onClose={() => setCreating(false)} onCreated={(created) => {
          setCreating(false);
          void live.reload();
          refreshProfile();
          navigate(`${CLASSES_PATH}/${encodeURIComponent(created.id)}`);
        }} />
      )}
    </div>
  );
}
