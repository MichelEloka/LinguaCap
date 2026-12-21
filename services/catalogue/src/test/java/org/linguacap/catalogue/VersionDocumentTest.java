package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.linguacap.catalogue.QuestionSpecs.Blank;
import org.linguacap.catalogue.QuestionSpecs.Pair;
import org.linguacap.catalogue.QuestionSpecs.Spec;
import org.linguacap.catalogue.VersionDocument.Activity;
import org.linguacap.catalogue.VersionDocument.Criterion;
import org.linguacap.catalogue.VersionDocument.Diagnostic;
import org.linguacap.catalogue.VersionDocument.Lesson;
import org.linguacap.catalogue.VersionDocument.MediaRef;
import org.linguacap.catalogue.VersionDocument.Mission;
import org.linguacap.catalogue.VersionDocument.Module;
import org.linguacap.catalogue.VersionDocument.Option;
import org.linguacap.catalogue.VersionDocument.Oral;
import org.linguacap.catalogue.VersionDocument.Placement;
import org.linguacap.catalogue.VersionDocument.Question;
import org.linguacap.catalogue.VersionDocument.Settings;
import org.linguacap.catalogue.VersionDocument.VocabularyAudio;
import org.linguacap.catalogue.VersionDocument.VocabularyEntry;
import org.linguacap.catalogue.VersionDocument.Written;

