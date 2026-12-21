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
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.SchoolResource.SchoolMember;
import org.linguacap.identity.SchoolResource.SchoolPerson;
import org.linguacap.identity.SchoolResource.SchoolRequest;
import org.linguacap.identity.SchoolResource.SchoolSettings;
import org.linguacap.identity.SchoolResource.SchoolTeacherInvitation;
import org.linguacap.identity.SchoolRules.Roster;
import org.linguacap.identity.SchoolRules.School;

/**
 * Écoles vues par l'administration (EVO-098) : toute l'administration lit la liste et les fiches ; le droit délégable
 * « schools.manage » (supra et chef administrateur d'office) permet de modifier le nom et la description, de suspendre,
 * de réactiver, de supprimer une école et d'en changer le principal. Une école suspendue n'apparaît plus et ses pages
 * répondent 409 ; une école supprimée garde sa fiche (status deleted), sans membre.
 */
@Path("/v1/admin/schools")
@Produces(MediaType.APPLICATION_JSON)
public class AdminSchoolResource {
    @Inject Accounts accounts;
    @Inject SchoolStore store;
    @Inject SchoolInvitationStore invitations;
    @Inject ProfilePhotos photos;

    /** Écoles actives et suspendues (q : nom contenant le texte ; status : active, suspended ou deleted). */
    @GET
    public List<AdminSchool> list(@QueryParam("q") String q, @QueryParam("status") String status) {
        accounts.requireAdmin();
        return store.adminList(SchoolRules.checkAdminQuery(q), SchoolRules.checkAdminStatus(status));
    }

    @GET
    @Path("/{id}")
    public AdminSchoolDetail detail(@PathParam("id") UUID id) {
        accounts.requireAdmin();
        return view(id);
    }

    /** Nom, description et couleur (null : inchangés) ; 400 couleur inconnue ; 409 nom pris ou école supprimée. */
    @PUT
    @Path("/{id}")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminSchoolDetail update(@PathParam("id") UUID id, JsonNode body) {
        Account caller = manager();
        SchoolResource.Change change = SchoolResource.change(body);
        store.update(caller, id, change, true, accounts.requestId());
        return view(id);
    }

    /** Suspension { reason } (motif interne requis) : l'école n'apparaît plus, l'accès élargi de ses professeurs cesse. */
    @POST
    @Path("/{id}/suspend")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminSchoolDetail suspend(@PathParam("id") UUID id, JsonNode body) {
        Account caller = manager();
        store.suspend(caller, id, reason(body, true), accounts.requestId());
        return view(id);
    }

    @POST
    @Path("/{id}/reactivate")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminSchoolDetail reactivate(@PathParam("id") UUID id, JsonNode body) {
        Account caller = manager();
        reason(body, false);
        store.reactivate(caller, id, accounts.requestId());
        return view(id);
    }

    /**
     * Suppression { reason } (motif interne requis) : adhésions closes, demandes refusées, élèves gardant leur référent
     * comme élèves personnels, comptes intacts.
     */
    @POST
    @Path("/{id}/deletion")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminSchoolDetail delete(@PathParam("id") UUID id, JsonNode body) {
        Account caller = manager();
        store.delete(caller, id, reason(body, true), accounts.requestId());
        SchoolResource.removeLogo(photos, caller, id, accounts);
        return view(id);
    }

    /** Retrait du logo d'une école (modération) { photoId: null } ; l'administration n'en dépose pas. */
    @PUT
    @Path("/{id}/logo")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminSchoolDetail logo(@PathParam("id") UUID id, JsonNode body) {
        Account caller = manager();
        SchoolRules.fields(body, Set.of("photoId"));
        if (body != null && body.hasNonNull("photoId")) {
            throw HttpError.badRequest("L’administration retire le logo d’une école (photoId null) mais n’en dépose pas.");
        }
        store.checkLogo(caller, id, true);
        photos.setSchoolLogo(caller.id(), id, null, accounts.token(), accounts.requestId());
        store.setLogo(caller, id, null, true, accounts.requestId());
        return view(id);
    }

