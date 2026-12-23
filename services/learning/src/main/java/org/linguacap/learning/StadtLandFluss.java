package org.linguacap.learning;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.linguacap.learning.GameRules.Answer;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GridCategories.Category;
import org.linguacap.learning.GridGames.Entry;

/**
 * Stadt, Land, Fluss (EVO-159), sans base : testé unitairement.
 * <ul>
 *   <li>Tirage : une lettre parmi celles qui ont une réponse dans assez de colonnes (thèmes des cours,
 *   {@link GridCategories}), au poids des réponses possibles, puis les colonnes de cette lettre (celles qui ont au moins
 *   deux réponses d'abord). Seul, la lettre et les colonnes se tirent sur les mots déjà vus ; tous les mots des cours
 *   jusqu'au niveau sont acceptés.</li>
 *   <li>Validation : une seule fonction, {@link #judge} — comparaison sans majuscules, article facultatif, ä ö ü ß écrits
 *   ae oe ue ss, pluriel du cours accepté ; un article faux est signalé sans retirer de points ; un mot à une lettre près
 *   (deux dès 9 lettres) reçoit « presque », sans point.</li>
 *   <li>Seul : 10 points par mot accepté. En direct, barème classique entre les joueurs qui ont terminé
 *   ({@link #classic}) : 20 points seul à trouver un mot dans la colonne, 10 pour un mot que personne d'autre n'a donné,
 *   5 pour un mot partagé.</li>
 * </ul>
 */
final class StadtLandFluss {
    static final String ACCEPTED = "accepted";
    static final String NEAR = "near";
    static final String LETTER = "letter";
    static final String UNKNOWN = "unknown";
    static final String EMPTY = "empty";

    /** Motifs du barème classique (direct) : seul, mot différent, mot partagé, rien ; « solo » sans adversaire. */
    static final String ALONE = "alone";
    static final String UNIQUE = "unique";
    static final String SHARED = "shared";
    static final String NONE = "none";
    static final String SOLO = "solo";
    static final int ALONE_POINTS = 20;
    static final int UNIQUE_POINTS = 10;
    static final int SHARED_POINTS = 5;

    /** Lettres jamais tirées : trop peu de noms des cours y commencent. */
    private static final Set<Character> RARE = Set.of('Q', 'X', 'Y', 'C', 'J');

    private StadtLandFluss() {}

    // ---------------------------------------------------------------------------------------------------------------
    // Mots des colonnes

    /** Mot d'un réservoir dans une colonne : nom du cours (article et mot identiques à la liste de la colonne). */
    record Member(Entry entry, boolean drawable) {}

    /** Mots de chaque colonne dans ces réservoirs (le premier gagne : même ordre que le cours), vus ou non. */
    static Map<String, List<Member>> members(Collection<GamePools.Pool> pools, Set<String> seen) {
        return members(pools, seen, Set.of());
    }

    /** Mots de chaque colonne, sans les mots des cours masqués par l'équipe (EVO-160 : identités du lexique). */
    static Map<String, List<Member>> members(Collection<GamePools.Pool> pools, Set<String> seen, Set<String> hidden) {
        Map<String, Map<String, Member>> byCategory = new LinkedHashMap<>();
        for (Category category : GridCategories.ALL) byCategory.put(category.id(), new LinkedHashMap<>());
        for (GamePools.Pool pool : pools) {
            for (GamePools.Word word : pool.words()) {
                if (word.article() == null || word.word() == null || word.translation() == null) continue;
                if (!hidden.isEmpty() && hidden.contains(Lexicon.identity(SortGames.nfc(word.word()).strip(), word.article()))) {
                    continue;
                }
                String text = SortGames.nfc(word.article()).strip() + " " + SortGames.nfc(word.word()).strip();
                boolean drawable = GridGames.seen(pool, word, seen);
                for (Category category : GridCategories.ALL) {
                    if (!category.members().contains(text)) continue;
                    String key = key(word.word());
                    Map<String, Member> known = byCategory.get(category.id());
                    Member before = known.get(key);
                    if (before == null) {
                        known.put(key, new Member(new Entry(SortGames.nfc(word.word()).strip(), word.article(),
                                plural(word.plural()), word.translation(), word.translationEn()), drawable));
                    } else if (drawable && !before.drawable()) {
                        known.put(key, new Member(before.entry(), true));
                    }
                }
            }
        }
        Map<String, List<Member>> result = new LinkedHashMap<>();
        byCategory.forEach((id, known) -> result.put(id, List.copyOf(known.values())));
        return result;
    }

