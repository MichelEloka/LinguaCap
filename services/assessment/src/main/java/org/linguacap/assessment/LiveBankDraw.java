package org.linguacap.assessment;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.linguacap.assessment.LiveRules.Option;
import org.linguacap.assessment.LiveRules.Question;

/**
 * Tirage des questions d'un quiz LinguaKlar ou d'une partie rapide (EVO-156) dans la banque publiée du niveau
 * (Catalogue, content/quiz/README.md), complétée par des questions tirées des cours publiés (courseShare pour cent).
 *
 * <ul>
 *   <li>Rotation : les questions de la banque jouées dans les quiz LinguaKlar du niveau depuis 28 jours passent après
 *   les autres ; une banque entièrement jouée recommence.</li>
 *   <li>Variété : les thèmes (vocabulaire, genre, grammaire…) sont pris à tour de rôle.</li>
 *   <li>Cours trop court ou absent : la banque complète le quiz ; banque trop courte : le cours le complète.</li>
 *   <li>Jamais deux fois la même question (EVO-147) : deux énoncés de même forme simple ({@link LiveSafety#promptKey}),
 *   dans la banque ou entre la banque et les cours, ne comptent qu'une fois ; une question de la banque dont deux réponses
 *   s'écrivent pareil est écartée.</li>
 *   <li>Ordre : du plus facile au plus difficile (une question des cours compte comme moyenne) ; réponses mélangées et
 *   renommées a à d à chaque tirage ; un vrai-faux propose « Vrai » et « Faux ».</li>
 * </ul>
 * Référence d'une question de la banque : {@code bank:<NIVEAU>/<identifiant>} (rotation, statistiques).
 */
final class LiveBankDraw {
    static final String PREFIX = "bank:";
    private static final int COURSE_DIFFICULTY = 2;

    private LiveBankDraw() {}

    /** Question de la banque, prête pour le quiz ; difficulty 1 à 3. */
    record Item(String ref, String theme, int difficulty, Question question) {}

    /** Version publiée de la banque d'un niveau. */
    record Bank(String levelCode, int number, int courseShare, List<Item> items) {}

    /**
     * Lit la version publiée renvoyée par le Catalogue ({@code /v1/internal/quiz-banks/published/{niveau}}) ; une
     * question mal formée est écartée (le Catalogue les contrôle déjà à la publication). null si rien d'utilisable.
     */
    static Bank parse(JsonNode node) {
        if (node == null || !node.isObject()) return null;
        String level = node.path("levelCode").asText("");
        if (!level.matches("[ABC][12]")) return null;
        int share = Math.max(0, Math.min(50, node.path("courseShare").asInt(20)));
        List<Item> items = new ArrayList<>();
        for (JsonNode question : node.path("questions")) {
            Item item = item(level, question);
            if (item != null) items.add(item);
        }
        return items.isEmpty() ? null : new Bank(level, node.path("number").asInt(0), share, List.copyOf(items));
    }

    private static Item item(String level, JsonNode node) {
        String id = node.path("id").asText("");
        String prompt = node.path("prompt").asText("").strip();
        if (id.isEmpty() || prompt.isEmpty() || prompt.length() > 200) return null;
        String explanation = node.path("explanation").asText("").strip();
        if (explanation.length() > 300) explanation = explanation.substring(0, 300);
        String points = LiveRules.DOUBLE.equals(node.path("points").asText()) ? LiveRules.DOUBLE : LiveRules.STANDARD;
        String ref = PREFIX + level + "/" + id;
        if (ref.length() > 200) return null;
        int difficulty = Math.max(1, Math.min(3, node.path("difficulty").asInt(2)));
        String theme = node.path("theme").asText("");
        String kind = node.path("kind").asText("");
        if (LiveRules.TRUE_FALSE.equals(kind)) {
            if (!node.path("answer").isBoolean()) return null;
            // Réponses « Vrai » et « Faux » fixées par le quiz en direct ; corrigé selon answer.
            Question question = new Question(LiveRules.TRUE_FALSE, prompt, List.of(new Option("a", "Vrai"), new Option("b", "Faux")),
                    List.of(node.path("answer").asBoolean() ? "a" : "b"), null, points, explanation, ref);
            return new Item(ref, theme, difficulty, question);
        }
        if (!LiveRules.CHOICE.equals(kind)) return null;
        List<String> labels = new ArrayList<>();
        String correct = null;
        for (JsonNode option : node.path("options")) {
            String label = option.path("label").asText("").strip();
            if (label.isEmpty() || label.length() > 80) return null;
            // Deux réponses écrites pareil : la question serait ambiguë (EVO-147).
            if (labels.stream().anyMatch(kept -> kept.equalsIgnoreCase(label))) return null;
            if (option.path("correct").asBoolean(false)) {
                if (correct != null) return null;
                correct = label;
            }
            labels.add(label);
        }
        if (correct == null || labels.size() < 2 || labels.size() > 4) return null;
        // Réponses dans l'ordre de la banque : mélangées au tirage (shuffled).
        List<Option> options = new ArrayList<>();
        String correctId = null;
        for (int index = 0; index < labels.size(); index++) {
            String optionId = String.valueOf((char) ('a' + index));
            options.add(new Option(optionId, labels.get(index)));
            if (labels.get(index).equals(correct) && correctId == null) correctId = optionId;
        }
        Question question = new Question(LiveRules.CHOICE, prompt, List.copyOf(options), List.of(correctId), null, points,
                explanation, ref);
        return new Item(ref, theme, difficulty, question);
    }

