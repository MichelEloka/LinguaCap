package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.SchoolResource.JournalPage;
import org.linguacap.tracking.SchoolStore.JournalQuery;

/**
 * Journal « qui a fait quoi » de l'administration (EVO-099, plan §4) : toutes les actions enregistrées, visibles de tout
 * administrateur, jamais celles du supra administrateur ; plus récentes d'abord, pages de 50 ; filtres actorId,
 * learnerId, schoolId (école concernée ou école de l'auteur), type (type exact ou producteur), from, to, cursor.
 */
@Path("/v1/admin/journal")
@Produces(MediaType.APPLICATION_JSON)
public class JournalResource {
    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;
    @Inject TrackingSync sync;

    @GET
    public JournalPage journal(@QueryParam("actorId") String actorValue, @QueryParam("learnerId") String learnerValue,
                               @QueryParam("schoolId") String schoolValue, @QueryParam("type") String typeValue,
                               @QueryParam("from") String fromValue, @QueryParam("to") String toValue,
                               @QueryParam("cursor") String cursorValue) {
        Caller caller = directory.caller();
        if (!caller.admin()) throw HttpError.forbidden("Le journal est réservé à l’administration.");
        JournalQuery query = new JournalQuery(SchoolStore.Scope.ADMIN, null, JournalRules.optionalId(actorValue, "actorId"),
                JournalRules.optionalId(learnerValue, "learnerId"), JournalRules.optionalId(schoolValue, "schoolId"),
                JournalRules.typeFilter(typeValue), JournalRules.from(fromValue), JournalRules.to(toValue));
        var cursor = JournalRules.cursor(cursorValue);
        sync.catchUp();
        return SchoolResource.page(schools, query, cursor);
    }
}
