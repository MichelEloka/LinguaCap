package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.linguacap.common.Cefr;

/**
 * Statistiques de l'élève (EVO-130), règles pures sur les projections de Suivi : temps de travail (règle des indicateurs :
 * pauses de plus de dix minutes exclues, comme le « Temps de travail » du suiveur), séances et activités terminées par
 * jour, semaine et mois (heure de Paris), totaux des 7 et 30 derniers jours et de la période précédente, examens du
 * parcours et examens blancs. Jamais de réponses, de copies ni de textes : des chiffres seulement.
 */
final class StatsRules {
    static final int DAYS = 35;
    static final int WEEKS = 12;
    static final int MONTHS = 6;
    static final int MOCKS = 10;

    private StatsRules() {}

    /** Temps, séances et activités d'une période. */
    record Totals(int minutes, int sessions, int activities, int activeDays) {}

    record DayStats(String date, int minutes, int sessions, int activities) {}

    record WeekStats(String weekStart, int minutes, int sessions, int activities) {}

    record MonthStats(String month, int minutes, int sessions, int activities) {}

    /** 7 et 30 derniers jours (aujourd'hui compris) et les périodes de même durée qui les précèdent. */
    record Periods(Totals last7, Totals previous7, Totals last30, Totals previous30) {}

    /** Examen du parcours corrigé : bilan intermédiaire ou examen de fin de niveau (examen de passage : rule passage). */
    record ExamResult(String levelCode, String kind, int percent, String decision, String gradedAt) {}

    record SectionPercent(String section, int percent) {}

    record MockResult(String family, String levelCode, Integer percent, Boolean passed, String gradedAt,
                      List<SectionPercent> sections) {}

    /** Événement d'examen blanc lu dans le journal : type, moment, données. */
    record MockEvent(String type, OffsetDateTime at, JsonNode data) {}

    static LocalDate day(OffsetDateTime at) {
        return at.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
    }

    private static int count(List<OffsetDateTime> times, LocalDate from, LocalDate to) {
        return (int) times.stream().map(StatsRules::day).filter(day -> !day.isBefore(from) && day.isBefore(to)).count();
    }

    private static int activeDays(List<OffsetDateTime> activity, List<OffsetDateTime> sessions, LocalDate from, LocalDate to) {
        Set<LocalDate> days = new HashSet<>();
        for (OffsetDateTime at : activity) days.add(day(at));
        for (OffsetDateTime at : sessions) days.add(day(at));
        return (int) days.stream().filter(day -> !day.isBefore(from) && day.isBefore(to)).count();
    }

    /** Totaux des jours [from, to). */
    static Totals totals(List<OffsetDateTime> activity, List<OffsetDateTime> sessions, LocalDate from, LocalDate to) {
        return new Totals(FollowerRules.minutes(activity, from, to), count(sessions, from, to), count(activity, from, to),
                activeDays(activity, sessions, from, to));
    }

    /** Les 35 derniers jours, du plus ancien à aujourd'hui. */
    static List<DayStats> days(List<OffsetDateTime> activity, List<OffsetDateTime> sessions, LocalDate today) {
        List<DayStats> days = new ArrayList<>();
        for (int back = DAYS - 1; back >= 0; back--) {
            LocalDate date = today.minusDays(back);
            Totals totals = totals(activity, sessions, date, date.plusDays(1));
            days.add(new DayStats(date.toString(), totals.minutes(), totals.sessions(), totals.activities()));
        }
        return days;
    }

    /** Les 12 dernières semaines (lundi), la semaine en cours comprise, de la plus ancienne à la plus récente. */
    static List<WeekStats> weeks(List<OffsetDateTime> activity, List<OffsetDateTime> sessions, LocalDate today) {
        LocalDate monday = today.with(DayOfWeek.MONDAY);
        List<WeekStats> weeks = new ArrayList<>();
        for (int back = WEEKS - 1; back >= 0; back--) {
            LocalDate start = monday.minusWeeks(back);
            Totals totals = totals(activity, sessions, start, start.plusWeeks(1));
            weeks.add(new WeekStats(start.toString(), totals.minutes(), totals.sessions(), totals.activities()));
        }
        return weeks;
    }

    /** Les 6 derniers mois, le mois en cours compris. */
    static List<MonthStats> months(List<OffsetDateTime> activity, List<OffsetDateTime> sessions, LocalDate today) {
        YearMonth current = YearMonth.from(today);
        List<MonthStats> months = new ArrayList<>();
        for (int back = MONTHS - 1; back >= 0; back--) {
            YearMonth month = current.minusMonths(back);
            Totals totals = totals(activity, sessions, month.atDay(1), month.plusMonths(1).atDay(1));
            months.add(new MonthStats(month.toString(), totals.minutes(), totals.sessions(), totals.activities()));
        }
        return months;
    }

