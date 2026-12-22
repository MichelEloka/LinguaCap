package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.ReportRules.Viewer;
import org.linguacap.tracking.ReportStore.NewReport;
import org.linguacap.tracking.ReportStore.ReportRow;

/**
 * Signalements contre une vraie base PostgreSQL, migrations appliquées (activé par LINGUACAP_TEST_DATABASE_URL) :
 * débits, rejeu, avis au signaleur, compte de la cloche, portée de la permission Catalogue (jamais l'examen) et
 * masquage d'un message. Chaque essai s'exécute dans une transaction annulée.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class ReportDatabaseTest {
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

    private static int count(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) query.setObject(index + 1, parameters[index]);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static NewReport activity(UUID reporter, String role, String category, String activityId, String context) {
        ExchangeRules.Anchor anchor = new ExchangeRules.Anchor("block", "b:0a1b2c3d", 2, "Ich wohne in Berlin.");
        return new NewReport(reporter, role, category, "activity", "de", "A1", "exam".equals(context) ? null : UUID.randomUUID(),
                activityId, "Hallo", anchor, anchor.excerpt(), context, null, null, null, null, "{\"app\":\"1.15.0\"}",
                "Il manque un mot.", UUID.randomUUID());
    }

    private static NewReport screen(UUID reporter, String path) {
        return new NewReport(reporter, "learner", "bug", "screen", "de", null, null, null, null, null, "", "screen", null,
                null, null, path, "{}", "La page reste blanche.", UUID.randomUUID());
    }

    private static NewReport withClient(NewReport report, UUID clientId) {
        return new NewReport(report.reporterId(), report.reporterRole(), report.category(), report.targetKind(),
                report.languageId(), report.levelCode(), report.trackVersionId(), report.activityId(), report.activityTitle(),
                report.anchor(), report.excerpt(), report.context(), report.sessionId(), report.messageId(),
                report.questionMessageId(), report.screen(), report.technical(), report.text(), clientId);
    }

    @Test
    void le11eSignalementDuJourEstRefuséEtUnClientIdRejouéRenvoieLeMême() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            NewReport first = screen(learner, "/espace/seance/:id");
            ReportStore.Created created = ReportStore.create(connection, first, now);
            assertFalse(created.replay());
            assertEquals("new", created.report().status());
            for (int index = 1; index < ReportRules.PER_DAY; index++) {
                ReportStore.create(connection, screen(learner, "/espace/ecran-" + index), now);
            }
            ReportStore.Created again = ReportStore.create(connection, first, now);
            assertTrue(again.replay(), "clientId rejoué : 200 et le même signalement, hors débit");
            assertEquals(created.report().id(), again.report().id());
            assertEquals(409, status(() -> ReportStore.create(connection, screen(learner, "/espace/autre"), now)),
                    "11e signalement du jour");
            assertEquals(10, count(connection, "select count(*) from tracking.reports where reporter_id = ?", learner));
            assertTrue(created.report().number() > 0, "Numéro lisible");

            UUID other = UUID.randomUUID();
            NewReport element = activity(other, "learner", "content", "hallo", "library");
            for (int index = 0; index < ReportRules.OPEN_PER_ELEMENT; index++) {
                ReportStore.create(connection, withClient(element, UUID.randomUUID()), now);
            }
            assertEquals(409, status(() -> ReportStore.create(connection, withClient(element, UUID.randomUUID()), now)),
                    "4e signalement ouvert sur le même élément");
        });
    }

    @Test
    void uneRéponseCréeUnAvisAuSignaleurJamaisÀSonAuteurEtUneNoteAucun() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            Viewer admin = new Viewer(UUID.randomUUID(), "admin", false);
            ReportRow report = ReportStore.create(connection, activity(learner, "learner", "content", "hallo", "session"),
                    OffsetDateTime.now()).report();
            assertFalse(report.unseen(), "Rien de nouveau pour son auteur à l’envoi");
            UUID clientId = UUID.randomUUID();
            ReportStore.Replied replied = ReportStore.reply(connection, report.id(), admin, "Merci, nous regardons.", clientId);
            assertFalse(replied.replay());
            assertEquals("in_progress", replied.report().status(), "Une réponse prend en charge un signalement nouveau");
            assertEquals(admin.id(), replied.report().assigneeId());
            assertTrue(replied.report().unseen(), "Réponse non vue du signaleur");
            assertTrue(ReportStore.reply(connection, report.id(), admin, "Merci, nous regardons.", clientId).replay());
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'report_answered'
                      and link = ? and title like '%n° ' || ? || '%'
                    """, learner, ReportRules.link(report.id()), String.valueOf(report.number())), "Un avis, sans doublon");
            assertEquals(0, count(connection, "select count(*) from tracking.notifications where recipient_id = ?", admin.id()),
                    "Jamais d’avis à l’auteur de la réponse");
            ReportStore.note(connection, report.id(), admin, "Voir la version 3.");
            assertEquals(1, count(connection, "select count(*) from tracking.notifications where recipient_id = ?", learner),
                    "Une note interne ne crée pas d’avis");
            ReportRow resolved = ReportStore.resolve(connection, report.id(), admin, "fixed", null, null);
            assertEquals("resolved", resolved.status());
            assertEquals("fixed", resolved.resolution());
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'report_resolved'
                    """, learner));
            assertEquals(409, status(() -> ReportStore.resolve(connection, report.id(), admin, "fixed", null, null)));
            assertEquals("in_progress", ReportStore.reopen(connection, report.id(), admin).status());
            ReportStore.markSeen(connection, report.id(), learner);
            assertFalse(ReportStore.report(connection, report.id()).unseen());
            assertEquals(404, status(() -> ReportStore.markSeen(connection, report.id(), admin.id())));
            List<ReportStore.EventRow> events = ReportStore.events(connection, report.id());
            assertEquals(List.of("reply", "note", "status", "status"), events.stream().map(ReportStore.EventRow::kind).toList());
            assertFalse(events.get(1).visibleToReporter());

            // L'administration qui répond à son propre signalement ne reçoit pas d'avis.
            ReportRow own = ReportStore.create(connection, screen(admin.id(), "/espace/admin"), OffsetDateTime.now()).report();
            ReportStore.reply(connection, own.id(), admin, "Noté.", UUID.randomUUID());
            assertEquals(0, count(connection, "select count(*) from tracking.notifications where recipient_id = ?", admin.id()));
        });
    }

    @Test
    void laClocheCompteLesNouveauxEtCeuxPrisEnChargeParLAppelantDansSaPortée() throws Exception {
        rolledBack(connection -> {
            Viewer admin = new Viewer(UUID.randomUUID(), "admin", false);
            Viewer otherAdmin = new Viewer(UUID.randomUUID(), "admin", false);
            Viewer catalogue = new Viewer(UUID.randomUUID(), "staff", true);
            Viewer teacher = new Viewer(UUID.randomUUID(), "teacher", false);
            int adminBefore = ReportStore.todo(connection, admin);
            int catalogueBefore = ReportStore.todo(connection, catalogue);
            UUID learner = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            ReportRow content = ReportStore.create(connection, activity(learner, "learner", "content", "hallo", "session"),
                    now).report();
            ReportStore.create(connection, activity(learner, "learner", "bug", "hallo", "session"), now);
            ReportStore.create(connection, screen(learner, "/espace"), now);
            assertEquals(adminBefore + 3, ReportStore.todo(connection, admin));
            assertEquals(catalogueBefore + 1, ReportStore.todo(connection, catalogue), "Contenus et supports seulement");
            assertEquals(0, ReportStore.todo(connection, teacher));
            ReportStore.take(connection, content.id(), otherAdmin);
            assertEquals(adminBefore + 2, ReportStore.todo(connection, admin), "Pris en charge par un autre");
            assertEquals(catalogueBefore, ReportStore.todo(connection, catalogue));
            ReportStore.take(connection, content.id(), admin);
            assertEquals(adminBefore + 3, ReportStore.todo(connection, admin), "Pris en charge par l’appelant");
            assertEquals(409, status(() -> {
                ReportStore.reject(connection, content.id(), admin, null);
                ReportStore.take(connection, content.id(), admin);
            }), "Clos : à rouvrir d’abord");
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'report_resolved'
                    """, learner), "Rejet : un avis au signaleur");
        });
    }

    @Test
    void unSignalementPendantUnExamenEstAcceptéEtInvisibleDesComptesCatalogue() throws Exception {
        rolledBack(connection -> {
            Viewer admin = new Viewer(UUID.randomUUID(), "admin", false);
            Viewer catalogue = new Viewer(UUID.randomUUID(), "staff", true);
            int catalogueTodo = ReportStore.todo(connection, catalogue);
            ReportStore.Counts catalogueCounts = ReportStore.counts(connection, catalogue, "queue");
            UUID learner = UUID.randomUUID();
            NewReport part = new NewReport(learner, "learner", "content", "activity", "de", "A2", null, "a2-passage-teil-2",
                    null, ReportRules.unverifiedAnchor("block", null, 1, "Teil 2 · Hören : Aufgabe 3"),
                    "Teil 2 · Hören : Aufgabe 3", "exam", null, null, null, "/espace/examen/:id", "{}",
                    "La consigne de l’exercice 3 ne correspond pas à l’audio.", UUID.randomUUID());
            ReportStore.Created created = ReportStore.create(connection, part, OffsetDateTime.now());
            assertFalse(created.replay(), "Signaler reste permis pendant l’épreuve");
            assertEquals("exam", created.report().context());
            assertEquals("Teil 2 · Hören : Aufgabe 3", created.report().excerpt());
            ReportRow screen = ReportStore.create(connection, new NewReport(learner, "learner", "media", "screen", "de",
                    null, null, null, null, null, "Teil 1 · Lesen", "exam", null, null, null, "/espace/examen/:id", "{}",
                    "Le son ne démarre pas.", UUID.randomUUID()), OffsetDateTime.now()).report();

            List<UUID> queue = ReportStore.list(connection, catalogue, "queue", null, null, 200).stream()
                    .map(ReportRow::id).toList();
            assertFalse(queue.contains(created.report().id()), "Absent de la file des comptes Catalogue");
            assertFalse(queue.contains(screen.id()));
            assertEquals(catalogueTodo, ReportStore.todo(connection, catalogue), "Absent de leur cloche");
            assertEquals(catalogueCounts, ReportStore.counts(connection, catalogue, "queue"));
            List<UUID> adminQueue = ReportStore.list(connection, admin, "queue", "new", "content", 200).stream()
                    .map(ReportRow::id).toList();
            assertTrue(adminQueue.contains(created.report().id()), "Servi à l’administration");
            assertTrue(ReportStore.list(connection, new Viewer(learner, "learner", false), "mine", null, null, 200).stream()
                    .anyMatch(row -> row.id().equals(created.report().id())), "Suivi par son auteur");
        });
    }

    @Test
    void leMasquageCacheLeMessageEtClôtLesSignalementsOuvertsSurCeMessage() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            UUID otherReporter = UUID.randomUUID();
            Viewer admin = new Viewer(UUID.randomUUID(), "admin", false);
            UUID message = ExchangeStore.send(connection, learner, "teacher", teacher, "teacher", "Message déplacé.",
                    UUID.randomUUID(), null).message().id();
            NewReport report = new NewReport(learner, "learner", "inappropriate", "message", null, null, null, null, null,
                    null, "Message déplacé.", null, null, message, null, null, "{}", "Ce message me met mal à l’aise.",
                    UUID.randomUUID());
            ReportRow first = ReportStore.create(connection, report, OffsetDateTime.now()).report();
            ReportRow second = ReportStore.create(connection, new NewReport(otherReporter, "admin", "inappropriate",
                    "message", null, null, null, null, null, null, "Message déplacé.", null, null, message, null, null, "{}",
                    "À modérer.", UUID.randomUUID()), OffsetDateTime.now()).report();
            assertTrue(first.messageExists());
            assertNull(first.messageHiddenAt());

            ReportRow hidden = ReportStore.hideMessage(connection, first.id(), admin);
            assertNotNull(hidden.messageHiddenAt());
            assertEquals("resolved", hidden.status());
            assertEquals("moderated", hidden.resolution());
            assertEquals("moderated", ReportStore.report(connection, second.id()).resolution(), "Tous les signalements du message");
            assertEquals(1, count(connection, """
                    select count(*) from tracking.encouragements where id = ? and hidden_at is not null and hidden_by = ?
                    """, message, admin.id()));
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'report_resolved'
                    """, learner));
            ReportStore.hideMessage(connection, first.id(), admin);
            assertEquals(2, count(connection, "select count(*) from tracking.report_events where kind = 'status'"
                    + " and resolution = 'moderated' and report_id in (?, ?)", first.id(), second.id()),
                    "Rejouable sans effet");
            assertEquals(1, count(connection, "select count(*) from tracking.notifications where recipient_id = ?", learner));
            assertEquals(admin.id(), ReportStore.report(connection, first.id()).assigneeId());
            // EVO-145 : l'auteur du message (le professeur) l'apprend, une fois, sans le texte, lien vers la conversation.
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'account_message_hidden'
                      and title = 'Votre message a été masqué' and link = ? and body not like '%déplacé%'
                    """, teacher, "/espace/messages?fil=" + learner + "/teacher"), "Avis à l'auteur, rejoué sans doublon");
            assertEquals(0, count(connection, "select count(*) from tracking.notifications where recipient_id = ?", admin.id()),
                    "Jamais à qui masque");
        });
    }

    @Test
    void uneRéponseMasquéeÀUneQuestionResteServieÀLAdministrationSeule() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            UUID teacher = UUID.randomUUID();
            Viewer admin = new Viewer(UUID.randomUUID(), "admin", false);
            ExchangeRules.Anchor anchor = new ExchangeRules.Anchor("activity", null, null, "Hallo !");
            ExchangeStore.QuestionRow question = ExchangeStore.ask(connection, new ExchangeStore.NewQuestion(learner, "de",
                    "A1", UUID.randomUUID(), "hallo", "Hallo !", anchor, "library", null, "Pourquoi ?", UUID.randomUUID()),
                    OffsetDateTime.now()).question();
            UUID answer = ExchangeStore.post(connection, question.id(), teacher, "teacher", "Réponse déplacée.",
                    UUID.randomUUID()).question().messages().get(1).id();
            ReportRow report = ReportStore.create(connection, new NewReport(learner, "learner", "inappropriate",
                    "question_message", "de", "A1", question.trackVersionId(), "hallo", "Hallo !", null,
                    "Réponse déplacée.", null, null, null, answer, null, "{}", "Réponse blessante.", UUID.randomUUID()),
                    OffsetDateTime.now()).report();
            ReportStore.hideMessage(connection, report.id(), admin);
            ExchangeStore.QuestionMessageRow hidden = ExchangeStore.question(connection, question.id()).messages().get(1);
            assertTrue(hidden.hidden(), "Les autres lecteurs voient « Message masqué par la modération »");
            assertEquals(1, count(connection, "select count(*) from tracking.course_question_messages where id = ?"
                    + " and hidden_by = ?", answer, admin.id()));
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'account_message_hidden'
                      and link = '/espace/questions'
                    """, teacher), "EVO-145 : l'auteur de la réponse l'apprend");
        });
    }

    // --- Retours des testeurs (EVO-058) -------------------------------------------------------------------------------

    private static NewReport feature(UUID tester, String category, String featureId) {
        return NewReport.feature(tester, "learner", category, featureId, null, "{}",
                "idea".equals(category) ? "Ajouter un filtre." : "Le bouton ne répond pas.", UUID.randomUUID());
    }

    private static String unique(String prefix) {
        return prefix + UUID.randomUUID().toString().substring(0, 8);
    }

    @Test
    void lesRetoursDesTesteursOntLeursDébitsEtSortentDeLaFileEtDeMesSignalements() throws Exception {
        rolledBack(connection -> {
            UUID tester = UUID.randomUUID();
            Viewer testerView = new Viewer(tester, "learner", false);
            Viewer admin = new Viewer(UUID.randomUUID(), "admin", false);
            Viewer catalogue = new Viewer(UUID.randomUUID(), "staff", true);
            OffsetDateTime now = OffsetDateTime.now();
            int adminTodo = ReportStore.todo(connection, admin);
            int feedbackTodo = TestStore.todo(connection).feedback();
            String start = unique("learner.seances.f");
            for (int index = 0; index < ReportRules.PER_DAY; index++) {
                ReportStore.create(connection, screen(tester, "/espace/ecran-" + index), now);
            }
            ReportRow bug = ReportStore.create(connection, feature(tester, "bug", start), now).report();
            assertEquals("feature", bug.targetKind());
            assertEquals(start, bug.featureId());
            assertEquals("new", bug.status());
            ReportRow idea = ReportStore.create(connection, feature(tester, "idea", start), now).report();
            ReportStore.create(connection, feature(tester, "idea", start), now);
            assertEquals(409, status(() -> ReportStore.create(connection, feature(tester, "bug", start), now)),
                    "4e retour ouvert (bogue et idées ensemble) sur la même fonctionnalité");
            String other = unique("learner.seances.g");
            ReportStore.create(connection, feature(tester, "bug", other), now);
            assertEquals(409, status(() -> ReportStore.create(connection, screen(tester, "/espace/autre"), now)),
                    "Les retours de test ne comptent pas dans les 10 signalements du jour, qui restent bornés");

            List<UUID> mine = ReportStore.list(connection, testerView, "mine", null, null, 200).stream()
                    .map(ReportRow::id).toList();
            assertEquals(ReportRules.PER_DAY, mine.size(), "« Mes signalements » sans les retours de test");
            assertFalse(mine.contains(bug.id()));
            List<ReportRow> feedback = ReportStore.list(connection, testerView, "mine", true, null, null, 200);
            assertEquals(4, feedback.size(), "target=feature : ses retours seulement");
            assertEquals(new ReportStore.Counts(4, 0), ReportStore.counts(connection, testerView, "mine", true));
            assertEquals(new ReportStore.Counts(ReportRules.PER_DAY, 0), ReportStore.counts(connection, testerView, "mine"));
            assertEquals(2, ReportStore.list(connection, testerView, "mine", true, null, "idea", 200).size());

            assertFalse(ReportStore.list(connection, admin, "queue", null, null, 200).stream()
                    .anyMatch(row -> row.id().equals(bug.id())), "File des signalements sans les retours");
            assertTrue(ReportStore.list(connection, admin, "queue", true, "new", null, 200).stream()
                    .anyMatch(row -> row.id().equals(idea.id())), "File des retours : administration");
            assertEquals(0, ReportStore.list(connection, catalogue, "queue", true, null, null, 200).size(),
                    "Jamais la permission Catalogue");
            assertEquals(adminTodo + ReportRules.PER_DAY, ReportStore.todo(connection, admin),
                    "Cloche « Signalements » sans les retours de test");
            assertEquals(feedbackTodo + 4, TestStore.todo(connection).feedback(), "Cloche « Tests » : les retours nouveaux");
            ReportStore.take(connection, bug.id(), admin);
            assertEquals(feedbackTodo + 3, TestStore.todo(connection).feedback(), "Pris en charge : plus nouveau");
        });
    }

    @Test
    void auPlusCentRetoursDeTestParJour() throws Exception {
        rolledBack(connection -> {
            UUID tester = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            String prefix = unique("common.essai.f");
            for (int index = 0; index < ReportRules.FEATURE_PER_DAY; index++) {
                ReportStore.create(connection, feature(tester, "idea", prefix + "x" + index), now);
            }
            assertEquals(409, status(() -> ReportStore.create(connection, feature(tester, "idea", prefix + "y"), now)),
                    "101e retour du jour");
            ReportStore.create(connection, screen(tester, "/espace"), now);
        });
    }

    @Test
    void lesAvisDUnRetourMènentÀLEspaceTestsEtUnBogueCorrigéEstÀRetester() throws Exception {
        rolledBack(connection -> {
            UUID tester = UUID.randomUUID();
            Viewer admin = new Viewer(UUID.randomUUID(), "admin", false);
            OffsetDateTime now = OffsetDateTime.now();
            String featureId = unique("learner.seances.f");
            String link = ReportRules.featureLink(featureId);
            NewReport failure = feature(tester, "bug", featureId);
            TestStore.Verdict ko = TestStore.ko(connection, failure, now);
            assertFalse(ko.report().replay());
            assertEquals("ko", ko.result().verdict());
            assertEquals(featureId, ko.result().featureId());
            TestStore.Verdict again = TestStore.ko(connection, failure, now);
            assertTrue(again.report().replay(), "clientId rejoué : le même retour");
            assertEquals(ko.report().report().id(), again.report().report().id());
            assertEquals(1, count(connection, "select count(*) from tracking.reports where reporter_id = ?", tester));
            UUID reportId = ko.report().report().id();

            ReportStore.reply(connection, reportId, admin, "Nous regardons.", UUID.randomUUID());
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'report_answered'
                      and title = 'Réponse de l’équipe à votre retour de test' and link = ?
                    """, tester, link));
            ReportStore.resolve(connection, reportId, admin, "fixed", null, null);
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'report_resolved'
                      and title = 'Corrigé : à retester' and link like '/espace/tests%'
                    """, tester));
            assertEquals(List.of("retest"), TestStore.results(connection, tester).stream()
                    .map(TestStore.ResultRow::verdict).toList(), "Corrigé : à retester");

            // Une idée corrigée ne change pas le verdict ; un bogue rejeté est « clos ».
            TestStore.verdict(connection, tester, "learner", featureId, TestStore.OK);
            ReportRow idea = ReportStore.create(connection, feature(tester, "idea", featureId), now).report();
            ReportStore.resolve(connection, idea.id(), admin, "fixed", null, null);
            assertEquals("ok", TestStore.results(connection, tester).get(0).verdict());
            ReportRow other = ReportStore.create(connection, feature(tester, "bug", featureId), now).report();
            ReportStore.reject(connection, other.id(), admin, null);
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'report_resolved'
                      and title = 'Retour de test clos'
                    """, tester));
            assertEquals("ok", TestStore.results(connection, tester).get(0).verdict());

            // Verdict d'un testeur effacé entre-temps : la clôture réussit sans rien remettre à retester.
            UUID gone = UUID.randomUUID();
            ReportRow orphan = ReportStore.create(connection, feature(gone, "bug", featureId), now).report();
            ReportStore.resolve(connection, orphan.id(), admin, "fixed", null, null);
            assertEquals(0, TestStore.results(connection, gone).size());
        });
    }
}
