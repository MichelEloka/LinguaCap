package org.linguacap.learning;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.learning.Planner.Day;

/**
 * Règles des modifications d'une séance par le professeur (EVO-014), sans accès à la base : exceptions de jour et
 * déplacement d'une séance (rejoués dans l'ordre de création), retraits, nouveaux ordres et notes. Les modifications
 * sont des entrées du planificateur : elles survivent à chaque replanification.
 */
final class AdjustmentRules {
    /** Genres d'une demande (POST /learning/paths/{pathId}/adjustments) ; move_session crée deux exceptions « day ». */
    static final Set<String> REQUEST_KINDS = Set.of("day", "move_session", "skip", "order", "note");
    static final int MAX_NOTE = 500;
    /** Activités retirées au plus par niveau. */
    static final int MAX_SKIPS_PER_LEVEL = 20;
    /** Modifications au plus par parcours et par jour (un déplacement compte pour une). */
    static final int MAX_PER_DAY = 50;
    /** Séances au plus et minutes de travail au plus dans une journée (règle des disponibilités). */
    static final int MAX_DAY_SESSIONS = 6;
    static final int MAX_DAY_MINUTES = 720;
    /** Exceptions de jour passées : ignorées par le calcul, purgées après ce délai. */
    static final int PURGE_DAYS = 90;
    private static final String SLUG = "[a-z0-9]+(-[a-z0-9]+)*";

    private AdjustmentRules() {}

    /**
     * Exception d'un jour active, dans l'ordre de création. delta null : valeur posée directement (sessions et minutes
     * absolues) ; delta -1 ou +1 : moitié d'un déplacement de séance (le jour quitté perd un créneau, le jour choisi en
     * gagne un de {@code minutes}).
     */
    record DayRow(UUID id, LocalDate day, int sessions, Integer minutes, Integer delta, UUID groupId,
                  OffsetDateTime createdAt) {}

    /** Valeur d'un jour : nombre de séances et durée de chacune (null sans séance). */
    record DayValue(int sessions, Integer minutes) {
        Day toDay(LocalDate date) {
            return new Day(date.getDayOfWeek().getValue(), sessions, minutes == null ? 10 : minutes);
        }
    }

    /** Les deux moitiés d'un déplacement : valeurs du jour quitté et du jour choisi juste après le déplacement. */
    record Move(DayValue from, DayValue to, int slotMinutes) {}

    /** Valeur d'une date d'après les jours de la semaine seuls. */
    static DayValue weekly(LocalDate date, List<Day> availability) {
        for (Day day : availability) {
            if (day.weekday() == date.getDayOfWeek().getValue()) return new DayValue(day.sessions(), day.minutes());
        }
        return new DayValue(0, null);
    }

    /** Applique une ligne à la valeur courante d'un jour. */
    static DayValue apply(DayValue current, DayRow row) {
        if (row.delta() == null) return new DayValue(row.sessions(), row.sessions() == 0 ? null : row.minutes());
        if (row.delta() < 0) {
            int sessions = Math.max(0, current.sessions() - 1);
            return new DayValue(sessions, sessions == 0 ? null : current.minutes());
        }
        int minutes = current.sessions() == 0 || current.minutes() == null ? row.minutes()
                : Math.max(current.minutes(), row.minutes());
        return new DayValue(Math.min(MAX_DAY_SESSIONS, current.sessions() + 1), minutes);
    }

    /** Valeur effective d'une date : les jours de la semaine, puis les lignes actives de cette date rejouées. */
    static DayValue effective(LocalDate date, List<DayRow> active, List<Day> availability) {
        DayValue value = weekly(date, availability);
        for (DayRow row : ordered(active)) if (row.day().equals(date)) value = apply(value, row);
        return value;
    }

    /**
     * Exceptions à donner au planificateur : pour chaque date (à partir de {@code from}) qui porte une ligne active,
     * ses créneaux après rejeu. Une date passée est ignorée.
     */
    static Map<LocalDate, Day> exceptions(List<DayRow> active, List<Day> availability, LocalDate from) {
        Map<LocalDate, DayValue> values = new TreeMap<>();
        for (DayRow row : ordered(active)) {
            if (from != null && row.day().isBefore(from)) continue;
            DayValue current = values.containsKey(row.day()) ? values.get(row.day()) : weekly(row.day(), availability);
            values.put(row.day(), apply(current, row));
        }
        Map<LocalDate, Day> exceptions = new TreeMap<>();
        values.forEach((date, value) -> exceptions.put(date, value.toDay(date)));
        return exceptions;
    }

