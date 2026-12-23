package org.linguacap.learning;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.linguacap.learning.GameRules.Choice;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.SortGames.Candidate;
import org.linguacap.learning.SortGames.Lexicon;

/**
 * Genre avancé (EVO-158), sans base : le genre d'un nom du cours expliqué par une règle, dans cet ordre — le sens (jours,
 * mois, saisons, moments de la journée, points cardinaux, météo), les terminaisons sûres (-ung, -heit, -keit, -schaft,
 * -tion, -sion, -tät, -ismus, -chen, -lein, -ment), le dernier mot d'un nom composé (un nom du cours, le début étant
 * lui aussi un mot du cours), l'infinitif employé comme nom, le nom en -er tiré d'un verbe, les autres terminaisons
 * (-ling, -ei, -ie, -in, -enz, -anz, -ik, -ur, -tum, -um, -nis, -or, -ist, -eur, -ig) et enfin -e. Un nom n'est retenu
 * que si son article dans le cours confirme la règle, ou s'il fait partie des exceptions courantes citées (der Name, das
 * Auge, der Moment…) ; sinon il n'est pas proposé. Les explications sont écrites pour LinguaKlar.
 */
final class SortGenders {
    static final String ENDING = "ending";
    static final String COMPOUND = "compound";
    static final String MEANING = "meaning";
    static final String VERB = "verb";
    static final String EXCEPTION = "exception";
    static final List<Choice> OPTIONS = List.of(new Choice("der", "der"), new Choice("die", "die"), new Choice("das", "das"));

    /** Un nom d'un seul mot (traits d'union permis), sans sigle ni chiffre. */
    private static final Pattern NOUN = Pattern.compile("(?U)[A-ZÄÖÜ][a-zäöüß]*(?:-[A-ZÄÖÜ]?[a-zäöüß]+)*");

    record Rule(String block, String explanation) {}

    /** Règle d'une terminaison : article attendu, longueur minimale du nom, explication, exceptions courantes. */
    private record Ending(String ending, String article, int min, String explanation, Map<String, String> exceptions,
                          String exceptionLine) {}

    private static final List<Ending> SURE = List.of(
            new Ending("ung", "die", 5, "Les noms en -ung sont toujours féminins.", Map.of(), null),
            new Ending("heit", "die", 5, "Les noms en -heit et -keit sont toujours féminins.", Map.of(), null),
            new Ending("keit", "die", 5, "Les noms en -heit et -keit sont toujours féminins.", Map.of(), null),
            new Ending("schaft", "die", 7, "Les noms en -schaft sont toujours féminins.", Map.of(), null),
            new Ending("tion", "die", 5, "Les noms en -tion et -sion sont toujours féminins.", Map.of(), null),
            new Ending("sion", "die", 5, "Les noms en -tion et -sion sont toujours féminins.", Map.of(), null),
            new Ending("tät", "die", 5, "Les noms en -tät sont toujours féminins.", Map.of(), null),
            new Ending("ismus", "der", 6, "Les noms en -ismus sont toujours masculins.", Map.of(), null),
            new Ending("chen", "das", 5, "Les diminutifs en -chen et -lein sont toujours neutres, même pour une personne (das Mädchen).",
                    Map.of(), null),
            new Ending("lein", "das", 5, "Les diminutifs en -chen et -lein sont toujours neutres, même pour une personne (das Mädchen).",
                    Map.of(), null),
            new Ending("ment", "das", 6, "Les noms en -ment venus du latin sont presque tous neutres.",
                    Map.of("moment", "der", "zement", "der"),
                    "Exception : la plupart des noms en -ment sont neutres, mais der Moment et der Zement sont masculins."));

