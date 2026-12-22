/**
 * Nom d'un élève dans une liste ou un classement vu par un élève (EVO-151) : lien vers le profil du camarade, sauf pour
 * soi ou quand `enabled` est faux (le professeur garde sa fiche de l'élève, rien ne change pour lui).
 */
import { Link } from 'react-router-dom';
import { classmateHref } from '../../integration/classmates';
import './classmate-link.css';

export function ClassmateName({ id, name, me = false, enabled = true }: { id: string; name: string; me?: boolean; enabled?: boolean }) {
  if (me || !enabled) return <span translate="no">{name}</span>;
  return (
    <Link className="cm-name-link" to={classmateHref(id)} translate="no" title={`Voir le profil de ${name}`}>{name}</Link>
  );
}
