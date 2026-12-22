# LinguaKlar · Première intégration

Le pilote relie le frontend React, sept applications Quarkus, Supabase et le Worker Cloudflare. Les six services métier possèdent leurs schémas PostgreSQL et leurs propres droits d’exécution. Le Worker transmet les appels `/api/v1` à la passerelle. Les services privés utilisent les identités Cloud Run pour communiquer. Supabase Auth émet les sessions. Supabase Storage fournit des liens temporaires pour les médias pédagogiques.

## Recette locale

Utiliser JDK 21 (`.java-version`), Node.js 24 (`.nvmrc`) et Docker. Maven est fourni par le wrapper `services/mvnw` (`services\mvnw.cmd` sous Windows), qui télécharge et vérifie la version épinglée. Depuis la racine du dépôt, lancer les commandes suivantes avec les services locaux Supabase.

```sh
npm ci --prefix linguacap-react
npx supabase start
npx supabase migration up
services/mvnw -B -ntp -f services/pom.xml package
node infra/pilot/run-local.mjs
```

`supabase start` charge aussi `supabase/seed.sql` : des profils, objectifs, résultats et encouragements fictifs, sans compte de connexion. `supabase db reset` les recrée à l’identique.

Le serveur de recette ouvre `http://127.0.0.1:5186` et la passerelle écoute sur le port 8080. Le lanceur utilise les URL et les identifiants de Supabase local. Il crée les six rôles SQL locaux et importe l’image et le son du cours A1. Éviter d’exécuter deux instances du lanceur sur la même base locale, car il régénère les mots de passe SQL de la recette.

Dans un autre terminal, `node infra/pilot/smoke.mjs` crée des comptes de test confirmés dans Supabase local. La recette vérifie l’invitation par Mailpit, l’activation, la lecture des deux médias privés, l’objectif intensif, la correction idempotente, la visibilité du résultat pour le professeur référent et la lecture d’un encouragement. Elle vérifie également que l’accès d’un autre professeur est refusé et que chaque rôle SQL `lingua_*` reste limité à son schéma ([db-isolation.sql](db-isolation.sql)). Ajouter `--browser` pour valider aussi l’écran élève sur mobile avec Playwright après avoir installé Chromium.

Depuis les cours B1 et B2 (phase 1), la recette importe les trois niveaux construits (`content/de/a1`, `a2`, `b1` ; elle s’arrête si le B1 n’est pas généré) et chronomètre l’import. Elle vérifie les niveaux dynamiques : route publique `GET /public/languages` sans session (A1, A2 et B1 publiés, mise en cache cinq minutes), `GET /languages` (position, prérequis, paliers du test publié, B2 en brouillon), durées des modèles de rythme par niveau publié. Pour le B1 : bloc `catalogue` appliqué par l’importeur, consignes bilingues ` [fr] ` transmises telles quelles et sans corrigé, prérequis A2 confirmé par le diagnostic, séances B1 travaillées juste (répétitions, dictées, missions), prérequis d’étape lu dans le catalogue (parcours A1 → B1), missions notées sur grille (refus des points incomplets, hors bornes ou inconnus ; mission A2 sans grille inchangée), test de niveau à trois paliers (B2 annoncé « bientôt »). Le niveau de démonstration de la recette (publication, retrait, examens) est le **C1**, créé s’il manque puis retiré : il ne gêne pas le vrai B1.

Phase 2 : dès que `content/de/b2` est construit, la recette importe et publie **quatre** niveaux et bascule ses attentes (sinon elle garde celles d’un B2 en brouillon et l’annonce). Elle vérifie alors le B2 au catalogue (position 4, prérequis B1, document sans ` [fr] `, missions B2 de 1 500 à 3 000 caractères et de 120 à 300 s sur grille), la route publique et les modèles de rythme avec B2, la bibliothèque B2 (énoncés transmis tels quels, aide ` [fr?] `, sans corrigé), le parcours B1 → B2 (prérequis B1 confirmé par le diagnostic, séances B2 travaillées juste jusqu’aux répétitions de `-diskussion`), un parcours A1 → B2 en quatre étapes, un écrit B2 de plus de 1 500 caractères noté sur grille, un oral B2, le test de niveau à quatre paliers (placé B2, ou B1 avec le B2 annoncé ouvert), le palier B2 de `content/de/placement/placement.json`, les indicateurs B2 et, au navigateur, l’onglet B2 ouvert dans la bibliothèque.

## Recette éphémère sur GitHub Actions

Le développement se fait en local sur `develop`. Un push sur cette branche lance le workflow [Recette éphémère](../../.github/workflows/recette.yml). Le runner démarre un Supabase Docker isolé, applique les migrations, compile les services et vérifie le parcours de bout en bout via l’API et Chromium. Les comptes, e-mails Mailpit et fichiers de test sont propres à cette exécution. Les conteneurs et volumes de recette sont supprimés à la fin.

La recette utilise uniquement le Supabase du runner et son accès GitHub en lecture. `develop` est la branche par défaut du dépôt : la recette peut aussi être relancée à la main depuis l’onglet Actions.

## Livraison automatisée en production

Avancer `production` sur un commit de `develop` dont la CI est verte, par exemple `git push origin develop:production`. La protection de `production` refuse un commit sans les trois contrôles CI réussis. Le workflow [Déploiement production](../../.github/workflows/deploy-production.yml) enchaîne alors :

