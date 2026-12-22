package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.MeetingResource.ProjectedMeeting;
import org.linguacap.learning.MeetingRules.CalendarRange;
import org.linguacap.learning.MeetingRules.Terms;
import org.linguacap.learning.MeetingStore.SeriesRow;

/**
 * EVO-153 : période du calendrier (jours de Paris, 62 jours au plus) et rencontres régulières annoncées au-delà des huit
 * semaines déjà créées, à l'heure de Paris (changements d'heure compris).
 */
class MeetingCalendarTest {
    /** Mardi 22 décembre 2026, 10 h à Paris. */
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-22T10:00:00+01:00");
    private static final UUID TEACHER = UUID.fromString("44444444-4444-4444-8444-444444444444");
    private static final UUID LEARNER = UUID.fromString("11111111-1111-4111-8111-111111111111");

    private static int status(org.junit.jupiter.api.function.Executable rule) {
        return assertThrows(WebApplicationException.class, rule).getResponse().getStatus();
    }

    private static String message(org.junit.jupiter.api.function.Executable rule) {
        return String.valueOf(assertThrows(WebApplicationException.class, rule).getResponse().getEntity());
    }

    @Test
    void laPeriodeSeLitEnJoursDeParis_bornesComprises() {
        CalendarRange range = MeetingRules.checkCalendarRange("2026-11-30", "2027-01-10");
        assertEquals(LocalDate.of(2026, 11, 30), range.from());
        assertEquals(OffsetDateTime.parse("2026-11-30T00:00:00+01:00").toInstant(), range.start().toInstant());
        // Borne exclue : le lendemain du dernier jour, à minuit (Paris).
        assertEquals(OffsetDateTime.parse("2027-01-11T00:00:00+01:00").toInstant(), range.end().toInstant());
        assertTrue(range.contains(OffsetDateTime.parse("2027-01-10T23:30:00+01:00")));
        assertFalse(range.contains(OffsetDateTime.parse("2027-01-10T23:30:00Z")), "minuit et demi le 11 à Paris");
        assertFalse(range.contains(OffsetDateTime.parse("2026-11-29T23:59:00+01:00")));
        // Un seul jour, et 62 jours au plus (six semaines d'un mois et la marge d'une liste).
        CalendarRange single = MeetingRules.checkCalendarRange("2026-11-30", "2026-11-30");
        assertEquals(single.from(), single.to());
        assertEquals(24, java.time.Duration.between(single.start(), single.end()).toHours());
        assertEquals(LocalDate.of(2027, 1, 31), MeetingRules.checkCalendarRange("2026-12-01", "2027-01-31").to());
        // Heure d'été : le 28 mars 2027 dure 23 heures.
        CalendarRange spring = MeetingRules.checkCalendarRange("2027-03-28", "2027-03-28");
        assertEquals(23, java.time.Duration.between(spring.start(), spring.end()).toHours());
    }

    @Test
    void uneMauvaisePeriodeEstRefusee() {
        assertEquals(400, status(() -> MeetingRules.checkCalendarRange(null, "2027-01-10")));
        assertEquals(400, status(() -> MeetingRules.checkCalendarRange("2026-11-30", "")));
        assertEquals(400, status(() -> MeetingRules.checkCalendarRange("2026-12-1", "2027-01-10")));
        assertEquals(400, status(() -> MeetingRules.checkCalendarRange("2026-02-30", "2026-03-10")));
        assertTrue(message(() -> MeetingRules.checkCalendarRange("2026-02-30", "2026-03-10")).contains("AAAA-MM-JJ"));
        assertTrue(message(() -> MeetingRules.checkCalendarRange("2027-01-10", "2026-12-01")).contains("précède son début"));
        assertTrue(message(() -> MeetingRules.checkCalendarRange("2026-12-01", "2027-02-01")).contains("62 jours au plus"));
    }

