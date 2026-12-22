package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.learning.CourseResource.ActivitySummary;
import org.linguacap.learning.CourseResource.EnrollmentSessions;
import org.linguacap.learning.CourseResource.SessionSummary;

/** Séances et progression du schéma learning. La progression appartient au parcours, pas à la séance. */
@ApplicationScoped
class CourseStore {
    private static final Logger LOG = Logger.getLogger(CourseStore.class);

    @Inject AgroalDataSource dataSource;
    @Inject LearningEvents events;
    @Inject ObjectMapper json;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** resources : ressource du professeur présentée par une activité de genre « resource » (EVO-014). */
    record SessionRow(UUID id, UUID enrollmentId, UUID learnerId, String enrollmentStatus, String goalStatus,
                      UUID trackVersionId, String levelCode, boolean superseded, SessionSummary summary,
                      Map<String, Source> sources, Map<String, UUID> resources) {}

    /**
     * Modifications actives du professeur qui touchent les séances d'une inscription : dates d'une exception de jour,
     * activités portant une note ou un nouvel ordre, modules déplacés et ajouts « dans cette séance ».
     */
    private record Touches(Set<LocalDate> days, Set<String> activities, Set<String> modules, Set<UUID> additions) {
        boolean touch(LocalDate date, String moduleId, List<ActivityRef> items) {
            if (days.contains(date) || moduleId != null && modules.contains(moduleId)) return true;
            for (ActivityRef item : items) {
                if (activities.contains(item.id()) || item.additionId() != null && additions.contains(item.additionId())) {
                    return true;
                }
            }
            return false;
        }
    }

    private record ActivityRef(String id, UUID additionId) {}

    /** Version et activité d'origine d'une activité ajoutée par le professeur (contenu lu dans cette version). */
    record Source(UUID versionId, String activityId) {}

    record ProgressRow(String activityId, JsonNode state, OffsetDateTime completedAt, UUID attemptId) {}

    /** Séances du planning en vigueur (et terminées), et nombre de séances remplacées par une replanification. */
    EnrollmentSessions sessions(UUID enrollmentId) {
        return read("read sessions", connection -> {
            List<SessionSummary> all = sessions(connection, enrollmentId, null);
            List<SessionSummary> current = all.stream().filter(session -> !"superseded".equals(session.status())).toList();
            return new EnrollmentSessions(current, all.size() - current.size());
        });
    }

    SessionRow session(UUID sessionId) {
        return read("read session", connection -> session(connection, sessionId));
    }

