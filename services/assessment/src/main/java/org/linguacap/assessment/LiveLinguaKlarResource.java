package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.assessment.LiveGameResource.PlayerView;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Quiz « LinguaKlar » (EVO-140) : quiz au nom de LinguaKlar, ouverts à tous les élèves d'un niveau, sans animateur
 * (questions minutées). Calendrier lundi, mercredi et vendredi à 19 h (Paris) ; programmation par l'administration
 * (droit délégable « quizzes.linguaklar »). La partie se joue ensuite par les routes de {@code /v1/live/games/{id}}
 * (lecture, réponses, résultats), comme un quiz en direct.
 * <ul>
 *   <li>{@code GET /v1/live/linguaklar} : quiz du niveau de l'élève (à venir, en cours, terminés depuis moins de 7 jours),
 *   prochain créneau ; le quiz du créneau en cours est créé s'il manque (rattrapage).</li>
 *   <li>{@code POST /{id}/join} : arrivée dans le direct ; {@code POST /{id}/replay} : rejeu solitaire (7 jours) ;
 *   {@code GET /{id}/rankings} : classement du direct et classement des rejeux, à part.</li>
 *   <li>Administration : {@code GET /admin}, {@code POST /admin/preview}, {@code POST /admin},
 *   {@code POST /admin/{id}/cancel}.</li>
 * </ul>
 */
@Path("/v1/live/linguaklar")
@Produces(MediaType.APPLICATION_JSON)
public class LiveLinguaKlarResource {
    private static final Logger LOG = Logger.getLogger(LiveLinguaKlarResource.class);

    @Inject Actor actor;
    @Inject LiveLearners learners;
    @Inject LiveLinguaKlarStore quizzes;
    @Inject LiveStore store;
    @Inject LiveCircles circles;
    @Inject LiveQuestions questions;
    @Inject LiveViews views;
    @Inject ObjectMapper json;

    static OffsetDateTime now() {
        return LiveGameResource.now();
    }

    /** Quiz du niveau de l'élève ; niveau vide (sans parcours ouvert) : liste vide. */
    @GET
    public Overview overview() {
        LiveLearners.Learner learner = learners.learner(actor.id());
        OffsetDateTime now = now();
        if (learner.level() == null) return new Overview(null, schedule(), null, null, List.of());
        ensureSlot(learner.id(), learner.level(), now);
        quizzes.announceDue(now);
        List<Game> games = quizzes.levelGames(learner.level(), now).stream()
                .map(game -> !game.ended() && game.auto().startsAt() != null && !now.isBefore(game.auto().startsAt())
                        ? store.settle(game.id(), learner.id(), now) : game)
                .toList();
        List<UUID> ids = games.stream().map(Game::id).toList();
        LiveLinguaKlarStore.Mine mine = quizzes.mine(ids, learner.id());
        Map<UUID, Integer> counts = store.playerCounts(ids);
        OffsetDateTime slot = LiveSchedule.nextSlot(now);
        OffsetDateTime next = games.stream().anyMatch(game -> slot.equals(game.auto().slotAt()))
                ? LiveSchedule.nextSlot(slot.plus(LiveSchedule.LATE_LIMIT)) : slot;
        return new Overview(learner.level(), schedule(), next.toString(), LiveSchedule.opensAt(next).toString(),
                games.stream().map(game -> view(game, mine, counts.getOrDefault(game.id(), 0), now)).toList());
    }

    /** Arrivée dans le direct (salle ouverte 15 minutes avant) : vue du joueur, puis /espace/quiz/jouer/{id}. */
    @POST
    @Path("/{id}/join")
    @Consumes(MediaType.APPLICATION_JSON)
    public PlayerView join(@PathParam("id") UUID id, JsonNode ignored) {
        LiveLearners.Learner learner = learners.placed(actor.id());
        OffsetDateTime now = now();
        LiveStore.Joined joined = quizzes.join(id, learner, now);
        return views.player(store.game(id), joined.player(), now);
    }

    /** Rejeu solitaire (201 ; 200 pour un rejeu déjà lancé et pas fini). */
    @POST
    @Path("/{id}/replay")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response replay(@PathParam("id") UUID id, JsonNode ignored) {
        LiveLearners.Learner learner = learners.placed(actor.id());
        OffsetDateTime now = now();
        LiveStore.Joined joined = quizzes.replay(id, learner, now);
        boolean created = joined.game().createdAt() != null && !joined.game().createdAt().isBefore(now.minusSeconds(1));
        return Response.status(created ? 201 : 200).entity(views.player(joined.game(), joined.player(), now)).build();
    }

