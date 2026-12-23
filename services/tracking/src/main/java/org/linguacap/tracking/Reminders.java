package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Array;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.jboss.logging.Logger;
import org.linguacap.common.RequestLog;
import org.linguacap.tracking.NotificationFeed.Avis;
import org.linguacap.tracking.ReminderRules.Todo;

/**
 * Rappels automatiques (EVO-062, complétés par EVO-064), lancés par le traitement périodique ({@code jobs/sync}, toutes
 * les 15 minutes) après l'import des avis. Les textes et les heures sont dans {@link ReminderRules} ; ici, les
 * destinataires et les comptes.
 *
 * <ul>
 *   <li><b>Lus dans le Suivi</b>, sans appel : séances, bilans, relances d'inactivité, accueil pas terminé, fin de pause,
 *   message non lu, bilan du lundi, alertes ; l'identifiant de source (destinataire et jour, palier ou objet) suffit à
 *   n'envoyer qu'une fois.</li>
 *   <li><b>Demandés aux autres services</b> pour le compte du destinataire : soir de l'élève (cartes et contrats, chez
 *   Apprentissage), point du jour du personnel (Apprentissage, Évaluations, Identités), fiche d'annuaire du professeur
 *   (Identités, le lundi). Chaque vérification réussie est retenue dans {@code tracking.reminder_checks} (une par
 *   destinataire, genre et jour, même sans rien à rappeler) ; 25 destinataires à la fois, 4 lots au plus par passage.
 *   Une source injoignable : nouvel essai au passage suivant (point du jour : jusqu'à 10 h, puis envoi avec les autres
 *   comptes).</li>
 * </ul>
 * Une catégorie « reminder » masquée dans les réglages arrête tous les rappels du compte. Chaque étape a sa
 * transaction ; une erreur est notée sans bloquer les autres ni le traitement.
 */
@ApplicationScoped
class Reminders {
    private static final Logger LOG = Logger.getLogger(Reminders.class);
    static final int BATCH = 25;
    static final int BATCHES = 4;
    static final Duration WAIT = Duration.ofSeconds(5);
    /** Après cette heure, une source injoignable n'empêche plus le point du jour (envoyé avec les autres comptes). */
    static final LocalTime STAFF_RETRY_UNTIL = LocalTime.of(10, 0);
    static final Duration ALERT_QUIET = Duration.ofDays(7);
    /** Une alerte ouverte depuis plus longtemps n'est plus annoncée (mise en service, rattrapage). */
    static final Duration ALERT_FRESH = Duration.ofDays(2);
    static final Duration MESSAGE_UNREAD = Duration.ofHours(24);
    static final Duration MESSAGE_FORGET = Duration.ofHours(72);
    static final int KEEP_CHECKS_DAYS = 8;
    private static final String NOT_MUTED = """
            not exists (select 1 from tracking.notification_settings n
                        where n.user_id = %s and 'reminder' = any(n.muted))
            """;

    @Inject AgroalDataSource dataSource;
    @Inject AttentionClient attention;

    @FunctionalInterface
    interface SqlWork<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Avis à enregistrer avec son identifiant de source. */
    record Pending(UUID source, Avis avis) {}

    /** Un passage : rappels dus à cette heure (Paris) ; renvoie le nombre d'avis créés. */
    int run(OffsetDateTime now) {
        ZonedDateTime paris = now.atZoneSameInstant(SummaryRules.PILOT_ZONE);
        boolean monday = paris.getDayOfWeek() == DayOfWeek.MONDAY;
        int created = guarded("alerts", () -> transaction(c -> alerts(c, now)));
        if (ReminderRules.sessionWindow(paris)) {
            // Relances d'abord : ce jour-là, elles remplacent le rappel de séance.
            created += guarded("inactive", () -> transaction(c -> inactive(c, now)));
            created += guarded("sessions", () -> transaction(c -> sessions(c, now)));
            created += guarded("onboarding", () -> transaction(c -> onboarding(c, now)));
            created += guarded("resume", () -> transaction(c -> resumes(c, now)));
            created += guarded("messages", () -> transaction(c -> messages(c, now)));
            if (monday) created += guarded("weekly", () -> transaction(c -> weekly(c, now)));
        }
        // EVO-124 : rappel des cartes à l'heure choisie par l'élève (7 h à 21 h) ; contrats et série restent à 18 h.
        if (ReminderRules.eveningPass(paris)) created += guarded("evening", () -> evening(now));
        if (ReminderRules.staffWindow(paris)) {
            created += guarded("staff", () -> staff(now));
            if (monday) created += guarded("directory", () -> directory(now));
        }
        guarded("purge", () -> transaction(c -> purge(c, paris.toLocalDate())));
        if (created > 0) LOG.infof("Sent %d reminders", created);
        return created;
    }

    private static LocalDate today(OffsetDateTime now) {
        return now.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
    }

    private static OffsetDateTime startOf(LocalDate day) {
        return day.atStartOfDay(SummaryRules.PILOT_ZONE).toOffsetDateTime();
    }

