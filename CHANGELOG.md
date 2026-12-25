# Journal des versions de LinguaKlar

LinguaKlar (« klar » : clair, en allemand) s’appelait LinguaCap jusqu’au 21 décembre 2026 ; les versions du
21 décembre 2026 l’ont nommé, par erreur, « LinguaKarl ». Les versions antérieures gardent leur nom d’alors.

Chaque mise en production importante porte une **étiquette Git annotée** `vAAAA.MM.JJ.N` (date de la mise en production,
puis son numéro dans la journée) posée sur le commit publié, et une **version GitHub** du même nom. Le message de
l’étiquette reprend le contenu ci-dessous : fonctionnalités (numéros du backlog `EVO-…`), version du contrat d’API et
migrations ajoutées. Liste des étiquettes : `git tag -l "v*" --sort=-creatordate` ; contenu d’une version :
`git show v2026.12.16.2` ; différences entre deux versions : `git log --oneline v2026.12.16.1..v2026.12.16.2`.

## Revenir à une version précédente

La base de données n’avance que par migrations : on ne les défait pas. Chaque migration ajoute (tables, colonnes,
droits) sans casser l’existant, si bien qu’un code plus ancien tourne sur un schéma plus récent. Corriger une migration,
c’est en écrire une nouvelle.

1. **En urgence, un service seulement (quelques secondes)** : Cloud Run garde les révisions précédentes, nommées
   `linguacap-<service>-ci-<7 premiers caractères du commit>-…`. Trouver la révision du commit de la version voulue
   (`git rev-parse --short v2026.12.16.1`), puis :
   ```
   gcloud run revisions list --service linguacap-identity --project linguacap-prod-dvfjor --region europe-west1
   gcloud run services update-traffic linguacap-identity --to-revisions <révision>=100 --project linguacap-prod-dvfjor --region europe-west1
   ```
   Un service non republié par une version garde la révision de la version précédente. La prochaine mise en production
   rend le trafic à la nouvelle révision.
2. **En urgence, l’interface** : le Worker Cloudflare (`workers/web-proxy`) porte l’interface ;
   `npx wrangler deployments list --config workers/web-proxy/wrangler.jsonc`, puis
   `npx wrangler rollback <identifiant> --config workers/web-proxy/wrangler.jsonc`.
3. **Durablement (recommandé)** : sur `develop`, annuler les commits fautifs (`git revert <premier>^..<dernier>`) ou
   reprendre des fichiers d’une version (`git checkout v2026.12.16.1 -- <chemins>`), laisser passer la CI et la recette,
   puis envoyer sur `production` : le déploiement automatique republie ce qui a changé. Ne jamais forcer la branche
   `production` (`push --force`) : le plan de déploiement se compare à la dernière publication réussie.

## Versions

**Nouveautés pour les utilisateurs (EVO-139).** À chaque mise en production, ajouter l’entrée correspondante en tête de
`linguacap-react/src/features/update/release-notes.ts` : étiquette `vAAAA.MM.JJ.N`, date, titre court et, pour chaque
profil concerné (tout le monde, élève, professeur, école, administration, suiveur, testeur), quelques nouveautés en
phrases simples, sans numéro `EVO-…` ni jargon ; puis leur traduction anglaise dans `linguacap-react/src/i18n/en.json`
(`node scripts/i18n-extract.mjs` doit finir sur « 0 sans traduction »). La fenêtre « LinguaKlar a été mis à jour » les
présente selon le profil, et la page « Nouveautés » (`/espace/nouveautes`, `/nouveautes`) en garde l’historique.

## v2026.12.25.1 — Défi du jour, nouveaux jeux et jeux refaits

Mise en production du 25/12/2026 · commit `d95b231` · contrat 1.37.0

