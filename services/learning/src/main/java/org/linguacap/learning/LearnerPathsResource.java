package org.linguacap.learning;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.learning.PathStore.PathRow;
import org.linguacap.learning.PathStore.StepRow;

/**
 * Routes internes du parcours d'un élève pour Identités (EVO-109 et EVO-110, certificats et professeurs certifiés
 * LinguaKlar) : secret interne, non exposées par la passerelle, sans autre vérification d'accès (Identités a déjà
 * décidé ; l'appelant est l'administrateur qui approuve, jamais l'élève).
 * <ul>
 *   <li>{@code GET /levels} : niveau en cours et niveau visé du parcours ouvert, pour comparer aux niveaux qu'un
 *   professeur certifié peut enseigner ;</li>
 *   <li>{@code POST /close} : l'élève devenu professeur LinguaKlar quitte l'apprentissage, ses parcours ouverts sont
 *   clos (historique gardé).</li>
 * </ul>
 */
@Path("/v1/internal/learning/learners/{learnerId}")
@Produces(MediaType.APPLICATION_JSON)
public class LearnerPathsResource {
    private static final Logger LOG = Logger.getLogger(LearnerPathsResource.class);
    /** Seul motif de clôture connu : l'élève devient professeur (demande approuvée par l'administration). */
    static final String BECAME_TEACHER = "became_teacher";

    @Inject Actor actor;
    @Inject PathStore paths;

    /**
     * { learnerId, currentLevel, targetLevel } : niveau en cours (étape active ; pour un brouillon, premier niveau prévu)
     * et niveau visé du parcours ouvert (brouillon ou actif) ; null et null sans parcours ouvert.
     */
    @GET
    @Path("/levels")
    public Levels levels(@PathParam("learnerId") String learnerId) {
        actor.id();
        UUID id = LearnerAccess.parse(learnerId);
        PathRow path = paths.latest(id);
        if (path == null || !path.open()) return new Levels(id, null, null);
        return new Levels(id, currentLevel(paths.steps(path.id())), path.targetLevel());
    }

    /**
     * Clôture des parcours ouverts : body { reason: "became_teacher" } → { learnerId, closedPaths }. Idempotente :
     * rejouée, closedPaths vaut 0.
     */
    @POST
    @Path("/close")
    @Consumes(MediaType.APPLICATION_JSON)
    public Closed close(@PathParam("learnerId") String learnerId, CloseRequest request) {
        actor.id();
        UUID id = LearnerAccess.parse(learnerId);
        String reason = reason(request);
        int closed = paths.closeOpen(id, reason);
        LOG.infof("Learner paths closed (%s): %d", reason, closed);
        return new Closed(id, closed);
    }

    /** Motif de la clôture : became_teacher, sinon 400. */
    static String reason(CloseRequest request) {
        if (request == null || !BECAME_TEACHER.equals(request.reason())) {
            throw HttpError.badRequest("Indiquez le motif de la clôture : became_teacher.");
        }
        return BECAME_TEACHER;
    }

    /** Niveau de l'étape active ; sans étape active, le premier niveau prévu (rang le plus bas) ; sinon null. */
    static String currentLevel(List<StepRow> steps) {
        String planned = null;
        int plannedRank = Integer.MAX_VALUE;
        for (StepRow step : steps) {
            if ("active".equals(step.status())) return step.levelCode();
            if ("planned".equals(step.status()) && step.rank() < plannedRank) {
                planned = step.levelCode();
                plannedRank = step.rank();
            }
        }
        return planned;
    }

    public record Levels(UUID learnerId, String currentLevel, String targetLevel) {}

    public record CloseRequest(String reason) {}

    public record Closed(UUID learnerId, int closedPaths) {}
}
