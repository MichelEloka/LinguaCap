package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Item;

/**
 * Tirages sur tout le niveau (EVO-157) depuis le réservoir du cours publié : mots vus comme des cartes (même clé que le
 * lexique), chaque jeu à chaque longueur, traductions différentes, phrases cohérentes, jeux possibles d'un petit
 * réservoir, lecture tolérante du JSON du Catalogue.
 */
class LevelDrawsTest {
    private static final String[] ARTICLES = {"der", "die", "das"};

    static GamePools.Pool pool(int nouns, int verbs, int sentences) {
        List<GamePools.Word> words = new ArrayList<>();
        for (int index = 1; index <= nouns; index++) {
            words.add(new GamePools.Word("m" + (index % 3) + "/n" + index, "m" + (index % 3), "n" + index, "Wort" + index,
                    ARTICLES[index % 3], "Wörter" + index, "noun", "mot " + index, "word " + index, null, null, null, index));
        }
        for (int index = 1; index <= verbs; index++) {
            words.add(new GamePools.Word("m0/v" + index, "m0", "v" + index, "machen" + index, null, null, "verb",
                    "faire " + index, null, null, null, null, 1000 + index));
        }
        List<GamePools.Sentence> list = new ArrayList<>();
        for (int index = 1; index <= sentences; index++) {
            // EVO-147 : phrase à un seul ordre juste (verbe conjugué reconnu en 2e place, point final).
            String text = "Das Wort" + index + " ist heute hier.";
            list.add(new GamePools.Sentence("w:m1/n" + index, "m1", text, List.of(text.split(" ")), "example", "m1/n" + index,
                    "das Wort" + index, "mot " + index));
        }
        // Phrase incohérente (morceaux qui ne redonnent pas la phrase) : écartée.
        list.add(new GamePools.Sentence("q:l1/q1", "m2", "Wir gehen nach Hause", List.of("Wir", "gehen", "Hause"), "exercise",
                null, null, null));
        return new GamePools.Pool(1, UUID.randomUUID(), "de", "A2", "2026-12-23T10:00:00Z",
                new GamePools.Counts(3, words.size(), nouns, nouns, verbs, 0, 0, 0, list.size(), 1),
                List.of(new GamePools.ModuleRef("m0", "Module 0", 1), new GamePools.ModuleRef("m1", "Module 1", 2),
                        new GamePools.ModuleRef("m2", "Module 2", 3)), words, list);
    }

    @Test
    void lesMotsDuReservoirOntLaCleDesCartesDuLexique() {
        List<Content> contents = GamePools.contents(pool(4, 1, 0));
        assertEquals(5, contents.size());
        Content first = contents.get(0);
        assertEquals(CardRules.LEXICON, first.kind());
        assertEquals(CardRules.modulePrefix("A2", "m1") + "n1", first.ref());
        assertEquals("Module 1", first.moduleTitle());
        assertEquals("die", first.article());
        assertTrue(contents.get(1).order() > first.order());
    }

    @Test
    void chaqueJeuSeTireAChaqueLongueur() {
        GamePools.Pool pool = pool(60, 10, 12);
        for (String length : LevelDraws.LENGTHS) {
            for (String game : LevelDraws.GAMES) {
                // Classement, grille et lettres : SortGamesTest, GridGamesTest, LetterGamesTest (vrais mots).
                if (SortGames.is(game) || GridGames.is(game) || LetterGames.is(game)) continue;
                LevelDraws.Draw draw = LevelDraws.draw(game, length, pool, new Random(7));
                assertNotNull(draw, game + " " + length);
                int expected = LevelDraws.count(game, length);
                if (GameRules.MEMORY.equals(game)) {
                    assertEquals(2 * expected, draw.items().size());
                    assertEquals(expected, DailyRules.units(game, draw.items()));
                } else {
                    assertEquals(expected, draw.items().size(), game + " " + length);
                }
                if (GameRules.CARD_GAMES.contains(game)) {
                    assertEquals(draw.items().size(), draw.sources().size());
                    Set<String> translations = new HashSet<>();
                    for (Item item : draw.items()) assertTrue(translations.add(item.translation()), item.translation());
                    assertTrue(draw.sources().values().stream().allMatch(key -> key.startsWith("lexicon|A2/")));
                } else {
                    assertTrue(draw.sources().isEmpty());
                }
            }
        }
    }

