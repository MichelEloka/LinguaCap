package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Item;

/**
 * Phrase en désordre (EVO-147) : seules les phrases à un seul ordre juste entrent au tirage (cas partagés avec le
 * simulateur de l'interface, contracts/sentence-order.json), règle d'ordre des mots sûre, ordre attendu des morceaux.
 */
class SentenceOrderTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static JsonNode cases() throws IOException {
        return JSON.readTree(Path.of("..", "..", "contracts", "sentence-order.json").toFile());
    }

    private static List<String> texts(JsonNode array) {
        List<String> list = new ArrayList<>();
        array.forEach(node -> list.add(node.asText()));
        return list;
    }

    static List<GamePools.Word> lexicon(JsonNode root) {
        List<GamePools.Word> words = new ArrayList<>();
        int order = 0;
        for (JsonNode entry : root.path("lexicon")) {
            words.add(new GamePools.Word("m1/e" + order, "m1", "e" + order, entry.path("word").asText(),
                    entry.path("article").isNull() ? null : entry.path("article").asText(),
                    entry.path("plural").isNull() ? null : entry.path("plural").asText(), entry.path("partOfSpeech").asText(),
                    "mot", null, null, null, List.of(), order++));
        }
        return words;
    }

    @Test
    void lesCasPartagesSontAdmisOuRefusesAvecLaMemeRegle() throws IOException {
        JsonNode root = cases();
        SentenceOrder.Context context = SentenceOrder.Context.of(lexicon(root), List.of());
        assertTrue(root.path("cases").size() >= 15);
        for (JsonNode item : root.path("cases")) {
            List<String> tokens = texts(item.path("tokens"));
            SentenceOrder.Verdict verdict = SentenceOrder.analyse(tokens, context);
            assertEquals(item.path("unique").asBoolean(), verdict.unique(), item.toString());
            if (item.has("reason")) assertEquals(item.path("reason").asText(), verdict.reason(), item.toString());
            String rule = item.path("rule").isNull() ? null : item.path("rule").asText();
            assertEquals(rule, SentenceOrder.rule(tokens, context), item.toString());
        }
        for (JsonNode item : root.path("orders")) {
            List<Integer> expected = new ArrayList<>();
            item.path("order").forEach(node -> expected.add(node.asInt()));
            assertEquals(expected, SentenceOrder.order(texts(item.path("tokens")), item.path("sentence").asText()), item.toString());
        }
    }

    @Test
    void leDouteEcarteToujours() {
        // Sans le lexique : genre des noms et verbes inconnus, la prudence l'emporte.
        assertFalse(SentenceOrder.unique(List.of("Der", "Hund", "sieht", "die", "Katze", "heute."), SentenceOrder.Context.EMPTY));
        assertFalse(SentenceOrder.unique(List.of("Ich", "sehe", "heute", "das", "Haus."), SentenceOrder.Context.EMPTY),
                "« sehe » inconnu : la 2e place n'est pas sûre");
        assertFalse(SentenceOrder.unique(List.of("ich", "gehe", "nach", "Hause."), SentenceOrder.Context.EMPTY), "sans majuscule");
        assertFalse(SentenceOrder.unique(List.of("Ich", "gehe."), SentenceOrder.Context.EMPTY), "trop courte");
        assertFalse(SentenceOrder.unique(List.of("Er", "sagt:", "„Komm", "mit!“"), SentenceOrder.Context.EMPTY), "citation");
        assertNull(SentenceOrder.rule(List.of("Ich", "gehe", "heute", "ins", "Kino"), SentenceOrder.Context.EMPTY),
                "pas de règle pour une phrase écartée");
        assertNull(SentenceOrder.order(List.of("a", "b"), "a c"), "morceaux qui ne refont pas la phrase");
    }

    @Test
    void leContexteConnaitLesVerbesLesMinusculesEtLesNomsComposes() {
        GamePools.Verb fahren = new GamePools.Verb("fahren", false, false, null, "sein", "gefahren", "fuhr",
                Map.of("ich", "fahre", "du", "fährst", "er", "fährt"));
        List<GamePools.Word> words = List.of(
                new GamePools.Word("m/1", "m", "1", "fahren", null, null, "verb", "aller", null, null, fahren, List.of(), 1),
                new GamePools.Word("m/2", "m", "2", "Tasche", "die", "Taschen", "noun", "sac", null, null, null, List.of(), 2));
        SentenceOrder.Context context = SentenceOrder.Context.of(words, List.of("Das ist gut."));
        assertTrue(context.verbs.contains("fährt"), "forme du présent donnée par le Catalogue");
        assertTrue(context.verbs.contains("fahrt"));
        assertTrue(context.seenLower.contains("gut"));
        assertEquals("die", context.gender("Handtasche"), "nom composé : genre de son dernier nom");
        assertEquals("pl", context.gender("Taschen"));
        assertNull(context.gender("Fenster"));
    }

    @Test
    void leTirageSeulNeGardeQueLesPhrasesSures() {
        List<Content> contents = new ArrayList<>();
        String[][] rows = {
                {"Kino", "das", "Ich gehe heute ins Kino."},
                {"Buch", "das", "Ich habe das Buch gelesen."},
                {"Zeit", "die", "Hast du heute Zeit?"},
                // Deux ordres justes : écartées.
                {"Stadt", "die", "Die Stadt hat die Meldung bestätigt."},
                {"Meldung", "die", "Ich gehe heute ins Kino"},
        };
        int order = 0;
        for (String[] row : rows) {
            contents.add(new Content(CardRules.LEXICON, "lexicon|A1/m1/e" + order, "A1", "m1", "Module", "e" + order, null,
                    row[0], row[1], null, "noun", "mot " + order, row[2], null, order, "word " + order));
            order++;
        }
        List<Item> items = GameContent.sentenceItems(contents, new Random(4));
        assertNotNull(items);
        assertEquals(java.util.Set.of("Ich gehe heute ins Kino.", "Ich habe das Buch gelesen.", "Hast du heute Zeit?"),
                items.stream().map(Item::sentence).collect(java.util.stream.Collectors.toSet()));
        Item cinema = items.stream().filter(item -> item.sentence().contains("Kino")).findFirst().orElseThrow();
        assertEquals("Le verbe conjugué (« gehe ») est en 2e position, juste après le sujet (« Ich »).", cinema.explanation());
        assertEquals("word 0", cinema.translationEn());
        contents.removeIf(content -> content.word().equals("Zeit"));
        assertNull(GameContent.sentenceItems(contents, new Random(4)), "deux phrases sûres : pas assez");
    }

    @Test
    void leReservoirDonneLaTraductionAnglaiseDuMotDeLIndice() {
        List<GamePools.Word> words = List.of(
                new GamePools.Word("m1/kino", "m1", "kino", "Kino", "das", "Kinos", "noun", "le cinéma", "the cinema", null, null,
                        List.of(), 1));
        List<GamePools.Sentence> sentences = List.of(
                new GamePools.Sentence("w:m1/kino", "m1", "Ich gehe heute ins Kino.", List.of("Ich", "gehe", "heute", "ins", "Kino."),
                        "example", "m1/kino", "das Kino", "le cinéma"),
                new GamePools.Sentence("q:l/1", "m1", "Am Sonntag gehe ich ins Kino.", List.of("Am Sonntag", "gehe", "ich", "ins Kino."),
                        "exercise", null, null, "Commencez par « Am Sonntag »."),
                new GamePools.Sentence("q:l/2", "m1", "Wo wohnst du?", List.of("Wo", "wohnst", "du?"), "exercise", null, null, null),
                new GamePools.Sentence("q:l/3", "m1", "Ich gehe heute ins Kino", List.of("Ich", "gehe", "heute", "ins Kino"),
                        "exercise", null, null, null));
        GamePools.Pool pool = new GamePools.Pool(1, UUID.randomUUID(), "de", "A1", "2026-12-24T08:00:00Z", null,
                List.of(new GamePools.ModuleRef("m1", "Module", 1)), words, sentences);
        List<Item> items = GameContent.poolSentenceItems(pool, List.of(), new Random(2), 5);
        assertNotNull(items);
        assertEquals(3, items.size(), "la phrase sans point (deux ordres justes) est écartée");
        Item hinted = items.stream().filter(item -> "das Kino".equals(item.word())).findFirst().orElseThrow();
        assertEquals("the cinema", hinted.translationEn());
        Item prompt = items.stream().filter(item -> item.sentence().startsWith("Am Sonntag")).findFirst().orElseThrow();
        assertEquals("Commencez par « Am Sonntag ».", prompt.translation());
        assertNull(prompt.translationEn());
        assertTrue(prompt.explanation().startsWith("La phrase commence par « Am Sonntag »"), prompt.explanation());
    }
}
