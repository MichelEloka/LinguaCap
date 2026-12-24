package org.linguacap.catalogue;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.linguacap.catalogue.VersionDocument.VocabularyEntry;

/**
 * Réservoir des jeux d'un cours publié (EVO-157), sans base : ce que les jeux d'Apprentissage tirent pour un niveau,
 * construit uniquement depuis le cours LinguaKlar (aucune source tierce).
 * <ul>
 *   <li>mots : chaque entrée du lexique des modules, dans l'ordre du cours, sans doublon (même article et même mot : la
 *   première entrée gagne) ; un nom garde son genre (der, die, das) et son pluriel ; un mot garde la référence de son son
 *   dans le cours (EVO-147 : Écoute, Écrire le mot et Paires cachées sur tout le niveau et au défi du jour) ;</li>
 *   <li>verbes : infinitif, réfléchi, particule séparable, auxiliaire du parfait (haben ou sein), participe passé,
 *   prétérit et formes du présent, lus dans la note de l'entrée (« séparable : an|kommen · Perfekt : ist angekommen »,
 *   « stritt, hat gestritten », « ich nehme, du nimmst, er nimmt ») — une note ambiguë ne donne rien plutôt qu'une forme
 *   douteuse ;</li>
 *   <li>rections : préposition et cas (« sich an + accusatif gewöhnen », « + datif », « Wo? + datif · Wohin? + accusatif »)
 *   des verbes, des prépositions et des autres entrées ;</li>
 *   <li>phrases : exemples du lexique (4 à 10 mots, 160 caractères au plus, avec le mot en indice) et phrases à remettre
 *   en ordre des exercices et des révisions (une seule solution, 3 à 10 morceaux, sans support audio).</li>
 * </ul>
 * Le format ({@link #FORMAT}) change dès que le contenu du réservoir change : un réservoir plus ancien est reconstruit.
 * Un réservoir enregistré se relit même s'il porte un champ inconnu (EVO-147) : un retour arrière du Catalogue garde
 * les jeux du niveau au lieu de les rendre indisponibles.
 */
final class GamePoolBuilder {
    /** Format du réservoir ; à augmenter à chaque changement de ce qui est construit (2, EVO-147 : son des mots). */
    static final int FORMAT = 2;
    static final int MAX_WORDS = 3000;
    static final int MAX_SENTENCES = 2000;
    static final int SENTENCE_MIN_WORDS = 4;
    static final int SENTENCE_MAX_WORDS = 10;
    static final int ORDER_MIN_TOKENS = 3;
    static final int MAX_SENTENCE = 160;
    static final int MAX_TOKEN = 60;
    static final int MAX_HINT = 160;

    static final String ACCUSATIVE = "accusative";
    static final String DATIVE = "dative";
    static final String GENITIVE = "genitive";
    static final String EXAMPLE = "example";
    static final String EXERCISE = "exercise";

