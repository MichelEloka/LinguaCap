package org.linguacap.learning;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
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
import java.security.SecureRandom;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;
import org.linguacap.common.IdentityClient;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameStore.BestRow;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.DailyWord;
import org.linguacap.learning.GameStore.EntryRow;
import org.linguacap.learning.GameStore.RoundRow;

/**
 * Jeux de l'élève (EVO-121, EVO-123) : accueil des jeux, manches (ouverture, vérification d'une phrase, fin recalculée
 * par le serveur, abandon), historique, mot mystère du jour. Le client n'envoie que ses réponses ; le score, les
 * records et les défis sont décidés ici. Élèves seulement (403 sinon) ; contenu tiré des cours déjà vus (sources du jeu
 * de cartes). Une manche trop rapide est gardée mais n'entre ni dans les records ni dans les défis.
 *
 * <p>EVO-157 : chaque jeu se joue aussi « sur tout le niveau » ({@code source: "level"}) : la manche est tirée du réservoir
 * des jeux du cours publié du niveau en cours de l'élève (mots, genres, phrases des exemples et des exercices), même sans
 * leçon terminée ni carte. EVO-161 : les manches d'un défi LinguaKlar (quiz compris) passent par les mêmes routes de
 * vérification, de fin et d'abandon ; leur participation est notée au défi.
 */
@Path("/v1/learning/games")
@Produces(MediaType.APPLICATION_JSON)
public class GameResource {
    private static final Logger LOG = Logger.getLogger(GameResource.class);
    static final String LEARNERS_ONLY = "Les jeux se jouent avec un compte élève.";
    static final String ROUND_NOT_FOUND = "Manche introuvable.";
    static final String EXPIRED = "Le temps de cette manche est écoulé : relancez une partie.";
    private static final SecureRandom SEEDS = new SecureRandom();

    @Inject Actor actor;
    @Inject IdentityClient identities;
    @Inject CardDeck decks;
    @Inject GameStore store;
    @Inject Circles circles;
    @Inject PathStore paths;
    @Inject CardStore cards;
    @Inject GamePools pools;
    @Inject LexiconService lexicon;
    @Inject LexiconContent lexicons;

    // ---------------------------------------------------------------------------------------------------------------
    // Accueil

    /** Jeux, records (depuis toujours et de la semaine), parties du jour, mot mystère et défis en cours. */
    @GET
    public GamesOverview overview() {
        UUID learnerId = actor.id();
        JsonNode me = learner(learnerId);
        String languageId = language(me);
        Instant now = Instant.now();
        Collection<Content> contents = contents(learnerId, languageId, now);
        // EVO-147 : tailles de Paires cachées possibles (6, 8, 10 paires) ; le jeu s'ouvre à six paires.
        List<Integer> memorySizes = GameContent.memorySizes(contents);
        boolean memory = !memorySizes.isEmpty();
        boolean articles = GameContent.articlesAvailable(contents);
        boolean sentences = GameContent.sentenceItems(contents, new Random(0)) != null;
        SortSource sorting = sortSource(learnerId, languageId, contents);
        Circles.School school = Circles.fromProfile(learnerId, me).school();
        UUID schoolId = school != null && school.active() && "learner".equals(school.role()) ? school.id() : null;
        LevelSummary level = levelSummary(learnerId, languageId);
        return store.read("read games", connection -> {
            Map<String, BestRow> all = GameStore.bests(connection, learnerId, "all", GameRules.ALL_TIME);
            Map<String, BestRow> week = GameStore.bests(connection, learnerId, "week", GameRules.periodStart("week", now));
            Map<String, Integer> today = GameStore.playedToday(connection, learnerId, now);
            boolean cards = GameContent.cardGamesOpen(GameStore.activeCards(connection, learnerId));
            List<GameSummary> games = new ArrayList<>();
            for (String game : GameRules.GAMES) {
                boolean available = switch (game) {
                    case GameRules.MEMORY -> memory;
                    case GameRules.ARTICLES -> articles;
                    case GameRules.SENTENCE -> sentences;
                    case GameRules.MYSTERY -> true;
                    case GameRules.GENDERS, GameRules.PLURALS, GameRules.CASES, GameRules.VERBS -> sorting.available(game);
                    // EVO-159 : jeux de grille, sur les réservoirs des mots déjà vus.
                    case GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION -> sorting.gridAvailable(game);
                    // EVO-160 : jeux de lettres, mot de base déjà vu, mots acceptés du lexique LinguaKlar.
                    case GameRules.LETTERS, GameRules.LONGEST, GameRules.ANAGRAMS -> sorting.lettersAvailable(game);
                    default -> cards;
                };
                games.add(new GameSummary(game, available, available ? null : GameRules.LOCKED, best(all.get(game)),
                        best(week.get(game)), today.getOrDefault(game, 0),
                        GameRules.MEMORY.equals(game) ? memorySizes : null));
            }
            RoundRow mystery = GameStore.mysteryToday(connection, learnerId, now);
            int tries = mystery == null ? 0 : guesses(mystery).size();
            boolean solved = mystery != null && mystery.finished() && mystery.score() != null && mystery.score() > 0;
            // EVO-147 : longueur du mot (déjà montrée dans la partie), périmètre et série de jours joués.
            String todayWord = mystery == null || mystery.items().isEmpty() ? null : mystery.items().get(0).word();
            Integer length = todayWord == null ? null : todayWord.codePointCount(0, todayWord.length());
            int streak = MysteryRules.stats(GameStore.mysteryDays(connection, learnerId), CardRules.day(now)).streak();
            return new GamesOverview(games, new MysterySummary(true, mystery != null && mystery.finished(), solved, tries,
                    schoolId != null ? "school" : "learner", length, streak),
                    new ChallengeCounts(GameStore.receivedOpen(connection, learnerId, schoolId, now),
                            GameStore.sentOpen(connection, learnerId, now)), level);
        });
    }

    /**
     * EVO-157 : jeux jouables sur tout le niveau en cours de l'élève (réservoir du cours publié) ; null sans niveau en
     * cours, sans cours publié ou si le Catalogue ne répond pas (les jeux seuls restent ouverts).
     */
    private LevelSummary levelSummary(UUID learnerId, String languageId) {
        String level = LiveRaceResource.level(paths, learnerId);
        if (level == null) return null;
        try {
            GamePools.Pool pool = pools.level(learnerId, languageId, level);
            return pool == null ? null
                    : new LevelSummary(level, LevelDraws.availableGames(pool, pools.earlier(learnerId, languageId, level),
                            lexicon.extras(languageId)), GameContent.memorySizes(GamePools.contents(pool)));
        } catch (WebApplicationException unavailable) {
            return null;
        }
    }

    /**
     * EVO-158 : de quoi tirer une manche d'un jeu de classement sur les cours vus : réservoirs des niveaux des mots déjà
     * vus (clés du jeu de cartes), ceux des niveaux d'avant pour les règles ; sans Catalogue, Genre avancé et Pluriels
     * se tirent encore du lexique des modules commencés.
     */
    private SortSource sortSource(UUID learnerId, String languageId, Collection<Content> contents) {
        Set<String> seen = new HashSet<>();
        java.util.TreeSet<String> levels = new java.util.TreeSet<>(org.linguacap.common.Cefr.ORDER);
        for (Content content : contents) {
            if (!CardRules.LEXICON.equals(content.kind()) || !org.linguacap.common.Cefr.isLevel(content.levelCode())) continue;
            seen.add(content.key());
            levels.add(content.levelCode());
        }
        List<GamePools.Pool> seenPools = new ArrayList<>();
        List<GamePools.Pool> earlier = new ArrayList<>();
        if (!levels.isEmpty()) {
            for (String level : levels) {
                try {
                    GamePools.Pool pool = pools.level(learnerId, languageId, level);
                    if (pool != null) seenPools.add(pool);
                } catch (WebApplicationException unavailable) {
                    // Repli sur le lexique des modules (Genre avancé, Pluriels).
                }
            }
            earlier.addAll(pools.earlier(learnerId, languageId, levels.last()));
            earlier.addAll(seenPools);
        }
        return new SortSource(seenPools, seen, earlier, contents, lexicon.extras(languageId));
    }

