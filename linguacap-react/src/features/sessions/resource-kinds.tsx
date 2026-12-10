/** Icône et teinte d'un genre de ressource du professeur (liste, éditeur, séance, propositions). */
import { ClipboardList, FileText, Headphones, Image, Link2 } from 'lucide-react';
import type { ResourceKind } from '../../integration/sessions';

const icons: Record<ResourceKind, typeof FileText> = { document: FileText, image: Image, audio: Headphones, link: Link2, instruction: ClipboardList };

export function ResourceKindIcon({ kind, size = 16 }: { kind: ResourceKind; size?: number }) {
  const Icon = icons[kind] ?? FileText;
  return <span className={`res-kind is-${kind}`} aria-hidden="true"><Icon size={size} /></span>;
}