    @Test
    void toutLeNiveauGardeLaLongueurDeLaPartieSeule() {
        // EVO-147 : Der, die, das chrono en 40 noms comme seul (mêmes records), tous ceux du niveau s'il en a moins.
        LevelDraws.Draw full = LevelDraws.soloDraw(GameRules.ARTICLES, pool(60, 0, 0), List.of(), Lexicon.Extras.NONE, 5L);
        assertNotNull(full);
        assertEquals(GameRules.ARTICLES_ITEMS, full.items().size());
        assertEquals(LevelDraws.count(GameRules.ARTICLES, LevelDraws.LONG), GameRules.ARTICLES_ITEMS);
        LevelDraws.Draw fewer = LevelDraws.soloDraw(GameRules.ARTICLES, pool(35, 0, 0), List.of(), Lexicon.Extras.NONE, 5L);
        assertNotNull(fewer);
        assertEquals(35, fewer.items().size());
        assertNull(LevelDraws.soloDraw(GameRules.ARTICLES, pool(6, 0, 0), List.of(), Lexicon.Extras.NONE, 5L));
        // Les autres jeux gardent la longueur normale.
        LevelDraws.Draw match = LevelDraws.soloDraw(GameRules.MATCH, pool(60, 0, 0), List.of(), Lexicon.Extras.NONE, 5L);
        assertNotNull(match);
        assertEquals(LevelDraws.count(GameRules.MATCH, LevelDraws.NORMAL), match.items().size());
    }

    @Test
    void lesPhrasesSontCoherentesEtLIndiceVientDuReservoir() {
        LevelDraws.Draw draw = LevelDraws.draw(GameRules.SENTENCE, LevelDraws.LONG, pool(10, 0, 12), new Random(3));
        assertNotNull(draw);
        for (Item item : draw.items()) {
            List<String> sorted = new ArrayList<>(item.tokens());
            List<String> words = new ArrayList<>(List.of(item.sentence().split(" ")));
            sorted.sort(String::compareTo);
            words.sort(String::compareTo);
            assertEquals(words, sorted);
            assertTrue(item.word().startsWith("das Wort"), item.word());
            assertFalse(item.sentence().contains("Hause"));
        }
    }

    @Test
    void unPetitReservoirNeProposeQueLesJeuxPossibles() {
        List<String> few = LevelDraws.availableGames(pool(6, 0, 0));
        assertTrue(few.contains(GameRules.MATCH));
        assertTrue(few.contains(GameRules.MEMORY));
        assertFalse(few.contains(GameRules.SPEED));
        assertFalse(few.contains(GameRules.ARTICLES));
        assertFalse(few.contains(GameRules.SENTENCE));
        // Mots inventés (« Wort12 ») : ni jeux de classement, ni de grille, ni de lettres (lettres seules).
        assertEquals(LevelDraws.GAMES.stream().filter(game -> !SortGames.is(game) && !GridGames.is(game)
                && !LetterGames.is(game)).toList(), LevelDraws.availableGames(pool(40, 0, 5)));
        assertTrue(LevelDraws.availableGames(pool(0, 0, 0)).isEmpty());
        assertNull(LevelDraws.draw(GameRules.MEMORY, LevelDraws.LONG, pool(6, 0, 0), new Random(1)));
        assertNull(LevelDraws.draw(GameRules.MATCH, LevelDraws.SHORT, null, new Random(1)));
    }

    @Test
    void leDirectTireAussiDuReservoir() {
        GamePools.Pool pool = pool(30, 0, 6);
        LiveRaceStore.Draw sentence = LiveRaceContent.draw(GameRules.SENTENCE, pool, "A2", 11L);
        assertNotNull(sentence);
        assertFalse(sentence.items().isEmpty());
        LiveRaceStore.Draw memory = LiveRaceContent.draw(GameRules.MEMORY, pool, "A2", 11L);
        assertNotNull(memory);
    }

