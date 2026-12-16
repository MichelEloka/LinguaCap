package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.UUID;
import org.linguacap.tracking.ExchangeDirectory.Learner;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.SchoolResource.JournalPage;
import org.linguacap.tracking.SchoolStore.JournalQuery;

/**
 * Historique d'un élève (EVO-099, plan §4) : qui a fait quoi sur cet élève (ses propres actions comprises, hors messages
 * entre élèves et réglage du classement, réservés au journal de l'administration), pour son professeur référent, les
 * professeurs de son école et l'administration ; plus récent d'abord, pages de 50 (cursor).
 */
@Path("/v1/learners/{learnerId}/history")
@Produces(MediaType.APPLICATION_JSON)
public class LearnerHistoryResource {
    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;
    @Inject TrackingSync sync;

    @GET
    public JournalPage history(@PathParam("learnerId") String learnerValue, @QueryParam("cursor") String cursorValue) {
        Caller caller = directory.caller();
        UUID learnerId = MessageResource.learnerId(learnerValue);
        var cursor = JournalRules.cursor(cursorValue);
        // Refus avant tout appel à Identités pour un compte qui n'est ni professeur ni administrateur.
        SchoolRules.checkHistory(caller, caller.teacher() ? caller.id() : null, false);
        sync.catchUp();
        if (!caller.admin()) {
            Learner learner = directory.learner(learnerId);
            SchoolRules.checkHistory(caller, learner.teacherId(), learner.schoolTeacher());
        }
        return SchoolResource.page(schools, new JournalQuery(SchoolStore.Scope.LEARNER, learnerId, null, null, null, null,
                null, null), cursor);
    }
}
