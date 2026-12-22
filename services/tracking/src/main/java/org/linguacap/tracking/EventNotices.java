package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.NotificationFeed.Contacts;
import org.linguacap.tracking.NotificationFeed.Lookup;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Avis des événements qui n'en donnaient pas encore (EVO-146, inventaire de {@code docs/NOTIFICATIONS.md}) : règle
 * durable du responsable produit, « tout événement qui concerne quelqu'un donne un avis dans l'appli, la vignette quand
 * on est connecté et la notification sur l'appareil hors de l'appli ». Ajoutés aux avis existants d'un même événement
 * ({@link NotificationFeed#avis}), un seul par destinataire (l'avis existant l'emporte) ; jamais à l'auteur de l'action
 * ({@code actorId}, {@code by} ou auteur de l'enveloppe) ; jamais de texte privé (motif, message joint à une décision).
 * <ul>
 *   <li>Écoles : demande d'adhésion acceptée ou refusée ({@code school_request_accepted|refused}) ; arrivée d'un élève
 *   par le code, l'inscription ou l'invitation d'un professeur, au principal ({@code school_member_joined}) ; membre
 *   retiré, départ volontaire, école fermée ({@code school_removed}, {@code school_member_left}, {@code school_closed}) ;
 *   école suspendue ou rouverte ({@code school_suspended|reactivated}, chaque membre actif) ; nouveau principal
 *   ({@code school_principal_changed}) ; invitation de professeur retirée ({@code school_teacher_invitation_cancelled}).</li>
 *   <li>Classes : élève ou professeur retiré d'une classe par un responsable ({@code class_removed}).</li>
 *   <li>Annuaire : avis d'un élève sur son professeur masqué ou de nouveau visible ({@code directory_review_hidden|shown}).</li>
 *   <li>Compte (jamais masquable) : rang, droits, permissions ou rôle changés par l'administration, compte réactivé,
 *   suppression programmée ou annulée par l'administration ({@code account_*}).</li>
 *   <li>Parcours : série d'exercices ou séquence du Ciné-club proposée ({@code path_practice_proposed},
 *   {@code path_film_proposed}, jusqu'ici annoncées sur l'appareil seulement) ; cours retiré du parcours
 *   ({@code path_course_removed}) ; modification d'une séance annulée ({@code planning_session_restored}).</li>
 *   <li>Corrections : répétition orale validée ou à reprendre ({@code grading_speech}) ; épreuve d'un examen rouverte
 *   ({@code grading_section_reopened}).</li>
 * </ul>
 */
final class EventNotices {
    static final String SCHOOL_LINK = "/espace/ecole";

    private EventNotices() {}

    static List<Avis> avis(Event event, Contacts contacts, Lookup lookup) {
        JsonNode data = event.data();
        if (data == null || event.type() == null) return List.of();
        List<Avis> avis = new ArrayList<>();
        switch (event.type()) {
            case "identity.school_member_joined" -> memberJoined(avis, data, lookup);
            case "identity.school_request_refused" -> requestRefused(avis, event, data, lookup);
            case "identity.school_member_left" -> memberLeft(avis, data, lookup);
            case "identity.school_suspended", "identity.school_reactivated" -> schoolStatus(avis, event, data, lookup);
            case "identity.school_principal_changed" -> principalChanged(avis, data, lookup);
            case "identity.school_teacher_invitation_cancelled" -> invitationCancelled(avis, data);
            case "identity.class_member_removed" -> classRemoved(avis, data);
            case "identity.teacher_review_hidden", "identity.teacher_review_shown" -> reviewModerated(avis, event, data, lookup);
            case "identity.admin_rank_changed", "identity.rights_changed", "identity.permissions_changed",
                 "identity.role_changed", "identity.account_enabled", "identity.deletion_requested",
                 "identity.deletion_cancelled" -> account(avis, event, data);
            case "learning.practice_recommended", "learning.film_recommended" -> recommended(avis, event, data);
            case "learning.path_addition_removed" -> courseRemoved(avis, event, data, contacts);
            case "learning.path_adjustment_cancelled" -> sessionRestored(avis, event, data, contacts);
            case "assessment.speech_reviewed" -> speechReviewed(avis, event, data);
            case "assessment.exam_section_reopened" -> sectionReopened(avis, event, data);
            default -> { }
        }
        Set<UUID> authors = new HashSet<>();
        if (NotificationFeed.actor(data) != null) authors.add(NotificationFeed.actor(data));
        if (NotificationFeed.uuid(data.path("by")) != null) authors.add(NotificationFeed.uuid(data.path("by")));
        if (event.actorId() != null) authors.add(event.actorId());
        avis.removeIf(item -> item.recipientId() == null || authors.contains(item.recipientId()));
        Set<UUID> seen = new HashSet<>();
        avis.removeIf(item -> !seen.add(item.recipientId()));
        return avis;
    }

    // --- Écoles -------------------------------------------------------------------------------------------------------

    /** « Nom de l'école » : celui de l'événement, sinon celui de la projection des écoles, sinon « l’école ». */
    static String school(JsonNode data, Lookup lookup) {
        String given = data.path("schoolName").asText("").strip();
        if (!given.isEmpty()) return NotificationFeed.schoolLabel(data);
        String known = lookup.schoolName(NotificationFeed.uuid(data.path("schoolId")));
        return known == null || known.isBlank() ? "l’école" : "« " + ExchangeRules.truncate(known.strip(), 60) + " »";
    }

    private static String name(Lookup lookup, UUID id) {
        if (id == null) return null;
        String name = lookup.name(id);
        return name == null || name.isBlank() ? null : ExchangeRules.truncate(name.strip(), 60);
    }

    /**
     * Demande acceptée (via « request ») : le demandeur. Élève entré par le code, l'inscription ou l'invitation d'un
     * professeur : le principal (l'arrivée avec son professeur a déjà son avis, school_joined_with_teacher).
     */
    private static void memberJoined(List<Avis> avis, JsonNode data, Lookup lookup) {
        UUID member = NotificationFeed.uuid(data.path("memberId"));
        if (member == null) return;
        String via = data.path("via").asText("");
        String role = data.path("role").asText("");
        String school = school(data, lookup);
        if ("request".equals(via)) {
            avis.add(new Avis(member, "school_request_accepted", "Votre demande pour rejoindre " + school + " est acceptée",
                    "teacher".equals(role) ? "Vous enseignez désormais dans l’école : retrouvez ses membres et son fil."
                            : "Vous faites désormais partie de l’école : retrouvez ses membres et son fil.", SCHOOL_LINK,
                    "learner".equals(role) ? member : null));
            return;
        }
        if (!"learner".equals(role) || !Set.of("code", "signup", "invitation").contains(via)) return;
        UUID principal = lookup.principal(NotificationFeed.uuid(data.path("schoolId")));
        if (principal == null || principal.equals(member)) return;
        String who = name(lookup, member);
        avis.add(new Avis(principal, "school_member_joined", (who == null ? "Un élève" : who) + " a rejoint " + school,
                "invitation".equals(via) ? "Il est arrivé sur l’invitation d’un professeur de l’école."
                        : "Il est arrivé avec le code de l’école.", SCHOOL_LINK, null));
    }

    /** Demande refusée (ou close par la fermeture de l'école) : le demandeur, sans le message joint à la décision. */
    private static void requestRefused(List<Avis> avis, Event event, JsonNode data, Lookup lookup) {
        UUID member = NotificationFeed.uuid(data.path("memberId"));
        if (member == null) return;
        String school = school(data, lookup);
        boolean closed = "school_deleted".equals(data.path("reason").asText(""));
        avis.add(new Avis(member, "school_request_refused", closed ? capitalized(school) + " a fermé"
                : "Votre demande pour rejoindre " + school + " n’a pas été acceptée",
                closed ? "Votre demande pour la rejoindre est close. Vous pouvez demander à rejoindre une autre école."
                        : "Vous pouvez demander à rejoindre une autre école, ou entrer le code que votre école vous donne.",
                SCHOOL_LINK, event.learnerId()));
    }

    /** Membre retiré (lui), départ volontaire (le principal), école fermée (chaque membre). */
    private static void memberLeft(List<Avis> avis, JsonNode data, Lookup lookup) {
        UUID member = NotificationFeed.uuid(data.path("memberId"));
        if (member == null) return;
        String role = data.path("role").asText("");
        String school = school(data, lookup);
        UUID learner = "learner".equals(role) ? member : null;
        switch (data.path("reason").asText("")) {
            case "removed" -> avis.add(new Avis(member, "school_removed", "Vous ne faites plus partie de " + school,
                    "learner".equals(role) ? "Votre parcours et vos résultats restent dans votre espace."
                            : "Vos élèves et vos contenus restent dans votre espace.", "/espace", learner));
            case "left" -> {
                UUID principal = lookup.principal(NotificationFeed.uuid(data.path("schoolId")));
                if (principal == null || principal.equals(member)) return;
                String who = name(lookup, member);
                avis.add(new Avis(principal, "school_member_left", (who == null ? "Un membre" : who) + " a quitté l’école",
                        "Il ne fait plus partie de " + school + ".", SCHOOL_LINK, null));
            }
            case "school_deleted" -> avis.add(new Avis(member, "school_closed", capitalized(school) + " a fermé",
                    "Vous ne faites plus partie de l’école ; votre espace et votre parcours continuent.", "/espace", learner));
            default -> { }
        }
    }

    /** École suspendue ou rouverte par l'administration : chaque membre actif. */
    private static void schoolStatus(List<Avis> avis, Event event, JsonNode data, Lookup lookup) {
        UUID schoolId = NotificationFeed.uuid(data.path("schoolId"));
        if (schoolId == null) return;
        String school = school(data, lookup);
        boolean suspended = "identity.school_suspended".equals(event.type());
        for (UUID member : lookup.schoolMembers(schoolId)) {
            avis.add(suspended
                    ? new Avis(member, "school_suspended", capitalized(school) + " est suspendue",
                            "L’équipe LinguaKlar a suspendu l’école : son fil et ses échanges sont fermés pour le moment. "
                                    + "Votre parcours continue.", "/espace", null)
                    : new Avis(member, "school_reactivated", capitalized(school) + " est de nouveau ouverte",
                            "Le fil et les échanges de l’école reprennent.", SCHOOL_LINK, null));
        }
    }

    /** Nouveau principal : lui, et l'ancien principal (s'il a encore un compte). */
    private static void principalChanged(List<Avis> avis, JsonNode data, Lookup lookup) {
        UUID to = NotificationFeed.uuid(data.path("to"));
        UUID from = NotificationFeed.uuid(data.path("from"));
        String school = school(data, lookup);
        if (to != null) {
            avis.add(new Avis(to, "school_principal_changed", "Vous êtes désormais principal de " + school,
                    "Vous gérez ses membres, ses demandes d’adhésion et ses réglages.", SCHOOL_LINK, null));
        }
        // Un ancien principal effacé (successeur désigné à l'effacement) n'a plus de nom connu : aucun avis.
        String successor = name(lookup, to);
        if (from != null && !from.equals(to) && name(lookup, from) != null) {
            avis.add(new Avis(from, "school_principal_changed", (successor == null ? "Un professeur" : successor)
                    + " est désormais principal de " + school, "Vous restez professeur dans l’école.", SCHOOL_LINK, null));
        }
    }

    /** Invitation retirée par le principal : le professeur inscrit qui l'avait reçue. */
    private static void invitationCancelled(List<Avis> avis, JsonNode data) {
        UUID teacher = NotificationFeed.uuid(data.path("teacherId"));
        if (teacher == null) return;
        avis.add(new Avis(teacher, "school_teacher_invitation_cancelled",
                capitalized(NotificationFeed.schoolLabel(data)) + " a retiré son invitation",
                "L’invitation à rejoindre l’école est close : vous n’avez rien à faire.", SCHOOL_LINK, null));
    }

    // --- Classes, annuaire --------------------------------------------------------------------------------------------

    /** Retrait par un responsable de la classe (les autres causes ont leur propre avis : départ de l'école…). */
    private static void classRemoved(List<Avis> avis, JsonNode data) {
        UUID member = NotificationFeed.uuid(data.path("memberId"));
        if (member == null || !"removed".equals(data.path("reason").asText(""))) return;
        boolean learner = "learner".equals(data.path("role").asText(""));
        avis.add(new Avis(member, "class_removed", "Vous ne faites plus partie de la classe " + ClassNotices.label(data),
                learner ? "Votre parcours continue comme avant ; la classe n’apparaît plus dans « Mes classes »."
                        : "La classe n’apparaît plus dans « Mes classes ».", "/espace/classes", learner ? member : null));
    }

    /** Avis d'un élève sur son professeur masqué ou rendu visible par l'administration : l'élève, sans le motif. */
    private static void reviewModerated(List<Avis> avis, Event event, JsonNode data, Lookup lookup) {
        UUID learner = event.learnerId();
        if (learner == null) return;
        String teacher = name(lookup, NotificationFeed.uuid(data.path("teacherId")));
        String of = teacher == null ? "votre professeur" : teacher;
        boolean hidden = "identity.teacher_review_hidden".equals(event.type());
        avis.add(hidden
                ? new Avis(learner, "directory_review_hidden", "Votre avis sur " + of + " a été masqué",
                        "L’équipe LinguaKlar l’a retiré du profil du professeur. Écrivez-lui depuis vos messages pour toute "
                                + "question.", "/espace/contrat", learner)
                : new Avis(learner, "directory_review_shown", "Votre avis sur " + of + " est de nouveau visible",
                        "Il apparaît de nouveau sur le profil du professeur.", "/espace/contrat", learner));
    }

    // --- Compte ---------------------------------------------------------------------------------------------------------

    /** Changements du compte décidés par l'administration (sujet de l'événement), jamais masquables. */
    private static void account(List<Avis> avis, Event event, JsonNode data) {
        UUID account = event.subjectId() != null ? event.subjectId() : event.learnerId();
        if (account == null) return;
        String by = data.path("by").asText("");
        switch (event.type()) {
            case "identity.admin_rank_changed" -> {
                boolean chief = "chief".equals(data.path("to").asText(""));
                avis.add(new Avis(account, "account_rank_changed", chief ? "Vous êtes désormais chef administrateur"
                        : "Vous n’êtes plus chef administrateur", chief
                        ? "Vous accordez les droits d’administration : vos nouvelles actions sont dans votre espace."
                        : "Vous restez administrateur ; les actions de votre espace suivent ce changement.", "/espace", null));
            }
            case "identity.rights_changed" -> avis.add(new Avis(account, "account_rights_changed",
                    "Vos droits d’administration ont changé",
                    "Les actions de votre espace suivent désormais vos nouveaux droits.", "/espace", null));
            case "identity.permissions_changed" -> avis.add(new Avis(account, "account_permissions_changed",
                    "Vos permissions ont changé",
                    "Catalogue ou correction : les actions de votre espace suivent désormais vos nouvelles permissions.",
                    "/espace", null));
            case "identity.role_changed" -> {
                // « Devenir professeur » accepté : l'avis teacher_application_approved suffit.
                if (!data.path("cause").asText("").isEmpty()) return;
                String role = switch (data.path("to").asText("")) {
                    case "learner" -> "élève";
                    case "teacher" -> "professeur";
                    case "admin" -> "administrateur";
                    case "staff" -> "membre de l’équipe";
                    case "follower" -> "suiveur";
                    default -> null;
                };
                if (role == null) return;
                avis.add(new Avis(account, "account_role_changed", "Votre rôle a changé : vous êtes désormais " + role,
                        "Votre espace s’adapte à ce rôle : menus, accueil et notifications.", "/espace", null));
            }
            case "identity.account_enabled" -> avis.add(new Avis(account, "account_enabled",
                    "Votre compte est de nouveau actif", "Bon retour sur LinguaKlar : votre espace est ouvert.", "/espace",
                    event.learnerId()));
            case "identity.deletion_requested" -> {
                if (!"admin".equals(by) || !"grace".equals(data.path("when").asText(""))) return;
                String day = NotificationFeed.deadlineDay(data.path("scheduledFor"));
                avis.add(new Avis(account, "account_deletion_scheduled", "La suppression de votre compte est programmée",
                        (day == null ? "Elle aura lieu prochainement." : "Elle aura lieu le " + day + ".")
                                + " Écrivez à l’équipe LinguaKlar depuis vos messages pour toute question.", "/espace/profil",
                        event.learnerId()));
            }
            case "identity.deletion_cancelled" -> {
                if (!"admin".equals(by)) return;
                avis.add(new Avis(account, "account_deletion_cancelled", "La suppression de votre compte est annulée",
                        "Votre compte et vos données sont conservés.", "/espace/profil", event.learnerId()));
            }
            default -> { }
        }
    }

    // --- Parcours ---------------------------------------------------------------------------------------------------------

    /** Auteur d'une action de l'équipe vu par l'élève. */
    private static String who(UUID actor, Contacts contacts, JsonNode data) {
        String role = data.path("recommendedByRole").asText("");
        if ("teacher".equals(role) || actor != null && actor.equals(contacts.teacherId())) return "Votre professeur";
        if ("reviewer".equals(role) || actor != null && actor.equals(contacts.reviewerId())) return "Votre correcteur";
        return ExchangeRules.TEAM_NAME;
    }

    /** Série d'exercices ou séquence du Ciné-club proposée par l'équipe (catégorie « path », masquable). */
    private static void recommended(List<Avis> avis, Event event, JsonNode data) {
        UUID learner = event.learnerId();
        if (learner == null || learner.equals(NotificationFeed.actor(data))) return;
        String who = who(null, Contacts.NONE, data);
        if ("learning.practice_recommended".equals(event.type())) {
            String level = data.path("levelCode").asText("");
            boolean known = level.matches("[ABC][12]");
            avis.add(new Avis(learner, "path_practice_proposed", who + " vous propose une série d’exercices",
                    known ? "Niveau " + level + " : retrouvez-la dans l’espace exercices." : "Retrouvez-la dans l’espace exercices.",
                    known ? "/espace/exercices/" + level.toLowerCase(java.util.Locale.ROOT) : "/espace/exercices", learner));
            return;
        }
        String film = data.path("filmId").asText("");
        String sequence = data.path("sequenceId").asText("");
        boolean direct = film.matches("[A-Za-z0-9._-]{1,80}") && sequence.matches("[A-Za-z0-9._-]{1,80}");
        avis.add(new Avis(learner, "path_film_proposed", who + " vous propose une séquence du Ciné-club",
                "Regardez-la puis répondez à ses questions, pour aller plus loin.",
                direct ? "/espace/cine/" + film + "/" + sequence : "/espace/bibliotheque?vue=cine", learner));
    }

    /** Cours ou ressource retiré du parcours par l'équipe : l'élève. */
    private static void courseRemoved(List<Avis> avis, Event event, JsonNode data, Contacts contacts) {
        UUID learner = event.learnerId();
        UUID actor = NotificationFeed.actor(data);
        if (learner == null || actor == null || actor.equals(learner)) return;
        boolean resource = data.path("resource").asBoolean(false);
        avis.add(new Avis(learner, "path_course_removed", who(actor, contacts, data) + " a retiré "
                + (resource ? "une ressource" : "un cours") + " de votre parcours",
                "Votre planning en tient compte : consultez vos prochaines séances.", "/espace/planning", learner));
    }

    /** Modification d'une séance annulée par l'équipe : l'élève retrouve la séance prévue. */
    private static void sessionRestored(List<Avis> avis, Event event, JsonNode data, Contacts contacts) {
        UUID learner = event.learnerId();
        UUID actor = NotificationFeed.actor(data);
        if (learner == null || actor == null || actor.equals(learner)) return;
        String day = NotificationFeed.date(data.path("date"));
        avis.add(new Avis(learner, "planning_session_restored", who(actor, contacts, data) + " a annulé une modification de "
                + (day == null ? "vos séances" : "votre séance du " + day),
                "La séance retrouve son contenu prévu : consultez votre planning.", "/espace/planning", learner));
    }

    // --- Corrections ------------------------------------------------------------------------------------------------------

    /** Répétition orale relue par un correcteur : l'élève (lien vers sa séance si elle en vient). */
    private static void speechReviewed(List<Avis> avis, Event event, JsonNode data) {
        UUID learner = event.learnerId();
        if (learner == null) return;
        boolean validated = "validated".equals(data.path("decision").asText(""));
        UUID session = NotificationFeed.uuid(data.path("sessionId"));
        avis.add(new Avis(learner, "grading_speech", validated ? "Votre répétition orale est validée"
                : "Votre répétition orale est à reprendre", validated
                ? "Bravo : votre correcteur a validé votre prononciation."
                : "Réécoutez le modèle puis enregistrez-vous de nouveau.",
                session == null ? "/espace/bibliotheque" : "/espace/seance/" + session, learner));
    }

    /** Épreuve d'un examen rouverte sur incident : l'élève, avec les minutes accordées (sans le motif). */
    private static void sectionReopened(List<Avis> avis, Event event, JsonNode data) {
        UUID learner = event.learnerId();
        if (learner == null) return;
        int minutes = data.path("extraMinutes").isIntegralNumber() ? data.path("extraMinutes").asInt() : 0;
        avis.add(new Avis(learner, "grading_section_reopened", "Une épreuve de votre examen est rouverte",
                (minutes > 0 ? minutes + " minutes de plus vous sont accordées. " : "")
                        + "Reprenez-la depuis vos évaluations.", "/espace/resultats", learner));
    }

    private static String capitalized(String text) {
        if (text == null || text.isEmpty()) return text;
        if (text.startsWith("« ")) return text;
        return Character.toUpperCase(text.charAt(0)) + text.substring(1);
    }
}
