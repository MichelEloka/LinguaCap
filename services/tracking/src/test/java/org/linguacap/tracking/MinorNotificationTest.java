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
 * Avis et journal des mineurs et des pièces d'identité des suiveurs (EVO-102) : rappels à l'élève et à son référent,
 * suppression annoncée au référent sans nom, décision sur une pièce annoncée au suiveur sans motif ; catégorie account
 * jamais masquable ; traitements quotidiens absents du journal.
 */
class MinorNotificationTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID AWA = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID WEBER = UUID.fromString("11111111-2222-4333-8444-555555555555");
    private static final UUID CLAIRE = UUID.fromString("21111111-2222-4333-8444-555555555555");
    private static final UUID ADMIN = UUID.fromString("41111111-2222-4333-8444-555555555555");
    private static final Pattern LINK = Pattern.compile("^/espace(/[A-Za-z0-9._?=&#/-]*)?$");

    private static final Lookup LOOKUP = new Lookup() {
        private final Map<UUID, String> names = Map.of(AWA, "Awa Diallo", WEBER, "Marie Weber");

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
        return new TrackingSync.Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-23T05:00:00Z"), learner, data);
    }

    private static ObjectNode reminder(UUID teacher) {
        ObjectNode data = JSON.createObjectNode().put("learnerId", AWA.toString())
                .put("deadline", "2027-01-15T10:00:00Z").put("daysLeft", 23).put("day", 7);
        if (teacher == null) data.putNull("teacherId");
        else data.put("teacherId", teacher.toString());
        return data;
    }

    private static void wellFormed(List<Avis> avis) {
        for (Avis item : avis) {
            assertTrue(item.kind().matches("^[a-z_]{3,40}$"), item.kind());
            assertTrue(item.kind().startsWith("account_"), item.kind());
            assertFalse(ExchangeRules.AVIS_KINDS.contains("account"), "Catégorie account : jamais masquable");
            assertTrue(item.title().length() <= 120, item.title());
            assertTrue(item.body().length() <= 300, item.body());
            assertTrue(LINK.matcher(item.link()).matches(), item.link());
        }
    }

    @Test
    void unRappelPrévientLÉlèveEtSonRéférentAvecLaDate() {
        List<Avis> avis = NotificationFeed.avis(event("identity.minor_follower_reminder", AWA, reminder(WEBER)),
                Contacts.NONE, LOOKUP);
        assertEquals(2, avis.size());
        Avis learner = avis.get(0);
        assertEquals(AWA, learner.recipientId());
        assertEquals("account_minor_reminder", learner.kind());
        assertEquals("Votre compte a besoin d’un suiveur", learner.title());
        assertTrue(learner.body().contains("d’ici le 15 janvier 2027"), learner.body());
        assertEquals("/espace/profil?onglet=suiveurs", learner.link());
        Avis teacher = avis.get(1);
        assertEquals(WEBER, teacher.recipientId());
        assertEquals("Awa Diallo n’a pas encore de suiveur", teacher.title());
        assertEquals("/espace/eleves/" + AWA, teacher.link());
        assertEquals(AWA, teacher.learnerId());
        wellFormed(avis);
    }

    @Test
    void sansRéférentDansLÉvénementLeProfesseurDesContactsEstPrévenu() {
        List<Avis> fallback = NotificationFeed.avis(event("identity.minor_follower_reminder", AWA, reminder(null)),
                new Contacts(WEBER, null), LOOKUP);
        assertEquals(List.of(AWA, WEBER), fallback.stream().map(Avis::recipientId).toList());
        List<Avis> alone = NotificationFeed.avis(event("identity.minor_follower_reminder", AWA, reminder(null)),
                Contacts.NONE, LOOKUP);
        assertEquals(List.of(AWA), alone.stream().map(Avis::recipientId).toList(), "Élève autonome : lui seul");
        ObjectNode undated = reminder(null);
        undated.put("deadline", "pas-une-date");
        assertTrue(NotificationFeed.avis(event("identity.minor_follower_reminder", AWA, undated), Contacts.NONE, LOOKUP)
                .get(0).body().contains("à l’échéance"));
        assertEquals("1er février 2027", NotificationFeed.deadlineDay(JSON.getNodeFactory().textNode("2027-01-31T23:30:00Z")),
                "Jour de Paris");
        assertNull(NotificationFeed.deadlineDay(JSON.getNodeFactory().nullNode()));
        assertEquals("15 janvier 2027", NotificationFeed.deadlineDay(JSON.getNodeFactory().textNode("2027-01-15")),
                "Jour seul (délai du certificat d'un professeur)");
        assertNull(NotificationFeed.deadlineDay(JSON.getNodeFactory().textNode("2027-13-45")));
    }

    @Test
    void laSuppressionEstAnnoncéeAuRéférentSansNomNiLienVersLÉlève() {
        ObjectNode data = JSON.createObjectNode().put("learnerId", AWA.toString()).put("teacherId", WEBER.toString())
                .put("deadline", "2027-01-15T10:00:00Z");
        List<Avis> avis = NotificationFeed.avis(event("identity.minor_deleted_without_follower", AWA, data),
                Contacts.NONE, LOOKUP);
        assertEquals(1, avis.size());
        Avis deleted = avis.get(0);
        assertEquals(WEBER, deleted.recipientId());
        assertEquals("account_minor_deleted", deleted.kind());
        assertFalse(deleted.title().contains("Awa") || deleted.body().contains("Awa"));
        assertEquals("/espace/eleves", deleted.link());
        assertNull(deleted.learnerId(), "Aucune donnée liée à l’élève effacé");
        wellFormed(avis);
        data.putNull("teacherId");
        assertEquals(List.of(), NotificationFeed.avis(event("identity.minor_deleted_without_follower", AWA, data),
                Contacts.NONE, LOOKUP), "Élève autonome : personne à prévenir");
    }

    private static ObjectNode check() {
        return JSON.createObjectNode().put("checkId", UUID.randomUUID().toString()).put("followerId", CLAIRE.toString());
    }

    @Test
    void laDécisionSurUnePièceEstAnnoncéeAuSuiveurSansLeMotif() {
        List<Avis> verified = NotificationFeed.avis(event("identity.identity_check_verified", null, check()),
                Contacts.NONE, LOOKUP);
        assertEquals(1, verified.size());
        assertEquals(CLAIRE, verified.get(0).recipientId());
        assertEquals("account_identity_verified", verified.get(0).kind());
        assertEquals("Votre identité est vérifiée", verified.get(0).title());
        assertEquals("/espace/profil?onglet=identite", verified.get(0).link());
        assertNull(verified.get(0).learnerId());
        List<Avis> refused = NotificationFeed.avis(event("identity.identity_check_refused", null,
                check().put("reason", "Photo floue")), Contacts.NONE, LOOKUP);
        assertEquals("account_identity_refused", refused.get(0).kind());
        assertFalse(refused.get(0).body().contains("Photo floue"), "Le motif se lit dans l’espace");
        List<Avis> expired = NotificationFeed.avis(event("identity.identity_check_expired", null, check()),
                Contacts.NONE, LOOKUP);
        assertEquals("account_identity_expired", expired.get(0).kind());
        wellFormed(verified);
        wellFormed(refused);
        wellFormed(expired);

        assertEquals(List.of(), NotificationFeed.avis(event("identity.identity_check_withdrawn", null, check()),
                Contacts.NONE, LOOKUP), "Retrait par le suiveur : aucun avis");
        assertEquals(List.of(), NotificationFeed.avis(event("identity.identity_document_submitted", null, check()),
                Contacts.NONE, LOOKUP), "Dépôt : la cloche « À traiter » suffit");
        assertEquals(List.of(), NotificationFeed.avis(event("identity.identity_check_verified", null,
                check().put("actorId", CLAIRE.toString())), Contacts.NONE, LOOKUP), "Jamais à l’auteur");
        assertEquals(List.of(), NotificationFeed.avis(event("identity.identity_check_verified", null,
                JSON.createObjectNode()), Contacts.NONE, LOOKUP), "Sans suiveur : rien");
    }

    @Test
    void leJournalGardeLesDécisionsHumainesSeulement() {
        ObjectNode data = check();
        assertFalse(JournalRules.recorded("identity.minor_follower_reminder", ADMIN, AWA, reminder(WEBER)));
        assertFalse(JournalRules.recorded("identity.minor_deleted_without_follower", ADMIN, AWA, data));
        assertFalse(JournalRules.recorded("identity.identity_check_expired", ADMIN, null, data));
        assertTrue(JournalRules.recorded("identity.identity_check_verified", ADMIN, null, data));
        assertTrue(JournalRules.recorded("identity.identity_document_submitted", CLAIRE, null, data));
        assertEquals("a vérifié une pièce d’identité",
                JournalRules.summary("identity.identity_check_verified", data, ADMIN, CLAIRE));
        assertEquals("a refusé une pièce d’identité",
                JournalRules.summary("identity.identity_check_refused", data, ADMIN, CLAIRE));
        assertEquals("a envoyé une pièce d’identité",
                JournalRules.summary("identity.identity_document_submitted", data, CLAIRE, CLAIRE));
        assertEquals("a retiré sa pièce d’identité",
                JournalRules.summary("identity.identity_check_withdrawn", data, CLAIRE, CLAIRE));
        UUID checkId = UUID.fromString(data.path("checkId").asText());
        assertEquals(CLAIRE, JournalRules.target("identity.identity_check_verified", data, null, checkId),
                "Le compte concerné est le suiveur, pas la vérification");
    }
}
