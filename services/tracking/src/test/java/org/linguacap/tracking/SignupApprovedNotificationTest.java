package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;

/**
 * Inscription validée par l'administration (EVO-149, demande du 22/12/2026) : le titulaire du compte reçoit l'avis
 * « Votre compte est validé » (avis, vignette et notification sur l'appareil), qu'il attende l'ouverture de son espace
 * ou qu'il l'utilise déjà grâce à l'accès immédiat ; jamais l'administrateur qui a décidé ; au journal une seule fois.
 */
class SignupApprovedNotificationTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID ACCOUNT = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID ADMIN = UUID.fromString("41111111-2222-4333-8444-555555555555");

    private static ObjectNode data(boolean opened) {
        return JSON.createObjectNode().put("userId", ACCOUNT.toString()).put("role", "teacher").put("opened", opened)
                .put("by", ADMIN.toString()).put("actorId", ADMIN.toString());
    }

    private static List<Avis> avis(ObjectNode data) {
        TrackingSync.Event event = new TrackingSync.Event(UUID.randomUUID(), "identity.signup_approved",
                OffsetDateTime.parse("2026-12-22T09:00:00Z"), null, data);
        return NotificationFeed.avis(event, NotificationFeed.Contacts.NONE, null);
    }

    @Test
    void theAccountHolderLearnsThatTheAccountIsValidated() {
        List<Avis> opened = avis(data(true));
        assertEquals(1, opened.size());
        assertEquals(ACCOUNT, opened.get(0).recipientId());
        assertEquals("account_approved", opened.get(0).kind());
        assertEquals("Votre compte est validé", opened.get(0).title());
        assertEquals("/espace", opened.get(0).link());
        assertTrue(opened.get(0).body().contains("votre espace est ouvert"));

        List<Avis> confirmed = avis(data(false));
        assertEquals(1, confirmed.size());
        assertTrue(confirmed.get(0).body().contains("définitivement ouvert"));
    }

    @Test
    void neverTheDecidingAdministratorNorAnIncompleteEvent() {
        ObjectNode self = data(false).put("userId", ADMIN.toString());
        assertEquals(List.of(), avis(self));
        assertEquals(List.of(), avis(JSON.createObjectNode().put("role", "learner")));
    }

    @Test
    void theJournalKeepsASingleLine() {
        assertFalse(JournalRules.recorded("identity.signup_approved", ADMIN, null, data(true)),
                "la validation qui ouvre le compte est déjà au journal (account_activated)");
        assertTrue(JournalRules.recorded("identity.signup_approved", ADMIN, null, data(false)));
        assertEquals("a validé une inscription", JournalRules.summary("identity.signup_approved", data(false), ADMIN,
                ACCOUNT));
    }
}