class VersionDocumentTest {
    private static final Settings SETTINGS = new Settings(List.of("lecture", "ecoute"), "Réussir 60 % de l’examen blanc.",
            60, 10, 30, 60);
    /** Lecture stricte, comme le service (quarkus.jackson.fail-on-unknown-properties=true). */
    private static final ObjectMapper STRICT = new ObjectMapper()
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, true);

    private static Question question(String id, boolean... correct) {
        List<Option> options = new java.util.ArrayList<>();
        for (int index = 0; index < correct.length; index++) {
            options.add(new Option("o" + index, "Choix " + index, correct[index]));
        }
        return new Question(id, "Question " + id + " ?", null, options);
    }

    private static Question typed(String id, String type, Spec spec) {
        return new Question(id, type, "Consigne " + id + ".", null, "Parce que la règle le veut.", List.of(), spec);
    }

    private static Spec fill(String text, Blank... blanks) {
        return new Spec(text, List.of(blanks), null, null, null, null, null);
    }

    private static Spec order(List<List<String>> answers) {
        return new Spec(null, null, answers, null, null, null, null);
    }

    private static Spec match(Pair... pairs) {
        return new Spec(null, null, null, List.of(pairs), null, null, null);
    }

    private static Spec dictation(String... accept) {
        return new Spec(null, null, null, null, List.of(accept), true, null);
    }

    private static Spec speak(String text, Integer threshold, String... accept) {
        return new Spec(text, null, null, null, List.of(accept), null, threshold);
    }

    private static Module complete() {
        Placement image = new Placement("kaffee-image", 1, "illustration", "Une tasse de café.", null, "hidden", false, null, null);
        return new Module("au-cafe", "Au café", "Commander une boisson.", List.of(), List.of(
                new Activity("lecon", "lesson", "Commander", 10, List.of("ecoute"),
                        new Lesson("Commander", "Texte de la leçon.", "Kaffee."), List.of(), List.of(image)),
                new Activity("quiz", "exercise", "Exercice", 5, List.of("ecoute"), null,
                        List.of(question("q1", true, false)), List.of())));
    }

    /** Module V4 : exercice typé complet, mission et vocabulaire avec son de lexique. */
    private static Module v4() {
        Placement dictationSound = new Placement("a1-sante-dictee-q5", 1, "audio", null, null, "after_answer", false, "q5", null);
        Activity exercise = new Activity("a1-sante-pratique", "exercise", "S’entraîner : weil", 10, List.of("lecture", "ecoute"),
                new Lesson("S’entraîner", "Complétez.", null), List.of(
                        new Question("q1", "choice", "Quel mot ?", null, "Weil renvoie le verbe à la fin.",
                                List.of(new Option("a", "weil", true, null), new Option("b", "denn", false, "Denn ne renvoie pas le verbe."))
                                , null),
                        typed("q2", "fill", fill("Ich bleibe zu Hause, [[1]] ich krank bin.", new Blank("1", List.of("weil"), 6, null))),
                        typed("q3", "order", order(List.of(List.of("Ich bleibe zu Hause,", "weil", "ich", "krank", "bin.")))),
                        typed("q4", "match", match(new Pair("warten", "auf + accusatif"), new Pair("denken", "an + accusatif"))),
                        typed("q5", "dictation", dictation("Der Zug fährt um zehn Uhr ab.")),
                        typed("q6", "speak", speak("Ich habe Kopfschmerzen.", null, "Ich habe Kopfschmerzen."))),
                List.of(dictationSound));
        Activity mission = new Activity("a1-sante-mission", "mission", "Mission : déplacer un rendez-vous", 20,
                List.of("expression-orale", "expression-ecrite"),
                new Lesson("Mission", "Vous devez déplacer votre rendez-vous chez le médecin.", null), List.of(), List.of(),
                new Mission(new Oral("Appelez le cabinet.", 120), new Written("Écrivez un message.", 1500, 25),
                        List.of("Je salue.", "Je propose une autre date.")));
        VocabularyEntry kopf = new VocabularyEntry("kopf", "Kopf", "der", "Köpfe", "noun", "la tête", "Mein Kopf tut weh.",
                null, new VocabularyAudio("a1-sante-lexique", 2, 0.0, 1.4));
        VocabularyEntry leute = new VocabularyEntry("leute", "Leute", null, null, "noun", "les gens", null,
                "toujours au pluriel", null);
        return new Module("a1-sante", "Santé", "Dire où on a mal.", List.of(), List.of(exercise, mission), List.of(kopf, leute));
    }

    @Test
    void unParcoursCompletEstPubliable() {
        var checks = VersionDocument.check(SETTINGS, null, List.of(complete()));
        assertTrue(checks.publishable(), () -> checks.issues().toString());
    }

    @Test
    void chaqueManqueEstSignaleAvecSonEmplacement() {
        Placement unnamed = new Placement("kaffee-image", 1, "illustration", " ", null, "hidden", false, null, null);
        Module incomplete = new Module("vide", "", "", List.of("inconnu"), List.of(
                new Activity("lecon", "lesson", "", 10, List.of(), new Lesson("", "", ""), List.of(), List.of(unnamed)),
                new Activity("quiz", "exercise", "Exercice", 5, List.of(), null,
                        List.of(question("q1", true, true), question("q2", false)), List.of())));
        var checks = VersionDocument.check(new Settings(List.of(), "", 60, 10, 30, 60), null, List.of(incomplete));
        assertFalse(checks.publishable());
        List<String> paths = checks.issues().stream().map(VersionDocument.Issue::path).toList();
        for (String expected : List.of("settings.successCriteria", "settings.expectedCompetences", "modules[0].title",
                "modules[0].objective", "modules[0].prerequisites", "modules[0].activities[0].title",
                "modules[0].activities[0].lesson", "modules[0].activities[0].placements[0].alt",
                "modules[0].activities[1].questions[0].options", "modules[0].activities[1].questions[1].options")) {
            assertTrue(paths.contains(expected), "Manque signalé : " + expected + " dans " + paths);
        }
    }

    @Test
    void uneImageDecorativeNExigePasDeTexteAlternatif() {
        Placement decorative = new Placement("kaffee-image", 1, "illustration", null, null, "hidden", true, null, null);
        Module module = new Module("m", "Module", "Objectif.", List.of(), List.of(new Activity("lecon", "lesson", "Leçon", 5,
                List.of(), new Lesson("Leçon", "Texte.", ""), List.of(), List.of(decorative))));
        assertTrue(VersionDocument.check(SETTINGS, null, List.of(module)).publishable());
    }

    @Test
    void lesPrerequisEnBoucleSontRefuses() {
        Module first = new Module("a", "A", "Objectif.", List.of("b"), complete().activities());
        Module second = new Module("b", "B", "Objectif.", List.of("a"), List.of(
                new Activity("autre", "lesson", "Autre", 5, List.of(), new Lesson("Autre", "Texte.", ""), List.of(), List.of())));
        var checks = VersionDocument.check(SETTINGS, null, List.of(first, second));
        assertTrue(checks.issues().stream().anyMatch(issue -> issue.message().contains("boucle")));
    }

    @Test
    void leDiagnosticRattacheChaqueQuestionAUnModuleOuAuPrerequis() {
        Diagnostic diagnostic = new Diagnostic("Diagnostic", "Situer l’élève.", List.of(
                new Question("d1", "Q ?", "au-cafe", List.of(new Option("a", "A", true), new Option("b", "B", false))),
                new Question("d2", "Q ?", "prerequis", List.of(new Option("a", "A", true), new Option("b", "B", false))),
                new Question("d3", "Q ?", "ailleurs", List.of(new Option("a", "A", true), new Option("b", "B", false)))));
        var checks = VersionDocument.check(SETTINGS, diagnostic, List.of(complete()));
        assertEquals(List.of("diagnostic.questions[2].moduleRef"), checks.issues().stream().map(VersionDocument.Issue::path).toList());
    }

    @Test
    void laStructureRefuseLesIdentifiantsInvalidesOuEnDouble() {
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(complete())));
        Module badId = new Module("Au Café", "Au café", "Objectif.", List.of(), List.of());
        assertEquals(400, assertThrows(WebApplicationException.class,
                () -> VersionDocument.checkStructure(SETTINGS, null, List.of(badId))).getResponse().getStatus());
        assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(SETTINGS, null, List.of(complete(), complete())));
        Module reserved = new Module("m", "M", "O", List.of(), List.of(new Activity("diagnostic", "lesson", "L", 5, List.of(),
                null, List.of(), List.of())));
        assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(SETTINGS, null, List.of(reserved)));
        Module planned = new Module("m", "M", "O", List.of(), List.of(new Activity("revision-m", "review", "R", 5, List.of(),
                null, List.of(), List.of())));
        assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(SETTINGS, null, List.of(planned)));
        Module unknownKind = new Module("m", "M", "O", List.of(), List.of(new Activity("x", "video", "L", 5, List.of(),
                null, List.of(), List.of())));
        assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(SETTINGS, null, List.of(unknownKind)));
    }

    @Test
    void unModuleV4CompletEstPubliableEtPublieSesSonsDeLexique() {
        Module module = v4();
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(module)));
        var checks = VersionDocument.check(SETTINGS, null, List.of(module));
        assertTrue(checks.publishable(), () -> checks.issues().toString());
        VersionDocument document = new VersionDocument(null, "a1", "A1", "A1", 4, "draft", null, null, SETTINGS, null,
                List.of(module), List.of());
        assertEquals(List.of(new MediaRef("a1-sante-dictee-q5", 1), new MediaRef("a1-sante-lexique", 2)), document.mediaRefs(),
                "Le son du lexique est publié avec le parcours.");
    }

    @Test
    void lAncienFormatDImportResteLisibleEtPubliable() throws Exception {
        String old = """
                {"settings": {"expectedCompetences": ["lecture"], "successCriteria": "Réussir.", "passPercent": 60,
                              "reviewMinutes": 10, "midtermMinutes": 30, "finalMinutes": 60},
                 "diagnostic": null,
                 "modules": [{"id": "au-cafe", "title": "Au café", "objective": "Commander.", "prerequisites": [],
                   "activities": [{"id": "quiz", "kind": "exercise", "title": "Quiz", "estimatedMinutes": 5,
                     "competences": ["lecture"], "lesson": {"title": "Quiz", "description": "", "transcript": null},
                     "questions": [{"id": "q1", "prompt": "Quoi ?", "moduleRef": null,
                       "options": [{"id": "a", "label": "Un café", "correct": true}, {"id": "b", "label": "Un thé", "correct": false}]}],
                     "placements": []}]}],
                 "assessments": []}
                """;
        AuthoringResource.DraftContent content = STRICT.readValue(old, AuthoringResource.DraftContent.class);
        Question question = content.modules().get(0).activities().get(0).questions().get(0);
        assertNull(question.type(), "type absent dans l’ancien format");
        assertEquals("choice", QuestionSpecs.typeOf(question));
        assertNull(content.modules().get(0).activities().get(0).mission());
        assertNull(content.modules().get(0).vocabulary());
        assertDoesNotThrow(() -> VersionDocument.checkStructure(content.settings(), content.diagnostic(), content.modules(),
                content.assessments()));
        assertTrue(VersionDocument.check(content.settings(), content.diagnostic(), content.modules(), content.assessments())
                .publishable());
    }

    @Test
    void leNouveauFormatSeLitStrictementEtGardeSaForme() throws Exception {
        String v4 = """
                {"id": "a1-sante", "title": "Santé", "objective": "Dire où on a mal.", "prerequisites": [],
                 "vocabulary": [{"id": "kopf", "word": "Kopf", "article": "der", "plural": "Köpfe", "partOfSpeech": "noun",
                   "translation": "la tête", "example": "Mein Kopf tut weh.", "note": null,
                   "audio": {"assetId": "a1-sante-lexique", "assetVersion": 1, "start": 0.0, "end": 1.2}}],
                 "activities": [
                   {"id": "a1-sante-pratique", "kind": "exercise", "title": "S’entraîner", "estimatedMinutes": 10,
                    "competences": ["lecture"], "lesson": null, "placements": [], "mission": null,
                    "questions": [
                      {"id": "q1", "type": "fill", "prompt": "Complétez.", "moduleRef": null, "explanation": "Weil + verbe final.",
                       "options": [], "spec": {"text": "Ich bleibe, [[1]] ich krank bin.",
                         "blanks": [{"id": "1", "accept": ["weil"], "size": 6, "hint": null}]}},
                      {"id": "q2", "type": "choice", "prompt": "Quel mot ?", "moduleRef": null, "explanation": null,
                       "options": [{"id": "a", "label": "weil", "correct": true, "feedback": "Bien vu."},
                                   {"id": "b", "label": "denn", "correct": false, "feedback": null}], "spec": null}]},
                   {"id": "a1-sante-mission", "kind": "mission", "title": "Mission", "estimatedMinutes": 20,
                    "competences": ["expression-ecrite"], "lesson": {"title": "Mission", "description": "Situation.", "transcript": null},
                    "questions": [], "placements": [],
                    "mission": {"oral": null, "written": {"prompt": "Écrivez.", "maxChars": 1500, "minWords": 25},
                                "checklist": ["Je salue.", "Je propose une date."]}}]}
                """;
        Module module = STRICT.readValue(v4, Module.class);
        assertEquals("fill", module.activities().get(0).questions().get(0).type());
        assertEquals(List.of("weil"), module.activities().get(0).questions().get(0).spec().blanks().get(0).accept());
        assertEquals("Bien vu.", module.activities().get(0).questions().get(1).options().get(0).feedback());
        assertEquals(25, module.activities().get(1).mission().written().minWords());
        assertEquals(1.2, module.vocabulary().get(0).audio().end());
        assertTrue(VersionDocument.check(SETTINGS, null, List.of(module)).publishable());

        JsonNode written = STRICT.valueToTree(module);
        JsonNode question = written.path("activities").get(0).path("questions").get(0);
        assertEquals(List.of("id", "type", "prompt", "moduleRef", "explanation", "options", "spec"),
                iterable(question.fieldNames()), "forme du plan : {id, type, prompt, moduleRef, explanation, options, spec}");
        assertFalse(question.path("spec").has("answers"), "une clé typée ne garde que les champs de son type");
        JsonNode options = written.path("activities").get(0).path("questions").get(1).path("options");
        assertEquals("Bien vu.", options.get(0).path("feedback").asText());
        assertFalse(options.get(1).has("feedback"), "un retour absent n’est pas écrit (forme des tests de niveau inchangée)");

        String unknown = v4.replace("\"size\": 6", "\"size\": 6, \"voice\": \"mann\"");
        assertThrows(Exception.class, () -> STRICT.readValue(unknown, Module.class), "champ inconnu refusé");
    }

    @Test
    void laStructureRefuseUneCleTypeeIncoherente() {
        Question choiceWithSpec = new Question("q1", "choice", "Q ?", null, null,
                List.of(new Option("a", "A", true), new Option("b", "B", false)), order(List.of(List.of("a", "b"))));
        Question fillWithOptions = new Question("q1", "fill", "Q ?", null, null, List.of(new Option("a", "A", true)),
                fill("x [[1]]", new Blank("1", List.of("y"), null, null)));
        Question foreignField = typed("q1", "order", new Spec(null, null, List.of(List.of("a", "b")),
                List.of(new Pair("a", "b")), null, null, null));
        Question unknownType = typed("q1", "essay", null);
        Question longExplanation = new Question("q1", "choice", "Q ?", null, "x".repeat(1501),
                List.of(new Option("a", "A", true)), null);
        Question longFeedback = new Question("q1", "choice", "Q ?", null, null,
                List.of(new Option("a", "A", true, "x".repeat(501))), null);
        Question tooManyTokens = typed("q1", "order", order(List.of(java.util.Collections.nCopies(17, "Wort"))));
        Question tooManyPairs = typed("q1", "match", new Spec(null, null, null,
                java.util.stream.IntStream.range(0, 9).mapToObj(index -> new Pair("l" + index, "r" + index)).toList(),
                null, null, null));
        Question longBlank = typed("q1", "fill", fill("[[1]]", new Blank("1", List.of("x".repeat(81)), null, null)));
        Question lowThreshold = typed("q1", "speak", speak("Hallo.", 40, "Hallo."));
        for (Question question : List.of(choiceWithSpec, fillWithOptions, foreignField, unknownType, longExplanation,
                longFeedback, tooManyTokens, tooManyPairs, longBlank, lowThreshold)) {
            Module module = new Module("m", "M", "O", List.of(), List.of(new Activity("x", "exercise", "E", 5, List.of(),
                    null, List.of(question), List.of())));
            var error = assertThrows(WebApplicationException.class,
                    () -> VersionDocument.checkStructure(SETTINGS, null, List.of(module)), question.toString());
            assertEquals(400, error.getResponse().getStatus());
        }
        Module emptySpec = new Module("m", "M", "O", List.of(), List.of(new Activity("x", "exercise", "E", 5, List.of(),
                null, List.of(new Question("q1", "choice", "Q ?", null, null, List.of(new Option("a", "A", true)),
                new Spec(null, null, null, null, null, null, null))), List.of())));
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(emptySpec)),
                "un éditeur peut envoyer une clé vide pour un choix");
    }

    @Test
    void uneCleTypeeIncompleteEstSignaleeALaPublication() {
        Activity exercise = new Activity("pratique", "exercise", "Pratique", 10, List.of(), null, List.of(
                typed("q1", "fill", fill("Ich bleibe, [[1]] ich [[2]] bin.", new Blank("1", List.of(" "), null, null))),
                typed("q2", "order", order(List.of(List.of("a", "b", "c"), List.of("a", "b", "d")))),
                typed("q3", "match", match(new Pair("warten", "auf"))),
                typed("q4", "dictation", dictation("Der Zug fährt ab.")),
                typed("q5", "speak", new Spec("", null, null, null, List.of(), null, null)),
                typed("q6", "order", order(List.of(List.of("ja", "ja")))),
                typed("q7", "match", match(new Pair("a", "x"), new Pair("b", "X")))),
                List.of());
        Module module = new Module("m", "M", "Objectif.", List.of(), List.of(exercise));
        var checks = VersionDocument.check(SETTINGS, null, List.of(module));
        List<String> paths = checks.issues().stream().map(VersionDocument.Issue::path).toList();
        String at = "modules[0].activities[0].questions";
        for (String expected : List.of(at + "[0].spec.blanks", at + "[0].spec.text", at + "[1].spec.answers",
                at + "[2].spec.pairs", at + "[3]", at + "[4].spec.text", at + "[4].spec.accept", at + "[5].spec.answers",
                at + "[6].spec.pairs")) {
            assertTrue(paths.contains(expected), "Manque signalé : " + expected + " dans " + checks.issues());
        }
        assertTrue(checks.issues().stream().anyMatch(issue -> issue.message().contains("dictée")),
                "une dictée sans son est signalée");
    }

    @Test
    void laTranscriptionDUneDicteeResteMasqueeJusquALaReponse() {
        Placement visible = new Placement("dictee", 1, "audio", null, null, "on_demand", false, "q1", null);
        Activity exercise = new Activity("pratique", "exercise", "Pratique", 10, List.of(), null,
                List.of(typed("q1", "dictation", dictation("Guten Morgen."))), List.of(visible));
        var checks = VersionDocument.check(SETTINGS, null, List.of(new Module("m", "M", "Objectif.", List.of(), List.of(exercise))));
        assertTrue(checks.issues().stream().anyMatch(issue -> issue.message().contains("masquée")), checks.issues()::toString);
    }

    @Test
    void leDiagnosticEtLesEvaluationsRestentEnQuestionsAChoix() {
        Diagnostic diagnostic = new Diagnostic("Diagnostic", "Situer.", List.of(
                new Question("d1", "fill", "Complétez.", "au-cafe", null, List.of(),
                        fill("[[1]]", new Blank("1", List.of("weil"), null, null)))));
        VersionDocument.Part part = new VersionDocument.Part("lecture", "lecture", "closed", "Lecture", "", List.of(
                typed("p1", "order", order(List.of(List.of("a", "b"))))), List.of(), List.of());
        VersionDocument.Assessment midterm = new VersionDocument.Assessment("midterm", "Bilan", "", List.of(part));
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, diagnostic, List.of(complete()), List.of(midterm)));
        var checks = VersionDocument.check(SETTINGS, diagnostic, List.of(complete()), List.of(midterm));
        List<String> paths = checks.issues().stream().map(VersionDocument.Issue::path).toList();
        assertTrue(paths.contains("diagnostic.questions[0].type"), paths::toString);
        assertTrue(paths.contains("assessments[0].parts[0].questions[0].type"), paths::toString);
    }

    @Test
    void uneMissionExigeSaConsigneSesPartiesEtSaListe() {
        Activity bare = new Activity("mission", "mission", "Mission", 20, List.of("expression-orale"), null, List.of(), List.of(),
                new Mission(null, null, List.of()));
        Activity half = new Activity("mission-2", "mission", "Mission 2", 20, List.of("expression-orale"),
                new Lesson("Mission", "Situation.", null), List.of(), List.of(),
                new Mission(new Oral(" ", null), null, List.of("Un seul point.")));
        var checks = VersionDocument.check(SETTINGS, null, List.of(new Module("m", "M", "Objectif.", List.of(), List.of(bare, half))));
        List<String> paths = checks.issues().stream().map(VersionDocument.Issue::path).toList();
        for (String expected : List.of("modules[0].activities[0].lesson", "modules[0].activities[0].mission",
                "modules[0].activities[1].mission.oral.prompt", "modules[0].activities[1].mission.checklist")) {
            assertTrue(paths.contains(expected), "Manque signalé : " + expected + " dans " + paths);
        }
        Mission defaults = new Mission(new Oral(" Parlez. ", null), new Written("Écrivez.", null, null), List.of(" a ", "b"))
                .normalized();
        assertEquals(new Mission(new Oral("Parlez.", 120), new Written("Écrivez.", 1500, 0), List.of("a", "b")), defaults);
    }

    @Test
    void laStructureDUneMissionEstBornee() {
        Mission valid = new Mission(new Oral("Parlez.", 120), new Written("Écrivez.", 1500, 25), List.of("a", "b"));
        for (Activity activity : List.of(
                new Activity("x", "lesson", "L", 5, List.of(), null, List.of(), List.of(), valid),
                new Activity("x", "mission", "M", 5, List.of(), null, List.of(question("q1", true, false)), List.of(), valid),
                new Activity("x", "mission", "M", 5, List.of(), null, List.of(), List.of(),
                        new Mission(new Oral("Parlez.", 10), null, List.of("a", "b"))),
                new Activity("x", "mission", "M", 5, List.of(), null, List.of(), List.of(),
                        new Mission(new Oral("Parlez.", 301), null, List.of("a", "b"))),
                new Activity("x", "mission", "M", 5, List.of(), null, List.of(), List.of(),
                        new Mission(null, new Written("Écrivez.", 3001, 25), List.of("a", "b"))),
                new Activity("x", "mission", "M", 5, List.of(), null, List.of(), List.of(),
                        new Mission(null, new Written("Écrivez.", 1500, 401), List.of("a", "b"))),
                new Activity("x", "mission", "M", 5, List.of(), null, List.of(), List.of(),
                        new Mission(null, new Written("Écrivez.", 1500, 25), java.util.Collections.nCopies(7, "point"))),
                new Activity("x", "mission", "M", 5, List.of(), null, List.of(), List.of(),
                        new Mission(null, new Written("Écrivez.", 1500, 25), List.of("x".repeat(161), "b"))))) {
            Module module = new Module("m", "M", "O", List.of(), List.of(activity));
            assertEquals(400, assertThrows(WebApplicationException.class,
                    () -> VersionDocument.checkStructure(SETTINGS, null, List.of(module))).getResponse().getStatus());
        }
        Module ok = new Module("m", "M", "O", List.of(), List.of(new Activity("x", "mission", "M", 5, List.of(), null,
                List.of(), List.of(), valid)));
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(ok)));
        // Bornes élargies pour les niveaux B : 300 s, 3 000 caractères et 400 mots acceptés.
        Mission longest = new Mission(new Oral("Sprechen Sie.", 300), new Written("Schreiben Sie.", 3000, 400), List.of("a", "b"));
        Module wide = new Module("m", "M", "O", List.of(), List.of(new Activity("x", "mission", "M", 5, List.of(), null,
                List.of(), List.of(), longest)));
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(wide)));
    }

    private static final List<Criterion> GRID_B1 = List.of(
            new Criterion("aufgabe", "Tâche : tous les points sont traités", 5),
            new Criterion("kohaerenz", "Cohérence : texte organisé, connecteurs variés", 5),
            new Criterion("wortschatz", "Vocabulaire : précis et assez varié", 5),
            new Criterion("strukturen", "Structures : verbe à la bonne place", 5));

    private static Module missionModule(Mission mission) {
        return new Module("m", "Module", "Objectif.", List.of(), List.of(new Activity("b1-wohnen-schreiben", "mission",
                "Mission : écrire à la régie", 25, List.of("expression-ecrite"),
                new Lesson("Mission", "Schreiben Sie an die Hausverwaltung. [fr] Écrivez à la régie.", null), List.of(),
                List.of(), mission)));
    }

    @Test
    void laGrilleDUneMissionEstFacultativeEtBornée() {
        Written written = new Written("Schreiben Sie eine E-Mail. [fr] Écrivez un courriel.", 1500, 100);
        List<String> checklist = List.of("Ich nenne das Problem.", "Ich schlage eine Lösung vor.");
        Mission graded = new Mission(null, written, checklist, GRID_B1);
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(missionModule(graded))));
        assertTrue(VersionDocument.check(SETTINGS, null, List.of(missionModule(graded))).publishable());
        assertEquals(List.of(), new Mission(null, written, checklist, null).criteria(), "sans grille : []");
        assertTrue(VersionDocument.check(SETTINGS, null, List.of(missionModule(new Mission(null, written, checklist))))
                .publishable(), "une mission A1/A2 sans grille reste publiable");

        Criterion fifth = new Criterion("aussprache", "Prononciation", 4);
        Criterion sixth = new Criterion("interaktion", "Interaction", 4);
        Criterion seventh = new Criterion("extra", "Critère de trop", 1);
        List<List<Criterion>> refused = List.of(
                List.of(GRID_B1.get(0), GRID_B1.get(1), GRID_B1.get(2), GRID_B1.get(3), fifth, sixth, seventh),
                List.of(GRID_B1.get(0), new Criterion("aufgabe", "Doublon", 5)),
                List.of(new Criterion("aufgabe", "Tâche", 0)),
                List.of(new Criterion("aufgabe", "Tâche", 21)),
                List.of(new Criterion("Aufgabe", "Tâche", 5)),
                List.of(new Criterion("a".repeat(41), "Tâche", 5)),
                List.of(new Criterion("aufgabe", "x".repeat(201), 5)),
                java.util.Arrays.asList(GRID_B1.get(0), null));
        for (List<Criterion> criteria : refused) {
            Module module = missionModule(new Mission(null, written, checklist, criteria));
            assertEquals(400, assertThrows(WebApplicationException.class,
                    () -> VersionDocument.checkStructure(SETTINGS, null, List.of(module))).getResponse().getStatus(),
                    () -> "grille refusée : " + criteria);
        }
        List<Criterion> six = List.of(GRID_B1.get(0), GRID_B1.get(1), GRID_B1.get(2), GRID_B1.get(3), fifth, sixth);
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null,
                List.of(missionModule(new Mission(null, written, checklist, six)))), "six critères au plus");

        Mission blank = new Mission(null, written, checklist, List.of(GRID_B1.get(0), new Criterion("kohaerenz", " Ko ", 5)));
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(missionModule(blank))),
                "un brouillon peut garder un critère à rédiger");
        List<String> paths = VersionDocument.check(SETTINGS, null, List.of(missionModule(blank))).issues().stream()
                .map(VersionDocument.Issue::path).toList();
        assertEquals(List.of("modules[0].activities[0].mission.criteria[1].label"), paths);

        Mission padded = new Mission(null, written, checklist, List.of(new Criterion("aufgabe", "  Tâche : tout est traité  ", 5)))
                .normalized();
        assertEquals(List.of(new Criterion("aufgabe", "Tâche : tout est traité", 5)), padded.criteria());
    }

    @Test
    void laGrilleSeLitStrictementEtSonAbsenceVautUneGrilleVide() throws Exception {
        String a2 = """
                {"oral": null, "written": {"prompt": "Écrivez.", "maxChars": 1500, "minWords": 25},
                 "checklist": ["Je salue.", "Je propose une date."]}
                """;
        Mission old = STRICT.readValue(a2, Mission.class);
        assertEquals(List.of(), old.criteria(), "mission A1/A2 stockée sans grille");
        JsonNode served = STRICT.valueToTree(old);
        assertTrue(served.path("criteria").isArray() && served.path("criteria").isEmpty(), "servie avec criteria = []");

        String b1 = a2.replace("\"checklist\"",
                "\"criteria\": [{\"id\": \"aufgabe\", \"label\": \"Aufgabe [fr] Tâche\", \"maxPoints\": 5}], \"checklist\"");
        Mission graded = STRICT.readValue(b1, Mission.class);
        assertEquals(List.of(new Criterion("aufgabe", "Aufgabe [fr] Tâche", 5)), graded.criteria());
        String unknown = b1.replace("\"maxPoints\": 5", "\"maxPoints\": 5, \"weight\": 2");
        assertThrows(Exception.class, () -> STRICT.readValue(unknown, Mission.class), "champ inconnu refusé");
    }

    @Test
    void leVocabulaireEstControle() {
        VocabularyEntry badArticle = new VocabularyEntry("kopf", "Kopf", "le", null, "noun", "la tête", null, null, null);
        VocabularyEntry badSegment = new VocabularyEntry("kopf", "Kopf", "der", null, "noun", "la tête", null, null,
                new VocabularyAudio("a1-lexique", 1, 2.0, 1.0));
        VocabularyEntry badNature = new VocabularyEntry("kopf", "Kopf", "der", null, "nom", "la tête", null, null, null);
        VocabularyEntry longEnglish = new VocabularyEntry("kopf", "Kopf", "der", null, "noun", "la tête", null, null, null,
                "the head ".repeat(20));
        assertDoesNotThrow(() -> VersionDocument.checkStructure(SETTINGS, null, List.of(new Module("m", "M", "O", List.of(), List.of(),
                List.of(new VocabularyEntry("kopf", "Kopf", "der", null, "noun", "la tête", null, null, null, "the head"))))),
                "traduction anglaise (EVO-070)");
        for (VocabularyEntry entry : List.of(badArticle, badSegment, badNature, longEnglish)) {
            Module module = new Module("m", "M", "O", List.of(), List.of(), List.of(entry));
            assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(SETTINGS, null, List.of(module)));
        }
        VocabularyEntry duplicate = new VocabularyEntry("kopf", "Kopf", "der", null, "noun", "la tête", null, null, null);
        Module twice = new Module("m", "M", "O", List.of(), List.of(), List.of(duplicate, duplicate));
        assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(SETTINGS, null, List.of(twice)));

        VocabularyEntry noArticle = new VocabularyEntry("kopf", "Kopf", null, null, "noun", "la tête", null, null, null);
        VocabularyEntry untranslated = new VocabularyEntry("gehen", "gehen", null, null, "verb", " ", null, null, null);
        Module module = new Module("m", "M", "Objectif.", List.of(), complete().activities(), List.of(noArticle, untranslated));
        List<String> paths = VersionDocument.check(SETTINGS, null, List.of(module)).issues().stream()
                .map(VersionDocument.Issue::path).toList();
        assertEquals(List.of("modules[0].vocabulary[0].article", "modules[0].vocabulary[1]"), paths);
    }

    // ----- Genres de version (EVO-045) : cours, banque d'entraînement, modèles de certification -----

    private static List<String> issuePaths(VersionDocument.Checks checks) {
        return checks.issues().stream().map(VersionDocument.Issue::path).toList();
    }

    private static int structureStatus(String kind, List<Module> modules) {
        return assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(kind, PracticeBanks.SETTINGS,
                null, modules, List.of())).getResponse().getStatus();
    }

    @Test
    void leGenreEstUnCoursParDefautEtSeContrôle() {
        assertEquals("course", VersionDocument.kind(null));
        assertEquals("practice", VersionDocument.kind("practice"));
        assertEquals("certification", VersionDocument.kind("certification"));
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.kind("Practice")).getResponse().getStatus());
        assertEquals("exam", VersionDocument.kind("exam"), "banque d’examens de passage (EVO-017)");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.kind("Exam")).getResponse().getStatus());
        VersionDocument old = new VersionDocument(null, "a1", "A1", "A1", 4, "draft", null, null, SETTINGS, null,
                List.of(complete()), List.of());
        assertEquals("course", old.kind(), "un document sans genre est un cours");
    }

    @Test
    void unCoursNeChangePasEtNePorteAucuneMetadonneeDEntrainement() {
        List<Module> course = List.of(complete(), v4());
        assertEquals(VersionDocument.check(SETTINGS, null, course), VersionDocument.check("course", SETTINGS, null, course, List.of()),
                "les contrôles d'un cours sont inchangés");
        assertDoesNotThrow(() -> VersionDocument.checkStructure("course", SETTINGS, null, course, List.of()));
        assertEquals(400, structureStatus("course", PracticeBanks.practice("a1")), "un cours ne porte pas de type d'exercices");
        Module taggedActivity = new Module("m", "M", "O", List.of(), List.of(PracticeBanks.series("s", 6,
                PracticeBanks.tagged(1, "gram:perfekt"))));
        assertEquals(400, structureStatus("course", List.of(taggedActivity)), "ni d'étiquettes d'entraînement");
    }

    @Test
    void uneBanqueEtUnModeleCompletsSontPubliables() {
        assertDoesNotThrow(() -> VersionDocument.checkStructure("practice", PracticeBanks.SETTINGS, null,
                PracticeBanks.practice("a1"), List.of()));
        var practice = VersionDocument.check("practice", PracticeBanks.SETTINGS, null, PracticeBanks.practice("a1"), List.of());
        assertTrue(practice.publishable(), () -> practice.issues().toString());
        assertDoesNotThrow(() -> VersionDocument.checkStructure("certification", PracticeBanks.SETTINGS, null,
                PracticeBanks.certification("a1"), List.of()));
        var certification = VersionDocument.check("certification", PracticeBanks.SETTINGS, null,
                PracticeBanks.certification("a1"), List.of());
        assertTrue(certification.publishable(), () -> certification.issues().toString());
    }

    @Test
    void uneBanqueSignaleChaqueManque() {
        Module noSkill = new Module("a1-x-voc", "Vocabulaire", "Objectif.", List.of(), List.of(
                PracticeBanks.series("a1-x-voc-01", 5, null),
                PracticeBanks.series("a1-x-voc-02", 13, PracticeBanks.tagged(2, "thema:wohnen")),
                new Activity("a1-x-voc-lecon", "lesson", "Leçon", 5, List.of(), new Lesson("Leçon", "Texte.", null), List.of(),
                        List.of(), null, PracticeBanks.tagged(1, "thema:wohnen"))));
        Activity ungraded = new Activity("a1-x-ecrit-01", "mission", "Courriel", 15, List.of("expression-ecrite"),
                new Lesson("Courriel", "Situation.", null), List.of(), List.of(),
                new Mission(null, new Written("Écrivez.", 1500, 30), List.of("Je salue.", "Je conclus.")),
                PracticeBanks.tagged(1, "thema:freizeit"));
        Module duplicate = new Module("a1-x-ecrit", "Production écrite", "Objectif.", List.of(), List.of(ungraded), List.of(),
                new VersionDocument.ModulePractice("grammaire", null, null, null));
        List<Module> modules = List.of(noSkill, PracticeBanks.practice("a1").get(0), duplicate);
        Diagnostic diagnostic = new Diagnostic("Diagnostic", "Situer.", List.of(question("d1", true, false)));
        var checks = VersionDocument.check("practice", PracticeBanks.SETTINGS, diagnostic, modules,
                List.of(new VersionDocument.Assessment("midterm", "Bilan", "", List.of())));
        assertFalse(checks.publishable());
        List<String> paths = issuePaths(checks);
        for (String expected : List.of("diagnostic", "assessments", "modules[0].practice.skill",
                "modules[0].activities[0].questions", "modules[0].activities[0].practice.tags",
                "modules[0].activities[0].practice.difficulty", "modules[0].activities[1].questions",
                "modules[0].activities[2].kind", "modules[2].practice.skill", "modules[2].activities[0].mission.criteria")) {
            assertTrue(paths.contains(expected), "Manque signalé : " + expected + " dans " + paths);
        }
        assertTrue(checks.issues().stream().anyMatch(issue -> issue.message().contains("6 à 12 questions")
                && issue.message().contains("en a 5")), checks.issues()::toString);
        assertTrue(checks.issues().stream().anyMatch(issue -> issue.message().contains("Deux modules de la banque")));
    }

    @Test
    void unModeleDeCertificationSignaleSesEpreuvesIncompletes() {
        Module model = PracticeBanks.certification("a1").get(0);
        List<VersionDocument.PracticeSection> sections = List.of(
                new VersionDocument.PracticeSection("lesen", "Lesen", 120, 6, 90, ""),
                new VersionDocument.PracticeSection("hoeren", "Hören", 20, 5, null, "Repérez les mots-clés."),
                new VersionDocument.PracticeSection("schreiben", "", 20, null, null, "Traitez chaque point."));
        List<Activity> parts = List.of(
                model.activities().get(0),
                PracticeBanks.series("a1-c1-lesen-3", 5, PracticeBanks.part("lesen", 3, 5)),
                PracticeBanks.series("a1-c1-hoeren-1", 5, PracticeBanks.part("hoeren", 1, 5)),
                PracticeBanks.production("a1-c1-schreiben-1", false, new VersionDocument.ActivityPractice(List.of(), null,
                        "schreiben", null, null)),
                PracticeBanks.series("a1-c1-sprechen-1", 5, PracticeBanks.part("sprechen", 1, 5)));
        Module incomplete = new Module(model.id(), model.title(), model.objective(), List.of(), parts, List.of(),
                new VersionDocument.ModulePractice("certification", null, 90, sections));
        var checks = VersionDocument.check("certification", PracticeBanks.SETTINGS, null, List.of(incomplete), List.of());
        List<String> paths = issuePaths(checks);
        for (String expected : List.of("modules[0].practice.model", "modules[0].practice.passPercent",
                "modules[0].practice.sections", "modules[0].practice.sections[0].minutes",
                "modules[0].practice.sections[0].passPercent", "modules[0].practice.sections[0].strategies",
                "modules[0].practice.sections[0]", "modules[0].practice.sections[0].maxPoints",
                "modules[0].practice.sections[2].label", "modules[0].practice.sections[2].maxPoints",
                "modules[0].activities[3].practice.teil", "modules[0].activities[3].practice.maxPoints",
                "modules[0].activities[4].practice.section", "modules[0].practice.sections[2]")) {
            assertTrue(paths.contains(expected), "Manque signalé : " + expected + " dans " + paths);
        }
        assertTrue(checks.issues().stream().anyMatch(issue -> issue.message().contains("ajoutez sprechen")), checks.issues()::toString);
        assertTrue(checks.issues().stream().anyMatch(issue -> issue.message().contains("sans trou")), checks.issues()::toString);
        assertTrue(checks.issues().stream().anyMatch(issue -> issue.message().contains("compte 6 points, ses parties 10")),
                checks.issues()::toString);
    }

    @Test
    void laStructureBorneLesMetadonneesDEntrainement() {
        Module practice = PracticeBanks.practice("a1").get(0);
        Module withSections = new Module(practice.id(), practice.title(), practice.objective(), List.of(), practice.activities(),
                List.of(), new VersionDocument.ModulePractice("grammaire", 1, 60, List.of()));
        Module unknownSkill = new Module(practice.id(), practice.title(), practice.objective(), List.of(), practice.activities(),
                List.of(), new VersionDocument.ModulePractice("dictee", null, null, null));
        Module badTag = new Module("m", "M", "O", List.of(), List.of(PracticeBanks.series("s", 6, PracticeBanks.tagged(1, "Thema:Wohnen"))),
                List.of(), new VersionDocument.ModulePractice("grammaire", null, null, null));
        Module hardest = new Module("m", "M", "O", List.of(), List.of(PracticeBanks.series("s", 6, PracticeBanks.tagged(4, "gram:x"))),
                List.of(), new VersionDocument.ModulePractice("grammaire", null, null, null));
        Module sevenTags = new Module("m", "M", "O", List.of(), List.of(PracticeBanks.series("s", 6, PracticeBanks.tagged(1,
                "gram:a", "gram:b", "gram:c", "gram:d", "gram:e", "gram:f", "gram:g"))), List.of(),
                new VersionDocument.ModulePractice("grammaire", null, null, null));
        Module sectionInPractice = new Module("m", "M", "O", List.of(), List.of(PracticeBanks.series("s", 6,
                PracticeBanks.part("lesen", 1, 5))), List.of(), new VersionDocument.ModulePractice("grammaire", null, null, null));
        for (Module module : List.of(withSections, unknownSkill, badTag, hardest, sevenTags, sectionInPractice)) {
            assertEquals(400, structureStatus("practice", List.of(module)), module.toString());
        }
        Module model = PracticeBanks.certification("a1").get(0);
        Module grammarModel = new Module(model.id(), model.title(), model.objective(), List.of(), model.activities(), List.of(),
                new VersionDocument.ModulePractice("grammaire", 1, 60, model.practice().sections()));
        Module twice = new Module(model.id(), model.title(), model.objective(), List.of(), model.activities(), List.of(),
                new VersionDocument.ModulePractice("certification", 1, 60, List.of(model.practice().sections().get(0),
                        model.practice().sections().get(0))));
        Module unknownSection = new Module(model.id(), model.title(), model.objective(), List.of(), List.of(
                PracticeBanks.series("a1-c1-x-1", 5, PracticeBanks.part("muendlich", 1, 5))), List.of(), model.practice());
        for (Module module : List.of(grammarModel, twice, unknownSection)) {
            assertEquals(400, structureStatus("certification", List.of(module)), module.toString());
        }
        Module draft = new Module("m", "", "", List.of(), List.of(PracticeBanks.series("s", 2, null)), List.of(),
                new VersionDocument.ModulePractice(null, null, null, null));
        assertDoesNotThrow(() -> VersionDocument.checkStructure("practice", PracticeBanks.SETTINGS, null, List.of(draft), List.of()),
                "un brouillon de banque peut rester incomplet");
    }

    @Test
    void lesMetadonneesSeLisentStrictementEtGardentLaFormeDuPlan() throws Exception {
        String module = """
                {"id": "b1-x-gram", "title": "Grammatik", "objective": "Les notions du B1.", "prerequisites": [],
                 "vocabulary": [], "practice": {"skill": "grammaire"},
                 "activities": [{"id": "b1-x-gram-07", "kind": "exercise", "title": "Nebensätze", "estimatedMinutes": 8,
                   "competences": ["lecture"], "lesson": null, "placements": [], "mission": null,
                   "practice": {"tags": ["gram:nebensatz", "thema:arbeit"], "difficulty": 2},
                   "questions": []}]}
                """;
        Module read = STRICT.readValue(module, Module.class);
        assertEquals("grammaire", read.practice().skill());
        assertEquals(List.of("gram:nebensatz", "thema:arbeit"), read.activities().get(0).practice().tags());
        JsonNode written = STRICT.valueToTree(read);
        assertEquals("{\"skill\":\"grammaire\"}", written.path("practice").toString(), "forme du plan : {skill}");
        assertEquals("{\"tags\":[\"gram:nebensatz\",\"thema:arbeit\"],\"difficulty\":2}",
                written.path("activities").get(0).path("practice").toString(), "forme du plan : {tags, difficulty}");
        assertTrue(STRICT.valueToTree(complete()).path("practice").isNull(), "un module de cours garde practice = null");
        assertThrows(Exception.class, () -> STRICT.readValue(module.replace("\"skill\": \"grammaire\"",
                "\"skill\": \"grammaire\", \"level\": \"B1\""), Module.class), "champ inconnu refusé");

        JsonNode model = STRICT.valueToTree(PracticeBanks.certification("b1").get(0).practice());
        assertEquals(List.of("skill", "model", "passPercent", "sections"), iterable(model.fieldNames()));
        assertEquals(List.of("section", "label", "minutes", "maxPoints", "strategies"),
                iterable(model.path("sections").get(0).fieldNames()), "seuil d'épreuve absent : celui du modèle");
        assertEquals(60, model.path("sections").get(3).path("passPercent").asInt());

        AuthoringResource.DraftContent content = STRICT.readValue("""
                {"settings": {"expectedCompetences": ["lecture"], "successCriteria": "S’entraîner.", "passPercent": 60,
                              "reviewMinutes": 0, "midtermMinutes": 0, "finalMinutes": 0},
                 "diagnostic": null, "modules": [], "assessments": [], "kind": "practice"}
                """, AuthoringResource.DraftContent.class);
        assertEquals("practice", content.kind(), "un document importé peut annoncer son genre");
        assertEquals("certification", STRICT.readValue("{\"fromVersionId\": null, \"kind\": \"certification\"}",
                AuthoringResource.DraftRequest.class).kind());
        assertNull(STRICT.readValue("{\"fromVersionId\": null}", AuthoringResource.DraftRequest.class).kind());
    }

    @Test
    void lesLeconsDUneBanqueOntLeurProprePrefixe() {
        assertEquals("b1-v3-", AuthoringStore.lessonPrefix("b1", "course", 3));
        assertEquals("b1-x1-", AuthoringStore.lessonPrefix("b1", "practice", 1));
        assertEquals("b1-c2-", AuthoringStore.lessonPrefix("b1", "certification", 2));
    }

    private static List<String> iterable(java.util.Iterator<String> names) {
        List<String> list = new java.util.ArrayList<>();
        names.forEachRemaining(list::add);
        return list;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Banque d'examens de passage (EVO-017)

    private static final List<VersionDocument.ExamVariant> EXAMS = ExamBanks.bank(1, 2, 3);

    private static VersionDocument.Checks examChecks(List<VersionDocument.ExamVariant> variants) {
        return VersionDocument.check(VersionDocument.EXAM, VersionDocument.EXAM_SETTINGS, null, List.of(), List.of(), variants);
    }

    /** Sujet 2 de la banque d'essai dont la partie d'index donné est remplacée. */
    private static List<VersionDocument.ExamVariant> withPart(int index, VersionDocument.ExamPart part) {
        VersionDocument.ExamVariant two = EXAMS.get(1);
        List<VersionDocument.ExamPart> parts = new java.util.ArrayList<>(two.parts());
        parts.set(index, part);
        return List.of(EXAMS.get(0), new VersionDocument.ExamVariant(two.number(), two.title(), two.description(),
                two.sections(), parts), EXAMS.get(2));
    }

    private static String issues(VersionDocument.Checks checks) {
        return checks.issues().stream().map(VersionDocument.Issue::message).toList().toString();
    }

    @Test
    void uneBanqueDExamensCompleteSePublieSansModuleNiActivite() {
        assertDoesNotThrow(() -> VersionDocument.checkStructure(VersionDocument.EXAM, null, null, List.of(), List.of(), EXAMS));
        VersionDocument.Checks checks = examChecks(EXAMS);
        assertTrue(checks.publishable(), issues(checks));
        int structure = assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(VersionDocument.EXAM,
                null, null, List.of(complete()), List.of(), EXAMS)).getResponse().getStatus();
        assertEquals(400, structure, "ni module ni activité dans une banque d’examens");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(VersionDocument.EXAM,
                null, new Diagnostic("D", "", List.of()), List.of(), List.of(), EXAMS)).getResponse().getStatus());
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(VersionDocument.COURSE,
                SETTINGS, null, List.of(complete()), List.of(), EXAMS)).getResponse().getStatus(),
                "un cours ne porte pas de sujets d’examen");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(VersionDocument.EXAM,
                null, null, List.of(), List.of(), ExamBanks.bank(1, 1, 2))).getResponse().getStatus(), "numéros distincts");
    }

    @Test
    void uneBanqueDExamensCompteTroisSujetsDeStructureIdentique() {
        VersionDocument.Checks two = examChecks(ExamBanks.bank(1, 2));
        assertFalse(two.publishable());
        assertTrue(issues(two).contains("au moins 3 sujets"), issues(two));

        VersionDocument.ExamPart lesen = EXAMS.get(1).parts().get(0);
        VersionDocument.Checks shorter = examChecks(withPart(0, new VersionDocument.ExamPart(lesen.id(), "lesen", 1, 2,
                "lecture", "closed", lesen.title(), lesen.instructions(), PracticeBanks.questions(2), List.of(), List.of())));
        assertFalse(shorter.publishable());
        assertTrue(issues(shorter).contains("n’a pas la même structure que le sujet 1"), issues(shorter));
    }

    @Test
    void unSujetDExamenSeControleCommeUneEpreuveDeCertification() {
        VersionDocument.ExamVariant one = EXAMS.get(0);
        VersionDocument.Checks notice = examChecks(List.of(new VersionDocument.ExamVariant(1, one.title(), "Quatre épreuves.",
                one.sections(), one.parts()), EXAMS.get(1), EXAMS.get(2)));
        assertTrue(issues(notice).contains("n’est affilié à aucun organisme certificateur"), issues(notice));

        VersionDocument.ExamPart hoeren = EXAMS.get(1).parts().get(2);
        Placement shown = new Placement(hoeren.placements().get(0).assetId(), 1, "audio", null, null, "on_demand", false,
                null, null);
        VersionDocument.Checks transcript = examChecks(withPart(2, new VersionDocument.ExamPart(hoeren.id(), "hoeren", 1, 3,
                "ecoute", "closed", hoeren.title(), hoeren.instructions(), hoeren.questions(), List.of(), List.of(shown))));
        assertTrue(issues(transcript).contains("reste masquée"), issues(transcript));
        VersionDocument.Checks silent = examChecks(withPart(2, new VersionDocument.ExamPart(hoeren.id(), "hoeren", 1, 3,
                "ecoute", "closed", hoeren.title(), hoeren.instructions(), hoeren.questions(), List.of(), List.of())));
        assertTrue(issues(silent).contains("Associez l’enregistrement"), issues(silent));

        VersionDocument.ExamPart schreiben = EXAMS.get(1).parts().get(3);
        VersionDocument.Checks grid = examChecks(withPart(3, new VersionDocument.ExamPart(schreiben.id(), "schreiben", 1, 20,
                "expression-ecrite", "written", schreiben.title(), schreiben.instructions(), List.of(),
                List.of(new Criterion("aufgabe", "Tâche", 5), new Criterion("sprache", "Langue", 10)), List.of())));
        assertTrue(issues(grid).contains("La grille de la partie"), issues(grid));

        VersionDocument.ExamPart lesen = EXAMS.get(1).parts().get(1);
        VersionDocument.Checks teil = examChecks(withPart(1, new VersionDocument.ExamPart(lesen.id(), "lesen", 3, 2,
                "lecture", "closed", lesen.title(), lesen.instructions(), lesen.questions(), List.of(), List.of())));
        assertTrue(issues(teil).contains("sans trou ni doublon"), issues(teil));

        VersionDocument.Checks points = examChecks(withPart(1, new VersionDocument.ExamPart(lesen.id(), "lesen", 2, 3,
                "lecture", "closed", lesen.title(), lesen.instructions(), lesen.questions(), List.of(), List.of())));
        assertTrue(issues(points).contains("un point par question"), issues(points));
        assertTrue(issues(points).contains("compte 5 points, ses parties 6"), issues(points));

        Question typed = new Question("q1", "order", "Ordnen Sie.", null, null, List.of(), null);
        VersionDocument.Checks choice = examChecks(withPart(1, new VersionDocument.ExamPart(lesen.id(), "lesen", 2, 2,
                "lecture", "closed", lesen.title(), lesen.instructions(), List.of(typed, PracticeBanks.choice("q2")), List.of(),
                List.of())));
        assertTrue(issues(choice).contains("que des questions à choix"), issues(choice));
    }

    @Test
    void lImportDUneBanqueDExamensSeLitEnLectureStricte() throws Exception {
        String body = STRICT.writeValueAsString(java.util.Map.of("kind", "exam", "settings", VersionDocument.EXAM_SETTINGS,
                "modules", List.of(), "assessments", List.of(), "variants", EXAMS));
        JsonNode tree = STRICT.readTree(body);
        ((com.fasterxml.jackson.databind.node.ObjectNode) tree).putNull("diagnostic");
        AuthoringResource.DraftContent content = STRICT.treeToValue(tree, AuthoringResource.DraftContent.class);
        assertEquals("exam", content.kind());
        assertEquals(3, content.variants().size());
        assertEquals(EXAMS, content.variants(), "aller-retour JSON sans perte");
        assertEquals("hoeren", content.variants().get(0).parts().get(2).section());

        VersionDocument document = new VersionDocument(null, "a1", "A1", "A1", 1, "draft", VersionDocument.EXAM, null, null,
                VersionDocument.EXAM_SETTINGS, null, List.of(), List.of(), EXAMS);
        assertEquals(List.of(new MediaRef("exam-s1-hoeren", 1), new MediaRef("exam-s2-hoeren", 1),
                new MediaRef("exam-s3-hoeren", 1)), document.mediaRefs(), "les sons des sujets sont publiés avec la banque");
        assertEquals(3, STRICT.valueToTree(document).path("variants").size());
        assertEquals(0, STRICT.valueToTree(new VersionDocument(null, "a1", "A1", "A1", 4, "draft", null, null, SETTINGS,
                null, List.of(complete()), List.of())).path("variants").size(), "un cours n’a aucun sujet");
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Banque d'examens blancs (EVO-018, EVO-020)

    private static final List<VersionDocument.ExamVariant> MOCKS = MockBanks.bank(1, 2);

    private static VersionDocument.Checks mockChecks(List<VersionDocument.ExamVariant> variants) {
        return VersionDocument.check(VersionDocument.MOCK, VersionDocument.EXAM_SETTINGS, null, List.of(), List.of(), variants);
    }

    private static VersionDocument.ExamVariant withFormat(VersionDocument.ExamVariant variant, VersionDocument.MockFormat format) {
        return new VersionDocument.ExamVariant(variant.number(), variant.title(), variant.description(), variant.sections(),
                variant.parts(), format);
    }

    private static VersionDocument.MockFormat format(String mention, List<String> order, VersionDocument.FormatScoring scoring,
                                                     VersionDocument.FormatOral oral) {
        VersionDocument.MockFormat base = MockBanks.format();
        return new VersionDocument.MockFormat(base.family(), base.id(), base.label(), base.summary(), base.prepares(), order,
                base.skills(), scoring, oral, mention);
    }

    @Test
    void uneBanqueDExamensBlancsAuFormatSePublieSansModuleNiActivite() {
        assertDoesNotThrow(() -> VersionDocument.checkStructure(VersionDocument.MOCK, null, null, List.of(), List.of(), MOCKS));
        VersionDocument.Checks checks = mockChecks(MOCKS);
        assertTrue(checks.publishable(), issues(checks));
        assertTrue(mockChecks(MockBanks.bank(1)).publishable(), "un sujet suffit");
        assertFalse(mockChecks(List.of()).publishable(), "au moins un sujet");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(VersionDocument.MOCK,
                null, null, List.of(complete()), List.of(), MOCKS)).getResponse().getStatus(), "ni module ni activité");
        assertEquals("mock", VersionDocument.kind("mock"));
    }

    @Test
    void unSujetDePassageNePorteNiFormatNiCompetenceNiBanqueDeMots() {
        int format = assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(VersionDocument.EXAM, null,
                null, List.of(), List.of(), List.of(MockBanks.variant(1)))).getResponse().getStatus();
        assertEquals(400, format);
        VersionDocument.ExamVariant mock = MockBanks.variant(1);
        VersionDocument.ExamVariant withoutFormat = new VersionDocument.ExamVariant(1, mock.title(), mock.description(),
                mock.sections(), mock.parts());
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(VersionDocument.EXAM,
                null, null, List.of(), List.of(), List.of(withoutFormat))).getResponse().getStatus(), "skill sur un sujet de passage");
        // Non-régression du passage : un sujet sans format ni compétence s'écrit sans les nouveaux champs (sujets publiés
        // inchangés à la relecture, aucune différence vue par le contrôle des numéros publiés).
        JsonNode passage = STRICT.valueToTree(EXAMS.get(0));
        assertFalse(passage.has("format"));
        assertFalse(passage.path("parts").get(0).has("skill"));
        assertFalse(passage.path("parts").get(0).has("sharedOptions"));
        assertTrue(examChecks(EXAMS).publishable(), "banque de passage inchangée");
    }

    @Test
    void leFormatDUnSujetBlancSeControleALaPublication() {
        VersionDocument.ExamVariant one = MOCKS.get(0);
        VersionDocument.MockFormat base = MockBanks.format();
        String noMention = issues(mockChecks(List.of(withFormat(one, format("Sujet LinguaKarl.", base.order(), base.scoring(),
                base.oral())))));
        assertTrue(noMention.contains("Sujet original LinguaKarl"), noMention);
        String order = issues(mockChecks(List.of(withFormat(one, format(base.mention(), List.of("lesen", "hoeren", "sprechen",
                "schreiben"), base.scoring(), base.oral())))));
        assertTrue(order.contains("Sprechen est la dernière épreuve"), order);
        String missing = issues(mockChecks(List.of(withFormat(one, format(base.mention(), List.of("lesen", "hoeren",
                "schreiben"), base.scoring(), base.oral())))));
        assertTrue(missing.contains("reprend exactement les épreuves"), missing);
        String blocks = issues(mockChecks(List.of(withFormat(one, format(base.mention(), base.order(),
                new VersionDocument.FormatScoring("blocks", null, List.of(new VersionDocument.FormatBlock("written", "Écrit",
                        List.of("lesen", "hoeren"), 60)), null), base.oral())))));
        assertTrue(blocks.contains("couvrent chaque épreuve une fois"), blocks);
        String global = issues(mockChecks(List.of(withFormat(one, format(base.mention(), base.order(),
                new VersionDocument.FormatScoring("global", 95, null, null), base.oral())))));
        assertTrue(global.contains("entre 50 et 80"), global);
        String bands = issues(mockChecks(List.of(withFormat(one, format(base.mention(), base.order(),
                new VersionDocument.FormatScoring("bands", null, null, List.of()), base.oral())))));
        assertTrue(bands.contains("bandes d’estimation"), bands);
        String preparation = issues(mockChecks(List.of(withFormat(one, format(base.mention(), base.order(), base.scoring(),
                new VersionDocument.FormatOral("pair", 15))))));
        assertTrue(preparation.contains("plus courte"), preparation);
        String oral = issues(mockChecks(List.of(withFormat(one, format(base.mention(), base.order(), base.scoring(), null)))));
        assertTrue(oral.contains("Décrivez l’oral"), oral);
        String noFormat = issues(mockChecks(List.of(withFormat(one, null))));
        assertTrue(noFormat.contains("Décrivez le format du sujet 1"), noFormat);
    }

    @Test
    void chaquePartieCompteDansUneCompetenceDeSonEpreuve() {
        VersionDocument.ExamVariant one = MOCKS.get(0);
        List<VersionDocument.ExamPart> parts = new java.util.ArrayList<>(one.parts());
        VersionDocument.ExamPart hoeren = parts.get(2);
        parts.set(2, new VersionDocument.ExamPart(hoeren.id(), hoeren.section(), hoeren.teil(), hoeren.maxPoints(),
                hoeren.competence(), hoeren.mode(), hoeren.title(), hoeren.instructions(), hoeren.questions(), hoeren.criteria(),
                hoeren.placements(), "lesen", null));
        String skill = issues(mockChecks(List.of(new VersionDocument.ExamVariant(1, one.title(), one.description(),
                one.sections(), parts, one.format()))));
        assertTrue(skill.contains("à une compétence notée de son épreuve"), skill);
        assertTrue(skill.contains("ne compte pour la compétence « hoeren »"), skill);
    }

    @Test
    void laBanqueDeMotsPartageeReprendLesMotsDansChaqueQuestion() {
        VersionDocument.ExamVariant one = MOCKS.get(0);
        VersionDocument.ExamPart bank = one.parts().get(1);
        Question foreign = new Question("q2", "choice", "Lücke q2", null, null,
                List.of(new Option("a", "weil", true), new Option("z", "trotzdem", false)), null);
        List<VersionDocument.ExamPart> parts = new java.util.ArrayList<>(one.parts());
        parts.set(1, new VersionDocument.ExamPart(bank.id(), bank.section(), bank.teil(), bank.maxPoints(), bank.competence(),
                bank.mode(), bank.title(), bank.instructions(), List.of(MockBanks.gap("q1", "a"), foreign), bank.criteria(),
                bank.placements(), bank.skill(), bank.sharedOptions()));
        String words = issues(mockChecks(List.of(new VersionDocument.ExamVariant(1, one.title(), one.description(),
                one.sections(), parts, one.format()))));
        assertTrue(words.contains("ne propose que des mots de la banque"), words);

        List<VersionDocument.SharedOption> many = new java.util.ArrayList<>();
        for (int index = 0; index < 16; index++) many.add(new VersionDocument.SharedOption("w" + index, "Wort " + index));
        parts.set(1, new VersionDocument.ExamPart(bank.id(), bank.section(), bank.teil(), bank.maxPoints(), bank.competence(),
                bank.mode(), bank.title(), bank.instructions(), bank.questions(), bank.criteria(), bank.placements(),
                bank.skill(), many));
        List<VersionDocument.ExamVariant> tooMany = List.of(new VersionDocument.ExamVariant(1, one.title(), one.description(),
                one.sections(), parts, one.format()));
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.checkStructure(VersionDocument.MOCK,
                null, null, List.of(), List.of(), tooMany)).getResponse().getStatus(), "15 mots au plus");
    }

    @Test
    void deuxSujetsDuMemeFormatOntLaMemeStructure() {
        VersionDocument.ExamVariant two = MOCKS.get(1);
        List<VersionDocument.ExamPart> parts = new java.util.ArrayList<>(two.parts());
        VersionDocument.ExamPart bank = parts.get(1);
        parts.set(1, new VersionDocument.ExamPart(bank.id(), bank.section(), bank.teil(), bank.maxPoints(), bank.competence(),
                bank.mode(), bank.title(), bank.instructions(), bank.questions(), bank.criteria(), bank.placements(),
                "lesen", null));
        VersionDocument.MockFormat base = MockBanks.format();
        List<VersionDocument.FormatSkill> skills = base.skills().stream().filter(skill -> !"sprachbausteine".equals(skill.id()))
                .toList();
        VersionDocument.MockFormat other = new VersionDocument.MockFormat(base.family(), base.id(), base.label(), base.summary(),
                base.prepares(), base.order(), skills, base.scoring(), base.oral(), base.mention());
        String shape = issues(mockChecks(List.of(MOCKS.get(0), new VersionDocument.ExamVariant(2, two.title(),
                two.description(), two.sections(), parts, other))));
        assertTrue(shape.contains("décrit le format « telc-b1 » autrement"), shape);
        String structure = issues(mockChecks(List.of(MOCKS.get(0), new VersionDocument.ExamVariant(2, two.title(),
                two.description(), two.sections(), parts, base))));
        assertTrue(structure.contains("n’a pas la même structure que le sujet 1"), structure);
    }

    @Test
    void leFormatDUnSujetBlancSeRelitSansPerte() throws Exception {
        String body = STRICT.writeValueAsString(MOCKS);
        List<VersionDocument.ExamVariant> read = STRICT.readValue(body,
                new com.fasterxml.jackson.core.type.TypeReference<List<VersionDocument.ExamVariant>>() {});
        assertEquals(MOCKS, read, "aller-retour JSON sans perte");
        JsonNode format = STRICT.readTree(body).get(0).path("format");
        assertEquals("blocks", format.path("scoring").path("rule").asText());
        assertFalse(format.path("scoring").has("bands"));
        JsonNode bands = STRICT.valueToTree(new VersionDocument.FormatScoring("bands", null, null,
                List.of(new VersionDocument.FormatBand(70, "proche de TDN 4"))));
        assertEquals(70, bands.path("bands").get(0).path("from").asInt(), "forme du contrat : {from, label}");
        assertTrue(VersionDocument.formatBytes(MockBanks.format()) < VersionDocument.MAX_FORMAT_BYTES);
        VersionDocument.MockFormat huge = new VersionDocument.MockFormat("telc", "telc-b1", "x".repeat(121), null,
                List.of("telc"), List.of(), List.of(), null, null, MockBanks.MENTION);
        assertEquals(400, assertThrows(WebApplicationException.class, () -> VersionDocument.checkFormatStructure(huge, 1))
                .getResponse().getStatus());
    }

    /** Sujet de type telc A1 (livraison C2) : Hören, Lesen avec Schreiben noté à part, Sprechen ; pas d'épreuve Schreiben. */
    private static VersionDocument.ExamVariant telcA1(int number, int writingTeil) {
        String tag = "a1-m" + number;
        VersionDocument.Placement audio = new VersionDocument.Placement(tag + "-hoeren", 1, "audio", null, null, "hidden",
                false, null, null);
        String mention = "Sujet original LinguaKarl au format de type telc Deutsch A1. LinguaKarl n’est affilié à aucun"
                + " organisme certificateur.";
        VersionDocument.MockFormat format = new VersionDocument.MockFormat("telc", "telc-a1",
                "Format de type Start Deutsch 1 / telc Deutsch A1", null, List.of("telc"), List.of("hoeren", "lesen", "sprechen"),
                List.of(new VersionDocument.FormatSkill("hoeren", "Hören", "hoeren"),
                        new VersionDocument.FormatSkill("lesen", "Lesen", "lesen"),
                        new VersionDocument.FormatSkill("schreiben", "Schreiben", "lesen"),
                        new VersionDocument.FormatSkill("sprechen", "Sprechen", "sprechen")),
                new VersionDocument.FormatScoring("blocks", null, List.of(
                        new VersionDocument.FormatBlock("written", "Épreuve écrite", List.of("hoeren", "lesen"), 60),
                        new VersionDocument.FormatBlock("oral", "Épreuve orale", List.of("sprechen"), 60)), null),
                new VersionDocument.FormatOral("group", 0), mention);
        return new VersionDocument.ExamVariant(number, "Examen blanc A1 · sujet " + number, "Sujet original LinguaKarl. "
                + ExamBanks.NOTICE, List.of(
                        new VersionDocument.PracticeSection("hoeren", "Hören", 20, 3, 60, null),
                        new VersionDocument.PracticeSection("lesen", "Lesen und Schreiben", 45, 23, 60, null),
                        new VersionDocument.PracticeSection("sprechen", "Sprechen", 15, 20, 60, null)), List.of(
                        new VersionDocument.ExamPart(tag + "-hoeren-1", "hoeren", 1, 3, "ecoute", "closed", "Hören Teil 1",
                                "Écoutez.", PracticeBanks.questions(3), List.of(), List.of(audio), "hoeren", null),
                        new VersionDocument.ExamPart(tag + "-lesen-1", "lesen", 1, 3, "lecture", "closed", "Lesen Teil 1",
                                "Lisez.", PracticeBanks.questions(3), List.of(), List.of(), "lesen", null),
                        new VersionDocument.ExamPart(tag + "-schreiben-1", "lesen", writingTeil, 20, "expression-ecrite",
                                "written", "Schreiben Teil 1", "Remplissez le formulaire.", List.of(), PracticeBanks.grid(),
                                List.of(), "schreiben", null),
                        new VersionDocument.ExamPart(tag + "-sprechen-1", "sprechen", 1, 20, "expression-orale", "oral",
                                "Sprechen Teil 1", "Présentez-vous au groupe.", List.of(), PracticeBanks.grid(), List.of(),
                                "sprechen", null)),
                format);
    }

    @Test
    void unSujetBlancDeTroisEpreuvesNumeroteSesPartiesParCompetence() {
        VersionDocument.Checks checks = mockChecks(List.of(telcA1(1, 1), telcA1(2, 1)));
        assertTrue(checks.publishable(), issues(checks));
        String gap = issues(mockChecks(List.of(telcA1(1, 2))));
        assertTrue(gap.contains("(compétence « schreiben ») sont numérotées de 1 à 1"), gap);
        // Le passage garde sa numérotation par épreuve : deux parties « Teil 1 » dans Lesen restent refusées.
        VersionDocument.ExamVariant passage = EXAMS.get(0);
        List<VersionDocument.ExamPart> parts = new java.util.ArrayList<>(passage.parts());
        VersionDocument.ExamPart second = parts.get(1);
        assertEquals("lesen", second.section());
        parts.set(1, new VersionDocument.ExamPart(second.id(), second.section(), 1, second.maxPoints(), second.competence(),
                second.mode(), second.title(), second.instructions(), second.questions(), second.criteria(),
                second.placements(), null, null));
        String duplicate = issues(examChecks(List.of(new VersionDocument.ExamVariant(passage.number(), passage.title(),
                passage.description(), passage.sections(), parts))));
        assertTrue(duplicate.contains("sans trou ni doublon"), duplicate);
    }

    @Test
    void laPreparationDeLOralEstCompriseDansSprechen() {
        VersionDocument.ExamVariant one = MOCKS.get(0);
        VersionDocument.MockFormat base = MockBanks.format();
        List<VersionDocument.PracticeSection> sections = one.sections().stream().map(section -> "sprechen".equals(section.section())
                ? new VersionDocument.PracticeSection("sprechen", section.label(), 35, section.maxPoints(), section.passPercent(),
                        section.strategies()) : section).toList();
        VersionDocument.ExamVariant telcB1 = new VersionDocument.ExamVariant(1, one.title(), one.description(), sections,
                one.parts(), format(base.mention(), base.order(), base.scoring(), new VersionDocument.FormatOral("pair", 20)));
        VersionDocument.Checks checks = mockChecks(List.of(telcB1));
        assertTrue(checks.publishable(), "telc B1 : 35 minutes dont 20 de préparation · " + issues(checks));
    }
}
