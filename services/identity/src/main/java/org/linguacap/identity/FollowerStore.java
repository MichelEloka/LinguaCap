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
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.HttpError;
import org.linguacap.identity.FollowerRules.Caller;

/**
 * Liens élève ↔ suiveur (EVO-022) du schéma identity : invitations par adresse (sans énumération des comptes),
 * accords, retraits, expiration, élève de moins de 15 ans. Chaque changement d'état émet son événement dans la même
 * transaction : identity.follower_invited, identity.follower_linked, identity.follower_unlinked { linkId, learnerId,
 * followerId?, relation, imposed, actorRole, actorId, reason? }, sans adresse ni nom.
 */
@ApplicationScoped
class FollowerStore {
    static final int LIST_LIMIT = 50;
    private static final String SELECT = """
            select l.id, l.learner_id, l.follower_id, l.invitation_id, l.display_name, l.relation, l.status,
                   l.invited_by, l.invited_by_role, l.imposed, l.created_at, l.expires_at, l.accepted_at, l.ended_at,
                   l.ended_reason,
                   lp.display_name as learner_name, lp.photo_url as learner_photo, lp.language_id as learner_language,
                   lp.status as learner_status,
                   fp.display_name as follower_name, fp.photo_url as follower_photo, fp.status as follower_status,
                   ib.display_name as invited_by_name, now() as checked_at,
                   -- Badge « Identité vérifiée » du suiveur (EVO-102).
                   l.follower_id is not null and exists (select 1 from identity.identity_checks c
                       where c.follower_id = l.follower_id and c.status = 'verified') as follower_verified
            from identity.follower_links l
            join identity.profiles lp on lp.id = l.learner_id
            left join identity.profiles fp on fp.id = l.follower_id
            left join identity.profiles ib on ib.id = l.invited_by
            """;

    @Inject Database db;
    @Inject IdentityStore identities;

    /** Lien lu avec les noms des deux comptes et l'heure de la lecture. */
    record LinkRow(UUID id, UUID learnerId, UUID followerId, UUID invitationId, String displayName, String relation,
                   String status, UUID invitedBy, String invitedByRole, boolean imposed, OffsetDateTime createdAt,
                   OffsetDateTime expiresAt, OffsetDateTime acceptedAt, OffsetDateTime endedAt, String endedReason,
                   String learnerName, String learnerPhotoUrl, String learnerLanguageId, String learnerStatus,
                   String followerName, String followerPhotoUrl, String followerStatus, String invitedByName,
                   OffsetDateTime checkedAt, boolean followerVerified) {

        FollowerRules.Link rules() {
            return new FollowerRules.Link(id, learnerId, followerId, status, invitedByRole, invitedBy, imposed, expiresAt);
        }

        String liveStatus() {
            // EVO-134 : suiveur dont le compte attend la validation de l'administration : l'invitation attend avec lui.
            if (awaitingApproval()) return status;
            return FollowerRules.live(status, expiresAt, checkedAt);
        }

        /** Compte du suiveur créé par l'invitation, en attente de la validation de l'administration (EVO-134). */
        boolean awaitingApproval() {
            return "pending".equals(followerStatus) && "invited".equals(status);
        }

        /** État servi aux autres services : « suspended » si un des deux comptes n'est plus actif. */
        String serviceStatus() {
            return FollowerRules.serviceStatus(liveStatus(), learnerStatus, followerStatus);
        }

        /** Date de début : passage à l'état actif, à défaut création du lien. */
        OffsetDateTime since() {
            return acceptedAt != null ? acceptedAt : createdAt;
        }

        /**
         * Nom du suiveur montré à l'élève et au personnel : celui de son compte une fois qu'il a accepté, sinon celui
         * donné à l'invitation (le nom d'un compte n'est jamais révélé avant son accord).
         */
        String shownFollowerName() {
            String live = liveStatus();
            boolean agreed = "active".equals(live) || "pending_learner".equals(live) || acceptedAt != null;
            return agreed && followerName != null ? followerName : displayName;
        }

        String internalFollowerName() {
            return followerName != null ? followerName : displayName;
        }

        /**
         * Badge « Identité vérifiée » (EVO-102) : montré une fois que le suiveur a donné son accord, comme son nom (rien
         * n'est révélé d'un compte avant).
         */
        boolean shownVerified() {
            String live = liveStatus();
            boolean agreed = "active".equals(live) || "pending_learner".equals(live) || acceptedAt != null;
            return agreed && followerVerified;
        }

        FollowerResource.FollowerLink view() {
            boolean active = "active".equals(liveStatus());
            return new FollowerResource.FollowerLink(id, learnerId, followerId, shownFollowerName(),
                    active ? followerPhotoUrl : null, relation, liveStatus(), invitedByRole, invitedByName, imposed,
                    IdentityStore.text(createdAt), IdentityStore.text(acceptedAt),
                    IdentityStore.text(endedAt != null ? endedAt : "expired".equals(liveStatus()) ? expiresAt : null),
                    endedReason != null ? endedReason : "expired".equals(liveStatus()) ? "expired" : null,
                    FollowerRules.OPEN.contains(liveStatus()) && !awaitingApproval() ? IdentityStore.text(expiresAt) : null,
                    learnerName, shownVerified(), awaitingApproval());
        }

        FollowInternalResource.FollowLink internal() {
            return new FollowInternalResource.FollowLink(id, learnerId, followerId, serviceStatus(), relation, imposed,
                    IdentityStore.text(since()), IdentityStore.text(endedAt), learnerName, learnerPhotoUrl,
                    learnerLanguageId, internalFollowerName(), followerPhotoUrl);
        }
    }

