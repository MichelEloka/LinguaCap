# LinguaKlar — Backlog produit (après le MVP)

Ce backlog prolonge le [backlog du MVP](PLAN_FONCTIONNALITES.md). Il rassemble les idées et observations notées depuis le 20 novembre 2026, précisées avec le responsable produit. Elles sont classées **par priorité** puis **par complexité**.

Règle de priorité fixée par le responsable produit : **l’interface passe avant tout, puis les correctifs, puis les fonctionnalités.**

**Périmètre du MVP** (décision du responsable produit, 9 décembre 2026) : le MVP s’arrête à **EVO-023** (fiches numérotées
jusqu’à EVO-023). Il est **en production depuis le 10 décembre 2026**, contenus compris (V4 A1 et A2, B1, B2, Ciné-club,
espace exercices, examens de passage et examens blancs). Hors MVP : la monétisation (EVO-024), EVO-050 (après la monétisation),
EVO-025 à 032 et EVO-052 à 054.

## Légende

**Priorité**

| Code | Sens |
|---|---|
| **P0** | Interface : prioritaire sur tout le reste. |
| **P1** | Correctifs : défauts constatés sur l’application en ligne. |
| **P2** | Fonctionnalités prioritaires : pédagogie, échanges, administration. |
| **P3** | Avant l’ouverture publique : examens, monétisation, contenus, ouverture. |
| **P4** | Croissance : classements, écoles, défis. |

**Complexité**

| Code | Périmètre type |
|---|---|
| **S** | Un écran ou une règle, sans nouvelle table. |
| **M** | Un service et ses écrans, une ou deux tables. |
| **L** | Plusieurs services, ou production de contenus importante. |
| **XL** | Nouveau domaine (paiement, reconnaissance vocale, écoles, temps réel) ou très gros volume de contenus. |

## Vue d’ensemble (éléments à traiter)

✅ livré : en production. ✅ fait, à déployer : terminé et vérifié sur `develop`, en attente du déploiement. (en cours) : en cours de réalisation. ◐ en partie / base : une partie existe déjà dans l’application (audit du code du 24 novembre 2026) ; il reste ce que décrit la fiche au-delà de cette base.

| ID | Élément | Priorité | Complexité | Dépend de |
|---|---|---|---|---|
| EVO-033 | Accueil du professeur repensé : questions qui s’adaptent | P0 · ✅ livré | M | — |
| EVO-034 | Animation signature : le « L » du logo parcourt le chemin des questions | P0 · ✅ livré | M | EVO-033, EVO-035 |
| EVO-059 | Nouvelle identité visuelle « Cahier » : toutes les pages et tous les composants redessinés (ordinateur et responsive) | P0 · ✅ livré | L | — |
| EVO-061 | Interface mobile d’application : barres du haut et du bas, feuilles, écrans de travail en plein écran | P0 · ✅ livré | M | EVO-059 |
| EVO-062 | Rappels automatiques dans les notifications : séance du jour, bilans, cartes du soir, point du jour du personnel | P0 · ✅ livré | M | EVO-011 |
| EVO-063 | Notifications push sur l’appareil (téléphone, ordinateur, application Android) | P0 · ✅ livré | M | EVO-062 |
| EVO-064 | Rappels et alertes complétés : relances d’inactivité, accueil, fin de pause, message non lu, bilan du lundi, contrat, élève en alerte, fiche d’annuaire, point du jour enrichi | P0 · ✅ livré | M | EVO-062 |
| EVO-065 | Temps réel sur la plateforme : écrans tenus à jour sans rechargement, une seule mémoire dans le navigateur, plus de bouton « Actualiser » sur téléphone et tablette | P0 · ✅ livré | L | EVO-061 |
| EVO-066 | Série de jours prévus tenus d’affilée avec flammes, félicitations et confettis aux paliers | P0 · ✅ livré | M | EVO-065 |
| EVO-067 | Mode hors ligne : l’application reste utilisable sans réseau et tout se synchronise au retour d’internet | P0 · ✅ livré | L | EVO-065 |
| EVO-068 | Quatre nouveaux jeux de cartes au choix dans « Mes cartes » : Paires, Écrire le mot, Écoute, Contre-la-montre | P0 · ✅ livré | M | EVO-047 |
| EVO-069 | Supra administrateur unique et transférable, chef administrateur facultatif, droits fins sur toutes les actions | P0 · ✅ livré | L | — |
| EVO-070 | Anglais comme langue maternelle : interface et traduction des mots, choisie à l’accueil, modifiable à tout moment | P0 · ✅ livré | L | — |
| EVO-071 | Supprimer son compte et ses données, ou seulement le désactiver | P0 · ✅ livré | M | EVO-069 |
| EVO-072 | Un élève peut quitter son professeur, et un professeur son élève | P0 · ✅ livré | M | — |
| EVO-073 | Annuaire : nombre d’élèves suivis, avis des élèves et moyenne des étoiles du professeur | P0 · ✅ livré | M | EVO-074 |
| EVO-074 | Avis et note sur cinq étoiles des élèves sur leur professeur, à tout moment ; le professeur peut les demander | P0 · ✅ livré | M | — |
| EVO-075 | Mode sombre | P0 · ✅ livré | M | EVO-059 |
| EVO-076 | Interface d’application sur téléphone et tablette : cours, accueil et toutes les pages sans blocs de site | P0 · ✅ livré | L | EVO-061 |
| EVO-077 | Pas de page vitrine sur téléphone, tablette ni application : directement la connexion | P0 · ✅ livré | S | EVO-061 |
| EVO-078 | Notifications push immédiates à toute heure pour tout ce qui est notifiable, et demande des autorisations de l’appareil | P0 · ✅ livré | M | EVO-063 |
| EVO-079 | Déverrouillage par empreinte digitale (ordinateur et mobile) après 30 minutes sans utilisation | P0 · ✅ livré | M | — |
| EVO-080 | Temps réel partout : tout écran qui affiche une donnée se met à jour sans rechargement | P0 · ✅ livré | L | EVO-065 |
| EVO-081 | Mention « En ligne » pour les contacts qui ont LinguaKlar ouvert | P0 · ✅ livré | M | EVO-065 |
| EVO-082 | Micro des exercices oraux : l’élève est compris du premier coup, prononciation approchée comprise | P0 · ✅ livré | L | EVO-056 |
| EVO-083 | Ciné-club : la vidéo se pilote par la barre de LinguaKlar (lecture, pause, avancer, reculer, vitesse, sous-titres, son) | P0 · ✅ livré | M | EVO-055 |
| EVO-084 | Page vitrine : absente de l’application installée seulement, toujours ouverte dans le navigateur, même sur téléphone | P0 · ✅ livré | S | EVO-077 |
| EVO-085 | Publicités Google AdSense intégrées à la plateforme, réglables pour toute la plateforme, par emplacement et par compte (droit « Régler les publicités ») | P0 · ✅ livré | L | — |
| EVO-086 | Textes juridiques acceptés par tout compte, invité compris, avant d’utiliser LinguaKlar | P0 · ✅ livré | S | EVO-016 |
| EVO-087 | Ciné-club conforme aux règles de YouTube : barre collée sous l’image, discrète pendant la lecture, lien « Regarder sur YouTube » | P0 · ✅ livré | S | EVO-083 |
| EVO-088 | Fiches gratuites « Apprendre l’allemand » ouvertes à tous, avec exercice d’essai ; robots.txt, plan du site et pages introuvables non indexées | P0 · ✅ livré | M | EVO-085 |
| EVO-089 | Textes juridiques complétés et validés, inscription publique ouverte ; accord d’un parent confirmé pour un élève de moins de 15 ans | P0 · ✅ livré | M | EVO-086 |
| EVO-090 | Fiches gratuites : encadré « avant-goût » vers l’inscription et la connexion, annonce discrète pour les visiteurs (emplacement « Fiches gratuites ») | P0 · ✅ livré | S | EVO-088 |
| EVO-091 | Avis et notes : chaque utilisateur donne son avis et note cours, modules, exercices et examens ; indicateurs, alertes et réponses pour l’administration | P0 · ✅ livré | L | — |
| EVO-092 | Ouverture des inscriptions des élèves et des professeurs réglée par l’administration (droit délégable « Ouvrir ou fermer les inscriptions ») | P0 · ✅ livré | S | EVO-089 |
| EVO-095 | Accès immédiat à l’inscription, réglé en un clic par l’administration (droit délégable « Régler l’accès immédiat ») ; la demande reste à examiner | P0 · ✅ livré | M | EVO-092 |
| EVO-096 | Téléphone vérifié par SMS (Twilio Verify), visible de l’administration seule ; exigible par le supra ou le chef administrateur | P0 · ✅ livré | M | EVO-095 |
| EVO-097 | Inscription et connexion avec Google pour les élèves et les professeurs ; inscription terminée après Google | P0 · ✅ livré | M | EVO-095 |
| EVO-098 | Écoles : licence facultative, professeur principal, professeurs qui rejoignent ou quittent, élèves par demande ou code, couleur et logo de l’école à la place du vert | P0 · ✅ livré | L | EVO-029 |
| EVO-099 | Journal : traçabilité de toutes les actions des professeurs et de l’administration (sauf le supra), gardé 12 mois | P0 · ✅ livré | M | EVO-098 |
| EVO-100 | Camarades d’école : les élèves se voient, voient leur progression et s’écrivent ; fil de l’école | P0 · ✅ livré | M | EVO-098 |
| EVO-101 | Classement par niveau visé (B1, B2…) ; accord facultatif à l’analyse d’utilisation ; textes juridiques 2026-12-16 | P0 · ✅ livré | M | EVO-098 |
| EVO-102 | Élèves de moins de 15 ans : suiveur accepté sous 30 jours, sinon suppression complète ; pièce d’identité du suiveur vérifiée par l’administration ; rappels | P0 · ✅ livré | L | EVO-089 |
| EVO-103 | Élèves rattachés à l’école de leur professeur (demandes reçues et futures comprises), avertissement avant de rejoindre ; départ du professeur : élèves gardés par l’école ; départ de l’élève par la fin d’accompagnement | P0 · ✅ livré | M | EVO-098 |
| EVO-104 | Le principal invite des professeurs par e-mail : compte ouvert directement dans l’école, ou invitation acceptée par un professeur déjà inscrit ; retrait d’un membre par l’administration | P0 · ✅ livré | M | EVO-098 |
| EVO-105 | Annuaire : nom et logo de l’école du professeur, retrait de la recherche par le professeur, élève prévenu qu’il rejoint l’école ; école visible ou non dans la recherche | P0 · ✅ livré | S | EVO-023 |
| EVO-106 | Avis et rappels des écoles (rattachement, invitations de professeurs, départs, demandes en attente) | P0 · ✅ livré | S | EVO-103 |
| EVO-107 | Référencement Google : pages publiques prérendues, titres, descriptions, données structurées, plan du site, pages de destination | P0 · ✅ livré | M | EVO-088 |
| EVO-112 | Nouveau nom : LinguaCap devient LinguaKlar (textes, logo, courriels, application Android, contenus, textes juridiques) | P0 · ✅ livré | S | — |
| EVO-108 | Certificat LinguaKlar délivré à la réussite de l’examen de passage (A1 à B2) : code vérifiable par tous, page publique, QR code, impression, PDF et image ; retrait par l’administration | P0 · ✅ livré | L | EVO-020 |
| EVO-109 | Professeurs certifiés : certificat de niveau B1 au moins, niveaux enseignés strictement inférieurs, correction indépendante des examens de passage | P0 · ✅ livré | L | EVO-108 |
| EVO-110 | Certificats externes (Goethe, telc, ÖSD, TestDaF, DSH) déposés et vérifiés par l’administration ; 30 jours et rappels pour les professeurs déjà inscrits | P0 · ✅ livré | M | EVO-109 |
| EVO-111 | « Devenir professeur » : élève majeur certifié LinguaKlar B1 ou plus, demande validée par l’administration | P0 · ✅ livré | S | EVO-108 |
| EVO-113 | Nouveau domaine linguaklar.emichfer.org ; l’ancien redirige ses pages, garde l’API et retire son service worker | P0 · ✅ livré | S | EVO-112 |
| EVO-114 | Micro : l’élève est entendu sans parler fort (capture du micro par l’application, voix faible amplifiée) dans tous les exercices oraux | P0 · ✅ livré | M | EVO-082 |
| EVO-115 | Installer l’appli sur ordinateur : proposée aussi sur PC et Mac (Chrome, Edge, Safari) | P0 · ✅ livré | S | EVO-076 |
| EVO-116 | Bande de gauche repliée (ordinateur) : miniature du logo de l’école ; défaut de style du logo corrigé | P0 · ✅ livré | S | EVO-098 |
| EVO-117 | Invitation d’une école à son image : logo de l’école « avec LinguaKlar », thème de l’école (LinguaKlar par défaut) | P0 · ✅ livré | S | EVO-104 |
| EVO-118 | Contrat terminé : un nouveau contrat est proposé à l’élève | P0 · ✅ livré | S | EVO-054 |
| EVO-119 | Aide contextuelle de temps en temps : où trouver une fonctionnalité ; « Revoir plus tard », « Je maîtrise déjà » | P0 · ✅ livré | M | — |
| EVO-120 | Classes du professeur et de l’école (par niveau visé ou par niveau atteint) : élèves qui se voient, discutent et suivent leurs progrès ; toute l’école se voit | P0 · ✅ livré | L | EVO-098 |
| EVO-121 | Jeux : scores, classements, meilleurs scores et défis en différé, en classe et dans toute l’école | P0 · ✅ livré | L | EVO-120 |
| EVO-122 | Quiz en direct façon Kahoot : créé par LinguaKlar depuis les cours ou par le professeur, code de partie | P0 · ✅ livré | L | EVO-120 |
| EVO-123 | Nouveaux jeux de mémoire : Paires, Der/die/das chrono, Mot mystère du jour, Phrase en désordre | P0 · ✅ livré | M | EVO-121 |
| EVO-124 | Cartes : réglages personnels (durée…) et mémorisation plus intelligente | P0 · ✅ livré | M | EVO-067 |
| EVO-125 | Mise à jour de l’appli annoncée avec son numéro de version | P0 · ✅ livré | S | — |
| EVO-126 | Ressources et modifications de cours partagées entre les professeurs d’une école | P0 · ✅ livré | M | EVO-098 |
| EVO-127 | Avis facultatifs : fin de module, fin de séance ou de jeu (une fois par jour au plus), première utilisation d’une fonctionnalité | P0 · ✅ livré | S | EVO-091 |
| EVO-128 | Consignes des exercices en allemand avec « Traduire » ; langue choisie au début de chaque cours (A1 en français, A2 et plus en allemand par défaut) | P0 · ✅ livré | L | — |
| EVO-129 | Messagerie : « en train d’écrire », émojis, réponse à un message, groupes, fichiers | P0 · ✅ livré | L | EVO-022 |
| EVO-130 | Statistiques et performances de l’élève (temps de travail, réussite, progression) | P0 · ✅ livré | M | — |
| EVO-131 | Correctif : numéros des séances qui repartent de 36 après une replanification | P0 · ✅ livré | S | — |
| EVO-132 | « Tirer pour actualiser » dans le navigateur ; bloqué seulement dans l’appli installée | P0 · ✅ livré | S | EVO-076 |
| EVO-133 | Tests : l’administration voit qui a marqué quoi | P0 · ✅ livré | S | EVO-087 |
| EVO-134 | Comptes invités (élèves invités par un professeur ou une école, professeurs d’école, suiveurs, testeurs) validés par l’administration | P0 · ✅ livré | M | EVO-092 |
| EVO-135 | Avis et rappels envoyés aussi en notification push quand l’utilisateur n’est pas connecté | P0 · ✅ livré | M | EVO-078 |
| EVO-136 | Nom définitif : LinguaKlar (« klar » : clair) au lieu de « LinguaKlar » ; domaine linguaklar.emichfer.org ; logo « Klar » ; textes juridiques du 22/12/2026 | P0 · ✅ livré | S | EVO-112 |
| EVO-137 | Rencontres en ligne prof-élève : première rencontre proposée après le contrat, fréquence (chaque semaine recommandé), lien de visio du professeur, rappels, présence et compte rendu | P0 · ✅ livré | M | EVO-054 |
| EVO-138 | Tout ce qui s’affiche dans l’appli arrive aussi en notification push hors connexion : messages de groupe, tous les « À traiter », début d’un quiz en direct… | P0 · ✅ livré | M | EVO-135 |
| EVO-139 | Mise à jour annoncée avec ses nouveautés (selon le profil) et page « Nouveautés » | P0 · ✅ livré | S | EVO-125 |
| EVO-140 | Quiz « LinguaKlar » : créés par l’administration ou automatiquement (lundi, mercredi, vendredi à 19 h, un par niveau), invitation dans l’appli et en push, rejouables 7 jours | P0 · ✅ livré | M | EVO-122, EVO-138 |
| EVO-141 | Partie rapide par matchmaking (2 à 4 élèves du même niveau) ; invitations progressives aux connectés puis en push (2 par jour au plus, pas de 21 h à 8 h) ; parcours enregistré d’un vrai joueur après 2 minutes | P0 · ✅ livré | M | EVO-122, EVO-138 |
| EVO-142 | Exemption du certificat d’un professeur par un administrateur (droit délégable par le chef et le supra, niveau maximal choisi, motif, retirable) ; « Professeur en attente de certificat » visible des élèves, avis au rattachement et à l’obtention du titre | P0 · ✅ livré | M | EVO-108 à EVO-111 |
| EVO-143 | Rappel permanent au professeur : élèves sans rencontre en visio prévue dans les 7 jours (bandeau non fermable sur l’accueil, bouton « Programmer »), avis chaque semaine | P0 · ✅ livré | S | EVO-137 |
| EVO-144 | Messages de l’équipe LinguaKlar à n’importe quel utilisateur (élève, professeur, suiveur, école) : l’utilisateur lit « L’équipe LinguaKlar », l’équipe voit le nom de l’administrateur auteur, sauf le supra ; droit délégable « Écrire aux utilisateurs » (`messages.team`, donné ou retiré par le chef et le supra) | P0 · ✅ fait, à déployer | M | EVO-129 |
| EVO-145 | Page des conversations en 3 onglets (Personnes, Groupes, École) avec messages entre élèves et fil de l’école ; « … est en train d’écrire » sur l’aperçu ; corrections d’affichage des conversations | P0 · ✅ fait, à déployer | M | EVO-129, EVO-120 |
| EVO-146 | Notifications visibles dans l’appli (vignettes discrètes, cloche animée, rien pendant séance, exercice, examen ou partie) ; inventaire complet : avis et notification sur l’appareil pour chaque événement ; règle pour toute nouvelle fonctionnalité | P0 · ✅ fait, à déployer | M | EVO-138 |
| EVO-147 | Interfaces des jeux retravaillées (Paires à grandes cartes, tous les jeux, quiz en direct, parties rapides, quiz LinguaKlar) | P0 · ✅ fait, à déployer | M | EVO-121 à EVO-123, EVO-140, EVO-141 |
| EVO-148 | Formulaires soignés sur toute l’application : champs, listes, cases, interrupteurs, dates, fichiers, aides et erreurs | P0 · ✅ fait, à déployer | M | EVO-059 |
| EVO-149 | Inscription sans question en double : langue(s) et présentation demandées une seule fois, à la construction du profil ; lien professionnel facultatif pour un professeur ; compte en attente de validation : bandeau permanent « à valider par l’équipe LinguaKlar, supprimé sinon » | P0 · ✅ fait, à déployer | S | EVO-092, EVO-134 |
| EVO-150 | Reprise de l’UX et du design des interfaces ajoutées depuis la dernière refonte (écoles, classes, certificats, nouveautés, avis, administration, testeurs…) | P0 · ✅ fait, à déployer | L | EVO-059, EVO-061 |
| EVO-151 | Profil d’un camarade avec ses statistiques ; défi depuis son profil, en différé (tout jeu) ou en direct (partie rapide privée à deux, 2 minutes pour accepter), camarade notifié | P0 · ✅ fait, à déployer | M | EVO-121, EVO-141 |
| EVO-152 | « Statistiques » et « Mes résultats » regroupés en une page dans l’espace élève | P0 · ✅ fait, à déployer | S | — |
| EVO-153 | Calendrier façon agenda (jour, semaine, mois) : planning, rencontres en visio, quiz LinguaKlar, défis, examens blancs | P0 · ✅ fait, à déployer | M | EVO-137, EVO-140 |
| EVO-154 | Tous les jeux en direct : partie rapide par jeu (matchmaking de 2 à 4 élèves du même niveau, invitations progressives, parcours enregistré) et défi en direct d’un camarade sur n’importe quel jeu (2 minutes pour accepter), progression des adversaires en temps réel (a répondu, temps de réponse, plus rapide, classement qui bouge, podium) ; jeux de « Mes cartes » regroupés dans « Jeux », eux aussi en solo, en différé et en direct | P0 · ✅ fait, à déployer | L | EVO-141, EVO-151, EVO-068 |
| EVO-155 | Longueur des quiz au choix : court (5 questions), normal (10) ou long (20), choisie par le lanceur d’une partie rapide ou d’un défi (visible avant d’accepter) et en solo ; quiz LinguaKlar des trois soirs à la longueur fixée par l’équipe | P0 · ✅ fait, à déployer | S | EVO-141, EVO-154 |
| EVO-156 | Banques de quiz LinguaKlar par niveau, versionnées comme les cours (brouillon, version publiée, historique) : import avec l’outil des cours, éditeur dans l’administration, API d’import ; les quiz automatiques puisent dans la version publiée du niveau | P0 · ✅ fait, à déployer | L | EVO-140 |
| EVO-157 | Jeux construits automatiquement à partir des cours publiés du niveau (vocabulaire, genres, pluriels, verbes, phrases) | P0 · ✅ fait, à déployer | M | EVO-121, EVO-123 |
| EVO-158 | Famille de jeux « Classements » : genre avancé (variante de Der, die, das chrono, terminaisons et noms composés, règle expliquée), pluriels, prépositions et cas, verbes (séparables, haben ou sein, forts ou faibles) | P0 · ✅ fait, à déployer | M | EVO-123, EVO-157 |
| EVO-159 | Jeux de grille : « Stadt, Land, Fluss » (lettre tirée, un mot par colonne) et tableaux à compléter (déclinaisons, conjugaisons), et autres jeux du même type | P0 · ✅ fait, à déployer | M | EVO-157 |
| EVO-160 | Jeux de lettres : trouver les mots possibles à partir d’une liste de lettres en temps limité, et variantes (mot le plus long, anagrammes…) ; lexique LinguaKlar original par niveau (mots des cours, complétés par l’équipe, signalement « ce mot existe ») | P0 · ✅ fait, à déployer | M | EVO-157 |
| EVO-161 | « Défi LinguaKlar du jour » : chaque jour à 17 h, par niveau, un jeu ou un quiz court tiré au hasard des cours, exercices et vocabulaire du niveau, ouvert 24 h, classement du niveau, avis et notification ; envois de l’administration (niveaux, jeu ou quiz ou au hasard, longueur, ouverture, durée de 1 h à 7 jours, aperçu, questions retirables ; droit « Quiz LinguaKlar » élargi aux jeux) | P0 · ✅ fait, à déployer | M | EVO-140, EVO-156, EVO-157 |
| EVO-035 | Accueil et espace élève : interface du même niveau d’exigence | P0 · ✅ livré | M | — |
| EVO-036 | Drapeaux dans le choix des langues | P0 · ✅ livré | S | — |
| EVO-037 | Réponses d’accueil des professeurs visibles par l’administration et dans les statistiques | P0 · ✅ livré | S | EVO-033 |
| EVO-038 | Débutant déclaré : parcours adapté d’office, sans diagnostic | P1 · ✅ livré | S | — |
| EVO-039 | Parcours d’un élève invisible côté professeur | P1 · ✅ livré | M | — |
| EVO-040 | Voix de synthèse A1 ralenties | P1 · ✅ livré | M | — |
| EVO-041 | Organisation des cours rendue cohérente | P1 · ✅ livré | L | — |
| EVO-042 | Fiabiliser la mise en pause dans le suivi | P1 · ✅ livré | S | — |
| EVO-060 | Invitations bloquées par la limite d’e-mails de Supabase | P1 · ✅ livré | S | — |
| EVO-093 | Textes juridiques recouverts par l’accueil plein écran d’un nouveau compte | P1 · ✅ livré | S | EVO-086 |
| EVO-094 | E-mail d’inscription jamais reçu pour une adresse déjà connue ou une demande non confirmée | P1 · ✅ livré | S | EVO-016 |
| EVO-043 | Validation de la prononciation et de la répétition à voix haute | P2 · ✅ livré | XL | — |
| EVO-044 | Corrigé détaillé après un exercice (juste, faux, pourquoi) | P2 · ✅ livré | L | — |
| EVO-045 | Espace exercices par niveau et par type | P2 · ✅ livré | M | — |
| EVO-046 | Alphabet et phonétique pour les débutants totaux | P2 · ✅ livré | M | EVO-043 |
| EVO-047 | Cartes de révision des mots déjà appris | P2 · ✅ livré | L | EVO-055 |
| EVO-011 | Centre de notifications | P2 · ✅ livré | M | — |
| EVO-012 | Messagerie dans les deux sens | P2 · ✅ livré | M | — |
| EVO-013 | Questions sur un élément du cours | P2 · ✅ livré | M | EVO-011, EVO-012 |
| EVO-014 | Le professeur modifie, complète ou propose une séance à tout moment | P2 · ✅ livré | L | — |
| EVO-015 | Profil modifiable | P2 · ✅ livré | S | — |
| EVO-048 | Signalement d’un contenu (bogue, erreur, contenu inapproprié) | P2 · ✅ livré | M | — |
| EVO-049 | Suppression d’un compte | P2 · ✅ livré | M | — |
| EVO-050 | Comptes gratuits avec avis obligatoire, avis facultatif pour les autres | P2 · reporté après la monétisation (hors MVP) | M | EVO-024 |
| EVO-016 | Inscription publique validée par l’administration | P2 · ✅ livré | M | EVO-036, EVO-033 |
| EVO-017 | Examens de passage de niveau exigeants, en plusieurs variantes | P2 · ✅ livré | XL | — |
| EVO-051 | Cours B1 et B2 complets, niveaux dynamiques | P3 · ✅ livré | XL | EVO-041 |
| EVO-052 | Le professeur construit ses cours | P3 · ◐ en partie : ajout de modules et d’activités, rythme, avenant | XL | EVO-033, EVO-014 |
| EVO-053 | Ressources classées par niveau | P3 · ◐ en partie : bibliothèque et Ciné-club par niveau | S | — |
| EVO-054 | Clés API : automatisation de l’administration et services tiers | P3 | L | — |
| EVO-055 | Ciné-club : s’entraîner avec un film (Nicos Weg) et carnet de mots | P2 · ✅ livré | L | EVO-051 |
| EVO-056 | Écoute suivie (surbrillance, réécoute au clic) et prononciation vérifiée dans les cours | P2 · ✅ livré | L | EVO-043, EVO-046 |
| EVO-018 | Séries d’examens blancs d’entraînement | P3 · ✅ livré | L | EVO-017 |
| EVO-019 | Équivalences avec les certificats connus | P3 · ✅ livré | S | — |
| EVO-020 | Préparation aux certificats au format réel | P3 · ✅ livré | XL | EVO-017, EVO-018 |
| EVO-021 | Objectif « obtenir un certificat » | P3 · ✅ livré | M | EVO-020 |
| EVO-022 | Suiveur d’un élève (parent, tuteur) | P3 · ✅ livré | M | EVO-015 |
| EVO-023 | Annuaire des professeurs et demande de suivi | P3 · ✅ livré | L | EVO-033, EVO-015 |
| EVO-024 | Abonnements et paiement | P3 | XL | EVO-016, EVO-023 |
| EVO-025 | Classes d’un professeur | P3 | M | — |
| EVO-026 | Mini-jeux d’apprentissage | P3 | L | EVO-047 |
| EVO-031 | Ouvrir une deuxième langue | P3 · ◐ en partie : langues « Bientôt », drapeaux, niveaux et test par langue, niveaux dynamiques | M | — |
| EVO-032 | Calibrer le test de niveau et les seuils de difficulté | P3 · attend les données du pilote | S | — |
| EVO-057 | Application mobile installable (Android et iPhone) ; Google Play plus tard | P3 · ✅ livré : installation depuis le navigateur ; publication Google Play reportée | M | EVO-016 |
| EVO-058 | Testeurs et comptes de test : recette de toutes les fonctionnalités, avis sur les modules, retours à l’administration | P3 · ✅ livré | L | EVO-048 |
| EVO-027 | Classement périodique entre classes | P4 | M | EVO-025, EVO-026 |
| EVO-028 | Défis entre élèves, en direct et en différé | P4 | XL | EVO-026 |
| EVO-029 | Écoles : directeur, professeurs, marque de l’école | P4 | XL | EVO-024, EVO-025 |
| EVO-030 | Compétitions entre élèves d’une école | P4 | M | EVO-027, EVO-029 |

