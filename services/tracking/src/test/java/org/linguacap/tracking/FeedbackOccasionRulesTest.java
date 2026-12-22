package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.linguacap.tracking.FeedbackRules.Outcome;
import org.linguacap.tracking.FeedbackRules.Shown;

/**
 * Avis facultatifs (EVO-127) : fin de module (toujours, un autre jour si besoin), fin de séance ou de jeu (une fois par
 * jour), première utilisation d'une fonctionnalité (une fois), « Plus tard », « Ne plus demander pour ceci », jamais deux
 * demandes le même jour.
 */
class FeedbackOccasionRulesTest {
    /** Mardi 22 décembre 2026, 18 h à Paris. */
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-22T18:00:00+01:00");
    private static final Set<String> NONE = Set.of();

    private static int status(Executable action) {
        return assertThrows(WebApplicationException.class, action).getResponse().getStatus();
    }

    private static Shown shown(String key, long hoursAgo) {
        return new Shown(key, NOW.minusHours(hoursAgo), null);
    }

    private static Outcome decide(List<Shown> history, Set<String> declined, String occasion, String kind, String ref,
                                  String game, boolean rated) {
        String key = FeedbackRules.occasionKey(occasion, kind, ref, game, NOW);
        return FeedbackRules.decideOccasion(history, declined, occasion, key, kind, ref, "learner", rated, NOW);
    }

    @Test
    void momentEtContenuAttendus() {
        assertNull(FeedbackRules.occasion(null));
        assertEquals("session_end", FeedbackRules.occasion("session_end"));
        assertEquals(400, status(() -> FeedbackRules.occasion("lesson_end")));
        assertNull(FeedbackRules.game("module_end", "module", "a1-hallo", null));
        assertEquals("paires", FeedbackRules.game("game_end", "feature", "learner.jeux", "paires"));
        assertEquals(400, status(() -> FeedbackRules.game("game_end", "feature", "learner.jeux", null)), "Jeu exigé");
        assertEquals(400, status(() -> FeedbackRules.game("session_end", "feature", "learner.cartes", null)), "Séances seulement");
        assertEquals(400, status(() -> FeedbackRules.game("module_end", "exercise", "a1-x1", null)));
        assertEquals(400, status(() -> FeedbackRules.game("first_use", "module", "a1-hallo", null)));
        assertEquals(400, status(() -> FeedbackRules.game(null, "module", "a1-hallo", "paires")), "Jeu sans fin de jeu");
        assertEquals("session:2026-12-22", FeedbackRules.occasionKey("session_end", "feature", "learner.seance", null, NOW));
        assertEquals("game:paires:2026-12-22", FeedbackRules.occasionKey("game_end", "feature", "learner.jeux", "paires", NOW));
        assertEquals("module:a1-hallo", FeedbackRules.occasionKey("module_end", "module", "a1-hallo", null, NOW));
        assertEquals("feature:learner.cartes", FeedbackRules.occasionKey("first_use", "feature", "learner.cartes", null, NOW));
    }

    @Test
    void ceQueRetireNePlusDemander() {
        assertEquals("session", FeedbackRules.declineSubject("session:2026-12-22"));
        assertEquals("game:paires", FeedbackRules.declineSubject("game:paires:2026-12-22"));
        assertEquals("module:a1-hallo", FeedbackRules.declineSubject("module:a1-hallo"));
        assertEquals("nps", FeedbackRules.declineSubject("nps:2026-12-22"));
        assertEquals("feature:learner.cartes", FeedbackRules.existingKey("feature:learner.cartes"));
        assertEquals("game:der-die-das:2026-12-22", FeedbackRules.existingKey("game:der-die-das:2026-12-22"));
        assertEquals(400, status(() -> FeedbackRules.existingKey("lesson:a1")));
        assertEquals(400, status(() -> FeedbackRules.dismissChoice("maybe")));
        assertEquals(NOW.plusDays(3), FeedbackRules.postponedUntil("module:a1-hallo", NOW), "Plus tard : trois jours");
        assertNull(FeedbackRules.postponedUntil("session:2026-12-22", NOW), "Demande du jour : pas de retour");
        assertEquals("session:%", FeedbackRules.answerPattern("feature", "learner.seance"));
        assertEquals("game:%", FeedbackRules.answerPattern("feature", "learner.jeux"));
        assertNull(FeedbackRules.answerPattern("module", "a1-hallo"));
    }

