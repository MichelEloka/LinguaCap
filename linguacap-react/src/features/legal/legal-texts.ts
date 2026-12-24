/*
 * Textes juridiques (EVO-016, plan vague 3, §7.6 et Q9) : conditions d'utilisation et politique de confidentialité.
 *
 * Textes validés par le responsable produit (15/12/2026), complétés le 16/12/2026 avec les informations de l'éditeur
 * (EVO-089) : éditeur, contact, droit applicable, accord d'un parent pour un élève de moins de 15 ans, hébergement,
 * transferts, durées, publicités des fiches gratuites, avis et notes. Si `LEGAL_TEXTS_VALIDATED` repassait à `false`,
 * les pages l'annonceraient en tête et les inscriptions publiques resteraient fermées.
 * Chaque version acceptée est présentée à tous les comptes, invités compris, avant d'utiliser LinguaKlar.
 *
 * Versions : envoyées avec chaque demande d'inscription (`termsVersion`, `privacyVersion`, format « AAAA-MM » ou
 * « AAAA-MM-JJ ») et enregistrées par Identités ; elles doivent rester égales au réglage `lingua.terms.version` du
 * service. Version du 16/12/2026 : écoles, journal des actions, camarades et classement, messages entre élèves, suiveur
 * obligatoire avant 15 ans, pièces d'identité des suiveurs, accord facultatif à l'analyse d'utilisation. Version du
 * 22/12/2026 : LinguaCap devient LinguaKlar, seul le nom change (la version du 21/12/2026 annonçait, par erreur, le nom
 * brièvement « LinguaKarl »). Version du 23/12/2026 : classes, conversations de groupe et pièces jointes, jeux,
 * classements, défis et quiz en direct ; les élèves de moins de 15 ans ont tout le social (décision du 22/12/2026).
 * Version du 24/12/2026 : rencontres en visio facultatives entre l'élève et son professeur (EVO-137). Version du
 * 25/12/2026, validée par le responsable produit le 22/12/2026 : quiz LinguaKlar ouverts à tout un niveau et parties
 * rapides avec des élèves du même niveau, parcours rejoués anonymes, invitations (EVO-140, EVO-141) ; professeurs et
 * certificats, exemption et mention « Professeur en attente de certificat » (EVO-142). Version du 26/12/2026, validée
 * par le responsable produit les 22 et 23/12/2026 : validation par l'équipe des comptes invités (EVO-149, EVO-134),
 * messages de l'équipe (EVO-144), profil des camarades et défis en direct (EVO-151), parties rapides de tous les jeux
 * (EVO-154, EVO-155), défi LinguaKlar du jour (EVO-161), signalement « Ce mot existe ? » (EVO-160).
 */
export const TERMS_VERSION = '2026-12-26';
export const PRIVACY_VERSION = '2026-12-26';
/** Ce qui change dans la version en vigueur, montré dans la fenêtre d'acceptation (vide : rien à signaler). */
export const TERMS_CHANGES = 'Nouveautés : la validation des comptes invités par l’équipe LinguaKlar, les messages de l’équipe, le profil des camarades, les défis en direct, les parties rapides étendues aux jeux et le défi LinguaKlar du jour.';
/** Passe à `true` quand le responsable produit a validé les deux textes (et seulement alors). */
export const LEGAL_TEXTS_VALIDATED = true;

export type LegalBlock = string | { list: string[] };
export interface LegalSection { id: string; title: string; blocks: LegalBlock[] }
export interface LegalDocument {
  kind: 'terms' | 'privacy';
  path: string;
  title: string;
  version: string;
  summary: string;
  sections: LegalSection[];
}

