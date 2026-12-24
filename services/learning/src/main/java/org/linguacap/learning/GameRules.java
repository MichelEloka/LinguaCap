package org.linguacap.learning;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.text.Normalizer;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Jeux de LinguaKlar (EVO-121, EVO-123), sans base ni appel : testés unitairement. Le serveur recalcule toujours le
 * score à partir des réponses reçues et du corrigé gardé avec la manche ; le client n'envoie jamais un score.
 * <ul>
 *   <li>match (Associer), listening (Écoute) : 10 points par bonne réponse ;</li>
 *   <li>typing (Écrire le mot) : 10 par mot exact, 5 pour « presque » (tolérance partagée avec l'interface,
 *   contracts/typing-tolerance.json), 5 de moins avec l'indice (EVO-147) ;</li>
 *   <li>EVO-147, Écrire le mot et Écoute joués seuls avec les cartes du jour : une carte manquée revient une fois en fin
 *   de partie, +5 si elle est retrouvée (10 par carte au plus, comme avant) ;</li>
 *   <li>speed (Contre-la-montre, 60 s), articles (Der, die, das chrono, 60 s) : 10 par bonne réponse, −5 par erreur,
 *   0 au moins ;</li>
 *   <li>memory (Paires) : journal des retournements rejoué, {@code max(0, 100·paires − 10·(coups − paires) − 20·coups de
 *   pouce − ⌊s/2⌋)}, ramené à six paires (× 6 / paires du plateau, EVO-147 : 6, 8 ou 10 paires, toujours 600 au plus) ;</li>
 *   <li>sentence (Phrase en désordre) : chaque phrase vérifiée par le serveur, 2 essais, 20 au premier, 10 au second ;</li>
 *   <li>mystery (Mot mystère du jour) : voir {@link MysteryRules}.</li>
 * </ul>
 * Anti-triche simple : manche ouverte de l'appelant et non échue (limite du jeu + 15 s, 30 min sans chrono), chaque
 * élément répondu une fois, temps déclaré ramené à l'horloge du serveur (+ 2 s), réponses d'un jeu chronométré au-delà de
 * 60,5 s ignorées, réponse en moins de 250 ms : manche « too_fast », gardée mais hors classements et défis.
 */
final class GameRules {
    static final String MATCH = "match";
    static final String TYPING = "typing";
    static final String LISTENING = "listening";
    static final String SPEED = "speed";
    static final String MEMORY = "memory";
    static final String ARTICLES = "articles";
    static final String SENTENCE = "sentence";
    static final String MYSTERY = "mystery";
    /**
     * EVO-161 : quiz court d'un défi LinguaKlar (questions à choix d'Évaluations, corrigées une à une) ; jamais une manche
     * seule, jamais un record.
     */
    static final String QUIZ = "quiz";
    /** Secondes pour répondre à une question du quiz d'un défi. */
    static final int QUIZ_SECONDS = 20;
    /** EVO-158 : jeux de classement (Genre avancé, Pluriels, Prépositions et cas, Verbes), voir {@link SortGames}. */
    static final String GENDERS = "genders";
    static final String PLURALS = "plurals";
    static final String CASES = "cases";
    static final String VERBS = "verbs";
    /** EVO-159 : jeux de grille (Stadt, Land, Fluss, Conjugaison, Déclinaison), voir {@link GridGames}. */
    static final String CATEGORIES = "categories";
    static final String CONJUGATION = "conjugation";
    static final String DECLENSION = "declension";
    /**
     * EVO-160 : jeux de lettres (Moisson de mots, Mot-fleuve, Lettres mêlées), voir {@link LetterGames} ; mots validés par
     * le lexique LinguaKlar du niveau ({@link Lexicon}).
     */
    static final String LETTERS = "letters";
    static final String LONGEST = "longest";
    static final String ANAGRAMS = "anagrams";
    static final List<String> GAMES = List.of(MATCH, TYPING, LISTENING, SPEED, MEMORY, ARTICLES, SENTENCE, MYSTERY, GENDERS,
            PLURALS, CASES, VERBS, CATEGORIES, CONJUGATION, DECLENSION, LETTERS, LONGEST, ANAGRAMS);
    /** Jeux joués avec les cartes du jour (les cartes choisies par l'interface). */
    static final Set<String> CARD_GAMES = Set.of(MATCH, TYPING, LISTENING, SPEED);
    /** Jeux qui s'ouvrent par POST …/rounds ; le mot mystère s'ouvre seul, une fois par jour. */
    static final List<String> ROUND_GAMES = List.of(MATCH, TYPING, LISTENING, SPEED, MEMORY, ARTICLES, SENTENCE, GENDERS,
            PLURALS, CASES, VERBS, CATEGORIES, CONJUGATION, DECLENSION, LETTERS, LONGEST, ANAGRAMS);
    static final List<String> PERIODS = List.of("week", "all", "day");

    static final int TIMED_SECONDS = 60;
    static final Duration GRACE = Duration.ofSeconds(15);
    static final Duration UNTIMED = Duration.ofMinutes(30);
    static final long CLOCK_SLACK_MS = 2_000;
    static final long TIMED_CUTOFF_MS = 60_500;
    static final long TOO_FAST_MS = 250;
    static final long MAX_DURATION_MS = 3_600_000;

    static final int CARD_MIN = 2;
    static final int CARD_MAX = 50;
    static final int MATCH_MIN = 3;
    /** Paires d'une manche de Paires cachées par défaut, et échelle du score (600 points au plus). */
    static final int MEMORY_PAIRS = 6;
    /** EVO-147 : tailles de Paires cachées au choix de l'élève (seul et « Tout le niveau »). */
    static final List<Integer> MEMORY_SIZES = List.of(6, 8, 10);
    /** EVO-147 : coup de pouce de Paires cachées, retournement « hint » du journal, 20 points de moins avant l'échelle. */
    static final String MEMORY_HINT = "hint";
    static final int MEMORY_HINT_COST = 20;
    static final int MEMORY_HINT_AFTER = 3;
    static final int ARTICLES_ITEMS = 40;
    static final int ARTICLES_MIN = 10;
    static final int SENTENCES = 5;
    static final int SENTENCES_MIN = 3;
    static final int SENTENCE_ATTEMPTS = 2;
    /**
     * EVO-147 : indice « mot suivant » de Phrase en désordre, un par phrase, 5 points de moins sur la phrase réussie (15
     * au premier essai, 5 au second) ; le maximum reste 20 par phrase (records et classements comparables).
     */
    static final int SENTENCE_HINT_COST = 5;
    static final int SENTENCE_MIN_WORDS = 4;
    static final int SENTENCE_MAX_WORDS = 10;
    static final int MAX_ANSWERS = 400;
    static final int MAX_TEXT = 120;

    static final String TOO_FAST = "too_fast";
    static final String LATE = "late";
    static final String CLOCK = "clock";
    static final LocalDate ALL_TIME = LocalDate.of(2000, 1, 1);
    static final String LOCKED = "Terminez quelques leçons pour débloquer ce jeu.";

    private static final Set<String> ARTICLE_WORDS = Set.of("der", "die", "das");
    private static final Pattern TRAILING = Pattern.compile("[.!?¡¿…]+$");
    private static final Pattern SPACES = Pattern.compile("\\s+");

    private GameRules() {}

    // ---------------------------------------------------------------------------------------------------------------
    // Formes

    /**
     * Élément d'une manche, corrigé compris (jamais servi tel quel) : carte (id = carte, word, article, translation,
     * partOfSpeech, facet), tuile de Paires (id, word = texte, lang de|fr, pair), nom de Der/die/das (word, article,
     * translation), phrase (tokens mélangés, sentence = phrase juste, translation = indice), mot mystère, élément d'un jeu
     * de classement (EVO-158, {@link SortGames} : cases dans options, bonne case dans correctIds, sentence = forme juste,
     * explanation = la règle, kind = type de question, context = indice servi, example = phrase du cours), élément d'un
     * jeu de grille (EVO-159, {@link GridGames} : colonne de Stadt, Land, Fluss — libellés de la catégorie, kind =
     * catégorie, context = lettre, grid.words = mots acceptés — ou tableau — word et translation = titre, kind = type de
     * tableau, context = temps ou modèle, explanation = la règle, grid = cases et formes justes). EVO-147 : tuile allemande
     * de Paires cachées, plural (pluriel du cours) et audio (segment du son du lexique, adresse demandée à Médias au service
     * de la manche). Les champs ajoutés après coup ne sont pas écrits quand ils sont vides (les manches déjà enregistrées
     * gardent leur forme).
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Item(String id, String word, String article, String translation, String translationEn, String partOfSpeech,
                String facet, String lang, String pair, List<String> tokens, String sentence, List<Choice> options,
                List<String> correctIds, String explanation, @JsonInclude(JsonInclude.Include.NON_NULL) String kind,
                @JsonInclude(JsonInclude.Include.NON_NULL) String context,
                @JsonInclude(JsonInclude.Include.NON_NULL) String example,
                @JsonInclude(JsonInclude.Include.NON_NULL) GridGames.Grid grid,
                @JsonInclude(JsonInclude.Include.NON_NULL) String plural,
                @JsonInclude(JsonInclude.Include.NON_NULL) CardRules.AudioRef audio) {
        /** Élément sans les champs de Paires cachées d'EVO-147 (pluriel, son). */
        Item(String id, String word, String article, String translation, String translationEn, String partOfSpeech,
             String facet, String lang, String pair, List<String> tokens, String sentence, List<Choice> options,
             List<String> correctIds, String explanation, String kind, String context, String example,
             GridGames.Grid grid) {
            this(id, word, article, translation, translationEn, partOfSpeech, facet, lang, pair, tokens, sentence, options,
                    correctIds, explanation, kind, context, example, grid, null, null);
        }

        /** Élément d'un jeu de mots (sans les champs du quiz). */
        Item(String id, String word, String article, String translation, String translationEn, String partOfSpeech,
             String facet, String lang, String pair, List<String> tokens, String sentence) {
            this(id, word, article, translation, translationEn, partOfSpeech, facet, lang, pair, tokens, sentence, null, null,
                    null);
        }

        /** Élément d'un quiz (sans les champs des jeux de classement). */
        Item(String id, String word, String article, String translation, String translationEn, String partOfSpeech,
             String facet, String lang, String pair, List<String> tokens, String sentence, List<Choice> options,
             List<String> correctIds, String explanation) {
            this(id, word, article, translation, translationEn, partOfSpeech, facet, lang, pair, tokens, sentence, options,
                    correctIds, explanation, null, null, null, null);
        }

        /** Question du quiz d'un défi (EVO-161) : énoncé (word), réponses, corrigé et explication. */
        static Item question(String id, String prompt, List<Choice> options, List<String> correctIds, String explanation) {
            return new Item(id, prompt, null, null, null, null, null, null, null, null, null, List.copyOf(options),
                    List.copyOf(correctIds), explanation);
        }

