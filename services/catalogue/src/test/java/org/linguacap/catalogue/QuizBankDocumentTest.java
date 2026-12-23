package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.linguacap.catalogue.QuizBankDocument.Checks;
import org.linguacap.catalogue.QuizBankDocument.Content;
import org.linguacap.catalogue.QuizBankDocument.Question;

/** Règles des banques de quiz LinguaKlar (EVO-156) : lecture du document, complétude, conseils, empreinte et écarts. */
class QuizBankDocumentTest {
    static final ObjectMapper JSON = new ObjectMapper();
    private static final Path BUILT = Path.of("..", "..", "content", "de-quiz");

    /** Document d'import valide de {@code count} questions (une sur cinq en vrai-faux, thèmes variés). */
    static ObjectNode document(String levelId, int count) {
        ObjectNode document = JSON.createObjectNode().put("format", 1).put("levelId", levelId)
                .put("title", "Quiz LinguaKlar · " + levelId.toUpperCase()).put("description", "Banque d’essai.")
                .put("courseShare", 20).put("note", "Première version.");
        ArrayNode questions = document.putArray("questions");
        for (int index = 1; index <= count; index++) questions.add(question(levelId, index));
        return document;
    }

    static ObjectNode question(String levelId, int index) {
        String theme = QuizBankDocument.THEMES.get(index % QuizBankDocument.THEMES.size());
        ObjectNode question = JSON.createObjectNode().put("id", levelId + "-essai-" + index).put("theme", theme)
                .put("difficulty", 1 + index % 3).put("explanation", "Explication " + index + ".").put("points", "standard");
        if (index % 5 == 0) {
            question.put("kind", "true_false").put("prompt", "Affirmation numéro " + index + " sur « der Tisch ».").put("answer", true);
        } else {
            question.put("kind", "choice").put("prompt", "Que veut dire le mot numéro " + index + " ?");
            ArrayNode options = question.putArray("options");
            options.addObject().put("id", "a").put("label", "la table").put("correct", true);
            options.addObject().put("id", "b").put("label", "la chaise").put("correct", false);
            options.addObject().put("id", "c").put("label", "le lit").put("correct", false);
        }
        return question;
    }

    static Content parse(JsonNode document) {
        return QuizBankDocument.parse(document, true, Set.of());
    }

    @SuppressWarnings("unchecked")
    private static List<String> errors(WebApplicationException error) {
        assertEquals(400, error.getResponse().getStatus());
        return (List<String>) ((Map<String, Object>) error.getResponse().getEntity()).get("errors");
    }

    @Test
    void unDocumentCompletSeLitEtSePublie() {
        Content content = parse(document("a1", 40));
        assertEquals("a1", content.levelId());
        assertEquals(40, content.questions().size());
        assertEquals(20, content.courseShare());
        Question first = content.questions().get(0);
        assertEquals("choice", first.kind());
        assertEquals(3, first.options().size());
        assertNull(first.answer());
        Question truth = content.questions().get(4);
        assertEquals("true_false", truth.kind());
        assertNull(truth.options(), "un vrai-faux n’a pas de réponses écrites");
        assertTrue(truth.answer());
        Checks checks = QuizBankDocument.check(content);
        assertTrue(checks.publishable(), () -> checks.issues().toString());
        assertEquals(40, checks.counts().total());
        assertEquals(8, checks.counts().kinds().get("true_false"));
    }

    @Test
    void lesValeursParDefautEtLesEspacesSontNormalises() {
        ObjectNode document = document("b1", 1);
        document.remove("courseShare");
        ObjectNode question = (ObjectNode) document.withArray("questions").get(0);
        question.remove("difficulty");
        question.remove("points");
        question.put("prompt", "  Que   veut\n dire « Tisch » ?  ");
        Content content = parse(document);
        assertEquals(QuizBankDocument.DEFAULT_COURSE_SHARE, content.courseShare());
        assertEquals(2, content.questions().get(0).difficulty());
        assertEquals("standard", content.questions().get(0).points());
        assertEquals("Que veut dire « Tisch » ?", content.questions().get(0).prompt());
    }

