package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.MysteryRules.Candidate;

/** Mot mystère du jour (EVO-123) : tirage déterministe, réserve à 50 %, retour lettre par lettre avec doublons, essais. */
class MysteryRulesTest {
    private static final UUID SCHOOL = UUID.fromString("5d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6");

    private static List<String> statuses(String guess, String solution) {
        return MysteryRules.feedback(guess, solution).stream().map(MysteryRules.Letter::status).toList();
    }

    @Test
    void leMotEstUnSeulMotDeQuatreAHuitLettres() {
        assertEquals("haus", MysteryRules.candidateWord("das Haus"));
        assertEquals("straße", MysteryRules.candidateWord("Straße"));
        assertEquals("mädchen", MysteryRules.candidateWord("Mädchen"));
        assertNull(MysteryRules.candidateWord("Zug"), "3 lettres");
        assertNull(MysteryRules.candidateWord("Entschuldigung"), "plus de 8 lettres");
        assertNull(MysteryRules.candidateWord("guten Tag"), "deux mots");
        assertNull(MysteryRules.candidateWord("E-Mail"));
    }

    @Test
    void leTirageEstLeMemePourUneEcoleEtUnJourEtChangeLeLendemain() {
        List<Candidate> pool = List.of(new Candidate("A1/m/haus", "Haus", "das", "maison"),
                new Candidate("A1/m/katze", "Katze", "die", "chat"), new Candidate("A1/m/hund", "Hund", "der", "chien"),
                new Candidate("A1/m/tisch", "Tisch", "der", "table"), new Candidate("A1/m/buch", "Buch", "das", "livre"));
        LocalDate day = LocalDate.of(2026, 12, 22);
        Candidate first = MysteryRules.pick(pool, SCHOOL, day);
        assertEquals(first, MysteryRules.pick(List.of(pool.get(4), pool.get(2), pool.get(0), pool.get(3), pool.get(1)), SCHOOL, day),
                "l'ordre de lecture ne change rien");
        Set<String> words = new HashSet<>();
        for (int offset = 0; offset < 20; offset++) words.add(MysteryRules.pick(pool, SCHOOL, day.plusDays(offset)).word());
        assertTrue(words.size() > 1, "le mot change d'un jour à l'autre");
        assertNull(MysteryRules.pick(List.of(new Candidate("A1/m/zug", "Zug", "der", "train")), SCHOOL, day));
        assertNotNull(MysteryRules.pick(MysteryRules.FALLBACK, SCHOOL, day), "repli fixe");
        assertEquals("haus", MysteryRules.distinct(List.of(new Candidate("b", "haus", null, null),
                new Candidate("a", "Haus", "das", "maison"))).get(0).word());
    }

    @Test
    void laReserveDUneEcoleGardeLesMotsVusParLaMoitieDesEleves() {
        Map<String, Integer> counts = Map.of("A1/m/haus", 5, "A1/m/katze", 4, "A1/m/hund", 3, "A1/m/tisch", 1);
        assertEquals(List.of("A1/m/haus", "A1/m/katze"), MysteryRules.schoolPool(counts, 8));
        assertEquals(List.of("A1/m/haus", "A1/m/hund", "A1/m/katze"), MysteryRules.schoolPool(counts, 6));
        assertEquals(List.of(), MysteryRules.schoolPool(counts, 0));
    }

    @Test
    void leRetourLettreParLettreTientCompteDesDoublons() {
        assertEquals(List.of("correct", "correct", "correct", "correct"), statuses("haus", "haus"));
        assertEquals(List.of("present", "correct", "absent", "present", "absent"), statuses("tafel", "katze"));
        // « hallo » contre « halte » : h, a, l bien placés ; le second l n'existe qu'une fois → absent ; o absent.
        assertEquals(List.of("correct", "correct", "correct", "absent", "absent"), statuses("hallo", "halte"));
        // « essen » contre « messe » : le s du milieu bien placé, les autres e et s présents, n absent.
        assertEquals(List.of("present", "present", "correct", "present", "absent"), statuses("essen", "messe"));
        // Lettre en double dans l'essai, une fois dans le mot et bien placée ailleurs : la place juste l'emporte.
        assertEquals(List.of("absent", "correct", "absent", "absent"), statuses("aaxy", "bacd"));
        assertEquals(List.of("correct", "absent", "absent", "absent", "absent", "correct"), statuses("straße", "schule"));
        assertEquals("ß", MysteryRules.feedback("straße", "straße").get(4).letter());
    }

    @Test
    void lesEssaisSontValidesEtNotes() {
        assertEquals("haus", MysteryRules.guess(" HAUS ", 4));
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MysteryRules.guess("hau", 4)).getResponse().getStatus());
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MysteryRules.guess("ha1s", 4)).getResponse().getStatus());
        assertEquals(400, assertThrows(WebApplicationException.class, () -> MysteryRules.guess("hä s", 4)).getResponse().getStatus());
        assertEquals("türen", MysteryRules.guess("Türen", 5));
        assertEquals(600, MysteryRules.score(1, true));
        assertEquals(100, MysteryRules.score(6, true));
        assertEquals(0, MysteryRules.score(6, false));
    }
}
