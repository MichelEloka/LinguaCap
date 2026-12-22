package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.List;
import org.linguacap.tracking.ExchangeRules.Caller;

/**
 * Aide contextuelle (EVO-119) : de temps en temps, une bulle montre où se trouve une fonctionnalité. L'interface choisit
 * l'aide à montrer (catalogue par profil, une par jour et par appareil, jamais pendant une activité) ; Suivi garde les
 * choix de chaque compte, valables sur tous ses appareils : « Revoir l'aide plus tard » (elle revient dans quatre jours),
 * « Je maîtrise déjà : ne plus revoir », aide coupée ou toutes les aides à revoir (profil). Tout compte ouvert.
 */
@Path("/v1/help")
@Produces(MediaType.APPLICATION_JSON)
public class HelpResource {
    @Inject ExchangeDirectory directory;
    @Inject HelpStore store;

    @GET
    public HelpState read() {
        return view(store.state(directory.caller().id()));
    }

    /** Choix pour une aide : later (revient dans quatre jours) ou mastered (ne plus revoir). */
    @PUT
    @Path("/tips/{tipId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public HelpState choose(@PathParam("tipId") String tipIdValue, HelpChoiceRequest request) {
        Caller caller = directory.caller();
        String tipId = HelpRules.tipId(tipIdValue);
        String choice = HelpRules.choice(request == null ? null : request.choice());
        return view(store.choose(caller.id(), tipId, choice, OffsetDateTime.now()));
    }

    /** Aide activée ou coupée (Mon profil). */
    @PUT
    @Path("/settings")
    @Consumes(MediaType.APPLICATION_JSON)
    public HelpState settings(HelpSettingsRequest request) {
        Caller caller = directory.caller();
        boolean enabled = HelpRules.enabled(request == null ? null : request.enabled());
        return view(store.setEnabled(caller.id(), enabled, OffsetDateTime.now()));
    }

    /** « Revoir toutes les aides » : choix effacés, aide activée. */
    @POST
    @Path("/reset")
    @Consumes(MediaType.APPLICATION_JSON)
    public HelpState reset(Object ignored) {
        return view(store.reset(directory.caller().id(), OffsetDateTime.now()));
    }

    static HelpState view(HelpStore.State state) {
        return new HelpState(state.enabled(), MessageResource.instant(state.resetAt()), state.choices().stream()
                .map(choice -> new HelpChoice(choice.tipId(), choice.choice(), MessageResource.instant(choice.until()),
                        MessageResource.instant(choice.updatedAt())))
                .toList());
    }

    public record HelpChoiceRequest(String choice) {}

    public record HelpSettingsRequest(Boolean enabled) {}

    /** Choix d'une aide : until est la date de retour d'une aide remise à plus tard (null pour mastered). */
    public record HelpChoice(String tipId, String choice, String until, String updatedAt) {}

    public record HelpState(boolean enabled, String resetAt, List<HelpChoice> choices) {}
}