    @Test
    void unDocumentMalFormeEstRefuseAvecToutesSesErreurs() {
        ObjectNode document = document("a1", 3);
        document.put("couleur", "verte");
        document.put("courseShare", 80);
        ArrayNode questions = document.withArray("questions");
        ((ObjectNode) questions.get(0)).put("theme", "histoire");
        ((ObjectNode) questions.get(1)).put("id", "a1-essai-1");
        ((ObjectNode) questions.get(2)).put("kind", "ordre");
        List<String> errors = errors(assertThrows(WebApplicationException.class, () -> parse(document)));
        assertTrue(errors.contains("Champ inconnu « couleur »."), errors::toString);
        assertTrue(errors.contains("courseShare : nombre entier de 0 à 50 (pour cent)."), errors::toString);
        assertTrue(errors.stream().anyMatch(error -> error.startsWith("Question 1 (a1-essai-1) : thème inconnu")), errors::toString);
        assertTrue(errors.contains("Question 2 (a1-essai-1) : identifiant en double."), errors::toString);
        assertTrue(errors.contains("Question 3 (a1-essai-3) : type choice ou true_false attendu."), errors::toString);
    }

    @Test
    void lesChampsDesQuestionsEtDesReponsesSontControles() {
        ObjectNode document = document("a2", 5);
        ArrayNode questions = document.withArray("questions");
        ((ObjectNode) questions.get(0)).put("source", "ailleurs");
        ((ObjectNode) questions.get(1)).withArray("options").addObject().put("id", "a").put("label", "doublon");
        ((ObjectNode) questions.get(2)).put("prompt", "x".repeat(201));
        ((ObjectNode) questions.get(3)).put("answer", true);
        ((ObjectNode) questions.get(4)).put("answer", "oui");
        List<String> errors = errors(assertThrows(WebApplicationException.class, () -> parse(document)));
        assertTrue(errors.contains("Question 1 (a2-essai-1) : champ inconnu « source »."), errors::toString);
        assertTrue(errors.contains("Question 2 (a2-essai-2), réponse 4 : identifiant de 1 à 8 minuscules ou chiffres, unique."),
                errors::toString);
        assertTrue(errors.contains("Question 3 (a2-essai-3) : énoncé de 200 caractères au plus."), errors::toString);
        assertTrue(errors.contains("Question 4 (a2-essai-4) : answer est réservé aux vrai-faux."), errors::toString);
        assertTrue(errors.contains("Question 5 (a2-essai-5) : answer vaut true (vrai) ou false (faux)."), errors::toString);
    }

    @Test
    void leNiveauEtLeFormatSontExigesALImport() {
        ObjectNode document = document("a1", 1);
        document.put("levelId", "z9");
        document.put("format", 2);
        List<String> errors = errors(assertThrows(WebApplicationException.class, () -> parse(document)));
        assertTrue(errors.contains("levelId : niveau a1 à c2 attendu."));
        assertTrue(errors.contains("Format 2 inconnu (format 1 attendu)."));
        ObjectNode editor = document("a1", 1);
        editor.remove("levelId");
        editor.remove("format");
        editor.put("revision", 3);
        assertNull(QuizBankDocument.parse(editor, false, Set.of("revision")).levelId(), "l’éditeur enregistre sans niveau");
        assertThrows(WebApplicationException.class, () -> QuizBankDocument.parse(editor, false, Set.of()));
    }

    @Test
    void unBrouillonIncompletSEnregistreMaisNeSePubliePas() {
        ObjectNode document = document("a1", 31);
        document.put("title", "");
        ArrayNode questions = document.withArray("questions");
        ((ObjectNode) questions.get(0)).put("prompt", "");
        ((ObjectNode) questions.get(1)).put("prompt", "Que veut dire le mot numéro 3 ?");
        ((ObjectNode) questions.get(4)).remove("answer");
        ArrayNode options = ((ObjectNode) questions.get(5)).withArray("options");
        ((ObjectNode) options.get(0)).put("correct", false);
        ((ObjectNode) questions.get(6)).withArray("options").removeAll();
        ArrayNode same = ((ObjectNode) questions.get(7)).withArray("options");
        ((ObjectNode) same.get(1)).put("label", "La table");
        Checks checks = QuizBankDocument.check(parse(document));
        assertFalse(checks.publishable());
        List<String> messages = checks.issues().stream().map(QuizBankDocument.Finding::message).toList();
        assertTrue(messages.contains("Donnez un titre à la banque."), messages::toString);
        assertTrue(messages.contains("Question 1 : écrivez l’énoncé."), messages::toString);
        assertTrue(messages.contains("Question 3 : même énoncé que la question 2."), messages::toString);
        assertTrue(messages.contains("Question 5 : choisissez Vrai ou Faux."), messages::toString);
        assertTrue(messages.contains("Question 6 : cochez une seule bonne réponse."), messages::toString);
        assertTrue(messages.contains("Question 7 : proposez de 2 à 4 réponses."), messages::toString);
        assertTrue(messages.contains("Question 8 : deux réponses sont identiques."), messages::toString);
        assertEquals("a1-essai-1", checks.issues().stream().filter(issue -> issue.message().startsWith("Question 1 "))
                .findFirst().orElseThrow().questionId(), "chaque point renvoie à sa question");
    }

