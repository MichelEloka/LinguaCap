package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.common.ServiceClient;
import org.linguacap.learning.DailyStore.Challenge;
import org.linguacap.learning.DailyStore.NewChallenge;
import org.linguacap.learning.DailyStore.Play;
import org.linguacap.learning.GameRules.Choice;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameStore.RoundRow;

/**
 * Défi LinguaKlar du jour et défis de l'équipe (EVO-161) : tirage (réservoir des jeux du niveau, EVO-157 ; questions du
 * quiz d'Évaluations, banque EVO-156 et cours), calendrier (traitement de 15 minutes de Suivi, création paresseuse à la
 * lecture d'un élève), parties, classements et envois de l'administration. Règles dans {@link DailyRules}.
 */
@ApplicationScoped
public class DailyService {
    private static final Logger LOG = Logger.getLogger(DailyService.class);
    static final String RIGHT = "quizzes.linguaklar";
    static final String FORBIDDEN = "Envoyer des défis LinguaKlar demande le droit « Quiz LinguaKlar ».";
    private static final SecureRandom SEEDS = new SecureRandom();

    @Inject GameStore store;
    @Inject GamePools pools;
    @Inject PathStore paths;
    @Inject IdentityClient identities;
    @Inject ServiceClient services;
    @Inject LexiconService lexicon;

    @ConfigProperty(name = "lingua.services.assessment")
    String assessmentUrl;

    // ---------------------------------------------------------------------------------------------------------------
    // Tirage

    /** Défi tiré : jeu, éléments (corrigé compris), clés des mots d'un jeu de cartes, version du réservoir. */
    record Drawn(String game, List<Item> items, Map<String, String> sources, UUID poolVersion) {}

    /**
     * Tirage d'un défi pour un niveau : le jeu choisi (ou au hasard parmi ceux possibles, quiz compris, sans celui de la
     * veille quand c'est possible) ; null si rien n'est possible.
     */
    Drawn draw(UUID caller, String languageId, String level, String choice, String length, String previous, Random random) {
        GamePools.Pool pool = pools.level(caller, languageId, level);
        // EVO-158 : les mots des niveaux d'avant aident les règles des jeux de classement.
        // EVO-159 : aussi les jeux de grille (mots acceptés et verbes des niveaux d'avant).
        // EVO-160 : jeux de lettres aussi, avec les lignes du lexique LinguaKlar (mots de l'équipe et signalements acceptés).
        List<GamePools.Pool> earlier = pool == null || !DailyRules.RANDOM.equals(choice) && !SortGames.is(choice)
                && !GridGames.is(choice) && !LetterGames.is(choice) ? List.of() : pools.earlier(caller, languageId, level);
        Lexicon.Extras extras = lexicon.extras(languageId);
        List<String> possible = new ArrayList<>();
        if (DailyRules.RANDOM.equals(choice)) {
            possible.addAll(pool == null ? List.of() : LevelDraws.availableGames(pool, earlier, extras));
            possible.add(DailyRules.QUIZ);
        } else {
            possible.add(choice);
        }
        while (!possible.isEmpty()) {
            String game = DailyRules.RANDOM.equals(choice) ? DailyRules.pick(possible, previous, random) : choice;
            Drawn drawn = drawGame(caller, pool, earlier, extras, level, game, length, random);
            if (drawn != null) return drawn;
            possible.remove(game);
            if (!DailyRules.RANDOM.equals(choice)) break;
        }
        return null;
    }

    private Drawn drawGame(UUID caller, GamePools.Pool pool, List<GamePools.Pool> earlier, Lexicon.Extras extras,
                           String level, String game, String length, Random random) {
        if (DailyRules.QUIZ.equals(game)) {
            List<Item> questions = quizItems(caller, level, LevelDraws.count(DailyRules.QUIZ, length));
            return questions == null ? null : new Drawn(game, questions, Map.of(), pool == null ? null : pool.versionId());
        }
        LevelDraws.Draw draw = LevelDraws.draw(game, length, pool, earlier, extras, random);
        return draw == null ? null : new Drawn(game, draw.items(), draw.sources(), pool.versionId());
    }