1. **Plan.** [plan-deploy.mjs](../ci/plan-deploy.mjs) compare le commit au dernier déploiement réussi et retient la base, les services modifiés et le site. Sans déploiement réussi antérieur, tout est publié.
2. **Qualification.** La CI complète est rejouée sur le commit livré.
3. **Base.** `supabase db push` applique les migrations, sans les données fictives. Puis `db-grants.sql` et le contrôle `db-isolation.sql` s’exécutent sur la base de production.
4. **Services.** [deploy-service.sh](../ci/deploy-service.sh) construit chaque image, la publie dans Artifact Registry et crée une révision Cloud Run sans trafic. La révision reçoit le trafic seulement si sa sonde de santé répond. En cas d’échec, le trafic précédent est rétabli. Les six services métier passent avant la passerelle.
5. **Site.** Le build Vite et le Worker sont publiés avec Wrangler, puis la page de connexion et `/api/v1/health` sont vérifiées sur `linguaklar.emichfer.org`.

Le workflow s’authentifie auprès de Google Cloud par fédération d’identité, sans clé stockée, avec le compte `github-deployer`. Il lit dans l’environnement GitHub `production` les secrets `SUPABASE_DATABASE_URL` et `CLOUDFLARE_API_TOKEN` et les variables `SUPABASE_PUBLISHABLE_KEY` et `CLOUDFLARE_ACCOUNT_ID`.

Droits de `github-deployer`, à recréer si le projet Google Cloud est reconstruit :

| Rôle | Portée | Usage |
| --- | --- | --- |
| `roles/iam.workloadIdentityUser` | le compte lui-même, pour le pool `linguacap-github` | Connexion depuis le workflow `deploy-production.yml` de la branche `production` |
| `roles/run.developer` | projet | Lire et mettre à jour les services, créer les révisions et déplacer le trafic |
| `roles/artifactregistry.writer` | dépôt `linguacap` | Publier les images |
| `roles/iam.serviceAccountUser` | les 7 comptes d’exécution `linguacap-*` | Déployer une révision avec son compte d’exécution |
| `roles/run.invoker` | les 6 services privés | Appeler la sonde de santé avant la promotion |
| `roles/iam.serviceAccountTokenCreator` | le compte lui-même | Obtenir le jeton OIDC de la sonde (`gcloud auth print-identity-token --impersonate-service-account`) |

Appels entre services privés : chaque appelant reçoit l’adresse du service appelé dans une variable `*_URL` et le rôle `roles/run.invoker` sur ce service. Le workflow de livraison conserve ces réglages d’une révision à l’autre.

| Appelant | Services appelés |
| --- | --- |
| Passerelle | les six services |
| Identités | Médias (photo de profil : vérification du fichier finalisé avant de l’associer, retrait), puis (vague 3) Apprentissage, Évaluations, Suivi et Médias : effacement (`/v1/internal/<service>/erasure`) et export (`/v1/internal/<service>/personal-data`) d’un compte ; vague 4 : Apprentissage, passation d’une demande de suivi acceptée (`/v1/internal/learning/handover`, résumé `/v1/internal/learning/request-summary`) |
| Catalogue | Identités, Médias (publication des fichiers d’un parcours) |
| Médias | Identités |
| Évaluations | Identités (droits de correction), Catalogue (définition figée des évaluations), Apprentissage (contexte du parcours, remises et résultats), Médias (sons d’écoute et productions orales privées) |
| Apprentissage | Identités, Catalogue, Évaluations (vague 4 : tentative d’examen blanc citée par une activité, `/v1/internal/assessments/mock-exams/{id}/check`), Médias (adresses temporaires des supports d’une séance) |
| Suivi | Identités (événements lus par lots ; vague 3 : demandes d’inscription et suppressions à traiter par `/v1/internal/identity/attention`), Apprentissage, Évaluations (événements lus par lots ; comptes « À traiter » de la cloche par `/v1/internal/learning/attention` et `/v1/internal/assessments/attention`), Catalogue (activité citée par une question sur le cours ou un signalement) ; vague 4 : Identités (liens de suivi, `/v1/internal/identity/follow` et `/follow-links`), Apprentissage (synthèse du suiveur, `/v1/internal/learning/follow-summary`) ; EVO-062 et EVO-064 : Apprentissage (soir de l’élève pour les rappels, cartes et contrats, `/v1/internal/learning/reminders`), Identités (fiche d’annuaire du professeur, `/v1/me/directory-card`) ; EVO-063 : services push des navigateurs (Internet) |
| Cloud Scheduler (`linguacap-scheduler`) | Suivi : `POST /v1/internal/tracking/jobs/sync`, toutes les 15 minutes ; Identités : `POST /v1/internal/identity/jobs/daily`, chaque jour à 3 h (Paris) |

Un nouvel appel se configure avant de publier le code qui l’utilise, par exemple pour Médias :

```powershell
$media = gcloud run services describe linguacap-media --region=europe-west1 --format='value(status.url)'
gcloud run services update linguacap-learning --region=europe-west1 --update-env-vars="MEDIA_URL=$media"
gcloud run services add-iam-policy-binding linguacap-media --region=europe-west1 `
  --member=serviceAccount:linguacap-learning@linguacap-prod-dvfjor.iam.gserviceaccount.com --role=roles/run.invoker
