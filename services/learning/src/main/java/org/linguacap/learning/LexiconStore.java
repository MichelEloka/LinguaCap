package org.linguacap.learning;

import com.fasterxml.jackson.databind.node.ObjectNode;
import java.sql.Array;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.Outbox;

/**
 * Lexique LinguaKlar et signalements « ce mot existe » dans les tables d'Apprentissage (EVO-160) : méthodes statiques
 * sur une connexion. Données d'élève à conservation courte : un signalement décidé devient anonyme (élève, manche et sens
 * proposé vidés) et s'efface au bout de 90 jours ; un signalement jamais décidé s'efface au bout de 12 mois ; le compteur
 * du jour, au bout de deux jours ; tout ce qui reste d'un élève s'efface avec son compte.
 */
final class LexiconStore {
    static final String PENDING = "pending";
    static final String ACCEPTED = "accepted";
    static final String REFUSED = "refused";
    static final Duration DECIDED_KEEP = Duration.ofDays(90);
    static final Duration PENDING_KEEP = Duration.ofDays(365);
    static final ZoneId PARIS = ZoneId.of("Europe/Paris");
    private static final String WORD = "id, level_code, word, article, plural, part_of_speech, translation, translation_en,"
            + " themes, source, state, updated_at";
    private static final String REPORT = "id, learner_id, language_id, level_code, round_id, game, item_id, theme, letter,"
            + " word, word_key, meaning, status, reason, lexicon_word_id, decided_at, created_at";

    private LexiconStore() {}

    /** Signalement tel qu'en base. */
    record ReportRow(UUID id, UUID learnerId, String languageId, String levelCode, UUID roundId, String game, String itemId,
                     String theme, String letter, String word, String wordKey, String meaning, String status, String reason,
                     UUID lexiconWordId, OffsetDateTime decidedAt, OffsetDateTime createdAt) {}

    /** Nouveau signalement (vérifié par le service). */
    record NewReport(UUID learnerId, String languageId, String levelCode, UUID roundId, String game, String itemId,
                     String theme, String letter, String word, String meaning) {}

    // ---------------------------------------------------------------------------------------------------------------
    // Mots