    /** 7 et 30 derniers jours, et la période précédente de même durée (comparaison). */
    static Periods periods(List<OffsetDateTime> activity, List<OffsetDateTime> sessions, LocalDate today) {
        LocalDate end = today.plusDays(1);
        return new Periods(totals(activity, sessions, end.minusDays(7), end), totals(activity, sessions, end.minusDays(14),
                end.minusDays(7)), totals(activity, sessions, end.minusDays(30), end),
                totals(activity, sessions, end.minusDays(60), end.minusDays(30)));
    }

    /** Depuis le début : toutes les activités et séances connues. */
    static Totals allTime(List<OffsetDateTime> activity, List<OffsetDateTime> sessions) {
        return totals(activity, sessions, LocalDate.MIN.plusDays(1), LocalDate.MAX.minusDays(1));
    }

    /**
     * Examens corrigés des objectifs (un objet de résultats par niveau : { midterm | final : { percent, decision,
     * gradedAt } }), du plus ancien au plus récent ; un résultat incomplet est écarté.
     */
    static List<ExamResult> exams(List<String> levels, List<JsonNode> results) {
        List<ExamResult> exams = new ArrayList<>();
        for (int index = 0; index < results.size() && index < levels.size(); index++) {
            String level = levels.get(index);
            JsonNode byKind = results.get(index);
            if (level == null || !Cefr.isLevel(level) || byKind == null || !byKind.isObject()) continue;
            for (String kind : List.of("midterm", "final")) {
                JsonNode result = byKind.path(kind);
                if (!result.isObject() || !result.path("percent").isNumber()) continue;
                String decision = result.path("decision").asText(null);
                exams.add(new ExamResult(level, kind, clamp(result.path("percent").asInt()),
                        decision == null || decision.isBlank() ? null : decision, instant(result.path("gradedAt").asText(null))));
            }
        }
        exams.sort(Comparator.comparing((ExamResult exam) -> exam.gradedAt() == null ? "" : exam.gradedAt()));
        return exams;
    }

    /**
     * Examens blancs, du plus récent au plus ancien (10 au plus) : résultat complet (mock_graded) s'il existe, sinon la
     * remise (mock_submitted, épreuves corrigées automatiquement seulement) ; une tentative compte une fois.
     */
    static List<MockResult> mocks(List<MockEvent> events) {
        List<MockResult> mocks = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        List<MockEvent> ordered = events.stream().sorted(Comparator.comparing(MockEvent::at).reversed()
                .thenComparing(event -> "assessment.mock_graded".equals(event.type()) ? 0 : 1)).toList();
        for (MockEvent event : ordered) {
            JsonNode data = event.data();
            String attempt = data.path("attemptId").asText("");
            if (attempt.isEmpty() || !seen.add(attempt)) continue;
            String family = data.path("family").asText(null);
            String level = data.path("levelCode").asText(null);
            if (family == null || !FollowerRules.MOCK_FAMILIES.contains(family) || level == null || !Cefr.isLevel(level)) continue;
            boolean graded = "assessment.mock_graded".equals(event.type());
            List<SectionPercent> sections = new ArrayList<>();
            for (JsonNode section : data.path("sections")) {
                String id = section.path("section").asText(null);
                if (id == null || !FollowerRules.SECTIONS.contains(id) || !section.path("percent").isNumber()) continue;
                if (section.path("pending").asBoolean(false)) continue;
                sections.add(new SectionPercent(id, clamp(section.path("percent").asInt())));
            }
            Integer percent = graded && data.path("percent").isNumber() ? clamp(data.path("percent").asInt()) : null;
            Boolean passed = graded && data.path("passed").isBoolean() ? data.path("passed").asBoolean() : null;
            String at = graded ? instant(data.path("gradedAt").asText(null)) : null;
            mocks.add(new MockResult(family, level, percent, passed, at != null ? at : MessageResource.instant(event.at()), sections));
            if (mocks.size() >= MOCKS) break;
        }
        return mocks;
    }

    private static String instant(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return MessageResource.instant(OffsetDateTime.parse(value));
        } catch (java.time.format.DateTimeParseException error) {
            return null;
        }
    }

    static int clamp(int value) {
        return Math.max(0, Math.min(100, value));
    }
}
