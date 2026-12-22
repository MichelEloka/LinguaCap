package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.MeetingRules.Party;
import org.linguacap.learning.MeetingRules.Past;
import org.linguacap.learning.MeetingRules.Terms;

/** Rencontres en ligne (EVO-137) : termes, liens de visio, calendrier, rappels et régularité. */
class MeetingRulesTest {
    /** Mardi 22 décembre 2026, 10 h à Paris. */
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-22T10:00:00+01:00");

    private static int status(org.junit.jupiter.api.function.Executable rule) {
        return assertThrows(WebApplicationException.class, rule).getResponse().getStatus();
    }

    @Test
    void unePremiereRencontrePuisChaqueSemaine_lesTermesSontLusALHeureDeParis() {
        Terms terms = MeetingRules.checkTerms("2026-12-29", "18:00", "weekly", 1, "18:30", 45, NOW);
        assertEquals(OffsetDateTime.parse("2026-12-29T18:00:00+01:00"), terms.firstAt());
        assertEquals(LocalTime.of(18, 30), terms.time());
        assertEquals(45, terms.durationMinutes());
        assertTrue(terms.recurring());
        // Heure d'été : le 6 avril 2027 à 18 h, c'est 16 h UTC.
        Terms summer = MeetingRules.checkTerms("2027-04-06", "18:00", "once", null, null, 30, NOW);
        assertEquals(OffsetDateTime.parse("2027-04-06T16:00:00Z").toInstant(), summer.firstAt().toInstant());
        assertFalse(summer.recurring());
    }

    @Test
    void lesTermesInvalidesSontRefuses() {
        assertEquals(400, status(() -> MeetingRules.checkTerms("2026-12-29", "18:00", "daily", 1, "18:00", 45, NOW)));
        assertEquals(400, status(() -> MeetingRules.checkTerms("2026-12-29", "18:00", "weekly", 1, "18:00", 20, NOW)));
        assertEquals(400, status(() -> MeetingRules.checkTerms(null, null, "once", null, null, 30, NOW)));
        assertEquals(400, status(() -> MeetingRules.checkTerms(null, null, "weekly", null, "18:00", 30, NOW)));
        assertEquals(400, status(() -> MeetingRules.checkTerms(null, null, "weekly", 8, "18:00", 30, NOW)));
        // Passé, trop tard dans la journée, pas un multiple de 5 minutes, trop loin.
        assertEquals(400, status(() -> MeetingRules.checkTerms("2026-12-22", "09:00", "once", null, null, 30, NOW)));
        assertEquals(400, status(() -> MeetingRules.checkTerms("2026-12-29", "23:30", "once", null, null, 30, NOW)));
        assertEquals(400, status(() -> MeetingRules.checkTerms("2026-12-29", "18:07", "once", null, null, 30, NOW)));
        assertEquals(400, status(() -> MeetingRules.checkTerms("2028-12-29", "18:00", "once", null, null, 30, NOW)));
        assertEquals(400, status(() -> MeetingRules.checkTerms("2026-02-30", "18:00", "once", null, null, 30, NOW)));
        // Sans première rencontre, une série régulière suffit.
        assertNull(MeetingRules.checkTerms("", "", "biweekly", 3, "17:00", 60, NOW).firstAt());
    }

