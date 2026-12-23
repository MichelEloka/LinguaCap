package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.ws.rs.WebApplicationException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.GameRules.Choice;
import org.linguacap.learning.GameRules.Item;

/**
 * Défi LinguaKlar du jour (EVO-161) : calendrier (17 h à Paris, heure d'été comprise, préparation dès 16 h 45, annonce
 * jamais la nuit), fin des manches à la fermeture, choix de l'équipe (niveaux, ouverture, durée), retraits de l'aperçu,
 * classement à égalité, quiz corrigé question par question et sans corrigé servi.
 */
class DailyRulesTest {
    private static Instant paris(String local) {
        return java.time.LocalDateTime.parse(local).atZone(DailyRules.ZONE).toInstant();
    }

    @Test
    void leDefiDuJourOuvreA17hHeureDeParisEteCompris() {
        assertEquals(Instant.parse("2026-12-23T16:00:00Z"), DailyRules.opensAt(LocalDate.parse("2026-12-23")));
        assertEquals(Instant.parse("2027-07-01T15:00:00Z"), DailyRules.opensAt(LocalDate.parse("2027-07-01")));
    }

    @Test
    void laJourneeDuDefiCommenceA16h45() {
        assertEquals(LocalDate.parse("2026-12-22"), DailyRules.slotDay(paris("2026-12-23T16:44:59")));
        assertEquals(LocalDate.parse("2026-12-23"), DailyRules.slotDay(paris("2026-12-23T16:45:00")));
        assertEquals(LocalDate.parse("2026-12-23"), DailyRules.slotDay(paris("2026-12-23T23:30:00")));
        assertEquals(LocalDate.parse("2026-12-23"), DailyRules.slotDay(paris("2026-12-24T09:00:00")));
    }

    @Test
    void jamaisDeNotificationDe21hA8h() {
        assertTrue(DailyRules.quiet(paris("2026-12-23T21:00:00")));
        assertTrue(DailyRules.quiet(paris("2026-12-24T07:59:00")));
        assertFalse(DailyRules.quiet(paris("2026-12-23T20:59:00")));
        assertFalse(DailyRules.quiet(paris("2026-12-24T08:00:00")));
    }

    @Test
    void unDefiOuvertLaNuitSAnnonceA8hSIlResteOuvert() {
        Instant evening = paris("2026-12-23T17:00:00");
        assertEquals(evening, DailyRules.announceAt(evening, evening.plus(Duration.ofHours(24))));
        Instant late = paris("2026-12-23T22:00:00");
        assertEquals(paris("2026-12-24T08:00:00"), DailyRules.announceAt(late, late.plus(Duration.ofHours(24))));
        // Fermé avant 9 h : annoncé à l'ouverture (avis sans notification sur l'appareil, Suivi le décide).
        assertEquals(late, DailyRules.announceAt(late, late.plus(Duration.ofHours(2))));
        Instant early = paris("2026-12-24T03:00:00");
        assertEquals(paris("2026-12-24T08:00:00"), DailyRules.announceAt(early, paris("2026-12-24T10:00:00")));
        assertEquals(early, DailyRules.announceAt(early, paris("2026-12-24T08:30:00")));
    }

    @Test
    void laMancheDUnDefiSeFermeAuPlusTardAvecLeDefi() {
        Instant start = Instant.parse("2026-12-23T16:10:00Z");
        Instant closes = start.plus(Duration.ofHours(24));
        // Quiz : 20 s par question et 10 s de lecture, plus la grâce.
        assertEquals(start.plusSeconds(300).plus(GameRules.GRACE), DailyRules.roundExpiry(DailyRules.QUIZ, 10, start, closes));
        assertEquals(GameRules.expiresAt(GameRules.SPEED, start), DailyRules.roundExpiry(GameRules.SPEED, 30, start, closes));
        Instant soon = start.plusSeconds(20);
        assertEquals(soon.plus(GameRules.GRACE), DailyRules.roundExpiry(GameRules.MATCH, 10, start, soon));
        assertTrue(DailyRules.roundExpiry(GameRules.MATCH, 10, start, start.minusSeconds(60)).isAfter(start));
    }

