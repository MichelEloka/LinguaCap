package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.CardRules.CardRow;
import org.linguacap.learning.LiveRaceReviews.Planned;
import org.linguacap.learning.LiveRaceReviews.Verdict;

/** EVO-154 : une réponse d'une partie en direct d'un jeu de cartes ne révise qu'une carte due du jeu de l'élève. */
class LiveRaceReviewsTest {

    private static final Instant NOW = Instant.parse("2027-01-12T17:00:00Z");
    private static final OffsetDateTime PAST = OffsetDateTime.of(2027, 1, 11, 8, 0, 0, 0, ZoneOffset.UTC);
    private static final OffsetDateTime LATER = OffsetDateTime.of(2027, 1, 20, 8, 0, 0, 0, ZoneOffset.UTC);

    private static CardRow card(String ref, String facet, String state, OffsetDateTime dueAt) {
        return new CardRow(UUID.nameUUIDFromBytes((ref + facet).getBytes()), "de", "lexicon", ref, facet, state, null, 0, 3,
                250, 2, 0, dueAt, PAST, PAST);
    }

    @Test
    void seuleUneCarteDueDuJeuDeLEleveEstRevisee() {
        CardRow hausMeaning = card("a1:m1:haus", "meaning", CardRules.REVIEW, PAST);
        CardRow hausRecall = card("a1:m1:haus", "recall", CardRules.REVIEW, PAST.minusDays(2));
        CardRow baumLater = card("a1:m1:baum", "meaning", CardRules.REVIEW, LATER);
        CardRow tischNew = card("a1:m1:tisch", "meaning", CardRules.NEW, null);
        CardRow stuhlSuspended = card("a1:m1:stuhl", "meaning", CardRules.SUSPENDED, PAST);
        CardRow katzeGender = card("a1:m1:katze", "gender", CardRules.REVIEW, PAST);
        Map<String, String> sources = Map.of("c1", "lexicon|a1:m1:haus", "c2", "lexicon|a1:m1:baum", "c3", "lexicon|a1:m1:tisch",
                "c4", "lexicon|a1:m1:stuhl", "c5", "lexicon|a1:m1:katze", "c6", "lexicon|a1:m1:hund");
        List<Verdict> verdicts = List.of(new Verdict("c1", true), new Verdict("c2", true), new Verdict("c3", false),
                new Verdict("c4", false), new Verdict("c5", false), new Verdict("c6", true));
        List<CardRow> cards = List.of(hausMeaning, hausRecall, baumLater, tischNew, stuhlSuspended, katzeGender);

        // Relier les mots : faces sens puis rappel ; le mot absent du jeu (Hund), pas dû, nouveau ou mis de côté : rien.
        assertEquals(List.of(new Planned(hausMeaning.id(), "good")),
                LiveRaceReviews.plan(GameRules.MATCH, verdicts, sources, cards, Set.of(), NOW));
        // Écrire le mot : le rappel d'abord ; la face « genre » se révise aussi, une erreur la fait revoir.
        assertEquals(List.of(new Planned(hausRecall.id(), "good"), new Planned(katzeGender.id(), "again")),
                LiveRaceReviews.plan(GameRules.TYPING, verdicts, sources, cards, Set.of(), NOW));
        // Une carte sœur déjà revue aujourd'hui : le mot n'est pas revu une seconde fois.
        assertEquals(List.of(), LiveRaceReviews.plan(GameRules.MATCH, verdicts, sources, cards, Set.of("lexicon|a1:m1:haus"), NOW));
        // Autres jeux (mémoire, articles, phrases) : jamais de révision.
        assertEquals(List.of(), LiveRaceReviews.plan(GameRules.MEMORY, verdicts, sources, cards, Set.of(), NOW));
    }

