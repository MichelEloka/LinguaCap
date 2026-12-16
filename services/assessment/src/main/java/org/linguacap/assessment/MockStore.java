package org.linguacap.assessment;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.Outbox;

/**
 * Tentatives d'examens blancs (EVO-018, assessment.mock_attempts) et réglage d'auto-évaluation par élève (décision Q8,
 * assessment.practice_grading_settings). Chaque changement d'une tentative se calcule sur la ligne verrouillée ; les
 * événements de Suivi (assessment.mock_submitted, assessment.mock_graded) partent dans la même transaction, sans
 * réponse ni texte.
 */
@ApplicationScoped
class MockStore {
    private static final Logger LOG = Logger.getLogger(MockStore.class);
    static final String SUBMITTED_EVENT = "assessment.mock_submitted";
    static final String GRADED_EVENT = "assessment.mock_graded";

    @Inject AgroalDataSource dataSource;
    @Inject ObjectMapper json;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    record Attempt(UUID id, UUID learnerId, String languageId, String levelCode, String source, UUID versionId,
                   String subjectKey, String family, JsonNode definition, JsonNode sections, String status,
                   JsonNode answers, JsonNode texts, JsonNode recordings, JsonNode scores, JsonNode result,
                   JsonNode grading, String feedback, UUID graderId, boolean selfAssessed, UUID proposedBy,
                   OffsetDateTime startedAt, OffsetDateTime updatedAt, OffsetDateTime expiresAt,
                   OffsetDateTime submittedAt, OffsetDateTime gradedAt) {
        boolean open() {
            return MockRules.IN_PROGRESS.equals(status);
        }

        /** Rôle de qui a noté les productions (teacher, reviewer, admin, self), ou null. */
        String graderRole() {
            return grading == null ? null : grading.path("graderRole").asText(null);
        }
    }

    /** Réglage d'auto-évaluation d'un élève (absent : désactivé). */
    record Setting(UUID learnerId, boolean selfAssess, UUID setBy, String setByRole, OffsetDateTime setAt) {}

    /** Changement calculé sur la ligne verrouillée ; un champ null reste inchangé. */
    static final class Change {
        ArrayNode sections;
        String status;
        JsonNode answers;
        JsonNode texts;
        JsonNode recordings;
        OffsetDateTime expiresAt;
        OffsetDateTime submittedAt;
        OffsetDateTime gradedAt;
        JsonNode scores;
        JsonNode result;
        JsonNode grading;
        String feedback;
        UUID graderId;
        Boolean selfAssessed;
        final List<String> events = new ArrayList<>();
    }

    @FunctionalInterface
    interface Step {
        /** null : rien à changer. */
        Change apply(Attempt current);
    }

    /** Ouverture : la tentative créée, ou celle déjà ouverte par l'élève (une seule à la fois). */
    record Opening(Attempt attempt, boolean created) {}

    Attempt find(UUID id) {
        return read("read mock attempt", connection -> {
            Attempt attempt = find(connection, id, false);
            if (attempt == null) throw HttpError.notFound("Examen blanc introuvable.");
            return attempt;
        });
    }

    /** Tentative ouverte de l'élève (tous niveaux), ou null. */
    Attempt openOf(UUID learnerId) {
        List<Attempt> open = list("""
                select * from assessment.mock_attempts where learner_id = ? and status = 'in_progress'
                """, learnerId);
        return open.isEmpty() ? null : open.get(0);
    }

    /** Tentatives de l'élève, les plus récentes d'abord. */
    List<Attempt> forLearner(UUID learnerId) {
        return list("select * from assessment.mock_attempts where learner_id = ? order by started_at desc limit 500",
                learnerId);
    }

    /** Productions en attente d'un correcteur (ni auto-évaluées, ni notées), les plus anciennes d'abord. */
    List<Attempt> awaitingGrading() {
        return list("""
                select * from assessment.mock_attempts where status = 'submitted' and not self_assessed
                  and ?::uuid is null order by submitted_at limit 200
                """, null);
    }

    /**
     * Tentatives en cours sans activité depuis 10 minutes : leurs épreuves échues se ferment et la tentative complète
     * se remet, même si l'élève ne revient pas (relu par la file des corrections).
     */
    List<Attempt> stale() {
        return list("""
                select * from assessment.mock_attempts where status = 'in_progress'
                  and updated_at < now() - interval '10 minutes' and ?::uuid is null order by updated_at limit 100
                """, null);
    }

