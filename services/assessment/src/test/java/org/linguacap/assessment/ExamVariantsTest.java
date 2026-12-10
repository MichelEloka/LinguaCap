package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Tirage du sujet d'un examen de passage (EVO-017, Q10) : jamais un sujet déjà passé, 30 jours, 7 jours après un échec. */
class ExamVariantsTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-10T09:00:00Z");
    private static final List<ExamVariants.Variant> BANK = List.of(new ExamVariants.Variant(1, "b1-1"),
            new ExamVariants.Variant(2, "b1-2"), new ExamVariants.Variant(3, "b1-3"));

    private static ExamVariants.Taken taken(String key, int daysAgo) {
        return new ExamVariants.Taken(key, NOW.minusDays(daysAgo));
    }

    @Test
    void unSujetDejaPasseNEstJamaisRetire() {
        for (int seed = 0; seed < 50; seed++) {
            assertEquals("b1-3", ExamVariants.draw(BANK, List.of(taken("b1-1", 3), taken("b1-2", 40), taken("a2-3", 1)),
                    NOW, new Random(seed)).key(), "seul le sujet 3 n'a jamais été passé (a2-3 est d'un autre niveau)");
        }
        Set<String> drawn = new HashSet<>();
        for (int seed = 0; seed < 200; seed++) drawn.add(ExamVariants.draw(BANK, List.of(), NOW, new Random(seed)).key());
        assertEquals(Set.of("b1-1", "b1-2", "b1-3"), drawn, "tirage au hasard parmi les sujets jamais passés");
    }

    @Test
    void tousPassesLePlusAncienSIlDateDeTrenteJours() {
        List<ExamVariants.Taken> all = List.of(taken("b1-1", 45), taken("b1-1", 2), taken("b1-2", 31), taken("b1-3", 35));
        assertEquals("b1-3", ExamVariants.draw(BANK, all, NOW, new Random(1)).key(),
                "b1-1 repassé il y a 2 jours : le plus ancien dernier passage est b1-3");
        WebApplicationException refused = assertThrows(WebApplicationException.class, () -> ExamVariants.draw(BANK,
                List.of(taken("b1-1", 29), taken("b1-2", 10), taken("b1-3", 5)), NOW, new Random(1)));
        assertEquals(409, refused.getResponse().getStatus());
        assertTrue(String.valueOf(refused.getResponse().getEntity()).contains("votre professeur vous indiquera la suite"));
        assertEquals(409, assertThrows(WebApplicationException.class,
                () -> ExamVariants.draw(List.of(), List.of(), NOW, new Random(1))).getResponse().getStatus(), "banque vide");
    }

    @Test
    void unSujetNeCompteQueSiUneEpreuveACommence() {
        JsonNode started = json("[{'section':'lesen','startedAt':'2026-12-01T09:00Z'},{'section':'hoeren','startedAt':null}]");
        JsonNode opened = json("[{'section':'lesen','status':'ready','startedAt':null}]");
        List<ExamVariants.Taken> taken = ExamVariants.taken(List.of(attempt("b1-1", started), attempt("b1-2", opened),
                attempt(null, json("[]"))));
        assertEquals(List.of(new ExamVariants.Taken("b1-1", OffsetDateTime.parse("2026-12-01T09:00Z"))), taken,
                "un sujet ouvert sans épreuve commencée n'est pas usé ; un examen du cours n'a pas de sujet");
        assertEquals("b1-2", ExamVariants.draw(List.of(new ExamVariants.Variant(1, "b1-1"), new ExamVariants.Variant(2, "b1-2")),
                taken, NOW, new Random(3)).key());
    }

    @Test
    void unNouvelEssaiAttendSeptJoursApresUnEchec() {
        OffsetDateTime retake = NOW.plusDays(7);
        assertEquals("Nouvel essai possible à partir du 17 décembre 2026 à 10h00.", ExamVariants.retakeRefusal(retake, NOW),
                "heure de Paris");
        assertNull(ExamVariants.retakeRefusal(retake, retake));
        assertNull(ExamVariants.retakeRefusal(null, NOW));
    }

    @Test
    void laBanqueEtLesLibellesDesSujets() {
        List<ExamVariants.Variant> bank = ExamVariants.bank(json("""
                {'versionId':'b1000000-0000-4000-8000-000000000009','variants':[
                  {'number':1,'key':'b1-1','label':'Sujet A','writtenMinutes':150,'oralMinutes':15},
                  {'number':0,'key':''},{'number':2,'key':'b1-2'}]}
                """));
        assertEquals(List.of(new ExamVariants.Variant(1, "b1-1"), new ExamVariants.Variant(2, "b1-2")), bank);
        assertEquals("Sujet A", ExamVariants.label(1));
        assertEquals("Sujet Z", ExamVariants.label(26));
        assertEquals("Sujet 27", ExamVariants.label(27));
    }

    private static JsonNode json(String text) {
        try {
            return JSON.readTree(text.replace('\'', '"'));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private static ExamStore.Attempt attempt(String variantKey, JsonNode sections) {
        return new ExamStore.Attempt(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "final", 1,
                "in_progress", json("{}"), 60, json("{}"), json("{}"), json("{}"), null, NOW, null, null, null, null, null,
                null, null, null, null, null, null, variantKey == null ? "course" : "passage",
                variantKey == null ? null : UUID.randomUUID(), variantKey, sections, null);
    }
}
