import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import {
  BadgeCheck, CalendarX2, Database, Download, Eye, EyeOff, KeyRound, LaptopMinimal, Lightbulb, LockKeyhole, LogOut, Mail, MailCheck, MailWarning,
  MonitorSmartphone, MoonStar, PencilLine, Send, ShieldCheck, Trash2,
} from 'lucide-react';
import { Dialog } from '../../components/ui';
import { Callout, Card, Drawer, SkeletonCard, useToast } from '../../design/kit';
import { authLinkParams } from '../../app/config';
import { createReauthClient, supabase, type ProfileV2 } from '../../integration/api';
import { deactivateMyAccount, DELETION_GRACE_DAYS, downloadMyData, formatLongDate, requestMyDeletion } from '../../integration/account';
import { isSuperAdmin } from '../../integration/admin-rights';
import { authErrorText, PASSWORD_RULE_TEXT, passwordRules } from './profile-model';
import { PhoneCard } from '../account/PhoneVerification';
import '../account/account.css';

/** Adresse de retour des liens de confirmation, autorisée telle quelle dans la configuration Auth. */
const confirmationUrl = () => new URL('/espace/profil', window.location.origin).href;

/**
 * La page s'ouvre au retour d'un lien de changement d'adresse : Supabase ajoute `#message=…` (première confirmation),
 * `type=email_change` (seconde) ou une erreur ; `?adresse=confirmee` sert au simulateur.
 */
export function isEmailLinkReturn(search: URLSearchParams) {
  return search.get('adresse') === 'confirmee' || authLinkParams.get('type') === 'email_change' || authLinkParams.has('message')
    || authLinkParams.has('error_code');
}
const normalizeEmail = (value: string) => value.trim().toLowerCase();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Notice = { tone: 'success' | 'info' | 'warning'; title: string; text: string } | null;

/** Jeton de la session de l'espace (le panneau n'en reçoit pas : il le lit au moment de l'action). */
async function sessionToken(): Promise<string | null> {
  const { data } = await supabase?.auth.getSession() ?? { data: { session: null } };
  return data.session?.access_token ?? null;
}

/**
 * Onglet « Sécurité » : adresse e-mail (changement avec double confirmation), mot de passe (actuel vérifié, règle du projet),
 * déconnexion des autres appareils, export des données, désactivation (EVO-071) et suppression du compte (EVO-049). Tout passe par Supabase Auth dans le navigateur : aucun service LinguaKlar ne voit
 * un mot de passe ni n'écrit l'adresse ; Identités recopie seulement l'adresse vérifiée à la lecture de /me.
 */
