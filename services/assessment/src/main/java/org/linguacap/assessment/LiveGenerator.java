package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.regex.Pattern;
import org.linguacap.assessment.LiveRules.Option;
import org.linguacap.assessment.LiveRules.Question;
import org.linguacap.common.HttpError;

/**
 * Quiz proposé par LinguaKlar (EVO-122, §4.4 du plan) à partir de la réserve d'un cours publié
 * ({@code GET /v1/internal/tracks/{versionId}/quiz-pool} du Catalogue) : brouillon jamais enregistré d'office.
 * <ul>
 * <li>vocabulary : mot allemand → 4 traductions (intrus de même nature si possible, jamais de sens proche : EVO-147) ;</li>
 * <li>translation : mot français → 4 mots allemands (article compris pour un nom ; jamais un intrus dont la traduction
 * est proche : deux réponses seraient justes) ;</li>
 * <li>gender : article d'un nom dont l'article ne fait aucun doute ({@link LiveSafety#genderSafe}, et jamais un mot écrit
 * avec deux articles dans la réserve : der See, die See) ;</li>
 * <li>grammar : questions à choix des exercices et révisions du cours (4 réponses au plus, dont la bonne), sans support
 * audio ni renvoi à un texte ou à un son.</li>
 * </ul>
 * Tirage déterministe (graine), sans doublon, genres alternés.
 */
final class LiveGenerator {
    private LiveGenerator() {}

    static final List<String> KINDS = List.of("vocabulary", "translation", "gender", "grammar");
    /** Énoncés qui renvoient à un support absent du quiz (texte, document, son, image). */
    static final Pattern NEEDS_SUPPORT = Pattern.compile(
            "(?iU)\\b(écoutez|écoute|entendez|audio|enregistrement|le texte|ce texte|du texte|le document|ce document"
                    + "|le dialogue|ce dialogue|l[’']annonce|le message|ce message|l[’']image|la photo|d[’']après|selon le)\\b");
    private static final Set<String> ARTICLES = Set.of("der", "die", "das");

    record Generated(List<Question> questions, ObjectNode sources) {}

    record Entry(String moduleId, String entryId, String word, String article, String partOfSpeech, String translation) {
        /** Mot affiché : avec son article pour un nom. */
        String german() {
            return article != null && ARTICLES.contains(article) ? article + " " + word : word;
        }

        String key() {
            return moduleId + "/" + entryId;
        }
    }

    static List<String> kinds(JsonNode requested) {
        if (requested == null || !requested.isArray() || requested.isEmpty()) return KINDS;
        List<String> kinds = new ArrayList<>();
        for (JsonNode kind : requested) {
            String value = kind.asText("");
            if (!KINDS.contains(value)) throw HttpError.badRequest("Genre de question inconnu : vocabulaire, traduction, genre ou grammaire.");
            if (!kinds.contains(value)) kinds.add(value);
        }
        return kinds;
    }

    static Generated generate(ObjectMapper json, JsonNode pool, int count, List<String> kinds, long seed) {
        if (count < 5 || count > 20) throw HttpError.badRequest("Un quiz proposé compte de 5 à 20 questions.");
        Random random = new Random(seed);
        List<Entry> entries = entries(pool);
        Map<String, List<Question>> candidates = new LinkedHashMap<>();
        for (String kind : kinds) {
            List<Question> list = switch (kind) {
                case "vocabulary" -> vocabulary(entries, random, false);
                case "translation" -> vocabulary(entries, random, true);
                case "gender" -> gender(entries);
                default -> grammar(pool, random);
            };
            List<Question> shuffled = new ArrayList<>(list);
            Collections.shuffle(shuffled, random);
            candidates.put(kind, shuffled);
        }
        List<Question> questions = new ArrayList<>();
        Set<String> usedEntries = new HashSet<>();
        Set<String> usedPrompts = new HashSet<>();
        Map<String, Integer> counts = new LinkedHashMap<>();
        Map<String, Integer> cursors = new LinkedHashMap<>();
        boolean progress = true;
        while (questions.size() < count && progress) {
            progress = false;
            for (String kind : kinds) {
                if (questions.size() >= count) break;
                List<Question> list = candidates.get(kind);
                int cursor = cursors.getOrDefault(kind, 0);
                while (cursor < list.size()) {
                    Question question = list.get(cursor++);
                    String entry = entryOf(question.sourceRef());
                    if (!usedPrompts.add(LiveSafety.promptKey(question.prompt()))) continue;
                    if (entry != null && !usedEntries.add(entry)) continue;
                    questions.add(question);
                    counts.merge(kind, 1, Integer::sum);
                    progress = true;
                    break;
                }
                cursors.put(kind, cursor);
            }
        }
        if (questions.isEmpty()) {
            throw HttpError.conflict("Ce cours n’a pas encore assez de contenu pour proposer un quiz : choisissez d’autres modules.");
        }
        ObjectNode sources = json.createObjectNode();
        sources.put("versionId", pool.path("versionId").asText()).put("levelCode", pool.path("levelCode").asText());
        sources.set("modules", pool.path("modules").deepCopy());
        ObjectNode kindCounts = sources.putObject("counts");
        kinds.forEach(kind -> kindCounts.put(kind, counts.getOrDefault(kind, 0)));
        sources.put("seed", seed).put("requested", count).put("produced", questions.size());
        return new Generated(List.copyOf(questions), sources);
    }

