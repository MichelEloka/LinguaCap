package org.linguacap.learning;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Predicate;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;

/**
 * Cartes de révision (EVO-047), sans accès à la base : testées unitairement. Répétition espacée SM-2 simplifiée et
 * déterministe (aucun hasard : la dispersion dépend de la carte et du nombre de révisions), échéances au jour du
 * pilote (minuit à Paris) pour les intervalles et à la minute pour les étapes, faces d'une source, réconciliation du
 * jeu avec ses sources, file du jour dans les plafonds de l'élève et résumé. Les cartes n'entrent ni dans les
 * résultats, ni dans le contrat, ni dans les durées du planning.
 */
final class CardRules {
    /** Jour du pilote : Paris (comme les échéances des séances). */
    static final ZoneId ZONE = CourseRules.PILOT_ZONE;

    static final String NEW = "new";
    static final String LEARNING = "learning";
    static final String REVIEW = "review";
    static final String RELEARNING = "relearning";
    static final String SUSPENDED = "suspended";
    static final String BY_LEARNER = "learner";
    static final String REMOVED = "removed";

    static final String LEXICON = "lexicon";
    static final String WORD = "word";

    static final String MEANING = "meaning";
    static final String RECALL = "recall";
    static final String GENDER = "gender";
    static final String PRONUNCIATION = "pronunciation";
    /** Faces dans l'ordre canonique (réglages, réponses). */
    static final List<String> FACETS = List.of(MEANING, RECALL, GENDER, PRONUNCIATION);
    /** Ordre d'introduction des nouvelles faces d'un même mot (une par jour, voir {@link #plan}). */
    static final List<String> INTRODUCTION = List.of(MEANING, GENDER, RECALL, PRONUNCIATION);
    /** Faces par défaut ; français → allemand s'y ajoute à partir de A2 (voir {@link #defaultFacets}). */
    static final List<String> DEFAULT_FACETS = List.of(MEANING, GENDER, PRONUNCIATION);
    static final Set<String> ARTICLES = Set.of("der", "die", "das");

    static final List<String> GRADES = List.of("again", "hard", "good", "easy");
    static final Set<String> CONTEXTS = Set.of("session", "deck");

    /** Étapes d'une nouvelle carte (minutes), puis d'une carte oubliée. */
    static final int[] LEARNING_STEPS = {1, 10};
    static final int[] RELEARNING_STEPS = {10};
    /** « Bien » à la dernière étape : 1 jour ; « Facile » sur une carte en étape : 4 jours. */
    static final int GRADUATING_DAYS = 1;
    static final int EASY_DAYS = 4;
    /** Facilité en centièmes (250 = 2,50), bornée par la base (1,30 à 3,50). */
    static final int EASE_START = 250;
    static final int EASE_MIN = 130;
    static final int EASE_MAX = 350;
    static final int EASE_AGAIN = 20;
    static final int EASE_HARD = 15;
    static final int EASE_EASY = 15;
    static final double LAPSE_FACTOR = 0.3;
    static final double HARD_FACTOR = 1.2;
    static final double EASY_BONUS = 1.3;
    static final int MAX_INTERVAL = 365;
    /** Dispersion déterministe de ±5 % des intervalles de révision. */
    static final double FUZZ = 0.05;
    /** Carte apprise : intervalle de 21 jours au moins. */
    static final int LEARNED_DAYS = 21;
    /** Une carte en étape due dans les 20 minutes est servie en fin de file (la séance peut se terminer). */
    static final Duration LEARN_AHEAD = Duration.ofMinutes(20);

    static final int DEFAULT_NEW_PER_DAY = 10;
    static final int DEFAULT_MAX_REVIEWS = 80;
    static final int MIN_NEW_PER_DAY = 0;
    static final int MAX_NEW_PER_DAY = 30;
    static final int MIN_MAX_REVIEWS = 20;
    static final int MAX_MAX_REVIEWS = 200;
    /** File servie : 20 cartes par défaut (50 au plus) ; dans la révision d'un module, 15 au plus. */
    static final int DECK_LIMIT = 20;
    static final int MAX_LIMIT = 50;
    static final int SESSION_LIMIT = 15;
    /** Débit : 600 révisions par jour du pilote (409 au-delà). */
    static final int DAILY_REVIEWS = 600;
    /** Taille du jeu : 9 000 cartes au plus par élève. */
    static final int MAX_CARDS = 9000;
    /** Durée d'une révision enregistrée : 10 minutes au plus. */
    static final int MAX_DURATION_MS = 600_000;

    /** Algorithmes de répétition (EVO-124) : SM-2 simplifié (avant) et FSRS-4.5 (défaut, réglage lingua.cards.scheduler). */
    static final String SM2 = "sm2";
    static final String FSRS = "fsrs";
    static final Set<String> SCHEDULERS = Set.of(SM2, FSRS);

    /** Réglages personnels (EVO-124) : séance de 5 à 60 minutes (null : sans limite), ordres, rappel de 7 h à 21 h. */
    static final int MIN_SESSION_MINUTES = 5;
    static final int MAX_SESSION_MINUTES = 60;
    static final List<String> REVIEW_ORDERS = List.of("due", "random", "level");
    static final List<String> NEW_POSITIONS = List.of("after", "mixed", "before");
    static final List<String> NEW_ORDERS = List.of("course", "random");
    static final int MIN_REMINDER_HOUR = 7;
    static final int MAX_REMINDER_HOUR = 21;
    static final int DEFAULT_REMINDER_HOUR = 18;
    /** Séance minutée : 12 s par carte sans historique, 5 à 50 cartes, médiane des 200 dernières révisions. */
    static final int DEFAULT_CARD_SECONDS = 12;
    static final int MIN_SESSION_CARDS = 5;
    static final int DURATION_SAMPLE = 200;

    private CardRules() {}

    // ---------------------------------------------------------------------------------------------------------------
    // Formes

