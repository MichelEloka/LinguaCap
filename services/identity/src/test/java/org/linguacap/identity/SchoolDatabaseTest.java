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
import org.linguacap.identity.SchoolRules.Roster;

/**
 * Écoles (EVO-098) contre une vraie base (toutes les migrations appliquées), dans une transaction annulée à la fin :
 * création, demandes et code, référents à l'entrée, accès élargi par l'école (même règle en SQL qu'en Java), départs
 * (référents au principal, élève autonome), suspension et suppression par l'administration, effacement du principal
 * (rôle transmis ou école supprimée), intention d'école appliquée à l'ouverture d'un compte inscrit (ou abandonnée sans
 * bloquer), élève invité dans l'école de son professeur. Lancé seulement si LINGUACAP_TEST_JDBC_URL désigne une base
 * jetable ; jamais la base de la pile locale.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_JDBC_URL", matches = "jdbc:postgresql://.+")
class SchoolDatabaseTest {
    private Connection connection;
    private IdentityStore identities;
    private SchoolStore schools;
    private SignupStore signups;
    private DeletionStore deletions;
    private InvitationStore invitations;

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
        invitations = new InvitationStore();
        invitations.db = db;
        deletions = new DeletionStore();
        deletions.db = db;
        deletions.identities = identities;
        deletions.json = new ObjectMapper();
        signups = new SignupStore();
        signups.db = db;
        signups.identities = identities;
        signups.deletions = deletions;
        signups.invitations = invitations;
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

    private int events(String type, UUID school) throws SQLException {
        return Integer.parseInt(text("select count(*) from identity.outbox_events where type = ? and subject_id = ?",
                type, school.toString()));
    }

    private UUID profile(String role, UUID teacherId) throws SQLException {
        UUID id = UUID.randomUUID();
        execute("""
                insert into identity.profiles (id, display_name, role, teacher_id, status, email, language_id)
                values (?, ?, ?, ?, 'active', ?, ?)
                """, id, "Test " + role, role, teacherId, id.toString().substring(0, 8) + "@test.example.org",
                "learner".equals(role) ? "de" : null);
        return id;
    }

    private Account account(UUID id) {
        return identities.findAccount(id);
    }

    private UUID teacherOf(UUID learnerId) throws SQLException {
        String value = text("select teacher_id from identity.profiles where id = ?", learnerId);
        return value == null ? null : UUID.fromString(value);
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    private String uniqueName() {
        return "École " + UUID.randomUUID().toString().substring(0, 8);
    }

    /** Le SQL de l'accès élargi suit la règle Java (SchoolRules.sameSchool). */
    private void sameRule(UUID schoolId, UUID teacher, UUID learner) {
        Roster roster = schools.roster(schoolId);
        assertEquals(SchoolRules.sameSchool(roster, teacher, learner), schools.context(teacher, learner).sameSchool(),
                "règle SQL et règle Java");
    }

    @Test
    void uneEcoleSeCreeSeRejointEtSeQuitte() throws SQLException {
        UUID principal = profile("teacher", null);
        UUID teacher = profile("teacher", null);
        UUID other = profile("teacher", null);
        String name = uniqueName();
        UUID school = schools.create(account(principal), name, "Cours du soir.", "");
        Roster created = schools.roster(school);
        assertTrue(created.school().inviteCode().matches("[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}"));
        assertEquals("sapin", created.school().color());
        assertNull(created.school().logoUrl());
        assertEquals(principal, created.principal().profileId());
        assertEquals(1, events("identity.school_created", school));
        assertEquals("creation", text("""
                select data->>'via' from identity.outbox_events where type = 'identity.school_member_joined'
                and subject_id = ?""", school.toString()));
        assertEquals(409, status(() -> schools.create(account(other), name.toUpperCase(), "", "")), "nom pris, casse ignorée");
        assertEquals(409, status(() -> schools.create(account(principal), uniqueName(), "", "")), "déjà dans une école");

        // Un professeur demande, le principal accepte.
        schools.request(account(teacher), school, "Bonjour", "");
        assertEquals("pending", schools.membership(teacher).status());
        schools.accept(account(principal), school, teacher, "", "");
        assertEquals("active", schools.membership(teacher).status());

        // Un élève sans référent : accepté par le professeur, qui devient son référent.
        UUID learner = profile("learner", null);
        schools.request(account(learner), school, "", "");
        schools.accept(account(teacher), school, learner, "Bienvenue !", "");
        assertEquals(teacher, teacherOf(learner));
        assertEquals("school", text("""
                select data->>'source' from identity.outbox_events where type = 'identity.teacher_assigned'
                and subject_id = ? order by occurred_at desc limit 1""", learner.toString()));
        // Un élève entre par le code : le principal devient son référent.
        UUID coded = profile("learner", null);
        schools.joinByCode(account(coded), created.school().inviteCode(), "");
        assertEquals(principal, teacherOf(coded));
        // Élève personnel du principal, hors école ; élève dont le référent est hors de l'école : 409.
        UUID personal = profile("learner", principal);
        UUID outside = profile("learner", other);
        assertEquals(409, status(() -> schools.request(account(outside), school, "", "")));
        assertEquals(409, status(() -> schools.joinByCode(account(outside), created.school().inviteCode(), "")));

        // Accès élargi : le professeur voit l'élève du principal entré par le code, pas son élève personnel.
        assertTrue(schools.context(teacher, coded).sameSchool());
        assertEquals(school, schools.context(teacher, coded).learnerSchoolId());
        assertFalse(schools.context(teacher, personal).sameSchool());
        assertFalse(schools.context(other, learner).sameSchool());
        sameRule(school, teacher, coded);
        sameRule(school, teacher, personal);
        sameRule(school, other, learner);
        List<IdentityResource.Profile> seen = identities.learners(teacher);
        assertTrue(seen.stream().anyMatch(item -> item.id().equals(coded) && school.equals(item.schoolId())));
        assertTrue(seen.stream().anyMatch(item -> item.id().equals(learner)));
        assertTrue(seen.stream().noneMatch(item -> item.id().equals(personal)), "élève personnel invisible");
        assertTrue(identities.learners(principal).stream().anyMatch(item -> item.id().equals(personal) && item.schoolId() == null));

        // Couleur et réglages ; code renouvelé ; principal transmis puis rendu.
        schools.update(account(principal), school, new SchoolResource.Change(null, null, "marine"), false, "");
        assertEquals("marine", schools.roster(school).school().color());
        assertEquals("marine", schools.membership(learner).schoolColor());
        assertEquals("marine", text("""
                select data->>'color' from identity.outbox_events where type = 'identity.school_updated'
                and subject_id = ?""", school.toString()));
        schools.settings(account(principal), school, new SchoolRules.SettingsChange(null, false, null, null, null, null), "");
        assertNull(schools.roster(school).school().inviteCode(), "code désactivé : effacé");
        assertEquals(409, status(() -> schools.renewCode(account(principal), school, "")));
        schools.settings(account(principal), school, new SchoolRules.SettingsChange(null, true, null, null, null, null), "");
        assertNotNull(schools.roster(school).school().inviteCode());
        schools.changePrincipal(account(principal), school, teacher, false, "");
        assertEquals("principal", schools.membership(teacher).role());
        assertEquals("teacher", schools.membership(principal).role());
        schools.changePrincipal(account(teacher), school, principal, false, "");

        // Le professeur part : ses élèves de l'école passent au principal ; puis l'élève part et devient autonome.
        schools.leave(account(teacher), school, "");
        assertNull(schools.membership(teacher));
        assertEquals(principal, teacherOf(learner));
        schools.leave(account(learner), school, "");
        assertNull(teacherOf(learner), "élève autonome en quittant l'école");
        // Seul professeur restant : le départ du principal supprime l'école ; l'élève entré par le code garde son
        // référent comme élève personnel.
        assertTrue(schools.leave(account(principal), school, ""));
        assertNull(schools.membership(coded));
        assertEquals(principal, teacherOf(coded));
        assertNotNull(schools.roster(school).school().deletedAt());
    }

    @Test
    void lAdministrationSuspendEtSupprime() throws SQLException {
        UUID admin = profile("admin", null);
        UUID principal = profile("teacher", null);
        UUID teacher = profile("teacher", null);
        String name = uniqueName();
        UUID school = schools.create(account(principal), name, "", "");
        schools.request(account(teacher), school, "", "");
        schools.accept(account(principal), school, teacher, "", "");
        UUID learner = profile("learner", null);
        schools.joinByCode(account(learner), schools.roster(school).school().inviteCode(), "");
        UUID waiting = profile("learner", null);
        schools.request(account(waiting), school, "", "");

        schools.suspend(account(admin), school, "Signalement.", "");
        assertFalse(schools.context(teacher, learner).sameSchool(), "accès élargi suspendu");
        sameRule(school, teacher, learner);
        assertEquals(409, status(() -> schools.suspend(account(admin), school, "Encore.", "")));
        UUID late = profile("learner", null);
        assertEquals(409, status(() -> schools.request(account(late), school, "", "")));
        schools.reactivate(account(admin), school, "");
        assertTrue(schools.context(teacher, learner).sameSchool());

        schools.delete(account(admin), school, "Fermeture.", "");
        assertNull(schools.membership(teacher));
        assertNull(schools.membership(waiting));
        assertEquals(principal, teacherOf(learner), "l'élève garde son référent");
        assertNotNull(schools.roster(school).school().deletedAt());
        assertEquals(3, Integer.parseInt(text("""
                select count(*) from identity.outbox_events where type = 'identity.school_member_left'
                and subject_id = ? and data->>'reason' = 'school_deleted'""", school.toString())));
        assertEquals(1, events("identity.school_deleted", school));
        assertEquals(409, status(() -> schools.delete(account(admin), school, "Encore.", "")));
        // Le nom d'une école supprimée se reprend.
        schools.create(account(principal), name, "", "");
    }

    @Test
    void lEffacementDuPrincipalTransmetSonRoleOuSupprimeLEcole() throws SQLException {
        UUID principal = profile("teacher", null);
        UUID teacher = profile("teacher", null);
        UUID school = schools.create(account(principal), uniqueName(), "", "");
        schools.request(account(teacher), school, "", "");
        schools.accept(account(principal), school, teacher, "", "");
        UUID learner = profile("learner", null);
        schools.joinByCode(account(learner), schools.roster(school).school().inviteCode(), "");
        assertEquals(principal, teacherOf(learner));
        // L'élève de l'école sera repris par le professeur restant : il ne bloque pas l'effacement.
        assertNull(deletions.blocker(principal, "teacher"));
        Map<String, Object> counts = deletions.anonymize(principal, principal, "");
        assertEquals(1, counts.get("schoolMembers"));
        assertEquals("principal", schools.membership(teacher).role());
        assertEquals(teacher, teacherOf(learner));
        assertEquals(teacher, schools.roster(school).school().principalId());

        // Seul professeur effacé : l'école est supprimée, description vidée.
        UUID alone = profile("teacher", null);
        UUID solo = schools.create(account(alone), uniqueName(), "Description à effacer.", "");
        Map<String, Object> soloCounts = deletions.anonymize(alone, alone, "");
        assertEquals(1, soloCounts.get("schoolsDeleted"));
        assertNotNull(schools.roster(solo).school().deletedAt());
        assertEquals("", schools.roster(solo).school().description());
    }

    private SignupRules.SignupForm form(String role, String email, SchoolRules.Intent school) {
        boolean learner = "learner".equals(role);
        return new SignupRules.SignupForm(role, "Personne Test", email, learner ? "de" : null,
                learner ? List.of() : List.of("de"), learner ? "" : "Professeur d’allemand depuis dix ans en lycée.",
                null, "2026-12", "2026-12", Turnstile.DUMMY_TOKEN, school);
    }

    private UUID openSignup(SignupRules.SignupForm form) {
        SignupStore.Prepared prepared = (SignupStore.Prepared) signups.prepare(form, "");
        UUID userId = UUID.randomUUID();
        signups.delivered(prepared, userId, "");
        Account opened = identities.activate(userId, form.email(), "");
        assertEquals("active", opened.status(), "accès immédiat : le compte s'ouvre");
        return userId;
    }

    @Test
    void lIntentionDInscriptionSAppliqueALOuvertureSansJamaisLaBloquer() throws SQLException {
        execute("update identity.signup_settings set immediate_access = true where singleton");
        String name = uniqueName();
        String email = "ecole-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        UUID founder = openSignup(form("teacher", email, new SchoolRules.Intent("create", name, "", null, null)));
        assertEquals("principal", schools.membership(founder).role());
        assertEquals("applied", text("select school_intent->>'outcome' from identity.signup_requests where email = ?", email));

        // Même nom entre-temps pris : l'intention est abandonnée et notée, le compte s'ouvre quand même.
        String late = "ecole-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        UUID second = openSignup(form("teacher", late, new SchoolRules.Intent("create", name, "", null, null)));
        assertNull(schools.membership(second));
        assertEquals("abandoned", text("select school_intent->>'outcome' from identity.signup_requests where email = ?", late));
        assertEquals(SchoolRules.NAME_TAKEN,
                text("select school_intent->>'reason' from identity.signup_requests where email = ?", late));

        // Élève inscrit avec le code : membre, référent le principal (via signup) ; élève avec « join » : demande.
        UUID school = schools.membership(founder).schoolId();
        String code = schools.roster(school).school().inviteCode();
        String coded = "ecole-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        UUID pupil = openSignup(form("learner", coded,
                new SchoolRules.Intent("code", null, null, null, code).withSchool(school)));
        assertEquals("active", schools.membership(pupil).status());
        assertEquals(founder, teacherOf(pupil));
        assertEquals("signup", text("""
                select data->>'via' from identity.outbox_events where type = 'identity.school_member_joined'
                and data->>'memberId' = ?""", pupil.toString()));
        String joining = "ecole-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        UUID asking = openSignup(form("learner", joining, new SchoolRules.Intent("join", null, null, school, null)));
        assertEquals("pending", schools.membership(asking).status());
    }

    @Test
    void unEleveInviteEntreDansLEcoleDeSonProfesseur() throws SQLException {
        UUID principal = profile("teacher", null);
        UUID school = schools.create(account(principal), uniqueName(), "", "");
        String email = "invite-" + UUID.randomUUID().toString().substring(0, 8) + "@test.example.org";
        InvitationStore.Row row = invitations.reserve(account(principal), email, "Élève invité", "learner", principal, null,
                false, false, school);
        assertEquals(school, row.schoolId());
        UUID userId = UUID.randomUUID();
        invitations.markSent(row.id(), userId, principal, false, "");
        identities.activate(userId, email, "");
        // EVO-134 : invité par une école, il y entre à la validation de l'administration.
        assertNull(schools.membership(userId));
        InvitationReviewDatabaseTest.approveInvited(identities, userId);
        assertEquals("active", schools.membership(userId).status());
        assertEquals("learner", schools.membership(userId).role());
        assertEquals(principal, teacherOf(userId));
        assertEquals("invitation", text("""
                select data->>'via' from identity.outbox_events where type = 'identity.school_member_joined'
                and data->>'memberId' = ?""", userId.toString()));
    }
}
