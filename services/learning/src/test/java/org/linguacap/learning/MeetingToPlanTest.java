package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.MeetingResource.ToPlanItem;
import org.linguacap.learning.MeetingRules.Slot;
import org.linguacap.learning.MeetingStore.MeetingRow;
import org.linguacap.learning.MeetingStore.SeriesRow;

/**
 * EVO-143 : élève accompagné sans rencontre en visio prévue (état planned) dans les sept prochains jours, à l'heure de
 * Paris ; rencontre annulée, notée ou déplacée au-delà ; état des rencontres de chaque élève concerné.
 */
class MeetingToPlanTest {
    /** Mardi 22 décembre 2026, 10 h à Paris. */
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-12-22T10:00:00+01:00");
    private static final UUID TEACHER = UUID.fromString("44444444-4444-4444-8444-444444444444");
    private static final UUID AWA = UUID.fromString("11111111-1111-4111-8111-111111111111");
    private static final UUID LEA = UUID.fromString("22222222-2222-4222-8222-222222222222");
    private static final UUID NORA = UUID.fromString("33333333-3333-4333-8333-333333333333");
    private static final UUID YANIS = UUID.fromString("55555555-5555-4555-8555-555555555555");

    @Test
    void uneRencontrePrevueDansLesSeptJoursSuffit() {
        assertTrue(MeetingRules.plannedSoon("planned", NOW.plusDays(3), 45, NOW));
        assertTrue(MeetingRules.plannedSoon("planned", NOW.plusDays(7), 45, NOW), "le septième jour, au même moment");
        assertFalse(MeetingRules.plannedSoon("planned", NOW.plusDays(7).plusMinutes(1), 45, NOW), "au-delà des sept jours");
        // En cours : elle compte encore ; terminée : plus.
        assertTrue(MeetingRules.plannedSoon("planned", NOW.minusMinutes(10), 45, NOW));
        assertFalse(MeetingRules.plannedSoon("planned", NOW.minusMinutes(50), 45, NOW));
        // Seul l'état planned compte : annulée, tenue, élève absent.
        assertFalse(MeetingRules.plannedSoon("cancelled", NOW.plusDays(2), 45, NOW));
        assertFalse(MeetingRules.plannedSoon("held", NOW.minusMinutes(10), 45, NOW));
        assertFalse(MeetingRules.plannedSoon("absent", NOW.minusMinutes(10), 45, NOW));
    }

    @Test
    void laFenetreSeCompteALHeureDeParisChangementDHeureCompris() {
        // Lundi 25 octobre 2027, 18 h 50 (heure d'été) ; la semaine suivante, 18 h (heure d'hiver) : 7 jours et 14 minutes
        // en heures réelles, mais bien dans les sept jours à l'heure de Paris.
        OffsetDateTime monday = OffsetDateTime.parse("2027-10-25T18:50:00+02:00");
        OffsetDateTime next = OffsetDateTime.parse("2027-11-01T18:00:00+01:00");
        assertEquals(OffsetDateTime.parse("2027-11-01T18:50:00+01:00").toInstant(), MeetingRules.planHorizon(monday).toInstant());
        assertTrue(MeetingRules.plannedSoon("planned", next, 45, monday));
        assertTrue(next.toInstant().isAfter(monday.plusDays(7).toInstant()), "hors d'une fenêtre de 168 heures");
        // Printemps (dimanche 28 mars 2027) : la fenêtre se resserre d'une heure, toujours au même moment de Paris.
        OffsetDateTime march = OffsetDateTime.parse("2027-03-22T18:50:00+01:00");
        assertEquals(OffsetDateTime.parse("2027-03-29T18:50:00+02:00").toInstant(), MeetingRules.planHorizon(march).toInstant());
        assertFalse(MeetingRules.plannedSoon("planned", OffsetDateTime.parse("2027-03-29T19:00:00+02:00"), 45, march));
    }

