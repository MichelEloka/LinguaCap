package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.MissingNode;
import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.StatsRules.DayStats;
import org.linguacap.tracking.StatsRules.ExamResult;
import org.linguacap.tracking.StatsRules.MockEvent;
import org.linguacap.tracking.StatsRules.MockResult;
import org.linguacap.tracking.StatsRules.MonthStats;
import org.linguacap.tracking.StatsRules.Periods;
import org.linguacap.tracking.StatsRules.Totals;
import org.linguacap.tracking.StatsRules.WeekStats;

/**
 * « Mes statistiques » (EVO-130) : {@code GET /tracking/stats} pour l'élève, {@code ?learnerId=} pour son professeur
 * référent ou l'administration (droit vérifié chez Identités, lecture seule). Temps de travail, séances et activités
 * terminées par jour, semaine et mois, comparaison avec la période précédente, examens du parcours et examens blancs, lus
 * dans les projections de Suivi (mêmes données que le « Temps de travail » du suiveur et la fiche du professeur). Le reste
 * de la page (série, cartes, réussite par type d'exercice, progression du parcours) vient des routes existantes.
 */
@Path("/v1/tracking/stats")
@Produces(MediaType.APPLICATION_JSON)
public class StatsResource {
    private static final Logger LOG = Logger.getLogger(StatsResource.class);
    private static final ObjectMapper JSON = new ObjectMapper();

    @Inject ExchangeDirectory directory;
    @Inject IdentityClient identities;
    @Inject AgroalDataSource dataSource;
    @Inject TrackingSync sync;

    @GET
    public LearnerStats read(@QueryParam("learnerId") String learnerIdValue) {
        Caller caller = directory.caller();
        UUID learnerId;
        if (learnerIdValue == null || learnerIdValue.isBlank()) {
            if (!caller.learner()) throw HttpError.badRequest("Indiquez l’élève (learnerId).");
            learnerId = caller.id();
        } else {
            learnerId = FollowerRules.learnerId(learnerIdValue);
            if (!learnerId.equals(caller.id())) {
                if (!caller.staff()) throw HttpError.forbidden("Les statistiques d’un élève sont réservées à son équipe.");
                // Professeur référent ou administration : Identités refuse (403, 404) tout autre compte.
                identities.learner(caller.id(), learnerId);
            } else if (!caller.learner()) {
                throw HttpError.forbidden("Les statistiques sont réservées aux élèves.");
            }
        }
        sync.catchUp();
        OffsetDateTime now = OffsetDateTime.now();
        try (Connection connection = dataSource.getConnection()) {
            return stats(connection, learnerId, now);
        } catch (SQLException error) {
            LOG.errorf("Learner stats read failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("Les statistiques sont temporairement indisponibles.");
        }
    }

    static LearnerStats stats(Connection connection, UUID learnerId, OffsetDateTime now) throws SQLException {
        LocalDate today = StatsRules.day(now);
        List<OffsetDateTime> activity = times(connection,
                "select at from tracking.activity where learner_id = ? and at <= ? order by at", learnerId, now);
        List<OffsetDateTime> sessions = times(connection, """
                select completed_at from tracking.sessions
                where learner_id = ? and not superseded and completed_at is not null and completed_at <= ? order by completed_at
                """, learnerId, now);
        List<String> levels = new ArrayList<>();
        List<JsonNode> results = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select level_code, results::text from tracking.goals where learner_id = ? and results <> '{}'::jsonb
                order by assigned_at nulls first, updated_at
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    levels.add(rows.getString(1));
                    results.add(parse(rows.getString(2)));
                }
            }
        }
        List<MockEvent> mocks = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select type, occurred_at, data::text from tracking.event_log
                where learner_id = ? and type in ('assessment.mock_submitted', 'assessment.mock_graded')
                order by occurred_at desc, sequence desc limit 60
                """)) {
            query.setObject(1, learnerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    mocks.add(new MockEvent(rows.getString(1), rows.getObject(2, OffsetDateTime.class), parse(rows.getString(3))));
                }
            }
        }
        OffsetDateTime synced;
        try (var query = connection.prepareStatement(
                "select max(finished_at) filter (where status = 'succeeded') from tracking.job_runs");
             var rows = query.executeQuery()) {
            rows.next();
            synced = rows.getObject(1, OffsetDateTime.class);
        }
        return new LearnerStats(learnerId, today.toString(), StatsRules.days(activity, sessions, today),
                StatsRules.weeks(activity, sessions, today), StatsRules.months(activity, sessions, today),
                StatsRules.periods(activity, sessions, today), StatsRules.allTime(activity, sessions),
                FollowerRules.competences(results), StatsRules.exams(levels, results), StatsRules.mocks(mocks),
                MessageResource.instant(synced));
    }

    private static List<OffsetDateTime> times(Connection connection, String sql, UUID learnerId, OffsetDateTime now)
            throws SQLException {
        List<OffsetDateTime> times = new ArrayList<>();
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, learnerId);
            query.setObject(2, now);
            try (var rows = query.executeQuery()) {
                while (rows.next()) times.add(rows.getObject(1, OffsetDateTime.class));
            }
        }
        return times;
    }

    private static JsonNode parse(String value) {
        try {
            return value == null ? MissingNode.getInstance() : JSON.readTree(value);
        } catch (java.io.IOException error) {
            return MissingNode.getInstance();
        }
    }

    /**
     * Statistiques servies (contrat EVO-130) : jour de Paris, 35 jours, 12 semaines, 6 mois, périodes comparées, totaux
     * depuis le début, compétences du dernier examen corrigé, examens du parcours, examens blancs, fraîcheur.
     */
    public record LearnerStats(UUID learnerId, String today, List<DayStats> days, List<WeekStats> weeks,
                               List<MonthStats> months, Periods periods, Totals totals,
                               List<FollowerResource.Competence> competences, List<ExamResult> exams,
                               List<MockResult> mocks, String syncedAt) {}
}
