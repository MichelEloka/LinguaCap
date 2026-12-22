package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Array;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.AdminUserResource.AdminUser;
import org.linguacap.identity.AdminUserResource.AdminUserDetail;
import org.linguacap.identity.AdminUserResource.Assignment;
import org.linguacap.identity.IdentityResource.Profile;
import org.linguacap.identity.IdentityResource.TeacherProfile;
import org.linguacap.identity.IdentityResource.TeacherProfileRequest;

/** Comptes, rattachements, correcteurs et permissions du schéma identity. */
@ApplicationScoped
class IdentityStore {
    /** Compte et sa demande de suppression ouverte (au plus une, account_deletions_open_idx) : lu à chaque /v1/me. */
    private static final String ACCOUNT = """
            select p.id, p.display_name, p.role, p.teacher_id, p.status, p.last_seen_at, p.language_id,
                   p.email, p.bio, p.photo_id, p.photo_url, p.tester, p.test_account, p.admin_rank, p.self_deactivated_at,
                   p.native_language, p.ads_enabled, p.under_15,
                   p.phone, p.phone_pending, p.phone_verified_at,
                   coalesce((select array_agg(r.right_name || ':' || r.granted::text) from identity.account_rights r
                             where r.profile_id = p.id), '{}') as right_overrides,
                   d.id as deletion_id, d.status as deletion_status, d.scheduled_for as deletion_scheduled_for,
                   d.requested_by_role as deletion_requested_by,
                   coalesce((select array_agg(t.document || ':' || t.version) from identity.terms_acceptances t
                             where t.user_id = p.id), '{}') as acceptances,
                   coalesce(array_agg(pe.permission order by pe.permission)
                            filter (where pe.permission is not null), '{}') as permissions
            from identity.profiles p
            left join identity.permissions pe on pe.profile_id = p.id
            left join identity.account_deletions d
                   on d.user_id = p.id and d.status in ('scheduled', 'waiting', 'processing', 'failed')
            where p.id = ?
            group by p.id, d.id
            """;

    private static final String ADMIN_USERS = """
            select p.id, p.display_name, p.role, p.status, p.teacher_id, t.display_name as teacher_name, p.language_id,
                   r.reviewer_id, case when rp.admin_rank = 'super' then 'L’équipe LinguaKlar' else rp.display_name end as reviewer_name, p.created_at, p.last_seen_at, p.disabled_at,
                   coalesce(p.email, i.email) as email, p.bio, p.photo_url, p.tester, p.test_account, p.tester_since,
                   i.created_at as invited_at, i.accepted_at as activated_at, p.admin_rank, p.self_deactivated_at,
                   p.ads_enabled, p.phone, p.phone_verified_at,
                   coalesce((select array_agg(r.right_name || ':' || r.granted::text) from identity.account_rights r
                             where r.profile_id = p.id), '{}') as right_overrides,
                   coalesce(array_agg(pe.permission order by pe.permission)
                            filter (where pe.permission is not null), '{}') as permissions
            from identity.profiles p
            left join identity.profiles t on t.id = p.teacher_id
            left join identity.reviewer_assignments r on r.learner_id = p.id and r.ended_at is null
            left join identity.profiles rp on rp.id = r.reviewer_id
            left join identity.invitations i on i.invited_user_id = p.id and i.accepted_at is not null
            left join identity.permissions pe on pe.profile_id = p.id
            where %s
            group by p.id, t.display_name, r.reviewer_id, rp.display_name, rp.admin_rank, i.email, i.created_at, i.accepted_at
            order by p.display_name, p.id
            """;

    @Inject Database db;

    Account findAccount(UUID id) {
        return db.read("read account", connection -> findAccount(connection, id));
    }

    /** Met à jour la dernière activité au plus toutes les cinq minutes. */
    void touch(UUID id) {
        db.read("record activity", connection -> {
            try (PreparedStatement statement = connection.prepareStatement("""
                    update identity.profiles set last_seen_at = now()
                    where id = ? and (last_seen_at is null or last_seen_at < now() - interval '5 minutes')
                    """)) {
                statement.setObject(1, id);
                return statement.executeUpdate();
            }
        });
    }

    /**
     * Crée le profil prévu par une invitation valide lors de la première connexion vérifiée. Un élève reçoit la langue
     * de son invitation, à défaut la première langue de son professeur référent ; sinon il la choisira lui-même.
     * Une invitation née d'une inscription publique (EVO-016) crée un compte « pending » : la demande passe à
     * awaiting_approval, les textes acceptés sont recopiés, et l'événement account_activated attend la validation.
     * Avec l'accès immédiat (EVO-095), le compte est créé « active » et l'événement part aussitôt ; la demande reste
     * à examiner.
     * L'invitation d'un testeur (EVO-058) crée un compte de test, lui-même testeur depuis son activation.
     */
    Account activate(UUID id, String verifiedEmail, String requestId) {
        return db.transaction("activate invitation", connection -> {
            UUID invitationId;
            String displayName;
            String role;
            UUID teacherId;
            UUID invitedBy;
            String languageId;
            UUID signupRequestId;
            boolean under15;
            boolean testAccount;
            UUID schoolId;
            try (PreparedStatement statement = connection.prepareStatement("""
                    select i.id, i.display_name, i.role, i.teacher_id, i.invited_by, i.language_id, i.signup_request_id,
                           i.under_15, i.test_account, i.school_id, s.status as signup_status
                    from identity.invitations i
                    left join identity.signup_requests s on s.id = i.signup_request_id
                    where i.email = ? and i.accepted_at is null and i.cancelled_at is null and i.expires_at > now()
                        and (i.invited_user_id is null or i.invited_user_id = ?)
                    for update of i
                    """)) {
                statement.setString(1, verifiedEmail);
                statement.setObject(2, id);
                try (ResultSet rows = statement.executeQuery()) {
                    if (!rows.next()) return findAccount(connection, id);
                    invitationId = rows.getObject("id", UUID.class);
                    displayName = rows.getString("display_name");
                    role = rows.getString("role");
                    teacherId = rows.getObject("teacher_id", UUID.class);
                    invitedBy = rows.getObject("invited_by", UUID.class);
                    languageId = rows.getString("language_id");
                    signupRequestId = rows.getObject("signup_request_id", UUID.class);
                    under15 = rows.getBoolean("under_15");
                    testAccount = rows.getBoolean("test_account");
                    schoolId = rows.getObject("school_id", UUID.class);
                    // Inscription close (expirée, retirée, refusée) : le lien ne crée plus de compte.
                    if (signupRequestId != null && !"email_pending".equals(rows.getString("signup_status"))) {
                        return findAccount(connection, id);
                    }
                }
            }
            boolean signup = signupRequestId != null;
            // Accès immédiat (EVO-095) : l'inscription vérifiée ouvre le compte sans attendre l'administration.
            boolean immediate = signup && signupSettings(connection, false).immediateAccess();
            if (!"learner".equals(role)) {
                languageId = null;
            } else if (languageId == null && teacherId != null) {
                List<String> teacherLanguages = teacherLanguages(connection, teacherId);
                languageId = teacherLanguages.isEmpty() ? null : teacherLanguages.get(0);
            }
            // EVO-134 : compte invité par un professeur, une école, un élève ou un testeur : il attend la validation de
            // l'administration, sans professeur référent ni école tant qu'elle n'est pas donnée.
            String review = InvitationReviewRules.kind(signup, role, inviterRole(connection, invitedBy), testAccount,
                    schoolId);
            db.setActor(connection, invitedBy);
            try (PreparedStatement insert = connection.prepareStatement("""
                    insert into identity.profiles (id, display_name, role, teacher_id, language_id, email, status, under_15,
                                                   tester, test_account, tester_since)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, case when ? then now() end)
                    on conflict (id) do nothing
                    """)) {
                insert.setObject(1, id);
                insert.setString(2, displayName);
                insert.setString(3, role);
                insert.setObject(4, review == null ? teacherId : null);
                insert.setString(5, languageId);
                insert.setString(6, verifiedEmail);
                insert.setString(7, signup && !immediate || review != null ? "pending" : "active");
                insert.setBoolean(8, under15 && "learner".equals(role));
                insert.setBoolean(9, testAccount);
                insert.setBoolean(10, testAccount);
                insert.setBoolean(11, testAccount);
                insert.executeUpdate();
            }
            // Suiveur (EVO-022) : les liens invités par cette invitation lui sont rattachés ; son accord reste attendu.
            if ("follower".equals(role)) FollowerStore.attach(connection, invitationId, id);
            try (PreparedStatement accept = connection.prepareStatement("""
                    update identity.invitations set invited_user_id = ?, accepted_at = now() where id = ?
                    """)) {
                accept.setObject(1, id);
                accept.setObject(2, invitationId);
                accept.executeUpdate();
            }
            if (signup) {
                List<String> taught = SignupStore.verified(connection, signupRequestId, id, immediate);
                db.record(connection, "identity.signup_verified", "signup_request", signupRequestId, null, requestId,
                        Map.of("role", role, "immediate", immediate));
                if (immediate) {
                    SignupStore.open(connection, db, id, role, languageId, taught, invitationId, requestId);
                    // Intention d'école de l'inscription (EVO-098), appliquée à l'ouverture du compte.
                    SchoolStore.applyIntent(connection, db, this, signupRequestId, id, requestId);
                }
                return findAccount(connection, id);
            }
            if (review != null) {
                InvitationReviewStore.open(connection, db, invitationId, id, verifiedEmail, displayName, role, languageId,
                        review, invitedBy, schoolId, requestId);
                return findAccount(connection, id);
            }
            opened(connection, id, new Invited(invitationId, role, teacherId, invitedBy, languageId, schoolId, testAccount),
                    null, null, requestId);
            return findAccount(connection, id);
        });
    }

