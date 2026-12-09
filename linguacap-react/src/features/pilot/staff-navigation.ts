import {
  Bell, BookOpen, ClipboardCheck, FileSignature, FolderOpen, HelpCircle, LayoutGrid, Mail, MessagesSquare, TrendingUp, UserRoundCog, Users, type LucideIcon,
} from 'lucide-react';
import { canEditCatalogue, type Profile } from '../../integration/api';

interface StaffWorkspaceLink {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Libellé court de la barre de navigation mobile. */
  short?: string;
}

export function staffWorkspaceLinks(profile: Profile): StaffWorkspaceLink[] {
  const admin = profile.role === 'admin';
  const educator = admin || profile.role === 'teacher';
  const corrector = educator || profile.permissions.includes('correction');
  const items: StaffWorkspaceLink[] = [{ path: '/espace', label: 'Vue d’ensemble', short: 'Accueil', icon: LayoutGrid }];

  if (educator) items.push({ path: '/espace/eleves', label: admin ? 'Élèves' : 'Mes élèves', icon: Users });
  // Messagerie et questions sur le cours (EVO-012, EVO-013) : professeur référent, correcteur désigné, administration.
  if (corrector) {
    items.push(
      { path: '/espace/messages', label: 'Messages', icon: MessagesSquare },
      { path: '/espace/questions', label: 'Questions', icon: HelpCircle },
    );
  }
  if (educator) {
    items.push(
      // Pastilles (contrats, corrections, messages, questions) alimentées par le résumé des notifications.
      { path: '/espace/contrats', label: 'Contrats', icon: FileSignature },
      { path: '/espace/alertes', label: 'Alertes', icon: Bell },
      { path: '/espace/invitations', label: 'Invitations', icon: Mail },
    );
  }
  if (corrector) {
    items.push({ path: '/espace/corrections', label: 'Corrections', icon: ClipboardCheck });
  }
  if (canEditCatalogue(profile)) {
    items.push(
      { path: '/espace/catalogue', label: 'Catalogue', icon: BookOpen },
      { path: '/espace/mediatheque', label: 'Médiathèque', icon: FolderOpen },
    );
  }
  if (admin) {
    items.push(
      { path: '/espace/utilisateurs', label: 'Utilisateurs', icon: UserRoundCog },
      { path: '/espace/indicateurs', label: 'Indicateurs', icon: TrendingUp },
    );
  }
  return items;
}
