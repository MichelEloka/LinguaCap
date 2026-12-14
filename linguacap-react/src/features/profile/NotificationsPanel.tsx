import { useEffect, useState } from 'react';
import { AlarmClock, Bell, BellOff, CalendarClock, ClipboardCheck, Flag, GraduationCap, Handshake, Inbox, Route, UserRoundCheck, UsersRound, type LucideIcon } from 'lucide-react';
import { Callout, Card, SkeletonCard, useToast } from '../../design/kit';
import { requestApi, type AccountRole } from '../../integration/api';
import { notificationCategories, type NotificationSettings } from '../../integration/exchanges';
import { profileErrorText } from './profile-model';

const icons: Record<string, LucideIcon> = {
  planning: CalendarClock, path: Route, contract: Handshake, grading: ClipboardCheck, assignment: UserRoundCheck,
  report: Flag, follow: UsersRound, directory: GraduationCap, reminder: AlarmClock,
};

/** Catégories d'avis utiles à chaque rôle, avec une explication à la place du lecteur (le reste vient des échanges). */
const categoriesByRole: Record<AccountRole, Record<string, string>> = {
  learner: {
    planning: 'Votre professeur met à jour votre planning, une pause ou une reprise.',
    path: 'Votre professeur ajoute un cours ou une ressource à votre parcours, ou vous propose un cours.',
    contract: 'Votre professeur accepte, refuse ou retire une proposition de contrat.',
    grading: 'Une mission ou une copie vient d’être corrigée.',
    assignment: 'Un nouveau professeur ou correcteur vous accompagne.',
    report: 'L’équipe LinguaCap répond à l’un de vos signalements ou le clôt.',
    follow: 'Un proche commence ou arrête de suivre vos progrès, ou votre professeur vous propose un suiveur.',
    directory: 'Un professeur de l’annuaire accepte ou refuse votre demande de suivi, ou elle expire.',
    reminder: 'Votre séance du jour, vos bilans à venir, une relance si vous décrochez, les messages non lus et le bilan du lundi ; le soir, vos cartes et votre contrat.',
  },
  teacher: {
    planning: 'Un élève modifie son planning, se met en pause ou reprend.',
    contract: 'Un élève accepte, refuse ou retire une proposition de contrat.',
    assignment: 'Un élève vous est confié.',
    report: 'L’équipe LinguaCap répond à l’un de vos signalements ou le clôt.',
    reminder: 'Un élève qui passe en alerte ; en semaine, votre point du jour (corrections, contrats, demandes, élèves à relancer, questions, messages) ; le lundi, votre fiche d’annuaire.',
  },
  staff: {
    assignment: 'Un élève autonome vous est confié pour la correction.',
    report: 'L’équipe LinguaCap répond à l’un de vos signalements ou le clôt.',
    reminder: 'En semaine, votre point du jour : corrections, questions et messages des élèves que vous corrigez.',
  },
  admin: {
    assignment: 'Un élève change de professeur ou de correcteur.',
    report: 'L’équipe LinguaCap répond à l’un de vos signalements ou le clôt.',
    reminder: 'En semaine, votre point du jour : inscriptions, suppressions, signalements, retours des testeurs, élèves sans professeur à relancer, contrats, corrections et messages de l’équipe.',
  },
  follower: {
    follow: 'Un élève vous invite ou arrête son suivi, franchit une étape, et la synthèse de la semaine chaque lundi.',
    report: 'L’équipe LinguaCap répond à l’un de vos signalements ou le clôt.',
  },
};

/**
 * Onglet « Notifications » : chaque catégorie d'avis de la cloche peut être masquée (GET|PUT /notifications/settings).
 * Les « À traiter » (contrats, copies, questions, messages) restent toujours affichés. Chaque interrupteur s'enregistre
 * aussitôt ; en cas d'échec, il revient à sa position.
 */
export function NotificationsPanel({ role, token }: { role: AccountRole; token: string }) {
  const toast = useToast();
  const [muted, setMuted] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const hints = categoriesByRole[role];
  const categories = notificationCategories.filter((category) => category.kind in hints);

  useEffect(() => {
    let active = true;
    setFailed(false);
    requestApi<NotificationSettings>('/notifications/settings', token).then(
      (settings) => { if (active) setMuted(Array.isArray(settings?.muted) ? settings.muted.filter((kind) => typeof kind === 'string') : []); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [token, attempt]);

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
        <Card title="Toujours affichés" icon={<Inbox size={18} />}
          description={role === 'learner' ? 'Contrat à accepter, messages non lus et réponses à vos questions.'
            : 'Contrats à décider, remises à corriger, questions d’élèves et messages non lus.'}>
          <p className="pf-muted-note">Ces éléments demandent une action de votre part : ils s’affichent tant qu’ils ne sont pas traités. Aucune notification n’est envoyée par e-mail pour le moment.</p>
        </Card>
      </div>
    </div>
  );
}