    private static String plural(String value) {
        if (value == null || value.isBlank() || value.contains("(") || value.equals("-") || value.equals("–")) return null;
        return SortGames.nfc(value).strip();
    }

    /** Lettre d'un mot : la première, Ä Ö Ü comptées comme A O U. */
    static char letter(String word) {
        if (word == null || word.isEmpty()) return ' ';
        char first = Character.toUpperCase(SortGames.nfc(word).charAt(0));
        return switch (first) {
            case 'Ä' -> 'A';
            case 'Ö' -> 'O';
            case 'Ü' -> 'U';
            default -> first;
        };
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tirage

    /**
     * Lettre et colonnes d'une manche (éléments sans identifiant) : {@code wanted} colonnes, {@code min} au moins ; null
     * si aucune lettre n'a de réponse dans assez de colonnes.
     */
    static List<Item> draw(Collection<GamePools.Pool> pools, Set<String> seen, int wanted, int min, Random random) {
        return draw(pools, seen, Lexicon.Extras.NONE, null, wanted, min, random);
    }

    /**
     * Tirage avec le lexique LinguaKlar (EVO-160) : la lettre et les colonnes se tirent toujours sur les mots des cours ;
     * chaque colonne accepte en plus (grid.lexicon) les mots actifs du lexique de son thème jusqu'au niveau
     * ({@code levelCode} : celui du tirage) ; les mots des cours masqués par l'équipe ne comptent plus.
     */
    static List<Item> draw(Collection<GamePools.Pool> pools, Set<String> seen, Lexicon.Extras extras, String levelCode,
                           int wanted, int min, Random random) {
        Lexicon.Extras rows = extras == null ? Lexicon.Extras.NONE : extras;
        Map<String, List<Member>> members = members(pools, seen, Lexicon.hidden(rows));
        // Mots du lexique avec un thème (lignes de l'équipe, signalements acceptés, mots des cours complétés) ; sans ligne
        // en base, aucun : les colonnes restent celles des cours.
        List<Lexicon.Word> themed = rows.rows().isEmpty() || levelCode == null ? List.of()
                : Lexicon.words(pools, null, rows, levelCode, false).stream().filter(word -> !word.themes().isEmpty()).toList();
        List<Category> open = GridCategories.ALL.stream()
                .filter(category -> members.get(category.id()).size() >= GridCategories.MIN_WORDS).toList();
        if (open.size() < min) return null;
        // Réponses tirables par lettre et par colonne.
        Map<Character, Map<String, Integer>> byLetter = new LinkedHashMap<>();
        for (Category category : open) {
            for (Member member : members.get(category.id())) {
                if (!member.drawable()) continue;
                char letter = letter(member.entry().word());
                if (letter < 'A' || letter > 'Z' || RARE.contains(letter)) continue;
                byLetter.computeIfAbsent(letter, key -> new LinkedHashMap<>()).merge(category.id(), 1, Integer::sum);
            }
        }
        int target = wanted;
        List<Character> letters = new ArrayList<>();
        while (letters.isEmpty() && target >= min) {
            int columns = target;
            byLetter.forEach((letter, counts) -> {
                if (counts.size() >= columns) letters.add(letter);
            });
            if (letters.isEmpty()) target--;
        }
        if (letters.isEmpty()) return null;
        Collections.sort(letters);
        // Poids : réponses possibles des colonnes (trois au plus par colonne), pour préférer les lettres riches.
        int total = 0;
        int[] weights = new int[letters.size()];
        for (int index = 0; index < letters.size(); index++) {
            int weight = 0;
            for (int count : byLetter.get(letters.get(index)).values()) weight += Math.min(count, 3);
            weights[index] = weight;
            total += weight;
        }
        int roll = random.nextInt(Math.max(1, total));
        char letter = letters.get(0);
        for (int index = 0; index < letters.size(); index++) {
            if (roll < weights[index]) {
                letter = letters.get(index);
                break;
            }
            roll -= weights[index];
        }
        Map<String, Integer> counts = byLetter.get(letter);
        List<String> rich = new ArrayList<>();
        List<String> thin = new ArrayList<>();
        for (Category category : open) {
            Integer count = counts.get(category.id());
            if (count == null) continue;
            (count >= 2 ? rich : thin).add(category.id());
        }
        Collections.shuffle(rich, random);
        Collections.shuffle(thin, random);
        List<String> chosen = new ArrayList<>(rich);
        chosen.addAll(thin);
        Set<String> kept = new HashSet<>(chosen.subList(0, Math.min(target, chosen.size())));
        List<Item> items = new ArrayList<>();
        String shown = String.valueOf(letter);
        for (Category category : open) {
            if (!kept.contains(category.id())) continue;
            List<Entry> accepted = new ArrayList<>();
            for (Member member : members.get(category.id())) {
                if (letter(member.entry().word()) == letter) accepted.add(member.entry());
            }
            accepted.sort(Comparator.comparing(entry -> GridGames.fold(entry.word())));
            Set<String> known = new HashSet<>();
            accepted.forEach(entry -> known.add(key(entry.word())));
            List<Entry> lexicon = themed.isEmpty() ? List.of() : Lexicon.column(themed, category.id(), letter, known);
            items.add(Item.grid(category.german(), category.french(), category.english(), category.id(), shown, null,
                    GridGames.Grid.words(accepted, lexicon)));
        }
        return items.size() >= min ? List.copyOf(items) : null;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Validation

    /** Verdict d'un mot écrit : statut, mot du cours reconnu (ou proche), remarque à montrer (null sans remarque). */
    record Judgement(String status, Entry entry, String note) {
        boolean accepted() {
            return ACCEPTED.equals(status);
        }
    }

    /**
     * Seule validation d'un mot écrit dans une colonne, dans cet ordre : 1. vide : empty ; 2. autre lettre : letter ;
     * 3. mot du cours de la colonne (sans majuscules, article facultatif, ä ö ü ß ou ae oe ue ss, singulier ou pluriel) :
     * accepted, avec une remarque si l'article écrit est faux ; 3 bis (EVO-160) : mot actif du lexique LinguaKlar de ce
     * thème (grid.lexicon, figé au tirage), de même ; 4. à une lettre près (deux dès 9 lettres) : near ; sinon unknown. Un
     * mot near ou unknown peut être signalé « ce mot existe » à la fin ({@link #reportable}).
     */
    static Judgement judge(Item column, String typed) {
        String text = GridGames.clean(typed == null ? "" : typed);
        if (text.isEmpty()) return new Judgement(EMPTY, null, null);
        String lower = text.toLowerCase(Locale.GERMAN);
        if (GameRules.isArticle(lower)) return new Judgement(EMPTY, null, null);
        String article = null;
        String rest = lower;
        int space = lower.indexOf(' ');
        if (space > 0 && GameRules.isArticle(lower.substring(0, space))) {
            article = lower.substring(0, space);
            rest = lower.substring(space + 1).strip();
        }
        if (rest.isEmpty()) return new Judgement(EMPTY, null, null);
        String letter = column.context() == null ? "" : column.context();
        if (letter(rest) != (letter.isEmpty() ? ' ' : letter.charAt(0))) {
            return new Judgement(LETTER, null, "Le mot doit commencer par la lettre " + letter + ".");
        }
        String folded = GridGames.fold(rest);
        List<Entry> words = column.grid() == null || column.grid().words() == null ? List.of() : column.grid().words();
        // 3. Mots des cours de la colonne.
        Judgement found = accepted(words, folded, article);
        if (found != null) return found;
        // 3 bis (EVO-160). Mots actifs du lexique LinguaKlar de ce thème (équipe, signalements acceptés), figés au tirage.
        List<Entry> lexicon = column.grid() == null ? List.of() : column.grid().extra();
        found = accepted(lexicon, folded, article);
        if (found != null) return found;
        // 4. Presque, ou inconnu (un mot inconnu peut être signalé « ce mot existe » à la fin de la partie).
        List<Entry> all = new ArrayList<>(words);
        all.addAll(lexicon);
        Entry near = null;
        for (Entry entry : all) {
            String target = GridGames.fold(entry.word());
            int allowed = target.length() >= 9 ? 2 : target.length() >= 4 ? 1 : 0;
            if (allowed > 0 && GameRules.editDistance(folded, target) <= allowed) {
                near = entry;
                break;
            }
        }
        if (near != null) return new Judgement(NEAR, near, "Presque : " + near.text() + ".");
        return new Judgement(UNKNOWN, null, "Ce mot n’est pas dans les mots des cours pour cette colonne.");
    }

    /** Mot accepté parmi ces mots (singulier ou pluriel, article facultatif), remarque si l'article écrit est faux. */
    private static Judgement accepted(List<Entry> words, String folded, String article) {
        for (Entry entry : words) {
            boolean singular = GridGames.fold(entry.word()).equals(folded);
            boolean plural = entry.plural() != null && GridGames.fold(entry.plural()).equals(folded);
            if (!singular && !plural) continue;
            // Article écrit : celui du singulier, ou « die » pour le pluriel (der Koffer, die Koffer).
            boolean articleRight = article == null || singular && article.equals(entry.article())
                    || plural && "die".equals(article);
            String note = articleRight ? null
                    : "Attention à l’article : " + (singular ? entry.text() : "die " + entry.plural()) + ".";
            return new Judgement(ACCEPTED, entry, note);
        }
        return null;
    }

    /** Verdict qui peut se signaler « ce mot existe » (EVO-160) : un mot de la bonne lettre refusé (inconnu ou presque). */
    static boolean reportable(Judgement judgement) {
        return judgement != null && (UNKNOWN.equals(judgement.status()) || NEAR.equals(judgement.status()));
    }

    /** Mot écrit sans son article (« die Hand » → « Hand »), nettoyé ; null s'il est vide. */
    static String bare(String typed) {
        String text = GridGames.clean(typed == null ? "" : typed);
        if (text.isEmpty()) return null;
        int space = text.indexOf(' ');
        if (space > 0 && GameRules.isArticle(text.substring(0, space).toLowerCase(Locale.GERMAN))) {
            text = text.substring(space + 1).strip();
        }
        return text.isEmpty() ? null : text;
    }

    /** Clé d'un mot reconnu (même mot au singulier ou au pluriel). */
    static String key(String word) {
        return GridGames.fold(SortGames.nfc(word).strip());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Bilan

    /**
     * Réponses retenues : colonne connue, première réponse de chaque colonne, texte non vide ; celles d'après 120,5 s sont
     * ignorées (drapeau late).
     */
    static Map<String, Answer> kept(List<Item> items, List<Answer> answers, Set<String> flags) {
        Map<String, Answer> kept = new LinkedHashMap<>();
        if (answers == null) return kept;
        if (answers.size() > GameRules.MAX_ANSWERS) throw org.linguacap.common.HttpError.badRequest("Trop de réponses pour cette manche.");
        Set<String> known = new HashSet<>();
        items.forEach(item -> known.add(item.id()));
        for (Answer answer : answers) {
            if (answer == null || answer.itemId() == null || !known.contains(answer.itemId())) continue;
            if (kept.containsKey(answer.itemId())) continue;
            String text = text(answer.answer());
            if (text == null || GridGames.clean(text).isEmpty()) continue;
            long at = answer.atMs() == null ? 0 : Math.max(0, answer.atMs());
            if (at > GridGames.CATEGORY_CUTOFF_MS) {
                flags.add(GameRules.LATE);
                continue;
            }
            kept.put(answer.itemId(), new Answer(answer.itemId(), answer.answer(), null, at));
        }
        return kept;
    }

    /**
     * Bilan d'une manche seule : 10 points par mot accepté ; correction de chaque colonne avec ses réponses possibles.
     * too_fast : moins de 250 ms entre deux mots acceptés (ou depuis le début) ; l'instant d'une réponse est celui de sa
     * dernière frappe, et une lettre tapée juste après être passé à la colonne suivante ne compte pas.
     */
    static GameRules.Outcome outcome(List<Item> items, List<Answer> answers, Long declaredMs, long elapsedMs) {
        Set<String> flags = new LinkedHashSet<>();
        long duration = GameRules.duration(GameRules.CATEGORIES, declaredMs, elapsedMs, flags);
        Map<String, Answer> kept = kept(items, answers, flags);
        int correct = 0;
        List<Long> instants = new ArrayList<>();
        List<GameRules.Detail> details = new ArrayList<>();
        for (Item item : items) {
            Answer answer = kept.get(item.id());
            String typed = answer == null ? null : text(answer.answer());
            Judgement judgement = judge(item, typed);
            if (judgement.accepted()) {
                correct++;
                instants.add(answer.atMs());
            }
            String given = typed == null ? null : GridGames.shorten(GridGames.clean(typed), GridGames.MAX_WORD_TEXT);
            details.add(new GameRules.Detail(item.id(), judgement.accepted(),
                    judgement.accepted() ? null : judgement.entry() == null ? null : judgement.entry().text(),
                    given == null || given.isEmpty() ? null : given, judgement.note(),
                    judgement.accepted() ? GridGames.POINTS : 0, answers(item), null, null,
                    reportable(judgement) ? Boolean.TRUE : null));
        }
        instants.sort(Long::compare);
        GameRules.tooFast(instants, flags);
        return new GameRules.Outcome(GridGames.POINTS * correct, GridGames.POINTS * items.size(), correct, items.size(),
                duration, List.copyOf(flags), List.copyOf(details));
    }

    /** Réponses possibles d'une colonne, montrées à la fin. */
    static List<GridGames.GridWord> answers(Item item) {
        if (item.grid() == null || item.grid().words() == null) return List.of();
        if (item.grid().extra().isEmpty()) return item.grid().words().stream().map(GridGames.GridWord::of).toList();
        // EVO-160 : les mots du lexique de la colonne avec ceux des cours, dans l'ordre alphabétique.
        List<Entry> all = new ArrayList<>(item.grid().words());
        all.addAll(item.grid().extra());
        all.sort(Comparator.comparing(entry -> GridGames.fold(entry.word())));
        return all.stream().map(GridGames.GridWord::of).toList();
    }

    /**
     * Avancement en direct : colonnes remplies seulement (le score reste caché jusqu'à la fin de la course, pour qu'aucun
     * joueur ne puisse essayer des mots).
     */
    static LiveRaceRules.Progress progress(List<Item> items, List<Answer> answers) {
        Map<String, Answer> kept = kept(items, answers, new LinkedHashSet<>());
        return new LiveRaceRules.Progress(kept.size(), 0, 0, 0, null);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Barème classique (direct)

    /** Case d'un joueur pour une colonne : mot du cours reconnu (jamais le texte écrit), points et motif. */
    record Mark(String itemId, String word, int points, String reason) {}

    /**
     * Barème classique entre les joueurs qui ont terminé (réponses gardées de chaque manche) : dans chaque colonne, 20
     * points au joueur seul à avoir un mot accepté, sinon 10 pour un mot que personne d'autre n'a donné et 5 pour un mot
     * partagé ; 0 sans mot accepté. Avec un seul joueur, le barème du jeu seul (10 par mot, motif solo).
     */
    static Map<UUID, List<Mark>> classic(List<Item> items, Map<UUID, JsonNode> answersByPlayer) {
        Map<UUID, Map<String, Entry>> found = new LinkedHashMap<>();
        for (Map.Entry<UUID, JsonNode> player : answersByPlayer.entrySet()) {
            Map<String, Answer> kept = kept(items, LiveRaceRules.answers(player.getValue()), new LinkedHashSet<>());
            Map<String, Entry> words = new HashMap<>();
            for (Item item : items) {
                Answer answer = kept.get(item.id());
                if (answer == null) continue;
                Judgement judgement = judge(item, text(answer.answer()));
                if (judgement.accepted()) words.put(item.id(), judgement.entry());
            }
            found.put(player.getKey(), words);
        }
        boolean alone = found.size() < 2;
        Map<UUID, List<Mark>> marks = new LinkedHashMap<>();
        for (UUID player : found.keySet()) marks.put(player, new ArrayList<>());
        for (Item item : items) {
            Map<String, Integer> uses = new HashMap<>();
            int finders = 0;
            for (Map<String, Entry> words : found.values()) {
                Entry entry = words.get(item.id());
                if (entry == null) continue;
                finders++;
                uses.merge(key(entry.word()), 1, Integer::sum);
            }
            for (Map.Entry<UUID, Map<String, Entry>> player : found.entrySet()) {
                Entry entry = player.getValue().get(item.id());
                Mark mark;
                if (entry == null) mark = new Mark(item.id(), null, 0, NONE);
                else if (alone) mark = new Mark(item.id(), entry.text(), GridGames.POINTS, SOLO);
                else if (finders == 1) mark = new Mark(item.id(), entry.text(), ALONE_POINTS, ALONE);
                else if (uses.getOrDefault(key(entry.word()), 0) > 1) mark = new Mark(item.id(), entry.text(), SHARED_POINTS, SHARED);
                else mark = new Mark(item.id(), entry.text(), UNIQUE_POINTS, UNIQUE);
                marks.get(player.getKey()).add(mark);
            }
        }
        Map<UUID, List<Mark>> result = new LinkedHashMap<>();
        marks.forEach((player, list) -> result.put(player, List.copyOf(list)));
        return result;
    }

    static String text(JsonNode node) {
        if (node == null || node.isNull() || !node.isTextual()) return null;
        String value = node.asText();
        return value.length() > GameRules.MAX_TEXT ? value.substring(0, GameRules.MAX_TEXT) : value;
    }
}
