package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

/** Même sujet sous un numéro publié : forme bilingue des consignes (EVO-128) et mention du format tolérées, rien d'autre. */
class ExamSubjectsTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static JsonNode node(String json) throws Exception {
        return JSON.readTree(json.replace('\'', '"'));
    }

    private static boolean sameParts(String published, String draft) throws Exception {
        return ExamSubjects.same(node(published), node("[]"), null, node(draft), node("[]"), null);
    }

    @Test
    void uneConsigneAllemandeAjouteeNeChangePasLeSujet() throws Exception {
        assertTrue(sameParts("[{'id':'lesen-1','maxPoints':5,'instructions':'Lisez les textes.'}]",
                "[{'id':'lesen-1','maxPoints':5,'instructions':'Lisez les textes.','instructionsDe':'Lesen Sie die Texte.'}]"));
    }

    @Test
    void leMarqueurDesNiveauxBSepareEnDeuxChampsResteLeMemeSujet() throws Exception {
        assertTrue(sameParts(
                "[{'instructions':'Lesen Sie den Text. [fr] Lisez le texte.','questions':[{'id':'q1',"
                        + "'prompt':'Wer meint, dass es schwer ist? [fr?] Qui pense que c’est difficile ?','options':[]}]}]",
                "[{'instructions':'Lisez le texte.','instructionsDe':'Lesen Sie den Text.','questions':[{'id':'q1',"
                        + "'prompt':'Qui pense que c’est difficile ?','options':[],'promptDe':'Wer meint, dass es schwer ist?'}]}]"));
        // Consigne reconnue en tête : le français garde la phrase du document, déjà présente dans l'allemand.
        assertTrue(sameParts("[{'prompt':'Text 1: Anna kommt morgen. Richtig oder falsch? [fr] Vrai ou faux ?'}]",
                "[{'prompt':'Text 1: Anna kommt morgen. Vrai ou faux ?','promptDe':'Text 1: Anna kommt morgen. Richtig oder falsch?'}]"));
    }

    @Test
    void uneConsigneRecriteResteUnAutreSujet() throws Exception {
        assertFalse(sameParts("[{'instructions':'Lisez les textes.'}]", "[{'instructions':'Une autre consigne.'}]"),
                "consigne sans version allemande : comparée telle quelle");
        assertFalse(sameParts("[{'instructions':'Lesen Sie den Text. [fr] Lisez le texte.'}]",
                "[{'instructions':'Lisez le texte deux fois.','instructionsDe':'Lesen Sie den Text.'}]"),
                "consigne bilingue avec d'autres mots");
        assertFalse(sameParts("[{'instructions':'Lisez le texte.','instructionsDe':'Lesen Sie den Text.'}]",
                "[{'instructions':'Lisez le texte.','instructionsDe':'Hören Sie den Text.'}]"),
                "version allemande changée");
    }

    @Test
    void questionsCorrigeEtBaremeComptentToujours() throws Exception {
        String published = "[{'id':'p1','maxPoints':5,'questions':[{'id':'q1','prompt':'Wo? [fr] Où ?',"
                + "'options':[{'id':'a','label':'Berlin','correct':true},{'id':'b','label':'Wien','correct':false}]}]}]";
        assertFalse(sameParts(published, published.replace("'correct':true", "'correct':false")), "corrigé changé");
        assertFalse(sameParts(published, published.replace("'maxPoints':5", "'maxPoints':6")), "barème changé");
        assertFalse(sameParts(published, published.replace("'label':'Wien'", "'label':'Graz'")), "réponse changée");
        assertFalse(sameParts(published, published.replace("'id':'q1'", "'id':'q2'")), "question changée");
        assertFalse(sameParts(published, "[]"), "partie retirée");
        assertTrue(sameParts(published, published), "identique");
    }

    @Test
    void laMentionDuFormatNeChangePasLeSujetMaisLeResteDuFormatSi() throws Exception {
        JsonNode parts = node("[]");
        JsonNode before = node("{'id':'telc-b1','summary':'Quatre épreuves.','mention':'Sujet original LinguaCap.'}");
        JsonNode renamed = node("{'id':'telc-b1','summary':'Quatre épreuves.','mention':'Sujet original LinguaKlar.'}");
        JsonNode other = node("{'id':'telc-b1','summary':'Trois épreuves.','mention':'Sujet original LinguaKlar.'}");
        assertTrue(ExamSubjects.same(parts, parts, before, parts, parts, renamed));
        assertFalse(ExamSubjects.same(parts, parts, before, parts, parts, other));
        assertFalse(ExamSubjects.same(parts, parts, null, parts, parts, renamed), "format ajouté");
    }
}