    Map<String, ProgressRow> progress(UUID enrollmentId) {
        return read("read progress", connection -> {
            Map<String, ProgressRow> progress = new LinkedHashMap<>();
            try (var query = connection.prepareStatement("""
                    select activity_id, state, completed_at, attempt_id from learning.activity_progress where enrollment_id = ?
                    """)) {
                query.setObject(1, enrollmentId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        progress.put(rows.getString("activity_id"), new ProgressRow(rows.getString("activity_id"),
                                parse(rows.getString("state")), rows.getObject("completed_at", OffsetDateTime.class),
                                rows.getObject("attempt_id", UUID.class)));
                    }
                }
            }
            return progress;
        });
    }

    /**
     * Enregistre l'état d'une activité et, si demandé, sa fin. La fin n'est horodatée qu'une fois :
     * une requête rejouée renvoie le même résultat sans double comptage.
     */
    SessionSummary record(UUID sessionId, UUID enrollmentId, String activityId, UUID learnerId, JsonNode state,
                          boolean complete, UUID attemptId) {
        return transaction("record progress", connection -> {
            OffsetDateTime completedBefore;
            try (var lock = connection.prepareStatement("select completed_at from learning.sessions where id = ? for update")) {
                lock.setObject(1, sessionId);
                try (var rows = lock.executeQuery()) {
                    completedBefore = rows.next() ? rows.getObject(1, OffsetDateTime.class) : null;
                }
            }
            try (var upsert = connection.prepareStatement("""
                    insert into learning.activity_progress (session_id, activity_id, learner_id, enrollment_id, state)
                    values (?, ?, ?, ?, coalesce(?::jsonb, '{}'::jsonb))
                    on conflict (enrollment_id, activity_id) do update
                        set state = case when learning.activity_progress.completed_at is null and ?::jsonb is not null
                                         then ?::jsonb else learning.activity_progress.state end,
                            session_id = case when learning.activity_progress.completed_at is null
                                              then excluded.session_id else learning.activity_progress.session_id end,
                            updated_at = now()
                    """)) {
                String payload = state == null ? null : state.toString();
                upsert.setObject(1, sessionId);
                upsert.setString(2, activityId);
                upsert.setObject(3, learnerId);
                upsert.setObject(4, enrollmentId);
                upsert.setString(5, payload);
                upsert.setString(6, payload);
                upsert.setString(7, payload);
                upsert.executeUpdate();
            }
            if (complete) {
                try (var finish = connection.prepareStatement("""
                        update learning.activity_progress set completed_at = now(), attempt_id = ?
                        where enrollment_id = ? and activity_id = ? and completed_at is null
                        """)) {
                    finish.setObject(1, attemptId);
                    finish.setObject(2, enrollmentId);
                    finish.setString(3, activityId);
                    boolean finished = finish.executeUpdate() > 0;
                    if (finished && attemptId != null) {
                        // Examen blanc au format (EVO-021) : la tentative qui l'a terminé reste sur l'activité de séance.
                        try (var mock = connection.prepareStatement("""
                                update learning.session_activities set mock_attempt_id = ?
                                where session_id = ? and activity_id = ? and kind = 'mock'
                                """)) {
                            mock.setObject(1, attemptId);
                            mock.setObject(2, sessionId);
                            mock.setString(3, activityId);
                            mock.executeUpdate();
                        }
                    }
                }
            }
            try (var start = connection.prepareStatement("""
                    update learning.sessions set started_at = coalesce(started_at, now()),
                        completed_at = case when completed_at is null and not exists (
                            select 1 from learning.session_activities sa
                            left join learning.activity_progress p
                                   on p.enrollment_id = learning.sessions.enrollment_id and p.activity_id = sa.activity_id
                            where sa.session_id = learning.sessions.id and p.completed_at is null
                        ) then now() else completed_at end
                    where id = ?
                    """)) {
                start.setObject(1, sessionId);
                start.executeUpdate();
            }
            events.progress(connection, enrollmentId, sessionId, learnerId, activityId, complete, completedBefore);
            return session(connection, sessionId).summary();
        });
    }

    SessionRow session(Connection connection, UUID sessionId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select s.id, s.enrollment_id, s.learner_id, s.superseded_at, e.status, e.goal_status, e.track_version_id,
                       e.level_code
                from learning.sessions s join learning.enrollments e on e.id = s.enrollment_id
                where s.id = ?
                """)) {
            query.setObject(1, sessionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                UUID enrollmentId = rows.getObject("enrollment_id", UUID.class);
                // Seule cette séance est relue (activités et avancement), pas tout le planning de l'inscription.
                SessionSummary summary = sessions(connection, enrollmentId, sessionId).stream()
                        .filter(item -> item.id().equals(sessionId)).findFirst().orElseThrow();
                Map<String, Source> sources = new LinkedHashMap<>();
                Map<String, UUID> resources = new LinkedHashMap<>();
                origins(connection, sessionId, sources, resources);
                return new SessionRow(sessionId, enrollmentId, rows.getObject("learner_id", UUID.class),
                        rows.getString("status"), rows.getString("goal_status"),
                        rows.getObject("track_version_id", UUID.class), rows.getString("level_code"),
                        rows.getObject("superseded_at") != null, summary, sources, resources);
            }
        }
    }

    /**
     * Origine des activités de la séance, en une lecture : version source d'une activité ajoutée par le professeur
     * ({@code sources}) et ressource d'une activité de ressource ({@code resources}).
     */
    private static void origins(Connection connection, UUID sessionId, Map<String, Source> sources,
                                Map<String, UUID> resources) throws SQLException {
        try (var query = connection.prepareStatement("""
                select activity_id, source_version_id, source_activity_id, resource_id from learning.session_activities
                where session_id = ? and (source_version_id is not null or resource_id is not null)
                order by position
                """)) {
            query.setObject(1, sessionId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    String activityId = rows.getString("activity_id");
                    UUID sourceVersion = rows.getObject("source_version_id", UUID.class);
                    UUID resourceId = rows.getObject("resource_id", UUID.class);
                    if (sourceVersion != null) {
                        sources.put(activityId, new Source(sourceVersion, rows.getString("source_activity_id")));
                    }
                    if (resourceId != null) resources.put(activityId, resourceId);
                }
            }
        }
    }

    private static Touches touches(Connection connection, UUID enrollmentId) throws SQLException {
        Set<LocalDate> days = new HashSet<>();
        Set<String> activities = new HashSet<>();
        Set<String> modules = new HashSet<>();
        Set<UUID> additions = new HashSet<>();
        try (var query = connection.prepareStatement("""
                select a.kind, a.day, a.activity_id, a.module_id
                from learning.path_steps s join learning.path_adjustments a on a.path_id = s.path_id
                where s.enrollment_id = ? and a.cancelled_at is null and a.kind <> 'skip'
                  and (a.kind = 'day' or a.step_id = s.id)
                """)) {
            query.setObject(1, enrollmentId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    if ("day".equals(rows.getString("kind"))) days.add(rows.getObject("day", LocalDate.class));
                    else if (rows.getString("activity_id") != null) activities.add(rows.getString("activity_id"));
                    else if (rows.getString("module_id") != null) modules.add(rows.getString("module_id"));
                }
            }
        }
        try (var query = connection.prepareStatement("""
                select a.id from learning.path_additions a join learning.path_steps s on s.id = a.step_id
                where s.enrollment_id = ? and a.placement = 'before' and a.removed_at is null
                """)) {
            query.setObject(1, enrollmentId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) additions.add(rows.getObject(1, UUID.class));
            }
        }
        return new Touches(days, activities, modules, additions);
    }

    /** Séances de l'inscription (toutes, ou seulement {@code onlySession} si elle est donnée). */
    List<SessionSummary> sessions(Connection connection, UUID enrollmentId, UUID onlySession) throws SQLException {
        Map<UUID, List<ActivitySummary>> activities = new LinkedHashMap<>();
        Map<UUID, List<ActivityRef>> refs = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select sa.session_id, sa.activity_id, sa.position, sa.kind, sa.title, sa.estimated_minutes,
                       sa.addition_id, sa.mock_family, p.started_at, p.completed_at
                from learning.session_activities sa
                join learning.sessions s on s.id = sa.session_id
                left join learning.activity_progress p on p.enrollment_id = s.enrollment_id and p.activity_id = sa.activity_id
                where s.enrollment_id = ?
                """ + (onlySession == null ? "" : " and s.id = ?\n") + """
                order by s.position, sa.position
                """)) {
            query.setObject(1, enrollmentId);
            if (onlySession != null) query.setObject(2, onlySession);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    OffsetDateTime completedAt = rows.getObject("completed_at", OffsetDateTime.class);
                    String status = completedAt != null ? "completed"
                            : rows.getObject("started_at") != null ? "started" : "todo";
                    UUID sessionId = rows.getObject("session_id", UUID.class);
                    UUID additionId = rows.getObject("addition_id", UUID.class);
                    activities.computeIfAbsent(sessionId, key -> new ArrayList<>())
                            .add(new ActivitySummary(rows.getString("activity_id"), rows.getInt("position"),
                                    rows.getString("kind"), rows.getString("title"), rows.getInt("estimated_minutes"),
                                    status, text(completedAt), additionId != null, rows.getString("mock_family")));
                    refs.computeIfAbsent(sessionId, key -> new ArrayList<>())
                            .add(new ActivityRef(rows.getString("activity_id"), additionId));
                }
            }
        }
        Touches touches = touches(connection, enrollmentId);
        Map<UUID, Integer> numbers = displayNumbers(connection, enrollmentId);
        List<SessionSummary> sessions = new ArrayList<>();
        OffsetDateTime now = OffsetDateTime.now();
        try (var query = connection.prepareStatement("""
                select id, position, module_id, title, due_at, started_at, completed_at, superseded_at, slot
                from learning.sessions where enrollment_id = ?
                """ + (onlySession == null ? "" : " and id = ?\n") + """
                order by due_at, slot, position
                """)) {
            query.setObject(1, enrollmentId);
            if (onlySession != null) query.setObject(2, onlySession);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID id = rows.getObject("id", UUID.class);
                    OffsetDateTime dueAt = rows.getObject("due_at", OffsetDateTime.class);
                    OffsetDateTime startedAt = rows.getObject("started_at", OffsetDateTime.class);
                    OffsetDateTime completedAt = rows.getObject("completed_at", OffsetDateTime.class);
                    boolean superseded = rows.getObject("superseded_at") != null;
                    List<ActivitySummary> items = activities.getOrDefault(id, List.of());
                    String status = superseded && completedAt == null ? "superseded"
                            : CourseRules.sessionStatus(startedAt, completedAt, dueAt, now);
                    LocalDate date = dueAt.atZoneSameInstant(CourseRules.PILOT_ZONE).toLocalDate();
                    boolean modified = touches.touch(date, rows.getString("module_id"), refs.getOrDefault(id, List.of()));
                    // Numéro affiché (EVO-131), pas le numéro enregistré : continu après une replanification.
                    int number = numbers.getOrDefault(id, rows.getInt("position"));
                    sessions.add(new SessionSummary(id, number, rows.getString("module_id"),
                            rows.getString("title"), dueAt.toString(), status, text(startedAt), text(completedAt),
                            items.stream().mapToInt(ActivitySummary::estimatedMinutes).sum(), rows.getInt("slot"),
                            List.copyOf(items), modified));
                }
            }
        }
        return sessions;
    }

    /**
     * Numéros affichés des séances de l'inscription (EVO-131, {@link CourseRules#displayNumbers}) : toutes ses séances
     * sont relues (numéro et validité seulement), même pour une séance seule, car son rang dépend des autres.
     */
    private static Map<UUID, Integer> displayNumbers(Connection connection, UUID enrollmentId) throws SQLException {
        List<CourseRules.NumberedSession> rows = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select id, position, (superseded_at is null or completed_at is not null) as live
                from learning.sessions where enrollment_id = ?
                """)) {
            query.setObject(1, enrollmentId);
            try (var result = query.executeQuery()) {
                while (result.next()) {
                    rows.add(new CourseRules.NumberedSession(result.getObject("id", UUID.class), result.getInt("position"),
                            result.getBoolean("live")));
                }
            }
        }
        return CourseRules.displayNumbers(rows);
    }

    private JsonNode parse(String value) {
        try {
            return json.readTree(value);
        } catch (Exception error) {
            return json.createObjectNode();
        }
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
        LOG.errorf("Learning database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Le parcours est temporairement indisponible.");
    }
}
