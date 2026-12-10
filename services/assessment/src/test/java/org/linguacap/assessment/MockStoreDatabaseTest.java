package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Tentatives d'examens blancs (EVO-018) et réglage d'auto-évaluation (décision Q8) contre une vraie base (toutes les
 * migrations appliquées), dans une transaction annulée à la fin : une seule tentative ouverte par élève, événements de
 * Suivi sans réponse ni texte, effacement et export. Lancé seulement si LINGUACAP_TEST_JDBC_URL désigne une base jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class MockStoreDatabaseTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final JsonNode MOCK = MockRulesTest.MOCK;

    private Connection connection;
    private MockStore store;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        store = new MockStore();
        store.json = JSON;
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private MockStore.Opening start(UUID learner, String key) throws SQLException {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        return store.open(connection, learner, "de", "B1", MockRules.MOCK, UUID.randomUUID(), key, "telc", MOCK,
                MockRules.initialSections(JSON, MOCK, now), now.plus(MockRules.START_WINDOW));
    }

    /** Épreuves passées, productions déposées : remise avec Schreiben et Sprechen en attente du correcteur. */
    private MockStore.Attempt submitted(UUID learner) throws SQLException {
        MockStore.Attempt attempt = start(learner, "b1-m1").attempt();
        attempt = store.change(connection, attempt.id(), current -> {
            MockStore.Change change = new MockStore.Change();
            change.answers = MockRulesTest.ANSWERS.deepCopy();
            change.texts = MockRulesTest.json("{'schreiben-1':'Hallo Anna, ich komme morgen.'}");
            change.recordings = MockRulesTest.json("{'sprechen-1':'p-1'}");
            return change;
        });
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        return store.change(connection, attempt.id(), current -> MockExamResource.settle(JSON, current,
                MockRulesTest.passed(MOCK), true, now, false));
    }

    private List<JsonNode> events(UUID attemptId) throws SQLException {
        List<JsonNode> events = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select type, subject_kind, learner_id, data::text from assessment.outbox_events
                where subject_id = ? order by sequence
                """)) {
            query.setString(1, attemptId.toString());
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode event = JSON.createObjectNode().put("type", rows.getString(1))
                            .put("subjectKind", rows.getString(2)).put("learnerId", rows.getString(3));
                    try {
                        event.set("data", JSON.readTree(rows.getString(4)));
                    } catch (JsonProcessingException error) {
                        throw new SQLException("Événement illisible", "XX000", error);
                    }
                    events.add(event);
                }
            }
        }
        return events;
    }

    @Test
    void unEleveNADQuUneTentativeOuverte() throws SQLException {
        UUID learner = UUID.randomUUID();
        MockStore.Opening first = start(learner, "b1-m1");
        assertTrue(first.created());
        assertEquals(MockRules.IN_PROGRESS, first.attempt().status());
        MockStore.Opening again = start(learner, "b1-m2");
        assertFalse(again.created(), "La tentative ouverte est rendue telle quelle");
        assertEquals(first.attempt().id(), again.attempt().id());
        assertEquals("b1-m1", again.attempt().subjectKey());

        var savepoint = connection.setSavepoint();
        SQLException duplicate = assertThrows(SQLException.class, () -> {
            try (var insert = connection.prepareStatement("""
                    insert into assessment.mock_attempts (id, learner_id, language_id, level_code, source, version_id,
                        subject_key, family, definition, sections, expires_at)
                    values (gen_random_uuid(), ?, 'de', 'B1', 'mock', gen_random_uuid(), 'b1-m3', 'telc', '{}', '[]',
                        now() + interval '1 day')
                    """)) {
                insert.setObject(1, learner);
                insert.executeUpdate();
            }
        });
        assertEquals("23505", duplicate.getSQLState(), "Index unique des tentatives ouvertes");
        connection.rollback(savepoint);

        savepoint = connection.setSavepoint();
        SQLException key = assertThrows(SQLException.class, () -> start(UUID.randomUUID(), "b1-p1"));
        assertEquals("23514", key.getSQLState(), "Clé de sujet contrôlée (pas de sujet de passage)");
        connection.rollback(savepoint);
    }

    @Test
    void laRemiseEtLaCorrectionPartentDansLOutboxSansReponseNiTexte() throws SQLException {
        UUID learner = UUID.randomUUID();
        UUID teacher = UUID.randomUUID();
        MockStore.Attempt attempt = submitted(learner);
        assertEquals(MockRules.SUBMITTED, attempt.status());
        assertFalse(attempt.selfAssessed());
        assertTrue(attempt.submittedAt() != null);
        assertEquals(1, events(attempt.id()).size(), "Remise seule tant que les productions attendent");

        ObjectNode parts = MockRules.gradingParts(JSON, MOCK, attempt.texts(), attempt.recordings(), MockRulesTest.json("""
                {'schreiben-1':{'points':{'aufgabe':4,'sprache':3},'comment':'Gute Struktur.'},
                 'sprechen-1':{'points':{'aisance':6},'comment':'Flüssig.'}}
                """));
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        MockStore.Attempt graded = store.change(connection, attempt.id(), current -> MockExamResource.grading(JSON,
                current, parts, "Très bon examen blanc.", "teacher", teacher, now));
        assertEquals(MockRules.GRADED, graded.status());
        assertEquals("teacher", graded.graderRole());
        assertEquals(teacher, graded.graderId());

        List<JsonNode> events = events(attempt.id());
        assertEquals(2, events.size());
        JsonNode submittedEvent = events.get(0);
        JsonNode gradedEvent = events.get(1);
        assertEquals(MockStore.SUBMITTED_EVENT, submittedEvent.path("type").asText());
        assertEquals(MockStore.GRADED_EVENT, gradedEvent.path("type").asText());
        for (JsonNode event : events) {
            assertEquals("mock", event.path("subjectKind").asText());
            assertEquals(learner.toString(), event.path("learnerId").asText());
            JsonNode data = event.path("data");
            assertEquals(attempt.id().toString(), data.path("attemptId").asText());
            assertEquals("B1", data.path("levelCode").asText());
            assertEquals("telc", data.path("family").asText());
            assertTrue(data.path("sections").size() == 4, "Une ligne par épreuve");
            assertTrue(data.path("sections").get(0).has("section"));
            assertTrue(data.path("sections").get(0).has("percent"));
            String text = data.toString();
            for (String secret : List.of("Hallo", "Gute Struktur", "Flüssig", "Très bon", "answers", "texts",
                    "recordings", "comment", "feedback")) {
                assertFalse(text.contains(secret), "Aucune réponse ni texte dans l'événement : " + secret);
            }
        }
        assertEquals(learner.toString(), submittedEvent.path("data").path("actorId").asText());
        assertTrue(submittedEvent.path("data").path("graderRole").isNull());
        assertEquals(teacher.toString(), gradedEvent.path("data").path("actorId").asText());
        assertEquals("teacher", gradedEvent.path("data").path("graderRole").asText());
        assertEquals("blocks", gradedEvent.path("data").path("rule").asText());
        assertEquals(2, gradedEvent.path("data").path("blocks").size());
    }

    @Test
    void uneCorrectionSansProductionEstAutomatiqueEtAttribueeALEleve() throws SQLException {
        UUID learner = UUID.randomUUID();
        MockStore.Attempt attempt = start(learner, "b1-m1").attempt();
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        attempt = store.change(connection, attempt.id(), current -> MockExamResource.settle(JSON, current,
                MockRulesTest.passed(MOCK), true, now, true));
        assertEquals(MockRules.GRADED, attempt.status(), "Productions absentes : 0, rien n'attend de correcteur");
        assertFalse(attempt.selfAssessed());
        List<JsonNode> events = events(attempt.id());
        assertEquals(List.of(MockStore.SUBMITTED_EVENT, MockStore.GRADED_EVENT),
                events.stream().map(event -> event.path("type").asText()).toList());
        JsonNode graded = events.get(1).path("data");
        assertTrue(graded.path("graderRole").isNull());
        assertEquals(learner.toString(), graded.path("actorId").asText(), "Suivi n'avise pas l'élève de sa propre remise");
    }

    @Test
    void lAutoEvaluationEstSignaleeDansLesEvenements() throws SQLException {
        UUID learner = UUID.randomUUID();
        MockStore.Attempt attempt = start(learner, "b1-m1").attempt();
        attempt = store.change(connection, attempt.id(), current -> {
            MockStore.Change change = new MockStore.Change();
            change.texts = MockRulesTest.json("{'schreiben-1':'Hallo'}");
            change.recordings = MockRulesTest.json("{'sprechen-1':'p-1'}");
            return change;
        });
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        attempt = store.change(connection, attempt.id(), current -> MockExamResource.settle(JSON, current,
                MockRulesTest.passed(MOCK), true, now, true));
        assertEquals(MockRules.SUBMITTED, attempt.status());
        assertTrue(attempt.selfAssessed());
        ObjectNode parts = MockRules.selfAssessment(JSON, MOCK, attempt.texts(), attempt.recordings(), MockRulesTest.json("""
                [{'partId':'schreiben-1','criteria':{'aufgabe':3,'sprache':4}},{'partId':'sprechen-1','criteria':{'aisance':6}}]
                """));
        attempt = store.change(connection, attempt.id(), current -> MockExamResource.grading(JSON, current, parts, null,
                MockRules.SELF, null, now));
        assertEquals("self", attempt.graderRole());
        List<JsonNode> events = events(attempt.id());
        assertEquals(2, events.size());
        assertEquals("self", events.get(0).path("data").path("graderRole").asText());
        assertEquals("self", events.get(1).path("data").path("graderRole").asText());
        assertEquals(learner.toString(), events.get(1).path("data").path("actorId").asText());
    }

    @Test
    void leReglageDAutoEvaluationSeLitEtSeRemplace() throws SQLException {
        UUID learner = UUID.randomUUID();
        UUID teacher = UUID.randomUUID();
        assertTrue(MockStore.settings(connection, List.of(learner)).isEmpty());
        MockStore.Setting on = MockStore.saveSetting(connection, learner, true, teacher, "teacher");
        assertTrue(on.selfAssess());
        MockStore.Setting off = MockStore.saveSetting(connection, learner, false, teacher, "admin");
        assertFalse(off.selfAssess());
        Map<UUID, MockStore.Setting> settings = MockStore.settings(connection, List.of(learner, UUID.randomUUID()));
        assertEquals(1, settings.size());
        assertEquals("admin", settings.get(learner).setByRole());

        var savepoint = connection.setSavepoint();
        SQLException role = assertThrows(SQLException.class,
                () -> MockStore.saveSetting(connection, UUID.randomUUID(), true, teacher, "learner"));
        assertEquals("23514", role.getSQLState(), "L'élève ne pose pas son propre réglage");
        connection.rollback(savepoint);
    }

    @Test
    void lEffacementVideLesProductionsEtLExportLesRestitue() throws SQLException {
        UUID learner = UUID.randomUUID();
        UUID teacher = UUID.randomUUID();
        MockStore.Attempt attempt = submitted(learner);
        ObjectNode parts = MockRules.gradingParts(JSON, MOCK, attempt.texts(), attempt.recordings(), MockRulesTest.json("""
                {'schreiben-1':{'points':{'aufgabe':4,'sprache':3},'comment':'Gute Struktur.'},
                 'sprechen-1':{'points':{'aisance':6},'comment':'Flüssig.'}}
                """));
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        store.change(connection, attempt.id(), current -> MockExamResource.grading(JSON, current, parts,
                "Très bon examen blanc.", "teacher", teacher, now));
        MockStore.saveSetting(connection, learner, true, teacher, "teacher");

        ObjectNode export = AssessmentErasure.personalData(connection, JSON, learner);
        assertEquals(1, export.path("mockExams").size());
        JsonNode exported = export.path("mockExams").get(0);
        assertEquals("b1-m1", exported.path("subjectKey").asText());
        assertEquals("Hallo Anna, ich komme morgen.", exported.path("texts").path("schreiben-1").asText());
        assertEquals("Très bon examen blanc.", exported.path("feedback").asText());
        assertFalse(exported.has("definition"), "Pas de sujet dans l'export");
        assertEquals(1, export.path("gradingSettings").size());

        Map<String, Integer> counts = AssessmentErasure.erase(connection, learner);
        assertEquals(1, counts.get("assessment.mock_attempts"));
        assertEquals(1, counts.get("assessment.practice_grading_settings"));
        MockStore.Attempt erased = store.find(connection, attempt.id(), false);
        assertEquals(0, erased.answers().size());
        assertEquals(0, erased.texts().size());
        assertEquals(0, erased.recordings().size());
        assertEquals("", erased.feedback());
        assertEquals("", erased.grading().path("parts").path("schreiben-1").path("comment").asText());
        assertEquals(4, erased.grading().path("parts").path("schreiben-1").path("points").path("aufgabe").asInt(),
                "Les points de la grille restent");
        assertEquals("teacher", erased.graderRole());
        assertEquals(attempt.result().path("rule").asText(), erased.result().path("rule").asText());
        assertNull(MockStore.settings(connection, List.of(learner)).get(learner));
    }
}
