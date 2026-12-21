package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import jakarta.ws.rs.WebApplicationException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.common.ServiceClient;
import org.linguacap.identity.TeacherRequestRules.TeacherFacts;

/**
 * Annuaire des professeurs et demandes de suivi (EVO-023) du schéma identity. Chaque changement d'état d'une demande
 * émet identity.teacher_request_created|accepted|declined|cancelled|expired|withdrawn { requestId, learnerId,
 * teacherId, reason? } dans la même transaction (jamais le message).
 */
@ApplicationScoped
class TeacherRequestStore {
    static final int LIST_LIMIT = 200;
    private static final String FACTS = """
            select p.id, p.display_name, p.photo_url, p.bio, p.status, p.created_at, p.test_account,
                   exists (select 1 from identity.account_deletions d
                           where d.user_id = p.id and d.status in ('scheduled', 'waiting', 'processing', 'failed'))
                       as deletion_open,
                   tp.onboarded_at, tp.accepting_new_students, tp.course_creation_mode, tp.languages, tp.levels,
                   tp.max_learners, tp.grading_delay_hours, tp.directory_hidden_at, tp.directory_hidden_reason,
                   coalesce(tp.directory_listed, true) as directory_listed,
                   (select count(*) from identity.profiles l
                    where l.teacher_id = p.id and l.role = 'learner' and l.status = 'active') as active_learners,
                   (select count(*) from identity.teacher_requests r
                    where r.teacher_id = p.id and r.status = 'pending' and r.expires_at > now()) as pending_requests,
                   rv.review_count, rv.review_total,
                   sc.id as school_id, sc.name as school_name, sc.color as school_color, sc.logo_url as school_logo,
                   %s
            from identity.profiles p
            cross join lateral (
                select count(*) as review_count, coalesce(sum(v.rating), 0) as review_total
                from identity.teacher_reviews v
                join identity.profiles vl on vl.id = v.learner_id
                where v.teacher_id = p.id and v.hidden_at is null and vl.status <> 'erased'
            ) rv
            left join lateral (
                select s.id, s.name, s.color, s.logo_url
                from identity.school_members m join identity.schools s on s.id = m.school_id
                where m.profile_id = p.id and m.status = 'active' and m.role in ('principal', 'teacher')
                  and s.status = 'active' and s.deleted_at is null
                limit 1
            ) sc on true
            left join identity.teacher_profiles tp on tp.profile_id = p.id
            where p.role = 'teacher'
            """.formatted(CertificateStore.qualificationColumns("p.id", "p"));
    private static final String SELECT = """
            select r.id, r.learner_id, r.teacher_id, r.language_id, r.message, r.status, r.decline_reason,
                   r.decline_message, r.created_at, r.expires_at, r.decided_at, r.decided_by, r.handover_at,
                   case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status end as live_status,
                   lp.display_name as learner_name, lp.photo_url as learner_photo,
                   tp.display_name as teacher_name, tp.photo_url as teacher_photo
            from identity.teacher_requests r
            join identity.profiles lp on lp.id = r.learner_id
            join identity.profiles tp on tp.id = r.teacher_id
            """;

    private static final Logger LOG = Logger.getLogger(TeacherRequestStore.class);

    @Inject Database db;
    @Inject IdentityStore identities;
    @Inject ServiceClient services;
    @ConfigProperty(name = "lingua.services.learning") String learningUrl;

