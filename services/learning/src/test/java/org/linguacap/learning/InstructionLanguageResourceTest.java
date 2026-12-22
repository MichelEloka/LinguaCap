package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import jakarta.ws.rs.WebApplicationException;
import org.junit.jupiter.api.Test;

/** Langue des consignes (EVO-128) : portée (réglage général, cours ou examen) et langue admises. */
class InstructionLanguageResourceTest {
    @Test
    void laPorteeEstLeReglageGeneralOuUnIdentifiantDeCours() {
        assertEquals("", InstructionLanguageResource.scope(null));
        assertEquals("", InstructionLanguageResource.scope("  "));
        assertEquals("a1-hallo", InstructionLanguageResource.scope("a1-hallo"));
        assertEquals("exam-a2", InstructionLanguageResource.scope(" exam-a2 "));
        for (String invalid : new String[] {"A1-Hallo", "a1_hallo", "a1--hallo", "-a1", "x".repeat(81)}) {
            WebApplicationException error = assertThrows(WebApplicationException.class,
                    () -> InstructionLanguageResource.scope(invalid), invalid);
            assertEquals(400, error.getResponse().getStatus());
        }
    }

    @Test
    void laLangueEstAllemandFrancaisOuSelonLeNiveau() {
        assertEquals("de", InstructionLanguageResource.language("", "de"));
        assertEquals("fr", InstructionLanguageResource.language("a1-hallo", "fr"));
        assertEquals("auto", InstructionLanguageResource.language("a1-hallo", "auto"));
        for (String invalid : new String[] {null, "", "en", "DE"}) {
            assertThrows(WebApplicationException.class, () -> InstructionLanguageResource.language("", invalid));
        }
    }
}
