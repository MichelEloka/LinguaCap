/**
 * Notes de version destinées aux utilisateurs (EVO-139) : une entrée par mise en production, la plus récente en tête.
 *
 * À chaque mise en production (étiquette `vAAAA.MM.JJ.N`, voir CHANGELOG.md), ajouter ici l'entrée correspondante :
 * version, date (AAAA-MM-JJ), un titre court et, pour chaque profil concerné, quelques nouveautés en phrases simples
 * (sans numéro du backlog ni jargon). Chaque texte a sa traduction anglaise dans `src/i18n/en.json` (clé = texte
 * français exact) : `node scripts/i18n-extract.mjs` doit finir sur « 0 sans traduction ».
 *
 * Profils : `all` (tout le monde), `learner` (élève), `teacher` (professeur), `school` (principal et professeurs d'une
 * école), `admin` (administration et équipe), `follower` (suiveur), `tester` (testeur). La fenêtre « LinguaKlar a été
 * mis à jour » montre les nouveautés des entrées publiées depuis la dernière vue sur l'appareil, filtrées par profil ;
 * la page « Nouveautés » garde l'historique.
 */
import type { Profile } from '../../integration/api';

export type ReleaseAudience = 'all' | 'learner' | 'teacher' | 'school' | 'admin' | 'follower' | 'tester';

export interface ReleaseNote {
  /** Étiquette de la mise en production : `vAAAA.MM.JJ.N`. */
  version: string;
  /** Date de la mise en production : `AAAA-MM-JJ`. */
  date: string;
  title: string;
  notes: Partial<Record<ReleaseAudience, string[]>>;
}

/** Ordre d'affichage des profils. */
export const releaseAudiences: readonly ReleaseAudience[] = ['all', 'learner', 'teacher', 'school', 'admin', 'follower', 'tester'];

/** Intitulé de chaque profil, au-dessus de ses nouveautés. */
export const audienceTitles: Record<ReleaseAudience, string> = {
  all: 'Pour tout le monde',
  learner: 'Élèves',
  teacher: 'Professeurs',
  school: 'Écoles',
  admin: 'Administration',
  follower: 'Suiveurs',
  tester: 'Testeurs',
};