    /** Ce qu'une invitation prévoit pour le compte qu'elle ouvre (rôle, référent, auteur, langue, école, test). */
    record Invited(UUID invitationId, String role, UUID teacherId, UUID invitedBy, String languageId, UUID schoolId,
                   boolean testAccount) {}

    /**
     * Compte ouvert par une invitation : à l'activation du lien, ou à la validation par l'administration d'un compte
     * invité qui l'attendait (EVO-134 : source « invitation », by l'administrateur). identity.account_activated part,
     * l'élève entre dans l'école de son invitation ou de son référent, le professeur invité par une école en devient
     * membre, le professeur reçoit le rappel de son certificat, le compte de test devient testeur.
     */
    void opened(Connection connection, UUID id, Invited invited, String source, UUID by, String requestId)
            throws SQLException {
        String role = invited.role();
        UUID teacherId = invited.teacherId();
        UUID schoolId = invited.schoolId();
        UUID invitationId = invited.invitationId();
        Map<String, Object> data = new HashMap<>();
        data.put("invitationId", invitationId == null ? null : invitationId.toString());
        data.put("role", role);
        data.put("teacherId", teacherId == null ? null : teacherId.toString());
        data.put("languageId", invited.languageId());
        if (source != null) {
            data.put("source", source);
            data.put("by", by == null ? null : by.toString());
        }
        db.record(connection, "identity.account_activated", "account", id,
                "learner".equals(role) ? id : null, requestId, data);
        // Élève invité par un professeur de son école (EVO-098) : il y entre, son référent restant l'inviteur.
        if (schoolId != null && "learner".equals(role)) {
            SchoolStore.applyInvitation(connection, db, this, schoolId, id, teacherId, requestId);
        }
        // EVO-103 : l'élève invité par un professeur d'une école entre dans cette école avec lui.
        if ("learner".equals(role) && teacherId != null) {
            SchoolStore.followReferent(connection, db, this, id, null, teacherId,
                    invited.invitedBy() == null ? id : invited.invitedBy(), requestId);
        }
        // EVO-104 : professeur invité par le principal d'une école, compte ouvert directement membre de l'école.
        if (schoolId != null && "teacher".equals(role) && invitationId != null) {
            SchoolInvitationStore.activated(connection, db, this, invitationId, id, requestId);
        }
        // EVO-110 : un professeur arrivé sans certificat reçoit aussitôt le rappel « Ajoutez votre certificat ».
        if ("teacher".equals(role)) CertificateStore.welcomeTeacher(connection, db, id, requestId);
        // EVO-142 : l'élève rattaché à un professeur sans titre est prévenu (« Professeur en attente de certificat »).
        if ("learner".equals(role) && teacherId != null) {
            CertificateStore.noticePendingTitle(connection, db, id, teacherId, requestId);
        }
        // Invité d'un testeur (EVO-058) : compte de test et testeur dès l'activation, avec l'avis « Vous êtes testeur ».
        if (invited.testAccount()) {
            db.record(connection, "identity.tester_granted", "account", id, null, requestId, Map.of("by", "invitation"));
        }
    }

    /** Rôle actuel de l'auteur d'une invitation (null : sans auteur, ou compte effacé). */
    private static String inviterRole(Connection connection, UUID invitedBy) throws SQLException {
        if (invitedBy == null) return null;
        try (PreparedStatement query = connection.prepareStatement(
                "select role from identity.profiles where id = ? and status <> 'erased'")) {
            query.setObject(1, invitedBy);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    /**
     * Élèves d'un professeur, ou tous pour l'administration (teacherId null). Un élève qui a désactivé lui-même son
     * compte (EVO-071) n'apparaît plus chez son professeur, ni donc dans sa messagerie. Un professeur voit aussi les
     * élèves de son école active (EVO-098) ; chaque élève porte l'école active dont il est membre (schoolId).
     */
    List<Profile> learners(UUID teacherId) {
        String sql = """
                select p.id, p.display_name, p.role, p.teacher_id, p.language_id, p.bio, p.photo_url,
                       %s as school_id
                from identity.profiles p
                where p.role = 'learner' and p.status in ('active', 'disabled')
                """.formatted(SchoolStore.activeSchoolOf("p.id", "'learner'"))
                + (teacherId == null ? "" : " and p.self_deactivated_at is null and (p.teacher_id = ? or "
                        + SchoolStore.sameSchool("?", "p.id") + ")")
                + " order by p.display_name, p.id";
        return db.read("list learners", connection -> {
            try (PreparedStatement statement = connection.prepareStatement(sql)) {
                if (teacherId != null) {
                    statement.setObject(1, teacherId);
                    statement.setObject(2, teacherId);
                }
                try (ResultSet rows = statement.executeQuery()) {
                    List<Profile> learners = new ArrayList<>();
                    while (rows.next()) {
                        learners.add(new Profile(rows.getObject("id", UUID.class), rows.getString("display_name"),
                                rows.getString("role"), rows.getObject("teacher_id", UUID.class),
                                rows.getString("language_id"), rows.getString("bio"), rows.getString("photo_url"),
                                rows.getObject("school_id", UUID.class)));
                    }
                    return learners;
                }
            }
        });
    }

    /**
     * Comptes de la liste de l'administration : actifs et désactivés par défaut ; un statut explicite (pending, erased…)
     * montre ceux-là seulement.
     */
    List<AdminUser> users(String status) {
        return db.read("list users", connection -> {
            try (PreparedStatement statement = connection.prepareStatement(ADMIN_USERS.formatted(
                    status == null ? "p.status in ('active', 'disabled')" : "p.status = ?"))) {
                if (status != null) statement.setString(1, status);
                try (ResultSet rows = statement.executeQuery()) {
                    List<AdminUser> users = new ArrayList<>();
                    while (rows.next()) users.add(adminUser(rows));
                    return users;
                }
            }
        });
    }

    AdminUserDetail user(UUID id) {
        return db.read("read user", connection -> {
            AdminUser user;
            try (PreparedStatement statement = connection.prepareStatement(ADMIN_USERS.formatted("p.id = ?"))) {
                statement.setObject(1, id);
                try (ResultSet rows = statement.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Compte introuvable.");
                    user = adminUser(rows);
                }
            }
            TeacherProfile teaching = "teacher".equals(user.role()) ? teacherProfile(connection, id) : null;
            // Liens de suivi (EVO-022) : ceux de l'élève, ou les élèves que suit un suiveur ; absents pour les autres rôles.
            List<FollowerResource.FollowerLink> followLinks = "learner".equals(user.role())
                    ? FollowerStore.views(connection, "learner_id", id)
                    : "follower".equals(user.role()) ? FollowerStore.views(connection, "follower_id", id) : null;
            // EVO-102 : échéance d'un élève de moins de 15 ans ; pièce d'identité d'un suiveur.
            MinorStore.Minor minor = "learner".equals(user.role()) ? MinorStore.minor(connection, id) : null;
            IdentityCheckResource.IdentityCheckState identityCheck = "follower".equals(user.role())
                    ? IdentityCheckStore.state(connection, id).view() : null;
            return new AdminUserDetail(user,
                    history(connection, "teacher_assignments", "teacher_id", id),
                    history(connection, "reviewer_assignments", "reviewer_id", id), teaching,
                    DeletionStore.latest(connection, id), followLinks,
                    minor == null ? null : minor.view(OffsetDateTime.now()), identityCheck);
        });
    }

    void updateStatus(UUID callerId, UUID targetId, String status, String requestId) {
        db.transaction("update account status", connection -> {
            Account target = lock(connection, targetId);
            AccountRules.checkStatusChange(callerId, target, status, otherActiveAdmins(connection, target));
            // Une décision de l'administration sur un compte désactivé par la personne le lui reprend (EVO-071).
            if (status.equals(target.status()) && !target.selfDeactivated()) return null;
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.profiles
                    set status = ?, disabled_at = case when ? = 'disabled' then now() else null end,
                        self_deactivated_at = null
                    where id = ?
                    """)) {
                update.setString(1, status);
                update.setString(2, status);
                update.setObject(3, targetId);
                update.executeUpdate();
            }
            db.record(connection, "disabled".equals(status) ? "identity.account_disabled" : "identity.account_enabled",
                    "account", targetId, target.is("learner") ? targetId : null, requestId,
                    Map.of("by", callerId.toString()));
            // Professeur ou élève désactivé : ses demandes de suivi en attente sont retirées (EVO-023).
            if ("disabled".equals(status)) {
                TeacherRequestStore.withdrawPending(connection, db, targetId, callerId, "disabled", requestId);
            }
            return null;
        });
    }

    /**
     * Désactivation de son propre compte (EVO-071) : statut « disabled » daté par la personne, qui le réactive en se
     * reconnectant ; ses demandes de suivi en attente sont retirées comme pour une désactivation par l'administration.
     */
    void selfDeactivate(UUID id, String requestId) {
        db.transaction("deactivate own account", connection -> {
            Account account = lock(connection, id);
            AccountRules.checkSelfDeactivation(account, otherActiveAdmins(connection, account));
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.profiles
                    set status = 'disabled', disabled_at = now(), self_deactivated_at = now()
                    where id = ? and status = 'active'
                    """)) {
                update.setObject(1, id);
                update.executeUpdate();
            }
            db.record(connection, "identity.account_self_deactivated", "account", id, account.is("learner") ? id : null,
                    requestId, Map.of("by", id.toString()));
            TeacherRequestStore.withdrawPending(connection, db, id, id, "disabled", requestId);
            return null;
        });
    }

