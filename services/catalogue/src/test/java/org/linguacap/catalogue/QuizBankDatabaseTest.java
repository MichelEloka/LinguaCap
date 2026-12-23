package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.catalogue.QuizBankDocument.Content;
import org.linguacap.catalogue.QuizBankStore.ImportOptions;
import org.linguacap.catalogue.QuizBankStore.ImportResult;

/**
 * Banques de quiz LinguaKlar (EVO-156) contre une vraie base (toutes les migrations appliquées), dans une transaction
 * annulée à la fin : import à blanc, brouillon, idempotence, publication, brouillon de l'éditeur protégé, retour à une
 * version, versions figées. Lancé seulement si LINGUACAP_TEST_JDBC_URL désigne une base jetable
 * (jdbc:postgresql://hôte:5432/base?user=…&amp;password=…) ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class QuizBankDatabaseTest {
    private static final UUID EDITOR = UUID.fromString("5d4c3b2a-1908-4776-8655-443322110099");

    private Connection connection;
    private QuizBankStore store;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        try (var clean = connection.prepareStatement("delete from catalogue.quiz_banks where level_id = 'a1' and status = 'draft'")) {
            clean.executeUpdate();
        }
        store = new QuizBankStore();
        store.json = QuizBankDocumentTest.JSON;
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private ImportResult importBank(ObjectNode document, boolean dryRun, boolean publish, boolean replaceDraft) throws SQLException {
        Content content = QuizBankDocument.parse(document, true, Set.of());
        return store.importBank(connection, content, new ImportOptions(dryRun, publish, replaceDraft, "import", EDITOR));
    }

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    interface Executable {
        void run() throws Exception;
    }

    private static ObjectNode distinct(ObjectNode document, String marker) {
        ((ObjectNode) document.withArray("questions").get(0)).put("explanation", "Explication " + marker + ".");
        return document;
    }

    @Test
    void lImportEstIdempotentEtPublieSurDemande() throws Exception {
        ObjectNode document = distinct(QuizBankDocumentTest.document("a1", 40), UUID.randomUUID().toString());
        ImportResult dry = importBank(document, true, true, false);
        assertEquals("would_publish", dry.outcome());
        assertNull(store.draftOf(connection, "a1"), "rien n’est écrit à blanc");

        ImportResult saved = importBank(document, false, false, false);
        assertEquals("draft_saved", saved.outcome());
        assertEquals("import", saved.bank().source());
        assertEquals("draft_unchanged", importBank(document, false, false, false).outcome(), "réimport : rien de neuf");

        ImportResult published = importBank(document, false, true, false);
        assertEquals("published", published.outcome());
        assertEquals(saved.bank().id(), published.bank().id(), "le brouillon importé est publié");
        assertEquals("unchanged", importBank(document, false, true, false).outcome(), "même contenu que la version publiée");
        assertEquals(40, store.publishedOf(connection, "a1").questions().size());
    }

    @Test
    void publierUneBanqueIncompleteNEcritRien() throws Exception {
        ObjectNode document = QuizBankDocumentTest.document("a1", 12);
        assertEquals(409, status(() -> importBank(document, false, true, false)));
        assertNull(store.draftOf(connection, "a1"));
        assertEquals("draft_saved", importBank(document, false, false, false).outcome(), "un brouillon peut rester incomplet");
    }

    @Test
    void unBrouillonDeLEditeurNEstRemplaceQuAvecReplaceDraft() throws Exception {
        UUID draft = store.create(connection, "A1", null, EDITOR);
        assertEquals("editor", store.byId(connection, draft, false).savedVia());
        ObjectNode document = distinct(QuizBankDocumentTest.document("a1", 35), UUID.randomUUID().toString());
        assertEquals(409, status(() -> importBank(document, false, false, false)));
        ImportResult replaced = importBank(document, false, false, true);
        assertEquals("draft_saved", replaced.outcome());
        assertEquals(draft, replaced.bank().id(), "le même brouillon est remplacé");
        assertEquals(35, store.byId(connection, draft, false).questions().size());
    }

    @Test
    void lEditeurEnregistreAvecSaRevisionEtUneVersionPublieeEstFigee() throws Exception {
        UUID draft = store.create(connection, "a1", null, EDITOR);
        QuizBankDocument created = store.byId(connection, draft, false);
        Content content = QuizBankDocument.parse(distinct(QuizBankDocumentTest.document("a1", 30), "éditeur"), true, Set.of());
        QuizBankDocument saved = store.save(connection, draft, content, created.revision(), EDITOR);
        assertEquals(created.revision() + 1, saved.revision());
        assertEquals(409, status(() -> store.save(connection, draft, content, created.revision(), EDITOR)), "copie périmée");
        QuizBankDocument published = store.publish(connection, draft, EDITOR);
        assertEquals("published", published.status());
        assertEquals(409, status(() -> store.save(connection, draft, content, null, EDITOR)));
        assertEquals(409, status(() -> store.discard(connection, draft)), "une version publiée reste dans l’historique");
        try (var update = connection.prepareStatement("update catalogue.quiz_banks set title = 'Autre' where id = ?")) {
            update.setObject(1, draft);
            assertEquals("P0001", assertThrows(SQLException.class, update::executeUpdate).getSQLState(), "déclencheur de gel");
        }
    }

    @Test
    void revenirAUneVersionLaRepublieSousUnNouveauNumero() throws Exception {
        ImportResult first = importBank(distinct(QuizBankDocumentTest.document("a1", 30), "première"), false, true, false);
        ImportResult second = importBank(distinct(QuizBankDocumentTest.document("a1", 31), "seconde"), false, true, false);
        assertEquals("published", second.outcome());
        QuizBankDocument retired = store.byId(connection, first.bank().id(), false);
        assertEquals("retired", retired.status());
        assertNotNull(retired.retiredAt());

        QuizBankDocument restored = store.restore(connection, first.bank().id(), EDITOR);
        assertEquals("published", restored.status());
        assertEquals("restore", restored.source());
        assertEquals(first.bank().number(), restored.restoredFrom());
        assertTrue(restored.number() > second.bank().number());
        assertEquals(retired.questions(), restored.questions(), "copie exacte de la version choisie");
        assertEquals("retired", store.byId(connection, second.bank().id(), false).status());
        assertEquals(409, status(() -> store.restore(connection, restored.id(), EDITOR)), "déjà la version jouée");

        UUID draft = store.create(connection, "a1", null, EDITOR);
        assertEquals(restored.questions(), store.byId(connection, draft, false).questions(), "brouillon copié de la version publiée");
        assertEquals(409, status(() -> store.restore(connection, second.bank().id(), EDITOR)), "un brouillon attend");
        store.discard(connection, draft);
        assertNull(store.draftOf(connection, "a1"));
        List<QuizBankStore.LevelBanks> overview = store.overview(connection);
        QuizBankStore.LevelBanks a1 = overview.stream().filter(level -> level.levelId().equals("a1")).findFirst().orElseThrow();
        assertEquals(restored.id(), a1.published().id());
        assertTrue(a1.versions().size() >= 3);
    }
}
