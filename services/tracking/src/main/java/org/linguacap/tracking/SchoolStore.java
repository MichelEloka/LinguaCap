package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.JournalRules.Cursor;
import org.linguacap.tracking.SchoolRules.MemberRow;
import org.linguacap.tracking.SchoolRules.SchoolRow;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Écoles dans le schéma tracking (EVO-099 à EVO-101) : projection des événements d'Identités (écoles, adhésions, moins de
 * 15 ans, supra administrateur), journal « qui a fait quoi » (événements des producteurs et actions de Suivi), points de
 * la semaine, réglage du classement, fil de l'école et messages entre élèves. Les droits sont décidés avant l'appel
 * (SchoolRules) ; débits et idempotence (clientId) sont vérifiés ici, sous un verrou consultatif par auteur.
 *
 * <p>Points de la semaine (lundi 00:00, Paris), d'après les projections existantes : séances terminées
 * ({@code tracking.sessions.completed_at}, événements learning.session_completed et plan_validated), exercices réussis
 * (activités de séance terminées, {@code learning.activity_progressed} avec completed vrai, une fois par séance et
 * activité, et bilans validés, {@code assessment.attempt_graded} decision validated), missions validées
 * ({@code assessment.mission_reviewed} decision validated, une fois par mission), jours travaillés (jours de Paris ayant
 * une activité, {@code tracking.activity}).
 */
@ApplicationScoped
class SchoolStore {
    private static final Logger LOG = Logger.getLogger(SchoolStore.class);
    /** Débit : 20 publications ou messages entre élèves par auteur et par 10 minutes. */
    static final int PER_WINDOW = ExchangeRules.MESSAGES_PER_WINDOW;

    @Inject AgroalDataSource dataSource;

    /** Supra administrateurs déjà projetés par l'instance (évite une écriture à chaque requête). */
    private final Set<UUID> supers = java.util.concurrent.ConcurrentHashMap.newKeySet();
    /** Droit messages.team déjà projeté par ce processus (EVO-144) : compte → valeur. */
    private final Map<UUID, Boolean> teamWriters = new java.util.concurrent.ConcurrentHashMap<>();

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    // --- Projection des événements ------------------------------------------------------------------------------

    /**
     * Applique un événement importé : entrée du journal (état d'avant l'événement : école de l'auteur à ce moment), puis
     * projection des écoles et de l'état des comptes. Rejouable sans effet double (rebuild, import relu).
     */
    static void apply(Connection connection, Event event) throws SQLException {
        journal(connection, event);
        project(connection, event);
    }