    /**
     * Réglages de l'élève (faces dans l'ordre canonique) : forme de GET et PUT /learning/cards/settings. EVO-124 :
     * sessionMinutes (null : sans limite), reviewOrder (due, random, level), newPosition (after, mixed, before),
     * newOrder (course, random), retention (0,80 à 0,95), rappel du jour (reminderEnabled, reminderHour de 7 à 21),
     * son automatique et exemples.
     */
    public record Settings(int newPerDay, int maxReviews, List<String> facets, Integer sessionMinutes, String reviewOrder,
                           String newPosition, String newOrder, double retention, boolean reminderEnabled,
                           int reminderHour, boolean autoplayAudio, boolean showExamples) {
        /** Réglages d'avant EVO-124 : les nouveaux champs prennent leur valeur par défaut. */
        public Settings(int newPerDay, int maxReviews, List<String> facets) {
            this(newPerDay, maxReviews, facets, null, "due", "after", "course", CardFsrs.DEFAULT_RETENTION, true,
                    DEFAULT_REMINDER_HOUR, true, true);
        }
    }

    /**
     * Carte telle qu'en base (ease en centièmes) ; stability et difficulty : mémoire FSRS (null avant la conversion ou
     * pour une carte nouvelle) ; scheduler : algorithme qui a calculé la dernière échéance.
     */
    record CardRow(UUID id, String languageId, String sourceKind, String sourceRef, String facet, String state,
                   String suspendedReason, int step, int intervalDays, int ease, int reps, int lapses,
                   OffsetDateTime dueAt, OffsetDateTime lastReviewedAt, OffsetDateTime createdAt, Double stability,
                   Double difficulty, String scheduler) {
        /** Carte d'avant EVO-124 (SM-2, sans mémoire FSRS). */
        CardRow(UUID id, String languageId, String sourceKind, String sourceRef, String facet, String state,
                String suspendedReason, int step, int intervalDays, int ease, int reps, int lapses,
                OffsetDateTime dueAt, OffsetDateTime lastReviewedAt, OffsetDateTime createdAt) {
            this(id, languageId, sourceKind, sourceRef, facet, state, suspendedReason, step, intervalDays, ease, reps,
                    lapses, dueAt, lastReviewedAt, createdAt, null, null, SM2);
        }

        /** Source de la carte : ses faces sont « sœurs » (une seule montrée par jour). */
        String sourceKey() {
            return CardRules.sourceKey(sourceKind, sourceRef);
        }

        Schedule schedule() {
            return new Schedule(state, step, intervalDays, ease, reps, lapses, dueAt);
        }

        boolean suspended() {
            return SUSPENDED.equals(state);
        }

        boolean inSteps() {
            return LEARNING.equals(state) || RELEARNING.equals(state);
        }

        /** Mémoire FSRS enregistrée (null si la carte n'est pas encore convertie ou jamais notée). */
        CardFsrs.Memory memory() {
            return FSRS.equals(scheduler) && stability != null && difficulty != null
                    ? new CardFsrs.Memory(stability, difficulty) : null;
        }

        CardRow with(Schedule schedule, OffsetDateTime reviewedAt) {
            return new CardRow(id, languageId, sourceKind, sourceRef, facet, schedule.state(), null, schedule.step(),
                    schedule.intervalDays(), schedule.ease(), schedule.reps(), schedule.lapses(), schedule.dueAt(),
                    reviewedAt, createdAt, stability, difficulty, scheduler);
        }

        CardRow with(Schedule schedule, OffsetDateTime reviewedAt, CardFsrs.Memory memory, String algorithm) {
            return new CardRow(id, languageId, sourceKind, sourceRef, facet, schedule.state(), null, schedule.step(),
                    schedule.intervalDays(), schedule.ease(), schedule.reps(), schedule.lapses(), schedule.dueAt(),
                    reviewedAt, createdAt, memory == null ? stability : memory.stability(),
                    memory == null ? difficulty : memory.difficulty(), algorithm);
        }

        /** Carte convertie en FSRS (échéance inchangée). */
        CardRow converted(CardFsrs.Memory memory) {
            return new CardRow(id, languageId, sourceKind, sourceRef, facet, state, suspendedReason, step, intervalDays,
                    ease, reps, lapses, dueAt, lastReviewedAt, createdAt, memory == null ? null : memory.stability(),
                    memory == null ? null : memory.difficulty(), FSRS);
        }
    }

    /** Révision FSRS : nouvel état, mémoire après la note, probabilité de souvenir au moment de la note (révision). */
    record FsrsReview(Schedule schedule, CardFsrs.Memory memory, Double retrievability) {}

    /** Séance minutée de la page « Mes cartes » : durée réglée et nombre de cartes servies. */
    public record SessionPlan(int minutes, int cards) {}

    /** État de répétition d'une carte. */
    record Schedule(String state, int step, int intervalDays, int ease, int reps, int lapses, OffsetDateTime dueAt) {}

    /** Note du jour (journal) : carte, source et état avant la note. */
    record TodayLog(UUID cardId, String sourceKey, String stateBefore) {}

    /** Segment du son de lexique d'une entrée (version de média publiée avec le cours). */
    record AudioRef(String assetId, int assetVersion, double start, double end) {
        String key() {
            return assetId + "@" + assetVersion;
        }
    }

    /**
     * Contenu d'une source : entrée de lexique (levelCode, moduleId, entryId) ou mot du carnet (wordId), rattaché à
     * une entrée de lexique quand il en reprend le mot (article, pluriel, nature, exemple, son). order : rang
     * d'introduction des nouvelles cartes (niveau, module, entrée, puis le carnet du plus ancien au plus récent).
     */
    record Content(String kind, String ref, String levelCode, String moduleId, String moduleTitle, String entryId,
                   UUID wordId, String word, String article, String plural, String partOfSpeech, String translation,
                   String example, AudioRef audio, long order, String translationEn) {

        /** Contenu sans traduction anglaise (mot du carnet : la traduction est la note de l'élève). */
        Content(String kind, String ref, String levelCode, String moduleId, String moduleTitle, String entryId,
                UUID wordId, String word, String article, String plural, String partOfSpeech, String translation,
                String example, AudioRef audio, long order) {
            this(kind, ref, levelCode, moduleId, moduleTitle, entryId, wordId, word, article, plural, partOfSpeech,
                    translation, example, audio, order, null);
        }

        String key() {
            return sourceKey(kind, ref);
        }
    }

    /**
     * Sources du jeu : contenus lisibles (toutes les sources connues, clé « kind|ref ») et sources dont les cartes
     * manquantes sont créées (lexique des modules commencés, mots du carnet avec une traduction et non rattachés à
     * une entrée du jeu).
     */
    record Sources(Map<String, Content> contents, Set<String> creatable) {}

