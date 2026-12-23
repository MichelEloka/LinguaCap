package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.linguacap.assessment.MatchRules.Room;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Parties rapides (EVO-141), défis en direct et quiz en solo (EVO-154), longueur des quiz (EVO-155) : questions de 15 s,
 * au déroulé du quiz en direct sans animateur ; la partie se joue par {@code /v1/live/games/{gameId}} une fois lancée.
 * <ul>
 *   <li>{@code POST /v1/live/matches} { clientId, questionCount? 5|10|20, opponentId? } : sans opponentId, rejoint la
 *   salle en attente du niveau (sa longueur), sinon en lance une (201) ; avec opponentId, défi en direct à ce camarade
 *   (même école ou classe commune) au niveau le plus bas des deux, 2 minutes pour accepter ;</li>
 *   <li>{@code POST /v1/live/matches/solo} { clientId, questionCount? } : quiz seul (salle déjà commencée, gameId) ;</li>
 *   <li>{@code POST /{id}/wait} : battement de l'écran d'attente (toutes les 3 s ; un joueur sans battement depuis 20 s a
 *   quitté la salle) ; {@code GET /{id}} : lecture ; {@code POST /{id}/leave} : annuler ;</li>
 *   <li>{@code POST /{id}/ghost} : après 2 minutes seul, partie contre le parcours enregistré d'un vrai joueur ;</li>
 *   <li>{@code GET /{id}/invitation} et {@code POST /{id}/join} : lien d'une invitation (salle ouverte, complète ou
 *   terminée : l'écran propose alors d'en lancer une) ; pour un défi, accepter ; {@code POST /{id}/decline} : refuser un
 *   défi (le lanceur est prévenu).</li>
 * </ul>
 */
@Path("/v1/live/matches")
@Produces(MediaType.APPLICATION_JSON)
public class LiveMatchResource {
    static final String NOT_A_CLASSMATE = "Vous ne pouvez défier en direct qu’un élève de votre école ou d’une de vos classes.";

    @Inject Actor actor;
    @Inject LiveLearners learners;
    @Inject LiveMatchStore matches;
    @Inject LiveQuestions questions;
    @Inject LiveCircles circles;

    static OffsetDateTime now() {
        return LiveGameResource.now();
    }

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response launch(JsonNode body) {
        LiveLearners.Learner learner = learners.placed(actor.id());
        UUID clientId = body == null ? null : LiveRules.uuid(body.path("clientId").asText(null));
        int length = MatchRules.length(body != null && body.hasNonNull("questionCount") ? body.path("questionCount").asInt() : null);
        UUID opponentId = body == null || !body.hasNonNull("opponentId") ? null : LiveRules.uuid(body.path("opponentId").asText(null));
        if (body != null && body.hasNonNull("opponentId") && opponentId == null) throw HttpError.badRequest("opponentId invalide.");
        if (opponentId != null) return duel(learner, opponentId, length, clientId);
        LiveMatchStore.Pass pass = matches.launch(learner, null, clientId, now());
        if (pass == null) {
            pass = matches.launch(learner, questions.generate(learner.id(), learner.level(), length, MatchRules.SECONDS),
                    clientId, now());
        }
        return Response.status(pass.created() ? 201 : 200).entity(view(pass.room(), learner.id(), pass.invited(), now())).build();
    }

    /** Défi en direct : camarade élève de la même école ou d'une classe commune, avec un niveau ; 404 sinon. */
    private Response duel(LiveLearners.Learner learner, UUID opponentId, int length, UUID clientId) {
        if (opponentId.equals(learner.id())) throw HttpError.badRequest("Choisissez un camarade à défier.");
        LiveLearners.Learner opponent;
        try {
            opponent = learners.learner(opponentId);
        } catch (WebApplicationException refused) {
            if (refused.getResponse().getStatus() >= 500) throw refused;
            throw HttpError.notFound(NOT_A_CLASSMATE);
        }
        if (!circles.shares(learner.id(), opponentId)) throw HttpError.notFound(NOT_A_CLASSMATE);
        if (opponent.level() == null) {
            throw HttpError.conflict(opponent.name() + " n’a pas encore de parcours : envoyez-lui plutôt un défi en différé.");
        }
        String level = MatchRules.duelLevel(learner.level(), opponent.level());
        LiveMatchStore.Pass pass = matches.duel(learner, new LiveMatchStore.Opponent(opponentId, opponent.name()), level,
                questions.generate(learner.id(), level, length, MatchRules.SECONDS), clientId, now());
        return Response.status(pass.created() ? 201 : 200).entity(view(pass.room(), learner.id(), null, now())).build();
    }