    @Test
    void etatVuParLEleve() {
        Instant opens = Instant.parse("2026-12-23T16:00:00Z");
        Instant closes = opens.plus(Duration.ofHours(24));
        assertEquals("upcoming", DailyRules.status("scheduled", opens, closes, opens.minusSeconds(1)));
        assertEquals("open", DailyRules.status("scheduled", opens, closes, opens));
        assertEquals("closed", DailyRules.status("scheduled", opens, closes, closes));
        assertEquals("cancelled", DailyRules.status("cancelled", opens, closes, opens.plusSeconds(5)));
    }

    @Test
    void leTirageEviteLeJeuDeLaVeille() {
        List<String> possible = List.of(GameRules.MEMORY, DailyRules.QUIZ);
        for (int seed = 0; seed < 30; seed++) {
            assertEquals(DailyRules.QUIZ, DailyRules.pick(possible, GameRules.MEMORY, new Random(seed)));
        }
        assertEquals(DailyRules.QUIZ, DailyRules.pick(List.of(DailyRules.QUIZ), DailyRules.QUIZ, new Random(1)));
        assertNull(DailyRules.pick(List.of(), null, new Random(1)));
        Set<String> seen = new java.util.HashSet<>();
        Random random = new Random(42);
        for (int draw = 0; draw < 400; draw++) seen.add(DailyRules.pick(DailyRules.GAMES, null, random));
        assertEquals(Set.copyOf(DailyRules.GAMES), seen);
    }

    @Test
    void titres() {
        assertEquals("Défi LinguaKlar du jour", DailyRules.title(DailyRules.DAILY, GameRules.MEMORY));
        assertEquals("Défi LinguaKlar · Paires cachées", DailyRules.title(DailyRules.TEAM, GameRules.MEMORY));
        assertEquals("Défi LinguaKlar · Quiz", DailyRules.title(DailyRules.TEAM, DailyRules.QUIZ));
        for (String game : DailyRules.GAMES) assertTrue(DailyRules.GAME_NAMES.containsKey(game), game);
    }

    @Test
    void choixDeLEquipe() {
        assertEquals(List.of("A1", "B2"), DailyRules.levels(List.of("a1", " B2 ", "A1")));
        assertThrows(WebApplicationException.class, () -> DailyRules.levels(List.of()));
        assertThrows(WebApplicationException.class, () -> DailyRules.levels(List.of("D1")));
        assertThrows(WebApplicationException.class, () -> DailyRules.levels(List.of("A1", "A2", "B1", "B2", "C1", "C2", "A3")));
        assertEquals(DailyRules.RANDOM, DailyRules.choice("random"));
        assertEquals(DailyRules.QUIZ, DailyRules.choice("quiz"));
        assertThrows(WebApplicationException.class, () -> DailyRules.choice("mystery"));
        assertEquals("long", LevelDraws.length("long"));
        assertEquals("normal", LevelDraws.length(null));
        assertThrows(WebApplicationException.class, () -> LevelDraws.length("huge"));
    }

    @Test
    void ouvertureEtDuree() {
        Instant now = Instant.parse("2026-12-23T10:00:00Z");
        assertEquals(now, DailyRules.opening(null, now));
        assertEquals(now, DailyRules.opening("2026-12-23T09:57:00Z", now));
        assertEquals(Instant.parse("2026-12-24T07:00:00Z"), DailyRules.opening("2026-12-24T08:00:00+01:00", now));
        assertThrows(WebApplicationException.class, () -> DailyRules.opening("2026-12-23T09:00:00Z", now));
        assertThrows(WebApplicationException.class, () -> DailyRules.opening("2027-03-01T10:00:00Z", now));
        assertThrows(WebApplicationException.class, () -> DailyRules.opening("demain", now));
        // Maintenant à la nanoseconde : ouverture à la milliseconde inférieure, jamais après l'instant de l'envoi.
        Instant precise = Instant.parse("2026-12-23T10:00:00.123456789Z");
        assertEquals(Instant.parse("2026-12-23T10:00:00.123Z"), DailyRules.opening(null, precise));
        assertEquals(Instant.parse("2026-12-23T10:00:00.123Z"), DailyRules.opening("2026-12-23T09:59:00Z", precise));
        assertEquals("open", DailyRules.status(DailyRules.SCHEDULED, DailyRules.opening(null, precise),
                precise.plusSeconds(3600), precise));
        assertEquals(Duration.ofHours(24), DailyRules.duration(null));
        assertEquals(Duration.ofHours(1), DailyRules.duration(60));
        assertEquals(Duration.ofDays(7), DailyRules.duration(7 * 24 * 60));
        assertThrows(WebApplicationException.class, () -> DailyRules.duration(59));
        assertThrows(WebApplicationException.class, () -> DailyRules.duration(7 * 24 * 60 + 1));
    }

