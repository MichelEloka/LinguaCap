package org.linguacap.learning;

import java.text.Normalizer;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.Cefr;
import org.linguacap.learning.GridGames.Entry;

/**
 * Lexique LinguaKlar d'un niveau (EVO-160), sans base : testé unitairement. Original, sans aucune liste extérieure
 * (dictionnaire, liste de fréquence, corpus) : il réunit
 * <ol>
 *   <li>les mots des cours publiés du niveau et des niveaux d'avant (réservoir des jeux, {@link GamePools}), avec les
 *   seules formes que ces cours donnent (pluriel d'un nom, participe, prétérit et présent d'un verbe) — jamais une forme
 *   construite ;</li>
 *   <li>les mots ajoutés par l'équipe (source {@link #TEAM}) ;</li>
 *   <li>les mots signalés « ce mot existe » par un élève et acceptés par l'équipe (source {@link #REPORT}).</li>
 * </ol>
 * Une ligne de source {@link #COURSE} ne recopie pas le cours : elle masque un mot des cours ou lui donne des thèmes de
 * Stadt, Land, Fluss ({@link GridCategories}, liste fermée). Un mot masqué ne compte plus dans les jeux de lettres ni, par
 * le lexique, dans Stadt, Land, Fluss.
 *
 * <p>Recherche partagée par les deux validations des mots écrits ({@link LetterGames#judge} et
 * {@link StadtLandFluss#judge}) : {@link #same} (même mot sans tenir compte des majuscules, ä ö ü ß écrits ae oe ue ss) et
 * {@link #fits} (lettres d'un tirage, chacune au plus autant de fois qu'elle y est, ä ö ü ß lettres à part entière).
 */
final class Lexicon {
    static final String COURSE = "course";
    static final String TEAM = "team";
    static final String REPORT = "report";
    static final String ACTIVE = "active";
    static final String HIDDEN = "hidden";
    static final List<String> SOURCES = List.of(COURSE, TEAM, REPORT);
    static final List<String> STATES = List.of(ACTIVE, HIDDEN);
    static final List<String> PARTS = List.of("noun", "verb", "adjective", "adverb", "preposition", "conjunction", "pronoun",
            "number", "expression", "other");
    /** Thèmes d'un mot au plus (colonnes de Stadt, Land, Fluss). */
    static final int MAX_THEMES = 6;
    static final int MAX_WORD = 60;
    static final int MAX_TRANSLATION = 120;

    /** Lettres d'un mot des jeux de lettres : a à z, ä, ö, ü, ß (minuscules). */
    private static final Pattern LETTERS = Pattern.compile("[a-zäöüß]+");
    private static final Pattern SPACES = Pattern.compile("\\s+");
    static final String ALPHABET = "abcdefghijklmnopqrstuvwxyzäöüß";

    private Lexicon() {}

    // ---------------------------------------------------------------------------------------------------------------
    // Formes

    /** Ligne du lexique en base : mot de l'équipe, d'un signalement accepté, ou réglage d'un mot des cours. */
    record Row(UUID id, String levelCode, String word, String article, String plural, String partOfSpeech,
               String translation, String translationEn, List<String> themes, String source, String state,
               Instant updatedAt) {
        boolean active() {
            return ACTIVE.equals(state);
        }

        String identity() {
            return Lexicon.identity(word, article);
        }
    }

    /** Lignes du lexique d'une langue (instantané). */
    record Extras(List<Row> rows) {
        static final Extras NONE = new Extras(List.of());

        Extras {
            rows = rows == null ? List.of() : List.copyOf(rows);
        }

        /** Ligne d'un mot (même mot et même article), ou null. */
        Row of(String word, String article) {
            String identity = Lexicon.identity(word, article);
            for (Row row : rows) if (row.identity().equals(identity)) return row;
            return null;
        }

        /** Un mot actif de ce texte (sans tenir compte de l'article) jusqu'au niveau ? */
        boolean knows(String word, String levelCode) {
            String key = key(word);
            for (Row row : rows) {
                if (row.active() && key(row.word()).equals(key) && !COURSE.equals(row.source())
                        && Cefr.rank(row.levelCode()) <= Cefr.rank(levelCode)) {
                    return true;
                }
            }
            return false;
        }
    }

