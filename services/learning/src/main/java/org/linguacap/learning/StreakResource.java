package org.linguacap.learning;

import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.learning.StreakRules.Planned;
import org.linguacap.learning.StreakRules.Streak;

/**
 * Série de jours prévus tenus d'affilée (EVO-066, règles dans {@link StreakRules}) :
 * <ul>
 *   <li>{@code GET /v1/learning/streak} : la série de l'élève, avec le palier à fêter (confettis à l'ouverture de
 *   l'espace) ; {@code ?learnerId=} : en lecture seule pour son professeur référent et l'administration (sans
 *   félicitation).</li>
 *   <li>{@code POST /v1/learning/streak/celebrations} : l'élève a vu la félicitation d'un palier ; elle ne revient plus
 *   pour cette série, sur aucun appareil (204, rejouable).</li>
 * </ul>
 * Lecture seule en base (séances), sans appel à un autre service pour l'élève lui-même.
 */
@Path("/v1/learning/streak")
@Produces(MediaType.APPLICATION_JSON)
public class StreakResource {
    private static final Logger LOG = Logger.getLogger(StreakResource.class);

    @Inject Actor actor;
    @Inject LearnerAccess access;
    @Inject AgroalDataSource dataSource;

    @GET
    public Streak streak(@QueryParam("learnerId") String requestedLearnerId) {
        UUID callerId = actor.id();
        UUID learnerId = requestedLearnerId == null ? callerId : LearnerAccess.parse(requestedLearnerId);
        boolean self = learnerId.equals(callerId);
        if (!self) access.viewer(callerId, learnerId);
        try (Connection connection = dataSource.getConnection()) {
            return read(connection, learnerId, OffsetDateTime.now(), self);
        } catch (SQLException error) {
            LOG.errorf("Streak read failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("La série est temporairement indisponible.");
        }
    }

    /** milestone : palier fêté ; startedOn : premier jour de la série (AAAA-MM-JJ), comme reçu dans celebrate. */
    public record Celebrated(Integer milestone, String startedOn) {}

    @POST
    @Path("/celebrations")
    @Consumes(MediaType.APPLICATION_JSON)
    public void celebrated(Celebrated request) {
        UUID learnerId = actor.id();
        if (request == null || request.milestone() == null || !StreakRules.milestone(request.milestone())) {
            throw HttpError.badRequest("Indiquez un palier de la série (3, 7, 14…).");
        }
        LocalDate startedOn;
        try {
            startedOn = LocalDate.parse(request.startedOn() == null ? "" : request.startedOn());
        } catch (DateTimeParseException error) {
            throw HttpError.badRequest("Indiquez le premier jour de la série au format AAAA-MM-JJ.");
        }
        if (startedOn.isAfter(StreakRules.today(OffsetDateTime.now()))) {
            throw HttpError.badRequest("Le premier jour de la série ne peut pas être dans le futur.");
        }
        try (Connection connection = dataSource.getConnection();
             var insert = connection.prepareStatement("""
                     insert into learning.streak_celebrations (learner_id, started_on, milestone) values (?, ?, ?)
                     on conflict do nothing
                     """)) {
            insert.setObject(1, learnerId);
            insert.setObject(2, startedOn);
            insert.setInt(3, request.milestone());
            insert.executeUpdate();
        } catch (SQLException error) {
            LOG.errorf("Streak celebration failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("La série est temporairement indisponible.");
        }
    }

    /** Série d'un élève ; celebrate seulement pour l'élève lui-même (self). */
    static Streak read(Connection connection, UUID learnerId, OffsetDateTime now, boolean self) throws SQLException {
        LocalDate today = StreakRules.today(now);
        List<Planned> sessions = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select scheduled_date, completed_at, superseded_at from learning.sessions
                where learner_id = ? and scheduled_date is not null and scheduled_date <= ?
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, today.plusDays(7));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    sessions.add(new Planned(rows.getObject(1, LocalDate.class), rows.getObject(2, OffsetDateTime.class),
                            rows.getObject(3, OffsetDateTime.class)));
                }
            }
        }
        if (!self) return StreakRules.compute(sessions, now, null);
        SQLException[] failure = new SQLException[1];
        Streak streak = StreakRules.compute(sessions, now, startedOn -> {
            List<Integer> shown = new ArrayList<>();
            try (var query = connection.prepareStatement(
                    "select milestone from learning.streak_celebrations where learner_id = ? and started_on = ?")) {
                query.setObject(1, learnerId);
                query.setObject(2, startedOn);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) shown.add(rows.getInt(1));
                }
            } catch (SQLException error) {
                failure[0] = error;
            }
            return shown;
        });
        if (failure[0] != null) throw failure[0];
        return streak;
    }
}
