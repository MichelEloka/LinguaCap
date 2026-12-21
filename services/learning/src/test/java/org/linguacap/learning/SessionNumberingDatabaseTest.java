package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.learning.CourseResource.SessionSummary;

/**
 * EVO-131 contre une vraie base, toutes les migrations appliquées, dans une transaction annulée : après quelques
 * séances terminées, deux replanifications écartent les séances non terminées. En base, la révision en cours est
 * numérotée après les séances écartées (contrainte unique (enrollment_id, position)) ; l'élève, son professeur et le
 * suiveur voient pourtant 1, 2, 3… sans trou, dans le planning comme dans une séance lue seule. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class SessionNumberingDatabaseTest {
    private static final UUID LEARNER = UUID.fromString("9e5f6071-8293-4ea4-8fb5-3a4b5c6d7e8f");
    private static final UUID TEACHER = UUID.fromString("af607182-93a4-4fb5-80c6-4b5c6d7e8f90");
    private static final UUID VERSION = UUID.fromString("b1000000-0000-4000-8000-000000000003");
    private static final ObjectMapper JSON = new ObjectMapper();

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

    private List<Integer> integers(String sql, Object... parameters) throws SQLException {
        List<Integer> values = new ArrayList<>();
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                while (rows.next()) values.add(rows.getInt(1));
            }
        }
        return values;
    }

    /** Planning d'une révision : {@code count} séances quotidiennes d'une activité, à partir de {@code from}. */
    private static ArrayNode plan(String prefix, int count, LocalDate from) {
        ArrayNode sessions = JSON.createArrayNode();
        for (int index = 0; index < count; index++) {
            LocalDate date = from.plusDays(index);
            var session = sessions.addObject().put("moduleId", "module-" + (index + 1)).put("title", "Module " + (index + 1))
                    .put("dueAt", date + "T20:00:00+01:00").put("date", date.toString()).put("slot", 1);
            session.putArray("items").addObject().put("id", prefix + "-activite-" + (index + 1)).put("kind", "lesson")
                    .put("title", "Leçon " + (index + 1)).put("minutes", 20);
        }
        return sessions;
    }

    @Test
    void laRévisionEnCoursEstNumérotéeÀLaSuiteDesSéancesTerminées() throws SQLException {
        UUID enrollment = id("""
                insert into learning.enrollments (learner_id, level_code, track_version_id, track_version_number, assigned_by)
                values (?, 'A1', ?, 1, ?) returning id
                """, LEARNER, VERSION, TEACHER);
        GoalStore goals = new GoalStore();
        LocalDate today = LocalDate.now();
        goals.replaceSessions(connection, enrollment, 1, plan("r1", 10, today.minusDays(5)));
        // Trois séances terminées, puis une replanification, puis une autre : 7 et 8 séances écartées.
        try (var done = connection.prepareStatement(
                "update learning.sessions set completed_at = now() where enrollment_id = ? and position <= 3")) {
            done.setObject(1, enrollment);
            assertEquals(3, done.executeUpdate());
        }
        goals.replaceSessions(connection, enrollment, 2, plan("r2", 8, today));
        goals.replaceSessions(connection, enrollment, 3, plan("r3", 8, today.plusDays(1)));

        assertEquals(IntStream.rangeClosed(19, 26).boxed().toList(), integers("""
                select position from learning.sessions where enrollment_id = ? and superseded_at is null
                  and completed_at is null order by position
                """, enrollment), "En base, la révision en cours suit les séances écartées (le défaut constaté)");

        CourseStore courses = new CourseStore();
        List<SessionSummary> current = courses.sessions(connection, enrollment, null).stream()
                .filter(session -> !"superseded".equals(session.status())).toList();
        assertEquals(IntStream.rangeClosed(1, 11).boxed().toList(),
                current.stream().map(SessionSummary::position).sorted().toList(),
                "Séances terminées puis révision en cours : 1 à 11, sans trou");
        assertEquals(List.of(1, 2, 3), current.stream().filter(session -> "completed".equals(session.status()))
                .map(SessionSummary::position).toList());
        SessionSummary next = current.stream().filter(session -> !"completed".equals(session.status()))
                .findFirst().orElseThrow();
        assertEquals(4, next.position(), "Accueil : « Séance 4 sur 11 », et non « Séance 19 »");
        assertEquals(4, courses.session(connection, next.id()).summary().position(),
                "Une séance lue seule (page de séance, tiroir) a le même numéro");
        assertEquals(current.stream().map(SessionSummary::position).toList(),
                current.stream().map(SessionSummary::position).sorted().toList(), "L'ordre des échéances est celui des numéros");
    }
}
