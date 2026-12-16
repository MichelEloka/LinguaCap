package org.linguacap.identity;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.identity.AdminUserResource.AdminUserDetail;

/**
 * Inscription publique validée par l'administration (EVO-016). {@code enable_signup} reste fermé dans Supabase : la
 * demande publique, protégée par Turnstile et par des débits, crée une invitation « inscription » dont le lien
 * vérifie l'adresse et fait choisir le mot de passe ; le compte reste « en attente » jusqu'à la décision.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class SignupResource {
    private static final Logger LOG = Logger.getLogger(SignupResource.class);

    @Inject Actor actor;
    @Inject Accounts accounts;
    @Inject SignupStore store;
    @Inject IdentityStore identities;
    @Inject Turnstile turnstile;
    @Inject SupabaseInvites supabase;
    @Inject Mailer mailer;
    @Inject Erasure erasure;
    @Inject ObjectMapper json;

    @ConfigProperty(name = "lingua.signup.open", defaultValue = "false") boolean open;
    @ConfigProperty(name = "lingua.terms.version", defaultValue = "2026-12") String termsVersion;
    @ConfigProperty(name = "lingua.languages.open", defaultValue = "de") String openLanguages;

    /**
     * Demande publique, sans session (relayée par la passerelle avec son secret, aucun paramètre). Réponse toujours
     * identique (202), que l'adresse soit connue ou non : une adresse déjà utilisée ne reçoit rien. 400 champ
     * invalide ; 403 vérification anti-robot refusée ; 409 inscriptions fermées (SIGNUP_OPEN), rôle fermé par
     * l'administration (EVO-092, avant la vérification anti-robot) ou plafond global ; 503 vérification ou envoi
     * indisponible.
     */
    @POST
    @Path("/public/signup")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response signup(JsonNode payload) {
        actor.id();
        if (!open) throw HttpError.conflict("Les inscriptions ouvriront bientôt.");
        try {
            if (payload != null && json.writeValueAsBytes(payload).length > SignupRules.MAX_BODY_BYTES) {
                throw HttpError.badRequest("La demande est trop volumineuse.");
            }
        } catch (JsonProcessingException error) {
            throw HttpError.badRequest("La demande doit être un objet JSON.");
        }
        SignupRules.SignupForm form = SignupRules.check(payload, AccountRules.openLanguages(openLanguages), termsVersion);
        if (!identities.signupSettings().open(form.role())) throw HttpError.conflict(SignupSettings.closedMessage(form.role()));
        if (store.recentGlobal() >= SignupRules.GLOBAL_PER_HOUR) {
            throw HttpError.conflict("Trop de demandes, réessayez plus tard.");
        }
        turnstile.verify(form.captchaToken());
        supabase.requireConfigured();
        String requestId = actor.requestId();
        SignupStore.Prepared prepared = store.prepare(form, requestId);
        if (prepared != null) deliver(prepared, requestId);
        return Response.accepted(Map.of("message", SignupRules.ACCEPTED_MESSAGE)).build();
    }

    private void deliver(SignupStore.Prepared prepared, String requestId) {
        UUID userId;
        try {
            userId = supabase.sendSignup(prepared.email(), prepared.displayName(), prepared.knownUserId());
        } catch (WebApplicationException error) {
            store.abandon(prepared);
            if (error.getResponse().getStatus() == 409) throw HttpError.conflict("Trop de demandes, réessayez plus tard.");
            throw HttpError.unavailable("L’envoi de l’e-mail de confirmation n’a pas abouti : réessayez dans un instant.");
        }
        if (userId == null) {
            // Adresse déjà connue de Supabase Auth : même réponse, aucun envoi.
            store.abandon(prepared);
            LOG.info("Public signup ignored without delivery (auth_account)");
            return;
        }
        try {
            store.delivered(prepared, userId, requestId);
        } catch (WebApplicationException error) {
            store.abandon(prepared);
            throw HttpError.unavailable("L’envoi de l’e-mail de confirmation n’a pas abouti : réessayez dans un instant.");
        }
    }

    /** Demandes d'inscription : ouvertes par défaut (adresse non vérifiée, puis à examiner) ; ?status= pour un statut. */
    @GET
    @Path("/admin/signups")
    public Map<String, List<SignupSummary>> list(@QueryParam("status") String status) {
        accounts.requireAdmin();
        if (status != null && !SignupRules.STATUSES.contains(status)) {
            throw HttpError.badRequest("Statut inconnu : email_pending, awaiting_approval, approved, rejected, expired "
                    + "ou withdrawn.");
        }
        return Map.of("signups", store.list(status));
    }

    @GET
    @Path("/admin/signups/{id}")
    public SignupDetail detail(@PathParam("id") UUID id) {
        accounts.requireAdmin();
        return store.detail(id);
    }

    /**
     * Valide une demande vérifiée : élève autonome par défaut, ou rattaché au professeur teacherId ; note : motif
     * interne facultatif. Courriel « inscription validée ».
     */
    @POST
    @Path("/admin/signups/{id}/approve")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail approve(@PathParam("id") UUID id, Approval approval) {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.SIGNUPS_DECIDE);
        Approval request = approval == null ? new Approval(null, null) : approval;
        SignupStore.Decision decision = store.approve(caller.id(), id, request.teacherId(), request.note(),
                accounts.requestId());
        mailer.send(Mailer.Kind.SIGNUP_APPROVED, decision.userId(), decision.email(),
                Map.of("role", decision.role()), true);
        return identities.user(decision.userId());
    }

    /**
     * Refuse une demande vérifiée : note (motif interne, requis), message facultatif repris dans le courriel
     * « inscription refusée ». Le compte est effacé aussitôt (profil, compte Supabase, demande).
     */
    @POST
    @Path("/admin/signups/{id}/reject")
    @Consumes(MediaType.APPLICATION_JSON)
    public SignupDetail reject(@PathParam("id") UUID id, Refusal refusal) {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.SIGNUPS_DECIDE);
        if (refusal == null) throw HttpError.badRequest("Indiquez le motif du refus (interne).");
        String message = SignupRules.checkApplicantMessage(refusal.message());
        SignupStore.Rejection rejection = store.reject(caller.id(), id, refusal.note(), accounts.requestId());
        mailer.send(Mailer.Kind.SIGNUP_REJECTED, rejection.userId(), rejection.email(),
                message == null ? Map.of() : Map.of("message", message), true);
        erasure.run(rejection.deletionId());
        return rejection.detail();
    }

    public record Approval(UUID teacherId, String note) {}

    public record Refusal(String note, String message) {}

    /**
     * Demande vue dans la liste. status : email_pending (adresse non vérifiée), awaiting_approval, approved, rejected,
     * expired ou withdrawn ; overdue : vérifiée et en attente depuis plus de 14 jours.
     */
    public record SignupSummary(UUID id, String displayName, String email, String role, String languageId,
                                List<String> languages, String status, boolean emailVerified, String createdAt,
                                String emailVerifiedAt, String decidedAt, boolean overdue) {}

    /** Administrateur qui a décidé (nom « Compte supprimé » s'il a depuis été effacé). */
    public record DecidedBy(UUID id, String name) {}

    /** Détail : présentation et lien du professeur, versions des textes acceptées, décision (decidedBy ou null). */
    public record SignupDetail(UUID id, String displayName, String email, String role, String languageId,
                               List<String> languages, String status, boolean emailVerified, String createdAt,
                               String emailVerifiedAt, String decidedAt, boolean overdue, String motivation, String link,
                               String termsVersion, String privacyVersion, String acceptedAt, UUID userId,
                               DecidedBy decidedBy, String decisionNote) {
        SignupSummary summary() {
            return new SignupSummary(id, displayName, email, role, languageId, languages, status, emailVerified,
                    createdAt, emailVerifiedAt, decidedAt, overdue);
        }
    }
}