    /** Lignes du lexique d'une langue (instantané des jeux et de l'administration). */
    static List<Lexicon.Row> rows(Connection connection, String languageId) throws SQLException {
        List<Lexicon.Row> rows = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + WORD
                + " from learning.lexicon_words where language_id = ? order by created_at, id")) {
            query.setString(1, languageId);
            try (var result = query.executeQuery()) {
                while (result.next()) rows.add(row(result));
            }
        }
        return rows;
    }

    static Lexicon.Row row(Connection connection, UUID id, boolean lock) throws SQLException {
        try (var query = connection.prepareStatement("select " + WORD + " from learning.lexicon_words where id = ?"
                + (lock ? " for update" : ""))) {
            query.setObject(1, id);
            try (var result = query.executeQuery()) {
                return result.next() ? row(result) : null;
            }
        }
    }

    /** Ligne d'un mot (même texte comparable, même article), ou null. */
    static Lexicon.Row byIdentity(Connection connection, String languageId, String word, String article, boolean lock)
            throws SQLException {
        try (var query = connection.prepareStatement("select " + WORD + " from learning.lexicon_words"
                + " where language_id = ? and word_key = ? and coalesce(article, '') = ?" + (lock ? " for update" : ""))) {
            query.setString(1, languageId);
            query.setString(2, Lexicon.key(word));
            query.setString(3, article == null ? "" : article);
            try (var result = query.executeQuery()) {
                return result.next() ? row(result) : null;
            }
        }
    }

    static Lexicon.Row insert(Connection connection, String languageId, Lexicon.Row word, UUID actorId, Instant now)
            throws SQLException {
        try (var insert = connection.prepareStatement("insert into learning.lexicon_words (language_id, level_code, word,"
                + " word_key, article, plural, part_of_speech, translation, translation_en, themes, source, state, created_by,"
                + " updated_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
                + " returning " + WORD)) {
            insert.setString(1, languageId);
            insert.setString(2, word.levelCode());
            insert.setString(3, word.word());
            insert.setString(4, Lexicon.key(word.word()));
            insert.setString(5, word.article());
            insert.setString(6, word.plural());
            insert.setString(7, word.partOfSpeech());
            insert.setString(8, word.translation());
            insert.setString(9, word.translationEn());
            insert.setArray(10, texts(connection, word.themes()));
            insert.setString(11, word.source());
            insert.setString(12, word.state());
            insert.setObject(13, actorId);
            insert.setObject(14, actorId);
            insert.setObject(15, CardRules.utc(now));
            insert.setObject(16, CardRules.utc(now));
            try (var result = insert.executeQuery()) {
                result.next();
                return row(result);
            }
        }
    }

    /** Met à jour une ligne (tous ses champs, sauf la langue et la source). */
    static Lexicon.Row update(Connection connection, UUID id, Lexicon.Row word, UUID actorId, Instant now)
            throws SQLException {
        try (var update = connection.prepareStatement("update learning.lexicon_words set level_code = ?, word = ?,"
                + " word_key = ?, article = ?, plural = ?, part_of_speech = ?, translation = ?, translation_en = ?, themes = ?,"
                + " state = ?, updated_by = ?, updated_at = ? where id = ? returning " + WORD)) {
            update.setString(1, word.levelCode());
            update.setString(2, word.word());
            update.setString(3, Lexicon.key(word.word()));
            update.setString(4, word.article());
            update.setString(5, word.plural());
            update.setString(6, word.partOfSpeech());
            update.setString(7, word.translation());
            update.setString(8, word.translationEn());
            update.setArray(9, texts(connection, word.themes()));
            update.setString(10, word.state());
            update.setObject(11, actorId);
            update.setObject(12, CardRules.utc(now));
            update.setObject(13, id);
            try (var result = update.executeQuery()) {
                return result.next() ? row(result) : null;
            }
        }
    }

    /** Mots actifs ou masqués par niveau (lignes de l'équipe et des signalements, réglages des mots des cours). */
    static Map<String, int[]> levelCounts(Connection connection, String languageId) throws SQLException {
        Map<String, int[]> counts = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select level_code, count(*) filter (where source <> 'course' and state = 'active'),
                       count(*) filter (where state = 'hidden')
                from learning.lexicon_words where language_id = ? group by level_code order by level_code
                """)) {
            query.setString(1, languageId);
            try (var result = query.executeQuery()) {
                while (result.next()) counts.put(result.getString(1), new int[] {result.getInt(2), result.getInt(3)});
            }
        }
        return counts;
    }

    private static Lexicon.Row row(ResultSet result) throws SQLException {
        List<String> themes = new ArrayList<>();
        Array array = result.getArray("themes");
        if (array != null) for (Object value : (Object[]) array.getArray()) themes.add(String.valueOf(value));
        OffsetDateTime updated = result.getObject("updated_at", OffsetDateTime.class);
        return new Lexicon.Row(result.getObject("id", UUID.class), result.getString("level_code"), result.getString("word"),
                result.getString("article"), result.getString("plural"), result.getString("part_of_speech"),
                result.getString("translation"), result.getString("translation_en"), List.copyOf(themes),
                result.getString("source"), result.getString("state"), updated == null ? null : updated.toInstant());
    }

    private static Array texts(Connection connection, List<String> values) throws SQLException {
        return connection.createArrayOf("text", (values == null ? List.<String>of() : values).toArray());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Signalements

    static ReportRow insertReport(Connection connection, NewReport report, Instant now) throws SQLException {
        try (var insert = connection.prepareStatement("insert into learning.word_reports (learner_id, language_id,"
                + " level_code, round_id, game, item_id, theme, letter, word, word_key, meaning, created_at)"
                + " values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning " + REPORT)) {
            insert.setObject(1, report.learnerId());
            insert.setString(2, report.languageId());
            insert.setString(3, report.levelCode());
            insert.setObject(4, report.roundId());
            insert.setString(5, report.game());
            insert.setString(6, report.itemId());
            insert.setString(7, report.theme());
            insert.setString(8, report.letter());
            insert.setString(9, report.word());
            insert.setString(10, Lexicon.key(report.word()));
            insert.setString(11, report.meaning());
            insert.setObject(12, CardRules.utc(now));
            try (var result = insert.executeQuery()) {
                result.next();
                return report(result);
            }
        }
    }

    /** Signalement en attente de l'élève pour ce mot (toutes manches), ou null. */
    static ReportRow pendingOf(Connection connection, UUID learnerId, String languageId, String word) throws SQLException {
        try (var query = connection.prepareStatement("select " + REPORT + " from learning.word_reports"
                + " where learner_id = ? and language_id = ? and word_key = ? and status = 'pending'")) {
            query.setObject(1, learnerId);
            query.setString(2, languageId);
            query.setString(3, Lexicon.key(word));
            try (var result = query.executeQuery()) {
                return result.next() ? report(result) : null;
            }
        }
    }

    /** Signalements en attente de l'élève pour une manche. */
    static List<ReportRow> pendingOfRound(Connection connection, UUID learnerId, UUID roundId) throws SQLException {
        return reports(connection, "select " + REPORT + " from learning.word_reports where learner_id = ? and round_id = ?"
                + " and status = 'pending' order by created_at", learnerId, roundId);
    }

    /** File de l'équipe : signalements en attente d'une langue, les plus anciens d'abord (2 000 au plus). */
    static List<ReportRow> queue(Connection connection, String languageId) throws SQLException {
        try (var query = connection.prepareStatement("select " + REPORT + " from learning.word_reports"
                + " where language_id = ? and status = 'pending' order by created_at, id limit 2000")) {
            query.setString(1, languageId);
            return list(query);
        }
    }

    /** Décisions récentes d'une langue (30 jours, 60 au plus), les plus récentes d'abord. */
    static List<ReportRow> decided(Connection connection, String languageId, Instant now) throws SQLException {
        try (var query = connection.prepareStatement("select " + REPORT + " from learning.word_reports"
                + " where language_id = ? and status <> 'pending' and decided_at > ? order by decided_at desc, id limit 60")) {
            query.setString(1, languageId);
            query.setObject(2, CardRules.utc(now.minus(Duration.ofDays(30))));
            return list(query);
        }
    }

    static ReportRow report(Connection connection, UUID id, boolean lock) throws SQLException {
        try (var query = connection.prepareStatement("select " + REPORT + " from learning.word_reports where id = ?"
                + (lock ? " for update" : ""))) {
            query.setObject(1, id);
            try (var result = query.executeQuery()) {
                return result.next() ? report(result) : null;
            }
        }
    }

    /** Signalements en attente d'un même mot (toutes les demandes d'élèves), verrouillés pour la décision. */
    static List<ReportRow> pendingSame(Connection connection, String languageId, String wordKey) throws SQLException {
        try (var query = connection.prepareStatement("select " + REPORT + " from learning.word_reports"
                + " where language_id = ? and word_key = ? and status = 'pending' order by created_at for update")) {
            query.setString(1, languageId);
            query.setString(2, wordKey);
            return list(query);
        }
    }

    /**
     * Décide des signalements : statut, motif d'un refus, mot du lexique d'une acceptation ; chaque signalement devient
     * anonyme (élève, manche et sens proposé vidés).
     */
    static int decide(Connection connection, List<UUID> ids, String status, String reason, UUID wordId, UUID actorId,
                      Instant now) throws SQLException {
        if (ids.isEmpty()) return 0;
        try (var update = connection.prepareStatement("""
                update learning.word_reports set status = ?, reason = ?, lexicon_word_id = ?, decided_by = ?, decided_at = ?,
                       learner_id = null, round_id = null, meaning = null
                where id = any(?) and status = 'pending'
                """)) {
            update.setString(1, status);
            update.setString(2, reason);
            update.setObject(3, wordId);
            update.setObject(4, actorId);
            update.setObject(5, CardRules.utc(now));
            update.setArray(6, connection.createArrayOf("uuid", ids.toArray()));
            return update.executeUpdate();
        }
    }

    /** Signalements d'un élève aujourd'hui (jour de Paris) après celui-ci : compteur incrémenté. */
    static int countToday(Connection connection, UUID learnerId, Instant now) throws SQLException {
        try (var upsert = connection.prepareStatement("""
                insert into learning.word_report_days (learner_id, day, reports) values (?, ?, 1)
                on conflict (learner_id, day) do update set reports = least(100, learning.word_report_days.reports + 1)
                returning reports
                """)) {
            upsert.setObject(1, learnerId);
            upsert.setObject(2, today(now));
            try (var result = upsert.executeQuery()) {
                result.next();
                return result.getInt(1);
            }
        }
    }

    /** Signalements de l'élève aujourd'hui (jour de Paris). */
    static int today(Connection connection, UUID learnerId, Instant now) throws SQLException {
        try (var query = connection.prepareStatement(
                "select reports from learning.word_report_days where learner_id = ? and day = ?")) {
            query.setObject(1, learnerId);
            query.setObject(2, today(now));
            try (var result = query.executeQuery()) {
                return result.next() ? result.getInt(1) : 0;
            }
        }
    }

    static LocalDate today(Instant now) {
        return now.atZone(PARIS).toLocalDate();
    }

    /** Mots signalés en attente (mots différents), pour « À traiter ». */
    static int pendingWords(Connection connection) throws SQLException {
        try (var query = connection.prepareStatement(
                "select count(distinct (language_id, word_key)) from learning.word_reports where status = 'pending'");
             var result = query.executeQuery()) {
            result.next();
            return result.getInt(1);
        }
    }

    /** Niveau d'une manche (colonne level_code), ou null. */
    static String roundLevel(Connection connection, UUID roundId) throws SQLException {
        try (var query = connection.prepareStatement("select level_code from learning.game_rounds where id = ?")) {
            query.setObject(1, roundId);
            try (var result = query.executeQuery()) {
                return result.next() ? result.getString(1) : null;
            }
        }
    }

    /**
     * Purge : signalements décidés depuis plus de 90 jours, en attente depuis plus de 12 mois ; compteurs du jour de plus
     * de deux jours.
     */
    static int purge(Connection connection, Instant now) throws SQLException {
        int deleted;
        try (var delete = connection.prepareStatement("""
                delete from learning.word_reports
                where (status <> 'pending' and decided_at < ?) or (status = 'pending' and created_at < ?)
                """)) {
            delete.setObject(1, CardRules.utc(now.minus(DECIDED_KEEP)));
            delete.setObject(2, CardRules.utc(now.minus(PENDING_KEEP)));
            deleted = delete.executeUpdate();
        }
        try (var delete = connection.prepareStatement("delete from learning.word_report_days where day < ?")) {
            delete.setObject(1, today(now).minusDays(2));
            deleted += delete.executeUpdate();
        }
        return deleted;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Événements (sujet lexicon)

    static void emit(Connection connection, String type, String subjectId, UUID learnerId, ObjectNode data)
            throws SQLException {
        Outbox.emit(connection, GameStore.OUTBOX, type, "lexicon", subjectId, learnerId, null, data);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Effacement (EVO-049) et export

    /**
     * Efface ce qui reste d'un compte : signalements en attente de l'élève et son compteur du jour (E) ; l'équipe qui a
     * ajouté ou décidé garde ses mots et ses décisions, sans son identifiant (A). Les signalements décidés sont déjà
     * anonymes.
     */
    static Map<String, Integer> erase(Connection connection, UUID userId) throws SQLException {
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("word_reports", update(connection, "delete from learning.word_reports where learner_id = ?", userId));
        counts.put("word_report_days", update(connection, "delete from learning.word_report_days where learner_id = ?", userId));
        counts.put("word_report_deciders", update(connection,
                "update learning.word_reports set decided_by = null where decided_by = ?", userId));
        counts.put("lexicon_words_authors", update(connection, "update learning.lexicon_words set created_by = null"
                + " where created_by = ?", userId));
        counts.put("lexicon_words_editors", update(connection, "update learning.lexicon_words set updated_by = null"
                + " where updated_by = ?", userId));
        return counts;
    }

    /** Rubriques de l'export des données personnelles : signalements en attente de l'élève (les décidés sont anonymes). */
    static final Map<String, String> EXPORTS = Map.of("wordReports", "select word, game, level_code, theme, letter, meaning,"
            + " status, created_at from learning.word_reports where learner_id = ? order by created_at desc");

    private static int update(Connection connection, String sql, UUID id) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            statement.setObject(1, id);
            return statement.executeUpdate();
        }
    }

    private static List<ReportRow> reports(Connection connection, String sql, UUID first, UUID second) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, first);
            query.setObject(2, second);
            return list(query);
        }
    }

    private static List<ReportRow> list(java.sql.PreparedStatement query) throws SQLException {
        List<ReportRow> list = new ArrayList<>();
        try (var result = query.executeQuery()) {
            while (result.next()) list.add(report(result));
        }
        return list;
    }

    private static ReportRow report(ResultSet result) throws SQLException {
        return new ReportRow(result.getObject("id", UUID.class), result.getObject("learner_id", UUID.class),
                result.getString("language_id"), result.getString("level_code"), result.getObject("round_id", UUID.class),
                result.getString("game"), result.getString("item_id"), result.getString("theme"), result.getString("letter"),
                result.getString("word"), result.getString("word_key"), result.getString("meaning"), result.getString("status"),
                result.getString("reason"), result.getObject("lexicon_word_id", UUID.class),
                result.getObject("decided_at", OffsetDateTime.class), result.getObject("created_at", OffsetDateTime.class));
    }
}
