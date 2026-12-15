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
 * « En ligne » (EVO-081) contre une vraie base PostgreSQL, migrations appliquées (activé par LINGUACAP_TEST_DATABASE_URL) :
 * chacun ne voit en ligne que ses contacts (l'administration voit tout le monde et n'est vue que par elle), « hors ligne »
 * et expiration après 150 s ; signal « presence » aux seuls contacts, à chaque bascule et jamais à chaque battement
 * (sauté si Realtime n'a pas créé realtime.send). Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class PresenceDatabaseTest {
    @FunctionalInterface
    private interface Work {
        void run(Connection connection) throws Exception;
    }

    private static void rolledBack(boolean realtime, Work work) throws Exception {
        try (Connection connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"))) {
            if (realtime) {
                try (var query = connection.prepareStatement(
                        "select to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null");
                     var rows = query.executeQuery()) {
                    assumeTrue(rows.next() && rows.getBoolean(1), "Realtime absent de cette base");
                }
            }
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

    /** Élève (Léa) avec professeur, correcteur et suiveur ; administration ; un inconnu. */
    private static Map<String, UUID> team(Connection connection) throws SQLException {
        Map<String, UUID> people = Map.of("lea", UUID.randomUUID(), "prof", UUID.randomUUID(), "corr", UUID.randomUUID(),
                "suiveur", UUID.randomUUID(), "admin", UUID.randomUUID(), "autre", UUID.randomUUID());
        execute(connection, "insert into tracking.learner_contacts (learner_id, teacher_id, reviewer_id, follower_ids) values (?, ?, ?, ?)",
                people.get("lea"), people.get("prof"), people.get("corr"),
                connection.createArrayOf("uuid", new Object[] {people.get("suiveur")}));
        execute(connection, "insert into tracking.people (id, display_name, role) values (?, 'Admin', 'admin')", people.get("admin"));
        return people;
    }

    /** Contacts en ligne vus par ce compte, par leur nom dans l'équipe (les inconnus de l'essai ignorés). */
    private static List<String> seen(Connection connection, Map<String, UUID> people, String viewer) throws SQLException {
        Map<UUID, String> names = people.entrySet().stream().collect(Collectors.toMap(Map.Entry::getValue, Map.Entry::getKey));
        List<String> found = new ArrayList<>();
        for (UUID id : PresenceResource.online(connection, people.get(viewer))) if (names.containsKey(id)) found.add(names.get(id));
        found.sort(null);
        return found;
    }

    private static List<String> signals(Connection connection, Map<String, UUID> people) throws SQLException {
        List<String> found = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select substring(topic from 6) as id from realtime.messages
                where topic = any(?) and event = 'change' and private and payload->>'kind' = 'presence'
                """)) {
            query.setArray(1, connection.createArrayOf("text", people.values().stream().map(id -> "user:" + id).toArray()));
            Map<String, String> names = people.entrySet().stream()
                    .collect(Collectors.toMap(entry -> entry.getValue().toString(), Map.Entry::getKey));
            try (var rows = query.executeQuery()) {
                while (rows.next()) found.add(names.get(rows.getString("id")));
            }
        }
        found.sort(null);
        return found;
    }

    private static void forget(Connection connection, Map<String, UUID> people) throws SQLException {
        try (var statement = connection.prepareStatement("delete from realtime.messages where topic = any(?)")) {
            statement.setArray(1, connection.createArrayOf("text", people.values().stream().map(id -> "user:" + id).toArray()));
            statement.executeUpdate();
        }
    }

    @Test
    void contactsOnlyAndExpiry() throws Exception {
        rolledBack(false, connection -> {
            Map<String, UUID> people = team(connection);
            for (String name : List.of("lea", "prof", "autre", "admin")) PresenceResource.beat(connection, people.get(name), true);

            assertEquals(List.of("lea"), seen(connection, people, "prof"), "Le professeur voit son élève");
            assertEquals(List.of("prof"), seen(connection, people, "lea"), "L'élève voit son professeur, pas l'administration");
            assertEquals(List.of("lea"), seen(connection, people, "suiveur"), "Le suiveur voit l'élève suivie");
            assertEquals(List.of(), seen(connection, people, "autre"), "Un inconnu ne voit personne");
            assertEquals(List.of("autre", "lea", "prof"), seen(connection, people, "admin"),
                    "L'administration voit tout le monde, sauf elle-même");

            PresenceResource.beat(connection, people.get("lea"), false);
            assertEquals(List.of(), seen(connection, people, "prof"), "Application passée en arrière-plan");

            execute(connection, "update tracking.presence set seen_at = now() - interval '200 seconds' where user_id = ?",
                    people.get("autre"));
            assertTrue(PresenceResource.sweep(connection) >= 1, "Présence expirée balayée");
            assertFalse(seen(connection, people, "admin").contains("autre"), "Plus de battement depuis 150 s : hors ligne");
        });
    }

    @Test
    void signalOnlyOnSwitch() throws Exception {
        rolledBack(true, connection -> {
            Map<String, UUID> people = team(connection);
            forget(connection, people);
            PresenceResource.beat(connection, people.get("lea"), true);
            assertEquals(List.of("admin", "corr", "prof", "suiveur"), signals(connection, people),
                    "Léa en ligne : son équipe, ses suiveurs et l'administration, ni elle ni un inconnu");

            forget(connection, people);
            PresenceResource.beat(connection, people.get("lea"), true);
            assertEquals(List.of(), signals(connection, people), "Simple battement : aucun signal");

            PresenceResource.beat(connection, people.get("lea"), false);
            assertEquals(List.of("admin", "corr", "prof", "suiveur"), signals(connection, people), "Hors ligne : signal");

            forget(connection, people);
            PresenceResource.beat(connection, people.get("prof"), true);
            assertEquals(List.of("admin", "lea"), signals(connection, people), "Le professeur en ligne : ses élèves");
        });
    }
}