## P0 · Interface (prioritaire sur tout) — livré le 23 novembre 2026

- ✅ **EVO-033 Accueil du professeur repensé.** Les questions suivantes dépendent des réponses précédentes. L’ordre :
  1. Langues enseignées.
  2. **« Êtes-vous à l’écoute de nouveaux élèves sur LinguaKlar, ou avez-vous déjà les vôtres ? »** Cette question vient avant la carte de présentation et la demande de se présenter.
     - S’il a déjà ses élèves, on ne lui parle pas de l’annuaire et on va droit aux invitations.
     - S’il est disponible, on prépare sa fiche d’annuaire (EVO-023).
  3. **« Voulez-vous construire vos cours vous-même, ou laisser LinguaKlar les construire ? »** Dans les deux cas, il pourra toujours les modifier (EVO-052).
  4. Niveaux, délai de correction, puis présentation et carte.

  Le style des questions est à rehausser : typographie, rythme, transitions, illustrations.
- ✅ **EVO-034 Animation signature.** Le « L » du logo parcourt le chemin des questions, pour le professeur comme pour l’élève.
  - Il s’étire comme un souffle de vent qui progresse à chaque réponse.
  - Le premier lancement doit éblouir l’utilisateur.
  - Le réglage « réduire les animations » est respecté.
- ✅ **EVO-035 Accueil et espace élève.** Même niveau d’exigence que l’accueil du professeur pour les étapes, le test de niveau, l’annonce du niveau, l’objectif, les jours, l’écran « Aujourd’hui » et la bibliothèque.
- ✅ **EVO-036 Drapeaux dans le choix des langues** à la place des lettres (DE, EN…). Choisir un drapeau représentatif pour les langues parlées dans plusieurs pays (arabe, chinois, portugais, espagnol), avec le nom de la langue toujours visible.
- ✅ **EVO-037 Réponses d’accueil des professeurs.** L’administration consulte les réponses de chaque professeur dans sa fiche : langues, niveaux, disponibilité pour de nouveaux élèves, choix de construction des cours, nombre d’élèves envisagé, délai de correction. Ces réponses alimentent les indicateurs (répartitions, tendances).

### État du P0 sur `develop`

| ID | Réalisation |
|---|---|
| EVO-033 | Le professeur choisit ses langues, sa disponibilité et son mode de construction des cours avant les niveaux, le nombre d’élèves envisagé et le délai de correction. La présentation et la carte concernent les professeurs disponibles. Les autres arrivent aux invitations. Les anciens profils complètent leurs réponses manquantes en conservant leurs réglages. |  · ✅ livré 
| EVO-034 | Le « L » animé suit la progression des deux accueils. La progression reste lisible avec l’option de réduction des animations du système. |  · ✅ livré 
| EVO-035 | L’accueil élève, le test, l’annonce du niveau, l’objectif, les jours d’étude, Aujourd’hui et la bibliothèque partagent la même hiérarchie visuelle et s’adaptent au mobile. |  · ✅ livré 
| EVO-036 | Les noms restent visibles à côté de drapeaux graphiques intégrés à l’application. Les repères retenus sont l’Arabie saoudite pour l’arabe, la Chine pour le mandarin, le Portugal pour le portugais et l’Espagne pour l’espagnol. |  · ✅ livré 
| EVO-037 | Les six familles de réponses sont visibles dans la fiche de chaque professeur. Les indicateurs présentent les répartitions actuelles et la tendance des réponses sur la période choisie. Une réponse manquante est comptée séparément. Plusieurs enregistrements du même professeur le même jour comptent pour une seule réponse. |  · ✅ livré 

La création de la fiche prépare l’annuaire prévu en EVO-023. La construction et la modification des cours par le professeur restent dans le périmètre d’EVO-052.

## P0 · Identité visuelle « Cahier » (EVO-059)

- ✅ **EVO-059 Nouvelle identité visuelle.** *Livré en production le 14 décembre 2026.* Demande du responsable produit du
  14 décembre 2026 : retirer les éléments « vus partout » (logo à étoiles, dégradés en fond), un design personnalisé et
  homogène, peu de couleurs, chaque composant et chaque page refaits, d’abord sur ordinateur et en responsive ; une
  interface mobile dédiée viendra ensuite.
  - Charte « Cahier » ([linguacap-react/src/design/README.md](linguacap-react/src/design/README.md)) : papier et encre, un
    seul accent (vert sapin), ocre et brique réservés aux alertes, der/die/das gardent leurs couleurs. Ni dégradé, ni
    halo, ni flou, ni motif ; des filets plutôt que des ombres.
  - Typographies auto-hébergées sous licence OFL : Source Serif 4 pour les titres et les chiffres, Instrument Sans pour
    le texte. Google Fonts n’est plus appelé.
  - Logos : à la demande du responsable produit (14 décembre 2026), retour des deux logos d’origine recolorés à la charte :
    le logo complet (le L, le livre ouvert et « LinguaKlar », encre et vert sapin) et la miniature (le L et ses deux
    vagues dans un carré vert). Icônes de l’application, favicon, page hors connexion et en-tête des e-mails suivent.
  - Toutes les pages refaites : vitrine, connexion, accueil élève et professeur, Aujourd’hui, planning, contrat,
    résultats, séances et leçons, bibliothèque, Ciné-club, cartes, exercices, examens blancs, bilans, corrections,
    messages, annuaire, suiveurs, profil, administration, signalements, espace Tests, éditeur du catalogue.
  - Animations courtes et utiles (apparition, glissement d’étape, retournement de carte) ; plus de boucles décoratives,
    de rebonds ni de confettis. Le « L » lumineux d’EVO-034 laisse place à un tracé simple de la progression.
  - Interface mobile dédiée et icônes de l’application Android : EVO-061.

- ✅ **EVO-061 Interface mobile d’application.** *Livré en production le 15 décembre 2026.* Demande du responsable produit
  du 14 décembre 2026 : sur téléphone seulement, une interface qui ressemble à une application et non à un site réduit.
  L’affichage sur ordinateur et sur tablette ne change pas.
  - Barre du haut à grand titre : le logo, la cloche et le compte ; le nom de l’écran n’y entre qu’une fois le titre de
    la page passé (il n’apparaît plus deux fois). Écrans de détail (fiche, profil, notifications, séance…) : bouton de
    retour à gauche et entrée en glissant.
  - Barre du bas : libellés courts (« Planning », « Messages », « Élèves », « Profil »), plus de libellé coupé ; pastille
    vert clair sous l’icône active, « Plus » mis en avant quand la section ouverte s’y trouve, point quand une section
    de « Plus » attend une action. Elle s’efface pendant une saisie.
  - « Plus » : feuille qui monte du bas, sections absentes de la barre en tuiles, compte et déconnexion en pied. Le
    menu du compte devient lui aussi une feuille du bas ; les fiches et formulaires (`Drawer`) ont une poignée.
  - Plein écran, sans barre du bas : séance, évaluation, diagnostic, séquence du Ciné-club, activité de la
    bibliothèque, série d’exercices, examen blanc, correction, éditeur du catalogue, révision des cartes. Une
    conversation ouverte occupe tout l’écran comme une messagerie, l’en-tête du fil servant de barre du haut ; le
    clavier ne recouvre plus la saisie sur Android (`interactive-widget=resizes-content`).
  - Réglages communs : coins plus ronds, cibles tactiles de 44 px, champs en 16 px (pas de zoom à la saisie sur
    iPhone), en-têtes de page compacts, chiffres clés sans capitales, retour visuel au toucher. Exercices : niveaux en
    grille 2 × 2 au lieu d’une rangée coupée.
  - Application Android (`android/`) : icônes (classique, ronde, adaptative, monochrome), écran de démarrage et icône
    de notification refaits avec la miniature « Cahier » ; barres système et démarrage couleur papier. Nouvelle
    version à construire puis à publier sur Google Play pour qu’elles apparaissent.
  - Règles pour les écrans à venir : charte, règle 9 ([linguacap-react/src/design/README.md](linguacap-react/src/design/README.md)).
- ✅ **EVO-062 Rappels automatiques.** *Livré en production le 15 décembre 2026.* Demande du responsable produit du
  14 décembre 2026 : des rappels automatiques visibles dans les notifications, surtout pour les professeurs et les
  élèves. Créés par le traitement de Suivi toutes les 15 minutes (heures de Paris), un seul par jour et par genre, dans
  la nouvelle catégorie « Rappels » que chacun peut masquer dans « Mon profil », onglet « Notifications ».
  - Élève (objectif actif, pas en pause), de 8 h à 20 h : « Votre séance du jour vous attend » (avec les séances en
    retard) ou « N séances à rattraper », qui ouvre la séance ; bilan intermédiaire ou examen final dans les 3 jours,
    une fois par bilan.
  - Élève, de 18 h à 21 h : « N cartes à revoir aujourd’hui » s’il n’a pas encore révisé ce jour-là, avec sa série en
    cours ; rien la nuit.
  - Professeur référent, correcteur désigné, administration : « Votre point du jour », du lundi au vendredi de 8 h à
    18 h, avec corrections, contrats à décider, demandes de l’annuaire, inscriptions et suppressions, élèves en alerte
    sans encouragement depuis 7 jours, questions ouvertes et messages non lus ; rien quand rien n’attend.
  - Contrat 1.18.0 (catégorie `reminder`), migration `20261214000100` (`tracking.reminder_checks`), route interne
    `GET /v1/internal/learning/cards/today` (devenue `/reminders` avec EVO-064) ; catalogue des testeurs complété.