- **EVO-144** · Messages de l’équipe LinguaKlar à tout compte (élève, professeur, suiveur, école) dans la conversation « L’équipe LinguaKlar » ; l’équipe voit l’administrateur auteur, sauf le supra ; droit délégable « Écrire aux utilisateurs » (`messages.team`)
- **EVO-145** · Conversations en trois onglets (Personnes, Groupes, École), messages entre élèves, fil de l’école, « … est en train d’écrire » sur l’aperçu
- **EVO-146** · Notifications en vignettes dans l’appli, cloche animée, rien pendant une séance, un exercice, un examen ou une partie (résumé à la fin) ; inventaire complet des notifications (`docs/NOTIFICATIONS.md`, contrôlé en CI)
- **EVO-148** · Formulaires soignés sur toute l’application ; **EVO-150** · reprise de l’UX des interfaces ajoutées depuis la dernière refonte
- **EVO-149** · Inscription sans question en double, lien professionnel facultatif, bandeau des comptes à valider par l’équipe ; comptes invités autrement que par l’administration validés par l’équipe
- **EVO-151** · Profil d’un camarade (progression, meilleurs scores, bilan des défis), défi en différé ou en direct (2 minutes pour accepter)
- **EVO-152** · « Mes progrès » (statistiques et résultats) ; **EVO-153** · calendrier jour, semaine, mois, liste (séances, rencontres, quiz LinguaKlar, défis, examens blancs)
- **EVO-154** · Tous les jeux en direct (partie rapide de 2 à 4 élèves, défi en direct, progression des adversaires en temps réel) ; jeux de « Mes cartes » dans « Jeux » ; **EVO-155** · quiz de 5, 10 ou 20 questions
- **EVO-156** · Banques de questions des quiz LinguaKlar par niveau, versionnées, éditeur et import ; **EVO-157** · jeux construits à partir des cours publiés du niveau
- **EVO-158** · Jeux de classement : Genre avancé, Pluriels, Prépositions et cas, Verbes ; **EVO-159** · jeux de grille : Stadt, Land, Fluss, Conjugaison, Déclinaison ; **EVO-160** · jeux de lettres : Moisson de mots, Mot-fleuve, Lettres mêlées, lexique LinguaKlar par niveau, « Ce mot existe ? »
- **EVO-161** · Défi LinguaKlar du jour (17 h, par niveau, ouvert 24 h, classement du niveau) et défis envoyés par l’administration (droit « Quiz LinguaKlar » élargi aux jeux)
- **EVO-147** · Tous les jeux refaits : Paires cachées (6, 8 ou 10 paires, coup de pouce), Der, die, das chrono, Mot mystère du jour (indice, statistiques), Phrase en désordre (places justes, indice), Relier les mots et Contre-la-montre, Écrire le mot (presque juste expliqué, indice) et Écoute (écoute lente), quiz en direct (réponses lettrées A à D), quiz LinguaKlar et parties rapides ; présentation commune (un seul « Quitter la partie », mêmes verdicts, barre du bas masquée pendant une partie, fins avec les mots à revoir et le son du cours)
- Import des examens de passage et des examens blancs débloqué : la forme bilingue des consignes (consigne allemande ajoutée, ou « allemand [fr] français » séparé en deux champs) et la mention de non-affiliation du format ne font plus un autre sujet sous un numéro publié ; questions, corrigé, barème et format comptent toujours
- Phrase en désordre en anglais : le mot allemand annoncé au lecteur d’écran reste tel quel
- Textes juridiques du 26/12/2026 (validation des comptes invités, messages de l’équipe, profil des camarades, défis et parties en direct, défi LinguaKlar du jour), à accepter une fois

Migrations ajoutées : `20270110000100` (Identités : droit `messages.team`), `20270110000200` (Suivi : messages de l’équipe, lectures du fil d’école), `20270111000100` (Suivi : lien des messages entre élèves), `20270112000100` (Évaluations : duels et parties à longueur choisie), `20270112000200` (Apprentissage : parties en direct des jeux), `20270114000100` (Identités : inscription sans langues), `20270117000100` (Catalogue : banques de questions), `20270118000100` (Catalogue : réservoirs des jeux), `20270118000200` (Apprentissage : défis du jour), `20270119000100` (jeux de classement), `20270120000100` (jeux de grille), `20270121000100` (lexique, mots signalés, jeux de lettres), `20270122000100` (mot signalé depuis le Mot mystère)

## v2026.12.22.8 — Quiz LinguaKlar et parties rapides

Mise en production du 22/12/2026 · commit `b643ca1` · contrat 1.37.0

- **EVO-140** · Quiz « LinguaKlar » ouverts à tous les élèves d’un niveau : automatiques le lundi, le mercredi et le vendredi à 19 h (heure de Paris), salle ouverte 15 minutes avant, sans animateur ; rejouables 7 jours dans un classement séparé ; programmés, prévisualisés ou annulés par l’administration avec le droit délégable « Quiz LinguaKlar » (`quizzes.linguaklar`)
- **EVO-141** · Parties rapides de 2 à 4 élèves du même niveau : invitations progressives (élèves connectés tout de suite, notification sur l’appareil au bout de 30 s, deux par jour au plus, jamais entre 21 h et 8 h), parcours enregistré anonyme d’un vrai joueur au bout de 2 minutes ; joueurs affichés « Prénom I. »
- Textes juridiques du 25/12/2026 (quiz LinguaKlar, parties rapides, nouvelle section « Professeurs et certificats »), à accepter une fois

