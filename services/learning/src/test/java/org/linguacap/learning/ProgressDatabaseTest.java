package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Avancement des parcours en cours (EVO-101) contre une vraie base, toutes les migrations appliquées, dans une
 * transaction annulée : niveau terminé, niveau en cours (séance replanifiée non comptée, séance terminée gardée même
 * replanifiée), niveau à venir projeté depuis le dernier planning validé ; un brouillon et un élève sans parcours sont
 * absents. Lancé seulement si LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class ProgressDatabaseTest {
    private static final UUID LEARNER = UUID.fromString("7c3d4e5f-6071-4c82-8d93-1e2f3a4b5c70");
    private static final UUID DRAFTING = UUID.fromString("7c3d4e5f-6071-4c82-8d93-1e2f3a4b5c71");
    private static final UUID NEWCOMER = UUID.fromString("7c3d4e5f-6071-4c82-8d93-1e2f3a4b5c72");
    private static final UUID TEACHER = UUID.fromString("8d4e5f60-7182-4d93-9ea4-2f3a4b5c6d7f");
    private static final UUID VERSION = UUID.fromString("b1000000-0000-4000-8000-000000000011");

    private Connection connection;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private UUID id(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private void run(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private UUID enrollment(String level, String status) throws SQLException {
        return id("""
                insert into learning.enrollments (learner_id, level_code, track_version_id, track_version_number, assigned_by,
                                                  status, ended_at)
                values (?, ?, ?, 1, ?, ?, case when ? = 'active' then null else now() end) returning id
                """, LEARNER, level, VERSION, TEACHER, status, status);
    }

    /** Séance : terminée ou non, replanifiée (superseded) ou non. */
    private void session(UUID enrollment, int position, boolean completed, boolean superseded) throws SQLException {
        run("""
                insert into learning.sessions (enrollment_id, learner_id, position, module_id, title, due_at, started_at,
                                               completed_at, superseded_at)
                values (?, ?, ?, 'module', 'Séance', now() + make_interval(days => ?),
                        case when ? then now() end, case when ? then now() end, case when ? then now() end)
                """, enrollment, LEARNER, position, position, completed, completed, superseded);
    }

    @Test
    void avancementDuParcoursEnCoursSeulement() throws SQLException {
        UUID path = id("""
                insert into learning.paths (learner_id, status, start_level, target_level, start_date, target_date,
                    initial_target_date, created_by)
                values (?, 'active', 'A1', 'B1', date '2026-09-01', date '2027-09-01', date '2027-09-01', ?) returning id
                """, LEARNER, LEARNER);
        UUID a2 = enrollment("A2", "completed");
        UUID b1 = enrollment("B1", "active");
        run("""
                insert into learning.path_steps (path_id, rank, level_code, track_version_id, track_version_number, status,
                                                 enrollment_id)
                values (?, 2, 'A2', ?, 1, 'completed', ?), (?, 3, 'B1', ?, 1, 'active', ?)
                """, path, VERSION, a2, path, VERSION, b1);
        // A2 : 2 séances terminées. B1 : 1 terminée, 1 à venir, 1 replanifiée (écartée), 1 terminée puis replanifiée.
        session(a2, 1, true, false);
        session(a2, 2, true, false);
        session(b1, 1, true, false);
        session(b1, 2, false, false);
        session(b1, 3, false, true);
        session(b1, 4, true, true);
        // Le dernier planning validé projette 5 séances ; celles de B1 sont ignorées (niveau ouvert).
        run("""
                insert into learning.path_revisions (path_id, number, base_revision, status, start_date, target_date,
                    availability, plan, capacity_minutes, required_minutes, difficulty, created_by)
                values (?, 1, 0, 'superseded', date '2026-09-01', date '2027-09-01', '[]', '{"sessions": []}', 0, 0,
                        'moderate', ?),
                       (?, 2, 1, 'validated', date '2026-09-01', date '2027-09-01', '[]',
                        '{"sessions": [{"levelCode": "B1"}, {"levelCode": "B1"}, {"levelCode": "B1"},
                                       {"levelCode": "B2"}, {"levelCode": "B2"}]}', 0, 0, 'moderate', ?)
                """, path, LEARNER, path, LEARNER);
        // Un niveau à venir B2 (hors niveau visé du test, pour vérifier la projection par niveau).
        run("""
                insert into learning.path_steps (path_id, rank, level_code, track_version_id, track_version_number)
                values (?, 4, 'B2', ?, 1)
                """, path, VERSION);
        run("""
                insert into learning.paths (learner_id, status, start_level, target_level, start_date, target_date,
                    initial_target_date, created_by)
                values (?, 'draft', 'A1', 'A2', date '2026-12-01', date '2027-06-01', date '2027-06-01', ?)
                """, DRAFTING, DRAFTING);

        List<ProgressResource.LearnerProgress> progress = ProgressResource.read(connection,
                new LinkedHashSet<>(List.of(NEWCOMER, DRAFTING, LEARNER)));
        // Prévues : A2 2 + B1 3 (1 terminée, 1 à venir, 1 terminée puis replanifiée) + B2 2 projetées = 7 ; faites : 4.
        // Niveau en cours (EVO-120) : celui de l'étape active, B1.
        assertEquals(List.of(new ProgressResource.LearnerProgress(LEARNER, "B1", "A1", "B1", 4, 7, 57)), progress);
    }
}
