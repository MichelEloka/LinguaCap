package org.linguacap.assessment;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Comparaison tolérante d'une phrase dite au micro avec la phrase modèle (répétition orale, {@link AnswerRules#speak}).
 * Mêmes règles que l'interface ({@code linguacap-react/src/features/speech/speech-match.ts}), vérifiées sur les mêmes
 * cas ({@code contracts/speech-scoring.json}).
 *
 * <p>La reconnaissance vocale du navigateur écrit ce qu'elle croit entendre : un mot à peine mal prononcé devient un mot
 * voisin (« macken » pour « machen »), un homophone (« seit » pour « seid »), un composé coupé (« Kopf schmerzen »).
 * L'élève hésite, se reprend, bégaie. Rien de tout cela ne compte comme une faute entière :
 * <ul>
 *   <li>même son (graphie phonétique simplifiée de l'allemand) ou même graphie (ae/oe/ue/ss) : juste ;</li>
 *   <li>mot presque juste (une lettre d'écart, deux dès 8 lettres, trois dès 12) : 0,2 ;</li>
 *   <li>mot approché (au plus 40 % des lettres à corriger, une lettre pour un mot de trois lettres au plus) : 0,5 ;</li>
 *   <li>mot faux ou manquant : 1 ; deux nombres différents sont toujours faux ;</li>
 *   <li>mots dits avant ou après la phrase, bégaiement et faux départ (« Kopf… Kopfschmerzen ») : gratuits ;</li>
 *   <li>mot ajouté au milieu : 0,5 ; « äh », « ähm », « hm » sont ignorés.</li>
 * </ul>
 * Score = 100 × (1 − coût / mots attendus). Les coûts sont en dixièmes (entiers) pour calculer comme l'interface.
 */
final class SpeechMatch {
    static final int OK = 0;
    static final int CLOSE = 2;
    static final int NEAR = 5;
    static final int WRONG = 10;
    static final int MISSING = 10;
    static final int EXTRA = 5;

    /** Hésitations que la reconnaissance écrit parfois : ignorées si la phrase modèle ne les contient pas. */
    private static final Set<String> FILLERS = Set.of("äh", "ähm", "äähm", "ähh", "öh", "öhm", "ehm", "hm", "hmm", "hmmm",
            "mhm", "mm", "uhm");
    private static final Set<String> ONE_FORMS = Set.of("ein", "eine", "einen", "einem", "einer", "eines");
    private static final Map<Character, Character> DEVOICED = Map.of('b', 'p', 'd', 't', 'g', 'k');

    private SpeechMatch() {}

    /** Score de 0 à 100 des mots entendus (normalisés) face aux mots attendus (normalisés). */
    static int score(List<String> expected, List<String> heard) {
        return score(cost(expected, heard), expected.size());
    }

    static int score(int cost, int count) {
        return count == 0 ? 100 : (int) Math.max(0, Math.round(100 - (10.0 * cost) / count));
    }

    /**
     * Coût (dixièmes) de l'alignement : les mots dits avant ou après la phrase sont gratuits ; un mot entendu peut couvrir
     * deux mots attendus (« zuhause » pour « zu Hause ») et deux mots entendus un mot attendu (« Kopf schmerzen »), si
     * l'assemblage est juste ou presque juste.
     */
    static int cost(List<String> expected, List<String> heardWords) {
        List<String> heard = heardWords.stream().filter(word -> !FILLERS.contains(word) || expected.contains(word)).toList();
        int rows = expected.size();
        int columns = heard.size();
        int[][] cost = new int[rows + 1][columns + 1];
        for (int row = 1; row <= rows; row++) cost[row][0] = cost[row - 1][0] + MISSING;
        for (int row = 1; row <= rows; row++) {
            for (int column = 1; column <= columns; column++) {
                int best = cost[row - 1][column] + MISSING;
                best = Math.min(best, cost[row - 1][column - 1] + wordCost(expected.get(row - 1), heard.get(column - 1)));
                best = Math.min(best, cost[row][column - 1] + extraCost(heard, column - 1));
                if (column >= 2) {
                    int split = wordCost(expected.get(row - 1), heard.get(column - 2) + heard.get(column - 1));
                    if (split <= CLOSE) best = Math.min(best, cost[row - 1][column - 2] + split);
                }
                if (row >= 2) {
                    int joined = wordCost(expected.get(row - 2) + expected.get(row - 1), heard.get(column - 1));
                    if (joined <= CLOSE) best = Math.min(best, cost[row - 2][column - 1] + joined);
                }
                cost[row][column] = best;
            }
        }
        int total = cost[rows][0];
        for (int column = 1; column <= columns; column++) total = Math.min(total, cost[rows][column]);
        return total;
    }

    /** Coût (dixièmes) d'un mot entendu à la place d'un mot attendu, tous deux normalisés. */
    static int wordCost(String expected, String heard) {
        if (expected.equals(heard) || AnswerRules.transliterate(expected).equals(AnswerRules.transliterate(heard))) return OK;
        if (expected.equals("eins") && ONE_FORMS.contains(heard) || heard.equals("eins") && ONE_FORMS.contains(expected)) return OK;
        if (NumberWords.parse(expected) != null && NumberWords.parse(heard) != null) return WRONG;
        String writtenExpected = plain(AnswerRules.transliterate(expected));
        String writtenHeard = plain(AnswerRules.transliterate(heard));
        if (writtenExpected.equals(writtenHeard)) return OK;
        String soundExpected = soundOf(expected);
        String soundHeard = soundOf(heard);
        if (soundExpected.equals(soundHeard)) return OK;
        int writtenGap = distance(writtenExpected, writtenHeard);
        int writtenSize = Math.max(writtenExpected.length(), writtenHeard.length());
        int soundGap = distance(soundExpected, soundHeard);
        int soundSize = Math.max(soundExpected.length(), soundHeard.length());
        // Écart relatif le plus petit des deux (à égalité, l'écrit).
        boolean bySound = soundGap * writtenSize < writtenGap * soundSize;
        int gap = bySound ? soundGap : writtenGap;
        int size = bySound ? soundSize : writtenSize;
        if (size <= 3) return gap <= 1 ? NEAR : WRONG;
        if (gap <= (size >= 12 ? 3 : size >= 8 ? 2 : 1)) return CLOSE;
        if (gap * 10 <= size * 4) return NEAR;
        return WRONG;
    }

    /**
     * Graphie phonétique simplifiée d'un mot allemand en minuscules : deux mots qui se prononcent pareil donnent la même
     * forme (seid/seit, Mann/man, Meer/mehr, Tag/Tak). Majuscules : sons notés d'une lettre (C tch, S ch, X ich/ach,
     * O eu, A ei, U au).
     */
    static String soundOf(String word) {
        String sound = plain(word)
                .replace("tsch", "C").replace("sch", "S").replace("chs", "ks").replace("ch", "X")
                .replace("ck", "k").replace("qu", "kv").replace("ph", "f").replace("th", "t").replace("dt", "t")
                .replace("tz", "ts").replace("z", "ts").replace("x", "ks").replace("ß", "s")
                .replaceAll("äu|eu", "O").replaceAll("ei|ai|ey|ay", "A").replace("au", "U").replace("ie", "i")
                .replace("ä", "e").replaceFirst("^y(?=[aeiouöü])", "j").replace("y", "ü")
                .replace("v", "f").replace("w", "v").replace("c", "k");
        if (!sound.isEmpty()) sound = sound.charAt(0) + sound.substring(1).replace("h", "");
        sound = sound.replaceFirst("^s(?=[pt])", "S").replaceAll("(.)\\1+", "$1");
        if (sound.endsWith("ig")) {
            sound = sound.substring(0, sound.length() - 2) + "iX";
        } else if (!sound.isEmpty() && DEVOICED.containsKey(sound.charAt(sound.length() - 1))) {
            sound = sound.substring(0, sound.length() - 1) + DEVOICED.get(sound.charAt(sound.length() - 1));
        }
        if (sound.length() >= 4 && sound.endsWith("er")) sound = sound.substring(0, sound.length() - 2) + "a";
        return sound;
    }

    /** Lettres seules, accents étrangers repliés (« Café » → cafe), umlauts gardés. */
    private static String plain(String word) {
        return word.replaceAll("[éèêë]", "e").replaceAll("[àâá]", "a").replaceAll("[ôó]", "o").replaceAll("[îïí]", "i")
                .replaceAll("[ûú]", "u").replace("ç", "s").replace("ñ", "n").replaceAll("[^a-zäöüß]", "");
    }

    /**
     * Mot ajouté entre deux mots de la phrase : gratuit s'il répète le mot entendu juste avant ou juste après, ou si le
     * mot suivant le prolonge (faux départ « Kopf… Kopfschmerzen ») ; 0,5 sinon.
     */
    private static int extraCost(List<String> heard, int index) {
        String word = heard.get(index);
        String before = index > 0 ? heard.get(index - 1) : null;
        String after = index + 1 < heard.size() ? heard.get(index + 1) : null;
        if (before != null && (before.equals(word) || soundOf(before).equals(soundOf(word)))) return OK;
        if (after != null && (after.equals(word) || soundOf(after).equals(soundOf(word))
                || word.length() >= 2 && after.startsWith(word))) {
            return OK;
        }
        return EXTRA;
    }

    private static int distance(String first, String second) {
        int[] previous = new int[second.length() + 1];
        int[] current = new int[second.length() + 1];
        for (int column = 0; column <= second.length(); column++) previous[column] = column;
        for (int row = 1; row <= first.length(); row++) {
            current[0] = row;
            for (int column = 1; column <= second.length(); column++) {
                int substitution = previous[column - 1] + (first.charAt(row - 1) == second.charAt(column - 1) ? 0 : 1);
                current[column] = Math.min(substitution, Math.min(previous[column] + 1, current[column - 1] + 1));
            }
            int[] swap = previous;
            previous = current;
            current = swap;
        }
        return previous[second.length()];
    }
}
