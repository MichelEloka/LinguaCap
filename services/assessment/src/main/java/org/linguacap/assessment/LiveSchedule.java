package org.linguacap.assessment;

import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

/**
 * Calendrier des quiz « LinguaKlar » automatiques (EVO-140), heures de Paris (changements d'heure compris) : lundi,
 * mercredi et vendredi à 19 h, un quiz par niveau dont un cours est publié.
 * <ul>
 *   <li>Le quiz est créé, sa salle ouverte et les élèves du niveau invités 15 minutes avant ({@link #OPEN_BEFORE}) : par
 *   le traitement de 15 minutes de Suivi (passage de 18 h 45 au plus tard), ou par la première lecture de la page des
 *   quiz LinguaKlar d'un élève du niveau.</li>
 *   <li>Passage manqué : le créneau est rattrapé jusqu'à 19 h 20 ({@link #LATE_LIMIT}) ; un quiz créé après 18 h 57
 *   commence 3 minutes après sa création ({@link #MIN_NOTICE}) pour laisser aux invités le temps d'arriver.</li>
 * </ul>
 */
final class LiveSchedule {
    static final ZoneId ZONE = ZoneId.of("Europe/Paris");
    static final Set<DayOfWeek> DAYS = EnumSet.of(DayOfWeek.MONDAY, DayOfWeek.WEDNESDAY, DayOfWeek.FRIDAY);
    static final LocalTime TIME = LocalTime.of(19, 0);
    static final Duration OPEN_BEFORE = Duration.ofMinutes(15);
    static final Duration LATE_LIMIT = Duration.ofMinutes(20);
    static final Duration MIN_NOTICE = Duration.ofMinutes(3);
    /** Quiz du calendrier : 10 questions de 20 secondes. */
    static final int QUESTIONS = 10;
    static final int SECONDS = 20;
    /** Quiz programmé par l'administration : début au plus tôt dans 2 minutes, au plus tard dans 60 jours. */
    static final Duration ADMIN_MIN_NOTICE = Duration.ofMinutes(2);
    static final Duration ADMIN_HORIZON = Duration.ofDays(60);
    static final List<String> DAY_NAMES = List.of("monday", "wednesday", "friday");

    private LiveSchedule() {}

    /** Créneau (19 h, heure de Paris) de ce jour, en heure UTC ; null si ce n'est pas un jour de quiz. */
    static OffsetDateTime slotOn(LocalDate day) {
        if (!DAYS.contains(day.getDayOfWeek())) return null;
        return ZonedDateTime.of(day, TIME, ZONE).toOffsetDateTime().withOffsetSameInstant(ZoneOffset.UTC);
    }

    /** Créneau à créer à cet instant (de 18 h 45 à 19 h 20 un jour de quiz), ou null. */
    static OffsetDateTime dueSlot(OffsetDateTime now) {
        OffsetDateTime slot = slotOn(now.atZoneSameInstant(ZONE).toLocalDate());
        if (slot == null) return null;
        return !now.isBefore(slot.minus(OPEN_BEFORE)) && now.isBefore(slot.plus(LATE_LIMIT)) ? slot : null;
    }

    /** Début réel d'un quiz du créneau créé à cet instant : 19 h, ou 3 minutes après la création si elle est tardive. */
    static OffsetDateTime startFor(OffsetDateTime slot, OffsetDateTime now) {
        OffsetDateTime earliest = now.plus(MIN_NOTICE);
        return earliest.isAfter(slot) ? earliest.withNano(0) : slot;
    }

    /** Prochain créneau dont le quiz n'a pas encore pu être rattrapé à cet instant (créneau en cours compris). */
    static OffsetDateTime nextSlot(OffsetDateTime now) {
        LocalDate day = now.atZoneSameInstant(ZONE).toLocalDate();
        for (int offset = 0; offset < 8; offset++) {
            OffsetDateTime slot = slotOn(day.plusDays(offset));
            if (slot != null && now.isBefore(slot.plus(LATE_LIMIT))) return slot;
        }
        throw new IllegalStateException("Aucun créneau dans la semaine");
    }

    /** Salle ouverte et invitations : à partir de 15 minutes avant le début. */
    static boolean announceDue(OffsetDateTime startsAt, OffsetDateTime now) {
        return startsAt != null && !now.isBefore(startsAt.minus(OPEN_BEFORE));
    }

    /** Heure d'ouverture de la salle d'un quiz qui commence à startsAt. */
    static OffsetDateTime opensAt(OffsetDateTime startsAt) {
        return startsAt.minus(OPEN_BEFORE);
    }

    /** Début choisi par l'administration : entre 2 minutes et 60 jours à partir de maintenant, sinon 400. */
    static OffsetDateTime adminStart(OffsetDateTime requested, OffsetDateTime now) {
        if (requested == null) throw org.linguacap.common.HttpError.badRequest("Indiquez la date et l’heure du quiz.");
        if (requested.isBefore(now.plus(ADMIN_MIN_NOTICE))) {
            throw org.linguacap.common.HttpError.badRequest("Choisissez un début dans 2 minutes au moins.");
        }
        if (requested.isAfter(now.plus(ADMIN_HORIZON))) {
            throw org.linguacap.common.HttpError.badRequest("Choisissez un début dans les 60 prochains jours.");
        }
        return requested.withOffsetSameInstant(ZoneOffset.UTC).withNano(0);
    }

    /** Titre d'un quiz du calendrier, « Quiz LinguaKlar · A2 » (la date s'affiche à part, dans la langue de l'élève). */
    static String title(String levelCode) {
        return "Quiz LinguaKlar · " + levelCode;
    }
}
