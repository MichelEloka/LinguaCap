package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.Outbox;
import org.linguacap.common.RequestLog;
import org.linguacap.learning.MeetingRules.Terms;

/**
 * Données des rencontres en ligne (EVO-137) : séries ({@code learning.meeting_series}) et rencontres
 * ({@code learning.meetings}), événements « meeting » dans la table de sortie d'Apprentissage. Les règles sont dans
 * {@link MeetingRules} ; les droits dans {@link MeetingResource}. Toute écriture d'une série se fait sous le verrou
 * consultatif de l'élève (une seule série en vigueur par élève).
 */
@ApplicationScoped
class MeetingStore {
    private static final Logger LOG = Logger.getLogger(MeetingStore.class);
    static final String OUTBOX = "learning.outbox_events";
    static final ObjectMapper JSON = new ObjectMapper();
    private static final int LOCK_SEED = 137;
    private static final String SERIES = "id, learner_id, teacher_id, status, frequency, weekday, local_time, duration_minutes, "
            + "first_at, link, next_sequence, next_date, proposal, proposed_by, proposer_id, proposed_at, proposal_note, "
            + "stop_cause, stop_reason, pause_reason, paused_at, stopped_at, created_at, updated_at";
    private static final String MEETING = "id, series_id, learner_id, teacher_id, sequence, starts_at, duration_minutes, status, "
            + "link, moved_from, move_reason, cancel_reason, changed_by, report, reported_at, reported_by, reminded_day_at, "
            + "reminded_soon_at, created_at, updated_at";
    /** Rubriques de l'export des données personnelles (EVO-049), ajoutées par LearningErasure. */
    static final Map<String, String> EXPORTS = exports();

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Termes proposés ou en vigueur, avec le lien de la série (null : pas encore donné). */
    record Proposal(Terms terms, String link) {}

    /** Série telle qu'en base ; terms null tant que la première proposition attend. */
    record SeriesRow(UUID id, UUID learnerId, UUID teacherId, String status, Terms terms, String link, int nextSequence,
                     LocalDate nextDate, Proposal proposal, String proposedBy, UUID proposerId, OffsetDateTime proposedAt,
                     String proposalNote, String stopCause, String stopReason, String pauseReason, OffsetDateTime pausedAt,
                     OffsetDateTime stoppedAt, OffsetDateTime createdAt, OffsetDateTime updatedAt) {
        boolean live() {
            return !MeetingRules.STOPPED.equals(status);
        }
    }

    /** Rencontre telle qu'en base. */
    record MeetingRow(UUID id, UUID seriesId, UUID learnerId, UUID teacherId, int sequence, OffsetDateTime startsAt,
                      int durationMinutes, String status, String link, OffsetDateTime movedFrom, String moveReason,
                      String cancelReason, UUID changedBy, String report, OffsetDateTime reportedAt, UUID reportedBy,
                      OffsetDateTime remindedDayAt, OffsetDateTime remindedSoonAt, OffsetDateTime createdAt,
                      OffsetDateTime updatedAt) {
        OffsetDateTime endsAt() {
            return startsAt.plusMinutes(durationMinutes);
        }
    }

