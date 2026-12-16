package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.common.Actor;

/**
 * Double garde de l'état d'accès (§2.1) : un compte en attente de validation ou dont la suppression est programmée
 * n'obtient que les routes permises (currentAnyAccess) ; toutes les autres routes d'Identités répondent 403
 * ACCOUNT_RESTRICTED avec l'état. /v1/me répond 200 avec access ; un compte désactivé ou supprimé reste refusé.
 */
class AccessGuardTest {
    private static final OffsetDateTime SUBMITTED = OffsetDateTime.parse("2026-12-08T09:30:00Z");
    private static final String TERMS = "2026-12";
    private final ObjectMapper json = new ObjectMapper();

    /** Appelant fixe, sans secret ni en-tête : la passerelle et le secret interne ne sont pas en jeu ici. */
    static final class FixedActor extends Actor {
        private final UUID id;

        FixedActor(UUID id) {
            this.id = id;
        }

        @Override public UUID id() { return id; }
        @Override public String email() { return ""; }
        @Override public boolean emailVerified() { return false; }
        @Override public String token() { return ""; }
        @Override public String requestId() { return ""; }
    }

    private static IdentityStore store(Account account) {
        return new IdentityStore() {
            @Override Account findAccount(UUID id) { return account != null && account.id().equals(id) ? account : null; }
            @Override void touch(UUID id) { }
            @Override void recordEmail(UUID id, String email) { }
            @Override OffsetDateTime signupSubmittedAt(UUID userId) { return SUBMITTED; }
            @Override IdentityResource.TeacherProfile teacherProfile(UUID teacherId) { return null; }
            @Override AdSettings adSettings() { return AdSettings.DEFAULT; }
            @Override AnalyticsConsent analyticsConsent(UUID id) { return new AnalyticsConsent(false, null); }
        };
    }

    private static Accounts accounts(Account account) {
        Accounts accounts = new Accounts();
        accounts.actor = new FixedActor(account.id());
        accounts.store = store(account);
        accounts.invitations = new InvitationStore();
        return accounts;
    }

    private static Account account(String role, String status, Account.OpenDeletion deletion) {
        return new Account(UUID.randomUUID(), "Léa Martin", role, null, status, OffsetDateTime.now(), Set.of(), "de",
                "lea@example.org", "", null, null, deletion);
    }

    private static Account.OpenDeletion deletion(String status, String requestedBy) {
        return new Account.OpenDeletion(UUID.randomUUID(), status, SUBMITTED.plusDays(14), requestedBy);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> refusal(Runnable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action::run);
        assertEquals(403, error.getResponse().getStatus());
        return (Map<String, Object>) error.getResponse().getEntity();
    }

    @Test
    void uneInscriptionEnAttenteNObtientQueLesRoutesPermises() {
        Account pending = account("learner", "pending", null);
        Accounts accounts = accounts(pending);
        Map<String, Object> body = refusal(accounts::current);
        assertEquals("ACCOUNT_RESTRICTED", body.get("code"));
        assertEquals("pending_approval", body.get("state"));
        assertTrue(body.get("message").toString().length() > 10);
        assertSame(pending, accounts.currentAnyAccess());
        assertEquals("ACCOUNT_RESTRICTED", refusal(accounts::requireAdmin).get("code"));
    }

    @Test
    void uneSuppressionProgrammeeRestreintLAcces() {
        Account scheduled = account("teacher", "active", deletion("scheduled", "self"));
        Accounts accounts = accounts(scheduled);
        assertEquals("deletion_scheduled", refusal(accounts::current).get("state"));
        assertSame(scheduled, accounts.currentAnyAccess());
    }

    @Test
    void unCompteOuvertPasseEtUnCompteDesactiveOuSupprimeResteRefuse() {
        Account open = account("learner", "active", null);
        assertSame(open, accounts(open).current());
        assertEquals("FORBIDDEN", refusal(accounts(account("learner", "disabled", null))::currentAnyAccess).get("code"));
        assertEquals("FORBIDDEN", refusal(accounts(account("learner", "erased", null))::currentAnyAccess).get("code"));
    }

    private IdentityResource resource(Account account) {
        IdentityResource resource = new IdentityResource();
        resource.accounts = accounts(account);
        resource.store = store(account);
        resource.json = json;
        resource.termsVersion = TERMS;
        return resource;
    }

