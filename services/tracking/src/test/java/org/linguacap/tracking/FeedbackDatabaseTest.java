package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.FeedbackStore.FeedbackRow;
import org.linguacap.tracking.FeedbackStore.RatingRow;

/**
 * Avis et notes (EVO-091) contre une vraie base PostgreSQL, migrations appliquées (activé par
 * LINGUACAP_TEST_DATABASE_URL) : contraintes, avis libres (débit du jour, rejeu), notes (une par contenu, commentaire
 * lié, source de l'invitation, 100 écritures par jour), invitations décidées sous verrou (deux demandes simultanées n'en
 * montrent qu'une), note de recommandation, réponse, « traité » et réouverture avec leurs avis, cloche de
 * l'administration. Chaque essai s'exécute dans une transaction annulée, sauf celui des demandes simultanées (lignes
 * effacées à la fin).
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql:.+")
class FeedbackDatabaseTest {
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

    private static String text(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) query.setObject(index + 1, parameters[index]);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    /** SQLSTATE de l'instruction refusée (point de sauvegarde : la transaction continue). */
    private static String refused(Connection connection, String sql, Object... parameters) throws SQLException {
        var savepoint = connection.setSavepoint();
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
            return null;
        } catch (SQLException error) {
            return error.getSQLState();
        } finally {
            connection.rollback(savepoint);
        }
    }

    private static String unique(String prefix) {
        return prefix + UUID.randomUUID().toString().substring(0, 8);
    }

    private static FeedbackStore.NewFeedback app(UUID author, String text) {
        return new FeedbackStore.NewFeedback(author, "learner", false, "app", null, null, text, UUID.randomUUID());
    }

    private static FeedbackStore.NewRating rating(UUID rater, String kind, String ref, int value, List<String> reasons,
                                                  String comment) {
        return FeedbackRules.newRating(rater, "learner", false, kind, ref, "Titre " + ref, "B1", "de", null, value,
                reasons, comment);
    }

    @Test
    void lesContraintesGardentLesFormesDuContrat() throws Exception {
        rolledBack(connection -> {
            UUID author = UUID.randomUUID();
            UUID client = UUID.randomUUID();
            String insert = """
                    insert into tracking.feedback (author_id, author_role, kind, area, text, client_id)
                    values (?, ?, ?, ?, ?, ?)
                    """;
            assertNull(refused(connection, insert, author, "learner", "app", null, "Bien", client));
            execute(connection, insert, author, "learner", "app", null, "Bien", client);
            assertEquals("23505", refused(connection, insert, author, "learner", "app", null, "Encore", client),
                    "Un clientId par auteur");
            assertEquals("23514", refused(connection, insert, author, "learner", "feature", null, "Bien", UUID.randomUUID()),
                    "Rubrique exigée pour feature");
            assertEquals("23514", refused(connection, insert, author, "learner", "app", "learner.cartes", "Bien",
                    UUID.randomUUID()), "Pas de rubrique hors feature");
            assertEquals("23514", refused(connection, insert, author, "super", "app", null, "Bien", UUID.randomUUID()));
            assertEquals("23514", refused(connection, insert, author, "learner", "app", null, "   ", UUID.randomUUID()));
            assertEquals("23514", refused(connection, insert, author, "learner", "app", null, "x".repeat(1001),
                    UUID.randomUUID()));
            assertEquals("23514", refused(connection, """
                    insert into tracking.feedback (author_id, author_role, kind, text, client_id, status)
                    values (?, 'learner', 'app', 'Bien', ?, 'handled')
                    """, author, UUID.randomUUID()), "Traité : date exigée");

            String rate = """
                    insert into tracking.ratings (rater_id, rater_role, target_kind, target_ref, target_title, rating, reasons,
                        source)
                    values (?, 'learner', ?, ?, 'Titre', ?, ?::text[], 'manual')
                    """;
            assertEquals("23514", refused(connection, rate, author, "module", "m1", 4, "{audio}"),
                    "Motifs : note de 3 ou moins");
            assertEquals("23514", refused(connection, rate, author, "module", "m1", 2, "{boring}"));
            assertEquals("23514", refused(connection, rate, author, "module", "m1", 6, "{}"));
            assertEquals("23514", refused(connection, rate, author, "exam", "final-b1", 3, "{}"));
            assertEquals("23514", refused(connection, rate, author, "feature", "cartes", 3, "{}"));
            assertEquals("23514", refused(connection, rate, author, "lesson", "m1", 3, "{}"));
            execute(connection, rate, author, "exam", "passage-b1-final", 2, "{too_hard,audio}");
            assertEquals("23505", refused(connection, rate, author, "exam", "passage-b1-final", 5, "{}"),
                    "Une note par compte et par contenu");

            assertEquals("23514", refused(connection, """
                    insert into tracking.nps_responses (respondent_id, respondent_role, score, client_id)
                    values (?, 'learner', 11, ?)
                    """, author, UUID.randomUUID()));
            assertEquals("23514", refused(connection, """
                    insert into tracking.nps_responses (respondent_id, respondent_role, score, client_id)
                    values (?, 'staff', 9, ?)
                    """, author, UUID.randomUUID()), "Élève, professeur, suiveur");
            assertEquals("23514", refused(connection, """
                    insert into tracking.feedback_prompts (user_id, prompt_key, shown_at) values (?, 'lesson:m1', now())
                    """, author));
            assertNull(refused(connection, """
                    insert into tracking.feedback_prompts (user_id, prompt_key, shown_at)
                    values (?, 'nps:2026-12-16', now()), (?, 'feature:learner.cartes', now()), (?, 'exam:blanc-1', now())
                    """, author, author, author));
        });
    }

    private static void execute(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    @Test
    void cinqAvisParJourEtUnClientIdRejouéRendLeMêmeAvis() throws Exception {
        rolledBack(connection -> {
            UUID author = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            FeedbackStore.NewFeedback first = app(author, "Très clair.");
            FeedbackStore.Created created = FeedbackStore.create(connection, first, now);
            assertFalse(created.replay());
            assertEquals("new", created.item().status());
            assertTrue(created.item().number() > 0);
            assertNull(created.item().rating());
            FeedbackStore.create(connection, new FeedbackStore.NewFeedback(author, "learner", true, "feature",
                    "learner.cartes", "/espace/cartes", "Les cartes sont lentes.", UUID.randomUUID()), now);
            // Le commentaire d'une note ne compte pas dans les 5 avis libres.
            FeedbackStore.saveRating(connection, rating(author, "module", unique("m-"), 2, List.of(), "Trop long."), now, 14);
            for (int n = 0; n < 3; n++) FeedbackStore.create(connection, app(author, "Avis " + n), now);
            assertEquals(409, status(() -> FeedbackStore.create(connection, app(author, "Un de trop"), now)));
            FeedbackStore.Created replay = FeedbackStore.create(connection, first, now);
            assertTrue(replay.replay(), "Rejeu hors débit");
            assertEquals(created.item().id(), replay.item().id());
            assertEquals(1, count(connection, "select count(*) from tracking.feedback where author_id = ? and test_account",
                    author));
            assertFalse(FeedbackStore.create(connection, app(UUID.randomUUID(), "Autre compte"), now).replay(),
                    "Débit propre à chaque compte");
            assertEquals(6, FeedbackStore.mine(connection, author, 200).size(), "5 avis libres et un commentaire de note");
        });
    }

    @Test
    void uneNoteParContenuAvecSonCommentaireEtSaSource() throws Exception {
        rolledBack(connection -> {
            UUID rater = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            String module = unique("m-");
            OffsetDateTime now = OffsetDateTime.now();
            RatingRow first = FeedbackStore.saveRating(connection, rating(rater, "module", module, 2, List.of("audio"),
                    "Le son est trop bas."), now, 14);
            assertEquals("manual", first.source());
            assertEquals(List.of("audio"), first.reasons());
            assertEquals("Le son est trop bas.", first.comment());
            assertNotNull(first.feedbackId());
            FeedbackRow linked = FeedbackStore.feedback(connection, first.feedbackId());
            assertEquals("rating", linked.kind());
            assertEquals(module, linked.rating().targetRef());
            assertEquals(2, linked.rating().rating());
            assertEquals(List.of("audio"), linked.rating().reasons());

            RatingRow second = FeedbackStore.saveRating(connection, FeedbackRules.newRating(rater, "learner", false, "module",
                    module, "Titre " + module, null, null, null, 5, null, null), now.plusMinutes(1), 14);
            assertEquals(first.id(), second.id(), "Une note par compte et par contenu");
            assertEquals(5, second.rating());
            assertEquals(List.of(), second.reasons());
            assertEquals("Le son est trop bas.", second.comment(), "Sans commentaire : l'avis lié reste tel quel");
            assertEquals("B1", second.levelCode(), "Niveau gardé s'il n'est pas renvoyé");
            assertEquals(1, count(connection, "select count(*) from tracking.ratings where rater_id = ?", rater));

            FeedbackStore.handle(connection, first.feedbackId(), admin, null, now.plusMinutes(2));
            FeedbackStore.saveRating(connection, rating(rater, "module", module, 4, List.of(), "Le son est trop bas."),
                    now.plusMinutes(3), 14);
            assertEquals("handled", FeedbackStore.feedback(connection, first.feedbackId()).status(),
                    "Même commentaire : l'avis reste traité");
            FeedbackStore.saveRating(connection, rating(rater, "module", module, 4, List.of(), "C’est mieux maintenant."),
                    now.plusMinutes(4), 14);
            FeedbackRow reopened = FeedbackStore.feedback(connection, first.feedbackId());
            assertEquals("new", reopened.status(), "Commentaire modifié : remis à traiter");
            assertNull(reopened.handledAt());
            assertNull(reopened.handledBy());
            assertEquals("C’est mieux maintenant.", reopened.text());

            // Note donnée après une invitation montrée : source prompt, invitation suivie.
            String exam = "blanc-" + unique("s");
            assertTrue(FeedbackStore.claim(connection, rater, "learner", "exam", exam, now.plusDays(2), 14).ask());
            RatingRow prompted = FeedbackStore.saveRating(connection, rating(rater, "exam", exam, 3, List.of("too_hard"),
                    null), now.plusDays(2).plusMinutes(5), 14);
            assertEquals("prompt", prompted.source());
            assertNull(prompted.feedbackId());
            assertEquals(1, count(connection, """
                    select count(*) from tracking.feedback_prompts where user_id = ? and prompt_key = ? and answered_at is not null
                    """, rater, "exam:" + exam));
            RatingRow edited = FeedbackStore.saveRating(connection, rating(rater, "exam", exam, 4, List.of(), null),
                    now.plusDays(3), 14);
            assertEquals("prompt", edited.source(), "Une note déjà donnée garde sa source");
            assertEquals(2, FeedbackStore.ratingsOf(connection, rater, 2000).size());
        });
    }

    @Test
    void centÉcrituresDeNotesParJour() throws Exception {
        rolledBack(connection -> {
            UUID rater = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            FeedbackStore.saveRating(connection, rating(rater, "module", unique("m-"), 4, List.of(), null), now, 14);
            execute(connection, "update tracking.feedback_states set ratings_written = 100 where user_id = ?", rater);
            String refusedModule = unique("m-");
            assertEquals(409, status(() -> FeedbackStore.saveRating(connection, rating(rater, "module", refusedModule, 4,
                    List.of(), null), now, 14)));
            assertEquals(0, count(connection, "select count(*) from tracking.ratings where rater_id = ? and target_ref = ?",
                    rater, refusedModule));
            execute(connection, "update tracking.feedback_states set ratings_day = ratings_day - 1 where user_id = ?", rater);
            FeedbackStore.saveRating(connection, rating(rater, "module", unique("m-"), 4, List.of(), null), now, 14);
            assertEquals(1, count(connection, "select ratings_written from tracking.feedback_states where user_id = ?", rater),
                    "Nouveau jour : compteur remis à 1");
        });
    }

    @Test
    void lesInvitationsSontDécidéesParLeServeur() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            String module = unique("m-");
            FeedbackStore.Decision first = FeedbackStore.claim(connection, learner, "learner", "module", module, now, 14);
            assertTrue(first.ask());
            assertEquals("module:" + module, first.promptKey());
            assertFalse(FeedbackStore.claim(connection, learner, "learner", "module", module, now.plusDays(2), 14).ask(),
                    "Une fois par contenu");
            assertFalse(FeedbackStore.claim(connection, learner, "learner", "module", unique("m-"), now.plusHours(1), 14)
                    .ask(), "Une invitation par 20 h");
            assertFalse(FeedbackStore.claim(connection, learner, "learner", "course", "de-b1", now.plusDays(1), 14).ask(),
                    "Jamais un cours");
            assertNull(FeedbackStore.claim(connection, learner, "learner", "course", "de-b1", now.plusDays(1), 14)
                    .promptKey());
            assertEquals(1, count(connection, "select count(*) from tracking.feedback_prompts where user_id = ?", learner),
                    "Un refus ne laisse aucune trace");
            UUID teacher = UUID.randomUUID();
            assertFalse(FeedbackStore.claim(connection, teacher, "teacher", "module", module, now, 14).ask(),
                    "Ne peut pas noter : ask false, jamais 403");

            // Note de recommandation : date atteinte (N = 0), jamais le jour d'une autre invitation.
            UUID follower = UUID.randomUUID();
            FeedbackStore.Decision nps = FeedbackStore.claim(connection, follower, "follower", "nps", null, now, 0);
            assertTrue(nps.ask());
            assertTrue(nps.promptKey().startsWith("nps:"));
            assertFalse(FeedbackStore.claim(connection, follower, "follower", "nps", null, now.plusDays(2), 0).ask(),
                    "Suivante dans 90 jours");
            UUID busy = UUID.randomUUID();
            assertTrue(FeedbackStore.claim(connection, busy, "learner", "module", unique("m-"), now, 0).ask());
            assertFalse(FeedbackStore.claim(connection, busy, "learner", "nps", null, now, 0).ask(),
                    "Jamais le jour d'une autre invitation");
            UUID fresh = UUID.randomUUID();
            assertFalse(FeedbackStore.claim(connection, fresh, "learner", "nps", null, now, 14).ask(),
                    "14 jours après la première visite");
            assertTrue(FeedbackStore.claim(connection, fresh, "learner", "nps", null, now.plusDays(15), 14).ask());
            assertFalse(FeedbackStore.claim(connection, UUID.randomUUID(), "staff", "nps", null, now, 0).ask());
        });
    }

    @Test
    void deuxDemandesSimultanéesNeMontrentQuUneInvitation() throws Exception {
        UUID learner = UUID.randomUUID();
        String module = unique("m-");
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        Callable<Boolean> claim = () -> {
            try (Connection connection = open()) {
                connection.setAutoCommit(false);
                start.await();
                try {
                    boolean ask = FeedbackStore.claim(connection, learner, "learner", "module", module,
                            OffsetDateTime.now(), 14).ask();
                    connection.commit();
                    return ask;
                } catch (SQLException | RuntimeException error) {
                    connection.rollback();
                    throw error;
                }
            }
        };
        try {
            List<Future<Boolean>> results = new ArrayList<>();
            results.add(pool.submit(claim));
            results.add(pool.submit(claim));
            start.countDown();
            int asked = 0;
            for (Future<Boolean> result : results) if (result.get(30, TimeUnit.SECONDS)) asked++;
            assertEquals(1, asked, "Une seule invitation montrée");
            try (Connection connection = open()) {
                assertEquals(1, count(connection, "select count(*) from tracking.feedback_prompts where user_id = ?", learner));
            }
        } finally {
            pool.shutdownNow();
            try (Connection connection = open()) {
                execute(connection, "delete from tracking.feedback_prompts where user_id = ?", learner);
                execute(connection, "delete from tracking.feedback_states where user_id = ?", learner);
            }
        }
    }

    @Test
    void laNoteDeRecommandationEstRejouableEtCalmePendant80Jours() throws Exception {
        rolledBack(connection -> {
            UUID learner = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            assertTrue(FeedbackStore.claim(connection, learner, "learner", "nps", null, now, 0).ask());
            UUID client = UUID.randomUUID();
            FeedbackStore.NpsCreated created = FeedbackStore.nps(connection, new FeedbackStore.NewNps(learner, "learner",
                    false, 9, "J’adore les cartes.", client), now.plusMinutes(1));
            assertFalse(created.replay());
            assertEquals(9, created.response().score());
            assertEquals("J’adore les cartes.", created.response().comment());
            FeedbackStore.NpsCreated replay = FeedbackStore.nps(connection, new FeedbackStore.NewNps(learner, "learner",
                    false, 3, null, client), now.plusMinutes(2));
            assertTrue(replay.replay());
            assertEquals(created.response().id(), replay.response().id());
            assertEquals(409, status(() -> FeedbackStore.nps(connection, new FeedbackStore.NewNps(learner, "learner", false,
                    7, null, UUID.randomUUID()), now.plusDays(79))));
            assertEquals(1, count(connection, """
                    select count(*) from tracking.feedback_prompts
                    where user_id = ? and prompt_key like 'nps:%' and answered_at is not null
                    """, learner), "Invitation suivie");
            FeedbackRow comment = FeedbackStore.mine(connection, learner, 200).get(0);
            assertEquals("nps", comment.kind());
            assertEquals(9, comment.npsScore());
            assertTrue(Math.abs(Duration.between(now.plusMinutes(1), FeedbackStore.lastNps(connection, learner))
                    .toMillis()) < 1000, "Dernière réponse");
            assertFalse(FeedbackStore.nps(connection, new FeedbackStore.NewNps(learner, "learner", false, 8, null,
                    UUID.randomUUID()), now.plusDays(81)).replay());
        });
    }

    @Test
    void répondreTraiterEtRouvrirAvecLeursAvisÀLAuteur() throws Exception {
        rolledBack(connection -> {
            UUID author = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            FeedbackRow item = FeedbackStore.create(connection, app(author, "Ajoutez un mode sombre."), now).item();
            UUID client = UUID.randomUUID();
            FeedbackStore.Replied replied = FeedbackStore.reply(connection, item.id(), admin, "Bonne idée, c’est noté.",
                    client, now.plusMinutes(1));
            assertFalse(replied.replay());
            assertEquals("new", replied.item().status(), "Une réponse ne traite pas l'avis");
            assertTrue(FeedbackStore.reply(connection, item.id(), admin, "Bonne idée, c’est noté.", client,
                    now.plusMinutes(2)).replay());
            assertEquals(1, count(connection, "select count(*) from tracking.feedback_replies where feedback_id = ?",
                    item.id()), "Rejeu sans doublon");
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications
                    where recipient_id = ? and kind = 'feedback_answered' and link = ? and title = ?
                    """, author, "/espace/mes-retours?retour=" + item.id(), FeedbackRules.ANSWERED_TITLE));

            FeedbackRow handled = FeedbackStore.handle(connection, item.id(), admin, null, now.plusMinutes(3));
            assertEquals("handled", handled.status());
            assertEquals(admin, handled.handledBy());
            assertNotNull(handled.handledAt());
            assertEquals(FeedbackRules.HANDLED_BODY, text(connection, """
                    select body from tracking.notifications where recipient_id = ? and kind = 'feedback_handled'
                    """, author));
            assertEquals(409, status(() -> FeedbackStore.handle(connection, item.id(), admin, null, now.plusMinutes(4))));

            FeedbackRow reopened = FeedbackStore.reopen(connection, item.id(), now.plusMinutes(5));
            assertEquals("new", reopened.status());
            assertNull(reopened.handledAt());
            assertEquals(409, status(() -> FeedbackStore.reopen(connection, item.id(), now.plusMinutes(6))));
            FeedbackStore.handle(connection, item.id(), admin, "Mode sombre livré.", now.plusMinutes(7));
            assertEquals(2, count(connection, """
                    select count(*) from tracking.notifications where recipient_id = ? and kind = 'feedback_handled'
                    """, author), "Un avis par « traité »");
            assertEquals(1, count(connection, """
                    select count(*) from tracking.notifications
                    where recipient_id = ? and kind = 'feedback_handled' and body = 'Mode sombre livré.'
                    """, author), "La note de l'administration devient le corps de l'avis");
            assertEquals(3, FeedbackStore.replies(connection, List.of(item.id())).size(), "Réponse et deux « traité »");
            assertEquals(404, status(() -> FeedbackStore.handle(connection, UUID.randomUUID(), admin, null, now)));

            // L'administrateur qui agit sur son propre avis ne reçoit pas d'avis.
            FeedbackRow own = FeedbackStore.create(connection, new FeedbackStore.NewFeedback(admin, "admin", false, "app",
                    null, null, "Mon idée.", UUID.randomUUID()), now).item();
            FeedbackStore.reply(connection, own.id(), admin, "Note pour moi.", UUID.randomUUID(), now);
            FeedbackStore.handle(connection, own.id(), admin, null, now);
            assertEquals(0, count(connection, "select count(*) from tracking.notifications where recipient_id = ?", admin));
        });
    }

    @Test
    void laBoîteDeRéceptionEtLaClocheDeLAdministration() throws Exception {
        rolledBack(connection -> {
            OffsetDateTime now = OffsetDateTime.now();
            FeedbackStore.Todo before = FeedbackStore.todo(connection);
            UUID author = UUID.randomUUID();
            FeedbackRow item = FeedbackStore.create(connection, new FeedbackStore.NewFeedback(author, "teacher", false,
                    "feature", "teacher.planning", null, "Le planning est clair.", UUID.randomUUID()), now).item();
            assertEquals(before.fresh() + 1, FeedbackStore.todo(connection).fresh());

            String module = unique("m-");
            for (int n = 0; n < 4; n++) {
                FeedbackStore.saveRating(connection, rating(UUID.randomUUID(), "module", module, 2, List.of("unclear"),
                        null), now, 14);
            }
            assertEquals(before.lowRated(), FeedbackStore.todo(connection).lowRated(), "4 notes : pas encore en alerte");
            FeedbackStore.saveRating(connection, new FeedbackStore.NewRating(UUID.randomUUID(), "learner", true, "module",
                    module, "Titre", null, null, null, 1, List.of(), null), now, 14);
            assertEquals(before.lowRated(), FeedbackStore.todo(connection).lowRated(), "Note d'un compte de test écartée");
            FeedbackStore.saveRating(connection, rating(UUID.randomUUID(), "module", module, 3, List.of(), "Bof."), now, 14);
            FeedbackStore.Todo after = FeedbackStore.todo(connection);
            assertEquals(before.lowRated() + 1, after.lowRated(), "5 notes, moyenne 2,2");
            assertEquals(before.fresh() + 2, after.fresh(), "Le commentaire de la note est à traiter");

            FeedbackStore.InboxFilter features = new FeedbackStore.InboxFilter(null, "feature", "teacher",
                    "teacher.planning", null);
            assertTrue(FeedbackStore.inbox(connection, features, 200).stream().anyMatch(row -> row.id().equals(item.id())));
            FeedbackStore.InboxFilter modules = new FeedbackStore.InboxFilter("new", "rating", null, null, "module");
            List<FeedbackRow> rated = FeedbackStore.inbox(connection, modules, 200);
            assertTrue(rated.stream().anyMatch(row -> row.rating() != null && module.equals(row.rating().targetRef())));
            assertTrue(rated.stream().allMatch(row -> "rating".equals(row.kind())));
            assertTrue(FeedbackStore.inbox(connection, new FeedbackStore.InboxFilter(null, null, null, null, "exam"), 200)
                    .stream().noneMatch(row -> row.id().equals(item.id())));
            FeedbackStore.Counts counts = FeedbackStore.counts(connection, features);
            FeedbackStore.handle(connection, item.id(), UUID.randomUUID(), null, now);
            FeedbackStore.Counts handled = FeedbackStore.counts(connection, features);
            assertEquals(counts.fresh() - 1, handled.fresh());
            assertEquals(counts.handled() + 1, handled.handled());
            assertEquals(before.fresh() + 1, FeedbackStore.todo(connection).fresh());

            assertEquals(6, FeedbackStore.ratingsFor(connection, "module", module, 200).size());
            FeedbackKpis.Summary summary = FeedbackKpis.summary(FeedbackStore.ratingFacts(connection, "module", module),
                    null);
            assertEquals(5, summary.count(), "Synthèse sans le compte de test");
            assertEquals(2.2, summary.average());
            assertEquals(4, summary.reasons().get(1).count(), "unclear");

            FeedbackKpis.Kpis kpis = FeedbackStore.kpis(connection, new FeedbackKpis.Filters(
                    FeedbackRules.parisDay(now).minusDays(1), FeedbackRules.parisDay(now), null, null, "module"), null);
            assertTrue(kpis.lowRated().stream().anyMatch(low -> module.equals(low.targetRef())));
            assertTrue(kpis.testAccountsExcluded() >= 1);
        });
    }

    @Test
    void lesSignauxTempsRéelVontÀLAuteurEtÀLAdministration() throws Exception {
        rolledBack(connection -> {
            assumeTrue(count(connection, """
                    select case when to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then 1 else 0 end
                    """) == 1, "Realtime absent de cette base");
            UUID author = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            execute(connection, "insert into tracking.people (id, display_name, role) values (?, 'Awa', 'learner'),"
                    + " (?, 'Équipe', 'admin')", author, admin);
            FeedbackRow item = FeedbackStore.create(connection, app(author, "Merci !"), OffsetDateTime.now()).item();
            FeedbackStore.reply(connection, item.id(), admin, "Avec plaisir.", UUID.randomUUID(), OffsetDateTime.now());
            for (UUID person : List.of(author, admin)) {
                assertTrue(count(connection, """
                        select count(*) from realtime.messages
                        where topic = ? and event = 'change' and payload->>'kind' = 'feedback'
                        """, "user:" + person) > 0, "Signal feedback : " + person);
            }
        });
    }

    /** Vues servies : rien de propre à l'administration dans « Mes retours ». */
    @Test
    void lAuteurLitLesRéponsesSignéesDeLÉquipe() throws Exception {
        rolledBack(connection -> {
            UUID author = UUID.randomUUID();
            UUID admin = UUID.randomUUID();
            OffsetDateTime now = OffsetDateTime.now();
            FeedbackRow item = FeedbackStore.create(connection, new FeedbackStore.NewFeedback(author, "learner", true, "app",
                    null, null, "Super.", UUID.randomUUID()), now).item();
            FeedbackStore.reply(connection, item.id(), admin, "Merci !", UUID.randomUUID(), now);
            FeedbackRow row = FeedbackStore.feedback(connection, item.id());
            var replies = FeedbackStore.replies(connection, List.of(item.id()));
            FeedbackResource.FeedbackItem mine = FeedbackResource.view(row, replies, false, Map.of());
            assertNull(mine.author());
            assertFalse(mine.testAccount(), "Le drapeau n'est montré qu'à l'administration");
            assertEquals(ExchangeRules.TEAM_NAME, mine.replies().get(0).author());
            FeedbackResource.FeedbackItem seen = FeedbackResource.view(row, replies, true,
                    Map.of(admin, new ExchangeStore.Person(admin, "Nora Admin", "admin", null)));
            assertEquals("Nora Admin", seen.replies().get(0).author());
            assertTrue(seen.testAccount());
            assertEquals(ReportRules.DELETED_ACCOUNT, seen.author().name(), "Auteur inconnu du Suivi");
            assertEquals(ExchangeRules.FORMER_STAFF, FeedbackResource.view(row, replies, true, Map.of()).replies().get(0)
                    .author());
        });
    }
}