    /** Questions d'un quiz du niveau (Évaluations), figées dans le défi ; null si le niveau n'en a pas assez. */
    List<Item> quizItems(UUID caller, String level, int count) {
        JsonNode body;
        try {
            body = services.request(assessmentUrl, "/v1/internal/assessments/live/questions", "POST", caller,
                    Map.of("levelCode", level, "count", count, "seconds", GameRules.QUIZ_SECONDS));
        } catch (WebApplicationException refused) {
            if (refused.getResponse().getStatus() >= 500) {
                LOG.warnf("Daily challenge quiz skipped for %s: assessment unavailable", level);
            }
            return null;
        }
        List<Item> items = new ArrayList<>();
        for (JsonNode question : body.path("questions")) {
            List<Choice> options = new ArrayList<>();
            for (JsonNode option : question.path("options")) {
                String id = option.path("id").asText("");
                String label = option.path("label").asText("");
                if (!id.isEmpty() && !label.isBlank()) options.add(new Choice(id, label));
            }
            List<String> correct = new ArrayList<>();
            for (JsonNode id : question.path("correctIds")) correct.add(id.asText());
            String prompt = question.path("prompt").asText("");
            if (prompt.isBlank() || options.size() < 2 || correct.isEmpty()) continue;
            String explanation = question.path("explanation").isTextual() ? question.path("explanation").asText() : null;
            items.add(Item.question("q" + (items.size() + 1), prompt, options, correct, explanation));
        }
        return items.size() < DailyRules.minimum(DailyRules.QUIZ) ? null : List.copyOf(items);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Calendrier

    /**
     * Défi du jour du niveau pour la journée en cours (créé s'il manque : rejouable sans doublon) ; null si le niveau n'a
     * rien à tirer ou si la journée est passée.
     */
    Challenge ensureDaily(UUID caller, String languageId, String level, Instant now) {
        LocalDate day = DailyRules.slotDay(now);
        Challenge existing = store.read("read daily challenge", connection -> DailyStore.daily(connection, languageId, level, day));
        if (existing != null) return existing;
        Instant opens = DailyRules.opensAt(day);
        Instant closes = opens.plus(DailyRules.DAILY_DURATION);
        if (!now.isBefore(closes)) return null;
        String previous = store.read("read previous daily", connection -> DailyStore.previousGame(connection, languageId, level, day));
        Drawn drawn = draw(caller, languageId, level, DailyRules.RANDOM, LevelDraws.NORMAL, previous, new Random(SEEDS.nextLong()));
        if (drawn == null) return null;
        NewChallenge challenge = new NewChallenge(DailyRules.DAILY, DailyRules.SCHEDULED, languageId, level, drawn.game(),
                LevelDraws.NORMAL, DailyRules.title(DailyRules.DAILY, drawn.game()), drawn.items(), drawn.sources(),
                drawn.poolVersion(), day, opens, closes, DailyRules.announceAt(opens, closes), null, null);
        Challenge created = store.transaction("create daily challenge", connection -> DailyStore.insert(connection, challenge));
        return created != null ? created
                : store.read("read daily challenge", connection -> DailyStore.daily(connection, languageId, level, day));
    }

    /** Rapport du traitement : journée, niveaux créés, annonces et clôtures, brouillons et vieux défis purgés. */
    public record JobReport(String day, List<String> created, List<String> skipped, int announced, int closed, int purged) {}

    /**
     * Traitement de 15 minutes : défi du jour de chaque niveau dont un cours est publié (dès 16 h 45), annonces échues
     * (événement learning.daily_challenge_opened), résultats des défis fermés (learning.daily_challenge_closed), purge.
     */
    JobReport job(UUID system, Instant now) {
        LocalDate day = DailyRules.slotDay(now);
        List<String> created = new ArrayList<>();
        List<String> skipped = new ArrayList<>();
        for (GamePools.Summary level : pools.summaries(system, LibraryContent.LEGACY_LANGUAGE)) {
            String code = level.levelCode();
            if (code == null || !code.matches("[ABC][12]")) continue;
            try {
                boolean known = store.read("read daily challenge", connection ->
                        DailyStore.daily(connection, LibraryContent.LEGACY_LANGUAGE, code, day)) != null;
                if (known) continue;
                if (ensureDaily(system, LibraryContent.LEGACY_LANGUAGE, code, now) != null) created.add(code);
                else skipped.add(code);
            } catch (WebApplicationException refused) {
                skipped.add(code);
            }
        }
        int announced = store.transaction("announce daily challenges", connection -> announce(connection, now));
        int closed = store.transaction("close daily challenges", connection -> close(connection, now));
        int purged = store.transaction("purge daily challenges", connection -> DailyStore.purge(connection, now));
        if (!created.isEmpty() || announced > 0 || closed > 0 || !skipped.isEmpty()) {
            LOG.infof("Daily challenges %s: created %s, skipped %s, announced %d, closed %d", day, created, skipped, announced, closed);
        }
        return new JobReport(day.toString(), created, skipped, announced, closed, purged);
    }

    static int announce(Connection connection, Instant now) throws SQLException {
        List<Challenge> due = DailyStore.dueAnnouncements(connection, now);
        for (Challenge challenge : due) {
            DailyStore.markAnnounced(connection, challenge.id(), now);
            DailyStore.emit(connection, "learning.daily_challenge_opened", challenge, GameStore.JSON.createObjectNode());
        }
        return due.size();
    }

    static int close(Connection connection, Instant now) throws SQLException {
        List<Challenge> due = DailyStore.dueClosings(connection, now);
        for (Challenge challenge : due) {
            List<DailyRules.Ranked> ranked = DailyRules.rank(DailyStore.finished(connection, challenge.id(), DailyRules.RESULTS_MAX));
            int players = DailyStore.playerCounts(connection, List.of(challenge.id())).getOrDefault(challenge.id(), 0);
            DailyStore.markClosed(connection, challenge.id(), now);
            // Un défi annoncé seulement : ses joueurs reçoivent leur place (un défi jamais annoncé n'a pas pu être joué).
            if (challenge.announcedAt() == null && players == 0) continue;
            ObjectNode data = GameStore.JSON.createObjectNode().put("players", players);
            data.set("results", DailyStore.results(ranked));
            DailyStore.emit(connection, "learning.daily_challenge_closed", challenge, data);
        }
        return due.size();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Élèves

    /** Ma partie d'un défi : état, score, place, reprise possible. */
    public record MyPlay(String status, Integer score, Integer maxScore, Integer correct, Integer total, Integer durationMs,
                         Integer rank, UUID roundId, boolean resumable) {}

    public record BoardRow(int rank, String name, int score, int durationMs, boolean me) {}

    /**
     * Défi vu par un élève : status upcoming, open, closed ou cancelled ; itemCount (paires pour Paires cachées) ; players :
     * parties terminées ; top : les trois premiers.
     */
    public record DailyView(UUID id, String kind, String title, String game, String length, int itemCount, String levelCode,
                            String opensAt, String closesAt, String status, int players, MyPlay me, List<BoardRow> top) {}

    /** Accueil des défis d'un élève : son niveau, défis ouverts (celui du jour d'abord), fermés depuis 7 jours. */
    public record Overview(String levelCode, List<DailyView> open, List<DailyView> recent, String nextDailyAt,
                           String serverTime) {}

    /** Défi et classement du niveau (50 premiers, et ma place si je suis plus loin). */
    public record Detail(DailyView challenge, List<BoardRow> board, BoardRow mine, String serverTime) {}

    record Learner(UUID id, String name, String languageId, String level) {}

    Learner learner(UUID learnerId) {
        JsonNode me = identities.current(learnerId);
        if (!"learner".equals(me.path("role").asText())) throw HttpError.forbidden(GameResource.LEARNERS_ONLY);
        String languageId = LibraryContent.nullable(me.path("languageId"));
        return new Learner(learnerId, Circles.shortName(me.path("displayName").asText("")),
                languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId, LiveRaceResource.level(paths, learnerId));
    }

    Overview overview(UUID learnerId) {
        Learner learner = learner(learnerId);
        Instant now = Instant.now();
        String next = nextDaily(now).toString();
        if (learner.level() == null) return new Overview(null, List.of(), List.of(), next, now.toString());
        try {
            ensureDaily(learnerId, learner.languageId(), learner.level(), now);
        } catch (WebApplicationException unavailable) {
            // Catalogue ou Évaluations indisponibles : les défis déjà créés restent lisibles.
        }
        return store.read("read daily challenges", connection -> {
            List<Challenge> challenges = DailyStore.forLevel(connection, learner.languageId(), learner.level(), now);
            List<DailyView> views = views(connection, challenges, learnerId, now, 3);
            List<DailyView> open = views.stream().filter(view -> "open".equals(view.status())).toList();
            List<DailyView> recent = views.stream().filter(view -> !"open".equals(view.status())).toList();
            return new Overview(learner.level(), open, recent, next, now.toString());
        });
    }

    Detail detail(UUID learnerId, UUID challengeId) {
        Learner learner = learner(learnerId);
        Instant now = Instant.now();
        return store.read("read daily challenge", connection -> {
            Challenge challenge = DailyStore.get(connection, challengeId, false);
            if (challenge == null || DailyRules.DRAFT.equals(challenge.state())
                    || !challenge.levelCode().equals(learner.level()) && DailyStore.play(connection, challengeId, learnerId) == null
                    || now.isBefore(challenge.opensAt().toInstant())) {
                throw HttpError.notFound(DailyRules.NOT_FOUND);
            }
            DailyView view = views(connection, List.of(challenge), learnerId, now, 3).get(0);
            List<BoardRow> board = board(connection, challenge, learnerId, DailyRules.BOARD_TOP);
            BoardRow mine = board.stream().filter(BoardRow::me).findFirst().orElse(null);
            if (mine == null && view.me() != null && view.me().rank() != null) {
                mine = new BoardRow(view.me().rank(), learner.name(), view.me().score(), view.me().durationMs(), true);
            }
            return new Detail(view, board, mine, now.toString());
        });
    }

    /**
     * Partie d'un défi (201 et la manche ; 200 et la même manche pour une reprise) : défi ouvert de mon niveau, une seule
     * partie ; 409 sinon. Renvoie la vue de la manche, sa création et la manche (EVO-147 : sons des mots ajoutés ensuite).
     */
    Object[] play(UUID learnerId, UUID challengeId, UUID clientId) {
        Learner learner = learner(learnerId);
        Instant now = Instant.now();
        long seed = SEEDS.nextLong();
        return store.transaction("play daily challenge", connection -> {
            GameStore.lock(connection, learnerId);
            Challenge challenge = DailyStore.get(connection, challengeId, false);
            if (challenge == null || DailyRules.DRAFT.equals(challenge.state()) || now.isBefore(challenge.opensAt().toInstant())
                    && !challenge.levelCode().equals(learner.level())) {
                throw HttpError.notFound(DailyRules.NOT_FOUND);
            }
            Play play = DailyStore.play(connection, challengeId, learnerId);
            if (play != null) {
                RoundRow round = play.roundId() == null ? null : GameStore.lockRound(connection, play.roundId());
                if (DailyRules.PLAYING.equals(play.status()) && round != null && round.open()
                        && now.isBefore(round.expiresAt().toInstant())) {
                    return new Object[] {GameResource.roundView(round, now, null), false, round};
                }
                if (DailyRules.PLAYING.equals(play.status())) {
                    if (round != null && round.open()) GameStore.setStatus(connection, round.id(), "void", now);
                    DailyStore.voidPlay(connection, play.roundId(), now);
                }
                throw HttpError.conflict(DailyRules.PLAYED);
            }
            if (!challenge.levelCode().equals(learner.level())) throw HttpError.conflict(DailyRules.OTHER_LEVEL);
            if (DailyRules.CANCELLED.equals(challenge.state())) throw HttpError.conflict("Ce défi a été annulé.");
            if (now.isBefore(challenge.opensAt().toInstant())) throw HttpError.conflict(DailyRules.NOT_OPEN);
            if (!now.isBefore(challenge.closesAt().toInstant())) throw HttpError.conflict(DailyRules.CLOSED);
            RoundRow again = GameStore.roundByClient(connection, learnerId, clientId);
            if (again != null) throw HttpError.conflict("Cet identifiant de manche a déjà servi.");
            GameStore.purge(connection, learnerId, now);
            RoundRow round = GameStore.insertRound(connection, learnerId, challenge.game(), challenge.languageId(), null, null,
                    seed, challenge.items(), now, DailyRules.roundExpiry(challenge.game(), challenge.items().size(), now,
                            challenge.closesAt().toInstant()), clientId, null, challenge.levelCode());
            DailyStore.insertPlay(connection, challengeId, learnerId, learner.name(), round.id(), now);
            return new Object[] {GameResource.roundView(round, now, null), true, round};
        });
    }

    /** Vues de défis pour un élève (ou pour l'administration : learnerId null), avec les {@code top} premiers. */
    static List<DailyView> views(Connection connection, List<Challenge> challenges, UUID learnerId, Instant now, int top)
            throws SQLException {
        List<UUID> ids = challenges.stream().map(Challenge::id).toList();
        Map<UUID, Integer> counts = DailyStore.playerCounts(connection, ids);
        Map<UUID, Play> plays = learnerId == null ? Map.of() : DailyStore.plays(connection, ids, learnerId);
        List<DailyView> views = new ArrayList<>();
        for (Challenge challenge : challenges) {
            Play play = plays.get(challenge.id());
            MyPlay me = play == null ? null : myPlay(connection, challenge, play, now);
            List<BoardRow> podium = top <= 0 ? List.of() : board(connection, challenge, learnerId, top);
            views.add(new DailyView(challenge.id(), challenge.kind(), challenge.title(), challenge.game(), challenge.length(),
                    challenge.itemCount(), challenge.levelCode(), challenge.opensAt().toInstant().toString(),
                    challenge.closesAt().toInstant().toString(), challenge.status(now), counts.getOrDefault(challenge.id(), 0),
                    me, podium));
        }
        return views;
    }

    private static MyPlay myPlay(Connection connection, Challenge challenge, Play play, Instant now) throws SQLException {
        String status = play.status();
        boolean resumable = false;
        if (DailyRules.PLAYING.equals(status)) {
            RoundRow round = play.roundId() == null ? null : GameStore.round(connection, play.roundId());
            resumable = round != null && round.open() && now.isBefore(round.expiresAt().toInstant());
            if (!resumable) status = DailyRules.VOID;
        }
        Integer rank = null;
        if (DailyRules.FINISHED.equals(status)) rank = DailyStore.standing(connection, challenge.id(), play.score(), play.durationMs())[0];
        int max = GameRules.rules(challenge.game(), challenge.items()).maxScore();
        return new MyPlay(status, play.score(), max, play.correct(), play.total(), play.durationMs(), rank, play.roundId(),
                resumable);
    }

    private static List<BoardRow> board(Connection connection, Challenge challenge, UUID learnerId, int limit) throws SQLException {
        List<BoardRow> rows = new ArrayList<>();
        for (DailyRules.Ranked row : DailyRules.rank(DailyStore.finished(connection, challenge.id(), limit))) {
            rows.add(new BoardRow(row.rank(), row.name(), row.score(), row.durationMs(), row.learnerId().equals(learnerId)));
        }
        return rows;
    }

    /** Prochain défi du jour : aujourd'hui 17 h, ou demain s'il est passé (Paris). */
    static Instant nextDaily(Instant now) {
        LocalDate today = now.atZone(DailyRules.ZONE).toLocalDate();
        Instant opens = DailyRules.opensAt(today);
        return now.isBefore(opens) ? opens : DailyRules.opensAt(today.plusDays(1));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Administration (droit « Quiz LinguaKlar »)

    /** Administrateur titulaire du droit « quizzes.linguaklar » ; 403 sinon. */
    UUID organizer(UUID id) {
        JsonNode me = identities.current(id);
        if (!"admin".equals(me.path("role").asText(""))) throw HttpError.forbidden(FORBIDDEN);
        for (JsonNode right : me.path("rights")) if (RIGHT.equals(right.asText())) return id;
        throw HttpError.forbidden(FORBIDDEN);
    }

    /** Niveau publié : réservoir (comptes) et jeux possibles. */
    public record AdminLevel(String levelCode, String builtAt, GamePools.Counts counts, List<String> games) {}

    /** Défi vu par l'administration : annonce, joueurs, podium. */
    public record AdminChallenge(UUID id, String kind, String status, String title, String game, String length, int itemCount,
                                 String levelCode, String opensAt, String closesAt, String announceAt, boolean announced,
                                 int players, List<BoardRow> top) {}

    public record AdminOverview(List<AdminLevel> levels, List<AdminChallenge> challenges, String nextDailyAt,
                                String serverTime) {}

    public record PreviewRequest(List<String> levels, String game, String length) {}

    /** Élément d'un aperçu : key (à retirer), label, detail (traduction, article, bonne réponse…). */
    public record PreviewItem(String key, String label, String detail) {}

    /** Aperçu d'un niveau : brouillon tiré (id null et lacking si le niveau n'a pas de quoi tirer ce jeu). */
    public record PreviewDraft(UUID id, String levelCode, String game, String title, String length, int minimum,
                               List<PreviewItem> items, String lacking) {}

    public record Preview(UUID batchId, List<PreviewDraft> drafts) {}

    public record DraftChoice(String id, List<String> removed) {}

    public record ScheduleRequest(String batchId, List<DraftChoice> drafts, String opensAt, Integer durationMinutes) {}

    AdminOverview admin(UUID actorId) {
        organizer(actorId);
        Instant now = Instant.now();
        List<AdminLevel> levels = new ArrayList<>();
        for (GamePools.Summary summary : pools.summaries(actorId, LibraryContent.LEGACY_LANGUAGE)) {
            List<String> games = new ArrayList<>();
            try {
                GamePools.Pool pool = pools.level(actorId, LibraryContent.LEGACY_LANGUAGE, summary.levelCode());
                if (pool != null) {
                    games.addAll(LevelDraws.availableGames(pool,
                            pools.earlier(actorId, LibraryContent.LEGACY_LANGUAGE, summary.levelCode()),
                            lexicon.extras(LibraryContent.LEGACY_LANGUAGE)));
                }
            } catch (WebApplicationException unavailable) {
                // Réservoir illisible : le niveau reste listé, ses jeux non.
            }
            games.add(DailyRules.QUIZ);
            levels.add(new AdminLevel(summary.levelCode(), summary.builtAt(), summary.counts(), List.copyOf(games)));
        }
        List<AdminChallenge> challenges = store.read("read daily challenges", connection -> adminViews(connection,
                DailyStore.recent(connection, now), now));
        return new AdminOverview(List.copyOf(levels), challenges, nextDaily(now).toString(), now.toString());
    }

    private static List<AdminChallenge> adminViews(Connection connection, List<Challenge> challenges, Instant now)
            throws SQLException {
        List<DailyView> views = views(connection, challenges, null, now, 3);
        List<AdminChallenge> list = new ArrayList<>();
        for (int index = 0; index < challenges.size(); index++) {
            Challenge challenge = challenges.get(index);
            DailyView view = views.get(index);
            list.add(new AdminChallenge(challenge.id(), challenge.kind(), view.status(), challenge.title(), challenge.game(),
                    challenge.length(), challenge.itemCount(), challenge.levelCode(), view.opensAt(), view.closesAt(),
                    challenge.announceAt().toInstant().toString(), challenge.announcedAt() != null, view.players(), view.top()));
        }
        return List.copyOf(list);
    }

    /** Aperçu d'un envoi : un brouillon tiré par niveau (les brouillons précédents de l'administrateur sont effacés). */
    Preview preview(UUID actorId, PreviewRequest request) {
        organizer(actorId);
        if (request == null) throw HttpError.badRequest("Indiquez les niveaux, le jeu et la longueur.");
        List<String> levels = DailyRules.levels(request.levels());
        String choice = DailyRules.choice(request.game() == null ? DailyRules.RANDOM : request.game());
        String length = LevelDraws.length(request.length());
        UUID batch = UUID.randomUUID();
        Instant now = Instant.now();
        Random random = new Random(SEEDS.nextLong());
        Map<String, Drawn> drawn = new LinkedHashMap<>();
        for (String level : levels) {
            Drawn draw;
            try {
                draw = draw(actorId, LibraryContent.LEGACY_LANGUAGE, level, choice, length, null, random);
            } catch (WebApplicationException unavailable) {
                draw = null;
            }
            drawn.put(level, draw);
        }
        return store.transaction("preview daily challenges", connection -> {
            DailyStore.dropDrafts(connection, actorId);
            List<PreviewDraft> drafts = new ArrayList<>();
            for (Map.Entry<String, Drawn> entry : drawn.entrySet()) {
                Drawn draw = entry.getValue();
                if (draw == null) {
                    String game = DailyRules.RANDOM.equals(choice) ? null : choice;
                    drafts.add(new PreviewDraft(null, entry.getKey(), game, null, length, 0, List.of(),
                            lacking(entry.getKey(), game)));
                    continue;
                }
                Challenge draft = DailyStore.insert(connection, new NewChallenge(DailyRules.TEAM, DailyRules.DRAFT,
                        LibraryContent.LEGACY_LANGUAGE, entry.getKey(), draw.game(), length,
                        DailyRules.title(DailyRules.TEAM, draw.game()), draw.items(), draw.sources(), draw.poolVersion(), null,
                        now, now.plus(DailyRules.DAILY_DURATION), now, actorId, batch));
                drafts.add(new PreviewDraft(draft.id(), draft.levelCode(), draft.game(), draft.title(), length,
                        DailyRules.minimum(draft.game()), previewItems(draft.game(), draft.items()), null));
            }
            return new Preview(batch, List.copyOf(drafts));
        });
    }

    static String lacking(String level, String game) {
        if (game == null) return "Le niveau " + level + " n’a pas encore assez de contenu publié pour un défi.";
        if (DailyRules.QUIZ.equals(game)) return "Le niveau " + level + " n’a pas assez de questions publiées pour ce quiz.";
        return "Le cours du niveau " + level + " n’a pas assez d’éléments pour ce jeu à cette longueur.";
    }

    /** Éléments montrés à l'aperçu (corrigé compris : l'administration choisit ce qu'elle garde). */
    static List<PreviewItem> previewItems(String game, List<Item> items) {
        List<PreviewItem> list = new ArrayList<>();
        Set<String> pairs = new HashSet<>();
        for (Item item : items) {
            switch (game) {
                case DailyRules.QUIZ -> list.add(new PreviewItem(item.id(), item.word(), GameRules.quizExpected(item)));
                case GameRules.MEMORY -> {
                    if (!"de".equals(item.lang()) || !pairs.add(item.pair())) continue;
                    list.add(new PreviewItem(item.pair(), (item.article() == null ? "" : item.article() + " ") + item.word(),
                            item.translation()));
                }
                case GameRules.ARTICLES -> list.add(new PreviewItem(item.id(), item.word(), item.article()));
                // EVO-158 : l'élément montré et sa correction (bonne case, forme juste).
                case GameRules.GENDERS -> list.add(new PreviewItem(item.id(), item.word(), item.sentence()));
                case GameRules.PLURALS, GameRules.CASES, GameRules.VERBS -> list.add(new PreviewItem(item.id(),
                        (GameRules.PLURALS.equals(game) && item.article() != null ? item.article() + " " : "") + item.word(),
                        SortGames.answerLabel(item) + " · " + item.sentence()));
                // EVO-159 : colonne (catégorie et lettre, quelques réponses possibles) ou tableau (titre, formes justes).
                case GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION -> list.add(GridGames.preview(game, item));
                // EVO-160 : lettres du tirage, plus long mot possible (ou mot attendu) et mots possibles.
                case GameRules.LETTERS, GameRules.LONGEST, GameRules.ANAGRAMS -> list.add(LetterGames.preview(game, item));
                case GameRules.SENTENCE -> list.add(new PreviewItem(item.id(), item.sentence(),
                        item.word() == null || item.word().isEmpty() ? emptyToNull(item.translation())
                                : item.word() + (item.translation() == null || item.translation().isEmpty() ? ""
                                        : " (" + item.translation() + ")")));
                default -> list.add(new PreviewItem(item.id(), (item.article() == null ? "" : item.article() + " ") + item.word(),
                        item.translation()));
            }
        }
        return List.copyOf(list);
    }

    private static String emptyToNull(String value) {
        return value == null || value.isEmpty() ? null : value;
    }

    /** Programme les brouillons choisis d'un aperçu (éléments retirés, ouverture, durée) ; les autres sont effacés. */
    List<AdminChallenge> schedule(UUID actorId, ScheduleRequest request) {
        organizer(actorId);
        if (request == null || request.drafts() == null || request.drafts().isEmpty()) {
            throw HttpError.badRequest("Choisissez au moins un niveau à envoyer.");
        }
        UUID batch = ChallengeRules.uuid(request.batchId());
        if (batch == null) throw HttpError.badRequest("Aperçu introuvable : refaites l’aperçu.");
        Instant now = Instant.now();
        Instant opens = DailyRules.opening(request.opensAt(), now);
        Duration duration = DailyRules.duration(request.durationMinutes());
        Instant closes = opens.plus(duration);
        Instant announce = DailyRules.announceAt(opens, closes);
        return store.transaction("schedule daily challenges", connection -> {
            Map<UUID, Challenge> drafts = new LinkedHashMap<>();
            for (Challenge draft : DailyStore.drafts(connection, batch, actorId)) drafts.put(draft.id(), draft);
            if (drafts.isEmpty()) throw HttpError.conflict("Cet aperçu a expiré : refaites l’aperçu.");
            List<Challenge> scheduled = new ArrayList<>();
            Set<UUID> chosen = new HashSet<>();
            for (DraftChoice choice : request.drafts()) {
                UUID id = ChallengeRules.uuid(choice == null ? null : choice.id());
                Challenge draft = id == null ? null : drafts.get(id);
                if (draft == null) throw HttpError.conflict("Cet aperçu a expiré : refaites l’aperçu.");
                if (!chosen.add(id)) continue;
                List<Item> kept = DailyRules.keep(draft.game(), draft.items(),
                        choice.removed() == null ? Set.of() : Set.copyOf(choice.removed()));
                DailyStore.schedule(connection, id, draft.title(), kept, draft.game(), opens, closes, announce);
                Challenge saved = DailyStore.get(connection, id, false);
                ObjectNode data = GameStore.JSON.createObjectNode().put("announceAt", announce.toString());
                DailyStore.emit(connection, "learning.daily_challenge_scheduled", saved, data);
                scheduled.add(saved);
            }
            DailyStore.dropDrafts(connection, actorId);
            return adminViews(connection, scheduled, now);
        });
    }

    /** Annule un défi programmé ou ouvert (pas un défi fermé) ; s'il a été annoncé, ses élèves sont prévenus. */
    AdminChallenge cancel(UUID actorId, UUID challengeId) {
        organizer(actorId);
        Instant now = Instant.now();
        return store.transaction("cancel daily challenge", connection -> {
            Challenge challenge = DailyStore.get(connection, challengeId, true);
            if (challenge == null || DailyRules.DRAFT.equals(challenge.state())) throw HttpError.notFound(DailyRules.NOT_FOUND);
            if (DailyRules.CANCELLED.equals(challenge.state())) return adminViews(connection, List.of(challenge), now).get(0);
            if (!now.isBefore(challenge.closesAt().toInstant())) {
                throw HttpError.conflict("Ce défi est déjà fermé : son classement reste visible.");
            }
            DailyStore.cancel(connection, challengeId, now);
            Challenge cancelled = DailyStore.get(connection, challengeId, false);
            ObjectNode data = GameStore.JSON.createObjectNode().put("announced", challenge.announcedAt() != null);
            DailyStore.emit(connection, "learning.daily_challenge_cancelled", cancelled, data);
            return adminViews(connection, List.of(cancelled), now).get(0);
        });
    }
}
