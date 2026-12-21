package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** Examens blancs (EVO-018, EVO-020) : conditions réelles, corrigé à la fin, règles des formats, banque de mots. */
class MockRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final OffsetDateTime T0 = OffsetDateTime.parse("2026-12-11T09:00:00Z");

    static JsonNode json(String text) {
        try {
            return JSON.readTree(text.replace('\'', '"'));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    /** Sujet au format de type telc Deutsch B1 : Lesen et Sprachbausteine (banque de mots), Hören, Schreiben, Sprechen. */
    static final JsonNode MOCK = json("""
            {'kind':'final','source':'mock','number':1,'key':'b1-m1','label':'Sujet 1','title':'Examen blanc B1','passPercent':60,
             'format':{'family':'telc','id':'telc-b1','label':'Format de type telc Deutsch B1','prepares':['telc'],
               'order':['lesen','hoeren','schreiben','sprechen'],
               'skills':[{'id':'lesen','label':'Leseverstehen','section':'lesen'},
                         {'id':'sprachbausteine','label':'Sprachbausteine','section':'lesen'},
                         {'id':'hoeren','label':'Hörverstehen','section':'hoeren'},
                         {'id':'schreiben','label':'Schriftlicher Ausdruck','section':'schreiben'},
                         {'id':'sprechen','label':'Mündlicher Ausdruck','section':'sprechen'}],
               'scoring':{'rule':'blocks','blocks':[
                 {'id':'written','label':'Épreuve écrite','sections':['lesen','hoeren','schreiben'],'passPercent':60},
                 {'id':'oral','label':'Épreuve orale','sections':['sprechen'],'passPercent':60}]},
               'oral':{'mode':'pair','preparationMinutes':5},
               'mention':'Sujet original LinguaKarl au format de type telc Deutsch B1.'},
             'sections':[{'section':'lesen','label':'Lesen','minutes':30,'maxPoints':4,'passPercent':60},
                         {'section':'hoeren','label':'Hören','minutes':20,'maxPoints':2,'passPercent':60},
                         {'section':'schreiben','label':'Schreiben','minutes':30,'maxPoints':10,'passPercent':60},
                         {'section':'sprechen','label':'Sprechen','minutes':15,'maxPoints':10,'passPercent':60}],
             'parts':[
              {'id':'lesen-1','section':'lesen','teil':1,'maxPoints':2,'competence':'lecture','mode':'closed','skill':'lesen',
               'title':'Leseverstehen','questions':[
                 {'id':'q1','type':'choice','prompt':'Wer kommt?','explanation':'Ligne 2.',
                  'options':[{'id':'a','label':'Anna','correct':true},{'id':'b','label':'Ben','correct':false}]},
                 {'id':'q2','type':'choice','prompt':'Wann?','explanation':'Ligne 4.',
                  'options':[{'id':'a','label':'Heute','correct':false},{'id':'b','label':'Morgen','correct':true}]}]},
              {'id':'lesen-2','section':'lesen','teil':1,'maxPoints':2,'competence':'lecture','mode':'closed',
               'skill':'sprachbausteine','title':'Sprachbausteine',
               'sharedOptions':[{'id':'a','label':'weil'},{'id':'b','label':'denn'},{'id':'c','label':'obwohl'}],
               'questions':[
                 {'id':'q1','type':'choice','prompt':'Lücke 1','explanation':'Subordonnée de cause.',
                  'options':[{'id':'a','label':'weil','correct':true},{'id':'b','label':'denn','correct':false},
                             {'id':'c','label':'obwohl','correct':false}]},
                 {'id':'q2','type':'choice','prompt':'Lücke 2','explanation':'Concession.',
                  'options':[{'id':'a','label':'weil','correct':false},{'id':'b','label':'denn','correct':false},
                             {'id':'c','label':'obwohl','correct':true}]}]},
              {'id':'hoeren-1','section':'hoeren','teil':1,'maxPoints':2,'competence':'ecoute','mode':'closed','skill':'hoeren',
               'title':'Hörverstehen','placements':[{'assetId':'son-1','assetVersion':1,'usage':'audio','transcriptVisibility':'hidden'}],
               'questions':[
                 {'id':'q1','type':'choice','prompt':'Wo?','options':[{'id':'a','label':'Bahnhof','correct':true},
                                                              {'id':'b','label':'Kino','correct':false}]},
                 {'id':'q2','type':'choice','prompt':'Wer?','options':[{'id':'a','label':'Ute','correct':true},
                                                               {'id':'b','label':'Max','correct':false}]}]},
              {'id':'schreiben-1','section':'schreiben','teil':1,'maxPoints':10,'competence':'expression-ecrite','mode':'written',
               'skill':'schreiben','title':'Brief','criteria':[{'id':'aufgabe','label':'Tâche','maxPoints':5},
                                                         {'id':'sprache','label':'Langue','maxPoints':5}]},
              {'id':'sprechen-1','section':'sprechen','teil':1,'maxPoints':10,'competence':'expression-orale','mode':'oral',
               'skill':'sprechen','title':'Gemeinsam planen','criteria':[{'id':'aisance','label':'Aisance','maxPoints':10}]}]}
            """);

    static final JsonNode ANSWERS = json("""
            {'lesen-1':{'q1':'a','q2':'b'},'lesen-2':{'q1':'a','q2':'a'},'hoeren-1':{'q1':'a','q2':'b'}}
            """);

    private static JsonNode withScoring(String scoring) {
        ObjectNode copy = MOCK.deepCopy();
        ((ObjectNode) copy.path("format")).set("scoring", json(scoring));
        return copy;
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

    /** Toutes les épreuves passées d'une traite, Sprechen à la suite. */
    static ArrayNode passed(JsonNode definition) {
        ArrayNode sections = MockRules.initialSections(JSON, definition, T0);
        OffsetDateTime at = T0;
        for (String section : MockRules.order(definition)) {
            MockRules.advance(sections, at, null);
            ExamRules.start(sections, section, at);
            at = at.plusMinutes(5);
            ExamRules.submit(sections, section, at);
            MockRules.advance(sections, at, null);
        }
        return sections;
    }

    /** Résultat complet : Schreiben 7/10 et Sprechen 5/10 notés sur leur grille. */
    private static JsonNode graded(JsonNode definition) {
        ObjectNode grading = MockRules.gradingParts(JSON, definition, json("{'schreiben-1':'Hallo'}"),
                json("{'sprechen-1':'p-1'}"), json("""
                        {'schreiben-1':{'points':{'aufgabe':4,'sprache':3},'comment':'Bien.'},
                         'sprechen-1':{'points':{'aisance':5},'comment':''}}
                        """));
        MockRules.Scoring scoring = MockRules.graded(definition, ANSWERS, grading);
        return MockRules.result(JSON, definition, passed(definition), scoring.parts(), scoring.pending());
    }

    @Test
    void lesEpreuvesSuiventLOrdreDuFormatEtSprechenSePasseDansLes24Heures() {
        ObjectNode telcA1 = MOCK.deepCopy();
        ((ObjectNode) telcA1.path("format")).set("order", json("['hoeren','lesen','schreiben','sprechen']"));
        ArrayNode sections = MockRules.initialSections(JSON, telcA1, T0);
        assertEquals("hoeren", sections.get(0).path("section").asText(), "ordre du format (Hören d'abord)");
        assertEquals("ready", status(sections, "hoeren"));
        assertEquals("locked", status(sections, "lesen"));
        assertEquals(T0.plusHours(24).toString(), state(sections, "hoeren").path("startBy").asText(), "24 heures pour commencer");
        assertEquals(5, state(sections, "sprechen").path("preparationMinutes").asInt(), "préparation de l'oral");
        assertEquals(0, state(sections, "hoeren").path("preparationMinutes").asInt());

        ArrayNode mock = MockRules.initialSections(JSON, MOCK, T0);
        ExamRules.start(mock, "lesen", T0);
        ExamRules.submit(mock, "lesen", T0.plusMinutes(20));
        MockRules.advance(mock, T0.plusMinutes(20), T0.plusHours(48));
        assertEquals(T0.plusMinutes(30).toString(), state(mock, "hoeren").path("startBy").asText(), "10 minutes de pause");
        assertTrue(MockRules.advance(mock, T0.plusMinutes(31), T0.plusHours(48)));
        assertEquals("running", status(mock, "hoeren"), "l'épreuve écrite suivante part seule");
        ExamRules.submit(mock, "hoeren", T0.plusMinutes(40));
        MockRules.advance(mock, T0.plusMinutes(40), T0.plusHours(48));
        ExamRules.start(mock, "schreiben", T0.plusMinutes(45));
        ExamRules.submit(mock, "schreiben", T0.plusMinutes(70));
        MockRules.advance(mock, T0.plusMinutes(70), T0.plusHours(48));
        assertEquals("ready", status(mock, "sprechen"));
        assertEquals(T0.plusMinutes(70).plusHours(24).toString(), state(mock, "sprechen").path("startBy").asText(),
                "Sprechen à la suite ou dans les 24 heures (le passage garde 7 jours)");
        assertFalse(MockRules.advance(mock, T0.plusMinutes(70).plusHours(24), T0.plusHours(48)));
        assertTrue(MockRules.advance(mock, T0.plusMinutes(71).plusHours(24), T0.plusHours(48)));
        assertEquals("done", status(mock, "sprechen"));
        assertTrue(state(mock, "sprechen").path("startedAt").isNull(), "jamais commencée");
        assertTrue(ExamRules.complete(mock));
        assertEquals(Set.of("lesen", "hoeren", "schreiben"), MockRules.remitted(mock), "Sprechen jamais commencée n'est pas servie");
    }

    @Test
    void uneTentativeCommenceeSeFermeQuaranteHuitHeuresApres() {
        ArrayNode sections = MockRules.initialSections(JSON, MOCK, T0);
        ExamRules.start(sections, "lesen", T0);
        OffsetDateTime expiry = T0.plus(MockRules.EXPIRY);
        assertTrue(MockRules.expire(sections, expiry));
        assertTrue(ExamRules.complete(sections));
        assertEquals(T0.plusMinutes(30).toString(), state(sections, "lesen").path("submittedAt").asText(),
                "une épreuve en cours se ferme à son échéance");
        assertEquals(expiry.toString(), state(sections, "sprechen").path("submittedAt").asText());

        ArrayNode unstarted = MockRules.initialSections(JSON, MOCK, T0);
        assertFalse(ExamRules.expiredUnstarted(unstarted, T0.plusHours(23)));
        assertTrue(ExamRules.expiredUnstarted(unstarted, T0.plusHours(25)), "jamais commencée dans les 24 heures : abandonnée");
        assertFalse(MockRules.advance(unstarted, T0.plusHours(72), T0.plusHours(24)), "l'expiration ne vise qu'une tentative commencée");
    }

    @Test
    void lElevePasseUneEpreuveALaFoisEtLeCorrigeArriveALaFin() {
        ArrayNode sections = MockRules.initialSections(JSON, MOCK, T0);
        ExamRules.start(sections, "lesen", T0);
        JsonNode during = MockRules.view(MOCK, sections, MockRules.IN_PROGRESS);
        assertEquals(List.of("lesen-1", "lesen-2"), List.of(during.path("parts").get(0).path("id").asText(),
                during.path("parts").get(1).path("id").asText()));
        assertEquals(2, during.path("parts").size(), "seulement l'épreuve en cours");
        for (String leak : List.of("correct", "explanation", "Ligne 2", "Concession")) {
            assertFalse(during.toString().contains(leak), "fuite de corrigé : " + leak);
        }
        assertEquals(3, during.path("parts").get(1).path("sharedOptions").size(), "la banque de mots reste servie");
        assertNull(MockRules.review(JSON, MOCK, ANSWERS, sections, MockRules.IN_PROGRESS), "aucun corrigé pendant");

        ArrayNode done = passed(MOCK);
        JsonNode after = MockRules.view(MOCK, done, MockRules.SUBMITTED);
        assertEquals(5, after.path("parts").size(), "toutes les parties des épreuves remises");
        assertFalse(after.toString().contains("correct"), "la définition servie reste sans corrigé");
        ObjectNode review = MockRules.review(JSON, MOCK, ANSWERS, done, MockRules.SUBMITTED);
        Set<String> reviewed = new java.util.HashSet<>();
        review.fieldNames().forEachRemaining(reviewed::add);
        assertEquals(Set.of("lesen-1", "lesen-2", "hoeren-1"), reviewed, "parties fermées seulement");
        JsonNode gap = review.path("lesen-2").get(1);
        assertEquals("incorrect", gap.path("status").asText());
        assertEquals("c", gap.path("expected").path("optionId").asText());
        assertEquals("obwohl", gap.path("expected").path("label").asText());
        assertEquals("Concession.", gap.path("explanation").asText());
    }

    @Test
    void unAbandonFermeLEpreuveEnCoursEtNeSertQueLesEpreuvesRemises() {
        ArrayNode sections = MockRules.initialSections(JSON, MOCK, T0);
        ExamRules.start(sections, "lesen", T0);
        ExamRules.submit(sections, "lesen", T0.plusMinutes(10));
        MockRules.advance(sections, T0.plusMinutes(10), null);
        ExamRules.start(sections, "hoeren", T0.plusMinutes(12));
        MockRules.abandon(sections, T0.plusMinutes(15));
        assertEquals("done", status(sections, "hoeren"));
        assertEquals("locked", status(sections, "schreiben"));
        assertTrue(state(sections, "schreiben").path("startBy").isNull());
        assertEquals(Set.of("lesen", "hoeren"), MockRules.remitted(sections));
        JsonNode review = MockRules.review(JSON, MOCK, ANSWERS, sections, MockRules.ABANDONED);
        assertTrue(review.has("hoeren-1") && review.has("lesen-1"));
        assertEquals(3, MockRules.view(MOCK, sections, MockRules.ABANDONED).path("parts").size());
        assertEquals(T0.plusMinutes(15).plusHours(12),
                MockRules.retryAfter(MockRules.ABANDONED, null, T0.plusMinutes(15), sections), "abandon d'un sujet commencé");
        assertNull(MockRules.retryAfter(MockRules.ABANDONED, null, T0, MockRules.initialSections(JSON, MOCK, T0)),
                "sujet jamais commencé : rejouable");
        assertEquals(T0.plusHours(12), MockRules.retryAfter(MockRules.GRADED, T0, T0, sections), "12 heures après la remise");
    }

    @Test
    void laRegleBlocksExigeLEcritEtLOral() {
        JsonNode result = graded(MOCK);
        assertEquals("blocks", result.path("rule").asText());
        assertEquals(62, result.path("percent").asInt(), "16 points sur 26");
        JsonNode written = result.path("blocks").get(0);
        assertEquals(11, written.path("points").asInt());
        assertEquals(16, written.path("max").asInt());
        assertEquals(69, written.path("percent").asInt());
        assertTrue(written.path("passed").asBoolean());
        JsonNode oral = result.path("blocks").get(1);
        assertEquals(50, oral.path("percent").asInt());
        assertFalse(oral.path("passed").asBoolean(), "seuil de l'oral non atteint");
        assertFalse(result.path("passed").asBoolean());
        assertTrue(result.path("sections").get(0).path("passed").isNull(), "réussite par épreuve pour la règle sections seulement");
        JsonNode lesen = result.path("sections").get(0);
        assertEquals(3, lesen.path("points").asInt());
        assertEquals(List.of("lesen-1", "lesen-2"), List.of(lesen.path("parts").get(0).path("id").asText(),
                lesen.path("parts").get(1).path("id").asText()));
        JsonNode skills = result.path("skills");
        assertEquals("sprachbausteine", skills.get(1).path("id").asText());
        assertEquals(1, skills.get(1).path("points").asInt(), "Sprachbausteine à part (1 trou sur 2)");
        assertEquals(2, skills.get(1).path("max").asInt());
        assertEquals(7, skills.get(3).path("points").asInt(), "Schreiben 7/10");
    }

    @Test
    void lesReglesSectionsGlobalEtBandsSAppliquent() {
        JsonNode sections = graded(withScoring("{'rule':'sections'}"));
        assertFalse(sections.path("passed").asBoolean(), "Hören 50 % sous le seuil");
        assertTrue(sections.path("sections").get(0).path("passed").asBoolean(), "Lesen 75 %");
        assertFalse(sections.path("sections").get(1).path("passed").asBoolean());
        assertTrue(sections.path("blocks").isMissingNode());

        JsonNode global = graded(withScoring("{'rule':'global','passPercent':60}"));
        assertTrue(global.path("passed").asBoolean(), "62 % au total");
        assertFalse(graded(withScoring("{'rule':'global','passPercent':65}")).path("passed").asBoolean());

        JsonNode bands = graded(withScoring("""
                {'rule':'bands','bands':[{'from':0,'label':'en dessous de TDN 3'},{'from':50,'label':'proche de TDN 3'},
                                         {'from':70,'label':'proche de TDN 4'},{'from':85,'label':'proche de TDN 5'}]}
                """));
        assertTrue(bands.path("passed").isNull(), "jamais de réussite pour bands");
        assertEquals("proche de TDN 4", bands.path("bands").get(0).path("label").asText(), "Lesen 75 %");
        assertEquals("proche de TDN 3", bands.path("bands").get(1).path("label").asText(), "Hören 50 %");
        assertEquals(70, bands.path("bands").get(2).path("percent").asInt());
    }

    @Test
    void lesProductionsEnAttenteLaissentLaReussiteOuverte() {
        MockRules.Scoring scoring = MockRules.scoring(MOCK, ANSWERS, json("{'schreiben-1':'Ich schreibe.'}"), json("{}"));
        assertEquals(Set.of("schreiben-1"), scoring.pending(), "Schreiben remis, en attente de sa note");
        assertEquals(0, scoring.parts().get("sprechen-1").points(), "Sprechen absent : 0 sans saisie");
        assertEquals(10, scoring.parts().get("sprechen-1").max());
        JsonNode result = MockRules.result(JSON, MOCK, passed(MOCK), scoring.parts(), scoring.pending());
        assertTrue(result.path("passed").isNull(), "réussite inconnue tant qu'une production attend");
        JsonNode written = result.path("blocks").get(0);
        assertTrue(written.path("passed").isNull());
        assertTrue(written.path("pending").asBoolean());
        assertFalse(result.path("blocks").get(1).path("passed").asBoolean(), "oral absent : bloc manqué");
        JsonNode schreiben = result.path("sections").get(2);
        assertTrue(schreiben.path("pending").asBoolean());
        assertTrue(schreiben.path("parts").get(0).path("pending").asBoolean());
        ObjectNode stored = MockRules.scoresNode(JSON, scoring);
        assertEquals("schreiben-1", stored.path("pending").get(0).asText());
        assertFalse(MockRules.scoring(MOCK, ANSWERS, json("{}"), json("{}")).pending().iterator().hasNext(),
                "aucune production : résultat complet à la remise");
    }

    @Test
    void laGrilleDesProductionsEstControlee() {
        JsonNode texts = json("{'schreiben-1':'Hallo'}");
        ObjectNode zero = MockRules.gradingParts(JSON, MOCK, texts, json("{}"),
                json("{'schreiben-1':{'points':{'aufgabe':5,'sprache':5},'comment':''}}"));
        assertEquals(0, zero.path("sprechen-1").path("points").path("aisance").asInt(), "production absente : 0 sans saisie");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MockRules.gradingParts(JSON, MOCK, texts,
                json("{}"), json("{'schreiben-1':{'points':{'aufgabe':6,'sprache':5}}}"))).getResponse().getStatus(),
                "un critère au-dessus de son maximum");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MockRules.gradingParts(JSON, MOCK, texts,
                json("{}"), json("{'lesen-1':{'points':{}}}"))).getResponse().getStatus(), "une partie fermée ne se note pas");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MockRules.gradingParts(JSON, MOCK, texts,
                json("{}"), json("{}"))).getResponse().getStatus(), "une production remise se note");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MockRules.gradingParts(JSON, MOCK, texts,
                json("{}"), json("{'schreiben-1':{'points':{'aufgabe':1,'sprache':1},'comment':'" + "x".repeat(2001) + "'}}")))
                .getResponse().getStatus(), "commentaire de 2 000 caractères au plus");

        ObjectNode self = MockRules.selfAssessment(JSON, MOCK, texts, json("{'sprechen-1':'p-1'}"), json("""
                [{'partId':'schreiben-1','criteria':{'aufgabe':3,'sprache':4}},{'partId':'sprechen-1','criteria':{'aisance':6}}]
                """));
        assertEquals(4, self.path("schreiben-1").path("points").path("sprache").asInt());
        assertEquals("", self.path("schreiben-1").path("comment").asText(), "auto-évaluation sans commentaire");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MockRules.selfAssessment(JSON, MOCK, texts,
                json("{'sprechen-1':'p-1'}"), json("[{'partId':'schreiben-1','criteria':{'aufgabe':3,'sprache':4}}]")))
                .getResponse().getStatus(), "chaque production remise s'évalue");
    }

    @Test
    void laBanqueDeMotsSeCorrigeCommeUnChoix() {
        Map<String, ExamRules.Score> closed = ExamRules.closedScores(MOCK, ANSWERS);
        assertEquals(1, closed.get("lesen-2").points(), "un trou sur deux");
        assertEquals(2, closed.get("lesen-2").max());
        ArrayNode sections = MockRules.initialSections(JSON, MOCK, T0);
        ExamRules.start(sections, "lesen", T0);
        ExamRules.checkPassageProgress(MOCK, sections, json("{}"), json("{}"), json("{'lesen-2':{'q1':'c'}}"), null,
                T0.plusMinutes(1));
        assertEquals(400, assertThrows(WebApplicationException.class, () -> ExamRules.checkPassageProgress(MOCK, sections,
                json("{}"), json("{}"), json("{'lesen-2':{'q1':'z'}}"), null, T0.plusMinutes(1))).getResponse().getStatus(),
                "un mot hors de la banque");
        assertEquals(409, assertThrows(WebApplicationException.class, () -> ExamRules.checkPassageProgress(MOCK, sections,
                json("{}"), json("{}"), json("{'hoeren-1':{'q1':'a'}}"), null, T0.plusMinutes(1))).getResponse().getStatus(),
                "réponse hors de l'épreuve en cours");
        assertEquals(409, assertThrows(WebApplicationException.class, () -> ExamRules.checkPassageProgress(MOCK, sections,
                json("{}"), json("{}"), json("{'lesen-1':{'q1':'a'}}"), null, T0.plusMinutes(32))).getResponse().getStatus(),
                "réponse après l'échéance + 60 s");
    }

    @Test
    void lesFamillesSontNommeesSansLogoNiAffiliation() {
        assertEquals("Examen blanc · telc B1 · Sujet 1", MockRules.queueTitle("telc", "B1", MOCK));
        assertEquals("Examen blanc · ÖSD B1", MockRules.queueTitle("osd", "B1", json("{}")));
        assertEquals("Modèles LinguaKarl", MockRules.familyLabel("linguacap"));
        assertTrue(MockRules.familyRank("linguacap") > MockRules.familyRank("osd"), "modèles LinguaKarl en dernier");
    }

    /**
     * Format de type telc A1 (livraison C2) : trois épreuves, Hören d'abord, Schreiben noté dans l'épreuve Lesen (même
     * chronomètre, compétence à part), pas de préparation à l'oral.
     */
    @Test
    void unSujetDeTroisEpreuvesNoteSchreibenDansLEpreuveLesen() {
        ObjectNode telcA1 = MOCK.deepCopy();
        ObjectNode format = (ObjectNode) telcA1.path("format");
        format.set("order", json("['hoeren','lesen','sprechen']"));
        format.set("oral", json("{'mode':'group','preparationMinutes':0}"));
        ((ObjectNode) format.path("skills").get(3)).put("section", "lesen");
        format.set("scoring", json("""
                {'rule':'blocks','blocks':[{'id':'written','label':'Épreuve écrite','sections':['hoeren','lesen'],'passPercent':60},
                                           {'id':'oral','label':'Épreuve orale','sections':['sprechen'],'passPercent':60}]}
                """));
        ArrayNode sections = JSON.createArrayNode();
        for (JsonNode section : MOCK.path("sections")) {
            if ("schreiben".equals(section.path("section").asText())) continue;
            ObjectNode copy = section.deepCopy();
            if ("lesen".equals(section.path("section").asText())) copy.put("minutes", 45).put("maxPoints", 14);
            sections.add(copy);
        }
        telcA1.set("sections", sections);
        for (JsonNode part : telcA1.path("parts")) {
            if ("schreiben-1".equals(part.path("id").asText())) ((ObjectNode) part).put("section", "lesen");
        }

        ArrayNode states = MockRules.initialSections(JSON, telcA1, T0);
        assertEquals(List.of("hoeren", "lesen", "sprechen"),
                java.util.stream.StreamSupport.stream(states.spliterator(), false).map(state -> state.path("section").asText())
                        .toList());
        assertEquals(0, state(states, "sprechen").path("preparationMinutes").asInt());
        JsonNode texts = json("{'schreiben-1':'Hallo'}");
        JsonNode recordings = json("{'sprechen-1':'p-1'}");
        ArrayNode done = passed(telcA1);
        MockRules.Scoring waiting = MockRules.scoring(telcA1, ANSWERS, texts, recordings);
        assertEquals(Set.of("schreiben-1", "sprechen-1"), waiting.pending());
        JsonNode pending = MockRules.result(JSON, telcA1, done, waiting.parts(), waiting.pending());
        assertTrue(pending.path("sections").get(1).path("pending").asBoolean(), "Lesen attend la note de Schreiben");
        assertTrue(pending.path("passed").isNull());

        ObjectNode grading = MockRules.gradingParts(JSON, telcA1, texts, recordings, json("""
                {'schreiben-1':{'points':{'aufgabe':4,'sprache':4},'comment':''},'sprechen-1':{'points':{'aisance':6},'comment':''}}
                """));
        MockRules.Scoring scoring = MockRules.graded(telcA1, ANSWERS, grading);
        JsonNode result = MockRules.result(JSON, telcA1, done, scoring.parts(), scoring.pending());
        assertEquals(3, result.path("sections").size());
        JsonNode lesen = result.path("sections").get(1);
        assertEquals("lesen", lesen.path("section").asText());
        assertEquals(3 + 8, lesen.path("points").asInt(), "Lesen 3/4 et Schreiben 8/10 dans la même épreuve");
        assertEquals(14, lesen.path("max").asInt());
        JsonNode schreiben = null;
        for (JsonNode skill : result.path("skills")) {
            if ("schreiben".equals(skill.path("id").asText())) schreiben = skill;
        }
        assertEquals("lesen", schreiben.path("section").asText());
        assertEquals(8, schreiben.path("points").asInt(), "compétence Schreiben notée à part");
        assertEquals(List.of("written", "oral"), java.util.stream.StreamSupport.stream(result.path("blocks").spliterator(), false)
                .map(block -> block.path("id").asText()).toList());
        assertTrue(result.path("passed").asBoolean(), "écrit 12/16, oral 6/10");
    }
}
