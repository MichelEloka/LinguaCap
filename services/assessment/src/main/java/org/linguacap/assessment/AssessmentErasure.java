package org.linguacap.assessment;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Part d'Évaluations dans la suppression d'un compte (EVO-049, §5.2 du plan) : routes internes appelées par Identités,
 * jamais exposées par la passerelle.
 * <ul>
 * <li>POST /v1/internal/assessments/erasure { userId, role } → { counts } : anonymise les tentatives de l'élève (chiffres
 * gardés, contenus produits effacés). Idempotent : rejoué, le même état est obtenu. Lignes de tentatives jamais
 * supprimées (lingua_assessment n'a pas DELETE sur ces tables) ; seuls le réglage d'auto-évaluation de l'élève (décision
 * Q8) et les codes de ses certificats LinguaKlar (EVO-108, assessment.exam_certificates) sont supprimés (sort E). Le
 * compte d'un membre du personnel ou d'un suiveur n'a rien à effacer ici (identifiants de correcteur, auteur d'un réglage
 * et commentaires adressés aux élèves gardés).</li>
 * <li>GET /v1/internal/assessments/personal-data?userId= : tentatives avec réponses et textes, pour l'export (Q3), sans
 * les définitions (contenus du catalogue) ni les corrigés ; un examen de passage validé porte le code de son
 * certificat (certificateCode).</li>
 * </ul>
 */
@Path("/v1/internal/assessments")
@Produces(MediaType.APPLICATION_JSON)
public class AssessmentErasure {
    private static final Logger LOG = Logger.getLogger(AssessmentErasure.class);
    /** Rôles connus d'Identités, suiveur compris (EVO-022) : un suiveur n'a rien à effacer ici. */
    private static final Set<String> ROLES = Set.of("admin", "teacher", "learner", "staff", "follower");
    /** Tentatives exportées au plus par table (l'export complet tient sous 5 Mo). */
    private static final int EXPORT_LIMIT = 2000;

    @Inject Actor actor;
    @Inject AgroalDataSource dataSource;
    @Inject ObjectMapper json;

    /** Anonymisation, table par table, dans une transaction ; compte rendu : lignes traitées par table. */
    @POST
    @Path("/erasure")
    @Consumes(MediaType.APPLICATION_JSON)
    public Map<String, Object> erase(ErasureRequest request) {
        actor.id();
        UUID userId = userId(request);
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                Map<String, Integer> counts = erase(connection, userId);
                connection.commit();
                return Map.of("counts", counts);
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            LOG.errorf("Assessment erasure failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("Les évaluations sont temporairement indisponibles.");
        }
    }