    private static List<Item> tiles(int pairs) {
        List<Item> tiles = new ArrayList<>();
        for (int index = 1; index <= pairs; index++) {
            tiles.add(new Item("t" + (2 * index - 1), "Wort" + index, "das", "mot" + index, null, null, null, "de", "p" + index,
                    null, null));
            tiles.add(new Item("t" + (2 * index), "mot" + index, null, "mot" + index, null, null, null, "fr", "p" + index,
                    null, null));
        }
        return tiles;
    }

    @Test
    void lesRetraitsDeLApercuGardentLeMinimumDuJeu() {
        List<Item> memory = tiles(6);
        List<Item> kept = DailyRules.keep(GameRules.MEMORY, memory, Set.of("p1", "p2", "inconnu"));
        assertEquals(8, kept.size());
        assertEquals(4, DailyRules.units(GameRules.MEMORY, kept));
        assertTrue(kept.stream().noneMatch(item -> "p1".equals(item.pair())));
        WebApplicationException tooMany = assertThrows(WebApplicationException.class,
                () -> DailyRules.keep(GameRules.MEMORY, memory, Set.of("p1", "p2", "p3", "p4")));
        assertEquals(409, tooMany.getResponse().getStatus());
        assertEquals(memory, DailyRules.keep(GameRules.MEMORY, memory, Set.of()));
        List<Item> questions = quiz(5);
        assertEquals(3, DailyRules.keep(DailyRules.QUIZ, questions, Set.of("q1", "q2")).size());
        assertThrows(WebApplicationException.class, () -> DailyRules.keep(DailyRules.QUIZ, questions, Set.of("q1", "q2", "q3")));
        assertEquals(10, DailyRules.minimum(GameRules.SPEED));
        assertEquals(2, DailyRules.minimum(GameRules.SENTENCE));
    }