```

Appels ajoutés par P2 (« Pédagogie et Échanges ») : Identités → Médias et Suivi → Catalogue. À configurer avant de publier Identités et Suivi :

```powershell
$media = gcloud run services describe linguacap-media --region=europe-west1 --format='value(status.url)'
gcloud run services update linguacap-identity --region=europe-west1 --update-env-vars="MEDIA_URL=$media"
gcloud run services add-iam-policy-binding linguacap-media --region=europe-west1 `
  --member=serviceAccount:linguacap-identity@linguacap-prod-dvfjor.iam.gserviceaccount.com --role=roles/run.invoker
$catalogue = gcloud run services describe linguacap-catalogue --region=europe-west1 --format='value(status.url)'
gcloud run services update linguacap-tracking --region=europe-west1 --update-env-vars="CATALOGUE_URL=$catalogue"
gcloud run services add-iam-policy-binding linguacap-catalogue --region=europe-west1 `
  --member=serviceAccount:linguacap-tracking@linguacap-prod-dvfjor.iam.gserviceaccount.com --role=roles/run.invoker
```

En local, `run-local.mjs` ne passe aucune variable `*_URL` : chaque service lit les adresses locales par défaut (`MEDIA_URL` : `http://127.0.0.1:8083`, `CATALOGUE_URL` : `http://127.0.0.1:8082`). Supabase Auth du projet hébergé : ajouter `https://linguaklar.emichfer.org/espace/profil` aux redirections (confirmation d’un changement d’adresse : le lien revient exactement sur cette adresse, sans paramètre), activer la double confirmation des changements d’adresse, `secure_password_change` (connexion récente exigée) et l’e-mail d’avis « mot de passe modifié », et aligner la règle des mots de passe sur celle de l’écran (10 caractères au moins, lettres et chiffres : `minimum_password_length = 10`, `password_requirements = "letters_digits"`). La configuration locale (`supabase/config.toml`) reste à 6 caractères sans exigence ; la recette n’utilise que des mots de passe conformes à la règle de l’écran.

Traitement périodique du suivi : le compte `linguacap-scheduler` n’a que le rôle `roles/run.invoker` sur `linguacap-tracking`. Cloud Run vérifie son jeton OIDC et Suivi contrôle en plus que le jeton porte ce compte (variable `LINGUACAP_SCHEDULER_ACCOUNT`). Le traitement importe les événements à partir du dernier point de reprise, met à jour les synthèses puis ouvre, met à jour, suspend ou clôt les alertes ; le relancer ne crée aucun doublon.

```powershell
gcloud services enable cloudscheduler.googleapis.com
gcloud iam service-accounts create linguacap-scheduler --display-name="LinguaKlar Cloud Scheduler"
$scheduler = "linguacap-scheduler@linguacap-prod-dvfjor.iam.gserviceaccount.com"
gcloud run services add-iam-policy-binding linguacap-tracking --region=europe-west1 --member="serviceAccount:$scheduler" --role=roles/run.invoker
gcloud run services update linguacap-tracking --region=europe-west1 --update-env-vars="LINGUACAP_SCHEDULER_ACCOUNT=$scheduler"
$tracking = gcloud run services describe linguacap-tracking --region=europe-west1 --format='value(status.url)'
gcloud scheduler jobs create http linguacap-tracking-sync --location=europe-west1 --schedule="*/15 * * * *" `
  --uri="$tracking/v1/internal/tracking/jobs/sync" --http-method=POST --oidc-service-account-email=$scheduler --oidc-token-audience=$tracking