    /** Nouveau principal { memberId } : un professeur actif de l'école. */
    @POST
    @Path("/{id}/principal")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminSchoolDetail principal(@PathParam("id") UUID id, JsonNode body) {
        Account caller = manager();
        SchoolRules.fields(body, Set.of("memberId"));
        UUID memberId = SchoolRules.uuid(body, "memberId", "Choisissez le professeur qui devient principal.");
        store.changePrincipal(caller, id, memberId, true, accounts.requestId());
        return view(id);
    }

    /**
     * Retrait d'un professeur ou d'un élève { reason } (EVO-104, motif interne requis) : mêmes suites que le retrait par
     * le principal (élèves d'un professeur repris par le principal ; élève retiré autonome) ; jamais le principal (409).
     * Aussi pour une école suspendue ; 409 pour une école supprimée.
     */
    @POST
    @Path("/{id}/members/{memberId}/remove")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminSchoolDetail remove(@PathParam("id") UUID id, @PathParam("memberId") UUID memberId, JsonNode body) {
        Account caller = manager();
        store.adminRemove(caller, id, memberId, reason(body, true), accounts.requestId());
        return view(id);
    }

    /** Administrateur avec le droit « schools.manage » (403 sinon). */
    private Account manager() {
        Account caller = accounts.requireAdmin();
        AdminRights.require(caller, AdminRights.SCHOOLS_MANAGE);
        return caller;
    }

    private static String reason(JsonNode body, boolean required) {
        SchoolRules.fields(body, Set.of("reason"));
        return SchoolRules.checkReason(SchoolRules.text(body, "reason"), required);
    }

    private AdminSchoolDetail view(UUID id) {
        Roster roster = store.roster(id);
        if (roster == null) throw HttpError.notFound(SchoolRules.NOT_FOUND);
        OffsetDateTime now = OffsetDateTime.now();
        return detail(roster, invitations.adminList(id).stream().map(item -> item.view(now)).toList());
    }

    static AdminSchoolDetail detail(Roster roster) {
        return detail(roster, List.of());
    }

    /**
     * Fiche de l'administration : tous les membres et toutes les demandes, réglages, code et motifs internes ;
     * teacherInvitations : les 50 dernières invitations de professeurs (EVO-104).
     */
    static AdminSchoolDetail detail(Roster roster, List<SchoolTeacherInvitation> teacherInvitations) {
        School school = roster.school();
        return new AdminSchoolDetail(school.id(), school.name(), school.description(), school.color(), school.logo(),
                school.state(),
                school.settings().view(), school.inviteCode(), SchoolRules.person(roster.principal()),
                roster.teacherCount(), roster.learnerCount(), roster.pending().size(),
                roster.teachers().stream().map(SchoolRules::memberView).toList(),
                roster.learners().stream().map(SchoolRules::memberView).toList(),
                roster.pending().stream().map(SchoolRules::requestView).toList(), school.createdBy(),
                IdentityStore.text(school.createdAt()), IdentityStore.text(school.updatedAt()),
                IdentityStore.text(school.suspendedAt()), school.suspensionReason(),
                IdentityStore.text(school.deletedAt()), school.deletionReason(), List.copyOf(teacherInvitations));
    }

    /** Ligne de la liste : status active, suspended ou deleted ; principal (null pour une école sans principal). */
    public record AdminSchool(UUID id, String name, String color, String logoUrl, String status, boolean listed,
                              SchoolPerson principal,
                              int teacherCount, int learnerCount, int pendingRequests, String createdAt) {}

    /**
     * Fiche d'une école : membres actifs (teachers, learners avec leur référent), demandes en attente, réglages, code,
     * auteur et dates ; motifs internes de la suspension et de la suppression.
     */
    public record AdminSchoolDetail(UUID id, String name, String description, String color, String logoUrl, String status,
                                    SchoolSettings settings,
                                    String inviteCode, SchoolPerson principal, int teacherCount, int learnerCount,
                                    int pendingRequests, List<SchoolMember> teachers, List<SchoolMember> learners,
                                    List<SchoolRequest> requests, UUID createdBy, String createdAt, String updatedAt,
                                    String suspendedAt, String suspensionReason, String deletedAt,
                                    String deletionReason, List<SchoolTeacherInvitation> teacherInvitations) {}
}
