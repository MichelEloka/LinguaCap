package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.identity.CircleInternalResource.CircleClass;
import org.linguacap.identity.CircleInternalResource.CircleSchool;

/**
 * Lectures des cercles d'un compte (plan .travail/plan-classes-jeux.md §1.3) pour les routes internes
 * {@link CircleInternalResource} : école (adhésion active d'une école active) et classes (non archivées, école active
 * pour une classe d'école) ; membres d'une école ou d'une classe (comptes ouverts) ; cercles partagés. Aucune écriture.
 */
@ApplicationScoped
class CircleStore {
    @Inject Database db;

    /** Compte lu pour les cercles : rôle et état (active, disabled, pending, erased), ou null s'il est inconnu. */
    record Person(UUID id, String role, String status) {
        boolean open() {
            return "active".equals(status);
        }
    }

    /** Membre d'un cercle : rôle (principal, teacher, learner), nom complet et photo. */
    record CircleMemberRow(UUID id, String role, String displayName, String photoUrl) {}

    /** Classe d'un cercle : nom, école, niveau, état de l'école (null : classe personnelle), archivée. */
    record ClassScope(UUID id, String name, UUID schoolId, String schoolStatus, String levelCode, boolean archived) {}

    /** École d'un cercle : nom et état (active, suspended, deleted). */
    record SchoolScope(UUID id, String name, String status) {}

    Person person(UUID id) {
        return db.read("read circle person", connection -> person(connection, id));
    }

