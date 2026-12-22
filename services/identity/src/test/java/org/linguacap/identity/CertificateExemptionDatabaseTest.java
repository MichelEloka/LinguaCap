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
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * Exemption du certificat et titre de professeur (EVO-142) contre la base migrée, dans une transaction annulée à la
 * fin : exemption (titre acquis, niveaux A1 au niveau choisi, avis aux élèves actuels, une seule en cours), retrait
 * (retour au délai, historique gardé), avis « en attente de certificat » au rattachement puis par le traitement
 * quotidien, une fois, titre acquis par un certificat LinguaKlar, auteur supra masqué, export et effacement. Lancé par
 * la recette quand LINGUACAP_TEST_DATABASE_URL désigne la base locale jetable.
 */
@EnabledIfEnvironmentVariable(named = "LINGUACAP_TEST_DATABASE_URL", matches = "jdbc:postgresql://.+")
class CertificateExemptionDatabaseTest {
    private Connection connection;
    private IdentityStore identities;
    private CertificateStore certificates;

    @BeforeEach
    void open() throws SQLException {
        connection = DriverManager.getConnection(System.getenv("LINGUACAP_TEST_DATABASE_URL"));
        connection.setAutoCommit(false);
        IdentityDatabaseTest.OneConnection db = new IdentityDatabaseTest.OneConnection(connection);
        identities = new IdentityStore();
        identities.db = db;
        certificates = new CertificateStore();
        certificates.db = db;
        certificates.json = new ObjectMapper();
    }

    @AfterEach
    void close() throws SQLException {
        connection.rollback();
        connection.close();
    }

    // ---- Outils ----

