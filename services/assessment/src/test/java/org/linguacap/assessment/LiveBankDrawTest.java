package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.linguacap.assessment.LiveRules.Option;
import org.linguacap.assessment.LiveRules.Question;

/** Tirage des quiz LinguaKlar dans la banque publiée du niveau (EVO-156) : part des cours, rotation, thèmes, ordre. */
class LiveBankDrawTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final List<String> THEMES = List.of("vocabulaire", "genre", "grammaire", "conjugaison", "expressions", "culture");

    /** Banque publiée telle que la renvoie le Catalogue : count questions, thèmes en alternance, un vrai-faux sur cinq. */
    static ObjectNode published(int count, int courseShare) {
        ObjectNode bank = JSON.createObjectNode().put("levelCode", "A1").put("levelId", "a1").put("number", 4)
                .put("courseShare", courseShare);
        ArrayNode questions = bank.putArray("questions");
        for (int index = 1; index <= count; index++) {
            ObjectNode question = questions.addObject().put("id", "a1-q-" + index).put("theme", THEMES.get(index % 6))
                    .put("difficulty", 1 + index % 3).put("prompt", "Question " + index + " ?").put("explanation", "Parce que.")
                    .put("points", "standard");
            if (index % 5 == 0) {
                question.put("kind", "true_false").put("answer", index % 10 == 0);
            } else {
                question.put("kind", "choice");
                ArrayNode options = question.putArray("options");
                options.addObject().put("id", "a").put("label", "Bonne " + index).put("correct", true);
                options.addObject().put("id", "b").put("label", "Autre " + index).put("correct", false);
                options.addObject().put("id", "c").put("label", "Encore " + index).put("correct", false);
            }
        }
        return bank;
    }

    static List<Question> course(int count) {
        List<Question> questions = new ArrayList<>();
        for (int index = 1; index <= count; index++) {
            questions.add(new Question(LiveRules.CHOICE, "Cours " + index + " ?", List.of(new Option("a", "oui"), new Option("b", "non")),
                    List.of("a"), null, LiveRules.STANDARD, "", "word:a1-hallo/" + index));
        }
        return questions;
    }

    private static long fromBank(List<Question> questions) {
        return questions.stream().filter(question -> question.sourceRef().startsWith(LiveBankDraw.PREFIX)).count();
    }

    @Test
    void laBanqueSeLitAvecSesCorriges() {
        LiveBankDraw.Bank bank = LiveBankDraw.parse(published(10, 20));
        assertNotNull(bank);
        assertEquals("A1", bank.levelCode());
        assertEquals(10, bank.items().size());
        Question truth = bank.items().get(4).question();
        assertEquals(LiveRules.TRUE_FALSE, truth.kind());
        assertEquals(List.of("Vrai", "Faux"), truth.options().stream().map(Option::label).toList());
        assertEquals(List.of("b"), truth.correctIds(), "answer false : Faux");
        assertEquals(List.of("a"), bank.items().get(9).question().correctIds(), "answer true : Vrai");
        assertEquals("bank:A1/a1-q-1", bank.items().get(0).ref());
        assertNull(LiveBankDraw.parse(JSON.createObjectNode()), "rien d’utilisable");
    }

    @Test
    void uneQuestionMalFormeeEstEcartee() {
        ObjectNode bank = published(3, 20);
        ((ObjectNode) bank.withArray("questions").get(0)).put("prompt", "");
        ((ObjectNode) bank.withArray("questions").get(1)).withArray("options").forEach(option -> ((ObjectNode) option).put("correct", true));
        assertEquals(1, LiveBankDraw.parse(bank).items().size());
    }

    @Test
    void deuxReponsesEcritesPareilRendentLaQuestionAmbigue() {
        ObjectNode bank = published(2, 20);
        ((ObjectNode) bank.withArray("questions").get(0).withArray("options").get(1)).put("label", "bonne 1");
        assertEquals(1, LiveBankDraw.parse(bank).items().size(), "« Bonne 1 » et « bonne 1 » : écartée");
    }

    @Test
    void jamaisDeuxFoisLaMemeQuestionDansUnQuiz() {
        ObjectNode published = published(12, 50);
        // Deux fois le même énoncé dans la banque, à la ponctuation près.
        ((ObjectNode) published.withArray("questions").get(1)).put("prompt", "question 1");
        LiveBankDraw.Bank bank = LiveBankDraw.parse(published);
        List<Question> course = new ArrayList<>(course(6));
        // Une question des cours déjà dans la banque, une autre en double dans les cours.
        course.set(0, new Question(LiveRules.CHOICE, "Question 3 ?", List.of(new Option("a", "oui"), new Option("b", "non")),
                List.of("a"), null, LiveRules.STANDARD, "", "word:a1-hallo/x"));
        course.set(2, new Question(LiveRules.CHOICE, "« Cours 2 » ?", List.of(new Option("a", "oui"), new Option("b", "non")),
                List.of("a"), null, LiveRules.STANDARD, "", "word:a1-hallo/y"));
        for (int seed = 0; seed < 30; seed++) {
            List<Question> questions = LiveBankDraw.draw(bank, course, 10, 20, Set.of(), new Random(seed));
            assertEquals(10, questions.size(), "la banque complète ce qui a été écarté");
            assertEquals(10, questions.stream().map(question -> LiveSafety.promptKey(question.prompt())).distinct().count(),
                    "aucun énoncé en double : " + questions.stream().map(Question::prompt).toList());
        }
    }

    @Test
    void laPartDesCoursEstRespecteeEtLaDureeFixee() {
        LiveBankDraw.Bank bank = LiveBankDraw.parse(published(60, 20));
        List<Question> questions = LiveBankDraw.draw(bank, course(10), 10, 20, Set.of(), new Random(7));
        assertEquals(10, questions.size());
        assertEquals(8, fromBank(questions), "80 % de la banque, 20 % des cours");
        assertTrue(questions.stream().allMatch(question -> question.seconds() == 20));
        assertEquals(10, questions.stream().map(Question::prompt).distinct().count(), "aucune question en double");
    }

    @Test
    void chaqueSourceCompleteLAutre() {
        LiveBankDraw.Bank bank = LiveBankDraw.parse(published(60, 50));
        assertEquals(10, fromBank(LiveBankDraw.draw(bank, List.of(), 10, 20, Set.of(), new Random(1))), "sans cours : tout de la banque");
        assertEquals(9, fromBank(LiveBankDraw.draw(bank, course(1), 10, 20, Set.of(), new Random(1))), "cours trop court");
        LiveBankDraw.Bank small = LiveBankDraw.parse(published(3, 20));
        List<Question> questions = LiveBankDraw.draw(small, course(20), 10, 20, Set.of(), new Random(1));
        assertEquals(10, questions.size());
        assertEquals(3, fromBank(questions), "banque trop courte : le cours complète");
    }

    @Test
    void lesQuestionsRecentesPassentApresLesAutres() {
        LiveBankDraw.Bank bank = LiveBankDraw.parse(published(30, 0));
        Set<String> recent = bank.items().subList(0, 22).stream().map(LiveBankDraw.Item::ref).collect(Collectors.toSet());
        for (int seed = 0; seed < 20; seed++) {
            List<Question> questions = LiveBankDraw.draw(bank, List.of(), 10, 20, recent, new Random(seed));
            long fresh = questions.stream().filter(question -> !recent.contains(question.sourceRef())).count();
            assertEquals(8, fresh, "les 8 questions encore jamais jouées d’abord");
        }
        Set<String> all = bank.items().stream().map(LiveBankDraw.Item::ref).collect(Collectors.toSet());
        assertEquals(10, LiveBankDraw.draw(bank, List.of(), 10, 20, all, new Random(3)).size(), "banque entièrement jouée : elle recommence");
    }

    @Test
    void lesThemesSontPrisATourDeRole() {
        LiveBankDraw.Bank bank = LiveBankDraw.parse(published(60, 0));
        List<LiveBankDraw.Item> order = LiveBankDraw.byThemes(bank.items(), new Random(11));
        assertEquals(60, order.size());
        assertEquals(6, order.subList(0, 6).stream().map(LiveBankDraw.Item::theme).distinct().count(),
                "six thèmes différents dans les six premières questions");
    }

    @Test
    void leQuizVaDuPlusFacileAuPlusDifficileEtMelangeLesReponses() {
        LiveBankDraw.Bank bank = LiveBankDraw.parse(published(60, 0));
        Set<String> first = new HashSet<>();
        for (int seed = 0; seed < 30; seed++) {
            List<Question> questions = LiveBankDraw.draw(bank, List.of(), 10, 20, Set.of(), new Random(seed));
            List<Integer> levels = questions.stream().map(question -> difficulty(bank, question)).toList();
            List<Integer> sorted = levels.stream().sorted().toList();
            assertEquals(sorted, levels, "difficulté croissante");
            for (Question question : questions) {
                if (!question.kind().equals(LiveRules.CHOICE)) continue;
                assertEquals(List.of("a", "b", "c"), question.options().stream().map(Option::id).toList());
                String correct = question.options().stream().filter(option -> question.correctIds().contains(option.id()))
                        .findFirst().orElseThrow().label();
                assertTrue(correct.startsWith("Bonne "), "le corrigé suit sa réponse après le mélange");
                first.add(question.correctIds().get(0));
            }
        }
        assertTrue(first.size() > 1, "la bonne réponse ne reste pas toujours à la même place");
    }

    private static int difficulty(LiveBankDraw.Bank bank, Question question) {
        return bank.items().stream().filter(item -> item.ref().equals(question.sourceRef())).findFirst().orElseThrow().difficulty();
    }

    /** La banque A1 du dépôt donne un quiz complet de 10 questions, toutes prises dans la banque sans cours. */
    @Test
    void laBanqueA1DuDepotDonneUnQuiz() throws Exception {
        Path file = Path.of("..", "..", "content", "de-quiz", "a1.json");
        if (!Files.exists(file)) return;
        JsonNode document = JSON.readTree(Files.readString(file));
        ObjectNode published = ((ObjectNode) document.deepCopy()).put("levelCode", "A1").put("number", 1);
        LiveBankDraw.Bank bank = LiveBankDraw.parse(published);
        assertEquals(document.path("questions").size(), bank.items().size(), "chaque question de la banque est jouable");
        List<Question> questions = LiveBankDraw.draw(bank, List.of(), 10, 20, Set.of(), new Random(5));
        assertEquals(10, questions.size());
        for (Question question : questions) {
            assertTrue(question.prompt().length() <= 200);
            assertEquals(1, question.correctIds().size());
            assertTrue(question.sourceRef().length() <= 200);
        }
    }
}