    /** Lien d'activation à envoyer après la transaction (adresse jamais journalisée). */
    record Delivery(UUID invitationId, String email, String displayName, UUID invitedUserId, boolean reissued) {}

    // ---- Lectures ----

    List<LinkRow> ofLearner(UUID learnerId) {
        return db.read("list learner followers", connection -> list(connection,
                "where l.learner_id = ? order by l.created_at desc, l.id limit " + LIST_LIMIT, learnerId));
    }

    List<LinkRow> ofFollower(UUID followerId) {
        return db.read("list followed learners", connection -> list(connection,
                "where l.follower_id = ? order by l.created_at desc, l.id limit " + LIST_LIMIT, followerId));
    }

    /** Lien le plus pertinent du couple : ouvert d'abord, sinon le plus récent ; null sans aucun lien. */
    LinkRow latest(UUID followerId, UUID learnerId) {
        return db.read("read follow link", connection -> {
            List<LinkRow> rows = list(connection, """
                    where l.follower_id = ? and l.learner_id = ?
                    order by (l.status in ('invited', 'pending_learner', 'active')) desc,
                             coalesce(l.ended_at, l.accepted_at, l.created_at) desc, l.id
                    limit 1
                    """, followerId, learnerId);
            return rows.isEmpty() ? null : rows.get(0);
        });
    }

    LinkRow find(UUID linkId) {
        return db.read("read follower link", connection -> find(connection, linkId));
    }

    /** Liens d'un élève (column learner_id) ou d'un suiveur (follower_id), pour la fiche de l'administration. */
    static List<FollowerResource.FollowerLink> views(Connection connection, String column, UUID id) throws SQLException {
        String where = "follower_id".equals(column) ? "where l.follower_id = ?" : "where l.learner_id = ?";
        return list(connection, where + " order by l.created_at desc, l.id limit " + LIST_LIMIT, id).stream()
                .map(LinkRow::view).toList();
    }

    /** Élève de moins de 15 ans (fiche de l'élève). */
    boolean under15(UUID learnerId) {
        return db.read("read under 15", connection -> under15(connection, learnerId));
    }

