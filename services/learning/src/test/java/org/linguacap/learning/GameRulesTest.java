package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.BooleanNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import jakarta.ws.rs.WebApplicationException;
import java.io.IOException;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Answer;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameRules.Outcome;

/**
 * Notation recalculée des jeux (EVO-121, EVO-123) : chaque formule, bornes de temps, réponses tardives et doublons,
 * manche trop rapide, rejeu de Paires, tolérance de frappe sur les cas partagés avec l'interface
 * (contracts/typing-tolerance.json), contenus des manches et vue du joueur sans corrigé.
 */
class GameRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private static List<Item> cards(int count) {
        List<Item> items = new ArrayList<>();
        for (int index = 0; index < count; index++) {
            items.add(Item.card("c" + index, "Wort" + index, index % 2 == 0 ? "das" : null, "mot " + index, "word " + index,
                    index % 2 == 0 ? "noun" : "verb", "meaning"));
        }
        return items;
    }

    private static Answer answer(String itemId, JsonNode value, long atMs) {
        return new Answer(itemId, value, null, atMs);
    }

    private static int status(org.junit.jupiter.api.function.Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    @Test
    void associerEtEcouteDonnentDixPointsParBonneReponse() {
        List<Item> items = cards(4);
        List<Answer> answers = List.of(answer("c0", TextNode.valueOf("c0"), 1000), answer("c1", TextNode.valueOf("c2"), 2000),
                answer("c2", TextNode.valueOf("c2"), 3000));
        Outcome match = GameRules.score(GameRules.MATCH, items, answers, 4000L, 5000);
        assertEquals(20, match.score());
        assertEquals(40, match.maxScore());
        assertEquals(2, match.correct());
        assertEquals(4, match.total());
        assertEquals("mot 3", match.details().get(3).expected(), "élément sans réponse : faux, avec sa réponse");
        Outcome listening = GameRules.score(GameRules.LISTENING, items, List.of(answer("c0", TextNode.valueOf(" Mot 0 "), 900),
                answer("c1", TextNode.valueOf("word 1"), 1900), answer("c2", TextNode.valueOf("mot 3"), 2900)), 3000L, 3000);
        assertEquals(20, listening.score(), "traduction française ou anglaise (EVO-070), casse et espaces ignorés");
    }

    @Test
    void ecrireLeMotDonneDixPourExactEtCinqPourPresque() {
        List<Item> items = List.of(Item.card("k", "Kopf", "der", "la tête", null, "noun", "meaning"),
                Item.card("m", "Mädchen", "das", "la fille", null, "noun", "recall"),
                Item.card("g", "gehen", null, "aller", null, "verb", "meaning"));
        Outcome outcome = GameRules.score(GameRules.TYPING, items, List.of(answer("k", TextNode.valueOf("der Kopf"), 3000),
                answer("m", TextNode.valueOf("das Maedchen"), 6000), answer("g", TextNode.valueOf("laufen"), 9000)), 9000L, 9000);
        assertEquals(15, outcome.score());
        assertEquals(30, outcome.maxScore());
        assertEquals(2, outcome.correct());
        assertEquals("gehen", outcome.details().get(2).expected());
    }

    @Test
    void ecrireLeMotCompteLIndiceLeRetourDUneCarteManqueeEtLaSerie() {
        List<Item> items = List.of(Item.card("k", "Kopf", "der", "la tête", "the head", "noun", "meaning"),
                Item.card("m", "Mädchen", "das", "la fille", "the girl", "noun", "recall"),
                Item.card("g", "gehen", null, "aller", "to go", "verb", "meaning"),
                Item.card("a", "sich anmelden", null, "s’inscrire", "to register", "verb", "meaning"));
        List<Answer> answers = List.of(new Answer("k", TextNode.valueOf("der Kopf"), null, 1000L, true),
                answer("m", TextNode.valueOf("das Madchen"), 2000), answer("g", TextNode.valueOf("laufen"), 3000),
                answer("a", TextNode.valueOf("anmelden"), 4000), answer("g", TextNode.valueOf("gehen"), 5000),
                answer("g", TextNode.valueOf("gehen"), 6000), answer("k", TextNode.valueOf("der Kopf"), 7000));
        Outcome outcome = GameRules.score(GameRules.TYPING, items, answers, 7000L, 7000);
        assertEquals(20, outcome.score(), "exact avec l'indice 5, sans tréma 5, faux 0, sans « sich » 5, retour retrouvé 5");
        assertEquals(40, outcome.maxScore(), "10 points par carte au plus, comme avant");
        assertEquals(3, outcome.correct(), "justes ou presque du premier coup");
        assertEquals(4, outcome.total());
        assertEquals(2, outcome.bestStreak(), "série : deux justes, une faute, puis deux justes (retour compris)");
        GameRules.Detail kopf = outcome.details().get(0);
        assertTrue(kopf.correct());
        assertEquals("der Kopf", kopf.expected());
        assertNull(kopf.given(), "réponse exacte : rien à montrer");
        assertEquals(5, kopf.points());
        assertEquals(Boolean.TRUE, kopf.hint());
        GameRules.Detail madchen = outcome.details().get(1);
        assertEquals("das Madchen", madchen.given(), "presque : la réponse écrite est montrée");
        assertNull(madchen.hint());
        GameRules.Detail gehen = outcome.details().get(2);
        assertFalse(gehen.correct());
        assertEquals("laufen", gehen.given());
        assertEquals(5, gehen.points(), "0 puis 5 au retour");
        assertEquals(Boolean.TRUE, gehen.recovered());
        assertNull(kopf.recovered(), "carte juste : pas de retour, la réponse suivante est ignorée");
        assertEquals("sich anmelden", outcome.details().get(3).expected());
        // Un presque avec l'indice ne rapporte rien ; un retour immédiat (sans autre réponse entre les deux) est ignoré.
        Outcome hinted = GameRules.score(GameRules.TYPING, items, List.of(new Answer("m", TextNode.valueOf("das Maedchen"), null,
                1000L, true), answer("g", TextNode.valueOf("geh"), 2000), answer("g", TextNode.valueOf("gehen"), 3000)), 3000L, 3000);
        assertEquals(0, hinted.score());
        assertEquals(1, hinted.correct());
        assertNull(hinted.details().get(2).recovered());
        assertNull(hinted.details().get(3).points(), "carte pas jouée : fausse, sans points");
        assertFalse(hinted.details().get(3).correct());
        // Retour manqué : 0 point ; indice au retour : 0 au moins.
        Outcome missed = GameRules.score(GameRules.TYPING, items, List.of(answer("g", TextNode.valueOf(""), 1000),
                answer("k", TextNode.valueOf("der Kopf"), 2000), new Answer("g", TextNode.valueOf("gehen"), null, 3000L, true)),
                3000L, 3000);
        assertEquals(10, missed.score());
        assertEquals(Boolean.TRUE, missed.details().get(2).recovered());
        assertNull(missed.details().get(2).given(), "« Je ne sais pas » : aucune réponse écrite");
    }

    @Test
    void ecouteAccepteUnSensJusteEtIgnoreLIndice() {
        List<Item> items = List.of(Item.card("h1", "Hallo!", null, "Bonjour !", "Hello!", "interjection", "meaning"),
                Item.card("h2", "Grüß Gott!", null, "Salut ! (dans le Sud)", "Hello!", "interjection", "meaning"),
                Item.card("t", "Tisch", "der", "la table", "the table", "noun", "meaning"));
        Outcome outcome = GameRules.score(GameRules.LISTENING, items, List.of(
                new Answer("h1", TextNode.valueOf("Salut ! (dans le Sud)"), null, 1000L, true),
                answer("t", TextNode.valueOf("la chaise"), 2000), answer("h2", TextNode.valueOf("hello!"), 3000),
                answer("t", TextNode.valueOf("the table"), 4000)), 4000L, 4000);
        assertEquals(25, outcome.score(), "sens juste d'une autre carte : juste (10), faux (0), anglais (10), retour (5)");
        assertEquals(2, outcome.correct());
        assertNull(outcome.details().get(0).hint(), "pas d'indice à l'Écoute");
        assertEquals("la chaise", outcome.details().get(2).given());
        Outcome typographic = GameRules.score(GameRules.LISTENING, List.of(
                Item.card("o", "Ei", "das", "l’œuf", "the egg", "noun", "meaning"),
                Item.card("b", "Brot", "das", "le pain", "the bread", "noun", "meaning"),
                Item.card("g", "Guten Tag!", null, "Bonjour !", "Good day!", "interjection", "meaning")),
                List.of(answer("b", TextNode.valueOf("l’œuf"), 1000), answer("o", TextNode.valueOf("bonjour !"), 2000)), 2000L, 2000);
        assertEquals("l’œuf", typographic.details().get(1).given(), "traduction choisie telle que le cours l'écrit");
        assertEquals("Bonjour !", typographic.details().get(0).given(), "ponctuation finale gardée");
        assertEquals("la table", outcome.details().get(2).expected());
        assertEquals(Boolean.TRUE, outcome.details().get(2).recovered());
        Set<String> flags = new HashSet<>();
        GameRules.cardTurns(GameRules.LISTENING, items, List.of(answer("h1", TextNode.valueOf("Bonjour !"), 100)), flags);
        assertTrue(flags.contains(GameRules.TOO_FAST), "réponse en moins de 250 ms");
    }

    @Test
    void ecrireLeMotNeTireQueDesMotsQuiSEcrivent() {
        assertTrue(GameContent.typable("Kopf"));
        assertTrue(GameContent.typable("Wie geht’s?"));
        assertTrue(GameContent.typable("Tschüss / Tschüs"));
        assertTrue(GameContent.typable("Guten Morgen / Guten Tag"));
        assertTrue(GameContent.typable("Wie spät ist es?"), "quatre mots");
        assertFalse(GameContent.typable("Entschuldigung, wo ist der Bahnhof?"), "phrase entière");
        assertFalse(GameContent.typable("Ich heiße …"), "phrase à compléter");
        assertFalse(GameContent.typable("Ich heiße ..."));
        assertFalse(GameContent.typable("Hallo / Guten Tag"), "formes de longueurs différentes");
        assertFalse(GameContent.typable("Donaudampfschifffahrtsgesellschaft"), "plus de 32 caractères");
    }

    @Test
    void contreLaMontreEtDerDieDasRetirentCinqPointsParErreurSansPasserSousZero() {
        List<Item> items = cards(4);
        List<Answer> speed = List.of(new Answer("c0", BooleanNode.TRUE, "c0", 1000L), new Answer("c1", BooleanNode.FALSE, "c2", 2000L),
                new Answer("c2", BooleanNode.TRUE, "c1", 3000L), new Answer("c3", BooleanNode.TRUE, "inconnue", 4000L));
        Outcome outcome = GameRules.score(GameRules.SPEED, items, speed, 5000L, 5000);
        assertEquals(10, outcome.score(), "2 justes (+20), 2 fausses (−10)");
        assertEquals(4, outcome.total(), "seuls les éléments montrés comptent");
        Outcome zero = GameRules.score(GameRules.SPEED, items, List.of(new Answer("c0", BooleanNode.FALSE, "c0", 1000L)), 2000L, 2000);
        assertEquals(0, zero.score(), "jamais sous zéro");
        List<Item> nouns = List.of(new Item("n1", "Haus", "das", "maison", null, "noun", null, null, null, null, null),
                new Item("n2", "Katze", "die", "chat", null, "noun", null, null, null, null, null),
                new Item("n3", "Hund", "der", "chien", null, "noun", null, null, null, null, null));
        Outcome articles = GameRules.score(GameRules.ARTICLES, nouns, List.of(answer("n1", TextNode.valueOf("das"), 800),
                answer("n2", TextNode.valueOf("Die"), 1600), answer("n3", TextNode.valueOf("die"), 2400)), 3000L, 3000);
        assertEquals(15, articles.score());
        assertEquals(30, articles.maxScore());
        assertEquals("der", articles.details().get(2).expected());
    }

    @Test
    void relierLesMotsCorrigeChaqueMotAvecLaTraductionRelieeEtLaMeilleureSerie() {
        List<Item> items = List.of(
                Item.card("h", "Hund", "der", "le chien", "dog", "noun", "meaning", "Hunde", null),
                Item.card("k", "Katze", "die", "le chat", "cat", "noun", "meaning", "Katzen", null),
                Item.card("g", "gehen", null, "aller", "to go", "verb", "meaning", null, null),
                Item.card("l", "laufen", null, "courir", "to run", "verb", "meaning", null, null),
                Item.card("m", "Mama", "die", "maman", "mum", "noun", "meaning", "Mamas", null));
        Outcome outcome = GameRules.score(GameRules.MATCH, items, List.of(answer("h", TextNode.valueOf("h"), 1000),
                answer("k", TextNode.valueOf("k"), 2000), answer("g", TextNode.valueOf("l"), 3000),
                answer("l", TextNode.valueOf("l"), 4000), answer("m", TextNode.valueOf("inconnue"), 5000)), 6000L, 6000);
        assertEquals(30, outcome.score(), "10 par mot relié du premier coup, rien de retiré pour une erreur");
        assertEquals(50, outcome.maxScore());
        assertEquals(3, outcome.correct());
        assertEquals(5, outcome.total());
        assertEquals(2, outcome.bestStreak(), "Hund puis Katze, d'affilée");
        GameRules.Detail gehen = outcome.details().get(2);
        assertFalse(gehen.correct());
        assertEquals("aller", gehen.expected());
        assertEquals("courir", gehen.given(), "traduction reliée par erreur");
        assertNull(gehen.recovered(), "pas de retour à Relier les mots");
        assertEquals("Hunde", outcome.details().get(0).plural(), "pluriel du cours, juste ou non");
        assertNull(outcome.details().get(0).expected());
        assertNull(outcome.details().get(4).given(), "carte reliée inconnue : rien à montrer");
        assertEquals("Mamas", outcome.details().get(4).plural());
    }

    @Test
    void relierLesMotsEtContreLaMontreNeComptentJamaisFauxUnSensJuste() {
        List<Item> items = List.of(Item.card("a", "Abend", "der", "le soir", "evening", "noun", "meaning", "Abende", null),
                Item.card("b", "Abend", "der", "le soir", "evening", "noun", "recall", "Abende", null),
                Item.card("c", "Morgen", "der", "le matin", "morning", "noun", "meaning", null, null),
                Item.card("d", "Abendessen", "das", "le dîner", "evening", null, "meaning", null, null));
        Outcome match = GameRules.score(GameRules.MATCH, items, List.of(answer("a", TextNode.valueOf("b"), 1000),
                answer("c", TextNode.valueOf("a"), 2000)), 3000L, 3000);
        assertEquals(10, match.score(), "même traduction : l'une ou l'autre carte est juste");
        assertTrue(match.details().get(0).correct());
        Outcome speed = GameRules.score(GameRules.SPEED, items, List.of(new Answer("a", BooleanNode.TRUE, "b", 1000L),
                new Answer("c", BooleanNode.FALSE, "a", 2000L), new Answer("b", BooleanNode.TRUE, "d", 3000L),
                new Answer("d", BooleanNode.FALSE, "c", 4000L)), 5000L, 5000);
        assertEquals(40, speed.score(), "« vrai » d'une traduction de même sens (française ou anglaise) : juste");
        assertEquals(4, speed.correct());
    }

    @Test
    void contreLaMontreRendLesCinqPointsDUneCarteManqueeRetrouveeASonRetour() {
        List<Item> items = List.of(Item.card("c0", "Hund", "der", "le chien", null, "noun", "meaning", "Hunde", null),
                Item.card("c1", "Katze", "die", "le chat", null, "noun", "meaning", "Katzen", null),
                Item.card("c2", "gehen", null, "aller", null, "verb", "meaning", null, null),
                Item.card("c3", "laufen", null, "courir", null, "verb", "meaning", null, null));
        List<Answer> answers = List.of(
                new Answer("c0", BooleanNode.TRUE, "c1", 1000L),   // faux : −5
                new Answer("c1", BooleanNode.TRUE, "c1", 2000L),   // juste : +10
                new Answer("c2", BooleanNode.FALSE, "c2", 3000L),  // faux : −5
                new Answer("c2", BooleanNode.TRUE, "c2", 3600L),   // retour immédiat : ignoré
                new Answer("c0", BooleanNode.TRUE, "c0", 4500L),   // retour retrouvé : +5
                new Answer("c0", BooleanNode.TRUE, "c0", 5500L),   // troisième réponse : ignorée
                new Answer("c1", BooleanNode.FALSE, "c1", 6500L),  // carte juste répondue de nouveau : ignorée
                new Answer("c3", BooleanNode.TRUE, "c3", 7500L),   // juste : +10
                new Answer("c2", BooleanNode.TRUE, "c0", 8500L));  // retour manqué : 0
        Outcome outcome = GameRules.score(GameRules.SPEED, items, answers, 9000L, 9000);
        assertEquals(15, outcome.score(), "−5 +10 −5 +5 +10 +0");
        assertEquals(40, outcome.maxScore(), "10 par carte au plus, comme avant");
        assertEquals(2, outcome.correct(), "justes du premier coup");
        assertEquals(4, outcome.total(), "cartes répondues");
        assertEquals(2, outcome.bestStreak(), "retour retrouvé compris : Hund retrouvé puis laufen");
        GameRules.Detail hund = outcome.details().get(0);
        assertFalse(hund.correct());
        assertEquals("le chien", hund.expected());
        assertEquals("le chat", hund.given(), "traduction montrée à la réponse fausse");
        assertEquals(Boolean.TRUE, hund.recovered());
        assertEquals("Hunde", hund.plural());
        GameRules.Detail gehen = outcome.details().get(2);
        assertEquals("aller", gehen.given(), "« faux » dit de la bonne traduction");
        assertEquals(Boolean.FALSE, gehen.recovered());
        assertNull(outcome.details().get(1).recovered(), "carte juste : pas de retour");
        assertNull(outcome.details().get(1).given());
    }

    @Test
    void contreLaMontreSertLaNatureDuMotSansLeResteDeLaCarte() {
        Item card = Item.card("c0", "Hund", "der", "le chien", "dog", "noun", "meaning", "Hunde",
                new CardRules.AudioRef("a1-lexique", 1, 0.5, 1.2));
        GameRules.ItemView speed = GameRules.view(GameRules.SPEED, card);
        assertEquals("noun", speed.kind(), "nature du mot : traductions fausses vraisemblables");
        assertEquals("der", speed.article());
        assertNull(speed.plural());
        assertNull(speed.audio());
        GameRules.ItemView match = GameRules.view(GameRules.MATCH, card);
        assertNull(match.kind(), "Relier les mots garde sa forme");
        assertNull(match.plural());
        JsonNode json = JSON.valueToTree(card);
        assertEquals("Hunde", json.path("plural").asText(), "pluriel et son gardés avec la manche pour la fin");
        assertTrue(json.has("audio"));
        assertFalse(JSON.valueToTree(Item.card("c1", "gehen", null, "aller", null, "verb", "meaning")).has("plural"));
    }

    @Test
    void lesReponsesTardivesLesDoublonsEtLeTempsDeclareSontBornes() {
        List<Item> items = cards(3);
        List<Answer> answers = List.of(new Answer("c0", BooleanNode.TRUE, "c0", 1000L),
                new Answer("c0", BooleanNode.FALSE, "c0", 2000L), new Answer("c1", BooleanNode.TRUE, "c1", 61_000L),
                new Answer("inconnu", BooleanNode.TRUE, "c0", 3000L));
        Outcome outcome = GameRules.score(GameRules.SPEED, items, answers, 120_000L, 62_000);
        assertEquals(10, outcome.score(), "doublon : la première réponse compte ; au-delà de 60,5 s : ignorée");
        assertTrue(outcome.flags().contains(GameRules.LATE));
        assertTrue(outcome.flags().contains(GameRules.CLOCK), "temps déclaré au-delà de l'horloge + 2 s");
        assertEquals(60_000, outcome.durationMs(), "un jeu chronométré compte 60 s au plus");
        Set<String> flags = new HashSet<>();
        assertEquals(12_000, GameRules.duration(GameRules.MEMORY, 12_000L, 10_500, flags), "dans la marge de 2 s");
        assertTrue(flags.isEmpty());
        assertEquals(400, status(() -> GameRules.duration(GameRules.MEMORY, -1L, 1000, new HashSet<>())));
        List<Answer> many = new ArrayList<>();
        for (int index = 0; index < 401; index++) many.add(answer("c0", TextNode.valueOf("c0"), index * 1000L));
        assertEquals(400, status(() -> GameRules.score(GameRules.MATCH, items, many, 1000L, 1000)));
    }

    @Test
    void uneReponseEnMoinsDe250MsMarqueLaMancheTropRapide() {
        List<Item> items = cards(3);
        Outcome fast = GameRules.score(GameRules.MATCH, items, List.of(answer("c0", TextNode.valueOf("c0"), 400),
                answer("c1", TextNode.valueOf("c1"), 500), answer("c2", TextNode.valueOf("c2"), 1200)), 1500L, 1500);
        assertTrue(fast.flags().contains(GameRules.TOO_FAST));
        assertEquals(30, fast.score(), "le résultat est gardé");
        Outcome first = GameRules.score(GameRules.MATCH, items, List.of(answer("c0", TextNode.valueOf("c0"), 100)), 500L, 500);
        assertTrue(first.flags().contains(GameRules.TOO_FAST), "première réponse en moins de 250 ms");
        Outcome human = GameRules.score(GameRules.MATCH, items, List.of(answer("c0", TextNode.valueOf("c0"), 800),
                answer("c1", TextNode.valueOf("c1"), 1600)), 2000L, 2000);
        assertFalse(human.flags().contains(GameRules.TOO_FAST));
        Outcome missing = GameRules.score(GameRules.MATCH, items, List.of(new Answer("c0", TextNode.valueOf("c0"), null, null)),
                500L, 500);
        assertTrue(missing.flags().contains(GameRules.TOO_FAST), "instant absent : compté comme immédiat");
    }

    private static List<Item> tiles() {
        return tiles(6);
    }

    private static List<Item> tiles(int pairs) {
        List<Item> tiles = new ArrayList<>();
        for (int pair = 1; pair <= pairs; pair++) {
            tiles.add(new Item("d" + pair, "Wort" + pair, null, null, null, null, null, "de", "p" + pair, null, null));
            tiles.add(new Item("f" + pair, "mot" + pair, null, null, null, null, null, "fr", "p" + pair, null, null));
        }
        return tiles;
    }

    private static List<Answer> flips(String... ids) {
        List<Answer> flips = new ArrayList<>();
        for (int index = 0; index < ids.length; index++) flips.add(new Answer(ids[index], null, null, 1000L * (index + 1)));
        return flips;
    }

    @Test
    void pairesRejoueLeJournalDesRetournements() {
        Outcome perfect = GameRules.score(GameRules.MEMORY, tiles(), flips("d1", "f1", "d2", "f2", "d3", "f3", "d4", "f4",
                "d5", "f5", "d6", "f6"), 12_000L, 13_000);
        assertEquals(600 - 6, perfect.score(), "100·6 − 10·0 − ⌊12/2⌋");
        assertEquals(600, perfect.maxScore());
        assertEquals(6, perfect.correct());
        Outcome misses = GameRules.score(GameRules.MEMORY, tiles(), flips("d1", "f2", "d1", "f1", "f1", "d2", "d2", "f2",
                "d2", "d3", "f3"), 30_000L, 31_000);
        // Coups : (d1,f2) raté, (d1,f1) trouvé, f1 déjà trouvée ignorée, (d2,d2) même tuile ignorée puis (d2,f2) trouvé,
        // d2 trouvée ignorée, (d3,f3) trouvé : 3 paires en 4 coups, 30 s.
        assertEquals(300 - 10 - 15, misses.score());
        assertEquals(3, misses.correct());
        Outcome none = GameRules.score(GameRules.MEMORY, tiles(), flips("d1", "f2", "d1", "f3"), 600_000L, 600_000);
        assertEquals(0, none.score(), "jamais sous zéro");
        assertFalse(none.details().get(0).correct());
        Outcome fast = GameRules.score(GameRules.MEMORY, tiles(), List.of(new Answer("d1", null, null, 50L),
                new Answer("f1", null, null, 100L)), 1000L, 1000);
        assertTrue(fast.flags().contains(GameRules.TOO_FAST));
    }

    /** Retournements d'un sans-faute sur {@code pairs} paires, une seconde par retournement. */
    private static List<Answer> perfect(int pairs) {
        List<String> ids = new ArrayList<>();
        for (int pair = 1; pair <= pairs; pair++) {
            ids.add("d" + pair);
            ids.add("f" + pair);
        }
        return flips(ids.toArray(String[]::new));
    }

    @Test
    void pairesHuitEtDixRameneesASixPairesPourDesRecordsComparables() {
        Outcome six = GameRules.score(GameRules.MEMORY, tiles(6), perfect(6), 12_000L, 13_000);
        Outcome eight = GameRules.score(GameRules.MEMORY, tiles(8), perfect(8), 16_000L, 17_000);
        Outcome ten = GameRules.score(GameRules.MEMORY, tiles(10), perfect(10), 20_000L, 21_000);
        assertEquals(594, six.score(), "six paires : le barème d'avant");
        assertEquals(594, eight.score(), "(800 − 8) × 6 / 8 : même échelle");
        assertEquals(594, ten.score(), "(1000 − 10) × 6 / 10 : même échelle");
        assertEquals(List.of(600, 600, 600), List.of(six.maxScore(), eight.maxScore(), ten.maxScore()), "600 au plus");
        assertEquals(List.of(6, 8, 10), List.of(six.total(), eight.total(), ten.total()), "total : paires du plateau");
        assertEquals(10, ten.moves(), "coups joués");
        assertEquals(0, ten.hints());
        Outcome misses = GameRules.score(GameRules.MEMORY, tiles(8), flips("d1", "f2", "d1", "f1", "d2", "f2"), 40_000L,
                41_000);
        assertEquals((200 - 10 - 20) * 6 / 8, misses.score(), "2 paires en 3 coups, 40 s, arrondi vers le bas");
        assertEquals(3, misses.moves());
        assertEquals(2, misses.correct());
        assertEquals(8, misses.total());
        assertEquals(594, GameRules.score(GameRules.MEMORY, tiles(4), perfect(4), 8_000L, 9_000).score(),
                "quatre paires d'un défi du jour : (400 − 4) × 6 / 4");
    }

    @Test
    void pairesCoupDePouceApresTroisCoupsManquesPourVingtPoints() {
        // Coup de pouce trop tôt (aucun coup, puis deux coups manqués) : ignoré ; après trois coups manqués : compté ;
        // un second à la suite : ignoré (les coups manqués repartent de zéro).
        Outcome outcome = GameRules.score(GameRules.MEMORY, tiles(), flips("hint", "d1", "f2", "d1", "f3", "hint", "d1",
                "f4", "hint", "hint", "d1", "f1"), 20_000L, 21_000);
        assertEquals(1, outcome.hints());
        assertEquals(4, outcome.moves(), "un coup de pouce n'est pas un coup");
        assertEquals(1, outcome.correct());
        assertEquals(100 - 30 - 20 - 10, outcome.score(), "100 − 3 × 10 − 20 − ⌊20/2⌋");
        // La carte retournée reste ouverte pendant le coup de pouce : il montre sa paire.
        Outcome open = GameRules.score(GameRules.MEMORY, tiles(), flips("d1", "f2", "d1", "f3", "d1", "f4", "d1", "hint",
                "f1"), 10_000L, 11_000);
        assertEquals(1, open.hints());
        assertEquals(1, open.correct(), "(d1, f1) trouvé malgré le coup de pouce entre les deux cartes");
        assertEquals(4, open.moves());
        // Trois nouveaux coups manqués : un second coup de pouce est offert.
        Outcome again = GameRules.score(GameRules.MEMORY, tiles(), flips("d1", "f2", "d1", "f3", "d1", "f4", "hint",
                "d1", "f5", "d1", "f6", "d2", "f3", "hint"), 10_000L, 11_000);
        assertEquals(2, again.hints());
        assertEquals(0, again.correct());
        // Tout trouvé : plus de coup de pouce.
        List<Answer> done = new ArrayList<>(perfect(6));
        done.add(new Answer("hint", null, null, 13_000L));
        assertEquals(0, GameRules.score(GameRules.MEMORY, tiles(), done, 13_000L, 14_000).hints());
        GameRules.MemoryReplay replay = GameRules.memoryReplay(tiles(), flips("d1", "f2", "d1", "f1", "d2", "f2"));
        assertEquals(List.of(false, true, true), replay.moves());
        assertEquals(2, replay.foundStreak(), "deux paires d'affilée à la fin");
    }

    @Test
    void pairesTaillesDemandeesEtRefusees() {
        assertEquals(6, GameRules.memoryPairs(GameRules.MEMORY, null), "six paires par défaut");
        assertEquals(6, GameRules.memoryPairs(GameRules.MATCH, null));
        assertEquals(8, GameRules.memoryPairs(GameRules.MEMORY, 8));
        assertEquals(10, GameRules.memoryPairs(GameRules.MEMORY, 10));
        assertEquals(400, status(() -> GameRules.memoryPairs(GameRules.MEMORY, 7)));
        assertEquals(400, status(() -> GameRules.memoryPairs(GameRules.MEMORY, 12)));
        assertEquals(400, status(() -> GameRules.memoryPairs(GameRules.MATCH, 8)), "pairs : Paires cachées seulement");
        assertEquals(600, GameRules.rules(GameRules.MEMORY, tiles(10)).maxScore(), "600 quelle que soit la taille");
        assertTrue(GameRules.memoryLacking(10).contains("10 paires"));
    }

    @Test
    void phraseEnDesordreDonneVingtPuisDixPoints() {
        Item item = new Item("s1", "das Haus", "das", "la maison", null, null, null, null, null,
                List.of("groß.", "Das", "ist", "Haus"), "Das Haus ist groß.");
        assertTrue(GameRules.sentenceCorrect(item, List.of("k1", "k3", "k2", "k0")));
        assertFalse(GameRules.sentenceCorrect(item, List.of("k3", "k1", "k2", "k0")));
        assertEquals(400, status(() -> GameRules.sentenceCorrect(item, List.of("k1", "k3", "k2"))));
        assertEquals(400, status(() -> GameRules.sentenceCorrect(item, List.of("k1", "k1", "k2", "k0"))));
        assertEquals(400, status(() -> GameRules.sentenceCorrect(item, List.of("k1", "k3", "k2", "k9"))));
        Item twin = new Item("s2", "", null, "", null, null, null, null, null, List.of("die", "Katze", "die"),
                "die Katze die");
        assertTrue(GameRules.sentenceCorrect(twin, List.of("k2", "k1", "k0")), "deux mots identiques s'échangent");
        ObjectNode answers = JSON.createObjectNode();
        ObjectNode attempts = answers.putObject("attempts");
        attempts.putArray("s1").addObject().put("correct", true).put("atMs", 4000);
        attempts.putArray("s2").add(JSON.createObjectNode().put("correct", false).put("atMs", 9000))
                .add(JSON.createObjectNode().put("correct", true).put("atMs", 14000));
        Item third = new Item("s3", "", null, "", null, null, null, null, null, List.of("b", "a"), "a b");
        Outcome outcome = GameRules.sentenceOutcome(List.of(item, twin, third), answers, 20_000L, 20_000);
        assertEquals(30, outcome.score());
        assertEquals(60, outcome.maxScore());
        assertEquals(2, outcome.correct());
        assertEquals("a b", outcome.details().get(2).expected());
        assertFalse(outcome.flags().contains(GameRules.TOO_FAST));
        assertEquals(20, GameRules.sentencePoints(1, true));
        assertEquals(10, GameRules.sentencePoints(2, true));
        assertEquals(0, GameRules.sentencePoints(2, false));
    }

    @Test
    void phraseEnDesordreIndicePlacesEtCorrection() {
        Item item = new Item("s1", "das Haus", "das", "la maison", null, null, null, null, null,
                List.of("groß.", "Das", "ist", "Haus"), "Das Haus ist groß.", null, null,
                "Le verbe conjugué (« ist ») est en 2e position.");
        // Places : « Das » et « groß. » justes, « ist » et « Haus » échangés.
        assertEquals(List.of(true, false, false, true), GameRules.sentencePlaced(item, List.of("k1", "k2", "k3", "k0")));
        // Indice : mots justes du début gardés, morceau suivant (non placé d'abord).
        assertEquals(new GameRules.SentenceHint(0, "k1"), GameRules.sentenceHint(item, List.of()));
        assertEquals(new GameRules.SentenceHint(1, "k3"), GameRules.sentenceHint(item, List.of("k1", "k2")));
        assertEquals(new GameRules.SentenceHint(1, "k3"), GameRules.sentenceHint(item, List.of("k1", "k2", "k3")),
                "le morceau attendu, même déjà placé plus loin");
        assertEquals(new GameRules.SentenceHint(4, null), GameRules.sentenceHint(item, List.of("k1", "k3", "k2", "k0")),
                "phrase déjà juste : rien à montrer");
        assertEquals(400, status(() -> GameRules.sentenceHint(item, List.of("k1", "k1"))));
        assertEquals(400, status(() -> GameRules.sentenceHint(item, List.of("k9"))));
        Item twin = new Item("s2", "", null, "", null, null, null, null, null, List.of("die", "Katze", "die"), "die Katze die");
        assertEquals(new GameRules.SentenceHint(1, "k1"), GameRules.sentenceHint(twin, List.of("k2")),
                "deux mots identiques s'échangent");
        assertEquals(List.of(true, true, true), GameRules.sentencePlaced(twin, List.of("k2", "k1", "k0")));
        // Barème : l'indice retire 5 points à la phrase réussie (15 puis 5), rien à une phrase manquée ; 20 au plus.
        assertEquals(15, GameRules.sentencePoints(1, true, true));
        assertEquals(5, GameRules.sentencePoints(2, true, true));
        assertEquals(0, GameRules.sentencePoints(2, false, true));
        ObjectNode answers = JSON.createObjectNode();
        ObjectNode attempts = answers.putObject("attempts");
        attempts.putArray("s1").add(JSON.createObjectNode().put("correct", false).put("atMs", 3000)
                        .set("order", JSON.createArrayNode().add("k1").add("k2").add("k3").add("k0")))
                .add(JSON.createObjectNode().put("correct", true).put("atMs", 9000));
        ArrayNode missed = attempts.putArray("s2");
        missed.add(JSON.createObjectNode().put("correct", false).put("atMs", 12000));
        missed.add(JSON.createObjectNode().put("correct", false).put("atMs", 15000)
                .set("order", JSON.createArrayNode().add("k1").add("k0").add("k2")));
        answers.putObject("hints").putObject("s1").put("atMs", 5000).put("position", 1);
        Outcome outcome = GameRules.sentenceOutcome(List.of(item, twin), answers, 20_000L, 20_000);
        assertEquals(5, outcome.score(), "second essai avec l'indice");
        assertEquals(40, outcome.maxScore(), "20 par phrase, indice ou non");
        GameRules.Detail first = outcome.details().get(0);
        assertTrue(first.correct());
        assertEquals("Das Haus ist groß.", first.expected(), "la phrase juste, même réussie");
        assertEquals("Das ist Haus groß.", first.given(), "la phrase proposée au premier essai");
        assertEquals("Le verbe conjugué (« ist ») est en 2e position.", first.note());
        assertEquals(5, first.points());
        GameRules.Detail second = outcome.details().get(1);
        assertFalse(second.correct());
        assertEquals("die Katze die", second.expected());
        assertEquals("Katze die die", second.given(), "le dernier essai manqué");
        assertNull(second.note());
        assertEquals(0, second.points());
        // Avancement d'une partie en direct : même barème.
        assertEquals(5, LiveRaceRules.progress(GameRules.SENTENCE, List.of(item, twin), answers, 20_000).score());
    }

    @Test
    void laToleranceDeFrappeSuitLesCasPartagesAvecLInterface() throws IOException {
        JsonNode cases = JSON.readTree(Path.of("..", "..", "contracts", "typing-tolerance.json").toFile()).path("cases");
        assertTrue(cases.size() >= 20);
        for (JsonNode item : cases) {
            GameRules.Verdict verdict = GameRules.typed(item.path("word").asText(), item.path("article").isNull() ? null
                    : item.path("article").asText(), item.path("partOfSpeech").asText(), item.path("facet").asText(),
                    item.path("input").asText());
            assertEquals(item.path("verdict").asText(), verdict.name().toLowerCase(java.util.Locale.ROOT), item.toString());
        }
        assertEquals(1, GameRules.editDistance("kopf", "kpof"), "inversion de deux lettres voisines");
    }

    @Test
    void laVueDuJoueurNeDonneJamaisLeCorrige() {
        Item noun = new Item("n1", "Haus", "das", "la maison", "the house", "noun", null, null, null, null, null);
        assertNull(GameRules.view(GameRules.ARTICLES, noun).article());
        Item tile = new Item("t1", "Haus", "das", "la maison", null, null, null, "de", "p1", null, null);
        assertEquals("das", GameRules.view(GameRules.MEMORY, tile).article(), "article d'une tuile allemande (aide)");
        Item sentence = new Item("s1", "das Haus", "das", "la maison", null, null, null, null, null,
                List.of("groß.", "Das", "ist", "Haus"), "Das Haus ist groß.");
        GameRules.ItemView view = GameRules.view(GameRules.SENTENCE, sentence);
        assertEquals(List.of("k0", "k1", "k2", "k3"), view.tokens().stream().map(GameRules.Token::id).toList());
        assertNull(view.article());
        assertTrue(GameStore.write(view).indexOf("Das Haus ist groß.") < 0, "la phrase juste n'est jamais servie");
        assertEquals("p1", GameRules.view(GameRules.MEMORY, tile).pair(), "paire servie : le serveur rejoue les retournements");
        assertNull(GameRules.view(GameRules.ARTICLES, noun).pair());
    }

    @Test
    void bornesDesManchesEtDesPeriodes() {
        Instant start = Instant.parse("2026-12-21T10:00:00Z");
        assertEquals(start.plusSeconds(75), GameRules.expiresAt(GameRules.SPEED, start), "60 s + 15 s");
        assertEquals(start.plusSeconds(1800), GameRules.expiresAt(GameRules.MEMORY, start), "30 min sans chrono");
        assertEquals(LocalDate.of(2026, 12, 21), GameRules.periodStart("week", Instant.parse("2026-12-27T22:30:00Z")),
                "dimanche 23 h 30 à Paris : semaine du lundi 21");
        assertEquals(LocalDate.of(2026, 12, 28), GameRules.periodStart("week", Instant.parse("2026-12-27T23:30:00Z")),
                "lundi 0 h 30 à Paris : nouvelle semaine");
        assertEquals(GameRules.ALL_TIME, GameRules.periodStart("all", start));
        assertTrue(GameRules.beats(50, 9000, 40, 1000L));
        assertTrue(GameRules.beats(50, 9000, 50, 10_000L), "même score, plus rapide");
        assertFalse(GameRules.beats(50, 9000, 50, 9000L));
        assertTrue(GameRules.beats(0, 9000, null, null), "premier record");
        assertEquals(400, status(() -> GameRules.roundGame(GameRules.MYSTERY)));
        assertEquals(400, status(() -> GameRules.roundGame("cards")));
        assertEquals(400, status(() -> GameRules.period("month")));
    }

    private static Content content(String ref, String word, String article, String translation, String example, long order) {
        return new Content(CardRules.LEXICON, ref, "A1", "a1-m", "Module", ref.substring(ref.lastIndexOf('/') + 1), null,
                word, article, null, article == null ? "verb" : "noun", translation, example, null, order, null);
    }

    @Test
    void lesManchesSontTireesDesCoursVusDeFaconReproductible() {
        List<Content> contents = new ArrayList<>();
        String[] words = {"Haus", "Katze", "Hund", "Tisch", "Buch", "Apfel", "Brot", "Wasser", "Schule", "Stadt", "Milch"};
        String[] articles = {"das", "die", "der", "der", "das", "der", "das", "das", "die", "die", "die"};
        for (int index = 0; index < words.length; index++) {
            contents.add(content("A1/a1-m/w" + index, words[index], articles[index], "mot " + index,
                    "Das ist ein schönes " + words[index] + " hier.", index));
        }
        contents.add(content("A1/a1-m/gehen", "gehen", null, "aller", "Ich gehe.", 50));
        List<Item> memory = GameContent.memoryItems(contents, new Random(7));
        assertEquals(12, memory.size());
        assertEquals(memory, GameContent.memoryItems(contents, new Random(7)), "même graine, même manche");
        assertEquals(6, memory.stream().map(Item::pair).distinct().count());
        List<Item> articles2 = GameContent.articleItems(contents, new Random(3));
        assertEquals(11, articles2.size(), "tous les noms (40 au plus)");
        assertNull(GameContent.articleItems(contents.subList(0, 9), new Random(3)), "10 noms au moins");
        List<Item> sentences = GameContent.sentenceItems(contents, new Random(5));
        assertEquals(5, sentences.size());
        for (Item sentence : sentences) {
            assertNotEquals(List.of(sentence.sentence().split(" ")), sentence.tokens(), "jamais dans l'ordre");
            assertEquals(6, sentence.tokens().size());
        }
        assertNull(GameContent.sentenceItems(contents.subList(0, 2), new Random(5)), "3 phrases au moins");
        assertNull(GameContent.memoryItems(contents.subList(0, 5), new Random(5)), "6 paires au moins");
    }

    @Test
    void pairesDeHuitOuDixPairesAvecPlurielEtSonDuCours() {
        List<Content> contents = new ArrayList<>();
        String[] words = {"Haus", "Katze", "Hund", "Tisch", "Buch", "Apfel", "Brot", "Wasser", "Schule", "Stadt"};
        for (int index = 0; index < words.length; index++) {
            contents.add(new Content(CardRules.LEXICON, "A1/a1-m/w" + index, "A1", "a1-m", "Module", "w" + index, null,
                    words[index], "das", index == 0 ? " die Häuser " : null, "noun", "mot " + index, null,
                    new CardRules.AudioRef("asset-" + index, 2, index, index + 0.8), index, "word " + index));
        }
        assertEquals(List.of(6, 8, 10), GameContent.memorySizes(contents));
        assertEquals(List.of(6, 8), GameContent.memorySizes(contents.subList(0, 9)));
        assertEquals(List.of(), GameContent.memorySizes(contents.subList(0, 5)), "moins de six mots : pas de Paires");
        List<Item> ten = GameContent.memoryItems(contents, new Random(11), 10);
        assertEquals(20, ten.size());
        assertEquals(10, ten.stream().map(Item::pair).distinct().count());
        assertNull(GameContent.memoryItems(contents.subList(0, 9), new Random(11), 10), "neuf mots : pas dix paires");
        Item house = ten.stream().filter(tile -> "de".equals(tile.lang()) && "Haus".equals(tile.word())).findFirst().orElseThrow();
        assertEquals("die Häuser", house.plural(), "pluriel du cours, sans espaces");
        assertEquals("asset-0@2", house.audio().key(), "segment du son du cours");
        Item french = ten.stream().filter(tile -> "fr".equals(tile.lang()) && house.pair().equals(tile.pair())).findFirst()
                .orElseThrow();
        assertNull(french.plural());
        assertNull(french.audio(), "la tuile française n'a pas de son");
        GameRules.ItemView view = GameRules.view(GameRules.MEMORY, house);
        assertEquals("die Häuser", view.plural());
        assertNull(view.audio(), "adresse du son ajoutée au service de la manche seulement");
        assertNull(GameRules.view(GameRules.MEMORY, french).plural());
        assertNull(GameRules.view(GameRules.MEMORY, french).article());
        String stored = GameStore.write(ten);
        assertTrue(stored.contains("\"plural\":\"die Häuser\""));
        assertEquals(1, stored.split("\"plural\"", -1).length - 1, "champs vides non écrits");
    }

    private static Content memoryContent(int index, String word, String translation, String english) {
        return new Content(CardRules.LEXICON, "A1/a1-m/c" + index, "A1", "a1-m", "Module", "c" + index, null, word, null, null,
                "phrase", translation, null, null, index, english);
    }

    @Test
    void pairesSeulementDesTextesAssezCourtsPourUneCarte() {
        List<Content> contents = new ArrayList<>();
        contents.add(memoryContent(0, "Ich hätte gern ein Brot.", "Je voudrais un pain.", "I would like a loaf of bread."));
        contents.add(memoryContent(1, "Veranstaltungskalender", "le calendrier des manifestations", "the events calendar"));
        contents.add(memoryContent(2, "Kühlschrank", "le réfrigérateur", "the fridge, the refrigerator, the cooler"));
        for (int index = 3; index < 6; index++) contents.add(memoryContent(index, "Wort" + index, "mot " + index, null));
        assertEquals(24, contents.get(0).word().length());
        assertEquals(32, contents.get(1).translation().length());
        assertEquals(40, contents.get(2).translationEn().length());
        assertEquals(List.of(6), GameContent.memorySizes(contents), "24, 32 et 40 caractères : sur une carte");

        List<Content> phrase = new ArrayList<>(contents.subList(1, 6));
        phrase.add(memoryContent(6, "Ich hätte gern ein Brötchen.", "Je voudrais un petit pain.", null));
        assertEquals(List.of(), GameContent.memorySizes(phrase), "mot allemand de plus de 24 caractères : écarté");
        assertNull(GameContent.memoryItems(phrase, new Random(3), 6));
        List<Content> meaning = new ArrayList<>(contents.subList(1, 6));
        meaning.add(memoryContent(6, "Termin", "le rendez-vous chez le médecin traitant", null));
        assertEquals(List.of(), GameContent.memorySizes(meaning), "traduction de plus de 32 caractères : écartée");
        List<Content> english = new ArrayList<>(contents.subList(1, 6));
        english.add(memoryContent(6, "Termin", "le rendez-vous", "the appointment, the date, the deadline (formal)"));
        assertEquals(List.of(), GameContent.memorySizes(english), "traduction anglaise de plus de 40 caractères : écartée");
        assertEquals(6, GameContent.memoryItems(contents, new Random(3), 6).stream().map(Item::pair).distinct().count());
    }

    @Test
    void lesCartesDUnJeuSontCellesDeLEleve() {
        UUID mine = UUID.randomUUID();
        CardRules.CardRow card = new CardRules.CardRow(mine, "de", CardRules.LEXICON, "A1/a1-m/w0", "meaning", CardRules.REVIEW,
                null, 0, 3, 250, 2, 0, null, null, null);
        UUID other = UUID.randomUUID();
        CardRules.CardRow second = new CardRules.CardRow(other, "de", CardRules.LEXICON, "A1/a1-m/w1", "recall", CardRules.NEW,
                null, 0, 0, 250, 0, 0, null, null, null);
        java.util.Map<String, Content> contents = java.util.Map.of("lexicon|A1/a1-m/w0",
                content("A1/a1-m/w0", "Haus", "das", "maison", null, 1), "lexicon|A1/a1-m/w1",
                content("A1/a1-m/w1", "Katze", "die", "chat", null, 2));
        List<Item> items = GameContent.cardItems(GameRules.TYPING, List.of(mine.toString(), other.toString()),
                List.of(card, second), contents);
        assertEquals(List.of("Haus", "Katze"), items.stream().map(Item::word).toList());
        assertEquals("recall", items.get(1).facet());
        assertEquals(404, status(() -> GameContent.cardItems(GameRules.TYPING, List.of(mine.toString(),
                UUID.randomUUID().toString()), List.of(card, second), contents)));
        assertEquals(400, status(() -> GameContent.cardItems(GameRules.TYPING, List.of(mine.toString()), List.of(card), contents)));
        assertEquals(400, status(() -> GameContent.cardItems(GameRules.MATCH, List.of(mine.toString(), other.toString()),
                List.of(card, second), contents)), "Associer : 3 cartes au moins");
    }
}