    /** Ouvre une tentative, sauf si l'élève en a déjà une ouverte (renvoyée telle quelle). */
    Opening open(UUID learnerId, String languageId, String levelCode, String source, UUID versionId, String subjectKey,
                 String family, JsonNode definition, ArrayNode sections, OffsetDateTime expiresAt) {
        return transaction("open mock attempt", connection -> open(connection, learnerId, languageId, levelCode, source,
                versionId, subjectKey, family, definition, sections, expiresAt));
    }

    Opening open(Connection connection, UUID learnerId, String languageId, String levelCode, String source, UUID versionId,
                 String subjectKey, String family, JsonNode definition, ArrayNode sections, OffsetDateTime expiresAt)
            throws SQLException {
        {
            try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
                lock.setString(1, "mock:" + learnerId);
                lock.executeQuery().close();
            }
            try (var query = connection.prepareStatement("""
                    select id from assessment.mock_attempts where learner_id = ? and status = 'in_progress'
                    """)) {
                query.setObject(1, learnerId);
                try (var rows = query.executeQuery()) {
                    if (rows.next()) return new Opening(find(connection, rows.getObject(1, UUID.class), false), false);
                }
            }
            UUID id = UUID.randomUUID();
            try (var insert = connection.prepareStatement("""
                    insert into assessment.mock_attempts (id, learner_id, language_id, level_code, source, version_id,
                        subject_key, family, definition, sections, expires_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?)
                    """)) {
                insert.setObject(1, id);
                insert.setObject(2, learnerId);
                insert.setString(3, languageId);
                insert.setString(4, levelCode);
                insert.setString(5, source);
                insert.setObject(6, versionId);
                insert.setString(7, subjectKey);
                insert.setString(8, family);
                insert.setString(9, definition.toString());
                insert.setString(10, sections.toString());
                insert.setObject(11, expiresAt);
                insert.executeUpdate();
            }
            return new Opening(find(connection, id, false), true);
        }
    }

    /** Applique un changement calculé sur la ligne verrouillée, puis émet ses événements. */
    Attempt change(UUID id, Step step) {
        return transaction("update mock attempt", connection -> change(connection, id, step));
    }

    Attempt change(Connection connection, UUID id, Step step) throws SQLException {
        {
            Attempt current = find(connection, id, true);
            if (current == null) throw HttpError.notFound("Examen blanc introuvable.");
            Change change = step.apply(current);
            if (change == null) return current;
            try (var update = connection.prepareStatement("""
                    update assessment.mock_attempts set
                        sections = coalesce(?::jsonb, sections), status = coalesce(?, status),
                        answers = answers || coalesce(?::jsonb, '{}'), texts = texts || coalesce(?::jsonb, '{}'),
                        recordings = recordings || coalesce(?::jsonb, '{}'), expires_at = coalesce(?, expires_at),
                        submitted_at = coalesce(submitted_at, ?), graded_at = coalesce(graded_at, ?),
                        scores = coalesce(?::jsonb, scores), result = coalesce(?::jsonb, result),
                        grading = coalesce(?::jsonb, grading), feedback = coalesce(?, feedback),
                        grader_id = coalesce(?, grader_id), self_assessed = coalesce(?, self_assessed), updated_at = now()
                    where id = ?
                    """)) {
                update.setString(1, text(change.sections));
                update.setString(2, change.status);
                update.setString(3, text(change.answers));
                update.setString(4, text(change.texts));
                update.setString(5, text(change.recordings));
                update.setObject(6, change.expiresAt);
                update.setObject(7, change.submittedAt);
                update.setObject(8, change.gradedAt);
                update.setString(9, text(change.scores));
                update.setString(10, text(change.result));
                update.setString(11, text(change.grading));
                update.setString(12, change.feedback);
                update.setObject(13, change.graderId);
                update.setObject(14, change.selfAssessed);
                update.setObject(15, id);
                update.executeUpdate();
            }
            Attempt updated = find(connection, id, false);
            for (String event : change.events) emit(connection, event, updated);
            return updated;
        }
    }

    /** Leçons déjà travaillées par l'élève parmi celles données (exercices et missions de l'espace exercices). */
    Set<String> seenLessons(UUID learnerId, Collection<String> lessonIds) {
        if (lessonIds.isEmpty()) return Set.of();
        return read("read seen lessons", connection -> {
            Set<String> seen = new HashSet<>();
            try (var query = connection.prepareStatement("""
                    select lesson_id from assessment.quiz_attempts where learner_id = ? and lesson_id = any(?)
                    union
                    select lesson_id from assessment.mission_submissions where learner_id = ? and lesson_id = any(?)
                    """)) {
                var ids = connection.createArrayOf("text", lessonIds.toArray());
                query.setObject(1, learnerId);
                query.setArray(2, ids);
                query.setObject(3, learnerId);
                query.setArray(4, ids);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) seen.add(rows.getString(1));
                }
            }
            return seen;
        });
    }

    /** Réglage d'auto-évaluation de l'élève, ou null s'il n'a jamais été posé. */
    Setting setting(UUID learnerId) {
        Map<UUID, Setting> settings = settings(List.of(learnerId));
        return settings.get(learnerId);
    }

    /** Réglages actifs ou non des élèves donnés. */
    Map<UUID, Setting> settings(Collection<UUID> learnerIds) {
        if (learnerIds.isEmpty()) return Map.of();
        return read("read grading settings", connection -> settings(connection, learnerIds));
    }

    static Map<UUID, Setting> settings(Connection connection, Collection<UUID> learnerIds) throws SQLException {
        {
            Map<UUID, Setting> settings = new HashMap<>();
            try (var query = connection.prepareStatement("""
                    select * from assessment.practice_grading_settings where learner_id = any(?)
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", learnerIds.toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        Setting setting = setting(rows);
                        settings.put(setting.learnerId(), setting);
                    }
                }
            }
            return settings;
        }
    }

    /**
     * Pose le réglage (référent, correcteur désigné d'un élève autonome, administration) et l'annonce à Suivi
     * (EVO-098, journal « qui a fait quoi ») : assessment.grading_setting_changed, sujet « grading » (l'élève), données
     * {learnerId, selfAssessPractice, setByRole}.
     */
    Setting saveSetting(UUID learnerId, boolean selfAssess, UUID setBy, String setByRole) {
        return transaction("save grading setting", connection -> {
            Setting setting = saveSetting(connection, learnerId, selfAssess, setBy, setByRole);
            ObjectNode data = json.createObjectNode().put("learnerId", learnerId.toString())
                    .put("selfAssessPractice", selfAssess).put("setByRole", setByRole);
            Outbox.emit(connection, "assessment.outbox_events", "assessment.grading_setting_changed", "grading",
                    learnerId.toString(), learnerId, null, data);
            return setting;
        });
    }

    static Setting saveSetting(Connection connection, UUID learnerId, boolean selfAssess, UUID setBy, String setByRole)
            throws SQLException {
        {
            try (var upsert = connection.prepareStatement("""
                    insert into assessment.practice_grading_settings (learner_id, self_assess, set_by, set_by_role, set_at)
                    values (?, ?, ?, ?, now())
                    on conflict (learner_id) do update set self_assess = excluded.self_assess, set_by = excluded.set_by,
                        set_by_role = excluded.set_by_role, set_at = excluded.set_at
                    returning *
                    """)) {
                upsert.setObject(1, learnerId);
                upsert.setBoolean(2, selfAssess);
                upsert.setObject(3, setBy);
                upsert.setString(4, setByRole);
                try (var rows = upsert.executeQuery()) {
                    rows.next();
                    return setting(rows);
                }
            }
        }
    }

    /**
     * Événements pour Suivi (§3.6) : remise ({attemptId, learnerId, actorId, levelCode, family, subjectKey, source,
     * selfAssessed, graderRole : self en auto-évaluation sinon null, submittedAt, sections: [{section, percent,
     * pending}]}) et résultat complet ({…, graderRole : teacher, reviewer, admin, self, ou null corrigé sans production,
     * gradedAt, rule, passed, percent, sections: [{section, percent, passed}], blocks?: [{id, percent, passed}]}).
     * actorId : le correcteur humain, sinon l'élève (remise, auto-évaluation, correction automatique) ; Suivi n'avise
     * jamais l'auteur de l'action, donc l'élève n'est prévenu que d'une correction humaine. Aucune réponse, aucun texte,
     * aucun commentaire, aucun nom.
     */
    private void emit(Connection connection, String type, Attempt attempt) throws SQLException {
        ObjectNode data = json.createObjectNode().put("attemptId", attempt.id().toString())
                .put("learnerId", attempt.learnerId().toString()).put("levelCode", attempt.levelCode())
                .put("family", attempt.family()).put("subjectKey", attempt.subjectKey()).put("source", attempt.source())
                .put("selfAssessed", attempt.selfAssessed());
        JsonNode result = attempt.result() == null ? json.createObjectNode() : attempt.result();
        ArrayNode sections = data.putArray("sections");
        if (SUBMITTED_EVENT.equals(type)) {
            data.put("actorId", attempt.learnerId().toString())
                    .put("graderRole", attempt.selfAssessed() ? MockRules.SELF : null);
            data.put("submittedAt", attempt.submittedAt() == null ? null : attempt.submittedAt().toString());
            for (JsonNode section : result.path("sections")) {
                sections.addObject().put("section", section.path("section").asText())
                        .put("percent", section.path("percent").asInt()).put("pending", section.path("pending").asBoolean());
            }
        } else {
            data.put("actorId", (attempt.graderId() == null ? attempt.learnerId() : attempt.graderId()).toString());
            data.put("gradedAt", attempt.gradedAt() == null ? null : attempt.gradedAt().toString())
                    .put("rule", result.path("rule").asText(null)).put("percent", result.path("percent").asInt())
                    .put("graderRole", attempt.graderRole());
            data.set("passed", result.path("passed").isBoolean() ? result.get("passed") : json.nullNode());
            for (JsonNode section : result.path("sections")) {
                ObjectNode item = sections.addObject().put("section", section.path("section").asText())
                        .put("percent", section.path("percent").asInt());
                item.set("passed", section.path("passed").isBoolean() ? section.get("passed") : json.nullNode());
            }
            if (result.has("blocks")) {
                ArrayNode blocks = data.putArray("blocks");
                for (JsonNode block : result.path("blocks")) {
                    ObjectNode item = blocks.addObject().put("id", block.path("id").asText())
                            .put("percent", block.path("percent").asInt());
                    item.set("passed", block.path("passed").isBoolean() ? block.get("passed") : json.nullNode());
                }
            }
        }
        Outbox.emit(connection, "assessment.outbox_events", type, "mock", attempt.id().toString(), attempt.learnerId(),
                null, data);
    }

    private List<Attempt> list(String sql, UUID parameter) {
        return read("list mock attempts", connection -> {
            List<Attempt> attempts = new ArrayList<>();
            try (var query = connection.prepareStatement(sql)) {
                query.setObject(1, parameter);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) attempts.add(attempt(rows));
                }
            }
            return attempts;
        });
    }

    Attempt find(Connection connection, UUID id, boolean lock) throws SQLException {
        try (var query = connection.prepareStatement("select * from assessment.mock_attempts where id = ?"
                + (lock ? " for update" : ""))) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? attempt(rows) : null;
            }
        }
    }

    private Attempt attempt(ResultSet rows) throws SQLException {
        return new Attempt(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getString("language_id"), rows.getString("level_code"), rows.getString("source"),
                rows.getObject("version_id", UUID.class), rows.getString("subject_key"), rows.getString("family"),
                node(rows.getString("definition")), node(rows.getString("sections")), rows.getString("status"),
                node(rows.getString("answers")), node(rows.getString("texts")), node(rows.getString("recordings")),
                node(rows.getString("scores")), node(rows.getString("result")), node(rows.getString("grading")),
                rows.getString("feedback"), rows.getObject("grader_id", UUID.class), rows.getBoolean("self_assessed"),
                rows.getObject("proposed_by", UUID.class), rows.getObject("started_at", OffsetDateTime.class),
                rows.getObject("updated_at", OffsetDateTime.class), rows.getObject("expires_at", OffsetDateTime.class),
                rows.getObject("submitted_at", OffsetDateTime.class), rows.getObject("graded_at", OffsetDateTime.class));
    }

    private static Setting setting(ResultSet rows) throws SQLException {
        return new Setting(rows.getObject("learner_id", UUID.class), rows.getBoolean("self_assess"),
                rows.getObject("set_by", UUID.class), rows.getString("set_by_role"),
                rows.getObject("set_at", OffsetDateTime.class));
    }

    private JsonNode node(String value) throws SQLException {
        if (value == null) return null;
        try {
            return json.readTree(value);
        } catch (JsonProcessingException error) {
            throw new SQLException("Donnée JSON illisible", "XX000", error);
        }
    }

    private static String text(JsonNode node) {
        return node == null || node.isNull() ? null : node.toString();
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
            if ("23505".equals(error.getSQLState())) {
                throw HttpError.conflict("Un examen blanc est déjà en cours : terminez-le ou abandonnez-le.");
            }
            throw failure(operation, error);
        }
    }

    private static RuntimeException failure(String operation, SQLException error) {
        LOG.errorf("Assessment database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Les examens blancs sont temporairement indisponibles.");
    }
}
