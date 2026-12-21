# Fiche Google Play de LinguaKarl

Ce document contient tout ce qu’il faut saisir dans la Play Console pour l’application `org.linguacap.app` : textes de la fiche, visuels, questionnaires (classification, public cible, sécurité des données) et la liste de ce qui bloque encore la publication. Les champs sont donnés dans l’ordre de la Play Console. Les limites de longueur indiquées ont été vérifiées.

## 1. Ce qui bloque encore

| Point | Pourquoi | Qui |
|---|---|---|
| Politique de confidentialité définitive | Google exige une URL publique. `https://linguakarl.emichfer.org/confidentialite` existe, mais le texte est marqué « provisoire » et contient des passages `[à compléter]` (pays d’hébergement, durées des journaux, accord du représentant légal). Il faut aussi y ajouter la reconnaissance vocale du navigateur (voir § 6). | Responsable produit |
| Inscription publique ouverte | Tant qu’elle est fermée, seuls les comptes invités peuvent entrer. Les tests fermés sont possibles, mais la mise en production doit attendre l’ouverture. | Responsable produit |
| Compte développeur Google Play | 25 $ une fois. Un compte personnel doit faire tourner un test fermé avec au moins 12 testeurs pendant 14 jours avant la production. Un compte organisation demande un numéro D-U-N-S, mais pas ce test. | Responsable produit |
| Empreintes de signature | À reporter dans le Worker (lien du site, `/.well-known/assetlinks.json`) pour que l’application s’ouvre sans barre d’adresse. Voir `infra/android/README.md`. | Responsable produit, puis déploiement |
| Compte de démonstration pour Google | Les testeurs de Google doivent pouvoir se connecter (§ 8). | Responsable produit |

## 2. Fiche principale

**Nom de l’application** (30 caractères maximum) : `LinguaKarl – Allemand A1 à B2` (28).
Variante sobre : `LinguaKarl`.

**Description courte** (80 caractères maximum) :

> L’allemand expliqué en français : cours audio, prononciation, exercices A1 à B2

(79 caractères)

**Description complète** (4 000 caractères maximum, environ 1 550 ici) :

> LinguaKarl vous fait apprendre l’allemand en français, à votre rythme et avec un objectif clair.
>
> UN PARCOURS QUI SUIT VOTRE OBJECTIF
> Un court test situe votre niveau. Vous indiquez votre objectif, une date et les jours où vous pouvez étudier : LinguaKarl en tire un planning de séances, leçon après leçon, avec des bilans réguliers.
>
> DES COURS DE A1 À B2
> Quatre niveaux complets : A1 (23 modules), A2 (20), B1 (24) et B2 (24). Chaque module mêle leçons, exercices et missions tirées de situations de la vie courante.
>
> ÉCOUTER ET PRONONCER
> • Écoute suivie : pendant l’audio, chaque lettre, mot ou réplique s’allume. Touchez-en un pour le réécouter.
> • « À vous » : l’application vous fait prononcer les lettres et les mots, puis vérifie au micro.
> • Dialogues en bulles, voix natives, vitesse de lecture réglable.
>
> S’ENTRAÎNER ET RETENIR
> • Exercices corrigés tout de suite, par compétence : compréhension orale et écrite, grammaire, vocabulaire, expression.
> • Examens blancs pour préparer une certification.
> • Cartes de révision : chaque mot revient juste avant que vous ne l’oubliiez.
> • Carnet de mots personnel et Ciné-club pour pratiquer avec des vidéos.
>
> AVEC VOTRE PROFESSEUR
> Si vous suivez des cours, votre professeur voit votre progression, corrige vos productions écrites et orales, adapte vos séances et vous répond par messagerie. Un proche peut aussi suivre vos progrès, si vous l’autorisez.
>
> RESPECT DE VOS DONNÉES
> Aucune publicité, aucun traceur publicitaire. Vous pouvez télécharger vos données et supprimer votre compte depuis votre profil.

