package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GridConjugation.Table;
import org.linguacap.learning.GridGames.Cell;
import org.linguacap.learning.GridGames.Line;

/**
 * Tableaux de conjugaison (EVO-159) : jamais une forme fausse. La règle des verbes faibles est vérifiée sur de vrais
 * verbes (et refusée là où elle se tromperait : arbeiten, tanzen, regnen, rechnen, feiern…), les auxiliaires sont écrits
 * en entier, les autres verbes ne montrent que les formes données par les cours ; temps selon le niveau.
 */
class GridConjugationTest {

    static GamePools.Word verb(String infinitive, Boolean separable, String auxiliary, String participle, String preterite,
                               Map<String, String> present, String translation) {
        return new GamePools.Word("m1/" + infinitive, "m1", infinitive, infinitive, null, null, "verb", translation,
                "to " + translation, null, new GamePools.Verb(infinitive, false, separable, null, auxiliary, participle,
                preterite, present), List.of(), 1);
    }

    static GamePools.Word plain(String infinitive, String translation) {
        return verb(infinitive, false, null, null, null, Map.of(), translation);
    }

    static GamePools.Pool pool(String level, List<GamePools.Word> words) {
        return new GamePools.Pool(1, UUID.nameUUIDFromBytes((level + words.size()).getBytes()), "de", level,
                "2026-12-23T10:00:00Z", new GamePools.Counts(1, words.size(), 0, 0, words.size(), 0, 0, 0, 0, 0),
                List.of(new GamePools.ModuleRef("m1", "Module 1", 1)), words, List.of());
    }

