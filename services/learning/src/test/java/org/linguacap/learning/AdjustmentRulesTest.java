package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.ws.rs.WebApplicationException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.linguacap.learning.AdjustmentRules.DayRow;
import org.linguacap.learning.AdjustmentRules.DayValue;
import org.linguacap.learning.AdjustmentRules.Move;
import org.linguacap.learning.Planner.Day;

class AdjustmentRulesTest {
    private static final LocalDate MONDAY = LocalDate.of(2026, 12, 14);
    private static final LocalDate TUESDAY = MONDAY.plusDays(1);
    private static final LocalDate SATURDAY = MONDAY.plusDays(5);
    private static final LocalDate TARGET = MONDAY.plusMonths(3);
    /** Lundi et mardi : une séance de 45 minutes ; mercredi : deux séances de 30 minutes. */
    private static final List<Day> DAYS = List.of(new Day(1, 1, 45), new Day(2, 1, 45), new Day(3, 2, 30));
    private static final OffsetDateTime T0 = OffsetDateTime.of(2026, 12, 10, 9, 0, 0, 0, ZoneOffset.UTC);

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    private static DayRow plain(LocalDate day, int sessions, Integer minutes, int order) {
        return new DayRow(UUID.randomUUID(), day, sessions, minutes, null, null, T0.plusMinutes(order));
    }

    /** Les deux moitiés d'un déplacement, telles qu'enregistrées par AdjustmentStore. */
    private static List<DayRow> move(LocalDate from, LocalDate to, List<DayRow> active, int order) {
        Move move = AdjustmentRules.move(from, to, AdjustmentRules.effective(from, active, DAYS),
                AdjustmentRules.effective(to, active, DAYS));
        UUID group = UUID.randomUUID();
        return List.of(new DayRow(UUID.randomUUID(), from, move.from().sessions(), move.slotMinutes(), -1, group,
                        T0.plusMinutes(order)),
                new DayRow(UUID.randomUUID(), to, move.to().sessions(), move.slotMinutes(), 1, group, T0.plusMinutes(order)));
    }

    @Test
    void sansExceptionLaDateSuitLesJoursDeLaSemaine() {
        assertEquals(new DayValue(1, 45), AdjustmentRules.weekly(MONDAY, DAYS));
        assertEquals(new DayValue(2, 30), AdjustmentRules.weekly(MONDAY.plusDays(2), DAYS));
        assertEquals(new DayValue(0, null), AdjustmentRules.weekly(SATURDAY, DAYS));
        assertTrue(AdjustmentRules.exceptions(List.of(), DAYS, MONDAY).isEmpty());
    }

    @Test
    void uneExceptionPoseeDirectementRemplaceLaValeurDuJour() {
        List<DayRow> rows = List.of(plain(SATURDAY, 2, 60, 1), plain(MONDAY, 0, null, 2));
        Map<LocalDate, Day> exceptions = AdjustmentRules.exceptions(rows, DAYS, MONDAY);
        assertEquals(new Day(6, 2, 60), exceptions.get(SATURDAY));
        assertEquals(0, exceptions.get(MONDAY).sessions());
        assertEquals(2, exceptions.size());
        // Une exception passée est ignorée par le calcul.
        assertFalse(AdjustmentRules.exceptions(rows, DAYS, TUESDAY).containsKey(MONDAY));
    }

    @Test
    void deplacerUneSeanceRetireUnCreneauDuJourQuitteEtEnAjouteUnDeMemeDuree() {
        List<DayRow> rows = move(MONDAY, SATURDAY, List.of(), 1);
        assertEquals(new DayValue(0, null), AdjustmentRules.effective(MONDAY, rows, DAYS));
        assertEquals(new DayValue(1, 45), AdjustmentRules.effective(SATURDAY, rows, DAYS));
        Map<LocalDate, Day> exceptions = AdjustmentRules.exceptions(rows, DAYS, MONDAY);
        assertEquals(new Day(1, 0, 10), exceptions.get(MONDAY));
        assertEquals(new Day(6, 1, 45), exceptions.get(SATURDAY));
        // Vers un jour qui a déjà des séances plus courtes : un créneau de plus, chacun de la plus longue durée.
        List<DayRow> busy = move(TUESDAY, MONDAY.plusDays(2), List.of(), 1);
        assertEquals(new DayValue(3, 45), AdjustmentRules.effective(MONDAY.plusDays(2), busy, DAYS));
    }

    @Test
    void deuxDeplacementsVersLeMemeJourSAnnulentDansNImporteQuelOrdre() {
        List<DayRow> first = move(MONDAY, SATURDAY, List.of(), 1);
        List<DayRow> second = move(TUESDAY, SATURDAY, first, 2);
        List<DayRow> both = new ArrayList<>(first);
        both.addAll(second);
        assertEquals(new DayValue(2, 45), AdjustmentRules.effective(SATURDAY, both, DAYS));
        // Annuler le premier rend exactement l'état du second seul, et inversement.
        assertEquals(new DayValue(1, 45), AdjustmentRules.effective(SATURDAY, second, DAYS));
        assertEquals(new DayValue(1, 45), AdjustmentRules.effective(MONDAY, second, DAYS));
        assertEquals(new DayValue(0, null), AdjustmentRules.effective(TUESDAY, second, DAYS));
        assertEquals(AdjustmentRules.effective(SATURDAY, move(MONDAY, SATURDAY, List.of(), 1), DAYS),
                AdjustmentRules.effective(SATURDAY, first, DAYS));
        // Tout annulé : les jours de la semaine.
        assertTrue(AdjustmentRules.exceptions(List.of(), DAYS, MONDAY).isEmpty());
        // Valeurs affichées après chaque ligne, dans l'ordre de création.
        Map<UUID, DayValue> resulting = AdjustmentRules.resulting(both, DAYS);
        assertEquals(new DayValue(1, 45), resulting.get(first.get(1).id()));
        assertEquals(new DayValue(2, 45), resulting.get(second.get(1).id()));
    }

