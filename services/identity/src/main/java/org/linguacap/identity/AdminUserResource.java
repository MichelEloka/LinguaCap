package org.linguacap.identity;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.HttpError;

/** Gestion des comptes par l'administration (DEV-022, DEV-023). Les nouveaux droits s'appliquent dès la requête suivante. */
@Path("/v1/admin/users")
@Produces(MediaType.APPLICATION_JSON)
public class AdminUserResource {
    @Inject Accounts accounts;
    @Inject IdentityStore store;
    @Inject ProfilePhotos photos;
    @Inject Erasure erasure;
    @Inject DeletionStore deletions;

    /**
     * Comptes actifs et désactivés ; ?status= (active, disabled, pending, erased) montre un seul statut, dont les
     * inscriptions en attente et les pierres tombales, exclues par défaut (EVO-016, EVO-049).
     */
    @GET
    public List<AdminUser> list(@QueryParam("status") String status) {
        accounts.requireAdmin();
        if (status != null && !AccountRules.ACCOUNT_STATUSES.contains(status)) {
            throw HttpError.badRequest("Statut inconnu : active, disabled, pending ou erased.");
        }
        return store.users(status);
    }

    @GET
    @Path("/{id}")
    public AdminUserDetail detail(@PathParam("id") UUID id) {
        accounts.requireAdmin();
        return store.user(id);
    }

    @PUT
    @Path("/{id}/status")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail status(@PathParam("id") UUID id, StatusChange change) {
        Account caller = accounts.requireAdmin();
        store.updateStatus(caller.id(), id, required(change).status(), accounts.requestId());
        return store.user(id);
    }

    @PUT
    @Path("/{id}/role")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail role(@PathParam("id") UUID id, RoleChange change) {
        Account caller = accounts.requireAdmin();
        store.updateRole(caller.id(), id, required(change).role(), accounts.requestId());
        return store.user(id);
    }

    @PUT
    @Path("/{id}/permissions")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail permissions(@PathParam("id") UUID id, PermissionsChange change) {
        Account caller = accounts.requireAdmin();
        store.replacePermissions(caller.id(), id, required(change).permissions(), accounts.requestId());
        return store.user(id);
    }

    /** Réaffecte un élève à un professeur, ou le rend autonome avec teacherId null. */
    @PUT
    @Path("/{id}/teacher")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail teacher(@PathParam("id") UUID id, TeacherChange change) {
        Account caller = accounts.requireAdmin();
        store.assignTeacher(caller.id(), id, required(change).teacherId(), accounts.requestId());
        return store.user(id);
    }

    /** Désigne le correcteur d'un élève autonome, ou retire la désignation avec reviewerId null. */
    @PUT
    @Path("/{id}/reviewer")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail reviewer(@PathParam("id") UUID id, ReviewerChange change) {
        Account caller = accounts.requireAdmin();
        store.assignReviewer(caller.id(), id, required(change).reviewerId(), accounts.requestId());
        return store.user(id);
    }

    /**
     * Marque un compte testeur ou compte de test (EVO-058), indépendamment de son rôle : passer testeur avertit le
     * compte (avis « Vous êtes testeur » de Suivi). 404 inconnu ; 409 compte effacé ou inscription en attente.
     */
    @PUT
    @Path("/{id}/testing")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail testing(@PathParam("id") UUID id, TestingChange change) {
        Account caller = accounts.requireAdmin();
        TestingChange checked = required(change);
        store.updateTesting(caller.id(), id, checked.tester(), checked.testAccount(), accounts.requestId());
        return store.user(id);
    }

    /**
     * Retire la photo d'un compte (modération, EVO-015) : Médias la retire et efface son fichier, puis le profil ne la
     * montre plus à personne. Sans photo, rien ne change.
     */
    @DELETE
    @Path("/{id}/photo")
    public AdminUserDetail removePhoto(@PathParam("id") UUID id) {
        Account caller = accounts.requireAdmin();
        Account target = store.findAccount(id);
        if (target == null) throw HttpError.notFound("Compte introuvable.");
        if (target.photoId() != null) {
            photos.setCurrent(caller.id(), id, null, accounts.token(), accounts.requestId());
            store.removePhoto(caller.id(), id, accounts.requestId());
        }
        return store.user(id);
    }

