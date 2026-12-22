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

/**
 * Classement d'un jeu dans une classe (EVO-121, lot B), d'après les classes projetées par le lot A
 * ({@code tracking.classes}, {@code tracking.class_members}) : membres de la classe, professeurs et principal de son
 * école, administration. Chemin plus long que la classe des pages d'une classe du lot A ({@code /v1/classes/{classId}}) :
 * cette classe l'emporte au routage. Avant la fusion du lot A, toute classe est inconnue (404).
 */
@Path("/v1/classes/{classId}/leaderboards")
@Produces(MediaType.APPLICATION_JSON)
public class ClassBoardResource {
    static final String NOT_FOUND = "Classe introuvable.";

    @Inject ExchangeDirectory directory;
    @Inject SchoolStore schools;
    @Inject GameBoardStore store;
    @Inject TrackingSync sync;
    @Inject GameBoards boards;

    @GET
    public GameBoards.GameBoard board(@PathParam("classId") String classValue, @QueryParam("game") String game,
                                      @QueryParam("period") String period) {
        Caller caller = directory.caller();
        UUID classId = ExchangeRules.uuidOrNull(classValue);
        if (classId == null) throw HttpError.notFound(NOT_FOUND);
        sync.catchUp();
        GameBoardStore.ClassRow row = store.classRow(classId);
        if (row == null || !"active".equals(row.status())) throw HttpError.notFound(NOT_FOUND);
        List<GameBoardStore.ClassMember> members = store.classMembers(classId);
        boolean member = members.stream().anyMatch(item -> item.profileId().equals(caller.id()));
        SchoolRules.MemberRow membership = caller.admin() ? null : schools.membership(caller.id());
        boolean schoolTeacher = row.schoolId() != null && membership != null && membership.active() && membership.teacher()
                && row.schoolId().equals(membership.schoolId());
        if (!caller.admin() && !member && !schoolTeacher) {
            throw HttpError.forbidden("Ce classement est réservé aux membres de la classe.");
        }
        List<UUID> learners = members.stream().filter(item -> "learner".equals(item.role()))
                .map(GameBoardStore.ClassMember::profileId).toList();
        return boards.board(caller, "class", classId, row.name(), learners, game, period);
    }
}
