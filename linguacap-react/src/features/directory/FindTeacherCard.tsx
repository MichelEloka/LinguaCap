/**
 * Carte « Être accompagné par un professeur » (EVO-023, plan vague 4 §8.2), insérée par le lot F10 sur l'accueil de
 * l'élève (`learner-home.tsx`) et dans « Mon contrat » (`learner-contract.tsx`).
 *
 * Signature partagée (§11.4) : `FindTeacherCard({ token, profile })`. Rien n'est affiché pour un élève suivi, un autre
 * rôle, un élève sans langue choisie, ni quand aucun professeur n'est disponible pour sa langue ou que l'annuaire ne répond
 * pas. Une demande en attente remplace l'invitation par son état (« Demande envoyée à … »).
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Hourglass } from 'lucide-react';
import { Avatar } from '../../design/kit';
import { languageName } from '../../domain/languages';
import { parseProfile, requestApi, type Profile } from '../../integration/api';
import { useLive } from '../../integration/live';
import { daysLeft, parseDirectoryTeacher, parseRequestList, type DirectoryTeacher, type TeacherRequest } from '../../integration/directory';
import { DIRECTORY_PATH, seesDirectory } from './directory-navigation';
import { dayLabel } from './directory-parts';
import './directory.css';

type Who = Pick<Profile, 'role' | 'teacherId' | 'languageId'>;
interface Loaded { teachers: DirectoryTeacher[]; pending: TeacherRequest | null }

/** Langue « d’allemand », « de chinois ». */
const ofLanguage = (id: string) => {
  const name = languageName(id).toLowerCase();
  return `${/^[aeiouyéèêh]/i.test(name) ? 'd’' : 'de '}${name}`;
};

export function FindTeacherCard({ token, profile }: { token: string; profile?: Who | null }) {
  const [me, setMe] = useState<Who | null>(profile ?? null);

  useEffect(() => {
    if (profile !== undefined) { setMe(profile); return; }
    let active = true;
    requestApi('/me', token).then((value) => { if (active) setMe(parseProfile(value)); }, () => undefined);
    return () => { active = false; };
  }, [profile, token]);

  const eligible = Boolean(me && seesDirectory(me) && me.languageId);
  const languageId = me?.languageId ?? '';
  // Lecture gardée (EVO-065) : relue quand une demande de suivi ou un rattachement change.
  const live = useLive<Loaded>(eligible ? `find-teacher:${languageId}` : null, () => Promise.all([
    requestApi<{ teachers?: unknown[] }>(`/teachers?languageId=${encodeURIComponent(languageId)}`, token),
    requestApi('/teacher-requests?status=pending', token).catch(() => ({ requests: [] })),
  ]).then(([list, requests]) => {
    const teachers = Array.isArray(list?.teachers) ? list.teachers.map(parseDirectoryTeacher).filter((teacher) => teacher.id) : [];
    return { teachers, pending: parseRequestList(requests).find((request) => request.status === 'pending') ?? null };
  }), { kinds: ['directory', 'assignments'] });
  // Annuaire indisponible (service antérieur, élève devenu suivi) : la carte reste masquée.
  const loaded = live.data ?? null;

  if (!eligible || !loaded) return null;
  const { teachers, pending } = loaded;

  if (pending) {
    const left = daysLeft(pending);
    return (
      <section className="dir-find lc-enter" aria-label="Ma demande de suivi">
        <span className="dir-pulse"><Avatar name={pending.teacher.displayName} src={pending.teacher.photoUrl} size={48} /></span>
        <div className="dir-find-text">
          <h2>Demande envoyée à {pending.teacher.displayName}</h2>
          <p><Hourglass size={13} aria-hidden="true" /> Réponse attendue d’ici le {dayLabel(pending.expiresAt)}{left > 1 ? ` (dans ${left} jours)` : ''}.</p>
        </div>
        <Link className="btn btn-outline" to={DIRECTORY_PATH}>Voir ma demande</Link>
      </section>
    );
  }
  if (!teachers.length) return null;
  const faces = teachers.slice(0, 3);
  return (
    <section className="dir-find lc-enter" aria-labelledby="dir-find-title">
      <span className="dir-find-faces" aria-hidden="true">
        {faces.map((teacher) => <Avatar key={teacher.id} name={teacher.displayName} src={teacher.photoUrl} size={42} />)}
      </span>
      <div className="dir-find-text">
        <h2 id="dir-find-title">Être accompagné par un professeur</h2>
        <p>
          {teachers.length > 1 ? `${teachers.length} professeurs ${ofLanguage(languageId)} sont disponibles` : `Un professeur ${ofLanguage(languageId)} est disponible`} :
          {' '}suivi de vos progrès, corrections détaillées et contrat validé ensemble.
        </p>
      </div>
      <Link className="btn btn-primary" to={DIRECTORY_PATH}>Voir les professeurs <ArrowRight size={17} aria-hidden="true" /></Link>
    </section>
  );
}
