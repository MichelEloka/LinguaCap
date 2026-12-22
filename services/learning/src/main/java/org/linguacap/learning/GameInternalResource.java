package org.linguacap.learning;

import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.EntryRow;

/**
 * Routes internes des jeux (EVO-121), secret interne, jamais exposées par la passerelle :
 * <ul>
 *   <li>{@code POST /v1/internal/learning/game-bests} { learnerIds (500 au plus), game, period, periodStart? } →
 *   [{ learnerId, score, durationMs, achievedAt }] : records d'un lot d'élèves (classements de Suivi, qui décide qui
 *   voit quoi) ;</li>
 *   <li>{@code POST /v1/internal/learning/challenges/close-due} → { closed, reminded } : défis échus clos (participations
 *   en attente échues, bilan et gagnant), rappels 24 heures avant l'échéance ; appelée par le traitement de 15 minutes
 *   de Suivi.</li>
 * </ul>
 */
@Path("/v1/internal/learning/game-bests")
@Produces(MediaType.APPLICATION_JSON)
public class GameInternalResource {
    static final int MAX_LEARNERS = 500;

    @Inject Actor actor;
    @Inject GameStore store;

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public List<LearnerBest> bests(BestsRequest request) {
        actor.id();
        if (request == null || request.learnerIds() == null) throw HttpError.badRequest("Indiquez learnerIds.");
        if (request.learnerIds().size() > MAX_LEARNERS) throw HttpError.badRequest("500 élèves au plus par demande.");
        String game = GameRules.game(request.game());
        String period = GameRules.period(request.period());
        LocalDate start;
        try {
            start = request.periodStart() == null || request.periodStart().isBlank()
                    ? GameRules.periodStart(period, Instant.now()) : LocalDate.parse(request.periodStart());
        } catch (java.time.format.DateTimeParseException error) {
            throw HttpError.badRequest("periodStart : une date AAAA-MM-JJ.");
        }
        Set<UUID> ids = new LinkedHashSet<>();
        for (String value : request.learnerIds()) {
            UUID id = ChallengeRules.uuid(value);
            if (id == null) throw HttpError.badRequest("Identifiant d’élève invalide.");
            ids.add(id);
        }
        LocalDate from = start;
        return store.read("read game bests", connection -> GameStore.bestsOf(connection, ids, game, period, from)).stream()
                .map(best -> new LearnerBest(best.learnerId(), best.score(), best.durationMs(), best.achievedAt().toString()))
                .toList();
    }

    public record BestsRequest(List<String> learnerIds, String game, String period, String periodStart) {}

    public record LearnerBest(UUID learnerId, int score, int durationMs, String achievedAt) {}

    public record CloseReport(int closed, int reminded) {}
}
