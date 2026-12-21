package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * « Devenir professeur » (EVO-111) : demande d'un élève majeur titulaire d'un certificat LinguaKlar B1 ou plus,
 * décidée par l'administration (droit signups.decide). À l'approbation, dans une seule transaction : adhésion d'élève à
 * une école terminée (le principal est prévenu), liens de suivi terminés (les suiveurs sont prévenus), demandes de
 * suivi retirées, correcteur désigné et professeur référent retirés (l'ancien référent est prévenu), rôle professeur
 * (identity.role_changed, cause teacher_application) ; certificats et historique gardés. Les parcours d'élève sont clos
 * ensuite chez Apprentissage (paths_closed_at, rejoué par le traitement quotidien). Événements (sujet
 * teacher_application) : identity.teacher_application_submitted|approved|refused.
 */
@ApplicationScoped
class TeacherApplicationStore {
    static final int LIST_LIMIT = 200;
    static final Set<String> STATUSES = Set.of("pending", "approved", "refused");
    private static final String SELECT = """
            select a.id, a.user_id, a.motivation, a.languages, a.level_code, a.status, a.submitted_at, a.decided_at,
                   a.refusal_reason, a.paths_closed_at, c.code as certificate_code, p.display_name, p.role, p.email,
                   p.photo_url, p.status as user_status,
                   case when d.admin_rank = 'super' then 'L’équipe LinguaKlar' else d.display_name end as decided_by_name
            from identity.teacher_applications a
            join identity.profiles p on p.id = a.user_id
            left join identity.language_certificates c on c.id = a.certificate_id
            left join identity.profiles d on d.id = a.decided_by
            """;

    @Inject Database db;
    @Inject IdentityStore identities;
    @Inject FollowerStore followers;

    record Application(UUID id, UUID userId, String motivation, List<String> languages, String levelCode, String status,
                       OffsetDateTime submittedAt, OffsetDateTime decidedAt, String refusalReason,
                       OffsetDateTime pathsClosedAt, String certificateCode, String displayName, String role,
                       String email, String photoUrl, String userStatus, String decidedByName) {

        TeacherApplicationResource.MyApplication mine(boolean eligible) {
            return new TeacherApplicationResource.MyApplication(id, status, levelCode, certificateCode, motivation,
                    languages, IdentityStore.text(submittedAt), IdentityStore.text(decidedAt), refusalReason, eligible);
        }

        TeacherApplicationResource.AdminApplication admin() {
            return new TeacherApplicationResource.AdminApplication(id,
                    new TeacherApplicationResource.ApplicantUser(userId, displayName, role, email, photoUrl), motivation,
                    languages, levelCode, certificateCode, status, IdentityStore.text(submittedAt),
                    IdentityStore.text(decidedAt), decidedByName, refusalReason);
        }
    }

    /** Meilleur certificat LinguaKlar valide du compte : identifiant et niveau, ou null. */
    record Best(UUID certificateId, String levelCode) {}

    static Best bestLinguaklar(Connection connection, UUID userId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select id, level_code from identity.language_certificates
                where user_id = ? and kind = 'linguaklar' and status = 'valid'
                order by array_position(array['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], level_code) desc, issued_at
                limit 1
                """)) {
            query.setObject(1, userId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? new Best(rows.getObject("id", UUID.class), rows.getString("level_code")) : null;
            }
        }
    }

    Best bestLinguaklar(UUID userId) {
        return db.read("read best certificate", connection -> bestLinguaklar(connection, userId));
    }

    /** Dernière demande du compte, ou null. */
    Application latest(UUID userId) {
        return db.read("read teacher application", connection -> {
            List<Application> found = list(connection, "where a.user_id = ? order by a.submitted_at desc, a.id limit 1",
                    userId);
            return found.isEmpty() ? null : found.get(0);
        });
    }

    /** Dépose la demande (règles de {@link CertificateRules#checkApplication}, vérifiées sous verrou). */
    Application submit(Account caller, String motivation, List<String> languages, Boolean adult,
                       Set<String> openLanguages, String requestId) {
        return db.transaction("submit teacher application", connection -> {
            Account learner = identities.lock(connection, caller.id());
            Best best = bestLinguaklar(connection, caller.id());
            boolean pending = !list(connection, "where a.user_id = ? and a.status = 'pending'", caller.id()).isEmpty();
            CertificateRules.Application checked = CertificateRules.checkApplication(learner, motivation, languages,
                    adult, best == null ? null : best.levelCode(), pending, openLanguages);
            UUID id = UUID.randomUUID();
            FollowerStore.execute(connection, """
                    insert into identity.teacher_applications (id, user_id, motivation, languages, certificate_id,
                        level_code, adult_declared_at)
                    values (?, ?, ?, ?, ?, ?, now())
                    """, id, caller.id(), checked.motivation(),
                    connection.createArrayOf("text", checked.languages().toArray()), best.certificateId(),
                    best.levelCode());
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("applicationId", id.toString());
            data.put("userId", caller.id().toString());
            data.put("levelCode", best.levelCode());
            db.record(connection, "identity.teacher_application_submitted", "teacher_application", id, caller.id(),
                    requestId, data);
            return find(connection, id);
        });
    }

    /** Demandes de l'administration : pending (les plus anciennes d'abord), approved, refused ou all. */
    List<Application> list(String status) {
        return db.read("list teacher applications", connection -> {
            if ("pending".equals(status)) {
                return list(connection, "where a.status = 'pending' and p.status <> 'erased' "
                        + "order by a.submitted_at, a.id limit " + LIST_LIMIT);
            }
            if ("all".equals(status)) {
                return list(connection, "where p.status <> 'erased' order by a.submitted_at desc, a.id limit "
                        + LIST_LIMIT);
            }
            return list(connection, "where a.status = ? and p.status <> 'erased' "
                    + "order by coalesce(a.decided_at, a.submitted_at) desc, a.id limit " + LIST_LIMIT, status);
        });
    }

    int pendingCount() {
        return db.read("count teacher applications", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*) from identity.teacher_applications a join identity.profiles p on p.id = a.user_id
                    where a.status = 'pending' and p.status <> 'erased'
                    """); ResultSet rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        });
    }

    /**
     * Approbation (droit signups.decide vérifié par l'appelant) : le compte devient professeur (voir la classe).
     * 409 si la demande est déjà décidée, si le compte n'est plus un élève actif, si sa suppression est programmée ou
     * si son certificat LinguaKlar B1 ou plus a été retiré entre-temps.
     */
    Application approve(UUID id, UUID adminId, String requestId) {
        return db.transaction("approve teacher application", connection -> {
            Application application = lockPending(connection, id);
            Account learner = identities.lock(connection, application.userId());
            if (!learner.is("learner") || !learner.active() || learner.deletion() != null) {
                throw HttpError.conflict("Ce compte n’est plus un élève actif : la demande ne peut plus être acceptée.");
            }
            Best best = bestLinguaklar(connection, learner.id());
            if (best == null || !CertificateRules.TEACHING_LEVELS.contains(best.levelCode())) {
                throw HttpError.conflict("Le certificat LinguaKlar de cet élève a été retiré : la demande ne peut plus "
                        + "être acceptée.");
            }
            // Dans cet ordre : la sortie de l'école porte la raison became_teacher (pas la fin de l'accompagnement).
            SchoolStore.leaveAsNewTeacher(connection, db, identities, learner.id(), adminId, requestId);
            followers.endForNewTeacher(connection, learner.id(), adminId, requestId);
            TeacherRequestStore.withdrawPending(connection, db, learner.id(), adminId, CertificateRules.BECAME_TEACHER,
                    requestId);
            identities.endReviewerOf(connection, learner.id(), adminId, requestId);
            if (learner.teacherId() != null) {
                identities.assignTeacher(connection, adminId, learner.id(), null, requestId,
                        CertificateRules.BECAME_TEACHER);
            }
            db.setActor(connection, adminId);
            FollowerStore.execute(connection, """
                    update identity.profiles set role = 'teacher', teacher_id = null, language_id = null,
                        under_15 = false, certificate_deadline_at = null
                    where id = ?
                    """, learner.id());
            FollowerStore.execute(connection, """
                    insert into identity.teacher_profiles (profile_id, languages, levels)
                    values (?, ?, ?)
                    on conflict (profile_id) do nothing
                    """, learner.id(), connection.createArrayOf("text", application.languages().toArray()),
                    connection.createArrayOf("text", CertificateRules.teachableBelow(best.levelCode()).toArray()));
            FollowerStore.execute(connection, """
                    update identity.teacher_applications set status = 'approved', decided_at = now(), decided_by = ?
                    where id = ?
                    """, adminId, id);
            Map<String, Object> role = new LinkedHashMap<>();
            role.put("from", "learner");
            role.put("to", "teacher");
            role.put("by", adminId.toString());
            role.put("cause", "teacher_application");
            db.record(connection, "identity.role_changed", "account", learner.id(), null, requestId, role);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("applicationId", id.toString());
            data.put("userId", learner.id().toString());
            data.put("levelCode", best.levelCode());
            data.put("by", adminId.toString());
            db.record(connection, "identity.teacher_application_approved", "teacher_application", id, null, requestId,
                    data);
            return find(connection, id);
        });
    }

    /** Refus avec motif (montré à l'élève et cité dans son avis) ; 409 si la demande est déjà décidée. */
    Application refuse(UUID id, UUID adminId, String reason, String requestId) {
        return db.transaction("refuse teacher application", connection -> {
            Application application = lockPending(connection, id);
            FollowerStore.execute(connection, """
                    update identity.teacher_applications
                    set status = 'refused', decided_at = now(), decided_by = ?, refusal_reason = ?
                    where id = ?
                    """, adminId, reason, id);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("applicationId", id.toString());
            data.put("userId", application.userId().toString());
            data.put("by", adminId.toString());
            data.put("reason", reason);
            db.record(connection, "identity.teacher_application_refused", "teacher_application", id,
                    application.userId(), requestId, data);
            return find(connection, id);
        });
    }

    /** Parcours d'élève clos chez Apprentissage. */
    void pathsClosed(UUID id) {
        db.read("record learner paths closed", connection -> FollowerStore.execute(connection,
                "update identity.teacher_applications set paths_closed_at = now() where id = ? and paths_closed_at is null",
                id));
    }

    /** Demandes approuvées dont les parcours d'élève ne sont pas encore clos (traitement quotidien) : id → compte. */
    Map<UUID, UUID> pathsToClose() {
        return db.read("list learner paths to close", connection -> {
            Map<UUID, UUID> pending = new LinkedHashMap<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select a.id, a.user_id from identity.teacher_applications a
                    join identity.profiles p on p.id = a.user_id
                    where a.status = 'approved' and a.paths_closed_at is null and p.status <> 'erased'
                    order by a.decided_at limit 100
                    """); ResultSet rows = query.executeQuery()) {
                while (rows.next()) pending.put(rows.getObject("id", UUID.class), rows.getObject("user_id", UUID.class));
            }
            return pending;
        });
    }

    Application find(UUID id) {
        return db.read("read teacher application", connection -> find(connection, id));
    }

    static Application find(Connection connection, UUID id) throws SQLException {
        List<Application> found = list(connection, "where a.id = ?", id);
        if (found.isEmpty()) throw HttpError.notFound("Demande introuvable.");
        return found.get(0);
    }

    /**
     * Effacement d'un compte (EVO-049) : ses demandes (E) ; l'auteur d'une décision est vidé (A).
     */
    static Map<String, Object> erase(Connection connection, UUID userId) throws SQLException {
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("teacherApplicationsDecidedBy", FollowerStore.execute(connection,
                "update identity.teacher_applications set decided_by = null where decided_by = ?", userId));
        counts.put("teacherApplications", FollowerStore.execute(connection,
                "delete from identity.teacher_applications where user_id = ?", userId));
        return counts;
    }

    private static Application lockPending(Connection connection, UUID id) throws SQLException {
        try (PreparedStatement lock = connection.prepareStatement(
                "select status from identity.teacher_applications where id = ? for update")) {
            lock.setObject(1, id);
            try (ResultSet rows = lock.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Demande introuvable.");
                if (!"pending".equals(rows.getString(1))) throw HttpError.conflict("Cette demande a déjà été traitée.");
            }
        }
        return find(connection, id);
    }

    private static List<Application> list(Connection connection, String condition, Object... values)
            throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(SELECT + condition)) {
            FollowerStore.bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                List<Application> applications = new ArrayList<>();
                while (rows.next()) {
                    applications.add(new Application(rows.getObject("id", UUID.class),
                            rows.getObject("user_id", UUID.class), rows.getString("motivation"),
                            IdentityStore.texts(rows.getArray("languages")), rows.getString("level_code"),
                            rows.getString("status"), rows.getObject("submitted_at", OffsetDateTime.class),
                            rows.getObject("decided_at", OffsetDateTime.class), rows.getString("refusal_reason"),
                            rows.getObject("paths_closed_at", OffsetDateTime.class), rows.getString("certificate_code"),
                            rows.getString("display_name"), rows.getString("role"), rows.getString("email"),
                            rows.getString("photo_url"), rows.getString("user_status"),
                            rows.getString("decided_by_name")));
                }
                return applications;
            }
        }
    }
}