    /** Valeur de chaque ligne juste après elle (affichage d'une modification, à jour après une annulation). */
    static Map<UUID, DayValue> resulting(List<DayRow> active, List<Day> availability) {
        Map<UUID, DayValue> result = new HashMap<>();
        Map<LocalDate, DayValue> values = new HashMap<>();
        for (DayRow row : ordered(active)) {
            DayValue current = values.containsKey(row.day()) ? values.get(row.day()) : weekly(row.day(), availability);
            DayValue next = apply(current, row);
            values.put(row.day(), next);
            result.put(row.id(), next);
        }
        return result;
    }

    private static List<DayRow> ordered(List<DayRow> rows) {
        List<DayRow> ordered = new ArrayList<>(rows);
        ordered.sort(Comparator.comparing(DayRow::createdAt).thenComparing(row -> row.id().toString()));
        return ordered;
    }

    /** Date d'une exception ou d'un déplacement : entre demain et la date cible du parcours. */
    static void checkDate(LocalDate date, LocalDate today, LocalDate target) {
        if (date == null) throw HttpError.badRequest("Indiquez la date au format AAAA-MM-JJ.");
        if (!date.isAfter(today) || date.isAfter(target)) {
            throw HttpError.badRequest("Choisissez un jour entre demain et la date cible du parcours (" + target + ").");
        }
    }

    /** Exception posée directement : 0 à 6 séances de 10 à 240 minutes, 720 minutes au plus dans la journée. */
    static DayValue checkDay(Integer sessions, Integer minutes) {
        if (sessions == null || sessions < 0 || sessions > MAX_DAY_SESSIONS) {
            throw HttpError.badRequest("Indiquez de 0 à 6 séances pour ce jour.");
        }
        if (sessions == 0) return new DayValue(0, null);
        if (minutes == null || minutes < 10 || minutes > 240) {
            throw HttpError.badRequest("Une séance dure de 10 à 240 minutes.");
        }
        if (sessions * minutes > MAX_DAY_MINUTES) {
            throw HttpError.badRequest("Une journée compte 12 heures de travail au plus.");
        }
        return new DayValue(sessions, minutes);
    }

    /**
     * Déplacement d'une séance d'un jour à l'autre (Q5 : on déplace le créneau, l'ordre des contenus est conservé).
     * Le jour quitté doit avoir encore un créneau ; le jour choisi en gagne un de la même durée (si ce jour a déjà des
     * séances d'une autre durée, toutes prennent la plus longue des deux), sans dépasser 6 séances ni 12 heures.
     */
    static Move move(LocalDate fromDate, LocalDate toDate, DayValue from, DayValue to) {
        if (fromDate.equals(toDate)) throw HttpError.badRequest("Choisissez un autre jour que celui de la séance.");
        if (from.sessions() < 1 || from.minutes() == null) {
            throw HttpError.conflict("Cette séance est déjà déplacée : validez ou annulez la proposition en attente.");
        }
        int slot = from.minutes();
        int minutes = to.sessions() == 0 || to.minutes() == null ? slot : Math.max(slot, to.minutes());
        int sessions = to.sessions() + 1;
        if (sessions > MAX_DAY_SESSIONS || sessions * minutes > MAX_DAY_MINUTES) {
            throw HttpError.conflict("Ce jour est déjà complet : choisissez un autre jour.");
        }
        int left = from.sessions() - 1;
        return new Move(new DayValue(left, left == 0 ? null : from.minutes()), new DayValue(sessions, minutes), slot);
    }

    /** Note pour l'élève : 1 à 500 caractères, espaces de bord retirés. */
    static String checkNote(String note) {
        String text = note == null ? "" : note.strip();
        if (text.isEmpty()) throw HttpError.badRequest("Écrivez la note pour l’élève.");
        if (text.length() > MAX_NOTE) throw HttpError.badRequest("La note tient en 500 caractères au plus.");
        return text;
    }

    /** Identifiant d'activité ou de module : forme des identifiants du catalogue, 120 caractères au plus. */
    static boolean slug(String value) {
        return value != null && value.length() <= 120 && value.matches(SLUG);
    }

    /** Le bilan intermédiaire et l'examen blanc ne se retirent ni ne se déplacent. */
    static boolean milestone(String activityId) {
        return Planner.MIDTERM.equals(activityId) || Planner.FINAL.equals(activityId);
    }

    /**
     * Nouvel ordre : refus si la liste obtenue rompt un ordre de prérequis qui tenait avant (une activité passerait
     * avant un module prérequis non acquis). Renvoie le message de refus, ou null.
     */
    static String orderRefusal(Set<String> before, Set<String> after, Map<String, String> moduleTitles) {
        for (String pair : after) {
            if (before.contains(pair)) continue;
            String[] modules = pair.split("<", 2);
            return "« " + moduleTitles.getOrDefault(modules[0], modules[0]) + " » s’appuie sur « "
                    + moduleTitles.getOrDefault(modules[1], modules[1])
                    + " », qui n’est pas encore acquis : il doit rester avant.";
        }
        return null;
    }
}
