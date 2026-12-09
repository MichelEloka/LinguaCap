package org.linguacap.learning;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Array;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.NewCard;
import org.linguacap.learning.CardRules.Reconciliation;
import org.linguacap.learning.CardRules.Schedule;
import org.linguacap.learning.CardRules.Settings;
import org.linguacap.learning.CardRules.TodayLog;

/**
 * Cartes de révision (EVO-047) dans les tables d'Apprentissage : jeu de l'élève, journal des révisions (purgé
 * au-delà de 12 mois), réglages. Les écritures d'un élève (complément du jeu, révisions) passent par un verrou
 * consultatif par élève : plafond de 9 000 cartes et débit de 600 révisions par jour tenus même en cas d'appels
 * simultanés. Les méthodes statiques reçoivent la connexion (testées contre une base jetable).
 */
@ApplicationScoped
class CardStore {
    private static final Logger LOG = Logger.getLogger(CardStore.class);
    private static final String COLUMNS = "id, language_id, source_kind, source_ref, facet, state, suspended_reason, step, "
            + "interval_days, ease, reps, lapses, due_at, last_reviewed_at, created_at";
    /** Graine du verrou consultatif des cartes (distincte de celle du carnet de mots). */
    private static final int LOCK_SEED = 47;
    private static final String REVISION = "revision-";
    /** Réactivation : nouvelle carte jamais révisée, carte en révision (intervalle acquis) ou en étape. */
    private static final String RESTORE = """
            state = case when reps = 0 then 'new' when interval_days > 0 then 'review' else 'learning' end,
            suspended_reason = null, due_at = case when reps = 0 then null else coalesce(due_at, now()) end
            """;

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Version d'une inscription (un niveau du parcours), de la plus récente à la plus ancienne. */
    record Enrollment(String levelCode, UUID versionId) {}

    /** Activité terminée dans le parcours ; sourceVersionId et sourceActivityId pour une activité ajoutée. */
    record StartedActivity(UUID versionId, String activityId, UUID sourceVersionId, String sourceActivityId) {}

    /**
     * Jeu de l'élève dans une langue : cartes, réglages (null sans ligne), notes du jour, jours de révision (400 derniers
     * jours, du plus récent au plus ancien), inscriptions et nombre total de cartes (toutes langues).
     */
    record Snapshot(List<CardRow> cards, Settings settings, List<TodayLog> today, List<LocalDate> days,
                    List<Enrollment> enrollments, int totalCards) {}

    /** Révision enregistrée ; replayed : même clientId déjà reçu (aucun second compte). */
    record Reviewed(CardRow card, boolean replayed) {}

    /** Révision de module d'une séance : élève, niveau de l'inscription et modules révisés. */
    record Revision(UUID learnerId, String levelCode, List<String> moduleIds) {}

    Snapshot snapshot(UUID learnerId, String languageId, Instant now) {
        return read("read card deck", connection -> snapshot(connection, learnerId, languageId, now));
    }

    List<StartedActivity> started(UUID learnerId) {
        return read("read started activities", connection -> started(connection, learnerId));
    }

    List<CardRow> apply(UUID learnerId, String languageId, Reconciliation changes) {
        return transaction("complete card deck", connection -> apply(connection, learnerId, languageId, changes));
    }

    Reviewed review(UUID learnerId, UUID cardId, String grade, String context, UUID sessionId, Integer durationMs,
                    UUID clientId, Instant now) {
        return transaction("review card", connection -> review(connection, learnerId, cardId, grade, context, sessionId,
                durationMs, clientId, now));
    }

    CardRow suspend(UUID learnerId, UUID cardId) {
        return transaction("suspend card", connection -> suspend(connection, learnerId, cardId));
    }

    CardRow unsuspend(UUID learnerId, UUID cardId) {
        return transaction("unsuspend card", connection -> unsuspend(connection, learnerId, cardId));
    }

    Settings settings(UUID learnerId) {
        return read("read card settings", connection -> settings(connection, learnerId));
    }

    Settings saveSettings(UUID learnerId, Settings settings) {
        return transaction("save card settings", connection -> saveSettings(connection, learnerId, settings));
    }

