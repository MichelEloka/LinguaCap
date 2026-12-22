package org.linguacap.identity;

import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Liens de suivi pour les autres services (EVO-022), routes internes appelées avec le secret interne et l'appelant
 * (non exposées par la passerelle) : Suivi s'en sert pour les fils du canal « follower » et la synthèse du suiveur,
 * Apprentissage pour la synthèse. Contrôle à chaque lecture, sans cache : un lien retiré, ou un compte (élève ou
 * suiveur) désactivé, en attente ou supprimé, ne vaut jamais « active » (état « suspended »). Aucune adresse e-mail.
 * {@code GET /v1/learners/{id}} n'est pas élargi : il reste un contrôle d'accès réservé à l'élève, à son référent et à
 * l'administration.
 */
@Path("/v1/internal/identity")
@Produces(MediaType.APPLICATION_JSON)
public class FollowInternalResource {
    @Inject Actor actor;
    @Inject FollowerStore followers;
    @Inject CertificateStore certificates;

    /**
     * Lien le plus pertinent du couple (ouvert d'abord, sinon le plus récent) ; 404 sans aucun lien.
     * teacherCertificatePending (EVO-142) : le professeur de l'élève n'a pas encore son titre (mention « Professeur en
     * attente de certificat » dans la synthèse du suiveur).
     */
    @GET
    @Path("/follow")
    public FollowLink follow(@QueryParam("followerId") String followerId, @QueryParam("learnerId") String learnerId) {
        actor.id();
        UUID follower = id(followerId, "followerId");
        UUID learner = id(learnerId, "learnerId");
        FollowerStore.LinkRow link = followers.latest(follower, learner);
        if (link == null) throw HttpError.notFound("Aucun lien de suivi.");
        return link.internal().withTeacherCertificatePending(certificates.teacherTitlePending(learner));
    }

    /** Liens de tous états d'un élève ou d'un suiveur (exactement un des deux paramètres), du plus récent au plus ancien. */
    @GET
    @Path("/follow-links")
    public FollowLinks links(@QueryParam("learnerId") String learnerId, @QueryParam("followerId") String followerId) {
        actor.id();
        if ((learnerId == null) == (followerId == null)) {
            throw HttpError.badRequest("Indiquez learnerId ou followerId.");
        }
        List<FollowerStore.LinkRow> rows = learnerId != null
                ? followers.ofLearner(id(learnerId, "learnerId"))
                : followers.ofFollower(id(followerId, "followerId"));
        return new FollowLinks(rows.stream().map(FollowerStore.LinkRow::internal).toList());
    }

    private static UUID id(String value, String name) {
        try {
            if (value == null) throw new IllegalArgumentException();
            return UUID.fromString(value);
        } catch (IllegalArgumentException error) {
            throw HttpError.badRequest("Paramètre " + name + " invalide.");
        }
    }

    /**
     * status : invited, pending_learner, active, declined, revoked, expired, ou suspended (lien actif dont un compte
     * n'est plus actif) ; « active » seul ouvre la synthèse et le fil au suiveur. followerId est null tant que
     * l'invitation n'a pas ouvert de compte (un suiveur qui a déjà un compte est connu dès l'invitation). since :
     * passage à l'état actif, à défaut création du lien. followerName : nom du compte, à défaut celui de l'invitation.
     * teacherCertificatePending : servi par {@code /follow} seulement (faux dans {@code /follow-links}).
     */
    public record FollowLink(UUID linkId, UUID learnerId, UUID followerId, String status, String relation,
                             boolean imposed, String since, String endedAt, String learnerName, String learnerPhotoUrl,
                             String learnerLanguageId, String followerName, String followerPhotoUrl,
                             boolean teacherCertificatePending) {
        FollowLink(UUID linkId, UUID learnerId, UUID followerId, String status, String relation, boolean imposed,
                   String since, String endedAt, String learnerName, String learnerPhotoUrl, String learnerLanguageId,
                   String followerName, String followerPhotoUrl) {
            this(linkId, learnerId, followerId, status, relation, imposed, since, endedAt, learnerName, learnerPhotoUrl,
                    learnerLanguageId, followerName, followerPhotoUrl, false);
        }

        FollowLink withTeacherCertificatePending(boolean pending) {
            return new FollowLink(linkId, learnerId, followerId, status, relation, imposed, since, endedAt, learnerName,
                    learnerPhotoUrl, learnerLanguageId, followerName, followerPhotoUrl, pending);
        }
    }

    public record FollowLinks(List<FollowLink> links) {}
}