    /** Projection des événements d'Identités sur les écoles (plan §1) et l'état des comptes. */
    static void project(Connection connection, Event event) throws SQLException {
        if (!event.type().startsWith("identity.")) return;
        JsonNode data = event.data();
        UUID school = JournalRules.uuid(data, "schoolId");
        UUID member = JournalRules.uuid(data, "memberId");
        OffsetDateTime at = event.occurredAt();
        switch (event.type()) {
            case "identity.school_created" -> {
                if (school == null) return;
                UUID principal = JournalRules.uuid(data, "principalId");
                execute(connection, """
                        insert into tracking.schools (id, name, status, principal_id, created_at, updated_at)
                        values (?, left(coalesce(?, ''), 160), 'active', ?, ?, ?)
                        on conflict (id) do update set name = excluded.name,
                            principal_id = coalesce(excluded.principal_id, schools.principal_id), updated_at = excluded.updated_at
                        """, school, data.path("name").asText(null), principal, at, at);
                if (principal != null) join(connection, school, principal, SchoolRules.PRINCIPAL, at);
            }
            case "identity.school_updated" -> {
                if (school == null) return;
                ensure(connection, school, at);
                if (data.hasNonNull("name")) {
                    execute(connection, "update tracking.schools set name = left(?, 160), updated_at = ? where id = ?",
                            data.path("name").asText(), at, school);
                }
            }
            case "identity.school_settings_changed" -> {
                if (school == null) return;
                ensure(connection, school, at);
                JsonNode settings = data.path("settings").isObject() ? data.path("settings") : data;
                Boolean wall = flag(settings, "wallEnabled", "wall_enabled");
                Boolean peers = flag(settings, "peerMessages", "peer_messages");
                Boolean ranking = flag(settings, "rankingEnabled", "ranking_enabled");
                execute(connection, """
                        update tracking.schools set wall_enabled = coalesce(?, wall_enabled),
                            peer_messages = coalesce(?, peer_messages), ranking_enabled = coalesce(?, ranking_enabled),
                            updated_at = ?
                        where id = ?
                        """, wall, peers, ranking, at, school);
            }
            case "identity.school_member_joined" -> {
                if (school == null || member == null) return;
                ensure(connection, school, at);
                join(connection, school, member, role(data.path("role").asText()), at);
            }
            case "identity.school_request_created" -> {
                if (school == null || member == null) return;
                ensure(connection, school, at);
                execute(connection, """
                        insert into tracking.school_members (school_id, profile_id, role, status, since)
                        values (?, ?, ?, 'pending', ?) on conflict (school_id, profile_id) do nothing
                        """, school, member, role(data.path("role").asText()), at);
            }
            case "identity.school_request_refused", "identity.school_request_cancelled",
                 "identity.school_request_withdrawn" -> {
                if (member == null) return;
                execute(connection, """
                        delete from tracking.school_members
                        where profile_id = ? and status = 'pending' and (?::uuid is null or school_id = ?::uuid)
                        """, member, school, school);
            }
            case "identity.school_member_left" -> {
                if (school == null || member == null) return;
                execute(connection, "delete from tracking.school_members where school_id = ? and profile_id = ?", school,
                        member);
            }
            case "identity.school_principal_changed" -> {
                UUID from = JournalRules.uuid(data, "from");
                UUID to = JournalRules.uuid(data, "to");
                if (school == null || to == null) return;
                ensure(connection, school, at);
                execute(connection, "update tracking.schools set principal_id = ?, updated_at = ? where id = ?", to, at, school);
                if (from != null && !from.equals(to)) {
                    execute(connection, """
                            update tracking.school_members set role = 'teacher'
                            where school_id = ? and profile_id = ? and role = 'principal'
                            """, school, from);
                }
                join(connection, school, to, SchoolRules.PRINCIPAL, at);
            }
            case "identity.school_suspended", "identity.school_reactivated", "identity.school_deleted" -> {
                if (school == null) return;
                ensure(connection, school, at);
                String status = switch (event.type()) {
                    case "identity.school_suspended" -> "suspended";
                    case "identity.school_reactivated" -> "active";
                    default -> "deleted";
                };
                execute(connection, "update tracking.schools set status = ?, updated_at = ? where id = ? and status <> 'deleted'",
                        status, at, school);
                if ("deleted".equals(status)) {
                    execute(connection, "delete from tracking.school_members where school_id = ? and ?::uuid is not null",
                            school, school);
                }
            }
            case "identity.learner_under_fifteen_changed" -> {
                UUID learner = event.subjectId() != null ? event.subjectId() : event.learnerId();
                if (learner != null && data.has("under15")) under15(connection, learner, data.path("under15").asBoolean());
            }
            case "identity.account_activated" -> {
                // Invitation d'un élève de moins de 15 ans : la mention est recopiée sur son profil à l'activation.
                UUID invitation = JournalRules.uuid(data, "invitationId");
                UUID account = event.subjectId() != null ? event.subjectId() : event.learnerId();
                if (invitation == null || account == null || !"learner".equals(data.path("role").asText())) return;
                try (var query = connection.prepareStatement("""
                        select coalesce((data ->> 'under15')::boolean, false) from tracking.event_log
                        where producer = 'identity' and type = 'identity.invitation_sent' and subject_id = ?
                        order by occurred_at desc limit 1
                        """)) {
                    query.setString(1, invitation.toString());
                    try (var rows = query.executeQuery()) {
                        if (rows.next() && rows.getBoolean(1)) under15(connection, account, true);
                    }
                }
            }
            case "identity.super_admin_claimed" -> {
                if (event.subjectId() != null) {
                    superAdmin(connection, event.subjectId(), true);
                    teamWriter(connection, event.subjectId(), true);
                }
            }
            case "identity.super_admin_transferred" -> {
                UUID from = JournalRules.uuid(data, "from");
                UUID to = JournalRules.uuid(data, "to");
                if (from != null) superAdmin(connection, from, false);
                if (to != null) superAdmin(connection, to, true);
                // L'ancien supra devient chef : tous deux gardent le droit d'écrire au nom de l'équipe (EVO-144).
                if (from != null) teamWriter(connection, from, true);
                if (to != null) teamWriter(connection, to, true);
            }
            // EVO-144 : droit messages.team projeté (droits effectifs ; rang : chef et supra l'ont d'office).
            case "identity.rights_changed" -> {
                if (event.subjectId() == null || !data.path("rights").isArray()) return;
                boolean granted = false;
                for (JsonNode right : data.path("rights")) granted |= ExchangeRules.TEAM_RIGHT.equals(right.asText());
                teamWriter(connection, event.subjectId(), granted);
            }
            case "identity.admin_rank_changed" -> {
                if (event.subjectId() == null) return;
                String to = data.path("to").asText("");
                teamWriter(connection, event.subjectId(), "chief".equals(to) || "super".equals(to));
            }
            case "identity.role_changed" -> {
                // Un nouveau rôle repart des droits par défaut : un administrateur simple n'a pas messages.team.
                if (event.subjectId() != null) teamWriter(connection, event.subjectId(), false);
            }
            case "identity.account_erased" -> {
                UUID account = event.subjectId();
                if (account == null) return;
                execute(connection, "delete from tracking.school_members where profile_id = ? and ?::uuid is not null",
                        account, account);
                execute(connection, "delete from tracking.account_flags where account_id = ? and ?::uuid is not null",
                        account, account);
            }
            default -> { }
        }
    }

    private static String role(String value) {
        return SchoolRules.PRINCIPAL.equals(value) || SchoolRules.TEACHER.equals(value) ? value : SchoolRules.LEARNER;
    }

    private static Boolean flag(JsonNode settings, String camel, String snake) {
        JsonNode value = settings.has(camel) ? settings.get(camel) : settings.get(snake);
        return value != null && value.isBoolean() ? value.booleanValue() : null;
    }

    /** École connue d'un événement arrivé avant sa création (reprise) : ligne minimale, complétée ensuite. */
    private static void ensure(Connection connection, UUID school, OffsetDateTime at) throws SQLException {
        execute(connection, """
                insert into tracking.schools (id, created_at, updated_at) values (?, ?, ?) on conflict (id) do nothing
                """, school, at, at);
    }

    /** Membre actif d'une école ; un profil n'a qu'une adhésion (les autres, en attente ailleurs, sont retirées). */
    private static void join(Connection connection, UUID school, UUID profile, String role, OffsetDateTime at)
            throws SQLException {
        execute(connection, "delete from tracking.school_members where profile_id = ? and school_id <> ?", profile, school);
        execute(connection, """
                insert into tracking.school_members (school_id, profile_id, role, status, since) values (?, ?, ?, 'active', ?)
                on conflict (school_id, profile_id) do update set role = excluded.role, status = 'active',
                    since = case when school_members.status = 'active' then school_members.since else excluded.since end
                """, school, profile, role, at);
    }

    static void under15(Connection connection, UUID account, boolean value) throws SQLException {
        execute(connection, """
                insert into tracking.account_flags (account_id, under_15) values (?, ?)
                on conflict (account_id) do update set under_15 = excluded.under_15, updated_at = now()
                where account_flags.under_15 <> excluded.under_15
                """, account, value);
    }

    static void superAdmin(Connection connection, UUID account, boolean value) throws SQLException {
        execute(connection, """
                insert into tracking.account_flags (account_id, super_admin) values (?, ?)
                on conflict (account_id) do update set super_admin = excluded.super_admin, updated_at = now()
                where account_flags.super_admin <> excluded.super_admin
                """, account, value);
    }

    // --- Journal ------------------------------------------------------------------------------------------------

