package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Lot B (EVO-121, EVO-124) côté Suivi : avis des défis (catégorie game, jamais à l'auteur), classements des jeux (rangs
 * ex æquo, élèves retirés), heure du rappel des cartes choisie par l'élève.
 */
class GameNoticesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final UUID AUTHOR = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private static final UUID LEA = UUID.fromString("22222222-2222-4222-8222-222222222222");
    private static final UUID NORA = UUID.fromString("33333333-3333-4333-8333-333333333333");
    private static final UUID SCHOOL = UUID.fromString("44444444-4444-4444-8444-444444444444");
    private static final String CHALLENGE = "55555555-5555-4555-8555-555555555555";

    private static Event event(String type, UUID learner, String data) throws Exception {
        return new Event(UUID.randomUUID(), type, OffsetDateTime.parse("2026-12-22T10:00:00Z"), learner, JSON.readTree(data),
                UUID.fromString(CHALLENGE));
    }

    private static final NotificationFeed.Lookup LOOKUP = new NotificationFeed.Lookup() {
        @Override
        public String name(UUID id) {
            return null;
        }

        @Override
        public String title(UUID versionId, String activityId) {
            return null;
        }

        @Override
        public List<UUID> schoolLearners(UUID schoolId) {
            return SCHOOL.equals(schoolId) ? List.of(LEA, NORA, AUTHOR) : List.of();
        }
    };

    @Test
    void unDefiRecuPrevientChaqueDestinataireSaufLAuteur() throws Exception {
        List<Avis> avis = NotificationFeed.avis(event("learning.challenge_created", AUTHOR, """
                {"challengeId":"%s","game":"memory","authorId":"%s","authorName":"Ali B.","scopeKind":"class",
                 "scopeName":"B1 · objectif","targetScore":420,"dueAt":"2026-12-24T09:00:00Z","recipientIds":["%s","%s","%s"]}
                """.formatted(CHALLENGE, AUTHOR, LEA, NORA, AUTHOR)), NotificationFeed.Contacts.NONE, LOOKUP);
        assertEquals(List.of(LEA, NORA), avis.stream().map(Avis::recipientId).toList());
        Avis first = avis.get(0);
        assertEquals("game_challenge_received", first.kind());
        assertTrue(first.kind().startsWith(GameNotices.CATEGORY + "_"), "catégorie masquable game");
        assertTrue(ExchangeRules.AVIS_KINDS.contains("game"));
        assertEquals("Nouveau défi : Paires cachées", first.title());
        assertEquals("Ali B. défie la classe « B1 · objectif » : battre 420 points avant jeudi 24 décembre à 10h00.",
                first.body());
        assertEquals("/espace/jeux/defis?defi=" + CHALLENGE, first.link());
        assertEquals(LEA, first.learnerId());
    }

    @Test
    void unDefiDEcolePrevientSesEleves() throws Exception {
        List<Avis> avis = NotificationFeed.avis(event("learning.challenge_created", null, """
                {"challengeId":"%s","game":"articles","authorId":"%s","authorName":"Mme Weber","scopeKind":"school",
                 "scopeName":"École Goethe","schoolId":"%s","dueAt":"2026-12-24T09:00:00Z"}
                """.formatted(CHALLENGE, AUTHOR, SCHOOL)), NotificationFeed.Contacts.NONE, LOOKUP);
        assertEquals(List.of(LEA, NORA), avis.stream().map(Avis::recipientId).toList());
        assertEquals("Mme Weber défie toute l’école : faire de votre mieux avant jeudi 24 décembre à 10h00.",
                avis.get(0).body());
    }

    @Test
    void defiBattuRappelEtCloture() throws Exception {
        List<Avis> beaten = NotificationFeed.avis(event("learning.challenge_beaten", LEA, """
                {"challengeId":"%s","game":"speed","authorId":"%s","learnerName":"Léa M.","score":130,"targetScore":120}
                """.formatted(CHALLENGE, AUTHOR)), NotificationFeed.Contacts.NONE, LOOKUP);
        assertEquals(1, beaten.size());
        assertEquals(AUTHOR, beaten.get(0).recipientId());
        assertEquals("Léa M. a battu votre défi", beaten.get(0).title());
        assertEquals("130 points à Contre-la-montre (score à battre : 120).", beaten.get(0).body());
        assertTrue(NotificationFeed.avis(event("learning.challenge_beaten", AUTHOR, """
                {"challengeId":"%s","game":"speed","authorId":"%s","score":130}
                """.formatted(CHALLENGE, AUTHOR)), NotificationFeed.Contacts.NONE, LOOKUP).isEmpty(), "jamais à soi-même");
        List<Avis> reminder = NotificationFeed.avis(event("learning.challenge_reminder", null, """
                {"challengeId":"%s","game":"sentence","authorId":"%s","authorName":"Ali B.","scopeKind":"school",
                 "schoolId":"%s","dueAt":"2026-12-24T09:00:00Z","excludeIds":["%s"]}
                """.formatted(CHALLENGE, AUTHOR, SCHOOL, LEA)), NotificationFeed.Contacts.NONE, LOOKUP);
        assertEquals(List.of(NORA), reminder.stream().map(Avis::recipientId).toList(), "ceux qui ont joué sont écartés");
        assertEquals("game_challenge_reminder", reminder.get(0).kind());
        List<Avis> closed = NotificationFeed.avis(event("learning.challenge_closed", null, """
                {"challengeId":"%s","game":"memory","authorId":"%s","participants":3,"played":2,"beaten":1,
                 "winnerId":"%s","winnerName":"Nora B.","winnerScore":540,"participantIds":["%s","%s"]}
                """.formatted(CHALLENGE, AUTHOR, NORA, LEA, NORA)), NotificationFeed.Contacts.NONE, LOOKUP);
        assertEquals(List.of(AUTHOR, LEA, NORA), closed.stream().map(Avis::recipientId).toList());
        assertEquals("2 élèves ont joué, 1 a battu le score. Nora B. l’emporte.", closed.get(0).body());
        assertEquals("Nora B. remporte le défi avec 540 points.", closed.get(1).body());
        assertEquals("Vous remportez le défi : Paires cachées", closed.get(2).title());
        assertTrue(NotificationFeed.avis(event("learning.challenge_unknown", null, "{\"challengeId\":\"" + CHALLENGE + "\"}"),
                NotificationFeed.Contacts.NONE, LOOKUP).isEmpty());
    }

    // --- Classements ------------------------------------------------------------------------------------------------

    @Test
    void lesClassementsRangentLesExAequoEtEcartentLesElevesRetires() {
        UUID tom = UUID.randomUUID();
        UUID ines = UUID.randomUUID();
        List<GameBoardRules.Candidate> candidates = List.of(new GameBoardRules.Candidate(LEA, "Léa Martin", null, false),
                new GameBoardRules.Candidate(NORA, "Nora Bensaïd", null, true),
                new GameBoardRules.Candidate(tom, "Tom Arnaud", null, false),
                new GameBoardRules.Candidate(ines, "Inès Kader", null, false),
                new GameBoardRules.Candidate(AUTHOR, "Ali Benali", null, true));
        Map<UUID, LearningGames.Best> bests = Map.of(LEA, new LearningGames.Best(LEA, 500, 30_000, null),
                NORA, new LearningGames.Best(NORA, 900, 10_000, null), tom, new LearningGames.Best(tom, 500, 20_000, null),
                AUTHOR, new LearningGames.Best(AUTHOR, 100, 9_000, null));
        List<GameBoardRules.Row> rows = GameBoardRules.rank(candidates, bests, AUTHOR);
        assertEquals(List.of("Tom A.", "Léa M.", "Ali B."), rows.stream().map(GameBoardRules.Row::name).toList(),
                "élève retiré absent (sauf soi), élève sans record absent, à égalité le plus rapide d'abord");
        assertEquals(List.of(1, 1, 3), rows.stream().map(GameBoardRules.Row::rank).toList());
        assertTrue(rows.get(2).me());
        assertFalse(rows.stream().anyMatch(row -> row.learnerId().equals(NORA)));
        assertEquals("memory", GameBoardRules.game(null));
        // EVO-158 : les jeux de classement ont leur classement d'école et de classe, et leur nom dans les avis.
        // EVO-159 : les jeux de grille aussi.
        // EVO-160 : les jeux de lettres aussi.
        for (String game : List.of("genders", "plurals", "cases", "verbs", "categories", "conjugation", "declension",
                "letters", "longest", "anagrams")) {
            assertEquals(game, GameBoardRules.game(game));
            assertTrue(GameNotices.GAMES.containsKey(game), game);
        }
        assertEquals("Moisson de mots", GameNotices.GAMES.get("letters"));
        assertEquals("Mot-fleuve", GameNotices.GAMES.get("longest"));
        assertEquals("Lettres mêlées", GameNotices.GAMES.get("anagrams"));
        assertEquals("Prépositions et cas", GameNotices.GAMES.get("cases"));
        assertEquals("Stadt, Land, Fluss", GameNotices.GAMES.get("categories"));
        assertEquals("Déclinaison", GameNotices.GAMES.get("declension"));
        assertEquals(400, assertThrows(WebApplicationException.class, () -> GameBoardRules.game("cards")).getResponse().getStatus());
        assertEquals(400, assertThrows(WebApplicationException.class, () -> GameBoardRules.period("month")).getResponse().getStatus());
        assertEquals("2026-12-21", GameBoardRules.periodStart("week", OffsetDateTime.parse("2026-12-27T22:30:00Z")).toString());
        assertEquals("2000-01-01", GameBoardRules.periodStart("all", OffsetDateTime.parse("2026-12-27T22:30:00Z")).toString());
        JsonNode body = JSON.createArrayNode().add(JSON.createObjectNode().put("learnerId", LEA.toString()).put("score", 12)
                .put("durationMs", 900)).add(JSON.createObjectNode().put("learnerId", "x"));
        assertEquals(12, LearningGames.parse(body).get(LEA).score());
        assertEquals(1, LearningGames.parse(body).size());
    }

    // --- Rappel des cartes à l'heure de l'élève (EVO-124) ---------------------------------------------------------

    private static ZonedDateTime paris(String local) {
        return java.time.LocalDateTime.parse(local).atZone(SchoolRules.ZONE);
    }

    @Test
    void leRappelDesCartesSuitLHeureChoisieEtSeDesactive() throws Exception {
        assertTrue(ReminderRules.cardsWindow(paris("2026-12-22T07:30"), true, 7));
        assertFalse(ReminderRules.cardsWindow(paris("2026-12-22T10:00"), true, 7), "plage de 3 heures");
        assertTrue(ReminderRules.cardsWindow(paris("2026-12-22T23:10"), true, 21));
        assertFalse(ReminderRules.cardsWindow(paris("2026-12-22T19:00"), false, 18), "désactivé");
        assertFalse(ReminderRules.eveningPass(paris("2026-12-22T06:59")));
        assertTrue(ReminderRules.eveningPass(paris("2026-12-22T07:00")));
        assertEquals(18, ReminderRules.nextCheck(paris("2026-12-22T07:00"), true, 18));
        assertEquals(9, ReminderRules.nextCheck(paris("2026-12-22T07:00"), true, 9));
        assertEquals(18, ReminderRules.nextCheck(paris("2026-12-22T09:00"), true, 9), "contrats et série à 18 h");
        assertEquals(21, ReminderRules.nextCheck(paris("2026-12-22T18:00"), true, 21));
        assertNull(ReminderRules.nextCheck(paris("2026-12-22T18:00"), true, 18));
        assertNull(ReminderRules.nextCheck(paris("2026-12-22T18:00"), false, 21));
        assertEquals("cards_wait_s", ReminderRules.waitKind(18));
        assertTrue(ReminderRules.waitKind(21).compareTo(ReminderRules.waitKind(9)) > 0, "ordre des heures");
        JsonNode body = JSON.readTree("""
                {"due":4,"newAvailable":2,"reviewedToday":0,"streakDays":3,"contractsAwaiting":0,
                 "cardsReminder":{"enabled":true,"hour":9}}
                """);
        java.time.LocalDate day = java.time.LocalDate.of(2026, 12, 22);
        assertEquals(1, Reminders.evening(LEA, body, day, paris("2026-12-22T09:30")).size(), "cartes à 9 h 30");
        assertTrue(Reminders.evening(LEA, body, day, paris("2026-12-22T18:30")).isEmpty(), "plus à 18 h 30");
        assertEquals(9, Reminders.cardsHour(body));
        assertEquals(18, Reminders.cardsHour(JSON.readTree("{}")), "Apprentissage d'avant EVO-124 : 18 h");
        assertTrue(Reminders.cardsEnabled(JSON.readTree("{}")));
    }
}
