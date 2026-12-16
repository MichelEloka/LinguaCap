package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;

/**
 * Réglage par élève « Productions d'entraînement en auto-évaluation » (décision Q8, reprise de la Q17 de P2) : actif,
 * les productions de l'espace exercices et des examens blancs de l'élève n'entrent plus dans la file « Corrections » ;
 * l'élève remplit la grille (enregistrée pour un examen blanc : « estimation personnelle »). Les productions déjà dans
 * la file y restent. Lecture : l'élève, son professeur référent, les professeurs de son école (EVO-098), son correcteur
 * désigné, l'administration. Écriture : le référent ; le correcteur désigné d'un élève autonome (sans référent) ;
 * l'administration. Un professeur de l'école qui n'est pas le référent ne pose pas ce réglage : il décide qui corrige
 * l'élève (le régime de ses productions), pas une correction ; c'est une décision du référent (plan écoles, §2).
 * Droits lus chez Identités (comme ReviewQueueResource) ; un suiveur n'est jamais du personnel (403).
 */
@Path("/v1/assessments/grading-settings")
@Produces(MediaType.APPLICATION_JSON)
public class GradingSettingsResource {
    @Inject Actor actor;
    @Inject ServiceClient services;
    @Inject IdentityClient identities;
    @Inject MockStore store;

    @ConfigProperty(name = "lingua.services.identity") String identityUrl;

    @GET
    @Path("/{learnerId}")
    public GradingSettings read(@PathParam("learnerId") UUID learnerId) {
        UUID callerId = actor.id();
        if (!callerId.equals(learnerId)) {
            JsonNode right = right(callerId, learnerId);
            boolean assigned = callerId.toString().equals(right.path("teacherId").asText())
                    || callerId.toString().equals(right.path("reviewerId").asText());
            if (!assigned && !right.path("canGrade").asBoolean()) {
                throw HttpError.forbidden("Seuls l’élève, ses professeurs, son correcteur désigné et"
                        + " l’administration voient ce réglage.");
            }
        }
        return view(learnerId, store.setting(learnerId));
    }

    @PUT
    @Path("/{learnerId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public GradingSettings write(@PathParam("learnerId") UUID learnerId, GradingSettingsRequest request) {
        UUID callerId = actor.id();
        if (request == null || request.selfAssessPractice() == null) {
            throw HttpError.badRequest("Indiquez si les productions d’entraînement sont auto-évaluées.");
        }
        if (callerId.equals(learnerId)) throw HttpError.forbidden("Votre professeur ou votre correcteur règle l’auto-évaluation.");
        JsonNode right = right(callerId, learnerId);
        boolean admin = "admin".equals(identities.current(callerId).path("role").asText());
        if (ReviewQueueResource.grader(callerId, admin, right) == ReviewQueueResource.Grader.SCHOOL_TEACHER) {
            throw HttpError.forbidden("Seul le professeur référent de l’élève règle son auto-évaluation.");
        }
        String role = setterRole(callerId, admin, right);
        if (role == null) {
            throw HttpError.forbidden("Seuls le professeur référent, le correcteur désigné d’un élève autonome et"
                    + " l’administration règlent l’auto-évaluation.");
        }
        return view(learnerId, store.saveSetting(learnerId, request.selfAssessPractice(), callerId, role));
    }

    /**
     * Qui peut poser le réglage : le référent (teacher) ; le correcteur désigné habilité d'un élève sans référent
     * (reviewer) ; l'administration (admin) ; null sinon, et pour un professeur de l'école de l'élève qui n'est pas son
     * référent (EVO-098 : Identités lui donne canGrade, ce qui ne suffit plus à désigner l'administration).
     */
    static String setterRole(UUID callerId, boolean admin, JsonNode right) {
        ReviewQueueResource.Grader grader = ReviewQueueResource.grader(callerId, admin, right);
        if (grader == null) return null;
        return switch (grader) {
            case REFERENT -> "teacher";
            case REVIEWER -> right.hasNonNull("teacherId") ? null : "reviewer";
            case ADMIN -> "admin";
            case SCHOOL_TEACHER -> null;
        };
    }

    private JsonNode right(UUID callerId, UUID learnerId) {
        JsonNode right = ReviewQueueResource.rights(services, identityUrl, callerId, List.of(learnerId)).get(learnerId);
        if (right == null) throw HttpError.notFound("Élève introuvable.");
        return right;
    }

    private static GradingSettings view(UUID learnerId, MockStore.Setting setting) {
        if (setting == null) return new GradingSettings(learnerId, false, null, null);
        return new GradingSettings(learnerId, setting.selfAssess(), setting.setByRole(), setting.setAt().toString());
    }

    public record GradingSettingsRequest(Boolean selfAssessPractice) {}

    /** Réglage servi (GradingSettings du contrat 1.16.0) : setByRole et setAt null tant qu'il n'a jamais été posé. */
    public record GradingSettings(UUID learnerId, boolean selfAssessPractice, String setByRole, String setAt) {}
}