    /** Entrée du journal pour un événement importé d'un producteur (auteur obligatoire, règles de JournalRules). */
    static void journal(Connection connection, Event event) throws SQLException {
        JsonNode data = event.data();
        UUID actor = event.actorId();
        UUID learner = JournalRules.learner(event.type(), data, event.learnerId());
        if (!JournalRules.recorded(event.type(), actor, learner, data)) return;
        UUID member = JournalRules.uuid(data, "memberId");
        UUID subject = member != null ? member : event.subjectId();
        UUID target = JournalRules.target(event.type(), data, learner, event.subjectId());
        if (actor.equals(target)) target = null;
        record(connection, event.id(), event.occurredAt(), actor, event.type(), learner, target,
                JournalRules.uuid(data, "schoolId"), JournalRules.summary(event.type(), data, actor, subject), false);
    }

    /**
     * Action de Suivi dans la transaction de {@code connection} : phrase du type d'action, auteur réel seulement.
     *
     * @param school    école concernée, sinon celle de l'élève (membre actif)
     * @param adminOnly entrée lue par l'administration seule (messages entre élèves, classement)
     */
    static void own(Connection connection, UUID actor, String action, UUID learner, UUID target, UUID school,
                    boolean adminOnly) throws SQLException {
        if (JournalRules.technical(actor)) return;
        record(connection, UUID.randomUUID(), OffsetDateTime.now(), actor, action, learner,
                target != null && target.equals(actor) ? null : target, school,
                JournalRules.SUMMARIES.getOrDefault(action, JournalRules.GENERIC), adminOnly);
    }

    /**
     * Écrit une entrée (sans doublon au rejeu) avec les noms et les rôles figés : nom retenu par Suivi, rôle de membre
     * d'une école sinon rôle chez Identités, école de l'auteur (membre actif), école concernée (donnée, sinon celle de
     * l'élève). Jamais pour le supra administrateur.
     */
    static void record(Connection connection, UUID eventId, OffsetDateTime at, UUID actor, String action, UUID learner,
                       UUID target, UUID school, String summary, boolean adminOnly) throws SQLException {
        if (!JournalRules.validAction(action)) return;
        try (var insert = connection.prepareStatement("""
                insert into tracking.activity_log (event_id, occurred_at, actor_id, actor_name, actor_role, actor_school_id,
                    learner_id, learner_name, target_id, target_name, school_id, action, summary, admin_only)
                select ?, ?, a.id, left(pa.display_name, 160), coalesce(ma.role, pa.role), ma.school_id,
                       ?::uuid, left(pl.display_name, 160), ?::uuid, left(pt.display_name, 160),
                       coalesce(?::uuid, ml.school_id), ?, left(?, 200), ?
                from (select ?::uuid as id) a
                left join tracking.people pa on pa.id = a.id
                left join lateral (
                    select m.school_id, m.role from tracking.school_members m
                    join tracking.schools s on s.id = m.school_id and s.status <> 'deleted'
                    where m.profile_id = a.id and m.status = 'active' limit 1) ma on true
                left join tracking.people pl on pl.id = ?::uuid
                left join tracking.people pt on pt.id = ?::uuid
                left join lateral (
                    select m.school_id from tracking.school_members m
                    join tracking.schools s on s.id = m.school_id and s.status <> 'deleted'
                    where m.profile_id = ?::uuid and m.role = 'learner' and m.status = 'active' limit 1) ml on true
                where not exists (select 1 from tracking.account_flags f where f.account_id = a.id and f.super_admin)
                on conflict (event_id) do nothing
                """)) {
            bind(insert, eventId, at, learner, target, school, action, summary, adminOnly, actor, learner, target, learner);
            insert.executeUpdate();
        }
    }

    /** Portée d'une lecture du journal. */
    enum Scope { SCHOOL, LEARNER, ADMIN }

    /**
     * Lecture du journal : école (actions de ses professeurs et événements de l'école concernant l'école), élève (tout
     * ce qui le concerne) ou administration (tout, filtres) ; jamais les entrées réservées à l'administration hors de
     * sa portée ; jamais le supra administrateur.
     */
    record JournalQuery(Scope scope, UUID scopeId, UUID actorId, UUID learnerId, UUID schoolId, String type,
                        OffsetDateTime from, OffsetDateTime to) {}

    record JournalRow(UUID eventId, OffsetDateTime occurredAt, UUID actorId, String actorName, String actorRole,
                      UUID actorSchoolId, String actorSchoolName, UUID learnerId, String learnerName, UUID targetId,
                      String targetName, UUID schoolId, String schoolName, String action, String summary) {}

    List<JournalRow> journal(JournalQuery query, Cursor cursor, int limit) {
        return read("read journal", connection -> journal(connection, query, cursor, limit));
    }

