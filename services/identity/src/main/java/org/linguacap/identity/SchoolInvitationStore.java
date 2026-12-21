package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.identity.SchoolInvitationRules.Invitation;
import org.linguacap.identity.SchoolInvitationRules.Target;
import org.linguacap.identity.SchoolResource.InvitingSchool;
import org.linguacap.identity.SchoolResource.PersonName;
import org.linguacap.identity.SchoolResource.ReceivedSchoolInvitation;
import org.linguacap.identity.SchoolRules.Roster;

/**
 * Invitations de professeurs par le principal (EVO-104) du schéma identity. Chaque changement émet son événement
 * identity.school_teacher_invitation_* (sujet « school », sans l'adresse ni le nom saisis) dans la même transaction :
 * created, resent, cancelled, accepted (adminIds : administration à prévenir d'un compte ouvert par une école),
 * declined, expired et reminder (traitement quotidien) ; le rappel des demandes d'adhésion au principal émet
 * identity.school_requests_reminder (EVO-106). Les écritures d'adhésion passent par {@link SchoolStore.Tx}.
 */
@ApplicationScoped
class SchoolInvitationStore {
    private static final Logger LOG = Logger.getLogger(SchoolInvitationStore.class);
    private static final String SELECT = """
            select i.id, i.school_id, i.email, i.display_name, i.kind, i.status, i.teacher_id,
                   t.display_name as teacher_name, t.photo_url as teacher_photo, i.invitation_id, i.invited_by,
                   i.invited_at, i.expires_at, i.last_sent_at, i.send_count, i.reminders, i.decided_at
            from identity.school_teacher_invitations i
            left join identity.profiles t on t.id = i.teacher_id and t.status <> 'erased'
            """;
    static final int REMINDERS_PER_RUN = 500;

    @Inject Database db;
    @Inject IdentityStore identities;

    /** Invitation à créer : genre, professeur visé (existing_teacher) et nom de l'école. */
    record Prepared(String kind, UUID teacherId, String schoolName) {}

    /** Rappel du jour à un professeur invité (courriel après la transaction). */
    record Reminder(UUID teacherId, String email, String schoolName, OffsetDateTime expiresAt) {}

    /** Passage quotidien : rappels envoyés, invitations échues, principaux relancés, invitations closes purgées. */
    record Pass(List<Reminder> reminders, int expired, int principals, int purged) {}

    // ---- Principal ----

    /**
     * Contrôles avant l'envoi (principal d'une école active, 20 invitations par 24 heures, une invitation en attente
     * par adresse) et genre de l'invitation selon le compte de l'adresse.
     */
    Prepared prepare(Account caller, UUID schoolId, String email) {
        return db.read("prepare school teacher invitation", connection -> {
            Roster roster = SchoolStore.roster(connection, schoolId, false);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.requirePrincipal(caller, roster);
            SchoolInvitationRules.checkDailyLimit(sentLastDay(connection, schoolId));
            if (pendingFor(connection, schoolId, email, null)) {
                throw HttpError.conflict(SchoolInvitationRules.ALREADY_INVITED);
            }
            Target target = target(connection, email);
            String kind = SchoolInvitationRules.kind(target);
            if (SchoolInvitationRules.NEW_ACCOUNT.equals(kind) && activationPending(connection, email)) {
                throw HttpError.conflict("Une invitation est déjà en cours pour cette adresse.");
            }
            return new Prepared(kind, target == null ? null : target.id(), roster.school().name());
        });
    }

