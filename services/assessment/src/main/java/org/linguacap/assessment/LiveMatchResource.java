package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.linguacap.assessment.MatchRules.Room;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Parties rapides (EVO-141) : 2 à 4 élèves du même niveau, 10 questions de 15 s, au déroulé du quiz en direct sans
 * animateur ; la partie se joue par {@code /v1/live/games/{gameId}} une fois lancée.
 * <ul>
 *   <li>{@code POST /v1/live/matches} { clientId } : rejoint la salle en attente du niveau, sinon en lance une (201) ;</li>
 *   <li>{@code POST /{id}/wait} : battement de l'écran d'attente (toutes les 3 s ; un joueur sans battement depuis 20 s a
 *   quitté la salle) ; {@code GET /{id}} : lecture ; {@code POST /{id}/leave} : annuler ;</li>
 *   <li>{@code POST /{id}/ghost} : après 2 minutes seul, partie contre le parcours enregistré d'un vrai joueur ;</li>
 *   <li>{@code GET /{id}/invitation} et {@code POST /{id}/join} : lien d'une invitation (salle ouverte, complète ou
 *   terminée : l'écran propose alors d'en lancer une).</li>
 * </ul>
 */
@Path("/v1/live/matches")
@Produces(MediaType.APPLICATION_JSON)
public class LiveMatchResource {
    @Inject Actor actor;
    @Inject LiveLearners learners;
    @Inject LiveMatchStore matches;
    @Inject LiveQuestions questions;

    static OffsetDateTime now() {
        return LiveGameResource.now();
    }

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response launch(JsonNode body) {
        LiveLearners.Learner learner = learners.placed(actor.id());
        UUID clientId = body == null ? null : LiveRules.uuid(body.path("clientId").asText(null));
        LiveMatchStore.Pass pass = matches.launch(learner, null, clientId, now());
        if (pass == null) {
            pass = matches.launch(learner, questions.generate(learner.id(), learner.level(), MatchRules.QUESTIONS,
                    MatchRules.SECONDS), clientId, now());
        }
        return Response.status(pass.created() ? 201 : 200).entity(view(pass.room(), learner.id(), pass.invited(), now())).build();
    }

    @GET
    @Path("/{id}")
    public MatchView read(@PathParam("id") UUID id) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        return view(matches.read(id, playerId, now), playerId, null, now);
    }

    @POST
    @Path("/{id}/wait")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView heartbeat(@PathParam("id") UUID id, JsonNode ignored) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        LiveMatchStore.Pass pass = matches.heartbeat(id, playerId, now);
        return view(pass.room(), playerId, pass.invited(), now);
    }

    @POST
    @Path("/{id}/leave")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView leave(@PathParam("id") UUID id, JsonNode ignored) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        return view(matches.leave(id, playerId, now).room(), playerId, null, now);
    }

    @POST
    @Path("/{id}/ghost")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView ghost(@PathParam("id") UUID id, JsonNode ignored) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        return view(matches.ghost(id, playerId, now).room(), playerId, null, now);
    }

    /** Invitation : salle ouverte, complète ou terminée (sans joueurs ni noms) ; réservée aux élèves du niveau. */
    @GET
    @Path("/{id}/invitation")
    public InvitationView invitation(@PathParam("id") UUID id) {
        LiveLearners.Learner learner = learners.learner(actor.id());
        Room room = matches.invitation(id);
        OffsetDateTime now = now();
        if (!room.levelCode().equals(learner.level())) throw HttpError.notFound(LiveMatchStore.NOT_FOUND);
        return new InvitationView(room.id(), room.levelCode(), MatchRules.invitation(room, learner.id(), now),
                room.present(now), MatchRules.MAX_PLAYERS, room.gameId() != null && room.seat(learner.id()) != null
                ? room.gameId() : null);
    }

    @POST
    @Path("/{id}/join")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView join(@PathParam("id") UUID id, JsonNode ignored) {
        LiveLearners.Learner learner = learners.placed(actor.id());
        OffsetDateTime now = now();
        LiveMatchStore.Pass pass = matches.join(id, learner, now);
        return view(pass.room(), learner.id(), pass.invited(), now);
    }

    static MatchView view(Room room, UUID viewerId, String invited, OffsetDateTime now) {
        List<Seat> seats = room.seats().stream().filter(seat -> seat.present(now) || !room.waiting() && seat.leftAt() == null)
                .map(seat -> new Seat(seat.name(), seat.playerId().equals(viewerId))).toList();
        OffsetDateTime startsAt = MatchRules.startsAt(room, now);
        OffsetDateTime ghostAt = MatchRules.ghostAt(room);
        return new MatchView(room.id(), room.levelCode(), room.status(), MatchRules.stage(room, now), seats,
                room.present(now), MatchRules.MIN_PLAYERS, MatchRules.MAX_PLAYERS, MatchRules.QUESTIONS, MatchRules.SECONDS,
                room.createdAt().toString(), now.toString(), startsAt == null ? null : startsAt.toString(),
                room.waiting() ? room.createdAt().plus(MatchRules.OFFLINE_AFTER).toString() : null,
                ghostAt == null ? null : ghostAt.toString(), MatchRules.ghostOffered(room, now),
                room.seat(viewerId) != null ? room.gameId() : null, room.ghost(), invited,
                (int) MatchRules.SEEN_TTL.toSeconds());
    }

    public record Seat(String name, boolean me) {}

    /**
     * stage : searching, online (connectés invités), offline (push envoyés), ghost (partie enregistrée proposée), filling
     * (2 joueurs ou plus, départ à startsAt), puis started, cancelled, expired ; invited : invitation faite par cet appel.
     */
    public record MatchView(UUID id, String levelCode, String status, String stage, List<Seat> players, int present,
                            int minPlayers, int maxPlayers, int questionCount, int questionSeconds, String createdAt,
                            String serverTime, String startsAt, String offlineInvitesAt, String ghostAt,
                            boolean ghostAvailable, UUID gameId, boolean againstRecordedRun, String invited,
                            int presenceSeconds) {}

    /** state : open, full, ended, joined (déjà dans la salle). */
    public record InvitationView(UUID id, String levelCode, String state, int present, int maxPlayers, UUID gameId) {}
}