    static List<JournalRow> journal(Connection connection, JournalQuery query, Cursor cursor, int limit) throws SQLException {
        StringBuilder sql = new StringBuilder("""
                select l.event_id, l.occurred_at, l.actor_id, coalesce(l.actor_name, pa.display_name) as actor_name,
                       l.actor_role, l.actor_school_id, sa.name as actor_school_name, l.learner_id,
                       coalesce(l.learner_name, pl.display_name) as learner_name, l.target_id,
                       coalesce(l.target_name, pt.display_name) as target_name, l.school_id, s.name as school_name,
                       l.action, l.summary
                from tracking.activity_log l
                left join tracking.people pa on pa.id = l.actor_id
                left join tracking.people pl on pl.id = l.learner_id
                left join tracking.people pt on pt.id = l.target_id
                left join tracking.schools s on s.id = l.school_id
                left join tracking.schools sa on sa.id = l.actor_school_id
                where not exists (select 1 from tracking.account_flags f where f.account_id = l.actor_id and f.super_admin)
                """);
        List<Object> values = new ArrayList<>();
        switch (query.scope()) {
            case SCHOOL -> {
                sql.append("""
                         and l.school_id = ? and not l.admin_only and (
                            (l.actor_school_id = ? and l.actor_role in ('principal', 'teacher'))
                            or starts_with(l.action, 'identity.school_') or starts_with(l.action, 'tracking.wall_'))
                        """);
                values.add(query.scopeId());
                values.add(query.scopeId());
            }
            case LEARNER -> {
                sql.append(" and l.learner_id = ? and not l.admin_only");
                values.add(query.scopeId());
            }
            default -> { }
        }
        if (query.actorId() != null) {
            sql.append(" and l.actor_id = ?");
            values.add(query.actorId());
        }
        if (query.learnerId() != null) {
            sql.append(" and l.learner_id = ?");
            values.add(query.learnerId());
        }
        if (query.schoolId() != null) {
            sql.append(" and (l.school_id = ? or l.actor_school_id = ?)");
            values.add(query.schoolId());
            values.add(query.schoolId());
        }
        if (query.type() != null) {
            sql.append(query.type().contains(".") ? " and l.action = ?" : " and starts_with(l.action, ? || '.')");
            values.add(query.type());
        }
        if (query.from() != null) {
            sql.append(" and l.occurred_at >= ?");
            values.add(query.from());
        }
        if (query.to() != null) {
            sql.append(" and l.occurred_at < ?");
            values.add(query.to());
        }
        if (cursor != null) {
            sql.append(" and (l.occurred_at, l.event_id) < (?, ?)");
            values.add(cursor.at());
            values.add(cursor.id());
        }
        sql.append(" order by l.occurred_at desc, l.event_id desc limit ?");
        values.add(limit);
        List<JournalRow> rows = new ArrayList<>();
        try (var select = connection.prepareStatement(sql.toString())) {
            bind(select, values.toArray());
            try (var result = select.executeQuery()) {
                while (result.next()) {
                    rows.add(new JournalRow(result.getObject("event_id", UUID.class),
                            result.getObject("occurred_at", OffsetDateTime.class), result.getObject("actor_id", UUID.class),
                            result.getString("actor_name"), result.getString("actor_role"),
                            result.getObject("actor_school_id", UUID.class), result.getString("actor_school_name"),
                            result.getObject("learner_id", UUID.class), result.getString("learner_name"),
                            result.getObject("target_id", UUID.class), result.getString("target_name"),
                            result.getObject("school_id", UUID.class), result.getString("school_name"),
                            result.getString("action"), result.getString("summary")));
                }
            }
        }
        return rows;
    }

    // --- Écoles et adhésions ------------------------------------------------------------------------------------

    SchoolRow school(UUID id) {
        return read("read school", connection -> school(connection, id));
    }

