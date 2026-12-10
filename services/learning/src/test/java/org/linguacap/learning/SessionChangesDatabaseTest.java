package org.linguacap.learning;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Migration 20261210000300 (EVO-014, Q11) et effacement d'Apprentissage (EVO-049) contre une vraie base (toutes les
 * migrations appliquées), dans une transaction annulée à la fin : contraintes des modifications, des ressources, des
 * ajouts et des activités de séance ; effacement de l'élève puis du professeur, rejoué sans effet. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable (jdbc:postgresql://hôte:5432/base?user=…&amp;password=…) ; jamais
 * la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class SessionChangesDatabaseTest {
    private static final UUID LEARNER = UUID.fromString("5a1b2c3d-4e5f-4a60-8b71-9c0d1e2f3a4b");
    private static final UUID TEACHER = UUID.fromString("6b2c3d4e-5f60-4b71-9c82-0d1e2f3a4b5c");
    private static final UUID VERSION = UUID.fromString("b1000000-0000-4000-8000-000000000001");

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

    private int run(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            return statement.executeUpdate();
        }
    }

    private long count(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                rows.next();
                return rows.getLong(1);
            }
        }
    }

    /** L'instruction est refusée par une contrainte ; la transaction reprend au point de sauvegarde. */
    private void refused(String sql, Object... parameters) throws SQLException {
        Savepoint savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> run(sql, parameters), sql);
        connection.rollback(savepoint);
    }

    private UUID path() throws SQLException {
        return id("""
                insert into learning.paths (learner_id, status, start_level, target_level, start_date, target_date,
                    initial_target_date, created_by)
                values (?, 'active', 'A0', 'A2', date '2026-12-01', date '2027-06-01', date '2027-06-01', ?) returning id
                """, LEARNER, LEARNER);
    }

    private UUID step(UUID pathId) throws SQLException {
        return id("""
                insert into learning.path_steps (path_id, rank, level_code, track_version_id, track_version_number)
                values (?, 2, 'A2', ?, 1) returning id
                """, pathId, VERSION);
    }

    private UUID resource() throws SQLException {
        return id("""
                insert into learning.teacher_resources (owner_id, language_id, kind, title, url)
                values (?, 'de', 'link', 'Podcast du jour', 'https://exemple.fr/podcast') returning id
                """, TEACHER);
    }

    @Test
    void lesContraintesDesModificationsEtDesRessourcesTiennent() throws SQLException {
        UUID pathId = path();
        UUID stepId = step(pathId);
        // Exception posée directement, et un déplacement (deux moitiés liées) sur la même date.
        run("""
                insert into learning.path_adjustments (path_id, kind, day, sessions, minutes, created_by)
                values (?, 'day', date '2027-01-09', 1, 45, ?)
                """, pathId, TEACHER);
        UUID group = UUID.randomUUID();
        run("""
                insert into learning.path_adjustments (path_id, kind, day, sessions, minutes, delta, group_id, created_by)
                values (?, 'day', date '2027-01-09', 2, 45, 1, ?, ?), (?, 'day', date '2027-01-11', 0, 45, -1, ?, ?)
                """, pathId, group, TEACHER, pathId, group, TEACHER);
        // Une seule exception posée directement par date active.
        refused("""
                insert into learning.path_adjustments (path_id, kind, day, sessions, minutes, created_by)
                values (?, 'day', date '2027-01-09', 0, null, ?)
                """, pathId, TEACHER);
        // Moitié de déplacement sans groupe, exception rattachée à un niveau, delta hors de -1 et +1.
        refused("insert into learning.path_adjustments (path_id, kind, day, sessions, minutes, delta, created_by) "
                + "values (?, 'day', date '2027-01-12', 1, 45, 1, ?)", pathId, TEACHER);
        refused("insert into learning.path_adjustments (path_id, step_id, kind, day, sessions, created_by) "
                + "values (?, ?, 'day', date '2027-01-12', 1, ?)", pathId, stepId, TEACHER);
        refused("insert into learning.path_adjustments (path_id, kind, day, sessions, minutes, delta, group_id, created_by) "
                + "values (?, 'day', date '2027-01-12', 1, 45, 2, ?, ?)", pathId, UUID.randomUUID(), TEACHER);
        // Retrait, ordre de module, note ; un seul actif par activité et par genre.
        run("insert into learning.path_adjustments (path_id, step_id, kind, activity_id, created_by) "
                + "values (?, ?, 'skip', 'a2-cafe-quiz', ?)", pathId, stepId, TEACHER);
        refused("insert into learning.path_adjustments (path_id, step_id, kind, activity_id, created_by) "
                + "values (?, ?, 'skip', 'a2-cafe-quiz', ?)", pathId, stepId, TEACHER);
        run("insert into learning.path_adjustments (path_id, step_id, kind, module_id, before_activity_id, created_by) "
                + "values (?, ?, 'order', 'a2-cafe', 'a2-saluer-lecon', ?)", pathId, stepId, TEACHER);
        refused("insert into learning.path_adjustments (path_id, step_id, kind, module_id, created_by) "
                + "values (?, ?, 'skip', 'a2-cafe', ?)", pathId, stepId, TEACHER);
        refused("insert into learning.path_adjustments (path_id, step_id, kind, activity_id, created_by) "
                + "values (?, ?, 'note', 'a2-cafe-quiz', ?)", pathId, stepId, TEACHER);
        refused("insert into learning.path_adjustments (path_id, step_id, kind, activity_id, created_by) "
                + "values (?, ?, 'skip', 'A2 Café', ?)", pathId, stepId, TEACHER);
        // Ressources : lien https seulement, fichier pour un document, consigne non vide.
        resource();
        refused("insert into learning.teacher_resources (owner_id, language_id, kind, title, url) "
                + "values (?, 'de', 'link', 'Lien', 'http://exemple.fr/x')", TEACHER);
        refused("insert into learning.teacher_resources (owner_id, language_id, kind, title) "
                + "values (?, 'de', 'document', 'Fiche')", TEACHER);
        refused("insert into learning.teacher_resources (owner_id, language_id, kind, title, instructions) "
                + "values (?, 'de', 'instruction', 'Consigne', '   ')", TEACHER);
        // Ajouts : ressource sans version source, placement « before » avec son activité.
        UUID resourceId = resource();
        run("""
                insert into learning.path_additions (path_id, step_id, resource_id, title, minutes, placement,
                    before_activity_id, added_by)
                values (?, ?, ?, 'Podcast du jour', 10, 'before', 'a2-cafe-lecon', ?)
                """, pathId, stepId, resourceId, TEACHER);
        refused("insert into learning.path_additions (path_id, step_id, resource_id, title, minutes, placement, added_by) "
                + "values (?, ?, ?, 'Podcast', 10, 'before', ?)", pathId, stepId, resourceId, TEACHER);
        refused("insert into learning.path_additions (path_id, step_id, title, minutes, placement, added_by) "
                + "values (?, ?, 'Rien', 10, 'next', ?)", pathId, stepId, TEACHER);
        // Les ajouts d'avant restent valides (version source, module, placement next).
        run("""
                insert into learning.path_additions (path_id, step_id, source_version_id, source_level_code, module_id,
                    title, minutes, placement, added_by)
                values (?, ?, ?, 'A2', 'au-cafe', 'Au café', 25, 'next', ?)
                """, pathId, stepId, VERSION, TEACHER);
        // Activité de séance « resource » : sa ressource est obligatoire, et réservée à ce genre.
        UUID enrollment = id("""
                insert into learning.enrollments (learner_id, level_code, track_version_id, track_version_number, assigned_by)
                values (?, 'A2', ?, 1, ?) returning id
                """, LEARNER, VERSION, TEACHER);
        UUID session = id("""
                insert into learning.sessions (enrollment_id, learner_id, position, module_id, title, due_at)
                values (?, ?, 1, 'ressource', 'Podcast du jour', now()) returning id
                """, enrollment, LEARNER);
        run("insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes, "
                + "resource_id) values (?, 'ajout-3f9a2c-ressource', 1, 'resource', 'Podcast', 10, ?)", session, resourceId);
        refused("insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes) "
                + "values (?, 'ajout-4f9a2c-ressource', 2, 'resource', 'Podcast', 10)", session);
        refused("insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes, "
                + "resource_id) values (?, 'a2-cafe-lecon', 3, 'lesson', 'Leçon', 10, ?)", session, resourceId);
        // Une proposition ouverte par cible ; la règle de l'examen de fin de niveau sur l'inscription.
        run("insert into learning.course_recommendations (learner_id, resource_id, title, recommended_by, "
                + "recommended_by_role) values (?, ?, 'Podcast', ?, 'teacher')", LEARNER, resourceId, TEACHER);
        refused("insert into learning.course_recommendations (learner_id, resource_id, title, recommended_by, "
                + "recommended_by_role) values (?, ?, 'Podcast', ?, 'teacher')", LEARNER, resourceId, TEACHER);
        run("update learning.enrollments set final_exam_rule = 'passage' where id = ?", enrollment);
        refused("update learning.enrollments set final_exam_rule = 'autre' where id = ?", enrollment);
        // Les nouveaux sujets d'événements sont acceptés.
        run("insert into learning.outbox_events (id, type, subject_kind, subject_id, learner_id, data) "
                + "values (gen_random_uuid(), 'learning.path_adjusted', 'adjustment', ?, ?, '{}'::jsonb)", UUID.randomUUID().toString(), LEARNER);
        run("insert into learning.outbox_events (id, type, subject_kind, subject_id, learner_id, data) "
                + "values (gen_random_uuid(), 'learning.course_recommended', 'recommendation', ?, ?, '{}'::jsonb)",
                UUID.randomUUID().toString(), LEARNER);
    }

    @Test
    void lEffacementDeLEleveEtDuProfesseurEstCompletEtRejouable() throws SQLException {
        UUID pathId = path();
        UUID stepId = step(pathId);
        UUID resourceId = resource();
        // Données de l'élève.
        UUID card = id("insert into learning.review_cards (learner_id, language_id, source_kind, source_ref, facet) "
                + "values (?, 'de', 'lexicon', 'A1/a1-saluer/hallo', 'meaning') returning id", LEARNER);
        run("insert into learning.review_logs (card_id, learner_id, reviewed_at, grade, state_before, context) "
                + "values (?, ?, now(), 'good', 'new', 'deck')", card, LEARNER);
        run("insert into learning.card_settings (learner_id) values (?)", LEARNER);
        run("insert into learning.learner_words (learner_id, language_id, word, note, source_kind) "
                + "values (?, 'de', 'Hallo', 'note perso', 'manual')", LEARNER);
        run("insert into learning.film_recommendations (learner_id, film_id, sequence_id, recommended_by, "
                + "recommended_by_role, note) values (?, 'film', 'film-1', ?, 'teacher', 'Regardez')", LEARNER, TEACHER);
        run("insert into learning.practice_recommendations (learner_id, level_code, activity_id, recommended_by, "
                + "recommended_by_role) values (?, 'A2', 'a2-quiz', ?, 'teacher')", LEARNER, TEACHER);
        run("insert into learning.course_recommendations (learner_id, resource_id, title, recommended_by, "
                + "recommended_by_role, note) values (?, ?, 'Podcast du jour', ?, 'teacher', 'À écouter')",
                LEARNER, resourceId, TEACHER);
        run("""
                insert into learning.contracts (path_id, number, status, proposed_by, start_level, target_level, start_date,
                    target_date, weekly_minutes, required_minutes, difficulty, note, decision_note)
                values (?, 1, 'accepted', 'learner', 'A0', 'A2', date '2026-12-01', date '2027-06-01', 120, 3000,
                    'moderate', 'Je travaille le soir', 'D’accord')
                """, pathId);
        run("""
                insert into learning.path_additions (path_id, step_id, resource_id, title, minutes, placement, note, added_by)
                values (?, ?, ?, 'Podcast du jour', 10, 'next', 'Pour vous', ?)
                """, pathId, stepId, resourceId, TEACHER);
        run("insert into learning.path_adjustments (path_id, step_id, kind, activity_id, note, created_by) "
                + "values (?, ?, 'note', 'a2-cafe-quiz', 'Relisez la leçon', ?)", pathId, stepId, TEACHER);
        UUID enrollment = id("""
                insert into learning.enrollments (learner_id, level_code, track_version_id, track_version_number, assigned_by)
                values (?, 'A2', ?, 1, ?) returning id
                """, LEARNER, VERSION, TEACHER);
        UUID session = id("""
                insert into learning.sessions (enrollment_id, learner_id, position, module_id, title, due_at)
                values (?, ?, 1, 'ressource', 'Podcast du jour', now()) returning id
                """, enrollment, LEARNER);
        run("insert into learning.session_activities (session_id, activity_id, position, kind, title, estimated_minutes, "
                + "resource_id) values (?, 'ajout-3f9a2c-ressource', 1, 'resource', 'Podcast du jour', 10, ?)",
                session, resourceId);
        run("insert into learning.activity_progress (session_id, activity_id, learner_id, enrollment_id, state) "
                + "values (?, 'ajout-3f9a2c-ressource', ?, ?, '{\"answer\":\"mein Text\"}'::jsonb)", session, LEARNER, enrollment);

        Map<String, Integer> learner = LearningErasure.erase(connection, LEARNER);
        assertEquals(1, learner.get("review_logs"));
        assertEquals(1, learner.get("review_cards"));
        assertEquals(1, learner.get("card_settings"));
        assertEquals(1, learner.get("learner_words"));
        assertEquals(1, learner.get("film_recommendations"));
        assertEquals(1, learner.get("practice_recommendations"));
        assertEquals(1, learner.get("course_recommendations"));
        assertEquals(1, learner.get("activity_progress"));
        assertEquals(1, learner.get("contracts"));
        assertEquals(1, learner.get("path_additions"));
        assertEquals(1, learner.get("path_adjustments"));
        assertEquals(0, learner.get("teacher_resources"));
        // Chiffres et identifiants gardés, textes vidés.
        assertEquals(1, count("select count(*) from learning.contracts where path_id = ? and note is null "
                + "and decision_note is null and weekly_minutes = 120", pathId));
        assertEquals(1, count("select count(*) from learning.activity_progress where learner_id = ? and state = '{}'::jsonb",
                LEARNER));
        assertEquals(1, count("select count(*) from learning.path_adjustments where path_id = ? and note = ''", pathId));
        assertEquals(1, count("select count(*) from learning.paths where learner_id = ?", LEARNER));
        // Rejoué : plus rien à faire.
        Map<String, Integer> again = LearningErasure.erase(connection, LEARNER);
        assertTrue(again.values().stream().allMatch(value -> value == 0), again.toString());

        // Professeur : ses ressources effacées, leurs citations renommées.
        Map<String, Integer> teacher = LearningErasure.erase(connection, TEACHER);
        assertEquals(1, teacher.get("teacher_resources"));
        assertEquals(2, teacher.get("resource_citations"));
        assertEquals(1, count("select count(*) from learning.path_additions where resource_id = ? and title = ?",
                resourceId, LearningErasure.REMOVED));
        assertEquals(1, count("select count(*) from learning.session_activities where resource_id = ? and title = ?",
                resourceId, LearningErasure.REMOVED));
        assertEquals(0, count("select count(*) from learning.teacher_resources where owner_id = ?", TEACHER));
        Map<String, Integer> replay = LearningErasure.erase(connection, TEACHER);
        assertTrue(replay.values().stream().allMatch(value -> value == 0), replay.toString());
    }
}
