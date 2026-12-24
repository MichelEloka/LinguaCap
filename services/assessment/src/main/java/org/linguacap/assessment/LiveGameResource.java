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
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.linguacap.assessment.LiveRules.Answer;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Player;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.assessment.LiveRules.Scope;
import org.linguacap.assessment.LiveStore.Quiz;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;

/**
 * Parties de quiz en direct (EVO-122) : lancement par un professeur de la classe ou de l'école, code à 6 chiffres,
 * arrivée des élèves du périmètre (« Prénom I. » imposé), étapes conduites par l'animateur, réponses datées par le
 * serveur, état public sans corrigé avant la révélation (envoyé par la base sur le canal « live:<id> » ; cette lecture
 * sert de secours sans canal), résultats. Aucun événement de sortie : la partie ne passe pas par Suivi.
 */
@Path("/v1/live/games")
@Produces(MediaType.APPLICATION_JSON)
public class LiveGameResource {
    private static final Pattern CODE = Pattern.compile("[0-9]{6}");

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject LiveCircles circles;
    @Inject LiveStore store;
    @Inject LiveAccess access;
    @Inject LiveViews views;
    @Inject LiveLearners learners;
    @Inject LiveLinguaKlarStore linguaklar;
    @Inject ObjectMapper json;
    @ConfigProperty(name = "lingua.live.max-players", defaultValue = "60") int maxPlayers;

    static OffsetDateTime now() {
        return OffsetDateTime.now(ZoneOffset.UTC);
    }

    /** Lancement : 201 avec la vue de l'animateur (200 si clientId est rejoué). */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(JsonNode body) {
        UUID hostId = actor.id();
        if (body == null || !body.isObject()) throw HttpError.badRequest("Un objet JSON est attendu.");
        JsonNode me = identities.current(hostId);
        if (!"teacher".equals(me.path("role").asText())) throw HttpError.forbidden(LiveRules.HOST_ONLY);
        JsonNode scopeBody = body.path("scope");
        Scope scope = LiveRules.hostScope(circles.circles(hostId), scopeBody.path("kind").asText(""),
                LiveRules.uuid(scopeBody.path("id").asText(null)));
        Integer requested = body.hasNonNull("questionSeconds") ? body.path("questionSeconds").asInt() : null;
        UUID quizId = LiveRules.uuid(body.path("quizId").asText(null));
        String title;
        String level;
        List<Question> questions;
        int fallback;
        if (quizId != null) {
            Quiz quiz = access.readable(access.caller(hostId).viewer(), quizId);
            if (quiz.archivedAt() != null) throw HttpError.conflict("Ce quiz est archivé : dupliquez-le pour l’animer.");
            title = quiz.title();
            level = quiz.levelCode();
            questions = quiz.questions();
            fallback = LiveRules.seconds(requested, quiz.questionSeconds());
        } else {
            title = LiveRules.title(body.path("title").asText("Quiz en direct"));
            level = LiveRules.level(body.path("levelCode").asText(scope.levelCode() == null ? "A1" : scope.levelCode()));
            questions = LiveRules.questions(body.path("questions"));
            fallback = LiveRules.seconds(requested, LiveRules.DEFAULT_SECONDS);
        }
        if (questions.isEmpty()) throw HttpError.conflict("Ce quiz n’a pas encore de question.");
        List<Question> fixed = questions.stream().map(question -> new Question(question.kind(), question.prompt(),
                question.options(), question.correctIds(), question.duration(fallback), question.points(),
                question.explanation(), question.sourceRef())).toList();
        List<LiveRules.Member> roster = LiveRules.roster(circles.members(hostId, scope.kind(), scope.id()));
        if (roster.isEmpty()) throw HttpError.conflict("Aucun élève dans ce groupe pour le moment.");
        int max = Math.max(1, Math.min(LiveRules.MAX_PLAYERS_CAP, maxPlayers));
        UUID clientId = LiveRules.uuid(body.path("clientId").asText(null));
        LiveStore.Opened opened = store.open(new LiveStore.NewGame(quizId, hostId, scope, title, level, fixed, roster, max,
                clientId), now());
        return Response.status(opened.created() ? 201 : 200).entity(hostView(opened.game(), hostId, true, now())).build();
    }

