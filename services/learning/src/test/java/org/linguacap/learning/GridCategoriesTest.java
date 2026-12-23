package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.File;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import org.junit.jupiter.api.Test;

/**
 * Colonnes de Stadt, Land, Fluss (EVO-159) : chaque mot d'une colonne est un nom des cours LinguaKlar (content/de, A1 à
 * B2), avec le même article ; identifiants et mots sans doublon ; les mots des déclinaisons viennent aussi des cours.
 */
class GridCategoriesTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    /** Noms des cours (« der Apfel ») et adjectifs, lus dans les fichiers des modules. */
    private static Set<String> courseNouns(Set<String> adjectives) throws Exception {
        Set<String> nouns = new HashSet<>();
        for (String level : List.of("a1", "a2", "b1", "b2")) {
            File[] files = new File("../../content/de/" + level).listFiles((dir, name) -> name.matches("\\d\\d-.*\\.json"));
            assertTrue(files != null && files.length > 0, "cours " + level);
            for (File file : files) {
                for (JsonNode entry : JSON.readTree(file).path("vocabulary")) {
                    String word = Normalizer.normalize(entry.path("word").asText(""), Normalizer.Form.NFC).strip();
                    String article = entry.path("article").isTextual() ? entry.path("article").asText().strip() : null;
                    if (article != null) nouns.add(article + " " + word);
                    else if ("adjective".equals(entry.path("partOfSpeech").asText())) adjectives.add(word);
                }
            }
        }
        return nouns;
    }

    @Test
    void chaqueMotDUneColonneEstUnNomDesCoursAvecSonArticle() throws Exception {
        Set<String> nouns = courseNouns(new HashSet<>());
        Map<String, List<String>> missing = new TreeMap<>();
        for (GridCategories.Category category : GridCategories.ALL) {
            for (String member : category.members()) {
                if (!nouns.contains(Normalizer.normalize(member, Normalizer.Form.NFC))) {
                    missing.computeIfAbsent(category.id(), key -> new ArrayList<>()).add(member);
                }
            }
        }
        assertEquals(Map.of(), missing, "mots absents des cours (ou article différent)");
    }

    @Test
    void lesColonnesSontDistinctesEtAssezFournies() {
        Set<String> ids = new HashSet<>();
        Set<String> names = new HashSet<>();
        for (GridCategories.Category category : GridCategories.ALL) {
            assertTrue(ids.add(category.id()), category.id());
            assertTrue(names.add(category.german()), category.german());
            assertFalse(category.french().isBlank());
            assertFalse(category.english().isBlank());
            assertTrue(category.members().size() >= GridCategories.MIN_WORDS, category.id());
            for (String member : category.members()) {
                assertTrue(member.matches("(der|die|das) \\p{Lu}[\\p{L}-]+"), member);
            }
        }
        assertTrue(GridCategories.ALL.size() >= 15);
    }

    @Test
    void lesMotsDesDeclinaisonsViennentDesCours() throws Exception {
        Set<String> adjectives = new HashSet<>();
        Set<String> nouns = courseNouns(adjectives);
        for (Set<String> list : List.of(GridDeclension.OBJECTS, GridDeclension.FOODS, GridDeclension.FOOD_PLURALS)) {
            for (String noun : list) assertTrue(nouns.contains(noun), noun);
        }
        for (Set<String> list : List.of(GridDeclension.OBJECT_ADJECTIVES, GridDeclension.FOOD_ADJECTIVES)) {
            for (String adjective : list) assertTrue(adjectives.contains(adjective), adjective);
        }
    }

    @Test
    void lesVerbesFaiblesDeLaListeSontDesVerbesDesCours() throws Exception {
        Set<String> verbs = new HashSet<>();
        for (String level : List.of("a1", "a2", "b1", "b2")) {
            File[] files = new File("../../content/de/" + level).listFiles((dir, name) -> name.matches("\\d\\d-.*\\.json"));
            for (File file : files) {
                for (JsonNode entry : JSON.readTree(file).path("vocabulary")) {
                    if ("verb".equals(entry.path("partOfSpeech").asText())) {
                        // « plädieren für », « überzeugen durch » : le verbe et sa préposition.
                        verbs.add(Normalizer.normalize(entry.path("word").asText(""), Normalizer.Form.NFC).strip().split(" ")[0]);
                    }
                }
            }
        }
        for (String verb : GridConjugation.WEAK.keySet()) assertTrue(verbs.contains(verb), verb);
    }
}
