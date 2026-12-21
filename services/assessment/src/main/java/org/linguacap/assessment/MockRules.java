package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.linguacap.assessment.ExamRules.Score;
import org.linguacap.common.HttpError;

/**
 * Règles des examens blancs complets d'entraînement (EVO-018, EVO-020 ; décision Q8 = A) : conditions réelles sur le
 * moteur d'épreuves du passage (ExamRules : chronomètre tenu par le serveur, épreuves écrites d'une traite avec 10 minutes
 * de pause au plus, deux écoutes par son), dans l'ordre du format, Sprechen à la suite ou dans les 24 heures, première
 * épreuve à commencer dans les 24 heures, tentative close 48 heures après son début. Corrigé à la fin seulement.
 * Le résultat suit la règle du format : sections (chaque épreuve à son seuil), global (total au seuil), blocks (chaque
 * bloc, écrit et oral, à son seuil), bands (une bande d'estimation par épreuve, sans réussite ni échec). Les productions
 * sont notées par le référent, le correcteur désigné ou l'administration, sinon par l'élève (« estimation personnelle »).
 */
final class MockRules {
    static final String MOCK = "mock";
    static final String MODEL = "model";
    static final String IN_PROGRESS = "in_progress";
    static final String SUBMITTED = "submitted";
    static final String GRADED = "graded";
    static final String ABANDONED = "abandoned";
    static final String SELF = "self";
    static final String SECTIONS_RULE = "sections";
    static final String GLOBAL = "global";
    static final String BLOCKS = "blocks";
    static final String BANDS = "bands";
    static final List<String> RULES = List.of(SECTIONS_RULE, GLOBAL, BLOCKS, BANDS);
    /** Première épreuve à commencer dans les 24 heures qui suivent l'ouverture, sinon la tentative est abandonnée. */
    static final Duration START_WINDOW = Duration.ofHours(24);
    /** Sprechen à la suite des épreuves écrites ou dans les 24 heures (décision Q8). */
    static final Duration ORAL_WINDOW = Duration.ofHours(24);
    /** Tentative close 48 heures après le début de sa première épreuve (garde-fou : les délais ci-dessus ferment avant). */
    static final Duration EXPIRY = Duration.ofHours(48);
    /** Nouvel essai du même sujet 12 heures après une remise (règle P2 de l'espace exercices). */
    static final Duration RETRY_DELAY = PracticeRules.RETRY_DELAY;
    static final int DEFAULT_PASS_PERCENT = 60;
    static final int MAX_COMMENT = 2000;
    static final int MAX_FEEDBACK = 4000;
    static final String PENDING_BAND = "En attente de correction";

    private MockRules() {}

    /** Points bruts par partie (questions fermées, grilles notées, productions absentes à 0) et productions en attente. */
    record Scoring(Map<String, Score> parts, Set<String> pending) {}

    /** Ordre des épreuves du sujet : celui du format, sinon Lesen, Hören, Schreiben, Sprechen. */
    static List<String> order(JsonNode definition) {
        List<String> order = new ArrayList<>();
        for (JsonNode id : definition.path("format").path("order")) {
            if (ExamRules.SECTIONS.contains(id.asText()) && !order.contains(id.asText())) order.add(id.asText());
        }
        return order.isEmpty() ? ExamRules.SECTIONS : List.copyOf(order);
    }

    /** Minutes de préparation de l'oral (0 à 20), comprises dans la durée de Sprechen. */
    static int preparationMinutes(JsonNode definition) {
        return Math.max(0, Math.min(20, definition.path("format").path("oral").path("preparationMinutes").asInt(0)));
    }

    /** Épreuves d'une tentative qui s'ouvre : ordre du format, la première prête pour 24 heures, préparation de l'oral. */
    static ArrayNode initialSections(ObjectMapper mapper, JsonNode definition, OffsetDateTime now) {
        ArrayNode sections = ExamRules.initialSections(mapper, definition, now, order(definition), START_WINDOW);
        int preparation = preparationMinutes(definition);
        for (JsonNode section : sections) {
            ((ObjectNode) section).put("preparationMinutes",
                    ExamRules.ORAL_SECTION.equals(section.path("section").asText()) ? preparation : 0);
        }
        return sections;
    }

    /**
     * Fait avancer les épreuves jusqu'à l'instant donné (échéances, pause, 24 heures pour Sprechen) ; au-delà de
     * l'expiration d'une tentative commencée, toutes ses épreuves se ferment. Renvoie true si quelque chose a changé.
     */
    static boolean advance(ArrayNode sections, OffsetDateTime now, OffsetDateTime expiresAt) {
        boolean changed = false;
        if (expiresAt != null && now.isAfter(expiresAt) && ExamRules.firstStart(sections) != null) {
            changed = expire(sections, expiresAt);
        }
        return ExamRules.refresh(sections, now, ORAL_WINDOW) | changed;
    }

