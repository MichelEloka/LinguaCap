package org.linguacap.learning;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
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
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameStore.RoundRow;
import org.linguacap.learning.LiveRaceRules.Room;
import org.linguacap.learning.LiveRaceRules.Runner;
import org.linguacap.learning.PathStore.PathRow;

/**
 * Parties en direct des jeux d'Apprentissage (EVO-154) : Relier les mots, Écrire le mot, Écoute, Contre-la-montre,
 * Paires cachées, Der/die/das chrono, Phrase en désordre (le quiz est chez Évaluations, {@code /v1/live/matches}, avec la
 * même forme de salle). Une fois lancée, la partie est une course : chaque joueur joue sa manche (mêmes éléments, même
 * départ), la termine par {@code POST /v1/learning/games/rounds/{roundId}/finish} (score recalculé, records) et voit
 * l'avancement des autres.
 * <ul>
 *   <li>{@code POST /v1/learning/live/matches} { clientId, game, opponentId? } : partie rapide du jeu (rejoint la salle en
 *   attente du jeu et du niveau, sinon en lance une, 201) ; avec opponentId, défi en direct à ce camarade (même école ou
 *   classe commune), au niveau le plus bas des deux, 2 minutes pour accepter ;</li>
 *   <li>{@code POST /{id}/wait} (battement de l'attente, toutes les 3 s), {@code GET /{id}}, {@code POST /{id}/leave}
 *   (annuler l'attente ou quitter la course), {@code POST /{id}/ghost} (après 2 minutes seul : partie contre le parcours
 *   enregistré d'un vrai joueur du niveau) ;</li>
 *   <li>{@code GET /{id}/invitation}, {@code POST /{id}/join}, {@code POST /{id}/decline} : lien d'une invitation, accepter
 *   ou refuser un défi ;</li>
 *   <li>{@code GET /{id}/race} et {@code POST /{id}/progress} { answers } : la course (ma manche, avancement et classement
 *   de chacun) ; progress envoie mes réponses au fil du jeu (toutes les 2 s au plus tard : battement de la course).</li>
 * </ul>
 */
@Path("/v1/learning/live/matches")
@Produces(MediaType.APPLICATION_JSON)
public class LiveRaceResource {
    static final String NOT_A_CLASSMATE = "Vous ne pouvez défier en direct qu’un élève de votre école ou d’une de vos classes.";
    static final String NO_LEVEL = "Commencez un parcours pour jouer avec les élèves de votre niveau.";
    private static final SecureRandom SEEDS = new SecureRandom();
    /** Modules du niveau lus pour le tirage (tous ceux d'un cours publié). */
    static final int LEVEL_MODULES = 60;

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject CardDeck decks;
    @Inject PathStore paths;
    @Inject Circles circles;
    @Inject LiveRaceStore races;
    @Inject GamePools pools;
    @Inject LexiconService lexicon;

    static OffsetDateTime now() {
        return OffsetDateTime.now(ZoneOffset.UTC);
    }

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response launch(JsonNode body) {
        LiveRaceStore.Learner learner = learner(actor.id());
        String game = LiveRaceRules.game(body == null ? null : body.path("game").asText(null));
        UUID clientId = body == null ? null : ChallengeRules.uuid(body.path("clientId").asText(null));
        UUID opponentId = body == null || !body.hasNonNull("opponentId") ? null : ChallengeRules.uuid(body.path("opponentId").asText(null));
        if (body != null && body.hasNonNull("opponentId") && opponentId == null) throw HttpError.badRequest("opponentId invalide.");
        if (opponentId != null) return duel(learner, opponentId, game, clientId);
        if (learner.level() == null) throw HttpError.conflict(NO_LEVEL);
        LiveRaceStore.Pass pass = races.launch(learner, game, null, clientId, now());
        if (pass == null) pass = races.launch(learner, game, draw(learner, game, learner.level()), clientId, now());
        return Response.status(pass.created() ? 201 : 200).entity(view(pass.room(), learner.id(), pass.invited(), now())).build();
    }

