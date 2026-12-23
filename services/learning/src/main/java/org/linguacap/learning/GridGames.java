package org.linguacap.learning;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.regex.Pattern;
import org.linguacap.common.Cefr;
import org.linguacap.common.HttpError;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameRules.ItemView;

/**
 * Jeux de grille (EVO-159), sans base : testés unitairement. Tout vient des cours LinguaKlar publiés (réservoir des jeux,
 * {@link GamePools}) et, pour les tableaux, des systèmes fermés de la grammaire (articles, pronoms, terminaisons).
 * <ul>
 *   <li>{@link #CATEGORIES} (Stadt, Land, Fluss, {@link StadtLandFluss}) : une lettre, un mot par colonne (thèmes des
 *   cours, {@link GridCategories}), 120 s ; réponses envoyées à la fin, 10 points par mot accepté ; en direct, barème
 *   classique entre les joueurs (20 seul, 10 mot différent, 5 mot partagé) ;</li>
 *   <li>{@link #CONJUGATION} (Conjugaison, {@link GridConjugation}) : présent, parfait, prétérit et formes principales,
 *   selon le niveau, avec les seules formes données par les cours ou celles d'un verbe faible régulier construites par
 *   la règle ;</li>
 *   <li>{@link #DECLENSION} (Déclinaison, {@link GridDeclension}) : articles, kein, possessifs, pronoms personnels et
 *   terminaisons des adjectifs, cas du niveau.</li>
 * </ul>
 * Les tableaux se corrigent un par un (POST …/answers, une seule fois) : chaque case reçoit la forme juste et une règle
 * courte ; 10 points par case juste, sans chrono seul (5 minutes en direct).
 */
final class GridGames {
    static final String CATEGORIES = GameRules.CATEGORIES;
    static final String CONJUGATION = GameRules.CONJUGATION;
    static final String DECLENSION = GameRules.DECLENSION;
    static final List<String> GAMES = List.of(CATEGORIES, CONJUGATION, DECLENSION);
    static final int POINTS = 10;

    /** Durée d'une manche de Stadt, Land, Fluss. */
    static final int CATEGORY_SECONDS = 120;
    /** Réponses de Stadt, Land, Fluss arrivées après 120,5 s : ignorées (drapeau late). */
    static final long CATEGORY_CUTOFF_MS = CATEGORY_SECONDS * 1000L + 500;
    /** Colonnes d'une manche seule ou d'une partie en direct ; 4 au moins. */
    static final int COLUMNS = 5;
    static final int MIN_COLUMNS = 4;
    /** Tableaux d'une manche seule ou d'une partie en direct ; 2 au moins. */
    static final int CONJUGATION_TABLES = 4;
    static final int DECLENSION_TABLES = 3;
    static final int MIN_TABLES = 2;
    /** Cases d'un tableau envoyées au plus, caractères d'une case au plus. */
    static final int MAX_CELLS = 40;
    static final int MAX_CELL_TEXT = 40;
    /** Caractères gardés d'un mot écrit dans Stadt, Land, Fluss. */
    static final int MAX_WORD_TEXT = 40;

    private static final Pattern TRAILING = Pattern.compile("[.!?¡¿…;,]+$");
    private static final Pattern SPACES = Pattern.compile("\\s+");

    private GridGames() {}

    static boolean is(String game) {
        return game != null && GAMES.contains(game);
    }

    /** Jeu de tableaux (Conjugaison, Déclinaison), corrigé tableau par tableau. */
    static boolean table(String game) {
        return CONJUGATION.equals(game) || DECLENSION.equals(game);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Formes

    /**
     * Grille d'un élément (Item.grid) : colonnes et lignes d'un tableau (cases, réponses comprises : jamais servies avant
     * la correction), ou mots acceptés d'une colonne de Stadt, Land, Fluss (jamais servis avant la fin).
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Grid(List<Header> columns, List<Line> rows, List<Entry> words, List<Entry> lexicon) {
        Grid(List<Header> columns, List<Line> rows, List<Entry> words) {
            this(columns, rows, words, null);
        }

        static Grid table(List<Header> columns, List<Line> rows) {
            return new Grid(List.copyOf(columns), List.copyOf(rows), null);
        }

        static Grid words(List<Entry> words) {
            return new Grid(null, null, List.copyOf(words));
        }

        /**
         * EVO-160 : mots d'une colonne de Stadt, Land, Fluss, ceux des cours (words) et ceux du lexique LinguaKlar de ce
         * thème (lexicon : mots de l'équipe et signalements acceptés, figés au tirage).
         */
        static Grid words(List<Entry> words, List<Entry> lexicon) {
            return new Grid(null, null, List.copyOf(words), lexicon == null || lexicon.isEmpty() ? null : List.copyOf(lexicon));
        }

        /** Mots du lexique d'une colonne (jamais null). */
        List<Entry> extra() {
            return lexicon == null ? List.of() : lexicon;
        }
    }

