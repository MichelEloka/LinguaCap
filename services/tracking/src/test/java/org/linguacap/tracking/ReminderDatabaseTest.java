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
import java.util.concurrent.ThreadLocalRandom;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.tracking.ReminderRules.Todo;

/**
 * Rappels automatiques (EVO-062, EVO-064) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : séance du jour et retards, bilan à venir, catégorie masquée, objectif en pause,
 * vérifications du jour retenues une seule fois, relances d'inactivité, accueil, fin de pause, message non lu, bilan
 * du lundi, alertes, comptes de l'administration. Chaque essai s'exécute dans une transaction annulée.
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

            Map<UUID, List<Reminders.Pending>> checked = new HashMap<>();
            checked.put(lea, List.of(new Reminders.Pending(ReminderRules.source("cards", lea.toString(), DAY.toString()),
                    ReminderRules.cards(lea, 4, 0, 0, 2))));
            checked.put(marc, List.of());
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

    private static OffsetDateTime at(LocalDate day, int hour) {
        return day.atTime(hour, 0).atZone(SummaryRules.PILOT_ZONE).toOffsetDateTime();
    }

    private static void lastActivity(Connection connection, UUID enrollment, OffsetDateTime at) throws SQLException {
        execute(connection, "update tracking.goals set last_activity_at = ?, status_at = ? where enrollment_id = ?",
                at, at.minusDays(60), enrollment);
    }

    private static String field(Connection connection, String column, UUID recipient, String kind) throws SQLException {
        return text(connection, "select " + column + " from tracking.notifications where recipient_id = ? and kind = ?",
                recipient, kind);
    }

    @Test
    void lesRelancesDInactivitéRemplacentLeRappelDeSéance() throws Exception {
        rolledBack(connection -> {
            UUID lea = UUID.randomUUID();
            UUID enrollment = goal(connection, lea, "active");
            lastActivity(connection, enrollment, at(DAY.minusDays(3), 18));
            UUID late = session(connection, enrollment, lea, DAY.minusDays(2), null);
            session(connection, enrollment, lea, DAY, null);
            UUID fresh = UUID.randomUUID();
            lastActivity(connection, goal(connection, fresh, "active"), at(DAY.minusDays(2), 18));
            UUID paused = UUID.randomUUID();
            lastActivity(connection, goal(connection, paused, "paused"), at(DAY.minusDays(20), 18));

            assertTrue(Reminders.inactive(connection, NOW) >= 1);
            assertEquals("Trois jours sans avancer dans votre parcours", field(connection, "title", lea, "reminder_inactive"));
            assertEquals("/espace/seance/" + late, field(connection, "link", lea, "reminder_inactive"), "La plus ancienne");
            assertEquals(0, avis(connection, fresh, "reminder_inactive"), "Deux jours : trop tôt");
            assertEquals(0, avis(connection, paused, "reminder_inactive"), "Pause : pas de relance");
            Reminders.sessions(connection, NOW);
            assertEquals(0, avis(connection, lea, "reminder_session"), "Relance du jour : pas de rappel de séance en plus");

            Reminders.inactive(connection, NOW.plusDays(2));
            assertEquals(1, avis(connection, lea, "reminder_inactive"), "Même palier : une seule relance");
            Reminders.inactive(connection, NOW.plusDays(4));
            assertEquals(2, avis(connection, lea, "reminder_inactive"), "Palier des 7 jours");
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'reminder_inactive'
                      and title = 'Une semaine sans avancer dans votre parcours'
                    """, lea));
        });
    }

    @Test
    void lesRetardsSeTaisentAprèsUneSemaineSansActivité() throws Exception {
        rolledBack(connection -> {
            UUID lateOnly = UUID.randomUUID();
            UUID lateGoal = goal(connection, lateOnly, "active");
            lastActivity(connection, lateGoal, at(DAY.minusDays(9), 18));
            session(connection, lateGoal, lateOnly, DAY.minusDays(8), null);
            UUID withToday = UUID.randomUUID();
            UUID todayGoal = goal(connection, withToday, "active");
            lastActivity(connection, todayGoal, at(DAY.minusDays(9), 18));
            session(connection, todayGoal, withToday, DAY.minusDays(8), null);
            session(connection, todayGoal, withToday, DAY, null);

            Reminders.sessions(connection, NOW);
            assertEquals(0, avis(connection, lateOnly, "reminder_session"), "Les relances prennent le relais");
            assertEquals(1, avis(connection, withToday, "reminder_session"), "La séance du jour reste rappelée");
            assertTrue(field(connection, "body", withToday, "reminder_session").startsWith("À faire avant 20 h"));
            assertFalse(field(connection, "body", withToday, "reminder_session").contains("retard"));
        });
    }

    @Test
    void lAccueilLaFinDePauseEtLesMessagesSontRappelés() throws Exception {
        rolledBack(connection -> {
            UUID newcomer = UUID.randomUUID();
            UUID planning = UUID.randomUUID();
            UUID started = UUID.randomUUID();
            UUID old = UUID.randomUUID();
            UUID accompanied = UUID.randomUUID();
            long sequence = ThreadLocalRandom.current().nextLong(1L << 40, 1L << 50);
            for (Object[] row : List.of(new Object[] {newcomer, 2}, new Object[] {planning, 8},
                    new Object[] {started, 3}, new Object[] {old, 40}, new Object[] {accompanied, 3})) {
                UUID learner = (UUID) row[0];
                execute(connection, "insert into tracking.learner_contacts (learner_id) values (?)", learner);
                execute(connection, """
                        insert into tracking.event_log (event_id, producer, sequence, type, occurred_at, learner_id,
                                                        subject_kind, subject_id, data)
                        values (?, 'identity', ?, 'identity.account_activated', ?, ?, 'account', ?, '{}'::jsonb)
                        """, UUID.randomUUID(), sequence++, at(DAY.minusDays((Integer) row[1]), 10), learner,
                        learner.toString());
            }
            goal(connection, planning, "preparing");
            goal(connection, started, "active");
            execute(connection, "update tracking.goals set accompanied = true where enrollment_id = ?",
                    goal(connection, accompanied, "preparing"));

            Reminders.onboarding(connection, NOW);
            assertTrue(field(connection, "body", newcomer, "reminder_onboarding").startsWith("Encore quelques étapes"));
            assertTrue(field(connection, "body", planning, "reminder_onboarding").contains("valider"), "Planning à valider");
            assertEquals(0, avis(connection, started, "reminder_onboarding"), "Parcours démarré");
            assertEquals(0, avis(connection, old, "reminder_onboarding"), "Plus de 30 jours");
            assertEquals(0, avis(connection, accompanied, "reminder_onboarding"), "Planning entre les mains de l’équipe");
            Reminders.onboarding(connection, NOW.plusDays(1));
            assertEquals(1, avis(connection, newcomer, "reminder_onboarding"), "Palier des 2 jours une fois");
            Reminders.onboarding(connection, NOW.plusDays(5));
            assertEquals(2, avis(connection, newcomer, "reminder_onboarding"), "Palier des 7 jours");

            UUID resting = UUID.randomUUID();
            UUID resting2 = UUID.randomUUID();
            execute(connection, "update tracking.goals set resume_date = ? where enrollment_id = ?", DAY.plusDays(1),
                    goal(connection, resting, "paused"));
            execute(connection, "update tracking.goals set resume_date = ? where enrollment_id = ?", DAY.plusDays(2),
                    goal(connection, resting2, "paused"));
            Reminders.resumes(connection, NOW);
            Reminders.resumes(connection, NOW.plusMinutes(15));
            assertEquals(1, avis(connection, resting, "reminder_resume"));
            assertEquals(0, avis(connection, resting2, "reminder_resume"), "Après-demain : pas encore");

            UUID teacher = UUID.randomUUID();
            execute(connection, "insert into tracking.people (id, display_name, role) values (?, 'Mme Weber', 'teacher')",
                    teacher);
            UUID unread = UUID.randomUUID();
            UUID read = UUID.randomUUID();
            UUID recent = UUID.randomUUID();
            UUID hidden = UUID.randomUUID();
            for (UUID learner : List.of(unread, read, recent, hidden)) {
                execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?)",
                        learner, teacher);
            }
            String message = """
                    insert into tracking.encouragements (learner_id, author_id, text, sent_at, channel, author_role)
                    values (?, ?, 'Bravo, continuez !', ?, 'teacher', 'teacher')
                    """;
            execute(connection, message, unread, teacher, NOW.minusHours(30));
            execute(connection, message, read, teacher, NOW.minusHours(30));
            execute(connection, """
                    insert into tracking.message_reads (learner_id, channel, reader_id, read_until)
                    values (?, 'teacher', ?, ?)
                    """, read, read, NOW.minusHours(2));
            execute(connection, message, recent, teacher, NOW.minusHours(3));
            execute(connection, message, hidden, teacher, NOW.minusHours(30));
            execute(connection, "update tracking.encouragements set hidden_at = ?, hidden_by = ? where learner_id = ?",
                    NOW.minusHours(1), UUID.randomUUID(), hidden);

            Reminders.messages(connection, NOW);
            Reminders.messages(connection, NOW.plusMinutes(15));
            assertEquals(1, avis(connection, unread, "reminder_message"));
            assertEquals("Message non lu de Mme Weber", field(connection, "title", unread, "reminder_message"));
            assertEquals(0, avis(connection, read, "reminder_message"), "Déjà lu");
            assertEquals(0, avis(connection, recent, "reminder_message"), "Moins de 24 h");
            assertEquals(0, avis(connection, hidden, "reminder_message"), "Masqué par la modération");
        });
    }

    @Test
    void leLundiChaqueÉlèveReçoitSonBilan() throws Exception {
        rolledBack(connection -> {
            LocalDate monday = DAY.minusDays(1);
            OffsetDateTime mondayMorning = at(monday, 9);
            UUID lea = UUID.randomUUID();
            UUID enrollment = goal(connection, lea, "active");
            UUID done = session(connection, enrollment, lea, monday.minusDays(3), null);
            execute(connection, "update tracking.sessions set completed_at = ? where session_id = ?",
                    at(monday.minusDays(3), 17), done);
            session(connection, enrollment, lea, monday.plusDays(1), null);
            session(connection, enrollment, lea, monday.plusDays(3), null);
            UUID relaunched = UUID.randomUUID();
            goal(connection, relaunched, "active");
            NotificationFeed.insert(connection, ReminderRules.source("inactive", relaunched.toString(), "test"),
                    List.of(ReminderRules.inactive(relaunched, 7, null)));

            Reminders.weekly(connection, mondayMorning);
            Reminders.weekly(connection, mondayMorning.plusMinutes(15));
            assertEquals(1, avis(connection, lea, "reminder_weekly"));
            assertTrue(field(connection, "body", lea, "reminder_weekly").endsWith("Cette semaine : 2 séances prévues."),
                    field(connection, "body", lea, "reminder_weekly"));
            assertTrue(field(connection, "title", lea, "reminder_weekly").endsWith("1 séance"));
            assertEquals(0, avis(connection, relaunched, "reminder_weekly"), "Relancé aujourd’hui : pas de bilan en plus");
        });
    }

    @Test
    void leProfesseurEstPrévenuQuandUnÉlèvePasseEnAlerte() throws Exception {
        rolledBack(connection -> {
            UUID teacher = UUID.randomUUID();
            UUID quiet = UUID.randomUUID();
            UUID lea = UUID.randomUUID();
            UUID marc = UUID.randomUUID();
            UUID solo = UUID.randomUUID();
            UUID muted = UUID.randomUUID();
            execute(connection, "insert into tracking.people (id, display_name, role) values (?, 'Léa Martin', 'learner')",
                    lea);
            execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?), (?, ?), (?, null), (?, ?)",
                    lea, teacher, marc, teacher, solo, muted, quiet);
            execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, '{reminder}')", quiet);
            String alert = """
                    insert into tracking.alerts (enrollment_id, learner_id, status, reason, opened_at)
                    values (?, ?, 'open', '3 séances en retard depuis 4 jours', ?)
                    """;
            execute(connection, alert, goal(connection, lea, "active"), lea, NOW.minusHours(1));
            execute(connection, alert, goal(connection, marc, "active"), marc, NOW.minusDays(5));
            execute(connection, alert, goal(connection, solo, "active"), solo, NOW.minusHours(1));
            execute(connection, alert, goal(connection, muted, "active"), muted, NOW.minusHours(1));

            Reminders.alerts(connection, NOW);
            Reminders.alerts(connection, NOW.plusMinutes(15));
            assertEquals(1, avis(connection, teacher, "reminder_alert"), "Une fois, et pas l’alerte ancienne");
            assertEquals("Léa Martin a besoin d’une relance", field(connection, "title", teacher, "reminder_alert"));
            assertEquals("/espace/eleves/" + lea, field(connection, "link", teacher, "reminder_alert"));
            assertEquals(0, avis(connection, quiet, "reminder_alert"), "Rappels masqués");

            // Administration : élèves en alerte sans professeur, signalements et retours de testeurs à traiter.
            UUID admin = UUID.randomUUID();
            execute(connection, "insert into tracking.people (id, display_name, role) values (?, 'Admin', 'admin')", admin);
            Reminders.Staff staff = new Reminders.Staff(admin, false, false, true);
            Map<Todo, Integer> before = Reminders.localCounts(connection, staff, NOW);
            execute(connection, """
                    insert into tracking.reports (reporter_id, reporter_role, category, target_kind, screen, text, client_id)
                    values (?, 'learner', 'bug', 'screen', '/espace', 'Le bouton ne répond pas', ?)
                    """, lea, UUID.randomUUID());
            Map<Todo, Integer> after = Reminders.localCounts(connection, staff, NOW);
            assertTrue(before.get(Todo.ALERTS) >= 1, "Élève sans professeur en alerte");
            assertEquals(before.get(Todo.REPORTS) + 1, after.get(Todo.REPORTS));
            assertTrue(after.containsKey(Todo.TESTS));
            assertFalse(Reminders.localCounts(connection, new Reminders.Staff(teacher, true, false, false), NOW)
                    .containsKey(Todo.REPORTS), "Le professeur ne traite pas les signalements");
        });
    }
}
