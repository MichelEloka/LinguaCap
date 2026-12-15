package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.learning.StreakRules.Streak;

/**
 * Série de jours prévus tenus (EVO-066) contre une vraie base, migrations appliquées (recette, activé par
 * LINGUACAP_TEST_DATABASE_URL), dans une transaction annulée : séances lues sur toutes les inscriptions, séance
 * remplacée avant son jour, félicitation montrée une seule fois par palier et par série.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class StreakDatabaseTest {
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 15);
    private static final OffsetDateTime NOW = TODAY.atTime(20, 0).atZone(StreakRules.PARIS).toOffsetDateTime();

    private Connection connection;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"));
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

    private int position;

    /** Séance prévue le jour offset (par rapport au 15 décembre), faite à 18 h si done, remplacée à superseded si donné. */
    private void session(UUID enrollment, UUID learner, int offset, boolean done, OffsetDateTime superseded) throws SQLException {
        LocalDate day = TODAY.plusDays(offset);
        OffsetDateTime evening = day.atTime(18, 0).atZone(StreakRules.PARIS).toOffsetDateTime();
        try (var statement = connection.prepareStatement("""
                insert into learning.sessions (enrollment_id, learner_id, position, module_id, title, due_at, scheduled_date,
                                               started_at, completed_at, superseded_at)
                values (?, ?, ?, 'au-cafe', 'Au café', ?, ?, ?, ?, ?)
                """)) {
            statement.setObject(1, enrollment);
            statement.setObject(2, learner);
            statement.setInt(3, ++position);
            statement.setObject(4, evening);
            statement.setObject(5, day);
            statement.setObject(6, done ? evening.minusHours(1) : null);
            statement.setObject(7, done ? evening : null);
            statement.setObject(8, superseded);
            statement.executeUpdate();
        }
    }

    private UUID enrollment(UUID learner, String level, String status) throws SQLException {
        return id("""
                insert into learning.enrollments (learner_id, level_code, track_version_id, track_version_number, assigned_by,
                                                  status, ended_at)
                values (?, ?, gen_random_uuid(), 1, ?, ?, case when ? = 'active' then null else now() end) returning id
                """, learner, level, learner, status, status);
    }

    @Test
    void laSérieSuitLesSéancesDeToutesLesInscriptionsEtLaFélicitationNeRevientPas() throws SQLException {
        UUID learner = UUID.randomUUID();
        UUID a1 = enrollment(learner, "A1", "completed");
        UUID a2 = enrollment(learner, "A2", "active");
        session(a1, learner, -4, true, null);
        session(a2, learner, -3, true, null);
        // Pause posée la veille : le jour devient un repos, la série continue.
        session(a2, learner, -2, false, TODAY.minusDays(3).atTime(21, 0).atZone(StreakRules.PARIS).toOffsetDateTime());
        session(a2, learner, -1, true, null);
        session(a2, learner, 0, false, null);

        Streak streak = StreakResource.read(connection, learner, NOW, true);
        assertEquals(3, streak.current(), "A1 puis A2, malgré le jour de pause");
        assertEquals("pending", streak.today());
        assertEquals(3, streak.celebrate().milestone());
        assertEquals(TODAY.minusDays(4).toString(), streak.celebrate().startedOn());

        try (var statement = connection.prepareStatement(
                "insert into learning.streak_celebrations (learner_id, started_on, milestone) values (?, ?, 3)")) {
            statement.setObject(1, learner);
            statement.setObject(2, TODAY.minusDays(4));
            statement.executeUpdate();
        }
        assertNull(StreakResource.read(connection, learner, NOW, true).celebrate(), "Palier 3 déjà fêté pour cette série");
        assertNull(StreakResource.read(connection, learner, NOW, false).celebrate(), "Jamais de félicitation pour l'équipe");
        assertEquals(0, StreakResource.read(connection, UUID.randomUUID(), NOW, true).current(), "Élève sans séance");
    }
}
