package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GridGames.Entry;
import org.linguacap.learning.LetterGames.Judgement;
import org.linguacap.learning.LetterGames.Turn;

/**
 * Jeux de lettres (EVO-160) : tirage d'un mot du lexique LinguaKlar (cours, équipe, signalements acceptés), mots
 * acceptés figés au tirage, validation unique (majuscules, article facultatif, ä ö ü ß, ae oe ue ss selon le tirage),
 * coups gardés et bilan recalculé, direct, défi du jour. Mots écrits pour ces tests, comme dans un cours.
 */
class LetterGamesTest {
    static GamePools.Word word(String module, String text, String article, String plural, String part, String translation) {
        return new GamePools.Word(module + "/" + text.toLowerCase(), module, text.toLowerCase(), text, article, plural, part,
                translation, "en " + translation, null, null, List.of(), 1);
    }

    /** Petit cours d'A1 : « Kartoffel » donne ses lettres, les autres mots se forment avec elles (ou non). */
    static GamePools.Pool a1() {
        List<GamePools.Word> words = new ArrayList<>();
        words.add(word("m1", "Kartoffel", "die", "Kartoffeln", "noun", "la pomme de terre"));
        words.add(word("m1", "Tafel", "die", "Tafeln", "noun", "le tableau"));
        words.add(word("m1", "Karte", "die", "Karten", "noun", "la carte"));
        words.add(word("m1", "Tor", "das", "Tore", "noun", "le but"));
        words.add(word("m1", "Ort", "der", "Orte", "noun", "le lieu"));
        words.add(word("m1", "Rat", "der", null, "noun", "le conseil"));
        words.add(word("m1", "Tal", "das", "Täler", "noun", "la vallée"));
        words.add(word("m2", "kalt", null, null, "adjective", "froid"));
        words.add(word("m2", "elf", null, null, "number", "onze"));
        words.add(word("m2", "rot", null, null, "adjective", "rouge"));
        words.add(word("m2", "Ofen", "der", "Öfen", "noun", "le four"));
        words.add(word("m2", "Straße", "die", "Straßen", "noun", "la rue"));
        words.add(word("m2", "Bär", "der", "Bären", "noun", "l’ours"));
        return StadtLandFlussTest.pool("A1", words);
    }

    static Item harvest(String letters, Entry... words) {
        return new Item("l1", null, null, null, null, null, null, null, null, null, "Kartoffel", null, null, null,
                GameRules.LETTERS, letters, null, GridGames.Grid.words(List.of(words)));
    }

    static final Entry KARTOFFEL = new Entry("Kartoffel", "die", null, "la pomme de terre", null);
    static final Entry TAFEL = new Entry("Tafel", "die", null, "le tableau", null);
    static final Entry KARTE = new Entry("Karte", "die", null, "la carte", null);
    static final Entry ROT = new Entry("rot", null, null, "rouge", null);
    static final Entry TOR = new Entry("Tor", "das", null, "le but", null);

    static Item kartoffel() {
        return harvest("ftkaoerlf", KARTOFFEL, KARTE, TAFEL, TOR, ROT);
    }

