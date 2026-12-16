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

/**
 * Élèves de moins de 15 ans sans suiveur accepté (EVO-102). L'échéance (profiles.follower_deadline_at) est tenue par
 * les déclencheurs de la migration 20261224000100 : posée avec « moins de 15 ans », effacée par un lien actif,
 * relancée pour 30 jours quand le dernier lien actif prend fin. Ce magasin la lit (profil, fiche des suiveurs,
 * administration) et fait le passage quotidien : rappels idempotents (minor_reminders), relance des parents invités,
 * élèves à supprimer.
 */
@ApplicationScoped
class MinorStore {
    static final int LIST_LIMIT = 500;
    /** Élèves supprimés par passage du traitement quotidien. */
    static final int DELETION_BATCH = 50;

    @Inject Database db;
    @Inject IdentityStore identities;
    @Inject DeletionStore deletions;

    /** Échéance d'un élève de moins de 15 ans ; deadline null quand un suiveur a accepté le lien. */
    record Minor(OffsetDateTime deadline, boolean followerAccepted) {
        IdentityCheckResource.MinorStatus view(OffsetDateTime now) {
            return new IdentityCheckResource.MinorStatus(IdentityStore.text(deadline), followerAccepted,
                    deadline == null ? null : MinorRules.daysLeft(deadline, now));
        }
    }

    /** Rappel du jour à l'élève et à son professeur référent (avis par l'événement, courriels après la transaction). */
    record Reminder(UUID learnerId, String learnerEmail, UUID teacherId, String teacherEmail, OffsetDateTime deadline,
                    int day, int daysLeft) {}

    /** Relance d'un parent invité qui n'a pas encore de compte (invitation de suivi en attente). */
    record Relaunch(UUID invitationId, String email, String displayName, UUID invitedUserId, UUID learnerId,
                    OffsetDateTime deadline) {}

    record Pass(List<Reminder> reminders, List<Relaunch> relaunches) {}

    Minor minor(UUID learnerId) {
        return db.read("read minor deadline", connection -> minor(connection, learnerId));
    }

