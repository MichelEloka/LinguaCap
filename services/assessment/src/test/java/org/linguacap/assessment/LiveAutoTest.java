package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.assessment.LiveAuto.Next;
import org.linguacap.assessment.LiveAuto.Ranking;
import org.linguacap.assessment.LiveRules.Auto;
import org.linguacap.assessment.LiveRules.Game;
import org.linguacap.assessment.LiveRules.Player;
import org.linguacap.assessment.LiveRules.Question;

/**
 * Parties sans animateur (EVO-140/141), sans base : étapes minutées (salle, question, révélation, classement), réponse
 * de tous qui avance la révélation, classement sauté pour un joueur seul, rattrapage à l'heure prévue, rejeu pendant
 * 7 jours, classements du direct et des rejeux séparés, compléments de l'état public.
 */
class LiveAutoTest {
    static final ObjectMapper JSON = new ObjectMapper();
    static final OffsetDateTime T0 = LiveRulesTest.T0;
    static final OffsetDateTime START = T0.plusSeconds(60);

    /** Trois questions : 20 s, 10 s, 20 s (défaut 20 s). */
    static List<Question> questions() {
        return LiveRulesTest.quiz().stream().map(question -> new Question(question.kind(), question.prompt(),
                question.options(), question.correctIds(), question.duration(20), question.points(), question.explanation(),
                question.sourceRef())).toList();
    }

    static Game lobby(UUID replayOf) {
        UUID id = UUID.randomUUID();
        List<Question> questions = questions();
        return new Game(id, null, LiveAuto.hostId(id), "level", null, "Niveau A1", null, "Quiz LinguaKlar · A1", "A1", null,
                LiveRules.LOBBY, -1, null, null, questions, List.of(), 0, 500, 20, T0, null, null,
                LiveAuto.expiresAt(START, questions, 20), LiveAuto.expiresAt(START, questions, 20), null,
                new Auto(START, null, START, T0, replayOf, null, null, null));
    }

    static Game step(Game game, Next next) {
        return LiveAuto.advanced(game, next);
    }

    @Test
    void lobbyOpensTheFirstQuestionAtTheScheduledStart() {
        Game lobby = lobby(null);
        assertNull(LiveAuto.due(lobby, 2, 0, 2, START.minusSeconds(1)));
        Next first = LiveAuto.due(lobby, 2, 0, 2, START);
        assertEquals(LiveRules.QUESTION, first.status());
        assertEquals(0, first.index());
        assertEquals(START, first.openedAt());
        assertEquals(START.plusSeconds(20), first.deadline());
        Game running = step(lobby, first);
        assertEquals(START, running.startedAt());
        assertEquals(lobby.seq(), running.seq(), "le seq ne bouge qu'à l'écriture");
    }

    @Test
    void questionEndsAfterGraceOrWhenEveryoneAnswered() {
        Game question = step(lobby(null), LiveAuto.due(lobby(null), 2, 0, 2, START));
        OffsetDateTime end = START.plusSeconds(20).plus(LiveRules.GRACE);
        assertNull(LiveAuto.due(question, 2, 1, 2, end.minusNanos(1_000_000)), "un seul a répondu");
        Next reveal = LiveAuto.due(question, 2, 1, 2, end);
        assertEquals(LiveRules.REVEAL, reveal.status());
        assertEquals(end.plus(LiveAuto.REVEAL), reveal.stepUntil());

        Next early = LiveAuto.due(question, 2, 2, 2, START.plusSeconds(7));
        assertEquals(LiveRules.REVEAL, early.status(), "tout le monde a répondu");
        assertEquals(START.plusSeconds(7).plus(LiveAuto.REVEAL), early.stepUntil());

        assertNull(LiveAuto.due(question, 0, 0, 1, START.plusSeconds(7)), "le parcours rejoué n'avance rien");
    }

