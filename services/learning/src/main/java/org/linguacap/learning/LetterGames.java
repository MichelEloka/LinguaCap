package org.linguacap.learning;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.Set;
import org.linguacap.common.HttpError;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameRules.ItemView;
import org.linguacap.learning.GridGames.Entry;

/**
 * Jeux de lettres (EVO-160), sans base : testés unitairement. Les lettres viennent d'un mot du lexique LinguaKlar du
 * niveau ({@link Lexicon} : mots des cours publiés, mots de l'équipe, signalements acceptés), jamais d'une liste
 * extérieure ; les mots acceptés d'un tirage sont figés dans la manche (un mot ajouté ensuite compte pour les parties
 * suivantes, jamais pour une partie déjà jouée).
 * <ul>
 *   <li>{@link #LETTERS} (« Moisson de mots ») : 7 à 9 lettres tirées d'un mot du lexique, 120 s pour écrire le plus de
 *   mots possible (3 lettres au moins) ; points selon la longueur (3 lettres : 10, 4 : 20, 5 : 30, 6 : 40, 7 : 60,
 *   8 : 80, 9 : 100) ; liste des mots possibles, traduits, à la fin ;</li>
 *   <li>{@link #LONGEST} (« Mot-fleuve ») : plusieurs tirages, un mot par tirage, le plus long possible (10 points par
 *   lettre, 30 de plus pour le plus long possible), 40 s par tirage ;</li>
 *   <li>{@link #ANAGRAMS} (« Lettres mêlées ») : un mot vu en cours aux lettres mêlées, avec sa traduction pour indice ;
 *   2 essais (20 points au premier, 10 au second), toute autre forme du lexique faite des mêmes lettres est acceptée.</li>
 * </ul>
 * Un mot écrit est jugé par {@link #judge} seul (majuscules ignorées, article facultatif, ä ö ü ß lettres à part
 * entière, écrits ae oe ue ss quand le tirage a la lettre) ; un mot refusé parce qu'il n'est pas dans le lexique peut se
 * signaler « ce mot existe » à la fin.
 */
final class LetterGames {
    static final String LETTERS = GameRules.LETTERS;
    static final String LONGEST = GameRules.LONGEST;
    static final String ANAGRAMS = GameRules.ANAGRAMS;
    static final List<String> GAMES = List.of(LETTERS, LONGEST, ANAGRAMS);

    /** Durée d'une Moisson de mots ; propositions arrivées après 120,5 s refusées. */
    static final int HARVEST_SECONDS = 120;
    static final long HARVEST_CUTOFF_MS = HARVEST_SECONDS * 1000L + 500;
    /** Temps d'un tirage de Mot-fleuve (indicatif, comme le temps d'une question du quiz). */
    static final int LONGEST_SECONDS = 40;
    static final int ANAGRAM_ATTEMPTS = 2;
    /** Lettres d'un mot écrit au moins (Moisson, Mot-fleuve). */
    static final int MIN_LENGTH = 3;
    /** Lettres d'un tirage au plus ; mot de base de 7 à 9 lettres. */
    static final int DRAW_LETTERS = 9;
    static final int SEED_MIN = 7;
    static final int SEED_MAX = 9;
    /** Mots du lexique à former au moins avec un tirage : 6 (Moisson), 4 (Mot-fleuve). */
    static final int HARVEST_MIN_WORDS = 6;
    static final int LONGEST_MIN_WORDS = 4;
    /** Longueur d'un mot de Lettres mêlées. */
    static final int ANAGRAM_MIN = 4;
    static final int ANAGRAM_MAX = 10;
    /** Propositions gardées d'une Moisson au plus ; mots possibles gardés d'un tirage au plus. */
    static final int MAX_PROPOSALS = 80;
    static final int MAX_ACCEPTED = 200;
    static final int MAX_WORD_TEXT = 40;
    static final int LONGEST_BONUS = 30;
    /** Mots de base essayés pour un tirage. */
    private static final int TRIES = 40;

    static final String ACCEPTED = "accepted";
    static final String FOUND = "found";
    static final String EMPTY = "empty";
    static final String SHORT = "short";
    static final String WRONG_LETTERS = "letters";
    static final String UNKNOWN = "unknown";
    static final String PASS = "pass";

    static final String UNKNOWN_NOTE = "Ce mot n’est pas (encore) dans le lexique LinguaKlar du niveau.";

