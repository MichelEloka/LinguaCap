/**
 * Catalogue de l'aide contextuelle (EVO-119), par profil : élève, professeur, école (membre actif ; principal), administration
 * (et équipe), suiveur, testeur. Chaque aide dit où se trouve une fonctionnalité et à quoi elle sert ; elle pointe l'élément
 * concerné quand il est à l'écran (`target` : lien de la navigation, sinon un sélecteur), sinon elle explique le chemin
 * (`path`). `area` : rubrique d'usage (calm.ts), pour montrer d'abord les fonctionnalités les moins utilisées.
 * L'identifiant d'une aide ne change jamais : le choix de la personne (plus tard, je maîtrise déjà) y est attaché.
 */
import type { Profile } from '../../integration/api';

export type HelpProfile = 'learner' | 'teacher' | 'school' | 'principal' | 'admin' | 'follower' | 'tester';

export interface HelpTip {
  id: string;
  profiles: readonly HelpProfile[];
  title: string;
  text: string;
  /** Chemin pour la trouver, quand l'élément n'est pas à l'écran. */
  path: string;
  /** Lien pour y aller (bouton « Y aller ») ; absent quand l'élément pointé suffit. */
  href?: string;
  /** Élément pointé : lien de navigation (`nav`), sinon un sélecteur CSS. */
  target?: { nav?: string; selector?: string };
  /** Rubrique d'usage (les moins utilisées d'abord). */
  area?: string;
  /** Rang dans le catalogue à usage égal (plus petit d'abord). */
  rank: number;
  /** Profil exigé en plus (élève autonome…). */
  when?: (profile: Profile) => boolean;
}

const autonomous = (profile: Profile) => profile.role === 'learner' && !profile.teacherId;
const accompanied = (profile: Profile) => profile.role === 'learner' && Boolean(profile.teacherId);