    /** Classement du direct et classement des rejeux (jamais mêlés) : 10 premiers et la ligne de l'élève. */
    @GET
    @Path("/{id}/rankings")
    public Rankings rankings(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        Game game = quizzes.quiz(id);
        if (!learners.isOrganizer(callerId)) {
            LiveLearners.Learner learner = learners.learner(callerId);
            if (!game.levelCode().equals(learner.level())) throw HttpError.notFound(LiveLinguaKlarStore.NOT_FOUND);
        }
        game = game.ended() ? game : store.settle(id, callerId, now());
        LiveLinguaKlarStore.Boards boards = quizzes.boards(id);
        return new Rankings(game.id(), game.title(), game.levelCode(), status(game), start(game),
                game.finishedAt() == null ? null : game.finishedAt().toString(),
                LiveAuto.ranking(boards.live(), Set.of(), callerId, LiveLinguaKlarStore.TOP),
                LiveAuto.ranking(boards.replays(), Set.of(), callerId, LiveLinguaKlarStore.TOP));
    }

    // ——— Administration (droit « quizzes.linguaklar ») ———

    @GET
    @Path("/admin")
    public AdminOverview admin() {
        learners.organizer(actor.id());
        OffsetDateTime now = now();
        quizzes.announceDue(now);
        List<Game> games = quizzes.adminGames(now).stream()
                .map(game -> !game.ended() && !now.isBefore(game.auto().startsAt()) ? store.settle(game.id(), null, now) : game)
                .toList();
        List<UUID> ids = games.stream().map(Game::id).toList();
        Map<UUID, Integer> counts = store.playerCounts(ids);
        Map<UUID, Integer> replays = quizzes.replayCounts(ids);
        List<String> levels;
        try {
            levels = List.copyOf(circles.publishedLevels(actor.id()).keySet());
        } catch (WebApplicationException unavailable) {
            levels = List.of();
        }
        OffsetDateTime next = LiveSchedule.nextSlot(now);
        return new AdminOverview(levels, schedule(), next.toString(), games.stream().map(game -> new AdminGame(game.id(),
                game.title(), game.levelCode(), status(game), start(game), game.auto().slotAt() != null, game.count(),
                game.questions().isEmpty() ? LiveSchedule.SECONDS : game.questions().get(0).duration(game.defaultSeconds()),
                counts.getOrDefault(game.id(), 0), replays.getOrDefault(game.id(), 0),
                LiveRules.LOBBY.equals(game.status()) && now.isBefore(game.auto().startsAt()))).toList());
    }

