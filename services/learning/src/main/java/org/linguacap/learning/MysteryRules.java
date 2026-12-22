package org.linguacap.learning;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Mot mystère du jour (EVO-123), sans base : le même mot pour toute une école, tiré des entrées du lexique présentes dans
 * le jeu de cartes d'au moins la moitié de ses élèves actifs (repli : premiers modules A1, puis une courte liste de mots
 * A1 de LinguaKlar) ; un élève sans école reçoit un mot tiré de ses propres mots. Un seul mot, lettres a à z, ä, ö, ü,
 * ß, 4 à 8 lettres. Tirage déterministe par empreinte de (périmètre, jour de Paris), fixé à la première demande du jour.
 * Six essais vérifiés par le serveur ; tout mot de la bonne longueur est accepté ; retour lettre par lettre (doublons
 * compris) ; {@code (7 − essais) × 100} points si le mot est trouvé. La solution n'est servie qu'à la fin.
 */
final class MysteryRules {
    static final int MAX_TRIES = 6;
    static final int MIN_LENGTH = 4;
    static final int MAX_LENGTH = 8;
    static final Pattern WORD = Pattern.compile("[a-zäöüß]{4,8}");
    static final String CORRECT = "correct";
    static final String PRESENT = "present";
    static final String ABSENT = "absent";

    /** Mot candidat : référence de sa source, mot (minuscules, sans article), article, traduction. */
    record Candidate(String sourceRef, String word, String article, String translation) {}

    /** Lettre d'un essai et son état : correct (bien placée), present (ailleurs dans le mot), absent. */
    public record Letter(String letter, String status) {}

    public record Guess(String word, List<Letter> letters) {}

    /**
     * Repli fixe (mots courants A1, rédigés pour LinguaKlar) quand ni l'école ni le catalogue ne fournissent de mot.
     */
    static final List<Candidate> FALLBACK = List.of(
            new Candidate("builtin/haus", "haus", "das", "la maison"),
            new Candidate("builtin/hund", "hund", "der", "le chien"),
            new Candidate("builtin/katze", "katze", "die", "le chat"),
            new Candidate("builtin/tisch", "tisch", "der", "la table"),
            new Candidate("builtin/buch", "buch", "das", "le livre"),
            new Candidate("builtin/apfel", "apfel", "der", "la pomme"),
            new Candidate("builtin/brot", "brot", "das", "le pain"),
            new Candidate("builtin/wasser", "wasser", "das", "l’eau"),
            new Candidate("builtin/schule", "schule", "die", "l’école"),
            new Candidate("builtin/stadt", "stadt", "die", "la ville"),
            new Candidate("builtin/freund", "freund", "der", "l’ami"),
            new Candidate("builtin/morgen", "morgen", "der", "le matin"),
            new Candidate("builtin/abend", "abend", "der", "le soir"),
            new Candidate("builtin/milch", "milch", "die", "le lait"),
            new Candidate("builtin/garten", "garten", "der", "le jardin"),
            new Candidate("builtin/strasse", "straße", "die", "la rue"),
            new Candidate("builtin/fenster", "fenster", "das", "la fenêtre"),
            new Candidate("builtin/zimmer", "zimmer", "das", "la chambre"),
            new Candidate("builtin/kaffee", "kaffee", "der", "le café"),
            new Candidate("builtin/blume", "blume", "die", "la fleur"));

    private MysteryRules() {}

    /** Mot de lexique utilisable : un seul mot, 4 à 8 lettres a à z, ä, ö, ü, ß (minuscules) ; null sinon. */
    static String candidateWord(String word) {
        if (word == null) return null;
        String value = word.strip().toLowerCase(Locale.GERMAN);
        for (String article : List.of("der ", "die ", "das ")) {
            if (value.startsWith(article)) value = value.substring(article.length()).strip();
        }
        return WORD.matcher(value).matches() ? value : null;
    }

    /**
     * Réserve d'une école : références présentes dans le jeu d'au moins la moitié des élèves actifs (counts : nombre
     * d'élèves par référence), triées.
     */
    static List<String> schoolPool(Map<String, Integer> counts, int learners) {
        if (learners <= 0) return List.of();
        List<String> pool = new ArrayList<>();
        counts.forEach((ref, count) -> {
            if (count != null && count * 2 >= learners) pool.add(ref);
        });
        pool.sort(Comparator.naturalOrder());
        return List.copyOf(pool);
    }

    /** Candidats sans doublon de mot, triés par référence (le tirage ne dépend pas de l'ordre de lecture). */
    static List<Candidate> distinct(List<Candidate> candidates) {
        Map<String, Candidate> byWord = new LinkedHashMap<>();
        candidates.stream().filter(candidate -> candidateWord(candidate.word()) != null)
                .sorted(Comparator.comparing(Candidate::sourceRef))
                .forEach(candidate -> byWord.putIfAbsent(candidateWord(candidate.word()),
                        new Candidate(candidate.sourceRef(), candidateWord(candidate.word()), candidate.article(),
                                candidate.translation() == null ? "" : candidate.translation())));
        return List.copyOf(byWord.values());
    }

    /** Tirage reproductible du mot d'un périmètre pour un jour de Paris. */
    static Candidate pick(List<Candidate> candidates, UUID scopeId, LocalDate day) {
        List<Candidate> list = distinct(candidates);
        if (list.isEmpty()) return null;
        return list.get((int) Math.floorMod(hash(scopeId + "|" + day), (long) list.size()));
    }

    static long hash(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            long result = 0;
            for (int index = 0; index < 8; index++) result = result << 8 | (digest[index] & 0xff);
            return result;
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    /** Essai saisi : minuscules, espaces retirés ; 400 pour une autre longueur ou des caractères refusés. */
    static String guess(String value, int length) {
        String word = value == null ? "" : value.strip().toLowerCase(Locale.GERMAN);
        if (word.codePointCount(0, word.length()) != length || !WORD.matcher(word).matches()) {
            throw HttpError.badRequest("Le mot doit avoir " + length + " lettres (a à z, ä, ö, ü, ß).");
        }
        return word;
    }

    /**
     * Retour lettre par lettre : d'abord les lettres bien placées, puis les autres présentes dans le mot autant de fois
     * qu'il en reste, les dernières absentes (une lettre en double n'est signalée que si le mot la contient deux fois).
     */
    static List<Letter> feedback(String guess, String solution) {
        int[] g = guess.codePoints().toArray();
        int[] s = solution.codePoints().toArray();
        String[] status = new String[g.length];
        Map<Integer, Integer> left = new HashMap<>();
        for (int index = 0; index < g.length; index++) {
            if (index < s.length && g[index] == s[index]) status[index] = CORRECT;
            else if (index < s.length) left.merge(s[index], 1, Integer::sum);
        }
        for (int index = 0; index < g.length; index++) {
            if (status[index] != null) continue;
            Integer count = left.get(g[index]);
            if (count != null && count > 0) {
                status[index] = PRESENT;
                left.put(g[index], count - 1);
            } else {
                status[index] = ABSENT;
            }
        }
        List<Letter> letters = new ArrayList<>();
        for (int index = 0; index < g.length; index++) letters.add(new Letter(new String(Character.toChars(g[index])), status[index]));
        return List.copyOf(letters);
    }

    /** Points : (7 − essais) × 100 si le mot est trouvé, 0 sinon. */
    static int score(int tries, boolean solved) {
        return solved ? Math.max(0, (MAX_TRIES + 1 - tries) * 100) : 0;
    }
}
