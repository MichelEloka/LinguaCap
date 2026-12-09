package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.common.Outbox;
import org.linguacap.tracking.ExchangeStore.Sent;

/**
 * Échanges contre une vraie base PostgreSQL, migrations appliquées (activé par LINGUACAP_TEST_DATABASE_URL, comme
 * TrackingDatabaseTest) : idempotence et débits des messages et des questions, accusé de lecture, compatibilité des
 * encouragements, import des avis (curseurs propres, sans doublon, sans avis rétroactif) et verrou d'import unique.
 * Chaque essai s'exécute dans une transaction annulée, sauf le verrou (deux connexions, rien n'est écrit).
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class ExchangeDatabaseTest {
    private static final ObjectMapper JSON = new ObjectMapper();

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

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static String text(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) query.setObject(index + 1, parameters[index]);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    @Test
    void unClientIdRejouéRenvoieLeMêmeMessageEtLe21eMessageEn10MinutesEstRefusé() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            UUID clientId = UUID.randomUUID();
            Sent first = ExchangeStore.send(connection, learner, "teacher", learner, "learner", "Bonjour !", clientId, null);
            assertFalse(first.replay());
            Sent again = ExchangeStore.send(connection, learner, "teacher", learner, "learner", "Bonjour !", clientId, null);
            assertTrue(again.replay(), "Répétition : 200 et le même message");
            assertEquals(first.message().id(), again.message().id());
            assertEquals(409, status(() -> ExchangeStore.send(connection, learner, "team", learner, "learner", "x", clientId, null)),
                    "Le même clientId dans un autre fil");
            for (int index = 1; index < 20; index++) {
                ExchangeStore.send(connection, learner, "team", learner, "learner", "Message " + index, UUID.randomUUID(), null);
            }
            assertEquals(409, status(() -> ExchangeStore.send(connection, learner, "team", learner, "learner", "21e",
                    UUID.randomUUID(), null)), "21e message en 10 minutes");
            Sent replayAfterLimit = ExchangeStore.send(connection, learner, "teacher", learner, "learner", "Bonjour !", clientId, null);
            assertTrue(replayAfterLimit.replay(), "Une répétition n’est pas comptée dans le débit");
            ExchangeStore.send(connection, learner, "teacher", teacher, "teacher", "Bravo Awa", UUID.randomUUID(), null);
        });
    }

    @Test
    void lesEncouragementsNeMontrentQueLePersonnelEtLaRepriseIgnoreLesMessagesDeLÉlève() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            ExchangeStore.send(connection, learner, "teacher", teacher, "teacher", "On reprend ?", null, null);
            ExchangeStore.send(connection, learner, "teacher", learner, "learner", "Oui, merci !", UUID.randomUUID(), null);
            ExchangeStore.send(connection, learner, "team", learner, "learner", "Question de compte", UUID.randomUUID(), null);
            assertEquals("teacher teacher", text(connection, """
                    select string_agg(channel || ' ' || author_role, ',') from tracking.encouragements
                    where learner_id = ? and channel = 'teacher' and author_role <> 'learner'
                    """, learner), "Forme historique : messages du personnel du canal teacher");
            // Un message ancien (avant P2, valeurs par défaut) reste un message du professeur, canal teacher.
            try (var legacy = connection.prepareStatement(
                    "insert into tracking.encouragements (learner_id, author_id, text) values (?, ?, 'Courage')")) {
                legacy.setObject(1, learner);
                legacy.setObject(2, teacher);
                legacy.executeUpdate();
            }
            assertEquals("2", text(connection, """
                    select count(*) from tracking.encouragements where learner_id = ? and channel = 'teacher' and author_role = 'teacher'
                    """, learner));
            // L'élève n'est jamais auteur sous un autre rôle, et un rôle d'élève est toujours l'élève.
            try (var forged = connection.prepareStatement("savepoint forged")) {
                forged.execute();
            }
            assertThrows(SQLException.class, () -> {
                try (var insert = connection.prepareStatement("""
                        insert into tracking.encouragements (learner_id, author_id, text, author_role) values (?, ?, 'x', 'learner')
                        """)) {
                    insert.setObject(1, learner);
                    insert.setObject(2, teacher);
                    insert.executeUpdate();
                }
            });
            try (var undo = connection.prepareStatement("rollback to savepoint forged")) {
                undo.execute();
            }
            TrackingSync sync = new TrackingSync();
            sync.json = JSON;
            UUID enrollment = UUID.randomUUID();
            ObjectNode activity = JSON.createObjectNode().put("enrollmentId", enrollment.toString())
                    .put("sessionId", UUID.randomUUID().toString()).put("activityId", "lecon").put("completed", true);
            UUID eventId = UUID.randomUUID();
            try (var log = connection.prepareStatement("""
                    insert into tracking.event_log (event_id, producer, sequence, type, occurred_at, learner_id, subject_kind,
                        subject_id, data) values (?, 'learning', ?, 'learning.activity_progressed', now() + interval '1 hour', ?,
                        'session', 's', ?::jsonb)
                    """)) {
                log.setObject(1, eventId);
                log.setLong(2, -Math.abs(eventId.getLeastSignificantBits() % 1_000_000_000L) - 1);
                log.setObject(3, learner);
                log.setString(4, activity.toString());
                log.executeUpdate();
            }
            sync.apply(connection, new TrackingSync.Event(eventId, "learning.activity_progressed",
                    OffsetDateTime.now().plusHours(1), learner, activity));
            assertEquals("teacher:true,teacher:true,learner:false,learner:false", text(connection, """
                    select string_agg(author_role || ':' || (resumed_at is not null), ',' order by sent_at)
                    from tracking.encouragements where learner_id = ?
                    """, learner), "La reprise ne suit que les messages du personnel (l'ancien message, à now(), vient d'abord)");
        });
    }

    @Test
    void lAccuséDeLectureNAvanceJamaisEnArrièreEtCompteLesNonLus() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            Sent one = ExchangeStore.send(connection, learner, "teacher", learner, "learner", "Un", UUID.randomUUID(), null);
            Sent two = ExchangeStore.send(connection, learner, "teacher", learner, "learner", "Deux", UUID.randomUUID(), null);
            ExchangeStore.send(connection, learner, "teacher", teacher, "teacher", "Réponse", UUID.randomUUID(), null);
            assertEquals(2, ExchangeStore.unread(connection, List.of(learner), "teacher", teacher, false));
            assertEquals(1, ExchangeStore.unread(connection, List.of(learner), null, learner, true));
            assertEquals(0, ExchangeStore.markRead(connection, learner, "teacher", teacher, two.message().id(), false));
            assertEquals(0, ExchangeStore.markRead(connection, learner, "teacher", teacher, one.message().id(), false),
                    "Relire un message plus ancien ne fait pas reculer la lecture");
            assertEquals(404, status(() -> ExchangeStore.markRead(connection, learner, "team", teacher, two.message().id(), false)),
                    "Un message d'un autre fil");
            assertEquals(0, ExchangeStore.unread(connection, List.of(UUID.randomUUID()), "teacher", teacher, false));
        });
    }

    @Test
    void uneQuestionRejouéeGardeSonIdentifiantEtLesDébitsSontAppliqués() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            UUID version = UUID.randomUUID();
            ExchangeRules.Anchor anchor = new ExchangeRules.Anchor("question", "q1", 0, "Wie heißt die Frau?");
            UUID clientId = UUID.randomUUID();
            ExchangeStore.NewQuestion question = new ExchangeStore.NewQuestion(learner, "de", "A1", version, "hallo",
                    "Hallo !", anchor, "library", null, "Pourquoi « heißt » ?", clientId);
            OffsetDateTime now = OffsetDateTime.now();
            ExchangeStore.Asked asked = ExchangeStore.ask(connection, question, now);
            assertFalse(asked.replay());
            assertEquals("open", asked.question().status());
            assertEquals(asked.question().id(), ExchangeStore.ask(connection, question, now).question().id(),
                    "clientId rejoué : la même question");
            for (int index = 0; index < 4; index++) {
                ExchangeStore.ask(connection, withClient(question, UUID.randomUUID()), now);
            }
            assertEquals(409, status(() -> ExchangeStore.ask(connection, withClient(question, UUID.randomUUID()), now)),
                    "6e question ouverte sur le même élément");
            UUID id = asked.question().id();
            ExchangeStore.Posted answer = ExchangeStore.post(connection, id, teacher, "teacher", "Verbe heißen.", UUID.randomUUID());
            assertEquals("answered", answer.question().status());
            assertEquals(2, answer.question().messages().size());
            UUID relance = UUID.randomUUID();
            assertEquals("open", ExchangeStore.post(connection, id, learner, "learner", "Je n’ai pas compris.", relance)
                    .question().status());
            assertTrue(ExchangeStore.post(connection, id, learner, "learner", "Je n’ai pas compris.", relance).replay());
            assertEquals(3, ExchangeStore.question(connection, id).messages().size(), "La relance rejouée n'est pas doublée");
            ExchangeStore.ask(connection, withAnchor(question, new ExchangeRules.Anchor("activity", null, null, "Hallo !")), now);
        });
    }

    private static ExchangeStore.NewQuestion withClient(ExchangeStore.NewQuestion question, UUID clientId) {
        return new ExchangeStore.NewQuestion(question.learnerId(), question.languageId(), question.levelCode(),
                question.trackVersionId(), question.activityId(), question.activityTitle(), question.anchor(), question.context(),
                question.sessionId(), question.text(), clientId);
    }

    private static ExchangeStore.NewQuestion withAnchor(ExchangeStore.NewQuestion question, ExchangeRules.Anchor anchor) {
        return new ExchangeStore.NewQuestion(question.learnerId(), question.languageId(), question.levelCode(),
                question.trackVersionId(), question.activityId(), question.activityTitle(), anchor, question.context(),
                question.sessionId(), question.text(), UUID.randomUUID());
    }

    // --- Import des avis --------------------------------------------------------------------------------------------

    /** Producteur simulé : un lot d'événements par producteur, servi après n'importe quel curseur. */
    private static final class Pages implements NotificationFeed.Source {
        final Map<String, List<ObjectNode>> events = new HashMap<>();
        final Map<String, Outbox.Cursor> asked = new HashMap<>();
        long tx = 900_000;

        void add(String producer, String type, UUID learnerId, OffsetDateTime at, ObjectNode data) {
            ObjectNode event = JSON.createObjectNode().put("eventId", UUID.randomUUID().toString()).put("type", type)
                    .put("version", 1).put("producer", producer).put("occurredAt", at.toString());
            event.putObject("subject").put("kind", "account").put("id", learnerId.toString());
            event.put("learnerId", learnerId.toString());
            event.set("data", data);
            events.computeIfAbsent(producer, key -> new ArrayList<>()).add(event);
        }

        @Override
        public JsonNode page(String producer, Outbox.Cursor from, int limit) {
            asked.put(producer, from);
            ObjectNode page = JSON.createObjectNode();
            ArrayNode items = page.putArray("items");
            long sequence = 0;
            for (ObjectNode event : events.getOrDefault(producer, List.of())) {
                items.addObject().put("sequence", ++sequence).put("tx", tx).set("event", event);
            }
            page.put("last", sequence);
            page.put("cursor", items.isEmpty() ? from.toString() : tx + ":" + sequence);
            return page;
        }
    }

    @Test
    void lImportDesAvisAvanceSesPropresCurseursSansToucherAuxPointsDeRepriseNiDoubler() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            OffsetDateTime start = OffsetDateTime.now().minusHours(1);
            try (var setup = connection.prepareStatement("""
                    update tracking.notification_cursors set created_at = ?, last_tx = 0, last_sequence = 0, pulled_at = null
                    """)) {
                setup.setObject(1, start);
                setup.executeUpdate();
            }
            try (var person = connection.prepareStatement(
                    "insert into tracking.people (id, display_name, role) values (?, 'Awa', 'learner'), (?, 'Marie Weber', 'teacher')")) {
                person.setObject(1, learner);
                person.setObject(2, teacher);
                person.executeUpdate();
            }
            String checkpoints = text(connection,
                    "select string_agg(producer || ':' || last_tx || ':' || last_sequence, ',' order by producer) from tracking.checkpoints");
            String journal = text(connection, "select count(*) from tracking.event_log");
            Pages pages = new Pages();
            pages.add("identity", "identity.teacher_assigned", learner, start.minusDays(30),
                    JSON.createObjectNode().put("teacherId", teacher.toString()));
            pages.add("learning", "learning.plan_validated", learner, start.minusMinutes(5),
                    JSON.createObjectNode().put("revision", 2).put("actorId", teacher.toString()));
            pages.add("learning", "learning.plan_validated", learner, start.plusMinutes(5),
                    JSON.createObjectNode().put("revision", 3).put("actorId", teacher.toString()));
            pages.add("learning", "learning.goal_paused", learner, start.plusMinutes(6),
                    JSON.createObjectNode().put("actorId", learner.toString()));

            NotificationFeed.Result result = NotificationFeed.pass(connection, pages, versionId -> null, false);
            assertEquals(4, result.imported());
            assertEquals(2, result.created(), "Avant la mise en service : aucun avis (l'équipe est tout de même retenue)");
            assertEquals(teacher.toString(), text(connection,
                    "select teacher_id::text from tracking.learner_contacts where learner_id = ?", learner));
            assertEquals("planning_updated", text(connection,
                    "select string_agg(kind, ',') from tracking.notifications where recipient_id = ?", learner),
                    "Le professeur a changé le planning : l'élève est prévenu");
            assertEquals("Awa a mis son parcours en pause", text(connection,
                    "select string_agg(title, ',') from tracking.notifications where recipient_id = ?", teacher),
                    "L'élève a mis en pause : le professeur est prévenu");
            assertEquals("900000:1,900000:3,0:0", text(connection, """
                    select string_agg(last_tx || ':' || last_sequence, ',' order by array_position(array['identity','learning','assessment'], producer))
                    from tracking.notification_cursors
                    """), "Curseurs propres avancés (assessment : lot vide, curseur inchangé)");
            assertEquals(checkpoints, text(connection,
                    "select string_agg(producer || ':' || last_tx || ':' || last_sequence, ',' order by producer) from tracking.checkpoints"),
                    "Les points de reprise des projections ne bougent pas");
            assertEquals(journal, text(connection, "select count(*) from tracking.event_log"), "Le journal du Suivi ne bouge pas");

            NotificationFeed.Result again = NotificationFeed.pass(connection, pages, versionId -> null, false);
            assertEquals(0, again.created(), "Un lot relu ne crée aucun doublon");
            assertEquals(new Outbox.Cursor(900_000, 3), pages.asked.get("learning"), "La lecture reprend au curseur propre");
            NotificationFeed.Result fresh = NotificationFeed.pass(connection, pages, versionId -> null, true);
            assertEquals(0, fresh.imported(), "À la lecture, un producteur lu il y a moins de 10 s n'est pas relu");
        });
    }

    @Test
    void unProducteurEnÉchecGardeSonCurseurEtLesAutresAttendentLÉquipe() throws Exception {
        rolledBack(connection -> {
            try (var setup = connection.prepareStatement(
                    "update tracking.notification_cursors set last_tx = 7, last_sequence = 7, pulled_at = null, failures = 0")) {
                setup.executeUpdate();
            }
            NotificationFeed.Source down = (producer, from, limit) -> {
                if ("identity".equals(producer)) throw new IllegalStateException("injoignable");
                ObjectNode empty = JSON.createObjectNode();
                empty.putArray("items");
                return empty.put("last", from.sequence()).put("cursor", from.toString());
            };
            NotificationFeed.Result result = NotificationFeed.pass(connection, down, versionId -> null, false);
            assertEquals(Map.of("identity", "IllegalStateException"), result.errors());
            assertTrue(result.more(), "Apprentissage et Évaluations attendent le passage suivant");
            assertEquals("identity:7:7:1,learning:7:7:0", text(connection, """
                    select string_agg(producer || ':' || last_tx || ':' || last_sequence || ':' || failures, ',' order by producer)
                    from tracking.notification_cursors where producer in ('identity', 'learning')
                    """));
        });
    }

    @Test
    void unSeulImportÀLaFois() throws Exception {
        try (Connection first = open(); Connection second = open()) {
            first.setAutoCommit(false);
            second.setAutoCommit(false);
            try {
                assertTrue(NotificationFeed.tryLock(first));
                assertFalse(NotificationFeed.tryLock(second), "Un import concurrent n'est pas lancé");
                first.commit();
                assertTrue(NotificationFeed.tryLock(second), "Le verrou est rendu à la fin de la transaction");
            } finally {
                first.rollback();
                second.rollback();
            }
        }
    }

    @Test
    void lesAvisMasquésSontFiltrésParCatégorie() throws Exception {
        rolledBack(connection -> {
            UUID recipient = UUID.randomUUID();
            try (var insert = connection.prepareStatement("""
                    insert into tracking.notifications (recipient_id, kind, title, link) values
                    (?, 'planning_updated', 'A', '/espace/planning'), (?, 'grading_mission', 'B', '/espace/bibliotheque')
                    """)) {
                insert.setObject(1, recipient);
                insert.setObject(2, recipient);
                insert.executeUpdate();
            }
            assertEquals("1", text(connection, """
                    select count(*) from tracking.notifications
                    where recipient_id = ? and read_at is null and not (split_part(kind, '_', 1) = any(?::text[]))
                    """, recipient, connection.createArrayOf("text", new Object[] {"planning"})));
        });
    }
}