- ✅ **EVO-063 Notifications push sur l’appareil.** *Livré en production le 15 décembre 2026.* Demande du responsable
  produit du 15 décembre 2026 : voir les notifications sur le téléphone et l’ordinateur, pas seulement dans la cloche.
  - Web Push standard, sans service tiers : ordinateur (Chrome, Edge, Firefox, Safari), Android (application LinguaKlar
    et Chrome), iPhone et iPad une fois LinguaKlar ajouté à l’écran d’accueil. Activation par appareil dans « Mon
    profil », onglet « Notifications », encart « Sur cet appareil » (explication si le navigateur ne sait pas, si
    l’iPhone doit d’abord installer l’application, ou si les notifications sont bloquées).
  - Ce qui part : les avis non lus de la cloche (catégories masquées exclues, rappels d’EVO-062 et EVO-064 compris) et
    les nouveaux messages non lus, « Nouveau message de … » sans leur texte ; un envoi par compte et par passage de
    15 minutes, résumé s’il y a plusieurs éléments ; rien de 21 h à 8 h, le résumé de la nuit arrive le matin. Un clic
    ouvre la bonne page de l’espace.
  - Un appareil suit le compte qui l’a activé : la déconnexion le retire, un autre compte sur le même navigateur doit
    l’activer lui-même ; supprimé avec le compte.
  - Contrat 1.19.0 (`/notifications/push`, `/notifications/push/subscription`, `.../remove`), migration
    `20261215000100` (`tracking.push_subscriptions`, `tracking.push_cursor`) ; chiffrement RFC 8291 et VAPID RFC 8292
    avec le seul JDK (vérifiés sur l’exemple de la RFC) ; clés créées par le responsable produit le 15 décembre 2026
    (secrets du Suivi en place, script retiré) ; catalogue des testeurs complété.

- ✅ **EVO-064 Rappels et alertes complétés.** *Livré en production le 15 décembre 2026.* Demande du
  responsable produit du 15 décembre 2026 : tous les rappels utiles pour que l’élève poursuive son travail, et des
  alertes pour les autres comptes. Même catégorie « Rappels », mêmes heures de Paris, une seule fois par palier ou par
  objet.
  - Élève, de 8 h à 20 h : relance après 3, 7, 14 puis 30 jours sans activité du parcours (elle remplace le rappel de
    séance ce jour-là ; après 7 jours, plus un mot des séances en retard ; à 14 jours, elle propose la pause) ; accueil
    pas terminé 2 puis 7 jours après l’activation (rien pour un élève accompagné) ; fin de pause la veille de la
    reprise ; message du professeur, du correcteur ou de l’équipe non lu depuis 24 h ; bilan de la semaine le lundi
    (minutes, séances faites, séances prévues).
  - Élève, de 18 h à 21 h : proposition de contrat sans réponse depuis 2 puis 5 jours.
  - Professeur référent : un élève passe en alerte (à toute heure, une fois par alerte, avec la raison) ; le lundi, sa
    fiche absente de l’annuaire pour une raison qu’il corrige (accueil, langue, présentation trop courte).
  - Point du jour : signalements et retours des testeurs pour l’administration, élèves en alerte sans professeur,
    « dont N en retard » pour les demandes de suivi (5 jours) et les inscriptions (14 jours).
  - Route interne d’Apprentissage `GET /v1/internal/learning/reminders` (cartes et contrats) ; fiche d’annuaire lue
    chez Identités ; migration `20261214000100` élargie (genre `directory`), pas encore en production ; catalogue des
    testeurs complété.

- ✅ **EVO-065 Temps réel sur la plateforme.** *Livré en production le 15 décembre 2026.* Demande du responsable produit du
  15 décembre 2026 : un service temps réel intégré aux fonctionnalités actuelles et pensé pour les suivantes ; des écrans
  chargés une fois puis tenus à jour, avec une seule mémoire dans le navigateur ; plus de rechargement sur téléphone et
  tablette.
  - Transport : Supabase Realtime (déjà dans l’offre, aucune dépendance ni courtier de plus), un canal privé par compte
    `user:<id>`, ouvert à l’entrée dans l’espace et fermé à la déconnexion ; fermé après 5 minutes d’onglet caché, rouvert
    au retour. Politique `linguacap_own_topic` : chaque compte n’écoute que son canal.
  - Signaux sans contenu `{ kind, learner?, types? }` envoyés par la base (déclencheurs par instruction, un signal par
    destinataire) : 17 genres (messages, avis, questions, élève, alertes, contrats, parcours, recommandations, série,
    signalements, tests, inscriptions, suppressions, comptes, rattachements, annuaire, suiveurs). Destinataires : l’élève,
    son professeur, son correcteur, ses suiveurs et l’administration selon la donnée. Les écrans relisent par l’API, avec
    leurs droits habituels : aucune donnée ne passe par le canal.
  - Nouvelle fonctionnalité : une ligne `lingua_realtime.watch(...)` dans une migration (voir contracts/README.md).
  - Navigateur : une mémoire des lectures par compte (mémoire de l’onglet, 2 Mo au plus, vidée à la déconnexion). En
    direct, un écran revisité s’affiche aussitôt, sans relecture ; un signal relit en arrière-plan les écrans affichés
    (regroupés en 250 ms, indicateurs au plus toutes les 30 s) ; une reconnexion relit ce qui a pu être manqué. Sans temps
    réel, l’ancien fonctionnement reste (relecture à l’affichage, cloche toutes les 30 s).
  - Écrans tenus à jour : accueil, planning et résultats de l’élève, messagerie et fils, cloche et pastilles, questions,
    contrats, parcours et ajustements, recommandations, tableau de bord, élèves, alertes et fiche élève du personnel,
    indicateurs, comptes, invitations, inscriptions, suppressions, signalements, demandes de suivi, suiveurs, tests.
  - Suivi : fraîcheur des avis ramenée de 10 à 2 secondes et rattrapage des événements à la lecture du tableau de bord et
    de la fiche élève, seulement s’il y a du nouveau (`lingua_realtime.outbox_pending()`).
  - Téléphone et tablette (1 100 px ou écran tactile) : boutons « Actualiser » retirés, « tirer pour recharger » désactivé ;
    un témoin discret signale une coupure de plus de 8 secondes.
  - Migration `20261216000200_realtime` ; recette : Realtime démarré dans la base éphémère, `RealtimeDatabaseTest`.

- ✅ **EVO-066 Série de jours avec flammes et confettis.** *Livré en production le 15 décembre 2026.* Demande
  du responsable produit du 15 décembre 2026 : un système de jours prévus effectués d’affilée pour l’élève, avec des
  flammes, et des félicitations avec des confettis à l’écran à certains paliers, à la connexion, pour l’encourager.
  - Règle (heure de Paris) : un jour prévu porte au moins une séance ; il est tenu quand toutes ses séances sont faites
    avant minuit (en avance compte). Les jours sans séance ne cassent pas la série ; aujourd’hui, pas encore fait, non
    plus. Une séance reportée compte au jour où elle est prévue.
  - Élève : carte « Ma série » de l’accueil (flamme qui grandit avec la série, semaine du lundi au dimanche, prochain
    palier, record) et pastille dans l’en-tête. Rappel du soir « Votre série de N jours est en jeu » à partir de 3 jours.
  - Paliers : 3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365 jours, puis chaque centaine. À l’ouverture de
    l’espace, confettis et message de félicitations pour le plus haut palier pas encore fêté ; fêté une seule fois par
    série (tous appareils). Sans animation si l’utilisateur les limite.
  - Professeur et administration : pastille sur la fiche élève ; suiveur : série et record dans la synthèse.
  - API (contrat 1.20.0) : `GET /v1/learning/streak`, `POST /v1/learning/streak/celebrations` ; table
    `learning.streak_celebrations` (migration `20261216000100`), comprise dans l’export et l’effacement des données.

- ✅ **EVO-067 Mode hors ligne et retour d’internet.** *Livré en production le 15 décembre 2026.* Demande du responsable
  produit du 15 décembre 2026 : gérer le mode hors ligne sur la plateforme, avec le retour d’internet.
  - Lectures : chaque écran lu avec Internet est gardé sur l’appareil (IndexedDB, par compte, effacé à la déconnexion) ;
    sans réseau, il s’affiche avec ses dernières données. Un écran jamais ouvert sur l’appareil le dit, sans page d’erreur.
  - Écritures rejouables sans risque gardées puis envoyées dans l’ordre au retour d’Internet : révisions de cartes (et
    jeux), avancement d’une séance (seul le dernier état compte), messages (bulle « Hors ligne : partira au retour
    d’Internet »). Les autres actions affichent « Vous êtes hors ligne : cette action sera possible au retour d’Internet »
    et gardent la saisie à l’écran.
  - Bandeau « Hors ligne » (après 1,5 s) avec le nombre de réponses en attente ; au retour, « Connexion rétablie : N
    réponses envoyées » et tous les écrans se relisent. Envoi aussi à l’ouverture de l’espace, au retour du temps réel
    et toutes les 30 s tant qu’il reste des réponses en attente ; une réponse refusée par le service (4xx) est abandonnée.
  - Application : le service worker (v5) garde la dernière page de l’application et, une fois l’espace ouvert, tous ses
    fichiers (liste `asset-list.json` produite par le build ; jamais en économie de données ni en 2G) ; l’espace se
    rouvre sans Internet, connecté avec la session gardée sur l’appareil, renouvelée par Supabase au retour du réseau.
  - Aucun changement d’API ni de base.

- ✅ **EVO-068 Nouveaux jeux de cartes.** *Livré en production le 15 décembre 2026.* Demande du responsable produit du
  15 décembre 2026 : trois autres types de jeux de cartes, choisis par un simple choix dans l’onglet actuel ; le
  responsable produit en a retenu quatre.
  - « Mes cartes › Cartes du jour » : choix du jeu (Cartes, Paires, Écrire le mot, Écoute, Contre-la-montre), gardé dans
    le navigateur ; « Cartes » reste le jeu par défaut. Un jeu impossible ce jour-là (trop peu de mots, aucun son) dit
    pourquoi.
  - Mêmes cartes du jour, même service : chaque réponse est une révision (juste → « Bien », presque → « Difficile »,
    faux → « À revoir ») ; une carte manquée revient une fois en fin de jeu ; bilan habituel, « Rejouer avec d’autres
    cartes ». Chaque jeu ne révise que les faces qu’il exerce (Paires et Contre-la-montre : sens et rappel ; Écrire le
    mot : sens, rappel et genre ; Écoute : sens et prononciation) ; les autres restent pour « Cartes ».
  - Paires : cinq paires par manche, une confusion fait revoir les deux mots. Écrire le mot : article exigé pour un nom,
    tolérance (faute de frappe, majuscule, ä/ö/ü/ß écrits ae/oe/ue/ss) notée « Difficile », touches ä ö ü ß. Écoute :
    son du module, sinon voix allemande de l’appareil, quatre traductions dont des intrus de même nature. Contre-la-montre :
    60 secondes, vrai ou faux au clavier ou au toucher, score et séries.
  - Aucun changement d’API ni de base.

- ✅ **EVO-069 Supra administrateur et chef administrateur.** *Livré en production le 15 décembre 2026.* Demande du
  responsable produit du 15 décembre 2026 : un seul supra administrateur (le responsable produit), qui peut transférer ce
  rôle, voit tout le monde mais que personne ne voit, et que personne ne peut supprimer. Il supprime des administrateurs,
  désactive des comptes, donne et retire des droits (dont la suppression d’administrateurs et l’invitation). Le chef
  administrateur, facultatif, est nommé par le supra administrateur ; il a par défaut les mêmes droits, que le supra
  administrateur peut lui retirer, et peut être destitué. Les administrateurs peuvent retirer le droit d’inviter aux
  utilisateurs.
  - Rang : le rôle reste « Administration » ; un rang facultatif (`identity.profiles.admin_rank`, `super` ou `chief`),
    un seul de chaque, garanti par la base. Le supra administrateur est désigné à sa connexion par l’empreinte SHA-256 de
    son adresse vérifiée (réglage `LINGUACAP_SUPER_ADMIN_EMAIL_SHA256`, aucune adresse en clair dans le dépôt), s’il est
    déjà administrateur actif et qu’aucun supra n’existe.
  - Droits (11) : inviter, retirer le droit d’inviter, modifier les comptes, changer les rôles, désactiver et supprimer
    des comptes, valider les inscriptions, nommer, désactiver et supprimer des administrateurs, gérer les droits des
    administrateurs. Par défaut : administrateur sans rang, les sept premiers ; chef et supra, tous ; élève et
    professeur, inviter. Les écarts sont gardés dans `identity.account_rights` (migration `20261217000100`) et vérifiés
    par le service sur chaque action (403 avec le droit manquant) ; l’écran grise ce qui n’est pas permis et dit pourquoi.
  - Personne n’agit sur le supra administrateur ; seul lui agit sur le chef. Nul ne donne un droit qu’il n’a pas ni ne
    change les siens. Nommer un chef destitue le précédent. Transfert (confirmé par la saisie de sa propre adresse) : le
    nouveau supra prend le rang, l’ancien devient chef, l’ancien chef redevient administrateur.
  - Invisible : absent de la liste des utilisateurs et de sa fiche pour les autres ; ses actions et messages sont signés
    « L’équipe LinguaKlar ». Un déclencheur de base refuse sa suppression, sa désactivation, le changement de son rôle et
    le retrait de son rang hors transfert ; sa demande de suppression de compte est refusée.
  - Contrat 1.21.0 : `PUT /admin/users/{id}/rights`, `PUT /admin/users/{id}/rank`, `POST /admin/users/{id}/super-admin` ;
    `adminRank` et `rights` sur le profil courant et la fiche.

- ✅ **EVO-070 Anglais comme langue maternelle.** *Livré en production le 15 décembre 2026.* Demande du responsable
  produit du 15 décembre 2026 : les utilisateurs peuvent choisir l’anglais comme langue maternelle, la question est posée
  à l’initialisation du compte et le choix se change à tout moment. Périmètre retenu : interface et traduction des mots
  (cartes, lexique) ; les explications des leçons restent en français pour l’instant.
  - Première connexion : page bilingue « Choisissez votre langue · Choose your language » avant tout le reste (comptes
    créés ou invités après la mise en service ; les comptes existants gardent le français). Préférences : carte
    « Langue » (« Mon profil › Préférences »), modifiable à tout moment ; le choix suit le compte sur tous les appareils.
    Pages d’accès (connexion, inscription…) : bouton FR / EN avant toute connexion.
  - Identité : `identity.profiles.native_language` (`fr`, `en`, vide tant que la personne n’a pas choisi ; migration
    `20261217000400`, comptes existants en `fr`), `PUT /me/native-language`, `nativeLanguage` dans le profil lu,
    effacé avec le compte, présent dans l’export des données.
  - Interface : dictionnaire français → anglais (`linguacap-react/src/i18n/en.json`, ~9 450 textes relevés dans
    l’interface et les messages des services par `scripts/i18n-extract.mjs`) appliqué à la page en anglais ; dates et
    nombres au format anglais. Un test vérifie que tout texte relevé a sa traduction. Restent en français : les textes
    écrits par les personnes (messages, avis, commentaires, biographies), l’allemand des leçons, les notifications push
    et les courriels (écrits par les services), le catalogue des testeurs et les textes juridiques.
  - Mots : `translationEn` sur le vocabulaire (1 851 mots des niveaux A1 à B2, `content/i18n/lexique-en.json`, repris
    par la construction et l’import) ; cartes et lexique l’affichent en anglais, la traduction française en repli.
    Éditeur : champ « Traduction anglaise (facultatif) ». Contrat 1.26.0.

- ✅ **EVO-071 Supprimer ou désactiver son compte.** *Livré en production le 15 décembre 2026.* Demande du responsable
  produit du 15 décembre 2026 : un utilisateur peut supprimer son compte et ses données, ou seulement le désactiver ; il
  le réactive en se reconnectant.
  - Supprimer : inchangé (EVO-049, « Mon profil › Sécurité », 14 jours pour changer d’avis).
  - Désactiver : « Mon profil › Sécurité › Désactiver mon compte… », confirmation qui dit ce qui change. Le compte passe
    « désactivé » daté par la personne (`identity.profiles.self_deactivated_at`, migration `20261217000200`) : absent
    de l’annuaire, de la liste des élèves de son professeur et de sa messagerie ; demandes de suivi en attente retirées ;
    données gardées. L’administration le voit « Mis en pause ».
  - À la reconnexion, page « Vous avez désactivé votre compte » à la place de l’espace : « Réactiver mon compte » rouvre
    tout (état d’accès `deactivated`, seule la réactivation est permise par la passerelle). Un compte désactivé par
    l’administration reste refusé ; une décision de l’administration sur le statut reprend la main.
  - Refusé au supra administrateur (boutons grisés, il transfère d’abord son rôle) et au dernier administrateur actif.
  - Contrat 1.22.0 : `POST /me/deactivation`, `POST /me/reactivation`, état `deactivated`, `AdminUser.selfDeactivated`.

- ✅ **EVO-072 Quitter son professeur ou son élève.** *Livré en production le 15 décembre 2026.* Demande du responsable
  produit du 15 décembre 2026 : un élève peut laisser son professeur, et un professeur son élève.
  - Élève : « Mon contrat › Votre professeur › Quitter mon professeur… » (aussi sur la page « Mon professeur »),
    confirmation qui dit ce qui change. Il redevient autonome : parcours, cartes, messages et historique gardés ; l’entrée
    « Professeurs » revient et il peut choisir un autre professeur dans l’annuaire.
  - Professeur : fiche de l’élève › « Ne plus suivre… », confirmation, retour à la liste d’où l’élève a disparu.
  - Même effet qu’un retour à l’autonomie par l’administration (historique du rattachement clos, contacts de messagerie
    mis à jour) ; l’autre personne reçoit un avis (« … a quitté votre accompagnement », « … ne vous accompagne plus »).
  - Contrat 1.23.0 : `POST /me/teacher/leave`, `POST /learners/{learnerId}/release` ; aucune migration.

- ✅ **EVO-073 Annuaire enrichi.** *Livré en production le 15 décembre 2026.* Demande du responsable produit du
  15 décembre 2026 : l’élève qui cherche un professeur voit le nombre d’élèves suivis, les avis de ses élèves (prénom et
  initiale) et la moyenne de leurs étoiles (au plus cinq). Remplace la règle « ni avis » de la vague 4 (EVO-023).
  - Fiche de l’annuaire : « ★ 4,5 · 2 avis » (ou « Pas encore d’avis ») et « N élèves suivis » ; l’ordre reste aléatoire
    par jour, sans classement par la note ; toujours sans tarif.
  - Fiche complète : section « Avis des élèves » (cinq plus récents, puis tous) ; un ancien élève du professeur peut y
    donner ou modifier son avis.
  - Administration : fiche de compte d’un professeur, section « Avis des élèves », masqués compris avec leur motif ;
    « Masquer… » (motif obligatoire) et « Rendre visible » avec le droit « Modifier les comptes ».
  - Contrat 1.25.0 : `DirectoryTeacher` gagne `learners`, `average` et `reviewCount` ; aucune migration (tables d’EVO-074).

