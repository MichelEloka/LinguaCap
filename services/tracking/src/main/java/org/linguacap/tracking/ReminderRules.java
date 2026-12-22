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
import java.util.Set;
import java.util.UUID;
import org.linguacap.tracking.NotificationFeed.Avis;

/**
 * Rappels automatiques (EVO-062, complétés par EVO-064) : avis de la catégorie « reminder » (masquable dans les
 * réglages), composés ici sans base ni appel. Heures de Paris :
 * <ul>
 *   <li>élève, de 8 h à 20 h (les séances sont dues à 20 h) : séance du jour ou séances en retard
 *   ({@code reminder_session}, un par jour), bilan dans les 3 jours ({@code reminder_milestone}), relance après 3, 7,
 *   14 puis 30 jours sans activité du parcours ({@code reminder_inactive}, à la place du rappel de séance ce jour-là), accueil pas
 *   terminé 2 puis 7 jours après l'activation ({@code reminder_onboarding}), fin de pause le lendemain
 *   ({@code reminder_resume}), message de l'équipe non lu depuis 24 h ({@code reminder_message}), bilan de la semaine
 *   le lundi ({@code reminder_weekly}) ;</li>
 *   <li>élève, de 18 h à 21 h : cartes à réviser s'il n'a pas encore révisé ce jour-là ({@code reminder_cards}),
 *   proposition de contrat sans réponse depuis 2 puis 5 jours ({@code reminder_contract}) ;</li>
 *   <li>personnel (professeur référent, correcteur désigné, administration), du lundi au vendredi de 8 h à 18 h : point
 *   du jour ({@code reminder_daily}), rien s'il n'y a rien ; professeur, le lundi : fiche absente de l'annuaire pour
 *   une raison qu'il peut corriger ({@code reminder_directory}) ;</li>
 *   <li>professeur référent, à toute heure : un élève passe en alerte ({@code reminder_alert}).</li>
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
    /** Jours sans activité du parcours qui déclenchent une relance ; au-delà du dernier, plus rien. */
    static final List<Integer> INACTIVE_DAYS = List.of(3, 7, 14, 30);
    /** À partir de ce nombre de jours sans activité, plus de rappel de séances en retard : les relances prennent le relais. */
    static final int QUIET_LATE_AFTER = 7;
    /** Jours après l'activation pour rappeler un accueil pas terminé ; au-delà de 30 jours, plus rien. */
    static final List<Integer> ONBOARDING_DAYS = List.of(2, 7);
    static final int ONBOARDING_MAX_DAYS = 30;
    /** Jours d'attente d'une proposition de contrat qui déclenchent un rappel. */
    static final List<Integer> CONTRACT_DAYS = List.of(2, 5);
    /** Raisons d'absence de l'annuaire que le professeur corrige lui-même, et celles qui ne justifient aucun rappel. */
    static final List<String> DIRECTORY_FIXABLE = List.of("not_onboarded", "no_language", "short_bio");
    static final Set<String> DIRECTORY_TOLERATED = Set.of("not_onboarded", "no_language", "short_bio", "too_many_requests");
    static final int MIN_BIO = 80;
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.FRENCH);

    /** Ce que le point du jour du personnel compte, dans l'ordre d'affichage, avec le lien de chaque élément. */
    enum Todo {
        CORRECTIONS("/espace/corrections"),
        CONTRACTS("/espace/contrats"),
        TEACHER_REQUESTS("/espace/demandes"),
        SIGNUPS("/espace/utilisateurs?onglet=demandes"),
        DELETIONS("/espace/utilisateurs?onglet=suppressions"),
        REPORTS("/espace/signalements"),
        TESTS("/espace/tests?onglet=retours"),
        /** Avis et notes (EVO-091) : avis à traiter dans la boîte de réception de l'administration. */
        FEEDBACK("/espace/avis?onglet=boite"),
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

    /** Rappels de séance, de bilan et relances de l'élève : de 8 h à 20 h. */
    static boolean sessionWindow(ZonedDateTime paris) {
        LocalTime time = paris.toLocalTime();
        return !time.isBefore(MORNING) && time.isBefore(SESSION_DUE);
    }

    /** Rappel des cartes et des contrats : de 18 h à 21 h. */
    static boolean cardsWindow(ZonedDateTime paris) {
        LocalTime time = paris.toLocalTime();
        return !time.isBefore(EVENING) && time.isBefore(NIGHT);
    }

    /**
     * Rappel des cartes réglé par l'élève (EVO-124) : heure de Paris de 7 h à 21 h (18 h par défaut), désactivable ;
     * l'avis part dans la plage [heure, heure + 3). La passe du soir tourne donc de 7 h à minuit.
     */
    static final int DEFAULT_CARDS_HOUR = 18;
    static final LocalTime FIRST_CARDS_HOUR = LocalTime.of(7, 0);

    static boolean eveningPass(ZonedDateTime paris) {
        return !paris.toLocalTime().isBefore(FIRST_CARDS_HOUR);
    }

    /** Rappel des cartes dû à cette heure pour cet élève : activé et dans [heure, heure + 3). */
    static boolean cardsWindow(ZonedDateTime paris, boolean enabled, int hour) {
        int now = paris.getHour();
        return enabled && now >= hour && now < Math.min(24, hour + 3);
    }

    /**
     * Heure où revérifier l'élève aujourd'hui (rappel des cartes à son heure, contrats et série à 18 h), ou null quand
     * tout est décidé pour la journée.
     */
    static Integer nextCheck(ZonedDateTime paris, boolean enabled, int hour) {
        int now = paris.getHour();
        Integer next = null;
        if (enabled && now < hour) next = hour;
        if (now < EVENING.getHour()) next = next == null ? EVENING.getHour() : Math.min(next, EVENING.getHour());
        return next;
    }

    /** Genre de la vérification « en attente jusqu'à telle heure » : cards_wait_ suivi d'une lettre (a = 0 h). */
    static String waitKind(int hour) {
        return "cards_wait_" + (char) ('a' + Math.max(0, Math.min(23, hour)));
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

    /** Plus grand palier atteint (jours écoulés), ou 0 avant le premier. */
    static int step(long days, List<Integer> steps) {
        int reached = 0;
        for (int value : steps) if (days >= value) reached = value;
        return reached;
    }

    // --- Élève, le matin -----------------------------------------------------------------------------------------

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
     * Relance après {@code step} jours sans activité du parcours (3, 7, 14 ou 30 ; les cartes ne comptent pas) ; lien :
     * la prochaine séance à faire, sinon le planning. null pour un autre palier.
     */
    static Avis inactive(UUID learner, int step, UUID nextSessionId) {
        String link = nextSessionId == null ? "/espace/planning" : "/espace/seance/" + nextSessionId;
        return switch (step) {
            case 3 -> new Avis(learner, "reminder_inactive", "Trois jours sans avancer dans votre parcours",
                    "Une séance courte aujourd’hui suffit pour garder le rythme.", link, learner);
            case 7 -> new Avis(learner, "reminder_inactive", "Une semaine sans avancer dans votre parcours",
                    "Votre progression vous attend : reprenez avec une séance, ou écrivez à votre professeur si quelque"
                            + " chose vous bloque.", link, learner);
            case 14 -> new Avis(learner, "reminder_inactive", "Deux semaines sans avancer dans votre parcours",
                    "Dix minutes suffisent pour reprendre le fil. Besoin de souffler ? Mettez votre parcours en pause"
                            + " depuis votre planning.", link, learner);
            case 30 -> new Avis(learner, "reminder_inactive", "Un mois sans avancer dans votre parcours",
                    "Votre parcours vous attend toujours : reprenez quand vous voulez, à votre rythme.", link, learner);
            default -> null;
        };
    }

    /** Accueil pas terminé ({@code planning} : objectif choisi, planning encore à valider) ; lien : l'accueil. */
    static Avis onboarding(UUID learner, boolean planning) {
        String body = planning ? "Il ne reste qu’à valider vos jours et votre planning : vos séances démarrent ensuite."
                : "Encore quelques étapes (niveau, objectif, jours d’étude) et votre parcours démarre.";
        return new Avis(learner, "reminder_onboarding", "Terminez votre accueil", body, "/espace/accueil", learner);
    }

    /** Fin de pause le lendemain. */
    static Avis resume(UUID learner, LocalDate resumeDate) {
        return new Avis(learner, "reminder_resume", "Vos séances reprennent demain",
                "Fin de votre pause le " + DAY.format(resumeDate) + " : votre planning repart, la première séance vous"
                        + " attendra dans « Aujourd’hui ».", "/espace/planning", learner);
    }

    /** Message de l'équipe non lu depuis plus de 24 h ({@code author} : nom affiché, ou null). */
    static Avis message(UUID learner, String channel, String author) {
        String who = "team".equals(channel) ? "l’équipe LinguaKarl"
                : author == null || author.isBlank() ? ("reviewer".equals(channel) ? "votre correcteur" : "votre professeur")
                : author;
        return new Avis(learner, "reminder_message", ExchangeRules.truncate("Message non lu " + ExchangeRules.of(who), 120),
                "Il vous attend depuis hier : lisez-le et répondez depuis vos messages.", "/espace/messages", learner);
    }

    /** Bilan de la semaine passée (lundi) : minutes de pratique, séances faites et séances prévues cette semaine. */
    static Avis weekly(UUID learner, long minutes, int done, int planned) {
        String last = minutes == 0 && done == 0 ? "Pas de pratique la semaine dernière."
                : "La semaine dernière : " + minutes + " min de pratique et " + done
                + (done > 1 ? " séances faites." : " séance faite.");
        String next = planned == 0 ? " Aucune séance prévue cette semaine : profitez-en pour réviser vos cartes."
                : " Cette semaine : " + planned + (planned > 1 ? " séances prévues." : " séance prévue.");
        String title = minutes == 0 && done == 0 ? "Votre semaine : on repart ?" : "Votre semaine : " + minutes + " min, "
                + done + (done > 1 ? " séances" : " séance");
        return new Avis(learner, "reminder_weekly", title, last + next, "/espace/planning", learner);
    }

    // --- Élève, le soir ------------------------------------------------------------------------------------------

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

    /** Proposition de contrat de l'équipe qui attend la réponse de l'élève depuis {@code days} jours. */
    static Avis contract(UUID learner, int awaiting, long days) {
        String title = awaiting > 1 ? awaiting + " propositions de contrat attendent votre réponse"
                : "Votre contrat attend votre réponse";
        return new Avis(learner, "reminder_contract", title, "Proposée il y a " + days + " jours : acceptez-la ou"
                + " expliquez ce qui ne vous convient pas, votre planning en dépend.", "/espace/contrat", learner);
    }

    /** Série en jeu à partir de 3 jours prévus tenus d'affilée (EVO-066). */
    static final int STREAK_AT_STAKE = 3;

    /**
     * Série de jours prévus tenus en jeu (EVO-066), le soir : la séance du jour n'est pas encore faite ({@code today}
     * « pending ») et la série compte au moins {@link #STREAK_AT_STAKE} jours ; null sinon.
     */
    static Avis streak(UUID learner, int days, String today) {
        if (days < STREAK_AT_STAKE || !"pending".equals(today)) return null;
        return new Avis(learner, "reminder_streak", "Votre série de " + days + " jours est en jeu",
                "Terminez la séance du jour avant minuit pour la prolonger.", "/espace", learner);
    }

    // --- Personnel -----------------------------------------------------------------------------------------------

    /**
     * Point du jour d'un membre du personnel : éléments non nuls dans l'ordre de {@link Todo} ; null s'il n'y a rien.
     * {@code overdue} : parmi eux, ceux qui attendent depuis longtemps (demandes de suivi : 5 jours ; inscriptions :
     * 14 jours). Lien : le premier élément.
     */
    static Avis daily(UUID recipient, Map<Todo, Integer> counts, Map<Todo, Integer> overdue) {
        Map<Todo, Integer> present = new LinkedHashMap<>();
        for (Todo todo : Todo.values()) {
            int count = counts.getOrDefault(todo, 0);
            if (count > 0) present.put(todo, count);
        }
        if (present.isEmpty()) return null;
        List<String> parts = new ArrayList<>();
        int total = 0;
        for (Map.Entry<Todo, Integer> entry : present.entrySet()) {
            int late = Math.min(overdue.getOrDefault(entry.getKey(), 0), entry.getValue());
            parts.add(phrase(entry.getKey(), entry.getValue()) + (late > 0 ? " (dont " + late + " en retard)" : ""));
            total += entry.getValue();
        }
        String body = ExchangeRules.truncate("Aujourd’hui : " + join(parts) + ".", 300);
        String title = total > 1 ? "Votre point du jour : " + total + " éléments à traiter"
                : "Votre point du jour : un élément à traiter";
        return new Avis(recipient, "reminder_daily", title, body, present.keySet().iterator().next().link, null);
    }

    static Avis daily(UUID recipient, Map<Todo, Integer> counts) {
        return daily(recipient, counts, Map.of());
    }

    /** Un élève du professeur passe en alerte ({@code reason} : raisons du Suivi, en minuscules, séparées par « ; »). */
    static Avis alert(UUID teacher, UUID learner, String learnerName, String reason) {
        String who = learnerName == null || learnerName.isBlank() ? "Un de vos élèves" : learnerName;
        String why = reason == null || reason.isBlank() ? "Son rythme décroche."
                : Character.toUpperCase(reason.charAt(0)) + reason.substring(1) + ".";
        return new Avis(teacher, "reminder_alert", ExchangeRules.truncate(who + " a besoin d’une relance", 120),
                ExchangeRules.truncate(why + " Un message d’encouragement peut l’aider à reprendre.", 300),
                "/espace/eleves/" + learner, learner);
    }

    /**
     * Fiche du professeur absente de l'annuaire pour une raison qu'il corrige lui-même (présentation trop courte, aucune
     * langue, accueil pas terminé) ; null s'il est listé, ou absent pour une autre raison (choix de ne plus accueillir,
     * capacité atteinte, masquage, compte inactif ou en suppression).
     */
    static Avis directory(UUID teacher, List<String> reasons) {
        if (reasons == null || reasons.isEmpty() || !DIRECTORY_TOLERATED.containsAll(reasons)) return null;
        String fix = DIRECTORY_FIXABLE.stream().filter(reasons::contains).findFirst().orElse(null);
        if (fix == null) return null;
        String body = switch (fix) {
            case "not_onboarded" -> "Terminez votre questionnaire d’accueil : les élèves autonomes pourront ensuite vous"
                    + " trouver et vous demander un suivi.";
            case "no_language" -> "Choisissez au moins une langue enseignée dans « Mon profil » pour que les élèves"
                    + " autonomes vous trouvent.";
            default -> "Ajoutez une présentation d’au moins " + MIN_BIO + " caractères dans « Mon profil » : votre"
                    + " parcours, votre façon d’enseigner.";
        };
        return new Avis(teacher, "reminder_directory", "Votre fiche n’apparaît pas dans l’annuaire", body,
                "not_onboarded".equals(fix) ? "/espace" : "/espace/profil", null);
    }

    private static String phrase(Todo todo, int count) {
        boolean many = count > 1;
        return count + " " + switch (todo) {
            case CORRECTIONS -> many ? "corrections à faire" : "correction à faire";
            case CONTRACTS -> many ? "contrats à décider" : "contrat à décider";
            case TEACHER_REQUESTS -> many ? "demandes d’élèves à examiner" : "demande d’élève à examiner";
            case SIGNUPS -> many ? "inscriptions à examiner" : "inscription à examiner";
            case DELETIONS -> many ? "suppressions de compte en attente" : "suppression de compte en attente";
            case REPORTS -> many ? "signalements à traiter" : "signalement à traiter";
            case TESTS -> many ? "retours de testeurs à lire" : "retour de testeur à lire";
            case FEEDBACK -> "avis à traiter";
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
