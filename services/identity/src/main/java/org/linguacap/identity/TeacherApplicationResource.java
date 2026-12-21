package org.linguacap.identity;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.common.HttpError;

/**
 * « Devenir professeur » (EVO-111) : l'élève majeur titulaire d'un certificat LinguaKarl B1 ou plus dépose sa demande
 * (motivation, langues enseignées, majorité déclarée) ; l'administration (droit signups.decide) l'approuve ou la refuse
 * avec motif, avec les demandes d'inscription. Voir {@link TeacherApplicationStore} pour les effets de l'approbation.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class TeacherApplicationResource {
    @Inject Accounts accounts;
    @Inject TeacherApplicationStore applications;
    @Inject LearnerPaths paths;

    @ConfigProperty(name = "lingua.languages.open", defaultValue = "de")
    String openLanguages;

    /**
     * Demande de l'élève : { motivation, languages, adult: true } → { status: pending, submittedAt, … }. 403 pour un
     * autre rôle ou un élève de moins de 15 ans, 409 sans certificat LinguaKarl B1 ou plus valide, ou avec une demande
     * déjà à l'étude, 400 sans majorité déclarée, sans motivation ou sans langue ouverte.
     */
    @POST
    @Path("/me/teacher-application")
    @Consumes(MediaType.APPLICATION_JSON)
    public MyApplication submit(ApplicationRequest request) {
        Account caller = accounts.current();
        TeacherApplicationStore.Application application = applications.submit(caller,
                request == null ? null : request.motivation(), request == null ? null : request.languages(),
                request == null ? null : request.adult(), AccountRules.openLanguages(openLanguages),
                accounts.requestId());
        // Demande à l'étude : une autre ne peut pas être déposée (eligible faux, comme à la lecture).
        return application.mine(false);
    }

    /**
     * Dernière demande du compte : status none (aucune demande), pending, approved ou refused (refusalReason) ;
     * eligible : élève titulaire d'un certificat LinguaKarl B1 ou plus valide, sans demande à l'étude.
     */
    @GET
    @Path("/me/teacher-application")
    public MyApplication mine() {
        Account caller = accounts.current();
        TeacherApplicationStore.Application latest = applications.latest(caller.id());
        TeacherApplicationStore.Best best = caller.is("learner") ? applications.bestLinguakarl(caller.id()) : null;
        boolean eligible = caller.is("learner") && !caller.under15() && best != null
                && CertificateRules.TEACHING_LEVELS.contains(best.levelCode())
                && (latest == null || !"pending".equals(latest.status()));
        if (latest == null) {
            return new MyApplication(null, "none", best == null ? null : best.levelCode(), null, null, List.of(), null,
                    null, null, eligible);
        }
        return latest.mine(eligible);
    }

    // ---- Administration (droit signups.decide) ----

    @GET
    @Path("/admin/teacher-applications")
    public Map<String, List<AdminApplication>> list(@QueryParam("status") String status) {
        decider();
        String filter = status == null || status.isBlank() ? "pending" : status;
        if (!"all".equals(filter) && !TeacherApplicationStore.STATUSES.contains(filter)) {
            throw HttpError.badRequest("Filtre inconnu : pending, approved, refused ou all.");
        }
        return Map.of("applications", applications.list(filter).stream().map(TeacherApplicationStore.Application::admin)
                .toList());
    }

    /**
     * Approbation : le compte devient professeur, ses parcours d'élève sont clos chez Apprentissage (rejoué par le
     * traitement quotidien si Apprentissage ne répond pas).
     */
    @POST
    @Path("/admin/teacher-applications/{id}/approve")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminApplication approve(@PathParam("id") UUID id, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = decider();
        TeacherApplicationStore.Application approved = applications.approve(id, caller.id(), accounts.requestId());
        if (paths.close(caller.id(), approved.userId(), accounts.requestId())) applications.pathsClosed(id);
        return applications.find(id).admin();
    }

    @POST
    @Path("/admin/teacher-applications/{id}/refuse")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminApplication refuse(@PathParam("id") UUID id, IdentityCheckResource.Refusal refusal) {
        Account caller = decider();
        String reason = CertificateRules.reason(refusal == null ? null : refusal.reason(), "Indiquez le motif du refus.");
        return applications.refuse(id, caller.id(), reason, accounts.requestId()).admin();
    }

    private Account decider() {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.SIGNUPS_DECIDE);
        return caller;
    }

    // ---- Formes ----

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ApplicationRequest(String motivation, List<String> languages, Boolean adult) {}

    /**
     * Demande vue par son auteur : status none, pending, approved ou refused ; levelCode et certificateCode : certificat
     * LinguaKarl qui la fonde ; eligible : une demande peut être déposée maintenant.
     */
    public record MyApplication(UUID id, String status, String levelCode, String certificateCode, String motivation,
                                List<String> languages, String submittedAt, String decidedAt, String refusalReason,
                                boolean eligible) {}

    public record ApplicantUser(UUID id, String displayName, String role, String email, String photoUrl) {}

    /** Demande vue par l'administration ; decidedByName : jamais le supra administrateur (« L’équipe LinguaKarl »). */
    public record AdminApplication(UUID id, ApplicantUser user, String motivation, List<String> languages,
                                   String levelCode, String certificateCode, String status, String submittedAt,
                                   String decidedAt, String decidedByName, String refusalReason) {}
}
