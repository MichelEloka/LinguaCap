package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;

/**
 * Demandes de suivi (EVO-023) : l'élève autonome demande un professeur de l'annuaire (une demande à la fois, réponse
 * sous 7 jours) ; le professeur accepte (l'élève devient le sien et son contrat en vigueur lui est soumis par
 * Apprentissage) ou refuse avec un motif ; l'élève annule ; l'administration voit tout et retire une demande. Avant
 * l'acceptation, le professeur ne voit que le résumé de la demande, jamais la fiche de l'élève.
 */
@Path("/v1/teacher-requests")
@Produces(MediaType.APPLICATION_JSON)
public class TeacherRequestResource {
    private static final Logger LOG = Logger.getLogger(TeacherRequestResource.class);

    @Inject Accounts accounts;
    @Inject TeacherRequestStore store;
    @Inject ServiceClient services;
    @Inject CertificateStore certificates;
    @Inject LearnerPaths paths;
    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    /** Élève : ses demandes ; professeur : les demandes reçues (avec le résumé des demandes en attente) ; administration : toutes. */
    @GET
    public Map<String, List<TeacherRequest>> list(@QueryParam("status") String status) {
        Account caller = reader();
        String filter = TeacherRequestRules.checkStatusFilter(status);
        List<TeacherRequest> requests = new ArrayList<>();
        boolean learningUp = true;
        for (TeacherRequestStore.RequestRow row : store.list(caller, filter)) {
            RequestSummary summary = null;
            if (learningUp && caller.is("teacher") && "pending".equals(row.liveStatus())) {
                summary = summary(caller, row.learnerId());
                learningUp = summary != null;
            }
            requests.add(row.view(summary));
        }
        return Map.of("requests", requests);
    }

    /** Demande à un professeur listé : 201 ; 409 (demande en attente, 3 en 30 jours, professeur non listé, élève accompagné). */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(RequestCreation request) {
        Account caller = accounts.current();
        if (!caller.is("learner")) throw HttpError.forbidden("Seul un élève autonome demande un suivi.");
        if (request == null || request.teacherId() == null) throw HttpError.badRequest("Choisissez un professeur.");
        String message = TeacherRequestRules.checkText(request.message(), TeacherRequestRules.MESSAGE_LENGTH,
                "Le message");
        TeacherRequestStore.RequestRow row = store.create(caller, request.teacherId(), message, accounts.requestId());
        return Response.status(Response.Status.CREATED).entity(row.view(null)).build();
    }

    @GET
    @Path("/{id}")
    public TeacherRequest detail(@PathParam("id") UUID id) {
        Account caller = reader();
        TeacherRequestStore.RequestRow row = visible(caller, id);
        boolean summarized = !caller.is("teacher") || "pending".equals(row.liveStatus());
        return row.view(summarized ? summary(caller, row.learnerId()) : null);
    }

    /**
     * Acceptation : l'élève est rattaché, puis Apprentissage soumet son contrat en vigueur au professeur
     * (pending_teacher). Un relais en échec est rejoué par le traitement quotidien (idempotent par demande).
     */
    /**
     * EVO-109 et EVO-110 : un professeur sans certificat vérifié (délai passé) ne prend pas de nouvel élève ; un
     * professeur certifié n'accepte qu'un élève dont le niveau en cours et le niveau visé sont dans ses niveaux
     * enseignables (409 avec le message du certificat). Le parcours de l'élève est lu chez Apprentissage (503 s'il ne
     * répond pas).
     */
    private void checkTeaching(Account caller, UUID id) {
        if (certificates == null) return;
        CertificateRules.Qualification qualification = certificates.qualification(caller.id());
        if (qualification == null || !qualification.teacher()) return;
        if (!qualification.acceptsNewLearners()) throw HttpError.conflict(qualification.newLearnerMessage());
        if (!qualification.restricted()) return;
        TeacherRequestStore.RequestRow request = store.find(id);
        if (!caller.id().equals(request.teacherId())) return;
        LearnerPaths.Levels levels = paths.levels(caller.id(), request.learnerId(), accounts.requestId());
        if (!qualification.teaches(levels.currentLevel()) || !qualification.teaches(levels.targetLevel())) {
            throw HttpError.conflict(qualification.levelMessage());
        }
    }

    @POST
    @Path("/{id}/accept")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherRequest accept(@PathParam("id") UUID id, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = teacher();
        checkTeaching(caller, id);
        TeacherRequestStore.RequestRow row = store.accept(caller, id, accounts.requestId());
        store.handover(caller.id(), new TeacherRequestStore.Handover(row.id(), row.learnerId(), row.teacherId()),
                accounts.requestId());
        return store.find(id).view(null);
    }