    @Test
    void annuleeOuDeplaceeHorsDesSeptJours_lEleveEstConcerne() {
        List<Slot> cancelled = List.of(new Slot(NOW.plusDays(2), 45, "cancelled"), new Slot(NOW.plusDays(9), 45, "planned"));
        assertTrue(MeetingRules.needsMeeting(cancelled, NOW), "la seule rencontre de la semaine est annulée");
        assertEquals(NOW.plusDays(9), MeetingRules.nextPlanned(cancelled, NOW), "prochaine : la semaine suivante");
        // Déplacée du surlendemain à dans dix jours : concerné ; déplacée dans la semaine : plus concerné.
        assertTrue(MeetingRules.needsMeeting(List.of(new Slot(NOW.plusDays(10), 30, "planned")), NOW));
        assertFalse(MeetingRules.needsMeeting(List.of(new Slot(NOW.plusDays(6), 30, "planned")), NOW));
        assertTrue(MeetingRules.needsMeeting(List.of(), NOW), "aucune rencontre");
        assertNull(MeetingRules.nextPlanned(List.of(new Slot(NOW.plusDays(3), 45, "cancelled")), NOW));
    }

    @Test
    void lEtatDesRencontresDeChaqueEleveConcerne() {
        assertEquals("none", MeetingRules.planState(null, null));
        assertEquals("none", MeetingRules.planState("stopped", null));
        assertEquals("learner_proposal", MeetingRules.planState("proposed", "learner"));
        assertEquals("teacher_proposal", MeetingRules.planState("proposed", "teacher"));
        assertEquals("teacher_proposal", MeetingRules.planState("active", "teacher"), "changement proposé par le professeur");
        assertEquals("paused", MeetingRules.planState("paused", null));
        assertEquals("active", MeetingRules.planState("active", null));
    }

    @Test
    void lesElevesConcernesDansLOrdreDesNoms() {
        Map<UUID, String> names = new LinkedHashMap<>();
        names.put(AWA, "Awa Diallo");
        names.put(LEA, "Léa Durand");
        names.put(NORA, "Nora Lefèvre");
        names.put(YANIS, "Yanis Benali");
        Map<UUID, SeriesRow> series = Map.of(AWA, series(AWA, "proposed", "learner"), LEA, series(LEA, "active", null),
                YANIS, series(YANIS, "active", null));
        List<MeetingRow> meetings = List.of(
                meeting(YANIS, NOW.plusDays(1), "planned"),
                meeting(LEA, NOW.plusDays(1), "cancelled"),
                meeting(LEA, NOW.plusDays(13), "planned"));
        List<ToPlanItem> items = MeetingResource.toPlan(names, series, meetings, NOW);
        assertEquals(List.of(AWA, LEA, NORA), items.stream().map(ToPlanItem::learnerId).toList(), "Yanis a sa rencontre");
        assertEquals("learner_proposal", items.get(0).state());
        assertNull(items.get(0).nextAt());
        assertEquals("active", items.get(1).state());
        assertEquals(NOW.plusDays(13).toString(), items.get(1).nextAt());
        assertEquals("Nora Lefèvre", items.get(2).learnerName());
        assertEquals("none", items.get(2).state());
    }

    private static SeriesRow series(UUID learner, String status, String proposedBy) {
        MeetingRules.Terms terms = "proposed".equals(status) ? null
                : new MeetingRules.Terms(null, "weekly", 2, java.time.LocalTime.of(18, 0), 45);
        MeetingStore.Proposal proposal = proposedBy == null ? null
                : new MeetingStore.Proposal(new MeetingRules.Terms(NOW.plusDays(3), "weekly", 5, java.time.LocalTime.of(17, 30), 30), null);
        return new SeriesRow(UUID.randomUUID(), learner, TEACHER, status, terms, null, 1, null, proposal, proposedBy,
                proposedBy == null ? null : learner, proposedBy == null ? null : NOW, null, null, null, null, null, null,
                NOW.minusDays(30), NOW.minusDays(1));
    }

    private static MeetingRow meeting(UUID learner, OffsetDateTime start, String status) {
        return new MeetingRow(UUID.randomUUID(), UUID.randomUUID(), learner, TEACHER, 1, start, 45, status, null, null, null, null,
                null, null, null, null, null, null, NOW.minusDays(1), NOW.minusDays(1));
    }
}
