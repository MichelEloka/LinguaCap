/**
 * Administration, page Utilisateurs (EVO-102) :
 * - onglet « Mineurs sans suiveur » (`?onglet=mineurs`, toute l'administration) : élèves de moins de 15 ans sans suiveur
 *   accepté, échéance la plus proche d'abord, urgents sous 7 jours, invitations encore ouvertes, fiche de l'élève ;
 * - onglet « Pièces d'identité » (`?onglet=identites`, droit « identities.verify ») : pièces des suiveurs par état, pièce
 *   affichée par son adresse signée de 60 secondes (image, ou PDF ouvert dans un nouvel onglet : la politique de sécurité
 *   du site interdit de l'intégrer), vérification ou refus avec un motif (500 caractères au plus).
 * Aucune publicité dans ces écrans.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2, ChevronRight, ExternalLink, FileText, Hourglass, IdCard, MailCheck, RefreshCw, ShieldCheck, ShieldX, TimerOff, Undo2, UsersRound,
} from 'lucide-react';
import { Badge, Dialog, EmptyState } from '../../components/ui';
import { Avatar, Callout, Segmented, SkeletonCard, useToast } from '../../design/kit';
import { useLiveSignal } from '../../integration/live';
import {
  daysLeftText, deadlineDay, fetchAdminIdentityChecks, fetchAdminMinors, fetchIdentityFile, identityDate, identityFilterLabels,
  identityMimeLabels, identityStatusLabels, refuseIdentityCheck, REFUSAL_REASON_MAX, verifyIdentityCheck,
  type AdminIdentityCheck, type AdminMinor, type IdentityCheckFilter, type IdentityFile,
} from '../../integration/identity-checks';
import { notifyAttentionChanged } from '../exchanges/attention';
import { getError } from '../pilot/admin-common';
import '../account/account.css';
import './minors.css';

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

// ---------------------------------------------------------------------------------------------------------------------
// Élèves de moins de 15 ans sans suiveur
// ---------------------------------------------------------------------------------------------------------------------

type MinorFilter = 'all' | 'urgent';

export function MinorsPanel({ token, onOpenUser, onLoaded }: {
  token: string;
  /** Ouvre la fiche de l'élève (onglet Comptes). */
  onOpenUser: (userId: string) => void;
  /** Liste lue : le compteur de l'onglet suit. */
  onLoaded?: (minors: AdminMinor[]) => void;
}) {
  const [minors, setMinors] = useState<AdminMinor[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<MinorFilter>('all');
  const [reload, setReload] = useState(0);
  // Suiveur invité, accepté ou retiré, mention « moins de 15 ans » changée : relu en direct.
  useLiveSignal(['followers', 'accounts', 'deletions'], () => setReload((value) => value + 1), { minGapMs: 1500 });

  useEffect(() => {
    let active = true;
    setError('');
    fetchAdminMinors(token).then(
      (list) => { if (active) { setMinors(list); onLoaded?.(list); } },
      (failure: unknown) => { if (active) { setMinors(null); setError(getError(failure)); } },
    );
    return () => { active = false; };
  }, [token, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const urgentCount = (minors ?? []).filter((minor) => minor.urgent).length;
  const visible = (minors ?? []).filter((minor) => filter === 'all' || minor.urgent);

  return (
    <section className="kit-card is-flush admin-panel lc-enter" aria-labelledby="mn-minors-title">
      <h2 id="mn-minors-title" className="sr-only">Élèves de moins de 15 ans sans suiveur</h2>
      <div className="admin-panel-head acct-panel-head">
        <Segmented<MinorFilter> label="Échéance" value={filter} onChange={setFilter} options={[
          { value: 'all', label: `Tous · ${minors?.length ?? 0}` },
          { value: 'urgent', label: `Moins de 7 jours · ${urgentCount}` },
        ]} />
        <button className="icon-button admin-refresh lc-refresh" type="button" onClick={() => setReload((value) => value + 1)}
          aria-label="Actualiser les élèves sans suiveur" title="Actualiser">
          <RefreshCw size={18} aria-hidden="true" />
        </button>
      </div>
      {error ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{error}</Callout></div>
        : minors === null ? <div className="admin-panel-message"><SkeletonCard lines={3} label="Chargement des élèves sans suiveur…" /></div>
        : visible.length === 0 ? (
          <EmptyState icon={<UsersRound size={26} />} title={filter === 'urgent' ? 'Aucune échéance dans les 7 jours' : 'Aucun élève sans suiveur'}
            description="Un élève de moins de 15 ans apparaît ici tant qu’aucun parent ou tuteur n’a accepté de le suivre." />
        ) : (
          <ul className="acct-rows lc-stagger" aria-label="Élèves sans suiveur">
            {visible.map((minor) => (
              <li key={minor.learnerId}>
                <div className={`acct-row is-static${minor.urgent ? ' is-overdue' : ''}`}>
                  <Avatar name={minor.displayName} src={minor.photoUrl} id={minor.learnerId} size={40} />
                  <span className="acct-row-main">
                    <strong>{minor.displayName}</strong>
                    <small>{minor.teacherName ? `Professeur : ${minor.teacherName}` : 'Élève autonome'}</small>
                    <span className="acct-row-tags">
                      {minor.urgent && <Badge tone="red">Moins de 7 jours</Badge>}
                      <Badge tone={minor.pendingFollowers ? 'blue' : 'neutral'}>
                        {minor.pendingFollowers ? plural(minor.pendingFollowers, 'invitation en attente', 'invitations en attente') : 'Aucune invitation en cours'}
                      </Badge>
                    </span>
                    <span className={`acct-row-line${minor.urgent ? ' is-warning' : ''}`}>
                      <Hourglass size={14} aria-hidden="true" />
                      Échéance le {deadlineDay(minor.deadline)} · {daysLeftText(minor.daysLeft)}
                    </span>
                  </span>
                  <span className="acct-row-actions">
                    <button type="button" className="btn btn-soft btn-sm" onClick={() => onOpenUser(minor.learnerId)}
                      aria-label={`Ouvrir la fiche de ${minor.displayName}`}>Fiche <ChevronRight size={15} aria-hidden="true" /></button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      <p className="admin-panel-foot">
        Sans suiveur accepté à l’échéance, le traitement quotidien supprime le compte. L’élève et son professeur reçoivent des
        rappels (7, 14 et 21 jours après le début, puis chaque jour la dernière semaine) ; inviter un suiveur se fait depuis la
        fiche de l’élève.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Pièces d'identité des suiveurs
// ---------------------------------------------------------------------------------------------------------------------

const filters: readonly IdentityCheckFilter[] = ['pending', 'verified', 'refused', 'withdrawn', 'expired', 'all'];
const statusIcons = { pending: Hourglass, verified: ShieldCheck, refused: ShieldX, withdrawn: Undo2, expired: TimerOff } as const;

/** Ligne de décision : « Vérifiée le … par … », « Refusée le … par … », « Retirée le … », « Expirée le … ». */
function decisionLine(check: AdminIdentityCheck) {
  const by = check.decidedByName ? ` par ${check.decidedByName}` : '';
  switch (check.status) {
    case 'pending': return `À décider avant le ${identityDate(check.expiresAt)}`;
    case 'verified': return `Vérifiée le ${identityDate(check.decidedAt)}${by}`;
    case 'refused': return `Refusée le ${identityDate(check.decidedAt)}${by}`;
    case 'withdrawn': return `Retirée par le suiveur le ${identityDate(check.decidedAt)}`;
    case 'expired': return `Expirée le ${identityDate(check.decidedAt ?? check.expiresAt)}, sans décision`;
  }
}

function LinkedLearners({ check }: { check: AdminIdentityCheck }) {
  if (!check.learners.length) return <small>Ne suit aucun élève pour le moment.</small>;
  return (
    <ul className="mn-row-learners" aria-label={`Élèves liés à ${check.followerName}`}>
      {check.learners.map((learner) => (
        <li key={learner.learnerId}>
          {learner.displayName}
          {learner.under15 && <Badge tone="amber">Moins de 15 ans</Badge>}
          {learner.linkStatus !== 'active' && <Badge tone="neutral">Invitation</Badge>}
        </li>
      ))}
    </ul>
  );
}

/** Pièce affichée par son adresse signée (60 secondes), puis la décision : vérifier, ou refuser avec un motif. */
function ExamineDialog({ token, check, onClose, onDecided }: {
  token: string; check: AdminIdentityCheck; onClose: () => void; onDecided: (check: AdminIdentityCheck | null, message: string) => void;
}) {
  const [file, setFile] = useState<IdentityFile | null>(null);
  const [fileError, setFileError] = useState('');
  const [expired, setExpired] = useState(false);
  const [broken, setBroken] = useState(false);
  const [loads, setLoads] = useState(0);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    setFile(null);
    setFileError('');
    setExpired(false);
    setBroken(false);
    fetchIdentityFile(token, check.id).then(
      (next) => { if (active) setFile(next); },
      (failure: unknown) => { if (active) setFileError(getError(failure)); },
    );
    return () => { active = false; };
  }, [token, check.id, loads]);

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
      const next = await verifyIdentityCheck(token, check.id);
      onDecided(next, `Identité de ${check.followerName} vérifiée : le fichier est effacé.`);
    } catch (failure) {
      setError(getError(failure));
      setBusy(false);
    }
  }
  async function refuse(event: FormEvent) {
    event.preventDefault();
    const text = reason.trim();
    if (!text) { setError('Indiquez le motif du refus.'); return; }
    if (text.length > REFUSAL_REASON_MAX) { setError('Le motif du refus compte 500 caractères au plus.'); return; }
    setBusy(true);
    setError('');
    try {
      const next = await refuseIdentityCheck(token, check.id, text);
      onDecided(next, `Pièce de ${check.followerName} refusée : le motif lui est envoyé et le fichier est effacé.`);
    } catch (failure) {
      setError(getError(failure));
      setBusy(false);
    }
  }

  const pdf = file?.mimeType === 'application/pdf';
  const reload = () => setLoads((value) => value + 1);

  return (
    <Dialog title={`Pièce de ${check.followerName}`} onClose={onClose}>
      <div className="mn-viewer">
        <div className="mn-viewer-frame">
          {fileError ? <p className="inline-message warning" role="alert">{fileError}</p>
            : !file ? <SkeletonCard lines={2} label="Chargement de la pièce…" />
            : pdf ? (
              <div className="mn-viewer-pdf">
                <FileText size={32} aria-hidden="true" />
                <span>Document PDF : il s’ouvre dans un nouvel onglet, le temps de la vérification.</span>
                {expired ? (
                  <button type="button" className="btn btn-soft btn-sm" onClick={reload}><RefreshCw size={15} aria-hidden="true" /> Redemander l’adresse</button>
                ) : (
                  <a className="btn btn-soft btn-sm" href={file.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={15} aria-hidden="true" /> Ouvrir la pièce
                  </a>
                )}
              </div>
            ) : broken ? (
              <div className="mn-viewer-pdf">
                <span>L’image ne s’affiche plus : son adresse a expiré.</span>
                <button type="button" className="btn btn-soft btn-sm" onClick={reload}><RefreshCw size={15} aria-hidden="true" /> Recharger la pièce</button>
              </div>
            ) : (
              <img src={file.url} alt={`Pièce d’identité de ${check.followerName}`} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
            )}
        </div>
        <div className="mn-viewer-meta">
          <span>{identityMimeLabels[check.mimeType]} · envoyée le {identityDate(check.submittedAt)} · {expired ? 'adresse expirée' : 'adresse valable 60 secondes'}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={reload} disabled={!file && !fileError}>
            <RefreshCw size={15} aria-hidden="true" /> Recharger
          </button>
        </div>
        <LinkedLearners check={check} />
        <Callout tone="info">Vérifiez que la pièce est lisible, valide et au nom de {check.followerName}. Le fichier est effacé dès votre décision.</Callout>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
        {refusing ? (
          <form className="mn-refuse" onSubmit={(event) => void refuse(event)}>
            <label>Motif du refus
              <textarea ref={reasonRef} value={reason} maxLength={REFUSAL_REASON_MAX + 50} onChange={(event) => setReason(event.target.value)}
                placeholder="Par exemple : la photo est floue, le nom ne se lit pas." />
            </label>
            <small className={reason.trim().length > REFUSAL_REASON_MAX ? 'is-over' : undefined} aria-live="polite">
              {reason.trim().length} / {REFUSAL_REASON_MAX}
            </small>
            <p className="muted">Le suiveur lit ce motif dans son espace et peut envoyer une autre pièce.</p>
            <div className="mn-confirm-actions">
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setRefusing(false); setError(''); }}>Annuler</button>
              <button type="submit" className="btn btn-danger" disabled={busy}><ShieldX size={16} aria-hidden="true" /> Refuser la pièce</button>
            </div>
          </form>
        ) : (
          <div className="mn-confirm-actions">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setRefusing(true)}>
              <ShieldX size={16} aria-hidden="true" /> Refuser…
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void verify()}>
              <ShieldCheck size={16} aria-hidden="true" /> Vérifier l’identité
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function IdentityChecksPanel({ token, onChanged }: { token: string; onChanged?: () => void }) {
  const toast = useToast();
  const [filter, setFilter] = useState<IdentityCheckFilter>('pending');
  const [checks, setChecks] = useState<AdminIdentityCheck[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [examining, setExamining] = useState<AdminIdentityCheck | null>(null);
  // Pièce envoyée ou retirée par un suiveur, décision d'un autre administrateur : relu en direct (jamais pendant l'examen).
  useLiveSignal(['accounts', 'followers'], () => setReload((value) => value + 1), { minGapMs: 1500, enabled: !examining });

  useEffect(() => {
    let active = true;
    setError('');
    setChecks(null);
    fetchAdminIdentityChecks(token, filter).then(
      (list) => { if (active) setChecks(list); },
      (failure: unknown) => { if (active) setError(getError(failure)); },
    );
    return () => { active = false; };
  }, [token, filter, reload]);

  const empty = useMemo(() => ({
    pending: 'Aucune pièce à vérifier', verified: 'Aucune pièce vérifiée', refused: 'Aucune pièce refusée',
    withdrawn: 'Aucune pièce retirée', expired: 'Aucune pièce expirée', all: 'Aucune pièce envoyée',
  } satisfies Record<IdentityCheckFilter, string>), []);

  function decided(_next: AdminIdentityCheck | null, message: string) {
    setExamining(null);
    toast(message);
    notifyAttentionChanged();
    setReload((value) => value + 1);
    onChanged?.();
  }

  return (
    <section className="kit-card is-flush admin-panel lc-enter" aria-labelledby="mn-checks-title">
      <h2 id="mn-checks-title" className="sr-only">Pièces d’identité des suiveurs</h2>
      <div className="admin-panel-head acct-panel-head">
        <label className="mn-filter">État
          <select value={filter} onChange={(event) => setFilter(event.target.value as IdentityCheckFilter)}>
            {filters.map((value) => <option key={value} value={value}>{identityFilterLabels[value]}</option>)}
          </select>
        </label>
        <button className="icon-button admin-refresh lc-refresh" type="button" onClick={() => setReload((value) => value + 1)}
          aria-label="Actualiser les pièces d’identité" title="Actualiser">
          <RefreshCw size={18} aria-hidden="true" />
        </button>
      </div>
      {error ? <div className="admin-panel-message" role="alert"><Callout tone="warning">{error}</Callout></div>
        : checks === null ? <div className="admin-panel-message"><SkeletonCard lines={3} label="Chargement des pièces d’identité…" /></div>
        : checks.length === 0 ? (
          <EmptyState icon={<IdCard size={26} />} title={empty[filter]}
            description="Les suiveurs peuvent envoyer une pièce d’identité depuis leur profil. C’est facultatif : leur accès n’en dépend pas." />
        ) : (
          <ul className="acct-rows lc-stagger" aria-label="Pièces d’identité">
            {checks.map((check) => {
              const Icon = statusIcons[check.status];
              return (
                <li key={check.id}>
                  <div className="acct-row is-static">
                    <Avatar name={check.followerName} id={check.followerId} size={40} />
                    <span className="acct-row-main">
                      <strong>{check.followerName}</strong>
                      <small>{identityMimeLabels[check.mimeType]} · envoyée le {identityDate(check.submittedAt)}</small>
                      <span className="acct-row-tags">
                        <Badge tone={identityStatusLabels[check.status].tone}>{identityStatusLabels[check.status].label}</Badge>
                      </span>
                      <LinkedLearners check={check} />
                      <span className="acct-row-line">
                        {check.status === 'verified' ? <CheckCircle2 size={14} aria-hidden="true" /> : <Icon size={14} aria-hidden="true" />}
                        {decisionLine(check)}
                      </span>
                      {check.status === 'refused' && check.refusalReason && <small className="acct-reason">Motif : {check.refusalReason}</small>}
                    </span>
                    {check.status === 'pending' && (
                      <span className="acct-row-actions">
                        <button type="button" className="btn btn-soft btn-sm" onClick={() => setExamining(check)} disabled={!check.fileAvailable}
                          aria-label={`Examiner la pièce de ${check.followerName}`}>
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
        Facultative pour les suiveurs, la pièce donne le badge « Identité vérifiée ». Son fichier est effacé dès la décision, au
        retrait par le suiveur ou 30 jours après l’envoi ; seule la trace de la décision reste.
      </p>
      {examining && <ExamineDialog token={token} check={examining} onClose={() => setExamining(null)} onDecided={decided} />}
    </section>
  );
}