**Notes de version de la première publication** (500 caractères maximum) :

> Première version Android de LinguaKarl : cours, exercices, révisions et messages.

## 3. Visuels

Les fichiers sont dans `infra/android/play-store/`. Ils ont été générés depuis le simulateur de l’application (données fictives) au format téléphone 1080 × 1920.

| Champ Play Console | Fichier | Format exigé |
|---|---|---|
| Icône de l’application | `icone-512.png` | 512 × 512, PNG 32 bits. Google arrondit lui-même les coins : l’icône est donc un carré plein. |
| Image de présentation | `banniere-1024x500.jpg` | 1 024 × 500, JPEG ou PNG 24 bits. |
| Captures d’écran du téléphone (2 à 8) | `telephone-01-accueil.jpg` à `telephone-07-exercices.jpg` | 9:16, de 320 à 3 840 px de côté. |

Ordre conseillé des captures : 04 (alphabet qui s’allume), 05 (dialogue), 02 (aujourd’hui), 07 (exercices), 06 (cartes), 03 (bibliothèque), 01 (choix de la langue).

Captures pour tablette : facultatives. Sans elles, l’application reste installable sur tablette, mais elle n’est pas mise en avant dans les listes réservées aux tablettes.

## 4. Catégorie et coordonnées

- Type : application. Catégorie : **Éducation**. Tags conseillés : apprentissage des langues, éducation.
- Gratuite. Une application publiée gratuite ne peut plus devenir payante. Les abonnements éventuels passeront plus tard par Google Play Billing.
- Site web : `https://linguakarl.emichfer.org`.
- Adresse e-mail de contact : à saisir par le responsable produit. Elle est publique sur la fiche ; une adresse dédiée au support est préférable.
- Politique de confidentialité : `https://linguakarl.emichfer.org/confidentialite` (après validation, § 1).

## 5. Contenu de l’application (questionnaires)

**Accès à l’application** : « Tout ou partie de la fonctionnalité est restreinte ». Indiquer le compte de démonstration (§ 8).

**Annonces** : non, l’application ne contient pas de publicité.

**Classification du contenu (questionnaire IARC)** :
- Catégorie : « Référence, actualités ou éducation ».
- Violence, sexualité, langage grossier, drogues, jeux d’argent : non.
- Les utilisateurs peuvent-ils interagir ou échanger du contenu ? **Oui** : messagerie avec le professeur et le suiveur, questions sur le cours. Les messages sont limités aux personnes liées à l’élève et peuvent être signalés.
- Partage de la position : non. Achats numériques : non.
- Résultat attendu : classification tout public ou 3+, avec la mention « Interactions entre utilisateurs ».

**Public cible et contenu** :
- Tranches d’âge conseillées : **16-17 ans** et **18 ans et plus**.
- Les conditions fixent l’inscription publique à 15 ans. Cocher la tranche 13-15 ans imposerait des règles supplémentaires de Google. Deux choix sont possibles : garder 16 ans et plus sur Google Play, ou aligner les conditions. C’est au responsable produit de décider.
- L’application ne s’adresse pas aux enfants : répondre non à « attire les enfants ».

**Application gouvernementale, financière, santé** : non.

## 6. Sécurité des données (brouillon du formulaire)

Réponses générales :
- L’application collecte-t-elle des données ? **Oui**.
- Les partage-t-elle avec des tiers ? **Non**. Supabase, Google Cloud Run, Cloudflare et Resend agissent pour le compte de LinguaKarl ; Google ne compte pas ces prestataires comme un partage.
- Données chiffrées pendant le transfert : **oui** (HTTPS partout).
- Possibilité de demander la suppression : **oui**. Elle se demande dans « Mon profil › Sécurité », prend effet 14 jours plus tard et peut être annulée d’ici là. URL à indiquer : `https://linguakarl.emichfer.org/espace/profil?onglet=securite`. Google demande aussi une page publique qui explique la démarche ; la section « Ce que devient votre compte supprimé » de la politique de confidentialité peut servir.

