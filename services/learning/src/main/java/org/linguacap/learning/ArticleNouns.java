package org.linguacap.learning;

import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.linguacap.learning.CardRules.Content;

/**
 * Der, die, das chrono (EVO-147) : noms admis au tirage, sans base (testé unitairement). Un nom n'entre dans une manche
 * que si son article ne fait aucun doute :
 * <ul>
 *   <li>un seul mot (traits d'union permis : die B1-Prüfung), commençant par une majuscule, sans sigle ni espace,
 *   40 caractères au plus, avec der, die ou das ;</li>
 *   <li>pas un nom qui ne s'emploie qu'au pluriel (die Eltern, die Kopfschmerzen, die Nebenkosten) : liste des pluriels
 *   courants (aussi en fin de nom composé), ou nom en die sans pluriel dont la traduction est au pluriel (« les … ») et
 *   dont la terminaison n'est pas celle d'un féminin singulier (die Kleidung, « les vêtements », reste) ;</li>
 *   <li>pas un adjectif ou un participe employé comme nom (der Bekannte, die Befragte, der Auszubildende) ni un nom des
 *   deux genres selon la personne (der ou die Azubi) : l'article dépend de la personne désignée ;</li>
 *   <li>pas un nom à deux genres admis (der ou das Teil, der ou das Joghurt, der ou das Liter, die ou das E-Mail) ;</li>
 *   <li>pas un mot écrit avec deux articles différents dans les contenus de la manche (der See, die See).</li>
 * </ul>
 * Les homonymes que la traduction distingue (das Gehalt, « le salaire ») restent : la traduction est montrée.
 */
final class ArticleNouns {
    /** Nom d’un seul mot, traits d’union permis (die B1-Prüfung ; das Make-up exclu : minuscule après le trait). */
    static final Pattern NOUN = Pattern.compile("(?U)\\p{Lu}[\\p{Ll}ß\\d]*(?:-\\p{Lu}?[\\p{Ll}ß\\d]+)*");
    static final int MAX_WORD = 40;

    /** Pluriels sans singulier courant (ou presque toujours au pluriel), seuls ou en fin de nom composé. */
    private static final List<String> PLURAL_ONLY = List.of("eltern", "geschwister", "leute", "ferien", "kosten", "schmerzen",
            "unterlagen", "beschwerden", "personalien", "flitterwochen", "spesen", "masern", "röteln", "trümmer", "zinsen",
            "einkünfte", "finanzen", "immobilien", "lebensmittel", "möbel", "daten", "pommes", "spaghetti", "shorts", "jeans",
            "alpen", "papiere", "haare", "gebühren", "kenntnisse", "sachen", "klamotten", "wirren", "machenschaften",
            "naturwissenschaften", "geisteswissenschaften", "sozialwissenschaften", "lebensumstände", "verhältnisse",
            "niederlande", "usa");
    /** Terminaisons d'un féminin singulier : un nom en die ainsi terminé n'est pas pris pour un pluriel. */
    private static final List<String> FEMININE_SINGULAR = List.of("ung", "heit", "keit", "schaft", "ion", "tät", "ei", "ie",
            "ik", "ur", "in", "enz", "anz", "nis");
    /** Terminaisons d'un pluriel allemand (pour un nom en die sans pluriel, traduit au pluriel). */
    private static final List<String> PLURAL_ENDINGS = List.of("en", "ern", "er", "n", "s");

    /**
     * Adjectifs et participes employés comme noms, et noms des deux genres selon la personne : seuls ou en fin de nom
     * composé (die Bankangestellte), sauf les mots de moins de six lettres, pris seuls (der Tote, die Alte).
     */
    private static final List<String> BY_PERSON = List.of("angestellte", "beschäftigte", "befragte", "bekannte", "verwandte",
            "erwachsene", "jugendliche", "deutsche", "vorgesetzte", "abgeordnete", "beamte", "arbeitslose", "obdachlose",
            "freiwillige", "gläubige", "geflüchtete", "verletzte", "selbstständige", "selbständige", "pflegebedürftige",
            "betroffene", "beteiligte", "interessierte", "hinterbliebene", "behinderte", "prominente", "verlobte", "geliebte",
            "ehrenamtliche", "zugezogene", "zugewanderte", "verstorbene", "gefangene", "geschiedene", "versicherte",
            "erkrankte", "berufstätige", "minderjährige", "volljährige", "heranwachsende", "auszubildende", "studierende",
            "reisende", "vorsitzende", "alleinerziehende", "lernende", "lehrende", "teilnehmende", "mitarbeitende",
            "überlebende", "anwesende", "suchende", "werktätige", "kranke", "fremde", "liebste", "tote", "alte", "kleine",
            "azubi", "promi");
    private static final int BY_PERSON_SUFFIX = 6;