    /** Défi en direct : camarade élève de la même école ou d'une classe commune ; 404 sinon. */
    private Response duel(LiveRaceStore.Learner learner, UUID opponentId, String game, UUID clientId) {
        if (opponentId.equals(learner.id())) throw HttpError.badRequest("Choisissez un camarade à défier.");
        LiveRaceStore.Learner opponent;
        try {
            opponent = learner(opponentId);
        } catch (WebApplicationException refused) {
            if (refused.getResponse().getStatus() >= 500) throw refused;
            throw HttpError.notFound(NOT_A_CLASSMATE);
        }
        boolean shared = circles.check(learner.id(), List.of(opponentId)).stream()
                .anyMatch(item -> item.id().equals(opponentId) && (item.school() || !item.classIds().isEmpty()));
        if (!shared) throw HttpError.notFound(NOT_A_CLASSMATE);
        String level = LiveRaceRules.duelLevel(learner.level(), opponent.level());
        if (level == null) {
            throw HttpError.conflict("Ni vous ni votre camarade n’avez encore de parcours : envoyez-lui plutôt un défi en différé.");
        }
        LiveRaceStore.Pass pass = races.duel(learner, new LiveRaceStore.Opponent(opponentId, opponent.name()), game, level,
                draw(learner, game, level), clientId, now());
        return Response.status(pass.created() ? 201 : 200).entity(view(pass.room(), learner.id(), null, now())).build();
    }

