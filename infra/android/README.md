# LinguaKarl sur Google Play

L’application Android est une **Trusted Web Activity** : elle ouvre https://linguakarl.emichfer.org/espace dans Chrome, en plein écran et sans barre d’adresse. Le contenu reste celui du site. Une mise à jour du site ne demande donc aucune nouvelle version sur Google Play. Une nouvelle version n’est nécessaire que si l’enveloppe Android change : icône, couleurs, adresse, ou niveau d’API exigé chaque année par Google.

| Élément | Valeur |
| --- | --- |
| Paquet | `org.linguacap.app` (définitif après le premier envoi) |
| Projet | [`android/`](../../android) : Gradle 8.14.3, Android Gradle Plugin 8.13.0, JDK 21, `compileSdk`/`targetSdk` 36, `minSdk` 23 (Android 6) |
| Construction | workflow [Application Android](../../.github/workflows/android.yml) |
| Version | `android/gradle.properties` : `linguacap.versionCode`, `linguacap.versionName` |
| Visuels de la fiche | [`play-store/`](play-store) |
| Textes de la fiche | [`fiche-play.md`](fiche-play.md) |

## 1. Créer la clé d’envoi (une seule fois)

1. Vérifier que GitHub CLI est connectée : `gh auth status`. Sinon, lancer `gh auth login`.
2. Depuis la racine du dépôt, dans Windows PowerShell :
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File infra\android\creer-cle-android.ps1
   ```
3. Saisir deux fois un mot de passe d’au moins 12 caractères, sans accent. Il n’est jamais affiché.
4. Le script crée `.travail\android\linguacap-upload.jks`, un dossier ignoré par git. Il affiche l’empreinte SHA-256 du certificat, puis enregistre quatre secrets GitHub : `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` et `ANDROID_KEY_PASSWORD`.
5. **Sauvegarder aussitôt** le fichier `.jks` et son mot de passe hors du PC, par exemple dans un coffre de mots de passe. En cas de perte, il faut demander à Google de réinitialiser la clé d’envoi depuis la Play Console (Intégrité de l’application). La réinitialisation prend quelques jours.

Si l’envoi des secrets échoue, relancer le script avec `-SecretsSeulement`. Une clé existante n’est jamais écrasée.

## 2. Construire l’AAB

1. Ouvrir GitHub › **Actions** › **Application Android** › **Run workflow** sur `develop`.
2. Remplir le champ `version_code` :
   - Pour le premier envoi, laisser vide : la valeur 1 vient de `gradle.properties`.
   - Pour les envois suivants, saisir un entier supérieur au dernier envoyé.
3. Lire le résumé de l’exécution : paquet, `versionCode`, `versionName` et empreinte SHA-256 du certificat de signature.
4. Télécharger l’artefact `linguacap-<versionName>-<versionCode>`, conservé 30 jours. Il contient :
   - le `.aab` pour Google Play ;
   - le `.apk` pour un essai par installation directe ;
   - le fichier `empreinte-sha256.txt`.

Le workflow se lance aussi à chaque push sur `develop` qui modifie `android/`. Si les secrets sont absents, l’artefact se termine par `-essai-debug` et il est signé avec une clé jetable. Son APK sert seulement aux essais et Google Play refuse son AAB.

## 3. Ouvrir le compte développeur Google Play

1. Aller sur https://play.google.com/console/signup. L’inscription coûte 25 $ une seule fois et Google vérifie l’identité.
2. Choisir le type de compte :
   - **Personnel** : avant la production, il faut un **test fermé avec au moins 12 testeurs inscrits pendant 14 jours d’affilée**, puis une demande d’accès à la production (étape 7). Préparer dès maintenant 12 adresses de comptes Google.
   - **Organisation** : il faut le **numéro D-U-N-S** de la structure. Il est gratuit chez Dun & Bradstreet et s’obtient en quelques jours à quelques semaines. Il faut aussi un site et un téléphone vérifiés. Le test fermé obligatoire ne s’applique pas.

## 4. Créer l’application et activer la signature Google Play

1. Dans la Play Console, cliquer sur **Créer une application** :
   - Nom : LinguaKarl.
   - Langue par défaut : Français (France).
   - Type : Application, Gratuite.
   - Accepter les déclarations.
2. Au premier envoi d’un AAB (étape 6), garder **Signature des applications par Google Play** avec une clé générée par Google (choix par défaut). Google signe ensuite les installations avec la **clé de signature de l’application**. Notre clé, appelée « clé d’importation » dans la console, ne sert qu’à envoyer les fichiers.

## 5. Transmettre les deux empreintes pour `assetlinks.json`

Sans ces empreintes, l’application s’ouvre avec la barre d’adresse de Chrome, car le lien entre le site et l’application n’est pas vérifié.

1. Dans la Play Console, ouvrir l’application › **Intégrité de l’application** › **Signature de l’application**. La recherche de la console trouve « Intégrité ».
2. Copier les deux empreintes **SHA-256** :
   - « Certificat de la clé de signature d’application » ;
   - « Certificat de la clé d’importation », identique à celle affichée par le script et par le workflow.
3. Les transmettre à l’équipe technique, qui les ajoute à `https://linguakarl.emichfer.org/.well-known/assetlinks.json` puis publie le site. La même page de la console propose un extrait « Digital Asset Links JSON » : on peut le transmettre tel quel. Côté technique, les empreintes vont dans `androidFingerprints` de `workers/web-proxy/src/index.ts` ou dans la variable `ANDROID_CERT_FINGERPRINTS` du Worker (séparées par des virgules). Tant qu’il n’y en a aucune, l’adresse répond 404 `ASSET_LINKS_UNCONFIGURED`.
4. Contrôler l’adresse ci-dessus : les deux empreintes doivent y figurer. Réinstaller ensuite l’application : la barre d’adresse disparaît. Ce changement peut prendre quelques heures, le temps que le cache de Google se mette à jour.