    private static LocalDate dayOf(OffsetDateTime instant) {
        return instant.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
    }

    private static int insert(Connection connection, UUID source, Avis avis) throws SQLException {
        return avis == null ? 0 : NotificationFeed.insert(connection, source, List.of(avis));
    }

    private static Map<UUID, String> names(Connection connection, Set<UUID> ids) throws SQLException {
        Map<UUID, String> names = new HashMap<>();
        if (ids.isEmpty()) return names;
        for (Map.Entry<UUID, ExchangeStore.Person> entry : ExchangeStore.people(connection, List.copyOf(ids)).entrySet()) {
            names.put(entry.getKey(), entry.getValue().name());
        }
        return names;
    }

    // --- Élève, le matin -----------------------------------------------------------------------------------------

    /**
     * Séance du jour ou séances en retard (un avis par élève et par jour ; aucun le jour d'une relance d'inactivité ; après
     * 7 jours sans activité, plus un mot des retards, les relances prennent le relais), bilans dans les 3 jours (un par
     * bilan).
     */
    static int sessions(Connection connection, OffsetDateTime now) throws SQLException {
        LocalDate today = today(now);
        OffsetDateTime dayEnd = startOf(today.plusDays(1));
        OffsetDateTime milestoneEnd = startOf(today.plusDays(ReminderRules.MILESTONE_DAYS + 1L));
        int created = 0;
        try (var query = connection.prepareStatement("""
                select s.learner_id,
                       count(*) filter (where s.due_at >= ?) as today,
                       (array_agg(s.session_id order by s.due_at, s.session_id) filter (where s.due_at >= ?))[1] as today_id,
                       count(*) filter (where s.due_at < ?) as late,
                       (array_agg(s.session_id order by s.due_at, s.session_id) filter (where s.due_at < ?))[1] as late_id,
                       max(coalesce(g.last_activity_at, g.status_at, g.updated_at)) as last_at
                from tracking.sessions s
                join tracking.goals g on g.enrollment_id = s.enrollment_id and g.goal_status = 'active'
                where not s.superseded and s.completed_at is null and s.due_at < ?
                  and not exists (select 1 from tracking.notifications r where r.recipient_id = s.learner_id
                                  and r.kind = 'reminder_inactive' and r.created_at >= ?) and
                """ + NOT_MUTED.formatted("s.learner_id") + " group by s.learner_id")) {
            query.setObject(1, now);
            query.setObject(2, now);
            query.setObject(3, now);
            query.setObject(4, now);
            query.setObject(5, dayEnd);
            query.setObject(6, startOf(today));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID learner = rows.getObject("learner_id", UUID.class);
                    int todayCount = rows.getInt("today");
                    int late = rows.getInt("late");
                    OffsetDateTime lastAt = rows.getObject("last_at", OffsetDateTime.class);
                    long idle = lastAt == null ? 0 : ChronoUnit.DAYS.between(dayOf(lastAt), today);
                    if (idle >= ReminderRules.QUIET_LATE_AFTER) late = 0;
                    Avis avis = ReminderRules.session(learner, todayCount, rows.getObject("today_id", UUID.class),
                            late, rows.getObject("late_id", UUID.class));
                    created += insert(connection, ReminderRules.source("session", learner.toString(), today.toString()), avis);
                }
            }
        }
        try (var query = connection.prepareStatement("""
                select s.session_id, s.learner_id, s.milestone, s.due_at
                from tracking.sessions s
                join tracking.goals g on g.enrollment_id = s.enrollment_id and g.goal_status = 'active'
                where not s.superseded and s.completed_at is null and s.milestone is not null
                  and s.due_at >= ? and s.due_at < ? and
                """ + NOT_MUTED.formatted("s.learner_id"))) {
            query.setObject(1, now);
            query.setObject(2, milestoneEnd);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID learner = rows.getObject("learner_id", UUID.class);
                    LocalDate due = dayOf(rows.getObject("due_at", OffsetDateTime.class));
                    Avis avis = ReminderRules.milestone(learner, rows.getString("milestone"), due, today);
                    created += insert(connection, ReminderRules.source("milestone",
                            rows.getObject("session_id", UUID.class).toString(), due.toString()), avis);
                }
            }
        }
        return created;
    }

    /**
     * Relances après 3, 7, 14 puis 30 jours sans activité du parcours (objectif actif) : une par palier et par période
     * d'inactivité (clé : dernière activité et palier), le plus haut palier atteint seulement.
     */
    static int inactive(Connection connection, OffsetDateTime now) throws SQLException {
        LocalDate today = today(now);
        int created = 0;
        try (var query = connection.prepareStatement("""
                select g.learner_id, max(coalesce(g.last_activity_at, g.status_at, g.updated_at)) as last_at,
                       (select s.session_id from tracking.sessions s
                        join tracking.goals a on a.enrollment_id = s.enrollment_id and a.goal_status = 'active'
                        where s.learner_id = g.learner_id and not s.superseded and s.completed_at is null and s.due_at < ?
                        order by s.due_at, s.session_id limit 1) as next_session
                from tracking.goals g
                where g.goal_status = 'active' and
                """ + NOT_MUTED.formatted("g.learner_id") + """
                 group by g.learner_id
                having max(coalesce(g.last_activity_at, g.status_at, g.updated_at)) < ?
                """)) {
            query.setObject(1, startOf(today.plusDays(1)));
            query.setObject(2, startOf(today.minusDays(ReminderRules.INACTIVE_DAYS.get(0) - 1L)));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID learner = rows.getObject("learner_id", UUID.class);
                    LocalDate last = dayOf(rows.getObject("last_at", OffsetDateTime.class));
                    int step = ReminderRules.step(ChronoUnit.DAYS.between(last, today), ReminderRules.INACTIVE_DAYS);
                    if (step == 0) continue;
                    Avis avis = ReminderRules.inactive(learner, step, rows.getObject("next_session", UUID.class));
                    created += insert(connection, ReminderRules.source("inactive", learner.toString(), last.toString(),
                            String.valueOf(step)), avis);
                }
            }
        }
        return created;
    }

    /**
     * Accueil pas terminé 2 puis 7 jours après l'activation du compte (événement d'Identités), dans les 30 jours : aucun
     * objectif au-delà de la préparation. Élève accompagné : rien, son planning attend l'équipe (contrat).
     */
    static int onboarding(Connection connection, OffsetDateTime now) throws SQLException {
        LocalDate today = today(now);
        int created = 0;
        try (var query = connection.prepareStatement("""
                select c.learner_id, a.activated_at,
                       exists (select 1 from tracking.goals g where g.learner_id = c.learner_id
                               and g.goal_status = 'preparing') as planning
                from tracking.learner_contacts c
                join (select learner_id, min(occurred_at) as activated_at from tracking.event_log
                      where type = 'identity.account_activated' and learner_id is not null and occurred_at >= ?
                      group by learner_id) a on a.learner_id = c.learner_id
                where a.activated_at < ?
                  and not exists (select 1 from tracking.goals g where g.learner_id = c.learner_id
                                  and (g.goal_status <> 'preparing' or coalesce(g.accompanied, false))) and
                """ + NOT_MUTED.formatted("c.learner_id"))) {
            query.setObject(1, startOf(today.minusDays(ReminderRules.ONBOARDING_MAX_DAYS)));
            query.setObject(2, startOf(today.minusDays(ReminderRules.ONBOARDING_DAYS.get(0) - 1L)));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID learner = rows.getObject("learner_id", UUID.class);
                    LocalDate activated = dayOf(rows.getObject("activated_at", OffsetDateTime.class));
                    int step = ReminderRules.step(ChronoUnit.DAYS.between(activated, today), ReminderRules.ONBOARDING_DAYS);
                    if (step == 0) continue;
                    created += insert(connection, ReminderRules.source("onboarding", learner.toString(), String.valueOf(step)),
                            ReminderRules.onboarding(learner, rows.getBoolean("planning")));
                }
            }
        }
        return created;
    }

    /** Fin de pause le lendemain (date de reprise prévue). */
    static int resumes(Connection connection, OffsetDateTime now) throws SQLException {
        LocalDate tomorrow = today(now).plusDays(1);
        int created = 0;
        try (var query = connection.prepareStatement("""
                select g.enrollment_id, g.learner_id from tracking.goals g
                where g.goal_status = 'paused' and g.resume_date = ? and
                """ + NOT_MUTED.formatted("g.learner_id"))) {
            query.setObject(1, tomorrow);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID learner = rows.getObject("learner_id", UUID.class);
                    created += insert(connection, ReminderRules.source("resume", rows.getObject("enrollment_id", UUID.class)
                            .toString(), tomorrow.toString()), ReminderRules.resume(learner, tomorrow));
                }
            }
        }
        return created;
    }

    /**
     * Message de l'équipe (professeur, correcteur, équipe LinguaKlar) non lu par l'élève depuis 24 h, envoyé dans les 72
     * dernières heures et non masqué : un avis pour le plus récent, une fois par message.
     */
    static int messages(Connection connection, OffsetDateTime now) throws SQLException {
        record Unread(UUID learner, String channel, UUID message, UUID author) {}
        List<Unread> unread = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct on (e.learner_id) e.learner_id, e.channel, e.id, e.author_id
                from tracking.encouragements e
                left join tracking.message_reads r on r.learner_id = e.learner_id and r.channel = e.channel
                     and r.reader_id = e.learner_id
                where e.channel in ('teacher', 'reviewer', 'team') and e.author_role not in ('learner', 'account')
                  and e.hidden_at is null
                  and e.sent_at < ? and e.sent_at >= ? and e.sent_at > coalesce(r.read_until, '-infinity'::timestamptz)
                  and exists (select 1 from tracking.learner_contacts c where c.learner_id = e.learner_id) and
                """ + NOT_MUTED.formatted("e.learner_id") + " order by e.learner_id, e.sent_at desc, e.id")) {
            query.setObject(1, now.minus(MESSAGE_UNREAD));
            query.setObject(2, now.minus(MESSAGE_FORGET));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    unread.add(new Unread(rows.getObject("learner_id", UUID.class), rows.getString("channel"),
                            rows.getObject("id", UUID.class), rows.getObject("author_id", UUID.class)));
                }
            }
        }
        Set<UUID> authors = new LinkedHashSet<>();
        for (Unread item : unread) authors.add(item.author());
        Map<UUID, String> names = names(connection, authors);
        int created = 0;
        for (Unread item : unread) {
            created += insert(connection, ReminderRules.source("message", item.learner().toString(), item.message().toString()),
                    ReminderRules.message(item.learner(), item.channel(), names.get(item.author())));
        }
        return created;
    }

    /** Bilan de la semaine passée (lundi) de chaque élève dont l'objectif est actif, sauf le jour d'une relance. */
    static int weekly(Connection connection, OffsetDateTime now) throws SQLException {
        LocalDate monday = today(now).with(DayOfWeek.MONDAY);
        OffsetDateTime from = startOf(monday.minusWeeks(1));
        OffsetDateTime to = startOf(monday);
        OffsetDateTime next = startOf(monday.plusWeeks(1));
        List<UUID> learners = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct g.learner_id from tracking.goals g
                where g.goal_status = 'active'
                  and not exists (select 1 from tracking.notifications r where r.recipient_id = g.learner_id
                                  and r.kind in ('reminder_weekly', 'reminder_inactive') and r.created_at >= ?) and
                """ + NOT_MUTED.formatted("g.learner_id"))) {
            query.setObject(1, to);
            try (var rows = query.executeQuery()) {
                while (rows.next()) learners.add(rows.getObject(1, UUID.class));
            }
        }
        int created = 0;
        for (UUID learner : learners) {
            long minutes = FollowerStore.practiceSeconds(connection, learner, from, to) / 60;
            int done = FollowerStore.sessionsDone(connection, learner, from, to);
            int planned;
            try (var query = connection.prepareStatement("""
                    select count(*) from tracking.sessions s
                    join tracking.goals g on g.enrollment_id = s.enrollment_id and g.goal_status = 'active'
                    where s.learner_id = ? and not s.superseded and s.due_at >= ? and s.due_at < ?
                    """)) {
                query.setObject(1, learner);
                query.setObject(2, to);
                query.setObject(3, next);
                try (var rows = query.executeQuery()) {
                    rows.next();
                    planned = rows.getInt(1);
                }
            }
            created += insert(connection, ReminderRules.source("weekly", learner.toString(), monday.toString()),
                    ReminderRules.weekly(learner, minutes, done, planned));
        }
        return created;
    }

    // --- Alertes (à toute heure) ---------------------------------------------------------------------------------

    /** Élève passé en alerte depuis moins de 2 jours : un avis à son professeur référent, une fois par alerte. */
    static int alerts(Connection connection, OffsetDateTime now) throws SQLException {
        record Opened(UUID alert, UUID learner, String reason, UUID teacher) {}
        List<Opened> opened = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select a.id, a.learner_id, a.reason, c.teacher_id from tracking.alerts a
                join tracking.learner_contacts c on c.learner_id = a.learner_id
                where a.status = 'open' and a.opened_at >= ? and c.teacher_id is not null and
                """ + NOT_MUTED.formatted("c.teacher_id"))) {
            query.setObject(1, now.minus(ALERT_FRESH));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    opened.add(new Opened(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                            rows.getString("reason"), rows.getObject("teacher_id", UUID.class)));
                }
            }
        }
        Set<UUID> learners = new LinkedHashSet<>();
        for (Opened item : opened) learners.add(item.learner());
        Map<UUID, String> names = names(connection, learners);
        int created = 0;
        for (Opened item : opened) {
            created += insert(connection, ReminderRules.source("alert", item.alert().toString()),
                    ReminderRules.alert(item.teacher(), item.learner(), names.get(item.learner()), item.reason()));
        }
        return created;
    }

    // --- Élève, le soir ------------------------------------------------------------------------------------------

    private int evening(OffsetDateTime now) throws SQLException {
        LocalDate today = today(now);
        ZonedDateTime paris = now.atZoneSameInstant(SummaryRules.PILOT_ZONE);
        String requestId = RequestLog.active();
        int created = 0;
        for (int batch = 0; batch < BATCHES; batch++) {
            List<UUID> learners = transaction(c -> cardCandidates(c, today, ReminderRules.waitKind(paris.getHour()), BATCH));
            if (learners.isEmpty()) break;
            Map<UUID, CompletableFuture<JsonNode>> calls = new LinkedHashMap<>();
            for (UUID learner : learners) calls.put(learner, attention.learnerReminders(learner, requestId));
            long deadline = System.nanoTime() + WAIT.toNanos();
            Map<UUID, List<Pending>> checked = new LinkedHashMap<>();
            Map<UUID, Waiting> waiting = new LinkedHashMap<>();
            for (Map.Entry<UUID, CompletableFuture<JsonNode>> call : calls.entrySet()) {
                JsonNode body = AttentionClient.await(call.getValue(), deadline, "learning reminders");
                if (body == null) continue;
                List<Pending> pending = evening(call.getKey(), body, today, paris);
                Integer next = ReminderRules.nextCheck(paris, cardsEnabled(body), cardsHour(body));
                if (next == null) checked.put(call.getKey(), pending);
                else waiting.put(call.getKey(), new Waiting(next, pending));
            }
            created += transaction(c -> record(c, "cards", today, checked) + recordWaits(c, today, waiting));
            // Une vérification en échec n'est pas retenue : le lot suivant la redonnerait, le passage suivant la refera.
            if (checked.size() + waiting.size() < learners.size()) break;
        }
        return created;
    }

    /** Élève à revérifier plus tard dans la journée (heure de Paris) et avis déjà dus. */
    record Waiting(int hour, List<Pending> pending) {}

    /** Réglage du rappel des cartes lu chez Apprentissage (absent : activé, 18 h, comme avant EVO-124). */
    static boolean cardsEnabled(JsonNode body) {
        JsonNode reminder = body.path("cardsReminder");
        return !reminder.isObject() || reminder.path("enabled").asBoolean(true);
    }

    static int cardsHour(JsonNode body) {
        int hour = body.path("cardsReminder").path("hour").asInt(ReminderRules.DEFAULT_CARDS_HOUR);
        return hour < 7 || hour > 21 ? ReminderRules.DEFAULT_CARDS_HOUR : hour;
    }

    /**
     * Avis du soir à cette heure : cartes dans la plage choisie par l'élève, contrat et série de 18 h à 21 h (EVO-124).
     */
    static List<Pending> evening(UUID learner, JsonNode body, LocalDate today, ZonedDateTime paris) {
        boolean cards = ReminderRules.cardsWindow(paris, cardsEnabled(body), cardsHour(body));
        boolean evening = ReminderRules.cardsWindow(paris);
        List<Pending> kept = new ArrayList<>();
        for (Pending pending : evening(learner, body, today)) {
            boolean cardsAvis = "reminder_cards".equals(pending.avis().kind());
            if (cardsAvis ? cards : evening) kept.add(pending);
        }
        return kept;
    }

    /**
     * Élèves en attente : vérification « jusqu'à telle heure » retenue (genre cards_wait_<lettre>) et avis déjà dus
     * enregistrés (sans doublon : la source de chaque avis est celle du jour).
     */
    static int recordWaits(Connection connection, LocalDate day, Map<UUID, Waiting> waiting) throws SQLException {
        int created = 0;
        for (Map.Entry<UUID, Waiting> entry : waiting.entrySet()) {
            try (var claim = connection.prepareStatement("""
                    insert into tracking.reminder_checks (recipient_id, kind, day, sent) values (?, ?, ?, ?)
                    on conflict do nothing
                    """)) {
                claim.setObject(1, entry.getKey());
                claim.setString(2, ReminderRules.waitKind(entry.getValue().hour()));
                claim.setObject(3, day);
                claim.setBoolean(4, !entry.getValue().pending().isEmpty());
                claim.executeUpdate();
            }
            for (Pending pending : entry.getValue().pending()) created += insert(connection, pending.source(), pending.avis());
        }
        return created;
    }

    /** Avis du soir d'un élève d'après la réponse d'Apprentissage : cartes, puis contrat en attente depuis 2 ou 5 jours. */
    static List<Pending> evening(UUID learner, JsonNode body, LocalDate today) {
        List<Pending> pending = new ArrayList<>();
        Avis cards = ReminderRules.cards(learner, AttentionClient.count(body, "due"),
                AttentionClient.count(body, "newAvailable"), AttentionClient.count(body, "reviewedToday"),
                Math.max(0, AttentionClient.count(body, "streakDays")));
        if (cards != null) pending.add(new Pending(ReminderRules.source("cards", learner.toString(), today.toString()), cards));
        Avis streak = ReminderRules.streak(learner, Math.max(0, AttentionClient.count(body, "planStreak")),
                body.path("planToday").asText(""));
        if (streak != null) pending.add(new Pending(ReminderRules.source("streak", learner.toString(), today.toString()), streak));
        int awaiting = AttentionClient.count(body, "contractsAwaiting");
        String since = body.path("contractsWaitingSince").asText("");
        if (awaiting > 0 && !since.isEmpty()) {
            try {
                LocalDate from = dayOf(OffsetDateTime.parse(since));
                long days = ChronoUnit.DAYS.between(from, today);
                int step = ReminderRules.step(days, ReminderRules.CONTRACT_DAYS);
                if (step > 0) {
                    pending.add(new Pending(ReminderRules.source("contract", learner.toString(), from.toString(),
                            String.valueOf(step)), ReminderRules.contract(learner, awaiting, days)));
                }
            } catch (java.time.format.DateTimeParseException error) {
                // Date illisible : pas de rappel de contrat ce soir.
            }
        }
        return pending;
    }

    /** Élèves dont l'objectif est actif, sans rappel masqué, pas encore vérifiés aujourd'hui. */
    static List<UUID> cardCandidates(Connection connection, LocalDate today, int limit) throws SQLException {
        return cardCandidates(connection, today, ReminderRules.waitKind(23), limit);
    }

    /**
     * Élèves à vérifier : objectif actif, rappels non masqués, pas encore vérifiés aujourd'hui, ni en attente d'une
     * heure plus tardive que celle-ci (genre cards_wait_ d'une lettre après {@code current}).
     */
    static List<UUID> cardCandidates(Connection connection, LocalDate today, String current, int limit) throws SQLException {
        List<UUID> learners = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct g.learner_id from tracking.goals g
                where g.goal_status = 'active'
                  and not exists (select 1 from tracking.reminder_checks c
                                  where c.recipient_id = g.learner_id and c.kind = 'cards' and c.day = ?)
                  and not exists (select 1 from tracking.reminder_checks w
                                  where w.recipient_id = g.learner_id and w.day = ? and w.kind like 'cards\\_wait\\_%'
                                    and w.kind > ?) and
                """ + NOT_MUTED.formatted("g.learner_id") + " order by g.learner_id limit ?")) {
            query.setObject(1, today);
            query.setObject(2, today);
            query.setString(3, current);
            query.setInt(4, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) learners.add(rows.getObject(1, UUID.class));
            }
        }
        return learners;
    }

    // --- Personnel -----------------------------------------------------------------------------------------------

    record Staff(UUID id, boolean teacher, boolean reviewer, boolean admin) {}

    private int staff(OffsetDateTime now) throws SQLException {
        ZonedDateTime paris = now.atZoneSameInstant(SummaryRules.PILOT_ZONE);
        LocalDate today = paris.toLocalDate();
        boolean retry = paris.toLocalTime().isBefore(STAFF_RETRY_UNTIL);
        String requestId = RequestLog.active();
        int created = 0;
        for (int batch = 0; batch < BATCHES; batch++) {
            List<Staff> people = transaction(c -> staffCandidates(c, today, "staff_daily", BATCH));
            if (people.isEmpty()) break;
            Map<UUID, CompletableFuture<JsonNode>> contracts = new LinkedHashMap<>();
            Map<UUID, CompletableFuture<JsonNode>> corrections = new LinkedHashMap<>();
            Map<UUID, CompletableFuture<JsonNode>> accounts = new LinkedHashMap<>();
            for (Staff person : people) {
                boolean educator = person.teacher() || person.admin();
                if (educator) contracts.put(person.id(), attention.contracts(person.id(), requestId));
                corrections.put(person.id(), attention.corrections(person.id(), requestId));
                if (educator) accounts.put(person.id(), attention.accounts(person.id(), requestId));
            }
            long deadline = System.nanoTime() + WAIT.toNanos();
            Map<UUID, Map<Todo, Integer>> remote = new LinkedHashMap<>();
            Map<UUID, Map<Todo, Integer>> overdue = new LinkedHashMap<>();
            for (Staff person : people) {
                Map<Todo, Integer> counts = new EnumMap<>(Todo.class);
                Map<Todo, Integer> late = new EnumMap<>(Todo.class);
                boolean failed = false;
                if (contracts.containsKey(person.id())) {
                    int count = AttentionClient.count(AttentionClient.await(contracts.get(person.id()), deadline, "learning"),
                            "contractsToDecide");
                    if (count < 0) failed = true;
                    else counts.put(Todo.CONTRACTS, count);
                }
                JsonNode graded = AttentionClient.await(corrections.get(person.id()), deadline, "assessment");
                int copies = AttentionClient.count(graded, "copies");
                int missions = AttentionClient.count(graded, "missions");
                int oral = AttentionClient.count(graded, "oral");
                if (copies < 0 || missions < 0 || oral < 0) failed = true;
                else counts.put(Todo.CORRECTIONS, copies + missions + oral);
                if (accounts.containsKey(person.id())) {
                    JsonNode body = AttentionClient.await(accounts.get(person.id()), deadline, "identity");
                    if (body == null) {
                        failed = true;
                    } else {
                        // Comptes absents (rôle, ou Identités pas encore déployé) : rien n'est rappelé pour eux.
                        counts.put(Todo.TEACHER_REQUESTS, Math.max(0, AttentionClient.count(body, "teacherRequests")));
                        late.put(Todo.TEACHER_REQUESTS, Math.max(0, AttentionClient.count(body, "teacherRequestsOverdue")));
                        if (person.admin()) {
                            counts.put(Todo.SIGNUPS, Math.max(0, AttentionClient.count(body, "signupsToReview")));
                            late.put(Todo.SIGNUPS, Math.max(0, AttentionClient.count(body, "signupsOverdue")));
                            counts.put(Todo.DELETIONS, Math.max(0, AttentionClient.count(body, "deletionsWaiting")));
                        }
                    }
                }
                if (!failed || !retry) {
                    remote.put(person.id(), counts);
                    overdue.put(person.id(), late);
                }
            }
            Map<UUID, Staff> byId = new LinkedHashMap<>();
            for (Staff person : people) byId.put(person.id(), person);
            created += transaction(c -> {
                Map<UUID, List<Pending>> checked = new LinkedHashMap<>();
                for (Map.Entry<UUID, Map<Todo, Integer>> entry : remote.entrySet()) {
                    Map<Todo, Integer> counts = entry.getValue();
                    counts.putAll(localCounts(c, byId.get(entry.getKey()), now));
                    Avis avis = ReminderRules.daily(entry.getKey(), counts, overdue.get(entry.getKey()));
                    checked.put(entry.getKey(), avis == null ? List.of() : List.of(new Pending(
                            ReminderRules.source("staff_daily", entry.getKey().toString(), today.toString()), avis)));
                }
                return record(c, "staff_daily", today, checked);
            });
            if (remote.size() < people.size()) break;
        }
        return created;
    }

    /** Fiche d'annuaire des professeurs (le lundi) : rappel si elle est absente pour une raison qu'ils corrigent. */
    private int directory(OffsetDateTime now) throws SQLException {
        LocalDate monday = today(now).with(DayOfWeek.MONDAY);
        String requestId = RequestLog.active();
        int created = 0;
        for (int batch = 0; batch < BATCHES; batch++) {
            List<Staff> people = transaction(c -> staffCandidates(c, monday, "directory", BATCH));
            if (people.isEmpty()) break;
            // Sans fiche (correcteur, administration) : vérifié d'office, sans appel.
            Map<UUID, List<Pending>> checked = new LinkedHashMap<>();
            Map<UUID, CompletableFuture<JsonNode>> calls = new LinkedHashMap<>();
            for (Staff person : people) {
                if (person.teacher()) calls.put(person.id(), attention.directoryCard(person.id(), requestId));
                else checked.put(person.id(), List.of());
            }
            long deadline = System.nanoTime() + WAIT.toNanos();
            for (Map.Entry<UUID, CompletableFuture<JsonNode>> call : calls.entrySet()) {
                JsonNode body = AttentionClient.await(call.getValue(), deadline, "identity directory");
                if (body == null) continue;
                List<String> reasons = new ArrayList<>();
                body.path("reasons").forEach(reason -> reasons.add(reason.asText()));
                Avis avis = body.path("listed").asBoolean(true) ? null : ReminderRules.directory(call.getKey(), reasons);
                checked.put(call.getKey(), avis == null ? List.of() : List.of(new Pending(
                        ReminderRules.source("directory", call.getKey().toString(), monday.toString()), avis)));
            }
            created += transaction(c -> record(c, "directory", monday, checked));
            if (checked.size() < people.size()) break;
        }
        return created;
    }

    /**
     * Personnel connu du Suivi, sans rappel masqué, pas encore vérifié pour ce genre ce jour-là : professeurs (référents
     * d'au moins un élève, ou connus comme tels), correcteurs désignés et administration.
     */
    static List<Staff> staffCandidates(Connection connection, LocalDate day, String kind, int limit) throws SQLException {
        List<Staff> people = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select staff.id, bool_or(staff.teacher) as teacher, bool_or(staff.reviewer) as reviewer,
                       bool_or(staff.admin) as admin
                from (
                    select teacher_id as id, true as teacher, false as reviewer, false as admin
                    from tracking.learner_contacts where teacher_id is not null
                    union all
                    select reviewer_id, false, true, false from tracking.learner_contacts where reviewer_id is not null
                    union all
                    select id, role = 'teacher', false, role = 'admin' from tracking.people where role in ('teacher', 'admin')
                ) staff
                where not exists (select 1 from tracking.reminder_checks c
                                  where c.recipient_id = staff.id and c.kind = ? and c.day = ?) and
                """ + NOT_MUTED.formatted("staff.id") + " group by staff.id order by staff.id limit ?")) {
            query.setString(1, kind);
            query.setObject(2, day);
            query.setInt(3, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    people.add(new Staff(rows.getObject("id", UUID.class), rows.getBoolean("teacher"),
                            rows.getBoolean("reviewer"), rows.getBoolean("admin")));
                }
            }
        }
        return people;
    }

    static List<Staff> staffCandidates(Connection connection, LocalDate today, int limit) throws SQLException {
        return staffCandidates(connection, today, "staff_daily", limit);
    }

    /**
     * Comptes du Suivi : messages des élèves non lus (fil « teacher » de ses élèves, « reviewer » de ceux qu'il corrige,
     * fil de l'équipe pour l'administration), questions ouvertes de ses élèves, élèves en alerte sans encouragement
     * depuis 7 jours (professeur référent ; administration : élèves sans professeur) ; administration : signalements,
     * retours des testeurs et avis (EVO-091) à traiter.
     */
    static Map<Todo, Integer> localCounts(Connection connection, Staff person, OffsetDateTime now) throws SQLException {
        Set<UUID> taught = learners(connection, "teacher_id", person.id());
        Set<UUID> reviewed = learners(connection, "reviewer_id", person.id());
        int messages = 0;
        if (!taught.isEmpty()) messages += ExchangeStore.unread(connection, taught, ExchangeRules.TEACHER, person.id(), false);
        if (!reviewed.isEmpty()) {
            messages += ExchangeStore.unread(connection, reviewed, ExchangeRules.REVIEWER, person.id(), false);
        }
        if (person.admin()) messages += ExchangeStore.unread(connection, null, ExchangeRules.TEAM, person.id(), false);
        Set<UUID> followed = new LinkedHashSet<>(taught);
        followed.addAll(reviewed);
        Map<Todo, Integer> counts = new EnumMap<>(Todo.class);
        counts.put(Todo.MESSAGES, messages);
        counts.put(Todo.QUESTIONS, followed.isEmpty() ? 0 : openQuestions(connection, followed));
        int alerts = taught.isEmpty() ? 0 : quietAlerts(connection, person.id(), now.minus(ALERT_QUIET));
        if (person.admin()) {
            alerts += quietAlerts(connection, null, now.minus(ALERT_QUIET));
            counts.put(Todo.REPORTS, ReportStore.todo(connection, new ReportRules.Viewer(person.id(), "admin", true)));
            TestStore.Todo tests = TestStore.todo(connection);
            counts.put(Todo.TESTS, tests.feedback() + tests.reviews());
            counts.put(Todo.FEEDBACK, FeedbackStore.todo(connection).fresh());
        }
        counts.put(Todo.ALERTS, alerts);
        return counts;
    }

    private static Set<UUID> learners(Connection connection, String column, UUID staffId) throws SQLException {
        Set<UUID> learners = new LinkedHashSet<>();
        String sql = "teacher_id".equals(column)
                ? "select learner_id from tracking.learner_contacts where teacher_id = ?"
                : "select learner_id from tracking.learner_contacts where reviewer_id = ?";
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, staffId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) learners.add(rows.getObject(1, UUID.class));
            }
        }
        return learners;
    }

    private static int openQuestions(Connection connection, Set<UUID> learners) throws SQLException {
        try (var query = connection.prepareStatement(
                "select count(*) from tracking.course_questions where status = 'open' and learner_id = any(?)")) {
            Array ids = connection.createArrayOf("uuid", learners.toArray());
            query.setArray(1, ids);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    /**
     * Élèves en alerte ouverte sans encouragement depuis {@code since} : ceux du professeur, ou (teacherId null) ceux
     * qui n'ont pas de professeur référent.
     */
    private static int quietAlerts(Connection connection, UUID teacherId, OffsetDateTime since) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(distinct a.learner_id) from tracking.alerts a
                left join tracking.learner_contacts c on c.learner_id = a.learner_id
                where (case when ?::uuid is null then c.teacher_id is null else c.teacher_id = ?::uuid end)
                  and a.status = 'open' and (a.encouraged_at is null or a.encouraged_at < ?)
                """)) {
            query.setObject(1, teacherId);
            query.setObject(2, teacherId);
            query.setObject(3, since);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    // --- Commun --------------------------------------------------------------------------------------------------

    /**
     * Retient les vérifications du jour (sent : au moins un avis est parti) et enregistre les avis (liste vide : rien à
     * rappeler). Un destinataire déjà vérifié ce jour-là est ignoré. Renvoie le nombre d'avis créés.
     */
    static int record(Connection connection, String kind, LocalDate day, Map<UUID, List<Pending>> checked)
            throws SQLException {
        int created = 0;
        for (Map.Entry<UUID, List<Pending>> entry : checked.entrySet()) {
            try (var claim = connection.prepareStatement("""
                    insert into tracking.reminder_checks (recipient_id, kind, day, sent) values (?, ?, ?, ?)
                    on conflict do nothing
                    """)) {
                claim.setObject(1, entry.getKey());
                claim.setString(2, kind);
                claim.setObject(3, day);
                claim.setBoolean(4, !entry.getValue().isEmpty());
                if (claim.executeUpdate() == 0) continue;
            }
            for (Pending pending : entry.getValue()) created += insert(connection, pending.source(), pending.avis());
        }
        return created;
    }

    static int purge(Connection connection, LocalDate today) throws SQLException {
        try (var delete = connection.prepareStatement("delete from tracking.reminder_checks where day < ?")) {
            delete.setObject(1, today.minusDays(KEEP_CHECKS_DAYS));
            return delete.executeUpdate();
        }
    }

    private <T> T transaction(SqlWork<T> work) throws SQLException {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                T result = work.run(connection);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        }
    }

    @FunctionalInterface
    private interface Step {
        int run() throws SQLException;
    }

    private static int guarded(String what, Step step) {
        try {
            return step.run();
        } catch (SQLException | RuntimeException error) {
            LOG.warnf("Reminders (%s) failed: %s", what, error instanceof SQLException sql ? "SQLSTATE " + sql.getSQLState()
                    : error.getClass().getSimpleName());
            return 0;
        }
    }
}