    /** Questions proposées par LinguaKlar à partir du cours publié du niveau (brouillon, rien n'est enregistré). */
    @POST
    @Path("/admin/preview")
    @Consumes(MediaType.APPLICATION_JSON)
    public ObjectNode preview(JsonNode body) {
        UUID organizer = learners.organizer(actor.id());
        if (body == null || !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        String level = LiveRules.level(body.path("levelCode").asText(null));
        int count = count(body);
        int seconds = seconds(body);
        ObjectNode result = json.createObjectNode();
        result.set("questions", LiveRules.questionsJson(json, questions.generate(organizer, level, count, seconds), true));
        return result;
    }

    /** Programmation d'un quiz LinguaKlar : 201 (200 si clientId est rejoué). */
    @POST
    @Path("/admin")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response schedule(JsonNode body) {
        UUID organizer = learners.organizer(actor.id());
        if (body == null || !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        OffsetDateTime now = now();
        String level = LiveRules.level(body.path("levelCode").asText(null));
        OffsetDateTime startsAt;
        try {
            startsAt = body.hasNonNull("startsAt") ? OffsetDateTime.parse(body.path("startsAt").asText()) : null;
        } catch (DateTimeParseException invalid) {
            throw HttpError.badRequest("Date du quiz illisible.");
        }
        startsAt = LiveSchedule.adminStart(startsAt, now);
        String title = body.hasNonNull("title") && !body.path("title").asText("").isBlank()
                ? LiveRules.title(body.path("title").asText()) : LiveSchedule.title(level);
        int seconds = seconds(body);
        List<Question> chosen = body.path("questions").isArray() && !body.path("questions").isEmpty()
                ? LiveRules.questions(body.path("questions")).stream().map(question -> new Question(question.kind(),
                        question.prompt(), question.options(), question.correctIds(), seconds, question.points(),
                        question.explanation(), question.sourceRef())).toList()
                : questions.generate(organizer, level, count(body), seconds);
        if (chosen.isEmpty()) throw HttpError.badRequest("Ajoutez au moins une question.");
        LiveLinguaKlarStore.Scheduled scheduled = quizzes.schedule(level, title, chosen, startsAt, organizer,
                LiveRules.uuid(body.path("clientId").asText(null)), now);
        Game game = scheduled.game();
        return Response.status(scheduled.created() ? 201 : 200).entity(new AdminGame(game.id(), game.title(), game.levelCode(),
                status(game), start(game), false, game.count(), seconds, 0, 0, LiveRules.LOBBY.equals(game.status()))).build();
    }

    @POST
    @Path("/admin/{id}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminGame cancel(@PathParam("id") UUID id, JsonNode ignored) {
        learners.organizer(actor.id());
        Game game = quizzes.cancel(id, now());
        return new AdminGame(game.id(), game.title(), game.levelCode(), status(game), start(game),
                game.auto().slotAt() != null, game.count(), game.questions().get(0).duration(game.defaultSeconds()), 0, 0, false);
    }

    // ——— Calendrier ———

    /**
     * Quiz du créneau en cours (de 18 h 45 à 19 h 20 un jour de quiz) pour ce niveau, créé s'il manque : rattrapage du
     * traitement de 15 minutes, au mieux (une indisponibilité du Catalogue laisse la page s'afficher).
     */
    void ensureSlot(UUID actorId, String level, OffsetDateTime now) {
        OffsetDateTime slot = LiveSchedule.dueSlot(now);
        if (slot == null || quizzes.slotTaken(level, slot)) return;
        try {
            List<Question> chosen = questions.generate(actorId, level, LiveSchedule.QUESTIONS, LiveSchedule.SECONDS);
            quizzes.ensureSlot(level, slot, chosen, now);
        } catch (WebApplicationException unavailable) {
            LOG.warnf("LinguaKlar quiz %s not created (HTTP %d)", level, unavailable.getResponse().getStatus());
        }
    }

    static Schedule schedule() {
        return new Schedule(LiveSchedule.DAY_NAMES, "19:00", LiveSchedule.ZONE.getId(), LiveSchedule.QUESTIONS,
                LiveSchedule.SECONDS, (int) LiveSchedule.OPEN_BEFORE.toMinutes(), (int) LiveAuto.REPLAY_WINDOW.toDays());
    }

    private static int count(JsonNode body) {
        int count = body.path("questionCount").asInt(LiveSchedule.QUESTIONS);
        if (count < 5 || count > 20) throw HttpError.badRequest("Un quiz LinguaKlar compte de 5 à 20 questions.");
        return count;
    }

    private static int seconds(JsonNode body) {
        int seconds = body.path("questionSeconds").asInt(LiveSchedule.SECONDS);
        if (seconds < 10 || seconds > 60) throw HttpError.badRequest("Chaque question dure de 10 à 60 secondes.");
        return seconds;
    }

    /** État affiché : scheduled (salle pas encore ouverte), open, running, finished, cancelled. */
    static String status(Game game) {
        return switch (game.status()) {
            case LiveRules.LOBBY -> game.auto().announcedAt() == null ? "scheduled" : "open";
            case LiveRules.FINISHED, LiveRules.CANCELLED -> game.status();
            default -> "running";
        };
    }

    private static String start(Game game) {
        return game.auto().startsAt() == null ? null : game.auto().startsAt().toString();
    }

    private LevelGame view(Game game, LiveLinguaKlarStore.Mine mine, int players, OffsetDateTime now) {
        String status = status(game);
        boolean joined = mine.played().contains(game.id());
        boolean late = !LiveRules.LOBBY.equals(game.status()) && game.index() >= game.count() - 1;
        boolean canJoin = ("open".equals(status) || "running".equals(status)) && (joined || !late);
        Game mineReplay = mine.replays().get(game.id());
        boolean replayable = LiveRules.FINISHED.equals(game.status()) && LiveAuto.replayOpen(game.finishedAt(), now)
                && !joined && (mineReplay == null || !mineReplay.ended());
        OffsetDateTime until = LiveRules.FINISHED.equals(game.status()) ? LiveAuto.replayUntil(game.finishedAt()) : null;
        Replay replay = new Replay(replayable, until == null ? null : until.toString(),
                mineReplay == null ? null : mineReplay.id(), mineReplay == null ? null : mineReplay.ended() ? "finished" : "playing");
        return new LevelGame(game.id(), game.title(), game.levelCode(), status, start(game),
                game.auto().startsAt() == null ? null : LiveSchedule.opensAt(game.auto().startsAt()).toString(),
                game.finishedAt() == null ? null : game.finishedAt().toString(), game.count(), players,
                game.auto().slotAt() != null, joined, canJoin, replay);
    }

    public record Schedule(List<String> days, String time, String zone, int questionCount, int questionSeconds,
                           int opensMinutesBefore, int replayDays) {}

    public record Replay(boolean available, String until, UUID gameId, String status) {}

    public record LevelGame(UUID id, String title, String levelCode, String status, String startsAt, String opensAt,
                            String finishedAt, int questionCount, int players, boolean scheduled, boolean joined,
                            boolean canJoin, Replay replay) {}

    public record Overview(String levelCode, Schedule schedule, String nextSlotAt, String nextOpensAt, List<LevelGame> games) {}

    public record Rankings(UUID id, String title, String levelCode, String status, String startsAt, String finishedAt,
                           LiveAuto.Ranking live, LiveAuto.Ranking replays) {}

    public record AdminGame(UUID id, String title, String levelCode, String status, String startsAt, boolean scheduled,
                            int questionCount, int questionSeconds, int players, int replays, boolean canCancel) {}

    public record AdminOverview(List<String> levels, Schedule schedule, String nextSlotAt, List<AdminGame> games) {}
}