        static Item card(String id, String word, String article, String translation, String translationEn,
                         String partOfSpeech, String facet) {
            return new Item(id, word, article, translation, translationEn, partOfSpeech, facet, null, null, null, null);
        }

        /**
         * Carte d'un jeu de cartes avec le pluriel et le segment de son du cours (EVO-147, Relier les mots et
         * Contre-la-montre : liste des mots de la fin) ; ils ne sont pas servis pendant la partie.
         */
        static Item card(String id, String word, String article, String translation, String translationEn,
                         String partOfSpeech, String facet, String plural, CardRules.AudioRef audio) {
            return new Item(id, word, article, translation, translationEn, partOfSpeech, facet, null, null, null, null, null,
                    null, null, null, null, null, null, plural, audio);
        }

        /**
         * Élément d'un jeu de classement (EVO-158), sans identifiant (donné au tirage) : mot montré, cases, bonne case,
         * forme juste, règle, type de question, indice servi et phrase d'exemple du cours.
         */
        static Item sorted(String word, String article, String translation, String translationEn, String kind,
                           String context, List<Choice> options, String answer, String solution, String explanation,
                           String example) {
            return new Item(null, word, article, translation, translationEn, null, null, null, null, null, solution,
                    List.copyOf(options), List.of(answer), explanation, kind, context, example, null);
        }

        /**
         * Élément d'un jeu de grille (EVO-159), sans identifiant (donné au tirage) : titre (allemand, français, anglais),
         * type (catégorie ou tableau), indice servi (lettre, temps), règle et grille.
         */
        static Item grid(String word, String translation, String translationEn, String kind, String context,
                         String explanation, GridGames.Grid grid) {
            return new Item(null, word, null, translation, translationEn, null, null, null, null, null, null, null, null,
                    explanation, kind, context, null, grid);
        }

        /**
         * Tuile de Paires cachées (EVO-147), sans identifiant (donné au mélange) : texte, article, traductions, langue,
         * paire ; pluriel et son pour la tuile allemande.
         */
        static Item tile(String word, String article, String translation, String translationEn, String lang, String pair,
                         String plural, CardRules.AudioRef audio) {
            return new Item(null, word, article, translation, translationEn, null, null, lang, pair, null, null, null, null,
                    null, null, null, null, null, plural, audio);
        }

        /**
         * Nom de Der, die, das chrono (EVO-147) : mot, article, traductions, pluriel du cours, règle de son genre
         * (explanation, null sans règle sûre) et segment de son du cours. Seuls le mot et ses traductions sont servis
         * pendant la partie ; l'article à chaque réponse, le reste à la fin.
         */
        static Item noun(String id, String word, String article, String translation, String translationEn, String plural,
                         String rule, CardRules.AudioRef audio) {
            return new Item(id, word, article, translation, translationEn, "noun", null, null, null, null, null, null, null,
                    rule, null, null, null, null, plural, audio);
        }