    @Test
    void seulsLesLiensHttpsDesServicesDeVisioConnusSontAcceptes() {
        assertEquals("https://meet.google.com/abc-defg-hij", MeetingRules.checkLink("  https://meet.google.com/abc-defg-hij "));
        assertEquals("meet", MeetingRules.service("https://meet.google.com/abc-defg-hij"));
        assertEquals("zoom", MeetingRules.service(MeetingRules.checkLink("https://us02web.zoom.us/j/123456789?pwd=abc")));
        assertEquals("teams", MeetingRules.service(MeetingRules.checkLink("https://teams.microsoft.com/l/meetup-join/19%3a")));
        assertEquals("whereby", MeetingRules.service(MeetingRules.checkLink("https://whereby.com/linguaklar-nora")));
        assertEquals("jitsi", MeetingRules.service(MeetingRules.checkLink("https://meet.jit.si/LinguaKlarNora")));
        assertEquals("jitsi", MeetingRules.service(MeetingRules.checkLink("https://jitsi.example.org/cours")));
        assertEquals("webex", MeetingRules.service(MeetingRules.checkLink("https://acme.webex.com/meet/nora")));
        assertNull(MeetingRules.checkLink("   "));
        assertEquals(400, status(() -> MeetingRules.checkLink("http://meet.google.com/abc-defg-hij")));
        assertEquals(400, status(() -> MeetingRules.checkLink("https://example.com/meet.google.com")));
        assertEquals(400, status(() -> MeetingRules.checkLink("https://meet.google.com.evil.example/abc")));
        assertEquals(400, status(() -> MeetingRules.checkLink("https://user@meet.google.com/abc")));
        assertEquals(400, status(() -> MeetingRules.checkLink("https://meet.google.com:8443/abc")));
        assertEquals(400, status(() -> MeetingRules.checkLink("javascript:alert(1)")));
        assertEquals(400, status(() -> MeetingRules.checkLink("https://meet.google.com/a b")));
        assertEquals(400, status(() -> MeetingRules.checkLink("https://meet.google.com/" + "a".repeat(500))));
    }

    @Test
    void lesRencontresRegulieresCommencentLaSemaineSuivantLaPremiere() {
        // Première rencontre le mardi 29 décembre ; puis chaque lundi : lundi 4 janvier.
        Terms weekly = MeetingRules.checkTerms("2026-12-29", "18:00", "weekly", 1, "18:00", 45, NOW);
        assertEquals(LocalDate.of(2027, 1, 4), MeetingRules.firstRecurring(weekly, NOW));
        // Le même jour : mardi 5 janvier ; toutes les deux semaines : mardi 12 janvier ; chaque mois (4 semaines) : 26 janvier.
        assertEquals(LocalDate.of(2027, 1, 5),
                MeetingRules.firstRecurring(MeetingRules.checkTerms("2026-12-29", "18:00", "weekly", 2, "18:00", 45, NOW), NOW));
        assertEquals(LocalDate.of(2027, 1, 12),
                MeetingRules.firstRecurring(MeetingRules.checkTerms("2026-12-29", "18:00", "biweekly", 2, "18:00", 45, NOW), NOW));
        assertEquals(LocalDate.of(2027, 1, 26),
                MeetingRules.firstRecurring(MeetingRules.checkTerms("2026-12-29", "18:00", "monthly", 2, "18:00", 45, NOW), NOW));
        // Sans première rencontre : le prochain jour choisi dont l'heure est à venir (aujourd'hui 18 h, ou mardi prochain à 9 h).
        assertEquals(LocalDate.of(2026, 12, 22),
                MeetingRules.firstRecurring(MeetingRules.checkTerms(null, null, "weekly", 2, "18:00", 45, NOW), NOW));
        assertEquals(LocalDate.of(2026, 12, 29),
                MeetingRules.firstRecurring(MeetingRules.checkTerms(null, null, "weekly", 2, "09:00", 45, NOW), NOW));
        assertNull(MeetingRules.firstRecurring(MeetingRules.checkTerms("2026-12-29", "18:00", "once", null, null, 45, NOW), NOW));
    }

    @Test
    void lesRencontresSontCreeesHuitSemainesALAvance() {
        List<LocalDate> weekly = MeetingRules.dueDates(LocalDate.of(2027, 1, 4), LocalTime.of(18, 0), "weekly", NOW);
        assertEquals(LocalDate.of(2027, 1, 4), weekly.getFirst());
        assertEquals(7, weekly.size());
        assertTrue(MeetingRules.at(weekly.getLast(), LocalTime.of(18, 0)).isBefore(NOW.plusDays(MeetingRules.HORIZON_DAYS)));
        assertEquals(4, MeetingRules.dueDates(LocalDate.of(2027, 1, 4), LocalTime.of(18, 0), "biweekly", NOW).size());
        assertEquals(2, MeetingRules.dueDates(LocalDate.of(2027, 1, 4), LocalTime.of(18, 0), "monthly", NOW).size());
        assertTrue(MeetingRules.dueDates(LocalDate.of(2027, 1, 4), LocalTime.of(18, 0), "once", NOW).isEmpty());
        assertTrue(MeetingRules.dueDates(null, LocalTime.of(18, 0), "weekly", NOW).isEmpty());
    }

