/**
 * Certificats d'autres organismes (Goethe-Institut, telc, ÖSD, TestDaF, DSH, autre), EVO-108 à EVO-111 : liste des
 * certificats déposés et leur état (en cours de vérification, vérifié, refusé avec le motif, retiré), retrait avant la
 * décision, et dépôt d'un nouveau certificat : organisme, niveau (B1 au moins), numéro, date de délivrance et scan (photo
 * JPEG ou PNG, ou PDF, 5 Mo au plus) déposé directement dans l'espace privé, comme les pièces d'identité des suiveurs.
 * Le scan n'est vu que par l'équipe LinguaKarl et il est effacé dès la décision.
 */
import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { FileImage, FileText, Hourglass, ShieldCheck, ShieldX, Undo2, Upload, X } from 'lucide-react';
import { Badge, Dialog, ProgressBar } from '../../components/ui';
import { useToast } from '../../design/kit';
import {
  certificateDate, certificateFileProblem, certificateMimeOf, CERTIFICATE_LIMITS, depositProblem, externalOrganizations, externalStatusLabels,
  fileSizeText, mimeLabels, organizationLabels, sendExternalCertificate, teachingLevels, teachingSentence, withdrawExternalCertificate,
  type CertificateDeposit, type DepositStep, type ExternalCertificate, type ExternalOrganization, type TeachingLevel,
} from '../../integration/language-certificates';
import { errorText } from '../exchanges/common';
import '../minors/minors.css';
import './language-certificates.css';

const stepTexts: Record<DepositStep, string> = {
  reserve: 'Contrôle des informations…',
  upload: 'Envoi du scan…',
  finalize: 'Contrôle du fichier…',
};
const parisToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** État d'un certificat déposé : une phrase claire pour chaque cas. */
function ExternalState({ certificate, teacher, onWithdraw }: { certificate: ExternalCertificate; teacher: boolean; onWithdraw: () => void }) {
  switch (certificate.status) {
    case 'pending':
      return (
        <div className="mn-state is-pending">
          <span className="mn-state-icon" aria-hidden="true"><Hourglass size={18} /></span>
          <div className="mn-state-text">
            <p>{`Déposé le ${certificateDate(certificate.submittedAt)}. L’équipe LinguaKarl le vérifie sur le site officiel de l’organisme ; vous recevez la réponse dans votre cloche.`}</p>
            <div className="mn-state-actions">
              <button type="button" className="btn btn-outline btn-sm" onClick={onWithdraw}>
                <Undo2 size={15} aria-hidden="true" /> Retirer le certificat
              </button>
            </div>
          </div>
        </div>
      );
    case 'verified':
      return (
        <div className="mn-state is-verified">
          <span className="mn-state-icon" aria-hidden="true"><ShieldCheck size={18} /></span>
          <div className="mn-state-text">
            <p>{certificate.decidedAt ? `Vérifié le ${certificateDate(certificate.decidedAt)} : le scan a été effacé.` : 'Vérifié : le scan a été effacé.'}
              {teacher && <> {teachingSentence(certificate.levelCode)}</>}</p>
            <small>{`Votre profil montre « ${certificate.organizationLabel} ${certificate.levelCode} · vérifié par LinguaKarl », jamais le numéro ni le scan.`}</small>
          </div>
        </div>
      );
    case 'refused':
      return (
        <div className="mn-state is-refused">
          <span className="mn-state-icon" aria-hidden="true"><ShieldX size={18} /></span>
          <div className="mn-state-text">
            <p>{certificate.decidedAt ? `Refusé le ${certificateDate(certificate.decidedAt)} ; le scan a été effacé.` : 'Refusé ; le scan a été effacé.'}</p>
            {certificate.refusalReason && <p className="mn-quote">Motif : {certificate.refusalReason}</p>}
            <small>Vous pouvez déposer un autre certificat ci-dessous.</small>
          </div>
        </div>
      );
    default:
      return (
        <div className="mn-state is-withdrawn">
          <span className="mn-state-icon" aria-hidden="true"><Undo2 size={18} /></span>
          <div className="mn-state-text">
            <p>{certificate.decidedAt ? `Retiré le ${certificateDate(certificate.decidedAt)}, avant la vérification ; le scan a été effacé.`
              : 'Retiré avant la vérification ; le scan a été effacé.'}</p>
          </div>
        </div>
      );
  }
}

