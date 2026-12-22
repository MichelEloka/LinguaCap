package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.NotificationFeed.Contacts;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Avis des rencontres en ligne prof-élève (EVO-137), catégorie « meeting » masquable dans les réglages, jamais à l'auteur
 * de l'action ({@code actorId}) ; ils partent aussi en notification push par la file commune des avis (EVO-078,
 * EVO-135). Destinataires : l'élève ({@code learnerId}) et son professeur ({@code teacherId}) de la série.
 * <ul>
 *   <li>{@code learning.meeting_proposed} : l'autre partie (meeting_proposed) ;</li>
 *   <li>{@code learning.meeting_series_accepted} : l'auteur de la proposition (meeting_accepted) ;</li>
 *   <li>{@code learning.meeting_series_paused|resumed|stopped|withdrawn} : l'autre partie ; une série arrêtée par un
 *   changement de professeur ou l'effacement d'un compte ne prévient personne (l'avis de l'accompagnement suffit) ;</li>
 *   <li>{@code learning.meeting_moved|cancelled} : l'autre partie ; {@code learning.meeting_reported} : l'élève ;
 *   {@code learning.meeting_link_changed} (lien ajouté) : l'élève ;</li>
 *   <li>{@code learning.meeting_reminder} : l'élève et le professeur, la veille (meeting_reminder_day) et 15 minutes
 *   avant (meeting_reminder_soon) ; rien si l'élève a changé de professeur depuis.</li>
 * </ul>
 * Liens : {@code /espace/rencontres} pour l'élève, la fiche de l'élève (onglet « Rencontres ») pour le professeur.
 * Aucun texte libre : ni motif, ni compte rendu, ni lien de visio (« Motif indiqué » renvoie à l'écran des rencontres).
 * <p>
 * EVO-143 : avis hebdomadaire au professeur dont des élèves n'ont aucune rencontre prévue dans les sept prochains jours
 * (meeting_week, voir {@link #weekOf} et {@link #weekly}), créé par le traitement ({@link LearningMeetings#weekly}).
 */
final class MeetingNotices {
    static final String PREFIX = "learning.meeting_";
    static final String CATEGORY = "meeting";
    static final String LEARNER_LINK = "/espace/rencontres";
    /** EVO-143 : avis du lundi au professeur (catégorie meeting, masquable comme les autres avis des rencontres). */
    static final String WEEKLY_KIND = "meeting_week";
    /** Moment de l'avis hebdomadaire : le lundi à partir de 9 h, heure de Paris. */
    static final DayOfWeek WEEKLY_DAY = DayOfWeek.MONDAY;
    static final LocalTime WEEKLY_FROM = LocalTime.of(9, 0);
    /** Agenda des rencontres du professeur. */
    static final String TEACHER_AGENDA = "/espace/rencontres";
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRENCH);
    private static final String[] WEEKDAYS = {"lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"};

    private MeetingNotices() {}

    static boolean handles(Event event) {
        return event.type().startsWith(PREFIX);
    }

    static String teacherLink(UUID learnerId) {
        return "/espace/eleves/" + learnerId + "?onglet=rencontres";
    }

    static List<Avis> avis(Event event, Contacts contacts, NotificationFeed.Lookup lookup) {
        JsonNode data = event.data();
        if (data == null) return List.of();
        UUID learner = uuid(data.path("learnerId"));
        if (learner == null) learner = event.learnerId();
        UUID teacher = uuid(data.path("teacherId"));
        if (learner == null || teacher == null) return List.of();
        UUID actor = NotificationFeed.actor(data);
        String learnerName = name(lookup, learner, "Votre élève");
        String teacherName = name(lookup, teacher, "Votre professeur");
        String when = moment(data.path("startsAt").asText(""));
        String motive = data.path("hasReason").asBoolean(false) ? " Motif indiqué dans vos rencontres." : "";
        List<Avis> avis = new ArrayList<>();
        switch (event.type()) {
            case "learning.meeting_proposed" -> {
                boolean change = data.path("change").asBoolean(false);
                String rhythm = rhythm(data).isEmpty() ? "" : rhythm(data) + " ";
                if ("teacher".equals(data.path("proposedBy").asText(""))) {
                    avis.add(toLearner(learner, "meeting_proposed", change ? teacherName + " propose de changer vos rencontres en visio"
                            : teacherName + " vous propose des rencontres en visio", rhythm + "Acceptez ou proposez un autre moment."));
                } else {
                    avis.add(toTeacher(teacher, learner, "meeting_proposed", change ? learnerName + " propose de changer vos rencontres"
                            : learnerName + " propose des rencontres en visio", rhythm + "Acceptez ou proposez un autre moment."));
                }
            }
            case "learning.meeting_series_accepted" -> {
                String body = rhythm(data) + ("teacher".equals(data.path("proposedBy").asText(""))
                        ? (data.path("hasLink").asBoolean(false) ? " Le lien de la visio est prêt." : " Ajoutez le lien de la visio.")
                        : "");
                if ("teacher".equals(data.path("proposedBy").asText(""))) {
                    avis.add(toTeacher(teacher, learner, "meeting_accepted", learnerName + " a accepté vos rencontres en visio", body));
                } else {
                    avis.add(toLearner(learner, "meeting_accepted", "Rencontres en visio confirmées",
                            rhythm(data) + (data.path("hasLink").asBoolean(false) ? " « Rejoindre la rencontre » ouvre la visio."
                                    : " Votre professeur ajoutera le lien de la visio.")));
                }
            }
            case "learning.meeting_series_paused" -> both(avis, learner, teacher, actor, "meeting_paused",
                    "Rencontres en visio suspendues", teacherName + " a suspendu vos rencontres." + motive,
                    learnerName + " a suspendu vos rencontres." + motive);
            case "learning.meeting_series_resumed" -> {
                String next = moment(data.path("nextAt").asText(""));
                String tail = next == null ? "" : " Prochaine rencontre : " + next + ".";
                both(avis, learner, teacher, actor, "meeting_resumed", "Rencontres en visio reprises",
                        teacherName + " a repris vos rencontres." + tail, learnerName + " a repris vos rencontres." + tail);
            }
            case "learning.meeting_series_stopped" -> {
                String cause = data.path("cause").asText("");
                if (!"learner".equals(cause) && !"teacher".equals(cause)) break;
                boolean declined = data.path("wasProposed").asBoolean(false);
                both(avis, learner, teacher, actor, "meeting_stopped",
                        declined ? "Proposition de rencontres déclinée" : "Rencontres en visio arrêtées",
                        teacherName + (declined ? " a décliné la proposition de rencontres." : " a arrêté vos rencontres.") + motive,
                        learnerName + (declined ? " a décliné la proposition de rencontres." : " a arrêté vos rencontres.") + motive);
            }
            case "learning.meeting_series_withdrawn" -> both(avis, learner, teacher, actor, "meeting_withdrawn",
                    "Proposition de rencontres retirée", teacherName + " a retiré sa proposition de rencontres.",
                    learnerName + " a retiré sa proposition de rencontres.");
            case "learning.meeting_moved" -> {
                String before = moment(data.path("previousStartsAt").asText(""));
                String what = " a déplacé la rencontre" + (when == null ? "" : " au " + when)
                        + (before == null ? "" : " (au lieu du " + before + ")") + "." + motive;
                both(avis, learner, teacher, actor, "meeting_moved", "Rencontre déplacée", teacherName + what, learnerName + what);
            }
            case "learning.meeting_cancelled" -> {
                String what = " a annulé la rencontre" + (when == null ? "" : " du " + when) + " : elle n’aura pas lieu." + motive;
                both(avis, learner, teacher, actor, "meeting_cancelled", "Rencontre annulée", teacherName + what, learnerName + what);
            }
            case "learning.meeting_reported" -> {
                if (!data.path("first").asBoolean(true) && !data.path("hasReport").asBoolean(false)) break;
                String of = when == null ? "" : " du " + when;
                String attendance = data.path("attendance").asText("");
                String title = switch (attendance) {
                    case "held" -> data.path("hasReport").asBoolean(false) ? "Compte rendu de votre rencontre" : "Rencontre notée";
                    case "absent" -> "Absence notée à votre rencontre";
                    default -> "Rencontre notée annulée";
                };
                String body = switch (attendance) {
                    case "held" -> data.path("hasReport").asBoolean(false) ? "Rencontre" + of + " : lisez le compte rendu de "
                            + lower(teacherName) + "." : "La rencontre" + of + " a eu lieu.";
                    case "absent" -> "Vous étiez absent à la rencontre" + of + ". Fixez un autre moment avec " + lower(teacherName) + ".";
                    default -> "La rencontre" + of + " est notée annulée.";
                };
                avis.add(toLearner(learner, "meeting_reported", title, body));
            }
            case "learning.meeting_link_changed" -> {
                if (!data.path("hasLink").asBoolean(false)) break;
                avis.add(toLearner(learner, "meeting_link", "Lien de la visio prêt",
                        "meeting".equals(data.path("scope").asText("")) && when != null
                                ? "Le lien de la rencontre du " + when + " est prêt : « Rejoindre la rencontre » l’ouvre."
                                : "Le lien de vos rencontres est prêt : « Rejoindre la rencontre » l’ouvre."));
            }
            case "learning.meeting_reminder" -> {
                // L'élève a changé de professeur depuis (équipe projetée d'Identités) : la rencontre n'a plus lieu.
                if (contacts.teacherId() != null && !contacts.teacherId().equals(teacher)) break;
                boolean soon = "soon".equals(data.path("reminder").asText(""));
                String time = time(data.path("startsAt").asText(""));
                String duration = data.path("durationMinutes").asInt(0) > 0 ? " · " + data.path("durationMinutes").asInt() + " min" : "";
                boolean link = data.path("hasLink").asBoolean(false);
                String kind = soon ? "meeting_reminder_soon" : "meeting_reminder_day";
                String title = soon ? "Votre rencontre commence dans 15 minutes"
                        : "Rencontre en visio demain" + (time == null ? "" : " à " + time);
                avis.add(toLearner(learner, kind, title, "Avec " + lower(teacherName) + (soon && time != null ? " à " + time : "")
                        + duration + ". " + (link ? "« Rejoindre la rencontre » ouvre la visio."
                        : "Le lien de la visio sera ajouté par votre professeur.")));
                avis.add(toTeacher(teacher, learner, kind, title, "Avec " + learnerName + (soon && time != null ? " à " + time : "")
                        + duration + ". " + (link ? "« Rejoindre la rencontre » ouvre la visio." : "Ajoutez le lien de la visio.")));
            }
            default -> { }
        }
        if (actor != null) avis.removeIf(item -> actor.equals(item.recipientId()));
        return avis;
    }

    // --- EVO-143 : élèves sans rencontre prévue, avis du lundi au professeur ------------------------------------------

    /**
     * Semaine de l'avis hebdomadaire due à ce moment : le lundi (heure de Paris) de la semaine en cours, à partir du lundi
     * 9 h et jusqu'au dimanche soir (rattrapage d'un passage manqué) ; null le lundi avant 9 h (l'avis de la semaine
     * précédente n'est plus envoyé, celui de la semaine part à 9 h).
     */
    static LocalDate weekOf(OffsetDateTime now) {
        ZonedDateTime paris = now.atZoneSameInstant(SchoolRules.ZONE);
        LocalDate monday = paris.toLocalDate().with(WEEKLY_DAY);
        return paris.isBefore(monday.atTime(WEEKLY_FROM).atZone(SchoolRules.ZONE)) ? null : monday;
    }

    /**
     * Identifiant de source de l'avis d'un professeur pour une semaine : le même à chaque passage (un avis au plus par
     * professeur et par semaine, même rejoué).
     */
    static UUID weeklySource(UUID teacher, LocalDate monday) {
        return UUID.nameUUIDFromBytes(("meeting-week:" + teacher + ":" + monday).getBytes(StandardCharsets.UTF_8));
    }

    /**
     * Avis hebdomadaire : « N élèves sans rencontre prévue cette semaine », lien vers l'agenda des rencontres ; aucun nom
     * d'élève (le texte part aussi en notification push), ton encourageant, jamais d'obligation. null sans élève concerné.
     */
    static Avis weekly(UUID teacher, int count) {
        if (teacher == null || count <= 0) return null;
        String title = count == 1 ? "1 élève sans rencontre prévue cette semaine"
                : count + " élèves sans rencontre prévue cette semaine";
        // Deux phrases entières (pas de morceau variable) : le dictionnaire anglais les traduit telles quelles.
        String body = count == 1
                ? "Une courte visio chaque semaine aide votre élève à garder le rythme. Recommandée, jamais obligatoire : programmez-la depuis vos rencontres."
                : "Une courte visio chaque semaine aide vos élèves à garder le rythme. Recommandée, jamais obligatoire : programmez-la depuis vos rencontres.";
        return new Avis(teacher, WEEKLY_KIND, title, body, TEACHER_AGENDA, null);
    }

    /** Avis à l'autre partie de l'auteur : l'élève si le professeur agit, le professeur sinon. */
    private static void both(List<Avis> avis, UUID learner, UUID teacher, UUID actor, String kind, String title,
                             String toLearnerBody, String toTeacherBody) {
        if (!learner.equals(actor)) avis.add(toLearner(learner, kind, title, toLearnerBody));
        if (!teacher.equals(actor)) avis.add(toTeacher(teacher, learner, kind, title, toTeacherBody));
    }

    private static Avis toLearner(UUID learner, String kind, String title, String body) {
        return new Avis(learner, kind, title, body, LEARNER_LINK, learner);
    }

    private static Avis toTeacher(UUID teacher, UUID learner, String kind, String title, String body) {
        return new Avis(teacher, kind, title, body, teacherLink(learner), learner);
    }

    /** « Chaque semaine le lundi à 18 h, 45 min ; première rencontre le mardi 5 janvier à 18 h. » */
    static String rhythm(JsonNode data) {
        String frequency = data.path("frequency").asText("");
        int weekday = data.path("weekday").asInt(0);
        String time = clock(data.path("time").asText(""));
        String day = weekday >= 1 && weekday <= 7 ? WEEKDAYS[weekday - 1] : null;
        String duration = data.path("durationMinutes").asInt(0) > 0 ? ", " + data.path("durationMinutes").asInt() + " min" : "";
        String regular = switch (frequency) {
            case "weekly" -> "Chaque semaine";
            case "biweekly" -> "Toutes les deux semaines";
            case "monthly" -> "Chaque mois";
            default -> null;
        };
        String first = moment(data.path("firstAt").asText(""));
        StringBuilder text = new StringBuilder();
        if (regular != null) {
            text.append(regular);
            if (day != null) text.append(" le ").append(day);
            if (time != null) text.append(" à ").append(time);
            text.append(duration);
            if (first != null) text.append(" ; première rencontre le ").append(first);
        } else if (first != null) {
            text.append("Rencontre le ").append(first).append(duration);
        } else {
            return "";
        }
        return text.append('.').toString();
    }

    /** « mardi 5 janvier à 18 h » (heure de Paris), ou null. */
    static String moment(String instant) {
        ZonedDateTime paris = paris(instant);
        if (paris == null) return null;
        return paris.format(DAY) + " à " + clock(paris.toLocalTime().toString());
    }

    /** « 18 h », « 18 h 30 » (heure de Paris), ou null. */
    static String time(String instant) {
        ZonedDateTime paris = paris(instant);
        return paris == null ? null : clock(paris.toLocalTime().toString());
    }

    /** « 18 h » ou « 18 h 30 » d'une heure « HH:MM », ou null. */
    static String clock(String value) {
        if (value == null || !value.matches("\\d{2}:\\d{2}(:\\d{2})?")) return null;
        int hour = Integer.parseInt(value.substring(0, 2));
        int minute = Integer.parseInt(value.substring(3, 5));
        return hour + " h" + (minute == 0 ? "" : " " + String.format(Locale.ROOT, "%02d", minute));
    }

    private static ZonedDateTime paris(String instant) {
        if (instant == null || instant.isBlank()) return null;
        try {
            return OffsetDateTime.parse(instant).atZoneSameInstant(SchoolRules.ZONE);
        } catch (DateTimeParseException error) {
            return null;
        }
    }

    private static String name(NotificationFeed.Lookup lookup, UUID id, String fallback) {
        String name = lookup.name(id);
        return name == null || name.isBlank() ? fallback : ExchangeRules.truncate(name.strip(), 60);
    }

    /** Première lettre en minuscule (« Votre professeur » → « votre professeur ») pour un nom générique seulement. */
    private static String lower(String text) {
        if (text.startsWith("Votre ") || text.startsWith("Une ") || text.startsWith("La ") || text.startsWith("Nouvelle ")) {
            return Character.toLowerCase(text.charAt(0)) + text.substring(1);
        }
        return text;
    }

    private static UUID uuid(JsonNode node) {
        if (node == null || !node.isTextual()) return null;
        try {
            return UUID.fromString(node.asText());
        } catch (IllegalArgumentException error) {
            return null;
        }
    }
}
