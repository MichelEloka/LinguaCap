package org.linguacap.learning;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.linguacap.common.HttpError;
import org.linguacap.learning.GameRules.Item;

/**
 * Règles du défi LinguaKlar du jour et des défis envoyés par l'équipe (EVO-161), sans base.
 * <ul>
 *   <li>Chaque jour à 17 h (Paris), pour chaque niveau dont un cours est publié : un défi « du jour », préparé à partir
 *   de 16 h 45 par le traitement de 15 minutes, ouvert 24 h ; jeu tiré au hasard parmi ceux que le réservoir du niveau
 *   permet et le quiz court (jamais le jeu de la veille quand un autre est possible), longueur normale.</li>
 *   <li>L'équipe (droit « quizzes.linguaklar ») envoie aussi un défi : 1 à 6 niveaux, un jeu, le quiz ou « au hasard »,
 *   une longueur, une ouverture (tout de suite ou dans les 60 jours) et une durée de 1 h à 7 jours ; elle voit les
 *   éléments tirés et peut en retirer, en gardant le minimum du jeu.</li>
 *   <li>Annonce (avis, vignette, notification sur l'appareil, catégorie « Jeux et défis ») à l'ouverture ; un défi qui
 *   ouvre entre 21 h et 8 h s'annonce à 8 h s'il reste ouvert au moins jusqu'à 9 h (sinon à l'ouverture, sans
 *   notification sur l'appareil, Suivi le décide).</li>
 *   <li>Une seule partie par élève et par défi : elle compte au classement du niveau dès qu'elle est terminée (une partie
 *   abandonnée, échue ou trop rapide ne compte pas et ne se rejoue pas) ; une partie se joue tant que le défi est ouvert
 *   (sa manche se ferme au plus tard à la fermeture du défi, 15 s de grâce comprises).</li>
 *   <li>Classement : score décroissant, puis temps croissant, puis l'ordre d'arrivée ; même score et même temps, même
 *   place. Noms « Prénom I. ».</li>
 * </ul>
 */
