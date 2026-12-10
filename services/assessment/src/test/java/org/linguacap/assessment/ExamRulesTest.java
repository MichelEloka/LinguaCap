package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ExamRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static JsonNode json(String text) {
        try {
            return JSON.readTree(text.replace('\'', '"'));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private static final JsonNode EXAM = json("""
            {'kind':'final','parts':[
              {'id':'lecture','competence':'lecture','mode':'closed','title':'Lecture','questions':[
                {'id':'q1','options':[{'id':'a','correct':true},{'id':'b','correct':false}]},
                {'id':'q2','options':[{'id':'a','correct':false},{'id':'b','correct':true}]}]},
              {'id':'ecrit','competence':'expression-ecrite','mode':'written','title':'Écrire','criteria':[
                {'id':'clarte','label':'Clarté','maxPoints':5},{'id':'langue','label':'Langue','maxPoints':5}]},
              {'id':'oral','competence':'expression-orale','mode':'oral','title':'Parler','criteria':[
                {'id':'aisance','label':'Aisance','maxPoints':10}]}]}
            """);

    @Test
    void lElèveNeReçoitPasLeCorrigé() {
        JsonNode visible = ExamRules.withoutAnswers(EXAM);
        assertFalse(visible.toString().contains("correct"));
        assertTrue(EXAM.toString().contains("correct"), "La définition figée garde son corrigé");
        assertTrue(ExamRules.needsGrading(EXAM));
    }

    @Test
    void niExplicationNiRetourNiCléTypéeNeSontServisÀLÉlève() {
        JsonNode exam = json("""
                {'kind':'midterm','parts':[{'id':'lecture','competence':'lecture','mode':'closed','title':'Lecture','questions':[
                  {'id':'q1','type':'choice','prompt':'Warum kommt Jonas nicht?','explanation':'Il dit : « weil ich krank bin ».',
                   'spec':{'accept':['krank']},'feedback':'Relisez la deuxième phrase.',
                   'options':[{'id':'a','label':'Er ist krank.','correct':true,'feedback':'Oui : weil ich krank bin.'},
                              {'id':'b','label':'Er hat keine Zeit.','correct':false,'feedback':'Non, il ne parle pas de temps.'}]},
                  {'id':'q2','type':'fill','prompt':'Complétez.','text':'Ich warte [[1]] den Bus.',
                   'blanks':[{'id':'1','accept':['auf'],'size':4}],'accept':['auf'],'answers':[['auf']],'pairs':{'l1':'r1'}}]}]}
                """);
        String visible = ExamRules.withoutAnswers(exam).toString();
        for (String leak : List.of("correct", "explanation", "spec", "feedback", "accept", "answers", "pairs",
                "weil ich krank bin", "Relisez")) {
            assertFalse(visible.contains(leak), "fuite de corrigé : " + leak + " dans " + visible);
        }
        assertTrue(visible.contains("Er ist krank.") && visible.contains("Ich warte [[1]] den Bus."), "l'énoncé reste");
        assertTrue(visible.contains("\"size\":4"), "la taille du trou reste");
        assertTrue(exam.toString().contains("explanation"), "la définition figée garde ses explications");
    }

    @Test
    void laProgressionNAccepteQueLesChoixDeLEvaluation() {
        ExamRules.checkProgress(EXAM, json("{'lecture':{'q1':'a'}}"), json("{'ecrit':'Ich möchte…'}"));
        assertThrows(WebApplicationException.class, () -> ExamRules.checkProgress(EXAM, json("{'lecture':{'q1':'z'}}"), null));
        assertThrows(WebApplicationException.class, () -> ExamRules.checkProgress(EXAM, json("{'ecrit':{'q1':'a'}}"), null));
        assertThrows(WebApplicationException.class, () -> ExamRules.checkProgress(EXAM, null, json("{'oral':'texte'}")));
    }

    @Test
    void laRemiseExigeLesProductions() {
        assertEquals(2, ExamRules.missing(EXAM, json("{}"), json("{}")).size());
        assertEquals(List.of(), ExamRules.missing(EXAM, json("{'ecrit':'Hallo'}"), json("{'oral':'7c9e'}")));
    }

    @Test
    void lesQuestionsFerméesSontCorrigéesEtLaGrilleBornée() {
        Map<String, ExamRules.Score> closed = ExamRules.closedScores(EXAM, json("{'lecture':{'q1':'a','q2':'a'}}"));
        assertEquals(new ExamRules.Score(1, 2), closed.get("lecture"));
        Map<String, ExamRules.Score> graded = ExamRules.gradedScores(EXAM,
                json("{'ecrit':{'points':{'clarte':4,'langue':3}},'oral':{'points':{'aisance':7}}}"));
        assertEquals(new ExamRules.Score(7, 10), graded.get("ecrit"));
        assertThrows(WebApplicationException.class, () -> ExamRules.gradedScores(EXAM,
                json("{'ecrit':{'points':{'clarte':6,'langue':3}},'oral':{'points':{'aisance':7}}}")));
        assertThrows(WebApplicationException.class, () -> ExamRules.gradedScores(EXAM, json("{'ecrit':{'points':{'clarte':4,'langue':3}}}")));
        assertThrows(WebApplicationException.class, () -> ExamRules.gradedScores(EXAM,
                json("{'ecrit':{'points':{'clarte':4,'langue':3,'autre':1}},'oral':{'points':{'aisance':7}}}")));
    }

    @Test
    void laDécisionRegardeLeScoreGlobalEtChaqueCompétence() {
        Map<String, ExamRules.Score> parts = new LinkedHashMap<>();
        parts.put("lecture", new ExamRules.Score(2, 2));
        parts.put("ecrit", new ExamRules.Score(7, 10));
        parts.put("oral", new ExamRules.Score(6, 10));
        ExamRules.Result passed = ExamRules.result(EXAM, parts, 60, "final");
        assertEquals("validated", passed.decision());
        assertEquals(68, passed.percent());
        assertEquals(List.of(), passed.weakCompetences());

        parts.put("oral", new ExamRules.Score(2, 10));
        ExamRules.Result weak = ExamRules.result(EXAM, parts, 50, "final");
        assertEquals("to_consolidate", weak.decision(), "Une compétence sous la moitié du seuil empêche la validation");
        assertEquals(List.of("expression-orale"), weak.weakCompetences());
        assertEquals("completed", ExamRules.result(EXAM, parts, 50, "midterm").decision());
    }

    @Test
    void lesActivitésÀRevoirSuiventLesCompétencesFaibles() {
        JsonNode track = json("""
                {'modules':[{'id':'cafe','title':'Au café','activities':[
                  {'id':'lecon','title':'Leçon','competences':['ecoute']},
                  {'id':'oral','title':'Commander','competences':['expression-orale']}]}]}
                """);
        JsonNode review = ExamRules.review(JSON, track, List.of("expression-orale"));
        assertEquals(1, review.size());
        assertEquals("oral", review.get(0).path("activityId").asText());
        assertEquals(0, ExamRules.review(JSON, track, List.of()).size());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Examen de passage (EVO-017) : épreuves chronométrées, réouverture, décision par épreuve

    private static final java.time.OffsetDateTime T0 = java.time.OffsetDateTime.parse("2026-12-10T09:00:00Z");

    private static final JsonNode PASSAGE = json("""
            {'kind':'final','number':2,'key':'b1-2','label':'Sujet B','title':'Examen de passage B1','passPercent':60,
             'sections':[{'section':'lesen','label':'Lesen','minutes':25,'maxPoints':2,'passPercent':60},
                         {'section':'hoeren','label':'Hören','minutes':20,'maxPoints':2,'passPercent':60},
                         {'section':'schreiben','label':'Schreiben','minutes':20,'maxPoints':20,'passPercent':60},
                         {'section':'sprechen','label':'Sprechen','minutes':15,'maxPoints':20,'passPercent':60}],
             'parts':[
              {'id':'lesen-1','section':'lesen','teil':1,'maxPoints':2,'competence':'lecture','mode':'closed','title':'Lesen Teil 1',
               'questions':[{'id':'q1','options':[{'id':'a','correct':true},{'id':'b','correct':false}]},
                            {'id':'q2','options':[{'id':'a','correct':false},{'id':'b','correct':true}]}]},
              {'id':'hoeren-1','section':'hoeren','teil':1,'maxPoints':2,'competence':'ecoute','mode':'closed','title':'Hören Teil 1',
               'questions':[{'id':'q1','options':[{'id':'a','correct':true},{'id':'b','correct':false}]},
                            {'id':'q2','options':[{'id':'a','correct':true},{'id':'b','correct':false}]}],
               'placements':[{'assetId':'son-1','assetVersion':1,'usage':'audio','transcriptVisibility':'hidden'},
                             {'assetId':'son-1','assetVersion':1,'usage':'audio','transcriptVisibility':'hidden'}]},
              {'id':'schreiben-1','section':'schreiben','teil':1,'maxPoints':20,'competence':'expression-ecrite','mode':'written',
               'title':'Schreiben','criteria':[{'id':'aufgabe','label':'Tâche','maxPoints':10},{'id':'sprache','label':'Langue','maxPoints':10}]},
              {'id':'sprechen-1','section':'sprechen','teil':1,'maxPoints':20,'competence':'expression-orale','mode':'oral',
               'title':'Sprechen','criteria':[{'id':'aisance','label':'Aisance','maxPoints':20}]}]}
            """);

    private static com.fasterxml.jackson.databind.node.ArrayNode sections() {
        return ExamRules.initialSections(JSON, PASSAGE, T0);
    }

    private static String status(JsonNode sections, String section) {
        for (JsonNode state : sections) {
            if (section.equals(state.path("section").asText())) return state.path("status").asText();
        }
        throw new AssertionError(section);
    }

    private static JsonNode state(JsonNode sections, String section) {
        for (JsonNode state : sections) {
            if (section.equals(state.path("section").asText())) return state;
        }
        throw new AssertionError(section);
    }

    private static int conflict(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    private static String message(Runnable action) {
        return String.valueOf(assertThrows(WebApplicationException.class, action::run).getResponse().getEntity());
    }

    @Test
    void lesEpreuvesEcritesSEnchainentEtSprechenSePasseDansLesSeptJours() {
        var sections = sections();
        assertEquals(List.of("ready", "locked", "locked", "locked"),
                List.of(status(sections, "lesen"), status(sections, "hoeren"), status(sections, "schreiben"), status(sections, "sprechen")));
        assertEquals(T0.plusDays(7).toString(), state(sections, "lesen").path("startBy").asText(), "Lesen à commencer dans les 7 jours");
        assertEquals(409, conflict(() -> ExamRules.start(sections, "hoeren", T0)), "épreuve verrouillée");

        ExamRules.start(sections, "lesen", T0);
        assertEquals("running", status(sections, "lesen"));
        assertEquals(T0.plusMinutes(25).toString(), state(sections, "lesen").path("deadline").asText(), "échéance stricte");
        assertEquals(409, conflict(() -> ExamRules.start(sections, "lesen", T0.plusMinutes(1))), "déjà commencée");
        assertTrue(ExamRules.submit(sections, "lesen", T0.plusMinutes(20)));
        assertFalse(ExamRules.submit(sections, "lesen", T0.plusMinutes(21)), "remettre deux fois ne change rien");
        assertTrue(ExamRules.refresh(sections, T0.plusMinutes(20)));
        assertEquals("ready", status(sections, "hoeren"));
        assertEquals(T0.plusMinutes(30).toString(), state(sections, "hoeren").path("startBy").asText(), "10 minutes de pause");

        // Hören n'est pas commencée à la fin de la pause : son chronomètre part seul (d'une traite), puis elle se ferme.
        assertTrue(ExamRules.refresh(sections, T0.plusMinutes(31)));
        assertEquals("running", status(sections, "hoeren"));
        assertEquals(T0.plusMinutes(50).toString(), state(sections, "hoeren").path("deadline").asText());
        assertFalse(ExamRules.refresh(sections, T0.plusMinutes(50).plusSeconds(30)), "60 s de grâce après l'échéance");
        assertTrue(ExamRules.refresh(sections, T0.plusMinutes(52)));
        assertEquals("done", status(sections, "hoeren"));
        assertEquals(T0.plusMinutes(50).toString(), state(sections, "hoeren").path("submittedAt").asText());
        assertEquals(T0.plusMinutes(60).toString(), state(sections, "schreiben").path("startBy").asText());

        ExamRules.start(sections, "schreiben", T0.plusMinutes(55));
        ExamRules.submit(sections, "schreiben", T0.plusMinutes(70));
        ExamRules.refresh(sections, T0.plusMinutes(70));
        assertEquals("ready", status(sections, "sprechen"));
        assertEquals(T0.plusMinutes(70).plusDays(7).toString(), state(sections, "sprechen").path("startBy").asText(),
                "Sprechen dans les 7 jours (Q13)");
        assertFalse(ExamRules.complete(sections));

        java.time.OffsetDateTime oral = T0.plusDays(2);
        ExamRules.start(sections, "sprechen", oral);
        assertEquals(oral.plusMinutes(15).toString(), state(sections, "sprechen").path("deadline").asText());
        ExamRules.submit(sections, "sprechen", oral.plusMinutes(12));
        assertTrue(ExamRules.complete(sections), "la tentative se remet à la fermeture de Sprechen");
        assertEquals(oral.plusMinutes(12), ExamRules.lastClose(sections));
        assertEquals(T0, ExamRules.firstStart(sections));
    }

    @Test
    void sprechenNonCommenceeDansLesSeptJoursSeFermeSansReponse() {
        var sections = sections();
        ExamRules.start(sections, "lesen", T0);
        ExamRules.submit(sections, "lesen", T0.plusMinutes(10));
        ExamRules.refresh(sections, T0.plusMinutes(10));
        ExamRules.start(sections, "hoeren", T0.plusMinutes(12));
        ExamRules.submit(sections, "hoeren", T0.plusMinutes(30));
        ExamRules.refresh(sections, T0.plusMinutes(30));
        ExamRules.start(sections, "schreiben", T0.plusMinutes(31));
        ExamRules.submit(sections, "schreiben", T0.plusMinutes(50));
        ExamRules.refresh(sections, T0.plusMinutes(50));
        assertFalse(ExamRules.refresh(sections, T0.plusMinutes(50).plusDays(7)));
        assertTrue(ExamRules.refresh(sections, T0.plusMinutes(51).plusDays(7)));
        assertEquals("done", status(sections, "sprechen"));
        assertTrue(state(sections, "sprechen").path("startedAt").isNull(), "jamais commencée : 0 point");
        assertTrue(ExamRules.complete(sections), "la tentative se remet seule à l'échéance de Sprechen");
    }

    @Test
    void unSujetOuvertSansEpreuveCommenceeExpireApresSeptJours() {
        var sections = sections();
        assertFalse(ExamRules.expiredUnstarted(sections, T0.plusDays(6)));
        assertTrue(ExamRules.expiredUnstarted(sections, T0.plusDays(8)), "nouveau tirage à la prochaine ouverture");
        assertFalse(ExamRules.refresh(sections, T0.plusDays(8)), "Lesen ne commence jamais seule");
        assertTrue(message(() -> ExamRules.start(sections, "lesen", T0.plusDays(8))).contains("rouvrez l’examen"));
        assertEquals(null, ExamRules.firstStart(sections), "le sujet n'est pas passé");
        ExamRules.start(sections, "lesen", T0.plusDays(1));
        assertFalse(ExamRules.expiredUnstarted(sections, T0.plusDays(8)), "une épreuve commencée use le sujet");
    }

    @Test
    void uneReponseApresLEcheanceEstRefusee() {
        var sections = sections();
        ExamRules.start(sections, "lesen", T0);
        JsonNode answer = json("{'lesen-1':{'q1':'a'}}");
        ExamRules.checkPassageProgress(PASSAGE, sections, json("{}"), json("{}"), answer, null, T0.plusMinutes(24));
        ExamRules.checkPassageProgress(PASSAGE, sections, json("{}"), json("{}"), answer, null,
                T0.plusMinutes(25).plusSeconds(50));
        assertTrue(message(() -> ExamRules.checkPassageProgress(PASSAGE, sections, json("{}"), json("{}"), answer, null,
                T0.plusMinutes(26).plusSeconds(10))).contains(ExamRules.TIME_OVER));
        ExamRules.refresh(sections, T0.plusMinutes(27));
        assertEquals("done", status(sections, "lesen"));
        assertEquals(409, conflict(() -> ExamRules.checkPassageProgress(PASSAGE, sections, json("{}"), json("{}"), answer,
                null, T0.plusMinutes(27))), "épreuve fermée : 409");
    }

    @Test
    void unePartieDUneAutreEpreuveEstRefusee() {
        var sections = sections();
        ExamRules.start(sections, "lesen", T0);
        assertTrue(message(() -> ExamRules.checkPassageProgress(PASSAGE, sections, json("{}"), json("{}"),
                json("{'hoeren-1':{'q1':'a'}}"), null, T0.plusMinutes(1))).contains(ExamRules.OTHER_SECTION));
        assertEquals(409, conflict(() -> ExamRules.checkPassageProgress(PASSAGE, sections, json("{}"), json("{}"), null,
                json("{'schreiben-1':'Hallo'}"), T0.plusMinutes(1))), "texte d'une épreuve pas encore ouverte");

        ExamRules.submit(sections, "lesen", T0.plusMinutes(10));
        ExamRules.refresh(sections, T0.plusMinutes(10));
        ExamRules.start(sections, "hoeren", T0.plusMinutes(11));
        JsonNode stored = json("{'lesen-1':{'q1':'a'}}");
        ExamRules.checkPassageProgress(PASSAGE, sections, stored, json("{}"),
                json("{'lesen-1':{'q1':'a'},'hoeren-1':{'q1':'b'}}"), null, T0.plusMinutes(12));
        assertTrue(message(() -> ExamRules.checkPassageProgress(PASSAGE, sections, stored, json("{}"),
                json("{'lesen-1':{'q1':'b'}}"), null, T0.plusMinutes(12))).contains(ExamRules.TIME_OVER),
                "une partie d'une épreuve remise ne change plus");
        assertEquals(400, conflict(() -> ExamRules.checkPassageProgress(PASSAGE, sections, stored, json("{}"),
                json("{'hoeren-1':{'q1':'z'}}"), null, T0.plusMinutes(12))), "choix inconnu");

        assertEquals(409, conflict(() -> ExamRules.checkRecording(PASSAGE, sections, "sprechen-1", T0.plusMinutes(12))),
                "pas d'enregistrement hors de Sprechen");
    }

    @Test
    void lesDepotsOrauxRestentPermisCinqMinutesApresLEcheance() {
        var sections = sections();
        for (String section : List.of("lesen", "hoeren", "schreiben")) {
            ExamRules.refresh(sections, T0);
            ExamRules.start(sections, section, T0);
            ExamRules.submit(sections, section, T0);
        }
        ExamRules.refresh(sections, T0);
        ExamRules.start(sections, "sprechen", T0);
        ExamRules.checkRecording(PASSAGE, sections, "sprechen-1", T0.plusMinutes(19));
        assertFalse(ExamRules.refresh(sections, T0.plusMinutes(19)), "Sprechen reste ouverte pendant les 5 minutes de dépôt");
        assertEquals(409, conflict(() -> ExamRules.checkRecording(PASSAGE, sections, "sprechen-1", T0.plusMinutes(21))));
    }

    @Test
    void uneEpreuveSeRouvreUneFoisSurIncident() {
        var sections = sections();
        ExamRules.start(sections, "lesen", T0);
        assertEquals(409, conflict(() -> ExamRules.reopen(sections, "lesen", 10, "Coupure", T0.plusMinutes(1))),
                "seule une épreuve terminée se rouvre");
        ExamRules.submit(sections, "lesen", T0.plusMinutes(10));
        ExamRules.refresh(sections, T0.plusMinutes(10));
        assertEquals(400, conflict(() -> ExamRules.reopen(sections, "lesen", 31, "Coupure", T0.plusMinutes(11))));
        assertEquals(400, conflict(() -> ExamRules.reopen(sections, "lesen", 0, "Coupure", T0.plusMinutes(11))));
        assertEquals(400, conflict(() -> ExamRules.reopen(sections, "lesen", 10, "  ", T0.plusMinutes(11))));

        ExamRules.reopen(sections, "lesen", 10, "Coupure de courant", T0.plusMinutes(11));
        assertEquals("ready", status(sections, "lesen"));
        assertEquals("locked", status(sections, "hoeren"), "la suite attend la reprise");
        assertEquals(409, conflict(() -> ExamRules.reopen(sections, "lesen", 5, "Encore", T0.plusMinutes(12))));
        ExamRules.start(sections, "lesen", T0.plusMinutes(15));
        assertEquals(T0.plusMinutes(25).toString(), state(sections, "lesen").path("deadline").asText(), "+10 minutes accordées");
        assertEquals(T0.toString(), state(sections, "lesen").path("startedAt").asText(), "début d'origine gardé");
        ExamRules.checkPassageProgress(PASSAGE, sections, json("{}"), json("{}"), json("{'lesen-1':{'q2':'b'}}"), null,
                T0.plusMinutes(20));
        ExamRules.submit(sections, "lesen", T0.plusMinutes(22));
        ExamRules.refresh(sections, T0.plusMinutes(22));
        assertEquals("ready", status(sections, "hoeren"));
        assertEquals(T0.plusMinutes(32).toString(), state(sections, "hoeren").path("startBy").asText());
        assertEquals(409, conflict(() -> ExamRules.reopen(sections, "lesen", 5, "Encore", T0.plusMinutes(23))),
                "une fois par épreuve");

        ExamRules.start(sections, "hoeren", T0.plusMinutes(23));
        ExamRules.submit(sections, "hoeren", T0.plusMinutes(40));
        ExamRules.refresh(sections, T0.plusMinutes(40));
        ExamRules.start(sections, "schreiben", T0.plusMinutes(41));
        assertEquals(409, conflict(() -> ExamRules.reopen(sections, "hoeren", 5, "Son coupé", T0.plusMinutes(42))),
                "une épreuve suivante est commencée");
    }

    @Test
    void uneReouvertureNonRepriseRendLaMainALaSuite() {
        var sections = sections();
        ExamRules.start(sections, "lesen", T0);
        ExamRules.submit(sections, "lesen", T0.plusMinutes(10));
        ExamRules.refresh(sections, T0.plusMinutes(10));
        ExamRules.reopen(sections, "lesen", 10, "Coupure", T0.plusMinutes(11));
        assertTrue(ExamRules.refresh(sections, T0.plusMinutes(12).plusDays(7)));
        assertEquals("done", status(sections, "lesen"));
        assertEquals(T0.plusMinutes(10).toString(), state(sections, "lesen").path("submittedAt").asText(), "remise d'origine");
        assertEquals("ready", status(sections, "hoeren"), "Hören repart de l'échéance de la réouverture");
        assertEquals(T0.plusMinutes(21).plusDays(7).toString(), state(sections, "hoeren").path("startBy").asText());
    }

    @Test
    void laDecisionDUnExamenDePassageSePrendEpreuveParEpreuve() {
        Map<String, ExamRules.Score> raw = new LinkedHashMap<>(ExamRules.closedScores(PASSAGE,
                json("{'lesen-1':{'q1':'a','q2':'b'},'hoeren-1':{'q1':'a','q2':'a'}}")));
        raw.put("schreiben-1", new ExamRules.Score(18, 20));
        raw.put("sprechen-1", new ExamRules.Score(10, 20));
        ExamRules.Passage failed = ExamRules.passageResult(JSON, PASSAGE, sections(), raw);
        assertEquals(73, failed.result().percent(), "32 points sur 44 au total");
        assertEquals("to_consolidate", failed.result().decision(), "Sprechen à 50 % : l'examen n'est pas validé");
        assertEquals(List.of("expression-orale"), failed.result().weakCompetences());
        JsonNode scores = ExamRules.sectionScores(JSON, failed.sections());
        assertEquals(4, scores.size());
        assertTrue(scores.get(0).path("passed").asBoolean());
        assertEquals(50, scores.get(3).path("percent").asInt());
        assertFalse(scores.get(3).path("passed").asBoolean());
        assertEquals("sprechen-1", scores.get(3).path("parts").get(0).path("id").asText());

        raw.put("sprechen-1", new ExamRules.Score(12, 20));
        ExamRules.Passage passed = ExamRules.passageResult(JSON, PASSAGE, sections(), raw);
        assertEquals("validated", passed.result().decision(), "chaque épreuve atteint 60 %");
        assertTrue(passed.result().weakCompetences().isEmpty());

        raw.remove("schreiben-1");
        ExamRules.Passage missing = ExamRules.passageResult(JSON, PASSAGE, sections(), raw);
        assertEquals(0, ExamRules.sectionScores(JSON, missing.sections()).get(2).path("points").asInt(), "production absente : 0");
        assertEquals("to_consolidate", missing.result().decision());
        assertEquals(null, ExamRules.sectionScores(JSON, sections()), "aucun score avant la correction");
    }

    @Test
    void lesPointsDUneProductionSontRamenesAuBaremeDeLaPartie() {
        JsonNode definition = json("""
                {'parts':[{'id':'schreiben-1','section':'schreiben','teil':1,'maxPoints':10,'competence':'expression-ecrite',
                  'mode':'written','criteria':[{'id':'a','maxPoints':10},{'id':'b','maxPoints':10}]}],
                 'sections':[{'section':'schreiben','minutes':20,'maxPoints':10}]}
                """);
        ExamRules.Passage result = ExamRules.passageResult(JSON, definition, ExamRules.initialSections(JSON, definition, T0),
                Map.of("schreiben-1", new ExamRules.Score(15, 20)));
        assertEquals(8, ExamRules.sectionScores(JSON, result.sections()).get(0).path("points").asInt(), "15/20 → 7,5 → 8 sur 10");
        assertEquals("validated", result.result().decision());
    }

    @Test
    void lElevePasseUneEpreuveALaFoisSansCorrige() {
        var sections = sections();
        assertEquals(0, ExamRules.passageView(PASSAGE, sections).path("parts").size(), "aucune partie avant de commencer");
        ExamRules.start(sections, "lesen", T0);
        JsonNode lesen = ExamRules.passageView(PASSAGE, sections);
        assertEquals(1, lesen.path("parts").size());
        assertEquals("lesen-1", lesen.path("parts").get(0).path("id").asText());
        assertFalse(lesen.toString().contains("correct"), "jamais le corrigé");
        assertTrue(lesen.path("parts").get(0).path("maxPlays").isMissingNode());
        ExamRules.submit(sections, "lesen", T0.plusMinutes(5));
        ExamRules.refresh(sections, T0.plusMinutes(5));
        ExamRules.start(sections, "hoeren", T0.plusMinutes(6));
        JsonNode hoeren = ExamRules.passageView(PASSAGE, sections);
        assertEquals("hoeren-1", hoeren.path("parts").get(0).path("id").asText());
        assertEquals(2, hoeren.path("parts").get(0).path("maxPlays").asInt(), "deux écoutes par son");
        assertEquals(4, ExamRules.passageView(PASSAGE, sections).path("sections").size(), "les épreuves restent décrites");

        var incident = sections();
        ExamRules.start(incident, "lesen", T0);
        ExamRules.submit(incident, "lesen", T0.plusMinutes(5));
        ExamRules.reopen(incident, "lesen", 5, "Coupure", T0.plusMinutes(7));
        JsonNode owner = ExamRules.sectionStates(incident, true, false);
        assertTrue(owner.get(0).path("reopenReason").isMissingNode(), "le motif reste à l'équipe");
        assertEquals("Coupure", ExamRules.sectionStates(incident, false, false).get(0).path("reopenReason").asText());
        assertTrue(ExamRules.missingProduction(PASSAGE.path("parts").get(2), json("{'schreiben-1':'  '}"), json("{}")));
        assertFalse(ExamRules.missingProduction(PASSAGE.path("parts").get(3), json("{}"), json("{'sprechen-1':'p'}")));
    }

    // Non-régression du passage (EVO-018, §2.3) : les surcharges sans ordre ni délai gardent les valeurs du passage.

    @Test
    void lesGeneralisationsDesExamensBlancsLaissentLePassageInchange() {
        assertEquals(ExamRules.initialSections(JSON, PASSAGE, T0),
                ExamRules.initialSections(JSON, PASSAGE, T0, ExamRules.SECTIONS, ExamRules.WINDOW),
                "ordre Lesen, Hören, Schreiben, Sprechen et 7 jours pour commencer");
        var implicit = sections();
        var explicit = sections();
        java.time.OffsetDateTime[] steps = {T0, T0.plusMinutes(20), T0.plusMinutes(31), T0.plusMinutes(52),
                T0.plusMinutes(70), T0.plusMinutes(70).plusDays(7), T0.plusMinutes(71).plusDays(7)};
        ExamRules.start(implicit, "lesen", T0);
        ExamRules.start(explicit, "lesen", T0);
        ExamRules.submit(implicit, "lesen", T0.plusMinutes(20));
        ExamRules.submit(explicit, "lesen", T0.plusMinutes(20));
        for (java.time.OffsetDateTime step : steps) {
            assertEquals(ExamRules.refresh(implicit, step), ExamRules.refresh(explicit, step, ExamRules.WINDOW));
            assertEquals(implicit, explicit, "même état à " + step);
            if ("ready".equals(status(implicit, "schreiben"))) {
                ExamRules.start(implicit, "schreiben", step);
                ExamRules.start(explicit, "schreiben", step);
                ExamRules.submit(implicit, "schreiben", step.plusMinutes(5));
                ExamRules.submit(explicit, "schreiben", step.plusMinutes(5));
            }
        }
        assertEquals("done", status(implicit, "sprechen"), "Sprechen fermée après 7 jours, comme avant");
        assertTrue(ExamRules.complete(implicit));

        // Le délai et l'ordre donnés ne servent qu'aux examens blancs : 24 heures pour Sprechen, ordre du format.
        var mock = ExamRules.initialSections(JSON, PASSAGE, T0, List.of("hoeren", "lesen", "schreiben", "sprechen"),
                java.time.Duration.ofHours(24));
        assertEquals("hoeren", mock.get(0).path("section").asText());
        assertEquals("ready", mock.get(0).path("status").asText());
        assertEquals(T0.plusHours(24).toString(), mock.get(0).path("startBy").asText());
    }
}
