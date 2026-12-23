package org.linguacap.learning;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Effacement d'un compte (EVO-049, §5.2 du plan) et export de ses données (Q3), en routes internes pour Identités
 * (secret interne, jamais exposées par la passerelle). Sort des données d'Apprentissage :
 * <ul>
 *   <li>Élève — E : ancien objectif (goal_plans), carnet (learner_words), cartes et leur historique (review_cards,
 *   review_logs, card_settings), félicitations de série déjà montrées (streak_celebrations, EVO-066), langue des
 *   consignes (instruction_languages, EVO-128), propositions
 *   reçues (film_recommendations, practice_recommendations,
 *   course_recommendations) ; A : état des activités (activity_progress.state remis à {}), notes des contrats
 *   (note, decision_note à null), date de session d'examen (paths et contracts.certificate_exam_date à null, EVO-021),
 *   notes des ajouts (note à null) et des modifications (note vidée) ; G : inscriptions,
 *   séances, parcours, niveaux, plannings et événements (niveaux, dates, durées, états, identifiants).</li>
 *   <li>Personnel — E : ses ressources personnelles (teacher_resources) et leur historique ; les ajouts, activités de
 *   séance et propositions qui les citent restent, intitulés « Ressource retirée » ; G : ses ajouts, modifications,
 *   notes et propositions faites aux élèves (adressées à l'élève), sous son identifiant devenu orphelin ; ses
 *   ressources partagées avec une école et l'historique des ressources d'école (EVO-126), noms figés « Compte
 *   supprimé » (A).</li>
 *   <li>Rencontres en ligne (EVO-137) — élève : séries et rencontres E ; professeur : séries arrêtées, rencontres à
 *   venir E, liens et motifs A, rencontres passées et comptes rendus G pour l'élève.</li>
 * </ul>
 * Les deux parts s'appliquent quel que soit le rôle annoncé (un compte sans ligne d'un genre n'y est pas touché). Une
 * seule transaction sous un verrou consultatif du compte ; rejouée, elle ne trouve plus rien et renvoie des zéros. Le
 * compte rendu ne porte que des nombres par table.
 */
@Path("/v1/internal/learning")
@Produces(MediaType.APPLICATION_JSON)
public class LearningErasure {
    private static final Logger LOG = Logger.getLogger(LearningErasure.class);
    static final String REMOVED = "Ressource retirée";
    /** Lignes par rubrique de l'export ; au-delà, la rubrique figure dans truncated. */
    static final int EXPORT_LIMIT = 1000;

    @Inject Actor actor;
    @Inject AgroalDataSource dataSource;
    @Inject ObjectMapper json;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    @POST
    @Path("/erasure")
    @Consumes(MediaType.APPLICATION_JSON)
    public ErasureReport erase(ErasureRequest request) {
        actor.id();
        UUID userId = userId(request);
        Map<String, Integer> counts = transaction("erase account", connection -> erase(connection, userId));
        LOG.infof("Learning erasure done (%d rows)", counts.values().stream().mapToInt(Integer::intValue).sum());
        return new ErasureReport(counts);
    }

    /** Part d'Apprentissage dans l'export des données (Q3) : parcours, contrats et notes, carnet, cartes, propositions. */
    @GET
    @Path("/personal-data")
    public Response personalData(@QueryParam("userId") UUID userId) {
        actor.id();
        if (userId == null) throw HttpError.badRequest("Compte requis.");
        ObjectNode data = read("export account data", connection -> export(connection, userId));
        return Response.ok(data).header("Cache-Control", "no-store").build();
    }

    private static UUID userId(ErasureRequest request) {
        if (request == null || request.userId() == null) throw HttpError.badRequest("Compte requis.");
        if (request.role() != null && !request.role().matches("[a-z_]{1,32}")) throw HttpError.badRequest("Rôle inconnu.");
        return request.userId();
    }

    /** Efface et anonymise les données du compte (élève et personnel) ; renvoie les lignes touchées par table. */
    static Map<String, Integer> erase(Connection connection, UUID userId) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 58))")) {
            lock.setString(1, userId.toString());
            lock.execute();
        }
        Map<String, Integer> counts = new LinkedHashMap<>();
        // --- Élève : données propres effacées.
        counts.put("review_logs", update(connection, "delete from learning.review_logs where learner_id = ?", userId));
        counts.put("review_cards", update(connection, "delete from learning.review_cards where learner_id = ?", userId));
        counts.put("card_settings", update(connection, "delete from learning.card_settings where learner_id = ?", userId));
        counts.put("streak_celebrations",
                update(connection, "delete from learning.streak_celebrations where learner_id = ?", userId));
        counts.put("instruction_languages",
                update(connection, "delete from learning.instruction_languages where learner_id = ?", userId));
        counts.put("learner_words", update(connection, "delete from learning.learner_words where learner_id = ?", userId));
        counts.put("goal_plans", update(connection, "delete from learning.goal_plans where learner_id = ?", userId));
        counts.put("film_recommendations",
                update(connection, "delete from learning.film_recommendations where learner_id = ?", userId));
        counts.put("practice_recommendations",
                update(connection, "delete from learning.practice_recommendations where learner_id = ?", userId));
        counts.put("course_recommendations",
                update(connection, "delete from learning.course_recommendations where learner_id = ?", userId));
        // EVO-160 : signalements « ce mot existe » en attente et compteur du jour (E) ; mots et décisions de l'équipe
        // gardés sans son identifiant (A). Avant les manches (lien de la manche d'un signalement).
        counts.putAll(LexiconStore.erase(connection, userId));
        // Lot B (EVO-121, EVO-123) : manches, records, défis et participations, mot mystère personnel (E).
        counts.putAll(GameStore.erase(connection, userId));
        // EVO-137 : rencontres en ligne. Élève : séries et rencontres effacées (E). Professeur : séries arrêtées,
        // rencontres à venir effacées, liens et motifs vidés (A), rencontres passées et comptes rendus gardés pour l'élève.
        counts.putAll(MeetingStore.erase(connection, userId));
        // --- Élève : textes vidés, chiffres gardés.
        counts.put("activity_progress", update(connection, """
                update learning.activity_progress set state = '{}'::jsonb
                where learner_id = ? and state <> '{}'::jsonb
                """, userId));
        counts.put("contracts", update(connection, """
                update learning.contracts set note = null, decision_note = null, certificate_exam_date = null
                where path_id in (select id from learning.paths where learner_id = ?)
                  and (note is not null or decision_note is not null or certificate_exam_date is not null)
                """, userId));
        // Date de la session d'examen de l'élève (EVO-021) : vidée ; le certificat visé (intitulé du catalogue) reste.
        counts.put("paths", update(connection, """
                update learning.paths set certificate_exam_date = null
                where learner_id = ? and certificate_exam_date is not null
                """, userId));
        counts.put("path_additions", update(connection, """
                update learning.path_additions set note = null
                where path_id in (select id from learning.paths where learner_id = ?) and note is not null
                """, userId));
        counts.put("path_adjustments", update(connection, """
                update learning.path_adjustments set note = ''
                where path_id in (select id from learning.paths where learner_id = ?) and note is not null and note <> ''
                """, userId));
        // --- Personnel : ressources personnelles effacées, citations renommées « Ressource retirée » ; ressources d'une
        // école gardées (EVO-126), noms figés de l'auteur « Compte supprimé ».
        counts.putAll(SchoolResourceErasure.anonymize(connection, userId));
        List<UUID> resources = new ArrayList<>();
        try (var query = connection.prepareStatement(
                "select id from learning.teacher_resources where owner_id = ? and school_id is null")) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) resources.add(rows.getObject(1, UUID.class));
            }
        }
        int renamed = 0;
        if (!resources.isEmpty()) {
            var ids = connection.createArrayOf("uuid", resources.toArray());
            renamed += update(connection, """
                    update learning.path_additions set title = ? where resource_id = any(?) and title <> ?
                    """, REMOVED, ids, REMOVED);
            renamed += update(connection, """
                    update learning.session_activities set title = ? where resource_id = any(?) and title <> ?
                    """, REMOVED, ids, REMOVED);
            renamed += update(connection, """
                    update learning.course_recommendations set title = ? where resource_id = any(?) and title <> ?
                    """, REMOVED, ids, REMOVED);
        }
        counts.put("resource_citations", renamed);
        counts.put("teacher_resource_revisions", update(connection, """
                delete from learning.teacher_resource_revisions
                where resource_id in (select id from learning.teacher_resources where owner_id = ? and school_id is null)
                """, userId));
        counts.put("teacher_resources",
                update(connection, "delete from learning.teacher_resources where owner_id = ? and school_id is null", userId));
        return counts;
    }

    /**
     * Export : une rubrique par table, lignes telles qu'enregistrées (1 000 au plus par rubrique, les plus récentes
     * d'abord pour les journaux), truncated liste les rubriques coupées.
     */
    private ObjectNode export(Connection connection, UUID userId) throws SQLException {
        ObjectNode data = json.createObjectNode().put("service", "learning").put("userId", userId.toString());
        ArrayNode truncated = json.createArrayNode();
        String paths = "(select id from learning.paths where learner_id = ?)";
        section(connection, data, truncated, "paths",
                "select * from learning.paths where learner_id = ? order by created_at", userId);
        section(connection, data, truncated, "pathSteps",
                "select * from learning.path_steps where path_id in " + paths + " order by path_id, rank", userId);
        section(connection, data, truncated, "contracts",
                "select * from learning.contracts where path_id in " + paths + " order by path_id, number", userId);
        section(connection, data, truncated, "pathAdditions",
                "select * from learning.path_additions where path_id in " + paths + " order by added_at", userId);
        section(connection, data, truncated, "pathAdjustments",
                "select * from learning.path_adjustments where path_id in " + paths + " order by created_at", userId);
        section(connection, data, truncated, "enrollments",
                "select * from learning.enrollments where learner_id = ? order by id", userId);
        section(connection, data, truncated, "activityProgress",
                "select * from learning.activity_progress where learner_id = ? order by updated_at desc", userId);
        section(connection, data, truncated, "goalPlans",
                "select * from learning.goal_plans where learner_id = ?", userId);
        section(connection, data, truncated, "words",
                "select * from learning.learner_words where learner_id = ? order by created_at desc", userId);
        section(connection, data, truncated, "cards",
                "select * from learning.review_cards where learner_id = ? order by created_at desc", userId);
        section(connection, data, truncated, "cardSettings",
                "select * from learning.card_settings where learner_id = ?", userId);
        section(connection, data, truncated, "reviewLogs",
                "select * from learning.review_logs where learner_id = ? order by reviewed_at desc", userId);
        section(connection, data, truncated, "streakCelebrations",
                "select * from learning.streak_celebrations where learner_id = ? order by celebrated_at desc", userId);
        section(connection, data, truncated, "instructionLanguages",
                "select * from learning.instruction_languages where learner_id = ? order by scope", userId);
        section(connection, data, truncated, "filmRecommendations",
                "select * from learning.film_recommendations where learner_id = ? order by created_at desc", userId);
        section(connection, data, truncated, "practiceRecommendations",
                "select * from learning.practice_recommendations where learner_id = ? order by created_at desc", userId);
        section(connection, data, truncated, "courseRecommendations",
                "select * from learning.course_recommendations where learner_id = ? order by created_at desc", userId);
        section(connection, data, truncated, "teacherResources",
                "select * from learning.teacher_resources where owner_id = ? order by created_at desc", userId);
        // EVO-126 : modifications faites par la personne (ressources personnelles et d'école).
        section(connection, data, truncated, "teacherResourceRevisions",
                "select * from learning.teacher_resource_revisions where edited_by = ? order by edited_at desc", userId);
        // Lot B (EVO-121, EVO-123) : manches (sans corrigé), records, défis lancés et reçus, mot mystère personnel.
        for (var entry : GameStore.EXPORTS.entrySet()) section(connection, data, truncated, entry.getKey(), entry.getValue(), userId);
        // EVO-160 : signalements « ce mot existe » en attente (une fois décidés, ils sont anonymes).
        for (var entry : LexiconStore.EXPORTS.entrySet()) section(connection, data, truncated, entry.getKey(), entry.getValue(), userId);
        // EVO-137 : séries et rencontres en ligne (élève ou professeur), comptes rendus compris.
        for (var entry : MeetingStore.EXPORTS.entrySet()) section(connection, data, truncated, entry.getKey(), entry.getValue(), userId);
        data.set("truncated", truncated);
        return data;
    }

    private void section(Connection connection, ObjectNode data, ArrayNode truncated, String name, String sql,
                         UUID userId) throws SQLException {
        ArrayNode rows = data.putArray(name);
        try (var query = connection.prepareStatement("select row_to_json(t)::text from (" + sql + " limit "
                + (EXPORT_LIMIT + 1) + ") t")) {
            int parameters = (int) sql.chars().filter(ch -> ch == '?').count();
            for (int index = 1; index <= parameters; index++) query.setObject(index, userId);
            try (var result = query.executeQuery()) {
                while (result.next()) {
                    if (rows.size() >= EXPORT_LIMIT) {
                        truncated.add(name);
                        break;
                    }
                    try {
                        rows.add(json.readTree(result.getString(1)));
                    } catch (Exception unreadable) {
                        throw new SQLException("unreadable export row", "XX000");
                    }
                }
            }
        }
    }

    private static int update(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            return statement.executeUpdate();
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
        LOG.errorf("Learning database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Apprentissage est temporairement indisponible.");
    }

    public record ErasureRequest(UUID userId, String role) {}

    /** counts : lignes effacées ou anonymisées par table (resource_citations : ajouts, séances et propositions renommés). */
    public record ErasureReport(Map<String, Integer> counts) {}
}
