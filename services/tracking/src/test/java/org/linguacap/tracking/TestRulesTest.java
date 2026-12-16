package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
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
import org.linguacap.tracking.KpiRules.Activity;
import org.linguacap.tracking.KpiRules.Attempt;
import org.linguacap.tracking.KpiRules.Filters;
import org.linguacap.tracking.KpiRules.Goal;
import org.linguacap.tracking.KpiRules.Invitation;
import org.linguacap.tracking.KpiRules.Relance;
import org.linguacap.tracking.KpiRules.Session;

/**
 * Recette des testeurs (EVO-058) : accès (testeur, administration), verdicts, avis sur les modules, formes servies,
 * comptes de test lus chez Identités et écartés des indicateurs.
 */
class TestRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID TESTER = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final UUID VERSION = UUID.fromString("b1000000-0000-4000-8000-0000000000a1");

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    // --- Accès ------------------------------------------------------------------------------------------------------

    @Test
    void lEspaceTestsEstRéservéAuxTesteursEtLaSynthèseÀLAdministration() {
        assertEquals(403, status(() -> TestRules.requireTester(false)));
        TestRules.requireTester(true);
        TestRules.requireAdmin("admin");
        for (String role : List.of("staff", "teacher", "learner", "follower", "")) {
            assertEquals(403, status(() -> TestRules.requireAdmin(role)), role);
        }
    }

    // --- Verdicts -----------------------------------------------------------------------------------------------------

    @Test
    void unVerdictEstOkOuKoEtKoExigeCeQuiNeVaPas() {
        assertEquals("ok", TestRules.verdict("ok"));
        assertEquals("ko", TestRules.verdict("ko"));
        assertEquals(400, status(() -> TestRules.verdict("retest")), "« À retester » est posé par l’administration");
        assertEquals(400, status(() -> TestRules.verdict(null)));
        assertEquals(400, status(() -> TestRules.failure(null)), "ko sans texte : 400");
        assertEquals(400, status(() -> TestRules.failure("   ")));
        assertEquals(400, status(() -> TestRules.failure("x".repeat(1001))));
        assertEquals("Le bouton ne répond pas.", TestRules.failure("  Le bouton ne répond pas. "));
        assertEquals(400, status(() -> TestRules.idea("")));
        assertEquals("Ajouter un filtre par niveau.", TestRules.idea("Ajouter un filtre par niveau."));
    }

    // --- Avis sur les modules -----------------------------------------------------------------------------------------

    @Test
    void lIdentifiantDUnModuleSuitLaFormeSlug() {
        assertEquals("a1-hallo", TestRules.moduleId("a1-hallo"));
        assertEquals("a".repeat(80), TestRules.moduleId("a".repeat(80)));
        for (String invalid : new String[] {null, "", "A1-hallo", "a1--hallo", "-a1", "a1-", "a1_hallo", "a".repeat(81)}) {
            assertEquals(400, status(() -> TestRules.moduleId(invalid)), String.valueOf(invalid));
        }
        assertNull(TestRules.moduleFilter(null));
        assertNull(TestRules.moduleFilter(" "));
        assertEquals(400, status(() -> TestRules.moduleFilter("A1")));
    }

    @Test
    void unAvisSurUnModuleEstContrôléEtSesTextesFacultatifsSontVides() {
        TestStore.NewReview review = TestRules.review(TESTER, "learner", "a1-hallo", " Hallo ! ", "A1", "de",
                VERSION.toString(), 4, null, "  ");
        assertEquals("Hallo !", review.moduleTitle());
        assertEquals("A1", review.levelCode());
        assertEquals("de", review.languageId());
        assertEquals(VERSION, review.trackVersionId());
        assertEquals(4, review.rating());
        assertEquals("", review.opinion(), "Avis absent : vide");
        assertEquals("", review.improvements());
        TestStore.NewReview bare = TestRules.review(TESTER, "learner", "a1-hallo", "Hallo", null, "", null, 1,
                "Clair.", "Plus d’audio.");
        assertNull(bare.levelCode());
        assertNull(bare.languageId());
        assertNull(bare.trackVersionId());
        assertEquals("Plus d’audio.", bare.improvements());
        assertEquals(400, status(() -> TestRules.review(TESTER, "learner", "a1-hallo", " ", null, null, null, 3, null, null)));
        assertEquals(400, status(() -> TestRules.review(TESTER, "learner", "a1-hallo", "x".repeat(161), null, null, null,
                3, null, null)));
        for (Integer rating : new Integer[] {null, 0, 6, -1}) {
            assertEquals(400, status(() -> TestRules.review(TESTER, "learner", "a1-hallo", "Hallo", null, null, null,
                    rating, null, null)), String.valueOf(rating));
        }
        assertEquals(400, status(() -> TestRules.review(TESTER, "learner", "a1-hallo", "Hallo", "D1", null, null, 3, null,
                null)));
        assertEquals(400, status(() -> TestRules.review(TESTER, "learner", "a1-hallo", "Hallo", null, "deu", null, 3, null,
                null)));
        assertEquals(400, status(() -> TestRules.review(TESTER, "learner", "a1-hallo", "Hallo", null, null, "v3", 3, null,
                null)));
        assertEquals(400, status(() -> TestRules.review(TESTER, "learner", "a1-hallo", "Hallo", null, null, null, 3,
                "x".repeat(2001), null)));
        assertEquals(400, status(() -> TestRules.review(TESTER, "learner", "a1-hallo", "Hallo", null, null, null, 3, null,
                "x".repeat(2001))));
    }

    @Test
    void laMoyenneDesNotesGardeUnChiffreAprèsLaVirgule() {
        assertEquals(3.7, TestRules.average(11.0 / 3));
        assertEquals(4.5, TestRules.average(4.5));
        assertEquals(1.0, TestRules.average(1.0));
    }

    // --- Formes servies -----------------------------------------------------------------------------------------------

    @Test
    void unAvisServiPorteChaqueChampDuContratEtLeTesteurNeSeVoitPasCité() {
        OffsetDateTime at = OffsetDateTime.parse("2026-12-12T09:30:00+01:00");
        TestStore.ReviewRow row = new TestStore.ReviewRow(UUID.randomUUID(), TESTER, "learner", "a1-hallo", "Hallo",
                "A1", null, null, 5, "Très clair.", "", at, at, null);
        TestResource.ModuleReview own = TestResource.review(row, null);
        assertNull(own.reviewer(), "Testeur : reviewer null");
        assertEquals("2026-12-12T08:30:00Z", own.createdAt());
        JsonNode served = JSON.valueToTree(own);
        for (String field : List.of("id", "moduleId", "moduleTitle", "levelCode", "languageId", "trackVersionId", "rating",
                "opinion", "improvements", "createdAt", "updatedAt", "handledAt", "reviewer")) {
            assertTrue(served.has(field), field);
        }
        assertTrue(served.path("handledAt").isNull(), "À lire");
        Map<UUID, ExchangeStore.Person> people = Map.of(TESTER, new ExchangeStore.Person(TESTER, "Awa Diallo", "learner",
                null));
        ReportResource.PersonView reviewer = TestResource.review(row, people).reviewer();
        assertEquals("Awa Diallo", reviewer.name());
        assertEquals("learner", reviewer.role());
        assertEquals(ReportRules.DELETED_ACCOUNT, TestResource.review(row, Map.of()).reviewer().name(),
                "Élève inconnu de tracking.people");
    }

    @Test
    void unVerdictOkNeCréeAucunRetour() {
        TestResource.TestResult result = TestResource.result(new TestStore.ResultRow("learner.seances.demarrer", "ok",
                OffsetDateTime.parse("2026-12-12T10:00:00Z")));
        JsonNode served = JSON.valueToTree(new TestResource.ResultResponse(result, null));
        assertEquals("learner.seances.demarrer", served.path("result").path("featureId").asText());
        assertEquals("ok", served.path("result").path("verdict").asText());
        assertEquals("2026-12-12T10:00:00Z", served.path("result").path("updatedAt").asText());
        assertTrue(served.has("report") && served.path("report").isNull(), "report : null pour ok");
    }

    @Test
    void laSynthèseEtLaClocheSontServiesSousLesNomsDuContrat() {
        JsonNode overview = JSON.valueToTree(new TestResource.Overview(
                List.of(new TestResource.FeatureSummary("learner.seances.demarrer", 2, 1, 0, 1, 0, null)),
                List.of(new TestResource.TesterSummary(TESTER, "learner", 2, 1, 0, 0, 1, "2026-12-12T10:00:00Z")),
                List.of(new TestResource.ModuleSummary("a1-hallo", "Hallo", "A1", 2, 4.5, 1)),
                new TestResource.TodoCounts(1, 1)));
        assertEquals(List.of("featureId", "ok", "ko", "retest", "feedbackOpen", "ideasOpen", "lastAt"),
                fields(overview.path("features").get(0)));
        assertEquals(List.of("testerId", "role", "ok", "ko", "retest", "ideas", "reviews", "lastActivityAt"),
                fields(overview.path("testers").get(0)));
        assertEquals(List.of("moduleId", "moduleTitle", "levelCode", "reviews", "average", "unhandled"),
                fields(overview.path("modules").get(0)));
        assertEquals(List.of("feedback", "reviews"), fields(overview.path("todo")));
    }

    private static List<String> fields(JsonNode node) {
        List<String> names = new java.util.ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    // --- Comptes de test (Identités) et indicateurs -------------------------------------------------------------------

    @Test
    void lesComptesDeTestSontLusDansLaRéponseDIdentités() throws Exception {
        UUID one = UUID.fromString("11111111-2222-4333-8444-555555555555");
        Set<UUID> ids = TestAccountClient.parse(200, JSON.readTree("{\"ids\":[\"" + one + "\",\"x\",3]}"));
        assertEquals(Set.of(one), ids, "Identifiants illisibles ignorés");
        assertEquals(Set.of(), TestAccountClient.parse(200, JSON.readTree("{\"ids\":[]}")));
        assertNull(TestAccountClient.parse(404, null), "Identités antérieur : sans exclusion");
        assertNull(TestAccountClient.parse(403, JSON.readTree("{\"ids\":[]}")));
        assertNull(TestAccountClient.parse(200, JSON.readTree("{}")), "Forme inconnue : sans exclusion");
    }

    @Test
    void lesComptesSansAccordSortentDesIndicateursSansDevenirDesComptesDeTest() throws Exception {
        UUID test = UUID.fromString("11111111-2222-4333-8444-555555555555");
        UUID noConsent = UUID.fromString("66666666-7777-4888-8999-000000000000");
        TestAccountClient.Excluded lists = TestAccountClient.parseLists(200,
                JSON.readTree("{\"ids\":[\"" + test + "\"],\"withoutConsent\":[\"" + noConsent + "\",\"x\"]}"));
        assertEquals(Set.of(test), lists.tests(), "Marqués « compte de test » : les comptes de test seuls");
        assertEquals(Set.of(test, noConsent), lists.all(), "Écartés des indicateurs : test et sans accord");
        assertEquals(Set.of(test, noConsent), TestAccountClient.parse(200,
                JSON.readTree("{\"ids\":[\"" + test + "\"],\"withoutConsent\":[\"" + noConsent + "\"]}")));
    }

    private static OffsetDateTime at(String local) {
        return java.time.LocalDateTime.parse(local).atZone(KpiRules.PARIS).toOffsetDateTime();
    }

    @Test
    void lesComptesDeTestSontÉcartésDeTousLesIndicateurs() {
        OffsetDateTime now = at("2026-12-20T12:00");
        Filters filters = new Filters(LocalDate.parse("2026-12-01"), LocalDate.parse("2026-12-20"), null, null, null, null);
        // L1 : vrai élève ; T1 : compte de test, avec les mêmes données.
        List<Invitation> real = List.of(new Invitation("inv1", at("2026-12-01T10:00"), "L1"));
        List<Goal> realGoals = List.of(new Goal("E1", "L1", "A0", "A1", "intensive", true, LocalDate.parse("2026-12-15")));
        List<Session> realSessions = List.of(new Session("E1", "L1", at("2026-12-06T20:00"), at("2026-12-06T18:00"), null));
        List<Activity> realActivity = List.of(new Activity("L1", at("2026-12-06T17:00")));
        List<Attempt> realAttempts = List.of(new Attempt("E1", "final", "graded", at("2026-12-10T10:00"), "validated",
                Map.of("lecture", 80)));
        List<Relance> realRelances = List.of(new Relance("L1", at("2026-12-08T10:00"), at("2026-12-09T08:00")));
        KpiRules.Dashboard expected = KpiRules.compute(filters, now, real, realGoals, realSessions, realActivity,
                realAttempts, realRelances);

        List<Invitation> invitations = List.of(real.get(0), new Invitation("inv9", at("2026-12-01T11:00"), "T1"));
        List<Goal> goals = List.of(realGoals.get(0),
                new Goal("E9", "T1", "A0", "A1", "intensive", true, LocalDate.parse("2026-12-15")));
        List<Session> sessions = List.of(realSessions.get(0),
                new Session("E9", "T1", at("2026-12-06T20:00"), null, null));
        List<Activity> activity = List.of(realActivity.get(0), new Activity("T1", at("2026-12-07T17:00")));
        List<Attempt> attempts = List.of(realAttempts.get(0), new Attempt("E9", "final", "submitted",
                at("2026-12-10T10:00"), null, null));
        List<Relance> relances = List.of(realRelances.get(0), new Relance("T1", at("2026-12-08T10:00"), null));
        KpiRules.Dashboard mixed = KpiRules.compute(filters, now, invitations, goals, sessions, activity, attempts,
                relances, Set.of());
        assertEquals(2, mixed.goals(), "Sans exclusion, le compte de test compte");
        KpiRules.Dashboard excluded = KpiRules.compute(filters, now, invitations, goals, sessions, activity, attempts,
                relances, Set.of("T1"));
        assertEquals(expected, excluded, "Mêmes indicateurs que sans le compte de test");
        assertEquals(1, excluded.activeLearnersTotal());
        assertEquals(0, excluded.goalsAwaitingGrading());
    }
}
