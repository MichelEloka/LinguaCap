package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Avis de la messagerie (EVO-145) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : ajout à un groupe (création, ajout), retrait par un autre, jamais à l'auteur ni à celui
 * qui part de lui-même, jamais pour un groupe tenu par une classe. Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class MessageNoticesDatabaseTest {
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

    private static int notices(Connection connection, UUID recipient, String kind) throws SQLException {
        try (var query = connection.prepareStatement(
                "select count(*) from tracking.notifications where recipient_id = ? and kind = ?")) {
            query.setObject(1, recipient);
            query.setString(2, kind);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static String link(Connection connection, UUID recipient, String kind) throws SQLException {
        try (var query = connection.prepareStatement(
                "select link from tracking.notifications where recipient_id = ? and kind = ? order by created_at desc limit 1")) {
            query.setObject(1, recipient);
            query.setString(2, kind);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    @Test
    void lesMembresAjoutésOuRetirésParUnAutreLApprennent() throws Exception {
        rolledBack(connection -> {
            UUID owner = UUID.randomUUID();
            UUID ana = UUID.randomUUID();
            UUID ben = UUID.randomUUID();
            UUID cleo = UUID.randomUUID();
            GroupStore.GroupRow group = GroupStore.create(connection, owner, GroupRules.GROUP, "Révisions du jeudi", null,
                    List.of(ana, ben), UUID.randomUUID());
            assertEquals(1, notices(connection, ana, MessageNotices.ADDED_KIND), "Ajoutée à la création");
            assertEquals(1, notices(connection, ben, MessageNotices.ADDED_KIND));
            assertEquals(0, notices(connection, owner, MessageNotices.ADDED_KIND), "Jamais au créateur");
            assertEquals("/espace/messages?onglet=groupes&groupe=" + group.id(), link(connection, ana, MessageNotices.ADDED_KIND));

            GroupStore.addMembers(connection, group.id(), owner, List.of(cleo, ana));
            assertEquals(1, notices(connection, cleo, MessageNotices.ADDED_KIND), "Ajoutée ensuite");
            assertEquals(1, notices(connection, ana, MessageNotices.ADDED_KIND), "Déjà membre : aucun nouvel avis");

            GroupStore.removeMember(connection, group.id(), owner, ben);
            assertEquals(1, notices(connection, ben, MessageNotices.REMOVED_KIND), "Retiré par le propriétaire");
            assertEquals("/espace/messages?onglet=groupes", link(connection, ben, MessageNotices.REMOVED_KIND));
            GroupStore.removeMember(connection, group.id(), cleo, cleo);
            assertEquals(0, notices(connection, cleo, MessageNotices.REMOVED_KIND), "Départ de soi-même : aucun avis");
            GroupStore.addMembers(connection, group.id(), owner, List.of(ben));
            assertEquals(2, notices(connection, ben, MessageNotices.ADDED_KIND), "Ajouté de nouveau : nouvel avis");
        });
    }

    @Test
    void unGroupeTenuParUneClasseSuitSesMembresSansAvis() throws Exception {
        rolledBack(connection -> {
            UUID teacher = UUID.randomUUID();
            UUID ana = UUID.randomUUID();
            UUID classId = UUID.randomUUID();
            GroupStore.sync(connection, GroupRules.CLASS, classId, "Classe A2", teacher,
                    List.of(new GroupStore.Wanted(ana, GroupRules.MEMBER)));
            GroupStore.sync(connection, GroupRules.CLASS, classId, "Classe A2", teacher, List.of());
            assertEquals(0, notices(connection, ana, MessageNotices.ADDED_KIND));
            assertEquals(0, notices(connection, ana, MessageNotices.REMOVED_KIND));
        });
    }
}