    private static final List<Ending> OTHER = List.of(
            new Ending("ling", "der", 5, "Les noms en -ling sont toujours masculins.", Map.of(), null),
            new Ending("ei", "die", 5, "Les noms en -ei sont féminins, souvent des lieux de métier (die Bäckerei).", Map.of(), null),
            new Ending("ie", "die", 4, "Les noms en -ie sont presque tous féminins.", Map.of("knie", "das"),
                    "Exception : les noms en -ie sont presque tous féminins, mais das Knie est neutre."),
            new Ending("enz", "die", 5, "Les noms en -enz et -anz sont féminins.", Map.of(), null),
            new Ending("anz", "die", 6, "Les noms en -enz et -anz sont féminins.", Map.of(), null),
            new Ending("ik", "die", 5, "Les noms en -ik sont presque tous féminins.", Map.of(), null),
            new Ending("ur", "die", 5, "Les noms en -ur sont presque tous féminins.", Map.of("abitur", "das"),
                    "Exception : les noms en -ur sont presque tous féminins, mais das Abitur est neutre."),
            new Ending("tum", "das", 6, "Les noms en -tum sont neutres, sauf der Irrtum et der Reichtum.",
                    Map.of("irrtum", "der", "reichtum", "der"),
                    "Exception : les noms en -tum sont neutres, sauf der Irrtum et der Reichtum."),
            new Ending("um", "das", 5, "Les noms en -um venus du latin sont neutres.", Map.of(), null),
            new Ending("or", "der", 5, "Les noms en -or venus du latin sont masculins.", Map.of("labor", "das"),
                    "Exception : les noms en -or sont masculins, mais das Labor est neutre."),
            new Ending("ist", "der", 6, "Les noms de personnes en -ist sont masculins (au féminin : -istin).", Map.of(), null),
            new Ending("eur", "der", 5, "Les noms en -eur venus du français sont masculins.", Map.of(), null),
            new Ending("ig", "der", 5, "Les noms en -ig sont masculins.", Map.of(), null));

    /** Noms en -e masculins : personnes et animaux, puis les autres ; neutres. */
    private static final Set<String> E_PERSONS = Set.of("junge", "kollege", "kunde", "neffe", "experte", "franzose",
            "löwe", "affe", "hase", "bote", "zeuge", "riese", "laie", "pate", "rabe");
    private static final Set<String> E_MASCULINE = Set.of("name", "buchstabe", "gedanke", "glaube", "käse", "friede",
            "wille", "same", "funke");
    private static final Set<String> E_NEUTER = Set.of("auge", "ende", "interesse", "gebäude", "gemüse", "gebirge",
            "getreide", "finale");

    private static final Set<String> DAYS = Set.of("montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag",
            "sonnabend", "sonntag");
    private static final Set<String> MONTHS = Set.of("januar", "februar", "märz", "april", "mai", "juni", "juli", "august",
            "september", "oktober", "november", "dezember");
    private static final Set<String> SEASONS = Set.of("frühling", "sommer", "herbst", "winter");
    private static final Set<String> DAY_PARTS = Set.of("morgen", "vormittag", "mittag", "nachmittag", "abend");
    private static final Set<String> POINTS = Set.of("norden", "süden", "osten", "westen");
    private static final Set<String> WEATHER = Set.of("regen", "schnee", "wind", "nebel", "sturm", "hagel", "frost");
    /** Noms en -er tirés d'un verbe qui ne désignent ni une personne ni un appareil. */
    private static final Set<String> NOT_AGENTS = Set.of("fehler", "schauer", "messer", "kater", "zimmer", "teller");

    private SortGenders() {}

    static List<Candidate> candidates(List<GamePools.Word> words, Lexicon lexicon) {
        List<Candidate> list = new ArrayList<>();
        for (GamePools.Word word : words) {
            if (word.article() == null || word.word() == null || word.translation() == null) continue;
            String noun = SortGames.nfc(word.word()).strip();
            if (noun.length() < 3 || noun.length() > 30 || !NOUN.matcher(noun).matches()) continue;
            Rule rule = rule(noun, word.article(), lexicon);
            if (rule == null) continue;
            list.add(new Candidate("g:" + SortGames.lower(noun), rule.block(), word.article(),
                    Item.sorted(noun, word.article(), word.translation(), word.translationEn(), null, null, OPTIONS,
                            word.article(), word.article() + " " + noun, rule.explanation(), word.example())));
        }
        return list;
    }

