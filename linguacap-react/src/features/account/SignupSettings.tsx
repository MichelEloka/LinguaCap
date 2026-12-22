/*
 * Réglages des inscriptions, en tête de l'onglet « Demandes d'inscription » de la page Utilisateurs. Toute
 * l'administration voit l'état ; chaque réglage se change avec son droit, que le supra ou le chef administrateur a
 * d'office et peut donner (comme « Régler les publicités ») :
 * - ouverture par profil (EVO-092, « Ouvrir ou fermer les inscriptions ») : fermer un profil refuse ses nouvelles
 *   demandes ; celles déjà reçues restent à valider ou refuser ;
 * - accès immédiat (EVO-095, « Régler l'accès immédiat ») : le compte s'ouvre dès l'adresse vérifiée, la demande
 *   restant à examiner ; coupé, l'administration valide d'abord ;
 * - téléphone exigé (EVO-096, supra ou chef administrateur seulement) : chaque compte vérifie son numéro par SMS.
 */
import { useEffect, useState } from 'react';
import { DoorOpen, GraduationCap, Presentation, Smartphone, Zap } from 'lucide-react';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import {
  fetchSignupSettings, readPublicSignupSettings, updateSignupSettings, type SignupSettings, type SignupSettingsChange,
} from '../../integration/account';
import { hasRight, isChiefAdmin, isSuperAdmin, type RightsHolder } from '../../integration/admin-rights';
import { formatDate, getError, SwitchRow } from '../pilot/admin-common';
import './account.css';

const roleTexts = {
  learner: {
    title: 'Élèves', open: 'Ouvertes : un élève peut demander à s’inscrire', closed: 'Fermées : aucune nouvelle demande d’élève',
    opened: 'Inscriptions des élèves ouvertes.', shut: 'Inscriptions des élèves fermées.',
  },
  teacher: {
    title: 'Professeurs', open: 'Ouvertes : un professeur peut demander à s’inscrire', closed: 'Fermées : aucune nouvelle demande de professeur',
    opened: 'Inscriptions des professeurs ouvertes.', shut: 'Inscriptions des professeurs fermées.',
  },
} as const;

export function SignupSettingsCard({ token, caller }: { token: string; caller: Pick<RightsHolder, 'role' | 'adminRank' | 'rights'> }) {
  const toast = useToast();
  const canChange = hasRight(caller, 'signups.open');
  const canImmediate = hasRight(caller, 'signups.immediate');
  const canPhone = isSuperAdmin(caller) || isChiefAdmin(caller);
  const [settings, setSettings] = useState<SignupSettings | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetchSignupSettings(token).then(
      (result) => { if (active) setSettings(result); },
      (failure: unknown) => { if (active) setError(getError(failure, 'L’ouverture des inscriptions est temporairement indisponible.')); },
    );
    return () => { active = false; };
  }, [token]);

  async function save(change: SignupSettingsChange, message: string) {
    setBusy(true);
    setError('');
    try {
      setSettings(await updateSignupSettings(token, change));
      void readPublicSignupSettings(true);
      toast(message);
    } catch (failure) {
      setError(getError(failure, 'Le changement n’a pas été enregistré. Réessayez.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="kit-card acct-opening lc-enter" aria-labelledby="acct-opening-title">
      <header className="acct-opening-head">
        <span className="admin-sheet-icon" aria-hidden="true"><DoorOpen size={18} /></span>
        <div>
          <h2 id="acct-opening-title">Ouverture des inscriptions</h2>
          <p>Fermer un profil refuse ses nouvelles demandes ; les demandes déjà reçues restent à valider ou refuser. Les comptes
            s’ouvrent aussitôt ou après votre validation, selon l’accès immédiat.{' '}
            <span>Les comptes invités par un professeur, une école, un élève ou un testeur attendent toujours votre validation.</span></p>
        </div>
      </header>
      {error && <div role="alert"><Callout tone="warning">{error}</Callout></div>}
      {!settings && !error && <SkeletonCard lines={2} label="Chargement de l’ouverture des inscriptions…" />}
      {settings && (
        <>
          {!settings.available && (
            <Callout tone="info" title="Inscription publique pas encore en service">
              Personne ne peut encore demander à s’inscrire : ces réglages s’appliqueront dès son ouverture.
            </Callout>
          )}
          <div className="admin-switches" role="group" aria-label="Ouverture des inscriptions">
            {(['learner', 'teacher'] as const).map((role) => {
              const texts = roleTexts[role];
              const on = settings[role];
              return (
                <SwitchRow key={role} icon={role === 'learner' ? <GraduationCap size={18} /> : <Presentation size={18} />}
                  title={texts.title} description={on ? texts.open : texts.closed} checked={on} disabled={busy || !canChange}
                  onChange={(open) => save({ [role]: open }, open ? texts.opened : texts.shut)} />
              );
            })}
          </div>
          {!canChange && (
            <p className="admin-hint">Il vous faut le droit « Ouvrir ou fermer les inscriptions », que le supra ou le chef administrateur peut vous donner.</p>
          )}
          <div className="admin-switches" role="group" aria-label="Ouverture des comptes">
            <SwitchRow icon={<Zap size={18} />} title="Accès immédiat"
              description={settings.immediateAccess
                ? 'Activé : le compte s’ouvre dès l’adresse vérifiée ; vous gardez valider, refuser et supprimer'
                : 'Coupé : chaque compte attend votre validation avant de s’ouvrir'}
              checked={settings.immediateAccess} disabled={busy || !canImmediate}
              onChange={(on) => save({ immediateAccess: on }, on
                ? 'Accès immédiat activé : les nouveaux comptes s’ouvrent dès l’adresse vérifiée.'
                : 'Accès immédiat coupé : les nouveaux comptes attendent votre validation.')} />
            <SwitchRow icon={<Smartphone size={18} />} title="Téléphone vérifié obligatoire"
              description={!settings.phoneAvailable
                ? 'Pas encore en service : l’envoi des SMS reste à configurer'
                : settings.phoneRequired
                  ? 'Exigé : chaque compte vérifie son numéro par SMS avant d’ouvrir son espace'
                  : 'Facultatif : chacun peut ajouter et vérifier son numéro dans son profil'}
              checked={settings.phoneRequired} disabled={busy || !canPhone || (!settings.phoneAvailable && !settings.phoneRequired)}
              onChange={(on) => save({ phoneRequired: on }, on
                ? 'Téléphone vérifié désormais obligatoire.' : 'Téléphone vérifié désormais facultatif.')} />
          </div>
          {!canImmediate && (
            <p className="admin-hint">L’accès immédiat se règle avec le droit « Régler l’accès immédiat », que le supra ou le chef administrateur peut vous donner.</p>
          )}
          {!canPhone && <p className="admin-hint">Seul le supra ou le chef administrateur rend le téléphone obligatoire.</p>}
          {settings.updatedAt && <p className="admin-hint">Dernier changement : {formatDate(settings.updatedAt, true)}.</p>}
        </>
      )}
    </section>
  );
}
