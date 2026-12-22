package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.tracking.ClassStore.ClassMemberRow;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Classes projetées dans Suivi (EVO-120, plan §1.3) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : projection rejouable des événements identity.class_* (création, membres, niveau,
 * responsable, archivage), membres d'une classe active seulement, fonction lingua_realtime.class_audience, effacement.
 * Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class ClassStoreTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final OffsetDateTime T0 = OffsetDateTime.parse("2026-12-28T09:00:00Z");

    private static Event event(String type, ObjectNode data, int minute) {
        return new Event(UUID.randomUUID(), type, T0.plusMinutes(minute), null, data,
                UUID.fromString(data.path("classId").asText()), null);
    }

    private static String text(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            SchoolStore.bind(query, parameters);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    @Test
    void projectionRejouableEtMembresDUneClasseActive() throws Exception {
        try (Connection connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"))) {
            connection.setAutoCommit(false);
            try {
                UUID classId = UUID.randomUUID();
                UUID owner = UUID.randomUUID();
                UUID learner = UUID.randomUUID();
                UUID school = UUID.randomUUID();
                ObjectNode created = JSON.createObjectNode().put("classId", classId.toString()).put("name", "B1 · objectif")
                        .put("schoolId", school.toString()).put("mode", "reached").put("levelCode", "B1")
                        .put("ownerId", owner.toString());
                ObjectNode ownerIn = JSON.createObjectNode().put("classId", classId.toString()).put("memberId", owner.toString())
                        .put("role", "teacher").put("className", "B1 · objectif");
                ObjectNode learnerIn = JSON.createObjectNode().put("classId", classId.toString())
                        .put("memberId", learner.toString()).put("role", "learner");
                List<Event> events = List.of(event("identity.class_created", created, 0),
                        event("identity.class_member_added", ownerIn, 1), event("identity.class_member_added", learnerIn, 2),
                        event("identity.class_level_changed", JSON.createObjectNode().put("classId", classId.toString())
                                .put("from", "B1").put("to", "A2"), 3));
                // Rejouée deux fois (reprise d'un lot), la projection ne change pas.
                for (int round = 0; round < 2; round++) for (Event event : events) ClassStore.apply(connection, event);
                assertEquals("A2", text(connection, "select level_code from tracking.classes where id = ?", classId));
                assertEquals("reached", text(connection, "select mode from tracking.classes where id = ?", classId));
                List<ClassMemberRow> members = ClassStore.members(connection, classId);
                assertEquals(List.of(owner, learner), members.stream().map(ClassMemberRow::profileId).toList(),
                        "professeurs d'abord");
                assertEquals("2", text(connection, "select cardinality(lingua_realtime.class_audience(?))", classId));
                // Archivée : plus de membres servis ; rétablie : de nouveau.
                ClassStore.apply(connection, event("identity.class_archived",
                        JSON.createObjectNode().put("classId", classId.toString()).put("reason", "manual"), 4));
                assertTrue(ClassStore.members(connection, classId).isEmpty());
                ClassStore.apply(connection, event("identity.class_restored",
                        JSON.createObjectNode().put("classId", classId.toString()), 5));
                assertEquals(2, ClassStore.members(connection, classId).size());
                // Nouveau responsable, puis départ de l'élève.
                UUID heir = UUID.randomUUID();
                ObjectNode updated = JSON.createObjectNode().put("classId", classId.toString()).put("ownerId", heir.toString())
                        .put("name", "Groupe du soir");
                updated.putArray("fields").add("ownerId").add("name");
                ClassStore.apply(connection, event("identity.class_updated", updated, 6));
                assertEquals(heir.toString(), text(connection, "select owner_id from tracking.classes where id = ?", classId));
                assertEquals("Groupe du soir", text(connection, "select name from tracking.classes where id = ?", classId));
                ClassStore.apply(connection, event("identity.class_member_removed", JSON.createObjectNode()
                        .put("classId", classId.toString()).put("memberId", learner.toString()).put("reason", "left_school"), 7));
                assertEquals(1, ClassStore.members(connection, classId).size());
                // Effacement d'un compte : ses adhésions projetées.
                assertEquals(1, ClassStore.erase(connection, owner));
                assertTrue(ClassStore.members(connection, classId).isEmpty());
                // Un événement de membre arrivé avant la création crée une ligne minimale.
                UUID early = UUID.randomUUID();
                ClassStore.apply(connection, event("identity.class_member_added", JSON.createObjectNode()
                        .put("classId", early.toString()).put("memberId", learner.toString()).put("role", "learner")
                        .put("className", "Atelier"), 8));
                assertEquals("Atelier", text(connection, "select name from tracking.classes where id = ?", early));
                assertNull(text(connection, "select level_code from tracking.classes where id = ?", early));
            } finally {
                connection.rollback();
            }
        }
    }
}