export const releaseNotes: ReleaseNote[] = [
  {
    version: 'v2026.12.24.1',
    date: '2026-12-24',
    title: 'Défi du jour, nouveaux jeux et jeux refaits',
    notes: {
      all: [
        'Textes juridiques du 26 décembre 2026 (validation des comptes invités, messages de l’équipe, profil des camarades, défis et parties en direct, défi LinguaKlar du jour), à accepter une fois.',
        'Les notifications s’affichent en vignettes ; rien ne vous dérange pendant une séance, un exercice, un examen ou une partie : un résumé arrive à la fin.',
        'Les conversations sont rangées en trois onglets, Personnes, Groupes et École, et l’équipe LinguaKlar peut vous écrire.',
        'Formulaires et écrans revus dans toute l’application, plus clairs à toutes les tailles d’écran.',
      ],
      learner: [
        'Nouveau : le Défi LinguaKlar du jour. Chaque jour à 17 h, un jeu ou un quiz court tiré des cours de votre niveau, ouvert 24 heures, avec le classement du niveau.',
        'Dix nouveaux jeux : Genre avancé, Pluriels, Prépositions et cas, Verbes, Stadt, Land, Fluss, Conjugaison, Déclinaison, Moisson de mots, Mot-fleuve et Lettres mêlées.',
        'Tous les jeux ont été refaits : plus lisibles, jouables au clavier, avec les mêmes boutons partout et, à la fin, les mots ou les questions à revoir avec le son du cours.',
        'Pendant une partie au téléphone ou à la tablette, la barre du bas s’efface pour laisser toute la place au jeu.',
        'Jouez à chaque jeu avec les mots de tout votre niveau, seul, en défi ou en direct avec un à trois élèves du niveau ; un quiz se joue en 5, 10 ou 20 questions.',
        'Le profil d’un camarade montre sa progression, ses meilleurs scores et le bilan de vos défis ; défiez-le en direct, il a 2 minutes pour accepter.',
        '« Mes progrès » réunit vos statistiques et vos résultats ; « Mon calendrier » montre vos séances au jour, à la semaine ou au mois.',
        'Un mot refusé dans un jeu existe vraiment ? « Ce mot existe ? » le signale à l’équipe.',
      ],
      teacher: [
        '« Calendrier » : vos séances et vos rencontres au jour, à la semaine, au mois ou en liste.',
        'Quiz en direct au vidéoprojecteur : réponses lettrées, répartition sur chaque réponse, raccourcis clavier, résultats par élève ou par question.',
        'Les classements de vos classes comptent tous les nouveaux jeux ; scores et défis restent comparables avec les parties d’avant.',
      ],
      school: [
        'Le fil de l’école est signalé dans les notifications, et les demandes d’adhésion arrivent dans la cloche du principal.',
      ],
      admin: [
        'Écrivez à tout compte dans la conversation « L’équipe LinguaKlar » (droit « Écrire aux utilisateurs »).',
        'Les comptes invités autrement que par l’administration attendent la validation de l’équipe.',
        'Quiz LinguaKlar › Banques de questions : versions, éditeur et import.',
        'Défis LinguaKlar : envoyez un jeu ou un quiz aux élèves d’un ou plusieurs niveaux, avec l’aperçu du tirage.',
        'Lexique des jeux : ajouter ou masquer des mots, thèmes de Stadt, Land, Fluss, mots signalés dans « À traiter ».',
      ],
      follower: [
        'Une conversation avec l’équipe LinguaKlar.',
      ],
      tester: [
        'Nouvelles fiches pour les nouveaux jeux et pour tous les jeux refaits.',
      ],
    },
  },
  {
    version: 'v2026.12.22.8',
    date: '2026-12-22',
    title: 'Quiz LinguaKlar et parties rapides',
    notes: {
      all: [
        'Textes juridiques du 25 décembre 2026 (quiz LinguaKlar, parties rapides, professeurs et certificats), à accepter une fois.',
      ],
      learner: [
        'Quiz LinguaKlar en direct le lundi, le mercredi et le vendredi à 19 h, avec tous les élèves de votre niveau ; manqué, il se rejoue pendant 7 jours dans un classement à part.',
        'Parties rapides : jouez un quiz avec un à trois élèves de votre niveau ; si personne n’est disponible, affrontez le parcours anonyme d’un autre joueur.',
        'Invitations aux quiz et aux parties sur votre appareil : deux par jour au plus, jamais entre 21 h et 8 h, à couper dans « Jeux et défis ».',
      ],
      admin: [
        'Nouveau droit « Quiz LinguaKlar » : programmer un quiz ouvert à tout un niveau au nom de LinguaKlar, ou l’annuler ; les quiz des trois soirs de la semaine se créent tout seuls.',
      ],
    },
  },
  {
    version: 'v2026.12.22.7',
    date: '2026-12-22',
    title: 'Rappel des rencontres à programmer',
    notes: {
      teacher: [
        'Votre accueil rappelle en permanence les élèves sans rencontre en visio prévue dans les 7 prochains jours, avec un bouton « Programmer » pour chacun.',
        'Chaque lundi matin, un avis vous dit combien d’élèves n’ont pas encore de rencontre prévue dans la semaine.',
      ],
    },
  },
  {
    version: 'v2026.12.22.6',
    date: '2026-12-22',
    title: 'Titre de professeur plus transparent',
    notes: {
      learner: [
        'Si votre professeur n’a pas encore fait valider son certificat de langue, la mention « Professeur en attente de certificat » s’affiche à côté de son nom ; vous êtes prévenu dès que son titre est acquis.',
      ],
      teacher: [
        'Votre statut est plus clair dans votre espace : certificat en attente, professeur certifié, ou exempté du certificat par l’équipe LinguaKlar jusqu’à un niveau donné.',
      ],
      admin: [
        'Nouveau droit « Exempter un professeur du certificat » : niveau le plus haut enseigné et motif obligatoire ; le chef ou le supra peut retirer une exemption.',
      ],
      follower: [
        'Vous voyez si le professeur de l’élève a déjà son titre ou attend encore son certificat.',
      ],
    },
  },
  {
    version: 'v2026.12.22.5',
    date: '2026-12-22',
    title: 'Messagerie plus confortable sur téléphone',
    notes: {
      all: [
        'Sur téléphone, la barre de message est plus grande : émojis et pièces jointes dans le champ, texte plus lisible, sans zoom de la page quand vous écrivez.',
      ],
    },
  },
  {
    version: 'v2026.12.22.4',
    date: '2026-12-22',
    title: 'Rencontres en visio, notifications de tout ce qui vous attend, nouveautés à chaque mise à jour',
    notes: {
      all: [
        'Textes juridiques du 24 décembre 2026 (rencontres en visio facultatives), à accepter une fois.',
        'Ce qui s’affiche dans LinguaKlar arrive aussi en notification sur votre appareil quand vous n’êtes pas sur l’appli, regroupé pour ne pas vous déranger.',
        'Chaque mise à jour présente ses nouveautés selon votre profil ; retrouvez-les toutes dans « Nouveautés ».',
      ],
      learner: [
        'Rencontres en visio avec votre professeur, facultatives mais recommandées : proposez une première rencontre et un rythme, déplacez ou annulez une rencontre, et rejoignez-la d’un clic depuis « Rencontres ».',
        'Un rappel la veille et quelques minutes avant chaque rencontre ; après la rencontre, lisez le compte rendu de votre professeur.',
        'En notification aussi : les messages de vos groupes, le début d’un quiz en direct dans votre classe ou votre école, un contrat à accepter et les exercices ou séquences du Ciné-club proposés par votre professeur.',
        'Masquez « Jeux et défis » dans vos réglages de notifications pour ne plus être prévenu des défis ni des quiz en direct.',
      ],
      teacher: [
        'Rencontres en visio avec vos élèves : proposez un rythme, collez le lien de votre réunion (Google Meet, Zoom, Teams…), suivez votre agenda, puis notez la présence et un court compte rendu.',
        'En notification aussi : les copies et productions à corriger, les contrats à décider et les messages de vos groupes.',
      ],
      school: [
        'Le principal est prévenu de chaque nouvelle demande pour rejoindre l’école.',
      ],
      admin: [
        'Chaque nouvel élément à traiter arrive en notification, selon vos droits : inscriptions, signalements, retours des testeurs, avis, pièces d’identité, certificats de langue, copies d’examen de passage, demandes pour devenir professeur, suppressions de compte, élèves de moins de 15 ans sans suiveur.',
      ],
      follower: [
        'Pour un élève de moins de 15 ans : le nombre de rencontres en visio tenues avec son professeur et le dernier compte rendu.',
      ],
      tester: [
        'Nouvelles fiches de test : rencontres en visio, notifications sur l’appareil et nouveautés de chaque mise à jour.',
      ],
    },
  },
  {
    version: 'v2026.12.22.3',
    date: '2026-12-22',
    title: 'Messagerie complète, classes, jeux et quiz en direct',
    notes: {
      all: [
        'Textes juridiques du 23 décembre 2026 (classes, groupes, pièces jointes, jeux, classements, défis et quiz en direct), à accepter une fois.',
      ],
      learner: [
        'Messagerie complète : émojis, réactions, réponse à un message précis, photos et fichiers, et « en train d’écrire ».',
        'Groupes de discussion : créez un groupe avec vos camarades et votre professeur.',
        'Vos classes : retrouvez les élèves de votre classe, échangez avec eux et suivez le classement.',
        'Nouveaux jeux de mémoire : Paires, Der, die, das chrono, Phrase en désordre et le mot mystère du jour, avec vos records et des classements.',
        'Défis : lancez un défi à un camarade ou à votre classe, et relevez ceux que vous recevez.',
        'Quiz en direct : rejoignez une partie avec son code, ou en un geste depuis le bandeau « Quiz en direct ».',
        'Cartes : réglez la durée des séances, les nouvelles cartes, les faces et l’heure du rappel ; les révisions reviennent au bon moment selon ce que vous retenez.',
      ],
      teacher: [
        'Classes : créez une classe par niveau visé ou qui suit le niveau atteint, ajoutez ou retirez des élèves, archivez-la.',
        'Quiz en direct : écrivez vos quiz ou faites-les préparer par LinguaKlar à partir des cours, puis lancez une partie pour une classe avec un code.',
        'Défis et classements des jeux pour vos classes.',
        'Messagerie : groupes avec vos élèves, réactions, réponse à un message et fichiers joints.',
      ],
      school: [
        'Ressources partagées : les professeurs de l’école partagent leurs ressources, les modifient ou les dupliquent, et les ajoutent au parcours d’un élève.',
        'Toute l’école se voit : classes de l’école, classements des jeux et défis lancés à l’école ou à une classe.',
        'Quiz de l’école, modifiables par plusieurs professeurs, et parties lancées pour toute l’école.',
      ],
      admin: [
        'Message de groupe signalé : lisez-le et modérez-le depuis les signalements.',
      ],
      follower: [
        'Messages avec l’élève suivi : émojis, réactions et fichiers.',
      ],
      tester: [
        'Nouvelles fiches de test : messagerie, classes, jeux, défis, quiz en direct et cartes.',
      ],
    },
  },
  {
    version: 'v2026.12.22.2',
    date: '2026-12-22',
    title: 'LinguaKlar, nouvelle adresse et certificats',
    notes: {
      all: [
        'LinguaCap s’appelle désormais LinguaKlar (« klar » veut dire « clair » en allemand), avec un nouveau logo.',
        'Nouvelle adresse : linguaklar.emichfer.org. L’ancienne vous y conduit ; reconnectez-vous une fois.',
        'Textes juridiques du 22 décembre 2026, à accepter une fois.',
        'Installez LinguaKlar sur votre ordinateur (Chrome, Edge, Safari), comme sur votre téléphone.',
        'Avis, rappels et messages arrivent en notification sur votre appareil quand vous n’êtes pas sur LinguaKlar, regroupés pour ne pas vous déranger.',
        'Une bulle d’aide montre de temps en temps où trouver une fonctionnalité : « Revoir l’aide plus tard » ou « Je maîtrise déjà ».',
        'Sur téléphone, dans le navigateur, tirez la page vers le bas pour l’actualiser.',
        'Chaque mise à jour est annoncée avec son numéro de version.',
      ],
      learner: [
        'Certificat LinguaKlar à la réussite de l’examen de passage d’un niveau : code vérifiable par tous, QR code, PDF et image.',
        'Consignes des exercices en allemand dès A2, avec « Traduire » ; choisissez la langue des consignes au début de chaque cours.',
        '« Mes statistiques » : temps de travail, réussite et progression.',
        'Donnez votre avis si vous le souhaitez, à la fin d’un module, d’une séance ou d’un jeu.',
        'Contrat terminé : un nouveau contrat vous est proposé.',
        'Les numéros des séances restent continus après une replanification.',
        'Majeur et certifié LinguaKlar B1 ou plus : demandez à devenir professeur.',
      ],
      teacher: [
        'Professeurs certifiés : déposez votre certificat de langue (B1 au moins) ; vous enseignez les niveaux inférieurs au vôtre. Les professeurs déjà inscrits ont 30 jours.',
        'Votre certification s’affiche sur votre carte de l’annuaire.',
        'Les examens de passage sont corrigés par un correcteur indépendant.',
        'Statistiques de chaque élève dans sa fiche.',
        'Contrat terminé : un nouveau contrat est proposé à l’élève.',
        'Les élèves que vous invitez sont validés par l’administration.',
      ],
      school: [
        'Invitations à l’image de votre école : son logo « avec LinguaKlar » et sa couleur.',
        'Barre de gauche repliée : le logo de l’école s’affiche en miniature.',
        'Les élèves et professeurs invités par l’école sont validés par l’administration.',
      ],
      admin: [
        'Comptes invités (élèves, professeurs d’école, suiveurs, testeurs) à valider dans les demandes d’inscription.',
        'Certificats de langue des professeurs à vérifier ; retrait d’un certificat LinguaKlar en cas de fraude ou d’erreur.',
        'Demandes « Devenir professeur » à accepter ou refuser.',
        'Nouveaux droits à confier : vérifier les certificats et corriger les examens de passage.',
        'Tests : vous voyez qui a marqué quoi.',
      ],
      follower: [
        'Votre compte de suiveur invité est validé par l’administration avant d’ouvrir.',
      ],
      tester: [
        'Les comptes de test que vous invitez sont validés par l’administration.',
      ],
    },
  },
  {
    version: 'v2026.12.22.1',
    date: '2026-12-22',
    title: 'Micro : entendu sans parler fort',
    notes: {
      learner: [
        'Le micro vous entend sans parler fort : sur ordinateur (Chrome, Edge), LinguaKlar amplifie la voix faible et réduit le bruit.',
        'Dans tous les exercices oraux, l’anneau du micro suit votre voix et « Je vous écoute… » s’affiche dès qu’elle est captée.',
        'Vous n’êtes plus coupé si vous parlez encore, et LinguaKlar distingue « rien entendu » de « entendu mais pas compris ».',
      ],
      teacher: [
        'Vos élèves sont mieux entendus dans les exercices oraux, même quand ils parlent doucement.',
      ],
    },
  },
];