Types de données collectées (aucune n’est utilisée pour la publicité ni l’analyse marketing) :

| Catégorie Google | Donnée LinguaKarl | Obligatoire ? | Finalités à cocher |
|---|---|---|---|
| Informations personnelles › Nom | Nom affiché | Oui | Fonctionnement de l’application, gestion du compte |
| Informations personnelles › Adresse e-mail | Adresse de connexion | Oui | Gestion du compte, communications du développeur |
| Informations personnelles › Identifiants utilisateur | Identifiant du compte | Oui | Fonctionnement de l’application, gestion du compte |
| Photos et vidéos › Photos | Photo de profil | Non | Fonctionnement de l’application |
| Fichiers audio › Enregistrements vocaux | Productions orales déposées pour correction | Non | Fonctionnement de l’application |
| Messages › Autres messages dans l’application | Messagerie, questions sur le cours, signalements | Non | Fonctionnement de l’application |
| Activité dans l’application › Interactions avec l’application | Séances, progression, réponses, résultats | Oui | Fonctionnement de l’application |
| Activité dans l’application › Autres contenus générés par l’utilisateur | Productions écrites, carnet de mots, cartes | Non | Fonctionnement de l’application |
| Informations et performances de l’application › Diagnostics | Contexte joint à un signalement (version, écran, navigateur, système) | Non | Fonctionnement de l’application |

Non collectées : position, contacts, données financières, santé, historique de navigation, identifiants de l’appareil ou publicitaires, fichiers et documents hors de l’application.

**Reconnaissance vocale de l’exercice « À vous »**. Elle est assurée par le moteur vocal du navigateur (Chrome, donc Google). Sur Android, la voix est transmise à Google pour la transcription, et LinguaKarl ne reçoit ni le son ni le texte reconnu. Il n’y a donc rien à déclarer dans ce formulaire, mais la politique de confidentialité doit le dire. Phrase proposée pour la section « Qui y accède » :

> Pendant l’exercice « À vous », la reconnaissance vocale est assurée par votre navigateur (sur Android, le service vocal de Google). LinguaKarl ne reçoit ni l’enregistrement ni le texte reconnu ; seul le résultat « réussi » ou « à reprendre » reste sur votre appareil.

Le lecteur YouTube du Ciné-club (sans cookie, chargé seulement après accord) est un contenu de Google affiché dans la page, comme sur le site. La politique de confidentialité le mentionne déjà ; rien à ajouter au formulaire.

## 7. Pays et tests

- Pays conseillés au départ : France, Belgique, Suisse, Luxembourg, Canada, et les pays francophones d’Afrique où LinguaKarl a des élèves (par exemple Cameroun, Côte d’Ivoire, Sénégal). À décider par le responsable produit.
- Parcours conseillé : test interne (jusqu’à 100 testeurs, disponible en quelques minutes), puis test fermé (12 testeurs pendant 14 jours avec un compte personnel), puis production.

## 8. Compte de démonstration pour les testeurs de Google

- Créer un compte élève dédié en production, par invitation depuis l’administration, par exemple « Testeur Google Play ». Lui choisir un objectif et un niveau A1 pour que le parcours soit rempli.
- Saisir l’identifiant et le mot de passe **uniquement dans la Play Console** (Contenu de l’application › Accès à l’application). Ne les mettre ni dans le dépôt, ni dans un ticket.
- Consigne à joindre : « Connectez-vous avec le compte fourni, ouvrez Bibliothèque › A1 › Les salutations, puis la leçon Aussprache pour voir l’écoute suivie et l’exercice de prononciation. »
- Ne pas supprimer ce compte tant que l’application est publiée : Google revérifie à chaque mise à jour.