    /**
     * Crée l'invitation (contrôles repris sous verrou) ; activationId : lien d'activation réservé pour une adresse
     * inconnue (identity.invitations, rôle teacher, école), prolongé à 14 jours comme l'invitation.
     */
    Invitation create(Account caller, UUID schoolId, String email, String displayName, Prepared prepared,
                      UUID activationId, String requestId) {
        return db.transaction("create school teacher invitation", connection -> {
            SchoolStore.Tx tx = new SchoolStore.Tx(connection, db, identities, requestId);
            Roster roster = SchoolStore.roster(connection, schoolId, true);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.requirePrincipal(caller, roster);
            SchoolInvitationRules.checkDailyLimit(sentLastDay(connection, schoolId));
            expireStale(connection, tx, schoolId, email);
            if (pendingFor(connection, schoolId, email, null)) {
                throw HttpError.conflict(SchoolInvitationRules.ALREADY_INVITED);
            }
            UUID id = UUID.randomUUID();
            FollowerStore.execute(connection, """
                    insert into identity.school_teacher_invitations
                        (id, school_id, email, display_name, kind, teacher_id, invitation_id, invited_by, expires_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, now() + interval '14 days')
                    """, id, schoolId, email, displayName, prepared.kind(), prepared.teacherId(), activationId,
                    caller.id());
            if (activationId != null) {
                FollowerStore.execute(connection, """
                        update identity.invitations set expires_at = now() + interval '14 days'
                        where id = ? and accepted_at is null
                        """, activationId);
            }
            Invitation created = find(connection, id, false);
            tx.event("identity.school_teacher_invitation_created", schoolId, null,
                    data(created, caller.id(), roster.school().principalId(), roster.school().name()));
            return created;
        });
    }

    /** Envoi fait (lien d'activation ou courriel) : date et nombre d'envois. */
    Invitation sent(UUID id) {
        return db.transaction("record school teacher invitation delivery", connection -> {
            FollowerStore.execute(connection, """
                    update identity.school_teacher_invitations
                    set last_sent_at = now(), send_count = send_count + 1 where id = ?
                    """, id);
            return find(connection, id, false);
        });
    }

    /**
     * Renvoi (principal) : invitation en attente ou expirée, valable de nouveau 14 jours, rappels remis à zéro ; le
     * lien d'activation d'une adresse inconnue est prolongé d'autant. 409 si une autre invitation est en attente.
     */
    Invitation reopen(Account caller, UUID schoolId, UUID invitationId, String requestId) {
        return db.transaction("resend school teacher invitation", connection -> {
            SchoolStore.Tx tx = new SchoolStore.Tx(connection, db, identities, requestId);
            Roster roster = SchoolStore.roster(connection, schoolId, true);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.requirePrincipal(caller, roster);
            Invitation invitation = find(connection, invitationId, true);
            if (invitation == null || !invitation.schoolId().equals(schoolId)) {
                throw HttpError.notFound(SchoolInvitationRules.NOT_FOUND);
            }
            SchoolInvitationRules.checkResend(invitation, OffsetDateTime.now());
            if (pendingFor(connection, schoolId, invitation.email(), invitationId)) {
                throw HttpError.conflict(SchoolInvitationRules.ALREADY_INVITED);
            }
            if (SchoolInvitationRules.NEW_ACCOUNT.equals(invitation.kind()) && invitation.teacherId() == null) {
                if (invitation.invitationId() == null || FollowerStore.execute(connection, """
                        update identity.invitations
                        set cancelled_at = null, expires_at = now() + interval '14 days'
                        where id = ? and accepted_at is null
                        """, invitation.invitationId()) == 0) {
                    throw HttpError.conflict("Cette invitation ne peut plus être renvoyée : invitez de nouveau cette "
                            + "adresse.");
                }
            }
            FollowerStore.execute(connection, """
                    update identity.school_teacher_invitations
                    set status = 'pending', expires_at = now() + interval '14 days', reminders = 0, decided_at = null,
                        decided_by = null
                    where id = ?
                    """, invitationId);
            Invitation reopened = find(connection, invitationId, false);
            tx.event("identity.school_teacher_invitation_resent", schoolId, null,
                    data(reopened, caller.id(), roster.school().principalId(), roster.school().name()));
            return reopened;
        });
    }

    /** Annulation (principal) : le lien d'activation d'une adresse inconnue cesse de valoir. */
    Invitation cancel(Account caller, UUID schoolId, UUID invitationId, String requestId) {
        return db.transaction("cancel school teacher invitation", connection -> {
            SchoolStore.Tx tx = new SchoolStore.Tx(connection, db, identities, requestId);
            Roster roster = SchoolStore.roster(connection, schoolId, true);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.requirePrincipal(caller, roster);
            Invitation invitation = find(connection, invitationId, true);
            if (invitation == null || !invitation.schoolId().equals(schoolId)) {
                throw HttpError.notFound(SchoolInvitationRules.NOT_FOUND);
            }
            SchoolInvitationRules.checkCancel(invitation, OffsetDateTime.now());
            close(connection, invitationId, "cancelled", caller.id());
            if (invitation.invitationId() != null) {
                FollowerStore.execute(connection, """
                        update identity.invitations set cancelled_at = now()
                        where id = ? and accepted_at is null and cancelled_at is null
                        """, invitation.invitationId());
            }
            Invitation cancelled = find(connection, invitationId, false);
            tx.event("identity.school_teacher_invitation_cancelled", schoolId, null,
                    data(cancelled, caller.id(), roster.school().principalId(), roster.school().name()));
            return cancelled;
        });
    }