    private void execute(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            statement.executeUpdate();
        }
    }

    private String text(String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (ResultSet rows = statement.executeQuery()) {
                return rows.next() ? rows.getString(1) : null;
            }
        }
    }

    private int number(String sql, Object... parameters) throws SQLException {
        return Integer.parseInt(text(sql, parameters));
    }

    private int events(String type, UUID subject) throws SQLException {
        return number("select count(*) from identity.outbox_events where type = ? and subject_id = ?", type,
                subject.toString());
    }

    private String eventData(String type, UUID subject, String field) throws SQLException {
        return text("""
                select data->>? from identity.outbox_events where type = ? and subject_id = ?
                order by occurred_at desc, sequence desc limit 1
                """, field, type, subject.toString());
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

    /** Professeur dans son délai de 30 jours (titre pas encore acquis, il accueille encore des élèves). */
    private UUID teacherInGrace() throws SQLException {
        UUID id = profile("teacher", null);
        execute("update identity.profiles set certificate_deadline_at = now() + interval '12 days' where id = ?", id);
        return id;
    }

    private int notices(UUID learnerId, UUID teacherId) throws SQLException {
        return number("select count(*) from identity.teacher_title_notices where learner_id = ? and teacher_id = ?",
                learnerId, teacherId);
    }

    private static int status(Runnable action) {
        return assertThrows(WebApplicationException.class, action::run).getResponse().getStatus();
    }

    // ---- Exemption et retrait ----

    @Test
    void lExemptionDonneLeTitreEtLeRetraitRameneAuDelai() throws SQLException {
        UUID teacherId = teacherInGrace();
        UUID first = profile("learner", teacherId);
        UUID second = profile("learner", teacherId);
        UUID adminId = profile("admin", null);
        UUID chiefId = profile("admin", null);
        assertTrue(certificates.qualification(teacherId).titlePending());

        CertificateStore.Exemption exemption = certificates.exempt(identities.findAccount(teacherId), adminId, "B1",
                "Professeur agrégé d’allemand", "");
        assertTrue(exemption.current());
        assertEquals("B1", exemption.levelCode());
        assertEquals("Professeur agrégé d’allemand", exemption.reason());
        assertEquals("Test admin", exemption.grantedByName());
        CertificateRules.Qualification exempted = certificates.qualification(teacherId);
        assertEquals("qualified", exempted.status());
        assertEquals(List.of("A1", "A2", "B1"), exempted.teachableLevels());
        assertEquals("B1", exempted.exemptUpTo());
        assertFalse(exempted.titlePending());
        assertNull(exempted.view().deadline(), "le délai ne le concerne plus");
        assertEquals(1, events("identity.teacher_certificate_exempted", teacherId));
        assertEquals("Professeur agrégé d’allemand", eventData("identity.teacher_certificate_exempted", teacherId,
                "reason"));
        assertEquals("B1", eventData("identity.teacher_certificate_exempted", teacherId, "teachableUpTo"));
        assertEquals(adminId.toString(), eventData("identity.teacher_certificate_exempted", teacherId, "by"));
        // Ses élèves actuels apprennent que le titre est acquis, et sont notés comme avertis.
        for (UUID learner : List.of(first, second)) {
            assertEquals(1, events("identity.teacher_title_acquired", learner));
            assertEquals("exemption", eventData("identity.teacher_title_acquired", learner, "cause"));
            assertEquals(1, notices(learner, teacherId));
        }
        // Une seule exemption en cours : seul le chef ou le supra la retire.
        assertEquals(409, status(() -> certificates.exempt(identities.findAccount(teacherId), adminId, "B2", "Encore", "")));

        CertificateStore.Exemption revoked = certificates.revokeExemption(teacherId, chiefId, "Diplôme non confirmé", "");
        assertFalse(revoked.current());
        assertEquals("Diplôme non confirmé", revoked.revokedReason());
        CertificateRules.Qualification after = certificates.qualification(teacherId);
        assertEquals("missing", after.status(), "retour au statut des certificats et du délai");
        assertTrue(after.titlePending());
        assertTrue(after.acceptsNewLearners(), "le délai court toujours");
        assertNotNull(after.view().deadline());
        assertEquals(1, events("identity.teacher_certificate_exemption_revoked", teacherId));
        assertEquals("missing", eventData("identity.teacher_certificate_exemption_revoked", teacherId, "status"));
        assertEquals(teacherId.toString(), text("select teacher_id from identity.profiles where id = ?", first),
                "les élèves gardent leur professeur");
        assertEquals(409, status(() -> certificates.revokeExemption(teacherId, chiefId, "Encore", "")));
        // Le traitement quotidien ne les prévient pas après coup (pas d'avis au retrait).
        certificates.noticePendingTitles("");
        assertEquals(0, events("identity.teacher_title_pending", first));
        // Historique gardé ; une nouvelle exemption est possible.
        certificates.exempt(identities.findAccount(teacherId), adminId, "A2", "Nouveau dossier", "");
        List<CertificateStore.Exemption> history = certificates.exemptions(teacherId);
        assertEquals(2, history.size());
        assertTrue(history.get(0).current());
        assertEquals("A2", history.get(0).levelCode());
        assertEquals(2, events("identity.teacher_title_acquired", first), "titre de nouveau acquis");
    }

    @Test
    void leSupraApparaitCommeLEquipeLinguaKlar() throws SQLException {
        UUID teacherId = teacherInGrace();
        UUID supraId = profile("admin", null);
        org.junit.jupiter.api.Assumptions.assumeTrue("0".equals(
                text("select count(*) from identity.profiles where admin_rank = 'super'")), "base sans supra administrateur");
        assertNotNull(identities.claimSuperAdmin(supraId, ""));
        CertificateStore.Exemption exemption = certificates.exempt(identities.findAccount(teacherId), supraId, "B2",
                "Décision de l’équipe", "");
        assertEquals("L’équipe LinguaKlar", exemption.grantedByName());
        assertEquals("L’équipe LinguaKlar", certificates.revokeExemption(teacherId, supraId, "Retrait", "")
                .revokedByName());
    }

    // ---- Avis aux élèves ----

    @Test
    void lEleveRattacheAUnProfesseurSansTitreEstPrevenuUneFois() throws SQLException {
        UUID teacherId = teacherInGrace();
        UUID adminId = profile("admin", null);
        UUID learner = profile("learner", null);
        identities.assignTeacher(adminId, learner, teacherId, "");
        assertEquals(1, events("identity.teacher_title_pending", learner));
        assertEquals(teacherId.toString(), eventData("identity.teacher_title_pending", learner, "teacherId"));
        assertEquals(1, notices(learner, teacherId));
        // Rejoué (traitement quotidien, rattachement rejoué) : rien ne repart.
        assertFalse(CertificateStore.noticePendingTitle(connection, identities.db, learner, teacherId, ""));
        certificates.noticePendingTitles("");
        assertEquals(1, events("identity.teacher_title_pending", learner));

        // Professeur qui a son titre : aucun avis.
        UUID titled = profile("teacher", null);
        certificates.exempt(identities.findAccount(titled), adminId, "B1", "Motif", "");
        UUID other = profile("learner", null);
        identities.assignTeacher(adminId, other, titled, "");
        assertEquals(0, events("identity.teacher_title_pending", other));

        // Retour à l'autonomie puis nouveau rattachement au même professeur : prévenu de nouveau.
        identities.assignTeacher(adminId, learner, null, "");
        assertEquals(0, notices(learner, teacherId));
        identities.assignTeacher(adminId, learner, teacherId, "");
        assertEquals(2, events("identity.teacher_title_pending", learner));
    }

    @Test
    void leTraitementQuotidienPrevientLesElevesDejaRattaches() throws SQLException {
        UUID teacherId = teacherInGrace();
        UUID learner = profile("learner", teacherId);
        UUID disabled = profile("learner", teacherId);
        execute("update identity.profiles set status = 'disabled', disabled_at = now() where id = ?", disabled);
        assertTrue(certificates.noticePendingTitles("") >= 1);
        assertEquals(1, events("identity.teacher_title_pending", learner));
        assertEquals(0, events("identity.teacher_title_pending", disabled), "compte désactivé : pas d'avis");
        certificates.noticePendingTitles("");
        assertEquals(1, events("identity.teacher_title_pending", learner), "une seule fois");
        assertTrue(CertificateStore.teacherTitlePending(connection, learner));
    }

    @Test
    void unCertificatLinguaKlarDonneAussiLeTitre() throws SQLException {
        UUID teacherId = teacherInGrace();
        UUID learner = profile("learner", teacherId);
        certificates.issue(teacherId, "B2", UUID.randomUUID(), "Examen de passage B2", List.of(), "");
        assertFalse(certificates.qualification(teacherId).titlePending());
        assertEquals(1, events("identity.teacher_title_acquired", learner));
        assertEquals("certificate", eventData("identity.teacher_title_acquired", learner, "cause"));
        assertFalse(CertificateStore.teacherTitlePending(connection, learner));
    }

    // ---- Effacement ----

    @Test
    void lEffacementRetireLesExemptionsEtLesAvis() throws SQLException {
        UUID teacherId = teacherInGrace();
        UUID learner = profile("learner", teacherId);
        UUID adminId = profile("admin", null);
        certificates.exempt(identities.findAccount(teacherId), adminId, "B1", "Motif", "");
        assertEquals(1, notices(learner, teacherId));

        var adminCounts = CertificateStore.erase(connection, adminId);
        assertEquals(1, adminCounts.get("certificateExemptionsGrantedBy"));
        assertNull(certificates.exemptions(teacherId).get(0).grantedByName(), "auteur effacé");

        var counts = CertificateStore.erase(connection, teacherId);
        assertEquals(1, counts.get("certificateExemptions"));
        assertEquals(1, counts.get("teacherTitleNotices"));
        assertEquals(0, number("select count(*) from identity.certificate_exemptions where teacher_id = ?", teacherId));
        assertEquals(0, notices(learner, teacherId));
    }
}
