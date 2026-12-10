package org.linguacap.learning;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.learning.ContractStore.ContractRow;
import org.linguacap.learning.ContractStore.Terms;
import org.linguacap.learning.PathStore.PathRow;

/**
 * Relais d'un élève autonome accepté par un professeur (EVO-023, décision Q4 = A, §8.6 du plan) : route interne
 * appelée par Identités après le rattachement (secret interne, non exposée par la passerelle).
 * <p>
 * Sur un parcours en cours, le contrat en vigueur est soumis au nouveau professeur référent : contrat suivant proposé
 * par « system », en attente du professeur, avec les termes en vigueur (certificat compris). Le contrat accepté reste
 * appliqué jusqu'à la décision du professeur (acceptation, refus, contre-proposition : règles existantes). Sans parcours
 * en cours (aucun, brouillon, terminé) : rien, le premier contrat d'un élève accompagné attend déjà le professeur.
 * <p>
 * Idempotent par {@code requestId} : un rejeu renvoie le contrat déjà soumis sans en créer d'autre. Apprentissage ne
 * rappelle pas Identités (pas de dépendance circulaire) : le secret interne fait foi.
 */
@Path("/v1/internal/learning/handover")
@Produces(MediaType.APPLICATION_JSON)
public class HandoverResource {
    private static final Logger LOG = Logger.getLogger(HandoverResource.class);
    static final String SUBMITTED = "submitted";
    static final String ALREADY_SUBMITTED = "already_submitted";
    static final String ALREADY_PENDING = "already_pending";
    static final String NO_ACTIVE_PATH = "no_active_path";

    @Inject Actor actor;
    @Inject PathStore paths;
    @Inject ContractStore contracts;

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Handover handover(HandoverRequest request) {
        actor.id();
        if (request == null || request.learnerId() == null || request.teacherId() == null || request.requestId() == null) {
            throw HttpError.badRequest("Indiquez l’élève, le professeur et la demande de suivi.");
        }
        UUID learnerId = LearnerAccess.parse(request.learnerId());
        UUID teacherId = parse(request.teacherId(), "Identifiant professeur invalide.");
        UUID requestId = parse(request.requestId(), "Identifiant de demande invalide.");

        PathRow latest = paths.latest(learnerId);
        if (latest == null || !"active".equals(latest.status())) {
            // Rejeu d'un relais déjà fait sur un parcours terminé depuis : même réponse que la première fois.
            Handover done = latest == null ? null : previous(latest.id(), requestId, learnerId);
            return done != null ? done
                    : new Handover(requestId, learnerId, latest == null ? null : latest.id(), null, NO_ACTIVE_PATH);
        }
        UUID pathId = latest.id();
        Handover result = paths.transaction("hand over contract", connection -> {
            PathRow path = paths.lock(connection, pathId);
            ContractRow submitted = contracts.byHandover(connection, requestId);
            if (submitted != null) {
                return new Handover(requestId, learnerId, submitted.pathId(), submitted.number(), ALREADY_SUBMITTED);
            }
            if (!"active".equals(path.status())) return new Handover(requestId, learnerId, pathId, null, NO_ACTIVE_PATH);
            ContractRow pending = contracts.pending(connection, pathId);
            ContractRules.Handover effect = ContractRules.handover(pending == null ? null : pending.status());
            if (!effect.submit()) return new Handover(requestId, learnerId, pathId, pending.number(), ALREADY_PENDING);
            if (pending != null && effect.previousPending() != null) {
                contracts.close(connection, pathId, pending.number(), effect.previousPending(), null, null);
            }
            ContractRow accepted = contracts.accepted(connection, pathId);
            Terms terms = accepted != null ? accepted.terms() : termsOf(path, paths.availability(connection, pathId));
            int number = contracts.insert(connection, pathId, ContractRules.PENDING_TEACHER, ContractRules.SYSTEM, null,
                    terms, ContractRules.HANDOVER_NOTE, null, requestId);
            return new Handover(requestId, learnerId, pathId, number, SUBMITTED);
        });
        LOG.infof("Contract handover for a learner: %s (teacher %s)", result.outcome(), teacherId);
        return result;
    }

    /** Contrat déjà soumis pour cette demande sur ce parcours, ou null. */
    private Handover previous(UUID pathId, UUID requestId, UUID learnerId) {
        return contracts.list(pathId).stream().filter(row -> requestId.equals(row.handoverRequestId())).findFirst()
                .map(row -> new Handover(requestId, learnerId, row.pathId(), row.number(), ALREADY_SUBMITTED))
                .orElse(null);
    }

    /** Termes portés par le parcours, quand aucun contrat n'a encore été accepté. */
    static Terms termsOf(PathRow path, java.util.List<Planner.Day> days) {
        return new Terms(path.startLevel(), path.targetLevel(), path.startDate(), path.targetDate(), path.weeklyMinutes(),
                days, path.requiredMinutes(), path.difficulty(), path.targetCertificate(), path.certificateExamDate());
    }

    private static UUID parse(String value, String message) {
        try {
            UUID id = UUID.fromString(value);
            if (id.toString().equalsIgnoreCase(value)) return id;
        } catch (IllegalArgumentException ignored) {
            // Même réponse pour toutes les formes invalides.
        }
        throw HttpError.badRequest(message);
    }

    public record HandoverRequest(String learnerId, String teacherId, String requestId) {}

    /**
     * Effet du relais. outcome : submitted (contrat soumis), already_submitted (rejeu), already_pending (proposition
     * de l'élève déjà en attente du professeur, gardée), no_active_path (rien à soumettre). contractNumber : contrat
     * soumis ou gardé, null sans parcours en cours.
     */
    public record Handover(UUID requestId, UUID learnerId, UUID pathId, Integer contractNumber, String outcome) {}
}