    @Test
    void leJsonDuCatalogueSeLitAvecDesChampsInconnus() throws Exception {
        JsonNode body = GameStore.JSON.readTree("""
                {"format": 1, "versionId": "8a5a3b7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b", "languageId": "de", "levelCode": "A1",
                 "builtAt": "2026-12-23T10:00:00Z", "futur": true,
                 "counts": {"modules": 1, "words": 1, "nouns": 1, "plurals": 1, "verbs": 0, "participles": 0, "separable": 0,
                            "governments": 0, "sentences": 0, "exerciseSentences": 0, "declensions": 4},
                 "modules": [{"id": "m1", "title": "Bonjour", "position": 1}],
                 "words": [{"ref": "m1/e1", "moduleId": "m1", "entryId": "e1", "word": "Haus", "article": "das",
                            "plural": "Häuser", "partOfSpeech": "noun", "translation": "maison", "order": 1,
                            "verb": null, "governs": [{"preposition": "in", "case": "dative", "question": "wo"}]}]}
                """);
        GamePools.Pool pool = GamePools.parse(body);
        assertEquals("A1", pool.levelCode());
        assertEquals("dative", pool.words().get(0).governs().get(0).grammaticalCase());
        assertTrue(pool.sentences().isEmpty());
        assertEquals("Bonjour", pool.moduleTitle("m1"));
        assertEquals("", pool.moduleTitle("m9"));
        assertNull(pool.words().get(0).audio(), "réservoir du format 1 : sans son");
    }

    @Test
    void leSonDuCoursSuitLesMotsDuReservoirJusquALaManche() throws Exception {
        // EVO-147 : réservoir du format 2 ; un passage vide ne donne pas de son.
        JsonNode body = GameStore.JSON.readTree("""
                {"format": 2, "versionId": "8a5a3b7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b", "languageId": "de", "levelCode": "A1",
                 "builtAt": "2026-12-24T10:00:00Z",
                 "counts": {"modules": 1, "words": 2, "nouns": 1, "plurals": 0, "verbs": 0, "participles": 0, "separable": 0,
                            "governments": 0, "sentences": 0, "exerciseSentences": 0},
                 "modules": [{"id": "m1", "title": "Bonjour", "position": 1}],
                 "words": [{"ref": "m1/e1", "moduleId": "m1", "entryId": "e1", "word": "Haus", "article": "das",
                            "partOfSpeech": "noun", "translation": "maison", "order": 1,
                            "audio": {"assetId": "lexique-m1", "assetVersion": 3, "start": 1.5, "end": 2.25}},
                           {"ref": "m1/e2", "moduleId": "m1", "entryId": "e2", "word": "hallo", "partOfSpeech": "interjection",
                            "translation": "salut", "order": 2, "audio": {"assetId": "lexique-m1", "assetVersion": 3, "start": 4, "end": 4}}]}
                """);
        List<Content> contents = GamePools.contents(GamePools.parse(body));
        assertEquals(new CardRules.AudioRef("lexique-m1", 3, 1.5, 2.25), contents.get(0).audio());
        assertNull(contents.get(1).audio(), "passage vide");
        GamePools.Pool pool = pool(12, 0, 0);
        List<GamePools.Word> words = new ArrayList<>();
        for (GamePools.Word word : pool.words()) {
            words.add(new GamePools.Word(word.ref(), word.moduleId(), word.entryId(), word.word(), word.article(), word.plural(),
                    word.partOfSpeech(), word.translation(), word.translationEn(), word.example(), word.verb(), word.governs(),
                    word.order(), new GamePools.Audio("lexique-" + word.moduleId(), 1, word.order(), word.order() + .8)));
        }
        GamePools.Pool sounded = new GamePools.Pool(2, pool.versionId(), pool.languageId(), pool.levelCode(), pool.builtAt(),
                pool.counts(), pool.modules(), words, pool.sentences());
        for (String game : List.of(GameRules.LISTENING, GameRules.TYPING, GameRules.MEMORY)) {
            LevelDraws.Draw draw = LevelDraws.draw(game, LevelDraws.NORMAL, sounded, new Random(5));
            assertNotNull(draw, game);
            for (Item item : draw.items()) {
                if (GameRules.MEMORY.equals(game) && !"de".equals(item.lang())) continue;
                assertNotNull(item.audio(), game + " : son du cours de " + item.word());
            }
        }
    }
}