const VERSION = /^v(\d{4})\.(\d{2})\.(\d{2})\.(\d+)$/;

/** Ordre de deux étiquettes `vAAAA.MM.JJ.N` (négatif : a avant b) ; null si l'une est illisible. */
export function compareReleases(a: string, b: string): number | null {
  const left = VERSION.exec(a);
  const right = VERSION.exec(b);
  if (!left || !right) return null;
  for (let index = 1; index <= 4; index += 1) {
    const delta = Number(left[index]) - Number(right[index]);
    if (delta !== 0) return delta;
  }
  return 0;
}

/** Entrées de la plus récente à la plus ancienne. */
export function sortedReleases(notes: readonly ReleaseNote[] = releaseNotes): ReleaseNote[] {
  return [...notes].sort((a, b) => compareReleases(b.version, a.version) ?? 0);
}

/** Profils d'un compte pour filtrer les nouveautés (`all` compris). */
export function audiencesOf(profile: Pick<Profile, 'role' | 'tester' | 'school'> | null | undefined): ReleaseAudience[] {
  if (!profile) return [...releaseAudiences];
  const audiences: ReleaseAudience[] = ['all'];
  if (profile.role === 'learner') audiences.push('learner');
  else if (profile.role === 'teacher') audiences.push('teacher');
  else if (profile.role === 'admin' || profile.role === 'staff') audiences.push('admin');
  else if (profile.role === 'follower') audiences.push('follower');
  if (profile.school?.status === 'active' && (profile.school.role === 'principal' || profile.school.role === 'teacher')) audiences.push('school');
  if (profile.tester) audiences.push('tester');
  return audiences;
}