export const termsDocument: LegalDocument = {
  kind: 'terms',
  path: '/conditions',
  title: 'Conditions d’utilisation',
  version: TERMS_VERSION,
  summary: 'Les règles d’usage de LinguaKlar : qui peut s’inscrire, ce que chacun s’engage à faire et ce que LinguaKlar garantit.',
  sections: [
    { id: 'objet', title: 'Objet', blocks: [
      'Ces conditions encadrent l’utilisation de LinguaKlar (anciennement LinguaCap), application d’apprentissage des langues (aujourd’hui l’allemand, pour des francophones), éditée par Michel Eloka, à titre individuel, domicilié à Paris (75008), France. Contact : contact@emichfer.org.',
      'En créant un compte ou en l’utilisant, vous acceptez ces conditions et la politique de confidentialité.',
    ] },
    { id: 'acces', title: 'Accès au service', blocks: [
      'On rejoint LinguaKlar de trois façons :',
      { list: [
        'par une inscription publique, comme élève autonome ou comme professeur, avec une adresse e-mail ou, lorsque c’est proposé, un compte Google : selon le réglage de l’équipe LinguaKlar, le compte s’ouvre aussitôt ou après l’examen de la demande ;',
        'par l’invitation d’un professeur, d’une école, d’un élève (pour inviter son suiveur), d’un testeur ou de l’administration : seul un compte invité par l’administration s’ouvre sans examen ; les autres attendent la validation de l’équipe LinguaKlar ;',
        'par une école : un professeur peut créer son école sur LinguaKlar, d’autres professeurs la rejoignent avec l’accord de son professeur principal, et un élève la rejoint par une demande acceptée par un professeur de l’école ou avec le code que l’école lui a donné.',
      ] },
      'Il faut avoir au moins 15 ans pour s’inscrire seul. Un élève de moins de 15 ans ne rejoint LinguaKlar que sur l’invitation d’un professeur ou de l’équipe LinguaKlar, qui confirme avoir l’accord écrit d’un parent ou du représentant légal de l’élève. Ce parent peut à tout moment demander l’accès aux données de l’enfant, leur correction ou la suppression du compte en écrivant à contact@emichfer.org.',
      'Un élève de moins de 15 ans doit être suivi par un parent ou un tuteur (son « suiveur ») qui a accepté ce lien dans les 30 jours suivant l’ouverture de son compte. L’élève utilise LinguaKlar pendant ce délai ; sans suiveur au bout de 30 jours, son compte est supprimé, avec ses données. Des rappels préviennent l’élève, son professeur et le parent invité avant cette échéance.',
      'Un suiveur confirme être majeur. Il peut aussi envoyer une pièce d’identité (passeport ou carte d’identité), que l’administration vérifie ; cet envoi est facultatif et ne conditionne pas son accès.',
      'L’équipe peut refuser une demande d’inscription sans avoir à la motiver ; la demande refusée est effacée aussitôt. Un compte ouvert aussitôt peut aussi être supprimé après vérification. Tant que l’équipe n’a pas validé votre compte, LinguaKlar vous l’indique sur votre espace. Un compte qui n’est pas validé est supprimé, avec ses données.',
    ] },
    { id: 'compte', title: 'Votre compte', blocks: [
      { list: [
        'Les informations que vous donnez (nom affiché, adresse e-mail, numéro de téléphone, présentation) doivent être exactes. Votre adresse e-mail est vérifiée par un lien envoyé par e-mail et, lorsque LinguaKlar vous le demande, votre numéro de téléphone par un code envoyé par SMS.',
        'Votre adresse e-mail et votre numéro de téléphone ne sont visibles que de l’administration de LinguaKlar, qui s’en sert pour gérer les comptes et vous contacter si besoin. Seule exception : le professeur qui vous a invité voit l’adresse à laquelle il a envoyé son invitation.',
        'Votre mot de passe est personnel : ne le communiquez à personne. LinguaKlar ne vous le demandera jamais. Si vous vous connectez avec votre compte Google, c’est Google qui vérifie votre identité.',
        'Signalez-nous sans attendre tout usage de votre compte que vous n’avez pas autorisé.',
      ] },
    ] },
    { id: 'ecoles', title: 'Écoles', blocks: [
      { list: [
        'Le professeur qui crée une école en devient le professeur principal : il accepte ou retire les professeurs, accepte ou retire les élèves, règle la présentation, le logo, la couleur et les autorisations de l’école, et transmet son rôle à un autre professeur avant de la quitter. Il garantit détenir les droits sur le logo qu’il dépose.',
        'Dans une école, tous les professeurs suivent, conseillent et corrigent les élèves de l’école. Seul le professeur référent d’un élève valide son parcours et son contrat. Un professeur garde, en dehors de l’école, les élèves qu’il suit à titre personnel ; les autres professeurs ne les voient pas.',
        'Chaque action d’un professeur auprès d’un élève de l’école (message, correction, conseil, décision) est enregistrée avec son auteur et sa date, et visible des autres professeurs de l’école. Ses messages indiquent son nom et celui de l’école. L’administration voit aussi ce journal, ainsi que ses propres actions.',
        'Les élèves d’une école voient leurs camarades (prénom, initiale du nom, photo, niveau visé et progression) et un classement par niveau visé ; chacun peut s’en retirer dans « Mon profil ». Ils échangent dans le fil de l’école, par messages privés et dans des groupes de discussion, quel que soit leur âge.',
        'L’administration de LinguaKlar peut suspendre ou supprimer une école ; les comptes de ses membres sont conservés.',
      ] },
    ] },
    { id: 'classes', title: 'Classes', blocks: [
      'Un professeur ou une école peut réunir des élèves en classes, par niveau visé ou par niveau atteint. Les membres d’une classe se voient (prénom, initiale du nom, photo, niveau et progression), discutent dans la conversation de la classe et peuvent se lancer des défis.',
      'Un élève peut ouvrir le profil d’un camarade de sa classe ou de son école : prénom, initiale du nom, photo, école et classes en commun, niveau et progression, points de la semaine et rang, série de jours, séances faites, meilleurs scores aux jeux et bilan de vos défis. Un élève retiré du classement n’y montre ni points ni rang.',
      'Les ressources et les quiz partagés par un professeur avec son école sont visibles des autres professeurs de l’école, avec le nom de leur auteur.',
    ] },
    { id: 'jeux', title: 'Jeux, défis et quiz', blocks: [
      'Les jeux enregistrent vos scores. Votre meilleur score et votre rang apparaissent dans les classements de vos classes et de votre école (prénom et initiale du nom), sauf si vous vous retirez du classement dans « Mon profil ». Un défi montre votre score à la personne ou à la classe défiée. Depuis le profil d’un camarade, vous pouvez le défier en différé, sur un jeu, ou en direct, sur une partie rapide à deux qu’il a 2 minutes pour accepter.',
      'Dans un quiz en direct, vous jouez sous un pseudonyme ; les résultats d’une partie sont gardés 12 mois.',
      'Quiz LinguaKlar : le lundi, le mercredi et le vendredi à 19 h (heure de Paris), et lors de quiz programmés par l’équipe LinguaKlar, un quiz en direct est ouvert à tous les élèves d’un même niveau. Les autres joueurs voient votre prénom et l’initiale de votre nom, votre score et votre rang. Si vous avez manqué le direct, vous pouvez le rejouer seul pendant 7 jours, dans un classement séparé.',
      'Défi LinguaKlar du jour : chaque jour, un jeu ou un quiz court tiré des cours de votre niveau est ouvert pendant 24 heures à tous les élèves du niveau, avec un classement du niveau (prénom et initiale du nom). L’équipe LinguaKlar peut aussi envoyer des quiz et des jeux aux élèves d’un niveau.',
      'Parties rapides et défis en direct : vous pouvez lancer une partie en direct d’un quiz (5, 10 ou 20 questions, au choix de celui qui la lance) ou d’un autre jeu, sauf le Mot mystère du jour, avec un à trois élèves du même niveau, que vous ne connaissez pas forcément. Vous pouvez aussi défier en direct un camarade de votre école ou d’une de vos classes, qui a deux minutes pour accepter ou refuser. Les joueurs se voient sous la forme « Prénom I. » et voient pendant la partie l’avancement, les réponses justes ou fausses et le score des autres ; la partie n’ouvre aucune messagerie entre eux. Les élèves invités reçoivent un avis et, sauf entre 21 h et 8 h et selon leurs réglages « Jeux et défis », une notification sur leur appareil (deux par jour au plus pour les parties rapides). Si personne n’est disponible, vous pouvez jouer contre le parcours enregistré d’une partie du même jeu déjà jouée par un autre élève du même niveau (mêmes réponses, mêmes temps), toujours anonyme (« Un joueur du niveau A1 ») ; seules les parties terminées depuis moins de 60 jours sont utilisées. Dans une partie en direct d’un jeu de cartes, les mots qui sont des cartes à revoir de votre jeu comptent comme une révision.',
      'Invitations : quand un quiz LinguaKlar de votre niveau ouvre, ou qu’un élève de votre niveau lance une partie rapide, vous pouvez recevoir un avis dans l’application et, si vous les avez activées, une notification sur votre appareil (pour les parties rapides : deux par jour au plus, aucune entre 21 h et 8 h, heure de Paris). Vous pouvez les couper dans « Mon profil › Notifications » (« Jeux et défis »).',
    ] },
    { id: 'messages', title: 'Messages et pièces jointes', blocks: [
      'Vous pouvez joindre des fichiers à vos messages (images, documents, sons ; 10 Mo au plus). Ils ne sont visibles que des participants de la conversation ; tout message peut être signalé à l’équipe.',
      'L’équipe LinguaKlar peut vous écrire dans la conversation « L’équipe LinguaKlar », où vous pouvez lui répondre.',
    ] },
    { id: 'rencontres', title: 'Rencontres en visio', blocks: [
      'Le professeur et l’élève peuvent se retrouver en visio, de façon facultative, au rythme qu’ils choisissent ensemble. La visio se fait sur le service choisi par le professeur (Google Meet, Zoom, Microsoft Teams, Whereby, Jitsi ou Webex), ouvert dans un nouvel onglet : LinguaKlar ne transmet aucune donnée à ce service, qui traite la visio selon ses propres conditions.',
      'Après chaque rencontre, le professeur note la présence et peut rédiger un court compte rendu, que l’élève peut lire.',
    ] },
    { id: 'professeurs', title: 'Professeurs et certificats', blocks: [
      'Un professeur fait vérifier un certificat de langue de niveau B1 au moins ; il n’enseigne que les niveaux inférieurs au sien. L’équipe LinguaKlar peut, à titre exceptionnel et avec un motif, l’exempter du certificat jusqu’à un niveau qu’elle choisit. Tant que son titre n’est pas acquis, ses élèves et leurs suiveurs voient la mention « Professeur en attente de certificat ».',
    ] },
    { id: 'usage', title: 'Utilisation acceptable', blocks: [
      'En utilisant LinguaKlar, vous vous engagez à :',
      { list: [
        'respecter les autres utilisateurs, élèves comme professeurs, dans vos messages, questions et productions, comme dans le fil de votre école et vos messages à d’autres élèves ;',
        'ne publier aucun contenu illicite, haineux, violent, discriminatoire ou portant atteinte à la vie privée d’autrui ;',
        'ne pas diffuser les sujets des examens de passage ni les réponses des évaluations ;',
        'ne pas tenter de contourner la sécurité du service, d’accéder aux données d’un autre compte ni d’automatiser son utilisation.',
      ] },
      'Chacun peut signaler un contenu ou un message qui pose problème ; l’équipe l’examine et peut masquer un message. Dans une école, les professeurs peuvent aussi masquer un message du fil de l’école.',
    ] },
    { id: 'contenus', title: 'Contenus de LinguaKlar', blocks: [
      'Les leçons, exercices, sons, images et examens sont réservés à votre apprentissage personnel dans LinguaKlar. Les médias tiers sont publiés sous licence libre et crédités.',
      'Les correspondances avec les certificats connus sont indicatives : LinguaKlar n’est affilié à aucun organisme certificateur et ne délivre pas leurs certificats. Un niveau validé dans LinguaKlar n’est pas un diplôme.',
    ] },
    { id: 'vos-contenus', title: 'Vos contenus', blocks: [
      'Vous restez titulaire de ce que vous produisez (messages, textes, enregistrements, ressources d’un professeur). Vous autorisez LinguaKlar à les conserver et à les montrer aux seules personnes qui en ont besoin pour votre apprentissage : votre professeur, votre correcteur, les professeurs de votre école et l’équipe. Vos messages dans le fil de l’école sont lus par ses membres ; vos messages privés à un autre élève, par lui seul, et par l’administration seulement s’ils lui sont signalés.',
      'Un professeur ne dépose que des ressources dont il détient les droits ou dont la licence permet l’usage avec ses élèves.',
      'Vos avis et vos notes sur LinguaKlar (application, fonctionnalités, cours, modules, exercices, examens) ne sont lus que par l’administration, pour améliorer le service ; ni votre professeur ni les autres utilisateurs ne les voient. L’administration peut vous répondre. Ils doivent rester honnêtes et respectueux.',
    ] },
    { id: 'disponibilite', title: 'Disponibilité du service', blocks: [
      'LinguaKlar est en phase pilote : ses fonctions évoluent et le service peut être interrompu pour maintenance. L’équipe s’efforce de prévenir à l’avance des interruptions prévues.',
    ] },
    { id: 'fin', title: 'Suspension et suppression du compte', blocks: [
      'L’équipe peut désactiver un compte qui ne respecte pas ces conditions, après vous en avoir informé sauf urgence.',
      'Vous pouvez supprimer votre compte à tout moment depuis « Mon profil › Sécurité ». La suppression a lieu 14 jours plus tard et vous pouvez l’annuler d’ici là. Avant, vous pouvez télécharger vos données. Sur votre demande écrite, l’administration peut aussi supprimer votre compte sans attendre ce délai.',
    ] },
    { id: 'responsabilite', title: 'Responsabilité', blocks: [
      'LinguaKlar est conçu et entretenu avec soin, mais sans garantie de résultat : vos progrès dépendent de votre travail, et un niveau validé dans LinguaKlar ne garantit pas la réussite à un examen officiel.',
      'L’éditeur n’est pas responsable d’un dommage dû à une cause qui ne lui est pas imputable : panne de votre appareil, de votre connexion ou d’un prestataire technique, usage du service contraire à ces conditions, cas de force majeure. Il ne répond pas non plus des contenus publiés par les utilisateurs ni des sites tiers vers lesquels LinguaKlar renvoie (annonces, vidéos YouTube).',
      'Rien dans ces conditions n’écarte ni ne limite la responsabilité de l’éditeur lorsque la loi l’interdit, ni les droits que vous tenez de la loi en tant que consommateur.',
    ] },
    { id: 'donnees', title: 'Données personnelles', blocks: [
      'Le traitement de vos données est décrit dans la politique de confidentialité.',
    ] },
    { id: 'modification', title: 'Modification des conditions', blocks: [
      'Chaque version de ces conditions est datée. Une nouvelle version vous est présentée à votre connexion suivante.',
    ] },
    { id: 'contact', title: 'Droit applicable et contact', blocks: [
      'Ces conditions sont soumises au droit camerounais. Si vous résidez dans un autre pays, vous gardez la protection que vous assurent les dispositions impératives de la loi de votre pays de résidence.',
      'En cas de difficulté, écrivez d’abord à contact@emichfer.org : nous cherchons avec vous une solution amiable. À défaut, le litige est porté devant les juridictions camerounaises compétentes, sauf si la loi de votre pays de résidence vous permet de saisir les juridictions de votre domicile.',
      'Pour toute question sur LinguaKlar : contact@emichfer.org.',
    ] },
  ],
};

