package org.linguacap.assessment;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Questions sûres des quiz en direct, des quiz LinguaKlar et des parties rapides (EVO-147), sans base (testé
 * unitairement) : une question n'a qu'une bonne réponse possible, et une partie ne pose jamais deux fois la même.
 * <ul>
 *   <li>{@link #closeMeanings} : deux traductions trop proches pour que l'une serve d'intrus à l'autre (même sens, ou un
 *   mot porteur de sens en commun : « aussi » et « également, aussi ») — même règle que les intrus des jeux de cartes
 *   (client, {@code card-games.ts}, {@code closeMeanings}) ;</li>
 *   <li>{@link #genderSafe} : nom dont l'article ne fait aucun doute (ni nom à deux genres, ni adjectif employé comme nom,
 *   ni pluriel seul) — mêmes listes qu'Apprentissage ({@code ArticleNouns}, Der, die, das chrono) ;</li>
 *   <li>{@link #promptKey} : énoncé ramené à sa forme simple (minuscules, espaces, guillemets et ponctuation finale), pour
 *   repérer deux questions identiques venues de la banque et des cours.</li>
 * </ul>
 */
final class LiveSafety {
    private LiveSafety() {}

    /** Petits mots qui ne portent pas le sens d'une traduction (articles, pronoms, prépositions courantes). */
    private static final Set<String> LIGHT_WORDS = Set.of("le", "la", "les", "un", "une", "des", "du", "de", "au", "aux", "en", "et",
            "ou", "se", "pour", "par", "sur", "the", "a", "an", "to", "of", "and", "or", "for", "on", "in");
    private static final Pattern ELISION = Pattern.compile("(?U)(^|[^\\p{L}])(?:l|d|s|j|m|t|n|qu)['’]");
    private static final Pattern SPLIT = Pattern.compile("(?U)[^\\p{L}\\p{N}-]+");

    /** Mots porteurs de sens d'une traduction : minuscules, sans ponctuation ni élision (« l'école » → « école »). */
    static List<String> meaningWords(String text) {
        if (text == null) return List.of();
        String lower = Normalizer.normalize(text, Normalizer.Form.NFC).toLowerCase(Locale.FRENCH);
        List<String> words = new ArrayList<>();
        for (String word : SPLIT.split(ELISION.matcher(lower).replaceAll("$1 "))) {
            String bare = word.replaceAll("^-+|-+$", "");
            if (bare.length() >= 2 && !LIGHT_WORDS.contains(bare)) words.add(bare);
        }
        return words;
    }

    /** Traduction ramenée à sa forme simple : mots porteurs de sens, dans l'ordre. */
    static String meaningKey(String text) {
        return String.join(" ", meaningWords(text));
    }

    /** Deux mots de même racine apparente : égaux, ou l'un commence l'autre dès quatre lettres (« soir », « soirée »). */
    static boolean sameRoot(String a, String b) {
        return a.equals(b) || Math.min(a.length(), b.length()) >= 4 && (a.startsWith(b) || b.startsWith(a));
    }

    /**
     * Deux traductions trop proches pour qu'une serve d'intrus à l'autre : même traduction (forme simple), ou un mot porteur
     * de sens en commun.
     */
    static boolean closeMeanings(String a, String b) {
        if (a == null || b == null || a.isBlank() || b.isBlank()) return false;
        String keyA = meaningKey(a);
        if (!keyA.isEmpty() && keyA.equals(meaningKey(b))) return true;
        if (a.strip().equalsIgnoreCase(b.strip())) return true;
        List<String> other = meaningWords(b);
        return meaningWords(a).stream().anyMatch(word -> other.stream().anyMatch(candidate -> sameRoot(word, candidate)));
    }

    // ——— Article d'un nom ———

    /** Nom d'un seul mot, traits d'union permis (die B1-Prüfung). */
    static final Pattern NOUN = Pattern.compile("(?U)\\p{Lu}[\\p{Ll}ß\\d]*(?:-\\p{Lu}?[\\p{Ll}ß\\d]+)*");
    private static final List<String> PLURAL_ONLY = List.of("eltern", "geschwister", "leute", "ferien", "kosten", "schmerzen",
            "unterlagen", "beschwerden", "personalien", "flitterwochen", "spesen", "masern", "röteln", "trümmer", "zinsen",
            "einkünfte", "finanzen", "immobilien", "lebensmittel", "möbel", "daten", "pommes", "spaghetti", "shorts", "jeans",
            "alpen", "papiere", "haare", "gebühren", "kenntnisse", "sachen", "klamotten", "wirren", "machenschaften",
            "naturwissenschaften", "geisteswissenschaften", "sozialwissenschaften", "lebensumstände", "verhältnisse",
            "niederlande", "usa");
    private static final List<String> FEMININE_SINGULAR = List.of("ung", "heit", "keit", "schaft", "ion", "tät", "ei", "ie",
            "ik", "ur", "in", "enz", "anz", "nis");
    private static final List<String> PLURAL_ENDINGS = List.of("en", "ern", "er", "n", "s");
    private static final List<String> BY_PERSON = List.of("angestellte", "beschäftigte", "befragte", "bekannte", "verwandte",
            "erwachsene", "jugendliche", "deutsche", "vorgesetzte", "abgeordnete", "beamte", "arbeitslose", "obdachlose",
            "freiwillige", "gläubige", "geflüchtete", "verletzte", "selbstständige", "selbständige", "pflegebedürftige",
            "betroffene", "beteiligte", "interessierte", "hinterbliebene", "behinderte", "prominente", "verlobte", "geliebte",
            "ehrenamtliche", "zugezogene", "zugewanderte", "verstorbene", "gefangene", "geschiedene", "versicherte",
            "erkrankte", "berufstätige", "minderjährige", "volljährige", "heranwachsende", "auszubildende", "studierende",
            "reisende", "vorsitzende", "alleinerziehende", "lernende", "lehrende", "teilnehmende", "mitarbeitende",
            "überlebende", "anwesende", "suchende", "werktätige", "kranke", "fremde", "liebste", "tote", "alte", "kleine",
            "azubi", "promi");
    private static final Set<String> TWO_GENDERS = Set.of("teil", "joghurt", "jogurt", "virus", "bonbon", "keks", "laptop",
            "blog", "event", "poster", "ketchup", "curry", "gummi", "radio", "cola", "e-mail", "mail", "sms", "spray", "puzzle",
            "filter", "pyjama", "gulasch", "sellerie", "paprika", "dotter", "single", "download", "match", "taxi", "tram",
            "zubehör", "barock", "abscheu", "dschungel", "cartoon", "sakko", "spargel");
    private static final List<String> TWO_GENDER_ENDINGS = List.of("meter", "liter");

    /** Clé d'un nom (minuscules, forme composée) : deux articles différents pour la même clé rendent le nom douteux. */
    static String nounKey(String word) {
        return word == null ? "" : Normalizer.normalize(word, Normalizer.Form.NFC).strip().toLowerCase(Locale.GERMAN);
    }

    /**
     * Nom dont l'article ne fait aucun doute : un seul mot commençant par une majuscule, ni nom à deux genres admis (der ou
     * das Teil), ni adjectif ou participe employé comme nom (der ou die Bekannte), ni nom qui ne s'emploie qu'au pluriel
     * (die Eltern ; un nom en die traduit au pluriel et terminé comme un pluriel).
     */
    static boolean genderSafe(String word, String article, String translation) {
        if (word == null || !Set.of("der", "die", "das").contains(article)) return false;
        String noun = Normalizer.normalize(word, Normalizer.Form.NFC).strip();
        if (noun.length() < 2 || noun.length() > 40 || !NOUN.matcher(noun).matches()) return false;
        String lower = nounKey(noun);
        if (TWO_GENDERS.contains(lower) || TWO_GENDER_ENDINGS.stream().anyMatch(lower::endsWith)) return false;
        for (String person : BY_PERSON) {
            if (lower.equals(person) || person.length() >= 6 && lower.endsWith(person)) return false;
        }
        if (!"die".equals(article)) return true;
        String last = lower.contains("-") ? lower.substring(lower.lastIndexOf('-') + 1) : lower;
        if (PLURAL_ONLY.stream().anyMatch(last::endsWith)) return false;
        String meaning = translation == null ? "" : translation.strip().toLowerCase(Locale.FRENCH);
        boolean pluralMeaning = meaning.startsWith("les ") || meaning.startsWith("des ");
        return !(pluralMeaning && PLURAL_ENDINGS.stream().anyMatch(last::endsWith)
                && FEMININE_SINGULAR.stream().noneMatch(last::endsWith));
    }

    // ——— Énoncés ———

    private static final Pattern QUOTES = Pattern.compile("[«»“”„\"‹›]");
    private static final Pattern SPACES = Pattern.compile("(?U)\\s+");
    private static final Pattern TRAILING = Pattern.compile("(?U)[\\s.!?…:;]+$");

    /** Énoncé ramené à sa forme simple : deux questions de même clé sont la même question. */
    static String promptKey(String prompt) {
        if (prompt == null) return "";
        String text = Normalizer.normalize(prompt, Normalizer.Form.NFC).replace('’', '\'');
        text = QUOTES.matcher(text).replaceAll(" ");
        text = SPACES.matcher(text).replaceAll(" ").strip();
        return TRAILING.matcher(text).replaceAll("").toLowerCase(Locale.ROOT);
    }
}