    /**
     * Mot du lexique : entrée (mot, article, pluriel, nature, traductions), niveau où il entre, source, état, thèmes,
     * formes données (la première est le mot lui-même), ligne en base (null pour un mot des cours sans réglage) ;
     * drawable : il peut servir de base à un tirage (mot déjà vu, ou tout le niveau).
     */
    record Word(String word, String article, String plural, String partOfSpeech, String translation, String translationEn,
                String levelCode, String source, String state, List<String> themes, List<String> forms, UUID rowId,
                boolean drawable) {
        String text() {
            return article == null ? word : article + " " + word;
        }

        String identity() {
            return Lexicon.identity(word, article);
        }

        boolean active() {
            return ACTIVE.equals(state);
        }

        boolean noun() {
            return article != null || "noun".equals(partOfSpeech);
        }
    }

    /** Forme écrite d'un mot du lexique : texte (« Häuser »), minuscules, mot dont elle vient. */
    record Form(String text, String lower, Word word) {
        /** Article montré avec la forme : celui du mot au singulier, « die » au pluriel, rien pour une autre forme. */
        String article() {
            if (word.article() == null) return null;
            if (text.equals(word.word())) return word.article();
            return word.plural() != null && text.equals(word.plural()) ? "die" : null;
        }

        /** Forme vue dans une correction (mot et article, traduction, mot dont elle vient s'il est différent). */
        Entry entry() {
            String article = article();
            boolean lemma = text.equals(word.word());
            return new Entry(text, article, null, word.translation(), word.translationEn(), lemma ? null : word.text());
        }
    }

    /** Texte comparable : NFC, espaces réduits, minuscules. */
    static String key(String value) {
        if (value == null) return "";
        return SPACES.matcher(Normalizer.normalize(value, Normalizer.Form.NFC).strip()).replaceAll(" ")
                .toLowerCase(Locale.GERMAN);
    }

    /** Identité d'un mot : texte comparable et article. */
    static String identity(String word, String article) {
        return key(word) + "|" + (article == null ? "" : article);
    }