    @Test
    void uneBanqueTropCourteNeSePubliePas() {
        Checks checks = QuizBankDocument.check(parse(document("a1", 29)));
        assertFalse(checks.publishable());
        assertEquals("Une banque publiée compte 30 questions au moins (29 pour l’instant).", checks.issues().get(0).message());
    }

    @Test
    void lesConseilsNeBloquentPasLaPublication() {
        ObjectNode document = document("a1", 30);
        ArrayNode questions = document.withArray("questions");
        ((ObjectNode) questions.get(0)).put("prompt", "Écoutez : que veut dire « Haus » ?");
        ((ObjectNode) questions.get(1)).remove("explanation");
        ((ObjectNode) ((ObjectNode) questions.get(2)).withArray("options").get(0)).put("label", "une très grande table de cuisine");
        Checks checks = QuizBankDocument.check(parse(document));
        assertTrue(checks.publishable(), () -> checks.issues().toString());
        List<String> warnings = checks.warnings().stream().map(QuizBankDocument.Finding::message).toList();
        assertTrue(warnings.contains("Question 1 : l’énoncé renvoie à un texte, un son ou une image que le quiz ne montre pas."));
        assertTrue(warnings.contains("Question 2 : ajoutez une explication, montrée après la réponse."));
        assertTrue(warnings.contains("Question 3 : la bonne réponse, bien plus longue que les autres, se devine."));
    }

    @Test
    void uneBanqueDesequilibreeRecoitUnConseil() {
        ObjectNode document = document("a1", 30);
        for (JsonNode question : document.withArray("questions")) ((ObjectNode) question).put("theme", "vocabulaire");
        List<String> warnings = QuizBankDocument.check(parse(document)).warnings().stream()
                .map(QuizBankDocument.Finding::message).toList();
        assertTrue(warnings.contains("Plus de la moitié des questions sont du thème « Vocabulaire » : variez."), warnings::toString);
    }

    @Test
    void lEmpreinteSuitLeContenuEtPasLaNote() {
        ObjectNode document = document("a1", 30);
        String hash = QuizBankDocument.hash(JSON, parse(document));
        assertTrue(hash.matches("[0-9a-f]{64}"));
        document.put("note", "Autre note");
        assertEquals(hash, QuizBankDocument.hash(JSON, parse(document)), "la note de version ne change pas le contenu");
        ((ObjectNode) document.withArray("questions").get(0)).put("explanation", "Explication corrigée.");
        assertNotEquals(hash, QuizBankDocument.hash(JSON, parse(document)));
    }

    @Test
    void lesEcartsAvecLaVersionPublieeSeComptentParIdentifiant() {
        Content before = parse(document("a1", 30));
        QuizBankDocument published = new QuizBankDocument(null, "a1", "A1", 3, "published", before.title(), "", 20, "",
                before.questions(), QuizBankDocument.counts(before.questions()), "import", "import", null, 1, "", null, null,
                null, null);
        ObjectNode document = document("a1", 31);
        ArrayNode questions = document.withArray("questions");
        ((ObjectNode) questions.get(0)).put("explanation", "Explication revue.");
        questions.remove(1);
        var changes = QuizBankDocument.changes(parse(document).questions(), published);
        assertEquals(3, changes.against());
        assertEquals(List.of("a1-essai-31"), changes.addedIds());
        assertEquals(List.of("a1-essai-1"), changes.changedIds());
        assertEquals(List.of("a1-essai-2"), changes.removedIds());
        assertNull(QuizBankDocument.changes(before.questions(), null), "rien à comparer sans version publiée");
    }

    /** Les banques construites (content/de-quiz) respectent les règles du Catalogue : même verdict que l'outil d'import. */
    @Test
    void lesBanquesDuDepotSontPubliables() throws Exception {
        if (!Files.isDirectory(BUILT)) return;
        int levels = 0;
        try (var files = Files.list(BUILT)) {
            for (Path file : files.filter(path -> path.getFileName().toString().matches("[abc][12]\\.json")).toList()) {
                JsonNode document = JSON.readTree(Files.readString(file));
                Content content = parse(document);
                Checks checks = QuizBankDocument.check(content);
                assertTrue(checks.publishable(), () -> file + " : " + checks.issues());
                assertTrue(checks.warnings().isEmpty(), () -> file + " : " + checks.warnings());
                assertTrue(content.questions().size() >= 150, () -> file + " : banque trop courte pour plusieurs semaines");
                levels++;
            }
        }
        assertTrue(levels >= 4, "une banque par niveau publié (A1 à B2)");
    }
}