    /**
     * En-tête d'une colonne : libellé allemand (« Akkusativ », « Tisch »), précision en français (« accusatif »,
     * « masculin ») et en anglais (interface en anglais).
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Header(String label, String hint, String hintEn) {
        Header(String label, String hint) {
            this(label, hint, null);
        }
    }

    /**
     * Ligne : libellé allemand (« ich », « Dativ », « ankommen »), précision en français et en anglais (« je », « I » ;
     * traduction d'un verbe), cases dans l'ordre des colonnes.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Line(String label, String hint, String hintEn, List<Cell> cells) {
        Line(String label, String hint, List<Cell> cells) {
            this(label, hint, null, cells);
        }
    }

    /**
     * Case : texte avant et après la saisie (« den neu » + terminaison), réponse (servie seulement pour une case donnée),
     * given (case remplie d'avance : le nominatif d'un tableau de pronoms) et la règle courte de la case (jamais servie).
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Cell(String id, String before, String after, String answer, Boolean given, String note) {
        static Cell ask(String id, String before, String answer, String note) {
            return new Cell(id, before, null, answer, null, note);
        }

        static Cell shown(String id, String answer) {
            return new Cell(id, null, null, answer, true, null);
        }

        boolean input() {
            return !Boolean.TRUE.equals(given);
        }
    }

    /**
     * Mot accepté d'une colonne de Stadt, Land, Fluss (nom du cours, avec son article et son pluriel) ; EVO-160 : forme
     * acceptée d'un jeu de lettres (« Häuser »), base : le mot du lexique dont elle vient (« das Haus ») quand elle en
     * diffère.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Entry(String word, String article, String plural, String translation, String translationEn, String base) {
        Entry(String word, String article, String plural, String translation, String translationEn) {
            this(word, article, plural, translation, translationEn, null);
        }

        String text() {
            return article == null ? word : article + " " + word;
        }
    }

    /**
     * Mot d'une réponse possible montrée à la fin (« die Kartoffel », traduction) ; EVO-160 (jeux de lettres) : base (mot
     * dont vient la forme), points du mot et found (trouvé par le joueur), écrits seulement quand ils servent.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record GridWord(String text, String translation, String translationEn, String base, Integer points, Boolean found) {
        GridWord(String text, String translation, String translationEn) {
            this(text, translation, translationEn, null, null, null);
        }

        static GridWord of(Entry entry) {
            return new GridWord(entry.text(), entry.translation(), entry.translationEn(), entry.base(), null, null);
        }
    }

    /** Correction d'une case : forme juste, réponse donnée (telle qu'écrite, raccourcie) et règle courte si elle est fausse. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record CellCheck(String id, boolean correct, String expected, String given, String note) {}

    /** Correction d'un tableau : juste si toutes les cases le sont ; right : cases justes. */
    record TableCheck(boolean correct, int right, int cells, List<CellCheck> checks) {}

    // ---------------------------------------------------------------------------------------------------------------
    // Tirages

    /**
     * Tirage d'une manche : réservoirs du niveau (ou des niveaux des mots déjà vus), seen (clés « lexicon|NIVEAU/module/
     * entrée » des mots déjà vus, null pour tout le niveau), réservoirs des niveaux d'avant ; {@code wanted} éléments au
     * plus, {@code min} au moins ; null si les cours n'en donnent pas assez.
     */
    static List<Item> draw(String game, Collection<GamePools.Pool> pools, Set<String> seen,
                           Collection<GamePools.Pool> earlier, int wanted, int min, Random random) {
        return draw(game, pools, seen, earlier, Lexicon.Extras.NONE, wanted, min, random);
    }

    /**
     * Tirage avec les lignes du lexique LinguaKlar (EVO-160) : Stadt, Land, Fluss accepte aussi, dans chaque colonne, les
     * mots actifs du lexique de ce thème jusqu'au niveau, et plus les mots des cours masqués par l'équipe.
     */
    static List<Item> draw(String game, Collection<GamePools.Pool> pools, Set<String> seen,
                           Collection<GamePools.Pool> earlier, Lexicon.Extras extras, int wanted, int min, Random random) {
        if (!is(game) || pools == null || pools.isEmpty()) return null;
        List<GamePools.Pool> all = union(pools, earlier);
        String level = level(pools);
        if (level == null) return null;
        List<Item> items = switch (game) {
            case CATEGORIES -> StadtLandFluss.draw(all, seen, extras, level, wanted, min, random);
            case CONJUGATION -> GridConjugation.draw(all, seen, level, wanted, min, random);
            default -> GridDeclension.draw(all, seen, level, wanted, min, random);
        };
        if (items == null || items.size() < min) return null;
        List<Item> numbered = new ArrayList<>();
        for (Item item : items) numbered.add(item.withId("k" + (numbered.size() + 1)));
        return List.copyOf(numbered);
    }

