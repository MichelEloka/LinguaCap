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
import com.fasterxml.jackson.databind.node.TextNode;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.GameRules.Answer;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GridGames.Entry;
import org.linguacap.learning.StadtLandFluss.Judgement;
import org.linguacap.learning.StadtLandFluss.Mark;

/**
 * Stadt, Land, Fluss (EVO-159) : colonnes tirées des mots des cours, lettre choisie parmi celles qui ont des réponses
 * dans assez de colonnes, validation tolérante (article facultatif, majuscules, ä/ae, ß/ss, pluriel), bilan avec les
 * réponses possibles, barème classique du direct. Vrais mots des cours.
 */
class StadtLandFlussTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    static GamePools.Word noun(String module, String word, String article, String plural, String translation) {
        return new GamePools.Word(module + "/" + word.toLowerCase(), module, word.toLowerCase(), word, article, plural, "noun",
                translation, "en " + translation, null, null, List.of(), 1);
    }

    static GamePools.Pool pool(String level, List<GamePools.Word> words) {
        return new GamePools.Pool(1, UUID.nameUUIDFromBytes(level.getBytes()), "de", level, "2026-12-23T10:00:00Z",
                new GamePools.Counts(2, words.size(), words.size(), 0, 0, 0, 0, 0, 0, 0),
                List.of(new GamePools.ModuleRef("m1", "Module 1", 1), new GamePools.ModuleRef("m2", "Module 2", 2)), words,
                List.of());
    }

    /**
     * Réservoir d'A1 : les noms des colonnes Essen und Trinken (module m1), Wohnung und Möbel, In der Stadt, Verkehr und
     * Reisen et Familie und Leute (module m2), tels que les cours les donnent (GridCategoriesTest).
     */
    static GamePools.Pool a1() {
        List<GamePools.Word> words = new ArrayList<>();
        Set<String> added = new HashSet<>();
        for (String id : List.of("food", "home", "city", "travel", "people")) {
            for (String text : GridCategories.of(id).members()) {
                if (!added.add(text)) continue;
                String[] parts = text.split(" ", 2);
                words.add(noun("food".equals(id) ? "m1" : "m2", parts[1], parts[0], null, "mot " + parts[1]));
            }
        }
        return pool("A1", words);
    }

    /** Colonne Essen und Trinken à la lettre K, avec ses réponses (comme au tirage). */
    static Item column(String letter, Entry... words) {
        return Item.grid("Essen und Trinken", "Manger et boire", "Food and drink", "food", letter, null,
                GridGames.Grid.words(List.of(words))).withId("k1");
    }

    static final Entry KAFFEE = new Entry("Kaffee", "der", "Kaffees", "le café", null);
    static final Entry KAESE = new Entry("Käse", "der", null, "le fromage", null);
    static final Entry KARTOFFEL = new Entry("Kartoffel", "die", "Kartoffeln", "la pomme de terre", null);
    static final Entry KUCHEN = new Entry("Kuchen", "der", "Kuchen", "le gâteau", null);

    static Item food() {
        return column("K", KAESE, KAFFEE, KARTOFFEL, KUCHEN);
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Validation

    @Test
    void unMotDuCoursEstAccepteAvecOuSansArticleEtSansMajuscule() {
        Item column = food();
        for (String typed : List.of("Käse", "käse", "der Käse", "Der Käse", "KÄSE", "  der   käse  ", "Käse.")) {
            Judgement judgement = StadtLandFluss.judge(column, typed);
            assertTrue(judgement.accepted(), typed);
            assertEquals("Käse", judgement.entry().word());
            assertNull(judgement.note(), typed);
        }
    }

    @Test
    void lesUmlautsEtLeSzSEcriventAussiAeOeUeSs() {
        Item column = food();
        assertTrue(StadtLandFluss.judge(column, "Kaese").accepted());
        assertTrue(StadtLandFluss.judge(column, "der kaese").accepted());
        Item street = Item.grid("In der Stadt", "En ville", "In town", "city", "S", null,
                GridGames.Grid.words(List.of(new Entry("Straße", "die", "Straßen", "la rue", null)))).withId("k2");
        assertTrue(StadtLandFluss.judge(street, "Strasse").accepted());
        assertTrue(StadtLandFluss.judge(street, "die strassen").accepted(), "pluriel avec ss");
    }

    @Test
    void lePlurielDuCoursEstAccepteAvecDie() {
        Item column = food();
        Judgement plural = StadtLandFluss.judge(column, "die Kartoffeln");
        assertTrue(plural.accepted());
        assertEquals("Kartoffel", plural.entry().word());
        assertNull(plural.note());
        // Même forme au singulier et au pluriel : der Kuchen et die Kuchen sont justes, sans remarque.
        assertNull(StadtLandFluss.judge(column, "die Kuchen").note());
        assertNull(StadtLandFluss.judge(column, "der Kuchen").note());
    }

    @Test
    void unArticleFauxEstSignaleSansRetirerLeMot() {
        Judgement judgement = StadtLandFluss.judge(food(), "das Käse");
        assertTrue(judgement.accepted());
        assertEquals("Attention à l’article : der Käse.", judgement.note());
        Judgement plural = StadtLandFluss.judge(food(), "der Kartoffeln");
        assertTrue(plural.accepted());
        assertEquals("Attention à l’article : die Kartoffeln.", plural.note());
    }

    @Test
    void autreLettreMotInconnuPresqueEtVide() {
        Item column = food();
        Judgement letter = StadtLandFluss.judge(column, "Brot");
        assertEquals(StadtLandFluss.LETTER, letter.status());
        assertEquals("Le mot doit commencer par la lettre K.", letter.note());
        // Mot allemand bien formé mais absent des cours de la colonne : pas accepté (I4 y branchera le lexique).
        Judgement unknown = StadtLandFluss.judge(column, "Kirsche");
        assertEquals(StadtLandFluss.UNKNOWN, unknown.status());
        assertFalse(unknown.accepted());
        assertNull(unknown.entry());
        // Une faute de frappe : « presque », la bonne forme est montrée, sans point.
        Judgement near = StadtLandFluss.judge(column, "Kafee");
        assertEquals(StadtLandFluss.NEAR, near.status());
        assertEquals("der Kaffee", near.entry().text());
        assertEquals("Presque : der Kaffee.", near.note());
        assertFalse(near.accepted());
        Judgement longer = StadtLandFluss.judge(column, "Kartofeln");
        assertEquals(StadtLandFluss.NEAR, longer.status(), "deux lettres d’écart tolérées dès 9 lettres");
        assertEquals(StadtLandFluss.EMPTY, StadtLandFluss.judge(column, "").status());
        assertEquals(StadtLandFluss.EMPTY, StadtLandFluss.judge(column, "   ").status());
        assertEquals(StadtLandFluss.EMPTY, StadtLandFluss.judge(column, "der").status(), "un article seul");
        assertEquals(StadtLandFluss.EMPTY, StadtLandFluss.judge(column, null).status());
    }

    @Test
    void lesUmlautsDeTeteComptentPourLaLettreSimple() {
        assertEquals('A', StadtLandFluss.letter("Äpfel"));
        assertEquals('O', StadtLandFluss.letter("Öl"));
        assertEquals('U', StadtLandFluss.letter("Übung"));
        Item column = column("A", new Entry("Apfel", "der", "Äpfel", "la pomme", null));
        assertTrue(StadtLandFluss.judge(column, "Äpfel").accepted());
        assertTrue(StadtLandFluss.judge(column, "Aepfel").accepted());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tirage

    @Test
    void laLettreATouteSesColonnesEtChaqueColonneSesReponses() {
        GamePools.Pool pool = a1();
        for (int seed = 0; seed < 40; seed++) {
            List<Item> items = StadtLandFluss.draw(List.of(pool), null, 4, 4, new Random(seed * 0x9E3779B97F4A7C15L));
            assertNotNull(items, "seed " + seed);
            assertEquals(4, items.size());
            String letter = items.get(0).context();
            Set<String> columns = new HashSet<>();
            for (Item item : items) {
                assertEquals(letter, item.context(), "même lettre pour toutes les colonnes");
                assertTrue(columns.add(item.kind()), "colonne une seule fois");
                assertNotNull(GridCategories.of(item.kind()));
                assertFalse(item.grid().words().isEmpty(), item.kind() + " " + letter);
                for (Entry entry : item.grid().words()) {
                    assertEquals(letter.charAt(0), StadtLandFluss.letter(entry.word()), entry.word());
                    assertTrue(GridCategories.of(item.kind()).members().contains(entry.text()), entry.text());
                }
            }
        }
    }

    @Test
    void sansAssezDeColonnesLeJeuNeSePropose() {
        // Deux colonnes seulement (8 mots chacune au moins) : pas de manche à 4 colonnes.
        List<GamePools.Word> words = new ArrayList<>();
        for (GamePools.Word word : a1().words()) if ("m1".equals(word.moduleId())) words.add(word);
        assertNull(StadtLandFluss.draw(List.of(pool("A1", words)), null, 4, 4, new Random(1)));
        assertNull(GridGames.draw(GameRules.CATEGORIES, List.of(pool("A1", words)), null, List.of(), 5, 4, new Random(1)));
        assertFalse(GridGames.available(GameRules.CATEGORIES, List.of(pool("A1", words)), null, List.of()));
        assertTrue(GridGames.available(GameRules.CATEGORIES, List.of(a1()), null, List.of()));
    }

    @Test
    void enSoloSeulsLesMotsDejaVusDonnentLaLettre() {
        GamePools.Pool pool = a1();
        // Mots vus : ceux du module m1 (Essen und Trinken) seulement → une seule colonne tirable.
        Set<String> seen = new HashSet<>();
        for (GamePools.Word word : pool.words()) if ("m1".equals(word.moduleId())) seen.add(SortGames.key(pool, word));
        assertNull(StadtLandFluss.draw(List.of(pool), seen, 4, 4, new Random(3)));
        // Tous les mots vus : la manche se tire.
        Set<String> all = new HashSet<>();
        for (GamePools.Word word : pool.words()) all.add(SortGames.key(pool, word));
        assertNotNull(StadtLandFluss.draw(List.of(pool), all, 4, 4, new Random(3)));
    }

    @Test
    void lesNiveauxDAvantDonnentAussiDesReponses() {
        GamePools.Pool a1 = a1();
        GamePools.Pool a2 = pool("A2", List.of(noun("m1", "Kiosk", "der", "Kioske", "le kiosque")));
        List<Item> items = GridGames.draw(GameRules.CATEGORIES, List.of(a2), null, List.of(a1), 4, 4, new Random(5));
        assertNotNull(items, "les mots d’A1 servent en A2");
        assertEquals("k1", items.get(0).id());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Bilan

    static Answer answer(String itemId, String text, long atMs) {
        return new Answer(itemId, TextNode.valueOf(text), null, atMs);
    }

    @Test
    void leBilanDonneDixPointsParMotEtLesReponsesPossibles() {
        Item k1 = food();
        Item k2 = Item.grid("In der Stadt", "En ville", "In town", "city", "K", null, GridGames.Grid.words(List.of(
                new Entry("Kino", "das", "Kinos", "le cinéma", null), new Entry("Kirche", "die", "Kirchen", "l’église", null))))
                .withId("k2");
        Item k3 = Item.grid("Wohnung und Möbel", "Logement et meubles", "Home", "home", "K", null, GridGames.Grid.words(
                List.of(new Entry("Küche", "die", "Küchen", "la cuisine", null)))).withId("k3");
        List<Answer> answers = List.of(answer("k1", "das Käse", 5_000), answer("k2", "Kirsche", 12_000),
                answer("k1", "Kuchen", 13_000), answer("k3", "kueche", 20_000));
        GameRules.Outcome outcome = StadtLandFluss.outcome(List.of(k1, k2, k3), answers, 60_000L, 60_500);
        assertEquals(20, outcome.score());
        assertEquals(30, outcome.maxScore());
        assertEquals(2, outcome.correct());
        assertEquals(3, outcome.total());
        GameRules.Detail first = outcome.details().get(0);
        assertTrue(first.correct(), "première réponse gardée : das Käse (article signalé)");
        assertEquals("das Käse", first.given());
        assertEquals("Attention à l’article : der Käse.", first.note());
        assertEquals(10, first.points());
        assertEquals(4, first.answers().size());
        assertEquals("der Käse", first.answers().get(0).text());
        GameRules.Detail second = outcome.details().get(1);
        assertFalse(second.correct());
        assertEquals(0, second.points());
        assertEquals("Kirsche", second.given());
        assertEquals(List.of("das Kino", "die Kirche"), second.answers().stream().map(GridGames.GridWord::text).toList());
        assertTrue(outcome.details().get(2).correct());
    }

    @Test
    void uneReponseApresLeTempsEstIgnoree() {
        GameRules.Outcome outcome = StadtLandFluss.outcome(List.of(food()), List.of(answer("k1", "Käse", 125_000)), 125_000L,
                125_000);
        assertEquals(0, outcome.score());
        assertTrue(outcome.flags().contains(GameRules.LATE));
        assertNull(outcome.details().get(0).given());
    }

    @Test
    void tropRapideSeulementEntreDeuxMotsAcceptes() {
        Item k1 = food();
        Item k2 = Item.grid("In der Stadt", "En ville", "In town", "city", "K", null, GridGames.Grid.words(List.of(
                new Entry("Kino", "das", "Kinos", "le cinéma", null)))).withId("k2");
        // Une lettre tapée 150 ms après le mot de la colonne d'avant : pas un mot, la manche compte.
        GameRules.Outcome typed = StadtLandFluss.outcome(List.of(k1, k2),
                List.of(answer("k1", "Käse", 8_000), answer("k2", "K", 8_150)), 9_000L, 9_000);
        assertFalse(typed.flags().contains(GameRules.TOO_FAST));
        // Deux mots acceptés à 100 ms d'écart : trop rapide (hors records et défis).
        GameRules.Outcome burst = StadtLandFluss.outcome(List.of(k1, k2),
                List.of(answer("k1", "Käse", 8_000), answer("k2", "Kino", 8_100)), 9_000L, 9_000);
        assertTrue(burst.flags().contains(GameRules.TOO_FAST));
        assertEquals(20, burst.score());
    }

    @Test
    void enDirectLAvancementNeMontreQueLesColonnesRemplies() {
        ArrayNode list = JSON.createArrayNode();
        list.add(JSON.valueToTree(answer("k1", "Käse", 4_000)));
        list.add(JSON.valueToTree(answer("k1", "Kaffee", 9_000)));
        LiveRaceRules.Progress progress = StadtLandFluss.progress(List.of(food()), LiveRaceRules.answers(list));
        assertEquals(1, progress.answered());
        assertEquals(0, progress.score(), "le score reste caché pendant la course");
        assertEquals(0, progress.correct());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Barème classique

    private static JsonNode played(Answer... answers) {
        ArrayNode list = JSON.createArrayNode();
        for (Answer answer : answers) list.add(JSON.valueToTree(answer));
        ObjectNode node = JSON.createObjectNode();
        node.set("answers", list);
        return node.get("answers");
    }

    @Test
    void leBaremeClassiquePrefereLaReponseUniqueALaReponsePartagee() {
        Item k1 = food();
        Item k2 = Item.grid("In der Stadt", "En ville", "In town", "city", "K", null, GridGames.Grid.words(List.of(
                new Entry("Kino", "das", "Kinos", "le cinéma", null), new Entry("Kirche", "die", "Kirchen", "l’église", null))))
                .withId("k2");
        UUID lea = UUID.randomUUID();
        UUID nora = UUID.randomUUID();
        UUID tom = UUID.randomUUID();
        Map<UUID, JsonNode> answers = new LinkedHashMap<>();
        answers.put(lea, played(answer("k1", "Käse", 3_000), answer("k2", "Kino", 6_000)));
        answers.put(nora, played(answer("k1", "der kaese", 4_000), answer("k2", "Kirsche", 8_000)));
        answers.put(tom, played(answer("k1", "Kaffee", 5_000)));
        Map<UUID, List<Mark>> marks = StadtLandFluss.classic(List.of(k1, k2), answers);
        // Colonne 1 : Käse donné deux fois (5 chacun), Kaffee seul de son mot (10).
        assertEquals(new Mark("k1", "der Käse", 5, StadtLandFluss.SHARED), marks.get(lea).get(0));
        assertEquals(new Mark("k1", "der Käse", 5, StadtLandFluss.SHARED), marks.get(nora).get(0));
        assertEquals(new Mark("k1", "der Kaffee", 10, StadtLandFluss.UNIQUE), marks.get(tom).get(0));
        // Colonne 2 : Léa seule à avoir un mot accepté (20) ; Kirsche n'est pas dans les cours.
        assertEquals(new Mark("k2", "das Kino", 20, StadtLandFluss.ALONE), marks.get(lea).get(1));
        assertEquals(new Mark("k2", null, 0, StadtLandFluss.NONE), marks.get(nora).get(1));
        assertEquals(new Mark("k2", null, 0, StadtLandFluss.NONE), marks.get(tom).get(1));
    }

    @Test
    void seulLeBaremeDuJeuSeulSAppliqueAUnJoueur() {
        UUID lea = UUID.randomUUID();
        Map<UUID, List<Mark>> marks = StadtLandFluss.classic(List.of(food()), Map.of(lea, played(answer("k1", "Kuchen", 2_000))));
        assertEquals(new Mark("k1", "der Kuchen", 10, StadtLandFluss.SOLO), marks.get(lea).get(0));
    }
}