    /**
     * Sources d'une manche d'un jeu de classement tirée des cours vus (EVO-158) ; extras (EVO-160) : lignes du lexique
     * LinguaKlar (mots de l'équipe, signalements acceptés, mots des cours masqués).
     */
    record SortSource(List<GamePools.Pool> pools, Set<String> seen, List<GamePools.Pool> earlier,
                      Collection<Content> contents, Lexicon.Extras extras) {
        List<Item> draw(String game, int wanted, int min, Random random) {
            if (!pools.isEmpty()) return SortGames.draw(game, pools, seen, earlier, wanted, min, random);
            return contents.isEmpty() ? null : SortGames.draw(game, contents, wanted, min, random);
        }

        boolean available(String game) {
            return draw(game, SortGames.MIN_ITEMS, SortGames.MIN_ITEMS, new Random(0)) != null;
        }

        /**
         * EVO-159 : manche d'un jeu de grille sur les mots déjà vus (lettre et colonnes, verbes, noms des tableaux) ; tous
         * les mots des cours jusqu'au niveau sont acceptés dans Stadt, Land, Fluss. Sans réservoir : pas de jeu de grille.
         */
        List<Item> drawGrid(String game, int wanted, int min, Random random) {
            return pools.isEmpty() ? null : GridGames.draw(game, pools, seen, earlier, extras, wanted, min, random);
        }

        boolean gridAvailable(String game) {
            return !pools.isEmpty() && GridGames.available(game, pools, seen, earlier, extras);
        }

        /** EVO-160 : manche d'un jeu de lettres, mot de base parmi les mots déjà vus. Sans réservoir : pas de jeu. */
        List<Item> drawLetters(String game, int wanted, int min, Random random) {
            return pools.isEmpty() ? null : LetterGames.draw(game, pools, seen, earlier, extras, wanted, min, random);
        }

        boolean lettersAvailable(String game) {
            return !pools.isEmpty() && LetterGames.available(game, pools, seen, earlier, extras);
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Manches

    /**
     * Ouvre une manche (201 ; 200 et la même manche si clientId est rejoué). Jeux de cartes : cardIds, 2 à 50 cartes de
     * l'élève. challengeId : défi relevé (ouvert, adressé à l'élève, même jeu). 409 si le contenu ne suffit pas.
     */
    @POST
    @Path("/{game}/rounds")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response start(@PathParam("game") String gameValue, StartRequest request) {
        UUID learnerId = actor.id();
        String game = GameRules.roundGame(gameValue);
        if (request == null) throw HttpError.badRequest("Indiquez clientId.");
        UUID clientId = required(request.clientId(), "clientId invalide.");
        int pairs = GameRules.memoryPairs(game, request.pairs());
        if (request.source() != null && !LEVEL_SOURCE.equals(request.source())) {
            throw HttpError.badRequest("source : « level » ou rien.");
        }
        if (LEVEL_SOURCE.equals(request.source()) && request.cardIds() != null && !request.cardIds().isEmpty()) {
            throw HttpError.badRequest("cardIds ne sert qu’aux jeux de cartes du jour.");
        }
        JsonNode me = learner(learnerId);
        String languageId = language(me);
        Instant now = Instant.now();
        RoundRow existing = store.read("read round", connection -> GameStore.roundByClient(connection, learnerId, clientId));
        if (existing != null) {
            if (!existing.game().equals(game)) throw HttpError.conflict("Cet identifiant de manche a déjà servi pour un autre jeu.");
            return Response.ok(view(existing, now)).build();
        }
        UUID challengeId = request.challengeId() == null ? null : required(request.challengeId(), ChallengeRules.NOT_FOUND);
        if (challengeId != null) {
            store.read("read challenge", connection -> playable(connection, learnerId, me, challengeId, game, now));
        }
        long seed = SEEDS.nextLong();
        // EVO-154 : niveau de la manche (niveau en cours de l'élève), pour les parcours enregistrés des parties en direct.
        String level = LiveRaceResource.level(paths, learnerId);
        List<Item> items = LEVEL_SOURCE.equals(request.source()) ? levelItems(learnerId, languageId, level, game, pairs, seed)
                : items(learnerId, languageId, game, request.cardIds(), pairs, seed, now);
        boolean[] created = {false};
        RoundRow round = store.transaction("start round", connection -> {
            GameStore.lock(connection, learnerId);
            RoundRow again = GameStore.roundByClient(connection, learnerId, clientId);
            if (again != null) return again;
            GameStore.purge(connection, learnerId, now);
            created[0] = true;
            return GameStore.insertRound(connection, learnerId, game, languageId, challengeId, null, seed, items, now,
                    GameRules.expiresAt(game, now), clientId, null, level);
        });
        return Response.status(created[0] ? Response.Status.CREATED : Response.Status.OK).entity(view(round, now)).build();
    }

    /**
     * Phrase en désordre : vérifie une phrase (2 essais) ; solution donnée après le second essai manqué. EVO-147 : place
     * juste ou non de chaque mot d'un essai manqué (placed), règle d'ordre des mots à la fermeture de la phrase
     * (explanation) ; hint : true et les mots déjà placés (order) donnent l'indice « mot suivant » (un par phrase, 5 points
     * de moins sur la phrase réussie ; 409 s'il est déjà pris). Quiz d'un défi
     * et jeux de classement (EVO-158) : une réponse par élément (choice), corrigée tout de suite.
     */
    @POST
    @Path("/rounds/{roundId}/answers")
    @Consumes(MediaType.APPLICATION_JSON)
    public SentenceCheck answer(@PathParam("roundId") String roundValue, SentenceAnswer request) {
        UUID learnerId = actor.id();
        UUID roundId = required(roundValue, ROUND_NOT_FOUND);
        if (request == null || request.itemId() == null) throw HttpError.badRequest("Indiquez la phrase (itemId) et l’ordre des mots.");
        Instant now = Instant.now();
        Object[] outcome = store.transaction("check sentence", connection -> {
            RoundRow round = mine(connection, roundId, learnerId);
            if (GameRules.choices(round.game())) return new Object[] {quizAnswer(connection, round, request, now)};
            if (GridGames.table(round.game())) return new Object[] {tableAnswer(connection, round, request, now)};
            if (LetterGames.is(round.game())) return new Object[] {letterAnswer(connection, round, request, now)};
            if (GameRules.ARTICLES.equals(round.game())) return new Object[] {articleAnswer(connection, round, request, now)};
            if (!GameRules.SENTENCE.equals(round.game())) throw HttpError.conflict("Cette manche ne se vérifie pas phrase par phrase.");
            if (!round.open()) throw HttpError.conflict("Cette manche est terminée.");
            if (now.isAfter(round.expiresAt().toInstant())) {
                GameStore.setStatus(connection, roundId, "void", now);
                DailyStore.voidPlay(connection, roundId, now);
                return new Object[] {null};
            }
            Item item = round.items().stream().filter(candidate -> candidate.id().equals(request.itemId())).findFirst()
                    .orElseThrow(() -> HttpError.notFound("Phrase introuvable."));
            ObjectNode answers = round.answers() != null && round.answers().isObject() ? (ObjectNode) round.answers().deepCopy()
                    : GameStore.JSON.createObjectNode();
            ObjectNode attempts = answers.has("attempts") && answers.get("attempts").isObject()
                    ? (ObjectNode) answers.get("attempts") : answers.putObject("attempts");
            ArrayNode list = attempts.has(item.id()) && attempts.get(item.id()).isArray()
                    ? (ArrayNode) attempts.get(item.id()) : attempts.putArray(item.id());
            boolean solved = false;
            for (JsonNode attempt : list) solved |= attempt.path("correct").asBoolean(false);
            if (solved || list.size() >= GameRules.SENTENCE_ATTEMPTS) throw HttpError.conflict("Cette phrase est déjà corrigée.");
            long atMs = Duration.between(round.startedAt().toInstant(), now).toMillis();
            if (Boolean.TRUE.equals(request.hint())) {
                // EVO-147 : indice « mot suivant », un par phrase (5 points de moins sur la phrase réussie), gardé à part
                // des essais ; une phrase déjà juste ne coûte rien.
                ObjectNode hints = answers.has("hints") && answers.get("hints").isObject()
                        ? (ObjectNode) answers.get("hints") : answers.putObject("hints");
                if (hints.has(item.id())) throw HttpError.conflict("L’indice de cette phrase est déjà pris.");
                GameRules.SentenceHint hint = GameRules.sentenceHint(item, request.order());
                if (hint.tokenId() != null) {
                    hints.putObject(item.id()).put("atMs", atMs).put("position", hint.position());
                    GameStore.saveAnswers(connection, roundId, answers);
                }
                return new Object[] {new SentenceCheck(false, GameRules.SENTENCE_ATTEMPTS - list.size(), null, null, null,
                        null, null, null, null, hint)};
            }
            boolean correct = GameRules.sentenceCorrect(item, request.order());
            ObjectNode attempt = list.addObject().put("correct", correct).put("atMs", atMs);
            // EVO-147 : ordre proposé gardé (phrase de l'élève dans la correction de la fin).
            if (!correct) request.order().forEach(attempt.putArray("order")::add);
            GameStore.saveAnswers(connection, roundId, answers);
            int left = correct ? 0 : GameRules.SENTENCE_ATTEMPTS - list.size();
            String rule = correct || left == 0 ? item.explanation() : null;
            // Phrase close : ses points (ceux de la fin), pour le score affiché pendant la partie.
            Integer points = correct || left == 0
                    ? GameRules.sentencePoints(list.size(), correct, GameRules.sentenceHinted(answers, item.id())) : null;
            return new Object[] {new SentenceCheck(correct, left, !correct && left == 0 ? item.sentence() : null, null,
                    rule == null || rule.isBlank() ? null : rule, null, null, null,
                    correct ? null : GameRules.sentencePlaced(item, request.order()), null, points)};
        });
        if (outcome[0] == null) throw HttpError.conflict(EXPIRED);
        return (SentenceCheck) outcome[0];
    }

    /**
     * Quiz d'un défi (EVO-161) et jeux de classement (EVO-158) : une réponse par élément (choice : identifiant de la
     * réponse ou de la case, null quand le temps est écoulé), corrigée tout de suite avec la bonne réponse et
     * l'explication (classement : la forme juste et la phrase du cours en plus) ; null si la manche est échue.
     */
    private static SentenceCheck quizAnswer(Connection connection, RoundRow round, SentenceAnswer request, Instant now)
            throws SQLException {
        boolean sorting = SortGames.is(round.game());
        if (!round.open()) throw HttpError.conflict("Cette manche est terminée.");
        if (now.isAfter(round.expiresAt().toInstant())) {
            GameStore.setStatus(connection, round.id(), "void", now);
            DailyStore.voidPlay(connection, round.id(), now);
            return null;
        }
        Item item = round.items().stream().filter(candidate -> candidate.id().equals(request.itemId())).findFirst()
                .orElseThrow(() -> HttpError.notFound(sorting ? "Élément introuvable." : "Question introuvable."));
        ObjectNode answers = round.answers() != null && round.answers().isObject() ? (ObjectNode) round.answers().deepCopy()
                : GameStore.JSON.createObjectNode();
        ObjectNode attempts = answers.has("attempts") && answers.get("attempts").isObject()
                ? (ObjectNode) answers.get("attempts") : answers.putObject("attempts");
        if (attempts.has(item.id()) && attempts.get(item.id()).isArray() && !attempts.get(item.id()).isEmpty()) {
            throw HttpError.conflict(sorting ? "Cet élément est déjà rangé." : "Cette question a déjà sa réponse.");
        }
        String choice = request.choice() == null || request.choice().isBlank() ? null : request.choice();
        if (sorting && choice != null && (item.options() == null
                || item.options().stream().noneMatch(option -> option.id().equals(choice)))) {
            throw HttpError.badRequest("Case inconnue pour cet élément.");
        }
        boolean correct = GameRules.quizCorrect(item, choice);
        ObjectNode attempt = attempts.putArray(item.id()).addObject().put("correct", correct)
                .put("atMs", Duration.between(round.startedAt().toInstant(), now).toMillis());
        if (choice != null) attempt.put("choice", choice);
        GameStore.saveAnswers(connection, round.id(), answers);
        if (sorting) {
            return new SentenceCheck(correct, 0, item.sentence(), item.correctIds(), item.explanation(), item.example());
        }
        return new SentenceCheck(correct, 0, null, item.correctIds(), item.explanation());
    }

    /**
     * Der, die, das chrono (EVO-147) : l'article choisi pour un nom (choice : der, die ou das ; 400 sinon), corrigé tout
     * de suite, sans attendre la fin : juste ou non, le nom avec son article (solution : « die Lampe ») et l'article
     * (correctIds). atMs : instant de la réponse sur l'appareil, ramené à l'horloge du serveur (2 s d'avance au plus).
     * Un nom manqué peut revenir une fois, après au moins deux autres réponses (attemptsLeft : 1 après une erreur qui
     * peut revenir) ; 409 pour un nom déjà répondu, un retour trop tôt ou une réponse d'après 60,5 s (elle ne compte pas) ;
     * null si la manche est échue.
     */
    private static SentenceCheck articleAnswer(Connection connection, RoundRow round, SentenceAnswer request, Instant now)
            throws SQLException {
        if (!round.open()) throw HttpError.conflict("Cette manche est terminée.");
        if (now.isAfter(round.expiresAt().toInstant())) {
            GameStore.setStatus(connection, round.id(), "void", now);
            DailyStore.voidPlay(connection, round.id(), now);
            return null;
        }
        Item item = round.items().stream().filter(candidate -> candidate.id().equals(request.itemId())).findFirst()
                .orElseThrow(() -> HttpError.notFound("Nom introuvable."));
        String choice = request.choice() == null ? null : request.choice().strip().toLowerCase(Locale.ROOT);
        if (!GameRules.isArticle(choice)) throw HttpError.badRequest("Choisissez l’article : der, die ou das.");
        long at = GameRules.articleAt(request.atMs(), Duration.between(round.startedAt().toInstant(), now).toMillis());
        if (at > GameRules.TIMED_CUTOFF_MS) throw HttpError.conflict("Le temps est écoulé : cette réponse ne compte pas.");
        ObjectNode answers = round.answers() != null && round.answers().isObject() ? (ObjectNode) round.answers().deepCopy()
                : GameStore.JSON.createObjectNode();
        ObjectNode attempts = answers.has("attempts") && answers.get("attempts").isObject()
                ? (ObjectNode) answers.get("attempts") : answers.putObject("attempts");
        int attempt = GameRules.articleTry(item.id(), attempts);
        if (attempt < 0) throw HttpError.conflict("Ce nom a déjà sa réponse.");
        boolean correct = choice.equals(item.article());
        ArrayNode list = attempts.has(item.id()) && attempts.get(item.id()).isArray()
                ? (ArrayNode) attempts.get(item.id()) : attempts.putArray(item.id());
        list.addObject().put("choice", choice).put("correct", correct).put("atMs", at);
        GameStore.saveAnswers(connection, round.id(), answers);
        int left = !correct && attempt == 0 ? 1 : 0;
        return new SentenceCheck(correct, left, item.article() + " " + item.word(), List.of(item.article()), null);
    }

    /**
     * Tableau d'un jeu de grille (EVO-159) : cases écrites (cells : identifiant de case → texte, 40 au plus), corrigées
     * une fois pour toutes ; chaque case reçoit sa forme juste et, si elle est fausse, sa règle courte ; null si la manche
     * est échue.
     */
    private static SentenceCheck tableAnswer(Connection connection, RoundRow round, SentenceAnswer request, Instant now)
            throws SQLException {
        if (!round.open()) throw HttpError.conflict("Cette manche est terminée.");
        if (now.isAfter(round.expiresAt().toInstant())) {
            GameStore.setStatus(connection, round.id(), "void", now);
            DailyStore.voidPlay(connection, round.id(), now);
            return null;
        }
        Item item = round.items().stream().filter(candidate -> candidate.id().equals(request.itemId())).findFirst()
                .orElseThrow(() -> HttpError.notFound("Tableau introuvable."));
        Map<String, String> cells = request.cells() == null ? Map.of() : request.cells();
        if (cells.size() > GridGames.MAX_CELLS) throw HttpError.badRequest("Trop de cases pour ce tableau.");
        for (String text : cells.values()) {
            if (text != null && text.length() > GridGames.MAX_CELL_TEXT) throw HttpError.badRequest("Une case dépasse 40 caractères.");
        }
        ObjectNode answers = round.answers() != null && round.answers().isObject() ? (ObjectNode) round.answers().deepCopy()
                : GameStore.JSON.createObjectNode();
        ObjectNode attempts = answers.has("attempts") && answers.get("attempts").isObject()
                ? (ObjectNode) answers.get("attempts") : answers.putObject("attempts");
        if (attempts.has(item.id()) && attempts.get(item.id()).isArray() && !attempts.get(item.id()).isEmpty()) {
            throw HttpError.conflict("Ce tableau est déjà corrigé.");
        }
        GridGames.TableCheck check = GridGames.check(item, cells);
        ObjectNode attempt = attempts.putArray(item.id()).addObject().put("correct", check.correct())
                .put("right", check.right()).put("atMs", Duration.between(round.startedAt().toInstant(), now).toMillis());
        ObjectNode written = attempt.putObject("cells");
        cells.forEach((id, text) -> {
            if (id != null && text != null) written.put(id, text);
        });
        GameStore.saveAnswers(connection, round.id(), answers);
        return new SentenceCheck(check.correct(), 0, null, null, item.explanation(), null, check.checks());
    }

    /**
     * Jeu de lettres (EVO-160) : un mot proposé (word) pour un tirage, jugé par {@link LetterGames#judge} sur les mots du
     * lexique figés au tirage ; le coup gardé ({ word, status, correct, points, atMs }) sert au bilan, recalculé à la fin.
     * Une faute de frappe (lettres absentes du tirage, moins de 3 lettres) n'est pas gardée ; null si la manche est échue.
     */
    private static SentenceCheck letterAnswer(Connection connection, RoundRow round, SentenceAnswer request, Instant now)
            throws SQLException {
        if (!round.open()) throw HttpError.conflict("Cette manche est terminée.");
        if (now.isAfter(round.expiresAt().toInstant())) {
            GameStore.setStatus(connection, round.id(), "void", now);
            DailyStore.voidPlay(connection, round.id(), now);
            return null;
        }
        Item item = round.items().stream().filter(candidate -> candidate.id().equals(request.itemId())).findFirst()
                .orElseThrow(() -> HttpError.notFound("Tirage introuvable."));
        if (request.word() != null && request.word().length() > GameRules.MAX_TEXT) {
            throw HttpError.badRequest("Un mot de 120 caractères au plus.");
        }
        ObjectNode answers = round.answers() != null && round.answers().isObject() ? (ObjectNode) round.answers().deepCopy()
                : GameStore.JSON.createObjectNode();
        ObjectNode attempts = answers.has("attempts") && answers.get("attempts").isObject()
                ? (ObjectNode) answers.get("attempts") : answers.putObject("attempts");
        long elapsed = Duration.between(round.startedAt().toInstant(), now).toMillis();
        LetterGames.Turn turn = LetterGames.turn(round.game(), item, attempts.get(item.id()), request.word(), elapsed);
        if (turn.kept()) {
            ArrayNode list = attempts.has(item.id()) && attempts.get(item.id()).isArray()
                    ? (ArrayNode) attempts.get(item.id()) : attempts.putArray(item.id());
            ObjectNode attempt = list.addObject();
            if (turn.proposal().text() == null) attempt.putNull("word");
            else attempt.put("word", turn.proposal().text());
            attempt.put("status", turn.proposal().status()).put("correct", turn.correct()).put("points", turn.points())
                    .put("atMs", elapsed);
            GameStore.saveAnswers(connection, round.id(), answers);
        }
        return new SentenceCheck(turn.correct(), turn.attemptsLeft(), turn.solution(), null, null, null, null,
                turn.proposal());
    }

    /**
     * Fin d'une manche : score recalculé à partir des réponses (jamais d'un score envoyé), records, défi. Rejouable : la
     * même réponse revient. 409 pour une manche abandonnée ou échue.
     */
    @POST
    @Path("/rounds/{roundId}/finish")
    @Consumes(MediaType.APPLICATION_JSON)
    public GameResult finish(@PathParam("roundId") String roundValue, FinishRequest request) {
        UUID learnerId = actor.id();
        UUID roundId = required(roundValue, ROUND_NOT_FOUND);
        if (request == null) throw HttpError.badRequest("Indiquez vos réponses (answers).");
        if (request.clientId() != null) required(request.clientId(), "clientId invalide.");
        String name = Circles.shortName(learner(learnerId).path("displayName").asText(""));
        Instant now = Instant.now();
        RoundRow[] played = new RoundRow[1];
        GameResult[] result = store.transaction("finish round", connection -> {
            RoundRow round = mine(connection, roundId, learnerId);
            played[0] = round;
            if (round.finished()) return new GameResult[] {stored(round)};
            if (!round.open()) throw HttpError.conflict("Cette manche a été abandonnée.");
            if (GameRules.MYSTERY.equals(round.game())) throw HttpError.conflict("Le mot mystère se termine tout seul.");
            if (now.isAfter(round.expiresAt().toInstant())) {
                GameStore.setStatus(connection, roundId, "void", now);
                DailyStore.voidPlay(connection, roundId, now);
                return new GameResult[] {null};
            }
            long elapsed = Duration.between(round.startedAt().toInstant(), now).toMillis();
            // Phrase en désordre, quiz d'un défi, jeux de classement (EVO-158) : bilan des réponses vérifiées au fil du jeu.
            boolean checked = GameRules.checked(round.game());
            GameRules.Outcome outcome = GameRules.SENTENCE.equals(round.game())
                    ? GameRules.sentenceOutcome(round.items(), round.answers(), request.durationMs(), elapsed)
                    : GameRules.choices(round.game())
                    ? GameRules.choiceOutcome(round.game(), round.items(), round.answers(), request.durationMs(), elapsed)
                    // EVO-159 : tableaux corrigés au fil du jeu ; Stadt, Land, Fluss : mots envoyés à la fin.
                    : GridGames.table(round.game())
                    ? GridGames.tableOutcome(round.game(), round.items(), round.answers(), request.durationMs(), elapsed)
                    : GameRules.CATEGORIES.equals(round.game())
                    ? StadtLandFluss.outcome(round.items(), request.answers(), request.durationMs(), elapsed)
                    // EVO-160 : jeux de lettres, coups gardés au fil du jeu et rejugés.
                    : LetterGames.is(round.game())
                    ? LetterGames.outcome(round.game(), round.items(), round.answers(), request.durationMs(), elapsed)
                    // EVO-147 : Der, die, das chrono, articles vérifiés au fil du jeu, complétés par les réponses envoyées.
                    : GameRules.ARTICLES.equals(round.game())
                    ? GameRules.articlesOutcome(round.items(), round.answers(), request.answers(), request.durationMs(), elapsed)
                    : GameRules.score(round.game(), round.items(), request.answers(), request.durationMs(), elapsed);
            JsonNode answers = GameRules.ARTICLES.equals(round.game())
                    ? GameRules.articleAnswers(GameRules.articleTurns(round.items(), round.answers(), request.answers(),
                            new HashSet<>()))
                    : checked ? round.answers()
                    : GameStore.JSON.valueToTree(request.answers() == null ? List.of() : request.answers());
            GameResult done = complete(connection, round, outcome, answers, name, now);
            // EVO-154 : manche d'un jeu de cartes jouée en direct (tirage commun) : révisions des cartes dues du joueur.
            LiveRaceReviews.apply(connection, round, request.answers(), outcome, cards.mode(), now);
            // EVO-161 : manche d'un défi LinguaKlar : score de la participation (classement du niveau).
            DailyStore.finishPlay(connection, round.id(), outcome, now);
            return new GameResult[] {done};
        });
        if (result[0] == null) throw HttpError.conflict(EXPIRED);
        return spokenGame(result[0].game()) ? withNounSounds(result[0], played[0]) : result[0];
    }

    /**
     * EVO-147 : jeux dont la liste de la fin fait écouter les mots (Der, die, das chrono, Relier les mots, Contre-la-montre,
     * Écrire le mot, Écoute).
     */
    private static boolean spokenGame(String game) {
        return GameRules.ARTICLES.equals(game) || GameRules.MATCH.equals(game) || GameRules.SPEED.equals(game)
                || GameRules.TYPING.equals(game) || GameRules.LISTENING.equals(game);
    }

    /**
     * EVO-147 : jeux dont la manche sert le son du cours de ses mots pendant la partie : Paires cachées (carte retournée),
     * Écoute (le mot à reconnaître) et Écrire le mot (le mot écouté après la réponse).
     */
    static boolean soundedGame(String game) {
        return GameRules.MEMORY.equals(game) || GameRules.LISTENING.equals(game) || GameRules.TYPING.equals(game);
    }

    /**
     * EVO-147 : son du cours de chaque mot de Der, die, das chrono, de Relier les mots, de Contre-la-montre, d'Écrire le mot
     * et d'Écoute, ajouté à sa correction (adresse temporaire reçue de Médias, jamais gardée avec le résultat) ; la
     * correction reste sans son si Médias ne répond pas.
     */
    private GameResult withNounSounds(GameResult result, RoundRow round) {
        if (round == null || result.details() == null) return result;
        Map<String, CardRules.AudioRef> byItem = new LinkedHashMap<>();
        Map<String, Map<String, Object>> wanted = new LinkedHashMap<>();
        for (Item item : round.items()) {
            if (item.audio() == null) continue;
            byItem.put(item.id(), item.audio());
            wanted.put(item.audio().key(), Map.of("assetId", item.audio().assetId(), "version", item.audio().assetVersion()));
        }
        if (wanted.isEmpty()) return result;
        Map<String, JsonNode> files = lexicons.files(round.learnerId(), wanted);
        List<GameRules.Detail> details = new ArrayList<>();
        for (GameRules.Detail detail : result.details()) {
            CardRules.AudioRef audio = byItem.get(detail.itemId());
            JsonNode file = audio == null ? null : files.get(audio.key());
            String url = file == null ? null : file.path("url").asText(null);
            details.add(url == null ? detail : detail.withAudio(new LexiconContent.LexiconAudio(url, audio.start(), audio.end())));
        }
        return result.withDetails(List.copyOf(details));
    }

    /** Abandon d'une manche ouverte (sans effet sur une manche close). */
    @POST
    @Path("/rounds/{roundId}/abandon")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response abandon(@PathParam("roundId") String roundValue, JsonNode body) {
        UUID learnerId = actor.id();
        UUID roundId = required(roundValue, ROUND_NOT_FOUND);
        Instant now = Instant.now();
        store.transaction("abandon round", connection -> {
            RoundRow round = mine(connection, roundId, learnerId);
            if (round.open()) {
                GameStore.setStatus(connection, roundId, "abandoned", now);
                // EVO-161 : partie d'un défi abandonnée : elle ne compte pas et ne se rejoue pas.
                DailyStore.abandonPlay(connection, roundId, now);
            }
            return null;
        });
        return Response.noContent().build();
    }

    /**
     * EVO-160 : « ce mot existe » — signale un mot refusé dans la correction d'une manche terminée de l'élève (jeux de
     * lettres, Stadt, Land, Fluss), avec un sens facultatif (140 caractères). 201 ; 409 si le mot n'a pas été refusé dans
     * cette partie, s'il est déjà signalé ou déjà au lexique, si la partie date de plus de 7 jours ou après 10
     * signalements dans la journée.
     */
    @POST
    @Path("/rounds/{roundId}/word-reports")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reportWord(@PathParam("roundId") String roundValue, LexiconService.ReportRequest request) {
        UUID learnerId = actor.id();
        UUID roundId = required(roundValue, ROUND_NOT_FOUND);
        JsonNode me = learner(learnerId);
        LexiconService.LearnerReport report = lexicon.report(learnerId, language(me), LiveRaceResource.level(paths, learnerId),
                roundId, request);
        return Response.status(Response.Status.CREATED).entity(report).build();
    }

    /** Mots signalés de cette manche (en attente de l'équipe) et signalements encore possibles aujourd'hui. */
    @GET
    @Path("/rounds/{roundId}/word-reports")
    public LexiconService.RoundReports wordReports(@PathParam("roundId") String roundValue) {
        UUID learnerId = actor.id();
        UUID roundId = required(roundValue, ROUND_NOT_FOUND);
        learner(learnerId);
        return lexicon.roundReports(learnerId, roundId);
    }

    /** Dernières manches terminées (20 par défaut, 50 au plus), d'un jeu ou de tous. */
    @GET
    @Path("/history")
    public GameHistory history(@QueryParam("game") String gameValue, @QueryParam("limit") String limitValue) {
        UUID learnerId = actor.id();
        learner(learnerId);
        String game = gameValue == null || gameValue.isBlank() ? null : GameRules.game(gameValue);
        int limit = CardRules.limit(limitValue, false);
        List<RoundRow> rounds = store.read("read game history", connection -> GameStore.history(connection, learnerId, game, limit));
        return new GameHistory(rounds.stream().map(round -> new PlayedRound(round.id(), round.game(), round.score(),
                round.maxScore(), round.correct(), round.total(), round.durationMs(), text(round.finishedAt()), round.flags(),
                round.challengeId())).toList());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Mot mystère du jour

    static final String MYSTERY_PLAYED = "Le mot du jour est déjà joué : revenez demain.";
    static final String HINT_LATER = "L’indice s’ouvre après trois essais.";

    /**
     * Mot du jour de l'élève (celui de son école, sinon le sien) : la manche se crée seule ; solution, fiche du mot et
     * score à la fin. EVO-147 : indice, mots refusés, statistiques de l'élève et heure du mot suivant.
     */
    @GET
    @Path("/mystery/today")
    public MysteryState mystery() {
        UUID learnerId = actor.id();
        JsonNode me = learner(learnerId);
        String languageId = language(me);
        Instant now = Instant.now();
        Today today = today(learnerId, languageId, now);
        return state(learnerId, languageId, today.round(), today.word(), null, now);
    }

    /**
     * Un essai, vérifié par le serveur ; 400 pour une longueur ou des caractères refusés ; 409 si le jour est joué.
     * EVO-147 : un mot absent du lexique LinguaKlar (ou déjà proposé) ne coûte pas d'essai : la réponse le dit dans
     * {@code rejected} ; un mot absent du lexique est gardé pour un signalement « ce mot existe » à la fin.
     */
    @POST
    @Path("/mystery/guesses")
    @Consumes(MediaType.APPLICATION_JSON)
    public MysteryState guess(GuessRequest request) {
        UUID learnerId = actor.id();
        JsonNode me = learner(learnerId);
        if (request == null || request.guess() == null) throw HttpError.badRequest("Proposez un mot (guess).");
        String languageId = language(me);
        Instant now = Instant.now();
        Today today = today(learnerId, languageId, now);
        DailyWord word = today.word();
        String guess = MysteryRules.guess(request.guess(), word.length());
        // Lexique lu hors de la transaction (Catalogue, gardé en mémoire), seulement pour un essai qui n'est pas la solution.
        MysteryRules.Dictionary dictionary = guess.equals(word.word()) ? null : dictionary(learnerId, languageId);
        String name = Circles.shortName(me.path("displayName").asText(""));
        Rejected[] rejected = {null};
        RoundRow round = store.transaction("guess mystery", connection -> {
            RoundRow current = mine(connection, today.round().id(), learnerId);
            if (!current.open()) throw HttpError.conflict(MYSTERY_PLAYED);
            List<String> guesses = new ArrayList<>(guesses(current));
            ObjectNode answers = answers(current);
            String refusal = MysteryRules.refusal(guess, word.word(), guesses, dictionary);
            if (refusal != null) {
                rejected[0] = new Rejected(guess, refusal);
                if (MysteryRules.UNKNOWN.equals(refusal)) {
                    ArrayNode list = answers.putArray("refused");
                    MysteryRules.refused(refused(current), guess).forEach(list::add);
                    GameStore.saveAnswers(connection, current.id(), answers);
                }
                return GameStore.lockRound(connection, current.id());
            }
            guesses.add(guess);
            ArrayNode list = answers.putArray("guesses");
            guesses.forEach(list::add);
            boolean solved = guess.equals(word.word());
            if (!solved && guesses.size() < MysteryRules.MAX_TRIES) {
                GameStore.saveAnswers(connection, current.id(), answers);
            } else {
                long elapsed = Duration.between(current.startedAt().toInstant(), now).toMillis();
                boolean hint = answers.path("hint").asBoolean(false);
                int score = MysteryRules.score(guesses.size(), solved, hint);
                // Mots refusés de la partie : signalables « ce mot existe » (EVO-160) depuis la correction enregistrée.
                List<LetterGames.Proposal> words = refused(current).stream()
                        .map(text -> new LetterGames.Proposal(text, LetterGames.UNKNOWN, null, 0, null, true)).toList();
                GameRules.Outcome outcome = new GameRules.Outcome(score, MysteryRules.MAX_SCORE, solved ? 1 : 0, 1,
                        Math.min(GameRules.MAX_DURATION_MS, Math.max(0, elapsed)), List.of(),
                        List.of(new GameRules.Detail("w", solved, solved ? null : word.word(), null, null, null, null, null,
                                words.isEmpty() ? null : words, null)));
                complete(connection, current, outcome, answers, name, now);
            }
            return GameStore.lockRound(connection, current.id());
        });
        return state(learnerId, languageId, round, word, rejected[0], now);
    }

    /**
     * EVO-147 : indice du mot du jour (sa traduction), après trois essais ; il retire 50 points au score si le mot est
     * trouvé. Rejouable sans effet ; 409 avant trois essais ou si le jour est joué.
     */
    @POST
    @Path("/mystery/hint")
    @Consumes(MediaType.APPLICATION_JSON)
    public MysteryState hint(JsonNode body) {
        UUID learnerId = actor.id();
        JsonNode me = learner(learnerId);
        String languageId = language(me);
        Instant now = Instant.now();
        Today today = today(learnerId, languageId, now);
        RoundRow round = store.transaction("mystery hint", connection -> {
            RoundRow current = mine(connection, today.round().id(), learnerId);
            if (!current.open()) throw HttpError.conflict(MYSTERY_PLAYED);
            if (current.answers() != null && current.answers().path("hint").asBoolean(false)) return current;
            if (!MysteryRules.hintOpen(guesses(current).size(), false)) throw HttpError.conflict(HINT_LATER);
            ObjectNode answers = answers(current);
            answers.put("hint", true);
            GameStore.saveAnswers(connection, current.id(), answers);
            return GameStore.lockRound(connection, current.id());
        });
        return state(learnerId, languageId, round, today.word(), null, now);
    }

    private record Today(DailyWord word, RoundRow round) {}

    /** Mot du jour du périmètre de l'élève (fixé à la première demande) et sa manche (créée au premier passage). */
    private Today today(UUID learnerId, String languageId, Instant now) {
        LocalDate day = CardRules.day(now);
        Circles.Circle circle = circles.circle(learnerId);
        Circles.School school = circle.school();
        boolean inSchool = school != null && school.active() && "learner".equals(school.role());
        String scopeKind = inSchool ? "school" : "learner";
        UUID scopeId = inSchool ? school.id() : learnerId;
        DailyWord word = store.read("read daily word", connection -> GameStore.dailyWord(connection, scopeKind, scopeId, day));
        if (word == null) {
            MysteryRules.Candidate candidate = choose(learnerId, languageId, inSchool ? school.id() : null, scopeId, day, now);
            word = store.transaction("fix daily word",
                    connection -> GameStore.fixDailyWord(connection, scopeKind, scopeId, day, languageId, candidate));
        }
        DailyWord fixed = word;
        RoundRow round = store.transaction("open mystery", connection -> {
            GameStore.lock(connection, learnerId);
            RoundRow existing = GameStore.mysteryRound(connection, learnerId, fixed.id());
            if (existing != null) return existing;
            Instant midnight = CardRules.dayStart(day.plusDays(1)).toInstant();
            return GameStore.insertRound(connection, learnerId, GameRules.MYSTERY, languageId, null, fixed.id(), 0,
                    List.of(new Item("w", fixed.word(), fixed.article(), fixed.translation(), null, null, null, null, null,
                            null, null)), now, midnight.isAfter(now) ? midnight : now.plusSeconds(60), UUID.randomUUID());
        });
        return new Today(fixed, round);
    }

    /**
     * Tirage du mot : école, entrées présentes chez au moins la moitié de ses élèves ; élève sans école, les mots des cours
     * de ses cartes (jamais ceux de son carnet) ; repli, premiers modules A1 publiés puis la liste fixe. EVO-147 : seuls les
     * mots sûrs ({@link MysteryRules#safe}) et sans double écriture dans le lexique LinguaKlar.
     */
    private MysteryRules.Candidate choose(UUID learnerId, String languageId, UUID schoolId, UUID scopeId, LocalDate day,
                                          Instant now) {
        List<MysteryRules.Candidate> candidates = new ArrayList<>();
        MysteryRules.Dictionary dictionary = dictionary(learnerId, languageId);
        Set<String> unsafe = dictionary == null ? Set.of() : dictionary.unsafe();
        try {
            if (schoolId != null) {
                List<UUID> learners = circles.schoolMembersOrEmpty(learnerId, schoolId).stream()
                        .filter(member -> "learner".equals(member.role())).map(Circles.Member::id).toList();
                Map<String, Integer> counts = store.read("read school words",
                        connection -> GameStore.lexiconCounts(connection, learners, languageId));
                List<String> pool = MysteryRules.schoolPool(counts, learners.size());
                if (!pool.isEmpty()) decks.lexicon(learnerId, languageId, pool).values().forEach(content -> candidates.add(candidate(content)));
            } else {
                contents(learnerId, languageId, now).stream().filter(content -> CardRules.LEXICON.equals(content.kind()))
                        .forEach(content -> candidates.add(candidate(content)));
            }
            MysteryRules.Candidate picked = MysteryRules.pick(candidates, scopeId, day, unsafe);
            if (picked != null) return picked;
            List<MysteryRules.Candidate> first = decks.firstModules(learnerId, languageId, "A1", 3).stream()
                    .map(GameResource::candidate).toList();
            picked = MysteryRules.pick(first, scopeId, day, unsafe);
            if (picked != null) return picked;
        } catch (WebApplicationException error) {
            LOG.warnf("Mystery word sources unavailable (HTTP %d): fallback list", error.getResponse().getStatus());
        }
        return MysteryRules.pick(MysteryRules.FALLBACK, scopeId, day);
    }

    private static MysteryRules.Candidate candidate(Content content) {
        return new MysteryRules.Candidate(content.kind() + ":" + content.ref(), content.word(), content.article(),
                content.translation(), content.partOfSpeech());
    }

    /**
     * EVO-147 : lexique des essais, mots des cours publiés de tous les niveaux (réservoirs des jeux, gardés en mémoire) et
     * lignes du lexique LinguaKlar ; null si un cours publié est illisible ou s'il n'y en a aucun (tout mot compte alors).
     */
    private MysteryRules.Dictionary dictionary(UUID learnerId, String languageId) {
        List<GamePools.Pool> all = new ArrayList<>();
        for (String level : org.linguacap.common.Cefr.LEVELS) {
            try {
                GamePools.Pool pool = pools.level(learnerId, languageId, level);
                if (pool != null) all.add(pool);
            } catch (WebApplicationException unavailable) {
                return null;
            }
        }
        if (all.isEmpty()) return null;
        return MysteryRules.dictionary(Lexicon.words(all, null, lexicon.extras(languageId), "C2", true));
    }

    /**
     * EVO-147 : fiche du mot à la fin (et traduction anglaise de l'indice) : le mot avec sa majuscule, son article, son
     * pluriel, sa nature, ses traductions, l'exemple du cours et le son du cours (adresse temporaire de Médias, jamais
     * gardée) ; sans cours lisible, le mot du jour seul (majuscule d'un nom, article, traduction).
     */
    private MysteryEntry entry(UUID learnerId, String languageId, DailyWord word) {
        String display = MysteryRules.display(word.word(), word.article());
        Content content = null;
        String source = word.sourceRef();
        String prefix = CardRules.LEXICON + ":";
        if (source != null && source.startsWith(prefix)) {
            String ref = source.substring(prefix.length());
            try {
                content = decks.lexicon(learnerId, languageId, List.of(ref)).get(ref);
            } catch (WebApplicationException unavailable) {
                LOG.debugf("Mystery entry unavailable (HTTP %d)", unavailable.getResponse().getStatus());
            }
        }
        if (content == null || !word.word().equals(MysteryRules.candidateWord(content.word()))) {
            // Liste fixe (EVO-147) : sa traduction anglaise ; un mot du lexique illisible n'en a pas.
            return new MysteryEntry(display, word.article(), null, word.article() != null ? "noun" : null, word.translation(),
                    MysteryRules.fallbackEnglish(source), null, null);
        }
        LexiconContent.LexiconAudio audio = null;
        CardRules.AudioRef sound = content.audio();
        if (sound != null) {
            try {
                Map<String, Map<String, Object>> wanted = new LinkedHashMap<>();
                wanted.put(sound.key(), Map.of("assetId", sound.assetId(), "version", sound.assetVersion()));
                JsonNode file = lexicons.files(learnerId, wanted).get(sound.key());
                String url = file == null ? null : file.path("url").asText(null);
                if (url != null) audio = new LexiconContent.LexiconAudio(url, sound.start(), sound.end());
            } catch (WebApplicationException unavailable) {
                LOG.debugf("Mystery word sound unavailable (HTTP %d)", unavailable.getResponse().getStatus());
            }
        }
        return new MysteryEntry(MysteryRules.bare(content.word()), word.article(), Lexicon.plural(content.plural()),
                content.partOfSpeech(), word.translation(), blank(content.translationEn()), blank(content.example()), audio);
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private MysteryState state(UUID learnerId, String languageId, RoundRow round, DailyWord word, Rejected rejected,
                               Instant now) {
        List<MysteryRules.Guess> guesses = new ArrayList<>();
        boolean solved = false;
        for (String guess : guesses(round)) {
            guesses.add(new MysteryRules.Guess(guess, MysteryRules.feedback(guess, word.word())));
            solved |= guess.equals(word.word());
        }
        boolean finished = !round.open();
        boolean hintUsed = round.answers() != null && round.answers().path("hint").asBoolean(false);
        MysteryEntry entry = finished || hintUsed ? entry(learnerId, languageId, word) : null;
        MysteryHint hint = hintUsed ? new MysteryHint(word.translation(), entry == null ? null : entry.translationEn()) : null;
        MysteryRules.Stats stats = store.read("read mystery stats",
                connection -> MysteryRules.stats(GameStore.mysteryDays(connection, learnerId), CardRules.day(now)));
        return new MysteryState(word.day().toString(), word.scopeKind(), word.length(), MysteryRules.MAX_TRIES, guesses,
                solved, finished, finished ? word.word() : null, finished ? word.article() : null,
                finished ? word.translation() : null, finished ? round.score() : null, round.id(),
                finished ? entry : null, hintUsed, hint, MysteryRules.HINT_AFTER, MysteryRules.HINT_COST, refused(round),
                rejected, stats, CardRules.dayStart(word.day().plusDays(1)).toInstant().toString());
    }

    private static List<String> guesses(RoundRow round) {
        List<String> list = new ArrayList<>();
        if (round.answers() != null) round.answers().path("guesses").forEach(node -> list.add(node.asText()));
        return list;
    }

    /** EVO-147 : mots refusés de la partie (absents du lexique), dans l'ordre. */
    private static List<String> refused(RoundRow round) {
        List<String> list = new ArrayList<>();
        if (round.answers() != null) round.answers().path("refused").forEach(node -> list.add(node.asText()));
        return list;
    }

    /** Réponses de la manche à compléter (essais, indice, mots refusés), copiées. */
    private static ObjectNode answers(RoundRow round) {
        return round.answers() != null && round.answers().isObject() ? ((ObjectNode) round.answers()).deepCopy()
                : GameStore.JSON.createObjectNode();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Commun

    /**
     * Fin commune : manche enregistrée, records (manche ni trop rapide ni annulée : depuis toujours, semaine, jour),
     * participation au défi et événement « défi battu » la première fois que le score dépasse l'objectif.
     */
    static GameResult complete(Connection connection, RoundRow round, GameRules.Outcome outcome, JsonNode answers,
                               String learnerName, Instant now) throws SQLException {
        boolean counted = !outcome.flags().contains(GameRules.TOO_FAST);
        UUID learnerId = round.learnerId();
        // EVO-161 : le quiz d'un défi n'a pas de record (il n'existe qu'au défi).
        boolean quiz = GameRules.QUIZ.equals(round.game());
        BestRow previous = quiz ? null : GameStore.best(connection, learnerId, round.game(), "all", GameRules.ALL_TIME);
        boolean personalBest = false;
        Integer weekBest;
        if (quiz) {
            weekBest = null;
        } else if (counted) {
            BestRow all = GameStore.offer(connection, learnerId, round.game(), "all", GameRules.ALL_TIME, outcome.score(),
                    outcome.durationMs(), round.id(), now);
            personalBest = all.roundId().equals(round.id());
            weekBest = GameStore.offer(connection, learnerId, round.game(), "week", GameRules.periodStart("week", now),
                    outcome.score(), outcome.durationMs(), round.id(), now).score();
            GameStore.offer(connection, learnerId, round.game(), "day", GameRules.periodStart("day", now), outcome.score(),
                    outcome.durationMs(), round.id(), now);
        } else {
            BestRow week = GameStore.best(connection, learnerId, round.game(), "week", GameRules.periodStart("week", now));
            weekBest = week == null ? null : week.score();
        }
        ChallengeOutcome challenge = null;
        if (round.challengeId() != null) {
            ChallengeRow row = GameStore.challenge(connection, round.challengeId(), true);
            if (row != null) {
                EntryRow before = GameStore.entry(connection, row.id(), learnerId, true);
                String status = before == null ? ChallengeRules.PENDING : before.status();
                if (counted && ChallengeRules.open(row.status(), row.dueAt(), now)
                        && (before == null || !ChallengeRules.DECLINED.equals(before.status()))) {
                    EntryRow after = GameStore.play(connection, row, learnerId, learnerName, outcome.score(), round.id(), now);
                    status = after.status();
                    if (ChallengeRules.WON.equals(after.status()) && (before == null || !ChallengeRules.WON.equals(before.status()))) {
                        ObjectNode data = GameStore.JSON.createObjectNode().put("game", row.game())
                                .put("authorId", row.authorId().toString()).put("learnerName", learnerName)
                                .put("score", outcome.score());
                        if (row.targetScore() != null) data.put("targetScore", row.targetScore());
                        GameStore.emit(connection, "learning.challenge_beaten", row.id(), learnerId, data);
                    }
                }
                challenge = new ChallengeOutcome(row.id(), status, row.targetScore(),
                        counted && row.targetScore() != null && outcome.score() > row.targetScore());
            }
        }
        GameResult result = new GameResult(round.id(), round.game(), outcome.score(), outcome.maxScore(), outcome.correct(),
                outcome.total(), outcome.durationMs(), outcome.flags(), personalBest,
                previous == null ? null : previous.score(), weekBest, outcome.details(), challenge, outcome.moves(),
                outcome.hints(), outcome.bestStreak());
        GameStore.finish(connection, round.id(), outcome, answers, GameStore.JSON.valueToTree(result), now);
        return result;
    }

    private static GameResult stored(RoundRow round) {
        try {
            return GameStore.JSON.treeToValue(round.result(), GameResult.class);
        } catch (JsonProcessingException | IllegalArgumentException error) {
            throw HttpError.unavailable("Les jeux sont temporairement indisponibles.");
        }
    }

    /** Défi jouable par l'élève : ouvert, même jeu, adressé à lui (ou à son école) et pas refusé ; 404 sinon. */
    private Void playable(Connection connection, UUID learnerId, JsonNode me, UUID challengeId, String game, Instant now)
            throws SQLException {
        ChallengeRow challenge = GameStore.challenge(connection, challengeId, false);
        if (challenge == null) throw HttpError.notFound(ChallengeRules.NOT_FOUND);
        if (challenge.authorId().equals(learnerId)) {
            throw HttpError.conflict("Vous avez lancé ce défi : ce sont vos camarades qui le relèvent.");
        }
        EntryRow entry = GameStore.entry(connection, challengeId, learnerId, false);
        Circles.School school = Circles.fromProfile(learnerId, me).school();
        boolean schoolWide = ChallengeRules.SCHOOL.equals(challenge.scopeKind()) && school != null
                && school.id().equals(challenge.schoolId()) && "learner".equals(school.role());
        if (entry == null && !schoolWide) throw HttpError.notFound(ChallengeRules.NOT_FOUND);
        if (!ChallengeRules.open(challenge.status(), challenge.dueAt(), now)) throw HttpError.conflict(ChallengeRules.CLOSED);
        if (entry != null && ChallengeRules.DECLINED.equals(entry.status())) {
            throw HttpError.conflict(ChallengeRules.DECLINED_ALREADY);
        }
        if (!challenge.game().equals(game)) throw HttpError.conflict("Ce défi se joue à un autre jeu.");
        return null;
    }

    /**
     * Éléments d'une manche tirés des cours vus (409 si le contenu ne suffit pas) ; pairs : taille de Paires cachées
     * (EVO-147).
     */
    private List<Item> items(UUID learnerId, String languageId, String game, List<String> cardIds, int pairs, long seed,
                             Instant now) {
        Random random = new Random(seed);
        if (GameRules.CARD_GAMES.contains(game)) {
            CardDeck.Deck deck = decks.deck(learnerId, languageId, now, false);
            return GameContent.cardItems(game, cardIds, deck.cards(), deck.contents());
        }
        if (cardIds != null && !cardIds.isEmpty()) throw HttpError.badRequest("cardIds ne sert qu’aux jeux de cartes.");
        Collection<Content> contents = contents(learnerId, languageId, now);
        if (SortGames.is(game)) {
            List<Item> sorted = sortSource(learnerId, languageId, contents).draw(game, SortGames.ROUND_ITEMS,
                    SortGames.MIN_ITEMS, random);
            if (sorted == null) throw HttpError.conflict(GameRules.LOCKED);
            return sorted;
        }
        if (GridGames.is(game)) {
            List<Item> grid = sortSource(learnerId, languageId, contents).drawGrid(game, GridGames.roundItems(game),
                    GridGames.minimum(game), random);
            if (grid == null) throw HttpError.conflict(GameRules.LOCKED);
            return grid;
        }
        if (LetterGames.is(game)) {
            List<Item> letters = sortSource(learnerId, languageId, contents).drawLetters(game, LetterGames.roundItems(game),
                    LetterGames.minimum(game), random);
            if (letters == null) throw HttpError.conflict(GameRules.LOCKED);
            return letters;
        }
        List<Item> items = switch (game) {
            case GameRules.MEMORY -> GameContent.memoryItems(contents, random, pairs);
            case GameRules.ARTICLES -> GameContent.articleItems(contents, random);
            default -> GameContent.sentenceItems(contents, random);
        };
        if (items == null && GameRules.MEMORY.equals(game) && pairs > GameRules.MEMORY_PAIRS
                && GameContent.memoryItems(contents, new Random(0)) != null) {
            throw HttpError.conflict(GameRules.memoryLacking(pairs));
        }
        if (items == null) throw HttpError.conflict(GameRules.LOCKED);
        return items;
    }

    /**
     * EVO-157 : éléments d'une manche « sur tout le niveau » : réservoir du cours publié du niveau en cours de l'élève,
     * longueur de la partie seule (Paires cachées : la taille choisie ; Der, die, das chrono : 40 noms, EVO-147) ; 409
     * sans niveau en cours ou si le réservoir ne suffit pas pour ce jeu.
     */
    private List<Item> levelItems(UUID learnerId, String languageId, String level, String game, int pairs, long seed) {
        if (level == null) throw HttpError.conflict(NO_LEVEL);
        GamePools.Pool pool = pools.level(learnerId, languageId, level);
        if (GameRules.MEMORY.equals(game)) {
            List<Item> tiles = pool == null ? null : GameContent.memoryItems(GamePools.contents(pool), new Random(seed), pairs);
            if (tiles != null) return tiles;
            if (pairs > GameRules.MEMORY_PAIRS && pool != null
                    && GameContent.memoryItems(GamePools.contents(pool), new Random(0)) != null) {
                throw HttpError.conflict(GameRules.memoryLacking(pairs));
            }
            throw HttpError.conflict(levelLacking(level));
        }
        List<GamePools.Pool> earlier = SortGames.is(game) || GridGames.is(game) || LetterGames.is(game)
                ? pools.earlier(learnerId, languageId, level) : List.of();
        LevelDraws.Draw draw = LevelDraws.soloDraw(game, pool, earlier, lexicon.extras(languageId), seed);
        if (draw == null) throw HttpError.conflict(levelLacking(level));
        return draw.items();
    }

    /** Sources du jeu de cartes de l'élève (lexique des modules commencés, mots du carnet) ; vide sans catalogue. */
    private Collection<Content> contents(UUID learnerId, String languageId, Instant now) {
        CardDeck.Deck deck = decks.deck(learnerId, languageId, now, false);
        return deck.contents() == null ? List.of() : deck.contents().values();
    }

    private GameRound view(RoundRow round, Instant now) {
        RoundChallenge challenge = null;
        if (round.challengeId() != null) {
            ChallengeRow row = store.read("read challenge", connection -> GameStore.challenge(connection, round.challengeId(), false));
            if (row != null) challenge = new RoundChallenge(row.id(), row.targetScore());
        }
        GameRound view = roundView(round, now, challenge);
        return soundedGame(round.game()) ? withSounds(lexicons, view, round) : view;
    }

    /**
     * Paires cachées, Écoute et Écrire le mot (EVO-147) : adresse temporaire du son de lexique des mots qui en ont un (mots
     * des cours). Sans Médias, les mots restent sans son : le navigateur prend la voix allemande s'il en a une. Sert aussi
     * à la partie d'un défi LinguaKlar du jour.
     */
    static GameRound withSounds(LexiconContent lexicons, GameRound view, RoundRow round) {
        Map<String, Map<String, Object>> wanted = new LinkedHashMap<>();
        for (Item item : round.items()) {
            if (item.audio() == null) continue;
            wanted.put(item.audio().key(), Map.of("assetId", item.audio().assetId(), "version", item.audio().assetVersion()));
        }
        if (wanted.isEmpty()) return view;
        Map<String, JsonNode> files = lexicons.files(round.learnerId(), wanted);
        List<GameRules.ItemView> items = new ArrayList<>();
        for (int i = 0; i < view.items().size(); i++) {
            CardRules.AudioRef audio = round.items().get(i).audio();
            JsonNode file = audio == null ? null : files.get(audio.key());
            String url = file == null ? null : file.path("url").asText(null);
            items.add(url == null ? view.items().get(i)
                    : view.items().get(i).withAudio(new LexiconContent.LexiconAudio(url, audio.start(), audio.end())));
        }
        return new GameRound(view.id(), view.game(), view.status(), view.startedAt(), view.expiresAt(),
                view.timeLimitSeconds(), view.serverTime(), List.copyOf(items), view.rules(), view.challenge(), view.closed());
    }

    /** Vue du joueur d'une manche (corrigé jamais servi) ; closed : phrases ou questions déjà corrigées (reprise). */
    static GameRound roundView(RoundRow round, Instant now, RoundChallenge challenge) {
        return new GameRound(round.id(), round.game(), round.status(), text(round.startedAt()), text(round.expiresAt()),
                GameRules.timeLimitSeconds(round.game()), CardRules.utc(now).toString(),
                round.items().stream().map(item -> GameRules.view(round.game(), item)).toList(),
                GameRules.rules(round.game(), round.items()), challenge, closed(round));
    }

    /**
     * Éléments déjà corrigés d'une manche vérifiée au fil du jeu (phrase réussie ou à court d'essais, question répondue,
     * élément rangé d'un jeu de classement).
     */
    static List<String> closed(RoundRow round) {
        if (!GameRules.checked(round.game())) return List.of();
        JsonNode attempts = round.answers() == null ? null : round.answers().path("attempts");
        if (attempts == null || !attempts.isObject()) return List.of();
        List<String> closed = new ArrayList<>();
        for (Item item : round.items()) {
            JsonNode list = attempts.path(item.id());
            if (!list.isArray() || list.isEmpty()) continue;
            if (LetterGames.is(round.game())) {
                if (LetterGames.closed(round.game(), list)) closed.add(item.id());
                continue;
            }
            boolean solved = false;
            for (JsonNode attempt : list) solved |= attempt.path("correct").asBoolean(false);
            if (GameRules.choices(round.game()) || GridGames.table(round.game()) || solved
                    || list.size() >= GameRules.SENTENCE_ATTEMPTS) {
                closed.add(item.id());
            }
        }
        return List.copyOf(closed);
    }

    private static RoundRow mine(Connection connection, UUID roundId, UUID learnerId) throws SQLException {
        RoundRow round = GameStore.lockRound(connection, roundId);
        if (round == null || !round.learnerId().equals(learnerId)) throw HttpError.notFound(ROUND_NOT_FOUND);
        return round;
    }

    private JsonNode learner(UUID learnerId) {
        JsonNode me = identities.current(learnerId);
        if (!"learner".equals(me.path("role").asText())) throw HttpError.forbidden(LEARNERS_ONLY);
        return me;
    }

    private static String language(JsonNode me) {
        String languageId = LibraryContent.nullable(me.path("languageId"));
        return languageId == null ? LibraryContent.LEGACY_LANGUAGE : languageId;
    }

    private static Best best(BestRow row) {
        return row == null ? null : new Best(row.score(), text(row.achievedAt()));
    }

    static final String LEVEL_SOURCE = "level";
    static final String NO_LEVEL = "Choisissez d’abord votre niveau (votre parcours) pour jouer sur tout le niveau.";

    /** 409 d'une manche « tout le niveau » (EVO-157) dont le réservoir ne suffit pas pour ce jeu. */
    static String levelLacking(String levelCode) {
        return "Les cours du niveau " + levelCode + " n’ont pas encore assez de mots pour ce jeu : choisissez-en un autre.";
    }

    static UUID required(String value, String message) {
        UUID id = ChallengeRules.uuid(value);
        if (id == null) throw HttpError.badRequest(message);
        return id;
    }

    private static String text(java.time.OffsetDateTime value) {
        return value == null ? null : value.toString();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Formes

    public record Best(int score, String at) {}

    /**
     * reason : pourquoi le jeu n'est pas encore ouvert (null s'il l'est) ; todayPlayed : parties terminées aujourd'hui ;
     * pairs (EVO-147, Paires cachées seulement) : tailles possibles avec les mots déjà vus (6, 8, 10).
     */
    public record GameSummary(String game, boolean available, String reason, Best best, Best weekBest, int todayPlayed,
                              @JsonInclude(JsonInclude.Include.NON_NULL) List<Integer> pairs) {
        public GameSummary(String game, boolean available, String reason, Best best, Best weekBest, int todayPlayed) {
            this(game, available, reason, best, weekBest, todayPlayed, null);
        }
    }

    /**
     * Mot mystère de l'accueil des jeux ; EVO-147 : scope (school : le mot de l'école, learner : un mot à soi), length
     * (lettres du mot du jour, null tant que la partie n'est pas ouverte), streak (jours joués d'affilée).
     */
    public record MysterySummary(boolean available, boolean done, boolean solved, int tries, String scope,
                                 @JsonInclude(JsonInclude.Include.NON_NULL) Integer length, int streak) {
        public MysterySummary(boolean available, boolean done, boolean solved, int tries) {
            this(available, done, solved, tries, "learner", null, 0);
        }
    }

    /** received : défis à relever ; sent : défis lancés encore ouverts. */
    public record ChallengeCounts(int received, int sent) {}

    /**
     * level (EVO-157) : niveau en cours de l'élève et jeux jouables sur tout ce niveau (réservoir du cours publié), ou null.
     */
    public record GamesOverview(List<GameSummary> games, MysterySummary mystery, ChallengeCounts challenges,
                                LevelSummary level) {}

    /**
     * Niveau en cours de l'élève et jeux qu'il peut jouer sur tout le niveau (EVO-157) ; memoryPairs (EVO-147) : tailles
     * de Paires cachées possibles sur le niveau.
     */
    public record LevelSummary(String levelCode, List<String> games,
                               @JsonInclude(JsonInclude.Include.NON_NULL) List<Integer> memoryPairs) {
        public LevelSummary(String levelCode, List<String> games) {
            this(levelCode, games, null);
        }
    }

    /**
     * source (EVO-157) : « level » pour tirer la manche du réservoir du niveau ; absent : cours vus et cartes du jour.
     * pairs (EVO-147) : taille d'une manche de Paires cachées, 6 (par défaut), 8 ou 10 paires.
     */
    public record StartRequest(String clientId, String challengeId, List<String> cardIds, String source, Integer pairs) {
        public StartRequest(String clientId, String challengeId, List<String> cardIds) {
            this(clientId, challengeId, cardIds, null, null);
        }

        public StartRequest(String clientId, String challengeId, List<String> cardIds, String source) {
            this(clientId, challengeId, cardIds, source, null);
        }
    }

    public record RoundChallenge(UUID challengeId, Integer targetScore) {}

    /** Manche ouverte : éléments vus par le joueur (jamais le corrigé), règles, heure du serveur. */
    public record GameRound(UUID id, String game, String status, String startedAt, String expiresAt,
                            Integer timeLimitSeconds, String serverTime, List<GameRules.ItemView> items,
                            GameRules.RulesView rules, RoundChallenge challenge, List<String> closed) {}

    /**
     * Phrase (itemId, order), question du quiz d'un défi (itemId, choice : null quand le temps est écoulé) ou tableau d'un
     * jeu de grille (EVO-159 : itemId, cells — identifiant de case → texte écrit). EVO-147, Der, die, das chrono : itemId,
     * choice (der, die ou das) et atMs (instant de la réponse depuis le début de la manche, sur l'appareil ; facultatif).
     */
    public record SentenceAnswer(String itemId, List<String> order, String choice, Map<String, String> cells, String word,
                                 Long atMs, Boolean hint) {
        public SentenceAnswer(String itemId, List<String> order, String choice, Map<String, String> cells, String word,
                              Long atMs) {
            this(itemId, order, choice, cells, word, atMs, null);
        }

        public SentenceAnswer(String itemId, List<String> order) {
            this(itemId, order, null, null, null, null);
        }

        public SentenceAnswer(String itemId, List<String> order, String choice) {
            this(itemId, order, choice, null, null, null);
        }

        public SentenceAnswer(String itemId, List<String> order, String choice, Map<String, String> cells) {
            this(itemId, order, choice, cells, null, null);
        }

        public SentenceAnswer(String itemId, List<String> order, String choice, Map<String, String> cells, String word) {
            this(itemId, order, choice, cells, word, null);
        }
    }

    /**
     * correctIds et explanation : bonne réponse d'une question du quiz d'un défi (EVO-161) ou d'un jeu de classement
     * (EVO-158 : bonne case, règle en lignes séparées par un saut de ligne), sinon null. Jeux de classement : solution
     * (forme juste : « die Häuser », « mit + Dat. », « ist angekommen ») et example (phrase du cours), ce dernier écrit
     * seulement quand il existe (la réponse des autres jeux garde sa forme). Tableau d'un jeu de grille (EVO-159) : cells,
     * la correction de chaque case (forme juste, réponse donnée, règle courte d'une case fausse), et la règle du tableau
     * dans explanation. Jeu de lettres (EVO-160) : word, la proposition corrigée (statut, mot reconnu, points, remarque) ;
     * solution, le plus long mot possible (Mot-fleuve) ou le mot attendu (Lettres mêlées) d'un élément clos. Phrase en
     * désordre (EVO-147) : placed, place juste ou non de chaque mot d'un essai manqué ; explanation, la règle d'ordre des
     * mots quand la phrase se ferme (réussie ou à court d'essais) et qu'elle est sûre ; hint, l'indice demandé (hint : true) ;
     * points, les points de la phrase quand elle se ferme (ceux du score de la fin : 20, 15, 10, 5 ou 0).
     */
    public record SentenceCheck(boolean correct, int attemptsLeft, String solution, List<String> correctIds,
                                String explanation, @JsonInclude(JsonInclude.Include.NON_NULL) String example,
                                @JsonInclude(JsonInclude.Include.NON_NULL) List<GridGames.CellCheck> cells,
                                @JsonInclude(JsonInclude.Include.NON_NULL) LetterGames.Proposal word,
                                @JsonInclude(JsonInclude.Include.NON_NULL) List<Boolean> placed,
                                @JsonInclude(JsonInclude.Include.NON_NULL) GameRules.SentenceHint hint,
                                @JsonInclude(JsonInclude.Include.NON_NULL) Integer points) {
        public SentenceCheck(boolean correct, int attemptsLeft, String solution, List<String> correctIds,
                             String explanation, String example, List<GridGames.CellCheck> cells, LetterGames.Proposal word,
                             List<Boolean> placed, GameRules.SentenceHint hint) {
            this(correct, attemptsLeft, solution, correctIds, explanation, example, cells, word, placed, hint, null);
        }

        public SentenceCheck(boolean correct, int attemptsLeft, String solution, List<String> correctIds,
                             String explanation, String example, List<GridGames.CellCheck> cells, LetterGames.Proposal word) {
            this(correct, attemptsLeft, solution, correctIds, explanation, example, cells, word, null, null);
        }

        public SentenceCheck(boolean correct, int attemptsLeft, String solution) {
            this(correct, attemptsLeft, solution, null, null, null, null, null);
        }

        public SentenceCheck(boolean correct, int attemptsLeft, String solution, List<String> correctIds,
                             String explanation, String example, List<GridGames.CellCheck> cells) {
            this(correct, attemptsLeft, solution, correctIds, explanation, example, cells, null);
        }

        public SentenceCheck(boolean correct, int attemptsLeft, String solution, List<String> correctIds,
                             String explanation) {
            this(correct, attemptsLeft, solution, correctIds, explanation, null, null);
        }

        public SentenceCheck(boolean correct, int attemptsLeft, String solution, List<String> correctIds,
                             String explanation, String example) {
            this(correct, attemptsLeft, solution, correctIds, explanation, example, null);
        }
    }

    public record FinishRequest(List<GameRules.Answer> answers, Long durationMs, String clientId) {}

    /** status : état de la participation (pending, played, won…) ; beaten : ce score bat l'objectif. */
    public record ChallengeOutcome(UUID challengeId, String status, Integer targetScore, boolean beaten) {}

    /**
     * Résultat recalculé : personalBest (nouveau record depuis toujours), previousBest (record d'avant), weekBest
     * (record de la semaine après la manche), flags (too_fast, late, clock), correction par élément ; moves et hints
     * (EVO-147, Paires cachées seulement) : coups joués et coups de pouce pris ; bestStreak (EVO-147, Der, die, das chrono
     * seulement) : plus longue série de bonnes réponses.
     */
    public record GameResult(UUID roundId, String game, int score, int maxScore, int correct, int total, long durationMs,
                             List<String> flags, boolean personalBest, Integer previousBest, Integer weekBest,
                             List<GameRules.Detail> details, ChallengeOutcome challenge,
                             @JsonInclude(JsonInclude.Include.NON_NULL) Integer moves,
                             @JsonInclude(JsonInclude.Include.NON_NULL) Integer hints,
                             @JsonInclude(JsonInclude.Include.NON_NULL) Integer bestStreak) {
        public GameResult(UUID roundId, String game, int score, int maxScore, int correct, int total, long durationMs,
                          List<String> flags, boolean personalBest, Integer previousBest, Integer weekBest,
                          List<GameRules.Detail> details, ChallengeOutcome challenge) {
            this(roundId, game, score, maxScore, correct, total, durationMs, flags, personalBest, previousBest, weekBest,
                    details, challenge, null, null, null);
        }

        public GameResult(UUID roundId, String game, int score, int maxScore, int correct, int total, long durationMs,
                          List<String> flags, boolean personalBest, Integer previousBest, Integer weekBest,
                          List<GameRules.Detail> details, ChallengeOutcome challenge, Integer moves, Integer hints) {
            this(roundId, game, score, maxScore, correct, total, durationMs, flags, personalBest, previousBest, weekBest,
                    details, challenge, moves, hints, null);
        }

        /** Même résultat avec d'autres corrections (EVO-147 : son des noms de Der, die, das chrono). */
        GameResult withDetails(List<GameRules.Detail> value) {
            return new GameResult(roundId, game, score, maxScore, correct, total, durationMs, flags, personalBest,
                    previousBest, weekBest, value, challenge, moves, hints, bestStreak);
        }
    }

    public record PlayedRound(UUID id, String game, Integer score, Integer maxScore, Integer correct, Integer total,
                              Integer durationMs, String finishedAt, List<String> flags, UUID challengeId) {}

    public record GameHistory(List<PlayedRound> rounds) {}

    public record GuessRequest(String guess) {}

    /**
     * Mot mystère : solution, article, traduction et score servis seulement à la fin (finished). EVO-147 : entry (fiche
     * du mot, à la fin seulement), hintUsed et hint (traduction, une fois l'indice demandé), hintAfter et hintCost (règle
     * de l'indice), refused (mots absents du lexique, sans essai coûté), rejected (essai refusé par cette réponse),
     * stats (parties de l'élève), nextAt (mot suivant, minuit à Paris).
     */
    public record MysteryState(String day, String scope, int length, int maxTries, List<MysteryRules.Guess> guesses,
                               boolean solved, boolean finished, String solution, String article, String translation,
                               Integer score, UUID roundId,
                               @JsonInclude(JsonInclude.Include.NON_NULL) MysteryEntry entry,
                               boolean hintUsed,
                               @JsonInclude(JsonInclude.Include.NON_NULL) MysteryHint hint,
                               int hintAfter, int hintCost, List<String> refused,
                               @JsonInclude(JsonInclude.Include.NON_NULL) Rejected rejected,
                               MysteryRules.Stats stats, String nextAt) {
        public MysteryState(String day, String scope, int length, int maxTries, List<MysteryRules.Guess> guesses,
                            boolean solved, boolean finished, String solution, String article, String translation,
                            Integer score, UUID roundId) {
            this(day, scope, length, maxTries, guesses, solved, finished, solution, article, translation, score, roundId,
                    null, false, null, MysteryRules.HINT_AFTER, MysteryRules.HINT_COST, List.of(), null,
                    MysteryRules.Stats.NONE, null);
        }
    }

    /** EVO-147 : essai refusé sans coûter d'essai : unknown (absent du lexique LinguaKlar) ou repeated (déjà proposé). */
    public record Rejected(String word, String reason) {}

    /** EVO-147 : indice du mot mystère, sa traduction française et, si le cours la donne, anglaise. */
    public record MysteryHint(String translation, @JsonInclude(JsonInclude.Include.NON_NULL) String translationEn) {}

    /**
     * EVO-147 : fiche du mot mystère à la fin : mot avec sa majuscule (« Haus »), article, pluriel, nature, traductions,
     * exemple du cours, son du cours (adresse temporaire) ; les champs absents du cours restent null.
     */
    public record MysteryEntry(String word, String article, String plural, String partOfSpeech, String translation,
                               String translationEn, String example, LexiconContent.LexiconAudio audio) {}
}