    @Test
    void leaderboardIsShownBetweenQuestionsOnlyWithSeveralPlayers() {
        Game question = step(lobby(null), LiveAuto.due(lobby(null), 2, 0, 2, START));
        Game reveal = step(question, LiveAuto.due(question, 2, 2, 2, START.plusSeconds(4)));
        OffsetDateTime revealEnd = START.plusSeconds(9);
        assertEquals(revealEnd, reveal.auto().stepUntil());
        assertNull(LiveAuto.due(reveal, 2, 0, 2, revealEnd.minusNanos(1_000_000)));

        Next board = LiveAuto.due(reveal, 2, 0, 2, revealEnd);
        assertEquals(LiveRules.LEADERBOARD, board.status());
        assertEquals(revealEnd.plus(LiveAuto.BOARD), board.stepUntil());
        Game leaderboard = step(reveal, board);
        Next second = LiveAuto.due(leaderboard, 2, 0, 2, revealEnd.plusSeconds(5));
        assertEquals(LiveRules.QUESTION, second.status());
        assertEquals(1, second.index());
        assertEquals(revealEnd.plusSeconds(5), second.openedAt());
        assertEquals(revealEnd.plusSeconds(15), second.deadline(), "question de 10 s");

        Next alone = LiveAuto.due(reveal, 1, 0, 1, revealEnd);
        assertEquals(LiveRules.QUESTION, alone.status(), "joueur seul : pas de classement");
        assertEquals(revealEnd, alone.openedAt());
    }

    @Test
    void lateReadCatchesUpEveryStepAtItsScheduledTime() {
        Game game = lobby(null);
        OffsetDateTime late = START.plusMinutes(30);
        List<Game> steps = new ArrayList<>();
        Next next;
        while ((next = LiveAuto.due(game, 2, 0, 2, late)) != null) {
            game = step(game, next);
            steps.add(game);
            assertTrue(steps.size() <= LiveAuto.MAX_STEPS);
        }
        assertEquals(LiveRules.FINISHED, game.status());
        // Salle → (question, révélation, classement) × 3 → fin : 3 × 3 + 1 étapes.
        assertEquals(10, steps.size());
        Game secondQuestion = steps.get(3);
        assertEquals(1, secondQuestion.index());
        assertEquals(START.plusSeconds(20).plus(LiveRules.GRACE).plus(LiveAuto.REVEAL).plus(LiveAuto.BOARD),
                secondQuestion.openedAt(), "heure prévue, pas l'heure de la lecture");
        assertEquals(Duration.ofMillis(50_000 + 3 * 11_500), LiveAuto.length(questions(), 20));
        assertEquals(START.plus(LiveAuto.length(questions(), 20)).plus(LiveAuto.END_MARGIN),
                LiveAuto.expiresAt(START, questions(), 20));
    }

    @Test
    void hostedGamesAndEndedGamesNeverAdvanceAlone() {
        Game hosted = LiveRulesTest.game(LiveRules.LOBBY, -1, null, LiveRulesTest.roster());
        assertNull(LiveAuto.due(hosted, 3, 0, 3, T0.plusHours(1)));
        Game game = lobby(null);
        Game finished = new Game(game.id(), null, game.hostId(), "level", null, "Niveau A1", null, game.title(), "A1", null,
                LiveRules.FINISHED, 2, T0, T0, game.questions(), List.of(), 9, 500, 20, T0, T0, T0, game.expiresAt(),
                game.hostSeenAt(), null, game.auto());
        assertNull(LiveAuto.due(finished, 2, 0, 2, T0.plusHours(1)));
    }

    @Test
    void stateNamesLinguaKlarAndShowsStepEndOnlyDuringTimedSteps() {
        Game lobby = lobby(UUID.randomUUID());
        ObjectNode state = LiveAuto.decorate(JSON.createObjectNode().put("status", LiveRules.LOBBY), lobby);
        assertTrue(state.path("auto").asBoolean());
        assertEquals("linguaklar", state.path("host").asText());
        assertEquals("level", state.path("kind").asText());
        assertTrue(state.path("replay").asBoolean());
        assertEquals(START.toString(), state.path("startsAt").asText());
        assertTrue(state.path("stepUntil").isNull());

        Game question = step(lobby, LiveAuto.due(lobby, 1, 0, 1, START));
        Game reveal = step(question, LiveAuto.due(question, 1, 1, 1, START.plusSeconds(3)));
        ObjectNode revealed = LiveAuto.decorate(JSON.createObjectNode().put("status", LiveRules.REVEAL), reveal);
        assertEquals(START.plusSeconds(8).toString(), revealed.path("stepUntil").asText());

        ObjectNode hosted = JSON.createObjectNode().put("status", LiveRules.LOBBY);
        LiveAuto.decorate(hosted, LiveRulesTest.game(LiveRules.LOBBY, -1, null, LiveRulesTest.roster()));
        assertFalse(hosted.has("auto"), "partie animée : inchangée");
    }

