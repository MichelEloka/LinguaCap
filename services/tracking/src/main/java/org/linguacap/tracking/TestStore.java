package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Recette des testeurs (EVO-058) dans le schéma tracking : verdict courant de chaque testeur sur chaque fonctionnalité
 * ({@code test_results} : ça marche, ne marche pas, à retester), avis sur les modules de cours
 * ({@code module_reviews}, un par testeur et par module, remis « à lire » à chaque envoi) et synthèse de
 * l'administration. Un verdict « ne marche pas » crée son retour (signalement de cible feature) dans la même transaction.
 * Les droits (testeur, administration) sont décidés avant l'appel (TestResource).
 */
@ApplicationScoped
class TestStore {
    private static final Logger LOG = Logger.getLogger(TestStore.class);
    static final String OK = "ok";
    static final String KO = "ko";
    static final String RETEST = "retest";
    private static final String REVIEW_SELECT = """
            select id, reviewer_id, reviewer_role, module_id, module_title, level_code, language_id, track_version_id,
                   rating, opinion, improvements, created_at, updated_at, handled_at
            from tracking.module_reviews
            """;

    @Inject AgroalDataSource dataSource;

    /** Verdict courant d'un testeur sur une fonctionnalité. */
    record ResultRow(String featureId, String verdict, OffsetDateTime updatedAt) {}

    /** Verdict enregistré et, pour « ne marche pas », le retour créé (ou rejoué). */
    record Verdict(ResultRow result, ReportStore.Created report) {}

    /** Avis d'un testeur sur un module ; handledAt : « pris en compte » par l'administration, null à lire. */
    record ReviewRow(UUID id, UUID reviewerId, String reviewerRole, String moduleId, String moduleTitle, String levelCode,
                     String languageId, UUID trackVersionId, int rating, String opinion, String improvements,
                     OffsetDateTime createdAt, OffsetDateTime updatedAt, OffsetDateTime handledAt) {}

    /** Avis à enregistrer, contrôlé par TestRules. */
    record NewReview(UUID reviewerId, String reviewerRole, String moduleId, String moduleTitle, String levelCode,
                     String languageId, UUID trackVersionId, int rating, String opinion, String improvements) {}

    /** À lire par l'administration : retours des testeurs nouveaux, avis sur les modules non pris en compte. */
    record Todo(int feedback, int reviews) {}

    record FeatureLine(String featureId, int ok, int ko, int retest, int feedbackOpen, int ideasOpen, OffsetDateTime lastAt) {}

    record TesterLine(UUID testerId, String role, int ok, int ko, int retest, int ideas, int reviews,
                      OffsetDateTime lastActivityAt) {}

    record ModuleLine(String moduleId, String moduleTitle, String levelCode, int reviews, double average, int unhandled) {}

    record Overview(List<FeatureLine> features, List<TesterLine> testers, List<ModuleLine> modules, Todo todo) {}

    // --- Verdicts -------------------------------------------------------------------------------------------------

    ResultRow ok(UUID testerId, String role, String featureId) {
        return transaction("save test result", connection -> verdict(connection, testerId, role, featureId, OK));
    }

    Verdict ko(ReportStore.NewReport report, OffsetDateTime now) {
        return transaction("save failed test", connection -> ko(connection, report, now));
    }

    /**
     * « Ne marche pas » : le retour (bogue, cible feature) est créé sous les règles des signalements (rejeu par clientId,
     * débits des retours des testeurs, 409), puis le verdict passe à ko, dans la transaction de l'appelant.
     */
    static Verdict ko(Connection connection, ReportStore.NewReport report, OffsetDateTime now) throws SQLException {
        ReportStore.Created created = ReportStore.create(connection, report, now);
        // Envoi rejoué (même clientId, coupure réseau) : pas une nouvelle marque, l'historique n'en reçoit pas d'autre.
        ResultRow result = verdict(connection, report.reporterId(), report.reporterRole(), report.featureId(), KO,
                !created.replay());
        return new Verdict(result, created);
    }

