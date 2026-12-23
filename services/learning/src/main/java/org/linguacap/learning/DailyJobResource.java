package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.Instant;
import org.linguacap.common.Actor;

/**
 * Calendrier du défi LinguaKlar du jour (EVO-161), par le traitement de 15 minutes de Suivi (secret interne, non exposé
 * par la passerelle) : défi du jour de chaque niveau publié dès 16 h 45 (Paris), annonces échues, résultats des défis
 * fermés, purge. Rejouable : rien n'est créé ni annoncé deux fois.
 */
@Path("/v1/internal/learning/daily-challenges")
@Produces(MediaType.APPLICATION_JSON)
public class DailyJobResource {
    @Inject Actor actor;
    @Inject DailyService daily;

    @POST
    @Path("/scheduled")
    @Consumes(MediaType.APPLICATION_JSON)
    public DailyService.JobReport scheduled(JsonNode body) {
        return daily.job(actor.id(), Instant.now());
    }
}
