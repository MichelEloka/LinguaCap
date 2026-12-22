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
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.NotificationFeed.Contacts;
import org.linguacap.tracking.NotificationFeed.Lookup;

/**
 * Avis et journal des écoles, vague 2 (EVO-103 à EVO-106) : élève entré avec son professeur, élèves rattachés, départs,
 * invitations de professeurs et rappels ; catégorie school masquable ; jamais à l'auteur ; traitements quotidiens et
 * synthèses absents du journal.
 */
class SchoolNotificationTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID SCHOOL = UUID.fromString("a0000000-0000-4000-8000-000000000001");
    private static final UUID PRINCIPAL = UUID.fromString("b0000000-0000-4000-8000-000000000001");
    private static final UUID TEACHER = UUID.fromString("b0000000-0000-4000-8000-000000000002");
    private static final UUID LEARNER = UUID.fromString("c0000000-0000-4000-8000-000000000001");
    private static final UUID ADMIN = UUID.fromString("d0000000-0000-4000-8000-000000000001");
    private static final Pattern LINK = Pattern.compile("^/espace(/[A-Za-z0-9._?=&#/-]*)?$");

    private static final Lookup LOOKUP = new Lookup() {
        private final Map<UUID, String> names = Map.of(PRINCIPAL, "Anna Schmidt", TEACHER, "Marie Weber",
                LEARNER, "Léa Martin");

        @Override
        public String name(UUID id) {
            return names.get(id);
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return null;
        }
    };

    private static TrackingSync.Event event(String type, UUID learner, ObjectNode data) {
        return new TrackingSync.Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-26T09:00:00Z"), learner, data);
    }

    private static ObjectNode data(UUID by) {
        ObjectNode data = JSON.createObjectNode().put("schoolId", SCHOOL.toString()).put("schoolName", "École Goethe")
                .put("principalId", PRINCIPAL.toString());
        if (by == null) data.putNull("by");
        else data.put("by", by.toString());
        return data;
    }

    private static List<Avis> avis(String type, UUID learner, ObjectNode data) {
        List<Avis> avis = NotificationFeed.avis(event(type, learner, data), Contacts.NONE, LOOKUP);
        for (Avis item : avis) {
            assertTrue(item.kind().matches("^[a-z_]{3,40}$"), item.kind());
            assertTrue(item.kind().startsWith("school_"), item.kind());
            assertTrue(item.title().length() <= 120, item.title());
            assertTrue(item.body().length() <= 300, item.body());
            assertTrue(LINK.matcher(item.link()).matches(), item.link());
        }
        return avis;
    }

    @Test
    void laCategorieDesEcolesSeMasque() {
        assertTrue(ExchangeRules.AVIS_KINDS.contains("school"));
        assertEquals(List.of("school"), ExchangeRules.muted(List.of("school")));
    }

    @Test
    void lEleveEntreAvecSonProfesseurEtLeProfesseurEtLePrincipalLeSavent() {
        ObjectNode joined = data(TEACHER).put("memberId", LEARNER.toString()).put("role", "learner").put("via", "teacher")
                .put("teacherId", TEACHER.toString());
        List<Avis> avis = avis("identity.school_member_joined", LEARNER, joined);
        assertEquals(1, avis.size());
        assertEquals(LEARNER, avis.get(0).recipientId());
        assertEquals("school_joined_with_teacher", avis.get(0).kind());
        assertEquals("Vous faites partie de « École Goethe »", avis.get(0).title());
        assertTrue(avis.get(0).body().contains("Marie Weber"));
        assertEquals("/espace/ecole", avis.get(0).link());
        // EVO-146 : demande acceptée, le demandeur est prévenu (jamais l'auteur de la décision).
        List<Avis> accepted = avis("identity.school_member_joined", LEARNER,
                data(PRINCIPAL).put("memberId", LEARNER.toString()).put("role", "learner").put("via", "request"));
        assertEquals(1, accepted.size());
        assertEquals(LEARNER, accepted.get(0).recipientId());
        assertEquals("school_request_accepted", accepted.get(0).kind());
        assertEquals("Votre demande pour rejoindre « École Goethe » est acceptée", accepted.get(0).title());

        // Synthèse : le professeur et le principal ; jamais l'auteur (ici le principal qui a accepté le professeur).
        ObjectNode attached = data(PRINCIPAL).put("teacherId", TEACHER.toString()).put("count", 3);
        List<Avis> grouped = avis("identity.school_learners_attached", null, attached);
        assertEquals(1, grouped.size());
        assertEquals(TEACHER, grouped.get(0).recipientId());
        assertEquals("Vos 3 élèves ont rejoint « École Goethe »", grouped.get(0).title());
        // Rattrapage (sans auteur) : le principal aussi ; un seul avis quand le principal est le professeur.
        List<Avis> retro = avis("identity.school_learners_attached", null, data(null).put("teacherId", TEACHER.toString())
                .put("count", 1));
        assertEquals(2, retro.size());
        assertEquals("Un élève de Marie Weber a rejoint l’école", retro.get(1).title());
        assertEquals(1, avis("identity.school_learners_attached", null, data(null).put("teacherId", PRINCIPAL.toString())
                .put("count", 2)).size());
        assertTrue(avis("identity.school_learners_attached", null, data(null).put("teacherId", TEACHER.toString())
                .put("count", 0)).isEmpty());
    }

    @Test
    void lesDepartsPreviennentLesBonnesPersonnes() {
        // Fin de l'accompagnement par l'élève : le principal et l'ancien professeur.
        ObjectNode ended = data(LEARNER).put("memberId", LEARNER.toString()).put("role", "learner")
                .put("reason", "accompaniment_ended").put("teacherId", TEACHER.toString());
        List<Avis> left = avis("identity.school_member_left", LEARNER, ended);
        assertEquals(List.of(PRINCIPAL, TEACHER), left.stream().map(Avis::recipientId).toList());
        assertEquals("Léa Martin a quitté l’école", left.get(0).title());
        assertEquals("school_learner_left", left.get(0).kind());

        // Professeur parti : avis groupé au nouveau professeur (le principal), jamais au partant (auteur).
        ObjectNode teacherLeft = data(TEACHER).put("memberId", TEACHER.toString()).put("role", "teacher")
                .put("reason", "left").put("heirId", PRINCIPAL.toString()).put("learners", 2);
        List<Avis> heir = avis("identity.school_member_left", null, teacherLeft);
        assertEquals(1, heir.size());
        assertEquals(PRINCIPAL, heir.get(0).recipientId());
        assertEquals("2 élèves de Marie Weber vous sont confiés", heir.get(0).title());
        assertEquals("school_referent_changed", heir.get(0).kind());
        // Compte effacé : jamais nommé.
        ObjectNode erased = data(null).put("memberId", TEACHER.toString()).put("role", "teacher")
                .put("reason", "account_deleted").put("heirId", PRINCIPAL.toString()).put("learners", 1);
        assertEquals("Un élève vous est confié", avis("identity.school_member_left", null, erased).get(0).title());
        // Sans élève confié : rien.
        assertTrue(avis("identity.school_member_left", null, data(TEACHER).put("memberId", TEACHER.toString())
                .put("role", "teacher").put("reason", "left").put("heirId", PRINCIPAL.toString()).put("learners", 0))
                .isEmpty());

        // L'élève confié : school_referent_changed au lieu de l'avis de rattachement ; le nouveau professeur n'a pas
        // d'avis par élève.
        ObjectNode assigned = JSON.createObjectNode().put("teacherId", PRINCIPAL.toString())
                .put("previousTeacherId", TEACHER.toString()).put("source", "school").put("cause", "teacher_left")
                .put("schoolId", SCHOOL.toString()).put("schoolName", "École Goethe")
                .put("actorId", TEACHER.toString());
        List<Avis> learner = avis("identity.teacher_assigned", LEARNER, assigned);
        assertEquals(1, learner.size());
        assertEquals(LEARNER, learner.get(0).recipientId());
        assertEquals("Anna Schmidt est maintenant votre professeur dans « École Goethe »", learner.get(0).title());
    }

    @Test
    void lesInvitationsDeProfesseursEtLeursRappels() {
        ObjectNode created = data(PRINCIPAL).put("kind", "existing_teacher").put("teacherId", TEACHER.toString())
                .put("invitationId", UUID.randomUUID().toString());
        List<Avis> invited = avis("identity.school_teacher_invitation_created", null, created);
        assertEquals(1, invited.size());
        assertEquals(TEACHER, invited.get(0).recipientId());
        assertEquals("school_teacher_invitation", invited.get(0).kind());
        assertTrue(invited.get(0).body().startsWith("Anna Schmidt, principal,"));
        // Adresse inconnue : le lien d'activation part par courriel, pas d'avis.
        assertTrue(avis("identity.school_teacher_invitation_created", null,
                data(PRINCIPAL).put("kind", "new_account").putNull("teacherId")).isEmpty());

        ObjectNode reminder = data(null).put("kind", "existing_teacher").put("teacherId", TEACHER.toString())
                .put("day", 3).put("expiresAt", "2027-01-09T09:00:00Z");
        Avis remind = avis("identity.school_teacher_invitation_reminder", null, reminder).get(0);
        assertEquals("school_teacher_invitation_reminder", remind.kind());
        assertTrue(remind.body().contains("9 janvier 2027"), remind.body());

        Avis expired = avis("identity.school_teacher_invitation_expired", null,
                data(null).put("kind", "existing_teacher").put("teacherId", TEACHER.toString())).get(0);
        assertEquals(PRINCIPAL, expired.recipientId());
        assertEquals("L’invitation de Marie Weber a expiré", expired.title());

        List<Avis> declined = avis("identity.school_teacher_invitation_declined", null,
                data(TEACHER).put("kind", "existing_teacher").put("teacherId", TEACHER.toString())
                        .put("reason", "joined_other_school"));
        assertEquals("Marie Weber a rejoint une autre école", declined.get(0).title());

        // Compte ouvert par l'invitation : le principal et l'administration qui gère les écoles, jamais le nouveau
        // professeur (auteur de l'activation).
        ObjectNode opened = data(TEACHER).put("kind", "new_account").put("teacherId", TEACHER.toString());
        opened.putArray("adminIds").add(ADMIN.toString()).add(TEACHER.toString());
        List<Avis> accepted = avis("identity.school_teacher_invitation_accepted", null, opened);
        assertEquals(List.of(PRINCIPAL, ADMIN), accepted.stream().map(Avis::recipientId).toList());
        assertEquals("school_teacher_invited", accepted.get(1).kind());
        assertEquals("/espace/ecoles?ecole=" + SCHOOL, accepted.get(1).link());
        assertNull(accepted.get(1).learnerId());
        // Professeur inscrit qui accepte : le principal seul.
        assertEquals(1, avis("identity.school_teacher_invitation_accepted", null,
                data(TEACHER).put("kind", "existing_teacher").put("teacherId", TEACHER.toString())).size());
        // Annulation par le principal (EVO-146) : le professeur invité est prévenu.
        List<Avis> cancelled = avis("identity.school_teacher_invitation_cancelled", null,
                data(PRINCIPAL).put("kind", "existing_teacher").put("teacherId", TEACHER.toString()));
        assertEquals(List.of(TEACHER), cancelled.stream().map(Avis::recipientId).toList());
        assertEquals("school_teacher_invitation_cancelled", cancelled.get(0).kind());
        assertEquals("« École Goethe » a retiré son invitation", cancelled.get(0).title());

        // Rappel au principal des demandes d'adhésion en attente.
        List<Avis> requests = avis("identity.school_requests_reminder", null, data(null).put("pending", 4).put("late", 2));
        assertEquals(PRINCIPAL, requests.get(0).recipientId());
        assertEquals("4 demandes attendent dans « École Goethe », dont 2 depuis plus de 3 jours.", requests.get(0).body());
    }

    @Test
    void leJournalDecritLesEcolesSansLesTraitements() {
        ObjectNode joined = JSON.createObjectNode().put("memberId", LEARNER.toString()).put("role", "learner")
                .put("via", "teacher");
        assertEquals("a fait entrer un élève dans l’école avec son professeur",
                JournalRules.summary("identity.school_member_joined", joined, TEACHER, LEARNER));
        ObjectNode invited = JSON.createObjectNode().put("memberId", TEACHER.toString()).put("role", "teacher")
                .put("via", "invitation");
        assertEquals("a rejoint l’école sur invitation du principal",
                JournalRules.summary("identity.school_member_joined", invited, TEACHER, TEACHER));
        ObjectNode ended = JSON.createObjectNode().put("reason", "accompaniment_ended");
        assertEquals("a quitté l’école en mettant fin à l’accompagnement de son professeur",
                JournalRules.summary("identity.school_member_left", ended, LEARNER, LEARNER));
        assertEquals("a invité un professeur dans l’école",
                JournalRules.summary("identity.school_teacher_invitation_created", JSON.createObjectNode(), PRINCIPAL,
                        TEACHER));
        assertEquals(TEACHER, JournalRules.target("identity.school_teacher_invitation_created",
                JSON.createObjectNode().put("teacherId", TEACHER.toString()), null, SCHOOL));
        for (String type : List.of("identity.school_learners_attached", "identity.school_teacher_invitation_expired",
                "identity.school_teacher_invitation_reminder", "identity.school_requests_reminder")) {
            assertFalse(JournalRules.recorded(type, PRINCIPAL, null, JSON.createObjectNode()), type);
        }
        assertTrue(JournalRules.recorded("identity.school_teacher_invitation_accepted", TEACHER, null,
                JSON.createObjectNode()));
    }
}
