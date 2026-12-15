package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.tracking.PushRules.Item;

/**
 * Notifications push (EVO-063) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : appareils enregistrés, déplacés d'un compte à l'autre, limités à 10, retirés ; avis et
 * messages choisis pour un passage (non lus, catégories masquées exclues, comptes avec appareil, fenêtre du curseur).
 * Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class PushDatabaseTest {
    /** Mardi 15 décembre 2026, 9 h à Paris. */
    private static final OffsetDateTime NOW = LocalDate.of(2026, 12, 15).atTime(9, 0).atZone(SummaryRules.PILOT_ZONE)
            .toOffsetDateTime();
    private static final String KEY = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    private static final String AUTH = "BTBZMqHH6r4Tts7J_aSIgg";

    @FunctionalInterface
    private interface Work {
        void run(Connection connection) throws Exception;
    }

    private static void rolledBack(Work work) throws Exception {
        try (Connection connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"))) {
            connection.setAutoCommit(false);
            try {
                work.run(connection);
            } finally {
                connection.rollback();
            }
        }
    }

    private static void execute(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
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

    private static String endpoint(UUID user, int index) {
        return "https://fcm.googleapis.com/fcm/send/" + user + "-" + index;
    }

    private static void device(Connection connection, UUID user) throws SQLException {
        Pushes.save(connection, user, new Pushes.Subscription(endpoint(user, 0), KEY, AUTH));
    }

    private static UUID avis(Connection connection, UUID recipient, String kind, OffsetDateTime createdAt, boolean read)
            throws SQLException {
        UUID id = UUID.randomUUID();
        execute(connection, """
                insert into tracking.notifications (id, recipient_id, kind, title, body, link, created_at, read_at)
                values (?, ?, ?, ?, '', '/espace/planning', ?, ?)
                """, id, recipient, kind, "Avis " + kind, createdAt, read ? createdAt.plusMinutes(1) : null);
        return id;
    }

    private static UUID message(Connection connection, UUID learner, UUID author, String role, String channel,
                                OffsetDateTime sentAt) throws SQLException {
        UUID id = UUID.randomUUID();
        execute(connection, """
                insert into tracking.encouragements (id, learner_id, author_id, text, sent_at, channel, author_role)
                values (?, ?, ?, 'Bonjour !', ?, ?, ?)
                """, id, learner, author, sentAt, channel, role);
        return id;
    }

    @Test
    void unAppareilSuitLeDernierCompteEtDixAuPlusParCompte() throws Exception {
        rolledBack(connection -> {
            UUID lea = UUID.randomUUID();
            UUID marc = UUID.randomUUID();
            for (int index = 0; index < 12; index++) {
                Pushes.save(connection, lea, new Pushes.Subscription(endpoint(lea, index), KEY, AUTH));
            }
            assertEquals(PushRules.MAX_DEVICES, count(connection,
                    "select count(*) from tracking.push_subscriptions where user_id = ?", lea));

            String shared = endpoint(lea, 11);
            execute(connection, "update tracking.push_subscriptions set failures = 3 where endpoint = ?", shared);
            Pushes.save(connection, marc, new Pushes.Subscription(shared, KEY, AUTH));
            assertEquals(1, count(connection,
                    "select count(*) from tracking.push_subscriptions where endpoint = ? and user_id = ? and failures = 0",
                    shared, marc), "L’appareil passe au compte connecté, échecs remis à zéro");

            assertEquals(0, Pushes.remove(connection, lea, shared), "Pas l’appareil de Léa");
            assertEquals(1, Pushes.remove(connection, marc, shared));
            assertEquals(0, count(connection, "select count(*) from tracking.push_subscriptions where endpoint = ?", shared));
        });
    }

    @Test
    void unPassageChoisitLesNouveautésNonLuesDesComptesÉquipés() throws Exception {
        rolledBack(connection -> {
            execute(connection, "update tracking.push_cursor set pushed_until = ?", NOW.minusHours(1));
            UUID lea = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            UUID nobody = UUID.randomUUID();
            UUID other = UUID.randomUUID();
            device(connection, lea);
            device(connection, teacher);
            device(connection, admin);
            execute(connection, """
                    insert into tracking.people (id, display_name, role)
                    values (?, 'Léa Martin', 'learner'), (?, 'Mme Weber', 'teacher'), (?, 'Admin', 'admin')
                    """, lea, teacher, admin);
            execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?), (?, ?)",
                    lea, teacher, other, teacher);
            execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, '{path}')", lea);

            UUID fresh = avis(connection, lea, "reminder_session", NOW.minusMinutes(40), false);
            avis(connection, lea, "planning_changed", NOW.minusMinutes(30), true);
            avis(connection, lea, "path_ready", NOW.minusMinutes(30), false);
            avis(connection, lea, "reminder_cards", NOW.minusMinutes(1), false);
            avis(connection, lea, "reminder_cards", NOW.minusHours(2), false);
            avis(connection, nobody, "reminder_session", NOW.minusMinutes(30), false);

            UUID toLea = message(connection, lea, teacher, "teacher", "teacher", NOW.minusMinutes(20));
            UUID toTeacher = message(connection, lea, lea, "learner", "teacher", NOW.minusMinutes(15));
            UUID toTeam = message(connection, lea, lea, "learner", "team", NOW.minusMinutes(12));
            message(connection, other, other, "learner", "teacher", NOW.minusMinutes(25));
            execute(connection, """
                    insert into tracking.message_reads (learner_id, channel, reader_id, read_until) values (?, 'teacher', ?, ?)
                    """, other, teacher, NOW.minusMinutes(5));
            UUID hidden = message(connection, lea, teacher, "teacher", "teacher", NOW.minusMinutes(10));
            execute(connection, "update tracking.encouragements set hidden_at = ?, hidden_by = ? where id = ?",
                    NOW.minusMinutes(9), admin, hidden);

            Pushes.Batch batch = Pushes.collect(connection, NOW);
            List<Item> forLea = batch.items().get(lea);
            assertEquals(List.of(fresh, toLea), forLea.stream().map(Item::id).toList(),
                    "Non lus, catégorie affichée, dans la fenêtre, message masqué exclu ; ordre d’arrivée");
            assertEquals("Nouveau message de Mme Weber", forLea.get(1).title());
            assertEquals(List.of(toTeacher), batch.items().get(teacher).stream().map(Item::id).toList(),
                    "Le message déjà lu de l’autre élève n’est pas annoncé");
            assertEquals("Nouveau message de Léa Martin", batch.items().get(teacher).get(0).title());
            assertEquals(List.of(toTeam), batch.items().get(admin).stream().map(Item::id).toList());
            assertFalse(batch.items().containsKey(nobody), "Sans appareil : rien");
            assertEquals(1, batch.devices().get(lea).size());
            assertEquals(endpoint(lea, 0), batch.devices().get(lea).get(0).endpoint());

            assertEquals(1, count(connection, "select count(*) from tracking.push_cursor where pushed_until = ?",
                    NOW.minus(PushRules.LAG)), "Curseur avancé");
            assertTrue(Pushes.collect(connection, NOW).items().isEmpty(), "Rien deux fois");
            avis(connection, lea, "reminder_weekly", NOW.plusMinutes(5), false);
            assertEquals(2, Pushes.collect(connection, NOW.plusMinutes(10)).items().get(lea).size(),
                    "Passage suivant : le nouvel avis et celui que le délai de 2 minutes avait retenu");
        });
    }

    @Test
    void aprèsUneLongueInterruptionRienDePlusVieuxQueDouzeHeures() throws Exception {
        rolledBack(connection -> {
            execute(connection, "update tracking.push_cursor set pushed_until = ?", NOW.minusDays(2));
            UUID lea = UUID.randomUUID();
            device(connection, lea);
            avis(connection, lea, "reminder_session", NOW.minusHours(13), false);
            UUID recent = avis(connection, lea, "reminder_cards", NOW.minusHours(11), false);
            Pushes.Batch batch = Pushes.collect(connection, NOW);
            assertEquals(List.of(recent), batch.items().get(lea).stream().map(Item::id).toList());
        });
    }
}