    /** Texte d'un mot des jeux de lettres : lettres seules (a à z, ä ö ü ß), sinon null. */
    static String letters(String value) {
        if (value == null) return null;
        String lower = Normalizer.normalize(value, Normalizer.Form.NFC).strip().toLowerCase(Locale.GERMAN);
        return LETTERS.matcher(lower).matches() ? lower : null;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Construction

    /**
     * Mots du lexique jusqu'au niveau : mots des cours de ces réservoirs (un mot vu à deux niveaux entre au premier),
     * réglages et mots des lignes en base (niveau jusqu'à {@code levelCode}) ; {@code withHidden} : mots masqués compris
     * (administration), sinon les seuls mots actifs. seen : clés des mots déjà vus (null : tout le niveau) ; seul un mot
     * des cours vu sert de base à un tirage, un mot de l'équipe seulement sur tout le niveau.
     */
    static List<Word> words(Collection<GamePools.Pool> pools, Set<String> seen, Extras extras, String levelCode,
                            boolean withHidden) {
        int top = Cefr.rank(levelCode);
        Extras rows = extras == null ? Extras.NONE : extras;
        Map<String, Word> byIdentity = new LinkedHashMap<>();
        List<GamePools.Pool> ordered = new ArrayList<>(pools == null ? List.of() : pools);
        ordered.sort(java.util.Comparator.comparingInt(pool -> Cefr.rank(pool.levelCode())));
        Set<Object> versions = new LinkedHashSet<>();
        for (GamePools.Pool pool : ordered) {
            if (pool == null || Cefr.rank(pool.levelCode()) > top || !versions.add(pool.versionId() == null ? pool : pool.versionId())) {
                continue;
            }
            for (GamePools.Word word : pool.words()) {
                if (word.word() == null || word.translation() == null || word.word().isBlank()) continue;
                String text = SortGames.nfc(word.word()).strip();
                String article = GameRules.isArticle(word.article()) ? word.article() : null;
                String identity = identity(text, article);
                boolean drawable = GridGames.seen(pool, word, seen);
                Word before = byIdentity.get(identity);
                if (before != null) {
                    if (drawable && !before.drawable()) byIdentity.put(identity, drawable(before));
                    continue;
                }
                String part = PARTS.contains(word.partOfSpeech()) ? word.partOfSpeech() : article != null ? "noun" : "other";
                String plural = plural(word.plural());
                byIdentity.put(identity, new Word(text, article, plural, part, word.translation(), word.translationEn(),
                        pool.levelCode(), COURSE, ACTIVE, List.of(), courseForms(text, plural, word.verb()), null, drawable));
            }
        }
        for (Row row : rows.rows()) {
            if (row.levelCode() == null) continue;
            Word known = byIdentity.get(row.identity());
            if (COURSE.equals(row.source()) || known != null && COURSE.equals(known.source())) {
                // Réglage d'un mot des cours : état et thèmes ; le mot du cours garde son texte et ses traductions.
                if (known == null) continue;
                byIdentity.put(row.identity(), new Word(known.word(), known.article(), known.plural(), known.partOfSpeech(),
                        known.translation(), known.translationEn(), known.levelCode(), known.source(),
                        row.active() ? known.state() : HIDDEN, themes(row.themes()), known.forms(), row.id(), known.drawable()));
                continue;
            }
            if (Cefr.rank(row.levelCode()) > top) continue;
            String word = SortGames.nfc(row.word()).strip();
            String plural = plural(row.plural());
            byIdentity.put(row.identity(), new Word(word, row.article(), plural, row.partOfSpeech(), row.translation(),
                    row.translationEn(), row.levelCode(), row.source(), row.state(), themes(row.themes()),
                    rowForms(word, plural), row.id(), seen == null));
        }
        List<Word> result = new ArrayList<>();
        for (Word word : byIdentity.values()) if (withHidden || word.active()) result.add(word);
        return List.copyOf(result);
    }

    private static Word drawable(Word word) {
        return new Word(word.word(), word.article(), word.plural(), word.partOfSpeech(), word.translation(),
                word.translationEn(), word.levelCode(), word.source(), word.state(), word.themes(), word.forms(),
                word.rowId(), true);
    }

    /** Pluriel donné par un cours ou par l'équipe : un mot écrit, sinon rien (« - », « (pas de pluriel) »). */
    static String plural(String value) {
        if (value == null || value.isBlank() || value.contains("(") || value.equals("-") || value.equals("–")) return null;
        String clean = SortGames.nfc(value).strip();
        if (clean.startsWith("die ")) clean = clean.substring(4).strip();
        return clean.isEmpty() || clean.contains(" ") ? null : clean;
    }

    /** Formes données par un cours : le mot, son pluriel, les formes du verbe écrites dans la note (un mot chacune). */
    static List<String> courseForms(String word, String plural, GamePools.Verb verb) {
        Set<String> forms = new LinkedHashSet<>();
        forms.add(word);
        if (plural != null) forms.add(plural);
        if (verb != null) {
            add(forms, verb.participle());
            add(forms, verb.preterite());
            if (verb.present() != null) verb.present().values().forEach(form -> add(forms, form));
        }
        return List.copyOf(forms);
    }

    private static List<String> rowForms(String word, String plural) {
        return plural == null ? List.of(word) : List.of(word, plural);
    }

    private static void add(Set<String> forms, String value) {
        if (value == null) return;
        String clean = SortGames.nfc(value).strip();
        if (!clean.isEmpty() && !clean.contains(" ")) forms.add(clean);
    }

    /** Thèmes connus seulement (GridCategories), sans doublon, dans l'ordre des colonnes. */
    static List<String> themes(Collection<String> values) {
        if (values == null || values.isEmpty()) return List.of();
        List<String> kept = new ArrayList<>();
        for (GridCategories.Category category : GridCategories.ALL) {
            if (values.contains(category.id())) kept.add(category.id());
        }
        return List.copyOf(kept);
    }

    /** Formes des jeux de lettres de ces mots (lettres seules), la première venue l'emportant pour un même texte. */
    static List<Form> forms(Collection<Word> words) {
        Map<String, Form> byLower = new LinkedHashMap<>();
        for (Word word : words) {
            if (!word.active()) continue;
            for (String form : word.forms()) {
                String lower = letters(form);
                if (lower == null) continue;
                byLower.putIfAbsent(lower, new Form(form, lower, word));
            }
        }
        return List.copyOf(byLower.values());
    }

    /**
     * Mots du lexique d'une colonne de Stadt, Land, Fluss pour une lettre : mots actifs de ce thème qui ne sont pas déjà
     * des mots des cours de la colonne ({@code known} : clés des mots du cours), triés.
     */
    static List<Entry> column(Collection<Word> words, String theme, char letter, Set<String> known) {
        List<Entry> entries = new ArrayList<>();
        Set<String> taken = new LinkedHashSet<>(known);
        for (Word word : words) {
            // Les colonnes rangent des noms (avec leur article), comme les mots des cours.
            if (!word.active() || word.article() == null || !word.themes().contains(theme)) continue;
            if (StadtLandFluss.letter(word.word()) != letter) continue;
            String key = StadtLandFluss.key(word.word());
            if (!taken.add(key)) continue;
            entries.add(new Entry(word.word(), word.article(), word.plural(), word.translation(), word.translationEn()));
        }
        entries.sort(java.util.Comparator.comparing(entry -> GridGames.fold(entry.word())));
        return List.copyOf(entries);
    }

    /** Identités des mots masqués (mots des cours retirés des colonnes de Stadt, Land, Fluss). */
    static Set<String> hidden(Extras extras) {
        Set<String> hidden = new LinkedHashSet<>();
        if (extras == null) return hidden;
        for (Row row : extras.rows()) if (!row.active()) hidden.add(row.identity());
        return hidden;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Lettres d'un tirage

    /** Index d'une lettre dans {@link #ALPHABET}, -1 sinon. */
    static int index(char letter) {
        return ALPHABET.indexOf(letter);
    }

    /** Lettres d'un mot en lettres seules (minuscules) : nombre de chaque lettre, null s'il a un autre caractère. */
    static int[] counts(String lower) {
        if (lower == null) return null;
        int[] counts = new int[ALPHABET.length()];
        for (int at = 0; at < lower.length(); at++) {
            int index = index(lower.charAt(at));
            if (index < 0) return null;
            counts[index]++;
        }
        return counts;
    }

    /** Toutes les lettres de {@code part} sont-elles dans {@code whole} (chacune au plus autant de fois) ? */
    static boolean within(int[] part, int[] whole) {
        for (int index = 0; index < part.length; index++) if (part[index] > whole[index]) return false;
        return true;
    }

    /**
     * Le mot écrit (minuscules) se forme-t-il avec les lettres du tirage ? Chaque lettre au plus autant de fois qu'elle y
     * est ; ä ö ü ß sont des lettres à part entière, mais « ae », « oe », « ue », « ss » écrits se lisent ä, ö, ü, ß
     * quand le tirage a cette lettre (clavier sans trémas) ; {@code exact} : toutes les lettres, chacune une fois.
     */
    static boolean fits(String typed, int[] draw, boolean exact) {
        if (typed == null || draw == null || typed.isEmpty() || typed.length() > 40) return false;
        return fits(typed, 0, draw.clone(), exact);
    }

    private static boolean fits(String typed, int at, int[] left, boolean exact) {
        if (at == typed.length()) {
            if (!exact) return true;
            for (int count : left) if (count != 0) return false;
            return true;
        }
        char letter = typed.charAt(at);
        char next = at + 1 < typed.length() ? typed.charAt(at + 1) : ' ';
        char umlaut = digraph(letter, next);
        if (umlaut != 0) {
            int index = index(umlaut);
            if (left[index] > 0) {
                left[index]--;
                if (fits(typed, at + 2, left, exact)) return true;
                left[index]++;
            }
        }
        int index = index(letter);
        if (index < 0 || left[index] == 0) return false;
        left[index]--;
        boolean fits = fits(typed, at + 1, left, exact);
        left[index]++;
        return fits;
    }

    /** ä pour « ae », ö pour « oe », ü pour « ue », ß pour « ss » ; 0 sinon. */
    private static char digraph(char letter, char next) {
        if (letter == 'a' && next == 'e') return 'ä';
        if (letter == 'o' && next == 'e') return 'ö';
        if (letter == 'u' && next == 'e') return 'ü';
        if (letter == 's' && next == 's') return 'ß';
        return 0;
    }

    /**
     * Même mot (minuscules des deux côtés) : identique, ou écrit avec « ae », « oe », « ue », « ss » à la place de ä, ö,
     * ü, ß de la forme (« baer » pour « bär », « strasse » pour « straße »).
     */
    static boolean same(String typed, String form) {
        if (typed == null || form == null) return false;
        int i = 0;
        int j = 0;
        while (i < typed.length() && j < form.length()) {
            char t = typed.charAt(i);
            char f = form.charAt(j);
            if (t == f) {
                i++;
                j++;
                continue;
            }
            char next = i + 1 < typed.length() ? typed.charAt(i + 1) : ' ';
            if (digraph(t, next) == f) {
                i += 2;
                j++;
                continue;
            }
            return false;
        }
        return i == typed.length() && j == form.length();
    }
}