    /**
     * Sort A de chaque table (§5.2) : réponses, textes, enregistrements, transcriptions et commentaires vidés ; scores,
     * pourcentages, décisions, sujets, épreuves chiffrées et dates gardés ; outbox_events gardé (aucun texte libre).
     */
    static Map<String, Integer> erase(Connection connection, UUID userId) throws SQLException {
        Map<String, Integer> counts = new LinkedHashMap<>();
        // Bilans de leçon : réponses vidées, correction réduite au juste/faux par question.
        counts.put("assessment.quiz_attempts", update(connection, """
                update assessment.quiz_attempts set answers = '{}'::jsonb,
                    review = case when review is null then null else (
                        select coalesce(jsonb_agg(case when jsonb_typeof(item) = 'object'
                                    then jsonb_strip_nulls(jsonb_build_object('id', item -> 'id', 'type', item -> 'type',
                                                                              'status', item -> 'status'))
                                    else '{}'::jsonb end order by position), '[]'::jsonb)
                        from jsonb_array_elements(review) with ordinality as entries(item, position)) end
                where learner_id = ?
                """, userId));
        // Examens : réponses, productions, commentaires de la grille, activités à revoir et appréciation vidés ; les
        // points de la grille (grading.points), scores, décision, sujet, épreuves chiffrées et dates sont gardés.
        counts.put("assessment.exam_attempts", update(connection, """
                update assessment.exam_attempts set answers = '{}'::jsonb, texts = '{}'::jsonb, recordings = '{}'::jsonb,
                    grading = case when grading is null then null else (
                        select coalesce(jsonb_object_agg(entry.key, case when jsonb_typeof(entry.value) = 'object'
                                    then jsonb_build_object('points', coalesce(entry.value -> 'points', '{}'::jsonb), 'comment', '')
                                    else '{}'::jsonb end), '{}'::jsonb)
                        from jsonb_each(grading) as entry) end,
                    review = case when review is null then null else '[]'::jsonb end,
                    feedback = case when feedback is null then null else '' end,
                    sections = coalesce((
                        select jsonb_agg(case when jsonb_typeof(item -> 'reopenReason') = 'string'
                                    then jsonb_set(item, '{reopenReason}', to_jsonb(''::text)) else item end order by position)
                        from jsonb_array_elements(sections) with ordinality as entries(item, position)), '[]'::jsonb)
                where learner_id = ?
                """, userId));
        counts.put("assessment.placement_attempts", update(connection, """
                update assessment.placement_attempts set saved_answers = '{}'::jsonb, answers = '{}'::jsonb
                where learner_id = ?
                """, userId));
        counts.put("assessment.practice_attempts", update(connection, """
                update assessment.practice_attempts set answers = '{}'::jsonb where learner_id = ?
                """, userId));
        // Répétitions orales : transcription et commentaire vides, enregistrement détaché (fichier effacé par Médias).
        counts.put("assessment.speech_attempts", update(connection, """
                update assessment.speech_attempts set transcript = case when transcript is null then null else '' end,
                    comment = case when comment is null then null else '' end, production_id = null
                where learner_id = ?
                """, userId));
        counts.put("assessment.mission_submissions", update(connection, """
                update assessment.mission_submissions set text = '', checklist = '{}', recording_id = null,
                    comment = case when comment is null then null else '' end
                where learner_id = ?
                """, userId));
        // Examens blancs (EVO-018) : réponses, productions, commentaires de la grille et appréciation vidés ; sujet figé,
        // épreuves, points de la grille (grading.parts.*.points), rôle du correcteur, scores, résultat et dates gardés.
        counts.put("assessment.mock_attempts", update(connection, """
                update assessment.mock_attempts set answers = '{}'::jsonb, texts = '{}'::jsonb, recordings = '{}'::jsonb,
                    grading = case when grading is null then null else jsonb_set(grading, '{parts}', coalesce((
                        select jsonb_object_agg(entry.key, case when jsonb_typeof(entry.value) = 'object'
                                    then jsonb_build_object('points', coalesce(entry.value -> 'points', '{}'::jsonb), 'comment', '')
                                    else '{}'::jsonb end)
                        from jsonb_each(case when jsonb_typeof(grading -> 'parts') = 'object' then grading -> 'parts'
                                             else '{}'::jsonb end) as entry), '{}'::jsonb)) end,
                    feedback = case when feedback is null then null else '' end
                where learner_id = ?
                """, userId));
        // Réglage d'auto-évaluation de l'élève (décision Q8) : sort E.
        counts.put("assessment.practice_grading_settings", update(connection, """
                delete from assessment.practice_grading_settings where learner_id = ?
                """, userId));
        // Codes des certificats LinguaKlar de l'élève (EVO-108) : sort E, comme le certificat chez Identités.
        counts.put("assessment.exam_certificates", update(connection, """
                delete from assessment.exam_certificates where learner_id = ?
                """, userId));
        // Quiz en direct (EVO-122, EVO-126) : quiz personnels, joueur et réponses (E) ; quiz d'école et parties (G).
        counts.putAll(LiveStore.erase(connection, userId));
        return counts;
    }

