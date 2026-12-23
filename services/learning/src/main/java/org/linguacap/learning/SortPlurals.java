package org.linguacap.learning;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.linguacap.learning.GameRules.Choice;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.SortGames.Candidate;

/**
 * Pluriels (EVO-158), sans base : chaque nom du cours qui a son pluriel est rangé selon sa formation, lue en comparant le
 * singulier et le pluriel du cours — -e, ¨-e, -er, ¨-er, -(e)n, -s, sans terminaison, ¨ seul (une seule voyelle a, o, u
 * ou au qui prend l'inflexion). Un pluriel d'une autre forme (das Museum → die Museen, die Firma → die Firmen) n'est
 * pas proposé. La correction donne le pluriel du cours et la règle, avec ses tendances et exceptions courantes.
 */
final class SortPlurals {
    static final String E = "e";
    static final String UMLAUT_E = "umlaut-e";
    static final String ER = "er";
    static final String UMLAUT_ER = "umlaut-er";
    static final String EN = "en";
    static final String S = "s";
    static final String NONE = "none";
    static final String UMLAUT = "umlaut";
    static final List<Choice> OPTIONS = List.of(new Choice(E, "-e"), new Choice(UMLAUT_E, "¨-e"), new Choice(ER, "-er"),
            new Choice(UMLAUT_ER, "¨-er"), new Choice(EN, "-(e)n"), new Choice(S, "-s"),
            new Choice(NONE, "sans terminaison"), new Choice(UMLAUT, "¨ seul"));

    private SortPlurals() {}

    static List<Candidate> candidates(List<GamePools.Word> words) {
        List<Candidate> list = new ArrayList<>();
        for (GamePools.Word word : words) {
            if (word.article() == null || word.plural() == null || word.word() == null || word.translation() == null) continue;
            String singular = SortGames.nfc(word.word()).strip();
            String plural = SortGames.nfc(word.plural()).strip();
            if (plural.toLowerCase(Locale.GERMAN).startsWith("die ")) plural = plural.substring(4).strip();
            if (singular.contains(" ") || plural.contains(" ") || plural.contains("/") || plural.contains("(")
                    || singular.length() < 2 || singular.length() > 30 || !Character.isUpperCase(singular.charAt(0))) {
                continue;
            }
            String kind = classOf(singular, plural);
            if (kind == null) continue;
            String explanation = explanation(kind, singular, plural, word.article());
            list.add(new Candidate("p:" + SortGames.lower(word.article() + " " + singular), kind, kind,
                    Item.sorted(singular, word.article(), word.translation(), word.translationEn(), null, null, OPTIONS, kind,
                            "die " + plural, explanation, word.example())));
        }
        // Un seul bloc : les cases tournent entre elles.
        return list.stream().map(candidate -> new Candidate(candidate.key(), "plural", candidate.answer(), candidate.item()))
                .toList();
    }

    /** Formation du pluriel d'après le singulier et le pluriel ; null pour une autre forme. */
    static String classOf(String singular, String plural) {
        if (plural.equals(singular)) return NONE;
        if (plural.equals(singular + "s")) return S;
        if (plural.equals(singular + "e") || singular.endsWith("s") && plural.equals(singular + "se")) return E;
        if (plural.equals(singular + "er")) return ER;
        if (plural.equals(singular + "n") || plural.equals(singular + "en")
                || singular.endsWith("in") && plural.equals(singular + "nen")) {
            return EN;
        }
        for (String umlauted : umlauts(singular)) {
            if (plural.equals(umlauted)) return UMLAUT;
            if (plural.equals(umlauted + "e") || umlauted.endsWith("s") && plural.equals(umlauted + "se")) return UMLAUT_E;
            if (plural.equals(umlauted + "er")) return UMLAUT_ER;
        }
        return null;
    }

    /** Le singulier avec une voyelle infléchie : chaque a, o, u (au → äu) à son tour. */
    static List<String> umlauts(String word) {
        List<String> forms = new ArrayList<>();
        for (int index = 0; index < word.length(); index++) {
            char letter = word.charAt(index);
            char previous = index > 0 ? word.charAt(index - 1) : ' ';
            if ((letter == 'u' || letter == 'U') && (previous == 'a' || previous == 'A' || previous == 'e' || previous == 'ä')) {
                continue;
            }
            char changed = switch (letter) {
                case 'a' -> 'ä';
                case 'o' -> 'ö';
                case 'u' -> 'ü';
                case 'A' -> 'Ä';
                case 'O' -> 'Ö';
                case 'U' -> 'Ü';
                default -> 0;
            };
            if (changed == 0) continue;
            forms.add(word.substring(0, index) + changed + word.substring(index + 1));
        }
        return forms;
    }

    static String explanation(String kind, String singular, String plural, String article) {
        String lower = SortGames.lower(singular);
        return switch (kind) {
            case E -> SortGames.lines(
                    "Pluriel en -e, sans inflexion : c’est le pluriel le plus courant des noms masculins, fréquent aussi pour les neutres.",
                    lower.endsWith("nis") ? "Les noms en -nis doublent le s : -nisse."
                            : plural.endsWith("sse") && !singular.endsWith("ss") ? "Le s final se double : -sse." : null);
            case UMLAUT_E -> "Pluriel en -e avec inflexion (a → ä, o → ö, u → ü) : surtout des masculins d’une syllabe, et quelques féminins comme die Stadt → die Städte.";
            case ER -> "Pluriel en -er : surtout des neutres d’une syllabe ; leur voyelle (e, i, ei) ne peut pas prendre d’inflexion.";
            case UMLAUT_ER -> "Pluriel en -er avec inflexion : surtout des neutres d’une syllabe ; devant -er, a, o et u prennent toujours l’inflexion.";
            case EN -> switch (article) {
                case "die" -> lower.endsWith("in") && plural.endsWith("innen")
                        ? "Les noms féminins en -in doublent le n au pluriel : -innen."
                        : "Pluriel en -(e)n : c’est celui de presque tous les noms féminins ; -n seul après -e, -el ou -er.";
                case "der" -> lower.endsWith("e")
                        ? "Pluriel en -(e)n : c’est celui des masculins en -e, souvent des noms de personnes (der Kollege → die Kollegen)."
                        : "Pluriel en -(e)n : celui de presque tous les féminins, mais aussi de certains masculins, souvent des personnes (der Student → die Studenten).";
                default -> "Pluriel en -(e)n : surtout celui des féminins ; quelques neutres le prennent aussi (das Bett → die Betten).";
            };
            case S -> "Pluriel en -s : surtout des mots venus d’autres langues et des noms terminés par a, i, o, u ou y (das Auto → die Autos).";
            case NONE -> lower.endsWith("chen") || lower.endsWith("lein")
                    ? "Pas de terminaison au pluriel pour les noms en -chen et -lein : seul l’article change (die)."
                    : "Pas de terminaison au pluriel : c’est le cas de la plupart des masculins et neutres en -er, -el et -en. Seul l’article change (die).";
            case UMLAUT -> "Au pluriel, seule la voyelle prend l’inflexion : quelques masculins en -er, -el ou -en (der Vater → die Väter, der Garten → die Gärten), et deux féminins, die Mutter et die Tochter.";
            default -> null;
        };
    }
}
