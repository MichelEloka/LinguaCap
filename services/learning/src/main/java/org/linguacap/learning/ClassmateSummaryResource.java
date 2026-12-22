package org.linguacap.learning;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.learning.ClassmateRules.Duel;
import org.linguacap.learning.ClassmateRules.GameBest;
import org.linguacap.learning.ClassmateRules.Tally;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.EntryRow;
import org.linguacap.learning.StreakRules.Streak;

/**
 * Chiffres d'un camarade pour son profil (EVO-151), route interne (secret interne, jamais exposée par la passerelle) :
 * {@code POST /v1/internal/learning/classmates/summary} { viewerId, learnerId } → { learnerId, streak { current, best },
 * games [{ game, best, mine }], challenges { total, won, lost, even, played, open, recent } }. Suivi a déjà vérifié que
 * les deux élèves sont camarades et ne montre que ce que le camarade partage ; ici, seulement des chiffres, lus en base
 * sans appel à un autre service.
 */
@Path("/v1/internal/learning/classmates/summary")
@Produces(MediaType.APPLICATION_JSON)
public class ClassmateSummaryResource {
    @Inject Actor actor;
    @Inject GameStore store;

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Summary summary(SummaryRequest request) {
        actor.id();
        if (request == null) throw HttpError.badRequest("Indiquez viewerId et learnerId.");
        UUID viewer = ChallengeRules.uuid(request.viewerId());
        UUID learner = ChallengeRules.uuid(request.learnerId());
        if (viewer == null || learner == null) throw HttpError.badRequest("Identifiant d’élève invalide.");
        Instant now = Instant.now();
        return store.read("read classmate summary", connection -> {
            Streak streak = StreakResource.read(connection, learner, OffsetDateTime.now(), false);
            List<GameBest> games = ClassmateRules.bests(GameStore.bests(connection, learner, "all", GameRules.ALL_TIME),
                    viewer.equals(learner) ? java.util.Map.of()
                            : GameStore.bests(connection, viewer, "all", GameRules.ALL_TIME));
            List<Duel> duels = new ArrayList<>();
            if (!viewer.equals(learner)) {
                for (ChallengeRow row : GameStore.between(connection, viewer, learner, ClassmateRules.READ_LIMIT)) {
                    EntryRow entry = GameStore.entry(connection, row.id(), row.scopeId(), false);
                    duels.add(ClassmateRules.duel(row, entry, viewer, now));
                }
            }
            return new Summary(learner, new StreakView(streak.current(), streak.best()), games,
                    ClassmateRules.tally(duels));
        });
    }

    public record SummaryRequest(String viewerId, String learnerId) {}

    public record StreakView(int current, int best) {}

    public record Summary(UUID learnerId, StreakView streak, List<GameBest> games, Tally challenges) {}
}