        Item withId(String value) {
            return new Item(value, word, article, translation, translationEn, partOfSpeech, facet, lang, pair, tokens,
                    sentence, options, correctIds, explanation, kind, context, example, grid, plural, audio);
        }
    }

    /** Morceau d'une phrase à remettre en ordre. */
    public record Token(String id, String text) {}

    /** Réponse proposée d'une question du quiz (EVO-161). */
    public record Choice(String id, String label) {}

    /**
     * Élément vu par le joueur : jamais l'article d'un nom de Der/die/das, ni l'ordre d'une phrase. La paire d'une tuile
     * de Paires est servie (l'interface montre la paire trouvée) : le serveur rejoue lui-même le journal des
     * retournements et le temps. Jeux de classement (EVO-158) : cases dans options, kind (type de question) et context
     * (indice : phrase du cours, préposition…), écrits seulement quand ils servent (les autres jeux gardent leur forme).
     * Jeux de grille (EVO-159) : grid, les cases d'un tableau sans leurs réponses (jamais les mots acceptés d'une colonne
     * de Stadt, Land, Fluss). Jeux de lettres (EVO-160) : context (lettres du tirage, mélangées) et goal (mots possibles
     * de Moisson de mots, lettres du plus long mot possible de Mot-fleuve), jamais les mots acceptés. Paires cachées
     * (EVO-147) : la tuile allemande porte son pluriel (plural) et, s'il existe dans le cours, le segment de son du mot
     * (audio, adresse temporaire de Médias) ; écrits seulement quand ils existent.
     */
    public record ItemView(String id, String word, String article, String translation, String translationEn, String lang,
                           String pair, List<Token> tokens, List<Choice> options,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String kind,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String context,
                           @JsonInclude(JsonInclude.Include.NON_NULL) GridGames.Grid grid,
                           @JsonInclude(JsonInclude.Include.NON_NULL) Integer goal,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String plural,
                           @JsonInclude(JsonInclude.Include.NON_NULL) LexiconContent.LexiconAudio audio) {
        ItemView(String id, String word, String article, String translation, String translationEn, String lang, String pair,
                 List<Token> tokens, List<Choice> options, String kind, String context, GridGames.Grid grid, Integer goal) {
            this(id, word, article, translation, translationEn, lang, pair, tokens, options, kind, context, grid, goal, null,
                    null);
        }

        /** Même tuile avec le son du mot (EVO-147 : adresse temporaire reçue de Médias). */
        ItemView withAudio(LexiconContent.LexiconAudio value) {
            return new ItemView(id, word, article, translation, translationEn, lang, pair, tokens, options, kind, context,
                    grid, goal, plural, value);
        }

        ItemView(String id, String word, String article, String translation, String translationEn, String lang, String pair,
                 List<Token> tokens, List<Choice> options, String kind, String context, GridGames.Grid grid) {
            this(id, word, article, translation, translationEn, lang, pair, tokens, options, kind, context, grid, null);
        }

        ItemView(String id, String word, String article, String translation, String translationEn, String lang, String pair,
                 List<Token> tokens, List<Choice> options, String kind, String context) {
            this(id, word, article, translation, translationEn, lang, pair, tokens, options, kind, context, null);
        }

        ItemView(String id, String word, String article, String translation, String translationEn, String lang, String pair,
                 List<Token> tokens) {
            this(id, word, article, translation, translationEn, lang, pair, tokens, null);
        }

        ItemView(String id, String word, String article, String translation, String translationEn, String lang, String pair,
                 List<Token> tokens, List<Choice> options) {
            this(id, word, article, translation, translationEn, lang, pair, tokens, options, null, null);
        }
    }

    /**
     * Réponse reçue à la fin : itemId (carte, nom, tuile retournée), answer (traduction ou carte choisie, mot écrit,
     * article, vrai ou faux), shownCardId (Contre-la-montre : carte dont la traduction était montrée), atMs (instant de
     * la réponse depuis le début de la manche, en ms). EVO-147, Écrire le mot : hint, indice demandé avant la réponse
     * (première lettre et nombre de lettres, 5 points de moins sur le mot) ; absent ou faux sinon.
     */
    public record Answer(String itemId, JsonNode answer, String shownCardId, Long atMs, Boolean hint) {
        Answer(String itemId, JsonNode answer, String shownCardId, Long atMs) {
            this(itemId, answer, shownCardId, atMs, null);
        }

        /** Indice demandé (Écrire le mot). */
        boolean hinted() {
            return Boolean.TRUE.equals(hint);
        }
    }

    /**
     * Correction d'un élément ; expected : la bonne réponse (jamais pour Paires ; Phrase en désordre, EVO-147 : la phrase
     * juste de chaque phrase, réussie ou non, avec la phrase proposée au dernier essai manqué dans given, la règle d'ordre
     * des mots dans note et les points de la phrase). Jeux de grille
     * (EVO-159), champs écrits seulement quand ils servent : given (mot écrit dans une colonne de Stadt, Land, Fluss),
     * note (remarque : article, « presque »), points de l'élément, answers (réponses possibles de la colonne), cells
     * (correction de chaque case d'un tableau).
     */
    public record Detail(String itemId, boolean correct, String expected,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String given,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String note,
                         @JsonInclude(JsonInclude.Include.NON_NULL) Integer points,
                         @JsonInclude(JsonInclude.Include.NON_NULL) List<GridGames.GridWord> answers,
                         @JsonInclude(JsonInclude.Include.NON_NULL) List<GridGames.CellCheck> cells,
                         @JsonInclude(JsonInclude.Include.NON_NULL) List<LetterGames.Proposal> words,
                         @JsonInclude(JsonInclude.Include.NON_NULL) Boolean reportable,
                         @JsonInclude(JsonInclude.Include.NON_NULL) String plural,
                         @JsonInclude(JsonInclude.Include.NON_NULL) Boolean recovered,
                         @JsonInclude(JsonInclude.Include.NON_NULL) LexiconContent.LexiconAudio audio,
                         @JsonInclude(JsonInclude.Include.NON_NULL) Boolean hint) {
        public Detail(String itemId, boolean correct, String expected) {
            this(itemId, correct, expected, null, null, null, null, null, null, null);
        }

        /** Correction sans l'indice d'Écrire le mot (EVO-147). */
        public Detail(String itemId, boolean correct, String expected, String given, String note, Integer points,
                      List<GridGames.GridWord> answers, List<GridGames.CellCheck> cells, List<LetterGames.Proposal> words,
                      Boolean reportable, String plural, Boolean recovered, LexiconContent.LexiconAudio audio) {
            this(itemId, correct, expected, given, note, points, answers, cells, words, reportable, plural, recovered, audio,
                    null);
        }

        /** Correction d'un jeu de grille (EVO-159), sans les champs des jeux de lettres. */
        public Detail(String itemId, boolean correct, String expected, String given, String note, Integer points,
                      List<GridGames.GridWord> answers, List<GridGames.CellCheck> cells) {
            this(itemId, correct, expected, given, note, points, answers, cells, null, null);
        }

        /** Correction d'un jeu de lettres (EVO-160), sans les champs de Der, die, das chrono. */
        public Detail(String itemId, boolean correct, String expected, String given, String note, Integer points,
                      List<GridGames.GridWord> answers, List<GridGames.CellCheck> cells, List<LetterGames.Proposal> words,
                      Boolean reportable) {
            this(itemId, correct, expected, given, note, points, answers, cells, words, reportable, null, null, null);
        }

        /**
         * Nom de Der, die, das chrono (EVO-147) : article (expected), article donné d'une erreur (given), règle du genre
         * d'une erreur (note), pluriel du cours, nom manqué revenu et retrouvé ou non (recovered, null s'il n'est pas
         * revenu).
         */
        static Detail noun(String itemId, boolean correct, String article, String given, String rule, String plural,
                           Boolean recovered) {
            return new Detail(itemId, correct, article, given, rule, null, null, null, null, null, plural, recovered, null);
        }

        /**
         * Carte de Relier les mots ou de Contre-la-montre (EVO-147) : traduction juste d'une erreur (expected), traduction
         * reliée par erreur ou traduction montrée à la réponse fausse (given), pluriel du cours, carte manquée revenue et
         * retrouvée ou non (recovered, Contre-la-montre seul, null si elle n'est pas revenue).
         */
        static Detail card(String itemId, boolean correct, String expected, String given, String plural, Boolean recovered) {
            return new Detail(itemId, correct, expected, given, null, null, null, null, null, null, plural, recovered, null);
        }

        /**
         * Carte d'Écrire le mot ou d'Écoute (EVO-147) : bonne réponse (expected : le mot avec son article ; Écoute : la
         * traduction), réponse donnée quand elle n'était pas exacte (given : mot écrit, traduction choisie ; juste avec
         * given = presque), points de la carte (retour compris ; null : pas jouée), pluriel du cours, carte manquée revenue et retrouvée ou non
         * (recovered, null si elle n'est pas revenue) et indice pris (hint : vrai seulement s'il l'a été).
         */
        static Detail turn(String itemId, boolean correct, String expected, String given, Integer points, String plural,
                           Boolean recovered, boolean hint) {
            return new Detail(itemId, correct, expected, given, null, points, null, null, null, null, plural, recovered, null,
                    hint ? Boolean.TRUE : null);
        }

        /** Même nom avec le son du cours (adresse temporaire reçue de Médias, jamais gardée avec le résultat). */
        Detail withAudio(LexiconContent.LexiconAudio value) {
            return new Detail(itemId, correct, expected, given, note, points, answers, cells, words, reportable, plural,
                    recovered, value, hint);
        }
    }

    /**
     * Résultat recalculé d'une manche ; moves et hints (EVO-147, Paires cachées seulement, null sinon) : coups joués et
     * coups de pouce pris ; bestStreak (EVO-147, Der, die, das chrono, Relier les mots et Contre-la-montre) : plus longue
     * série de bonnes réponses.
     */
    record Outcome(int score, int maxScore, int correct, int total, long durationMs, List<String> flags,
                   List<Detail> details, Integer moves, Integer hints, Integer bestStreak) {
        Outcome(int score, int maxScore, int correct, int total, long durationMs, List<String> flags, List<Detail> details) {
            this(score, maxScore, correct, total, durationMs, flags, details, null, null, null);
        }

        Outcome(int score, int maxScore, int correct, int total, long durationMs, List<String> flags, List<Detail> details,
                Integer moves, Integer hints) {
            this(score, maxScore, correct, total, durationMs, flags, details, moves, hints, null);
        }
    }

    /** Règles servies avec la manche ; questionSeconds : temps par question du quiz d'un défi (EVO-161), sinon null. */
    public record RulesView(int maxScore, int perCorrect, int perWrong, Integer attempts, Integer timeLimitSeconds,
                            Integer questionSeconds) {
        RulesView(int maxScore, int perCorrect, int perWrong, Integer attempts, Integer timeLimitSeconds) {
            this(maxScore, perCorrect, perWrong, attempts, timeLimitSeconds, null);
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Jeux, durées

    static String game(String value) {
        if (value == null || !GAMES.contains(value)) throw HttpError.badRequest("Jeu inconnu.");
        return value;
    }

    static String roundGame(String value) {
        if (MYSTERY.equals(value)) throw HttpError.badRequest("Le mot mystère se joue depuis sa page, une fois par jour.");
        if (value == null || !ROUND_GAMES.contains(value)) throw HttpError.badRequest("Jeu inconnu.");
        return value;
    }

    /**
     * EVO-147 : taille demandée d'une manche de Paires cachées (pairs) : 6 par défaut, 6, 8 ou 10 ; 400 pour une autre
     * valeur ou pour un autre jeu.
     */
    static int memoryPairs(String game, Integer pairs) {
        if (pairs == null) return MEMORY_PAIRS;
        if (!MEMORY.equals(game)) throw HttpError.badRequest("pairs ne sert qu’à Paires cachées.");
        if (!MEMORY_SIZES.contains(pairs)) throw HttpError.badRequest("Paires cachées : 6, 8 ou 10 paires.");
        return pairs;
    }

    /** EVO-147 : 409 d'une taille de Paires cachées que les mots disponibles ne permettent pas. */
    static String memoryLacking(int pairs) {
        return "Pas encore assez de mots différents pour " + pairs + " paires : choisissez moins de paires.";
    }

    static boolean timed(String game) {
        return SPEED.equals(game) || ARTICLES.equals(game);
    }

    /**
     * Jeu corrigé élément par élément au fil de la partie (POST …/answers), dont le bilan se lit dans les essais gardés :
     * Phrase en désordre, quiz d'un défi, jeux de classement. EVO-147 : Der, die, das chrono aussi (chaque article est
     * vérifié sans attendre ; les réponses envoyées à la fin complètent les noms restés sans vérification).
     */
    static boolean checked(String game) {
        return SENTENCE.equals(game) || QUIZ.equals(game) || SortGames.is(game) || GridGames.table(game)
                || LetterGames.is(game) || ARTICLES.equals(game);
    }

    /** Jeu à une réponse par élément parmi des cases (quiz d'un défi, jeux de classement). */
    static boolean choices(String game) {
        return QUIZ.equals(game) || SortGames.is(game);
    }

    /**
     * Limite d'une manche : 60 s pour un jeu chronométré, 120 s pour Stadt, Land, Fluss (EVO-159) et pour Moisson de mots
     * (EVO-160), sinon null.
     */
    static Integer timeLimitSeconds(String game) {
        if (CATEGORIES.equals(game)) return GridGames.CATEGORY_SECONDS;
        if (LETTERS.equals(game)) return LetterGames.HARVEST_SECONDS;
        return timed(game) ? TIMED_SECONDS : null;
    }

    /** Échéance d'une manche : limite du jeu plus 15 s, ou 30 minutes sans chrono. */
    static Instant expiresAt(String game, Instant startedAt) {
        if (CATEGORIES.equals(game)) return startedAt.plusSeconds(GridGames.CATEGORY_SECONDS).plus(GRACE);
        if (LETTERS.equals(game)) return startedAt.plusSeconds(LetterGames.HARVEST_SECONDS).plus(GRACE);
        return timed(game) ? startedAt.plusSeconds(TIMED_SECONDS).plus(GRACE) : startedAt.plus(UNTIMED);
    }

    static RulesView rules(String game, int items) {
        return switch (game) {
            case SPEED, ARTICLES -> new RulesView(10 * items, 10, -5, null, TIMED_SECONDS);
            // EVO-147 : 100 par paire, −10 par coup manqué, puis ramené à six paires : 600 au plus, quelle que soit la taille.
            case MEMORY -> new RulesView(100 * MEMORY_PAIRS, 100, -10, null, null);
            case SENTENCE -> new RulesView(20 * items, 20, 0, SENTENCE_ATTEMPTS, null);
            case TYPING -> new RulesView(10 * items, 10, 0, null, null);
            case MYSTERY -> new RulesView(600, 100, 0, MysteryRules.MAX_TRIES, null);
            case QUIZ -> new RulesView(10 * items, 10, 0, 1, null, QUIZ_SECONDS);
            case GENDERS, PLURALS, CASES, VERBS -> new RulesView(10 * items, 10, SortGames.perWrong(game), 1, null,
                    SortGames.seconds(game));
            // EVO-159 : 10 points par mot accepté, 120 s ; un tableau se corrige une fois (10 points par case juste).
            case CATEGORIES -> new RulesView(10 * items, 10, 0, null, GridGames.CATEGORY_SECONDS);
            case CONJUGATION, DECLENSION -> new RulesView(10 * items, 10, 0, 1, null);
            default -> new RulesView(10 * items, 10, 0, null, null);
        };
    }

    /** Règles d'une manche d'après ses éléments : les tableaux (EVO-159) comptent leurs cases, les autres leurs éléments. */
    static RulesView rules(String game, List<Item> items) {
        if (LetterGames.is(game)) return LetterGames.rules(game, items);
        return rules(game, GridGames.table(game) ? GridGames.inputs(items) : items.size());
    }

    /** Vue du joueur d'un élément. */
    static ItemView view(String game, Item item) {
        return switch (game) {
            // EVO-147 : pluriel de la tuile allemande (montré à la fin) ; le son s'ajoute au service de la manche.
            case MEMORY -> new ItemView(item.id(), item.word(), "de".equals(item.lang()) ? item.article() : null, null,
                    "fr".equals(item.lang()) ? item.translationEn() : null, item.lang(), item.pair(), null, null, null, null,
                    null, null, "de".equals(item.lang()) ? item.plural() : null, null);
            case ARTICLES -> new ItemView(item.id(), item.word(), null, item.translation(), item.translationEn(), null, null, null);
            // EVO-147 : nature du mot (kind : noun, verb…) pour tirer des traductions fausses vraisemblables (Contre-la-montre,
            // Écoute) et savoir qu'un nom prend une majuscule (Écrire le mot).
            case SPEED, LISTENING, TYPING -> new ItemView(item.id(), item.word(), item.article(), item.translation(), item.translationEn(), null,
                    null, null, null, item.partOfSpeech(), null);
            case SENTENCE -> {
                List<Token> tokens = new ArrayList<>();
                List<String> texts = item.tokens() == null ? List.of() : item.tokens();
                for (int index = 0; index < texts.size(); index++) tokens.add(new Token("k" + index, texts.get(index)));
                yield new ItemView(item.id(), item.word(), null, item.translation(), item.translationEn(), null, null,
                        List.copyOf(tokens));
            }
            case MYSTERY -> new ItemView(item.id(), null, null, null, null, null, null, null);
            case QUIZ -> new ItemView(item.id(), item.word(), null, null, null, null, null, null,
                    item.options() == null ? List.of() : item.options());
            // EVO-158 : jamais la bonne case ; l'article d'un nom seulement pour Pluriels (le genre est la question de
            // Genre avancé).
            case GENDERS, PLURALS, CASES, VERBS -> new ItemView(item.id(), item.word(), PLURALS.equals(game) ? item.article() : null,
                    item.translation(), item.translationEn(), null, null, null,
                    item.options() == null ? List.of() : item.options(), item.kind(), item.context());
            case CATEGORIES, CONJUGATION, DECLENSION -> GridGames.view(game, item);
            case LETTERS, LONGEST, ANAGRAMS -> LetterGames.view(game, item);
            default -> new ItemView(item.id(), item.word(), item.article(), item.translation(), item.translationEn(), null,
                    null, null);
        };
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Contrôles communs

    /**
     * Temps retenu : celui déclaré (0 à 1 h), ramené au temps écoulé à l'horloge du serveur plus 2 s (drapeau clock) ;
     * un jeu chronométré ne compte jamais plus de 60 s.
     */
    static long duration(String game, Long declaredMs, long elapsedMs, Set<String> flags) {
        long declared = declaredMs == null ? elapsedMs : declaredMs;
        if (declared < 0 || declared > MAX_DURATION_MS) throw HttpError.badRequest("durationMs : de 0 à 3 600 000.");
        long bound = Math.max(0, elapsedMs) + CLOCK_SLACK_MS;
        long kept = declared;
        if (declared > bound) {
            flags.add(CLOCK);
            kept = bound;
        }
        if (timed(game)) kept = Math.min(kept, TIMED_SECONDS * 1000L);
        if (CATEGORIES.equals(game)) kept = Math.min(kept, GridGames.CATEGORY_SECONDS * 1000L);
        if (LETTERS.equals(game)) kept = Math.min(kept, LetterGames.HARVEST_SECONDS * 1000L);
        return Math.min(kept, MAX_DURATION_MS);
    }

    /**
     * Réponses retenues : élément connu, répondu une fois (la première réponse compte), dans l'ordre du temps ; d'un jeu
     * chronométré, celles d'après 60,5 s sont ignorées (drapeau late) ; un écart de moins de 250 ms entre deux réponses
     * (ou depuis le début) marque la manche too_fast.
     */
    static List<Answer> kept(String game, List<Item> items, List<Answer> answers, Set<String> flags) {
        if (answers == null) return List.of();
        if (answers.size() > MAX_ANSWERS) throw HttpError.badRequest("Trop de réponses pour cette manche.");
        Set<String> known = new HashSet<>();
        items.forEach(item -> known.add(item.id()));
        Set<String> seen = new HashSet<>();
        List<Answer> kept = new ArrayList<>();
        for (Answer answer : answers) {
            if (answer == null || answer.itemId() == null || !known.contains(answer.itemId())) continue;
            if (!seen.add(answer.itemId())) continue;
            long at = answer.atMs() == null ? 0 : answer.atMs();
            if (at < 0) at = 0;
            if (timed(game) && at > TIMED_CUTOFF_MS) {
                flags.add(LATE);
                continue;
            }
            kept.add(new Answer(answer.itemId(), answer.answer(), answer.shownCardId(), at, answer.hint()));
        }
        kept.sort(java.util.Comparator.comparingLong(Answer::atMs));
        tooFast(kept.stream().map(Answer::atMs).toList(), flags);
        return kept;
    }

    /** Écart de moins de 250 ms entre deux instants successifs (le premier depuis le début) : too_fast. */
    static void tooFast(List<Long> instants, Set<String> flags) {
        long previous = 0;
        for (long at : instants) {
            if (at - previous < TOO_FAST_MS) {
                flags.add(TOO_FAST);
                return;
            }
            previous = at;
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Notation

    /** Score recalculé d'une manche terminée (sauf Phrase en désordre et Mot mystère, vérifiés au fil du jeu). */
    static Outcome score(String game, List<Item> items, List<Answer> answers, Long declaredMs, long elapsedMs) {
        Set<String> flags = new LinkedHashSet<>();
        long duration = duration(game, declaredMs, elapsedMs, flags);
        if (MEMORY.equals(game)) return memory(items, answers, duration, flags);
        if (SPEED.equals(game)) return speedOutcome(items, answers, duration, flags);
        // EVO-147 : Écrire le mot et Écoute, une réponse par carte (indice, carte manquée qui revient une fois).
        if (TYPING.equals(game) || LISTENING.equals(game)) return cardOutcome(game, items, answers, duration, flags);
        List<Answer> kept = kept(game, items, answers, flags);
        Map<String, Answer> byItem = new LinkedHashMap<>();
        kept.forEach(answer -> byItem.put(answer.itemId(), answer));
        Map<String, Item> itemsById = new HashMap<>();
        items.forEach(item -> itemsById.put(item.id(), item));
        int score = 0;
        int correct = 0;
        int wrong = 0;
        List<Detail> details = new ArrayList<>();
        for (Item item : items) {
            Answer answer = byItem.get(item.id());
            boolean timed = timed(game);
            if (answer == null) {
                // Un jeu chronométré ne compte que les éléments montrés : ceux qui n'ont pas eu de réponse sont ignorés.
                if (MATCH.equals(game)) details.add(Detail.card(item.id(), false, item.translation(), null, item.plural(), null));
                else if (!timed) details.add(new Detail(item.id(), false, expected(game, item)));
                continue;
            }
            int points;
            boolean right;
            switch (game) {
                case MATCH -> {
                    // EVO-147 : deux cartes de même traduction (filet de sécurité, l'interface ne les met pas ensemble) :
                    // l'une ou l'autre traduction est juste.
                    Item chosen = itemsById.get(text(answer.answer()));
                    right = chosen != null && sameMeaning(item, chosen);
                    points = right ? 10 : 0;
                    if (right) correct++;
                    else wrong++;
                    score += points;
                    details.add(Detail.card(item.id(), right, right ? null : item.translation(),
                            right || chosen == null ? null : chosen.translation(), item.plural(), null));
                    continue;
                }
                case ARTICLES -> {
                    String chosen = text(answer.answer());
                    right = item.article() != null && item.article().equals(chosen == null ? null : chosen.toLowerCase(Locale.ROOT));
                    points = right ? 10 : -5;
                }
                default -> throw HttpError.badRequest("Ce jeu se corrige au fil des réponses.");
            }
            if (right) correct++;
            else wrong++;
            score += points;
            details.add(new Detail(item.id(), right, right ? null : expected(game, item)));
        }
        int total = timed(game) ? correct + wrong : items.size();
        Integer bestStreak = MATCH.equals(game) ? matchStreak(kept, details) : null;
        return new Outcome(Math.max(0, score), rules(game, items.size()).maxScore(), correct, total, duration,
                List.copyOf(flags), List.copyOf(details), null, null, bestStreak);
    }

    /** Relier les mots (EVO-147) : plus longue suite de mots reliés du premier coup, dans l'ordre des réponses. */
    private static int matchStreak(List<Answer> kept, List<Detail> details) {
        Map<String, Boolean> right = new HashMap<>();
        details.forEach(detail -> right.put(detail.itemId(), detail.correct()));
        int streak = 0;
        int best = 0;
        for (Answer answer : kept) {
            streak = Boolean.TRUE.equals(right.get(answer.itemId())) ? streak + 1 : 0;
            best = Math.max(best, streak);
        }
        return best;
    }

    /**
     * Même sens (EVO-147) : même carte, ou même traduction française, ou même traduction anglaise (les deux écrites).
     * Relier les mots et Contre-la-montre ne comptent jamais faux un sens juste montré par une autre carte.
     */
    static boolean sameMeaning(Item item, Item other) {
        if (item.id().equals(other.id())) return true;
        String french = translationKey(item.translation());
        if (!french.isEmpty() && french.equals(translationKey(other.translation()))) return true;
        String english = translationKey(item.translationEn());
        return !english.isEmpty() && english.equals(translationKey(other.translationEn()));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Contre-la-montre (EVO-147)

    /** Points du retour d'une carte manquée retrouvée : ils rendent les 5 points de l'erreur (rien de plus). */
    static final int SPEED_RECOVERED = 5;
    /** Autres réponses données au moins entre une carte manquée et son retour (le retour n'est jamais immédiat). */
    static final int SPEED_RETURN_GAP = 1;

    /**
     * Réponse retenue de Contre-la-montre : carte, instant, carte dont la traduction était montrée, vrai ou faux dit,
     * juste ou non, retour d'une carte manquée (back).
     */
    record SpeedTurn(String itemId, long atMs, String shownId, Boolean said, boolean correct, boolean back) {}

    /**
     * Réponses retenues de Contre-la-montre, dans l'ordre du temps : la première réponse de chaque carte, puis, pour une
     * carte manquée, une seule autre (son retour, joué seul avec les cartes du jour) après au moins une autre réponse
     * ({@link #SPEED_RETURN_GAP}) ; toute autre réponse est ignorée, comme celles d'après 60,5 s (drapeau late). Juste :
     * « vrai » dit d'une traduction de même sens ({@link #sameMeaning}), « faux » sinon ; une carte montrée inconnue ou
     * une réponse qui n'est ni vrai ni faux est fausse.
     */
    static List<SpeedTurn> speedTurns(List<Item> items, List<Answer> answers, Set<String> flags) {
        if (answers == null) return List.of();
        if (answers.size() > MAX_ANSWERS) throw HttpError.badRequest("Trop de réponses pour cette manche.");
        Map<String, Item> byId = new LinkedHashMap<>();
        items.forEach(item -> byId.put(item.id(), item));
        List<Answer> sorted = new ArrayList<>();
        for (Answer answer : answers) {
            if (answer == null || answer.itemId() == null || !byId.containsKey(answer.itemId())) continue;
            long at = Math.max(0, answer.atMs() == null ? 0 : answer.atMs());
            if (at > TIMED_CUTOFF_MS) {
                flags.add(LATE);
                continue;
            }
            sorted.add(new Answer(answer.itemId(), answer.answer(), answer.shownCardId(), at));
        }
        sorted.sort(java.util.Comparator.comparingLong(Answer::atMs));
        Map<String, Integer> firstAt = new HashMap<>();
        Map<String, Integer> answered = new HashMap<>();
        Map<String, Boolean> firstRight = new HashMap<>();
        List<SpeedTurn> turns = new ArrayList<>();
        for (Answer answer : sorted) {
            Item item = byId.get(answer.itemId());
            Item shown = answer.shownCardId() == null ? null : byId.get(answer.shownCardId());
            Boolean said = answer.answer() != null && answer.answer().isBoolean() ? answer.answer().asBoolean() : null;
            boolean right = shown != null && said != null && said == sameMeaning(item, shown);
            String shownId = shown == null ? null : shown.id();
            int count = answered.getOrDefault(item.id(), 0);
            if (count == 0) {
                answered.put(item.id(), 1);
                firstAt.put(item.id(), turns.size());
                firstRight.put(item.id(), right);
                turns.add(new SpeedTurn(item.id(), answer.atMs(), shownId, said, right, false));
                continue;
            }
            boolean back = count == 1 && !firstRight.get(item.id())
                    && turns.size() - firstAt.get(item.id()) - 1 >= SPEED_RETURN_GAP;
            if (!back) continue;
            answered.put(item.id(), 2);
            turns.add(new SpeedTurn(item.id(), answer.atMs(), shownId, said, right, true));
        }
        return List.copyOf(turns);
    }

    /** Points d'une réponse : +10 juste, −5 fausse ; retour d'une carte manquée : +5 si elle est retrouvée, 0 sinon. */
    static int speedPoints(SpeedTurn turn) {
        if (turn.back()) return turn.correct() ? SPEED_RECOVERED : 0;
        return turn.correct() ? 10 : -5;
    }

    /**
     * Bilan de Contre-la-montre (EVO-147), d'après {@link #speedTurns} : +10 par réponse juste, −5 par erreur, +5 pour une
     * carte manquée retrouvée à son retour (l'erreur est effacée, rien de plus), 0 au moins ; 10 points par carte au plus,
     * comme avant. correct et total : cartes justes du premier coup et cartes répondues ; bestStreak : plus longue série de
     * bonnes réponses (retours compris), sans effet sur les points. Correction de chaque carte répondue : traduction juste
     * d'une erreur (expected), traduction montrée à la réponse fausse (given), pluriel du cours et recovered pour une
     * carte revenue.
     */
    static Outcome speedOutcome(List<Item> items, List<Answer> answers, long duration, Set<String> flags) {
        List<SpeedTurn> turns = speedTurns(items, answers, flags);
        tooFast(turns.stream().map(SpeedTurn::atMs).toList(), flags);
        Map<String, Item> byId = new HashMap<>();
        items.forEach(item -> byId.put(item.id(), item));
        int score = 0;
        int streak = 0;
        int best = 0;
        Map<String, SpeedTurn> first = new HashMap<>();
        Map<String, SpeedTurn> back = new HashMap<>();
        for (SpeedTurn turn : turns) {
            score += speedPoints(turn);
            streak = turn.correct() ? streak + 1 : 0;
            best = Math.max(best, streak);
            (turn.back() ? back : first).put(turn.itemId(), turn);
        }
        int correct = 0;
        List<Detail> details = new ArrayList<>();
        for (Item item : items) {
            SpeedTurn answer = first.get(item.id());
            if (answer == null) continue;
            if (answer.correct()) correct++;
            Item shown = answer.shownId() == null ? null : byId.get(answer.shownId());
            SpeedTurn again = back.get(item.id());
            details.add(Detail.card(item.id(), answer.correct(), answer.correct() ? null : item.translation(),
                    answer.correct() || shown == null ? null : shown.translation(), item.plural(),
                    again == null ? null : again.correct()));
        }
        return new Outcome(Math.max(0, score), rules(SPEED, items.size()).maxScore(), correct, first.size(), duration,
                List.copyOf(flags), List.copyOf(details), null, null, best);
    }

    private static String expected(String game, Item item) {
        return switch (game) {
            case MATCH, LISTENING, SPEED -> item.translation();
            case TYPING -> item.article() == null ? item.word() : item.article() + " " + item.word();
            case ARTICLES -> item.article();
            default -> null;
        };
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Der, die, das chrono (EVO-147)

    /** Points du retour d'un nom manqué retrouvé : ils rendent les 5 points de l'erreur (rien de plus). */
    static final int ARTICLES_RECOVERED = 5;
    /** Autres réponses données au moins entre un nom manqué et son retour (le retour n'est pas immédiat). */
    static final int ARTICLES_RETURN_GAP = 2;

    /**
     * Réponse retenue d'une manche de Der, die, das chrono : nom, instant (ms depuis le début), article donné, juste ou
     * non, retour d'un nom manqué (back).
     */
    record ArticleTurn(String itemId, long atMs, String choice, boolean correct, boolean back) {}

    /**
     * Réponses retenues d'une manche de Der, die, das chrono, dans l'ordre du temps : celles vérifiées au fil du jeu
     * ({@code stored.attempts.<itemId>} : { choice, correct, atMs }), puis, pour un nom sans réponse vérifiée (ancienne
     * version de l'application, vérification perdue en route) ou dont le retour n'a pas été vérifié, les réponses envoyées
     * à la fin ({@code sent}). Un nom compte une fois ; manqué, il peut revenir une fois, après au moins deux autres
     * réponses ({@link #ARTICLES_RETURN_GAP}) ; toute autre réponse est ignorée, comme celles d'après 60,5 s (drapeau
     * late).
     */
    static List<ArticleTurn> articleTurns(List<Item> items, JsonNode stored, List<Answer> sent, Set<String> flags) {
        if (sent != null && sent.size() > MAX_ANSWERS) throw HttpError.badRequest("Trop de réponses pour cette manche.");
        Map<String, Item> byId = new LinkedHashMap<>();
        items.forEach(item -> byId.put(item.id(), item));
        record Raw(String itemId, long atMs, String choice, Boolean correct, int order) {}
        Map<String, List<Raw>> checkedByItem = new HashMap<>();
        JsonNode attempts = stored == null ? null : stored.path("attempts");
        int order = 0;
        if (attempts != null && attempts.isObject()) {
            for (Item item : items) {
                JsonNode list = attempts.path(item.id());
                if (!list.isArray()) continue;
                List<Raw> kept = new ArrayList<>();
                for (JsonNode attempt : list) {
                    if (kept.size() >= 2) break;
                    String choice = attempt.path("choice").isTextual() ? attempt.path("choice").asText() : null;
                    kept.add(new Raw(item.id(), Math.max(0, attempt.path("atMs").asLong(0)), choice,
                            attempt.path("correct").asBoolean(false), order++));
                }
                if (!kept.isEmpty()) checkedByItem.put(item.id(), kept);
            }
        }
        List<Raw> raws = new ArrayList<>();
        checkedByItem.values().forEach(raws::addAll);
        Map<String, Integer> sentSeen = new HashMap<>();
        for (Answer answer : sent == null ? List.<Answer>of() : sent) {
            if (answer == null || answer.itemId() == null || !byId.containsKey(answer.itemId())) continue;
            long at = Math.max(0, answer.atMs() == null ? 0 : answer.atMs());
            if (at > TIMED_CUTOFF_MS) {
                flags.add(LATE);
                continue;
            }
            List<Raw> checked = checkedByItem.get(answer.itemId());
            int index = sentSeen.merge(answer.itemId(), 1, Integer::sum) - 1;
            // Réponse déjà vérifiée (même rang pour ce nom) : la vérification fait foi.
            if (checked != null && index < checked.size()) continue;
            String text = text(answer.answer());
            raws.add(new Raw(answer.itemId(), at, text == null ? null : text.strip().toLowerCase(Locale.ROOT), null, order++));
        }
        raws.sort(java.util.Comparator.comparingLong(Raw::atMs).thenComparingInt(Raw::order));
        Map<String, Integer> answered = new HashMap<>();
        Map<String, Integer> firstAt = new HashMap<>();
        Map<String, Boolean> firstRight = new HashMap<>();
        List<ArticleTurn> turns = new ArrayList<>();
        for (Raw raw : raws) {
            Item item = byId.get(raw.itemId());
            boolean right = raw.correct() != null ? raw.correct()
                    : item.article() != null && item.article().equals(raw.choice());
            int count = answered.getOrDefault(raw.itemId(), 0);
            if (count == 0) {
                answered.put(raw.itemId(), 1);
                firstAt.put(raw.itemId(), turns.size());
                firstRight.put(raw.itemId(), right);
                turns.add(new ArticleTurn(raw.itemId(), raw.atMs(), raw.choice(), right, false));
                continue;
            }
            boolean back = count == 1 && !firstRight.get(raw.itemId())
                    && turns.size() - firstAt.get(raw.itemId()) - 1 >= ARTICLES_RETURN_GAP;
            if (!back) continue;
            answered.put(raw.itemId(), 2);
            turns.add(new ArticleTurn(raw.itemId(), raw.atMs(), raw.choice(), right, true));
        }
        return List.copyOf(turns);
    }

    /** Points d'une réponse : +10 juste, −5 fausse ; retour d'un nom manqué : +5 s'il est retrouvé, 0 sinon. */
    static int articlePoints(ArticleTurn turn) {
        if (turn.back()) return turn.correct() ? ARTICLES_RECOVERED : 0;
        return turn.correct() ? 10 : -5;
    }

    /**
     * Bilan d'une manche de Der, die, das chrono (EVO-147), d'après {@link #articleTurns} : +10 par nom juste, −5 par
     * erreur, +5 pour un nom manqué retrouvé à son retour (l'erreur est effacée, rien de plus), 0 au moins ; 10 points par
     * nom tiré au plus, comme avant. correct et total : noms justes du premier coup et noms répondus ; bestStreak : plus
     * longue série de bonnes réponses (retours compris), sans effet sur les points. Correction de chaque nom répondu :
     * article (expected), article donné d'une erreur (given), règle de son genre quand il y en a une sûre (note), pluriel
     * du cours, et recovered pour un nom revenu.
     */
    static Outcome articlesOutcome(List<Item> items, JsonNode stored, List<Answer> sent, Long declaredMs, long elapsedMs) {
        Set<String> flags = new LinkedHashSet<>();
        long duration = duration(ARTICLES, declaredMs, elapsedMs, flags);
        List<ArticleTurn> turns = articleTurns(items, stored, sent, flags);
        tooFast(turns.stream().map(ArticleTurn::atMs).toList(), flags);
        int score = 0;
        int streak = 0;
        int best = 0;
        Map<String, ArticleTurn> first = new HashMap<>();
        Map<String, ArticleTurn> back = new HashMap<>();
        for (ArticleTurn turn : turns) {
            score += articlePoints(turn);
            streak = turn.correct() ? streak + 1 : 0;
            best = Math.max(best, streak);
            (turn.back() ? back : first).put(turn.itemId(), turn);
        }
        int correct = 0;
        List<Detail> details = new ArrayList<>();
        for (Item item : items) {
            ArticleTurn answer = first.get(item.id());
            if (answer == null) continue;
            if (answer.correct()) correct++;
            ArticleTurn again = back.get(item.id());
            details.add(Detail.noun(item.id(), answer.correct(), item.article(), answer.correct() ? null : answer.choice(),
                    answer.correct() ? null : item.explanation(), item.plural(), again == null ? null : again.correct()));
        }
        return new Outcome(Math.max(0, score), rules(ARTICLES, items.size()).maxScore(), correct, first.size(), duration,
                List.copyOf(flags), List.copyOf(details), null, null, best);
    }

    /** Réponses retenues d'une manche de Der, die, das chrono, gardées à la fin sous la forme des réponses vérifiées. */
    static ObjectNode articleAnswers(List<ArticleTurn> turns) {
        ObjectNode answers = GameStore.JSON.createObjectNode();
        ObjectNode attempts = answers.putObject("attempts");
        for (ArticleTurn turn : turns) {
            ArrayNode list = attempts.has(turn.itemId()) ? (ArrayNode) attempts.get(turn.itemId()) : attempts.putArray(turn.itemId());
            ObjectNode attempt = list.addObject();
            if (turn.choice() != null) attempt.put("choice", turn.choice());
            attempt.put("correct", turn.correct()).put("atMs", turn.atMs());
        }
        return answers;
    }

    /**
     * Instant d'une réponse vérifiée au fil du jeu : celui de l'appareil (atMs), ramené à l'horloge du serveur (2 s
     * d'avance au plus), sinon celui du serveur.
     */
    static long articleAt(Long declaredMs, long elapsedMs) {
        long elapsed = Math.max(0, elapsedMs);
        if (declaredMs == null) return elapsed;
        return Math.max(0, Math.min(declaredMs, elapsed + CLOCK_SLACK_MS));
    }

    /**
     * Réponse vérifiée possible pour ce nom : 0 pour la première, 1 pour le retour d'un nom manqué (après au moins deux
     * autres réponses vérifiées), -1 sinon (déjà répondu, retour trop tôt ou déjà fait).
     */
    static int articleTry(String itemId, JsonNode attempts) {
        JsonNode list = attempts == null ? null : attempts.path(itemId);
        if (list == null || !list.isArray() || list.isEmpty()) return 0;
        if (list.size() > 1 || list.get(0).path("correct").asBoolean(false)) return -1;
        long missedAt = list.get(0).path("atMs").asLong(0);
        int since = 0;
        var fields = attempts.fields();
        while (fields.hasNext()) {
            var entry = fields.next();
            if (entry.getKey().equals(itemId) || !entry.getValue().isArray()) continue;
            for (JsonNode attempt : entry.getValue()) if (attempt.path("atMs").asLong(0) > missedAt) since++;
        }
        return since >= ARTICLES_RETURN_GAP ? 1 : -1;
    }

    /**
     * Partie de Paires cachées rejouée : paires trouvées (dans l'ordre), coups (vrai : la paire est trouvée), instants
     * des coups et coups de pouce pris (EVO-147).
     */
    record MemoryReplay(Set<String> found, List<Boolean> moves, List<Long> moveTimes, int hints) {
        /** Paires trouvées d'affilée à la fin du journal. */
        int foundStreak() {
            int streak = 0;
            for (int index = moves.size() - 1; index >= 0 && moves.get(index); index--) streak++;
            return streak;
        }
    }

    /**
     * Paires rejouées : les retournements forment des coups de deux tuiles distinctes encore cachées (un retournement
     * invalide est ignoré) ; un coup qui réunit les deux tuiles d'une paire la trouve. EVO-147 : un retournement « hint »
     * est un coup de pouce, offert après trois coups manqués d'affilée (depuis la dernière paire trouvée ou le dernier coup
     * de pouce) tant qu'il reste une paire ; ailleurs il est ignoré. Il ne compte pas comme un coup et laisse la carte
     * déjà retournée ouverte.
     */
    static MemoryReplay memoryReplay(List<Item> tiles, List<Answer> flips) {
        Map<String, Item> byId = new HashMap<>();
        tiles.forEach(tile -> byId.put(tile.id(), tile));
        long allPairs = tiles.stream().map(Item::pair).distinct().count();
        Set<String> found = new LinkedHashSet<>();
        Set<String> matched = new HashSet<>();
        List<Boolean> moves = new ArrayList<>();
        List<Long> moveTimes = new ArrayList<>();
        int hints = 0;
        int missed = 0;
        String first = null;
        int count = 0;
        for (Answer flip : flips == null ? List.<Answer>of() : flips) {
            if (++count > MAX_ANSWERS) throw HttpError.badRequest("Trop de réponses pour cette manche.");
            if (flip == null || flip.itemId() == null) continue;
            if (MEMORY_HINT.equals(flip.itemId())) {
                if (missed >= MEMORY_HINT_AFTER && found.size() < allPairs) {
                    hints++;
                    missed = 0;
                }
                continue;
            }
            Item tile = byId.get(flip.itemId());
            if (tile == null || matched.contains(tile.id())) continue;
            if (first == null) {
                first = tile.id();
                continue;
            }
            if (first.equals(tile.id())) continue;
            moveTimes.add(flip.atMs() == null ? 0 : Math.max(0, flip.atMs()));
            Item other = byId.get(first);
            boolean pair = other.pair() != null && other.pair().equals(tile.pair());
            if (pair) {
                matched.add(other.id());
                matched.add(tile.id());
                found.add(tile.pair());
            }
            moves.add(pair);
            missed = pair ? 0 : missed + 1;
            first = null;
        }
        return new MemoryReplay(found, List.copyOf(moves), List.copyOf(moveTimes), hints);
    }

    /**
     * Score de Paires cachées : {@code max(0, 100·paires − 10·(coups − paires) − 20·coups de pouce − ⌊s/2⌋)}, ramené à six
     * paires (× 6 / paires du plateau, arrondi vers le bas) : 600 au plus pour 6, 8 ou 10 paires, records et classements
     * comparables (EVO-147). Six paires : le barème d'avant, inchangé.
     */
    static int memoryScore(int pairs, int found, int moves, int hints, long durationMs) {
        long raw = Math.max(0L, 100L * found - 10L * (moves - found) - (long) MEMORY_HINT_COST * hints - durationMs / 2000);
        return pairs <= 0 ? 0 : (int) (raw * MEMORY_PAIRS / pairs);
    }

    /**
     * Paires rejouées ({@link #memoryReplay}) et notées ({@link #memoryScore}). Trop rapide : moins de 250 ms entre deux
     * coups.
     */
    static Outcome memory(List<Item> tiles, List<Answer> flips, long durationMs, Set<String> flags) {
        MemoryReplay replay = memoryReplay(tiles, flips);
        List<Long> moveTimes = new ArrayList<>(replay.moveTimes());
        moveTimes.sort(Long::compare);
        tooFast(moveTimes, flags);
        Set<String> allPairs = new LinkedHashSet<>();
        tiles.forEach(tile -> allPairs.add(tile.pair()));
        int found = replay.found().size();
        int moves = replay.moves().size();
        int score = memoryScore(allPairs.size(), found, moves, replay.hints(), durationMs);
        List<Detail> details = allPairs.stream().map(pair -> new Detail(pair, replay.found().contains(pair), null)).toList();
        return new Outcome(score, 100 * MEMORY_PAIRS, found, allPairs.size(), durationMs, List.copyOf(flags), details, moves,
                replay.hints());
    }

    /**
     * Bilan de Phrase en désordre d'après les essais vérifiés au fil du jeu ({@code answers.attempts.<itemId>} : liste
     * de { correct, atMs, order }) : 20 points au premier essai juste, 10 au second, 5 de moins avec l'indice
     * ({@code answers.hints.<itemId>}, EVO-147) ; trop rapide : moins de 250 ms entre deux vérifications. EVO-147 : la
     * correction de chaque phrase donne la phrase juste (expected, réussie ou non), la phrase proposée au dernier essai
     * manqué (given, d'après l'ordre gardé ; absente pour une manche d'avant), la règle d'ordre des mots quand elle est sûre
     * (note) et les points de la phrase.
     */
    static Outcome sentenceOutcome(List<Item> items, JsonNode answers, Long declaredMs, long elapsedMs) {
        Set<String> flags = new LinkedHashSet<>();
        long duration = duration(SENTENCE, declaredMs, elapsedMs, flags);
        JsonNode attempts = answers == null ? null : answers.path("attempts");
        List<Long> instants = new ArrayList<>();
        int score = 0;
        int solved = 0;
        List<Detail> details = new ArrayList<>();
        for (Item item : items) {
            JsonNode list = attempts == null ? null : attempts.path(item.id());
            int used = 0;
            boolean right = false;
            String given = null;
            if (list != null && list.isArray()) {
                for (JsonNode attempt : list) {
                    used++;
                    instants.add(Math.max(0, attempt.path("atMs").asLong(0)));
                    if (attempt.path("correct").asBoolean(false)) {
                        right = true;
                        break;
                    }
                    String text = sentenceText(item, attempt.path("order"));
                    if (text != null) given = text;
                }
            }
            int points = sentencePoints(used, right, sentenceHinted(answers, item.id()));
            score += points;
            if (right) solved++;
            details.add(new Detail(item.id(), right, item.sentence(), given, emptyToNull(item.explanation()), points, null, null));
        }
        instants.sort(Long::compare);
        tooFast(instants, flags);
        return new Outcome(score, 20 * items.size(), solved, items.size(), duration, List.copyOf(flags), List.copyOf(details));
    }

    /** Indice pris pour une phrase ({@code answers.hints.<itemId>}, EVO-147). */
    static boolean sentenceHinted(JsonNode answers, String itemId) {
        return answers != null && answers.path("hints").path(itemId).isObject();
    }

    /** Phrase écrite par l'élève d'après l'ordre gardé d'un essai (identifiants des morceaux), null sans ordre lisible. */
    static String sentenceText(Item item, JsonNode order) {
        List<String> tokens = item.tokens() == null ? List.of() : item.tokens();
        if (order == null || !order.isArray() || order.isEmpty()) return null;
        List<String> texts = new ArrayList<>();
        for (JsonNode id : order) {
            int index = tokenIndex(id.asText(null), tokens.size());
            if (index < 0) return null;
            texts.add(tokens.get(index));
        }
        return normalizeSentence(String.join(" ", texts));
    }

    private static String emptyToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    /**
     * Bilan du quiz d'un défi (EVO-161) d'après les réponses vérifiées au fil du jeu ({@code answers.attempts.<itemId>} :
     * une réponse { correct, atMs }) : 10 points par bonne réponse ; trop rapide : moins de 250 ms entre deux réponses ;
     * la correction d'une question manquée donne la bonne réponse.
     */
    static Outcome quizOutcome(List<Item> items, JsonNode answers, Long declaredMs, long elapsedMs) {
        return choiceOutcome(QUIZ, items, answers, declaredMs, elapsedMs);
    }

    /**
     * Bilan d'un jeu à une réponse par élément (quiz d'un défi, jeux de classement d'EVO-158), d'après les réponses
     * vérifiées au fil du jeu ({@code answers.attempts.<itemId>} : une réponse { correct, atMs }) : 10 points par bonne
     * réponse, l'erreur au barème du jeu (Genre avancé : −5 ; un élément sans réponse ne retire rien), 0 au moins ; trop
     * rapide : moins de 250 ms entre deux réponses. La correction d'un élément manqué donne la bonne réponse (jeux de
     * classement : la forme juste, avec la bonne case pour les pluriels et les verbes, SortGames.expected).
     */
    static Outcome choiceOutcome(String game, List<Item> items, JsonNode answers, Long declaredMs, long elapsedMs) {
        Set<String> flags = new LinkedHashSet<>();
        long duration = duration(game, declaredMs, elapsedMs, flags);
        JsonNode attempts = answers == null ? null : answers.path("attempts");
        int perWrong = rules(game, items.size()).perWrong();
        List<Long> instants = new ArrayList<>();
        int correct = 0;
        int wrong = 0;
        List<Detail> details = new ArrayList<>();
        for (Item item : items) {
            JsonNode list = attempts == null ? null : attempts.path(item.id());
            boolean right = false;
            if (list != null && list.isArray() && !list.isEmpty()) {
                JsonNode first = list.get(0);
                instants.add(Math.max(0, first.path("atMs").asLong(0)));
                right = first.path("correct").asBoolean(false);
                if (!right) wrong++;
            }
            if (right) correct++;
            details.add(new Detail(item.id(), right, right ? null : SortGames.is(game) ? SortGames.expected(game, item) : quizExpected(item)));
        }
        instants.sort(Long::compare);
        tooFast(instants, flags);
        int score = Math.max(0, 10 * correct + perWrong * wrong);
        return new Outcome(score, 10 * items.size(), correct, items.size(), duration, List.copyOf(flags),
                List.copyOf(details));
    }

    /** Bonne réponse d'une question (libellés des bonnes réponses), pour la correction. */
    static String quizExpected(Item item) {
        if (item.options() == null || item.correctIds() == null) return null;
        List<String> labels = item.options().stream().filter(option -> item.correctIds().contains(option.id()))
                .map(Choice::label).toList();
        return labels.isEmpty() ? null : String.join(" · ", labels);
    }

    /** Réponse juste à une question : l'une des bonnes réponses (une réponse absente, temps écoulé, est fausse). */
    static boolean quizCorrect(Item item, String choice) {
        return choice != null && item.correctIds() != null && item.correctIds().contains(choice);
    }

    /** Points d'une phrase : 20 au premier essai juste, 10 au second, 0 sinon. */
    static int sentencePoints(int attemptsUsed, boolean solved) {
        return sentencePoints(attemptsUsed, solved, false);
    }

    /** Points d'une phrase, l'indice pris (EVO-147) en retirant 5 : 15 au premier essai, 5 au second, 0 sinon. */
    static int sentencePoints(int attemptsUsed, boolean solved, boolean hinted) {
        if (!solved) return 0;
        return Math.max(0, (attemptsUsed <= 1 ? 20 : 10) - (hinted ? SENTENCE_HINT_COST : 0));
    }

    /**
     * EVO-147 : place juste ou non de chaque mot d'un essai manqué (même texte que le mot attendu à cette place : deux
     * mots identiques s'échangent) ; null si la phrase ne se refait pas avec ses morceaux.
     */
    static List<Boolean> sentencePlaced(Item item, List<String> order) {
        List<String> tokens = item.tokens() == null ? List.of() : item.tokens();
        List<Integer> expected = SentenceOrder.order(tokens, item.sentence());
        if (expected == null || order == null) return null;
        List<Boolean> placed = new ArrayList<>();
        for (int position = 0; position < order.size(); position++) {
            int index = tokenIndex(order.get(position), tokens.size());
            placed.add(index >= 0 && position < expected.size()
                    && normalizeSentence(tokens.get(index)).equals(normalizeSentence(tokens.get(expected.get(position)))));
        }
        return List.copyOf(placed);
    }

    /**
     * Indice de Phrase en désordre (EVO-147) : position, nombre de mots justes au début de l'ordre en cours (0 à la
     * longueur de la phrase) ; tokenId, un morceau qui va à cette place (null si toute la phrase est déjà juste).
     */
    public record SentenceHint(int position, String tokenId) {}

    /**
     * Mot suivant d'un ordre en cours (mots déjà placés, chacun une fois ; 400 sinon) : les mots justes du début gardés,
     * le morceau attendu juste après (un morceau qui n'est pas encore placé d'abord, parmi ceux du même texte).
     */
    static SentenceHint sentenceHint(Item item, List<String> order) {
        List<String> tokens = item.tokens() == null ? List.of() : item.tokens();
        List<String> placed = order == null ? List.of() : order;
        if (placed.size() > tokens.size() || new HashSet<>(placed).size() != placed.size()) {
            throw HttpError.badRequest("Indiquez les mots déjà placés (order), chacun une fois.");
        }
        List<Integer> indices = new ArrayList<>();
        for (String id : placed) {
            int index = tokenIndex(id, tokens.size());
            if (index < 0) throw HttpError.badRequest("Indiquez les mots déjà placés (order), chacun une fois.");
            indices.add(index);
        }
        List<Integer> expected = SentenceOrder.order(tokens, item.sentence());
        if (expected == null) throw HttpError.conflict("Pas d’indice pour cette phrase.");
        int position = 0;
        while (position < indices.size() && normalizeSentence(tokens.get(indices.get(position)))
                .equals(normalizeSentence(tokens.get(expected.get(position))))) {
            position++;
        }
        if (position >= tokens.size()) return new SentenceHint(position, null);
        String wanted = normalizeSentence(tokens.get(expected.get(position)));
        Set<Integer> kept = new HashSet<>(indices.subList(0, position));
        Integer chosen = null;
        for (int index = 0; index < tokens.size(); index++) {
            if (kept.contains(index) || !normalizeSentence(tokens.get(index)).equals(wanted)) continue;
            if (!indices.contains(index)) {
                chosen = index;
                break;
            }
            if (chosen == null) chosen = index;
        }
        return new SentenceHint(position, "k" + chosen);
    }

    /**
     * Phrase remise en ordre : order donne chaque morceau une fois (400 sinon) ; juste si les morceaux remis bout à
     * bout redonnent la phrase (deux mots identiques peuvent s'échanger).
     */
    static boolean sentenceCorrect(Item item, List<String> order) {
        List<String> tokens = item.tokens() == null ? List.of() : item.tokens();
        if (order == null || order.size() != tokens.size() || new HashSet<>(order).size() != order.size()) {
            throw HttpError.badRequest("Placez tous les mots de la phrase, chacun une fois.");
        }
        List<String> texts = new ArrayList<>();
        for (String id : order) {
            int index = tokenIndex(id, tokens.size());
            if (index < 0) throw HttpError.badRequest("Placez tous les mots de la phrase, chacun une fois.");
            texts.add(tokens.get(index));
        }
        return normalizeSentence(String.join(" ", texts)).equals(normalizeSentence(item.sentence()));
    }

    private static int tokenIndex(String id, int size) {
        if (id == null || !id.matches("k\\d{1,2}")) return -1;
        int index = Integer.parseInt(id.substring(1));
        return index < size ? index : -1;
    }

    static String normalizeSentence(String value) {
        return value == null ? "" : SPACES.matcher(Normalizer.normalize(value, Normalizer.Form.NFC).strip()).replaceAll(" ");
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Contenus

    /** Phrase utilisable : 4 à 10 mots, 160 caractères au plus. */
    static List<String> sentenceWords(String example) {
        if (example == null) return List.of();
        String clean = normalizeSentence(example);
        if (clean.isEmpty() || clean.length() > 160) return List.of();
        List<String> words = List.of(clean.split(" "));
        return words.size() >= SENTENCE_MIN_WORDS && words.size() <= SENTENCE_MAX_WORDS ? words : List.of();
    }

    /** Morceaux mélangés de façon reproductible, jamais dans l'ordre de la phrase. */
    static List<String> shuffledTokens(List<String> words, Random random) {
        List<String> tokens = new ArrayList<>(words);
        for (int attempt = 0; attempt < 5 && tokens.equals(words); attempt++) Collections.shuffle(tokens, random);
        if (tokens.equals(words)) Collections.rotate(tokens, 1);
        return List.copyOf(tokens);
    }

    /** Traduction ramenée à une forme comparable (minuscules, espaces réduits). */
    static String translationKey(String value) {
        if (value == null) return "";
        return SPACES.matcher(Normalizer.normalize(value, Normalizer.Form.NFC).strip().toLowerCase(Locale.FRENCH)).replaceAll(" ");
    }

    static String wordKey(String article, String word) {
        String head = article == null ? word : article + " " + word;
        return head == null ? "" : Normalizer.normalize(head, Normalizer.Form.NFC).strip().toLowerCase(Locale.GERMAN);
    }

    static boolean isArticle(String value) {
        return value != null && ARTICLE_WORDS.contains(value);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Écrire le mot : tolérance partagée avec l'interface (card-games.ts, contracts/typing-tolerance.json)

    enum Verdict { EXACT, CLOSE, WRONG, SKIPPED }

    /** Apostrophes typographiques et accents seuls ramenés à l'apostrophe droite du clavier (EVO-147). */
    private static final Pattern APOSTROPHES = Pattern.compile("[’‘ʼ`´]");
    /** Pronom d'un verbe réfléchi en tête du mot attendu (« sich anmelden »). */
    private static final Pattern REFLEXIVE = Pattern.compile("(?i)^sich\\s+");

    /** Réponse comparable : NFC, apostrophes droites, ponctuation finale retirée, espaces réduits. */
    static String clean(String value) {
        String normalized = Normalizer.normalize(value == null ? "" : value, Normalizer.Form.NFC);
        normalized = APOSTROPHES.matcher(normalized).replaceAll("'");
        normalized = TRAILING.matcher(normalized.strip()).replaceAll("");
        return SPACES.matcher(normalized).replaceAll(" ").strip();
    }

    private static String fold(String value) {
        return value.toLowerCase(Locale.GERMAN).replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss");
    }

    /** Sans tréma (EVO-147) : ä, ö, ü écrits a, o, u, ß écrit ss ; minuscules. */
    private static String bare(String value) {
        return value.toLowerCase(Locale.GERMAN).replace("ä", "a").replace("ö", "o").replace("ü", "u").replace("ß", "ss");
    }

    /** Distance d'édition (insertion, suppression, substitution, inversion de deux lettres voisines). */
    static int editDistance(String a, String b) {
        int[][] rows = new int[a.length() + 1][b.length() + 1];
        for (int i = 0; i <= a.length(); i++) rows[i][0] = i;
        for (int j = 0; j <= b.length(); j++) rows[0][j] = j;
        for (int i = 1; i <= a.length(); i++) {
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                rows[i][j] = Math.min(Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1), rows[i - 1][j - 1] + cost);
                if (i > 1 && j > 1 && a.charAt(i - 1) == b.charAt(j - 2) && a.charAt(i - 2) == b.charAt(j - 1)) {
                    rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
                }
            }
        }
        return rows[a.length()][b.length()];
    }

    /**
     * Une forme attendue : exacte ; presque pour la majuscule d'un nom, ä ö ü ß écrits ae oe ue ss ou sans tréma (EVO-147,
     * quelle que soit la longueur du mot), une faute de frappe (une lettre dès 4 lettres, deux dès 9) ; fausse sinon.
     */
    private static Verdict matchOne(String typed, String target, boolean caseMatters) {
        if (typed.equals(target)) return Verdict.EXACT;
        if (typed.toLowerCase(Locale.GERMAN).equals(target.toLowerCase(Locale.GERMAN))) return caseMatters ? Verdict.CLOSE : Verdict.EXACT;
        if (fold(typed).equals(fold(target)) || bare(typed).equals(bare(target))) return Verdict.CLOSE;
        int allowed = target.length() >= 9 ? 2 : target.length() >= 4 ? 1 : 0;
        return allowed > 0 && editDistance(fold(typed), fold(target)) <= allowed ? Verdict.CLOSE : Verdict.WRONG;
    }

    /**
     * Mot écrit comparé à chaque forme attendue (« Tschüss / Tschüs ») ; EVO-147 : un verbe réfléchi écrit sans « sich »
     * (« anmelden » pour « sich anmelden ») est presque juste.
     */
    private static Verdict matchWord(String typed, String expected, boolean caseMatters) {
        Verdict best = Verdict.WRONG;
        for (String part : (expected == null ? "" : expected).split("\\s*/\\s*")) {
            String target = clean(part);
            if (target.isEmpty()) continue;
            Verdict verdict = matchOne(typed, target, caseMatters);
            if (verdict == Verdict.EXACT) return verdict;
            if (verdict == Verdict.CLOSE) best = Verdict.CLOSE;
            String bareVerb = REFLEXIVE.matcher(target).replaceFirst("");
            if (!bareVerb.equals(target) && !bareVerb.isEmpty() && !REFLEXIVE.matcher(typed).find()
                    && matchOne(typed, bareVerb, caseMatters) != Verdict.WRONG) {
                best = Verdict.CLOSE;
            }
        }
        return best;
    }

    /**
     * Mot écrit : vide, skipped ; nom sans son article ou avec un article faux : wrong sur la face « genre », close
     * sinon ; majuscule d'un nom, ä ö ü ß écrits ae oe ue ss ou sans tréma, faute de frappe (une lettre dès 4 lettres,
     * deux dès 9), « sich » oublié d'un verbe réfléchi : close. Apostrophes typographiques et droites se valent.
     */
    static Verdict typed(String word, String article, String partOfSpeech, String facet, String input) {
        String typed = clean(input);
        if (typed.isEmpty()) return Verdict.SKIPPED;
        boolean noun = article != null || "noun".equals(partOfSpeech);
        String given = null;
        String rest = typed;
        String first = typed.split(" ")[0].toLowerCase(Locale.GERMAN);
        if (article != null && ARTICLE_WORDS.contains(first) && typed.contains(" ")) {
            given = first;
            rest = typed.substring(typed.indexOf(' ') + 1).strip();
        }
        Verdict match = matchWord(rest, word, noun);
        if (match == Verdict.WRONG) return Verdict.WRONG;
        boolean gender = "gender".equals(facet);
        if (article != null && (given == null || !given.equals(article))) return gender ? Verdict.WRONG : Verdict.CLOSE;
        return match;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Écrire le mot et Écoute (EVO-147) : une réponse par carte, indice, carte manquée qui revient

    /** Points d'une carte juste du premier coup (Écrire le mot exact, Écoute juste) : 10, comme avant EVO-147. */
    static final int CARD_POINTS = 10;
    /** Indice d'Écrire le mot (première lettre et nombre de lettres) : 5 points de moins sur le mot, 0 au moins. */
    static final int TYPING_HINT_COST = 5;
    /** Points d'une carte manquée retrouvée à son retour (partie seule) : la carte ne dépasse jamais ses 10 points. */
    static final int CARD_RECOVERED = 5;

    /**
     * Réponse retenue d'Écrire le mot ou d'Écoute : carte, instant, réponse donnée (mot écrit, traduction choisie), indice
     * pris, verdict d'Écrire le mot (null pour Écoute), juste ou non, points, retour d'une carte manquée (back).
     */
    record CardTurn(String itemId, long atMs, String given, boolean hint, Verdict verdict, boolean correct, int points,
                    boolean back) {}

    /**
     * Écoute : la traduction choisie est celle de la carte (française ou anglaise, casse et espaces ignorés) ou celle d'une
     * autre carte de même sens ({@link #sameMeaning} : un sens juste n'est jamais compté faux).
     */
    static boolean heard(Item item, String chosen, List<Item> items) {
        String key = translationKey(chosen);
        if (key.isEmpty()) return false;
        if (key.equals(translationKey(item.translation())) || key.equals(translationKey(item.translationEn()))) return true;
        for (Item other : items) {
            if (other == item || !sameMeaning(item, other)) continue;
            if (key.equals(translationKey(other.translation())) || key.equals(translationKey(other.translationEn()))) return true;
        }
        return false;
    }

    /**
     * Écoute : traduction choisie telle que le cours l'écrit (apostrophes typographiques, ponctuation finale), celle de la
     * carte de la manche qu'elle désigne ; nettoyée seulement si elle ne désigne aucune carte.
     */
    static String chosenText(String chosen, List<Item> items) {
        String key = translationKey(chosen);
        for (Item other : items) {
            if (!key.isEmpty() && key.equals(translationKey(other.translation()))) return other.translation();
            if (!key.isEmpty() && key.equals(translationKey(other.translationEn()))) return other.translationEn();
        }
        return clean(chosen);
    }

    /**
     * Réponses retenues d'Écrire le mot ou d'Écoute, dans l'ordre du temps : la première réponse de chaque carte, puis,
     * pour une carte manquée, une seule autre (son retour en fin de partie, joué seul avec les cartes du jour) après au
     * moins une autre réponse ; toute autre réponse est ignorée. Écrire le mot : 10 points exact, 5 presque, 5 de moins
     * avec l'indice (0 au moins) ; Écoute : 10 points juste. Retour retrouvé : 5 points (moins l'indice, 0 au moins), 0
     * sinon. Un écart de moins de 250 ms entre deux réponses marque la manche too_fast.
     */
    static List<CardTurn> cardTurns(String game, List<Item> items, List<Answer> answers, Set<String> flags) {
        if (answers == null) return List.of();
        if (answers.size() > MAX_ANSWERS) throw HttpError.badRequest("Trop de réponses pour cette manche.");
        Map<String, Item> byId = new LinkedHashMap<>();
        items.forEach(item -> byId.put(item.id(), item));
        List<Answer> sorted = new ArrayList<>();
        for (Answer answer : answers) {
            if (answer == null || answer.itemId() == null || !byId.containsKey(answer.itemId())) continue;
            long at = Math.max(0, answer.atMs() == null ? 0 : answer.atMs());
            sorted.add(new Answer(answer.itemId(), answer.answer(), answer.shownCardId(), at, answer.hint()));
        }
        sorted.sort(java.util.Comparator.comparingLong(Answer::atMs));
        Map<String, Integer> firstAt = new HashMap<>();
        Map<String, Integer> answered = new HashMap<>();
        Map<String, Boolean> firstRight = new HashMap<>();
        List<CardTurn> turns = new ArrayList<>();
        boolean typing = TYPING.equals(game);
        for (Answer answer : sorted) {
            Item item = byId.get(answer.itemId());
            String given = text(answer.answer());
            boolean hint = typing && answer.hinted();
            Verdict verdict = typing ? typed(item.word(), item.article(), item.partOfSpeech(), item.facet(), given) : null;
            boolean right = typing ? verdict == Verdict.EXACT || verdict == Verdict.CLOSE : given != null && heard(item, given, items);
            int count = answered.getOrDefault(item.id(), 0);
            if (count == 0) {
                answered.put(item.id(), 1);
                firstAt.put(item.id(), turns.size());
                firstRight.put(item.id(), right);
                int base = typing ? (verdict == Verdict.EXACT ? CARD_POINTS : verdict == Verdict.CLOSE ? CARD_POINTS / 2 : 0)
                        : right ? CARD_POINTS : 0;
                turns.add(new CardTurn(item.id(), answer.atMs(), given, hint, verdict, right,
                        Math.max(0, base - (hint ? TYPING_HINT_COST : 0)), false));
                continue;
            }
            boolean back = count == 1 && !firstRight.get(item.id())
                    && turns.size() - firstAt.get(item.id()) - 1 >= SPEED_RETURN_GAP;
            if (!back) continue;
            answered.put(item.id(), 2);
            turns.add(new CardTurn(item.id(), answer.atMs(), given, hint, verdict, right,
                    right ? Math.max(0, CARD_RECOVERED - (hint ? TYPING_HINT_COST : 0)) : 0, true));
        }
        tooFast(turns.stream().map(CardTurn::atMs).toList(), flags);
        return List.copyOf(turns);
    }

    /**
     * Bilan d'Écrire le mot ou d'Écoute (EVO-147), d'après {@link #cardTurns} : points de chaque réponse (10 par carte au
     * plus, comme avant : records et classements comparables), correct = cartes justes (ou presque) du premier coup, total
     * = cartes de la manche, meilleure série (retours compris). Correction de chaque carte : bonne réponse, réponse donnée
     * quand elle n'était pas exacte (mot écrit, traduction choisie : juste avec une réponse donnée = presque), points,
     * pluriel, retour retrouvé ou non, indice.
     */
    static Outcome cardOutcome(String game, List<Item> items, List<Answer> answers, long duration, Set<String> flags) {
        List<CardTurn> turns = cardTurns(game, items, answers, flags);
        boolean typing = TYPING.equals(game);
        Map<String, CardTurn> first = new HashMap<>();
        Map<String, CardTurn> back = new HashMap<>();
        int score = 0;
        int streak = 0;
        int best = 0;
        for (CardTurn turn : turns) {
            score += turn.points();
            streak = turn.correct() ? streak + 1 : 0;
            best = Math.max(best, streak);
            (turn.back() ? back : first).put(turn.itemId(), turn);
        }
        int correct = 0;
        List<Detail> details = new ArrayList<>();
        for (Item item : items) {
            CardTurn turn = first.get(item.id());
            if (turn == null) {
                // Carte pas jouée (partie arrêtée avant) : fausse, sans points (null : la liste de la fin ne la montre pas).
                details.add(Detail.turn(item.id(), false, expected(game, item), null, null, item.plural(), null, false));
                continue;
            }
            if (turn.correct()) correct++;
            CardTurn again = back.get(item.id());
            boolean exact = typing ? turn.verdict() == Verdict.EXACT : turn.correct();
            String given = exact || turn.given() == null || clean(turn.given()).isEmpty() ? null
                    : typing ? clean(turn.given()) : chosenText(turn.given(), items);
            details.add(Detail.turn(item.id(), turn.correct(), expected(game, item), given,
                    turn.points() + (again == null ? 0 : again.points()), item.plural(),
                    again == null ? null : again.correct(), turn.hint()));
        }
        return new Outcome(Math.max(0, score), rules(game, items.size()).maxScore(), correct, items.size(), duration,
                List.copyOf(flags), List.copyOf(details), null, null, best);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Périodes, records

    /** Début de la période d'un instant (jours de Paris) : semaine du lundi, jour, ou depuis toujours. */
    static LocalDate periodStart(String period, Instant now) {
        LocalDate day = CardRules.day(now);
        return switch (period) {
            case "week" -> day.with(DayOfWeek.MONDAY);
            case "day" -> day;
            default -> ALL_TIME;
        };
    }

    static String period(String value) {
        if (value == null || value.isBlank()) return "week";
        if (!PERIODS.contains(value)) throw HttpError.badRequest("Période inconnue : week, all ou day.");
        return value;
    }

    /** Un nouveau résultat bat le record : meilleur score, ou même score en moins de temps. */
    static boolean beats(int score, long durationMs, Integer bestScore, Long bestDurationMs) {
        if (bestScore == null) return true;
        if (score != bestScore) return score > bestScore;
        return bestDurationMs == null || durationMs < bestDurationMs;
    }

    private static String text(JsonNode node) {
        if (node == null || node.isNull()) return null;
        if (!node.isTextual()) return null;
        String value = node.asText();
        return value.length() > MAX_TEXT ? value.substring(0, MAX_TEXT) : value;
    }
}
