/**
 * Onglet « Certificats » du profil (`/espace/profil?onglet=certificats`, élève et professeur), EVO-108 à EVO-111 :
 * - professeur : qualification pour enseigner (niveau certifié et niveaux enseignables, ou certificat attendu avec
 *   l'échéance des 30 jours et son compte à rebours) ;
 * - certificats LinguaKlar (vignette, exports PDF et PNG, impression, lien de la page publique de vérification) ;
 * - certificats d'autres organismes : état de chacun, retrait avant la décision, dépôt d'un nouveau certificat ;
 * - élève : « Devenir professeur ».
 * Les certificats sont visibles par tout le monde sur le profil ; un certificat externe n'y apparaît qu'en résumé vérifié,
 * jamais avec son scan ni son numéro. Aucune publicité dans cet onglet.
 */
import { useEffect, useState } from 'react';
import { Award, FileBadge, FileUp, GraduationCap, RefreshCw } from 'lucide-react';
import { Card, SkeletonCard } from '../../design/kit';
import { useLiveSignal } from '../../integration/live';
import {
  fetchMyCertificates, type ExternalCertificate, type LinguaKlarCertificate, type MyCertificates,
} from '../../integration/language-certificates';
import { errorText } from '../exchanges/common';
import { CertificateCard } from './CertificateCard';
import { ExternalCertificateForm, ExternalCertificateList } from './ExternalCertificates';
import { TeacherApplicationCard } from './TeacherApplicationCard';
import { TeachingStatus } from './TeachingQualification';
import '../follower/follower.css';
import '../minors/minors.css';
import './language-certificates.css';

const levelRank = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export function MyCertificatesPanel({ token, role }: { token: string; role: 'learner' | 'teacher' }) {
  const [data, setData] = useState<MyCertificates | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  // Formulaire de dépôt replié pour un élève ou un professeur déjà certifié (ouvert d'office sinon).
  const [depositOpen, setDepositOpen] = useState(false);
  const refresh = () => setReload((value) => value + 1);
  // Décision de l'administration, certificat délivré ou retiré : relu en direct.
  useLiveSignal(['accounts', 'notifications'], refresh, { minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    fetchMyCertificates(token).then(
      (next) => { if (active) { setData(next); setError(''); } },
      (failure: unknown) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [token, reload]);

  if (error && !data) {
    return (
      <div className="lcert-stack">
        <p className="inline-message warning" role="alert">{error}</p>
        <div>
          <button type="button" className="btn btn-outline btn-sm" onClick={refresh}><RefreshCw size={15} aria-hidden="true" /> Réessayer</button>
        </div>
      </div>
    );
  }
  if (!data) return <SkeletonCard lines={4} label="Chargement de vos certificats…" />;

  const teacher = role === 'teacher';
  const linguaklar = data.certificates.filter((item): item is LinguaKlarCertificate => item.kind === 'linguaklar');
  const external = data.certificates.filter((item): item is ExternalCertificate => item.kind === 'external');
  const pending = external.some((item) => item.status === 'pending');
  // Organisme du certificat qui qualifie le professeur (le plus haut vérifié).
  const qualifying = data.teaching?.source === 'external'
    ? external.filter((item) => item.status === 'verified' && item.levelCode === data.teaching?.level)[0] ?? null : null;
  const bestLinguaKlar = linguaklar.filter((item) => item.status === 'valid')
    .sort((a, b) => levelRank.indexOf(b.levelCode) - levelRank.indexOf(a.levelCode))[0] ?? null;

  const linguaklarCard = (
    <Card title="Certificats LinguaKlar" icon={<Award size={18} />}
      description="Délivrés à la réussite d’un examen de passage ; tout le monde peut les vérifier avec leur code.">
      {linguaklar.length ? (
        <ul className="lcert-list" aria-label="Certificats LinguaKlar">
          {linguaklar.map((certificate) => <li key={certificate.id}><CertificateCard certificate={certificate} headingLevel={3} /></li>)}
        </ul>
      ) : (
        <p className="lcert-muted">{teacher
          ? 'Aucun certificat LinguaKlar : ils sont délivrés aux élèves qui réussissent un examen de passage.'
          : 'Réussissez l’examen de passage d’un niveau pour obtenir votre premier certificat LinguaKlar.'}</p>
      )}
    </Card>
  );

  const externalCard = (
    <Card title="Certificats d’autres organismes" icon={<FileBadge size={18} />}
      description={teacher ? 'Goethe-Institut, telc, ÖSD, TestDaF, DSH : vérifiés par l’équipe LinguaKlar sur le site officiel de l’organisme.'
        : 'Facultatif : une fois vérifié, le certificat apparaît en résumé sur votre profil.'}>
      <div className="lcert-stack">
        <ExternalCertificateList token={token} certificates={external} teacher={teacher} onChanged={refresh} />
        {pending ? (
          <p className="lcert-muted">Un certificat attend la vérification : retirez-le pour en déposer un autre.</p>
        ) : depositOpen || (teacher && data.teaching?.status !== 'qualified') ? (
          <ExternalCertificateForm token={token} teacher={teacher} onSent={() => { setDepositOpen(false); refresh(); }} />
        ) : (
          <div>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setDepositOpen(true)}>
              <FileUp size={15} aria-hidden="true" /> {external.length ? 'Déposer un autre certificat' : 'Déposer un certificat'}
            </button>
          </div>
        )}
      </div>
    </Card>
  );

  return (
    <div className="pf-grid">
      <div className="pf-main">
        {teacher && data.teaching && (
          <Card title="Qualification pour enseigner" icon={<GraduationCap size={18} />}
            description="Un professeur enseigne les niveaux strictement inférieurs à celui de son certificat.">
            <TeachingStatus teaching={data.teaching} organization={qualifying?.organizationLabel ?? null} />
          </Card>
        )}
        {teacher ? <>{externalCard}{linguaklarCard}</> : <>{linguaklarCard}<TeacherApplicationCard token={token} bestLevel={bestLinguaKlar?.levelCode ?? null} />{externalCard}</>}
      </div>

      <aside className="pf-aside" aria-label="Comment se passe la vérification">
        <section className="fl-privacy-card">
          <h2>Comment ça se passe</h2>
          <ol className="mn-steps">
            <li>Vous recopiez l’organisme, le niveau, le numéro et la date du certificat, puis vous en déposez le scan.</li>
            <li>LinguaKlar contrôle les informations, puis l’équipe vérifie le certificat sur le site officiel de l’organisme.</li>
            <li>Le scan est effacé dès la décision ; vous recevez la réponse dans votre cloche.</li>
          </ol>
          <h3>Qui voit vos certificats</h3>
          <p className="muted">Tout le monde sur votre profil : vos certificats LinguaKlar, et le résumé de vos certificats vérifiés (organisme,
            niveau, année). Jamais le scan ni le numéro.</p>
        </section>
      </aside>
    </div>
  );
}
