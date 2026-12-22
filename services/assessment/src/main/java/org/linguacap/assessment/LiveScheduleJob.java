package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;

/**
 * Calendrier des quiz « LinguaKlar » (EVO-140), par le traitement de 15 minutes de Suivi (secret interne, non exposé par
 * la passerelle) : {@code POST /v1/internal/assessments/live/scheduled} → { slot, created, announced, skipped }. De
 * 18 h 45 à 19 h 20 (Paris) un lundi, un mercredi ou un vendredi : un quiz par niveau dont un cours est publié, créé s'il
 * manque (rejouable sans doublon, rattrapage d'un passage manqué) ; à chaque passage : annonces dues (salle ouverte 15
 * minutes avant, événement assessment.live_level_opened dont Suivi fait les invitations du même passage).
 */
@Path("/v1/internal/assessments/live")
@Produces(MediaType.APPLICATION_JSON)
public class LiveScheduleJob {
    private static final Logger LOG = Logger.getLogger(LiveScheduleJob.class);

    @Inject Actor actor;
    @Inject LiveCircles circles;
    @Inject LiveQuestions questions;
    @Inject LiveLinguaKlarStore quizzes;

    @POST
    @Path("/scheduled")
    @Consumes(MediaType.APPLICATION_JSON)
    public Report scheduled(JsonNode ignored) {
        UUID system = actor.id();
        OffsetDateTime now = LiveGameResource.now();
        OffsetDateTime slot = LiveSchedule.dueSlot(now);
        List<String> created = new ArrayList<>();
        List<String> skipped = new ArrayList<>();
        if (slot != null) {
            Map<String, UUID> levels;
            try {
                levels = circles.publishedLevels(system);
            } catch (WebApplicationException unavailable) {
                LOG.warnf("LinguaKlar quizzes skipped: catalogue unavailable (HTTP %d)", unavailable.getResponse().getStatus());
                levels = Map.of();
            }
            for (Map.Entry<String, UUID> level : levels.entrySet()) {
                if (quizzes.slotTaken(level.getKey(), slot)) continue;
                try {
                    quizzes.ensureSlot(level.getKey(), slot, questions.generate(system, level.getKey(), level.getValue(),
                            LiveSchedule.QUESTIONS, LiveSchedule.SECONDS), now);
                    created.add(level.getKey());
                } catch (WebApplicationException refused) {
                    // Cours sans assez de contenu, Catalogue indisponible : ce niveau attend le passage suivant.
                    skipped.add(level.getKey());
                }
            }
        }
        int announced = quizzes.announceDue(now);
        if (!created.isEmpty() || announced > 0 || !skipped.isEmpty()) {
            LOG.infof("LinguaKlar quizzes created: %s, announced: %d, skipped: %s", created, announced, skipped);
        }
        return new Report(slot == null ? null : slot.toString(), created, announced, skipped);
    }

    public record Report(String slot, List<String> created, int announced, List<String> skipped) {}
}
