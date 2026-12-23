/**
 * Onglet « Identité » du profil d'un suiveur (EVO-102, `/espace/profil?onglet=identite`) : envoi facultatif d'une photo
 * ou d'un PDF du passeport ou de la carte d'identité (5 Mo au plus), en trois temps (réservation, dépôt, finalisation) ;
 * état de la vérification (en attente, vérifiée le …, refusée avec le motif, retirée, expirée) ; retrait avant la décision.
 * Jamais bloquant : l'accès du suiveur n'en dépend pas. Le fichier est effacé à la décision, au retrait ou à 30 jours.
 */
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { FileImage, FileText, Hourglass, IdCard, RefreshCw, ShieldCheck, ShieldX, TimerOff, Undo2, Upload, X } from 'lucide-react';
import { Dialog, ProgressBar } from '../../components/ui';
import { Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { SubmitButton } from '../../design/kit-form';
import { useLiveSignal } from '../../integration/live';
import {
  fetchIdentityCheck, fileSizeText, identityDate, identityFileProblem, identityMimeLabels, identityMimeOf, sendIdentityDocument,
  withdrawIdentityCheck, type IdentityCheckState, type IdentityStep,
} from '../../integration/identity-checks';
import { errorText } from '../exchanges/common';
import '../follower/follower.css';
import './minors.css';

const stepTexts: Record<IdentityStep, string> = {
  reserve: 'Préparation de l’envoi…',
  upload: 'Envoi du fichier…',
  finalize: 'Contrôle du fichier…',
};

/** État de la dernière pièce : une phrase claire pour chaque cas. */
function CheckState({ state, busy, onWithdraw }: { state: IdentityCheckState; busy: boolean; onWithdraw: () => void }) {
  const check = state.check;
  if (state.verified) {
    return (
      <div className="mn-state is-verified" role="status">
        <span className="mn-state-icon" aria-hidden="true"><ShieldCheck size={20} /></span>
        <div className="mn-state-text">
          <strong>Identité vérifiée{state.verifiedAt ? ` le ${identityDate(state.verifiedAt)}` : ''}</strong>
          <p>Le fichier a été effacé : seule la date de la vérification est gardée. Les élèves que vous suivez et leurs professeurs
            voient le badge « Identité vérifiée » à côté de votre nom.</p>
        </div>
      </div>
    );
  }
  if (!check) return null;
  if (check.status === 'pending') {
    return (
      <div className="mn-state is-pending" role="status">
        <span className="mn-state-icon" aria-hidden="true"><Hourglass size={20} /></span>
        <div className="mn-state-text">
          <strong>Pièce en attente de vérification</strong>
          <p>{identityMimeLabels[check.mimeType]} envoyée le {identityDate(check.submittedAt)}. L’équipe LinguaKlar la vérifie avant
            le {identityDate(check.expiresAt)} ; sans décision à cette date, le fichier est effacé et vous pourrez en envoyer une autre.</p>
          <div className="mn-state-actions">
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={onWithdraw}>
              <Undo2 size={15} aria-hidden="true" /> Retirer la pièce
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (check.status === 'refused') {
    return (
      <div className="mn-state is-refused" role="status">
        <span className="mn-state-icon" aria-hidden="true"><ShieldX size={20} /></span>
        <div className="mn-state-text">
          <strong>Pièce refusée{check.decidedAt ? ` le ${identityDate(check.decidedAt)}` : ''}</strong>
          {check.refusalReason && <p className="mn-quote">Motif : {check.refusalReason}</p>}
          <small>Le fichier a été effacé. Vous pouvez envoyer une autre pièce ci-dessous.</small>
        </div>
      </div>
    );
  }
  if (check.status === 'expired') {
    return (
      <div className="mn-state is-expired" role="status">
        <span className="mn-state-icon" aria-hidden="true"><TimerOff size={20} /></span>
        <div className="mn-state-text">
          <strong>Pièce non vérifiée à temps</strong>
          <p>Sans décision dans les 30 jours, le fichier a été effacé{check.decidedAt ? ` le ${identityDate(check.decidedAt)}` : ''}.
            Vous pouvez en envoyer une nouvelle.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="mn-state is-withdrawn" role="status">
      <span className="mn-state-icon" aria-hidden="true"><Undo2 size={20} /></span>
      <div className="mn-state-text">
        <strong>Pièce retirée{check.decidedAt ? ` le ${identityDate(check.decidedAt)}` : ''}</strong>
        <p>Le fichier a été effacé. Vous pouvez en envoyer une autre quand vous le souhaitez.</p>
      </div>
    </div>
  );
}

export function IdentityPanel({ token }: { token: string }) {
  const toast = useToast();
  const [state, setState] = useState<IdentityCheckState | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [sending, setSending] = useState<{ step: IdentityStep; progress?: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // Décision de l'administration (avis au suiveur) : état relu en direct.
  useLiveSignal(['accounts', 'notifications'], () => setReload((value) => value + 1), { minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    fetchIdentityCheck(token).then(
      (next) => { if (active) { setState(next); setError(''); } },
      (failure: unknown) => { if (active) setError(errorText(failure)); },
    );
    return () => { active = false; };
  }, [token, reload]);
  useEffect(() => () => controller.current?.abort(), []);

  function choose(chosen: File | null | undefined) {
    if (!chosen) return;
    const problem = identityFileProblem(chosen);
    setFileError(problem ?? '');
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

  async function send() {
    if (!file || sending) return;
    controller.current?.abort();
    controller.current = new AbortController();
    setFileError('');
    setSending({ step: 'reserve' });
    try {
      const next = await sendIdentityDocument(token, file, (step, progress) => setSending({ step, progress }), controller.current.signal);
      setState(next);
      setFile(null);
      toast('Pièce envoyée : l’équipe LinguaKlar la vérifiera.');
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'AbortError') return;
      setFileError(failure instanceof Error ? failure.message : 'L’envoi de la pièce est momentanément impossible. Réessayez.');
    } finally {
      setSending(null);
    }
  }

  async function withdraw() {
    setBusy(true);
    try {
      setState(await withdrawIdentityCheck(token));
      setConfirming(false);
      toast('Pièce retirée : son fichier est effacé.');
    } catch (failure) {
      setConfirming(false);
      toast(errorText(failure), 'warning');
      setReload((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  if (error && !state) {
    return (
      <div className="fl-error">
        <p className="inline-message warning" role="alert">{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setReload((value) => value + 1)}>
          <RefreshCw size={15} aria-hidden="true" /> Réessayer
        </button>
      </div>
    );
  }
  if (!state) return <SkeletonCard lines={4} label="Chargement de votre pièce d’identité…" />;

  const canSend = !state.verified && state.check?.status !== 'pending';
  const mime = file ? identityMimeOf(file) : null;

  return (
    <div className="pf-grid">
      <div className="pf-main">
        <Card title="Pièce d’identité" icon={<IdCard size={18} />}
          description="Facultatif : votre accès aux élèves que vous suivez n’en dépend pas.">
          <div className="mn-identity">
            <Callout tone="info" title="Facultatif, jamais bloquant">
              Rien ne change dans votre espace si vous n’envoyez pas de pièce. Une fois vérifiée par l’équipe LinguaKlar, le badge
              « Identité vérifiée » apparaît à côté de votre nom pour les élèves que vous suivez et leurs professeurs. Le fichier est
              effacé dès la décision, si vous le retirez, ou au bout de 30 jours sans décision.
            </Callout>
            <CheckState state={state} busy={busy} onWithdraw={() => setConfirming(true)} />
            {canSend && (
              <div className="mn-upload">
                <h3 className="mn-upload-title">{state.check ? 'Envoyer une autre pièce' : 'Envoyer une pièce'}</h3>
                <label className={`mn-drop${dragging ? ' is-dragging' : ''}`}
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
                  <Upload size={22} aria-hidden="true" />
                  <strong>Choisir un fichier</strong>
                  <small>Passeport ou carte d’identité : photo JPEG ou PNG, ou PDF, 5 Mo au plus.</small>
                  <input ref={input} type="file" accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" disabled={Boolean(sending)}
                    aria-label="Pièce d’identité (JPEG, PNG ou PDF, 5 Mo au plus)" onChange={onInput} />
                </label>
                {file && (
                  <div className="mn-file">
                    {mime === 'application/pdf' ? <FileText size={20} aria-hidden="true" /> : <FileImage size={20} aria-hidden="true" />}
                    <span><strong translate="no">{file.name}</strong><small>{mime ? identityMimeLabels[mime] : ''} · {fileSizeText(file.size)}</small></span>
                    {!sending && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFile(null)} aria-label="Retirer ce fichier">
                        <X size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
                {fileError && <p className="inline-message warning" role="alert">{fileError}</p>}
                {sending && (
                  <div className="mn-progress" role="status">
                    <span>{stepTexts[sending.step]}{sending.step === 'upload' && sending.progress !== undefined ? ` ${sending.progress} %` : ''}</span>
                    {sending.step === 'upload' && <ProgressBar value={sending.progress ?? 0} label="Envoi de la pièce" />}
                  </div>
                )}
                <div className="mn-upload-actions">
                  <SubmitButton type="button" busy={Boolean(sending)} busyLabel="Envoi…" disabled={!file} onClick={() => void send()}
                    icon={<Upload size={16} aria-hidden="true" />}>Envoyer la pièce</SubmitButton>
                  {!file && !sending && (
                    <button type="button" className="btn btn-ghost" onClick={() => input.current?.click()}>Parcourir…</button>
                  )}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      <aside className="pf-aside" aria-label="Comment se passe la vérification">
        <section className="fl-privacy-card">
          <h2>Comment ça se passe</h2>
          <ol className="mn-steps">
            <li>Vous envoyez une photo ou un PDF de votre passeport ou de votre carte d’identité.</li>
            <li>L’équipe LinguaKlar vérifie que la pièce est lisible et correspond au nom de votre compte.</li>
            <li>Le fichier est effacé dès la décision : seule la date de la vérification est gardée.</li>
          </ol>
          <h3>Qui voit le badge</h3>
          <p className="muted">Les élèves que vous suivez, leurs professeurs et l’équipe LinguaKlar. Jamais la pièce elle-même.</p>
        </section>
      </aside>

      {confirming && (
        <Dialog title="Retirer votre pièce d’identité ?" onClose={() => setConfirming(false)}>
          <div className="mn-confirm">
            <p>Elle ne sera pas vérifiée et son fichier sera effacé. Vous pourrez en envoyer une autre ensuite.</p>
            <div className="mn-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setConfirming(false)}>Garder la pièce</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void withdraw()}>
                <Undo2 size={16} aria-hidden="true" /> Retirer la pièce
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