    @Test
    void rappelDeLaVeilleA18hEtRappelDansLes20MinutesAvant() {
        OffsetDateTime start = OffsetDateTime.parse("2026-12-23T18:00:00+01:00");
        assertFalse(MeetingRules.dayReminderDue(start, OffsetDateTime.parse("2026-12-22T17:45:00+01:00")));
        assertTrue(MeetingRules.dayReminderDue(start, OffsetDateTime.parse("2026-12-22T18:00:00+01:00")));
        assertTrue(MeetingRules.dayReminderDue(start, OffsetDateTime.parse("2026-12-23T16:59:00+01:00")));
        assertFalse(MeetingRules.dayReminderDue(start, OffsetDateTime.parse("2026-12-23T17:10:00+01:00")));
        assertFalse(MeetingRules.soonReminderDue(start, OffsetDateTime.parse("2026-12-23T17:39:00+01:00")));
        assertTrue(MeetingRules.soonReminderDue(start, OffsetDateTime.parse("2026-12-23T17:45:00+01:00")));
        assertFalse(MeetingRules.soonReminderDue(start, start));
    }

    @Test
    void lAutrePartieAccepte_uneRencontreCommenceeNeSeDeplacePlus() {
        assertTrue(MeetingRules.canAccept(Party.LEARNER, "teacher"));
        assertFalse(MeetingRules.canAccept(Party.TEACHER, "teacher"));
        assertFalse(MeetingRules.canAccept(null, "teacher"));
        OffsetDateTime start = NOW.plusHours(2);
        assertTrue(MeetingRules.changeable("planned", start, NOW));
        assertFalse(MeetingRules.changeable("cancelled", start, NOW));
        assertFalse(MeetingRules.changeable("planned", NOW.minusMinutes(1), NOW));
        assertFalse(MeetingRules.reportable(start, NOW));
        assertTrue(MeetingRules.reportable(NOW, NOW));
        assertEquals("held", MeetingRules.checkAttendance("held"));
        assertEquals(400, status(() -> MeetingRules.checkAttendance("late")));
        assertEquals(400, status(() -> MeetingRules.checkReport("x".repeat(1001))));
        assertEquals("Points travaillés : le datif.", MeetingRules.checkReport("  Points travaillés : le datif. "));
        assertNull(MeetingRules.checkReport(" "));
    }

    @Test
    void laRegulariteCompteLesSemainesAvecUneRencontreTenue() {
        List<Past> meetings = List.of(
                new Past(OffsetDateTime.parse("2026-12-01T18:00:00+01:00"), "held"),
                new Past(OffsetDateTime.parse("2026-12-08T18:00:00+01:00"), "absent"),
                new Past(OffsetDateTime.parse("2026-12-15T18:00:00+01:00"), "held"),
                new Past(OffsetDateTime.parse("2026-12-16T18:00:00+01:00"), "held"),
                new Past(OffsetDateTime.parse("2026-12-20T18:00:00+01:00"), "cancelled"),
                new Past(OffsetDateTime.parse("2026-12-29T18:00:00+01:00"), "planned"));
        MeetingRules.Stats stats = MeetingRules.stats(meetings, NOW);
        assertEquals(3, stats.held());
        assertEquals(1, stats.absent());
        assertEquals(1, stats.cancelled());
        assertEquals(OffsetDateTime.parse("2026-12-16T18:00:00+01:00"), stats.lastHeldAt());
        // Semaines du 30 novembre au 21 décembre : 4 observées, 2 avec une rencontre tenue.
        assertEquals(4, stats.weeks());
        assertEquals(2, stats.weeksWithMeeting());
        assertEquals(0, MeetingRules.stats(List.of(), NOW).weeks());
    }
}