Migrations ajoutées : `20270109000100` (Évaluations : quiz automatiques, salles des parties rapides), `20270109000200` (Suivi : invitations aux jeux), `20270109000300` (Identités : droit `quizzes.linguaklar`)

## v2026.12.22.7 — Rappel des rencontres à programmer

Mise en production du 22/12/2026 · commit `64f9f47` · contrat 1.37.0

- **EVO-143** · Bandeau permanent (sans fermeture) sur l’accueil du professeur tant qu’un de ses élèves n’a aucune rencontre en visio prévue dans les 7 jours : nombre, noms, état (proposition à examiner, en attente, suspendue) et bouton « Programmer » qui ouvre la proposition prête dans la fiche de l’élève ; route `GET /learning/meetings/to-plan`
- Avis du lundi à partir de 9 h (heure de Paris, rattrapé jusqu’au dimanche) : « N élèves sans rencontre prévue cette semaine », sans nom d’élève, une fois par professeur et par semaine, aussi en notification sur l’appareil ; masquable avec les avis des rencontres

Aucune migration.

## v2026.12.22.6 — Titre de professeur plus transparent

Mise en production du 22/12/2026 · commit `c7e97b9` · contrat 1.37.0

- **EVO-142** · Exemption du certificat d’un professeur par un administrateur : droit délégable « Exempter un professeur du certificat » (donné et retiré par le chef et le supra), niveau le plus haut enseigné (A1 à B2) et motif obligatoires, retrait par le chef ou le supra, journal et export
- « Professeur en attente de certificat » visible de l’élève (accueil, messagerie, contrat, annuaire à la place de « Certifié ») et du suiveur ; avis au rattachement et à l’obtention du titre
- Délai du certificat d’un professeur affiché dans ses rappels

Migration ajoutée : `20270107000100` (exemptions du certificat, avis du titre, droit `certificates.exempt`)

## v2026.12.22.5 — Messagerie plus confortable sur téléphone

Mise en production du 22/12/2026 · commit `6064a32` · contrat 1.37.0

- Messagerie sur téléphone : émojis et pièce jointe dans le champ (une bulle de 50 px, comme une messagerie de téléphone), texte en 16 px (pas de zoom sur iPhone), bouton Envoyer rond à la hauteur de la bulle, panneau des émojis au-dessus de la bulle ; sur ordinateur, barre inchangée
- Texte tapé dans la barre de message en graisse normale (il s’affichait en demi-gras)

Aucune migration.

## v2026.12.22.4 — Rencontres en visio, notifications de tout sur l’appareil, nouveautés

Mise en production du 22/12/2026 · commit `7fc136f` · contrat 1.37.0

- **EVO-137** · Rencontres en visio facultatives prof-élève : première rencontre et rythme proposés après le contrat, lien de visio donné par le professeur (Google Meet, Zoom, Teams…, sans logo de marque), agenda, déplacement et annulation, rappels la veille et 15 minutes avant, présence et court compte rendu ; régularité dans les statistiques ; synthèse du suiveur pour un élève de moins de 15 ans
- **EVO-138** · Tout ce qui s’affiche dans l’appli part aussi en notification sur l’appareil hors connexion : messages de groupe (sans leur texte), tous les « À traiter » selon les droits, début d’un quiz en direct, contrats à décider, demandes pour rejoindre une école, exercices et séquences proposés ; réglages « Jeux et défis » et « Parcours »
- **EVO-139** · Nouveautés à chaque mise à jour, selon le profil, dans la fenêtre « LinguaKlar a été mis à jour » et la page « Nouveautés » (`/espace/nouveautes`, `/nouveautes`)
- Pictogramme LinguaKlar à la place des étoiles scintillantes (fenêtre de mise à jour, « Vous avez dit, nous avons fait »)
- Textes juridiques du 24/12/2026 (rencontres en visio), à accepter une fois

Migrations ajoutées : `20270104000100` (rencontres), `20270105000100` (notifications sur l’appareil : `push_queue.ref_id`, `push_attention`, déclencheurs des groupes et des parties)

## v2026.12.22.3 — Messagerie, classes, jeux et quiz en direct

Mise en production du 22/12/2026 · commit `250bc14` · contrat 1.37.0

- **EVO-129** · Messagerie complète : « en train d’écrire », émojis et réactions, réponse à un message, groupes de discussion, pièces jointes privées (10 Mo) ; messages privés ouverts aux élèves de moins de 15 ans
- **EVO-120** · Classes du professeur et de l’école (par niveau visé ou atteint) : membres qui se voient, progression, classement, conversation de classe ; **EVO-126** · ressources et quiz partagés entre les professeurs d’une école, avec historique
- **EVO-121** · Jeux : scores, meilleurs scores, classements de classe et d’école, défis en différé ; **EVO-123** · nouveaux jeux : Paires, Der/die/das chrono, Mot mystère du jour, Phrase en désordre ; **EVO-124** · cartes : mémorisation FSRS et réglages personnels
- **EVO-122** · Quiz en direct façon Kahoot : créé par LinguaKlar depuis les cours ou par le professeur, code de partie, écran de l’animateur et des joueurs
- Textes juridiques du 23/12/2026 (classes, groupes, jeux, quiz ; moins de 15 ans : tout le social), à accepter une fois