    private static final Set<String> ARTICLES = Set.of("der", "die", "das");
    /** Prépositions reconnues devant « + cas » ou en fin d'entrée (« sich wenden an »). */
    static final Set<String> PREPOSITIONS = Set.of("an", "auf", "aus", "bei", "bis", "durch", "für", "gegen", "hinter", "in",
            "mit", "nach", "neben", "ohne", "seit", "über", "um", "unter", "von", "vor", "zu", "zwischen", "wegen", "trotz",
            "statt", "während", "laut", "aufgrund", "infolge", "angesichts", "innerhalb", "außerhalb", "zufolge", "gegenüber");
    /** Mots d'une entrée qui ne sont pas le verbe (« sich », « etwas », « jemandem »…). */
    private static final Set<String> FILLERS = Set.of("sich", "etwas", "jemanden", "jemandem", "jemand", "jdn.", "jdm.",
            "etw.", "es");
    private static final String CASE = "(accusatif|acc\\.?|datif|dat\\.?|génitif|gén\\.?)";
    private static final Pattern PREP_CASE = Pattern.compile("(?iU)(?<![\\p{L}])(" + String.join("|", PREPOSITIONS)
            + ")\\s*\\+\\s*" + CASE + "(?![\\p{L}])");
    private static final Pattern LEADING_CASE = Pattern.compile("(?iU)^\\+\\s*" + CASE + "(?![\\p{L}])");
    private static final Pattern QUESTION_CASE = Pattern.compile("(?iU)^(wo|wohin)\\s*\\?\\s*\\+\\s*" + CASE + "(?![\\p{L}])");
    private static final Pattern SEPARABLE = Pattern.compile("(?iU)(?<![\\p{L}])(?<!in)(?<!non )séparable\\s*:\\s*([a-zäöüß]+)\\|([a-zäöüß]+)");
    private static final Pattern SEPARABLE_WORD = Pattern.compile("(?iU)(?<![\\p{L}])(?<!in)(?<!non )séparable(?![\\p{L}])");
    private static final Pattern INSEPARABLE = Pattern.compile("(?iU)(inséparable|non séparable)");
    private static final Pattern PERFECT = Pattern.compile("(?U)(?<![\\p{L}])(hat|ist)\\s+([a-zäöüß]{4,30})(?![\\p{L}])");
    private static final Pattern PRETERITE = Pattern.compile("(?U)^(?:([a-zäöüß]+),\\s*)?([a-zäöüß]+(?: [a-zäöüß]+)?),\\s*(hat|ist)\\s+([a-zäöüß]{4,30})$");
    /** Mots qui suivent parfois « hat » ou « ist » sans être un participe. */
    private static final Set<String> NOT_PARTICIPLES = Set.of("gestern", "gern", "gerne", "gegen", "genug");
    private static final Pattern PERFECT_WITH_SEIN = Pattern.compile("(?iU)(parfait|perfekt)\\s+avec\\s+sein");
    private static final Pattern PERSON_FORM = Pattern.compile("(?U)(ich|du|er|es|wir|ihr|Sie)\\s+([a-zäöüß]+)");
    private static final Pattern IRREGULAR_LABEL = Pattern.compile("(?iU)^(irrégulier|présent)\\s*:\\s*");
    private static final Pattern SEGMENTS = Pattern.compile("\\s*[·;]\\s*");
    private static final Pattern SPACES = Pattern.compile("\\s+");
    private static final Pattern ORDER_INSTRUCTION = Pattern.compile("(?iU)\\[fr\\??]\\s*");
    /** « Commencez par « X » », « en commençant par « X » », « La phrase commence par « X » ». */
    private static final Pattern START_WITH = Pattern.compile(
            "(?iU)(?:,\\s*)?(?:la phrase\\s+)?(?:en\\s+)?commen[cç]\\p{L}*\\s+par\\s+«\\s*([^»]{1,60}?)\\s*»\\s*[.:]?");
    /** Instruction générique d'une phrase à remettre en ordre. */
    private static final Pattern REORDER = Pattern.compile(
            "(?iU)(?:,\\s*)?(?:remettez|replacez|mettez)\\s+les\\s+(?:mots|éléments|groupes)(?:\\s+de\\s+la\\s+phrase)?\\s+dans\\s+(?:le\\s+bon\\s+)?(?:l[’']\\s*)?ordre\\s*[.:]?");
    /** Ponctuation restée seule en tête ou en fin après le retrait de l'instruction. */
    private static final Pattern LEFTOVER = Pattern.compile("(?U)^[\\s,.:;·–-]+|[\\s,:;·–-]+$");

    private GamePoolBuilder() {}

    // ---------------------------------------------------------------------------------------------------------------
    // Entrées et formes

    /** Module du cours et son lexique, dans l'ordre du cours. */
    record SourceModule(String id, String title, int position, List<VocabularyEntry> vocabulary) {}

