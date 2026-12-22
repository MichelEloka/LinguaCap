package org.linguacap.assessment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * Calendrier des quiz LinguaKlar (EVO-140), sans base : lundi, mercredi et vendredi à 19 h, heure de Paris (changements
 * d'heure compris), salle ouverte 15 minutes avant, rattrapage jusqu'à 19 h 20, début reporté si la création est tardive,
 * bornes d'un quiz programmé par l'administration.
 */
class LiveScheduleTest {
    /** Lundi 4 janvier 2027 (heure d'hiver : Paris = UTC + 1). */
    static final LocalDate MONDAY = LocalDate.of(2027, 1, 4);

    static OffsetDateTime utc(int year, int month, int day, int hour, int minute) {
        return OffsetDateTime.of(year, month, day, hour, minute, 0, 0, ZoneOffset.UTC);
    }

    static String message(Runnable action) {
        WebApplicationException error = assertThrows(WebApplicationException.class, action::run);
        assertEquals(400, error.getResponse().getStatus());
        return ((Map<?, ?>) error.getResponse().getEntity()).get("message").toString();
    }

    @Test
    void quizzesRunMondayWednesdayAndFridayAtSevenParisTime() {
        assertEquals(utc(2027, 1, 4, 18, 0), LiveSchedule.slotOn(MONDAY));
        assertNull(LiveSchedule.slotOn(MONDAY.plusDays(1)), "mardi");
        assertEquals(utc(2027, 1, 6, 18, 0), LiveSchedule.slotOn(MONDAY.plusDays(2)));
        assertNull(LiveSchedule.slotOn(MONDAY.plusDays(3)), "jeudi");
        assertEquals(utc(2027, 1, 8, 18, 0), LiveSchedule.slotOn(MONDAY.plusDays(4)));
        assertNull(LiveSchedule.slotOn(MONDAY.plusDays(5)), "samedi");
        assertNull(LiveSchedule.slotOn(MONDAY.plusDays(6)), "dimanche");
        assertEquals(3, LiveSchedule.DAY_NAMES.size());
    }

    @Test
    void daylightSavingTimeKeepsSevenOClockInParis() {
        // Passage à l'heure d'été le dimanche 28 mars 2027 : 19 h à Paris = 18 h UTC le vendredi, 17 h UTC le lundi.
        assertEquals(utc(2027, 3, 26, 18, 0), LiveSchedule.slotOn(LocalDate.of(2027, 3, 26)));
        assertEquals(utc(2027, 3, 29, 17, 0), LiveSchedule.slotOn(LocalDate.of(2027, 3, 29)));
        // Retour à l'heure d'hiver le dimanche 31 octobre 2027.
        assertEquals(utc(2027, 10, 29, 17, 0), LiveSchedule.slotOn(LocalDate.of(2027, 10, 29)));
        assertEquals(utc(2027, 11, 1, 18, 0), LiveSchedule.slotOn(LocalDate.of(2027, 11, 1)));
        // Le jour se lit à Paris : lundi 29 mars à 18 h 50 (16 h 50 UTC) est dans la fenêtre du créneau.
        assertEquals(utc(2027, 3, 29, 17, 0), LiveSchedule.dueSlot(utc(2027, 3, 29, 16, 50)));
        assertNull(LiveSchedule.dueSlot(utc(2027, 3, 29, 17, 50)), "19 h 50 à Paris : trop tard");
    }

    @Test
    void slotIsCreatedFromQuarterToSevenAndCaughtUpUntilTwentyPast() {
        OffsetDateTime slot = utc(2027, 1, 4, 18, 0);
        assertNull(LiveSchedule.dueSlot(slot.minusMinutes(15).minusSeconds(1)));
        assertEquals(slot, LiveSchedule.dueSlot(slot.minusMinutes(15)));
        assertEquals(slot, LiveSchedule.dueSlot(slot));
        assertEquals(slot, LiveSchedule.dueSlot(slot.plusMinutes(20).minusSeconds(1)));
        assertNull(LiveSchedule.dueSlot(slot.plusMinutes(20)));
        assertNull(LiveSchedule.dueSlot(utc(2027, 1, 5, 18, 0)), "mardi : pas de créneau");
    }

    @Test
    void lateCreationGivesThreeMinutesToTheInvited() {
        OffsetDateTime slot = utc(2027, 1, 4, 18, 0);
        assertEquals(slot, LiveSchedule.startFor(slot, slot.minusMinutes(15)), "passage de 18 h 45 : 19 h");
        assertEquals(slot, LiveSchedule.startFor(slot, slot.minusMinutes(3)), "18 h 57 : 19 h pile");
        assertEquals(utc(2027, 1, 4, 18, 8), LiveSchedule.startFor(slot, slot.plusMinutes(5)), "19 h 05 : 19 h 08");
        OffsetDateTime odd = slot.plusMinutes(1).plusNanos(123_456_789);
        assertEquals(0, LiveSchedule.startFor(slot, odd).getNano(), "début à la seconde");
    }

    @Test
    void nextSlotSkipsDaysWithoutQuizAndPassedSlots() {
        assertEquals(utc(2027, 1, 4, 18, 0), LiveSchedule.nextSlot(utc(2027, 1, 4, 9, 0)), "lundi matin");
        assertEquals(utc(2027, 1, 4, 18, 0), LiveSchedule.nextSlot(utc(2027, 1, 4, 18, 10)), "encore rattrapable");
        assertEquals(utc(2027, 1, 6, 18, 0), LiveSchedule.nextSlot(utc(2027, 1, 4, 18, 20)), "puis mercredi");
        assertEquals(utc(2027, 1, 6, 18, 0), LiveSchedule.nextSlot(utc(2027, 1, 5, 12, 0)), "mardi");
        assertEquals(utc(2027, 1, 11, 18, 0), LiveSchedule.nextSlot(utc(2027, 1, 8, 19, 0)), "vendredi soir : lundi");
        assertEquals(utc(2027, 3, 29, 17, 0), LiveSchedule.nextSlot(utc(2027, 3, 27, 12, 0)), "après le changement d'heure");
    }

    @Test
    void roomOpensAndInvitationsLeaveFifteenMinutesBefore() {
        OffsetDateTime start = utc(2027, 1, 4, 18, 0);
        assertEquals(utc(2027, 1, 4, 17, 45), LiveSchedule.opensAt(start));
        assertFalse(LiveSchedule.announceDue(start, start.minusMinutes(15).minusSeconds(1)));
        assertTrue(LiveSchedule.announceDue(start, start.minusMinutes(15)));
        assertTrue(LiveSchedule.announceDue(start, start.plusMinutes(1)));
        assertFalse(LiveSchedule.announceDue(null, start));
    }

    @Test
    void adminScheduleIsBetweenTwoMinutesAndSixtyDays() {
        OffsetDateTime now = utc(2027, 1, 4, 9, 0);
        assertEquals("Indiquez la date et l’heure du quiz.", message(() -> LiveSchedule.adminStart(null, now)));
        assertEquals("Choisissez un début dans 2 minutes au moins.",
                message(() -> LiveSchedule.adminStart(now.plusMinutes(1), now)));
        assertEquals("Choisissez un début dans les 60 prochains jours.",
                message(() -> LiveSchedule.adminStart(now.plusDays(60).plusMinutes(1), now)));
        OffsetDateTime paris = OffsetDateTime.of(2027, 1, 4, 18, 30, 0, 500, ZoneOffset.ofHours(1));
        assertEquals(utc(2027, 1, 4, 17, 30), LiveSchedule.adminStart(paris, now), "ramené en UTC, à la seconde");
        assertEquals(now.plusDays(60), LiveSchedule.adminStart(now.plusDays(60), now));
    }

    @Test
    void titleNamesLinguaKlarAndTheLevel() {
        assertEquals("Quiz LinguaKlar · A2", LiveSchedule.title("A2"));
        assertEquals(10, LiveSchedule.QUESTIONS);
        assertEquals(20, LiveSchedule.SECONDS);
    }
}
