package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;
import org.linguacap.learning.GameRules.Answer;
import org.linguacap.learning.GameRules.Item;

/**
 * Parties en direct des jeux d'Apprentissage (EVO-154), sans base : testées unitairement. Mêmes règles d'attente que
 * les parties rapides du quiz (Évaluations, {@code MatchRules}) :
 * <ul>
 *   <li>{@link #QUICK} (partie rapide) : 2 à 4 élèves du même niveau, au même jeu ; seul, les connectés du niveau sont
 *   invités tout de suite, les autres par notification après {@link #OFFLINE_AFTER} ; dès le 2e joueur, courte attente
 *   ({@link #FILL_WAIT}) puis départ (tout de suite à 4) ; après {@link #GHOST_AFTER} seul, partie contre le parcours
 *   enregistré d'un vrai joueur du niveau, ou annulation ;</li>
 *   <li>{@link #DUEL} (défi en direct) : salle privée du lanceur et d'un camarade (même école ou classe commune), au
 *   niveau le plus bas des deux ; {@link #ACCEPT_WITHIN} pour accepter ou refuser ; refus : {@link #DECLINED}, silence :
 *   {@link #MISSED}.</li>
 * </ul>
 * Une partie lancée est une course : chaque joueur a sa manche (mêmes éléments, même graine), qui part pour tous après
 * le compte à rebours ({@link #COUNTDOWN}) et se termine par les routes habituelles des manches (score recalculé par le
 * serveur, records). Pendant la course, chaque joueur envoie ses réponses au fil du jeu ({@code progress}) : le serveur
 * en tire l'avancement de chacun (réponses, bonnes réponses, points, série), vu par les autres. Un joueur sans nouvelles
 * depuis {@link #SEEN_TTL} a quitté la partie, les autres continuent. Durée : 60 s pour un jeu chronométré, sinon
 * {@link #UNTIMED_LIMIT} ; la course est finie quand chaque joueur encore là a terminé (fantôme compris), ou à
 * l'échéance.
 */
final class LiveRaceRules {
    static final String WAITING = "waiting";
    static final String STARTED = "started";
    static final String CANCELLED = "cancelled";
    static final String EXPIRED = "expired";
    static final String DECLINED = "declined";
    static final String MISSED = "missed";
    static final String QUICK = "quick";
    static final String DUEL = "duel";
    static final int MIN_PLAYERS = 2;
    static final int MAX_PLAYERS = 4;
    static final int DUEL_PLAYERS = 2;
    static final Duration FILL_WAIT = Duration.ofSeconds(10);
    static final Duration OFFLINE_AFTER = Duration.ofSeconds(30);
    static final Duration GHOST_AFTER = Duration.ofMinutes(2);
    static final Duration ACCEPT_WITHIN = Duration.ofMinutes(2);
    static final Duration SEEN_TTL = Duration.ofSeconds(20);
    static final Duration MAX_WAIT = Duration.ofMinutes(10);
    static final Duration KEEP = Duration.ofDays(7);
    static final Duration RECORDED_WITHIN = Duration.ofDays(60);
    /** Compte à rebours commun avant le départ de la course. */
    static final Duration COUNTDOWN = Duration.ofSeconds(5);
    /** Durée d'une course sans chrono (Relier les mots, Écrire le mot, Écoute, Paires cachées, Phrase en désordre). */
    static final Duration UNTIMED_LIMIT = Duration.ofMinutes(5);
    static final int MAX_TIMELINE = 400;

    static final String PLAYING = "playing";
    static final String FINISHED = "finished";
    static final String LEFT = "left";
    static final String TIMEOUT = "timeout";

    static final String NOT_FOUND = "Cette partie en direct est introuvable.";
    static final String MYSTERY_NOT_LIVE =
            "Le mot mystère du jour ne se joue pas en direct : c’est le même mot pour toute l’école, une partie par jour.";

