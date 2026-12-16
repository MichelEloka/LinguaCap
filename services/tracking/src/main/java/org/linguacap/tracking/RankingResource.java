package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeRules.Caller;

/**
 * Réglage du classement de l'élève (EVO-101, plan §5) : se retirer du classement et de la liste des camarades de son
 * école (il s'y voit toujours), ou y revenir. Élèves seulement ; réglage gardé hors de toute école.
 */
@Path("/v1/me/ranking")
@Produces(MediaType.APPLICATION_JSON)
public class RankingResource {
    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;

    /** Réglage courant de l'élève (Mon profil › Préférences). */
    @GET
    public RankingSetting read() {
        return new RankingSetting(schools.hidden(learner().id()));
    }

    @PUT
    @Consumes(MediaType.APPLICATION_JSON)
    public RankingSetting save(RankingSetting request) {
        Caller caller = learner();
        if (request == null || request.hidden() == null) throw HttpError.badRequest("Indiquez hidden (vrai ou faux).");
        return new RankingSetting(schools.setHidden(caller.id(), request.hidden()));
    }

    private Caller learner() {
        Caller caller = directory.caller();
        if (!caller.learner()) throw HttpError.forbidden("Seuls les élèves figurent au classement.");
        return caller;
    }

    public record RankingSetting(Boolean hidden) {}
}
