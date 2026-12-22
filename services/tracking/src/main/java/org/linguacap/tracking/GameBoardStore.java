package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Lectures des classements des jeux (EVO-121, lot B) dans les projections de Suivi : élèves actifs d'une école
 * ({@code tracking.school_members}) et classes projetées par le lot A ({@code tracking.classes},
 * {@code tracking.class_members}). Tant que les tables des classes n'existent pas (lot A pas encore fusionné), une
 * classe est inconnue et l'appelant n'a aucune classe : aucune erreur.
 */
@ApplicationScoped
class GameBoardStore {
    private static final Logger LOG = Logger.getLogger(GameBoardStore.class);
    /** Table absente (lot A pas encore déployé). */
    static final String UNDEFINED_TABLE = "42P01";

    @Inject AgroalDataSource dataSource;

    /** Classe projetée : nom, école (null pour une classe personnelle), état active ou archived. */
    record ClassRow(UUID id, String name, UUID schoolId, String status) {}

    /** Membre d'une classe : rôle teacher ou learner. */
    record ClassMember(UUID profileId, String role) {}

    ClassRow classRow(UUID classId) {
        return read("read class", connection -> classRow(connection, classId));
    }

    List<ClassMember> classMembers(UUID classId) {
        return read("read class members", connection -> classMembers(connection, classId));
    }

    List<ClassRow> classesOf(UUID profileId) {
        return read("read classes of", connection -> classesOf(connection, profileId));
    }

    static List<UUID> schoolLearners(Connection connection, UUID schoolId) throws SQLException {
        List<UUID> ids = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select m.profile_id from tracking.school_members m join tracking.schools s on s.id = m.school_id
                where m.school_id = ? and m.status = 'active' and m.role = 'learner' and s.status = 'active'
                order by m.profile_id limit 2000
                """)) {
            query.setObject(1, schoolId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) ids.add(rows.getObject(1, UUID.class));
            }
        }
        return ids;
    }

    static ClassRow classRow(Connection connection, UUID classId) throws SQLException {
        try (var query = connection.prepareStatement(
                "select id, name, school_id, status from tracking.classes where id = ?")) {
            query.setObject(1, classId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? new ClassRow(rows.getObject("id", UUID.class), rows.getString("name"),
                        rows.getObject("school_id", UUID.class), rows.getString("status")) : null;
            }
        } catch (SQLException error) {
            if (UNDEFINED_TABLE.equals(error.getSQLState())) return null;
            throw error;
        }
    }

    static List<ClassMember> classMembers(Connection connection, UUID classId) throws SQLException {
        List<ClassMember> members = new ArrayList<>();
        try (var query = connection.prepareStatement(
                "select profile_id, role from tracking.class_members where class_id = ? order by profile_id")) {
            query.setObject(1, classId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) members.add(new ClassMember(rows.getObject(1, UUID.class), rows.getString(2)));
            }
        } catch (SQLException error) {
            if (UNDEFINED_TABLE.equals(error.getSQLState())) return List.of();
            throw error;
        }
        return members;
    }

    static List<ClassRow> classesOf(Connection connection, UUID profileId) throws SQLException {
        List<ClassRow> classes = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select c.id, c.name, c.school_id, c.status from tracking.class_members m
                join tracking.classes c on c.id = m.class_id
                where m.profile_id = ? and c.status = 'active' order by lower(c.name), c.id
                """)) {
            query.setObject(1, profileId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    classes.add(new ClassRow(rows.getObject("id", UUID.class), rows.getString("name"),
                            rows.getObject("school_id", UUID.class), rows.getString("status")));
                }
            }
        } catch (SQLException error) {
            if (UNDEFINED_TABLE.equals(error.getSQLState())) return List.of();
            throw error;
        }
        return classes;
    }

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    private <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("Game board operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les classements sont temporairement indisponibles.");
        }
    }
}
