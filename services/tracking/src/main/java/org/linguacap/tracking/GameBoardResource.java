package org.linguacap.tracking;

import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.ExchangeRules.Caller;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;
import org.linguacap.tracking.SchoolRules.View;

/**
 * Classement d'un jeu dans une école (EVO-121, lot B) : membres actifs de l'école et administration, comme le
 * classement de l'école (409 si l'école l'a désactivé ou si elle est suspendue). Chemin plus long que
 * {@code SchoolResource} : cette classe l'emporte au routage.
 */
@Path("/v1/schools/{schoolId}/leaderboards")
@Produces(MediaType.APPLICATION_JSON)
public class GameBoardResource {
    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;
    @Inject TrackingSync sync;
    @Inject GameBoards boards;

    /** game (8 jeux, memory par défaut), period : week (défaut), all ou day. */
    @GET
    public GameBoards.GameBoard board(@PathParam("schoolId") String schoolValue, @QueryParam("game") String game,
                                      @QueryParam("period") String period) {
        Caller caller = directory.caller();
        UUID schoolId = ExchangeRules.uuidOrNull(schoolValue);
        if (schoolId == null) throw HttpError.notFound(SchoolRules.NOT_FOUND);
        sync.catchUp();
        SchoolRow school = schools.school(schoolId);
        MemberRow membership = caller.admin() ? null : schools.membership(caller.id());
        View view = SchoolRules.view(caller, school, membership);
        SchoolRules.requireRanking(view);
        List<UUID> learners = schools.activeMembers(schoolId).stream().filter(MemberRow::learner).map(MemberRow::profileId)
                .toList();
        return boards.board(caller, "school", schoolId, school.name(), learners, game, period);
    }
}