- ✅ **EVO-074 Avis et note du professeur.** *Livré en production le 15 décembre 2026.* Demande du responsable produit du
  15 décembre 2026 : le professeur peut demander un avis et une note à ses élèves ; les élèves peuvent les donner à tout
  moment.
  - Élève : « Mon contrat › Votre professeur › Donner mon avis » : de 1 à 5 étoiles et un commentaire facultatif
    (1 000 caractères), publiés avec son prénom et l’initiale de son nom ; « Modifier mon avis » à tout moment. Un avis
    par élève et par professeur, réservé à un élève actuel ou ancien (un ancien élève garde et modifie son avis).
  - Professeur : « Mon profil › Mes avis » : moyenne au dixième, nombre d’avis et d’élèves suivis, avis les plus récents
    d’abord ; « Demander un avis à mes élèves » envoie un avis à chaque élève actuel, une fois par élève tous les 30 jours.
  - L’élève sollicité reçoit « … aimerait votre avis », qui ouvre la notation depuis son contrat ; la demande reste
    affichée jusqu’à ce qu’il note. Le professeur est prévenu de chaque avis donné ou modifié, sans la note.
  - Un avis masqué par l’administration (EVO-073) n’est plus affiché ni compté ; l’élève le voit masqué.
  - Contrat 1.24.0 : `GET /teachers/{teacherId}/reviews`, `PUT /teachers/{teacherId}/review`, `POST /me/review-requests`,
    `POST /admin/teacher-reviews/{reviewId}/hide|show` ; migration `20261217000300_identity_teacher_reviews` (tables
    `identity.teacher_reviews` et `identity.review_requests`, effacées avec le compte, dans l’export des données).

- ✅ **EVO-075 Mode sombre.** *Livré en production le 15 décembre 2026.* Demande du responsable produit du 15 décembre 2026.
  - Thème « Cahier de nuit » : mêmes jetons redéfinis (papier anthracite, encre crème, vert sapin éclairci, der/die/das
    éclaircis), aucune couleur d’écran à reprendre ; logo complet éclairci, miniature et avatars inchangés.
  - Par défaut, LinguaKlar suit le réglage de l’appareil et le suit encore s’il change. Choix « Comme l’appareil », « Clair »
    ou « Sombre » dans le menu du compte et dans le nouvel onglet « Mon profil › Préférences », gardé dans le navigateur,
    appliqué aux autres onglets ouverts ; posé avant le premier rendu (pas d’éclair blanc) ; barre du navigateur et page
    hors connexion au même thème.
- ✅ **EVO-076 Interface d’application sur téléphone et tablette.** *Livré le 15/12/2026.* Demande du responsable produit du
  15 décembre 2026 : trop de blocs de style web sur mobile ; les cours, l’accueil et toutes les pages doivent être des
  composants mobiles.
  - Le cadre d’application (barre du haut, barre du bas, feuilles) vaut aussi pour les tablettes tactiles et l’appli
    installée ; le bureau garde son rail.
  - Cartes sans filet ni ombre, coins arrondis ; un bloc rangé dans un autre devient un aplat au lieu d’un cadre dans un
    cadre ; boutons, étiquettes et onglets en pastilles ; plus de tuile d’icône dans les en-têtes de carte.
  - Séance : activité de bord à bord sur téléphone, sommaire en pastilles, « Précédent / Suivant » collés en bas.
  - Tablettes : barre du bas resserrée au centre, panneaux latéraux en feuilles centrées.
  - Bandeau d’installation sur l’accueil de l’espace seulement, valable aussi pour les tablettes.
- ✅ **EVO-077 Pas de vitrine sur mobile.** *Livré le 15/12/2026.* Téléphones, tablettes et application installée arrivent
  directement sur la connexion : redirection par le Worker (en-tête `Sec-CH-UA-Mobile` ou navigateur mobile) et par
  l’application ; sur ces appareils, le logo de la connexion ne mène plus à la vitrine. Le bureau garde la vitrine.
  *Revu par EVO-084 : seule l’application installée est concernée, plus les navigateurs de téléphone et de tablette.*
- ✅ **EVO-078 Notifications push immédiates.** *Livré le 15/12/2026.* Constat : un message envoyé à un compte dont
  l’application était fermée n’a produit aucune notification (aucun appareil abonné, envoi par tâche toutes les
  15 minutes, heures calmes la nuit).
  - Une file `tracking.push_queue` est remplie par la base à chaque nouvelle notification ou nouveau message, pour les
    seuls destinataires abonnés ; elle est vidée aussitôt après l’envoi d’un message, après l’import des notifications et
    par `POST /notifications/push/dispatch` (appelé par le navigateur après chaque écriture), la tâche périodique
    rattrapant le reste. Plus d’heures calmes ; urgence haute pour les messages et avis, normale pour les rappels.
  - Abonnement automatique dès que l’autorisation est donnée (sauf refus explicite dans le profil). À la connexion, une
    feuille « Préparer cet appareil » demande les autorisations utiles : notifications, micro (élève et professeur),
    empreinte, test du son ; photos et fichiers au moment de l’envoi. Carte « Cet appareil » dans « Mon profil ›
    Préférences ».
  - Pas de notification système quand LinguaKlar est ouvert au premier plan ; vibration sur téléphone.
  - Contrat 1.27.0 ; migration `20261218000100_tracking_push_queue.sql` ; droits dans `infra/pilot/db-grants.sql`.
- ✅ **EVO-079 Déverrouillage par empreinte.** *Livré le 15/12/2026.* Pour un utilisateur resté connecté, sur ordinateur et
  mobile : après 30 minutes sans utilisation (application fermée comprise), LinguaKlar demande l’empreinte (ou le visage)
  de l’appareil, avec « Utiliser mon mot de passe » en secours. Activation dans « Préparer cet appareil » ou « Mon profil
  › Préférences » ; la déconnexion volontaire efface l’empreinte de l’appareil et rien n’est demandé ; elle est
  reproposée à la connexion suivante. Clé WebAuthn propre à l’appareil, rien n’est envoyé au serveur.
- ✅ **EVO-080 Temps réel partout.** *Livré le 15/12/2026.* Demande du responsable produit avant la mise en production :
  plus aucune information qui attend un rechargement.
  - Nouveaux signaux temps réel : `cards` (cartes, réglages, mots enregistrés), `results` (quiz, enregistrements oraux et
    leur relecture, épreuves d’entraînement, tests de placement, examens blancs, réglage d’auto-évaluation),
    `catalogue` (cours, films, langues et niveaux publiés ; médiathèque pour l’équipe du catalogue), `resources`
    (ressources des professeurs). `accounts` couvre désormais le profil de tout compte (nom, photo, rôle, statut,
    langue ; pas le simple passage), ses droits et permissions, pour lui, ses contacts et l’administration ;
    `directory` les fiches et avis des professeurs, pour tous. L’administration reçoit les fils qu’elle consulte, l’équipe
    du catalogue les signalements, l’équipe de l’élève les liens de suiveur.
  - Une cinquantaine d’écrans abonnés (élève, suiveur, professeur, correcteur, administration) : accueil et pastilles,
    contrat et carte du professeur, exercices, examens blancs et examens de passage, missions, cartes et mots, ciné-club,
    bibliothèque, annuaire et avis, messagerie, questions, profil et réglages, fiche élève et ses onglets, files de
    correction, comptes et fiches de compte, inscriptions, signalements, retours des testeurs, catalogue, films,
    médiathèque, ressources. La donnée affichée reste en place pendant la relecture ; un formulaire en cours de saisie
    n’est jamais relu.
  - Migration `20261218000300_realtime_everywhere.sql` (fonctions et déclencheurs `lingua_realtime`, aucune table ni droit
    nouveau).
- ✅ **EVO-081 « En ligne ».** *Livré le 15/12/2026.* Point vert « En ligne » à côté d’une personne qui a LinguaKlar ouvert :
  élève ↔ professeur, correcteur et suiveurs ; l’administration voit tout le monde (elle-même n’est vue que par
  l’administration). Messagerie (liste, fil, accueil), carte « Votre professeur », suiveurs, listes et fiche d’élève,
  alertes, questions, comptes et fiche de compte.
  - Battement toutes les 50 s tant que l’application est ouverte ; sur téléphone et tablette, hors ligne dès que
    l’application passe en arrière-plan ; hors ligne à la fermeture et à la déconnexion ; 150 s sans battement :
    hors ligne. Mise à jour en direct par le signal `presence` (à chaque bascule, jamais à chaque battement).
  - Contrat 1.28.0 (`PUT /presence`, `GET /presence`) ; migration `20261218000200_tracking_presence.sql` ; droits dans
    `infra/pilot/db-grants.sql`.
- ✅ **EVO-082 Micro des exercices oraux.** *Livré le 15/12/2026.* Demande du responsable produit : il fallait
  parler plusieurs fois, parfois fort, pour être entendu ; l’écoute doit bien comprendre les répétitions et les
  prononciations approchées, dans tous les modules et tous les exercices (répétition des modules A1 à B2, écoute suivie
  lettres et répliques, cartes « prononciation »). Le navigateur ne laisse pas régler la sensibilité de son micro : la
  correction porte sur l’écoute et sur la notation.
  - Écoute commune (`src/features/speech/listen.ts`) : « Parlez ! » seulement quand le micro capte vraiment (le début de
    la phrase n’est plus perdu) ; écoute continue, fin au silence qui suit la parole (plus rapide quand la phrase est
    entendue en entier) au lieu de couper à la première pause ; relance automatique quand rien n’est entendu (voix
    faible, élève en retard) ; sur Android, écoute relancée tant que la phrase n’est pas complète et texte provisoire
    compté ; cinq transcriptions possibles ; le son du modèle est coupé avant d’écouter.
  - Notation tolérante de la parole, identique au serveur (`SpeechMatch.java`) et dans l’interface (`speech-match.ts`) :
    homophones et même son (seid/seit, Mann/man, vier/für approché), composés coupés ou collés (« Kopf schmerzen »,
    « zuhause »), hésitations (« äh ») ignorées, reprises et bégaiements gratuits, mots presque justes à 0,2 et approchés
    à 0,5 au lieu d’une faute entière. Les seuils des questions ne changent pas. Cas partagés :
    `contracts/speech-scoring.json`.
  - Repère des mots en trois couleurs : juste, approché (orange), manqué. Détection de voix de secours plus sensible
    (gain automatique du micro, seuil abaissé).
- ✅ **EVO-083 Ciné-club piloté par LinguaKlar.** *Livré le 15/12/2026.* Demande du responsable produit : les
  manipulations sur la vidéo YouTube sont désactivées, l’élève la manipule par la plateforme (avancer, reculer, pause…).
  - Lecteur YouTube sans ses commandes, son clavier ni son plein écran (`controls=0`, `disablekb=1`, `fs=0`,
    `iv_load_policy=3`).
  - Barre de LinguaKlar sous l’image : curseur de position borné à la séquence, « Reculer de 10 secondes »,
    « Lecture »/« Pause », « Avancer de 10 secondes », vitesse (0,5× à 1,25×), sous-titres allemands affichés ou
    masqués, son coupé ou remis, plein écran de LinguaKlar (image et barre ensemble) ; clavier : Espace ou K, ← →
    (5 s), J et L (10 s). Reculer ne sort jamais du début de la séquence, avancer s’arrête à sa fin. Une seule
    rangée de boutons dès 360 px.
  - Limite imposée par YouTube (règles des services d’API) : rien ne doit recouvrir le lecteur et ses liens restent
    actifs. Un toucher sur l’image met donc toujours en pause ou relance (la barre suit), et le titre ou le logo
    YouTube peuvent encore ouvrir la vidéo sur YouTube.
- ✅ **EVO-084 Vitrine dans le navigateur, pas dans l’application.** *Livré le 15/12/2026.* Demande du
  responsable produit, qui corrige EVO-077 : la page vitrine ne doit pas être visible dans l’application mobile, mais
  dans un navigateur l’utilisateur doit toujours y accéder comme avant, même en taille mobile.
  - Application installée reconnue dans la page : affichage `standalone` (appli installée depuis le navigateur, appli
    Android), écran d’accueil de l’iPhone, ou ouverture par l’appli Android (provenance `android-app://`, retenue pour
    la session de l’onglet). Là seulement, « / » mène à la connexion, la déconnexion y ramène et le logo de la
    connexion ne mène pas à la vitrine.
  - Redirection du Worker retirée : il ne sait pas distinguer l’application d’un navigateur de téléphone. Un navigateur,
    sur téléphone, tablette ou ordinateur, reçoit la vitrine ; le plein écran (vidéo, F11) ne compte pas comme
    application.
- ✅ **EVO-085 Publicités Google AdSense.** *Livré le 15/12/2026 ; annonces servies dès que Google a
  approuvé le site `emichfer.org`.* Demande du responsable produit : monétisation par la publicité, plateforme utilisée surtout au
  Cameroun ; tout le monde voit les annonces sauf le supra et le chef administrateur ; un bouton active ou coupe les
  publicités d’un compte, réservé au supra et au chef administrateur ; annonces proprement intégrées. Puis : un
  interrupteur général et un interrupteur par page et après le module, pour limiter quand il veut ; le supra et le chef
  administrateur peuvent donner ce pouvoir aux autres administrateurs (le supra gère celui du chef).
  - Droit « Régler les publicités » (`ads.manage`) : supra et chef administrateur d’office ; un administrateur ne l’a que
    si l’un d’eux le lui donne (fiche › Droits › Publicités) ; seul le supra le retire au chef.
  - Page « Publicités » de l’administration (menu, droit `ads.manage`) : « Publicités sur LinguaKlar » coupe ou rétablit
    toutes les annonces ; chaque emplacement se coupe à part (accueil, bibliothèque, après une séance ou un module,
    résultats d’examens, fin des cartes), son état gardé quand tout est coupé. `GET`/`PUT /admin/ads`,
    `identity.ad_settings` (migration `20261219000200`), `GET /me` → `ads.placements` ; chaque compte voit un changement
    à sa prochaine ouverture de LinguaKlar.
  - Réglage par compte (`identity.profiles.ads_enabled`, activé par défaut ; migration `20261219000100`),
    `PUT /admin/users/{id}/ads` et `GET /me` → `ads { shown, child }` (contrat 1.29.0). Section « Publicités » de la fiche
    de compte : interrupteur actif avec le droit « Régler les publicités » ; toujours coupé pour le supra et le chef.
    Le compte relit son réglage en direct.
  - Emplacements : accueil de chaque espace (élève, professeur, administration, suiveur), bibliothèque (cours et
    Ciné-club), après une séance ou un module (écran « Séance terminée »), résultats d’examens (examens et examen de
    passage, examen blanc corrigé, épreuve d’entraînement), fin d’une série de cartes. Pas de vidéo imposée après un
    module : AdSense ne l’offre pas à un site comme LinguaKlar (vignettes au gré de Google, interstitiels réservés aux
    jeux, écran sans contenu interdit) ; le bloc « après le module » montre ce que Google y sert.
    Jamais dans une séance, un exercice, un examen en cours, un exercice au micro, une vidéo du Ciné-club ni la vitrine.
  - Mention « Publicité », cadre aux couleurs de LinguaKlar (mode sombre et téléphone compris), replié sans annonce ;
    script de Google chargé seulement pour les comptes qui voient les annonces ; élève de moins de 15 ans : traitement
    des enfants de Google (aucune annonce ciblée) ; consentement européen par le message de Google.
  - Worker : cadres de Google permis par la politique de sécurité ; `ads.txt` servi en texte (404 tant qu’il n’existe
    pas) ; domaines `emichfer.org` et `www.emichfer.org` rattachés au Worker : `ads.txt` servi sur place, toute autre
    adresse redirigée vers LinguaKlar (examen AdSense). Identifiant d’éditeur posé (`ads-config.ts`, `public/ads.txt`,
    balise `google-adsense-account`) et numéros des 4 blocs ; Google n'est appelé que sur `linguaklar.emichfer.org`
    (jamais depuis une copie locale ou la recette). Politique de confidentialité : section « Publicités ».
  - Fait par le responsable produit : 4 blocs d’annonces, annonces automatiques coupées, message de consentement
    européen, catégories sensibles bloquées. Reste : validation du site `emichfer.org` et demande d’examen dans AdSense
    après la mise en production, déclaration « Contient des annonces » sur le Play Store.
  - Mise en production : publicités, identifiants et domaine racine le 15/12/2026 (147ef7e) ; interrupteurs, droit
    « Régler les publicités » et `ads.txt` publié par la version hébergée le même soir (b08c39b) : `ads.txt` répond sur
    `emichfer.org`, `www.emichfer.org` et `linguaklar.emichfer.org`.
- ✅ **EVO-086 Acceptation obligatoire des textes juridiques.** *Livré le 15/12/2026 (b08c39b) ; active dès que les
  textes sont validés (`LEGAL_TEXTS_VALIDATED`).* Le responsable produit valide les textes rédigés et décide : tous les
  utilisateurs les acceptent, même ceux qui sont invités.
  - Tout compte ouvert qui n’a pas accepté la version en vigueur (inscrit, invité par un professeur ou l’administration,
    suiveur, administrateur) voit « Conditions d’utilisation et confidentialité » à l’ouverture de son espace : ni
    croix, ni Échap, ni clic à côté ; « J’accepte » ouvre l’espace, « Se déconnecter » ramène à la connexion. La
    fenêtre revient à chaque ouverture tant que le compte n’a pas accepté ; une nouvelle version la fait revenir.
  - « Plus tard » retiré (report gardé dans l’onglet, oublié à la connexion) ; le serveur garde la règle
    `termsPending` et l’enregistrement de l’acceptation (`POST /me/terms`).
  - Textes complétés et validés avec EVO-089 : la fenêtre s’active avec ce déploiement.
- ✅ **EVO-087 Ciné-club conforme aux règles de YouTube.** *Livré le 15/12/2026 (289e36d).* Demande du responsable
  produit : boutons superposés à la vidéo, apparaissant au toucher, logo YouTube retiré puis remis aux couleurs de
  LinguaKlar avec son lien. Les règles de YouTube interdisent tout élément posé sur le lecteur et toute retouche de son
  logo ; il a validé la version conforme proposée.
  - L’image et la barre de LinguaKlar forment un seul bloc sombre, la barre collée sous l’image, jamais dessus.
  - Pendant la lecture, la barre s’atténue après 3 s sans geste et se rallume au toucher de l’image, au passage de la
    souris ou au clavier ; en pause, elle reste pleine. En plein écran, l’image seule sur fond noir, la barre dessous
    s’efface (curseur compris) et revient au moindre geste.
  - Lien « Regarder sur YouTube » dans la barre, aux couleurs de LinguaKlar avec une icône neutre (« YouTube » quand la
    place manque, icône seule sur téléphone) : la vidéo s’ouvre dans un nouvel onglet au moment regardé et se met en
    pause dans LinguaKlar. Le logo de YouTube reste celui du lecteur, intact.