    /** Règle qui explique le genre du nom, ou null (aucune règle sûre, ou l'article du cours la contredit). */
    static Rule rule(String noun, String article, Lexicon lexicon) {
        String lower = SortGames.lower(noun);
        String last = lower.contains("-") ? lower.substring(lower.lastIndexOf('-') + 1) : lower;
        Rule meaning = meaning(last, article);
        if (meaning != null) return meaning.block() == null ? null : meaning;
        Rule sure = ending(SURE, last, article);
        if (sure != null) return sure.block() == null ? null : sure;
        Rule compound = compound(noun, article, lexicon);
        if (compound != null) return compound.block() == null ? null : compound;
        if ("das".equals(article) && lexicon.infinitives.contains(last) && !lower.contains("-")) {
            return new Rule(VERB, "Un verbe à l’infinitif employé comme nom est toujours neutre : %s → das %s."
                    .formatted(last, noun));
        }
        Rule agent = agent(noun, last, article, lexicon);
        if (agent != null) return agent;
        Rule person = feminine(noun, last, article, lexicon);
        if (person != null) return person.block() == null ? null : person;
        if (last.endsWith("nis") && last.length() >= 6) {
            return "der".equals(article) ? null : new Rule(ENDING, SortGames.lines(
                    "Les noms en -nis sont neutres ou féminins : ils s’apprennent avec leur article.",
                    "Le plus souvent neutres (das Ergebnis), parfois féminins (die Erlaubnis)."));
        }
        Rule other = ending(OTHER, last, article);
        if (other != null) return other.block() == null ? null : other;
        return finalE(last, article);
    }

    /** Rien à dire (le mot relève d'une règle que son article contredit) : le nom n'est pas proposé. */
    private static final Rule NONE = new Rule(null, null);

    private static Rule meaning(String last, String article) {
        String line;
        if (DAYS.contains(last)) line = "Les jours de la semaine sont tous masculins (der Montag, der Mittwoch), comme der Tag.";
        else if (MONTHS.contains(last)) line = "Les mois sont tous masculins : der Januar, der Mai, der Dezember.";
        else if (SEASONS.contains(last)) line = "Les saisons sont toutes masculines : der Frühling, der Sommer, der Herbst, der Winter.";
        else if (DAY_PARTS.contains(last)) line = "Les moments de la journée sont masculins (der Morgen, der Mittag, der Abend), sauf die Nacht.";
        else if (POINTS.contains(last)) line = "Les points cardinaux sont masculins : der Norden, der Süden, der Osten, der Westen.";
        else if (WEATHER.contains(last)) line = "Beaucoup de mots de la météo sont masculins : der Regen, der Schnee, der Wind (mais das Gewitter).";
        else if ("nacht".equals(last)) {
            return "die".equals(article) ? new Rule(EXCEPTION,
                    "Exception : les moments de la journée sont masculins (der Morgen, der Abend), mais die Nacht est féminin.")
                    : NONE;
        } else return null;
        return "der".equals(article) ? new Rule(MEANING, line) : NONE;
    }

    private static Rule ending(List<Ending> endings, String last, String article) {
        for (Ending ending : endings) {
            if (!last.endsWith(ending.ending()) || last.length() < ending.min()) continue;
            if ("um".equals(ending.ending()) && (last.endsWith("aum") || last.endsWith("tum"))) continue;
            if ("ig".equals(ending.ending()) && last.endsWith("eig")) continue;
            if (ending.article().equals(article)) return new Rule(ENDING, ending.explanation());
            String exception = ending.exceptions().get(last);
            if (exception != null && exception.equals(article)) return new Rule(EXCEPTION, ending.exceptionLine());
            return NONE;
        }
        return null;
    }

    /**
     * Nom composé : le dernier mot est un nom du cours (ou une exception courante en -e) d'au moins trois lettres, le
     * début un mot du cours (avec ou sans lettre de liaison) ; même genre que le dernier mot (sinon le nom n'est pas
     * proposé). La tête la plus longue l'emporte.
     */
    static Rule compound(String noun, String article, Lexicon lexicon) {
        String lower = SortGames.lower(noun);
        int dash = lower.lastIndexOf('-');
        if (dash > 0 && dash < lower.length() - 3) {
            String head = lower.substring(dash + 1);
            String headArticle = headArticle(head, lexicon);
            if (headArticle != null) return compoundRule(noun, article, headArticle, lexicon.form(noun.substring(dash + 1)));
        }
        String plain = lower.replace("-", "");
        for (int split = 3; split <= plain.length() - 3; split++) {
            String head = plain.substring(split);
            String headArticle = headArticle(head, lexicon);
            if (headArticle == null || !lexicon.compoundStart(plain.substring(0, split))) continue;
            return compoundRule(noun, article, headArticle, lexicon.form(head));
        }
        return null;
    }

