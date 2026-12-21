/**
 * Administration, page Utilisateurs, onglet « Certificats » (`?onglet=certificats`, droit « certificates.verify »),
 * EVO-108 à EVO-111 :
 * - certificats de langue déposés par les professeurs et les élèves, par état : contrôles automatiques (niveau, organisme,
 *   numéro, date, doublon entre comptes), scan affiché par son adresse signée de 60 secondes (image, ou PDF ouvert dans un
 *   nouvel onglet), lien du site officiel de vérification de l'organisme, puis vérification ou refus avec un motif ;
 * - retrait d'un certificat LinguaKlar par son code, avec un motif affiché sur la page publique de vérification.
 * Le scan est effacé dès la décision. Aucune publicité dans ces écrans.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle, CheckCircle2, ExternalLink, FileBadge, FileText, Hourglass, MailCheck, RefreshCw, Search, ShieldCheck, ShieldOff, ShieldX, Undo2,
} from 'lucide-react';
import { Badge, Dialog, EmptyState } from '../../components/ui';
import { Avatar, Callout, Facts, SkeletonCard, useToast } from '../../design/kit';
import { roleNames, type AccountRole } from '../../integration/api';
import { fetchPublicCertificate, normalizeCertificateCode, type PublicCertificate } from '../../integration/certificates';
import { useLiveSignal } from '../../integration/live';
import {
  adminFilterLabels, certificateDate, CERTIFICATE_LIMITS, externalStatusLabels, fetchAdminCertificates, fetchCertificateFile, mimeLabels,
  organizationVerifyHints, refuseLanguageCertificate, verifyLanguageCertificate,
  type AdminCertificateFilter, type AdminLanguageCertificate, type CertificateFile,
} from '../../integration/language-certificates';
import { notifyAttentionChanged } from '../exchanges/attention';
import { getError } from '../pilot/admin-common';
import { RevokeDialog } from './UserCertificates';
import '../account/account.css';
import '../minors/minors.css';
import './certificates.css';
import './language-certificates.css';

const filters: readonly AdminCertificateFilter[] = ['pending', 'verified', 'refused', 'all'];
const statusIcons = { pending: Hourglass, verified: ShieldCheck, refused: ShieldX, withdrawn: Undo2 } as const;
const roleOf = (role: string) => roleNames[role as AccountRole] ?? 'Compte';

function decisionLine(item: AdminLanguageCertificate) {
  const by = item.decidedByName;
  const date = certificateDate(item.decidedAt);
  switch (item.status) {
    case 'pending': return `Déposé le ${certificateDate(item.submittedAt)}`;
    case 'verified': return by ? `Vérifié le ${date} par ${by}` : `Vérifié le ${date}`;
    case 'refused': return by ? `Refusé le ${date} par ${by}` : `Refusé le ${date}`;
    default: return `Retiré par son titulaire le ${certificateDate(item.decidedAt)}`;
  }
}

/** Résultat des contrôles automatiques : la liste des points à regarder, ou « rien à signaler ». */
function Checks({ checks }: { checks: string[] }) {
  if (!checks.length) return <Callout tone="success" title="Contrôles automatiques : rien à signaler">Niveau, organisme, numéro, date et doublons contrôlés.</Callout>;
  return (
    <Callout tone="warning" title={checks.length > 1 ? `${checks.length} points à contrôler` : '1 point à contrôler'}>
      <ul className="lcert-checks">{checks.map((check) => <li key={check}>{check}</li>)}</ul>
    </Callout>
  );
}

