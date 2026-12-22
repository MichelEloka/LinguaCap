package org.linguacap.catalogue;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.linguacap.catalogue.QuizPoolResource.Choice;
import org.linguacap.catalogue.QuizPoolResource.Word;
import org.linguacap.catalogue.VersionDocument.VocabularyEntry;

/** Réserve du quiz en direct (EVO-122) : filtres des questions, lexique gardé et modules demandés. */
class QuizPoolResourceTest {
    private static final List<Choice> TWO = List.of(new Choice("a", "heiße"), new Choice("b", "heißt"));

    @Test
    void seulesLesQuestionsAutonomesSontGardees() {
        assertTrue(QuizPoolResource.accepted("Complétez : Ich ___ Anna.", TWO, List.of("a")));
        assertFalse(QuizPoolResource.accepted("Écoutez et choisissez la bonne réponse.", TWO, List.of("a")), "renvoie à un son");
        assertFalse(QuizPoolResource.accepted("D’après le texte, où habite Anna ?", TWO, List.of("a")), "renvoie à un texte");
        assertFalse(QuizPoolResource.accepted("Que dit le document ?", TWO, List.of("a")));
        assertFalse(QuizPoolResource.accepted("x".repeat(201), TWO, List.of("a")), "200 caractères au plus");
        assertFalse(QuizPoolResource.accepted("Complétez.", List.of(new Choice("a", "heiße")), List.of("a")), "2 réponses au moins");
        assertFalse(QuizPoolResource.accepted("Complétez.", TWO, List.of()), "sans corrigé");
        assertFalse(QuizPoolResource.accepted(" ", TWO, List.of("a")));
    }

    @Test
    void leLexiqueGardeLeMotLaTraductionEtLArticleDuNom() {
        Word table = QuizPoolResource.word("a1-kurs",
                new VocabularyEntry("tisch", " Tisch ", "der", "Tische", "noun", "la table", null, null, null));
        assertEquals(new Word("a1-kurs", "tisch", "Tisch", "der", "noun", "la table"), table);
        Word old = QuizPoolResource.word("a1-zahlen",
                new VocabularyEntry("alt", "alt", "", null, "adjective", "âgé", null, null, null));
        assertNull(old.article(), "sans article");
        assertNull(QuizPoolResource.word("a1-kurs", new VocabularyEntry("x", "Wort", "der", null, "noun", " ", null, null, null)),
                "sans traduction : écarté");
    }

    @Test
    void lesModulesDemandesSontVerifies() {
        assertEquals(List.of("a1-kurs", "a1-zahlen"), List.copyOf(QuizPoolResource.modules("a1-kurs, a1-zahlen,a1-kurs")));
        assertTrue(QuizPoolResource.modules(null).isEmpty(), "tout le cours");
        assertEquals(400, assertThrows(WebApplicationException.class, () -> QuizPoolResource.modules("A1;drop"))
                .getResponse().getStatus());
        StringBuilder many = new StringBuilder();
        for (int index = 0; index < 31; index++) many.append(index == 0 ? "" : ",").append("m").append(index);
        assertEquals(400, assertThrows(WebApplicationException.class, () -> QuizPoolResource.modules(many.toString()))
                .getResponse().getStatus());
    }
}
