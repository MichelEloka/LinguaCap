# Notifications de LinguaKlar

Ce document dresse l’inventaire de tout ce qui prévient quelqu’un dans LinguaKlar : les avis de la cloche, les vignettes affichées pendant qu’on se sert de l’appli, les notifications envoyées sur l’appareil et les « À traiter ». Il fixe aussi la règle à suivre pour chaque nouvelle fonctionnalité.

Le contrôle `node infra/ci/check-notifications.mjs`, joué par la CI dans le job « Outils de livraison », relit le code. Il échoue dans deux cas : un genre créé par le code manque dans les tableaux ci-dessous, ou un genre des tableaux n’existe plus dans le code.

## La règle

1. **Tout événement qui concerne une autre personne que son auteur la prévient.** La personne reçoit un avis dans sa cloche. Si elle est connectée, une vignette s’affiche. Sinon, une notification part sur son appareil. Les deux ne se doublent pas : Suivi ne pousse rien à un compte connecté, c’est-à-dire LinguaKlar ouvert depuis moins de 150 s et utilisé depuis moins de 2 minutes.
2. **Jamais à l’auteur de l’action.** Celui qui agit voit déjà le résultat à l’écran.
3. **Jamais de texte privé sur l’appareil.** Un écran verrouillé ou un appareil partagé ne montre ni le texte d’un message, ni un motif écrit, ni une réponse ou un compte rendu de l’équipe. Une phrase générale le remplace : voir la colonne « Texte poussé » et `PushRules.PRIVATE_BODIES`. L’avis de la cloche, lu une fois connecté, garde son texte.
4. **Les textes s’écrivent en Java, dans Suivi.** Ils se trouvent dans `NotificationFeed` et les classes voisines : `EventNotices`, `ClassNotices`, `WallNotices`, `GameNotices`, `MeetingNotices`, `LiveInvites`, `ReminderRules`, `PushRules`. Ils sont donc traduits (`linguacap-react/src/i18n/en.json`) et inventoriés. Un avis ne se crée jamais en SQL. Un déclencheur SQL ne pose que des notifications poussées sans avis (messages, questions, quiz qui commence), dans `tracking.push_queue`.
5. **Genre `catégorie_précision`, écrit en entier.** On écrit `school_member_joined`, jamais `"school_" + précision`. La catégorie décide du réglage qui masque l’avis.
6. **Un lien précis.** Le lien ouvre l’écran où l’on agit : la conversation, l’onglet ou la fiche, jamais un accueil générique quand un écran précis existe.

### Catégories

| Catégorie | Réglage (Profil, onglet « Notifications ») | Masquable |
|---|---|---|
| `planning` | Planning | oui |
| `path` | Parcours | oui |
| `contract` | Contrat | oui |
| `grading` | Corrections | oui |
| `assignment` | Accompagnement | oui |
| `report` | Signalements | oui |
| `follow` | Suivi | oui |
| `directory` | Annuaire | oui |
| `reminder` | Rappels | oui |
| `feedback` | Avis | oui |
| `school` | École | oui |
| `class` | Classes | oui |
| `game` | Jeux et défis | oui |
| `meeting` | Rencontres | oui |
| `account`, `certificate`, `teacher`, `tester` | Compte, certificats, professeur, tests | non |
| `todo`, `question`, `peer`, `group` | Notifications poussées sans avis (« À traiter », questions, messages) | non, sauf le jeu `game_live` qui suit « Jeux et défis » |

Une catégorie masquée disparaît de la cloche, des vignettes et de l’appareil. Le service ne la liste plus, et `unreadUpdates` ne la compte plus.

### Lire les tableaux

- **Avis** : « oui » veut dire que l’événement crée un avis dans la cloche et sur la page Notifications.
- **Vignette** : ce qui s’affiche quand la personne est connectée.
  - « 6 s » : la vignette part seule au bout de 6 secondes.
  - « gardée » : elle reste jusqu’à sa fermeture. C’est le cas des messages et des « À traiter ».
  - « À traiter » : la vignette « À traiter » de la cloche, gardée.
  - « bandeau » : l’écran a son propre bandeau d’invitation.
  - « non » : aucune vignette.
- **Appareil** : « oui » veut dire que la notification part hors connexion. Il faut pour cela un appareil inscrit, une catégorie non masquée, un avis encore non lu et âgé de moins de 12 h. Les rafales sont regroupées en « N nouvelles notifications ». Une autre durée de garde est indiquée quand elle s’applique.
- **Texte poussé** : « avis » veut dire que le titre et le texte de l’avis partent tels quels. Sinon, la colonne donne le texte envoyé.

## Identités

