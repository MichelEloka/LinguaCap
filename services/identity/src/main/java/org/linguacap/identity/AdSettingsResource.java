package org.linguacap.identity;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.time.OffsetDateTime;
import java.util.Map;

/**
 * Réglage général des publicités (EVO-085), réservé au supra et au chef administrateur : interrupteur de toute la
 * plateforme et emplacements (accueil, bibliotheque, module, examens, cartes). Un changement partiel ne touche que ce
 * qu'il nomme ; chaque compte le reçoit à sa prochaine lecture de GET /me.
 */
@Path("/v1/admin/ads")
@Produces(MediaType.APPLICATION_JSON)
public class AdSettingsResource {
    @Inject Accounts accounts;
    @Inject IdentityStore store;

    @GET
    public AdSettingsView settings() {
        AccountRules.checkAdSettingsReader(accounts.requireAdmin());
        return view(store.adSettings());
    }

    @PUT
    @Consumes(MediaType.APPLICATION_JSON)
    public AdSettingsView update(AdSettingsChange change) {
        Account caller = accounts.requireAdmin();
        Boolean enabled = change == null ? null : change.enabled();
        Map<String, Boolean> placements = change == null ? null : change.placements();
        AccountRules.checkAdSettingsChange(caller, enabled, placements);
        return view(store.updateAdSettings(caller.id(), enabled, placements, accounts.requestId()));
    }

    private static AdSettingsView view(AdSettings settings) {
        return new AdSettingsView(settings.enabled(), settings.placements(), settings.updatedAt());
    }

    /** enabled : interrupteur général ; placements : état voulu de chaque emplacement nommé ; l'un, l'autre ou les deux. */
    public record AdSettingsChange(Boolean enabled, Map<String, Boolean> placements) {}

    /**
     * enabled : annonces de la plateforme actives ; placements : état propre de chaque emplacement (actif ou coupé),
     * gardé quand l'interrupteur général est coupé ; updatedAt : dernier changement, null s'il n'y en a jamais eu.
     */
    public record AdSettingsView(boolean enabled, Map<String, Boolean> placements, OffsetDateTime updatedAt) {}
}