    /** Quiz en solo de la longueur choisie (201 ; 200 si clientId est rejoué) : la partie commence après 5 s. */
    @POST
    @Path("/solo")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response solo(JsonNode body) {
        LiveLearners.Learner learner = learners.placed(actor.id());
        UUID clientId = body == null ? null : LiveRules.uuid(body.path("clientId").asText(null));
        int length = MatchRules.length(body != null && body.hasNonNull("questionCount") ? body.path("questionCount").asInt() : null);
        LiveMatchStore.Pass pass = matches.solo(learner,
                questions.generate(learner.id(), learner.level(), length, MatchRules.SECONDS), clientId, now());
        return Response.status(pass.created() ? 201 : 200).entity(view(pass.room(), learner.id(), null, now())).build();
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

    /**
     * Invitation : salle ouverte, complète ou terminée (sans joueurs ni noms) ; réservée aux élèves du niveau ; un défi en
     * direct, à son lanceur et au camarade défié (avec le nom du lanceur et l'heure limite).
     */
    @GET
    @Path("/{id}/invitation")
    public InvitationView invitation(@PathParam("id") UUID id) {
        LiveLearners.Learner learner = learners.learner(actor.id());
        Room room = matches.invitation(id);
        OffsetDateTime now = now();
        if (MatchRules.SOLO.equals(room.kind()) || !MatchRules.party(room, learner.id())) throw HttpError.notFound(LiveMatchStore.NOT_FOUND);
        if (!room.duel() && !room.levelCode().equals(learner.level())) throw HttpError.notFound(LiveMatchStore.NOT_FOUND);
        MatchRules.Seat launcher = room.seat(room.launcherId());
        OffsetDateTime acceptBy = MatchRules.acceptBy(room);
        return new InvitationView(room.id(), room.levelCode(), MatchRules.invitation(room, learner.id(), now),
                room.present(now), room.maxPlayers(), room.gameId() != null && room.seat(learner.id()) != null
                ? room.gameId() : null, room.kind(), room.questionCount(), MatchRules.SECONDS,
                room.duel() && launcher != null ? launcher.name() : null, acceptBy == null ? null : acceptBy.toString(),
                room.duel() ? room.status() : null, now.toString());
    }

    @POST
    @Path("/{id}/join")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView join(@PathParam("id") UUID id, JsonNode ignored) {
        LiveLearners.Learner learner = learners.learner(actor.id());
        OffsetDateTime now = now();
        Room peek = matches.invitation(id);
        if (!peek.duel() && learner.level() == null) throw HttpError.conflict(LiveLearners.NO_LEVEL);
        LiveMatchStore.Pass pass = matches.join(id, learner, now);
        return view(pass.room(), learner.id(), pass.invited(), now);
    }

    /** Refus d'un défi en direct par le camarade défié (le lanceur est prévenu). */
    @POST
    @Path("/{id}/decline")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView decline(@PathParam("id") UUID id, JsonNode ignored) {
        LiveLearners.Learner learner = learners.learner(actor.id());
        OffsetDateTime now = now();
        return view(matches.decline(id, learner.id(), learner.name(), now), learner.id(), null, now);
    }

    static MatchView view(Room room, UUID viewerId, String invited, OffsetDateTime now) {
        List<Seat> seats = room.seats().stream().filter(seat -> seat.present(now) || !room.waiting() && seat.leftAt() == null)
                .map(seat -> new Seat(seat.name(), seat.playerId().equals(viewerId))).toList();
        OffsetDateTime startsAt = MatchRules.startsAt(room, now);
        OffsetDateTime ghostAt = MatchRules.ghostAt(room);
        OffsetDateTime acceptBy = MatchRules.acceptBy(room);
        Opponent opponent = null;
        if (room.duel()) {
            boolean launcher = room.launcherId().equals(viewerId);
            UUID otherId = launcher ? room.inviteeId() : room.launcherId();
            MatchRules.Seat other = room.seat(otherId);
            String name = other != null ? other.name() : launcher ? room.inviteeName() : null;
            opponent = new Opponent(otherId, name == null || name.isBlank() ? "Votre camarade" : name,
                    launcher ? "invitee" : "launcher");
        }
        boolean waitingQuick = room.waiting() && MatchRules.QUICK.equals(room.kind());
        return new MatchView(room.id(), room.levelCode(), room.status(), MatchRules.stage(room, now), seats,
                room.present(now), MatchRules.MIN_PLAYERS, room.maxPlayers(), room.questionCount(), MatchRules.SECONDS,
                room.createdAt().toString(), now.toString(), startsAt == null ? null : startsAt.toString(),
                waitingQuick ? room.createdAt().plus(MatchRules.OFFLINE_AFTER).toString() : null,
                ghostAt == null ? null : ghostAt.toString(), MatchRules.ghostOffered(room, now),
                room.seat(viewerId) != null ? room.gameId() : null, room.ghost(), invited,
                (int) MatchRules.SEEN_TTL.toSeconds(), room.kind(), opponent, acceptBy == null ? null : acceptBy.toString(),
                "quiz");
    }

    public record Seat(String name, boolean me) {}

    /** Camarade d'un défi en direct, vu de l'autre joueur : role invitee (le lanceur lit) ou launcher (le défié lit). */
    public record Opponent(UUID id, String name, String role) {}

    /**
     * stage : searching, online (connectés invités), offline (push envoyés), ghost (partie enregistrée proposée), filling
     * (2 joueurs ou plus, départ à startsAt), invited (défi en attente du camarade), puis started, cancelled, expired,
     * declined, missed ; invited : invitation faite par cet appel ; kind : quick, duel, solo ; opponent : l'autre joueur
     * d'un défi (sinon null) ; acceptBy : fin du délai d'un défi en attente ; game : « quiz » (les parties en direct des
     * autres jeux ont la même forme chez Apprentissage).
     */
    public record MatchView(UUID id, String levelCode, String status, String stage, List<Seat> players, int present,
                            int minPlayers, int maxPlayers, int questionCount, int questionSeconds, String createdAt,
                            String serverTime, String startsAt, String offlineInvitesAt, String ghostAt,
                            boolean ghostAvailable, UUID gameId, boolean againstRecordedRun, String invited,
                            int presenceSeconds, String kind, Opponent opponent, String acceptBy, String game) {}

    /**
     * state : open, full, ended, joined (déjà dans la salle) ; kind et questionCount : sorte et longueur de la salle (vues
     * avant d'accepter) ; launcherName et acceptBy : défi en direct seulement ; duelStatus : état d'un défi (waiting,
     * started, declined, missed, cancelled), sinon null.
     */
    public record InvitationView(UUID id, String levelCode, String state, int present, int maxPlayers, UUID gameId,
                                 String kind, int questionCount, int questionSeconds, String launcherName, String acceptBy,
                                 String duelStatus, String serverTime) {}
}
