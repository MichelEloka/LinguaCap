package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.linguacap.catalogue.QuestionSpecs.Blank;
import org.linguacap.catalogue.QuestionSpecs.Spec;
import org.linguacap.catalogue.VersionDocument.Activity;
import org.linguacap.catalogue.VersionDocument.ExamPart;
import org.linguacap.catalogue.VersionDocument.Lesson;
import org.linguacap.catalogue.VersionDocument.Mission;
import org.linguacap.catalogue.VersionDocument.Module;
import org.linguacap.catalogue.VersionDocument.Option;
import org.linguacap.catalogue.VersionDocument.Oral;
import org.linguacap.catalogue.VersionDocument.Question;
import org.linguacap.catalogue.VersionDocument.Settings;
import org.linguacap.catalogue.VersionDocument.Written;

/**
 * Consignes en allemand (EVO-128) : chaque consigne garde son français et porte, s'il y en a une, sa version allemande
 * (promptDe, hintDe, titleDe, descriptionDe, oral/written.promptDe, instructionsDe), acceptée par la lecture stricte du
 * service, bornée comme le français, servie dans les vues élève et absente quand il n'y en a pas.
 */
class GermanInstructionsTest {
    private static final ObjectMapper STRICT = new ObjectMapper()
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, true);
    private static final Settings SETTINGS = new Settings(List.of("lecture"), "Réussir 60 %.", 60, 10, 30, 60);

    private static Question choice(String promptDe) {
        return new Question("q1", "choice", "Quel mot convient ?", null, "Parce que.",
                List.of(new Option("a", "weil", true), new Option("b", "denn", false)), null, promptDe);
    }

    private static Module module(Question question, String titleDe) {
        Activity exercise = new Activity("a1-x-pratique", "exercise", "S’entraîner : weil", 10, List.of("lecture"),
                new Lesson("S’entraîner", "Choisissez le bon mot.\n\nRAPPEL\nweil : verbe à la fin.", null,
                        "Wählen Sie das richtige Wort."),
                List.of(question), List.of(), null, null, titleDe);
        Activity mission = new Activity("a1-x-mission", "mission", "Mission : écrire", 20, List.of("expression-ecrite"),
                new Lesson("Mission", "Vous écrivez à Anna.", null), List.of(), List.of(),
                new Mission(new Oral("Appelez Anna.", 120, "Rufen Sie Anna an."),
                        new Written("Écrivez un message.", 1500, 20, "Schreiben Sie eine Nachricht."),
                        List.of("Je salue.", "Je conclus.")), null);
        return new Module("a1-x", "Module", "Objectif.", List.of(), List.of(exercise, mission));
    }

    @Test
    void laLectureStricteAccepteLesVersionsAllemandes() throws Exception {
        String json = """
                {"id":"q1","type":"fill","prompt":"Complétez.","promptDe":"Ergänzen Sie.","moduleRef":null,
                 "explanation":"Parce que.","options":[],
                 "spec":{"text":"Ich [[1]] Anna.","blanks":[{"id":"1","accept":["heiße"],"hint":"heißen","hintDe":"Verb heißen"}]}}
                """;
        Question question = STRICT.readValue(json, Question.class);
        assertEquals("Ergänzen Sie.", question.promptDe());
        assertEquals("Verb heißen", question.spec().blanks().get(0).hintDe());
        ExamPart part = STRICT.readValue("""
                {"id":"p1","section":"lesen","teil":1,"maxPoints":5,"competence":"lecture","mode":"closed",
                 "title":"Teil 1","instructions":"Lisez.\\n\\nTEXT","instructionsDe":"Lesen Sie.","questions":[],
                 "criteria":[],"placements":[]}
                """, ExamPart.class);
        assertEquals("Lesen Sie.", part.instructionsDe());
        Activity activity = STRICT.readValue("""
                {"id":"a1","kind":"lesson","title":"Découvrir : x","titleDe":"Entdecken: x","estimatedMinutes":5,
                 "competences":["lecture"],"lesson":{"title":"t","description":"d","transcript":null,"descriptionDe":"D"},
                 "questions":[],"placements":[],"mission":null,"practice":null}
                """, Activity.class);
        assertEquals("Entdecken: x", activity.titleDe());
        assertEquals("D", activity.lesson().descriptionDe());
    }

    @Test
    void unDocumentSansAllemandGardeSaForme() {
        JsonNode question = STRICT.valueToTree(choice(null));
        assertFalse(question.has("promptDe"), question.toString());
        JsonNode blank = STRICT.valueToTree(new Blank("1", List.of("weil"), 6, null));
        assertFalse(blank.has("hintDe"));
        JsonNode oral = STRICT.valueToTree(new Oral("Appelez.", 120));
        assertFalse(oral.has("promptDe"));
        JsonNode view = STRICT.valueToTree(QuestionViews.publicView("lecon", choice(null)));
        assertFalse(view.has("promptDe"), view.toString());
    }

    @Test
    void lesVuesEleveServentLEnonceEtLIndiceEnAllemand() {
        JsonNode view = STRICT.valueToTree(QuestionViews.publicView("lecon", choice("Welches Wort passt?")));
        assertEquals("Quel mot convient ?", view.path("prompt").asText());
        assertEquals("Welches Wort passt?", view.path("promptDe").asText());
        Question fill = new Question("q2", "fill", "Complétez.", null, "Parce que.", List.of(),
                new Spec("Ich [[1]] Anna.", List.of(new Blank("1", List.of("heiße"), null, "heißen", "Verb heißen")),
                        null, null, null, null, null), "Ergänzen Sie.");
        JsonNode filled = STRICT.valueToTree(QuestionViews.publicView("lecon", fill));
        assertEquals("Ergänzen Sie.", filled.path("promptDe").asText());
        assertEquals("Verb heißen", filled.path("blanks").get(0).path("hintDe").asText());
        // La clé de correction (Évaluations) garde l'énoncé allemand pour le corrigé.
        JsonNode key = STRICT.valueToTree(QuestionViews.key("lecon", List.of(choice("Welches Wort passt?"))).get(0));
        assertEquals("Welches Wort passt?", key.path("promptDe").asText());
    }

    @Test
    void lesVersionsAllemandesSontBorneesCommeLeFrancais() {
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(module(choice("Welches Wort passt?"),
                "Üben: weil"))));
        WebApplicationException prompt = assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(
                SETTINGS, null, List.of(module(choice("x".repeat(501)), null))));
        assertEquals(400, prompt.getResponse().getStatus());
        assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(SETTINGS, null,
                List.of(module(choice(null), "T".repeat(121)))));
    }

    @Test
    void laMissionNormaliseeGardeSesConsignesAllemandes() {
        Mission mission = new Mission(new Oral(" Appelez. ", null, " Rufen Sie an. "),
                new Written("Écrivez.", null, null, "  "), List.of("Je salue."));
        Mission normalized = mission.normalized();
        assertEquals("Rufen Sie an.", normalized.oral().promptDe());
        assertEquals(null, normalized.written().promptDe(), "une version allemande vide vaut absence");
        assertTrue(STRICT.valueToTree(normalized).path("oral").has("promptDe"));
    }

    @Test
    void unModeleDeCertificationReprendLaConsigneAllemande() {
        Activity exercise = new Activity("a1-c-lesen-1", "exercise", "Teil 1 · Zwei Nachrichten", 10, List.of("lecture"),
                new Lesson("Teil 1", "Lisez les deux textes.\n\nTEXT 1\nHallo Paula,", null, "Lesen Sie die zwei Texte."),
                List.of(choice(null)), List.of(), null,
                new VersionDocument.ActivityPractice(List.of(), 1, "lesen", 1, 5));
        ExamPart part = ModelExams.part(exercise);
        assertEquals("Lesen Sie die zwei Texte.", part.instructionsDe());
        assertTrue(part.instructions().startsWith("Lisez les deux textes."));
    }
}