    /** Le jeu se joue-t-il sur ces réservoirs (au moins le minimum du jeu) ? */
    static boolean available(String game, Collection<GamePools.Pool> pools, Set<String> seen,
                             Collection<GamePools.Pool> earlier) {
        return available(game, pools, seen, earlier, Lexicon.Extras.NONE);
    }

    static boolean available(String game, Collection<GamePools.Pool> pools, Set<String> seen,
                             Collection<GamePools.Pool> earlier, Lexicon.Extras extras) {
        return draw(game, pools, seen, earlier, extras, minimum(game), minimum(game), new Random(0)) != null;
    }

    /** Éléments d'une manche seule ou d'une partie en direct : 5 colonnes, 4 tableaux de conjugaison, 3 de déclinaison. */
    static int roundItems(String game) {
        return switch (game) {
            case CATEGORIES -> COLUMNS;
            case CONJUGATION -> CONJUGATION_TABLES;
            default -> DECLENSION_TABLES;
        };
    }

    /** Éléments au moins : 4 colonnes, 2 tableaux (aussi le minimum gardé à l'aperçu d'un défi LinguaKlar). */
    static int minimum(String game) {
        return CATEGORIES.equals(game) ? MIN_COLUMNS : MIN_TABLES;
    }

    /** Éléments d'une manche sur tout le niveau ou d'un défi, par longueur (courte, normale, longue). */
    static int count(String game, int lengthIndex) {
        int index = Math.max(0, Math.min(2, lengthIndex));
        return switch (game) {
            case CATEGORIES -> new int[] {4, 5, 6}[index];
            case CONJUGATION -> new int[] {2, 4, 6}[index];
            default -> new int[] {2, 3, 4}[index];
        };
    }

    /** Réservoirs sans doublon (même version servie deux fois : niveau vu et niveaux d'avant). */
    static List<GamePools.Pool> union(Collection<GamePools.Pool> pools, Collection<GamePools.Pool> earlier) {
        Map<Object, GamePools.Pool> unique = new LinkedHashMap<>();
        for (GamePools.Pool pool : pools) if (pool != null) unique.putIfAbsent(pool.versionId() == null ? pool : pool.versionId(), pool);
        for (GamePools.Pool pool : earlier == null ? List.<GamePools.Pool>of() : earlier) {
            if (pool != null) unique.putIfAbsent(pool.versionId() == null ? pool : pool.versionId(), pool);
        }
        List<GamePools.Pool> list = new ArrayList<>(unique.values());
        list.sort(Comparator.comparingInt(pool -> Cefr.rank(pool.levelCode())));
        return List.copyOf(list);
    }

    /** Niveau d'un tirage : le plus haut des réservoirs (grammaire du niveau et des niveaux d'avant). */
    static String level(Collection<GamePools.Pool> pools) {
        String best = null;
        for (GamePools.Pool pool : pools) {
            if (pool == null || !Cefr.isLevel(pool.levelCode())) continue;
            if (best == null || Cefr.rank(pool.levelCode()) > Cefr.rank(best)) best = pool.levelCode();
        }
        return best;
    }