    /** Demande lue avec les noms et photos des deux comptes. */
    record RequestRow(UUID id, UUID learnerId, UUID teacherId, String languageId, String message, String status,
                      String liveStatus, String declineReason, String declineMessage, OffsetDateTime createdAt,
                      OffsetDateTime expiresAt, OffsetDateTime decidedAt, UUID decidedBy, OffsetDateTime handoverAt,
                      String learnerName, String learnerPhotoUrl, String teacherName, String teacherPhotoUrl) {

        TeacherRequestResource.TeacherRequest view(TeacherRequestResource.RequestSummary summary) {
            return new TeacherRequestResource.TeacherRequest(id, liveStatus, languageId, message,
                    new TeacherRequestResource.Person(learnerId, learnerName, learnerPhotoUrl),
                    new TeacherRequestResource.Person(teacherId, teacherName, teacherPhotoUrl), summary,
                    declineReason, declineMessage, IdentityStore.text(createdAt), IdentityStore.text(expiresAt),
                    IdentityStore.text(decidedAt != null ? decidedAt : "expired".equals(liveStatus) ? expiresAt : null));
        }
    }

    /** Relais d'une acceptation vers Apprentissage, à rejouer tant qu'il n'a pas abouti. */
    record Handover(UUID requestId, UUID learnerId, UUID teacherId) {}

    // ---- Annuaire ----

    /** Professeurs actifs et leurs faits (annuaire). */
    List<TeacherFacts> activeTeachers() {
        return db.read("read directory", connection -> facts(connection, " and p.status = 'active'"));
    }

    /** Faits d'un professeur, ou null si ce compte n'est pas un professeur. */
    TeacherFacts teacher(UUID teacherId) {
        return db.read("read directory card", connection -> teacher(connection, teacherId));
    }

    private static TeacherFacts teacher(Connection connection, UUID teacherId) throws SQLException {
        List<TeacherFacts> facts = facts(connection, " and p.id = ?", teacherId);
        return facts.isEmpty() ? null : facts.get(0);
    }

    /** Masque ou rétablit une fiche dans l'annuaire (administration) ; le motif reste interne. */
    void setHidden(UUID adminId, UUID teacherId, boolean hidden, String reason, String requestId) {
        db.transaction("hide directory card", connection -> {
            if (teacher(connection, teacherId) == null) throw HttpError.notFound("Professeur introuvable.");
            FollowerStore.execute(connection, """
                    insert into identity.teacher_profiles (profile_id) values (?) on conflict (profile_id) do nothing
                    """, teacherId);
            FollowerStore.execute(connection, """
                    update identity.teacher_profiles
                    set directory_hidden_at = case when ? then coalesce(directory_hidden_at, now()) end,
                        directory_hidden_by = case when ? then ?::uuid end,
                        directory_hidden_reason = case when ? then nullif(?, '') end,
                        updated_at = now()
                    where profile_id = ?
                    """, hidden, hidden, adminId, hidden, reason, teacherId);
            Map<String, Object> data = new HashMap<>();
            data.put("hidden", hidden);
            data.put("by", adminId.toString());
            data.put("moderation", true);
            db.record(connection, "identity.directory_visibility_changed", "account", teacherId, null, requestId, data);
            return null;
        });
    }

    // ---- Demandes ----

    /** Nouvelle demande d'un élève autonome (règles de TeacherRequestRules.checkCreate). */
    RequestRow create(Account learner, UUID teacherId, String message, String requestId) {
        return db.transaction("create teacher request", connection -> {
            Account locked = identities.lockOrNull(connection, learner.id());
            String languageId = TeacherRequestRules.learnerLanguage(locked);
            expire(connection, " and r.learner_id = ?", requestId, learner.id());
            // Le professeur est verrouillé : 20 demandes en attente au plus, même avec des envois simultanés.
            lock(connection, "profiles", teacherId);
            TeacherRequestRules.checkCreate(locked, exists(connection,
                    "select 1 from identity.teacher_requests where learner_id = ? and status = 'pending'", learner.id()),
                    FollowerStore.count(connection, """
                            select count(*) from identity.teacher_requests
                            where learner_id = ? and created_at > now() - interval '30 days'
                            """, learner.id()), teacher(connection, teacherId), languageId);
            UUID id = UUID.randomUUID();
            FollowerStore.execute(connection, """
                    insert into identity.teacher_requests (id, learner_id, teacher_id, language_id, message, expires_at)
                    values (?, ?, ?, ?, ?, now() + interval '7 days')
                    """, id, learner.id(), teacherId, languageId, message);
            RequestRow row = find(connection, id);
            event(connection, "identity.teacher_request_created", row, null, requestId);
            return row;
        });
    }

