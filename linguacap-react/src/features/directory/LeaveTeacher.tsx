/**
 * Fin de l'accompagnement (EVO-072) : l'élève quitte son professeur référent (`POST /me/teacher/leave`), après une
 * confirmation qui dit ce qui change. Il redevient autonome : parcours, cartes, messages et historique lui restent, son
 * ancien professeur est prévenu et il peut en choisir un autre dans l'annuaire.
 *
 * Écoles (EVO-103) : si ce professeur enseigne dans l'école de l'élève, la confirmation dit que l'élève sortira aussi de
 * l'école (lue à l'ouverture, `GET /schools/mine`) ; l'espace relit ensuite le profil (école, couleur, logo).
 */
import { useEffect, useState } from 'react';
import { UserMinus } from 'lucide-react';
import { Dialog } from '../../components/ui';
import { Callout, useToast } from '../../design/kit';
import { parseProfile, profileChangedEvent, requestApi, type ProfileV2 } from '../../integration/api';
import { invalidateLive } from '../../integration/live';
import { fetchMySchool } from '../../integration/schools';
import { notifyAttentionChanged } from '../exchanges/attention';
import './directory.css';

export async function leaveMyTeacher(token: string): Promise<ProfileV2> {
  return parseProfile(await requestApi('/me/teacher/leave', token, { method: 'POST', body: {} }));
}

/** École que l'élève quitterait avec son professeur : celle dont il est élève et où ce professeur enseigne, sinon null. */
function useSchoolOfTeacher(token: string, teacherId: string | null | undefined, enabled: boolean) {
  const [school, setSchool] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !teacherId) return undefined;
    let active = true;
    fetchMySchool(token).then((detail) => {
      if (!active) return;
      const shared = detail && detail.me?.status === 'active' && detail.me.role === 'learner'
        && (detail.teachers ?? []).some((teacher) => teacher.id === teacherId);
      setSchool(shared ? detail.name : null);
    }, () => undefined);
    return () => { active = false; };
  }, [token, teacherId, enabled]);
  return school;
}

export function LeaveTeacherButton({ token, teacherName, teacherId, onLeft, className = 'btn btn-ghost' }: {
  token: string; teacherName: string | null; teacherId?: string | null; onLeft: (profile: ProfileV2) => void; className?: string;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = teacherName ?? 'votre professeur';
  const school = useSchoolOfTeacher(token, teacherId, open);

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await leaveMyTeacher(token);
      setOpen(false);
      invalidateLive(['path', 'contracts', 'learner', 'school']);
      notifyAttentionChanged();
      toast(school ? `Vous ne suivez plus ${name} et avez quitté ${school} : votre parcours continue en autonomie.`
        : `Vous ne suivez plus ${name} : votre parcours continue en autonomie.`);
      // L'espace relit le profil : sans école, la couleur et le logo de l'école disparaissent.
      if (school) window.dispatchEvent(new Event(profileChangedEvent));
      onLeft(next);
    } catch (problem) {
      setError(problem instanceof Error && problem.message ? problem.message : 'Votre départ n’a pas pu être enregistré. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={() => { setError(''); setOpen(true); }}>
        <UserMinus size={17} aria-hidden="true" /> Quitter mon professeur…
      </button>
      {open && (
        <Dialog title={`Quitter ${name} ?`} onClose={() => setOpen(false)}>
          <div className="dir-confirm">
            {school && (
              <Callout tone="warning" title="Vous sortirez aussi de l’école">
                <p>{`${name} enseigne dans ${school} : en mettant fin à son accompagnement, vous quittez aussi l’école, ses camarades, son fil et son classement.`}</p>
              </Callout>
            )}
            <ul className="dir-leave-list">
              <li>Vous continuez en autonomie : votre parcours, vos cartes, vos messages et votre historique restent à vous.</li>
              <li>LinguaKarl prévient {teacherName ?? 'votre professeur'}, qui ne voit plus votre suivi.</li>
              <li>Vous pourrez choisir un autre professeur dans l’annuaire, quand vous voulez.</li>
            </ul>
            {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
            <div className="dir-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setOpen(false)} disabled={busy}>Garder mon professeur</button>
              <button type="button" className="btn btn-danger" onClick={() => void leave()} disabled={busy}>
                <UserMinus size={17} aria-hidden="true" /> {busy ? 'Départ…' : 'Quitter mon professeur'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