    /** Verbes d'un cours d'A1 : réguliers, auxiliaires, forts avec des formes données, séparables, sans formes. */
    static List<GamePools.Word> a1Verbs() {
        return List.of(plain("wohnen", "habiter"), plain("lernen", "apprendre"), plain("spielen", "jouer"),
                plain("kochen", "faire la cuisine"), plain("studieren", "faire des études"), plain("brauchen", "avoir besoin de"),
                verb("haben", false, null, null, null, Map.of("ich", "habe", "du", "hast", "er", "hat"), "avoir"),
                verb("sein", false, null, null, null, Map.of("ich", "bin", "du", "bist", "er", "ist"), "être"),
                verb("lesen", false, null, null, null, Map.of("ich", "lese", "du", "liest", "er", "liest"), "lire"),
                verb("nehmen", false, null, null, null, Map.of("ich", "nehme", "du", "nimmst", "er", "nimmt"), "prendre"),
                verb("arbeiten", false, null, null, null, Map.of("du", "arbeitest", "er", "arbeitet"), "travailler"),
                plain("schreiben", "écrire"), plain("machen", "faire"),
                verb("einkaufen", true, null, null, null, Map.of(), "faire les courses"));
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Règle des verbes faibles

    @Test
    void laRegleDonneLesFormesDeVraisVerbesReguliers() {
        assertEquals(List.of("lerne", "lernst", "lernt", "lernen", "lernt", "lernen"), GridConjugation.weakPresent("lernen"));
        assertEquals(List.of("wohne", "wohnst", "wohnt", "wohnen", "wohnt", "wohnen"), GridConjugation.weakPresent("wohnen"));
        assertEquals(List.of("trenne", "trennst", "trennt", "trennen", "trennt", "trennen"), GridConjugation.weakPresent("trennen"));
        assertEquals(List.of("dusche", "duschst", "duscht", "duschen", "duscht", "duschen"), GridConjugation.weakPresent("duschen"));
        assertEquals(List.of("studiere", "studierst", "studiert", "studieren", "studiert", "studieren"),
                GridConjugation.weakPresent("studieren"));
        assertEquals(List.of("lernte", "lerntest", "lernte", "lernten", "lerntet", "lernten"), GridConjugation.weakPreterite("lernen"));
        assertEquals(List.of("spielte", "spieltest", "spielte", "spielten", "spieltet", "spielten"),
                GridConjugation.weakPreterite("spielen"));
        assertEquals("gelernt", GridConjugation.weakParticiple("lernen"));
        assertEquals("gewohnt", GridConjugation.weakParticiple("wohnen"));
        assertEquals("gefrühstückt", GridConjugation.weakParticiple("frühstücken"));
        assertEquals("bezahlt", GridConjugation.weakParticiple("bezahlen"), "préfixe inséparable : sans ge-");
        assertEquals("bestellt", GridConjugation.weakParticiple("bestellen"));
        assertEquals("studiert", GridConjugation.weakParticiple("studieren"), "-ieren : sans ge-");
        assertEquals("wiederholt", GridConjugation.weakParticiple("wiederholen"));
        assertEquals("überquert", GridConjugation.weakParticiple("überqueren"));
        assertEquals("gekündigt", GridConjugation.weakParticiple("kündigen"));
        assertEquals("veröffentlicht", GridConjugation.weakParticiple("veröffentlichen"));
    }

    @Test
    void laRegleSeRefuseLaOuElleSeTromperait() {
        // Voyelle de liaison : du arbeitest, du redest, es regnet, du rechnest, du öffnest, du atmest.
        for (String stem : List.of("arbeit", "red", "regn", "rechn", "öffn", "atm", "zeichn", "bad")) {
            assertFalse(GridConjugation.plainStem(stem), stem);
        }
        // Radical en -s, -ß, -z, -x : du tanzt, du heißt, du reist, du mixt.
        for (String stem : List.of("tanz", "heiß", "reis", "mix", "sitz")) assertFalse(GridConjugation.plainStem(stem), stem);
        for (String stem : List.of("lern", "wohn", "trenn", "kämm", "film", "spiel", "brauch", "dusch", "lehn", "überquer")) {
            assertTrue(GridConjugation.plainStem(stem), stem);
        }
        // -ern, -eln : pas de radical en -en (wir feiern, ich sammle).
        assertNull(GridConjugation.stem("feiern"));
        assertNull(GridConjugation.stem("sammeln"));
        // Hors de la liste vérifiée : jamais de forme construite, même pour un verbe régulier.
        assertNull(GridConjugation.weakPresent("machen"));
        assertNull(GridConjugation.weakParticiple("machen"));
        assertNull(GridConjugation.weakPresent("arbeiten"));
        assertNull(GridConjugation.weakPresent("tanzen"));
        assertNull(GridConjugation.weakPresent("regnen"));
        assertNull(GridConjugation.weakPresent("feiern"));
        assertNull(GridConjugation.weakPresent("fahren"));
    }

    @Test
    void chaqueVerbeDeLaListeSuitLaRegle() {
        for (String infinitive : GridConjugation.WEAK.keySet()) {
            assertNotNull(GridConjugation.weakPresent(infinitive), infinitive);
            assertNotNull(GridConjugation.weakPreterite(infinitive), infinitive);
            String participle = GridConjugation.weakParticiple(infinitive);
            assertTrue(participle.endsWith("t"), infinitive);
            assertEquals(GridConjugation.WEAK.get(infinitive), participle.startsWith("ge") && !infinitive.startsWith("ge"),
                    infinitive);
            assertFalse(infinitive.endsWith("ieren") && GridConjugation.WEAK.get(infinitive), "-ieren sans ge- : " + infinitive);
        }
    }

    @Test
    void uneFormeDuCoursQuiContreditLaRegleEcarteLeVerbe() {
        Map<String, GridConjugation.Verb> verbs = GridConjugation.verbs(List.of(pool("A1", List.of(
                plain("lernen", "apprendre"),
                verb("wohnen", false, null, null, null, Map.of("du", "wohnst"), "habiter"),
                verb("spielen", false, null, "gespielt", "spielte", Map.of(), "jouer"),
                verb("kochen", false, null, null, null, Map.of("du", "kochest"), "faire la cuisine"),
                verb("legen", false, "sein", null, null, Map.of(), "poser"),
                verb("stellen", true, null, null, null, Map.of(), "poser")))), null);
        assertTrue(GridConjugation.regular(verbs.get("lernen")));
        assertTrue(GridConjugation.regular(verbs.get("wohnen")), "forme du cours conforme");
        assertTrue(GridConjugation.regular(verbs.get("spielen")));
        assertFalse(GridConjugation.regular(verbs.get("kochen")), "le cours dit autre chose : pas de règle");
        assertFalse(GridConjugation.regular(verbs.get("legen")), "auxiliaire sein : pas de règle");
        assertFalse(GridConjugation.regular(verbs.get("stellen")), "séparable : pas de règle");
    }

    @Test
    void lesAuxiliairesSontEcritsEnEntier() {
        assertEquals(List.of("habe", "hast", "hat", "haben", "habt", "haben"), GridConjugation.CLOSED.get("haben").present());
        assertEquals(List.of("hatte", "hattest", "hatte", "hatten", "hattet", "hatten"), GridConjugation.CLOSED.get("haben").preterite());
        assertEquals("gehabt", GridConjugation.CLOSED.get("haben").participle());
        assertEquals(List.of("bin", "bist", "ist", "sind", "seid", "sind"), GridConjugation.CLOSED.get("sein").present());
        assertEquals(List.of("war", "warst", "war", "waren", "wart", "waren"), GridConjugation.CLOSED.get("sein").preterite());
        assertEquals("gewesen", GridConjugation.CLOSED.get("sein").participle());
        assertEquals("sein", GridConjugation.CLOSED.get("sein").auxiliary());
    }

    // ---------------------------------------------------------------------------------------------------------------
    // Tableaux

    private static List<String> answers(Item item) {
        List<String> list = new ArrayList<>();
        for (Line line : item.grid().rows()) for (Cell cell : line.cells()) if (cell.input()) list.add(cell.answer());
        return list;
    }

    private static Item table(List<Table> tables, String kind, String verb) {
        return tables.stream().filter(table -> table.kind().equals(kind) && table.verbs().contains(verb)).map(Table::item)
                .findFirst().orElse(null);
    }

    @Test
    void enA1SeulLePresentEtSeulementDesFormesSures() {
        List<Table> tables = GridConjugation.tables(List.of(pool("A1", a1Verbs())), null, "A1", new Random(1));
        assertTrue(tables.stream().allMatch(table -> GridConjugation.PRESENT.equals(table.kind())), "A1 : présent seulement");
        Item lernen = table(tables, GridConjugation.PRESENT, "lernen");
        assertEquals(List.of("lerne", "lernst", "lernt", "lernen", "lernt", "lernen"), answers(lernen));
        assertEquals(List.of("ich", "du", "er/sie/es", "wir", "ihr", "sie/Sie"),
                lernen.grid().rows().stream().map(Line::label).toList());
        assertEquals("Avec du, la terminaison est -st.", lernen.grid().rows().get(1).cells().get(0).note());
        assertEquals(List.of("habe", "hast", "hat", "haben", "habt", "haben"), answers(table(tables, GridConjugation.PRESENT, "haben")));
        assertEquals("Forme irrégulière, à retenir : du hast.",
                table(tables, GridConjugation.PRESENT, "haben").grid().rows().get(1).cells().get(0).note());
        // Verbe fort : les seules personnes données par le cours, rien d'inventé.
        Item lesen = table(tables, GridConjugation.PRESENT, "lesen");
        assertEquals(List.of("ich", "du", "er/sie/es"), lesen.grid().rows().stream().map(Line::label).toList());
        assertEquals(List.of("lese", "liest", "liest"), answers(lesen));
        assertTrue(lesen.grid().rows().get(1).cells().get(0).note().contains("du liest"));
        assertTrue(lesen.explanation().contains("Verbe fort"));
        // Ni règle ni formes : pas de tableau (machen, schreiben), séparable sans formes (einkaufen), deux formes (arbeiten).
        for (String verb : List.of("machen", "schreiben", "einkaufen", "arbeiten")) {
            assertTrue(tables.stream().noneMatch(table -> table.verbs().contains(verb)), verb);
        }
    }

    @Test
    void enA2LeParfaitEtLePreteritDesAuxiliaires() {
        List<GamePools.Word> words = new ArrayList<>(a1Verbs());
        words.add(verb("ankommen", true, "sein", "angekommen", null, Map.of(), "arriver"));
        words.add(verb("liegen", false, "haben", "gelegen", null, Map.of(), "être posé"));
        words.add(verb("funktionieren", false, "haben", "funktioniert", null, Map.of(), "fonctionner"));
        List<Table> tables = GridConjugation.tables(List.of(pool("A2", words)), null, "A2", new Random(2));
        Set<String> kinds = new HashSet<>();
        tables.forEach(table -> kinds.add(table.kind()));
        assertEquals(Set.of(GridConjugation.PRESENT, GridConjugation.PRETERITE, GridConjugation.PERFECT), kinds);
        // Prétérit : haben et sein seulement (les verbes faibles l'ont dès B1).
        assertTrue(tables.stream().filter(table -> GridConjugation.PRETERITE.equals(table.kind()))
                .allMatch(table -> table.verbs().equals(List.of("haben")) || table.verbs().equals(List.of("sein"))));
        assertEquals(List.of("war", "warst", "war", "waren", "wart", "waren"), answers(table(tables, GridConjugation.PRETERITE, "sein")));
        // Parfait : auxiliaire et participe, du cours ou de la règle.
        Map<String, List<String>> perfect = new LinkedHashMap<>();
        for (Table table : tables) {
            if (!GridConjugation.PERFECT.equals(table.kind())) continue;
            for (Line line : table.item().grid().rows()) {
                perfect.put(line.label(), List.of(line.cells().get(0).answer(), line.cells().get(1).answer()));
            }
        }
        assertEquals(List.of("ist", "angekommen"), perfect.get("ankommen"));
        assertEquals(List.of("hat", "gelegen"), perfect.get("liegen"));
        assertEquals(List.of("hat", "funktioniert"), perfect.get("funktionieren"));
        assertEquals(List.of("hat", "gelernt"), perfect.get("lernen"));
        assertEquals(List.of("hat", "studiert"), perfect.get("studieren"));
        assertEquals(List.of("hat", "gehabt"), perfect.get("haben"));
        assertEquals(List.of("ist", "gewesen"), perfect.get("sein"));
        assertNull(perfect.get("lesen"), "pas de participe dans le cours : pas de parfait");
        assertNull(perfect.get("machen"));
        assertNull(perfect.get("arbeiten"));
        assertTrue(perfect.size() >= 6);
    }

    @Test
    void enB1LePreteritDesVerbesFaiblesEtLesFormesPrincipales() {
        List<GamePools.Word> words = new ArrayList<>(a1Verbs());
        words.add(verb("bitten", false, "haben", "gebeten", "bat", Map.of(), "demander"));
        words.add(verb("vorschlagen", true, "haben", "vorgeschlagen", "schlug vor", Map.of(), "proposer"));
        List<Table> tables = GridConjugation.tables(List.of(pool("B1", words)), null, "B1", new Random(3));
        assertEquals(List.of("lernte", "lerntest", "lernte", "lernten", "lerntet", "lernten"),
                answers(table(tables, GridConjugation.PRETERITE, "lernen")));
        Map<String, List<String>> principal = new LinkedHashMap<>();
        for (Table table : tables) {
            if (!GridConjugation.PRINCIPAL.equals(table.kind())) continue;
            for (Line line : table.item().grid().rows()) {
                principal.put(line.label(), List.of(line.cells().get(0).answer(), line.cells().get(1).answer()));
            }
        }
        assertEquals(List.of("bat", "hat gebeten"), principal.get("bitten"));
        assertEquals(List.of("schlug vor", "hat vorgeschlagen"), principal.get("vorschlagen"));
        assertEquals(List.of("spielte", "hat gespielt"), principal.get("spielen"));
        assertEquals(List.of("war", "ist gewesen"), principal.get("sein"));
        assertNull(principal.get("lesen"), "pas de prétérit dans le cours");
    }

    @Test
    void unTirageMelangeLesTempsSansReprendreUnVerbe() {
        List<GamePools.Word> words = new ArrayList<>(a1Verbs());
        words.add(verb("ankommen", true, "sein", "angekommen", null, Map.of(), "arriver"));
        words.add(verb("bitten", false, "haben", "gebeten", "bat", Map.of(), "demander"));
        for (int seed = 0; seed < 30; seed++) {
            List<Item> items = GridConjugation.draw(List.of(pool("B1", words)), null, "B1", 4, 2, new Random(seed * 0x9E3779B97F4A7C15L));
            assertNotNull(items);
            assertEquals(4, items.size());
            Set<String> kinds = new HashSet<>();
            items.forEach(item -> kinds.add(item.kind()));
            assertEquals(4, kinds.size(), "les quatre types tournent");
            Set<String> verbs = new HashSet<>();
            for (Item item : items) {
                if (item.kind().equals(GridConjugation.PRESENT) || item.kind().equals(GridConjugation.PRETERITE)) {
                    assertTrue(verbs.add(item.word()), item.word());
                } else {
                    for (Line line : item.grid().rows()) assertTrue(verbs.add(line.label()), line.label());
                }
            }
        }
        assertNull(GridConjugation.draw(List.of(pool("A1", List.of(plain("machen", "faire")))), null, "A1", 4, 2, new Random(1)));
    }

    @Test
    void enSoloSeulsLesVerbesDejaVus() {
        GamePools.Pool pool = pool("A1", a1Verbs());
        Set<String> seen = new HashSet<>();
        for (GamePools.Word word : pool.words()) {
            if (word.word().equals("lernen") || word.word().equals("wohnen")) seen.add(SortGames.key(pool, word));
        }
        List<Table> tables = GridConjugation.tables(List.of(pool), seen, "A1", new Random(4));
        Set<String> verbs = new HashSet<>();
        tables.forEach(table -> verbs.addAll(table.verbs()));
        assertEquals(Set.of("lernen", "wohnen"), verbs);
    }
}
