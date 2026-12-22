package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Quiz en direct (EVO-122, EVO-126) contre une vraie base (toutes les migrations appliquées), dans une transaction annulée
 * à la fin : contraintes, historique, code unique parmi les parties en cours, une partie active par animateur, effacement,
 * export, fonction de contrôle et politique des canaux « live: » ; quiz LinguaKlar (un par niveau et par créneau, sans
 * push du déclencheur des classes), déroulé sans animateur, salles des parties rapides (EVO-140/141). Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class LiveDatabaseTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final OffsetDateTime NOW = OffsetDateTime.now(ZoneOffset.UTC);

    private Connection connection;
    private LiveStore store;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        store = new LiveStore();
        store.json = JSON;
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private LiveStore.Content content() {
        return new LiveStore.Content("Le lexique du module 3", "A1", "teacher", 20, LiveRulesTest.quiz());
    }

    private LiveStore.Opened game(UUID host, UUID clientId, List<LiveRules.Member> roster) throws SQLException {
        LiveRules.Scope scope = new LiveRules.Scope("school", UUID.randomUUID(), "École de recette", null, null);
        List<LiveRules.Question> questions = LiveRulesTest.quiz().stream().map(question -> new LiveRules.Question(
                question.kind(), question.prompt(), question.options(), question.correctIds(), question.duration(20),
                question.points(), question.explanation(), question.sourceRef())).toList();
        return store.open(connection, new LiveStore.NewGame(null, host, scope, "Quiz de recette", "A1", questions, roster, 60,
                clientId), NOW);
    }

    private String one(String sql, Object... values) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            for (int index = 0; index < values.length; index++) query.setObject(index + 1, values[index]);
            try (var rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    @Test
    void unQuizGardeSesQuestionsEtSaPremiereVersion() throws SQLException {
        UUID owner = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        LiveStore.Created created = store.create(connection, owner, UUID.randomUUID(), content(), client, "created");
        assertTrue(created.created());
        assertEquals(3, created.quiz().questions().size());
        assertEquals("1", one("select count(*) from assessment.live_quiz_revisions where quiz_id = ? and change = 'created'",
                created.quiz().id()));
        assertFalse(store.create(connection, owner, null, content(), client, "created").created(), "clientId rejoué");
        var savepoint = connection.setSavepoint();
        SQLException invalid = assertThrows(SQLException.class, () -> connection.createStatement().executeUpdate("""
                insert into assessment.live_quizzes (owner_id, title, level_code, source) values (gen_random_uuid(), 'ab', 'A1', 'teacher')
                """));
        assertEquals("23514", invalid.getSQLState(), "titre de 3 caractères au moins");
        connection.rollback(savepoint);
    }

    @Test
    void uneSeulePartieActiveParAnimateurEtUnCodeParPartieEnCours() throws SQLException {
        UUID host = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        LiveRules.Member pupil = new LiveRules.Member(UUID.randomUUID(), "Léa D.");
        LiveStore.Opened first = game(host, client, List.of(pupil));
        assertTrue(first.created());
        assertTrue(first.game().code().matches("[0-9]{6}"));
        assertFalse(first.game().publicState().toString().contains("correctIds"), "salle d’attente sans corrigé");
        assertFalse(game(host, client, List.of(pupil)).created(), "lancement rejoué");
        assertEquals(409, assertThrows(WebApplicationException.class, () -> game(host, UUID.randomUUID(), List.of(pupil)))
                .getResponse().getStatus());
        var savepoint = connection.setSavepoint();
        SQLException taken = assertThrows(SQLException.class, () -> {
            try (var insert = connection.prepareStatement("""
                    insert into assessment.live_games (host_id, scope_kind, scope_id, title, level_code, code, questions, expires_at)
                    select gen_random_uuid(), scope_kind, scope_id, title, level_code, code, questions, expires_at
                    from assessment.live_games where id = ?
                    """)) {
                insert.setObject(1, first.game().id());
                insert.executeUpdate();
            }
        });
        assertEquals("23505", taken.getSQLState(), "code unique parmi les parties en cours");
        connection.rollback(savepoint);
        assertEquals("1", one("select count(*) from assessment.live_games where code = ? and status = 'lobby'",
                first.game().code()));
    }

    @Test
    void lEffacementSupprimeLeJoueurEtLesQuizPersonnelsEtGardeLesQuizDEcole() throws SQLException {
        UUID teacher = UUID.randomUUID();
        UUID pupil = UUID.randomUUID();
        UUID personal = store.create(connection, teacher, null, content(), null, "created").quiz().id();
        UUID shared = store.create(connection, teacher, UUID.randomUUID(), content(), null, "created").quiz().id();
        LiveStore.Opened opened = game(UUID.randomUUID(), null, List.of(new LiveRules.Member(pupil, "Léa D.")));
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_players (game_id, player_id, display_name) values (?, ?, 'Léa D.');
                insert into assessment.live_answers (game_id, question_index, player_id, option_id, answered_at, elapsed_ms,
                    correct, points) values (?, 0, ?, 'a', now(), 1200, true, 970)
                """)) {
            insert.setObject(1, opened.game().id());
            insert.setObject(2, pupil);
            insert.setObject(3, opened.game().id());
            insert.setObject(4, pupil);
            insert.execute();
        }
        ObjectNode data = JSON.createObjectNode();
        LiveStore.export(connection, JSON, pupil, data);
        assertEquals(1, data.path("liveGames").size());
        assertEquals(970, data.path("liveGames").get(0).path("answers").get(0).path("points").asInt());
        Map<String, Integer> pupilCounts = LiveStore.erase(connection, pupil);
        assertEquals(1, pupilCounts.get("assessment.live_players"));
        assertEquals(1, pupilCounts.get("assessment.live_answers"));
        assertEquals("0", one("select jsonb_array_length(roster) from assessment.live_games where id = ?", opened.game().id()),
                "retiré de la liste");
        Map<String, Integer> teacherCounts = LiveStore.erase(connection, teacher);
        assertEquals(1, teacherCounts.get("assessment.live_quizzes"), "quiz personnel supprimé");
        assertEquals("0", one("select count(*) from assessment.live_quizzes where id = ?", personal));
        assertEquals(teacher.toString(), one("select owner_id from assessment.live_quizzes where id = ?", shared),
                "quiz d’école gardé (G)");
        assertEquals("1", one("select count(*) from assessment.live_quiz_revisions where quiz_id = ?", shared));
    }

    @Test
    void laFonctionDeControleEtLaPolitiqueDesCanauxDePartieSontPosees() throws SQLException {
        assertEquals("t", one("select to_regprocedure('lingua_realtime_policy.can_listen(text)') is not null"));
        assertEquals("f", one("select lingua_realtime_policy.can_listen('user:' || gen_random_uuid())"), "autre canal");
        assertEquals("f", one("select lingua_realtime_policy.can_listen('live:pas-un-uuid')"), "sujet illisible");
        if ("t".equals(one("select to_regclass('realtime.messages') is not null"))) {
            one("select lingua_realtime.ensure()::text");
            assertEquals("1", one("""
                    select count(*) from pg_catalog.pg_policies
                    where schemaname = 'realtime' and tablename = 'messages' and policyname = 'linguacap_live_topic'
                    """));
        }
        assertEquals("t", one("""
                select exists (select 1 from pg_trigger where tgname = 'realtime_live_state'
                               and tgrelid = 'assessment.live_games'::regclass)
                """));
    }

    private List<LiveRules.Question> questions() {
        return LiveRulesTest.quiz().stream().map(question -> new LiveRules.Question(question.kind(), question.prompt(),
                question.options(), question.correctIds(), question.duration(20), question.points(), question.explanation(),
                question.sourceRef())).toList();
    }

    @Test
    void unQuizLinguaKlarParNiveauEtParCreneauSansPushDuDeclencheurDesClasses() throws SQLException {
        OffsetDateTime slot = NOW.plusMinutes(10).withNano(0);
        LiveRules.Game game = store.insertAuto(connection, LiveLinguaKlarStore.levelGame("A1", LiveSchedule.title("A1"),
                questions(), slot, slot, null), NOW);
        assertTrue(game.automatic());
        assertEquals("level", game.scopeKind());
        assertEquals(LiveRules.MAX_PLAYERS_LEVEL, game.maxPlayers());
        assertEquals(slot, game.auto().startsAt().withOffsetSameInstant(ZoneOffset.UTC));
        assertEquals("auto", one("select mode from assessment.live_games where id = ?", game.id()));
        assertEquals("true", one("select public_state ->> 'auto' from assessment.live_games where id = ?", game.id()));
        assertThrows(LiveStore.SlotTaken.class, () -> store.insertAuto(connection, LiveLinguaKlarStore.levelGame("A1",
                LiveSchedule.title("A1"), questions(), slot, slot, null), NOW), "un quiz par niveau et par créneau");
        assertTrue(store.insertAuto(connection, LiveLinguaKlarStore.levelGame("A2", LiveSchedule.title("A2"), questions(), slot,
                slot, null), NOW).automatic(), "autre niveau");

        // Partie rapide : le déclencheur des parties de classe n'envoie rien (les invitations passent par Suivi).
        UUID pupil = UUID.randomUUID();
        try (var insert = connection.prepareStatement("""
                insert into tracking.push_subscriptions (user_id, endpoint, p256dh, auth) values (?, ?, ?, ?)
                """)) {
            insert.setObject(1, pupil);
            insert.setString(2, "https://push.example.org/" + pupil);
            insert.setString(3, "B".repeat(87));
            insert.setString(4, "A".repeat(22));
            insert.executeUpdate();
        }
        LiveRules.Game match = store.insertAuto(connection, new LiveStore.AutoGame(null, "match", UUID.randomUUID(),
                "Partie rapide · A1", "Partie rapide · A1", "A1", questions(), List.of(new LiveRules.Member(pupil, "Léa D.")),
                4, NOW.plusSeconds(5), null, true, null, null, null, null), NOW);
        assertEquals("0", one("select count(*) from tracking.push_queue where ref_id = ?", match.id()));
    }

    @Test
    void unePartieSansAnimateurAvanceSeuleEtRattrapeSesEtapes() throws SQLException {
        UUID lea = UUID.randomUUID();
        UUID nora = UUID.randomUUID();
        LiveRules.Game game = store.insertAuto(connection, new LiveStore.AutoGame(null, "match", UUID.randomUUID(),
                "Partie rapide · A1", "Partie rapide · A1", "A1", questions(),
                List.of(new LiveRules.Member(lea, "Léa D."), new LiveRules.Member(nora, "Nora L.")), 4, NOW.plusSeconds(5),
                null, true, null, null, null, null), NOW);
        LiveStore.addPlayer(connection, game.id(), lea, "Léa D.", false, NOW);
        LiveStore.addPlayer(connection, game.id(), nora, "Nora L.", false, NOW);
        assertEquals(LiveRules.LOBBY, store.advance(connection, game, NOW.plusSeconds(4)).status(), "avant le début");
        LiveRules.Game first = store.advance(connection, game, NOW.plusSeconds(5));
        assertEquals(LiveRules.QUESTION, first.status());
        assertEquals(0, first.index());
        LiveRules.Game finished = store.advance(connection, first, NOW.plusMinutes(5));
        assertEquals(LiveRules.FINISHED, finished.status(), "lecture tardive : tout rattrapé");
        assertEquals("finished", one("select status from assessment.live_games where id = ?", game.id()));
    }

    @Test
    void lesSallesDesPartiesRapidesSontUniquesParLancementEtEffacees() throws SQLException {
        UUID launcher = UUID.randomUUID();
        UUID guest = UUID.randomUUID();
        UUID client = UUID.randomUUID();
        String room = one("""
                insert into assessment.live_matches (level_code, launcher_id, questions, client_id) values ('A1', ?, '[]'::jsonb, ?)
                returning id
                """, launcher, client);
        try (var insert = connection.prepareStatement("""
                insert into assessment.live_match_players (match_id, player_id, display_name, seen_at, invited)
                values (?::uuid, ?, 'Léa D.', now(), false), (?::uuid, ?, 'Nora L.', now(), true)
                """)) {
            insert.setString(1, room);
            insert.setObject(2, launcher);
            insert.setString(3, room);
            insert.setObject(4, guest);
            insert.executeUpdate();
        }
        var savepoint = connection.setSavepoint();
        SQLException twice = assertThrows(SQLException.class, () -> one("""
                insert into assessment.live_matches (level_code, launcher_id, questions, client_id) values ('A1', ?, '[]'::jsonb, ?)
                returning id
                """, launcher, client));
        assertEquals("23505", twice.getSQLState(), "lancement rejoué");
        connection.rollback(savepoint);

        ObjectNode data = JSON.createObjectNode();
        LiveStore.export(connection, JSON, guest, data);
        assertEquals(1, data.path("liveMatches").size());
        assertTrue(data.path("liveMatches").get(0).path("invited").asBoolean());
        Map<String, Integer> counts = LiveStore.erase(connection, launcher);
        assertEquals(1, counts.get("assessment.live_matches"), "salle lancée supprimée");
        assertEquals("0", one("select count(*) from assessment.live_match_players where match_id = ?::uuid", room));
        assertEquals("t", one("select is_nullable = 'YES' from information_schema.columns where table_schema = 'assessment' "
                + "and table_name = 'outbox_events' and column_name = 'learner_id'"), "événements de partie sans élève");
    }
}
