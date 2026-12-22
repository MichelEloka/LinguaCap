/**
 * Exemption du certificat d'un professeur, dans sa fiche de l'administration (EVO-142, décisions du 22/12/2026).
 *
 * L'administrateur qui a le droit « Exempter un professeur du certificat » choisit le niveau le plus haut que le
 * professeur peut enseigner (A1 à B2, inclus) et un motif, puis confirme : le titre de professeur est acquis et ses élèves
 * ne voient plus « Professeur en attente de certificat ». État affiché : « Exempté jusqu’au niveau X, par … le … »,
 * avec le motif. Seuls le chef et le supra administrateur retirent une exemption, avec un motif : le professeur repasse
 * au statut de ses certificats et de son délai. Routes : `GET|POST /admin/teachers/{id}/certificate-exemption`,
 * `POST …/revoke`.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { History, ShieldCheck, ShieldOff } from 'lucide-react';
import { Badge, Dialog } from '../../components/ui';
import { Callout, Segmented, SkeletonCard, useToast } from '../../design/kit';
import {
  certificateDate, CERTIFICATE_LIMITS, exemptionLevels, exemptTeacher, fetchTeacherExemption, levelList,
  qualificationLabels, revokeTeacherExemption, type CertificateExemption, type ExemptionLevel, type TeacherExemption,
} from '../../integration/language-certificates';
import { useLiveTick } from '../../integration/live';
import { errorText } from '../exchanges/common';
import '../minors/minors.css';
import './language-certificates.css';

/** Auteur affiché : « L’équipe LinguaKlar » pour le supra administrateur (servi ainsi), « un administrateur supprimé » sinon. */
const author = (name: string | null) => name ?? 'un administrateur supprimé';