    /**
     * Clé d'unicité d'une question tirée du lexique : un mot n'est demandé qu'une fois dans un sens ou dans l'autre
     * (vocabulaire et traduction sont des questions miroirs), et une fois au plus pour son article ; null pour une
     * question du cours (unique par son énoncé).
     */
    static String entryOf(String sourceRef) {
        if (sourceRef == null) return null;
        int colon = sourceRef.indexOf(':');
        String kind = colon < 0 ? "" : sourceRef.substring(0, colon);
        if (kind.equals("question")) return null;
        return (kind.equals("gender") ? "gender:" : "word:") + sourceRef.substring(colon + 1);
    }

    static List<Entry> entries(JsonNode pool) {
        List<Entry> entries = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (JsonNode item : pool.path("vocabulary")) {
            String word = item.path("word").asText("").strip();
            String translation = item.path("translation").asText("").strip();
            if (word.isEmpty() || translation.isEmpty() || word.length() > 70 || translation.length() > 80) continue;
            Entry entry = new Entry(item.path("moduleId").asText(""), item.path("entryId").asText(""), word,
                    item.path("article").isTextual() ? item.path("article").asText().strip().toLowerCase(Locale.ROOT) : null,
                    item.path("partOfSpeech").asText(""), translation);
            if (entry.german().length() > 80 || !seen.add(entry.german().toLowerCase(Locale.ROOT))) continue;
            entries.add(entry);
        }
        return entries;
    }

    /** Mot → traductions (reverse faux) ou traduction → mots (reverse vrai), 3 intrus de même nature si possible. */
    private static List<Question> vocabulary(List<Entry> entries, Random random, boolean reverse) {
        List<Question> questions = new ArrayList<>();
        for (Entry entry : entries) {
            List<Entry> same = new ArrayList<>();
            List<Entry> other = new ArrayList<>();
            for (Entry candidate : entries) {
                if (candidate == entry) continue;
                if (label(candidate, reverse).equalsIgnoreCase(label(entry, reverse))) continue;
                // EVO-147 : un intrus de sens proche ferait deux bonnes réponses (« aussi » : auch, ebenfalls).
                if (LiveSafety.closeMeanings(candidate.translation(), entry.translation())) continue;
                (candidate.partOfSpeech().equals(entry.partOfSpeech()) ? same : other).add(candidate);
            }
            Collections.shuffle(same, random);
            Collections.shuffle(other, random);
            List<String> labels = new ArrayList<>();
            labels.add(label(entry, reverse));
            for (Entry candidate : concat(same, other)) {
                if (labels.size() == 4) break;
                String label = label(candidate, reverse);
                if (labels.stream().noneMatch(kept -> kept.equalsIgnoreCase(label))) labels.add(label);
            }
            if (labels.size() < 4) continue;
            String prompt = reverse ? "Comment dit-on « " + entry.translation() + " » en allemand ?"
                    : "Que veut dire « " + entry.german() + " » ?";
            if (prompt.length() > 200) continue;
            questions.add(shuffled(prompt, labels, random, entry.german() + " : " + entry.translation(),
                    (reverse ? "translation:" : "vocabulary:") + entry.key()));
        }
        return questions;
    }