    /** Phrase à remettre en ordre d'un exercice : solutions (listes de morceaux) et consigne française. */
    record SourceOrder(String moduleId, String lessonId, String questionId, String prompt, List<List<String>> answers) {}

    /** Réservoir d'un cours publié, tel qu'il est enregistré et servi. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Pool(int format, UUID versionId, String languageId, String levelCode, String builtAt, Counts counts,
                       List<ModuleRef> modules, List<Word> words, List<Sentence> sentences) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ModuleRef(String id, String title, int position) {}

    /**
     * Mot du réservoir. ref : « module/entrée » (la carte du lexique correspondante est « NIVEAU/module/entrée ») ;
     * article : der, die ou das (noms) ou null ; plural : forme complète du pluriel ou null ; verb : formes du verbe ou
     * null ; governs : rections lues dans la note ([] sinon) ; order : rang dans le cours ; audio (EVO-147) : son du mot
     * dans le cours ou null.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Word(String ref, String moduleId, String entryId, String word, String article, String plural,
                       String partOfSpeech, String translation, String translationEn, String example, Verb verb,
                       List<Government> governs, int order, Audio audio) {
        /** Mot sans son. */
        public Word(String ref, String moduleId, String entryId, String word, String article, String plural,
                    String partOfSpeech, String translation, String translationEn, String example, Verb verb,
                    List<Government> governs, int order) {
            this(ref, moduleId, entryId, word, article, plural, partOfSpeech, translation, translationEn, example, verb, governs,
                    order, null);
        }
    }

    /**
     * Son d'un mot (EVO-147) : fichier de Médias (assetId, version) et passage en secondes, comme l'entrée du lexique ;
     * Apprentissage en demande l'adresse temporaire au moment de la partie.
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Audio(String assetId, int assetVersion, double start, double end) {}

    /**
     * Verbe : infinitive (sans « sich » ni préposition), reflexive, separable (true, false ou null si la note ne dit
     * rien), prefix (particule séparable), auxiliary (haben ou sein), participle, preterite (3e personne du singulier),
     * present (formes données par la note : ich, du, er, wir, ihr, Sie).
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Verb(String infinitive, boolean reflexive, Boolean separable, String prefix, String auxiliary,
                       String participle, String preterite, Map<String, String> present) {}

    /** Rection : préposition (ou null : complément sans préposition), cas, question wo ou wohin (prépositions mixtes). */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Government(String preposition, @JsonProperty("case") String grammaticalCase, String question) {}

    /**
     * Phrase : tokens (morceaux dans l'ordre juste, un mot par morceau pour un exemple), source example ou exercise,
     * wordRef (mot du lexique de la phrase), hint (mot en indice, « der Tisch », ou consigne de l'exercice) et
     * hintTranslation.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Sentence(String ref, String moduleId, String text, List<String> tokens, String source, String wordRef,
                           String hint, String hintTranslation) {}

    /** Comptes du réservoir (administration, contrôle des jeux possibles). */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Counts(int modules, int words, int nouns, int plurals, int verbs, int participles, int separable,
                         int governments, int sentences, int exerciseSentences) {}

    // ---------------------------------------------------------------------------------------------------------------
    // Construction

    static Pool build(UUID versionId, String languageId, String levelCode, String builtAt, List<SourceModule> modules,
                      List<SourceOrder> orders) {
        List<ModuleRef> moduleRefs = new ArrayList<>();
        Map<String, Word> words = new LinkedHashMap<>();
        Map<String, List<Word>> byModule = new LinkedHashMap<>();
        int order = 0;
        for (SourceModule module : modules) {
            moduleRefs.add(new ModuleRef(module.id(), text(module.title()), module.position()));
            for (VocabularyEntry entry : module.vocabulary() == null ? List.<VocabularyEntry>of() : module.vocabulary()) {
                Word word = word(module.id(), entry, order);
                if (word == null) continue;
                order++;
                if (words.size() >= MAX_WORDS) break;
                if (words.putIfAbsent(wordKey(word.article(), word.word()), word) == null) {
                    byModule.computeIfAbsent(module.id(), key -> new ArrayList<>()).add(word);
                }
            }
        }
        Map<String, Sentence> sentences = new LinkedHashMap<>();
        for (Word word : words.values()) {
            Sentence sentence = exampleSentence(word);
            if (sentence != null && sentences.size() < MAX_SENTENCES) sentences.putIfAbsent(sentenceKey(sentence.text()), sentence);
        }
        for (SourceOrder source : orders == null ? List.<SourceOrder>of() : orders) {
            Sentence sentence = orderSentence(source, byModule.getOrDefault(source.moduleId(), List.of()), words.values());
            if (sentence != null && sentences.size() < MAX_SENTENCES) sentences.putIfAbsent(sentenceKey(sentence.text()), sentence);
        }
        List<Word> list = List.copyOf(words.values());
        List<Sentence> phrases = List.copyOf(sentences.values());
        return new Pool(FORMAT, versionId, languageId, levelCode, builtAt, counts(moduleRefs.size(), list, phrases),
                List.copyOf(moduleRefs), list, phrases);
    }

    static Counts counts(int modules, List<Word> words, List<Sentence> sentences) {
        int nouns = 0;
        int plurals = 0;
        int verbs = 0;
        int participles = 0;
        int separable = 0;
        int governments = 0;
        for (Word word : words) {
            if (word.article() != null) nouns++;
            if (word.plural() != null) plurals++;
            if (word.verb() != null) {
                verbs++;
                if (word.verb().participle() != null) participles++;
                if (Boolean.TRUE.equals(word.verb().separable())) separable++;
            }
            if (word.governs() != null && !word.governs().isEmpty()) governments++;
        }
        int exercise = (int) sentences.stream().filter(sentence -> EXERCISE.equals(sentence.source())).count();
        return new Counts(modules, words.size(), nouns, plurals, verbs, participles, separable, governments, sentences.size(),
                exercise);
    }

    /** Mot gardé : identifiant, mot et traduction présents ; null sinon. */
    static Word word(String moduleId, VocabularyEntry entry, int order) {
        if (entry == null || entry.id() == null || entry.id().isBlank()) return null;
        String word = clean(entry.word());
        String translation = clean(entry.translation());
        if (word.isEmpty() || translation.isEmpty() || word.length() > 80 || translation.length() > 160) return null;
        String article = clean(entry.article()).toLowerCase(Locale.ROOT);
        article = ARTICLES.contains(article) ? article : null;
        String partOfSpeech = clean(entry.partOfSpeech());
        String plural = clean(entry.plural());
        plural = plural.isEmpty() || plural.length() > 80 || plural.equals("-") || plural.equals("—") ? null : plural;
        String note = clean(entry.note());
        Verb verb = "verb".equals(partOfSpeech) ? verb(word, note) : null;
        List<Government> governs = governs(word, partOfSpeech, note);
        String translationEn = clean(entry.translationEn());
        String example = clean(entry.example());
        return new Word(moduleId + "/" + entry.id(), moduleId, entry.id(), word, article, plural,
                partOfSpeech.isEmpty() ? null : partOfSpeech, translation, translationEn.isEmpty() ? null : translationEn,
                example.isEmpty() ? null : example, verb, governs, order, audio(entry.audio()));
    }

    /** Son de l'entrée (EVO-147), comme les cartes du lexique : fichier nommé et passage non vide ; null sinon. */
    static Audio audio(VersionDocument.VocabularyAudio audio) {
        if (audio == null || audio.assetId() == null || audio.assetId().isBlank() || !(audio.end() > audio.start())) return null;
        return new Audio(audio.assetId().strip(), audio.assetVersion(), audio.start(), audio.end());
    }

    /** Formes d'un verbe lues dans sa note (et dans l'entrée : « sich », préposition finale). */
    static Verb verb(String word, String note) {
        List<String> tokens = new ArrayList<>(List.of(SPACES.split(word.strip())));
        boolean reflexive = tokens.stream().anyMatch(token -> token.equals("sich"));
        tokens.removeIf(FILLERS::contains);
        if (!tokens.isEmpty() && PREPOSITIONS.contains(tokens.get(0)) && tokens.size() > 1) tokens.remove(0);
        if (!tokens.isEmpty() && PREPOSITIONS.contains(tokens.get(tokens.size() - 1)) && tokens.size() > 1) {
            tokens.remove(tokens.size() - 1);
        }
        String infinitive = tokens.size() == 1 && tokens.get(0).matches("(?U)[a-zäöüß]+n") ? tokens.get(0) : null;
        Boolean separable = null;
        String prefix = null;
        Matcher split = SEPARABLE.matcher(note);
        if (split.find()) {
            String joined = split.group(1) + split.group(2);
            if (infinitive == null || infinitive.equalsIgnoreCase(joined)) {
                separable = true;
                prefix = split.group(1).toLowerCase(Locale.GERMAN);
            }
        } else if (INSEPARABLE.matcher(note).find()) {
            separable = false;
        } else if (SEPARABLE_WORD.matcher(note).find()) {
            separable = true;
        }
        String auxiliary = null;
        String participle = null;
        Set<String> participles = new LinkedHashSet<>();
        Set<String> auxiliaries = new LinkedHashSet<>();
        Matcher perfect = PERFECT.matcher(note);
        while (perfect.find()) {
            String candidate = perfect.group(2);
            if (!participleLike(candidate, infinitive)) continue;
            participles.add(candidate);
            auxiliaries.add(perfect.group(1));
        }
        if (participles.size() == 1 && auxiliaries.size() == 1) {
            participle = participles.iterator().next();
            auxiliary = "ist".equals(auxiliaries.iterator().next()) ? "sein" : "haben";
        } else if (participles.isEmpty() && PERFECT_WITH_SEIN.matcher(note).find()) {
            auxiliary = "sein";
        }
        String preterite = null;
        Map<String, String> present = new LinkedHashMap<>();
        for (String segment : SEGMENTS.split(note)) {
            String part = segment.strip();
            Matcher past = PRETERITE.matcher(part);
            if (past.matches() && participles.size() == 1 && past.group(4).equals(participle)) {
                preterite = past.group(2);
                if (past.group(1) != null && !present.containsKey("er")) present.put("er", past.group(1));
                continue;
            }
            present.putAll(personForms(part));
        }
        return new Verb(infinitive, reflexive, separable, prefix, auxiliary, participle, preterite,
                present.isEmpty() ? null : Map.copyOf(present));
    }

    /** Participe plausible : finit par -t ou -en (-n), et commence par ge- ou ressemble au verbe (sans ge-). */
    static boolean participleLike(String candidate, String infinitive) {
        if (!(candidate.endsWith("t") || candidate.endsWith("n")) || NOT_PARTICIPLES.contains(candidate)) return false;
        if (candidate.contains("ge")) return true;
        if (infinitive == null) return false;
        String stem = infinitive.endsWith("ieren") ? infinitive.substring(0, infinitive.length() - 3)
                : infinitive.length() > 4 ? infinitive.substring(0, infinitive.length() - 3) : infinitive;
        return candidate.startsWith(stem.substring(0, Math.min(stem.length(), 4)));
    }

    /**
     * Formes du présent d'un segment entièrement fait de « pronom forme » séparés par des virgules (« ich heiße, du
     * heißt ») ; « sie » minuscule (ambigu) et tout autre segment ne donnent rien.
     */
    static Map<String, String> personForms(String segment) {
        String body = IRREGULAR_LABEL.matcher(segment.strip()).replaceFirst("");
        if (body.isEmpty()) return Map.of();
        Map<String, String> forms = new LinkedHashMap<>();
        for (String piece : body.split(",")) {
            Matcher matcher = PERSON_FORM.matcher(piece.strip());
            if (!matcher.matches()) return Map.of();
            String person = matcher.group(1);
            String key = switch (person) {
                case "er", "es" -> "er";
                default -> person;
            };
            forms.putIfAbsent(key, matcher.group(2));
        }
        return forms;
    }

    /** Rections d'une entrée : préposition + cas, « + cas » en tête d'un segment, « Wo? / Wohin? + cas ». */
    static List<Government> governs(String word, String partOfSpeech, String note) {
        if (note == null || note.isBlank()) return List.of();
        Set<Government> found = new LinkedHashSet<>();
        List<String> tokens = List.of(SPACES.split(word.strip()));
        String trailing = tokens.size() > 1 && PREPOSITIONS.contains(tokens.get(tokens.size() - 1))
                ? tokens.get(tokens.size() - 1) : tokens.size() > 1 && PREPOSITIONS.contains(tokens.get(0)) ? tokens.get(0) : null;
        String self = "preposition".equals(partOfSpeech) && PREPOSITIONS.contains(word.strip().toLowerCase(Locale.GERMAN))
                ? word.strip().toLowerCase(Locale.GERMAN) : null;
        for (String segment : SEGMENTS.split(note)) {
            String part = segment.strip();
            Matcher question = QUESTION_CASE.matcher(part);
            if (question.find()) {
                found.add(new Government(self, caseOf(question.group(2)), question.group(1).toLowerCase(Locale.ROOT)));
                continue;
            }
            Matcher leading = LEADING_CASE.matcher(part);
            if (leading.find()) {
                found.add(new Government(self != null ? self : trailing, caseOf(leading.group(1)), null));
                continue;
            }
            Matcher pair = PREP_CASE.matcher(part);
            while (pair.find()) {
                found.add(new Government(pair.group(1).toLowerCase(Locale.GERMAN), caseOf(pair.group(2)), null));
            }
        }
        return List.copyOf(found);
    }

    static String caseOf(String label) {
        String value = label.toLowerCase(Locale.ROOT);
        if (value.startsWith("acc")) return ACCUSATIVE;
        if (value.startsWith("dat")) return DATIVE;
        return GENITIVE;
    }

    /** Exemple du lexique : 4 à 10 mots, 160 caractères au plus ; le mot (avec son article) en indice. */
    static Sentence exampleSentence(Word word) {
        String text = normalize(word.example());
        if (text.isEmpty() || text.length() > MAX_SENTENCE) return null;
        List<String> tokens = List.of(text.split(" "));
        if (tokens.size() < SENTENCE_MIN_WORDS || tokens.size() > SENTENCE_MAX_WORDS) return null;
        String hint = (word.article() == null ? "" : word.article() + " ") + word.word();
        return new Sentence("w:" + word.ref(), word.moduleId(), text, tokens, EXAMPLE, word.ref(), hint, word.translation());
    }

    /**
     * Phrase d'un exercice : une seule solution, 3 à 10 morceaux non vides, 160 caractères au plus ; l'indice est un mot du
     * lexique présent dans la phrase (du module d'abord, puis du niveau ; un nom avant un verbe), sinon la consigne
     * française quand elle dit quelque chose (contexte, début imposé), sinon aucun indice.
     */
    static Sentence orderSentence(SourceOrder source, List<Word> moduleWords, java.util.Collection<Word> levelWords) {
        if (source == null || source.answers() == null || source.answers().size() != 1) return null;
        List<String> tokens = new ArrayList<>();
        for (String token : source.answers().get(0) == null ? List.<String>of() : source.answers().get(0)) {
            String clean = normalize(token);
            if (clean.isEmpty() || clean.length() > MAX_TOKEN) return null;
            tokens.add(clean);
        }
        if (tokens.size() < ORDER_MIN_TOKENS || tokens.size() > SENTENCE_MAX_WORDS) return null;
        String text = normalize(String.join(" ", tokens));
        if (text.length() > MAX_SENTENCE) return null;
        Word hintWord = hintWord(text, moduleWords);
        if (hintWord == null) hintWord = hintWord(text, List.copyOf(levelWords));
        String ref = "q:" + source.lessonId() + "/" + source.questionId();
        String prompt = orderPrompt(source.prompt());
        if (hintWord != null) {
            String hint = (hintWord.article() == null ? "" : hintWord.article() + " ") + hintWord.word();
            return new Sentence(ref, source.moduleId(), text, List.copyOf(tokens), EXERCISE, hintWord.ref(), hint,
                    hintWord.translation());
        }
        return new Sentence(ref, source.moduleId(), text, List.copyOf(tokens), EXERCISE, null, null, prompt);
    }

    /**
     * Indice tiré de la consigne française d'un exercice (la partie après « [fr] » d'une consigne bilingue) : le contexte
     * (« La médecin interdit le sport. ») et le début imposé (« Commencez par « Am Sonntag ». »), sans l'instruction
     * générique « Remettez les mots dans l'ordre » ; null s'il ne reste rien ou si la consigne renvoie à un support.
     */
    static String orderPrompt(String prompt) {
        String value = clean(prompt);
        Matcher french = ORDER_INSTRUCTION.matcher(value);
        if (french.find()) value = value.substring(french.end()).strip();
        if (value.isEmpty() || QuizPoolResource.NEEDS_SUPPORT.matcher(value).find()) return null;
        Matcher start = START_WITH.matcher(value);
        String begin = start.find() ? "Commencez par « " + start.group(1).strip() + " »." : null;
        String context = START_WITH.matcher(value).replaceAll(" ");
        context = REORDER.matcher(context).replaceAll(" ");
        context = SPACES.matcher(context).replaceAll(" ").strip();
        context = LEFTOVER.matcher(context).replaceAll("").strip();
        if (context.length() < 8) context = "";
        else if (!context.matches("(?s).*[.!?]$")) context = context + ".";
        String hint = (context + (begin == null ? "" : (context.isEmpty() ? "" : " ") + begin)).strip();
        if (hint.isEmpty() || hint.length() > MAX_HINT) return null;
        return Character.toUpperCase(hint.charAt(0)) + hint.substring(1);
    }

    /** Mot du module présent dans la phrase (mot entier, sans tenir compte de la casse) : un nom d'abord, puis un verbe. */
    static Word hintWord(String text, List<Word> moduleWords) {
        Set<String> present = new LinkedHashSet<>();
        for (String token : text.toLowerCase(Locale.GERMAN).split("[^\\p{L}ß]+")) {
            if (!token.isEmpty()) present.add(token);
        }
        Word verb = null;
        for (Word word : moduleWords) {
            String lower = word.word().toLowerCase(Locale.GERMAN);
            if (lower.contains(" ") || lower.length() < 3) continue;
            if (word.article() != null && present.contains(lower)) return word;
            if (verb == null && word.verb() != null && present.contains(lower)) verb = word;
        }
        return verb;
    }

    static String wordKey(String article, String word) {
        String head = article == null ? word : article + " " + word;
        return Normalizer.normalize(head, Normalizer.Form.NFC).strip().toLowerCase(Locale.GERMAN);
    }

    static String sentenceKey(String text) {
        return normalize(text).toLowerCase(Locale.GERMAN);
    }

    static String normalize(String value) {
        return value == null ? "" : SPACES.matcher(Normalizer.normalize(value, Normalizer.Form.NFC).strip()).replaceAll(" ");
    }

    private static String clean(String value) {
        return normalize(value);
    }

    private static String text(String value) {
        return value == null ? "" : value.strip();
    }
}
