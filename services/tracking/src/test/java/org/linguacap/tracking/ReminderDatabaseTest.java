package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.ReminderRules.Todo;

/**
 * Rappels automatiques (EVO-062) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : séance du jour et retards, bilan à venir, catégorie masquée, objectif en pause,
 * vérifications du jour retenues une seule fois. Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class ReminderDatabaseTest {
    /** Mardi 15 décembre 2026, 9 h à Paris. */
    private static final LocalDate DAY = LocalDate.of(2026, 12, 15);
    private static final OffsetDateTime NOW = DAY.atTime(9, 0).atZone(SummaryRules.PILOT_ZONE).toOffsetDateTime();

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

    private static int count(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) query.setObject(index + 1, parameters[index]);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static String text(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) query.setObject(index + 1, parameters[index]);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private static void execute(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private static UUID goal(Connection connection, UUID learner, String status) throws SQLException {
        UUID enrollment = UUID.randomUUID();
        execute(connection, "insert into tracking.goals (enrollment_id, learner_id, goal_status) values (?, ?, ?)",
                enrollment, learner, status);
        return enrollment;
    }

    private static UUID session(Connection connection, UUID enrollment, UUID learner, LocalDate day, String milestone)
            throws SQLException {
        UUID id = UUID.randomUUID();
        execute(connection, """
                insert into tracking.sessions (session_id, enrollment_id, learner_id, revision, due_at, milestone)
                values (?, ?, ?, 1, ?, ?)
                """, id, enrollment, learner, day.atTime(LocalTime.of(20, 0)).atZone(SummaryRules.PILOT_ZONE)
                .toOffsetDateTime(), milestone);
        return id;
    }

    private static int avis(Connection connection, UUID recipient, String kind) throws SQLException {
        return count(connection, "select count(*) from tracking.notifications where recipient_id = ? and kind = ?",
                recipient, kind);
    }

    @Test
    void laSéanceDuJourEtLeBilanSontRappelésUneSeuleFois() throws Exception {
        rolledBack(connection -> {
            UUID lea = UUID.randomUUID();
            UUID enrollment = goal(connection, lea, "active");
            UUID late = session(connection, enrollment, lea, DAY.minusDays(2), null);
            session(connection, enrollment, lea, DAY.minusDays(1), null);
            UUID today = session(connection, enrollment, lea, DAY, null);
            session(connection, enrollment, lea, DAY.plusDays(1), null);
            session(connection, enrollment, lea, DAY.plusDays(3), "midterm");
            session(connection, enrollment, lea, DAY.plusDays(4), "final");

            UUID muted = UUID.randomUUID();
            session(connection, goal(connection, muted, "active"), muted, DAY, null);
            execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, '{reminder}')", muted);
            UUID paused = UUID.randomUUID();
            session(connection, goal(connection, paused, "paused"), paused, DAY, null);
            UUID lateOnly = UUID.randomUUID();
            UUID lateSession = session(connection, goal(connection, lateOnly, "active"), lateOnly, DAY.minusDays(5), null);

            assertTrue(Reminders.sessions(connection, NOW) >= 3);
            assertEquals(1, avis(connection, lea, "reminder_session"));
            assertEquals("/espace/seance/" + today, text(connection,
                    "select link from tracking.notifications where recipient_id = ? and kind = 'reminder_session'", lea));
            assertEquals("Votre séance du jour vous attend", text(connection,
                    "select title from tracking.notifications where recipient_id = ? and kind = 'reminder_session'", lea));
            assertTrue(text(connection, "select body from tracking.notifications where recipient_id = ? and kind = 'reminder_session'",
                    lea).contains("2 séances en retard"), "Les deux séances en retard, pas celle de demain");
            assertEquals(1, avis(connection, lea, "reminder_milestone"), "Bilan à J-3, pas l’examen à J-4");
            assertEquals("Votre bilan intermédiaire dans 3 jours", text(connection,
                    "select title from tracking.notifications where recipient_id = ? and kind = 'reminder_milestone'", lea));
            assertEquals(0, avis(connection, muted, "reminder_session"), "Rappels masqués");
            assertEquals(0, avis(connection, paused, "reminder_session"), "Objectif en pause");
            assertEquals("/espace/seance/" + lateSession, text(connection,
                    "select link from tracking.notifications where recipient_id = ? and kind = 'reminder_session'", lateOnly));

            // Le passage suivant (15 min plus tard) ne crée rien de plus ; la séance faite ne change pas l'avis du jour.
            execute(connection, "update tracking.sessions set completed_at = ? where session_id = ?", NOW, late);
            Reminders.sessions(connection, NOW.plusMinutes(15));
            assertEquals(1, avis(connection, lea, "reminder_session"));
            assertEquals(1, avis(connection, lea, "reminder_milestone"));
        });
    }

    @Test
    void lesVérificationsDuJourSontRetenuesUneFois() throws Exception {
        rolledBack(connection -> {
            UUID lea = UUID.randomUUID();
            UUID marc = UUID.randomUUID();
            goal(connection, lea, "active");
            goal(connection, marc, "active");
            assertTrue(Reminders.cardCandidates(connection, DAY, 10_000).containsAll(List.of(lea, marc)));

            Map<UUID, Avis> checked = new HashMap<>();
            checked.put(lea, ReminderRules.cards(lea, 4, 0, 0, 2));
            checked.put(marc, null);
            assertEquals(1, Reminders.record(connection, "cards", DAY, checked));
            assertEquals(0, Reminders.record(connection, "cards", DAY, checked), "Déjà vérifiés aujourd’hui");
            assertEquals(1, avis(connection, lea, "reminder_cards"));
            assertEquals(0, avis(connection, marc, "reminder_cards"));
            assertEquals(1, count(connection, """
                    select count(*) from tracking.reminder_checks where recipient_id = ? and kind = 'cards' and sent
                    """, lea));
            assertEquals(1, count(connection, """
                    select count(*) from tracking.reminder_checks where recipient_id = ? and kind = 'cards' and not sent
                    """, marc));
            List<UUID> left = Reminders.cardCandidates(connection, DAY, 10_000);
            assertFalse(left.contains(lea));
            assertFalse(left.contains(marc));
            assertTrue(Reminders.cardCandidates(connection, DAY.plusDays(1), 10_000).contains(lea), "Le lendemain");

            Reminders.purge(connection, DAY.plusDays(Reminders.KEEP_CHECKS_DAYS + 1L));
            assertEquals(0, count(connection, "select count(*) from tracking.reminder_checks where recipient_id in (?, ?)",
                    lea, marc), "Vérifications anciennes purgées");
        });
    }

    @Test
    void lePersonnelEstTiréDesContactsEtDesComptesConnus() throws Exception {
        rolledBack(connection -> {
            UUID lea = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            UUID reviewer = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            UUID quiet = UUID.randomUUID();
            UUID enrollment = goal(connection, lea, "active");
            execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id, reviewer_id) values (?, ?, ?)",
                    lea, teacher, reviewer);
            execute(connection, "insert into tracking.people (id, display_name, role) values (?, 'Admin', 'admin'), "
                    + "(?, 'Prof discret', 'teacher')", admin, quiet);
            execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, '{reminder}')", quiet);
            execute(connection, """
                    insert into tracking.alerts (enrollment_id, learner_id, status, reason) values (?, ?, 'open', 'inactive')
                    """, enrollment, lea);

            Map<UUID, Reminders.Staff> staff = new HashMap<>();
            for (Reminders.Staff person : Reminders.staffCandidates(connection, DAY, 10_000)) staff.put(person.id(), person);
            assertTrue(staff.get(teacher).teacher());
            assertFalse(staff.get(teacher).admin());
            assertTrue(staff.get(reviewer).reviewer());
            assertFalse(staff.get(reviewer).teacher());
            assertTrue(staff.get(admin).admin());
            assertFalse(staff.containsKey(quiet), "Rappels masqués");
            assertFalse(staff.containsKey(lea));

            Map<Todo, Integer> counts = Reminders.localCounts(connection, staff.get(teacher), NOW);
            assertEquals(1, counts.get(Todo.ALERTS), "Élève en alerte, jamais encouragé");
            assertEquals(0, Reminders.localCounts(connection, staff.get(reviewer), NOW).get(Todo.ALERTS),
                    "Les alertes vont au professeur référent");
            execute(connection, "update tracking.alerts set encouraged_at = ? where learner_id = ?", NOW.minusDays(1), lea);
            assertEquals(0, Reminders.localCounts(connection, staff.get(teacher), NOW).get(Todo.ALERTS),
                    "Encouragé il y a moins de 7 jours");
        });
    }
}
