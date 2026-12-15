package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * Répétition orale : la comparaison tolérante de la parole donne les scores du fichier partagé avec l'interface
 * ({@code contracts/speech-scoring.json}, vérifié aussi par {@code tests/speech-match.spec.ts}).
 */
class SpeechMatchTest {
    static final Path CASES = Path.of("..", "..", "contracts", "speech-scoring.json");

    @Test
    void lesScoresSontCeuxPartagésAvecLInterface() throws Exception {
        JsonNode cases = new ObjectMapper().readTree(Files.readString(CASES)).path("cases");
        assertTrue(cases.size() >= 40, "cas partagés");
        for (JsonNode item : cases) {
            AnswerRules.SpeakCheck check = AnswerRules.speak(AnswerRules.strings(item.path("transcripts")),
                    AnswerRules.strings(item.path("accept")));
            String note = item.path("note").asText();
            assertEquals(item.path("score").asInt(), check.score(), note);
            assertEquals(item.path("transcript").asText(), check.transcript(), note);
        }
    }

    @Test
    void lesMotsQuiSePrononcentPareilOntLaMêmeForme() {
        assertEquals(SpeechMatch.soundOf("seid"), SpeechMatch.soundOf("seit"));
        assertEquals(SpeechMatch.soundOf("mann"), SpeechMatch.soundOf("man"));
        assertEquals(SpeechMatch.soundOf("meer"), SpeechMatch.soundOf("mehr"));
        assertEquals(SpeechMatch.soundOf("vielen"), SpeechMatch.soundOf("fielen"));
        assertEquals(SpeechMatch.soundOf("tag"), SpeechMatch.soundOf("tak"));
        assertEquals("kopfSmertsen", SpeechMatch.soundOf("kopfschmerzen"));
        assertEquals("tsvantsiX", SpeechMatch.soundOf("zwanzig"));
        assertEquals("iX", SpeechMatch.soundOf("ich"));
    }

    @Test
    void lesÉcartsSontGradués() {
        assertEquals(SpeechMatch.OK, SpeechMatch.wordCost("tschüs", "tschüss"));
        assertEquals(SpeechMatch.CLOSE, SpeechMatch.wordCost("machen", "macken"));
        assertEquals(SpeechMatch.NEAR, SpeechMatch.wordCost("in", "im"));
        assertEquals(SpeechMatch.WRONG, SpeechMatch.wordCost("die", "der"));
        assertEquals(SpeechMatch.WRONG, SpeechMatch.wordCost("vierzehn", "vierzig"), "deux nombres différents");
        assertEquals(100, SpeechMatch.score(List.of(), List.of("hallo")), "rien à dire");
        assertEquals(0, SpeechMatch.score(List.of("hallo"), List.of()), "rien entendu");
    }
}