```

Import des avis (notifications, P2) : les « À traiter » de la cloche (contrats à décider, remises à corriger, questions sans réponse, messages non lus) sont comptés en direct à chaque lecture de `GET /notifications/summary` et ne dépendent d’aucun traitement. Les avis (planning modifié, mission corrigée, nouveau professeur…) sont tirés des tables de sortie d’Identités, d’Apprentissage et d’Évaluations par l’import des avis, avec ses propres curseurs (`tracking.notification_cursors`, indépendants de `tracking.checkpoints` : les synthèses du suivi ne bougent pas). L’import s’exécute à la lecture (`GET /notifications/summary` et `GET /notifications`, au plus toutes les 10 s, un seul à la fois par verrou consultatif, 200 événements par producteur et par passage), après chaque traitement périodique (`jobs/sync` l’enchaîne : aucune tâche planifiée supplémentaire n’est nécessaire) et à la demande par `POST /v1/internal/tracking/jobs/notifications` (même autorisation que `jobs/sync` ; la recette l’appelle avec le secret interne). Aucun avis n’est créé pour un événement antérieur à la mise en service des curseurs ; un avis vit 90 jours (purge par le traitement périodique). Un producteur injoignable laisse son curseur en place (`failures`, `last_error`) et l’import suivant reprend sans perte ni doublon (un avis par destinataire et par événement).

Rappels automatiques (EVO-062, complétés par EVO-064) : `jobs/sync` les enchaîne après l’import des avis, sans tâche planifiée supplémentaire. Heures de Paris : pour l’élève, de 8 h à 20 h, séance du jour ou séances en retard, bilan dans les 3 jours, relances après 3, 7, 14 et 30 jours sans activité, accueil pas terminé (2 puis 7 jours après l’activation), fin de pause le lendemain, message de l’équipe non lu depuis 24 h, bilan de la semaine le lundi ; de 18 h à 21 h, cartes à réviser (s’il n’a pas révisé) et contrat sans réponse depuis 2 puis 5 jours. Pour le professeur référent, à toute heure, un élève qui passe en alerte ; le lundi, sa fiche absente de l’annuaire pour une raison qu’il corrige. Pour le personnel, point du jour du lundi au vendredi de 8 h à 18 h (rien s’il n’y a rien ; l’administration y voit aussi signalements, retours de testeurs et élèves en alerte sans professeur). Un identifiant de source par destinataire et par jour, palier ou objet empêche les doublons ; les rappels qui interrogent Apprentissage, Évaluations ou Identités (soir de l’élève, point du jour, annuaire) sont vérifiés une fois par jour (`tracking.reminder_checks`, gardé 8 jours), 25 destinataires à la fois et 4 lots au plus par passage ; une source injoignable fait réessayer au passage suivant. Chaque compte peut masquer la catégorie « Rappels » dans ses réglages d’avis.

Notifications push sur l’appareil (EVO-063) : `jobs/sync` envoie aussi, après les rappels et jamais de 21 h à 8 h (Paris), les avis non lus et les messages non lus arrivés depuis le passage précédent aux appareils activés dans « Mon profil » (un envoi résumé par compte et par passage, contenu chiffré pour l’appareil, sans le texte des messages). Suivi appelle alors les services push des navigateurs sur Internet (`fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`, `*.push.apple.com` ; aucune autre adresse acceptée, pas de redirection) : la sortie Internet par défaut de Cloud Run suffit. Clés VAPID dans Secret Manager (`linguacap-push-public-key`, `linguacap-push-private-key`), lues par le seul compte `linguacap-tracking` (`PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY`) : créées une seule fois par le responsable produit (fait le 15 décembre 2026, secrets branchés sur Suivi) ; `deploy-cloud-run.ps1` les reprend si elles existent, sans jamais en créer. Sans clés, rien n’est envoyé et l’encart « Sur cet appareil » affiche « Bientôt disponibles ». Changer la paire ferait perdre tous les appareils abonnés.

Temps réel (EVO-065) : le navigateur ouvre un canal privé Supabase Realtime (`wss://<projet>.supabase.co/realtime/v1`, en direct, pas par le Worker ni la passerelle) avec le jeton de session ; la base y envoie des signaux sans contenu depuis les déclencheurs du schéma `lingua_realtime` (migration `20261216000200`). Aucun service ni réglage de plus : la politique du canal est posée par la migration, et `jobs/sync` la repose si Realtime n’avait pas encore sa table (`lingua_realtime.ensure()`). Suivi lit `lingua_realtime.outbox_pending()` (droits dans `db-grants.sql`) pour rattraper les événements avant la vue d’ensemble et la fiche d’un élève. Canal indisponible : l’interface revient d’elle-même aux relectures d’avant.

### Vague 3 (contrat 1.15.0) : inscription, suppression, signalements, ressources, examens de passage

Appels ajoutés : Identités → Apprentissage, Évaluations et Suivi (effacement et export d’un compte ; Médias est déjà appelé), Suivi → Identités pour les comptes « À traiter » de l’administration (déjà autorisé). À configurer avant de publier Identités (`deploy-cloud-run.ps1` le fait pour une installation neuve) :

```powershell
foreach ($target in @('learning', 'assessment', 'tracking')) {
  $url = gcloud run services describe "linguacap-$target" --region=europe-west1 --format='value(status.url)'
  gcloud run services update linguacap-identity --region=europe-west1 --update-env-vars="$($target.ToUpperInvariant())_URL=$url"
  gcloud run services add-iam-policy-binding "linguacap-$target" --region=europe-west1 `
    --member=serviceAccount:linguacap-identity@linguacap-prod-dvfjor.iam.gserviceaccount.com --role=roles/run.invoker
}
```

Réglages d’Identités (variables d’environnement ; secrets dans Secret Manager, lus par le compte `linguacap-identity`) :

| Réglage | Rôle |
| --- | --- |
| `SIGNUP_OPEN` | `false` par défaut : `POST /public/signup` répond 409 « Les inscriptions ouvriront bientôt ». Passer à `true` **seulement après validation des conditions d’utilisation et de la politique de confidentialité** par le responsable produit (décision Q9). |
| `TERMS_VERSION` | Version courante des textes juridiques (`2026-12` par défaut), identique à la constante de l’interface ; le script de déploiement la transmet si elle est fournie (forme `AAAA-MM`). |
| `TURNSTILE_SECRET_KEY` (secret `linguacap-turnstile-secret`) | Clé secrète Cloudflare Turnstile. Widget à créer dans le tableau de bord Cloudflare (Turnstile › Add widget, mode « Managed », nom d’hôte `linguaklar.emichfer.org`) ; la clé de site va dans `VITE_TURNSTILE_SITE_KEY` (variable publique du build de l’interface). Sur Cloud Run, une clé absente ou de test rend la vérification indisponible (503) : l’inscription ne s’ouvre jamais sans vraie clé. En local, les clés de test publiées par Cloudflare sont évaluées sans réseau (`1x…` : seul le jeton factice `XXXX.DUMMY.TOKEN.XXXX` passe). Le Worker autorise le cadre du widget (`frame-src https://challenges.cloudflare.com`). |
| `RESEND_API_KEY` (secret `linguacap-resend-key`) | Clé d’API Resend limitée à l’envoi, domaine `notifications.emichfer.org` (déjà vérifié pour le SMTP de Supabase) ; expéditeur `MAIL_FROM` (`LinguaKlar <no-reply@notifications.emichfer.org>` par défaut). Quatre courriels en français : inscription validée, inscription refusée, suppression programmée, suppression effectuée. Un message par genre, par compte et par jour au plus ; journal sans contenu (`identity.mail_log`, 90 jours). Sans clé, aucun courriel n’est envoyé (les pages d’état et la cloche suffisent). |
| `MAIL_FROM` | Expéditeur des courriels d’Identités ; transmis par le script s’il est fourni, sinon valeur par défaut. |
| `MEDIA_URL`, `LEARNING_URL`, `ASSESSMENT_URL`, `TRACKING_URL` | Services appelés pour l’effacement et l’export ; posés par le script (adresse ajoutée après coup si le service n’est pas encore déployé), avec l’autorisation d’appel correspondante. |
| `LINGUACAP_SCHEDULER_ACCOUNT` | Compte `linguacap-scheduler` (contrôlé dans le jeton OIDC du traitement quotidien), comme pour Suivi. |