    /** Noms à deux genres admis (Duden, usage d'Autriche ou de Suisse compris) : jamais dans le tirage. */
    private static final Set<String> TWO_GENDERS = Set.of("teil", "joghurt", "jogurt", "virus", "bonbon", "keks", "laptop",
            "blog", "event", "poster", "ketchup", "curry", "gummi", "radio", "cola", "e-mail", "mail", "sms", "spray", "puzzle",
            "filter", "pyjama", "gulasch", "sellerie", "paprika", "dotter", "single", "download", "match", "taxi", "tram",
            "zubehör", "barock", "abscheu", "dschungel", "cartoon", "sakko", "spargel");
    /** Mesures à deux genres (der ou das Meter, der ou das Liter), seules ou composées (der ou das Kilometer). */
    private static final List<String> TWO_GENDER_ENDINGS = List.of("meter", "liter");

    private ArticleNouns() {}

    /** Nom admis au tirage (sans regarder les autres contenus de la manche). */
    static boolean drawable(String word, String article, String plural, String translation) {
        if (!GameRules.isArticle(article) || word == null || translation == null || translation.isBlank()) return false;
        String noun = SortGames.nfc(word).strip();
        if (noun.length() < 2 || noun.length() > MAX_WORD || !NOUN.matcher(noun).matches()) return false;
        String lower = noun.toLowerCase(Locale.ROOT);
        if (TWO_GENDERS.contains(lower) || TWO_GENDER_ENDINGS.stream().anyMatch(lower::endsWith)) return false;
        if (byPerson(lower)) return false;
        return !pluralOnly(lower, article, plural, translation);
    }

    /** Nom qui ne s'emploie qu'au pluriel (voir la classe). */
    static boolean pluralOnly(String lower, String article, String plural, String translation) {
        if (!"die".equals(article)) return false;
        String last = lower.contains("-") ? lower.substring(lower.lastIndexOf('-') + 1) : lower;
        if (PLURAL_ONLY.stream().anyMatch(last::endsWith)) return true;
        boolean noPlural = plural == null || plural.isBlank() || SortGames.lower(plural.strip()).equals(lower);
        if (!noPlural) return false;
        String meaning = translation.strip().toLowerCase(Locale.ROOT);
        boolean pluralMeaning = meaning.startsWith("les ") || meaning.startsWith("des ");
        return pluralMeaning && PLURAL_ENDINGS.stream().anyMatch(last::endsWith)
                && FEMININE_SINGULAR.stream().noneMatch(last::endsWith);
    }

    private static boolean byPerson(String lower) {
        for (String word : BY_PERSON) {
            if (lower.equals(word) || word.length() >= BY_PERSON_SUFFIX && lower.endsWith(word)) return true;
        }
        return false;
    }

    /** Mots écrits avec deux articles différents dans ces contenus (der See, die See) : aucun des deux n'est tiré. */
    static Set<String> conflicting(Collection<Content> contents) {
        Map<String, String> first = new HashMap<>();
        Set<String> conflicts = new HashSet<>();
        for (Content content : contents) {
            if (content.word() == null || !GameRules.isArticle(content.article())) continue;
            String key = SortGames.lower(SortGames.nfc(content.word()).strip());
            String before = first.putIfAbsent(key, content.article());
            if (before != null && !before.equals(content.article())) conflicts.add(key);
        }
        return conflicts;
    }

    /** Clé d'un nom pour {@link #conflicting(Collection)}. */
    static String key(String word) {
        return SortGames.lower(SortGames.nfc(word).strip());
    }
}