    private static Rule compoundRule(String noun, String article, String headArticle, String head) {
        if (!headArticle.equals(article)) return NONE;
        return new Rule(COMPOUND, "%s est un nom composé : il prend le genre de son dernier mot, %s %s."
                .formatted(noun, headArticle, head));
    }

    private static String headArticle(String head, Lexicon lexicon) {
        if (head.length() < 3) return null;
        String article = lexicon.article(head);
        if (article != null) return article;
        if (E_PERSONS.contains(head) || E_MASCULINE.contains(head)) return "der";
        if (E_NEUTER.contains(head)) return "das";
        return null;
    }

    /** Nom en -er tiré d'un verbe du cours (fahren → der Fahrer, verkaufen → der Verkäufer). */
    private static Rule agent(String noun, String last, String article, Lexicon lexicon) {
        if (!"der".equals(article) || !last.endsWith("er") || last.length() < 5 || NOT_AGENTS.contains(last)
                || noun.contains("-")) {
            return null;
        }
        String stem = last.substring(0, last.length() - 2);
        for (String candidate : List.of(stem, plain(stem))) {
            for (String verb : List.of(candidate + "en", candidate + "n")) {
                if (lexicon.infinitives.contains(verb)) {
                    return new Rule(VERB, SortGames.lines(
                            "%s vient du verbe %s : un nom en -er tiré d’un verbe, qui désigne une personne ou un appareil, est masculin."
                                    .formatted(noun, verb)));
                }
            }
        }
        return null;
    }

    /** Nom de femme en -in (der Lehrer → die Lehrerin, der Arzt → die Ärztin, der Kollege → die Kollegin). */
    private static Rule feminine(String noun, String last, String article, Lexicon lexicon) {
        if (!last.endsWith("in") || last.length() < 6 || noun.contains("-")) return null;
        String base = noun.substring(0, noun.length() - 2);
        for (String candidate : List.of(base, base + "e", plain(base), plain(base) + "e")) {
            if ("der".equals(lexicon.article(candidate))) {
                if (!"die".equals(article)) return NONE;
                return new Rule(ENDING, "Le suffixe -in forme le nom d’une femme (der %s → die %s) : il est toujours féminin."
                        .formatted(lexicon.form(candidate), noun));
            }
        }
        if (last.matches("(?U).*(erin|istin|orin|eurin|antin|entin)") && "die".equals(article)) {
            return new Rule(ENDING, "Le suffixe -in forme le nom d’une femme (die Lehrerin) : il est toujours féminin.");
        }
        return null;
    }

    /** Noms en -e : féminins pour la plupart ; exceptions courantes masculines et neutres. */
    private static Rule finalE(String last, String article) {
        if (!last.endsWith("e") || last.endsWith("ee") || last.length() < 4) return null;
        if ("die".equals(article)) {
            return new Rule(ENDING, SortGames.lines("La grande majorité des noms en -e sont féminins.",
                    "Exceptions courantes : des masculins (der Name, der Junge, der Kollege) et quelques neutres (das Auge, das Ende)."));
        }
        if ("der".equals(article) && E_PERSONS.contains(last)) {
            return new Rule(EXCEPTION, SortGames.lines("Exception : la plupart des noms en -e sont féminins, mais celui-ci est masculin.",
                    "C’est le cas de beaucoup de noms masculins de personnes ou d’animaux (der Junge, der Kollege, der Löwe)."));
        }
        if ("der".equals(article) && E_MASCULINE.contains(last)) {
            return new Rule(EXCEPTION, SortGames.lines("Exception : la plupart des noms en -e sont féminins, mais celui-ci est masculin.",
                    "Comme der Name, der Buchstabe et der Gedanke."));
        }
        if ("das".equals(article) && E_NEUTER.contains(last)) {
            return new Rule(EXCEPTION, SortGames.lines("Exception : la plupart des noms en -e sont féminins, mais celui-ci est neutre.",
                    last.startsWith("ge") ? "C’est souvent le cas des noms en Ge-…-e (das Gebäude, das Gemüse)."
                            : "Comme das Auge, das Ende et das Interesse."));
        }
        return null;
    }

    /** Sans inflexion : ä → a, ö → o, ü → u, äu → au. */
    static String plain(String value) {
        return value.replace("äu", "au").replace("Äu", "Au").replace('ä', 'a').replace('ö', 'o').replace('ü', 'u')
                .replace('Ä', 'A').replace('Ö', 'O').replace('Ü', 'U');
    }
}
