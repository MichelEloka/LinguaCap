package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * EVO-143 contre une vraie base PostgreSQL, migrations appliquées (activé par LINGUACAP_TEST_DATABASE_URL) : professeurs
 * à vérifier (référents connus, catégorie « meeting » masquée exclue), une vérification et un avis au plus par
 * professeur et par semaine, rien sans élève concerné, nouvel avis la semaine suivante. Transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class MeetingWeeklyDatabaseTest {
    /** Lundi 11 janvier 2027. */
    private static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);

    private static int count(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) query.setObject(index + 1, parameters[index]);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static void execute(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private static void teach(Connection connection, UUID teacher) throws SQLException {
        execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?)", UUID.randomUUID(), teacher);
    }

    private static int avis(Connection connection, UUID teacher) throws SQLException {
        return count(connection, "select count(*) from tracking.notifications where recipient_id = ? and kind = 'meeting_week'", teacher);
    }

    @Test
    void unAvisAuPlusParProfesseurEtParSemaine() throws Exception {
        try (Connection connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"))) {
            connection.setAutoCommit(false);
            try {
                UUID weber = UUID.randomUUID();
                UUID braun = UUID.randomUUID();
                UUID muted = UUID.randomUUID();
                teach(connection, weber);
                teach(connection, weber);
                teach(connection, braun);
                teach(connection, muted);
                execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, '{meeting}')", muted);

                List<UUID> candidates = LearningMeetings.weeklyCandidates(connection, MONDAY, 10_000);
                assertTrue(candidates.contains(weber) && candidates.contains(braun), "référents connus du Suivi");
                assertEquals(1, candidates.stream().filter(weber::equals).count(), "une fois, même avec deux élèves");
                assertFalse(candidates.contains(muted), "avis des rencontres masqués : rien");

                Map<UUID, Integer> counts = new LinkedHashMap<>();
                counts.put(weber, 2);
                counts.put(braun, 0);
                assertEquals(1, LearningMeetings.weeklyRecord(connection, MONDAY, counts));
                assertEquals(1, avis(connection, weber));
                assertEquals(0, avis(connection, braun), "aucun élève concerné : aucun avis");
                assertEquals("2 élèves sans rencontre prévue cette semaine", text(connection, weber));
                assertEquals(1, count(connection, "select count(*) from tracking.reminder_checks where recipient_id = ? "
                        + "and kind = 'meeting_week' and day = ? and sent", weber, MONDAY));
                assertEquals(1, count(connection, "select count(*) from tracking.reminder_checks where recipient_id = ? "
                        + "and kind = 'meeting_week' and day = ? and not sent", braun, MONDAY));

                // Passage suivant de la même semaine : plus rien à vérifier, ni avis en double.
                List<UUID> again = LearningMeetings.weeklyCandidates(connection, MONDAY, 10_000);
                assertFalse(again.contains(weber) || again.contains(braun));
                assertEquals(0, LearningMeetings.weeklyRecord(connection, MONDAY, Map.of(weber, 3)));
                assertEquals(1, avis(connection, weber));

                // Semaine suivante : un nouvel avis.
                LocalDate next = MONDAY.plusWeeks(1);
                assertTrue(LearningMeetings.weeklyCandidates(connection, next, 10_000).contains(weber));
                assertEquals(1, LearningMeetings.weeklyRecord(connection, next, Map.of(weber, 1)));
                assertEquals(2, avis(connection, weber));
            } finally {
                connection.rollback();
            }
        }
    }

    private static String text(Connection connection, UUID teacher) throws SQLException {
        try (var query = connection.prepareStatement(
                "select title from tracking.notifications where recipient_id = ? and kind = 'meeting_week'")) {
            query.setObject(1, teacher);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }
}