/** Nouveautés d'une entrée pour ces profils (tous si null), dans l'ordre d'affichage ; sans les profils vides. */
export function notesFor(entry: ReleaseNote, audiences: readonly ReleaseAudience[] | null): { audience: ReleaseAudience; items: string[] }[] {
  return releaseAudiences
    .filter((audience) => !audiences || audiences.includes(audience))
    .map((audience) => ({ audience, items: entry.notes[audience] ?? [] }))
    .filter((group) => group.items.length > 0);
}

/** Date lisible d'une entrée (« 22 décembre 2026 »). */
export function releaseDate(entry: Pick<ReleaseNote, 'date'>): string {
  const day = new Date(`${entry.date}T12:00:00`);
  return Number.isNaN(day.getTime()) ? entry.date : day.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Dernière entrée des notes vue sur cet appareil (navigateur). */
const NOTES_SEEN_KEY = 'linguacap.release-notes';

/**
 * Entrées à présenter avec la mise à jour, lues une fois par chargement : celles publiées depuis la dernière entrée vue
 * sur cet appareil, la plus récente d'abord. `updated` : la version de l'application a changé depuis la dernière ouverte
 * (sinon rien n'est présenté : toute première visite ou simple rechargement). Appareil qui n'a encore vu aucune entrée :
 * seulement la plus récente. La plus récente est retenue dans tous les cas.
 */
export function takeUnseenReleases(updated: boolean, notes: readonly ReleaseNote[] = releaseNotes): ReleaseNote[] {
  const sorted = sortedReleases(notes);
  const latest = sorted[0];
  if (!latest) return [];
  let seen: string | null = null;
  try {
    seen = localStorage.getItem(NOTES_SEEN_KEY);
    localStorage.setItem(NOTES_SEEN_KEY, latest.version);
  } catch {
    return [];
  }
  if (!updated) return [];
  if (seen === null || compareReleases(latest.version, seen) === null) return [latest];
  return sorted.filter((entry) => (compareReleases(entry.version, seen) ?? 0) > 0);
}
