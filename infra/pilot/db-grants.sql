BEGIN;
GRANT USAGE ON SCHEMA identity TO lingua_identity;
GRANT SELECT, INSERT, UPDATE ON identity.profiles TO lingua_identity;
GRANT SELECT, INSERT, UPDATE ON identity.invitations TO lingua_identity;
GRANT SELECT, INSERT, DELETE ON identity.permissions TO lingua_identity;
GRANT SELECT, INSERT, UPDATE ON identity.teacher_assignments TO lingua_identity;
GRANT SELECT, INSERT, UPDATE ON identity.reviewer_assignments TO lingua_identity;
GRANT SELECT, INSERT, UPDATE ON identity.outbox_events TO lingua_identity;
GRANT SELECT, INSERT, UPDATE ON identity.teacher_profiles TO lingua_identity;
-- Vague 3 (20261210000100, 20261210000200) : inscription publique, suppression d'un compte, journal des courriels ;
-- effacement des invitations de la personne (EVO-049).
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.signup_requests, identity.terms_acceptances TO lingua_identity;
GRANT SELECT, INSERT, UPDATE ON identity.account_deletions TO lingua_identity;
GRANT SELECT, INSERT, DELETE ON identity.mail_log TO lingua_identity;
GRANT DELETE ON identity.invitations TO lingua_identity;
-- Vague 4 (20261211000100, 20261211000200) : liens de suivi élève–suiveur (EVO-022) et demandes de suivi de l'annuaire
-- (EVO-023), effacés avec l'élève, le suiveur ou le professeur (sort E). Masquage dans l'annuaire et moins de 15 ans :
-- colonnes de identity.teacher_profiles et identity.profiles, déjà modifiables.
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.follower_links, identity.teacher_requests TO lingua_identity;
-- EVO-069 (20261217000100) : droits par compte (écarts aux droits par défaut), effacés avec le compte. Rang d'un
-- administrateur : colonne de identity.profiles, déjà modifiable.
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.account_rights TO lingua_identity;
-- EVO-085 (20261219000100) : réglage des publicités d'un compte : colonne de identity.profiles, déjà modifiable.
-- EVO-085 (20261219000200) : réglage général des publicités (une ligne, jamais créée ni supprimée par le service).
GRANT SELECT, UPDATE ON identity.ad_settings TO lingua_identity;
-- EVO-092 (20261221000200) : ouverture des inscriptions des élèves et des professeurs (une ligne, jamais créée ni
-- supprimée par le service). Droit « signups.open » : valeur de identity.account_rights, déjà modifiable.
GRANT SELECT, UPDATE ON identity.signup_settings TO lingua_identity;
-- EVO-073 et EVO-074 (20261217000300) : avis des élèves sur leur professeur et demandes d'avis, effacés avec le compte
-- de l'élève ou du professeur.
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.teacher_reviews TO lingua_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.review_requests TO lingua_identity;
-- EVO-096 (20261222000100) : journal des envois et des essais de code SMS (débits et audit), jamais modifié, purgé à
-- 30 jours, effacé avec le compte. Numéro de téléphone : colonnes de identity.profiles, déjà modifiables.
GRANT SELECT, INSERT, DELETE ON identity.phone_checks TO lingua_identity;
-- EVO-098 (20261223000200) : écoles (gardées, jamais supprimées par le service : une école supprimée garde sa ligne) et
-- adhésions (effacées à leur fin et avec le compte, sort E). Intention d'école de l'inscription et école d'une
-- invitation : colonnes de identity.signup_requests et identity.invitations, déjà modifiables ; droit
-- « schools.manage » : valeur de identity.account_rights, déjà modifiable.
GRANT SELECT, INSERT, UPDATE ON identity.schools TO lingua_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.school_members TO lingua_identity;
-- EVO-102 (20261224000100) : rappels du compte à rebours d'un élève de moins de 15 ans (jamais modifiés, effacés avec
-- l'élève ou l'invitation relancée, sort E) et vérifications des pièces d'identité des suiveurs (effacées avec le
-- suiveur, sort E ; auteur de la décision vidé à l'effacement de l'administrateur, sort A). Échéance : colonne de
-- identity.profiles, déjà modifiable ; droit « identities.verify » : valeur de identity.account_rights.
GRANT SELECT, INSERT, DELETE ON identity.minor_reminders TO lingua_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.identity_checks TO lingua_identity;
-- EVO-103 à EVO-106 (20261225000100) : invitations de professeurs par le principal (effacées avec le professeur
-- invité, sort E ; auteur et décideur vidés à leur effacement, sort A ; invitations closes purgées à 90 jours).
-- Présence dans l'annuaire et rappel des demandes au principal : colonnes de identity.teacher_profiles et
-- identity.schools, déjà modifiables.
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.school_teacher_invitations TO lingua_identity;
-- EVO-108 à EVO-111 (20261226000100) : certificats de langue (LinguaKlar et externes) et demandes « Devenir professeur »
-- (effacés avec leur titulaire, sort E ; décideur, auteur du retrait et certificat d'une demande vidés à leur
-- effacement, sort A) ; rappels du délai de 30 jours des professeurs (jamais modifiés, effacés avec le professeur,
-- sort E). Échéance du professeur : colonne de identity.profiles, déjà modifiable ; droits « certificates.verify » et
-- « certificates.grade » : valeurs de identity.account_rights.
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.language_certificates, identity.teacher_applications TO lingua_identity;
GRANT SELECT, INSERT, DELETE ON identity.certificate_reminders TO lingua_identity;
-- EVO-142 (20270107000100) : exemptions du certificat des professeurs (effacées avec le professeur, sort E ; auteur de
-- l'exemption et du retrait vidés à leur effacement, sort A) et avis « professeur en attente de certificat » déjà envoyés
-- aux élèves (jamais modifiés, effacés avec l'élève ou le professeur, sort E). Droit « certificates.exempt » : valeur de
-- identity.account_rights.
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.certificate_exemptions TO lingua_identity;
GRANT SELECT, INSERT, DELETE ON identity.teacher_title_notices TO lingua_identity;
-- EVO-134 (20261228000100) : comptes invités validés par l'administration (effacés avec le compte invité, sort E ;
-- invitant et décideur vidés à leur effacement, sort A ; demandes closes purgées à 30 jours).
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.invitation_reviews TO lingua_identity;

GRANT USAGE ON SCHEMA catalogue TO lingua_catalogue;
GRANT SELECT, INSERT, UPDATE ON catalogue.levels TO lingua_catalogue;
GRANT SELECT ON catalogue.languages, catalogue.competences TO lingua_catalogue;
GRANT SELECT, INSERT, UPDATE ON catalogue.track_versions TO lingua_catalogue;
GRANT SELECT, INSERT, UPDATE, DELETE ON catalogue.modules, catalogue.activities, catalogue.media_placements,
    catalogue.lessons, catalogue.questions, catalogue.options, catalogue.version_assessments TO lingua_catalogue;
GRANT SELECT, INSERT, UPDATE ON catalogue.placement_tests TO lingua_catalogue;
GRANT SELECT, INSERT, UPDATE ON catalogue.films TO lingua_catalogue;
GRANT SELECT, INSERT, UPDATE, DELETE ON catalogue.film_sequences TO lingua_catalogue;
-- Vague 3 (20261210000600) : variantes des examens de passage (comme version_assessments). Les équivalences
-- (20261210000800) sont une colonne de catalogue.levels, déjà modifiable.
GRANT SELECT, INSERT, UPDATE, DELETE ON catalogue.exam_variants TO lingua_catalogue;
-- Vague 4 (20261211000300, 20261211000400) : genre mock et format des sujets (colonne de catalogue.exam_variants),
-- famille des équivalences (données de catalogue.levels) : aucun droit nouveau.

GRANT USAGE ON SCHEMA media TO lingua_media;
GRANT SELECT, INSERT, UPDATE ON media.assets, media.asset_versions, media.uploads TO lingua_media;
GRANT SELECT, INSERT, UPDATE, DELETE ON media.storage_read_grants TO lingua_media;
GRANT SELECT, INSERT, UPDATE ON media.productions TO lingua_media;
GRANT SELECT, INSERT, UPDATE, DELETE ON media.production_read_grants TO lingua_media;
GRANT SELECT, INSERT, UPDATE ON media.profile_photos TO lingua_media;
-- Vague 3 (20261210000400) : fichiers des ressources du professeur et autorisations de lecture ; effacement des
-- enregistrements et des photos d'un compte supprimé (EVO-049).
GRANT SELECT, INSERT, UPDATE, DELETE ON media.teacher_files, media.teacher_file_grants TO lingua_media;
GRANT DELETE ON media.productions, media.profile_photos TO lingua_media;
-- EVO-102 (20261224000200) : pièces d'identité des suiveurs (espace privé) et autorisations de lecture de 60 secondes
-- de l'administration, effacées avec le suiveur (sort E).
GRANT SELECT, INSERT, UPDATE, DELETE ON media.identity_documents, media.identity_document_grants TO lingua_media;
-- EVO-129 (20261231000600) : pièces jointes de la messagerie et leurs autorisations de lecture (effacement : sort E).
GRANT SELECT, INSERT, UPDATE, DELETE ON media.message_files, media.message_file_grants TO lingua_media;
-- EVO-108 (20261226000200) : usage d'une pièce privée (« identity » ou « certificate ») : colonne de
-- media.identity_documents, déjà modifiable.

GRANT USAGE ON SCHEMA learning TO lingua_learning;
GRANT SELECT, INSERT, UPDATE ON learning.goal_plans TO lingua_learning;
GRANT SELECT, INSERT, UPDATE ON learning.enrollments, learning.sessions, learning.session_activities,
    learning.activity_progress TO lingua_learning;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.availabilities TO lingua_learning;
GRANT SELECT, INSERT, UPDATE ON learning.plan_revisions, learning.session_due_history TO lingua_learning;
GRANT SELECT, INSERT ON learning.outbox_events TO lingua_learning;
GRANT SELECT, INSERT, UPDATE ON learning.paths, learning.path_steps, learning.path_revisions,
    learning.contracts, learning.path_additions TO lingua_learning;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.path_availabilities TO lingua_learning;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.learner_words TO lingua_learning;
GRANT SELECT, INSERT, UPDATE ON learning.film_recommendations TO lingua_learning;
GRANT SELECT, INSERT, UPDATE ON learning.practice_recommendations TO lingua_learning;
GRANT SELECT, INSERT, UPDATE ON learning.review_cards, learning.card_settings TO lingua_learning;
GRANT SELECT, INSERT, DELETE ON learning.review_logs TO lingua_learning;
-- Vague 3 (20261210000300) : modifications de séance, ressources du professeur, cours proposés ; effacement des données
-- propres d'un élève supprimé (EVO-049).
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.path_adjustments, learning.teacher_resources,
    learning.course_recommendations TO lingua_learning;
GRANT DELETE ON learning.goal_plans, learning.review_cards, learning.card_settings, learning.film_recommendations,
    learning.practice_recommendations TO lingua_learning;

GRANT USAGE ON SCHEMA assessment TO lingua_assessment;
GRANT SELECT, INSERT, UPDATE ON assessment.quiz_attempts TO lingua_assessment;
GRANT SELECT, INSERT, UPDATE ON assessment.exam_attempts TO lingua_assessment;
GRANT SELECT, INSERT, UPDATE ON assessment.placement_attempts, assessment.practice_attempts TO lingua_assessment;
GRANT SELECT, INSERT, UPDATE ON assessment.speech_attempts, assessment.mission_submissions TO lingua_assessment;
GRANT SELECT, INSERT ON assessment.outbox_events TO lingua_assessment;
-- Vague 3 (20261210000700) : colonnes nouvelles de assessment.exam_attempts, aucun droit nouveau (effacement : sort A).
-- Vague 4 (20261211000500) : tentatives d'examens blancs (EVO-018, effacement : sort A, aucune suppression) et réglage
-- d'auto-évaluation par élève (décision Q8, effacement : sort E).
GRANT SELECT, INSERT, UPDATE ON assessment.mock_attempts TO lingua_assessment;
GRANT SELECT, INSERT, UPDATE, DELETE ON assessment.practice_grading_settings TO lingua_assessment;
-- EVO-108 (20261226000300) : codes des certificats LinguaKlar délivrés à la réussite d'un examen de passage (effacés
-- avec l'élève, sort E ; jamais modifiés).
GRANT SELECT, INSERT, DELETE ON assessment.exam_certificates TO lingua_assessment;

GRANT USAGE ON SCHEMA tracking TO lingua_tracking;
GRANT SELECT, INSERT, UPDATE ON tracking.encouragements TO lingua_tracking;
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.event_log, tracking.checkpoints, tracking.goals, tracking.sessions,
    tracking.activity, tracking.alerts, tracking.job_runs TO lingua_tracking;
GRANT SELECT, INSERT, UPDATE ON tracking.message_reads, tracking.course_questions, tracking.course_question_messages,
    tracking.notification_cursors, tracking.notification_settings, tracking.people, tracking.learner_contacts TO lingua_tracking;
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.notifications TO lingua_tracking;
-- Vague 3 (20261210000500) : signalements et leur historique ; effacement des échanges d'un compte supprimé (EVO-049).
GRANT SELECT, INSERT, UPDATE ON tracking.reports, tracking.report_events TO lingua_tracking;
GRANT DELETE ON tracking.encouragements, tracking.message_reads, tracking.course_questions,
    tracking.course_question_messages, tracking.notification_settings, tracking.people, tracking.learner_contacts TO lingua_tracking;
-- Vague 4 (20261211000700) : accusés de lecture du canal follower et synthèses hebdomadaires des suiveurs (EVO-022,
-- effacement : sort E) ; canal follower de tracking.encouragements et suiveurs de tracking.learner_contacts : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.follower_message_reads, tracking.follower_digests TO lingua_tracking;
-- EVO-058 (20261212000200) : verdicts des testeurs et avis sur les modules (effacement : sort E) ; retours « feature »
-- dans tracking.reports et colonnes testeur d'identity.profiles et identity.invitations : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.test_results, tracking.module_reviews TO lingua_tracking;
-- EVO-133 (20261227000100) : historique des verdicts des testeurs, qui a marqué quoi (effacement : sort E, auteur A).
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.test_result_events TO lingua_tracking;
-- EVO-062 (20261214000100) : vérifications du jour des rappels automatiques (effacement : sort E) ; avis « reminder_* »
-- dans tracking.notifications : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.reminder_checks TO lingua_tracking;
-- EVO-063 (20261215000100) : abonnements push des appareils (effacement : sort E) et curseur unique des envois.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.push_subscriptions, tracking.push_cursor TO lingua_tracking;
-- EVO-066 (20261216000100) : félicitations de série déjà montrées (effacement avec les séances de l'élève).
GRANT SELECT, INSERT, DELETE ON learning.streak_celebrations TO lingua_learning;
-- EVO-065 (20261216000200) : temps réel. Suivi pose la politique du canal privé et sait qu'un événement attend son import,
-- par deux fonctions du schéma lingua_realtime (aucun droit sur les tables des autres services).
GRANT USAGE ON SCHEMA lingua_realtime TO lingua_tracking;
GRANT EXECUTE ON FUNCTION lingua_realtime.ensure(), lingua_realtime.outbox_pending() TO lingua_tracking;
-- EVO-078 (20261218000100) : file des notifications push immédiates (effacement : lignes du compte supprimées), remplie
-- par les déclencheurs des avis et des messages.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.push_queue TO lingua_tracking;
-- EVO-081 (20261218000200) : présence « En ligne » (effacement : ligne du compte supprimée), battements de l'interface.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.presence TO lingua_tracking;
-- EVO-135 (20261228000200) : rafales des notifications push (effacement : ligne du compte supprimée) ; activité
-- (presence.active_at) et contenu des éléments sans avis (push_queue) : colonnes de tables déjà modifiables.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.push_bursts TO lingua_tracking;
-- EVO-091 (20261221000100) : avis et notes (effacement : avis, réponses, invitations et état supprimés, notes et
-- recommandations anonymisées).
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.feedback, tracking.feedback_replies, tracking.ratings,
    tracking.nps_responses, tracking.feedback_prompts, tracking.feedback_states TO lingua_tracking;
-- EVO-099 à EVO-101 (20261223000500) : écoles projetées, état des comptes (moins de 15 ans, supra administrateur),
-- journal « qui a fait quoi » (effacement : noms « Compte supprimé », sort A), réglage du classement, fil de l'école,
-- messages entre élèves et leurs accusés (effacement : sort E) ; event_log.actor_id, encouragements.author_school_name
-- et cibles peer_message, wall_post de tracking.reports : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.schools, tracking.school_members, tracking.account_flags,
    tracking.activity_log, tracking.ranking_settings, tracking.wall_posts, tracking.peer_messages, tracking.peer_reads
    TO lingua_tracking;
-- EVO-119 (20261230000100) : aide contextuelle, réglage et choix de chaque compte (effacement : lignes supprimées).
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.help_settings, tracking.help_choices TO lingua_tracking;
-- EVO-128 (20261231000200) : langue des consignes (réglage général et choix par cours ; effacement : sort E).
-- Les colonnes allemandes du catalogue (20261231000100) gardent les droits de leurs tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.instruction_languages TO lingua_learning;
-- EVO-129 (20261231000300, 20261231000400) : « en train d'écrire » (signal éphémère, aucune table), réactions par émoji
-- (effacement : sort E) ; encouragements.reply_to_id et deleted_at : droits existants.
GRANT EXECUTE ON FUNCTION lingua_realtime.typing(uuid[], boolean, text, uuid) TO lingua_tracking;
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.message_reactions TO lingua_tracking;
-- EVO-129 (20261231000500) : groupes de discussion, membres et messages (effacement : messages et adhésions E,
-- événements A) ; cible group_message de tracking.reports : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.chat_groups, tracking.chat_group_members, tracking.chat_group_messages
    TO lingua_tracking;
-- EVO-129 (20261231000700) : pièces jointes des messages (effacement : sort E) ; encouragements.attachment_count :
-- droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.message_attachments TO lingua_tracking;
-- Lot A, EVO-120 et EVO-126 (20270101000100 à 20270101000400) : classes d'Identités (gardées à l'effacement, sort G)
-- et leurs membres (sort E) ; classes projetées dans Suivi (sort G) et leurs membres (sort E).
GRANT SELECT, INSERT, UPDATE ON identity.classes TO lingua_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON identity.class_members TO lingua_identity;
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.classes, tracking.class_members TO lingua_tracking;
-- EVO-126 : historique des ressources (ressource personnelle effacée avec elle, sort E ; ressource d'école gardée, sort G,
-- noms figés anonymisés) ; colonnes nouvelles de learning.teacher_resources et media.teacher_files : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.teacher_resource_revisions TO lingua_learning;
-- Lot C · EVO-122 et EVO-126 (20270103000700) : quiz en direct, quiz partagés de l'école, parties, joueurs et réponses
-- (effacement : quiz personnels, joueurs et réponses supprimés ; quiz d'école et parties animées gardés, sort G).
-- 20270103000800 : canaux « live: » et « live-host: » (déclencheurs et politique, aucun droit de table nouveau).
GRANT SELECT, INSERT, UPDATE, DELETE ON assessment.live_quizzes, assessment.live_quiz_questions,
    assessment.live_quiz_revisions, assessment.live_games, assessment.live_players, assessment.live_answers
    TO lingua_assessment;
-- Lot B, EVO-121 et EVO-123 (20270102000500) : manches de jeu, meilleurs scores, défis et leurs participations, mot
-- mystère du jour (effacement : sort E, mot d'une école G) ; outbox_events.learner_id facultatif et sujet challenge :
-- droits existants. EVO-124 (20270102000600) : colonnes de mémorisation et réglages des cartes, droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.game_rounds, learning.game_bests, learning.challenges,
    learning.challenge_entries, learning.daily_words TO lingua_learning;
-- EVO-137 (20270104000100) : rencontres en ligne prof-élève, séries et rencontres (effacement : élève E ; professeur A,
-- rencontres à venir E) ; sujet meeting de learning.outbox_events : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.meeting_series, learning.meetings TO lingua_learning;
-- EVO-138 (20270105000100) : « À traiter » déjà vus par chaque compte, pour annoncer chaque nouvel élément sur ses
-- appareils (effacement : ligne du compte supprimée) ; push_queue.ref_id : droits existants ; déclencheur des parties
-- de quiz en direct (fonction SECURITY DEFINER) : aucun droit de plus pour lingua_assessment.
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.push_attention TO lingua_tracking;
-- EVO-140 et EVO-141 (20270109000100) : salles d'attente des parties rapides et leurs joueurs (effacement : salle lancée
-- et joueur E) ; colonnes nouvelles de assessment.live_games et live_players, sujet live des événements : droits
-- existants. 20270109000200 : invitations aux parties rapides (effacement : E), déclencheur des parties de quiz en
-- direct réservé aux classes et aux écoles (fonction SECURITY DEFINER, aucun droit de plus). 20270109000300 : droit
-- « quizzes.linguaklar » : valeur de identity.account_rights.
GRANT SELECT, INSERT, UPDATE, DELETE ON assessment.live_matches, assessment.live_match_players TO lingua_assessment;
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.game_invitations TO lingua_tracking;
-- EVO-156 (20270117000100) : banques de quiz LinguaKlar versionnées par niveau (contenu éditorial, gardé à
-- l'effacement d'un compte comme les versions de cours ; DELETE pour abandonner un brouillon, un déclencheur garde les
-- versions publiées et retirées).
GRANT SELECT, INSERT, UPDATE, DELETE ON catalogue.quiz_banks TO lingua_catalogue;
-- EVO-144 et EVO-145 (20270110000100, 20270110000200) : droit « messages.team » (valeur de identity.account_rights),
-- fil de l'équipe de tout compte (rôle d'auteur « account ») et droit projeté (account_flags.team_writer) : droits
-- existants ; lecture du fil de l'école par chaque membre (effacement : sort E).
GRANT SELECT, INSERT, UPDATE, DELETE ON tracking.school_wall_reads TO lingua_tracking;
-- EVO-154 (20270112000100) : défis en direct et quiz en solo, colonnes nouvelles de assessment.live_matches : droits
-- existants. 20270112000200 : parties en direct des autres jeux (Apprentissage), salles et places (effacement : salle
-- lancée, défi reçu et place du compte E ; parcours rejoué d'une manche effacée A) ; colonnes match_id et level_code de
-- learning.game_rounds, sujet live des événements : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.live_matches, learning.live_match_players TO lingua_learning;
-- EVO-157 (20270118000100) : réservoir des jeux de chaque cours publié (contenu éditorial, supprimé avec sa version ;
-- DELETE pour une reconstruction complète).
GRANT SELECT, INSERT, UPDATE, DELETE ON catalogue.game_pools TO lingua_catalogue;
-- EVO-161 (20270118000200) : défi LinguaKlar du jour et défis de l'équipe (brouillons d'aperçu et vieux défis purgés :
-- DELETE), participations des élèves (effacement E ; auteur d'un défi mis à vide A) ; jeu quiz de learning.game_rounds,
-- sujet daily des événements : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.daily_challenges, learning.daily_challenge_plays TO lingua_learning;
-- EVO-158 (20270119000100) : jeux de classement (genders, plurals, cases, verbs) dans les contraintes du jeu de
-- learning.game_rounds, game_bests, challenges, live_matches et daily_challenges : aucune table nouvelle, droits existants.
-- EVO-159 (20270120000100) : jeux de grille (categories, conjugation, declension) dans les mêmes contraintes du jeu :
-- aucune table nouvelle, droits existants.
-- EVO-160 (20270121000100) : lexique LinguaKlar (mots de l'équipe et des signalements acceptés, mots des cours masqués
-- ou complétés de thèmes) et signalements « ce mot existe » (anonymes à la décision, effacés après 90 jours ; en attente :
-- effacement E) ; limite quotidienne des signalements (effacée après deux jours et avec le compte, E) ; jeux de lettres
-- (letters, longest, anagrams) dans les contraintes du jeu, sujet lexicon des événements : droits existants.
GRANT SELECT, INSERT, UPDATE, DELETE ON learning.lexicon_words, learning.word_reports, learning.word_report_days TO lingua_learning;
COMMIT;
