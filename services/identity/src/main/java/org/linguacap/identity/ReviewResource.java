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
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.ReviewStore.RequestResult;
import org.linguacap.identity.ReviewStore.TeacherReviews;

/**
 * Avis des élèves sur leur professeur (EVO-073, EVO-074) : lecture (élèves, professeur lui-même, administration), avis
 * donné ou modifié par un élève actuel ou ancien, demande d'avis du professeur à ses élèves, masquage par
 * l'administration (droit « Modifier les comptes »).
 */
@Path("/v1")
@Produces(MediaType.APPLICATION_JSON)
public class ReviewResource {
    @Inject Accounts accounts;
    @Inject IdentityStore identities;
    @Inject ReviewStore store;

    @GET
    @Path("/teachers/{id}/reviews")
    public TeacherReviews reviews(@PathParam("id") UUID teacherId) {
        Account caller = accounts.current();
        ReviewRules.checkRead(caller, identities.findAccount(teacherId));
        return store.view(caller, teacherId);
    }

    /** Avis de l'élève sur ce professeur, créé ou modifié : { rating 1-5, comment ≤ 1000 }. */
    @PUT
    @Path("/teachers/{id}/review")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherReviews review(@PathParam("id") UUID teacherId, ReviewInput input) {
        Account caller = accounts.current();
        if (input == null) throw HttpError.badRequest("Choisissez une note de 1 à 5 étoiles.");
        ReviewRules.checkWrite(caller, identities.findAccount(teacherId));
        String comment = ReviewRules.checkReview(input.rating(), input.comment());
        return store.save(caller, teacherId, input.rating(), comment, accounts.requestId());
    }

    /** Demande d'avis du professeur : à tous ses élèves actuels, ou à ceux de learnerIds. */
    @POST
    @Path("/me/review-requests")
    @Consumes(MediaType.APPLICATION_JSON)
    public RequestResult request(ReviewRequest input) {
        Account caller = accounts.current();
        if (!caller.is("teacher")) throw HttpError.forbidden("Seul un professeur demande un avis à ses élèves.");
        return store.request(caller, input == null ? List.of() : input.learnerIds(), accounts.requestId());
    }

    @POST
    @Path("/admin/teacher-reviews/{id}/hide")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherReviews hide(@PathParam("id") UUID reviewId, HideReview input) {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.ACCOUNTS_EDIT);
        String reason = ReviewRules.checkHideReason(input == null ? null : input.reason());
        return store.moderate(caller, reviewId, reason, accounts.requestId());
    }

    @POST
    @Path("/admin/teacher-reviews/{id}/show")
    @Consumes(MediaType.APPLICATION_JSON)
    public TeacherReviews show(@PathParam("id") UUID reviewId, JsonNode body) {
        DeletionResource.requireObject(body);
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.ACCOUNTS_EDIT);
        return store.moderate(caller, reviewId, null, accounts.requestId());
    }

    public record ReviewInput(Integer rating, String comment) {}

    public record ReviewRequest(List<UUID> learnerIds) {}

    public record HideReview(String reason) {}
}