    /** Réactivation par la personne d'un compte qu'elle avait elle-même désactivé (EVO-071) ; 409 sinon. */
    void reactivate(UUID id, String requestId) {
        db.transaction("reactivate own account", connection -> {
            Account account = lock(connection, id);
            if (!account.selfDeactivated()) {
                throw HttpError.conflict("Ce compte n’est pas désactivé par vous : il ne peut pas être réactivé ainsi.");
            }
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.profiles
                    set status = 'active', disabled_at = null, self_deactivated_at = null
                    where id = ? and status = 'disabled' and self_deactivated_at is not null
                    """)) {
                update.setObject(1, id);
                update.executeUpdate();
            }
            db.record(connection, "identity.account_reactivated", "account", id, account.is("learner") ? id : null,
                    requestId, Map.of("by", id.toString()));
            return null;
        });
    }

    void updateRole(UUID callerId, UUID targetId, String role, String requestId) {
        db.transaction("update account role", connection -> {
            Account target = lock(connection, targetId);
            AccountRules.checkRoleChange(callerId, target, role, otherActiveAdmins(connection, target),
                    learnersOf(connection, targetId));
            if (role.equals(target.role())) return null;
            // Un professeur qui change de rôle quitte son école (EVO-098) ; un principal transmet d'abord son rôle (409).
            if (target.is("teacher")) {
                SchoolStore.leaveOnRoleChange(connection, db, this, targetId, callerId, requestId);
            }
            try (PreparedStatement update = connection.prepareStatement(
                    "update identity.profiles set role = ? where id = ?")) {
                update.setString(1, role);
                update.setObject(2, targetId);
                update.executeUpdate();
            }
            db.record(connection, "identity.role_changed", "account", targetId, null, requestId,
                    Map.of("from", target.role(), "to", role, "by", callerId.toString()));
            if ("teacher".equals(role)) CertificateStore.welcomeTeacher(connection, db, targetId, requestId);
            if (target.is("teacher")) {
                TeacherRequestStore.withdrawPending(connection, db, targetId, callerId, "role_changed", requestId);
            }
            return null;
        });
    }

    void replacePermissions(UUID callerId, UUID targetId, List<String> requested, String requestId) {
        db.transaction("update permissions", connection -> {
            Account target = lock(connection, targetId);
            Set<String> wanted = AccountRules.checkPermissions(target, requested);
            if (wanted.equals(target.permissions())) return null;
            for (String permission : target.permissions()) {
                if (wanted.contains(permission)) continue;
                try (PreparedStatement delete = connection.prepareStatement(
                        "delete from identity.permissions where profile_id = ? and permission = ?")) {
                    delete.setObject(1, targetId);
                    delete.setString(2, permission);
                    delete.executeUpdate();
                }
            }
            for (String permission : wanted) {
                if (target.permissions().contains(permission)) continue;
                try (PreparedStatement insert = connection.prepareStatement("""
                        insert into identity.permissions (profile_id, permission, granted_by) values (?, ?, ?)
                        """)) {
                    insert.setObject(1, targetId);
                    insert.setString(2, permission);
                    insert.setObject(3, callerId);
                    insert.executeUpdate();
                }
            }
            if (target.has("correction") && !wanted.contains("correction")) {
                // Sans la permission Correction, les désignations de correcteur prennent fin immédiatement.
                try (PreparedStatement end = connection.prepareStatement("""
                        update identity.reviewer_assignments set ended_at = now()
                        where reviewer_id = ? and ended_at is null
                        """)) {
                    end.setObject(1, targetId);
                    end.executeUpdate();
                }
            }
            db.record(connection, "identity.permissions_changed", "account", targetId, null, requestId,
                    Map.of("permissions", List.copyOf(wanted), "by", callerId.toString()));
            return null;
        });
    }

    /**
     * Droits d'un compte (EVO-069) : la liste complète des droits voulus remplace les écarts aux droits par défaut.
     * Émet identity.rights_changed { rights (effectifs), by } ; rien ne change : aucun événement.
     */
    void updateRights(Account caller, UUID targetId, List<String> requested, String requestId) {
        db.transaction("update rights", connection -> {
            Account target = lock(connection, targetId);
            if (!AdminRights.sees(caller, target)) throw HttpError.notFound("Compte introuvable.");
            Map<String, Boolean> overrides = AdminRights.checkRightsChange(caller, target, requested);
            if (overrides.equals(target.rightOverrides())) return null;
            writeOverrides(connection, targetId, overrides, caller.id());
            db.record(connection, "identity.rights_changed", "account", targetId, null, requestId,
                    Map.of("rights", List.copyOf(AdminRights.effective(target.role(), target.adminRank(), overrides)),
                            "by", caller.id().toString()));
            return null;
        });
    }

    private static void writeOverrides(Connection connection, UUID profileId, Map<String, Boolean> overrides, UUID by)
            throws SQLException {
        try (PreparedStatement delete = connection.prepareStatement(
                "delete from identity.account_rights where profile_id = ?")) {
            delete.setObject(1, profileId);
            delete.executeUpdate();
        }
        for (Map.Entry<String, Boolean> entry : overrides.entrySet()) {
            try (PreparedStatement insert = connection.prepareStatement("""
                    insert into identity.account_rights (profile_id, right_name, granted, set_by) values (?, ?, ?, ?)
                    """)) {
                insert.setObject(1, profileId);
                insert.setString(2, entry.getKey());
                insert.setBoolean(3, entry.getValue());
                insert.setObject(4, by);
                insert.executeUpdate();
            }
        }
    }

    private static void setRank(Connection connection, UUID profileId, String rank) throws SQLException {
        try (PreparedStatement update = connection.prepareStatement(
                "update identity.profiles set admin_rank = ?, updated_at = now() where id = ?")) {
            update.setString(1, rank);
            update.setObject(2, profileId);
            update.executeUpdate();
        }
    }

    /** Chef administrateur actuel (verrouillé), ou null. */
    private static UUID lockChief(Connection connection) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "select id from identity.profiles where admin_rank = 'chief' for update");
             ResultSet rows = statement.executeQuery()) {
            return rows.next() ? rows.getObject(1, UUID.class) : null;
        }
    }

    /**
     * Nomme (chief) ou destitue (admin) le chef administrateur, par le supra administrateur (EVO-069). Nommer un chef
     * destitue le précédent ; le nouveau rang repart des droits par défaut. Émet identity.admin_rank_changed.
     */
    void updateRank(Account caller, UUID targetId, String rank, String requestId) {
        db.transaction("update admin rank", connection -> {
            Account target = lock(connection, targetId);
            if (!AdminRights.sees(caller, target)) throw HttpError.notFound("Compte introuvable.");
            String wanted = AdminRights.checkRankChange(caller, target, rank);
            if (Objects.equals(wanted, target.adminRank())) return null;
            UUID previous = lockChief(connection);
            if (wanted != null && previous != null && !previous.equals(targetId)) {
                setRank(connection, previous, null);
                writeOverrides(connection, previous, Map.of(), caller.id());
                db.record(connection, "identity.admin_rank_changed", "account", previous, null, requestId,
                        Map.of("from", AdminRights.CHIEF, "to", "admin", "by", caller.id().toString()));
            }
            setRank(connection, targetId, wanted);
            writeOverrides(connection, targetId, Map.of(), caller.id());
            db.record(connection, "identity.admin_rank_changed", "account", targetId, null, requestId,
                    Map.of("from", target.adminRank() == null ? "admin" : target.adminRank(),
                            "to", wanted == null ? "admin" : wanted, "by", caller.id().toString()));
            return null;
        });
    }

    /**
     * Transfert du rôle de supra administrateur (EVO-069) : la cible devient supra administrateur, l'ancien devient
     * chef administrateur (l'ancien chef, s'il n'est pas la cible, redevient administrateur). Seule cette transaction
     * peut retirer le rang « super » (réglage local lingua.super_transfer, vérifié par identity.protect_super_admin).
     */
    void transferSuperAdmin(Account caller, UUID targetId, String confirmEmail, String requestId) {
        db.transaction("transfer super admin", connection -> {
            Account me = lock(connection, caller.id());
            Account target = lock(connection, targetId);
            AdminRights.checkTransfer(me, target, confirmEmail);
            UUID chief = lockChief(connection);
            try (PreparedStatement allow = connection.prepareStatement(
                    "select set_config('lingua.super_transfer', 'on', true)")) {
                allow.executeQuery().close();
            }
            if (chief != null) setRank(connection, chief, null);
            setRank(connection, me.id(), null);
            setRank(connection, targetId, AdminRights.SUPER);
            setRank(connection, me.id(), AdminRights.CHIEF);
            try (PreparedStatement close = connection.prepareStatement(
                    "select set_config('lingua.super_transfer', '', true)")) {
                close.executeQuery().close();
            }
            writeOverrides(connection, targetId, Map.of(), me.id());
            writeOverrides(connection, me.id(), Map.of(), me.id());
            if (chief != null && !chief.equals(targetId)) writeOverrides(connection, chief, Map.of(), me.id());
            db.record(connection, "identity.super_admin_transferred", "account", targetId, null, requestId,
                    Map.of("from", me.id().toString(), "to", targetId.toString()));
            return null;
        });
    }

    /**
     * Amorçage du supra administrateur (EVO-069) : un administrateur actif dont l'adresse vérifiée correspond à celle
     * configurée le devient, s'il n'y en a encore aucun. Renvoie son compte relu s'il l'est devenu, sinon null.
     */
    Account claimSuperAdmin(UUID id, String requestId) {
        return db.transaction("claim super admin", connection -> {
            try (PreparedStatement lockAdmins = connection.prepareStatement(
                    "select id from identity.profiles where role = 'admin' order by id for update")) {
                lockAdmins.executeQuery().close();
            }
            int updated;
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.profiles set admin_rank = 'super', updated_at = now()
                    where id = ? and role = 'admin' and status = 'active'
                      and not exists (select 1 from identity.profiles where admin_rank = 'super')
                    """)) {
                update.setObject(1, id);
                updated = update.executeUpdate();
            }
            if (updated == 0) return null;
            writeOverrides(connection, id, Map.of(), id);
            db.record(connection, "identity.super_admin_claimed", "account", id, null, requestId, Map.of());
            return findAccount(connection, id);
        });
    }

    /**
     * Marquage testeur et compte de test par l'administration (EVO-058) : tester_since posé au passage à testeur (gardé
     * s'il l'était déjà), effacé au retrait. Le passage à testeur émet identity.tester_granted { by: "admin" } (l'avis
     * « Vous êtes testeur » de Suivi) ; tout changement émet identity.testing_changed { tester, testAccount, by } pour
     * l'historique. Rien ne change : aucun événement.
     */
    void updateTesting(UUID callerId, UUID targetId, Boolean requestedTester, Boolean requestedTestAccount,
                       String requestId) {
        db.transaction("update testing", connection -> {
            Account target = lock(connection, targetId);
            AccountRules.checkTestingChange(target, requestedTester, requestedTestAccount);
            boolean tester = requestedTester;
            boolean testAccount = requestedTestAccount;
            if (tester == target.tester() && testAccount == target.testAccount()) return null;
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.profiles
                    set tester = ?, tester_since = case when ? then coalesce(tester_since, now()) end,
                        test_account = ?, updated_at = now()
                    where id = ?
                    """)) {
                update.setBoolean(1, tester);
                update.setBoolean(2, tester);
                update.setBoolean(3, testAccount);
                update.setObject(4, targetId);
                update.executeUpdate();
            }
            if (tester && !target.tester()) {
                db.record(connection, "identity.tester_granted", "account", targetId, null, requestId,
                        Map.of("by", "admin"));
            }
            db.record(connection, "identity.testing_changed", "account", targetId, null, requestId,
                    Map.of("tester", tester, "testAccount", testAccount, "by", callerId.toString()));
            return null;
        });
    }

    /** Publicités d'un compte (EVO-085), réglées par le supra ou le chef administrateur ; rien si la valeur ne change pas. */
    void updateAds(UUID callerId, UUID targetId, boolean enabled, String requestId) {
        db.transaction("update ads", connection -> {
            Account target = lock(connection, targetId);
            if (target.adsEnabled() == enabled) return null;
            try (PreparedStatement update = connection.prepareStatement(
                    "update identity.profiles set ads_enabled = ?, updated_at = now() where id = ?")) {
                update.setBoolean(1, enabled);
                update.setObject(2, targetId);
                update.executeUpdate();
            }
            db.record(connection, "identity.ads_changed", "account", targetId, null, requestId,
                    Map.of("enabled", enabled, "by", callerId.toString()));
            return null;
        });
    }

    /** Réglage général des publicités (EVO-085) : la ligne unique créée par la migration, sinon le réglage par défaut. */
    AdSettings adSettings() {
        return db.read("read ad settings", connection -> adSettings(connection, false));
    }

    static AdSettings adSettings(Connection connection, boolean lock) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "select enabled, disabled_placements, updated_by, updated_at from identity.ad_settings where singleton"
                        + (lock ? " for update" : ""));
             ResultSet rows = statement.executeQuery()) {
            if (!rows.next()) return AdSettings.DEFAULT;
            return new AdSettings(rows.getBoolean("enabled"), Set.copyOf(texts(rows.getArray("disabled_placements"))),
                    rows.getObject("updated_by", UUID.class), rows.getObject("updated_at", OffsetDateTime.class));
        }
    }

    /**
     * Changement partiel du réglage général, déjà contrôlé (AccountRules.checkAdSettingsChange) : sans effet s'il ne
     * change rien ; sinon enregistré avec son auteur et l'événement identity.ad_settings_changed.
     */
    AdSettings updateAdSettings(UUID callerId, Boolean enabled, Map<String, Boolean> placements, String requestId) {
        return db.transaction("update ad settings", connection -> {
            AdSettings current = adSettings(connection, true);
            AdSettings next = current.with(enabled, placements);
            if (next.sameAs(current)) return current;
            List<String> disabled = List.copyOf(new TreeSet<>(next.disabledPlacements()));
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.ad_settings
                       set enabled = ?, disabled_placements = ?, updated_by = ?, updated_at = now()
                     where singleton
                    """)) {
                update.setBoolean(1, next.enabled());
                update.setArray(2, connection.createArrayOf("text", disabled.toArray()));
                update.setObject(3, callerId);
                if (update.executeUpdate() != 1) throw HttpError.unavailable("Le réglage des publicités est introuvable.");
            }
            db.record(connection, "identity.ad_settings_changed", "platform", "ads", null, requestId,
                    Map.of("enabled", next.enabled(), "disabledPlacements", disabled, "by", callerId.toString()));
            return adSettings(connection, false);
        });
    }

    /** Ouverture des inscriptions par rôle (EVO-092) ; les deux rôles ouverts si la ligne manque. */
    SignupSettings signupSettings() {
        return db.read("read signup settings", connection -> signupSettings(connection, false));
    }

    static SignupSettings signupSettings(Connection connection, boolean lock) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "select learner_open, teacher_open, immediate_access, phone_required, updated_by, updated_at"
                        + " from identity.signup_settings where singleton" + (lock ? " for update" : ""));
             ResultSet rows = statement.executeQuery()) {
            if (!rows.next()) return SignupSettings.DEFAULT;
            return new SignupSettings(rows.getBoolean("learner_open"), rows.getBoolean("teacher_open"),
                    rows.getBoolean("immediate_access"), rows.getBoolean("phone_required"),
                    rows.getObject("updated_by", UUID.class), rows.getObject("updated_at", OffsetDateTime.class));
        }
    }

    /**
     * Changement partiel des réglages des inscriptions, déjà contrôlé (AccountRules.checkSignupSettingsChange) : sans
     * effet s'il ne change rien ; sinon enregistré avec son auteur et l'événement identity.signup_settings_changed.
     */
    SignupSettings updateSignupSettings(UUID callerId, SignupSettings.Change change, String requestId) {
        return db.transaction("update signup settings", connection -> {
            SignupSettings current = signupSettings(connection, true);
            SignupSettings next = current.with(change);
            if (next.sameAs(current)) return current;
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.signup_settings
                       set learner_open = ?, teacher_open = ?, immediate_access = ?, phone_required = ?,
                           updated_by = ?, updated_at = now()
                     where singleton
                    """)) {
                update.setBoolean(1, next.learnerOpen());
                update.setBoolean(2, next.teacherOpen());
                update.setBoolean(3, next.immediateAccess());
                update.setBoolean(4, next.phoneRequired());
                update.setObject(5, callerId);
                if (update.executeUpdate() != 1) {
                    throw HttpError.unavailable("Les réglages des inscriptions sont temporairement indisponibles.");
                }
            }
            db.record(connection, "identity.signup_settings_changed", "platform", "signups", null, requestId,
                    Map.of("learner", next.learnerOpen(), "teacher", next.teacherOpen(),
                            "immediateAccess", next.immediateAccess(), "phoneRequired", next.phoneRequired(),
                            "by", callerId.toString()));
            return signupSettings(connection, false);
        });
    }

    /** Comptes de test non effacés (EVO-058) : exclus des indicateurs de l'administration par Suivi. */
    List<UUID> testAccounts() {
        return db.read("list test accounts", connection -> {
            try (PreparedStatement statement = connection.prepareStatement(
                    "select id from identity.profiles where test_account and status <> 'erased' order by id");
                 ResultSet rows = statement.executeQuery()) {
                List<UUID> ids = new ArrayList<>();
                while (rows.next()) ids.add(rows.getObject(1, UUID.class));
                return ids;
            }
        });
    }

    /**
     * Rattachement par l'administration (ou retour à l'autonomie avec teacherId null). Une demande de suivi en attente
     * de l'élève est retirée d'office quand il devient accompagné (EVO-023).
     */
    void assignTeacher(UUID callerId, UUID learnerId, UUID teacherId, String requestId) {
        db.transaction("assign teacher", connection -> {
            // EVO-110 : pas de nouvel élève pour un professeur sans certificat vérifié, une fois son délai passé.
            Account current = lockOrNull(connection, learnerId);
            CertificateStore.requireAcceptsNewLearners(connection, teacherId, current == null ? null : current.teacherId(),
                    false);
            if (assignTeacher(connection, callerId, learnerId, teacherId, requestId, "admin") && teacherId != null) {
                TeacherRequestStore.withdrawPending(connection, db, learnerId, callerId, "assigned", requestId);
            }
            return null;
        });
    }

    /**
     * Rattachement dans la transaction de l'appelant ; source : admin (administration), request (demande de suivi
     * acceptée par le professeur, EVO-023), learner_left ou teacher_left (fin de l'accompagnement, EVO-072), portée par
     * identity.teacher_assigned. Renvoie faux si rien ne change.
     */
    boolean assignTeacher(Connection connection, UUID callerId, UUID learnerId, UUID teacherId, String requestId,
                          String source) throws SQLException {
        return assignTeacher(connection, callerId, learnerId, teacherId, requestId, source, Map.of());
    }

    /**
     * extra : données ajoutées à l'événement (départ d'un professeur de l'école : schoolId, schoolName, cause
     * teacher_left, EVO-106). L'élève suit ensuite son référent dans son école, ou quitte la sienne (EVO-103,
     * SchoolStore.followReferent).
     */
    boolean assignTeacher(Connection connection, UUID callerId, UUID learnerId, UUID teacherId, String requestId,
                          String source, Map<String, Object> extra) throws SQLException {
        Account learner = lockOrNull(connection, learnerId);
        Account teacher = teacherId == null ? null : findAccount(connection, teacherId);
        if (teacherId != null && teacher == null) {
            throw HttpError.badRequest("Le professeur sélectionné est introuvable ou désactivé.");
        }
        AccountRules.checkTeacherAssignment(learner, teacher);
        if (Objects.equals(learner.teacherId(), teacherId)) return false;
        // Un élève encore sans langue reçoit la première langue de son nouveau professeur : il ne la choisit plus.
        String languageId = learner.languageId();
        if (languageId == null && teacherId != null) {
            List<String> teacherLanguages = teacherLanguages(connection, teacherId);
            languageId = teacherLanguages.isEmpty() ? null : teacherLanguages.get(0);
        }
        db.setActor(connection, callerId);
        try (PreparedStatement update = connection.prepareStatement(
                "update identity.profiles set teacher_id = ?, language_id = ? where id = ?")) {
            update.setObject(1, teacherId);
            update.setString(2, languageId);
            update.setObject(3, learnerId);
            update.executeUpdate();
        }
        if (teacherId != null) endReviewer(connection, learnerId);
        Map<String, Object> data = new HashMap<>();
        data.put("teacherId", teacherId == null ? null : teacherId.toString());
        data.put("previousTeacherId", learner.teacherId() == null ? null : learner.teacherId().toString());
        data.put("languageId", languageId);
        data.put("by", callerId.toString());
        data.put("source", source);
        data.putAll(extra);
        db.record(connection, "identity.teacher_assigned", "account", learnerId, learnerId, requestId, data);
        if (learner.is("learner")) {
            SchoolStore.followReferent(connection, db, this, learnerId, learner.teacherId(), teacherId, callerId, requestId);
            // EVO-120 : l'élève quitte les classes personnelles de son ancien professeur seul.
            ClassStore.followReferent(connection, db, learnerId, learner.teacherId(), teacherId, callerId, requestId);
            // EVO-142 : avis du titre de l'ancien professeur oublié (un retour chez lui prévient de nouveau), avis
            // « Professeur en attente de certificat » si le nouveau n'a pas encore son titre.
            if (learner.teacherId() != null) {
                FollowerStore.execute(connection,
                        "delete from identity.teacher_title_notices where learner_id = ? and teacher_id = ?",
                        learnerId, learner.teacherId());
            }
            if (teacherId != null) CertificateStore.noticePendingTitle(connection, db, learnerId, teacherId, requestId);
        }
        return true;
    }

    /**
     * Fin de l'accompagnement (EVO-072) par l'élève (source learner_left) ou par son professeur (teacher_left) : l'élève
     * redevient autonome comme après un retour à l'autonomie par l'administration (historique clos, teacher_assigned
     * sans professeur, l'autre personne prévenue par Suivi). Règles vérifiées sous verrou.
     */
    void endAccompaniment(Account caller, UUID learnerId, String source, String requestId) {
        db.transaction("end accompaniment", connection -> {
            Account learner = lockOrNull(connection, learnerId);
            if ("learner_left".equals(source)) AccountRules.checkLeaveTeacher(learner);
            else AccountRules.checkReleaseLearner(caller, learner);
            assignTeacher(connection, caller.id(), learnerId, null, requestId, source);
            return null;
        });
    }

    void assignReviewer(UUID callerId, UUID learnerId, UUID reviewerId, String requestId) {
        db.transaction("assign reviewer", connection -> {
            Account learner = lockOrNull(connection, learnerId);
            Account reviewer = reviewerId == null ? null : findAccount(connection, reviewerId);
            if (reviewerId != null && reviewer == null) {
                throw HttpError.badRequest("Le correcteur sélectionné est introuvable.");
            }
            AccountRules.checkReviewerAssignment(learner, reviewer);
            UUID current = activeReviewer(connection, learnerId);
            if (Objects.equals(current, reviewerId)) return null;
            endReviewer(connection, learnerId);
            if (reviewerId != null) {
                try (PreparedStatement insert = connection.prepareStatement("""
                        insert into identity.reviewer_assignments (learner_id, reviewer_id, assigned_by) values (?, ?, ?)
                        """)) {
                    insert.setObject(1, learnerId);
                    insert.setObject(2, reviewerId);
                    insert.setObject(3, callerId);
                    insert.executeUpdate();
                }
            }
            Map<String, Object> data = new HashMap<>();
            data.put("reviewerId", reviewerId == null ? null : reviewerId.toString());
            data.put("previousReviewerId", current == null ? null : current.toString());
            data.put("by", callerId.toString());
            db.record(connection, "identity.reviewer_assigned", "account", learnerId, learnerId, requestId, data);
            return null;
        });
    }

    /** Langue maternelle de la personne (EVO-070, valeur vérifiée par AccountRules.checkNativeLanguage). */
    /** Accord à l'analyse d'utilisation (plan des écoles §9) : granted et date de la dernière décision, ou null. */
    record AnalyticsConsent(boolean granted, String decidedAt) {}

    AnalyticsConsent analyticsConsent(UUID accountId) {
        return db.read("read analytics consent", connection -> {
            try (PreparedStatement query = connection.prepareStatement(
                    "select analytics_consent, analytics_consent_at from identity.profiles where id = ?")) {
                query.setObject(1, accountId);
                try (ResultSet rows = query.executeQuery()) {
                    if (!rows.next()) return new AnalyticsConsent(false, null);
                    return new AnalyticsConsent(rows.getBoolean(1), text(rows.getObject(2, OffsetDateTime.class)));
                }
            }
        });
    }

    /** Donne ou retire l'accord (rejoué à l'identique : date inchangée). */
    AnalyticsConsent setAnalyticsConsent(Account caller, boolean granted) {
        db.transaction("set analytics consent", connection -> {
            analyticsConsent(connection, caller.id(), granted, OffsetDateTime.now());
            return null;
        });
        return analyticsConsent(caller.id());
    }

    /** Dans une transaction : décision datée de at, sauf si elle ne change rien. */
    static void analyticsConsent(Connection connection, UUID accountId, boolean granted, OffsetDateTime at)
            throws SQLException {
        try (PreparedStatement update = connection.prepareStatement("""
                update identity.profiles set analytics_consent = ?, analytics_consent_at = ?, updated_at = now()
                where id = ? and status <> 'erased' and (analytics_consent <> ? or analytics_consent_at is null)
                """)) {
            update.setBoolean(1, granted);
            update.setObject(2, at);
            update.setObject(3, accountId);
            update.setBoolean(4, granted);
            update.executeUpdate();
        }
    }

    /**
     * Comptes sans accord à l'analyse d'utilisation (effacés compris) : écartés des indicateurs de l'administration,
     * comme les comptes de test.
     */
    List<UUID> withoutAnalyticsConsent() {
        return db.read("list accounts without analytics consent", connection -> {
            try (PreparedStatement statement = connection.prepareStatement(
                    "select id from identity.profiles where not analytics_consent order by id");
                 ResultSet rows = statement.executeQuery()) {
                List<UUID> ids = new ArrayList<>();
                while (rows.next()) ids.add(rows.getObject(1, UUID.class));
                return ids;
            }
        });
    }

    void chooseNativeLanguage(Account caller, String nativeLanguage) {
        db.transaction("choose native language", connection -> {
            try (PreparedStatement update = connection.prepareStatement(
                    "update identity.profiles set native_language = ? where id = ? and status <> 'erased'")) {
                update.setString(1, nativeLanguage);
                update.setObject(2, caller.id());
                if (update.executeUpdate() == 0) throw HttpError.notFound("Compte introuvable.");
            }
            return null;
        });
    }

    /** Enregistre la langue choisie par un élève autonome (règles vérifiées par AccountRules.checkLanguageChoice). */
    void chooseLanguage(Account learner, String languageId, String requestId) {
        db.transaction("choose language", connection -> {
            String previous;
            try (PreparedStatement statement = connection.prepareStatement(
                    "select language_id, teacher_id from identity.profiles where id = ? for update")) {
                statement.setObject(1, learner.id());
                try (ResultSet rows = statement.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Compte introuvable.");
                    previous = rows.getString("language_id");
                    // Rattachement à un professeur survenu entre-temps : sa langue prévaut.
                    if (rows.getObject("teacher_id", UUID.class) != null) {
                        throw HttpError.forbidden("Votre langue d’apprentissage est choisie par votre professeur référent.");
                    }
                }
            }
            if (languageId.equals(previous)) return null;
            try (PreparedStatement update = connection.prepareStatement(
                    "update identity.profiles set language_id = ? where id = ?")) {
                update.setString(1, languageId);
                update.setObject(2, learner.id());
                update.executeUpdate();
            }
            Map<String, Object> data = new HashMap<>();
            data.put("languageId", languageId);
            data.put("previousLanguageId", previous);
            db.record(connection, "identity.language_chosen", "account", learner.id(), learner.id(), requestId, data);
            return null;
        });
    }

    /**
     * Acceptation des textes juridiques dans la version courante (§7.6) : une ligne par texte et par version, rejouable
     * sans doublon (clé primaire). Renvoie le nombre de lignes ajoutées.
     */
    int acceptTerms(UUID userId, String version) {
        return db.read("record terms acceptance", connection -> {
            try (PreparedStatement insert = connection.prepareStatement("""
                    insert into identity.terms_acceptances (user_id, document, version)
                    values (?, 'terms', ?), (?, 'privacy', ?)
                    on conflict (user_id, document, version) do nothing
                    """)) {
                insert.setObject(1, userId);
                insert.setString(2, version);
                insert.setObject(3, userId);
                insert.setString(4, version);
                return insert.executeUpdate();
            }
        });
    }

    /**
     * Recopie l'adresse vérifiée par Supabase Auth (après une double confirmation de changement). L'adresse n'est
     * pas portée par un événement : elle reste dans Identités, pour la liste de l'administration.
     */
    void recordEmail(UUID id, String verifiedEmail) {
        db.read("record verified email", connection -> {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.profiles set email = lower(btrim(?))
                    where id = ? and email is distinct from lower(btrim(?))
                    """)) {
                update.setString(1, verifiedEmail);
                update.setObject(2, id);
                update.setString(3, verifiedEmail);
                return update.executeUpdate();
            }
        });
    }

    /**
     * Modifications du profil faites par le titulaire pendant la dernière heure (profil et questionnaire du
     * professeur) ; un retrait de photo par l'administration ne compte pas.
     */
    int profileChanges(UUID id) {
        return db.read("count profile changes", connection -> {
            try (PreparedStatement count = connection.prepareStatement("""
                    select count(*) from identity.outbox_events
                    where type in ('identity.profile_updated', 'identity.teacher_profile_updated')
                          and subject_id = ? and occurred_at > now() - interval '1 hour'
                          and not coalesce((data ->> 'moderation')::boolean, false)
                    """)) {
                count.setString(1, id.toString());
                try (ResultSet rows = count.executeQuery()) {
                    rows.next();
                    return rows.getInt(1);
                }
            }
        });
    }

    /**
     * Enregistre la modification du profil (valeurs déjà validées par AccountRules.checkProfileUpdate) ; la photo est
     * celle que Médias a vérifiée et associée. La présentation d'un professeur est aussi celle de son questionnaire.
     */
    void updateProfile(UUID callerId, UUID targetId, AccountRules.ProfileUpdate update, String photoUrl,
                       String requestId) {
        db.transaction("update profile", connection -> {
            Account target = lock(connection, targetId);
            try (PreparedStatement statement = connection.prepareStatement("""
                    update identity.profiles
                    set display_name = coalesce(?, display_name), bio = coalesce(?, bio),
                        photo_id = case when ? then ? else photo_id end,
                        photo_url = case when ? then ? else photo_url end,
                        updated_at = now()
                    where id = ?
                    """)) {
                statement.setString(1, update.displayName());
                statement.setString(2, update.bio());
                statement.setBoolean(3, update.photoChange());
                statement.setObject(4, update.photoId(), Types.OTHER);
                statement.setBoolean(5, update.photoChange());
                statement.setString(6, update.photoChange() ? photoUrl : null);
                statement.setObject(7, targetId);
                statement.executeUpdate();
            }
            if (update.bio() != null && target.is("teacher")) {
                try (PreparedStatement teaching = connection.prepareStatement(
                        "update identity.teacher_profiles set bio = ?, updated_at = now() where profile_id = ?")) {
                    teaching.setString(1, update.bio());
                    teaching.setObject(2, targetId);
                    teaching.executeUpdate();
                }
            }
            Map<String, Object> data = new HashMap<>();
            data.put("fields", update.fields());
            data.put("by", callerId.toString());
            if (update.photoChange()) data.put("photo", update.photoId() == null ? "removed" : "changed");
            db.record(connection, "identity.profile_updated", "account", targetId,
                    target.is("learner") ? targetId : null, requestId, data);
            return null;
        });
    }

    /** Retrait de la photo par l'administration (modération), après son retrait chez Médias. */
    void removePhoto(UUID adminId, UUID targetId, String requestId) {
        db.transaction("remove profile photo", connection -> {
            Account target = lock(connection, targetId);
            if (target.photoId() == null) return null;
            try (PreparedStatement statement = connection.prepareStatement("""
                    update identity.profiles set photo_id = null, photo_url = null, updated_at = now() where id = ?
                    """)) {
                statement.setObject(1, targetId);
                statement.executeUpdate();
            }
            Map<String, Object> data = new HashMap<>();
            data.put("fields", List.of("photo"));
            data.put("photo", "removed");
            data.put("by", adminId.toString());
            data.put("moderation", true);
            db.record(connection, "identity.profile_updated", "account", targetId,
                    target.is("learner") ? targetId : null, requestId, data);
            return null;
        });
    }

    /** Profil enseignant, ou null tant que le professeur n'a pas rempli son questionnaire d'accueil. */
    TeacherProfile teacherProfile(UUID teacherId) {
        return db.read("read teacher profile", connection -> teacherProfile(connection, teacherId));
    }

    private TeacherProfile teacherProfile(Connection connection, UUID teacherId) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                select languages, levels, max_learners, grading_delay_hours, bio, onboarded_at,
                       accepting_new_students, course_creation_mode, directory_listed
                from identity.teacher_profiles where profile_id = ?
                """)) {
            statement.setObject(1, teacherId);
            try (ResultSet rows = statement.executeQuery()) {
                if (!rows.next()) return null;
                return new TeacherProfile(texts(rows.getArray("languages")), texts(rows.getArray("levels")),
                        rows.getObject("max_learners", Integer.class),
                        rows.getObject("grading_delay_hours", Integer.class), rows.getString("bio"),
                        text(rows.getObject("onboarded_at", OffsetDateTime.class)),
                        rows.getObject("accepting_new_students", Boolean.class),
                        rows.getString("course_creation_mode"), rows.getBoolean("directory_listed"));
            }
        }
    }

    /**
     * Questionnaires des professeurs actifs pour les indicateurs (sans identifiant) : les comptes de test en sont exclus
     * ici, Suivi ne pouvant pas les retirer lui-même (EVO-058).
     */
    List<TeacherKpiProfile> teacherKpiProfiles() {
        return db.read("read teacher KPI profiles", connection -> {
            try (PreparedStatement statement = connection.prepareStatement("""
                    select tp.languages, tp.levels, tp.max_learners, tp.grading_delay_hours,
                           tp.accepting_new_students, tp.course_creation_mode
                    from identity.profiles p
                    left join identity.teacher_profiles tp on tp.profile_id = p.id
                    where p.role = 'teacher' and p.status = 'active' and not p.test_account
                    """); ResultSet rows = statement.executeQuery()) {
                List<TeacherKpiProfile> data = new ArrayList<>();
                while (rows.next()) {
                    data.add(new TeacherKpiProfile(texts(rows.getArray("languages")), texts(rows.getArray("levels")),
                            rows.getObject("max_learners", Integer.class),
                            rows.getObject("grading_delay_hours", Integer.class),
                            rows.getObject("accepting_new_students", Boolean.class),
                            rows.getString("course_creation_mode")));
                }
                return data;
            }
        });
    }

    record TeacherKpiProfile(List<String> languages, List<String> levels, Integer maxLearners,
                             Integer gradingDelayHours, Boolean acceptingNewStudents, String courseCreationMode) {}

    /** Langues enseignées par un professeur, dans l'ordre qu'il a indiqué (vide avant son questionnaire). */
    List<String> teacherLanguages(UUID teacherId) {
        return db.read("read teacher languages", connection -> teacherLanguages(connection, teacherId));
    }

    /**
     * Enregistre le questionnaire d'accueil (réponses normalisées par AccountRules.checkTeacherProfile).
     * La première validation horodate onboarded_at ; les suivantes remplacent les réponses.
     */
    void saveTeacherProfile(UUID teacherId, TeacherProfileRequest profile, String requestId) {
        db.transaction("save teacher profile", connection -> {
            boolean onboarding;
            try (PreparedStatement statement = connection.prepareStatement("""
                    select onboarded_at is null as onboarding from identity.teacher_profiles where profile_id = ? for update
                    """)) {
                statement.setObject(1, teacherId);
                try (ResultSet rows = statement.executeQuery()) {
                    onboarding = !rows.next() || rows.getBoolean("onboarding");
                }
            }
            Array languages = connection.createArrayOf("text", profile.languages().toArray());
            Array levels = connection.createArrayOf("text", profile.levels().toArray());
            try (PreparedStatement upsert = connection.prepareStatement("""
                    insert into identity.teacher_profiles
                        (profile_id, languages, levels, max_learners, grading_delay_hours, bio,
                         accepting_new_students, course_creation_mode, directory_listed, onboarded_at, updated_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, coalesce(?::boolean, true), now(), now())
                    on conflict (profile_id) do update set
                        languages = excluded.languages, levels = excluded.levels,
                        max_learners = excluded.max_learners, grading_delay_hours = excluded.grading_delay_hours,
                        bio = excluded.bio,
                        accepting_new_students = coalesce(excluded.accepting_new_students, identity.teacher_profiles.accepting_new_students),
                        course_creation_mode = coalesce(excluded.course_creation_mode, identity.teacher_profiles.course_creation_mode),
                        directory_listed = case when ?::boolean is null then identity.teacher_profiles.directory_listed
                                                else excluded.directory_listed end,
                        onboarded_at = coalesce(identity.teacher_profiles.onboarded_at, now()),
                        updated_at = now()
                    """)) {
                upsert.setObject(1, teacherId);
                upsert.setArray(2, languages);
                upsert.setArray(3, levels);
                upsert.setObject(4, profile.maxLearners(), Types.INTEGER);
                upsert.setObject(5, profile.gradingDelayHours(), Types.INTEGER);
                upsert.setString(6, profile.bio());
                upsert.setObject(7, profile.acceptingNewStudents(), Types.BOOLEAN);
                upsert.setString(8, profile.courseCreationMode());
                // EVO-105 : sans réponse, la présence dans l'annuaire reste celle enregistrée (vraie à la création).
                upsert.setObject(9, profile.directoryListed(), Types.BOOLEAN);
                upsert.setObject(10, profile.directoryListed(), Types.BOOLEAN);
                upsert.executeUpdate();
            } finally {
                languages.free();
                levels.free();
            }
            // Présentation unique : celle du questionnaire est aussi celle de la page « Mon profil ».
            try (PreparedStatement bio = connection.prepareStatement("""
                    update identity.profiles set bio = ?, updated_at = now() where id = ? and bio is distinct from ?
                    """)) {
                bio.setString(1, profile.bio());
                bio.setObject(2, teacherId);
                bio.setString(3, profile.bio());
                bio.executeUpdate();
            }
            Map<String, Object> data = new HashMap<>();
            data.put("languages", profile.languages());
            data.put("levels", profile.levels());
            if (profile.acceptingNewStudents() != null) {
                data.put("acceptingNewStudents", profile.acceptingNewStudents());
                data.put("courseCreationMode", profile.courseCreationMode());
            }
            data.put("maxLearners", profile.maxLearners());
            data.put("gradingDelayHours", profile.gradingDelayHours());
            data.put("onboarding", onboarding);
            if (profile.directoryListed() != null) data.put("directoryListed", profile.directoryListed());
            db.record(connection, "identity.teacher_profile_updated", "account", teacherId, null, requestId, data);
            return null;
        });
    }

    List<String> teacherLanguages(Connection connection, UUID teacherId) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "select languages from identity.teacher_profiles where profile_id = ?")) {
            statement.setObject(1, teacherId);
            try (ResultSet rows = statement.executeQuery()) {
                return rows.next() ? texts(rows.getArray("languages")) : List.of();
            }
        }
    }

    Account findAccount(Connection connection, UUID id) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(ACCOUNT)) {
            statement.setObject(1, id);
            try (ResultSet rows = statement.executeQuery()) {
                if (!rows.next()) return null;
                UUID deletionId = rows.getObject("deletion_id", UUID.class);
                Account.OpenDeletion deletion = deletionId == null ? null : new Account.OpenDeletion(deletionId,
                        rows.getString("deletion_status"), rows.getObject("deletion_scheduled_for", OffsetDateTime.class),
                        rows.getString("deletion_requested_by"));
                return new Account(rows.getObject("id", UUID.class), rows.getString("display_name"),
                        rows.getString("role"), rows.getObject("teacher_id", UUID.class), rows.getString("status"),
                        rows.getObject("last_seen_at", OffsetDateTime.class), Set.copyOf(texts(rows.getArray("permissions"))),
                        rows.getString("language_id"), rows.getString("email"), rows.getString("bio"),
                        rows.getObject("photo_id", UUID.class), rows.getString("photo_url"), deletion,
                        Set.copyOf(texts(rows.getArray("acceptances"))), rows.getBoolean("tester"),
                        rows.getBoolean("test_account"), rows.getString("admin_rank"),
                        overrides(rows.getArray("right_overrides")), rows.getObject("self_deactivated_at", OffsetDateTime.class),
                        rows.getString("native_language"), rows.getBoolean("ads_enabled"), rows.getBoolean("under_15"),
                        new Account.Phone(rows.getString("phone"), rows.getString("phone_pending"),
                                rows.getObject("phone_verified_at", OffsetDateTime.class)));
            }
        }
    }

    /** Date de la demande d'inscription en attente d'un compte « pending » (pour l'état d'accès), ou null. */
    OffsetDateTime signupSubmittedAt(UUID userId) {
        return db.read("read signup submission", connection -> {
            try (PreparedStatement statement = connection.prepareStatement("""
                    select created_at from identity.signup_requests
                    where user_id = ? and status = 'awaiting_approval'
                    order by created_at desc limit 1
                    """)) {
                statement.setObject(1, userId);
                try (ResultSet rows = statement.executeQuery()) {
                    return rows.next() ? rows.getObject(1, OffsetDateTime.class) : null;
                }
            }
        });
    }

    Account lockOrNull(Connection connection, UUID id) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(
                "select id from identity.profiles where id = ? for update")) {
            statement.setObject(1, id);
            try (ResultSet rows = statement.executeQuery()) {
                if (!rows.next()) return null;
            }
        }
        return findAccount(connection, id);
    }

    Account lock(Connection connection, UUID id) throws SQLException {
        Account account = lockOrNull(connection, id);
        if (account == null) throw HttpError.notFound("Compte introuvable.");
        return account;
    }

    /** Verrouille les administrateurs pour qu'au moins l'un d'eux reste actif malgré des modifications simultanées. */
    private long otherActiveAdmins(Connection connection, Account target) throws SQLException {
        if (!target.is("admin")) return 0;
        try (PreparedStatement lock = connection.prepareStatement(
                "select id from identity.profiles where role = 'admin' order by id for update")) {
            lock.executeQuery().close();
        }
        try (PreparedStatement count = connection.prepareStatement("""
                select count(*) from identity.profiles where role = 'admin' and status = 'active' and id <> ?
                """)) {
            count.setObject(1, target.id());
            try (ResultSet rows = count.executeQuery()) {
                rows.next();
                return rows.getLong(1);
            }
        }
    }

    private int learnersOf(Connection connection, UUID teacherId) throws SQLException {
        try (PreparedStatement count = connection.prepareStatement(
                "select count(*) from identity.profiles where teacher_id = ?")) {
            count.setObject(1, teacherId);
            try (ResultSet rows = count.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private UUID activeReviewer(Connection connection, UUID learnerId) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("""
                select reviewer_id from identity.reviewer_assignments where learner_id = ? and ended_at is null
                """)) {
            statement.setObject(1, learnerId);
            try (ResultSet rows = statement.executeQuery()) {
                return rows.next() ? rows.getObject(1, UUID.class) : null;
            }
        }
    }

    /**
     * Fin du correcteur désigné d'un élève qui devient professeur (EVO-111) : identity.reviewer_assigned sans
     * correcteur, comme un retrait par l'administration ; rien sans correcteur désigné.
     */
    void endReviewerOf(Connection connection, UUID learnerId, UUID by, String requestId) throws SQLException {
        UUID current = activeReviewer(connection, learnerId);
        if (current == null) return;
        endReviewer(connection, learnerId);
        Map<String, Object> data = new HashMap<>();
        data.put("reviewerId", null);
        data.put("previousReviewerId", current.toString());
        data.put("by", by.toString());
        data.put("cause", CertificateRules.BECAME_TEACHER);
        db.record(connection, "identity.reviewer_assigned", "account", learnerId, learnerId, requestId, data);
    }

    private void endReviewer(Connection connection, UUID learnerId) throws SQLException {
        try (PreparedStatement end = connection.prepareStatement("""
                update identity.reviewer_assignments set ended_at = now() where learner_id = ? and ended_at is null
                """)) {
            end.setObject(1, learnerId);
            end.executeUpdate();
        }
    }

    private List<Assignment> history(Connection connection, String table, String personColumn, UUID learnerId)
            throws SQLException {
        String sql = """
                select a.%1$s as person_id, case when person.admin_rank = 'super' then 'L’équipe LinguaKlar' else person.display_name end as person_name, a.assigned_by,
                       case when author.admin_rank = 'super' then 'L’équipe LinguaKlar' else author.display_name end as assigned_by_name, a.started_at, a.ended_at
                from identity.%2$s a
                join identity.profiles person on person.id = a.%1$s
                left join identity.profiles author on author.id = a.assigned_by
                where a.learner_id = ?
                order by a.started_at desc, a.id
                """.formatted(personColumn, table);
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setObject(1, learnerId);
            try (ResultSet rows = statement.executeQuery()) {
                List<Assignment> history = new ArrayList<>();
                while (rows.next()) {
                    history.add(new Assignment(rows.getObject("person_id", UUID.class), rows.getString("person_name"),
                            rows.getObject("assigned_by", UUID.class), rows.getString("assigned_by_name"),
                            text(rows.getObject("started_at", OffsetDateTime.class)),
                            text(rows.getObject("ended_at", OffsetDateTime.class))));
                }
                return history;
            }
        }
    }

    private static AdminUser adminUser(ResultSet rows) throws SQLException {
        return new AdminUser(rows.getObject("id", UUID.class), rows.getString("display_name"), rows.getString("email"),
                rows.getString("role"), rows.getString("status"), texts(rows.getArray("permissions")),
                rows.getObject("teacher_id", UUID.class), rows.getString("teacher_name"), rows.getString("language_id"),
                rows.getObject("reviewer_id", UUID.class), rows.getString("reviewer_name"),
                text(rows.getObject("invited_at", OffsetDateTime.class)),
                text(rows.getObject("activated_at", OffsetDateTime.class)),
                text(rows.getObject("last_seen_at", OffsetDateTime.class)),
                text(rows.getObject("created_at", OffsetDateTime.class)),
                text(rows.getObject("disabled_at", OffsetDateTime.class)),
                rows.getString("bio"), rows.getString("photo_url"), rows.getBoolean("tester"),
                rows.getBoolean("test_account"), text(rows.getObject("tester_since", OffsetDateTime.class)),
                rows.getString("admin_rank"), List.copyOf(AdminRights.effective(rows.getString("role"),
                        rows.getString("admin_rank"), overrides(rows.getArray("right_overrides")))),
                "disabled".equals(rows.getString("status")) && rows.getObject("self_deactivated_at") != null,
                rows.getBoolean("ads_enabled"),
                rows.getString("phone"), rows.getString("phone") != null && rows.getObject("phone_verified_at") != null);
    }

    /** Écarts de droits lus sous la forme « droit:true|false » (EVO-069). */
    static Map<String, Boolean> overrides(Array array) throws SQLException {
        Map<String, Boolean> overrides = new HashMap<>();
        for (String item : texts(array)) {
            int colon = item.lastIndexOf(':');
            if (colon > 0) overrides.put(item.substring(0, colon), Boolean.parseBoolean(item.substring(colon + 1)));
        }
        return overrides;
    }

    static List<String> texts(Array array) throws SQLException {
        if (array == null) return List.of();
        try {
            Set<String> values = new LinkedHashSet<>();
            for (Object value : (Object[]) array.getArray()) values.add(String.valueOf(value));
            return List.copyOf(values);
        } finally {
            array.free();
        }
    }

    static String text(OffsetDateTime value) {
        return value == null ? null : value.toString();
    }
}
