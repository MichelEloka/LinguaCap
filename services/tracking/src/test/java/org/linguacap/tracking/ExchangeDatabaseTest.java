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
import java.util.concurrent.ConcurrentHashMap;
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
        /** Lots demandés : les producteurs sont lus en parallèle. */
        final Map<String, Outbox.Cursor> asked = new ConcurrentHashMap<>();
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

    // --- Canal follower (EVO-022) -----------------------------------------------------------------------------------

    private static void rejected(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var savepoint = connection.prepareStatement("savepoint rejected")) {
            savepoint.execute();
        }
        assertThrows(SQLException.class, () -> {
            try (var insert = connection.prepareStatement(sql)) {
                for (int index = 0; index < parameters.length; index++) insert.setObject(index + 1, parameters[index]);
                insert.executeUpdate();
            }
        }, sql);
        try (var undo = connection.prepareStatement("rollback to savepoint rejected")) {
            undo.execute();
        }
    }

    @Test
    void deuxSuiveursOntDeuxFilsAvecLeursPropresAccusésDeLecture() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID claire = UUID.randomUUID();
            UUID paul = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            UUID clientId = UUID.randomUUID();
            Sent fromClaire = ExchangeStore.send(connection, learner, "follower", claire, claire, "follower", "Bravo Léa !",
                    clientId, null);
            assertEquals(claire, fromClaire.message().followerId());
            Sent replay = ExchangeStore.send(connection, learner, "follower", claire, claire, "follower", "Bravo Léa !",
                    clientId, null);
            assertTrue(replay.replay(), "clientId rejoué : le même message");
            assertEquals(fromClaire.message().id(), replay.message().id());
            assertEquals(409, status(() -> ExchangeStore.send(connection, learner, "follower", paul, claire, "follower", "x",
                    clientId, null)), "Le même clientId pour un autre fil : 409");
            Sent toClaire = ExchangeStore.send(connection, learner, "follower", claire, learner, "learner", "Merci Claire",
                    UUID.randomUUID(), null);
            Sent fromPaul = ExchangeStore.send(connection, learner, "follower", paul, paul, "follower", "Courage !",
                    UUID.randomUUID(), null);
            ExchangeStore.send(connection, learner, "teacher", teacher, "teacher", "Bonjour Léa", null, null);
            assertEquals(null, ExchangeStore.send(connection, learner, "team", learner, "learner", "Compte", UUID.randomUUID(),
                    null).message().followerId(), "Hors canal follower : aucun suiveur");

            List<ExchangeStore.ThreadRow> threads = ExchangeStore.followerThreads(connection, learner, null, learner, true);
            assertEquals(2, threads.size(), "Un fil par suiveur");
            Map<UUID, ExchangeStore.ThreadRow> byFollower = new HashMap<>();
            for (ExchangeStore.ThreadRow row : threads) byFollower.put(row.followerId(), row);
            assertEquals(2, byFollower.get(claire).count());
            assertEquals(1, byFollower.get(claire).unread());
            assertEquals(toClaire.message().id(), byFollower.get(claire).last().id());
            assertEquals(1, byFollower.get(paul).unread());
            assertEquals(2, ExchangeStore.followerUnread(connection, List.of(learner), null, learner, true));
            assertEquals(1, ExchangeStore.unread(connection, List.of(learner), null, learner, true),
                    "Les fils de suiveur ne comptent pas dans les autres canaux");

            assertEquals(0, ExchangeStore.markFollowerRead(connection, learner, claire, learner, fromClaire.message().id(), true));
            assertEquals(1, ExchangeStore.followerUnread(connection, List.of(learner), null, learner, true),
                    "Le fil de Paul reste non lu");
            assertEquals(1, ExchangeStore.followerUnread(connection, List.of(learner), claire, claire, false),
                    "Claire n’a pas lu la réponse de Léa");
            assertEquals(0, ExchangeStore.followerUnread(connection, List.of(learner), paul, paul, false));
            assertEquals(0, ExchangeStore.markFollowerRead(connection, learner, claire, claire, toClaire.message().id(), false));
            assertEquals(2, ExchangeStore.followerReads(connection, learner, claire).size(), "Lu par l’élève et par Claire");
            assertTrue(ExchangeStore.followerReads(connection, learner, paul).isEmpty(), "Accusés distincts par fil");
            assertEquals(404, status(() -> ExchangeStore.markFollowerRead(connection, learner, paul, learner,
                    fromClaire.message().id(), true)), "Message d’un autre fil : 404");
            assertEquals("0", text(connection, "select count(*) from tracking.message_reads where learner_id = ?", learner),
                    "Les accusés des fils de suiveur restent dans leur table");
            assertEquals(List.of("Bravo Léa !", "Merci Claire"), ExchangeStore.followerPage(connection, learner, claire, null, 10)
                    .stream().map(ExchangeStore.MessageRow::text).toList(), "Du plus ancien au plus récent");
            assertEquals(1, ExchangeStore.followerThreads(connection, null, paul, paul, false).size(),
                    "Liste du suiveur : ses fils seulement");
            assertEquals(fromPaul.message().id(), ExchangeStore.followerThreads(connection, null, paul, paul, false).get(0)
                    .last().id());

            // La base refuse un message de suiveur sans fil, du personnel dans un fil de suiveur, ou au nom d'un autre.
            rejected(connection, """
                    insert into tracking.encouragements (learner_id, author_id, text, channel, author_role)
                    values (?, ?, 'x', 'follower', 'follower')
                    """, learner, claire);
            rejected(connection, """
                    insert into tracking.encouragements (learner_id, author_id, text, channel, author_role, follower_id)
                    values (?, ?, 'x', 'follower', 'teacher', ?)
                    """, learner, teacher, claire);
            rejected(connection, """
                    insert into tracking.encouragements (learner_id, author_id, text, channel, author_role, follower_id)
                    values (?, ?, 'x', 'follower', 'follower', ?)
                    """, learner, paul, claire);
            rejected(connection, """
                    insert into tracking.encouragements (learner_id, author_id, text, channel, author_role, follower_id)
                    values (?, ?, 'x', 'teacher', 'teacher', ?)
                    """, learner, teacher, claire);
            rejected(connection, """
                    insert into tracking.follower_message_reads (learner_id, follower_id, reader_id, read_until)
                    values (?, ?, ?, now())
                    """, learner, claire, teacher);
        });
    }

    @Test
    void lesLiensDeSuiviTiennentLaListeDesSuiveursDeLÉlève() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID claire = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            ObjectNode linked = JSON.createObjectNode().put("followerId", claire.toString()).put("learnerId", learner.toString());
            OffsetDateTime at = OffsetDateTime.parse("2026-12-09T10:00:00Z");
            NotificationFeed.updateContacts(connection, new TrackingSync.Event(UUID.randomUUID(), "identity.follower_linked",
                    at, learner, linked));
            NotificationFeed.updateContacts(connection, new TrackingSync.Event(UUID.randomUUID(), "identity.follower_linked",
                    at, learner, linked));
            assertEquals(List.of(claire), NotificationFeed.contacts(connection, learner).followerIds(), "Sans doublon au rejeu");
            NotificationFeed.updateContacts(connection, new TrackingSync.Event(UUID.randomUUID(), "identity.teacher_assigned",
                    at, learner, JSON.createObjectNode().put("teacherId", teacher.toString())));
            NotificationFeed.Contacts contacts = NotificationFeed.contacts(connection, learner);
            assertEquals(teacher, contacts.teacherId());
            assertEquals(List.of(claire), contacts.followerIds(), "Le rattachement d’un professeur garde les suiveurs");
            NotificationFeed.updateContacts(connection, new TrackingSync.Event(UUID.randomUUID(), "identity.follower_unlinked",
                    at, learner, linked));
            assertTrue(NotificationFeed.contacts(connection, learner).followerIds().isEmpty());
        });
    }
}