    /** Ferme les épreuves encore ouvertes à l'expiration (une épreuve en cours à son échéance si elle est antérieure). */
    static boolean expire(ArrayNode sections, OffsetDateTime at) {
        boolean changed = false;
        for (JsonNode node : sections) {
            ObjectNode section = (ObjectNode) node;
            String status = section.path("status").asText();
            if (ExamRules.DONE.equals(status)) continue;
            OffsetDateTime closed = at;
            if (ExamRules.RUNNING.equals(status)) {
                OffsetDateTime deadline = time(section, "deadline");
                if (deadline != null && deadline.isBefore(at)) closed = deadline;
            }
            section.put("status", ExamRules.DONE).put("submittedAt", closed.toString()).putNull("startBy");
            changed = true;
        }
        return changed;
    }

    /**
     * Abandon : l'épreuve en cours se ferme maintenant (ses réponses comptent pour le corrigé) ; les épreuves pas
     * commencées restent fermées, sans délai.
     */
    static void abandon(ArrayNode sections, OffsetDateTime now) {
        for (JsonNode node : sections) {
            ObjectNode section = (ObjectNode) node;
            String status = section.path("status").asText();
            if (ExamRules.RUNNING.equals(status)) {
                section.put("status", ExamRules.DONE).put("submittedAt", now.toString()).putNull("startBy");
            } else if (ExamRules.READY.equals(status)) {
                section.put("status", ExamRules.LOCKED).putNull("startBy");
            }
        }
    }

    /** Épreuves remises (fermées après avoir commencé) : seules leurs parties sont servies après la tentative. */
    static Set<String> remitted(JsonNode sections) {
        Set<String> ids = new LinkedHashSet<>();
        for (JsonNode section : sections) {
            if (ExamRules.DONE.equals(section.path("status").asText()) && section.hasNonNull("startedAt")) {
                ids.add(section.path("section").asText());
            }
        }
        return ids;
    }

    /**
     * Sujet servi, toujours sans corrigé : pendant la tentative, seulement les parties de l'épreuve en cours (deux écoutes
     * par son dans Hören) ; ensuite (remise, correction, abandon), les parties des épreuves remises.
     */
    static JsonNode view(JsonNode definition, JsonNode sections, String status) {
        if (IN_PROGRESS.equals(status)) return ExamRules.passageView(definition, sections);
        return onlySections(ExamRules.withoutAnswers(definition), remitted(sections));
    }

    /**
     * Corrigé à la fin (décision Q8) : null tant que la tentative est en cours ; ensuite, pour chaque partie fermée des
     * épreuves remises, le corrigé question par question ({partId: [QuestionReview de forme choice]}).
     */
    static ObjectNode review(ObjectMapper json, JsonNode definition, JsonNode answers, JsonNode sections, String status) {
        if (IN_PROGRESS.equals(status)) return null;
        return PracticeRules.review(json, onlySections(definition, remitted(sections)), answers);
    }

    private static JsonNode onlySections(JsonNode definition, Set<String> sections) {
        ObjectNode copy = definition.deepCopy();
        JsonNode all = copy.path("parts");
        ArrayNode parts = copy.putArray("parts");
        for (JsonNode part : all) {
            if (sections.contains(part.path("section").asText())) parts.add(part);
        }
        return copy;
    }

    /**
     * Points à la remise : questions fermées corrigées (une question sans réponse compte faux), productions absentes à 0,
     * productions remises en attente de leur note (correcteur ou élève).
     */
    static Scoring scoring(JsonNode definition, JsonNode answers, JsonNode texts, JsonNode recordings) {
        Map<String, Score> parts = new LinkedHashMap<>(ExamRules.closedScores(definition, answers));
        Set<String> pending = new LinkedHashSet<>();
        for (JsonNode part : definition.path("parts")) {
            if (ExamRules.CLOSED.equals(part.path("mode").asText())) continue;
            String id = part.path("id").asText();
            if (ExamRules.missingProduction(part, texts, recordings)) {
                parts.put(id, new Score(0, criteriaMax(part)));
            } else {
                pending.add(id);
            }
        }
        return new Scoring(parts, pending);
    }

