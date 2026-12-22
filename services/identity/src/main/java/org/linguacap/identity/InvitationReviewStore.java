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
import org.linguacap.common.HttpError;
import org.linguacap.identity.SignupResource.DecidedBy;
import org.linguacap.identity.SignupResource.InvitedBy;
import org.linguacap.identity.SignupResource.SignupDetail;
import org.linguacap.identity.SignupResource.SignupSummary;

/**
 * Comptes invités validés par l'administration (EVO-134) : {@code identity.invitation_reviews}. La demande naît à
 * l'activation du lien d'invitation (compte « pending », voir {@link IdentityStore#activate}) ; l'administration la voit
 * avec les demandes d'inscription (même file, même droit signups.decide) et la valide ou la refuse. Règles :
 * {@link InvitationReviewRules}.
 */
@ApplicationScoped
class InvitationReviewStore {
    static final String REQUESTED = "identity.invitation_review_requested";
    static final String APPROVED = "identity.invited_account_approved";
    static final String REJECTED = "identity.invited_account_rejected";

    /** Demande, son invitant (nom, rôle ; « L'équipe LinguaKlar » pour le supra administrateur), l'élève suivi, l'école. */
    private static final String VIEW = """
            select r.id, r.invitation_id, r.user_id, r.email, r.display_name, r.role, r.language_id, r.kind, r.invited_by,
                   r.learner_id, r.school_id, r.status, r.decided_by, r.decided_at, r.decision_note, r.created_at,
                   case when ib.admin_rank = 'super' then 'L’équipe LinguaKlar' else ib.display_name end as inviter_name,
                   ib.role as inviter_role, l.display_name as learner_name, s.name as school_name,
                   case when d.admin_rank = 'super' then 'L’équipe LinguaKlar' else d.display_name end as decided_by_name
            from identity.invitation_reviews r
            left join identity.profiles ib on ib.id = r.invited_by
            left join identity.profiles l on l.id = r.learner_id
            left join identity.schools s on s.id = r.school_id
            left join identity.profiles d on d.id = r.decided_by
            """;

    @Inject Database db;
    @Inject IdentityStore identities;
    @Inject DeletionStore deletions;

    /** Demande vue par l'administration et par la personne en attente. */
    record Review(UUID id, UUID invitationId, UUID userId, String email, String displayName, String role,
                  String languageId, String kind, UUID invitedBy, String inviterName, String inviterRole,
                  UUID learnerId, String learnerName, UUID schoolId, String schoolName, String status,
                  UUID decidedBy, String decidedByName, OffsetDateTime decidedAt, String decisionNote,
                  OffsetDateTime createdAt) {

        InvitedBy invitedByView() {
            return new InvitedBy(invitedBy, inviterName, inviterRole, kind, schoolName, learnerName,
                    InvitationReviewRules.invitedByText(kind, inviterRole, inviterName, schoolName));
        }

        /** Forme d'une demande d'inscription (source « invitation ») : adresse vérifiée par le lien, textes à accepter. */
        SignupDetail detail(OffsetDateTime now) {
            return new SignupDetail(id, displayName, email, role, languageId, List.of(), status, true,
                    IdentityStore.text(createdAt), IdentityStore.text(createdAt), IdentityStore.text(decidedAt),
                    InvitationReviewRules.overdue(status, createdAt, now), "", null, null, null, null, userId,
                    decidedBy == null ? null : new DecidedBy(decidedBy, decidedByName), decisionNote, false,
                    InvitationReviewRules.SOURCE, invitedByView());
        }
    }

    // ---- Activation ----