### Comptes et droits

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Compte invité validé (à la personne invitée) | `account_approved` | `account` | oui | 6 s | oui | `/espace` | avis |
| Inscription validée par l’équipe (au titulaire : compte ouvert, ou compte déjà ouvert par l’accès immédiat rendu définitif, EVO-149) | `account_approved` | `account` | oui | 6 s | oui | `/espace` | avis |
| Compte invité validé, refusé ou retiré (à qui l’a invité, à l’élève d’un suiveur invité) | `account_invitation_approved`, `account_invitation_rejected`, `account_invitation_withdrawn` | `account` | oui | 6 s | oui | élèves, école, suiveurs ou tests selon l’invitation | avis |
| Compte réactivé par l’équipe | `account_enabled` | `account` | oui | 6 s | oui | `/espace` | avis |
| Suppression du compte programmée ou annulée par l’équipe | `account_deletion_scheduled`, `account_deletion_cancelled` | `account` | oui | 6 s | oui | `/espace/profil` | avis |
| Rang de chef administrateur donné ou retiré | `account_rank_changed` | `account` | oui | 6 s | oui | `/espace` | avis |
| Droits d’administration changés | `account_rights_changed` | `account` | oui | 6 s | oui | `/espace` | avis |
| Permissions changées (catalogue, correction) | `account_permissions_changed` | `account` | oui | 6 s | oui | `/espace` | avis |
| Rôle changé par l’équipe | `account_role_changed` | `account` | oui | 6 s | oui | `/espace` | avis |
| Pièce d’identité du suiveur vérifiée, refusée ou expirée | `account_identity_verified`, `account_identity_refused`, `account_identity_expired` | `account` | oui | 6 s | oui | `/espace/profil?onglet=identite` | avis (sans le motif) |
| Élève de moins de 15 ans sans suiveur : rappels (à l’élève, à son professeur) | `account_minor_reminder` | `account` | oui | 6 s | oui | `/espace/profil?onglet=suiveurs`, fiche de l’élève | avis |
| Élève de moins de 15 ans supprimé faute de suiveur (à son professeur) | `account_minor_deleted` | `account` | oui | 6 s | oui | `/espace/eleves` | avis |
| Accès testeur donné | `tester_granted` | `tester` | oui | 6 s | oui | `/espace/tests` | avis |

### Professeurs et certificats de langue

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Demande pour devenir professeur acceptée | `teacher_application_approved` | `teacher` | oui | 6 s | oui | `/espace/profil` | avis |
| Demande pour devenir professeur refusée | `teacher_application_refused` | `teacher` | oui | 6 s | oui | `/espace/profil?onglet=certificats` | « Ouvrez LinguaKlar pour lire le motif. » |
| Certificat de langue vérifié | `teacher_certificate_verified` | `teacher` | oui | 6 s | oui | `/espace/profil?onglet=certificats` | avis |
| Certificat de langue refusé | `teacher_certificate_refused` | `teacher` | oui | 6 s | oui | `/espace/profil?onglet=certificats` | « Ouvrez LinguaKlar pour lire le motif et envoyer un autre certificat. » |
| Certificat de langue demandé, avec ou sans échéance | `teacher_certificate_required` | `teacher` | oui | 6 s | oui | `/espace/profil?onglet=certificats` | avis |
| Échéance du certificat passée | `teacher_certificate_expired` | `teacher` | oui | 6 s | oui | `/espace/profil?onglet=certificats` | avis |
| Exemption du certificat donnée ou retirée | `teacher_certificate_exempted`, `teacher_certificate_exemption_revoked` | `teacher` | oui | 6 s | oui | `/espace/profil?onglet=certificats` | avis |
| Professeur en attente de certificat, puis titre obtenu (à ses élèves) | `teacher_title_pending`, `teacher_title_acquired` | `teacher` | oui | 6 s | oui | `/espace/contrat` | avis |

### Écoles

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Nouvelle publication dans le fil de l’école (à chaque membre actif sauf l’auteur) | `school_post` | `school` | oui | 6 s | oui | `/espace/messages?onglet=ecole` | avis (jamais le texte de la publication) |
| Publication masquée par la modération (à son auteur, si un autre l’a masquée) | `school_post_hidden` | `school` | oui | 6 s | oui | `/espace/messages?onglet=ecole` | avis |
| Demande d’adhésion acceptée | `school_request_accepted` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Demande d’adhésion refusée, ou close parce que l’école a fermé | `school_request_refused` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Nouveau membre arrivé avec le code ou une invitation (au principal, au référent) | `school_member_joined` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Élève rattaché à l’école avec son professeur | `school_joined_with_teacher`, `school_learners_attached` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Membre retiré de l’école (à la personne retirée) | `school_removed` | `school` | oui | 6 s | oui | `/espace` | avis |
| Membre parti de lui-même (au principal) | `school_member_left` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Élève parti (devenu professeur, changé de professeur) | `school_learner_left` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Professeur parti : élèves confiés à un autre | `school_referent_changed` | `school` | oui | 6 s | oui | `/espace/eleves`, `/espace/ecole` | avis |
| École fermée (à chaque membre) | `school_closed` | `school` | oui | 6 s | oui | `/espace` | avis |
| École suspendue puis rouverte par l’équipe | `school_suspended`, `school_reactivated` | `school` | oui | 6 s | oui | `/espace`, `/espace/ecole` | avis |
| Nouveau principal (au successeur, aux autres professeurs) | `school_principal_changed` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Invitation d’un professeur envoyée, renvoyée ou rappelée (à l’invité) | `school_teacher_invitation`, `school_teacher_invitation_reminder` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Invitation acceptée, déclinée ou expirée (au principal) | `school_teacher_invitation_accepted`, `school_teacher_invitation_declined`, `school_teacher_invitation_expired` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Invitation retirée par le principal (à l’invité) | `school_teacher_invitation_cancelled` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |
| Compte professeur ouvert par une invitation (à l’administration) | `school_teacher_invited` | `school` | oui | 6 s | oui | `/espace/ecoles?ecole=…` | avis |
| Demandes d’adhésion en attente depuis plus de 3 jours (au principal) | `school_requests_reminder` | `school` | oui | 6 s | oui | `/espace/ecole` | avis |

