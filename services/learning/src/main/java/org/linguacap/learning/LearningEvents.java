package org.linguacap.learning;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.Outbox;
import org.linguacap.common.RequestLog;

/**
 * Événements d'Apprentissage (DEV-073) : objectif fixé, planning validé, pause, reprise prévue, activité, séance
 * terminée et état de l'objectif ; parcours, niveaux, contrats et ajouts de cours (sujets « path » et « contract », sans
 * clé enrollmentId). Ils sont écrits dans la transaction de l'action et exportés pour Suivi en route interne.
 * Depuis P2 (contrat 1.14.0), les changements de planning, pauses, reprises et ajouts de cours portent l'auteur de
 * l'action (actorId), et les contrats l'auteur de la proposition (proposerId) : Suivi en tire les avis.
 * Écoles (EVO-098) : chaque événement porte aussi l'auteur vérifié de la requête (colonne actor_id, enveloppe
 * {@code actor}), événements d'état de l'objectif compris ; les actions de l'équipe qui n'en émettaient pas (séries et
 * séquences proposées, modification annulée, point de départ confirmé) ont désormais le leur, pour le journal « qui a
 * fait quoi » de Suivi. Données : identifiants et états seulement, jamais de note ni de texte.
 */
@ApplicationScoped
@Path("/v1/internal/learning/events")
@Produces(MediaType.APPLICATION_JSON)
public class LearningEvents {
    private static final Logger LOG = Logger.getLogger(LearningEvents.class);
    private static final String TABLE = "learning.outbox_events";

    @Inject ObjectMapper json;
    @Inject AgroalDataSource dataSource;
    @Inject Actor actor;