    @POST
    @Path("/{id}/decline")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherRequest decline(@PathParam("id") UUID id, Decline decline) {
        Account caller = teacher();
        if (decline == null) throw HttpError.badRequest("Indiquez le motif du refus.");
        String reason = TeacherRequestRules.checkDeclineReason(decline.reason());
        String message = TeacherRequestRules.checkText(decline.message(), TeacherRequestRules.DECLINE_MESSAGE_LENGTH,
                "Le message");
        return store.decline(caller, id, reason, message, accounts.requestId()).view(null);
    }

    @POST
    @Path("/{id}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherRequest cancel(@PathParam("id") UUID id, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.current();
        if (!caller.is("learner")) throw HttpError.forbidden("Seul l’élève annule sa demande.");
        return store.cancel(caller, id, accounts.requestId()).view(null);
    }

    @POST
    @Path("/{id}/withdraw")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherRequest withdraw(@PathParam("id") UUID id, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.ACCOUNTS_EDIT);
        return store.withdraw(caller, id, accounts.requestId()).view(null);
    }

    /** Résumé de l'élève lu chez Apprentissage (niveau, objectif, rythme) ; null s'il est indisponible. */
    private RequestSummary summary(Account caller, UUID learnerId) {
        try {
            ServiceClient.Result result = services.exchange(learningUrl,
                    "/v1/internal/learning/request-summary?learnerId=" + learnerId, "GET", caller.id(), null, "", "",
                    false, accounts.requestId());
            if (result.status() != 200 || result.body() == null || !result.body().isObject()) return null;
            JsonNode body = result.body();
            JsonNode certificate = body.path("targetCertificate");
            return new RequestSummary(text(body, "currentLevel"), text(body, "targetLevel"), text(body, "targetDate"),
                    certificate.isObject() ? certificate : null,
                    body.path("weeklyMinutes").isNumber() ? body.path("weeklyMinutes").asInt() : null);
        } catch (WebApplicationException error) {
            LOG.warnf("Request summary unavailable (HTTP %d)", error.getResponse().getStatus());
            return null;
        }
    }

    private static String text(JsonNode body, String field) {
        JsonNode value = body.path(field);
        return value.isTextual() ? value.asText() : null;
    }

    /** Demande de l'élève, du professeur concerné ou vue par l'administration ; 404 sinon. */
    private TeacherRequestStore.RequestRow visible(Account caller, UUID id) {
        TeacherRequestStore.RequestRow row = store.find(id);
        boolean visible = row != null && (caller.is("admin") || caller.id().equals(row.learnerId())
                || caller.is("teacher") && caller.id().equals(row.teacherId()));
        if (!visible) throw HttpError.notFound("Demande introuvable.");
        return row;
    }

    /** Élève, professeur ou administration ; 403 pour un suiveur ou un membre de l'équipe. */
    private Account reader() {
        Account caller = accounts.current();
        if (!caller.is("learner") && !caller.is("teacher") && !caller.is("admin")) {
            throw HttpError.forbidden("Les demandes de suivi concernent les élèves, les professeurs et l’administration.");
        }
        return caller;
    }

    private Account teacher() {
        Account caller = accounts.current();
        if (!caller.is("teacher")) throw HttpError.forbidden("Seul le professeur répond à une demande de suivi.");
        return caller;
    }

    public record RequestCreation(UUID teacherId, String message) {}

    public record Decline(String reason, String message) {}

    public record Person(UUID id, String displayName, String photoUrl) {}

    /** Résumé de l'élève vu par le professeur avant l'acceptation : jamais sa fiche. */
    public record RequestSummary(String currentLevel, String targetLevel, String targetDate, JsonNode targetCertificate,
                                 Integer weeklyMinutes) {}

    /**
     * status : pending, accepted, declined, cancelled, expired ou withdrawn (une demande en attente échue est
     * expirée dès la lecture) ; summary : servi par GET /teacher-requests/{id} (au professeur tant qu'elle attend),
     * et dans la liste du professeur pour les demandes en attente ; null sinon.
     */
    public record TeacherRequest(UUID id, String status, String languageId, String message, Person learner,
                                 Person teacher, RequestSummary summary, String declineReason, String declineMessage,
                                 String createdAt, String expiresAt, String decidedAt) {}
}
