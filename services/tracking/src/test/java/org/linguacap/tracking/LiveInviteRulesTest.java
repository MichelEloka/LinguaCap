package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * Invitations aux quiz LinguaKlar et aux parties rapides (EVO-140/141), sans base : heures calmes de 21 h à 8 h (Paris,
 * changement d'heure compris), 2 invitations push par élève et par jour, jamais le lanceur ni deux fois la même personne,
 * catégorie « Jeux et défis » masquée, invitations importées trop tard, durée de vie des push, textes.
 */
class LiveInviteRulesTest {
    static final UUID LEA = UUID.fromString("00000000-0000-4000-8000-000000000d01");
    static final UUID NORA = UUID.fromString("00000000-0000-4000-8000-000000000d02");
    static final UUID TOM = UUID.fromString("00000000-0000-4000-8000-000000000d03");
    static final UUID ZOE = UUID.fromString("00000000-0000-4000-8000-000000000d04");

    static OffsetDateTime utc(int month, int day, int hour, int minute) {
        return OffsetDateTime.of(2027, month, day, hour, minute, 0, 0, ZoneOffset.UTC);
    }

    @Test
    void noPushInvitationBetweenNinePmAndEightAmParisTime() {
        // Hiver : Paris = UTC + 1.
        assertFalse(LiveInviteRules.quiet(utc(1, 4, 19, 59)), "20 h 59");
        assertTrue(LiveInviteRules.quiet(utc(1, 4, 20, 0)), "21 h");
        assertTrue(LiveInviteRules.quiet(utc(1, 4, 23, 30)), "0 h 30");
        assertTrue(LiveInviteRules.quiet(utc(1, 5, 6, 59)), "7 h 59");
        assertFalse(LiveInviteRules.quiet(utc(1, 5, 7, 0)), "8 h");
        // Été : Paris = UTC + 2.
        assertTrue(LiveInviteRules.quiet(utc(7, 5, 19, 0)), "21 h en été");
        assertFalse(LiveInviteRules.quiet(utc(7, 5, 6, 0)), "8 h en été");
        assertTrue(LiveInviteRules.pushable(List.of(LEA), Map.of(), Set.of(), utc(1, 4, 21, 0)).isEmpty());
    }

    @Test
    void atMostTwoPushInvitationsPerLearnerAndParisDay() {
        OffsetDateTime now = utc(1, 4, 15, 0);
        List<UUID> picked = LiveInviteRules.pushable(List.of(LEA, NORA, TOM), Map.of(LEA, 2, NORA, 1), Set.of(), now);
        assertEquals(List.of(NORA, TOM), picked, "Léa a déjà reçu ses deux invitations du jour");
        // Le jour se compte à Paris : 23 h 30 UTC le 4 janvier, c'est déjà le 5 à Paris.
        assertEquals(utc(1, 4, 23, 0), LiveInviteRules.dayStart(utc(1, 4, 23, 30)));
        assertEquals(utc(1, 3, 23, 0), LiveInviteRules.dayStart(utc(1, 4, 22, 59)));
        assertEquals(utc(7, 4, 22, 0), LiveInviteRules.dayStart(utc(7, 5, 12, 0)), "minuit d'été");

        List<UUID> many = new ArrayList<>();
        for (int index = 0; index < 30; index++) many.add(UUID.randomUUID());
        assertEquals(LiveInviteRules.MATCH_OFFLINE, LiveInviteRules.pushable(many, Map.of(), Set.of(), now).size());
    }

    @Test
    void neverTheLauncherNorTwiceTheSamePersonNorAMutedLearner() {
        List<UUID> candidates = List.of(LEA, NORA, NORA, TOM, ZOE);
        // Léa lance, Tom est déjà invité pour cette salle.
        assertEquals(List.of(NORA, ZOE), LiveInviteRules.pick(candidates, Set.of(LEA, TOM), 20));
        assertEquals(List.of(NORA), LiveInviteRules.pick(candidates, Set.of(LEA, TOM), 1));
        assertEquals(List.of(ZOE), LiveInviteRules.pushable(candidates, Map.of(), Set.of(LEA, NORA, TOM), utc(1, 4, 10, 0)));
        assertTrue(LiveInviteRules.muted(Set.of("game", "messages")));
        assertFalse(LiveInviteRules.muted(Set.of("messages")));
        assertFalse(LiveInviteRules.muted(null));
    }

    @Test
    void invitationsImportedTooLateAreDropped() {
        OffsetDateTime start = utc(1, 4, 18, 0);
        assertTrue(LiveInviteRules.fresh(LiveInviteRules.LEVEL_OPENED, null, start.minusMinutes(15), start, start.plusMinutes(14)));
        assertFalse(LiveInviteRules.fresh(LiveInviteRules.LEVEL_OPENED, null, start.minusMinutes(15), start, start.plusMinutes(15)));
        OffsetDateTime waiting = utc(1, 4, 15, 0);
        assertTrue(LiveInviteRules.fresh(LiveInviteRules.MATCH_WAITING, "online", waiting, null, waiting.plusSeconds(59)));
        assertFalse(LiveInviteRules.fresh(LiveInviteRules.MATCH_WAITING, "online", waiting, null, waiting.plusSeconds(60)));
        assertTrue(LiveInviteRules.fresh(LiveInviteRules.MATCH_WAITING, "offline", waiting, null, waiting.plusSeconds(90)));
        assertFalse(LiveInviteRules.fresh(LiveInviteRules.MATCH_WAITING, "offline", waiting, null, waiting.plusMinutes(2)));
        assertTrue(LiveInviteRules.fresh(LiveInviteRules.LEVEL_CANCELLED, null, waiting, null, waiting.plusDays(1)));
    }

    @Test
    void pushesOfLiveGamesExpireQuickly() {
        assertEquals(Duration.ofMinutes(3), PushRules.ttl(LiveInviteRules.KIND_MATCH_PUSH));
        assertEquals(Duration.ofMinutes(30), PushRules.ttl(LiveInviteRules.KIND_LEVEL));
        assertEquals(Duration.ofMinutes(30), PushRules.ttl(PushRules.LIVE_GAME));
        assertTrue(LiveInviteRules.handles(LiveInviteRules.MATCH_WAITING));
        assertFalse(LiveInviteRules.handles("assessment.live_level_scheduled"), "journal seulement");
    }

    @Test
    void journalKeepsWhoScheduledOrCancelledAndSkipsInvitations() {
        var data = new com.fasterxml.jackson.databind.ObjectMapper().createObjectNode().put("levelCode", "A2");
        UUID admin = UUID.fromString("00000000-0000-4000-8000-0000000000a1");
        assertTrue(JournalRules.recorded("assessment.live_level_scheduled", admin, null, data));
        assertEquals("a programmé un quiz LinguaKlar", JournalRules.summary("assessment.live_level_scheduled", data, admin, null));
        assertEquals("a annulé un quiz LinguaKlar", JournalRules.summary("assessment.live_level_cancelled", data, admin, null));
        assertFalse(JournalRules.recorded("assessment.live_level_opened", admin, null, data), "annonce : pas une action");
        assertFalse(JournalRules.recorded("assessment.live_match_waiting", LEA, null, data), "attente : pas au journal");
        assertFalse(JournalRules.recorded("assessment.live_level_scheduled", TrackingSync.SYSTEM, null, data), "calendrier");
    }

    @Test
    void textsAreClearFrenchWithParisHours() {
        assertEquals("Quiz LinguaKlar à 19 h", LiveInviteRules.levelTitle(utc(1, 4, 18, 0)));
        assertEquals("Quiz LinguaKlar à 19 h", LiveInviteRules.levelTitle(utc(7, 5, 17, 0)), "heure d'été");
        assertEquals("18 h 05", LiveInviteRules.hour(utc(1, 4, 17, 5)));
        assertEquals("Quiz du niveau A2, 10 questions : la salle est ouverte, rejoignez-la.", LiveInviteRules.levelBody("A2", 10));
        assertEquals("Le quiz du niveau B1 prévu à 19 h n’aura pas lieu.", LiveInviteRules.cancelledBody("B1", utc(1, 4, 18, 0)));
        assertEquals("/espace/jeux/quiz-linguaklar?partie=42", LiveInviteRules.levelLink("42"));
        assertEquals("/espace/jeux/partie-rapide?invitation=7", LiveInviteRules.matchLink("7"));
        assertEquals("Un élève du niveau A1 vous attend pour une partie rapide de quiz (10 questions).",
                LiveInviteRules.matchPushBody("A1"));
    }
}