### Classes

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Ajouté à une classe (élève ou professeur) | `class_added` | `class` | oui | 6 s | oui | `/espace/classes` | avis |
| Retiré d’une classe | `class_removed` | `class` | oui | 6 s | oui | `/espace/classes` | avis |
| La classe change de niveau | `class_level_changed` | `class` | oui | 6 s | oui | `/espace/classes` | avis |
| La classe est archivée | `class_archived` | `class` | oui | 6 s | oui | `/espace/classes` | avis |

### Annuaire et accompagnement

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Demande de suivi reçue par un professeur | `todo_teacher_requests` | `todo` | non | À traiter | oui | `/espace/demandes` | « Nouvelle demande de suivi » |
| Demande de suivi acceptée | `directory_request_accepted` | `directory` | oui | 6 s | oui | `/espace/messages` | avis |
| Demande de suivi refusée (motif choisi dans une liste) | `directory_request_declined` | `directory` | oui | 6 s | oui | `/espace/professeurs` | avis |
| Demande de suivi expirée ou retirée | `directory_request_expired`, `directory_request_withdrawn` | `directory` | oui | 6 s | oui | `/espace/professeurs` | avis |
| Le professeur demande un avis à son élève | `directory_review_requested` | `directory` | oui | 6 s | oui | `/espace/contrat?avis=1` | avis |
| Avis d’un élève reçu ou modifié (au professeur) | `directory_review_received` | `directory` | oui | 6 s | oui | `/espace/profil#avis` | avis (sans le commentaire) |
| Avis d’un élève masqué ou rétabli par l’équipe (à son auteur) | `directory_review_hidden`, `directory_review_shown` | `directory` | oui | 6 s | oui | `/espace/contrat` | avis |
| Professeur référent attribué, retiré, élève parti (à l’élève et au professeur) | `assignment_teacher` | `assignment` | oui | 6 s | oui | `/espace/messages`, fiche de l’élève, `/espace/eleves`, `/espace/professeurs` | avis |
| Correcteur attribué (à l’élève et au correcteur) | `assignment_reviewer` | `assignment` | oui | 6 s | oui | `/espace/messages`, `/espace/corrections` | avis |

### Administration

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Demande d’inscription vérifiée, compte invité à valider | `todo_signups` | `todo` | non | À traiter | oui | `/espace/utilisateurs?onglet=demandes` | « Nouvelle demande d’inscription à examiner », « Nouveau compte invité à valider » |
| Suppression de compte en attente | `todo_deletions` | `todo` | non | À traiter | oui | `/espace/utilisateurs?onglet=suppressions` | « N suppressions de compte en attente » |
| Élève de moins de 15 ans sans suiveur, échéance sous 7 jours | `todo_minors` | `todo` | non | À traiter | oui | `/espace/utilisateurs?onglet=mineurs` | « N élèves de moins de 15 ans sans suiveur » |
| Pièce d’identité de suiveur à vérifier | `todo_identity_checks` | `todo` | non | À traiter | oui | `/espace/utilisateurs?onglet=identites` | « N pièces d’identité à vérifier » |
| Certificat de langue de professeur à vérifier | `todo_language_certificates` | `todo` | non | À traiter | oui | `/espace/utilisateurs?onglet=certificats` | « N certificats de langue à vérifier » |
| Demande pour devenir professeur | `todo_teacher_applications` | `todo` | non | À traiter | oui | `/espace/utilisateurs?onglet=demandes` | « N nouvelles demandes pour devenir professeur » |
| Demande d’adhésion à une école (au principal) | `todo_school_requests` | `todo` | non | À traiter | oui | `/espace/ecole?onglet=demandes` | « Un élève (un professeur) demande à rejoindre votre école » |

## Apprentissage

### Parcours et planning

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Planning modifié (par le professeur ou l’équipe pour l’élève, par l’élève pour son professeur) | `planning_updated` | `planning` | oui | 6 s | oui | `/espace/planning`, fiche de l’élève | avis |
| Parcours mis en pause ou repris | `planning_paused`, `planning_resumed` | `planning` | oui | 6 s | oui | `/espace/planning`, fiche de l’élève | avis |
| Séance modifiée (contenu, ordre, date) | `planning_session` | `planning` | oui | 6 s | oui | `/espace/planning` | avis |
| Modification d’une séance annulée | `planning_session_restored` | `planning` | oui | 6 s | oui | `/espace/planning` | avis |
| Cours ou ressource ajouté au parcours | `path_course_added` | `path` | oui | 6 s | oui | `/espace/planning` | avis |
| Cours ou ressource retiré du parcours | `path_course_removed` | `path` | oui | 6 s | oui | `/espace/planning` | avis |
| Contenu proposé hors planning | `path_proposed` | `path` | oui | 6 s | oui | `/espace` | avis |
| Série d’exercices proposée | `path_practice_proposed` | `path` | oui | 6 s | oui | `/espace/exercices/<niveau>` | avis |
| Séquence du Ciné-club proposée | `path_film_proposed` | `path` | oui | 6 s | oui | `/espace/cine/<film>/<séquence>` | avis |

