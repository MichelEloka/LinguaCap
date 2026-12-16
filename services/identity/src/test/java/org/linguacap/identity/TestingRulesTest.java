package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.identity.TeacherRequestRules.TeacherFacts;

/**
 * Testeurs et comptes de test (EVO-058) : marquage par l'administration, invitation d'un testeur (compte de test,
 * case de l'administration testeuse), annuaire masqué aux vrais comptes, demande de suivi vers un professeur de test,
 * route interne des comptes de test.
 */
class TestingRulesTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-12T10:00:00Z");
    private static final String BIO = "Professeure d’allemand depuis douze ans, j’accompagne des adultes vers le B2 "
            + "avec des séances courtes et régulières.";

    private static Account account(String role, String status, boolean tester, boolean testAccount) {
        return new Account(UUID.randomUUID(), "Compte " + role, role, null, status, null, Set.of(),
                "learner".equals(role) ? "de" : null, "compte@example.org", "", null, null, null, Set.of(), tester,
                testAccount);
    }

    private static TeacherFacts teacher(boolean testAccount) {
        return new TeacherFacts(UUID.randomUUID(), "Anna", null, BIO, "active", false, NOW.minusDays(30), true, "self",
                List.of("de"), List.of("A1", "A2", "B1"), 10, 48, 0, 0, null, null, NOW.minusDays(60), testAccount);
    }

    private static void assertRefused(int status, Executable rule) {
        var error = assertThrows(WebApplicationException.class, rule);
        assertEquals(status, error.getResponse().getStatus());
        assertTrue(((Map<?, ?>) error.getResponse().getEntity()).get("message").toString().length() > 5);
    }

    @Test
    void leMarquageAttendLesDeuxValeursEtRefuseUnCompteEffaceOuEnAttente() {
        Account admin = account("admin", "active", false, false);
        assertDoesNotThrow(() -> AccountRules.checkTestingChange(admin, true, false));
        assertDoesNotThrow(() -> AccountRules.checkTestingChange(account("learner", "disabled", false, false), true,
                true));
        assertRefused(400, () -> AccountRules.checkTestingChange(admin, null, false));
        assertRefused(400, () -> AccountRules.checkTestingChange(admin, true, null));
        assertRefused(409, () -> AccountRules.checkTestingChange(account("teacher", "erased", false, false), true,
                false));
        assertRefused(409, () -> AccountRules.checkTestingChange(account("learner", "pending", false, false), true,
                false));
    }

    @Test
    void lInvitationDUnTesteurCreeUnCompteDeTest() {
        // Un inviteur qui n'est pas testeur : jamais de compte de test, même s'il le demande.
        assertFalse(AccountRules.invitationTestAccount(false, "admin", null));
        assertFalse(AccountRules.invitationTestAccount(false, "admin", true));
        assertFalse(AccountRules.invitationTestAccount(false, "teacher", true));
        // L'administration testeuse : compte de test par défaut, vrai compte si elle décoche la case.
        assertTrue(AccountRules.invitationTestAccount(true, "admin", null));
        assertTrue(AccountRules.invitationTestAccount(true, "admin", true));
        assertFalse(AccountRules.invitationTestAccount(true, "admin", false));
        // Tout autre testeur : la case est ignorée, l'invitation suit son marquage.
        assertTrue(AccountRules.invitationTestAccount(true, "teacher", false));
        assertTrue(AccountRules.invitationTestAccount(true, "learner", false));
        assertTrue(AccountRules.invitationTestAccount(true, "learner", null));
    }

    @Test
    void seulsLesTesteursLesComptesDeTestEtLAdministrationVoientLesComptesDeTest() {
        assertFalse(account("learner", "active", false, false).seesTestAccounts());
        assertFalse(account("teacher", "active", false, false).seesTestAccounts());
        assertTrue(account("learner", "active", true, false).seesTestAccounts());
        assertTrue(account("learner", "active", false, true).seesTestAccounts());
        assertTrue(account("admin", "active", false, false).seesTestAccounts());
        // Les constructeurs historiques donnent un vrai compte.
        Account legacy = new Account(UUID.randomUUID(), "Léa", "learner", null, "active", null, Set.of(), "de");
        assertFalse(legacy.tester());
        assertFalse(legacy.testAccount());
        Account withEmail = account("learner", "active", true, true).withEmail("autre@example.org");
        assertTrue(withEmail.tester());
        assertTrue(withEmail.testAccount());
    }

    @Test
    void unProfesseurDeTestNeFigurePasDansLAnnuaireDUnVraiCompte() {
        TeacherFacts real = teacher(false);
        TeacherFacts test = teacher(true);
        LocalDate day = LocalDate.of(2026, 12, 12);
        UUID viewer = UUID.randomUUID();
        List<TeacherFacts> all = List.of(real, test);

        assertEquals(List.of(real), TeacherRequestRules.directory(all, "de", null, day, viewer, false));
        assertEquals(List.of(real), TeacherRequestRules.directory(all, "de", null, day, viewer));
        assertEquals(Set.of(real, test), Set.copyOf(TeacherRequestRules.directory(all, "de", null, day, viewer, true)));
        // La fiche reste complète : rien ne la masque pour ceux qui la voient.
        assertEquals(List.of(), TeacherRequestRules.reasons(test));
        assertTrue(TeacherRequestRules.card(test).testAccount());
        assertFalse(TeacherRequestRules.card(real).testAccount());
        assertFalse(TeacherRequestRules.card(new TeacherFacts(real.id(), "Anna", null, BIO, "active", false, NOW, true,
                "self", List.of("de"), List.of("A1"), null, 48, 0, 0, null, null, NOW)).testAccount());

        JsonNode card = new ObjectMapper().valueToTree(TeacherRequestRules.card(test));
        assertTrue(card.path("testAccount").asBoolean());
    }

    @Test
    void uneDemandeDUnVraiCompteVersUnProfesseurDeTestEstRefuseeCommeUnProfesseurNonListe() {
        TeacherFacts test = teacher(true);
        Account real = account("learner", "active", false, false);
        var refused = assertThrows(WebApplicationException.class,
                () -> TeacherRequestRules.checkCreate(real, false, 0, test, "de"));
        var unlisted = assertThrows(WebApplicationException.class,
                () -> TeacherRequestRules.checkCreate(real, false, 0, null, "de"));
        assertEquals(409, refused.getResponse().getStatus());
        assertEquals(unlisted.getResponse().getEntity(), refused.getResponse().getEntity());

        assertDoesNotThrow(() -> TeacherRequestRules.checkCreate(account("learner", "active", true, false), false, 0,
                test, "de"));
        assertDoesNotThrow(() -> TeacherRequestRules.checkCreate(account("learner", "active", false, true), false, 0,
                test, "de"));
        // Un compte de test peut demander un vrai professeur.
        assertDoesNotThrow(() -> TeacherRequestRules.checkCreate(account("learner", "active", true, true), false, 0,
                teacher(false), "de"));
    }

    @Test
    void laRouteInterneListeLesComptesDeTest() {
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        IdentityEvents events = new IdentityEvents();
        events.actor = new AccessGuardTest.FixedActor(UUID.randomUUID());
        events.store = new IdentityStore() {
            @Override List<UUID> testAccounts() { return List.of(first, second); }
            @Override List<UUID> withoutAnalyticsConsent() { return List.of(second); }
        };
        JsonNode body = new ObjectMapper().valueToTree(events.testAccounts());
        assertEquals(2, body.path("ids").size());
        assertEquals(first.toString(), body.path("ids").path(0).asText());
        assertEquals(List.of(second.toString()), List.of(body.path("withoutConsent").path(0).asText()));
        assertEquals(List.of("ids", "withoutConsent"), List.copyOf(iterable(body.fieldNames())));
    }

    @Test
    void leMarquageSansObjetEstRefuse() {
        AdminUserResource resource = new AdminUserResource();
        Account admin = account("admin", "active", false, false);
        resource.accounts = new Accounts() {
            @Override Account requireAdmin() { return admin; }
        };
        assertRefused(400, () -> resource.testing(UUID.randomUUID(), null));
    }

    private static <T> List<T> iterable(java.util.Iterator<T> iterator) {
        List<T> values = new java.util.ArrayList<>();
        iterator.forEachRemaining(values::add);
        return values;
    }
}
