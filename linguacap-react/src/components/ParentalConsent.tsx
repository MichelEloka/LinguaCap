/**
 * Accord d'un parent pour un élève de moins de 15 ans (EVO-089) : case à cocher obligatoire de l'invitation d'un élève
 * et du passage d'un élève à « moins de 15 ans » dans sa fiche. Le serveur refuse sans elle (`parentalConsent`) et garde
 * l'auteur et la date de la confirmation dans l'historique. Case en carte du kit des formulaires (EVO-148, EVO-150).
 */
import { Checkbox } from '../design/kit-form';

export function ParentalConsentCheck({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Checkbox card required name="parentalConsent" className="parental-consent" checked={checked} onChange={onChange}
      label="J’ai l’accord écrit d’un parent ou du représentant légal de cet élève pour son inscription à LinguaKlar."
      description="Obligatoire pour un élève de moins de 15 ans. Votre nom et la date de cette confirmation sont gardés." />
  );
}
