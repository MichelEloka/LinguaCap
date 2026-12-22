package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.TrackingSync.Event;

/**
 * Classes dans le schéma tracking (EVO-120, plan .travail/plan-classes-jeux.md §1.3 et §2.4) : projection rejouable des
 * événements identity.class_* (tracking.classes, tracking.class_members), appelée par {@link TrackingSync#apply} après
 * {@link SchoolStore#apply}, et lectures pour les pages d'une classe (camarades, classement), les classements des jeux
 * (lot B) et les groupes de la messagerie.
 *
 * <p>Interface partagée : {@link #members(UUID)} rend les membres actuels d'une classe active (liste vide pour une classe
 * archivée ou inconnue de Suivi).
 */
@ApplicationScoped
class ClassStore {
    private static final Logger LOG = Logger.getLogger(ClassStore.class);
    static final String TEACHER = "teacher";
    static final String LEARNER = "learner";

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Classe projetée : status active ou archived ; schoolId null pour une classe personnelle. */
    record ClassRow(UUID id, String name, UUID schoolId, UUID ownerId, String mode, String levelCode, String status) {
        boolean active() {
            return "active".equals(status);
        }
    }

    /** Membre projeté d'une classe : role teacher ou learner, depuis quand. */
    record ClassMemberRow(UUID classId, UUID profileId, String role, OffsetDateTime since) {
        boolean teacher() {
            return TEACHER.equals(role);
        }

        boolean learner() {
            return LEARNER.equals(role);
        }
    }

    // --- Projection des événements ------------------------------------------------------------------------------

    /** Projection des événements d'Identités sur les classes ; rejouable sans effet double (rebuild, import relu). */
    static void apply(Connection connection, Event event) throws SQLException {
        if (!event.type().startsWith("identity.")) return;
        JsonNode data = event.data();
        UUID clazz = JournalRules.uuid(data, "classId");
        OffsetDateTime at = event.occurredAt();
        switch (event.type()) {
            case "identity.class_created" -> {
                if (clazz == null) return;
                SchoolStore.execute(connection, """
                        insert into tracking.classes (id, name, school_id, owner_id, mode, level_code, status, updated_at)
                        values (?, left(coalesce(?, ''), 160), ?::uuid, ?::uuid, coalesce(?, 'target'), ?, 'active', ?)
                        on conflict (id) do update set name = excluded.name, school_id = excluded.school_id,
                            owner_id = excluded.owner_id, mode = excluded.mode, level_code = excluded.level_code,
                            updated_at = greatest(classes.updated_at, excluded.updated_at)
                        """, clazz, data.path("name").asText(null), JournalRules.uuid(data, "schoolId"),
                        JournalRules.uuid(data, "ownerId"), mode(data.path("mode").asText(null)), level(data, "levelCode"), at);
            }
            case "identity.class_updated" -> {
                if (clazz == null) return;
                ensure(connection, clazz, at);
                SchoolStore.execute(connection, """
                        update tracking.classes set name = coalesce(left(?, 160), name), owner_id = coalesce(?::uuid, owner_id),
                            school_id = case when ? then ?::uuid else school_id end, updated_at = greatest(updated_at, ?)
                        where id = ?
                        """, data.hasNonNull("name") ? data.path("name").asText() : null, JournalRules.uuid(data, "ownerId"),
                        data.has("schoolId"), JournalRules.uuid(data, "schoolId"), at, clazz);
            }
            case "identity.class_level_changed" -> {
                if (clazz == null) return;
                ensure(connection, clazz, at);
                String to = level(data, "to");
                if (to != null) {
                    SchoolStore.execute(connection, """
                            update tracking.classes set level_code = ?, updated_at = greatest(updated_at, ?) where id = ?
                            """, to, at, clazz);
                }
            }
            case "identity.class_archived", "identity.class_restored" -> {
                if (clazz == null) return;
                ensure(connection, clazz, at);
                SchoolStore.execute(connection, """
                        update tracking.classes set status = ?, updated_at = greatest(updated_at, ?) where id = ?
                        """, "identity.class_archived".equals(event.type()) ? "archived" : "active", at, clazz);
            }
            case "identity.class_member_added" -> {
                UUID member = JournalRules.uuid(data, "memberId");
                if (clazz == null || member == null) return;
                ensure(connection, clazz, at);
                if (data.hasNonNull("className")) {
                    SchoolStore.execute(connection, "update tracking.classes set name = left(?, 160) where id = ? and name = ''",
                            data.path("className").asText(), clazz);
                }
                SchoolStore.execute(connection, """
                        insert into tracking.class_members (class_id, profile_id, role, since) values (?, ?, ?, ?)
                        on conflict (class_id, profile_id) do update set role = excluded.role
                        """, clazz, member, TEACHER.equals(data.path("role").asText()) ? TEACHER : LEARNER, at);
            }
            case "identity.class_member_removed" -> {
                UUID member = JournalRules.uuid(data, "memberId");
                if (clazz == null || member == null) return;
                SchoolStore.execute(connection, "delete from tracking.class_members where class_id = ? and profile_id = ?",
                        clazz, member);
            }
            case "identity.account_erased" -> {
                UUID account = event.subjectId();
                if (account == null) return;
                SchoolStore.execute(connection, "delete from tracking.class_members where profile_id = ? and ?::uuid is not null",
                        account, account);
            }
            default -> { }
        }
        if (clazz != null && CHAT_EVENTS.contains(event.type())) syncChatGroup(connection, clazz);
    }