    /** Face à créer. */
    record NewCard(String sourceKind, String sourceRef, String facet) {}

    /** Changements du jeu : cartes à créer, à suspendre (source disparue) et à réactiver (source revenue). */
    record Reconciliation(List<NewCard> create, List<UUID> suspend, List<UUID> reactivate) {
        boolean isEmpty() {
            return create.isEmpty() && suspend.isEmpty() && reactivate.isEmpty();
        }
    }

    /** File du jour : cartes dans l'ordre de présentation, cartes dues et nouvelles cartes encore possibles. */
    record Plan(List<CardRow> cards, int due, int newAvailable) {}

    /**
     * Résumé servi à l'élève (et en lecture seule à son équipe pédagogique). streakDays : jours du pilote consécutifs
     * avec au moins une révision.
     */
    public record Summary(int due, int newAvailable, int learning, int learned, int total, int reviewedToday,
                          int newToday, int streakDays) {}

    // ---------------------------------------------------------------------------------------------------------------
    // Jour du pilote

    /** Jour du pilote (Paris) d'un instant. */
    static LocalDate day(Instant now) {
        return LocalDate.ofInstant(now, ZONE);
    }

    /** Minuit à Paris du jour donné (changements d'heure compris), en UTC. */
    static OffsetDateTime dayStart(LocalDate day) {
        return OffsetDateTime.ofInstant(day.atStartOfDay(ZONE).toInstant(), ZoneOffset.UTC);
    }