    /** Points après la notation des productions : questions fermées et grilles (toutes notées). */
    static Scoring graded(JsonNode definition, JsonNode answers, JsonNode gradingParts) {
        Map<String, Score> parts = new LinkedHashMap<>(ExamRules.closedScores(definition, answers));
        parts.putAll(ExamRules.gradedScores(definition, gradingParts));
        return new Scoring(parts, Set.of());
    }

    /**
     * Notes des productions saisies par un correcteur ({partId: {points: {critère: n}, comment}}) : chaque production est
     * notée sur sa grille ; une production absente vaut 0 sans saisie ; commentaire de 2 000 caractères au plus. 400 sinon.
     */
    static ObjectNode gradingParts(ObjectMapper mapper, JsonNode definition, JsonNode texts, JsonNode recordings,
                                   JsonNode requested) {
        if (requested == null || !requested.isObject()) throw HttpError.badRequest("Notez chaque partie de la grille.");
        ObjectNode grading = mapper.createObjectNode();
        Set<String> productions = new LinkedHashSet<>();
        for (JsonNode part : definition.path("parts")) {
            if (ExamRules.CLOSED.equals(part.path("mode").asText())) continue;
            String partId = part.path("id").asText();
            productions.add(partId);
            JsonNode given = requested.path(partId);
            String comment = given.path("comment").asText("").strip();
            if (comment.length() > MAX_COMMENT) throw HttpError.badRequest("Un commentaire compte 2 000 caractères au plus.");
            ObjectNode partGrading = grading.putObject(partId);
            JsonNode points = given.path("points");
            if (points.isObject()) {
                partGrading.set("points", points.deepCopy());
            } else if (ExamRules.missingProduction(part, texts, recordings)) {
                ObjectNode zero = partGrading.putObject("points");
                for (JsonNode criterion : part.path("criteria")) zero.put(criterion.path("id").asText(), 0);
            } else {
                partGrading.putObject("points");
            }
            partGrading.put("comment", comment);
        }
        Iterator<String> names = requested.fieldNames();
        while (names.hasNext()) {
            if (!productions.contains(names.next())) throw HttpError.badRequest("Une partie notée n’est pas une production de cet examen.");
        }
        ExamRules.gradedScores(definition, grading);
        return grading;
    }

    /**
     * Auto-évaluation de l'élève ([{partId, criteria: {critère: n}}]) dans la forme des notes d'un correcteur, sans
     * commentaire ; une production absente vaut 0 sans saisie. 400 si une partie ou un critère manque ou dépasse.
     */
    static ObjectNode selfAssessment(ObjectMapper mapper, JsonNode definition, JsonNode texts, JsonNode recordings,
                                     JsonNode parts) {
        if (parts == null || !parts.isArray() || parts.isEmpty() || parts.size() > 12) {
            throw HttpError.badRequest("Évaluez chaque production avec sa grille.");
        }
        ObjectNode requested = mapper.createObjectNode();
        for (JsonNode item : parts) {
            String partId = item.path("partId").asText("");
            if (partId.isEmpty() || requested.has(partId) || !item.path("criteria").isObject()) {
                throw HttpError.badRequest("Évaluez chaque production une fois, critère par critère.");
            }
            requested.putObject(partId).set("points", item.get("criteria").deepCopy());
        }
        return gradingParts(mapper, definition, texts, recordings, requested);
    }

    /** Points bruts enregistrés ({partId: {points, max}}) et productions en attente (pending). */
    static ObjectNode scoresNode(ObjectMapper mapper, Scoring scoring) {
        ObjectNode node = mapper.createObjectNode();
        ObjectNode parts = node.putObject("parts");
        scoring.parts().forEach((id, score) -> parts.putObject(id).put("points", score.points()).put("max", score.max()));
        ArrayNode pending = node.putArray("pending");
        scoring.pending().forEach(pending::add);
        return node;
    }