export function TeacherExemptionPanel({ token, teacherId, name, hasExemptRight }: {
  token: string; teacherId: string; name: string;
  /** L'appelant a le droit « Exempter un professeur du certificat » (explication quand le bouton manque). */
  hasExemptRight: boolean;
}) {
  const toast = useToast();
  const [data, setData] = useState<TeacherExemption | null>(null);
  const [failure, setFailure] = useState('');
  const [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState<'exempt' | 'revoke' | null>(null);
  const live = useLiveTick(['accounts'], { enabled: dialog === null, minGapMs: 2000 });

  useEffect(() => { setData(null); }, [teacherId]);
  useEffect(() => {
    let active = true;
    fetchTeacherExemption(token, teacherId).then(
      (next) => { if (active) { setData(next); setFailure(''); } },
      (problem: unknown) => { if (active) setFailure(errorText(problem)); },
    );
    return () => { active = false; };
  }, [token, teacherId, reload, live]);

  if (failure && !data) return <Callout tone="warning">{failure}</Callout>;
  if (!data) return <SkeletonCard lines={1} label="Chargement de l’exemption du certificat…" />;

  const current = data.exemption;
  const past = data.history.filter((item) => item.revokedAt);
  const teaching = data.teaching;
  const titled = teaching?.status === 'qualified';
  return (
    <div className="lcert-exempt-panel">
      {current ? (
        <div className="lcert-exempt-state" role="status">
          <Badge tone="green"><ShieldCheck size={12} aria-hidden="true" /> Exempté du certificat</Badge>
          <p><strong>Exempté jusqu’au niveau {current.levelCode}</strong>, par {author(current.grantedByName)} le {certificateDate(current.grantedAt)}.
            {' '}Il peut enseigner les niveaux {levelList(current.teachableLevels)}.</p>
          <p className="lcert-exempt-reason">Motif : « {current.reason} »</p>
        </div>
      ) : (
        <div className="lcert-exempt-state" role="status">
          {titled
            ? <Badge tone="green">Titre acquis par son certificat</Badge>
            : <Badge tone="amber">Professeur en attente de certificat</Badge>}
          {teaching && !titled && <p>État du certificat : {qualificationLabels[teaching.status].label.toLowerCase()}.</p>}
        </div>
      )}
      {current && !data.canRevoke && (
        <p className="lcert-muted">Seul le chef ou le supra administrateur peut retirer l’exemption.</p>
      )}
      {!current && !data.canExempt && !hasExemptRight && (
        <p className="lcert-muted">Il vous faut le droit « Exempter un professeur du certificat », que le supra ou le chef administrateur peut vous donner.</p>
      )}
      <div className="lcert-actions">
        {!current && data.canExempt && (
          <button type="button" className="btn btn-outline" onClick={() => setDialog('exempt')}>
            <ShieldCheck size={16} aria-hidden="true" /> Exempter du certificat
          </button>
        )}
        {current && data.canRevoke && (
          <button type="button" className="btn btn-outline admin-danger-button" onClick={() => setDialog('revoke')}>
            <ShieldOff size={16} aria-hidden="true" /> Retirer l’exemption
          </button>
        )}
      </div>
      {past.length > 0 && (
        <details className="lcert-exempt-history">
          <summary><History size={14} aria-hidden="true" /> Exemptions retirées ({past.length})</summary>
          <ul>
            {past.map((item) => <PastExemption key={item.id} exemption={item} />)}
          </ul>
        </details>
      )}
      {dialog === 'exempt' && (
        <ExemptDialog name={name} onClose={() => setDialog(null)} onSubmit={async (level, reason) => {
          const next = await exemptTeacher(token, teacherId, level, reason);
          setData(next);
          setDialog(null);
          setReload((value) => value + 1);
          toast(`${name} est exempté du certificat jusqu’au niveau ${level}.`);
        }} />
      )}
      {dialog === 'revoke' && current && (
        <RevokeExemptionDialog name={name} exemption={current} onClose={() => setDialog(null)} onSubmit={async (reason) => {
          const next = await revokeTeacherExemption(token, teacherId, reason);
          setData(next);
          setDialog(null);
          setReload((value) => value + 1);
          toast(`L’exemption de ${name} est retirée.`);
        }} />
      )}
    </div>
  );
}

function PastExemption({ exemption }: { exemption: CertificateExemption }) {
  return (
    <li>
      <strong>Jusqu’au niveau {exemption.levelCode}</strong> : accordée par {author(exemption.grantedByName)} le {certificateDate(exemption.grantedAt)}
      {' '}(« {exemption.reason} »), retirée par {author(exemption.revokedByName)} le {certificateDate(exemption.revokedAt)}
      {exemption.revokedReason ? ` (« ${exemption.revokedReason} »)` : ''}.
    </li>
  );
}

/** Motif obligatoire, 500 caractères au plus ; message prêt à afficher, ou null. */
function reasonProblem(reason: string, missing: string) {
  const text = reason.trim();
  if (!text) return missing;
  if (text.length > CERTIFICATE_LIMITS.reason) return 'Le motif compte 500 caractères au plus.';
  return null;
}

/** Niveau maximal, motif, puis confirmation. */
function ExemptDialog({ name, onClose, onSubmit }: {
  name: string; onClose: () => void; onSubmit: (level: ExemptionLevel, reason: string) => Promise<void>;
}) {
  const [level, setLevel] = useState<ExemptionLevel | ''>('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = reason.trim().length;

  function next(event: FormEvent) {
    event.preventDefault();
    if (!level) { setError('Choisissez le niveau le plus haut que ce professeur peut enseigner.'); return; }
    const problem = reasonProblem(reason, 'Indiquez le motif de l’exemption : il est gardé dans le journal de l’administration.');
    if (problem) { setError(problem); return; }
    setError('');
    setConfirming(true);
  }

  async function confirm() {
    if (!level || busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(level, reason.trim());
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Exempter ${name} du certificat`} onClose={onClose}>
      {confirming && level ? (
        <div className="mn-refuse">
          <p>Exempter <strong>{name}</strong> du certificat de langue jusqu’au niveau <strong>{level}</strong> ?</p>
          <p className="muted">Son titre de professeur sera acquis : il pourra enseigner de A1 jusqu’au niveau {level} inclus et accueillir de
            nouveaux élèves. Ses élèves ne verront plus « Professeur en attente de certificat ». Seul le chef ou le supra administrateur pourra
            retirer cette exemption.</p>
          <p className="lcert-exempt-reason">Motif : « {reason.trim()} »</p>
          {error && <p className="inline-message warning" role="alert">{error}</p>}
          <div className="mn-confirm-actions">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setConfirming(false)}>Modifier</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void confirm()}>
              <ShieldCheck size={16} aria-hidden="true" /> {busy ? 'Exemption…' : 'Confirmer l’exemption'}
            </button>
          </div>
        </div>
      ) : (
        <form className="mn-refuse" onSubmit={next}>
          <p className="muted">Le titre de professeur est acquis sans certificat. Il enseigne de A1 jusqu’au niveau choisi, inclus.</p>
          <span className="lcert-exempt-label" aria-hidden="true">Niveau le plus haut qu’il peut enseigner</span>
          <Segmented<ExemptionLevel | ''> label="Niveau le plus haut qu’il peut enseigner" value={level}
            options={exemptionLevels.map((item) => ({ value: item, label: item }))} onChange={(value) => { setLevel(value); setError(''); }} />
          <label>Motif de l’exemption
            <textarea value={reason} maxLength={CERTIFICATE_LIMITS.reason + 50} onChange={(event) => setReason(event.target.value)}
              placeholder="Par exemple : professeur d’allemand diplômé, certificat déjà contrôlé par l’école." />
          </label>
          <small className={length > CERTIFICATE_LIMITS.reason ? 'is-over' : undefined} aria-live="polite">{length} / {CERTIFICATE_LIMITS.reason}</small>
          {error && <p className="inline-message warning" role="alert">{error}</p>}
          <div className="mn-confirm-actions">
            <button type="button" className="btn btn-outline" onClick={onClose}>Annuler</button>
            <button type="submit" className="btn btn-primary"><ShieldCheck size={16} aria-hidden="true" /> Continuer</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Retrait par le chef ou le supra administrateur, avec un motif. */
function RevokeExemptionDialog({ name, exemption, onClose, onSubmit }: {
  name: string; exemption: CertificateExemption; onClose: () => void; onSubmit: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = reason.trim().length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = reasonProblem(reason, 'Indiquez le motif du retrait de l’exemption.');
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError('');
    try {
      await onSubmit(reason.trim());
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Retirer l’exemption de ${name}`} onClose={onClose}>
      <form className="mn-refuse" onSubmit={(event) => void submit(event)}>
        <p className="muted">Exempté jusqu’au niveau {exemption.levelCode}. Sans exemption, il repasse au statut de ses certificats et de son
          délai ; ses élèves le gardent et voient de nouveau « Professeur en attente de certificat » s’il n’a pas de certificat vérifié.
          Il est prévenu.</p>
        <label>Motif du retrait
          <textarea value={reason} maxLength={CERTIFICATE_LIMITS.reason + 50} onChange={(event) => setReason(event.target.value)}
            placeholder="Par exemple : exemption accordée par erreur." autoFocus />
        </label>
        <small className={length > CERTIFICATE_LIMITS.reason ? 'is-over' : undefined} aria-live="polite">{length} / {CERTIFICATE_LIMITS.reason}</small>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        <div className="mn-confirm-actions">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-danger" disabled={busy}><ShieldOff size={16} aria-hidden="true" /> Retirer l’exemption</button>
        </div>
      </form>
    </Dialog>
  );
}
