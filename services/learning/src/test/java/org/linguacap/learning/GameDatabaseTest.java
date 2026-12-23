package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.node.TextNode;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.learning.GameRules.Answer;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.EntryRow;
import org.linguacap.learning.GameStore.RoundRow;

/**
 * Jeux contre une vraie base (toutes les migrations appliquées), dans une transaction annulée : manche rejouée par
 * clientId, fin recalculée et rejouable, records par période, défi de classe joué puis clos, mot du jour fixé une fois,
 * effacement d'un compte. Lancé seulement si LINGUACAP_TEST_JDBC_URL désigne une base jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class GameDatabaseTest {
    private static final UUID LEARNER = UUID.fromString("9a1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a61");
    private static final UUID MATE = UUID.fromString("9b2a4d6b-3c5f-4a71-9b2c-0d1e3f4a5b62");
    private static final UUID CLASS = UUID.fromString("9c3b5e7c-4d60-4b82-8c3d-1e2f4a5b6c73");
    private static final Instant NOW = Instant.parse("2026-12-22T10:00:00Z");

    private Connection connection;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private static List<Item> items() {
        return List.of(Item.card("c1", "Haus", "das", "maison", null, "noun", "meaning"),
                Item.card("c2", "Katze", "die", "chat", null, "noun", "meaning"),
                Item.card("c3", "Hund", "der", "chien", null, "noun", "meaning"));
    }

    @Test
    void uneMancheSeTermineAvecUnScoreRecalculeEtDesRecords() throws SQLException {
        UUID client = UUID.randomUUID();
        RoundRow round = GameStore.insertRound(connection, LEARNER, GameRules.MATCH, "de", null, null, 42, items(), NOW,
                GameRules.expiresAt(GameRules.MATCH, NOW), client);
        assertEquals(round.id(), GameStore.roundByClient(connection, LEARNER, client).id(), "rejeu par clientId");
        assertEquals(3, round.items().size());
        GameRules.Outcome outcome = GameRules.score(GameRules.MATCH, round.items(), List.of(
                new Answer("c1", TextNode.valueOf("c1"), null, 1000L), new Answer("c2", TextNode.valueOf("c3"), null, 2000L),
                new Answer("c3", TextNode.valueOf("c3"), null, 3000L)), 3500L, 4000);
        GameResource.GameResult result = GameResource.complete(connection, GameStore.lockRound(connection, round.id()), outcome,
                GameStore.JSON.createArrayNode(), "Léa M.", NOW.plusSeconds(4));
        assertEquals(20, result.score());
        assertTrue(result.personalBest());
        assertNull(result.previousBest());
        assertEquals(20, result.weekBest());
        RoundRow finished = GameStore.round(connection, round.id());
        assertTrue(finished.finished());
        assertEquals(20, finished.result().path("score").asInt(), "réponse gardée pour le rejeu");
        assertEquals(1, GameStore.history(connection, LEARNER, null, 20).size());
        assertEquals(20, GameStore.best(connection, LEARNER, GameRules.MATCH, "all", GameRules.ALL_TIME).score());
        assertEquals(List.of(LEARNER), GameStore.bestsOf(connection, List.of(LEARNER, MATE), GameRules.MATCH, "week",
                GameRules.periodStart("week", NOW)).stream().map(GameStore.BestRow::learnerId).toList());
        RoundRow slower = GameStore.insertRound(connection, LEARNER, GameRules.MATCH, "de", null, null, 43, items(), NOW,
                GameRules.expiresAt(GameRules.MATCH, NOW), UUID.randomUUID());
        GameRules.Outcome fast = new GameRules.Outcome(30, 30, 3, 3, 2000, List.of(GameRules.TOO_FAST), List.of());
        GameResource.GameResult ignored = GameResource.complete(connection, slower, fast, null, "Léa M.", NOW.plusSeconds(10));
        assertFalse(ignored.personalBest(), "trop rapide : hors records");
        assertEquals(20, GameStore.best(connection, LEARNER, GameRules.MATCH, "all", GameRules.ALL_TIME).score());
    }

    @Test
    void unDefiDeClasseSeJoueEtSeClotAvecSonBilan() throws SQLException {
        ChallengeRow challenge = GameStore.insertChallenge(connection, LEARNER, "learner", "Léa M.", GameRules.MATCH, 10, null,
                "class", CLASS, "B1 · objectif", null, NOW, NOW.plus(Duration.ofDays(3)), UUID.randomUUID());
        GameStore.insertEntries(connection, challenge.id(), Map.of(MATE, "Nora B."));
        EntryRow pending = GameStore.entry(connection, challenge.id(), MATE, false);
        assertEquals("pending", pending.status());
        RoundRow round = GameStore.insertRound(connection, MATE, GameRules.MATCH, "de", challenge.id(), null, 7, items(), NOW,
                GameRules.expiresAt(GameRules.MATCH, NOW), UUID.randomUUID());
        GameRules.Outcome outcome = new GameRules.Outcome(30, 30, 3, 3, 9000, List.of(), List.of());
        GameResource.GameResult result = GameResource.complete(connection, round, outcome, null, "Nora B.", NOW.plusSeconds(20));
        assertEquals("won", result.challenge().status());
        assertTrue(result.challenge().beaten());
        assertEquals(30, GameStore.entry(connection, challenge.id(), MATE, false).bestScore());
        assertEquals(1, count("select count(*) from learning.outbox_events where type = 'learning.challenge_beaten'"
                + " and subject_id = '" + challenge.id() + "'"));
        assertEquals(new GameStore.Counts(1, 1, 1), GameStore.counts(connection, List.of(challenge.id())).get(challenge.id()));
        GameStore.closeChallenge(connection, challenge.id(), "closed", NOW.plus(Duration.ofDays(4)));
        assertEquals("closed", GameStore.challenge(connection, challenge.id(), false).status());
        assertEquals(1, GameStore.box(connection, LEARNER, "sent", false, null, NOW.plus(Duration.ofDays(4))).size());
        assertEquals(1, GameStore.box(connection, MATE, "received", false, null, NOW.plus(Duration.ofDays(4))).size());
        assertThrows(SQLException.class, () -> GameStore.insertChallenge(connection, LEARNER, "learner", "Léa M.", "match", null,
                null, "learner", MATE, "Nora B.", null, NOW, NOW.plus(Duration.ofDays(15)), UUID.randomUUID()),
                "14 jours au plus");
    }

    @Test
    void leMotDuJourEstFixeUneSeuleFoisEtUnCompteEfface() throws SQLException {
        UUID school = UUID.randomUUID();
        LocalDate day = LocalDate.of(2026, 12, 22);
        GameStore.DailyWord first = GameStore.fixDailyWord(connection, "school", school, day, "de",
                new MysteryRules.Candidate("A1/m/haus", "haus", "das", "la maison"));
        GameStore.DailyWord second = GameStore.fixDailyWord(connection, "school", school, day, "de",
                new MysteryRules.Candidate("A1/m/katze", "katze", "die", "le chat"));
        assertEquals(first, second, "la première demande l'emporte");
        assertEquals(4, first.length());
        GameStore.fixDailyWord(connection, "learner", LEARNER, day, "de", new MysteryRules.Candidate("w", "straße", "die", "rue"));
        GameStore.insertRound(connection, LEARNER, GameRules.MEMORY, "de", null, null, 1, items(), NOW,
                GameRules.expiresAt(GameRules.MEMORY, NOW), UUID.randomUUID());
        Map<String, Integer> erased = GameStore.erase(connection, LEARNER);
        assertEquals(1, erased.get("game_rounds"));
        assertEquals(1, erased.get("daily_words"), "mot personnel effacé");
        assertNotNull(GameStore.dailyWord(connection, "school", school, day), "mot de l'école gardé");
        assertEquals(0, count("select count(*) from learning.game_rounds where learner_id = '" + LEARNER + "'"));
    }

    @Test
    void unePartieEnDirectGardeSesManchesEtSEffaceAvecLeCompte() throws SQLException {
        UUID match = UUID.randomUUID();
        try (var insert = connection.prepareStatement("""
                insert into learning.live_matches (id, kind, game, level_code, language_id, launcher_id, invitee_id,
                    invitee_name, seed, items, item_count, created_at)
                values (?, 'duel', 'match', 'A1', 'de', ?, ?, 'Nora B.', 7, ?::jsonb, 3, now())
                """)) {
            insert.setObject(1, match);
            insert.setObject(2, LEARNER);
            insert.setObject(3, MATE);
            insert.setString(4, GameStore.write(items()));
            insert.executeUpdate();
        }
        RoundRow round = GameStore.insertRound(connection, MATE, GameRules.MATCH, "de", null, null, 7, items(), NOW,
                LiveRaceRules.expiresAt(GameRules.MATCH, NOW), UUID.randomUUID(), match, "A1");
        try (var insert = connection.prepareStatement("""
                insert into learning.live_match_players (match_id, player_id, display_name, seen_at, round_id)
                values (?, ?, 'Nora B.', now(), ?), (?, ?, 'Léa M.', now(), null)
                """)) {
            insert.setObject(1, match);
            insert.setObject(2, MATE);
            insert.setObject(3, round.id());
            insert.setObject(4, match);
            insert.setObject(5, LEARNER);
            insert.executeUpdate();
        }
        assertEquals(1, count("select count(*) from learning.game_rounds where match_id = '" + match + "' and level_code = 'A1'"));
        assertThrows(SQLException.class, () -> {
            var savepoint = connection.setSavepoint();
            try (var bad = connection.prepareStatement("update learning.live_matches set game = 'mystery' where id = ?")) {
                bad.setObject(1, match);
                bad.executeUpdate();
            } finally {
                connection.rollback(savepoint);
            }
        }, "le mot mystère ne se joue pas en direct");
        Map<String, Integer> erased = GameStore.erase(connection, LEARNER);
        assertEquals(1, erased.get("live_matches"), "salle lancée effacée avec ses places");
        assertEquals(0, count("select count(*) from learning.live_match_players where match_id = '" + match + "'"));
        assertEquals(1, count("select count(*) from learning.game_rounds where id = '" + round.id() + "'"),
                "la manche du camarade reste");
    }

    private int count(String sql) throws SQLException {
        try (var query = connection.prepareStatement(sql); var rows = query.executeQuery()) {
            rows.next();
            return rows.getInt(1);
        }
    }
}
