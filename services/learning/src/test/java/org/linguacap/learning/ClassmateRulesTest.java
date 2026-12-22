package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.ClassmateRules.Duel;
import org.linguacap.learning.ClassmateRules.GameBest;
import org.linguacap.learning.ClassmateRules.Tally;
import org.linguacap.learning.GameStore.BestRow;
import org.linguacap.learning.GameStore.ChallengeRow;
import org.linguacap.learning.GameStore.EntryRow;

/**
 * Profil d'un camarade (EVO-151) : issue des défis échangés vue par l'élève qui regarde, bilan et meilleurs scores côte
 * à côte.
 */
class ClassmateRulesTest {
    private static final UUID ME = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private static final UUID MATE = UUID.fromString("22222222-2222-4222-8222-222222222222");
    private static final Instant NOW = Instant.parse("2026-12-22T10:00:00Z");
    private static final OffsetDateTime CREATED = OffsetDateTime.of(2026, 12, 20, 9, 0, 0, 0, ZoneOffset.UTC);

    private static ChallengeRow challenge(UUID author, UUID recipient, Integer target, String status, OffsetDateTime due) {
        return new ChallengeRow(UUID.randomUUID(), author, "learner", "Auteur", "articles", target, null, "learner",
                recipient, "Camarade", null, CREATED, due, status, "open".equals(status) ? null : due, null, null);
    }

    private static ChallengeRow open(UUID author, UUID recipient, Integer target) {
        return challenge(author, recipient, target, "open", OffsetDateTime.of(2026, 12, 25, 9, 0, 0, 0, ZoneOffset.UTC));
    }

    private static EntryRow entry(ChallengeRow challenge, String status, Integer best) {
        return new EntryRow(challenge.id(), challenge.scopeId(), "Camarade", status, best, null,
                best == null ? null : CREATED.plusHours(1), null);
    }

    @Test
    void leDestinataireGagneEnBattantStrictementLeScoreDeLAuteur() {
        ChallengeRow mine = open(ME, MATE, 120);
        assertEquals("lost", ClassmateRules.outcome(mine, entry(mine, "won", 150), true, NOW));
        ChallengeRow theirs = open(MATE, ME, 120);
        assertEquals("won", ClassmateRules.outcome(theirs, entry(theirs, "won", 150), false, NOW));
    }

    @Test
    void lAuteurGagneSiLeDestinataireJoueSansLeBattreEtLEgaliteResteUneEgalite() {
        ChallengeRow mine = open(ME, MATE, 120);
        assertEquals("won", ClassmateRules.outcome(mine, entry(mine, "played", 90), true, NOW));
        assertEquals("even", ClassmateRules.outcome(mine, entry(mine, "played", 120), true, NOW));
        ChallengeRow theirs = open(MATE, ME, 120);
        assertEquals("lost", ClassmateRules.outcome(theirs, entry(theirs, "played", 90), false, NOW));
        ChallengeRow noTarget = open(MATE, ME, null);
        assertEquals("played", ClassmateRules.outcome(noTarget, entry(noTarget, "played", 90), false, NOW));
    }

    @Test
    void enAttenteRefuseEchuEtAnnuleSontDistingues() {
        ChallengeRow mine = open(ME, MATE, 120);
        assertEquals("pending", ClassmateRules.outcome(mine, entry(mine, "pending", null), true, NOW));
        assertEquals("pending", ClassmateRules.outcome(mine, null, true, NOW));
        assertEquals("declined", ClassmateRules.outcome(mine, entry(mine, "declined", null), true, NOW));
        ChallengeRow due = challenge(ME, MATE, 120, "open", OffsetDateTime.of(2026, 12, 21, 9, 0, 0, 0, ZoneOffset.UTC));
        assertEquals("expired", ClassmateRules.outcome(due, entry(due, "pending", null), true, NOW));
        ChallengeRow closed = challenge(ME, MATE, 120, "closed", CREATED.plusDays(1));
        assertEquals("expired", ClassmateRules.outcome(closed, entry(closed, "expired", null), true, NOW));
        ChallengeRow cancelled = challenge(ME, MATE, 120, "cancelled", CREATED.plusDays(1));
        assertEquals("cancelled", ClassmateRules.outcome(cancelled, entry(cancelled, "pending", null), true, NOW));
    }

    @Test
    void lesScoresSontVusDuCoteDeCeluiQuiRegarde() {
        ChallengeRow mine = open(ME, MATE, 120);
        Duel sent = ClassmateRules.duel(mine, entry(mine, "won", 150), ME, NOW);
        assertEquals("sent", sent.direction());
        assertEquals(120, sent.myScore());
        assertEquals(150, sent.theirScore());
        ChallengeRow theirs = open(MATE, ME, 80);
        Duel received = ClassmateRules.duel(theirs, entry(theirs, "pending", null), ME, NOW);
        assertEquals("received", received.direction());
        assertNull(received.myScore());
        assertEquals(80, received.theirScore());
        assertEquals("pending", received.outcome());
    }

    @Test
    void leBilanCompteChaqueIssueEtGardeLesCinqPlusRecents() {
        List<Duel> duels = new ArrayList<>();
        String[] outcomes = {"won", "won", "lost", "even", "played", "pending", "declined", "expired"};
        for (String outcome : outcomes) {
            duels.add(new Duel(UUID.randomUUID(), "match", "sent", outcome, 1, 2, 1, CREATED.toString(), CREATED.toString()));
        }
        Tally tally = ClassmateRules.tally(duels);
        assertEquals(8, tally.total());
        assertEquals(2, tally.won());
        assertEquals(1, tally.lost());
        assertEquals(1, tally.even());
        assertEquals(1, tally.played());
        assertEquals(1, tally.open());
        assertEquals(5, tally.recent().size());
        assertEquals(duels.get(0).id(), tally.recent().get(0).id());
        assertEquals(0, ClassmateRules.tally(List.of()).recent().size());
    }

    @Test
    void lesMeilleursScoresSuiventLOrdreDesJeuxEtSeulementCeuxJoues() {
        LocalDate start = GameRules.ALL_TIME;
        BestRow memory = new BestRow(MATE, "memory", "all", start, 340, 40_000, UUID.randomUUID(), CREATED);
        BestRow match = new BestRow(MATE, "match", "all", start, 90, 50_000, UUID.randomUUID(), CREATED);
        BestRow myMatch = new BestRow(ME, "match", "all", start, 120, 45_000, UUID.randomUUID(), CREATED);
        BestRow mySentence = new BestRow(ME, "sentence", "all", start, 80, 60_000, UUID.randomUUID(), CREATED);
        List<GameBest> bests = ClassmateRules.bests(Map.of("memory", memory, "match", match),
                Map.of("match", myMatch, "sentence", mySentence));
        assertEquals(List.of(new GameBest("match", 90, 120), new GameBest("memory", 340, null),
                new GameBest("sentence", null, 80)), bests);
    }
}