export function SecurityPanel({ me, token, onRefresh }: { me: ProfileV2; token?: string; onRefresh: () => Promise<void> }) {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [notice, setNotice] = useState<Notice>(null);
  const [editing, setEditing] = useState<'email' | 'password' | null>(null);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [deactivationError, setDeactivationError] = useState('');
  const returning = useRef(isEmailLinkReturn(searchParams));
  // Le supra administrateur ne désactive ni ne supprime son compte : il transfère d'abord son rôle (EVO-069).
  const superAdmin = isSuperAdmin(me);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => { if (active && session) setUser(session.user); });
    // Lecture fraîche chez Supabase : une confirmation faite depuis un autre appareil apparaît aussitôt.
    void supabase.auth.getUser().then(async ({ data: fresh }) => {
      if (!active) return;
      if (fresh.user) setUser(fresh.user);
      setLoading(false);
      if (returning.current) {
        returning.current = false;
        setNotice(returnNotice(fresh.user));
        setSearchParams((params) => {
          const copy = new URLSearchParams(params);
          copy.delete('adresse');
          copy.set('onglet', 'securite');
          return copy;
        }, { replace: true });
        await onRefresh();
      }
    }, () => { if (active) setLoading(false); });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const email = user?.email ?? me.email ?? '';
  const pending = user?.new_email && normalizeEmail(user.new_email) !== normalizeEmail(email) ? user.new_email : null;

  async function resend() {
    if (!supabase || !pending || busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.updateUser({ email: pending }, { emailRedirectTo: confirmationUrl() });
      if (error) toast(authErrorText(error, 'email'), 'warning');
      else {
        if (data.user) setUser(data.user);
        toast('Les deux liens de confirmation ont été renvoyés.');
      }
    } catch {
      toast('Le service de compte est momentanément inaccessible.', 'warning');
    } finally {
      setBusy(false);
    }
  }

  async function signOutOthers() {
    if (!supabase || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) toast(authErrorText(error, 'signout'), 'warning');
      else {
        toast('Vos autres appareils sont déconnectés.');
        setPasswordChanged(false);
      }
    } catch {
      toast(authErrorText(null, 'signout'), 'warning');
    } finally {
      setBusy(false);
      setConfirmSignOut(false);
    }
  }

  /** Désactivation (EVO-071) : le profil relu porte l'état `deactivated`, la garde de l'espace affiche sa page. */
  async function deactivate() {
    if (busy) return;
    setBusy(true);
    setDeactivationError('');
    try {
      const token = await sessionToken();
      if (!token) throw new Error('Votre session a expiré : reconnectez-vous.');
      await deactivateMyAccount(token);
      setDeactivating(false);
      toast('Votre compte est désactivé. Reconnectez-vous pour le réactiver.');
      await onRefresh();
    } catch (failure) {
      setDeactivationError(failure instanceof Error ? failure.message : 'La désactivation a échoué. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  async function exportData() {
    if (exporting) return;
    setExporting(true);
    try {
      const token = await sessionToken();
      if (!token) throw new Error('Votre session a expiré : reconnectez-vous.');
      const name = await downloadMyData(token);
      toast(`Vos données sont téléchargées (${name}).`);
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : 'Le téléchargement a échoué. Réessayez.', 'warning');
    } finally {
      setExporting(false);
    }
  }

  if (!supabase) {
    return <div className="pf-security"><Callout tone="warning" title="Sécurité indisponible">La configuration Auth de cet environnement est incomplète.</Callout></div>;
  }
  if (loading) return <div className="pf-security"><SkeletonCard lines={4} label="Lecture de votre compte…" /></div>;

  return (
    <div className="pf-grid">
      <div className="pf-security lc-stagger">
        {notice && (
          <div role="status"><Callout tone={notice.tone} title={notice.title}>{notice.text}</Callout></div>
        )}
        <Card title="Adresse e-mail" icon={<Mail size={18} />} description="Elle vous sert à vous connecter et à recevoir les messages de LinguaKlar.">
          <div className="pf-email-row">
            <span className="pf-email-icon" aria-hidden="true"><MailCheck size={20} /></span>
            <div className="pf-email-text">
              <small>Adresse actuelle</small>
              <strong className="pf-email" data-testid="adresse-actuelle">{email || 'Adresse inconnue'}</strong>
            </div>
            <span className="badge badge-green pf-verified"><BadgeCheck size={14} aria-hidden="true" /> Vérifiée</span>
          </div>
          {pending && (
            <div className="pf-pending" role="status">
              <span className="pf-pending-icon" aria-hidden="true"><MailWarning size={20} /></span>
              <div>
                <strong>En attente de confirmation : {pending}</strong>
                <p>Ouvrez les deux liens envoyés, l’un à {email}, l’autre à {pending}. Votre adresse ne changera qu’après ces deux confirmations.</p>
                <button type="button" className="text-link" onClick={() => void resend()} disabled={busy}><Send size={15} aria-hidden="true" /> Renvoyer les liens</button>
              </div>
            </div>
          )}
          <div className="pf-card-actions">
            <button type="button" className="btn btn-outline" onClick={() => setEditing('email')}>
              <PencilLine size={17} aria-hidden="true" /> {pending ? 'Choisir une autre adresse' : 'Changer d’adresse'}
            </button>
          </div>
        </Card>

        <PhoneCard me={me} token={token ?? null} onChanged={() => void onRefresh()} />

        <Card title="Mot de passe" icon={<KeyRound size={18} />} description={`${PASSWORD_RULE_TEXT}. Choisissez-en un que vous n’utilisez nulle part ailleurs.`}>
          {passwordChanged && (
            <Callout tone="success" title="Mot de passe changé">
              Vous restez connecté sur cet appareil. Si quelqu’un d’autre connaissait l’ancien, déconnectez aussi vos autres appareils.
            </Callout>
          )}
          <div className="pf-card-actions">
            <button type="button" className="btn btn-outline" onClick={() => setEditing('password')}>
              <KeyRound size={17} aria-hidden="true" /> Changer de mot de passe
            </button>
          </div>
        </Card>

        <Card title="Appareils connectés" icon={<LaptopMinimal size={18} />}
          description="Fermez les sessions ouvertes sur vos autres ordinateurs, téléphones ou tablettes ; celle-ci reste ouverte.">
          <div className="pf-card-actions">
            <button type="button" className="btn btn-outline" onClick={() => setConfirmSignOut(true)} disabled={busy}>
              <LogOut size={17} aria-hidden="true" /> Se déconnecter des autres appareils
            </button>
          </div>
        </Card>

        <Card title="Vos données" icon={<Database size={18} />}
          description="Téléchargez tout ce que LinguaKlar garde à votre sujet : profil, parcours, réponses, messages et liste de vos enregistrements, dans un fichier JSON.">
          <div className="pf-card-actions">
            <button type="button" className="btn btn-outline" onClick={() => void exportData()} disabled={exporting}>
              {exporting ? <span className="acct-spinner" aria-hidden="true" /> : <Download size={17} aria-hidden="true" />}
              {exporting ? 'Préparation du fichier…' : 'Télécharger mes données'}
            </button>
          </div>
        </Card>

        <Card title="Désactiver mon compte" icon={<MoonStar size={18} />}
          description="Mettez votre compte en pause : personne ne le voit plus et vos données sont gardées. Vous le réactivez simplement en vous reconnectant.">
          <div className="pf-card-actions">
            <button type="button" className="btn btn-outline" onClick={() => { setDeactivationError(''); setDeactivating(true); }}
              disabled={superAdmin} title={superAdmin ? 'Transférez d’abord votre rôle de supra administrateur.' : undefined}>
              <MoonStar size={17} aria-hidden="true" /> Désactiver mon compte…
            </button>
          </div>
        </Card>

        <Card title="Supprimer mon compte" icon={<Trash2 size={18} />}
          description={`Votre compte et vos données personnelles sont effacés ${DELETION_GRACE_DAYS} jours après la demande ; vous pouvez changer d’avis d’ici là.`}>
          <div className="pf-card-actions">
            <button type="button" className="btn btn-outline admin-danger-button acct-danger-outline" onClick={() => setDeleting(true)}
              disabled={superAdmin} title={superAdmin ? 'Transférez d’abord votre rôle de supra administrateur.' : undefined}>
              <Trash2 size={17} aria-hidden="true" /> Supprimer mon compte…
            </button>
          </div>
          {superAdmin && (
            <p className="muted">Le supra administrateur ne peut ni désactiver ni supprimer son compte : transférez d’abord ce rôle depuis la fiche d’un administrateur.</p>
          )}
        </Card>
      </div>
      <div className="pf-side lc-enter">
        <Card title="Bons réflexes" icon={<Lightbulb size={18} />}>
          <ul className="pf-advice">
            <li><span aria-hidden="true"><LockKeyhole size={16} /></span>LinguaKlar ne vous demandera jamais votre mot de passe, ni par e-mail ni par message.</li>
            <li><span aria-hidden="true"><Mail size={16} /></span>Gardez votre adresse à jour, car les liens de connexion et de confirmation y arrivent.</li>
            <li><span aria-hidden="true"><MonitorSmartphone size={16} /></span>Sur un ordinateur partagé, déconnectez-vous à la fin de chaque séance.</li>
            <li><span aria-hidden="true"><ShieldCheck size={16} /></span>Un mot de passe propre à LinguaKlar protège votre compte si un autre site est piraté.</li>
          </ul>
        </Card>
      </div>
      {editing === 'email' && (
        <EmailDrawer current={email} onClose={() => setEditing(null)} onSent={(updated) => {
          if (updated) setUser(updated);
          setNotice(null);
          setEditing(null);
          toast('Deux liens de confirmation vous ont été envoyés.');
        }} />
      )}
      {editing === 'password' && (
        <PasswordDrawer email={email} onClose={() => setEditing(null)} onChanged={() => {
          setEditing(null);
          setPasswordChanged(true);
          toast('Votre mot de passe est changé.');
        }} />
      )}
      {deleting && (
        <DeletionDrawer email={email} teacher={me.role === 'teacher'} exporting={exporting} onExport={() => void exportData()}
          onClose={() => setDeleting(false)} onScheduled={async () => {
            setDeleting(false);
            toast('Suppression programmée. Vous pouvez encore l’annuler.');
            // Le profil relu porte l'état `deletion_scheduled` : la garde de l'espace affiche la page de suppression.
            await onRefresh();
          }} />
      )}
      {deactivating && (
        <Dialog title="Désactiver votre compte ?" onClose={() => setDeactivating(false)}>
          <div className="pf-confirm">
            <ul className="pf-advice">
              <li>Personne ne voit plus votre compte : ni l’annuaire, ni {me.role === 'learner' ? 'votre professeur' : 'les élèves'}, ni la messagerie.</li>
              <li>Vos données sont gardées : parcours, cartes, messages et réglages.</li>
              <li>Les demandes de suivi en attente sont retirées et vous ne recevez plus de rappels.</li>
              <li>Pour le réactiver, reconnectez-vous : LinguaKlar vous demandera de confirmer.</li>
            </ul>
            {deactivationError && <div role="alert"><Callout tone="warning">{deactivationError}</Callout></div>}
            <div className="pf-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setDeactivating(false)}>Garder mon compte actif</button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void deactivate()}>
                <MoonStar size={17} aria-hidden="true" /> {busy ? 'Désactivation…' : 'Désactiver mon compte'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {confirmSignOut && (
        <Dialog title="Se déconnecter des autres appareils ?" onClose={() => setConfirmSignOut(false)}>
          <div className="pf-confirm">
            <p>Les sessions ouvertes ailleurs seront fermées : il faudra s’y reconnecter avec votre mot de passe. Celle-ci reste ouverte.</p>
            <div className="pf-confirm-actions">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmSignOut(false)}>Annuler</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void signOutOthers()}>
                <LogOut size={17} aria-hidden="true" /> Déconnecter les autres appareils
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Message affiché au retour d'un lien de confirmation d'adresse (première ou seconde confirmation, lien expiré). */
function returnNotice(user: User | null): Notice {
  const code = authLinkParams.get('error_code') ?? authLinkParams.get('error');
  if (code) {
    return { tone: 'warning', title: 'Lien de confirmation invalide',
      text: code === 'otp_expired' ? 'Ce lien a expiré ou a déjà été utilisé : relancez le changement d’adresse.' : 'Ce lien n’est pas valide : relancez le changement d’adresse.' };
  }
  if (user?.new_email) {
    return { tone: 'info', title: 'Première confirmation enregistrée',
      text: `Ouvrez maintenant le lien envoyé à l’autre adresse : ${user.new_email} deviendra votre adresse après cette seconde confirmation.` };
  }
  return { tone: 'success', title: 'Adresse confirmée', text: `Vous vous connectez désormais avec ${user?.email ?? 'votre nouvelle adresse'}.` };
}

/** Champ de mot de passe avec bouton d'affichage, hors du libellé pour garder un nom accessible exact. */
function PasswordField({ label, value, onChange, autoComplete, describedBy }: {
  label: string; value: string; onChange: (value: string) => void; autoComplete: string; describedBy?: string;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="pf-field">
      <label htmlFor={id}>{label}</label>
      <div className="pf-password">
        <input id={id} type={visible ? 'text' : 'password'} autoComplete={autoComplete} value={value} required aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)} />
        <button type="button" className="pf-reveal" onClick={() => setVisible(!visible)} aria-pressed={visible}
          aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}>
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

function EmailDrawer({ current, onClose, onSent }: { current: string; onClose: () => void; onSent: (user: User | null) => void }) {
  const [address, setAddress] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    const next = normalizeEmail(address);
    if (!emailPattern.test(next)) return setError('Cette adresse n’est pas valide : vérifiez-la.');
    if (next === normalizeEmail(current)) return setError('C’est déjà votre adresse actuelle.');
    if (next !== normalizeEmail(again)) return setError('Les deux saisies de la nouvelle adresse ne correspondent pas.');
    setBusy(true);
    setError('');
    try {
      const { data, error: authError } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: confirmationUrl() });
      if (authError) setError(authErrorText(authError, 'email'));
      else onSent(data.user);
    } catch {
      setError('Le service de compte est momentanément inaccessible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title="Changer d’adresse e-mail" description={`Adresse actuelle : ${current}`} onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={busy}>{busy ? 'Envoi…' : 'Envoyer les deux liens'}</button>
      </>}>
      <form id={formId} className="pf-form" onSubmit={submit} noValidate>
        <label className="field">Nouvelle adresse<input type="email" autoComplete="email" required value={address} placeholder="prenom.nom@exemple.fr"
          onChange={(event) => setAddress(event.target.value)} /></label>
        <label className="field">Confirmer la nouvelle adresse<input type="email" autoComplete="off" required value={again}
          onChange={(event) => setAgain(event.target.value)} onPaste={(event) => event.preventDefault()} /></label>
        {error && <p className="inline-message warning" role="alert">{error}</p>}
      </form>
      <ol className="pf-steps" aria-label="Étapes du changement d’adresse">
        <li><span aria-hidden="true">1</span><div><strong>Deux liens partent</strong><small>L’un vers votre adresse actuelle, l’autre vers la nouvelle.</small></div></li>
        <li><span aria-hidden="true">2</span><div><strong>Vous ouvrez les deux</strong><small>Chaque lien confirme que vous êtes bien à l’origine du changement.</small></div></li>
        <li><span aria-hidden="true">3</span><div><strong>L’adresse change</strong><small>Rien ne change avant la seconde confirmation : vous vous connectez d’ici là avec l’adresse actuelle.</small></div></li>
      </ol>
    </Drawer>
  );
}

/**
 * Changement du mot de passe : le mot de passe actuel est vérifié par un client Auth sans session persistante (la session
 * de l'espace n'est pas touchée), puis le nouveau est enregistré sur la session de l'espace, qui reste ouverte. Si Supabase
 * exige une connexion récente (`secure_password_change`), un code envoyé par e-mail confirme l'opération.
 */
function PasswordDrawer({ email, onClose, onChanged }: { email: string; onClose: () => void; onChanged: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formId = useId();
  const rulesId = useId();
  const rules = passwordRules(next, confirmation, current);
  const ready = current.length > 0 && rules.every((rule) => rule.ok);

  async function verifyCurrent(): Promise<boolean> {
    const checker = createReauthClient();
    if (!checker) {
      setError('Le service de compte est momentanément inaccessible.');
      return false;
    }
    const { error: signInError } = await checker.auth.signInWithPassword({ email, password: current });
    // La session de vérification est aussitôt fermée (révoquée chez Supabase).
    await checker.auth.signOut({ scope: 'local' }).catch(() => undefined);
    if (signInError) setError(authErrorText(signInError, 'verify'));
    return !signInError;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    if (!ready) return setError('Vérifiez les règles du nouveau mot de passe.');
    setBusy(true);
    setError('');
    try {
      if (code === null && !(await verifyCurrent())) return;
      const { error: updateError } = await supabase.auth.updateUser(code ? { password: next, nonce: code.trim() } : { password: next });
      if (updateError?.code === 'reauthentication_needed' && code === null) {
        const { error: sendError } = await supabase.auth.reauthenticate();
        if (sendError) setError(authErrorText(sendError, 'password'));
        else setCode('');
        return;
      }
      if (updateError) setError(code !== null && /nonce|otp|token/i.test(updateError.message) ? 'Ce code n’est pas valide ou a expiré.' : authErrorText(updateError, 'password'));
      else onChanged();
    } catch {
      setError('Le service de compte est momentanément inaccessible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title="Changer de mot de passe" description="Votre mot de passe actuel confirme que c’est bien vous." onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-primary" disabled={busy || !ready || code === ''}>
          {busy ? 'Vérification…' : code !== null ? 'Confirmer avec le code' : 'Changer le mot de passe'}
        </button>
      </>}>
      <form id={formId} className="pf-form" onSubmit={submit} noValidate>
        {/* Nom d'utilisateur caché : les gestionnaires de mots de passe rattachent ainsi le nouveau mot de passe au bon compte. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <PasswordField label="Mot de passe actuel" autoComplete="current-password" value={current} onChange={setCurrent} />
        <PasswordField label="Nouveau mot de passe" autoComplete="new-password" value={next} onChange={setNext} describedBy={rulesId} />
        <PasswordField label="Confirmer le nouveau mot de passe" autoComplete="new-password" value={confirmation} onChange={setConfirmation} describedBy={rulesId} />
        <ul className="pf-rules" id={rulesId} aria-label="Règles du mot de passe">
          {rules.map(({ ok, text }) => (
            <li key={text} className={ok ? 'is-ok' : undefined}><span aria-hidden="true" />{text}<span className="sr-only">{ok ? ' : respecté' : ' : à compléter'}</span></li>
          ))}
        </ul>
        {code !== null && (
          <div className="pf-code">
            <Callout tone="info" title="Confirmez avec le code reçu">Pour votre sécurité, un code vient d’être envoyé à {email}.</Callout>
            <label className="field">Code reçu par e-mail<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} /></label>
          </div>
        )}
        {error && <p className="inline-message warning" role="alert">{error}</p>}
      </form>
    </Drawer>
  );
}

const erasedItems = ['Votre compte, votre adresse et votre mot de passe', 'Vos réponses, productions écrites et enregistrements', 'Vos messages, questions et notifications', 'Votre photo et votre présentation'];
const keptItems = ['Des chiffres d’usage, sans nom ni adresse', 'Les signalements envoyés, détachés de votre compte'];

/**
 * Demande de suppression du compte (EVO-049, §5.3) : ce qui est effacé et gardé, export proposé, adresse saisie et mot de
 * passe vérifié par Supabase dans le navigateur (client sans session persistante, comme le changement de mot de passe),
 * puis `POST /me/deletion` : suppression programmée à J+14, annulable jusque-là.
 */
function DeletionDrawer({ email, teacher, exporting, onExport, onClose, onScheduled }: {
  email: string; teacher: boolean; exporting: boolean; onExport: () => void; onClose: () => void; onScheduled: () => Promise<void>;
}) {
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formId = useId();
  const matches = normalizeEmail(typed) === normalizeEmail(email) && email !== '';
  const ready = matches && password.length > 0;
  const date = formatLongDate(new Date(Date.now() + DELETION_GRACE_DAYS * 86_400_000).toISOString());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!matches) return setError('L’adresse saisie ne correspond pas à celle de votre compte.');
    if (!password) return setError('Saisissez votre mot de passe.');
    setBusy(true);
    setError('');
    try {
      const checker = createReauthClient();
      if (!checker) return setError('Le service de compte est momentanément inaccessible.');
      const { error: signInError } = await checker.auth.signInWithPassword({ email, password });
      await checker.auth.signOut({ scope: 'local' }).catch(() => undefined);
      if (signInError) return setError(authErrorText(signInError, 'verify'));
      const token = await sessionToken();
      if (!token) return setError('Votre session a expiré : reconnectez-vous.');
      await requestMyDeletion(token, normalizeEmail(typed));
      await onScheduled();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'La demande a échoué. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title="Supprimer mon compte" description={`Suppression le ${date}, annulable jusque‑là.`} onClose={onClose}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button type="submit" form={formId} className="btn btn-danger" disabled={busy || !ready}>
          <Trash2 size={17} aria-hidden="true" /> {busy ? 'Vérification…' : 'Supprimer mon compte'}
        </button>
      </>}>
      <div className="acct-drawer">
        <div className="acct-erase">
          <section>
            <h3><Trash2 size={16} aria-hidden="true" />Ce qui sera effacé</h3>
            <ul>{erasedItems.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
          <section>
            <h3><ShieldCheck size={16} aria-hidden="true" />Ce qui est gardé</h3>
            <ul>{keptItems.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
        </div>
        <Callout tone="info" title="Gardez une copie">
          <span className="acct-callout-row">Téléchargez vos données avant la suppression : après, plus rien ne pourra être récupéré.
            <button type="button" className="btn btn-outline btn-sm" onClick={onExport} disabled={exporting}>
              <Download size={15} aria-hidden="true" /> {exporting ? 'Préparation…' : 'Télécharger mes données'}
            </button>
          </span>
        </Callout>
        {teacher && (
          <Callout tone="warning" title="Vous suivez des élèves ?">
            La suppression attendra qu’ils soient confiés à un autre professeur par l’administration.
          </Callout>
        )}
        <p className="acct-when"><CalendarX2 size={16} aria-hidden="true" />Votre espace se ferme dès la demande ; tout est effacé le {date}.</p>
        <form id={formId} className="pf-form" onSubmit={submit} noValidate>
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <label className="field">Tapez votre adresse e-mail pour confirmer
            <input type="email" autoComplete="off" value={typed} placeholder={email} onChange={(event) => setTyped(event.target.value)}
              onPaste={(event) => event.preventDefault()} aria-invalid={typed !== '' && !matches} />
          </label>
          <PasswordField label="Mot de passe" autoComplete="current-password" value={password} onChange={setPassword} />
          {error && <p className="inline-message warning" role="alert">{error}</p>}
        </form>
      </div>
    </Drawer>
  );
}
