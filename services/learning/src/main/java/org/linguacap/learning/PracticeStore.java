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
import org.linguacap.learning.PracticeRules.Context;
import org.linguacap.learning.PracticeRules.PracticeRecommendation;

/**
 * Espace exercices (EVO-045) dans les tables d'Apprentissage : séries proposées à un élève par son équipe pédagogique
 * (learning.practice_recommendations) et situation de l'élève dans son cours (niveau actif, module de la prochaine
 * séance) pour les recommandations. Rien n'est planifié.
 */
@ApplicationScoped
class PracticeStore {
    private static final Logger LOG = Logger.getLogger(PracticeStore.class);
    private static final String COLUMNS = "id, learner_id, level_code, activity_id, recommended_by, recommended_by_role, note, "
            + "created_at, dismissed_at";
    private static final String UNIQUE_VIOLATION = "23505";

    @Inject AgroalDataSource dataSource;
    @Inject LearningEvents events;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Propositions de l'élève, de la plus récente à la plus ancienne (écartées comprises), 200 au plus. */
    List<PracticeRecommendation> recommendations(UUID learnerId) {
        return read("list practice recommendations", connection -> {
            try (var query = connection.prepareStatement("select " + COLUMNS
                    + " from learning.practice_recommendations where learner_id = ? order by created_at desc, id limit 200")) {
                query.setObject(1, learnerId);
                try (var rows = query.executeQuery()) {
                    List<PracticeRecommendation> recommendations = new ArrayList<>();
                    while (rows.next()) recommendations.add(recommendation(rows));
                    return List.copyOf(recommendations);
                }
            }
        });
    }

    /**
     * Propose une série : une seule proposition en cours par série (409 sinon), 100 en cours au plus par élève (verrou
     * consultatif par élève, pour que deux propositions simultanées ne dépassent pas la limite).
     */
    PracticeRecommendation recommend(UUID learnerId, String levelCode, String activityId, UUID recommendedBy, String role,
                                     String note) {
        return transaction("recommend practice series", connection -> {
            try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 56))")) {
                lock.setString(1, learnerId.toString());
                lock.execute();
            }
            try (var count = connection.prepareStatement(
                    "select count(*) from learning.practice_recommendations where learner_id = ? and dismissed_at is null")) {
                count.setObject(1, learnerId);
                try (var rows = count.executeQuery()) {
                    rows.next();
                    if (rows.getInt(1) >= PracticeRules.MAX_OPEN_RECOMMENDATIONS) {
                        throw HttpError.conflict("Cet élève a déjà " + PracticeRules.MAX_OPEN_RECOMMENDATIONS
                                + " séries proposées en cours.");
                    }
                }
            }
            try (var insert = connection.prepareStatement("insert into learning.practice_recommendations"
                    + " (learner_id, level_code, activity_id, recommended_by, recommended_by_role, note)"
                    + " values (?, ?, ?, ?, ?, ?) returning " + COLUMNS)) {
                insert.setObject(1, learnerId);
                insert.setString(2, levelCode);
                insert.setString(3, activityId);
                insert.setObject(4, recommendedBy);
                insert.setString(5, role);
                insert.setString(6, note);
                PracticeRecommendation created;
                try (var rows = insert.executeQuery()) {
                    rows.next();
                    created = recommendation(rows);
                }
                // Proposition de l'équipe (EVO-098) : visible dans le journal « qui a fait quoi ».
                events.practiceRecommended(connection, created);
                return created;
            }
        });
    }

    /** L'élève écarte une proposition (sans effet si elle l'est déjà) ; 404 si elle ne lui est pas adressée. */
    PracticeRecommendation dismiss(UUID learnerId, UUID recommendationId) {
        return transaction("dismiss practice recommendation", connection -> {
            try (var update = connection.prepareStatement("update learning.practice_recommendations"
                    + " set dismissed_at = coalesce(dismissed_at, now()) where id = ? and learner_id = ? returning " + COLUMNS)) {
                update.setObject(1, recommendationId);
                update.setObject(2, learnerId);
                try (var rows = update.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Proposition introuvable.");
                    return recommendation(rows);
                }
            }
        });
    }

    /**
     * Niveau du cours actif de l'élève, module et titre de sa prochaine séance (non terminée, non remplacée par une
     * replanification), ou Context.NONE sans cours actif.
     */
    Context context(UUID learnerId) {
        return read("read practice context", connection -> {
            try (var query = connection.prepareStatement("""
                    select e.level_code, s.module_id, s.title
                    from learning.enrollments e
                    left join lateral (
                        select module_id, title from learning.sessions s
                        where s.enrollment_id = e.id and s.completed_at is null and s.superseded_at is null
                        order by s.due_at, s.slot, s.position limit 1) s on true
                    where e.learner_id = ? and e.status = 'active'
                    """)) {
                query.setObject(1, learnerId);
                try (var rows = query.executeQuery()) {
                    return rows.next() ? new Context(rows.getString("level_code"), rows.getString("module_id"),
                            rows.getString("title")) : Context.NONE;
                }
            }
        });
    }

    /** Langue du parcours le plus récent de l'élève (en cours d'abord), ou null (correcteur désigné). */
    String pathLanguage(UUID learnerId) {
        return read("read path language", connection -> {
            try (var query = connection.prepareStatement("""
                    select language_id from learning.paths where learner_id = ?
                    order by (status in ('draft', 'active')) desc, created_at desc limit 1
                    """)) {
                query.setObject(1, learnerId);
                try (var rows = query.executeQuery()) {
                    return rows.next() ? rows.getString(1) : null;
                }
            }
        });
    }

    private static PracticeRecommendation recommendation(ResultSet rows) throws SQLException {
        return new PracticeRecommendation(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getString("level_code"), rows.getString("activity_id"), rows.getObject("recommended_by", UUID.class),
                rows.getString("recommended_by_role"), rows.getString("note"),
                text(rows.getObject("created_at", OffsetDateTime.class)), text(rows.getObject("dismissed_at", OffsetDateTime.class)));
    }

    private static String text(OffsetDateTime value) {
        return value == null ? null : value.toString();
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
        if (UNIQUE_VIOLATION.equals(error.getSQLState())) {
            return HttpError.conflict("Cette série est déjà proposée à l’élève.");
        }
        LOG.errorf("Learning practice operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("L’espace exercices est temporairement indisponible.");
    }
}