    /** Demandes vues par l'appelant : élève (les siennes), professeur (reçues), administration (toutes). */
    List<RequestRow> list(Account caller, String status) {
        StringBuilder where = new StringBuilder(" where true");
        List<Object> values = new ArrayList<>();
        if (caller.is("learner")) {
            where.append(" and r.learner_id = ?");
            values.add(caller.id());
        } else if (caller.is("teacher")) {
            where.append(" and r.teacher_id = ?");
            values.add(caller.id());
        }
        if (status != null) {
            where.append(" and (case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status end) = ?");
            values.add(status);
        }
        return db.read("list teacher requests", connection -> list(connection,
                where + " order by r.created_at desc, r.id limit " + LIST_LIMIT, values.toArray()));
    }

    RequestRow find(UUID id) {
        return db.read("read teacher request", connection -> find(connection, id));
    }

    /**
     * Acceptation par le professeur : rattachement de l'élève (correcteur désigné clos, teacher_assigned avec
     * source « request »), demande acceptée. Le relais vers Apprentissage suit, hors de la transaction.
     */
    RequestRow accept(Account teacher, UUID id, String requestId) {
        return db.transaction("accept teacher request", connection -> {
            RequestRow request = lockFor(connection, id, teacher.id(), null);
            TeacherRequestRules.checkPending(request.liveStatus());
            Account learner = identities.lockOrNull(connection, request.learnerId());
            lock(connection, "profiles", teacher.id());
            TeacherRequestRules.checkAccept(teacher(connection, teacher.id()), learner);
            // EVO-110 : pas de nouvel élève sans certificat vérifié, une fois le délai passé.
            CertificateStore.requireAcceptsNewLearners(connection, teacher.id(), learner == null ? null : learner.teacherId(),
                    true);
            identities.assignTeacher(connection, teacher.id(), request.learnerId(), teacher.id(), requestId, "request");
            FollowerStore.execute(connection, """
                    update identity.teacher_requests set status = 'accepted', decided_at = now(), decided_by = ?
                    where id = ?
                    """, teacher.id(), id);
            RequestRow row = find(connection, id);
            event(connection, "identity.teacher_request_accepted", row, null, requestId);
            return row;
        });
    }

    RequestRow decline(Account teacher, UUID id, String reason, String message, String requestId) {
        return db.transaction("decline teacher request", connection -> {
            RequestRow request = lockFor(connection, id, teacher.id(), null);
            TeacherRequestRules.checkPending(request.liveStatus());
            FollowerStore.execute(connection, """
                    update identity.teacher_requests
                    set status = 'declined', decline_reason = ?, decline_message = nullif(?, ''), decided_at = now(),
                        decided_by = ?
                    where id = ?
                    """, reason, message, teacher.id(), id);
            RequestRow row = find(connection, id);
            event(connection, "identity.teacher_request_declined", row, reason, requestId);
            return row;
        });
    }

    /** Annulation par l'élève ; rejouée sur une demande déjà annulée : renvoyée telle quelle. */
    RequestRow cancel(Account learner, UUID id, String requestId) {
        return db.transaction("cancel teacher request", connection -> {
            RequestRow request = lockFor(connection, id, null, learner.id());
            if ("cancelled".equals(request.status())) return request;
            TeacherRequestRules.checkPending(request.liveStatus());
            close(connection, request, "cancelled", learner.id(), null, requestId);
            return find(connection, id);
        });
    }