    // --- Transactions ---------------------------------------------------------------------------------------------------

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
        LOG.errorf("Learning meeting operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Les rencontres sont temporairement indisponibles.");
    }

    /** Verrou des rencontres d'un élève, jusqu'à la fin de la transaction. */
    static void lock(Connection connection, UUID learnerId) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, ?))")) {
            lock.setString(1, "meetings:" + learnerId);
            lock.setLong(2, LOCK_SEED);
            lock.execute();
        }
    }

    // --- Séries -----------------------------------------------------------------------------------------------------------

    /** Série en vigueur (non arrêtée) d'un élève, ou null. */
    static SeriesRow live(Connection connection, UUID learnerId) throws SQLException {
        try (var query = connection.prepareStatement("select " + SERIES
                + " from learning.meeting_series where learner_id = ? and status <> 'stopped'")) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? series(rows) : null;
            }
        }
    }

    /** Dernière série d'un élève (arrêtée comprise), ou null. */
    static SeriesRow latest(Connection connection, UUID learnerId) throws SQLException {
        try (var query = connection.prepareStatement("select " + SERIES
                + " from learning.meeting_series where learner_id = ? order by (status <> 'stopped') desc, created_at desc limit 1")) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? series(rows) : null;
            }
        }
    }

    static SeriesRow series(Connection connection, UUID seriesId) throws SQLException {
        try (var query = connection.prepareStatement("select " + SERIES + " from learning.meeting_series where id = ?")) {
            query.setObject(1, seriesId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? series(rows) : null;
            }
        }
    }

    /** Séries en vigueur d'un professeur. */
    static List<SeriesRow> liveOfTeacher(Connection connection, UUID teacherId) throws SQLException {
        List<SeriesRow> found = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + SERIES
                + " from learning.meeting_series where teacher_id = ? and status <> 'stopped' order by created_at")) {
            query.setObject(1, teacherId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) found.add(series(rows));
            }
        }
        return found;
    }

    /** Séries actives dont la prochaine rencontre régulière tombe avant la date donnée (à compléter). */
    static List<SeriesRow> dueForTopUp(Connection connection, LocalDate before, int limit) throws SQLException {
        List<SeriesRow> found = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + SERIES + " from learning.meeting_series "
                + "where status = 'active' and next_date is not null and next_date <= ? order by next_date limit ?")) {
            query.setObject(1, before);
            query.setInt(2, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) found.add(series(rows));
            }
        }
        return found;
    }

    static UUID insertSeries(Connection connection, UUID learnerId, UUID teacherId, Proposal proposal, String proposedBy,
                             UUID proposerId, String note) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.meeting_series (learner_id, teacher_id, status, proposal, proposed_by, proposer_id,
                                                     proposed_at, proposal_note)
                values (?, ?, 'proposed', ?::jsonb, ?, ?, now(), ?) returning id
                """)) {
            insert.setObject(1, learnerId);
            insert.setObject(2, teacherId);
            insert.setString(3, proposalJson(proposal).toString());
            insert.setString(4, proposedBy);
            insert.setObject(5, proposerId);
            insert.setString(6, note);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    static void propose(Connection connection, UUID seriesId, Proposal proposal, String proposedBy, UUID proposerId,
                        String note) throws SQLException {
        update(connection, """
                update learning.meeting_series set proposal = ?::jsonb, proposed_by = ?, proposer_id = ?, proposed_at = now(),
                       proposal_note = ?, updated_at = now() where id = ?
                """, proposalJson(proposal).toString(), proposedBy, proposerId, note, seriesId);
    }

    static void clearProposal(Connection connection, UUID seriesId) throws SQLException {
        update(connection, """
                update learning.meeting_series set proposal = null, proposed_by = null, proposer_id = null, proposed_at = null,
                       proposal_note = null, updated_at = now() where id = ?
                """, seriesId);
    }

    /** Termes acceptés : en vigueur, proposition effacée, prochaine rencontre régulière à créer. */
    static void accept(Connection connection, UUID seriesId, Terms terms, String link, int nextSequence, LocalDate nextDate)
            throws SQLException {
        update(connection, """
                update learning.meeting_series set status = 'active', frequency = ?, weekday = ?, local_time = ?,
                       duration_minutes = ?, first_at = ?, link = ?, next_sequence = ?, next_date = ?, proposal = null,
                       proposed_by = null, proposer_id = null, proposed_at = null, proposal_note = null, pause_reason = null,
                       paused_at = null, updated_at = now() where id = ?
                """, terms.frequency(), terms.weekday() == null ? null : terms.weekday().shortValue(), terms.time(),
                (short) terms.durationMinutes(), terms.firstAt(), link, nextSequence, nextDate, seriesId);
    }

    static void pause(Connection connection, UUID seriesId, String reason) throws SQLException {
        update(connection, """
                update learning.meeting_series set status = 'paused', pause_reason = ?, paused_at = now(), next_date = null,
                       updated_at = now() where id = ?
                """, reason, seriesId);
    }

    static void resume(Connection connection, UUID seriesId, LocalDate nextDate) throws SQLException {
        update(connection, """
                update learning.meeting_series set status = 'active', pause_reason = null, paused_at = null, next_date = ?,
                       updated_at = now() where id = ?
                """, nextDate, seriesId);
    }

    static void stop(Connection connection, UUID seriesId, String cause, String reason) throws SQLException {
        update(connection, """
                update learning.meeting_series set status = 'stopped', stop_cause = ?, stop_reason = ?, stopped_at = now(),
                       next_date = null, proposal = null, proposed_by = null, proposer_id = null, proposed_at = null,
                       proposal_note = null, updated_at = now() where id = ?
                """, cause, reason, seriesId);
    }

    static void seriesLink(Connection connection, UUID seriesId, String link) throws SQLException {
        update(connection, "update learning.meeting_series set link = ?, updated_at = now() where id = ?", link, seriesId);
    }

    static void advance(Connection connection, UUID seriesId, int nextSequence, LocalDate nextDate) throws SQLException {
        update(connection, "update learning.meeting_series set next_sequence = ?, next_date = ?, updated_at = now() where id = ?",
                nextSequence, nextDate, seriesId);
    }

    // --- Rencontres -------------------------------------------------------------------------------------------------------

    /** Crée une rencontre (sans doublon de numéro dans la série) ; renvoie vrai si elle est nouvelle. */
    static boolean insertMeeting(Connection connection, SeriesRow series, int sequence, OffsetDateTime startsAt,
                                 int durationMinutes) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.meetings (series_id, learner_id, teacher_id, sequence, starts_at, duration_minutes)
                values (?, ?, ?, ?, ?, ?) on conflict (series_id, sequence) do nothing
                """)) {
            insert.setObject(1, series.id());
            insert.setObject(2, series.learnerId());
            insert.setObject(3, series.teacherId());
            insert.setInt(4, sequence);
            insert.setObject(5, startsAt);
            insert.setShort(6, (short) durationMinutes);
            return insert.executeUpdate() > 0;
        }
    }

    /** Efface les rencontres prévues d'une série qui n'ont pas encore commencé ; renvoie leur nombre. */
    static int deleteUpcoming(Connection connection, UUID seriesId, OffsetDateTime now) throws SQLException {
        return update(connection, "delete from learning.meetings where series_id = ? and status = 'planned' and starts_at > ?",
                seriesId, now);
    }

    static MeetingRow meeting(Connection connection, UUID meetingId) throws SQLException {
        try (var query = connection.prepareStatement("select " + MEETING + " from learning.meetings where id = ?")) {
            query.setObject(1, meetingId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? meeting(rows) : null;
            }
        }
    }

    /** Rencontres d'un élève depuis la date donnée (toutes ses séries), dans l'ordre. */
    static List<MeetingRow> ofLearner(Connection connection, UUID learnerId, OffsetDateTime from) throws SQLException {
        List<MeetingRow> found = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + MEETING
                + " from learning.meetings where learner_id = ? and starts_at >= ? order by starts_at, sequence")) {
            query.setObject(1, learnerId);
            query.setObject(2, from);
            try (var rows = query.executeQuery()) {
                while (rows.next()) found.add(meeting(rows));
            }
        }
        return found;
    }

    /** Rencontres des élèves donnés avec un professeur, entre deux dates, dans l'ordre. */
    static List<MeetingRow> ofTeacher(Connection connection, UUID teacherId, Collection<UUID> learnerIds, OffsetDateTime from,
                                      OffsetDateTime to) throws SQLException {
        List<MeetingRow> found = new ArrayList<>();
        if (learnerIds.isEmpty()) return found;
        try (var query = connection.prepareStatement("select " + MEETING + " from learning.meetings where teacher_id = ? "
                + "and learner_id = any(?) and starts_at >= ? and starts_at < ? order by starts_at, sequence")) {
            query.setObject(1, teacherId);
            query.setArray(2, connection.createArrayOf("uuid", learnerIds.toArray()));
            query.setObject(3, from);
            query.setObject(4, to);
            try (var rows = query.executeQuery()) {
                while (rows.next()) found.add(meeting(rows));
            }
        }
        return found;
    }

    static void move(Connection connection, UUID meetingId, OffsetDateTime startsAt, int durationMinutes, String reason,
                     UUID actorId) throws SQLException {
        update(connection, """
                update learning.meetings set moved_from = coalesce(moved_from, starts_at), starts_at = ?, duration_minutes = ?,
                       move_reason = ?, changed_by = ?, reminded_day_at = null, reminded_soon_at = null, updated_at = now()
                where id = ?
                """, startsAt, (short) durationMinutes, reason, actorId, meetingId);
    }

    static void cancel(Connection connection, UUID meetingId, String reason, UUID actorId) throws SQLException {
        update(connection, """
                update learning.meetings set status = 'cancelled', cancel_reason = ?, changed_by = ?, updated_at = now()
                where id = ?
                """, reason, actorId, meetingId);
    }

    static void meetingLink(Connection connection, UUID meetingId, String link) throws SQLException {
        update(connection, "update learning.meetings set link = ?, updated_at = now() where id = ?", link, meetingId);
    }

    static void report(Connection connection, UUID meetingId, String attendance, String report, UUID actorId) throws SQLException {
        update(connection, """
                update learning.meetings set status = ?, report = ?, reported_at = now(), reported_by = ?, updated_at = now()
                where id = ?
                """, attendance, report, actorId, meetingId);
    }

    /** Rencontres prévues à rappeler (veille ou 15 minutes) : début dans les 30 heures, rappel pas encore émis. */
    static List<MeetingRow> remindable(Connection connection, OffsetDateTime now, int limit) throws SQLException {
        List<MeetingRow> found = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + MEETING + " from learning.meetings m "
                + "where m.status = 'planned' and m.starts_at > ? and m.starts_at <= ? "
                + "and (m.reminded_day_at is null or m.reminded_soon_at is null) "
                + "and exists (select 1 from learning.meeting_series s where s.id = m.series_id and s.status = 'active') "
                + "order by m.starts_at limit ? for update of m skip locked")) {
            query.setObject(1, now);
            query.setObject(2, now.plusHours(30));
            query.setInt(3, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) found.add(meeting(rows));
            }
        }
        return found;
    }

    static void reminded(Connection connection, UUID meetingId, String reminder) throws SQLException {
        String column = "soon".equals(reminder) ? "reminded_soon_at" : "reminded_day_at";
        // Le rappel « dans 15 minutes » rend inutile celui de la veille, s'il ne part qu'à ce moment-là.
        String extra = "soon".equals(reminder) ? ", reminded_day_at = coalesce(reminded_day_at, now())" : "";
        update(connection, "update learning.meetings set " + column + " = now()" + extra + " where id = ?", meetingId);
    }

    // --- Événements -----------------------------------------------------------------------------------------------------

    /** Données communes d'un événement : élève, professeur, série (et l'auteur de l'action). */
    static ObjectNode data(SeriesRow series, UUID actorId) {
        ObjectNode data = JSON.createObjectNode().put("seriesId", series.id().toString())
                .put("learnerId", series.learnerId().toString()).put("teacherId", series.teacherId().toString());
        if (actorId != null) data.put("actorId", actorId.toString());
        return data;
    }

    static ObjectNode data(MeetingRow meeting, UUID actorId) {
        ObjectNode data = JSON.createObjectNode().put("meetingId", meeting.id().toString())
                .put("seriesId", meeting.seriesId().toString()).put("learnerId", meeting.learnerId().toString())
                .put("teacherId", meeting.teacherId().toString()).put("startsAt", meeting.startsAt().toString())
                .put("durationMinutes", meeting.durationMinutes());
        if (actorId != null) data.put("actorId", actorId.toString());
        return data;
    }

    /** Termes dans un événement : fréquence, jour, heure, durée, première rencontre (jamais le lien ni un texte). */
    static ObjectNode terms(ObjectNode data, Terms terms) {
        data.put("frequency", terms.frequency()).put("durationMinutes", terms.durationMinutes());
        if (terms.weekday() != null) data.put("weekday", terms.weekday());
        if (terms.time() != null) data.put("time", terms.time().toString());
        if (terms.firstAt() != null) data.put("firstAt", terms.firstAt().toString());
        return data;
    }

    static void emit(Connection connection, String type, UUID subjectId, UUID learnerId, ObjectNode data) throws SQLException {
        Outbox.emit(connection, OUTBOX, type, "meeting", subjectId.toString(), learnerId, RequestLog.current(), data);
    }

    // --- Effacement et export --------------------------------------------------------------------------------------------

    /**
     * Effacement d'un compte (EVO-049) : élève — séries et rencontres effacées (E) ; professeur — séries arrêtées,
     * rencontres à venir effacées, liens et motifs vidés (A), rencontres passées et comptes rendus gardés pour l'élève.
     */
    static Map<String, Integer> erase(Connection connection, UUID userId) throws SQLException {
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("meetings", update(connection, "delete from learning.meetings where learner_id = ?", userId));
        counts.put("meeting_series", update(connection, "delete from learning.meeting_series where learner_id = ?", userId));
        int upcoming = update(connection, "delete from learning.meetings where teacher_id = ? and status = 'planned' and starts_at > now()",
                userId);
        int anonymized = update(connection, """
                update learning.meetings set link = null, move_reason = null, cancel_reason = null, updated_at = now()
                where teacher_id = ? and (link is not null or move_reason is not null or cancel_reason is not null)
                """, userId);
        int stopped = update(connection, """
                update learning.meeting_series set status = 'stopped',
                       stop_cause = coalesce(stop_cause, 'account_erased'), stopped_at = coalesce(stopped_at, now()),
                       next_date = null, link = null, proposal = null, proposed_by = null, proposer_id = null,
                       proposed_at = null, proposal_note = null, stop_reason = null, pause_reason = null, updated_at = now()
                where teacher_id = ? and (status <> 'stopped' or link is not null or proposal_note is not null
                                          or stop_reason is not null or pause_reason is not null)
                """, userId);
        counts.put("teacher_meetings", upcoming + anonymized);
        counts.put("teacher_meeting_series", stopped);
        return counts;
    }

    private static Map<String, String> exports() {
        Map<String, String> exports = new LinkedHashMap<>();
        exports.put("meetingSeries", "select * from learning.meeting_series where learner_id = ? or teacher_id = ? "
                + "order by created_at desc");
        exports.put("meetings", "select * from learning.meetings where learner_id = ? or teacher_id = ? order by starts_at desc");
        return exports;
    }

    // --- Lecture ----------------------------------------------------------------------------------------------------------

    static ObjectNode proposalJson(Proposal proposal) {
        Terms terms = proposal.terms();
        ObjectNode node = JSON.createObjectNode().put("frequency", terms.frequency()).put("durationMinutes", terms.durationMinutes());
        if (terms.firstAt() != null) node.put("firstAt", terms.firstAt().toString());
        if (terms.weekday() != null) node.put("weekday", terms.weekday());
        if (terms.time() != null) node.put("time", terms.time().toString());
        if (proposal.link() != null) node.put("link", proposal.link());
        return node;
    }

    static Proposal proposal(JsonNode node) {
        if (node == null || !node.isObject()) return null;
        Terms terms = new Terms(node.hasNonNull("firstAt") ? OffsetDateTime.parse(node.path("firstAt").asText()) : null,
                node.path("frequency").asText(MeetingRules.ONCE),
                node.hasNonNull("weekday") ? node.path("weekday").asInt() : null,
                node.hasNonNull("time") ? LocalTime.parse(node.path("time").asText()) : null,
                node.path("durationMinutes").asInt(45));
        return new Proposal(terms, node.hasNonNull("link") ? node.path("link").asText() : null);
    }

    private static SeriesRow series(ResultSet rows) throws SQLException {
        String frequency = rows.getString("frequency");
        Terms terms = frequency == null ? null : new Terms(rows.getObject("first_at", OffsetDateTime.class), frequency,
                rows.getObject("weekday") == null ? null : rows.getInt("weekday"),
                rows.getObject("local_time", LocalTime.class), rows.getInt("duration_minutes"));
        Proposal proposal;
        try {
            String text = rows.getString("proposal");
            proposal = text == null ? null : proposal(JSON.readTree(text));
        } catch (Exception unreadable) {
            throw new SQLException("unreadable meeting proposal", "XX000");
        }
        return new SeriesRow(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getObject("teacher_id", UUID.class), rows.getString("status"), terms, rows.getString("link"),
                rows.getInt("next_sequence"), rows.getObject("next_date", LocalDate.class), proposal,
                rows.getString("proposed_by"), rows.getObject("proposer_id", UUID.class),
                rows.getObject("proposed_at", OffsetDateTime.class), rows.getString("proposal_note"),
                rows.getString("stop_cause"), rows.getString("stop_reason"), rows.getString("pause_reason"),
                rows.getObject("paused_at", OffsetDateTime.class), rows.getObject("stopped_at", OffsetDateTime.class),
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("updated_at", OffsetDateTime.class));
    }

    private static MeetingRow meeting(ResultSet rows) throws SQLException {
        return new MeetingRow(rows.getObject("id", UUID.class), rows.getObject("series_id", UUID.class),
                rows.getObject("learner_id", UUID.class), rows.getObject("teacher_id", UUID.class), rows.getInt("sequence"),
                rows.getObject("starts_at", OffsetDateTime.class), rows.getInt("duration_minutes"), rows.getString("status"),
                rows.getString("link"), rows.getObject("moved_from", OffsetDateTime.class), rows.getString("move_reason"),
                rows.getString("cancel_reason"), rows.getObject("changed_by", UUID.class), rows.getString("report"),
                rows.getObject("reported_at", OffsetDateTime.class), rows.getObject("reported_by", UUID.class),
                rows.getObject("reminded_day_at", OffsetDateTime.class), rows.getObject("reminded_soon_at", OffsetDateTime.class),
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("updated_at", OffsetDateTime.class));
    }

    private static int update(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            return statement.executeUpdate();
        }
    }
}