```powershell
# Secrets (valeurs saisies sans écho, jamais dans l'historique)
$turnstile = Read-Host 'Clé secrète Turnstile' -AsSecureString
[Net.NetworkCredential]::new('', $turnstile).Password | gcloud secrets create linguacap-turnstile-secret --data-file=-
$resend = Read-Host 'Clé Resend' -AsSecureString
[Net.NetworkCredential]::new('', $resend).Password | gcloud secrets create linguacap-resend-key --data-file=-
foreach ($secret in @('linguacap-turnstile-secret', 'linguacap-resend-key')) {
  gcloud secrets add-iam-policy-binding $secret --role=roles/secretmanager.secretAccessor `
    --member=serviceAccount:linguacap-identity@linguacap-prod-dvfjor.iam.gserviceaccount.com
}
gcloud run services update linguacap-identity --region=europe-west1 `
  --update-secrets="TURNSTILE_SECRET_KEY=linguacap-turnstile-secret:latest,RESEND_API_KEY=linguacap-resend-key:latest" `
  --update-env-vars="SIGNUP_OPEN=false,LINGUACAP_SCHEDULER_ACCOUNT=$scheduler"
```

Traitement quotidien d’Identités (`POST /v1/internal/identity/jobs/daily`, même autorisation que `jobs/sync` : jeton OIDC de `linguacap-scheduler`, ou secret interne pour la recette ; un seul passage à la fois, idempotent) : exécute les suppressions échues, reprend celles en échec, fait passer à l’exécution un professeur dont les élèves ont été réaffectés, expire les demandes d’inscription non vérifiées après 7 jours, purge les demandes closes depuis 30 jours et le journal des courriels de plus de 90 jours. Cinquante suppressions au plus par passage, chacune appelant quatre services : le script donne à `linguacap-identity` un délai de requête de 300 s (20 s pour les autres services). Le script ne crée pas la tâche planifiée : elle se crée une fois, à la main :

```powershell
gcloud run services add-iam-policy-binding linguacap-identity --region=europe-west1 --member="serviceAccount:$scheduler" --role=roles/run.invoker
$identity = gcloud run services describe linguacap-identity --region=europe-west1 --format='value(status.url)'
gcloud scheduler jobs create http linguacap-identity-daily --location=europe-west1 --schedule="0 3 * * *" --time-zone="Europe/Paris" `
  --uri="$identity/v1/internal/identity/jobs/daily" --http-method=POST --oidc-service-account-email=$scheduler --oidc-token-audience=$identity
```

Recette locale (`run-local.mjs`) : adresses des services posées explicitement, `SIGNUP_OPEN=true` (l’inscription répond 202), aucune clé Turnstile (clé de test : seul le jeton `XXXX.DUMMY.TOKEN.XXXX` passe) et aucune clé Resend (aucun envoi, une ligne de journal sans donnée personnelle). La recette appelle le traitement quotidien avec le secret interne.

Ouverture de l’inscription publique (textes juridiques validés par le responsable produit le 15/12/2026 et complétés le 16/12/2026, EVO-089 ; inscription ouverte avec ce déploiement). Procédure, à refaire si l’inscription a été refermée :

1. Passer `LEGAL_TEXTS_VALIDATED` à `true` dans `linguacap-react/src/features/legal/legal-texts.ts` (textes définitifs, version `TERMS_VERSION` inchangée ou relevée des deux côtés), puis publier sur `production`. Tant qu’elle vaut `false`, un build garde l’inscription fermée, même avec `VITE_SIGNUP_OPEN=true`.
2. Vérifier les secrets `linguacap-turnstile-secret` et `linguacap-resend-key` (ci-dessous) et leur lecture par `linguacap-identity` (`--update-secrets`), puis passer `SIGNUP_OPEN=true` sur le service : `gcloud run services update linguacap-identity --region=europe-west1 --update-env-vars=SIGNUP_OPEN=true`. Le trafic de chaque service est attribué à une révision nommée (publication par `infra/ci/deploy-service.sh`) : la révision créée par `update` ne reçoit rien tant qu’elle n’est pas promue (`gcloud run services update-traffic linguacap-identity --region=europe-west1 --to-revisions=<révision>=100`). Les publications suivantes gardent les variables et les secrets du service. Le script `deploy-cloud-run.ps1`, lui, réécrit tout : relancé sans `SIGNUP_OPEN=true`, il referme l’inscription (409).
3. Interface : le workflow de production lit les variables de l’environnement GitHub `production` : `TURNSTILE_SITE_KEY` (clé de site, publique) et `SIGNUP_OPEN` (`true` pour ouvrir), transmises à Vite (`VITE_TURNSTILE_SITE_KEY`, `VITE_SIGNUP_OPEN`). Les poser (`gh variable set … --env production`) avant la publication du commit de l’étape 1. Sans `SIGNUP_OPEN`, un build reste fermé ; sans clé de site, le widget ne s’affiche pas (la clé de test n’est utilisée qu’en développement).

