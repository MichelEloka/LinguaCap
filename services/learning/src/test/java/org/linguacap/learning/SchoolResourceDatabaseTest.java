package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Ressources d'école (EVO-126) contre une vraie base, toutes les migrations appliquées, dans une transaction annulée :
 * contraintes (partage, version, historique unique par version), effacement de l'auteur (ressource d'école gardée,
 * noms « Compte supprimé » ; ressource personnelle effacée avec son historique). Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class SchoolResourceDatabaseTest {
    private static final UUID AUTHOR = UUID.fromString("8d4e5f60-7182-4d93-9ea4-2f3a4b5c6d80");
    private static final UUID COLLEAGUE = UUID.fromString("8d4e5f60-7182-4d93-9ea4-2f3a4b5c6d81");
    private static final UUID SCHOOL = UUID.fromString("5c000000-0000-4000-8000-0000000000e1");

    private Connection connection;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private UUID id(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private void run(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private String text(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private UUID resource(UUID school, String title) throws SQLException {
        UUID id = id("""
                insert into learning.teacher_resources (owner_id, language_id, kind, title, url, school_id, shared_at,
                    shared_by, author_name)
                values (?, 'de', 'link', ?, 'https://exemple.fr/podcast', ?::uuid, case when ?::uuid is null then null else now() end,
                        case when ?::uuid is null then null else ?::uuid end, 'Marie Weber') returning id
                """, AUTHOR, title, school, school, school, AUTHOR);
        run("""
                insert into learning.teacher_resource_revisions (resource_id, version, edited_by, editor_name, change, snapshot)
                values (?, 1, ?, 'Marie Weber', 'created', '{"title": "x"}')
                """, id, AUTHOR);
        return id;
    }

    @Test
    void contraintesDuPartageEtDeLHistorique() throws SQLException {
        UUID shared = resource(SCHOOL, "Podcast partagé");
        var savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> run("update learning.teacher_resources set shared_at = null where id = ?", shared),
                "une ressource d'école porte sa date de partage");
        connection.rollback(savepoint);
        savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> run("update learning.teacher_resources set version = 0 where id = ?", shared));
        connection.rollback(savepoint);
        savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> run("""
                insert into learning.teacher_resource_revisions (resource_id, version, edited_by, change, snapshot)
                values (?, 1, ?, 'edited', '{}')
                """, shared, COLLEAGUE), "une seule entrée par version");
        connection.rollback(savepoint);
        savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> run("""
                insert into learning.teacher_resource_revisions (resource_id, version, edited_by, change, snapshot)
                values (?, 2, ?, 'renamed', '{}')
                """, shared, COLLEAGUE));
        connection.rollback(savepoint);
        assertEquals("1", text("select version from learning.teacher_resources where id = ?", shared));
    }

    @Test
    void laRessourceDEcoleSurvitALEffacementDeSonAuteur() throws SQLException {
        UUID shared = resource(SCHOOL, "Podcast partagé");
        UUID personal = resource(null, "Fiche personnelle");
        run("""
                update learning.teacher_resources set updated_by = ?, updated_by_name = 'Sophie Klein', version = 2 where id = ?
                """, COLLEAGUE, shared);
        run("""
                insert into learning.teacher_resource_revisions (resource_id, version, edited_by, editor_name, change, snapshot)
                values (?, 2, ?, 'Sophie Klein', 'edited', '{"title": "y"}')
                """, shared, COLLEAGUE);
        Map<String, Integer> counts = LearningErasure.erase(connection, AUTHOR);
        assertEquals(1, counts.get("teacher_resources"), "seule la ressource personnelle est effacée");
        assertEquals(1, counts.get("teacher_resource_revisions"));
        assertEquals("Compte supprimé", text("select author_name from learning.teacher_resources where id = ?", shared));
        assertEquals("Compte supprimé", text("""
                select editor_name from learning.teacher_resource_revisions where resource_id = ? and version = 1
                """, shared));
        assertEquals("Sophie Klein", text("""
                select editor_name from learning.teacher_resource_revisions where resource_id = ? and version = 2
                """, shared), "les modifications d'un collègue gardent son nom");
        assertEquals(null, text("select id from learning.teacher_resources where id = ?", personal));
        Map<String, Integer> replay = LearningErasure.erase(connection, AUTHOR);
        assertTrue(replay.values().stream().allMatch(value -> value == 0), replay.toString());
        Map<String, Integer> colleague = LearningErasure.erase(connection, COLLEAGUE);
        assertEquals(1, colleague.get("school_resource_names"));
        assertEquals("Compte supprimé", text("select updated_by_name from learning.teacher_resources where id = ?", shared));
    }
}
