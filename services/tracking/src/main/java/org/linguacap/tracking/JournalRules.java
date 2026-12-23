package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Règles du journal « qui a fait quoi » (EVO-099, plan §4), sans accès à la base : quels événements y figurent, phrase
 * française de chaque type d'événement (jamais le texte d'un message), curseur de pagination, bornes de dates.
 *
 * <p>Y figurent les événements des trois producteurs qui portent un auteur (enveloppe {@code actor}) et les actions de
 * Suivi ; jamais un traitement planifié (sans auteur, ou acteur technique), jamais une consultation, jamais le supra
 * administrateur (exclu à l'écriture et à la lecture par {@code tracking.account_flags}). Un type inconnu reçoit une phrase
 * générique.
 */
final class JournalRules {
    /** Pages de 50, plus récents d'abord. */
    static final int PAGE = 50;
    static final String DELETED = ReportRules.DELETED_ACCOUNT;
    static final String GENERIC = "a effectué une modification";
    /** Cause des événements d'un élève devenu professeur (EVO-111). */
    static final String BECAME_TEACHER = NotificationFeed.BECAME_TEACHER;
    private static final Pattern ACTION = Pattern.compile("[a-z]+\\.[a-z0-9_]{1,70}");
    private static final Pattern CURSOR = Pattern.compile("(\\d{1,19})_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})");
    private static final Pattern TYPE_FILTER = Pattern.compile("[a-z]+(\\.[a-z0-9_]{1,70})?");

    // Actions de Suivi (écrites dans la transaction de l'action).
    static final String MESSAGE_SENT = "tracking.message_sent";
    static final String QUESTION_ASKED = "tracking.question_asked";
    static final String QUESTION_ANSWERED = "tracking.question_answered";
    static final String REPORT_ANSWERED = "tracking.report_answered";
    static final String REPORT_RESOLVED = "tracking.report_resolved";
    static final String REPORT_REJECTED = "tracking.report_rejected";
    static final String MESSAGE_HIDDEN = "tracking.message_hidden";
    static final String FEEDBACK_ANSWERED = "tracking.feedback_answered";
    static final String FEEDBACK_HANDLED = "tracking.feedback_handled";
    static final String WALL_POSTED = "tracking.wall_posted";
    static final String WALL_HIDDEN = "tracking.wall_hidden";
    static final String PEER_MESSAGE_SENT = "tracking.peer_message_sent";
    static final String RANKING_HIDDEN = "tracking.ranking_hidden";
    static final String RANKING_SHOWN = "tracking.ranking_shown";

    /**
     * Événements sans intérêt pour le journal : progression automatique, consultation, traitements techniques, étapes
     * d'une inscription anonyme, contrôles de l'élève sur sa propre activité au fil de l'eau.
     */
    static final Set<String> SKIPPED = Set.of("learning.activity_progressed", "learning.goal_status_changed",
            "assessment.exercise_flagged", "identity.data_exported", "identity.signup_requested",
            "identity.signup_verified", "identity.signup_withdrawn", "identity.teacher_request_expired",
            // Actions propres au supra administrateur : jamais au journal, même avant que son rang soit projeté.
            "identity.super_admin_claimed", "identity.super_admin_transferred",
            // EVO-102 : traitements quotidiens (rappels, expiration, suppression d'un élève sans suiveur).
            "identity.minor_follower_reminder", "identity.minor_deleted_without_follower",
            "identity.identity_check_expired",
            // EVO-103/106 : synthèse des élèves rattachés (chaque entrée a sa ligne), traitements quotidiens des écoles.
            "identity.school_learners_attached", "identity.school_teacher_invitation_expired",
            "identity.school_teacher_invitation_reminder", "identity.school_requests_reminder",
            // EVO-108 à EVO-111 : certificat délivré par la correction (déjà au journal : « a corrigé le bilan »), rappels
            // et échéance du certificat des professeurs (traitements quotidiens).
            "identity.certificate_issued", "identity.teacher_certificate_required",
            "identity.teacher_certificate_expired",
            // EVO-142 : avis du titre du professeur à ses élèves (effets du rattachement, de l'exemption ou du certificat,
            // déjà au journal, ou du traitement quotidien).
            "identity.teacher_title_pending", "identity.teacher_title_acquired",
            // EVO-140/141 : annonce d'un quiz LinguaKlar (traitement, 15 minutes avant) et attente d'une partie rapide.
            "assessment.live_level_opened", "assessment.live_match_waiting",
            // EVO-151/154 : parties en direct des autres jeux et défis en direct (invitation, refus, sans réponse) : du jeu,
            // comme l'attente d'une partie rapide.
            "learning.live_match_waiting", "assessment.live_duel_invited", "assessment.live_duel_declined",
            "assessment.live_duel_missed", "learning.live_duel_invited", "learning.live_duel_declined",
            "learning.live_duel_missed",
            // EVO-161 : ouverture et résultats du défi LinguaKlar du jour (traitement de 15 minutes).
            "learning.daily_challenge_opened", "learning.daily_challenge_closed",
            // EVO-160 : signalement « ce mot existe » d'un élève (son identité est retirée à la décision : pas au journal).
            "learning.word_reported");
    /** Motif cité dans le journal (exemption du certificat et son retrait, EVO-142), au plus. */
    static final int REASON_MAX = 110;

    /** Phrase par type, quand elle ne dépend ni de l'auteur ni des données. */
    static final Map<String, String> SUMMARIES = Map.ofEntries(
            // Écoles (plan §1).
            Map.entry("identity.school_created", "a créé l’école"),
            Map.entry("identity.school_updated", "a modifié la présentation de l’école"),
            Map.entry("identity.school_settings_changed", "a modifié les réglages de l’école"),
            Map.entry("identity.school_request_created", "a demandé à rejoindre l’école"),
            Map.entry("identity.school_request_refused", "a refusé une demande d’adhésion"),
            Map.entry("identity.school_request_cancelled", "a retiré sa demande d’adhésion"),
            Map.entry("identity.school_principal_changed", "a transmis le rôle de professeur principal"),
            Map.entry("identity.school_suspended", "a suspendu l’école"),
            Map.entry("identity.school_reactivated", "a réactivé l’école"),
            Map.entry("identity.school_deleted", "a supprimé l’école"),
            // EVO-104 : invitations de professeurs par le principal.
            Map.entry("identity.school_teacher_invitation_created", "a invité un professeur dans l’école"),
            Map.entry("identity.school_teacher_invitation_resent", "a renvoyé l’invitation d’un professeur"),
            Map.entry("identity.school_teacher_invitation_cancelled", "a annulé l’invitation d’un professeur"),
            // Comptes et équipe.
            Map.entry("identity.teacher_assigned", "a changé le professeur référent"),
            Map.entry("identity.reviewer_assigned", "a désigné le correcteur"),
            Map.entry("identity.invitation_sent", "a envoyé une invitation"),
            Map.entry("identity.invitation_cancelled", "a annulé une invitation"),
            Map.entry("identity.account_disabled", "a désactivé un compte"),
            Map.entry("identity.account_enabled", "a réactivé un compte"),
            Map.entry("identity.account_self_deactivated", "a désactivé son compte"),
            Map.entry("identity.account_reactivated", "a réactivé son compte"),
            Map.entry("identity.role_changed", "a changé le rôle d’un compte"),
            Map.entry("identity.permissions_changed", "a modifié les permissions d’un compte"),
            Map.entry("identity.rights_changed", "a modifié les droits d’un compte"),
            Map.entry("identity.admin_rank_changed", "a changé le rang d’un administrateur"),
            Map.entry("identity.signup_rejected", "a refusé une demande d’inscription"),
            // EVO-149 : inscription à accès immédiat dont l'examen est clos (compte déjà ouvert).
            Map.entry("identity.signup_approved", "a validé une inscription"),
            Map.entry("identity.deletion_requested", "a demandé la suppression d’un compte"),
            Map.entry("identity.deletion_cancelled", "a annulé la suppression d’un compte"),
            Map.entry("identity.follower_invited", "a invité un suiveur"),
            Map.entry("identity.follower_linked", "a accepté un lien de suivi"),
            Map.entry("identity.follower_unlinked", "a mis fin à un lien de suivi"),
            Map.entry("identity.learner_under_fifteen_changed", "a modifié la mention « moins de 15 ans »"),
            // EVO-102 : pièce d'identité d'un suiveur.
            Map.entry("identity.identity_document_submitted", "a envoyé une pièce d’identité"),
            Map.entry("identity.identity_check_withdrawn", "a retiré sa pièce d’identité"),
            Map.entry("identity.identity_check_verified", "a vérifié une pièce d’identité"),
            Map.entry("identity.identity_check_refused", "a refusé une pièce d’identité"),
            // EVO-108 à EVO-111 : certificats de langue et « Devenir professeur ».
            Map.entry("identity.certificate_revoked", "a retiré un certificat LinguaKlar"),
            Map.entry("identity.language_certificate_submitted", "a envoyé un certificat de langue"),
            Map.entry("identity.language_certificate_withdrawn", "a retiré son certificat de langue"),
            Map.entry("identity.language_certificate_verified", "a vérifié un certificat de langue"),
            Map.entry("identity.language_certificate_refused", "a refusé un certificat de langue"),
            Map.entry("identity.teacher_application_submitted", "a demandé à devenir professeur"),
            Map.entry("identity.teacher_application_approved", "a accepté une demande pour devenir professeur"),
            Map.entry("identity.teacher_application_refused", "a refusé une demande pour devenir professeur"),
            Map.entry("identity.teacher_request_created", "a demandé un suivi à un professeur"),
            Map.entry("identity.teacher_request_accepted", "a accepté une demande de suivi"),
            Map.entry("identity.teacher_request_declined", "a refusé une demande de suivi"),
            Map.entry("identity.teacher_request_withdrawn", "a retiré une demande de suivi"),
            Map.entry("identity.teacher_reviewed", "a donné un avis sur un professeur"),
            Map.entry("identity.teacher_review_hidden", "a masqué un avis sur un professeur"),
            Map.entry("identity.teacher_review_shown", "a rétabli un avis sur un professeur"),
            Map.entry("identity.review_requested", "a demandé un avis à un élève"),
            Map.entry("identity.directory_visibility_changed", "a modifié sa présence dans l’annuaire"),
            Map.entry("identity.teacher_profile_updated", "a modifié son profil de professeur"),
            Map.entry("identity.language_chosen", "a choisi la langue apprise"),
            Map.entry("identity.tester_granted", "a ouvert l’espace des testeurs à un compte"),
            Map.entry("identity.testing_changed", "a modifié le statut de testeur d’un compte"),
            Map.entry("identity.ads_changed", "a modifié les publicités d’un compte"),
            Map.entry("identity.ad_settings_changed", "a modifié le réglage des publicités"),
            Map.entry("identity.signup_settings_changed", "a modifié les réglages de l’inscription"),
            // Parcours (Apprentissage).
            Map.entry("learning.contract_proposed", "a proposé un contrat"),
            Map.entry("learning.contract_accepted", "a validé le contrat"),
            Map.entry("learning.contract_rejected", "a refusé le contrat"),
            Map.entry("learning.contract_withdrawn", "a retiré le contrat"),
            Map.entry("learning.path_created", "a créé le parcours"),
            Map.entry("learning.path_started", "a démarré le parcours"),
            Map.entry("learning.path_completed", "a terminé le parcours"),
            Map.entry("learning.path_step_activated", "a ouvert un nouveau niveau du parcours"),
            Map.entry("learning.path_addition_created", "a ajouté un cours au parcours"),
            Map.entry("learning.path_addition_removed", "a retiré un cours du parcours"),
            Map.entry("learning.path_adjusted", "a modifié le planning"),
            Map.entry("learning.course_recommended", "a recommandé un cours"),
            Map.entry("learning.goal_set", "a fixé l’objectif"),
            Map.entry("learning.plan_validated", "a validé le planning"),
            Map.entry("learning.goal_paused", "a mis le parcours en pause"),
            Map.entry("learning.goal_resumed", "a repris le parcours"),
            Map.entry("learning.session_completed", "a terminé une séance"),
            // EVO-137 : rencontres en ligne prof-élève.
            Map.entry("learning.meeting_proposed", "a proposé des rencontres en visio"),
            Map.entry("learning.meeting_series_accepted", "a accepté des rencontres en visio"),
            Map.entry("learning.meeting_series_withdrawn", "a retiré une proposition de rencontres"),
            Map.entry("learning.meeting_series_paused", "a suspendu les rencontres en visio"),
            Map.entry("learning.meeting_series_resumed", "a repris les rencontres en visio"),
            Map.entry("learning.meeting_series_stopped", "a arrêté les rencontres en visio"),
            Map.entry("learning.meeting_moved", "a déplacé une rencontre"),
            Map.entry("learning.meeting_cancelled", "a annulé une rencontre"),
            Map.entry("learning.meeting_link_changed", "a changé le lien d’une visio"),
            Map.entry("learning.meeting_reported", "a noté une rencontre"),
            // Évaluations.
            Map.entry("assessment.mission_submitted", "a remis la mission"),
            Map.entry("assessment.attempt_submitted", "a remis le bilan"),
            Map.entry("assessment.attempt_graded", "a corrigé le bilan"),
            Map.entry("assessment.mock_submitted", "a remis un examen blanc"),
            Map.entry("assessment.mock_graded", "a corrigé l’examen blanc"),
            Map.entry("assessment.live_level_scheduled", "a programmé un quiz LinguaKlar"),
            Map.entry("assessment.live_level_cancelled", "a annulé un quiz LinguaKlar"),
            Map.entry("learning.daily_challenge_scheduled", "a programmé un défi LinguaKlar"),
            Map.entry("learning.daily_challenge_cancelled", "a annulé un défi LinguaKlar"),
            // EVO-160 : lexique LinguaKlar et mots signalés.
            Map.entry("learning.lexicon_word_added", "a ajouté un mot au lexique LinguaKlar"),
            Map.entry("learning.lexicon_word_updated", "a modifié un mot du lexique LinguaKlar"),
            Map.entry("learning.lexicon_word_hidden", "a masqué un mot du lexique LinguaKlar"),
            Map.entry("learning.lexicon_word_restored", "a rétabli un mot du lexique LinguaKlar"),
            Map.entry("learning.word_report_accepted", "a accepté un mot signalé"),
            Map.entry("learning.word_report_refused", "a refusé un mot signalé"),
            // Suivi.
            Map.entry(MESSAGE_SENT, "a envoyé un message"),
            Map.entry(QUESTION_ASKED, "a posé une question sur le cours"),
            Map.entry(QUESTION_ANSWERED, "a répondu à une question sur le cours"),
            Map.entry(REPORT_ANSWERED, "a répondu à un signalement"),
            Map.entry(REPORT_RESOLVED, "a traité un signalement"),
            Map.entry(REPORT_REJECTED, "a clos un signalement sans suite"),
            Map.entry(MESSAGE_HIDDEN, "a masqué un message signalé"),
            Map.entry(FEEDBACK_ANSWERED, "a répondu à un avis"),
            Map.entry(FEEDBACK_HANDLED, "a traité un avis"),
            Map.entry(WALL_POSTED, "a publié sur le fil de l’école"),
            Map.entry(WALL_HIDDEN, "a masqué une publication du fil de l’école"),
            Map.entry(PEER_MESSAGE_SENT, "a envoyé un message à un camarade"),
            Map.entry(RANKING_HIDDEN, "s’est retiré du classement"),
            Map.entry(RANKING_SHOWN, "est revenu dans le classement"));

    private JournalRules() {}

    /** Acteur technique (identifiant aux bits de poids fort nuls, ex. TrackingSync.SYSTEM) : jamais dans le journal. */
    static boolean technical(UUID actor) {
        return actor == null || actor.getMostSignificantBits() == 0;
    }

    /**
     * Un événement d'un producteur figure-t-il au journal ? Auteur réel (ni absent, ni technique), type de forme valide,
     * hors types écartés ; une correction automatique (auteur : l'élève lui-même) n'y figure pas. Le supra administrateur
     * est écarté à part (état projeté en base).
     */
    static boolean recorded(String type, UUID actor, UUID learnerId, JsonNode data) {
        if (technical(actor) || type == null || !ACTION.matcher(type).matches() || SKIPPED.contains(type)) return false;
        if (("assessment.attempt_graded".equals(type) || "assessment.mock_graded".equals(type))
                && actor.equals(learnerId)) {
            return false;
        }
        // Départ d'une école ou d'une classe (EVO-120) à l'effacement du compte : traitement, pas une action de la personne.
        if ("identity.class_member_removed".equals(type) && "account_erased".equals(data.path("reason").asText())) return false;
        // Le responsable entre dans la classe qu'il crée : la création suffit au journal.
        if ("identity.class_member_added".equals(type) && actor.equals(uuid(data, "memberId"))) return false;
        // EVO-149 : validation qui ouvre le compte, déjà au journal (« a validé une inscription », account_activated).
        if ("identity.signup_approved".equals(type) && data.path("opened").asBoolean(false)) return false;
        return !("identity.school_member_left".equals(type) && "account_deleted".equals(data.path("reason").asText()));
    }

    /** Type d'action enregistrable (forme de la colonne action). */
    static boolean validAction(String type) {
        return type != null && ACTION.matcher(type).matches();
    }

    /**
     * Phrase française courte d'un événement, sans le texte d'aucun message ; un type inconnu reçoit la phrase générique.
     *
     * @param actor   auteur de l'événement
     * @param subject compte concerné (membre d'une école, compte visé), ou null
     */
    static String summary(String type, JsonNode data, UUID actor, UUID subject) {
        boolean self = actor != null && actor.equals(subject);
        switch (type) {
            case "identity.school_member_joined" -> {
                String via = data.path("via").asText();
                // EVO-103 : élève entré avec son professeur ; EVO-104 : professeur entré sur invitation du principal.
                if ("teacher".equals(via)) {
                    return self ? "a rejoint l’école avec son professeur"
                            : "a fait entrer un élève dans l’école avec son professeur";
                }
                if ("invitation".equals(via)) {
                    return self ? "a rejoint l’école sur invitation du principal"
                            : "a fait entrer un professeur invité dans l’école";
                }
                if (self) {
                    return "code".equals(via) ? "a rejoint l’école avec le code d’invitation" : "a rejoint l’école";
                }
                return "learner".equals(data.path("role").asText()) ? "a accepté un élève dans l’école"
                        : "a accepté un professeur dans l’école";
            }
            case "identity.school_member_left" -> {
                String reason = data.path("reason").asText();
                if ("school_deleted".equals(reason)) return "a clos l’adhésion à l’école supprimée";
                if ("accompaniment_ended".equals(reason)) {
                    return self ? "a quitté l’école en mettant fin à l’accompagnement de son professeur"
                            : "a mis fin à l’accompagnement d’un élève, qui a quitté l’école";
                }
                if ("referent_changed".equals(reason)) return "a changé le professeur d’un élève, qui a quitté l’école";
                if (BECAME_TEACHER.equals(reason)) return "a clos l’adhésion d’un élève devenu professeur";
                return self ? "a quitté l’école" : "a retiré un membre de l’école";
            }
            case "identity.school_request_cancelled" -> {
                return "joined_with_teacher".equals(data.path("reason").asText())
                        ? "a fait entrer un élève dans l’école de son professeur (demande annulée)"
                        : "a retiré sa demande d’adhésion";
            }
            case "identity.school_teacher_invitation_accepted" -> {
                return self ? "a accepté l’invitation de l’école" : "a ouvert un compte professeur invité par l’école";
            }
            case "identity.school_teacher_invitation_declined" -> {
                return "joined_other_school".equals(data.path("reason").asText())
                        ? "a rejoint une autre école (invitation close)" : "a refusé l’invitation de l’école";
            }
            case "identity.account_activated" -> {
                return self ? "a activé son compte" : "a validé une inscription";
            }
            // EVO-120 : classes (nom de la classe entre guillemets, jamais d'autre texte saisi).
            case "identity.class_created" -> {
                return "a créé la classe " + ClassNotices.label(data);
            }
            case "identity.class_member_added" -> {
                return ("teacher".equals(data.path("role").asText()) ? "a ajouté un professeur à la classe "
                        : "a ajouté un élève à la classe ") + ClassNotices.label(data);
            }
            case "identity.class_member_removed" -> {
                String reason = data.path("reason").asText();
                String label = ClassNotices.label(data);
                if ("left_school".equals(reason)) return "a retiré un membre parti de l’école de la classe " + label;
                if ("accompaniment_ended".equals(reason)) return "a retiré de la classe " + label + " un élève qu’il ne suit plus";
                return "a retiré un membre de la classe " + label;
            }
            case "identity.class_updated" -> {
                String reason = data.path("reason").asText();
                if ("school_joined".equals(reason)) return "a rattaché la classe " + ClassNotices.label(data) + " à l’école";
                boolean owner = data.path("fields").isArray() && data.path("fields").toString().contains("\"ownerId\"");
                return owner ? "a confié la classe " + ClassNotices.label(data) + " à un autre professeur"
                        : "a modifié la classe " + ClassNotices.label(data);
            }
            case "identity.class_level_changed" -> {
                return "a changé le niveau de la classe " + ClassNotices.label(data) + " : " + data.path("to").asText("");
            }
            case "identity.class_archived" -> {
                return "a archivé la classe " + ClassNotices.label(data);
            }
            case "identity.class_restored" -> {
                return "a rétabli la classe " + ClassNotices.label(data);
            }
            // EVO-111 : effets de l'approbation d'une demande « Devenir professeur ».
            case "identity.role_changed" -> {
                return "teacher_application".equals(data.path("cause").asText())
                        ? "a fait d’un élève un professeur (demande « Devenir professeur »)"
                        : SUMMARIES.get(type);
            }
            case "identity.teacher_assigned" -> {
                return BECAME_TEACHER.equals(data.path("source").asText())
                        ? "a mis fin à l’accompagnement d’un élève devenu professeur" : SUMMARIES.get(type);
            }
            case "identity.follower_unlinked" -> {
                return BECAME_TEACHER.equals(data.path("reason").asText())
                        ? "a mis fin au suivi d’un élève devenu professeur" : SUMMARIES.get(type);
            }
            case "identity.profile_updated" -> {
                return self ? "a modifié son profil" : "a modifié le profil d’un compte";
            }
            // EVO-142 : exemption du certificat d'un professeur et son retrait, motif compris.
            case "identity.teacher_certificate_exempted" -> {
                String upTo = data.path("levelCode").asText("");
                String levels = upTo.matches("A2|B1|B2") ? " (niveaux A1 à " + upTo + ")"
                        : "A1".equals(upTo) ? " (niveau A1)" : "";
                return "a exempté un professeur du certificat de langue" + levels + reason(data);
            }
            case "identity.teacher_certificate_exemption_revoked" -> {
                return "a retiré l’exemption du certificat d’un professeur" + reason(data);
            }
            case "assessment.mission_reviewed" -> {
                String decision = data.path("decision").asText("");
                return switch (decision) {
                    case "validated" -> "a corrigé la mission : validée";
                    case "to_redo" -> "a corrigé la mission : à refaire";
                    default -> "a corrigé la mission";
                };
            }
            default -> {
                return SUMMARIES.getOrDefault(type, GENERIC);
            }
        }
    }

    /**
     * Compte concerné par un événement, autre que l'élève : membre d'une école (professeur), nouveau principal, compte
     * visé par une action de l'administration ; null sinon (ou s'il se confond avec l'élève).
     */
    static UUID target(String type, JsonNode data, UUID learnerId, UUID subjectId) {
        UUID target = switch (type) {
            case "identity.school_member_joined", "identity.school_member_left", "identity.school_request_created",
                 "identity.school_request_refused", "identity.school_request_cancelled" -> uuid(data, "memberId");
            case "identity.school_principal_changed" -> uuid(data, "to");
            // EVO-120 : membre d'une classe ajouté ou retiré, nouveau responsable.
            case "identity.class_member_added", "identity.class_member_removed" -> uuid(data, "memberId");
            case "identity.class_updated" -> uuid(data, "ownerId");
            case "identity.class_created", "identity.class_level_changed", "identity.class_archived",
                 "identity.class_restored" -> null;
            // EVO-104 : le compte concerné est le professeur invité (null tant que son compte n'est pas ouvert).
            case "identity.school_teacher_invitation_created", "identity.school_teacher_invitation_resent",
                 "identity.school_teacher_invitation_cancelled", "identity.school_teacher_invitation_accepted",
                 "identity.school_teacher_invitation_declined" -> uuid(data, "teacherId");
            // EVO-102 : le sujet est la vérification ; le compte concerné est le suiveur.
            case "identity.identity_document_submitted", "identity.identity_check_withdrawn",
                 "identity.identity_check_verified", "identity.identity_check_refused" -> uuid(data, "followerId");
            // EVO-108 à EVO-111 : le sujet est le certificat ou la demande ; le compte concerné est son titulaire.
            case "identity.certificate_revoked" -> uuid(data, "holderId");
            case "identity.language_certificate_submitted", "identity.language_certificate_withdrawn",
                 "identity.language_certificate_verified", "identity.language_certificate_refused",
                 "identity.teacher_application_submitted", "identity.teacher_application_approved",
                 "identity.teacher_application_refused" -> uuid(data, "userId");
            default -> type.startsWith("identity.") ? subjectId : null;
        };
        return target != null && target.equals(learnerId) ? null : target;
    }

    /** Élève concerné : celui de l'enveloppe, sinon le membre élève d'un événement d'école ou de classe. */
    static UUID learner(String type, JsonNode data, UUID learnerId) {
        if (learnerId != null) return learnerId;
        if ((type.startsWith("identity.school_") || type.startsWith("identity.class_member_"))
                && "learner".equals(data.path("role").asText())) return uuid(data, "memberId");
        return null;
    }

    /** « , motif : « … » » (espaces réduits, coupé au-delà de {@link #REASON_MAX} caractères), vide sans motif. */
    static String reason(JsonNode data) {
        String text = data == null ? "" : data.path("reason").asText("").strip().replaceAll("\\s+", " ");
        if (text.isEmpty()) return "";
        return ", motif : « " + ExchangeRules.truncate(text, REASON_MAX) + " »";
    }

    static UUID uuid(JsonNode data, String field) {
        return data != null && data.hasNonNull(field) ? ExchangeRules.uuidOrNull(data.get(field).asText()) : null;
    }

    // --- Pagination et filtres -------------------------------------------------------------------------------------

    /** Position d'une page : instant et identifiant de la dernière entrée servie. */
    record Cursor(OffsetDateTime at, UUID id) {
        /** Forme relayée par la passerelle : « <microsecondes depuis l'époque>_<uuid> ». */
        String encode() {
            Instant instant = at.toInstant();
            long micros = Math.multiplyExact(instant.getEpochSecond(), 1_000_000L) + instant.getNano() / 1_000;
            return micros + "_" + id;
        }
    }

    /** Curseur reçu (null s'il est absent) ; 400 s'il est mal formé. */
    static Cursor cursor(String value) {
        if (value == null || value.isBlank()) return null;
        var matcher = CURSOR.matcher(value);
        if (!matcher.matches()) throw HttpError.badRequest("Curseur de page invalide.");
        try {
            long micros = Long.parseLong(matcher.group(1));
            Instant instant = Instant.ofEpochSecond(Math.floorDiv(micros, 1_000_000L), Math.floorMod(micros, 1_000_000L) * 1_000L);
            return new Cursor(OffsetDateTime.ofInstant(instant, ZoneOffset.UTC), UUID.fromString(matcher.group(2)));
        } catch (NumberFormatException | java.time.DateTimeException error) {
            throw HttpError.badRequest("Curseur de page invalide.");
        }
    }

    /** Début du jour (Paris) d'une date « from » incluse, ou null. */
    static OffsetDateTime from(String value) {
        LocalDate day = day(value, "from");
        return day == null ? null : day.atStartOfDay(SchoolRules.ZONE).toOffsetDateTime();
    }

    /** Fin exclusive (lendemain, Paris) d'une date « to » incluse, ou null. */
    static OffsetDateTime to(String value) {
        LocalDate day = day(value, "to");
        return day == null ? null : day.plusDays(1).atStartOfDay(SchoolRules.ZONE).toOffsetDateTime();
    }

    private static LocalDate day(String value, String name) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException error) {
            throw HttpError.badRequest("Date « " + name + " » invalide : utilisez le format AAAA-MM-JJ.");
        }
    }

    /** Filtre de type de l'administration : un type exact (« assessment.mission_reviewed ») ou un producteur. */
    static String typeFilter(String value) {
        if (value == null || value.isBlank()) return null;
        if (!TYPE_FILTER.matcher(value).matches()) throw HttpError.badRequest("Type d’action invalide.");
        return value;
    }

    /** Identifiant facultatif d'un filtre (400 s'il est mal formé). */
    static UUID optionalId(String value, String name) {
        if (value == null || value.isBlank()) return null;
        UUID id = ExchangeRules.uuidOrNull(value);
        if (id == null) throw HttpError.badRequest("Identifiant « " + name + " » invalide.");
        return id;
    }
}
