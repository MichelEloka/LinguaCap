package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Answer;
import org.linguacap.learning.GameRules.Detail;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameRules.Outcome;

/**
 * Der, die, das chrono (EVO-147) : noms admis au tirage (pas de pluriel seul, pas d'adjectif employé comme nom, pas de
 * nom à deux genres), pluriel, son et règle de genre gardés avec chaque nom, articles vérifiés au fil du jeu, retour d'un
 * nom manqué, bilan (barème +10 / −5, +5 pour un nom retrouvé, 10 points par nom au plus), série, avancement en direct.
 */
class ArticlesChronoTest {

    private static boolean drawable(String word, String article, String plural, String translation) {
        return ArticleNouns.drawable(word, article, plural, translation);
    }

    @Test
    void seulsLesNomsDontLArticleNeFaitAucunDouteSontTires() {
        assertTrue(drawable("Tisch", "der", "Tische", "la table"));
        assertTrue(drawable("Lampe", "die", "Lampen", "la lampe"));
        assertTrue(drawable("Kleidung", "die", null, "les vêtements"), "singulier collectif en -ung");
        assertTrue(drawable("Brille", "die", "Brillen", "les lunettes"), "un singulier en allemand");
        assertTrue(drawable("Butter", "die", null, "le beurre"));
        assertTrue(drawable("Obst", "das", null, "les fruits"));
        assertTrue(drawable("B1-Prüfung", "die", "B1-Prüfungen", "l’examen B1"));
        assertTrue(drawable("Gehalt", "das", "Gehälter", "le salaire"), "homonyme distingué par la traduction");
        // Pluriels seuls.
        assertFalse(drawable("Eltern", "die", null, "les parents"));
        assertFalse(drawable("Großeltern", "die", null, "les grands-parents"));
        assertFalse(drawable("Geschwister", "die", "Geschwister", "les frères et sœurs"));
        assertFalse(drawable("Kopfschmerzen", "die", null, "le mal de tête"));
        assertFalse(drawable("Halsschmerzen", "die", null, "le mal de gorge"));
        assertFalse(drawable("Nebenkosten", "die", null, "les charges"));
        assertFalse(drawable("Unterlagen", "die", null, "les documents, le dossier"));
        assertFalse(drawable("Beschwerden", "die", null, "les troubles, les symptômes"));
        assertFalse(drawable("Daten", "die", null, "les données"));
        assertFalse(drawable("Spielsachen", "die", null, "les jouets"), "pluriel traduit au pluriel");
        // Article selon la personne.
        assertFalse(drawable("Bekannte", "der", "Bekannten", "la connaissance (personne)"));
        assertFalse(drawable("Befragte", "die", "Befragten", "la personne interrogée"));
        assertFalse(drawable("Auszubildende", "der", "Auszubildenden", "l’apprenti, l’apprentie"));
        assertFalse(drawable("Bankangestellte", "die", "Bankangestellten", "l’employée de banque"));
        assertFalse(drawable("Azubi", "der", "Azubis", "l’apprenti"));
        // Deux genres admis.
        assertFalse(drawable("Teil", "der", "Teile", "la partie"));
        assertFalse(drawable("Joghurt", "der", "Joghurts", "le yaourt"));
        assertFalse(drawable("Kilometer", "der", "Kilometer", "le kilomètre"));
        assertFalse(drawable("E-Mail", "die", "E-Mails", "le courriel"));
        assertTrue(drawable("Vorteil", "der", "Vorteile", "l’avantage"), "les composés de Teil ont un seul genre");
        // Forme.
        assertFalse(drawable("Plan B", "der", null, "le plan B"));
        assertFalse(drawable("WG", "die", "WGs", "la colocation"));
        assertFalse(drawable("haus", "das", null, "la maison"));
        assertFalse(drawable("Haus", null, null, "la maison"));
        assertFalse(drawable("Haus", "das", null, null));
        assertFalse(drawable("Donaudampfschifffahrtsgesellschaftskapitäne", "der", null, "le capitaine"), "40 caractères au plus");
    }

    private static Content noun(String word, String article, String plural, String translation, long order) {
        return new Content(CardRules.LEXICON, "A1/a1-m/" + word, "A1", "a1-m", "Module", word, null, word, article, plural,
                "noun", translation, null, new CardRules.AudioRef("asset-" + order, 1, 0.5 * order, 0.5 * order + 0.4), order, null);
    }

