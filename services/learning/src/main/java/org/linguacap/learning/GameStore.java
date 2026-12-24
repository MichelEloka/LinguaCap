package org.linguacap.learning;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Array;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.Outbox;
import org.linguacap.learning.GameRules.Item;

/**
 * Jeux dans les tables d'Apprentissage (EVO-121, EVO-123) : manches (corrigé gardé, jamais servi), meilleurs scores par
 * période, défis et participations, mot mystère du jour, événements des défis (sujet challenge ; learner_id null pour un
 * défi de professeur). Méthodes statiques sur une connexion (testées contre une base jetable) ; les écritures d'un élève
 * passent par un verrou consultatif par élève (débits, rejeu par clientId).
 */
@ApplicationScoped
class GameStore {
    private static final Logger LOG = Logger.getLogger(GameStore.class);
    static final ObjectMapper JSON = new ObjectMapper();
    static final String OUTBOX = "learning.outbox_events";
    private static final int LOCK_SEED = 121;
    private static final String ROUND = "id, learner_id, game, language_id, challenge_id, daily_word_id, seed, items, status, "
            + "started_at, expires_at, finished_at, duration_ms, score, max_score, correct, total, answers, result, flags, client_id";
    private static final String CHALLENGE = "id, author_id, author_role, author_name, game, target_score, author_round_id, "
            + "scope_kind, scope_id, scope_name, school_id, created_at, due_at, status, closed_at, reminded_at, client_id";
    private static final String CHALLENGE_C = "c.id, c.author_id, c.author_role, c.author_name, c.game, c.target_score, "
            + "c.author_round_id, c.scope_kind, c.scope_id, c.scope_name, c.school_id, c.created_at, c.due_at, c.status, "
            + "c.closed_at, c.reminded_at, c.client_id";
    /** Rubriques de l'export des données personnelles (EVO-049), ajoutées par LearningErasure. */
    static final Map<String, String> EXPORTS = exports();

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Manche telle qu'en base. */
    record RoundRow(UUID id, UUID learnerId, String game, String languageId, UUID challengeId, UUID dailyWordId, long seed,
                    List<Item> items, String status, OffsetDateTime startedAt, OffsetDateTime expiresAt,
                    OffsetDateTime finishedAt, Integer durationMs, Integer score, Integer maxScore, Integer correct,
                    Integer total, JsonNode answers, JsonNode result, List<String> flags, UUID clientId) {
        boolean open() {
            return "open".equals(status);
        }

        boolean finished() {
            return "finished".equals(status);
        }
    }

    /** Meilleur score d'une période. */
    record BestRow(UUID learnerId, String game, String period, LocalDate periodStart, int score, int durationMs,
                   UUID roundId, OffsetDateTime achievedAt) {}

    record ChallengeRow(UUID id, UUID authorId, String authorRole, String authorName, String game, Integer targetScore,
                        UUID authorRoundId, String scopeKind, UUID scopeId, String scopeName, UUID schoolId,
                        OffsetDateTime createdAt, OffsetDateTime dueAt, String status, OffsetDateTime closedAt,
                        OffsetDateTime remindedAt, UUID clientId) {}

    record EntryRow(UUID challengeId, UUID learnerId, String learnerName, String status, Integer bestScore,
                    UUID bestRoundId, OffsetDateTime playedAt, OffsetDateTime decidedAt) {
        ChallengeRules.Entry entry() {
            return new ChallengeRules.Entry(learnerId, learnerName, status, bestScore, playedAt);
        }
    }

    /** Compteurs d'un défi : destinataires connus, joueurs, scores battus. */
    record Counts(int participants, int played, int won) {
        static final Counts NONE = new Counts(0, 0, 0);
    }

    record DailyWord(UUID id, String scopeKind, UUID scopeId, LocalDate day, String languageId, String sourceRef,
                     String word, String article, String translation, int length) {}