    @Test
    void finDeModuleToujoursMaisPasDeuxDemandesLeMemeJour() {
        assertTrue(decide(List.of(), NONE, "module_end", "module", "a1-hallo", null, false).ask());
        // Rythme d'EVO-091 ignoré : trois demandes cette semaine, une hier.
        List<Shown> busyWeek = List.of(shown("module:a", 30), shown("module:b", 60), shown("module:c", 90));
        assertTrue(decide(busyWeek, NONE, "module_end", "module", "a1-hallo", null, false).ask(), "Toujours");
        assertFalse(decide(List.of(), NONE, "module_end", "module", "a1-hallo", null, true).ask(), "Déjà noté");
        Outcome sameDay = decide(List.of(shown("feature:learner.cartes", 2)), NONE, "module_end", "module", "a1-hallo", null, false);
        assertFalse(sameDay.ask(), "Une demande a déjà eu lieu aujourd'hui");
        assertEquals(OffsetDateTime.parse("2026-12-23T00:00+01:00").toInstant(), sameDay.retryAfter().toInstant(), "Demain");
        assertFalse(decide(List.of(), Set.of("module:a1-hallo"), "module_end", "module", "a1-hallo", null, false).ask(),
                "Ne plus demander pour ce module");
        assertFalse(decide(List.of(shown("module:a1-hallo", 100)), NONE, "module_end", "module", "a1-hallo", null, false).ask(),
                "Déjà demandé, sans « plus tard »");
    }

    @Test
    void plusTardFaitRevenirLaDemandeASaDate() {
        Shown postponed = new Shown("module:a1-hallo", NOW.minusDays(1), null, NOW.plusDays(2), null);
        Outcome waiting = decide(List.of(postponed), NONE, "module_end", "module", "a1-hallo", null, false);
        assertFalse(waiting.ask());
        assertEquals(NOW.plusDays(2), waiting.retryAfter());
        Shown due = new Shown("module:a1-hallo", NOW.minusDays(4), null, NOW.minusHours(1), null);
        assertTrue(decide(List.of(due), NONE, "module_end", "module", "a1-hallo", null, false).ask(), "À sa date");
        Shown declined = new Shown("module:a1-hallo", NOW.minusDays(4), null, NOW.minusHours(1), NOW.minusDays(3));
        assertFalse(decide(List.of(declined), NONE, "module_end", "module", "a1-hallo", null, false).ask(), "Retirée");
        // Invitation d'origine (sans moment) : la même règle de retour.
        assertTrue(FeedbackRules.decideLegacy(List.of(new Shown("exercise:a1-x1", NOW.minusDays(4), null, NOW.minusHours(1), null)),
                NONE, "exercise", "a1-x1", "learner", false, NOW).ask());
        assertFalse(FeedbackRules.decideLegacy(List.of(shown("exercise:a1-x1", 100)), NONE, "exercise", "a1-x1", "learner", false, NOW)
                .ask(), "Une fois par contenu");
        assertFalse(FeedbackRules.decideLegacy(List.of(), Set.of("feature:learner.cartes"), "feature", "learner.cartes", "learner",
                false, NOW).ask(), "Ne plus demander");
    }

    @Test
    void finDeSeanceOuDeJeuUneFoisParJour() {
        assertTrue(decide(List.of(), NONE, "session_end", "feature", "learner.seance", null, true).ask(), "Note déjà donnée : redemandée");
        assertFalse(decide(List.of(shown("session:2026-12-22", 1)), NONE, "session_end", "feature", "learner.seance", null, false)
                .ask(), "Une fois par jour");
        assertFalse(decide(List.of(shown("game:paires:2026-12-22", 1)), NONE, "session_end", "feature", "learner.seance", null,
                false).ask(), "Séance ou jeu : une fois par jour");
        assertTrue(decide(List.of(shown("session:2026-12-21", 24)), NONE, "session_end", "feature", "learner.seance", null, false)
                .ask(), "Le lendemain");
        assertFalse(decide(List.of(), Set.of("session"), "session_end", "feature", "learner.seance", null, false).ask());
        assertFalse(decide(List.of(), Set.of("game:paires"), "game_end", "feature", "learner.jeux", "paires", false).ask());
        assertTrue(decide(List.of(), Set.of("game:paires"), "game_end", "feature", "learner.jeux", "chrono", false).ask(),
                "Un autre jeu");
        List<Shown> ignored = List.of(shown("module:a", 50), shown("module:b", 100), shown("module:c", 150));
        assertFalse(decide(ignored, NONE, "session_end", "feature", "learner.seance", null, false).ask(),
                "Pause après trois demandes sans réponse");
    }

    @Test
    void premiereUtilisationUneFois() {
        assertTrue(decide(List.of(), NONE, "first_use", "feature", "learner.cartes", null, false).ask());
        assertFalse(decide(List.of(), NONE, "first_use", "feature", "learner.cartes", null, true).ask(), "Déjà notée");
        Outcome sameDay = decide(List.of(shown("session:2026-12-22", 1)), NONE, "first_use", "feature", "learner.cine", null, false);
        assertFalse(sameDay.ask());
        assertTrue(sameDay.retryAfter().isAfter(NOW), "Un autre jour");
        assertFalse(FeedbackRules.decideOccasion(List.of(), NONE, "first_use", "feature:teacher.messages", "feature",
                "teacher.messages", "learner", false, NOW).ask(), "Rubrique d'un autre profil");
        assertTrue(FeedbackRules.decideOccasion(List.of(), NONE, "first_use", "feature:teacher.messages", "feature",
                "teacher.messages", "teacher", false, NOW).ask(), "Professeur");
    }
}