final class DailyRules {
    static final String QUIZ = GameRules.QUIZ;
    static final String DAILY = "daily";
    static final String TEAM = "team";
    static final String RANDOM = "random";
    static final String DRAFT = "draft";
    static final String SCHEDULED = "scheduled";
    static final String CANCELLED = "cancelled";
    static final String PLAYING = "playing";
    static final String FINISHED = "finished";
    static final String ABANDONED = "abandoned";
    static final String VOID = "void";
    /**
     * Jeux d'un défi : ceux d'une manche (sauf le mot mystère, jeux de classement d'EVO-158 et jeux de grille d'EVO-159
     * compris, jeux de lettres d'EVO-160 aussi) et le quiz court.
     */
    static final List<String> GAMES = List.of(GameRules.MATCH, GameRules.TYPING, GameRules.LISTENING, GameRules.SPEED,
            GameRules.MEMORY, GameRules.ARTICLES, GameRules.SENTENCE, GameRules.GENDERS, GameRules.PLURALS,
            GameRules.CASES, GameRules.VERBS, GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION,
            GameRules.LETTERS, GameRules.LONGEST, GameRules.ANAGRAMS, QUIZ);
    static final Map<String, String> GAME_NAMES = Map.ofEntries(Map.entry(QUIZ, "Quiz"),
            Map.entry(GameRules.MATCH, "Relier les mots"), Map.entry(GameRules.TYPING, "Écrire le mot"),
            Map.entry(GameRules.LISTENING, "Écoute"), Map.entry(GameRules.SPEED, "Contre-la-montre"),
            Map.entry(GameRules.MEMORY, "Paires cachées"), Map.entry(GameRules.ARTICLES, "Der, die, das chrono"),
            Map.entry(GameRules.SENTENCE, "Phrase en désordre"), Map.entry(GameRules.GENDERS, "Genre avancé"),
            Map.entry(GameRules.PLURALS, "Pluriels"), Map.entry(GameRules.CASES, "Prépositions et cas"),
            Map.entry(GameRules.VERBS, "Verbes"), Map.entry(GameRules.CATEGORIES, "Stadt, Land, Fluss"),
            Map.entry(GameRules.CONJUGATION, "Conjugaison"), Map.entry(GameRules.DECLENSION, "Déclinaison"),
            Map.entry(GameRules.LETTERS, "Moisson de mots"), Map.entry(GameRules.LONGEST, "Mot-fleuve"),
            Map.entry(GameRules.ANAGRAMS, "Lettres mêlées"));
    static final ZoneId ZONE = ZoneId.of("Europe/Paris");
    static final LocalTime TIME = LocalTime.of(17, 0);
    static final Duration DAILY_DURATION = Duration.ofHours(24);
    /** Le défi du jour se prépare dès 16 h 45 (le traitement passe toutes les 15 minutes). */
    static final Duration PREPARE_BEFORE = Duration.ofMinutes(15);
    static final Duration MIN_DURATION = Duration.ofHours(1);
    static final Duration MAX_DURATION = Duration.ofDays(7);
    static final Duration ADMIN_HORIZON = Duration.ofDays(60);
    /** Ouverture « tout de suite » : quelques minutes d'écart d'horloge tolérées. */
    static final Duration PAST_TOLERANCE = Duration.ofMinutes(5);
    static final LocalTime QUIET_FROM = LocalTime.of(21, 0);
    static final LocalTime QUIET_UNTIL = LocalTime.of(8, 0);
    /** Un défi ouvert la nuit s'annonce à 8 h s'il reste ouvert au moins une heure après. */
    static final Duration MORNING_MARGIN = Duration.ofHours(1);
    static final Duration GRACE = GameRules.GRACE;
    static final int MAX_LEVELS = 6;
    static final int BOARD_TOP = 50;
    static final int RESULTS_MAX = 2000;
    /** Défis fermés montrés aux élèves (et leurs classements) : 7 jours. */
    static final Duration RECENT = Duration.ofDays(7);
    static final Duration DRAFT_KEEP = Duration.ofDays(1);
    static final Duration KEEP = Duration.ofDays(365);
    static final String NOT_FOUND = "Défi introuvable.";
    static final String CLOSED = "Ce défi est fermé : retrouvez son classement, un nouveau défi arrive chaque jour à 17 h.";
    static final String NOT_OPEN = "Ce défi n’est pas encore ouvert.";
    static final String PLAYED = "Vous avez déjà joué ce défi : une seule partie compte.";
    static final String OTHER_LEVEL = "Ce défi est celui d’un autre niveau que le vôtre.";

    private DailyRules() {}

    // ---------------------------------------------------------------------------------------------------------------
    // Calendrier

    /** Ouverture du défi du jour d'une journée : 17 h, heure de Paris. */
    static Instant opensAt(LocalDate day) {
        return ZonedDateTime.of(day, TIME, ZONE).toInstant();
    }

    /**
     * Journée du défi du jour à préparer ou en cours à cet instant : aujourd'hui dès 16 h 45 (Paris), la veille avant
     * (son défi est encore ouvert jusqu'à 17 h).
     */
    static LocalDate slotDay(Instant now) {
        ZonedDateTime local = now.atZone(ZONE);
        LocalDate today = local.toLocalDate();
        return now.isBefore(opensAt(today).minus(PREPARE_BEFORE)) ? today.minusDays(1) : today;
    }

    /** De 21 h à 8 h (Paris) : jamais de notification sur l'appareil. */
    static boolean quiet(Instant at) {
        LocalTime time = at.atZone(ZONE).toLocalTime();
        return !time.isBefore(QUIET_FROM) || time.isBefore(QUIET_UNTIL);
    }

    /** Annonce d'un défi : à l'ouverture, ou au matin (8 h) s'il ouvre la nuit et reste ouvert au moins jusqu'à 9 h. */
    static Instant announceAt(Instant opensAt, Instant closesAt) {
        if (!quiet(opensAt)) return opensAt;
        ZonedDateTime local = opensAt.atZone(ZONE);
        LocalDate day = local.toLocalTime().isBefore(QUIET_UNTIL) ? local.toLocalDate() : local.toLocalDate().plusDays(1);
        Instant morning = ZonedDateTime.of(day, QUIET_UNTIL, ZONE).toInstant();
        return !morning.plus(MORNING_MARGIN).isAfter(closesAt) ? morning : opensAt;
    }