export function ExternalCertificateList({ token, certificates, teacher, onChanged }: {
  token: string; certificates: ExternalCertificate[]; teacher: boolean; onChanged: () => void;
}) {
  const toast = useToast();
  const [withdrawing, setWithdrawing] = useState<ExternalCertificate | null>(null);
  const [busy, setBusy] = useState(false);

  async function withdraw() {
    if (!withdrawing) return;
    setBusy(true);
    try {
      await withdrawExternalCertificate(token, withdrawing.id);
      toast('Certificat retiré : son scan est effacé.');
    } catch (failure) {
      toast(errorText(failure), 'warning');
    } finally {
      setBusy(false);
      setWithdrawing(null);
      onChanged();
    }
  }

  if (!certificates.length) return null;
  return (
    <>
      <ul className="lcert-list" aria-label="Certificats déposés">
        {certificates.map((certificate) => {
          const status = externalStatusLabels[certificate.status];
          return (
            <li key={certificate.id}>
              <article className="lcert-external" aria-label={`Certificat ${certificate.organizationLabel} ${certificate.levelCode}`}>
                <div className="lcert-external-head">
                  <h3>{certificate.organizationLabel} · {certificate.levelCode}</h3>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>
                <p className="lcert-external-facts">
                  N° <span className="lcert-number" translate="no">{certificate.certificateNumber}</span>
                  {certificate.issuedOn ? ` · délivré le ${certificateDate(certificate.issuedOn)}` : ''}
                </p>
                <ExternalState certificate={certificate} teacher={teacher} onWithdraw={() => setWithdrawing(certificate)} />
              </article>
            </li>
          );
        })}
      </ul>
      {withdrawing && (
        <Dialog title="Retirer ce certificat ?" onClose={() => setWithdrawing(null)}>
          <div className="mn-confirm">
            <p>Il ne sera pas vérifié et son scan sera effacé. Vous pourrez en déposer un autre ensuite.</p>
            <div className="mn-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setWithdrawing(null)}>Garder le certificat</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void withdraw()}>
                <Undo2 size={16} aria-hidden="true" /> Retirer le certificat
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** Formulaire de dépôt : informations recopiées du certificat, puis le scan (réservation, dépôt direct, finalisation). */
export function ExternalCertificateForm({ token, teacher, onSent }: { token: string; teacher: boolean; onSent: () => void }) {
  const toast = useToast();
  const id = useId();
  const [organization, setOrganization] = useState<ExternalOrganization | ''>('');
  const [levelCode, setLevelCode] = useState<TeachingLevel | ''>('');
  const [certificateNumber, setNumber] = useState('');
  const [issuedOn, setIssuedOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState<{ step: DepositStep; progress?: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => controller.current?.abort(), []);

  function choose(chosen: File | null | undefined) {
    if (!chosen) return;
    const problem = certificateFileProblem(chosen);
    setError(problem ?? '');
    setFile(problem ? null : chosen);
  }
  function onInput(event: ChangeEvent<HTMLInputElement>) {
    choose(event.target.files?.[0]);
    // Le même fichier peut être choisi de nouveau après un refus.
    event.target.value = '';
  }
  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files?.[0]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const deposit: Partial<CertificateDeposit> = {
      organization: organization || undefined, levelCode: levelCode || undefined, certificateNumber, issuedOn,
    };
    const problem = depositProblem(deposit) ?? (file ? null : 'Choisissez le scan de votre certificat.');
    if (problem || !file) { setError(problem ?? ''); return; }
    controller.current?.abort();
    controller.current = new AbortController();
    setError('');
    setSending({ step: 'reserve' });
    try {
      await sendExternalCertificate(token, deposit as CertificateDeposit, file, (step, progress) => setSending({ step, progress }), controller.current.signal);
      setOrganization('');
      setLevelCode('');
      setNumber('');
      setIssuedOn('');
      setFile(null);
      toast('Certificat déposé : l’équipe LinguaKarl le vérifiera.');
      onSent();
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') return;
      setError(failure instanceof Error ? failure.message : 'Le dépôt du certificat est momentanément impossible. Réessayez.');
    } finally {
      setSending(null);
    }
  }

  const mime = file ? certificateMimeOf(file) : null;
  const disabled = Boolean(sending);

  return (
    <form className="lcert-form mn-upload" onSubmit={(event) => void submit(event)} noValidate aria-labelledby={`${id}-title`}>
      <h3 className="mn-upload-title" id={`${id}-title`}>Déposer un certificat</h3>
      <div className="lcert-fields">
        <label className="lcert-field">Organisme
          <select value={organization} disabled={disabled} onChange={(event) => setOrganization(event.target.value as ExternalOrganization | '')}>
            <option value="">Choisir…</option>
            {externalOrganizations.map((value) => <option key={value} value={value}>{organizationLabels[value]}</option>)}
          </select>
        </label>
        <div className="lcert-field">
          <label htmlFor={`${id}-level`}>Niveau</label>
          <select id={`${id}-level`} value={levelCode} disabled={disabled} aria-describedby={`${id}-level-help`}
            onChange={(event) => setLevelCode(event.target.value as TeachingLevel | '')}>
            <option value="">Choisir…</option>
            {teachingLevels.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
          <small id={`${id}-level-help`}>{teacher && levelCode ? teachingSentence(levelCode)
            : 'B1 au moins : un professeur enseigne les niveaux inférieurs au sien.'}</small>
        </div>
        <label className="lcert-field">Numéro du certificat
          <input value={certificateNumber} disabled={disabled} maxLength={CERTIFICATE_LIMITS.number} autoComplete="off" spellCheck={false}
            onChange={(event) => setNumber(event.target.value)} placeholder="Tel qu’il figure sur le certificat" />
        </label>
        <label className="lcert-field">Date de délivrance
          <input type="date" value={issuedOn} disabled={disabled} max={parisToday()} onChange={(event) => setIssuedOn(event.target.value)} />
        </label>
      </div>
      <label className={`mn-drop${dragging ? ' is-dragging' : ''}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
        <Upload size={22} aria-hidden="true" />
        <strong>Choisir le scan du certificat</strong>
        <small>Photo JPEG ou PNG, ou PDF, 5 Mo au plus. Seule l’équipe LinguaKarl le voit ; il est effacé dès la décision.</small>
        <input ref={input} type="file" accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" disabled={disabled}
          aria-label="Scan du certificat (JPEG, PNG ou PDF, 5 Mo au plus)" onChange={onInput} />
      </label>
      {file && (
        <div className="mn-file">
          {mime === 'application/pdf' ? <FileText size={20} aria-hidden="true" /> : <FileImage size={20} aria-hidden="true" />}
          <span><strong translate="no">{file.name}</strong><small>{mime ? mimeLabels[mime] : ''} · {fileSizeText(file.size)}</small></span>
          {!sending && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFile(null)} aria-label="Retirer ce fichier">
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      {sending && (
        <div className="mn-progress" role="status">
          <span>{stepTexts[sending.step]}{sending.step === 'upload' && sending.progress !== undefined ? ` ${sending.progress} %` : ''}</span>
          {sending.step === 'upload' && <ProgressBar value={sending.progress ?? 0} label="Envoi du scan" />}
        </div>
      )}
      <div className="mn-upload-actions">
        <button type="submit" className="btn btn-primary" disabled={disabled}>
          <Upload size={16} aria-hidden="true" /> {sending ? 'Envoi…' : 'Envoyer le certificat'}
        </button>
        {!file && !sending && (
          <button type="button" className="btn btn-ghost" onClick={() => input.current?.click()}>Parcourir…</button>
        )}
      </div>
    </form>
  );
}