    @Test
    void classementAEgaliteEtOrdreDArrivee() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        UUID c = UUID.randomUUID();
        UUID d = UUID.randomUUID();
        Instant t = Instant.parse("2026-12-23T17:00:00Z");
        List<DailyRules.Ranked> ranked = DailyRules.rank(List.of(
                new DailyRules.Finished(a, "Ana B.", 80, 40_000, t.plusSeconds(30)),
                new DailyRules.Finished(b, "Ben C.", 100, 52_000, t.plusSeconds(90)),
                new DailyRules.Finished(c, "Cléo D.", 80, 40_000, t.plusSeconds(10)),
                new DailyRules.Finished(d, "Dan E.", 80, 39_000, t.plusSeconds(200))));
        assertEquals(List.of(b, d, c, a), ranked.stream().map(DailyRules.Ranked::learnerId).toList());
        assertEquals(List.of(1, 2, 3, 3), ranked.stream().map(DailyRules.Ranked::rank).toList());
        assertEquals("Ben C.", ranked.get(0).name());
    }

    private static List<Item> quiz(int count) {
        List<Item> items = new ArrayList<>();
        for (int index = 1; index <= count; index++) {
            items.add(Item.question("q" + index, "Frage " + index, List.of(new Choice("a", "der"), new Choice("b", "die"),
                    new Choice("c", "das")), List.of("b"), "« die » : féminin."));
        }
        return items;
    }

    @Test
    void leQuizSeCorrigeALaPremiereReponseEtNeServeJamaisLeCorrige() {
        List<Item> items = quiz(3);
        GameRules.ItemView view = GameRules.view(DailyRules.QUIZ, items.get(0));
        assertEquals("Frage 1", view.word());
        assertEquals(3, view.options().size());
        assertNull(view.article());
        assertNull(view.translation());
        String served = GameStore.JSON.valueToTree(view).toString();
        assertFalse(served.contains("correct"), served);
        assertFalse(served.contains("féminin"), served);
        GameRules.RulesView rules = GameRules.rules(DailyRules.QUIZ, 3);
        assertEquals(30, rules.maxScore());
        assertEquals(GameRules.QUIZ_SECONDS, rules.questionSeconds());
        assertTrue(GameRules.quizCorrect(items.get(0), "b"));
        assertFalse(GameRules.quizCorrect(items.get(0), "a"));
        assertFalse(GameRules.quizCorrect(items.get(0), null));
        assertEquals("die", GameRules.quizExpected(items.get(0)));

        ObjectNode answers = GameStore.JSON.createObjectNode();
        ObjectNode attempts = answers.putObject("attempts");
        attempts.putArray("q1").addObject().put("correct", true).put("atMs", 4_000).put("choice", "b");
        attempts.putArray("q2").addObject().put("correct", false).put("atMs", 9_000).put("choice", "a");
        // q3 sans réponse (temps écoulé) : fausse.
        GameRules.Outcome outcome = GameRules.quizOutcome(items, answers, 20_000L, 20_500);
        assertEquals(10, outcome.score());
        assertEquals(30, outcome.maxScore());
        assertEquals(1, outcome.correct());
        assertEquals(3, outcome.total());
        assertTrue(outcome.flags().isEmpty());
        assertEquals("die", outcome.details().get(1).expected());
        assertNull(outcome.details().get(0).expected());

        ObjectNode fast = GameStore.JSON.createObjectNode();
        ObjectNode quick = fast.putObject("attempts");
        quick.putArray("q1").addObject().put("correct", true).put("atMs", 100);
        quick.putArray("q2").addObject().put("correct", true).put("atMs", 200);
        assertTrue(GameRules.quizOutcome(items, fast, 1_000L, 1_000).flags().contains(GameRules.TOO_FAST));
    }

    @Test
    void longueursDesDefis() {
        assertEquals(10, LevelDraws.count(DailyRules.QUIZ, LevelDraws.NORMAL));
        assertEquals(20, LevelDraws.count(DailyRules.QUIZ, LevelDraws.LONG));
        assertEquals(4, LevelDraws.count(GameRules.MEMORY, LevelDraws.SHORT));
        assertEquals(30, LevelDraws.count(GameRules.ARTICLES, LevelDraws.NORMAL));
        assertEquals(8, LevelDraws.count(GameRules.SENTENCE, LevelDraws.LONG));
        assertEquals(15, LevelDraws.count(GameRules.MATCH, LevelDraws.LONG));
        assertNotEquals(LevelDraws.count(GameRules.SPEED, LevelDraws.SHORT), LevelDraws.count(GameRules.SPEED, LevelDraws.LONG));
    }

    @Test
    void prochainDefiDuJour() {
        assertEquals(paris("2026-12-23T17:00:00"), DailyService.nextDaily(paris("2026-12-23T12:00:00")));
        assertEquals(paris("2026-12-24T17:00:00"), DailyService.nextDaily(paris("2026-12-23T17:00:00")));
    }

    @Test
    void apercuDesElementsTires() {
        List<DailyService.PreviewItem> memory = DailyService.previewItems(GameRules.MEMORY, tiles(4));
        assertEquals(4, memory.size());
        assertEquals("p1", memory.get(0).key());
        assertEquals("das Wort1", memory.get(0).label());
        assertEquals("mot1", memory.get(0).detail());
        List<DailyService.PreviewItem> questions = DailyService.previewItems(DailyRules.QUIZ, quiz(2));
        assertEquals("q2", questions.get(1).key());
        assertEquals("die", questions.get(1).detail());
        Item sentence = new Item("s1", "", null, "Commencez par « Heute ».", null, null, null, null, null,
                List.of("gehe", "Heute", "ich"), "Heute gehe ich");
        Item hinted = new Item("s2", "der Hund", null, "le chien", null, null, null, null, null, List.of("bellt", "Der", "Hund"),
                "Der Hund bellt");
        List<DailyService.PreviewItem> sentences = DailyService.previewItems(GameRules.SENTENCE, List.of(sentence, hinted));
        assertEquals("Heute gehe ich", sentences.get(0).label());
        assertEquals("Commencez par « Heute ».", sentences.get(0).detail());
        assertEquals("der Hund (le chien)", sentences.get(1).detail());
        Item noun = new Item("n1", "Katze", "die", "chat", null, "noun", null, null, null, null, null);
        assertEquals("die", DailyService.previewItems(GameRules.ARTICLES, List.of(noun)).get(0).detail());
        assertEquals("die Katze", DailyService.previewItems(GameRules.MATCH, List.of(noun)).get(0).label());
        assertTrue(DailyService.lacking("B2", DailyRules.QUIZ).contains("B2"));
    }
}