    /** Parties ouvertes des cercles de l'élève (bandeau « Quiz en direct ») ; liste vide pour un autre compte. */
    @GET
    @Path("/current")
    public CurrentGames current() {
        UUID learnerId = actor.id();
        OffsetDateTime now = now();
        List<CurrentGame> games = new ArrayList<>();
        for (Game game : store.currentFor(learnerId)) {
            if (LiveRules.expiry(game, now) != null) continue;
            boolean joined = store.players(game.id()).stream().anyMatch(player -> player.id().equals(learnerId) && !player.removed());
            boolean late = !LiveRules.LOBBY.equals(game.status()) && game.index() >= game.count() - 1;
            if (late && !joined) continue;
            games.add(new CurrentGame(game.id(), game.title(), game.levelCode(), game.scopeKind(), game.scopeName(),
                    game.status(), game.automatic() ? null : game.code(), joined, game.createdAt().toString(),
                    game.automatic() ? LiveAuto.HOST : null, startsAt(game)));
        }
        // EVO-140 : quiz LinguaKlar du niveau de l'élève dont la salle est ouverte (15 minutes avant) ou qui se joue.
        String level = null;
        try {
            level = learners.level(learnerId);
        } catch (WebApplicationException unavailable) {
            // Apprentissage indisponible : les quiz de la classe et de l'école restent affichés.
        }
        if (level != null) {
            List<Game> open = linguaklar.levelGames(level, now).stream()
                    .filter(game -> !game.ended() && game.auto().announcedAt() != null).toList();
            java.util.Set<UUID> played = linguaklar.mine(open.stream().map(Game::id).toList(), learnerId).played();
            for (Game game : open) {
                if (LiveRules.expiry(game, now) != null) continue;
                boolean joined = played.contains(game.id());
                boolean late = !LiveRules.LOBBY.equals(game.status()) && game.index() >= game.count() - 1;
                if (late && !joined) continue;
                games.add(new CurrentGame(game.id(), game.title(), game.levelCode(), game.scopeKind(), game.scopeName(),
                        game.status(), null, joined, game.createdAt().toString(), LiveAuto.HOST, startsAt(game)));
            }
        }
        return new CurrentGames(games);
    }

    private static String startsAt(Game game) {
        return game.automatic() && game.auto().startsAt() != null ? game.auto().startsAt().toString() : null;
    }

    /** Parties animées par le compte ou de ses classes et de son école ; toutes pour l'administration. */
    @GET
    public GameList list(@QueryParam("scopeKind") String scopeKind, @QueryParam("scopeId") UUID scopeId,
                         @QueryParam("status") String status) {
        UUID callerId = actor.id();
        if (scopeKind != null && !scopeKind.equals("class") && !scopeKind.equals("school")) {
            throw HttpError.badRequest("Périmètre inconnu : class ou school.");
        }
        if (status != null && !List.of("active", "finished", "cancelled").contains(status)) {
            throw HttpError.badRequest("État inconnu : active, finished ou cancelled.");
        }
        JsonNode me = identities.current(callerId);
        String role = me.path("role").asText("");
        boolean admin = "admin".equals(role);
        if (!admin && !"teacher".equals(role)) throw HttpError.forbidden("Les parties passées se consultent par les professeurs.");
        List<Scope> scopes = admin ? List.of() : LiveRules.hostScopes(circles.circles(callerId));
        List<Game> games = store.gamesFor(callerId, scopes, scopeKind, scopeId, status, admin);
        Map<UUID, Integer> counts = store.playerCounts(games.stream().map(Game::id).toList());
        OffsetDateTime now = now();
        return new GameList(games.stream().map(game -> {
            String shown = game.ended() ? game.status() : LiveRules.expiry(game, now) == null ? game.status()
                    : LiveRules.LOBBY.equals(game.status()) ? LiveRules.CANCELLED : LiveRules.FINISHED;
            boolean active = !LiveRules.FINISHED.equals(shown) && !LiveRules.CANCELLED.equals(shown);
            return new GameSummary(game.id(), game.title(), game.levelCode(), shown, scope(game),
                    active && game.hostId().equals(callerId) ? game.code() : null, game.hostId().equals(callerId),
                    counts.getOrDefault(game.id(), 0), game.count(), game.createdAt().toString(),
                    game.startedAt() == null ? null : game.startedAt().toString(),
                    game.finishedAt() == null ? null : game.finishedAt().toString());
        }).toList());
    }

