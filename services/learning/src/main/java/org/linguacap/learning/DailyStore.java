package org.linguacap.learning;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.Outbox;
import org.linguacap.learning.GameRules.Item;

/**
 * Défis LinguaKlar (EVO-161) dans les tables d'Apprentissage : défis (corrigé gardé, jamais servi), participations, et
 * leurs événements (sujet « daily », sans élève : learner_id vide). Méthodes statiques sur une connexion, dans les
 * transactions de {@link GameStore} (mêmes verrous par élève pour une participation).
 */
final class DailyStore {
    private static final String COLUMNS = "id, kind, state, language_id, level_code, game, length, title, items, sources, "
            + "item_count, pool_version, slot_day, opens_at, closes_at, announce_at, announced_at, closed_at, cancelled_at, "
            + "created_by, batch_id, created_at";
    private static final String PLAY = "challenge_id, learner_id, learner_name, round_id, status, score, correct, total, "
            + "duration_ms, started_at, finished_at";

    private DailyStore() {}

    /** Défi tel qu'en base. */
    record Challenge(UUID id, String kind, String state, String languageId, String levelCode, String game, String length,
                     String title, List<Item> items, Map<String, String> sources, int itemCount, UUID poolVersion,
                     LocalDate slotDay, OffsetDateTime opensAt, OffsetDateTime closesAt, OffsetDateTime announceAt,
                     OffsetDateTime announcedAt, OffsetDateTime closedAt, OffsetDateTime cancelledAt, UUID createdBy,
                     UUID batchId, OffsetDateTime createdAt) {
        boolean scheduled() {
            return DailyRules.SCHEDULED.equals(state);
        }

        String status(Instant now) {
            return DailyRules.status(state, opensAt.toInstant(), closesAt.toInstant(), now);
        }
    }

    /** Participation d'un élève. */
    record Play(UUID challengeId, UUID learnerId, String learnerName, UUID roundId, String status, Integer score,
                Integer correct, Integer total, Integer durationMs, OffsetDateTime startedAt, OffsetDateTime finishedAt) {}

    /** Nouveau défi (brouillon d'aperçu ou défi programmé). */
    record NewChallenge(String kind, String state, String languageId, String levelCode, String game, String length,
                        String title, List<Item> items, Map<String, String> sources, UUID poolVersion, LocalDate slotDay,
                        Instant opensAt, Instant closesAt, Instant announceAt, UUID createdBy, UUID batchId) {}

    // ---------------------------------------------------------------------------------------------------------------
    // Défis

    /** Insère un défi ; pour un défi du jour déjà créé (même niveau, même jour), null. */
    static Challenge insert(Connection connection, NewChallenge challenge) throws SQLException {
        try (var insert = connection.prepareStatement("insert into learning.daily_challenges (kind, state, language_id,"
                + " level_code, game, length, title, items, sources, item_count, pool_version, slot_day, opens_at, closes_at,"
                + " announce_at, created_by, batch_id) values (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?, ?, ?, ?, ?)"
                + " on conflict do nothing returning " + COLUMNS)) {
            insert.setString(1, challenge.kind());
            insert.setString(2, challenge.state());
            insert.setString(3, challenge.languageId());
            insert.setString(4, challenge.levelCode());
            insert.setString(5, challenge.game());
            insert.setString(6, challenge.length());
            insert.setString(7, challenge.title());
            insert.setString(8, GameStore.write(challenge.items()));
            insert.setString(9, GameStore.write(challenge.sources() == null ? Map.of() : challenge.sources()));
            insert.setInt(10, DailyRules.units(challenge.game(), challenge.items()));
            insert.setObject(11, challenge.poolVersion());
            insert.setObject(12, challenge.slotDay());
            insert.setObject(13, CardRules.utc(challenge.opensAt()));
            insert.setObject(14, CardRules.utc(challenge.closesAt()));
            insert.setObject(15, CardRules.utc(challenge.announceAt()));
            insert.setObject(16, challenge.createdBy());
            insert.setObject(17, challenge.batchId());
            try (var rows = insert.executeQuery()) {
                return rows.next() ? challenge(rows) : null;
            }
        }
    }