    /** Verdict courant du testeur sur la fonctionnalité, remplacé (rôle du moment retenu pour la synthèse). */
    static ResultRow verdict(Connection connection, UUID testerId, String role, String featureId, String verdict)
            throws SQLException {
        return verdict(connection, testerId, role, featureId, verdict, true);
    }

    /** {@code recorded} : la marque entre dans l'historique des verdicts (EVO-133). */
    static ResultRow verdict(Connection connection, UUID testerId, String role, String featureId, String verdict,
                             boolean recorded) throws SQLException {
        try (var upsert = connection.prepareStatement("""
                insert into tracking.test_results (tester_id, tester_role, feature_id, verdict, updated_at)
                values (?, ?, ?, ?, clock_timestamp())
                on conflict (tester_id, feature_id) do update
                set tester_role = excluded.tester_role, verdict = excluded.verdict, updated_at = excluded.updated_at
                returning feature_id, verdict, updated_at
                """)) {
            upsert.setObject(1, testerId);
            upsert.setString(2, role);
            upsert.setString(3, featureId);
            upsert.setString(4, verdict);
            ResultRow result;
            try (var rows = upsert.executeQuery()) {
                rows.next();
                result = result(rows);
            }
            // Qui a marqué quoi (EVO-133) : chaque verdict du testeur entre dans l'historique, auteur : lui-même.
            if (recorded) history(connection, testerId, role, featureId, verdict, testerId, result.updatedAt());
            return result;
        }
    }

    /**
     * Retour « ne marche pas » clos comme corrigé (ReportStore) : le verdict du testeur, s'il existe encore, passe à
     * « à retester » ; le changement entre dans l'historique avec son auteur ({@code changedBy}, EVO-133).
     */
    static int retest(Connection connection, UUID testerId, String featureId, UUID changedBy) throws SQLException {
        if (testerId == null || featureId == null) return 0;
        try (var update = connection.prepareStatement("""
                update tracking.test_results set verdict = 'retest', updated_at = clock_timestamp()
                where tester_id = ? and feature_id = ? and verdict <> 'retest'
                returning tester_role, updated_at
                """)) {
            update.setObject(1, testerId);
            update.setString(2, featureId);
            int changed = 0;
            try (var rows = update.executeQuery()) {
                while (rows.next()) {
                    history(connection, testerId, rows.getString("tester_role"), featureId, RETEST, changedBy,
                            rows.getObject("updated_at", OffsetDateTime.class));
                    changed++;
                }
            }
            return changed;
        }
    }