Supabase Auth : `enable_signup` reste **fermé** (`supabase/config.toml`) : l’inscription publique passe par Identités, qui vérifie Turnstile et ses débits puis envoie l’invitation Supabase existante. Le gabarit d’invitation du projet hébergé devient commun aux invitations et aux demandes d’inscription : objet « Activez votre compte LinguaKlar », texte neutre (« Confirmez votre adresse et choisissez votre mot de passe »), sans mention d’un invitant.

Suppressions de comptes (EVO-049) : une demande (personne : J+14 ; administration : J+14 ou immédiate) passe par `scheduled`, puis `processing` (compte refusé partout), puis `done` ; un professeur qui a encore des élèves reste `waiting` jusqu’à leur réaffectation (compte `deletions` dans la cloche de l’administration). Une étape en échec laisse la demande `failed` avec un message sans donnée personnelle (liste « Suppressions » de Utilisateurs) et le passage quotidien suivant la reprend ; l’exécution est idempotente. Jamais le dernier administrateur actif. L’export (`GET /me/export`, trois par jour) assemble un document JSON des parts de chaque service, sans les fichiers.

Ressources du professeur (EVO-014) : espace Storage privé `linguacap-resources` (migration `20261210000400`), noms aléatoires ; Médias signe les lectures 300 s pour un lecteur autorisé par Apprentissage. Examens de passage (EVO-017) : import des banques `--bank examens` en brouillon, relecture humaine, puis publication niveau par niveau (refusée tant que le niveau n’a pas de cours publié).

### Vague 4 (contrat 1.16.0) : examens blancs, certificat visé, suiveurs, annuaire

Aucun secret, aucune variable ni aucune tâche Cloud Scheduler nouveaux. Les appels ajoutés passent par des autorisations déjà en place (`$dependsOn` de `deploy-cloud-run.ps1`, à vérifier sur un projet existant) : Apprentissage → Évaluations (contrôle de la tentative d’examen blanc qui termine une activité `mock`), Identités → Apprentissage (passation d’une demande de suivi acceptée), Suivi → Identités et Apprentissage (liens de suivi, synthèse du suiveur, fils du canal `follower`).

1. Vague 3 déployée (ou déployée avec). Migrations `20261211000100` à `20261211000700`, puis `db-grants.sql` (tables `identity.follower_links`, `identity.teacher_requests`, `assessment.mock_attempts`, `assessment.practice_grading_settings`, `tracking.follower_message_reads`, `tracking.follower_digests`).
2. Services dans l’ordre : Catalogue (genre `mock`, formats), Évaluations, Apprentissage, Identités, Suivi, puis passerelle, Worker et interface. Suivi avant l’interface : l’ancien service refuse le canal `follower` (400).
3. Import des examens blancs : `--bank blancs` (`content/de-blancs`, construit par `build-exercices.mjs --kind blanc`) en brouillon, relecture humaine, publication niveau par niveau (refusée tant que le niveau n’a pas de cours publié). `.travail/publier-production.ps1` envoie examens de passage et examens blancs en brouillon ; `-PublierExamens` les publie après relecture.
4. Ouverture : l’annuaire liste aussitôt les professeurs « disponibles » avec une présentation de 80 caractères au moins ; prévenir les professeurs du pilote et leur faire relire leur présentation avant. Gabarit d’invitation Supabase commun : vérifier qu’il convient à un suiveur (« Activez votre compte LinguaKlar »).

Traitements : le traitement quotidien d’Identités expire en plus les invitations de suiveurs et les demandes de suivi échues et rejoue les passations restées en attente ; la synthèse hebdomadaire des suiveurs (`follow_digest`) est produite par l’import des avis de Suivi. Effacement : un élève effacé emporte ses liens, ses invitations de suiveurs et les fils `follower` ; un suiveur effacé laisse ses messages sous « Ancien suiveur ».

Recette locale : la partie « Vague 4 » de `smoke.mjs` importe la banque d’essai `content/blancs/essai/de-blancs` (`--bank blancs`) et appelle Apprentissage en direct pour rejouer une passation (`LINGUACAP_SMOKE_LEARNING`, `http://127.0.0.1:8084` par défaut, secret interne).

### Banques de quiz LinguaKlar (EVO-156) : migration et clé de contenu

