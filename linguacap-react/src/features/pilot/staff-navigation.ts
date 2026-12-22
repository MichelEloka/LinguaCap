import {
  Bell, BookOpen, CalendarClock, Video, ClipboardCheck, FileSignature, Flag, FolderOpen, HelpCircle, History, LayoutGrid, LibraryBig, Mail, Megaphone, MessageSquareHeart, MessagesSquare, School, TrendingUp, UserRoundCog, Users,
  type LucideIcon,
} from 'lucide-react';
import { canEditCatalogue, type Profile } from '../../integration/api';
import { hasRight } from '../../integration/admin-rights';

interface StaffWorkspaceLink {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Libellé court de la barre de navigation mobile. */
  short?: string;
}

/**
 * Navigation du personnel. Les quatre premiers liens forment la barre du bas sur mobile (les suivants passent sous
 * « Plus ») : ils ne changent pas avec la vague 3 (professeur et administration : Accueil, élèves, Messages, Questions ;
 * équipe : Accueil puis ses sections). Les entrées nouvelles se placent donc après eux :
 * - « Ressources » (EVO-014 ; « Mes ressources » avant EVO-126) après « Corrections », puis « Mes classes » (EVO-120) juste avant ;
 * - « Signalements » (EVO-048) pour qui traite la file : l'administration et les comptes avec la permission Catalogue
 *   (signalements de contenu, Q7), après la médiathèque. Les autres comptes retrouvent leurs signalements par le menu
 *   du compte (« Mes signalements ») ;
 * - les demandes d'inscription (EVO-016) et les suppressions (EVO-049) vivent dans « Utilisateurs » (onglets), dont la
 *   pastille additionne les comptes de la cloche (`signups`, `deletions`) ;
 * - « Publicités » (EVO-085) pour l'administrateur qui a le droit « Régler les publicités » (supra et chef d'office) ;
 * - « Avis » (EVO-091) pour l'administration, après « Indicateurs » : avis et notes des utilisateurs ;
 * - « Écoles » (EVO-098) pour l'administration, après « Utilisateurs » : toute l'administration consulte, le droit
 *   « Gérer les écoles » permet de modifier, suspendre, réactiver, supprimer une école ou d'en changer le principal ;
 * - « Journal » (EVO-099) pour l'administration, après « Écoles » : qui a fait quoi, filtres par auteur, élève, école,
 *   type et dates ;
 * - « Messages » (EVO-144) pour un compte « Équipe » sans la correction, après ses sections : sa conversation avec
 *   l'équipe LinguaKlar ;
 * - « Quiz LinguaKlar » (EVO-140) pour l'administrateur qui a le droit « Quiz LinguaKlar » (supra et chef d'office,
 *   délégable), en dernier : calendrier automatique, quiz programmés à la main pour tout un niveau, annulation.
 */
export function staffWorkspaceLinks(profile: Profile): StaffWorkspaceLink[] {
  const admin = profile.role === 'admin';
  const educator = admin || profile.role === 'teacher';
  const corrector = educator || profile.permissions.includes('correction');
  const items: StaffWorkspaceLink[] = [{ path: '/espace', label: 'Vue d’ensemble', short: 'Accueil', icon: LayoutGrid }];

  if (educator) items.push({ path: '/espace/eleves', label: admin ? 'Élèves' : 'Mes élèves', short: 'Élèves', icon: Users });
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
      // EVO-137 : rencontres en visio du professeur avec ses élèves (l'administration les lit dans la fiche d'un élève).
      ...(admin ? [] : [{ path: '/espace/rencontres', label: 'Rencontres', icon: Video }]),
      { path: '/espace/alertes', label: 'Alertes', icon: Bell },
      { path: '/espace/invitations', label: 'Invitations', icon: Mail },
    );
  }
  if (corrector) {
    items.push({ path: '/espace/corrections', label: 'Corrections', icon: ClipboardCheck });
  }
  // Bibliothèque personnelle du professeur (documents, images, sons, liens, consignes), réutilisable pour ses élèves.
  if (educator) {
    // EVO-126 : « Ressources » pour tous (les miennes et celles de l'école, en onglets).
    items.push({ path: '/espace/ressources', label: 'Ressources', icon: LibraryBig });
  }
  if (canEditCatalogue(profile)) {
    items.push(
      { path: '/espace/catalogue', label: 'Catalogue', icon: BookOpen },
      { path: '/espace/mediatheque', label: 'Médiathèque', icon: FolderOpen },
    );
  }
  if (handlesReports(profile)) items.push({ path: '/espace/signalements', label: 'Signalements', icon: Flag });
  // EVO-144 : l'équipe LinguaKlar écrit à tout compte ; un compte « Équipe » sans correction lit et répond ici.
  if (!corrector) items.push({ path: '/espace/messages', label: 'Messages', icon: MessagesSquare });
  if (admin) {
    items.push(
      { path: '/espace/utilisateurs', label: 'Utilisateurs', icon: UserRoundCog },
      { path: '/espace/ecoles', label: 'Écoles', icon: School },
      { path: '/espace/journal', label: 'Journal', icon: History },
      { path: '/espace/indicateurs', label: 'Indicateurs', icon: TrendingUp },
      { path: '/espace/avis', label: 'Avis', icon: MessageSquareHeart },
    );
    if (hasRight(profile, 'ads.manage')) items.push({ path: '/espace/publicites', label: 'Publicités', icon: Megaphone });
    if (hasRight(profile, 'quizzes.linguaklar')) items.push({ path: '/espace/quiz-linguaklar', label: 'Quiz LinguaKlar', short: 'Quiz', icon: CalendarClock });
  }
  return items;
}

/** Traite la file des signalements (Q7) : l'administration pour tout, la permission Catalogue pour les contenus. */
export function handlesReports(profile: Profile) {
  return canEditCatalogue(profile);
}