    /** Événements d'une classe qui changent sa conversation de groupe (EVO-120 et EVO-129). */
    private static final java.util.Set<String> CHAT_EVENTS = java.util.Set.of("identity.class_created", "identity.class_updated",
            "identity.class_member_added", "identity.class_member_removed", "identity.class_archived", "identity.class_restored");

    /**
     * Conversation de groupe de la classe (groupe « tenu » de la messagerie, type `class`) : créée avec la classe, ses
     * membres remplacés par ceux de la classe (propriétaire : le professeur qui l'a créée ; autres professeurs :
     * administrateurs ; élèves : membres), fermée à l'archivage (messages gardés), rouverte à la restauration.
     * Rejouable : sans changement, aucun événement de groupe.
     */
    static void syncChatGroup(Connection connection, UUID clazz) throws SQLException {
        String name;
        UUID owner;
        String status;
        try (var query = connection.prepareStatement("select name, owner_id, status from tracking.classes where id = ?")) {
            query.setObject(1, clazz);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return;
                name = rows.getString(1);
                owner = rows.getObject(2, UUID.class);
                status = rows.getString(3);
            }
        }
        if ("archived".equals(status)) {
            GroupStore.close(connection, "class", clazz);
            return;
        }
        if (name == null || name.isBlank()) return;
        List<GroupStore.Wanted> wanted = new ArrayList<>();
        try (var query = connection.prepareStatement(
                "select profile_id, role from tracking.class_members where class_id = ? order by since, profile_id")) {
            query.setObject(1, clazz);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    wanted.add(new GroupStore.Wanted(rows.getObject(1, UUID.class),
                            TEACHER.equals(rows.getString(2)) ? GroupRules.ADMIN : GroupRules.MEMBER));
                }
            }
        }
        String chatName = name.length() > GroupRules.NAME_MAX ? name.substring(0, GroupRules.NAME_MAX) : name;
        GroupStore.sync(connection, "class", clazz, chatName, owner, wanted);
    }

    private static String mode(String value) {
        return "reached".equals(value) ? "reached" : "target";
    }

    private static String level(JsonNode data, String field) {
        String value = data.path(field).asText(null);
        return value != null && value.matches("[ABC][12]") ? value : null;
    }

    /** Classe connue d'un événement arrivé avant sa création (reprise) : ligne minimale, complétée ensuite. */
    private static void ensure(Connection connection, UUID clazz, OffsetDateTime at) throws SQLException {
        SchoolStore.execute(connection, """
                insert into tracking.classes (id, updated_at) values (?, ?) on conflict (id) do nothing
                """, clazz, at);
    }

    // --- Lectures -----------------------------------------------------------------------------------------------

    ClassRow clazz(UUID classId) {
        return read("read class", connection -> clazz(connection, classId));
    }

    static ClassRow clazz(Connection connection, UUID classId) throws SQLException {
        if (classId == null) return null;
        try (var query = connection.prepareStatement("""
                select id, name, school_id, owner_id, mode, level_code, status from tracking.classes where id = ?
                """)) {
            query.setObject(1, classId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? classRow(rows) : null;
            }
        }
    }

    /**
     * Membres actuels d'une classe active (professeurs d'abord, puis élèves, par ancienneté) ; vide pour une classe
     * archivée ou inconnue. Interface partagée avec les lots B (classements de classe) et la messagerie (groupes class).
     */
    List<ClassMemberRow> members(UUID classId) {
        return read("read class members", connection -> members(connection, classId));
    }

    static List<ClassMemberRow> members(Connection connection, UUID classId) throws SQLException {
        List<ClassMemberRow> members = new ArrayList<>();
        if (classId == null) return members;
        try (var query = connection.prepareStatement("""
                select m.class_id, m.profile_id, m.role, m.since from tracking.class_members m
                join tracking.classes c on c.id = m.class_id and c.status = 'active'
                where m.class_id = ?
                order by case m.role when 'teacher' then 0 else 1 end, m.since, m.profile_id
                """)) {
            query.setObject(1, classId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) members.add(member(rows));
            }
        }
        return members;
    }

    /** Adhésion d'un compte à une classe (quel que soit l'état de la classe), ou null. */
    ClassMemberRow membership(UUID classId, UUID profileId) {
        return read("read class membership", connection -> {
            try (var query = connection.prepareStatement("""
                    select class_id, profile_id, role, since from tracking.class_members where class_id = ? and profile_id = ?
                    """)) {
                query.setObject(1, classId);
                query.setObject(2, profileId);
                try (var rows = query.executeQuery()) {
                    return rows.next() ? member(rows) : null;
                }
            }
        });
    }

    /** Classes actives d'un compte (projection), triées par nom. */
    List<ClassRow> classesOf(UUID profileId) {
        return read("read classes of member", connection -> {
            List<ClassRow> classes = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select c.id, c.name, c.school_id, c.owner_id, c.mode, c.level_code, c.status from tracking.class_members m
                    join tracking.classes c on c.id = m.class_id and c.status = 'active'
                    where m.profile_id = ? order by lower(c.name), c.id
                    """)) {
                query.setObject(1, profileId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) classes.add(classRow(rows));
                }
            }
            return classes;
        });
    }

    private static ClassRow classRow(ResultSet rows) throws SQLException {
        return new ClassRow(rows.getObject("id", UUID.class), rows.getString("name"), rows.getObject("school_id", UUID.class),
                rows.getObject("owner_id", UUID.class), rows.getString("mode"), rows.getString("level_code"),
                rows.getString("status"));
    }

    private static ClassMemberRow member(ResultSet rows) throws SQLException {
        return new ClassMemberRow(rows.getObject("class_id", UUID.class), rows.getObject("profile_id", UUID.class),
                rows.getString("role"), rows.getObject("since", OffsetDateTime.class));
    }

    /** Effacement d'un compte (EVO-049) : ses adhésions projetées. */
    static int erase(Connection connection, UUID userId) throws SQLException {
        try (var delete = connection.prepareStatement("delete from tracking.class_members where profile_id = ?")) {
            delete.setObject(1, userId);
            return delete.executeUpdate();
        }
    }

    <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("Class database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les classes sont temporairement indisponibles.");
        }
    }
}
