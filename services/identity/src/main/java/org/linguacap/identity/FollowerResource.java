package org.linguacap.identity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.identity.FollowerRules.Caller;

/**
 * Suiveurs d'un élève (EVO-022, décisions Q1 = C et Q2 = C). L'élève invite, accepte, refuse et retire ses suiveurs
 * (« Mes suiveurs ») ; le professeur référent et l'administration les gèrent depuis la fiche de l'élève, avec la case
 * « moins de 15 ans » ; le suiveur voit les élèves qu'il suit et ses invitations, accepte (majorité déclarée) ou cesse
 * de suivre. Le suiveur n'est jamais du personnel : aucune de ces routes ne lui ouvre une autre donnée.
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class FollowerResource {
    private static final Logger LOG = Logger.getLogger(FollowerResource.class);

    @Inject Accounts accounts;
    @Inject IdentityStore identities;
    @Inject FollowerStore store;
    @Inject InvitationStore invitations;
    @Inject SupabaseInvites supabase;
    @Inject MinorStore minors;

    // ---- Élève ----

    @GET
    @Path("/me/followers")
    public Map<String, List<FollowerLink>> mine() {
        Account caller = learner();
        return Map.of("followers", views(store.ofLearner(caller.id())));
    }

    /** Invite un suiveur : 202, toujours la même réponse quelle que soit l'adresse (aucune énumération des comptes). */
    @POST
    @Path("/me/followers")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response invite(FollowerInvitation request) {
        Account caller = learner();
        return invite(caller, caller.id(), request);
    }

    @POST
    @Path("/me/followers/{linkId}/revoke")
    @Consumes(MediaType.APPLICATION_JSON)
    public FollowerLink revoke(@PathParam("linkId") UUID linkId, JsonNode body) {
        return decide(linkId, body, "revoke");
    }

    @POST
    @Path("/me/followers/{linkId}/accept")
    @Consumes(MediaType.APPLICATION_JSON)
    public FollowerLink accept(@PathParam("linkId") UUID linkId, JsonNode body) {
        return decide(linkId, body, "accept");
    }

    @POST
    @Path("/me/followers/{linkId}/decline")
    @Consumes(MediaType.APPLICATION_JSON)
    public FollowerLink decline(@PathParam("linkId") UUID linkId, JsonNode body) {
        return decide(linkId, body, "decline");
    }

    private FollowerLink decide(UUID linkId, JsonNode body, String decision) {
        DeletionResource.requireObject(body);
        Account caller = learner();
        return store.learnerDecision(caller, linkId, decision, accounts.requestId()).view();
    }

    // ---- Suiveur ----

    @GET
    @Path("/me/followed")
    public Followed followed() {
        return followed(follower());
    }

    /** Accord du suiveur : { adultDeclared: true } obligatoire tant que sa majorité n'a pas été déclarée (400). */
    @POST
    @Path("/me/followed/{linkId}/accept")
    @Consumes(MediaType.APPLICATION_JSON)
    public Followed acceptFollow(@PathParam("linkId") UUID linkId, FollowAcceptance body) {
        Account caller = follower();
        store.followerAccept(caller, linkId, body == null ? null : body.adultDeclared(), accounts.requestId());
        return followed(caller);
    }

    /** « Ne plus suivre », ou refus d'une invitation ; 403 pour un lien imposé à un élève de moins de 15 ans. */
    @POST
    @Path("/me/followed/{linkId}/leave")
    @Consumes(MediaType.APPLICATION_JSON)
    public Followed leave(@PathParam("linkId") UUID linkId, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = follower();
        store.followerLeave(caller, linkId, accounts.requestId());
        return followed(caller);
    }

    // ---- Professeur référent et administration ----

    @GET
    @Path("/learners/{id}/followers")
    public LearnerFollowers learnerFollowers(@PathParam("id") UUID learnerId) {
        Account caller = accounts.current();
        Account learner = identities.findAccount(learnerId);
        FollowerRules.checkLearner(learner);
        FollowerRules.checkStaffAccess(caller(caller), learner);
        return followersOf(learnerId);
    }

    /** Invitation par le référent ou l'administration : imposée (active dès l'accord du suiveur) pour un élève de moins de 15 ans. */
    @POST
    @Path("/learners/{id}/followers")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response inviteForLearner(@PathParam("id") UUID learnerId, FollowerInvitation request) {
        Account caller = accounts.current();
        if (!caller.is("admin") && !caller.is("teacher")) {
            throw HttpError.forbidden("Les suiveurs d’un élève sont gérés par son professeur référent et l’administration.");
        }
        return invite(caller, learnerId, request);
    }

    @POST
    @Path("/learners/{id}/followers/{linkId}/revoke")
    @Consumes(MediaType.APPLICATION_JSON)
    public FollowerLink staffRevoke(@PathParam("id") UUID learnerId, @PathParam("linkId") UUID linkId, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.current();
        return store.staffRevoke(caller(caller), learnerId, linkId, accounts.requestId()).view();
    }

    /**
     * Case « Élève de moins de 15 ans » (référent, administration) ; la cocher exige parentalConsent = true, l'auteur
     * confirmant avoir l'accord d'un parent ou du représentant légal (EVO-089).
     */
    @PUT
    @Path("/learners/{id}/under-15")
    @Consumes(MediaType.APPLICATION_JSON)
    public LearnerFollowers under15(@PathParam("id") UUID learnerId, Under15Change change) {
        Account caller = accounts.current();
        if (change == null || change.under15() == null) throw HttpError.badRequest("Indiquez under15 (vrai ou faux).");
        store.setUnder15(caller(caller), learnerId, change.under15(), change.parentalConsent(), accounts.requestId());
        return followersOf(learnerId);
    }

    // ---- Commun ----

    private Response invite(Account caller, UUID learnerId, FollowerInvitation request) {
        // Droit d'inviter retirable par l'administration (EVO-069).
        AdminRights.require(caller, AdminRights.INVITE);
        if (request == null) throw HttpError.badRequest("Indiquez l’adresse, le nom et le lien du suiveur.");
        String email = AccountRules.checkInvitationFields(request.email(), request.displayName());
        String displayName = FollowerRules.checkDisplayName(request.displayName());
        String relation = FollowerRules.checkRelation(request.relation());
        supabase.requireConfigured();
        FollowerStore.Delivery delivery = store.invite(caller(caller), learnerId, email, displayName, relation,
                accounts.requestId());
        if (delivery != null) deliver(caller, delivery);
        return Response.status(Response.Status.ACCEPTED).entity(Map.of("message", FollowerRules.INVITE_MESSAGE)).build();
    }

    /**
     * Envoie le lien d'activation d'un suiveur. Une adresse qui a déjà un compte d'authentification inconnu de
     * LinguaKlar ne reçoit rien et la réponse ne change pas ; Supabase indisponible : 503, le prochain essai renverra
     * l'invitation (jamais envoyée) sans créer de second lien.
     */
    private void deliver(Account caller, FollowerStore.Delivery delivery) {
        UUID userId = supabase.sendFollower(delivery.email(), delivery.displayName(), delivery.invitedUserId());
        if (userId == null) return;
        try {
            invitations.markSent(delivery.invitationId(), userId, caller.id(), delivery.reissued(), accounts.requestId());
        } catch (WebApplicationException error) {
            LOG.warnf("Follower invitation delivery not recorded (HTTP %d)", error.getResponse().getStatus());
        }
    }

    /** Fiche des suiveurs ; EVO-102 : échéance d'un élève de moins de 15 ans sans suiveur accepté. */
    private LearnerFollowers followersOf(UUID learnerId) {
        MinorStore.Minor minor = minors.minor(learnerId);
        return new LearnerFollowers(learnerId, store.under15(learnerId), views(store.ofLearner(learnerId)),
                minor == null ? null : IdentityStore.text(minor.deadline()), minor != null && minor.followerAccepted());
    }

    private Followed followed(Account follower) {
        List<FollowerStore.LinkRow> rows = store.ofFollower(follower.id());
        List<FollowedLearner> learners = rows.stream()
                .filter(row -> "active".equals(row.serviceStatus()))
                .map(row -> new FollowedLearner(row.id(), row.learnerId(), row.learnerName(), row.learnerPhotoUrl(),
                        row.relation(), IdentityStore.text(row.since()), row.imposed()))
                .toList();
        List<FollowInvitation> pending = rows.stream()
                .filter(row -> ("invited".equals(row.liveStatus()) || "pending_learner".equals(row.liveStatus()))
                        && "active".equals(row.learnerStatus()))
                .map(row -> new FollowInvitation(row.id(), row.learnerId(), row.learnerName(), null, row.relation(),
                        row.invitedByRole(), row.invitedByName(), IdentityStore.text(row.createdAt()),
                        IdentityStore.text(row.expiresAt()), row.liveStatus(), row.imposed()))
                .toList();
        return new Followed(learners, pending, store.adultDeclared(follower.id()));
    }

    private static List<FollowerLink> views(List<FollowerStore.LinkRow> rows) {
        return rows.stream().map(FollowerStore.LinkRow::view).toList();
    }

    private Account learner() {
        Account caller = accounts.current();
        if (!caller.is("learner")) throw HttpError.forbidden("Les suiveurs sont gérés par l’élève lui-même.");
        return caller;
    }

    private Account follower() {
        Account caller = accounts.current();
        if (!caller.is("follower")) throw HttpError.forbidden("Cet espace est réservé aux suiveurs.");
        return caller;
    }

    private static Caller caller(Account account) {
        return new Caller(account.id(), account.role(), account.tester());
    }

    /** email : adresse du suiveur ; displayName : son nom ; relation : parent, tutor ou other. */
    public record FollowerInvitation(String email, String displayName, String relation) {}

    public record FollowAcceptance(Boolean adultDeclared) {}

    public record Under15Change(Boolean under15, Boolean parentalConsent) {}

    /**
     * Lien vu par l'élève, son référent et l'administration (jamais d'adresse) : displayName et photoUrl sont ceux du
     * compte du suiveur une fois son accord donné (photo seulement pour un lien actif), sinon le nom de l'invitation.
     * status : invited, pending_learner, active, declined, revoked ou expired ; endedReason : learner, follower,
     * staff, expired, erasure, ou null ; expiresAt : fin de validité d'une invitation ou d'une attente, null sinon ;
     * learnerName : nom de l'élève suivi (fiche d'un suiveur dans l'administration) ; identityVerified (EVO-102) : badge
     * « Identité vérifiée » du suiveur, montré une fois son accord donné ; awaitingApproval (EVO-134) : le compte du
     * suiveur, ouvert par l'invitation, attend la validation de l'administration (l'invitation n'expire pas en attendant).
     */
    public record FollowerLink(UUID id, UUID learnerId, UUID followerId, String displayName, String photoUrl,
                               String relation, String status, String invitedByRole, String invitedByName,
                               boolean imposed, String createdAt, String acceptedAt, String endedAt,
                               String endedReason, String expiresAt, String learnerName, boolean identityVerified,
                               boolean awaitingApproval) {}

    /**
     * EVO-102 : followerDeadline, échéance d'un élève de moins de 15 ans qui n'a pas encore de suiveur accepté (son
     * compte est supprimé à cette date), null sinon ; followerAccepted : un suiveur a accepté le lien.
     */
    public record LearnerFollowers(UUID learnerId, boolean under15, List<FollowerLink> followers, String followerDeadline,
                                   boolean followerAccepted) {}

    /** Élève suivi : lien actif et compte de l'élève actif. */
    public record FollowedLearner(UUID linkId, UUID learnerId, String displayName, String photoUrl, String relation,
                                  String since, boolean imposed) {}

    /**
     * Invitation reçue par le suiveur : status invited (son accord est attendu) ou pending_learner (il a accepté,
     * l'élève doit encore donner le sien) ; photoUrl reste nul avant l'activation du lien.
     */
    public record FollowInvitation(UUID linkId, UUID learnerId, String displayName, String photoUrl, String relation,
                                   String invitedByRole, String invitedByName, String createdAt, String expiresAt,
                                   String status, boolean imposed) {}

    /** adultDeclared : majorité déjà déclarée (la case n'est plus demandée). */
    public record Followed(List<FollowedLearner> learners, List<FollowInvitation> invitations, boolean adultDeclared) {}
}
