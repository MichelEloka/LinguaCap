package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Array;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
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
 * Rappels automatiques (EVO-062), lancés par le traitement périodique ({@code jobs/sync}, toutes les 15 minutes) après
 * l'import des avis. Les textes et les heures sont dans {@link ReminderRules} ; ici, les destinataires et les comptes.
 *
 * <ul>
 *   <li><b>Séances et bilans</b> (élèves dont l'objectif est actif) : lus dans {@code tracking.sessions}, sans appel ;
 *   l'identifiant de source (élève et jour, ou séance et date) suffit à n'envoyer qu'une fois.</li>
 *   <li><b>Cartes</b> (mêmes élèves) et <b>point du jour</b> (professeurs référents, correcteurs désignés,
 *   administration) : comptes demandés à Apprentissage, Évaluations et Identités pour le compte du destinataire. Chaque
 *   vérification réussie est retenue dans {@code tracking.reminder_checks} (une par destinataire, genre et jour, même
 *   sans rien à rappeler) ; 25 destinataires à la fois, 4 lots au plus par passage. Une source injoignable : nouvel
 *   essai au passage suivant (point du jour : jusqu'à 10 h, puis envoi avec les autres comptes).</li>
 * </ul>
 * Une catégorie « reminder » masquée dans les réglages arrête tous les rappels du compte. Une erreur est notée sans
 * bloquer le traitement.
 */
@ApplicationScoped
class Reminders {
    private static final Logger LOG = Logger.getLogger(Reminders.class);
    static final int BATCH = 25;
    static final int BATCHES = 4;
    static final Duration WAIT = Duration.ofSeconds(5);
    /** Après cette heure, une source injoignable n'empêche plus le point du jour (envoyé avec le reste). */
    static final LocalTime STAFF_RETRY_UNTIL = LocalTime.of(10, 0);
    static final Duration ALERT_QUIET = Duration.ofDays(7);
    static final int KEEP_CHECKS_DAYS = 7;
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

    /** Un passage : rappels dus à cette heure (Paris) ; renvoie le nombre d'avis créés. */
    int run(OffsetDateTime now) {
        ZonedDateTime paris = now.atZoneSameInstant(SummaryRules.PILOT_ZONE);
        int created = 0;
        if (ReminderRules.sessionWindow(paris)) created += guarded("sessions", () -> transaction(c -> sessions(c, now)));
        if (ReminderRules.cardsWindow(paris)) created += guarded("cards", () -> cards(now));
        if (ReminderRules.staffWindow(paris)) created += guarded("staff", () -> staff(now));
        guarded("purge", () -> transaction(c -> purge(c, paris.toLocalDate())));
        if (created > 0) LOG.infof("Sent %d reminders", created);
        return created;
    }

    // --- Séances et bilans ---------------------------------------------------------------------------------------

    /** Séance du jour ou séances en retard (un avis par élève et par jour), bilans dans les 3 jours (un par bilan). */
    static int sessions(Connection connection, OffsetDateTime now) throws SQLException {
        LocalDate today = now.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
        OffsetDateTime dayEnd = today.plusDays(1).atStartOfDay(SummaryRules.PILOT_ZONE).toOffsetDateTime();
        OffsetDateTime milestoneEnd = today.plusDays(ReminderRules.MILESTONE_DAYS + 1L)
                .atStartOfDay(SummaryRules.PILOT_ZONE).toOffsetDateTime();
        int created = 0;
        try (var query = connection.prepareStatement("""
                select s.learner_id,
                       count(*) filter (where s.due_at >= ?) as today,
                       (array_agg(s.session_id order by s.due_at, s.session_id) filter (where s.due_at >= ?))[1] as today_id,
                       count(*) filter (where s.due_at < ?) as late,
                       (array_agg(s.session_id order by s.due_at, s.session_id) filter (where s.due_at < ?))[1] as late_id
                from tracking.sessions s
                join tracking.goals g on g.enrollment_id = s.enrollment_id and g.goal_status = 'active'
                where not s.superseded and s.completed_at is null and s.due_at < ? and
                """ + NOT_MUTED.formatted("s.learner_id") + " group by s.learner_id")) {
            query.setObject(1, now);
            query.setObject(2, now);
            query.setObject(3, now);
            query.setObject(4, now);
            query.setObject(5, dayEnd);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID learner = rows.getObject("learner_id", UUID.class);
                    Avis avis = ReminderRules.session(learner, rows.getInt("today"), rows.getObject("today_id", UUID.class),
                            rows.getInt("late"), rows.getObject("late_id", UUID.class));
                    if (avis != null) {
                        created += NotificationFeed.insert(connection,
                                ReminderRules.source("session", learner.toString(), today.toString()), List.of(avis));
                    }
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
                    LocalDate due = rows.getObject("due_at", OffsetDateTime.class)
                            .atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
                    Avis avis = ReminderRules.milestone(learner, rows.getString("milestone"), due, today);
                    if (avis != null) {
                        created += NotificationFeed.insert(connection, ReminderRules.source("milestone",
                                rows.getObject("session_id", UUID.class).toString(), due.toString()), List.of(avis));
                    }
                }
            }
        }
        return created;
    }

    // --- Cartes du soir ------------------------------------------------------------------------------------------

    private int cards(OffsetDateTime now) throws SQLException {
        LocalDate today = now.atZoneSameInstant(SummaryRules.PILOT_ZONE).toLocalDate();
        String requestId = RequestLog.active();
        int created = 0;
        for (int batch = 0; batch < BATCHES; batch++) {
            List<UUID> learners = transaction(c -> cardCandidates(c, today, BATCH));
            if (learners.isEmpty()) break;
            Map<UUID, CompletableFuture<JsonNode>> calls = new LinkedHashMap<>();
            for (UUID learner : learners) calls.put(learner, attention.cards(learner, requestId));
            long deadline = System.nanoTime() + WAIT.toNanos();
            Map<UUID, Avis> checked = new LinkedHashMap<>();
            for (Map.Entry<UUID, CompletableFuture<JsonNode>> call : calls.entrySet()) {
                JsonNode body = AttentionClient.await(call.getValue(), deadline, "learning cards");
                if (body == null) continue;
                checked.put(call.getKey(), ReminderRules.cards(call.getKey(), AttentionClient.count(body, "due"),
                        AttentionClient.count(body, "newAvailable"), AttentionClient.count(body, "reviewedToday"),
                        Math.max(0, AttentionClient.count(body, "streakDays"))));
            }
            created += transaction(c -> record(c, "cards", today, checked));
            // Une vérification en échec n'est pas retenue : le lot suivant la redonnerait, le passage suivant la refera.
            if (checked.size() < learners.size()) break;
        }
        return created;
    }

    /** Élèves dont l'objectif est actif, sans rappel masqué, pas encore vérifiés aujourd'hui. */
    static List<UUID> cardCandidates(Connection connection, LocalDate today, int limit) throws SQLException {
        List<UUID> learners = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct g.learner_id from tracking.goals g
                where g.goal_status = 'active'
                  and not exists (select 1 from tracking.reminder_checks c
                                  where c.recipient_id = g.learner_id and c.kind = 'cards' and c.day = ?) and
                """ + NOT_MUTED.formatted("g.learner_id") + " order by g.learner_id limit ?")) {
            query.setObject(1, today);
            query.setInt(2, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) learners.add(rows.getObject(1, UUID.class));
            }
        }
        return learners;
    }

    // --- Point du jour du personnel ------------------------------------------------------------------------------

    record Staff(UUID id, boolean teacher, boolean reviewer, boolean admin) {}

    private int staff(OffsetDateTime now) throws SQLException {
        ZonedDateTime paris = now.atZoneSameInstant(SummaryRules.PILOT_ZONE);
        LocalDate today = paris.toLocalDate();
        boolean retry = paris.toLocalTime().isBefore(STAFF_RETRY_UNTIL);
        String requestId = RequestLog.active();
        int created = 0;
        for (int batch = 0; batch < BATCHES; batch++) {
            List<Staff> people = transaction(c -> staffCandidates(c, today, BATCH));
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
            for (Staff person : people) {
                Map<Todo, Integer> counts = new EnumMap<>(Todo.class);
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
                        if (person.admin()) {
                            counts.put(Todo.SIGNUPS, Math.max(0, AttentionClient.count(body, "signupsToReview")));
                            counts.put(Todo.DELETIONS, Math.max(0, AttentionClient.count(body, "deletionsWaiting")));
                        }
                    }
                }
                if (!failed || !retry) remote.put(person.id(), counts);
            }
            Map<UUID, Staff> byId = new LinkedHashMap<>();
            for (Staff person : people) byId.put(person.id(), person);
            created += transaction(c -> {
                Map<UUID, Avis> checked = new LinkedHashMap<>();
                for (Map.Entry<UUID, Map<Todo, Integer>> entry : remote.entrySet()) {
                    Map<Todo, Integer> counts = entry.getValue();
                    counts.putAll(localCounts(c, byId.get(entry.getKey()), now));
                    checked.put(entry.getKey(), ReminderRules.daily(entry.getKey(), counts));
                }
                return record(c, "staff_daily", today, checked);
            });
            if (remote.size() < people.size()) break;
        }
        return created;
    }

    /**
     * Personnel à qui envoyer le point du jour : professeurs (référents d'au moins un élève, ou connus comme tels),
     * correcteurs désignés et administration connus du Suivi, sans rappel masqué, pas encore vérifiés aujourd'hui.
     */
    static List<Staff> staffCandidates(Connection connection, LocalDate today, int limit) throws SQLException {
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
                                  where c.recipient_id = staff.id and c.kind = 'staff_daily' and c.day = ?) and
                """ + NOT_MUTED.formatted("staff.id") + " group by staff.id order by staff.id limit ?")) {
            query.setObject(1, today);
            query.setInt(2, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    people.add(new Staff(rows.getObject("id", UUID.class), rows.getBoolean("teacher"),
                            rows.getBoolean("reviewer"), rows.getBoolean("admin")));
                }
            }
        }
        return people;
    }

    /**
     * Comptes du Suivi : messages des élèves non lus (fil « teacher » de ses élèves, « reviewer » de ceux qu'il corrige,
     * fil de l'équipe pour l'administration), questions ouvertes de ses élèves et élèves en alerte sans encouragement
     * depuis 7 jours (professeur référent).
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
        counts.put(Todo.ALERTS, taught.isEmpty() ? 0 : quietAlerts(connection, person.id(), now.minus(ALERT_QUIET)));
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

    /** Élèves du professeur en alerte ouverte, sans encouragement depuis {@code since}. */
    private static int quietAlerts(Connection connection, UUID teacherId, OffsetDateTime since) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(distinct a.learner_id) from tracking.alerts a
                join tracking.learner_contacts c on c.learner_id = a.learner_id
                where c.teacher_id = ? and a.status = 'open' and (a.encouraged_at is null or a.encouraged_at < ?)
                """)) {
            query.setObject(1, teacherId);
            query.setObject(2, since);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    // --- Commun --------------------------------------------------------------------------------------------------

    /**
     * Retient les vérifications du jour (sent : un avis est parti) et enregistre les avis (null : rien à rappeler).
     * Renvoie le nombre d'avis créés.
     */
    static int record(Connection connection, String kind, LocalDate day, Map<UUID, Avis> checked) throws SQLException {
        int created = 0;
        for (Map.Entry<UUID, Avis> entry : checked.entrySet()) {
            UUID recipient = entry.getKey();
            Avis avis = entry.getValue();
            try (var claim = connection.prepareStatement("""
                    insert into tracking.reminder_checks (recipient_id, kind, day, sent) values (?, ?, ?, ?)
                    on conflict do nothing
                    """)) {
                claim.setObject(1, recipient);
                claim.setString(2, kind);
                claim.setObject(3, day);
                claim.setBoolean(4, avis != null);
                if (claim.executeUpdate() == 0) continue;
            }
            if (avis != null) {
                created += NotificationFeed.insert(connection,
                        ReminderRules.source(kind, recipient.toString(), day.toString()), List.of(avis));
            }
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
