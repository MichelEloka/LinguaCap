import { useEffect, useState } from 'react';
import { AlarmClock, Bell, BellOff, BellRing, CalendarClock, ClipboardCheck, Flag, Gamepad2, GraduationCap, Handshake, Inbox, Route, School, Smartphone, UserRoundCheck, UsersRound, type LucideIcon } from 'lucide-react';
import { Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { requestApi, type AccountRole } from '../../integration/api';
import { notificationCategories, type NotificationSettings } from '../../integration/exchanges';
import { disableDevicePush, enableDevicePush, readDevicePush, type DevicePushState } from '../../integration/push';
import { profileErrorText } from './profile-model';
import { useLiveTick } from '../../integration/live';

const icons: Record<string, LucideIcon> = {
  planning: CalendarClock, path: Route, contract: Handshake, grading: ClipboardCheck, assignment: UserRoundCheck,
  report: Flag, follow: UsersRound, directory: GraduationCap, reminder: AlarmClock, school: School, game: Gamepad2,
};

/** Catégories d'avis utiles à chaque rôle, avec une explication à la place du lecteur (le reste vient des échanges). */
const categoriesByRole: Record<AccountRole, Record<string, string>> = {
  learner: {
    planning: 'Votre professeur met à jour votre planning, une pause ou une reprise.',
    path: 'Votre professeur ajoute un cours ou une ressource à votre parcours, ou vous propose un cours, une série d’exercices ou une séquence du Ciné-club.',
    contract: 'Votre professeur accepte, refuse ou retire une proposition de contrat.',
    grading: 'Une mission ou une copie vient d’être corrigée.',
    assignment: 'Un nouveau professeur ou correcteur vous accompagne.',
    report: 'L’équipe LinguaKlar répond à l’un de vos signalements ou le clôt.',
    follow: 'Un proche commence ou arrête de suivre vos progrès, ou votre professeur vous propose un suiveur.',
    directory: 'Un professeur de l’annuaire accepte ou refuse votre demande de suivi, ou elle expire.',
    reminder: 'Votre séance du jour, vos bilans à venir, une relance si vous décrochez, les messages non lus et le bilan du lundi ; le soir, vos cartes et votre contrat.',
    feedback: 'L’équipe LinguaKlar répond à l’un de vos avis ou vous dit ce qu’elle en a fait.',
    school: 'Vous rejoignez l’école de votre professeur, ou un autre professeur de l’école vous accompagne désormais.',
    class: 'Un professeur vous ajoute à une classe, le niveau d’une de vos classes change ou une classe est archivée.',
    // EVO-138 : défis (EVO-121) et début d'un quiz en direct dans une classe ou l'école (EVO-122).
    game: 'Un défi vous est lancé, battu ou bientôt terminé ; un quiz en direct commence dans votre classe ou votre école.',
  },
  teacher: {
    planning: 'Un élève modifie son planning, se met en pause ou reprend.',
    contract: 'Un élève accepte, refuse ou retire une proposition de contrat.',
    assignment: 'Un élève vous est confié.',
    report: 'L’équipe LinguaKlar répond à l’un de vos signalements ou le clôt.',
    reminder: 'Un élève qui passe en alerte ; en semaine, votre point du jour (corrections, contrats, demandes, élèves à relancer, questions, messages) ; le lundi, votre fiche d’annuaire.',
    feedback: 'L’équipe LinguaKlar répond à l’un de vos avis ou vous dit ce qu’elle en a fait.',
    school: 'Une école vous invite ; des élèves rejoignent ou quittent l’école ; un professeur répond à votre invitation.',
    class: 'Un collègue vous ajoute à une classe, ou le niveau d’une de vos classes change.',
    game: 'Un élève bat un défi que vous avez lancé, ou ce défi se termine.',
  },
  staff: {
    assignment: 'Un élève autonome vous est confié pour la correction.',
    report: 'L’équipe LinguaKlar répond à l’un de vos signalements ou le clôt.',
    reminder: 'En semaine, votre point du jour : corrections, questions et messages des élèves que vous corrigez.',
    feedback: 'L’équipe LinguaKlar répond à l’un de vos avis ou vous dit ce qu’elle en a fait.',
  },
  admin: {
    assignment: 'Un élève change de professeur ou de correcteur.',
    report: 'L’équipe LinguaKlar répond à l’un de vos signalements ou le clôt.',
    reminder: 'En semaine, votre point du jour : inscriptions, suppressions, signalements, retours des testeurs, élèves sans professeur à relancer, contrats, corrections et messages de l’équipe.',
    feedback: 'L’équipe LinguaKlar répond à l’un de vos avis ou vous dit ce qu’elle en a fait.',
    school: 'Un principal ouvre le compte d’un nouveau professeur dans son école (droit « Gérer les écoles »).',
  },
  follower: {
    follow: 'Un élève vous invite ou arrête son suivi, franchit une étape, et la synthèse de la semaine chaque lundi.',
    report: 'L’équipe LinguaKlar répond à l’un de vos signalements ou le clôt.',
    feedback: 'L’équipe LinguaKlar répond à l’un de vos avis ou vous dit ce qu’elle en a fait.',
  },
};

/** Texte de l'encart « Sur cet appareil » quand l'interrupteur n'est pas proposé. */
const deviceNotes: Partial<Record<DevicePushState, { tone: 'info' | 'warning'; title: string; text: string }>> = {
  unsupported: {
    tone: 'info', title: 'Pas de notifications sur ce navigateur',
    text: 'Sur ordinateur, ouvrez LinguaKlar dans Chrome, Edge, Firefox ou Safari ; sur Android, dans l’application LinguaKlar ou Chrome.',
  },
  install: {
    tone: 'info', title: 'D’abord sur l’écran d’accueil',
    text: 'Sur iPhone ou iPad, touchez « Partager » puis « Sur l’écran d’accueil », ouvrez LinguaKlar depuis son icône et revenez ici.',
  },
  unavailable: {
    tone: 'info', title: 'Bientôt disponibles',
    text: 'Les notifications sur l’appareil ne sont pas encore ouvertes : vos avis restent dans la cloche.',
  },
  denied: {
    tone: 'warning', title: 'Notifications bloquées dans ce navigateur',
    text: 'Autorisez les notifications pour LinguaKlar dans les réglages du site (icône à gauche de l’adresse) ou de l’application, puis rechargez la page.',
  },
};

/**
 * Notifications push de cet appareil (EVO-063) : un interrupteur demande l'autorisation du navigateur et enregistre
 * l'appareil ; sinon une explication (navigateur, iPhone à installer, envoi pas encore ouvert, blocage).
 */
function DevicePushCard({ token, userId }: { token: string; userId: string }) {
  const toast = useToast();
  const [state, setState] = useState<DevicePushState | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    readDevicePush(token, userId).then(
      (read) => { if (active) { setState(read.state); setKey(read.publicKey); } },
      () => { if (active) setState('unavailable'); },
    );
    return () => { active = false; };
  }, [token, userId]);

  async function toggle(on: boolean) {
    if (busy || !key) return;
    setBusy(true);
    try {
      const next = on ? await enableDevicePush(token, userId, key) : await disableDevicePush(token, userId);
      setState(next);
      if (next === 'on') toast('Notifications activées sur cet appareil.');
      else if (next === 'off' && !on) toast('Notifications désactivées sur cet appareil.');
      else if (next === 'off') toast('Autorisation non accordée : rien n’a changé.', 'warning');
    } catch (failure) {
      toast(profileErrorText(failure), 'warning');
    } finally {
      setBusy(false);
    }
  }

  const note = state ? deviceNotes[state] : undefined;
  return (
    <Card title="Sur cet appareil" icon={<Smartphone size={18} />}
      description="Recevez vos rappels, vos avis, vos messages (groupes compris), tout ce qui vous attend et les quiz en direct qui commencent, dès que vous n’utilisez plus LinguaKlar (appli fermée ou 2 minutes sans activité).">
      {!state ? <SkeletonCard lines={2} label="Lecture de cet appareil…" /> : note ? (
        <Callout tone={note.tone} title={note.title}>{note.text}</Callout>
      ) : (
        <label className={`pf-toggle${state === 'on' ? ' is-on' : ''}`}>
          <span className="pf-toggle-icon" aria-hidden="true">{state === 'on' ? <BellRing size={18} /> : <BellOff size={18} />}</span>
          <span className="pf-toggle-text">
            <strong>Notifications sur cet appareil</strong>
            <small>{state === 'on'
              ? 'Activées : quand vous n’utilisez pas LinguaKlar, les catégories affichées dans « Avis de la cloche », vos messages et ce qui vous attend arrivent ici ; des notifications rapprochées sont regroupées.'
              : 'Désactivées : vos avis restent dans la cloche de LinguaKlar.'}</small>
          </span>
          <input type="checkbox" role="switch" className="pf-switch" checked={state === 'on'} disabled={busy}
            onChange={(event) => void toggle(event.target.checked)} />
        </label>
      )}
    </Card>
  );
}