    /** Questions de la banque voulues pour un quiz de count questions (le reste vient des cours). */
    static int bankWanted(Bank bank, int count) {
        return count - Math.round(count * bank.courseShare() / 100f);
    }

    /**
     * Tire count questions : la part de la banque (rotation, thèmes à tour de rôle), puis celle des cours (déjà tirées au
     * hasard par le générateur, dans l'ordre reçu), chacune complétant l'autre si elle manque ; durée fixe par question.
     *
     * @param recent références des questions de la banque jouées récemment dans les quiz LinguaKlar du niveau
     */
    static List<Question> draw(Bank bank, List<Question> course, int count, int seconds, Set<String> recent, Random random) {
        List<Item> fresh = new ArrayList<>();
        List<Item> stale = new ArrayList<>();
        for (Item item : bank.items()) (recent.contains(item.ref()) ? stale : fresh).add(item);
        List<Item> order = new ArrayList<>();
        Set<String> bankPrompts = new HashSet<>();
        List<Item> themed = new ArrayList<>(byThemes(fresh, random));
        themed.addAll(byThemes(stale, random));
        // Un même énoncé en double dans la banque ne compte qu'une fois (EVO-147).
        for (Item item : themed) if (bankPrompts.add(LiveSafety.promptKey(item.question().prompt()))) order.add(item);

        int wanted = course.isEmpty() ? count : Math.min(count, bankWanted(bank, count));
        Set<String> prompts = new HashSet<>();
        List<Item> picked = new ArrayList<>();
        int next = 0;
        for (; next < order.size() && picked.size() < wanted; next++) {
            picked.add(order.get(next));
            prompts.add(LiveSafety.promptKey(order.get(next).question().prompt()));
        }
        // Une question des cours déjà posée par la banque (ou deux fois par les cours) est écartée.
        List<Question> fromCourse = new ArrayList<>();
        for (Question question : course) {
            if (picked.size() + fromCourse.size() >= count) break;
            if (prompts.add(LiveSafety.promptKey(question.prompt()))) fromCourse.add(question);
        }
        // Cours trop court : la banque complète.
        for (; picked.size() + fromCourse.size() < count && next < order.size(); next++) {
            if (prompts.add(LiveSafety.promptKey(order.get(next).question().prompt()))) picked.add(order.get(next));
        }

        List<Ranked> ranked = new ArrayList<>();
        for (Item item : picked) ranked.add(new Ranked(item.difficulty(), shuffled(item.question(), random)));
        for (Question question : fromCourse) ranked.add(new Ranked(COURSE_DIFFICULTY, question));
        Collections.shuffle(ranked, random);
        ranked.sort(Comparator.comparingInt(Ranked::difficulty));
        List<Question> questions = new ArrayList<>();
        for (Ranked entry : ranked) {
            Question question = entry.question();
            questions.add(new Question(question.kind(), question.prompt(), question.options(), question.correctIds(), seconds,
                    question.points() == null ? LiveRules.STANDARD : question.points(), question.explanation(),
                    question.sourceRef()));
        }
        return List.copyOf(questions);
    }

    private record Ranked(int difficulty, Question question) {}

    /** Questions mélangées puis prises thème après thème (un de chaque à tour de rôle, ordre des thèmes au hasard). */
    static List<Item> byThemes(List<Item> items, Random random) {
        Map<String, List<Item>> themes = new LinkedHashMap<>();
        List<Item> shuffled = new ArrayList<>(items);
        Collections.shuffle(shuffled, random);
        for (Item item : shuffled) themes.computeIfAbsent(item.theme(), theme -> new ArrayList<>()).add(item);
        List<List<Item>> queues = new ArrayList<>(themes.values());
        Collections.shuffle(queues, random);
        List<Item> order = new ArrayList<>();
        for (int round = 0; order.size() < items.size(); round++) {
            for (List<Item> queue : queues) if (round < queue.size()) order.add(queue.get(round));
        }
        return order;
    }

    /** Réponses d'une question à choix mélangées et renommées a, b, c, d dans l'ordre affiché ; un vrai-faux ne bouge pas. */
    static Question shuffled(Question question, Random random) {
        if (!LiveRules.CHOICE.equals(question.kind())) return question;
        List<Option> order = new ArrayList<>(question.options());
        Collections.shuffle(order, random);
        List<Option> options = new ArrayList<>();
        String correct = null;
        for (int index = 0; index < order.size(); index++) {
            String id = String.valueOf((char) ('a' + index));
            options.add(new Option(id, order.get(index).label()));
            if (question.correctIds().contains(order.get(index).id())) correct = id;
        }
        return new Question(question.kind(), question.prompt(), List.copyOf(options), List.of(correct), question.seconds(),
                question.points(), question.explanation(), question.sourceRef());
    }
}