    static Person person(Connection connection, UUID id) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement("select id, role, status from identity.profiles where id = ?")) {
            query.setObject(1, id);
            try (ResultSet rows = query.executeQuery()) {
                return rows.next() ? new Person(id, rows.getString("role"), rows.getString("status")) : null;
            }
        }
    }

    /** École active où le compte est membre actif : { id, name, role, status: active } ; null sinon. */
    CircleSchool school(UUID profileId) {
        return db.read("read circle school", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select m.school_id, s.name, m.role from identity.school_members m
                    join identity.schools s on s.id = m.school_id
                    where m.profile_id = ? and m.status = 'active' and s.status = 'active' and s.deleted_at is null
                    """)) {
                query.setObject(1, profileId);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next() ? new CircleSchool(rows.getObject("school_id", UUID.class), rows.getString("name"),
                            rows.getString("role"), "active") : null;
                }
            }
        });
    }

    /** Classes actives du compte, triées par nom. */
    List<CircleClass> classes(UUID profileId) {
        return db.read("read circle classes", connection -> {
            List<CircleClass> classes = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select c.id, c.name, c.school_id, m.role, c.level_code, c.mode from identity.class_members m
                    join identity.classes c on c.id = m.class_id
                    left join identity.schools s on s.id = c.school_id
                    where m.profile_id = ? and c.archived_at is null
                      and (c.school_id is null or (s.status = 'active' and s.deleted_at is null))
                    order by lower(c.name), c.id
                    """)) {
                query.setObject(1, profileId);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        classes.add(new CircleClass(rows.getObject("id", UUID.class), rows.getString("name"),
                                rows.getObject("school_id", UUID.class), rows.getString("role"), rows.getString("level_code"),
                                rows.getString("mode")));
                    }
                }
            }
            return classes;
        });
    }

    ClassScope classScope(UUID classId) {
        return db.read("read circle class", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select c.id, c.name, c.school_id, c.level_code, c.archived_at,
                           case when c.school_id is null then null when s.deleted_at is not null then 'deleted' else s.status end
                               as school_status
                    from identity.classes c left join identity.schools s on s.id = c.school_id where c.id = ?
                    """)) {
                query.setObject(1, classId);
                try (ResultSet rows = query.executeQuery()) {
                    if (!rows.next()) return null;
                    return new ClassScope(classId, rows.getString("name"), rows.getObject("school_id", UUID.class),
                            rows.getString("school_status"), rows.getString("level_code"), rows.getObject("archived_at") != null);
                }
            }
        });
    }

    SchoolScope schoolScope(UUID schoolId) {
        return db.read("read circle school scope", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select id, name, case when deleted_at is not null then 'deleted' else status end as status
                    from identity.schools where id = ?
                    """)) {
                query.setObject(1, schoolId);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next() ? new SchoolScope(schoolId, rows.getString("name"), rows.getString("status")) : null;
                }
            }
        });
    }

    /** Rôle du compte dans l'école (adhésion active), ou null. */
    String schoolRole(UUID schoolId, UUID profileId) {
        return db.read("read circle school role", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select role from identity.school_members where school_id = ? and profile_id = ? and status = 'active'
                    """)) {
                query.setObject(1, schoolId);
                query.setObject(2, profileId);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next() ? rows.getString(1) : null;
                }
            }
        });
    }

    /** Rôle du compte dans la classe (teacher ou learner), ou null. */
    String classRole(UUID classId, UUID profileId) {
        return db.read("read circle class role", connection -> {
            try (PreparedStatement query = connection.prepareStatement(
                    "select role from identity.class_members where class_id = ? and profile_id = ?")) {
                query.setObject(1, classId);
                query.setObject(2, profileId);
                try (ResultSet rows = query.executeQuery()) {
                    return rows.next() ? rows.getString(1) : null;
                }
            }
        });
    }

    /** Membres actifs d'une école (comptes ouverts), principal et professeurs d'abord ; limit au plus. */
    List<CircleMemberRow> schoolMembers(UUID schoolId, int limit) {
        return members("""
                select m.profile_id, m.role, p.display_name, p.photo_url from identity.school_members m
                join identity.profiles p on p.id = m.profile_id
                where m.school_id = ? and m.status = 'active' and p.status = 'active'
                order by case m.role when 'principal' then 0 when 'teacher' then 1 else 2 end, lower(p.display_name), m.profile_id
                limit ?
                """, schoolId, limit);
    }

    /** Membres d'une classe (comptes ouverts), professeurs d'abord ; limit au plus. */
    List<CircleMemberRow> classMembers(UUID classId, int limit) {
        return members("""
                select m.profile_id, m.role, p.display_name, p.photo_url from identity.class_members m
                join identity.profiles p on p.id = m.profile_id
                where m.class_id = ? and p.status = 'active'
                order by case m.role when 'teacher' then 0 else 1 end, lower(p.display_name), m.profile_id
                limit ?
                """, classId, limit);
    }

    private List<CircleMemberRow> members(String sql, UUID scopeId, int limit) {
        return db.read("read circle members", connection -> {
            List<CircleMemberRow> members = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement(sql)) {
                query.setObject(1, scopeId);
                query.setInt(2, limit);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        members.add(new CircleMemberRow(rows.getObject("profile_id", UUID.class), rows.getString("role"),
                                rows.getString("display_name"), rows.getString("photo_url")));
                    }
                }
            }
            return members;
        });
    }

    /**
     * Cercles partagés entre l'observateur et chacun des autres comptes (ouverts) : même école active (adhésions
     * actives), classes actives communes. Seuls les comptes qui partagent quelque chose sont rendus, dans l'ordre demandé.
     */
    record SharedRow(UUID id, boolean school, List<UUID> classIds) {}

    List<SharedRow> shared(UUID viewerId, Collection<UUID> others) {
        Set<UUID> wanted = new LinkedHashSet<>(others);
        wanted.remove(viewerId);
        if (wanted.isEmpty()) return List.of();
        return db.read("read shared circles", connection -> {
            java.sql.Array array = connection.createArrayOf("uuid", wanted.toArray());
            Set<UUID> sameSchool = new java.util.HashSet<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select o.profile_id from identity.school_members v
                    join identity.schools s on s.id = v.school_id and s.status = 'active' and s.deleted_at is null
                    join identity.school_members o on o.school_id = v.school_id and o.status = 'active'
                    join identity.profiles p on p.id = o.profile_id and p.status = 'active'
                    where v.profile_id = ? and v.status = 'active' and o.profile_id = any(?)
                    """)) {
                query.setObject(1, viewerId);
                query.setArray(2, array);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) sameSchool.add(rows.getObject(1, UUID.class));
                }
            }
            Map<UUID, List<UUID>> classes = new LinkedHashMap<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select o.profile_id, o.class_id from identity.class_members v
                    join identity.classes c on c.id = v.class_id and c.archived_at is null
                    left join identity.schools s on s.id = c.school_id
                    join identity.class_members o on o.class_id = v.class_id
                    join identity.profiles p on p.id = o.profile_id and p.status = 'active'
                    where v.profile_id = ? and o.profile_id = any(?)
                      and (c.school_id is null or (s.status = 'active' and s.deleted_at is null))
                    order by o.profile_id, lower(c.name), o.class_id
                    """)) {
                query.setObject(1, viewerId);
                query.setArray(2, array);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        classes.computeIfAbsent(rows.getObject(1, UUID.class), id -> new ArrayList<>())
                                .add(rows.getObject(2, UUID.class));
                    }
                }
            }
            List<SharedRow> shared = new ArrayList<>();
            for (UUID other : wanted) {
                boolean school = sameSchool.contains(other);
                List<UUID> classIds = classes.getOrDefault(other, List.of());
                if (school || !classIds.isEmpty()) shared.add(new SharedRow(other, school, List.copyOf(classIds)));
            }
            return shared;
        });
    }
}