    <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            throw failure(operation, error);
        }
    }

    <T> T transaction(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                T result = work.run(connection);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            throw failure(operation, error);
        }
    }

    private static RuntimeException failure(String operation, SQLException error) {
        LOG.errorf("Learning game operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Les jeux sont temporairement indisponibles.");
    }

    static void lock(Connection connection, UUID key) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, " + LOCK_SEED + "))")) {
            lock.setString(1, key.toString());
            lock.execute();
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Manches

    /** Purge paresseuse : manches ouvertes de plus d'un jour, manches closes de plus de 12 mois (de l'élève). */
    static int purge(Connection connection, UUID learnerId, Instant now) throws SQLException {
        try (var delete = connection.prepareStatement("""
                delete from learning.game_rounds where learner_id = ?
                  and ((status = 'open' and started_at < ?) or (status <> 'open' and started_at < ?))
                """)) {
            delete.setObject(1, learnerId);
            delete.setObject(2, CardRules.utc(now).minusDays(1));
            delete.setObject(3, CardRules.utc(now).minusMonths(12));
            return delete.executeUpdate();
        }
    }

    static RoundRow roundByClient(Connection connection, UUID learnerId, UUID clientId) throws SQLException {
        try (var query = connection.prepareStatement("select " + ROUND
                + " from learning.game_rounds where learner_id = ? and client_id = ?")) {
            query.setObject(1, learnerId);
            query.setObject(2, clientId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? round(rows) : null;
            }
        }
    }

    static RoundRow insertRound(Connection connection, UUID learnerId, String game, String languageId, UUID challengeId,
                                UUID dailyWordId, long seed, List<Item> items, Instant startedAt, Instant expiresAt,
                                UUID clientId) throws SQLException {
        return insertRound(connection, learnerId, game, languageId, challengeId, dailyWordId, seed, items, startedAt,
                expiresAt, clientId, null, null);
    }

    /**
     * Manche nouvelle ; matchId : partie en direct de la manche (EVO-154) ; levelCode : niveau de la manche (partie en
     * direct, ou niveau en cours de l'élève), pour les parcours enregistrés d'un niveau.
     */
    static RoundRow insertRound(Connection connection, UUID learnerId, String game, String languageId, UUID challengeId,
                                UUID dailyWordId, long seed, List<Item> items, Instant startedAt, Instant expiresAt,
                                UUID clientId, UUID matchId, String levelCode) throws SQLException {
        try (var insert = connection.prepareStatement("insert into learning.game_rounds (learner_id, game, language_id,"
                + " challenge_id, daily_word_id, seed, items, started_at, expires_at, client_id, answers, match_id, level_code)"
                + " values (?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, '{}'::jsonb, ?, ?) returning " + ROUND)) {
            insert.setObject(1, learnerId);
            insert.setString(2, game);
            insert.setString(3, languageId);
            insert.setObject(4, challengeId);
            insert.setObject(5, dailyWordId);
            insert.setLong(6, seed);
            insert.setString(7, write(items));
            insert.setObject(8, CardRules.utc(startedAt));
            insert.setObject(9, CardRules.utc(expiresAt));
            insert.setObject(10, clientId);
            insert.setObject(11, matchId);
            insert.setString(12, levelCode);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return round(rows);
            }
        }
    }

    /** Manche verrouillée pour une écriture, ou null si elle n'existe pas. */
    static RoundRow lockRound(Connection connection, UUID roundId) throws SQLException {
        try (var query = connection.prepareStatement("select " + ROUND + " from learning.game_rounds where id = ? for update")) {
            query.setObject(1, roundId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? round(rows) : null;
            }
        }
    }

    /** Manche lue sans verrou, ou null. */
    static RoundRow round(Connection connection, UUID roundId) throws SQLException {
        try (var query = connection.prepareStatement("select " + ROUND + " from learning.game_rounds where id = ?")) {
            query.setObject(1, roundId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? round(rows) : null;
            }
        }
    }

    static void saveAnswers(Connection connection, UUID roundId, JsonNode answers) throws SQLException {
        try (var update = connection.prepareStatement("update learning.game_rounds set answers = ?::jsonb where id = ?")) {
            update.setString(1, answers.toString());
            update.setObject(2, roundId);
            update.executeUpdate();
        }
    }

    static void setStatus(Connection connection, UUID roundId, String status, Instant now) throws SQLException {
        try (var update = connection.prepareStatement(
                "update learning.game_rounds set status = ?, finished_at = ? where id = ? and status = 'open'")) {
            update.setString(1, status);
            update.setObject(2, CardRules.utc(now));
            update.setObject(3, roundId);
            update.executeUpdate();
        }
    }

    static void finish(Connection connection, UUID roundId, GameRules.Outcome outcome, JsonNode answers, JsonNode result,
                       Instant now) throws SQLException {
        try (var update = connection.prepareStatement("""
                update learning.game_rounds set status = 'finished', finished_at = ?, duration_ms = ?, score = ?,
                    max_score = ?, correct = ?, total = ?, answers = ?::jsonb, result = ?::jsonb, flags = ?
                where id = ?
                """)) {
            update.setObject(1, CardRules.utc(now));
            update.setInt(2, (int) Math.min(GameRules.MAX_DURATION_MS, outcome.durationMs()));
            update.setInt(3, outcome.score());
            update.setInt(4, outcome.maxScore());
            update.setInt(5, outcome.correct());
            update.setInt(6, outcome.total());
            update.setString(7, answers == null ? "{}" : answers.toString());
            update.setString(8, result.toString());
            update.setArray(9, connection.createArrayOf("text", outcome.flags().toArray()));
            update.setObject(10, roundId);
            update.executeUpdate();
        }
    }

    /** Manches terminées de l'élève, les plus récentes d'abord. */
    static List<RoundRow> history(Connection connection, UUID learnerId, String game, int limit) throws SQLException {
        List<RoundRow> rounds = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + ROUND + " from learning.game_rounds"
                + " where learner_id = ? and status = 'finished' and game <> 'quiz' and (?::text is null or game = ?)"
                + " order by finished_at desc limit ?")) {
            query.setObject(1, learnerId);
            query.setString(2, game);
            query.setString(3, game);
            query.setInt(4, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) rounds.add(round(rows));
            }
        }
        return rounds;
    }

    /** Manches terminées aujourd'hui (jour de Paris), par jeu. */
    static Map<String, Integer> playedToday(Connection connection, UUID learnerId, Instant now) throws SQLException {
        Map<String, Integer> counts = new HashMap<>();
        try (var query = connection.prepareStatement("""
                select game, count(*) from learning.game_rounds
                where learner_id = ? and status = 'finished' and finished_at >= ? group by game
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, CardRules.dayStart(CardRules.day(now)));
            try (var rows = query.executeQuery()) {
                while (rows.next()) counts.put(rows.getString(1), rows.getInt(2));
            }
        }
        return counts;
    }

    /** Manche du mot mystère de l'élève pour un mot du jour, ou null. */
    static RoundRow mysteryRound(Connection connection, UUID learnerId, UUID dailyWordId) throws SQLException {
        try (var query = connection.prepareStatement("select " + ROUND + " from learning.game_rounds"
                + " where learner_id = ? and game = 'mystery' and daily_word_id = ? order by started_at limit 1")) {
            query.setObject(1, learnerId);
            query.setObject(2, dailyWordId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? round(rows) : null;
            }
        }
    }

    /** Manche du mot mystère commencée aujourd'hui (quel que soit le périmètre), pour l'accueil des jeux. */
    static RoundRow mysteryToday(Connection connection, UUID learnerId, Instant now) throws SQLException {
        try (var query = connection.prepareStatement("select " + ROUND + " from learning.game_rounds"
                + " where learner_id = ? and game = 'mystery' and started_at >= ? order by started_at desc limit 1")) {
            query.setObject(1, learnerId);
            query.setObject(2, CardRules.dayStart(CardRules.day(now)));
            try (var rows = query.executeQuery()) {
                return rows.next() ? round(rows) : null;
            }
        }
    }

    static int activeCards(Connection connection, UUID learnerId) throws SQLException {
        try (var query = connection.prepareStatement(
                "select count(*) from learning.review_cards where learner_id = ? and state <> 'suspended'")) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Meilleurs scores

    static Map<String, BestRow> bests(Connection connection, UUID learnerId, String period, LocalDate start)
            throws SQLException {
        Map<String, BestRow> bests = new HashMap<>();
        try (var query = connection.prepareStatement("""
                select learner_id, game, period, period_start, score, duration_ms, round_id, achieved_at
                from learning.game_bests where learner_id = ? and period = ? and period_start = ?
                """)) {
            query.setObject(1, learnerId);
            query.setString(2, period);
            query.setObject(3, start);
            try (var rows = query.executeQuery()) {
                while (rows.next()) bests.put(rows.getString("game"), best(rows));
            }
        }
        return bests;
    }

    static BestRow best(Connection connection, UUID learnerId, String game, String period, LocalDate start)
            throws SQLException {
        try (var query = connection.prepareStatement("""
                select learner_id, game, period, period_start, score, duration_ms, round_id, achieved_at
                from learning.game_bests where learner_id = ? and game = ? and period = ? and period_start = ?
                """)) {
            query.setObject(1, learnerId);
            query.setString(2, game);
            query.setString(3, period);
            query.setObject(4, start);
            try (var rows = query.executeQuery()) {
                return rows.next() ? best(rows) : null;
            }
        }
    }

    /** Record mis à jour s'il est battu (meilleur score, puis durée plus courte) ; renvoie le record de la période. */
    static BestRow offer(Connection connection, UUID learnerId, String game, String period, LocalDate start, int score,
                         long durationMs, UUID roundId, Instant now) throws SQLException {
        BestRow current = best(connection, learnerId, game, period, start);
        if (current != null && !GameRules.beats(score, durationMs, current.score(), (long) current.durationMs())) return current;
        try (var upsert = connection.prepareStatement("""
                insert into learning.game_bests (learner_id, game, period, period_start, score, duration_ms, round_id,
                    achieved_at) values (?, ?, ?, ?, ?, ?, ?, ?)
                on conflict (learner_id, game, period, period_start) do update set score = excluded.score,
                    duration_ms = excluded.duration_ms, round_id = excluded.round_id, achieved_at = excluded.achieved_at
                returning learner_id, game, period, period_start, score, duration_ms, round_id, achieved_at
                """)) {
            upsert.setObject(1, learnerId);
            upsert.setString(2, game);
            upsert.setString(3, period);
            upsert.setObject(4, start);
            upsert.setInt(5, score);
            upsert.setInt(6, (int) Math.min(GameRules.MAX_DURATION_MS, durationMs));
            upsert.setObject(7, roundId);
            upsert.setObject(8, CardRules.utc(now));
            try (var rows = upsert.executeQuery()) {
                rows.next();
                return best(rows);
            }
        }
    }

    /** Records d'un lot d'élèves pour un jeu et une période (classements de Suivi). */
    static List<BestRow> bestsOf(Connection connection, Collection<UUID> learnerIds, String game, String period,
                                 LocalDate start) throws SQLException {
        List<BestRow> bests = new ArrayList<>();
        if (learnerIds.isEmpty()) return bests;
        try (var query = connection.prepareStatement("""
                select learner_id, game, period, period_start, score, duration_ms, round_id, achieved_at
                from learning.game_bests where learner_id = any(?) and game = ? and period = ? and period_start = ?
                order by score desc, duration_ms, achieved_at
                """)) {
            query.setArray(1, uuids(connection, learnerIds));
            query.setString(2, game);
            query.setString(3, period);
            query.setObject(4, start);
            try (var rows = query.executeQuery()) {
                while (rows.next()) bests.add(best(rows));
            }
        }
        return bests;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Défis

    static ChallengeRow challenge(Connection connection, UUID id, boolean forUpdate) throws SQLException {
        try (var query = connection.prepareStatement("select " + CHALLENGE + " from learning.challenges where id = ?"
                + (forUpdate ? " for update" : ""))) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? challenge(rows) : null;
            }
        }
    }

    static ChallengeRow challengeByClient(Connection connection, UUID authorId, UUID clientId) throws SQLException {
        try (var query = connection.prepareStatement("select " + CHALLENGE
                + " from learning.challenges where author_id = ? and client_id = ?")) {
            query.setObject(1, authorId);
            query.setObject(2, clientId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? challenge(rows) : null;
            }
        }
    }

    /** Défis de l'auteur lancés depuis since (dont vers une classe) et défis encore ouverts. */
    static int[] authorCounts(Connection connection, UUID authorId, OffsetDateTime since) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) filter (where created_at >= ?), count(*) filter (where created_at >= ? and scope_kind = 'class'),
                       count(*) filter (where status = 'open' and due_at > now())
                from learning.challenges where author_id = ?
                """)) {
            query.setObject(1, since);
            query.setObject(2, since);
            query.setObject(3, authorId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return new int[] {rows.getInt(1), rows.getInt(2), rows.getInt(3)};
            }
        }
    }

    static ChallengeRow insertChallenge(Connection connection, UUID authorId, String authorRole, String authorName,
                                        String game, Integer targetScore, UUID authorRoundId, String scopeKind, UUID scopeId,
                                        String scopeName, UUID schoolId, Instant now, Instant dueAt, UUID clientId)
            throws SQLException {
        try (var insert = connection.prepareStatement("insert into learning.challenges (author_id, author_role, author_name,"
                + " game, target_score, author_round_id, scope_kind, scope_id, scope_name, school_id, created_at, due_at,"
                + " client_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning " + CHALLENGE)) {
            insert.setObject(1, authorId);
            insert.setString(2, authorRole);
            insert.setString(3, ExchangeText.cut(authorName, 160));
            insert.setString(4, game);
            if (targetScore == null) insert.setNull(5, java.sql.Types.INTEGER);
            else insert.setInt(5, targetScore);
            insert.setObject(6, authorRoundId);
            insert.setString(7, scopeKind);
            insert.setObject(8, scopeId);
            insert.setString(9, ExchangeText.cut(scopeName, 160));
            insert.setObject(10, schoolId);
            insert.setObject(11, CardRules.utc(now));
            insert.setObject(12, CardRules.utc(dueAt));
            insert.setObject(13, clientId);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return challenge(rows);
            }
        }
    }

    static void insertEntries(Connection connection, UUID challengeId, Map<UUID, String> learners) throws SQLException {
        if (learners.isEmpty()) return;
        try (var insert = connection.prepareStatement("""
                insert into learning.challenge_entries (challenge_id, learner_id, learner_name) values (?, ?, ?)
                on conflict do nothing
                """)) {
            for (Map.Entry<UUID, String> learner : learners.entrySet()) {
                insert.setObject(1, challengeId);
                insert.setObject(2, learner.getKey());
                insert.setString(3, ExchangeText.cut(learner.getValue(), 160));
                insert.addBatch();
            }
            insert.executeBatch();
        }
    }

    static EntryRow entry(Connection connection, UUID challengeId, UUID learnerId, boolean forUpdate) throws SQLException {
        try (var query = connection.prepareStatement("""
                select challenge_id, learner_id, learner_name, status, best_score, best_round_id, played_at, decided_at
                from learning.challenge_entries where challenge_id = ? and learner_id = ?
                """ + (forUpdate ? " for update" : ""))) {
            query.setObject(1, challengeId);
            query.setObject(2, learnerId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? entry(rows) : null;
            }
        }
    }

    static List<EntryRow> entries(Connection connection, UUID challengeId) throws SQLException {
        List<EntryRow> entries = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select challenge_id, learner_id, learner_name, status, best_score, best_round_id, played_at, decided_at
                from learning.challenge_entries where challenge_id = ?
                order by best_score desc nulls last, played_at nulls last, learner_name
                """)) {
            query.setObject(1, challengeId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) entries.add(entry(rows));
            }
        }
        return entries;
    }

    /** Participation après une manche : meilleur score, état (won ou played), date ; créée pour un défi d'école. */
    static EntryRow play(Connection connection, ChallengeRow challenge, UUID learnerId, String learnerName, int score,
                         UUID roundId, Instant now) throws SQLException {
        insertEntries(connection, challenge.id(), Map.of(learnerId, learnerName));
        EntryRow current = entry(connection, challenge.id(), learnerId, true);
        int best = current.bestScore() == null ? score : Math.max(current.bestScore(), score);
        UUID bestRound = current.bestScore() == null || score > current.bestScore() ? roundId : current.bestRoundId();
        String status = ChallengeRules.afterRound(current.status(), challenge.targetScore(), best);
        try (var update = connection.prepareStatement("""
                update learning.challenge_entries set status = ?, best_score = ?, best_round_id = ?,
                    played_at = coalesce(played_at, ?), decided_at = coalesce(decided_at, ?)
                where challenge_id = ? and learner_id = ?
                """)) {
            update.setString(1, status);
            update.setInt(2, best);
            update.setObject(3, bestRound);
            update.setObject(4, CardRules.utc(now));
            update.setObject(5, CardRules.utc(now));
            update.setObject(6, challenge.id());
            update.setObject(7, learnerId);
            update.executeUpdate();
        }
        return entry(connection, challenge.id(), learnerId, false);
    }

    static EntryRow decline(Connection connection, UUID challengeId, UUID learnerId, String learnerName, Instant now)
            throws SQLException {
        insertEntries(connection, challengeId, Map.of(learnerId, learnerName));
        try (var update = connection.prepareStatement("""
                update learning.challenge_entries set status = 'declined', decided_at = ?
                where challenge_id = ? and learner_id = ? and status = 'pending'
                """)) {
            update.setObject(1, CardRules.utc(now));
            update.setObject(2, challengeId);
            update.setObject(3, learnerId);
            update.executeUpdate();
        }
        return entry(connection, challengeId, learnerId, false);
    }

    static void closeChallenge(Connection connection, UUID challengeId, String status, Instant now) throws SQLException {
        try (var update = connection.prepareStatement(
                "update learning.challenges set status = ?, closed_at = ? where id = ? and status = 'open'")) {
            update.setString(1, status);
            update.setObject(2, CardRules.utc(now));
            update.setObject(3, challengeId);
            update.executeUpdate();
        }
        if ("closed".equals(status)) {
            try (var update = connection.prepareStatement("""
                    update learning.challenge_entries set status = 'expired', decided_at = coalesce(decided_at, ?)
                    where challenge_id = ? and status = 'pending'
                    """)) {
                update.setObject(1, CardRules.utc(now));
                update.setObject(2, challengeId);
                update.executeUpdate();
            }
        }
    }

    static Map<UUID, Counts> counts(Connection connection, Collection<UUID> challengeIds) throws SQLException {
        Map<UUID, Counts> counts = new HashMap<>();
        if (challengeIds.isEmpty()) return counts;
        try (var query = connection.prepareStatement("""
                select challenge_id, count(*), count(*) filter (where status in ('played', 'won')),
                       count(*) filter (where status = 'won')
                from learning.challenge_entries where challenge_id = any(?) group by challenge_id
                """)) {
            query.setArray(1, uuids(connection, challengeIds));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    counts.put(rows.getObject(1, UUID.class), new Counts(rows.getInt(2), rows.getInt(3), rows.getInt(4)));
                }
            }
        }
        return counts;
    }

    /**
     * Défis d'une boîte : sent (auteur), received (participations de l'élève et défis ouverts de son école) ; open :
     * ouverts et non échus, closed : les autres ; 50 au plus, les plus récents d'abord.
     */
    static List<ChallengeRow> box(Connection connection, UUID callerId, String box, boolean open, UUID schoolId, Instant now)
            throws SQLException {
        String state = open ? "c.status = 'open' and c.due_at > ?" : "not (c.status = 'open' and c.due_at > ?)";
        String where = "sent".equals(box) ? "c.author_id = ?"
                : "c.author_id <> ? and (exists (select 1 from learning.challenge_entries e where e.challenge_id = c.id"
                + " and e.learner_id = c_me.me) or (c.scope_kind = 'school' and c.school_id = ?))";
        String sql = "select " + CHALLENGE_C
                + " from learning.challenges c cross join (select ?::uuid as me) c_me where " + where + " and " + state
                + " order by c.created_at desc limit 50";
        List<ChallengeRow> list = new ArrayList<>();
        try (var query = connection.prepareStatement(sql)) {
            int index = 1;
            query.setObject(index++, callerId);
            query.setObject(index++, callerId);
            if (!"sent".equals(box)) query.setObject(index++, schoolId);
            query.setObject(index, CardRules.utc(now));
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    /** Défis ouverts reçus encore à jouer (participations en attente, défis d'école sans réponse). */
    static int receivedOpen(Connection connection, UUID learnerId, UUID schoolId, Instant now) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) from learning.challenges c
                where c.status = 'open' and c.due_at > ? and c.author_id <> ?
                  and (exists (select 1 from learning.challenge_entries e where e.challenge_id = c.id and e.learner_id = ?
                               and e.status = 'pending')
                       or (c.scope_kind = 'school' and c.school_id = ? and not exists (select 1 from learning.challenge_entries e
                           where e.challenge_id = c.id and e.learner_id = ?)))
                """)) {
            query.setObject(1, CardRules.utc(now));
            query.setObject(2, learnerId);
            query.setObject(3, learnerId);
            query.setObject(4, schoolId);
            query.setObject(5, learnerId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    static int sentOpen(Connection connection, UUID authorId, Instant now) throws SQLException {
        try (var query = connection.prepareStatement(
                "select count(*) from learning.challenges where author_id = ? and status = 'open' and due_at > ?")) {
            query.setObject(1, authorId);
            query.setObject(2, CardRules.utc(now));
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    /** Défis ouverts arrivés à échéance (verrouillés, 200 au plus par passage). */
    static List<ChallengeRow> due(Connection connection, Instant now, int limit) throws SQLException {
        List<ChallengeRow> list = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + CHALLENGE + " from learning.challenges"
                + " where status = 'open' and due_at <= ? order by due_at limit ? for update skip locked")) {
            query.setObject(1, CardRules.utc(now));
            query.setInt(2, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    /** Défis ouverts dont l'échéance tombe dans les 24 heures, pas encore rappelés (verrouillés). */
    static List<ChallengeRow> remindable(Connection connection, Instant now, int limit) throws SQLException {
        List<ChallengeRow> list = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + CHALLENGE + " from learning.challenges"
                + " where status = 'open' and reminded_at is null and due_at > ? and due_at <= ?"
                + " and created_at < ? order by due_at limit ? for update skip locked")) {
            query.setObject(1, CardRules.utc(now));
            query.setObject(2, CardRules.utc(now.plus(ChallengeRules.REMIND_BEFORE)));
            query.setObject(3, CardRules.utc(now.minus(java.time.Duration.ofHours(1))));
            query.setInt(4, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    static void reminded(Connection connection, UUID challengeId, Instant now) throws SQLException {
        try (var update = connection.prepareStatement("update learning.challenges set reminded_at = ? where id = ?")) {
            update.setObject(1, CardRules.utc(now));
            update.setObject(2, challengeId);
            update.executeUpdate();
        }
    }

    /**
     * Défis de camarade à camarade échangés entre deux élèves, dans un sens ou dans l'autre (profil d'un camarade,
     * EVO-151), les plus récents d'abord.
     */
    static List<ChallengeRow> between(Connection connection, UUID first, UUID second, int limit) throws SQLException {
        List<ChallengeRow> list = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + CHALLENGE + " from learning.challenges"
                + " where scope_kind = 'learner' and ((author_id = ? and scope_id = ?) or (author_id = ? and scope_id = ?))"
                + " order by created_at desc, id limit ?")) {
            query.setObject(1, first);
            query.setObject(2, second);
            query.setObject(3, second);
            query.setObject(4, first);
            query.setInt(5, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Mot mystère du jour

    static DailyWord dailyWord(Connection connection, String scopeKind, UUID scopeId, LocalDate day) throws SQLException {
        try (var query = connection.prepareStatement("""
                select id, scope_kind, scope_id, day, language_id, source_ref, word, article, translation, length
                from learning.daily_words where scope_kind = ? and scope_id = ? and day = ?
                """)) {
            query.setString(1, scopeKind);
            query.setObject(2, scopeId);
            query.setObject(3, day);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new DailyWord(rows.getObject("id", UUID.class), rows.getString("scope_kind"),
                        rows.getObject("scope_id", UUID.class), rows.getObject("day", LocalDate.class),
                        rows.getString("language_id"), rows.getString("source_ref"), rows.getString("word"),
                        rows.getString("article"), rows.getString("translation"), rows.getInt("length"));
            }
        }
    }

    /** Mot du jour fixé à la première demande (le premier enregistré l'emporte en cas de demandes simultanées). */
    static DailyWord fixDailyWord(Connection connection, String scopeKind, UUID scopeId, LocalDate day, String languageId,
                                  MysteryRules.Candidate candidate) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.daily_words (scope_kind, scope_id, day, language_id, source_ref, word, article,
                    translation, length) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                on conflict (scope_kind, scope_id, day) do nothing
                """)) {
            insert.setString(1, scopeKind);
            insert.setObject(2, scopeId);
            insert.setObject(3, day);
            insert.setString(4, languageId);
            insert.setString(5, ExchangeText.cut(candidate.sourceRef(), 160));
            insert.setString(6, candidate.word());
            insert.setString(7, GameRules.isArticle(candidate.article()) ? candidate.article() : null);
            insert.setString(8, ExchangeText.cut(candidate.translation() == null ? "" : candidate.translation(), 200));
            insert.setInt(9, candidate.word().codePointCount(0, candidate.word().length()));
            insert.executeUpdate();
        }
        return dailyWord(connection, scopeKind, scopeId, day);
    }

    /**
     * EVO-147 : parties terminées du mot mystère de l'élève (12 derniers mois : les manches closes plus anciennes sont
     * purgées), jour du mot, trouvé ou non, essais comptés ; pour ses statistiques et sa série.
     */
    static List<MysteryRules.PlayedDay> mysteryDays(Connection connection, UUID learnerId) throws SQLException {
        List<MysteryRules.PlayedDay> days = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select d.day, coalesce(r.score, 0) > 0 as solved,
                       coalesce(jsonb_array_length(case when jsonb_typeof(r.answers -> 'guesses') = 'array'
                           then r.answers -> 'guesses' else '[]'::jsonb end), 0) as tries
                from learning.game_rounds r join learning.daily_words d on d.id = r.daily_word_id
                where r.learner_id = ? and r.game = 'mystery' and r.status = 'finished'
                order by d.day desc limit 400
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    days.add(new MysteryRules.PlayedDay(rows.getObject("day", LocalDate.class), rows.getBoolean("solved"),
                            rows.getInt("tries")));
                }
            }
        }
        return days;
    }

    /** Élèves dont le jeu contient chaque entrée de lexique (réserve du mot d'une école). */
    static Map<String, Integer> lexiconCounts(Connection connection, Collection<UUID> learnerIds, String languageId)
            throws SQLException {
        Map<String, Integer> counts = new LinkedHashMap<>();
        if (learnerIds.isEmpty()) return counts;
        try (var query = connection.prepareStatement("""
                select source_ref, count(distinct learner_id) from learning.review_cards
                where learner_id = any(?) and source_kind = 'lexicon' and language_id = ? group by source_ref
                """)) {
            query.setArray(1, uuids(connection, learnerIds));
            query.setString(2, languageId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) counts.put(rows.getString(1), rows.getInt(2));
            }
        }
        return counts;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Événements des défis

    static void emit(Connection connection, String type, UUID challengeId, UUID learnerId, ObjectNode data)
            throws SQLException {
        data.put("challengeId", challengeId.toString());
        Outbox.emit(connection, OUTBOX, type, "challenge", challengeId.toString(), learnerId, null, data);
    }

    static ArrayNode ids(Collection<UUID> ids) {
        ArrayNode array = JSON.createArrayNode();
        ids.forEach(id -> array.add(id.toString()));
        return array;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Effacement (EVO-049) et export

    /**
     * Efface les données de jeu du compte : participations reçues, défis lancés (et leurs participations), records,
     * manches, mot mystère personnel. Les mots d'une école restent (G). Parties en direct (EVO-154) : salles lancées et
     * défis reçus, avec leurs places (E) ; places du compte dans les autres salles (E) ; parcours rejoué d'une de ses
     * manches (A : le déroulé copié est anonyme, le lien vers la manche est mis à vide).
     */
    static Map<String, Integer> erase(Connection connection, UUID userId) throws SQLException {
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("live_matches", update(connection,
                "delete from learning.live_matches where launcher_id = ? or invitee_id = ?", userId, userId));
        counts.put("live_match_players", update(connection,
                "delete from learning.live_match_players where player_id = ?", userId));
        counts.put("live_match_ghosts", update(connection, "update learning.live_match_players set ghost_round_id = null"
                + " where ghost_round_id in (select id from learning.game_rounds where learner_id = ?)", userId));
        // Défis LinguaKlar (EVO-161) : parties du compte (E) ; brouillons d'aperçu d'un administrateur effacé (E) ; ses
        // défis envoyés restent sans auteur (A, les élèves du niveau y ont joué).
        counts.put("daily_challenge_plays", update(connection,
                "delete from learning.daily_challenge_plays where learner_id = ?", userId));
        counts.put("daily_challenge_drafts", update(connection,
                "delete from learning.daily_challenges where state = 'draft' and created_by = ?", userId));
        counts.put("daily_challenges", update(connection, "update learning.daily_challenges set created_by = null"
                + " where created_by = ?", userId));
        counts.put("challenge_entries", update(connection, "delete from learning.challenge_entries where learner_id = ?", userId));
        counts.put("challenges", update(connection, "delete from learning.challenges where author_id = ?", userId));
        counts.put("game_bests", update(connection, "delete from learning.game_bests where learner_id = ?", userId));
        counts.put("game_rounds", update(connection, "delete from learning.game_rounds where learner_id = ?", userId));
        counts.put("daily_words", update(connection,
                "delete from learning.daily_words where scope_kind = 'learner' and scope_id = ?", userId));
        return counts;
    }

    private static Map<String, String> exports() {
        Map<String, String> sections = new LinkedHashMap<>();
        sections.put("gameRounds", "select id, game, language_id, challenge_id, status, started_at, finished_at, duration_ms,"
                + " score, max_score, correct, total, flags from learning.game_rounds where learner_id = ?"
                + " order by started_at desc");
        sections.put("gameBests", "select * from learning.game_bests where learner_id = ? order by achieved_at desc");
        sections.put("challengesSent", "select * from learning.challenges where author_id = ? order by created_at desc");
        sections.put("challengeEntries", "select * from learning.challenge_entries where learner_id = ? order by played_at desc");
        sections.put("dailyWords", "select * from learning.daily_words where scope_kind = 'learner' and scope_id = ?"
                + " order by day desc");
        // Défis LinguaKlar (EVO-161) : parties de l'élève, avec le défi (niveau, jeu, ouverture), sans les autres joueurs.
        sections.put("dailyChallengePlays", "select p.challenge_id, c.kind, c.title, c.level_code, c.game, c.opens_at,"
                + " c.closes_at, p.learner_name, p.round_id, p.status, p.score, p.correct, p.total, p.duration_ms,"
                + " p.started_at, p.finished_at from learning.daily_challenge_plays p join learning.daily_challenges c"
                + " on c.id = p.challenge_id where p.learner_id = ? order by p.started_at desc");
        // Parties en direct (EVO-154) : salles où l'élève a joué ou qui l'invitaient, sans l'identifiant de l'autre élève.
        sections.put("liveMatches", "select m.id, m.kind, m.game, m.level_code, m.status, m.item_count, m.created_at,"
                + " m.starts_at, m.ended_at, m.launcher_id = ? as launched, p.round_id, p.joined_at, p.left_at"
                + " from learning.live_matches m left join learning.live_match_players p on p.match_id = m.id"
                + " and p.player_id = ? where p.player_id is not null or m.invitee_id = ? order by m.created_at desc");
        return Map.copyOf(sections);
    }

    private static int update(Connection connection, String sql, UUID id) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            statement.setObject(1, id);
            return statement.executeUpdate();
        }
    }

    private static int update(Connection connection, String sql, UUID first, UUID second) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            statement.setObject(1, first);
            statement.setObject(2, second);
            return statement.executeUpdate();
        }
    }

    // ---------------------------------------------------------------------------------------------------------------

    static Array uuids(Connection connection, Collection<UUID> ids) throws SQLException {
        return connection.createArrayOf("uuid", ids.toArray());
    }

    static String write(Object value) {
        try {
            return JSON.writeValueAsString(value);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException(error);
        }
    }

    static JsonNode tree(String value) throws SQLException {
        try {
            return value == null ? null : JSON.readTree(value);
        } catch (JsonProcessingException error) {
            throw new SQLException("unreadable game json", "XX000", error);
        }
    }

    private static RoundRow round(ResultSet rows) throws SQLException {
        List<Item> items;
        try {
            items = JSON.readValue(rows.getString("items"), new TypeReference<List<Item>>() {});
        } catch (JsonProcessingException error) {
            throw new SQLException("unreadable game items", "XX000", error);
        }
        Array flags = rows.getArray("flags");
        List<String> flagList = new ArrayList<>();
        if (flags != null) {
            for (Object value : (Object[]) flags.getArray()) flagList.add(String.valueOf(value));
        }
        return new RoundRow(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getString("game"), rows.getString("language_id"), rows.getObject("challenge_id", UUID.class),
                rows.getObject("daily_word_id", UUID.class), rows.getLong("seed"), List.copyOf(items),
                rows.getString("status"), rows.getObject("started_at", OffsetDateTime.class),
                rows.getObject("expires_at", OffsetDateTime.class), rows.getObject("finished_at", OffsetDateTime.class),
                integer(rows, "duration_ms"), integer(rows, "score"), integer(rows, "max_score"), integer(rows, "correct"),
                integer(rows, "total"), tree(rows.getString("answers")), tree(rows.getString("result")),
                List.copyOf(flagList), rows.getObject("client_id", UUID.class));
    }

    private static Integer integer(ResultSet rows, String column) throws SQLException {
        int value = rows.getInt(column);
        return rows.wasNull() ? null : value;
    }

    private static BestRow best(ResultSet rows) throws SQLException {
        return new BestRow(rows.getObject("learner_id", UUID.class), rows.getString("game"), rows.getString("period"),
                rows.getObject("period_start", LocalDate.class), rows.getInt("score"), rows.getInt("duration_ms"),
                rows.getObject("round_id", UUID.class), rows.getObject("achieved_at", OffsetDateTime.class));
    }

    private static ChallengeRow challenge(ResultSet rows) throws SQLException {
        return new ChallengeRow(rows.getObject("id", UUID.class), rows.getObject("author_id", UUID.class),
                rows.getString("author_role"), rows.getString("author_name"), rows.getString("game"),
                integer(rows, "target_score"), rows.getObject("author_round_id", UUID.class), rows.getString("scope_kind"),
                rows.getObject("scope_id", UUID.class), rows.getString("scope_name"), rows.getObject("school_id", UUID.class),
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("due_at", OffsetDateTime.class),
                rows.getString("status"), rows.getObject("closed_at", OffsetDateTime.class),
                rows.getObject("reminded_at", OffsetDateTime.class), rows.getObject("client_id", UUID.class));
    }

    private static EntryRow entry(ResultSet rows) throws SQLException {
        return new EntryRow(rows.getObject("challenge_id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getString("learner_name"), rows.getString("status"), integer(rows, "best_score"),
                rows.getObject("best_round_id", UUID.class), rows.getObject("played_at", OffsetDateTime.class),
                rows.getObject("decided_at", OffsetDateTime.class));
    }

    /** Petites aides de texte (troncature sûre). */
    static final class ExchangeText {
        private ExchangeText() {}

        static String cut(String value, int max) {
            if (value == null) return "";
            String strip = value.strip();
            return strip.codePointCount(0, strip.length()) <= max ? strip
                    : strip.substring(0, strip.offsetByCodePoints(0, max));
        }
    }
}
