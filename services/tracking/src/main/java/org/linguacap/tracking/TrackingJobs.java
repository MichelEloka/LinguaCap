package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.inject.Inject;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Optional;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.Secrets;

/**
 * Traitement périodique du suivi (DEV-080), appelé par Cloud Scheduler avec l'identité de service dédiée. Cloud Run
 * vérifie le jeton OIDC avant l'appel ; le service contrôle en plus que le jeton porte le compte attendu. En recette,
 * le secret interne permet de déclencher le même traitement.
 */
@Path("/v1/internal/tracking/jobs")
@Produces(MediaType.APPLICATION_JSON)
public class TrackingJobs {
    @Context HttpHeaders headers;
    @Inject TrackingSync sync;
    @Inject NotificationFeed feed;
    @Inject ObjectMapper json;
    @Inject LearningGames games;
    @Inject LearningMeetings meetings;
    @Inject AssessmentLive live;

    @ConfigProperty(name = "lingua.internal-secret") Optional<String> secret;
    @ConfigProperty(name = "lingua.cloud-run") boolean cloudRun;
    @ConfigProperty(name = "lingua.scheduler-account") Optional<String> schedulerAccount;

    /** Import des événements, mise à jour des synthèses et contrôle des alertes, puis import des avis. */
    @POST
    @Path("/sync")
    public TrackingSync.Summary runSync() {
        authorize();
        // Lot B (EVO-121) : défis échus clos et rappels 24 h avant, avant l'import (leurs avis partent dans ce passage).
        games.closeDue();
        // EVO-137 : rencontres régulières à venir et rappels (veille, 15 minutes avant), importés comme avis ensuite.
        meetings.remindDue();
        // EVO-143 : le lundi dès 9 h (Paris, rattrapage jusqu'au dimanche), avis aux professeurs dont des élèves n'ont aucune
        // rencontre prévue dans les sept jours ; il part sur l'appareil avec les autres avis de ce passage.
        meetings.weekly(java.time.OffsetDateTime.now());
        // EVO-140 : quiz LinguaKlar du créneau créés et annoncés, invitations importées ensuite par ce passage.
        live.scheduled();
        // EVO-161 : défi LinguaKlar du jour de chaque niveau (dès 16 h 45, Paris), annonces et résultats des défis, avis
        // importés ensuite par ce passage.
        games.daily();
        return sync.sync();
    }

    /**
     * Import des avis (EVO-011) jusqu'au bout des tables de sortie, avec les curseurs propres des avis, puis purge des
     * avis de plus de 90 jours. Rejouable sans doublon ; jobs/sync l'enchaîne aussi.
     */
    @POST
    @Path("/notifications")
    public NotificationFeed.Result notifications() {
        authorize();
        return feed.runJob();
    }

    /** Reconstruction des synthèses à partir du journal des événements. */
    @POST
    @Path("/rebuild")
    public TrackingSync.Summary rebuild() {
        authorize();
        return sync.rebuild();
    }

    private void authorize() {
        if (Secrets.match(secret.orElse(null), headers.getHeaderString(Actor.INTERNAL_SECRET))) return;
        if (cloudRun && schedulerAccount.filter(account -> !account.isBlank()).isPresent()
                && schedulerAccount.get().equals(tokenEmail(headers.getHeaderString(HttpHeaders.AUTHORIZATION)))) {
            return;
        }
        throw HttpError.forbidden("Traitement réservé à la planification du suivi.");
    }

    /** Compte porté par le jeton OIDC que Cloud Run a déjà vérifié avant de transmettre la requête. */
    private String tokenEmail(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) return null;
        String[] parts = authorization.substring(7).split("\\.");
        if (parts.length != 3) return null;
        try {
            JsonNode claims = json.readTree(new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8));
            return claims.path("email_verified").asBoolean(false) ? claims.path("email").asText(null) : null;
        } catch (IllegalArgumentException | java.io.IOException error) {
            return null;
        }
    }
}