### Contrat

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Proposition de contrat qui attend une réponse (élève, professeur ou équipe) | `todo_contracts` | `todo` | non | À traiter | oui | `/espace/contrat`, `/espace/contrats` | « Un contrat attend votre réponse », « Contrat proposé par … » |
| Proposition acceptée ou refusée | `contract_accepted`, `contract_rejected` | `contract` | oui | 6 s | oui | `/espace/contrat`, fiche de l’élève | avis |
| Objectif de certificat inscrit au contrat | `contract_certificate` | `contract` | oui | 6 s | oui | `/espace/contrat` | avis |
| Contrat d’un élève confié, à valider par le nouveau professeur | `contract_handover` | `contract` | oui | 6 s | oui | `/espace/contrats` | avis |

### Rencontres en visio

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Rencontres proposées, ou changement proposé | `meeting_proposed` | `meeting` | oui | 6 s | oui | `/espace/rencontres`, fiche de l’élève (onglet rencontres) | avis |
| Rencontres acceptées | `meeting_accepted` | `meeting` | oui | 6 s | oui | idem | avis |
| Rencontres suspendues, reprises, arrêtées ou proposition déclinée | `meeting_paused`, `meeting_resumed`, `meeting_stopped` | `meeting` | oui | 6 s | oui | idem | avis (« Motif indiqué dans vos rencontres. », jamais le motif) |
| Proposition retirée | `meeting_withdrawn` | `meeting` | oui | 6 s | oui | idem | avis |
| Rencontre déplacée ou annulée | `meeting_moved`, `meeting_cancelled` | `meeting` | oui | 6 s | oui | idem | avis |
| Présence ou absence relevée, compte rendu prêt (à l’élève) | `meeting_reported` | `meeting` | oui | 6 s | oui | `/espace/rencontres` | avis (jamais le compte rendu) |
| Lien de la visio prêt | `meeting_link` | `meeting` | oui | 6 s | oui | `/espace/rencontres` | avis |
| Rappel la veille, puis peu avant | `meeting_reminder_day`, `meeting_reminder_soon` | `meeting` | oui | 6 s | oui | `/espace/rencontres`, fiche de l’élève | avis |
| Semaine des rencontres (au professeur, le lundi) | `meeting_week` | `meeting` | oui | 6 s | oui | `/espace/rencontres` | avis |