    /**
     * À l'activation d'un compte invité qui attend une validation : la demande est créée, l'événement
     * identity.invitation_review_requested part (l'administration est prévenue). Renvoie l'identifiant de la demande.
     */
    static UUID open(Connection connection, Database db, UUID invitationId, UUID userId, String email, String displayName,
                     String role, String languageId, String kind, UUID invitedBy, UUID schoolId, String requestId)
            throws SQLException {
        UUID learnerId = null;
        if ("follower".equals(role)) {
            try (PreparedStatement query = connection.prepareStatement("""
                    select learner_id from identity.follower_links where invitation_id = ?
                    order by created_at desc limit 1
                    """)) {
                query.setObject(1, invitationId);
                try (ResultSet rows = query.executeQuery()) {
                    if (rows.next()) learnerId = rows.getObject(1, UUID.class);
                }
            }
        }
        // Demande précédente du même compte restée ouverte (lien rejoué) : gardée, rien n'est dupliqué.
        try (PreparedStatement existing = connection.prepareStatement(
                "select id from identity.invitation_reviews where user_id = ? and status = 'awaiting_approval'")) {
            existing.setObject(1, userId);
            try (ResultSet rows = existing.executeQuery()) {
                if (rows.next()) return rows.getObject(1, UUID.class);
            }
        }
        UUID id;
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into identity.invitation_reviews (invitation_id, user_id, email, display_name, role, language_id, kind,
                    invited_by, learner_id, school_id)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning id
                """)) {
            insert.setObject(1, invitationId);
            insert.setObject(2, userId);
            insert.setString(3, AccountRules.normalizeEmail(email));
            insert.setString(4, displayName == null || displayName.isBlank() ? email : displayName.strip());
            insert.setString(5, role);
            insert.setString(6, languageId);
            insert.setString(7, kind);
            insert.setObject(8, invitedBy);
            insert.setObject(9, learnerId);
            insert.setObject(10, schoolId);
            try (ResultSet rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        }
        Map<String, Object> data = new HashMap<>();
        data.put("reviewId", id.toString());
        data.put("role", role);
        data.put("kind", kind);
        data.put("inviterId", invitedBy == null ? null : invitedBy.toString());
        data.put("schoolId", schoolId == null ? null : schoolId.toString());
        db.record(connection, REQUESTED, "invitation_review", id, null, requestId, data);
        return id;
    }

    // ---- Lectures ----

    /** Demandes de validation de la liste de l'administration : ouvertes par défaut, ou un statut. */
    List<SignupSummary> list(String status) {
        if (status != null && !InvitationReviewRules.AWAITING.equals(status) && !"approved".equals(status)
                && !"rejected".equals(status) && !"withdrawn".equals(status)) {
            return List.of();
        }
        return db.read("list invitation reviews", connection -> {
            try (PreparedStatement query = connection.prepareStatement(VIEW
                    + (status == null ? " where r.status = 'awaiting_approval'" : " where r.status = ?")
                    + " order by r.created_at, r.id limit 500")) {
                if (status != null) query.setString(1, status);
                try (ResultSet rows = query.executeQuery()) {
                    OffsetDateTime now = OffsetDateTime.now();
                    List<SignupSummary> list = new ArrayList<>();
                    while (rows.next()) list.add(review(rows).detail(now).summary());
                    return list;
                }
            }
        });
    }

    /** Demande de validation de cet identifiant, ou null (c'est alors peut-être une demande d'inscription). */
    SignupDetail detail(UUID id) {
        return db.read("read invitation review", connection -> {
            Review review = find(connection, "r.id = ?", id);
            return review == null ? null : review.detail(OffsetDateTime.now());
        });
    }

    /** Demande ouverte du compte (page d'attente), ou null. */
    Review pendingOf(UUID userId) {
        return db.read("read pending invitation review", connection ->
                find(connection, "r.user_id = ? and r.status = 'awaiting_approval'", userId));
    }

    /** Demandes ouvertes ({@code toReview}) et, parmi elles, en attente depuis plus de 14 jours. */
    SignupStore.Counts counts() {
        return db.read("count invitation reviews", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*), count(*) filter (where created_at < now() - make_interval(days => ?))
                    from identity.invitation_reviews where status = 'awaiting_approval'
                    """)) {
                query.setInt(1, SignupRules.OVERDUE_DAYS);
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    return new SignupStore.Counts(rows.getInt(1), rows.getInt(2));
                }
            }
        });
    }

    // ---- Décisions ----

    /**
     * Validation : le compte s'ouvre et reçoit ce que l'invitation prévoyait (professeur référent s'il est encore actif,
     * école, adhésion du professeur invité par l'école, liens du suiveur avec 7 jours pour donner son accord, compte de
     * test), comme à une activation ordinaire (identity.account_activated, source invitation) ; puis
     * identity.invited_account_approved (avis à l'invitant et à l'invité).
     */
    SignupStore.Decision approve(UUID adminId, UUID id, String note, String requestId) {
        String decisionNote = SignupRules.checkDecisionNote(note, false);
        return db.transaction("approve invited account", connection -> {
            Review review = lock(connection, id);
            Account profile = identities.lock(connection, review.userId());
            if (!profile.pending() || profile.deletion() != null) {
                throw HttpError.conflict("Ce compte n’attend plus de validation.");
            }
            Invited invited = invited(connection, review);
            UUID teacherId = invited.teacherId();
            if (teacherId != null) {
                Account teacher = identities.findAccount(connection, teacherId);
                // Professeur désactivé ou supprimé depuis l'invitation : l'élève s'ouvre autonome.
                if (teacher == null || !teacher.is("teacher") || !teacher.active() || teacher.deletion() != null) {
                    teacherId = null;
                }
            }
            db.setActor(connection, adminId);
            FollowerStore.execute(connection, """
                    update identity.profiles set status = 'active', teacher_id = ?, updated_at = now() where id = ?
                    """, teacherId, profile.id());
            if ("follower".equals(profile.role())) {
                FollowerStore.execute(connection, """
                        update identity.follower_links set expires_at = greatest(expires_at, now() + interval '7 days')
                        where follower_id = ? and status = 'invited'
                        """, profile.id());
            }
            decide(connection, id, "approved", adminId, decisionNote);
            identities.opened(connection, profile.id(), new IdentityStore.Invited(invited.invitationId(), profile.role(),
                    teacherId, invited.invitedBy(), profile.languageId(), invited.schoolId(), invited.testAccount()),
                    InvitationReviewRules.SOURCE, adminId, requestId);
            db.record(connection, APPROVED, "invitation_review", id, null, requestId, decisionData(review, adminId));
            return new SignupStore.Decision(profile.id(), profile.email(), profile.role(), true);
        });
    }

    /**
     * Refus : les liens de l'invitation sont retirés (liens du suiveur clos, invitation d'école du professeur annulée),
     * le compte est effacé aussitôt (suppression à exécuter par l'appelant) ; identity.invited_account_rejected prévient
     * l'invitant. note : motif interne, requis.
     */
    SignupStore.Rejection reject(UUID adminId, UUID id, String note, String requestId) {
        String decisionNote = SignupRules.checkDecisionNote(note, true);
        return db.transaction("reject invited account", connection -> {
            Review review = lock(connection, id);
            Account profile = identities.lock(connection, review.userId());
            if (!profile.pending()) throw HttpError.conflict("Ce compte n’attend plus de validation.");
            db.setActor(connection, adminId);
            closeLinks(connection, review, adminId);
            decide(connection, id, "rejected", adminId, decisionNote);
            UUID deletionId = deletions.scheduleNow(connection, profile, adminId, "admin", requestId);
            db.record(connection, REJECTED, "invitation_review", id, null, requestId, decisionData(review, adminId));
            Review closed = find(connection, "r.id = ?", id);
            return new SignupStore.Rejection(deletionId, profile.id(), profile.email(), closed.detail(OffsetDateTime.now()));
        });
    }

    /**
     * Retrait par la personne depuis sa page d'attente : demande close, liens retirés, invitant prévenu comme d'un refus
     * (raison withdrawn). Renvoie faux s'il n'y a aucune demande ouverte pour ce compte.
     */
    static boolean withdraw(Connection connection, Database db, UUID userId, String requestId) throws SQLException {
        Review review = find(connection, "r.user_id = ? and r.status = 'awaiting_approval'", userId);
        if (review == null) return false;
        closeLinks(connection, review, userId);
        FollowerStore.execute(connection, """
                update identity.invitation_reviews set status = 'withdrawn', updated_at = now() where id = ?
                """, review.id());
        Map<String, Object> data = decisionData(review, null);
        data.put("reason", "withdrawn");
        db.record(connection, REJECTED, "invitation_review", review.id(), null, requestId, data);
        return true;
    }

    /** Effacement d'un compte (EVO-049) : ses demandes effacées (E) ; invitant, élève suivi et décideur vidés (A). */
    static Map<String, Object> erase(Connection connection, UUID userId) throws SQLException {
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("invitationReviews", FollowerStore.execute(connection,
                "delete from identity.invitation_reviews where user_id = ?", userId));
        FollowerStore.execute(connection,
                "update identity.invitation_reviews set invited_by = null where invited_by = ?", userId);
        FollowerStore.execute(connection,
                "update identity.invitation_reviews set learner_id = null where learner_id = ?", userId);
        FollowerStore.execute(connection,
                "update identity.invitation_reviews set decided_by = null where decided_by = ?", userId);
        return counts;
    }

    /** Traitement quotidien : demandes closes depuis 30 jours effacées. */
    int purge() {
        return db.transaction("purge invitation reviews", connection -> FollowerStore.execute(connection, """
                delete from identity.invitation_reviews
                where status <> 'awaiting_approval' and updated_at < now() - interval '30 days'
                """));
    }

    // ---- Aides ----

    /** Ce que l'invitation prévoyait pour le compte (référent, auteur, école, compte de test). */
    record Invited(UUID invitationId, UUID teacherId, UUID invitedBy, UUID schoolId, boolean testAccount) {}

    private static Invited invited(Connection connection, Review review) throws SQLException {
        if (review.invitationId() != null) {
            try (PreparedStatement query = connection.prepareStatement("""
                    select teacher_id, invited_by, school_id, test_account from identity.invitations where id = ?
                    """)) {
                query.setObject(1, review.invitationId());
                try (ResultSet rows = query.executeQuery()) {
                    if (rows.next()) {
                        return new Invited(review.invitationId(), rows.getObject("teacher_id", UUID.class),
                                rows.getObject("invited_by", UUID.class), rows.getObject("school_id", UUID.class),
                                rows.getBoolean("test_account"));
                    }
                }
            }
        }
        return new Invited(review.invitationId(), null, review.invitedBy(), review.schoolId(),
                InvitationReviewRules.TESTER.equals(review.kind()));
    }

    /** Liens prévus par l'invitation retirés : liens du suiveur clos, invitation d'école du professeur annulée. */
    private static void closeLinks(Connection connection, Review review, UUID by) throws SQLException {
        FollowerStore.execute(connection, """
                update identity.follower_links set status = 'declined', ended_at = now(), ended_reason = 'staff'
                where follower_id = ? and status in ('invited', 'pending_learner')
                """, review.userId());
        if (review.invitationId() != null) {
            FollowerStore.execute(connection, """
                    update identity.school_teacher_invitations set status = 'cancelled', decided_at = now(), decided_by = ?
                    where invitation_id = ? and status = 'pending'
                    """, by, review.invitationId());
        }
    }

    /**
     * Données d'une décision pour Suivi : l'invitant et l'élève suivi sont prévenus. Le nom de l'invité est gardé dans
     * l'événement : un compte refusé est effacé avant que l'avis ne soit rédigé.
     */
    private static Map<String, Object> decisionData(Review review, UUID adminId) {
        Map<String, Object> data = new HashMap<>();
        data.put("reviewId", review.id().toString());
        data.put("userId", review.userId().toString());
        data.put("role", review.role());
        data.put("kind", review.kind());
        data.put("name", review.displayName());
        data.put("inviterId", review.invitedBy() == null ? null : review.invitedBy().toString());
        data.put("learnerId", review.learnerId() == null ? null : review.learnerId().toString());
        data.put("schoolId", review.schoolId() == null ? null : review.schoolId().toString());
        data.put("school", review.schoolName());
        data.put("by", adminId == null ? null : adminId.toString());
        return data;
    }

    private static Review lock(Connection connection, UUID id) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(
                "select status from identity.invitation_reviews where id = ? for update")) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Demande d’inscription introuvable.");
                switch (rows.getString(1)) {
                    case InvitationReviewRules.AWAITING -> { }
                    case "approved" -> throw HttpError.conflict("Cette demande a déjà été validée.");
                    default -> throw HttpError.conflict("Cette demande est close.");
                }
            }
        }
        return find(connection, "r.id = ?", id);
    }

    private static void decide(Connection connection, UUID id, String status, UUID adminId, String note)
            throws SQLException {
        FollowerStore.execute(connection, """
                update identity.invitation_reviews
                set status = ?, decided_by = ?, decided_at = now(), decision_note = ?, updated_at = now()
                where id = ?
                """, status, adminId, note, id);
    }

    private static Review find(Connection connection, String where, UUID value) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(VIEW + " where " + where
                + " order by r.created_at desc limit 1")) {
            query.setObject(1, value);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? review(rows) : null;
            }
        }
    }

    private static Review review(ResultSet rows) throws SQLException {
        return new Review(rows.getObject("id", UUID.class), rows.getObject("invitation_id", UUID.class),
                rows.getObject("user_id", UUID.class), rows.getString("email"), rows.getString("display_name"),
                rows.getString("role"), rows.getString("language_id"), rows.getString("kind"),
                rows.getObject("invited_by", UUID.class), rows.getString("inviter_name"), rows.getString("inviter_role"),
                rows.getObject("learner_id", UUID.class), rows.getString("learner_name"),
                rows.getObject("school_id", UUID.class), rows.getString("school_name"), rows.getString("status"),
                rows.getObject("decided_by", UUID.class), rows.getString("decided_by_name"),
                rows.getObject("decided_at", OffsetDateTime.class), rows.getString("decision_note"),
                rows.getObject("created_at", OffsetDateTime.class));
    }
}