    /** Mot d'un réservoir déjà vu (toujours vrai sur tout le niveau). */
    static boolean seen(GamePools.Pool pool, GamePools.Word word, Set<String> seen) {
        return seen == null || seen.contains(SortGames.key(pool, word));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Vue, règles

    /** Vue du joueur : jamais les réponses (mots acceptés d'une colonne, formes d'un tableau). */
    static ItemView view(String game, Item item) {
        Grid grid = CATEGORIES.equals(game) ? null : publicGrid(item.grid());
        return new ItemView(item.id(), item.word(), null, item.translation(), item.translationEn(), null, null, null, null,
                item.kind(), item.context(), grid);
    }

    /** Grille servie : cases sans réponse ni règle, sauf les cases données. */
    static Grid publicGrid(Grid grid) {
        if (grid == null || grid.rows() == null) return null;
        List<Line> rows = new ArrayList<>();
        for (Line line : grid.rows()) {
            List<Cell> cells = new ArrayList<>();
            for (Cell cell : line.cells()) {
                cells.add(cell.input() ? new Cell(cell.id(), cell.before(), cell.after(), null, null, null)
                        : new Cell(cell.id(), cell.before(), cell.after(), cell.answer(), true, null));
            }
            rows.add(new Line(line.label(), line.hint(), line.hintEn(), List.copyOf(cells)));
        }
        return new Grid(grid.columns(), List.copyOf(rows), null);
    }

    /** Cases à remplir d'un tableau. */
    static int inputs(Item item) {
        if (item.grid() == null || item.grid().rows() == null) return 0;
        int count = 0;
        for (Line line : item.grid().rows()) for (Cell cell : line.cells()) if (cell.input()) count++;
        return count;
    }

    /** Cases à remplir d'une manche de tableaux. */
    static int inputs(List<Item> items) {
        return items.stream().mapToInt(GridGames::inputs).sum();
    }

    /** Points au plus : 10 par colonne de Stadt, Land, Fluss, 10 par case d'un tableau. */
    static int maxScore(String game, List<Item> items) {
        return POINTS * (table(game) ? inputs(items) : items.size());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tableaux : correction

    /**
     * Correction d'un tableau : chaque case à remplir comparée à sa forme juste (sans tenir compte des majuscules, sauf
     * pour la politesse — Sie, Ihnen —, ä ö ü ß acceptés écrits ae oe ue ss, terminaison écrite avec ou sans trait
     * d'union) ; une case vide est fausse.
     */
    static TableCheck check(Item item, Map<String, String> typed) {
        if (item.grid() == null || item.grid().rows() == null) throw HttpError.conflict("Ce tableau est illisible.");
        Map<String, String> given = typed == null ? Map.of() : typed;
        List<CellCheck> checks = new ArrayList<>();
        int right = 0;
        int cells = 0;
        for (Line line : item.grid().rows()) {
            for (Cell cell : line.cells()) {
                if (!cell.input()) continue;
                cells++;
                String text = given.get(cell.id());
                String shown = text == null ? null : shorten(clean(text), MAX_CELL_TEXT);
                boolean correct = cellCorrect(cell.answer(), text, suffixCell(cell));
                if (correct) right++;
                // Forme de politesse écrite sans sa majuscule : la remarque le dit (le reste de la forme est juste).
                boolean capital = !correct && shown != null && polite(clean(cell.answer()))
                        && fold(shown).equals(fold(clean(cell.answer())));
                String note = correct ? null : capital ? "Forme de politesse : toujours avec une majuscule." : cell.note();
                checks.add(new CellCheck(cell.id(), correct, cell.answer(), shown == null || shown.isEmpty() ? null : shown,
                        note));
            }
        }
        return new TableCheck(right == cells && cells > 0, right, cells, List.copyOf(checks));
    }

    /** Case d'une terminaison (adjectif : « den neu » + « en ») : un trait d'union écrit devant est accepté. */
    private static boolean suffixCell(Cell cell) {
        return cell.before() != null && !cell.before().isEmpty() && Character.isLetter(cell.before().charAt(cell.before().length() - 1));
    }

    /**
     * Case juste : même forme sans tenir compte des majuscules (une forme de politesse — Sie, Ihnen, Ihr — garde sa
     * majuscule), ä ö ü ß écrits ae oe ue ss, espaces réduits ; terminaison : trait d'union de tête toléré.
     */
    static boolean cellCorrect(String answer, String typed, boolean suffix) {
        if (answer == null || typed == null) return false;
        String value = clean(typed);
        String target = clean(answer);
        if (suffix && value.startsWith("-")) value = value.substring(1).strip();
        if (value.isEmpty() || target.isEmpty()) return false;
        if (polite(target) && !value.substring(0, 1).equals(target.substring(0, 1))) return false;
        return fold(value).equals(fold(target));
    }

    /** Forme de politesse : Sie, Ihnen, Ihr… (majuscule obligatoire). */
    static boolean polite(String form) {
        return form.matches("(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)( .*)?");
    }

    /** Bilan d'une manche de tableaux d'après les corrections gardées ({@code answers.attempts.<itemId>}). */
    static GameRules.Outcome tableOutcome(String game, List<Item> items, JsonNode answers, Long declaredMs, long elapsedMs) {
        Set<String> flags = new LinkedHashSet<>();
        long duration = GameRules.duration(game, declaredMs, elapsedMs, flags);
        JsonNode attempts = answers == null ? null : answers.path("attempts");
        List<Long> instants = new ArrayList<>();
        int right = 0;
        int cells = 0;
        List<GameRules.Detail> details = new ArrayList<>();
        for (Item item : items) {
            int inputs = inputs(item);
            cells += inputs;
            JsonNode list = attempts == null ? null : attempts.path(item.id());
            Map<String, String> typed = new LinkedHashMap<>();
            if (list != null && list.isArray() && !list.isEmpty()) {
                JsonNode first = list.get(0);
                instants.add(Math.max(0, first.path("atMs").asLong(0)));
                first.path("cells").fields().forEachRemaining(entry -> typed.put(entry.getKey(), entry.getValue().asText("")));
            }
            TableCheck check = check(item, typed);
            right += check.right();
            details.add(new GameRules.Detail(item.id(), check.correct(), null, null, null, POINTS * check.right(), null,
                    check.checks()));
        }
        instants.sort(Long::compare);
        GameRules.tooFast(instants, flags);
        return new GameRules.Outcome(POINTS * right, POINTS * cells, right, cells, duration, List.copyOf(flags),
                List.copyOf(details));
    }

    /**
     * Avancement d'une manche de tableaux en direct : cases corrigées, cases justes, points (10 par case juste), série
     * de tableaux sans faute et justesse du dernier tableau.
     */
    static LiveRaceRules.Progress tableProgress(List<Item> items, JsonNode answers) {
        JsonNode attempts = answers == null ? null : answers.path("attempts");
        record Done(long at, int right, int cells, boolean all) {}
        List<Done> done = new ArrayList<>();
        for (Item item : items) {
            JsonNode list = attempts == null ? null : attempts.path(item.id());
            if (list == null || !list.isArray() || list.isEmpty()) continue;
            JsonNode first = list.get(0);
            int cells = inputs(item);
            int right = Math.max(0, Math.min(cells, first.path("right").asInt(0)));
            done.add(new Done(Math.max(0, first.path("atMs").asLong(0)), right, cells, right == cells && cells > 0));
        }
        done.sort(Comparator.comparingLong(Done::at));
        int answered = 0;
        int right = 0;
        int streak = 0;
        Boolean last = null;
        for (Done table : done) {
            answered += table.cells();
            right += table.right();
            last = table.all();
            streak = table.all() ? streak + 1 : 0;
        }
        return new LiveRaceRules.Progress(answered, right, POINTS * right, streak, last);
    }

    /**
     * Aperçu d'un élément dans le défi du jour (vue de l'administration) : colonne et lettre avec quelques réponses
     * possibles, ou titre du tableau avec les formes à trouver.
     */
    static DailyService.PreviewItem preview(String game, Item item) {
        Grid grid = item.grid();
        if (CATEGORIES.equals(game)) {
            List<Entry> all = new ArrayList<>(grid == null || grid.words() == null ? List.of() : grid.words());
            if (grid != null) all.addAll(grid.extra());
            List<String> words = all.stream().limit(4).map(Entry::text).toList();
            return new DailyService.PreviewItem(item.id(), item.word() + " · " + item.context(),
                    String.join(", ", words) + (all.size() > words.size() ? "…" : ""));
        }
        List<String> forms = new ArrayList<>();
        if (grid != null && grid.rows() != null) {
            for (Line line : grid.rows()) {
                for (Cell cell : line.cells()) {
                    if (cell.input() && forms.size() < 8) forms.add(cell.answer());
                }
            }
        }
        String title = item.context() == null ? item.word() : item.word() + " · " + item.context();
        return new DailyService.PreviewItem(item.id(), title, String.join(", ", forms) + (inputs(item) > forms.size() ? "…" : ""));
    }

    /** Lignes de la règle d'un tableau (une par phrase traduisible). */
    static List<String> ruleLines(Item item) {
        if (item.explanation() == null || item.explanation().isBlank()) return List.of();
        return List.of(item.explanation().split("\n"));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Outils

    static String clean(String value) {
        String normalized = Normalizer.normalize(value == null ? "" : value, Normalizer.Form.NFC);
        normalized = SPACES.matcher(normalized).replaceAll(" ").strip();
        return TRAILING.matcher(normalized).replaceAll("").strip();
    }

    /** Forme comparable : minuscules, ä ö ü ß ramenés à ae oe ue ss. */
    static String fold(String value) {
        return value.toLowerCase(Locale.GERMAN).replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss");
    }

    static String shorten(String value, int max) {
        if (value == null) return null;
        return value.length() > max ? value.substring(0, max) : value;
    }

    /** Ligne de règle d'un tableau : jamais vide. */
    static String lines(String... lines) {
        return SortGames.lines(lines);
    }
}