    static SchoolRow school(Connection connection, UUID id) throws SQLException {
        if (id == null) return null;
        try (var query = connection.prepareStatement("""
                select id, name, status, principal_id, wall_enabled, peer_messages, ranking_enabled
                from tracking.schools where id = ?
                """)) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new SchoolRow(rows.getObject("id", UUID.class), rows.getString("name"), rows.getString("status"),
                        rows.getObject("principal_id", UUID.class), rows.getBoolean("wall_enabled"),
                        rows.getBoolean("peer_messages"), rows.getBoolean("ranking_enabled"));
            }
        }
    }

    MemberRow membership(UUID profile) {
        return read("read membership", connection -> membership(connection, profile));
    }

    /** Adhésion d'un profil : l'active d'abord, sinon celle en attente ; null sans école. */
    static MemberRow membership(Connection connection, UUID profile) throws SQLException {
        return memberships(connection, List.of(profile)).get(profile);
    }

    Map<UUID, MemberRow> memberships(Collection<UUID> profiles) {
        if (profiles.isEmpty()) return Map.of();
        return read("read memberships", connection -> memberships(connection, profiles));
    }

    static Map<UUID, MemberRow> memberships(Connection connection, Collection<UUID> profiles) throws SQLException {
        Map<UUID, MemberRow> found = new HashMap<>();
        if (profiles.isEmpty()) return found;
        try (var query = connection.prepareStatement("""
                select distinct on (profile_id) school_id, profile_id, role, status from tracking.school_members
                where profile_id = any(?) order by profile_id, (status = 'active') desc, since desc
                """)) {
            query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(profiles).toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    MemberRow row = member(rows);
                    found.put(row.profileId(), row);
                }
            }
        }
        return found;
    }

    List<MemberRow> activeMembers(UUID school) {
        return read("read school members", connection -> activeMembers(connection, school));
    }

    static List<MemberRow> activeMembers(Connection connection, UUID school) throws SQLException {
        List<MemberRow> members = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select school_id, profile_id, role, status from tracking.school_members
                where school_id = ? and status = 'active' order by since, profile_id
                """)) {
            query.setObject(1, school);
            try (var rows = query.executeQuery()) {
                while (rows.next()) members.add(member(rows));
            }
        }
        return members;
    }

    Set<UUID> schoolLearnersOf(UUID teacher) {
        return read("read school learners", connection -> schoolLearnersOf(connection, teacher));
    }

    /**
     * Élèves actifs de l'école active où ce professeur (ou principal) est membre actif : accès élargi aux professeurs de
     * l'école (plan §2) ; vide hors école ou pour une école suspendue.
     */
    static Set<UUID> schoolLearnersOf(Connection connection, UUID teacher) throws SQLException {
        Set<UUID> learners = new HashSet<>();
        try (var query = connection.prepareStatement("""
                select l.profile_id from tracking.school_members t
                join tracking.schools s on s.id = t.school_id and s.status = 'active'
                join tracking.school_members l on l.school_id = t.school_id and l.role = 'learner' and l.status = 'active'
                where t.profile_id = ? and t.status = 'active' and t.role in ('principal', 'teacher')
                """)) {
            query.setObject(1, teacher);
            try (var rows = query.executeQuery()) {
                while (rows.next()) learners.add(rows.getObject(1, UUID.class));
            }
        }
        return learners;
    }

    private static MemberRow member(ResultSet rows) throws SQLException {
        return new MemberRow(rows.getObject("school_id", UUID.class), rows.getObject("profile_id", UUID.class),
                rows.getString("role"), rows.getString("status"));
    }

    // --- État des comptes ---------------------------------------------------------------------------------------

    Set<UUID> under15(Collection<UUID> accounts) {
        if (accounts.isEmpty()) return Set.of();
        return read("read under 15", connection -> under15(connection, accounts));
    }

    static Set<UUID> under15(Connection connection, Collection<UUID> accounts) throws SQLException {
        return ids(connection, "select account_id from tracking.account_flags where under_15 and account_id = any(?)",
                accounts);
    }

    /** Mention « moins de 15 ans » de l'appelant lue chez Identités (/v1/me ads.child) : la projection est corrigée. */
    void heal(UUID account, boolean under15, boolean superAdmin) {
        try {
            transaction("heal account flags", connection -> {
                under15(connection, account, under15);
                if (superAdmin) superAdmin(connection, account, true);
                return null;
            });
        } catch (RuntimeException error) {
            LOG.warn("Account flags not healed");
        }
    }

    /**
     * Droit messages.team d'un administrateur vu à sa requête (/v1/me rights, EVO-144) : projeté aussitôt pour les envois
     * push des messages écrits à l'équipe ; écrit seulement quand la valeur change pour ce processus.
     */
    void markTeamWriter(UUID account, boolean value) {
        if (Boolean.valueOf(value).equals(teamWriters.get(account))) return;
        try {
            transaction("mark team writer", connection -> {
                teamWriter(connection, account, value);
                return null;
            });
            if (teamWriters.size() > 10_000) teamWriters.clear();
            teamWriters.put(account, value);
        } catch (RuntimeException error) {
            LOG.warn("Team writer flag not recorded");
        }
    }

    static void teamWriter(Connection connection, UUID account, boolean value) throws SQLException {
        execute(connection, """
                insert into tracking.account_flags (account_id, team_writer) values (?, ?)
                on conflict (account_id) do update set team_writer = excluded.team_writer, updated_at = now()
                where account_flags.team_writer <> excluded.team_writer
                """, account, value);
    }

    /** Supra administrateur vu à sa connexion (/v1/me adminRank super) : rang projeté aussitôt (journal). */
    void markSuper(UUID account) {
        if (supers.contains(account)) return;
        try {
            transaction("mark super admin", connection -> {
                superAdmin(connection, account, true);
                return null;
            });
            supers.add(account);
        } catch (RuntimeException error) {
            LOG.warn("Super admin flag not recorded");
        }
    }

    Set<UUID> hidden(Collection<UUID> learners) {
        if (learners.isEmpty()) return Set.of();
        return read("read ranking settings", connection -> hidden(connection, learners));
    }

    static Set<UUID> hidden(Connection connection, Collection<UUID> learners) throws SQLException {
        return ids(connection, "select learner_id from tracking.ranking_settings where hidden and learner_id = any(?)",
                learners);
    }

    /** Réglage de l'élève : retiré du classement et de la liste des camarades (faux par défaut). */
    boolean hidden(UUID learner) {
        return transaction("read ranking setting", connection -> hidden(connection, List.of(learner)).contains(learner));
    }

    boolean setHidden(UUID learner, boolean hidden) {
        return transaction("save ranking setting", connection -> setHidden(connection, learner, hidden));
    }

    /** Retrait du classement (ou retour) ; journal de l'administration si le réglage change. Renvoie le réglage. */
    static boolean setHidden(Connection connection, UUID learner, boolean hidden) throws SQLException {
        boolean before = hidden(connection, List.of(learner)).contains(learner);
        execute(connection, """
                insert into tracking.ranking_settings (learner_id, hidden) values (?, ?)
                on conflict (learner_id) do update set hidden = excluded.hidden, updated_at = now()
                """, learner, hidden);
        if (before != hidden) {
            own(connection, learner, hidden ? JournalRules.RANKING_HIDDEN : JournalRules.RANKING_SHOWN, learner, null, null,
                    true);
        }
        return hidden;
    }

    // --- Points de la semaine -----------------------------------------------------------------------------------

    Map<UUID, SchoolRules.Week> week(Collection<UUID> learners, OffsetDateTime from, OffsetDateTime to) {
        if (learners.isEmpty()) return Map.of();
        return read("read week points", connection -> week(connection, learners, from, to));
    }

    /** Travail de la semaine [from, to) de chaque élève (voir la correspondance en tête de classe). */
    static Map<UUID, SchoolRules.Week> week(Connection connection, Collection<UUID> learners, OffsetDateTime from,
                                            OffsetDateTime to) throws SQLException {
        Map<UUID, SchoolRules.Week> weeks = new HashMap<>();
        if (learners.isEmpty()) return weeks;
        try (var query = connection.prepareStatement("""
                with ids as (select unnest(?::uuid[]) as learner_id),
                sessions as (
                    select s.learner_id, count(*) as n from tracking.sessions s
                    where s.learner_id in (select learner_id from ids) and s.completed_at >= ? and s.completed_at < ?
                    group by s.learner_id),
                events as (
                    select e.learner_id,
                           count(distinct (e.data ->> 'sessionId') || ':' || (e.data ->> 'activityId'))
                               filter (where e.type = 'learning.activity_progressed' and e.data ->> 'completed' = 'true')
                           + count(distinct e.event_id)
                               filter (where e.type = 'assessment.attempt_graded' and e.data ->> 'decision' = 'validated')
                               as exercises,
                           count(distinct e.data ->> 'missionId')
                               filter (where e.type = 'assessment.mission_reviewed' and e.data ->> 'decision' = 'validated')
                               as missions
                    from tracking.event_log e
                    where e.occurred_at >= ? and e.occurred_at < ? and e.learner_id in (select learner_id from ids)
                      and e.type in ('learning.activity_progressed', 'assessment.attempt_graded', 'assessment.mission_reviewed')
                    group by e.learner_id),
                days as (
                    select a.learner_id, count(distinct (a.at at time zone 'Europe/Paris')::date) as n from tracking.activity a
                    where a.learner_id in (select learner_id from ids) and a.at >= ? and a.at < ?
                    group by a.learner_id)
                select i.learner_id, coalesce(s.n, 0) as sessions, coalesce(e.exercises, 0) as exercises,
                       coalesce(e.missions, 0) as missions, coalesce(d.n, 0) as days
                from ids i
                left join sessions s on s.learner_id = i.learner_id
                left join events e on e.learner_id = i.learner_id
                left join days d on d.learner_id = i.learner_id
                """)) {
            query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(learners).toArray()));
            bindFrom(query, 2, from, to, from, to, from, to);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    weeks.put(rows.getObject("learner_id", UUID.class), new SchoolRules.Week(rows.getInt("sessions"),
                            rows.getInt("exercises"), rows.getInt("missions"), rows.getInt("days")));
                }
            }
        }
        return weeks;
    }

    // --- Fil de l'école -----------------------------------------------------------------------------------------

    /** Publication du fil ; hiddenAt : masquée (texte servi aux professeurs de l'école et à l'administration seuls). */
    record WallRow(UUID id, UUID schoolId, UUID authorId, String authorRole, String text, OffsetDateTime createdAt,
                   OffsetDateTime hiddenAt) {
        boolean hidden() {
            return hiddenAt != null;
        }
    }

    record Posted<T>(T row, boolean replay) {}

    Posted<WallRow> postWall(UUID school, UUID author, String role, String text, UUID clientId) {
        return transaction("post on wall", connection -> postWall(connection, school, author, role, text, clientId));
    }

    /**
     * Publication sous le verrou de l'auteur : un clientId déjà vu renvoie la publication enregistrée (la même école
     * seulement, 409 sinon) ; au-delà de 20 publications en 10 minutes, 409 ; journal de l'école.
     */
    static Posted<WallRow> postWall(Connection connection, UUID school, UUID author, String role, String text,
                                    UUID clientId) throws SQLException {
        ExchangeStore.lock(connection, "tracking.wall:" + author);
        try (var query = connection.prepareStatement(WALL_SELECT + " where author_id = ? and client_id = ?")) {
            bind(query, author, clientId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) {
                    WallRow existing = wall(rows);
                    if (!existing.schoolId().equals(school)) {
                        throw HttpError.conflict("Cet identifiant d’envoi a déjà servi pour une autre publication.");
                    }
                    return new Posted<>(existing, true);
                }
            }
        }
        ExchangeRules.checkRate(count(connection, """
                select count(*) from tracking.wall_posts where author_id = ? and created_at > clock_timestamp() - interval '10 minutes'
                """, author), PER_WINDOW, "Trop de publications en peu de temps : réessayez dans quelques minutes.");
        WallRow row;
        try (var insert = connection.prepareStatement("""
                insert into tracking.wall_posts (school_id, author_id, author_role, text, client_id, created_at)
                values (?, ?, ?, ?, ?, clock_timestamp())
                returning id, school_id, author_id, author_role, text, created_at, hidden_at
                """)) {
            bind(insert, school, author, role, text, clientId);
            try (var rows = insert.executeQuery()) {
                rows.next();
                row = wall(rows);
            }
        }
        own(connection, author, JournalRules.WALL_POSTED, null, null, school, false);
        // EVO-146 : chaque membre de l'école est prévenu (avis, vignette, appareil), sans le texte de la publication.
        WallNotices.posted(connection, row);
        return new Posted<>(row, false);
    }

    List<WallRow> wallPage(UUID school, Cursor cursor, int limit) {
        return read("read wall", connection -> wallPage(connection, school, cursor, limit));
    }

    /** Publications d'une école, les plus récentes d'abord, avant le curseur. */
    static List<WallRow> wallPage(Connection connection, UUID school, Cursor cursor, int limit) throws SQLException {
        List<WallRow> posts = new ArrayList<>();
        try (var query = connection.prepareStatement(WALL_SELECT + """
                 where school_id = ? and (?::timestamptz is null or (created_at, id) < (?::timestamptz, ?::uuid))
                order by created_at desc, id desc limit ?
                """)) {
            bind(query, school, cursor == null ? null : cursor.at(), cursor == null ? null : cursor.at(),
                    cursor == null ? null : cursor.id(), limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) posts.add(wall(rows));
            }
        }
        return posts;
    }

    /** Fenêtre des non-lus du fil de l'école (EVO-145) : une publication plus ancienne n'est plus « nouvelle ». */
    static final int WALL_UNREAD_DAYS = 14;

    int wallUnread(UUID school, UUID reader) {
        return read("count wall unread", connection -> wallUnread(connection, school, reader));
    }

    /**
     * Publications du fil non lues par ce membre (EVO-145) : d'autres auteurs, visibles, publiées après sa dernière
     * lecture, ou depuis son arrivée dans l'école s'il n'a jamais lu le fil, dans les 14 derniers jours.
     */
    static int wallUnread(Connection connection, UUID school, UUID reader) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.wall_posts w
                left join tracking.school_wall_reads r on r.school_id = w.school_id and r.reader_id = ?
                left join tracking.school_members m on m.school_id = w.school_id and m.profile_id = ?
                where w.school_id = ? and w.author_id <> ? and w.hidden_at is null
                  and w.created_at > greatest(coalesce(r.read_until, m.since, '-infinity'::timestamptz),
                                              now() - make_interval(days => ?))
                """)) {
            bind(query, reader, reader, school, reader, WALL_UNREAD_DAYS);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    int markWallRead(UUID school, UUID reader, UUID upTo) {
        return transaction("mark wall read", connection -> markWallRead(connection, school, reader, upTo));
    }

    /**
     * Lu jusqu'à une publication du fil de cette école (404 sinon) : la borne ne recule jamais ; renvoie les non-lus
     * restants (EVO-145).
     */
    static int markWallRead(Connection connection, UUID school, UUID reader, UUID upTo) throws SQLException {
        WallRow row = wallPost(connection, upTo);
        if (row == null || !row.schoolId().equals(school)) throw HttpError.notFound("Publication introuvable.");
        execute(connection, """
                insert into tracking.school_wall_reads (school_id, reader_id, read_until) values (?, ?, ?)
                on conflict (school_id, reader_id) do update
                    set read_until = greatest(school_wall_reads.read_until, excluded.read_until), updated_at = now()
                """, school, reader, row.createdAt());
        return wallUnread(connection, school, reader);
    }

    WallRow hideWall(UUID school, UUID post, UUID actor) {
        return transaction("hide wall post", connection -> hideWall(connection, school, post, actor));
    }

    /** Masque une publication de cette école (404 sinon) ; sans effet si elle l'est déjà ; journal de l'école. */
    static WallRow hideWall(Connection connection, UUID school, UUID post, UUID actor) throws SQLException {
        WallRow row = wallPost(connection, post);
        if (row == null || !row.schoolId().equals(school)) throw HttpError.notFound("Publication introuvable.");
        if (row.hidden()) return row;
        execute(connection, """
                update tracking.wall_posts set hidden_at = clock_timestamp(), hidden_by = ? where id = ? and hidden_at is null
                """, actor, post);
        own(connection, actor, JournalRules.WALL_HIDDEN, null, row.authorId(), school, false);
        // EVO-146 : avis de la publication retirés ; l'auteur est prévenu.
        WallNotices.hidden(connection, row, actor);
        return wallPost(connection, post);
    }

    WallRow wallPost(UUID id) {
        return read("read wall post", connection -> wallPost(connection, id));
    }

    static WallRow wallPost(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement(WALL_SELECT + " where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? wall(rows) : null;
            }
        }
    }

    private static final String WALL_SELECT =
            "select id, school_id, author_id, author_role, text, created_at, hidden_at from tracking.wall_posts";

    private static WallRow wall(ResultSet rows) throws SQLException {
        return new WallRow(rows.getObject("id", UUID.class), rows.getObject("school_id", UUID.class),
                rows.getObject("author_id", UUID.class), rows.getString("author_role"), rows.getString("text"),
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("hidden_at", OffsetDateTime.class));
    }

    // --- Messages entre élèves ----------------------------------------------------------------------------------

    record PeerRow(UUID id, UUID schoolId, UUID senderId, UUID recipientId, String text, OffsetDateTime sentAt,
                   OffsetDateTime hiddenAt) {
        boolean hidden() {
            return hiddenAt != null;
        }

        UUID other(UUID me) {
            return me.equals(senderId) ? recipientId : senderId;
        }
    }

    /** Conversation : l'autre élève, le dernier message, le nombre de messages et les non-lus du lecteur. */
    record PeerThreadRow(UUID otherId, PeerRow last, int count, int unread) {}

    Posted<PeerRow> sendPeer(UUID school, UUID sender, UUID recipient, String text, UUID clientId) {
        return transaction("send peer message", connection -> sendPeer(connection, school, sender, recipient, text, clientId));
    }

    /**
     * Message entre élèves sous le verrou de l'auteur : clientId déjà vu, le message enregistré (même destinataire, 409
     * sinon) ; 20 messages en 10 minutes au plus (409) ; journal de l'administration (sans le texte).
     */
    static Posted<PeerRow> sendPeer(Connection connection, UUID school, UUID sender, UUID recipient, String text,
                                    UUID clientId) throws SQLException {
        ExchangeStore.lock(connection, "tracking.peers:" + sender);
        try (var query = connection.prepareStatement(PEER_SELECT + " where sender_id = ? and client_id = ?")) {
            bind(query, sender, clientId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) {
                    PeerRow existing = peer(rows);
                    if (!existing.recipientId().equals(recipient)) {
                        throw HttpError.conflict("Cet identifiant d’envoi a déjà servi pour un autre message.");
                    }
                    return new Posted<>(existing, true);
                }
            }
        }
        ExchangeRules.checkRate(count(connection, """
                select count(*) from tracking.peer_messages where sender_id = ? and sent_at > clock_timestamp() - interval '10 minutes'
                """, sender), PER_WINDOW, "Trop de messages envoyés en peu de temps : réessayez dans quelques minutes.");
        PeerRow row;
        try (var insert = connection.prepareStatement("""
                insert into tracking.peer_messages (school_id, sender_id, recipient_id, text, client_id, sent_at)
                values (?, ?, ?, ?, ?, clock_timestamp())
                returning id, school_id, sender_id, recipient_id, text, sent_at, hidden_at
                """)) {
            bind(insert, school, sender, recipient, text, clientId);
            try (var rows = insert.executeQuery()) {
                rows.next();
                row = peer(rows);
            }
        }
        own(connection, sender, JournalRules.PEER_MESSAGE_SENT, sender, recipient, school, true);
        return new Posted<>(row, false);
    }

    List<PeerRow> peerPage(UUID me, UUID other, OffsetDateTime before, int limit) {
        return read("read peer thread", connection -> peerPage(connection, me, other, before, limit));
    }

    /** Messages entre deux élèves envoyés avant {@code before} (tous si null), du plus ancien au plus récent. */
    static List<PeerRow> peerPage(Connection connection, UUID me, UUID other, OffsetDateTime before, int limit)
            throws SQLException {
        List<PeerRow> messages = new ArrayList<>();
        try (var query = connection.prepareStatement(PEER_SELECT + """
                 where least(sender_id, recipient_id) = least(?::uuid, ?::uuid)
                  and greatest(sender_id, recipient_id) = greatest(?::uuid, ?::uuid)
                  and (?::timestamptz is null or sent_at < ?::timestamptz)
                order by sent_at desc, id desc limit ?
                """)) {
            bind(query, me, other, me, other, before, before, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) messages.add(peer(rows));
            }
        }
        java.util.Collections.reverse(messages);
        return messages;
    }

    boolean hasPeerMessages(UUID me, UUID other) {
        return read("read peer thread", connection -> !peerPage(connection, me, other, null, 1).isEmpty());
    }

    List<PeerThreadRow> peerThreads(UUID me) {
        return read("read peer threads", connection -> peerThreads(connection, me));
    }

    /** Conversations d'un élève ayant au moins un message, les plus récentes d'abord. */
    static List<PeerThreadRow> peerThreads(Connection connection, UUID me) throws SQLException {
        List<PeerThreadRow> threads = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                with scope as (
                    select p.*, case when p.sender_id = ? then p.recipient_id else p.sender_id end as other_id
                    from tracking.peer_messages p where p.sender_id = ? or p.recipient_id = ?
                ), last as (
                    select distinct on (other_id) * from scope order by other_id, sent_at desc, id desc
                ), counts as (
                    select s.other_id, count(*) as total,
                           count(*) filter (where s.recipient_id = ? and s.sent_at > coalesce(r.read_until, '-infinity'::timestamptz))
                               as unread
                    from scope s left join tracking.peer_reads r on r.reader_id = ? and r.other_id = s.other_id
                    group by s.other_id
                )
                select l.id, l.school_id, l.sender_id, l.recipient_id, l.text, l.sent_at, l.hidden_at, l.other_id,
                       c.total, c.unread
                from last l join counts c on c.other_id = l.other_id
                order by l.sent_at desc, l.id desc
                """)) {
            bind(query, me, me, me, me, me);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    threads.add(new PeerThreadRow(rows.getObject("other_id", UUID.class), peer(rows), rows.getInt("total"),
                            rows.getInt("unread")));
                }
            }
        }
        return threads;
    }

    Map<UUID, OffsetDateTime> peerReads(UUID me, UUID other) {
        return read("read peer reads", connection -> {
            Map<UUID, OffsetDateTime> reads = new HashMap<>();
            try (var query = connection.prepareStatement("""
                    select reader_id, read_until from tracking.peer_reads
                    where (reader_id = ? and other_id = ?) or (reader_id = ? and other_id = ?)
                    """)) {
                bind(query, me, other, other, me);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) reads.put(rows.getObject(1, UUID.class), rows.getObject(2, OffsetDateTime.class));
                }
            }
            return reads;
        });
    }

    int markPeerRead(UUID reader, UUID other, UUID upTo) {
        return transaction("mark peer thread read", connection -> markPeerRead(connection, reader, other, upTo));
    }

    /** Lu jusqu'au message {@code upTo} de la conversation (404 sinon), sans retour en arrière ; non-lus restants. */
    static int markPeerRead(Connection connection, UUID reader, UUID other, UUID upTo) throws SQLException {
        OffsetDateTime sentAt;
        try (var query = connection.prepareStatement("""
                select sent_at from tracking.peer_messages
                where id = ? and ((sender_id = ? and recipient_id = ?) or (sender_id = ? and recipient_id = ?))
                """)) {
            bind(query, upTo, reader, other, other, reader);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Ce message ne fait pas partie de cette conversation.");
                sentAt = rows.getObject(1, OffsetDateTime.class);
            }
        }
        execute(connection, """
                insert into tracking.peer_reads (reader_id, other_id, read_until) values (?, ?, ?)
                on conflict (reader_id, other_id) do update
                set read_until = greatest(peer_reads.read_until, excluded.read_until), updated_at = now()
                """, reader, other, sentAt);
        return count(connection, """
                select count(*) from tracking.peer_messages p
                left join tracking.peer_reads r on r.reader_id = p.recipient_id and r.other_id = p.sender_id
                where p.recipient_id = ? and p.sender_id = ? and p.sent_at > coalesce(r.read_until, '-infinity'::timestamptz)
                """, reader, other);
    }

    int peerUnread(UUID me) {
        return read("count peer unread", connection -> peerUnread(connection, me));
    }

    /** Messages reçus d'autres élèves et non lus. */
    static int peerUnread(Connection connection, UUID me) throws SQLException {
        return count(connection, """
                select count(*) from tracking.peer_messages p
                left join tracking.peer_reads r on r.reader_id = p.recipient_id and r.other_id = p.sender_id
                where p.recipient_id = ? and p.sent_at > coalesce(r.read_until, '-infinity'::timestamptz)
                """, me);
    }

    int pendingRequests(UUID principal) {
        return read("count school requests", connection -> pendingRequests(connection, principal));
    }

    /**
     * EVO-146 : demandes d'adhésion en attente dans l'école active dont l'appelant est le principal (« À traiter »
     * school_requests, annoncé sur l'appareil à la création de la demande).
     */
    static int pendingRequests(Connection connection, UUID principal) throws SQLException {
        return count(connection, """
                select count(*) from tracking.school_members m join tracking.schools s on s.id = m.school_id
                where s.principal_id = ? and s.status = 'active' and m.status = 'pending'
                """, principal);
    }

    PeerRow peerMessage(UUID id) {
        return read("read peer message", connection -> peerMessage(connection, id));
    }

    static PeerRow peerMessage(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement(PEER_SELECT + " where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? peer(rows) : null;
            }
        }
    }

    private static final String PEER_SELECT =
            "select id, school_id, sender_id, recipient_id, text, sent_at, hidden_at from tracking.peer_messages";

    private static PeerRow peer(ResultSet rows) throws SQLException {
        return new PeerRow(rows.getObject("id", UUID.class), rows.getObject("school_id", UUID.class),
                rows.getObject("sender_id", UUID.class), rows.getObject("recipient_id", UUID.class), rows.getString("text"),
                rows.getObject("sent_at", OffsetDateTime.class), rows.getObject("hidden_at", OffsetDateTime.class));
    }

    // --- Aides --------------------------------------------------------------------------------------------------

    private static Set<UUID> ids(Connection connection, String sql, Collection<UUID> values) throws SQLException {
        Set<UUID> found = new HashSet<>();
        if (values.isEmpty()) return found;
        try (var query = connection.prepareStatement(sql)) {
            query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(values).toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) found.add(rows.getObject(1, UUID.class));
            }
        }
        return found;
    }

    static void execute(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            bind(statement, parameters);
            statement.executeUpdate();
        }
    }

    private static int count(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            bind(query, parameters);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    static void bind(PreparedStatement statement, Object... parameters) throws SQLException {
        for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
    }

    private static void bindFrom(PreparedStatement statement, int first, Object... parameters) throws SQLException {
        for (int index = 0; index < parameters.length; index++) statement.setObject(first + index, parameters[index]);
    }

    <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("School database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les écoles sont temporairement indisponibles.");
        }
    }

    <T> T transaction(String operation, Work<T> work) {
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
        } catch (SQLException error) {
            LOG.errorf("School database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les écoles sont temporairement indisponibles.");
        }
    }
}