    /**
     * Jeux jouables en direct chez Apprentissage (le quiz est chez Évaluations ; le mot mystère, jamais), jeux de
     * classement d'EVO-158 et jeux de grille d'EVO-159 compris.
     */
    static final List<String> GAMES = List.of(GameRules.MATCH, GameRules.TYPING, GameRules.LISTENING, GameRules.SPEED,
            GameRules.MEMORY, GameRules.ARTICLES, GameRules.SENTENCE, GameRules.GENDERS, GameRules.PLURALS,
            GameRules.CASES, GameRules.VERBS, GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION,
            GameRules.LETTERS, GameRules.LONGEST, GameRules.ANAGRAMS);

    /** Noms des jeux dans les messages (comme dans « Jeux »). */
    static final Map<String, String> NAMES = Map.ofEntries(Map.entry(GameRules.MATCH, "Relier les mots"),
            Map.entry(GameRules.TYPING, "Écrire le mot"), Map.entry(GameRules.LISTENING, "Écoute"),
            Map.entry(GameRules.SPEED, "Contre-la-montre"), Map.entry(GameRules.MEMORY, "Paires cachées"),
            Map.entry(GameRules.ARTICLES, "Der, die, das chrono"), Map.entry(GameRules.SENTENCE, "Phrase en désordre"),
            Map.entry(GameRules.GENDERS, "Genre avancé"), Map.entry(GameRules.PLURALS, "Pluriels"),
            Map.entry(GameRules.CASES, "Prépositions et cas"), Map.entry(GameRules.VERBS, "Verbes"),
            Map.entry(GameRules.CATEGORIES, "Stadt, Land, Fluss"), Map.entry(GameRules.CONJUGATION, "Conjugaison"),
            Map.entry(GameRules.DECLENSION, "Déclinaison"), Map.entry(GameRules.LETTERS, "Moisson de mots"),
            Map.entry(GameRules.LONGEST, "Mot-fleuve"), Map.entry(GameRules.ANAGRAMS, "Lettres mêlées"));

    private LiveRaceRules() {}

    /** Jeu d'une partie en direct ; 400 pour le mot mystère et un jeu inconnu. */
    static String game(String value) {
        if (GameRules.MYSTERY.equals(value)) throw HttpError.badRequest(MYSTERY_NOT_LIVE);
        if (value == null || !GAMES.contains(value)) throw HttpError.badRequest("Jeu inconnu pour une partie en direct.");
        return value;
    }

    /**
     * Éléments tirés pour une partie : 10 mots (Relier les mots en deux manches de cinq, Écrire le mot, Écoute), 40 pour
     * Contre-la-montre (60 s), 6 paires (12 cartes) pour Paires cachées, 40 noms au plus pour Der/die/das, 5 phrases,
     * 12 éléments pour un jeu de classement (EVO-158), 5 colonnes de Stadt, Land, Fluss, 4 tableaux de conjugaison, 3 de
     * déclinaison (EVO-159).
     */
    static int itemCount(String game) {
        return switch (game) {
            case GameRules.SPEED, GameRules.ARTICLES -> 40;
            case GameRules.MEMORY -> 2 * GameRules.MEMORY_PAIRS;
            case GameRules.SENTENCE -> GameRules.SENTENCES;
            case GameRules.GENDERS, GameRules.PLURALS, GameRules.CASES, GameRules.VERBS -> SortGames.ROUND_ITEMS;
            case GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION -> GridGames.roundItems(game);
            // EVO-160 : un tirage de Moisson de mots, 5 tirages de Mot-fleuve, 8 mots de Lettres mêlées.
            case GameRules.LETTERS, GameRules.LONGEST, GameRules.ANAGRAMS -> LetterGames.roundItems(game);
            default -> 10;
        };
    }

    /** Total affiché d'une manche (null pour un jeu chronométré : on compte les réponses données). */
    static Integer total(String game, int items) {
        if (GameRules.timed(game)) return null;
        return GameRules.MEMORY.equals(game) ? items / 2 : items;
    }