Migrations ajoutées : `20261231000300` à `000700` (messagerie), `20270101000100` à `000400` (classes, ressources d’école), `20270102000500` et `000600` (jeux, cartes FSRS), `20270103000700` et `000800` (quiz en direct)

## v2026.12.22.2 — LinguaKlar, nouveau domaine, certificats

Mise en production du 22/12/2026 · commit `da9a2d4` · contrat 1.37.0

- **EVO-136** · Nom définitif : LinguaKlar (« klar » : clair, en allemand) au lieu de « LinguaKarl » ; logo « Klar » (pied des lettres arrondi) ; textes juridiques du 22/12/2026, à accepter une fois
- **EVO-113** · Nouveau domaine linguaklar.emichfer.org ; l’ancien domaine redirige chaque page (301), garde l’API et retire son service worker
- **EVO-108 à EVO-111** · Certificats LinguaKlar vérifiables par code et QR code ; professeurs certifiés (B1 au moins, niveaux strictement inférieurs, correction indépendante des examens de passage) ; certificats externes vérifiés par l’administration ; 30 jours et rappels pour les professeurs déjà inscrits ; « Devenir professeur »
- **EVO-134** · Comptes invités (élèves invités par un professeur ou une école, professeurs d’école, suiveurs, testeurs) validés par l’administration
- **EVO-117** · Invitation d’une école à son image (logo, « avec LinguaKlar », couleur de l’école)
- **EVO-135** · Avis, rappels et messages aussi en notification push quand l’utilisateur n’est pas sur l’appli, regroupés
- **EVO-128** · Consignes des exercices en allemand avec « Traduire » ; langue choisie au début de chaque cours (A1 en français, A2 et plus en allemand par défaut)
- **EVO-119** · Aide contextuelle (« Revoir l’aide plus tard », « Je maîtrise déjà ») ; **EVO-127** · avis facultatifs en fin de module, de séance ou de jeu et à la première utilisation ; **EVO-130** · « Mes statistiques » de l’élève
- **EVO-131** · Numéros des séances continus après une replanification ; **EVO-132** · « tirer pour actualiser » dans le navigateur ; **EVO-115** · installation sur ordinateur ; **EVO-116** · logo de l’école dans la bande repliée, logo aligné ; **EVO-118** · nouveau contrat proposé après un contrat terminé ; **EVO-125** · mise à jour annoncée avec sa version ; **EVO-133** · qui a marqué quoi dans les tests

Migrations ajoutées : `20261226000100` à `000400` (certificats, nom LinguaKlar), `20261227000100` (marques des tests), `20261228000100` et `000200` (comptes invités, push), `20261230000100` et `000200` (aide, avis), `20261231000100` et `000200` (consignes en allemand)

## v2026.12.22.1 — Micro : entendu sans parler fort

Mise en production du 22/12/2026 · commit `3efd0d3` · contrat 1.36.0 (inchangé)

- **EVO-114** · Micro : l’élève est entendu sans parler fort. Sur ordinateur (Chrome, Edge et les navigateurs Chromium à partir de la version 135), l’application ouvre elle-même le micro avec le gain automatique, la réduction du bruit et l’annulation d’écho, amplifie encore la voix faible (jusqu’à seize fois) et donne ce son à la reconnaissance vocale. Mesuré sur Chrome 158 avec une voix rejouée par un micro simulé : phrase reconnue en entier avec une voix mille fois plus faible que la normale
- Dans tous les exercices oraux (répétition des modules, lettres et répliques de l’écoute suivie, cartes) : anneau du micro au niveau de la voix, « Je vous écoute… » dès la voix captée, élève qui parle encore jamais coupé, « entendu mais pas compris » distinct de « rien entendu » ; plus aucun message ne demande de parler plus fort
- Mode de secours sans reconnaissance vocale : la voix basse est entendue aussi
- Garde-fou hors de Google Chrome : si la piste ne rend aucun texte alors que l’élève parle, la même écoute reprend par le micro du navigateur
- Android, iPhone et iPad : reconnaissance du système, inchangée
- Interface seule : aucun service republié, aucune migration ; contrat inchangé (1.36.0)

Migrations ajoutées : aucune