    private LetterGames() {}

    static boolean is(String game) {
        return game != null && GAMES.contains(game);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Formes

    /**
     * Proposition d'un joueur, corrigée : texte écrit (raccourci), statut (accepted, found — déjà trouvé —, empty, short,
     * letters, unknown, pass), mot reconnu (avec son article), points, remarque ; reportable : refusé parce qu'il n'est
     * pas dans le lexique (« ce mot existe »).
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Proposal(String text, String status, String word, Integer points, String note, Boolean reportable) {}

    /** Verdict d'un mot écrit : statut, forme reconnue (mot accepté), remarque. */
    record Judgement(String status, Entry entry, String note) {
        boolean accepted() {
            return ACCEPTED.equals(status);
        }
    }

    /** Coup joué : proposition corrigée, gardée ou non (une faute de frappe ne coûte pas d'essai), solution d'un élément clos. */
    record Turn(Proposal proposal, boolean kept, boolean correct, int points, int attemptsLeft, String solution) {}

    /** Forme du lexique prête pour les tirages : forme, minuscules, lettres comptées. */
    private record Candidate(Lexicon.Form form, String lower, int[] counts) {}

    // ---------------------------------------------------------------------------------------------------------------
    // Tirages

    /**
     * Tirage d'une manche : réservoirs du niveau (ou des niveaux des mots déjà vus), seen (clés des mots déjà vus, null
     * pour tout le niveau), réservoirs des niveaux d'avant, lignes du lexique ; {@code wanted} éléments au plus,
     * {@code min} au moins ; null si le lexique n'en donne pas assez. Le mot de base d'un tirage est un mot déjà vu (tout
     * le niveau : n'importe quel mot) ; les mots acceptés sont tous les mots actifs du lexique jusqu'au niveau.
     */
    static List<Item> draw(String game, Collection<GamePools.Pool> pools, Set<String> seen,
                           Collection<GamePools.Pool> earlier, Lexicon.Extras extras, int wanted, int min, Random random) {
        if (!is(game) || pools == null || pools.isEmpty() || wanted < 1) return null;
        List<GamePools.Pool> all = GridGames.union(pools, earlier);
        String level = GridGames.level(pools);
        if (level == null) return null;
        List<Lexicon.Word> words = Lexicon.words(all, seen, extras, level, false);
        List<Candidate> candidates = new ArrayList<>();
        for (Lexicon.Form form : Lexicon.forms(words)) candidates.add(new Candidate(form, form.lower(), Lexicon.counts(form.lower())));
        List<Item> items = ANAGRAMS.equals(game) ? anagrams(candidates, wanted, random)
                : harvests(game, candidates, wanted, LETTERS.equals(game) ? HARVEST_MIN_WORDS : LONGEST_MIN_WORDS, random);
        if (items == null || items.size() < Math.max(1, min)) return null;
        List<Item> numbered = new ArrayList<>();
        for (Item item : items) numbered.add(item.withId("l" + (numbered.size() + 1)));
        return List.copyOf(numbered);
    }

    /** Le jeu se joue-t-il sur ces réservoirs (au moins le minimum du jeu) ? */
    static boolean available(String game, Collection<GamePools.Pool> pools, Set<String> seen,
                             Collection<GamePools.Pool> earlier, Lexicon.Extras extras) {
        return draw(game, pools, seen, earlier, extras, minimum(game), minimum(game), new Random(0)) != null;
    }

    /** Éléments d'une manche seule ou d'une partie en direct : 1 tirage (Moisson), 5 tirages, 8 mots. */
    static int roundItems(String game) {
        return switch (game) {
            case LETTERS -> 1;
            case LONGEST -> 5;
            default -> 8;
        };
    }

    /** Éléments au moins (aussi le minimum gardé à l'aperçu d'un défi LinguaKlar). */
    static int minimum(String game) {
        return switch (game) {
            case LETTERS -> 1;
            case LONGEST -> 2;
            default -> 3;
        };
    }

    /** Éléments d'une manche sur tout le niveau ou d'un défi, par longueur (courte, normale, longue). */
    static int count(String game, int lengthIndex) {
        int index = Math.max(0, Math.min(2, lengthIndex));
        return switch (game) {
            case LETTERS -> 1;
            case LONGEST -> new int[] {3, 5, 8}[index];
            default -> new int[] {5, 8, 12}[index];
        };
    }

    /** Tirages de Moisson ou de Mot-fleuve : un mot de base déjà vu par tirage, jamais deux fois le même. */
    private static List<Item> harvests(String game, List<Candidate> candidates, int wanted, int minWords, Random random) {
        List<Candidate> seeds = new ArrayList<>();
        for (Candidate candidate : candidates) {
            int length = candidate.lower().length();
            if (candidate.form().word().drawable() && length >= SEED_MIN && length <= SEED_MAX) seeds.add(candidate);
        }
        if (seeds.isEmpty()) return null;
        List<Candidate> usable = candidates.stream().filter(candidate -> candidate.lower().length() >= MIN_LENGTH
                && candidate.lower().length() <= DRAW_LETTERS).toList();
        java.util.Collections.shuffle(seeds, random);
        List<Item> items = new ArrayList<>();
        Set<String> used = new HashSet<>();
        int tries = 0;
        for (Candidate seed : seeds) {
            if (items.size() >= wanted || tries >= TRIES * wanted) break;
            tries++;
            int[] draw = enrich(seed.counts().clone(), seed.lower().length(), usable, random);
            String key = Arrays.toString(draw);
            if (!used.add(key)) continue;
            List<Candidate> accepted = new ArrayList<>();
            for (Candidate candidate : usable) if (Lexicon.within(candidate.counts(), draw)) accepted.add(candidate);
            if (accepted.size() < minWords) continue;
            accepted.sort(Comparator.<Candidate>comparingInt(candidate -> -candidate.lower().length())
                    .thenComparing(candidate -> GridGames.fold(candidate.lower())));
            List<Entry> entries = accepted.stream().limit(MAX_ACCEPTED).map(candidate -> candidate.form().entry()).toList();
            String letters = shuffled(draw, seed.lower(), random);
            items.add(new Item(null, null, null, null, null, null, null, null, null, null, seed.form().text(), null, null,
                    null, game, letters, null, GridGames.Grid.words(entries)));
        }
        return items;
    }

    /**
     * Lettres d'un tirage : celles du mot de base, complétées jusqu'à 9 par les lettres qui ajoutent le plus de mots du
     * lexique à former (aucune lettre n'est ajoutée si elle n'en ajoute pas).
     */
    private static int[] enrich(int[] draw, int length, List<Candidate> usable, Random random) {
        List<Integer> order = new ArrayList<>();
        for (int index = 0; index < Lexicon.ALPHABET.length(); index++) order.add(index);
        int letters = length;
        while (letters < DRAW_LETTERS) {
            java.util.Collections.shuffle(order, random);
            int base = formable(draw, usable);
            int best = -1;
            int bestCount = base;
            for (int index : order) {
                draw[index]++;
                int count = formable(draw, usable);
                draw[index]--;
                if (count > bestCount) {
                    bestCount = count;
                    best = index;
                }
            }
            if (best < 0) break;
            draw[best]++;
            letters++;
        }
        return draw;
    }

    private static int formable(int[] draw, List<Candidate> usable) {
        int count = 0;
        for (Candidate candidate : usable) if (Lexicon.within(candidate.counts(), draw)) count++;
        return count;
    }

    /** Lettres d'un tirage, mélangées (jamais dans l'ordre du mot de base). */
    static String shuffled(int[] draw, String avoid, Random random) {
        List<Character> letters = new ArrayList<>();
        for (int index = 0; index < draw.length; index++) {
            for (int count = 0; count < draw[index]; count++) letters.add(Lexicon.ALPHABET.charAt(index));
        }
        StringBuilder text = new StringBuilder();
        for (int attempt = 0; attempt < 12; attempt++) {
            java.util.Collections.shuffle(letters, random);
            text.setLength(0);
            letters.forEach(text::append);
            if (avoid == null || !text.toString().startsWith(avoid)) break;
        }
        return text.toString();
    }

    /** Mots de Lettres mêlées : mots déjà vus de 4 à 10 lettres, sans deux fois les mêmes lettres. */
    private static List<Item> anagrams(List<Candidate> candidates, int wanted, Random random) {
        List<Candidate> targets = new ArrayList<>();
        for (Candidate candidate : candidates) {
            Lexicon.Form form = candidate.form();
            int length = candidate.lower().length();
            if (!form.word().drawable() || !form.text().equals(form.word().word())) continue;
            if (length < ANAGRAM_MIN || length > ANAGRAM_MAX || distinctLetters(candidate.lower()) < 3) continue;
            targets.add(candidate);
        }
        java.util.Collections.shuffle(targets, random);
        List<Item> items = new ArrayList<>();
        Set<String> used = new HashSet<>();
        for (Candidate target : targets) {
            if (items.size() >= wanted) break;
            if (!used.add(Arrays.toString(target.counts()))) continue;
            List<Entry> entries = new ArrayList<>();
            entries.add(target.form().entry());
            for (Candidate other : candidates) {
                if (other != target && Arrays.equals(other.counts(), target.counts())) entries.add(other.form().entry());
            }
            String letters = shuffled(target.counts(), target.lower(), random);
            if (letters.equals(target.lower())) continue;
            Lexicon.Word word = target.form().word();
            items.add(new Item(null, null, word.article(), word.translation(), word.translationEn(), word.partOfSpeech(),
                    null, null, null, null, target.form().entry().text(), null, null, null, word.partOfSpeech(), letters,
                    null, GridGames.Grid.words(entries)));
        }
        return items;
    }

    private static int distinctLetters(String lower) {
        Set<Character> letters = new HashSet<>();
        for (int at = 0; at < lower.length(); at++) letters.add(lower.charAt(at));
        return letters.size();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Vue, règles

    /**
     * Vue du joueur : lettres du tirage (context) ; Lettres mêlées : traduction, article d'un nom et nature (kind) pour
     * indices ; goal : mots possibles (Moisson), lettres du plus long mot possible (Mot-fleuve). Jamais les mots acceptés.
     */
    static ItemView view(String game, Item item) {
        boolean anagram = ANAGRAMS.equals(game);
        return new ItemView(item.id(), null, anagram ? item.article() : null, anagram ? item.translation() : null,
                anagram ? item.translationEn() : null, null, null, null, null, anagram ? item.kind() : null, item.context(),
                null, goal(game, item));
    }

    private static Integer goal(String game, Item item) {
        List<Entry> words = words(item);
        if (LETTERS.equals(game)) return words.size();
        if (LONGEST.equals(game)) return longest(item);
        return null;
    }

    /** Règles : points au plus, points d'un mot, essais, temps (Moisson : 120 s ; Mot-fleuve : 40 s par tirage). */
    static GameRules.RulesView rules(String game, List<Item> items) {
        return switch (game) {
            case LETTERS -> new GameRules.RulesView(maxScore(game, items), 10, 0, null, HARVEST_SECONDS);
            case LONGEST -> new GameRules.RulesView(maxScore(game, items), 10, 0, 1, null, LONGEST_SECONDS);
            default -> new GameRules.RulesView(maxScore(game, items), 20, 0, ANAGRAM_ATTEMPTS, null);
        };
    }

    /** Points au plus : tous les mots possibles (Moisson), le plus long mot de chaque tirage (Mot-fleuve), 20 par mot. */
    static int maxScore(String game, List<Item> items) {
        int total = 0;
        for (Item item : items) {
            if (LETTERS.equals(game)) {
                for (Entry entry : words(item)) total += harvestPoints(length(entry));
            } else if (LONGEST.equals(game)) {
                total += longestPoints(longest(item), longest(item));
            } else {
                total += 20;
            }
        }
        return total;
    }

    /** Points d'un mot de Moisson selon sa longueur. */
    static int harvestPoints(int letters) {
        if (letters < MIN_LENGTH) return 0;
        return switch (letters) {
            case 3 -> 10;
            case 4 -> 20;
            case 5 -> 30;
            case 6 -> 40;
            case 7 -> 60;
            case 8 -> 80;
            default -> 100;
        };
    }

    /** Points d'un mot de Mot-fleuve : 10 par lettre, 30 de plus pour le plus long mot possible. */
    static int longestPoints(int letters, int best) {
        if (letters < MIN_LENGTH) return 0;
        return 10 * letters + (letters >= best ? LONGEST_BONUS : 0);
    }

    /** Mots acceptés d'un élément (jamais null). */
    static List<Entry> words(Item item) {
        return item.grid() == null || item.grid().words() == null ? List.of() : item.grid().words();
    }

    /** Lettres du plus long mot possible d'un tirage. */
    static int longest(Item item) {
        int best = 0;
        for (Entry entry : words(item)) best = Math.max(best, length(entry));
        return best;
    }

    private static int length(Entry entry) {
        String lower = Lexicon.letters(entry.word());
        return lower == null ? 0 : lower.length();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Validation

    /**
     * Seule validation d'un mot écrit dans un jeu de lettres, dans cet ordre : 1. vide (ou article seul) : empty ;
     * 2. autre chose que des lettres, ou moins de 3 lettres : letters, short ; 3. lettres qui ne sont pas dans le tirage
     * (chacune au plus autant de fois qu'elle y est ; Lettres mêlées : toutes, chacune une fois) : letters ; 4. mot du
     * lexique figé au tirage (sans majuscules, article facultatif, ä ö ü ß ou ae oe ue ss) : accepted, avec une remarque
     * si l'article écrit est faux ; sinon unknown (signalable « ce mot existe »).
     */
    static Judgement judge(String game, Item item, String typed) {
        String text = GridGames.clean(typed == null ? "" : typed);
        if (text.isEmpty()) return new Judgement(EMPTY, null, null);
        String lower = text.toLowerCase(Locale.GERMAN);
        if (GameRules.isArticle(lower)) return new Judgement(EMPTY, null, null);
        String article = null;
        int space = lower.indexOf(' ');
        if (space > 0 && GameRules.isArticle(lower.substring(0, space))) {
            article = lower.substring(0, space);
            lower = lower.substring(space + 1).strip();
        }
        boolean exact = ANAGRAMS.equals(game);
        String letters = Lexicon.letters(lower);
        if (letters == null) {
            return new Judgement(WRONG_LETTERS, null, "Un seul mot, écrit avec les lettres du tirage (sans espace ni trait d’union).");
        }
        if (!exact && letters.length() < MIN_LENGTH) return new Judgement(SHORT, null, "Au moins 3 lettres.");
        if (!Lexicon.fits(letters, Lexicon.counts(item.context()), exact)) {
            return new Judgement(WRONG_LETTERS, null, exact ? "Utilisez toutes les lettres, chacune une fois."
                    : "Ce mot ne se forme pas avec ces lettres (chacune autant de fois qu’elle est tirée).");
        }
        for (Entry entry : words(item)) {
            String form = Lexicon.letters(entry.word());
            if (form == null || !Lexicon.same(letters, form)) continue;
            String note = article != null && entry.article() != null && !article.equals(entry.article())
                    ? "Attention à l’article : " + entry.text() + "." : null;
            return new Judgement(ACCEPTED, entry, note);
        }
        return new Judgement(UNKNOWN, null, exact
                ? "Ce n’est pas le mot attendu, ni un autre mot du lexique LinguaKlar avec ces lettres." : UNKNOWN_NOTE);
    }

    /** Verdict qui peut se signaler « ce mot existe » : un mot bien formé avec les lettres, absent du lexique. */
    static boolean reportable(Judgement judgement) {
        return judgement != null && UNKNOWN.equals(judgement.status());
    }

    /** Texte d'une proposition, nettoyé et raccourci (null s'il est vide). */
    static String shown(String typed) {
        String text = GridGames.shorten(GridGames.clean(typed == null ? "" : typed), MAX_WORD_TEXT);
        return text == null || text.isEmpty() ? null : text;
    }

    /** Clé d'un mot reconnu (un mot trouvé deux fois ne compte qu'une fois). */
    static String found(Entry entry) {
        return Lexicon.letters(entry.word());
    }

    /**
     * Coup joué sur un élément (POST …/answers, word), d'après les essais déjà gardés ({@code answers.attempts.<id>} :
     * { word, status, correct, points, atMs }) :
     * <ul>
     *   <li>Moisson : chaque mot accepté rapporte ses points une fois (déjà trouvé : found, 0 point) ; 409 après 120,5 s
     *   ou au-delà de 80 propositions ;</li>
     *   <li>Mot-fleuve : un mot par tirage (word vide : temps écoulé, 0 point), la solution (le plus long possible)
     *   rendue ;</li>
     *   <li>Lettres mêlées : 2 essais (word vide : je passe), la solution rendue quand le mot est clos.</li>
     * </ul>
     * Une faute de frappe (letters, short) ne coûte pas d'essai : le coup n'est pas gardé.
     */
    static Turn turn(String game, Item item, JsonNode attempts, String typed, long elapsedMs) {
        List<JsonNode> list = new ArrayList<>();
        if (attempts != null && attempts.isArray()) attempts.forEach(list::add);
        if (LETTERS.equals(game)) return harvestTurn(item, list, typed, elapsedMs);
        if (closed(game, list)) {
            throw HttpError.conflict(LONGEST.equals(game) ? "Ce tirage a déjà sa réponse." : "Ce mot est déjà corrigé.");
        }
        String shown = shown(typed);
        boolean longest = LONGEST.equals(game);
        if (shown == null) {
            // Temps écoulé (Mot-fleuve) ou « je passe » (Lettres mêlées) : l'élément se clôt sans point.
            return new Turn(new Proposal(null, PASS, null, 0, null, null), true, false, 0, 0, solution(game, item));
        }
        Judgement judgement = judge(game, item, typed);
        if (EMPTY.equals(judgement.status()) || SHORT.equals(judgement.status()) || WRONG_LETTERS.equals(judgement.status())) {
            int left = longest ? 1 : ANAGRAM_ATTEMPTS - list.size();
            return new Turn(new Proposal(shown, judgement.status(), null, 0, judgement.note(), null), false, false, 0, left, null);
        }
        if (longest) {
            int points = judgement.accepted() ? longestPoints(length(judgement.entry()), longest(item)) : 0;
            return new Turn(proposal(shown, judgement, points), true, judgement.accepted(), points, 0, solution(game, item));
        }
        int used = list.size() + 1;
        int points = GameRules.sentencePoints(used, judgement.accepted());
        int left = judgement.accepted() ? 0 : ANAGRAM_ATTEMPTS - used;
        return new Turn(proposal(shown, judgement, points), true, judgement.accepted(), points, left,
                judgement.accepted() || left == 0 ? solution(game, item) : null);
    }

    private static Turn harvestTurn(Item item, List<JsonNode> list, String typed, long elapsedMs) {
        if (elapsedMs > HARVEST_CUTOFF_MS) throw HttpError.conflict("Le temps de la moisson est écoulé : terminez la partie.");
        if (list.size() >= MAX_PROPOSALS) throw HttpError.conflict("Vous avez fait le plein de propositions pour ce tirage.");
        String shown = shown(typed);
        if (shown == null) throw HttpError.badRequest("Écrivez un mot (word).");
        Judgement judgement = judge(LETTERS, item, typed);
        if (!judgement.accepted() && !reportable(judgement)) {
            return new Turn(new Proposal(shown, judgement.status(), null, 0, judgement.note(), null), false, false, 0, 0, null);
        }
        if (judgement.accepted()) {
            String key = found(judgement.entry());
            for (JsonNode attempt : list) {
                Judgement before = judge(LETTERS, item, attempt.path("word").asText(""));
                if (before.accepted() && key.equals(found(before.entry()))) {
                    return new Turn(new Proposal(shown, FOUND, judgement.entry().text(), 0, "Déjà trouvé.", null), false,
                            false, 0, 0, null);
                }
            }
        }
        int points = judgement.accepted() ? harvestPoints(length(judgement.entry())) : 0;
        return new Turn(proposal(shown, judgement, points), true, judgement.accepted(), points, 0, null);
    }

    private static Proposal proposal(String shown, Judgement judgement, int points) {
        return new Proposal(shown, judgement.status(), judgement.entry() == null ? null : judgement.entry().text(), points,
                judgement.note(), reportable(judgement) ? Boolean.TRUE : null);
    }

    /** Élément clos : Mot-fleuve répondu ; Lettres mêlées trouvé, passé ou à court d'essais (Moisson : jamais). */
    static boolean closed(String game, List<JsonNode> list) {
        if (LETTERS.equals(game)) return list.size() >= MAX_PROPOSALS;
        if (list.isEmpty()) return false;
        if (LONGEST.equals(game)) return true;
        for (JsonNode attempt : list) {
            if (attempt.path("correct").asBoolean(false) || PASS.equals(attempt.path("status").asText(""))) return true;
        }
        return list.size() >= ANAGRAM_ATTEMPTS;
    }

    static boolean closed(String game, JsonNode attempts) {
        List<JsonNode> list = new ArrayList<>();
        if (attempts != null && attempts.isArray()) attempts.forEach(list::add);
        return closed(game, list);
    }

    /** Solution d'un élément : les plus longs mots possibles (Mot-fleuve), le mot attendu avec son article. */
    static String solution(String game, Item item) {
        if (ANAGRAMS.equals(game)) return item.sentence();
        int best = longest(item);
        List<String> texts = new ArrayList<>();
        for (Entry entry : words(item)) if (length(entry) == best && texts.size() < 3) texts.add(entry.text());
        return texts.isEmpty() ? null : String.join(", ", texts);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Bilan

    /** Coups gardés d'un élément, rejugés (les points ne se lisent jamais dans la base), dans l'ordre du temps. */
    private record Played(long at, String typed, String status, Judgement judgement) {}

    private static List<Played> played(String game, Item item, JsonNode attempts, Set<String> flags) {
        JsonNode list = attempts == null ? null : attempts.path(item.id());
        List<Played> played = new ArrayList<>();
        if (list == null || !list.isArray()) return played;
        for (JsonNode attempt : list) {
            long at = Math.max(0, attempt.path("atMs").asLong(0));
            if (LETTERS.equals(game) && at > HARVEST_CUTOFF_MS) {
                flags.add(GameRules.LATE);
                continue;
            }
            String status = attempt.path("status").asText("");
            String typed = attempt.path("word").isTextual() ? attempt.path("word").asText() : null;
            Judgement judgement = PASS.equals(status) || typed == null ? null : judge(game, item, typed);
            played.add(new Played(at, typed, judgement == null ? PASS : judgement.status(), judgement));
            if (LETTERS.equals(game) && played.size() >= MAX_PROPOSALS) break;
        }
        played.sort(Comparator.comparingLong(Played::at));
        return played;
    }

    /**
     * Bilan d'une manche d'après les coups gardés : Moisson — points de chaque mot trouvé une fois, mots possibles avec
     * ceux trouvés ; Mot-fleuve — points du mot de chaque tirage ; Lettres mêlées — 20 points au premier essai, 10 au
     * second. Trop rapide : moins de 250 ms entre deux mots acceptés.
     */
    static GameRules.Outcome outcome(String game, List<Item> items, JsonNode answers, Long declaredMs, long elapsedMs) {
        Set<String> flags = new LinkedHashSet<>();
        long duration = GameRules.duration(game, declaredMs, elapsedMs, flags);
        JsonNode attempts = answers == null ? null : answers.path("attempts");
        List<Long> instants = new ArrayList<>();
        int score = 0;
        int correct = 0;
        int total = 0;
        List<GameRules.Detail> details = new ArrayList<>();
        for (Item item : items) {
            List<Played> played = played(game, item, attempts, flags);
            List<Proposal> proposals = new ArrayList<>();
            boolean reportable = false;
            if (LETTERS.equals(game)) {
                Set<String> found = new LinkedHashSet<>();
                int points = 0;
                for (Played move : played) {
                    Judgement judgement = move.judgement();
                    if (judgement == null) continue;
                    if (judgement.accepted() && !found.add(found(judgement.entry()))) continue;
                    int value = judgement.accepted() ? harvestPoints(length(judgement.entry())) : 0;
                    if (judgement.accepted()) {
                        points += value;
                        instants.add(move.at());
                    }
                    reportable |= reportable(judgement);
                    proposals.add(proposal(shown(move.typed()), judgement, value));
                }
                List<GridGames.GridWord> possible = new ArrayList<>();
                for (Entry entry : words(item)) {
                    possible.add(new GridGames.GridWord(entry.text(), entry.translation(), entry.translationEn(), entry.base(),
                            harvestPoints(length(entry)), found.contains(found(entry)) ? Boolean.TRUE : null));
                }
                score += points;
                correct += found.size();
                total += words(item).size();
                details.add(new GameRules.Detail(item.id(), !found.isEmpty(), solution(game, item), null, null, points,
                        List.copyOf(possible), null, List.copyOf(proposals), reportable ? Boolean.TRUE : null));
                continue;
            }
            total++;
            int points = 0;
            boolean right = false;
            int used = 0;
            String given = null;
            String note = null;
            for (Played move : played) {
                used++;
                Judgement judgement = move.judgement();
                given = shown(move.typed());
                if (judgement == null) {
                    proposals.add(new Proposal(null, PASS, null, 0, null, null));
                    break;
                }
                note = judgement.note();
                reportable |= reportable(judgement);
                int value = LONGEST.equals(game)
                        ? judgement.accepted() ? longestPoints(length(judgement.entry()), longest(item)) : 0
                        : GameRules.sentencePoints(used, judgement.accepted());
                proposals.add(proposal(given, judgement, value));
                if (judgement.accepted()) {
                    right = true;
                    points = value;
                    instants.add(move.at());
                }
                if (right || LONGEST.equals(game) || used >= ANAGRAM_ATTEMPTS) break;
            }
            score += points;
            if (right) correct++;
            List<GridGames.GridWord> possible = new ArrayList<>();
            List<Entry> entries = words(item);
            int best = longest(item);
            for (Entry entry : entries) {
                if (LONGEST.equals(game) && possible.size() >= 12) break;
                possible.add(new GridGames.GridWord(entry.text(), entry.translation(), entry.translationEn(), entry.base(),
                        LONGEST.equals(game) ? longestPoints(length(entry), best) : null, null));
            }
            details.add(new GameRules.Detail(item.id(), right, solution(game, item), given, note, points,
                    List.copyOf(possible), null, List.copyOf(proposals), reportable ? Boolean.TRUE : null));
        }
        instants.sort(Long::compare);
        GameRules.tooFast(instants, flags);
        return new GameRules.Outcome(score, maxScore(game, items), correct, total, duration, List.copyOf(flags),
                List.copyOf(details));
    }

    /**
     * Avancement en direct : Moisson — mots trouvés et points ; Mot-fleuve et Lettres mêlées — éléments clos, réussis,
     * points, série en cours.
     */
    static LiveRaceRules.Progress progress(String game, List<Item> items, JsonNode answers) {
        GameRules.Outcome outcome = outcome(game, items, answers, 0L, 0L);
        if (LETTERS.equals(game)) {
            return new LiveRaceRules.Progress(outcome.correct(), outcome.correct(), outcome.score(), 0,
                    outcome.correct() > 0 ? Boolean.TRUE : null);
        }
        JsonNode attempts = answers == null ? null : answers.path("attempts");
        record Closed(long at, boolean right) {}
        List<Closed> closed = new ArrayList<>();
        for (int index = 0; index < items.size(); index++) {
            Item item = items.get(index);
            JsonNode list = attempts == null ? null : attempts.path(item.id());
            if (!closed(game, list)) continue;
            long at = 0;
            for (JsonNode attempt : list) at = Math.max(at, attempt.path("atMs").asLong(0));
            closed.add(new Closed(at, outcome.details().get(index).correct()));
        }
        closed.sort(Comparator.comparingLong(Closed::at));
        int streak = 0;
        Boolean last = null;
        for (Closed item : closed) {
            last = item.right();
            streak = item.right() ? streak + 1 : 0;
        }
        return new LiveRaceRules.Progress(closed.size(), outcome.correct(), outcome.score(), streak, last);
    }

    /** Total affiché d'une partie en direct : mots possibles (Moisson), sinon éléments. */
    static int total(String game, List<Item> items) {
        if (!LETTERS.equals(game)) return items.size();
        int total = 0;
        for (Item item : items) total += words(item).size();
        return total;
    }

    /** Aperçu d'un élément dans le défi du jour (vue de l'administration) : lettres et solution. */
    static DailyService.PreviewItem preview(String game, Item item) {
        String letters = item.context() == null ? "" : spaced(item.context());
        if (ANAGRAMS.equals(game)) {
            return new DailyService.PreviewItem(item.id(), letters,
                    item.sentence() + (item.translation() == null ? "" : " (" + item.translation() + ")"));
        }
        int count = words(item).size();
        // Un gabarit entier par accord : l'interface anglaise traduit le texte d'un bloc.
        String detail = count > 1 ? "Le plus long : %s · %d mots possibles".formatted(solution(game, item), count)
                : "Le plus long : %s · %d mot possible".formatted(solution(game, item), count);
        return new DailyService.PreviewItem(item.id(), letters, detail);
    }

    /** Lettres en capitales séparées (ß reste ß). */
    static String spaced(String letters) {
        StringBuilder text = new StringBuilder();
        for (int at = 0; at < letters.length(); at++) {
            if (at > 0) text.append(' ');
            char letter = letters.charAt(at);
            text.append(letter == 'ß' ? "ß" : String.valueOf(letter).toUpperCase(Locale.GERMAN));
        }
        return text.toString();
    }
}
