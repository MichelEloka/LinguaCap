package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.tracking.ReportRules.Viewer;
import org.linguacap.tracking.ReportStore.NewReport;
import org.linguacap.tracking.ReportStore.ReportRow;

/**
 * Effacement et export des données de Suivi (EVO-049) contre une vraie base PostgreSQL, migrations appliquées (activé
 * par LINGUACAP_TEST_DATABASE_URL) : sort de chaque table (§5.2 du plan), rejeu sans effet, données des autres comptes
 * intactes. Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class ErasureDatabaseTest {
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

    /** Un élève, son professeur et un autre élève du même professeur, avec fils, question, avis et signalements. */
    private record World(UUID learner, UUID teacher, UUID otherLearner, UUID learnerMessage, UUID teacherMessage,
                         UUID otherThreadMessage, UUID question, ReportRow learnerReport, ReportRow teacherReport,
                         ReportRow otherReport, Viewer admin) {}

    private static World world(Connection connection) throws Exception {
        UUID learner = UUID.randomUUID();
        UUID teacher = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        Viewer admin = new Viewer(UUID.randomUUID(), "admin", false);
        UUID learnerMessage = ExchangeStore.send(connection, learner, "teacher", learner, "learner",
                "Bonjour, je m’appelle Léa.", UUID.randomUUID(), null).message().id();
        UUID teacherMessage = ExchangeStore.send(connection, learner, "teacher", teacher, "teacher", "Bonjour Léa !",
                UUID.randomUUID(), null).message().id();
        UUID otherThreadMessage = ExchangeStore.send(connection, other, "teacher", teacher, "teacher", "Bravo Marc.",
                UUID.randomUUID(), null).message().id();
        ExchangeStore.markRead(connection, learner, "teacher", learner, teacherMessage, true);
        ExchangeStore.markRead(connection, learner, "teacher", teacher, learnerMessage, false);
        ExchangeStore.markRead(connection, other, "teacher", teacher, otherThreadMessage, false);
        ExchangeRules.Anchor anchor = new ExchangeRules.Anchor("activity", null, null, "Hallo !");
        UUID question = ExchangeStore.ask(connection, new ExchangeStore.NewQuestion(learner, "de", "A1", UUID.randomUUID(),
                "hallo", "Hallo !", anchor, "library", null, "Pourquoi « heißt » ?", UUID.randomUUID()),
                OffsetDateTime.now()).question().id();
        ExchangeStore.post(connection, question, teacher, "teacher", "C’est le verbe heißen, Léa.", UUID.randomUUID());
        execute(connection, """
                insert into tracking.notifications (recipient_id, kind, title, body, link, learner_id, source_event_id)
                values (?, 'planning_updated', 'Votre planning a changé', '', '/espace', ?, ?),
                       (?, 'grading_done', 'Léa a rendu sa mission', '', '/espace', ?, ?),
                       (?, 'grading_done', 'Marc a rendu sa mission', '', '/espace', ?, ?)
                """, learner, learner, UUID.randomUUID(), teacher, learner, UUID.randomUUID(), teacher, other,
                UUID.randomUUID());
        execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, '{planning}')", learner);
        execute(connection, "insert into tracking.notification_settings (user_id, muted) values (?, '{path}')", teacher);
        execute(connection, """
                insert into tracking.reminder_checks (recipient_id, kind, day, sent)
                values (?, 'cards', current_date, true), (?, 'staff_daily', current_date, false)
                """, learner, teacher);
        execute(connection, """
                insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth)
                values (?, ?, repeat('A', 87), repeat('B', 22)), (?, ?, repeat('C', 87), repeat('D', 22))
                """, learner, "https://fcm.googleapis.com/fcm/send/" + learner, teacher,
                "https://fcm.googleapis.com/fcm/send/" + teacher);
        execute(connection, """
                insert into tracking.people (id, display_name, role) values (?, 'Léa Martin', 'learner'),
                    (?, 'Paul Prof', 'teacher'), (?, 'Marc Durand', 'learner')
                """, learner, teacher, other);
        execute(connection, """
                insert into tracking.learner_contacts (learner_id, teacher_id, reviewer_id) values (?, ?, null), (?, ?, ?)
                """, learner, teacher, other, teacher, teacher);
        ReportRow learnerReport = ReportStore.create(connection, new NewReport(learner, "learner", "content", "activity",
                "de", "A1", UUID.randomUUID(), "hallo", "Hallo !", new ExchangeRules.Anchor("activity", null, null, "Hallo !"),
                "Hallo !", "library", null, null, null, null, "{\"app\":\"1.15.0\",\"browser\":\"Firefox 133\"}",
                "Il manque la traduction du mot « Stadt ».", UUID.randomUUID()), OffsetDateTime.now()).report();
        ReportStore.reply(connection, learnerReport.id(), admin, "Merci, c’est corrigé.", UUID.randomUUID());
        ReportStore.note(connection, learnerReport.id(), admin, "Note interne : version 3.");
        ReportRow teacherReport = ReportStore.create(connection, new NewReport(teacher, "teacher", "inappropriate",
                "message", null, null, null, null, null, null, "Bonjour, je m’appelle Léa.", null, null, learnerMessage, null,
                null, "{}", "Message hors sujet.", UUID.randomUUID()), OffsetDateTime.now()).report();
        ReportStore.take(connection, teacherReport.id(), admin);
        ReportRow otherReport = ReportStore.create(connection, new NewReport(other, "learner", "bug", "screen", "de", null,
                null, null, null, null, "", "screen", null, null, null, "/espace", "{}", "Page blanche.", UUID.randomUUID()),
                OffsetDateTime.now()).report();
        ReportStore.reply(connection, otherReport.id(), new Viewer(teacher, "teacher", false), "Je transmets.",
                UUID.randomUUID());
        return new World(learner, teacher, other, learnerMessage, teacherMessage, otherThreadMessage, question,
                learnerReport, teacherReport, otherReport, admin);
    }

    @Test
    void lEffacementDUnÉlèveEffaceSesFilsEtQuestionsEtAnonymiseSesSignalements() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            UUID learner = world.learner();
            Map<String, Integer> counts = TrackingErasure.erase(connection, learner);
            assertEquals(1, counts.get("tracking.reports.excerpt"), "Extrait du message cité vidé");
            assertEquals(2, counts.get("tracking.message_reads"));
            assertEquals(2, counts.get("tracking.encouragements"), "Le fil dans les deux sens");
            assertEquals(2, counts.get("tracking.course_question_messages"));
            assertEquals(1, counts.get("tracking.course_questions"));
            assertTrue(counts.get("tracking.notifications") >= 2, "Reçus et qui la concernent (avis de réponse compris)");
            assertEquals(1, counts.get("tracking.notification_settings"));
            assertEquals(1, counts.get("tracking.reminder_checks"), "Vérifications du jour de ses rappels (EVO-062)");
            assertEquals(1, counts.get("tracking.push_subscriptions"), "Ses appareils (EVO-063)");
            assertEquals(1, counts.get("tracking.people"));
            assertEquals(1, counts.get("tracking.learner_contacts"));
            assertEquals(1, counts.get("tracking.reports"));

            assertEquals(0, count(connection, "select count(*) from tracking.encouragements where learner_id = ?", learner));
            assertEquals(0, count(connection, "select count(*) from tracking.message_reads where learner_id = ? or reader_id = ?",
                    learner, learner));
            assertEquals(0, count(connection, "select count(*) from tracking.course_questions where learner_id = ?", learner));
            assertEquals(0, count(connection, "select count(*) from tracking.notifications where recipient_id = ? or learner_id = ?",
                    learner, learner));
            assertEquals(0, count(connection, "select count(*) from tracking.people where id = ?", learner));
            assertEquals(0, count(connection, "select count(*) from tracking.learner_contacts where learner_id = ?", learner));
            assertEquals(0, count(connection, "select count(*) from tracking.reports where reporter_id = ?", learner));
            ReportRow anonymised = ReportStore.report(connection, world.learnerReport().id());
            assertNull(anonymised.reporterId());
            assertEquals("{}", anonymised.technical(), "Contexte technique vidé");
            assertEquals("Il manque la traduction du mot « Stadt ».", anonymised.text(), "Texte gardé : il décrit un contenu");
            ReportRow cited = ReportStore.report(connection, world.teacherReport().id());
            assertEquals("", cited.excerpt(), "Plus de trace du message effacé");
            assertFalse(cited.messageExists());
            assertEquals(world.teacher(), cited.reporterId());

            // Les autres comptes sont intacts.
            assertEquals(1, count(connection, "select count(*) from tracking.encouragements where id = ?",
                    world.otherThreadMessage()));
            assertEquals(1, count(connection, "select count(*) from tracking.message_reads where learner_id = ?",
                    world.otherLearner()));
            assertEquals(1, count(connection, "select count(*) from tracking.notifications where learner_id = ?",
                    world.otherLearner()));
            assertEquals(1, count(connection, "select count(*) from tracking.notification_settings where user_id = ?",
                    world.teacher()));
            assertEquals(1, count(connection, "select count(*) from tracking.reminder_checks where recipient_id = ?",
                    world.teacher()));
            assertEquals(1, count(connection, "select count(*) from tracking.push_subscriptions where user_id = ?",
                    world.teacher()));
            assertEquals(2, count(connection, "select count(*) from tracking.people where id in (?, ?)", world.teacher(),
                    world.otherLearner()));
            assertEquals(world.otherLearner(), ReportStore.report(connection, world.otherReport().id()).reporterId());

            Map<String, Integer> again = TrackingErasure.erase(connection, learner);
            assertTrue(again.values().stream().allMatch(value -> value == 0), "Rejeu sans effet : " + again);
            JsonNode export = TrackingErasure.export(connection, JSON, learner);
            for (String list : new String[] {"messages", "questions", "answers", "reports", "reportReplies", "notifications",
                    "feedback", "ratings", "npsResponses", "feedbackPrompts"}) {
                assertTrue(export.path(list).isEmpty(), "Plus rien à exporter : " + list);
            }
        });
    }

    @Test
    void lEffacementEffaceLesAvisEtAnonymiseLesNotesEtLesRecommandations() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID other = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            String module = "m-" + UUID.randomUUID().toString().substring(0, 8);
            UUID own = FeedbackStore.create(connection, new FeedbackStore.NewFeedback(learner, "learner", true, "app", null,
                    null, "Ajoutez un mode sombre.", UUID.randomUUID()), now).item().id();
            FeedbackStore.reply(connection, own, admin, "Bonne idée, c’est noté.", UUID.randomUUID(), now);
            assertTrue(FeedbackStore.claim(connection, learner, "learner", "exercise", "ex-1", now, 0).ask());
            FeedbackStore.saveRating(connection, FeedbackRules.newRating(learner, "learner", true, "module", module, "Hallo !",
                    "A1", "de", null, 2, List.of("audio"), "Le son est trop bas."), now.plusSeconds(1), 0);
            FeedbackStore.nps(connection, new FeedbackStore.NewNps(learner, "learner", true, 9, "Super.", UUID.randomUUID()),
                    now.plusSeconds(2));
            UUID others = FeedbackStore.create(connection, new FeedbackStore.NewFeedback(other, "teacher", false, "app",
                    null, null, "Merci.", UUID.randomUUID()), now).item().id();
            FeedbackStore.reply(connection, others, admin, "Avec plaisir.", UUID.randomUUID(), now);
            FeedbackStore.handle(connection, others, admin, null, now);

            ObjectNode export = TrackingErasure.export(connection, JSON, learner);
            assertEquals(3, export.path("feedback").size(), "Avis libre, commentaire de la note et de la recommandation");
            JsonNode first = export.path("feedback").get(0);
            assertEquals("Ajoutez un mode sombre.", first.path("text").asText());
            assertEquals("Bonne idée, c’est noté.", first.path("replies").get(0).path("text").asText());
            assertFalse(export.toString().contains(admin.toString()), "Aucun identifiant de l’équipe");
            assertEquals(1, export.path("ratings").size());
            assertEquals("Le son est trop bas.", export.path("ratings").get(0).path("comment").asText());
            assertEquals("audio", export.path("ratings").get(0).path("reasons").get(0).asText());
            assertEquals(9, export.path("npsResponses").get(0).path("score").asInt());
            assertEquals("Super.", export.path("npsResponses").get(0).path("comment").asText());
            assertEquals("exercise:ex-1", export.path("feedbackPrompts").get(0).path("promptKey").asText());

            Map<String, Integer> counts = TrackingErasure.erase(connection, learner);
            assertEquals(1, counts.get("tracking.ratings"), "Note anonymisée (A)");
            assertEquals(1, counts.get("tracking.nps_responses"), "Recommandation anonymisée (A)");
            assertEquals(1, counts.get("tracking.feedback_replies"), "Réponse à son avis effacée");
            assertEquals(3, counts.get("tracking.feedback"), "Ses avis effacés (E)");
            assertEquals(1, counts.get("tracking.feedback_prompts"));
            assertEquals(1, counts.get("tracking.feedback_states"));
            assertEquals(1, count(connection, """
                    select count(*) from tracking.ratings
                    where rater_id is null and target_ref = ? and rating = 2 and reasons = '{}' and feedback_id is null
                        and test_account and rater_role = 'learner' and level_code = 'A1'
                    """, module), "Chiffre, contenu, rôle et compte de test gardés ; motifs vidés");
            assertEquals(0, count(connection, "select count(*) from tracking.nps_responses where respondent_id = ?", learner));
            assertEquals(0, count(connection, "select count(*) from tracking.feedback where author_id = ?", learner));
            assertEquals(2, count(connection, "select count(*) from tracking.feedback_replies where feedback_id = ?", others),
                    "Les avis des autres sont intacts");
            assertTrue(TrackingErasure.erase(connection, learner).values().stream().allMatch(value -> value == 0));
            JsonNode erased = TrackingErasure.export(connection, JSON, learner);
            for (String list : new String[] {"feedback", "ratings", "npsResponses", "feedbackPrompts"}) {
                assertTrue(erased.path(list).isEmpty(), "Plus rien à exporter : " + list);
            }

            Map<String, Integer> staff = TrackingErasure.erase(connection, admin);
            assertEquals(2, staff.get("tracking.feedback_replies"), "Sa réponse et son « traité » restent, sans auteur");
            assertEquals(1, staff.get("tracking.feedback"), "Ne figure plus sur l’avis traité");
            assertEquals(2, count(connection, """
                    select count(*) from tracking.feedback_replies where feedback_id = ? and author_id is null
                    """, others));
            assertEquals(1, count(connection, """
                    select count(*) from tracking.feedback
                    where id = ? and status = 'handled' and handled_at is not null and handled_by is null
                    """, others));
            assertTrue(TrackingErasure.erase(connection, admin).values().stream().allMatch(value -> value == 0));
        });
    }

    @Test
    void lEffacementDUnProfesseurGardeSesMessagesAuxAutresÉlèvesEtLeRetireDesÉquipes() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            UUID teacher = world.teacher();
            Map<String, Integer> counts = TrackingErasure.erase(connection, teacher);
            assertEquals(0, counts.get("tracking.encouragements"), "Ses messages dans les fils des élèves sont gardés");
            assertEquals(2, counts.get("tracking.message_reads"), "Ses accusés de lecture");
            assertEquals(2, counts.get("tracking.learner_contacts"), "Retiré de l’équipe de deux élèves");
            assertEquals(1, counts.get("tracking.report_events"), "Sa réponse au signalement de Marc");
            assertEquals(1, count(connection, "select count(*) from tracking.encouragements where id = ? and author_id = ?",
                    world.otherThreadMessage(), teacher), "Affiché « Ancien membre de l’équipe »");
            assertEquals(1, count(connection, "select count(*) from tracking.course_question_messages where author_id = ?",
                    teacher), "Sa réponse à la question de l’élève est gardée");
            assertEquals(0, count(connection, """
                    select count(*) from tracking.learner_contacts where teacher_id = ? or reviewer_id = ?
                    """, teacher, teacher));
            assertEquals(2, count(connection, "select count(*) from tracking.learner_contacts where learner_id in (?, ?)",
                    world.learner(), world.otherLearner()));
            assertEquals(0, count(connection, "select count(*) from tracking.notifications where recipient_id = ?", teacher));
            assertNull(ReportStore.report(connection, world.teacherReport().id()).reporterId());
            assertEquals("Je transmets.", text(connection,
                    "select text from tracking.report_events where report_id = ? and kind = 'reply' and author_id is null",
                    world.otherReport().id()));
            assertTrue(TrackingErasure.erase(connection, teacher).values().stream().allMatch(value -> value == 0));
        });
    }

    @Test
    void lExportServiraLesFilsQuestionsSignalementsAvisEtRéglagesSansNoteInterne() throws Exception {
        rolledBack(connection -> {
            World world = world(connection);
            ObjectNode export = TrackingErasure.export(connection, JSON, world.learner());
            assertEquals(2, export.path("messages").size());
            assertEquals("mine", export.path("messages").get(0).path("thread").asText());
            assertEquals(1, export.path("questions").size());
            assertEquals(2, export.path("questions").get(0).path("messages").size(), "Question et réponse");
            assertEquals(0, export.path("answers").size());
            assertEquals(1, export.path("reports").size());
            JsonNode report = export.path("reports").get(0);
            assertEquals("Il manque la traduction du mot « Stadt ».", report.path("text").asText());
            assertEquals("Firefox 133", report.path("technical").path("browser").asText());
            assertEquals(1, report.path("events").size(), "Réponse visible, jamais la note interne");
            assertEquals("Merci, c’est corrigé.", report.path("events").get(0).path("text").asText());
            assertFalse(report.toString().contains(world.admin().id().toString()), "Aucun identifiant de l’équipe");
            assertTrue(export.path("notifications").size() >= 2, "Avis reçus (planning et réponse au signalement)");
            assertEquals("planning", export.path("notificationSettings").path("muted").get(0).asText());

            ObjectNode teacher = TrackingErasure.export(connection, JSON, world.teacher());
            assertEquals(2, teacher.path("messages").size(), "Messages écrits dans les fils de deux élèves");
            assertEquals("learner", teacher.path("messages").get(0).path("thread").asText());
            assertEquals(1, teacher.path("answers").size(), "Sa réponse à une question");
            assertEquals(1, teacher.path("reports").size());
            assertEquals(1, teacher.path("reportReplies").size(), "Sa réponse au signalement d’un autre");
        });
    }

    @Test
    void unSuiveurEffacéLaisseSesMessagesSansNomEtUnÉlèveEffacéPerdSesFilsDeSuiveur() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID other = UUID.randomUUID();
            UUID follower = UUID.randomUUID();
            execute(connection, """
                    insert into tracking.people (id, display_name, role) values (?, 'Léa Martin', 'learner'),
                        (?, 'Marc Durand', 'learner'), (?, 'Claire Martin', 'follower')
                    """, learner, other, follower);
            execute(connection, """
                    insert into tracking.learner_contacts (learner_id, follower_ids) values (?, array[?::uuid]), (?, array[?::uuid])
                    """, learner, follower, other, follower);
            UUID fromFollower = ExchangeStore.send(connection, learner, "follower", follower, follower, "follower",
                    "Bravo Léa !", UUID.randomUUID(), null).message().id();
            UUID fromLearner = ExchangeStore.send(connection, learner, "follower", follower, learner, "learner", "Merci !",
                    UUID.randomUUID(), null).message().id();
            ExchangeStore.send(connection, other, "follower", follower, follower, "follower", "Bonjour Marc", UUID.randomUUID(),
                    null);
            ExchangeStore.markFollowerRead(connection, learner, follower, learner, fromFollower, true);
            ExchangeStore.markFollowerRead(connection, learner, follower, follower, fromLearner, false);
            execute(connection, """
                    insert into tracking.follower_digests (follower_id, learner_id, week_start)
                    values (?, ?, date '2026-11-30'), (?, ?, date '2026-11-30')
                    """, follower, learner, follower, other);

            JsonNode export = TrackingErasure.export(connection, JSON, follower);
            assertEquals(2, export.path("messages").size(), "Export du suiveur : les messages qu’il a écrits");
            assertEquals("learner", export.path("messages").get(0).path("thread").asText());
            assertEquals("follower", export.path("messages").get(0).path("authorRole").asText());

            Map<String, Integer> counts = TrackingErasure.erase(connection, follower);
            assertEquals(0, counts.get("tracking.encouragements"), "Ses messages restent dans les fils des élèves (G)");
            assertEquals(2, counts.get("tracking.follower_message_reads"), "Ses accusés et ceux posés dans ses fils");
            assertEquals(2, counts.get("tracking.follower_digests"));
            assertEquals(1, counts.get("tracking.people"), "Son nom n’est plus connu : « Ancien suiveur »");
            assertEquals(2, counts.get("tracking.learner_contacts"), "Retiré des suiveurs des deux élèves");
            assertEquals(3, count(connection, "select count(*) from tracking.encouragements where follower_id = ?", follower));
            assertEquals(0, count(connection, "select count(*) from tracking.people where id = ?", follower));
            assertEquals(0, count(connection, """
                    select count(*) from tracking.learner_contacts where ? = any(follower_ids)
                    """, follower));
            assertEquals(2, ExchangeStore.followerPage(connection, learner, follower, null, 10).size(),
                    "Le fil reste lisible par l’élève");
            Map<String, Integer> again = TrackingErasure.erase(connection, follower);
            assertTrue(again.values().stream().allMatch(value -> value == 0), "Rejeu sans effet : " + again);

            Map<String, Integer> learnerCounts = TrackingErasure.erase(connection, learner);
            assertEquals(2, learnerCounts.get("tracking.encouragements"), "Élève effacé : ses fils de suiveur aussi (E)");
            assertEquals(0, count(connection, "select count(*) from tracking.encouragements where learner_id = ?", learner));
            assertEquals(1, count(connection, "select count(*) from tracking.encouragements where learner_id = ?", other),
                    "Le fil d’un autre élève est intact");
        });
    }
}
