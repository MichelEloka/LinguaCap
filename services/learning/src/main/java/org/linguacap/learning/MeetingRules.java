package org.linguacap.learning;

import java.net.URI;
import java.net.URISyntaxException;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.linguacap.common.HttpError;

/**
 * Rencontres en ligne prof-élève (EVO-137), sans accès à la base : termes d'une série (première rencontre, fréquence,
 * jour, heure de Paris, durée), lien de visio d'un service connu, calendrier des rencontres régulières, rappels de la
 * veille et des 15 minutes, présence et compte rendu, régularité. Testées unitairement.
 * <p>
 * Rencontres régulières : la première a lieu le jour choisi de la semaine qui suit la première rencontre (de la deuxième
 * semaine pour « toutes les deux semaines », de la quatrième pour « chaque mois »), puis tous les 7, 14 ou 28 jours ;
 * sans première rencontre, elles commencent au prochain jour choisi. « Chaque mois » se fait toutes les quatre semaines,
 * le même jour de la semaine (hypothèse du 22/12/2026, à confirmer).
 */
final class MeetingRules {
    static final ZoneId ZONE = CourseRules.PILOT_ZONE;
    // États d'une série.
    static final String PROPOSED = "proposed";
    static final String ACTIVE = "active";
    static final String PAUSED = "paused";
    static final String STOPPED = "stopped";
    // États d'une rencontre.
    static final String PLANNED = "planned";
    static final String CANCELLED = "cancelled";
    static final String HELD = "held";
    static final String ABSENT = "absent";
    static final Set<String> ATTENDANCES = Set.of(HELD, CANCELLED, ABSENT);
    // Fréquences.
    static final String ONCE = "once";
    static final String WEEKLY = "weekly";
    static final String BIWEEKLY = "biweekly";
    static final String MONTHLY = "monthly";
    static final Set<String> FREQUENCIES = Set.of(ONCE, WEEKLY, BIWEEKLY, MONTHLY);
    static final Set<Integer> DURATIONS = Set.of(30, 45, 60);
    static final int MAX_NOTE = 500;
    static final int MAX_REPORT = 1000;
    static final int MAX_LINK = 500;
    /** Rencontres régulières créées à l'avance (huit semaines). */
    static final int HORIZON_DAYS = 56;
    /** Une rencontre se fixe ou se déplace dans l'année qui vient. */
    static final int MAX_DAYS_AHEAD = 366;
    static final LocalTime EARLIEST = LocalTime.of(6, 0);
    static final LocalTime LATEST = LocalTime.of(23, 0);
    /** Rappel de la veille : à partir de 18 h (Paris) la veille, jusqu'à une heure avant la rencontre. */
    static final LocalTime EVE = LocalTime.of(18, 0);
    static final Duration DAY_REMINDER_LEAD = Duration.ofHours(1);
    /**
     * Rappel « dans 15 minutes » : au passage du traitement de Suivi (toutes les 15 minutes) qui tombe dans les 20 minutes
     * avant le début ; une rencontre fixée au quart d'heure le reçoit 15 minutes avant.
     */
    static final Duration SOON = Duration.ofMinutes(20);
    /** Régularité : semaines observées au plus (huit dernières semaines, depuis la première rencontre). */
    static final int REGULARITY_WEEKS = 8;
    /** Rencontres passées sans présence notée, montrées au professeur (« À compléter ») pendant 30 jours. */
    static final int REPORT_DAYS = 30;
    /**
     * EVO-143 : un élève accompagné sans rencontre prévue dans les sept prochains jours est rappelé à son professeur
     * (bandeau de l'accueil, avis du lundi).
     */
    static final int PLAN_AHEAD_DAYS = 7;
    private static final Pattern TIME = Pattern.compile("([01][0-9]|2[0-3]):[0-5][0-9]");
    private static final Pattern DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");

    private MeetingRules() {}

