package org.linguacap.learning;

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
 * Cours proposés hors planning (EVO-014, learning.course_recommendations), sur le modèle des séquences du Ciné-club :
 * sans effet sur le planning, le contrat ni les durées. Une proposition ouverte par cible et 20 ouvertes au plus par
 * élève, comptées sous un verrou consultatif de l'élève.
 */
@ApplicationScoped
class RecommendationStore {
    private static final Logger LOG = Logger.getLogger(RecommendationStore.class);
    static final int MAX_OPEN = 20;
    private static final String COLUMNS = """
            id, learner_id, level_code, track_version_id, module_id, activity_id, resource_id, title, recommended_by,
            recommended_by_role, note, created_at, done_at, dismissed_at
            """;

    @Inject AgroalDataSource dataSource;
    @Inject LearningEvents events;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    record RecommendationRow(UUID id, UUID learnerId, String levelCode, UUID trackVersionId, String moduleId,
                             String activityId, UUID resourceId, String title, UUID recommendedBy,
                             String recommendedByRole, String note, OffsetDateTime createdAt, OffsetDateTime doneAt,
                             OffsetDateTime dismissedAt) {}

    /** Cible d'une proposition : activité ou module d'une version, ou ressource du professeur. */
    record Target(String levelCode, UUID trackVersionId, String moduleId, String activityId, UUID resourceId,
                  String title) {}

    RecommendationRow create(UUID learnerId, Target target, UUID by, String role, String note) {
        return transaction("create course recommendation", connection -> {
            try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 57))")) {
                lock.setString(1, learnerId.toString());
                lock.execute();
            }
            try (var count = connection.prepareStatement("""
                    select count(*) from learning.course_recommendations
                    where learner_id = ? and done_at is null and dismissed_at is null
                    """)) {
                count.setObject(1, learnerId);
                try (var rows = count.executeQuery()) {
                    rows.next();
                    if (rows.getInt(1) >= MAX_OPEN) {
                        throw HttpError.conflict("Cet élève a déjà 20 cours proposés en attente : attendez qu’il en termine.");
                    }
                }
            }
            try (var exists = connection.prepareStatement("""
                    select 1 from learning.course_recommendations
                    where learner_id = ? and done_at is null and dismissed_at is null
                      and coalesce(resource_id::text, track_version_id::text || '/' || module_id || '/'
                          || coalesce(activity_id, ''))
                        = coalesce(?::text, ?::text || '/' || ? || '/' || coalesce(?, ''))
                    """)) {
                exists.setObject(1, learnerId);
                exists.setObject(2, target.resourceId());
                exists.setObject(3, target.trackVersionId());
                exists.setString(4, target.moduleId());
                exists.setString(5, target.activityId());
                try (var rows = exists.executeQuery()) {
                    if (rows.next()) throw HttpError.conflict("Ce cours est déjà proposé à l’élève.");
                }
            }
            UUID id;
            try (var insert = connection.prepareStatement("""
                    insert into learning.course_recommendations (learner_id, level_code, track_version_id, module_id,
                        activity_id, resource_id, title, recommended_by, recommended_by_role, note)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning id
                    """)) {
                insert.setObject(1, learnerId);
                insert.setString(2, target.levelCode());
                insert.setObject(3, target.trackVersionId());
                insert.setString(4, target.moduleId());
                insert.setString(5, target.activityId());
                insert.setObject(6, target.resourceId());
                insert.setString(7, target.title());
                insert.setObject(8, by);
                insert.setString(9, role);
                insert.setString(10, note);
                try (var rows = insert.executeQuery()) {
                    rows.next();
                    id = rows.getObject(1, UUID.class);
                }
            }
            events.courseRecommended(connection, id);
            return one(connection, id);
        });
    }

    /** Propositions faites à un élève, des plus récentes aux plus anciennes (100 au plus). */
    List<RecommendationRow> list(UUID learnerId) {
        return read("list course recommendations", connection -> {
            List<RecommendationRow> rows = new ArrayList<>();
            try (var query = connection.prepareStatement("select " + COLUMNS + """
                     from learning.course_recommendations where learner_id = ?
                    order by (done_at is null and dismissed_at is null) desc, created_at desc, id limit 100
                    """)) {
                query.setObject(1, learnerId);
                try (var result = query.executeQuery()) {
                    while (result.next()) rows.add(row(result));
                }
            }
            return rows;
        });
    }

    RecommendationRow byId(UUID id) {
        return read("read course recommendation", connection -> one(connection, id));
    }

    /** Écarte ou termine une proposition ouverte ; sans effet si elle est déjà close (requête rejouée). */
    RecommendationRow close(UUID id, boolean done) {
        return transaction("close course recommendation", connection -> {
            try (var update = connection.prepareStatement("update learning.course_recommendations set "
                    + (done ? "done_at" : "dismissed_at") + " = now() where id = ? and done_at is null and dismissed_at is null")) {
                update.setObject(1, id);
                update.executeUpdate();
            }
            return one(connection, id);
        });
    }

    private static RecommendationRow one(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("select " + COLUMNS
                + " from learning.course_recommendations where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? row(rows) : null;
            }
        }
    }

    private static RecommendationRow row(ResultSet rows) throws SQLException {
        return new RecommendationRow(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getString("level_code"), rows.getObject("track_version_id", UUID.class), rows.getString("module_id"),
                rows.getString("activity_id"), rows.getObject("resource_id", UUID.class), rows.getString("title"),
                rows.getObject("recommended_by", UUID.class), rows.getString("recommended_by_role"),
                rows.getString("note"), rows.getObject("created_at", OffsetDateTime.class),
                rows.getObject("done_at", OffsetDateTime.class), rows.getObject("dismissed_at", OffsetDateTime.class));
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
        LOG.errorf("Learning database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Les cours proposés sont temporairement indisponibles.");
    }
}
