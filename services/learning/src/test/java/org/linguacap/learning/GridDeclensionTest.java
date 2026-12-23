package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GridDeclension.Determiner;
import org.linguacap.learning.GridDeclension.Noun;
import org.linguacap.learning.GridGames.Cell;
import org.linguacap.learning.GridGames.Line;

/**
 * Tableaux de déclinaison (EVO-159) : systèmes fermés écrits en entier (articles, kein, possessifs, pronoms, adjectifs),
 * comparés ici à des tableaux de grammaire recopiés case par case ; cas et types de tableaux selon le niveau ; noms des
 * colonnes pris dans les cours.
 */
class GridDeclensionTest {

    static GamePools.Word noun(String word, String article, String plural) {
        return new GamePools.Word("m1/" + word.toLowerCase(), "m1", word.toLowerCase(), word, article, plural, "noun",
                "mot " + word, null, null, null, List.of(), 1);
    }

    static GamePools.Word adjective(String word, String translation) {
        return new GamePools.Word("m1/" + word, "m1", word, word, null, null, "adjective", translation, null, null, null,
                List.of(), 1);
    }

    static GamePools.Pool pool(String level) {
        List<GamePools.Word> words = List.of(noun("Tisch", "der", "Tische"), noun("Stuhl", "der", "Stühle"),
                noun("Lampe", "die", "Lampen"), noun("Tasche", "die", "Taschen"), noun("Buch", "das", "Bücher"),
                noun("Fenster", "das", "Fenster"), noun("Kaffee", "der", null), noun("Milch", "die", null),
                noun("Wasser", "das", null), noun("Kartoffel", "die", "Kartoffeln"), noun("Apfel", "der", "Äpfel"),
                adjective("neu", "neuf"), adjective("rot", "rouge"), adjective("kalt", "froid"),
                // Hors des listes : jamais dans un tableau.
                noun("Freiheit", "die", "Freiheiten"), adjective("dunkel", "sombre"));
        return new GamePools.Pool(1, UUID.nameUUIDFromBytes(level.getBytes()), "de", level, "2026-12-23T10:00:00Z",
                new GamePools.Counts(1, words.size(), 0, 0, 0, 0, 0, 0, 0, 0),
                List.of(new GamePools.ModuleRef("m1", "Module 1", 1)), words, List.of());
    }

    private static final List<Noun> NOUNS = List.of(new Noun("Tisch", "der", "Tische"), new Noun("Lampe", "die", "Lampen"),
            new Noun("Buch", "das", "Bücher"), new Noun("Stuhl", "der", "Stühle"));

    private static List<List<String>> grid(Item item) {
        List<List<String>> rows = new ArrayList<>();
        for (Line line : item.grid().rows()) {
            List<String> row = new ArrayList<>();
            for (Cell cell : line.cells()) {
                row.add((cell.before() == null ? "" : cell.before()) + (cell.input() ? "" : "*") + cell.answer());
            }
            rows.add(row);
        }
        return rows;
    }