    /** Partie à une série : l'élève ou son professeur référent. */
    enum Party {
        LEARNER("learner"), TEACHER("teacher");

        final String code;

        Party(String code) {
            this.code = code;
        }

        static Party of(String code) {
            return "teacher".equals(code) ? TEACHER : LEARNER;
        }
    }

    /**
     * Termes d'une série : firstAt (première rencontre, ou null), frequency, weekday (1 = lundi … 7 = dimanche) et time
     * (heure de Paris) des rencontres régulières (null pour une seule rencontre), durationMinutes.
     */
    record Terms(OffsetDateTime firstAt, String frequency, Integer weekday, LocalTime time, int durationMinutes) {
        boolean recurring() {
            return !ONCE.equals(frequency);
        }
    }

    /** Termes demandés, vérifiés (400 sinon) : dates et heures de Paris, première rencontre à venir. */
    static Terms checkTerms(String firstDate, String firstTime, String frequency, Integer weekday, String time,
                            Integer durationMinutes, OffsetDateTime now) {
        if (frequency == null || !FREQUENCIES.contains(frequency)) {
            throw HttpError.badRequest("Choisissez la fréquence : une seule rencontre, chaque semaine, toutes les deux semaines ou chaque mois.");
        }
        int duration = checkDuration(durationMinutes);
        boolean first = firstDate != null && !firstDate.isBlank() || firstTime != null && !firstTime.isBlank();
        OffsetDateTime firstAt = first ? checkStart(firstDate, firstTime, now) : null;
        if (ONCE.equals(frequency)) {
            if (firstAt == null) throw HttpError.badRequest("Indiquez le jour et l’heure de la rencontre.");
            return new Terms(firstAt, ONCE, null, null, duration);
        }
        if (weekday == null || weekday < 1 || weekday > 7) {
            throw HttpError.badRequest("Choisissez le jour des rencontres régulières.");
        }
        return new Terms(firstAt, frequency, weekday, checkTime(time), duration);
    }

    static int checkDuration(Integer durationMinutes) {
        if (durationMinutes == null || !DURATIONS.contains(durationMinutes)) {
            throw HttpError.badRequest("La durée d’une rencontre est de 30, 45 ou 60 minutes.");
        }
        return durationMinutes;
    }

    /** Heure de Paris « HH:MM », par pas de 5 minutes, de 6 h à 23 h. */
    static LocalTime checkTime(String value) {
        if (value == null || !TIME.matcher(value).matches()) throw HttpError.badRequest("Indiquez l’heure au format HH:MM.");
        LocalTime time = LocalTime.parse(value);
        if (time.getMinute() % 5 != 0 || time.isBefore(EARLIEST) || time.isAfter(LATEST)) {
            throw HttpError.badRequest("Choisissez une heure entre 6 h et 23 h, par pas de 5 minutes.");
        }
        return time;
    }

    /** Début d'une rencontre (jour et heure de Paris) : à venir, dans l'année. */
    static OffsetDateTime checkStart(String date, String time, OffsetDateTime now) {
        if (date == null || !DATE.matcher(date).matches()) throw HttpError.badRequest("Indiquez le jour au format AAAA-MM-JJ.");
        LocalDate day;
        try {
            day = LocalDate.parse(date);
        } catch (DateTimeParseException error) {
            throw HttpError.badRequest("Indiquez le jour au format AAAA-MM-JJ.");
        }
        OffsetDateTime start = at(day, checkTime(time));
        if (!start.isAfter(now)) throw HttpError.badRequest("Choisissez un moment à venir.");
        if (start.isAfter(now.plusDays(MAX_DAYS_AHEAD))) throw HttpError.badRequest("Choisissez un moment dans l’année qui vient.");
        return start;
    }

    static OffsetDateTime at(LocalDate day, LocalTime time) {
        return day.atTime(time).atZone(ZONE).toOffsetDateTime();
    }

