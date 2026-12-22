package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.NotificationFeed.Contacts;
import org.linguacap.tracking.NotificationFeed.Lookup;

/**
 * Inventaire des notifications (EVO-146) : les événements qui ne donnaient pas d'avis en donnent un, au bon destinataire,
 * jamais à l'auteur de l'action, sans texte privé (motif, message joint à une décision), avec une catégorie connue (les
 * catégories masquables de {@link ExchangeRules#AVIS_KINDS}, ou « account », jamais masquable).
 */
class EventNoticesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000146");
    private static final UUID PRINCIPAL = UUID.fromString("b0000000-0000-4000-8000-000000000001");
    private static final UUID TEACHER = UUID.fromString("b0000000-0000-4000-8000-000000000002");
    private static final UUID LEARNER = UUID.fromString("c0000000-0000-4000-8000-000000000001");
    private static final UUID NORA = UUID.fromString("c0000000-0000-4000-8000-000000000002");
    private static final UUID ADMIN = UUID.fromString("d0000000-0000-4000-8000-000000000001");
    private static final Pattern LINK = Pattern.compile("^/espace(/[A-Za-z0-9._?=&#/-]*)?$");
    private static final Set<String> CATEGORIES = Set.of("school", "class", "directory", "account", "path", "planning",
            "grading");

    /** Projection des écoles : « Lycée Goethe », principale Anna Schmidt, trois membres actifs. */
    private static final Lookup LOOKUP = new Lookup() {
        private final Map<UUID, String> names = Map.of(PRINCIPAL, "Anna Schmidt", TEACHER, "Marie Weber",
                LEARNER, "Léa Martin", NORA, "Nora Benali");

        @Override
        public String name(UUID id) {
            return names.get(id);
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return null;
        }

        @Override
        public String schoolName(UUID schoolId) {
            return SCHOOL.equals(schoolId) ? "Lycée Goethe" : null;
        }

        @Override
        public UUID principal(UUID schoolId) {
            return SCHOOL.equals(schoolId) ? PRINCIPAL : null;
        }

        @Override
        public List<UUID> schoolMembers(UUID schoolId) {
            return SCHOOL.equals(schoolId) ? List.of(PRINCIPAL, TEACHER, LEARNER, NORA) : List.of();
        }
    };

    private static final Lookup NOTHING = new Lookup() {
        @Override
        public String name(UUID id) {
            return null;
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return null;
        }
    };

    private static TrackingSync.Event event(String type, UUID learner, ObjectNode data, UUID subject, UUID actor) {
        return new TrackingSync.Event(UUID.randomUUID(), type, OffsetDateTime.parse("2027-01-11T09:00:00Z"), learner, data,
                subject, actor);
    }

    private static ObjectNode school(UUID by) {
        ObjectNode data = JSON.createObjectNode().put("schoolId", SCHOOL.toString());
        if (by != null) data.put("by", by.toString());
        return data;
    }

    private static ObjectNode member(UUID by, UUID member, String role) {
        return school(by).put("memberId", member.toString()).put("role", role);
    }

    private static List<Avis> avis(TrackingSync.Event event, Contacts contacts, Lookup lookup) {
        List<Avis> avis = NotificationFeed.avis(event, contacts, lookup);
        for (Avis item : avis) {
            assertTrue(item.kind().matches("^[a-z_]{3,40}$"), item.kind());
            assertTrue(CATEGORIES.contains(item.kind().split("_")[0]), item.kind());
            assertTrue(item.title().length() <= 120, item.title());
            assertTrue(item.body().length() <= 300, item.body());
            assertTrue(LINK.matcher(item.link()).matches(), item.link());
            assertFalse(item.recipientId().equals(event.actorId()), "Jamais à l'auteur : " + item.kind());
        }
        return avis;
    }

    private static List<Avis> avis(TrackingSync.Event event) {
        return avis(event, Contacts.NONE, LOOKUP);
    }

    private static Avis only(List<Avis> avis) {
        assertEquals(1, avis.size(), avis.toString());
        return avis.get(0);
    }

    @Test
    void lesCategoriesSontConnues() {
        for (String category : CATEGORIES) {
            assertTrue(ExchangeRules.AVIS_KINDS.contains(category) || category.equals("account"), category);
        }
        assertFalse(ExchangeRules.AVIS_KINDS.contains("account"), "Le compte ne se masque jamais");
    }

    @Test
    void laDemandeAccepteeEtLArriveeParLeCodeSontAnnoncees() {
        Avis accepted = only(avis(event("identity.school_member_joined", LEARNER, member(PRINCIPAL, LEARNER, "learner")
                .put("via", "request"), null, PRINCIPAL)));
        assertEquals(LEARNER, accepted.recipientId());
        assertEquals("school_request_accepted", accepted.kind());
        assertEquals("Votre demande pour rejoindre « Lycée Goethe » est acceptée", accepted.title(),
                "Nom de l'école lu dans la projection quand l'événement ne le porte pas");
        assertEquals("/espace/ecole", accepted.link());
        assertEquals(LEARNER, accepted.learnerId());

        Avis teacher = only(avis(event("identity.school_member_joined", null, member(PRINCIPAL, TEACHER, "teacher")
                .put("via", "request").put("schoolName", "École Goethe"), null, PRINCIPAL)));
        assertEquals("Votre demande pour rejoindre « École Goethe » est acceptée", teacher.title());
        assertNull(teacher.learnerId());

        Avis code = only(avis(event("identity.school_member_joined", NORA, member(NORA, NORA, "learner").put("via", "code"),
                null, NORA)));
        assertEquals(PRINCIPAL, code.recipientId());
        assertEquals("school_member_joined", code.kind());
        assertEquals("Nora Benali a rejoint « Lycée Goethe »", code.title());
        assertEquals("Il est arrivé avec le code de l’école.", code.body());

        assertTrue(avis(event("identity.school_member_joined", null, member(PRINCIPAL, TEACHER, "teacher")
                .put("via", "creation"), null, PRINCIPAL)).isEmpty(), "Création de l'école : le principal en est l'auteur");
        Avis unknown = only(avis(event("identity.school_member_joined", null, member(ADMIN, TEACHER, "teacher")
                .put("via", "request"), null, ADMIN), Contacts.NONE, NOTHING));
        assertEquals("Votre demande pour rejoindre l’école est acceptée", unknown.title());
    }

    @Test
    void leRefusNeRepetePasLeMessageDuPrincipal() {
        Avis refused = only(avis(event("identity.school_request_refused", NORA, member(PRINCIPAL, NORA, "learner")
                .put("message", "Vous n'êtes pas dans notre établissement"), null, PRINCIPAL)));
        assertEquals(NORA, refused.recipientId());
        assertEquals("school_request_refused", refused.kind());
        assertEquals("Votre demande pour rejoindre « Lycée Goethe » n’a pas été acceptée", refused.title());
        assertFalse((refused.title() + refused.body()).contains("établissement"), "Jamais le message joint");

        Avis closed = only(avis(event("identity.school_request_refused", NORA, member(null, NORA, "learner")
                .put("reason", "school_deleted"), null, null)));
        assertEquals("« Lycée Goethe » a fermé", closed.title());
    }

    @Test
    void lesDepartsDeLEcoleSontAnnonces() {
        Avis removed = only(avis(event("identity.school_member_left", LEARNER, member(PRINCIPAL, LEARNER, "learner")
                .put("reason", "removed"), null, PRINCIPAL)));
        assertEquals(LEARNER, removed.recipientId());
        assertEquals("school_removed", removed.kind());
        assertEquals("Vous ne faites plus partie de « Lycée Goethe »", removed.title());

        Avis left = only(avis(event("identity.school_member_left", null, member(TEACHER, TEACHER, "teacher")
                .put("reason", "left"), null, TEACHER)));
        assertEquals(PRINCIPAL, left.recipientId());
        assertEquals("school_member_left", left.kind());
        assertEquals("Marie Weber a quitté l’école", left.title());

        Avis closed = only(avis(event("identity.school_member_left", NORA, member(PRINCIPAL, NORA, "learner")
                .put("reason", "school_deleted"), null, PRINCIPAL)));
        assertEquals("school_closed", closed.kind());
        assertEquals("« Lycée Goethe » a fermé", closed.title());

        assertTrue(avis(event("identity.school_member_left", NORA, member(null, NORA, "learner")
                .put("reason", "account_deleted"), null, null)).isEmpty(), "Compte effacé : personne à prévenir");
    }

    @Test
    void laSuspensionPrevientChaqueMembreSaufLAuteur() {
        List<Avis> suspended = avis(event("identity.school_suspended", null, school(ADMIN), SCHOOL, ADMIN));
        assertEquals(Set.of(PRINCIPAL, TEACHER, LEARNER, NORA),
                Set.copyOf(suspended.stream().map(Avis::recipientId).toList()));
        assertTrue(suspended.stream().allMatch(item -> item.kind().equals("school_suspended")));
        assertEquals("« Lycée Goethe » est suspendue", suspended.get(0).title());

        List<Avis> reopened = avis(event("identity.school_reactivated", null, school(PRINCIPAL), SCHOOL, PRINCIPAL));
        assertEquals(3, reopened.size(), "Le principal, auteur ici, n'est pas prévenu");
        assertEquals("school_reactivated", reopened.get(0).kind());
        assertEquals("/espace/ecole", reopened.get(0).link());
    }

    @Test
    void leNouveauPrincipalEtLAncienLeSavent() {
        ObjectNode data = school(ADMIN).put("from", PRINCIPAL.toString()).put("to", TEACHER.toString());
        List<Avis> avis = avis(event("identity.school_principal_changed", null, data, SCHOOL, ADMIN));
        assertEquals(2, avis.size());
        assertEquals(TEACHER, avis.get(0).recipientId());
        assertEquals("Vous êtes désormais principal de « Lycée Goethe »", avis.get(0).title());
        assertEquals(PRINCIPAL, avis.get(1).recipientId());
        assertEquals("Marie Weber est désormais principal de « Lycée Goethe »", avis.get(1).title());

        ObjectNode erased = school(null).put("from", UUID.randomUUID().toString()).put("to", TEACHER.toString());
        assertEquals(1, avis(event("identity.school_principal_changed", null, erased, SCHOOL, null)).size(),
                "Ancien principal effacé : aucun avis");
    }

    @Test
    void leRetraitDUneClasseEstAnnonce() {
        ObjectNode data = member(TEACHER, NORA, "learner").put("className", "Allemand 2de B").put("reason", "removed");
        Avis removed = only(avis(event("identity.class_member_removed", NORA, data, null, TEACHER)));
        assertEquals("class_removed", removed.kind());
        assertEquals("Vous ne faites plus partie de la classe « Allemand 2de B »", removed.title());
        assertEquals("/espace/classes", removed.link());
        assertEquals(NORA, removed.learnerId());

        assertTrue(avis(event("identity.class_member_removed", NORA, data.deepCopy().put("reason", "left_school"), null,
                null)).isEmpty(), "Les autres causes ont leur propre avis");
    }

    @Test
    void lAvisMasqueParLAdministrationEstAnnonceSansLeMotif() {
        ObjectNode data = JSON.createObjectNode().put("teacherId", TEACHER.toString()).put("by", ADMIN.toString())
                .put("reason", "Propos injurieux");
        Avis hidden = only(avis(event("identity.teacher_review_hidden", LEARNER, data, TEACHER, ADMIN)));
        assertEquals(LEARNER, hidden.recipientId());
        assertEquals("directory_review_hidden", hidden.kind());
        assertEquals("Votre avis sur Marie Weber a été masqué", hidden.title());
        assertFalse(hidden.body().contains("injurieux"));
        assertEquals("directory_review_shown",
                only(avis(event("identity.teacher_review_shown", LEARNER, data, TEACHER, ADMIN))).kind());
    }

    @Test
    void lesChangementsDuCompteDecidesParLAdministrationSontAnnonces() {
        Avis rank = only(avis(event("identity.admin_rank_changed", null, JSON.createObjectNode().put("from", "admin")
                .put("to", "chief"), TEACHER, ADMIN)));
        assertEquals(TEACHER, rank.recipientId());
        assertEquals("account_rank_changed", rank.kind());
        assertEquals("Vous êtes désormais chef administrateur", rank.title());

        assertEquals("account_rights_changed", only(avis(event("identity.rights_changed", null, JSON.createObjectNode(),
                TEACHER, ADMIN))).kind());
        assertEquals("account_permissions_changed", only(avis(event("identity.permissions_changed", null,
                JSON.createObjectNode(), TEACHER, ADMIN))).kind());

        Avis role = only(avis(event("identity.role_changed", null, JSON.createObjectNode().put("from", "learner")
                .put("to", "teacher").put("by", ADMIN.toString()), NORA, ADMIN)));
        assertEquals("Votre rôle a changé : vous êtes désormais professeur", role.title());
        assertTrue(avis(event("identity.role_changed", null, JSON.createObjectNode().put("from", "learner")
                .put("to", "teacher").put("cause", "teacher_application"), NORA, ADMIN)).isEmpty(),
                "Demande « devenir professeur » acceptée : son propre avis suffit");

        assertEquals("account_enabled", only(avis(event("identity.account_enabled", NORA, JSON.createObjectNode(), NORA,
                ADMIN))).kind());
    }

    @Test
    void laSuppressionDecideeParLAdministrationEstAnnonceeMaisPasCelleDeLaPersonne() {
        ObjectNode admin = JSON.createObjectNode().put("by", "admin").put("when", "grace")
                .put("scheduledFor", "2027-02-10T09:00:00Z");
        Avis scheduled = only(avis(event("identity.deletion_requested", NORA, admin, NORA, ADMIN)));
        assertEquals("account_deletion_scheduled", scheduled.kind());
        assertEquals("/espace/profil", scheduled.link());
        assertTrue(scheduled.body().startsWith("Elle aura lieu le 10 février"), scheduled.body());

        assertTrue(avis(event("identity.deletion_requested", NORA, admin.deepCopy().put("by", "self"), NORA, NORA))
                .isEmpty(), "Sa propre demande : rien");
        assertTrue(avis(event("identity.deletion_requested", NORA, admin.deepCopy().put("when", "now"), NORA, ADMIN))
                .isEmpty(), "Effacement immédiat : plus de compte à prévenir");
        assertEquals("account_deletion_cancelled", only(avis(event("identity.deletion_cancelled", NORA,
                JSON.createObjectNode().put("by", "admin"), NORA, ADMIN))).kind());
        assertTrue(avis(event("identity.deletion_cancelled", NORA, JSON.createObjectNode().put("by", "self"), NORA, NORA))
                .isEmpty());
    }

    @Test
    void lesRetraitsEtAnnulationsDuParcoursNommentLeProfesseur() {
        Contacts contacts = new Contacts(TEACHER, null);
        Avis course = only(avis(event("learning.path_addition_removed", LEARNER, JSON.createObjectNode()
                .put("actorId", TEACHER.toString()).put("resource", true), null, TEACHER), contacts, LOOKUP));
        assertEquals("path_course_removed", course.kind());
        assertEquals("Votre professeur a retiré une ressource de votre parcours", course.title());

        Avis restored = only(avis(event("learning.path_adjustment_cancelled", LEARNER, JSON.createObjectNode()
                .put("actorId", ADMIN.toString()).put("date", "2027-01-14"), null, ADMIN), contacts, LOOKUP));
        assertEquals("planning_session_restored", restored.kind());
        assertEquals("L’équipe LinguaKlar a annulé une modification de votre séance du 14 janvier 2027", restored.title());

        assertTrue(avis(event("learning.path_adjustment_cancelled", LEARNER, JSON.createObjectNode()
                .put("actorId", LEARNER.toString()), null, LEARNER), contacts, LOOKUP).isEmpty(), "Sa propre action");
    }

    @Test
    void lesCorrectionsOralesEtLesEpreuvesRouvertesSontAnnoncees() {
        UUID session = UUID.randomUUID();
        Avis speech = only(avis(event("assessment.speech_reviewed", LEARNER, JSON.createObjectNode()
                .put("decision", "validated").put("sessionId", session.toString()), null, null)));
        assertEquals("grading_speech", speech.kind());
        assertEquals("Votre répétition orale est validée", speech.title());
        assertEquals("/espace/seance/" + session, speech.link());
        Avis redo = only(avis(event("assessment.speech_reviewed", LEARNER, JSON.createObjectNode()
                .put("decision", "redo"), null, null)));
        assertEquals("Votre répétition orale est à reprendre", redo.title());
        assertEquals("/espace/bibliotheque", redo.link());

        Avis reopened = only(avis(event("assessment.exam_section_reopened", LEARNER, JSON.createObjectNode()
                .put("kind", "oral").put("extraMinutes", 10).put("reason", "Coupure du réseau"), null, ADMIN)));
        assertEquals("grading_section_reopened", reopened.kind());
        assertEquals("10 minutes de plus vous sont accordées. Reprenez-la depuis vos évaluations.", reopened.body());
        assertFalse(reopened.body().contains("réseau"), "Jamais le motif");
    }

    @Test
    void unAvisExistantLEmportePourLeMemeDestinataire() {
        // L'arrivée d'un élève avec son professeur a déjà son avis (school_joined_with_teacher) : pas de doublon.
        ObjectNode data = member(TEACHER, NORA, "learner").put("via", "teacher").put("schoolName", "École Goethe")
                .put("principalId", PRINCIPAL.toString()).put("teacherId", TEACHER.toString());
        List<Avis> avis = NotificationFeed.avis(event("identity.school_member_joined", NORA, data, null, TEACHER),
                Contacts.NONE, LOOKUP);
        assertEquals(avis.size(), Set.copyOf(avis.stream().map(Avis::recipientId).toList()).size(), avis.toString());
        assertTrue(avis.stream().noneMatch(item -> item.kind().equals("school_member_joined")), avis.toString());
    }
}
