package org.linguacap.tracking;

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
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.UUID;
import org.linguacap.tracking.ExchangeRules.Caller;

/**
 * Groupes de discussion (EVO-129) : liste, contacts, création, détail, nom, image, membres (ajout, rôle, retrait),
 * départ, messages (page, envoi, accusé de lecture). Réactions, suppression et « en train d'écrire » : routes
 * communes des messages (MessageActionResource). Règles : GroupRules ; décisions : GroupService.
 */
@Path("/v1/groups")
@Produces(MediaType.APPLICATION_JSON)
public class GroupResource {
    @Inject ExchangeDirectory directory;
    @Inject GroupService groups;
    @Inject GroupPhotos photos;

    /** Groupes de l'appelant, non-lus d'abord puis les plus récents (vide pour l'administration et un suiveur). */
    @GET
    public GroupList list() {
        return new GroupList(groups.list(directory.caller()));
    }

    /** Personnes que l'appelant peut ajouter à un groupe (à qui il peut déjà écrire), par nom. */
    @GET
    @Path("/contacts")
    public ContactList contacts() {
        Caller caller = directory.caller();
        GroupRules.checkCreator(caller);
        return new ContactList(List.copyOf(groups.contacts(caller).values()));
    }

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(CreateRequest request) {
        Caller caller = directory.caller();
        if (request == null) throw org.linguacap.common.HttpError.badRequest("Décrivez le groupe à créer.");
        GroupService.GroupDetail detail = groups.create(caller, request.kind(), request.name(), request.refId(),
                request.memberIds(), request.clientId());
        return Response.status(Response.Status.CREATED).entity(detail).build();
    }

    @GET
    @Path("/{groupId}")
    public GroupService.GroupDetail detail(@PathParam("groupId") String groupValue) {
        return groups.detail(directory.caller(), groupId(groupValue));
    }

    /** Nouveau nom (propriétaire, administrateurs du groupe). */
    @PUT
    @Path("/{groupId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public GroupService.GroupDetail rename(@PathParam("groupId") String groupValue, RenameRequest request) {
        return groups.rename(directory.caller(), groupId(groupValue), request == null ? null : request.name());
    }

    /**
     * Image du groupe : photo déposée par la route des photos de profil (sans devenir celle du compte), contrôlée et
     * attribuée au groupe par Médias ; photoId null retire l'image.
     */
    @PUT
    @Path("/{groupId}/photo")
    @Consumes(MediaType.APPLICATION_JSON)
    public GroupService.GroupDetail photo(@PathParam("groupId") String groupValue, PhotoRequest request) {
        Caller caller = directory.caller();
        UUID groupId = groupId(groupValue);
        groups.checkPhoto(caller, groupId);
        UUID photoId = request == null || request.photoId() == null ? null
                : ExchangeRules.uuid(request.photoId(), "Image invalide.");
        return groups.photo(caller, groupId, photos.attach(caller.id(), groupId, photoId));
    }

    @POST
    @Path("/{groupId}/members")
    @Consumes(MediaType.APPLICATION_JSON)
    public GroupService.GroupDetail addMembers(@PathParam("groupId") String groupValue, MembersRequest request) {
        return groups.addMembers(directory.caller(), groupId(groupValue), request == null ? null : request.memberIds());
    }

    @PUT
    @Path("/{groupId}/members/{memberId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public GroupService.GroupDetail setRole(@PathParam("groupId") String groupValue, @PathParam("memberId") String memberValue,
                                            RoleRequest request) {
        return groups.setRole(directory.caller(), groupId(groupValue), memberId(memberValue),
                request == null ? null : request.role());
    }

    @POST
    @Path("/{groupId}/members/{memberId}/remove")
    @Consumes(MediaType.APPLICATION_JSON)
    public GroupService.GroupDetail remove(@PathParam("groupId") String groupValue, @PathParam("memberId") String memberValue) {
        return groups.removeMember(directory.caller(), groupId(groupValue), memberId(memberValue));
    }

    @POST
    @Path("/{groupId}/leave")
    @Consumes(MediaType.APPLICATION_JSON)
    public LeaveResult leave(@PathParam("groupId") String groupValue) {
        groups.leave(directory.caller(), groupId(groupValue));
        return new LeaveResult(true);
    }

    @GET
    @Path("/{groupId}/messages")
    public GroupService.GroupPage page(@PathParam("groupId") String groupValue, @QueryParam("before") String before,
                                       @QueryParam("limit") Integer limit) {
        return groups.page(directory.caller(), groupId(groupValue), ExchangeRules.before(before),
                ExchangeRules.limit(limit == null ? GroupService.PAGE : limit));
    }

    @POST
    @Path("/{groupId}/messages")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response send(@PathParam("groupId") String groupValue, SendRequest request) {
        if (request == null) throw org.linguacap.common.HttpError.badRequest("Écrivez un message avant de l’envoyer.");
        GroupService.Sent sent = groups.send(directory.caller(), groupId(groupValue), request.text(), request.clientId(),
                request.replyTo(), request.attachments());
        return Response.status(sent.replay() ? Response.Status.OK : Response.Status.CREATED).entity(sent.message()).build();
    }

    @POST
    @Path("/{groupId}/read")
    @Consumes(MediaType.APPLICATION_JSON)
    public MessageResource.ReadResult read(@PathParam("groupId") String groupValue, MessageResource.ReadRequest request) {
        return new MessageResource.ReadResult(groups.read(directory.caller(), groupId(groupValue),
                request == null ? null : request.upTo()));
    }

    static UUID groupId(String value) {
        return ExchangeRules.uuid(value, "Groupe invalide.");
    }

    static UUID memberId(String value) {
        return ExchangeRules.uuid(value, "Membre invalide.");
    }

    /** kind : group (par défaut) ou school (principal, professeurs de l'école) ; refId : l'école, facultatif. */
    public record CreateRequest(String kind, String name, String refId, List<String> memberIds, String clientId) {}

    public record RenameRequest(String name) {}

    public record PhotoRequest(String photoId) {}

    public record MembersRequest(List<String> memberIds) {}

    public record RoleRequest(String role) {}

    /** attachments : fichiers déposés et contrôlés (5 au plus), le texte peut alors être vide. */
    public record SendRequest(String text, String clientId, String replyTo, List<String> attachments) {}

    public record LeaveResult(boolean left) {}

    public record GroupList(List<GroupService.GroupView> groups) {}

    public record ContactList(List<GroupService.Contact> contacts) {}
}