    private static Determiner possessive(String base) {
        return GridDeclension.POSSESSIVES.stream().filter(determiner -> determiner.base().equals(base)).findFirst().orElseThrow();
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Systèmes fermés

    @Test
    void lArticleDefiniEtKeinCaseParCase() {
        assertEquals(List.of(List.of("der", "die", "das", "die"), List.of("den", "die", "das", "die"),
                List.of("dem", "der", "dem", "den"), List.of("des", "der", "des", "der")),
                grid(GridDeclension.determinerTable(GridDeclension.DER, 4, NOUNS)));
        assertEquals(List.of(List.of("kein", "keine", "kein", "keine"), List.of("keinen", "keine", "kein", "keine"),
                List.of("keinem", "keiner", "keinem", "keinen"), List.of("keines", "keiner", "keines", "keiner")),
                grid(GridDeclension.determinerTable(GridDeclension.KEIN, 4, NOUNS)));
        // ein n'a pas de pluriel : case donnée « — ».
        assertEquals(List.of(List.of("ein", "eine", "ein", "*—"), List.of("einen", "eine", "ein", "*—"),
                List.of("einem", "einer", "einem", "*—"), List.of("eines", "einer", "eines", "*—")),
                grid(GridDeclension.determinerTable(GridDeclension.EIN, 4, NOUNS)));
    }

    @Test
    void lesPossessifsSeDeclinentCommeKein() {
        assertEquals(List.of(List.of("mein", "meine", "mein", "meine"), List.of("meinen", "meine", "mein", "meine"),
                List.of("meinem", "meiner", "meinem", "meinen"), List.of("meines", "meiner", "meines", "meiner")),
                grid(GridDeclension.determinerTable(possessive("mein"), 4, NOUNS)));
        assertEquals(List.of(List.of("unser", "unsere", "unser", "unsere"), List.of("unseren", "unsere", "unser", "unsere"),
                List.of("unserem", "unserer", "unserem", "unseren"), List.of("unseres", "unserer", "unseres", "unserer")),
                grid(GridDeclension.determinerTable(possessive("unser"), 4, NOUNS)));
        // euer perd son e devant une terminaison.
        assertEquals(List.of(List.of("euer", "eure", "euer", "eure"), List.of("euren", "eure", "euer", "eure"),
                List.of("eurem", "eurer", "eurem", "euren"), List.of("eures", "eurer", "eures", "eurer")),
                grid(GridDeclension.determinerTable(possessive("euer"), 4, NOUNS)));
        assertEquals(List.of(List.of("Ihr", "Ihre", "Ihr", "Ihre"), List.of("Ihren", "Ihre", "Ihr", "Ihre"),
                List.of("Ihrem", "Ihrer", "Ihrem", "Ihren")),
                grid(GridDeclension.determinerTable(possessive("Ihr"), 3, NOUNS)));
        assertEquals(List.of(List.of("ihr", "ihre", "ihr", "ihre"), List.of("ihren", "ihre", "ihr", "ihre")),
                grid(GridDeclension.determinerTable(possessive("ihr"), 2, NOUNS)));
        assertEquals("euer perd son e devant une terminaison : eure, euren, eurem.",
                GridDeclension.determinerTable(possessive("euer"), 2, NOUNS).grid().rows().get(0).cells().get(1).note());
    }

    @Test
    void lesPronomsPersonnelsAuNominatifALAccusatifEtAuDatif() {
        Item item = GridDeclension.pronounTable(true);
        assertEquals(List.of(List.of("*ich", "mich", "mir"), List.of("*du", "dich", "dir"), List.of("*er", "ihn", "ihm"),
                List.of("*sie", "sie", "ihr"), List.of("*es", "es", "ihm"), List.of("*wir", "uns", "uns"),
                List.of("*ihr", "euch", "euch"), List.of("*sie", "sie", "ihnen"), List.of("*Sie", "Sie", "Ihnen")), grid(item));
        assertEquals(List.of("Nominativ", "Akkusativ", "Dativ"), item.grid().columns().stream().map(GridGames.Header::label).toList());
        assertEquals(2, GridDeclension.pronounTable(false).grid().rows().get(0).cells().size(), "A1 : sans le datif");
    }

    @Test
    void lesTerminaisonsDesAdjectifsDesTroisDeclinaisons() {
        GamePools.Word neu = adjective("neu", "neuf");
        assertEquals(List.of(List.of("der neue", "die neue", "das neue", "die neuen"),
                List.of("den neuen", "die neue", "das neue", "die neuen"),
                List.of("dem neuen", "der neuen", "dem neuen", "den neuen"),
                List.of("des neuen", "der neuen", "des neuen", "der neuen")),
                grid(GridDeclension.adjectiveTable("der", neu, 4, NOUNS)));
        assertEquals(List.of(List.of("ein neuer", "eine neue", "ein neues", "keine neuen"),
                List.of("einen neuen", "eine neue", "ein neues", "keine neuen"),
                List.of("einem neuen", "einer neuen", "einem neuen", "keinen neuen"),
                List.of("eines neuen", "einer neuen", "eines neuen", "keiner neuen")),
                grid(GridDeclension.adjectiveTable("ein", neu, 4, NOUNS)));
        GamePools.Word kalt = adjective("kalt", "froid");
        assertEquals(List.of(List.of("kalter", "kalte", "kaltes", "kalte"), List.of("kalten", "kalte", "kaltes", "kalte"),
                List.of("kaltem", "kalter", "kaltem", "kalten"), List.of("kalten", "kalter", "kalten", "kalter")),
                grid(GridDeclension.adjectiveTable("none", kalt, 4, NOUNS)));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tirage selon le niveau

    private static Set<String> kinds(List<Item> items) {
        Set<String> kinds = new HashSet<>();
        items.forEach(item -> kinds.add(item.kind()));
        return kinds;
    }

    @Test
    void enA1NominatifEtAccusatifSansAdjectif() {
        for (int seed = 0; seed < 30; seed++) {
            List<Item> items = GridDeclension.draw(List.of(pool("A1")), null, "A1", 3, 2, new Random(seed * 0x9E3779B97F4A7C15L));
            assertNotNull(items);
            assertEquals(3, items.size());
            assertEquals(Set.of(GridDeclension.CASE, GridDeclension.PRONOUN, GridDeclension.DETERMINER), kinds(items));
            for (Item item : items) {
                for (Line line : item.grid().rows()) {
                    assertFalse(line.label().equals("Dativ") || line.label().equals("Genitiv"), line.label());
                }
                if (GridDeclension.CASE.equals(item.kind())) {
                    assertTrue(List.of("Nominativ", "Akkusativ").contains(item.word()), item.word());
                }
            }
        }
    }

    @Test
    void enA2LeDatifEtLesAdjectifsApresDerEtEin() {
        Set<String> cases = new HashSet<>();
        Set<String> adjectives = new HashSet<>();
        for (int seed = 0; seed < 40; seed++) {
            List<Item> items = GridDeclension.draw(List.of(pool("A2")), null, "A2", 4, 2, new Random(seed * 0x9E3779B97F4A7C15L));
            assertNotNull(items);
            assertEquals(4, kinds(items).size(), "les quatre types tournent");
            for (Item item : items) {
                if (GridDeclension.CASE.equals(item.kind())) cases.add(item.word());
                if (GridDeclension.ADJECTIVE.equals(item.kind())) {
                    adjectives.add(item.context());
                    assertTrue(List.of("neu", "rot").contains(item.word()), "adjectif des objets : " + item.word());
                    assertEquals(3, item.grid().rows().size(), "nominatif, accusatif, datif");
                }
            }
        }
        assertEquals(Set.of("Akkusativ", "Dativ"), cases, "A2 : plus de tableau du nominatif seul");
        assertEquals(Set.of("der", "ein"), adjectives);
    }

    @Test
    void enB1LeGenitifEtLesAdjectifsSansArticle() {
        Set<String> adjectives = new HashSet<>();
        Set<String> cases = new HashSet<>();
        for (int seed = 0; seed < 60; seed++) {
            List<Item> items = GridDeclension.draw(List.of(pool("B1")), null, "B1", 4, 2, new Random(seed * 0x9E3779B97F4A7C15L));
            assertNotNull(items);
            for (Item item : items) {
                if (GridDeclension.CASE.equals(item.kind())) cases.add(item.word());
                if (!GridDeclension.ADJECTIVE.equals(item.kind())) continue;
                adjectives.add(item.context());
                if ("ohne Artikel".equals(item.context())) {
                    assertEquals("kalt", item.word(), "sans article : un adjectif des aliments");
                    List<String> headers = item.grid().columns().stream().map(GridGames.Header::label).toList();
                    assertTrue(Set.of("Kaffee", "Milch", "Wasser").containsAll(headers.subList(0, 3)), headers.toString());
                    assertTrue(Set.of("Kartoffeln", "Äpfel").contains(headers.get(3)), headers.toString());
                }
            }
        }
        assertTrue(cases.contains("Genitiv"));
        assertEquals(Set.of("der", "ein", "ohne Artikel"), adjectives);
    }

    @Test
    void lesColonnesSontDesNomsDuCoursUnParGenre() {
        List<Item> items = GridDeclension.draw(List.of(pool("A2")), null, "A2", 4, 2, new Random(9));
        Set<String> allowed = Set.of("Tisch", "Stuhl", "Lampe", "Tasche", "Buch", "Fenster", "Tische", "Stühle", "Lampen",
                "Taschen", "Bücher");
        for (Item item : items) {
            if (GridDeclension.PRONOUN.equals(item.kind())) continue;
            List<GridGames.Header> headers = item.grid().columns();
            assertEquals(List.of("masculin", "féminin", "neutre", "pluriel"), headers.stream().map(GridGames.Header::hint).toList());
            for (GridGames.Header header : headers) assertTrue(allowed.contains(header.label()), header.label());
        }
    }

    @Test
    void sansNomDeChaqueGenreSeulsLesPronoms() {
        GamePools.Pool few = new GamePools.Pool(1, UUID.randomUUID(), "de", "A1", "2026-12-23T10:00:00Z",
                new GamePools.Counts(1, 1, 1, 0, 0, 0, 0, 0, 0, 0), List.of(new GamePools.ModuleRef("m1", "Module 1", 1)),
                List.of(noun("Tisch", "der", "Tische")), List.of());
        assertNull(GridDeclension.draw(List.of(few), null, "A1", 3, 2, new Random(1)), "un seul tableau possible");
        assertFalse(GridGames.available(GameRules.DECLENSION, List.of(few), null, List.of()));
        assertTrue(GridGames.available(GameRules.DECLENSION, List.of(pool("A1")), null, List.of()));
    }
}
