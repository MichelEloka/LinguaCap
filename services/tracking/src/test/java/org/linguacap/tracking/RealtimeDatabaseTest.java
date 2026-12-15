package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Temps réel (EVO-065) contre une vraie base Supabase avec Realtime, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL ; sauté si Realtime n'a pas créé realtime.send) : politique du canal privé, un signal par
 * destinataire et par instruction, messagerie limitée aux deux côtés du fil, événements métier à l'élève, son équipe et
 * ses suiveurs, alerte réécrite à l'identique sans signal, signal sans contenu. Chaque essai s'exécute dans une
 * transaction annulée ; les signaux se lisent dans realtime.messages (visibles dans la transaction).
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class RealtimeDatabaseTest {
    private static Connection open() throws SQLException {
        return DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"));
    }

    @FunctionalInterface
    private interface Work {
        void run(Connection connection) throws Exception;
    }

    private static void rolledBack(Work work) throws Exception {
        try (Connection connection = open()) {
            assumeTrue(bool(connection, "select to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null"),
                    "Realtime absent de cette base");
            connection.setAutoCommit(false);
            try {
                work.run(connection);
            } finally {
                connection.rollback();
            }
        }
    }

    private static boolean bool(Connection connection, String sql) throws SQLException {
        try (var query = connection.prepareStatement(sql); var rows = query.executeQuery()) {
            return rows.next() && rows.getBoolean(1);
        }
    }

    private static void execute(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    /** Signaux reçus par ces comptes depuis le début de la transaction : « compte|genre », triés. */
    private static List<String> signals(Connection connection, Map<String, UUID> people) throws SQLException {
        List<String> found = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select substring(topic from 6) as id, payload->>'kind' as kind from realtime.messages
                where topic = any(?) and event = 'change' and private order by id, kind
                """)) {
            query.setArray(1, connection.createArrayOf("text",
                    people.values().stream().map(id -> "user:" + id).toArray()));
            try (var rows = query.executeQuery()) {
                Map<String, String> names = people.entrySet().stream()
                        .collect(Collectors.toMap(entry -> entry.getValue().toString(), Map.Entry::getKey));
                while (rows.next()) found.add(names.get(rows.getString("id")) + "|" + rows.getString("kind"));
            }
        }
        found.sort(null);
        return found;
    }

    /** Signaux `accounts` seulement (EVO-080). */
    private static List<String> accounts(Connection connection, Map<String, UUID> people) throws SQLException {
        return signals(connection, people).stream().filter(signal -> signal.endsWith("|accounts")).toList();
    }

    private static void forget(Connection connection, Map<String, UUID> people) throws SQLException {
        try (var statement = connection.prepareStatement("delete from realtime.messages where topic = any(?)")) {
            statement.setArray(1, connection.createArrayOf("text",
                    people.values().stream().map(id -> "user:" + id).toArray()));
            statement.executeUpdate();
        }
    }

    /** Élève (Léa), professeur, correcteur, suiveur, administration et un inconnu. */
    private static Map<String, UUID> team(Connection connection) throws SQLException {
        Map<String, UUID> people = Map.of("lea", UUID.randomUUID(), "prof", UUID.randomUUID(), "corr", UUID.randomUUID(),
                "suiveur", UUID.randomUUID(), "admin", UUID.randomUUID(), "autre", UUID.randomUUID());
        execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id, reviewer_id, follower_ids) values (?, ?, ?, ?)",
                people.get("lea"), people.get("prof"), people.get("corr"),
                connection.createArrayOf("uuid", new Object[] {people.get("suiveur")}));
        execute(connection, "insert into tracking.people (id, display_name, role) values (?, 'Admin', 'admin')", people.get("admin"));
        return people;
    }

    @Test
    void laPolitiqueDuCanalPrivéEstPosée() throws Exception {
        rolledBack(connection -> {
            assertTrue(bool(connection, "select lingua_realtime.ensure()"), "Realtime présent : politique posée");
            assertTrue(bool(connection, """
                    select exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages'
                                   and policyname = 'linguacap_own_topic' and cmd = 'SELECT')
                    """));
            assertFalse(bool(connection, "select has_function_privilege('anon', 'lingua_realtime.publish(uuid[],text,uuid,text[])', 'EXECUTE')"),
                    "Les fonctions du temps réel ne sont pas ouvertes au public");
        });
    }

    @Test
    void unAvisPrévientSonDestinataireUneFoisParInstructionSansContenu() throws Exception {
        rolledBack(connection -> {
            Map<String, UUID> people = Map.of("lea", UUID.randomUUID(), "prof", UUID.randomUUID());
            execute(connection, """
                    insert into tracking.notifications (recipient_id, kind, title) values (?, 'reminder_session', 'Un'),
                        (?, 'reminder_session', 'Deux'), (?, 'reminder_cards', 'Trois'), (?, 'reminder_daily', 'Point')
                    """, people.get("lea"), people.get("lea"), people.get("lea"), people.get("prof"));
            assertEquals(List.of("lea|notifications", "prof|notifications"), signals(connection, people),
                    "Trois avis en une instruction : un seul signal");
            forget(connection, people);
            execute(connection, "update tracking.notifications set read_at = now() where recipient_id = ?", people.get("lea"));
            assertEquals(List.of("lea|notifications"), signals(connection, people));
            // realtime.send ajoute son identifiant de message (`id`, aléatoire) : aucune autre clé que le signal.
            assertTrue(bool(connection, """
                    select bool_and((select array_agg(k order by k) from jsonb_object_keys(payload) k) <@ array['id','kind','learner','types'])
                    from realtime.messages where topic = 'user:' || '%s'
                    """.formatted(people.get("lea"))), "Ni titre ni texte dans le signal");
        });
    }

    @Test
    void unMessagePrévientLesDeuxCôtésDuFilSeulement() throws Exception {
        rolledBack(connection -> {
            Map<String, UUID> people = team(connection);
            execute(connection, """
                    insert into tracking.encouragements (learner_id, author_id, text, channel, author_role)
                    values (?, ?, 'Bravo !', 'teacher', 'teacher')
                    """, people.get("lea"), people.get("prof"));
            assertEquals(List.of("admin|messages", "lea|messages", "prof|messages"), signals(connection, people),
                    "Canal du professeur : ni correcteur, ni suiveur ; l'administration, qui le consulte (EVO-080)");
            forget(connection, people);
            execute(connection, """
                    insert into tracking.encouragements (learner_id, author_id, text, channel, author_role)
                    values (?, ?, 'Une question', 'team', 'learner')
                    """, people.get("lea"), people.get("lea"));
            assertEquals(List.of("admin|messages", "lea|messages"), signals(connection, people), "Canal de l'équipe");
            forget(connection, people);
            execute(connection, """
                    insert into tracking.encouragements (learner_id, author_id, text, channel, author_role, follower_id)
                    values (?, ?, 'Courage !', 'follower', 'follower', ?)
                    """, people.get("lea"), people.get("suiveur"), people.get("suiveur"));
            assertEquals(List.of("admin|messages", "lea|messages", "suiveur|messages"), signals(connection, people), "Fil du suiveur");
        });
    }

    @Test
    void unÉvénementMétierPrévientLÉlèveSonÉquipeEtSesSuiveurs() throws Exception {
        rolledBack(connection -> {
            Map<String, UUID> people = team(connection);
            execute(connection, """
                    insert into learning.outbox_events (id, type, subject_kind, subject_id, learner_id)
                    values (?, 'learning.session_completed', 'session', 's-1', ?),
                           (?, 'learning.session_started', 'session', 's-2', ?)
                    """, UUID.randomUUID(), people.get("lea"), UUID.randomUUID(), people.get("lea"));
            assertEquals(List.of("admin|learner", "corr|learner", "lea|learner", "prof|learner", "suiveur|learner"),
                    signals(connection, people), "Un signal par personne pour les deux événements ; l'inconnu n'a rien");
            assertTrue(bool(connection, """
                    select payload->'types' = '["learning.session_completed", "learning.session_started"]'::jsonb
                           and payload->>'learner' = '%s'
                    from realtime.messages where topic = 'user:%s'
                    """.formatted(people.get("lea"), people.get("prof"))));
        });
    }

    @Test
    void cartesRésultatsEtComptesSeSignalentSansBruit() throws Exception {
        rolledBack(connection -> {
            Map<String, UUID> people = team(connection);
            // EVO-080 : réglage des cartes de l'élève, à son équipe (sans suiveur).
            execute(connection, "insert into learning.card_settings (learner_id) values (?)", people.get("lea"));
            assertEquals(List.of("admin|cards", "corr|cards", "lea|cards", "prof|cards"), signals(connection, people));
            forget(connection, people);

            // Test de placement : un signal au départ et à chaque palier, aucun à chaque réponse enregistrée.
            UUID attempt = UUID.randomUUID();
            execute(connection, "insert into assessment.placement_attempts (id, learner_id, language_id, current_tier) values (?, ?, 'de', 'A1')",
                    attempt, people.get("lea"));
            assertEquals(List.of("admin|results", "corr|results", "lea|results", "prof|results", "suiveur|results"),
                    signals(connection, people), "Résultats : l'élève, son équipe et ses suiveurs");
            forget(connection, people);
            execute(connection, "update assessment.placement_attempts set saved_answers = '{\"q1\":\"a\"}', updated_at = now() where id = ?", attempt);
            assertEquals(List.of(), signals(connection, people), "Réponse en cours enregistrée : rien");
            execute(connection, "update assessment.placement_attempts set current_tier = 'A2' where id = ?", attempt);
            assertEquals(5, signals(connection, people).size(), "Palier suivant : signal");
            forget(connection, people);

            // Profil : le seul passage (last_seen_at) ne prévient personne ; un nom changé prévient le compte et ses contacts.
            // (Un compte créé écrit aussi l'historique des rattachements : signal `assignments` existant, compté à part.)
            execute(connection, "insert into identity.profiles (id, display_name, role) values (?, 'Léa', 'learner')", people.get("lea"));
            assertEquals(List.of("admin|accounts", "corr|accounts", "lea|accounts", "prof|accounts", "suiveur|accounts"),
                    accounts(connection, people), "Compte créé : lui-même, ses contacts, l'administration ; l'inconnu n'a rien");
            forget(connection, people);
            execute(connection, "update identity.profiles set last_seen_at = now() where id = ?", people.get("lea"));
            assertEquals(List.of(), signals(connection, people), "Simple passage");
            execute(connection, "update identity.profiles set display_name = 'Léa M.' where id = ?", people.get("lea"));
            assertEquals(5, accounts(connection, people).size(), "Nom changé : signal");
        });
    }

    @Test
    void uneAlerteRéécriteÀLIdentiqueNePrévientPersonne() throws Exception {
        rolledBack(connection -> {
            Map<String, UUID> people = team(connection);
            execute(connection, "insert into tracking.alerts (enrollment_id, learner_id, status, reason) values (?, ?, 'open', 'inactive')",
                    UUID.randomUUID(), people.get("lea"));
            assertEquals(List.of("admin|alerts", "corr|alerts", "lea|alerts", "prof|alerts"), signals(connection, people),
                    "Alerte : l'élève et son équipe, sans les suiveurs");
            forget(connection, people);
            execute(connection, "update tracking.alerts set reason = 'inactive', updated_at = now() where learner_id = ?", people.get("lea"));
            assertEquals(List.of(), signals(connection, people), "Réécrite à l'identique");
            execute(connection, "update tracking.alerts set late_sessions = 3 where learner_id = ?", people.get("lea"));
            assertEquals(4, signals(connection, people).size(), "Retard changé : signal");
        });
    }

    @Test
    void suiviSaitQuUnÉvénementAttendSansLireLesAutresSchémas() throws Exception {
        rolledBack(connection -> {
            execute(connection, "update tracking.checkpoints set last_tx = 9223372036854775000, last_sequence = 0");
            execute(connection, "update tracking.notification_cursors set last_tx = 9223372036854775000, last_sequence = 0");
            assertFalse(bool(connection, "select lingua_realtime.outbox_pending()"), "Curseurs au bout : rien n'attend");
            // Rôle de Suivi (créé par la recette après ce test, d'où la condition) : la fonction, aucune table d'un autre service.
            assertTrue(bool(connection, """
                    select not exists (select 1 from pg_roles where rolname = 'lingua_tracking')
                        or (has_function_privilege('lingua_tracking', 'lingua_realtime.outbox_pending()', 'EXECUTE')
                            and not has_table_privilege('lingua_tracking', 'learning.outbox_events', 'SELECT'))
                    """));
        });
    }
}
