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
        Account caller = accounts.requireAdmin();
        if (status != null && !AccountRules.ACCOUNT_STATUSES.contains(status)) {
            throw HttpError.badRequest("Statut inconnu : active, disabled, pending ou erased.");
        }
        // Le supra administrateur n'apparaît qu'à lui-même (EVO-069).
        return store.users(status).stream()
                .filter(user -> !AdminRights.SUPER.equals(user.adminRank()) || user.id().equals(caller.id()))
                .toList();
    }

    @GET
    @Path("/{id}")
    public AdminUserDetail detail(@PathParam("id") UUID id) {
        Account caller = accounts.requireAdmin();
        target(caller, id);
        return store.user(id);
    }

    @PUT
    @Path("/{id}/status")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail status(@PathParam("id") UUID id, StatusChange change) {
        Account caller = accounts.requireAdmin();
        AdminRights.checkActOn(caller, target(caller, id), AdminRights.ACCOUNTS_DISABLE, AdminRights.ADMINS_DISABLE);
        store.updateStatus(caller.id(), id, required(change).status(), accounts.requestId());
        return store.user(id);
    }

    @PUT
    @Path("/{id}/role")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail role(@PathParam("id") UUID id, RoleChange change) {
        Account caller = accounts.requireAdmin();
        String role = required(change).role();
        Account target = target(caller, id);
        // Nommer ou destituer un administrateur : droit « admins.appoint » ; le chef doit d'abord être destitué.
        String right = target.is("admin") || "admin".equals(role) ? AdminRights.ADMINS_APPOINT : AdminRights.ACCOUNTS_ROLE;
        AdminRights.checkActOn(caller, target, right, right);
        if (AdminRights.chief(target) && !"admin".equals(role)) {
            throw HttpError.conflict("Destituez d’abord le chef administrateur avant de changer son rôle.");
        }
        store.updateRole(caller.id(), id, role, accounts.requestId());
        return store.user(id);
    }

    @PUT
    @Path("/{id}/permissions")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail permissions(@PathParam("id") UUID id, PermissionsChange change) {
        Account caller = accounts.requireAdmin();
        AdminRights.checkActOn(caller, target(caller, id), AdminRights.ACCOUNTS_EDIT, null);
        store.replacePermissions(caller.id(), id, required(change).permissions(), accounts.requestId());
        return store.user(id);
    }

    /** Réaffecte un élève à un professeur, ou le rend autonome avec teacherId null. */
    @PUT
    @Path("/{id}/teacher")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail teacher(@PathParam("id") UUID id, TeacherChange change) {
        Account caller = accounts.requireAdmin();
        AdminRights.checkActOn(caller, target(caller, id), AdminRights.ACCOUNTS_EDIT, null);
        store.assignTeacher(caller.id(), id, required(change).teacherId(), accounts.requestId());
        return store.user(id);
    }

    /** Désigne le correcteur d'un élève autonome, ou retire la désignation avec reviewerId null. */
    @PUT
    @Path("/{id}/reviewer")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail reviewer(@PathParam("id") UUID id, ReviewerChange change) {
        Account caller = accounts.requireAdmin();
        AdminRights.checkActOn(caller, target(caller, id), AdminRights.ACCOUNTS_EDIT, null);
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
        AdminRights.checkActOn(caller, target(caller, id), AdminRights.ACCOUNTS_EDIT, null);
        store.updateTesting(caller.id(), id, checked.tester(), checked.testAccount(), accounts.requestId());
        return store.user(id);
    }

    /**
     * Active ou coupe les publicités d'un compte (EVO-085) : supra administrateur et chef administrateur seulement
     * (403) ; jamais sur eux-mêmes ni l'un sur l'autre, qui n'en voient jamais (409). 404 inconnu ; 409 compte effacé
     * ou inscription en attente. Le compte reçoit le signal temps réel de son profil et relit son réglage.
     */
    @PUT
    @Path("/{id}/ads")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail ads(@PathParam("id") UUID id, AdsChange change) {
        Account caller = accounts.requireAdmin();
        Boolean enabled = required(change).enabled();
        AccountRules.checkAdsChange(caller, target(caller, id), enabled);
        store.updateAds(caller.id(), id, enabled, accounts.requestId());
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
        Account target = target(caller, id);
        AdminRights.checkActOn(caller, target, AdminRights.ACCOUNTS_EDIT, null);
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
        AdminRights.checkActOn(caller, target(caller, id), AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE);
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
        AdminRights.checkActOn(caller, target(caller, id), AdminRights.ACCOUNTS_DELETE, AdminRights.ADMINS_DELETE);
        return deletions.cancel(id, caller.id(), false, accounts.requestId());
    }

    /**
     * Droits d'un compte (EVO-069) : liste complète des droits voulus parmi ceux qu'il peut avoir (tous pour un
     * administrateur, « invite » pour un élève ou un professeur). Droits d'un administrateur : « rights.manage » ;
     * droit d'inviter d'un utilisateur : « invite.revoke ». Jamais sur soi ni sur le supra administrateur.
     */
    @PUT
    @Path("/{id}/rights")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail rights(@PathParam("id") UUID id, RightsChange change) {
        Account caller = accounts.requireAdmin();
        store.updateRights(caller, id, required(change).rights(), accounts.requestId());
        return store.user(id);
    }

    /** Nomme (chief) ou destitue (admin) le chef administrateur : supra administrateur seulement. */
    @PUT
    @Path("/{id}/rank")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail rank(@PathParam("id") UUID id, RankChange change) {
        Account caller = accounts.requireAdmin();
        store.updateRank(caller, id, required(change).rank(), accounts.requestId());
        return store.user(id);
    }

    /**
     * Transfère le rôle de supra administrateur à un administrateur actif (confirmé par l'adresse de l'appelant) ;
     * l'appelant devient chef administrateur. Renvoie la fiche du nouveau supra administrateur.
     */
    @POST
    @Path("/{id}/super-admin")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminUserDetail transferSuperAdmin(@PathParam("id") UUID id, SuperAdminTransfer transfer) {
        Account caller = accounts.requireAdmin();
        store.transferSuperAdmin(caller, id, required(transfer).confirmEmail(), accounts.requestId());
        accounts.forget();
        return store.user(id);
    }

    /** Compte visé, tel que l'appelant le voit : le supra administrateur n'existe que pour lui-même (404). */
    private Account target(Account caller, UUID id) {
        Account target = store.findAccount(id);
        if (target == null || !AdminRights.sees(caller, target)) throw HttpError.notFound("Compte introuvable.");
        return target;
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
    /** enabled : publicités activées sur le compte (EVO-085). */
    public record AdsChange(Boolean enabled) {}
    /** rights : droits voulus (liste complète), voir {@link AdminRights#ALL}. */
    public record RightsChange(List<String> rights) {}
    /** rank : chief (chef administrateur) ou admin (administrateur sans rang). */
    public record RankChange(String rank) {}
    /** confirmEmail : adresse du supra administrateur actuel, saisie pour confirmer. */
    public record SuperAdminTransfer(String confirmEmail) {}

    /**
     * languageId : langue apprise par un élève (null pour l'équipe et pour un élève autonome qui ne l'a pas choisie).
     * email : adresse vérifiée recopiée de Supabase Auth, à défaut celle de l'invitation acceptée. bio et photoUrl :
     * présentation et photo du compte (modération). tester, testAccount et testerSince : marquage testeur et compte
     * de test (EVO-058), testerSince null pour un compte qui n'est pas testeur. adminRank : super (supra
     * administrateur, vu de lui seul), chief (chef administrateur) ou null ; rights : droits effectifs (EVO-069).
     * selfDeactivated : compte désactivé par la personne elle-même, qui le réactive en se reconnectant (EVO-071).
     * adsEnabled : réglage des publicités du compte (EVO-085), sans effet sur le supra et le chef administrateur.
     * phone : numéro de téléphone vérifié du compte (EVO-096), lu par l'administration seulement, ou null ;
     * phoneVerified : ce numéro a été vérifié par un code SMS.
     */
    public record AdminUser(UUID id, String displayName, String email, String role, String status,
                            List<String> permissions, UUID teacherId, String teacherName, String languageId,
                            UUID reviewerId, String reviewerName, String invitedAt, String activatedAt,
                            String lastSeenAt, String createdAt, String disabledAt, String bio, String photoUrl,
                            boolean tester, boolean testAccount, String testerSince, String adminRank,
                            List<String> rights, boolean selfDeactivated, boolean adsEnabled,
                            String phone, boolean phoneVerified) {}

    public record Assignment(UUID personId, String personName, UUID assignedBy, String assignedByName,
                             String startedAt, String endedAt) {}

    /**
     * deletion : dernière demande de suppression du compte (ouverte, faite ou annulée), ou null ; followLinks : liens
     * de suivi d'un élève, ou élèves suivis par un suiveur (EVO-022), absent pour les autres rôles ; minor (EVO-102) :
     * échéance d'un élève de moins de 15 ans, absente sinon ; identityCheck (EVO-102) : pièce d'identité d'un suiveur et
     * badge « Identité vérifiée », absente pour les autres rôles.
     */
    public record AdminUserDetail(AdminUser user, List<Assignment> teacherHistory, List<Assignment> reviewerHistory,
                                  IdentityResource.TeacherProfile teacherProfile, AdminDeletion deletion,
                                  @JsonInclude(JsonInclude.Include.NON_NULL)
                                  List<FollowerResource.FollowerLink> followLinks,
                                  @JsonInclude(JsonInclude.Include.NON_NULL) IdentityCheckResource.MinorStatus minor,
                                  @JsonInclude(JsonInclude.Include.NON_NULL)
                                  IdentityCheckResource.IdentityCheckState identityCheck) {}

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