## v2026.12.21.2 — Écoles, vague 2, et référencement Google

Mise en production du 21/12/2026 · commit `a4e7005` · contrat 1.36.0

- **EVO-103** · Élèves rattachés à l’école de leur professeur (demandes reçues et futures comprises), avertissement avant de rejoindre ou de créer une école ; au départ d’un professeur, ses élèves restent dans l’école avec le principal ; un élève quitte l’école en mettant fin à l’accompagnement
- **EVO-104** · Le principal invite des professeurs par e-mail (compte ouvert directement dans l’école, ou invitation acceptée par un professeur déjà inscrit), renvoi et annulation ; retrait motivé d’un membre par l’administration
- **EVO-105** · Annuaire : nom et logo de l’école du professeur, « Apparaître dans la recherche des élèves », élève prévenu qu’il rejoint l’école ; école visible ou non dans la recherche
- **EVO-106** · Avis et rappels des écoles (rattachement, invitations à J+3 et J+7, échéance, départs, demandes en attente)
- **EVO-107** · Référencement Google : pages publiques prérendues, titres et descriptions par page, canoniques, balises de partage, données structurées, plan du site généré (25 adresses), 4 pages de destination, image de partage

Migrations ajoutées : `20261225000100_identity_schools_teachers.sql` (rattrapage des élèves des professeurs déjà membres d’une école)

## v2026.12.21.1 — LinguaCap devient LinguaKarl

Mise en production du 21/12/2026 · commit `84c1ab8` · contrat 1.35.1

- **EVO-112** · Nouveau nom : LinguaCap devient LinguaKarl. Textes affichés, notifications, courriels (expéditeur « LinguaKarl »), documents, contenus, application Android et logo complet (« Karl » dans le vert et le dessin d’origine) ; fichier d’export « linguakarl-mes-donnees-… »
- Textes juridiques en version du 21/12/2026 : « LinguaCap devient LinguaKarl : seul le nom change » (acceptation demandée à chaque compte)
- Identifiants techniques inchangés : domaine `linguacap.emichfer.org`, services, paquets, clés de stockage, anciennes migrations

Migrations ajoutées : `20261224000300_identity_name_linguakarl.sql`

## v2026.12.16.5 — Correctif du logo des écoles

Mise en production du 16/12/2026 · commit `965e9dd` · contrat 1.35.0

- Le dépôt du logo d’une école échouait (« service indisponible ») : Identités appelait Médias à un chemin inexistant. La recette dépose désormais un vrai logo.

## v2026.12.16.4 — Écoles, journal, camarades et classement, mineurs et suiveurs

Mise en production du 16/12/2026 · commit `0740e52` · contrat 1.35.0

- **EVO-098** · Écoles : licence facultative, professeur principal, professeurs qui rejoignent ou quittent, élèves par demande ou par code ; chaque professeur de l’école suit, conseille et corrige ; le référent seul décide du parcours ; couleur de l’école (palette de huit) à la place du vert et logo à côté de LinguaCap ; inscription avec choix expliqués (rejoindre une école par son nom ou son code, ou la créer) ; page « Écoles » de l’administration (droit délégable « Gérer les écoles »)
- **EVO-099** · Journal « qui a fait quoi » : chaque action des professeurs et de l’administration porte son auteur (jamais le supra administrateur) ; journal de l’école, de l’administration et historique de la fiche élève, gardé 12 mois ; messages des professeurs signés « Prénom Nom · École »
- **EVO-100** · Camarades d’école : les élèves se voient, voient où en est chacun et s’écrivent (pas sous 15 ans) ; fil de l’école modéré ; signalement des messages et des publications
- **EVO-101** · Classement des élèves d’une école par niveau visé, que l’élève peut choisir de ne pas lire ; accord facultatif et révocable à l’analyse d’utilisation (inscription, Mon profil › Préférences, export) : sans accord, le compte sort des indicateurs ; textes juridiques en version 2026-12-16, acceptés de nouveau par tous à la prochaine connexion
- **EVO-102** · Élèves de moins de 15 ans : un suiveur accepté dans les 30 jours, sinon suppression complète par le traitement quotidien (rien n’est bloqué) ; bandeau d’échéance, rappels à l’élève, au référent, au suiveur et à l’administration ; pièce d’identité du suiveur (JPEG, PNG, PDF, 5 Mo) vérifiée par l’administration (droit délégable « Vérifier les pièces d’identité »), effacée après la décision ; badge « Identité vérifiée »
- L’administration choisit entre annuler une suppression programmée et supprimer définitivement maintenant.
- Une note d’un compte sans accord d’analyse sort des synthèses sans être marquée « compte de test ».
- Migrations : `20261223000100_outbox_actor`, `20261223000200_identity_schools`, `20261223000500_tracking_schools`, `20261223000600_identity_analytics_consent`, `20261223000700_identity_terms_version_day`, `20261224000100_identity_minors`, `20261224000200_media_identity_documents`