    /** Périmètres où le compte peut lancer une partie (classes où il est professeur, son école). */
    @GET
    @Path("/scopes")
    public ScopeList scopes() {
        UUID callerId = actor.id();
        JsonNode me = identities.current(callerId);
        if (!"teacher".equals(me.path("role").asText())) return new ScopeList(List.of());
        return new ScopeList(LiveRules.hostScopes(circles.circles(callerId)).stream()
                .map(scope -> new ScopeView(scope.kind(), scope.id(), scope.name(), scope.levelCode())).toList());
    }

    /** Vue de l'animateur (ou d'un professeur du périmètre, de l'administration) ou du joueur ; 404 pour tout autre compte. */
    @GET
    @Path("/{id}")
    public Object read(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        OffsetDateTime now = now();
        Game game = store.settle(id, callerId, now);
        if (game.hostId().equals(callerId)) return hostView(game, callerId, true, now);
        Player player = store.players(id).stream().filter(item -> item.id().equals(callerId)).findFirst().orElse(null);
        if (player != null) return playerView(game, player, now);
        if (observer(callerId, game)) return hostView(game, callerId, false, now);
        throw HttpError.notFound("Partie introuvable.");
    }

    /** Arrivée par le code : 404 identique pour un code inconnu et pour un compte hors du périmètre. */
    @POST
    @Path("/join")
    @Consumes(MediaType.APPLICATION_JSON)
    public PlayerView join(JsonNode body) {
        UUID playerId = actor.id();
        String code = body == null ? "" : body.path("code").asText("").replaceAll("\\s", "");
        if (!CODE.matcher(code).matches()) throw HttpError.badRequest("Le code d’une partie compte 6 chiffres.");
        OffsetDateTime now = now();
        LiveStore.Joined joined = store.join(code, playerId, now);
        return playerView(joined.game(), joined.player(), now);
    }

    @POST
    @Path("/{id}/start")
    @Consumes(MediaType.APPLICATION_JSON)
    public HostView start(@PathParam("id") UUID id, JsonNode ignored) {
        UUID hostId = actor.id();
        return hostView(store.act(id, hostId, LiveStore.Action.START, false, now()), hostId, true, now());
    }

    @POST
    @Path("/{id}/next")
    @Consumes(MediaType.APPLICATION_JSON)
    public HostView next(@PathParam("id") UUID id, JsonNode body) {
        UUID hostId = actor.id();
        boolean force = body != null && body.path("force").asBoolean(false);
        return hostView(store.act(id, hostId, LiveStore.Action.NEXT, force, now()), hostId, true, now());
    }

    @POST
    @Path("/{id}/cancel")
    @Consumes(MediaType.APPLICATION_JSON)
    public HostView cancel(@PathParam("id") UUID id, JsonNode ignored) {
        UUID hostId = actor.id();
        return hostView(store.act(id, hostId, LiveStore.Action.CANCEL, false, now()), hostId, true, now());
    }

    /** Réponse : acceptée ou refusée, sans jamais dire si elle est juste avant la révélation. */
    @POST
    @Path("/{id}/answers")
    @Consumes(MediaType.APPLICATION_JSON)
    public AnswerReceipt answer(@PathParam("id") UUID id, JsonNode body) {
        UUID playerId = actor.id();
        if (body == null || !body.path("questionIndex").canConvertToInt() || !body.path("optionId").isTextual()) {
            throw HttpError.badRequest("Indiquez la question et la réponse choisie.");
        }
        int index = body.path("questionIndex").asInt();
        if (index < 0 || index >= LiveRules.MAX_QUESTIONS) throw HttpError.badRequest("Question inconnue.");
        Answer answer = store.answer(id, playerId, index, body.path("optionId").asText(),
                LiveRules.uuid(body.path("clientId").asText(null)), now());
        // EVO-140/141 : sans animateur, la dernière réponse attendue révèle la question tout de suite.
        store.settleAuto(id, now());
        return new AnswerReceipt(true, index, answer.optionId(), answer.answeredAt().toString());
    }

    @POST
    @Path("/{id}/players/{playerId}/remove")
    @Consumes(MediaType.APPLICATION_JSON)
    public HostView remove(@PathParam("id") UUID id, @PathParam("playerId") UUID playerId, JsonNode ignored) {
        UUID hostId = actor.id();
        return hostView(store.remove(id, hostId, playerId, now()), hostId, true, now());
    }