    private static List<Content> course() {
        List<Content> contents = new ArrayList<>();
        String[][] nouns = {{"Zeitung", "die", "Zeitungen", "le journal"}, {"Schrank", "der", "Schränke", "l’armoire"},
                {"Kühlschrank", "der", "Kühlschränke", "le réfrigérateur"}, {"Mädchen", "das", "Mädchen", "la fille"},
                {"Tisch", "der", "Tische", "la table"}, {"Lampe", "die", "Lampen", "la lampe"}, {"Buch", "das", "Bücher", "le livre"},
                {"Stuhl", "der", "Stühle", "la chaise"}, {"Fenster", "das", "Fenster", "la fenêtre"}, {"Tür", "die", "Türen", "la porte"},
                {"Hund", "der", "Hunde", "le chien"}, {"Eltern", "die", null, "les parents"}, {"Bekannte", "der", "Bekannten", "la connaissance"},
                {"See", "der", "Seen", "le lac"}, {"See", "die", null, "la mer"}, {"Tor", "das", "Tore", "le but"}};
        for (int index = 0; index < nouns.length; index++) {
            contents.add(noun(nouns[index][0], nouns[index][1], nouns[index][2], nouns[index][3], index));
        }
        // Un adjectif du cours : début reconnu du nom composé Kühlschrank.
        contents.add(new Content(CardRules.LEXICON, "A1/a1-m/kuehl", "A1", "a1-m", "Module", "kuehl", null, "kühl", null, null,
                "adjective", "frais", null, null, 99, null));
        return contents;
    }

    @Test
    void chaqueNomGardeSonPlurielSonSonEtLaRegleDeSonGenre() {
        List<Content> contents = course();
        assertTrue(ArticleNouns.conflicting(contents).contains("see"));
        List<Item> items = GameContent.articleItems(contents, new Random(1));
        assertEquals(12, items.size(), "ni Eltern, ni der Bekannte, ni der ou die See");
        assertTrue(items.stream().noneMatch(item -> List.of("Eltern", "Bekannte", "See").contains(item.word())));
        Item zeitung = items.stream().filter(item -> item.word().equals("Zeitung")).findFirst().orElseThrow();
        assertEquals("Zeitungen", zeitung.plural());
        assertEquals("Les noms en -ung sont toujours féminins.", zeitung.explanation());
        assertEquals("asset-0", zeitung.audio().assetId());
        Item fridge = items.stream().filter(item -> item.word().equals("Kühlschrank")).findFirst().orElseThrow();
        assertEquals("Kühlschrank est un nom composé : il prend le genre de son dernier mot, der Schrank.", fridge.explanation());
        Item tisch = items.stream().filter(item -> item.word().equals("Tisch")).findFirst().orElseThrow();
        assertNull(tisch.explanation(), "pas de règle sûre : rien n'est inventé");
        // Pendant la partie, ni article, ni pluriel, ni règle, ni son.
        GameRules.ItemView view = GameRules.view(GameRules.ARTICLES, zeitung);
        assertNull(view.article());
        assertNull(view.plural());
        assertNull(view.audio());
        assertEquals("Zeitung", view.word());
        assertTrue(GameContent.articlesAvailable(contents));
        assertFalse(GameContent.articlesAvailable(contents.subList(0, 9)), "10 noms au moins");
        assertNull(GameContent.articleItems(contents.subList(0, 9), new Random(1)));
    }

    private static List<Item> nouns() {
        String[][] list = {{"Haus", "das", "Häuser"}, {"Katze", "die", "Katzen"}, {"Hund", "der", "Hunde"}, {"Tisch", "der", "Tische"},
                {"Zeitung", "die", "Zeitungen"}, {"Buch", "das", "Bücher"}, {"Lampe", "die", "Lampen"}, {"Stuhl", "der", "Stühle"}};
        List<Item> items = new ArrayList<>();
        for (int index = 0; index < list.length; index++) {
            items.add(Item.noun("n" + (index + 1), list[index][0], list[index][1], "mot " + index, null, list[index][2],
                    "Zeitung".equals(list[index][0]) ? "Les noms en -ung sont toujours féminins." : null, null));
        }
        return items;
    }

    private static ObjectNode checked(Object[][] attempts) {
        ObjectNode answers = GameStore.JSON.createObjectNode();
        ObjectNode map = answers.putObject("attempts");
        for (Object[] attempt : attempts) {
            String itemId = (String) attempt[0];
            ArrayNode list = map.has(itemId) ? (ArrayNode) map.get(itemId) : map.putArray(itemId);
            list.addObject().put("choice", (String) attempt[1]).put("correct", (Boolean) attempt[2]).put("atMs", (Long) attempt[3]);
        }
        return answers;
    }