    static OffsetDateTime utc(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Répétition espacée

    /**
     * Nouvel état d'une carte après une note. Carte nouvelle ou en étape (1 min puis 10 min) : « À revoir » revient à
     * la première étape, « Difficile » refait l'étape, « Bien » passe à l'étape suivante puis à 1 jour, « Facile »
     * donne 4 jours. Carte en révision : « À revoir » = oubli (facilité − 0,20, étape de 10 min, puis intervalle × 0,3
     * et au moins 1 jour) ; « Difficile » × 1,2 (facilité − 0,15) ; « Bien » × facilité ; « Facile » × facilité × 1,3
     * (facilité + 0,15) ; chacun au moins un jour de plus que l'intervalle actuel, dispersé de ±5 %, 365 jours au plus.
     * Carte oubliée (étape de 10 min) : « Bien » la rend à son intervalle réduit, « Facile » y ajoute un jour.
     */
    static Schedule review(Schedule card, String grade, UUID cardId, Instant now) {
        if (!GRADES.contains(grade)) throw HttpError.badRequest("Note invalide : again, hard, good ou easy.");
        if (SUSPENDED.equals(card.state())) {
            throw HttpError.conflict("Cette carte est suspendue : réactive-la pour la réviser.");
        }
        int reps = card.reps() + 1;
        LocalDate today = day(now);
        int ease = clampEase(card.ease());
        return switch (card.state()) {
            case REVIEW -> reviewed(card, grade, cardId, now, today, reps, ease);
            case RELEARNING -> relearned(card, grade, now, today, reps, ease);
            default -> learned(card, grade, now, today, reps, ease);
        };
    }

    private static Schedule learned(Schedule card, String grade, Instant now, LocalDate today, int reps, int ease) {
        int step = NEW.equals(card.state()) ? 0 : Math.max(0, Math.min(card.step(), LEARNING_STEPS.length - 1));
        return switch (grade) {
            case "again" -> step(LEARNING, 0, 0, ease, reps, card.lapses(), now, LEARNING_STEPS);
            case "hard" -> step(LEARNING, step, 0, ease, reps, card.lapses(), now, LEARNING_STEPS);
            case "good" -> step + 1 < LEARNING_STEPS.length
                    ? step(LEARNING, step + 1, 0, ease, reps, card.lapses(), now, LEARNING_STEPS)
                    : graduated(GRADUATING_DAYS, ease, reps, card.lapses(), today);
            default -> graduated(EASY_DAYS, ease, reps, card.lapses(), today);
        };
    }

    private static Schedule reviewed(Schedule card, String grade, UUID cardId, Instant now, LocalDate today, int reps,
                                     int ease) {
        int interval = Math.max(1, card.intervalDays());
        return switch (grade) {
            case "again" -> step(RELEARNING, 0, Math.max(1, (int) Math.round(interval * LAPSE_FACTOR)),
                    Math.max(EASE_MIN, ease - EASE_AGAIN), reps, card.lapses() + 1, now, RELEARNING_STEPS);
            case "hard" -> graduated(spread(Math.max(interval + 1, (int) Math.round(interval * HARD_FACTOR)),
                    interval + 1, cardId, reps), Math.max(EASE_MIN, ease - EASE_HARD), reps, card.lapses(), today);
            case "good" -> graduated(spread(Math.max(interval + 1, (int) Math.round(interval * ease / 100.0)),
                    interval + 1, cardId, reps), ease, reps, card.lapses(), today);
            default -> graduated(spread(Math.max(interval + 1, (int) Math.round(interval * ease / 100.0 * EASY_BONUS)),
                    interval + 1, cardId, reps), Math.min(EASE_MAX, ease + EASE_EASY), reps, card.lapses(), today);
        };
    }

    private static Schedule relearned(Schedule card, String grade, Instant now, LocalDate today, int reps, int ease) {
        int step = Math.max(0, Math.min(card.step(), RELEARNING_STEPS.length - 1));
        int interval = Math.max(1, Math.min(MAX_INTERVAL, card.intervalDays()));
        return switch (grade) {
            case "again" -> step(RELEARNING, 0, interval, ease, reps, card.lapses(), now, RELEARNING_STEPS);
            case "hard" -> step(RELEARNING, step, interval, ease, reps, card.lapses(), now, RELEARNING_STEPS);
            case "good" -> step + 1 < RELEARNING_STEPS.length
                    ? step(RELEARNING, step + 1, interval, ease, reps, card.lapses(), now, RELEARNING_STEPS)
                    : graduated(interval, ease, reps, card.lapses(), today);
            default -> graduated(Math.min(MAX_INTERVAL, interval + 1), ease, reps, card.lapses(), today);
        };
    }

    private static Schedule step(String state, int step, int interval, int ease, int reps, int lapses, Instant now,
                                 int[] steps) {
        return new Schedule(state, step, interval, ease, reps, lapses, utc(now.plus(Duration.ofMinutes(steps[step]))));
    }

    private static Schedule graduated(int days, int ease, int reps, int lapses, LocalDate today) {
        int interval = Math.max(1, Math.min(MAX_INTERVAL, days));
        return new Schedule(REVIEW, 0, interval, ease, reps, lapses, dayStart(today.plusDays(interval)));
    }

    private static int clampEase(int ease) {
        return Math.max(EASE_MIN, Math.min(EASE_MAX, ease));
    }

    /**
     * Intervalle dispersé de ±5 % (arrondi), au moins minimum, 365 jours au plus : les cartes apprises ensemble ne
     * reviennent pas toutes le même jour. Sans effet sous 10 jours (l'écart s'arrondit à zéro).
     */
    static int spread(int interval, int minimum, UUID cardId, int reps) {
        long value = Math.round(interval * (1 + fuzz(cardId, reps)));
        return (int) Math.max(Math.min(minimum, MAX_INTERVAL), Math.min(MAX_INTERVAL, value));
    }

    /** Facteur de dispersion dans [−5 %, +5 %[ : empreinte de la carte et du nombre de révisions (splitmix64). */
    static double fuzz(UUID cardId, int reps) {
        long x = cardId.getMostSignificantBits() ^ Long.rotateLeft(cardId.getLeastSignificantBits(), 29)
                ^ reps * 0x9E3779B97F4A7C15L;
        x = (x ^ (x >>> 30)) * 0xBF58476D1CE4E5B9L;
        x = (x ^ (x >>> 27)) * 0x94D049BB133111EBL;
        x = x ^ (x >>> 31);
        double unit = (x >>> 11) * 0x1.0p-53;
        return (unit * 2 - 1) * FUZZ;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Répétition espacée FSRS-4.5 (EVO-124)

    /**
     * Révision FSRS d'une carte. Les étapes de 1 et 10 minutes (puis 10 minutes après un oubli) restent celles de SM-2 ;
     * pendant les étapes, S et D ne changent pas, sauf à la toute première note (S0, D0). Sortie des étapes : I(r, S)
     * arrondi, un jour au moins (« Facile » : un jour de plus). En révision : S et D mis à jour avec R au jour de la
     * note ; intervalles dispersés comme SM-2 puis ordonnés (Difficile ≤ Bien − 1, Facile ≥ Bien + 1), 365 jours au plus.
     * La facilité SM-2 et l'intervalle restent tenus à jour (retour arrière possible). memory : mémoire actuelle (null
     * pour une carte jamais notée).
     */
    static FsrsReview fsrsReview(CardRow card, CardFsrs.Memory memory, String grade, Instant now, double retention) {
        Schedule sm2 = review(card.schedule(), grade, card.id(), now);
        int g = CardFsrs.grade(grade);
        double r = CardFsrs.retention(retention);
        int reps = card.reps() + 1;
        LocalDate today = day(now);
        int ease = sm2.ease();
        if (NEW.equals(card.state())) {
            // Toute première note : S0 et D0 de la note ; « Facile » sort aussitôt des étapes avec I(r, S0(4)).
            CardFsrs.Memory first = CardFsrs.initial(g);
            Schedule next = g == 4 ? graduated(CardFsrs.days(r, first.stability()), ease, reps, card.lapses(), today)
                    : learning(LEARNING, g, 0, CardFsrs.days(r, first.stability()), ease, reps, card.lapses(), now,
                            today, LEARNING_STEPS);
            return new FsrsReview(next, first, null);
        }
        if (memory == null) memory = CardFsrs.estimate(card.state(), card.intervalDays(), card.ease(), card.reps());
        if (memory == null) memory = CardFsrs.initial(3);
        if (card.inSteps()) {
            boolean relearning = RELEARNING.equals(card.state());
            int[] steps = relearning ? RELEARNING_STEPS : LEARNING_STEPS;
            int step = Math.max(0, Math.min(card.step(), steps.length - 1));
            return new FsrsReview(learning(card.state(), g, step, CardFsrs.days(r, memory.stability()), ease, reps,
                    card.lapses(), now, today, steps), memory, null);
        }
        double elapsed = CardFsrs.elapsedDays(card.lastReviewedAt(), now);
        if (card.lastReviewedAt() == null) elapsed = Math.max(0, card.intervalDays());
        double recall = CardFsrs.retrievability(elapsed, memory.stability());
        Double logged = CardFsrs.round(recall, 3);
        if (g == 1) {
            CardFsrs.Memory lapsed = CardFsrs.review(memory, 1, elapsed);
            return new FsrsReview(step(RELEARNING, 0, CardFsrs.days(r, lapsed.stability()), ease, reps,
                    card.lapses() + 1, now, RELEARNING_STEPS), lapsed, logged);
        }
        CardFsrs.Memory hard = CardFsrs.review(memory, 2, elapsed);
        CardFsrs.Memory good = CardFsrs.review(memory, 3, elapsed);
        CardFsrs.Memory easy = CardFsrs.review(memory, 4, elapsed);
        int[] intervals = ordered(spread(CardFsrs.days(r, hard.stability()), 1, card.id(), reps),
                spread(CardFsrs.days(r, good.stability()), 1, card.id(), reps),
                spread(CardFsrs.days(r, easy.stability()), 1, card.id(), reps));
        CardFsrs.Memory next = g == 2 ? hard : g == 3 ? good : easy;
        return new FsrsReview(graduated(intervals[g - 2], ease, reps, card.lapses(), today), next, logged);
    }

    /**
     * Étape d'apprentissage FSRS (S et D inchangés) : again revient au début, hard refait l'étape, good avance ou sort
     * avec {@code good} jours, easy sort avec un jour de plus. Une carte réapprise garde son intervalle de sortie.
     */
    private static Schedule learning(String state, int g, int step, int good, int ease, int reps, int lapses,
                                     Instant now, LocalDate today, int[] steps) {
        int kept = RELEARNING.equals(state) ? good : 0;
        return switch (g) {
            case 1 -> step(state, 0, kept, ease, reps, lapses, now, steps);
            case 2 -> step(state, step, kept, ease, reps, lapses, now, steps);
            case 3 -> step + 1 < steps.length ? step(state, step + 1, kept, ease, reps, lapses, now, steps)
                    : graduated(good, ease, reps, lapses, today);
            default -> graduated(Math.min(MAX_INTERVAL, good + 1), ease, reps, lapses, today);
        };
    }

    /** Intervalles ordonnés comme FSRS : Difficile ≤ Bien, Bien ≥ Difficile + 1, Facile ≥ Bien + 1 ; 365 jours au plus. */
    static int[] ordered(int hard, int good, int easy) {
        int h = Math.min(hard, good);
        int g = Math.max(good, h + 1);
        int e = Math.max(easy, g + 1);
        return new int[] {Math.min(MAX_INTERVAL, h), Math.min(MAX_INTERVAL, g), Math.min(MAX_INTERVAL, e)};
    }

    /** Mémoire à retenir pour une carte SM-2 : journal rejoué s'il existe, sinon estimation (null : carte nouvelle). */
    static CardFsrs.Memory convert(CardRow card, List<CardFsrs.LogStep> logs) {
        CardFsrs.Memory replayed = logs == null || logs.isEmpty() ? null : CardFsrs.replay(logs);
        return replayed != null ? replayed : CardFsrs.estimate(card.state(), card.intervalDays(), card.ease(), card.reps());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Faces, réglages

    static String sourceKey(String kind, String ref) {
        return kind + "|" + ref;
    }

    /** Faces possibles d'un contenu : sens et rappel avec une traduction, genre avec un article, prononciation avec un son. */
    static List<String> facets(Content content) {
        List<String> facets = new ArrayList<>();
        boolean translated = content.translation() != null && !content.translation().isBlank();
        if (translated) facets.add(MEANING);
        if (translated) facets.add(RECALL);
        if (content.article() != null && ARTICLES.contains(content.article())) facets.add(GENDER);
        if (content.audio() != null) facets.add(PRONUNCIATION);
        return List.copyOf(facets);
    }

    /** Faces par défaut : français → allemand à partir de A2 (rang du niveau le plus avancé de l'élève). */
    static List<String> defaultFacets(int levelRank) {
        return levelRank >= Cefr.rank("A2") ? FACETS : DEFAULT_FACETS;
    }

    static Settings defaultSettings(int levelRank) {
        return new Settings(DEFAULT_NEW_PER_DAY, DEFAULT_MAX_REVIEWS, defaultFacets(levelRank));
    }

    /** Réglages saisis : 0 à 30 nouvelles cartes, 20 à 200 révisions, au moins une face connue (ordre canonique). */
    static Settings settings(Integer newPerDay, Integer maxReviews, List<String> facets) {
        if (newPerDay == null || newPerDay < MIN_NEW_PER_DAY || newPerDay > MAX_NEW_PER_DAY) {
            throw HttpError.badRequest("Nouvelles cartes par jour : de " + MIN_NEW_PER_DAY + " à " + MAX_NEW_PER_DAY + ".");
        }
        if (maxReviews == null || maxReviews < MIN_MAX_REVIEWS || maxReviews > MAX_MAX_REVIEWS) {
            throw HttpError.badRequest("Révisions par jour : de " + MIN_MAX_REVIEWS + " à " + MAX_MAX_REVIEWS + ".");
        }
        if (facets == null || facets.isEmpty()) throw HttpError.badRequest("Choisis au moins une face de carte.");
        Set<String> chosen = new HashSet<>();
        for (String facet : facets) {
            if (facet == null || !FACETS.contains(facet)) {
                throw HttpError.badRequest("Face inconnue : meaning, recall, gender ou pronunciation.");
            }
            chosen.add(facet);
        }
        return new Settings(newPerDay, maxReviews, FACETS.stream().filter(chosen::contains).toList());
    }

    /** Champs acceptés par PUT /learning/cards/settings ; un champ absent ne change pas. */
    static final Set<String> SETTING_FIELDS = Set.of("newPerDay", "maxReviews", "facets", "sessionMinutes", "reviewOrder",
            "newPosition", "newOrder", "retention", "reminderEnabled", "reminderHour", "autoplayAudio", "showExamples");

    /**
     * Réglages après une modification (EVO-124) : chaque champ présent est validé (400 sinon), chaque champ absent garde
     * sa valeur. sessionMinutes null : séance sans limite.
     */
    static Settings update(Settings current, com.fasterxml.jackson.databind.JsonNode body) {
        if (body == null || !body.isObject()) throw HttpError.badRequest("Indique les réglages des cartes.");
        body.fieldNames().forEachRemaining(name -> {
            if (!SETTING_FIELDS.contains(name)) throw HttpError.badRequest("Réglage inconnu : " + name + ".");
        });
        Integer newPerDay = body.has("newPerDay") ? integer(body.get("newPerDay")) : Integer.valueOf(current.newPerDay());
        Integer maxReviews = body.has("maxReviews") ? integer(body.get("maxReviews")) : Integer.valueOf(current.maxReviews());
        List<String> facets = current.facets();
        if (body.has("facets")) {
            com.fasterxml.jackson.databind.JsonNode list = body.get("facets");
            if (!list.isArray()) throw HttpError.badRequest("Choisis au moins une face de carte.");
            List<String> values = new ArrayList<>();
            list.forEach(item -> values.add(item.isTextual() ? item.asText() : null));
            facets = values;
        }
        Settings base = settings(newPerDay, maxReviews, facets);
        Integer minutes = current.sessionMinutes();
        if (body.has("sessionMinutes")) {
            com.fasterxml.jackson.databind.JsonNode value = body.get("sessionMinutes");
            minutes = value.isNull() ? null : integer(value);
            if (!value.isNull() && (minutes == null || minutes < MIN_SESSION_MINUTES || minutes > MAX_SESSION_MINUTES)) {
                throw HttpError.badRequest("Durée de séance : de 5 à 60 minutes, ou sans limite.");
            }
        }
        String reviewOrder = choice(body, "reviewOrder", REVIEW_ORDERS, current.reviewOrder(),
                "Ordre des révisions : due, random ou level.");
        String newPosition = choice(body, "newPosition", NEW_POSITIONS, current.newPosition(),
                "Place des nouvelles cartes : after, mixed ou before.");
        String newOrder = choice(body, "newOrder", NEW_ORDERS, current.newOrder(),
                "Ordre des nouvelles cartes : course ou random.");
        double retention = current.retention();
        if (body.has("retention")) {
            com.fasterxml.jackson.databind.JsonNode value = body.get("retention");
            double asked = value.isNumber() ? value.asDouble() : -1;
            if (CardFsrs.RETENTIONS.stream().noneMatch(allowed -> Math.abs(allowed - asked) < 1e-9)) {
                throw HttpError.badRequest("Exigence de mémorisation : 0,80, 0,85, 0,90 ou 0,95.");
            }
            retention = CardFsrs.retention(asked);
        }
        boolean reminderEnabled = flag(body, "reminderEnabled", current.reminderEnabled());
        int reminderHour = current.reminderHour();
        if (body.has("reminderHour")) {
            Integer hour = integer(body.get("reminderHour"));
            if (hour == null || hour < MIN_REMINDER_HOUR || hour > MAX_REMINDER_HOUR) {
                throw HttpError.badRequest("Heure du rappel : de 7 h à 21 h.");
            }
            reminderHour = hour;
        }
        return new Settings(base.newPerDay(), base.maxReviews(), base.facets(), minutes, reviewOrder, newPosition, newOrder,
                retention, reminderEnabled, reminderHour, flag(body, "autoplayAudio", current.autoplayAudio()),
                flag(body, "showExamples", current.showExamples()));
    }

    private static Integer integer(com.fasterxml.jackson.databind.JsonNode value) {
        return value != null && value.isIntegralNumber() && value.canConvertToInt() ? value.asInt() : null;
    }

    private static String choice(com.fasterxml.jackson.databind.JsonNode body, String field, List<String> allowed,
                                 String current, String message) {
        if (!body.has(field)) return current;
        com.fasterxml.jackson.databind.JsonNode value = body.get(field);
        if (!value.isTextual() || !allowed.contains(value.asText())) throw HttpError.badRequest(message);
        return value.asText();
    }

    private static boolean flag(com.fasterxml.jackson.databind.JsonNode body, String field, boolean current) {
        if (!body.has(field)) return current;
        if (!body.get(field).isBoolean()) throw HttpError.badRequest(field + " : vrai ou faux.");
        return body.get(field).asBoolean();
    }

    /**
     * Cartes d'une séance minutée : {@code round(minutes·60 / durée médiane)} (12 s sans historique), de 5 à 50 ; null
     * sans limite de durée.
     */
    static SessionPlan session(Integer minutes, List<Integer> recentDurations) {
        if (minutes == null) return null;
        List<Integer> sorted = recentDurations == null ? List.of() : recentDurations.stream()
                .filter(value -> value != null && value > 0).sorted().toList();
        double seconds = DEFAULT_CARD_SECONDS;
        if (!sorted.isEmpty()) {
            int middle = sorted.size() / 2;
            double median = sorted.size() % 2 == 1 ? sorted.get(middle) : (sorted.get(middle - 1) + sorted.get(middle)) / 2.0;
            seconds = Math.max(1, median / 1000.0);
        }
        int cards = (int) Math.round(minutes * 60 / seconds);
        return new SessionPlan(minutes, Math.max(MIN_SESSION_CARDS, Math.min(MAX_LIMIT, cards)));
    }

    /** Tirage stable d'une carte pour un jour : même ordre « au hasard » toute la journée, autre le lendemain. */
    static long dailyRank(UUID cardId, LocalDate day) {
        long x = cardId.getMostSignificantBits() ^ cardId.getLeastSignificantBits() ^ day.toEpochDay() * 0x9E3779B97F4A7C15L;
        x = (x ^ (x >>> 30)) * 0xBF58476D1CE4E5B9L;
        x = (x ^ (x >>> 27)) * 0x94D049BB133111EBL;
        return x ^ (x >>> 31);
    }

    /** Niveau d'une carte de lexique (« A2/module/entrée ») ; null pour un mot du carnet. */
    static String levelOf(String sourceKind, String sourceRef) {
        if (!LEXICON.equals(sourceKind) || sourceRef == null) return null;
        int slash = sourceRef.indexOf('/');
        return slash > 0 ? sourceRef.substring(0, slash) : null;
    }

    /** Préfixe des cartes d'un module : « A1/module/ ». */
    static String modulePrefix(String levelCode, String moduleId) {
        return levelCode + "/" + moduleId + "/";
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Jeu

    /**
     * Réconciliation du jeu avec ses sources. Une carte dont la source a disparu (entrée retirée du cours, mot supprimé
     * du carnet ou sans traduction, face devenue impossible) est suspendue « removed » ; elle est réactivée si sa
     * source revient. Les faces actives manquantes des sources à créer sont ajoutées, dans l'ordre d'introduction,
     * sans dépasser 9 000 cartes (existing : cartes de l'élève, toutes langues).
     */
    static Reconciliation reconcile(List<CardRow> cards, Sources sources, List<String> activeFacets, int existing) {
        List<UUID> suspend = new ArrayList<>();
        List<UUID> reactivate = new ArrayList<>();
        Set<String> present = new HashSet<>();
        for (CardRow card : cards) {
            present.add(card.sourceKey() + "|" + card.facet());
            boolean available = available(card, sources.contents());
            if (!card.suspended() && !available) suspend.add(card.id());
            if (card.suspended() && REMOVED.equals(card.suspendedReason()) && available) reactivate.add(card.id());
        }
        List<Content> creatable = sources.creatable().stream().map(sources.contents()::get)
                .filter(java.util.Objects::nonNull).sorted(Comparator.comparingLong(Content::order)
                        .thenComparing(Content::ref)).toList();
        List<NewCard> create = new ArrayList<>();
        int room = Math.max(0, MAX_CARDS - existing);
        for (Content content : creatable) {
            List<String> possible = facets(content);
            for (String facet : INTRODUCTION) {
                if (create.size() >= room) break;
                if (!activeFacets.contains(facet) || !possible.contains(facet)) continue;
                if (present.add(content.key() + "|" + facet)) create.add(new NewCard(content.kind(), content.ref(), facet));
            }
        }
        return new Reconciliation(List.copyOf(create), List.copyOf(suspend), List.copyOf(reactivate));
    }

    /** Une carte est servie si sa source a un contenu et si sa face y est possible. */
    static boolean available(CardRow card, Map<String, Content> contents) {
        Content content = contents.get(card.sourceKey());
        return content != null && facets(content).contains(card.facet());
    }

    /**
     * File du jour, dans les plafonds : cartes en étape échues, révisions échues (les plus en retard d'abord, dans la
     * limite des révisions par jour), nouvelles cartes (ordre d'introduction, dans la limite des nouvelles par jour),
     * puis cartes en étape dues dans les 20 minutes. Une seule face d'un même mot par jour : une face déjà notée
     * aujourd'hui (ou retenue plus tôt dans la file) écarte les autres jusqu'au lendemain ; une carte en étape est
     * toujours servie. focus (révision d'un module) : les cartes de ce module passent d'abord et seules ses nouvelles
     * cartes sont proposées ; null pour la page « Mes cartes ».
     *
     * @param active cartes non suspendues, aux faces actives et lisibles
     * @param order  rang d'introduction de chaque source (clé « kind|ref ») ; une source absente passe en dernier
     */
    static Plan plan(Collection<CardRow> active, Map<String, Long> order, List<TodayLog> today, Settings settings,
                     Instant now, Predicate<CardRow> focus) {
        Map<String, Set<UUID>> touched = new HashMap<>();
        int reviewsToday = 0;
        int newToday = 0;
        for (TodayLog log : today) {
            touched.computeIfAbsent(log.sourceKey(), key -> new HashSet<>()).add(log.cardId());
            if (REVIEW.equals(log.stateBefore())) reviewsToday++;
            if (NEW.equals(log.stateBefore())) newToday++;
        }
        OffsetDateTime current = utc(now);
        OffsetDateTime ahead = utc(now.plus(LEARN_AHEAD));
        List<CardRow> stepsDue = new ArrayList<>();
        List<CardRow> stepsAhead = new ArrayList<>();
        List<CardRow> reviews = new ArrayList<>();
        List<CardRow> fresh = new ArrayList<>();
        for (CardRow card : active) {
            if (card.suspended()) continue;
            if (card.inSteps() && card.dueAt() != null) {
                if (!card.dueAt().isAfter(current)) stepsDue.add(card);
                else if (!card.dueAt().isAfter(ahead)) stepsAhead.add(card);
            } else if (REVIEW.equals(card.state()) && card.dueAt() != null && !card.dueAt().isAfter(current)) {
                reviews.add(card);
            } else if (NEW.equals(card.state()) && (focus == null || focus.test(card))) {
                fresh.add(card);
            }
        }
        Comparator<CardRow> byDue = Comparator.comparing(CardRow::dueAt).thenComparing(CardRow::id);
        Comparator<CardRow> focused = focus == null ? (a, b) -> 0
                : Comparator.comparing((CardRow card) -> !focus.test(card));
        LocalDate pilotDay = day(now);
        // EVO-124 : ordre des révisions (les plus en retard d'abord, au hasard du jour, par niveau) et des nouvelles cartes.
        Comparator<CardRow> reviewOrder = switch (settings.reviewOrder() == null ? "due" : settings.reviewOrder()) {
            case "random" -> Comparator.comparingLong((CardRow card) -> dailyRank(card.id(), pilotDay)).thenComparing(byDue);
            case "level" -> Comparator.comparingInt((CardRow card) -> {
                int rank = Cefr.rank(levelOf(card.sourceKind(), card.sourceRef()));
                return rank < 0 ? Integer.MAX_VALUE : rank;
            }).thenComparing(byDue);
            default -> byDue;
        };
        stepsDue.sort(focused.thenComparing(byDue));
        stepsAhead.sort(focused.thenComparing(byDue));
        reviews.sort(focused.thenComparing(reviewOrder));
        Comparator<CardRow> course = Comparator.comparingLong((CardRow card) -> order.getOrDefault(card.sourceKey(), Long.MAX_VALUE))
                .thenComparing(CardRow::sourceRef).thenComparingInt(card -> INTRODUCTION.indexOf(card.facet()))
                .thenComparing(CardRow::id);
        fresh.sort("random".equals(settings.newOrder()) && focus == null
                ? Comparator.comparingLong((CardRow card) -> dailyRank(card.id(), pilotDay)).thenComparing(course) : course);

        for (CardRow card : stepsDue) claim(touched, card);
        for (CardRow card : stepsAhead) claim(touched, card);
        List<CardRow> dueReviews = new ArrayList<>();
        int reviewRoom = Math.max(0, settings.maxReviews() - reviewsToday);
        for (CardRow card : reviews) {
            if (dueReviews.size() >= reviewRoom) break;
            if (allowed(touched, card)) {
                dueReviews.add(card);
                claim(touched, card);
            }
        }
        List<CardRow> newCards = new ArrayList<>();
        int newRoom = Math.max(0, settings.newPerDay() - newToday);
        for (CardRow card : fresh) {
            if (newCards.size() >= newRoom) break;
            if (allowed(touched, card)) {
                newCards.add(card);
                claim(touched, card);
            }
        }
        List<CardRow> ordered = new ArrayList<>();
        if (focus == null) {
            ordered.addAll(stepsDue);
            // EVO-124 : nouvelles cartes après les révisions (défaut), avant, ou mêlées (une nouvelle après chaque part
            // égale de révisions).
            String position = settings.newPosition() == null ? "after" : settings.newPosition();
            if ("before".equals(position)) {
                ordered.addAll(newCards);
                ordered.addAll(dueReviews);
            } else if ("mixed".equals(position) && !newCards.isEmpty() && !dueReviews.isEmpty()) {
                int every = Math.max(1, (int) Math.ceil(dueReviews.size() / (double) (newCards.size() + 1)));
                int next = 0;
                for (int index = 0; index < dueReviews.size(); index++) {
                    ordered.add(dueReviews.get(index));
                    if ((index + 1) % every == 0 && next < newCards.size()) ordered.add(newCards.get(next++));
                }
                ordered.addAll(newCards.subList(next, newCards.size()));
            } else {
                ordered.addAll(dueReviews);
                ordered.addAll(newCards);
            }
            ordered.addAll(stepsAhead);
        } else {
            ordered.addAll(stepsDue.stream().filter(focus).toList());
            ordered.addAll(dueReviews.stream().filter(focus).toList());
            ordered.addAll(newCards);
            ordered.addAll(stepsDue.stream().filter(focus.negate()).toList());
            ordered.addAll(dueReviews.stream().filter(focus.negate()).toList());
            ordered.addAll(stepsAhead);
        }
        return new Plan(List.copyOf(ordered), stepsDue.size() + dueReviews.size(), newCards.size());
    }

    private static boolean allowed(Map<String, Set<UUID>> touched, CardRow card) {
        Set<UUID> cards = touched.get(card.sourceKey());
        return cards == null || cards.contains(card.id());
    }

    private static void claim(Map<String, Set<UUID>> touched, CardRow card) {
        touched.computeIfAbsent(card.sourceKey(), key -> new HashSet<>()).add(card.id());
    }

    /**
     * Résumé : cartes dues et nouvelles possibles aujourd'hui (file de la page « Mes cartes »), cartes en étape,
     * apprises (intervalle de 21 jours au moins), total des cartes actives, révisions et nouvelles cartes du jour,
     * série de jours.
     */
    static Summary summary(Collection<CardRow> active, Plan plan, List<TodayLog> today, int streak) {
        int learning = 0;
        int learned = 0;
        int total = 0;
        for (CardRow card : active) {
            if (card.suspended()) continue;
            total++;
            if (card.inSteps()) learning++;
            if (REVIEW.equals(card.state()) && card.intervalDays() >= LEARNED_DAYS) learned++;
        }
        int newToday = (int) today.stream().filter(log -> NEW.equals(log.stateBefore())).count();
        return new Summary(plan.due(), plan.newAvailable(), learning, learned, total, today.size(), newToday, streak);
    }

    /** Jours de suite avec au moins une révision, jusqu'à aujourd'hui (ou hier si l'élève n'a pas encore révisé). */
    static int streak(Collection<LocalDate> days, LocalDate today) {
        Set<LocalDate> reviewed = new HashSet<>(days);
        LocalDate day = reviewed.contains(today) ? today : today.minusDays(1);
        int streak = 0;
        while (reviewed.contains(day)) {
            streak++;
            day = day.minusDays(1);
        }
        return streak;
    }

    /** Cartes et cartes apprises par niveau (ordre CECRL), puis celles du carnet (niveau null). */
    static List<LevelCount> byLevel(Collection<CardRow> active) {
        Map<String, int[]> levels = new TreeMap<>(Cefr.ORDER);
        int[] notebook = {0, 0};
        for (CardRow card : active) {
            if (card.suspended()) continue;
            String level = levelOf(card.sourceKind(), card.sourceRef());
            int[] counts = level == null ? notebook : levels.computeIfAbsent(level, key -> new int[2]);
            counts[0]++;
            if (REVIEW.equals(card.state()) && card.intervalDays() >= LEARNED_DAYS) counts[1]++;
        }
        List<LevelCount> result = new ArrayList<>();
        levels.forEach((level, counts) -> result.add(new LevelCount(level, counts[0], counts[1])));
        if (notebook[0] > 0) result.add(new LevelCount(null, notebook[0], notebook[1]));
        return List.copyOf(result);
    }

    /** Cartes d'un niveau (levelCode null : mots du carnet) et cartes apprises. */
    public record LevelCount(String levelCode, int total, int learned) {}

    /** Part des révisions notées autrement que « À revoir » (0 à 1, trois décimales) ; null sans révision. */
    static Double retention(int passed, int reviewed) {
        return reviewed == 0 ? null : Math.round(passed * 1000.0 / reviewed) / 1000.0;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Requêtes

    /** Nombre de cartes demandé : 1 à 50 (20 par défaut) ; dans la révision d'un module, 15 au plus. */
    static int limit(String value, boolean session) {
        int fallback = session ? SESSION_LIMIT : DECK_LIMIT;
        if (value == null || value.isBlank()) return fallback;
        int limit;
        try {
            limit = Integer.parseInt(value.strip());
        } catch (NumberFormatException error) {
            throw HttpError.badRequest("limit : un nombre de 1 à " + MAX_LIMIT + ".");
        }
        if (limit < 1 || limit > MAX_LIMIT) throw HttpError.badRequest("limit : un nombre de 1 à " + MAX_LIMIT + ".");
        return session ? Math.min(limit, SESSION_LIMIT) : limit;
    }

    /** Contexte d'une révision ou d'une file : deck (page « Mes cartes ») par défaut, ou session (révision de module). */
    static String context(String value) {
        if (value == null || value.isBlank()) return "deck";
        if (!CONTEXTS.contains(value)) throw HttpError.badRequest("context : deck ou session.");
        return value;
    }

    /** Durée d'une révision : 0 à 600 000 ms, ou null. */
    static Integer duration(Integer durationMs) {
        if (durationMs != null && (durationMs < 0 || durationMs > MAX_DURATION_MS)) {
            throw HttpError.badRequest("durationMs : de 0 à " + MAX_DURATION_MS + ".");
        }
        return durationMs;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Droits

    /** Accès d'un appelant aux cartes d'un élève. */
    enum Access { OWNER, STAFF_READ, FORBIDDEN, NOT_FOUND }

    /**
     * Action sur une carte (révision, suspension) : l'élève propriétaire seulement. Une carte introuvable pour
     * l'appelant vaut 404 s'il est élève (carte d'un autre élève ou inexistante), 403 pour un membre de l'équipe
     * pédagogique (le référent lit le résumé mais ne révise pas).
     */
    static Access cardAction(boolean ownsCard, String callerRole) {
        if (ownsCard) return Access.OWNER;
        return "learner".equals(callerRole) ? Access.NOT_FOUND : Access.FORBIDDEN;
    }

    /**
     * Lecture du résumé d'un élève : l'élève lui-même ; son professeur référent, son correcteur désigné (permission
     * Correction) ou l'administration en lecture seule (canGrade d'Identités) ; 403 pour un autre compte, 404 pour un
     * élève inconnu d'Identités.
     */
    static Access summaryReader(boolean self, String callerRole, Boolean canGrade) {
        if (self) return "learner".equals(callerRole) ? Access.OWNER : Access.FORBIDDEN;
        if (canGrade == null) return Access.NOT_FOUND;
        return canGrade ? Access.STAFF_READ : Access.FORBIDDEN;
    }

    /** Faces actives, dans l'ordre canonique, d'une liste (doublons ignorés). */
    static List<String> canonical(Collection<String> facets) {
        Set<String> chosen = new LinkedHashSet<>(facets);
        return FACETS.stream().filter(chosen::contains).toList();
    }
}
