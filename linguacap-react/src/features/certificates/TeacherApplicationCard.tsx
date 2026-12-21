/**
 * « Devenir professeur » (EVO-108 à EVO-111), dans l'onglet « Certificats » du profil de l'élève : proposé à l'élève majeur
 * titulaire d'un certificat LinguaKlar de niveau B1 ou plus. Présentation du projet (40 à 1 500 caractères), langue
 * enseignée (l'allemand), puis l'état de la demande (en attente, refusée avec le motif) ; la réponse arrive dans la cloche.
 * À l'acceptation, le compte devient un compte de professeur : parcours d'élève clos, certificats et historique gardés.
 */
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { GraduationCap, Hourglass, RefreshCw, Send, ShieldX } from 'lucide-react';
import { Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { LanguageFlag } from '../../components/LanguagePicker';
import { useLiveSignal } from '../../integration/live';
import {
  certificateDate, CERTIFICATE_LIMITS, fetchTeacherApplication, levelList, sendTeacherApplication, teachableLevelsOf, type TeacherApplication,
} from '../../integration/language-certificates';
import { errorText } from '../exchanges/common';
import '../minors/minors.css';
import './language-certificates.css';

export function TeacherApplicationCard({ token, bestLevel }: { token: string; bestLevel: string | null }) {
  const toast = useToast();
  const id = useId();
  const [application, setApplication] = useState<TeacherApplication | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [motivation, setMotivation] = useState('');
  const [adult, setAdult] = useState(false);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  // Réponse de l'administration : relue en direct.
  useLiveSignal(['notifications', 'accounts'], () => setReload((value) => value + 1), { minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    fetchTeacherApplication(token).then(
      (next) => { if (active) { setApplication(next); setError(''); } },
      (failure: unknown) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [token, reload]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const text = motivation.trim();
    if ([...text].length < CERTIFICATE_LIMITS.minMotivation) {
      setFormError(`Présentez votre projet en ${CERTIFICATE_LIMITS.minMotivation} caractères au moins.`);
      return;
    }
    if ([...text].length > CERTIFICATE_LIMITS.motivation) {
      setFormError(`Votre présentation compte ${CERTIFICATE_LIMITS.motivation} caractères au plus.`);
      return;
    }
    if (!adult) {
      setFormError('Confirmez que vous êtes majeur pour devenir professeur.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      setApplication(await sendTeacherApplication(token, text, ['de'], adult));
      setMotivation('');
      setAdult(false);
      setWriting(false);
      toast('Demande envoyée : l’équipe LinguaKlar vous répondra dans votre cloche.');
    } catch (failure) {
      setFormError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const card = (children: ReactNode) => (
    <Card title="Devenir professeur" icon={<GraduationCap size={18} />}
      description="Avec un certificat LinguaKlar B1 ou plus, vous pouvez enseigner les niveaux inférieurs au vôtre.">
      <div className="lcert-apply">{children}</div>
    </Card>
  );

  if (error && !application) {
    return card(
      <div className="lcert-stack">
        <p className="inline-message warning" role="alert">{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}>
          <RefreshCw size={15} aria-hidden="true" /> Réessayer
        </button>
      </div>,
    );
  }
  if (!application) return <SkeletonCard lines={3} label="Chargement de votre demande…" />;

  if (application.status === 'pending') {
    return card(
      <div className="mn-state is-pending" role="status">
        <span className="mn-state-icon" aria-hidden="true"><Hourglass size={18} /></span>
        <div className="mn-state-text">
          <strong>{application.submittedAt ? `Demande envoyée le ${certificateDate(application.submittedAt)}` : 'Demande envoyée'}</strong>
          <p>L’équipe LinguaKlar l’examine ; vous recevez sa réponse dans votre cloche. Votre parcours d’élève continue en attendant.</p>
          {application.motivation && <p className="lcert-motivation">{application.motivation}</p>}
        </div>
      </div>,
    );
  }

  const refused = application.status === 'refused';
  const eligible = application.eligible !== false;
  const levels = teachableLevelsOf(bestLevel);
  const count = [...motivation.trim()].length;

  return card(
    <>
      {refused && (
        <div className="mn-state is-refused" role="status">
          <span className="mn-state-icon" aria-hidden="true"><ShieldX size={18} /></span>
          <div className="mn-state-text">
            <strong>{application.decidedAt ? `Demande refusée le ${certificateDate(application.decidedAt)}` : 'Demande refusée'}</strong>
            {application.refusalReason && <p className="mn-quote">Motif : {application.refusalReason}</p>}
            {eligible && <small>Vous pouvez envoyer une nouvelle demande.</small>}
          </div>
        </div>
      )}
      {!eligible ? (
        <p className="lcert-muted">{application.reason ?? 'Devenir professeur demande un certificat LinguaKlar de niveau B1 au moins.'}</p>
      ) : !writing ? (
        <>
          {!refused && bestLevel && levels.length > 0 && (
            <p className="lcert-muted">{`Votre certificat ${bestLevel} vous permettrait d’enseigner les niveaux ${levelList(levels)} sur LinguaKlar.`}</p>
          )}
          <div>
            <button type="button" className="btn btn-primary" onClick={() => setWriting(true)}>
              <GraduationCap size={16} aria-hidden="true" /> {refused ? 'Envoyer une nouvelle demande' : 'Demander à devenir professeur'}
            </button>
          </div>
        </>
      ) : (
        <form className="lcert-form" onSubmit={(event) => void submit(event)} noValidate>
          <Callout tone="warning" title="Ce qui change si la demande est acceptée">
            <ul className="lcert-apply-consequences">
              <li>Votre compte devient un compte de professeur ; votre parcours d’élève s’arrête.</li>
              <li>Votre professeur, vos suiveurs et votre école d’élève sont prévenus, et ces liens prennent fin.</li>
              <li>Vos certificats et votre historique sont gardés.</li>
            </ul>
          </Callout>
          <div className="lcert-field">
            <span>Langue enseignée</span>
            <span className="lcert-language"><LanguageFlag languageId="de" /> Allemand</span>
          </div>
          <div className="lcert-field is-wide">
            <label htmlFor={`${id}-motivation`}>Votre projet d’enseignement</label>
            <textarea id={`${id}-motivation`} value={motivation} disabled={busy} maxLength={CERTIFICATE_LIMITS.motivation + 50}
              onChange={(event) => setMotivation(event.target.value)} aria-describedby={`${id}-count`}
              placeholder="Votre expérience de l’allemand, les élèves que vous aimeriez accompagner, votre disponibilité…" />
            <small id={`${id}-count`} className={count > CERTIFICATE_LIMITS.motivation ? 'is-over' : undefined} aria-live="polite">
              {count} / {CERTIFICATE_LIMITS.motivation} · {CERTIFICATE_LIMITS.minMotivation} caractères au moins
            </small>
          </div>
          <label className="lcert-check" htmlFor={`${id}-adult`}>
            <input id={`${id}-adult`} type="checkbox" checked={adult} disabled={busy} onChange={(event) => setAdult(event.target.checked)} />
            <span>J’ai 18 ans ou plus</span>
          </label>
          {formError && <p className="inline-message warning" role="alert">{formError}</p>}
          <div className="mn-confirm-actions">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setWriting(false); setFormError(''); }}>Annuler</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Send size={16} aria-hidden="true" /> {busy ? 'Envoi…' : 'Envoyer ma demande'}
            </button>
          </div>
        </form>
      )}
    </>,
  );
}