- ✅ **EVO-088 Fiches gratuites « Apprendre l’allemand ».** *Fait le 15/12/2026, livré en production le 16/12/2026.* Pour l’examen
  AdSense, le site manquait de contenu public : la vitrine, l’application mobile et les textes juridiques seulement. Le
  responsable produit a demandé de faire sans lui le contenu public, la page « À propos et contact » attendant ses
  réponses sur l’éditeur.
  - Rubrique `/apprendre`, ouverte à tous sans compte : 14 fiches originales écrites pour les francophones (grammaire,
    vocabulaire, prononciation, conseils), rangées par niveau du A1 au B2, filtrables par thème (gardé dans l’adresse).
  - Chaque fiche : sommaire (repliable sur téléphone), exemples allemands traduits, tableaux qui défilent seuls,
    astuces, fil d’Ariane et fiches voisines ; 12 fiches finissent par un exercice d’essai de 4 questions, corrigé
    tout de suite avec l’explication de chaque réponse, à recommencer.
  - Titre d’onglet et description propres à chaque page ; contenu des fiches laissé en français dans l’interface
    anglaise (libellés de la rubrique traduits).
  - Liens « Apprendre l’allemand » dans l’en-tête et le pied de page ; section « Fiches gratuites » sur l’accueil avec
    trois fiches mises en avant ; encadré « Un parcours complet, à votre rythme » vers l’accueil et la connexion.
  - Une adresse avec ancre (`/#parcours`) descend jusqu’à sa section, depuis une autre page comme au chargement.
  - Moteurs de recherche : `robots.txt` (espaces connectés et API exclus, robot d’AdSense admis partout) et
    `sitemap.xml` (accueil, fiches, application, textes juridiques) publiés par la version hébergée ; une adresse
    inconnue, fiche comprise, affiche « Page introuvable » avec la consigne de ne pas l’indexer.
- ✅ **EVO-089 Textes juridiques validés, inscription ouverte, accord d’un parent.** *Fait le 16/12/2026, livré en production le 16/12/2026.*
  Le responsable produit fournit les informations de l’éditeur et demande d’ouvrir l’inscription.
  - Textes complétés : éditeur Michel Eloka, à titre individuel, Paris (75008) ; contact contact@emichfer.org ; droit
    camerounais, protections impératives du pays de résidence gardées ; réclamation à la CNIL ou à l’autorité du pays ;
    hébergement en Irlande (Supabase) et en Belgique (Cloud Run), transferts encadrés ; journaux 30 jours au plus ;
    limites de responsabilité ; vérification anti-robot décrite. Ils annoncent aussi ce qui arrive (connexion avec
    Google, numéro de téléphone vérifié par SMS, accès immédiat réglable, avis et notes) pour ne pas redemander
    l’acceptation. L’administration seule voit l’adresse e-mail et le téléphone (le professeur qui invite voit
    l’adresse de son invitation). Bandeau « provisoire » retiré ; la fenêtre d’acceptation (EVO-086) s’active.
  - Inscription publique ouverte (élève autonome ou professeur), examinée par l’administration ; 15 ans minimum.
  - Moins de 15 ans : l’invitation d’un élève demande toujours son âge ; « moins de 15 ans » exige de cocher « J’ai
    l’accord écrit d’un parent ou du représentant légal… », de même que le passage d’un élève à « moins de 15 ans » dans
    sa fiche (fenêtre de confirmation). Le serveur refuse sans cet accord et le garde dans l’historique (auteur, date).
- ✅ **EVO-090 Fiches gratuites : avant-goût et annonce discrète.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Demande du
  responsable produit : les fiches ne sont qu’un « amuse-gueule », avec de quoi s’inscrire ou se connecter, et des
  publicités discrètes sur la version gratuite.
  - Encadré « Ces fiches ne sont qu’un avant-goût » en bas de chaque page : ce qu’apporte le parcours complet,
    « Créer un compte » et « Se connecter » ; un compte déjà connecté voit « Retrouver mon espace ».
  - Une annonce par page pour les visiteurs non connectés : sous l’encadré de la liste, après l’exercice d’une fiche ;
    jamais au milieu d’une explication ni d’un exercice, aucune pour un compte connecté.
  - Nouvel emplacement « Fiches gratuites » dans « Publicités » (réglage général et interrupteur), lu sans compte par
    `GET /public/ads` ; il réutilise le bloc AdSense de la bibliothèque.
- ✅ **EVO-091 Avis et notes.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Demande du responsable produit, 16/12/2026 : chaque utilisateur donne son
  avis sur l’application, une fonctionnalité ou les cours, et note chaque cours, module, exercice ou examen ; les avis
  remontent à l’administration, avec des indicateurs pour améliorer l’expérience. Décisions : tous les comptes ;
  administration seule ; avis nominatifs, réponse et « traité » avec avis à l’auteur ; note de recommandation (0 à 10)
  environ tous les 3 mois ; alerte sur un contenu mal noté ; motifs rapides pour une note basse ; avis des professeurs
  sur les outils de suivi et de correction ; note discrète en fin d’activité, une fois par contenu, et « Donner mon
  avis » toujours accessible.
  - Menu du compte : « Donner mon avis » (LinguaKlar en général ou une fonctionnalité, note facultative, écran actuel
    joint au choix, 5 avis par jour) et « Mes retours » (avis, réponses de l’équipe, « Vous avez dit, nous avons fait »,
    notes modifiables).
  - Notes de 1 à 5 avec motifs rapides pour 3 ou moins et commentaire facultatif : « Noter ce module » et « Noter ce
    cours » dans la bibliothèque (cours aussi pour le professeur), invitations en fin de module, de série d’exercices,
    d’examen (passage, blanc, entraînement) et de révision des cartes ; professeur : outil de correction et fiche de
    suivi d’un élève. Le service décide de chaque invitation : une fois par contenu, 1 par 20 h, 3 par 7 jours, pause
    de 30 jours après 3 sans réponse, un exercice par 7 jours.
  - Note de recommandation (0 à 10) sur l’accueil de l’élève, du professeur et du suiveur : 14 jours après la
    première visite, puis tous les 90 jours, jamais le jour d’une autre invitation.
  - Administration (lien « Avis ») : tableau de bord (note moyenne, recommandation, invitations suivies d’une note,
    avis à traiter et délai de première réponse ; notes par genre, par semaine, motifs, évolution sur 12 mois, par
    rôle et par fonctionnalité ; comptes de test exclus), contenus à revoir (moyenne sous 3 avec au moins 5 notes),
    boîte de réception (filtres, réponse, « traité » avec note montrée à l’auteur, remise à traiter) ; avis à
    l’auteur dans sa cloche ; « Avis des utilisateurs » dans la cloche de l’administration et son récapitulatif.
  - Données : 6 tables de Suivi ; à l’effacement d’un compte, avis, réponses et invitations effacés, notes et
    recommandations gardées sans lien ; textes juridiques précisés (version inchangée).
- ✅ **EVO-095 Accès immédiat à l’inscription.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Décision du responsable produit, 16/12/2026 : pour l’instant,
  inscription avec accès immédiat ; l’administration garde valider, refuser et supprimer. Le supra et le chef
  administrateur le règlent en un clic et peuvent donner ce droit à un administrateur ; coupé, les comptes attendent la
  validation, comme avant. Le réglage vaut pour les élèves et pour les professeurs.
  - Accès immédiat : le compte s’ouvre dès l’adresse vérifiée ; la demande reste « à examiner », marquée « Compte déjà
    ouvert » ; valider clôt l’examen sans courriel ; refuser supprime le compte avec ce qu’il a fait.
  - Droit « Régler l’accès immédiat » (`signups.immediate`), délégable comme les autres.