/**
 * Onglet « Notifications » : chaque catégorie d'avis de la cloche peut être masquée (GET|PUT /notifications/settings).
 * Les « À traiter » (contrats, copies, questions, messages) restent toujours affichés. Chaque interrupteur s'enregistre
 * aussitôt ; en cas d'échec, il revient à sa position. Les notifications push de l'appareil suivent les mêmes catégories.
 */
export function NotificationsPanel({ role, token, userId }: { role: AccountRole; token: string; userId: string }) {
  const toast = useToast();
  const [muted, setMuted] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const hints = categoriesByRole[role];
  const categories = notificationCategories.filter((category) => category.kind in hints);
  // EVO-080 : réglage changé sur un autre appareil : relu en direct (jamais pendant un enregistrement).
  const live = useLiveTick(['notifications'], { enabled: !saving, minGapMs: 3000 });

  useEffect(() => {
    let active = true;
    setFailed(false);
    requestApi<NotificationSettings>('/notifications/settings', token).then(
      (settings) => { if (active) setMuted(Array.isArray(settings?.muted) ? settings.muted.filter((kind) => typeof kind === 'string') : []); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [token, attempt, live]);

  async function toggle(kind: string, shown: boolean) {
    if (!muted || saving) return;
    const previous = muted;
    const next = shown ? muted.filter((item) => item !== kind) : [...new Set([...muted, kind])];
    setMuted(next);
    setSaving(kind);
    try {
      const saved = await requestApi<NotificationSettings>('/notifications/settings', token, { method: 'PUT', body: { muted: next } });
      if (Array.isArray(saved?.muted)) setMuted(saved.muted);
      const label = notificationCategories.find((category) => category.kind === kind)?.label ?? 'Catégorie';
      toast(shown ? `« ${label} » s’affichera dans vos notifications.` : `« ${label} » est masquée.`);
    } catch (failure) {
      setMuted(previous);
      toast(profileErrorText(failure), 'warning');
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="pf-grid">
      <div className="pf-notifications lc-stagger">
        <Card title="Avis de la cloche" icon={<Bell size={18} />}
          description="Choisissez les nouvelles qui s’affichent dans vos notifications. Les éléments à traiter restent toujours visibles.">
          {failed ? (
            <div role="alert">
              <Callout tone="warning" title="Réglages indisponibles pour le moment">
                Vos notifications continuent de s’afficher normalement.{' '}
                <button type="button" className="text-link" onClick={() => setAttempt((value) => value + 1)}>Réessayer</button>
              </Callout>
            </div>
          ) : !muted ? <SkeletonCard lines={3} label="Lecture de vos réglages…" /> : (
            <ul className="pf-toggles" aria-label="Catégories d’avis">
              {categories.map(({ kind, label }) => {
                const Icon = icons[kind] ?? Bell;
                const shown = !muted.includes(kind);
                return (
                  <li key={kind}>
                    <label className={`pf-toggle${shown ? ' is-on' : ''}`}>
                      <span className="pf-toggle-icon" aria-hidden="true">{shown ? <Icon size={18} /> : <BellOff size={18} />}</span>
                      <span className="pf-toggle-text"><strong>{label}</strong><small>{hints[kind]}</small></span>
                      <input type="checkbox" role="switch" className="pf-switch" checked={shown} disabled={saving !== null}
                        onChange={(event) => void toggle(kind, event.target.checked)} />
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
      <div className="pf-side lc-enter">
        <DevicePushCard token={token} userId={userId} />
        <Card title="Toujours affichés" icon={<Inbox size={18} />}
          description={role === 'learner' ? 'Contrat à accepter, messages non lus et réponses à vos questions.'
            : 'Contrats à décider, remises à corriger, questions d’élèves et messages non lus.'}>
          <p className="pf-muted-note">Ces éléments demandent une action de votre part : ils s’affichent tant qu’ils ne sont pas traités. Aucune notification n’est envoyée par e-mail pour le moment.</p>
        </Card>
      </div>
    </div>
  );
}
