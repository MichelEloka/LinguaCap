package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GridGames.Cell;
import org.linguacap.learning.GridGames.CellCheck;
import org.linguacap.learning.GridGames.Grid;
import org.linguacap.learning.GridGames.Header;
import org.linguacap.learning.GridGames.Line;
import org.linguacap.learning.GridGames.TableCheck;

/**
 * Jeux de grille (EVO-159) : correction case par case (majuscules, ä/ae, politesse, terminaisons), bilan et avancement
 * d'après les tableaux corrigés, vue sans corrigé, règles et durées, tirages de tout le niveau et des défis.
 */
class GridGamesTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    /** Petit tableau : pronoms au datif (une case donnée), adjectif (terminaison), politesse. */
    static Item table() {
        List<Line> rows = List.of(
                new Line("ich", "je", List.of(Cell.shown("c1", "ich"), Cell.ask("c2", null, "mir", "Datif de ich : mir."))),
                new Line("Sie", "vous (politesse)", List.of(Cell.shown("c3", "Sie"), Cell.ask("c4", null, "Ihnen",
                        "Datif de Sie : Ihnen."))),
                new Line("Dativ", "datif", List.of(Cell.ask("c5", "dem grün", "en", "Après der, die, das : -en."),
                        Cell.ask("c6", null, "für", "für + accusatif."))));
        return Item.grid("Personalpronomen", "pronoms personnels", "personal pronouns", GridDeclension.PRONOUN, null,
                "Datif : mir, dir, ihm.", Grid.table(List.of(new Header("Nominativ", "nominatif"), new Header("Dativ", "datif")),
                        rows)).withId("k1");
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Correction

    @Test
    void chaqueCaseEstCorrigeeAvecSaFormeJusteEtSaRegle() {
        TableCheck check = GridGames.check(table(), Map.of("c2", "mir", "c4", "Ihnen", "c5", "en", "c6", "fuer"));
        assertTrue(check.correct());
        assertEquals(4, check.right());
        assertEquals(4, check.cells(), "les cases données ne comptent pas");
        assertTrue(check.checks().stream().allMatch(CellCheck::correct));
        assertTrue(check.checks().stream().allMatch(cell -> cell.note() == null));

        TableCheck wrong = GridGames.check(table(), Map.of("c2", "mich", "c5", "e"));
        assertFalse(wrong.correct());
        assertEquals(0, wrong.right());
        CellCheck mich = wrong.checks().get(0);
        assertEquals("c2", mich.id());
        assertEquals("mir", mich.expected());
        assertEquals("mich", mich.given());
        assertEquals("Datif de ich : mir.", mich.note());
        assertNull(wrong.checks().get(1).given(), "case vide : fausse, sans texte");
    }

    @Test
    void majusculesUmlautsEtTraitDUnion() {
        assertTrue(GridGames.cellCorrect("mir", "Mir", false));
        assertTrue(GridGames.cellCorrect("für", "fuer", false));
        assertTrue(GridGames.cellCorrect("Straße", "strasse", false));
        assertTrue(GridGames.cellCorrect("en", "-en", true), "terminaison écrite avec un trait d’union");
        assertFalse(GridGames.cellCorrect("en", "-en", false));
        assertTrue(GridGames.cellCorrect("hat gelernt", "hat  gelernt", false), "espaces réduits");
        assertTrue(GridGames.cellCorrect("lerne", "lerne.", false), "ponctuation finale ignorée");
        assertFalse(GridGames.cellCorrect("lerne", "lernen", false));
        assertFalse(GridGames.cellCorrect("lerne", "", false));
        assertFalse(GridGames.cellCorrect("lerne", null, false));
        // Politesse : la majuscule compte, la remarque le dit.
        assertFalse(GridGames.cellCorrect("Ihnen", "ihnen", false));
        assertTrue(GridGames.cellCorrect("ihnen", "Ihnen", false), "ihnen (eux) en tête de phrase : toléré");
        TableCheck polite = GridGames.check(table(), Map.of("c4", "ihnen"));
        assertEquals("Forme de politesse : toujours avec une majuscule.", polite.checks().get(1).note());
        assertTrue(GridGames.polite("Ihren"));
        assertFalse(GridGames.polite("ihren"));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Vue, règles

    @Test
    void laVueNeMontreNiLesReponsesNiLesRegles() throws Exception {
        JsonNode view = JSON.valueToTree(GameRules.view(GameRules.DECLENSION, table()));
        JsonNode rows = view.path("grid").path("rows");
        assertEquals(3, rows.size());
        JsonNode given = rows.get(0).path("cells").get(0);
        assertEquals("ich", given.path("answer").asText());
        assertTrue(given.path("given").asBoolean());
        JsonNode input = rows.get(0).path("cells").get(1);
        assertEquals("c2", input.path("id").asText());
        assertFalse(input.has("answer"));
        assertFalse(input.has("note"));
        assertEquals("dem grün", rows.get(2).path("cells").get(0).path("before").asText());
        assertFalse(view.toString().contains("Ihnen"), view.toString());
        assertFalse(view.toString().contains("Datif de"), "aucune règle avant la correction");
        assertFalse(view.has("explanation"));
        // Stadt, Land, Fluss : la colonne et la lettre, jamais ses réponses.
        Item column = StadtLandFlussTest.food();
        JsonNode slf = JSON.valueToTree(GameRules.view(GameRules.CATEGORIES, column));
        assertEquals("Essen und Trinken", slf.path("word").asText());
        assertEquals("K", slf.path("context").asText());
        assertEquals("food", slf.path("kind").asText());
        assertFalse(slf.has("grid"));
        assertFalse(slf.toString().contains("Käse"));
    }

    @Test
    void reglesDureesEtPointsAuPlus() {
        GameRules.RulesView categories = GameRules.rules(GameRules.CATEGORIES, List.of(StadtLandFlussTest.food(),
                StadtLandFlussTest.food()));
        assertEquals(20, categories.maxScore());
        assertEquals(120, categories.timeLimitSeconds());
        assertNull(categories.attempts());
        GameRules.RulesView tables = GameRules.rules(GameRules.DECLENSION, List.of(table(), table()));
        assertEquals(80, tables.maxScore(), "10 points par case à remplir");
        assertEquals(1, tables.attempts(), "un tableau se corrige une fois");
        assertNull(tables.timeLimitSeconds());
        assertEquals(120, GameRules.timeLimitSeconds(GameRules.CATEGORIES));
        assertNull(GameRules.timeLimitSeconds(GameRules.CONJUGATION));
        Instant start = Instant.parse("2026-12-23T10:00:00Z");
        assertEquals(start.plusSeconds(135), GameRules.expiresAt(GameRules.CATEGORIES, start), "120 s et 15 s de grâce");
        assertTrue(GameRules.checked(GameRules.CONJUGATION));
        assertTrue(GameRules.checked(GameRules.DECLENSION));
        assertFalse(GameRules.checked(GameRules.CATEGORIES), "les mots partent à la fin");
        assertTrue(GameRules.ROUND_GAMES.containsAll(GridGames.GAMES));
        assertTrue(LiveRaceRules.GAMES.containsAll(GridGames.GAMES));
        assertTrue(DailyRules.GAMES.containsAll(GridGames.GAMES));
        assertEquals(java.time.Duration.ofSeconds(120), LiveRaceRules.limit(GameRules.CATEGORIES));
        assertEquals(8, LiveRaceRules.total(GameRules.DECLENSION, List.of(table(), table())));
        assertEquals(5, LiveRaceRules.itemCount(GameRules.CATEGORIES));
        assertEquals(4, LiveRaceRules.itemCount(GameRules.CONJUGATION));
        assertEquals(3, LiveRaceRules.itemCount(GameRules.DECLENSION));
        assertEquals("Stadt, Land, Fluss", LiveRaceRules.NAMES.get(GameRules.CATEGORIES));
        assertEquals("Conjugaison", DailyRules.GAME_NAMES.get(GameRules.CONJUGATION));
        assertEquals(4, DailyRules.minimum(GameRules.CATEGORIES));
        assertEquals(2, DailyRules.minimum(GameRules.DECLENSION));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Bilan et avancement

    private static JsonNode attempts(Map<String, Map<String, Object>> byItem) {
        ObjectNode root = JSON.createObjectNode();
        ObjectNode attempts = root.putObject("attempts");
        byItem.forEach((itemId, attempt) -> {
            ArrayNode list = attempts.putArray(itemId);
            list.add(JSON.valueToTree(attempt));
        });
        return root;
    }

    @Test
    void leBilanCompteLesCasesJustesDesTableauxCorriges() {
        Item k1 = table();
        Item k2 = table().withId("k2");
        Map<String, Map<String, Object>> byItem = new LinkedHashMap<>();
        byItem.put("k1", Map.of("correct", true, "right", 4, "atMs", 20_000,
                "cells", Map.of("c2", "mir", "c4", "Ihnen", "c5", "en", "c6", "für")));
        byItem.put("k2", Map.of("correct", false, "right", 1, "atMs", 45_000, "cells", Map.of("c2", "mir", "c4", "ihnen")));
        GameRules.Outcome outcome = GridGames.tableOutcome(GameRules.DECLENSION, List.of(k1, k2), attempts(byItem), 50_000L, 50_200);
        assertEquals(50, outcome.score());
        assertEquals(80, outcome.maxScore());
        assertEquals(5, outcome.correct());
        assertEquals(8, outcome.total());
        assertTrue(outcome.details().get(0).correct());
        assertEquals(40, outcome.details().get(0).points());
        assertFalse(outcome.details().get(1).correct());
        assertEquals(10, outcome.details().get(1).points());
        assertEquals(4, outcome.details().get(1).cells().size());
        // Tableau jamais corrigé : toutes ses cases fausses.
        GameRules.Outcome none = GridGames.tableOutcome(GameRules.DECLENSION, List.of(k1), JSON.createObjectNode(), 10_000L, 10_000);
        assertEquals(0, none.score());
        assertEquals(40, none.maxScore());
    }

    @Test
    void enDirectLAvancementSuitLesTableauxCorriges() {
        Map<String, Map<String, Object>> byItem = new LinkedHashMap<>();
        byItem.put("k2", Map.of("correct", false, "right", 3, "atMs", 40_000, "cells", Map.of()));
        byItem.put("k1", Map.of("correct", true, "right", 4, "atMs", 20_000, "cells", Map.of()));
        LiveRaceRules.Progress progress = LiveRaceRules.progress(GameRules.DECLENSION, List.of(table(), table().withId("k2")),
                attempts(byItem), 45_000);
        assertEquals(8, progress.answered(), "cases des tableaux corrigés");
        assertEquals(7, progress.correct());
        assertEquals(70, progress.score());
        assertEquals(0, progress.streak(), "le dernier tableau corrigé a une faute");
        assertEquals(Boolean.FALSE, progress.last());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tirages : tout le niveau, défis

    /** Réservoir d'un niveau avec les noms des colonnes, des verbes et des adjectifs (vrais mots des cours). */
    static GamePools.Pool full(String level) {
        // Noms des déclinaisons d'abord (avec leurs pluriels), puis ceux des colonnes.
        List<GamePools.Word> words = new ArrayList<>(GridDeclensionTest.pool(level).words());
        words.addAll(StadtLandFlussTest.a1().words());
        words.addAll(GridConjugationTest.a1Verbs());
        words.add(GridDeclensionTest.adjective("neu", "neuf"));
        words.add(GridDeclensionTest.adjective("kalt", "froid"));
        return new GamePools.Pool(1, UUID.nameUUIDFromBytes(("full" + level).getBytes()), "de", level, "2026-12-23T10:00:00Z",
                new GamePools.Counts(2, words.size(), 0, 0, 0, 0, 0, 0, 0, 0),
                List.of(new GamePools.ModuleRef("m1", "Module 1", 1), new GamePools.ModuleRef("m2", "Module 2", 2)), words,
                List.of());
    }

    @Test
    void chaqueJeuDeGrilleSeTireSurToutLeNiveauAChaqueLongueur() {
        GamePools.Pool pool = full("B1");
        for (String length : LevelDraws.LENGTHS) {
            for (String game : GridGames.GAMES) {
                LevelDraws.Draw draw = LevelDraws.draw(game, length, pool, List.of(), new Random(11));
                assertNotNull(draw, game + " " + length);
                assertTrue(draw.items().size() <= LevelDraws.count(game, length), game + " " + length);
                assertTrue(draw.items().size() >= Math.min(LevelDraws.count(game, length), GridGames.minimum(game)), game);
                assertTrue(draw.sources().isEmpty());
                for (int index = 0; index < draw.items().size(); index++) {
                    assertEquals("k" + (index + 1), draw.items().get(index).id());
                    assertNotNull(draw.items().get(index).grid());
                }
            }
        }
        assertEquals(List.of(4, 5, 6), LevelDraws.LENGTHS.stream().map(length -> LevelDraws.count(GameRules.CATEGORIES, length)).toList());
        assertEquals(List.of(2, 4, 6), LevelDraws.LENGTHS.stream().map(length -> LevelDraws.count(GameRules.CONJUGATION, length)).toList());
        assertEquals(List.of(2, 3, 4), LevelDraws.LENGTHS.stream().map(length -> LevelDraws.count(GameRules.DECLENSION, length)).toList());
        assertTrue(LevelDraws.availableGames(pool).containsAll(GridGames.GAMES));
    }

    @Test
    void enDirectLaPartieSeTireDuReservoir() {
        LiveRaceStore.Draw categories = LiveRaceContent.draw(GameRules.CATEGORIES, full("A1"), "A1", 7L);
        assertNotNull(categories);
        assertEquals(5, categories.items().size());
        String letter = categories.items().get(0).context();
        assertTrue(categories.items().stream().allMatch(item -> letter.equals(item.context())), "même lettre pour tous");
        LiveRaceStore.Draw conjugation = LiveRaceContent.draw(GameRules.CONJUGATION, full("A1"), "A1", 7L);
        assertNotNull(conjugation);
        assertEquals(4, conjugation.items().size());
    }

    @Test
    void lAperçuDuDefiMontreLaLettreEtLesFormes() {
        DailyService.PreviewItem column = GridGames.preview(GameRules.CATEGORIES, StadtLandFlussTest.food());
        assertEquals("k1", column.key());
        assertEquals("Essen und Trinken · K", column.label());
        assertEquals("der Käse, der Kaffee, die Kartoffel, der Kuchen", column.detail());
        DailyService.PreviewItem tableau = GridGames.preview(GameRules.DECLENSION, table());
        assertEquals("Personalpronomen", tableau.label());
        assertEquals("mir, Ihnen, en, für", tableau.detail());
    }
}