## v2026.12.16.3 — Correctif de l’inscription des professeurs

Mise en production du 16/12/2026 · commit `7026249` · contrat 1.33.0

- L’inscription d’un professeur avec un lien professionnel échouait en base (« service temporairement indisponible ») : contrôle du lien corrigé par la migration 20261222000300.
- Migrations : `20261222000300_identity_signup_link_check`

## v2026.12.16.2 — Inscription : e-mail, accès immédiat, Google ; SMS en sommeil

Mise en production du 16/12/2026 · commit `8f7549c` · contrat 1.33.0

- **EVO-093** · Textes juridiques recouverts par l’accueil plein écran d’un nouveau compte
- **EVO-094** · E-mail d’inscription jamais reçu pour une adresse déjà connue ou une demande non confirmée
- **EVO-095** · Accès immédiat à l’inscription, réglé en un clic par l’administration (droit délégable « Régler l’accès immédiat ») ; la demande reste à examiner
- **EVO-096** · Téléphone vérifié par SMS (Twilio Verify), visible de l’administration seule ; exigible par le supra ou le chef administrateur
- **EVO-097** · Inscription et connexion avec Google pour les élèves et les professeurs ; inscription terminée après Google
- Vérification par SMS en pause (payante) : en sommeil sans la configuration de Twilio.
- Migrations : `20261222000100_identity_phone_verification`, `20261222000200_identity_signup_access`

## v2026.12.16.1 — Fiches gratuites, inscription publique ouverte, avis et notes

Mise en production du 16/12/2026 · commit `808a781` · contrat 1.32.0

- **EVO-088** · Fiches gratuites « Apprendre l’allemand » ouvertes à tous, avec exercice d’essai ; robots.txt, plan du site et pages introuvables non indexées
- **EVO-089** · Textes juridiques complétés et validés, inscription publique ouverte ; accord d’un parent confirmé pour un élève de moins de 15 ans
- **EVO-090** · Fiches gratuites : encadré « avant-goût » vers l’inscription et la connexion, annonce discrète pour les visiteurs (emplacement « Fiches gratuites »)
- **EVO-091** · Avis et notes : chaque utilisateur donne son avis et note cours, modules, exercices et examens ; indicateurs, alertes et réponses pour l’administration
- **EVO-092** · Ouverture des inscriptions des élèves et des professeurs réglée par l’administration (droit délégable « Ouvrir ou fermer les inscriptions »)
- Migrations : `20261220000100_identity_ad_public_placement`, `20261221000100_tracking_feedback`, `20261221000200_identity_signup_settings`

## v2026.12.15.5 — Ciné-club conforme aux règles de YouTube

Mise en production du 15/12/2026 · commit `289e36d` · contrat 1.29.0

- **EVO-087** · Ciné-club conforme aux règles de YouTube : barre collée sous l’image, discrète pendant la lecture, lien « Regarder sur YouTube »
- Délai du job « Frontend et proxy » porté à 25 minutes.
- Migrations : `20261219000200_identity_ad_settings`

## v2026.12.15.4 — Publicités AdSense et textes acceptés par tous

Mise en production du 15/12/2026 · commit `147ef7e` · contrat 1.29.0

- **EVO-085** · Publicités Google AdSense intégrées à la plateforme, réglables pour toute la plateforme, par emplacement et par compte (droit « Régler les publicités »)
- **EVO-086** · Textes juridiques acceptés par tout compte, invité compris, avant d’utiliser LinguaCap
- Migrations : `20261219000100_identity_ads`

## v2026.12.15.3 — Micro des exercices oraux, Ciné-club piloté, vitrine

Mise en production du 15/12/2026 · commit `6858328` · contrat 1.28.0

- **EVO-082** · Micro des exercices oraux : l’élève est compris du premier coup, prononciation approchée comprise
- **EVO-083** · Ciné-club : la vidéo se pilote par la barre de LinguaCap (lecture, pause, avancer, reculer, vitesse, sous-titres, son)
- **EVO-084** · Page vitrine : absente de l’application installée seulement, toujours ouverte dans le navigateur, même sur téléphone

## v2026.12.15.2 — Téléphone et tablette, push, empreinte, temps réel partout, « En ligne »

Mise en production du 15/12/2026 · commit `1333f6c` · contrat 1.28.0