## 6. Tester : interne, puis fermé

1. Ouvrir **Tests › Test interne › Créer une release**, déposer le `.aab`, rédiger les notes de version, puis cliquer sur **Examiner** et **Déployer**. La console liste les tâches à terminer avant chaque déploiement.
2. Dans l’onglet **Testeurs**, créer une liste d’adresses. Ouvrir le lien d’inscription sur le téléphone, avec un compte de la liste, puis installer l’application depuis Google Play.
3. Vérifier les points suivants :
   - l’écran de démarrage s’affiche ;
   - l’application s’ouvre sur `/espace` sans barre d’adresse ;
   - la connexion fonctionne ;
   - le son et le micro fonctionnent (Chrome demande l’accès au micro lors du premier exercice de prononciation) ;
   - un lien d’invitation reçu par e-mail s’ouvre dans l’application ;
   - l’affichage hors connexion fonctionne.
4. Avec un compte personnel, ouvrir **Tests › Test fermé**. Déposer le même AAB ou un `versionCode` supérieur. Inscrire au moins 12 testeurs et les garder inscrits 14 jours. Ensuite, depuis le **Tableau de bord**, cliquer sur **Demander l’accès à la production**.

## 7. Fiche Play et contenu de l’application

1. **Fiche principale** :
   - Textes : [`fiche-play.md`](fiche-play.md).
   - Icône : [`play-store/icone-512.png`](play-store/icone-512.png).
   - Image de présentation : [`play-store/banniere-1024x500.jpg`](play-store/banniere-1024x500.jpg).
   - Captures : `play-store/telephone-*.jpg`.
   - Catégorie : Enseignement.
   - Contact : e-mail et site https://linguakarl.emichfer.org.
2. **Politique de confidentialité** : https://linguakarl.emichfer.org/confidentialite. **Bloquant** : renseigner cette adresse uniquement après validation des textes juridiques. Sans elle, Google refuse toute publication, test fermé compris.
3. **Accès à l’application** : l’inscription est fermée, donc indiquer que des fonctionnalités sont restreintes et fournir un **compte élève de démonstration**. Ce compte doit :
   - être créé exprès, jamais à partir d’un compte réel ;
   - avoir un e-mail et un mot de passe, sans double authentification ;
   - donner accès à des cours et à des exercices ;
   - rester actif tant que l’application est publiée.
   Ajouter la consigne : « Ouvrir l’application › Se connecter ».
4. **Annonces** : non. **Identifiant publicitaire** : non utilisé.
5. **Classification du contenu** : remplir le questionnaire IARC dans la catégorie Enseignement. Pour la messagerie entre élèves, professeurs et suiveurs, répondre « oui » à l’interaction entre utilisateurs.
6. **Public cible** : cocher les tranches d’âge réelles. Une tranche de moins de 13 ans fait entrer l’application dans le programme Familles, qui impose des règles supplémentaires.
7. **Sécurité des données** : déclarer ce que le site collecte dans l’application :
   - nom, adresse e-mail et identifiants ;
   - photo de profil ;
   - enregistrements audio (productions orales) ;
   - messages ;
   - résultats et progression.
   Ces données servent au fonctionnement de l’application et à la gestion du compte. Elles sont chiffrées en transit, ne sont pas partagées à des fins publicitaires, et l’utilisateur peut en demander la suppression. Faire concorder ces réponses avec les textes juridiques, y compris la reconnaissance vocale assurée par Chrome.
8. **Suppression du compte** :
   - Dans l’application : **Mon profil › Sécurité › Supprimer mon compte**. La suppression prend effet après 14 jours et reste annulable jusque-là. Cette fonction existe déjà.
   - Hors de l’application : Google exige aussi une adresse Web. Indiquer https://linguakarl.emichfer.org/confidentialite (section « Ce que devient votre compte supprimé ») après validation des textes.
9. **Autres déclarations** : application gouvernementale, fonctions financières, santé et actualités : non.

## 8. Production

1. Une fois l’accès accordé, ouvrir **Production › Créer une release**, choisir l’AAB et les pays, puis déployer.
2. L’examen par Google prend de quelques heures à plusieurs jours.

## 9. Publier une nouvelle version

1. **Monter le `versionCode` à chaque envoi.** Google Play refuse un numéro déjà utilisé. Deux méthodes :
   - saisir une valeur plus grande dans **Run workflow** ;
   - modifier `linguacap.versionCode` dans `android/gradle.properties`, et `linguacap.versionName` pour le numéro affiché.
2. Toujours signer avec la même clé d’envoi. Les secrets GitHub restent en place.
3. Chaque année, avant le 31 août, relever `compileSdk`/`targetSdk` dans `android/app/build.gradle.kts` au niveau exigé par Google Play. Faire de même pour `ANDROID_PLATFORM` dans le workflow.

## Dépannage

- **Barre d’adresse visible** : `assetlinks.json` ne contient pas l’empreinte de la clé qui a signé l’application installée. Selon la source de l’installation :
  - depuis Google Play : clé de signature de l’application ;
  - APK de l’artefact : clé d’envoi ;
  - APK `-essai-debug` : clé jetable, donc la barre reste toujours visible.
- **« Secrets de signature incomplets »** dans le workflow : relancer `creer-cle-android.ps1 -SecretsSeulement`.
- **Installation de l’APK refusée** (conflit de signature) : désinstaller d’abord la version signée par une autre clé.