    /** Déclaration de majorité déjà faite par ce suiveur. */
    boolean adultDeclared(UUID followerId) {
        return db.read("read adult declaration", connection -> {
            try (PreparedStatement query = connection.prepareStatement(
                    "select adult_declared_at is not null from identity.profiles where id = ?")) {
                query.setObject(1, followerId);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next() && rows.getBoolean(1);
                }
            }
        });
    }

    // ---- Invitation ----

    /**
     * Invite un suiveur pour un élève. La réponse ne dépend jamais de l'adresse : un compte suiveur existant reçoit le
     * lien dans son espace ; une adresse inconnue reçoit une invitation (partagée si un autre élève l'a déjà invitée) ;
     * une adresse d'un autre rôle, ou d'une invitation d'un autre rôle en cours, donne un lien qui expire à 7 jours.
     * Une même adresse ne crée jamais deux liens ouverts pour un élève. Renvoie le lien d'activation à envoyer, ou null.
     * L'invitation créée ou reprise par un testeur crée un compte de test (EVO-058) ; une invitation de suiveur en cours
     * garde celui de son premier auteur, et une liaison à un compte suiveur existant ne change aucun drapeau.
     */
    Delivery invite(Caller caller, UUID learnerId, String email, String displayName, String relation, String requestId) {
        return db.transaction("invite follower", connection -> {
            Account learner = identities.lockOrNull(connection, learnerId);
            FollowerRules.checkLearner(learner);
            String inviterRole = FollowerRules.inviterRole(caller, learner);
            expire(connection, learnerId, requestId);
            FollowerRules.checkInvite(learner, inviterRole, count(connection, """
                    select count(*) from identity.follower_links
                    where learner_id = ? and status in ('invited', 'pending_learner', 'active')
                    """, learnerId), count(connection, """
                    select count(*) from identity.follower_links
                    where invited_by = ? and created_at > now() - interval '1 day'
                    """, caller.id()));
            String hash = FollowerRules.emailHash(email);
            Map<String, Object> sameAddress = row(connection, """
                    select invitation_id from identity.follower_links
                    where learner_id = ? and email_hash = ? and status in ('invited', 'pending_learner', 'active')
                    """, learnerId, hash);
            if (sameAddress != null) return unsent(connection, (UUID) sameAddress.get("invitation_id"));
            boolean imposed = FollowerRules.imposed(inviterRole, under15(connection, learnerId));
            boolean testAccount = AccountRules.invitationTestAccount(caller.tester(), caller.role(), null);
            UUID followerId = null;
            UUID invitationId = null;
            boolean send = false;
            boolean reissued = false;
            Map<String, Object> account = row(connection,
                    "select id, role from identity.profiles where email = ? and status <> 'erased'", email);
            if (account != null) {
                if ("follower".equals(account.get("role"))) followerId = (UUID) account.get("id");
            } else {
                Map<String, Object> invitation = row(connection, """
                        select id, role, invited_user_id, accepted_at is not null as accepted,
                               cancelled_at is not null as cancelled, expires_at <= now() as expired,
                               signup_request_id is not null as signup, send_count
                        from identity.invitations where email = ? for update
                        """, email);
                if (invitation == null) {
                    invitationId = UUID.randomUUID();
                    execute(connection, """
                            insert into identity.invitations
                                (id, email, display_name, role, invited_by, expires_at, follow_learner_id, test_account)
                            values (?, ?, ?, 'follower', ?, now() + interval '7 days', ?, ?)
                            """, invitationId, email, displayName, caller.id(), learnerId, testAccount);
                    send = true;
                } else {
                    boolean accepted = (Boolean) invitation.get("accepted");
                    boolean closed = (Boolean) invitation.get("cancelled") || (Boolean) invitation.get("expired");
                    boolean followerRole = "follower".equals(invitation.get("role"));
                    if (accepted) {
                        if (followerRole) followerId = (UUID) invitation.get("invited_user_id");
                    } else if (followerRole || closed && !(Boolean) invitation.get("signup")) {
                        // Invitation de suiveur (en cours ou close), ou invitation close d'un autre rôle reprise : elle
                        // repart pour 7 jours. Une invitation de suiveur en cours reste celle du premier élève.
                        invitationId = (UUID) invitation.get("id");
                        if (followerRole && !closed) {
                            execute(connection, """
                                    update identity.invitations set expires_at = greatest(expires_at, now() + interval '7 days')
                                    where id = ?
                                    """, invitationId);
                        } else {
                            execute(connection, """
                                    update identity.invitations
                                    set role = 'follower', follow_learner_id = ?, display_name = ?, teacher_id = null,
                                        language_id = null, under_15 = false, invited_by = ?, cancelled_at = null,
                                        expires_at = now() + interval '7 days', test_account = ?
                                    where id = ?
                                    """, learnerId, displayName, caller.id(), testAccount, invitationId);
                        }
                        send = true;
                        reissued = ((Number) invitation.get("send_count")).intValue() > 0;
                    }
                }
            }
            if (followerId != null && exists(connection, """
                    select 1 from identity.follower_links
                    where learner_id = ? and follower_id = ? and status in ('invited', 'pending_learner', 'active')
                    """, learnerId, followerId)) {
                return null;
            }
            if (invitationId != null && exists(connection, """
                    select 1 from identity.follower_links
                    where learner_id = ? and invitation_id = ? and follower_id is null
                      and status in ('invited', 'pending_learner', 'active')
                    """, learnerId, invitationId)) {
                return unsent(connection, invitationId);
            }
            UUID linkId = UUID.randomUUID();
            execute(connection, """
                    insert into identity.follower_links
                        (id, learner_id, follower_id, invitation_id, display_name, email_hash, relation, invited_by,
                         invited_by_role, imposed, expires_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, now() + interval '7 days')
                    """, linkId, learnerId, followerId, invitationId, displayName, hash, relation, caller.id(),
                    inviterRole, imposed);
            event(connection, "identity.follower_invited", find(connection, linkId), inviterRole, caller.id(), null,
                    requestId);
            if (!send) return null;
            Map<String, Object> sent = row(connection,
                    "select invited_user_id from identity.invitations where id = ?", invitationId);
            return new Delivery(invitationId, email, displayName, sent == null ? null : (UUID) sent.get("invited_user_id"),
                    reissued);
        });
    }

    /** Invitation d'un lien déjà ouvert jamais envoyée (Supabase indisponible au premier essai) : à renvoyer. */
    private Delivery unsent(Connection connection, UUID invitationId) throws SQLException {
        if (invitationId == null) return null;
        Map<String, Object> invitation = row(connection, """
                select email, display_name, invited_user_id from identity.invitations
                where id = ? and role = 'follower' and send_count = 0 and accepted_at is null and cancelled_at is null
                  and expires_at > now()
                """, invitationId);
        if (invitation == null) return null;
        return new Delivery(invitationId, (String) invitation.get("email"), (String) invitation.get("display_name"),
                (UUID) invitation.get("invited_user_id"), false);
    }

    /**
     * À l'activation d'un compte suiveur : ses liens invités par cette invitation lui sont rattachés, avec 7 jours au
     * moins pour donner son accord.
     */
    static int attach(Connection connection, UUID invitationId, UUID followerId) throws SQLException {
        try (PreparedStatement update = connection.prepareStatement("""
                update identity.follower_links
                set follower_id = ?, expires_at = greatest(expires_at, now() + interval '7 days')
                where invitation_id = ? and follower_id is null and status = 'invited' and expires_at > now()
                """)) {
            update.setObject(1, followerId);
            update.setObject(2, invitationId);
            return update.executeUpdate();
        }
    }

    // ---- Accords et retraits ----

    /** Accord du suiveur, avec la déclaration de majorité si elle manque. */
    LinkRow followerAccept(Account follower, UUID linkId, Boolean adultDeclared, String requestId) {
        return db.transaction("accept follow link", connection -> {
            LinkRow link = lockOwn(connection, linkId, follower.id(), null);
            boolean declared = adultDeclared(connection, follower.id());
            int followed = count(connection, """
                    select count(*) from identity.follower_links
                    where follower_id = ? and status in ('pending_learner', 'active') and id <> ?
                    """, follower.id(), linkId);
            String next = FollowerRules.followerAccept(link.rules(), link.checkedAt(), adultDeclared, declared,
                    "active".equals(link.learnerStatus()), followed);
            if (next.equals(link.status())) return link;
            if (!declared) {
                execute(connection, "update identity.profiles set adult_declared_at = now() where id = ? and role = 'follower'",
                        follower.id());
            }
            if ("active".equals(next)) {
                execute(connection, """
                        update identity.follower_links set status = 'active', accepted_at = now(), expires_at = null
                        where id = ?
                        """, linkId);
                LinkRow updated = find(connection, linkId);
                event(connection, "identity.follower_linked", updated, "follower", follower.id(), null, requestId);
                return updated;
            }
            execute(connection, """
                    update identity.follower_links set status = 'pending_learner', expires_at = now() + interval '7 days'
                    where id = ?
                    """, linkId);
            return find(connection, linkId);
        });
    }

    /** « Ne plus suivre » ou refus d'une invitation par le suiveur. */
    LinkRow followerLeave(Account follower, UUID linkId, String requestId) {
        return db.transaction("leave follow link", connection -> {
            LinkRow link = lockOwn(connection, linkId, follower.id(), null);
            String next = FollowerRules.followerLeave(link.rules(), link.checkedAt());
            if (next == null) return link;
            return end(connection, link, next, "follower", "follower", follower.id(), requestId);
        });
    }

    /** Retrait, accord ou refus par l'élève lui-même. */
    LinkRow learnerDecision(Account learner, UUID linkId, String decision, String requestId) {
        return db.transaction("learner follow decision", connection -> {
            LinkRow link = lockOwn(connection, linkId, null, learner.id());
            OffsetDateTime now = link.checkedAt();
            switch (decision) {
                case "accept" -> {
                    if (!FollowerRules.learnerAccept(link.rules(), now)) return link;
                    execute(connection, """
                            update identity.follower_links set status = 'active', accepted_at = now(), expires_at = null
                            where id = ?
                            """, linkId);
                    LinkRow updated = find(connection, linkId);
                    event(connection, "identity.follower_linked", updated, "learner", learner.id(), null, requestId);
                    return updated;
                }
                case "decline" -> {
                    String next = FollowerRules.learnerDecline(link.rules(), now);
                    return next == null ? link : end(connection, link, next, "learner", "learner", learner.id(), requestId);
                }
                default -> {
                    String next = FollowerRules.learnerRevoke(link.rules(), now);
                    return next == null ? link : end(connection, link, next, "learner", "learner", learner.id(), requestId);
                }
            }
        });
    }

    /** Retrait par le référent (lien imposé ou proposé par lui) ou par l'administration. */
    LinkRow staffRevoke(Caller caller, UUID learnerId, UUID linkId, String requestId) {
        return db.transaction("staff revoke follow link", connection -> {
            Account learner = identities.findAccount(connection, learnerId);
            FollowerRules.checkLearner(learner);
            FollowerRules.checkStaffAccess(caller, learner);
            LinkRow link = lockOwn(connection, linkId, null, learnerId);
            String next = FollowerRules.staffRevoke(caller, learner, link.rules(), link.checkedAt());
            if (next == null) return link;
            return end(connection, link, next, "staff", caller.role(), caller.id(), requestId);
        });
    }

    /**
     * Élève de moins de 15 ans (référent ou administration). Repasser à faux libère les liens imposés : l'élève peut
     * alors les retirer lui-même. Renvoie vrai si la valeur a changé. Passer un élève à moins de 15 ans exige l'accord
     * confirmé d'un parent (parentalConsent, EVO-089), gardé à l'historique.
     */
    boolean setUnder15(Caller caller, UUID learnerId, boolean under15, Boolean parentalConsent, String requestId) {
        return db.transaction("set under 15", connection -> {
            Account learner = identities.lockOrNull(connection, learnerId);
            FollowerRules.checkLearner(learner);
            FollowerRules.checkStaffAccess(caller, learner);
            AccountRules.checkManageable(learner);
            if (under15(connection, learnerId) == under15) return false;
            if (under15) AccountRules.checkParentalConsent(parentalConsent);
            execute(connection, "update identity.profiles set under_15 = ?, updated_at = now() where id = ?",
                    under15, learnerId);
            if (!under15) {
                execute(connection, "update identity.follower_links set imposed = false where learner_id = ? and imposed",
                        learnerId);
            }
            Map<String, Object> data = new HashMap<>();
            data.put("learnerId", learnerId.toString());
            data.put("under15", under15);
            data.put("parentalConsent", under15);
            data.put("actorRole", caller.role());
            data.put("actorId", caller.id().toString());
            db.record(connection, "identity.learner_under_fifteen_changed", "account", learnerId, learnerId, requestId,
                    data);
            return true;
        });
    }

    // ---- Expiration ----

    /** Liens invités ou en attente échus (traitement quotidien) ; renvoie leur nombre. */
    int expire(String requestId) {
        return db.transaction("expire follower links", connection -> expire(connection, null, requestId));
    }

    private int expire(Connection connection, UUID learnerId, String requestId) throws SQLException {
        List<UUID> expired = new ArrayList<>();
        try (PreparedStatement update = connection.prepareStatement("""
                update identity.follower_links
                set status = 'expired', ended_at = now(), ended_reason = 'expired'
                where status in ('invited', 'pending_learner') and expires_at <= now()
                  and (?::uuid is null or learner_id = ?::uuid)
                  -- EVO-134 : suiveur dont le compte attend la validation de l'administration : son lien attend aussi.
                  and not exists (select 1 from identity.profiles f where f.id = follower_links.follower_id
                                  and f.status = 'pending')
                returning id
                """)) {
            bind(update, learnerId, learnerId);
            try (ResultSet rows = update.executeQuery()) {
                while (rows.next()) expired.add(rows.getObject(1, UUID.class));
            }
        }
        for (UUID id : expired) {
            event(connection, "identity.follower_unlinked", find(connection, id), "system", null, "expired", requestId);
        }
        return expired.size();
    }

    // ---- Effacement (EVO-049, §9) ----

    /**
     * Efface les liens d'un compte supprimé (élève ou suiveur) et les invitations de suiveur qui visent l'élève (une
     * invitation encore utilisée par un autre élève lui est confiée). Les liens ouverts d'un suiveur supprimé émettent
     * identity.follower_unlinked avec reason « erasure ». Renvoie les nombres de lignes.
     */
    static Map<String, Object> erase(Connection connection, Database db, UUID userId, java.sql.Array personalInvitations,
                                     String requestId) throws SQLException {
        Map<String, Object> counts = new java.util.LinkedHashMap<>();
        List<Map<String, Object>> open = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement("""
                select id, learner_id, follower_id, relation, imposed from identity.follower_links
                where (learner_id = ? or follower_id = ? or invitation_id = any(?))
                  and status in ('invited', 'pending_learner', 'active')
                """)) {
            query.setObject(1, userId);
            query.setObject(2, userId);
            query.setArray(3, personalInvitations);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    Map<String, Object> data = new HashMap<>();
                    data.put("linkId", rows.getObject("id", UUID.class).toString());
                    UUID learner = rows.getObject("learner_id", UUID.class);
                    UUID follower = rows.getObject("follower_id", UUID.class);
                    data.put("learnerId", learner.toString());
                    data.put("followerId", follower == null ? null : follower.toString());
                    data.put("relation", rows.getString("relation"));
                    data.put("imposed", rows.getBoolean("imposed"));
                    data.put("actorRole", "system");
                    data.put("actorId", null);
                    data.put("reason", "erasure");
                    open.add(data);
                }
            }
        }
        for (Map<String, Object> data : open) {
            // L'élève effacé n'est prévenu de rien ; l'élève d'un suiveur effacé voit son fil se fermer.
            if (userId.toString().equals(data.get("learnerId"))) continue;
            db.record(connection, "identity.follower_unlinked", "follower_link", data.get("linkId"),
                    UUID.fromString((String) data.get("learnerId")), requestId, data);
        }
        try (PreparedStatement reassign = connection.prepareStatement("""
                update identity.invitations i
                set follow_learner_id = (select l.learner_id from identity.follower_links l
                                         where l.invitation_id = i.id and l.learner_id <> ?
                                         order by l.created_at limit 1)
                where i.follow_learner_id = ?
                  and exists (select 1 from identity.follower_links l where l.invitation_id = i.id and l.learner_id <> ?)
                """)) {
            reassign.setObject(1, userId);
            reassign.setObject(2, userId);
            reassign.setObject(3, userId);
            counts.put("followerInvitationsReassigned", reassign.executeUpdate());
        }
        try (PreparedStatement delete = connection.prepareStatement("""
                delete from identity.follower_links
                where learner_id = ? or follower_id = ? or invitation_id = any(?)
                   or invitation_id in (select id from identity.invitations where follow_learner_id = ?)
                """)) {
            delete.setObject(1, userId);
            delete.setObject(2, userId);
            delete.setArray(3, personalInvitations);
            delete.setObject(4, userId);
            counts.put("followerLinks", delete.executeUpdate());
        }
        try (PreparedStatement delete = connection.prepareStatement(
                "delete from identity.invitations where follow_learner_id = ?")) {
            delete.setObject(1, userId);
            counts.put("followerInvitations", delete.executeUpdate());
        }
        return counts;
    }

    /**
     * Élève devenu professeur (EVO-111, demande approuvée par l'administration) : ses liens de suivi ouverts prennent
     * fin (revoked, fin décidée par l'équipe) ; identity.follower_unlinked porte la raison became_teacher (seul le suiveur
     * est prévenu). Renvoie le nombre de liens terminés.
     */
    int endForNewTeacher(Connection connection, UUID learnerId, UUID adminId, String requestId) throws SQLException {
        List<LinkRow> open = list(connection, "where l.learner_id = ? and l.status in ('invited', 'pending_learner', "
                + "'active') order by l.created_at for update of l", learnerId);
        for (LinkRow link : open) {
            execute(connection, """
                    update identity.follower_links
                    set status = 'revoked', ended_at = now(), ended_by = ?, ended_reason = 'staff', expires_at = null
                    where id = ?
                    """, adminId, link.id());
            event(connection, "identity.follower_unlinked", find(connection, link.id()), "staff", adminId,
                    CertificateRules.BECAME_TEACHER, requestId, link.status());
        }
        return open.size();
    }

    // ---- Interne ----

    private LinkRow end(Connection connection, LinkRow link, String status, String reason, String actorRole,
                        UUID actorId, String requestId) throws SQLException {
        execute(connection, """
                update identity.follower_links
                set status = ?, ended_at = now(), ended_by = ?, ended_reason = ?, expires_at = null
                where id = ?
                """, status, actorId, reason, link.id());
        LinkRow updated = find(connection, link.id());
        event(connection, "identity.follower_unlinked", updated, actorRole, actorId, reason, requestId, link.status());
        return updated;
    }

    private void event(Connection connection, String type, LinkRow link, String actorRole, UUID actorId, String reason,
                       String requestId) throws SQLException {
        event(connection, type, link, actorRole, actorId, reason, requestId, null);
    }

    private void event(Connection connection, String type, LinkRow link, String actorRole, UUID actorId, String reason,
                       String requestId, String previousStatus) throws SQLException {
        Map<String, Object> data = new HashMap<>();
        data.put("linkId", link.id().toString());
        data.put("learnerId", link.learnerId().toString());
        data.put("followerId", link.followerId() == null ? null : link.followerId().toString());
        data.put("relation", link.relation());
        data.put("imposed", link.imposed());
        data.put("actorRole", actorRole);
        data.put("actorId", actorId == null ? null : actorId.toString());
        if (reason != null) data.put("reason", reason);
        if (previousStatus != null) data.put("previousStatus", previousStatus);
        db.record(connection, type, "follower_link", link.id(), link.learnerId(), requestId, data);
    }

    /** Verrouille un lien de l'appelant (suiveur ou élève) ; 404 pour le lien d'un autre compte. */
    private LinkRow lockOwn(Connection connection, UUID linkId, UUID followerId, UUID learnerId) throws SQLException {
        try (PreparedStatement lock = connection.prepareStatement(
                "select learner_id, follower_id from identity.follower_links where id = ? for update")) {
            lock.setObject(1, linkId);
            try (ResultSet rows = lock.executeQuery()) {
                boolean own = rows.next()
                        && (followerId == null || followerId.equals(rows.getObject("follower_id", UUID.class)))
                        && (learnerId == null || learnerId.equals(rows.getObject("learner_id", UUID.class)));
                if (!own) throw HttpError.notFound("Lien de suivi introuvable.");
            }
        }
        return find(connection, linkId);
    }

    private LinkRow find(Connection connection, UUID linkId) throws SQLException {
        List<LinkRow> rows = list(connection, "where l.id = ?", linkId);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private static boolean under15(Connection connection, UUID learnerId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(
                "select under_15 from identity.profiles where id = ?")) {
            query.setObject(1, learnerId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() && rows.getBoolean(1);
            }
        }
    }

    private static boolean adultDeclared(Connection connection, UUID followerId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(
                "select adult_declared_at is not null from identity.profiles where id = ?")) {
            query.setObject(1, followerId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() && rows.getBoolean(1);
            }
        }
    }

    private static List<LinkRow> list(Connection connection, String condition, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(SELECT + condition)) {
            bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                List<LinkRow> links = new ArrayList<>();
                while (rows.next()) links.add(row(rows));
                return links;
            }
        }
    }

    private static LinkRow row(ResultSet rows) throws SQLException {
        return new LinkRow(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getObject("follower_id", UUID.class), rows.getObject("invitation_id", UUID.class),
                rows.getString("display_name"), rows.getString("relation"), rows.getString("status"),
                rows.getObject("invited_by", UUID.class), rows.getString("invited_by_role"), rows.getBoolean("imposed"),
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("expires_at", OffsetDateTime.class),
                rows.getObject("accepted_at", OffsetDateTime.class), rows.getObject("ended_at", OffsetDateTime.class),
                rows.getString("ended_reason"), rows.getString("learner_name"), rows.getString("learner_photo"),
                rows.getString("learner_language"), rows.getString("learner_status"), rows.getString("follower_name"),
                rows.getString("follower_photo"), rows.getString("follower_status"), rows.getString("invited_by_name"),
                rows.getObject("checked_at", OffsetDateTime.class), rows.getBoolean("follower_verified"));
    }

    static int count(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static boolean exists(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next();
            }
        }
    }

    /** Première ligne d'une requête, colonne par nom, ou null. */
    static Map<String, Object> row(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(sql)) {
            bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) return null;
                Map<String, Object> row = new HashMap<>();
                var meta = rows.getMetaData();
                for (int column = 1; column <= meta.getColumnCount(); column++) {
                    row.put(meta.getColumnLabel(column), rows.getObject(column));
                }
                return row;
            }
        }
    }

    static int execute(Connection connection, String sql, Object... values) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            bind(statement, values);
            return statement.executeUpdate();
        }
    }

    static void bind(PreparedStatement statement, Object... values) throws SQLException {
        for (int index = 0; index < values.length; index++) {
            Object value = values[index];
            if (value instanceof java.sql.Array array) statement.setArray(index + 1, array);
            else if (value == null) statement.setNull(index + 1, java.sql.Types.OTHER);
            else statement.setObject(index + 1, value);
        }
    }
}