- **EVO-076** · Interface d’application sur téléphone et tablette : cours, accueil et toutes les pages sans blocs de site
- **EVO-077** · Pas de page vitrine sur téléphone, tablette ni application : directement la connexion
- **EVO-078** · Notifications push immédiates à toute heure pour tout ce qui est notifiable, et demande des autorisations de l’appareil
- **EVO-079** · Déverrouillage par empreinte digitale (ordinateur et mobile) après 30 minutes sans utilisation
- **EVO-080** · Temps réel partout : tout écran qui affiche une donnée se met à jour sans rechargement
- **EVO-081** · Mention « En ligne » pour les contacts qui ont LinguaCap ouvert
- Migrations : `20261218000100_tracking_push_queue`, `20261218000200_tracking_presence`, `20261218000300_realtime_everywhere`

## v2026.12.15.1 — Application mobile, temps réel, hors ligne, droits fins, anglais

Mise en production du 15/12/2026 · commit `189a610` · contrat 1.26.0

- **EVO-061** · Interface mobile d’application : barres du haut et du bas, feuilles, écrans de travail en plein écran
- **EVO-062** · Rappels automatiques dans les notifications : séance du jour, bilans, cartes du soir, point du jour du personnel
- **EVO-063** · Notifications push sur l’appareil (téléphone, ordinateur, application Android)
- **EVO-064** · Rappels et alertes complétés : relances d’inactivité, accueil, fin de pause, message non lu, bilan du lundi, contrat, élève en alerte, fiche d’annuaire, point du jour enrichi
- **EVO-065** · Temps réel sur la plateforme : écrans tenus à jour sans rechargement, une seule mémoire dans le navigateur, plus de bouton « Actualiser » sur téléphone et tablette
- **EVO-066** · Série de jours prévus tenus d’affilée avec flammes, félicitations et confettis aux paliers
- **EVO-067** · Mode hors ligne : l’application reste utilisable sans réseau et tout se synchronise au retour d’internet
- **EVO-068** · Quatre nouveaux jeux de cartes au choix dans « Mes cartes » : Paires, Écrire le mot, Écoute, Contre-la-montre
- **EVO-069** · Supra administrateur unique et transférable, chef administrateur facultatif, droits fins sur toutes les actions
- **EVO-070** · Anglais comme langue maternelle : interface et traduction des mots, choisie à l’accueil, modifiable à tout moment
- **EVO-071** · Supprimer son compte et ses données, ou seulement le désactiver
- **EVO-072** · Un élève peut quitter son professeur, et un professeur son élève
- **EVO-073** · Annuaire : nombre d’élèves suivis, avis des élèves et moyenne des étoiles du professeur
- **EVO-074** · Avis et note sur cinq étoiles des élèves sur leur professeur, à tout moment ; le professeur peut les demander
- **EVO-075** · Mode sombre
- Migrations : `20261214000100_tracking_reminders`, `20261215000100_tracking_push`, `20261216000100_learning_streaks`, `20261216000200_realtime`, `20261217000100_identity_admin_ranks`, `20261217000200_identity_self_deactivation`, `20261217000300_identity_teacher_reviews`, `20261217000400_identity_native_language`

## v2026.12.14.1 — Identité visuelle « Cahier »

Mise en production du 14/12/2026 · commit `5bdd5f9` · contrat 1.17.0

- **EVO-059** · Nouvelle identité visuelle « Cahier » : toutes les pages et tous les composants redessinés (ordinateur et responsive)
- **EVO-060** · Invitations bloquées par la limite d’e-mails de Supabase
- Retour des deux logos d’origine, recolorés à la charte « Cahier ».

## v2026.12.12.2 — Testeurs et comptes de test

Mise en production du 12/12/2026 · commit `e6c018a` · contrat 1.17.0

- **EVO-058** · Testeurs et comptes de test : recette de toutes les fonctionnalités, avis sur les modules, retours à l’administration
- Migrations : `20261212000100_identity_testers`, `20261212000200_tracking_testers`

## v2026.12.12.1 — Écoute suivie et application installable

Mise en production du 12/12/2026 · commit `9702845` · contrat 1.16.0

- **EVO-056** · Écoute suivie (surbrillance, réécoute au clic) et prononciation vérifiée dans les cours
- **EVO-057** · Application mobile installable (Android et iPhone) ; Google Play plus tard
- Allègement du résumé des notifications, du suivi et des séances pour tenir la charge.
- Plus de page intermédiaire au rechargement ; page hors connexion et service worker v2.

## v2026.12.10.1 — MVP complet

Mise en production du 10/12/2026 · commit `96ddbee` · contrat 1.16.0

