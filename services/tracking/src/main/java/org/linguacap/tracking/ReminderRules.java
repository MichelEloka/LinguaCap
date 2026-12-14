package org.linguacap.tracking;

import java.nio.charset.StandardCharsets;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.linguacap.tracking.NotificationFeed.Avis;

/**
 * Rappels automatiques (EVO-062) : avis de la catégorie « reminder » (masquable dans les réglages), composés ici sans
 * base ni appel. Heures de Paris :
 * <ul>
 *   <li>élève, de 8 h à 20 h (les séances sont dues à 20 h) : séance du jour ou séances en retard
 *   ({@code reminder_session}, un par jour) et bilan intermédiaire ou examen final dans les 3 jours
 *   ({@code reminder_milestone}, un par bilan et par date) ;</li>
 *   <li>élève, de 18 h à 21 h : cartes à réviser s'il n'a pas encore révisé ce jour-là ({@code reminder_cards}) ;</li>
 *   <li>personnel (professeur référent, correcteur désigné, administration), du lundi au vendredi de 8 h à 18 h : point
 *   du jour ({@code reminder_daily}) avec ce qui l'attend, rien s'il n'y a rien.</li>
 * </ul>
 */
final class ReminderRules {
    static final String CATEGORY = "reminder";
    static final LocalTime MORNING = LocalTime.of(8, 0);
    /** Heure limite des séances (CourseRules.DUE_TIME d'Apprentissage) : au-delà, le rappel du matin n'a plus de sens. */
    static final LocalTime SESSION_DUE = LocalTime.of(20, 0);
    static final LocalTime EVENING = LocalTime.of(18, 0);
    static final LocalTime NIGHT = LocalTime.of(21, 0);
    static final LocalTime STAFF_END = LocalTime.of(18, 0);
    static final int MILESTONE_DAYS = 3;
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRENCH);

    /** Ce que le point du jour du personnel compte, dans l'ordre d'affichage, avec le lien de chaque élément. */
    enum Todo {
        CORRECTIONS("/espace/corrections"),
        CONTRACTS("/espace/contrats"),
        TEACHER_REQUESTS("/espace/demandes"),
        SIGNUPS("/espace/utilisateurs?onglet=demandes"),
        DELETIONS("/espace/utilisateurs?onglet=suppressions"),
        ALERTS("/espace/alertes"),
        QUESTIONS("/espace/questions"),
        MESSAGES("/espace/messages");

        final String link;

        Todo(String link) {
            this.link = link;
        }
    }

    private ReminderRules() {
    }

    /** Rappels de séance et de bilan : de 8 h à 20 h. */
    static boolean sessionWindow(ZonedDateTime paris) {
        LocalTime time = paris.toLocalTime();
        return !time.isBefore(MORNING) && time.isBefore(SESSION_DUE);
    }

    /** Rappel des cartes : de 18 h à 21 h. */
    static boolean cardsWindow(ZonedDateTime paris) {
        LocalTime time = paris.toLocalTime();
        return !time.isBefore(EVENING) && time.isBefore(NIGHT);
    }

    /** Point du jour du personnel : du lundi au vendredi, de 8 h à 18 h. */
    static boolean staffWindow(ZonedDateTime paris) {
        DayOfWeek day = paris.getDayOfWeek();
        LocalTime time = paris.toLocalTime();
        return day != DayOfWeek.SATURDAY && day != DayOfWeek.SUNDAY && !time.isBefore(MORNING) && time.isBefore(STAFF_END);
    }

    /** Identifiant de source d'un rappel : un seul avis par destinataire pour la même clé (rejeu sans doublon). */
    static UUID source(String... parts) {
        return UUID.nameUUIDFromBytes(("reminder:" + String.join(":", parts)).getBytes(StandardCharsets.UTF_8));
    }

    /**
     * Séance du jour (encore à faire, due à 20 h) et séances en retard d'un élève ; null s'il n'y a ni l'une ni les
     * autres. Lien : la séance du jour, sinon la plus ancienne en retard.
     */
    static Avis session(UUID learner, int today, UUID todayId, int late, UUID firstLateId) {
        if (today > 0 && todayId != null) {
            String title = today > 1 ? today + " séances vous attendent aujourd’hui" : "Votre séance du jour vous attend";
            String body = (today > 1 ? "À faire avant 20 h." : "À faire avant 20 h : quelques minutes suffisent pour avancer.")
                    + (late > 0 ? " " + late + (late > 1 ? " séances en retard sont" : " séance en retard est")
                    + " aussi à rattraper." : "");
            return new Avis(learner, "reminder_session", title, body, "/espace/seance/" + todayId, learner);
        }
        if (late > 0 && firstLateId != null) {
            String title = late > 1 ? late + " séances à rattraper" : "Une séance à rattraper";
            String body = "Commencez par la plus ancienne : une séance aujourd’hui vous remet dans le rythme.";
            return new Avis(learner, "reminder_session", title, body, "/espace/seance/" + firstLateId, learner);
        }
        return null;
    }

    /** Bilan intermédiaire ou examen final dû dans les 3 jours (aujourd'hui compris) ; null au-delà ou déjà passé. */
    static Avis milestone(UUID learner, String milestone, LocalDate due, LocalDate today) {
        long days = ChronoUnit.DAYS.between(today, due);
        if (days < 0 || days > MILESTONE_DAYS) return null;
        boolean midterm = "midterm".equals(milestone);
        if (!midterm && !"final".equals(milestone)) return null;
        String what = midterm ? "Votre bilan intermédiaire" : "Votre examen final";
        String when = days == 0 ? "aujourd’hui" : days == 1 ? "demain" : "dans " + days + " jours";
        String body = "Prévu " + (days == 0 ? "aujourd’hui" : "le " + DAY.format(due)) + " avant 20 h. "
                + (midterm ? "Revoyez les points difficiles de vos dernières séances."
                : "Révisez vos cartes et refaites les exercices qui vous ont posé problème.");
        return new Avis(learner, "reminder_milestone", what + " " + when, body, "/espace/planning", learner);
    }

    /**
     * Cartes du soir : seulement si l'élève n'a rien révisé aujourd'hui et que des cartes l'attendent (à revoir ou
     * nouvelles) ; null sinon. streak : jours de suite avec une révision, jusqu'à hier.
     */
    static Avis cards(UUID learner, int due, int newAvailable, int reviewedToday, int streak) {
        if (reviewedToday > 0 || due < 0 || newAvailable < 0 || due + newAvailable == 0) return null;
        String title = due > 0 ? (due > 1 ? due + " cartes à revoir aujourd’hui" : "Une carte à revoir aujourd’hui")
                : "De nouvelles cartes vous attendent";
        String body = streak > 1 ? "Révisez avant minuit pour prolonger votre série de " + streak + " jours."
                : streak == 1 ? "Révisez avant minuit pour garder votre série."
                : "Cinq minutes de révision ce soir aident à retenir vos mots.";
        return new Avis(learner, "reminder_cards", title, body, "/espace/cartes", learner);
    }

    /**
     * Point du jour d'un membre du personnel : éléments non nuls dans l'ordre de {@link Todo} ; null s'il n'y a rien.
     * Lien : le premier élément.
     */
    static Avis daily(UUID recipient, Map<Todo, Integer> counts) {
        Map<Todo, Integer> present = new LinkedHashMap<>();
        for (Todo todo : Todo.values()) {
            int count = counts.getOrDefault(todo, 0);
            if (count > 0) present.put(todo, count);
        }
        if (present.isEmpty()) return null;
        List<String> parts = new ArrayList<>();
        int total = 0;
        for (Map.Entry<Todo, Integer> entry : present.entrySet()) {
            parts.add(phrase(entry.getKey(), entry.getValue()));
            total += entry.getValue();
        }
        String body = "Aujourd’hui : " + join(parts) + ".";
        String title = total > 1 ? "Votre point du jour : " + total + " éléments à traiter"
                : "Votre point du jour : un élément à traiter";
        return new Avis(recipient, "reminder_daily", title, body, present.keySet().iterator().next().link, null);
    }

    private static String phrase(Todo todo, int count) {
        boolean many = count > 1;
        return count + " " + switch (todo) {
            case CORRECTIONS -> many ? "corrections à faire" : "correction à faire";
            case CONTRACTS -> many ? "contrats à décider" : "contrat à décider";
            case TEACHER_REQUESTS -> many ? "demandes d’élèves à examiner" : "demande d’élève à examiner";
            case SIGNUPS -> many ? "inscriptions à examiner" : "inscription à examiner";
            case DELETIONS -> many ? "suppressions de compte en attente" : "suppression de compte en attente";
            case ALERTS -> many ? "élèves à relancer" : "élève à relancer";
            case QUESTIONS -> many ? "questions sur le cours" : "question sur le cours";
            case MESSAGES -> many ? "messages non lus" : "message non lu";
        };
    }

    private static String join(List<String> parts) {
        if (parts.size() == 1) return parts.get(0);
        return String.join(", ", parts.subList(0, parts.size() - 1)) + " et " + parts.get(parts.size() - 1);
    }
}