    @GET
    @Path("/{id}")
    public MatchView read(@PathParam("id") UUID id) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        return view(races.read(id, playerId, now), playerId, null, now);
    }

    @POST
    @Path("/{id}/wait")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView heartbeat(@PathParam("id") UUID id, JsonNode ignored) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        LiveRaceStore.Pass pass = races.heartbeat(id, playerId, now);
        return view(pass.room(), playerId, pass.invited(), now);
    }

    @POST
    @Path("/{id}/leave")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView leave(@PathParam("id") UUID id, JsonNode ignored) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        return view(races.leave(id, playerId, now).room(), playerId, null, now);
    }

    @POST
    @Path("/{id}/ghost")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView ghost(@PathParam("id") UUID id, JsonNode ignored) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        return view(races.ghost(id, playerId, now).room(), playerId, null, now);
    }

    /** Invitation : salle ouverte, complète ou terminée (sans noms) ; un défi, à son lanceur et au camarade défié. */
    @GET
    @Path("/{id}/invitation")
    public InvitationView invitation(@PathParam("id") UUID id) {
        LiveRaceStore.Learner learner = learner(actor.id());
        Room room = races.invitation(id);
        OffsetDateTime now = now();
        if (!LiveRaceRules.party(room, learner.id())) throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
        if (!room.duel() && !room.levelCode().equals(learner.level())) throw HttpError.notFound(LiveRaceRules.NOT_FOUND);
        LiveRaceRules.Seat launcher = room.seat(room.launcherId());
        OffsetDateTime acceptBy = LiveRaceRules.acceptBy(room);
        return new InvitationView(room.id(), room.levelCode(), LiveRaceRules.invitation(room, learner.id(), now),
                room.present(now), room.maxPlayers(), null, room.kind(), room.itemCount(), 0,
                room.duel() && launcher != null ? launcher.name() : null, acceptBy == null ? null : acceptBy.toString(),
                room.duel() ? room.status() : null, now.toString(), room.game(),
                (int) LiveRaceRules.limit(room.game()).toSeconds());
    }

    @POST
    @Path("/{id}/join")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView join(@PathParam("id") UUID id, JsonNode ignored) {
        LiveRaceStore.Learner learner = learner(actor.id());
        OffsetDateTime now = now();
        Room peek = races.invitation(id);
        if (!peek.duel() && learner.level() == null) throw HttpError.conflict(NO_LEVEL);
        LiveRaceStore.Pass pass = races.join(id, learner, now);
        return view(pass.room(), learner.id(), pass.invited(), now);
    }

    @POST
    @Path("/{id}/decline")
    @Consumes(MediaType.APPLICATION_JSON)
    public MatchView decline(@PathParam("id") UUID id, JsonNode ignored) {
        LiveRaceStore.Learner learner = learner(actor.id());
        OffsetDateTime now = now();
        return view(races.decline(id, learner.id(), learner.name(), now), learner.id(), null, now);
    }

    @GET
    @Path("/{id}/race")
    public RaceView race(@PathParam("id") UUID id) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        return raceView(races.race(id, playerId, now), playerId, now);
    }

    /** Mes réponses au fil du jeu (body { answers : [...] }, comme à la fin d'une manche), puis la course. */
    @POST
    @Path("/{id}/progress")
    @Consumes(MediaType.APPLICATION_JSON)
    public RaceView progress(@PathParam("id") UUID id, JsonNode body) {
        UUID playerId = actor.id();
        OffsetDateTime now = now();
        JsonNode answers = body == null ? null : body.get("answers");
        if (answers != null && !answers.isNull() && !answers.isArray()) throw HttpError.badRequest("answers : une liste de réponses.");
        return raceView(races.progress(id, playerId, answers, now), playerId, now);
    }

    // ---------------------------------------------------------------------------------------------------------------

    /** Élève qui joue (403 pour un autre compte) : nom court, niveau en cours (ou visé) du parcours ouvert, langue. */
    LiveRaceStore.Learner learner(UUID id) {
        JsonNode me = identities.current(id);
        if (!"learner".equals(me.path("role").asText())) throw HttpError.forbidden(GameResource.LEARNERS_ONLY);
        String languageId = LibraryContent.nullable(me.path("languageId"));
        return new LiveRaceStore.Learner(id, Circles.shortName(me.path("displayName").asText("")), level(paths, id),
                languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId);
    }

    /** Niveau en cours (étape active, sinon premier niveau prévu), sinon niveau visé du parcours ouvert ; ou null. */
    static String level(PathStore paths, UUID learnerId) {
        PathRow path = paths.latest(learnerId);
        if (path == null || !path.open()) return null;
        String current = LearnerPathsResource.currentLevel(paths.steps(path.id()));
        String level = current != null ? current : path.targetLevel();
        return level != null && level.matches("[ABC][12]") ? level : null;
    }

    /**
     * Tirage commun hors transaction, graine nouvelle : réservoir des jeux du niveau (EVO-157), à défaut lexique des
     * modules publiés du niveau (Catalogue sans réservoir pendant un déploiement).
     */
    private LiveRaceStore.Draw draw(LiveRaceStore.Learner learner, String game, String level) {
        GamePools.Pool pool;
        try {
            pool = pools.level(learner.id(), learner.languageId(), level);
        } catch (WebApplicationException error) {
            pool = null;
        }
        if (pool != null && !pool.words().isEmpty()) {
            // EVO-158 : les mots des niveaux d'avant aident les règles des jeux de classement.
            // EVO-159 : jeux de grille aussi (mots acceptés et verbes des niveaux d'avant).
            // EVO-160 : jeux de lettres aussi (mots acceptés du lexique jusqu'au niveau).
            List<GamePools.Pool> earlier = SortGames.is(game) || GridGames.is(game) || LetterGames.is(game)
                    ? pools.earlier(learner.id(), learner.languageId(), level) : List.of();
            return LiveRaceContent.draw(game, pool, earlier, lexicon.extras(learner.languageId()), level, SEEDS.nextLong());
        }
        List<CardRules.Content> contents;
        try {
            contents = decks.firstModules(learner.id(), learner.languageId(), level, LEVEL_MODULES);
        } catch (WebApplicationException error) {
            if (error.getResponse().getStatus() >= 500) throw HttpError.unavailable("Les jeux en direct sont temporairement indisponibles.");
            throw error;
        }
        return LiveRaceContent.draw(game, contents, level, SEEDS.nextLong());
    }

    static MatchView view(Room room, UUID viewerId, String invited, OffsetDateTime now) {
        List<Seat> seats = room.seats().stream()
                .filter(seat -> seat.present(now) || !room.waiting() && seat.leftAt() == null)
                .map(seat -> new Seat(seat.name(), seat.playerId().equals(viewerId))).toList();
        OffsetDateTime startsAt = LiveRaceRules.startsAt(room, now);
        OffsetDateTime ghostAt = LiveRaceRules.ghostAt(room);
        OffsetDateTime acceptBy = LiveRaceRules.acceptBy(room);
        Opponent opponent = opponent(room, viewerId);
        boolean waitingQuick = room.waiting() && LiveRaceRules.QUICK.equals(room.kind());
        return new MatchView(room.id(), room.levelCode(), room.status(), LiveRaceRules.stage(room, now), seats,
                room.present(now), LiveRaceRules.MIN_PLAYERS, room.maxPlayers(), room.itemCount(), 0,
                room.createdAt().toString(), now.toString(), startsAt == null ? null : startsAt.toString(),
                waitingQuick ? room.createdAt().plus(LiveRaceRules.OFFLINE_AFTER).toString() : null,
                ghostAt == null ? null : ghostAt.toString(), LiveRaceRules.ghostOffered(room, now), null, room.ghost(),
                invited, (int) LiveRaceRules.SEEN_TTL.toSeconds(), room.kind(), opponent,
                acceptBy == null ? null : acceptBy.toString(), room.game(), (int) LiveRaceRules.limit(room.game()).toSeconds());
    }

    private static Opponent opponent(Room room, UUID viewerId) {
        if (!room.duel()) return null;
        boolean launcher = room.launcherId().equals(viewerId);
        UUID otherId = launcher ? room.inviteeId() : room.launcherId();
        LiveRaceRules.Seat other = room.seat(otherId);
        String name = other != null ? other.name() : launcher ? room.inviteeName() : null;
        return new Opponent(otherId, name == null || name.isBlank() ? "Votre camarade" : name, launcher ? "invitee" : "launcher");
    }

    /** Course vue par un joueur : ma manche (sans corrigé), avancement de chacun, classement, fin. */
    static RaceView raceView(LiveRaceStore.Race race, UUID viewerId, OffsetDateTime now) {
        Room room = race.room();
        List<Item> items = race.items();
        Integer total = LiveRaceRules.total(room.game(), items);
        long elapsed = LiveRaceStore.elapsedMs(room, now);
        OffsetDateTime endsAt = room.startsAt() == null ? null : room.startsAt().plus(LiveRaceRules.limit(room.game()));
        OffsetDateTime expiresAt = room.startsAt() == null ? null
                : OffsetDateTime.ofInstant(LiveRaceRules.expiresAt(room.game(), room.startsAt().toInstant()), ZoneOffset.UTC);
        List<Runner> runners = new ArrayList<>();
        for (LiveRaceRules.Seat seat : room.seats()) {
            if (seat.ghost()) {
                runners.add(ghost(seat, race.ghosts().get(seat.playerId()), total, elapsed));
                continue;
            }
            RoundRow round = race.rounds().get(seat.playerId());
            if (round == null) continue;
            runners.add(runner(room, seat, round, items, total, elapsed, now));
        }
        boolean over = room.started() && (expiresAt != null && !now.isBefore(expiresAt)
                || runners.stream().noneMatch(runner -> LiveRaceRules.PLAYING.equals(runner.state())));
        // EVO-159 : Stadt, Land, Fluss : points cachés pendant la course (personne ne peut essayer des mots), barème
        // classique entre les joueurs qui ont terminé une fois la course finie.
        LiveGrid grid = null;
        if (GameRules.CATEGORIES.equals(room.game()) && room.started()) {
            if (over) {
                Scored scored = classic(room, race, items, runners);
                runners = scored.runners();
                grid = scored.grid();
            } else {
                runners = runners.stream().map(LiveRaceResource::masked).toList();
            }
        }
        List<Runner> ranked = LiveRaceRules.ranked(runners);
        List<RunnerView> views = new ArrayList<>();
        for (int index = 0; index < ranked.size(); index++) {
            Runner runner = ranked.get(index);
            views.add(new RunnerView(index + 1, runnerId(room.id(), runner.playerId()), runner.name(),
                    runner.playerId().equals(viewerId), runner.ghost(), runner.state(), runner.answered(), runner.total(),
                    runner.correct(), runner.score(), runner.streak(), runner.last(), runner.durationMs()));
        }
        RoundRow mine = race.rounds().get(viewerId);
        GameResource.GameRound round = mine == null ? null : new GameResource.GameRound(mine.id(), mine.game(),
                mine.status(), mine.startedAt().toString(), mine.expiresAt().toString(),
                GameRules.timeLimitSeconds(mine.game()), now.toString(),
                mine.items().stream().map(item -> GameRules.view(mine.game(), item)).toList(),
                GameRules.rules(mine.game(), mine.items()), null, GameResource.closed(mine));
        String status = !room.started() ? room.status()
                : room.startsAt() != null && now.isBefore(room.startsAt()) ? "countdown" : over ? "over" : "playing";
        if (grid != null) grid = grid.ordered(views, viewerId, room.id());
        return new RaceView(room.id(), room.game(), room.kind(), room.levelCode(), status,
                room.startsAt() == null ? null : room.startsAt().toString(), endsAt == null ? null : endsAt.toString(),
                now.toString(), total, (int) LiveRaceRules.limit(room.game()).toSeconds(), round, result(mine), views, over,
                opponent(room, viewerId), room.ghost(), grid);
    }

    /** Coureur de Stadt, Land, Fluss pendant la course : colonnes remplies seulement. */
    private static Runner masked(Runner runner) {
        return new Runner(runner.playerId(), runner.name(), runner.ghost(), runner.state(), runner.answered(), runner.total(),
                0, 0, 0, null, runner.durationMs());
    }

    private record Scored(List<Runner> runners, LiveGrid grid) {}

    /**
     * Barème classique de Stadt, Land, Fluss (EVO-159) entre les joueurs qui ont terminé (deux au moins ; seul, le barème
     * du jeu seul) : points et mots acceptés de chacun, colonne par colonne. Le texte écrit n'est jamais montré aux autres :
     * seulement le mot du cours reconnu.
     */
    private static Scored classic(Room room, LiveRaceStore.Race race, List<Item> items, List<Runner> runners) {
        Map<UUID, JsonNode> answers = new LinkedHashMap<>();
        for (Runner runner : runners) {
            if (runner.ghost() || !runner.done()) continue;
            RoundRow round = race.rounds().get(runner.playerId());
            if (round != null && round.finished()) answers.put(runner.playerId(), round.answers());
        }
        Map<UUID, List<StadtLandFluss.Mark>> marks = StadtLandFluss.classic(items, answers);
        boolean classic = marks.size() >= 2;
        List<Runner> scored = new ArrayList<>();
        List<GridRunner> rows = new ArrayList<>();
        for (Runner runner : runners) {
            List<StadtLandFluss.Mark> list = marks.get(runner.playerId());
            if (list == null) {
                scored.add(runner);
                continue;
            }
            int points = list.stream().mapToInt(StadtLandFluss.Mark::points).sum();
            int found = (int) list.stream().filter(mark -> mark.word() != null).count();
            Runner kept = classic ? new Runner(runner.playerId(), runner.name(), false, runner.state(), runner.answered(),
                    runner.total(), found, points, 0, null, runner.durationMs()) : runner;
            scored.add(kept);
            rows.add(new GridRunner(runnerId(room.id(), runner.playerId()), runner.name(), false, kept.score(), List.copyOf(list)));
        }
        List<GridColumn> columns = items.stream().map(item -> new GridColumn(item.id(), item.word(), item.translation(),
                item.translationEn())).toList();
        String letter = items.isEmpty() ? null : items.get(0).context();
        return new Scored(List.copyOf(scored), new LiveGrid(letter, classic, columns, List.copyOf(rows)));
    }

    private static Runner runner(Room room, LiveRaceRules.Seat seat, RoundRow round, List<Item> items, Integer total,
                                 long elapsed, OffsetDateTime now) {
        LiveRaceRules.Progress progress = round.finished() ? null
                : LiveRaceRules.progress(room.game(), items, round.answers(), elapsed);
        if (round.finished()) {
            LiveRaceRules.Progress kept = LiveRaceRules.progress(room.game(), items, round.answers(),
                    round.durationMs() == null ? elapsed : round.durationMs());
            int answered = total == null ? (round.total() == null ? kept.answered() : round.total())
                    : (round.total() == null ? total : round.total());
            return new Runner(seat.playerId(), seat.name(), false, LiveRaceRules.FINISHED, answered, total,
                    round.correct() == null ? 0 : round.correct(), round.score() == null ? 0 : round.score(), kept.streak(),
                    kept.last(), round.durationMs() == null ? null : round.durationMs().longValue());
        }
        String state = switch (round.status()) {
            case "abandoned" -> LiveRaceRules.LEFT;
            case "void" -> LiveRaceRules.TIMEOUT;
            default -> seat.leftAt() != null || !seat.present(now) ? LiveRaceRules.LEFT : LiveRaceRules.PLAYING;
        };
        return new Runner(seat.playerId(), seat.name(), false, state, progress.answered(), total, progress.correct(),
                progress.score(), progress.streak(), progress.last(), null);
    }

    private static Runner ghost(LiveRaceRules.Seat seat, JsonNode timeline, Integer total, long elapsed) {
        List<LiveRaceRules.Step> steps = LiveRaceRules.steps(timeline);
        long duration = timeline == null ? 0 : timeline.path("durationMs").asLong(0);
        LiveRaceRules.Step step = LiveRaceRules.at(steps, Math.max(0, elapsed));
        boolean done = elapsed >= duration && !steps.isEmpty();
        if (step == null) {
            return new Runner(seat.playerId(), seat.name(), true, LiveRaceRules.PLAYING, 0, total, 0, 0, 0, null, null);
        }
        return new Runner(seat.playerId(), seat.name(), true, done ? LiveRaceRules.FINISHED : LiveRaceRules.PLAYING,
                step.answered(), total, step.correct(), step.score(), step.streak(), step.last(), done ? duration : null);
    }

    private static GameResource.GameResult result(RoundRow round) {
        if (round == null || !round.finished() || round.result() == null) return null;
        try {
            return GameStore.JSON.treeToValue(round.result(), GameResource.GameResult.class);
        } catch (JsonProcessingException | IllegalArgumentException error) {
            return null;
        }
    }

    /** Identifiant d'un coureur propre à la partie (jamais l'identifiant du compte). */
    static UUID runnerId(UUID matchId, UUID playerId) {
        return UUID.nameUUIDFromBytes(("live-race-runner:" + matchId + ":" + playerId).getBytes(StandardCharsets.UTF_8));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Formes (mêmes salles que le quiz, /v1/live/matches)

    public record Seat(String name, boolean me) {}

    public record Opponent(UUID id, String name, String role) {}

    /**
     * Salle, de la même forme que celle du quiz : questionCount porte le nombre d'éléments du tirage, questionSeconds
     * vaut 0, gameId toujours null (la course se lit par /race) ; game : le jeu ; raceSeconds : durée de la course.
     */
    public record MatchView(UUID id, String levelCode, String status, String stage, List<Seat> players, int present,
                            int minPlayers, int maxPlayers, int questionCount, int questionSeconds, String createdAt,
                            String serverTime, String startsAt, String offlineInvitesAt, String ghostAt,
                            boolean ghostAvailable, UUID gameId, boolean againstRecordedRun, String invited,
                            int presenceSeconds, String kind, Opponent opponent, String acceptBy, String game,
                            int raceSeconds) {}

    public record InvitationView(UUID id, String levelCode, String state, int present, int maxPlayers, UUID gameId,
                                 String kind, int questionCount, int questionSeconds, String launcherName, String acceptBy,
                                 String duelStatus, String serverTime, String game, int raceSeconds) {}

    /**
     * Coureur : rank (ordre du classement), id propre à la partie, state playing, finished, left, timeout ; answered :
     * réponses données (paires trouvées, phrases closes) ; total : éléments (null pour un jeu chronométré) ; last :
     * justesse de la dernière réponse ; durationMs : temps de la manche terminée.
     */
    public record RunnerView(int rank, UUID id, String name, boolean me, boolean ghost, String state, int answered,
                             Integer total, int correct, int score, int streak, Boolean last, Long durationMs) {}

    /**
     * Course : status countdown (avant startsAt), playing, over (ou l'état d'une salle qui n'a pas démarré) ; round : ma
     * manche (null si je n'y joue pas) ; result : mon résultat une fois ma manche terminée ; runners : classement.
     */
    public record RaceView(UUID id, String game, String kind, String levelCode, String status, String startsAt,
                           String endsAt, String serverTime, Integer total, int raceSeconds, GameResource.GameRound round,
                           GameResource.GameResult result, List<RunnerView> runners, boolean over, Opponent opponent,
                           boolean againstRecordedRun, @JsonInclude(JsonInclude.Include.NON_NULL) LiveGrid grid) {}

    /**
     * Grille de fin de Stadt, Land, Fluss (EVO-159), servie une fois la course finie : lettre, colonnes, et pour chaque
     * joueur qui a terminé (dans l'ordre du classement) ses points et, par colonne, le mot du cours reconnu (jamais le
     * texte écrit), les points et le motif (alone : seul à trouver, unique : mot différent, shared : mot partagé, none,
     * solo : barème du jeu seul) ; classic : barème classique appliqué (deux joueurs au moins).
     */
    public record LiveGrid(String letter, boolean classic, List<GridColumn> columns, List<GridRunner> runners) {
        LiveGrid ordered(List<RunnerView> views, UUID viewerId, UUID matchId) {
            UUID me = runnerId(matchId, viewerId);
            List<GridRunner> sorted = new ArrayList<>();
            for (RunnerView view : views) {
                runners.stream().filter(row -> row.id().equals(view.id())).findFirst()
                        .ifPresent(row -> sorted.add(new GridRunner(row.id(), row.name(), row.id().equals(me), row.score(),
                                row.cells())));
            }
            return new LiveGrid(letter, classic, columns, List.copyOf(sorted));
        }
    }

    public record GridColumn(String id, String label, String translation, String translationEn) {}

    public record GridRunner(UUID id, String name, boolean me, int score, List<StadtLandFluss.Mark> cells) {}
}
