package org.linguacap.tracking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.linguacap.tracking.StatsRules.MockEvent;

/** Statistiques de l'élève (EVO-130) : séries par jour, semaine et mois, périodes comparées, examens, examens blancs. */
class StatsRulesTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    /** Mardi 22 décembre 2026 à Paris. */
    private static final LocalDate TODAY = LocalDate.parse("2026-12-22");

    /** Une activité par minute pendant `minutes` minutes, à 18 h (Paris) le jour donné. */
    private static List<OffsetDateTime> practice(LocalDate day, int minutes) {
        List<OffsetDateTime> times = new ArrayList<>();
        OffsetDateTime start = day.atTime(18, 0).atZone(SummaryRules.PILOT_ZONE).toOffsetDateTime();
        for (int minute = 0; minute <= minutes; minute++) times.add(start.plusMinutes(minute));
        return times;
    }

    private static JsonNode json(String text) throws Exception {
        return JSON.readTree(text);
    }

    @Test
    void seriesParJourSemaineEtMois() {
        List<OffsetDateTime> activity = new ArrayList<>(practice(TODAY, 20));
        activity.addAll(practice(TODAY.minusDays(1), 10));
        activity.addAll(practice(TODAY.minusDays(40), 30));
        List<OffsetDateTime> sessions = List.of(TODAY.atTime(18, 25).atZone(SummaryRules.PILOT_ZONE).toOffsetDateTime());
        var days = StatsRules.days(activity, sessions, TODAY);
        assertEquals(StatsRules.DAYS, days.size());
        assertEquals("2026-12-22", days.get(days.size() - 1).date());
        assertEquals(20, days.get(days.size() - 1).minutes(), "Minutes du jour (règle des indicateurs)");
        assertEquals(1, days.get(days.size() - 1).sessions());
        assertEquals(21, days.get(days.size() - 1).activities());
        assertEquals(10, days.get(days.size() - 2).minutes());
        var weeks = StatsRules.weeks(activity, sessions, TODAY);
        assertEquals(StatsRules.WEEKS, weeks.size());
        assertEquals("2026-12-21", weeks.get(weeks.size() - 1).weekStart(), "Semaine en cours : lundi");
        assertEquals(30, weeks.get(weeks.size() - 1).minutes());
        var months = StatsRules.months(activity, sessions, TODAY);
        assertEquals(List.of("2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"),
                months.stream().map(StatsRules.MonthStats::month).toList());
        assertEquals(30, months.get(5).minutes());
        assertEquals(30, months.get(4).minutes(), "Le 12 novembre : mois précédent");
    }

    @Test
    void periodesComparees() {
        List<OffsetDateTime> activity = new ArrayList<>(practice(TODAY, 20));
        activity.addAll(practice(TODAY.minusDays(8), 15));
        activity.addAll(practice(TODAY.minusDays(35), 40));
        var periods = StatsRules.periods(activity, List.of(), TODAY);
        assertEquals(20, periods.last7().minutes());
        assertEquals(1, periods.last7().activeDays());
        assertEquals(15, periods.previous7().minutes());
        assertEquals(35, periods.last30().minutes());
        assertEquals(40, periods.previous30().minutes());
        var total = StatsRules.allTime(activity, List.of());
        assertEquals(75, total.minutes());
        assertEquals(3, total.activeDays());
    }

    @Test
    void examensDuParcours() throws Exception {
        var exams = StatsRules.exams(List.of("A1", "A2"), List.of(
                json("{\"final\":{\"percent\":82,\"decision\":\"validated\",\"gradedAt\":\"2026-11-30T10:00:00Z\"},"
                        + "\"midterm\":{\"percent\":64,\"decision\":\"validated\",\"gradedAt\":\"2026-11-10T10:00:00Z\"}}"),
                json("{\"midterm\":{\"percent\":140,\"gradedAt\":\"2026-12-20T09:00:00Z\"},\"final\":{\"decision\":\"validated\"}}")));
        assertEquals(List.of("A1 midterm 64", "A1 final 82", "A2 midterm 100"),
                exams.stream().map(exam -> exam.levelCode() + " " + exam.kind() + " " + exam.percent()).toList());
        assertNull(exams.get(2).decision());
        assertTrue(StatsRules.exams(List.of("Z9"), List.of(json("{\"final\":{\"percent\":50}}"))).isEmpty(), "Niveau inconnu");
    }

    @Test
    void examensBlancsUneFoisParTentative() throws Exception {
        OffsetDateTime at = OffsetDateTime.parse("2026-12-20T10:00:00Z");
        var mocks = StatsRules.mocks(List.of(
                new MockEvent("assessment.mock_submitted", at, json("{\"attemptId\":\"a1\",\"family\":\"telc\",\"levelCode\":\"A1\","
                        + "\"sections\":[{\"section\":\"lesen\",\"percent\":70,\"pending\":false},{\"section\":\"schreiben\",\"percent\":0,\"pending\":true}]}")),
                new MockEvent("assessment.mock_graded", at.plusHours(5), json("{\"attemptId\":\"a1\",\"family\":\"telc\",\"levelCode\":\"A1\","
                        + "\"percent\":74,\"passed\":true,\"gradedAt\":\"2026-12-20T15:00:00Z\",\"sections\":[{\"section\":\"lesen\",\"percent\":70},"
                        + "{\"section\":\"schreiben\",\"percent\":78}]}")),
                new MockEvent("assessment.mock_submitted", at.minusDays(3), json("{\"attemptId\":\"a0\",\"family\":\"osd\",\"levelCode\":\"A1\","
                        + "\"sections\":[{\"section\":\"hoeren\",\"percent\":55,\"pending\":false},{\"section\":\"sprechen\",\"percent\":0,\"pending\":true}]}")),
                new MockEvent("assessment.mock_graded", at, json("{\"attemptId\":\"x\",\"family\":\"inconnue\",\"levelCode\":\"A1\"}"))));
        assertEquals(2, mocks.size());
        assertEquals(74, mocks.get(0).percent());
        assertEquals(Boolean.TRUE, mocks.get(0).passed());
        assertEquals("2026-12-20T15:00:00Z", mocks.get(0).gradedAt());
        assertEquals(List.of("lesen 70", "schreiben 78"), mocks.get(0).sections().stream().map(s -> s.section() + " " + s.percent()).toList());
        assertNull(mocks.get(1).percent(), "Remise sans résultat complet");
        assertEquals(List.of("hoeren 55"), mocks.get(1).sections().stream().map(s -> s.section() + " " + s.percent()).toList(),
                "Épreuve en attente de correction écartée");
    }
}