    /**
     * Résultat selon la règle du format (MockResult du contrat) : {rule, passed, percent, sections, blocks?, bands?,
     * skills}. Chaque partie est ramenée à ses points (maxPoints : un point par question fermée, la grille d'une production
     * rapportée à son barème) ; une partie sans réponse vaut 0. Une production en attente compte 0 et marque son épreuve
     * (pending) : la réussite de l'épreuve, du bloc et de l'examen reste null jusqu'à sa note. Réussite d'une épreuve
     * servie pour la règle sections seulement (null pour les autres règles) ; jamais de réussite pour bands.
     */
    static ObjectNode result(ObjectMapper mapper, JsonNode definition, JsonNode sections, Map<String, Score> raw,
                             Set<String> pending) {
        JsonNode format = definition.path("format");
        JsonNode scoring = format.path("scoring");
        String rule = RULES.contains(scoring.path("rule").asText()) ? scoring.path("rule").asText() : SECTIONS_RULE;
        Map<String, int[]> bySection = new LinkedHashMap<>();
        Map<String, Boolean> sectionPending = new LinkedHashMap<>();
        Map<String, ArrayNode> partsBySection = new LinkedHashMap<>();
        Map<String, int[]> bySkill = new LinkedHashMap<>();
        for (JsonNode part : definition.path("parts")) {
            String id = part.path("id").asText();
            Score given = raw.get(id);
            boolean waiting = pending.contains(id);
            int max = part.path("maxPoints").asInt(given == null ? criteriaMax(part) : given.max());
            int points = waiting || given == null || given.max() == 0 ? 0
                    : Math.min(max, Math.round((float) given.points() * max / given.max()));
            String section = part.path("section").asText();
            int[] total = bySection.computeIfAbsent(section, key -> new int[2]);
            total[0] += points;
            total[1] += max;
            if (waiting) sectionPending.put(section, true);
            ObjectNode item = partsBySection.computeIfAbsent(section, key -> mapper.createArrayNode()).addObject()
                    .put("id", id).put("title", part.path("title").asText(id));
            if (part.hasNonNull("teil")) item.put("teil", part.path("teil").asInt());
            else item.putNull("teil");
            item.put("points", points).put("max", max);
            if (waiting) item.put("pending", true);
            String skill = part.path("skill").asText(section);
            int[] skillTotal = bySkill.computeIfAbsent(skill, key -> new int[2]);
            skillTotal[0] += points;
            skillTotal[1] += max;
        }
        ObjectNode result = mapper.createObjectNode().put("rule", rule);
        ArrayNode sectionScores = mapper.createArrayNode();
        Map<String, Integer> percents = new LinkedHashMap<>();
        Map<String, int[]> sectionTotals = new LinkedHashMap<>();
        int points = 0;
        int max = 0;
        boolean anyPending = false;
        boolean allSectionsPassed = true;
        for (JsonNode state : sections) {
            String id = state.path("section").asText();
            int[] total = bySection.getOrDefault(id, new int[2]);
            int sectionMax = total[1] > 0 ? total[1] : state.path("maxPoints").asInt();
            Score score = new Score(total[0], sectionMax);
            boolean waiting = sectionPending.getOrDefault(id, false);
            ObjectNode item = sectionScores.addObject().put("section", id).put("points", score.points())
                    .put("max", score.max()).put("percent", score.percent());
            boolean passed = sectionMax > 0 && score.percent() >= state.path("passPercent").asInt(DEFAULT_PASS_PERCENT);
            if (SECTIONS_RULE.equals(rule) && !waiting) item.put("passed", passed);
            else item.putNull("passed");
            if (waiting) item.put("pending", true);
            item.set("parts", partsBySection.getOrDefault(id, mapper.createArrayNode()));
            percents.put(id, score.percent());
            sectionTotals.put(id, new int[] {score.points(), score.max()});
            points += score.points();
            max += score.max();
            anyPending |= waiting;
            allSectionsPassed &= passed;
        }
        int percent = new Score(points, max).percent();
        result.put("percent", percent);
        result.set("sections", sectionScores);
        Boolean passed;
        switch (rule) {
            case GLOBAL -> passed = anyPending ? null
                    : percent >= scoring.path("passPercent").asInt(definition.path("passPercent").asInt(DEFAULT_PASS_PERCENT));
            case BLOCKS -> {
                ArrayNode blocks = result.putArray("blocks");
                boolean allBlocks = true;
                boolean blockPending = false;
                for (JsonNode block : scoring.path("blocks")) {
                    int blockPoints = 0;
                    int blockMax = 0;
                    boolean waiting = false;
                    ArrayNode ids = mapper.createArrayNode();
                    for (JsonNode sectionId : block.path("sections")) {
                        int[] total = sectionTotals.get(sectionId.asText());
                        ids.add(sectionId.asText());
                        if (total == null) continue;
                        blockPoints += total[0];
                        blockMax += total[1];
                        waiting |= sectionPending.getOrDefault(sectionId.asText(), false);
                    }
                    Score score = new Score(blockPoints, blockMax);
                    int threshold = block.path("passPercent").asInt(DEFAULT_PASS_PERCENT);
                    boolean blockPassed = blockMax > 0 && score.percent() >= threshold;
                    ObjectNode item = blocks.addObject().put("id", block.path("id").asText())
                            .put("label", block.path("label").asText(block.path("id").asText()));
                    item.set("sections", ids);
                    item.put("points", score.points()).put("max", score.max()).put("percent", score.percent())
                            .put("passPercent", threshold);
                    if (waiting) item.putNull("passed").put("pending", true);
                    else item.put("passed", blockPassed);
                    allBlocks &= blockPassed;
                    blockPending |= waiting;
                }
                passed = blockPending || blocks.isEmpty() ? null : allBlocks;
            }
            case BANDS -> {
                ArrayNode bands = result.putArray("bands");
                for (JsonNode state : sections) {
                    String id = state.path("section").asText();
                    int sectionPercent = percents.getOrDefault(id, 0);
                    ObjectNode item = bands.addObject().put("section", id);
                    item.put("label", sectionPending.getOrDefault(id, false) ? PENDING_BAND
                            : band(scoring.path("bands"), sectionPercent));
                    item.put("percent", sectionPercent);
                }
                passed = null;
            }
            default -> passed = anyPending ? null : allSectionsPassed && !sectionScores.isEmpty();
        }
        if (passed == null) result.putNull("passed");
        else result.put("passed", passed);
        ArrayNode skills = result.putArray("skills");
        Set<String> listed = new LinkedHashSet<>();
        for (JsonNode skill : format.path("skills")) {
            String id = skill.path("id").asText();
            if (!listed.add(id)) continue;
            int[] total = bySkill.getOrDefault(id, new int[2]);
            skills.addObject().put("id", id).put("label", skill.path("label").asText(id))
                    .put("section", skill.path("section").asText()).put("points", total[0]).put("max", total[1]);
        }
        bySkill.forEach((id, total) -> {
            if (listed.add(id)) skills.addObject().put("id", id).put("label", id).put("points", total[0]).put("max", total[1]);
        });
        return result;
    }