    private static String label(Entry entry, boolean reverse) {
        return reverse ? entry.german() : entry.translation();
    }

    private static List<Entry> concat(List<Entry> first, List<Entry> second) {
        List<Entry> all = new ArrayList<>(first);
        all.addAll(second);
        return all;
    }

    /**
     * Article d'un nom : der, die, das dans cet ordre ; seulement un nom dont l'article ne fait aucun doute (EVO-147), et
     * jamais un mot écrit avec deux articles différents dans la réserve.
     */
    private static List<Question> gender(List<Entry> entries) {
        Map<String, String> articles = new LinkedHashMap<>();
        Set<String> conflicts = new HashSet<>();
        for (Entry entry : entries) {
            if (entry.article() == null || !ARTICLES.contains(entry.article())) continue;
            String before = articles.putIfAbsent(LiveSafety.nounKey(entry.word()), entry.article());
            if (before != null && !before.equals(entry.article())) conflicts.add(LiveSafety.nounKey(entry.word()));
        }
        List<Question> questions = new ArrayList<>();
        for (Entry entry : entries) {
            if (entry.article() == null || !ARTICLES.contains(entry.article()) || entry.word().contains(" ")) continue;
            if (!LiveSafety.genderSafe(entry.word(), entry.article(), entry.translation())) continue;
            if (conflicts.contains(LiveSafety.nounKey(entry.word()))) continue;
            List<Option> options = List.of(new Option("a", "der"), new Option("b", "die"), new Option("c", "das"));
            String correct = switch (entry.article()) {
                case "der" -> "a";
                case "die" -> "b";
                default -> "c";
            };
            questions.add(new Question(LiveRules.CHOICE, "Quel est l’article de « " + entry.word() + " » ?", options,
                    List.of(correct), null, LiveRules.STANDARD, entry.german() + " : " + entry.translation(),
                    "gender:" + entry.key()));
        }
        return questions;
    }

    /** Questions à choix du cours : la bonne réponse et 3 autres au plus, dans un ordre tiré. */
    private static List<Question> grammar(JsonNode pool, Random random) {
        List<Question> questions = new ArrayList<>();
        for (JsonNode item : pool.path("questions")) {
            String prompt = item.path("prompt").asText("").strip();
            if (prompt.isEmpty() || prompt.length() > 200 || NEEDS_SUPPORT.matcher(prompt).find()) continue;
            Set<String> correctIds = new HashSet<>();
            item.path("correctIds").forEach(id -> correctIds.add(id.asText()));
            List<String> right = new ArrayList<>();
            List<String> wrong = new ArrayList<>();
            Set<String> labels = new HashSet<>();
            for (JsonNode option : item.path("options")) {
                String label = option.path("label").asText("").strip();
                if (label.isEmpty() || label.length() > 80 || !labels.add(label.toLowerCase(Locale.ROOT))) continue;
                (correctIds.contains(option.path("id").asText()) ? right : wrong).add(label);
            }
            if (right.size() != 1 || wrong.isEmpty()) continue;
            Collections.shuffle(wrong, random);
            List<String> kept = new ArrayList<>(right);
            kept.addAll(wrong.subList(0, Math.min(3, wrong.size())));
            questions.add(shuffled(prompt, kept, random, "",
                    "question:" + item.path("lessonId").asText() + "/" + item.path("questionId").asText()));
        }
        return questions;
    }

    /** Réponses mélangées (la première de la liste est la bonne), identifiants a, b, c, d dans l'ordre affiché. */
    private static Question shuffled(String prompt, List<String> labels, Random random, String explanation, String sourceRef) {
        String answer = labels.get(0);
        List<String> order = new ArrayList<>(labels);
        Collections.shuffle(order, random);
        List<Option> options = new ArrayList<>();
        String correct = null;
        for (int index = 0; index < order.size(); index++) {
            String id = String.valueOf((char) ('a' + index));
            options.add(new Option(id, order.get(index)));
            if (order.get(index).equals(answer)) correct = id;
        }
        String trimmed = explanation.length() > 300 ? explanation.substring(0, 300) : explanation;
        String source = sourceRef.length() > 200 ? sourceRef.substring(0, 200) : sourceRef;
        return new Question(LiveRules.CHOICE, prompt, List.copyOf(options), List.of(correct), null, LiveRules.STANDARD,
                trimmed, source);
    }
}
