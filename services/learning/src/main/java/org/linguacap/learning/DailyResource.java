package org.linguacap.learning;

import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Défi LinguaKlar du jour (EVO-161). Élèves : défis ouverts de leur niveau et ceux des 7 derniers jours, classement du
 * niveau (« Prénom I. »), une partie par défi (manche ordinaire des jeux : réponses et fin par
 * {@code /v1/learning/games/rounds/...}). Administration (droit « Quiz LinguaKlar ») : réservoirs des niveaux, aperçu
 * d'un envoi (éléments tirés, retraits), programmation et annulation.
 */
@Path("/v1/learning/daily-challenges")
@Produces(MediaType.APPLICATION_JSON)
public class DailyResource {
    @Inject Actor actor;
    @Inject DailyService daily;
    @Inject LexiconContent lexicons;

    /** Défis de mon niveau : ouverts (celui du jour d'abord) et fermés depuis 7 jours, avec ma partie et le podium. */
    @GET
    public DailyService.Overview overview() {
        return daily.overview(actor.id());
    }

    /** Un défi et le classement du niveau (50 premiers, et ma place). */
    @GET
    @Path("/{challengeId}")
    public DailyService.Detail detail(@PathParam("challengeId") String challengeValue) {
        return daily.detail(actor.id(), id(challengeValue));
    }

    /**
     * Ma partie d'un défi ouvert de mon niveau : 201 et sa manche ; 200 et la même manche pour reprendre une partie en
     * cours ; 409 si le défi est fermé, pas encore ouvert, annulé, d'un autre niveau, ou déjà joué. EVO-147 : Écoute, Écrire
     * le mot et Paires cachées y portent le son du cours de leurs mots (adresse temporaire de Médias).
     */
    @POST
    @Path("/{challengeId}/play")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response play(@PathParam("challengeId") String challengeValue, PlayRequest request) {
        UUID challengeId = id(challengeValue);
        UUID clientId = request == null ? null : ChallengeRules.uuid(request.clientId());
        if (clientId == null) throw HttpError.badRequest("clientId invalide.");
        Object[] started = daily.play(actor.id(), challengeId, clientId);
        // EVO-147 : Écoute, Écrire le mot et Paires cachées servent le son du cours de leurs mots (jeton de l'élève relayé).
        GameResource.GameRound view = (GameResource.GameRound) started[0];
        GameStore.RoundRow round = (GameStore.RoundRow) started[2];
        if (GameResource.soundedGame(round.game())) view = GameResource.withSounds(lexicons, view, round);
        return Response.status((Boolean) started[1] ? Response.Status.CREATED : Response.Status.OK).entity(view).build();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Administration

    /** Niveaux publiés (réservoir, jeux possibles) et défis à venir, ouverts ou fermés depuis 30 jours. */
    @GET
    @Path("/admin")
    public DailyService.AdminOverview admin() {
        return daily.admin(actor.id());
    }

    /** Aperçu d'un envoi : un tirage par niveau (corrigé compris), à garder ou retirer avant la programmation. */
    @POST
    @Path("/admin/preview")
    @Consumes(MediaType.APPLICATION_JSON)
    public DailyService.Preview preview(DailyService.PreviewRequest request) {
        return daily.preview(actor.id(), request);
    }

    /** Programme les tirages gardés de l'aperçu : ouverture (maintenant ou dans les 60 jours), durée 1 h à 7 jours. */
    @POST
    @Path("/admin")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response schedule(DailyService.ScheduleRequest request) {
        List<DailyService.AdminChallenge> scheduled = daily.schedule(actor.id(), request);
        return Response.status(Response.Status.CREATED).entity(new Scheduled(scheduled)).build();
    }

    /** Annule un défi à venir ou ouvert ; ses élèves sont prévenus s'il était annoncé. */
    @POST
    @Path("/admin/{challengeId}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public DailyService.AdminChallenge cancel(@PathParam("challengeId") String challengeValue) {
        return daily.cancel(actor.id(), id(challengeValue));
    }

    public record PlayRequest(String clientId) {}

    public record Scheduled(List<DailyService.AdminChallenge> challenges) {}

    private static UUID id(String value) {
        UUID id = ChallengeRules.uuid(value);
        if (id == null) throw HttpError.notFound(DailyRules.NOT_FOUND);
        return id;
    }
}
