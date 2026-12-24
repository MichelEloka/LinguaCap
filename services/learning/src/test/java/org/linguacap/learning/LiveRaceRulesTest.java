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
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardRules.Content;
import org.linguacap.learning.GameRules.Item;
import org.linguacap.learning.GameStore.RoundRow;
import org.linguacap.learning.LiveRaceRules.Decision;
import org.linguacap.learning.LiveRaceRules.Room;
import org.linguacap.learning.LiveRaceRules.Runner;
import org.linguacap.learning.LiveRaceRules.Seat;

/** Parties en direct des jeux d'Apprentissage (EVO-154) : attente, avancement, parcours enregistré, classement, tirage. */
class LiveRaceRulesTest {
    private static final OffsetDateTime T0 = OffsetDateTime.parse("2026-12-23T18:00:00Z");
    private static final UUID LEA = UUID.fromString("7a000000-0000-4000-8000-000000000001");
    private static final UUID TOM = UUID.fromString("7a000000-0000-4000-8000-000000000002");
    private static final UUID EMMA = UUID.fromString("7a000000-0000-4000-8000-000000000003");
    private static final UUID MATCH = UUID.fromString("7b000000-0000-4000-8000-000000000001");

    private static int status(org.junit.jupiter.api.function.Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static Seat seat(UUID id, String name, OffsetDateTime seen) {
        return new Seat(id, name, T0, seen, null, null, false);
    }

    private static Room room(String kind, String status, OffsetDateTime filledAt, OffsetDateTime offlineAt, List<Seat> seats) {
        return new Room(MATCH, kind, GameRules.MATCH, "A1", "de", LEA, LiveRaceRules.DUEL.equals(kind) ? TOM : null,
                LiveRaceRules.DUEL.equals(kind) ? "Tom G." : null, status, 10, T0, filledAt, T0, offlineAt, null, null, false,
                seats);
    }

    private static List<Item> cards(int count) {
        List<Item> items = new ArrayList<>();
        String[] words = {"Haus", "Katze", "Hund", "Tisch", "Buch", "Apfel", "Brot", "Wasser", "Schule", "Stadt"};
        String[] translations = {"maison", "chat", "chien", "table", "livre", "pomme", "pain", "eau", "école", "ville"};
        for (int index = 0; index < count; index++) {
            items.add(Item.card("c" + (index + 1), words[index], null, translations[index], null, "noun", "meaning"));
        }
        return items;
    }

    private static ArrayNode answers(Object... values) {
        ArrayNode list = GameStore.JSON.createArrayNode();
        for (int index = 0; index < values.length; index += 3) {
            ObjectNode answer = list.addObject().put("itemId", (String) values[index]).put("atMs", (long) values[index + 2]);
            Object value = values[index + 1];
            if (value instanceof Boolean flag) answer.put("answer", flag);
            else answer.put("answer", (String) value);
        }
        return list;
    }

    @Test
    void lesJeuxEnDirectExcluentLeMotMystere() {
        assertEquals(GameRules.MEMORY, LiveRaceRules.game(GameRules.MEMORY));
        assertEquals(400, status(() -> LiveRaceRules.game(GameRules.MYSTERY)));
        assertEquals(400, status(() -> LiveRaceRules.game("quiz")));
        assertEquals(400, status(() -> LiveRaceRules.game(null)));
        assertEquals(17, LiveRaceRules.GAMES.size(), "jeux de lettres compris (EVO-160)");
        assertEquals(1, LiveRaceRules.itemCount(GameRules.LETTERS));
        assertEquals(5, LiveRaceRules.itemCount(GameRules.LONGEST));
        assertEquals(8, LiveRaceRules.itemCount(GameRules.ANAGRAMS));
        assertEquals(T0.toInstant().plusSeconds(135), LiveRaceRules.expiresAt(GameRules.LETTERS, T0.toInstant()),
                "Moisson de mots : 120 s et 15 s de grâce");
        assertEquals(T0.toInstant().plusSeconds(315), LiveRaceRules.expiresAt(GameRules.ANAGRAMS, T0.toInstant()),
                "Lettres mêlées : 5 minutes et 15 s de grâce");
        assertEquals(10, LiveRaceRules.itemCount(GameRules.MATCH));
        assertEquals(40, LiveRaceRules.itemCount(GameRules.SPEED));
        assertEquals(12, LiveRaceRules.itemCount(GameRules.MEMORY));
        assertEquals(5, LiveRaceRules.itemCount(GameRules.SENTENCE));
        assertEquals(6, LiveRaceRules.total(GameRules.MEMORY, 12), "Paires cachées : des paires");
        assertNull(LiveRaceRules.total(GameRules.ARTICLES, 40), "jeu chronométré : pas de total");
        assertEquals(10, LiveRaceRules.total(GameRules.TYPING, 10));
        Instant start = T0.toInstant();
        assertEquals(start.plusSeconds(75), LiveRaceRules.expiresAt(GameRules.SPEED, start), "60 s et 15 s de grâce");
        assertEquals(start.plusSeconds(315), LiveRaceRules.expiresAt(GameRules.SENTENCE, start), "5 minutes et 15 s de grâce");
        assertEquals("Contre-la-montre", LiveRaceRules.NAMES.get(GameRules.SPEED));
        assertEquals("Paires cachées", LiveRaceRules.NAMES.get(GameRules.MEMORY));
        assertEquals("Relier les mots", LiveRaceRules.NAMES.get(GameRules.MATCH));
    }

    @Test
    void unDefiSeJoueAuNiveauLePlusBas() {
        assertEquals("A1", LiveRaceRules.duelLevel("A2", "A1"));
        assertEquals("B1", LiveRaceRules.duelLevel("B1", "B2"));
        assertEquals("B1", LiveRaceRules.duelLevel(null, "B1"));
        assertEquals("A2", LiveRaceRules.duelLevel("A2", null));
        assertNull(LiveRaceRules.duelLevel(null, null));
    }

    @Test
    void unePartieRapideAttendPuisPart() {
        Room alone = room(LiveRaceRules.QUICK, LiveRaceRules.WAITING, null, null, List.of(seat(LEA, "Léa M.", T0)));
        assertEquals(Decision.NONE, LiveRaceRules.decide(alone, T0.plusSeconds(10)));
        assertEquals("online", LiveRaceRules.stage(alone, T0.plusSeconds(10)));
        Room stale = room(LiveRaceRules.QUICK, LiveRaceRules.WAITING, null, null, List.of(seat(LEA, "Léa M.", T0.plusSeconds(25))));
        assertEquals(Decision.INVITE_OFFLINE, LiveRaceRules.decide(stale, T0.plusSeconds(30)), "30 s seul : notifications");
        assertEquals(Decision.CANCEL, LiveRaceRules.decide(alone, T0.plusSeconds(21)), "20 s sans battement : salle vide");
        Room ghosted = room(LiveRaceRules.QUICK, LiveRaceRules.WAITING, null, T0.plusSeconds(30),
                List.of(seat(LEA, "Léa M.", T0.plusSeconds(119))));
        assertTrue(LiveRaceRules.ghostOffered(ghosted, T0.plusSeconds(120)));
        assertEquals("ghost", LiveRaceRules.stage(ghosted, T0.plusSeconds(120)));
        Room two = room(LiveRaceRules.QUICK, LiveRaceRules.WAITING, T0.plusSeconds(5), null,
                List.of(seat(LEA, "Léa M.", T0.plusSeconds(12)), seat(TOM, "Tom G.", T0.plusSeconds(12))));
        assertEquals(Decision.NONE, LiveRaceRules.decide(two, T0.plusSeconds(12)), "courte attente des suivants");
        assertEquals(T0.plusSeconds(15), LiveRaceRules.startsAt(two, T0.plusSeconds(12)));
        assertEquals(Decision.START, LiveRaceRules.decide(two, T0.plusSeconds(15)));
        assertEquals("filling", LiveRaceRules.stage(two, T0.plusSeconds(12)));
        assertEquals("open", LiveRaceRules.invitation(two, EMMA, T0.plusSeconds(12)));
        assertEquals("joined", LiveRaceRules.invitation(two, TOM, T0.plusSeconds(12)));
        assertEquals(409, status(() -> LiveRaceRules.join(two, "A2", T0.plusSeconds(12))), "autre niveau");
        Room expired = room(LiveRaceRules.QUICK, LiveRaceRules.WAITING, null, T0.plusSeconds(30),
                List.of(seat(LEA, "Léa M.", T0.plusSeconds(600))));
        assertEquals(Decision.EXPIRE, LiveRaceRules.decide(expired, T0.plusSeconds(600)));
    }

    @Test
    void unDefiEnDirectAttendLaReponseDuCamarade() {
        Room waiting = room(LiveRaceRules.DUEL, LiveRaceRules.WAITING, null, null, List.of(seat(LEA, "Léa M.", T0.plusSeconds(60))));
        assertEquals("invited", LiveRaceRules.stage(waiting, T0.plusSeconds(60)));
        assertEquals(T0.plusMinutes(2), LiveRaceRules.acceptBy(waiting));
        assertEquals(Decision.NONE, LiveRaceRules.decide(waiting, T0.plusSeconds(60)));
        assertEquals(404, status(() -> LiveRaceRules.accept(waiting, EMMA, T0.plusSeconds(60))), "un autre élève");
        LiveRaceRules.accept(waiting, TOM, T0.plusSeconds(60));
        assertFalse(LiveRaceRules.party(waiting, EMMA));
        assertTrue(LiveRaceRules.party(waiting, TOM));
        Room missed = room(LiveRaceRules.DUEL, LiveRaceRules.WAITING, null, null, List.of(seat(LEA, "Léa M.", T0.plusSeconds(119))));
        assertEquals(Decision.MISS, LiveRaceRules.decide(missed, T0.plusSeconds(120)), "2 minutes sans réponse");
        Room both = room(LiveRaceRules.DUEL, LiveRaceRules.WAITING, null, null,
                List.of(seat(LEA, "Léa M.", T0.plusSeconds(30)), seat(TOM, "Tom G.", T0.plusSeconds(30))));
        assertEquals(Decision.START, LiveRaceRules.decide(both, T0.plusSeconds(30)));
        Room gone = room(LiveRaceRules.DUEL, LiveRaceRules.WAITING, null, null, List.of(seat(LEA, "Léa M.", T0)));
        assertEquals(Decision.CANCEL, LiveRaceRules.decide(gone, T0.plusSeconds(30)), "lanceur parti : annulé");
        Room declined = room(LiveRaceRules.DUEL, LiveRaceRules.DECLINED, null, null, List.of(seat(LEA, "Léa M.", T0)));
        assertEquals(409, status(() -> LiveRaceRules.decline(declined, TOM)));
        assertEquals("ended", LiveRaceRules.invitation(declined, TOM, T0.plusSeconds(30)));
    }

    @Test
    void lAvancementSeRecalculeCommeALaFin() {
        List<Item> items = cards(4);
        LiveRaceRules.Progress match = LiveRaceRules.progress(GameRules.MATCH, items,
                answers("c1", "c1", 1000L, "c2", "c3", 2000L, "c3", "c3", 3000L), 3500);
        assertEquals(3, match.answered());
        assertEquals(2, match.correct());
        assertEquals(20, match.score());
        assertEquals(1, match.streak(), "série en cours après une faute");
        assertEquals(Boolean.TRUE, match.last());
        LiveRaceRules.Progress speed = LiveRaceRules.progress(GameRules.SPEED, items,
                answers("c1", true, 800L, "c2", true, 1600L), 2000);
        assertEquals(2, speed.answered());
        assertEquals(0, speed.correct(), "sans carte montrée, une réponse est fausse");
        assertEquals(0, speed.score(), "jamais sous zéro");
        assertEquals(LiveRaceRules.Progress.NONE, LiveRaceRules.progress(GameRules.TYPING, items, null, 0));
        // EVO-147 : Écrire le mot pendant la course, indice compté comme à la fin (5 points de moins), presque juste 5.
        ArrayNode typed = GameStore.JSON.createArrayNode();
        typed.addObject().put("itemId", "c1").put("answer", "Haus").put("atMs", 900).put("hint", true);
        typed.addObject().put("itemId", "c2").put("answer", "katze").put("atMs", 1800);
        LiveRaceRules.Progress typing = LiveRaceRules.progress(GameRules.TYPING, items, typed, 2000);
        assertEquals(2, typing.answered());
        assertEquals(2, typing.correct());
        assertEquals(10, typing.score());
        assertEquals(Boolean.TRUE, LiveRaceRules.answers(typed).get(0).hint());
        assertNull(LiveRaceRules.answers(typed).get(1).hint());
        assertEquals(400, status(() -> LiveRaceRules.answers(bigList(401))));
    }

    private static ArrayNode bigList(int size) {
        ArrayNode list = GameStore.JSON.createArrayNode();
        for (int index = 0; index < size; index++) list.addObject().put("itemId", "c1").put("atMs", index);
        return list;
    }

    @Test
    void pairesCacheesEtPhrasesComptentLeursElements() {
        List<Item> tiles = List.of(tile("t1", "p1"), tile("t2", "p1"), tile("t3", "p2"), tile("t4", "p2"));
        LiveRaceRules.Progress memory = LiveRaceRules.progress(GameRules.MEMORY, tiles,
                answers("t1", "", 1000L, "t3", "", 1500L, "t1", "", 2500L, "t2", "", 3000L), 3000);
        assertEquals(1, memory.answered(), "une paire trouvée");
        assertEquals(1, memory.correct());
        assertEquals(1, memory.streak(), "EVO-147 : paires trouvées d'affilée");
        assertEquals(Boolean.TRUE, memory.last(), "dernier coup : paire trouvée");
        LiveRaceRules.Progress missed = LiveRaceRules.progress(GameRules.MEMORY, tiles,
                answers("t1", "", 1000L, "t3", "", 1500L), 1500);
        assertEquals(0, missed.streak());
        assertEquals(Boolean.FALSE, missed.last(), "dernier coup manqué");
        List<Item> sentences = List.of(sentence("s1"), sentence("s2"), sentence("s3"));
        ObjectNode checked = GameStore.JSON.createObjectNode();
        ObjectNode attempts = checked.putObject("attempts");
        attempts.putArray("s1").addObject().put("correct", true).put("atMs", 4000);
        ArrayNode second = attempts.putArray("s2");
        second.addObject().put("correct", false).put("atMs", 9000);
        second.addObject().put("correct", false).put("atMs", 12000);
        attempts.putArray("s3").addObject().put("correct", false).put("atMs", 15000);
        LiveRaceRules.Progress sentence = LiveRaceRules.progress(GameRules.SENTENCE, sentences, checked, 16000);
        assertEquals(2, sentence.answered(), "la 3e phrase a encore un essai");
        assertEquals(1, sentence.correct());
        assertEquals(20, sentence.score());
        assertEquals(0, sentence.streak());
        assertEquals(Boolean.FALSE, sentence.last());
    }

    private static Item tile(String id, String pair) {
        return new Item(id, id, null, pair, null, null, null, "de", pair, null, null);
    }

    private static Item sentence(String id) {
        return new Item(id, "das Haus", "das", "maison", null, null, null, null, null, List.of("ist", "Das", "groß", "Haus"),
                "Das Haus ist groß");
    }

    @Test
    void leParcoursEnregistreSeRejoueAuFilDuTemps() {
        List<Item> items = cards(3);
        ArrayNode recorded = answers("c1", "c1", 2000L, "c2", "c2", 5000L, "c3", "c1", 9000L);
        List<LiveRaceRules.Step> steps = LiveRaceRules.timeline(GameRules.MATCH, items, recorded, 20, 2, 9500);
        assertEquals(4, steps.size(), "trois réponses et la fin");
        assertEquals(10, steps.get(0).score());
        assertEquals(2, steps.get(1).correct());
        assertEquals(9500, steps.get(3).atMs());
        assertEquals(20, steps.get(3).score());
        assertNull(LiveRaceRules.at(steps, 1500), "avant la première réponse");
        assertEquals(1, LiveRaceRules.at(steps, 4000).answered());
        assertEquals(3, LiveRaceRules.at(steps, 9000).answered());
        JsonNode stored = LiveRaceRules.timelineJson(steps, 9500, 20, 2);
        assertEquals(steps, LiveRaceRules.steps(stored), "déroulé gardé puis relu");
        assertEquals(9500, stored.path("durationMs").asLong());
    }

    @Test
    void leClassementPlaceLesTerminesPuisLesCoureursPuisLesPartis() {
        List<Runner> ranked = LiveRaceRules.ranked(List.of(
                new Runner(LEA, "Léa M.", false, LiveRaceRules.LEFT, 2, 10, 2, 20, 0, null, null),
                new Runner(TOM, "Tom G.", false, LiveRaceRules.FINISHED, 10, 10, 8, 80, 3, true, 42_000L),
                new Runner(EMMA, "Emma B.", false, LiveRaceRules.PLAYING, 7, 10, 7, 90, 7, true, null),
                new Runner(MATCH, "Un joueur du niveau A1", true, LiveRaceRules.FINISHED, 10, 10, 8, 80, 1, false, 40_000L)));
        assertEquals(List.of("Un joueur du niveau A1", "Tom G.", "Emma B.", "Léa M."),
                ranked.stream().map(Runner::name).toList(), "à égalité de points, le plus rapide d'abord");
        assertFalse(LiveRaceRules.over(ranked, T0.plusMinutes(5), T0));
        assertTrue(LiveRaceRules.over(ranked, T0, T0), "échéance passée");
    }

    @Test
    void laCourseSeLitAvecLAvancementDeChacun() {
        List<Item> items = cards(4);
        OffsetDateTime start = T0.plusSeconds(5);
        UUID leaRound = UUID.randomUUID();
        UUID tomRound = UUID.randomUUID();
        List<Seat> seats = List.of(new Seat(LEA, "Léa M.", T0, start.plusSeconds(10), null, leaRound, false),
                new Seat(TOM, "Tom G.", T0, start.plusSeconds(10), null, tomRound, false));
        Room room = new Room(MATCH, LiveRaceRules.QUICK, GameRules.MATCH, "A1", "de", LEA, null, null, LiveRaceRules.STARTED, 4,
                T0, T0, T0, null, null, start, false, seats);
        Map<UUID, RoundRow> rounds = new HashMap<>();
        rounds.put(LEA, round(leaRound, LEA, items, start, "open", answers("c1", "c1", 1500L), null));
        rounds.put(TOM, round(tomRound, TOM, items, start, "finished", answers("c1", "c1", 1000L, "c2", "c2", 2000L,
                "c3", "c3", 3000L, "c4", "c1", 4000L), 30));
        LiveRaceStore.Race race = new LiveRaceStore.Race(room, rounds, Map.of(), items);
        LiveRaceResource.RaceView view = LiveRaceResource.raceView(race, LEA, start.plusSeconds(10));
        assertEquals("playing", view.status());
        assertEquals(4, view.total());
        assertEquals(2, view.runners().size());
        LiveRaceResource.RunnerView first = view.runners().get(0);
        assertEquals("Tom G.", first.name(), "terminé d'abord");
        assertEquals(LiveRaceRules.FINISHED, first.state());
        assertEquals(30, first.score());
        assertEquals(3, first.correct());
        assertFalse(first.me());
        LiveRaceResource.RunnerView me = view.runners().get(1);
        assertTrue(me.me());
        assertEquals(1, me.answered());
        assertEquals(10, me.score());
        assertNotNull(view.round(), "ma manche");
        assertEquals(leaRound, view.round().id());
        assertNull(view.round().items().get(0).pair(), "jamais de corrigé de plus");
        assertFalse(view.over());
        assertEquals(LiveRaceResource.runnerId(MATCH, TOM), first.id(), "identifiant propre à la partie");
        assertFalse(first.id().equals(TOM));
        assertEquals("countdown", LiveRaceResource.raceView(race, LEA, T0.plusSeconds(2)).status());
        assertEquals("over", LiveRaceResource.raceView(race, LEA, start.plusMinutes(6)).status(), "échéance");
    }

    private static RoundRow round(UUID id, UUID learner, List<Item> items, OffsetDateTime start, String status, JsonNode answers,
                                  Integer score) {
        boolean finished = "finished".equals(status);
        return new RoundRow(id, learner, GameRules.MATCH, "de", null, null, 7, items, status, start,
                start.plusMinutes(5).plusSeconds(15), finished ? start.plusSeconds(4) : null, finished ? 4000 : null, score,
                finished ? 40 : null, finished ? 3 : null, finished ? 4 : null, answers, null, List.of(), UUID.randomUUID());
    }

    @Test
    void leTirageDesJeuxDeCartesEstCommunEtSansDoublon() {
        List<Content> contents = new ArrayList<>();
        String[] words = {"Haus", "Katze", "Hund", "Tisch", "Buch", "Apfel", "Brot", "Wasser", "Schule", "Stadt", "Milch", "Heim"};
        String[] translations = {"maison", "chat", "chien", "table", "livre", "pomme", "pain", "eau", "école", "ville", "lait",
                "maison"};
        for (int index = 0; index < words.length; index++) {
            contents.add(new Content(CardRules.LEXICON, "A1/a1-m/e" + index, "A1", "a1-m", "Module", "e" + index, null,
                    words[index], index % 2 == 0 ? "das" : "die", null, "noun", translations[index], null, null, index, null));
        }
        LiveRaceStore.Draw draw = LiveRaceContent.draw(GameRules.LISTENING, contents, "A1", 11);
        assertEquals(10, draw.items().size());
        assertEquals(draw.items(), LiveRaceContent.draw(GameRules.LISTENING, contents, "A1", 11).items(), "même graine");
        assertEquals(10, draw.items().stream().map(item -> GameRules.translationKey(item.translation())).distinct().count(),
                "traductions toutes différentes");
        assertEquals("c1", draw.items().get(0).id());
        assertEquals(10, draw.sources().size());
        assertTrue(draw.sources().get("c1").startsWith(CardRules.LEXICON), "clé du contenu gardée");
        assertEquals(409, status(() -> LiveRaceContent.draw(GameRules.MATCH, contents.subList(0, 4), "A1", 3)), "trop peu de mots");
        assertNull(LiveRaceContent.cards(GameRules.MATCH, contents.subList(0, 4), new Random(1), new HashMap<>()));
        assertEquals("recall", LiveRaceContent.draw(GameRules.TYPING, contents, "A1", 2).items().get(0).facet());
        assertEquals(409, status(() -> LiveRaceContent.draw(GameRules.SENTENCE, contents, "A1", 2)), "pas d'exemples");
    }

    @Test
    void lesNomsDuFantomeEtDesCoureursNeRevelentAucunCompte() {
        assertEquals("Un joueur du niveau B1", LiveRaceStore.ghostName("B1"));
        assertFalse(LiveRaceStore.ghostId(MATCH).equals(LiveRaceStore.ghostId(UUID.randomUUID())));
        assertEquals(LiveRaceResource.runnerId(MATCH, LEA), LiveRaceResource.runnerId(MATCH, LEA));
        assertFalse(LiveRaceResource.runnerId(MATCH, LEA).equals(LiveRaceResource.runnerId(UUID.randomUUID(), LEA)));
    }
}