    /** Échéance d'un élève, ou null s'il n'a pas moins de 15 ans (ou si son compte est effacé). */
    static Minor minor(Connection connection, UUID learnerId) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("""
                select p.under_15, p.follower_deadline_at,
                       exists (select 1 from identity.follower_links l
                               where l.learner_id = p.id and l.status = 'active') as accepted
                from identity.profiles p where p.id = ? and p.status <> 'erased'
                """)) {
            query.setObject(1, learnerId);
            try (ResultSet rows = query.executeQuery()) {
                if (!rows.next() || !rows.getBoolean("under_15")) return null;
                return new Minor(rows.getObject("follower_deadline_at", OffsetDateTime.class), rows.getBoolean("accepted"));
            }
        }
    }

    /** Élèves de moins de 15 ans sans suiveur accepté, échéance la plus proche d'abord (administration). */
    List<IdentityCheckResource.AdminMinor> list() {
        return db.read("list minors without follower", connection -> {
            List<IdentityCheckResource.AdminMinor> minors = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select p.id, p.display_name, p.photo_url, p.teacher_id, t.display_name as teacher_name,
                           p.follower_deadline_at,
                           (select count(*) from identity.follower_links l
                            where l.learner_id = p.id and l.status in ('invited', 'pending_learner')
                              and l.expires_at > now()) as pending_followers,
                           now() as checked_at
                    from identity.profiles p
                    left join identity.profiles t on t.id = p.teacher_id
                    where p.follower_deadline_at is not null and p.status <> 'erased'
                    order by p.follower_deadline_at, p.id
                    limit ?
                    """)) {
                query.setInt(1, LIST_LIMIT);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        OffsetDateTime deadline = rows.getObject("follower_deadline_at", OffsetDateTime.class);
                        OffsetDateTime now = rows.getObject("checked_at", OffsetDateTime.class);
                        minors.add(new IdentityCheckResource.AdminMinor(rows.getObject("id", UUID.class),
                                rows.getString("display_name"), rows.getString("photo_url"),
                                rows.getObject("teacher_id", UUID.class), rows.getString("teacher_name"),
                                IdentityStore.text(deadline), MinorRules.daysLeft(deadline, now),
                                MinorRules.urgent(deadline, now), rows.getInt("pending_followers")));
                    }
                }
            }
            return minors;
        });
    }

    /** Élèves à moins de 7 jours de l'échéance (« À traiter » de l'administration). */
    int urgentCount() {
        return db.read("count urgent minors", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*) from identity.profiles
                    where follower_deadline_at is not null and status <> 'erased'
                      and follower_deadline_at < now() + make_interval(days => ?)
                    """)) {
                query.setInt(1, (int) MinorRules.ADMIN_NOTICE.toDays());
                try (ResultSet rows = query.executeQuery()) {
                    rows.next();
                    return rows.getInt(1);
                }
            }
        });
    }

    /**
     * Rappels du jour (J+7, J+14, J+21, J+23 à J+29, jours civils de Paris) : un par élève et par jour d'une même
     * échéance, noté dans minor_reminders avec l'événement identity.minor_follower_reminder (avis de l'élève et du
     * référent par Suivi) ; relance des parents invités sans compte, une par invitation et par jour au plus, avec 7
     * jours de plus pour accepter. Rejoué le même jour, le passage ne renvoie rien.
     */
    Pass remind(String requestId) {
        return db.transaction("remind minors", connection -> {
            OffsetDateTime now = now(connection);
            List<Reminder> reminders = new ArrayList<>();
            List<Relaunch> relaunches = new ArrayList<>();
            List<Map<String, Object>> minors = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select p.id, p.email, p.teacher_id, p.follower_deadline_at, t.email as teacher_email,
                           t.status as teacher_status
                    from identity.profiles p
                    left join identity.profiles t on t.id = p.teacher_id
                    where p.follower_deadline_at is not null and p.follower_deadline_at > now() and p.status <> 'erased'
                    order by p.follower_deadline_at, p.id
                    for update of p skip locked
                    """); ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    Map<String, Object> minor = new HashMap<>();
                    minor.put("id", rows.getObject("id", UUID.class));
                    minor.put("email", rows.getString("email"));
                    minor.put("teacherId", rows.getObject("teacher_id", UUID.class));
                    minor.put("teacherEmail", "active".equals(rows.getString("teacher_status"))
                            ? rows.getString("teacher_email") : null);
                    minor.put("deadline", rows.getObject("follower_deadline_at", OffsetDateTime.class));
                    minors.add(minor);
                }
            }
            for (Map<String, Object> minor : minors) {
                UUID learnerId = (UUID) minor.get("id");
                OffsetDateTime deadline = (OffsetDateTime) minor.get("deadline");
                int day = MinorRules.day(deadline, now);
                if (!MinorRules.reminderDay(day)) continue;
                int daysLeft = MinorRules.daysLeft(deadline, now);
                UUID teacherId = (UUID) minor.get("teacherId");
                if (noted(connection, learnerId, deadline, day, "learner", null)) {
                    Map<String, Object> data = new HashMap<>();
                    data.put("learnerId", learnerId.toString());
                    data.put("teacherId", teacherId == null ? null : teacherId.toString());
                    data.put("deadline", IdentityStore.text(deadline));
                    data.put("daysLeft", daysLeft);
                    data.put("day", day);
                    db.record(connection, "identity.minor_follower_reminder", "account", learnerId, learnerId, requestId,
                            data);
                    reminders.add(new Reminder(learnerId, (String) minor.get("email"), teacherId,
                            (String) minor.get("teacherEmail"), deadline, day, daysLeft));
                }
                relaunches.addAll(relaunch(connection, learnerId, deadline, day));
            }
            return new Pass(reminders, relaunches);
        });
    }

    /** Invitations de suivi en attente d'un parent sans compte : relancées une fois par jour au plus. */
    private static List<Relaunch> relaunch(Connection connection, UUID learnerId, OffsetDateTime deadline, int day)
            throws SQLException {
        List<Relaunch> relaunches = new ArrayList<>();
        List<Relaunch> candidates = new ArrayList<>();
        try (PreparedStatement query = connection.prepareStatement("""
                select distinct i.id, i.email, i.display_name, i.invited_user_id
                from identity.follower_links l
                join identity.invitations i on i.id = l.invitation_id
                where l.learner_id = ? and l.status = 'invited' and l.follower_id is null
                  and i.role = 'follower' and i.accepted_at is null and i.cancelled_at is null
                  and not exists (select 1 from identity.minor_reminders r
                                  where r.invitation_id = i.id
                                    and (r.sent_at at time zone 'Europe/Paris')::date
                                        = (now() at time zone 'Europe/Paris')::date)
                """)) {
            query.setObject(1, learnerId);
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) {
                    candidates.add(new Relaunch(rows.getObject("id", UUID.class), rows.getString("email"),
                            rows.getString("display_name"), rows.getObject("invited_user_id", UUID.class), learnerId,
                            deadline));
                }
            }
        }
        for (Relaunch candidate : candidates) {
            if (!noted(connection, learnerId, deadline, day, "parent", candidate.invitationId())) continue;
            int days = (int) MinorRules.RELAUNCH_VALIDITY.toDays();
            FollowerStore.execute(connection, """
                    update identity.follower_links set expires_at = greatest(expires_at, now() + make_interval(days => ?))
                    where learner_id = ? and invitation_id = ? and status = 'invited' and follower_id is null
                    """, days, learnerId, candidate.invitationId());
            FollowerStore.execute(connection, """
                    update identity.invitations set expires_at = greatest(expires_at, now() + make_interval(days => ?))
                    where id = ?
                    """, days, candidate.invitationId());
            relaunches.add(candidate);
        }
        return relaunches;
    }

    /** Note un rappel ; faux s'il avait déjà été envoyé (passage rejoué). */
    private static boolean noted(Connection connection, UUID learnerId, OffsetDateTime deadline, int day, String audience,
                                 UUID invitationId) throws SQLException {
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into identity.minor_reminders (learner_id, deadline_at, day, audience, invitation_id)
                values (?, ?, ?, ?, ?) on conflict do nothing
                """)) {
            FollowerStore.bind(insert, learnerId, deadline, (short) day, audience, invitationId);
            return insert.executeUpdate() == 1;
        }
    }

    /** Élèves dont l'échéance est passée, à supprimer par le traitement quotidien. */
    List<UUID> due() {
        return db.read("list minors due", connection -> {
            List<UUID> due = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select id from identity.profiles
                    where follower_deadline_at is not null and follower_deadline_at <= now() and status <> 'erased'
                    order by follower_deadline_at, id limit ?
                    """)) {
                query.setInt(1, DELETION_BATCH);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) due.add(rows.getObject(1, UUID.class));
                }
            }
            return due;
        });
    }

    /**
     * Programme la suppression immédiate d'un élève dont l'échéance est passée (demande « system », motif fixe) et
     * note l'événement identity.minor_deleted_without_follower (avis du référent). Null si un suiveur a accepté entre
     * la liste et la demande (l'échéance a disparu) : rien n'est programmé.
     */
    UUID scheduleDeletion(UUID learnerId, String requestId) {
        return db.transaction("schedule minor deletion", connection -> {
            Account target = identities.lock(connection, learnerId);
            OffsetDateTime deadline = null;
            try (PreparedStatement query = connection.prepareStatement("""
                    select follower_deadline_at from identity.profiles
                    where id = ? and follower_deadline_at <= now() and status <> 'erased'
                    """)) {
                query.setObject(1, learnerId);
                try (ResultSet rows = query.executeQuery()) {
                    if (rows.next()) deadline = rows.getObject(1, OffsetDateTime.class);
                }
            }
            if (deadline == null || !target.is("learner")) return null;
            // Suppression déjà demandée par le système (effacement interrompu, repris le lendemain) : aucun nouvel avis.
            boolean already = target.deletion() != null && "system".equals(target.deletion().requestedBy());
            UUID deletionId = deletions.scheduleBySystem(connection, target, MinorRules.DELETION_REASON, requestId);
            if (already) return deletionId;
            Map<String, Object> data = new HashMap<>();
            data.put("learnerId", learnerId.toString());
            data.put("teacherId", target.teacherId() == null ? null : target.teacherId().toString());
            data.put("deadline", IdentityStore.text(deadline));
            db.record(connection, "identity.minor_deleted_without_follower", "account", learnerId, learnerId, requestId,
                    data);
            return deletionId;
        });
    }

    /** Rappels des échéances closes depuis plus de 60 jours (journal sans donnée personnelle). */
    int purge() {
        return db.read("purge minor reminders", connection -> FollowerStore.execute(connection,
                "delete from identity.minor_reminders where deadline_at < now() - interval '60 days'"));
    }

    private static OffsetDateTime now(Connection connection) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("select now()"); ResultSet rows = query.executeQuery()) {
            rows.next();
            return rows.getObject(1, OffsetDateTime.class);
        }
    }
}