    /** Total affiché d'après les éléments : cases à remplir d'un tableau (EVO-159), sinon {@link #total(String, int)}. */
    static Integer total(String game, List<Item> items) {
        if (LetterGames.is(game)) return LetterGames.total(game, items);
        return GridGames.table(game) ? GridGames.inputs(items) : total(game, items.size());
    }

    /**
     * Durée de la course : 60 s pour un jeu chronométré, 120 s pour Stadt, Land, Fluss (EVO-159) et Moisson de mots
     * (EVO-160), 5 minutes sinon.
     */
    static Duration limit(String game) {
        if (GameRules.CATEGORIES.equals(game)) return Duration.ofSeconds(GridGames.CATEGORY_SECONDS);
        if (GameRules.LETTERS.equals(game)) return Duration.ofSeconds(LetterGames.HARVEST_SECONDS);
        return GameRules.timed(game) ? Duration.ofSeconds(GameRules.TIMED_SECONDS) : UNTIMED_LIMIT;
    }

    /** Échéance des manches d'une partie : départ, durée de la course, 15 s de grâce. */
    static Instant expiresAt(String game, Instant startsAt) {
        return startsAt.plus(limit(game)).plus(GameRules.GRACE);
    }

    /** Niveau d'un défi en direct : le plus bas des deux, pour que chacun puisse jouer. */
    static String duelLevel(String first, String second) {
        int a = Cefr.rank(first);
        int b = Cefr.rank(second);
        if (a <= 0) return b <= 0 ? null : second;
        if (b <= 0) return first;
        return a <= b ? first : second;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Salle d'attente

    /** Place d'un joueur ; ghost : parcours enregistré (jamais présent en attente). */
    record Seat(UUID playerId, String name, OffsetDateTime joinedAt, OffsetDateTime seenAt, OffsetDateTime leftAt,
                UUID roundId, boolean ghost) {
        boolean present(OffsetDateTime now) {
            return !ghost && leftAt == null && seenAt != null && !seenAt.isBefore(now.minus(SEEN_TTL));
        }
    }

    /** Salle telle que lue en base. */
    record Room(UUID id, String kind, String game, String levelCode, String languageId, UUID launcherId, UUID inviteeId,
                String inviteeName, String status, int itemCount, OffsetDateTime createdAt, OffsetDateTime filledAt,
                OffsetDateTime invitedOnlineAt, OffsetDateTime invitedOfflineAt, OffsetDateTime decidedAt,
                OffsetDateTime startsAt, boolean ghost, List<Seat> seats) {
        int present(OffsetDateTime now) {
            return (int) seats.stream().filter(seat -> seat.present(now)).count();
        }

        Seat seat(UUID playerId) {
            return playerId == null ? null : seats.stream().filter(seat -> seat.playerId().equals(playerId)).findFirst()
                    .orElse(null);
        }

        boolean waiting() {
            return WAITING.equals(status);
        }

        boolean started() {
            return STARTED.equals(status);
        }

        boolean duel() {
            return DUEL.equals(kind);
        }

        int maxPlayers() {
            return duel() ? DUEL_PLAYERS : MAX_PLAYERS;
        }
    }

    enum Decision { NONE, START, INVITE_OFFLINE, EXPIRE, CANCEL, MISS }

    /** Ce que la salle doit faire à cet instant. */
    static Decision decide(Room room, OffsetDateTime now) {
        if (!room.waiting()) return Decision.NONE;
        int present = room.present(now);
        if (room.duel()) {
            Seat launcher = room.seat(room.launcherId());
            if (launcher == null || !launcher.present(now)) return Decision.CANCEL;
            if (present >= DUEL_PLAYERS) return Decision.START;
            if (!now.isBefore(room.createdAt().plus(ACCEPT_WITHIN))) return Decision.MISS;
            return Decision.NONE;
        }
        if (present == 0) return Decision.CANCEL;
        if (!now.isBefore(room.createdAt().plus(MAX_WAIT))) return Decision.EXPIRE;
        if (present >= MAX_PLAYERS) return Decision.START;
        if (present >= MIN_PLAYERS && room.filledAt() != null && !now.isBefore(room.filledAt().plus(FILL_WAIT))) {
            return Decision.START;
        }
        if (present == 1 && room.invitedOfflineAt() == null && !now.isBefore(room.createdAt().plus(OFFLINE_AFTER))) {
            return Decision.INVITE_OFFLINE;
        }
        return Decision.NONE;
    }

    /** Heure où la salle se remplit (2e joueur présent), gardée ; vide si un seul joueur reste. */
    static OffsetDateTime filledAt(Room room, OffsetDateTime now) {
        if (room.present(now) < MIN_PLAYERS) return null;
        return room.filledAt() == null ? now : room.filledAt();
    }

    /** Départ prévu d'une salle en attente qui compte 2 joueurs (courte attente des suivants), sinon null. */
    static OffsetDateTime startsAt(Room room, OffsetDateTime now) {
        if (!room.waiting()) return room.startsAt();
        if (room.duel()) return room.present(now) >= DUEL_PLAYERS ? now : null;
        return room.present(now) >= MIN_PLAYERS && room.filledAt() != null ? room.filledAt().plus(FILL_WAIT) : null;
    }

    static boolean ghostOffered(Room room, OffsetDateTime now) {
        return QUICK.equals(room.kind()) && room.waiting() && room.present(now) == 1
                && !now.isBefore(room.createdAt().plus(GHOST_AFTER));
    }

    static OffsetDateTime ghostAt(Room room) {
        return QUICK.equals(room.kind()) && room.waiting() ? room.createdAt().plus(GHOST_AFTER) : null;
    }

    static OffsetDateTime acceptBy(Room room) {
        return room.duel() && room.waiting() ? room.createdAt().plus(ACCEPT_WITHIN) : null;
    }

    /** Étape de l'attente (comme le quiz) : searching, online, offline, ghost, filling, invited ; sinon l'état final. */
    static String stage(Room room, OffsetDateTime now) {
        if (!room.waiting()) return room.status();
        if (room.duel()) return room.present(now) >= DUEL_PLAYERS ? "filling" : "invited";
        if (room.present(now) >= MIN_PLAYERS) return "filling";
        if (ghostOffered(room, now)) return "ghost";
        if (room.invitedOfflineAt() != null) return "offline";
        if (room.invitedOnlineAt() != null) return "online";
        return "searching";
    }

    /** Un défi ne se voit que par son lanceur et le camarade défié. */
    static boolean party(Room room, UUID viewerId) {
        return !room.duel() || room.launcherId().equals(viewerId) || viewerId.equals(room.inviteeId());
    }

    /** Invitation : open, full, ended ; joined pour un joueur déjà dans la salle. */
    static String invitation(Room room, UUID viewerId, OffsetDateTime now) {
        Seat seat = room.seat(viewerId);
        if (seat != null && !seat.ghost() && seat.leftAt() == null && (room.waiting() || room.started())) return "joined";
        Decision decision = decide(room, now);
        if (!room.waiting() || decision == Decision.EXPIRE || decision == Decision.CANCEL || decision == Decision.MISS) {
            return "ended";
        }
        return room.present(now) >= room.maxPlayers() ? "full" : "open";
    }

    /** Arrivée dans une partie rapide : en attente, place libre, même niveau (sinon 409). */
    static void join(Room room, String viewerLevel, OffsetDateTime now) {
        Decision decision = decide(room, now);
        if (!room.waiting() || decision == Decision.EXPIRE || decision == Decision.CANCEL) {
            throw HttpError.conflict("Cette partie rapide est terminée : lancez-en une autre.");
        }
        if (!room.levelCode().equals(viewerLevel)) {
            throw HttpError.conflict("Cette partie rapide est réservée aux élèves du niveau " + room.levelCode() + ".");
        }
        if (room.present(now) >= MAX_PLAYERS) throw HttpError.conflict("Cette partie rapide est complète : lancez-en une autre.");
    }

    /** Acceptation d'un défi en direct : le camarade défié seulement (404 sinon), dans le délai. */
    static void accept(Room room, UUID viewerId, OffsetDateTime now) {
        if (!viewerId.equals(room.inviteeId())) throw HttpError.notFound(NOT_FOUND);
        Decision decision = decide(room, now);
        if (!room.waiting() || decision == Decision.CANCEL || decision == Decision.MISS) {
            throw HttpError.conflict(DECLINED.equals(room.status()) ? "Vous avez refusé ce défi en direct."
                    : "Ce défi en direct est terminé : il n’attend plus de réponse.");
        }
    }

    /** Refus d'un défi en direct : le camarade défié seulement (404 sinon), salle en attente (409 sinon). */
    static void decline(Room room, UUID viewerId) {
        if (!viewerId.equals(room.inviteeId())) throw HttpError.notFound(NOT_FOUND);
        if (!room.waiting()) throw HttpError.conflict("Ce défi en direct est déjà terminé.");
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Course

    /**
     * Avancement d'une manche : réponses données (paires trouvées pour Paires cachées, phrases closes pour Phrase en
     * désordre), bonnes réponses, points (recalculés comme à la fin), série de bonnes réponses en cours et justesse de
     * la dernière réponse (null avant la première).
     */
    record Progress(int answered, int correct, int score, int streak, Boolean last) {
        static final Progress NONE = new Progress(0, 0, 0, 0, null);
    }

    /**
     * Avancement d'une manche d'après ses réponses (tableau de réponses, ou essais vérifiés de Phrase en désordre et des
     * jeux de classement).
     */
    static Progress progress(String game, List<Item> items, JsonNode answers, long elapsedMs) {
        long elapsed = Math.max(0, Math.min(elapsedMs, GameRules.MAX_DURATION_MS));
        if (GameRules.SENTENCE.equals(game)) return sentence(items, answers);
        if (SortGames.is(game)) return sorted(game, items, answers);
        // EVO-159 : tableaux corrigés au fil du jeu ; Stadt, Land, Fluss : colonnes remplies, points cachés.
        if (GridGames.table(game)) return GridGames.tableProgress(items, answers);
        if (GameRules.CATEGORIES.equals(game)) return StadtLandFluss.progress(items, answers(answers));
        // EVO-160 : jeux de lettres, coups vérifiés au fil du jeu.
        if (LetterGames.is(game)) return LetterGames.progress(game, items, answers);
        // EVO-147 : Der, die, das chrono, articles vérifiés au fil du jeu (tableau de réponses d'une manche d'avant).
        if (GameRules.ARTICLES.equals(game)) return articles(items, answers);
        List<Answer> list = answers(answers);
        if (list.isEmpty()) return Progress.NONE;
        Set<String> flags = new LinkedHashSet<>();
        if (GameRules.MEMORY.equals(game)) {
            // EVO-147 : série de paires trouvées d'affilée et justesse du dernier coup, comme les autres jeux.
            GameRules.Outcome outcome = GameRules.memory(items, list, elapsed, flags);
            GameRules.MemoryReplay replay = GameRules.memoryReplay(items, list);
            Boolean last = replay.moves().isEmpty() ? null : replay.moves().getLast();
            return new Progress(outcome.correct(), outcome.correct(), outcome.score(), replay.foundStreak(), last);
        }
        List<Answer> kept = GameRules.kept(game, items, list, flags);
        if (kept.isEmpty()) return Progress.NONE;
        GameRules.Outcome outcome = GameRules.score(game, items, kept, elapsed, elapsed);
        Map<String, Boolean> right = new HashMap<>();
        outcome.details().forEach(detail -> right.put(detail.itemId(), detail.correct()));
        int streak = 0;
        Boolean last = null;
        for (Answer answer : kept) {
            last = right.getOrDefault(answer.itemId(), false);
            streak = last ? streak + 1 : 0;
        }
        return new Progress(kept.size(), outcome.correct(), outcome.score(), streak, last);
    }

    /**
     * Avancement de Der, die, das chrono (EVO-147) : noms répondus, justes du premier coup, points comme à la fin (un nom
     * manqué retrouvé à son retour rend ses 5 points), série en cours (retours compris) et dernière réponse.
     */
    private static Progress articles(List<Item> items, JsonNode answers) {
        boolean list = answers != null && answers.isArray();
        List<GameRules.ArticleTurn> turns = GameRules.articleTurns(items, list ? null : answers,
                list ? answers(answers) : List.of(), new HashSet<>());
        int answered = 0;
        int correct = 0;
        int score = 0;
        int streak = 0;
        Boolean last = null;
        for (GameRules.ArticleTurn turn : turns) {
            if (!turn.back()) {
                answered++;
                if (turn.correct()) correct++;
            }
            score += GameRules.articlePoints(turn);
            streak = turn.correct() ? streak + 1 : 0;
            last = turn.correct();
        }
        return new Progress(answered, correct, Math.max(0, score), streak, last);
    }

    /** Essais vérifiés au fil du jeu (sinon tableau de réponses : jeux non vérifiés, Der, die, das chrono d'avant EVO-147). */
    private static boolean attempts(String game, JsonNode answers) {
        return GameRules.checked(game) && !(answers != null && answers.isArray());
    }

    private static Progress sentence(List<Item> items, JsonNode answers) {
        JsonNode attempts = answers == null ? null : answers.path("attempts");
        int done = 0;
        int solved = 0;
        int score = 0;
        int streak = 0;
        Boolean last = null;
        record Closed(long at, boolean solved) {}
        List<Closed> closed = new ArrayList<>();
        for (Item item : items) {
            JsonNode list = attempts == null ? null : attempts.path(item.id());
            if (list == null || !list.isArray() || list.isEmpty()) continue;
            int used = 0;
            boolean right = false;
            long at = 0;
            for (JsonNode attempt : list) {
                used++;
                at = Math.max(at, attempt.path("atMs").asLong(0));
                if (attempt.path("correct").asBoolean(false)) {
                    right = true;
                    break;
                }
            }
            if (!right && used < GameRules.SENTENCE_ATTEMPTS) continue;
            done++;
            if (right) solved++;
            // EVO-147 : l'indice « mot suivant » retire 5 points, comme à la fin.
            score += GameRules.sentencePoints(used, right, GameRules.sentenceHinted(answers, item.id()));
            closed.add(new Closed(at, right));
        }
        closed.sort(Comparator.comparingLong(Closed::at));
        for (Closed item : closed) {
            last = item.solved();
            streak = item.solved() ? streak + 1 : 0;
        }
        return new Progress(done, solved, score, streak, last);
    }

    /**
     * Avancement d'un jeu de classement (EVO-158) : éléments rangés (une réponse chacun, vérifiée par le serveur), bonnes
     * cases, points comme à la fin (10 par bonne case, l'erreur au barème du jeu, 0 au moins), série en cours.
     */
    private static Progress sorted(String game, List<Item> items, JsonNode answers) {
        JsonNode attempts = answers == null ? null : answers.path("attempts");
        record Sorted(long at, boolean right) {}
        List<Sorted> done = new ArrayList<>();
        for (Item item : items) {
            JsonNode list = attempts == null ? null : attempts.path(item.id());
            if (list == null || !list.isArray() || list.isEmpty()) continue;
            JsonNode first = list.get(0);
            done.add(new Sorted(Math.max(0, first.path("atMs").asLong(0)), first.path("correct").asBoolean(false)));
        }
        done.sort(Comparator.comparingLong(Sorted::at));
        int correct = 0;
        int streak = 0;
        Boolean last = null;
        for (Sorted item : done) {
            if (item.right()) correct++;
            last = item.right();
            streak = item.right() ? streak + 1 : 0;
        }
        int score = Math.max(0, 10 * correct + SortGames.perWrong(game) * (done.size() - correct));
        return new Progress(done.size(), correct, score, streak, last);
    }

    /** Réponses envoyées (tableau), illisibles ignorées ; 400 au-delà de 400. */
    static List<Answer> answers(JsonNode node) {
        List<Answer> list = new ArrayList<>();
        if (node == null || !node.isArray()) return list;
        if (node.size() > GameRules.MAX_ANSWERS) throw HttpError.badRequest("Trop de réponses pour cette manche.");
        for (JsonNode answer : node) {
            if (!answer.isObject() || !answer.path("itemId").isTextual()) continue;
            JsonNode value = answer.get("answer");
            String shown = answer.path("shownCardId").isTextual() ? answer.path("shownCardId").asText() : null;
            long at = answer.path("atMs").canConvertToLong() ? answer.path("atMs").asLong(0) : 0;
            // EVO-147 : indice d'Écrire le mot (5 points de moins sur le mot), compté de même pendant la course.
            Boolean hint = answer.path("hint").isBoolean() ? answer.path("hint").asBoolean() : null;
            list.add(new Answer(answer.path("itemId").asText(), value, shown, Math.max(0, at), hint));
        }
        return list;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Parcours enregistré (fantôme)

    /** Étape du déroulé d'un parcours enregistré : instant depuis le départ et avancement à cet instant. */
    record Step(long atMs, int answered, int correct, int score, int streak, Boolean last) {}

    /**
     * Déroulé d'une manche terminée (réponses gardées, ou essais vérifiés), rejoué pendant la course : une étape à chaque
     * changement d'avancement (400 au plus), la dernière au temps de la manche avec son score final.
     */
    static List<Step> timeline(String game, List<Item> items, JsonNode answers, int finalScore, int finalCorrect,
                               long durationMs) {
        List<Long> instants = new ArrayList<>();
        if (attempts(game, answers)) {
            JsonNode attempts = answers == null ? null : answers.path("attempts");
            if (attempts != null && attempts.isObject()) {
                attempts.forEach(list -> list.forEach(attempt -> instants.add(Math.max(0, attempt.path("atMs").asLong(0)))));
            }
        } else {
            answers(answers).forEach(answer -> instants.add(answer.atMs()));
        }
        instants.sort(Long::compare);
        List<Step> steps = new ArrayList<>();
        Progress previous = Progress.NONE;
        for (long at : new LinkedHashSet<>(instants)) {
            if (at > durationMs) break;
            Progress now = progress(game, items, until(game, answers, at), at);
            if (now.answered() == previous.answered() && now.correct() == previous.correct() && now.score() == previous.score()) {
                continue;
            }
            steps.add(new Step(at, now.answered(), now.correct(), now.score(), now.streak(), now.last()));
            previous = now;
            if (steps.size() >= MAX_TIMELINE - 1) break;
        }
        Step end = steps.isEmpty() ? new Step(durationMs, 0, finalCorrect, finalScore, 0, null) : steps.get(steps.size() - 1);
        steps.add(new Step(Math.max(durationMs, end.atMs()), Math.max(end.answered(), finalCorrect), finalCorrect, finalScore,
                end.streak(), end.last()));
        return List.copyOf(steps);
    }

    /**
     * Réponses données jusqu'à un instant (tableau), ou essais jusqu'à cet instant (Phrase en désordre, jeux de
     * classement).
     */
    private static JsonNode until(String game, JsonNode answers, long at) {
        if (attempts(game, answers)) {
            ObjectNode cut = GameStore.JSON.createObjectNode();
            ObjectNode attempts = cut.putObject("attempts");
            JsonNode source = answers == null ? null : answers.path("attempts");
            if (source != null && source.isObject()) {
                source.fields().forEachRemaining(entry -> {
                    ArrayNode kept = GameStore.JSON.createArrayNode();
                    entry.getValue().forEach(attempt -> {
                        if (attempt.path("atMs").asLong(0) <= at) kept.add(attempt);
                    });
                    if (!kept.isEmpty()) attempts.set(entry.getKey(), kept);
                });
            }
            return cut;
        }
        ArrayNode cut = GameStore.JSON.createArrayNode();
        if (answers != null && answers.isArray()) {
            answers.forEach(answer -> {
                if (answer.path("atMs").asLong(0) <= at) cut.add(answer);
            });
        }
        return cut;
    }

    /** Étape atteinte à un instant de la course (null avant la première réponse). */
    static Step at(List<Step> steps, long elapsedMs) {
        Step reached = null;
        for (Step step : steps) {
            if (step.atMs() > elapsedMs) break;
            reached = step;
        }
        return reached;
    }

    /** Déroulé gardé avec la place du fantôme : { durationMs, score, correct, steps: [[at, answered, correct, score, streak, last]] }. */
    static ObjectNode timelineJson(List<Step> steps, long durationMs, int score, int correct) {
        ObjectNode node = GameStore.JSON.createObjectNode().put("durationMs", durationMs).put("score", score)
                .put("correct", correct);
        ArrayNode list = node.putArray("steps");
        for (Step step : steps) {
            ArrayNode row = list.addArray();
            row.add(step.atMs()).add(step.answered()).add(step.correct()).add(step.score()).add(step.streak())
                    .add(step.last() == null ? -1 : step.last() ? 1 : 0);
        }
        return node;
    }

    static List<Step> steps(JsonNode timeline) {
        List<Step> steps = new ArrayList<>();
        if (timeline == null) return steps;
        for (JsonNode row : timeline.path("steps")) {
            if (!row.isArray() || row.size() < 6) continue;
            int last = row.get(5).asInt(-1);
            steps.add(new Step(row.get(0).asLong(), row.get(1).asInt(), row.get(2).asInt(), row.get(3).asInt(),
                    row.get(4).asInt(), last < 0 ? null : last == 1));
        }
        return steps;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Classement

    /**
     * Coureur vu par tous : state playing, finished, left (parti ou abandon), timeout (pas fini à l'échéance) ; total :
     * nombre d'éléments (null pour un jeu chronométré) ; durationMs : temps de la manche terminée.
     */
    record Runner(UUID playerId, String name, boolean ghost, String state, int answered, Integer total, int correct,
                  int score, int streak, Boolean last, Long durationMs) {
        boolean done() {
            return FINISHED.equals(state);
        }
    }

    /** Ordre du classement : terminés (points, puis temps), en course (points), échéance, partis. */
    static List<Runner> ranked(List<Runner> runners) {
        Comparator<Runner> order = Comparator.comparingInt((Runner runner) -> switch (runner.state()) {
                    case FINISHED -> 0;
                    case PLAYING -> 1;
                    case TIMEOUT -> 2;
                    default -> 3;
                })
                .thenComparing(Comparator.comparingInt(Runner::score).reversed())
                .thenComparingLong(runner -> runner.durationMs() == null ? Long.MAX_VALUE : runner.durationMs())
                .thenComparing(Runner::name);
        return runners.stream().sorted(order).toList();
    }

    /** Course finie : plus personne en course (fantôme compris), ou échéance passée. */
    static boolean over(List<Runner> runners, OffsetDateTime expiresAt, OffsetDateTime now) {
        if (expiresAt != null && !now.isBefore(expiresAt)) return true;
        return runners.stream().noneMatch(runner -> PLAYING.equals(runner.state()));
    }
}
