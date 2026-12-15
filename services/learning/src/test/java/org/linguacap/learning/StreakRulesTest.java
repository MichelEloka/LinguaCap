package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.StreakRules.Planned;
import org.linguacap.learning.StreakRules.Streak;

/** Série de jours prévus tenus (EVO-066) : jours prévus, tenus, manqués, repos, paliers et félicitations. */
class StreakRulesTest {
    /** Mardi 15 décembre 2026. */
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 15);
    private static final OffsetDateTime EVENING = at(TODAY, 20);

    private static OffsetDateTime at(LocalDate day, int hour) {
        return day.atTime(hour, 0).atZone(StreakRules.PARIS).toOffsetDateTime();
    }

    private static Planned done(LocalDate day) {
        return new Planned(day, at(day, 18), null);
    }

    private static Planned open(LocalDate day) {
        return new Planned(day, null, null);
    }

    private static LocalDate day(int offset) {
        return TODAY.plusDays(offset);
    }

    @Test
    void lesJoursSansSéanceNeCassentPasLaSérieEtAujourdhuiÀFaireNonPlus() {
        List<Planned> sessions = List.of(open(day(-5)), done(day(-4)), done(day(-3)), done(day(-1)), open(day(0)));
        Streak streak = StreakRules.compute(sessions, EVENING, null);
        assertEquals(3, streak.current(), "Vendredi, samedi et lundi tenus ; dimanche sans séance ; mardi à faire");
        assertEquals(day(-4).toString(), streak.startedOn());
        assertEquals("pending", streak.today());
        assertEquals(7, streak.nextMilestone());
        assertNull(streak.celebrate(), "Pas de félicitation pour l'équipe (sans lecture des paliers fêtés)");
    }

    @Test
    void aujourdhuiTenuCompteEtUnJourManquéRemetÀZéro() {
        List<Planned> sessions = List.of(done(day(-6)), done(day(-5)), done(day(-4)), open(day(-2)), done(day(-1)), done(day(0)));
        Streak streak = StreakRules.compute(sessions, EVENING, null);
        assertEquals(2, streak.current(), "Lundi et mardi, après le dimanche manqué");
        assertEquals(3, streak.best(), "Meilleure série : les trois jours d'avant");
        assertEquals("kept", streak.today());
    }

    @Test
    void uneSéanceRemplacéeAvantSonJourEstUnReposAprèsSonJourUnJourManqué() {
        List<Planned> sessions = new ArrayList<>(List.of(done(day(-3)), done(day(-1))));
        // Pause posée la veille du jour prévu : ce jour devient un repos.
        sessions.add(new Planned(day(-2), null, at(day(-3), 21)));
        Streak paused = StreakRules.compute(sessions, EVENING, null);
        assertEquals(2, paused.current());
        // Séance manquée, replanifiée le lendemain : le jour reste manqué.
        sessions.set(2, new Planned(day(-2), null, at(day(-1), 9)));
        assertEquals(1, StreakRules.compute(sessions, EVENING, null).current());
    }

    @Test
    void faiteEnAvanceCompteFaiteEnRetardNonEtUnJourAToutesSesSéances() {
        assertEquals(1, StreakRules.compute(List.of(new Planned(day(-1), at(day(-3), 10), null)), EVENING, null).current(),
                "Faite en avance : jour tenu");
        assertEquals(0, StreakRules.compute(List.of(new Planned(day(-1), at(day(0), 8), null)), EVENING, null).current(),
                "Faite le lendemain : jour manqué");
        assertEquals(0, StreakRules.compute(List.of(done(day(-1)), open(day(-1))), EVENING, null).current(),
                "Une séance sur deux : jour manqué");
    }

    @Test
    void laSemaineVaDuLundiAuDimanche() {
        Streak streak = StreakRules.compute(List.of(done(day(-1)), open(day(0)), open(day(2)), done(day(3))), EVENING, null);
        assertEquals(List.of("kept", "pending", "rest", "planned", "kept", "rest", "rest"),
                streak.week().stream().map(StreakRules.Day::status).toList());
        assertEquals(day(-1).toString(), streak.week().get(0).date(), "Lundi 14 décembre");
        assertEquals(1, streak.current(), "Le jour à venir déjà fait n'entre pas encore dans la série");
    }

    @Test
    void paliers() {
        assertEquals(3, StreakRules.nextMilestone(0));
        assertEquals(7, StreakRules.nextMilestone(3));
        assertEquals(400, StreakRules.nextMilestone(365));
        assertEquals(500, StreakRules.nextMilestone(420));
        assertEquals(0, StreakRules.reached(2));
        assertEquals(7, StreakRules.reached(13));
        assertEquals(365, StreakRules.reached(399));
        assertEquals(400, StreakRules.reached(450));
        assertTrue(StreakRules.milestone(21));
        assertTrue(StreakRules.milestone(500));
        assertFalse(StreakRules.milestone(450));
        assertFalse(StreakRules.milestone(8));
    }

    @Test
    void félicitationUneFoisParPalierEtParSérie() {
        List<Planned> week = new ArrayList<>();
        for (int offset = -6; offset <= 0; offset++) week.add(done(day(offset)));
        Streak first = StreakRules.compute(week, EVENING, startedOn -> Set.of(3));
        assertEquals(7, first.celebrate().milestone(), "7 jours : le palier 3 déjà fêté ne cache pas le 7");
        assertEquals(day(-6).toString(), first.celebrate().startedOn());
        assertNull(StreakRules.compute(week, EVENING, startedOn -> Set.of(7)).celebrate(), "Palier déjà fêté");
        assertEquals(7, StreakRules.compute(week, EVENING, startedOn -> Set.of()).celebrate().milestone(),
                "Les paliers sautés ne sont pas fêtés un par un : seulement le plus haut");
        assertNull(StreakRules.compute(List.of(done(day(-1)), done(day(0))), EVENING, startedOn -> Set.of()).celebrate(),
                "Moins de 3 jours : rien à fêter");
    }
}