    /** Lot d'événements après le curseur (ou, pendant la transition, après le numéro donné), pour Suivi. */
    @GET
    public ObjectNode export(@QueryParam("cursor") String cursor, @QueryParam("after") @DefaultValue("0") long after,
                             @QueryParam("limit") @DefaultValue("100") int limit) {
        actor.id();
        Outbox.Cursor from = Outbox.cursorParam(cursor);
        try (Connection connection = dataSource.getConnection()) {
            return Outbox.export(connection, json, TABLE, "learning", from, after, limit);
        } catch (SQLException error) {
            LOG.errorf("Learning event export failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("Les événements d’apprentissage sont temporairement indisponibles.");
        }
    }

    void goalSet(Connection connection, UUID enrollmentId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select learner_id, level_code, track_version_id, start_level, template, start_date, target_date,
                       initial_target_date, assigned_by, assigned_at
                from learning.enrollments where id = ?
                """)) {
            query.setObject(1, enrollmentId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                ObjectNode data = json.createObjectNode().put("enrollmentId", enrollmentId.toString())
                        .put("levelCode", rows.getString("level_code"))
                        .put("trackVersionId", rows.getObject("track_version_id", UUID.class).toString())
                        .put("startLevel", rows.getString("start_level")).put("template", rows.getString("template"))
                        .put("startDate", text(rows.getObject("start_date", LocalDate.class)))
                        .put("targetDate", text(rows.getObject("target_date", LocalDate.class)))
                        .put("initialTargetDate", text(rows.getObject("initial_target_date", LocalDate.class)))
                        .put("assignedBy", text(rows.getObject("assigned_by", UUID.class)))
                        .put("assignedAt", text(rows.getObject("assigned_at", OffsetDateTime.class)));
                emitGoalState(connection, enrollmentId, "learning.goal_set", "goal", enrollmentId.toString(),
                        rows.getObject("learner_id", UUID.class), data);
            }
        }
    }

    /**
     * Planning validé : séances actives avec leur échéance et le jalon qu'elles portent, et l'état de l'objectif après
     * la validation (goalStatus). Une replanification ne change pas un objectif en attente de correction, validé ou à
     * consolider : Suivi reprend cet état au lieu de supposer « active ». Lu sous le verrou de l'inscription, que prend
     * aussi tout changement d'état : l'état porté suit l'horloge de l'objectif.
     */
    void planValidated(Connection connection, UUID enrollmentId, int revision) throws SQLException {
        planValidated(connection, enrollmentId, revision, null);
    }

    /**
     * {@code cause} : origine d'une validation automatique, ou null. « contract » : planning recalculé par la décision
     * sur un contrat ; Suivi ne crée alors pas d'avis « planning mis à jour » (l'avis du contrat suffit).
     */
    void planValidated(Connection connection, UUID enrollmentId, int revision, String cause) throws SQLException {
        UUID learnerId;
        String targetDate;
        String goalStatus;
        try (var query = connection.prepareStatement(
                "select learner_id, target_date, goal_status from learning.enrollments where id = ? for update")) {
            query.setObject(1, enrollmentId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                learnerId = rows.getObject("learner_id", UUID.class);
                targetDate = text(rows.getObject("target_date", LocalDate.class));
                goalStatus = rows.getString("goal_status");
            }
        }
        ObjectNode data = json.createObjectNode().put("enrollmentId", enrollmentId.toString()).put("revision", revision)
                .put("targetDate", targetDate).put("goalStatus", goalStatus);
        withActor(data);
        if (cause != null) data.put("cause", cause);
        ArrayNode sessions = data.putArray("sessions");
        try (var query = connection.prepareStatement("""
                select s.id, s.due_at, s.completed_at,
                       (select case when bool_or(sa.activity_id = 'examen-blanc') then 'final'
                                    when bool_or(sa.activity_id = 'bilan-intermediaire') then 'midterm' end
                        from learning.session_activities sa where sa.session_id = s.id) as milestone
                from learning.sessions s
                where s.enrollment_id = ? and s.superseded_at is null
                order by s.due_at, s.position
                """)) {
            query.setObject(1, enrollmentId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode session = sessions.addObject().put("id", rows.getObject("id", UUID.class).toString())
                            .put("dueAt", text(rows.getObject("due_at", OffsetDateTime.class)))
                            .put("completedAt", text(rows.getObject("completed_at", OffsetDateTime.class)));
                    session.put("milestone", rows.getString("milestone"));
                }
            }
        }
        emitGoalState(connection, enrollmentId, "learning.plan_validated", "plan_revision", enrollmentId + ":" + revision,
                learnerId, data);
    }

    /**
     * État de l'objectif : learning.goal_paused, learning.goal_resumed (reprise prévue : l'objectif reste « paused »
     * avec sa date de reprise, jusqu'à la validation du planning de reprise) et learning.goal_status_changed.
     * {@code status} : état annoncé, ou null pour l'état enregistré.
     */
    void goalStatus(Connection connection, UUID enrollmentId, String type, String status) throws SQLException {
        try (var query = connection.prepareStatement(
                "select learner_id, goal_status, resume_date, target_date from learning.enrollments where id = ? for update")) {
            query.setObject(1, enrollmentId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                ObjectNode data = json.createObjectNode().put("enrollmentId", enrollmentId.toString())
                        .put("goalStatus", status == null ? rows.getString("goal_status") : status)
                        .put("resumeDate", text(rows.getObject("resume_date", LocalDate.class)))
                        .put("targetDate", text(rows.getObject("target_date", LocalDate.class)));
                if ("learning.goal_paused".equals(type) || "learning.goal_resumed".equals(type)) withActor(data);
                emitGoalState(connection, enrollmentId, type, "goal", enrollmentId.toString(),
                        rows.getObject("learner_id", UUID.class), data);
            }
        }
    }

    /**
     * Événement d'état de l'objectif (goal_set, plan_validated, goal_paused, goal_resumed, goal_status_changed),
     * horodaté par l'horloge de l'objectif (EVO-042). La valeur par défaut de la table, now(), est l'heure du DÉBUT de la
     * transaction : elle ne suit pas toujours l'ordre réel des actions sur un objectif (horloge du serveur recalée en
     * arrière, transactions qui se chevauchent), et Suivi, qui garde l'état le plus récent selon occurredAt, écartait
     * alors l'action la plus récente, par exemple une pause qui suit la validation du planning. L'heure est lue sous le verrou de l'inscription, que toute action sur l'état de l'objectif
     * prend avant d'émettre : elle suit l'ordre des séquences et reste strictement croissante pour un même objectif.
     * L'enveloppe ne change pas (mêmes colonnes que {@link Outbox#emit}, heure fournie au lieu de la valeur par défaut).
     */
    private void emitGoalState(Connection connection, UUID enrollmentId, String type, String subjectKind,
                               String subjectId, UUID learnerId, ObjectNode data) throws SQLException {
        OffsetDateTime previous;
        OffsetDateTime clock;
        try (var lock = connection.prepareStatement("""
                select goal_event_at, clock_timestamp() as clock from learning.enrollments where id = ? for update
                """)) {
            lock.setObject(1, enrollmentId);
            try (var rows = lock.executeQuery()) {
                if (!rows.next()) throw new SQLException("Inscription introuvable pour l’événement " + type, "P0002");
                previous = rows.getObject("goal_event_at", OffsetDateTime.class);
                clock = rows.getObject("clock", OffsetDateTime.class);
            }
        }
        OffsetDateTime occurredAt = GoalRules.eventTime(previous, clock);
        try (var update = connection.prepareStatement("update learning.enrollments set goal_event_at = ? where id = ?")) {
            update.setObject(1, occurredAt);
            update.setObject(2, enrollmentId);
            update.executeUpdate();
        }
        // Auteur vérifié de la requête (journal « qui a fait quoi », EVO-098), comme Outbox.emit ; null hors requête.
        try (var insert = connection.prepareStatement("insert into " + TABLE
                + " (id, type, occurred_at, subject_kind, subject_id, learner_id, actor_id, data)"
                + " values (?, ?, ?, ?, ?, ?, ?, ?::jsonb)")) {
            insert.setObject(1, UUID.randomUUID());
            insert.setString(2, type);
            insert.setObject(3, occurredAt);
            insert.setString(4, subjectKind);
            insert.setString(5, subjectId);
            insert.setObject(6, learnerId);
            insert.setObject(7, RequestLog.actor());
            insert.setString(8, data.toString());
            insert.executeUpdate();
        }
    }

    /** Activité pédagogique enregistrée, et fin de séance quand cette activité la termine. */
    void progress(Connection connection, UUID enrollmentId, UUID sessionId, UUID learnerId, String activityId,
                  boolean completed, OffsetDateTime sessionCompletedBefore) throws SQLException {
        ObjectNode data = json.createObjectNode().put("enrollmentId", enrollmentId.toString())
                .put("sessionId", sessionId.toString()).put("activityId", activityId).put("completed", completed);
        Outbox.emit(connection, TABLE, "learning.activity_progressed", "session", sessionId.toString(), learnerId, null, data);
        if (sessionCompletedBefore != null) return;
        try (var query = connection.prepareStatement("select due_at, completed_at from learning.sessions where id = ?")) {
            query.setObject(1, sessionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next() || rows.getObject("completed_at") == null) return;
                OffsetDateTime due = rows.getObject("due_at", OffsetDateTime.class);
                OffsetDateTime done = rows.getObject("completed_at", OffsetDateTime.class);
                ObjectNode completion = json.createObjectNode().put("enrollmentId", enrollmentId.toString())
                        .put("sessionId", sessionId.toString()).put("dueAt", text(due)).put("completedAt", text(done))
                        .put("onTime", !done.isAfter(due));
                Outbox.emit(connection, TABLE, "learning.session_completed", "session", sessionId.toString(), learnerId,
                        null, completion);
            }
        }
    }

    // --- Parcours et contrat --------------------------------------------------------------------------------
    // Ces événements ne portent JAMAIS de clé enrollmentId : Suivi crée une ligne d'objectif pour tout événement
    // qui en porte une. Chaque niveau garde ses propres événements goal_set et plan_validated.

    /** Parcours créé, démarré ou terminé : l'objectif global (langue, niveaux, dates, charge). */
    void path(Connection connection, UUID pathId, String type) throws SQLException {
        path(connection, pathId, type, null);
    }

    /**
     * Même événement avec sa cause : learning.path_withdrawn porte {@code cause} (became_teacher, EVO-110 : l'élève
     * devenu professeur LinguaKlar). Toujours sans clé enrollmentId.
     */
    void path(Connection connection, UUID pathId, String type, String cause) throws SQLException {
        try (var query = connection.prepareStatement("""
                select learner_id, language_id, status, origin, start_level, target_level, start_date, target_date,
                       initial_target_date, weekly_minutes, required_minutes, difficulty, validated_revision,
                       target_certificate ->> 'format' as target_certificate_format
                from learning.paths where id = ?
                """)) {
            query.setObject(1, pathId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                ObjectNode data = json.createObjectNode().put("pathId", pathId.toString())
                        .put("languageId", rows.getString("language_id")).put("status", rows.getString("status"))
                        .put("origin", rows.getString("origin")).put("startLevel", rows.getString("start_level"))
                        .put("targetLevel", rows.getString("target_level"))
                        .put("startDate", text(rows.getObject("start_date", LocalDate.class)))
                        .put("targetDate", text(rows.getObject("target_date", LocalDate.class)))
                        .put("initialTargetDate", text(rows.getObject("initial_target_date", LocalDate.class)))
                        .put("weeklyMinutes", rows.getInt("weekly_minutes"))
                        .put("requiredMinutes", rows.getInt("required_minutes"))
                        .put("difficulty", rows.getString("difficulty"))
                        .put("validatedRevision", rows.getInt("validated_revision"))
                        // Famille d'examen du certificat visé (EVO-021), jamais son intitulé ni la date de session.
                        .put("targetCertificateFormat", rows.getString("target_certificate_format"));
                if (cause != null) data.put("cause", cause);
                Outbox.emit(connection, TABLE, type, "path", pathId.toString(), rows.getObject("learner_id", UUID.class),
                        null, data);
            }
        }
    }

    /** Ouverture d'un niveau du parcours (l'inscription du niveau émet de son côté goal_set). */
    void pathStepActivated(Connection connection, UUID stepId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select s.path_id, s.rank, s.level_code, s.track_version_id, s.track_version_number, p.learner_id
                from learning.path_steps s join learning.paths p on p.id = s.path_id where s.id = ?
                """)) {
            query.setObject(1, stepId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                UUID pathId = rows.getObject("path_id", UUID.class);
                ObjectNode data = json.createObjectNode().put("pathId", pathId.toString()).put("stepId", stepId.toString())
                        .put("rank", rows.getInt("rank")).put("levelCode", rows.getString("level_code"))
                        .put("trackVersionId", rows.getObject("track_version_id", UUID.class).toString())
                        .put("trackVersionNumber", rows.getInt("track_version_number"));
                Outbox.emit(connection, TABLE, "learning.path_step_activated", "path", pathId.toString(),
                        rows.getObject("learner_id", UUID.class), null, data);
            }
        }
    }

    /** Contrat proposé, accepté, refusé ou retiré, avec ses conditions. */
    void contract(Connection connection, UUID pathId, int number, String type) throws SQLException {
        try (var query = connection.prepareStatement("""
                select c.status, c.proposed_by, c.proposer_id, c.start_level, c.target_level, c.start_date, c.target_date,
                       c.weekly_minutes, c.required_minutes, c.difficulty, c.decided_by, p.learner_id,
                       c.target_certificate ->> 'format' as target_certificate_format
                from learning.contracts c join learning.paths p on p.id = c.path_id
                where c.path_id = ? and c.number = ?
                """)) {
            query.setObject(1, pathId);
            query.setInt(2, number);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                ObjectNode data = json.createObjectNode().put("pathId", pathId.toString()).put("number", number)
                        .put("status", rows.getString("status")).put("proposedBy", rows.getString("proposed_by"))
                        .put("startLevel", rows.getString("start_level")).put("targetLevel", rows.getString("target_level"))
                        .put("startDate", text(rows.getObject("start_date", LocalDate.class)))
                        .put("targetDate", text(rows.getObject("target_date", LocalDate.class)))
                        .put("weeklyMinutes", rows.getInt("weekly_minutes"))
                        .put("requiredMinutes", rows.getInt("required_minutes"))
                        .put("difficulty", rows.getString("difficulty"))
                        .put("decidedBy", text(rows.getObject("decided_by", UUID.class)))
                        .put("proposerId", text(rows.getObject("proposer_id", UUID.class)))
                        .put("targetCertificateFormat", rows.getString("target_certificate_format"));
                Outbox.emit(connection, TABLE, type, "contract", pathId + ":" + number,
                        rows.getObject("learner_id", UUID.class), null, data);
            }
        }
    }

    /** Cours ajouté ou retiré par le professeur. */
    void addition(Connection connection, UUID additionId, String type) throws SQLException {
        try (var query = connection.prepareStatement("""
                select a.path_id, a.source_version_id, a.source_level_code, a.module_id, a.activity_id, a.placement,
                       a.minutes, a.resource_id, a.before_activity_id, s.level_code, p.learner_id
                from learning.path_additions a
                join learning.path_steps s on s.id = a.step_id
                join learning.paths p on p.id = a.path_id
                where a.id = ?
                """)) {
            query.setObject(1, additionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                UUID pathId = rows.getObject("path_id", UUID.class);
                ObjectNode data = json.createObjectNode().put("pathId", pathId.toString())
                        .put("additionId", additionId.toString()).put("stepLevel", rows.getString("level_code"))
                        .put("sourceVersionId", text(rows.getObject("source_version_id", UUID.class)))
                        .put("sourceLevelCode", rows.getString("source_level_code"))
                        .put("moduleId", rows.getString("module_id")).put("activityId", rows.getString("activity_id"))
                        .put("placement", rows.getString("placement")).put("minutes", rows.getInt("minutes"))
                        .put("resource", rows.getObject("resource_id", UUID.class) != null)
                        .put("resourceId", text(rows.getObject("resource_id", UUID.class)))
                        .put("beforeActivityId", rows.getString("before_activity_id"));
                withActor(data);
                Outbox.emit(connection, TABLE, type, "path", pathId.toString(), rows.getObject("learner_id", UUID.class),
                        null, data);
            }
        }
    }

    /**
     * Modification d'une séance par le professeur (EVO-014) : genre (day pour une exception, move_session pour un
     * déplacement, skip, order ou note), date touchée ou activité, sans le texte de la note.
     */
    void adjusted(Connection connection, UUID pathId, java.util.List<UUID> adjustmentIds, AdjustmentStore.Announce announce)
            throws SQLException {
        try (var query = connection.prepareStatement("select learner_id from learning.paths where id = ?")) {
            query.setObject(1, pathId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                ObjectNode data = json.createObjectNode().put("pathId", pathId.toString()).put("kind", announce.kind())
                        .put("date", text(announce.date())).put("toDate", text(announce.toDate()))
                        .put("activityId", announce.activityId()).put("moduleId", announce.moduleId());
                ArrayNode ids = data.putArray("adjustmentIds");
                adjustmentIds.forEach(id -> ids.add(id.toString()));
                withActor(data);
                Outbox.emit(connection, TABLE, "learning.path_adjusted", "adjustment", adjustmentIds.get(0).toString(),
                        rows.getObject("learner_id", UUID.class), null, data);
            }
        }
    }

    /** Cours proposé hors planning (EVO-014) : cible et niveau, sans la note. */
    void courseRecommended(Connection connection, UUID recommendationId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select learner_id, level_code, resource_id, activity_id, track_version_id, module_id, title
                from learning.course_recommendations where id = ?
                """)) {
            query.setObject(1, recommendationId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                String targetKind = rows.getObject("resource_id", UUID.class) != null ? "resource"
                        : rows.getString("activity_id") != null ? "activity" : "module";
                ObjectNode data = json.createObjectNode().put("recommendationId", recommendationId.toString())
                        .put("levelCode", rows.getString("level_code")).put("targetKind", targetKind)
                        .put("title", rows.getString("title"));
                withActor(data);
                Outbox.emit(connection, TABLE, "learning.course_recommended", "recommendation",
                        recommendationId.toString(), rows.getObject("learner_id", UUID.class), null, data);
            }
        }
    }

    /**
     * Modification d'une séance annulée par le professeur référent ou l'administration (EVO-098) : genre et
     * identifiants des modifications annulées (les deux moitiés d'un déplacement ensemble), sans le texte d'une note.
     */
    void adjustmentCancelled(Connection connection, UUID pathId, java.util.List<AdjustmentStore.AdjustmentRow> cancelled)
            throws SQLException {
        if (cancelled.isEmpty()) return;
        try (var query = connection.prepareStatement("select learner_id from learning.paths where id = ?")) {
            query.setObject(1, pathId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                AdjustmentStore.AdjustmentRow first = cancelled.get(0);
                ObjectNode data = json.createObjectNode().put("pathId", pathId.toString())
                        .put("kind", first.groupId() != null && "day".equals(first.kind()) ? "move_session" : first.kind())
                        .put("date", text(first.day())).put("activityId", first.activityId())
                        .put("moduleId", first.moduleId());
                ArrayNode ids = data.putArray("adjustmentIds");
                cancelled.forEach(row -> ids.add(row.id().toString()));
                withActor(data);
                Outbox.emit(connection, TABLE, "learning.path_adjustment_cancelled", "adjustment", first.id().toString(),
                        rows.getObject("learner_id", UUID.class), null, data);
            }
        }
    }

    /**
     * Point de départ d'un niveau confirmé par le professeur référent ou l'administration (EVO-098) : modules acquis
     * (identifiants) et prérequis. Sujet « goal » (l'inscription), sans clé enrollmentId dans les données : Suivi ne crée
     * de ligne d'objectif que pour les événements qui en portent une.
     */
    void startingPointConfirmed(Connection connection, UUID enrollmentId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select e.learner_id, e.level_code, e.acquired_modules, e.prerequisite_met, s.path_id
                from learning.enrollments e left join learning.path_steps s on s.enrollment_id = e.id
                where e.id = ?
                """)) {
            query.setObject(1, enrollmentId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                ObjectNode data = json.createObjectNode().put("pathId", text(rows.getObject("path_id", UUID.class)))
                        .put("levelCode", rows.getString("level_code"))
                        .put("prerequisiteMet", rows.getBoolean("prerequisite_met"));
                ArrayNode acquired = data.putArray("acquiredModules");
                java.sql.Array modules = rows.getArray("acquired_modules");
                if (modules != null) {
                    for (Object module : (Object[]) modules.getArray()) acquired.add(String.valueOf(module));
                }
                withActor(data);
                Outbox.emit(connection, TABLE, "learning.starting_point_confirmed", "goal", enrollmentId.toString(),
                        rows.getObject("learner_id", UUID.class), null, data);
            }
        }
    }

    /** Série d'exercices ou sujet d'examen blanc proposé à l'élève (EVO-098) : niveau et activité, sans la note. */
    void practiceRecommended(Connection connection, PracticeRules.PracticeRecommendation recommendation)
            throws SQLException {
        ObjectNode data = json.createObjectNode().put("recommendationId", recommendation.id().toString())
                .put("levelCode", recommendation.levelCode()).put("activityId", recommendation.activityId())
                .put("recommendedByRole", recommendation.recommendedByRole());
        withActor(data);
        Outbox.emit(connection, TABLE, "learning.practice_recommended", "recommendation", recommendation.id().toString(),
                recommendation.learnerId(), null, data);
    }

    /** Séquence du Ciné-club proposée à l'élève (EVO-098) : film et séquence, sans la note. */
    void filmRecommended(Connection connection, CineRules.FilmRecommendation recommendation) throws SQLException {
        ObjectNode data = json.createObjectNode().put("recommendationId", recommendation.id().toString())
                .put("filmId", recommendation.filmId()).put("sequenceId", recommendation.sequenceId())
                .put("recommendedByRole", recommendation.recommendedByRole());
        withActor(data);
        Outbox.emit(connection, TABLE, "learning.film_recommended", "recommendation", recommendation.id().toString(),
                recommendation.learnerId(), null, data);
    }

    /**
     * Auteur de l'action (P2, EVO-011) : identifiant de l'appelant, ajouté aux données de plan_validated, goal_paused,
     * goal_resumed et path_addition_created|removed pour que Suivi prévienne l'autre partie (l'élève d'un changement fait
     * par son professeur, le professeur d'un changement fait par l'élève). Clé facultative : absente hors d'une requête
     * (aucun avis n'est alors produit).
     */
    private void withActor(ObjectNode data) {
        UUID actorId = actorId();
        if (actorId != null) data.put("actorId", actorId.toString());
    }

    private UUID actorId() {
        try {
            return actor.id();
        } catch (RuntimeException outsideRequest) {
            return null;
        }
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }
}