    /** Bande d'estimation d'un pourcentage : la plus haute dont la borne basse (from) est atteinte. */
    static String band(JsonNode bands, int percent) {
        String label = "";
        int best = -1;
        for (JsonNode band : bands) {
            int from = band.path("from").asInt(0);
            if (percent >= from && from > best) {
                best = from;
                label = band.path("label").asText("");
            }
        }
        return label;
    }

    /** Nouvel essai du même sujet : 12 heures après la remise, ou après l'abandon d'une tentative commencée ; null sinon. */
    static OffsetDateTime retryAfter(String status, OffsetDateTime submittedAt, OffsetDateTime closedAt, JsonNode sections) {
        if ((SUBMITTED.equals(status) || GRADED.equals(status)) && submittedAt != null) return submittedAt.plus(RETRY_DELAY);
        if (ABANDONED.equals(status) && closedAt != null && ExamRules.firstStart(sections) != null) {
            return closedAt.plus(RETRY_DELAY);
        }
        return null;
    }

    /** Libellé d'une famille de formats dans la liste des examens blancs. */
    static String familyLabel(String family) {
        return switch (family) {
            case "goethe" -> "Format de type Goethe-Zertifikat";
            case "telc" -> "Format de type telc";
            case "osd" -> "Format de type ÖSD";
            case "testdaf" -> "Format de type TestDaF";
            case "linguacap" -> "Modèles LinguaKarl";
            default -> family;
        };
    }

    /** Ordre des familles dans la liste : formats des organismes, modèles LinguaKarl en dernier. */
    static int familyRank(String family) {
        int rank = List.of("goethe", "telc", "osd", "testdaf", "linguacap").indexOf(family);
        return rank < 0 ? 99 : rank;
    }

    /** Nom court d'une famille pour les titres (« telc », « ÖSD »). */
    static String familyName(String family) {
        return switch (family) {
            case "goethe" -> "Goethe";
            case "osd" -> "ÖSD";
            case "testdaf" -> "TestDaF";
            case "linguacap" -> "LinguaKarl";
            default -> family;
        };
    }

    /** Titre d'un examen blanc dans la file des corrections : « Examen blanc · telc B1 · Sujet 1 ». */
    static String queueTitle(String family, String levelCode, JsonNode definition) {
        String label = definition.path("label").asText("");
        return "Examen blanc · " + familyName(family) + " " + levelCode + (label.isEmpty() ? "" : " · " + label);
    }

    private static int criteriaMax(JsonNode part) {
        int max = 0;
        for (JsonNode criterion : part.path("criteria")) max += criterion.path("maxPoints").asInt();
        return max;
    }

    private static OffsetDateTime time(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() || value.asText().isEmpty() ? null : OffsetDateTime.parse(value.asText());
    }
}
