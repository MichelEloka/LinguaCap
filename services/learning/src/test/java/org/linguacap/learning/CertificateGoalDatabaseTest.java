package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.learning.Planner.Day;

/**
 * Migration 20261211000600 (EVO-021, EVO-023) contre une vraie base (toutes les migrations appliquées), dans une
 * transaction annulée à la fin : cohérence du certificat visé et du niveau, date de session sans certificat, éléments
 * « mock », contrat de relais unique par demande ; termes d'un contrat avec certificat écrits puis relus, appliqués au
 * parcours, événement portant la seule famille ; effacement de la date de session. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class CertificateGoalDatabaseTest {
    private static final UUID LEARNER = UUID.fromString("7c3d4e5f-6071-4c82-8d93-1e2f3a4b5c6d");
    private static final String TELC_B1 = "{\"name\": \"telc Deutsch B1\", \"issuer\": \"telc\", \"format\": \"telc\", "
            + "\"levelCode\": \"B1\"}";
    private static final CertificateRules.TargetCertificate TELC =
            new CertificateRules.TargetCertificate("telc Deutsch B1", "telc", "telc", "B1");

    private Connection connection;
    private ContractStore contracts;
    private PathStore paths;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        ObjectMapper json = new ObjectMapper().findAndRegisterModules();
        LearningEvents events = new LearningEvents();
        events.json = json;
        contracts = new ContractStore();
        contracts.json = json;
        contracts.events = events;
        paths = new PathStore();
        paths.json = json;
        paths.events = events;
        paths.contracts = contracts;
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

    private String text(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private int run(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            return statement.executeUpdate();
        }
    }

    private void refused(String sql, Object... parameters) throws SQLException {
        Savepoint savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> run(sql, parameters), sql);
        connection.rollback(savepoint);
    }

    private UUID path() throws SQLException {
        return id("""
                insert into learning.paths (learner_id, status, start_level, target_level, start_date, target_date,
                    initial_target_date, created_by)
                values (?, 'active', 'A2', 'B1', date '2026-12-01', date '2027-06-01', date '2027-06-01', ?) returning id
                """, LEARNER, LEARNER);
    }

    @Test
    void leCertificatSuitLeNiveauVise_etLaDateDeSessionLeCertificat() throws SQLException {
        UUID pathId = path();
        run("update learning.paths set target_certificate = ?::jsonb, certificate_exam_date = date '2027-06-20' where id = ?",
                TELC_B1, pathId);
        refused("update learning.paths set target_level = 'B2' where id = ?", pathId);
        refused("update learning.paths set target_certificate = '{\"issuer\": \"telc\", \"levelCode\": \"B1\"}' where id = ?",
                pathId);
        refused("update learning.paths set target_certificate = '[]' where id = ?", pathId);
        refused("update learning.paths set target_certificate = null where id = ?", pathId);
        // Le niveau et le certificat changent ensemble, dans la même instruction.
        run("""
                update learning.paths set target_level = 'B2', target_certificate = null, certificate_exam_date = null
                where id = ?
                """, pathId);
        refused("update learning.paths set certificate_exam_date = date '2027-06-20' where id = ?", pathId);
    }

    @Test
    void lesElementsMockPortentLeurFamille_etSeulsEuxGardentUneTentative() throws SQLException {
        UUID enrollment = id("""
                insert into learning.enrollments (learner_id, track_version_id, track_version_number, level_code,
                    assigned_by)
                values (?, gen_random_uuid(), 1, 'B1', ?) returning id
                """, LEARNER, LEARNER);
        UUID session = id("""
                insert into learning.sessions (enrollment_id, learner_id, position, module_id, title, due_at)
                values (?, ?, 1, 'evaluation', 'Examen blanc', now()) returning id
                """, enrollment, LEARNER);
        run("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes,
                    mock_family)
                values (?, 'blanc-certificat-1', 1, 'mock', '1er examen blanc au format telc B1', 160, 'telc')
                """, session);
        run("update learning.session_activities set mock_attempt_id = gen_random_uuid() where session_id = ?", session);
        refused("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes)
                values (?, 'blanc-certificat-2', 2, 'mock', '2e examen blanc', 160)
                """, session);
        refused("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes,
                    mock_family)
                values (?, 'b1-lecon', 2, 'lesson', 'Leçon', 20, 'telc')
                """, session);
        refused("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes,
                    mock_family)
                values (?, 'blanc-certificat-2', 2, 'mock', '2e examen blanc', 160, 'TELC')
                """, session);
        refused("""
                insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes,
                    mock_attempt_id)
                values (?, 'b1-quiz', 2, 'exercise', 'Quiz', 20, gen_random_uuid())
                """, session);
    }

    @Test
    void unContratAvecCertificatSEcritSeRelitEtSAppliqueAuParcours() throws SQLException {
        UUID pathId = path();
        LocalDate exam = LocalDate.of(2027, 6, 20);
        ContractStore.Terms terms = new ContractStore.Terms("A2", "B1", LocalDate.of(2026, 12, 1), LocalDate.of(2027, 6, 1),
                180, List.of(new Day(1, 1, 60), new Day(3, 1, 60), new Day(5, 1, 60)), 4000, "comfortable", TELC, exam);
        int number = contracts.insert(connection, pathId, ContractRules.ACCEPTED, "learner", LEARNER, terms, null, LEARNER);
        ContractStore.ContractRow row = contracts.accepted(connection, pathId);
        assertEquals(number, row.number());
        assertEquals(TELC, row.terms().targetCertificate());
        assertEquals(exam, row.terms().examDate());
        assertNull(row.handoverRequestId());
        assertEquals("telc", text("""
                select data ->> 'targetCertificateFormat' from learning.outbox_events
                where type = 'learning.contract_accepted' and subject_id = ?
                """, pathId + ":" + number));
        assertNull(text("""
                select data ->> 'targetCertificateName' from learning.outbox_events
                where type = 'learning.contract_accepted' and subject_id = ?
                """, pathId + ":" + number));

        paths.applyTerms(connection, pathId, terms, List.of());
        assertEquals("telc", text("select target_certificate ->> 'format' from learning.paths where id = ?", pathId));
        assertEquals("2027-06-20", text("select certificate_exam_date::text from learning.paths where id = ?", pathId));
        // Avenant sans certificat : objectif de niveau, date de session effacée.
        paths.applyTerms(connection, pathId, new ContractStore.Terms("A2", "B2", LocalDate.of(2026, 12, 1),
                LocalDate.of(2027, 9, 1), 180, List.of(), 6000, "comfortable"), List.of());
        assertNull(text("select target_certificate::text from learning.paths where id = ?", pathId));
        assertNull(text("select certificate_exam_date::text from learning.paths where id = ?", pathId));
    }

    @Test
    void leRelaisSoumetUnSeulContratParDemande() throws SQLException {
        UUID pathId = path();
        ContractStore.Terms terms = new ContractStore.Terms("A2", "B1", LocalDate.of(2026, 12, 1), LocalDate.of(2027, 6, 1),
                120, List.of(), 3000, "comfortable", TELC, null);
        contracts.insert(connection, pathId, ContractRules.ACCEPTED, "learner", LEARNER, terms, null, LEARNER);
        UUID request = UUID.randomUUID();
        int number = contracts.insert(connection, pathId, ContractRules.PENDING_TEACHER, ContractRules.SYSTEM, null, terms,
                ContractRules.HANDOVER_NOTE, null, request);
        ContractStore.ContractRow submitted = contracts.byHandover(connection, request);
        assertNotNull(submitted);
        assertEquals(number, submitted.number());
        assertEquals(ContractRules.PENDING_TEACHER, submitted.status());
        assertEquals("system", submitted.proposedBy());
        assertNull(submitted.proposerId());
        assertEquals(TELC, submitted.terms().targetCertificate());
        assertEquals(request, submitted.handoverRequestId());
        assertNull(contracts.byHandover(connection, UUID.randomUUID()));
        // Même demande rejouée : refusée par l'index ; demande portée par un autre auteur que « system » : refusée.
        contracts.close(connection, pathId, number, ContractRules.WITHDRAWN, null, null);
        refused("""
                insert into learning.contracts (path_id, number, status, proposed_by, start_level, target_level, start_date,
                    target_date, weekly_minutes, required_minutes, difficulty, handover_request_id)
                values (?, 9, 'pending_teacher', 'system', 'A2', 'B1', date '2026-12-01', date '2027-06-01', 120, 3000,
                    'comfortable', ?)
                """, pathId, request);
        refused("""
                insert into learning.contracts (path_id, number, status, proposed_by, start_level, target_level, start_date,
                    target_date, weekly_minutes, required_minutes, difficulty, handover_request_id)
                values (?, 9, 'pending_teacher', 'learner', 'A2', 'B1', date '2026-12-01', date '2027-06-01', 120, 3000,
                    'comfortable', ?)
                """, pathId, UUID.randomUUID());
    }

    @Test
    void lEffacementVideLaDateDeSessionEtGardeLeCertificat() throws SQLException {
        UUID pathId = path();
        run("update learning.paths set target_certificate = ?::jsonb, certificate_exam_date = date '2027-06-20' where id = ?",
                TELC_B1, pathId);
        ContractStore.Terms terms = new ContractStore.Terms("A2", "B1", LocalDate.of(2026, 12, 1), LocalDate.of(2027, 6, 1),
                120, List.of(), 3000, "comfortable", TELC, LocalDate.of(2027, 6, 20));
        contracts.insert(connection, pathId, ContractRules.ACCEPTED, "learner", LEARNER, terms, null, LEARNER);
        Map<String, Integer> counts = LearningErasure.erase(connection, LEARNER);
        assertEquals(1, counts.get("paths"));
        assertEquals(1, counts.get("contracts"));
        assertNull(text("select certificate_exam_date::text from learning.paths where id = ?", pathId));
        assertNull(text("select certificate_exam_date::text from learning.contracts where path_id = ?", pathId));
        assertEquals("telc Deutsch B1", text("select target_certificate ->> 'name' from learning.paths where id = ?", pathId));
        assertEquals(0, LearningErasure.erase(connection, LEARNER).get("paths"));
    }
}