    private static Answer sent(String itemId, String article, long atMs) {
        return new Answer(itemId, TextNode.valueOf(article), null, atMs);
    }

    @Test
    void unNomManqueRevientEtRendSesCinqPoints() {
        List<Item> items = nouns();
        ObjectNode stored = checked(new Object[][] {{"n1", "das", true, 1000L}, {"n5", "der", false, 2000L},
                {"n2", "die", true, 3000L}, {"n3", "der", true, 4000L}, {"n5", "die", true, 5000L}, {"n4", "das", false, 6000L}});
        Outcome outcome = GameRules.articlesOutcome(items, stored, List.of(), 6500L, 6500);
        assertEquals(10 - 5 + 10 + 10 + 5 - 5, outcome.score());
        assertEquals(3, outcome.correct(), "justes du premier coup");
        assertEquals(5, outcome.total(), "noms répondus");
        assertEquals(80, outcome.maxScore(), "10 points par nom tiré, comme avant");
        assertEquals(3, outcome.bestStreak(), "le retour retrouvé prolonge la série");
        Detail zeitung = outcome.details().stream().filter(detail -> detail.itemId().equals("n5")).findFirst().orElseThrow();
        assertFalse(zeitung.correct());
        assertEquals("die", zeitung.expected());
        assertEquals("der", zeitung.given());
        assertEquals("Les noms en -ung sont toujours féminins.", zeitung.note());
        assertEquals("Zeitungen", zeitung.plural());
        assertEquals(Boolean.TRUE, zeitung.recovered());
        Detail haus = outcome.details().get(0);
        assertTrue(haus.correct());
        assertEquals("das", haus.expected(), "l'article de chaque nom répondu, pour la liste de la fin");
        assertNull(haus.given());
        assertNull(haus.note());
        assertNull(haus.recovered());
        Detail tisch = outcome.details().stream().filter(detail -> detail.itemId().equals("n4")).findFirst().orElseThrow();
        assertNull(tisch.note(), "pas de règle sûre");
        assertNull(tisch.recovered(), "pas revenu");
        assertEquals(5, outcome.details().size(), "seulement les noms répondus");
    }

    @Test
    void lesReponsesEnvoyeesALaFinCompletentLesVerifications() {
        List<Item> items = nouns();
        // Ancienne application : rien de vérifié, tout dans la liste (comme la recette : 45 points).
        List<Answer> old = List.of(sent("n1", "das", 500), sent("n2", "die", 1000), sent("n3", "der", 1500), sent("n4", "der", 2000),
                sent("n5", "die", 2500), sent("n6", "der", 3000), sent("n1", "der", 3500), sent("n7", "die", 61_000));
        Outcome before = GameRules.articlesOutcome(items, null, old, 61_000L, 61_000);
        assertEquals(45, before.score());
        assertEquals(List.of(5, 6), List.of(before.correct(), before.total()));
        assertTrue(before.flags().contains(GameRules.LATE));
        assertEquals(before.score(), GameRules.score(GameRules.ARTICLES, items, old, 61_000L, 61_000).score(),
                "même score qu'avant pour les mêmes réponses");
        // Vérification perdue en route : le retour vient de la liste.
        ObjectNode stored = checked(new Object[][] {{"n5", "der", false, 1000L}, {"n1", "das", true, 2000L}});
        List<Answer> list = List.of(sent("n5", "der", 1000), sent("n1", "das", 2000), sent("n2", "die", 3000), sent("n5", "die", 4000));
        Outcome mixed = GameRules.articlesOutcome(items, stored, list, 4500L, 4500);
        assertEquals(-5 + 10 + 10 + 5, mixed.score());
        // La vérification fait foi : la liste ne réécrit pas une réponse vérifiée.
        List<Answer> rewritten = List.of(sent("n5", "die", 1000), sent("n1", "das", 2000));
        assertEquals(5, GameRules.articlesOutcome(items, stored, rewritten, 2500L, 2500).score());
        // Retour trop tôt (une seule autre réponse entre les deux) : ignoré ; deuxième retour : ignoré.
        List<Answer> early = List.of(sent("n5", "der", 1000), sent("n1", "das", 2000), sent("n5", "die", 3000));
        assertEquals(5, GameRules.articlesOutcome(items, null, early, 3500L, 3500).score());
        List<Answer> twice = List.of(sent("n5", "der", 1000), sent("n1", "das", 2000), sent("n2", "die", 3000),
                sent("n5", "das", 4000), sent("n3", "der", 5000), sent("n5", "die", 6000));
        Outcome again = GameRules.articlesOutcome(items, null, twice, 6500L, 6500);
        assertEquals(-5 + 10 + 10 + 0 + 10, again.score(), "retour manqué : 0, rien de plus ensuite");
        assertEquals(Boolean.FALSE, again.details().stream().filter(detail -> detail.itemId().equals("n5")).findFirst()
                .orElseThrow().recovered());
        // Jamais sous zéro ; trop rapide sur toutes les réponses retenues.
        Outcome zero = GameRules.articlesOutcome(items, null, List.of(sent("n1", "die", 500)), 1000L, 1000);
        assertEquals(0, zero.score());
        Outcome fast = GameRules.articlesOutcome(items, null, List.of(sent("n1", "das", 500), sent("n2", "die", 600)), 1000L, 1000);
        assertTrue(fast.flags().contains(GameRules.TOO_FAST));
    }

