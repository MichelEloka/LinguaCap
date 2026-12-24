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
import java.util.ArrayList;
import java.util.Comparator;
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
    @Inject SchoolStore schools;
    @Inject InvitationReviewStore reviews;

    @ConfigProperty(name = "lingua.signup.open", defaultValue = "false") boolean open;
    @ConfigProperty(name = "lingua.terms.version", defaultValue = "2026-12-26") String termsVersion;
    @ConfigProperty(name = "lingua.languages.open", defaultValue = "de") String openLanguages;

    /**
     * Demande publique, sans session (relayée par la passerelle avec son secret, aucun paramètre). Réponse toujours
     * identique (202), que l'adresse soit connue ou non : une adresse déjà utilisée ne reçoit rien. 400 champ
     * invalide ; 403 vérification anti-robot refusée ; 409 inscriptions fermées (SIGNUP_OPEN), rôle fermé par
     * l'administration (EVO-092, avant la vérification anti-robot) ou plafond global ; 503 vérification ou envoi
     * indisponible. Intention d'école facultative (school, EVO-098) : contrôlée ici (400, 409 : nom pris, école
     * supprimée ou suspendue, code inconnu), gardée sur la demande et appliquée à l'ouverture du compte.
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
        if (form.school() != null) form = form.withSchool(schools.checkIntent(form.school()));
        if (store.recentGlobal() >= SignupRules.GLOBAL_PER_HOUR) {
            throw HttpError.conflict("Trop de demandes, réessayez plus tard.");
        }
        turnstile.verify(form.captchaToken());
        supabase.requireConfigured();
        String requestId = actor.requestId();
        boolean immediate = identities.signupSettings().immediateAccess();
        SignupStore.Outcome outcome = store.prepare(form, requestId);
        if (outcome instanceof SignupStore.Prepared prepared) deliver(prepared, immediate, requestId);
        else if (outcome instanceof SignupStore.KnownAccount known) remind(known);
        else if (outcome instanceof SignupStore.PendingLink link) sendAgain(link, immediate, requestId);
        return Response.accepted(Map.of("message", SignupRules.ACCEPTED_MESSAGE)).build();
    }

    /**
     * L'adresse a déjà un compte (EVO-094) : rappel « vous avez déjà un compte » au lieu du silence, un par jour au
     * plus. Un échec d'envoi ne change pas la réponse.
     */
    private void remind(SignupStore.KnownAccount known) {
        mailer.send(Mailer.Kind.SIGNUP_KNOWN_ACCOUNT, known.userId(), known.email(), Map.of(), true);
    }

    /**
     * Lien encore valable pour cette adresse (EVO-094) : renvoyé au lieu du silence. Un échec (limite d'envoi,
     * Supabase indisponible, lien lié à un autre compte) est journalisé sans changer la réponse.
     */
    private void sendAgain(SignupStore.PendingLink link, boolean immediate, String requestId) {
        try {
            UUID userId = supabase.sendAgain(link.email(), link.displayName(), link.knownUserId(), link.signup(), immediate);
            if (userId != null) store.resent(link, userId, requestId);
            else LOG.info("Pending link not sent again (auth_account)");
        } catch (WebApplicationException error) {
            LOG.infof("Pending link not sent again (HTTP %d)", error.getResponse().getStatus());
        }
    }

    /**
     * Inscription terminée par une session reconnue (EVO-097, première connexion avec Google) : la passerelle relaie
     * l'identifiant et l'adresse vérifiée de la session, sans exiger de compte LinguaKlar. Mêmes règles que la demande
     * publique (rôle ouvert, langues, 15 ans ou plus, textes en vigueur), sans adresse ni anti-robot. Le compte est
     * créé en attente de validation, ou ouvert aussitôt avec l'accès immédiat (EVO-095). 204 : l'interface relit
     * ensuite le profil (GET /me). 400 champ invalide ; 403 adresse non vérifiée ; 409 inscriptions fermées, compte
     * existant ou plafonds.
     */
    @POST
    @Path("/signup/completion")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response complete(JsonNode payload) {
        UUID userId = actor.id();
        if (!open) throw HttpError.conflict("Les inscriptions ouvriront bientôt.");
        if (!actor.emailVerified()) {
            throw HttpError.forbidden("L’adresse de cette session n’est pas vérifiée : reconnectez-vous.");
        }
        try {
            if (payload != null && json.writeValueAsBytes(payload).length > SignupRules.MAX_BODY_BYTES) {
                throw HttpError.badRequest("La demande est trop volumineuse.");
            }
        } catch (JsonProcessingException error) {
            throw HttpError.badRequest("La demande doit être un objet JSON.");
        }
        SignupRules.SignupForm form = SignupRules.checkCompletion(payload, actor.email(),
                AccountRules.openLanguages(openLanguages), termsVersion);
        SignupSettings settings = identities.signupSettings();
        if (!settings.open(form.role())) throw HttpError.conflict(SignupSettings.closedMessage(form.role()));
        if (form.school() != null) form = form.withSchool(schools.checkIntent(form.school()));
        if (store.recentGlobal() >= SignupRules.GLOBAL_PER_HOUR) {
            throw HttpError.conflict("Trop de demandes, réessayez plus tard.");
        }
        store.complete(userId, form, settings.immediateAccess(), actor.requestId());
        return Response.noContent().build();
    }

    private void deliver(SignupStore.Prepared prepared, boolean immediate, String requestId) {
        UUID userId;
        try {
            userId = supabase.sendSignup(prepared.email(), prepared.displayName(), prepared.knownUserId(), immediate);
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
        // EVO-134 : comptes invités en attente de validation, dans la même file que les inscriptions.
        List<SignupSummary> signups = new ArrayList<>(store.list(status));
        if (reviews != null) signups.addAll(reviews.list(status));
        signups.sort(Comparator.comparing((SignupSummary item) -> "awaiting_approval".equals(item.status()) ? 0 : 1)
                .thenComparing(SignupSummary::createdAt, Comparator.nullsLast(String::compareTo)));
        return Map.of("signups", signups);
    }

    @GET
    @Path("/admin/signups/{id}")
    public SignupDetail detail(@PathParam("id") UUID id) {
        accounts.requireAdmin();
        SignupDetail review = review(id);
        return review != null ? review : store.detail(id);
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
        // EVO-134 : compte invité (professeur, école, élève, testeur) ; ses liens suivent l'invitation.
        if (review(id) != null) {
            if (request.teacherId() != null) {
                throw HttpError.badRequest("Le professeur d’un compte invité est celui de son invitation.");
            }
            SignupStore.Decision invited = reviews.approve(caller.id(), id, request.note(), accounts.requestId());
            mailer.send(Mailer.Kind.INVITED_ACCOUNT_APPROVED, invited.userId(), invited.email(),
                    Map.of("role", invited.role()), true);
            return identities.user(invited.userId());
        }
        SignupStore.Decision decision = store.approve(caller.id(), id, request.teacherId(), request.note(),
                accounts.requestId());
        // Compte déjà ouvert par l'accès immédiat (EVO-095) : la validation ne lui apprend rien, aucun courriel.
        if (decision.opened()) {
            mailer.send(Mailer.Kind.SIGNUP_APPROVED, decision.userId(), decision.email(),
                    Map.of("role", decision.role()), true);
        }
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
        boolean invited = review(id) != null;
        SignupStore.Rejection rejection = invited ? reviews.reject(caller.id(), id, refusal.note(), accounts.requestId())
                : store.reject(caller.id(), id, refusal.note(), accounts.requestId());
        mailer.send(invited ? Mailer.Kind.INVITED_ACCOUNT_REJECTED : Mailer.Kind.SIGNUP_REJECTED, rejection.userId(), rejection.email(),
                message == null ? Map.of() : Map.of("message", message), true);
        erasure.run(rejection.deletionId());
        return rejection.detail();
    }

    /** Demande de validation d'un compte invité (EVO-134) de cet identifiant, ou null. */
    private SignupDetail review(UUID id) {
        return reviews == null ? null : reviews.detail(id);
    }

    public record Approval(UUID teacherId, String note) {}

    public record Refusal(String note, String message) {}

    /**
     * accessOpened (EVO-095) : compte déjà ouvert par l'accès immédiat, la demande restant à examiner ; source
     * (EVO-097) : email (formulaire et lien d'activation), google (première connexion avec Google) ou invitation (compte
     * invité qui attend sa validation, EVO-134 ; invitedBy dit qui l'a invité, null pour une inscription).
     * Demande vue dans la liste. status : email_pending (adresse non vérifiée), awaiting_approval, approved, rejected,
     * expired ou withdrawn ; overdue : vérifiée et en attente depuis plus de 14 jours.
     */
    public record SignupSummary(UUID id, String displayName, String email, String role, String languageId,
                                List<String> languages, String status, boolean emailVerified, String createdAt,
                                String emailVerifiedAt, String decidedAt, boolean overdue, boolean accessOpened,
                                String source, InvitedBy invitedBy) {}

    /**
     * Auteur d'une invitation dont le compte attend sa validation (EVO-134, source « invitation ») : id, name et role de
     * l'invitant ; kind teacher, school, follower ou tester ; schoolName (invitation d'une école) ; learnerName (élève
     * suivi par un suiveur) ; text : phrase prête à afficher (« Invité par le professeur … »).
     */
    public record InvitedBy(UUID id, String name, String role, String kind, String schoolName, String learnerName,
                            String text) {}

    /** Administrateur qui a décidé (nom « Compte supprimé » s'il a depuis été effacé). */
    public record DecidedBy(UUID id, String name) {}

    /** Détail : présentation et lien du professeur, versions des textes acceptées, décision (decidedBy ou null). */
    public record SignupDetail(UUID id, String displayName, String email, String role, String languageId,
                               List<String> languages, String status, boolean emailVerified, String createdAt,
                               String emailVerifiedAt, String decidedAt, boolean overdue, String motivation, String link,
                               String termsVersion, String privacyVersion, String acceptedAt, UUID userId,
                               DecidedBy decidedBy, String decisionNote, boolean accessOpened, String source,
                               InvitedBy invitedBy) {
        SignupSummary summary() {
            return new SignupSummary(id, displayName, email, role, languageId, languages, status, emailVerified,
                    createdAt, emailVerifiedAt, decidedAt, overdue, accessOpened, source, invitedBy);
        }
    }
}
