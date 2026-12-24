package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

/** Questions sûres des parties en direct (EVO-147) : sens proches, articles sans doute, énoncés identiques. */
class LiveSafetyTest {
    @Test
    void deuxTraductionsProchesNeServentPasDIntrusLUneALAutre() {
        assertTrue(LiveSafety.closeMeanings("aussi", "également, aussi"), "un mot en commun");
        assertTrue(LiveSafety.closeMeanings("le soir", "la soirée"), "même racine dès quatre lettres");
        assertTrue(LiveSafety.closeMeanings("l'école", "école"), "élision et article ignorés");
        assertTrue(LiveSafety.closeMeanings("La Table", "la table"));
        assertFalse(LiveSafety.closeMeanings("la table", "la chaise"));
        assertFalse(LiveSafety.closeMeanings("le lac", "la mer"));
        assertFalse(LiveSafety.closeMeanings("le", "la"), "petits mots seuls : rien en commun");
        assertFalse(LiveSafety.closeMeanings("", "la table"));
        assertEquals(List.of("école", "matin"), LiveSafety.meaningWords("l’école du matin"));
    }

    @Test
    void lArticleDUnNomNeFaitAucunDoute() {
        assertTrue(LiveSafety.genderSafe("Tisch", "der", "la table"));
        assertTrue(LiveSafety.genderSafe("Zeitung", "die", "le journal"));
        assertTrue(LiveSafety.genderSafe("B1-Prüfung", "die", "l'examen B1"));
        assertTrue(LiveSafety.genderSafe("Blume", "die", "les fleurs"), "pluriel en français, mais nom en -e");
        assertFalse(LiveSafety.genderSafe("Teil", "der", "la partie"), "der ou das Teil");
        assertFalse(LiveSafety.genderSafe("Kilometer", "der", "le kilomètre"), "der ou das -meter");
        assertFalse(LiveSafety.genderSafe("Bekannte", "der", "la connaissance"), "der ou die Bekannte");
        assertFalse(LiveSafety.genderSafe("Arbeitskollegen", "die", "les collègues"), "pluriel en -en traduit au pluriel");
        assertFalse(LiveSafety.genderSafe("Eltern", "die", "les parents"), "pluriel seul");
        assertFalse(LiveSafety.genderSafe("Hausaufgaben", "die", "les devoirs"));
        assertFalse(LiveSafety.genderSafe("guten Tag", "der", "bonjour"), "pas un nom seul");
        assertFalse(LiveSafety.genderSafe("Tisch", "dem", "la table"));
        assertEquals("see", LiveSafety.nounKey(" See "));
    }

    @Test
    void deuxEnoncesDeMemeFormeSontLaMemeQuestion() {
        assertEquals(LiveSafety.promptKey("Que veut dire « der Tisch » ?"), LiveSafety.promptKey("que veut dire \"der Tisch\""));
        assertEquals(LiveSafety.promptKey("Complétez : Ich ___ Anna."), LiveSafety.promptKey("Complétez :  ich ___ Anna"));
        assertEquals("l'heure", LiveSafety.promptKey("L’heure ?"));
        assertFalse(LiveSafety.promptKey("Du ___ Tom.").equals(LiveSafety.promptKey("Ich ___ Tom.")));
    }
}
