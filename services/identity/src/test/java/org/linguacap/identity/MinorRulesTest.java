package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

/**
 * Mineurs et pièces d'identité des suiveurs (EVO-102) : jours du compte à rebours en jours civils de Paris (heure
 * d'été comprise), rappels, échéance passée, alerte de l'administration, règles des pièces, droit identities.verify,
 * courriels et effacement des fichiers limité à l'espace privé des pièces.
 */
class MinorRulesTest {
    private static final String APP = "https://linguacap.example.org";

    private static Account account(String role, String rank, Map<String, Boolean> overrides) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, "active", null, Set.of(),
                "learner".equals(role) ? "de" : null, role + "@example.org", "", null, null, null, Set.of(), false,
                false, rank, overrides);
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static OffsetDateTime at(String instant) {
        return OffsetDateTime.parse(instant);
    }

    @Test
    void lesJoursSeComptentEnJoursCivilsDeParis() {
        // Échéance le 15 janvier : J0 = 16 décembre (heure de Paris).
        OffsetDateTime deadline = at("2027-01-15T10:00:00Z");
        assertEquals(0, MinorRules.day(deadline, at("2026-12-16T10:00:00Z")));
        assertEquals(7, MinorRules.day(deadline, at("2026-12-23T08:00:00Z")));
        // 23 h 30 UTC le 22 décembre : déjà le 23 à Paris, donc J+7.
        assertEquals(7, MinorRules.day(deadline, at("2026-12-22T23:30:00Z")));
        assertEquals(6, MinorRules.day(deadline, at("2026-12-22T22:30:00Z")));
        assertEquals(23, MinorRules.daysLeft(deadline, at("2026-12-23T08:00:00Z")));
        assertEquals(0, MinorRules.daysLeft(deadline, at("2027-01-15T09:00:00Z")));
        assertEquals(0, MinorRules.daysLeft(deadline, at("2027-01-20T09:00:00Z")), "jamais négatif");

        // Passage à l'heure d'été le 28 mars 2027 : J0 = 11 mars, et le 4 avril à 0 h 30 à Paris est J+24.
        OffsetDateTime spring = at("2027-04-10T10:00:00Z");
        assertEquals(24, MinorRules.day(spring, at("2027-04-03T22:30:00Z")));
        assertEquals(6, MinorRules.daysLeft(spring, at("2027-04-03T22:30:00Z")));
    }

    @Test
    void lesRappelsTombentAuxJoursDecides() {
        List<Integer> days = new ArrayList<>();
        for (int day = 0; day <= 31; day++) {
            if (MinorRules.reminderDay(day)) days.add(day);
        }
        assertEquals(List.of(7, 14, 21, 23, 24, 25, 26, 27, 28, 29), days);
    }

    @Test
    void echeancePasseeEtAlerteDeLAdministration() {
        OffsetDateTime now = at("2027-01-10T12:00:00Z");
        assertFalse(MinorRules.due(null, now));
        assertFalse(MinorRules.due(now.plusSeconds(1), now));
        assertTrue(MinorRules.due(now, now));
        assertTrue(MinorRules.due(now.minusDays(2), now));

        assertFalse(MinorRules.urgent(null, now));
        assertFalse(MinorRules.urgent(now.plusDays(7), now), "7 jours pile : pas encore");
        assertTrue(MinorRules.urgent(now.plusDays(7).minusMinutes(1), now));
        assertTrue(MinorRules.urgent(now.minusDays(1), now));

        MinorStore.Minor none = new MinorStore.Minor(null, true);
        assertNull(none.view(now).deadline());
        assertNull(none.view(now).daysLeft());
        IdentityCheckResource.MinorStatus waiting = new MinorStore.Minor(now.plusDays(3), false).view(now);
        assertEquals(3, waiting.daysLeft());
        assertFalse(waiting.followerAccepted());
    }

    @Test
    void filtreEtMotifDesPieces() {
        assertEquals("pending", MinorRules.checkStatusFilter(null));
        assertEquals("pending", MinorRules.checkStatusFilter(" "));
        assertEquals("all", MinorRules.checkStatusFilter("all"));
        assertEquals("refused", MinorRules.checkStatusFilter("refused"));
        assertEquals(400, status(() -> MinorRules.checkStatusFilter("autre")));

        assertEquals("Photo floue.", MinorRules.refusalReason("  Photo floue.  "));
        assertEquals(400, status(() -> MinorRules.refusalReason(null)));
        assertEquals(400, status(() -> MinorRules.refusalReason("   ")));
        assertEquals(500, MinorRules.refusalReason("a".repeat(500)).length());
        assertEquals(400, status(() -> MinorRules.refusalReason("a".repeat(501))));
    }

    @Test
    void seulUnSuiveurSansPieceEnCoursEnvoieUnePiece() {
        Account follower = account("follower", null, Map.of());
        MinorRules.checkSubmission(follower, false, false);
        assertEquals(409, status(() -> MinorRules.checkSubmission(follower, true, false)));
        assertEquals(409, status(() -> MinorRules.checkSubmission(follower, false, true)));
        for (String role : List.of("learner", "teacher", "admin", "staff")) {
            assertEquals(403, status(() -> MinorRules.checkSubmission(account(role, null, Map.of()), false, false)));
        }
    }

    @Test
    void leSupraNApparaitPasCommeAuteurDUneDecision() {
        assertEquals("L’équipe LinguaKlar", MinorRules.deciderName("Michel", AdminRights.SUPER));
        assertEquals("Anna", MinorRules.deciderName("Anna", AdminRights.CHIEF));
        assertEquals("Paul", MinorRules.deciderName("Paul", null));
    }

    @Test
    void lePieceEnAttenteExpireASonEcheance() {
        OffsetDateTime now = at("2027-01-10T12:00:00Z");
        IdentityCheckStore.Check late = check("pending", now.minusDays(31), now.minusDays(1), now);
        assertEquals("expired", late.liveStatus());
        assertFalse(new IdentityCheckStore.State(late, null).pending());
        IdentityCheckStore.Check fresh = check("pending", now.minusDays(1), now.plusDays(29), now);
        assertEquals("pending", fresh.liveStatus());
        assertTrue(new IdentityCheckStore.State(fresh, null).pending());
        IdentityCheckStore.Check verified = check("verified", now.minusDays(40), now.minusDays(10), now);
        assertEquals("verified", verified.liveStatus());
        IdentityCheckResource.IdentityCheckState state = new IdentityCheckStore.State(verified, now.minusDays(35)).view();
        assertTrue(state.verified());
        assertEquals("verified", state.check().status());
        assertFalse(new IdentityCheckStore.State(null, null).view().verified());
    }

    private static IdentityCheckStore.Check check(String status, OffsetDateTime submitted, OffsetDateTime expires,
                                                  OffsetDateTime checkedAt) {
        return new IdentityCheckStore.Check(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "image/png",
                status, submitted, expires, null, null, null, "Parent", "active", null, checkedAt);
    }

    @Test
    void leDroitDeVerifierEstDelegable() {
        assertTrue(AdminRights.ALL.contains(AdminRights.IDENTITIES_VERIFY));
        assertFalse(AdminRights.can(account("admin", null, Map.of()), AdminRights.IDENTITIES_VERIFY));
        assertTrue(AdminRights.can(account("admin", AdminRights.CHIEF, Map.of()), AdminRights.IDENTITIES_VERIFY));
        assertTrue(AdminRights.can(account("admin", AdminRights.SUPER, Map.of()), AdminRights.IDENTITIES_VERIFY));
        assertTrue(AdminRights.can(account("admin", null, Map.of(AdminRights.IDENTITIES_VERIFY, true)),
                AdminRights.IDENTITIES_VERIFY));
        assertFalse(AdminRights.can(account("follower", null, Map.of(AdminRights.IDENTITIES_VERIFY, true)),
                AdminRights.IDENTITIES_VERIFY));
    }

    @Test
    void lesRappelsParCourriel() {
        Mailer.Message learner = Mailer.compose(Mailer.Kind.MINOR_REMINDER, Map.of("deadline", "15 janvier 2027"), APP);
        assertEquals("Votre compte LinguaKlar a besoin d’un suiveur", learner.subject());
        assertTrue(learner.text().contains("d’ici le 15 janvier 2027"));
        assertTrue(learner.text().contains(APP + "/espace"));
        Mailer.Message teacher = Mailer.compose(Mailer.Kind.MINOR_REMINDER_TEACHER, Map.of("deadline", "15 janvier 2027"), APP);
        assertEquals("Un de vos élèves n’a pas encore de suiveur", teacher.subject());
        assertTrue(teacher.text().contains("d’ici le 15 janvier 2027"));
        Mailer.Message parent = Mailer.compose(Mailer.Kind.FOLLOWER_REMINDER,
                Map.of("link", "https://projet.supabase.co/auth/v1/verify?token=abc", "deadline", "15 janvier 2027"), APP);
        assertEquals("Rappel : un élève attend votre accord sur LinguaKlar", parent.subject());
        assertTrue(parent.text().contains("https://projet.supabase.co/auth/v1/verify?token=abc"));
        Mailer.Message undated = Mailer.compose(Mailer.Kind.MINOR_REMINDER, Map.of(), APP);
        assertTrue(undated.text().contains("à l’échéance"));
        for (Mailer.Message message : List.of(learner, teacher, parent, undated)) {
            assertTrue(message.text().startsWith("Bonjour,\n\n"));
            assertFalse(message.text().contains("@example.org"));
        }
    }

    /** Faux Supabase : retient les objets qu'on lui demande d'effacer. */
    static final class ErasingSupabase extends SupabaseInvites {
        final List<String> buckets = new ArrayList<>();
        final List<List<String>> paths = new ArrayList<>();

        @Override int deleteObjects(String bucket, List<String> objects) {
            buckets.add(bucket);
            paths.add(List.copyOf(objects));
            return objects.size();
        }
    }

    @Test
    void seulsLesFichiersDeLEspacePriveDesPiecesSontEffaces() {
        ErasingSupabase supabase = new ErasingSupabase();
        UUID good = UUID.randomUUID();
        String path = "0123456789abcdef0123456789abcdef.pdf";
        List<UUID> erased = IdentityCheckResource.erase(supabase, List.of(
                new IdentityDocuments.Stored(good, IdentityDocuments.BUCKET, path),
                new IdentityDocuments.Stored(UUID.randomUUID(), "linguacap-media", "0123456789abcdef0123456789abcdef.png"),
                new IdentityDocuments.Stored(UUID.randomUUID(), IdentityDocuments.BUCKET, "../autre/dossier.pdf")));
        assertEquals(List.of(good), erased);
        assertEquals(List.of(IdentityDocuments.BUCKET), supabase.buckets);
        assertEquals(List.of(List.of(path)), supabase.paths);

        assertEquals(List.of(), IdentityCheckResource.erase(supabase, List.of()));
        assertEquals(1, supabase.buckets.size(), "aucun appel sans fichier à effacer");
        assertTrue(Erasure.BUCKETS.contains(IdentityDocuments.BUCKET));
    }
}