    /** Retrait par l'administration (modération). */
    RequestRow withdraw(Account admin, UUID id, String requestId) {
        return db.transaction("withdraw teacher request", connection -> {
            RequestRow request = find(connection, id);
            if (request == null) throw HttpError.notFound("Demande introuvable.");
            lock(connection, "teacher_requests", id);
            request = find(connection, id);
            if ("withdrawn".equals(request.status())) return request;
            TeacherRequestRules.checkPending(request.liveStatus());
            close(connection, request, "withdrawn", admin.id(), "admin", requestId);
            return find(connection, id);
        });
    }

    /**
     * Demandes en attente retirées d'office (dans la transaction de l'appelant) : professeur désactivé ou qui change
     * de rôle, élève désactivé ou rattaché par l'administration. reason : motif porté par l'événement.
     */
    static int withdrawPending(Connection connection, Database db, UUID accountId, UUID actorId, String reason,
                               String requestId) throws SQLException {
        List<RequestRow> pending = list(connection, """
                 where (r.learner_id = ? or r.teacher_id = ?) and r.status = 'pending'
                 order by r.created_at
                """, accountId, accountId);
        for (RequestRow request : pending) {
            FollowerStore.execute(connection, """
                    update identity.teacher_requests set status = 'withdrawn', decided_at = now(), decided_by = ?
                    where id = ?
                    """, actorId, request.id());
            record(connection, db, "identity.teacher_request_withdrawn", request, reason, requestId);
        }
        return pending.size();
    }

    /** Demandes en attente échues (traitement quotidien) ; renvoie leur nombre. */
    int expire(String requestId) {
        return db.transaction("expire teacher requests", connection -> expire(connection, "", requestId));
    }

    private int expire(Connection connection, String condition, String requestId, Object... values) throws SQLException {
        List<RequestRow> stale = list(connection, " where r.status = 'pending' and r.expires_at <= now()" + condition
                + " order by r.created_at", values);
        for (RequestRow request : stale) {
            FollowerStore.execute(connection, """
                    update identity.teacher_requests set status = 'expired', decided_at = now() where id = ?
                    """, request.id());
            event(connection, "identity.teacher_request_expired", request, null, requestId);
        }
        return stale.size();
    }