    @Test
    void chaqueArticleSeVerifieUneFoisEtUnNomManqueRevientUneFois() {
        ObjectNode attempts = (ObjectNode) checked(new Object[][] {{"n1", "der", false, 1000L}}).get("attempts");
        assertEquals(0, GameRules.articleTry("n2", attempts), "première réponse");
        assertEquals(-1, GameRules.articleTry("n1", attempts), "retour trop tôt");
        attempts.putArray("n2").addObject().put("choice", "die").put("correct", true).put("atMs", 1500L);
        assertEquals(-1, GameRules.articleTry("n1", attempts), "une seule autre réponse");
        assertEquals(-1, GameRules.articleTry("n2", attempts), "nom juste : déjà répondu");
        attempts.putArray("n3").addObject().put("choice", "der").put("correct", true).put("atMs", 2000L);
        assertEquals(1, GameRules.articleTry("n1", attempts), "retour après deux autres réponses");
        ((ArrayNode) attempts.get("n1")).addObject().put("choice", "die").put("correct", true).put("atMs", 2500L);
        assertEquals(-1, GameRules.articleTry("n1", attempts), "un seul retour");
        assertEquals(3000, GameRules.articleAt(3000L, 2000), "2 s d'avance au plus sur le serveur… ");
        assertEquals(4000, GameRules.articleAt(9000L, 2000), "… au-delà, ramené");
        assertEquals(2000, GameRules.articleAt(null, 2000), "sans instant : celui du serveur");
        assertEquals(0, GameRules.articleAt(-50L, 2000));
        assertTrue(GameRules.checked(GameRules.ARTICLES));
    }

    @Test
    void lAvancementEnDirectSuitLesArticlesVerifiesEtLesManchesDAvant() {
        List<Item> items = nouns();
        ObjectNode stored = checked(new Object[][] {{"n1", "das", true, 1000L}, {"n5", "der", false, 2000L},
                {"n2", "die", true, 3000L}, {"n3", "der", true, 4000L}, {"n5", "die", true, 5000L}});
        LiveRaceRules.Progress progress = LiveRaceRules.progress(GameRules.ARTICLES, items, stored, 5500);
        assertEquals(4, progress.answered());
        assertEquals(3, progress.correct());
        assertEquals(30, progress.score());
        assertEquals(3, progress.streak());
        assertEquals(Boolean.TRUE, progress.last());
        // Manche d'avant EVO-147 (réponses en tableau), rejouée comme parcours enregistré.
        JsonNode old = GameStore.JSON.valueToTree(List.of(sent("n1", "das", 500), sent("n2", "der", 1000), sent("n3", "der", 1500)));
        LiveRaceRules.Progress before = LiveRaceRules.progress(GameRules.ARTICLES, items, old, 2000);
        assertEquals(List.of(3, 2, 15), List.of(before.answered(), before.correct(), before.score()));
        List<LiveRaceRules.Step> steps = LiveRaceRules.timeline(GameRules.ARTICLES, items, old, 15, 2, 2000);
        assertEquals(4, steps.size(), "une étape par réponse, puis la fin");
        assertEquals(10, steps.get(0).score());
        List<LiveRaceRules.Step> fresh = LiveRaceRules.timeline(GameRules.ARTICLES, items, stored, 30, 3, 6000);
        assertEquals(30, fresh.get(fresh.size() - 2).score(), "retour compris");
        Set<String> flags = new HashSet<>();
        assertEquals(5, GameRules.articleTurns(items, stored, List.of(), flags).size());
        JsonNode kept = GameRules.articleAnswers(GameRules.articleTurns(items, stored, List.of(), flags));
        assertEquals(2, kept.path("attempts").path("n5").size(), "la manche garde ses réponses retenues");
    }
}