    @Test
    void replayIsOpenSevenDaysAfterTheLiveGame() {
        assertTrue(LiveAuto.replayOpen(T0, T0.plusDays(7).minusSeconds(1)));
        assertFalse(LiveAuto.replayOpen(T0, T0.plusDays(7)));
        assertFalse(LiveAuto.replayOpen(null, T0), "quiz pas terminé");
        assertEquals(T0.plusDays(7), LiveAuto.replayUntil(T0));
        assertNull(LiveAuto.replayUntil(null));
    }

    @Test
    void liveAndReplayRankingsAreSeparate() {
        UUID lea = LiveRulesTest.LEA;
        UUID nora = LiveRulesTest.NORA;
        UUID tom = LiveRulesTest.TOM;
        UUID ghost = LiveAuto.ghostId(UUID.randomUUID());
        List<Player> live = List.of(new Player(lea, "Léa D.", T0, 2400, 3, 3, null, false),
                new Player(nora, "Nora L.", T0.plusSeconds(1), 1800, 2, 0, null, false),
                new Player(UUID.randomUUID(), "Zoé R.", T0, 3000, 3, 0, null, true));
        List<Player> replays = List.of(new Player(tom, "Tom G.", T0.plusDays(1), 2900, 3, 3, null, false),
                new Player(ghost, LiveAuto.ghostName("A1"), T0.plusDays(1), 3000, 3, 3, null, false));

        Ranking direct = LiveAuto.ranking(live, Set.of(), nora, 10);
        assertEquals(2, direct.players(), "joueur retiré exclu");
        assertEquals("Léa D.", direct.top().get(0).name());
        assertEquals(2, direct.me().rank());
        assertTrue(direct.me().me());

        Ranking replay = LiveAuto.ranking(replays, Set.of(ghost), tom, 10);
        assertEquals(1, replay.players(), "fantôme exclu, direct absent");
        assertEquals(1, replay.me().rank(), "2 900 points : premier des rejeux, sans compter le direct");
        assertNull(LiveAuto.ranking(replays, Set.of(ghost), nora, 10).me());

        List<Player> tied = List.of(new Player(lea, "Léa D.", T0, 1000, 1, 1, null, false),
                new Player(nora, "Nora L.", T0.plusSeconds(1), 1000, 1, 1, null, false),
                new Player(tom, "Tom G.", T0, 500, 0, 0, null, false));
        Ranking ties = LiveAuto.ranking(tied, Set.of(), tom, 2);
        assertEquals(List.of(1, 1), ties.top().stream().map(LiveAuto.Row::rank).toList(), "ex aequo");
        assertEquals(2, ties.top().size());
        assertEquals(3, ties.me().rank(), "ligne de l'élève hors des premiers");
    }

    @Test
    void technicalIdsAreStablePerGameAndNeverAName() {
        UUID game = UUID.randomUUID();
        assertEquals(LiveAuto.hostId(game), LiveAuto.hostId(game));
        assertNotEquals(LiveAuto.hostId(game), LiveAuto.ghostId(game));
        assertNotEquals(LiveAuto.ghostId(game), LiveAuto.ghostId(UUID.randomUUID()));
        assertEquals("Un joueur du niveau A2", LiveAuto.ghostName("A2"));
        assertEquals("Élève", LiveRules.shortName(" "));
        assertEquals("Nora L.", LiveRules.shortName("Nora Lefèvre"));
    }
}