### Rappels

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Séance du jour ou séances à rattraper | `reminder_session` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace/seance/<id>` | avis |
| Bilan ou examen qui approche | `reminder_milestone` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace/planning` | avis |
| 3, 7, 14 ou 30 jours sans avancer | `reminder_inactive` | `reminder` | oui | 6 s | oui (priorité normale) | prochaine séance ou `/espace/planning` | avis |
| Accueil à terminer | `reminder_onboarding` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace/accueil` | avis |
| Fin de pause demain | `reminder_resume` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace/planning` | avis |
| Message non lu depuis la veille | `reminder_message` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace/messages` | avis (sans le texte du message) |
| Bilan de la semaine | `reminder_weekly` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace/planning` | avis |
| Cartes à revoir | `reminder_cards` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace/cartes` | avis |
| Proposition de contrat sans réponse | `reminder_contract` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace/contrat` | avis |
| Série de jours en jeu | `reminder_streak` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace` | avis |
| Point du jour du personnel | `reminder_daily` | `reminder` | oui | 6 s | oui (priorité normale) | premier « À traiter » du point | avis |
| Élève qui a besoin d’une relance (au professeur) | `reminder_alert` | `reminder` | oui | 6 s | oui (priorité normale) | fiche de l’élève | avis |
| Fiche absente de l’annuaire (au professeur) | `reminder_directory` | `reminder` | oui | 6 s | oui (priorité normale) | `/espace` ou `/espace/profil` | avis |

### Jeux, défis et quiz

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Défi reçu | `game_challenge_received` | `game` | oui | 6 s | oui | `/espace/jeux/defis?defi=<id>` | avis |
| Défi battu (à son auteur) | `game_challenge_beaten` | `game` | oui | 6 s | oui | idem | avis |
| Défi : plus que 24 heures | `game_challenge_reminder` | `game` | oui | 6 s | oui | idem | avis |
| Défi terminé (auteur et participants) | `game_challenge_closed` | `game` | oui | 6 s | oui | idem | avis |
| Un quiz en direct commence dans la classe ou l’école | `game_live` | `game` | non | bandeau | oui, 30 min | `/espace/jeux/…` (salle du quiz) | « Un quiz commence : … » |
| Quiz LinguaKlar du niveau ouvert | `game_linguaklar` | `game` | oui | bandeau | oui, 30 min | `/espace/jeux/quiz-linguaklar?partie=<id>` | avis |
| Quiz LinguaKlar annulé | `game_linguaklar_cancelled` | `game` | oui | 6 s | oui | `/espace/jeux/quiz-linguaklar` | avis |
| Partie rapide : un élève attend (aux élèves du niveau connectés ; quiz ou autre jeu, EVO-154) | `game_match_invite` | `game` | oui | bandeau | non (`game_match` prend le relais) | `/espace/jeux/partie-rapide?invitation=<id>[&jeu=<jeu>]` | aucun |
| Partie rapide en attente depuis 30 s (élèves non connectés, 2 par jour au plus, pas de 21 h à 8 h ; quiz ou autre jeu, EVO-154) | `game_match` | `game` | non | non | oui, 3 min | `/espace/jeux/partie-rapide?invitation=<id>[&jeu=<jeu>]` | « Partie rapide en attente » : « Un élève du niveau A1 vous attend pour une partie rapide (Écoute). » |
| Défi en direct d’un camarade (au camarade défié ; quiz ou autre jeu, 2 minutes pour accepter, EVO-151, EVO-154) | `game_duel_invite` | `game` | oui | bandeau | oui, 2 min, jamais de 21 h à 8 h | `/espace/jeux/partie-rapide?invitation=<id>[&jeu=<jeu>]` | avis |
| Défi en direct refusé (au lanceur) | `game_duel_declined` | `game` | oui | 6 s | oui, sauf de 21 h à 8 h | `/espace/camarades/<camarade>?defi=differe[&jeu=<jeu>]` (défi en différé du même jeu) | avis |
| Défi en direct sans réponse en 2 minutes (au lanceur) | `game_duel_missed` | `game` | oui | 6 s | oui, sauf de 21 h à 8 h | `/espace/camarades/<camarade>?defi=differe[&jeu=<jeu>]` | avis |
| Défi LinguaKlar ouvert : défi du jour (17 h) ou défi envoyé par l’équipe (aux élèves du niveau, 2 000 au plus, EVO-161) | `game_daily` | `game` | oui | 6 s | oui, pour les 200 plus actifs qui ont un appareil, jamais de 21 h à 8 h (un défi ouvert la nuit s’annonce à 8 h) | `/espace/jeux/defi-du-jour?defi=<id>` | avis |
| Défi LinguaKlar annulé après son annonce (aux élèves prévenus) | `game_daily_cancelled` | `game` | oui | 6 s | oui, sauf de 21 h à 8 h | `/espace/jeux/defi-du-jour` | avis |
| Défi LinguaKlar fermé : sa place au classement du niveau (à chaque joueur classé) | `game_daily_results` | `game` | oui | 6 s | oui, sauf de 21 h à 8 h | `/espace/jeux/defi-du-jour?defi=<id>` | avis |
| Mot signalé « ce mot existe » accepté par l’équipe (à chaque élève qui l’avait signalé, EVO-160) : il compte dès la prochaine partie, les scores déjà enregistrés ne changent pas | `game_word_accepted` | `game` | oui | 6 s | oui | `/espace/jeux` | avis |
| Mot signalé refusé, avec le motif (à chaque élève qui l’avait signalé, EVO-160) | `game_word_refused` | `game` | oui | 6 s | oui | `/espace/jeux` | « Mot signalé non retenu », « Ouvrez LinguaKlar pour lire la réponse de l’équipe. » (ni le mot ni le motif) |
| Nouveau mot signalé à relire (administrateurs qui ont le droit « Quiz LinguaKlar », EVO-160) | `todo_word_reports` | `todo` | non | À traiter | oui | `/espace/quiz-linguaklar/lexique?onglet=signalements` | « N nouveaux mots signalés à relire » |

Jeux de classement (EVO-158 : Genre avancé, Pluriels, Prépositions et cas, Verbes) : aucun genre nouveau. Leurs défis en différé, parties rapides, défis en direct et défis LinguaKlar reprennent les genres ci-dessus, avec le nom du jeu dans le texte (« Défi LinguaKlar : Pluriels », « Niveau A2 · Verbes, 12 verbes : ouvert 24 heures. … »).

Jeux de grille (EVO-159 : Stadt, Land, Fluss, Conjugaison, Déclinaison) : aucun genre nouveau. Leurs défis en différé, parties rapides, défis en direct et défis LinguaKlar reprennent les genres ci-dessus, avec le nom du jeu dans le texte (« Défi LinguaKlar : Stadt, Land, Fluss », « Niveau B1 · Conjugaison, 4 tableaux : ouvert 24 heures. … », « Stadt, Land, Fluss, 5 colonnes »).

Jeux de lettres (EVO-160 : Moisson de mots, Mot-fleuve, Lettres mêlées) : leurs défis en différé, parties rapides, défis en direct et défis LinguaKlar reprennent les genres ci-dessus, avec le nom du jeu dans le texte (« Défi LinguaKlar : Moisson de mots », « Moisson de mots, 1 tirage de 2 minutes », « Mot-fleuve, 5 tirages », « Lettres mêlées, 8 mots »). Le signalement « ce mot existe » d’un élève (`learning.word_reported`, Stadt, Land, Fluss, jeux de lettres et, depuis EVO-147, mot mystère du jour) ne crée pas d’avis : l’équipe le voit dans l’« À traiter » `word_reports` ; la décision donne `game_word_accepted` ou `game_word_refused`, jamais à l’auteur de la décision, et ne cite jamais le sens proposé par un élève.

## Évaluations

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Copie, mission ou répétition orale à corriger | `todo_corrections` | `todo` | non | À traiter | oui | `/espace/corrections` | « N nouvelles remises à corriger » |
| Copie d’examen de passage à corriger (correcteur indépendant) | `todo_certification_grading` | `todo` | non | À traiter | oui | `/espace/corrections?onglet=certification` | « N copies d’examen de passage à corriger » |
| Bilan, examen de passage ou examen blanc corrigé | `grading_exam` | `grading` | oui | 6 s | oui | `/espace/evaluation/<inscription>/<genre>` ou `/espace/resultats` | avis |
| Examen blanc d’entraînement corrigé | `grading_mock` | `grading` | oui | 6 s | oui | `/espace/exercices` | avis |
| Mission corrigée | `grading_mission` | `grading` | oui | 6 s | oui | la mission | avis (sans le retour du correcteur) |
| Répétition orale validée ou à reprendre | `grading_speech` | `grading` | oui | 6 s | oui | `/espace/seance/<id>` ou `/espace/bibliotheque` | avis |
| Épreuve d’examen rouverte, avec du temps en plus | `grading_section_reopened` | `grading` | oui | 6 s | oui | `/espace/resultats` | avis |
| Certificat LinguaKlar délivré (au titulaire, à son professeur) | `certificate_issued` | `certificate` | oui | 6 s | oui | `/espace/profil?onglet=certificats`, fiche de l’élève | avis |
| Certificat LinguaKlar retiré | `certificate_revoked` | `certificate` | oui | 6 s | oui | `/espace/profil?onglet=certificats` | avis (sans le motif) |

## Suivi

### Messages, questions et suiveurs

Les messages n’ont pas d’avis : la cloche les compte dans l’« À traiter » `messages` ou `peers`. Dans l’appli, une vignette gardée annonce « Nouveau message de … », sans le texte, sauf si la conversation est déjà ouverte. Hors connexion, Suivi pousse le message sans son texte.

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Message d’un professeur, d’un correcteur, de l’équipe, d’un proche ou d’un élève (déclencheur de `tracking.messages`, élément sans genre) | — | message | non | gardée | oui | la conversation (`/espace/messages?fil=…`) | « Nouveau message de … » et « Ouvrez la conversation pour le lire et répondre. » |
| Message dans un groupe | `group_message` | `group` | non | gardée | oui | `/espace/messages?groupe=<id>` | « Nouveau message dans « groupe » », « X a écrit : ouvrez le groupe pour lire et répondre. » |
| Message d’un camarade de l’école | `peer_message` | `peer` | non | gardée | oui | `/espace/messages?onglet=personnes&eleve=<id>` | « Nouveau message de … », « Ouvrez la conversation pour le lire et répondre. » |
| Message de l’équipe LinguaKlar à un compte qui n’est pas élève : professeur, principal, suiveur, personnel (EVO-144, déclencheur de `tracking.messages`, élément sans genre) ; sa réponse, aux administrateurs qui ont le droit « Écrire aux utilisateurs » | — | message | non | gardée | oui | `/espace/messages?fil=<compte>/team` | « Nouveau message de l’équipe LinguaKlar » (au compte), « Nouveau message de <nom> » (à l’administration) ; jamais le texte |
| Ajout à un groupe de discussion par un autre membre, à sa création ou ensuite (EVO-145 ; jamais pour un groupe tenu par une classe ou une école) | `group_added` | `group` | oui | 6 s | oui | `/espace/messages?onglet=groupes&groupe=<id>` | avis : « Ajout au groupe « groupe » », « X a ajouté votre compte au groupe : ouvrez-le pour lire et écrire. » |
| Retrait d’un groupe de discussion par son propriétaire ou un administrateur du groupe (EVO-145 ; jamais quand on part de soi-même) | `group_removed` | `group` | oui | 6 s | oui | `/espace/messages?onglet=groupes` | avis : « Retrait du groupe « groupe » », « X a retiré votre compte du groupe : ses messages ne vous sont plus visibles. » |
| Message masqué par la modération après un signalement (à son auteur, si un autre l’a masqué) : message d’un fil, d’un groupe, d’un camarade, réponse à une question (EVO-145) | `account_message_hidden` | `account` | oui | 6 s | oui | la conversation (`/espace/messages?fil=…`, `?onglet=groupes&groupe=<id>`, `?onglet=personnes&eleve=<id>`), `/espace/questions` | avis : « Votre message a été masqué », sans le texte du message |
| Publication du fil de l’école masquée depuis un signalement (à son auteur, EVO-145 ; même source que la modération de l’école : un seul avis) | `school_post_hidden` | `school` | oui | 6 s | oui | `/espace/messages?onglet=ecole` | avis |
| Question sur un cours (à l’équipe), réponse (à l’élève) | `question` | `question` | non | À traiter | oui | `/espace/questions` | « Nouvelle question de … », « Réponse à votre question » |
| Invitation à suivre un élève, suiveur proposé ou désigné | `follow_invited` | `follow` | oui | 6 s | oui | `/espace/suivi`, `/espace/profil?onglet=suiveurs` | avis |
| Suivi commencé ou terminé | `follow_linked`, `follow_unlinked` | `follow` | oui | 6 s | oui | idem | avis |
| Objectif atteint, examen blanc passé (au suiveur) | `follow_milestone` | `follow` | oui | 6 s | oui | `/espace/suivi` | avis |
| Synthèse de la semaine (au suiveur, le lundi) | `follow_digest` | `follow` | oui | 6 s | oui | `/espace/suivi` | avis |

### Signalements, avis et tests

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Nouveau signalement à traiter | `todo_reports` | `todo` | non | À traiter | oui | `/espace/signalements` | « N nouveaux signalements à traiter » |
| Réponse de l’équipe à un signalement | `report_answered` | `report` | oui | 6 s | oui | `/espace/signalements?report=<id>` | « Ouvrez LinguaKlar pour lire la réponse de l’équipe. » |
| Signalement clos (corrigé, doublon, sans suite, à retester) | `report_resolved` | `report` | oui | 6 s | oui | `/espace/signalements?report=<id>` | « Ouvrez LinguaKlar pour lire le message de l’équipe. » |
| Nouvel avis à traiter (boîte de réception de l’administration) | `todo_feedback` | `todo` | non | À traiter | oui | `/espace/avis?onglet=boite` | « N nouveaux avis à traiter » |
| Réponse de l’équipe à un avis | `feedback_answered` | `feedback` | oui | 6 s | oui | `/espace/mes-retours?retour=<id>` | « Ouvrez LinguaKlar pour lire la réponse de l’équipe. » |
| Avis traité par l’équipe | `feedback_handled` | `feedback` | oui | 6 s | oui | `/espace/mes-retours?retour=<id>` | « Ouvrez LinguaKlar pour lire ce que l’équipe a fait. » |
| Retour de testeur ou avis sur un module à lire | `todo_tests` | `todo` | non | À traiter | oui | `/espace/tests?onglet=retours` | « N nouveaux retours de test à lire » |

## Médias et catalogue

Les productions orales et les séquences du Ciné-club n’ont pas d’avis propre. Une répétition à corriger entre dans `todo_corrections`, sa correction donne `grading_speech`, et une séquence proposée donne `path_film_proposed`. Le catalogue prévient de ses contenus mal notés :

| Événement | Genre | Catégorie | Avis | Vignette | Appareil | Lien | Texte poussé |
|---|---|---|---|---|---|---|---|
| Contenu dont la note moyenne passe sous le seuil d’alerte | `todo_feedback_low` | `todo` | non | À traiter | oui | `/espace/avis?onglet=contenus` | « N contenus mal notés à revoir » |

## « À traiter » de la cloche

Ces comptes sont calculés en direct par `NotificationResource`, pas stockés. Quand un compte augmente, la vignette « À traiter » s’affiche, gardée jusqu’à sa fermeture, avec « N en attente ». Elle s’efface quand le compte revient à zéro. Hors connexion, la notification `todo_…` correspondante part sur l’appareil, sauf pour les messages et les questions, qui ont leur propre notification.

| À traiter | Genre | Pour qui | Lien |
|---|---|---|---|
| Contrat | `contracts` | élève, professeur, administration | `/espace/contrat`, `/espace/contrats` |
| Corrections | `corrections` | professeur, correcteur | `/espace/corrections` |
| Réponses à lire | `answers` | élève | `/espace/questions` |
| Questions des élèves | `questions` | professeur, correcteur, administration | `/espace/questions` |
| Messages | `messages` | tous | `/espace/messages` |
| Messages entre élèves | `peers` | élève d’une école | messages de l’école |
| Demandes d’adhésion | `school_requests` | principal | `/espace/ecole?onglet=demandes` |
| Signalements | `reports` | qui traite la file | `/espace/signalements` |
| Retours de tests | `tests` | administration | `/espace/tests?onglet=retours` |
| Avis | `feedback` | administration | `/espace/avis?onglet=boite` |
| Demandes de suivi | `teacher_requests` | professeur | `/espace/demandes` |
| Invitations d’école | `school_invitations` | professeur sans école | `/espace/ecole` |
| Inscriptions | `signups` | administration | `/espace/utilisateurs?onglet=demandes` |
| Suppressions | `deletions` | administration | `/espace/utilisateurs?onglet=suppressions` |
| Moins de 15 ans sans suiveur | `minors` | administration | `/espace/utilisateurs?onglet=mineurs` |
| Pièces d’identité | `identity_checks` | administration | `/espace/utilisateurs?onglet=identites` |
| Certificats de langue | `language_certificates` | administration | `/espace/utilisateurs?onglet=certificats` |
| Demandes pour devenir professeur | `teacher_applications` | administration | `/espace/utilisateurs?onglet=demandes` |
| Copies d’examen de passage | `certification_grading` | correcteur indépendant | `/espace/corrections?onglet=certification` |
| Mots signalés « ce mot existe » (comptés par mot, EVO-160) | `word_reports` | administration avec le droit « Quiz LinguaKlar » | `/espace/quiz-linguaklar/lexique?onglet=signalements` |

## Vignettes dans l’appli

Les vignettes sont gérées par `linguacap-react/src/features/exchanges/NotificationToasts.tsx`, monté une fois par session dans `AccessPages.tsx`, hors du contenu de l’espace.

**Placement.** En bas à droite sur ordinateur. En haut de l’écran sur téléphone, sous la zone sûre (`env(safe-area-inset-top)`), avec des cibles de 44 px. Les confirmations d’action (`kit-toasts`) leur cèdent le coin.

**Contenu.** Chaque vignette montre :
- l’icône de la catégorie ;
- la catégorie en surtitre ;
- le titre ;
- une ligne de texte ;
- « Voir », qui ouvre le lien et marque l’avis lu ;
- « Fermer ».

Un clic sur la vignette fait comme « Voir ».

**Durée.** 6 secondes, en pause au survol ou au clavier. Les « À traiter » et les messages restent jusqu’à leur fermeture.

**Nombre.** Au plus 3 à l’écran. Au-delà, une vignette « N nouvelles notifications » ouvre la cloche.

**Cloche.** Elle s’anime une fois à l’arrivée d’une vignette, jamais avec le mouvement réduit (`prefers-reduced-motion`).

**Écran concentré.** Aucune vignette ni animation pendant :
- une séance ;
- un exercice ;
- un examen ou un test de positionnement ;
- un exercice au micro ;
- une partie ;
- un quiz en direct ;
- une séquence du Ciné-club.

Ce qui arrive pendant ce temps s’annonce à la sortie en une seule vignette : « Pendant votre séance : 3 notifications ». La cloche, elle, reste à jour.

**Jamais de vignette** pour :
- un message dont la conversation est ouverte ;
- une catégorie masquée ;
- une invitation qui a son bandeau (`game_match_invite`, `game_duel_invite`, `game_linguaklar`) ;
- un avis ou un « À traiter » qui arrive pendant que la page Notifications est ouverte, puisqu’elle l’affiche déjà ;
- ce qui arrive pendant les textes juridiques à accepter, le verrou de l’appareil ou l’accueil plein écran.

**Un seul onglet.** Seul l’onglet visible montre la vignette : le premier qui la réclame dans `localStorage` l’emporte. Un onglet masqué ne montre rien.

**Accessibilité.** La vignette ne prend jamais le focus. Elle s’annonce dans une région `role="log"` en `aria-live="polite"`. Elle suit le thème sombre. Elle ne contient jamais de publicité.

### Déclarer un écran concentré

```tsx
import { useFocusMode } from '../exchanges/focus';

