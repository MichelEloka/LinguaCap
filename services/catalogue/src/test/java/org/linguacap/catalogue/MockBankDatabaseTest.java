package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.catalogue.LanguageResource.Language;
import org.linguacap.catalogue.TrackResource.MockDefinition;
import org.linguacap.catalogue.TrackResource.MockExams;
import org.linguacap.catalogue.TrackResource.TrackSummary;
import org.linguacap.catalogue.VersionDocument.ExamVariant;
import org.linguacap.catalogue.VersionDocument.MockFormat;

/**
 * Banque d'examens blancs (EVO-018, EVO-020) et modèles P2 en conditions d'examen contre une vraie base (toutes les
 * migrations appliquées), dans une transaction annulée à la fin. Une banque « mock » publiée n'apparaît ni dans
 * GET /tracks, ni dans les langues, ni dans les niveaux ; elle n'a ni module, ni activité, ni leçon ; les routes du
 * passage ne servent jamais ses sujets ; seules les routes internes des examens blancs les servent. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class MockBankDatabaseTest {
    private static final UUID EDITOR = UUID.fromString("9e8d7c6b-5a49-4382-8716-a5b4c3d2e1f0");
    private static final ObjectMapper JSON = new ObjectMapper();

    private Connection connection;
    private AuthoringStore store;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        store = new AuthoringStore();
        store.json = JSON;
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private record Visible(List<TrackSummary> courses, List<TrackSummary> practice, List<TrackSummary> certification,
                           List<Language> languages, Object publicLanguages, List<CatalogueResource.Level> levels) {}

    private Visible visible() throws SQLException {
        List<Language> languages = LanguageResource.read(connection);
        return new Visible(TrackResource.tracks(connection, "course"), TrackResource.tracks(connection, "practice"),
                TrackResource.tracks(connection, "certification"), languages, PublicCatalogueResource.published(languages),
                CatalogueResource.levels(connection, false));
    }

    private UUID mockBank(String levelId, List<ExamVariant> variants) throws SQLException {
        UUID id = store.createDraft(connection, levelId, VersionDocument.MOCK, null, EDITOR);
        store.save(connection, id, null, null, List.of(), List.of(), variants);
        return id;
    }

    private int count(String table, UUID versionId) throws SQLException {
        try (var query = connection.prepareStatement("select count(*) from " + table + " where version_id = ?")) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    interface Executable {
        void run() throws Exception;
    }

    @Test
    void uneBanqueDExamensBlancsPublieeNeFuitPasHorsDesRoutesDesExamensBlancs() throws Exception {
        Visible before = visible();
        UUID mock = mockBank("a1", MockBanks.bank(1, 2));
        VersionDocument draft = store.document(connection, mock);
        assertEquals(VersionDocument.MOCK, draft.kind());
        assertEquals(MockBanks.bank(1, 2), draft.variants(), "sujets relus avec leur format, leurs compétences et leur banque de mots");
        VersionDocument.Checks checks = VersionDocument.check(draft.kind(), draft.settings(), draft.diagnostic(),
                draft.modules(), draft.assessments(), draft.variants());
        assertTrue(checks.publishable(), checks.issues()::toString);
        assertEquals("published", store.publish(connection, mock, List.of()).version().status());

        assertEquals(before, visible(), "GET /tracks, /languages, /public/languages et /levels inchangés");
        assertTrue(TrackResource.tracks(connection, VersionDocument.MOCK).isEmpty(), "jamais listée comme un parcours");
        for (String table : List.of("catalogue.modules", "catalogue.activities", "catalogue.lessons",
                "catalogue.media_placements", "catalogue.version_assessments")) {
            assertEquals(0, count(table, mock), table + " : rien à servir pour une banque d’examens blancs");
        }
        assertEquals(404, status(() -> TrackResource.track(connection, JSON, mock)), "routes internes de parcours refusées");
        assertEquals(404, status(() -> TrackResource.exams(connection, JSON, "de", "a1")),
                "la banque d'examens blancs n'est pas une banque de passage");
        assertEquals(404, status(() -> TrackResource.examVariant(connection, JSON, mock, 1)), "le passage ne sert pas ses sujets");

        MockExams exams = TrackResource.mockExams(connection, JSON, store, "de", "a1");
        assertEquals(mock, exams.mock().versionId());
        assertEquals("A1", exams.mock().levelCode());
        assertEquals(List.of("a1-m1", "a1-m2"), exams.mock().subjects().stream().map(TrackResource.MockSubjectSummary::key)
                .toList());
        TrackResource.MockSubjectSummary first = exams.mock().subjects().get(0);
        assertEquals("Sujet 1", first.label());
        assertEquals(1, first.number());
        assertNull(first.model());
        assertEquals(MockBanks.format(), first.format());
        assertEquals(80, first.totalMinutes());
        assertEquals(65, first.writtenMinutes());
        assertFalse(JSON.valueToTree(exams.mock()).toString().contains("correct"), "aucun contenu dans les résumés");
        assertEquals(exams, TrackResource.mockExams(connection, JSON, store, null, "A1"), "niveau par code, langue facultative");
        MockExams none = TrackResource.mockExams(connection, JSON, store, "de", "b2");
        assertNull(none.mock(), "B2 sans banque : null, jamais 404");

        MockDefinition two = TrackResource.mockSubject(connection, JSON, mock, 2);
        assertEquals("mock", two.source());
        assertEquals("a1-m2", two.key());
        assertEquals("final", two.kind());
        assertEquals("de", two.languageId());
        assertEquals(MockBanks.format(), two.format());
        List<String> order = new ArrayList<>();
        for (JsonNode part : two.parts()) order.add(part.path("id").asText());
        assertEquals(List.of("m2-lesen-1", "m2-lesen-2", "m2-hoeren-1", "m2-schreiben-1", "m2-sprechen-1"), order);
        assertEquals("sprachbausteine", two.parts().get(1).path("skill").asText());
        assertEquals(3, two.parts().get(1).path("sharedOptions").size());
        assertTrue(two.parts().get(0).path("questions").get(0).path("options").get(0).path("correct").asBoolean(),
                "le sujet servi à Évaluations porte son corrigé (retiré pour l’élève)");
        assertEquals(404, status(() -> TrackResource.mockSubject(connection, JSON, mock, 3)));
    }

    @Test
    void lesRoutesDesExamensBlancsNeServentNiLePassageNiUnBrouillon() throws Exception {
        UUID exam = store.createDraft(connection, "a1", VersionDocument.EXAM, null, EDITOR);
        store.save(connection, exam, null, null, List.of(), List.of(), ExamBanks.bank(1, 2, 3));
        store.publish(connection, exam, List.of());
        assertEquals(404, status(() -> TrackResource.mockSubject(connection, JSON, exam, 1)),
                "aucune fuite d’un sujet de passage par les routes des examens blancs");
        assertNull(TrackResource.mockExams(connection, JSON, store, "de", "a1").mock());

        UUID draft = mockBank("a1", MockBanks.bank(1));
        assertEquals(404, status(() -> TrackResource.mockSubject(connection, JSON, draft, 1)), "un brouillon n’est jamais servi");
        UUID b2 = mockBank("b2", MockBanks.bank(1));
        assertEquals(409, status(() -> store.publish(connection, b2, List.of())), "B2 n’a pas de cours publié");
    }

    @Test
    void unFormatPublieNeChangeJamaisSousLeMemeNumero() throws Exception {
        UUID first = mockBank("a1", MockBanks.bank(1, 2));
        store.publish(connection, first, List.of());
        UUID second = store.createDraft(connection, "a1", null, first, EDITOR);
        assertEquals(VersionDocument.MOCK, store.document(connection, second).kind(), "une copie garde le genre");
        ExamVariant one = MockBanks.variant(1);
        MockFormat format = one.format();
        MockFormat other = new MockFormat(format.family(), format.id(), format.label(), "Autre description.",
                format.prepares(), format.order(), format.skills(), format.scoring(), format.oral(), format.mention());
        store.save(connection, second, null, null, List.of(), List.of(), List.of(new ExamVariant(1, one.title(),
                one.description(), one.sections(), one.parts(), other), MockBanks.variant(2)));
        assertEquals(List.of(1), store.changedVariants(connection, second), "le format compte dans le contenu d’un sujet");
        assertEquals(409, status(() -> store.publish(connection, second, List.of())));
    }

    @Test
    void unModeleP2PublieSePasseEnConditionsDExamenSansCopie() throws Exception {
        UUID certification = store.createDraft(connection, "a1", VersionDocument.CERTIFICATION, null, EDITOR);
        store.save(connection, certification, PracticeBanks.SETTINGS, null, PracticeBanks.certification("a1"), List.of(),
                List.of());
        store.publish(connection, certification, List.of());
        int lessons = count("catalogue.lessons", certification);

        MockExams exams = TrackResource.mockExams(connection, JSON, store, "de", "a1");
        assertEquals(certification, exams.models().versionId());
        TrackResource.MockSubjectSummary model = exams.models().subjects().get(0);
        assertEquals("a1-c1", model.key());
        assertEquals("linguacap", model.format().family());
        assertEquals(4, model.lessonIds().size());

        MockDefinition definition = TrackResource.model(connection, JSON, store, certification, 1);
        assertEquals(ModelExams.definition(JSON, store.document(connection, certification), "de", 1), definition,
                "assemblé à la demande depuis la version publiée");
        assertEquals("de", definition.languageId());
        assertEquals(4, definition.parts().size());
        assertEquals(lessons, count("catalogue.lessons", certification), "rien n’est recopié");
        assertEquals(404, status(() -> TrackResource.model(connection, JSON, store, certification, 2)));
        UUID mock = mockBank("a1", MockBanks.bank(1));
        assertEquals(404, status(() -> TrackResource.model(connection, JSON, store, mock, 1)), "seulement une certification");
    }

    @Test
    void laBaseBorneLeFormat() throws Exception {
        UUID mock = mockBank("a1", MockBanks.bank(1));
        var savepoint = connection.setSavepoint();
        SQLException format = assertThrows(SQLException.class, () -> {
            try (var update = connection.prepareStatement("update catalogue.exam_variants set format = '[]'::jsonb"
                    + " where version_id = ?")) {
                update.setObject(1, mock);
                update.executeUpdate();
            }
        });
        assertEquals("23514", format.getSQLState(), "exam_variants_format_check : un objet de 4 Ko au plus");
        connection.rollback(savepoint);
    }
}
