package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.ReportStore.NewReport;
import org.linguacap.tracking.TestStore.ReviewRow;

/**
 * Recette des testeurs (EVO-058) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : verdicts, avis sur les modules (remplacés et remis à lire), « pris en compte »,
 * synthèse et cloche de l'administration, effacement et export. Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class TesterDatabaseTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static Connection open() throws SQLException {
        return DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"));
    }

    @FunctionalInterface
    private interface Work {
        void run(Connection connection) throws Exception;
    }

    private static void rolledBack(Work work) throws Exception {
        try (Connection connection = open()) {
            connection.setAutoCommit(false);
            try {
                work.run(connection);
            } finally {
                connection.rollback();
            }
        }
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static int count(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) query.setObject(index + 1, parameters[index]);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static String unique(String prefix) {
        return prefix + UUID.randomUUID().toString().substring(0, 8);
    }

    private static TestStore.NewReview review(UUID tester, String moduleId, int rating, String opinion) {
        return TestRules.review(tester, "learner", moduleId, "Hallo !", "A1", "de", null, rating, opinion,
                "Plus d’exemples.");
    }

    @Test
    void unAvisSurUnModuleEstRemplacéEtRemisÀLireÀChaqueEnvoi() throws Exception {
        rolledBack(connection -> {
            UUID tester = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            String moduleId = unique("a1-hallo-");
            int reviewsTodo = TestStore.todo(connection).reviews();
            ReviewRow first = TestStore.saveReview(connection, review(tester, moduleId, 3, "Clair."));
            assertNull(first.handledAt());
            assertEquals(3, first.rating());
            assertEquals("Plus d’exemples.", first.improvements());
            assertEquals(reviewsTodo + 1, TestStore.todo(connection).reviews(), "À lire par l’administration");

            ReviewRow handled = TestStore.handle(connection, first.id(), admin);
            assertNotNull(handled.handledAt());
            assertEquals(reviewsTodo, TestStore.todo(connection).reviews());
            assertEquals(handled.handledAt(), TestStore.handle(connection, first.id(), UUID.randomUUID()).handledAt(),
                    "Déjà pris en compte : inchangé");
            assertEquals(1, count(connection, "select count(*) from tracking.module_reviews where id = ? and handled_by = ?",
                    first.id(), admin));

            ReviewRow second = TestStore.saveReview(connection, review(tester, moduleId, 5, ""));
            assertEquals(first.id(), second.id(), "Un avis par testeur et par module");
            assertEquals(5, second.rating());
            assertEquals("", second.opinion());
            assertNull(second.handledAt(), "Modifié : remis à lire");
            assertEquals(0, count(connection, "select count(*) from tracking.module_reviews where id = ? and handled_by is not null",
                    first.id()));
            assertEquals(1, TestStore.reviews(connection, moduleId, 200).size());
            assertEquals(1, TestStore.reviewsOf(connection, tester).size());
            assertEquals(404, status(() -> TestStore.handle(connection, UUID.randomUUID(), admin)), "Avis inconnu");
        });
    }

    @Test
    void laSynthèseCompteLesVerdictsLesRetoursEtLesNotesDesModules() throws Exception {
        rolledBack(connection -> {
            UUID awa = UUID.randomUUID();
            UUID marc = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            String featureId = unique("learner.seances.f");
            String moduleId = unique("a1-hallo-");
            TestStore.verdict(connection, awa, "learner", featureId, TestStore.OK);
            TestStore.ko(connection, NewReport.feature(marc, "teacher", ReportRules.BUG, featureId, null, "{}",
                    "Rien ne se passe.", UUID.randomUUID()), now);
            ReportStore.create(connection, NewReport.feature(awa, "learner", ReportRules.IDEA, featureId, null, "{}",
                    "Un minuteur.", UUID.randomUUID()), now);
            TestStore.saveReview(connection, review(awa, moduleId, 4, "Bien."));
            TestStore.saveReview(connection, review(marc, moduleId, 5, "Très bien."));

            TestStore.Overview overview = TestStore.overview(connection);
            TestStore.FeatureLine feature = overview.features().stream()
                    .filter(line -> line.featureId().equals(featureId)).findFirst().orElseThrow();
            assertEquals(1, feature.ok());
            assertEquals(1, feature.ko());
            assertEquals(0, feature.retest());
            assertEquals(1, feature.feedbackOpen(), "Ne marche pas, nouveau");
            assertEquals(1, feature.ideasOpen());
            assertNotNull(feature.lastAt());
            TestStore.TesterLine awaLine = overview.testers().stream().filter(line -> line.testerId().equals(awa))
                    .findFirst().orElseThrow();
            assertEquals("learner", awaLine.role());
            assertEquals(1, awaLine.ok());
            assertEquals(1, awaLine.ideas());
            assertEquals(1, awaLine.reviews());
            TestStore.TesterLine marcLine = overview.testers().stream().filter(line -> line.testerId().equals(marc))
                    .findFirst().orElseThrow();
            assertEquals("teacher", marcLine.role());
            assertEquals(1, marcLine.ko());
            assertEquals(0, marcLine.ideas(), "Un retour « ne marche pas » n’est pas une idée");
            TestStore.ModuleLine module = overview.modules().stream().filter(line -> line.moduleId().equals(moduleId))
                    .findFirst().orElseThrow();
            assertEquals("Hallo !", module.moduleTitle());
            assertEquals("A1", module.levelCode());
            assertEquals(2, module.reviews());
            assertEquals(4.5, module.average());
            assertEquals(2, module.unhandled());
            assertTrue(overview.todo().feedback() >= 2 && overview.todo().reviews() >= 2);
        });
    }

    @Test
    void lEffacementSupprimeVerdictsEtAvisEtLExportLesServent() throws Exception {
        rolledBack(connection -> {
            UUID tester = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            UUID other = UUID.randomUUID();
            String featureId = unique("learner.seances.f");
            TestStore.ko(connection, NewReport.feature(tester, "learner", ReportRules.BUG, featureId, null, "{}",
                    "Rien ne se passe.", UUID.randomUUID()), OffsetDateTime.now());
            ReviewRow own = TestStore.saveReview(connection, review(tester, unique("a1-hallo-"), 2, "Trop long."));
            ReviewRow kept = TestStore.saveReview(connection, review(other, unique("a1-hallo-"), 4, "Bien."));
            TestStore.handle(connection, kept.id(), admin);

            JsonNode export = TrackingErasure.export(connection, JSON, tester);
            assertEquals(featureId, export.path("testResults").get(0).path("featureId").asText());
            assertEquals("ko", export.path("testResults").get(0).path("verdict").asText());
            assertEquals("Trop long.", export.path("moduleReviews").get(0).path("opinion").asText());
            assertEquals(featureId, export.path("reports").get(0).path("featureId").asText(), "Son retour de test");

            Map<String, Integer> counts = TrackingErasure.erase(connection, tester);
            assertEquals(1, counts.get("tracking.test_results"));
            assertEquals(1, counts.get("tracking.module_reviews"));
            assertEquals(0, count(connection, "select count(*) from tracking.module_reviews where id = ?", own.id()));
            assertEquals(0, count(connection, "select count(*) from tracking.reports where reporter_id = ?", tester),
                    "Retour anonymisé comme les autres signalements");
            assertEquals(1, count(connection, "select count(*) from tracking.reports where feature_id = ?"
                    + " and reporter_id is null", featureId));

            Map<String, Integer> adminCounts = TrackingErasure.erase(connection, admin);
            assertEquals(1, adminCounts.get("tracking.module_reviews"), "Administrateur effacé : handled_by à null");
            assertEquals(1, count(connection, "select count(*) from tracking.module_reviews where id = ?"
                    + " and handled_by is null and handled_at is not null", kept.id()), "Reste pris en compte");
            Map<String, Integer> replay = TrackingErasure.erase(connection, tester);
            assertEquals(0, replay.get("tracking.test_results"), "Rejeu sans effet");
            assertEquals(0, replay.get("tracking.module_reviews"));
        });
    }

    @Test
    void chaqueMarqueEtChaqueÀRetesterEntrentDansLHistoriqueAvecLeurAuteur() throws Exception {
        rolledBack(connection -> {
            UUID tester = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            String feature = "learner.planning." + unique("histo-");
            TestStore.verdict(connection, tester, "learner", feature, TestStore.OK);
            TestStore.verdict(connection, tester, "learner", feature, TestStore.KO);
            assertEquals(1, TestStore.retest(connection, tester, feature, admin), "Corrigé : à retester");
            assertEquals(0, TestStore.retest(connection, tester, feature, admin), "Déjà à retester : rien de plus");
            String events = "select count(*) from tracking.test_result_events where feature_id = ?";
            assertEquals(3, count(connection, events, feature), "Deux marques et un changement d’état");
            assertEquals(2, count(connection, events + " and changed_by = ? and verdict in ('ok', 'ko')", feature, tester));
            assertEquals(1, count(connection, events + " and changed_by = ? and verdict = 'retest' and tester_role = 'learner'",
                    feature, admin), "« À retester » signé de l’administrateur");
            assertEquals(1, count(connection, "select count(*) from tracking.test_results where feature_id = ? and verdict = 'retest'",
                    feature), "Le verdict courant reste unique");
        });
    }
}
