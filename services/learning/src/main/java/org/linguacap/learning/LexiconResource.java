package org.linguacap.learning;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Lexique LinguaKlar (EVO-160), administration (droit « Quiz LinguaKlar », 403 sinon) : mots par niveau (cours publiés,
 * équipe, signalements acceptés) avec recherche et filtres, ajout, modification, masquage et rétablissement, réglage d'un
 * mot des cours (thèmes de Stadt, Land, Fluss, masqué), file des signalements « ce mot existe » (accepter, refuser avec
 * un motif). Les signalements des élèves passent par {@code /v1/learning/games/rounds/{roundId}/word-reports}.
 */
@Path("/v1/learning/lexicon")
@Produces(MediaType.APPLICATION_JSON)
public class LexiconResource {
    @Inject Actor actor;
    @Inject LexiconService lexicon;

    /** Mots qui entrent au niveau (100 par page), niveaux, thèmes et motifs de refus. */
    @GET
    public LexiconService.Page page(@QueryParam("level") String level, @QueryParam("source") String source,
                                    @QueryParam("state") String state, @QueryParam("theme") String theme,
                                    @QueryParam("q") String q, @QueryParam("offset") String offset) {
        return lexicon.page(actor.id(), level, source, state, theme, q, offset);
    }

    /** Ajoute un mot de l'équipe (201) ; 409 s'il est déjà au lexique ou dans les cours. */
    @POST
    @Path("/words")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response add(LexiconService.WordRequest request) {
        return Response.status(Response.Status.CREATED).entity(lexicon.add(actor.id(), request)).build();
    }

    /** Modifie un mot de l'équipe ou d'un signalement accepté. */
    @POST
    @Path("/words/{wordId}")
    @Consumes(MediaType.APPLICATION_JSON)
    public LexiconService.Entry update(@PathParam("wordId") String wordValue, LexiconService.WordRequest request) {
        return lexicon.update(actor.id(), id(wordValue), request);
    }

    /** Masque un mot (il ne compte plus dans les jeux à partir de la partie suivante). */
    @POST
    @Path("/words/{wordId}/hide")
    @Consumes(MediaType.APPLICATION_JSON)
    public LexiconService.Entry hide(@PathParam("wordId") String wordValue) {
        return lexicon.state(actor.id(), id(wordValue), Lexicon.HIDDEN);
    }

    /** Rétablit un mot masqué. */
    @POST
    @Path("/words/{wordId}/restore")
    @Consumes(MediaType.APPLICATION_JSON)
    public LexiconService.Entry restore(@PathParam("wordId") String wordValue) {
        return lexicon.state(actor.id(), id(wordValue), Lexicon.ACTIVE);
    }

    /** Règle un mot des cours : thèmes de Stadt, Land, Fluss, masqué ou actif. */
    @POST
    @Path("/course-words")
    @Consumes(MediaType.APPLICATION_JSON)
    public LexiconService.Entry course(LexiconService.CourseRequest request) {
        return lexicon.course(actor.id(), request);
    }

    /** File des signalements en attente (un mot par ligne) et décisions des 30 derniers jours. */
    @GET
    @Path("/reports")
    public LexiconService.Queue reports() {
        return lexicon.reports(actor.id());
    }

    /** Accepte un mot signalé (tous ses signalements) : il entre au lexique du niveau choisi. */
    @POST
    @Path("/reports/{reportId}/accept")
    @Consumes(MediaType.APPLICATION_JSON)
    public LexiconService.Decision accept(@PathParam("reportId") String reportValue, LexiconService.WordRequest request) {
        return lexicon.accept(actor.id(), report(reportValue), request);
    }

    /** Refuse un mot signalé (tous ses signalements), avec un motif de la liste. */
    @POST
    @Path("/reports/{reportId}/refuse")
    @Consumes(MediaType.APPLICATION_JSON)
    public LexiconService.Decision refuse(@PathParam("reportId") String reportValue, LexiconService.RefuseRequest request) {
        return lexicon.refuse(actor.id(), report(reportValue), request);
    }

    private static UUID id(String value) {
        UUID id = ChallengeRules.uuid(value);
        if (id == null) throw HttpError.notFound(LexiconService.NOT_FOUND);
        return id;
    }

    private static UUID report(String value) {
        UUID id = ChallengeRules.uuid(value);
        if (id == null) throw HttpError.notFound("Signalement introuvable.");
        return id;
    }
}