    /**
     * Programme la suppression d'un compte (EVO-049) : « grace » dans 14 jours (annulable par l'administration
     * jusque-là, courriel au titulaire) ou « now », exécutée aussitôt (demande écrite déjà vérifiée). Un compte qui a
     * déjà une suppression ouverte : « now » l'exécute sans attendre (reprise d'un échec, élèves réaffectés).
     */
    @POST
    @Path("/{id}/deletion")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response scheduleDeletion(@PathParam("id") UUID id, DeletionOrder order) {
        Account caller = accounts.requireAdmin();
        DeletionOrder checked = required(order);
        AdminDeletion deletion = erasure.scheduleByAdmin(caller, id, checked.when(), checked.reason(), accounts.requestId());
        return Response.status(Response.Status.CREATED).entity(deletion).build();
    }

    /** Annule une suppression programmée ou en attente, tant que son exécution n'a pas commencé. */
    @POST
    @Path("/{id}/deletion/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminDeletion cancelDeletion(@PathParam("id") UUID id, JsonNode body) {
        Account caller = accounts.requireAdmin();
        DeletionResource.requireObject(body);
        return deletions.cancel(id, caller.id(), false, accounts.requestId());
    }

    private static <T> T required(T change) {
        if (change == null) throw HttpError.badRequest("Un objet JSON est attendu.");
        return change;
    }

    public record StatusChange(String status) {}
    public record RoleChange(String role) {}
    public record PermissionsChange(List<String> permissions) {}
    public record TeacherChange(UUID teacherId) {}
    public record ReviewerChange(UUID reviewerId) {}
    /** tester : testeur (espace « Tests ») ; testAccount : compte de test, masqué des vrais comptes (EVO-058). */
    public record TestingChange(Boolean tester, Boolean testAccount) {}

    /**
     * languageId : langue apprise par un élève (null pour l'équipe et pour un élève autonome qui ne l'a pas choisie).
     * email : adresse vérifiée recopiée de Supabase Auth, à défaut celle de l'invitation acceptée. bio et photoUrl :
     * présentation et photo du compte (modération). tester, testAccount et testerSince : marquage testeur et compte
     * de test (EVO-058), testerSince null pour un compte qui n'est pas testeur.
     */
    public record AdminUser(UUID id, String displayName, String email, String role, String status,
                            List<String> permissions, UUID teacherId, String teacherName, String languageId,
                            UUID reviewerId, String reviewerName, String invitedAt, String activatedAt,
                            String lastSeenAt, String createdAt, String disabledAt, String bio, String photoUrl,
                            boolean tester, boolean testAccount, String testerSince) {}

    public record Assignment(UUID personId, String personName, UUID assignedBy, String assignedByName,
                             String startedAt, String endedAt) {}

    /**
     * deletion : dernière demande de suppression du compte (ouverte, faite ou annulée), ou null ; followLinks : liens
     * de suivi d'un élève, ou élèves suivis par un suiveur (EVO-022), absent pour les autres rôles.
     */
    public record AdminUserDetail(AdminUser user, List<Assignment> teacherHistory, List<Assignment> reviewerHistory,
                                  IdentityResource.TeacherProfile teacherProfile, AdminDeletion deletion,
                                  @JsonInclude(JsonInclude.Include.NON_NULL)
                                  List<FollowerResource.FollowerLink> followLinks) {}

    /** when : grace (14 jours) ou now ; reason : motif interne facultatif (500 caractères). */
    public record DeletionOrder(String when, String reason) {}

    /**
     * Demande de suppression vue par l'administration. status : scheduled, waiting (bloquée : élèves à confier ou
     * dernier administrateur), processing, failed, done ou cancelled ; steps : compte rendu par étape (nombres
     * seulement) ; waitingLearners : élèves encore rattachés à un professeur ; lastError : sans donnée personnelle.
     */
    public record AdminDeletion(UUID id, UUID userId, String displayName, String role, String status,
                                String requestedBy, String requestedByName, String requestedAt, String scheduledFor,
                                String reason, Map<String, Object> steps, String lastError, String cancelledAt,
                                String completedAt, int waitingLearners) {}
}
