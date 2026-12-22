package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;

/**
 * Avis des comptes invités validés par l'administration (EVO-134) : l'invité apprend la validation, l'invitant (et
 * l'élève suivi par un suiveur invité par son professeur) la validation, le refus ou le retrait ; jamais
 * l'administrateur qui a décidé.
 */
class InvitedAccountNotificationTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID INVITEE = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID TEACHER = UUID.fromString("11111111-2222-4333-8444-555555555555");
    private static final UUID LEARNER = UUID.fromString("21111111-2222-4333-8444-555555555555");
    private static final UUID ADMIN = UUID.fromString("41111111-2222-4333-8444-555555555555");

    private static TrackingSync.Event event(String type, ObjectNode data) {
        return new TrackingSync.Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-28T09:00:00Z"), null, data);
    }

    private static ObjectNode data(String kind, String role, UUID inviter, UUID learner) {
        ObjectNode data = JSON.createObjectNode().put("userId", INVITEE.toString()).put("kind", kind).put("role", role)
                .put("name", "Inès Bernard").put("by", ADMIN.toString()).put("actorId", ADMIN.toString());
        data.put("inviterId", inviter.toString());
        if (learner == null) data.putNull("learnerId");
        else data.put("learnerId", learner.toString());
        return data;
    }

    private static List<Avis> avis(String type, ObjectNode data) {
        return NotificationFeed.avis(event(type, data), NotificationFeed.Contacts.NONE, null);
    }

    @Test
    void approvalReachesTheInviteeAndTheInvitingTeacher() {
        List<Avis> avis = avis("identity.invited_account_approved", data("teacher", "learner", TEACHER, null));
        assertEquals(2, avis.size());
        Avis invitee = avis.get(0);
        assertEquals(INVITEE, invitee.recipientId());
        assertEquals("account_approved", invitee.kind());
        assertEquals("/espace", invitee.link());
        Avis teacher = avis.get(1);
        assertEquals(TEACHER, teacher.recipientId());
        assertEquals("account_invitation_approved", teacher.kind());
        assertEquals("Le compte de Inès Bernard est validé", teacher.title());
        assertEquals("/espace/eleves", teacher.link());
    }

    @Test
    void refusalReachesTheInviterAndTheFollowedLearnerNeverTheAdministrator() {
        ObjectNode data = data("follower", "follower", TEACHER, LEARNER);
        List<Avis> avis = avis("identity.invited_account_rejected", data);
        assertEquals(List.of(TEACHER, LEARNER), avis.stream().map(Avis::recipientId).toList());
        assertTrue(avis.stream().allMatch(item -> "account_invitation_rejected".equals(item.kind())));
        assertTrue(avis.stream().allMatch(item -> item.link().startsWith("/espace/")));
        assertTrue(avis.get(1).title().contains("n’a pas été validé"));
        // Décision prise par un administrateur qui est aussi l'invitant : personne ne s'écrit à soi-même.
        data.put("inviterId", ADMIN.toString());
        assertEquals(List.of(LEARNER), avis("identity.invited_account_rejected", data).stream()
                .map(Avis::recipientId).toList());
    }

    @Test
    void withdrawalByTheInviteeIsAnnouncedToTheSchool() {
        ObjectNode data = data("school", "teacher", TEACHER, null);
        data.put("reason", "withdrawn");
        data.putNull("by");
        data.putNull("actorId");
        List<Avis> avis = avis("identity.invited_account_rejected", data);
        assertEquals(1, avis.size());
        assertEquals("account_invitation_withdrawn", avis.get(0).kind());
        assertEquals("/espace/ecole", avis.get(0).link());
        assertEquals("Inès Bernard a retiré son compte", avis.get(0).title());
    }
}
