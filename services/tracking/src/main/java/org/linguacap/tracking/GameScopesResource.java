package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.linguacap.tracking.ExchangeRules.Caller;

/**
 * Périmètres des classements de l'appelant (EVO-121, lot B) : son école (membre actif d'une école active, classement
 * activé) puis ses classes actives (lot A). Sélecteurs de la page « Classements ».
 */
@Path("/v1/games/scopes")
@Produces(MediaType.APPLICATION_JSON)
public class GameScopesResource {
    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;
    @Inject GameBoardStore store;
    @Inject TrackingSync sync;

    @GET
    public Scopes scopes() {
        Caller caller = directory.caller();
        sync.catchUp();
        List<Scope> scopes = new ArrayList<>();
        SchoolRules.MemberRow membership = schools.membership(caller.id());
        if (membership != null && membership.active()) {
            SchoolRules.SchoolRow school = schools.school(membership.schoolId());
            if (school != null && school.active() && school.rankingEnabled()) {
                scopes.add(new Scope("school", school.id(), school.name()));
            }
        }
        for (GameBoardStore.ClassRow row : store.classesOf(caller.id())) scopes.add(new Scope("class", row.id(), row.name()));
        return new Scopes(scopes);
    }

    public record Scope(String kind, UUID id, String name) {}

    public record Scopes(List<Scope> scopes) {}
}
