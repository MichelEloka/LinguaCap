package org.linguacap.tracking;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Groupes tenus par un autre service (EVO-129, pour les classes d'EVO-120 et les écoles), en routes internes (secret
 * interne, jamais exposées par la passerelle) : le service propriétaire décide qui en fait partie, Suivi n'y contrôle
 * aucun droit de contact (la liste reçue fait foi). Un groupe tenu ne se règle pas par l'interface (ni ajout, ni retrait,
 * ni nom, ni départ) ; ses membres y écrivent tant qu'il est ouvert.
 *
 * <ul>
 *   <li>{@code PUT /v1/internal/tracking/groups/{kind}/{refId}} {@code { name, ownerId, members: [{ id, role, name?,
 *   accountRole?, photoUrl? }] }} : crée le groupe s'il n'existe pas, sinon le renomme (et le rouvre) ; remplace ses
 *   membres par la liste (rôles owner, admin, member ; ownerId est le propriétaire) avec les événements « added » et
 *   « removed » ; les noms donnés sont retenus pour l'affichage. Rejouée, sans effet. → {@code { groupId, created, added,
 *   removed }}.</li>
 *   <li>{@code POST /v1/internal/tracking/groups/{kind}/{refId}/close} {@code {}} : ferme le groupe (lecture seule,
 *   messages gardés) → {@code { closed }}.</li>
 * </ul>
 * kind : class ou school ; refId : identifiant de la classe ou de l'école chez son service.
 */
@Path("/v1/internal/tracking/groups")
@Produces(MediaType.APPLICATION_JSON)
public class GroupInternalResource {
    @Inject Actor actor;
    @Inject GroupStore store;
    @Inject ExchangeStore exchanges;

    @PUT
    @Path("/{kind}/{refId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public GroupStore.Synced sync(@PathParam("kind") String kindValue, @PathParam("refId") String refValue, SyncRequest request) {
        actor.id();
        String kind = managedKind(kindValue);
        UUID refId = ExchangeRules.uuid(refValue, "Référence du groupe invalide.");
        if (request == null) throw HttpError.badRequest("Décrivez le groupe.");
        String name = GroupRules.name(request.name());
        UUID ownerId = ExchangeRules.uuid(request.ownerId(), "Propriétaire du groupe invalide.");
        List<SyncMember> members = request.members() == null ? List.of() : request.members();
        if (members.size() > GroupRules.MAX_SYNCED) throw HttpError.badRequest("500 membres au plus.");
        List<GroupStore.Wanted> wanted = new ArrayList<>();
        Set<UUID> seen = new LinkedHashSet<>();
        List<ExchangeStore.Person> people = new ArrayList<>();
        for (SyncMember member : members) {
            if (member == null) throw HttpError.badRequest("Membre invalide.");
            UUID id = ExchangeRules.uuid(member.id(), "Membre invalide.");
            if (!seen.add(id)) continue;
            String role = member.role() == null ? GroupRules.MEMBER : GroupRules.role(member.role());
            wanted.add(new GroupStore.Wanted(id, role));
            if (member.name() != null && !member.name().isBlank() && member.accountRole() != null) {
                people.add(new ExchangeStore.Person(id, member.name(), member.accountRole(), member.photoUrl()));
            }
        }
        if (!people.isEmpty()) exchanges.remember(people);
        return store.sync(kind, refId, name, ownerId, wanted);
    }

    @POST
    @Path("/{kind}/{refId}/close")
    @Consumes(MediaType.APPLICATION_JSON)
    public CloseResult close(@PathParam("kind") String kindValue, @PathParam("refId") String refValue) {
        actor.id();
        return new CloseResult(store.close(managedKind(kindValue), ExchangeRules.uuid(refValue, "Référence du groupe invalide.")));
    }

    private static String managedKind(String value) {
        if (!GroupRules.CLASS.equals(value) && !GroupRules.SCHOOL.equals(value)) {
            throw HttpError.badRequest("Type de groupe tenu inconnu : class ou school.");
        }
        return value;
    }

    /** accountRole : learner, teacher, staff (nom et photo retenus avec le nom donné), facultatif. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SyncMember(String id, String role, String name, String accountRole, String photoUrl) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SyncRequest(String name, String ownerId, List<SyncMember> members) {}

    public record CloseResult(boolean closed) {}
}
