package org.linguacap.learning;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Mot mystère du jour (EVO-123, repris par EVO-147), sans base : le même mot pour toute une école, tiré des entrées du
 * lexique présentes dans le jeu de cartes d'au moins la moitié de ses élèves actifs (repli : premiers modules A1, puis une
 * courte liste de mots A1 de LinguaKlar) ; un élève sans école reçoit un mot tiré des mots des cours de ses cartes. Un seul
 * mot, lettres a à z, ä, ö, ü, ß, 4 à 8 lettres. Tirage déterministe par empreinte de (périmètre, jour de Paris), fixé à la
 * première demande du jour. La solution n'est servie qu'à la fin.
 *
 * <p>EVO-147 :
 * <ul>
 *   <li><b>Mot sûr</b> ({@link #safe}) : un mot des cours (jamais un mot du carnet écrit par l'élève), avec sa traduction ;
 *   nom avec son article, verbe, adjectif, adverbe, nombre ou formule d'un mot (« danke ») — ni mot-outil (pronom,
 *   préposition, conjonction), ni nom propre ou nom sans article (initiale majuscule sans article) ; jamais un mot dont la
 *   minuscule est aussi un autre mot ({@link #HOMOGRAPHS}, et toute écriture en double du lexique, {@link Dictionary}) :
 *   « morgen » (demain) contre « der Morgen » (le matin), ni un mot masqué par l'équipe.</li>
 *   <li><b>Essais</b> : un essai doit être un mot du lexique LinguaKlar (mots des cours publiés de tous les niveaux et leurs
 *   formes, mots de l'équipe, signalements acceptés) ; un mot inconnu ou déjà proposé est refusé sans coûter d'essai. Un
 *   mot inconnu est gardé (20 au plus) : à la fin, l'élève peut le signaler « ce mot existe » (EVO-160). Sans lexique
 *   lisible (Catalogue absent, aucun cours publié), tout mot de la bonne longueur compte, comme avant.</li>
 *   <li><b>Barème</b> : {@code (7 − essais) × 100} si le mot est trouvé (600 au plus, inchangé) ; l'indice (la traduction,
 *   possible après {@link #HINT_AFTER} essais) retire {@link #HINT_COST} points. Une partie sans indice garde exactement
 *   ses points d'avant : records et classements restent comparables.</li>
 *   <li><b>Statistiques</b> ({@link #stats}) : parties terminées des 12 derniers mois (les manches closes sont gardées 12
 *   mois), mots trouvés, série de jours joués (aujourd'hui ou hier compris), meilleure série, répartition des essais.</li>
 * </ul>
 */
final class MysteryRules {
    static final int MAX_TRIES = 6;
    static final int MIN_LENGTH = 4;
    static final int MAX_LENGTH = 8;
    static final int MAX_SCORE = 600;
    /** Indice (traduction du mot) : possible après trois essais, il retire 50 points. */
    static final int HINT_AFTER = 3;
    static final int HINT_COST = 50;
    /** Mots refusés gardés pour le signalement de fin de partie. */
    static final int MAX_REFUSED = 20;
    static final Pattern WORD = Pattern.compile("[a-zäöüß]{4,8}");
    static final String CORRECT = "correct";
    static final String PRESENT = "present";
    static final String ABSENT = "absent";
    /** Raisons d'un essai refusé sans coûter d'essai. */
    static final String UNKNOWN = "unknown";
    static final String REPEATED = "repeated";
    /** Natures d'un mot du jour (mots pleins) ; une entrée sans nature reste possible (liste fixe). */
    static final Set<String> PARTS = Set.of("noun", "verb", "adjective", "adverb", "number", "expression");
    /**
     * Mots dont la minuscule est aussi un autre mot courant (nom ou infinitif substantivé contre verbe, adverbe ou
     * adjectif) : jamais mot du jour, même si le lexique n'a qu'une des deux écritures.
     */
    static final Set<String> HOMOGRAPHS = Set.of("morgen", "essen", "leben", "husten", "treffen", "aussehen", "wissen",
            "laut", "recht", "fest", "wagen", "würde", "nichts", "schaden", "deutsch", "reisen", "fragen", "rauchen");

    /**
     * Mot candidat : référence de sa source, mot tel que la source l'écrit (« Haus », minuscules pour la liste fixe),
     * article, traduction, nature (null si la source ne la donne pas).
     */
    record Candidate(String sourceRef, String word, String article, String translation, String partOfSpeech) {
        Candidate(String sourceRef, String word, String article, String translation) {
            this(sourceRef, word, article, translation, null);
        }
    }

    /** Lettre d'un essai et son état : correct (bien placée), present (ailleurs dans le mot), absent. */
    public record Letter(String letter, String status) {}

    public record Guess(String word, List<Letter> letters) {}

    /**
     * Repli fixe (mots courants A1, rédigés pour LinguaKlar) quand ni l'école ni le catalogue ne fournissent de mot. Aucun
     * homographe (« der Morgen » en est sorti : « morgen » veut aussi dire demain).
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
            new Candidate("builtin/bahnhof", "bahnhof", "der", "la gare"),
            new Candidate("builtin/milch", "milch", "die", "le lait"),
            new Candidate("builtin/garten", "garten", "der", "le jardin"),
            new Candidate("builtin/strasse", "straße", "die", "la rue"),
            new Candidate("builtin/fenster", "fenster", "das", "la fenêtre"),
            new Candidate("builtin/zimmer", "zimmer", "das", "la chambre"),
            new Candidate("builtin/kaffee", "kaffee", "der", "le café"),
            new Candidate("builtin/blume", "blume", "die", "la fleur"));

    /** EVO-147 : traduction anglaise des mots de la liste fixe (indice et fiche du mot dans l'interface anglaise). */
    static final Map<String, String> FALLBACK_EN = Map.ofEntries(
            Map.entry("builtin/haus", "the house"), Map.entry("builtin/hund", "the dog"),
            Map.entry("builtin/katze", "the cat"), Map.entry("builtin/tisch", "the table"),
            Map.entry("builtin/buch", "the book"), Map.entry("builtin/apfel", "the apple"),
            Map.entry("builtin/brot", "the bread"), Map.entry("builtin/wasser", "the water"),
            Map.entry("builtin/schule", "the school"), Map.entry("builtin/stadt", "the town"),
            Map.entry("builtin/freund", "the friend"), Map.entry("builtin/bahnhof", "the station"),
            Map.entry("builtin/milch", "the milk"), Map.entry("builtin/garten", "the garden"),
            Map.entry("builtin/strasse", "the street"), Map.entry("builtin/fenster", "the window"),
            Map.entry("builtin/zimmer", "the room"), Map.entry("builtin/kaffee", "the coffee"),
            Map.entry("builtin/blume", "the flower"));

    /** Traduction anglaise d'un mot de la liste fixe ; null pour un mot d'une autre source (le lexique la donne). */
    static String fallbackEnglish(String sourceRef) {
        return sourceRef == null ? null : FALLBACK_EN.get(sourceRef);
    }

    private MysteryRules() {}

    /** Mot de lexique utilisable : un seul mot, 4 à 8 lettres a à z, ä, ö, ü, ß (minuscules) ; null sinon. */
    static String candidateWord(String word) {
        String bare = bare(word);
        if (bare == null) return null;
        String value = bare.toLowerCase(Locale.GERMAN);
        return WORD.matcher(value).matches() ? value : null;
    }

    /** Mot sans article ni espaces autour, écrit comme la source l'écrit (NFC) ; null s'il est vide. */
    static String bare(String word) {
        if (word == null) return null;
        String value = Normalizer.normalize(word, Normalizer.Form.NFC).strip();
        for (String article : List.of("der ", "die ", "das ")) {
            if (value.regionMatches(true, 0, article, 0, article.length())) value = value.substring(article.length()).strip();
        }
        return value.isEmpty() ? null : value;
    }

    /**
     * Mot sûr pour le mot du jour : un seul mot de 4 à 8 lettres, une traduction, une nature de mot plein ; une initiale
     * majuscule seulement pour un nom avec son article (sinon nom propre, ou nom sans singulier) ; aucun homographe connu.
     */
    static boolean safe(Candidate candidate) {
        if (candidate == null) return false;
        String lower = candidateWord(candidate.word());
        if (lower == null || candidate.translation() == null || candidate.translation().isBlank()) return false;
        if (HOMOGRAPHS.contains(lower)) return false;
        boolean noun = GameRules.isArticle(candidate.article());
        String part = candidate.partOfSpeech();
        if (part != null && !PARTS.contains(part)) return false;
        if (noun && part != null && !"noun".equals(part)) return false;
        if ("noun".equals(part) && !noun) return false;
        String bare = bare(candidate.word());
        return noun || !Character.isUpperCase(bare.codePointAt(0));
    }

    /** Mot montré à la fin : le nom avec sa majuscule (« Haus »), les autres mots tels quels. */
    static String display(String word, String article) {
        if (word == null || word.isEmpty()) return word;
        if (!GameRules.isArticle(article)) return word;
        return word.substring(0, 1).toUpperCase(Locale.GERMAN) + word.substring(1);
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

    /** Candidats sûrs sans doublon de mot, triés par référence (le tirage ne dépend pas de l'ordre de lecture). */
    static List<Candidate> distinct(List<Candidate> candidates) {
        return distinct(candidates, Set.of());
    }

    /** Candidats sûrs, hors mots écartés ({@code unsafe} : minuscules), sans doublon, triés par référence. */
    static List<Candidate> distinct(List<Candidate> candidates, Set<String> unsafe) {
        Map<String, Candidate> byWord = new LinkedHashMap<>();
        candidates.stream().filter(MysteryRules::safe)
                .filter(candidate -> !unsafe.contains(candidateWord(candidate.word())))
                .sorted(Comparator.comparing(Candidate::sourceRef))
                .forEach(candidate -> byWord.putIfAbsent(candidateWord(candidate.word()),
                        new Candidate(candidate.sourceRef(), candidateWord(candidate.word()), candidate.article(),
                                candidate.translation().strip(), candidate.partOfSpeech())));
        return List.copyOf(byWord.values());
    }

    /** Tirage reproductible du mot d'un périmètre pour un jour de Paris. */
    static Candidate pick(List<Candidate> candidates, UUID scopeId, LocalDate day) {
        return pick(candidates, scopeId, day, Set.of());
    }

    /** Tirage reproductible parmi les candidats sûrs, hors mots écartés par le lexique ({@link Dictionary#unsafe}). */
    static Candidate pick(List<Candidate> candidates, UUID scopeId, LocalDate day, Set<String> unsafe) {
        List<Candidate> list = distinct(candidates, unsafe == null ? Set.of() : unsafe);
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
        String word = value == null ? "" : Normalizer.normalize(value, Normalizer.Form.NFC).strip().toLowerCase(Locale.GERMAN);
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
        return score(tries, solved, false);
    }

    /** Points : (7 − essais) × 100 si le mot est trouvé, moins 50 avec l'indice (jamais moins de 0) ; 0 sinon. */
    static int score(int tries, boolean solved, boolean hint) {
        if (!solved) return 0;
        return Math.max(0, (MAX_TRIES + 1 - tries) * 100 - (hint ? HINT_COST : 0));
    }

    /** L'indice peut-il s'ouvrir : partie en cours, au moins trois essais. */
    static boolean hintOpen(int tries, boolean finished) {
        return !finished && tries >= HINT_AFTER;
    }

    /**
     * Raison d'un essai refusé sans coûter d'essai, ou null s'il compte : déjà proposé, ou absent du lexique (sans
     * lexique lisible, tout mot compte ; la solution compte toujours, comme les mots de la liste fixe).
     */
    static String refusal(String guess, String solution, List<String> guesses, Dictionary dictionary) {
        if (guesses.contains(guess)) return REPEATED;
        if (guess.equals(solution) || dictionary == null) return null;
        for (Candidate fixed : FALLBACK) if (fixed.word().equals(guess)) return null;
        return dictionary.accepts(guess) ? null : UNKNOWN;
    }

    /** Mots refusés de la partie, sans doublon, 20 au plus (les premiers gardés). */
    static List<String> refused(List<String> before, String word) {
        Set<String> list = new LinkedHashSet<>(before);
        if (list.size() < MAX_REFUSED) list.add(word);
        return List.copyOf(list);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Lexique des essais

    /**
     * Lexique des essais : formes acceptées (minuscules, 4 à 8 lettres) des mots actifs ; {@code unsafe} : minuscules qui
     * ne peuvent pas être mot du jour (deux écritures dans le lexique, comme « Morgen » et « morgen », un nom à deux
     * genres, ou un mot masqué par l'équipe).
     */
    record Dictionary(Set<String> forms, Set<String> unsafe) {
        boolean accepts(String guess) {
            return forms.contains(guess);
        }
    }

    /** Lexique des essais à partir des mots du lexique LinguaKlar (masqués compris, pour les écarter du tirage). */
    static Dictionary dictionary(Collection<Lexicon.Word> words) {
        Set<String> forms = new LinkedHashSet<>();
        Map<String, Set<String>> spellings = new HashMap<>();
        Set<String> unsafe = new LinkedHashSet<>();
        for (Lexicon.Word word : words) {
            for (String form : word.forms()) {
                String clean = Normalizer.normalize(form, Normalizer.Form.NFC).strip();
                String lower = clean.toLowerCase(Locale.GERMAN);
                if (!WORD.matcher(lower).matches()) continue;
                boolean lemma = clean.equals(word.word());
                spellings.computeIfAbsent(lower, key -> new LinkedHashSet<>())
                        .add(clean + "|" + (lemma && word.article() != null ? word.article() : ""));
                if (word.active()) forms.add(lower);
                else if (lemma) unsafe.add(lower);
            }
        }
        spellings.forEach((lower, set) -> {
            if (set.size() > 1) unsafe.add(lower);
        });
        return new Dictionary(Set.copyOf(forms), Set.copyOf(unsafe));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Statistiques de l'élève

    /** Partie terminée d'un jour : trouvée ou non, essais comptés. */
    record PlayedDay(LocalDate day, boolean solved, int tries) {}

    /**
     * played : parties terminées ; solved : mots trouvés ; streak : jours joués d'affilée jusqu'à aujourd'hui (ou hier si
     * le mot du jour reste à jouer) ; best : meilleure série ; distribution : mots trouvés en 1, 2 … 6 essais.
     */
    public record Stats(int played, int solved, int streak, int best, List<Integer> distribution) {
        static final Stats NONE = new Stats(0, 0, 0, 0, List.of(0, 0, 0, 0, 0, 0));
    }

    static Stats stats(Collection<PlayedDay> days, LocalDate today) {
        Map<LocalDate, PlayedDay> byDay = new HashMap<>();
        for (PlayedDay day : days) {
            if (day == null || day.day() == null || day.day().isAfter(today)) continue;
            byDay.putIfAbsent(day.day(), day);
        }
        if (byDay.isEmpty()) return Stats.NONE;
        int[] distribution = new int[MAX_TRIES];
        int solved = 0;
        for (PlayedDay day : byDay.values()) {
            if (!day.solved()) continue;
            solved++;
            distribution[Math.min(MAX_TRIES, Math.max(1, day.tries())) - 1]++;
        }
        LocalDate cursor = byDay.containsKey(today) ? today : today.minusDays(1);
        int streak = 0;
        while (byDay.containsKey(cursor)) {
            streak++;
            cursor = cursor.minusDays(1);
        }
        List<LocalDate> sorted = new ArrayList<>(byDay.keySet());
        sorted.sort(Comparator.naturalOrder());
        int best = 0;
        int run = 0;
        LocalDate previous = null;
        for (LocalDate day : sorted) {
            run = previous != null && previous.plusDays(1).equals(day) ? run + 1 : 1;
            best = Math.max(best, run);
            previous = day;
        }
        List<Integer> list = new ArrayList<>();
        for (int count : distribution) list.add(count);
        return new Stats(byDay.size(), solved, streak, Math.max(best, streak), List.copyOf(list));
    }
}
