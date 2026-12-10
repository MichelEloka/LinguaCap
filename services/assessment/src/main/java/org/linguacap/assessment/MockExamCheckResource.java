package org.linguacap.assessment;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Vérification d'une tentative d'examen blanc pour Apprentissage (EVO-021, §6.5 du plan ; route interne non exposée par
 * la passerelle) : l'élément « examen blanc » d'une séance est fait quand sa tentative est remise (submitted) ou
 * corrigée (graded). Réponse sans contenu : {learnerId, levelCode, family, status}. 404 pour une tentative inconnue ou
 * d'un autre élève (learnerId donné).
 */
@Path("/v1/internal/assessments/mock-exams")
@Produces(MediaType.APPLICATION_JSON)
public class MockExamCheckResource {
    private static final Logger LOG = Logger.getLogger(MockExamCheckResource.class);

    @Inject Actor actor;
    @Inject MockStore store;
    @Inject ObjectMapper mapper;
    @Inject ServiceClient services;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    @GET
    @Path("/{id}/check")
    public MockCheck check(@PathParam("id") UUID id, @QueryParam("learnerId") UUID learnerId) {
        UUID callerId = actor.id();
        MockStore.Attempt attempt = store.find(id);
        if (learnerId != null && !learnerId.equals(attempt.learnerId())) throw HttpError.notFound("Examen blanc introuvable.");
        try {
            // Une tentative dont la dernière épreuve s'est fermée sans retour de l'élève se remet à la lecture.
            attempt = MockExamResource.refreshed(store, mapper, services, identityUrl, attempt, callerId);
        } catch (WebApplicationException unavailable) {
            LOG.warn("Mock attempt not refreshed during an internal check");
        }
        return new MockCheck(attempt.learnerId(), attempt.levelCode(), attempt.family(), attempt.status());
    }

    /** status : in_progress, submitted, graded ou abandoned. */
    public record MockCheck(UUID learnerId, String levelCode, String family, String status) {}
}
