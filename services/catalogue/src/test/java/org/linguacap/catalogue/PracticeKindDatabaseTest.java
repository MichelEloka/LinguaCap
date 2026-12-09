package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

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
import org.linguacap.catalogue.LanguageResource.LanguageLevel;
import org.linguacap.catalogue.TrackResource.Track;
import org.linguacap.catalogue.TrackResource.TrackSummary;
import org.linguacap.catalogue.VersionDocument.Module;

/**
 * Genres de version (EVO-045) contre une vraie base (toutes les migrations appliquées), dans une transaction annulée à la
 * fin. Preuve qu'une banque d'entraînement ou de certification n'apparaît jamais comme un cours, requête par requête
 * (liste fermée du plan P2 §7.4) : GET /v1/tracks, GET /v1/languages et /v1/public/languages (LanguageResource.read),
 * GET /v1/levels (statut du niveau), publication (retrait du même genre, niveau publié par un cours seulement, banque
 * refusée sans cours publié), retrait (le niveau suit son cours), brouillons et numérotation par genre, préfixe des
 * leçons ; les routes internes et la clé de correction servent la banque publiée avec son genre. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class PracticeKindDatabaseTest {
    /** Cours A1 publié de démonstration (migration 20261122000100_catalogue_tracks.sql). */
    private static final UUID A1_COURSE = UUID.fromString("a1000000-0000-4000-8000-000000000001");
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

    /** Ce que voient les cours : parcours attribuables, langues (connectées et publiques) et niveaux ouverts. */
    private record CourseView(List<TrackSummary> tracks, List<Language> languages, Object publicLanguages,
                              List<CatalogueResource.Level> levels) {}

    private CourseView courseView() throws SQLException {
        List<Language> languages = LanguageResource.read(connection);
        return new CourseView(TrackResource.tracks(connection, "course"), languages, PublicCatalogueResource.published(languages),
                CatalogueResource.levels(connection, false));
    }

    private UUID bank(String levelId, String kind, List<Module> modules) throws SQLException {
        UUID id = store.createDraft(connection, levelId, kind, null, EDITOR);
        store.save(connection, id, PracticeBanks.SETTINGS, null, modules, List.of());
        VersionDocument document = store.document(connection, id);
        assertEquals(kind, document.kind());
        VersionDocument.Checks checks = VersionDocument.check(document.kind(), document.settings(), document.diagnostic(),
                document.modules(), document.assessments());
        assertTrue(checks.publishable(), checks.issues()::toString);
        return id;
    }

    private List<String> lessons(UUID versionId) throws SQLException {
        try (var query = connection.prepareStatement("select id from catalogue.lessons where version_id = ? order by id")) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                List<String> ids = new ArrayList<>();
                while (rows.next()) ids.add(rows.getString(1));
                return ids;
            }
        }
    }

    private String levelStatus(String levelId) throws SQLException {
        try (var query = connection.prepareStatement("select status from catalogue.levels where id = ?")) {
            query.setString(1, levelId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getString(1);
            }
        }
    }

    private static LanguageLevel level(List<Language> languages, String code) {
        return languages.stream().filter(language -> language.id().equals("de")).findFirst().orElseThrow().levels().stream()
                .filter(level -> level.code().equals(code)).findFirst().orElseThrow();
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    interface Executable {
        void run() throws Exception;
    }

    @Test
    void uneBanquePublieeNApparaitJamaisCommeUnCours() throws Exception {
        CourseView before = courseView();
        assertTrue(before.tracks().stream().anyMatch(track -> track.versionId().equals(A1_COURSE)), "cours A1 de démonstration");
        assertTrue(before.tracks().stream().allMatch(track -> "course".equals(track.kind())));

        UUID practice = bank("a1", "practice", PracticeBanks.practice("a1"));
        UUID certification = bank("a1", "certification", PracticeBanks.certification("a1"));
        assertEquals("published", store.publish(connection, practice, List.of()).version().status());
        assertEquals("published", store.publish(connection, certification, List.of()).version().status());

        CourseView after = courseView();
        assertEquals(before.tracks(), after.tracks(), "GET /tracks : mêmes cours, aucune banque");
        assertEquals(before.languages(), after.languages(), "GET /languages : mêmes niveaux, même version, même durée");
        assertEquals(before.publicLanguages(), after.publicLanguages(), "GET /public/languages inchangé");
        assertEquals(before.levels(), after.levels(), "GET /levels inchangé");
        assertEquals(A1_COURSE, level(after.languages(), "A1").trackVersionId(), "le niveau A1 garde la version de son cours");
        assertEquals(1, after.languages().get(0).levels().stream().filter(level -> level.code().equals("A1")).count(),
                "une seule ligne par niveau");

        List<TrackSummary> banks = TrackResource.tracks(connection, "practice");
        assertEquals(List.of(practice), banks.stream().map(TrackSummary::versionId).toList(), "?kind=practice : la banque seule");
        assertEquals("practice", banks.get(0).kind());
        assertEquals("A1", banks.get(0).levelCode());
        assertEquals(List.of(certification),
                TrackResource.tracks(connection, "certification").stream().map(TrackSummary::versionId).toList());

        AuthoringStore.LevelView a1 = store.levels(connection).stream().filter(level -> level.id().equals("a1")).findFirst()
                .orElseThrow();
        assertEquals(List.of("course", "practice", "certification"),
                a1.versions().stream().map(AuthoringStore.VersionSummary::kind).toList(),
                "GET /catalogue/levels : chaque version porte son genre, le cours d'abord");
        assertEquals(List.of(1, 1, 1), a1.versions().stream().map(AuthoringStore.VersionSummary::number).toList(),
                "numérotation propre à chaque genre");

        assertTrue(lessons(practice).stream().allMatch(id -> id.startsWith("a1-x1-")), lessons(practice)::toString);
        assertTrue(lessons(certification).stream().allMatch(id -> id.startsWith("a1-c1-")), lessons(certification)::toString);
        assertTrue(lessons(practice).contains("a1-x1-a1-x-gram-01"));

        Track track = TrackResource.track(connection, JSON, practice);
        assertEquals("practice", track.kind());
        assertEquals("practice", JSON.valueToTree(track).path("kind").asText(),
                "GET /v1/internal/tracks/{id} sert le genre de la version (étiquette « Entraînement » du Suivi)");
        assertEquals("grammaire", track.modules().get(0).practice().path("skill").asText());
        assertEquals(6, track.modules().get(0).activities().get(0).questionCount());
        assertEquals("gram:nebensatz", track.modules().get(0).activities().get(0).practice().path("tags").get(0).asText());
        assertEquals(0, track.modules().get(1).activities().get(0).questionCount(), "une production n'a pas de questions");
        Track model = TrackResource.track(connection, JSON, certification);
        assertEquals("certification", model.kind());
        assertEquals("certification", JSON.valueToTree(model).path("kind").asText());
        assertEquals(4, model.modules().get(0).practice().path("sections").size());
        assertEquals("lesen", model.modules().get(0).activities().get(0).practice().path("section").asText());
        Track course = TrackResource.track(connection, JSON, A1_COURSE);
        assertEquals("course", course.kind());
        assertEquals("course", JSON.valueToTree(course).path("kind").asText(), "un cours est servi avec kind = course");
        assertTrue(course.modules().stream().allMatch(module -> module.practice() == null));

        assertNotNull(ExerciseKeyResource.key(connection, "a1-x1-a1-x-gram-01"), "une série publiée se corrige comme un exercice");
        assertTrue(ExerciseKeyResource.key(connection, "a1-x1-a1-x-gram-01").frozen());
    }

    @Test
    void uneBanqueAccompagneUnCoursPublie() throws Exception {
        assertEquals("draft", levelStatus("b2"));
        UUID practice = bank("b2", "practice", PracticeBanks.practice("b2"));
        assertEquals(409, status(() -> store.publish(connection, practice, List.of())), "B2 n'a pas de cours publié");
        assertEquals("draft", levelStatus("b2"), "une banque ne publie jamais un niveau");
        assertTrue(TrackResource.tracks(connection, "practice").isEmpty());
        assertEquals("draft", store.document(connection, practice).status());
    }

    @Test
    void retirerUneBanqueLaisseLeNiveauRetirerLeCoursLeFermeAussi() throws Exception {
        UUID first = bank("a1", "practice", PracticeBanks.practice("a1"));
        store.publish(connection, first, List.of());
        CourseView before = courseView();

        // Renouvellement : la nouvelle version de la banque (copie, même genre) retire la précédente, jamais le cours.
        UUID second = store.createDraft(connection, "a1", null, first, EDITOR);
        assertEquals("practice", store.document(connection, second).kind(), "une copie garde le genre de sa source");
        assertEquals(2, store.document(connection, second).number());
        assertTrue(lessons(second).stream().allMatch(id -> id.startsWith("a1-x2-")), lessons(second)::toString);
        store.publish(connection, second, List.of());
        assertEquals("retired", store.document(connection, first).status());
        assertEquals("published", TrackResource.track(connection, JSON, A1_COURSE).status(), "le cours reste publié");
        assertEquals(before, courseView());

        assertEquals("retired", store.retire(connection, second).status());
        assertEquals("published", levelStatus("a1"), "retirer la banque ne ferme pas le niveau");
        assertEquals(before, courseView());

        UUID again = store.createDraft(connection, "a1", "practice", null, EDITOR);
        store.save(connection, again, PracticeBanks.SETTINGS, null, PracticeBanks.practice("a1"), List.of());
        store.publish(connection, again, List.of());
        store.retire(connection, A1_COURSE);
        assertEquals("draft", levelStatus("a1"), "sans cours publié, le niveau repasse en brouillon même avec une banque");
        CourseView closed = courseView();
        assertFalse(level(closed.languages(), "A1").published());
        assertNull(level(closed.languages(), "A1").trackVersionId());
        assertTrue(closed.tracks().stream().noneMatch(track -> track.levelCode().equals("A1")));
        assertTrue(closed.levels().stream().noneMatch(level -> level.code().equals("A1")));
    }

    @Test
    void unBrouillonParGenreEtUnGenreQuiNeChangeJamais() throws Exception {
        UUID practice = store.createDraft(connection, "a1", "practice", null, EDITOR);
        assertEquals(409, status(() -> store.createDraft(connection, "a1", "practice", null, EDITOR)), "un brouillon par genre");
        UUID course = store.createDraft(connection, "a1", null, null, EDITOR);
        assertEquals("course", store.document(connection, course).kind(), "sans genre : un cours");
        assertEquals(2, store.document(connection, course).number(), "le cours suit sa propre numérotation");
        UUID certification = store.createDraft(connection, "a1", "certification", null, EDITOR);
        assertEquals(1, store.document(connection, certification).number());
        assertEquals(409, status(() -> store.createDraft(connection, "a1", null, null, EDITOR)));
        assertEquals(400, status(() -> store.createDraft(connection, "a2", "practice", A1_COURSE, EDITOR)), "autre niveau");
        assertEquals(400, status(() -> store.createDraft(connection, "a1", "certification", practice, EDITOR)),
                "copie d'un autre genre");

        var savepoint = connection.setSavepoint();
        SQLException refused = assertThrows(SQLException.class, () -> {
            try (var update = connection.prepareStatement("update catalogue.track_versions set kind = 'course' where id = ?")) {
                update.setObject(1, practice);
                update.executeUpdate();
            }
        });
        assertEquals("P0001", refused.getSQLState(), "le genre d'une version ne change jamais");
        connection.rollback(savepoint);
        assertEquals("practice", store.document(connection, practice).kind());
    }
}