1. Migration `20270117000100_catalogue_quiz_banks.sql`, puis `db-grants.sql` (table `catalogue.quiz_banks`, lue et écrite par `lingua_catalogue`).
2. Services : Catalogue, puis Évaluations (qui tire la banque publiée, et les cours si aucune banque n’est publiée), puis passerelle et interface.
3. Import des banques : `node infra/content/import-content.mjs … --quiz --server-dry-run`, puis `--quiz --publish` (guide : [`content/quiz/README.md`](../../content/quiz/README.md)).
4. Facultatif, import sans compte : le responsable crée le secret `linguacap-content-key` (commande dans le guide, jamais affichée ni écrite dans un fichier) ; `deploy-cloud-run.ps1` le lie alors à Catalogue (`LINGUACAP_CONTENT_KEY`, lecture accordée à `linguacap-catalogue`). Sans secret, l’import par clé répond 403.

Recette locale : `run-local.mjs` tire une clé de contenu à chaque démarrage ; la partie « EVO-156 » de `smoke.mjs` importe la banque A1 du dépôt par l’administration puis par la clé, l’édite, la publie et revient à une version.

## Exploitation du pilote

### Journaux corrélés et erreurs

La passerelle attribue à chaque appel un identifiant, renvoyé à l’interface dans l’en-tête `X-Request-Id` et transmis aux services appelés. Chaque ligne de journal le porte entre parenthèses, et chaque requête laisse une ligne de synthèse (`org.linguacap.requests` : méthode, route, statut, durée, sans paramètres ni contenu). Retrouver un appel dans tous les services :

```powershell
gcloud logging read '"<identifiant>"' --project=linguacap-prod-dvfjor --freshness=1d --format="table(resource.labels.service_name,timestamp,textPayload)"
```

Les traces d’exception Java des journaux Cloud Run sont regroupées par Cloud Error Reporting (console Google Cloud › Error Reporting) ; les réponses 5xx sont journalisées en avertissement.

### Limites du pilote

| Ressource | Limite | Où |
| --- | --- | --- |
| Instances Cloud Run | passerelle : 3 instances au plus ; chaque service : 2 ; 20 requêtes simultanées par instance, aucune instance à vide | `deploy-cloud-run.ps1`, réglé à la main sur un projet existant (le déploiement continu garde le réglage) |
| Connexions PostgreSQL | 3 par instance, soit 6 au plus par service (36 au total), attente de 4 s au plus | `quarkus.datasource.jdbc.*` |
| Corps de requête | 64 Ko par service, 1 Mo pour la passerelle et le Catalogue (versions complètes de niveau) | `quarkus.http.limits.max-body-size` |
| Appels entre services | 3 s de connexion, 25 s de réponse (une lecture refusée par le frontal ou dont la connexion casse est retentée une fois) ; 30 s entre le Worker et la passerelle ; 35 s dans le navigateur, où une lecture passagèrement indisponible (réseau, 502, 503, 504) est retentée deux fois | `ServiceClient`, Worker, `requestApi` |
| Durée d’une requête Cloud Run | 60 s ; Suivi 120 s (synchronisation) ; Identités 300 s (traitement quotidien) | `deploy-cloud-run.ps1`, réglée à la main sur un projet existant |
| Sessions | une session vérifiée par Supabase Auth est retenue 60 s par la passerelle, et reste reconnue jusqu’à l’expiration de son jeton si Supabase Auth ne répond pas ; l’accès ouvert d’un compte est retenu 15 s (effacé par toute écriture chez Identités) | `SupabaseAuth`, `OpenProfiles` |
| Démarrages à froid | le Worker interroge `/api/v1/health` toutes les 5 minutes (déclencheur cron) : la passerelle et les six services restent chauds | `wrangler.jsonc`, `keepWarm` |
| Fichiers | images 5 Mo, sons 15 Mo, productions orales 25 Mo ; 20 dépôts en attente par auteur | Médias |
| Supports d’une séance | 150 adresses temporaires par lecture ; 1 000 médias par publication | Médias |
| Site | HTTPS imposé (redirection 301), HSTS, `nosniff`, pas d’intégration dans un cadre tiers ; fichiers hachés de `/assets/` gardés un an par le navigateur (`immutable`), la page revalidée à chaque visite | Worker |
| Lectures en parallèle | au plus 4 lectures simultanées vers un même service par requête (séance, vue d’ensemble du suivi) ; avis importés pendant la lecture du résumé des notifications, producteurs lus ensemble | `Parallel`, `ServiceClient.requestAll`, `NotificationFeed` |

### Indisponibilité temporaire d’un service

La recette arrête puis relance des services (canal de pilotage de `run-local.mjs`) : sans Médias, une séance reste lisible et ses supports proposent de réessayer, la sonde de la passerelle passe à `degraded` ; sans Apprentissage, le traitement de Suivi signale l’erreur sans avancer son point de reprise, puis rattrape les événements au passage suivant. Les services se publient avant la passerelle et chaque contrat reste compatible avec la version précédente (ajouts seulement), car Cloud Run ne publie que les services modifiés.

### Revenir à une version précédente

- **Service Cloud Run** : lister les révisions, puis rendre le trafic à la précédente (immédiat, sans reconstruction).

  ```powershell
  gcloud run revisions list --service=linguacap-catalogue --region=europe-west1 --project=linguacap-prod-dvfjor
  gcloud run services update-traffic linguacap-catalogue --region=europe-west1 --project=linguacap-prod-dvfjor --to-revisions=<révision>=100
  ```

  Une révision se repère par le commit qu’elle porte (`linguacap-<service>-ci-<commit>-…`). Revenir en arrière sur un service et pas sur ceux qui en dépendent reste possible tant que la migration de base correspondante est additive.