- ✅ **EVO-096 Téléphone vérifié.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Décision du 16/12/2026 : tout le monde vérifie son adresse e-mail et son
  numéro de téléphone ; seule l’administration les voit ; Twilio. Code par SMS envoyé par Identités (Twilio Verify) à un
  compte connecté seulement, avec des limites par compte, par numéro et pour toute la plateforme. En sommeil tant que les
  clés Twilio ne sont pas configurées ; le supra ou le chef administrateur rend ensuite le téléphone obligatoire.
  - « Mon profil › Sécurité », carte « Téléphone » : ajouter, changer, vérifier son numéro ; écran « Vérifiez votre
    numéro de téléphone » avant l’espace quand il est obligatoire (jamais pour le supra ni le chef).
  - Numéro lu par l’administration seule, dans la fiche du compte ; exporté et effacé avec le compte.
  - Branchement : `.travail/CONFIGURER-TWILIO.cmd` (valeurs saisies par le responsable produit, rangées dans Google
    Secret Manager).
  - **En pause** (décision du responsable produit, 16/12/2026 : l'envoi des SMS est payant) : Twilio n'est pas branché,
    la vérification reste en sommeil (rien n'est demandé ni affiché aux utilisateurs). Pour la reprendre : compte Twilio
    payant, `.travail/CONFIGURER-TWILIO.cmd`, puis, si voulu, « Téléphone vérifié obligatoire ».
- ✅ **EVO-097 Inscription et connexion avec Google.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Décision du 16/12/2026 : élèves et professeurs. « Se
  connecter avec Google » et « S’inscrire avec Google » ; à la première connexion, « Terminez votre inscription » : profil,
  langue, nom, 15 ans ou plus, textes. Accès immédiat ou validation selon le réglage. L’inscription de nouveaux comptes
  Google demande « Allow new users to sign up » dans Supabase (réglage du responsable produit).
- ✅ **EVO-092 Ouverture des inscriptions par profil.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Demande du responsable
  produit, 16/12/2026 : l’administration ouvre ou ferme les inscriptions des professeurs ou des élèves, avec la même
  délégation de droit que les autres réglages.
  - Carte « Ouverture des inscriptions » en tête de l’onglet « Demandes d’inscription » (Utilisateurs) : un interrupteur
    « Élèves » et un « Professeurs », date du dernier changement. Toute l’administration la voit ; le droit « Ouvrir ou
    fermer les inscriptions » (supra et chef administrateur d’office, donné à un administrateur par l’un d’eux, groupe
    « Comptes » de sa fiche) permet de la changer.
  - Profil fermé : grisé à la première étape de l’inscription (« Inscriptions fermées pour le moment. »), l’autre profil
    est déjà choisi ; une demande envoyée pour un profil fermé est refusée avant la vérification anti-robot. Les
    demandes déjà reçues restent à valider ou refuser.
  - Les deux profils fermés : « Créer un compte » disparaît de l’accueil, de la connexion et des fiches gratuites, la
    pastille de l’accueil reprend « sur invitation », /inscription affiche « Les inscriptions ouvriront bientôt ».
  - `SIGNUP_OPEN` reste l’interrupteur général. Une table d’Identités (une ligne), route publique
    `GET /public/signup-settings` (cache d’une minute), contrat 1.32.0.
- ✅ **EVO-098 Écoles.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Décisions du responsable produit, 16/12/2026 : une école a un professeur principal
  (celui qui la crée), d’autres professeurs la rejoignent ou la quittent ; la licence est facultative. Les élèves la
  rejoignent par une demande acceptée par un professeur de l’école ou par un code. Chaque professeur de l’école suit,
  conseille et corrige ses élèves. L’école choisit une couleur dans une palette ; elle remplace le vert de LinguaKlar dans
  toute l’application de ses membres, et son logo s’affiche à côté de LinguaKlar. À l’inscription, le choix « élève »,
  « professeur » ou « école » est expliqué. L’administration voit, renomme, retire le logo et supprime les écoles.
- ✅ **EVO-099 Journal.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Toutes les actions des professeurs et de l’administration sont tracées (qui, quoi,
  quand, sur quel élève) ; le supra administrateur n’apparaît jamais dans un journal. L’administration voit tout le
  journal, l’école voit le sien, la fiche d’un élève montre son historique. Gardé 12 mois puis effacé.
- ✅ **EVO-100 Camarades d’école.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Les élèves d’une même école se voient, voient où en est chacun et
  s’écrivent ; un fil de l’école réunit les messages des professeurs. Les messages des professeurs portent « Nom · École ».
- ✅ **EVO-101 Classement, accord à l’analyse, textes juridiques.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Classement des élèves d’une école par niveau
  visé (B1, B2…), qu’un élève peut choisir de ne pas lire. Accord facultatif et révocable à l’analyse de son utilisation,
  demandé à l’inscription et réglable dans les préférences ; sans accord, le compte sort des indicateurs. Textes
  juridiques en version 2026-12-16 (écoles, journal, camarades et classement, messages entre élèves, suiveur avant
  15 ans, pièces d’identité, accord à l’analyse) ; tout le monde les accepte de nouveau à sa prochaine connexion, avec
  les nouveautés résumées dans la fenêtre d’acceptation.
- ✅ **EVO-102 Mineurs et suiveurs.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Décisions du responsable produit, 16/12/2026 : un élève de moins de
  15 ans a 30 jours pour avoir un suiveur qui a accepté ; sinon son compte est supprimé complètement. Rien n’est
  bloquant pendant ces 30 jours. Les comptes existants comptent à partir de la mise en production. Le suiveur peut
  envoyer un passeport ou une carte d’identité, vérifié par l’administration sans bloquer l’accès ; la pièce est
  effacée après la décision. Rappels à l’élève, au suiveur et à l’administration (vérifications en attente).


- ✅ **EVO-103 Élèves rattachés à l’école de leur professeur.** *Fait et livré en production le 21/12/2026 (v2026.12.21.2).* Décisions du responsable produit, 16/12/2026 :
  tous les élèves d’un professeur membre d’une école sont dans l’école, y compris ceux dont il acceptera la demande ;
  le professeur est averti avant de rejoindre ou de créer une école. S’il part, ses élèves restent et le principal
  devient leur professeur. Un élève ne quitte l’école qu’en mettant fin à l’accompagnement de son professeur.
- ✅ **EVO-104 Invitations de professeurs par le principal.** *Fait et livré en production le 21/12/2026 (v2026.12.21.2).* Par e-mail : une adresse inconnue ouvre un
  compte professeur directement dans l’école (l’administration est prévenue et peut le retirer) ; un professeur déjà
  inscrit accepte ou refuse l’invitation.
- ✅ **EVO-105 Annuaire et écoles.** *Fait et livré en production le 21/12/2026 (v2026.12.21.2).* La carte d’un professeur montre le nom et le logo de son école ; il peut
  se retirer de la recherche ; l’élève qui le choisit est prévenu qu’il rejoint l’école et que ce professeur sera son
  professeur principal. L’école choisit d’être visible ou non dans la recherche.
- ✅ **EVO-106 Avis et rappels des écoles.** *Fait et livré en production le 21/12/2026 (v2026.12.21.2).* Rattachement des élèves, invitations (rappels à J+3 et J+7,
  expiration), départs, demandes d’adhésion en attente.
- ✅ **EVO-107 Référencement Google.** *Fait et livré en production le 21/12/2026 (v2026.12.21.2).* Demande du 16/12/2026 : être le mieux classé possible. Pages
  publiques prérendues à la construction (vitrine, fiches, 4 pages de destination, application, textes juridiques ;
  tête seule pour connexion et inscription), titres et descriptions par page, balises canoniques et de partage, image
  de partage 1200 × 630, données structurées (organisation, site, fil d'Ariane, fiches, cours A1 à B2, questions
  fréquentes), plan du site généré ; nom LinguaKlar (LinguaKlar en autre nom pendant la transition). Détail et actions
  du responsable produit (Search Console, plan du site, Bing, liens entrants, domaine au nouveau nom) :
  `docs/referencement-google.md`.
- ✅ **EVO-112 Nouveau nom : LinguaKlar.** *Fait et livré en production le 21/12/2026 (v2026.12.21.1).* Demande du 21/12/2026 : LinguaCap devient LinguaKlar, l’ancien nom étant déjà pris
  par une autre entreprise. Tous les textes affichés, courriels, notifications, contenus, documents, l’application
  Android et le logo complet (« Karl » dans le vert et le dessin d’origine) prennent le nom LinguaKlar ; textes juridiques
  en version du 21/12/2026 (« LinguaCap devient LinguaKlar : seul le nom change »). Les identifiants techniques (domaine,
  services, paquets, clés de stockage) restent inchangés. Script rejouable : `.travail/renommer-linguaklar.py`.
- ✅ **EVO-108 à EVO-111 Certificats et professeurs certifiés.** *Fait et livré en production le 22/12/2026 (v2026.12.22.2).* Décisions du 16/12/2026.
  - **Certificat LinguaKlar (EVO-108)** : délivré automatiquement à la réussite de l’examen de passage d’un niveau (A1 à
    B2), code unique `LK-<niveau>-XXXX-XXXX` vérifiable par tous sur `/certificat/<code>` (page jamais indexée, sans
    publicité), QR code, impression, PDF et image ; visible sur le profil ; retrait motivé par l’administration.
  - **Professeurs certifiés (EVO-109)** : certificat de niveau B1 au moins ; un professeur n’enseigne et ne corrige que
    des niveaux strictement inférieurs au sien (B1 → A1 et A2 ; B2 → A1 à B1 ; C1 ou C2 → A1 à B2). L’écrit et l’oral de
    l’examen de passage sont corrigés par un correcteur indépendant (droit délégable `certificates.grade`), jamais par
    le référent de l’élève ni par son école. Annuaire : « Certifié B2 · Goethe-Institut ».
  - **Certificats externes (EVO-110)** : dépôt du scan (Goethe, telc, ÖSD, TestDaF, DSH, autre), contrôles automatiques
    (doublon entre comptes, organisme hors liste, certificat ancien), vérification sur le site officiel par
    l’administration (droit délégable `certificates.verify`), scan effacé après la décision. Professeurs déjà inscrits :
    30 jours à partir de la mise en production, rappels ; ensuite ils gardent leurs élèves mais quittent l’annuaire et
    n’en accueillent plus de nouveaux.
  - **Devenir professeur (EVO-111)** : élève majeur titulaire du certificat LinguaKlar B1 ou plus ; demande validée par
    l’administration (droit `signups.decide`) ; le compte devient professeur, certificats et historique gardés.
- ✅ **EVO-113 Nouveau domaine : linguaklar.emichfer.org.** *Fait et livré en production le 22/12/2026 (v2026.12.22.2).* Demande du 21/12/2026 : le site passe de
  linguacap.emichfer.org à linguaklar.emichfer.org (domaine personnalisé du Worker). L’ancien domaine redirige
  définitivement (301) chaque page vers la même adresse du nouveau, liens des courriels déjà envoyés compris ; il continue
  de servir l’API (anciennes versions encore ouvertes, application Android déjà installée), le service worker,
  les fichiers techniques et la vérification Android. Le service worker servi à l’ancien domaine s’y retire : onglets
  renvoyés au nouveau domaine, abonnement aux notifications résilié, caches vidés. Courriels, notifications, plan du
  site, image de partage, publicité, application Android et vérifications du déploiement passent au nouveau domaine.
  À faire par le responsable produit : adresses autorisées de Supabase, nom d’hôte du widget Turnstile, nouvelle
  version Android, plan du site dans la Search Console. Une reconnexion est demandée une fois (session propre à chaque
  domaine).
- ✅ **EVO-114 Micro : entendu sans parler fort.** *Fait et livré en production le 22/12/2026 (v2026.12.22.1).* Retours d’utilisateurs du 21/12/2026 : il fallait
  encore parler fort et répéter pour être compris. Cause : laissée à elle-même, la reconnaissance vocale du navigateur
  ouvre le micro sans gain automatique ni réduction du bruit. Sur ordinateur (Chrome, Edge et les navigateurs Chromium
  à partir de la version 135), l’application ouvre désormais elle-même le micro avec le gain automatique, la réduction
  du bruit et l’annulation d’écho, amplifie encore la voix faible (jusqu’à seize fois) et donne ce son à la
  reconnaissance. Mesuré sur Chrome 158 avec une voix enregistrée rejouée par un micro simulé : phrase reconnue en
  entier avec une voix mille fois plus faible que la normale. Dans tous les exercices oraux (répétition des modules,
  lettres et répliques de l’écoute suivie, cartes) : l’anneau du micro suit le niveau de la voix, « Je vous écoute… »
  s’affiche dès que la voix est captée, un élève qui parle encore n’est plus coupé (silence, durée maximale), et « rien
  entendu » se distingue de « entendu mais pas compris » ; plus aucun message ne demande de parler plus fort. Le mode
  de secours sans reconnaissance (l’élève répète, le micro vérifie qu’il parle) entend aussi la voix basse. Garde-fou :
  hors de Google Chrome, si la piste ne rend aucun texte alors que l’élève parle, la même écoute reprend par le micro
  du navigateur. Le son reste dans le navigateur : rien de plus n’est envoyé à LinguaKlar.
  **Limite :** sur Android, iPhone et iPad, la reconnaissance est celle du système, qui ouvre seule le micro ; rien n’y
  change. Pour ces appareils, la suite possible est une transcription par nos serveurs (décision et coût à valider).
- ✅ **EVO-136 Nom définitif : LinguaKlar.** *Fait et livré en production le 22/12/2026 (v2026.12.22.2).* Demande du 22/12/2026 : le nom voulu est LinguaKlar
  (« klar » veut dire « clair » en allemand) ; le nom brièvement « LinguaKarl » du 21/12/2026 (EVO-112) était une faute
  de frappe. Tous les textes, courriels, contenus, documents, l’application Android, les certificats et le logo complet
  (« Klar » dans le vert d’origine, pied des lettres dessinées arrondi) prennent le nom LinguaKlar ; nouveau domaine
  linguaklar.emichfer.org (EVO-113) ; textes juridiques en version du 22/12/2026 ; anciens noms de fichiers du logo
  gardés pour les courriels déjà envoyés. Script rejouable après chaque fusion : `.travail/renommer-linguaklar.py`.
- **EVO-137 Rencontres en ligne (✅ livré).** Demande du 22/12/2026 : pour mieux suivre l’élève, le professeur et
  l’élève se retrouvent en visio, au moins une fois par semaine de préférence, jamais obligatoire. Décisions : après le
  contrat, une première rencontre est proposée (facultative) puis une fréquence (chaque semaine, toutes les deux
  semaines, chaque mois) ; la visio se fait par un lien fourni par le professeur (bouton qui ouvre Google Meet, ou un
  lien Zoom, Teams…), Google Meet ne pouvant pas s’afficher dans l’appli ; LinguaKlar gère le planning, les rappels,
  « Rejoindre », le déplacement et l’annulation ; après chaque rencontre, présence et court compte rendu du professeur,
  visibles de l’élève (et du suiveur d’un mineur) ; élèves de moins de 15 ans : comme les autres.
- **EVO-115 à EVO-135.** *Livrés le 22/12/2026 : EVO-115 à 119, 125, 127, 128, 130 à 135 (v2026.12.22.2) ; EVO-120 à 124, 126, 129 (v2026.12.22.3).* Demandes et retours d’utilisateurs du 21-22/12/2026 ; décisions du responsable
  produit du 22/12/2026 : tous les comptes invités (élèves invités par un professeur ou une école, professeurs d’école,
  suiveurs, testeurs) attendent la validation d’un administrateur ; les élèves de moins de 15 ans ont tout le social
  (classes, classements, défis, discussions) ; jeux de mémoire ajoutés : Paires, Der/die/das chrono, Mot mystère du
  jour, Phrase en désordre, avec score, classement et meilleur score ; défis en différé et quiz en direct dans la même
  vague ; dans une école tous les élèves se voient, avec un professeur seul seulement dans ses classes ; consignes en
  allemand par défaut dès A2 (A1 en français), traduisibles ; avis demandés en fin de module, en fin de séance ou de
  jeu (une fois par jour au plus) et à la première utilisation d’une fonctionnalité ; « tirer pour actualiser » dans
  le navigateur, bloqué seulement dans l’appli installée.
## P1 · Correctifs

- ✅ **EVO-038 Débutant déclaré.** Un élève qui se déclare totalement débutant a un parcours déjà adapté : aucun diagnostic ni question supplémentaire. Le bandeau « Diagnostic initial à passer » ne doit plus apparaître pour lui.
- ✅ **EVO-039 Parcours invisible côté professeur.** Constat : une élève suivie s’est déclarée débutante sans passer le test. Son parcours a été généré, mais son professeur la voit « sans parcours ».
  - Le professeur doit voir l’avancement de l’accueil de l’élève (langue, test ou débutant déclaré, objectif, jours, planning).
  - Il doit aussi voir le parcours dès sa création, même en préparation.
  - La fiche doit se mettre à jour sans attendre la synchronisation périodique du suivi.
- ✅ **EVO-040 Voix A1 ralenties.** Régénérer les sons de synthèse A1 avec une lecture plus lente, puis les contrôler par transcription et les republier.
- ✅ **EVO-041 Organisation des cours.** Revoir l’enchaînement des modules et des activités A1 et A2 pour qu’il soit cohérent :
  - progression des notions ;
  - leçon, puis exercice, puis révision ;
  - titres et consignes homogènes ;
  - durées réalistes.
- ✅ **EVO-042 Mise en pause dans le suivi.** Lors d’une recette, un élève mis en pause est resté « actif » dans le suivi. L’aléa ne s’est pas reproduit au passage suivant. Trouver la cause (ordre des événements) et la corriger.
- ✅ **EVO-060 Invitations bloquées.** *Livré en production le 14 décembre 2026.* Constat du responsable produit : après une
  première invitation, chaque nouvelle invitation répondait « Un e-mail vient déjà d’être envoyé à cette adresse » et
  rien ne partait. Cause : la limite horaire d’e-mails de Supabase Auth, commune à tout le projet (HTTP 429
  `over_email_send_rate_limit` dans les journaux d’Identités), présentée à tort comme une limite par adresse.
  - Supabase prépare désormais le lien d’activation sans l’envoyer (`generate_link`, hors de cette limite) et Resend
    l’achemine : invitation, confirmation d’inscription, invitation de suiveur, lien de mot de passe d’une adresse déjà
    connue. Messages en français aux couleurs de la charte, logo en tête.
  - Si Resend refuse ou si Supabase répond autrement qu’attendu, Supabase Auth envoie lui-même, comme avant ; sa limite
    donne alors un message exact (l’invitation est enregistrée, à renvoyer dans quelques minutes).
  - Reste soumis à la limite de Supabase : « Mot de passe oublié » depuis l’écran de connexion (appel direct du
    navigateur). La relever dans Supabase (Authentication, Rate Limits) si besoin.
- ✅ **EVO-094 E-mail d’inscription jamais reçu.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Constat du responsable produit, 16/12/2026 : « l’envoi
  d’e-mail de vérification des inscrits ne fonctionne pas ». Les journaux de production montrent que l’envoi fonctionne
  (Resend), mais qu’une demande pour une adresse déjà connue était ignorée en silence, par prudence (aucune énumération
  des comptes) : la seule demande du 16/12 venait d’une adresse qui avait déjà un compte. De même, remplir de nouveau le
  formulaire pendant qu’une demande attendait sa confirmation ne renvoyait rien pendant 7 jours.
  - Adresse qui a déjà un compte : même réponse, et un e-mail « Vous avez déjà un compte LinguaKlar » (un par jour au plus).
  - Demande pas encore confirmée, ou invitation en cours : le lien repart (toutes les 5 minutes au plus, six envois au plus).
  - La page « Vérifiez votre boîte mail » dit quoi faire si rien n’arrive.
- ✅ **EVO-093 Textes juridiques recouverts par l’accueil plein écran.** *Fait le 16/12/2026, livré en production le 16/12/2026.* Constat du
  16/12/2026 : en recette, la première connexion d’un nouveau professeur échouait une fois sur trois. Cause : la fenêtre des textes à accepter et
  l’accueil plein écran sont deux fenêtres modales ; l’accueil, ouvert une fois ses données lues, passait devant la
  fenêtre des textes, hors d’atteinte jusqu’à la fin de l’accueil. Un nouveau compte invité (élève ou professeur)
  faisait donc tout son accueil avant de voir les textes, au lieu de les accepter d’abord. Personne n’était bloqué.
  - Les textes passent avant tout écran du compte : l’espace n’est monté qu’après « J’accepte ».
  - « Préparer cet appareil » attend la fin d’un accueil plein écran (elle s’ouvrait par-dessus, ou dessous si l’accueil
    chargeait lentement).
  - Verrou par empreinte : la fenêtre des textes et « Préparer cet appareil » attendent le déverrouillage (la fenêtre
    des textes recouvrait le bouton « Déverrouiller avec l’empreinte »).
  - Recette : la première connexion du nouveau professeur vérifie l’ordre sans acceptation d’office, au rythme d’une
    personne qui lit ; les clics d’office sont bornés. Tests de l’interface : textes avant l’accueil (professeur et
    élève), feuille de l’appareil après l’accueil, verrou avant les textes.

## P2 · Fonctionnalités prioritaires

**Pédagogie**

- ✅ **EVO-043 Validation de la prononciation.** Pendant les cours, l’élève doit répéter et prononcer à voix haute, et le système valide : on ne se contente plus de sa déclaration.
  - Micro, reconnaissance vocale et score de prononciation.
  - **Bloquant avec essais** : l’activité ne se valide qu’avec une répétition reconnue. Après 3 essais ratés, l’élève peut continuer, mais son professeur est prévenu et l’exercice revient plus tard.
- ✅ **EVO-044 Corrigé détaillé.** Après un exercice, l’application montre pour chaque question ce qui est juste et ce qui est faux, la bonne réponse et **pourquoi**.
  - Les explications des quelque 565 questions sont générées, relues par l’équipe avant publication, puis modifiables dans l’éditeur du catalogue.
  - Pour la bibliothèque, la règle « aucun corrigé révélé » de l’entraînement est revue.
- ✅ **EVO-045 Espace exercices.** Un espace dédié, indépendant des cours, organisé par niveau et par type : vocabulaire, grammaire, compréhension écrite, compréhension orale, prononciation. Il prolonge la bibliothèque.
- ✅ **EVO-046 Alphabet et phonétique.** Pour un débutant total, le parcours commence par l’alphabet, les sons propres à la langue et la lecture à voix haute, avec répétition validée (EVO-043). *Fait avec la V4 : l’A1 commence par « Das Alphabet », « Voyelles » et « Consonnes et rythme », chacun avec six répétitions validées.*
- ✅ **EVO-056 Écoute suivie et prononciation vérifiée dans les cours.** *Livré en production le 12 décembre 2026
  (commit 91d335c).* Demande du responsable produit : chaque élément pointé par le son est en surbrillance et se
  réécoute ; l’élève prononce lui-même chaque lettre et fait réellement les répétitions, au lieu d’une simple consigne.
  - Pendant la lecture d’un son de leçon, d’exercice ou de mission, la lettre, le mot ou la réplique prononcé s’allume ; un
    clic le fait réécouter. Les repères sont calculés dans le navigateur à partir du son (zones de parole alignées sur la
    transcription) : aucun son recoupé ni réimporté. Contrôle sur les 91 lexiques segmentés : 1 851 unités sur 1 851 justes.
  - Alphabet en grille de lettres, listes de mots en pastilles, dialogues en bulles.
  - « À vous » : prononcer chaque lettre, ou répéter chaque élément après le modèle (reconnaissance vocale du navigateur,
    sinon détection de la voix) ; après deux échecs, l’élément peut être passé et noté « à revoir ».
  - Dans une leçon qui demande de répéter, et toujours pour l’alphabet, « J’ai terminé la leçon » attend l’entraînement
    (82 leçons sur 122 avec un son), avec un choix explicite « continuer sans micro ».
  - Couverture (scan de tous les cours et exercices) : 122 leçons sur 122 suivies (2 en lettres, 32 en mots, 88 en
    répliques) ; exercices et missions avec plusieurs unités : transcription repliée sous le son, qui suit la lecture.
- ✅ **EVO-047 Cartes de révision.** Jeux de cartes sur les mots déjà appris (genre, sens, prononciation), insérés au fil du parcours. La répétition espacée sert à faire retenir.

**Échanges**

- ✅ **EVO-011 Centre de notifications.** Une cloche dans la barre du haut avec un compteur. Elle signale les contrats à décider, les questions d’élèves, les messages, les copies à corriger, les changements de planning et les signalements.
- ✅ **EVO-012 Messagerie dans les deux sens.** L’élève répond aux messages de son professeur : fil par élève, accusé de lecture, notification.
- ✅ **EVO-013 Questions sur le cours.** L’élève pose une question rattachée à un élément précis d’une activité. Le professeur est notifié dans son tableau de bord et répond. La réponse s’affiche sous l’élément.
- ✅ **EVO-014 Séance enrichie, modifiée ou proposée par le professeur.** Le professeur clique sur une séance à venir d’un élève et peut :
  - **modifier son planning** : date, ordre, retrait ou ajout d’activités ;
  - la compléter avec ses propres ressources : document, image, son, lien, consigne.

  Il peut aussi **proposer un cours à son élève à tout moment**, en dehors du planning.

  *Livré le 10 décembre 2026* (voir « Livré »).
- ✅ **EVO-015 Profil modifiable** par chaque utilisateur : nom, photo, présentation, langues enseignées, disponibilité pour de nouveaux élèves, adresse e-mail, mot de passe, notifications.

**Administration et confiance**

- ✅ **EVO-048 Signalement d’un contenu.** *Livré le 10 décembre 2026.* Depuis chaque activité ou écran, l’utilisateur signale un problème : bogue, erreur dans le contenu, son ou image défectueux, contenu inapproprié. Les signalements forment une file pour l’administration (état, réponse, élément concerné).
- ✅ **EVO-049 Suppression d’un compte.** *Livré le 10 décembre 2026.* Par l’administration, ou à la demande de l’utilisateur. Les données personnelles sont effacées et les statistiques anonymisées sont conservées.
- **EVO-050 Comptes gratuits et avis sur l’expérience.** *Reporté (décision du 9 décembre 2026) : à faire après la mise en
  place de la monétisation (EVO-024), dans une évolution ultérieure, hors de ce MVP.*
  - L’administration accorde des comptes gratuits. Le bénéficiaire est **prévenu dès l’ouverture** qu’un avis sur son expérience sera exigé.
  - Après la période d’essai (14 jours par exemple), l’avis est demandé, avec rappels.
  - Sans avis sous 7 jours, le compte est suspendu jusqu’à ce que l’avis soit donné.
  - Pour les autres utilisateurs, l’avis est facultatif.
  - L’administration dispose d’un tableau des avis.
- ✅ **EVO-016 Inscription publique.** *Livré le 10 décembre 2026 ; ouverture après validation des textes juridiques par le responsable produit.* L’élève autonome et le professeur s’inscrivent sans invitation : rôle, langue (avec drapeaux), conditions d’utilisation, vérification de l’e-mail. **L’administration valide les comptes** avant leur ouverture. L’invitation par un professeur reste possible.

**Examens**

- ✅ **EVO-017 Examens de passage de niveau.** *Livré le 10 décembre 2026 : 3 variantes par niveau de A1 à B2.*
  - Au moins 3 variantes par niveau ; après un échec, l’élève passe une variante qu’il n’a pas encore eue.
  - Épreuves longues et exigeantes, au format des certificats (lecture, écoute, écrit, oral), avec durée réelle, barème et seuil par épreuve.
  - Sujets originaux LinguaKlar au format de type certification : aucun sujet officiel, manuel ni enregistrement repris.

## P3 · Avant l’ouverture publique

- ✅ **EVO-051 Cours B1 et B2.** Parcours B1 puis B2 complets, au même niveau de qualité que l’A1 et l’A2 : modules, activités,
  médias, diagnostic, bilan et examen. Demande du responsable produit : « les cours doivent être adaptés au niveau, même la
  manière de faire cours » ; « on n’est plus sur du A1 et A2 seulement ». **Fait le 24 novembre 2026 (B1 puis B2), livré le
  10 décembre 2026.** Choix retenus :
  - **Niveaux dynamiques partout** : l’échelle CECRL ne sert qu’à valider, classer et nommer un niveau ; ce qui est ouvert se lit
    dans le catalogue (`GET /languages`, nouvelle route publique `GET /public/languages` pour la vitrine, `GET /tracks`). Un
    niveau publié apparaît sans modifier le code ; un niveau non publié n’est jamais proposé (« Bientôt » là où il donne une
    perspective).
  - **Gabarit B** : 12 thèmes × 2 modules (thème, puis atelier), environ 24 modules et 50 h par niveau ; textes et écoutes
    plus longs avec stratégie, grammaire inductive, *Redemittel*, médiation et entraînement au format d’examen dans chaque
    atelier ; dictées et répétitions réduites.
  - **Consignes progressives** par balisage dans le texte : B1 en allemand simple avec la traduction française à côté (`[fr]`),
    B2 en allemand avec l’aide française repliée (`[fr?]`) ; aucune migration, contrôlé par le contrôle des contenus.
  - **Missions sur grille** : 4 critères à l’écrit, 5 à l’oral, 20 points ; la décision reste au professeur, préremplie à 60 %
    (12/20) ; l’élève voit la grille avant la remise, puis les points, le score et le commentaire. Élève autonome sans
    correcteur : grille en auto-évaluation non enregistrée et recommandation d’un correcteur. Bornes élargies : oral jusqu’à
    5 min, écrit jusqu’à 3 000 caractères.
  - **Médias** : voix libres (Kerstin et Thorsten, personnages secondaires par décalage de hauteur ; les voix MLS ont été
    écartées, trop souvent inintelligibles) ; contenus téléchargés sous licence libre seulement,
    CC BY-SA acceptée pour les médias, chacun crédité dans un registre ; textes originaux ou Wikinews de préférence.
  - **Recette** : le niveau de démonstration passe en C1 ; contrôles des niveaux dynamiques, de l’import B1, des consignes
    bilingues, des missions sur grille, des parcours A2 → B1 et B1 → B2 et du test de niveau à quatre paliers (A1 à B2).
  - Le brouillon B1 de Codex (`content/b1-v1/`) a servi de matière première, puis a été supprimé.
- **EVO-052 Le professeur construit ses cours.** Choix proposé à l’accueil (EVO-033). Le professeur peut, au choix :
  - composer le parcours d’un élève à partir du catalogue : modules, activités, ordre, rythme ;
  - créer ses propres leçons et exercices (texte, images, sons) dans un éditeur, réservés à ses élèves.

  S’il laisse LinguaKlar construire, il garde la main pour tout modifier.
- **EVO-053 Ressources classées par niveau** dans la médiathèque, la bibliothèque et les ressources du professeur, avec filtres.
- **EVO-054 Clés API.**
  - **Automatiser l’administration** : l’administration crée des clés pour piloter LinguaKlar par scripts (import de contenus, comptes, invitations, exports) sans mot de passe. Clés à droits limités, révocables et journalisées.
  - **Services tiers** : les clés des services externes (synthèse vocale, IA, paiement, e-mails) sont saisies dans l’administration et stockées chiffrées, plutôt que dans l’infrastructure.
- ✅ **EVO-018 Examens blancs d’entraînement.** *Livré le 10 décembre 2026.* Séries dédiées, distinctes des
  examens de passage, en libre accès avec corrigé : examens blancs complets dans l’espace exercices, minutés comme
  l’épreuve réelle, en plus de l’entraînement par partie (EVO-045).
- ✅ **EVO-019 Équivalences avec les certificats.** *Livré le 10 décembre 2026 pour l’allemand.* Pour chaque niveau : Goethe-Zertifikat, telc, TestDaF et ÖSD pour l’allemand, puis DELF/DALF, DELE, CILS, TOEFL, IELTS et Cambridge selon la langue.
- ✅ **EVO-020 Préparation aux certificats.** *Livré le 10 décembre 2026 (8 formats confirmés).* Examens blancs au format exact de chaque certificat.
- ✅ **EVO-021 Objectif « certificat ».** *Livré le 10 décembre 2026.* L’élève peut viser par exemple « Goethe-Zertifikat B1 » plutôt qu’un niveau.
- ✅ **EVO-022 Suiveur d’un élève.** *Livré le 10 décembre 2026.* Un parent ou un tuteur voit la progression, les statistiques et les encouragements de l’élève, sans enseigner. Un élève d’école peut aussi en avoir.
- ✅ **EVO-023 Annuaire des professeurs.** *Livré le 10 décembre 2026.* Seuls les professeurs qui se déclarent disponibles pour de nouveaux élèves y apparaissent (EVO-033). L’élève demande un suivi ; le professeur l’accepte ou la refuse ; l’acceptation ouvre le contrat.
- **EVO-024 Abonnements et paiement.** Les tarifs restent à définir.
  - Élève autonome : plein tarif.
  - Élève invité par un professeur : tarif réduit.
  - Professeur : abonnement payant.
  - Le professeur ou l’école choisit si ses élèves paient par la plateforme, ou s’il paie lui-même un abonnement plus élevé.
  - École : licence, gratuite pour ses professeurs et ses élèves.
- **EVO-025 Classes d’un professeur** : groupes de ses élèves, vue de classe.
- **EVO-026 Mini-jeux d’apprentissage** sur le contenu des cours.
- **EVO-031 Deuxième langue** : ouverture d’une langue en un seul réglage (aujourd’hui le statut en base et une variable du service Identités) et éditeur du catalogue multi-langues ; les langues « Bientôt » et les niveaux dynamiques existent déjà.
- **EVO-032 Calibrage** du test de niveau et des seuils de difficulté avec les données du pilote.
- ✅ **EVO-057 Application mobile installable, Google Play plus tard.** *Livré en production le 12 décembre 2026.* Demandes du responsable produit du
  12 décembre 2026 : une application Android, puis « laissons le Play Store pour plus tard », mais l’application doit
  s’installer sur Android et sur iPhone, et la plateforme doit le dire aux utilisateurs.
  - Le site s’installe depuis le navigateur. Android (Chrome, Samsung Internet, Edge) en fait une vraie application avec
    icône et plein écran ; sur iPhone et iPad, l’installation passe par Safari, « Partager › Sur l’écran d’accueil ».
    L’application installée est le site lui-même : toujours à jour, micro et reconnaissance vocale compris.
  - Technique :
    - manifeste avec icônes et captures ;
    - page hors connexion ;
    - service worker qui ne met jamais en cache `/api` ;
    - balises Apple et `viewport-fit=cover`, avec les marges de l’encoche et de la barre d’accueil.
  - Où l’installation est proposée :
    - un bandeau sur téléphone, sur les pages principales de l’espace (jamais pendant une séance), avec « Installer »
      (fenêtre du système sur Android) ou « Comment faire » (iPhone), et « Plus tard » qui le masque 30 jours ;
    - « Installer l’application » dans le menu du compte ;
    - la page publique `/application`, avec un guide pas à pas pour Android et pour iPhone ;
    - la section « Application mobile » de la vitrine, l’en-tête, le pied de page et l’écran de connexion.
    Rien n’est proposé quand l’application est déjà ouverte depuis l’écran d’accueil.
  - Google Play, reporté : le projet `android/` (Trusted Web Activity), le workflow « Application Android », le script de
    clé, la marche à suivre, la fiche Play et les visuels sont prêts dans `infra/android/`. Le Worker sert
    `/.well-known/assetlinks.json` dès que les empreintes de signature sont connues. Il restera à créer la clé d’envoi et
    le compte développeur, à transmettre les deux empreintes SHA-256 et à faire le test fermé. Il faudra aussi avoir
    validé la politique de confidentialité et ouvert l’inscription publique.
- **EVO-058 Testeurs et comptes de test.** *Livré en production le 12 décembre 2026.* Demandes du responsable produit du 12 décembre 2026 : faire tester
  la plateforme par de vrais utilisateurs, dans la plateforme, et tout faire remonter à l’administration.
  - L’administration marque n’importe quel compte **testeur**, quel que soit son rôle (un administrateur peut l’être).
  - Le testeur a un espace **« Tests »** en tableau (kanban) : **toutes** les fonctionnalités de son profil (communes, plus
    élève, professeur, suiveur ou administration), chacune avec son scénario et le résultat attendu. Il marque « Ça
    marche » ou « Ne marche pas » (en disant ce qui ne va pas) et propose des améliorations.
  - L’**élève testeur** donne aussi, **dans chaque module de cours**, son avis sur la qualité (note de 1 à 5), un avis et
    des axes d’amélioration.
  - Tout remonte à l’**administration** : synthèse par fonctionnalité, testeur et module ; réponse au testeur ; états
    « Pris en compte », « Corrigé, à retester », « Refusé » ; le testeur est averti et re-teste.
  - Un compte **invité par un testeur** est automatiquement **compte de test**, testeur lui aussi (un administrateur
    testeur peut décocher « Compte de test »). Les comptes de test sont **masqués des vrais comptes** (annuaire) et
    **exclus des indicateurs**, comptés à part.
  - Le catalogue des fonctionnalités est fixe, dans le code, et s’enrichit de chaque nouvelle fonctionnalité livrée.
  - Livré avec 732 fonctionnalités au catalogue (communes 106, élève 294, professeur 116, suiveur 51, administration 165),
    dont celles de l’espace Tests lui-même.

## P4 · Croissance

- **EVO-027 Classement périodique entre classes**, à partir des points gagnés.
- **EVO-028 Défis entre élèves**, en direct si l’autre est en ligne, sinon en différé sous 24 h.
- **EVO-029 Écoles.** Repris et élargi par EVO-098 à EVO-101 (P0).
- **EVO-030 Compétitions** entre élèves et classes d’une même école.

## Ordre proposé

1. ✅ **« Accueil sublimé »** (P0) : EVO-033, 034, 035, 036, 037 — livré.
2. ✅ **« Correctifs »** (P1) : EVO-038, 039, 040, 042, puis 041 — livré.
3. ✅ **« Pédagogie »** : EVO-044, 045, 046, 043, 047 et EVO-055 (Ciné-club) — livré ; EVO-056 (écoute suivie) ✅ livré.
4. ✅ **« Échanges »** : EVO-011, 012, 013, 015, 014 — livré.
5. **« Administration et confiance »** : EVO-048 ✅, 049 ✅, 016 ✅ — livré ; EVO-050 reporté après la monétisation (EVO-024).
6. ✅ **« Examens »** : EVO-017, 019, 018 — livré.
7. **« Ouverture »** : EVO-031, 051 ✅, 052, 053, 054, 024, 023 ✅, 022 ✅.
8. **« Motivation »** : EVO-025, 026, 027.
9. **« Écoles et défis »** : EVO-029, 030, 028, 020 ✅, 021 ✅.
10. **« Vague du 15 décembre »** ✅ : EVO-075, 068, 067, 069, 071, 072, 074, 073, 070 ; mise en production avec EVO-061 à 066 — livré le 15 décembre.
11. ✅ **« Mobile natif »** : EVO-077, 078, 079, 076, puis EVO-080 (temps réel partout) et EVO-081 (« En ligne ») ; livrés en production le 15/12/2026.
12. ✅ **« Micro et Ciné-club »** : EVO-082 (écoute et notation de la parole), EVO-083 (vidéo pilotée par LinguaKlar),
    EVO-084 (vitrine dans le navigateur, pas dans l’application) ; livrés en production le 15/12/2026.
13. ✅ **« Publicité »** : EVO-085 (annonces Google AdSense), EVO-086 (textes juridiques acceptés par tous) ; livrés en production le 15/12/2026.
14. ✅ **« Ciné-club conforme »** : EVO-087 (barre sous l’image, lien « Regarder sur YouTube ») ; livré en production le 15/12/2026.
15. ✅ **« Contenu public et ouverture »** : EVO-088 (fiches « Apprendre l’allemand », robots.txt, plan du site), EVO-089
    (textes validés, inscription ouverte, accord d’un parent), EVO-090 (avant-goût et annonce des fiches), EVO-091 (avis
    et notes), EVO-092 (ouverture des inscriptions par profil) ; livrés en production le 16/12/2026.
16. ✅ **« Inscription, lot 2 »** : EVO-093 (textes avant l’accueil plein écran), EVO-094 (e-mail d’inscription jamais
    reçu), EVO-095 (accès immédiat), EVO-096 (téléphone vérifié, en sommeil jusqu’aux clés Twilio), EVO-097 (Google) ;
    livrés en production le 16/12/2026.
17. ✅ **« Écoles et mineurs »** : EVO-098 (écoles), EVO-099 (journal), EVO-100 (camarades, fil, messages entre élèves),
    EVO-101 (classement, accord à l’analyse, textes juridiques 2026-12-16), EVO-102 (mineurs et suiveurs, pièces
    d’identité) ; livrés en production le 16/12/2026 (version v2026.12.16.4).
18. ✅ **« LinguaKlar »** : EVO-112 (LinguaCap devient LinguaKlar : textes, logo, courriels, Android, contenus, textes
    juridiques 2026-12-21) ; livré en production le 21/12/2026 (version v2026.12.21.1).
19. ✅ **« Écoles, vague 2, et Google »** : EVO-103 (élèves rattachés à l’école de leur professeur), EVO-104
    (invitations de professeurs), EVO-105 (annuaire et écoles), EVO-106 (avis et rappels), EVO-107 (référencement
    Google) ; livrés en production le 21/12/2026 (version v2026.12.21.2).
20. ✅ **« Micro sans parler fort »** : EVO-114 (capture du micro par l’application, voix faible amplifiée, élève jamais
    coupé, messages sans « parlez plus fort ») ; livré en production le 22/12/2026 (version v2026.12.22.1).
21. ✅ **« LinguaKlar »** : EVO-136 (nom définitif), EVO-113 (domaine linguaklar.emichfer.org), EVO-108 à EVO-111
    (certificats et professeurs certifiés), EVO-115 à EVO-119, EVO-125, EVO-127, EVO-128, EVO-130 à EVO-135 ; livrés en
    production le 22/12/2026 (version v2026.12.22.2).
22. ✅ **« Messagerie, classes, jeux et quiz »** : EVO-129 (messagerie complète), EVO-120 (classes), EVO-126 (ressources
    d’école partagées), EVO-121, EVO-123, EVO-124 (jeux, défis, cartes FSRS), EVO-122 (quiz en direct) ; livrés en
    production le 22/12/2026 (version v2026.12.22.3).
23. ✅ **« Rencontres en visio et notifications »** : EVO-137 (rencontres en visio prof-élève), EVO-138 (tout ce qui
    s’affiche part aussi sur l’appareil), EVO-139 (nouveautés à chaque mise à jour) ; livrés en production le
    22/12/2026 (version v2026.12.22.4).
24. ✅ **« Messagerie sur téléphone »** : barre de message agrandie, émojis et pièce jointe dans le champ ; livrée en
    production le 22/12/2026 (version v2026.12.22.5).
25. ✅ **« Titre de professeur »** : EVO-142 (exemption du certificat par un administrateur, « Professeur en attente de
    certificat » visible des élèves et des suiveurs) ; livré en production le 22/12/2026 (version v2026.12.22.6).
26. ✅ **« Rencontres à programmer »** : EVO-143 (bandeau permanent du professeur pour les élèves sans rencontre prévue
    dans les 7 jours, avis du lundi) ; livré en production le 22/12/2026 (version v2026.12.22.7).
27. ✅ **« Quiz LinguaKlar et parties rapides »** : EVO-140 (quiz du niveau trois soirs par semaine, rejouables 7 jours),
    EVO-141 (parties rapides de 2 à 4 élèves, invitations progressives, parcours enregistré anonyme) ; livrés en
    production le 22/12/2026 (version v2026.12.22.8), avec les textes juridiques du 25/12/2026.

## Questions encore ouvertes

- Les tarifs de chaque abonnement, et si les élèves d’un professeur abonné sont gratuits.
- La durée exacte de la période d’essai des comptes gratuits (14 jours ?) et le contenu du questionnaire d’avis.
- Les premiers mini-jeux à faire, et la période du classement (semaine ou mois).
- Le rôle exact du directeur d’école.

## Livré

**Incrément « Parcours »**, en production le 21 novembre 2026 :

| ID | Élément | Complexité |
|---|---|---|
| EVO-001 | Langues : choix par le professeur et l’élève autonome, allemand seul ouvert | M |
| EVO-002 | Test de niveau à l’ouverture du compte, niveau annoncé | L |
| EVO-003 | Objectif, durée et difficulté choisis par l’élève | M |
| EVO-004 | Parcours multi-niveaux construit et réparti sur les jours | L |
| EVO-005 | Contrat d’engagement élève–professeur négocié | L |
| EVO-006 | Ajout de cours et adaptation du planning par le professeur | M |
| EVO-007 | Bibliothèque libre : tous les cours et exercices à tout moment | M |
| EVO-008 | Accueil en étapes (élève) et en questions (professeur) | M |
| EVO-009 | Barre latérale pliable à volonté, contenu sur toute la largeur | S |
| EVO-010 | En-tête revu | S |

Correctif livré ensuite : publication des médias d’un parcours en deux requêtes, pour rester dans le délai des appels internes.

**Incrément « Accueil sublimé »**, en production le 23 novembre 2026 : EVO-033 à EVO-037.
- Accueils plein écran « Le souffle » pour le professeur et l'élève : toile nuit, chemin des étapes où le « L » du logo voyage en s'étirant comme le vent, ouverture et fin animées.
- Questions du professeur qui s'adaptent, avec sa carte de présentation construite en direct.
- Révélation du niveau et carnet de route de l'élève.
- Drapeaux dans le choix des langues.
- Réponses d'accueil des professeurs dans la fiche administrateur et les indicateurs.
- Espace élève retravaillé, avec le chemin du niveau de départ au niveau visé.

**Mise à jour « MVP complet »** (EVO-011 à EVO-023, EVO-038 à EVO-049, EVO-051, EVO-055), en production le 10 décembre
2026 : publication de `f93ed2b` (34 migrations et droits SQL, sept services, Worker et site).
- **Contenus** : publiés le 10 décembre 2026 par l’administration (`publier-production.ps1`) : cours A1 (23 modules),
  A2 (20), B1 (24) et B2 (24), test de niveau, Ciné-club, espace exercices (entraînement et épreuves de type
  certification), examens de passage et examens blancs ; relecture par un germanophone toujours à faire.
- **Réglages faits le 10 décembre** : adresses et autorisations d’appel d’Identités vers Médias, Apprentissage,
  Évaluations et Suivi, et de Suivi vers le Catalogue ; délai de 300 s d’Identités ; `SIGNUP_OPEN=false` et compte du
  planificateur sur Identités ; tâche Cloud Scheduler `linguacap-identity-daily` (3 h, Paris). Synchronisation du Suivi
  suspendue pendant la migration du curseur puis relancée.
- **Restent à faire** : réglages Supabase Auth du projet hébergé (redirection `/espace/profil`, changement de mot de passe
  sécurisé, règle de 10 caractères, gabarit d’invitation commun) ; textes juridiques à compléter avant l’ouverture de
  l’inscription (fermée ; ouverture : `SIGNUP_OPEN` d’Identités et variable GitHub `SIGNUP_OPEN`).
- **Clés posées le 11 décembre 2026** : Turnstile et Resend dans Secret Manager, lues par Identités (courriels actifs),
  clé de site dans la variable GitHub `TURNSTILE_SITE_KEY` de l’environnement production.

**Contenus V4 et pédagogie** (EVO-040, 041, 043, 044, 046), sur `develop` depuis le 23 novembre 2026 :
- V4 officielle A1 et A2 : 43 modules, 358 activités, 590 questions typées, 43 missions, 862 mots de lexique,
  134 illustrations, voix A1 ralenties, ordre des modules revu.
- Exercices variés (compléter, remettre en ordre, associer, dictée, répétition orale validée avec trois essais puis « à revoir »),
  corrigé par question après la remise (le modèle oral se réécoute dans le corrigé), missions remises dans l'application avec
  retour du professeur, lexique par module.

**Correctifs P1** (EVO-038, 039, 042), sur `develop` le 24 novembre 2026 :
- Débutant (départ A0, déclaré ou choisi par le professeur) : ni diagnostic ni bandeau ; les routes du diagnostic répondent 409.
  Un professeur qui veut faire passer le diagnostic à un faux débutant choisit le départ A1 ou déclare les modules acquis.
- Le professeur voit en direct l'accueil de l'élève (langue, test ou débutant déclaré, objectif, jours, planning) et son
  parcours dès le brouillon, sans attendre la synchronisation du Suivi ; la vue reste servie si Apprentissage est indisponible.
- Événements : lecture des tables de sortie sans perte (curseur par transaction), état de l'objectif porté par la validation
  du planning, reprise prévue annoncée et visible dans le Suivi, projections du Suivi indépendantes de l'ordre d'arrivée.

**Manquements similaires corrigés** (revue du 24 novembre 2026) :
- Transcriptions des exercices (réponses des dictées) servies à tout élève par la route publique des leçons ; corrigé détaillé du
  diagnostic obtenu en le remettant comme exercice ; corrigé des versions au brouillon.
- Remise d'évaluation perdue si Apprentissage était indisponible à cet instant : accusé de réception et renvoi automatique.
- Compteur « Copies à corriger » (missions et répétitions comprises, tous niveaux), élève en pause compté « à relancer »,
  fiche élève mêlant chiffres en direct et chiffres périodiques (fraîcheur désormais affichée).
- Fuseau horaire : un élève hors d'Europe ne pouvait pas valider son objectif le soir (jour de Paris côté serveur).
- Bibliothèque : état réel des missions ; « Débutant » au lieu de « A0 » dans les contrats.

**À surveiller après le déploiement** : ordre migrations, services (Suivi juste après la migration du curseur), passerelle, front,
puis import de la V4 par l'administration ; mesurer la durée de l'import et de la publication d'une version V4 (délais de 7 s
entre services et de 10 s au Worker) et celle de la vue d'ensemble de l'administration avec une cinquantaine d'élèves.

**Ciné-club : s'entraîner avec un film** (EVO-055), sur `develop` le 24 novembre 2026 :
- Les trois films *Nicos Weg* de la Deutsche Welle (A1, A2, B1), lus dans le **lecteur YouTube officiel** seulement (domaine
  youtube-nocookie, chargé après consentement de l'élève) ; rien n'est téléchargé ni recopié ; questions, contextes et
  mots-clés originaux LinguaKlar ; crédit DW et lien vers son cours gratuit.
- **Facultatif** (hors parcours, contrat et durées) : bibliothèque « Ciné-club » par niveau ; séquence en trois temps
  (avant : contexte et mots-clés ; regarder : lecteur et carnet à côté ; après : questions corrigées une à une).
- **Carnet de mots** de l'élève (films, lexique des modules, saisie libre), visible par son professeur ; base des futures
  cartes de révision (EVO-047).
- **Professeur** : séquences faites, scores et mots notés dans la fiche élève ; « Proposer une séquence » à un élève.
- **Éditeur** : films et séquences, aide « Prendre le temps actuel » pour fixer les bornes en regardant.
- Contenus : A1 15 séquences (119 questions), A2 14 (112), B1 14 (112).
- **À faire par l'administration** : vérifier les bornes des 43 séquences dans l'éditeur (toutes approximatives, calculées
  d'après les durées des épisodes publiées par la DW) et la durée exacte des films, puis les reporter dans les sources.
- **À faire par le responsable produit** : la DW encourage l'usage de *Nicos Weg* en classe mais ne publie pas de licence
  pour une plateforme tierce ; demander une confirmation écrite à la DW (bildung@dw.com) avant une ouverture publique ou
  payante (droits possibles de tiers : Bundesagentur für Arbeit, Cornelsen) ; relecture humaine des questions A2 et B1
  signalées par le lot de contenus.

**Cours B1 et B2 complets** (EVO-051), sur `develop` le 24 novembre 2026 (commits 9b5551c, 1d9d048, 81ba40e, fb0f20f) :
- **Niveaux dynamiques** : vitrine, accueil, test de niveau, objectif, bibliothèque, questionnaire du professeur, indicateurs
  et contrats lisent les niveaux publiés du catalogue ; un niveau publié apparaît partout sans modifier le code.
- **Manière de faire cours adaptée aux niveaux B** : 12 thèmes de deux modules (thème : textes et écoutes longs avec
  stratégie, grammaire découverte puis consolidée, collocations et formules d'usage ; atelier : médiation, entraînement au
  format d'examen, un écrit et un oral notés sur grille). Consignes en allemand simple avec la traduction française (B1),
  en allemand avec l'aide française repliée (B2).
- **Rôle du professeur** : missions notées critère par critère sur 20 points, décision préremplie à 60 % ; auto-évaluation
  pour l'élève autonome sans correcteur ; moyenne par critère dans la fiche élève.
- **B1** : 24 modules, 216 activités, 2 966 min, 940 questions, 24 missions, 494 mots, 283 sons, 52 images.
- **B2** : 24 modules, 204 activités, 3 050 min, 906 questions, 24 missions, 495 mots, 185 sons, 60 images ; palier B2 du
  test de niveau.
- Durées conseillées : 7 mois au rythme standard, 2 en intensif, pour chacun des deux niveaux.
- **À faire par le responsable produit** : relecture par un germanophone d'au moins 20 % des modules et de toutes les
  évaluations avant publication ; décision sur les six écoutes authentiques de la Wikipédia parlée (Commons refuse le
  téléchargement automatique : téléchargement manuel des six fichiers, ou identification conforme à la politique de
  Wikimedia), lues en synthèse en attendant.
- **Déploiement** : catalogue et front avant l'import B1/B2 (critères de mission, balisage bilingue) ; import des
  niveaux B1 et B2 par l'administration (`publier-production.ps1`), palier B2 du test avec la publication du B2.

**Pédagogie et échanges** (EVO-045, 047, 011, 012, 013, 015), sur `develop` le 9 décembre 2026 :
- **Espace exercices** (EVO-045), hors parcours et contrat, par niveau et par compétence (vocabulaire, grammaire, lecture,
  écoute, prononciation, écrit, oral) : 290 séries et 60 productions (2 420 questions, dont 48 dictées et 142 répétitions
  validées), et 8 modèles d'épreuves de type certification (104 parties, 380 questions, 40 productions), deux par niveau
  de A1 à B2, avec durée, barème et seuil par épreuve. Corrigé question par question après la remise, y compris pour
  « S'entraîner au bilan » ; écrits et oraux corrigés sur grille par le professeur ou le correcteur. Progression par
  compétence, recommandations sur l'accueil de l'élève, onglet « Entraînement » de la fiche élève, séries proposées par le
  professeur. Les banques sont des versions d'un genre propre (`practice`, `certification`) : elles n'apparaissent jamais
  comme des cours et ne s'attribuent pas comme un cours. Mention « format de type Goethe-Zertifikat, telc, ÖSD » sans
  logo ; « LinguaKlar n'est affilié à aucun organisme certificateur » ; formats imités, aucun sujet officiel lu ni repris.
- **Médias des banques** : 446 sons (voix Kerstin et Thorsten et leurs variantes, contrôlés par reconnaissance vocale),
  204 images dont 23 photos Wikimedia Commons ; 6 textes Wikinews adaptés (CC BY 2.5) ; chaque fichier libre est crédité
  dans un registre. Prononciation de « Kurs » corrigée dans toute la synthèse (54 sons de cours refaits).
- **Cartes de révision** (EVO-047) : jeu de cartes par élève tiré des mots appris et du carnet (sens, genre, prononciation),
  répétition espacée (SM-2 simplifié, jour de Paris), cartes du jour dans la révision de chaque module (durée inchangée)
  et page « Mes cartes ».
- **Messagerie** (EVO-012) : fils encadrés élève ↔ professeur référent, élève autonome ↔ correcteur désigné, tout élève ↔
  « L'équipe LinguaKlar » ; texte seul (2 000 caractères), « Lu » sur le dernier message, non-lus, boîte de réception du
  professeur ; les encouragements existants deviennent les premiers messages des fils.
- **Questions sur le cours** (EVO-013) : question rattachée à un bloc, une question ou un média d'une activité, retrouvée
  dans toute version du cours ; réponse du référent, du correcteur ou de l'administration, affichée sous l'élément.
- **Notifications** (EVO-011) : cloche dans la barre du haut ; « À traiter » compté en direct (contrats, corrections,
  questions, messages) et avis tirés des événements (planning modifié, mission corrigée…) ; préférences par type.
- **Profil** (EVO-015) : page « Mon profil » pour tous (nom, photo réencodée sans métadonnées, présentation, champs du
  professeur, préférences de notification) ; e-mail avec double confirmation et mot de passe (10 caractères, lettres et
  chiffres) changés par Supabase Auth seulement ; photo retirable par l'administration.
- **Recette** : services, contrat 1.14.0, recette complète sur base neuve (messages, questions, cloche, cartes, profil,
  espace exercices avec une banque d'essai).
- **À faire par le responsable produit** : relecture par un germanophone des séries signalées et de toutes les épreuves de
  certification, écoute de quelques sons douteux (liste tenue par l'équipe) ; décision : le corrigé de « S'entraîner au
  bilan » montre les réponses du bilan intermédiaire du parcours (même définition).
- **Déploiement** : migrations, puis services (Médias appelé par Identités, Catalogue appelé par Suivi), passerelle et
  front ; réglages Supabase Auth de production (redirection vers `/espace/profil`, changement de mot de passe sécurisé,
  règle de 10 caractères) ; espace Storage des photos de profil ; puis import des banques par l'administration
  (`publier-production.ps1`, mis à jour pour B1, B2, le Ciné-club et les banques).

**Séances du professeur, confiance et examens** (EVO-014, 048, 049, 016, 017, 019), sur `develop` le 10 décembre 2026 :
- **Séance du professeur** (EVO-014) : le professeur référent ou l’administration ouvre une séance à venir de l’élève :
  changer sa date, avancer, reporter ou retirer une activité, ajouter une activité, un module ou une ressource, joindre une
  note (500 caractères) ; chaque modification passe par une proposition à valider et survit aux replanifications, et
  « Modifications du professeur » permet de l’annuler plus tard. « Mes ressources » : document PDF, image, son, lien ou
  consigne, réutilisables pour plusieurs élèves, archivables (fichiers privés, adresses signées pour ses élèves seulement,
  500 Mo et 300 fichiers par professeur). Cours proposé hors planning, sans effet sur le contrat ni les durées. Côté élève : badge
  « Modifiée par votre professeur », note au-dessus de l’activité, ressource affichée, carte « Proposé par votre
  professeur » sur l’accueil et avis dans la cloche.
- **Signalements** (EVO-048) : bouton « Signaler » dans chaque activité (toute l’activité ou un élément choisi), sur un
  message et dans le menu du compte pour un écran ; catégorie, extrait, texte et contexte technique joint. « Mes
  signalements » pour l’auteur ; file de l’administration (nouveaux, en cours, traités) avec réponse, note interne,
  résolution, rejet, réouverture et masquage d’un message ; compteur dans la cloche et avis de réponse. Pendant un examen,
  le signalement reste permis (lu par l’administration seule), les questions sur le cours sont refusées. Limites : 10 par
  jour, 3 ouverts au plus par auteur sur un même élément.
- **Suppression d’un compte** (EVO-049) : demandée par l’utilisateur (adresse retapée, mot de passe redemandé), effective
  14 jours après, annulable d’ici là ; ou faite par l’administration (dans 14 jours ou immédiatement). Effacement
  orchestré par Identités dans tous les services et les espaces de fichiers, puis dans Supabase Auth ; les chiffres sont
  gardés sous un identifiant anonyme, les messages restent sous « Ancien membre ». Jamais le dernier administrateur ; un
  professeur qui a encore des élèves attend leur réaffectation. Export JSON de ses données (« Télécharger mes données »),
  fichiers listés sans être joints.
- **Inscription publique** (EVO-016) : page `/inscription` pour l’élève autonome et le professeur de 15 ans et plus
  (rôle, langue à drapeaux, conditions, anti-robot Turnstile) ; adresse vérifiée par le lien d’activation existant ;
  compte « en attente » jusqu’à la validation par l’administration (onglet « Demandes » de Utilisateurs, compteur et
  retard dans la cloche) ; refus ou retrait : compte effacé tout de suite. Pages Conditions d’utilisation et
  Confidentialité, acceptation des nouvelles versions par les comptes existants. Supabase Auth reste fermé aux
  inscriptions directes. Inscription **fermée par défaut** (`SIGNUP_OPEN`) tant que les textes ne sont pas validés.
- **Courriels** (Resend) : inscription validée ou refusée, suppression programmée ou effectuée.
- **Examens de passage** (EVO-017) : 12 sujets originaux (3 par niveau, A1 à B2 : 570 questions, 60 productions,
  174 sons, 39 images), au format de type certification (Lesen, Hören, Schreiben, Sprechen ; 80 min d’épreuves en A1,
  105 en A2, 180 en B1, 195 en B2). Sujets scellés, servis nulle part ailleurs ; chronomètre strict par épreuve tenu par
  le serveur, deux écoutes par support, ni aide ni corrigé ; 60 % exigés dans chaque épreuve ; le niveau suivant s’ouvre
  après la réussite, le professeur ou l’administration peut toujours forcer le passage ; nouvel essai après 7 jours sur
  un sujet pas encore passé. Un niveau sans banque publiée garde l’examen de fin de niveau actuel.
- **Équivalences** (EVO-019) : certificats correspondants rangés sur chaque niveau du catalogue et modifiables dans
  l’éditeur ; allemand A1 à B2 posés (Goethe-Zertifikat, telc, ÖSD ; TestDaF au B2, « couvre plusieurs niveaux ») ;
  affichés sur la vitrine, au choix de l’objectif, sur le parcours, dans l’espace exercices, à l’examen de passage et
  dans la fiche élève, toujours « indicatifs », sans logo, avec la mention de non-affiliation.
- **Recette** : services, contrat 1.15.0 (180 routes), 100 tests de l’interface, recette complète sur base neuve.
- **À faire par le responsable produit** : valider les textes juridiques (provisoires) avant d’ouvrir l’inscription ;
  relecture par un germanophone des 12 sujets et écoute des sons signalés (liste tenue par l’équipe) ; vérifier sur le
  site des organismes les intitulés « à vérifier » avant de les ajouter (versions pour les jeunes, DTZ, déclinaisons
  professionnelles, correspondance TestDaF). Décisions à confirmer : images WebP nettoyées mais pas réencodées ; fichiers
  d’une ressource archivée gardés et comptés dans les 500 Mo ; écoutes comptées par le navigateur seulement.
- **Déploiement** : migrations, services, passerelle et front ; variables `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`,
  `MAIL_FROM`, `SIGNUP_OPEN` (fermée) ; délai de 300 s pour Identités et tâche Cloud Scheduler
  `linguacap-identity-daily` (traitement quotidien à 3 h : suppressions échues, demandes d’inscription expirées et purgées) ; espace Storage des ressources
  du professeur ; puis import des examens de passage par l’administration (`publier-production.ps1`).

**Examens blancs, certificat, suiveurs et annuaire** (EVO-018, 020, 021, 022, 023), sur `develop` le 10 décembre 2026 :
- **Examens blancs** (EVO-018, 020) : 8 sujets originaux LinguaKlar au format exact de huit certificats (telc Deutsch A1,
  A2, B1 et B2 ; ÖSD Zertifikat A1, A2 et B2 ; Zertifikat B1 commun au Goethe-Institut et à l’ÖSD), 99 sons, 17 images.
  Passés librement dans l’espace exercices : épreuves dans l’ordre du format, chronomètre tenu par le serveur, pause,
  oral à la suite ou dans les 24 h avec préparation en plein écran, liste de mots des Sprachbausteine ; règle de
  réussite du format (60 %, seuil retenu par LinguaKlar) ; corrigé détaillé après la remise ; productions corrigées par le
  référent ou le correcteur, ou auto-évaluées (« estimation personnelle ») selon le réglage « Productions d’entraînement
  en auto-évaluation » de la fiche élève. Les 8 modèles de l’espace exercices se passent aussi en conditions réelles. Le
  professeur peut proposer un sujet à un élève. Nom exact du format, sans logo, « Sujet original LinguaKlar » et mention
  de non-affiliation. Le créneau qui valide un niveau s’appelle désormais « Examen de passage » ou « Examen de fin de
  niveau ».
- **Objectif « certificat »** (EVO-021) : au choix de l’objectif, au contrat et à l’avenant, l’élève vise un certificat
  (le niveau en découle) et peut indiquer sa date de session ; le parcours planifie deux examens blancs au format dans le
  dernier niveau, avant l’examen de passage ; objectif affiché à l’accueil, au planning, au contrat et dans la fiche
  élève. Sans sujet au format exact, les sujets qui préparent la même famille puis les modèles LinguaKlar prennent le
  relais.
- **Suiveur** (EVO-022) : rôle « Suiveur » (parent, tuteur), invité par l’élève, son professeur ou l’administration ;
  lien accepté des deux côtés, adulte déclaré ; espace en lecture (progression, séances, résultats, objectif, examens
  blancs, jamais le contenu des productions) ; fil de messages avec l’élève (lecture seule pour l’administration, fermé
  au professeur) ; synthèse hebdomadaire. Élève de moins de 15 ans : le lien posé par le référent est actif d’emblée et
  l’élève ne peut pas le retirer. Lien retiré : le fil reste lisible par l’élève. Compte du suiveur supprimé : ses
  messages restent sous « Ancien suiveur ».
- **Annuaire des professeurs** (EVO-023) : réservé aux élèves autonomes connectés ; fiches factuelles (langues, niveaux,
  présentation, disponibilités), sans avis ni tarif ; seuls les professeurs « disponibles », avec une présentation
  suffisante et des places, y figurent ; une demande à la fois ; le professeur l’accepte ou la refuse dans « Mes élèves ›
  Demandes » ; l’acceptation rattache l’élève et soumet son contrat au professeur (« Contrat transmis à la reprise du
  suivi »). L’administration peut masquer une fiche.
- **Corrections** : pendant un examen (de passage ou blanc), une réponse lente du serveur ne peut plus effacer une saisie
  ni deux enregistrements arriver dans le désordre ; l’avenant proposé par un élève déjà sous contrat est présenté
  correctement au professeur ; les copies d’examen blanc comptent avec les copies à corriger.
- **Recette** : services, contrat 1.16.0 (211 routes, 249 opérations), 123 tests de l’interface, recette complète sur
  base neuve (45 parcours, API et mobile à 390 px).
- **Limites connues** : un parcours préparé par le professeur reçoit un certificat par avenant ; un examen blanc remis
  pendant l’auto-évaluation revient dans les corrections si le réglage est retiré ; la synthèse vocale n’imite pas les
  accents autrichien et suisse (la couleur régionale des sujets ÖSD tient au lexique).
- **À faire par le responsable produit** : relecture par un germanophone des 8 sujets et écoute des sons signalés (liste
  tenue par l’équipe) ; 8 sujets au lieu des 10 décidés, Goethe-Zertifikat A2 et B2 retirés faute de pouvoir confirmer
  leur structure sur une page publique (goethe.de refuse l’accès automatique), à rouvrir si le format est confirmé ;
  compléter les textes juridiques pour le suiveur et les élèves de moins de 15 ans (messages entre un adulte et un
  mineur) ; confirmer le libellé « Ancien suiveur » ; prévenir les professeurs du pilote qu’ils apparaîtront dans
  l’annuaire et leur faire relire leur présentation.
- **Déploiement** : migrations `20261211000100` à `20261211000700` et droits SQL ; services dans l’ordre Catalogue,
  Évaluations, Apprentissage, Identités, Suivi, passerelle, puis interface ; aucun secret ni tâche planifiée nouveaux ;
  vérifier que le modèle d’invitation Supabase convient à un suiveur ; import des examens blancs en brouillon
  (`publier-production.ps1`), publiés après relecture.
