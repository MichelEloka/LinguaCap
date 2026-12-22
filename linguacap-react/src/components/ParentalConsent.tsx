/**
 * Accord d'un parent pour un élève de moins de 15 ans (EVO-089) : case à cocher obligatoire de l'invitation d'un élève
 * et du passage d'un élève à « moins de 15 ans » dans sa fiche. Le serveur refuse sans elle (`parentalConsent`) et garde
 * l'auteur et la date de la confirmation dans l'historique.
 */
export function ParentalConsentCheck({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="parental-consent">
      <input type="checkbox" name="parentalConsent" required checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>J’ai l’accord écrit d’un parent ou du représentant légal de cet élève pour son inscription à LinguaKlar.</span>
    </label>
  );
}
