package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.tracking.PushRules.Item;

/**
 * Notifications push (EVO-063, EVO-078) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : appareils enregistrés, déplacés d'un compte à l'autre, limités à 10, retirés ; file
 * remplie par la base (comptes avec appareil) et vidée par un passage (non lus, catégories masquées exclues, 12 h au
 * plus, jamais deux fois) ; effacement.
 * Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class PushDatabaseTest {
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
    void laBaseMetEnFileEtUnPassageEnvoieAussitôtLesNouveautésNonLues() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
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

            UUID fresh = avis(connection, lea, "reminder_session", now, false);
            avis(connection, lea, "planning_changed", now, true);
            avis(connection, lea, "path_ready", now, false);
            avis(connection, nobody, "reminder_session", now, false);
            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", nobody),
                    "Sans appareil : rien n’entre dans la file");
            assertEquals(2, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", lea),
                    "Un avis déjà lu n’entre pas dans la file");

            UUID toLea = message(connection, lea, teacher, "teacher", "teacher", now.minusSeconds(20));
            UUID toTeacher = message(connection, lea, lea, "learner", "teacher", now.minusSeconds(15));
            UUID toTeam = message(connection, lea, lea, "learner", "team", now.minusSeconds(12));
            message(connection, other, other, "learner", "teacher", now.minusSeconds(25));
            execute(connection, """
                    insert into tracking.message_reads (learner_id, channel, reader_id, read_until) values (?, 'teacher', ?, ?)
                    """, other, teacher, now);
            UUID hidden = message(connection, lea, teacher, "teacher", "teacher", now.minusSeconds(10));
            execute(connection, "update tracking.encouragements set hidden_at = ?, hidden_by = ? where id = ?",
                    now, admin, hidden);

            Pushes.Batch batch = Pushes.collect(connection, now).batch();
            List<Item> forLea = batch.items().get(lea);
            assertEquals(List.of(fresh, toLea), forLea.stream().map(Item::id).toList(),
                    "Non lus, catégorie affichée, message masqué exclu ; ordre d’arrivée");
            assertEquals("Nouveau message de Mme Weber", forLea.get(1).title());
            assertFalse(forLea.get(0).urgent(), "Rappel : priorité normale");
            assertTrue(forLea.get(1).urgent(), "Message : priorité haute");
            assertEquals(List.of(toTeacher), batch.items().get(teacher).stream().map(Item::id).toList(),
                    "Le message déjà lu de l’autre élève n’est pas annoncé");
            assertEquals("Nouveau message de Léa Martin", batch.items().get(teacher).get(0).title());
            assertEquals(List.of(toTeam), batch.items().get(admin).stream().map(Item::id).toList());
            assertFalse(batch.items().containsKey(nobody));
            assertEquals(1, batch.devices().get(lea).size());
            assertEquals(endpoint(lea, 0), batch.devices().get(lea).get(0).endpoint());

            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = any(?)",
                    connection.createArrayOf("uuid", new Object[] {lea, teacher, admin})), "File vidée");
            assertFalse(Pushes.collect(connection, now).batch().items().containsKey(lea), "Rien deux fois");
            UUID next = avis(connection, lea, "reminder_weekly", now, false);
            assertEquals(List.of(next), Pushes.collect(connection, now).batch().items().get(lea).stream()
                    .map(Item::id).toList(), "Passage suivant : le nouvel avis seulement");
        });
    }

    @Test
    void aprèsUneLongueInterruptionRienDePlusVieuxQueDouzeHeures() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID lea = UUID.randomUUID();
            device(connection, lea);
            UUID old = avis(connection, lea, "reminder_session", now, false);
            execute(connection, "update tracking.push_queue set queued_at = now() - interval '13 hours' where notification_id = ?",
                    old);
            UUID recent = avis(connection, lea, "reminder_cards", now, false);
            Pushes.Batch batch = Pushes.collect(connection, now).batch();
            assertEquals(List.of(recent), batch.items().get(lea).stream().map(Item::id).toList());
            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", lea),
                    "Le trop ancien sort aussi de la file");
        });
    }

    @Test
    void lEffacementDuCompteVideSesEnvoisEnAttente() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            UUID lea = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            device(connection, teacher);
            execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id) values (?, ?)", lea, teacher);
            message(connection, lea, lea, "learner", "teacher", now);
            assertEquals(1, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", teacher));
            TrackingErasure.erase(connection, lea);
            assertEquals(0, count(connection, "select count(*) from tracking.push_queue where recipient_id = ?", teacher),
                    "Le message effacé de l’élève ne part plus");
        });
    }
}
