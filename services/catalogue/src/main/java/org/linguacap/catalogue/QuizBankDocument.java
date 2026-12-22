package org.linguacap.catalogue;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Banque de quiz LinguaKlar d'un niveau (EVO-156), versionnée comme un cours : brouillon, version publiée, versions
 * retirées gardées pour l'historique et le retour à une version. Les questions sont celles du quiz en direct (choix de 2 à
 * 4 réponses, vrai-faux) avec un identifiant stable, un thème et une difficulté ; les quiz LinguaKlar du soir et les
 * parties rapides tirent la version publiée du niveau, complétée par des questions des cours (courseShare pour cent).
 *
 * <p>Format du document d'import et règles : content/quiz/README.md ; mêmes règles côté outil :
 * infra/content/quiz-lib.mjs. Le contrôle de structure refuse (400) un document mal formé sans rien enregistrer ; le
 * contrôle de complétude ({@link #check}) liste ce qui bloque la publication et des conseils qui ne la bloquent pas.
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record QuizBankDocument(UUID id, String levelId, String levelCode, int number, String status, String title,
                               String description, int courseShare, String note, List<Question> questions, Counts counts,
                               String source, String savedVia, Integer restoredFrom, int revision, String contentHash,
                               String createdAt, String updatedAt, String publishedAt, String retiredAt) {

    /** Version du format du document d'import. */
    static final int FORMAT = 1;
    static final List<String> THEMES = List.of("vocabulaire", "genre", "grammaire", "conjugaison", "expressions", "culture");
    static final Map<String, String> THEME_LABELS = Map.of("vocabulaire", "Vocabulaire", "genre", "Genre et pluriel",
            "grammaire", "Grammaire", "conjugaison", "Conjugaison", "expressions", "Expressions et situations",
            "culture", "Culture");
    static final String CHOICE = "choice";
    static final String TRUE_FALSE = "true_false";
    static final int MAX_TITLE = 120;
    static final int MAX_DESCRIPTION = 2000;
    static final int MAX_NOTE = 300;
    static final int MAX_ID = 60;
    static final int MAX_PROMPT = 200;
    static final int MAX_LABEL = 80;
    static final int MAX_EXPLANATION = 300;
    static final int MAX_QUESTIONS = 1000;
    /** Questions au moins pour publier : dix quiz du soir sans répétition à la première semaine. */
    static final int MIN_QUESTIONS = 30;
    static final int MAX_COURSE_SHARE = 50;
    static final int DEFAULT_COURSE_SHARE = 20;
    /** Erreurs de structure renvoyées au plus dans une réponse 400. */
    static final int MAX_ERRORS = 50;
    static final Pattern QUESTION_ID = Pattern.compile("[a-z0-9]+(-[a-z0-9]+)*");
    static final Pattern OPTION_ID = Pattern.compile("[a-z0-9]{1,8}");
    static final Pattern LEVEL_ID = Pattern.compile("[abc][12]");
    /** Énoncé qui renvoie à un support absent du quiz (texte, son, image) : même liste que le générateur du quiz en direct. */
    static final Pattern NEEDS_SUPPORT = Pattern.compile(
            "(?iU)\\b(écoutez|écoute|entendez|audio|enregistrement|le texte|ce texte|du texte|le document|ce document"
                    + "|le dialogue|ce dialogue|l[’']annonce|le message|ce message|l[’']image|la photo|d[’']après|selon le)\\b");
    private static final double LONG_ANSWER_RATIO = 1.6;
    private static final int LONG_ANSWER_MIN = 12;
    private static final Set<String> BANK_FIELDS = Set.of("format", "levelId", "title", "description", "courseShare", "note",
            "questions");
    private static final Set<String> QUESTION_FIELDS = Set.of("id", "kind", "theme", "difficulty", "prompt", "options", "answer",
            "explanation", "points");
    private static final Set<String> OPTION_FIELDS = Set.of("id", "label", "correct");

    /** Question : options pour un choix (une seule correcte), answer pour un vrai-faux. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Question(String id, String kind, String theme, int difficulty, String prompt, List<Option> options,
                           Boolean answer, String explanation, String points) {}

    public record Option(String id, String label, boolean correct) {}

    /** Contenu d'une version : ce que l'éditeur enregistre et ce qu'un document d'import apporte. */
    public record Content(String levelId, String title, String description, int courseShare, String note,
                          List<Question> questions) {}

    /** Répartition des questions par thème, par type et par difficulté (« 1 », « 2 », « 3 »). */
    public record Counts(int total, Map<String, Integer> themes, Map<String, Integer> kinds, Map<String, Integer> difficulties) {}

    /** Point relevé par le contrôle : questionId (null pour la banque entière) et explication. */
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Finding(String questionId, String message) {}

    public record Checks(boolean publishable, List<Finding> issues, List<Finding> warnings, Counts counts) {}

    /** Écart avec une autre version (la publiée), par identifiant de question. */
    public record Changes(Integer against, int added, int changed, int removed, List<String> addedIds,
                          List<String> changedIds, List<String> removedIds) {}

    /** Version sans ses questions, pour l'historique. */
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Summary(UUID id, String levelId, String levelCode, int number, String status, String title,
                          int questionCount, Counts counts, int courseShare, String source, String savedVia, String note,
                          Integer restoredFrom, int revision, String createdAt, String updatedAt, String publishedAt,
                          String retiredAt) {}

    Summary summary() {
        return new Summary(id, levelId, levelCode, number, status, title, questions.size(), counts, courseShare, source, savedVia,
                note, restoredFrom, revision, createdAt, updatedAt, publishedAt, retiredAt);
    }

    Content content() {
        return new Content(levelId, title, description, courseShare, note, questions);
    }

    // ——— Lecture et contrôle de structure ———

    /**
     * Lit un document (import ou enregistrement de l'éditeur) : champs connus seulement, tailles, identifiants, types et
     * thèmes ; refuse (400 avec la liste des erreurs) un document mal formé. Les textes sont débarrassés des espaces en
     * trop ; difficulté 2 et points standard par défaut. Un brouillon peut rester incomplet (énoncé vide, bonne réponse
     * pas encore cochée) : c'est le contrôle de complétude qui le signale.
     *
     * @param requireLevel le document porte son niveau (import) ; sinon le niveau est celui de la version (éditeur)
     * @param extraFields champs admis en plus (par exemple « revision » de l'éditeur), ignorés ici
     */
    static Content parse(JsonNode node, boolean requireLevel, Set<String> extraFields) {
        List<String> errors = new ArrayList<>();
        if (node == null || !node.isObject()) throw invalid(List.of("Un objet JSON est attendu."));
        for (Iterator<String> names = node.fieldNames(); names.hasNext(); ) {
            String field = names.next();
            if (!BANK_FIELDS.contains(field) && !extraFields.contains(field)) errors.add("Champ inconnu « " + field + " ».");
        }
        JsonNode format = node.get("format");
        if (format != null && !format.isNull() && !(format.isInt() && format.asInt() == FORMAT)) {
            errors.add("Format " + format.asText() + " inconnu (format 1 attendu).");
        }
        String levelId = null;
        if (requireLevel) {
            JsonNode level = node.get("levelId");
            levelId = level != null && level.isTextual() ? level.asText().strip().toLowerCase(Locale.ROOT) : "";
            if (!LEVEL_ID.matcher(levelId).matches()) errors.add("levelId : niveau a1 à c2 attendu.");
        }
        String title = text(node, "title", MAX_TITLE, errors);
        String description = text(node, "description", MAX_DESCRIPTION, errors);
        String note = text(node, "note", MAX_NOTE, errors);
        int courseShare = DEFAULT_COURSE_SHARE;
        JsonNode share = node.get("courseShare");
        if (share != null && !share.isNull()) {
            if (!share.isInt() || share.asInt() < 0 || share.asInt() > MAX_COURSE_SHARE) {
                errors.add("courseShare : nombre entier de 0 à 50 (pour cent).");
            } else {
                courseShare = share.asInt();
            }
        }
        List<Question> questions = new ArrayList<>();
        JsonNode list = node.get("questions");
        if (list == null || !list.isArray()) {
            errors.add("questions : liste attendue.");
        } else if (list.size() > MAX_QUESTIONS) {
            errors.add("Une banque compte 1000 questions au plus.");
        } else {
            Set<String> ids = new HashSet<>();
            for (int index = 0; index < list.size(); index++) {
                Question question = question(list.get(index), index, ids, errors);
                if (question != null) questions.add(question);
            }
        }
        if (!errors.isEmpty()) throw invalid(errors);
        return new Content(levelId, title, description, courseShare, note, List.copyOf(questions));
    }

    private static Question question(JsonNode node, int index, Set<String> ids, List<String> errors) {
        String at = "Question " + (index + 1);
        if (node == null || !node.isObject()) {
            errors.add(at + " : objet attendu.");
            return null;
        }
        JsonNode idNode = node.get("id");
        String id = idNode != null && idNode.isTextual() ? idNode.asText() : "";
        if (!id.isEmpty() && id.length() <= MAX_ID) at = "Question " + (index + 1) + " (" + id + ")";
        int before = errors.size();
        for (Iterator<String> names = node.fieldNames(); names.hasNext(); ) {
            String field = names.next();
            if (!QUESTION_FIELDS.contains(field)) errors.add(at + " : champ inconnu « " + field + " ».");
        }
        if (id.isEmpty() || id.length() > MAX_ID || !QUESTION_ID.matcher(id).matches()) {
            errors.add(at + " : identifiant en minuscules, chiffres et tirets (60 caractères au plus).");
        } else if (!ids.add(id)) {
            errors.add(at + " : identifiant en double.");
        }
        String kind = node.path("kind").asText("");
        if (!CHOICE.equals(kind) && !TRUE_FALSE.equals(kind)) errors.add(at + " : type choice ou true_false attendu.");
        String theme = node.path("theme").asText("");
        if (!THEMES.contains(theme)) {
            errors.add(at + " : thème inconnu (vocabulaire, genre, grammaire, conjugaison, expressions, culture).");
        }
        int difficulty = 2;
        JsonNode level = node.get("difficulty");
        if (level != null && !level.isNull()) {
            if (!level.isInt() || level.asInt() < 1 || level.asInt() > 3) errors.add(at + " : difficulté 1, 2 ou 3.");
            else difficulty = level.asInt();
        }
        String points = "standard";
        JsonNode pointsNode = node.get("points");
        if (pointsNode != null && !pointsNode.isNull()) {
            if (!pointsNode.isTextual() || !Set.of("standard", "double").contains(pointsNode.asText())) {
                errors.add(at + " : points standard ou double.");
            } else {
                points = pointsNode.asText();
            }
        }
        String prompt = questionText(node.get("prompt"), MAX_PROMPT, at + " : énoncé de 200 caractères au plus.", errors);
        String explanation = questionText(node.get("explanation"), MAX_EXPLANATION,
                at + " : explication de 300 caractères au plus.", errors);
        List<Option> options = null;
        Boolean answer = null;
        JsonNode optionsNode = node.get("options");
        JsonNode answerNode = node.get("answer");
        if (TRUE_FALSE.equals(kind)) {
            if (optionsNode != null && !optionsNode.isNull()) {
                errors.add(at + " : un vrai-faux n’a pas de réponses à écrire (answer: true ou false).");
            }
            if (answerNode != null && !answerNode.isNull() && !answerNode.isBoolean()) {
                errors.add(at + " : answer vaut true (vrai) ou false (faux).");
            } else if (answerNode != null && answerNode.isBoolean()) {
                answer = answerNode.asBoolean();
            }
        } else if (CHOICE.equals(kind)) {
            if (answerNode != null && !answerNode.isNull()) errors.add(at + " : answer est réservé aux vrai-faux.");
            if (optionsNode == null || !optionsNode.isArray() || optionsNode.size() > 4) {
                errors.add(at + " : de 2 à 4 réponses dans une liste « options ».");
            } else {
                options = new ArrayList<>();
                Set<String> optionIds = new HashSet<>();
                for (int position = 0; position < optionsNode.size(); position++) {
                    Option option = option(optionsNode.get(position), at + ", réponse " + (position + 1), optionIds, errors);
                    if (option != null) options.add(option);
                }
                options = List.copyOf(options);
            }
        }
        if (errors.size() > before) return null;
        return new Question(id, kind, theme, difficulty, prompt, options, answer, explanation.isEmpty() ? null : explanation,
                points);
    }

    private static Option option(JsonNode node, String at, Set<String> ids, List<String> errors) {
        if (node == null || !node.isObject()) {
            errors.add(at + " : objet attendu.");
            return null;
        }
        int before = errors.size();
        for (Iterator<String> names = node.fieldNames(); names.hasNext(); ) {
            String field = names.next();
            if (!OPTION_FIELDS.contains(field)) errors.add(at + " : champ inconnu « " + field + " ».");
        }
        String id = node.path("id").isTextual() ? node.path("id").asText() : "";
        if (!OPTION_ID.matcher(id).matches() || !ids.add(id)) {
            errors.add(at + " : identifiant de 1 à 8 minuscules ou chiffres, unique.");
        }
        String label = questionText(node.get("label"), MAX_LABEL, at + " : 80 caractères au plus.", errors);
        JsonNode correct = node.get("correct");
        if (correct != null && !correct.isNull() && !correct.isBoolean()) errors.add(at + " : correct vaut true ou false.");
        if (errors.size() > before) return null;
        return new Option(id, label, correct != null && correct.asBoolean(false));
    }

    private static String text(JsonNode node, String field, int max, List<String> errors) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) return "";
        if (!value.isTextual()) {
            errors.add(field + " : texte attendu.");
            return "";
        }
        String text = field.equals("description") ? value.asText().strip() : clean(value.asText());
        if (text.length() > max) errors.add(field + " : " + max + " caractères au plus.");
        return text;
    }

    private static String questionText(JsonNode value, int max, String tooLong, List<String> errors) {
        if (value == null || value.isNull()) return "";
        if (!value.isTextual()) {
            errors.add(tooLong);
            return "";
        }
        String text = clean(value.asText());
        if (text.length() > max) errors.add(tooLong);
        return text;
    }

    /** Espaces fusionnés et bords retirés (une question s'affiche sur une ligne). */
    static String clean(String value) {
        return value == null ? "" : value.replaceAll("\\s+", " ").strip();
    }

    /** 400 avec la liste des erreurs de structure (les {@value #MAX_ERRORS} premières). */
    static WebApplicationException invalid(List<String> errors) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", "INVALID_INPUT");
        body.put("message", errors.size() == 1 ? errors.get(0) : errors.get(0) + " (" + errors.size() + " erreurs à corriger)");
        body.put("errors", errors.subList(0, Math.min(errors.size(), MAX_ERRORS)));
        return new WebApplicationException(Response.status(400).type(MediaType.APPLICATION_JSON_TYPE)
                .header("Cache-Control", "no-store").entity(body).build());
    }

    // ——— Contrôle de complétude et conseils ———

    /** Ce qui bloque la publication (issues) et les conseils (warnings) ; mêmes règles que infra/content/quiz-lib.mjs. */
    static Checks check(Content content) {
        List<Finding> issues = new ArrayList<>();
        List<Finding> warnings = new ArrayList<>();
        List<Question> questions = content.questions();
        if (content.title().isBlank()) issues.add(new Finding(null, "Donnez un titre à la banque."));
        if (questions.size() < MIN_QUESTIONS) {
            issues.add(new Finding(null, "Une banque publiée compte 30 questions au moins (" + questions.size()
                    + " pour l’instant)."));
        }
        Map<String, Integer> prompts = new HashMap<>();
        for (int index = 0; index < questions.size(); index++) {
            Question question = questions.get(index);
            String at = "Question " + (index + 1);
            String prompt = question.prompt();
            if (prompt.isEmpty()) {
                issues.add(new Finding(question.id(), at + " : écrivez l’énoncé."));
            } else {
                Integer seen = prompts.putIfAbsent(key(prompt), index);
                if (seen != null) issues.add(new Finding(question.id(), at + " : même énoncé que la question " + (seen + 1) + "."));
                if (NEEDS_SUPPORT.matcher(prompt).find()) {
                    warnings.add(new Finding(question.id(),
                            at + " : l’énoncé renvoie à un texte, un son ou une image que le quiz ne montre pas."));
                }
            }
            if (TRUE_FALSE.equals(question.kind())) {
                if (question.answer() == null) issues.add(new Finding(question.id(), at + " : choisissez Vrai ou Faux."));
            } else {
                List<Option> options = question.options() == null ? List.of() : question.options();
                if (options.size() < 2) issues.add(new Finding(question.id(), at + " : proposez de 2 à 4 réponses."));
                List<String> labels = options.stream().map(Option::label).filter(label -> !label.isEmpty()).toList();
                if (labels.size() < options.size()) issues.add(new Finding(question.id(), at + " : chaque réponse a un texte."));
                if (labels.stream().map(QuizBankDocument::key).distinct().count() < labels.size()) {
                    issues.add(new Finding(question.id(), at + " : deux réponses sont identiques."));
                }
                List<Option> correct = options.stream().filter(Option::correct).toList();
                if (correct.size() != 1) {
                    issues.add(new Finding(question.id(), at + " : cochez une seule bonne réponse."));
                } else {
                    int answer = correct.get(0).label().length();
                    int longest = options.stream().filter(option -> !option.correct()).mapToInt(option -> option.label().length())
                            .max().orElse(0);
                    if (answer >= LONG_ANSWER_MIN && longest > 0 && answer > LONG_ANSWER_RATIO * longest) {
                        warnings.add(new Finding(question.id(),
                                at + " : la bonne réponse, bien plus longue que les autres, se devine."));
                    }
                }
            }
            if (question.explanation() == null || question.explanation().isEmpty()) {
                warnings.add(new Finding(question.id(), at + " : ajoutez une explication, montrée après la réponse."));
            }
        }
        Counts counts = counts(questions);
        if (counts.total() >= MIN_QUESTIONS) {
            for (String theme : THEMES) {
                if (counts.themes().get(theme) * 2 > counts.total()) {
                    warnings.add(new Finding(null, "Plus de la moitié des questions sont du thème « " + THEME_LABELS.get(theme)
                            + " » : variez."));
                }
            }
            if (counts.kinds().get(TRUE_FALSE) * 10 > counts.total() * 4) {
                warnings.add(new Finding(null, "Plus de 40 % de vrai-faux : préférez des questions à choix."));
            }
        }
        return new Checks(issues.isEmpty(), List.copyOf(issues), List.copyOf(warnings), counts);
    }

    static Counts counts(List<Question> questions) {
        Map<String, Integer> themes = new LinkedHashMap<>();
        for (String theme : THEMES) themes.put(theme, 0);
        Map<String, Integer> kinds = new LinkedHashMap<>();
        kinds.put(CHOICE, 0);
        kinds.put(TRUE_FALSE, 0);
        Map<String, Integer> difficulties = new LinkedHashMap<>();
        for (String level : List.of("1", "2", "3")) difficulties.put(level, 0);
        for (Question question : questions) {
            themes.merge(question.theme(), 1, Integer::sum);
            kinds.merge(question.kind(), 1, Integer::sum);
            difficulties.merge(String.valueOf(question.difficulty()), 1, Integer::sum);
        }
        return new Counts(questions.size(), themes, kinds, difficulties);
    }

    private static String key(String text) {
        return clean(text).toLowerCase(Locale.FRENCH);
    }

    // ——— Empreinte et écarts ———

    /** Empreinte SHA-256 du contenu qui compte (titre, présentation, part des cours, questions) : la note n'en fait pas partie. */
    static String hash(ObjectMapper json, Content content) {
        try {
            Map<String, Object> canonical = new LinkedHashMap<>();
            canonical.put("title", content.title());
            canonical.put("description", content.description());
            canonical.put("courseShare", content.courseShare());
            canonical.put("questions", content.questions());
            byte[] bytes = json.writeValueAsString(canonical).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException | com.fasterxml.jackson.core.JsonProcessingException impossible) {
            throw new IllegalStateException("Empreinte de la banque impossible", impossible);
        }
    }

    /** Questions ajoutées, modifiées et retirées par rapport à une autre version (null : rien à comparer). */
    static Changes changes(List<Question> questions, QuizBankDocument against) {
        if (against == null) return null;
        Map<String, Question> before = new LinkedHashMap<>();
        for (Question question : against.questions()) before.put(question.id(), question);
        Set<String> seen = new LinkedHashSet<>();
        List<String> added = new ArrayList<>();
        List<String> changed = new ArrayList<>();
        for (Question question : questions) {
            seen.add(question.id());
            Question previous = before.get(question.id());
            if (previous == null) added.add(question.id());
            else if (!Objects.equals(previous, question)) changed.add(question.id());
        }
        List<String> removed = before.keySet().stream().filter(id -> !seen.contains(id)).toList();
        return new Changes(against.number(), added.size(), changed.size(), removed.size(), capped(added), capped(changed),
                capped(removed));
    }

    private static List<String> capped(List<String> ids) {
        return List.copyOf(ids.subList(0, Math.min(ids.size(), 200)));
    }

    /** Identifiant de version de l'éditeur : un niveau existe-t-il sous cette forme ? */
    static boolean isLevelId(String value) {
        return value != null && LEVEL_ID.matcher(value).matches();
    }

    static UUID uuid(String value) {
        try {
            return value == null ? null : UUID.fromString(value);
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }
}