- **EVO-011** · Centre de notifications
- **EVO-012** · Messagerie dans les deux sens
- **EVO-013** · Questions sur un élément du cours
- **EVO-014** · Le professeur modifie, complète ou propose une séance à tout moment
- **EVO-015** · Profil modifiable
- **EVO-016** · Inscription publique validée par l’administration
- **EVO-017** · Examens de passage de niveau exigeants, en plusieurs variantes
- **EVO-018** · Séries d’examens blancs d’entraînement
- **EVO-019** · Équivalences avec les certificats connus
- **EVO-020** · Préparation aux certificats au format réel
- **EVO-021** · Objectif « obtenir un certificat »
- **EVO-022** · Suiveur d’un élève (parent, tuteur)
- **EVO-023** · Annuaire des professeurs et demande de suivi
- **EVO-038** · Débutant déclaré : parcours adapté d’office, sans diagnostic
- **EVO-039** · Parcours d’un élève invisible côté professeur
- **EVO-040** · Voix de synthèse A1 ralenties
- **EVO-041** · Organisation des cours rendue cohérente
- **EVO-042** · Fiabiliser la mise en pause dans le suivi
- **EVO-043** · Validation de la prononciation et de la répétition à voix haute
- **EVO-044** · Corrigé détaillé après un exercice (juste, faux, pourquoi)
- **EVO-045** · Espace exercices par niveau et par type
- **EVO-046** · Alphabet et phonétique pour les débutants totaux
- **EVO-047** · Cartes de révision des mots déjà appris
- **EVO-048** · Signalement d’un contenu (bogue, erreur, contenu inapproprié)
- **EVO-049** · Suppression d’un compte
- **EVO-051** · Cours B1 et B2 complets, niveaux dynamiques
- **EVO-055** · Ciné-club : s’entraîner avec un film (Nicos Weg) et carnet de mots
- Clés Turnstile et Resend posées en production ; inscription encore fermée.
- Migrations : `20261130000100_learning_goal_event_clock`, `20261130000200_catalogue_pedagogy`, `20261130000300_learning_missions`, `20261130000400_assessment_pedagogy`, `20261201000100_outbox_transaction_cursor`, `20261201000200_assessment_exam_learning_ack`, `20261201000300_tracking_goal_paused_at`, `20261202000100_catalogue_level_b2`, `20261202000200_assessment_mission_rubric`, `20261203000100_catalogue_films`, `20261203000200_learning_film_words`, `20261204000100_catalogue_practice_kinds`, `20261204000200_learning_practice`, `20261204000300_learning_review_cards`, `20261204000400_tracking_exchanges`, `20261204000500_identity_profile`, `20261204000600_media_profile_photos`, `20261210000100_identity_signup`, `20261210000200_identity_deletion`, `20261210000300_learning_session_changes`, `20261210000400_media_teacher_files`, `20261210000500_tracking_reports`, `20261210000600_catalogue_exam_bank`, `20261210000700_assessment_exam_variants`, `20261210000800_catalogue_level_certificates`, `20261211000100_identity_followers`, `20261211000200_identity_teacher_directory`, `20261211000300_catalogue_mock_bank`, `20261211000400_catalogue_certificate_formats`, `20261211000500_assessment_mock_attempts`, `20261211000600_learning_certificate_goal`, `20261211000700_tracking_followers`

## v2026.11.23.1 — Accueil sublimé

Mise en production du 23/11/2026 · commit `e2fb856` · contrat 1.8.0

- **EVO-033** · Accueil du professeur repensé : questions qui s’adaptent
- **EVO-034** · Animation signature : le « L » du logo parcourt le chemin des questions
- **EVO-035** · Accueil et espace élève : interface du même niveau d’exigence
- **EVO-036** · Drapeaux dans le choix des langues
- **EVO-037** · Réponses d’accueil des professeurs visibles par l’administration et dans les statistiques

## v2026.11.21.1 — Incrément Parcours et refonte en application

Mise en production du 21/11/2026 · commit `ccfca1b` · contrat 1.8.0

- Interface refondue en application (charte, composants, écrans).
- Parcours multi-niveaux, test de niveau, contrat élève–professeur, bibliothèque.
- Migrations : `20261128000100_catalogue_languages_placement`, `20261128000200_identity_onboarding`, `20261128000300_assessment_placement_practice`, `20261128000400_learning_paths`, `20261129000100_teacher_onboarding_answers`

## v2026.11.20.1 — Pilote : incréments 1 à 10

Mise en production du 20/11/2026 · commit `623050f` · contrat 1.7.0

- Première plateforme : comptes et invitations, catalogue A1–A2 importé, parcours versionnés, séances et progression, diagnostic et replanification, tentatives et corrections (copies, productions orales privées), suivi, alertes et relances, indicateurs du pilote, médias privés.