    /**
     * Résultats : l'animateur, les professeurs du périmètre et l'administration voient tout (joueurs, statistiques par
     * question, réponse de chaque joueur à chaque question : EVO-147) ; un joueur voit son résultat (meilleure série
     * comprise), le podium et le corrigé, une fois la partie terminée.
     */
    @GET
    @Path("/{id}/results")
    public Results results(@PathParam("id") UUID id) {
        UUID callerId = actor.id();
        OffsetDateTime now = now();
        Game game = store.settle(id, callerId, now);
        List<Player> players = LiveRules.ranked(store.players(id));
        Player me = players.stream().filter(player -> player.id().equals(callerId)).findFirst().orElse(null);
        boolean staff = game.hostId().equals(callerId) || me == null && observer(callerId, game);
        if (!staff && me == null) throw HttpError.notFound("Partie introuvable.");
        if (!staff && !game.ended()) throw HttpError.conflict("Les résultats seront prêts à la fin de la partie.");
        Map<Integer, Map<UUID, Answer>> answers = store.allAnswers(id);
        List<Player> active = players.stream().filter(player -> !player.removed())
                .sorted(Comparator.comparing(Player::rank, Comparator.nullsLast(Comparator.naturalOrder()))).toList();
        List<PlayerRow> podium = active.stream().filter(player -> player.rank() != null && player.rank() <= LiveRules.PODIUM)
                .map(LiveGameResource::row).toList();
        List<PlayerRow> rows = staff ? players.stream().sorted(Comparator.comparing(Player::rank,
                Comparator.nullsLast(Comparator.naturalOrder()))).map(LiveGameResource::row).toList() : List.of();
        ArrayNode questions = json.createArrayNode();
        int revealed = game.ended() ? game.count() : Math.max(0, game.index() + (LiveRules.QUESTION.equals(game.status()) ? 0 : 1));
        for (int index = 0; index < Math.min(revealed, game.count()); index++) {
            Question question = game.questions().get(index);
            Map<UUID, Answer> given = answers.getOrDefault(index, Map.of());
            ObjectNode item = questions.addObject().put("index", index).put("prompt", question.prompt())
                    .put("kind", question.kind()).put("points", question.points()).put("explanation", question.explanation());
            ArrayNode options = item.putArray("options");
            question.options().forEach(option -> options.addObject().put("id", option.id()).put("label", option.label()));
            ArrayNode correct = item.putArray("correctIds");
            question.correctIds().forEach(correct::add);
            if (staff) {
                ObjectNode distribution = item.putObject("distribution");
                question.options().forEach(option -> distribution.put(option.id(), 0));
                int right = 0;
                for (Answer answer : given.values()) {
                    distribution.put(answer.optionId(), distribution.path(answer.optionId()).asInt() + 1);
                    if (answer.correct()) right++;
                }
                item.put("answered", given.size()).put("correct", right);
                // EVO-147 : réponse de chaque joueur (tableau élève par question du professeur).
                ArrayNode each = item.putArray("answers");
                given.values().stream().sorted(Comparator.comparingLong(Answer::elapsedMs)).forEach(answer -> each.addObject()
                        .put("playerId", answer.playerId().toString()).put("optionId", answer.optionId())
                        .put("correct", answer.correct()).put("points", answer.points()).put("ms", answer.elapsedMs()));
            } else {
                Answer mine = given.get(callerId);
                if (mine == null) item.putNull("myOptionId"); else item.put("myOptionId", mine.optionId());
                item.put("myPoints", mine == null ? 0 : mine.points()).put("myCorrect", mine != null && mine.correct());
            }
        }
        MyResult mine = me == null ? null : new MyResult(me.score(), me.correct(), me.rank(), active.size(), me.removed(),
                LiveRules.bestStreak(callerId, Math.min(revealed, game.count()), answers));
        return new Results(game.id(), game.title(), game.levelCode(), game.status(), scope(game), game.count(),
                game.createdAt().toString(), game.finishedAt() == null ? null : game.finishedAt().toString(),
                staff ? (game.hostId().equals(callerId) ? "host" : "observer") : "player", podium, rows, questions, mine);
    }

    // ——— Vues ———