- **Site et Worker** : `npx wrangler deployments list --config workers/web-proxy/wrangler.jsonc`, puis `npx wrangler rollback <version> --config workers/web-proxy/wrangler.jsonc`.
- **Base** : les migrations ne se défont pas automatiquement ; une correction passe par une nouvelle migration, ou par la restauration d’une sauvegarde.

### Sauvegarde et restauration

[backup.mjs](backup.mjs) exporte les schémas des six services (`pg_dump`, PostgreSQL 17 en conteneur) et copie les fichiers des quatre espaces Storage (cours, productions, photos de profil, ressources du professeur) ; [restore-check.mjs](restore-check.mjs) restaure l’export dans une base jetable et compare chaque table et chaque fichier au relevé de l’export. La recette exécute les deux à chaque passage.

En production (l’URL PostgreSQL et la clé serveur sont demandées sans écho ; le dossier contient des données personnelles, à garder hors du dépôt sur un support chiffré) :

```powershell
node infra/pilot/backup.mjs --out D:\sauvegardes\linguacap-2026-11-20 --storage https://dvfjorbapyxsitbvnoww.supabase.co
node infra/pilot/restore-check.mjs D:\sauvegardes\linguacap-2026-11-20
```

Restaurer réellement : appliquer les migrations sur la base cible (`supabase db push`), puis `pg_restore --data-only --no-owner` de l’export, puis `db-grants.sql` ; redéposer les fichiers dans les espaces Storage de même nom. Les comptes d’authentification (schéma `auth`, géré par Supabase) ne font pas partie de l’export : ils se conservent dans le projet Supabase ou se recréent par invitation.

Conservation (EVO-049) : garder les copies **30 jours au plus** et supprimer les plus anciennes à chaque nouvelle copie (un compte effacé disparaît ainsi des sauvegardes 30 jours après). Avant une restauration, exporter la liste des effacements faits depuis la date de la copie (`select user_id, completed_at from identity.account_deletions where status = 'done' and completed_at >= <date de la copie>`) ; après la restauration, **rejouer ces effacements** (remettre chaque demande à `scheduled` avec une échéance passée, puis lancer le traitement quotidien) : l’exécution est idempotente. Durée de conservation des sauvegardes gérées par Supabase (quotidiennes, PITR) : à confirmer dans les paramètres du projet.

## Première mise en ligne (manuelle)

Ces étapes ont servi au premier déploiement et restent utiles pour recréer l’infrastructure.

1. Rattacher le dépôt à Supabase et vérifier le projet cible avec `npx supabase db push --remote --dry-run`. Puis appliquer les migrations et importer le média du cours avec `node scripts/seed-course-media.mjs --allow-remote`, en configurant l’URL et la clé serveur requises dans le processus.
2. Configurer les redirections Supabase Auth vers `/activer-compte` et `/reinitialiser` sur `https://linguaklar.emichfer.org`. Configurer le SMTP Resend pour l’expéditeur `no-reply@notifications.emichfer.org`.
3. Compiler avec `services/mvnw` et utiliser `deploy-cloud-run.ps1` avec `-Project` et `-Region` depuis la version validée. Le script attend les variables `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_PASSWORD`, `SUPABASE_DB_HOST`, `SUPABASE_DB_USER` et `SUPABASE_PROJECT_REF` dans le processus. Renseigner `SUPABASE_DB_CA_PATH` avec le chemin du certificat racine officiel téléchargé depuis les paramètres de la base Supabase. Le script authentifie la connexion TLS au pooler, stocke les secrets d’exécution dans Google Secret Manager et associe les identités de service aux droits nécessaires.
4. Configurer les deux variables Vite publiques correspondant au projet hébergé. Depuis la version publiée sur `production`, utiliser `deploy-web.ps1` avec le projet et la région. Il produit le build d’intégration, récupère l’URL de la passerelle et configure le secret de liaison du Worker. Vérifier le domaine, la sonde et la connexion.

## Premier administrateur

Le premier administrateur est créé par une opération serveur, refusée dès qu’un administrateur actif existe :

```sh
# Pile locale démarrée
node infra/pilot/bootstrap-admin.mjs --local --email admin@exemple.fr --name "Prénom Nom"
# Projet hébergé : SUPABASE_URL, SUPABASE_SECRET_KEY et SUPABASE_DATABASE_URL dans le processus
node infra/pilot/bootstrap-admin.mjs --email admin@exemple.fr --name "Prénom Nom"
```

Le script enregistre une invitation `admin` avec la fonction SQL `identity.bootstrap_admin_invitation`, puis Supabase Auth envoie le lien d’activation. Les comptes suivants sont invités depuis l’espace d’administration : professeurs, élèves accompagnés ou autonomes, et membres de l’équipe (rôle `staff`), qui reçoivent les permissions Catalogue ou Correction. Une adresse n’a qu’une invitation, valable sept jours, que l’on peut renvoyer ou annuler.

Le pilote contient une séance A1, les réglages de l’objectif et le suivi du résultat. Le catalogue présente les niveaux A1, A2 et B1 (contenus importés) et le brouillon B2 ; ils apparaissent partout d’après le catalogue (niveaux dynamiques). L’enrichissement des leçons, les examens complets, les groupes de classe, les alertes automatiques et les indicateurs d’usage détaillés suivent le [backlog du MVP](../../PLAN_FONCTIONNALITES.md).
