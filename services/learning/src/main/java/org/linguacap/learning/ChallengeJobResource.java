package org.linguacap.learning;

import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.EntryRow;

/** Clôture des défis échus et rappels, par le traitement de Suivi. */
@Path("/v1/internal/learning/challenges")
@Produces(MediaType.APPLICATION_JSON)
public class ChallengeJobResource {
    private static final Logger LOG = Logger.getLogger(ChallengeJobResource.class);
    static final int BATCH = 200;

    @Inject Actor actor;
    @Inject GameStore store;

    @POST
    @Path("/close-due")
    @Consumes(MediaType.APPLICATION_JSON)
    public GameInternalResource.CloseReport closeDue(com.fasterxml.jackson.databind.JsonNode body) {
        actor.id();
        Instant now = Instant.now();
        int closed = store.transaction("close due challenges", connection -> {
            int count = 0;
            for (ChallengeRow row : GameStore.due(connection, now, BATCH)) {
                GameStore.closeChallenge(connection, row.id(), "closed", now);
                List<EntryRow> entries = GameStore.entries(connection, row.id());
                ChallengeRules.Summary summary = ChallengeRules.summary(entries.stream().map(EntryRow::entry).toList());
                List<UUID> players = new ArrayList<>();
                for (EntryRow entry : entries) {
                    if (ChallengeRules.PLAYED.equals(entry.status()) || ChallengeRules.WON.equals(entry.status())) {
                        if (players.size() < GameInternalResource.MAX_LEARNERS) players.add(entry.learnerId());
                    }
                }
                ObjectNode data = GameStore.JSON.createObjectNode().put("game", row.game())
                        .put("authorId", row.authorId().toString()).put("participants", summary.participants())
                        .put("played", summary.played()).put("beaten", summary.beaten()).put("scopeKind", row.scopeKind())
                        .put("scopeName", row.scopeName());
                if (summary.winnerId() != null) {
                    data.put("winnerId", summary.winnerId().toString()).put("winnerName", summary.winnerName())
                            .put("winnerScore", summary.winnerScore());
                }
                data.set("participantIds", GameStore.ids(players));
                GameStore.emit(connection, "learning.challenge_closed", row.id(), null, data);
                count++;
            }
            return count;
        });
        int reminded = store.transaction("remind challenges", connection -> {
            int count = 0;
            for (ChallengeRow row : GameStore.remindable(connection, now, BATCH)) {
                GameStore.reminded(connection, row.id(), now);
                List<UUID> pending = new ArrayList<>();
                List<UUID> answered = new ArrayList<>();
                for (EntryRow entry : GameStore.entries(connection, row.id())) {
                    (ChallengeRules.PENDING.equals(entry.status()) ? pending : answered).add(entry.learnerId());
                }
                ObjectNode data = GameStore.JSON.createObjectNode().put("game", row.game())
                        .put("authorId", row.authorId().toString()).put("authorName", row.authorName())
                        .put("scopeKind", row.scopeKind()).put("dueAt", row.dueAt().toString());
                if (ChallengeRules.SCHOOL.equals(row.scopeKind())) {
                    if (row.schoolId() != null) data.put("schoolId", row.schoolId().toString());
                    data.set("excludeIds", GameStore.ids(answered.subList(0, Math.min(answered.size(), 2000))));
                } else {
                    if (pending.isEmpty()) continue;
                    data.set("recipientIds", GameStore.ids(pending));
                }
                GameStore.emit(connection, "learning.challenge_reminder", row.id(), null, data);
                count++;
            }
            return count;
        });
        if (closed + reminded > 0) LOG.infof("Challenges closed: %d, reminded: %d", closed, reminded);
        return new GameInternalResource.CloseReport(closed, reminded);
    }
}