    @Test
    void lesRencontresRegulieresAVenirSontAnnonceesDeSemaineEnSemaine() {
        CalendarRange range = MeetingRules.checkCalendarRange("2027-02-15", "2027-03-28");
        // Série chaque mardi à 18 h, créée jusqu'au 16 février : la prochaine à créer est le mardi 23 février.
        List<OffsetDateTime> starts = MeetingRules.projected(LocalDate.of(2027, 2, 23), LocalTime.of(18, 0), "weekly", range, NOW);
        assertEquals(List.of("2027-02-23", "2027-03-02", "2027-03-09", "2027-03-16", "2027-03-23"),
                starts.stream().map(start -> start.toLocalDate().toString()).toList());
        assertTrue(starts.stream().allMatch(start -> start.toLocalTime().equals(LocalTime.of(18, 0))), "18 h à Paris");
        // Après le passage à l'heure d'été (28 mars), 18 h à Paris reste 18 h : 16 h UTC.
        CalendarRange april = MeetingRules.checkCalendarRange("2027-03-29", "2027-04-11");
        List<OffsetDateTime> summer = MeetingRules.projected(LocalDate.of(2027, 2, 23), LocalTime.of(18, 0), "weekly", april, NOW);
        assertEquals(2, summer.size());
        assertEquals(OffsetDateTime.parse("2027-03-30T16:00:00Z").toInstant(), summer.getFirst().toInstant());
        // Toutes les deux semaines, à partir d'un jour antérieur à la période : on reste sur le rythme de la série.
        List<OffsetDateTime> biweekly = MeetingRules.projected(LocalDate.of(2027, 2, 2), LocalTime.of(17, 30), "biweekly", range, NOW);
        assertEquals(List.of("2027-02-16", "2027-03-02", "2027-03-16"), biweekly.stream().map(start -> start.toLocalDate().toString()).toList());
        // Une seule rencontre, sans prochain jour, ou déjà passée : rien.
        assertTrue(MeetingRules.projected(LocalDate.of(2027, 2, 23), LocalTime.of(18, 0), "once", range, NOW).isEmpty());
        assertTrue(MeetingRules.projected(null, LocalTime.of(18, 0), "weekly", range, NOW).isEmpty());
        CalendarRange past = MeetingRules.checkCalendarRange("2026-11-30", "2026-12-20");
        assertTrue(MeetingRules.projected(LocalDate.of(2026, 12, 1), LocalTime.of(18, 0), "weekly", past, NOW).isEmpty());
        // Dix au plus par série et par période.
        CalendarRange long62 = MeetingRules.checkCalendarRange("2027-03-01", "2027-05-01");
        assertTrue(MeetingRules.projected(LocalDate.of(2027, 3, 1), LocalTime.of(18, 0), "weekly", long62, NOW).size() <= 10);
    }

    @Test
    void seuleUneSerieEnCoursAnnonceSesRencontres_enUtcSansLienNiAction() {
        CalendarRange range = MeetingRules.checkCalendarRange("2027-02-15", "2027-03-07");
        Terms weekly = new Terms(null, "weekly", 2, LocalTime.of(18, 0), 45);
        List<ProjectedMeeting> items = MeetingResource.projections(series("active", weekly, LocalDate.of(2027, 2, 23)), "Nora L.", range, NOW);
        assertEquals(2, items.size(), "mardis 23 février et 2 mars");
        ProjectedMeeting first = items.getFirst();
        assertEquals("2027-02-23T17:00Z", first.startsAt());
        assertEquals("2027-02-23T17:45Z", first.endsAt());
        assertEquals(45, first.durationMinutes());
        assertEquals("Nora L.", first.withName());
        assertEquals(LEARNER, first.learnerId());
        assertEquals(TEACHER, first.teacherId());
        // Suspendue, proposée, arrêtée ou une seule rencontre : rien d'annoncé.
        assertTrue(MeetingResource.projections(series("paused", weekly, LocalDate.of(2027, 2, 23)), null, range, NOW).isEmpty());
        assertTrue(MeetingResource.projections(series("proposed", null, null), null, range, NOW).isEmpty());
        assertTrue(MeetingResource.projections(series("stopped", weekly, LocalDate.of(2027, 2, 23)), null, range, NOW).isEmpty());
        Terms once = new Terms(OffsetDateTime.parse("2027-02-23T18:00:00+01:00"), "once", null, null, 30);
        assertTrue(MeetingResource.projections(series("active", once, null), null, range, NOW).isEmpty());
        assertTrue(MeetingResource.projections(null, null, range, NOW).isEmpty());
    }

    private static SeriesRow series(String status, Terms terms, LocalDate next) {
        return new SeriesRow(UUID.randomUUID(), LEARNER, TEACHER, status, terms, "https://meet.google.com/abc-defg-hij", 9, next,
                null, null, null, null, null, null, null, null, null, null, NOW.minusDays(30), NOW.minusDays(1));
    }
}
