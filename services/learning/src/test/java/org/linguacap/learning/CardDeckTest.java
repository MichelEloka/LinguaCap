package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardDeck.Located;
import org.linguacap.learning.CardDeck.ModuleKey;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.CineRules.LearnerWord;
import org.linguacap.learning.LexiconContent.ModuleRef;

class CardDeckTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID VERSION = UUID.fromString("7d0c1f5e-8a54-4c0e-9d7a-2f4f3c2b1a00");
    private static final UUID OTHER_VERSION = UUID.fromString("b1000000-0000-4000-8000-000000000001");
    private static final UUID LEARNER = UUID.fromString("7d1f3c5a-2b4e-4f60-8a1b-9c0d2e3f4a5b");
    private static final Instant NOW = Instant.parse("2026-11-25T09:00:00Z");

    private static JsonNode json(String text) {
        try {
            return JSON.readTree(text.replace('\'', '"'));
        } catch (Exception error) {
            throw new IllegalArgumentException(error);
        }
    }

    /** Structure d'une version (GET /v1/internal/tracks/{v}). */
    private static final JsonNode STRUCTURE = json("""
            {'versionId': '7d0c1f5e-8a54-4c0e-9d7a-2f4f3c2b1a00', 'levelCode': 'A1', 'status': 'published', 'modules': [
              {'id': 'a1-hallo', 'position': 4, 'title': 'Hallo', 'activities': [
                {'id': 'hallo-lecon', 'kind': 'lesson', 'lessonId': 'a1-v2-hallo-lecon'},
                {'id': 'hallo-exercice', 'kind': 'exercise', 'lessonId': 'a1-v2-hallo-exercice'}]},
              {'id': 'a1-sante', 'position': 12, 'title': 'Santé', 'activities': [
                {'id': 'sante-exercice', 'kind': 'exercise', 'lessonId': 'a1-v2-sante-exercice'}]}]}
            """);

    /** Vocabulaire d'un module (GET /v1/internal/tracks/{v}/modules/{m}/vocabulary). */
    private static final JsonNode VOCABULARY = json("""
            {'versionId': '7d0c1f5e-8a54-4c0e-9d7a-2f4f3c2b1a00', 'levelCode': 'A1', 'moduleId': 'a1-sante',
             'moduleTitle': 'Santé', 'entries': [
               {'id': 'kopf', 'word': 'Kopf', 'article': 'der', 'plural': 'Köpfe', 'partOfSpeech': 'noun',
                'translation': 'la tête', 'translationEn': 'the head', 'example': 'Mein Kopf tut weh.', 'note': null,
                'audio': {'assetId': 'a1-sante-lexique', 'assetVersion': 2, 'start': 0.0, 'end': 1.45}},
               {'id': 'weh-tun', 'word': 'wehtun', 'article': null, 'plural': null, 'partOfSpeech': 'verb',
                'translation': 'faire mal', 'example': null, 'note': 'séparable : weh|tun',
                'audio': {'assetId': 'a1-sante-lexique', 'assetVersion': 2, 'start': 3.21, 'end': 4.4}},
               {'id': 'leute', 'word': 'Leute', 'article': null, 'plural': null, 'partOfSpeech': 'noun',
                'translation': 'les gens', 'example': null, 'note': 'toujours au pluriel', 'audio': null}]}
            """);

    private static final Located SANTE = new Located(VERSION, "A1", "a1-sante", 12, "Santé");

    private static LearnerWord word(String text, String note, String sourceKind, String sourceId, String createdAt) {
        return new LearnerWord(UUID.nameUUIDFromBytes((text + createdAt).getBytes()), LEARNER, "de", text, note,
                sourceKind, sourceId, createdAt, createdAt);
    }

    @Test
    void lexiqueDUnModuleEnContenusDeCartes() {
        List<Content> contents = CardDeck.lexiconContents(SANTE, VOCABULARY);
        assertEquals(3, contents.size());
        Content kopf = contents.get(0);
        assertEquals("A1/a1-sante/kopf", kopf.ref(), "référence stable d'une version à l'autre : niveau, module, entrée");
        assertEquals("der", kopf.article());
        assertEquals("Köpfe", kopf.plural());
        assertEquals("la tête", kopf.translation());
        assertEquals("the head", kopf.translationEn(), "traduction anglaise (EVO-070)");
        assertNull(contents.get(1).translationEn(), "sans traduction anglaise : la française la remplace");
        assertEquals("Santé", kopf.moduleTitle());
        assertEquals(new CardRules.AudioRef("a1-sante-lexique", 2, 0.0, 1.45), kopf.audio());
        assertEquals(List.of("meaning", "recall", "gender", "pronunciation"), CardRules.facets(kopf));
        assertEquals(List.of("meaning", "recall", "pronunciation"), CardRules.facets(contents.get(1)), "verbe : pas de genre");
        assertEquals(List.of("meaning", "recall"), CardRules.facets(contents.get(2)), "nom au pluriel, sans son");
        assertTrue(contents.get(0).order() < contents.get(1).order(), "ordre du module");
        Located a2 = new Located(VERSION, "A2", "a2-reisen", 1, "Reisen");
        assertTrue(contents.get(2).order() < CardDeck.lexiconContents(a2, VOCABULARY).get(0).order(),
                "A1 avant A2, quel que soit le module");
        assertTrue(CardDeck.lexiconContents(SANTE, null).isEmpty());
    }

    @Test
    void motsDuCarnetAvecUneTraductionRattachesAuLexique() {
        Map<String, Content> deck = CardDeck.byWord(CardDeck.lexiconContents(SANTE, VOCABULARY));
        LearnerWord fromLexicon = word("der Kopf", "la tête", "activity", VERSION + "/a1-sante", "2026-11-02T10:00Z");
        LearnerWord fromFilm = word("Bahnhof", "la gare", "film", "nicos-weg-a1-02", "2026-11-01T10:00Z");
        LearnerWord noNote = word("Zug", "", "manual", null, "2026-11-03T10:00Z");
        LearnerWord noted = word("das Fenster", "la fenêtre", "activity", OTHER_VERSION + "/a1-wohnen", "2026-11-04T10:00Z");
        JsonNode wohnen = json("""
                {'versionId': 'b1000000-0000-4000-8000-000000000001', 'levelCode': 'A1', 'moduleId': 'a1-wohnen',
                 'moduleTitle': 'Wohnen', 'entries': [{'id': 'fenster', 'word': 'Fenster', 'article': 'das',
                 'plural': 'Fenster', 'partOfSpeech': 'noun', 'translation': 'la fenêtre', 'example': null,
                 'audio': {'assetId': 'a1-wohnen-lexique', 'assetVersion': 1, 'start': 2.0, 'end': 3.0}}]}
                """);
        assertEquals(List.of(new ModuleRef(VERSION, "a1-sante"), new ModuleRef(OTHER_VERSION, "a1-wohnen")),
                CardDeck.notedModules(List.of(fromLexicon, fromFilm, noNote, noted)));

        List<Content> contents = CardDeck.wordContents(List.of(noted, noNote, fromLexicon, fromFilm), deck,
                Map.of(new ModuleRef(OTHER_VERSION, "a1-wohnen").key(), wohnen));
        assertEquals(3, contents.size(), "un mot sans note n'a pas de carte");
        Content film = contents.get(0);
        assertEquals(fromFilm.id().toString(), film.ref(), "du plus ancien au plus récent");
        assertEquals("Bahnhof", film.word());
        assertNull(film.article(), "non rattaché : pas d'article deviné");
        assertEquals("la gare", film.translation());
        assertNull(film.audio());
        assertEquals(List.of("meaning", "recall"), CardRules.facets(film));

        Content kopf = contents.get(1);
        assertEquals("Kopf", kopf.word(), "rattaché à l'entrée du jeu (casse et article ignorés)");
        assertEquals("der", kopf.article());
        assertEquals("kopf", kopf.entryId());
        assertNotNull(kopf.audio());
        assertTrue(deck.containsKey(CardDeck.wordKey(kopf.word())), "rattaché au jeu : aucune carte en double");

        Content fenster = contents.get(2);
        assertEquals("das", fenster.article(), "rattaché à l'entrée du module d'où il a été noté");
        assertEquals("a1-wohnen", fenster.moduleId());
        assertEquals("Wohnen", fenster.moduleTitle());
        assertEquals("la fenêtre", fenster.translation());
        assertEquals(List.of("meaning", "recall", "gender", "pronunciation"), CardRules.facets(fenster));
        assertTrue(film.order() >= CardDeck.WORD_ORDER, "le carnet passe après le lexique");
    }

    @Test
    void cleDeComparaisonDesMots() {
        assertEquals("kopf", CardDeck.wordKey("  der   Kopf "));
        assertEquals("leute", CardDeck.wordKey("die Leute"));
        assertEquals("das", CardDeck.wordKey("das"), "l'article seul reste un mot");
        assertEquals("guten morgen!", CardDeck.wordKey("Guten  Morgen!"));
        assertEquals("", CardDeck.wordKey(null));
    }

    @Test
    void modulesCommencesDansLeParcoursEtLaBibliotheque() {
        assertEquals(new ModuleKey("A1", "a1-hallo"), CardDeck.moduleOfActivity(STRUCTURE, "hallo-lecon"));
        assertNull(CardDeck.moduleOfActivity(STRUCTURE, "inconnue"));
        assertNull(CardDeck.moduleOfActivity(null, "hallo-lecon"));
        JsonNode grades = json("""
                [{'lessonId': 'a1-v2-sante-exercice', 'kind': 'exercise'}, {'lessonId': 'a1-v2-hallo-exercice'},
                 {'lessonId': 'a1-diagnostic', 'kind': 'diagnostic'}, {'lessonId': '', 'kind': 'exercise'}]
                """);
        Set<String> lessons = CardDeck.submittedLessons(grades);
        assertEquals(Set.of("a1-v2-sante-exercice", "a1-v2-hallo-exercice"), lessons, "diagnostics exclus");
        assertEquals(Set.of(new ModuleKey("A1", "a1-sante"), new ModuleKey("A1", "a1-hallo")),
                CardDeck.modulesOfLessons(STRUCTURE, lessons));
        assertTrue(CardDeck.modulesOfLessons(STRUCTURE, Set.of("a2-v1-autre")).isEmpty());
    }

    @Test
    void versionDuLexiqueDUnModule() {
        Located place = CardDeck.locate(STRUCTURE, VERSION, new ModuleKey("A1", "a1-sante"));
        assertEquals(new Located(VERSION, "A1", "a1-sante", 12, "Santé"), place);
        assertNull(CardDeck.locate(STRUCTURE, VERSION, new ModuleKey("A2", "a1-sante")), "autre niveau");
        assertNull(CardDeck.locate(STRUCTURE, VERSION, new ModuleKey("A1", "a1-retire")), "module retiré du cours");
        CardRow lexicon = new CardRow(UUID.randomUUID(), "de", "lexicon", "B1/b1-arbeit/vertrag", "meaning", "new",
                null, 0, 0, 250, 0, 0, null, null, null);
        assertEquals(new ModuleKey("B1", "b1-arbeit"), CardDeck.moduleOf(lexicon));
        assertNull(CardDeck.moduleOf(new CardRow(UUID.randomUUID(), "de", "word", UUID.randomUUID().toString(),
                "meaning", "new", null, 0, 0, 250, 0, 0, null, null, null)));
    }

    @Test
    void reglagesParDefautSelonLeNiveau() {
        assertEquals(1, CardDeck.levelRank(List.of(new CardStore.Enrollment("A1", VERSION)), List.of()));
        CardRow b1 = new CardRow(UUID.randomUUID(), "de", "lexicon", "B1/b1-arbeit/vertrag", "meaning", "new",
                null, 0, 0, 250, 0, 0, null, null, null);
        assertEquals(3, CardDeck.levelRank(List.of(new CardStore.Enrollment("A1", VERSION)), List.of(b1)));
        assertEquals(0, CardDeck.levelRank(List.of(), List.of()));
    }

    @Test
    void carteServieAvecSonSegmentEtIssueDeChaqueNote() {
        Content kopf = CardDeck.lexiconContents(SANTE, VOCABULARY).get(0);
        CardRow card = new CardRow(UUID.fromString("3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b"), "de", "lexicon",
                kopf.ref(), "gender", "new", null, 0, 0, 250, 0, 0, null, null, OffsetDateTime.parse("2026-11-20T10:00Z"));
        Map<String, JsonNode> files = Map.of("a1-sante-lexique@2",
                json("{'assetId': 'a1-sante-lexique', 'version': 2, 'url': 'https://media.example/lexique.mp3'}"));
        CardResource.CardView view = CardDeck.view(card, kopf, files, NOW);
        assertEquals("gender", view.facet());
        assertEquals("Kopf", view.word());
        assertEquals("der", view.article());
        assertEquals("la tête", view.translation());
        assertEquals("the head", view.translationEn());
        assertEquals(new CardResource.CardSource("lexicon", "A1", "a1-sante", "Santé", "kopf", null), view.source());
        assertEquals(new LexiconContent.LexiconAudio("https://media.example/lexique.mp3", 0.0, 1.45), view.audio());
        assertNull(view.dueAt(), "carte nouvelle");
        assertEquals("learning", view.next().good().state());
        assertEquals("2026-11-25T09:10Z", view.next().good().dueAt(), "dans 10 min");
        assertEquals(4, view.next().easy().intervalDays(), "dans 4 j");
        assertNull(CardDeck.view(card, kopf, Map.of(), NOW).audio().url(), "sans Médias : segment sans adresse");

        CardRow gone = new CardRow(UUID.randomUUID(), "de", "word", LEARNER.toString(), "meaning", "suspended",
                "removed", 0, 3, 250, 2, 0, OffsetDateTime.parse("2026-11-20T23:00Z"), null, null);
        CardResource.CardView orphan = CardDeck.view(gone, null, Map.of(), NOW);
        assertEquals("", orphan.word(), "source disparue");
        assertEquals("", orphan.translation());
        assertNull(orphan.translationEn());
        assertEquals(LEARNER, orphan.source().wordId());
        assertNull(orphan.next(), "carte suspendue : aucune note possible");
    }
}