export const helpTips: readonly HelpTip[] = [
  // Élève
  { id: 'learner-cards', profiles: ['learner'], rank: 1, area: 'learner.cartes', target: { nav: '/espace/cartes' }, href: '/espace/cartes',
    title: 'Vos cartes du jour sont ici',
    text: 'Quelques minutes par jour suffisent : les cartes reprennent les mots de vos cours au bon moment pour les retenir.',
    path: 'Menu › Mes cartes' },
  { id: 'learner-messages', profiles: ['learner'], rank: 2, area: 'learner.messages', target: { nav: '/espace/messages' }, href: '/espace/messages',
    when: accompanied, title: 'Écrivez à votre professeur depuis Messages',
    text: 'Une question, un encouragement, un empêchement : votre professeur vous répond dans le même fil.',
    path: 'Menu › Mes messages' },
  { id: 'learner-messages-team', profiles: ['learner'], rank: 2, area: 'learner.messages', target: { nav: '/espace/messages' }, href: '/espace/messages',
    when: autonomous, title: 'L’équipe LinguaKlar vous répond dans Messages',
    text: 'Posez vos questions sur votre parcours ou sur l’application : l’équipe vous répond dans le même fil.',
    path: 'Menu › Mes messages' },
  { id: 'learner-certificates', profiles: ['learner'], rank: 3, area: 'learner.certificats', target: { selector: '.ws-menu-button' },
    href: '/espace/profil?onglet=certificats',
    title: 'Votre certificat se télécharge dans Profil › Certificats',
    text: 'Après un examen de passage réussi, votre certificat LinguaKlar s’y télécharge et se vérifie par son code.',
    path: 'Menu du compte › Mon profil › Certificats' },
  { id: 'learner-planning', profiles: ['learner'], rank: 4, area: 'learner.planning', target: { nav: '/espace/planning' }, href: '/espace/planning',
    title: 'Votre semaine est dans Mon planning',
    text: 'Vos séances jour par jour, ce qui est fait et ce qui reste : déplacez un créneau si votre semaine change.',
    path: 'Menu › Mon planning' },
  { id: 'learner-cine', profiles: ['learner'], rank: 5, area: 'learner.cine', target: { nav: '/espace/bibliotheque' }, href: '/espace/bibliotheque?vue=cine',
    title: 'Le Ciné-club est dans la Bibliothèque',
    text: 'Des extraits de films en allemand, quelques mots-clés avant, des questions après : pour le plaisir, hors parcours.',
    path: 'Menu › Bibliothèque › Ciné-club' },
  { id: 'learner-mock-exams', profiles: ['learner'], rank: 6, area: 'learner.examens-blancs', target: { nav: '/espace/exercices' }, href: '/espace/exercices',
    title: 'Les examens blancs sont dans Exercices',
    text: 'Entraînez-vous au format des certificats, épreuve par épreuve, avec le temps réel de l’examen.',
    path: 'Menu › Exercices › Examens blancs' },
  { id: 'learner-stats', profiles: ['learner'], rank: 7, area: 'learner.statistiques', target: { nav: '/espace/statistiques' }, href: '/espace/statistiques',
    title: 'Vos progrès en chiffres dans Mes statistiques',
    text: 'Temps de travail, régularité, réussite par compétence et progression vers votre objectif, comparés à la période précédente.',
    path: 'Menu › Mes statistiques' },
  { id: 'learner-words', profiles: ['learner'], rank: 8, area: 'learner.mots', target: { nav: '/espace/mots' }, href: '/espace/mots',
    title: 'Gardez vos mots dans le carnet',
    text: 'Notez un mot pendant un cours ou un film : il rejoint votre carnet et vos cartes de révision.',
    path: 'Menu › Mon carnet de mots' },
  { id: 'learner-directory', profiles: ['learner'], rank: 9, area: 'learner.professeurs', target: { nav: '/espace/professeurs' }, href: '/espace/professeurs',
    when: autonomous, title: 'Trouvez un professeur dans l’annuaire',
    text: 'Choisissez un professeur selon votre niveau et vos disponibilités, puis envoyez-lui une demande de suivi.',
    path: 'Menu › Professeurs' },
  { id: 'learner-feedback', profiles: ['learner', 'teacher', 'follower'], rank: 12, target: { selector: '.ws-menu-button' },
    title: 'Votre avis compte',
    text: 'Une idée, une gêne, un bravo : « Donner mon avis » l’envoie à l’équipe LinguaKlar, qui vous répond.',
    path: 'Menu du compte › Donner mon avis' },
  { id: 'common-bell', profiles: ['learner', 'teacher', 'follower', 'admin'], rank: 11, target: { selector: '.ws-bell' },
    title: 'La cloche rassemble vos nouvelles',
    text: 'Ce qui vous attend et ce qui a changé : séances, réponses, corrections. Les réglages sont dans votre profil.',
    path: 'Barre du haut › cloche' },
  { id: 'common-help-settings', profiles: ['learner', 'teacher', 'follower', 'admin'], rank: 20, target: { selector: '.ws-menu-button' },
    href: '/espace/profil?onglet=preferences',
    title: 'Ces bulles d’aide se règlent dans votre profil',
    text: 'Revoyez toutes les aides depuis le début, ou coupez-les si vous connaissez déjà LinguaKlar.',
    path: 'Menu du compte › Mon profil › Préférences' },
  // Professeur
  { id: 'teacher-learners', profiles: ['teacher'], rank: 1, area: 'teacher.eleves', target: { nav: '/espace/eleves' }, href: '/espace/eleves',
    title: 'Vos élèves et leur fiche de suivi',
    text: 'Ouvrez la fiche d’un élève : séances, parcours, résultats, statistiques et messages au même endroit.',
    path: 'Menu › Mes élèves' },
  { id: 'teacher-corrections', profiles: ['teacher'], rank: 2, area: 'teacher.corrections', target: { nav: '/espace/corrections' }, href: '/espace/corrections',
    title: 'Les copies à corriger sont ici',
    text: 'Copies, missions et répétitions orales arrivent dans Corrections, les plus anciennes d’abord.',
    path: 'Menu › Corrections' },
  { id: 'teacher-messages', profiles: ['teacher'], rank: 3, area: 'teacher.messages', target: { nav: '/espace/messages' }, href: '/espace/messages',
    title: 'Écrivez à vos élèves depuis Messages',
    text: 'Un fil par élève : encouragez, répondez, prévenez d’un changement.',
    path: 'Menu › Messages' },
  { id: 'teacher-stats', profiles: ['teacher'], rank: 4, area: 'teacher.fiche-eleve', target: { nav: '/espace/eleves' },
    title: 'Les statistiques d’un élève sont dans sa fiche',
    text: 'Temps de travail, régularité et réussite par compétence : onglet « Statistiques » de la fiche, en lecture seule.',
    path: 'Mes élèves › fiche de l’élève › Statistiques' },
  { id: 'teacher-resources', profiles: ['teacher'], rank: 5, area: 'teacher.ressources', target: { nav: '/espace/ressources' }, href: '/espace/ressources',
    title: 'Vos documents se rangent dans Mes ressources',
    text: 'Déposez un document, une image, un son ou un lien une fois, puis ajoutez-le aux séances de vos élèves.',
    path: 'Menu › Mes ressources' },
  { id: 'teacher-invitations', profiles: ['teacher'], rank: 6, area: 'teacher.invitations', target: { nav: '/espace/invitations' }, href: '/espace/invitations',
    title: 'Invitez un élève par e-mail',
    text: 'Une invitation par adresse, valable sept jours ; relancez-la tant qu’elle n’est pas acceptée.',
    path: 'Menu › Invitations' },
  { id: 'teacher-directory-card', profiles: ['teacher'], rank: 7, target: { selector: '.ws-menu-button' }, href: '/espace/profil',
    title: 'Votre fiche d’annuaire se règle dans Mon profil',
    text: 'Présentation, langues et niveaux : les élèves autonomes vous trouvent dans l’annuaire grâce à elle.',
    path: 'Menu du compte › Mon profil' },
  // École
  { id: 'school-page', profiles: ['school'], rank: 8, area: 'teacher.ecole', target: { nav: '/espace/ecole' }, href: '/espace/ecole',
    title: 'Votre école a sa page',
    text: 'Membres, fil de l’école et classement : tout ce qui concerne votre école est dans Mon école.',
    path: 'Menu › Mon école' },
  { id: 'school-principal', profiles: ['principal'], rank: 2, area: 'teacher.ecole', target: { nav: '/espace/ecole' }, href: '/espace/ecole',
    title: 'Vous gérez votre école depuis Mon école',
    text: 'Demandes d’adhésion, invitations de professeurs, logo, couleur et code d’invitation se règlent ici.',
    path: 'Menu › Mon école' },
  // Administration
  { id: 'admin-users', profiles: ['admin'], rank: 1, area: 'admin.comptes', target: { nav: '/espace/utilisateurs' }, href: '/espace/utilisateurs',
    title: 'Comptes, inscriptions et suppressions',
    text: 'Rôles, rattachements, demandes d’inscription et suppressions de comptes se traitent dans Utilisateurs.',
    path: 'Menu › Utilisateurs' },
  { id: 'admin-feedback', profiles: ['admin'], rank: 2, area: 'admin.avis-notes', target: { nav: '/espace/avis' }, href: '/espace/avis',
    title: 'Les avis des utilisateurs arrivent dans Avis',
    text: 'Répondez, marquez « traité » et suivez les contenus mal notés : vous seuls lisez ces avis.',
    path: 'Menu › Avis' },
  { id: 'admin-journal', profiles: ['admin'], rank: 3, area: 'admin.journal', target: { nav: '/espace/journal' }, href: '/espace/journal',
    title: 'Qui a fait quoi : le Journal',
    text: 'Filtrez par auteur, élève, école, type et dates pour retrouver une action.',
    path: 'Menu › Journal' },
  { id: 'admin-kpis', profiles: ['admin'], rank: 4, area: 'admin.indicateurs', target: { nav: '/espace/indicateurs' }, href: '/espace/indicateurs',
    title: 'Les indicateurs du pilote',
    text: 'Usages par période, niveau et type de parcours, sans les comptes de test.',
    path: 'Menu › Indicateurs' },
  // Suiveur
  { id: 'follower-summary', profiles: ['follower'], rank: 1, area: 'follower.synthese', target: { nav: '/espace' }, href: '/espace',
    title: 'La synthèse de l’élève que vous suivez',
    text: 'Temps de travail, séances, compétences et examens blancs : ouvrez sa fiche depuis Suivi.',
    path: 'Menu › Suivi' },
  { id: 'follower-messages', profiles: ['follower'], rank: 2, area: 'follower.messages', target: { nav: '/espace/messages' }, href: '/espace/messages',
    title: 'Encouragez l’élève depuis Messages',
    text: 'Un fil avec chaque élève suivi ; ni ses copies ni ses réponses n’y apparaissent.',
    path: 'Menu › Messages' },
  { id: 'follower-notifications', profiles: ['follower'], rank: 3, target: { nav: '/espace/profil' }, href: '/espace/profil?onglet=notifications',
    title: 'Recevez les nouvelles sur votre téléphone',
    text: 'Activez les notifications dans votre profil : vous saurez quand l’élève progresse ou vous écrit.',
    path: 'Menu › Mon profil › Notifications' },
  // Testeur
  { id: 'tester-tests', profiles: ['tester'], rank: 1, target: { nav: '/espace/tests' }, href: '/espace/tests',
    title: 'Vos vérifications sont dans Tests',
    text: 'Chaque fonctionnalité de votre profil à vérifier : dites si elle marche, sinon ce qui ne va pas.',
    path: 'Menu › Tests' },
];

