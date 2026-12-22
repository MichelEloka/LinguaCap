package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * Consignes en allemand (EVO-128) : Évaluations recopie la version allemande servie par Catalogue dans la définition
 * figée d'une mission, la définition visible d'un modèle et le corrigé, sans rien ajouter quand elle manque.
 */
class GermanInstructionsTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static JsonNode json(String text) throws Exception {
        return JSON.readTree(text.replace('\'', '"'));
    }

    @Test
    void laMissionFigeeGardeSesConsignesAllemandes() throws Exception {
        JsonNode content = json("""
                {'activity':{'id':'a1-x-mission','kind':'mission','title':'Mission : écrire','titleDe':'Mission: schreiben'},
                 'lesson':{'description':'Vous écrivez à Anna.','descriptionDe':'Sie schreiben Anna.'},
                 'mission':{'oral':{'prompt':'Appelez Anna.','maxSeconds':120,'promptDe':'Rufen Sie Anna an.'},
                            'written':{'prompt':'Écrivez.','maxChars':600,'minWords':10},
                            'checklist':['Je salue.','Je conclus.']}}
                """);
        JsonNode definition = MissionRules.definition(content);
        assertEquals("Mission: schreiben", definition.path("titleDe").asText());
        assertEquals("Sie schreiben Anna.", definition.path("descriptionDe").asText());
        assertEquals("Rufen Sie Anna an.", definition.path("oral").path("promptDe").asText());
        assertFalse(definition.path("written").has("promptDe"), "pas de version allemande : rien n'est ajouté");
        JsonNode visible = MissionRules.visibleDefinition(definition);
        assertEquals("Sie schreiben Anna.", visible.path("descriptionDe").asText());
        assertEquals("Rufen Sie Anna an.", visible.path("oral").path("promptDe").asText());
    }

    @Test
    void leModeleEtLeCorrigeGardentLEnonceAllemand() throws Exception {
        JsonNode definition = json("""
                {'title':'Modèle 1','description':'','parts':[{'id':'p1','mode':'closed','competence':'lecture',
                 'title':'Teil 1','instructions':'Lisez.','instructionsDe':'Lesen Sie.',
                 'questions':[{'id':'q1','prompt':'Vrai ou faux ?','promptDe':'Richtig oder falsch?',
                   'options':[{'id':'a','label':'Richtig','correct':true},{'id':'b','label':'Falsch','correct':false}]}],
                 'placements':[]}]}
                """);
        JsonNode visible = PracticeRules.visibleDefinition(JSON, definition);
        JsonNode part = visible.path("parts").get(0);
        assertEquals("Lesen Sie.", part.path("instructionsDe").asText());
        assertEquals("Richtig oder falsch?", part.path("questions").get(0).path("promptDe").asText());
        JsonNode review = PracticeRules.review(JSON, definition, json("{'p1':{'q1':'a'}}"));
        assertEquals("Richtig oder falsch?", review.path("p1").get(0).path("promptDe").asText());
        JsonNode unanswered = PracticeRules.review(JSON, definition, JSON.createObjectNode());
        assertEquals("Richtig oder falsch?", unanswered.path("p1").get(0).path("promptDe").asText());
        JsonNode plain = AnswerRules.review(json("{'id':'q2','type':'choice','prompt':'Quel mot ?',"
                + "'options':[{'id':'a','label':'x','correct':true}]}"), json("{'choice':'a'}"), Map.of());
        assertFalse(plain.has("promptDe"));
    }
}