    @Test
    void uneExceptionPoseeApresUnDeplacementLEmporteEtSonAnnulationRendLeDeplacement() {
        List<DayRow> moved = move(MONDAY, SATURDAY, List.of(), 1);
        DayRow direct = plain(SATURDAY, 3, 30, 2);
        List<DayRow> rows = new ArrayList<>(moved);
        rows.add(direct);
        assertEquals(new DayValue(3, 30), AdjustmentRules.effective(SATURDAY, rows, DAYS));
        assertEquals(new DayValue(1, 45), AdjustmentRules.effective(SATURDAY, moved, DAYS));
    }

    @Test
    void unDeplacementEstRefuseSansCreneauAQuitterOuVersUnJourComplet() {
        List<DayRow> moved = move(MONDAY, SATURDAY, List.of(), 1);
        assertEquals(409, status(() -> AdjustmentRules.move(MONDAY, TUESDAY,
                AdjustmentRules.effective(MONDAY, moved, DAYS), AdjustmentRules.effective(TUESDAY, moved, DAYS))));
        assertEquals(400, status(() -> AdjustmentRules.move(MONDAY, MONDAY, new DayValue(1, 45), new DayValue(1, 45))));
        assertEquals(409, status(() -> AdjustmentRules.move(MONDAY, SATURDAY, new DayValue(1, 45), new DayValue(6, 30))));
        assertEquals(409, status(() -> AdjustmentRules.move(MONDAY, SATURDAY, new DayValue(1, 240), new DayValue(3, 240))));
        Move ok = AdjustmentRules.move(MONDAY, SATURDAY, new DayValue(2, 45), new DayValue(0, null));
        assertEquals(new DayValue(1, 45), ok.from());
        assertEquals(new DayValue(1, 45), ok.to());
        assertEquals(45, ok.slotMinutes());
    }

    @Test
    void lesValeursDUnJourEtLaDateSontControlees() {
        assertEquals(new DayValue(0, null), AdjustmentRules.checkDay(0, null));
        assertEquals(new DayValue(2, 60), AdjustmentRules.checkDay(2, 60));
        assertEquals(400, status(() -> AdjustmentRules.checkDay(7, 30)));
        assertEquals(400, status(() -> AdjustmentRules.checkDay(null, 30)));
        assertEquals(400, status(() -> AdjustmentRules.checkDay(1, 5)));
        assertEquals(400, status(() -> AdjustmentRules.checkDay(1, 241)));
        assertEquals(400, status(() -> AdjustmentRules.checkDay(4, 200)));
        LocalDate today = MONDAY;
        AdjustmentRules.checkDate(TUESDAY, today, TARGET);
        AdjustmentRules.checkDate(TARGET, today, TARGET);
        assertEquals(400, status(() -> AdjustmentRules.checkDate(today, today, TARGET)));
        assertEquals(400, status(() -> AdjustmentRules.checkDate(TARGET.plusDays(1), today, TARGET)));
        assertEquals(400, status(() -> AdjustmentRules.checkDate(null, today, TARGET)));
    }

    @Test
    void laNoteEtLesIdentifiantsSontControles() {
        assertEquals("Relisez la leçon 2.", AdjustmentRules.checkNote("  Relisez la leçon 2.  "));
        assertEquals(400, status(() -> AdjustmentRules.checkNote("   ")));
        assertEquals(400, status(() -> AdjustmentRules.checkNote(null)));
        assertEquals(400, status(() -> AdjustmentRules.checkNote("x".repeat(501))));
        assertEquals(500, AdjustmentRules.checkNote("x".repeat(500)).length());
        assertTrue(AdjustmentRules.slug("a1-cafe-quiz"));
        assertTrue(AdjustmentRules.slug("ajout-3f9a2c-ressource"));
        assertFalse(AdjustmentRules.slug("A1 café"));
        assertFalse(AdjustmentRules.slug("../x"));
        assertFalse(AdjustmentRules.slug("a".repeat(121)));
        assertFalse(AdjustmentRules.slug(null));
        assertTrue(AdjustmentRules.milestone(Planner.FINAL));
        assertTrue(AdjustmentRules.milestone(Planner.MIDTERM));
        assertFalse(AdjustmentRules.milestone("revision-a1-cafe"));
        assertTrue(AdjustmentRules.REQUEST_KINDS.containsAll(Set.of("day", "move_session", "skip", "order", "note")));
    }

    @Test
    void unOrdreEstRefuseSeulementSIlRompUnPrerequisQuiTenait() {
        Map<String, String> titles = Map.of("b", "Au café", "a", "Saluer");
        assertNull(AdjustmentRules.orderRefusal(Set.of(), Set.of(), titles));
        // Déjà rompu avant (contenu importé dans le désordre) : ce n'est pas le nouvel ordre qui le rompt.
        assertNull(AdjustmentRules.orderRefusal(Set.of("b<a"), Set.of("b<a"), titles));
        String refusal = AdjustmentRules.orderRefusal(Set.of(), Set.of("b<a"), titles);
        assertEquals("« Au café » s’appuie sur « Saluer », qui n’est pas encore acquis : il doit rester avant.", refusal);
    }
}
