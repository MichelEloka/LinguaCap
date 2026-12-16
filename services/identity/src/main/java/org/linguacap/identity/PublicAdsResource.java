package org.linguacap.identity;

import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import org.linguacap.common.Actor;

/**
 * Publicités des pages publiques (EVO-090) : emplacements actifs pour les visiteurs sans compte (fiches gratuites
 * « Apprendre l'allemand »), selon le réglage général tenu par qui a le droit « Régler les publicités ». Lecture sans
 * session, relayée par la passerelle (acteur anonyme) ; aucune donnée personnelle.
 */
@Path("/v1/public/ads")
@Produces(MediaType.APPLICATION_JSON)
public class PublicAdsResource {
    @Inject Actor actor;
    @Inject IdentityStore store;

    @GET
    public PublicAds ads() {
        actor.id();
        return new PublicAds(store.adSettings().publicPlacements());
    }

    /** placements : emplacements publics où une annonce peut paraître (vide quand la plateforme ou l'emplacement est coupé). */
    public record PublicAds(List<String> placements) {}
}
