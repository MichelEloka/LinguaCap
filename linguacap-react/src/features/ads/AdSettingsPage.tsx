/**
 * Page « Publicités » de l'administration (EVO-085), pour qui a le droit « Régler les publicités » : le supra et le chef
 * administrateur d'office, ou un administrateur à qui l'un d'eux l'a donné (fiche du compte › Droits).
 * - « Toute la plateforme » : coupe ou rétablit toutes les annonces ; l'état des emplacements est gardé.
 * - « Emplacements » : chaque emplacement se coupe à part (accueil, bibliothèque, après une séance ou un module,
 *   résultats d'examens, fin des cartes, fiches gratuites ouvertes sans compte).
 * Le réglage d'un compte se fait depuis sa fiche (Utilisateurs). Chaque compte voit le changement à sa prochaine
 * ouverture de LinguaKarl.
 */
import { useEffect, useState } from 'react';
import { BookOpen, BookOpenText, GraduationCap, House, Layers, Megaphone, MonitorSmartphone, Trophy, type LucideIcon } from 'lucide-react';
import { Callout, SkeletonCard, useToast } from '../../design/kit';
import { requestApi } from '../../integration/api';
import { formatDate, getError, SheetSection, SwitchRow } from '../pilot/admin-common';
import { adPlacements, type AdPlacement } from './ads-config';
import '../pilot/admin.css';
import './ads.css';

export interface AdSettings { enabled: boolean; placements: Record<AdPlacement, boolean>; updatedAt: string | null }

export const placementDetails: Record<AdPlacement, { title: string; description: string; icon: LucideIcon }> = {
  accueil: { title: 'Accueil', description: 'Page d’accueil de chaque espace : élève, professeur, suiveur et administration', icon: House },
  bibliotheque: { title: 'Bibliothèque', description: 'Sous la liste des cours et du Ciné-club', icon: BookOpen },
  module: { title: 'Après une séance ou un module', description: 'Écran « Séance terminée », sous le bilan de l’élève', icon: GraduationCap },
  examens: { title: 'Résultats d’examens', description: 'Examen corrigé, examen blanc et épreuve d’entraînement', icon: Trophy },
  cartes: { title: 'Fin des cartes', description: 'Après une série de cartes de révision', icon: Layers },
  fiches: { title: 'Fiches gratuites', description: 'Pages « Apprendre l’allemand » ouvertes sans compte, pour les visiteurs seulement', icon: BookOpenText },
};

export function parseAdSettings(value: unknown): AdSettings {
  const data = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  const states = typeof data.placements === 'object' && data.placements !== null ? data.placements as Record<string, unknown> : {};
  const placements = Object.fromEntries(adPlacements.map((placement) => [placement, states[placement] !== false])) as Record<AdPlacement, boolean>;
  return { enabled: data.enabled !== false, placements, updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null };
}

export function AdSettingsPage({ token }: { token: string }) {
  const toast = useToast();
  const [settings, setSettings] = useState<AdSettings | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    requestApi<unknown>('/admin/ads', token).then(
      (result) => { if (active) setSettings(parseAdSettings(result)); },
      (failure: unknown) => { if (active) setError(getError(failure, 'Le réglage des publicités est temporairement indisponible.')); },
    );
    return () => { active = false; };
  }, [token]);

  async function save(body: { enabled?: boolean; placements?: Partial<Record<AdPlacement, boolean>> }, message: string) {
    setBusy(true);
    setError('');
    try {
      setSettings(parseAdSettings(await requestApi<unknown>('/admin/ads', token, { method: 'PUT', body })));
      toast(message);
    } catch (failure) {
      setError(getError(failure));
    } finally {
      setBusy(false);
    }
  }

  if (!settings) {
    return error ? <Callout tone="warning">{error}</Callout> : <SkeletonCard lines={4} label="Chargement du réglage des publicités…" />;
  }
  const activeCount = adPlacements.filter((placement) => settings.placements[placement]).length;
  return (
    <div className="ads-settings">
      {error && <Callout tone="warning">{error}</Callout>}
      <SheetSection icon={<Megaphone size={18} />} title="Toute la plateforme"
        description="Annonces Google AdSense, jamais montrées au supra ni au chef administrateur.">
        <div className="admin-switches">
          <SwitchRow icon={<MonitorSmartphone size={18} />} title="Publicités sur LinguaKarl"
            description={settings.enabled ? `Actives à ${activeCount} emplacement${activeCount > 1 ? 's' : ''} sur ${adPlacements.length}` : 'Coupées : personne ne voit d’annonce'}
            checked={settings.enabled} disabled={busy}
            onChange={(enabled) => save({ enabled }, enabled ? 'Publicités rétablies sur LinguaKarl.' : 'Publicités coupées sur toute la plateforme.')} />
        </div>
        {settings.updatedAt && <p className="admin-hint">Dernier changement : {formatDate(settings.updatedAt, true)}.</p>}
      </SheetSection>
      <SheetSection icon={<Layers size={18} />} title="Emplacements"
        description={settings.enabled ? 'Coupez un emplacement pour limiter les annonces ; les autres restent actifs.'
          : 'Les publicités sont coupées : ces réglages s’appliqueront dès leur remise en route.'}>
        <div className="admin-switches" role="group" aria-label="Emplacements des publicités">
          {adPlacements.map((placement) => {
            const { title, description, icon: Icon } = placementDetails[placement];
            const on = settings.placements[placement];
            return (
              <SwitchRow key={placement} icon={<Icon size={18} />} title={title} description={description} checked={on} disabled={busy}
                onChange={(enabled) => save({ placements: { [placement]: enabled } },
                  enabled ? `Emplacement « ${title} » rétabli.` : `Emplacement « ${title} » coupé.`)} />
            );
          })}
        </div>
      </SheetSection>
      <Callout tone="info" title="Compte par compte">
        Les publicités d’un compte se coupent depuis sa fiche, dans Utilisateurs. Chaque compte voit un changement à sa prochaine ouverture de LinguaKarl.
      </Callout>
    </div>
  );
}