    @Test
    void meRendLEtatDAccesDansLesTroisCas() {
        JsonNode open = json.valueToTree(resource(account("learner", "active", null)).me());
        assertEquals("open", open.path("access").path("state").asText());
        assertFalse(open.path("access").has("signup"));
        assertFalse(open.path("access").has("deletion"));

        JsonNode pending = json.valueToTree(resource(account("teacher", "pending", null)).me());
        assertEquals("pending_approval", pending.path("access").path("state").asText());
        assertEquals("teacher", pending.path("access").path("signup").path("role").asText());
        assertEquals(SUBMITTED.toString(), pending.path("access").path("signup").path("submittedAt").asText());
        assertFalse(pending.path("access").has("deletion"));

        JsonNode self = json.valueToTree(resource(account("learner", "active", deletion("scheduled", "self"))).me());
        assertEquals("deletion_scheduled", self.path("access").path("state").asText());
        assertEquals("self", self.path("access").path("deletion").path("requestedBy").asText());
        assertTrue(self.path("access").path("deletion").path("cancellable").asBoolean());
        assertEquals(SUBMITTED.plusDays(14).toString(), self.path("access").path("deletion").path("scheduledFor").asText());

        JsonNode admin = json.valueToTree(resource(account("learner", "active", deletion("scheduled", "admin"))).me());
        assertFalse(admin.path("access").path("deletion").path("cancellable").asBoolean());
    }

    @Test
    void lesTextesAAccepterNeRestreignentPasLAcces() {
        Account legacy = account("teacher", "active", null);
        assertSame(legacy, accounts(legacy).current());
        JsonNode profile = json.valueToTree(resource(legacy).me());
        assertEquals("open", profile.path("access").path("state").asText());
        assertTrue(profile.path("termsPending").asBoolean());

        Account accepted = new Account(legacy.id(), legacy.displayName(), "teacher", null, "active", OffsetDateTime.now(),
                Set.of(), null, legacy.email(), "", null, null, null, Set.of("terms:" + TERMS, "privacy:" + TERMS));
        assertFalse(json.valueToTree(resource(accepted).me()).path("termsPending").asBoolean());
        // Inscription en attente : pas de fenêtre des textes (déjà acceptés à la demande, écran d'attente).
        assertFalse(json.valueToTree(resource(account("learner", "pending", null)).me()).path("termsPending").asBoolean());
    }

    @Test
    void lAcceptationDesTextesEstEnregistreeDansLaVersionCourante() {
        Account legacy = account("learner", "active", null);
        java.util.List<String> recorded = new java.util.ArrayList<>();
        IdentityResource resource = resource(legacy);
        resource.store = new IdentityStore() {
            @Override Account findAccount(UUID id) { return legacy; }
            @Override void touch(UUID id) { }
            @Override AdSettings adSettings() { return AdSettings.DEFAULT; }
            @Override AnalyticsConsent analyticsConsent(UUID id) { return new AnalyticsConsent(false, null); }
            @Override int acceptTerms(UUID userId, String version) {
                recorded.add(userId + "/" + version);
                return 2;
            }
        };
        resource.accounts.store = resource.store;
        assertEquals(Map.of("termsPending", false),
                resource.acceptTerms(new IdentityResource.TermsAcceptance(TERMS, TERMS)));
        assertEquals(java.util.List.of(legacy.id() + "/" + TERMS), recorded);
        WebApplicationException old = assertThrows(WebApplicationException.class,
                () -> resource.acceptTerms(new IdentityResource.TermsAcceptance("2026-06", TERMS)));
        assertEquals(400, old.getResponse().getStatus());
        assertEquals(400, assertThrows(WebApplicationException.class, () -> resource.acceptTerms(null))
                .getResponse().getStatus());
        assertEquals(1, recorded.size());

        // Compte restreint : la route n'est pas permise (la passerelle la refuse aussi).
        IdentityResource pending = resource(account("learner", "pending", null));
        assertEquals("ACCOUNT_RESTRICTED", refusal(() -> pending.acceptTerms(
                new IdentityResource.TermsAcceptance(TERMS, TERMS))).get("code"));
    }

    @Test
    void meServLeMarquageTesteurEtCompteDeTest() {
        JsonNode real = json.valueToTree(resource(account("learner", "active", null)).me());
        assertFalse(real.path("tester").asBoolean(true));
        assertFalse(real.path("testAccount").asBoolean(true));
        Account tester = new Account(UUID.randomUUID(), "Léa Martin", "teacher", null, "active", OffsetDateTime.now(),
                Set.of(), null, "lea@example.org", "", null, null, null, Set.of(), true, true);
        JsonNode profile = json.valueToTree(resource(tester).me());
        assertTrue(profile.path("tester").asBoolean());
        assertTrue(profile.path("testAccount").asBoolean());
    }

    @Test
    void lAnnulationRendLEtatOuvert() {
        Account scheduled = account("learner", "active", deletion("scheduled", "self"));
        assertEquals("deletion_scheduled", AccountRules.accessState(scheduled));
        Account cancelled = new Account(scheduled.id(), scheduled.displayName(), scheduled.role(), null, "active", null,
                Set.of(), "de", scheduled.email(), "", null, null, null);
        assertEquals("open", AccountRules.accessState(cancelled));
        assertNull(json.valueToTree(resource(cancelled).me()).path("access").get("deletion"));
    }
}