    static String checkNote(String value) {
        return text(value, MAX_NOTE, "Le message tient en 500 caractères au plus.");
    }

    static String checkReport(String value) {
        return text(value, MAX_REPORT, "Le compte rendu tient en 1 000 caractères au plus.");
    }

    private static String text(String value, int max, String message) {
        if (value == null || value.isBlank()) return null;
        String stripped = value.strip();
        if (stripped.length() > max) throw HttpError.badRequest(message);
        return stripped;
    }

    static String checkAttendance(String value) {
        if (value == null || !ATTENDANCES.contains(value)) {
            throw HttpError.badRequest("Indiquez si la rencontre a eu lieu, a été annulée ou si l’élève était absent.");
        }
        return value;
    }

    // --- Liens de visio ---------------------------------------------------------------------------------------------

    /** Services de visio reconnus d'après le domaine du lien : identifiant et domaines (le domaine ou un sous-domaine). */
    enum Service {
        MEET("meet", "meet.google.com"), ZOOM("zoom", "zoom.us", "zoom.com", "zoomgov.com"),
        TEAMS("teams", "teams.microsoft.com", "teams.live.com", "teams.microsoft.us"),
        WHEREBY("whereby", "whereby.com"), JITSI("jitsi", "meet.jit.si", "8x8.vc"), WEBEX("webex", "webex.com");

        final String code;
        final List<String> domains;

        Service(String code, String... domains) {
            this.code = code;
            this.domains = List.of(domains);
        }

        boolean matches(String host) {
            for (String domain : domains) {
                if (host.equals(domain) || host.endsWith("." + domain)) return true;
            }
            // Jitsi installé chez un hébergeur : un nom de machine « jitsi » (jitsi.exemple.org, meet.jitsi.exemple.fr).
            return this == JITSI && Set.of(host.split("\\.")).contains("jitsi") && host.split("\\.").length >= 3;
        }
    }

    /** Service reconnu d'un lien déjà vérifié, ou null. */
    static String service(String link) {
        if (link == null) return null;
        try {
            String host = new URI(link).getHost();
            if (host == null) return null;
            String lower = host.toLowerCase(Locale.ROOT);
            for (Service service : Service.values()) if (service.matches(lower)) return service.code;
        } catch (URISyntaxException error) {
            return null;
        }
        return null;
    }