    /**
     * Acceptations dont le relais vers Apprentissage reste à faire (30 derniers jours). Une demande dont l'élève a
     * changé de professeur depuis est close sans relais.
     */
    List<Handover> pendingHandovers(int limit) {
        return db.transaction("list pending handovers", connection -> {
            FollowerStore.execute(connection, """
                    update identity.teacher_requests r set handover_at = now()
                    where r.status = 'accepted' and r.handover_at is null
                      and not exists (select 1 from identity.profiles p where p.id = r.learner_id and p.teacher_id = r.teacher_id)
                    """);
            List<Handover> handovers = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select id, learner_id, teacher_id from identity.teacher_requests
                    where status = 'accepted' and handover_at is null and decided_at > now() - interval '30 days'
                    order by decided_at limit ?
                    """)) {
                query.setInt(1, limit);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        handovers.add(new Handover(rows.getObject("id", UUID.class),
                                rows.getObject("learner_id", UUID.class), rows.getObject("teacher_id", UUID.class)));
                    }
                }
            }
            return handovers;
        });
    }

    /**
     * Relais vers Apprentissage (§8.6) : POST /v1/internal/learning/handover { learnerId, teacherId, requestId }, au
     * nom de l'acteur. Apprentissage soumet le contrat en vigueur au professeur (pending_teacher), une seule fois par
     * demande. Renvoie vrai s'il a abouti (handover_at posé) ; sinon le traitement quotidien le rejoue.
     */
    boolean handover(UUID actorId, Handover handover, String requestId) {
        int status;
        try {
            status = relay(actorId, handover, requestId);
        } catch (WebApplicationException error) {
            status = error.getResponse().getStatus();
        }
        if (status == 200 || status == 201) {
            handedOver(handover.requestId());
            return true;
        }
        LOG.warnf("Teacher request handover not done (HTTP %d): replayed by the daily job", status);
        return false;
    }

    /** Appel HTTP du relais ; renvoie le statut. */
    int relay(UUID actorId, Handover handover, String requestId) {
        return services.exchange(learningUrl, "/v1/internal/learning/handover", "POST", actorId,
                Map.of("learnerId", handover.learnerId().toString(), "teacherId", handover.teacherId().toString(),
                        "requestId", handover.requestId().toString()), "", "", false, requestId).status();
    }

    /** Relais abouti chez Apprentissage. */
    void handedOver(UUID id) {
        db.transaction("record handover", connection -> FollowerStore.execute(connection, """
                update identity.teacher_requests set handover_at = now()
                where id = ? and status = 'accepted' and handover_at is null
                """, id));
    }

    /** Demandes en attente d'un professeur (cloche), dont celles qui attendent depuis plus de 5 jours. */
    record Counts(int pending, int overdue) {}

    Counts counts(UUID teacherId) {
        return db.read("count teacher requests", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*), count(*) filter (where created_at < now() - interval '5 days')
                    from identity.teacher_requests
                    where teacher_id = ? and status = 'pending' and expires_at > now()
                    """)) {
                query.setObject(1, teacherId);
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    return new Counts(rows.getInt(1), rows.getInt(2));
                }
            }
        });
    }

    // ---- Effacement (EVO-049, §9) ----

    /**
     * Efface les demandes d'un compte supprimé (élève ou professeur) ; celles en attente d'un professeur supprimé
     * émettent d'abord teacher_request_withdrawn (reason « erasure ») pour prévenir l'élève. Vide le motif de
     * masquage de la fiche.
     */
    static Map<String, Object> erase(Connection connection, Database db, UUID userId, String requestId)
            throws SQLException {
        Map<String, Object> counts = new LinkedHashMap<>();
        for (RequestRow request : list(connection, " where r.teacher_id = ? and r.status = 'pending'", userId)) {
            record(connection, db, "identity.teacher_request_withdrawn", request, "erasure", requestId);
        }
        counts.put("teacherRequests", FollowerStore.execute(connection,
                "delete from identity.teacher_requests where learner_id = ? or teacher_id = ?", userId, userId));
        counts.put("directoryModeration", FollowerStore.execute(connection, """
                update identity.teacher_profiles
                set directory_hidden_reason = null
                where profile_id = ? and directory_hidden_reason is not null
                """, userId));
        return counts;
    }

    // ---- Interne ----

    private void close(Connection connection, RequestRow request, String status, UUID actorId, String reason,
                       String requestId) throws SQLException {
        FollowerStore.execute(connection, """
                update identity.teacher_requests set status = ?, decided_at = now(), decided_by = ? where id = ?
                """, status, actorId, request.id());
        event(connection, "identity.teacher_request_" + status, request, reason, requestId);
    }

    private void event(Connection connection, String type, RequestRow request, String reason, String requestId)
            throws SQLException {
        record(connection, db, type, request, reason, requestId);
    }

    private static void record(Connection connection, Database db, String type, RequestRow request, String reason,
                               String requestId) throws SQLException {
        Map<String, Object> data = new HashMap<>();
        data.put("requestId", request.id().toString());
        data.put("learnerId", request.learnerId().toString());
        data.put("teacherId", request.teacherId().toString());
        if (reason != null) data.put("reason", reason);
        db.record(connection, type, "teacher_request", request.id(), request.learnerId(), requestId, data);
    }

    /** Verrouille une demande du professeur ou de l'élève ; 404 pour la demande d'un autre compte. */
    private RequestRow lockFor(Connection connection, UUID id, UUID teacherId, UUID learnerId) throws SQLException {
        try (PreparedStatement lock = connection.prepareStatement(
                "select learner_id, teacher_id from identity.teacher_requests where id = ? for update")) {
            lock.setObject(1, id);
            try (ResultSet rows = lock.executeQuery()) {
                boolean own = rows.next()
                        && (teacherId == null || teacherId.equals(rows.getObject("teacher_id", UUID.class)))
                        && (learnerId == null || learnerId.equals(rows.getObject("learner_id", UUID.class)));
                if (!own) throw HttpError.notFound("Demande introuvable.");
            }
        }
        return find(connection, id);
    }

    private static RequestRow find(Connection connection, UUID id) throws SQLException {
        List<RequestRow> rows = list(connection, " where r.id = ?", id);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /** Verrouille une ligne (profiles ou teacher_requests) jusqu'à la fin de la transaction. */
    private static void lock(Connection connection, String table, UUID id) throws SQLException {
        String sql = "profiles".equals(table)
                ? "select 1 from identity.profiles where id = ? for update"
                : "select 1 from identity.teacher_requests where id = ? for update";
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            query.setObject(1, id);
            query.executeQuery().close();
        }
    }

    private static boolean exists(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            FollowerStore.bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next();
            }
        }
    }

    private static List<RequestRow> list(Connection connection, String condition, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(SELECT + condition)) {
            FollowerStore.bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                List<RequestRow> list = new ArrayList<>();
                while (rows.next()) {
                    list.add(new RequestRow(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                            rows.getObject("teacher_id", UUID.class), rows.getString("language_id"),
                            rows.getString("message"), rows.getString("status"), rows.getString("live_status"),
                            rows.getString("decline_reason"), rows.getString("decline_message"),
                            rows.getObject("created_at", OffsetDateTime.class),
                            rows.getObject("expires_at", OffsetDateTime.class),
                            rows.getObject("decided_at", OffsetDateTime.class), rows.getObject("decided_by", UUID.class),
                            rows.getObject("handover_at", OffsetDateTime.class), rows.getString("learner_name"),
                            rows.getString("learner_photo"), rows.getString("teacher_name"),
                            rows.getString("teacher_photo")));
                }
                return list;
            }
        }
    }

    private static List<TeacherFacts> facts(Connection connection, String condition, Object... values)
            throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(FACTS + condition + " order by p.id")) {
            FollowerStore.bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                List<TeacherFacts> facts = new ArrayList<>();
                while (rows.next()) {
                    facts.add(new TeacherFacts(rows.getObject("id", UUID.class), rows.getString("display_name"),
                            rows.getString("photo_url"), rows.getString("bio"), rows.getString("status"),
                            rows.getBoolean("deletion_open"), rows.getObject("onboarded_at", OffsetDateTime.class),
                            rows.getObject("accepting_new_students", Boolean.class),
                            rows.getString("course_creation_mode"), IdentityStore.texts(rows.getArray("languages")),
                            IdentityStore.texts(rows.getArray("levels")), rows.getObject("max_learners", Integer.class),
                            rows.getObject("grading_delay_hours", Integer.class), rows.getInt("active_learners"),
                            rows.getInt("pending_requests"), rows.getObject("directory_hidden_at", OffsetDateTime.class),
                            rows.getString("directory_hidden_reason"), rows.getObject("created_at", OffsetDateTime.class),
                            rows.getBoolean("test_account"), rows.getInt("review_count"), rows.getLong("review_total"),
                            school(rows), rows.getBoolean("directory_listed"),
                            CertificateStore.qualification(rows, "teacher")));
                }
                return facts;
            }
        }
    }

    /** École active du professeur pour l'annuaire (EVO-105), logo seulement s'il est une adresse servie valide. */
    private static DirectoryResource.DirectorySchool school(ResultSet rows) throws SQLException {
        UUID id = rows.getObject("school_id", UUID.class);
        if (id == null) return null;
        String logo = rows.getString("school_logo");
        return new DirectoryResource.DirectorySchool(id, rows.getString("school_name"),
                AccountRules.validPhotoUrl(logo) ? logo : null, rows.getString("school_color"));
    }
}