/** Profils d'aide d'un compte. */
export function helpProfilesOf(profile: Profile): HelpProfile[] {
  const profiles: HelpProfile[] = [];
  if (profile.role === 'learner') profiles.push('learner');
  if (profile.role === 'teacher') profiles.push('teacher');
  if (profile.role === 'admin' || profile.role === 'staff') profiles.push('admin');
  if (profile.role === 'follower') profiles.push('follower');
  if (profile.school?.status === 'active' && profile.role === 'teacher') profiles.push('school');
  if (profile.school?.status === 'active' && profile.school.role === 'principal') profiles.push('principal');
  if (profile.tester) profiles.push('tester');
  return profiles;
}

/** Aides d'un compte, les fonctionnalités les moins utilisées d'abord (usage sur cet appareil), puis l'ordre du catalogue. */
export function tipsFor(profile: Profile, usage: Record<string, { count: number }>): HelpTip[] {
  const profiles = new Set(helpProfilesOf(profile));
  return helpTips
    .filter((tip) => tip.profiles.some((item) => profiles.has(item)) && (!tip.when || tip.when(profile)))
    .map((tip) => ({ tip, used: tip.area ? usage[tip.area]?.count ?? 0 : 0 }))
    .sort((a, b) => a.used - b.used || a.tip.rank - b.tip.rank)
    .map((item) => item.tip);
}
