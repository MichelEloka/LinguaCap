package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.learning.CourseResource.SessionSummary;

/**
 * Lecture d'une séance seule (page de séance, sauvegarde de l'avancement) contre une vraie base, toutes les migrations
 * appliquées, dans une transaction annulée : elle rend la même séance que le planning complet de l'inscription, avec
 * l'origine de ses seules activités (version source d'un ajout, ressource). Lancé seulement si LINGUACAP_TEST_JDBC_URL
 * désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class SessionReadDatabaseTest {
    private static final UUID LEARNER = UUID.fromString("7c3d4e5f-6071-4c82-8d93-1e2f3a4b5c6d");
    private static final UUID TEACHER = UUID.fromString("8d4e5f60-7182-4d93-9ea4-2f3a4b5c6d7e");
    private static final UUID VERSION = UUID.fromString("b1000000-0000-4000-8000-000000000001");
    private static final UUID SOURCE = UUID.fromString("b1000000-0000-4000-8000-000000000002");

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

    @Test
    void uneSéanceLueSeuleEstCelleDuPlanningCompletAvecSesSeulesOrigines() throws SQLException {
        UUID enrollment = id("""
                insert into learning.enrollments (learner_id, level_code, track_version_id, track_version_number, assigned_by)
                values (?, 'A2', ?, 1, ?) returning id
                """, LEARNER, VERSION, TEACHER);
        UUID first = id("""
                insert into learning.sessions (enrollment_id, learner_id, position, module_id, title, due_at)
                values (?, ?, 1, 'au-cafe', 'Au café', now() + interval '1 day') returning id
                """, enrollment, LEARNER);
        UUID second = id("""
                insert into learning.sessions (enrollment_id, learner_id, position, module_id, title, due_at)
                values (?, ?, 2, 'saluer', 'Saluer', now() + interval '2 days') returning id
                """, enrollment, LEARNER);
        UUID resource = id("""
                insert into learning.teacher_resources (owner_id, language_id, kind, title, url)
                values (?, 'de', 'link', 'Podcast du jour', 'https://exemple.fr/podcast') returning id
                """, TEACHER);
        run("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes)
                values (?, 'a2-cafe-lecon', 1, 'lesson', 'Au café : leçon', 15)
                """, first);
        run("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes,
                    source_version_id, source_activity_id)
                values (?, 'ajout-1a2b3c-quiz', 2, 'exercise', 'Quiz ajouté', 10, ?, 'a2-cafe-quiz')
                """, first, SOURCE);
        run("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes,
                    resource_id)
                values (?, 'ajout-4d5e6f-ressource', 3, 'resource', 'Podcast du jour', 5, ?)
                """, first, resource);
        run("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes,
                    source_version_id, source_activity_id)
                values (?, 'ajout-7a8b9c-quiz', 1, 'exercise', 'Autre ajout', 10, ?, 'a2-saluer-quiz')
                """, second, SOURCE);
        run("""
                insert into learning.activity_progress (session_id, activity_id, learner_id, enrollment_id, completed_at)
                values (?, 'a2-cafe-lecon', ?, ?, now())
                """, first, LEARNER, enrollment);

        CourseStore store = new CourseStore();
        List<SessionSummary> all = store.sessions(connection, enrollment, null);
        assertEquals(2, all.size());
        CourseStore.SessionRow row = store.session(connection, first);
        assertEquals(all.get(0), row.summary(), "Même séance que dans le planning complet");
        assertEquals(List.of("completed", "todo", "todo"),
                row.summary().activities().stream().map(CourseResource.ActivitySummary::status).toList());
        assertEquals(Map.of("ajout-1a2b3c-quiz", new CourseStore.Source(SOURCE, "a2-cafe-quiz")), row.sources(),
                "Les ajouts d'une autre séance n'y figurent pas");
        assertEquals(Map.of("ajout-4d5e6f-ressource", resource), row.resources());
        assertEquals(all.get(1), store.session(connection, second).summary());
        assertEquals(List.of(all.get(1)), store.sessions(connection, enrollment, second));
    }
}