export const privacyDocument: LegalDocument = {
  kind: 'privacy',
  path: '/confidentialite',
  title: 'Politique de confidentialité',
  version: PRIVACY_VERSION,
  summary: 'Les données que LinguaKlar traite, pourquoi, qui les voit, combien de temps elles sont gardées et comment exercer vos droits.',
  sections: [
    { id: 'responsable', title: 'Responsable du traitement', blocks: [
      'Le responsable du traitement est Michel Eloka, éditeur de LinguaKlar (anciennement LinguaCap) à titre individuel, domicilié à Paris (75008), France. Pour toute question sur vos données ou pour exercer vos droits : contact@emichfer.org. Aucun délégué à la protection des données n’est désigné.',
    ] },
    { id: 'donnees', title: 'Données traitées', blocks: [
      { list: [
        'Compte : nom affiché, adresse e-mail vérifiée, numéro de téléphone mobile vérifié par SMS lorsque LinguaKlar vous le demande, rôle, langue apprise ou langues enseignées, photo et présentation facultatives. Le mot de passe est confié au service d’authentification : LinguaKlar ne le lit jamais. Si vous vous connectez avec Google, Google nous transmet votre nom, votre adresse e-mail et, le cas échéant, votre photo de profil.',
        'Inscription : rôle demandé, lien professionnel facultatif d’un professeur (et la présentation d’une demande plus ancienne), versions des textes acceptées et date d’acceptation, confirmation d’avoir au moins 15 ans. Élève de moins de 15 ans : la mention « moins de 15 ans » et la confirmation de l’accord d’un parent par la personne qui l’a invité, avec son auteur et sa date.',
        'Apprentissage : objectif, planning, séances, progression, réponses aux exercices, productions écrites et orales, résultats et corrections, carnet de mots et cartes de révision.',
        'Échanges : messages (avec leurs réactions, réponses et pièces jointes), messages de l’équipe LinguaKlar, groupes de discussion et leurs membres, questions sur le cours, signalements et notifications ; dans une école, messages du fil de l’école et messages privés entre élèves.',
        'École : école rejointe, rôle (professeur principal, professeur, élève), demandes d’adhésion, professeur référent dans l’école ; pour l’école elle-même, nom, présentation, logo, couleur et réglages. Camarades et classement : votre progression, vos points de la semaine et votre choix de ne pas figurer au classement et, sur votre profil vu par vos camarades, votre série de jours, vos séances faites, vos meilleurs scores aux jeux et le bilan de vos défis.',
        'Classes : classes dont vous êtes membre, leur niveau, leurs membres et leur conversation.',
        'Jeux : parties jouées, scores et meilleurs scores, défis lancés et reçus ; quiz en direct : pseudonyme, réponses et points d’une partie ; quiz LinguaKlar et parties rapides : places dans les salles d’attente, invitations reçues, réponses et temps d’une partie (qui peuvent être rejoués de façon anonyme).',
        'Rencontres en visio : dates, heures et durée, propositions, déplacements et annulations (avec leur motif facultatif), lien de visio donné par le professeur, présence et compte rendu de chaque rencontre.',
        'Professeurs : certificats de langue déposés (organisme, niveau, numéro, date ; le scan est effacé dès la décision) et, le cas échéant, exemption du certificat (niveau, motif, dates, auteurs, retrait).',
        'Préférences : langue des consignes, aides déjà vues, réglages des cartes ; présence dans l’application (dernière activité), pour n’envoyer une notification sur vos appareils que si vous n’êtes pas dans l’application.',
        'Journal des actions : l’auteur d’une action (professeur ou administrateur), sa date, son type et le compte concerné, sans le contenu des messages.',
        'Suiveur : confirmation d’être majeur et, si vous choisissez de l’envoyer, une pièce d’identité (passeport ou carte d’identité), le temps de sa vérification, puis seulement la mention « identité vérifiée » avec sa date et la personne qui l’a vérifiée.',
        'Analyse de l’utilisation : votre accord ou votre refus, avec sa date.',
        'Avis : vos avis sur LinguaKlar et ses fonctionnalités, vos notes des cours, modules, exercices et examens, les motifs choisis, votre réponse à la question « Recommanderiez-vous LinguaKlar ? », les réponses de l’équipe, l’adresse de l’écran d’où vous écrivez si vous choisissez de la joindre, et les invitations à noter déjà montrées (pour ne pas vous les reproposer).',
        'Données techniques : journaux des services (méthode, adresse de la page sans donnée personnelle, statut, durée), sans adresse IP enregistrée par LinguaKlar ; contexte joint à un signalement (version de l’application, taille d’écran, navigateur, système).',
      ] },
      'Lorsque vous signalez qu’un mot refusé dans un jeu existe (« Ce mot existe ? »), LinguaKlar conserve ce mot, la phrase de sens que vous ajoutez éventuellement, la partie concernée et la date, afin que l’équipe le relise. À la décision, le signalement est détaché de votre compte et la phrase de sens est effacée ; il est supprimé 90 jours plus tard. Un signalement en attente est supprimé au bout de 12 mois au plus, et à la suppression de votre compte. Un mot accepté rejoint le lexique des jeux sans aucun lien avec votre compte.',
    ] },
    { id: 'finalites', title: 'Pourquoi nous les traitons', blocks: [
      { list: [
        'fournir le service : compte, parcours, séances, corrections ;',
        'permettre le suivi par votre professeur et votre correcteur ;',
        'faire vivre les écoles et les classes : suivi partagé par les professeurs de l’école, camarades, classements, fil de l’école, conversations de classe et de groupe, messages entre élèves, jeux, défis et quiz en direct ;',
        'organiser les rencontres en visio facultatives entre l’élève et son professeur référent, envoyer des rappels la veille et 15 minutes avant, et suivre leur régularité ;',
        'garder la trace de qui a fait quoi (journal des actions des professeurs et des administrateurs), pour la transparence entre professeurs et la sécurité des élèves ;',
        'protéger les mineurs : suiveur obligatoire pour un élève de moins de 15 ans, vérification de l’identité d’un suiveur qui le souhaite ;',
        'protéger le service : vérification anti-robot à l’inscription, vérification de l’adresse e-mail et du numéro de téléphone, limites d’envoi, sécurité des comptes ;',
        'analyser l’utilisation du service par des statistiques et des indicateurs sans nom, si vous l’acceptez ;',
        'améliorer les cours et l’application à partir de vos avis et de vos notes, et vous répondre ;',
        'financer le service par des annonces Google affichées dans votre espace et sur les fiches gratuites ouvertes sans compte (voir « Publicités ») ;',
        'vous écrire quand c’est nécessaire : inscription validée ou refusée, suppression programmée ou effectuée.',
      ] },
      'Bases légales : l’exécution du contrat qui vous lie à LinguaKlar (compte, parcours, suivi, écoles, échanges, courriels de service) ; l’intérêt légitime de l’éditeur (sécurité du service, vérifications, journal des actions, protection des mineurs, amélioration du service à partir de vos avis) ; votre consentement pour l’analyse de votre utilisation, la vérification de votre pièce d’identité de suiveur, les annonces personnalisées et le lecteur YouTube, que vous pouvez retirer à tout moment.',
    ] },
    { id: 'destinataires', title: 'Qui y accède', blocks: [
      { list: [
        'vous-même ;',
        'votre professeur référent ou votre correcteur désigné, pour votre parcours, vos productions et vos messages ;',
        'dans une école : ses professeurs, pour votre suivi, vos productions et vos messages au professeur ; les autres membres de l’école, pour vos prénom, initiale du nom, photo, niveau visé, progression et points (sauf si vous vous retirez du classement) et pour vos messages dans le fil de l’école ;',
        'les membres de vos classes, pour les mêmes informations, vos scores et vos messages dans la conversation de la classe ; les membres de vos classes et de votre école voient aussi votre profil de camarade (série de jours, séances faites, meilleurs scores, bilan des défis avec eux, sans points ni rang si vous vous retirez du classement) ;',
        'les participants d’une conversation ou d’un groupe, pour vos messages, réactions et pièces jointes ;',
        'vos rencontres en visio : vous et votre professeur référent ; les professeurs de votre école et l’équipe LinguaKlar, en lecture ; le suiveur d’un élève de moins de 15 ans voit le nombre de rencontres, la date de la dernière et le dernier compte rendu ;',
        'vos suiveurs (un parent, par exemple), pour une synthèse de votre progression, quand vous les avez acceptés ou, pour un élève de moins de 15 ans, quand son professeur ou l’équipe les a rattachés ;',
        'la conversation « L’équipe LinguaKlar » : vous et l’administration de LinguaKlar, dont les membres voient lequel d’entre eux a écrit chaque message ;',
        'l’administration de LinguaKlar : elle seule voit votre adresse e-mail, votre numéro de téléphone, vos avis et la pièce d’identité d’un suiveur (le professeur qui vous a invité voit seulement l’adresse à laquelle il a envoyé son invitation) ; elle voit aussi le journal des actions et ne lit un message privé entre élèves que s’il lui est signalé ;',
        'nos prestataires techniques, pour notre compte seulement : Supabase (base de données, authentification, fichiers ; hébergement en Irlande), Google Cloud Run (services ; hébergement en Belgique), Cloudflare (relais du site et vérification anti-robot), Resend (courriels) et Twilio (codes de vérification envoyés par SMS) ; Google aussi, si vous choisissez de vous connecter avec votre compte Google.',
      ] },
      'Certains de ces prestataires peuvent traiter des données hors de l’Union européenne, notamment aux États-Unis. Ces transferts sont encadrés par les clauses contractuelles types de la Commission européenne ou par le cadre de protection des données entre l’Union européenne et les États-Unis.',
      'Vos données ne sont pas vendues. LinguaKlar ne transmet à Google ni votre nom, ni votre adresse, ni votre travail : les annonces sont choisies par Google à partir de la page affichée et de votre navigateur (voir « Publicités »).',
    ] },
    { id: 'durees', title: 'Durées de conservation', blocks: [
      { list: [
        'compte : tant qu’il existe, puis effacement à votre demande ou à celle de l’administration ;',
        'demande d’inscription dont l’adresse n’est pas confirmée : expirée après 7 jours, effacée 30 jours plus tard ; demande refusée ou retirée : effacée aussitôt ;',
        'notifications : 90 jours ; journal des révisions de cartes : 12 mois ; journal des courriels envoyés (sans leur contenu) : 90 jours ;',
        'sauvegardes : 30 jours ; un compte effacé en disparaît au plus tard 30 jours après son effacement ;',
        'avis et notes : tant que votre compte existe (voir ci-dessous pour un compte supprimé) ;',
        'journal des actions : 12 mois ;',
        'pièce d’identité d’un suiveur : effacée dès la décision de l’administration, au plus tard 30 jours après son envoi ; la mention « identité vérifiée », sa date et son auteur restent tant que le compte existe ;',
        'compte d’un élève de moins de 15 ans sans suiveur : supprimé 30 jours après son ouverture ;',
        'rencontres en visio et comptes rendus : tant que le compte de l’élève existe ; si le compte du professeur est supprimé, les rencontres à venir sont effacées et les comptes rendus passés restent pour l’élève ;',
        'salles d’attente des parties rapides et invitations aux jeux : 7 jours ; parties et résultats des quiz : 12 mois ;',
        'journaux techniques des services : 30 jours au plus.',
      ] },
    ] },
    { id: 'suppression', title: 'Ce que devient votre compte supprimé', blocks: [
      'Sont effacés : votre profil (nom, adresse, téléphone, photo, présentation), votre compte d’authentification, vos messages et vos questions, vos messages dans le fil de votre école et vos messages privés à d’autres élèves, vos réponses, vos textes et vos enregistrements, votre carnet de mots, vos cartes, les fichiers que vous avez déposés, ainsi que le texte de vos avis, les motifs choisis, les réponses de l’équipe et les invitations à noter déjà montrées.',
      'Sont aussi effacés : vos messages et pièces jointes dans les groupes, vos parties, scores et défis, vos réponses aux quiz en direct, vos places dans les salles de parties rapides et vos invitations ; un parcours de partie déjà rejoué n’est plus relié à votre compte. Les ressources et les quiz que vous avez partagés avec votre école y restent, sans votre nom.',
      'Restent, sans lien avec vous : les chiffres (séances faites, scores, notes données aux contenus, dates), rattachés à un identifiant qui ne renvoie plus à personne. Un signalement garde son texte, qui décrit un contenu, mais plus son auteur. Dans le journal des actions, votre nom est remplacé par « Compte supprimé ». Le logo d’une école reste à l’école.',
    ] },
    { id: 'droits', title: 'Vos droits', blocks: [
      { list: [
        'accès et portabilité : « Mon profil › Sécurité › Télécharger mes données » produit un document JSON de vos données ;',
        'rectification : « Mon profil » ;',
        'retrait de votre accord à l’analyse de votre utilisation, et retrait du classement de votre école : « Mon profil › Préférences » ;',
        'effacement : « Mon profil › Sécurité › Supprimer mon compte » ;',
        'limitation, opposition et toute autre demande : écrivez à contact@emichfer.org, nous répondons dans un délai d’un mois ;',
        'réclamation auprès de la Commission nationale de l’informatique et des libertés (CNIL) ou de l’autorité de protection des données de votre pays.',
      ] },
    ] },
    { id: 'mineurs', title: 'Mineurs', blocks: [
      'L’inscription publique est réservée aux personnes d’au moins 15 ans. Un élève plus jeune ne rejoint LinguaKlar que sur l’invitation d’un professeur ou de l’équipe, qui confirme avoir l’accord écrit d’un parent ou du représentant légal ; cette confirmation est gardée avec son auteur et sa date.',
      'Le parent ou le représentant légal exerce les droits de l’enfant (accès, correction, suppression du compte) en écrivant à contact@emichfer.org. Aucune annonce personnalisée n’est montrée à un élève de moins de 15 ans.',
      'Un élève de moins de 15 ans doit être suivi par un parent ou un tuteur qui a accepté ce lien dans les 30 jours suivant l’ouverture de son compte ; sans suiveur au bout de ce délai, son compte est supprimé avec ses données, après des rappels à l’élève, à son professeur et au parent invité. Dans une école, il voit ses camarades et le fil de l’école ; comme les autres élèves, il échange par messages privés, dans les groupes et dans la conversation de sa classe, et participe aux classements, aux défis et aux quiz en direct. Chaque message peut être signalé à l’équipe ; son suiveur reçoit, comme aujourd’hui, une synthèse de sa progression (jamais ses messages).',
    ] },
    { id: 'publicites', title: 'Publicités', blocks: [
      'Votre espace affiche des annonces Google AdSense à quelques emplacements (accueil, bibliothèque, résultats, fin des cartes), jamais pendant un cours, un exercice, un examen ni une vidéo du Ciné-club. Les fiches gratuites « Apprendre l’allemand » en montrent une, discrète, aux visiteurs qui ne sont pas connectés. L’administration peut couper les annonces d’un compte ou d’un emplacement.',
      'Google peut déposer des cookies et lire des identifiants de votre navigateur pour choisir, limiter et mesurer les annonces ; il agit alors comme responsable de ses propres traitements, décrits dans ses règles de confidentialité. En Europe, au Royaume-Uni et en Suisse, votre choix vous est demandé à votre arrivée : sans votre accord, les annonces ne sont pas personnalisées. Vous pouvez aussi régler les annonces dans les paramètres de votre compte Google.',
      'Pour un élève de moins de 15 ans, les annonces sont demandées avec le traitement des enfants : jamais d’annonce personnalisée.',
    ] },
    { id: 'stockage', title: 'Cookies et stockage dans le navigateur', blocks: [
      'LinguaKlar lui-même n’utilise aucun traceur publicitaire ; les annonces de Google en déposent (voir « Publicités »). Le navigateur garde votre session de connexion et quelques préférences d’affichage. La vérification anti-robot de l’inscription est fournie par Cloudflare Turnstile : elle examine des informations techniques sur votre navigateur et votre appareil, dont l’adresse IP, pour distinguer une personne d’un robot, et Cloudflare s’engage à ne pas s’en servir pour de la publicité. Les vidéos du Ciné-club passent par le lecteur YouTube sans cookie, chargé seulement après votre accord.',
      'Le choix « Plus tard » de l’invitation aux rencontres en visio est gardé sept jours sur l’appareil.',
    ] },
    { id: 'securite', title: 'Sécurité', blocks: [
      'Les échanges sont chiffrés (HTTPS), chaque rôle n’accède qu’à ce dont il a besoin, les fichiers privés ne sont servis que par des adresses temporaires et les mots de passe ne sont jamais lus par LinguaKlar.',
    ] },
    { id: 'modification', title: 'Modification de cette politique', blocks: [
      'Chaque version est datée. Une nouvelle version vous est présentée à votre connexion suivante.',
    ] },
  ],
};

export const legalDocuments = { terms: termsDocument, privacy: privacyDocument } as const;

/** « décembre 2026 » pour la version « 2026-12 ». */
export function versionLabel(version: string) {
  const [year, month, day] = version.split('-').map(Number);
  if (!year || !month) return version;
  if (day) {
    return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(year, month - 1, day));
  }
  return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(year, month - 1, 1));
}