// Actif tant que l'écran est monté et que la condition est vraie (une partie en cours, pas sa salle d'attente).
useFocusMode('partie', phase === 'playing');
```

Les genres possibles sont `seance`, `exercice`, `examen`, `test`, `micro`, `partie`, `quiz` et `cine`. Chacun a son libellé dans `focusLabels` (« Pendant votre partie »). Plusieurs écrans peuvent être concentrés à la fois : la sortie est annoncée quand le dernier se retire. Hors React, `enterFocus(genre)` renvoie la fonction qui le retire.

## Ce qui ne prévient personne, exprès

| Événement | Raison |
|---|---|
| Ses propres actions : profil, langue, export de ses données, suppression de son compte, création de son école | L’auteur voit le résultat à l’écran. |
| Compte désactivé | La personne ne peut plus se connecter : un avis resterait illisible. |
| Contrat retiré au profit d’une nouvelle proposition | La nouvelle proposition a son propre « À traiter ». |
| Parcours créé, retiré, étape activée, objectif changé par l’élève | L’élève en est l’auteur. Le professeur le voit dans la fiche, et les changements de planning ont leur avis `planning_…`. |
| Questions « à revoir » d’une remise, quiz LinguaKlar programmé, défi LinguaKlar programmé | Les questions à revoir s’affichent dans les résultats de l’élève et sa fiche. Le quiz s’annonce à son ouverture par `game_linguaklar`, le défi par `game_daily`. |
| Signalement pris en charge ou rouvert | Seule sa clôture ou une réponse concerne son auteur (`report_answered`, `report_resolved`). |
| Membres d’un groupe tenu par une classe ou une école ajoutés ou retirés ; départ de soi-même d’un groupe | La classe et l’école ont leurs propres avis ; qui part en est l’auteur. Le fil du groupe affiche l’événement aux autres membres. |
| E-mails d’inscription, d’invitation et de récupération de compte | Ils sont envoyés par Supabase Auth, hors de LinguaKlar. |

## Pour une nouvelle fonctionnalité

1. Lister ses événements et, pour chacun, les personnes concernées autres que l’auteur.
2. Écrire l’avis en Java dans Suivi (`NotificationFeed.avis` ou une classe voisine), avec un genre `catégorie_précision` écrit en entier, un titre, une ligne de texte et un lien précis. Ajouter la traduction anglaise dans `en.json`.
3. S’il cite un texte privé, ajouter sa phrase générale à `PushRules.PRIVATE_BODIES`.
4. Pour une action à faire plutôt qu’une nouvelle, préférer un « À traiter » (`NotificationResource`) et son annonce `todo_…` (`PushRules.attention`).
5. Si l’écran demande de la concentration, l’envelopper de `useFocusMode`.
6. Ajouter une ligne aux tableaux ci-dessus. `node infra/ci/check-notifications.mjs` le vérifie.