    /** Professeur du périmètre (classe, école) ou administration : lecture seule de la partie. */
    private boolean observer(UUID callerId, Game game) {
        try {
            JsonNode me = identities.current(callerId);
            if ("admin".equals(me.path("role").asText())) return true;
            if (!"teacher".equals(me.path("role").asText())) return false;
            return LiveRules.hostScopes(circles.circles(callerId)).stream()
                    .anyMatch(scope -> scope.kind().equals(game.scopeKind()) && scope.id().equals(game.scopeId()));
        } catch (WebApplicationException refused) {
            if (refused.getResponse().getStatus() >= 500) throw refused;
            return false;
        }
    }

    private static PlayerRow row(Player player) {
        return new PlayerRow(player.id(), player.name(), player.score(), player.correct(), player.rank(), player.removed(),
                player.joinedAt() == null ? null : player.joinedAt().toString());
    }

    /** Périmètre affiché ; niveau en plus pour un quiz LinguaKlar et une partie rapide (EVO-140/141). */
    static ScopeView scope(Game game) {
        return new ScopeView(game.scopeKind(), game.scopeId(), game.scopeName(), game.automatic() ? game.levelCode() : null);
    }

    /** État public relu, avec l'heure du serveur de cette réponse (décalage d'horloge du client). */
    private JsonNode state(Game game, OffsetDateTime now) {
        return views.state(game, now);
    }

    HostView hostView(Game game, UUID viewerId, boolean control, OffsetDateTime now) {
        List<Player> players = store.players(game.id());
        int answered = LiveRules.QUESTION.equals(game.status()) || LiveRules.REVEAL.equals(game.status())
                ? store.answers(game.id(), game.index()).size() : 0;
        List<PlayerRow> rows = players.stream().map(LiveGameResource::row).toList();
        boolean active = !game.ended();
        return new HostView(game.id(), control ? "host" : "observer", active ? game.code() : null,
                active ? "/espace/quiz/rejoindre?code=" + game.code() : null, game.title(), game.levelCode(), game.status(),
                scope(game), game.count(), state(game, now), rows, answered,
                (int) players.stream().filter(player -> !player.removed()).count(), game.maxPlayers(),
                control && active && game.hostId().equals(viewerId), game.createdAt().toString(),
                game.startedAt() == null ? null : game.startedAt().toString(),
                game.finishedAt() == null ? null : game.finishedAt().toString(), game.expiresAt().toString());
    }

    PlayerView playerView(Game game, Player player, OffsetDateTime now) {
        return views.player(game, player, now);
    }

    public record ScopeView(String kind, UUID id, String name, String levelCode) {}

    public record ScopeList(List<ScopeView> scopes) {}

    /** host : « linguaklar » pour une partie sans animateur (EVO-140/141), null sinon ; startsAt : début prévu. */
    public record CurrentGame(UUID id, String title, String levelCode, String scopeKind, String scopeName, String status,
                              String code, boolean joined, String createdAt, String host, String startsAt) {}

    public record CurrentGames(List<CurrentGame> games) {}

    public record GameSummary(UUID id, String title, String levelCode, String status, ScopeView scope, String code,
                              boolean mine, int players, int questionCount, String createdAt, String startedAt,
                              String finishedAt) {}

    public record GameList(List<GameSummary> games) {}

    public record PlayerRow(UUID playerId, String name, int score, int correct, Integer rank, boolean removed,
                            String joinedAt) {}

    public record HostView(UUID id, String role, String code, String joinPath, String title, String levelCode,
                           String status, ScopeView scope, int questionCount, JsonNode state, List<PlayerRow> players,
                           int answered, int activePlayers, int maxPlayers, boolean canControl, String createdAt,
                           String startedAt, String finishedAt, String expiresAt) {}

    public record MyAnswer(int questionIndex, String optionId, String answeredAt) {}

    public record Me(UUID playerId, String name, int score, int correct, Integer rank, boolean removed, MyAnswer answered) {}

    public record PlayerView(UUID id, String role, String title, String levelCode, String status, ScopeView scope,
                             int questionCount, JsonNode state, Me me) {}

    public record AnswerReceipt(boolean accepted, int questionIndex, String optionId, String answeredAt) {}

    /** Résultat du joueur qui lit ; bestStreak : sa plus longue série de bonnes réponses (EVO-147). */
    public record MyResult(int score, int correct, Integer rank, int players, boolean removed, int bestStreak) {}

    public record Results(UUID id, String title, String levelCode, String status, ScopeView scope, int questionCount,
                          String createdAt, String finishedAt, String viewer, List<PlayerRow> podium,
                          List<PlayerRow> players, ArrayNode questions, MyResult me) {}
}