    /** Invitations de l'école (principal), les plus récentes d'abord. */
    List<Invitation> list(Account caller, UUID schoolId) {
        return db.read("list school teacher invitations", connection -> {
            Roster roster = SchoolStore.roster(connection, schoolId, false);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.requirePrincipal(caller, roster);
            return list(connection, schoolId, SchoolInvitationRules.LIST_LIMIT);
        });
    }

    /** Les 50 dernières invitations d'une école (fiche de l'administration). */
    List<Invitation> adminList(UUID schoolId) {
        return db.read("list school teacher invitations (administration)",
                connection -> list(connection, schoolId, SchoolInvitationRules.ADMIN_LIMIT));
    }

    Invitation find(UUID id) {
        return db.read("read school teacher invitation", connection -> find(connection, id, false));
    }

    /** Adresse du compte d'un professeur (profil, ou invitation acceptée), ou null. */
    String email(UUID teacherId) {
        return db.read("read teacher email", connection -> email(connection, teacherId));
    }

    // ---- Professeur invité ----

    /** Invitations en attente et valables adressées au professeur, d'écoles actives. */
    List<ReceivedSchoolInvitation> received(UUID teacherId) {
        return db.read("read received school invitations", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select i.id, i.invited_at, i.expires_at, s.id as school_id, s.name, s.color, s.logo_url,
                           s.principal_id, pp.display_name as principal_name, i.invited_by,
                           ib.display_name as invited_by_name
                    from identity.school_teacher_invitations i
                    join identity.schools s on s.id = i.school_id
                    left join identity.profiles pp on pp.id = s.principal_id
                    left join identity.profiles ib on ib.id = i.invited_by
                    where i.teacher_id = ? and i.status = 'pending' and i.expires_at > now()
                      and s.deleted_at is null and s.status = 'active'
                    order by i.invited_at desc, i.id
                    """)) {
                query.setObject(1, teacherId);
                try (ResultSet rows = query.executeQuery()) {
                    List<ReceivedSchoolInvitation> list = new ArrayList<>();
                    while (rows.next()) {
                        UUID principal = rows.getObject("principal_id", UUID.class);
                        UUID invitedBy = rows.getObject("invited_by", UUID.class);
                        String logo = rows.getString("logo_url");
                        list.add(new ReceivedSchoolInvitation(rows.getObject("id", UUID.class),
                                new InvitingSchool(rows.getObject("school_id", UUID.class), rows.getString("name"),
                                        rows.getString("color"), AccountRules.validPhotoUrl(logo) ? logo : null,
                                        principal == null ? null : new PersonName(principal, rows.getString("principal_name"))),
                                invitedBy == null ? null : new PersonName(invitedBy, rows.getString("invited_by_name")),
                                IdentityStore.text(rows.getObject("invited_at", OffsetDateTime.class)),
                                IdentityStore.text(rows.getObject("expires_at", OffsetDateTime.class))));
                    }
                    return list;
                }
            }
        });
    }

    /**
     * Invitations à traiter par le professeur (« À traiter », EVO-106) : en attente, valables, d'écoles actives, tant
     * qu'il n'est membre actif d'aucune école.
     */
    int pendingCount(UUID teacherId) {
        return db.read("count school invitations", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*) from identity.school_teacher_invitations i
                    join identity.schools s on s.id = i.school_id
                    where i.teacher_id = ? and i.status = 'pending' and i.expires_at > now()
                      and s.deleted_at is null and s.status = 'active'
                      and not exists (select 1 from identity.school_members m
                                      where m.profile_id = i.teacher_id and m.status = 'active')
                    """)) {
                query.setObject(1, teacherId);
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    return rows.getInt(1);
                }
            }
        });
    }

    /**
     * Acceptation par le professeur : il devient professeur actif de l'école (via « invitation »), ses élèves avec lui
     * (EVO-103) ; ses autres invitations en attente sont déclinées. 404 hors destinataire ; 409 invitation close ou
     * expirée, école suspendue, compte déjà dans une école ou demande en attente. Renvoie l'école.
     */
    UUID accept(Account caller, UUID invitationId, String requestId) {
        return db.transaction("accept school teacher invitation", connection -> {
            Invitation read = find(connection, invitationId, false);
            SchoolInvitationRules.checkAnswer(read, caller.id(), OffsetDateTime.now());
            SchoolStore.Tx tx = new SchoolStore.Tx(connection, db, identities, requestId);
            Roster roster = SchoolStore.roster(connection, read.schoolId(), true);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            Invitation invitation = find(connection, invitationId, true);
            SchoolInvitationRules.checkAnswer(invitation, caller.id(), OffsetDateTime.now());
            Account fresh = tx.lockAccount(caller.id());
            if (fresh == null || !fresh.is("teacher") || !fresh.active()) {
                throw HttpError.conflict(SchoolInvitationRules.INACTIVE);
            }
            SchoolRules.checkFree(SchoolStore.membership(connection, caller.id()));
            tx.joinAsInvitedTeacher(roster, caller.id(), invitation.invitedBy(), invitationId, caller.id());
            close(connection, invitationId, "accepted", caller.id());
            Map<String, Object> data = data(invitation, caller.id(), roster.school().principalId(),
                    roster.school().name());
            tx.event("identity.school_teacher_invitation_accepted", invitation.schoolId(), null, data);
            declineOthers(connection, tx, caller.id(), invitationId);
            return invitation.schoolId();
        });
    }

    /** Refus par le professeur (404 hors destinataire ; 409 invitation close ou expirée). */
    void decline(Account caller, UUID invitationId, String requestId) {
        db.transaction("decline school teacher invitation", connection -> {
            Invitation read = find(connection, invitationId, false);
            SchoolInvitationRules.checkAnswer(read, caller.id(), OffsetDateTime.now());
            SchoolStore.Tx tx = new SchoolStore.Tx(connection, db, identities, requestId);
            Roster roster = SchoolStore.roster(connection, read.schoolId(), true);
            Invitation invitation = find(connection, invitationId, true);
            SchoolInvitationRules.checkAnswer(invitation, caller.id(), OffsetDateTime.now());
            close(connection, invitationId, "declined", caller.id());
            tx.event("identity.school_teacher_invitation_declined", invitation.schoolId(), null,
                    data(invitation, caller.id(), roster == null ? null : roster.school().principalId(),
                            roster == null ? null : roster.school().name()));
            return null;
        });
    }

    // ---- Dans la transaction d'un autre magasin ----

    /**
     * Compte ouvert par le lien d'une invitation d'école (EVO-104, new_account) : professeur actif de l'école dès
     * l'activation, sans validation d'inscription ; l'administration qui gère les écoles est prévenue (adminIds). Un
     * échec (école suspendue ou supprimée entre-temps) n'empêche pas l'activation : l'invitation reste en attente,
     * adressée au nouveau compte, qui pourra l'accepter dans l'application.
     */
    static void activated(Connection connection, Database db, IdentityStore identities, UUID activationId, UUID userId,
                          String requestId) throws SQLException {
        UUID id;
        UUID schoolId;
        try (PreparedStatement query = connection.prepareStatement("""
                select id, school_id from identity.school_teacher_invitations
                where invitation_id = ? and status = 'pending' order by invited_at desc, id limit 1
                """)) {
            query.setObject(1, activationId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) return;
                id = rows.getObject("id", UUID.class);
                schoolId = rows.getObject("school_id", UUID.class);
            }
        }
        Savepoint savepoint = connection.setSavepoint();
        try {
            SchoolStore.Tx tx = new SchoolStore.Tx(connection, db, identities, requestId);
            Roster roster = SchoolStore.roster(connection, schoolId, true);
            SchoolRules.checkOpen(roster == null ? null : roster.school());
            SchoolRules.checkFree(SchoolStore.membership(connection, userId));
            Invitation invitation = find(connection, id, true);
            tx.joinAsInvitedTeacher(roster, userId, invitation.invitedBy(), id, userId);
            FollowerStore.execute(connection, """
                    update identity.school_teacher_invitations
                    set status = 'accepted', teacher_id = ?, decided_at = now(), decided_by = ?
                    where id = ?
                    """, userId, userId, id);
            Map<String, Object> data = data(find(connection, id, false), userId, roster.school().principalId(),
                    roster.school().name());
            data.put("adminIds", schoolManagers(connection).stream().map(UUID::toString).toList());
            tx.event("identity.school_teacher_invitation_accepted", schoolId, null, data);
            connection.releaseSavepoint(savepoint);
        } catch (WebApplicationException | SQLException error) {
            connection.rollback(savepoint);
            FollowerStore.execute(connection, """
                    update identity.school_teacher_invitations set teacher_id = ? where id = ? and status = 'pending'
                    """, userId, id);
            LOG.infof("School teacher invitation not applied at activation: %s", error.getClass().getSimpleName());
        }
    }

    /**
     * Effacement d'un compte (EVO-049) : invitations reçues effacées (E : professeur invité, ou son adresse) ; auteur
     * et décideur vidés (A).
     */
    static Map<String, Object> erase(Connection connection, UUID userId, String email) throws SQLException {
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("schoolTeacherInvitations", FollowerStore.execute(connection, """
                delete from identity.school_teacher_invitations
                where teacher_id = ? or (?::text is not null and lower(email) = lower(?::text))
                """, userId, email, email));
        FollowerStore.execute(connection,
                "update identity.school_teacher_invitations set invited_by = null where invited_by = ?", userId);
        FollowerStore.execute(connection,
                "update identity.school_teacher_invitations set decided_by = null where decided_by = ?", userId);
        return counts;
    }

    // ---- Traitement quotidien ----

    /**
     * Invitations échues (expired, principal prévenu), rappels des professeurs invités à J+3 et J+7, rappel au
     * principal des demandes d'adhésion en attente depuis 3 jours (une fois par jour au plus), invitations closes
     * purgées à 90 jours. Rejoué le même jour, rien n'est renvoyé.
     */
    Pass daily(String requestId) {
        int expired = 0;
        for (UUID id : ids("""
                select id from identity.school_teacher_invitations i where status = 'pending' and expires_at <= now()
                  -- EVO-134 : professeur dont le compte, ouvert par le lien, attend la validation de l'administration.
                  and not exists (select 1 from identity.invitation_reviews r where r.invitation_id = i.invitation_id
                                  and r.status = 'awaiting_approval')
                order by expires_at limit 500
                """)) {
            Boolean done = db.transaction("expire school teacher invitation", connection -> {
                Invitation invitation = find(connection, id, true);
                if (invitation == null || !"pending".equals(invitation.status())
                        || invitation.open(OffsetDateTime.now())) {
                    return false;
                }
                expire(connection, new SchoolStore.Tx(connection, db, identities, requestId), invitation);
                return true;
            });
            if (Boolean.TRUE.equals(done)) expired++;
        }
        List<Reminder> reminders = new ArrayList<>();
        for (UUID id : ids("""
                select id from identity.school_teacher_invitations
                where status = 'pending' and kind = 'existing_teacher' and reminders < 2 and expires_at > now()
                  and coalesce(last_sent_at, invited_at) <= now() - interval '3 days'
                order by invited_at limit %d
                """.formatted(REMINDERS_PER_RUN))) {
            Reminder reminder = db.transaction("remind school teacher invitation", connection -> {
                Invitation invitation = find(connection, id, true);
                if (invitation == null) return null;
                int due = SchoolInvitationRules.reminderDue(invitation, OffsetDateTime.now());
                if (due == 0) return null;
                FollowerStore.execute(connection,
                        "update identity.school_teacher_invitations set reminders = ? where id = ?", (short) due, id);
                School school = school(connection, invitation.schoolId());
                Map<String, Object> data = data(invitation, null, school.principalId(), school.name());
                data.put("day", SchoolInvitationRules.reminderDay(due));
                data.put("expiresAt", IdentityStore.text(invitation.expiresAt()));
                new SchoolStore.Tx(connection, db, identities, requestId)
                        .event("identity.school_teacher_invitation_reminder", invitation.schoolId(), null, data);
                return new Reminder(invitation.teacherId(), email(connection, invitation.teacherId()), school.name(),
                        invitation.expiresAt());
            });
            if (reminder != null) reminders.add(reminder);
        }
        int principals = remindPrincipals(requestId);
        int purged = db.transaction("purge school teacher invitations", connection -> FollowerStore.execute(connection, """
                delete from identity.school_teacher_invitations
                where status <> 'pending' and coalesce(decided_at, invited_at) < now() - interval '90 days'
                """));
        return new Pass(List.copyOf(reminders), expired, principals, purged);
    }

    /**
     * Rappel au principal (EVO-106) : demandes d'adhésion en attente depuis 3 jours au moins, une fois par 20 heures au
     * plus (le traitement passe une fois par jour) ; identity.school_requests_reminder { principalId, pending, late }.
     */
    private int remindPrincipals(String requestId) {
        int reminded = 0;
        for (UUID schoolId : ids("""
                select s.id from identity.schools s
                where s.deleted_at is null and s.status = 'active' and s.principal_id is not null
                  and (s.requests_reminded_at is null or s.requests_reminded_at < now() - interval '20 hours')
                  and exists (select 1 from identity.school_members m where m.school_id = s.id and m.status = 'pending'
                              and m.requested_at <= now() - interval '3 days')
                order by s.id limit 500
                """)) {
            Boolean done = db.transaction("remind school principal", connection -> {
                try (PreparedStatement query = connection.prepareStatement("""
                        select s.name, s.principal_id,
                               (select count(*) from identity.school_members m join identity.profiles p on p.id = m.profile_id
                                where m.school_id = s.id and m.status = 'pending' and p.status = 'active') as pending,
                               (select count(*) from identity.school_members m join identity.profiles p on p.id = m.profile_id
                                where m.school_id = s.id and m.status = 'pending' and p.status = 'active'
                                  and m.requested_at <= now() - interval '3 days') as late
                        from identity.schools s
                        where s.id = ? and (s.requests_reminded_at is null or s.requests_reminded_at < now() - interval '20 hours')
                        for update
                        """)) {
                    query.setObject(1, schoolId);
                    try (ResultSet rows = query.executeQuery()) {
                        if (!rows.next() || rows.getInt("late") == 0) return false;
                        FollowerStore.execute(connection,
                                "update identity.schools set requests_reminded_at = now() where id = ?", schoolId);
                        Map<String, Object> data = new LinkedHashMap<>();
                        data.put("schoolId", schoolId.toString());
                        data.put("by", null);
                        UUID principal = rows.getObject("principal_id", UUID.class);
                        data.put("principalId", principal.toString());
                        data.put("pending", rows.getInt("pending"));
                        data.put("late", rows.getInt("late"));
                        data.put("schoolName", rows.getString("name"));
                        db.record(connection, "identity.school_requests_reminder", "school", schoolId, null, requestId,
                                data);
                        return true;
                    }
                }
            });
            if (Boolean.TRUE.equals(done)) reminded++;
        }
        return reminded;
    }

    // ---- Lecture et écriture en base ----

    private List<UUID> ids(String sql) {
        return db.read("list school invitation work", connection -> {
            try (PreparedStatement query = connection.prepareStatement(sql); ResultSet rows = query.executeQuery()) {
                List<UUID> ids = new ArrayList<>();
                while (rows.next()) ids.add(rows.getObject(1, UUID.class));
                return ids;
            }
        });
    }

    private static List<Invitation> list(Connection connection, UUID schoolId, int limit) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(SELECT
                + " where i.school_id = ? order by i.invited_at desc, i.id limit ?")) {
            query.setObject(1, schoolId);
            query.setInt(2, limit);
            try (ResultSet rows = query.executeQuery()) {
                List<Invitation> list = new ArrayList<>();
                while (rows.next()) list.add(row(rows));
                return list;
            }
        }
    }

    static Invitation find(Connection connection, UUID id, boolean lock) throws SQLException {
        if (id == null) return null;
        if (lock) {
            try (PreparedStatement query = connection.prepareStatement(
                    "select id from identity.school_teacher_invitations where id = ? for update")) {
                query.setObject(1, id);
                query.executeQuery().close();
            }
        }
        try (PreparedStatement query = connection.prepareStatement(SELECT + " where i.id = ?")) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? row(rows) : null;
            }
        }
    }

    private static Invitation row(ResultSet rows) throws SQLException {
        return new Invitation(rows.getObject("id", UUID.class), rows.getObject("school_id", UUID.class),
                rows.getString("email"), rows.getString("display_name"), rows.getString("kind"), rows.getString("status"),
                rows.getObject("teacher_id", UUID.class), rows.getString("teacher_name"), rows.getString("teacher_photo"),
                rows.getObject("invitation_id", UUID.class), rows.getObject("invited_by", UUID.class),
                rows.getObject("invited_at", OffsetDateTime.class), rows.getObject("expires_at", OffsetDateTime.class),
                rows.getObject("last_sent_at", OffsetDateTime.class), rows.getInt("send_count"), rows.getInt("reminders"),
                rows.getObject("decided_at", OffsetDateTime.class));
    }

    /** Invitations créées par l'école en 24 heures. */
    private static int sentLastDay(Connection connection, UUID schoolId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select count(*) from identity.school_teacher_invitations
                where school_id = ? and invited_at > now() - interval '24 hours'
                """)) {
            query.setObject(1, schoolId);
            try (ResultSet rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    /** Invitation en attente et valable de l'école pour cette adresse (hors except). */
    private static boolean pendingFor(Connection connection, UUID schoolId, String email, UUID except)
            throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select 1 from identity.school_teacher_invitations
                where school_id = ? and lower(email) = lower(?) and status = 'pending' and expires_at > now()
                  and (?::uuid is null or id <> ?::uuid)
                """)) {
            query.setObject(1, schoolId);
            query.setString(2, email);
            query.setObject(3, except);
            query.setObject(4, except);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next();
            }
        }
    }

    /** Invitation encore en attente mais échue pour cette adresse : close (expired) avant d'en créer une autre. */
    private void expireStale(Connection connection, SchoolStore.Tx tx, UUID schoolId, String email) throws SQLException {
        List<UUID> stale = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement("""
                select id from identity.school_teacher_invitations
                where school_id = ? and lower(email) = lower(?) and status = 'pending' and expires_at <= now()
                for update
                """)) {
            query.setObject(1, schoolId);
            query.setString(2, email);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) stale.add(rows.getObject(1, UUID.class));
            }
        }
        for (UUID id : stale) expire(connection, tx, find(connection, id, false));
    }

    /**
     * Invitation échue : expired, principal prévenu par identity.school_teacher_invitation_expired ; le lien
     * d'activation d'une adresse inconnue cesse de valoir (un renvoi le rétablit).
     */
    private static void expire(Connection connection, SchoolStore.Tx tx, Invitation invitation) throws SQLException {
        FollowerStore.execute(connection, """
                update identity.school_teacher_invitations set status = 'expired', decided_at = now() where id = ?
                """, invitation.id());
        if (invitation.invitationId() != null && invitation.teacherId() == null) {
            FollowerStore.execute(connection, """
                    update identity.invitations set cancelled_at = now()
                    where id = ? and accepted_at is null and cancelled_at is null
                    """, invitation.invitationId());
        }
        School school = school(connection, invitation.schoolId());
        tx.event("identity.school_teacher_invitation_expired", invitation.schoolId(), null,
                data(invitation, null, school.principalId(), school.name()));
    }

    /** Compte qui porte l'adresse (profil, ou invitation acceptée), hors comptes effacés ; null si aucun. */
    private static Target target(Connection connection, String email) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select p.id, p.role, p.status,
                       exists (select 1 from identity.school_members m join identity.schools s on s.id = m.school_id
                               where m.profile_id = p.id and m.status = 'active' and s.deleted_at is null) as in_school
                from identity.profiles p
                where p.status <> 'erased'
                  and (lower(p.email) = lower(?) or exists (select 1 from identity.invitations i
                       where i.invited_user_id = p.id and i.accepted_at is not null and lower(i.email) = lower(?)))
                order by p.created_at, p.id limit 1
                """)) {
            query.setString(1, email);
            query.setString(2, email);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new Target(rows.getObject("id", UUID.class), rows.getString("role"), rows.getString("status"),
                        rows.getBoolean("in_school"));
            }
        }
    }

    /** Lien d'activation encore valable pour cette adresse (invitation d'un autre auteur ou inscription en cours). */
    private static boolean activationPending(Connection connection, String email) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select 1 from identity.invitations
                where email = ? and accepted_at is null and cancelled_at is null and expires_at > now()
                """)) {
            query.setString(1, email);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next();
            }
        }
    }

    private static String email(Connection connection, UUID profileId) throws SQLException {
        if (profileId == null) return null;
        try (PreparedStatement query = connection.prepareStatement("""
                select coalesce(p.email, (select i.email from identity.invitations i
                                          where i.invited_user_id = p.id and i.accepted_at is not null limit 1))
                from identity.profiles p where p.id = ? and p.status <> 'erased'
                """)) {
            query.setObject(1, profileId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    /** École d'une invitation : nom et principal (la ligne d'une école supprimée reste). */
    private record School(String name, UUID principalId) {}

    private static School school(Connection connection, UUID schoolId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(
                "select name, principal_id from identity.schools where id = ?")) {
            query.setObject(1, schoolId);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? new School(rows.getString("name"), rows.getObject("principal_id", UUID.class))
                        : new School(null, null);
            }
        }
    }

    private static void close(Connection connection, UUID id, String status, UUID by) throws SQLException {
        FollowerStore.execute(connection, """
                update identity.school_teacher_invitations set status = ?, decided_at = now(), decided_by = ? where id = ?
                """, status, by, id);
    }

    /** Professeur entré dans une école : ses autres invitations en attente sont déclinées (joined_other_school). */
    private static void declineOthers(Connection connection, SchoolStore.Tx tx, UUID teacherId, UUID accepted)
            throws SQLException {
        List<UUID> others = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement("""
                select id from identity.school_teacher_invitations
                where teacher_id = ? and status = 'pending' and id <> ? for update
                """)) {
            query.setObject(1, teacherId);
            query.setObject(2, accepted);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) others.add(rows.getObject(1, UUID.class));
            }
        }
        for (UUID id : others) {
            Invitation invitation = find(connection, id, false);
            close(connection, id, "declined", teacherId);
            School school = school(connection, invitation.schoolId());
            Map<String, Object> data = data(invitation, teacherId, school.principalId(), school.name());
            data.put("reason", "joined_other_school");
            tx.event("identity.school_teacher_invitation_declined", invitation.schoolId(), null, data);
        }
    }

    /**
     * Administrateurs actifs qui gèrent les écoles (droit « schools.manage » : supra, chef sauf retrait, administrateur
     * à qui il a été donné), à prévenir d'un compte professeur ouvert par une école.
     */
    static List<UUID> schoolManagers(Connection connection) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select p.id from identity.profiles p
                where p.role = 'admin' and p.status = 'active'
                  and (p.admin_rank = 'super'
                       or coalesce((select r.granted from identity.account_rights r
                                    where r.profile_id = p.id and r.right_name = 'schools.manage'),
                                   p.admin_rank = 'chief'))
                order by p.id limit 50
                """); ResultSet rows = query.executeQuery()) {
            List<UUID> ids = new ArrayList<>();
            while (rows.next()) ids.add(rows.getObject(1, UUID.class));
            return ids;
        }
    }

    /**
     * Données d'un événement d'invitation : école, auteur, invitation, genre, professeur (null pour une adresse inconnue
     * avant l'ouverture du compte), principal et nom de l'école (avis de Suivi) ; jamais l'adresse ni le nom saisis.
     */
    private static Map<String, Object> data(Invitation invitation, UUID by, UUID principalId, String schoolName) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("schoolId", invitation.schoolId().toString());
        data.put("by", by == null ? null : by.toString());
        data.put("invitationId", invitation.id().toString());
        data.put("kind", invitation.kind());
        data.put("teacherId", invitation.teacherId() == null ? null : invitation.teacherId().toString());
        data.put("principalId", principalId == null ? null : principalId.toString());
        data.put("schoolName", schoolName);
        return data;
    }
}