    private static JsonNode attempts(String itemId, Object[]... moves) {
        ObjectNode answers = GameStore.JSON.createObjectNode();
        ArrayNode list = answers.putObject("attempts").putArray(itemId);
        for (Object[] move : moves) {
            ObjectNode attempt = list.addObject();
            if (move[0] == null) attempt.putNull("word");
            else attempt.put("word", (String) move[0]);
            attempt.put("status", (String) move[1]).put("atMs", ((Number) move[2]).longValue());
        }
        return answers;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tirages

    @Test
    void laMoissonTireLesLettresDUnMotDuLexiqueEtFigeSesMots() {
        List<Item> items = LetterGames.draw(GameRules.LETTERS, List.of(a1()), null, List.of(), Lexicon.Extras.NONE, 1, 1,
                new Random(3));
        assertNotNull(items);
        assertEquals(1, items.size());
        Item item = items.get(0);
        assertEquals("l1", item.id());
        assertEquals("Kartoffel", item.sentence(), "seul mot de 7 à 9 lettres du cours");
        assertTrue(item.context().length() >= 9 && item.context().length() <= LetterGames.DRAW_LETTERS);
        assertFalse(item.context().startsWith("kartoffel"), "lettres mêlées");
        int[] draw = Lexicon.counts(item.context());
        List<String> words = LetterGames.words(item).stream().map(Entry::word).toList();
        assertTrue(words.containsAll(List.of("Kartoffel", "Tafel", "Karte", "Tor", "Ort", "Rat", "Tal", "kalt", "elf", "rot")),
                words.toString());
        for (Entry entry : LetterGames.words(item)) {
            assertTrue(Lexicon.within(Lexicon.counts(Lexicon.letters(entry.word())), draw), entry.word());
        }
        assertEquals("Kartoffel", words.get(0), "le plus long d'abord");
        assertEquals("die", LetterGames.words(item).get(0).article());
        assertFalse(words.contains("Straße"), "pas de ß dans le tirage");
    }

    @Test
    void sansMotAssezLongNiAssezDeMotsLeJeuNeSeJouePas() {
        GamePools.Pool small = StadtLandFlussTest.pool("A1", List.of(word("m1", "Tor", "das", null, "noun", "le but"),
                word("m1", "Ort", "der", null, "noun", "le lieu")));
        assertNull(LetterGames.draw(GameRules.LETTERS, List.of(small), null, List.of(), Lexicon.Extras.NONE, 1, 1, new Random(1)));
        assertFalse(LetterGames.available(GameRules.LONGEST, List.of(small), null, List.of(), Lexicon.Extras.NONE));
        assertTrue(LetterGames.available(GameRules.LETTERS, List.of(a1()), null, List.of(), Lexicon.Extras.NONE));
        // Mots déjà vus : le mot de base en est un (les autres mots du cours restent acceptés).
        Set<String> seen = Set.of(SortGames.key(a1(), a1().words().get(1)));
        assertNull(LetterGames.draw(GameRules.LETTERS, List.of(a1()), seen, List.of(), Lexicon.Extras.NONE, 1, 1, new Random(1)),
                "Kartoffel pas encore vu : pas de mot de base");
        Set<String> kartoffel = Set.of(SortGames.key(a1(), a1().words().get(0)));
        assertNotNull(LetterGames.draw(GameRules.LETTERS, List.of(a1()), kartoffel, List.of(), Lexicon.Extras.NONE, 1, 1,
                new Random(1)));
    }

    @Test
    void lettresMeleesTireDesMotsVusAvecLeurTraductionPourIndice() {
        List<Item> items = LetterGames.draw(GameRules.ANAGRAMS, List.of(a1()), null, List.of(), Lexicon.Extras.NONE, 5, 3,
                new Random(5));
        assertNotNull(items);
        assertEquals(5, items.size());
        for (Item item : items) {
            assertNotNull(item.translation());
            String target = Lexicon.letters(LetterGames.words(item).get(0).word());
            assertEquals(target.length(), item.context().length());
            assertTrue(target.length() >= LetterGames.ANAGRAM_MIN && target.length() <= LetterGames.ANAGRAM_MAX);
            assertFalse(item.context().equals(target), "lettres mêlées");
            GameRules.ItemView view = GameRules.view(GameRules.ANAGRAMS, item);
            assertNull(view.word(), "jamais le mot attendu");
            assertNull(view.grid());
            assertEquals(item.translation(), view.translation());
            assertEquals(item.context(), view.context());
        }
        assertEquals(List.of(5, 8, 12), LevelDraws.LENGTHS.stream().map(length -> LevelDraws.count(GameRules.ANAGRAMS, length)).toList());
        assertEquals(List.of(3, 5, 8), LevelDraws.LENGTHS.stream().map(length -> LevelDraws.count(GameRules.LONGEST, length)).toList());
        assertEquals(List.of(1, 1, 1), LevelDraws.LENGTHS.stream().map(length -> LevelDraws.count(GameRules.LETTERS, length)).toList());
    }

    @Test
    void chaqueJeuDeLettresSeTireSurToutLeNiveauEnDirectEtPourUnDefi() {
        GamePools.Pool pool = a1();
        for (String game : LetterGames.GAMES) {
            LevelDraws.Draw draw = LevelDraws.draw(game, LevelDraws.SHORT, pool, List.of(), new Random(11));
            assertNotNull(draw, game);
            assertTrue(draw.sources().isEmpty());
            assertTrue(draw.items().size() >= LetterGames.minimum(game), game);
        }
        assertTrue(LevelDraws.availableGames(pool).containsAll(List.of(GameRules.LETTERS, GameRules.ANAGRAMS)));
        LiveRaceStore.Draw live = LiveRaceContent.draw(GameRules.LETTERS, pool, "A1", 7L);
        assertEquals(1, live.items().size());
        LiveRaceStore.Draw again = LiveRaceContent.draw(GameRules.LETTERS, pool, "A1", 7L);
        assertEquals(live.items().get(0).context(), again.items().get(0).context(), "même tirage pour tous les joueurs");
        DailyService.PreviewItem preview = LetterGames.preview(GameRules.LETTERS, live.items().get(0));
        assertTrue(preview.label().matches("[A-ZÄÖÜß]( [A-ZÄÖÜß])+"), preview.label());
        assertTrue(preview.detail().startsWith("Le plus long : die Kartoffel"), preview.detail());
        assertEquals(1, DailyRules.minimum(GameRules.LETTERS));
        assertEquals("Moisson de mots", DailyRules.GAME_NAMES.get(GameRules.LETTERS));
        assertEquals("Lettres mêlées", LiveRaceRules.NAMES.get(GameRules.ANAGRAMS));
        assertTrue(DailyRules.GAMES.containsAll(LetterGames.GAMES));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Validation

    @Test
    void laValidationIgnoreMajusculesEtArticleEtSuitLesLettresDuTirage() {
        Item item = kartoffel();
        assertEquals(LetterGames.ACCEPTED, LetterGames.judge(GameRules.LETTERS, item, "tafel").status());
        assertEquals(LetterGames.ACCEPTED, LetterGames.judge(GameRules.LETTERS, item, " TAFEL ").status());
        Judgement article = LetterGames.judge(GameRules.LETTERS, item, "der Tafel");
        assertEquals(LetterGames.ACCEPTED, article.status(), "article facultatif");
        assertEquals("Attention à l’article : die Tafel.", article.note());
        assertNull(LetterGames.judge(GameRules.LETTERS, item, "die Tafel").note());
        assertEquals(LetterGames.EMPTY, LetterGames.judge(GameRules.LETTERS, item, "  ").status());
        assertEquals(LetterGames.EMPTY, LetterGames.judge(GameRules.LETTERS, item, "die").status());
        assertEquals(LetterGames.SHORT, LetterGames.judge(GameRules.LETTERS, item, "ab").status());
        assertEquals(LetterGames.WRONG_LETTERS, LetterGames.judge(GameRules.LETTERS, item, "Ofen").status(), "pas de n");
        assertEquals(LetterGames.WRONG_LETTERS, LetterGames.judge(GameRules.LETTERS, item, "Torte").status(), "un seul t");
        assertEquals(LetterGames.WRONG_LETTERS, LetterGames.judge(GameRules.LETTERS, item, "Ta-fel").status());
        Judgement unknown = LetterGames.judge(GameRules.LETTERS, item, "Falte");
        assertEquals(LetterGames.UNKNOWN, unknown.status(), "se forme, mais n'est pas au lexique");
        assertTrue(LetterGames.reportable(unknown));
        assertFalse(LetterGames.reportable(LetterGames.judge(GameRules.LETTERS, item, "Ofen")));
    }

    @Test
    void aeOeUeSsSeLisentCommeAeOeUeSzSeulementQuandLeTirageALaLettre() {
        int[] baer = Lexicon.counts("bär");
        assertTrue(Lexicon.fits("baer", baer, false), "ae pour ä");
        assertTrue(Lexicon.fits("bär", baer, true));
        assertFalse(Lexicon.fits("bar", Lexicon.counts("bär"), false), "ä est une lettre à part entière");
        assertTrue(Lexicon.fits("strasse", Lexicon.counts("straße"), true), "ss pour ß");
        assertFalse(Lexicon.fits("straße", Lexicon.counts("strasse"), true), "ß n'est pas dans le tirage");
        assertTrue(Lexicon.same("strasse", "straße"));
        assertTrue(Lexicon.same("baer", "bär"));
        assertFalse(Lexicon.same("bar", "bär"));
        Item item = harvest("rbäetn", new Entry("Bär", "der", null, "l’ours", null), new Entry("Bären", "die", null, "l’ours", "der Bär"));
        assertEquals("Bär", LetterGames.judge(GameRules.LETTERS, item, "baer").entry().word());
        assertEquals("Bären", LetterGames.judge(GameRules.LETTERS, item, "BAEREN").entry().word());
        // Pas de « a » ni de « e » en trop : « baer » se lit avec le ä du tirage.
        assertEquals(LetterGames.WRONG_LETTERS, LetterGames.judge(GameRules.LETTERS, harvest("rbätn"), "baeren").status());
    }

    @Test
    void lesPointsDependentDeLaLongueur() {
        assertEquals(List.of(0, 10, 20, 30, 40, 60, 80, 100, 100), List.of(2, 3, 4, 5, 6, 7, 8, 9, 10).stream()
                .map(LetterGames::harvestPoints).toList());
        assertEquals(90 + 30, LetterGames.longestPoints(9, 9), "le plus long possible : 30 points de plus");
        assertEquals(50, LetterGames.longestPoints(5, 9));
        Item item = kartoffel();
        assertEquals(100 + 30 + 30 + 10 + 10, LetterGames.maxScore(GameRules.LETTERS, List.of(item)));
        GameRules.RulesView rules = GameRules.rules(GameRules.LETTERS, List.of(item));
        assertEquals(120, rules.timeLimitSeconds());
        assertEquals(Integer.valueOf(120), GameRules.timeLimitSeconds(GameRules.LETTERS));
        Instant start = Instant.parse("2026-12-23T10:00:00Z");
        assertEquals(start.plusSeconds(135), GameRules.expiresAt(GameRules.LETTERS, start));
        assertEquals(start.plus(GameRules.UNTIMED), GameRules.expiresAt(GameRules.ANAGRAMS, start));
        GameRules.ItemView view = GameRules.view(GameRules.LETTERS, item);
        assertEquals(5, view.goal(), "mots possibles");
        assertNull(view.grid(), "jamais les mots acceptés");
        assertNull(view.translation());
        assertEquals(9, GameRules.view(GameRules.LONGEST, item).goal(), "lettres du plus long mot possible");
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Coups et bilan

    @Test
    void laMoissonGardeChaqueMotUneFoisEtRefuseApresLeTemps() {
        Item item = kartoffel();
        Turn first = LetterGames.turn(GameRules.LETTERS, item, null, "Tafel", 5_000);
        assertTrue(first.kept());
        assertTrue(first.correct());
        assertEquals(30, first.points());
        assertEquals("die Tafel", first.proposal().word());
        JsonNode list = attempts("l1", new Object[] {"Tafel", LetterGames.ACCEPTED, 5_000}).path("attempts").path("l1");
        Turn again = LetterGames.turn(GameRules.LETTERS, item, list, "TAFEL", 6_000);
        assertFalse(again.kept(), "déjà trouvé : pas gardé");
        assertEquals(LetterGames.FOUND, again.proposal().status());
        Turn typo = LetterGames.turn(GameRules.LETTERS, item, list, "Ofen", 7_000);
        assertFalse(typo.kept(), "faute de frappe : pas gardée");
        Turn unknown = LetterGames.turn(GameRules.LETTERS, item, list, "Falte", 8_000);
        assertTrue(unknown.kept(), "gardé pour un signalement");
        assertEquals(Boolean.TRUE, unknown.proposal().reportable());
        WebApplicationException late = assertThrows(WebApplicationException.class,
                () -> LetterGames.turn(GameRules.LETTERS, item, list, "Karte", 121_000));
        assertEquals(409, late.getResponse().getStatus());
        assertThrows(WebApplicationException.class, () -> LetterGames.turn(GameRules.LETTERS, item, list, " ", 9_000));
    }

    @Test
    void leBilanDeLaMoissonRejoueLesCoupsGardes() {
        Item item = kartoffel();
        JsonNode answers = attempts("l1", new Object[] {"Tafel", "accepted", 5_000}, new Object[] {"tafel", "accepted", 6_000},
                new Object[] {"Falte", "unknown", 7_000}, new Object[] {"die Kartoffel", "accepted", 9_000},
                new Object[] {"rot", "accepted", 125_000});
        GameRules.Outcome outcome = LetterGames.outcome(GameRules.LETTERS, List.of(item), answers, 30_000L, 30_000L);
        assertEquals(30 + 100, outcome.score(), "Tafel une fois, Kartoffel ; rot après le temps");
        assertEquals(2, outcome.correct());
        assertEquals(5, outcome.total());
        assertEquals(180, outcome.maxScore());
        assertTrue(outcome.flags().contains(GameRules.LATE));
        GameRules.Detail detail = outcome.details().get(0);
        assertEquals("die Kartoffel", detail.expected());
        assertEquals(3, detail.words().size(), "Tafel, Falte, Kartoffel");
        assertEquals(Boolean.TRUE, detail.reportable());
        assertEquals(5, detail.answers().size());
        assertEquals(Boolean.TRUE, detail.answers().get(0).found());
        assertEquals(100, detail.answers().get(0).points());
        assertNull(detail.answers().get(1).found(), "Karte pas trouvée");
        LiveRaceRules.Progress progress = LiveRaceRules.progress(GameRules.LETTERS, List.of(item), answers, 30_000);
        assertEquals(2, progress.correct());
        assertEquals(130, progress.score());
        assertEquals(5, LiveRaceRules.total(GameRules.LETTERS, List.of(item)));
    }

    @Test
    void motFleuveUnMotParTirageEtLePlusLongRapporteUnBonus() {
        Item item = new Item("l1", null, null, null, null, null, null, null, null, null, "Kartoffel", null, null, null,
                GameRules.LONGEST, "ftkaoerlf", null, GridGames.Grid.words(List.of(KARTOFFEL, KARTE, TAFEL, TOR, ROT)));
        Turn best = LetterGames.turn(GameRules.LONGEST, item, null, "kartoffel", 10_000);
        assertEquals(120, best.points());
        assertEquals("die Kartoffel", best.solution());
        Turn typo = LetterGames.turn(GameRules.LONGEST, item, null, "Ofen", 10_000);
        assertFalse(typo.kept());
        assertEquals(1, typo.attemptsLeft());
        Turn pass = LetterGames.turn(GameRules.LONGEST, item, null, null, 40_000);
        assertTrue(pass.kept(), "temps écoulé : le tirage se clôt");
        assertEquals(LetterGames.PASS, pass.proposal().status());
        JsonNode answered = attempts("l1", new Object[] {"Karte", "accepted", 10_000});
        assertTrue(LetterGames.closed(GameRules.LONGEST, answered.path("attempts").path("l1")));
        assertThrows(WebApplicationException.class,
                () -> LetterGames.turn(GameRules.LONGEST, item, answered.path("attempts").path("l1"), "Tafel", 12_000));
        GameRules.Outcome outcome = LetterGames.outcome(GameRules.LONGEST, List.of(item), answered, 12_000L, 12_000L);
        assertEquals(50, outcome.score());
        assertEquals(120, outcome.maxScore());
        assertEquals("Karte", outcome.details().get(0).given());
        assertEquals("die Kartoffel", outcome.details().get(0).expected());
    }

    @Test
    void lettresMeleesDeuxEssaisEtToutAutreMotDesMemesLettres() {
        Item item = new Item("l1", null, "das", "le but", "en le but", "noun", null, null, null, null, "das Tor", null, null,
                null, "noun", "rot", null, GridGames.Grid.words(List.of(TOR, ROT, new Entry("Ort", "der", null, "le lieu", null))));
        Turn other = LetterGames.turn(GameRules.ANAGRAMS, item, null, "Ort", 3_000);
        assertTrue(other.correct(), "un autre mot du lexique fait des mêmes lettres");
        assertEquals(20, other.points());
        assertEquals("das Tor", other.solution());
        assertEquals(LetterGames.WRONG_LETTERS, LetterGames.judge(GameRules.ANAGRAMS, item, "to").status(),
                "toutes les lettres");
        Turn wrong = LetterGames.turn(GameRules.ANAGRAMS, item, null, "Rto", 3_000);
        assertTrue(wrong.kept());
        assertEquals(1, wrong.attemptsLeft());
        assertNull(wrong.solution());
        JsonNode first = attempts("l1", new Object[] {"Rto", "unknown", 3_000});
        Turn second = LetterGames.turn(GameRules.ANAGRAMS, item, first.path("attempts").path("l1"), "tor", 6_000);
        assertEquals(10, second.points(), "second essai");
        JsonNode both = attempts("l1", new Object[] {"Rto", "unknown", 3_000}, new Object[] {"tor", "accepted", 6_000});
        GameRules.Outcome outcome = LetterGames.outcome(GameRules.ANAGRAMS, List.of(item), both, 6_000L, 6_000L);
        assertEquals(10, outcome.score());
        assertEquals(1, outcome.correct());
        assertEquals(20, outcome.maxScore());
        assertEquals(Boolean.TRUE, outcome.details().get(0).reportable(), "Rto peut se signaler");
        JsonNode passed = attempts("l1", new Object[] {null, "pass", 3_000});
        assertTrue(LetterGames.closed(GameRules.ANAGRAMS, passed.path("attempts").path("l1")));
        assertEquals(0, LetterGames.outcome(GameRules.ANAGRAMS, List.of(item), passed, 3_000L, 3_000L).score());
        GameRules.ItemView view = LetterGames.view(GameRules.ANAGRAMS, item);
        assertEquals("das", view.article());
        assertEquals("noun", view.kind());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Lexique

    static Lexicon.Row row(String level, String word, String article, String part, String source, String state,
                           List<String> themes) {
        return new Lexicon.Row(UUID.randomUUID(), level, word, article, null, part, "trad " + word, null, themes, source, state,
                Instant.parse("2026-12-23T10:00:00Z"));
    }

    @Test
    void lesMotsDeLEquipeEtDesSignalementsComptentEtUnMotMasqueNonPlus() {
        Lexicon.Extras extras = new Lexicon.Extras(List.of(
                row("A1", "Falte", "die", "noun", Lexicon.REPORT, Lexicon.ACTIVE, List.of()),
                row("A1", "Tafel", "die", "noun", Lexicon.COURSE, Lexicon.HIDDEN, List.of()),
                row("B1", "Lotte", "die", "noun", Lexicon.TEAM, Lexicon.ACTIVE, List.of()),
                row("A1", "Kerl", "der", "noun", Lexicon.TEAM, Lexicon.HIDDEN, List.of())));
        List<Item> items = LetterGames.draw(GameRules.LETTERS, List.of(a1()), null, List.of(), extras, 1, 1, new Random(3));
        assertNotNull(items);
        List<String> words = LetterGames.words(items.get(0)).stream().map(Entry::word).toList();
        assertTrue(words.contains("Falte"), "signalement accepté");
        assertFalse(words.contains("Tafel"), "mot des cours masqué");
        assertFalse(words.contains("Lotte"), "mot d'un niveau plus haut");
        assertFalse(words.contains("Kerl"), "mot masqué de l'équipe");
        List<Lexicon.Word> all = Lexicon.words(List.of(a1()), null, extras, "A1", true);
        assertTrue(all.stream().anyMatch(word -> "Tafel".equals(word.word()) && Lexicon.HIDDEN.equals(word.state())));
        assertTrue(all.stream().anyMatch(word -> "Kerl".equals(word.word())));
        assertTrue(extras.knows("falte", "A1"));
        assertFalse(extras.knows("Lotte", "A1"));
    }

    @Test
    void lesFormesDonneesParLesCoursSeulement() {
        GamePools.Verb verb = new GamePools.Verb("fahren", false, false, null, "sein", "gefahren", "fuhr",
                Map.of("ich", "fahre", "du", "fährst", "er", "fährt"));
        List<String> forms = Lexicon.courseForms("fahren", null, verb);
        assertTrue(forms.containsAll(List.of("fahren", "gefahren", "fuhr", "fahre", "fährst", "fährt")));
        assertEquals(List.of("Haus", "Häuser"), Lexicon.courseForms("Haus", "Häuser", null));
        assertNull(Lexicon.plural("(kein Plural)"));
        assertNull(Lexicon.plural("-"));
        assertEquals("Häuser", Lexicon.plural("die Häuser"));
        assertNull(Lexicon.letters("Ta-fel"));
        assertEquals("straße", Lexicon.letters("STRAẞE"));
        assertEquals(List.of("food", "city"), Lexicon.themes(List.of("city", "inconnu", "food")));
    }

    @Test
    void stadtLandFlussAccepteLesMotsDuLexiqueDeLaColonne() {
        Item column = Item.grid("Essen und Trinken", "Manger et boire", "Food and drink", "food", "K", null,
                GridGames.Grid.words(List.of(StadtLandFlussTest.KAFFEE), List.of(new Entry("Keks", "der", "Kekse", "le biscuit", null))))
                .withId("k1");
        assertEquals(StadtLandFluss.ACCEPTED, StadtLandFluss.judge(column, "Keks").status(), "3 bis : mot du lexique");
        assertEquals(StadtLandFluss.ACCEPTED, StadtLandFluss.judge(column, "die Kekse").status());
        assertEquals(StadtLandFluss.NEAR, StadtLandFluss.judge(column, "Kekz").status());
        StadtLandFluss.Judgement unknown = StadtLandFluss.judge(column, "Kirsche");
        assertEquals(StadtLandFluss.UNKNOWN, unknown.status());
        assertTrue(StadtLandFluss.reportable(unknown));
        assertFalse(StadtLandFluss.reportable(StadtLandFluss.judge(column, "Apfel")), "autre lettre");
        assertEquals(List.of("der Kaffee", "der Keks"), StadtLandFluss.answers(column).stream().map(GridGames.GridWord::text).toList());
        assertEquals("Keks", StadtLandFluss.bare("der Keks"));
    }

    @Test
    void leTirageDeStadtLandFlussAjouteLesMotsDuThemeEtRetireLesMotsMasques() {
        GamePools.Pool pool = StadtLandFlussTest.a1();
        GamePools.Word hidden = pool.words().get(0);
        Lexicon.Extras extras = new Lexicon.Extras(List.of(
                row("A1", hidden.word(), hidden.article(), "noun", Lexicon.COURSE, Lexicon.HIDDEN, List.of()),
                row("A1", "Zzzwort", "das", "noun", Lexicon.TEAM, Lexicon.ACTIVE, List.of("food", "home", "city", "travel", "people"))));
        List<Item> items = GridGames.draw(GameRules.CATEGORIES, List.of(pool), null, List.of(), extras, 5, 4, new Random(2));
        assertNotNull(items);
        for (Item item : items) {
            assertTrue(item.grid().words().stream().noneMatch(entry -> entry.word().equals(hidden.word())
                    && java.util.Objects.equals(entry.article(), hidden.article())), "mot masqué retiré");
            boolean z = "Z".equals(item.context());
            assertEquals(z, item.grid().extra().stream().anyMatch(entry -> "Zzzwort".equals(entry.word())),
                    "mot du lexique dans la colonne de sa lettre seulement");
        }
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Signalements

    private static GameStore.RoundRow round(String game, String result) throws Exception {
        return new GameStore.RoundRow(UUID.randomUUID(), UUID.randomUUID(), game, "de", null, null, 1L, List.of(), "finished",
                null, null, null, null, null, null, null, null, null, GameStore.JSON.readTree(result), List.of(), null);
    }

    @Test
    void seulUnMotRefuseDansLaCorrectionEnregistreeSeSignale() throws Exception {
        GameStore.RoundRow slf = round(GameRules.CATEGORIES, """
                {"details": [{"itemId": "k1", "correct": false, "given": "der Kirsche", "reportable": true},
                             {"itemId": "k2", "correct": true, "given": "Kaffee"}]}
                """);
        assertEquals("Kirsche", LexiconService.refused(slf, "k1", "kirsche"));
        assertNull(LexiconService.refused(slf, "k2", "Kaffee"), "mot accepté");
        assertNull(LexiconService.refused(slf, "k1", "Kiwi"), "autre mot que celui écrit");
        GameStore.RoundRow letters = round(GameRules.LETTERS, """
                {"details": [{"itemId": "l1", "correct": true, "words": [
                  {"text": "Tafel", "status": "accepted"}, {"text": "Falte", "status": "unknown", "reportable": true}]}]}
                """);
        assertEquals("Falte", LexiconService.refused(letters, "l1", "FALTE"));
        assertNull(LexiconService.refused(letters, "l1", "Tafel"));
        assertNull(LexiconService.refused(letters, "l9", "Falte"));
        Lexicon.Extras known = new Lexicon.Extras(List.of(row("A1", "Falte", "die", "noun", Lexicon.REPORT, Lexicon.ACTIVE,
                List.of())));
        assertTrue(LexiconService.known(known, "falte", null));
        assertFalse(LexiconService.known(known, "falte", "food"), "pas encore dans cette colonne");
    }

    @Test
    void lEquipeEcritUnMotVerifie() {
        LexiconService.WordRequest ok = new LexiconService.WordRequest("A2", " Keks ", "der", "Kekse", null, "le biscuit",
                "biscuit", List.of("food"));
        Lexicon.Row row = LexiconService.checked(ok, Lexicon.TEAM, Lexicon.ACTIVE);
        assertEquals("Keks", row.word());
        assertEquals("noun", row.partOfSpeech());
        assertEquals(List.of("food"), row.themes());
        for (LexiconService.WordRequest bad : List.of(
                new LexiconService.WordRequest("A7", "Keks", "der", null, null, "le biscuit", null, null),
                new LexiconService.WordRequest("A2", "der Keks", "der", null, null, "le biscuit", null, null),
                new LexiconService.WordRequest("A2", "Keks1", "der", null, null, "le biscuit", null, null),
                new LexiconService.WordRequest("A2", "Keks", "den", null, null, "le biscuit", null, null),
                new LexiconService.WordRequest("A2", "schnell", null, null, "adjective", "rapide", null, List.of("food")),
                new LexiconService.WordRequest("A2", "Keks", "der", null, "verb", "le biscuit", null, null),
                new LexiconService.WordRequest("A2", "Keks", "der", null, null, " ", null, null),
                new LexiconService.WordRequest("A2", "Keks", "der", null, null, "le biscuit", null, List.of("inconnu")))) {
            WebApplicationException error = assertThrows(WebApplicationException.class,
                    () -> LexiconService.checked(bad, Lexicon.TEAM, Lexicon.ACTIVE), bad.toString());
            assertEquals(400, error.getResponse().getStatus());
        }
        assertEquals(6, LexiconService.REASONS.size());
        assertTrue(LexiconService.REASONS.containsKey("column"));
    }
}