    /**
     * Lien de visio collé par le professeur : vide → null ; sinon https, sans identifiant ni port particulier, d'un
     * service de visio connu (Google Meet, Zoom, Microsoft Teams, Whereby, Jitsi, Webex), 500 caractères au plus.
     */
    static String checkLink(String value) {
        if (value == null || value.isBlank()) return null;
        String link = value.strip();
        String refusal = "Collez le lien d’une visio connue (Google Meet, Zoom, Microsoft Teams, Whereby, Jitsi ou Webex), qui commence par https://.";
        if (link.length() > MAX_LINK || link.chars().anyMatch(ch -> ch <= ' ' || ch == '"' || ch == '<' || ch == '>' || ch == '\\')) {
            throw HttpError.badRequest(refusal);
        }
        URI uri;
        try {
            uri = new URI(link);
        } catch (URISyntaxException error) {
            throw HttpError.badRequest(refusal);
        }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getRawUserInfo() != null || uri.getHost() == null
                || uri.getPort() != -1 && uri.getPort() != 443 || service(link) == null) {
            throw HttpError.badRequest(refusal);
        }
        return link;
    }

    // --- Calendrier ---------------------------------------------------------------------------------------------------

    /** Écart entre deux rencontres régulières, en jours (0 : une seule rencontre). */
    static int step(String frequency) {
        return switch (frequency) {
            case WEEKLY -> 7;
            case BIWEEKLY -> 14;
            case MONTHLY -> 28;
            default -> 0;
        };
    }

    /**
     * Jour de la première rencontre régulière : le jour choisi de la semaine qui suit la première rencontre (deuxième ou
     * quatrième semaine selon la fréquence) ; sans première rencontre, le prochain jour choisi dont l'heure est à venir.
     * null pour une seule rencontre.
     */
    static LocalDate firstRecurring(Terms terms, OffsetDateTime now) {
        if (!terms.recurring()) return null;
        if (terms.firstAt() != null) {
            LocalDate firstDay = terms.firstAt().atZoneSameInstant(ZONE).toLocalDate();
            LocalDate monday = firstDay.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
            return monday.plusDays(step(terms.frequency()) + terms.weekday() - 1L);
        }
        return nextWeekday(terms.weekday(), terms.time(), now);
    }

    /** Prochain jour de la semaine donné dont l'heure (Paris) est encore à venir. */
    static LocalDate nextWeekday(int weekday, LocalTime time, OffsetDateTime now) {
        ZonedDateTime paris = now.atZoneSameInstant(ZONE);
        LocalDate day = paris.toLocalDate().with(TemporalAdjusters.nextOrSame(DayOfWeek.of(weekday)));
        if (!at(day, time).isAfter(now)) day = day.plusWeeks(1);
        return day;
    }

    /** Rencontres régulières à créer jusqu'à l'horizon : de next (inclus) tant que le début est avant la limite. */
    static List<LocalDate> dueDates(LocalDate next, LocalTime time, String frequency, OffsetDateTime now) {
        if (next == null || step(frequency) == 0) return List.of();
        OffsetDateTime limit = now.plusDays(HORIZON_DAYS);
        List<LocalDate> dates = new java.util.ArrayList<>();
        for (LocalDate day = next; !at(day, time).isAfter(limit) && dates.size() < 20; day = day.plusDays(step(frequency))) {
            dates.add(day);
        }
        return dates;
    }

    // --- Calendrier de l'élève et du professeur (EVO-153) ----------------------------------------------------------------

    /** Période lue au plus par le calendrier : les six semaines d'une vue « mois » et la marge d'une vue « liste ». */
    static final int CALENDAR_MAX_DAYS = 62;
    /** Rencontres régulières annoncées au plus par série et par période (une par semaine sur 62 jours : neuf). */
    static final int CALENDAR_MAX_PROJECTED = 10;
    static final String CALENDAR_RANGE_REFUSAL = "Indiquez la période du calendrier : from et to, au format AAAA-MM-JJ.";

    /** Période du calendrier : du premier au dernier jour, inclus, en jours de Paris. */
    record CalendarRange(LocalDate from, LocalDate to) {
        /** Début du premier jour, à Paris. */
        OffsetDateTime start() {
            return from.atStartOfDay(ZONE).toOffsetDateTime();
        }

        /** Début du lendemain du dernier jour, à Paris (borne exclue). */
        OffsetDateTime end() {
            return to.plusDays(1).atStartOfDay(ZONE).toOffsetDateTime();
        }

        boolean contains(OffsetDateTime instant) {
            return !instant.isBefore(start()) && instant.isBefore(end());
        }
    }

    /** Période demandée (400 sinon) : deux jours AAAA-MM-JJ, le second pas avant le premier, 62 jours au plus. */
    static CalendarRange checkCalendarRange(String from, String to) {
        LocalDate first = calendarDay(from);
        LocalDate last = calendarDay(to);
        if (last.isBefore(first)) throw HttpError.badRequest("La fin de la période précède son début.");
        if (ChronoUnit.DAYS.between(first, last) + 1 > CALENDAR_MAX_DAYS) {
            throw HttpError.badRequest("Le calendrier se lit par périodes de 62 jours au plus.");
        }
        return new CalendarRange(first, last);
    }

    private static LocalDate calendarDay(String value) {
        if (value == null || !DATE.matcher(value).matches()) throw HttpError.badRequest(CALENDAR_RANGE_REFUSAL);
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException error) {
            throw HttpError.badRequest(CALENDAR_RANGE_REFUSAL);
        }
    }

    /**
     * Rencontres régulières d'une série en cours qui ne sont pas encore créées (elles le sont huit semaines à l'avance),
     * annoncées dans le calendrier : de next (prochain jour à créer) de 7, 14 ou 28 jours en 7, 14 ou 28 jours, débuts
     * dans la période et à venir, dix au plus. Rien pour une seule rencontre ou sans prochain jour.
     */
    static List<OffsetDateTime> projected(LocalDate next, LocalTime time, String frequency, CalendarRange range,
                                          OffsetDateTime now) {
        int step = frequency == null ? 0 : step(frequency);
        if (next == null || time == null || step == 0) return List.of();
        LocalDate day = next;
        if (day.isBefore(range.from())) {
            long gap = ChronoUnit.DAYS.between(day, range.from());
            day = day.plusDays((gap + step - 1) / step * step);
        }
        List<OffsetDateTime> starts = new java.util.ArrayList<>();
        for (; !day.isAfter(range.to()) && starts.size() < CALENDAR_MAX_PROJECTED; day = day.plusDays(step)) {
            OffsetDateTime start = at(day, time);
            if (start.isAfter(now)) starts.add(start);
        }
        return starts;
    }

    // --- Rappels --------------------------------------------------------------------------------------------------------

    /** Rappel de la veille : à partir de 18 h (Paris) la veille et jusqu'à une heure avant le début. */
    static boolean dayReminderDue(OffsetDateTime start, OffsetDateTime now) {
        LocalDate eve = start.atZoneSameInstant(ZONE).toLocalDate().minusDays(1);
        return !now.isBefore(at(eve, EVE)) && !now.isAfter(start.minus(DAY_REMINDER_LEAD));
    }

    /** Rappel « dans 15 minutes » : dans les 20 minutes avant le début. */
    static boolean soonReminderDue(OffsetDateTime start, OffsetDateTime now) {
        return now.isBefore(start) && !now.isBefore(start.minus(SOON));
    }

    // --- Élèves sans rencontre prévue (EVO-143) ---------------------------------------------------------------------------

    /**
     * Fin de la fenêtre des sept prochains jours : le même moment sept jours plus tard, à l'heure de Paris (un changement
     * d'heure ne décale pas une rencontre hebdomadaire hors de la fenêtre).
     */
    static OffsetDateTime planHorizon(OffsetDateTime now) {
        return now.atZoneSameInstant(ZONE).plusDays(PLAN_AHEAD_DAYS).toOffsetDateTime();
    }

    /**
     * Rencontre qui compte comme prévue pour le rappel au professeur : état planned (une rencontre annulée ou notée ne
     * compte pas), pas encore terminée (une rencontre en cours compte) et qui commence au plus tard dans sept jours.
     */
    static boolean plannedSoon(String status, OffsetDateTime start, int durationMinutes, OffsetDateTime now) {
        return PLANNED.equals(status) && start.plusMinutes(durationMinutes).isAfter(now) && !start.isAfter(planHorizon(now));
    }

    /** Rencontre lue pour le rappel : début, durée, état. */
    record Slot(OffsetDateTime startsAt, int durationMinutes, String status) {}

    /** L'élève n'a aucune rencontre prévue dans les sept prochains jours (rencontres de son professeur référent). */
    static boolean needsMeeting(List<Slot> meetings, OffsetDateTime now) {
        return meetings.stream().noneMatch(slot -> plannedSoon(slot.status(), slot.startsAt(), slot.durationMinutes(), now));
    }

    /**
     * Prochaine rencontre prévue au-delà des sept jours (série toutes les deux semaines, rencontre déplacée plus loin), ou
     * null.
     */
    static OffsetDateTime nextPlanned(List<Slot> meetings, OffsetDateTime now) {
        OffsetDateTime next = null;
        for (Slot slot : meetings) {
            if (!PLANNED.equals(slot.status()) || !slot.startsAt().isAfter(now)) continue;
            if (next == null || slot.startsAt().isBefore(next)) next = slot.startsAt();
        }
        return next;
    }

    /**
     * Où en sont les rencontres d'un élève sans rencontre prévue, vu de son professeur : none (aucune série en vigueur),
     * learner_proposal (proposition de l'élève à examiner), teacher_proposal (sa proposition attend l'élève), paused
     * (suspendues), active (série en cours sans rencontre dans les sept jours).
     */
    static String planState(String seriesStatus, String proposedBy) {
        if (seriesStatus == null || STOPPED.equals(seriesStatus)) return "none";
        if (Party.LEARNER.code.equals(proposedBy)) return "learner_proposal";
        if (Party.TEACHER.code.equals(proposedBy)) return "teacher_proposal";
        return PAUSED.equals(seriesStatus) ? "paused" : "active";
    }

    // --- Droits -----------------------------------------------------------------------------------------------------------

    /** L'autre partie d'une proposition l'accepte ; son auteur ne le peut pas. */
    static boolean canAccept(Party viewer, String proposedBy) {
        return viewer != null && proposedBy != null && !viewer.code.equals(proposedBy);
    }

    /** Une rencontre se déplace ou s'annule tant qu'elle est prévue et pas encore commencée. */
    static boolean changeable(String status, OffsetDateTime start, OffsetDateTime now) {
        return PLANNED.equals(status) && start.isAfter(now);
    }

    /** Le professeur note la présence dès le début de la rencontre (et la corrige ensuite). */
    static boolean reportable(OffsetDateTime start, OffsetDateTime now) {
        return !start.isAfter(now);
    }

    // --- Régularité ---------------------------------------------------------------------------------------------------

    /** Rencontre passée pour les chiffres : début et état. */
    record Past(OffsetDateTime startsAt, String status) {}

    /**
     * Chiffres des rencontres passées : tenues, élève absent, annulées, dernière tenue ; régularité sur les huit dernières
     * semaines (depuis la semaine de la première rencontre) : semaines avec au moins une rencontre tenue.
     */
    record Stats(int held, int absent, int cancelled, OffsetDateTime lastHeldAt, int weeks, int weeksWithMeeting) {}

    static Stats stats(List<Past> meetings, OffsetDateTime now) {
        int held = 0;
        int absent = 0;
        int cancelled = 0;
        OffsetDateTime last = null;
        OffsetDateTime first = null;
        LocalDate thisMonday = now.atZoneSameInstant(ZONE).toLocalDate().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDate windowStart = thisMonday.minusWeeks(REGULARITY_WEEKS - 1L);
        Set<LocalDate> weeksHeld = new HashSet<>();
        for (Past meeting : meetings) {
            if (meeting.startsAt().isAfter(now)) continue;
            if (first == null || meeting.startsAt().isBefore(first)) first = meeting.startsAt();
            switch (meeting.status()) {
                case HELD -> {
                    held++;
                    if (last == null || meeting.startsAt().isAfter(last)) last = meeting.startsAt();
                    LocalDate monday = meeting.startsAt().atZoneSameInstant(ZONE).toLocalDate()
                            .with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
                    if (!monday.isBefore(windowStart)) weeksHeld.add(monday);
                }
                case ABSENT -> absent++;
                case CANCELLED -> cancelled++;
                default -> { }
            }
        }
        int weeks = 0;
        if (first != null) {
            LocalDate firstMonday = first.atZoneSameInstant(ZONE).toLocalDate().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
            LocalDate from = firstMonday.isAfter(windowStart) ? firstMonday : windowStart;
            weeks = (int) ChronoUnit.WEEKS.between(from, thisMonday) + 1;
        }
        return new Stats(held, absent, cancelled, last, weeks, weeksHeld.size());
    }
}
