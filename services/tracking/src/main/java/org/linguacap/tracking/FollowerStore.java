package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.MissingNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Données de Suivi lues pour la synthèse du suiveur (EVO-022), dans les projections existantes : objectif en cours
 * ({@code tracking.goals}), séances ({@code tracking.sessions}), instants d'activité ({@code tracking.activity}),
 * jalons et examens blancs ({@code tracking.event_log}), équipe ({@code tracking.learner_contacts}), fil du suiveur.
 * Faits bruts seulement : la forme servie et sa liste blanche sont dans {@link FollowerRules}.
 */
@ApplicationScoped
class FollowerStore {
    private static final Logger LOG = Logger.getLogger(FollowerStore.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    /** Jalons lus au plus (les 20 plus récents sont servis). */
    static final int MILESTONES = 20;

    @Inject AgroalDataSource dataSource;

    /**
     * Objectif en cours (le plus récemment confié) : niveau, état, retard et prochaine échéance calculés comme pour la
     * fiche du professeur (un objectif en pause n'accumule pas de retard).
     */
    record Goal(UUID enrollmentId, String levelCode, String goalStatus, int sessionsTotal, int sessionsDone,
                int lateSessions, OffsetDateTime nextDue) {}

    /** Événement du journal retenu comme jalon : type, date, données et niveau de l'objectif cité (examen). */
    record MilestoneRow(String type, OffsetDateTime at, JsonNode data, String levelCode) {}

    /**
     * Faits bruts : objectif, instants d'activité des 5 dernières semaines, séances prévues et faites cette semaine,
     * résultats d'examen des objectifs (du plus ancien au plus récent), examens blancs (nombre, dernier), jalons, nom du
     * professeur référent, fil du suiveur et fraîcheur des projections.
     */
    record Facts(Goal goal, List<OffsetDateTime> activity, int weekSessionsPlanned, int weekSessionsDone,
                 List<JsonNode> results, int mockCount, JsonNode lastMock, List<MilestoneRow> milestones,
                 boolean accompanied, String teacherName, int unread, OffsetDateTime lastMessageAt,
                 OffsetDateTime syncedAt) {}

    Facts facts(UUID learnerId, UUID followerId, OffsetDateTime now) {
        try (Connection connection = dataSource.getConnection()) {
            return facts(connection, learnerId, followerId, now);
        } catch (SQLException error) {
            LOG.errorf("Follower view read failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("Le suivi est temporairement indisponible.");
        }
    }

    static Facts facts(Connection connection, UUID learnerId, UUID followerId, OffsetDateTime now) throws SQLException {
        Goal goal = goal(connection, learnerId, now);
        LocalDate today = now.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
        LocalDate weekStart = today.with(DayOfWeek.MONDAY);
        OffsetDateTime weekFrom = weekStart.atStartOfDay(SummaryRules.PILOT_ZONE).toOffsetDateTime();
        OffsetDateTime weekTo = weekStart.plusWeeks(1).atStartOfDay(SummaryRules.PILOT_ZONE).toOffsetDateTime();
        OffsetDateTime activityFrom = weekStart.minusWeeks(FollowerRules.WEEKS).atStartOfDay(SummaryRules.PILOT_ZONE)
                .toOffsetDateTime();
        LocalDate firstDay = today.minusDays(FollowerRules.DAYS - 1L);
        OffsetDateTime daysFrom = firstDay.atStartOfDay(SummaryRules.PILOT_ZONE).toOffsetDateTime();
        List<OffsetDateTime> activity = activity(connection, learnerId,
                daysFrom.isBefore(activityFrom) ? daysFrom : activityFrom, now);

        int planned;
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.sessions
                where learner_id = ? and not superseded and due_at >= ? and due_at < ?
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, weekFrom);
            query.setObject(3, weekTo);
            try (var rows = query.executeQuery()) {
                rows.next();
                planned = rows.getInt(1);
            }
        }
        int done = sessionsDone(connection, learnerId, weekFrom, weekTo);

        List<JsonNode> results = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select results::text from tracking.goals where learner_id = ? and results <> '{}'::jsonb
                order by assigned_at nulls first, updated_at
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) results.add(parse(rows.getString(1)));
            }
        }

        int mockCount = 0;
        JsonNode lastMock = null;
        try (var query = connection.prepareStatement("""
                select count(*) over () as total, data::text as data from tracking.event_log
                where learner_id = ? and type = 'assessment.mock_submitted'
                order by occurred_at desc, sequence desc limit 1
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) {
                    mockCount = rows.getInt("total");
                    lastMock = parse(rows.getString("data"));
                }
            }
        }

        List<MilestoneRow> milestones = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select e.type, e.occurred_at, e.data::text as data, g.level_code
                from tracking.event_log e
                left join tracking.goals g on e.type = 'assessment.attempt_graded'
                    and g.enrollment_id = case when e.data ->> 'enrollmentId'
                        ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
                        then (e.data ->> 'enrollmentId')::uuid end
                where e.learner_id = ?
                  and (e.type in ('learning.path_started', 'learning.path_step_activated', 'learning.path_completed',
                                  'assessment.mock_submitted')
                       or e.type = 'assessment.attempt_graded' and e.data ->> 'decision' = 'validated'
                          and (e.data ->> 'kind' = 'final' or e.data ->> 'rule' = 'passage'))
                order by e.occurred_at desc, e.sequence desc limit ?
                """)) {
            query.setObject(1, learnerId);
            query.setInt(2, MILESTONES);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    milestones.add(new MilestoneRow(rows.getString("type"), rows.getObject("occurred_at", OffsetDateTime.class),
                            parse(rows.getString("data")), rows.getString("level_code")));
                }
            }
        }

        boolean accompanied = false;
        String teacherName = null;
        try (var query = connection.prepareStatement("""
                select c.teacher_id, p.display_name from tracking.learner_contacts c
                left join tracking.people p on p.id = c.teacher_id
                where c.learner_id = ?
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                if (rows.next() && rows.getObject(1, UUID.class) != null) {
                    accompanied = true;
                    teacherName = rows.getString(2);
                }
            }
        }

        List<ExchangeStore.ThreadRow> threads = ExchangeStore.followerThreads(connection, learnerId, followerId, followerId,
                false);
        ExchangeStore.ThreadRow thread = threads.isEmpty() ? null : threads.get(0);

        OffsetDateTime synced;
        try (var query = connection.prepareStatement(
                "select max(finished_at) filter (where status = 'succeeded') from tracking.job_runs");
             var rows = query.executeQuery()) {
            rows.next();
            synced = rows.getObject(1, OffsetDateTime.class);
        }
        return new Facts(goal, activity, planned, done, results, mockCount, lastMock, milestones, accompanied, teacherName,
                thread == null ? 0 : thread.unread(), thread == null ? null : thread.last().sentAt(), synced);
    }

    /**
     * L'élève a-t-il moins de 15 ans (état projeté d'Identités, {@code tracking.account_flags}) ? Seul le suiveur d'un tel
     * élève voit ses rencontres en ligne (EVO-137). Non en cas de doute (aucune ligne, base indisponible).
     */
    boolean underFifteen(UUID learnerId) {
        try (Connection connection = dataSource.getConnection();
             var query = connection.prepareStatement("select under_15 from tracking.account_flags where account_id = ?")) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                return rows.next() && rows.getBoolean(1);
            }
        } catch (SQLException error) {
            LOG.warnf("Follower view age flag unavailable (SQLSTATE %s)", error.getSQLState());
            return false;
        }
    }

    private static Goal goal(Connection connection, UUID learnerId, OffsetDateTime now) throws SQLException {
        UUID enrollmentId;
        String level;
        String status;
        OffsetDateTime pausedAt;
        LocalDate resumeDate;
        try (var query = connection.prepareStatement("""
                select enrollment_id, level_code, goal_status, coalesce(paused_at, status_at) as paused_at, resume_date
                from tracking.goals where learner_id = ? order by assigned_at desc nulls last, updated_at desc limit 1
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                enrollmentId = rows.getObject("enrollment_id", UUID.class);
                level = rows.getString("level_code");
                status = rows.getString("goal_status");
                pausedAt = rows.getObject("paused_at", OffsetDateTime.class);
                resumeDate = rows.getObject("resume_date", LocalDate.class);
            }
        }
        OffsetDateTime cutoff = SummaryRules.lateCutoff(status, pausedAt, now);
        try (var query = connection.prepareStatement("""
                select count(*) as total, count(*) filter (where completed_at is not null) as done,
                       count(*) filter (where completed_at is null and due_at < ?) as late,
                       min(due_at) filter (where completed_at is null and due_at >= ?) as next_due
                from tracking.sessions where enrollment_id = ? and not superseded
                """)) {
            query.setObject(1, cutoff);
            query.setObject(2, now);
            query.setObject(3, enrollmentId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return new Goal(enrollmentId, level, status, rows.getInt("total"), rows.getInt("done"), rows.getInt("late"),
                        SummaryRules.nextDue(status, rows.getObject("next_due", OffsetDateTime.class), resumeDate));
            }
        }
    }

    /** Instants d'activité de l'élève dans [from, to), dans l'ordre. */
    static List<OffsetDateTime> activity(Connection connection, UUID learnerId, OffsetDateTime from, OffsetDateTime to)
            throws SQLException {
        List<OffsetDateTime> times = new ArrayList<>();
        try (var query = connection.prepareStatement(
                "select at from tracking.activity where learner_id = ? and at >= ? and at < ? order by at")) {
            query.setObject(1, learnerId);
            query.setObject(2, from);
            query.setObject(3, to);
            try (var rows = query.executeQuery()) {
                while (rows.next()) times.add(rows.getObject(1, OffsetDateTime.class));
            }
        }
        return times;
    }

    /** Temps de pratique de l'élève dans [from, to) (règle des indicateurs : pauses de plus de dix minutes exclues). */
    static long practiceSeconds(Connection connection, UUID learnerId, OffsetDateTime from, OffsetDateTime to)
            throws SQLException {
        return RiskRules.practiceSeconds(activity(connection, learnerId, from, to));
    }

    /** Séances terminées par l'élève dans [from, to). */
    static int sessionsDone(Connection connection, UUID learnerId, OffsetDateTime from, OffsetDateTime to)
            throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.sessions
                where learner_id = ? and not superseded and completed_at >= ? and completed_at < ?
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, from);
            query.setObject(3, to);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static JsonNode parse(String value) {
        try {
            return value == null ? MissingNode.getInstance() : JSON.readTree(value);
        } catch (java.io.IOException error) {
            return MissingNode.getInstance();
        }
    }
}