    int[] retention(UUID learnerId, Instant since) {
        return read("read card retention", connection -> retention(connection, learnerId, since));
    }

    Revision revision(UUID sessionId) {
        return read("read revision session", connection -> revision(connection, sessionId));
    }

    // ---------------------------------------------------------------------------------------------------------------

    static Snapshot snapshot(Connection connection, UUID learnerId, String languageId, Instant now) throws SQLException {
        List<CardRow> cards = cards(connection, learnerId, languageId);
        Settings settings = settings(connection, learnerId);
        LocalDate today = CardRules.day(now);
        List<TodayLog> logs = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select l.card_id, l.state_before, c.source_kind, c.source_ref
                from learning.review_logs l join learning.review_cards c on c.id = l.card_id
                where l.learner_id = ? and l.reviewed_at >= ? order by l.reviewed_at, l.id
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, CardRules.dayStart(today));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    logs.add(new TodayLog(rows.getObject("card_id", UUID.class),
                            CardRules.sourceKey(rows.getString("source_kind"), rows.getString("source_ref")),
                            rows.getString("state_before")));
                }
            }
        }
        List<LocalDate> days = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct (reviewed_at at time zone 'Europe/Paris')::date as day from learning.review_logs
                where learner_id = ? and reviewed_at >= ? order by day desc
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, CardRules.dayStart(today.minusDays(400)));
            try (var rows = query.executeQuery()) {
                while (rows.next()) days.add(rows.getObject("day", LocalDate.class));
            }
        }
        List<Enrollment> enrollments = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select level_code, track_version_id from learning.enrollments where learner_id = ?
                order by (status = 'active') desc, assigned_at desc
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    enrollments.add(new Enrollment(rows.getString("level_code"), rows.getObject("track_version_id", UUID.class)));
                }
            }
        }
        return new Snapshot(List.copyOf(cards), settings, List.copyOf(logs), List.copyOf(days), List.copyOf(enrollments),
                count(connection, learnerId));
    }

    /** Activités (leçons, exercices, missions) terminées dans les parcours de l'élève : modules commencés. */
    static List<StartedActivity> started(Connection connection, UUID learnerId) throws SQLException {
        List<StartedActivity> started = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct e.track_version_id, sa.activity_id, sa.source_version_id, sa.source_activity_id
                from learning.activity_progress p
                join learning.enrollments e on e.id = p.enrollment_id
                join learning.session_activities sa on sa.session_id = p.session_id and sa.activity_id = p.activity_id
                where p.learner_id = ? and p.completed_at is not null and sa.kind not in ('review', 'assessment')
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    started.add(new StartedActivity(rows.getObject("track_version_id", UUID.class),
                            rows.getString("activity_id"), rows.getObject("source_version_id", UUID.class),
                            rows.getString("source_activity_id")));
                }
            }
        }
        return List.copyOf(started);
    }

    /**
     * Complète le jeu : cartes manquantes créées (9 000 au plus par élève, recompté sous verrou), cartes dont la source
     * a disparu suspendues « removed », cartes « removed » dont la source est revenue réactivées dans leur état
     * (nouvelle, en étape ou en révision). Renvoie le jeu à jour dans la langue.
     */
    static List<CardRow> apply(Connection connection, UUID learnerId, String languageId, Reconciliation changes)
            throws SQLException {
        lock(connection, learnerId);
        int room = Math.max(0, CardRules.MAX_CARDS - count(connection, learnerId));
        if (!changes.create().isEmpty() && room > 0) {
            try (var insert = connection.prepareStatement("""
                    insert into learning.review_cards (learner_id, language_id, source_kind, source_ref, facet)
                    values (?, ?, ?, ?, ?) on conflict (learner_id, source_kind, source_ref, facet) do nothing
                    """)) {
                for (NewCard card : changes.create().subList(0, Math.min(room, changes.create().size()))) {
                    insert.setObject(1, learnerId);
                    insert.setString(2, languageId);
                    insert.setString(3, card.sourceKind());
                    insert.setString(4, card.sourceRef());
                    insert.setString(5, card.facet());
                    insert.addBatch();
                }
                insert.executeBatch();
            }
        }
        if (!changes.suspend().isEmpty()) {
            try (var update = connection.prepareStatement("""
                    update learning.review_cards set state = 'suspended', suspended_reason = 'removed'
                    where learner_id = ? and id = any(?) and state <> 'suspended'
                    """)) {
                update.setObject(1, learnerId);
                update.setArray(2, uuids(connection, changes.suspend()));
                update.executeUpdate();
            }
        }
        if (!changes.reactivate().isEmpty()) {
            try (var update = connection.prepareStatement("update learning.review_cards set " + RESTORE
                    + " where learner_id = ? and id = any(?) and state = 'suspended' and suspended_reason = 'removed'")) {
                update.setObject(1, learnerId);
                update.setArray(2, uuids(connection, changes.reactivate()));
                update.executeUpdate();
            }
        }
        return cards(connection, learnerId, languageId);
    }

    /**
     * Révision d'une carte de l'élève (null si elle ne lui appartient pas). Rejouée avec le même clientId : la carte
     * est renvoyée sans second compte (409 si ce clientId a servi à une autre carte). Suspendue : 409. Au-delà de 600
     * révisions dans le jour du pilote : 409. Séance d'une révision de module : celle de l'élève (404 sinon).
     */
    static Reviewed review(Connection connection, UUID learnerId, UUID cardId, String grade, String context,
                           UUID sessionId, Integer durationMs, UUID clientId, Instant now) throws SQLException {
        lock(connection, learnerId);
        CardRow card = lockCard(connection, learnerId, cardId);
        if (card == null) return null;
        if (clientId != null) {
            try (var query = connection.prepareStatement(
                    "select card_id from learning.review_logs where learner_id = ? and client_id = ?")) {
                query.setObject(1, learnerId);
                query.setObject(2, clientId);
                try (var rows = query.executeQuery()) {
                    if (rows.next()) {
                        if (!cardId.equals(rows.getObject(1, UUID.class))) {
                            throw HttpError.conflict("Cet identifiant de révision a déjà servi pour une autre carte.");
                        }
                        return new Reviewed(card, true);
                    }
                }
            }
        }
        if (card.suspended()) throw HttpError.conflict("Cette carte est suspendue : réactive-la pour la réviser.");
        if (sessionId != null) {
            try (var query = connection.prepareStatement(
                    "select 1 from learning.sessions where id = ? and learner_id = ?")) {
                query.setObject(1, sessionId);
                query.setObject(2, learnerId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Séance introuvable.");
                }
            }
        }
        try (var count = connection.prepareStatement(
                "select count(*) from learning.review_logs where learner_id = ? and reviewed_at >= ?")) {
            count.setObject(1, learnerId);
            count.setObject(2, CardRules.dayStart(CardRules.day(now)));
            try (var rows = count.executeQuery()) {
                rows.next();
                if (rows.getInt(1) >= CardRules.DAILY_REVIEWS) {
                    throw HttpError.conflict("Tu as déjà fait " + CardRules.DAILY_REVIEWS
                            + " révisions aujourd’hui : reprends demain.");
                }
            }
        }
        Schedule next = CardRules.review(card.schedule(), grade, cardId, now);
        OffsetDateTime reviewedAt = CardRules.utc(now);
        try (var update = connection.prepareStatement("""
                update learning.review_cards set state = ?, suspended_reason = null, step = ?, interval_days = ?,
                    ease = ?, reps = ?, lapses = ?, due_at = ?, last_reviewed_at = ?
                where id = ? and learner_id = ?
                """)) {
            update.setString(1, next.state());
            update.setInt(2, next.step());
            update.setInt(3, next.intervalDays());
            update.setBigDecimal(4, BigDecimal.valueOf(next.ease(), 2));
            update.setInt(5, next.reps());
            update.setInt(6, next.lapses());
            update.setObject(7, next.dueAt());
            update.setObject(8, reviewedAt);
            update.setObject(9, cardId);
            update.setObject(10, learnerId);
            update.executeUpdate();
        }
        try (var insert = connection.prepareStatement("""
                insert into learning.review_logs (card_id, learner_id, reviewed_at, grade, state_before, context,
                    session_id, duration_ms, interval_before, interval_after, client_id)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """)) {
            insert.setObject(1, cardId);
            insert.setObject(2, learnerId);
            insert.setObject(3, reviewedAt);
            insert.setString(4, grade);
            insert.setString(5, card.state());
            insert.setString(6, context);
            insert.setObject(7, sessionId);
            if (durationMs == null) insert.setNull(8, java.sql.Types.INTEGER);
            else insert.setInt(8, durationMs);
            insert.setInt(9, card.intervalDays());
            insert.setInt(10, next.intervalDays());
            insert.setObject(11, clientId);
            insert.executeUpdate();
        }
        // Journal conservé 12 mois.
        try (var purge = connection.prepareStatement(
                "delete from learning.review_logs where learner_id = ? and reviewed_at < ?")) {
            purge.setObject(1, learnerId);
            purge.setObject(2, CardRules.utc(now).minusMonths(12));
            purge.executeUpdate();
        }
        return new Reviewed(card.with(next, reviewedAt), false);
    }

    /** « Ne plus montrer » : carte suspendue par l'élève (sans effet si elle l'est déjà) ; null si elle n'est pas à lui. */
    static CardRow suspend(Connection connection, UUID learnerId, UUID cardId) throws SQLException {
        CardRow card = lockCard(connection, learnerId, cardId);
        if (card == null || card.suspended()) return card;
        try (var update = connection.prepareStatement("update learning.review_cards set state = 'suspended',"
                + " suspended_reason = 'learner' where id = ? and learner_id = ? returning " + COLUMNS)) {
            update.setObject(1, cardId);
            update.setObject(2, learnerId);
            try (var rows = update.executeQuery()) {
                rows.next();
                return card(rows);
            }
        }
    }

    /**
     * Réactive une carte suspendue par l'élève dans son état (sans effet si elle ne l'est pas) ; 409 pour une carte
     * retirée du cours ou du carnet (seul le retour de sa source la réactive) ; null si elle n'est pas à lui.
     */
    static CardRow unsuspend(Connection connection, UUID learnerId, UUID cardId) throws SQLException {
        CardRow card = lockCard(connection, learnerId, cardId);
        if (card == null || !card.suspended()) return card;
        if (CardRules.REMOVED.equals(card.suspendedReason())) {
            throw HttpError.conflict("Ce mot n’est plus dans le cours ni dans ton carnet : sa carte ne peut pas être réactivée.");
        }
        try (var update = connection.prepareStatement("update learning.review_cards set " + RESTORE
                + " where id = ? and learner_id = ? returning " + COLUMNS)) {
            update.setObject(1, cardId);
            update.setObject(2, learnerId);
            try (var rows = update.executeQuery()) {
                rows.next();
                return card(rows);
            }
        }
    }

    static Settings settings(Connection connection, UUID learnerId) throws SQLException {
        try (var query = connection.prepareStatement(
                "select new_per_day, max_reviews, facets from learning.card_settings where learner_id = ?")) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? settings(rows) : null;
            }
        }
    }

    static Settings saveSettings(Connection connection, UUID learnerId, Settings settings) throws SQLException {
        Array facets = connection.createArrayOf("text", settings.facets().toArray());
        try (var upsert = connection.prepareStatement("""
                insert into learning.card_settings (learner_id, new_per_day, max_reviews, facets) values (?, ?, ?, ?)
                on conflict (learner_id) do update set new_per_day = excluded.new_per_day,
                    max_reviews = excluded.max_reviews, facets = excluded.facets, updated_at = now()
                returning new_per_day, max_reviews, facets
                """)) {
            upsert.setObject(1, learnerId);
            upsert.setInt(2, settings.newPerDay());
            upsert.setInt(3, settings.maxReviews());
            upsert.setArray(4, facets);
            try (var rows = upsert.executeQuery()) {
                rows.next();
                return settings(rows);
            }
        } finally {
            facets.free();
        }
    }

    /** Révisions depuis since : {réussies (notées autrement que « À revoir »), total}. */
    static int[] retention(Connection connection, UUID learnerId, Instant since) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) filter (where grade <> 'again'), count(*) from learning.review_logs
                where learner_id = ? and reviewed_at >= ?
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, CardRules.utc(since));
            try (var rows = query.executeQuery()) {
                rows.next();
                return new int[] {rows.getInt(1), rows.getInt(2)};
            }
        }
    }

    /** Révision de module d'une séance : modules des créneaux « revision-… » (à défaut, le module de la séance). */
    static Revision revision(Connection connection, UUID sessionId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select s.learner_id, s.module_id, e.level_code,
                       array(select sa.activity_id from learning.session_activities sa
                             where sa.session_id = s.id and sa.kind = 'review' order by sa.position) as reviews
                from learning.sessions s join learning.enrollments e on e.id = s.enrollment_id where s.id = ?
                """)) {
            query.setObject(1, sessionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                List<String> modules = new ArrayList<>();
                Array reviews = rows.getArray("reviews");
                try {
                    for (Object value : (Object[]) reviews.getArray()) {
                        String activity = String.valueOf(value);
                        if (activity.startsWith(REVISION)) modules.add(activity.substring(REVISION.length()));
                    }
                } finally {
                    reviews.free();
                }
                if (modules.isEmpty()) modules.add(rows.getString("module_id"));
                return new Revision(rows.getObject("learner_id", UUID.class), rows.getString("level_code"),
                        List.copyOf(modules));
            }
        }
    }

    // ---------------------------------------------------------------------------------------------------------------

    static List<CardRow> cards(Connection connection, UUID learnerId, String languageId) throws SQLException {
        try (var query = connection.prepareStatement("select " + COLUMNS
                + " from learning.review_cards where learner_id = ? and language_id = ? order by created_at, id")) {
            query.setObject(1, learnerId);
            query.setString(2, languageId);
            try (var rows = query.executeQuery()) {
                List<CardRow> cards = new ArrayList<>();
                while (rows.next()) cards.add(card(rows));
                return cards;
            }
        }
    }

    private static CardRow lockCard(Connection connection, UUID learnerId, UUID cardId) throws SQLException {
        try (var query = connection.prepareStatement("select " + COLUMNS
                + " from learning.review_cards where id = ? and learner_id = ? for update")) {
            query.setObject(1, cardId);
            query.setObject(2, learnerId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? card(rows) : null;
            }
        }
    }

    private static int count(Connection connection, UUID learnerId) throws SQLException {
        try (var count = connection.prepareStatement("select count(*) from learning.review_cards where learner_id = ?")) {
            count.setObject(1, learnerId);
            try (var rows = count.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static void lock(Connection connection, UUID learnerId) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, " + LOCK_SEED + "))")) {
            lock.setString(1, learnerId.toString());
            lock.execute();
        }
    }

    private static Array uuids(Connection connection, Collection<UUID> ids) throws SQLException {
        return connection.createArrayOf("uuid", ids.toArray());
    }

    private static CardRow card(ResultSet rows) throws SQLException {
        return new CardRow(rows.getObject("id", UUID.class), rows.getString("language_id"),
                rows.getString("source_kind"), rows.getString("source_ref"),
                rows.getString("facet"), rows.getString("state"), rows.getString("suspended_reason"), rows.getInt("step"),
                rows.getInt("interval_days"), rows.getBigDecimal("ease").movePointRight(2)
                        .setScale(0, RoundingMode.HALF_UP).intValueExact(),
                rows.getInt("reps"), rows.getInt("lapses"), rows.getObject("due_at", OffsetDateTime.class),
                rows.getObject("last_reviewed_at", OffsetDateTime.class), rows.getObject("created_at", OffsetDateTime.class));
    }

    private static Settings settings(ResultSet rows) throws SQLException {
        Array facets = rows.getArray("facets");
        try {
            List<String> values = new ArrayList<>();
            for (Object value : (Object[]) facets.getArray()) values.add(String.valueOf(value));
            return new Settings(rows.getInt("new_per_day"), rows.getInt("max_reviews"), CardRules.canonical(values));
        } finally {
            facets.free();
        }
    }

    private <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            throw failure(operation, error);
        }
    }

    private <T> T transaction(String operation, Work<T> work) {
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
        LOG.errorf("Learning card operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Les cartes de révision sont temporairement indisponibles.");
    }
}