    /** Échéance de la manche d'un défi : celle du jeu, jamais après la fermeture du défi (grâce comprise). */
    static Instant roundExpiry(String game, int items, Instant startedAt, Instant closesAt) {
        Instant own = QUIZ.equals(game)
                ? startedAt.plusSeconds((long) items * (GameRules.QUIZ_SECONDS + 10)).plus(GRACE)
                : GameRules.expiresAt(game, startedAt);
        Instant cap = closesAt.plus(GRACE);
        Instant chosen = own.isAfter(cap) ? cap : own;
        return chosen.isAfter(startedAt) ? chosen : startedAt.plusSeconds(1);
    }

    /** État d'un défi vu par un élève : upcoming, open, closed ou cancelled. */
    static String status(String state, Instant opensAt, Instant closesAt, Instant now) {
        if (CANCELLED.equals(state)) return "cancelled";
        if (now.isBefore(opensAt)) return "upcoming";
        return now.isBefore(closesAt) ? "open" : "closed";
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Choix

    static String game(String value) {
        if (value == null || !GAMES.contains(value)) throw HttpError.badRequest("Jeu inconnu pour un défi.");
        return value;
    }

    /** Choix de l'équipe : un jeu, le quiz ou « au hasard ». */
    static String choice(String value) {
        if (RANDOM.equals(value)) return RANDOM;
        return game(value);
    }

    /**
     * Jeu tiré au hasard parmi ceux possibles (quiz compris), en évitant celui de la veille quand un autre est
     * possible ; null si aucun ne l'est.
     */
    static String pick(List<String> possible, String previous, Random random) {
        if (possible.isEmpty()) return null;
        List<String> options = new ArrayList<>(possible);
        if (options.size() > 1 && previous != null) options.remove(previous);
        return options.get(random.nextInt(options.size()));
    }

    /** Titre d'un défi : « Défi LinguaKlar du jour » ou « Défi LinguaKlar · Paires cachées » (équipe). */
    static String title(String kind, String game) {
        return DAILY.equals(kind) ? "Défi LinguaKlar du jour" : "Défi LinguaKlar · " + GAME_NAMES.getOrDefault(game, "Jeu");
    }

    /** Niveaux d'un envoi de l'équipe : 1 à 6 niveaux distincts de l'échelle (400 sinon). */
    static List<String> levels(List<String> values) {
        if (values == null || values.isEmpty()) throw HttpError.badRequest("Choisissez au moins un niveau.");
        Set<String> levels = new LinkedHashSet<>();
        for (String value : values) {
            String level = value == null ? "" : value.strip().toUpperCase(java.util.Locale.ROOT);
            if (!level.matches("[ABC][12]")) throw HttpError.badRequest("Niveau invalide (A1 à C2).");
            levels.add(level);
        }
        if (levels.size() > MAX_LEVELS) throw HttpError.badRequest("6 niveaux au plus.");
        return List.copyOf(levels);
    }

    /**
     * Ouverture d'un défi de l'équipe : maintenant (null) ou dans les 60 jours (400 sinon). « Maintenant » est arrondi à
     * la milliseconde inférieure : la base garde des microsecondes et arrondirait sinon parfois vers le haut, et un défi
     * envoyé tout de suite se relirait « à venir » pendant une fraction de microseconde.
     */
    static Instant opening(String value, Instant now) {
        Instant start = now.truncatedTo(ChronoUnit.MILLIS);
        if (value == null || value.isBlank()) return start;
        Instant at;
        try {
            at = java.time.OffsetDateTime.parse(value).toInstant();
        } catch (java.time.format.DateTimeParseException invalid) {
            throw HttpError.badRequest("Date d’ouverture invalide.");
        }
        if (at.isBefore(now.minus(PAST_TOLERANCE))) throw HttpError.badRequest("Choisissez une ouverture à venir.");
        if (at.isAfter(now.plus(ADMIN_HORIZON))) throw HttpError.badRequest("Choisissez une ouverture dans les 60 jours.");
        return at.isBefore(now) ? start : at;
    }

    /** Durée d'un défi de l'équipe, en minutes : de 1 h à 7 jours (400 sinon). */
    static Duration duration(Integer minutes) {
        if (minutes == null) return DAILY_DURATION;
        Duration duration = Duration.ofMinutes(minutes);
        if (duration.compareTo(MIN_DURATION) < 0 || duration.compareTo(MAX_DURATION) > 0) {
            throw HttpError.badRequest("Un défi dure de 1 heure à 7 jours.");
        }
        return duration;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Éléments retirés à l'aperçu

    /**
     * Éléments gardés au moins : 3 (questions, mots, paires), 2 phrases, 10 pour les jeux chronométrés, 6 pour les jeux
     * de classement (EVO-158), 4 colonnes et 2 tableaux pour les jeux de grille (EVO-159), 1 tirage de Moisson de mots,
     * 2 de Mot-fleuve, 3 mots de Lettres mêlées (EVO-160).
     */
    static int minimum(String game) {
        return switch (game) {
            case GameRules.SPEED, GameRules.ARTICLES -> 10;
            case GameRules.SENTENCE -> 2;
            case GameRules.GENDERS, GameRules.PLURALS, GameRules.CASES, GameRules.VERBS -> SortGames.MIN_KEPT;
            case GameRules.CATEGORIES, GameRules.CONJUGATION, GameRules.DECLENSION -> GridGames.minimum(game);
            case GameRules.LETTERS, GameRules.LONGEST, GameRules.ANAGRAMS -> LetterGames.minimum(game);
            default -> 3;
        };
    }

    /** Clé d'un élément à l'aperçu : la paire pour Paires cachées (ses deux cartes), l'identifiant sinon. */
    static String previewKey(String game, Item item) {
        return GameRules.MEMORY.equals(game) ? item.pair() : item.id();
    }

    /**
     * Éléments gardés après les retraits de l'aperçu (clés inconnues ignorées) ; 409 s'il en reste moins que le minimum
     * du jeu.
     */
    static List<Item> keep(String game, List<Item> items, Set<String> removed) {
        if (removed == null || removed.isEmpty()) return items;
        List<Item> kept = items.stream().filter(item -> !removed.contains(previewKey(game, item))).toList();
        long units = GameRules.MEMORY.equals(game) ? kept.stream().map(Item::pair).distinct().count() : kept.size();
        if (units < minimum(game)) {
            String unit = GameRules.MEMORY.equals(game) ? "paires" : GameRules.SENTENCE.equals(game) ? "phrases"
                    : QUIZ.equals(game) ? "questions" : GameRules.CATEGORIES.equals(game) ? "colonnes"
                    : GridGames.table(game) ? "tableaux" : GameRules.ANAGRAMS.equals(game) ? "mots"
                    : GameRules.LETTERS.equals(game) ? "tirage" : LetterGames.is(game) ? "tirages" : "éléments";
            throw HttpError.conflict("Gardez au moins " + minimum(game) + " " + unit + " dans ce défi.");
        }
        return List.copyOf(kept);
    }

    /** Nombre d'éléments affiché : paires pour Paires cachées, sinon éléments. */
    static int units(String game, List<Item> items) {
        return GameRules.MEMORY.equals(game) ? (int) items.stream().map(Item::pair).distinct().count() : items.size();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Classement

    /** Participation terminée, pour le classement. */
    record Finished(java.util.UUID learnerId, String name, int score, int durationMs, Instant finishedAt) {}

    /** Ligne du classement : place partagée à égalité de score et de temps. */
    record Ranked(java.util.UUID learnerId, String name, int score, int durationMs, int rank) {}

    static List<Ranked> rank(List<Finished> plays) {
        List<Finished> sorted = new ArrayList<>(plays);
        sorted.sort(Comparator.comparingInt(Finished::score).reversed().thenComparingInt(Finished::durationMs)
                .thenComparing(Finished::finishedAt, Comparator.nullsLast(Comparator.naturalOrder())));
        List<Ranked> ranked = new ArrayList<>();
        for (int index = 0; index < sorted.size(); index++) {
            Finished play = sorted.get(index);
            int rank = index + 1;
            if (index > 0) {
                Finished before = sorted.get(index - 1);
                if (before.score() == play.score() && before.durationMs() == play.durationMs()) rank = ranked.get(index - 1).rank();
            }
            ranked.add(new Ranked(play.learnerId(), play.name(), play.score(), play.durationMs(), rank));
        }
        return List.copyOf(ranked);
    }
}
