/**
 * Mention « En ligne » (EVO-081) : point vert à côté d'une personne qui a LinguaKlar ouvert (contacts seulement : voir
 * integration/presence.ts). Rien n'est affiché sinon ; la mention apparaît et disparaît en direct.
 */
import { useOnline } from '../../integration/presence';

export function OnlineBadge({ id, className }: { id: string | null | undefined; className?: string }) {
  const online = useOnline(id);
  if (!online) return null;
  return (
    <span className={`online-badge${className ? ` ${className}` : ''}`} data-online-badge="">
      <span className="online-dot" aria-hidden="true" />En ligne
    </span>
  );
}
