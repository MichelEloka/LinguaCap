package org.linguacap.learning;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Function;

/**
 * Série de jours prévus tenus d'affilée (EVO-066), en fonctions pures.
 *
 * <ul>
 *   <li>Jour prévu : au moins une séance prévue ce jour-là (heure de Paris) et encore prévue à la fin du jour (non
 *   remplacée, ou remplacée seulement après : une séance manquée puis replanifiée reste manquée). Une séance remplacée
 *   avant son jour (pause, planning modifié) ne compte pas : ce jour devient un jour de repos.</li>
 *   <li>Jour tenu : toutes ses séances terminées avant la fin du jour (une séance faite en avance compte).</li>
 *   <li>Série : jours tenus consécutifs parmi les jours prévus, jusqu'au jour prévu le plus récent ; les jours sans séance
 *   ne la cassent pas. Aujourd'hui pas encore tenu ne la casse pas non plus (« à faire »).</li>
 *   <li>Paliers : 3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365, puis chaque centaine. Félicitation une fois par
 *   palier et par série (premier jour de la série) : le plus haut palier atteint et pas encore fêté.</li>
 * </ul>
 */
final class StreakRules {
    static final ZoneId PARIS = ZoneId.of("Europe/Paris");
    static final List<Integer> MILESTONES = List.of(3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365);

    private StreakRules() {}

    /** Séance lue en base : jour prévu, fin, remplacement. */
    record Planned(LocalDate day, OffsetDateTime completedAt, OffsetDateTime supersededAt) {}

    /** État d'un jour : tenu, manqué, à faire (aujourd'hui), prévu (à venir), repos (aucune séance). */
    enum Status {
        KEPT("kept"), MISSED("missed"), PENDING("pending"), PLANNED("planned"), REST("rest");

        final String code;

        Status(String code) {
            this.code = code;
        }
    }

    record Day(String date, String status, int planned, int done) {}

    record Celebration(int milestone, String startedOn) {}

    /**
     * current : jours tenus d'affilée ; best : meilleure série ; startedOn : premier jour de la série en cours (null
     * sans série) ; today : état du jour ; week : lundi à dimanche de la semaine en cours ; nextMilestone : prochain
     * palier ; celebrate : palier à fêter (élève seulement, null sinon).
     */
    record Streak(int current, int best, String startedOn, String today, List<Day> week, int nextMilestone,
                  Celebration celebrate) {}

    private record Tally(int planned, int done) {}

    static OffsetDateTime endOf(LocalDate day) {
        return day.plusDays(1).atStartOfDay(PARIS).toOffsetDateTime();
    }

    static LocalDate today(OffsetDateTime now) {
        return now.atZoneSameInstant(PARIS).toLocalDate();
    }

    /** Palier qui suit n (3, 7, 14… 365, puis la centaine suivante). */
    static int nextMilestone(int n) {
        for (int milestone : MILESTONES) if (milestone > n) return milestone;
        return (n / 100 + 1) * 100;
    }

    /** Vrai pour une valeur de palier (liste, puis chaque centaine au-delà de 365). */
    static boolean milestone(int value) {
        return MILESTONES.contains(value) || (value > 365 && value % 100 == 0);
    }

    /** Plus haut palier atteint par n (0 si aucun). */
    static int reached(int n) {
        int best = 0;
        for (int milestone : MILESTONES) if (milestone <= n) best = milestone;
        return n >= 400 ? Math.max(best, n / 100 * 100) : best;
    }

    /** Séances prévues et faites à temps, par jour prévu. */
    private static TreeMap<LocalDate, Tally> tally(Collection<Planned> sessions) {
        TreeMap<LocalDate, Tally> days = new TreeMap<>();
        for (Planned session : sessions) {
            if (session.day() == null) continue;
            OffsetDateTime end = endOf(session.day());
            if (session.supersededAt() != null && session.supersededAt().isBefore(end)) continue;
            boolean done = session.completedAt() != null && session.completedAt().isBefore(end);
            days.merge(session.day(), new Tally(1, done ? 1 : 0), (a, b) -> new Tally(a.planned() + b.planned(), a.done() + b.done()));
        }
        return days;
    }

    private static Status status(LocalDate day, Tally tally, LocalDate today) {
        if (tally == null) return Status.REST;
        boolean kept = tally.done() >= tally.planned();
        if (day.isAfter(today)) return kept ? Status.KEPT : Status.PLANNED;
        if (day.isEqual(today)) return kept ? Status.KEPT : Status.PENDING;
        return kept ? Status.KEPT : Status.MISSED;
    }

    /** celebrated : paliers déjà fêtés pour la série qui commence à startedOn (lus pour l'élève, vide pour l'équipe). */
    static Streak compute(Collection<Planned> sessions, OffsetDateTime now, Function<LocalDate, Collection<Integer>> celebrated) {
        LocalDate today = today(now);
        TreeMap<LocalDate, Tally> days = tally(sessions);
        int run = 0;
        int best = 0;
        LocalDate runStart = null;
        for (Map.Entry<LocalDate, Tally> entry : days.headMap(today, true).entrySet()) {
            Status status = status(entry.getKey(), entry.getValue(), today);
            if (status == Status.KEPT) {
                if (run == 0) runStart = entry.getKey();
                run++;
                best = Math.max(best, run);
            } else if (status == Status.MISSED) {
                run = 0;
                runStart = null;
            }
        }
        Status todayStatus = status(today, days.get(today), today);
        List<Day> week = new ArrayList<>(7);
        LocalDate monday = today.with(DayOfWeek.MONDAY);
        for (int index = 0; index < 7; index++) {
            LocalDate day = monday.plusDays(index);
            Tally tally = days.get(day);
            week.add(new Day(day.toString(), status(day, tally, today).code, tally == null ? 0 : tally.planned(),
                    tally == null ? 0 : tally.done()));
        }
        Celebration celebrate = null;
        int reached = reached(run);
        if (reached > 0 && celebrated != null) {
            Collection<Integer> shown = celebrated.apply(runStart);
            boolean already = shown.stream().anyMatch(value -> value >= reached);
            if (!already) celebrate = new Celebration(reached, runStart.toString());
        }
        return new Streak(run, best, runStart == null ? null : runStart.toString(), todayStatus.code, week,
                nextMilestone(run), celebrate);
    }
}