    /** Part d'Évaluations dans l'export des données (Q3) : tentatives avec réponses et textes, sans définitions. */
    @GET
    @Path("/personal-data")
    public Response personalData(@QueryParam("userId") UUID userId) {
        actor.id();
        if (userId == null) throw HttpError.badRequest("Compte requis.");
        try (Connection connection = dataSource.getConnection()) {
            return Response.ok(personalData(connection, json, userId)).header("Cache-Control", "no-store").build();
        } catch (SQLException error) {
            LOG.errorf("Assessment personal data export failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("Les évaluations sont temporairement indisponibles.");
        }
    }

    static ObjectNode personalData(Connection connection, ObjectMapper json, UUID userId) throws SQLException {
        ObjectNode data = json.createObjectNode();
        data.set("lessonQuizzes", rows(connection, json, """
                select lesson_id, kind, correct, total, submitted_at, answers::text as answers
                from assessment.quiz_attempts where learner_id = ? order by submitted_at limit ?
                """, userId, List.of("answers")));
        data.set("exams", rows(connection, json, """
                select kind, number, status, rule, definition ->> 'title' as title, definition ->> 'label' as variant,
                       started_at, submitted_at, graded_at, percent, decision, scores::text as scores,
                       sections::text as sections, answers::text as answers, texts::text as texts, feedback,
                       grading::text as grading,
                       (select c.code from assessment.exam_certificates c where c.attempt_id = a.id) as certificate_code
                from assessment.exam_attempts a where learner_id = ? order by started_at limit ?
                """, userId, List.of("scores", "sections", "answers", "texts", "grading")));
        data.set("placementTests", rows(connection, json, """
                select language_id, status, placed_level, started_at, completed_at, answers::text as answers,
                       tier_results::text as tier_results
                from assessment.placement_attempts where learner_id = ? order by started_at limit ?
                """, userId, List.of("answers", "tier_results")));
        data.set("practice", rows(connection, json, """
                select level_code, kind, status, percent, started_at, submitted_at, answers::text as answers
                from assessment.practice_attempts where learner_id = ? order by started_at limit ?
                """, userId, List.of("answers")));
        data.set("speech", rows(connection, json, """
                select lesson_id, question_id, mode, transcript, score, passed, review_status, comment, created_at
                from assessment.speech_attempts where learner_id = ? order by created_at limit ?
                """, userId, List.of()));
        data.set("missions", rows(connection, json, """
                select level_code, activity_id, number, status, text, checklist, decision, comment, submitted_at,
                       reviewed_at
                from assessment.mission_submissions where learner_id = ? order by created_at limit ?
                """, userId, List.of()));
        data.set("mockExams", rows(connection, json, """
                select level_code, source, subject_key, family, definition ->> 'title' as title, status, self_assessed,
                       started_at, submitted_at, graded_at, result::text as result, answers::text as answers,
                       texts::text as texts, feedback, grading::text as grading
                from assessment.mock_attempts where learner_id = ? order by started_at limit ?
                """, userId, List.of("result", "answers", "texts", "grading")));
        data.set("gradingSettings", rows(connection, json, """
                select self_assess, set_by_role, set_at
                from assessment.practice_grading_settings where learner_id = ? limit ?
                """, userId, List.of()));
        // Quiz en direct (EVO-122) : quiz écrits, parties jouées (points, rang, réponses) et animées.
        LiveStore.export(connection, json, userId, data);
        return data;
    }

    /** Lignes en objets JSON (colonnes en camelCase) ; les colonnes jsonb listées sont relues comme JSON. */
    private static ArrayNode rows(Connection connection, ObjectMapper json, String sql, UUID userId, List<String> jsonColumns)
            throws SQLException {
        ArrayNode list = json.createArrayNode();
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, userId);
            query.setInt(2, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                var meta = rows.getMetaData();
                while (rows.next()) {
                    ObjectNode row = list.addObject();
                    for (int column = 1; column <= meta.getColumnCount(); column++) {
                        String name = meta.getColumnLabel(column);
                        String field = camel(name);
                        Object value = rows.getObject(column);
                        if (value == null) {
                            row.putNull(field);
                        } else if (jsonColumns.contains(name)) {
                            row.set(field, tree(json, rows.getString(column)));
                        } else if (value instanceof java.sql.Array array) {
                            row.set(field, json.valueToTree(array.getArray()));
                            array.free();
                        } else if (value instanceof Number || value instanceof Boolean) {
                            row.set(field, json.valueToTree(value));
                        } else {
                            row.put(field, rows.getString(column));
                        }
                    }
                }
            }
        }
        return list;
    }

    private static JsonNode tree(ObjectMapper json, String value) throws SQLException {
        try {
            return json.readTree(value);
        } catch (JsonProcessingException error) {
            throw new SQLException("Donnée JSON illisible", "XX000", error);
        }
    }

    private static String camel(String column) {
        StringBuilder name = new StringBuilder();
        boolean upper = false;
        for (char c : column.toCharArray()) {
            if (c == '_') {
                upper = true;
            } else {
                name.append(upper ? Character.toUpperCase(c) : c);
                upper = false;
            }
        }
        return name.toString();
    }

    private static int update(Connection connection, String sql, UUID userId) throws SQLException {
        try (var update = connection.prepareStatement(sql)) {
            update.setObject(1, userId);
            return update.executeUpdate();
        }
    }

    private static UUID userId(ErasureRequest request) {
        if (request == null || request.userId() == null) throw HttpError.badRequest("Compte requis.");
        if (request.role() != null && !ROLES.contains(request.role())) throw HttpError.badRequest("Rôle inconnu.");
        return request.userId();
    }

    public record ErasureRequest(UUID userId, String role) {}
}