    static Challenge get(Connection connection, UUID id, boolean lock) throws SQLException {
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.daily_challenges where id = ?"
                + (lock ? " for update" : ""))) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? challenge(rows) : null;
            }
        }
    }

    /** Défi du jour d'un niveau pour une journée, ou null. */
    static Challenge daily(Connection connection, String languageId, String level, LocalDate day) throws SQLException {
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.daily_challenges"
                + " where kind = 'daily' and language_id = ? and level_code = ? and slot_day = ?")) {
            query.setString(1, languageId);
            query.setString(2, level);
            query.setObject(3, day);
            try (var rows = query.executeQuery()) {
                return rows.next() ? challenge(rows) : null;
            }
        }
    }

    /** Jeu du défi du jour de la veille d'un niveau (pour en changer), ou null. */
    static String previousGame(Connection connection, String languageId, String level, LocalDate day) throws SQLException {
        Challenge before = daily(connection, languageId, level, day.minusDays(1));
        return before == null ? null : before.game();
    }

    /**
     * Défis d'un niveau vus par ses élèves : ouverts maintenant, puis fermés depuis moins de 7 jours (annulés après leur
     * annonce compris), les plus récents d'abord ; jamais un brouillon ni un défi à venir.
     */
    static List<Challenge> forLevel(Connection connection, String languageId, String level, Instant now) throws SQLException {
        List<Challenge> list = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.daily_challenges"
                + " where language_id = ? and level_code = ? and opens_at <= ? and closes_at > ?"
                + " and (state = 'scheduled' or state = 'cancelled' and announced_at is not null)"
                + " order by closes_at > ? desc, (kind = 'daily') desc, opens_at desc limit 40")) {
            query.setString(1, languageId);
            query.setString(2, level);
            query.setObject(3, CardRules.utc(now));
            query.setObject(4, CardRules.utc(now.minus(DailyRules.RECENT)));
            query.setObject(5, CardRules.utc(now));
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    /** Défis de l'administration : à venir, ouverts et fermés depuis 30 jours (jamais les brouillons), par ouverture. */
    static List<Challenge> recent(Connection connection, Instant now) throws SQLException {
        List<Challenge> list = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.daily_challenges"
                + " where state <> 'draft' and closes_at > ? order by opens_at desc limit 200")) {
            query.setObject(1, CardRules.utc(now.minus(java.time.Duration.ofDays(30))));
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    /** Brouillons d'aperçu d'un administrateur pour un envoi. */
    static List<Challenge> drafts(Connection connection, UUID batchId, UUID createdBy) throws SQLException {
        List<Challenge> list = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.daily_challenges"
                + " where state = 'draft' and batch_id = ? and created_by = ? order by level_code for update")) {
            query.setObject(1, batchId);
            query.setObject(2, createdBy);
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    /** Efface les brouillons d'aperçu d'un administrateur (nouvel aperçu). */
    static int dropDrafts(Connection connection, UUID createdBy) throws SQLException {
        try (var delete = connection.prepareStatement(
                "delete from learning.daily_challenges where state = 'draft' and created_by = ?")) {
            delete.setObject(1, createdBy);
            return delete.executeUpdate();
        }
    }

    /** Programme un brouillon : éléments gardés, ouverture, fermeture et annonce. */
    static void schedule(Connection connection, UUID id, String title, List<Item> items, String game, Instant opensAt,
                         Instant closesAt, Instant announceAt) throws SQLException {
        try (var update = connection.prepareStatement("""
                update learning.daily_challenges set state = 'scheduled', title = ?, items = ?::jsonb, item_count = ?,
                    opens_at = ?, closes_at = ?, announce_at = ?, created_at = now()
                where id = ? and state = 'draft'
                """)) {
            update.setString(1, title);
            update.setString(2, GameStore.write(items));
            update.setInt(3, DailyRules.units(game, items));
            update.setObject(4, CardRules.utc(opensAt));
            update.setObject(5, CardRules.utc(closesAt));
            update.setObject(6, CardRules.utc(announceAt));
            update.setObject(7, id);
            update.executeUpdate();
        }
    }

    static void cancel(Connection connection, UUID id, Instant now) throws SQLException {
        try (var update = connection.prepareStatement(
                "update learning.daily_challenges set state = 'cancelled', cancelled_at = ? where id = ? and state = 'scheduled'")) {
            update.setObject(1, CardRules.utc(now));
            update.setObject(2, id);
            update.executeUpdate();
        }
    }

    /** Défis à annoncer (annonce échue, encore ouverts), verrouillés pour ce passage. */
    static List<Challenge> dueAnnouncements(Connection connection, Instant now) throws SQLException {
        List<Challenge> list = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.daily_challenges"
                + " where state = 'scheduled' and announced_at is null and announce_at <= ? and closes_at > ?"
                + " order by announce_at limit 50 for update skip locked")) {
            query.setObject(1, CardRules.utc(now));
            query.setObject(2, CardRules.utc(now));
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    /** Défis fermés (grâce des dernières manches passée) dont les résultats ne sont pas encore annoncés. */
    static List<Challenge> dueClosings(Connection connection, Instant now) throws SQLException {
        List<Challenge> list = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.daily_challenges"
                + " where state = 'scheduled' and closed_at is null and closes_at <= ?"
                + " order by closes_at limit 50 for update skip locked")) {
            query.setObject(1, CardRules.utc(now.minus(DailyRules.GRACE)));
            try (var rows = query.executeQuery()) {
                while (rows.next()) list.add(challenge(rows));
            }
        }
        return list;
    }

    static void markAnnounced(Connection connection, UUID id, Instant now) throws SQLException {
        try (var update = connection.prepareStatement("update learning.daily_challenges set announced_at = ? where id = ?")) {
            update.setObject(1, CardRules.utc(now));
            update.setObject(2, id);
            update.executeUpdate();
        }
    }

    static void markClosed(Connection connection, UUID id, Instant now) throws SQLException {
        try (var update = connection.prepareStatement("update learning.daily_challenges set closed_at = ? where id = ?")) {
            update.setObject(1, CardRules.utc(now));
            update.setObject(2, id);
            update.executeUpdate();
        }
    }

    /** Purge : brouillons de plus d'un jour, défis fermés depuis plus de 12 mois (participations comprises). */
    static int purge(Connection connection, Instant now) throws SQLException {
        try (var delete = connection.prepareStatement("""
                delete from learning.daily_challenges
                where (state = 'draft' and created_at < ?) or closes_at < ?
                """)) {
            delete.setObject(1, CardRules.utc(now.minus(DailyRules.DRAFT_KEEP)));
            delete.setObject(2, CardRules.utc(now.minus(DailyRules.KEEP)));
            return delete.executeUpdate();
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Participations

    static Play play(Connection connection, UUID challengeId, UUID learnerId) throws SQLException {
        try (var query = connection.prepareStatement("select " + PLAY + " from learning.daily_challenge_plays"
                + " where challenge_id = ? and learner_id = ?")) {
            query.setObject(1, challengeId);
            query.setObject(2, learnerId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? play(rows) : null;
            }
        }
    }

    /** Participations de l'élève à ces défis (défi → participation). */
    static Map<UUID, Play> plays(Connection connection, List<UUID> challengeIds, UUID learnerId) throws SQLException {
        Map<UUID, Play> plays = new LinkedHashMap<>();
        if (challengeIds.isEmpty()) return plays;
        try (var query = connection.prepareStatement("select " + PLAY + " from learning.daily_challenge_plays"
                + " where challenge_id = any (?) and learner_id = ?")) {
            query.setArray(1, GameStore.uuids(connection, challengeIds));
            query.setObject(2, learnerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    Play play = play(rows);
                    plays.put(play.challengeId(), play);
                }
            }
        }
        return plays;
    }

    static void insertPlay(Connection connection, UUID challengeId, UUID learnerId, String name, UUID roundId, Instant now)
            throws SQLException {
        try (var insert = connection.prepareStatement("insert into learning.daily_challenge_plays (challenge_id, learner_id,"
                + " learner_name, round_id, status, started_at) values (?, ?, ?, ?, 'playing', ?)")) {
            insert.setObject(1, challengeId);
            insert.setObject(2, learnerId);
            insert.setString(3, name == null ? "" : name.length() > 80 ? name.substring(0, 80) : name);
            insert.setObject(4, roundId);
            insert.setObject(5, CardRules.utc(now));
            insert.executeUpdate();
        }
    }

    /**
     * Fin de la manche d'un défi : participation terminée avec son score (classement) ; une manche trop rapide ne compte
     * pas (void). Sans participation pour cette manche (manche ordinaire), rien.
     */
    static void finishPlay(Connection connection, UUID roundId, GameRules.Outcome outcome, Instant now) throws SQLException {
        boolean counted = !outcome.flags().contains(GameRules.TOO_FAST);
        try (var update = connection.prepareStatement("""
                update learning.daily_challenge_plays set status = ?, score = ?, correct = ?, total = ?, duration_ms = ?,
                    finished_at = ?
                where round_id = ? and status = 'playing'
                """)) {
            update.setString(1, counted ? DailyRules.FINISHED : DailyRules.VOID);
            update.setObject(2, counted ? outcome.score() : null);
            update.setInt(3, outcome.correct());
            update.setInt(4, outcome.total());
            update.setObject(5, counted ? (int) Math.min(GameRules.MAX_DURATION_MS, outcome.durationMs()) : null);
            update.setObject(6, CardRules.utc(now));
            update.setObject(7, roundId);
            update.executeUpdate();
        }
    }

    /** Manche d'un défi abandonnée : la participation ne compte pas (et ne se rejoue pas). */
    static void abandonPlay(Connection connection, UUID roundId, Instant now) throws SQLException {
        setPlayStatus(connection, roundId, DailyRules.ABANDONED, now);
    }

    /** Manche d'un défi échue sans fin : la participation ne compte pas. */
    static void voidPlay(Connection connection, UUID roundId, Instant now) throws SQLException {
        setPlayStatus(connection, roundId, DailyRules.VOID, now);
    }

    private static void setPlayStatus(Connection connection, UUID roundId, String status, Instant now) throws SQLException {
        try (var update = connection.prepareStatement("""
                update learning.daily_challenge_plays set status = ?, finished_at = ? where round_id = ? and status = 'playing'
                """)) {
            update.setString(1, status);
            update.setObject(2, CardRules.utc(now));
            update.setObject(3, roundId);
            update.executeUpdate();
        }
    }

    /** Participations terminées d'un défi (classement), meilleures d'abord ({@code limit} au plus). */
    static List<DailyRules.Finished> finished(Connection connection, UUID challengeId, int limit) throws SQLException {
        List<DailyRules.Finished> list = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select learner_id, learner_name, score, duration_ms, finished_at from learning.daily_challenge_plays
                where challenge_id = ? and status = 'finished'
                order by score desc, duration_ms, finished_at limit ?
                """)) {
            query.setObject(1, challengeId);
            query.setInt(2, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    list.add(new DailyRules.Finished(rows.getObject("learner_id", UUID.class), rows.getString("learner_name"),
                            rows.getInt("score"), rows.getInt("duration_ms"),
                            rows.getObject("finished_at", OffsetDateTime.class).toInstant()));
                }
            }
        }
        return list;
    }

    /** Place d'un score au classement (1 + participations meilleures), et nombre de participations terminées. */
    static int[] standing(Connection connection, UUID challengeId, Integer score, Integer durationMs) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) filter (where status = 'finished'),
                       count(*) filter (where status = 'finished' and (score > ? or score = ? and duration_ms < ?))
                from learning.daily_challenge_plays where challenge_id = ?
                """)) {
            query.setInt(1, score == null ? Integer.MAX_VALUE : score);
            query.setInt(2, score == null ? Integer.MAX_VALUE : score);
            query.setInt(3, durationMs == null ? 0 : durationMs);
            query.setObject(4, challengeId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return new int[] {score == null ? 0 : rows.getInt(2) + 1, rows.getInt(1)};
            }
        }
    }

    /** Participations terminées de plusieurs défis (nombre de joueurs). */
    static Map<UUID, Integer> playerCounts(Connection connection, List<UUID> challengeIds) throws SQLException {
        Map<UUID, Integer> counts = new LinkedHashMap<>();
        if (challengeIds.isEmpty()) return counts;
        try (var query = connection.prepareStatement("""
                select challenge_id, count(*) from learning.daily_challenge_plays
                where challenge_id = any (?) and status = 'finished' group by challenge_id
                """)) {
            query.setArray(1, GameStore.uuids(connection, challengeIds));
            try (var rows = query.executeQuery()) {
                while (rows.next()) counts.put(rows.getObject(1, UUID.class), rows.getInt(2));
            }
        }
        return counts;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Événements (sujet daily, sans élève)

    static void emit(Connection connection, String type, Challenge challenge, ObjectNode data) throws SQLException {
        data.put("challengeId", challenge.id().toString()).put("levelCode", challenge.levelCode())
                .put("languageId", challenge.languageId()).put("game", challenge.game()).put("kind", challenge.kind())
                .put("title", challenge.title()).put("itemCount", challenge.itemCount())
                .put("opensAt", challenge.opensAt().toInstant().toString())
                .put("closesAt", challenge.closesAt().toInstant().toString());
        Outbox.emit(connection, GameStore.OUTBOX, type, "daily", challenge.id().toString(), null, null, data);
    }

    /** Résultats d'un défi fermé : place et score de chaque participant (2 000 au plus), pour leurs avis. */
    static ArrayNode results(List<DailyRules.Ranked> ranked) {
        ArrayNode array = GameStore.JSON.createArrayNode();
        for (DailyRules.Ranked row : ranked) {
            array.addObject().put("learnerId", row.learnerId().toString()).put("rank", row.rank()).put("score", row.score());
        }
        return array;
    }

    // ---------------------------------------------------------------------------------------------------------------

    private static Challenge challenge(ResultSet rows) throws SQLException {
        List<Item> items;
        Map<String, String> sources;
        try {
            items = GameStore.JSON.readValue(rows.getString("items"), new TypeReference<List<Item>>() {});
            sources = GameStore.JSON.readValue(rows.getString("sources"), new TypeReference<Map<String, String>>() {});
        } catch (JsonProcessingException error) {
            throw new SQLException("unreadable daily challenge", "XX000", error);
        }
        return new Challenge(rows.getObject("id", UUID.class), rows.getString("kind"), rows.getString("state"),
                rows.getString("language_id"), rows.getString("level_code"), rows.getString("game"), rows.getString("length"),
                rows.getString("title"), List.copyOf(items), Map.copyOf(sources), rows.getInt("item_count"),
                rows.getObject("pool_version", UUID.class), rows.getObject("slot_day", LocalDate.class),
                rows.getObject("opens_at", OffsetDateTime.class), rows.getObject("closes_at", OffsetDateTime.class),
                rows.getObject("announce_at", OffsetDateTime.class), rows.getObject("announced_at", OffsetDateTime.class),
                rows.getObject("closed_at", OffsetDateTime.class), rows.getObject("cancelled_at", OffsetDateTime.class),
                rows.getObject("created_by", UUID.class), rows.getObject("batch_id", UUID.class),
                rows.getObject("created_at", OffsetDateTime.class));
    }

    private static Play play(ResultSet rows) throws SQLException {
        return new Play(rows.getObject("challenge_id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getString("learner_name"), rows.getObject("round_id", UUID.class), rows.getString("status"),
                (Integer) rows.getObject("score"), (Integer) rows.getObject("correct"), (Integer) rows.getObject("total"),
                (Integer) rows.getObject("duration_ms"), rows.getObject("started_at", OffsetDateTime.class),
                rows.getObject("finished_at", OffsetDateTime.class));
    }
}