    /** Historique des verdicts (EVO-133) : une ligne par marque ou changement d'état, avec son auteur et sa date. */
    private static void history(Connection connection, UUID testerId, String role, String featureId, String verdict,
                                UUID changedBy, OffsetDateTime at) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into tracking.test_result_events (tester_id, tester_role, feature_id, verdict, changed_by, created_at)
                values (?, ?, ?, ?, ?, ?)
                """)) {
            insert.setObject(1, testerId);
            insert.setString(2, role);
            insert.setString(3, featureId);
            insert.setString(4, verdict);
            insert.setObject(5, changedBy);
            insert.setObject(6, at);
            insert.executeUpdate();
        }
    }

    /** Verdict courant d'un testeur sur une fonctionnalité, pour l'administration (EVO-133). */
    record FeatureVerdict(UUID testerId, String testerRole, String verdict, OffsetDateTime updatedAt) {}

    /** Marque ou changement d'état d'un verdict (EVO-133) ; changedBy : null après l'effacement de son auteur. */
    record VerdictEvent(UUID testerId, String testerRole, String verdict, UUID changedBy, OffsetDateTime at) {}

    /** Verdicts courants des testeurs sur une fonctionnalité, les plus récents d'abord. */
    List<FeatureVerdict> featureVerdicts(String featureId) {
        return read("read feature verdicts", connection -> {
            List<FeatureVerdict> verdicts = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select tester_id, tester_role, verdict, updated_at from tracking.test_results
                    where feature_id = ? order by updated_at desc, tester_id
                    """)) {
                query.setString(1, featureId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        verdicts.add(new FeatureVerdict(rows.getObject("tester_id", UUID.class), rows.getString("tester_role"),
                                rows.getString("verdict"), rows.getObject("updated_at", OffsetDateTime.class)));
                    }
                }
            }
            return verdicts;
        });
    }

    /** Historique des verdicts d'une fonctionnalité, plus récents d'abord ({@code limit} lignes au plus). */
    List<VerdictEvent> featureHistory(String featureId, int limit) {
        return read("read feature verdict history", connection -> {
            List<VerdictEvent> events = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select tester_id, tester_role, verdict, changed_by, created_at from tracking.test_result_events
                    where feature_id = ? order by created_at desc, id limit ?
                    """)) {
                query.setString(1, featureId);
                query.setInt(2, limit);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        events.add(new VerdictEvent(rows.getObject("tester_id", UUID.class), rows.getString("tester_role"),
                                rows.getString("verdict"), rows.getObject("changed_by", UUID.class),
                                rows.getObject("created_at", OffsetDateTime.class)));
                    }
                }
            }
            return events;
        });
    }

    List<ResultRow> results(UUID testerId) {
        return read("read test results", connection -> results(connection, testerId));
    }

    static List<ResultRow> results(Connection connection, UUID testerId) throws SQLException {
        List<ResultRow> results = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select feature_id, verdict, updated_at from tracking.test_results where tester_id = ? order by feature_id
                """)) {
            query.setObject(1, testerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) results.add(result(rows));
            }
        }
        return results;
    }

    // --- Avis sur les modules -------------------------------------------------------------------------------------

    ReviewRow saveReview(NewReview review) {
        return transaction("save module review", connection -> saveReview(connection, review));
    }

    /** Un avis par testeur et par module, remplacé à chaque envoi et remis « à lire » pour l'administration. */
    static ReviewRow saveReview(Connection connection, NewReview review) throws SQLException {
        UUID id;
        try (var upsert = connection.prepareStatement("""
                insert into tracking.module_reviews (reviewer_id, reviewer_role, module_id, module_title, level_code,
                    language_id, track_version_id, rating, opinion, improvements, created_at, updated_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp(), clock_timestamp())
                on conflict (reviewer_id, module_id) do update
                set reviewer_role = excluded.reviewer_role, module_title = excluded.module_title,
                    level_code = excluded.level_code, language_id = excluded.language_id,
                    track_version_id = excluded.track_version_id, rating = excluded.rating, opinion = excluded.opinion,
                    improvements = excluded.improvements, updated_at = clock_timestamp(), handled_at = null,
                    handled_by = null
                returning id
                """)) {
            int index = 1;
            upsert.setObject(index++, review.reviewerId());
            upsert.setString(index++, review.reviewerRole());
            upsert.setString(index++, review.moduleId());
            upsert.setString(index++, review.moduleTitle());
            upsert.setString(index++, review.levelCode());
            upsert.setString(index++, review.languageId());
            upsert.setObject(index++, review.trackVersionId());
            upsert.setInt(index++, review.rating());
            upsert.setString(index++, review.opinion());
            upsert.setString(index, review.improvements());
            try (var rows = upsert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        }
        return review(connection, id);
    }

    List<ReviewRow> reviewsOf(UUID reviewerId) {
        return read("read own module reviews", connection -> reviewsOf(connection, reviewerId));
    }

    /** Avis du testeur, les plus récents d'abord. */
    static List<ReviewRow> reviewsOf(Connection connection, UUID reviewerId) throws SQLException {
        try (var query = connection.prepareStatement(REVIEW_SELECT
                + " where reviewer_id = ? order by updated_at desc, id desc")) {
            query.setObject(1, reviewerId);
            return reviews(query);
        }
    }

    List<ReviewRow> reviews(String moduleId, int limit) {
        return read("list module reviews", connection -> reviews(connection, moduleId, limit));
    }

    /** Avis de tous les testeurs (d'un module si moduleId est donné), les plus récents d'abord. */
    static List<ReviewRow> reviews(Connection connection, String moduleId, int limit) throws SQLException {
        try (var query = connection.prepareStatement(REVIEW_SELECT
                + " where (?::text is null or module_id = ?::text) order by updated_at desc, id desc limit ?")) {
            query.setString(1, moduleId);
            query.setString(2, moduleId);
            query.setInt(3, limit);
            return reviews(query);
        }
    }

    ReviewRow handle(UUID reviewId, UUID adminId) {
        return transaction("handle module review", connection -> handle(connection, reviewId, adminId));
    }

    /** « Pris en compte » par l'administration (404 inconnu) ; un avis déjà pris en compte reste tel quel. */
    static ReviewRow handle(Connection connection, UUID reviewId, UUID adminId) throws SQLException {
        try (var update = connection.prepareStatement("""
                update tracking.module_reviews set handled_at = clock_timestamp(), handled_by = ?
                where id = ? and handled_at is null
                """)) {
            update.setObject(1, adminId);
            update.setObject(2, reviewId);
            update.executeUpdate();
        }
        return review(connection, reviewId);
    }

    static ReviewRow review(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement(REVIEW_SELECT + " where id = ?")) {
            query.setObject(1, id);
            List<ReviewRow> found = reviews(query);
            if (found.isEmpty()) throw HttpError.notFound("Avis introuvable.");
            return found.get(0);
        }
    }

    // --- Administration -------------------------------------------------------------------------------------------

    Todo todo() {
        return read("count tests to read", TestStore::todo);
    }

    /** Cloche de l'administration (tests) : retours des testeurs à l'état « nouveau », avis non pris en compte. */
    static Todo todo(Connection connection) throws SQLException {
        try (var query = connection.prepareStatement("""
                select (select count(*) from tracking.reports where target_kind = 'feature' and status = 'new'),
                       (select count(*) from tracking.module_reviews where handled_at is null)
                """); var rows = query.executeQuery()) {
            rows.next();
            return new Todo(rows.getInt(1), rows.getInt(2));
        }
    }

    Overview overview() {
        return read("read test overview", TestStore::overview);
    }

    /**
     * Synthèse de la recette : verdicts et retours ouverts par fonctionnalité, activité de chaque testeur (verdicts,
     * idées, avis ; dernier rôle connu), notes des modules ; comptes de la cloche.
     */
    static Overview overview(Connection connection) throws SQLException {
        List<FeatureLine> features = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                with verdicts as (
                    select feature_id, count(*) filter (where verdict = 'ok') as ok,
                           count(*) filter (where verdict = 'ko') as ko, count(*) filter (where verdict = 'retest') as retest,
                           max(updated_at) as last_at
                    from tracking.test_results group by feature_id
                ), feedback as (
                    select feature_id,
                           count(*) filter (where category <> 'idea' and status in ('new', 'in_progress')) as feedback_open,
                           count(*) filter (where category = 'idea' and status in ('new', 'in_progress')) as ideas_open,
                           max(created_at) as last_at
                    from tracking.reports where target_kind = 'feature' group by feature_id
                )
                select coalesce(v.feature_id, f.feature_id) as feature_id, coalesce(v.ok, 0) as ok, coalesce(v.ko, 0) as ko,
                       coalesce(v.retest, 0) as retest, coalesce(f.feedback_open, 0) as feedback_open,
                       coalesce(f.ideas_open, 0) as ideas_open, greatest(v.last_at, f.last_at) as last_at
                from verdicts v full join feedback f on f.feature_id = v.feature_id
                order by feature_id
                """); var rows = query.executeQuery()) {
            while (rows.next()) {
                features.add(new FeatureLine(rows.getString("feature_id"), rows.getInt("ok"), rows.getInt("ko"),
                        rows.getInt("retest"), rows.getInt("feedback_open"), rows.getInt("ideas_open"),
                        rows.getObject("last_at", OffsetDateTime.class)));
            }
        }
        List<TesterLine> testers = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                with activity as (
                    select tester_id as id, tester_role as role, updated_at as at, verdict, 'verdict' as kind
                    from tracking.test_results
                    union all
                    select reporter_id, reporter_role, created_at, null, case when category = 'idea' then 'idea' else 'feedback' end
                    from tracking.reports where target_kind = 'feature' and reporter_id is not null
                    union all
                    select reviewer_id, reviewer_role, updated_at, null, 'review' from tracking.module_reviews
                )
                select id, (array_agg(role order by at desc))[1] as role,
                       count(*) filter (where verdict = 'ok') as ok, count(*) filter (where verdict = 'ko') as ko,
                       count(*) filter (where verdict = 'retest') as retest, count(*) filter (where kind = 'idea') as ideas,
                       count(*) filter (where kind = 'review') as reviews, max(at) as last_activity_at
                from activity group by id order by last_activity_at desc, id
                """); var rows = query.executeQuery()) {
            while (rows.next()) {
                testers.add(new TesterLine(rows.getObject("id", UUID.class), rows.getString("role"), rows.getInt("ok"),
                        rows.getInt("ko"), rows.getInt("retest"), rows.getInt("ideas"), rows.getInt("reviews"),
                        rows.getObject("last_activity_at", OffsetDateTime.class)));
            }
        }
        List<ModuleLine> modules = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select module_id, (array_agg(module_title order by updated_at desc, id))[1] as module_title,
                       (array_agg(level_code order by updated_at desc, id))[1] as level_code, count(*) as reviews,
                       avg(rating)::float8 as average, count(*) filter (where handled_at is null) as unhandled
                from tracking.module_reviews group by module_id
                order by level_code nulls last, module_title, module_id
                """); var rows = query.executeQuery()) {
            while (rows.next()) {
                modules.add(new ModuleLine(rows.getString("module_id"), rows.getString("module_title"),
                        rows.getString("level_code"), rows.getInt("reviews"), TestRules.average(rows.getDouble("average")),
                        rows.getInt("unhandled")));
            }
        }
        return new Overview(features, testers, modules, todo(connection));
    }

    // --- Aides ----------------------------------------------------------------------------------------------------

    private static ResultRow result(ResultSet rows) throws SQLException {
        return new ResultRow(rows.getString("feature_id"), rows.getString("verdict"),
                rows.getObject("updated_at", OffsetDateTime.class));
    }

    private static List<ReviewRow> reviews(java.sql.PreparedStatement query) throws SQLException {
        List<ReviewRow> reviews = new ArrayList<>();
        try (var rows = query.executeQuery()) {
            while (rows.next()) {
                reviews.add(new ReviewRow(rows.getObject("id", UUID.class), rows.getObject("reviewer_id", UUID.class),
                        rows.getString("reviewer_role"), rows.getString("module_id"), rows.getString("module_title"),
                        rows.getString("level_code"), rows.getString("language_id"),
                        rows.getObject("track_version_id", UUID.class), rows.getInt("rating"), rows.getString("opinion"),
                        rows.getString("improvements"), rows.getObject("created_at", OffsetDateTime.class),
                        rows.getObject("updated_at", OffsetDateTime.class),
                        rows.getObject("handled_at", OffsetDateTime.class)));
            }
        }
        return reviews;
    }

    <T> T read(String operation, ReportStore.Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("Test database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les tests sont temporairement indisponibles.");
        }
    }

    <T> T transaction(String operation, ReportStore.Work<T> work) {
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
            LOG.errorf("Test database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les tests sont temporairement indisponibles.");
        }
    }
}