    @Test
    void unMotRevientUneSeuleFoisDansLaManche() {
        CardRow haus = card("a1:m1:haus", "meaning", CardRules.LEARNING, PAST);
        Map<String, String> sources = Map.of("c1", "lexicon|a1:m1:haus", "c2", "lexicon|a1:m1:haus");
        List<Planned> plan = LiveRaceReviews.plan(GameRules.SPEED, List.of(new Verdict("c1", false), new Verdict("c2", true)),
                sources, List.of(haus), Set.of(), NOW);
        assertEquals(List.of(new Planned(haus.id(), "again")), plan);
        assertTrue(LiveRaceReviews.due(haus, NOW));
    }

    @Test
    void ecrireLeMotPresqueJusteOuAvecLIndiceEstDifficile() {
        assertEquals("good", LiveRaceReviews.grade(GameRules.TYPING, GameRules.Detail.turn("k", true, "der Kopf", null, 10, null,
                null, false)));
        assertEquals("hard", LiveRaceReviews.grade(GameRules.TYPING, GameRules.Detail.turn("k", true, "der Kopf", "Kopf", 5, null,
                null, false)), "presque juste");
        assertEquals("hard", LiveRaceReviews.grade(GameRules.TYPING, GameRules.Detail.turn("k", true, "der Kopf", null, 5, null,
                null, true)), "avec l'indice");
        assertEquals("again", LiveRaceReviews.grade(GameRules.TYPING, GameRules.Detail.turn("k", false, "der Kopf", "Hand", 0,
                null, null, false)));
        assertEquals("good", LiveRaceReviews.grade(GameRules.LISTENING, GameRules.Detail.turn("k", true, "la tête", null, 10,
                null, null, false)));
        assertEquals("good", LiveRaceReviews.grade(GameRules.SPEED, GameRules.Detail.card("k", true, null, null, null, null)));
        CardRow haus = card("a1:m1:haus", "recall", CardRules.REVIEW, PAST);
        assertEquals(List.of(new Planned(haus.id(), "hard")), LiveRaceReviews.plan(GameRules.TYPING,
                List.of(new Verdict("c1", "hard")), Map.of("c1", "lexicon|a1:m1:haus"), List.of(haus), Set.of(), NOW));
    }

    @Test
    void relierUneCarteConfondueEstDifficileCommeEnSolo() {
        // c1 relié d'abord à la traduction de c2 (faux), puis c2 relié juste : c2 a été confondue → « Difficile ».
        JsonNodeFactory json = JsonNodeFactory.instance;
        List<GameRules.Answer> kept = List.of(new GameRules.Answer("c1", json.textNode("c2"), null, 1000L),
                new GameRules.Answer("c2", json.textNode("c2"), null, 2000L),
                new GameRules.Answer("c3", json.textNode("c3"), null, 3000L));
        Map<String, String> grades = Map.of("c1", "again", "c2", "good", "c3", "good");
        assertEquals(List.of(new Verdict("c1", "again"), new Verdict("c2", "hard"), new Verdict("c3", "good")),
                LiveRaceReviews.verdicts(GameRules.MATCH, kept, grades));
        // Même traduction (filet de sécurité du serveur) : la réponse est juste, rien n'est confondu.
        assertEquals(List.of(new Verdict("c1", "good"), new Verdict("c2", "good"), new Verdict("c3", "good")),
                LiveRaceReviews.verdicts(GameRules.MATCH, kept, Map.of("c1", "good", "c2", "good", "c3", "good")));
        // Autres jeux : la note de la correction seule ; sans correction, « À revoir ».
        assertEquals(List.of(new Verdict("c1", "again"), new Verdict("c2", "good"), new Verdict("c3", "again")),
                LiveRaceReviews.verdicts(GameRules.LISTENING, kept, Map.of("c1", "again", "c2", "good")));
    }

    @Test
    void lIdentifiantDeRevisionEstPropreALaMancheEtALaCarte() {
        UUID round = UUID.randomUUID();
        UUID card = UUID.randomUUID();
        assertEquals(LiveRaceReviews.clientId(round, card), LiveRaceReviews.clientId(round, card));
        assertNotEquals(LiveRaceReviews.clientId(round, card), LiveRaceReviews.clientId(UUID.randomUUID(), card));
    }
}