/** Scan affiché par son adresse signée (60 secondes), lien de vérification officielle, puis la décision. */
function ExamineDialog({ token, item, onClose, onDecided }: {
  token: string; item: AdminLanguageCertificate; onClose: () => void; onDecided: (message: string) => void;
}) {
  const [file, setFile] = useState<CertificateFile | null>(null);
  const [fileError, setFileError] = useState('');
  const [expired, setExpired] = useState(false);
  const [broken, setBroken] = useState(false);
  const [loads, setLoads] = useState(0);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const name = item.user.displayName;

  useEffect(() => {
    let active = true;
    setFile(null);
    setFileError('');
    setExpired(false);
    setBroken(false);
    fetchCertificateFile(token, item.id).then(
      (next) => { if (active) setFile(next); },
      (failure: unknown) => { if (active) setFileError(getError(failure)); },
    );
    return () => { active = false; };
  }, [token, item.id, loads]);
  // L'adresse ne vaut que 60 secondes : passé ce délai, il faut la redemander.
  useEffect(() => {
    if (!file?.expiresAt) return;
    const wait = Date.parse(file.expiresAt) - Date.now();
    if (!Number.isFinite(wait)) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, wait));
    return () => window.clearTimeout(timer);
  }, [file]);
  useEffect(() => { if (refusing) reasonRef.current?.focus(); }, [refusing]);

  async function verify() {
    setBusy(true);
    setError('');
    try {
      await verifyLanguageCertificate(token, item.id);
      onDecided(`Certificat de ${name} vérifié : le scan est effacé.`);
    } catch (failure) {
      setError(getError(failure));
      setBusy(false);
    }
  }
  async function refuse(event: FormEvent) {
    event.preventDefault();
    const text = reason.trim();
    if (!text) { setError('Indiquez le motif du refus.'); return; }
    if (text.length > CERTIFICATE_LIMITS.reason) { setError('Le motif du refus compte 500 caractères au plus.'); return; }
    setBusy(true);
    setError('');
    try {
      await refuseLanguageCertificate(token, item.id, text);
      onDecided(`Certificat de ${name} refusé : le motif lui est envoyé et le scan est effacé.`);
    } catch (failure) {
      setError(getError(failure));
      setBusy(false);
    }
  }

  const pdf = file?.mimeType === 'application/pdf';
  const reload = () => setLoads((value) => value + 1);

  return (
    <Dialog title={`Certificat de ${name}`} onClose={onClose}>
      <div className="mn-viewer">
        <Facts items={[
          { label: 'Organisme', value: item.organizationLabel },
          { label: 'Niveau', value: item.levelCode },
          { label: 'Numéro', value: <span className="lcert-number" translate="no">{item.certificateNumber}</span> },
          { label: 'Délivré le', value: certificateDate(item.issuedOn) || '—' },
        ]} />
        <Checks checks={item.checks} />
        <div className="lcert-verify-link">
          <p>{organizationVerifyHints[item.organization]}</p>
          {item.verifyUrl && (
            <a className="btn btn-soft btn-sm" href={item.verifyUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={15} aria-hidden="true" /> Vérifier sur le site officiel
            </a>
          )}
        </div>
        <div className="mn-viewer-frame">
          {fileError ? <p className="inline-message warning" role="alert">{fileError}</p>
            : !file ? <SkeletonCard lines={2} label="Chargement du scan…" />
            : pdf ? (
              <div className="mn-viewer-pdf">
                <FileText size={32} aria-hidden="true" />
                <span>Document PDF : il s’ouvre dans un nouvel onglet, le temps de la vérification.</span>
                {expired ? (
                  <button type="button" className="btn btn-soft btn-sm" onClick={reload}><RefreshCw size={15} aria-hidden="true" /> Redemander l’adresse</button>
                ) : (
                  <a className="btn btn-soft btn-sm" href={file.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={15} aria-hidden="true" /> Ouvrir le scan
                  </a>
                )}
              </div>
            ) : broken ? (
              <div className="mn-viewer-pdf">
                <span>L’image ne s’affiche plus : son adresse a expiré.</span>
                <button type="button" className="btn btn-soft btn-sm" onClick={reload}><RefreshCw size={15} aria-hidden="true" /> Recharger le scan</button>
              </div>
            ) : (
              <img src={file.url} alt={`Scan du certificat ${item.organizationLabel} ${item.levelCode} de ${name}`} referrerPolicy="no-referrer"
                onError={() => setBroken(true)} />
            )}
        </div>
        <div className="mn-viewer-meta">
          <span>{file ? mimeLabels[file.mimeType] : 'Scan'} · déposé le {certificateDate(item.submittedAt)} · {expired ? 'adresse expirée' : 'adresse valable 60 secondes'}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={reload} disabled={!file && !fileError}>
            <RefreshCw size={15} aria-hidden="true" /> Recharger
          </button>
        </div>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        {refusing ? (
          <form className="mn-refuse" onSubmit={(event) => void refuse(event)}>
            <label>Motif du refus
              <textarea ref={reasonRef} value={reason} maxLength={CERTIFICATE_LIMITS.reason + 50} onChange={(event) => setReason(event.target.value)}
                placeholder="Par exemple : le numéro ne figure pas sur le site de l’organisme." />
            </label>
            <small className={reason.trim().length > CERTIFICATE_LIMITS.reason ? 'is-over' : undefined} aria-live="polite">
              {reason.trim().length} / {CERTIFICATE_LIMITS.reason}
            </small>
            <p className="muted">{name} lit ce motif dans sa cloche et peut déposer un autre certificat.</p>
            <div className="mn-confirm-actions">
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setRefusing(false); setError(''); }}>Annuler</button>
              <button type="submit" className="btn btn-danger" disabled={busy}><ShieldX size={16} aria-hidden="true" /> Refuser le certificat</button>
            </div>
          </form>
        ) : (
          <div className="mn-confirm-actions">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setRefusing(true)}>
              <ShieldX size={16} aria-hidden="true" /> Refuser…
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void verify()}>
              <ShieldCheck size={16} aria-hidden="true" /> Vérifier le certificat
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Retrait d'un certificat LinguaKlar : code saisi, certificat retrouvé par sa page publique, puis le motif. */
function RevokeByCode({ token }: { token: string }) {
  const [code, setCode] = useState('');
  const [found, setFound] = useState<PublicCertificate | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState(false);

  async function search(event: FormEvent) {
    event.preventDefault();
    const normalized = normalizeCertificateCode(code);
    if (!normalized) { setError('Saisissez le code du certificat, par exemple LK-B1-7KQ4-M2XA.'); return; }
    setBusy(true);
    setError('');
    setFound(null);
    try {
      setFound(await fetchPublicCertificate(normalized));
    } catch (failure) {
      setError(getError(failure, 'Aucun certificat ne porte ce code.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="lcert-revoke" aria-labelledby="lcert-revoke-title">
      <h3 id="lcert-revoke-title">Retirer un certificat LinguaKlar</h3>
      <p className="lcert-muted">Fraude constatée ou erreur de délivrance : le certificat n’est plus valable et sa page de vérification affiche le
        retrait avec votre motif. Son titulaire est prévenu.</p>
      <form className="lcert-revoke-row" onSubmit={(event) => void search(event)}>
        <label className="lcert-field">Code du certificat
          <input value={code} onChange={(event) => { setCode(event.target.value); setFound(null); }} placeholder="LK-B1-XXXX-XXXX"
            autoComplete="off" spellCheck={false} maxLength={40} />
        </label>
        <button type="submit" className="btn btn-outline" disabled={busy}><Search size={16} aria-hidden="true" /> Rechercher</button>
      </form>
      {error && <p className="inline-message warning" role="alert">{error}</p>}
      {found && (
        <div className={`lcert-found${found.status === 'revoked' ? ' is-revoked' : ''}`}>
          <Facts items={[
            { label: 'Titulaire', value: found.holderName },
            { label: 'Niveau', value: found.levelCode },
            { label: 'Délivré le', value: certificateDate(found.issuedAt) },
            { label: 'État', value: found.status === 'revoked' ? 'Retiré' : 'Valable' },
          ]} />
          {found.status === 'revoked' ? (
            <p className="lcert-muted">{found.revokedReason ? `Retiré le ${certificateDate(found.revokedAt)} · Motif : ${found.revokedReason}`
              : `Retiré le ${certificateDate(found.revokedAt)}`}</p>
          ) : (
            <div>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setRevoking(true)}>
                <ShieldOff size={15} aria-hidden="true" /> Retirer ce certificat…
              </button>
            </div>
          )}
        </div>
      )}
      {revoking && found && (
        <RevokeDialog token={token} certificate={found} onClose={() => setRevoking(false)}
          onRevoked={(next) => { setRevoking(false); setFound(next ?? { ...found, status: 'revoked' }); }} />
      )}
    </section>
  );
}

export function AdminCertificatesPanel({ token, onChanged }: { token: string; onChanged?: () => void }) {
  const toast = useToast();
  const [filter, setFilter] = useState<AdminCertificateFilter>('pending');
  const [items, setItems] = useState<AdminLanguageCertificate[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [examining, setExamining] = useState<AdminLanguageCertificate | null>(null);
  // Certificat déposé ou retiré, décision d'un autre administrateur : relu en direct (jamais pendant l'examen).
  useLiveSignal(['accounts'], () => setReload((value) => value + 1), { minGapMs: 1500, enabled: !examining });

  useEffect(() => {
    let active = true;
    setError('');
    setItems(null);
    fetchAdminCertificates(token, filter).then(
      (list) => { if (active) setItems(list); },
      (failure: unknown) => { if (active) setError(getError(failure)); },
    );
    return () => { active = false; };
  }, [token, filter, reload]);

  const empty = useMemo(() => ({
    pending: 'Aucun certificat à vérifier', verified: 'Aucun certificat vérifié', refused: 'Aucun certificat refusé', all: 'Aucun certificat déposé',
  } satisfies Record<AdminCertificateFilter, string>), []);

  function decided(message: string) {
    setExamining(null);
    toast(message);
    notifyAttentionChanged();
    setReload((value) => value + 1);
    onChanged?.();
  }

  return (
    <section className="kit-card is-flush admin-panel lc-enter" aria-labelledby="lcert-admin-title">
      <h2 id="lcert-admin-title" className="sr-only">Certificats de langue</h2>
      <div className="admin-panel-head acct-panel-head">
        <label className="mn-filter">État
          <select value={filter} onChange={(event) => setFilter(event.target.value as AdminCertificateFilter)}>
            {filters.map((value) => <option key={value} value={value}>{adminFilterLabels[value]}</option>)}
          </select>
        </label>
        <button className="icon-button admin-refresh lc-refresh" type="button" onClick={() => setReload((value) => value + 1)}
          aria-label="Actualiser les certificats" title="Actualiser">
          <RefreshCw size={18} aria-hidden="true" />
        </button>
      </div>
      {error ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{error}</Callout></div>
        : items === null ? <div className="admin-panel-message"><SkeletonCard lines={3} label="Chargement des certificats…" /></div>
        : items.length === 0 ? (
          <EmptyState icon={<FileBadge size={26} />} title={empty[filter]}
            description="Les professeurs déposent leur certificat de langue depuis leur profil, onglet « Certificats »." />
        ) : (
          <ul className="acct-rows lc-stagger" aria-label="Certificats de langue">
            {items.map((item) => {
              const Icon = statusIcons[item.status];
              const status = externalStatusLabels[item.status];
              return (
                <li key={item.id}>
                  <div className="acct-row is-static">
                    <Avatar name={item.user.displayName} id={item.user.id} size={40} />
                    <span className="acct-row-main">
                      <strong>{item.user.displayName}</strong>
                      <small>{roleOf(item.user.role)} · {item.organizationLabel} {item.levelCode} · n° <span className="lcert-number" translate="no">{item.certificateNumber}</span></small>
                      <span className="acct-row-tags">
                        <Badge tone={status.tone}>{status.label}</Badge>
                        {item.status === 'pending' && (item.checks.length
                          ? <span className="lcert-row-checks"><AlertTriangle size={14} aria-hidden="true" />{item.checks.length > 1 ? `${item.checks.length} points à contrôler` : '1 point à contrôler'}</span>
                          : <span className="lcert-row-checks is-clear"><CheckCircle2 size={14} aria-hidden="true" />Contrôles sans alerte</span>)}
                      </span>
                      <span className="acct-row-line"><Icon size={14} aria-hidden="true" />{decisionLine(item)}</span>
                      {item.status === 'refused' && item.refusalReason && <small className="acct-reason">Motif : {item.refusalReason}</small>}
                    </span>
                    {item.status === 'pending' && (
                      <span className="acct-row-actions">
                        <button type="button" className="btn btn-soft btn-sm" onClick={() => setExamining(item)}
                          aria-label={`Examiner le certificat de ${item.user.displayName}`}>
                          <MailCheck size={15} aria-hidden="true" /> Examiner
                        </button>
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      <p className="admin-panel-foot">
        Un professeur n’enseigne qu’une fois son certificat vérifié (B1 au moins), et seulement les niveaux inférieurs au sien. Le scan est
        effacé dès la décision ; seuls l’organisme, le niveau et l’année restent visibles sur son profil.
      </p>
      <RevokeByCode token={token} />
      {examining && <ExamineDialog token={token} item={examining} onClose={() => setExamining(null)} onDecided={decided} />}
    </section>
  );
}
