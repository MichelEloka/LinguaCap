package org.linguacap.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.WebApplicationException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.linguacap.identity.ClassRules.Roster;

/**
 * Classes (EVO-120) contre une vraie base (toutes les migrations appliquées), dans une transaction annulée à la fin :
 * contraintes, création (classe d'école, classe personnelle, élèves possibles, plafonds), cercles des routes internes,
 * invariants tenus avec les écoles (élève ou professeur qui quitte l'école, professeur seul qui rejoint une école, école
 * supprimée), fin de l'accompagnement, effacement d'un compte, niveau qui suit la majorité. Lancé seulement si
 * LINGUACAP_TEST_JDBC_URL désigne une base jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class ClassDatabaseTest {
    private Connection connection;
    private IdentityStore identities;
    private SchoolStore schools;
    private ClassStore classes;
    private CircleStore circles;
    private DeletionStore deletions;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_JDBC_URL"));
        connection.setAutoCommit(false);
        IdentityDatabaseTest.OneConnection db = new IdentityDatabaseTest.OneConnection(connection);
        identities = new IdentityStore();
        identities.db = db;
        schools = new SchoolStore();
        schools.db = db;
        schools.identities = identities;
        classes = new ClassStore();
        classes.db = db;
        classes.identities = identities;
        circles = new CircleStore();
        circles.db = db;
        deletions = new DeletionStore();
        deletions.db = db;
        deletions.identities = identities;
        deletions.json = new ObjectMapper();
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    private void execute(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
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

    private int count(String sql, Object... parameters) throws SQLException {
        return Integer.parseInt(text(sql, parameters));
    }

    private UUID profile(String role, UUID teacherId) throws SQLException {
        UUID id = UUID.randomUUID();
        execute("""
                insert into identity.profiles (id, display_name, role, teacher_id, status, email, language_id)
                values (?, ?, ?, ?, 'active', ?, ?)
                """, id, "Test " + role + " " + id.toString().substring(0, 4), role, teacherId,
                id.toString().substring(0, 8) + "@test.example.org", "learner".equals(role) ? "de" : null);
        return id;
    }

    private Account account(UUID id) {
        return identities.findAccount(id);
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    private UUID create(UUID owner, String name, String mode, List<UUID> learners, List<UUID> teachers) {
        return classes.create(account(owner), new ClassStore.Draft(name, "", mode, "B1", learners, teachers, UUID.randomUUID()),
                "").id();
    }

    private UUID school(UUID principal) {
        return schools.create(account(principal), "École " + UUID.randomUUID().toString().substring(0, 8), "", "");
    }

    private void joinSchool(UUID school, UUID principal, UUID member) {
        schools.request(account(member), school, "", "");
        schools.accept(account(principal), school, member, "", "");
    }

    private int events(String type, UUID classId) throws SQLException {
        return count("select count(*) from identity.outbox_events where type = ? and subject_id = ?", type, classId.toString());
    }

    @Test
    void contraintesDesTables() throws SQLException {
        UUID teacher = profile("teacher", null);
        UUID id = create(teacher, "Groupe du soir", "target", List.of(), List.of());
        // Nom unique sans casse parmi les classes actives du professeur seul.
        assertEquals(409, status(() -> create(teacher, "groupe du SOIR", "target", List.of(), List.of())));
        var savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> execute("""
                insert into identity.classes (name, owner_id, mode, level_code) values ('x', ?, 'target', 'B1')
                """, teacher), "nom de 2 caractères au moins");
        connection.rollback(savepoint);
        savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> execute("update identity.classes set archived_at = now() where id = ?", id),
                "une classe archivée porte sa raison");
        connection.rollback(savepoint);
        savepoint = connection.setSavepoint();
        assertThrows(SQLException.class, () -> execute("update identity.classes set level_code = 'D1' where id = ?", id));
        connection.rollback(savepoint);
        assertEquals("teacher", text("select role from identity.class_members where class_id = ? and profile_id = ?", id, teacher),
                "le responsable est professeur de sa classe");
        assertEquals(1, events("identity.class_created", id));
        // Rejouée avec le même clientId, la création rend la même classe.
        UUID client = UUID.randomUUID();
        ClassStore.Created first = classes.create(account(teacher), new ClassStore.Draft("Atelier", "", "target", "A2",
                List.of(), List.of(), client), "");
        ClassStore.Created again = classes.create(account(teacher), new ClassStore.Draft("Atelier", "", "target", "A2",
                List.of(), List.of(), client), "");
        assertFalse(first.replay());
        assertTrue(again.replay());
        assertEquals(first.id(), again.id());
    }

    @Test
    void classePersonnelleAvecSesElevesSeulementEtCercles() throws SQLException {
        UUID teacher = profile("teacher", null);
        UUID lea = profile("learner", teacher);
        UUID yanis = profile("learner", teacher);
        UUID stranger = profile("learner", null);
        assertEquals(409, status(() -> create(teacher, "B1 · objectif", "target", List.of(lea, stranger), List.of())),
                "un élève que le professeur ne suit pas");
        UUID colleague = profile("teacher", null);
        assertEquals(400, status(() -> create(teacher, "B1 · objectif", "target", List.of(lea), List.of(colleague))),
                "pas de co-professeur dans une classe personnelle");
        UUID id = create(teacher, "B1 · objectif", "target", List.of(lea, yanis), List.of());
        Roster roster = classes.roster(id);
        assertNull(roster.clazz().schoolId());
        assertEquals(2, roster.learnerCount());
        assertEquals(1, classes.activeCount(lea));
        assertEquals(2, events("identity.class_member_added", id) - 1, "un événement par élève, plus le responsable");
        // Cercles : classes actives, membres « Prénom I. », cercles partagés.
        assertEquals(List.of(id), circles.classes(lea).stream().map(CircleInternalResource.CircleClass::id).toList());
        assertEquals("learner", circles.classes(lea).get(0).role());
        assertEquals(3, circles.classMembers(id, 2000).size());
        List<CircleStore.SharedRow> shared = circles.shared(lea, List.of(yanis, stranger, lea));
        assertEquals(1, shared.size(), "seuls les comptes qui partagent quelque chose");
        assertEquals(yanis, shared.get(0).id());
        assertFalse(shared.get(0).school());
        assertEquals(List.of(id), shared.get(0).classIds());
        // Fin de l'accompagnement : l'élève quitte les classes personnelles de son ancien professeur.
        identities.endAccompaniment(account(lea), lea, "learner_left", "");
        assertNull(classes.roster(id).member(lea));
        assertEquals("accompaniment_ended", text("""
                select data->>'reason' from identity.outbox_events where type = 'identity.class_member_removed'
                and subject_id = ? and learner_id = ?""", id.toString(), lea));
        // Archivée : elle ne compte plus, puis rétablie.
        classes.archive(account(teacher), id, "");
        assertEquals(0, classes.activeCount(yanis));
        assertTrue(circles.classes(yanis).isEmpty());
        classes.restore(account(teacher), id, "");
        assertEquals(1, classes.activeCount(yanis));
    }

    @Test
    void classeDEcoleEtInvariantsDesEcoles() throws SQLException {
        UUID principal = profile("teacher", null);
        UUID school = school(principal);
        UUID colleague = profile("teacher", null);
        joinSchool(school, principal, colleague);
        UUID chloe = profile("learner", null);
        UUID samuel = profile("learner", null);
        joinSchool(school, principal, chloe);
        joinSchool(school, principal, samuel);
        UUID id = create(colleague, "Niveau B1", "reached", List.of(chloe, samuel), List.of(principal));
        Roster roster = classes.roster(id);
        assertEquals(school, roster.clazz().schoolId(), "la classe appartient à l'école du professeur");
        assertEquals(2, roster.teacherCount());
        // Le principal gère toutes les classes de l'école.
        assertTrue(ClassRules.access(account(principal), roster, classes.place(principal)).canManage());
        // Un élève qui quitte l'école (retiré par le principal, son référent) quitte ses classes d'école.
        schools.remove(account(principal), school, samuel, "");
        assertNull(classes.roster(id).member(samuel));
        assertEquals("left_school", text("""
                select data->>'reason' from identity.outbox_events where type = 'identity.class_member_removed'
                and subject_id = ? and learner_id = ?""", id.toString(), samuel));
        // Le professeur responsable quitte l'école : le principal reprend la classe.
        schools.leave(account(colleague), school, "");
        Roster after = classes.roster(id);
        assertEquals(principal, after.clazz().ownerId());
        assertNull(after.member(colleague));
        assertEquals("owner_left", text("""
                select data->>'reason' from identity.outbox_events where type = 'identity.class_updated' and subject_id = ?
                order by sequence desc limit 1""", id.toString()));
        // Cercles de l'école : membres, rôle de l'observateur.
        assertEquals("principal", circles.schoolRole(school, principal));
        assertTrue(circles.schoolMembers(school, 2000).stream().anyMatch(member -> member.id().equals(chloe)));
        // Niveau qui suit la majorité stricte (Chloé seule, A2).
        assertTrue(classes.follow(id, Map.of(chloe, "A2"), principal, ""));
        assertEquals("A2", classes.roster(id).clazz().levelCode());
        assertEquals(1, events("identity.class_level_changed", id));
        assertFalse(classes.follow(id, Map.of(chloe, "A2"), principal, ""), "rien ne change une seconde fois");
        assertEquals(409, status(() -> classes.update(account(principal), id, new ClassStore.Change(null, null, "B2", null), "")),
                "le niveau d'une classe qui suit ses élèves ne se fixe pas");
    }

    @Test
    void professeurSeulQuiCreeUneEcoleEtEcoleSupprimee() throws SQLException {
        UUID teacher = profile("teacher", null);
        UUID lea = profile("learner", teacher);
        UUID id = create(teacher, "B1 · objectif", "target", List.of(lea), List.of());
        UUID school = school(teacher);
        Roster roster = classes.roster(id);
        assertEquals(school, roster.clazz().schoolId(), "la classe personnelle devient classe de l'école");
        assertNotNull(roster.member(lea), "son élève l'a suivi dans l'école et reste dans la classe");
        assertEquals("school_joined", text("""
                select data->>'reason' from identity.outbox_events where type = 'identity.class_updated' and subject_id = ?
                """, id.toString()));
        // Seul professeur qui part : l'école est supprimée, la classe archivée (school_deleted) et non rétablissable.
        assertTrue(schools.leave(account(teacher), school, ""));
        Roster archived = classes.roster(id);
        assertEquals("school_deleted", archived.clazz().archiveReason());
        assertEquals(1, events("identity.class_archived", id));
    }

    @Test
    void effacementDuResponsableEtDUnEleve() throws SQLException {
        UUID teacher = profile("teacher", null);
        UUID lea = profile("learner", teacher);
        UUID yanis = profile("learner", teacher);
        UUID id = create(teacher, "Groupe A2", "target", List.of(lea, yanis), List.of());
        execute("update identity.classes set description = 'Le mardi soir.' where id = ?", id);
        Map<String, Object> learnerCounts = deletions.anonymize(yanis, yanis, "");
        assertEquals(1, learnerCounts.get("classMembers"));
        assertNull(classes.roster(id).member(yanis));
        Map<String, Object> counts = deletions.anonymize(teacher, teacher, "");
        assertEquals(1, counts.get("classesArchived"));
        Roster erased = classes.roster(id);
        assertEquals("owner_erased", erased.clazz().archiveReason());
        assertEquals("", erased.clazz().description(), "description vidée");
        assertEquals(0, count("select count(*) from identity.class_members where profile_id = ?", teacher));
        assertEquals(1, classes.roster(id).learnerCount(), "la classe gardée garde ses autres membres");
    }
}
